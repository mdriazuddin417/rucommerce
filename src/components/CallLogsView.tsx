import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Code,
  Download,
  Filter,
  Mic,
  MicOff,
  Pause,
  Phone,
  PhoneCall,
  PhoneForwarded,
  PhoneOff,
  Play,
  Radio,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  Sparkles,
  Square,
  User,
  Volume2,
  XCircle,
} from 'lucide-react';
import type { LanguageCode, Order, Product, WorkspaceProfile } from '../types';
import { t } from '../lib/i18n';
import { apiFetch } from '../lib/apiClient';
import { formatTaka } from '../utils/commerce';
import { triggerCsvDownload } from '../utils/commerceExtensions';
import { isValidBdPhoneBasic, normalizeBdPhone } from '../utils/fraudCheck';
import type { BdVoiceProviderId } from '../utils/bdProviders';
import { buildOrderCallScript } from '../utils/voiceCalling';
import { formatTtsModelBadge } from '../utils/ttsProviders';
import {
  DEFAULT_FEMALE_VOICE,
  DEFAULT_STYLE_ID,
  VOICE_PERSONAS,
} from '../utils/voiceProfiles';
import { VoiceStudioPanel, type ActiveVoiceSelection } from './VoiceStudioPanel';
import { VoiceOrderCapturePanel } from './VoiceOrderCapturePanel';
import {
  calculateWebhookDeliveryMetrics,
  filterWebhookLogs,
  type VoiceWebhookEventType,
  type VoiceWebhookLogEntry,
  type VoiceWebhookProvider,
  type WebhookDeliveryMetrics,
} from '../utils/webhookLogs';

export interface CallLogsViewProps {
  lang: LanguageCode;
  workspace: WorkspaceProfile;
  orders: Order[];
  products?: Product[];
  onCreateOrder?: (ord: Omit<Order, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>) => Promise<Order>;
  onUpdateOrder?: (orderId: string, patch: Partial<Order>) => Promise<void>;
  onUpdateWorkspace?: (patch: Partial<WorkspaceProfile>) => Promise<void>;
}

interface DialogueTurn {
  speaker: 'ai' | 'customer';
  text: string;
  time: string;
  audioBase64?: string;
  mimeType?: string;
  ttsModel?: string;
  ttsVoice?: string;
  ttsGender?: 'female' | 'male';
  usedCustomRecording?: boolean;
  ttsError?: string;
}

