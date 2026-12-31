import React, { useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  HelpCircle,
  MessageSquareText,
  Mic,
  MicOff,
  PhoneCall,
  PhoneOff,
  Plus,
  Printer,
  Send,
  ShieldAlert,
  Sparkles,
  Truck,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import type {
  AdminNotification,
  CallConfirmationStatus,
  CourierProvider,
  FraudBlacklistEntry,
  LanguageCode,
  Order,
  OrderStatus,
  PaymentMethod,
  Product,
  WorkspaceProfile,
} from '../types';
import { t } from '../lib/i18n';
import { apiFetch } from '../lib/apiClient';
import { calculateOrderTotals, formatTaka, generateOrderNumber } from '../utils/commerce';
import {
  buildOrdersCsv,
  buildSmsMessage,
  triggerCsvDownload,
} from '../utils/commerceExtensions';
import { hashBdPhone } from '../utils/adminServices';
import { formatCourierSummary, FRAUD_SUCCESS_THRESHOLD, type FraudCheckResult } from '../utils/fraudCheck';
import { PrintDocumentsModal } from './PrintDocumentsModal';

interface OrdersViewProps {
  lang: LanguageCode;
  workspace: WorkspaceProfile;
  orders: Order[];
  products: Product[];
  fraudBlacklist?: FraudBlacklistEntry[];
  onCreateOrder: (ord: Omit<Order, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>) => Promise<Order>;
  reviewCount: number;
  onReview: () => void;
  onDeleteOrder: (orderId: string) => Promise<void>;
  onUpdateOrder: (orderId: string, patch: Partial<Order>, source?: 'manual') => Promise<void>;
  onUpdateWorkspace?: (patch: Partial<WorkspaceProfile>) => Promise<void>;
  onCreateNotification?: (
    notif: Omit<AdminNotification, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>
  ) => Promise<AdminNotification>;
  onReportFraudBlacklist?: (phone: string, reason: string, riskScore?: number) => Promise<void>;
}

const STATUS_LABELS: Record<OrderStatus, { bn: string; en: string; cls: string }> = {
  pending: { bn: 'পেন্ডিং', en: 'Pending', cls: 'text-[#8f4e00]' },
  confirmed: { bn: 'কনফার্মড', en: 'Confirmed', cls: 'text-[#0b57d0]' },
  booked: { bn: 'কুরিয়ার বুকড', en: 'Booked', cls: 'text-[#00639b]' },
  delivered: { bn: 'ডেলিভার্ড', en: 'Delivered', cls: 'text-[#146c2e]' },
  cancelled: { bn: 'বাতিল', en: 'Cancelled', cls: 'text-[#b3261e]' },
};

const CALL_STATUS_META: Record<
  CallConfirmationStatus,
  { bn: string; en: string; badgeCls: string }
> = {
  not_required: { bn: '', en: '', badgeCls: '' },
  pending_call: { bn: 'AI কলের অপেক্ষায়', en: 'Awaiting AI Call', badgeCls: 'bg-[#fef7e0] text-[#8f4e00]' },
  calling: { bn: 'কল চলছে...', en: 'Calling...', badgeCls: 'bg-[#e8f0fe] text-[#0b57d0]' },
  confirmed: { bn: 'কলে কনফার্মড', en: 'Call Confirmed', badgeCls: 'bg-[#e6f4ea] text-[#137333]' },
  cancelled: { bn: 'কলে বাতিল', en: 'Call Cancelled', badgeCls: 'bg-[#fce8e6] text-[#b3261e]' },
  no_answer: { bn: 'কল ধরেনি', en: 'No Answer', badgeCls: 'bg-[#fef7e0] text-[#b06000]' },
  failed: { bn: 'কল ব্যর্থ', en: 'Call Failed', badgeCls: 'bg-[#fce8e6] text-[#b3261e]' },
};

export interface ActiveVoiceCallTurn {
  id: string;
  speaker: 'ai' | 'customer';
  text: string;
  audioBase64?: string;
  mimeType?: string;
  timestamp: string;
}

export interface ActiveVoiceCallSession {
  order: Order;
  initiating: boolean;
  responding: boolean;
  mode: 'test' | 'live';
  provider: string;
  scriptBn: string;
  scriptEn: string;
  audioBase64: string;
  mimeType: string;
  turns: ActiveVoiceCallTurn[];
  closingReplyBn?: string;
  closingAudioBase64?: string;
  outcomeDecision?: 'confirmed' | 'cancelled' | 'inquiring' | 'no_answer';
  stayOnCall: boolean;
  summaryText?: string;
  transcript?: string;
  error?: string;
}

export function OrdersView({
  lang,
  workspace,
  orders,
  products,
  fraudBlacklist = [],
  onCreateOrder,
  onUpdateOrder,
  onDeleteOrder,
  reviewCount,
  onReview,
  onUpdateWorkspace,
  onCreateNotification,
  onReportFraudBlacklist,
}: OrdersViewProps) {
  const [filter, setFilter] = useState<'all' | OrderStatus>('all');
  const [createOpen, setCreateOpen] = useState(false);
  const [bookingOrder, setBookingOrder] = useState<Order | null>(null);
  const [courier, setCourier] = useState<Exclude<CourierProvider, 'none'>>('steadfast');
  const [bookingBusy, setBookingBusy] = useState(false);
  const [bookingError, setBookingError] = useState<string | null>(null);
  const [printModalOrders, setPrintModalOrders] = useState<Order[] | null>(null);
  const [selectedOrderIds, setSelectedOrderIds] = useState<string[]>([]);
  const [reportingOrderId, setReportingOrderId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [smsBusyId, setSmsBusyId] = useState<string | null>(null);
  const [bulkCallingBusy, setBulkCallingBusy] = useState(false);
  const [bulkSmsBusy, setBulkSmsBusy] = useState(false);
  const [voiceCall, setVoiceCall] = useState<ActiveVoiceCallSession | null>(null);
  const [customCallReply, setCustomCallReply] = useState('');
  const [isListening, setIsListening] = useState(false);
  const audioPlayerRef = useRef<HTMLAudioElement | null>(null);
  const speechRecognitionRef = useRef<any>(null);

  const activeBlacklistHashes = useMemo(
    () =>
      new Map(
        fraudBlacklist
          .filter((b) => b.status === 'active')
          .map((b) => [b.phoneHash, b])
      ),
    [fraudBlacklist]
  );

  const toggleOrderSelection = (orderId: string) => {
    setSelectedOrderIds((prev) =>
      prev.includes(orderId) ? prev.filter((id) => id !== orderId) : [...prev, orderId]
    );
  };

  const [deletingId, setDeletingId] = useState('');
  const [savingReview, setSavingReview] = useState(false);
  const [settling, setSettling] = useState('');
  function confirmationDetails(order: Order) {
    const summary = order.callSummary || '';
    const label = summary.startsWith('Messenger · waiting') ? t(lang,'ক্রেতার উত্তরের অপেক্ষায়','Awaiting customer')
      : summary.startsWith('Messenger · delivery failed') ? t(lang,'বার্তা যায়নি, যাচাই করুন','Message failed, review needed')
      : summary === 'browser · review' ? t(lang,'ক্রেতা সাহায্য চেয়েছেন','Customer requested help')
      : summary === 'Manual review' ? t(lang,'ম্যানুয়াল যাচাই বাকি','Manual review required')
      : summary === 'Manual review completed' ? t(lang,'দোকান যাচাই করেছে','Reviewed by shop')
      : summary.startsWith('browser ·') ? t(lang,'ব্রাউজারে সিদ্ধান্ত','Browser response')
      : summary.startsWith('messenger ·') ? 'Messenger' : '';
    const canReview = order.status === 'pending' && order.callStatus !== 'calling' && order.sourceChannel === 'messenger';
    if (!label && !canReview) return null;
    return <div className="space-y-1 text-xs">
      {label && <p className="text-[#444746] whitespace-normal" title={summary}>{label}</p>}
      {canReview && <div className="flex gap-3">
        {(['confirmed','cancelled'] as const).map(status=>{
          const text = status==='confirmed' ? t(lang,'কনফার্ম','Confirm') : t(lang,'বাতিল','Cancel');
          return <button key={status} type="button" disabled={!!settling} className={status==='confirmed'?'font-medium text-green-800':'font-medium text-red-800'}
            onClick={async ()=>{
              if (!window.confirm(order.orderNumber+' · '+text+'?')) return;
              setSettling(order.id);
              try { await onUpdateOrder(order.id,{status,callStatus:'not_required',callSummary:'Manual review completed'},'manual'); }
              catch { setToast(t(lang,'অর্ডারটি আবার যাচাই করুন।','Refresh and check the order.')); }
              finally { setSettling(''); }
            }}>{text}</button>;
        })}
      </div>}
    </div>;
  }
  const deleteButton = (order: Order) => {
    const label = t(lang, 'অর্ডার মুছুন', 'Delete order') + ' ' + order.orderNumber;
    const warning = order.status === 'pending' || order.status === 'confirmed'
      ? t(lang, 'সংরক্ষিত পণ্য স্টকে ফেরত যাবে।', 'Reserved items will return to stock.')
      : t(lang, 'স্টক পরিবর্তন হবে না।', 'Stock will not change.');
    return (
      <button type="button" title={label} aria-label={label} disabled={!!deletingId}
        className="inline-flex items-center justify-center p-2 rounded-full border border-[#e0e3e7] text-[#b3261e] hover:bg-[#fce8e6] disabled:opacity-50"
        onClick={async () => {
          if (!window.confirm([label + '?', warning, t(lang,
            'এটি ফেরানো যাবে না। চলমান কল বা কুরিয়ার বুকিং বাতিল হবে না।',
            'This cannot be undone. Active calls and courier bookings will continue.')].join('\n'))) return;
          setDeletingId(order.id);
          try {
            await onDeleteOrder(order.id);
            setSelectedOrderIds(ids => ids.filter(id => id !== order.id));
            setToast(order.orderNumber + t(lang, ' মুছে ফেলা হয়েছে।', ' deleted.'));
          } catch {
            setToast(t(lang, 'মুছতে ব্যর্থ। রিফ্রেশ করে আবার চেষ্টা করুন।', 'Could not delete. Refresh and retry.'));
          } finally {
            setDeletingId('');
          }
        }}>
        <Trash2 className="w-4 h-4" />
      </button>
    );
  };

  const handleReportFraud = async (ord: Order) => {
    if (!onReportFraudBlacklist || reportingOrderId) return;
    setReportingOrderId(ord.id);
    try {
      await onReportFraudBlacklist(
        ord.phone,
        `Fake/RTO flagged on ${ord.orderNumber} (${ord.customerName})`,
        88
      );
      setToast(
        t(
          lang,
          `${ord.orderNumber}-এর নম্বরটি অ্যানোনিমাইজড ফ্রড ব্ল্যাকলিস্ট নেটওয়ার্কে রিপোর্ট করা হয়েছে।`,
          `Reported ${ord.orderNumber} phone hash to the Cross-Shop Fraud Blacklist Network.`
        )
      );
    } catch (err) {
      setToast(err instanceof Error ? err.message : String(err));
    } finally {
      setReportingOrderId(null);
    }
  };

  const toggleSpeechRecognition = () => {
    if (typeof window === 'undefined') return;
    const SpeechRec =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) {
      setToast(
        t(
          lang,
          'আপনার ব্রাউজারে স্পিচ রিকগনিশন সাপোর্ট নেই, অনুগ্রহ করে টাইপ করুন।',
          'Speech recognition not supported in this browser, please type.'
        )
      );
      return;
    }

    if (isListening) {
      if (speechRecognitionRef.current) {
        try {
          speechRecognitionRef.current.stop();
        } catch {
          // ignore
        }
      }
      setIsListening(false);
      return;
    }

    try {
      const recognition = new SpeechRec();
      recognition.lang = lang === 'en' ? 'en-US' : 'bn-BD';
      recognition.interimResults = false;
      recognition.continuous = false;

      recognition.onstart = () => {
        setIsListening(true);
      };

      recognition.onresult = (event: any) => {
        const transcript = event.results?.[0]?.[0]?.transcript || '';
        if (transcript.trim()) {
          setCustomCallReply(transcript.trim());
          void handleSubmitCallOutcome(transcript.trim());
        }
        setIsListening(false);
      };

      recognition.onerror = () => {
        setIsListening(false);
      };

      recognition.onend = () => {
        setIsListening(false);
      };

      speechRecognitionRef.current = recognition;
      recognition.start();
    } catch {
      setIsListening(false);
    }
  };

  // New Order Form State + Fraud & Advance Verification State
  const [customerName, setCustomerName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [selectedProdId, setSelectedProdId] = useState(products[0]?.id || '');
  const [quantity, setQuantity] = useState(1);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cod');
  const [checkingManualFraud, setCheckingManualFraud] = useState(false);
  const [manualFraudResult, setManualFraudResult] = useState<FraudCheckResult | null>(null);
  const [advanceProvider, setAdvanceProvider] = useState<'bkash' | 'nagad'>('bkash');
  const [advanceTrxId, setAdvanceTrxId] = useState('');
  const [verifyingAdvance, setVerifyingAdvance] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const fraudThreshold = workspace.fraudThreshold || FRAUD_SUCCESS_THRESHOLD;
  const advanceCharge = workspace.advanceChargeAmount || 100;

  const filtered = useMemo(
    () => orders.filter((o) => filter === 'all' || o.status === filter),
    [orders, filter]
  );

  const callableOrders = useMemo(() => {
    const pending = orders.filter((o) => o.status === 'pending' && o.callStatus !== 'calling');
    if (pending.length > 0) return pending;
    return filtered.filter((o) => o.callStatus !== 'calling' && (o.status === 'pending' || o.status === 'confirmed'));
  }, [orders, filtered]);

  const selectedProduct = products.find((p) => p.id === selectedProdId);
  const previewTotals = calculateOrderTotals(
    selectedProduct?.price || 0,
    quantity,
    address,
    workspace.deliveryInsideDhaka,
    workspace.deliveryOutsideDhaka
  );

  const resetCreateForm = () => {
    setCustomerName('');
    setPhone('');
    setAddress('');
    setQuantity(1);
    setManualFraudResult(null);
    setAdvanceTrxId('');
    setCreateError(null);
    setCreateOpen(false);
  };

  const playVoiceAudio = (base64Audio: string, mimeType: string, _fallbackSpeechText: string) => {
    try {
      if (audioPlayerRef.current) {
        audioPlayerRef.current.pause();
        audioPlayerRef.current = null;
      }
      if (base64Audio) {
        const audio = new Audio(`data:${mimeType || 'audio/wav'};base64,${base64Audio}`);
        audioPlayerRef.current = audio;
        void audio.play().catch(() => {
          // Autoplay blocked; user can press Play on the call bubble
        });
      }
    } catch {
      // Audio playback blocked or unavailable in headless browser; text script still shown clearly
    }
  };

  const startAiVoiceCall = async (ord: Order) => {
    if (ord.callStatus === 'calling' && ord.lastCallAt && Date.now() - Date.parse(ord.lastCallAt) < 15 * 60_000) {
      setToast(t(lang, 'এই অর্ডারের কল ইতিমধ্যে চলছে।', 'A confirmation call is already in progress.'));
      return;
    }
    setCustomCallReply('');
    if (isListening && speechRecognitionRef.current) {
      try {
        speechRecognitionRef.current.stop();
      } catch {
        // ignore
      }
      setIsListening(false);
    }
    setVoiceCall({
      order: ord,
      initiating: true,
      responding: false,
      mode: workspace.autoCallTestMode !== false ? 'test' : 'live',
      provider: 'Gemini Bangla Voice AI (Human Agent Mode)',
      scriptBn: '',
      scriptEn: '',
      audioBase64: '',
      mimeType: 'audio/wav',
      turns: [],
      stayOnCall: true,
    });

    await onUpdateOrder(ord.id, { callStatus: 'calling' });

    try {
      const resp = await apiFetch('/api/calls/initiate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orderId: ord.id,
          orderNumber: ord.orderNumber,
          businessName: workspace.businessName,
          customerName: ord.customerName,
          phone: ord.phone,
          itemsSummary: ord.itemsSummary,
          totalAmount: ord.totalAmount,
          address: ord.address,
          paymentMethod: ord.paymentMethod,
          voiceProvider: workspace.voiceCallProvider || 'bd_obd',
          testMode: workspace.autoCallTestMode !== false,
          voiceGender: workspace.voiceGender || 'female',
          voiceName: workspace.voiceName || 'Kore',
          voiceEngine: workspace.voiceEngine || 'gemini_flash_tts',
          voiceStylePreset: workspace.voiceStylePreset || 'warm_care',
          voiceStylePrompt: workspace.voiceStylePrompt || '',
          customVoiceId: workspace.customVoiceId || '',
          useCustomRecordingGreeting: Boolean(workspace.useCustomRecordingGreeting),
          customTemplates: {
            voiceGreetingBn: workspace.voiceGreetingBn,
            voiceDetailsBn: workspace.voiceDetailsBn,
            voicePromptBn: workspace.voicePromptBn,
          },
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Could not initiate AI voice call.');

      const timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      const initialTurns: ActiveVoiceCallTurn[] = data.scriptBn
        ? [
            {
              id: 'turn-init',
              speaker: 'ai',
              text: data.scriptBn,
              audioBase64: data.audioBase64 || '',
              mimeType: data.mimeType || 'audio/wav',
              timestamp: timeStr,
            },
          ]
        : [];

      setVoiceCall((prev) =>
        prev
          ? {
              ...prev,
              initiating: false,
              mode: data.mode === 'live' ? 'live' : 'test',
              provider: data.provider || 'AI Voice Agent (Human Mode)',
              scriptBn: data.scriptBn || '',
              scriptEn: data.scriptEn || '',
              audioBase64: data.audioBase64 || '',
              mimeType: data.mimeType || 'audio/wav',
              turns: initialTurns,
              stayOnCall: true,
            }
          : null
      );
      if (data.scriptBn) {
        playVoiceAudio(data.audioBase64 || '', data.mimeType || 'audio/wav', data.scriptBn);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      await onUpdateOrder(ord.id, { callStatus: 'failed', callSummary: msg.slice(0, 300) });
      setVoiceCall((prev) => (prev ? { ...prev, initiating: false, error: msg } : null));
    }
  };

  const handleSubmitCallOutcome = async (customerInput: string) => {
    if (!voiceCall || voiceCall.responding || !customerInput.trim()) return;
    const textToSend = customerInput.trim();
    const timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

    const custTurn: ActiveVoiceCallTurn = {
      id: `turn-cust-${Date.now()}`,
      speaker: 'customer',
      text: textToSend,
      timestamp: timeStr,
    };

    const currentTurns = [...voiceCall.turns, custTurn];

    setVoiceCall((prev) =>
      prev
        ? {
            ...prev,
            responding: true,
            error: undefined,
            turns: currentTurns,
          }
        : null
    );

    try {
      const resp = await apiFetch('/api/calls/respond', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orderNumber: voiceCall.order.orderNumber,
          phone: voiceCall.order.phone,
          voiceProvider: workspace.voiceCallProvider || 'bd_obd',
          voiceGender: workspace.voiceGender || 'female',
          voiceName: workspace.voiceName || 'Kore',
          voiceEngine: workspace.voiceEngine || 'gemini_flash_tts',
          voiceStylePreset: workspace.voiceStylePreset || 'warm_care',
          voiceStylePrompt: workspace.voiceStylePrompt || '',
          customVoiceId: workspace.customVoiceId || '',
          customerInput: textToSend,
          scriptBn: voiceCall.scriptBn,
          conversationHistory: currentTurns.map((t) => ({
            speaker: t.speaker,
            text: t.text,
          })),
          orderContext: {
            customerName: voiceCall.order.customerName,
            itemsSummary: voiceCall.order.itemsSummary,
            totalAmount: voiceCall.order.totalAmount,
            address: voiceCall.order.address,
            paymentMethod: voiceCall.order.paymentMethod,
            businessName: workspace.businessName,
            deliveryInsideDhaka: workspace.deliveryInsideDhaka,
            deliveryOutsideDhaka: workspace.deliveryOutsideDhaka,
          },
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Call processing failed.');

      const nowIso = new Date().toISOString();
      const summary = (lang === 'bn' ? data.summaryBn : data.summaryEn) || data.summaryBn || '';
      const nextAttempts = (voiceCall.order.callAttempts || 0) + 1;
      const aiReplyText = data.agentReplyBn || data.closingReplyBn || '';

      const aiTurn: ActiveVoiceCallTurn = {
        id: `turn-ai-${Date.now()}`,
        speaker: 'ai',
        text: aiReplyText,
        audioBase64: data.closingAudioBase64 || '',
        mimeType: data.closingMimeType || 'audio/wav',
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      };

      if (aiReplyText) {
        playVoiceAudio(
          data.closingAudioBase64 || '',
          data.closingMimeType || 'audio/wav',
          aiReplyText
        );
      }

      await onUpdateOrder(voiceCall.order.id, {
        status: data.nextOrderStatus,
        callStatus: data.callStatus,
        callSummary: summary.slice(0, 380),
        callTranscript: (data.transcript || '').slice(0, 1800),
        callAttempts: nextAttempts,
        lastCallAt: nowIso,
      });

      if (data.decision === 'no_answer' && onCreateNotification) {
        await onCreateNotification({
          type: 'system',
          title: t(
            lang,
            `AI কল ধরেননি: ${voiceCall.order.orderNumber}`,
            `AI Call Unanswered: ${voiceCall.order.orderNumber}`
          ),
          message: summary,
          customerName: voiceCall.order.customerName,
          phone: voiceCall.order.phone,
          address: voiceCall.order.address,
          productId: voiceCall.order.productId || '',
          productName: voiceCall.order.itemsSummary,
          quantity: voiceCall.order.quantity,
          size: '',
          itemsSummary: voiceCall.order.itemsSummary,
          sourceChannel: voiceCall.order.sourceChannel,
          successRate: voiceCall.order.fraudScore ?? 85,
          courierSummary: t(
            lang,
            'কাস্টমার AI ভয়েস কল রিসিভ করেননি — পেন্ডিং অবস্থায় আছে।',
            'Customer missed AI confirmation call — remains pending.'
          ),
          status: 'unread',
        });
      }

      const stayOnCall = Boolean(data.stayOnCall);

      setVoiceCall((prev) =>
        prev
          ? {
              ...prev,
              order: {
                ...prev.order,
                status: data.nextOrderStatus,
                callStatus: data.callStatus,
                callAttempts: nextAttempts,
              },
              responding: false,
              outcomeDecision: data.decision,
              stayOnCall,
              closingReplyBn: aiReplyText,
              closingAudioBase64: data.closingAudioBase64 || '',
              summaryText: summary,
              transcript: data.transcript || '',
              turns: [...prev.turns, aiTurn],
            }
          : null
      );
      setToast(summary);
      setCustomCallReply('');
    } catch (err) {
      setVoiceCall((prev) =>
        prev
          ? {
              ...prev,
              responding: false,
              error: err instanceof Error ? err.message : String(err),
            }
          : null
      );
    }
  };

  const commitOrderCreation = async (
    score: number,
    advanceProof?: { provider: 'bkash' | 'nagad'; trxId: string }
  ) => {
    const orderNum = generateOrderNumber(orders.length);
    const createdOrder = await onCreateOrder({
      orderNumber: orderNum,
      customerId: '',
      customerName: customerName.trim(),
      phone: phone.trim(),
      address: address.trim(),
      itemsSummary: `${selectedProduct?.name || 'Custom item'} x ${quantity}`,
      productId: selectedProduct?.id || '',
      quantity,
      subtotal: previewTotals.subtotal,
      deliveryCharge: previewTotals.deliveryCharge,
      totalAmount: previewTotals.totalAmount,
      status: workspace.autoCallEnabled ? 'pending' : 'confirmed',
      courierProvider: 'none',
      trackingId: '',
      paymentMethod: advanceProof ? advanceProof.provider : paymentMethod,
      advancePaymentStatus: advanceProof ? 'verified' : 'none',
      advanceTrxId: advanceProof?.trxId || '',
      fraudScore: score,
      sourceChannel: 'manual',
    });

    if (createdOrder.status === 'pending') {
      setToast(
        t(
          lang,
          `অর্ডার ${orderNum} (${score}% স্কোর) পেন্ডিং হয়েছে — কাস্টমারকে AI ভয়েস কল শুরু হচ্ছে...`,
          `Order ${orderNum} created as Pending (${score}% score) — launching AI Voice Confirmation Call...`
        )
      );
      resetCreateForm();
      void startAiVoiceCall(createdOrder);
      return;
    }

    void apiFetch('/api/whatsapp/order-alert', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        widgetKey: workspace.widgetKey,
        orderNumber: orderNum,
        customerName: customerName.trim(),
        phone: phone.trim(),
        totalAmount: previewTotals.totalAmount,
        itemsSummary: `${selectedProduct?.name || 'Custom item'} x ${quantity}`,
      }),
    }).catch(() => {});
    setToast(
      t(
        lang,
        `অর্ডার ${orderNum} (${score}% কুরিয়ার স্কোর) সফলভাবে কনফার্ম হয়েছে।`,
        `Order ${orderNum} confirmed (${score}% courier score).`
      )
    );
    resetCreateForm();
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customerName.trim() || !phone.trim() || !address.trim()) return;
    setCreateError(null);
    setCheckingManualFraud(true);
    try {
      const resp = await apiFetch('/api/orders/fraud-check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: phone.trim(), threshold: fraudThreshold }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Fraud check failed.');
      const check = data as FraudCheckResult;
      setManualFraudResult(check);

      if (!check.passesThreshold) {
        setCreateError(
          t(
            lang,
            `সতর্কতা: এই নম্বরের ডেলিভারি রেট ${check.overallSuccessRate}% (${fraudThreshold}%-এর কম)। অর্ডারটি হোল্ড করুন অথবা নিচে ${advanceProvider.toUpperCase()} অগ্রিম ডেলিভারি চার্জ যাচাই করে কনফার্ম করুন।`,
            `Warning: Delivery success rate is ${check.overallSuccessRate}% (below ${fraudThreshold}%). Hold for review or verify an advance ${advanceProvider.toUpperCase()} fee below to confirm.`
          )
        );
        return;
      }

      await commitOrderCreation(check.overallSuccessRate);
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : String(err));
    } finally {
      setCheckingManualFraud(false);
    }
  };

  const handleHoldToNotifications = async () => {
    if (!manualFraudResult) return;
    if (onCreateNotification) {
      await onCreateNotification({
        type: 'fraud_alert',
        title: t(
          lang,
          `ম্যানুয়াল অর্ডার হোল্ড: ${manualFraudResult.overallSuccessRate}% রেট`,
          `Manual Order Held: ${manualFraudResult.overallSuccessRate}% Rate`
        ),
        message: t(
          lang,
          `${customerName.trim()} (${manualFraudResult.phone})-এর ডেলিভারি রেট ${manualFraudResult.overallSuccessRate}%। অগ্রিম ডেলিভারি চার্জ যাচাই করুন।`,
          `${customerName.trim()} (${manualFraudResult.phone}) scored ${manualFraudResult.overallSuccessRate}%. Verify advance delivery charge before creating.`
        ),
        customerName: customerName.trim(),
        phone: manualFraudResult.phone,
        address: address.trim(),
        productId: selectedProduct?.id || '',
        productName: selectedProduct?.name || 'Custom item',
        quantity,
        size: '',
        itemsSummary: `${selectedProduct?.name || 'Custom item'} x ${quantity}`,
        sourceChannel: 'manual',
        successRate: manualFraudResult.overallSuccessRate,
        courierSummary: formatCourierSummary(manualFraudResult),
        status: 'unread',
      });
    }
    setToast(
      t(
        lang,
        'ঝুঁকিপূর্ণ অর্ডারটি হোল্ড করে অ্যাডমিন নোটিফিকেশনে পাঠানো হয়েছে।',
        'Risky order held and sent to Admin Notifications.'
      )
    );
    resetCreateForm();
  };

  const handleVerifyAdvanceAndCreate = async () => {
    if (!manualFraudResult || !advanceTrxId.trim()) return;
    setVerifyingAdvance(true);
    setCreateError(null);
    try {
      const resp = await apiFetch('/api/payments/verify-advance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider: advanceProvider,
          trxId: advanceTrxId.trim(),
          amount: advanceCharge,
          orderNumber: `ADV-${Date.now().toString().slice(-4)}`,
          testMode: advanceProvider === 'bkash' ? workspace.bkashTestMode !== false : workspace.nagadTestMode !== false,
        }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.verified) {
        throw new Error(lang === 'bn' ? data.messageBn || data.error : data.messageEn || data.error);
      }
      await commitOrderCreation(manualFraudResult.overallSuccessRate, {
        provider: advanceProvider,
        trxId: data.trxId,
      });
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : String(err));
    } finally {
      setVerifyingAdvance(false);
    }
  };

  const handleBookCourier = async () => {
    if (!bookingOrder) return;
    setBookingBusy(true);
    setBookingError(null);
    try {
      const resp = await apiFetch('/api/courier/book', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider: courier,
          orderNumber: bookingOrder.orderNumber,
          customerName: bookingOrder.customerName,
          phone: bookingOrder.phone,
          address: bookingOrder.address,
          codAmount: bookingOrder.paymentMethod === 'cod' ? bookingOrder.totalAmount : 0,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Courier booking failed.');

      const updated: Order = {
        ...bookingOrder,
        status: 'booked',
        courierProvider: courier,
        trackingId: data.trackingId,
      };
      await onUpdateOrder(bookingOrder.id, {
        status: 'booked',
        courierProvider: courier,
        trackingId: data.trackingId,
      });
      setBookingOrder(null);
      setPrintModalOrders([updated]);
    } catch (err) {
      setBookingError(err instanceof Error ? err.message : String(err));
    } finally {
      setBookingBusy(false);
    }
  };

  const handleSendSms = async (ord: Order) => {
    setSmsBusyId(ord.id);
    setToast(null);
    try {
      const template = ord.trackingId ? 'courier_booked' : 'order_confirmed';
      const msg = buildSmsMessage({
        businessName: workspace.businessName,
        customerName: ord.customerName,
        orderNumber: ord.orderNumber,
        trackingId: ord.trackingId,
        courierProvider: ord.courierProvider,
        totalAmount: ord.totalAmount,
        template,
        lang,
        customTemplates: {
          smsConfirmedTemplate: workspace.smsConfirmedTemplate,
          smsCourierTemplate: workspace.smsCourierTemplate,
        },
      });
      const resp = await apiFetch('/api/sms/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phone: ord.phone,
          message: msg,
          orderNumber: ord.orderNumber,
          provider: workspace.smsProvider || 'bdbulksms',
          testMode: workspace.smsTestMode !== false,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'SMS dispatch failed.');
      setToast(lang === 'bn' ? data.messageBn : data.messageEn);
    } catch (err) {
      setToast(err instanceof Error ? err.message : String(err));
    } finally {
      setSmsBusyId(null);
    }
  };

  const handleBulkAiCall = async () => {
    if (bulkCallingBusy || callableOrders.length === 0) return;
    setBulkCallingBusy(true);
    setToast(null);
    try {
      const resp = await apiFetch('/api/calls/bulk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          businessName: workspace.businessName,
          voiceProvider: workspace.voiceCallProvider || 'bd_obd',
          testMode: workspace.autoCallTestMode !== false,
          customTemplates: {
            voiceGreetingBn: workspace.voiceGreetingBn,
            voiceDetailsBn: workspace.voiceDetailsBn,
            voicePromptBn: workspace.voicePromptBn,
          },
          orders: callableOrders.map((ord) => ({
            id: ord.id,
            orderNumber: ord.orderNumber,
            customerName: ord.customerName,
            phone: ord.phone,
            itemsSummary: ord.itemsSummary,
            totalAmount: ord.totalAmount,
            address: ord.address,
            paymentMethod: ord.paymentMethod,
          })),
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Bulk AI calling failed.');
      await Promise.all(
        callableOrders
          .slice(0, 20)
          .map((ord) => onUpdateOrder(ord.id, { callStatus: 'calling' }).catch(() => {}))
      );
      setToast(lang === 'bn' ? data.messageBn : data.messageEn);
    } catch (err) {
      setToast(err instanceof Error ? err.message : String(err));
    } finally {
      setBulkCallingBusy(false);
    }
  };

  const handleBulkSms = async () => {
    const activeOrders = filtered.filter((o) => o.status !== 'cancelled');
    if (bulkSmsBusy || activeOrders.length === 0) return;
    setBulkSmsBusy(true);
    setToast(null);
    try {
      const resp = await apiFetch('/api/sms/bulk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          businessName: workspace.businessName,
          provider: workspace.smsProvider || 'bdbulksms',
          lang,
          testMode: workspace.smsTestMode !== false,
          customTemplates: {
            smsConfirmedTemplate: workspace.smsConfirmedTemplate,
            smsCourierTemplate: workspace.smsCourierTemplate,
          },
          recipients: activeOrders.map((ord) => ({
            phone: ord.phone,
            customerName: ord.customerName,
            orderNumber: ord.orderNumber,
            trackingId: ord.trackingId,
            courierProvider: ord.courierProvider,
            totalAmount: ord.totalAmount,
          })),
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Bulk SMS failed.');
      setToast(lang === 'bn' ? data.messageBn : data.messageEn);
    } catch (err) {
      setToast(err instanceof Error ? err.message : String(err));
    } finally {
      setBulkSmsBusy(false);
    }
  };

  const openPackingLabel = (ord: Order) => {
    setPrintModalOrders([ord]);
  };

  const selectedOrders = useMemo(
    () => orders.filter((o) => selectedOrderIds.includes(o.id)),
    [orders, selectedOrderIds]
  );

  const allFilteredSelected =
    filtered.length > 0 && filtered.every((o) => selectedOrderIds.includes(o.id));

  const toggleSelectAllFiltered = () => {
    if (allFilteredSelected) {
      const filteredSet = new Set(filtered.map((o) => o.id));
      setSelectedOrderIds((prev) => prev.filter((id) => !filteredSet.has(id)));
    } else {
      const next = new Set(selectedOrderIds);
      for (const o of filtered) next.add(o.id);
      setSelectedOrderIds(Array.from(next));
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="max-w-full overflow-x-auto">
          <div className="inline-flex items-center p-1 rounded-full bg-[#eef2f8] border border-[#e0e3e7]">
            {(['all', 'pending', 'confirmed', 'booked', 'delivered', 'cancelled'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setFilter(st)}
                className={`px-3.5 py-1.5 rounded-full text-xs font-medium whitespace-nowrap transition-colors shrink-0 ${
                  filter === st ? 'bg-white text-[#0b57d0] shadow-xs' : 'text-[#444746] hover:text-[#1f1f1f]'
                }`}
              >
                {st === 'all' ? t(lang, 'সব অর্ডার', 'All Orders') : STATUS_LABELS[st][lang]}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onUpdateWorkspace && (
            <label className="inline-flex items-center gap-2 px-3.5 py-2 rounded-full border border-[#c4c7c5] bg-white text-xs font-medium cursor-pointer"
              title={t(lang, 'সোশ্যাল অর্ডার তৈরির আগে নোটিফিকেশন থেকে অনুমোদন দিন। ঝুঁকিপূর্ণ অর্ডার সবসময় রিভিউতে যাবে।',
                'Review social orders in Notifications before creation. Risk alerts still require review.')}>
              <input type="checkbox" className="w-4 h-4 accent-[#0b57d0]" checked={!!workspace.adminReviewEnabled}
                disabled={savingReview}
                onChange={async e => {
                  const enabled = e.target.checked;
                  setSavingReview(true);
                  try {
                    await onUpdateWorkspace({ adminReviewEnabled: enabled });
                    setToast(enabled ? t(lang, 'নতুন সোশ্যাল অর্ডার নোটিফিকেশন থেকে অনুমোদন করুন।', 'Approve new social orders in Notifications.')
                      : t(lang, 'শুধু ঝুঁকি বা পণ্যের সমস্যা থাকলে রিভিউ লাগবে।', 'Only risk or product issues require review.'));
                  } catch {
                    setToast(t(lang, 'সেটিংস সংরক্ষণ হয়নি। Firestore rules যাচাই করুন।', 'Setting not saved. Check Firestore rules.'));
                  } finally { setSavingReview(false); }
                }} />
              {t(lang, 'অ্যাডমিন রিভিউ', 'Admin review')}
            </label>
          )}
          {reviewCount > 0 && (
            <button type="button" onClick={onReview}
              className="rounded-full bg-[#fef7e0] px-3.5 py-2 text-xs font-medium text-[#8f4e00] hover:bg-[#ffdfba]">
              {t(lang, 'রিভিউ বাকি', 'Awaiting review')} ({reviewCount})
            </button>
          )}
          {onUpdateWorkspace && (
            <label
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-full border text-xs font-medium cursor-pointer transition-colors whitespace-nowrap ${
                workspace.autoCallEnabled
                  ? 'bg-[#e8f0fe] border-[#0b57d0] text-[#041e49]'
                  : 'bg-white border-[#c4c7c5] text-[#444746] hover:bg-[#f3f6fc]'
              }`}
              title={t(
                lang,
                'Messenger অর্ডারে সুপার অ্যাডমিনের নিয়ম অনুযায়ী লাইভ মোডে কল যাবে।',
                'Live calls for Messenger orders follow Super Admin confirmation settings.'
              )}
            >
              <input
                type="checkbox"
                checked={Boolean(workspace.autoCallEnabled)}
                onChange={(e) => void onUpdateWorkspace({ autoCallEnabled: e.target.checked })}
                className="w-4 h-4 accent-[#0b57d0]"
              />
              <PhoneCall className="w-3.5 h-3.5 text-[#0b57d0]" />
              <span>{t(lang, 'অটো AI কল', 'Auto AI Call')}</span>
            </label>
          )}
          <button
            type="button"
            disabled={bulkCallingBusy || callableOrders.length === 0}
            onClick={() => void handleBulkAiCall()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[#eef2f8] border border-[#d3e3fd] text-xs font-medium text-[#0b57d0] hover:bg-[#d3e3fd] disabled:opacity-50 whitespace-nowrap"
          >
            <PhoneCall className="w-3.5 h-3.5" />
            {bulkCallingBusy
              ? t(lang, 'কল পাঠানো হচ্ছে...', 'Queueing Calls...')
              : t(lang, `বাল্ক AI কল (${callableOrders.length})`, `Bulk AI Call (${callableOrders.length})`)}
          </button>
          <button
            type="button"
            disabled={bulkSmsBusy || filtered.filter((o) => o.status !== 'cancelled').length === 0}
            onClick={() => void handleBulkSms()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white border border-[#c4c7c5] text-xs font-medium text-[#1f1f1f] hover:bg-[#f3f6fc] disabled:opacity-50 whitespace-nowrap"
          >
            <MessageSquareText className="w-3.5 h-3.5 text-[#0b57d0]" />
            {bulkSmsBusy
              ? t(lang, 'SMS যাচ্ছে...', 'Sending SMS...')
              : t(lang, 'বাল্ক SMS', 'Bulk SMS')}
          </button>
          <button
            type="button"
            disabled={selectedOrders.length === 0}
            onClick={() => setPrintModalOrders(selectedOrders)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white border border-[#c4c7c5] text-xs font-medium text-[#1f1f1f] hover:bg-[#f3f6fc] disabled:opacity-50 whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5 text-[#0b57d0]" />
            {t(lang, `ব্যাচ প্রিন্ট (${selectedOrders.length})`, `Batch Print (${selectedOrders.length})`)}
          </button>
          <button
            type="button"
            onClick={() => triggerCsvDownload('aipraktor-orders.csv', buildOrdersCsv(filtered))}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-white border border-[#c4c7c5] text-sm font-medium text-[#1f1f1f] hover:bg-[#f3f6fc] transition-colors whitespace-nowrap"
          >
            <Download className="w-4 h-4 text-[#0b57d0]" />
            {t(lang, 'CSV / Excel এক্সপোর্ট', 'Export CSV')}
          </button>
          <button
            type="button"
            onClick={() => {
              setManualFraudResult(null);
              setCreateError(null);
              setCreateOpen(true);
            }}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-[#0b57d0] text-white text-sm font-medium hover:bg-[#0842a0] transition-colors whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            {t(lang, 'নতুন অর্ডার', 'Create Order')}
          </button>
        </div>
      </div>

      {toast && (
        <div className="px-4 py-3 rounded-2xl bg-[#c4eed0] text-[#072711] text-xs font-medium flex items-center justify-between gap-2">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            {toast}
          </span>
          <button type="button" onClick={() => setToast(null)} aria-label="Dismiss toast">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Mobile Card List */}
      <div className="md:hidden space-y-3">
        {filtered.length === 0 ? (
          <div className="bg-white rounded-2xl border border-[#e0e3e7] p-8 text-center text-sm text-[#5f6368]">
            {t(lang, 'এই তালিকায় কোনো অর্ডার নেই।', 'No orders found for this filter.')}
          </div>
        ) : (
          filtered.map((ord) => {
            const blHit = activeBlacklistHashes.get(hashBdPhone(ord.phone));
            const isChecked = selectedOrderIds.includes(ord.id);
            return (
            <div key={ord.id} className="bg-white rounded-2xl border border-[#e0e3e7] p-4 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-start gap-2.5">
                  <input
                    type="checkbox"
                    checked={isChecked}
                    onChange={() => toggleOrderSelection(ord.id)}
                    aria-label={`Select order ${ord.orderNumber}`}
                    className="mt-1 w-4 h-4 accent-[#0b57d0]"
                  />
                  <div>
                    <p className="font-mono text-xs font-semibold text-[#5f6368]">{ord.orderNumber}</p>
                    <p className="font-semibold text-[15px] text-[#1f1f1f] mt-0.5">{ord.customerName}</p>
                    <p className="text-xs font-mono text-[#5f6368]">{ord.phone}</p>
                    {blHit && (
                      <p className="text-[11px] font-medium text-[#b3261e] mt-0.5">
                        Cross-Shop Blacklist ({blHit.reportCount} reports)
                      </p>
                    )}
                  </div>
                </div>
                <div className="text-right">
                  <p className="font-mono tabular-nums font-semibold text-[#1f1f1f]">
                    {formatTaka(ord.totalAmount)}
                  </p>
                  <p className={`text-xs font-semibold mt-0.5 ${STATUS_LABELS[ord.status].cls}`}>
                    {STATUS_LABELS[ord.status][lang]}
                  </p>
                </div>
              </div>
              <div className="text-xs text-[#444746] space-y-1">
                <p className="font-medium text-[#1f1f1f]">{ord.itemsSummary}</p>
                <p>{ord.address}</p>
                {confirmationDetails(ord)}
                {ord.callStatus && ord.callStatus !== 'not_required' && (
                  <span
                    title={ord.callSummary || ''}
                    className={`inline-block px-2 py-0.5 rounded-full text-[11px] font-medium ${CALL_STATUS_META[ord.callStatus].badgeCls}`}
                  >
                    {CALL_STATUS_META[ord.callStatus][lang]}
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-[#eef0f2]">
                <span className="text-xs text-[#5f6368] font-mono">
                  {ord.trackingId ? `${ord.courierProvider.toUpperCase()} · ${ord.trackingId}` : t(lang, 'কুরিয়ার বুক হয়নি', 'Not booked')}
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  {(ord.status === 'pending' || ord.status === 'confirmed') && (
                    <button
                      type="button"
                      onClick={() => void startAiVoiceCall(ord)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-[#f3f6fc] border border-[#d3e3fd] text-xs font-medium text-[#0b57d0]"
                    >
                      <PhoneCall className="w-3.5 h-3.5" />
                      {t(lang, 'AI কল', 'AI Call')}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleSendSms(ord)}
                    disabled={smsBusyId === ord.id}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full border border-[#c4c7c5] text-xs text-[#444746] hover:bg-[#f3f6fc]"
                  >
                    <MessageSquareText className="w-3.5 h-3.5" />
                    SMS
                  </button>
                  <button
                    type="button"
                    onClick={() => openPackingLabel(ord)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full border border-[#c4c7c5] text-xs text-[#1f1f1f] hover:bg-[#f3f6fc]"
                  >
                    <Printer className="w-3.5 h-3.5 text-[#0b57d0]" />
                    {t(lang, 'প্রিন্ট', 'Print')}
                  </button>
                  {deleteButton(ord)}
                  {(ord.status === 'pending' || ord.status === 'confirmed') && (
                    <button
                      type="button"
                      onClick={() => {
                        setBookingOrder(ord);
                        setBookingError(null);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#e8f0fe] text-[#0b57d0] text-xs font-medium"
                    >
                      <Truck className="w-3.5 h-3.5" />
                      {t(lang, 'কুরিয়ার বুক', 'Book Courier')}
                    </button>
                  )}
                  {ord.status === 'booked' && (
                    <button
                      type="button"
                      onClick={() => onUpdateOrder(ord.id, { status: 'delivered' })}
                      className="text-xs font-medium text-[#146c2e]"
                    >
                      {t(lang, 'ডেলিভার্ড', 'Mark Delivered')}
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
          })
        )}
      </div>

      {/* Desktop Data Table */}
      <div className="hidden md:block bg-white rounded-3xl border border-[#e0e3e7] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#e0e3e7] bg-[#f8f9fa] text-xs font-medium text-[#444746]">
                <th className="py-3.5 pl-4 pr-2 w-9">
                  <input
                    type="checkbox"
                    checked={allFilteredSelected}
                    onChange={toggleSelectAllFiltered}
                    aria-label="Select all orders"
                    className="w-4 h-4 accent-[#0b57d0]"
                  />
                </th>
                <th className="py-3.5 px-4">{t(lang, 'অর্ডার #', 'Order')}</th>
                <th className="py-3.5 px-4">{t(lang, 'কাস্টমার', 'Customer')}</th>
                <th className="py-3.5 px-4">{t(lang, 'পণ্য', 'Items')}</th>
                <th className="py-3.5 px-4 text-right">{t(lang, 'মোট (৳)', 'Total')}</th>
                <th className="py-3.5 px-4">{t(lang, 'অবস্থা', 'Status')}</th>
                <th className="py-3.5 px-4">{t(lang, 'কুরিয়ার / ট্র্যাকিং', 'Courier')}</th>
                <th className="py-3.5 px-5 text-right">{t(lang, 'অ্যাকশন', 'Actions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#eef0f2] text-sm">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-[#5f6368]">
                    {t(lang, 'এই তালিকায় কোনো অর্ডার নেই।', 'No orders found for this filter.')}
                  </td>
                </tr>
              ) : (
                filtered.map((ord) => {
                  const blHit = activeBlacklistHashes.get(hashBdPhone(ord.phone));
                  const isChecked = selectedOrderIds.includes(ord.id);
                  return (
                  <tr key={ord.id} className="hover:bg-[#f8f9fa] transition-colors">
                    <td className="py-3.5 pl-4 pr-2">
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => toggleOrderSelection(ord.id)}
                        aria-label={`Select ${ord.orderNumber}`}
                        className="w-4 h-4 accent-[#0b57d0]"
                      />
                    </td>
                    <td className="py-3.5 px-4 font-mono text-xs font-semibold text-[#1f1f1f] whitespace-nowrap">
                      {ord.orderNumber}
                    </td>
                    <td className="py-3.5 px-4">
                      <p className="font-medium text-[#1f1f1f]">{ord.customerName}</p>
                      <p className="text-xs text-[#5f6368] font-mono">{ord.phone}</p>
                      {blHit && (
                        <p className="text-[11px] font-medium text-[#b3261e]">
                          Blacklist Alert · {blHit.reportCount} reports
                        </p>
                      )}
                    </td>
                    <td className="py-3.5 px-4 max-w-[240px]">
                      <p className="truncate text-[#1f1f1f]">{ord.itemsSummary}</p>
                      <p className="text-xs text-[#5f6368] truncate">{ord.address}</p>
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono tabular-nums font-medium text-[#1f1f1f] whitespace-nowrap">
                      {formatTaka(ord.totalAmount)}
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <div className="space-y-1">
                        <span className={`text-xs font-semibold ${STATUS_LABELS[ord.status].cls}`}>
                          {STATUS_LABELS[ord.status][lang]}
                        </span>
                        {confirmationDetails(ord)}
                        {ord.callStatus && ord.callStatus !== 'not_required' && (
                          <div>
                            <span
                              title={ord.callSummary || ''}
                              className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-medium ${CALL_STATUS_META[ord.callStatus].badgeCls}`}
                            >
                              {CALL_STATUS_META[ord.callStatus][lang]}
                            </span>
                          </div>
                        )}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-xs text-[#444746] whitespace-nowrap">
                      {ord.courierProvider !== 'none' ? (
                        <div>
                          <p className="font-medium capitalize text-[#1f1f1f]">{ord.courierProvider}</p>
                          <p className="font-mono text-[11px] text-[#5f6368]">{ord.trackingId}</p>
                        </div>
                      ) : (
                        <span className="text-[#5f6368]">{t(lang, 'বুক করা হয়নি', 'Not booked')}</span>
                      )}
                    </td>
                    <td className="py-3.5 px-5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        {(ord.status === 'pending' || ord.status === 'confirmed') && (
                          <button
                            type="button"
                            onClick={() => void startAiVoiceCall(ord)}
                            title={t(lang, 'কাস্টমারকে AI ভয়েস কল করুন', 'Launch AI confirmation call')}
                            aria-label={`AI call ${ord.customerName}`}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full border border-[#d3e3fd] bg-[#f3f6fc] text-[#0b57d0] text-xs font-medium hover:bg-[#d3e3fd]"
                          >
                            <PhoneCall className="w-3.5 h-3.5" />
                            {t(lang, 'AI কল', 'AI Call')}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleSendSms(ord)}
                          disabled={smsBusyId === ord.id}
                          title={t(lang, 'কাস্টমারকে কনফার্মেশন SMS পাঠান', 'Send SMS update')}
                          aria-label={`Send SMS to ${ord.customerName}`}
                          className="p-2 rounded-full border border-[#e0e3e7] text-[#444746] hover:bg-[#f3f6fc] hover:text-[#0b57d0]"
                        >
                          <MessageSquareText className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openPackingLabel(ord)}
                          title={t(lang, 'লেবেল, প্যাকিং স্লিপ ও A4 ইনভয়েস', 'Print Label, Packing Slip & A4 Invoice')}
                          aria-label={`Print label for ${ord.orderNumber}`}
                          className="p-2 rounded-full border border-[#e0e3e7] text-[#444746] hover:bg-[#f3f6fc] hover:text-[#0b57d0]"
                        >
                          <Printer className="w-3.5 h-3.5" />
                        </button>
                        {onReportFraudBlacklist && workspace.fraudNetworkOptIn !== false && (
                          <button
                            type="button"
                            disabled={reportingOrderId === ord.id}
                            onClick={() => void handleReportFraud(ord)}
                            title={t(lang, 'ফ্রড ব্ল্যাকলিস্ট নেটওয়ার্কে রিপোর্ট করুন', 'Report phone to Cross-Shop Fraud Network')}
                            aria-label={`Report fraud for ${ord.orderNumber}`}
                            className="p-2 rounded-full border border-[#e0e3e7] text-[#b3261e] hover:bg-[#f9dedc]/50 disabled:opacity-50"
                          >
                            <ShieldAlert className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {deleteButton(ord)}
                        {(ord.status === 'pending' || ord.status === 'confirmed') && (
                          <button
                            type="button"
                            onClick={() => {
                              setBookingOrder(ord);
                              setBookingError(null);
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#e8f0fe] text-[#0b57d0] text-xs font-medium hover:bg-[#d3e3fd] transition-colors"
                          >
                            <Truck className="w-3.5 h-3.5" />
                            {t(lang, 'কুরিয়ার বুক', 'Book Courier')}
                          </button>
                        )}
                        {ord.status === 'booked' && (
                          <button
                            type="button"
                            onClick={() => onUpdateOrder(ord.id, { status: 'delivered' })}
                            className="px-2.5 py-1.5 rounded-full bg-[#e6f4ea] text-xs font-medium text-[#146c2e] hover:opacity-90"
                          >
                            {t(lang, 'ডেলিভার্ড', 'Mark Delivered')}
                          </button>
                        )}
                        {ord.status === 'delivered' && (
                          <span className="text-xs text-[#5f6368] px-2">{t(lang, 'সম্পন্ন', 'Completed')}</span>
                        )}
                        {ord.status === 'cancelled' && (
                          <span className="text-xs text-[#b3261e] px-2">{t(lang, 'বাতিল', 'Cancelled')}</span>
                        )}
                      </div>
                    </td>
                  </tr>
                );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Create Order Modal (with Mandatory Fraud Check & Advance Delivery Fee Unlock) */}
      {createOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <form
            onSubmit={handleCreate}
            className="w-full max-w-lg bg-white rounded-3xl p-6 space-y-4 border border-[#e0e3e7] max-h-[92vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold text-[#1f1f1f]">
                {t(lang, 'নতুন অর্ডার যোগ করুন', 'Create Order')}
              </h3>
              <button type="button" onClick={resetCreateForm} aria-label="Close modal">
                <X className="w-5 h-5 text-[#444746]" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="text-xs font-medium text-[#444746]">{t(lang, 'কাস্টমারের নাম', 'Customer name')}</span>
                <input
                  required
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl border border-[#c4c7c5] text-sm"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium text-[#444746]">{t(lang, 'ফোন নম্বর', 'Phone number')}</span>
                <input
                  required
                  placeholder="01XXXXXXXXX"
                  value={phone}
                  onChange={(e) => {
                    setPhone(e.target.value);
                    setManualFraudResult(null);
                  }}
                  className="w-full px-3.5 py-2 rounded-xl border border-[#c4c7c5] text-sm font-mono"
                />
              </label>
            </div>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-[#444746]">{t(lang, 'সম্পূর্ণ ঠিকানা', 'Full address')}</span>
              <input
                required
                placeholder="House, Road, Area, City"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl border border-[#c4c7c5] text-sm"
              />
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="block space-y-1 sm:col-span-2">
                <span className="text-xs font-medium text-[#444746]">{t(lang, 'প্রোডাক্ট', 'Product')}</span>
                <select
                  value={selectedProdId}
                  onChange={(e) => setSelectedProdId(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl border border-[#c4c7c5] text-sm bg-white"
                >
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({formatTaka(p.price)} · Stock {p.stock})
                    </option>
                  ))}
                </select>
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium text-[#444746]">{t(lang, 'পরিমাণ', 'Qty')}</span>
                <input
                  type="number"
                  min={1}
                  value={quantity}
                  onChange={(e) => setQuantity(Math.max(1, Number(e.target.value) || 1))}
                  className="w-full px-3.5 py-2 rounded-xl border border-[#c4c7c5] text-sm font-mono"
                />
              </label>
            </div>
            <div className="flex items-center justify-between p-3.5 rounded-2xl bg-[#f3f6fc] text-sm">
              <div className="space-y-0.5 text-xs text-[#444746]">
                <p>
                  {previewTotals.isDhaka ? t(lang, 'ঢাকার ভেতরে', 'Inside Dhaka') : t(lang, 'ঢাকার বাইরে', 'Outside Dhaka')} · {t(lang, 'ডেলিভারি', 'Delivery')}:{' '}
                  <span className="font-mono">{formatTaka(previewTotals.deliveryCharge)}</span>
                </p>
                <div className="flex items-center gap-3 pt-1">
                  {(['cod', 'bkash', 'nagad'] as const).map((pm) => (
                    <label key={pm} className="inline-flex items-center gap-1 cursor-pointer">
                      <input
                        type="radio"
                        name="pm"
                        checked={paymentMethod === pm}
                        onChange={() => setPaymentMethod(pm)}
                      />
                      <span className="uppercase font-medium">{pm}</span>
                    </label>
                  ))}
                </div>
              </div>
              <p className="text-lg font-semibold font-mono tabular-nums text-[#1f1f1f]">
                {formatTaka(previewTotals.totalAmount)}
              </p>
            </div>

            {createError && (
              <div className="p-3 rounded-2xl bg-[#fef7e0] border border-[#f6c85f] text-xs text-[#693a00] flex items-start gap-2">
                <ShieldAlert className="w-4 h-4 text-[#b06000] shrink-0 mt-0.5" />
                <span>{createError}</span>
              </div>
            )}

            {manualFraudResult && !manualFraudResult.passesThreshold && (
              <div className="p-4 rounded-2xl bg-[#f8f9fa] border border-[#e0e3e7] space-y-3 text-xs">
                <div className="flex items-center justify-between font-semibold text-[#1f1f1f]">
                  <span>
                    {t(lang, 'অগ্রিম ডেলিভারি চার্জ যাচাই', 'Verify Advance Delivery Fee')} ({formatTaka(advanceCharge)})
                  </span>
                  <span className="font-mono text-[#c5221f]">{manualFraudResult.overallSuccessRate}%</span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {(['bkash', 'nagad'] as const).map((pv) => (
                    <button
                      key={pv}
                      type="button"
                      onClick={() => setAdvanceProvider(pv)}
                      className={`px-3 py-1 rounded-full border font-medium uppercase ${
                        advanceProvider === pv
                          ? 'bg-[#d3e3fd] border-[#0b57d0] text-[#041e49]'
                          : 'bg-white border-[#c4c7c5] text-[#444746]'
                      }`}
                    >
                      {pv}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => setAdvanceTrxId(`TEST-${advanceProvider.toUpperCase()}-100`)}
                    className="ml-auto text-[11px] font-medium text-[#0b57d0] hover:underline"
                  >
                    {t(lang, 'টেস্ট TrxID বসান', 'Fill Test TrxID')}
                  </button>
                </div>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    value={advanceTrxId}
                    onChange={(e) => setAdvanceTrxId(e.target.value)}
                    placeholder={t(lang, 'bKash/Nagad TrxID লিখুন', 'Enter bKash/Nagad TrxID')}
                    className="flex-1 px-3 py-2 rounded-xl border border-[#c4c7c5] font-mono bg-white"
                  />
                  <button
                    type="button"
                    disabled={verifyingAdvance || !advanceTrxId.trim()}
                    onClick={() => void handleVerifyAdvanceAndCreate()}
                    className="px-4 py-2 rounded-full bg-[#146c2e] text-white font-medium disabled:opacity-50 whitespace-nowrap"
                  >
                    {verifyingAdvance
                      ? t(lang, 'যাচাই হচ্ছে...', 'Verifying...')
                      : t(lang, 'অগ্রিম যাচাই ও কনফার্ম', 'Verify & Confirm')}
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => void handleHoldToNotifications()}
                  className="w-full py-2 rounded-full border border-[#b3261e]/40 text-[#b3261e] font-medium hover:bg-[#f9dedc]/40"
                >
                  {t(lang, 'হোল্ড করে নোটিফিকেশনে পাঠান', 'Hold & Send to Notifications')}
                </button>
              </div>
            )}

            <div className="flex justify-end gap-2">
              <button type="button" onClick={resetCreateForm} className="px-4 py-2 rounded-full text-sm text-[#444746]">
                {t(lang, 'বাতিল', 'Cancel')}
              </button>
              <button
                type="submit"
                disabled={checkingManualFraud}
                className="px-5 py-2 rounded-full bg-[#0b57d0] text-white text-sm font-medium disabled:opacity-50"
              >
                {checkingManualFraud
                  ? t(lang, 'ফ্রড চেক চলছে...', 'Checking Fraud...')
                  : t(lang, 'ফ্রড চেক ও অর্ডার সেভ', 'Fraud Check & Save')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Book Courier Modal */}
      {bookingOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-md bg-white rounded-3xl p-6 space-y-4 border border-[#e0e3e7]">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold text-[#1f1f1f]">
                {t(lang, 'কুরিয়ার API বুকিং', 'Courier API Booking')}
              </h3>
              <button type="button" onClick={() => setBookingOrder(null)} aria-label="Close modal">
                <X className="w-5 h-5 text-[#444746]" />
              </button>
            </div>
            <div className="p-3.5 rounded-2xl bg-[#f8f9fa] text-xs space-y-1">
              <p className="font-semibold text-[#1f1f1f]">
                {bookingOrder.orderNumber} · {bookingOrder.customerName}
              </p>
              <p className="font-mono text-[#444746]">{bookingOrder.phone}</p>
              <p className="text-[#444746]">{bookingOrder.address}</p>
              <p className="font-semibold text-[#1f1f1f] font-mono tabular-nums pt-1">
                COD: {formatTaka(bookingOrder.paymentMethod === 'cod' ? bookingOrder.totalAmount : 0)}
              </p>
            </div>

            <div className="grid grid-cols-3 gap-2">
              {(['steadfast', 'pathao', 'redx'] as const).map((cp) => (
                <button
                  key={cp}
                  type="button"
                  onClick={() => setCourier(cp)}
                  className={`py-2.5 px-2 rounded-2xl border text-xs font-semibold capitalize transition-colors ${
                    courier === cp
                      ? 'bg-[#d3e3fd] border-[#0b57d0] text-[#041e49]'
                      : 'bg-white border-[#c4c7c5] text-[#444746] hover:bg-[#f3f6fc]'
                  }`}
                >
                  {cp}
                </button>
              ))}
            </div>

            {bookingError && <p className="text-xs text-[#b3261e]">{bookingError}</p>}

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setBookingOrder(null)} className="px-4 py-2 rounded-full text-sm text-[#444746]">
                {t(lang, 'বাতিল', 'Cancel')}
              </button>
              <button
                type="button"
                disabled={bookingBusy}
                onClick={handleBookCourier}
                className="px-5 py-2 rounded-full bg-[#0b57d0] text-white text-sm font-medium hover:bg-[#0842a0] disabled:opacity-50"
              >
                {bookingBusy ? t(lang, 'বুকিং হচ্ছে...', 'Booking...') : t(lang, 'কনসাইনমেন্ট বুক করুন', 'Book Consignment')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Batch & Single Print Documents Modal (4x6 Thermal, Packing Slip, A4 Invoice) */}
      {printModalOrders && printModalOrders.length > 0 && (
        <PrintDocumentsModal
          lang={lang}
          orders={printModalOrders}
          businessName={workspace.businessName}
          advanceDefaultBdt={advanceCharge}
          onClose={() => setPrintModalOrders(null)}
        />
      )}

      {/* Interactive AI Voice Call Confirmation Modal */}
      {voiceCall && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4">
          <div className="w-full max-w-lg bg-white rounded-3xl p-6 space-y-4 border border-[#e0e3e7] max-h-[92vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <span className="p-2 rounded-full bg-[#e8f0fe] text-[#0b57d0]">
                    <PhoneCall className="w-4 h-4" />
                  </span>
                  <div>
                    <h3 className="text-base font-semibold text-[#1f1f1f]">
                      {t(lang, 'AI ভয়েস কল কনফার্মেশন', 'AI Voice Order Confirmation Call')}
                    </h3>
                    <p className="text-xs text-[#5f6368] font-mono">
                      {voiceCall.order.orderNumber} · {voiceCall.order.customerName} ({voiceCall.order.phone})
                    </p>
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (audioPlayerRef.current) audioPlayerRef.current.pause();
                  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
                    window.speechSynthesis.cancel();
                  }
                  setVoiceCall(null);
                }}
                aria-label="Close AI voice call modal"
              >
                <X className="w-5 h-5 text-[#444746]" />
              </button>
            </div>

            <div className="p-3.5 rounded-2xl bg-[#f8f9fa] border border-[#e0e3e7] flex flex-wrap items-center justify-between gap-2 text-xs">
              <div>
                <p className="font-semibold text-[#1f1f1f]">{voiceCall.order.itemsSummary}</p>
                <p className="text-[#5f6368]">{voiceCall.order.address}</p>
              </div>
              <div className="text-right">
                <p className="font-mono font-bold text-sm text-[#1f1f1f]">{formatTaka(voiceCall.order.totalAmount)}</p>
                <span className="inline-block px-2 py-0.5 rounded-full bg-[#eef2f8] text-[#041e49] text-[10px] font-medium">
                  {voiceCall.provider}
                </span>
              </div>
            </div>

            {voiceCall.initiating ? (
              <div className="p-8 rounded-2xl bg-[#f3f6fc] text-center space-y-3">
                <div className="relative w-12 h-12 mx-auto flex items-center justify-center">
                  <span className="absolute inset-0 rounded-full bg-[#0b57d0]/20 animate-ping" />
                  <PhoneCall className="w-6 h-6 text-[#0b57d0] relative" />
                </div>
                <p className="text-sm font-semibold text-[#1f1f1f]">
                  {t(
                    lang,
                    'কাস্টমারের নম্বরে কল সংযোগ ও মানবিক বাংলা ভয়েস তৈরি হচ্ছে...',
                    'Connecting call & generating natural emotional Bangla voice...'
                  )}
                </p>
                <p className="text-xs text-[#5f6368]">
                  {t(
                    lang,
                    'Gemini 3.8 Flash Lite TTS দ্বারা আবেগপূর্ণ বাংলা স্বরে কল শুরু হচ্ছে',
                    'Starting call with empathetic human voice powered by Gemini TTS'
                  )}
                </p>
              </div>
            ) : (
              <>
                {/* Live Call Status Bar */}
                <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-[#f1f3f4] text-xs">
                  <div className="flex items-center gap-2">
                    <span
                      className={`w-2.5 h-2.5 rounded-full ${
                        voiceCall.stayOnCall
                          ? 'bg-[#137333] animate-pulse'
                          : voiceCall.outcomeDecision === 'confirmed'
                            ? 'bg-[#137333]'
                            : voiceCall.outcomeDecision === 'cancelled'
                              ? 'bg-[#b3261e]'
                              : 'bg-[#b06000]'
                      }`}
                    />
                    <span className="font-medium text-[#1f1f1f]">
                      {voiceCall.stayOnCall
                        ? t(lang, 'কল সক্রিয় — হিউম্যান এজেন্ট সাপোর্ট মোড', 'Call Active — Human Agent Support Mode')
                        : voiceCall.outcomeDecision === 'confirmed'
                          ? t(lang, 'অর্ডার কনফার্মড — কল সমাপ্ত', 'Order Confirmed — Call Ended')
                          : voiceCall.outcomeDecision === 'cancelled'
                            ? t(lang, 'অর্ডার বাতিল — কল সমাপ্ত', 'Order Cancelled — Call Ended')
                            : t(lang, 'কল সমাপ্ত — উত্তর পাওয়া যায়নি', 'Call Ended — No Answer')}
                    </span>
                  </div>
                  {voiceCall.stayOnCall && (
                    <span className="inline-flex items-center gap-1 text-[11px] text-[#0b57d0] font-mono">
                      <Sparkles className="w-3.5 h-3.5" />
                      {t(lang, 'ভয়েস + ইমোশন AI', 'Voice + Emotion AI')}
                    </span>
                  )}
                </div>

                {/* Multi-Turn Dialogue Transcript View */}
                <div className="p-3.5 rounded-2xl bg-[#f8f9fa] border border-[#e0e3e7] max-h-72 overflow-y-auto space-y-3">
                  {voiceCall.turns.map((turn) =>
                    turn.speaker === 'ai' ? (
                      <div key={turn.id} className="space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-semibold text-[#0b57d0] flex items-center gap-1">
                            <Volume2 className="w-3.5 h-3.5" />
                            {t(lang, 'AI ভয়েস এজেন্ট', 'AI Voice Agent')}
                          </span>
                          <div className="flex items-center gap-2 text-[10px] text-[#5f6368]">
                            <span>{turn.timestamp}</span>
                            <button
                              type="button"
                              onClick={() => playVoiceAudio(turn.audioBase64 || '', turn.mimeType || 'audio/wav', turn.text)}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white border border-[#c4c7c5] text-[#0b57d0] hover:bg-[#e8f0fe]"
                              title={t(lang, 'ভয়েস শুনুন', 'Listen to voice')}
                            >
                              <Volume2 className="w-3 h-3" />
                              {t(lang, 'শুনুন', 'Listen')}
                            </button>
                          </div>
                        </div>
                        <div className="p-3 rounded-2xl rounded-tl-sm bg-white border border-[#d3e3fd] text-xs text-[#1f1f1f] leading-relaxed shadow-xs">
                          {turn.text}
                        </div>
                      </div>
                    ) : (
                      <div key={turn.id} className="space-y-1 ml-auto max-w-[85%]">
                        <div className="flex items-center justify-end gap-1.5 text-[11px] text-[#5f6368]">
                          <span className="font-semibold text-[#137333]">{t(lang, 'কাস্টমার', 'Customer')}</span>
                          <span>·</span>
                          <span className="text-[10px]">{turn.timestamp}</span>
                        </div>
                        <div className="p-3 rounded-2xl rounded-tr-sm bg-[#e6f4ea] border border-[#a8dab5] text-xs text-[#072711] leading-relaxed shadow-xs">
                          {turn.text}
                        </div>
                      </div>
                    )
                  )}

                  {voiceCall.responding && (
                    <div className="flex items-center gap-2 p-3 rounded-2xl bg-white border border-[#d3e3fd] text-xs text-[#0b57d0] animate-pulse">
                      <Volume2 className="w-4 h-4 animate-bounce" />
                      <span>{t(lang, 'AI এজেন্ট উত্তর সাজাচ্ছে ও মানবিক বাংলা কণ্ঠ তৈরি করছে...', 'AI agent is formulating answer with emotional voice...')}</span>
                    </div>
                  )}
                </div>

                {voiceCall.error && (
                  <div className="p-3 rounded-2xl bg-[#fce8e6] text-xs text-[#b3261e]">
                    {voiceCall.error}
                  </div>
                )}

                {/* If the call is active and can accept responses / questions */}
                {voiceCall.stayOnCall ? (
                  <div className="space-y-3 pt-1">
                    <div>
                      <p className="text-xs font-medium text-[#444746] flex items-center gap-1.5">
                        <HelpCircle className="w-3.5 h-3.5 text-[#0b57d0]" />
                        {t(
                          lang,
                          'কাস্টমারের সম্ভাব্য প্রশ্ন টেস্ট করুন (বা নিজে মাইকে বলুন):',
                          'Simulate customer inquiry (or speak via microphone):'
                        )}
                      </p>
                      {/* Realistic question quick-chips */}
                      <div className="flex flex-wrap gap-1.5 mt-2">
                        <button
                          type="button"
                          disabled={voiceCall.responding}
                          onClick={() => void handleSubmitCallOutcome('ডেলিভারি চার্জ কত ভাই এবং কবে পাবো?')}
                          className="px-2.5 py-1.5 rounded-full bg-[#f1f3f4] hover:bg-[#e8f0fe] hover:text-[#0b57d0] text-[11px] font-medium text-[#3c4043] transition-colors disabled:opacity-50"
                        >
                          💬 {t(lang, 'ডেলিভারি চার্জ কত ও কবে পাবো?', 'Delivery charge & days?')}
                        </button>
                        <button
                          type="button"
                          disabled={voiceCall.responding}
                          onClick={() => void handleSubmitCallOutcome('সাইজ ঠিক না হলে বা কোনো সমস্যা হলে চেঞ্জ করা যাবে তো?')}
                          className="px-2.5 py-1.5 rounded-full bg-[#f1f3f4] hover:bg-[#e8f0fe] hover:text-[#0b57d0] text-[11px] font-medium text-[#3c4043] transition-colors disabled:opacity-50"
                        >
                          💬 {t(lang, 'সাইজ চেঞ্জ বা রিটার্ন পলিসি কি?', 'Size exchange policy?')}
                        </button>
                        <button
                          type="button"
                          disabled={voiceCall.responding}
                          onClick={() => void handleSubmitCallOutcome('ডেলিভারি ম্যানের সামনে প্যাকেট খুলে চেক করে নেওয়া যাবে?')}
                          className="px-2.5 py-1.5 rounded-full bg-[#f1f3f4] hover:bg-[#e8f0fe] hover:text-[#0b57d0] text-[11px] font-medium text-[#3c4043] transition-colors disabled:opacity-50"
                        >
                          💬 {t(lang, 'প্যাকেট চেক করে নেওয়া যাবে?', 'Can check parcel before paying?')}
                        </button>
                        <button
                          type="button"
                          disabled={voiceCall.responding}
                          onClick={() => void handleSubmitCallOutcome('হ্যাঁ ভাই সব ঠিক আছে, কনফার্ম পাঠিয়ে দিন')}
                          className="px-3 py-1.5 rounded-full bg-[#e6f4ea] hover:bg-[#ceead6] text-[11px] font-semibold text-[#137333] transition-colors disabled:opacity-50 inline-flex items-center gap-1"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          {t(lang, 'হ্যাঁ, কনফার্ম পাঠিয়ে দিন', 'Yes, confirm & dispatch')}
                        </button>
                        <button
                          type="button"
                          disabled={voiceCall.responding}
                          onClick={() => void handleSubmitCallOutcome('না ভাই এখন লাগবে না, বাতিল করে দিন')}
                          className="px-3 py-1.5 rounded-full bg-[#fce8e6] hover:bg-[#f9dedc] text-[11px] font-semibold text-[#b3261e] transition-colors disabled:opacity-50 inline-flex items-center gap-1"
                        >
                          <X className="w-3.5 h-3.5" />
                          {t(lang, 'না, বাতিল করে দিন', 'Cancel order')}
                        </button>
                        <button
                          type="button"
                          disabled={voiceCall.responding}
                          onClick={() => void handleSubmitCallOutcome('no_answer')}
                          className="px-2.5 py-1.5 rounded-full bg-[#fef7e0] hover:bg-[#feefc3] text-[11px] font-medium text-[#8f4e00] transition-colors disabled:opacity-50 inline-flex items-center gap-1"
                        >
                          <PhoneOff className="w-3.5 h-3.5" />
                          {t(lang, 'কল ধরেনি / ব্যস্ত', 'No Answer')}
                        </button>
                      </div>
                    </div>

                    {/* Speech / Text input bar */}
                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={toggleSpeechRecognition}
                        disabled={voiceCall.responding}
                        className={`p-2.5 rounded-full border transition-all ${
                          isListening
                            ? 'bg-red-500 text-white border-red-600 animate-pulse ring-2 ring-red-300'
                            : 'bg-white border-[#c4c7c5] text-[#444746] hover:bg-[#f1f3f4]'
                        }`}
                        title={
                          isListening
                            ? t(lang, 'শুনছি... কথা বলা শেষ হলে ক্লিক করুন', 'Listening... click to stop')
                            : t(lang, 'মাইক্রোফোনে কথা বলুন (বাংলা)', 'Speak into microphone (Bangla)')
                        }
                      >
                        {isListening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                      </button>

                      <input
                        value={customCallReply}
                        onChange={(e) => setCustomCallReply(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && customCallReply.trim()) {
                            void handleSubmitCallOutcome(customCallReply.trim());
                          }
                        }}
                        placeholder={
                          isListening
                            ? t(lang, 'শুনছি... আপনার কথা বলা শেষ করুন', 'Listening... speaking into mic')
                            : t(
                                lang,
                                'কাস্টমার যা বলছে লিখুন (যেমন: "ডেলিভারি চার্জ কত?") বা মাইকে বলুন...',
                                'Type customer reply or question (e.g. "delivery charge?")...'
                              )
                        }
                        className="flex-1 px-3.5 py-2 rounded-full border border-[#c4c7c5] text-xs bg-white focus:outline-none focus:border-[#0b57d0]"
                      />

                      <button
                        type="button"
                        disabled={voiceCall.responding || !customCallReply.trim()}
                        onClick={() => void handleSubmitCallOutcome(customCallReply.trim())}
                        className="inline-flex items-center gap-1 px-4 py-2 rounded-full bg-[#0b57d0] text-white text-xs font-medium hover:bg-[#0842a0] disabled:opacity-50 shrink-0"
                      >
                        <Send className="w-3.5 h-3.5" />
                        {t(lang, 'পাঠান', 'Send')}
                      </button>
                    </div>
                  </div>
                ) : (
                  /* Terminal Call Conclusion View */
                  <div className="space-y-3">
                    <div
                      className={`p-4 rounded-2xl border text-xs space-y-1.5 ${
                        voiceCall.outcomeDecision === 'confirmed'
                          ? 'bg-[#e6f4ea] border-[#a8dab5] text-[#072711]'
                          : voiceCall.outcomeDecision === 'cancelled'
                            ? 'bg-[#fce8e6] border-[#f2b8b5] text-[#601410]'
                            : 'bg-[#fef7e0] border-[#f6c85f] text-[#693a00]'
                      }`}
                    >
                      <p className="font-semibold text-sm">{voiceCall.summaryText}</p>
                      {voiceCall.closingReplyBn && (
                        <p className="italic">AI: "{voiceCall.closingReplyBn}"</p>
                      )}
                    </div>

                    <div className="flex justify-end gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => void startAiVoiceCall(voiceCall.order)}
                        className="px-4 py-2 rounded-full bg-[#e8f0fe] text-[#0b57d0] text-xs font-medium hover:bg-[#d3e3fd]"
                      >
                        {t(lang, 'পুনরায় AI কল টেস্ট করুন', 'Retry AI Call')}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (audioPlayerRef.current) audioPlayerRef.current.pause();
                          if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
                            window.speechSynthesis.cancel();
                          }
                          setVoiceCall(null);
                        }}
                        className="px-5 py-2 rounded-full bg-[#0b57d0] text-white text-xs font-medium hover:bg-[#0842a0]"
                      >
                        {t(lang, 'সম্পন্ন', 'Done')}
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
