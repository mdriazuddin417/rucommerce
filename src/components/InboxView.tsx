import { listedIds, shoppingRequest } from '../utils/catalogShopping';
import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CalendarPlus,
  CheckCircle2,
  ImagePlus,
  Mic,
  Plus,
  Send,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  Square,
  Trash2,
  Upload,
  UserCheck,
  Volume2,
  X,
  Zap,
} from 'lucide-react';
import type {
  AdminNotification,
  AiReplyResult,
  Appointment,
  Channel,
  ChatMessage,
  Conversation,
  KnowledgeEntry,
  LanguageCode,
  Order,
  Product,
  QuickReplyItem,
  WorkspaceProfile,
} from '../types';
import { t } from '../lib/i18n';
import { apiFetch } from '../lib/apiClient';
import { calculateOrderTotals, formatTaka, generateOrderNumber } from '../utils/commerce';
import { mergeDuplicateConversations } from '../utils/conversationThreads';
import {
  BUILT_IN_QUICK_REPLIES,
  formatCourierSummary,
  FRAUD_SUCCESS_THRESHOLD,
  type FraudCheckResult,
  type QuickReplyTemplate,
} from '../utils/fraudCheck';

interface InboxViewProps {
  lang: LanguageCode;
  workspace: WorkspaceProfile;
  products: Product[];
  kb: KnowledgeEntry[];
  conversations: Conversation[];
  messages: Record<string, ChatMessage[]>;
  quickReplies: QuickReplyItem[];
  ordersCount: number;
  onAppendMessage: (
    convId: string,
    msg: Omit<ChatMessage, 'id' | 'ownerId' | 'createdAt'>,
    convPatch?: Partial<Conversation>
  ) => Promise<ChatMessage>;
  onUpdateConversation: (convId: string, patch: Partial<Conversation>) => Promise<void>;
  onCreateConversation: (input: {
    customerName: string;
    channel: Channel;
    initialMessage: string;
  }) => Promise<Conversation>;
  onCreateOrder: (ord: Omit<Order, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>) => Promise<Order>;
  onCreateAppointment: (
    apt: Omit<Appointment, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>
  ) => Promise<Appointment>;
  onCreateNotification?: (
    notif: Omit<AdminNotification, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>
  ) => Promise<AdminNotification>;
  onSaveQuickReply: (input: { id?: string; label: string; text: string }) => Promise<QuickReplyItem>;
  onDeleteQuickReply: (replyId: string) => Promise<void>;
  onDeleteConversation?: (convId: string) => Promise<void>;
  onDecrementCredit: () => Promise<void>;
}

const CHANNEL_LABELS: Record<Channel, string> = {
  messenger: 'Messenger',
  instagram: 'Instagram',
  whatsapp: 'WhatsApp',
  comment: 'Comment',
};

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(String(reader.result || ''));
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