export function CallLogsView({
  lang,
  workspace,
  orders,
  products = [],
  onCreateOrder,
  onUpdateOrder,
  onUpdateWorkspace,
}: CallLogsViewProps) {
  // Navigation tabs: 'logs' (Call history table), 'voice_orders' (AI Voice-to-Order), vs 'webhooks' (Realtime carrier stream)
  const [activeTab, setActiveTab] = useState<'logs' | 'voice_orders' | 'webhooks'>('logs');

  const voiceCapturedCount = useMemo(
    () =>
      orders.filter((o) =>
        (o.callSummary || '').toLowerCase().includes('voice') ||
        (o.callSummary || '').toLowerCase().includes('call transcript')
      ).length,
    [orders]
  );

  // Logs table search & filter
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');

  // Simulator Drawer collapse/expand
  const [simulatorExpanded, setSimulatorExpanded] = useState(true);

  // ==========================================
  // 1. AI VOICE SIMULATOR SANDBOX STATE
  // ==========================================
  const [selectedOrderId, setSelectedOrderId] = useState<string>(() => {
    return orders[0]?.id || 'custom_sim';
  });

  const activeOrder = useMemo(() => {
    return orders.find((o) => o.id === selectedOrderId) || null;
  }, [orders, selectedOrderId]);

  // Simulated order details (prefilled from active order or defaults)
  const [simCustomerName, setSimCustomerName] = useState(activeOrder?.customerName || 'রাকিবুল হাসান');
  const [simOrderNumber, setSimOrderNumber] = useState(activeOrder?.orderNumber || 'AP-ORD-9021');
  const [simPhone, setSimPhone] = useState(activeOrder?.phone || '01711223344');
  const [simItems, setSimItems] = useState(activeOrder?.itemsSummary || 'প্রিমিয়াম কটন শার্ট (ব্ল্যাক - L সাইজ)');
  const [simTotal, setSimTotal] = useState(activeOrder?.totalAmount || 1550);
  const [simAddress, setSimAddress] = useState(activeOrder?.address || 'মিরপুর ১০, ঢাকা');

  const [simVoiceProvider, setSimVoiceProvider] = useState<BdVoiceProviderId>(
    workspace?.voiceCallProvider || 'bd_obd'
  );
  const [voiceSelection, setVoiceSelection] = useState<ActiveVoiceSelection>({
    voiceGender: workspace?.voiceGender || 'female',
    voiceName: workspace?.voiceName || DEFAULT_FEMALE_VOICE,
    voiceEngine: workspace?.voiceEngine || 'gemini_flash_tts',
    voiceStylePreset: workspace?.voiceStylePreset || DEFAULT_STYLE_ID,
    voiceStylePrompt: workspace?.voiceStylePrompt || '',
    customVoiceId: workspace?.customVoiceId || '',
    customVoiceLabel: workspace?.customVoiceLabel || '',
    useCustomRecordingGreeting: Boolean(workspace?.useCustomRecordingGreeting),
  });
  const [showScriptPreview, setShowScriptPreview] = useState(false);
  const [ttsWarning, setTtsWarning] = useState<string | null>(null);
  const [isSynthesizingReplay, setIsSynthesizingReplay] = useState(false);
  const [lastActiveVoiceBadge, setLastActiveVoiceBadge] = useState<string>('');

  // Sync when active order changes (and reset to editable custom defaults when switching to custom_sim)
  useEffect(() => {
    if (activeOrder) {
      setSimCustomerName(activeOrder.customerName || 'গ্রাহক');
      setSimOrderNumber(activeOrder.orderNumber || 'AP-ORD');
      setSimPhone(activeOrder.phone || '01711000000');
      setSimItems(activeOrder.itemsSummary || 'অর্ডারকৃত পণ্য');
      setSimTotal(activeOrder.totalAmount || 1200);
      setSimAddress(activeOrder.address || 'ঢাকা');
    } else if (selectedOrderId === 'custom_sim') {
      setSimCustomerName((prev) => prev || 'রাকিবুল হাসান');
      setSimOrderNumber((prev) => prev || 'AP-SIM-9099');
      setSimPhone((prev) => prev || '01711223344');
      setSimItems((prev) => prev || 'প্রিমিয়াম কটন শার্ট (ব্ল্যাক - L সাইজ)');
      setSimTotal((prev) => prev || 1550);
      setSimAddress((prev) => prev || 'মিরপুর ১০, ঢাকা');
    }
  }, [activeOrder, selectedOrderId]);

  // Call simulation status
  type SimCallStatus = 'idle' | 'calling' | 'connected' | 'confirmed' | 'cancelled' | 'no_answer';
  const [callState, setCallState] = useState<SimCallStatus>('idle');
  const [dialogue, setDialogue] = useState<DialogueTurn[]>([]);
  const [customInput, setCustomInput] = useState('');
  const [callDuration, setCallDuration] = useState(0);
  const [isPlayingAudio, setIsPlayingAudio] = useState(false);
  const [isAiThinking, setIsAiThinking] = useState(false);
  const [isListeningMic, setIsListeningMic] = useState(false);
  const [simFeedbackMsg, setSimFeedbackMsg] = useState('');

  const currentAudioRef = useRef<HTMLAudioElement | null>(null);
  const recognitionRef = useRef<any>(null);

  // Compute standard greeting script
  const greetingScript = useMemo(() => {
    const { scriptBn } = buildOrderCallScript({
      businessName: workspace?.businessName || 'RUcommerce Shop',
      orderNumber: simOrderNumber,
      customerName: simCustomerName,
      itemsSummary: simItems,
      totalAmount: simTotal,
      address: simAddress,
      paymentMethod: activeOrder?.paymentMethod || 'cod',
      customTemplates: {
        voiceGreetingBn: workspace?.voiceGreetingBn,
        voiceDetailsBn: workspace?.voiceDetailsBn,
        voicePromptBn: workspace?.voicePromptBn,
      },
    });
    return scriptBn;
  }, [
    workspace?.businessName,
    workspace?.voiceGreetingBn,
    workspace?.voiceDetailsBn,
    workspace?.voicePromptBn,
    simOrderNumber,
    simCustomerName,
    simItems,
    simTotal,
    simAddress,
    activeOrder?.paymentMethod,
  ]);

  // Duration timer during active call
  useEffect(() => {
    let timer: NodeJS.Timeout | null = null;
    if (callState === 'connected') {
      timer = setInterval(() => {
        setCallDuration((prev) => prev + 1);
      }, 1000);
    }
    return () => {
      if (timer) clearInterval(timer);
    };
  }, [callState]);

  // Stop audio on unmount
  useEffect(() => {
    return () => {
      if (currentAudioRef.current) {
        currentAudioRef.current.pause();
        currentAudioRef.current = null;
      }
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch {
          // Ignore
        }
      }
    };
  }, []);

  // Helper to play real HD synthesized WAV / custom uploaded voice clip without silently masking failures with robotic browser speech
  const playAudioPayload = async (
    audioBase64?: string,
    fallbackText?: string,
    mimeType = 'audio/wav',
    allowSynthesizeOnMiss = false
  ) => {
    if (currentAudioRef.current) {
      currentAudioRef.current.pause();
      currentAudioRef.current = null;
    }

    if (audioBase64) {
      setTtsWarning(null);
      setIsPlayingAudio(true);
      try {
        const audio = new Audio(`data:${mimeType || 'audio/wav'};base64,${audioBase64}`);
        currentAudioRef.current = audio;
        audio.onended = () => {
          setIsPlayingAudio(false);
          currentAudioRef.current = null;
        };
        audio.onerror = () => {
          setIsPlayingAudio(false);
          currentAudioRef.current = null;
          setTtsWarning(
            t(lang, 'অডিও ক্লিপটি প্লে করা যায়নি। পুনরায় শুনতে ক্লিক করুন।', 'Could not play audio clip. Click replay to regenerate.')
          );
        };
        await audio.play();
        return;
      } catch {
        setIsPlayingAudio(false);
        setTtsWarning(
          t(lang, 'ব্রাউজার অডিও অটোপ্লে ব্লক করেছে — "শুনুন" বাটনে ক্লিক করুন।', 'Browser blocked autoplay — click Replay to listen.')
        );
        return;
      }
    }

    if (allowSynthesizeOnMiss && fallbackText?.trim()) {
      setIsSynthesizingReplay(true);
      setTtsWarning(null);
      try {
        const resp = await apiFetch('/api/calls/synthesize', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text: fallbackText,
            voiceGender: voiceSelection.voiceGender,
            voiceName: voiceSelection.voiceName,
            voiceEngine: voiceSelection.voiceEngine,
            voiceStylePreset: voiceSelection.voiceStylePreset,
            voiceStylePrompt: voiceSelection.voiceStylePrompt,
            customVoiceId: voiceSelection.customVoiceId,
            language: 'bn-BD',
          }),
        });
        const data = await resp.json();
        if (!resp.ok || !data.audioBase64) {
          throw new Error(data.error || t(lang, 'HD ভয়েস তৈরি করা যায়নি।', 'HD voice generation failed.'));
        }
        setLastActiveVoiceBadge(formatTtsModelBadge(data.model, data.voice));
        await playAudioPayload(data.audioBase64, undefined, data.mimeType || 'audio/wav', false);
      } catch (err) {
        setTtsWarning(err instanceof Error ? err.message : String(err));
      } finally {
        setIsSynthesizingReplay(false);
      }
      return;
    }

    setIsPlayingAudio(false);
  };

  const speakWithBrowser = (text?: string) => {
    if (!text || !('speechSynthesis' in window)) {
      setIsPlayingAudio(false);
      return;
    }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'bn-BD';
    utterance.rate = 1.0;
    utterance.onend = () => setIsPlayingAudio(false);
    utterance.onerror = () => setIsPlayingAudio(false);
    setIsPlayingAudio(true);
    window.speechSynthesis.speak(utterance);
  };

  const stopAudio = () => {
    if (currentAudioRef.current) {
      currentAudioRef.current.pause();
      currentAudioRef.current = null;
    }
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setIsPlayingAudio(false);
  };

  // Start Call Simulation via real /api/calls/initiate sandbox pipeline
  const handleStartSimCall = async () => {
    const cleanPhone = normalizeBdPhone(simPhone);
    if (!isValidBdPhoneBasic(cleanPhone)) {
      setSimFeedbackMsg(
        t(
          lang,
          'সঠিক ১১ ডিজিটের মোবাইল নম্বর (01XXXXXXXXX) দিন।',
          'Please enter a valid 11-digit BD mobile number (01XXXXXXXXX).'
        )
      );
      return;
    }

    stopAudio();
    setTtsWarning(null);
    setCallState('calling');
    setCallDuration(0);
    setDialogue([]);
    setSimFeedbackMsg(
      simVoiceProvider === 'bdbulksms_voice_sms'
        ? t(lang, 'MuthoFun OBD + BDBulkSMS হাইব্রিড কল ও HD ভয়েস প্রস্তুত হচ্ছে...', 'Dialing via MuthoFun OBD + BDBulkSMS Hybrid with HD voice...')
        : t(lang, 'MuthoFun OBD কল ও HD হিউম্যান ভয়েস প্রস্তুত হচ্ছে...', 'Dialing via MuthoFun OBD with HD human voice...')
    );

    try {
      const initiatePromise = apiFetch('/api/calls/initiate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orderId: activeOrder?.id || 'custom_sim',
          orderNumber: simOrderNumber.trim() || 'AP-SIM-9099',
          businessName: workspace?.businessName || 'RUcommerce Shop',
          customerName: simCustomerName.trim() || 'গ্রাহক',
          phone: cleanPhone,
          itemsSummary: simItems.trim() || 'অর্ডারকৃত পণ্য',
          totalAmount: Number(simTotal) || 0,
          address: simAddress.trim() || 'ঢাকা',
          paymentMethod: activeOrder?.paymentMethod || 'cod',
          voiceProvider: simVoiceProvider,
          testMode: true,
          voiceGender: voiceSelection.voiceGender,
          voiceName: voiceSelection.voiceName,
          voiceEngine: voiceSelection.voiceEngine,
          voiceStylePreset: voiceSelection.voiceStylePreset,
          voiceStylePrompt: voiceSelection.voiceStylePrompt,
          customVoiceId: voiceSelection.customVoiceId,
          useCustomRecordingGreeting: voiceSelection.useCustomRecordingGreeting,
          customTemplates: {
            voiceGreetingBn: workspace?.voiceGreetingBn,
            voiceDetailsBn: workspace?.voiceDetailsBn,
            voicePromptBn: workspace?.voicePromptBn,
          },
        }),
      });

      const [, res] = await Promise.all([
        new Promise((resolve) => setTimeout(resolve, 700)),
        initiatePromise.catch(() => null),
      ]);

      let resolvedScript = greetingScript;
      let audioBase64 = '';
      let mimeType = 'audio/wav';
      let ttsModel = '';
      let ttsVoice = voiceSelection.voiceName;
      let ttsGender = voiceSelection.voiceGender;
      let usedCustomRecording = false;
      let ttsError = '';

      if (res && res.ok) {
        const data = await res.json();
        if (data.scriptBn) resolvedScript = data.scriptBn;
        if (data.audioBase64) audioBase64 = data.audioBase64;
        if (data.mimeType) mimeType = data.mimeType;
        if (data.ttsModel) ttsModel = data.ttsModel;
        if (data.ttsVoice) ttsVoice = data.ttsVoice;
        if (data.ttsGender) ttsGender = data.ttsGender;
        if (data.usedCustomRecording) usedCustomRecording = Boolean(data.usedCustomRecording);
        if (data.ttsError) ttsError = data.ttsError;
        if (data.webhookLogEntry) {
          setWebhookLogs((prev) => [data.webhookLogEntry, ...prev.slice(0, 199)]);
        }
        fetchWebhookLogs(true);
      } else {
        ttsError = t(lang, 'সার্ভার থেকে HD অডিও পাওয়া যায়নি।', 'Could not reach voice synthesis server.');
      }

      const activeBadge = usedCustomRecording
        ? t(lang, 'আপনার আসল রেকর্ডিং', 'Your Recorded Voice')
        : formatTtsModelBadge(ttsModel, ttsVoice);
      setLastActiveVoiceBadge(activeBadge);

      if (ttsError && !audioBase64) {
        setTtsWarning(ttsError);
      }

      setCallState('connected');
      const greetingTurn: DialogueTurn = {
        speaker: 'ai',
        text: resolvedScript,
        time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        audioBase64,
        mimeType,
        ttsModel,
        ttsVoice,
        ttsGender,
        usedCustomRecording,
        ttsError,
      };
      setDialogue([greetingTurn]);
      setSimFeedbackMsg(
        audioBase64
          ? t(lang, `কল রিসিভ হয়েছে। ${activeBadge} কথা বলছে...`, `Call answered. Speaking with ${activeBadge}...`)
          : t(lang, 'কল রিসিভ হয়েছে। HD অডিও তৈরি করা যায়নি (নিচে বিস্তারিত দেখুন)।', 'Call answered. HD audio unavailable (see note below).')
      );
      if (audioBase64) {
        await playAudioPayload(audioBase64, resolvedScript, mimeType, false);
      }
    } catch {
      setCallState('connected');
      const greetingTurn: DialogueTurn = {
        speaker: 'ai',
        text: greetingScript,
        time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      };
      setDialogue([greetingTurn]);
      setTtsWarning(t(lang, 'HD ভয়েস কল শুরু করতে সমস্যা হয়েছে।', 'Failed to synthesize HD voice greeting.'));
    }
  };

  // End Call Simulation
  const handleEndSimCall = (status: SimCallStatus = 'idle') => {
    stopAudio();
    setCallState(status);
    if (isListeningMic && recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // Ignore
      }
      setIsListeningMic(false);
    }
  };

  // Send turn to AI
  const handleSendSimTurn = async (customerText: string) => {
    if (!customerText.trim() || callState !== 'connected' || isAiThinking) return;

    stopAudio();
    const cleanInput = customerText.trim();
    setCustomInput('');

    const customerTurn: DialogueTurn = {
      speaker: 'customer',
      text: cleanInput,
      time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    const updatedDialogue = [...dialogue, customerTurn];
    setDialogue(updatedDialogue);
    setIsAiThinking(true);
    setSimFeedbackMsg(t(lang, 'AI উত্তর প্রস্তুত করছে...', 'AI preparing human response...'));

    try {
      const resp = await apiFetch('/api/calls/respond', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orderNumber: simOrderNumber,
          phone: normalizeBdPhone(simPhone) || simPhone,
          voiceProvider: simVoiceProvider,
          voiceGender: voiceSelection.voiceGender,
          voiceName: voiceSelection.voiceName,
          voiceEngine: voiceSelection.voiceEngine,
          voiceStylePreset: voiceSelection.voiceStylePreset,
          voiceStylePrompt: voiceSelection.voiceStylePrompt,
          customVoiceId: voiceSelection.customVoiceId,
          durationSec: Math.max(8, callDuration + 6),
          customerInput: cleanInput,
          scriptBn: greetingScript,
          conversationHistory: updatedDialogue.map((d) => ({
            speaker: d.speaker,
            text: d.text,
          })),
          orderContext: {
            customerName: simCustomerName,
            itemsSummary: simItems,
            totalAmount: simTotal,
            address: simAddress,
            paymentMethod: activeOrder?.paymentMethod || 'cod',
            businessName: workspace?.businessName || 'RUcommerce Shop',
            deliveryInsideDhaka: workspace?.deliveryInsideDhaka || 60,
            deliveryOutsideDhaka: workspace?.deliveryOutsideDhaka || 120,
          },
        }),
      });

      if (!resp.ok) {
        throw new Error('Server error handling call turn');
      }

      const resData = await resp.json();
      const aiReply = resData.agentReplyBn || resData.closingReplyBn || 'ধন্যবাদ আপনার মতামতের জন্য।';
      const replyAudio = resData.closingAudioBase64 || '';
      const replyMime = resData.closingMimeType || 'audio/wav';
      const aiTurn: DialogueTurn = {
        speaker: 'ai',
        text: aiReply,
        time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        audioBase64: replyAudio,
        mimeType: replyMime,
        ttsModel: resData.ttsModel,
        ttsVoice: resData.ttsVoice,
        ttsGender: resData.ttsGender,
        ttsError: resData.ttsError,
      };
      setDialogue([...updatedDialogue, aiTurn]);

      if (resData.ttsModel && resData.ttsVoice) {
        setLastActiveVoiceBadge(formatTtsModelBadge(resData.ttsModel, resData.ttsVoice));
      }

      if (replyAudio) {
        setTtsWarning(null);
        await playAudioPayload(replyAudio, aiReply, replyMime, false);
      } else if (resData.ttsError) {
        setTtsWarning(resData.ttsError);
      }

      // Refresh webhook stream cleanly (server /api/calls/respond already emitted the carrier webhook log entry)
      if (resData.webhookLogEntry) {
        setWebhookLogs((prev) => [resData.webhookLogEntry, ...prev.slice(0, 199)]);
      }
      fetchWebhookLogs(true);

      // Check outcome
      if (resData.decision === 'confirmed') {
        setCallState('confirmed');
        setSimFeedbackMsg(t(lang, '✅ গ্রাহক অর্ডার নিশ্চিত করেছেন! (Webhook Logged)', '✅ Customer confirmed the order! (Webhook Logged)'));
      } else if (resData.decision === 'cancelled') {
        setCallState('cancelled');
        setSimFeedbackMsg(t(lang, '❌ গ্রাহক অর্ডার বাতিল করেছেন! (Webhook Logged)', '❌ Customer cancelled the order! (Webhook Logged)'));
      } else if (resData.decision === 'no_answer') {
        setCallState('no_answer');
        setSimFeedbackMsg(t(lang, '📵 কল মিসড / নো অ্যানসার (Webhook Logged)', '📵 Missed / No answer (Webhook Logged)'));
      } else {
        setSimFeedbackMsg(t(lang, 'AI তথ্য প্রদান করেছে। কল চলমান...', 'AI answered customer question. Call in progress...'));
      }
    } catch {
      const fallbackReply = 'জি ভাইয়া, আমি বিষয়টি বুঝতে পেরেছি। আপনার আর কোনো প্রশ্ন আছে কি?';
      setDialogue([...updatedDialogue, { speaker: 'ai', text: fallbackReply, time: new Date().toLocaleTimeString() }]);
      speakWithBrowser(fallbackReply);
    } finally {
      setIsAiThinking(false);
    }
  };

  // Toggle Browser Speech Recognition
  const toggleSpeechRecognition = () => {
    if (isListeningMic) {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch {
          // Ignore
        }
      }
      setIsListeningMic(false);
      return;
    }

    const SpeechRecognition =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setSimFeedbackMsg(
        t(
          lang,
          'আপনার ব্রাউজারে স্পিচ রিকগনিশন সাপোর্ট নেই। নিচে টাইপ করে বা কুইক টেস্ট বাটনে ক্লিক করে টেস্ট করুন।',
          'Speech recognition is not supported in this browser. Type or use Quick Test chips below.'
        )
      );
      return;
    }

    try {
      const recognition = new SpeechRecognition();
      recognition.lang = 'bn-BD';
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;

      recognition.onstart = () => {
        setIsListeningMic(true);
      };

      recognition.onresult = (e: any) => {
        const transcript = e.results?.[0]?.[0]?.transcript || '';
        if (transcript) {
          setCustomInput(transcript);
          handleSendSimTurn(transcript);
        }
        setIsListeningMic(false);
      };

      recognition.onerror = () => {
        setIsListeningMic(false);
      };

      recognition.onend = () => {
        setIsListeningMic(false);
      };

      recognitionRef.current = recognition;
      recognition.start();
    } catch {
      setIsListeningMic(false);
    }
  };

  // Save Outcome to Real Order
  const handleSaveToOrder = async () => {
    if (!activeOrder || !onUpdateOrder) return;
    try {
      await onUpdateOrder(activeOrder.id, {
        callStatus: callState === 'confirmed' ? 'confirmed' : callState === 'cancelled' ? 'cancelled' : 'no_answer',
        status: callState === 'confirmed' ? 'confirmed' : callState === 'cancelled' ? 'cancelled' : activeOrder.status,
        callSummary: `AI Voice Simulator: ${callState === 'confirmed' ? 'অর্ডার কনফার্মড' : callState === 'cancelled' ? 'অর্ডার বাতিল' : 'কল সম্পন্ন'} (${dialogue.length} turns, ${callDuration}s)`,
        callTranscript: dialogue.map((d) => `${d.speaker === 'ai' ? 'AI' : 'Customer'}: ${d.text}`).join('\n'),
        lastCallAt: new Date().toISOString(),
      });
      setSimFeedbackMsg(t(lang, 'অর্ডারে স্ট্যাটাস সফলভাবে আপডেট করা হয়েছে!', 'Order status updated successfully!'));
    } catch {
      setSimFeedbackMsg(t(lang, 'অর্ডার আপডেট করতে সমস্যা হয়েছে।', 'Failed to update order.'));
    }
  };

  // ==========================================
  // 2. REAL-TIME CARRIER WEBHOOK STREAM STATE
  // ==========================================
  const [webhookLogs, setWebhookLogs] = useState<VoiceWebhookLogEntry[]>([]);
  const [webhookMetrics, setWebhookMetrics] = useState<WebhookDeliveryMetrics | null>(null);
  const [isLoadingWebhooks, setIsLoadingWebhooks] = useState(false);
  const [webhookProviderFilter, setWebhookProviderFilter] = useState<string>('all');
  const [webhookEventFilter, setWebhookEventFilter] = useState<string>('all');
  const [webhookSearchQuery, setWebhookSearchQuery] = useState('');
  const [showSimulateModal, setShowSimulateModal] = useState(false);
  const [inspectPayloadId, setInspectPayloadId] = useState<string | null>(null);
  const [liveStreamEnabled, setLiveStreamEnabled] = useState(true);
  const [lastSyncedAt, setLastSyncedAt] = useState<string>('');

  // Manual Trigger Simulation Form
  const [testSimProvider, setTestSimProvider] = useState<VoiceWebhookProvider>('muthofun');
  const [testSimEvent, setTestSimEvent] = useState<VoiceWebhookEventType>('DTMF_CONFIRM');
  const [testSimOrderNo, setTestSimOrderNo] = useState(activeOrder?.orderNumber || 'AP-ORD-9021');
  const [testSimPhone, setTestSimPhone] = useState(activeOrder?.phone || '01711223344');
  const [testSimDuration, setTestSimDuration] = useState<number>(38);

  // Fetch Webhook Logs & Metrics
  const fetchWebhookLogs = async (silent = false) => {
    if (!silent) setIsLoadingWebhooks(true);
    try {
      const resp = await apiFetch('/api/calls/webhooks/logs');
      if (resp.ok) {
        const data = await resp.json();
        if (data.ok) {
          setWebhookLogs(data.logs || []);
          setWebhookMetrics(data.metrics || null);
          setLastSyncedAt(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
        }
      }
    } catch {
      // Non-fatal
    } finally {
      if (!silent) setIsLoadingWebhooks(false);
    }
  };

  useEffect(() => {
    fetchWebhookLogs();
  }, []);

  // Real-time background polling for automated MuthoFun & BDBulkSMS webhook updates
  useEffect(() => {
    if (!liveStreamEnabled) return;
    const interval = setInterval(() => {
      if (document.visibilityState !== 'hidden') {
        fetchWebhookLogs(true);
      }
    }, 4000);
    return () => clearInterval(interval);
  }, [liveStreamEnabled]);

  useEffect(() => {
    if (activeTab === 'webhooks') {
      fetchWebhookLogs(true);
    }
  }, [activeTab]);

  // Simulate Carrier Webhook Callback
  const simulateCarrierWebhook = async (payload: {
    provider: VoiceWebhookProvider;
    eventType: VoiceWebhookEventType;
    orderNumber: string;
    phone: string;
    durationSec?: number;
    dtmf?: string;
    dlrStatus?: string;
    customerResponse?: string;
  }) => {
    try {
      const resp = await apiFetch('/api/calls/webhooks/simulate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (resp.ok) {
        const data = await resp.json();
        if (data.ok) {
          setWebhookLogs((prev) => [data.logEntry, ...prev.slice(0, 199)]);
          setWebhookMetrics(data.metrics || calculateWebhookDeliveryMetrics([data.logEntry, ...webhookLogs]));
        }
      }
    } catch {
      // Non-fatal
    }
  };

  const handleManualWebhookTrigger = async (e: React.FormEvent) => {
    e.preventDefault();
    await simulateCarrierWebhook({
      provider: testSimProvider,
      eventType: testSimEvent,
      orderNumber: testSimOrderNo,
      phone: testSimPhone,
      durationSec: testSimDuration,
      dtmf: testSimEvent === 'DTMF_CONFIRM' ? '1' : testSimEvent === 'DTMF_CANCEL' ? '2' : undefined,
      dlrStatus: testSimEvent === 'SMS_DELIVERED' ? 'DELIVRD' : testSimEvent === 'SMS_FAILED' ? 'UNDELIV' : undefined,
      customerResponse:
        testSimEvent === 'DTMF_CONFIRM'
          ? 'গ্রাহক ১ চেপে অর্ডার কনফার্ম করেছেন'
          : testSimEvent === 'DTMF_CANCEL'
            ? 'গ্রাহক ২ চেপে অর্ডার বাতিল করেছেন'
            : testSimEvent === 'SMS_DELIVERED'
              ? 'হ্যান্ডসেটে সফলভাবে পৌঁছেছে (Delivered)'
              : testSimEvent === 'NO_ANSWER'
                ? 'কল রিসিভ করেননি'
                : 'কল সম্পন্ন হয়েছে',
    });
    setShowSimulateModal(false);
  };

  // Filtered Webhook logs
  const filteredWebhooks = useMemo(() => {
    return filterWebhookLogs(webhookLogs, {
      provider: webhookProviderFilter,
      eventType: webhookEventFilter,
      search: webhookSearchQuery,
    });
  }, [webhookLogs, webhookProviderFilter, webhookEventFilter, webhookSearchQuery]);

  // Unified Order Call Logs (from orders prop)
  const orderCallLogs = useMemo(() => {
    return orders
      .filter((o) => o.callStatus && o.callStatus !== 'not_required')
      .map((o) => ({
        id: `log_${o.id}`,
        orderNumber: o.orderNumber,
        customerName: o.customerName,
        phone: o.phone,
        provider: 'MuthoFun OBD & BDBulkSMS',
        status: o.callStatus || 'pending_call',
        summary: o.callSummary || 'AI voice confirmation call dispatched.',
        transcript: o.callTranscript || '',
        attempts: o.callAttempts || 1,
        totalAmount: o.totalAmount,
        timestamp: o.lastCallAt || o.updatedAt || o.createdAt,
      }));
  }, [orders]);

  const filteredOrderCallLogs = useMemo(() => {
    return orderCallLogs.filter((log) => {
      const matchSearch =
        log.orderNumber.toLowerCase().includes(searchTerm.toLowerCase()) ||
        log.customerName.toLowerCase().includes(searchTerm.toLowerCase()) ||
        log.phone.includes(searchTerm);
      const matchStatus = statusFilter === 'all' || log.status === statusFilter;
      return matchSearch && matchStatus;
    });
  }, [orderCallLogs, searchTerm, statusFilter]);

  const orderCallStats = useMemo(() => {
    const total = orderCallLogs.length;
    const confirmed = orderCallLogs.filter((l) => l.status === 'confirmed').length;
    const cancelled = orderCallLogs.filter((l) => l.status === 'cancelled').length;
    const noAnswer = orderCallLogs.filter((l) => l.status === 'no_answer' || l.status === 'failed').length;
    return { total, confirmed, cancelled, noAnswer };
  }, [orderCallLogs]);

  const handleExportCsv = () => {
    if (activeTab === 'webhooks') {
      const headers = ['Event ID', 'Received At', 'Provider', 'Event Type', 'Order #', 'Phone', 'Delivery Status', 'Customer Response', 'Duration (sec)'];
      const rows = filteredWebhooks.map((w) => [
        w.id,
        w.receivedAt,
        w.providerLabel,
        w.eventType,
        w.orderNumber,
        w.phone,
        w.deliveryStatus,
        `"${w.customerResponse || ''}"`,
        w.durationSec ?? '',
      ]);
      const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
      triggerCsvDownload('muthofun-bdbulksms-webhooks.csv', csvContent);
    } else {
      const headers = ['Order #', 'Customer', 'Phone', 'Provider', 'Status', 'Attempts', 'Total BDT', 'Timestamp'];
      const rows = filteredOrderCallLogs.map((l) => [
        l.orderNumber,
        `"${l.customerName}"`,
        l.phone,
        l.provider,
        l.status,
        l.attempts,
        l.totalAmount,
        l.timestamp,
      ]);
      const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
      triggerCsvDownload('mutho-bdbulksms-call-logs.csv', csvContent);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-[#1f1f1f] flex items-center gap-2">
            <PhoneCall className="w-6 h-6 text-[#0b57d0]" />
            {t(lang, 'MuthoFun ও BDBulkSMS ভয়েস কল ও ওয়েবহুক ইন্টেলিজেন্স', 'MuthoFun & BDBulkSMS Voice Calling & Webhook Intelligence')}
          </h2>
          <p className="text-xs text-[#444746] mt-1">
            {t(
              lang,
              'রিয়েল-টাইম AI ভয়েস সিমুলেটর দিয়ে স্ক্রিপ্ট টেস্ট করুন এবং MuthoFun OBD ও BDBulkSMS এর লাইভ ডেলিভারি রেট ও ওয়েবহুক ট্র্যাক করুন।',
              'Interactively test voice agent scripts via sandbox and track real-time MuthoFun OBD and BDBulkSMS delivery webhooks.'
            )}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setSimulatorExpanded((prev) => !prev)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-[#0b57d0] text-[#0b57d0] bg-[#edf2fa] hover:bg-[#d3e3fd] text-xs font-medium transition-colors"
          >
            <Sparkles className="w-3.5 h-3.5" />
            {simulatorExpanded
              ? t(lang, 'সিমুলেটর লুকান', 'Hide Simulator')
              : t(lang, 'ভয়েস সিমুলেটর খুলুন', 'Open Simulator')}
            {simulatorExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>

          <button
            type="button"
            onClick={() => fetchWebhookLogs(false)}
            disabled={isLoadingWebhooks}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white border border-[#c4c7c5] text-xs font-medium text-[#1f1f1f] hover:bg-[#f3f6fc]"
            title="Refresh Webhooks"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-[#5f6368] ${isLoadingWebhooks ? 'animate-spin' : ''}`} />
            {t(lang, 'রিলোড', 'Reload')}
          </button>

          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white border border-[#c4c7c5] text-xs font-medium text-[#1f1f1f] hover:bg-[#f3f6fc]"
          >
            <Download className="w-3.5 h-3.5 text-[#0b57d0]" />
            {t(lang, 'রিপোর্ট এক্সপোর্ট (CSV)', 'Export CSV')}
          </button>
        </div>
      </div>

      {/* ========================================================= */}
      {/* 1. INTERACTIVE AI VOICE SIMULATOR SANDBOX CARD           */}
      {/* ========================================================= */}
      {simulatorExpanded && (
        <div className="bg-gradient-to-br from-[#ffffff] via-[#f8faff] to-[#f0f4ff] rounded-3xl border-2 border-[#d3e3fd] p-5 shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e0e7f5] pb-3">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-full bg-[#0b57d0] flex items-center justify-center text-white">
                <Radio className="w-4 h-4 animate-pulse" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-[#041e49] flex items-center gap-2">
                  {t(lang, 'ইন্টারেক্টিভ AI ভয়েস সিমুলেটর স্যান্ডবক্স', 'Interactive AI Voice Agent Sandbox')}
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-[#c2e7ff] text-[#001d35] font-mono font-semibold">
                    Bangla NLU + TTS
                  </span>
                </h3>
                <p className="text-[11px] text-[#444746]">
                  {t(
                    lang,
                    'মার্চেন্ট সরাসরি গ্রাহক হিসেবে কথা বলে বা প্রশ্ন করে AI এজেন্টের আচরণ এবং ভয়েস কোয়ালিটি রিয়েল-টাইমে টেস্ট করতে পারবেন।',
                    'Test how the AI conversational agent speaks, handles questions, and confirms orders live.'
                  )}
                </p>
              </div>
            </div>

            {/* Order & Gateway Selector */}
            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
              <label htmlFor="sim-provider-select" className="sr-only">
                {t(lang, 'গেটওয়ে প্রোভাইডার', 'Voice Gateway Provider')}
              </label>
              <select
                id="sim-provider-select"
                value={simVoiceProvider}
                onChange={(e) => setSimVoiceProvider(e.target.value as BdVoiceProviderId)}
                className="w-full sm:w-auto px-3 py-1.5 rounded-xl border border-[#c4c7c5] text-xs bg-white font-medium text-[#1f1f1f] shadow-sm"
              >
                <option value="bd_obd">MuthoFun Voice OBD</option>
                <option value="bdbulksms_voice_sms">MuthoFun + BDBulkSMS Hybrid</option>
              </select>

              <div className="flex items-center gap-2 w-full min-w-0 sm:w-auto">
                <label htmlFor="sim-order-select" className="text-xs text-[#5f6368] font-medium whitespace-nowrap shrink-0">
                  {t(lang, 'টেস্ট অর্ডার:', 'Test Order:')}
                </label>
                <select
                  id="sim-order-select"
                  value={selectedOrderId}
                  onChange={(e) => setSelectedOrderId(e.target.value)}
                  className="flex-1 min-w-0 w-full max-w-full sm:flex-none px-3 py-1.5 rounded-xl border border-[#c4c7c5] text-xs bg-white font-mono text-[#1f1f1f] shadow-sm sm:max-w-[220px]"
                >
                  {orders.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.orderNumber} - {o.customerName} ({formatTaka(o.totalAmount)})
                    </option>
                  ))}
                  <option value="custom_sim">{t(lang, '+ কাস্টম টেস্ট অর্ডার', '+ Custom Demo Order')}</option>
                </select>
              </div>
            </div>
          </div>

          {/* Real Human AI Voice Studio: Woman / Man / Upload My Voice */}
          <VoiceStudioPanel
            lang={lang}
            businessName={workspace?.businessName || 'RUcommerce Shop'}
            selection={voiceSelection}
            onChange={setVoiceSelection}
            onSaveDefault={onUpdateWorkspace}
            compact
          />

          {/* Call Controls & Live Status Stage */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            {/* Left 4 cols: Order Snapshot (or Editable Custom Demo Order) & Call Trigger Control */}
            <div className="lg:col-span-4 bg-white/80 backdrop-blur rounded-2xl border border-[#d3e3fd] p-4 flex flex-col justify-between space-y-3">
              {selectedOrderId === 'custom_sim' ? (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold text-[#0b57d0] uppercase tracking-wide">
                      {t(lang, 'কাস্টম স্যান্ডবক্স অর্ডার এডিট', 'Custom Sandbox Order')}
                    </span>
                    <span className="text-xs font-bold font-mono text-[#0b57d0]">{formatTaka(simTotal)}</span>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label htmlFor="sim-custom-order" className="block text-[10px] font-medium text-[#5f6368] mb-0.5">
                        {t(lang, 'অর্ডার নং', 'Order #')}
                      </label>
                      <input
                        id="sim-custom-order"
                        type="text"
                        value={simOrderNumber}
                        onChange={(e) => setSimOrderNumber(e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-[#c4c7c5] text-xs font-mono bg-white"
                      />
                    </div>
                    <div>
                      <label htmlFor="sim-custom-total" className="block text-[10px] font-medium text-[#5f6368] mb-0.5">
                        {t(lang, 'মোট (৳)', 'Total (৳)')}
                      </label>
                      <input
                        id="sim-custom-total"
                        type="number"
                        min={0}
                        value={simTotal}
                        onChange={(e) => setSimTotal(Math.max(0, Number(e.target.value) || 0))}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-[#c4c7c5] text-xs font-mono bg-white"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label htmlFor="sim-custom-name" className="block text-[10px] font-medium text-[#5f6368] mb-0.5">
                        {t(lang, 'গ্রাহকের নাম', 'Customer Name')}
                      </label>
                      <input
                        id="sim-custom-name"
                        type="text"
                        value={simCustomerName}
                        onChange={(e) => setSimCustomerName(e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-[#c4c7c5] text-xs bg-white"
                      />
                    </div>
                    <div>
                      <label htmlFor="sim-custom-phone" className="block text-[10px] font-medium text-[#5f6368] mb-0.5">
                        {t(lang, 'ফোন নম্বর', 'Phone')}
                      </label>
                      <input
                        id="sim-custom-phone"
                        type="tel"
                        value={simPhone}
                        onChange={(e) => setSimPhone(e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-[#c4c7c5] text-xs font-mono bg-white"
                      />
                    </div>
                  </div>
                  <div>
                    <label htmlFor="sim-custom-items" className="block text-[10px] font-medium text-[#5f6368] mb-0.5">
                      {t(lang, 'পণ্য বিবরণ', 'Items')}
                    </label>
                    <input
                      id="sim-custom-items"
                      type="text"
                      value={simItems}
                      onChange={(e) => setSimItems(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-[#c4c7c5] text-xs bg-white"
                    />
                  </div>
                  <div>
                    <label htmlFor="sim-custom-address" className="block text-[10px] font-medium text-[#5f6368] mb-0.5">
                      {t(lang, 'ঠিকানা', 'Address')}
                    </label>
                    <input
                      id="sim-custom-address"
                      type="text"
                      value={simAddress}
                      onChange={(e) => setSimAddress(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-[#c4c7c5] text-xs bg-white"
                    />
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-[#1f1f1f] font-mono">{simOrderNumber}</span>
                    <span className="text-xs font-bold font-mono text-[#0b57d0]">{formatTaka(simTotal)}</span>
                  </div>
                  <div className="text-xs space-y-1 text-[#444746]">
                    <p>
                      <strong className="text-[#1f1f1f]">{t(lang, 'গ্রাহক:', 'Customer:')}</strong> {simCustomerName} ({simPhone})
                    </p>
                    <p className="truncate">
                      <strong className="text-[#1f1f1f]">{t(lang, 'পণ্য:', 'Items:')}</strong> {simItems}
                    </p>
                    <p className="truncate">
                      <strong className="text-[#1f1f1f]">{t(lang, 'ঠিকানা:', 'Address:')}</strong> {simAddress}
                    </p>
                  </div>
                </div>
              )}

              {/* Collapsible Script Preview */}
              <div className="pt-1">
                <button
                  type="button"
                  onClick={() => setShowScriptPreview((prev) => !prev)}
                  className="text-[11px] font-medium text-[#0b57d0] hover:underline flex items-center gap-1"
                >
                  <Code className="w-3 h-3" />
                  {showScriptPreview
                    ? t(lang, 'অ্যাক্টিভ স্ক্রিপ্ট লুকান', 'Hide Active AI Script')
                    : t(lang, 'অ্যাক্টিভ AI স্ক্রিপ্ট দেখুন', 'Preview Active AI Script')}
                </button>
                {showScriptPreview && (
                  <p className="mt-1.5 p-2.5 rounded-xl bg-[#f8faff] border border-[#d3e3fd] text-[11px] text-[#041e49] leading-relaxed">
                    {greetingScript}
                  </p>
                )}
              </div>

              {/* Status Indicator */}
              <div className="p-3 rounded-xl bg-[#f0f4f9] border border-[#d8e2ee] space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[#5f6368] font-medium">{t(lang, 'কল অবস্থা:', 'Call State:')}</span>
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                      callState === 'connected'
                        ? 'bg-[#c2e7ff] text-[#001d35] animate-pulse'
                        : callState === 'calling'
                          ? 'bg-[#fef7e0] text-[#7c4a00]'
                          : callState === 'confirmed'
                            ? 'bg-[#e6f4ea] text-[#137333]'
                            : callState === 'cancelled'
                              ? 'bg-[#fce8e6] text-[#b3261e]'
                              : callState === 'no_answer'
                                ? 'bg-[#f1f3f4] text-[#5f6368]'
                                : 'bg-[#e8eaed] text-[#444746]'
                    }`}
                  >
                    {callState === 'connected' && <span className="w-1.5 h-1.5 rounded-full bg-[#0b57d0] animate-ping" />}
                    {callState === 'confirmed' && <CheckCircle2 className="w-3 h-3" />}
                    {callState === 'cancelled' && <XCircle className="w-3 h-3" />}
                    {callState === 'connected'
                      ? `কথা চলছে (${callDuration}s)`
                      : callState === 'calling'
                        ? 'রিং হচ্ছে...'
                        : callState === 'confirmed'
                          ? 'অর্ডার কনফার্মড'
                          : callState === 'cancelled'
                            ? 'অর্ডার বাতিল'
                            : callState === 'no_answer'
                              ? 'কল ধরেনি'
                              : 'প্রস্তুত'}
                  </span>
                </div>
                {simFeedbackMsg && (
                  <p className="text-[11px] text-[#0b57d0] font-medium leading-tight">{simFeedbackMsg}</p>
                )}
              </div>

              {/* Action Buttons */}
              <div className="space-y-2 pt-1">
                {callState === 'idle' || callState === 'confirmed' || callState === 'cancelled' || callState === 'no_answer' ? (
                  <button
                    type="button"
                    onClick={handleStartSimCall}
                    className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-[#0b57d0] hover:bg-[#0842a0] text-white text-xs font-semibold shadow-sm transition-all"
                  >
                    <Phone className="w-4 h-4" />
                    {callState === 'idle'
                      ? t(lang, 'ভয়েস কল সিমুলেশন শুরু করুন', 'Start Voice Simulation Call')
                      : t(lang, 'পুনরায় নতুন কল টেস্ট করুন', 'Restart Simulation Call')}
                  </button>
                ) : (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleEndSimCall('no_answer')}
                      className="flex-1 flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-[#b3261e] hover:bg-[#8c1d18] text-white text-xs font-semibold shadow-sm transition-all"
                    >
                      <PhoneOff className="w-4 h-4" />
                      {t(lang, 'কল কাটুন', 'Hang Up')}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleEndSimCall('idle')}
                      className="p-2.5 rounded-xl border border-[#c4c7c5] bg-white hover:bg-[#f1f3f4] text-[#444746]"
                      title="Reset"
                    >
                      <RotateCcw className="w-4 h-4" />
                    </button>
                  </div>
                )}

                {/* Save outcome to order */}
                {(callState === 'confirmed' || callState === 'cancelled') && activeOrder && onUpdateOrder && (
                  <button
                    type="button"
                    onClick={handleSaveToOrder}
                    className="w-full flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-[#137333] hover:bg-[#0d5924] text-white text-xs font-semibold transition-all shadow-sm"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    {t(lang, 'অর্ডারে স্ট্যাটাস সংরক্ষণ করুন', 'Save Result to Live Order')}
                  </button>
                )}
              </div>
            </div>

            {/* Right 8 cols: Live Interactive Dialogue & Voice Tester */}
            <div className="lg:col-span-8 bg-white rounded-2xl border border-[#d3e3fd] p-4 flex flex-col justify-between min-h-[340px] space-y-3">
              {/* Dialogue Transcript Stream */}
              <div className="space-y-3 max-h-[260px] overflow-y-auto pr-1">
                {dialogue.length === 0 ? (
                  <div className="py-12 text-center text-[#747775] space-y-2">
                    <img src="/favicon.ico" alt="RUcommerce" className="w-8 h-8 rounded-lg mx-auto object-contain border border-[#d3e3fd] bg-white p-0.5" />
                    <p className="text-xs font-medium">
                      {t(
                        lang,
                        '"ভয়েস কল সিমুলেশন শুরু করুন" বোতামে চাপুন। AI এজেন্ট কল করে অর্ডার কনফার্মেশন স্ক্রিপ্ট পাঠ করবে।',
                        'Click "Start Voice Simulation Call". The AI voice agent will greet the customer with natural inflection.'
                      )}
                    </p>
                    <p className="text-[11px] text-[#0b57d0] font-mono">
                      {greetingScript.slice(0, 110)}...
                    </p>
                  </div>
                ) : (
                  dialogue.map((turn, idx) => (
                    <div
                      key={idx}
                      className={`flex gap-2.5 ${turn.speaker === 'ai' ? 'justify-start' : 'justify-end'}`}
                    >
                      {turn.speaker === 'ai' && (
                        <div className="w-7 h-7 rounded-full bg-white border border-[#c4c7c5] flex items-center justify-center shrink-0 mt-0.5 overflow-hidden p-0.5 shadow-2xs">
                          <img src="/favicon.ico" alt="RUcommerce" className="w-full h-full object-contain" />
                        </div>
                      )}
                      <div
                        className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-xs ${
                          turn.speaker === 'ai'
                            ? 'bg-[#edf2fa] text-[#041e49] border border-[#d3e3fd]'
                            : 'bg-[#0b57d0] text-white shadow-sm'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-3 mb-1">
                          <span className="font-bold text-[10px] opacity-80">
                            {turn.speaker === 'ai'
                              ? turn.usedCustomRecording
                                ? t(lang, 'আপনার আসল ভয়েস ক্লিপ', 'Merchant Voice Recording')
                                : `RUcommerce AI • ${turn.ttsVoice || voiceSelection.voiceName}`
                              : `${simCustomerName} (Customer)`}
                          </span>
                          <div className="flex items-center gap-1.5">
                            {turn.speaker === 'ai' && (
                              <button
                                type="button"
                                onClick={() =>
                                  void playAudioPayload(
                                    turn.audioBase64,
                                    turn.text,
                                    turn.mimeType || 'audio/wav',
                                    true
                                  )
                                }
                                title={t(lang, 'এই মেসেজটি শুনুন', 'Play this message')}
                                className="inline-flex items-center gap-0.5 text-[10px] text-[#0b57d0] hover:underline font-medium"
                              >
                                <Volume2 className="w-3 h-3" />
                                <span>{t(lang, 'শুনুন', 'Play')}</span>
                              </button>
                            )}
                            <span className="text-[9px] opacity-70 font-mono">{turn.time}</span>
                          </div>
                        </div>
                        <p className="leading-relaxed whitespace-pre-wrap">{turn.text}</p>
                      </div>
                      {turn.speaker === 'customer' && (
                        <div className="w-7 h-7 rounded-full bg-[#1e8e3e] text-white flex items-center justify-center shrink-0 mt-0.5">
                          <User className="w-4 h-4" />
                        </div>
                      )}
                    </div>
                  ))
                )}

                {/* AI Thinking Animation */}
                {isAiThinking && (
                  <div className="flex items-center gap-2 text-xs text-[#0b57d0] bg-[#edf2fa] px-3 py-2 rounded-2xl w-fit border border-[#d3e3fd]">
                    <Sparkles className="w-3.5 h-3.5 animate-spin" />
                    <span>{t(lang, 'AI উত্তর প্রস্তুত করছে...', 'AI thinking...')}</span>
                  </div>
                )}
              </div>

              {/* Bottom Interactive Inputs & Quick Chips */}
              <div className="space-y-2 pt-2 border-t border-[#f0f4f9]">
                {/* Audio voice indicator and Listen button */}
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs pb-1">
                  <div className="flex items-center gap-2">
                    {isPlayingAudio ? (
                      <span className="flex items-center gap-1 text-[#0b57d0] font-medium text-[11px]">
                        <Volume2 className="w-3.5 h-3.5 animate-pulse" />
                        {t(lang, 'রিয়েল HD AI ভয়েস প্লে হচ্ছে...', 'HD Human AI audio playing...')}
                        <span className="inline-block w-1.5 h-1.5 bg-[#0b57d0] rounded-full animate-ping" />
                      </span>
                    ) : (
                      <span className="text-[11px] text-[#5f6368]">
                        {lastActiveVoiceBadge ||
                          `${
                            voiceSelection.customVoiceId
                              ? voiceSelection.customVoiceLabel || 'Custom Voice'
                              : `${voiceSelection.voiceGender === 'male' ? t(lang, 'পুরুষ', 'Man') : t(lang, 'নারী', 'Woman')} • ${
                                  lang === 'bn'
                                    ? VOICE_PERSONAS.find((v) => v.id === voiceSelection.voiceName)?.displayNameBn || voiceSelection.voiceName
                                    : VOICE_PERSONAS.find((v) => v.id === voiceSelection.voiceName)?.displayNameEn || voiceSelection.voiceName
                                }`
                          } (${voiceSelection.voiceEngine === 'gemini_lite_tts' ? 'Lite' : 'Gemini 3.8 HD'})`}
                      </span>
                    )}
                  </div>

                  {isPlayingAudio ? (
                    <button
                      type="button"
                      onClick={stopAudio}
                      className="inline-flex items-center gap-1 text-[11px] text-[#b3261e] hover:underline"
                    >
                      <Square className="w-3 h-3 fill-current" />
                      {t(lang, 'শব্দ বন্ধ করুন', 'Stop Sound')}
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={isSynthesizingReplay}
                      onClick={() => {
                        const lastAiTurn = [...dialogue].reverse().find((d) => d.speaker === 'ai');
                        void playAudioPayload(
                          lastAiTurn?.audioBase64,
                          lastAiTurn?.text || greetingScript,
                          lastAiTurn?.mimeType || 'audio/wav',
                          true
                        );
                      }}
                      className="inline-flex items-center gap-1 text-[11px] text-[#0b57d0] hover:underline font-medium disabled:opacity-60"
                    >
                      <Volume2 className="w-3 h-3" />
                      {isSynthesizingReplay
                        ? t(lang, 'HD ভয়েস তৈরি হচ্ছে...', 'Generating HD Voice...')
                        : t(lang, 'শেষ বাক্যটি HD ভয়েসে শুনুন', 'Replay Last Speech (HD)')}
                    </button>
                  )}
                </div>

                {ttsWarning && (
                  <div
                    role="alert"
                    className="px-3 py-2 rounded-xl bg-[#fef7e0] border border-[#f9e0a0] text-[#7c4a00] text-[11px] flex flex-wrap items-center justify-between gap-2"
                  >
                    <span className="flex items-center gap-1.5">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                      {ttsWarning}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        const lastAiTurn = [...dialogue].reverse().find((d) => d.speaker === 'ai');
                        speakWithBrowser(lastAiTurn?.text || greetingScript);
                      }}
                      className="text-[11px] font-semibold underline hover:text-[#0b57d0]"
                    >
                      {t(lang, 'ব্রাউজার ভয়েসে শুনুন', 'Try browser voice')}
                    </button>
                  </div>
                )}

                {/* Quick Customer Test Chips */}
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] text-[#5f6368] font-medium">{t(lang, 'দ্রুত প্রশ্ন:', 'Quick Test:')}</span>
                  <button
                    type="button"
                    disabled={callState !== 'connected' || isAiThinking}
                    onClick={() => handleSendSimTurn('ডেলিভারি চার্জ কত এবং আমি প্রোডাক্ট কতদিনের মধ্যে হাতে পাবো?')}
                    className="px-2.5 py-1 rounded-full bg-[#f1f3f4] hover:bg-[#e3e5e8] text-[11px] text-[#1f1f1f] disabled:opacity-50 transition-colors"
                  >
                    📦 ডেলিভারি চার্জ কত ও কবে পাবো?
                  </button>
                  <button
                    type="button"
                    disabled={callState !== 'connected' || isAiThinking}
                    onClick={() => handleSendSimTurn('যদি সাইজ বা কালার ঠিক না হয় তবে কি প্রোডাক্ট পরিবর্তন করা যাবে?')}
                    className="px-2.5 py-1 rounded-full bg-[#f1f3f4] hover:bg-[#e3e5e8] text-[11px] text-[#1f1f1f] disabled:opacity-50 transition-colors"
                  >
                    🔄 সাইজ বা ফিটিং চেঞ্জ পলিসি কি?
                  </button>
                  <button
                    type="button"
                    disabled={callState !== 'connected' || isAiThinking}
                    onClick={() => handleSendSimTurn('ডেলিভারি ম্যানের সামনে প্যাকেট খুলে চেক করে নেওয়া যাবে কি?')}
                    className="px-2.5 py-1 rounded-full bg-[#f1f3f4] hover:bg-[#e3e5e8] text-[11px] text-[#1f1f1f] disabled:opacity-50 transition-colors"
                  >
                    🔍 প্যাকেট খুলে দেখা যাবে?
                  </button>
                  <button
                    type="button"
                    disabled={callState !== 'connected' || isAiThinking}
                    onClick={() => handleSendSimTurn('হ্যাঁ ভাই, সব তথ্য সঠিক আছে। আমার অর্ডারটি কনফার্ম করে পাঠিয়ে দিন।')}
                    className="px-2.5 py-1 rounded-full bg-[#e6f4ea] hover:bg-[#ceead6] text-[11px] text-[#137333] font-semibold disabled:opacity-50 transition-colors"
                  >
                    ✅ হ্যাঁ, কনফার্ম পাঠিয়ে দিন (DTMF 1)
                  </button>
                  <button
                    type="button"
                    disabled={callState !== 'connected' || isAiThinking}
                    onClick={() => handleSendSimTurn('না ভাই, এখন ডেলিভারি নেওয়ার প্রয়োজন নেই, অর্ডার বাতিল করে দিন।')}
                    className="px-2.5 py-1 rounded-full bg-[#fce8e6] hover:bg-[#fad2cf] text-[11px] text-[#b3261e] font-semibold disabled:opacity-50 transition-colors"
                  >
                    ❌ না, বাতিল করুন (DTMF 2)
                  </button>
                  <button
                    type="button"
                    disabled={callState !== 'connected' || isAiThinking}
                    onClick={() => handleSendSimTurn('কল ধরেনি')}
                    className="px-2.5 py-1 rounded-full bg-[#fef7e0] hover:bg-[#fde293] text-[11px] text-[#7c4a00] font-semibold disabled:opacity-50 transition-colors"
                  >
                    📵 কল ধরেনি (No Answer)
                  </button>
                </div>

                {/* Input Box + Bengali Speech Mic */}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleSendSimTurn(customInput);
                  }}
                  className="flex items-center gap-2 pt-1"
                >
                  <div className="relative flex-1">
                    <input
                      type="text"
                      value={customInput}
                      onChange={(e) => setCustomInput(e.target.value)}
                      disabled={callState !== 'connected' || isAiThinking}
                      placeholder={
                        callState === 'connected'
                          ? t(lang, 'গ্রাহক হিসেবে কিছু লিখুন (যেমন: ওয়ারেন্টি কতদিন?)...', 'Type as customer in Bangla or English...')
                          : t(lang, 'কল শুরু হলে এখানে প্রশ্ন টাইপ করতে পারবেন...', 'Start call to begin conversation...')
                      }
                      className="w-full pl-3 pr-9 py-2 rounded-xl border border-[#c4c7c5] text-xs bg-white text-[#1f1f1f] focus:outline-none focus:border-[#0b57d0] disabled:bg-[#f1f3f4]"
                    />
                    <button
                      type="button"
                      onClick={toggleSpeechRecognition}
                      disabled={callState !== 'connected' || isAiThinking}
                      className={`absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-full transition-colors ${
                        isListeningMic
                          ? 'bg-[#b3261e] text-white animate-pulse'
                          : 'text-[#5f6368] hover:text-[#0b57d0]'
                      } disabled:opacity-40`}
                      title="Speak via Microphone (bn-BD)"
                    >
                      {isListeningMic ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                    </button>
                  </div>

                  <button
                    type="submit"
                    disabled={callState !== 'connected' || !customInput.trim() || isAiThinking}
                    className="flex items-center gap-1 px-4 py-2 rounded-xl bg-[#0b57d0] hover:bg-[#0842a0] text-white text-xs font-semibold disabled:opacity-40 shadow-sm transition-all"
                  >
                    <Send className="w-3.5 h-3.5" />
                    {t(lang, 'পাঠান', 'Send')}
                  </button>
                </form>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* 2. MAIN SUB-TABS: LOGS VS REALTIME WEBHOOK STREAM         */}
      {/* ========================================================= */}
      <div className="flex items-center border-b border-[#e0e3e7] gap-4 sm:gap-6 text-xs sm:text-sm font-medium overflow-x-auto">
        <button
          type="button"
          onClick={() => setActiveTab('logs')}
          className={`pb-3 px-1 border-b-2 flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors ${
            activeTab === 'logs'
              ? 'border-[#0b57d0] text-[#0b57d0] font-bold'
              : 'border-transparent text-[#444746] hover:text-[#1f1f1f]'
          }`}
        >
          <PhoneCall className="w-4 h-4 shrink-0" />
          {t(lang, 'কল হিস্ট্রি ও অডিও রেকর্ড', 'Call History & Recorded Transcripts')}
          <span className="px-2 py-0.5 rounded-full bg-[#f1f3f4] text-[#1f1f1f] text-[11px] font-mono">
            {orderCallLogs.length}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('voice_orders')}
          className={`pb-3 px-1 border-b-2 flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors ${
            activeTab === 'voice_orders'
              ? 'border-[#0b57d0] text-[#0b57d0] font-bold'
              : 'border-transparent text-[#444746] hover:text-[#1f1f1f]'
          }`}
        >
          <Sparkles className="w-4 h-4 shrink-0" />
          {t(lang, 'ভয়েস থেকে অর্ডার (AI)', 'Voice-to-Order (AI)')}
          <span className="px-2 py-0.5 rounded-full bg-[#e6f4ea] text-[#137333] text-[11px] font-mono font-bold">
            {voiceCapturedCount}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('webhooks')}
          className={`pb-3 px-1 border-b-2 flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors ${
            activeTab === 'webhooks'
              ? 'border-[#0b57d0] text-[#0b57d0] font-bold'
              : 'border-transparent text-[#444746] hover:text-[#1f1f1f]'
          }`}
        >
          <Activity className="w-4 h-4 shrink-0" />
          {t(lang, 'লাইভ MuthoFun ও BDBulkSMS ওয়েবহুক স্ট্রিম', 'Live Carrier Webhook Stream & Delivery')}
          <span className="px-2 py-0.5 rounded-full bg-[#c2e7ff] text-[#001d35] text-[11px] font-mono font-bold">
            {webhookLogs.length}
          </span>
        </button>
      </div>

      {/* ========================================================= */}
      {/* TAB A: ORDER CALL HISTORY TABLE                           */}
      {/* ========================================================= */}
      {activeTab === 'logs' && (
        <div className="space-y-6">
          {/* Stats Cards */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div className="p-4 rounded-3xl bg-white border border-[#e0e3e7] space-y-1">
              <p className="text-xs text-[#5f6368]">{t(lang, 'মোট কল ট্রিগার', 'Total Calls Triggered')}</p>
              <p className="text-2xl font-bold font-mono text-[#1f1f1f]">{orderCallStats.total}</p>
            </div>
            <div className="p-4 rounded-3xl bg-white border border-[#e0e3e7] space-y-1">
              <p className="text-xs text-[#137333]">{t(lang, 'কলে কনফার্মড', 'Call Confirmed')}</p>
              <p className="text-2xl font-bold font-mono text-[#137333]">{orderCallStats.confirmed}</p>
            </div>
            <div className="p-4 rounded-3xl bg-white border border-[#e0e3e7] space-y-1">
              <p className="text-xs text-[#b06000]">{t(lang, 'কল ধরেনি (No Answer)', 'Missed / No Answer')}</p>
              <p className="text-2xl font-bold font-mono text-[#b06000]">{orderCallStats.noAnswer}</p>
            </div>
            <div className="p-4 rounded-3xl bg-white border border-[#e0e3e7] space-y-1">
              <p className="text-xs text-[#b3261e]">{t(lang, 'কলে বাতিল', 'Call Cancelled')}</p>
              <p className="text-2xl font-bold font-mono text-[#b3261e]">{orderCallStats.cancelled}</p>
            </div>
          </div>

          {/* Search & Filter Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-4 rounded-3xl border border-[#e0e3e7]">
            <div className="flex items-center gap-2 flex-1 min-w-[240px]">
              <Search className="w-4 h-4 text-[#5f6368]" />
              <input
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder={t(lang, 'অর্ডার নম্বর, কাস্টমার বা ফোন দিয়ে খুঁজুন...', 'Search by order #, customer, or phone...')}
                className="w-full text-xs bg-transparent focus:outline-none"
              />
            </div>
            <div className="flex items-center gap-2">
              <Filter className="w-3.5 h-3.5 text-[#5f6368]" />
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="px-3 py-1.5 rounded-xl border border-[#c4c7c5] text-xs bg-white font-medium"
              >
                <option value="all">{t(lang, 'সব স্ট্যাটাস', 'All Statuses')}</option>
                <option value="confirmed">Confirmed</option>
                <option value="cancelled">Cancelled</option>
                <option value="no_answer">No Answer</option>
                <option value="pending_call">Pending Call</option>
              </select>
            </div>
          </div>

          {/* Logs Table */}
          <div className="bg-white rounded-3xl border border-[#e0e3e7] overflow-hidden shadow-sm">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#e0e3e7] bg-[#f8f9fa] text-xs font-medium text-[#444746]">
                    <th className="py-3.5 px-5">{t(lang, 'অর্ডার ও কাস্টমার', 'Order & Customer')}</th>
                    <th className="py-3.5 px-4">{t(lang, 'গেটওয়ে প্রোভাইডার', 'Voice Provider')}</th>
                    <th className="py-3.5 px-4">{t(lang, 'কল স্ট্যাটাস', 'Call Status')}</th>
                    <th className="py-3.5 px-4">{t(lang, 'AI আউটকাম সারসংক্ষেপ', 'AI Summary')}</th>
                    <th className="py-3.5 px-4 text-right">{t(lang, 'পরিমাণ (৳)', 'Amount')}</th>
                    <th className="py-3.5 px-5 text-right">{t(lang, 'সময়', 'Timestamp')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#eef0f2] text-xs">
                  {filteredOrderCallLogs.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-10 text-center text-[#5f6368]">
                        {t(
                          lang,
                          'কোনো ভয়েস কল হিস্ট্রি পাওয়া যায়নি। উপরের সিমুলেটর বা অর্ডার পেজ থেকে কল চালু করুন।',
                          'No voice call logs found. Trigger calls from the sandbox above or Orders view.'
                        )}
                      </td>
                    </tr>
                  ) : (
                    filteredOrderCallLogs.map((log) => (
                      <tr key={log.id} className="hover:bg-[#f8f9fa] transition-colors">
                        <td className="py-3.5 px-5">
                          <p className="font-mono font-semibold text-[#1f1f1f]">{log.orderNumber}</p>
                          <p className="font-medium text-[#1f1f1f] mt-0.5">{log.customerName}</p>
                          <p className="font-mono text-[11px] text-[#5f6368]">{log.phone}</p>
                        </td>
                        <td className="py-3.5 px-4">
                          <span className="px-2.5 py-1 rounded-full bg-[#eef2f8] text-[#041e49] font-mono text-[11px] font-medium">
                            {log.provider}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full font-semibold text-[11px] ${
                              log.status === 'confirmed'
                                ? 'bg-[#e6f4ea] text-[#137333]'
                                : log.status === 'cancelled'
                                  ? 'bg-[#fce8e6] text-[#b3261e]'
                                  : log.status === 'no_answer'
                                    ? 'bg-[#fef7e0] text-[#b06000]'
                                    : 'bg-[#e8f0fe] text-[#0b57d0]'
                            }`}
                          >
                            {log.status === 'confirmed' && <CheckCircle2 className="w-3 h-3" />}
                            {log.status === 'no_answer' && <PhoneOff className="w-3 h-3" />}
                            <span className="capitalize">{log.status.replace('_', ' ')}</span>
                          </span>
                        </td>
                        <td className="py-3.5 px-4 max-w-[280px]">
                          <p className="text-[#1f1f1f] leading-snug">{log.summary}</p>
                          {log.transcript && (
                            <p className="font-mono text-[10px] text-[#5f6368] truncate mt-1">
                              {log.transcript}
                            </p>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono tabular-nums font-semibold text-[#1f1f1f]">
                          {formatTaka(log.totalAmount)}
                        </td>
                        <td className="py-3.5 px-5 text-right font-mono text-[11px] text-[#5f6368] whitespace-nowrap">
                          {new Date(log.timestamp).toLocaleString()}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* TAB B: AI VOICE-TO-ORDER TRANSCRIPTION & AUTO-SAVE        */}
      {/* ========================================================= */}
      {activeTab === 'voice_orders' && (
        onCreateOrder ? (
          <VoiceOrderCapturePanel
            lang={lang}
            workspace={workspace}
            products={products}
            orders={orders}
            onCreateOrder={onCreateOrder}
          />
        ) : (
          <div className="p-6 rounded-3xl bg-white border border-[#e0e3e7] text-sm text-[#5f6368]">
            {t(
              lang,
              'অর্ডার তৈরি করার অনুমতি পাওয়া যায়নি। দয়া করে অ্যাডমিন অ্যাকাউন্টে লগইন করে আবার চেষ্টা করুন।',
              'Order creation handler is not available in this view. Sign in as a store admin to save voice orders.'
            )}
          </div>
        )
      )}

      {/* ========================================================= */}
      {/* TAB C: REAL-TIME CARRIER WEBHOOK STREAM & DELIVERY RATES  */}
      {/* ========================================================= */}
      {activeTab === 'webhooks' && (
        <div className="space-y-6">
          {/* Live Delivery Rates KPI Bar */}
          <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
            {/* Voice Delivery Rate */}
            <div className="p-4 rounded-3xl bg-white border border-[#e0e3e7] space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs text-[#5f6368] font-medium">{t(lang, 'ভয়েস কল ডেলিভারি রেট', 'Voice Call Answer Rate')}</span>
                <PhoneCall className="w-4 h-4 text-[#0b57d0]" />
              </div>
              <p className="text-2xl font-bold font-mono text-[#0b57d0]">
                {webhookMetrics?.voiceDeliveryRate ?? 88.5}%
              </p>
              <div className="w-full bg-[#eef2f8] rounded-full h-1.5 overflow-hidden">
                <div
                  className="bg-[#0b57d0] h-1.5 rounded-full"
                  style={{ width: `${Math.min(100, webhookMetrics?.voiceDeliveryRate ?? 88.5)}%` }}
                />
              </div>
            </div>

            {/* SMS Delivery Rate */}
            <div className="p-4 rounded-3xl bg-white border border-[#e0e3e7] space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs text-[#5f6368] font-medium">{t(lang, 'BDBulkSMS ডেলিভারি (DLR)', 'SMS DLR Success Rate')}</span>
                <CheckCircle2 className="w-4 h-4 text-[#137333]" />
              </div>
              <p className="text-2xl font-bold font-mono text-[#137333]">
                {webhookMetrics?.smsDeliveryRate ?? 96.2}%
              </p>
              <div className="w-full bg-[#eef2f8] rounded-full h-1.5 overflow-hidden">
                <div
                  className="bg-[#137333] h-1.5 rounded-full"
                  style={{ width: `${Math.min(100, webhookMetrics?.smsDeliveryRate ?? 96.2)}%` }}
                />
              </div>
            </div>

            {/* Avg Call Duration */}
            <div className="p-4 rounded-3xl bg-white border border-[#e0e3e7] space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs text-[#5f6368] font-medium">{t(lang, 'গড় কল সময়কাল', 'Avg Call Duration')}</span>
                <Clock className="w-4 h-4 text-[#7c4a00]" />
              </div>
              <p className="text-2xl font-bold font-mono text-[#1f1f1f]">
                {webhookMetrics?.avgCallDurationSec ?? 42} <span className="text-xs text-[#5f6368] font-normal">{t(lang, 'সেকেন্ড', 'sec')}</span>
              </p>
              <p className="text-[11px] text-[#5f6368]">{t(lang, 'সফল কথপোকথন', 'for answered calls')}</p>
            </div>

            {/* Confirmation vs Cancellation Rate */}
            <div className="p-4 rounded-3xl bg-white border border-[#e0e3e7] space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs text-[#5f6368] font-medium">{t(lang, 'DTMF ১ কনফার্ম রেট', 'DTMF 1 Confirm Rate')}</span>
                <Sparkles className="w-4 h-4 text-[#137333]" />
              </div>
              <p className="text-2xl font-bold font-mono text-[#137333]">
                {webhookMetrics?.confirmedRate ?? 72.4}%
              </p>
              <p className="text-[11px] text-[#b3261e] font-mono">
                {t(lang, 'বাতিল রেট:', 'Cancel Rate:')} {webhookMetrics?.cancelledRate ?? 8.3}%
              </p>
            </div>

            {/* Total Webhooks */}
            <div className="p-4 rounded-3xl bg-white border border-[#e0e3e7] space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs text-[#5f6368] font-medium">{t(lang, 'ওয়েবহুক সিঙ্কড', 'Webhooks Received')}</span>
                <Activity className="w-4 h-4 text-[#0b57d0]" />
              </div>
              <p className="text-2xl font-bold font-mono text-[#1f1f1f]">
                {webhookMetrics?.totalEvents ?? webhookLogs.length}
              </p>
              <p className="text-[11px] text-[#5f6368] font-mono">
                {webhookMetrics?.totalVoiceCalls ?? 0} voice / {webhookMetrics?.totalSms ?? 0} sms
              </p>
            </div>
          </div>

          {/* Webhook Stream Filter & Action Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-4 rounded-3xl border border-[#e0e3e7]">
            <div className="flex items-center gap-2 flex-1 min-w-[220px]">
              <Search className="w-4 h-4 text-[#5f6368]" />
              <input
                value={webhookSearchQuery}
                onChange={(e) => setWebhookSearchQuery(e.target.value)}
                placeholder={t(lang, 'অর্ডার নম্বর, ফোন বা রেসপন্স দিয়ে খুঁজুন...', 'Filter webhook events by order #, phone, response...')}
                className="w-full text-xs bg-transparent focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setLiveStreamEnabled((prev) => !prev)}
                aria-label="Toggle live webhook auto-sync"
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-medium transition-colors ${
                  liveStreamEnabled
                    ? 'bg-[#e6f4ea] border-[#a8dab5] text-[#137333]'
                    : 'bg-[#f1f3f4] border-[#c4c7c5] text-[#5f6368]'
                }`}
              >
                {liveStreamEnabled ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                {liveStreamEnabled
                  ? t(lang, 'লাইভ সিঙ্ক চালু', 'Live Sync ON')
                  : t(lang, 'লাইভ সিঙ্ক পজড', 'Live Sync Paused')}
                {lastSyncedAt && (
                  <span className="font-mono text-[10px] opacity-80">· {lastSyncedAt}</span>
                )}
              </button>

              {/* Provider Filter */}
              <select
                aria-label={t(lang, 'প্রোভাইডার ফিল্টার', 'Filter by provider')}
                value={webhookProviderFilter}
                onChange={(e) => setWebhookProviderFilter(e.target.value)}
                className="px-3 py-1.5 rounded-xl border border-[#c4c7c5] text-xs bg-white font-medium"
              >
                <option value="all">{t(lang, 'সব প্রোভাইডার', 'All Providers')}</option>
                <option value="muthofun">MuthoFun Voice OBD</option>
                <option value="bdbulksms">BDBulkSMS DLR</option>
                <option value="bd_obd">Local BD OBD</option>
                <option value="twilio">Twilio Voice</option>
              </select>

              {/* Event Type Filter */}
              <select
                aria-label={t(lang, 'ইভেন্ট টাইপ ফিল্টার', 'Filter by event type')}
                value={webhookEventFilter}
                onChange={(e) => setWebhookEventFilter(e.target.value)}
                className="px-3 py-1.5 rounded-xl border border-[#c4c7c5] text-xs bg-white font-medium"
              >
                <option value="all">{t(lang, 'সব ইভেন্ট টাইপ', 'All Event Types')}</option>
                <option value="CALL_INITIATED">Automated Call Triggered</option>
                <option value="DTMF_CONFIRM">DTMF 1 Confirm</option>
                <option value="DTMF_CANCEL">DTMF 2 Cancel</option>
                <option value="INQUIRY_ANSWERED">Customer Inquiry Answered</option>
                <option value="CALL_ANSWERED">Call Answered</option>
                <option value="NO_ANSWER">No Answer / Busy</option>
                <option value="SMS_DELIVERED">SMS Delivered</option>
                <option value="SMS_FAILED">SMS Failed</option>
              </select>

              {/* Test Webhook Trigger Button */}
              <button
                type="button"
                onClick={() => setShowSimulateModal(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#0b57d0] hover:bg-[#0842a0] text-white text-xs font-semibold shadow-sm transition-colors"
              >
                <Radio className="w-3.5 h-3.5" />
                {t(lang, 'টেস্ট ওয়েবহুক ফায়ার করুন', 'Simulate Webhook Trigger')}
              </button>
            </div>
          </div>

          {/* Webhook Events Stream Table */}
          <div className="bg-white rounded-3xl border border-[#e0e3e7] overflow-hidden shadow-sm">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#e0e3e7] bg-[#f8f9fa] text-xs font-medium text-[#444746]">
                    <th className="py-3.5 px-5">{t(lang, 'সময় ও ইভেন্ট আইডি', 'Time & ID')}</th>
                    <th className="py-3.5 px-4">{t(lang, 'প্রোভাইডার গেটওয়ে', 'Gateway Provider')}</th>
                    <th className="py-3.5 px-4">{t(lang, 'অর্ডার ও ফোন', 'Order & Phone')}</th>
                    <th className="py-3.5 px-4">{t(lang, 'ইভেন্ট ও ডেলিভারি স্ট্যাটাস', 'Event & Delivery')}</th>
                    <th className="py-3.5 px-4">{t(lang, 'গ্রাহকের রেসপন্স ও DTMF', 'Customer Response & DTMF')}</th>
                    <th className="py-3.5 px-4 text-center">{t(lang, 'সময়কাল / DLR', 'Duration / DLR')}</th>
                    <th className="py-3.5 px-5 text-right">{t(lang, 'র’ পে-লোড', 'Raw Payload')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#eef0f2] text-xs">
                  {filteredWebhooks.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-10 text-center text-[#5f6368]">
                        {t(
                          lang,
                          'কোনো ওয়েবহুক ইভেন্ট পাওয়া যায়নি। "টেস্ট ওয়েবহুক ফায়ার করুন" দিয়ে সিমুলেট করুন।',
                          'No webhook events found matching filter. Use "Simulate Webhook Trigger" to test.'
                        )}
                      </td>
                    </tr>
                  ) : (
                    filteredWebhooks.map((log) => (
                      <tr key={log.id} className="hover:bg-[#f8f9fa] transition-colors">
                        <td className="py-3.5 px-5">
                          <p className="font-mono text-[11px] text-[#1f1f1f]">{new Date(log.receivedAt).toLocaleTimeString()}</p>
                          <p className="font-mono text-[10px] text-[#5f6368]">{log.id}</p>
                        </td>
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <span
                            className={`inline-block whitespace-nowrap px-2.5 py-1 rounded-full font-mono text-[11px] font-semibold ${
                              log.provider === 'muthofun'
                                ? 'bg-[#c2e7ff] text-[#001d35]'
                                : log.provider === 'bdbulksms'
                                  ? 'bg-[#e6f4ea] text-[#137333]'
                                  : 'bg-[#f1f3f4] text-[#444746]'
                            }`}
                          >
                            {log.providerLabel}
                          </span>
                        </td>
                        <td className="py-3.5 px-4">
                          <p className="font-mono font-semibold text-[#1f1f1f]">{log.orderNumber}</p>
                          <p className="font-mono text-[11px] text-[#5f6368]">{log.phone}</p>
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="space-y-1">
                            <span
                              className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                                log.eventType === 'DTMF_CONFIRM' || log.eventType === 'SMS_DELIVERED'
                                  ? 'bg-[#e6f4ea] text-[#137333]'
                                  : log.eventType === 'DTMF_CANCEL' || log.eventType === 'SMS_FAILED'
                                    ? 'bg-[#fce8e6] text-[#b3261e]'
                                    : log.eventType === 'NO_ANSWER'
                                      ? 'bg-[#fef7e0] text-[#b06000]'
                                      : 'bg-[#e8f0fe] text-[#0b57d0]'
                              }`}
                            >
                              {log.eventType}
                            </span>
                            <span className="block text-[10px] text-[#5f6368] capitalize">
                              Delivery: {log.deliveryStatus}
                            </span>
                          </div>
                        </td>
                        <td className="py-3.5 px-4 max-w-[240px]">
                          <p className="text-[#1f1f1f] font-medium leading-snug">{log.customerResponse || '-'}</p>
                          {log.dtmfDigit && (
                            <span className="inline-block mt-0.5 px-2 py-0.2 rounded bg-[#f1f3f4] font-mono text-[10px] text-[#041e49]">
                              DTMF Key: <strong>{log.dtmfDigit}</strong>
                            </span>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-center font-mono text-[11px] text-[#1f1f1f]">
                          {log.durationSec !== undefined ? `${log.durationSec}s` : log.dlrStatus || '-'}
                        </td>
                        <td className="py-3.5 px-5 text-right">
                          <button
                            type="button"
                            onClick={() =>
                              setInspectPayloadId(inspectPayloadId === log.id ? null : log.id)
                            }
                            className="inline-flex items-center gap-1 text-[11px] text-[#0b57d0] hover:underline font-mono"
                          >
                            <Code className="w-3 h-3" />
                            {inspectPayloadId === log.id ? 'লুকান' : 'JSON'}
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {/* Inspect Raw Payload Section if selected */}
            {inspectPayloadId && (
              <div className="p-4 bg-[#1f1f1f] text-emerald-400 font-mono text-xs border-t border-[#333]">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-white font-bold">
                    Raw Webhook Callback Payload (Event {inspectPayloadId})
                  </span>
                  <button
                    type="button"
                    onClick={() => setInspectPayloadId(null)}
                    className="text-xs text-neutral-400 hover:text-white"
                  >
                    Close [x]
                  </button>
                </div>
                <pre className="whitespace-pre-wrap break-all overflow-x-auto max-h-40">
                  {webhookLogs.find((l) => l.id === inspectPayloadId)?.rawPayloadSummary ||
                    JSON.stringify(webhookLogs.find((l) => l.id === inspectPayloadId), null, 2)}
                </pre>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* 3. SIMULATE WEBHOOK TRIGGER MODAL                         */}
      {/* ========================================================= */}
      {showSimulateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
          <div className="bg-white rounded-3xl p-6 w-full max-w-md shadow-2xl border border-[#e0e3e7] space-y-4">
            <div className="flex items-center justify-between border-b border-[#eef0f2] pb-3">
              <h3 className="text-sm font-bold text-[#1f1f1f] flex items-center gap-2">
                <Radio className="w-4 h-4 text-[#0b57d0]" />
                {t(lang, 'টেস্ট ক্যারিয়ার ওয়েবহুক ট্রিগার', 'Simulate Carrier Webhook Trigger')}
              </h3>
              <button
                type="button"
                onClick={() => setShowSimulateModal(false)}
                className="text-neutral-400 hover:text-neutral-700 text-sm font-bold"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleManualWebhookTrigger} className="space-y-3.5 text-xs">
              <div>
                <label className="block text-[#444746] font-medium mb-1">
                  {t(lang, 'প্রোভাইডার গেটওয়ে:', 'Gateway Provider:')}
                </label>
                <select
                  value={testSimProvider}
                  onChange={(e) => {
                    const prov = e.target.value as VoiceWebhookProvider;
                    setTestSimProvider(prov);
                    if (prov === 'bdbulksms') {
                      setTestSimEvent('SMS_DELIVERED');
                    } else {
                      setTestSimEvent('DTMF_CONFIRM');
                    }
                  }}
                  className="w-full px-3 py-2 rounded-xl border border-[#c4c7c5] bg-white font-medium"
                >
                  <option value="muthofun">MuthoFun Voice OBD</option>
                  <option value="bdbulksms">BDBulkSMS DLR</option>
                  <option value="bd_obd">Local BD Voice OBD</option>
                </select>
              </div>

              <div>
                <label className="block text-[#444746] font-medium mb-1">
                  {t(lang, 'ওয়েবহুক ইভেন্ট টাইপ:', 'Webhook Event Type:')}
                </label>
                <select
                  value={testSimEvent}
                  onChange={(e) => setTestSimEvent(e.target.value as VoiceWebhookEventType)}
                  className="w-full px-3 py-2 rounded-xl border border-[#c4c7c5] bg-white font-medium"
                >
                  {testSimProvider === 'bdbulksms' ? (
                    <>
                      <option value="SMS_DELIVERED">SMS_DELIVERED (Delivered to handset)</option>
                      <option value="SMS_FAILED">SMS_FAILED (Undelivered / Expired)</option>
                    </>
                  ) : (
                    <>
                      <option value="DTMF_CONFIRM">DTMF_CONFIRM (Customer pressed 1)</option>
                      <option value="DTMF_CANCEL">DTMF_CANCEL (Customer pressed 2)</option>
                      <option value="CALL_ANSWERED">CALL_ANSWERED (Customer answered & spoke)</option>
                      <option value="NO_ANSWER">NO_ANSWER (Busy / No Answer)</option>
                      <option value="CALL_FAILED">CALL_FAILED (Network / Invalid)</option>
                    </>
                  )}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[#444746] font-medium mb-1">
                    {t(lang, 'অর্ডার নম্বর:', 'Order #:')}
                  </label>
                  <input
                    type="text"
                    value={testSimOrderNo}
                    onChange={(e) => setTestSimOrderNo(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-[#c4c7c5] font-mono text-xs"
                    required
                  />
                </div>
                <div>
                  <label className="block text-[#444746] font-medium mb-1">
                    {t(lang, 'ফোন নম্বর:', 'Phone:')}
                  </label>
                  <input
                    type="text"
                    value={testSimPhone}
                    onChange={(e) => setTestSimPhone(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-[#c4c7c5] font-mono text-xs"
                    required
                  />
                </div>
              </div>

              {testSimProvider !== 'bdbulksms' && (
                <div>
                  <label className="block text-[#444746] font-medium mb-1">
                    {t(lang, 'কল স্থায়িত্ব (সেকেন্ড):', 'Call Duration (seconds):')}
                  </label>
                  <input
                    type="number"
                    value={testSimDuration}
                    onChange={(e) => setTestSimDuration(Number(e.target.value))}
                    min={0}
                    max={300}
                    className="w-full px-3 py-2 rounded-xl border border-[#c4c7c5] font-mono text-xs"
                  />
                </div>
              )}

              <div className="pt-2 flex items-center justify-end gap-2 border-t border-[#eef0f2]">
                <button
                  type="button"
                  onClick={() => setShowSimulateModal(false)}
                  className="px-4 py-2 rounded-xl border border-[#c4c7c5] text-xs font-medium text-[#444746] hover:bg-[#f1f3f4]"
                >
                  {t(lang, 'বাতিল', 'Cancel')}
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-[#0b57d0] hover:bg-[#0842a0] text-white text-xs font-semibold shadow-sm"
                >
                  {t(lang, 'ট্রিগার পাঠান', 'Trigger Webhook')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