export function InboxView({
  lang,
  workspace,
  products,
  kb,
  conversations,
  messages,
  quickReplies,
  ordersCount,
  onAppendMessage,
  onUpdateConversation,
  onCreateConversation,
  onCreateOrder,
  onCreateAppointment,
  onCreateNotification,
  onSaveQuickReply,
  onDeleteQuickReply,
  onDeleteConversation,
  onDecrementCredit,
}: InboxViewProps) {
  const [channelFilter, setChannelFilter] = useState<'all' | Channel>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'human_needed'>('all');
  const [selectedId, setSelectedId] = useState<string>(conversations[0]?.id || '');
  const [composerMode, setComposerMode] = useState<'customer' | 'human'>('customer');
  const [draftText, setDraftText] = useState('');
  const [pendingImage, setPendingImage] = useState<{ dataUrl: string; mimeType: string; name: string } | null>(null);
  const [recording, setRecording] = useState(false);
  const [pendingAudio, setPendingAudio] = useState<{ dataUrl: string; mimeType: string; label: string } | null>(null);
  const [sending, setSending] = useState(false);
  const [checkingFraud, setCheckingFraud] = useState(false);
  const [lastFraudCheck, setLastFraudCheck] = useState<FraudCheckResult | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [actionToast, setActionToast] = useState<string | null>(null);
  const [lastAiResult, setLastAiResult] = useState<AiReplyResult | null>(null);
  const [newChatOpen, setNewChatOpen] = useState(false);
  const [newChatName, setNewChatName] = useState('');
  const [newChatChannel, setNewChatChannel] = useState<Channel>('messenger');
  const [newChatMsg, setNewChatMsg] = useState('');
  const [quickReplyOpen, setQuickReplyOpen] = useState(false);
  const [newQrLabel, setNewQrLabel] = useState('');
  const [newQrText, setNewQrText] = useState('');
  const [savingQr, setSavingQr] = useState(false);

  const fraudThreshold = workspace.fraudThreshold || FRAUD_SUCCESS_THRESHOLD;

  const handleInsertQuickReply = (text: string) => {
    setComposerMode('human');
    setDraftText(text);
    setQuickReplyOpen(false);
  };

  const handleAddCustomQuickReply = async () => {
    if (!newQrLabel.trim() || !newQrText.trim() || savingQr) return;
    setSavingQr(true);
    try {
      await onSaveQuickReply({
        label: newQrLabel.trim().slice(0, 40),
        text: newQrText.trim().slice(0, 600),
      });
      setNewQrLabel('');
      setNewQrText('');
    } finally {
      setSavingQr(false);
    }
  };

  const handleDeleteCustomQuickReply = async (id: string) => {
    await onDeleteQuickReply(id);
  };

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const audioInputRef = useRef<HTMLInputElement | null>(null);

  const mergedThreadState = useMemo(
    () => mergeDuplicateConversations(conversations, messages),
    [conversations, messages]
  );

  const filteredConversations = useMemo(() => {
    return mergedThreadState.conversations.filter((c) => {
      if (channelFilter !== 'all' && c.channel !== channelFilter) return false;
      if (statusFilter === 'human_needed' && c.status !== 'human_needed') return false;
      return true;
    });
  }, [mergedThreadState.conversations, channelFilter, statusFilter]);

  const activeConv =
    mergedThreadState.conversations.find((c) => c.id === selectedId) ||
    filteredConversations[0] ||
    mergedThreadState.conversations[0];
  const activeMessages = activeConv ? mergedThreadState.messages[activeConv.id] || [] : [];

  const handleImagePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const dataUrl = await blobToBase64(file);
    setPendingImage({ dataUrl, mimeType: file.type || 'image/jpeg', name: file.name });
    e.target.value = '';
  };

  const handleSampleImagePick = async (product: Product) => {
    setErrorMsg(null);
    try {
      const resp = await fetch(product.imageUrl);
      const blob = await resp.blob();
      const dataUrl = await blobToBase64(blob);
      setPendingImage({ dataUrl, mimeType: blob.type || 'image/jpeg', name: product.name });
      if (!draftText.trim()) {
        setDraftText(
          lang === 'bn'
            ? 'এই ছবির প্রোডাক্টটির দাম কত আর স্টকে কোন সাইজ আছে?'
            : 'What is the price of this item and what sizes are in stock?'
        );
      }
    } catch {
      setErrorMsg(t(lang, 'স্যাম্পল ছবি লোড করা যায়নি।', 'Could not load sample product image.'));
    }
  };

  const handleAudioFilePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const dataUrl = await blobToBase64(file);
    setPendingAudio({ dataUrl, mimeType: file.type || 'audio/mp3', label: file.name });
    e.target.value = '';
  };

  const toggleVoiceRecord = async () => {
    setErrorMsg(null);
    if (recording && mediaRecorderRef.current) {
      mediaRecorderRef.current.stop();
      setRecording(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mr = new MediaRecorder(stream);
      audioChunksRef.current = [];
      mr.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };
      mr.onstop = async () => {
        stream.getTracks().forEach((tr) => tr.stop());
        const blob = new Blob(audioChunksRef.current, { type: mr.mimeType || 'audio/webm' });
        const dataUrl = await blobToBase64(blob);
        setPendingAudio({
          dataUrl,
          mimeType: blob.type || 'audio/webm',
          label: t(lang, 'রেকর্ড করা ভয়েস নোট', 'Recorded voice note'),
        });
      };
      mr.start();
      mediaRecorderRef.current = mr;
      setRecording(true);
    } catch {
      setErrorMsg(
        t(
          lang,
          'মাইক্রোফোন অ্যাক্সেস পাওয়া যায়নি। নিচে অডিও ফাইল আপলোড বা টেক্সট ব্যবহার করুন।',
          'Microphone permission unavailable. Upload an audio file or type a message instead.'
        )
      );
    }
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeConv || sending) return;
    if (!draftText.trim() && !pendingImage && !pendingAudio) return;

    setErrorMsg(null);
    setActionToast(null);
    setSending(true);

    try {
      if (composerMode === 'human') {
        await onAppendMessage(
          activeConv.id,
          { sender: 'human', type: 'text', text: draftText.trim() },
          { status: 'ai_active', unreadCount: 0, handoffReason: '' }
        );
        setDraftText('');
        setSending(false);
        return;
      }

      // Send as Customer message
      const msgType = pendingImage ? 'image' : pendingAudio ? 'voice' : 'text';
      const displayText =
        draftText.trim() ||
        (pendingImage
          ? t(lang, 'ছবি পাঠিয়েছেন', 'Sent a product photo')
          : t(lang, 'ভয়েস মেসেজ পাঠিয়েছেন', 'Sent a voice note'));

      await onAppendMessage(
        activeConv.id,
        {
          sender: 'customer',
          type: msgType,
          text: displayText,
          imageUrl: pendingImage?.dataUrl,
        },
        { unreadCount: 1 }
      );

      const historyPayload = activeMessages.slice(-30).map((m) => ({
        sender: m.sender,
        text: m.sender === 'customer' ? m.transcript || m.text : m.text,
      }));

      const resp = await apiFetch('/api/ai/reply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: draftText.trim(),
          imageBase64: pendingImage?.dataUrl,
          imageMimeType: pendingImage?.mimeType,
          audioBase64: pendingAudio?.dataUrl,
          audioMimeType: pendingAudio?.mimeType,
          channel: activeConv.channel,
          history: historyPayload,
          inventory: products,
          knowledgeBase: kb,
          config: {
            businessName: workspace.businessName,
            businessType: workspace.businessType,
            agentTone: workspace.agentTone,
            defaultLang: workspace.defaultLang,
            deliveryInsideDhaka: workspace.deliveryInsideDhaka,
            deliveryOutsideDhaka: workspace.deliveryOutsideDhaka,
          },
        }),
      });

      const data = await resp.json();
      if (!resp.ok) {
        throw new Error(data.error || 'Gemini AI reply failed.');
      }

      const aiResult = data as AiReplyResult;
      setLastAiResult(aiResult);

      if (workspace.autoReplyEnabled) {
        await onAppendMessage(
          activeConv.id,
          {
            sender: 'ai',
            type: 'text',
            text: aiResult.reply,
            transcript: aiResult.transcript || undefined,
            detectedIntent: aiResult.intent,
          },
          {
            status: aiResult.needsHumanTransfer ? 'human_needed' : 'ai_active',
            intent: aiResult.intent,
            handoffReason: aiResult.handoffReason || '',
            unreadCount: aiResult.needsHumanTransfer ? 1 : 0,
          }
        );
        await onDecrementCredit();
      } else {
        await onUpdateConversation(activeConv.id, {
          status: aiResult.needsHumanTransfer ? 'human_needed' : activeConv.status,
          intent: aiResult.intent,
          handoffReason: aiResult.handoffReason || '',
        });
      }

      setDraftText('');
      setPendingImage(null);
      setPendingAudio(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setSending(false);
    }
  };

  const handleConfirmExtractedOrder = async () => {
    if (!lastAiResult?.extractedOrder || !activeConv || checkingFraud) return;
    const eo = lastAiResult.extractedOrder;
    const matchedProd =
      products.find((p) => p.id === (eo.productId || lastAiResult.matchedProductId));
    if (!matchedProd || shoppingRequest(eo.customerName || '') || !eo.isComplete || !Number.isInteger(eo.quantity) || eo.quantity < 1 || eo.quantity > matchedProd.stock || !eo.phone?.trim() || !eo.address?.trim() || !eo.customerName?.trim()) {
      setErrorMsg(t(lang, 'পণ্য, নাম, ফোন ও ঠিকানা যাচাই করুন।', 'Verify the product, name, phone and address.'));
      return;
    }
    const qty = Math.max(1, eo.quantity || 1);
    const addr = eo.address.trim();
    const phone = eo.phone.trim();
    const customerName = eo.customerName || activeConv.customerName;
    const itemsSummary = `${eo.productName || matchedProd?.name || 'Item'}${eo.size ? ` (Size ${eo.size})` : ''} x ${qty}`;

    setErrorMsg(null);
    setActionToast(null);
    setCheckingFraud(true);

    try {
      // Mandatory Fraud / Fake Order Check before creating order
      const fraudResp = await apiFetch('/api/orders/fraud-check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone, threshold: fraudThreshold }),
      });
      const fraudData = await fraudResp.json();
      if (!fraudResp.ok) {
        throw new Error(fraudData.error || 'Courier fraud check failed.');
      }
      const check = fraudData as FraudCheckResult;
      setLastFraudCheck(check);

      if (workspace.adminReviewEnabled || !check.passesThreshold) {
        const summary = formatCourierSummary(check);
        if (onCreateNotification) {
          await onCreateNotification({
            type: check.passesThreshold ? 'order_hold' : 'fraud_alert',
            title: check.passesThreshold ? t(lang, 'অর্ডার রিভিউ', 'Admin review requested') : t(
              lang,
              `অর্ডার হোল্ড: ${check.overallSuccessRate}% ডেলিভারি রেট`,
              `Order Held: ${check.overallSuccessRate}% Delivery Rate`
            ),
            message: check.passesThreshold ? itemsSummary : t(
              lang,
              `${customerName} (${check.phone})-এর কুরিয়ার সাকসেস রেট ${check.overallSuccessRate}% (সর্বনিম্ন ${fraudThreshold}% প্রয়োজন)। অগ্রিম ডেলিভারি চার্জ যাচাই করে অর্ডার কনফার্ম করুন।`,
              `${customerName} (${check.phone}) scored ${check.overallSuccessRate}% across couriers (minimum ${fraudThreshold}% required). Verify advance delivery fee or review before creating order.`
            ),
            customerName,
            phone: check.phone,
            address: addr,
            productId: matchedProd?.id || '',
            productName: eo.productName || matchedProd?.name || 'Item',
            quantity: qty,
            size: eo.size || '',
            itemsSummary,
            sourceChannel: activeConv.channel,
            successRate: check.overallSuccessRate,
            courierSummary: summary,
            status: 'unread',
          });
        }
        setLastAiResult(null);
        setErrorMsg(
          check.passesThreshold ? t(lang, 'রিভিউয়ের জন্য নোটিফিকেশনে পাঠানো হয়েছে।', 'Sent to Notifications for review.') : t(
            lang,
            `অর্ডার হোল্ড হয়েছে! ডেলিভারি সাকসেস রেট মাত্র ${check.overallSuccessRate}% (${fraudThreshold}%-এর কম)। অ্যাডমিন নোটিফিকেশনে পাঠানো হয়েছে।`,
            `Order held for admin review! Courier success rate is ${check.overallSuccessRate}% (below ${fraudThreshold}%). Sent to Notifications.`
          )
        );
        return;
      }

      // >= threshold -> Safe to create order automatically
      const totals = calculateOrderTotals(
        matchedProd?.price || 0,
        qty,
        addr,
        workspace.deliveryInsideDhaka,
        workspace.deliveryOutsideDhaka
      );
      const orderNum = generateOrderNumber(ordersCount);
      await onCreateOrder({
        orderNumber: orderNum,
        customerId: activeConv.customerId,
        customerName,
        phone: check.phone,
        address: addr,
        itemsSummary,
        productId: matchedProd?.id || '',
        quantity: qty,
        subtotal: totals.subtotal,
        deliveryCharge: totals.deliveryCharge,
        totalAmount: totals.totalAmount,
        status: 'pending',
        courierProvider: 'none',
        trackingId: '',
        paymentMethod: 'cod',
        fraudScore: check.overallSuccessRate,
        sourceChannel: activeConv.channel,
      });
      setActionToast(
        workspace.autoCallEnabled
          ? t(
              lang,
              `কুরিয়ার যাচাই সফল (${check.overallSuccessRate}%) — অর্ডার ${orderNum} পেন্ডিং রয়েছে; অর্ডার পেজ থেকে অটো AI কল কনফার্মেশন সম্পন্ন করুন।`,
              `Verified ${check.overallSuccessRate}% delivery rate — Order ${orderNum} created as Pending for AI Voice Call confirmation.`
            )
          : t(
              lang,
              `কুরিয়ার যাচাই সফল (${check.overallSuccessRate}%) — অর্ডার ${orderNum} তৈরি হয়েছে ও স্টক আপডেট হয়েছে।`,
              `Verified ${check.overallSuccessRate}% delivery rate — Order ${orderNum} created and inventory updated.`
            )
      );
      setLastAiResult(null);
      setLastFraudCheck(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setCheckingFraud(false);
    }
  };

  const handleConfirmExtractedAppointment = async () => {
    if (!lastAiResult?.extractedAppointment || !activeConv) return;
    const ea = lastAiResult.extractedAppointment;
    await onCreateAppointment({
      customerName: ea.customerName || activeConv.customerName,
      phone: ea.phone || '01700000000',
      serviceName: ea.serviceName || 'Consultation',
      staffName: 'Assigned Specialist',
      dateStr: ea.dateStr || '2026-12-29',
      timeStr: ea.timeStr || '04:00 PM',
      notes: 'Auto-booked from AI Inbox',
      fee: 500,
      status: 'confirmed',
    });
    setActionToast(t(lang, 'অ্যাপয়েন্টমেন্ট সফলভাবে বুক হয়েছে।', 'Appointment booked from conversation.'));
    setLastAiResult(null);
  };

  const handleCreateNewChat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newChatName.trim() || !newChatMsg.trim()) return;
    const conv = await onCreateConversation({
      customerName: newChatName.trim(),
      channel: newChatChannel,
      initialMessage: newChatMsg.trim(),
    });
    setSelectedId(conv.id);
    setNewChatName('');
    setNewChatMsg('');
    setNewChatOpen(false);
  };

  const matchedProduct = lastAiResult?.matchedProductId
    ? products.find((p) => p.id === lastAiResult.matchedProductId)
    : undefined;

  return (
    <div className="space-y-4">
      {/* Top Filters & Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center p-1 rounded-full bg-[#eef2f8] border border-[#e0e3e7]">
            {(['all', 'messenger', 'instagram', 'whatsapp', 'comment'] as const).map((ch) => (
              <button
                key={ch}
                type="button"
                onClick={() => setChannelFilter(ch)}
                className={`px-3 py-1 rounded-full text-xs font-medium transition-colors whitespace-nowrap ${
                  channelFilter === ch
                    ? 'bg-white text-[#0b57d0] shadow-xs'
                    : 'text-[#444746] hover:text-[#1f1f1f]'
                }`}
              >
                {ch === 'all' ? t(lang, 'সব চ্যানেল', 'All') : CHANNEL_LABELS[ch]}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setStatusFilter(statusFilter === 'human_needed' ? 'all' : 'human_needed')}
            className={`px-3.5 py-1.5 rounded-full text-xs font-medium border transition-colors whitespace-nowrap ${
              statusFilter === 'human_needed'
                ? 'bg-[#ffdfba] border-[#e8a85e] text-[#8f4e00]'
                : 'bg-white border-[#c4c7c5] text-[#444746] hover:bg-[#f3f6fc]'
            }`}
          >
            {t(lang, 'হিউম্যান ট্রান্সফার', 'Needs Human')}
          </button>
        </div>

        <button
          type="button"
          onClick={() => setNewChatOpen(true)}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-white border border-[#c4c7c5] text-sm font-medium text-[#1f1f1f] hover:bg-[#f3f6fc] transition-colors whitespace-nowrap"
        >
          <Plus className="w-4 h-4" />
          {t(lang, 'নতুন চ্যাট', 'New Chat')}
        </button>
      </div>

      {/* Main 3-Column Inbox Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 min-h-[640px]">
        {/* Left: Conversation List */}
        <div className="lg:col-span-3 bg-white rounded-3xl border border-[#e0e3e7] overflow-hidden flex flex-col">
          <div className="px-4 py-3.5 border-b border-[#e0e3e7] flex items-center justify-between">
            <span className="text-sm font-semibold text-[#1f1f1f]">
              {t(lang, 'মেসেজ তালিকা', 'Conversations')}
            </span>
            <span className="text-xs font-mono tabular-nums text-[#5f6368]">
              {filteredConversations.length}
            </span>
          </div>
          <div className="flex-1 overflow-y-auto divide-y divide-[#eef0f2]">
            {filteredConversations.length === 0 ? (
              <div className="p-6 text-center text-sm text-[#5f6368]">
                {t(lang, 'কোনো মেসেজ পাওয়া যায়নি।', 'No conversations match this filter.')}
              </div>
            ) : (
              filteredConversations.map((cv) => {
                const isSelected = activeConv?.id === cv.id;
                return (
                  <button
                    key={cv.id}
                    type="button"
                    onClick={() => {
                      setSelectedId(cv.id);
                      setLastAiResult(null);
                      setErrorMsg(null);
                    }}
                    className={`w-full text-left px-4 py-3.5 transition-colors ${
                      isSelected ? 'bg-[#e8f0fe]' : 'hover:bg-[#f8f9fa]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-[#1f1f1f] truncate">
                        {cv.customerName}
                      </span>
                      <span className="text-[11px] text-[#5f6368] shrink-0">
                        {CHANNEL_LABELS[cv.channel]}
                      </span>
                    </div>
                    <p className="text-xs text-[#444746] mt-1 line-clamp-2">{cv.lastMessage}</p>
                    <div className="mt-1.5 flex items-center gap-2 text-[11px] text-[#5f6368]">
                      <span>
                        {cv.status === 'human_needed'
                          ? t(lang, 'হিউম্যান দরকার', 'Human needed')
                          : cv.status === 'resolved'
                          ? t(lang, 'সমাধান হয়েছে', 'Resolved')
                          : t(lang, 'AI সক্রিয়', 'AI active')}
                      </span>
                      {cv.intent && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{cv.intent.replace('_', ' ')}</span>
                        </>
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Center: Active Thread & Multimodal Composer */}
        <div className="lg:col-span-6 bg-white rounded-3xl border border-[#e0e3e7] flex flex-col overflow-hidden">
          {activeConv ? (
            <>
              {/* Thread Header */}
              <div className="px-5 py-3.5 border-b border-[#e0e3e7] flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="text-[15px] font-semibold text-[#1f1f1f] truncate">
                    {activeConv.customerName}
                  </h3>
                  <p className="text-xs text-[#444746]">
                    {CHANNEL_LABELS[activeConv.channel]}
                    {' · '}
                    {activeConv.status === 'human_needed'
                      ? t(lang, 'হিউম্যান হ্যান্ডঅফ', 'Escalated to human')
                      : activeConv.status === 'resolved'
                      ? t(lang, 'সমাধান হয়েছে', 'Resolved')
                      : t(lang, '২৪/৭ AI অটো রিপ্লাই চালু', '24/7 AI auto-reply')}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {activeConv.status === 'human_needed' ? (
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateConversation(activeConv.id, { status: 'ai_active', handoffReason: '' })
                      }
                      className="px-3 py-1.5 rounded-full bg-[#d3e3fd] text-[#041e49] text-xs font-medium hover:bg-[#c2d7fb] whitespace-nowrap"
                    >
                      {t(lang, 'AI-তে ফিরিয়ে দিন', 'Return to AI')}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateConversation(activeConv.id, {
                          status: 'human_needed',
                          handoffReason: t(lang, 'ম্যানুয়ালি হিউম্যান এজেন্টে স্থানান্তরিত', 'Manually escalated to human moderator'),
                        })
                      }
                      className="px-3 py-1.5 rounded-full border border-[#c4c7c5] text-[#1f1f1f] text-xs font-medium hover:bg-[#f3f6fc] whitespace-nowrap"
                    >
                      {t(lang, 'হিউম্যান ট্রান্সফার', 'Transfer to Human')}
                    </button>
                  )}
                  {onDeleteConversation && (
                    <button
                      type="button"
                      onClick={() => {
                        if (confirm(t(lang, 'এই চ্যাট থ্রেডটি মুছে ফেলতে চান?', 'Delete this conversation thread?'))) {
                          void onDeleteConversation(activeConv.id);
                        }
                      }}
                      className="p-1.5 rounded-full border border-[#c4c7c5] text-[#b3261e] hover:bg-[#fce8e6]"
                      title={t(lang, 'চ্যাট মুছুন', 'Delete chat')}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>

              {/* Human Escalation Alert */}
              {activeConv.status === 'human_needed' && (
                <div className="px-5 py-2.5 bg-[#ffdfba]/60 border-b border-[#e8c391] flex items-center justify-between gap-3 text-xs text-[#693a00]">
                  <span className="flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>
                      {activeConv.handoffReason ||
                        t(lang, 'অভিযোগ বা রিফান্ডের জন্য হিউম্যান এজেন্টের সহায়তা প্রয়োজন।', 'Human agent needed for this conversation.')}
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setComposerMode('human')}
                    className="font-semibold underline whitespace-nowrap"
                  >
                    {t(lang, 'এজেন্ট হিসেবে উত্তর দিন', 'Reply as human')}
                  </button>
                </div>
              )}

              {/* Messages */}
              <div className="flex-1 overflow-y-auto p-5 space-y-4 bg-[#f8f9fa]/60 max-h-[420px]">
                {activeMessages.map((msg) => {
                  const isCustomer = msg.sender === 'customer';
                  const isHuman = msg.sender === 'human';
                  const ids = msg.sender === 'ai' ? listedIds([msg], products) : undefined;
                  return (
                    <div
                      key={msg.id}
                      className={`flex flex-col ${isCustomer ? 'items-start' : 'items-end'}`}
                    >
                      <span className="text-[11px] text-[#5f6368] mb-1 px-1 flex items-center gap-1.5">
                        {isCustomer ? activeConv.customerName : isHuman ? t(lang, 'হিউম্যান এজেন্ট', 'Human Agent') : 'RUcommerce AI'}
                        {msg.detectedIntent && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{msg.detectedIntent.replace('_', ' ')}</span>
                          </>
                        )}
                      </span>
                      <div
                        className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-[14px] leading-relaxed ${
                          isCustomer
                            ? 'bg-white border border-[#e0e3e7] text-[#1f1f1f] rounded-tl-sm'
                            : isHuman
                            ? 'bg-[#c4eed0] text-[#072711] rounded-tr-sm'
                            : 'bg-[#d3e3fd] text-[#041e49] rounded-tr-sm'
                        }`}
                      >
                        {msg.imageUrl && (
                          <img
                            src={msg.imageUrl}
                            alt="Customer attachment"
                            referrerPolicy="no-referrer"
                            className="w-40 h-40 object-cover rounded-xl mb-2 border border-black/10"
                          />
                        )}
                        {msg.type === 'voice' && (
                          <div className="flex items-center gap-2 text-xs font-medium text-[#0b57d0] mb-1">
                            <Volume2 className="w-3.5 h-3.5" />
                            {t(lang, 'ভয়েস মেসেজ', 'Voice note')}
                          </div>
                        )}
                        {!!ids?.length && (
                          <div className="flex flex-wrap gap-2 mb-2">
                            {ids.map((id, index) => {
                              const product = products.find(p => p.id === id);
                              return product?.imageUrl && (
                                <figure key={id} className="w-24 text-xs">
                                  <img className="rounded-xl aspect-square object-contain bg-white" alt={product.name}
                                    src={product.imageUrl} loading="lazy" referrerPolicy="no-referrer" />
                                  <figcaption>{index + 1}. ৳{product.price}</figcaption>
                                </figure>
                              );
                            })}
                          </div>
                        )}
                        <p className="whitespace-pre-wrap">{msg.text}</p>
                        {msg.transcript && (
                          <p className="text-xs mt-1.5 pt-1.5 border-t border-black/10 text-[#444746]">
                            {t(lang, 'ভয়েস ট্রান্সক্রিপ্ট:', 'Voice transcript:')} {msg.transcript}
                          </p>
                        )}
                      </div>
                    </div>
                  );
                })}
                {sending && (
                  <div className="flex justify-end">
                    <div className="px-4 py-2.5 rounded-2xl bg-[#eef2f8] text-xs text-[#444746] flex items-center gap-2">
                      <img src="/favicon.ico" alt="RUcommerce" className="w-4 h-4 rounded-xs object-contain" />
                      {t(lang, 'Gemini AI ইনভেন্টরি ও নলেজ বেস চেক করে উত্তর তৈরি করছে...', 'Gemini AI is checking inventory and knowledge base...')}
                    </div>
                  </div>
                )}
              </div>

              {/* Error / Success feedback */}
              {errorMsg && (
                <div className="px-5 py-2 bg-[#f9dedc] text-[#b3261e] text-xs border-t border-[#f2b8b5]">
                  {errorMsg}
                </div>
              )}
              {actionToast && (
                <div className="px-5 py-2 bg-[#c4eed0] text-[#072711] text-xs border-t border-[#9bd8af] flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  {actionToast}
                </div>
              )}

              {/* Quick Sample Attachments (for testing Image & Voice AI immediately) */}
              {composerMode === 'customer' && (
                <div className="px-4 pt-2.5 pb-1 border-t border-[#e0e3e7] flex items-center gap-2 overflow-x-auto text-xs">
                  <span className="text-[#5f6368] shrink-0">
                    {t(lang, 'দ্রুত ছবি টেস্ট:', 'Test photo:')}
                  </span>
                  {products.slice(0, 3).map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => handleSampleImagePick(p)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#f3f6fc] text-[#1f1f1f] hover:bg-[#e8f0fe] transition-colors whitespace-nowrap shrink-0"
                    >
                      <img
                        src={p.imageUrl}
                        alt={p.name}
                        referrerPolicy="no-referrer"
                        className="w-4 h-4 rounded-full object-cover"
                      />
                      {p.name.split(' ').slice(0, 2).join(' ')}
                    </button>
                  ))}
                </div>
              )}

              {/* Composer */}
              <form onSubmit={handleSend} className="relative p-4 pt-2.5 space-y-2.5 bg-white border-t border-[#eef0f2]">
                {/* Quick Reply Templates Bar */}
                <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                  <button
                    type="button"
                    onClick={() => setQuickReplyOpen((v) => !v)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-semibold border transition-colors whitespace-nowrap shrink-0 ${
                      quickReplyOpen
                        ? 'bg-[#d3e3fd] border-[#0b57d0] text-[#041e49]'
                        : 'bg-[#f3f6fc] border-[#e0e3e7] text-[#0b57d0] hover:bg-[#e8f0fe]'
                    }`}
                  >
                    <Zap className="w-3.5 h-3.5" />
                    {t(lang, 'কুইক রিপ্লাই টেমপ্লেট', 'Quick Replies')}
                  </button>
                  {BUILT_IN_QUICK_REPLIES.slice(0, 4).map((qr: QuickReplyTemplate) => (
                    <button
                      key={qr.id}
                      type="button"
                      onClick={() => handleInsertQuickReply(lang === 'bn' ? qr.textBn : qr.textEn)}
                      className="px-2.5 py-1 rounded-full bg-[#f8f9fa] border border-[#e0e3e7] hover:bg-[#e8f0fe] hover:border-[#c2d7fb] text-[11px] text-[#444746] hover:text-[#041e49] transition-colors whitespace-nowrap shrink-0"
                    >
                      {lang === 'bn' ? qr.labelBn : qr.labelEn}
                    </button>
                  ))}
                </div>

                {/* Expandable Quick Replies Panel (Built-in + KB + Custom) */}
                {quickReplyOpen && (
                  <div className="p-3.5 rounded-2xl bg-[#f8f9fa] border border-[#d3e3fd] space-y-3 max-h-[260px] overflow-y-auto">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-[#041e49]">
                        {t(lang, 'প্রি-সেভড কুইক রিপ্লাই (ক্লিক করলে বক্সে বসবে)', 'Saved Quick Reply Templates (Click to insert)')}
                      </span>
                      <button
                        type="button"
                        onClick={() => setQuickReplyOpen(false)}
                        aria-label="Close quick replies"
                        className="p-1 rounded-full hover:bg-[#e0e3e7] text-[#444746]"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {BUILT_IN_QUICK_REPLIES.map((qr) => (
                        <button
                          key={qr.id}
                          type="button"
                          onClick={() => handleInsertQuickReply(lang === 'bn' ? qr.textBn : qr.textEn)}
                          className="text-left p-2.5 rounded-xl bg-white border border-[#e0e3e7] hover:border-[#0b57d0] hover:bg-[#f3f6fc] transition-colors"
                        >
                          <p className="text-[11px] font-semibold text-[#0b57d0]">
                            {lang === 'bn' ? qr.labelBn : qr.labelEn}
                          </p>
                          <p className="text-[11px] text-[#444746] mt-0.5 line-clamp-2">
                            {lang === 'bn' ? qr.textBn : qr.textEn}
                          </p>
                        </button>
                      ))}

                      {quickReplies.map((cr) => (
                        <div
                          key={cr.id}
                          className="p-2.5 rounded-xl bg-white border border-[#e0e3e7] flex items-start justify-between gap-2"
                        >
                          <button
                            type="button"
                            onClick={() => handleInsertQuickReply(cr.text)}
                            className="text-left min-w-0 flex-1"
                          >
                            <p className="text-[11px] font-semibold text-[#146c2e] truncate">{cr.label}</p>
                            <p className="text-[11px] text-[#444746] mt-0.5 line-clamp-2">{cr.text}</p>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteCustomQuickReply(cr.id)}
                            aria-label={`Delete template ${cr.label}`}
                            className="p-1 text-[#5f6368] hover:text-[#b3261e]"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}

                      {kb.filter((k) => k.active).slice(0, 4).map((k) => (
                        <button
                          key={k.id}
                          type="button"
                          onClick={() => handleInsertQuickReply(k.answer)}
                          className="text-left p-2.5 rounded-xl bg-white border border-[#e0e3e7] hover:border-[#0b57d0] hover:bg-[#f3f6fc] transition-colors"
                        >
                          <p className="text-[11px] font-semibold text-[#1f1f1f] truncate">
                            KB: {k.question}
                          </p>
                          <p className="text-[11px] text-[#444746] mt-0.5 line-clamp-2">{k.answer}</p>
                        </button>
                      ))}
                    </div>

                    {/* Add cloud-synced quick reply */}
                    <div className="pt-2 border-t border-[#e0e3e7] space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-[11px] font-medium text-[#444746]">
                          {t(lang, '+ নিজের নতুন কুইক রিপ্লাই ক্লাউডে সেভ করুন', '+ Save custom quick reply to cloud')}
                        </p>
                        <span className="text-[10px] font-medium text-[#146c2e]">
                          {t(lang, 'সব ডিভাইসে সিঙ্কড', 'Cloud synced')}
                        </span>
                      </div>
                      <div className="flex flex-col sm:flex-row gap-1.5">
                        <input
                          type="text"
                          value={newQrLabel}
                          onChange={(e) => setNewQrLabel(e.target.value)}
                          placeholder={t(lang, 'শর্ট নাম (যেমন: অফার)', 'Label (e.g. Eid Offer)')}
                          className="sm:w-36 px-3 py-1.5 rounded-full bg-white border border-[#c4c7c5] text-[11px]"
                        />
                        <input
                          type="text"
                          value={newQrText}
                          onChange={(e) => setNewQrText(e.target.value)}
                          placeholder={t(lang, 'রিপ্লাই মেসেজ লিখুন...', 'Template reply text...')}
                          className="flex-1 px-3 py-1.5 rounded-full bg-white border border-[#c4c7c5] text-[11px]"
                        />
                        <button
                          type="button"
                          onClick={() => void handleAddCustomQuickReply()}
                          disabled={savingQr || !newQrLabel.trim() || !newQrText.trim()}
                          className="px-3.5 py-1.5 rounded-full bg-[#0b57d0] text-white text-[11px] font-medium disabled:opacity-40 whitespace-nowrap"
                        >
                          {savingQr ? t(lang, 'সেভ...', 'Saving...') : t(lang, 'সেভ', 'Save')}
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                <div className="flex items-center justify-between gap-2">
                  <div className="inline-flex items-center p-0.5 rounded-full bg-[#eef2f8]">
                    <button
                      type="button"
                      onClick={() => setComposerMode('customer')}
                      className={`px-3 py-1 rounded-full text-[11px] font-medium whitespace-nowrap ${
                        composerMode === 'customer' ? 'bg-white text-[#0b57d0] shadow-xs' : 'text-[#444746]'
                      }`}
                    >
                      {t(lang, 'কাস্টমার মেসেজ (AI টেস্ট)', 'Simulate Customer')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setComposerMode('human')}
                      className={`px-3 py-1 rounded-full text-[11px] font-medium whitespace-nowrap ${
                        composerMode === 'human' ? 'bg-white text-[#146c2e] shadow-xs' : 'text-[#444746]'
                      }`}
                    >
                      {t(lang, 'হিউম্যান এজেন্ট রিপ্লাই', 'Reply as Human')}
                    </button>
                  </div>

                  {pendingImage && (
                    <span className="inline-flex items-center gap-1.5 text-xs text-[#0b57d0]">
                      <span>{pendingImage.name}</span>
                      <button type="button" onClick={() => setPendingImage(null)} aria-label="Remove image">
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </span>
                  )}
                  {pendingAudio && (
                    <span className="inline-flex items-center gap-1.5 text-xs text-[#0b57d0]">
                      <span>{pendingAudio.label}</span>
                      <button type="button" onClick={() => setPendingAudio(null)} aria-label="Remove audio">
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handleImagePick}
                    className="hidden"
                  />
                  <input
                    ref={audioInputRef}
                    type="file"
                    accept="audio/*"
                    onChange={handleAudioFilePick}
                    className="hidden"
                  />

                  {composerMode === 'customer' && (
                    <>
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        title={t(lang, 'প্রোডাক্ট ছবি পাঠান', 'Upload product image')}
                        aria-label="Upload product image"
                        className="p-2.5 rounded-full bg-[#f3f6fc] text-[#444746] hover:bg-[#e8f0fe] hover:text-[#0b57d0] transition-colors shrink-0"
                      >
                        <ImagePlus className="w-[18px] h-[18px]" />
                      </button>
                      <button
                        type="button"
                        onClick={toggleVoiceRecord}
                        title={recording ? 'Stop recording' : t(lang, 'ভয়েস মেসেজ রেকর্ড করুন', 'Record voice note')}
                        aria-label={recording ? 'Stop voice recording' : 'Record voice note'}
                        className={`p-2.5 rounded-full transition-colors shrink-0 ${
                          recording
                            ? 'bg-[#b3261e] text-white'
                            : 'bg-[#f3f6fc] text-[#444746] hover:bg-[#e8f0fe] hover:text-[#0b57d0]'
                        }`}
                      >
                        {recording ? <Square className="w-[18px] h-[18px]" /> : <Mic className="w-[18px] h-[18px]" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => audioInputRef.current?.click()}
                        title={t(lang, 'ভয়েস অডিও ফাইল আপলোড করুন', 'Upload voice audio file')}
                        aria-label="Upload voice audio file"
                        className="p-2.5 rounded-full bg-[#f3f6fc] text-[#444746] hover:bg-[#e8f0fe] hover:text-[#0b57d0] transition-colors shrink-0"
                      >
                        <Upload className="w-[18px] h-[18px]" />
                      </button>
                    </>
                  )}

                  <input
                    type="text"
                    value={draftText}
                    onChange={(e) => setDraftText(e.target.value)}
                    placeholder={
                      composerMode === 'customer'
                        ? t(lang, 'বাংলা, Banglish বা English-এ কাস্টমারের মেসেজ লিখুন...', 'Type customer message in Bangla, Banglish, or English...')
                        : t(lang, 'হিউম্যান এজেন্ট হিসেবে রিপ্লাই লিখুন...', 'Type human moderator reply...')
                    }
                    className="flex-1 min-w-0 px-4 py-2.5 rounded-full bg-[#f3f6fc] border border-[#e0e3e7] text-sm focus:outline-none focus:border-[#0b57d0] focus:bg-white"
                  />

                  <button
                    type="submit"
                    disabled={sending || (!draftText.trim() && !pendingImage && !pendingAudio)}
                    aria-label="Send message"
                    className="p-2.5 rounded-full bg-[#0b57d0] text-white hover:bg-[#0842a0] disabled:opacity-40 transition-colors shrink-0"
                  >
                    <Send className="w-[18px] h-[18px]" />
                  </button>
                </div>
              </form>
            </>
          ) : (
            <div className="flex-1 flex items-center justify-center p-8 text-sm text-[#5f6368]">
              {t(lang, 'একটি চ্যাট নির্বাচন করুন।', 'Select a conversation to begin.')}
            </div>
          )}
        </div>

        {/* Right: Live AI Extraction & Inventory Inspector */}
        <div className="lg:col-span-3 space-y-4">
          <div className="bg-white rounded-3xl border border-[#e0e3e7] p-5 space-y-4">
            <h3 className="text-sm font-semibold text-[#1f1f1f]">
              {t(lang, 'AI বিশ্লেষণ ও অ্যাকশন', 'AI Detection & Actions')}
            </h3>

            {!lastAiResult ? (
              <p className="text-xs text-[#5f6368] leading-relaxed">
                {t(
                  lang,
                  'কাস্টমারের কোনো টেক্সট, ছবি বা ভয়েস নোট পাঠালে Gemini এখানে শনাক্ত করা প্রোডাক্ট, অর্ডারের তথ্য, অ্যাপয়েন্টমেন্ট বা হিউম্যান ট্রান্সফার কারণ দেখাবে।',
                  'Send a customer text, photo, or voice note to inspect Gemini intent detection, matched inventory, extracted orders, or handoff triggers.'
                )}
              </p>
            ) : (
              <div className="space-y-4 text-xs">
                <div className="space-y-1">
                  <p className="text-[#5f6368]">{t(lang, 'শনাক্তকৃত উদ্দেশ্য', 'Detected intent')}</p>
                  <p className="font-semibold text-[#1f1f1f] text-sm">{lastAiResult.intent.replace('_', ' ')}</p>
                </div>

                {matchedProduct && (
                  <div className="p-3 rounded-2xl bg-[#f3f6fc] space-y-2">
                    <div className="flex items-center gap-2.5">
                      <img
                        src={matchedProduct.imageUrl}
                        alt={matchedProduct.name}
                        referrerPolicy="no-referrer"
                        className="w-11 h-11 rounded-xl object-cover shrink-0"
                      />
                      <div className="min-w-0">
                        <p className="font-semibold text-[#1f1f1f] truncate">{matchedProduct.name}</p>
                        <p className="text-[#444746] font-mono tabular-nums">
                          {formatTaka(matchedProduct.price)} · {t(lang, 'স্টক', 'Stock')}: {matchedProduct.stock}
                        </p>
                      </div>
                    </div>
                  </div>
                )}

                {lastAiResult.needsHumanTransfer && (
                  <div className="p-3 rounded-2xl bg-[#ffdfba]/70 text-[#693a00] space-y-1">
                    <p className="font-semibold flex items-center gap-1.5">
                      <UserCheck className="w-3.5 h-3.5" />
                      {t(lang, 'হিউম্যান এজেন্টে স্থানান্তরিত', 'Transferred to Human Agent')}
                    </p>
                    <p>{lastAiResult.handoffReason}</p>
                  </div>
                )}

                {(lastAiResult.extractedOrder?.phone || lastAiResult.extractedOrder?.address) && (
                  <div className="p-3.5 rounded-2xl bg-[#e8f0fe] space-y-2">
                    <p className="font-semibold text-[#041e49] flex items-center gap-1.5">
                      <ShoppingBag className="w-3.5 h-3.5" />
                      {t(lang, 'স্বয়ংক্রিয় অর্ডার তথ্য', 'Extracted Order')}
                    </p>
                    <div className="space-y-0.5 text-[#1f1f1f]">
                      <p>{lastAiResult.extractedOrder.customerName || activeConv?.customerName}</p>
                      <p className="font-mono">{lastAiResult.extractedOrder.phone}</p>
                      <p>{lastAiResult.extractedOrder.address}</p>
                      <p>
                        {lastAiResult.extractedOrder.productName || matchedProduct?.name} ×{' '}
                        {lastAiResult.extractedOrder.quantity || 1}
                      </p>
                    </div>
                    {lastFraudCheck && lastFraudCheck.phone.endsWith((lastAiResult.extractedOrder.phone || '').slice(-6)) && (
                      <div
                        className={`p-2 rounded-xl text-[11px] flex items-center gap-1.5 ${
                          lastFraudCheck.passesThreshold
                            ? 'bg-[#c4eed0] text-[#072711]'
                            : 'bg-[#ffdfba] text-[#693a00]'
                        }`}
                      >
                        {lastFraudCheck.passesThreshold ? (
                          <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                        ) : (
                          <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                        )}
                        <span>
                          {lastFraudCheck.overallSuccessRate}%{' '}
                          {lastFraudCheck.passesThreshold
                            ? t(lang, 'নিরাপদ', 'Trusted')
                            : t(lang, 'রিভিউ দরকার (নোটিফিকেশনে পাঠানো হয়েছে)', 'Held — sent to Notifications')}
                        </span>
                      </div>
                    )}
                    <button
                      type="button"
                      disabled={checkingFraud}
                      onClick={handleConfirmExtractedOrder}
                      className="w-full py-2 rounded-full bg-[#0b57d0] text-white font-medium hover:bg-[#0842a0] disabled:opacity-50 transition-colors"
                    >
                      {checkingFraud
                        ? t(lang, 'ফ্রড চেক চলছে...', 'Checking courier history...')
                        : t(lang, 'ফ্রড চেক করে অর্ডার কনফার্ম', 'Verify & Confirm Order')}
                    </button>
                  </div>
                )}

                {(lastAiResult.extractedAppointment?.serviceName &&
                  lastAiResult.extractedAppointment?.dateStr) && (
                  <div className="p-3.5 rounded-2xl bg-[#c4eed0]/60 space-y-2">
                    <p className="font-semibold text-[#072711] flex items-center gap-1.5">
                      <CalendarPlus className="w-3.5 h-3.5" />
                      {t(lang, 'সার্ভিস অ্যাপয়েন্টমেন্ট', 'Extracted Appointment')}
                    </p>
                    <p className="text-[#1f1f1f]">
                      {lastAiResult.extractedAppointment.serviceName} ·{' '}
                      {lastAiResult.extractedAppointment.dateStr} {lastAiResult.extractedAppointment.timeStr}
                    </p>
                    <button
                      type="button"
                      onClick={handleConfirmExtractedAppointment}
                      className="w-full py-2 rounded-full bg-[#146c2e] text-white font-medium hover:opacity-90 transition-opacity"
                    >
                      {t(lang, 'বুকিং নিশ্চিত করুন', 'Book Appointment')}
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="bg-white rounded-3xl border border-[#e0e3e7] p-5 space-y-2.5">
            <h4 className="text-sm font-semibold text-[#1f1f1f]">
              {t(lang, 'দ্রুত টেস্ট প্রম্পট', 'Try Live Prompts')}
            </h4>
            <div className="space-y-1.5">
              {[
                {
                  label: t(lang, 'অর্ডার কনফার্ম করুন (Auto Order)', 'Auto Order Collection'),
                  text: 'আমি ১টি Sage Cotton Kurti M সাইজ অর্ডার করতে চাই। নাম: আরিফ, ফোন: 01712345678, ঠিকানা: মিরপুর ১০, ঢাকা।',
                },
                {
                  label: t(lang, 'অভিযোগ (Human Transfer)', 'Complaint Handoff'),
                  text: 'আমি ভুল সাইজ পেয়েছি, খুব বিরক্ত! আমাকে এখনই ম্যানেজারের সাথে কথা বলতে দিন আর রিফান্ড চাই।',
                },
                {
                  label: t(lang, 'ভয়েস/বুকিং টেস্ট (Appointment)', 'Appointment Booking'),
                  text: 'আগামীকাল বিকাল ৪টায় শাড়ি ড্রেপিং কনসালটেশন বুক করতে চাই। নাম: নিলা, ফোন 01811223344।',
                },
              ].map((s) => (
                <button
                  key={s.label}
                  type="button"
                  onClick={() => {
                    setComposerMode('customer');
                    setDraftText(s.text);
                  }}
                  className="w-full text-left px-3 py-2 rounded-xl bg-[#f8f9fa] hover:bg-[#e8f0fe] text-xs text-[#1f1f1f] transition-colors"
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* New Chat Modal */}
      {newChatOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <form
            onSubmit={handleCreateNewChat}
            className="w-full max-w-md bg-white rounded-3xl p-6 space-y-4 border border-[#e0e3e7]"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold text-[#1f1f1f]">
                {t(lang, 'নতুন কাস্টমার চ্যাট', 'Start New Conversation')}
              </h3>
              <button type="button" onClick={() => setNewChatOpen(false)} aria-label="Close modal">
                <X className="w-5 h-5 text-[#444746]" />
              </button>
            </div>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-[#444746]">{t(lang, 'কাস্টমারের নাম', 'Customer name')}</span>
              <input
                type="text"
                required
                value={newChatName}
                onChange={(e) => setNewChatName(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#c4c7c5] text-sm"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-[#444746]">{t(lang, 'চ্যানেল', 'Channel')}</span>
              <select
                value={newChatChannel}
                onChange={(e) => setNewChatChannel(e.target.value as Channel)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#c4c7c5] text-sm bg-white"
              >
                <option value="messenger">Messenger</option>
                <option value="instagram">Instagram</option>
                <option value="whatsapp">WhatsApp</option>
                <option value="comment">Comment</option>
              </select>
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-[#444746]">{t(lang, 'প্রথম মেসেজ', 'Opening message')}</span>
              <textarea
                rows={3}
                required
                value={newChatMsg}
                onChange={(e) => setNewChatMsg(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#c4c7c5] text-sm"
              />
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setNewChatOpen(false)}
                className="px-4 py-2 rounded-full text-sm text-[#444746] hover:bg-[#f3f6fc]"
              >
                {t(lang, 'বাতিল', 'Cancel')}
              </button>
              <button
                type="submit"
                className="px-5 py-2 rounded-full bg-[#0b57d0] text-white text-sm font-medium hover:bg-[#0842a0]"
              >
                {t(lang, 'তৈরি করুন', 'Create')}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
