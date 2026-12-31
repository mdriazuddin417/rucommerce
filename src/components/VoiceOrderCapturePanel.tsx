import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  FileAudio,
  Loader2,
  Mic,
  ShoppingBag,
  Sparkles,
  Square,
  Upload,
} from 'lucide-react';
import type { LanguageCode, Order, PaymentMethod, Product, WorkspaceProfile } from '../types';
import { t } from '../lib/i18n';
import { apiFetch } from '../lib/apiClient';
import { calculateOrderTotals, formatTaka, isValidBdPhone } from '../utils/commerce';
import {
  buildOrderPayloadFromVoiceOrder,
  normalizeParsedVoiceOrder,
  type ParsedVoiceOrder,
  type RawParsedVoiceOrder,
} from '../utils/voiceOrderParser';
import {
  formatSttEngineBadge,
  normalizePlatformSttServiceId,
  type PlatformSttServiceId,
} from '../utils/sttProviders';

interface BrowserSpeechRecognitionAlternative {
  transcript?: string;
}

interface BrowserSpeechRecognitionResult {
  isFinal?: boolean;
  0?: BrowserSpeechRecognitionAlternative;
}

interface BrowserSpeechRecognitionEvent {
  resultIndex?: number;
  results?: ArrayLike<BrowserSpeechRecognitionResult>;
}

interface BrowserSpeechRecognitionInstance {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((ev: BrowserSpeechRecognitionEvent) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

interface VoiceOrderCapturePanelProps {
  lang: LanguageCode;
  workspace: WorkspaceProfile;
  products: Product[];
  orders: Order[];
  onCreateOrder: (ord: Omit<Order, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>) => Promise<Order>;
}

const MAX_UPLOAD_BYTES = 6 * 1024 * 1024;

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Could not read audio data.'));
    };
    reader.onerror = () => reject(new Error('Failed to read audio file.'));
    reader.readAsDataURL(blob);
  });
}

export function VoiceOrderCapturePanel({
  lang,
  workspace,
  products,
  orders,
  onCreateOrder,
}: VoiceOrderCapturePanelProps) {
  const [autoSaveEnabled, setAutoSaveEnabled] = useState(true);
  const [transcriptInput, setTranscriptInput] = useState('');
  const [isRecording, setIsRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [processing, setProcessing] = useState(false);
  const [savingOrder, setSavingOrder] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [parsedResult, setParsedResult] = useState<ParsedVoiceOrder | null>(null);
  const [activeSttService, setActiveSttService] = useState<PlatformSttServiceId>('gemini_transcribe');

  // Editable draft order fields populated after transcription/parsing
  const [customerName, setCustomerName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [selectedProductId, setSelectedProductId] = useState('');
  const [customItemName, setCustomItemName] = useState('');
  const [unitPrice, setUnitPrice] = useState(0);
  const [quantity, setQuantity] = useState(1);
  const [size, setSize] = useState('');
  const [color, setColor] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cod');
  const [notes, setNotes] = useState('');

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const speechRecRef = useRef<BrowserSpeechRecognitionInstance | null>(null);
  const speechFinalRef = useRef('');
  const speechLatestRef = useRef('');
  const speechStoppedManuallyRef = useRef(false);
  const chunksRef = useRef<Blob[]>([]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    let active = true;
    const syncActiveStt = () => {
      void apiFetch('/api/platform/service-controls')
        .then((res) => (res.ok ? res.json() : null))
        .then((json: { activeSttService?: string } | null) => {
          if (active && json?.activeSttService) {
            setActiveSttService(normalizePlatformSttServiceId(json.activeSttService));
          }
        })
        .catch(() => {
          // Keep current state cleanly if service-controls fetch fails transiently
        });
    };
    syncActiveStt();
    window.addEventListener('focus', syncActiveStt);

    return () => {
      active = false;
      window.removeEventListener('focus', syncActiveStt);
      if (timerRef.current) window.clearInterval(timerRef.current);
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
      if (speechRecRef.current) {
        try {
          speechRecRef.current.stop();
        } catch {
          // Ignore unmount stop errors
        }
      }
    };
  }, []);

  const selectedProduct = useMemo(
    () => products.find((p) => p.id === selectedProductId) || null,
    [products, selectedProductId]
  );

  const previewTotals = useMemo(
    () =>
      calculateOrderTotals(
        unitPrice,
        quantity,
        address,
        workspace.deliveryInsideDhaka ?? 70,
        workspace.deliveryOutsideDhaka ?? 130
      ),
    [unitPrice, quantity, address, workspace.deliveryInsideDhaka, workspace.deliveryOutsideDhaka]
  );

  const recentVoiceOrders = useMemo(
    () => orders.filter((o) => Boolean(o.callTranscript?.trim())).slice(0, 5),
    [orders]
  );

  const hydrateDraft = (parsed: ParsedVoiceOrder) => {
    setParsedResult(parsed);
    setTranscriptInput(parsed.transcript);
    setCustomerName(parsed.customerName);
    setPhone(parsed.phone);
    setAddress(parsed.address);
    setSelectedProductId(parsed.matchedProductId);
    setCustomItemName(parsed.matchedProductId ? '' : parsed.productQuery);
    setUnitPrice(parsed.unitPrice);
    setQuantity(parsed.quantity);
    setSize(parsed.size);
    setColor(parsed.color);
    setPaymentMethod(parsed.paymentMethod);
    setNotes(parsed.notes);
  };

  const commitOrderToDb = async (payload: Omit<Order, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>) => {
    setSavingOrder(true);
    setError('');
    try {
      const created = await onCreateOrder(payload);
      setSuccessMsg(
        t(
          lang,
          `অর্ডার ${created.orderNumber} (${created.customerName}) সরাসরি অর্ডার ডাটাবেসে সেভ হয়েছে — মোট ${formatTaka(created.totalAmount)}!`,
          `Order ${created.orderNumber} (${created.customerName}) saved directly to Orders DB — Total ${formatTaka(created.totalAmount)}!`
        )
      );
      return created;
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      return null;
    } finally {
      setSavingOrder(false);
    }
  };

  const runTranscribeAndParse = async (params: {
    audioBase64?: string;
    mimeType?: string;
    transcriptText?: string;
  }) => {
    setProcessing(true);
    setError('');
    setSuccessMsg('');
    try {
      const response = await apiFetch('/api/calls/transcribe-order', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          audioBase64: params.audioBase64,
          mimeType: params.mimeType,
          transcriptText: params.transcriptText,
          lang,
          products: products.slice(0, 60).map((p) => ({
            id: p.id,
            sku: p.sku,
            name: p.name,
            category: p.category,
            price: p.price,
            sizes: p.sizes,
            color: p.color,
            stock: p.stock,
          })),
        }),
      });
      const json = (await response.json().catch(() => ({}))) as {
        error?: string;
        transcript?: string;
        parsed?: RawParsedVoiceOrder;
      };
      if (!response.ok) {
        throw new Error(json.error || `Transcription failed (HTTP ${response.status}).`);
      }
      const transcript = json.transcript || params.transcriptText || '';
      const normalized = normalizeParsedVoiceOrder(json.parsed, transcript, products);
      hydrateDraft(normalized);

      if (autoSaveEnabled && normalized.canAutoSave) {
        const orderPayload = buildOrderPayloadFromVoiceOrder({
          existingOrdersCount: orders.length,
          customerName: normalized.customerName,
          phone: normalized.phone,
          address: normalized.address,
          productId: normalized.matchedProductId || undefined,
          itemName: normalized.matchedProductName || normalized.productQuery,
          unitPrice: normalized.unitPrice,
          quantity: normalized.quantity,
          size: normalized.size,
          color: normalized.color,
          paymentMethod: normalized.paymentMethod,
          transcript: normalized.transcript,
          notes: normalized.notes,
          deliveryInsideDhaka: workspace.deliveryInsideDhaka,
          deliveryOutsideDhaka: workspace.deliveryOutsideDhaka,
          status: 'confirmed',
        });
        await commitOrderToDb(orderPayload);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setProcessing(false);
    }
  };

  const handleStartRecording = async () => {
    setError('');
    setSuccessMsg('');

    // When Super Admin selects Browser Web Speech API ($0), transcribe speech directly in-browser
    // and send ONLY the small transcript text to Gemini Flash-Lite text parsing (zero audio billing).
    if (activeSttService === 'web_speech_api') {
      const win = window as unknown as {
        SpeechRecognition?: new () => BrowserSpeechRecognitionInstance;
        webkitSpeechRecognition?: new () => BrowserSpeechRecognitionInstance;
      };
      const SpeechRecCtor = win.SpeechRecognition || win.webkitSpeechRecognition;
      if (!SpeechRecCtor) {
        setError(
          t(
            lang,
            'আপনার ব্রাউজার Web Speech API সাপোর্ট করে না। Chrome/Edge ব্যবহার করুন অথবা নিচে ট্রান্সক্রিপ্ট পেস্ট করুন।',
            'Your browser does not support Web Speech API. Use Chrome/Edge or paste the transcript below.'
          )
        );
        return;
      }

      try {
        const rec = new SpeechRecCtor();
        rec.lang = lang === 'en' ? 'en-US' : 'bn-BD';
        rec.continuous = true;
        rec.interimResults = true;
        speechFinalRef.current = '';
        speechLatestRef.current = '';
        speechStoppedManuallyRef.current = false;

        rec.onresult = (ev) => {
          const results = ev.results;
          if (!results) return;
          let finalText = speechFinalRef.current;
          let interimText = '';
          const startIdx = typeof ev.resultIndex === 'number' ? ev.resultIndex : 0;
          for (let i = startIdx; i < results.length; i += 1) {
            const item = results[i];
            const piece = String(item?.[0]?.transcript || '').trim();
            if (!piece) continue;
            if (item?.isFinal) {
              finalText = `${finalText} ${piece}`.trim();
            } else {
              interimText = `${interimText} ${piece}`.trim();
            }
          }
          speechFinalRef.current = finalText;
          const combined = `${finalText} ${interimText}`.trim();
          speechLatestRef.current = combined;
          if (combined) {
            setTranscriptInput(combined);
          }
        };

        rec.onerror = (ev) => {
          const code = ev?.error || '';
          if (code === 'not-allowed' || code === 'service-not-allowed') {
            setError(
              t(
                lang,
                'মাইক্রোফোন অনুমতি পাওয়া যায়নি। ব্রাউজার সেটিংস থেকে অনুমতি দিন।',
                'Microphone permission denied. Please allow mic access in your browser.'
              )
            );
          } else if (code && code !== 'no-speech' && code !== 'aborted') {
            setError(
              t(
                lang,
                `ব্রাউজার ভয়েস ডিক্টেশন ত্রুটি: ${code}`,
                `Browser speech recognition error: ${code}`
              )
            );
          }
        };

        rec.onend = () => {
          if (timerRef.current) {
            window.clearInterval(timerRef.current);
            timerRef.current = null;
          }
          setIsRecording(false);
          speechRecRef.current = null;
          const spokenText = (speechLatestRef.current || speechFinalRef.current).trim();
          if (speechStoppedManuallyRef.current) {
            if (!spokenText) {
              setError(
                t(
                  lang,
                  'কোনো স্পষ্ট কথা শনাক্ত হয়নি। মাইকে স্পষ্ট করে বলে আবার চেষ্টা করুন।',
                  'No clear speech detected. Please speak clearly and try again.'
                )
              );
              return;
            }
            setTranscriptInput(spokenText);
            void runTranscribeAndParse({ transcriptText: spokenText });
          }
        };

        speechRecRef.current = rec;
        rec.start();
        setRecordSeconds(0);
        setIsRecording(true);
        timerRef.current = window.setInterval(() => {
          setRecordSeconds((prev) => prev + 1);
        }, 1000);
        return;
      } catch {
        setError(
          t(
            lang,
            'ব্রাউজার Web Speech মাইক চালু করা যায়নি। অনুগ্রহ করে আবার চেষ্টা করুন।',
            'Could not start browser Web Speech microphone. Please try again.'
          )
        );
        return;
      }
    }

    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setError(
        t(
          lang,
          'আপনার ব্রাউজার সরাসরি মাইক রেকর্ডিং সাপোর্ট করে না। অডিও ফাইল আপলোড বা ট্রান্সক্রিপ্ট পেস্ট করুন।',
          'Live microphone recording is not supported in this browser. Upload an audio file or paste a transcript instead.'
        )
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const preferredMime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
          ? 'audio/webm'
          : '';
      const recorder = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime })
        : new MediaRecorder(stream);

      chunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((tr) => tr.stop());
        if (timerRef.current) {
          window.clearInterval(timerRef.current);
          timerRef.current = null;
        }
        setIsRecording(false);
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        if (blob.size < 512) {
          setError(t(lang, 'রেকর্ডিং খুবই ছোট হয়েছে। আবার চেষ্টা করুন।', 'Recording was too short. Please try again.'));
          return;
        }
        try {
          const base64 = await blobToBase64(blob);
          await runTranscribeAndParse({
            audioBase64: base64,
            mimeType: blob.type || 'audio/webm',
          });
        } catch (err) {
          setError(err instanceof Error ? err.message : String(err));
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecordSeconds(0);
      setIsRecording(true);
      timerRef.current = window.setInterval(() => {
        setRecordSeconds((prev) => prev + 1);
      }, 1000);
    } catch {
      setError(
        t(
          lang,
          'মাইক্রোফোন অনুমতি পাওয়া যায়নি। ব্রাউজার সেটিংস থেকে অনুমতি দিন।',
          'Microphone permission denied. Please allow mic access in your browser.'
        )
      );
    }
  };

  const handleStopRecording = () => {
    if (speechRecRef.current) {
      speechStoppedManuallyRef.current = true;
      try {
        speechRecRef.current.stop();
      } catch {
        // Ignore stop race
      }
      return;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (activeSttService === 'web_speech_api') {
      setError(
        t(
          lang,
          'বর্তমানে ব্রাউজার Web Speech API (৳০) সক্রিয় — এটি শুধু লাইভ মাইকে চলে। অডিও ফাইল আপলোডের জন্য সুপার অ্যাডমিন -> সকল খরচ থেকে Groq Whisper Large v3 অথবা Gemini Transcribe সিলেক্ট করুন।',
          'Browser Web Speech API ($0) only supports live mic dictation. Select Groq Whisper Large v3 or Gemini Transcribe in Super Admin -> All Costs to transcribe uploaded audio files.'
        )
      );
      return;
    }
    if (!file.type.startsWith('audio/')) {
      setError(t(lang, 'অনুগ্রহ করে একটি বৈধ অডিও ফাইল (MP3/WAV/M4A/WebM) নির্বাচন করুন।', 'Please select a valid audio file (MP3, WAV, M4A, WebM, OGG).'));
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      setError(t(lang, 'অডিও ফাইল সর্বোচ্চ ৬ MB হতে পারবে।', 'Audio file must be 6 MB or smaller.'));
      return;
    }
    try {
      const base64 = await blobToBase64(file);
      await runTranscribeAndParse({ audioBase64: base64, mimeType: file.type });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleManualSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const itemName = selectedProduct?.name || customItemName.trim();
    if (!customerName.trim() || !address.trim() || !itemName) {
      setError(
        t(
          lang,
          'অর্ডার সেভ করতে কাস্টমারের নাম, ঠিকানা এবং পণ্যের নাম আবশ্যক।',
          'Customer name, delivery address, and product name are required.'
        )
      );
      return;
    }
    if (!isValidBdPhone(phone)) {
      setError(
        t(
          lang,
          'একটি সঠিক বাংলাদেশী মোবাইল নম্বর দিন (যেমন: 017XXXXXXXX)।',
          'Enter a valid Bangladesh phone number (e.g. 017XXXXXXXX).'
        )
      );
      return;
    }

    const payload = buildOrderPayloadFromVoiceOrder({
      existingOrdersCount: orders.length,
      customerName,
      phone,
      address,
      productId: selectedProduct?.id,
      itemName,
      unitPrice,
      quantity,
      size,
      color,
      paymentMethod,
      transcript: transcriptInput || `${customerName} ordered ${itemName} x${quantity}`,
      notes,
      deliveryInsideDhaka: workspace.deliveryInsideDhaka,
      deliveryOutsideDhaka: workspace.deliveryOutsideDhaka,
      status: 'confirmed',
    });

    const saved = await commitOrderToDb(payload);
    if (saved) {
      setParsedResult(null);
      setTranscriptInput('');
      setCustomerName('');
      setPhone('');
      setAddress('');
      setSelectedProductId('');
      setCustomItemName('');
      setUnitPrice(0);
      setQuantity(1);
      setSize('');
      setColor('');
      setNotes('');
    }
  };

  const missingLabels: Record<string, { bn: string; en: string }> = {
    customerName: { bn: 'নাম', en: 'Customer Name' },
    phone: { bn: 'সঠিক মোবাইল নম্বর', en: 'Valid Phone' },
    address: { bn: 'ঠিকানা', en: 'Address' },
    product: { bn: 'পণ্য', en: 'Product' },
  };

  return (
    <div className="space-y-6">
      {/* Input Card */}
      <section className="bg-white border border-[#e0e3e7] rounded-3xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h3 className="text-base sm:text-lg font-semibold text-[#1f1f1f] flex items-center gap-2">
              <Sparkles className="w-5 h-5 text-[#0b57d0]" />
              {t(
                lang,
                'ভয়েস কল থেকে অটোমেটিক অর্ডার এন্ট্রি (AI)',
                'Voice Call Recognition → Auto Order Capture'
              )}
            </h3>
            <p className="text-xs text-[#5f6368]">
              {activeSttService === 'web_speech_api'
                ? t(
                    lang,
                    'ব্রাউজার Web Speech API (৳০) সক্রিয়: মাইকে কথা বললে ব্রাউজারেই বাংলায় টেক্সট হবে, আর শুধু ছোট টেক্সট Flash-Lite দিয়ে অর্ডারে রূপান্তর হবে।',
                    'Browser Web Speech API ($0) active: live mic converts speech in-browser, then Flash-Lite extracts the order at zero audio cost.'
                  )
                : activeSttService === 'groq_whisper_v3'
                  ? t(
                      lang,
                      'Groq Whisper Large v3 সক্রিয়: মাইকে রেকর্ড করুন অথবা কল রেকর্ডিং/ভয়েস নোট আপলোড করুন — দ্রুত বাংলা STT হয়ে অর্ডার ডাটাবেসে সেভ হবে।',
                      'Groq Whisper Large v3 active: record speech or upload recorded calls/voice notes for low-cost high-accuracy Bangla transcription.'
                    )
                  : t(
                      lang,
                      'মাইকে কথা বলুন, কল রেকর্ডিং আপলোড করুন, অথবা কল ট্রান্সক্রিপ্ট দিন — AI (Gemini 3.5 Transcribe) স্বয়ংক্রিয়ভাবে বাংলা/Banglish/English অডিও শুনে অর্ডার ডাটাবেসে সেভ করবে।',
                      'Record live speech, upload a call recording, or paste a transcript — Gemini 3.5 Transcribe extracts customer details, matches your catalog, and saves directly to Orders DB.'
                    )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <span
              data-testid="voice-order-stt-badge"
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold border whitespace-nowrap ${
                activeSttService === 'web_speech_api'
                  ? 'bg-[#e6f4ea] border-[#b7e1cd] text-[#137333]'
                  : 'bg-[#e8f0fe] border-[#d3e3fd] text-[#0b57d0]'
              }`}
            >
              <Mic className="w-3.5 h-3.5" />
              {t(lang, 'ইঞ্জিন:', 'STT:')}{' '}
              {formatSttEngineBadge(activeSttService, lang)}
            </span>

            <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#f3f6fc] border border-[#d3e3fd] text-xs font-medium text-[#041e49] cursor-pointer">
              <input
                type="checkbox"
                checked={autoSaveEnabled}
                onChange={(e) => setAutoSaveEnabled(e.target.checked)}
                className="accent-[#0b57d0]"
              />
              {t(lang, 'সব তথ্য ঠিক থাকলে অটো-সেভ', 'Auto-save when complete')}
            </label>
          </div>
        </div>

        {/* Recording & Upload Controls */}
        <div className="flex flex-wrap items-center gap-2.5">
          {!isRecording ? (
            <button
              type="button"
              disabled={processing}
              onClick={() => void handleStartRecording()}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#0b57d0] text-white text-xs sm:text-sm font-medium hover:bg-[#0842a0] disabled:opacity-50"
            >
              <Mic className="w-4 h-4" />
              {t(lang, 'কল রেকর্ড শুরু করুন', 'Start Live Recording')}
            </button>
          ) : (
            <button
              type="button"
              onClick={handleStopRecording}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#d93025] text-white text-xs sm:text-sm font-medium hover:bg-[#b3261e]"
            >
              <Square className="w-3.5 h-3.5 fill-current" />
              {t(
                lang,
                `থামান ও পার্স করুন (${recordSeconds}s)`,
                `Stop & Parse (${recordSeconds}s)`
              )}
            </button>
          )}

          <input
            ref={fileInputRef}
            type="file"
            accept="audio/*"
            onChange={(e) => void handleFileUpload(e)}
            className="hidden"
          />
          <button
            type="button"
            disabled={processing || isRecording}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full border border-[#c4c7c5] bg-white text-xs sm:text-sm font-medium text-[#1f1f1f] hover:bg-[#f3f6fc] disabled:opacity-50"
          >
            <Upload className="w-4 h-4" />
            {t(lang, 'কল রেকর্ডিং আপলোড (Audio)', 'Upload Call Audio')}
          </button>

          {processing && (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#0b57d0]">
              <Loader2 className="w-4 h-4 animate-spin" />
              {t(lang, 'অডিও ট্রান্সক্রাইব ও অর্ডার পার্স হচ্ছে...', 'Transcribing & parsing order...')}
            </span>
          )}
        </div>

        {/* Transcript Input */}
        <div className="space-y-2">
          <label
            htmlFor="voice-order-transcript"
            className="text-xs font-medium text-[#444746] flex items-center gap-1.5"
          >
            <FileAudio className="w-3.5 h-3.5 text-[#0b57d0]" />
            {t(
              lang,
              'কল ট্রান্সক্রিপ্ট (অডিও থেকে স্বয়ংক্রিয়ভাবে আসে বা এখানে পেস্ট করুন)',
              'Call Transcript (auto-filled from audio or paste spoken text)'
            )}
          </label>
          <textarea
            id="voice-order-transcript"
            rows={3}
            value={transcriptInput}
            onChange={(e) => setTranscriptInput(e.target.value)}
            placeholder={t(
              lang,
              'যেমন: "আমি তানভীর, নম্বর ০১৭১১-২২৩৩৪৪, ঠিকানা মিরপুর ১০ ঢাকা। আমাকে ২টা সাদা কটন পাঞ্জাবি XL সাইজ দিন, ক্যাশ অন ডেলিভারিতে।"',
              'e.g. "I am Tanvir, phone 01711223344, address Mirpur 10 Dhaka. Send 2 white Cotton Panjabi XL, cash on delivery."'
            )}
            className="w-full px-4 py-3 rounded-2xl border border-[#c4c7c5] text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#0b57d0]"
          />
          <div className="flex justify-end">
            <button
              type="button"
              disabled={processing || !transcriptInput.trim()}
              onClick={() => void runTranscribeAndParse({ transcriptText: transcriptInput })}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#e8f0fe] text-[#0b57d0] text-xs font-semibold hover:bg-[#d3e3fd] disabled:opacity-50"
            >
              <Sparkles className="w-3.5 h-3.5" />
              {t(lang, 'ট্রান্সক্রিপ্ট থেকে অর্ডার বের করুন', 'Parse Order from Transcript')}
            </button>
          </div>
        </div>

        {error && (
          <div className="px-4 py-3 rounded-2xl bg-[#fce8e6] border border-[#f6aea9] text-xs text-[#b3261e] flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}
        {successMsg && (
          <div className="px-4 py-3 rounded-2xl bg-[#e6f4ea] border border-[#b7e1cd] text-xs text-[#137333] font-medium flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{successMsg}</span>
          </div>
        )}
      </section>

      {/* Review & Save Parsed Order Form */}
      <form
        onSubmit={(e) => void handleManualSave(e)}
        className="bg-white border border-[#e0e3e7] rounded-3xl p-5 sm:p-6 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-sm sm:text-base font-semibold text-[#1f1f1f] flex items-center gap-2">
            <ShoppingBag className="w-4 h-4 text-[#0b57d0]" />
            {t(lang, 'পার্স করা অর্ডার রিভিউ ও সেভ', 'Review & Save Parsed Order')}
          </h4>
          {parsedResult && (
            <span
              className={`px-3 py-1 rounded-full text-xs font-semibold ${
                parsedResult.confidence === 'high'
                  ? 'bg-[#e6f4ea] text-[#137333]'
                  : parsedResult.confidence === 'medium'
                    ? 'bg-[#fef7e0] text-[#b06000]'
                    : 'bg-[#fce8e6] text-[#b3261e]'
              }`}
            >
              {t(lang, 'কনফিডেন্স:', 'Confidence:')} {parsedResult.confidence.toUpperCase()}
            </span>
          )}
        </div>

        {parsedResult && parsedResult.missingFields.length > 0 && (
          <div className="px-3.5 py-2.5 rounded-2xl bg-[#fef7e0] border border-[#f6c85f] text-xs text-[#b06000]">
            {t(lang, 'অটো-সেভ করার জন্য নিচের তথ্যগুলো পূরণ করুন: ', 'Missing required fields before saving: ')}
            <strong>
              {parsedResult.missingFields
                .map((f) => (lang === 'bn' ? missingLabels[f]?.bn : missingLabels[f]?.en) || f)
                .join(', ')}
            </strong>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          <label className="block space-y-1">
            <span className="text-xs font-medium text-[#444746]">
              {t(lang, 'কাস্টমারের নাম *', 'Customer Name *')}
            </span>
            <input
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              placeholder={t(lang, 'নাম লিখুন', 'Full name')}
              className="w-full px-3.5 py-2 rounded-xl border border-[#c4c7c5] text-sm bg-white"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-xs font-medium text-[#444746]">
              {t(lang, 'মোবাইল নম্বর *', 'Phone Number *')}
            </span>
            <input
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="017XXXXXXXX"
              className="w-full px-3.5 py-2 rounded-xl border border-[#c4c7c5] text-sm font-mono bg-white"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-xs font-medium text-[#444746]">
              {t(lang, 'পেমেন্ট মাধ্যম', 'Payment Method')}
            </span>
            <select
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
              className="w-full px-3.5 py-2 rounded-xl border border-[#c4c7c5] text-sm bg-white"
            >
              <option value="cod">Cash on Delivery (COD)</option>
              <option value="bkash">bKash</option>
              <option value="nagad">Nagad</option>
            </select>
          </label>

          <label className="block space-y-1 sm:col-span-2 lg:col-span-3">
            <span className="text-xs font-medium text-[#444746]">
              {t(lang, 'ডেলিভারি ঠিকানা *', 'Delivery Address *')}
            </span>
            <input
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder={t(lang, 'বাড়ি/রোড, এলাকা, শহর', 'House/Road, Area, City')}
              className="w-full px-3.5 py-2 rounded-xl border border-[#c4c7c5] text-sm bg-white"
            />
          </label>

          <label className="block space-y-1 sm:col-span-2">
            <span className="text-xs font-medium text-[#444746]">
              {t(lang, 'ক্যাটালগ পণ্য নির্বাচন', 'Matched Catalog Product')}
            </span>
            <select
              value={selectedProductId}
              onChange={(e) => {
                const pid = e.target.value;
                setSelectedProductId(pid);
                const found = products.find((p) => p.id === pid);
                if (found) {
                  setUnitPrice(found.price);
                  setCustomItemName('');
                }
              }}
              className="w-full px-3.5 py-2 rounded-xl border border-[#c4c7c5] text-sm bg-white"
            >
              <option value="">{t(lang, 'কাস্টম আইটেম লিখুন...', 'Custom item (enter below)')}</option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} — {formatTaka(p.price)} ({t(lang, 'স্টক:', 'Stock:')} {p.stock})
                </option>
              ))}
            </select>
          </label>

          {!selectedProductId && (
            <label className="block space-y-1">
              <span className="text-xs font-medium text-[#444746]">
                {t(lang, 'কাস্টম পণ্যের নাম *', 'Custom Item Name *')}
              </span>
              <input
                value={customItemName}
                onChange={(e) => setCustomItemName(e.target.value)}
                placeholder={t(lang, 'পণ্যের নাম', 'Item name')}
                className="w-full px-3.5 py-2 rounded-xl border border-[#c4c7c5] text-sm bg-white"
              />
            </label>
          )}

          <label className="block space-y-1">
            <span className="text-xs font-medium text-[#444746]">
              {t(lang, 'একক দাম (৳)', 'Unit Price (৳)')}
            </span>
            <input
              type="number"
              min={0}
              value={unitPrice}
              onChange={(e) => setUnitPrice(Math.max(0, Number(e.target.value) || 0))}
              className="w-full px-3.5 py-2 rounded-xl border border-[#c4c7c5] text-sm font-mono bg-white"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-xs font-medium text-[#444746]">
              {t(lang, 'পরিমাণ', 'Quantity')}
            </span>
            <input
              type="number"
              min={1}
              value={quantity}
              onChange={(e) => setQuantity(Math.max(1, Math.round(Number(e.target.value) || 1)))}
              className="w-full px-3.5 py-2 rounded-xl border border-[#c4c7c5] text-sm font-mono bg-white"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-xs font-medium text-[#444746]">
              {t(lang, 'সাইজ / রঙ (ঐচ্ছিক)', 'Size / Color (Optional)')}
            </span>
            <div className="flex gap-2">
              <input
                value={size}
                onChange={(e) => setSize(e.target.value)}
                placeholder={t(lang, 'সাইজ', 'Size')}
                className="w-1/2 px-3 py-2 rounded-xl border border-[#c4c7c5] text-sm bg-white"
              />
              <input
                value={color}
                onChange={(e) => setColor(e.target.value)}
                placeholder={t(lang, 'রঙ', 'Color')}
                className="w-1/2 px-3 py-2 rounded-xl border border-[#c4c7c5] text-sm bg-white"
              />
            </div>
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[#eef0f2]">
          <div className="text-xs font-mono tabular-nums text-[#444746]">
            {t(lang, 'সাবটোটাল:', 'Subtotal:')} <strong>{formatTaka(previewTotals.subtotal)}</strong> +{' '}
            {t(lang, 'ডেলিভারি:', 'Delivery:')}{' '}
            <strong>{formatTaka(previewTotals.deliveryCharge)}</strong> ({previewTotals.isDhaka ? 'Dhaka' : 'Outside'}) ={' '}
            <strong className="text-[#0b57d0] text-sm">{formatTaka(previewTotals.totalAmount)}</strong>
          </div>

          <button
            type="submit"
            disabled={savingOrder}
            className="inline-flex items-center gap-2 px-6 py-2.5 rounded-full bg-[#0b57d0] text-white text-sm font-medium hover:bg-[#0842a0] disabled:opacity-50"
          >
            {savingOrder ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
            {savingOrder
              ? t(lang, 'সেভ হচ্ছে...', 'Saving...')
              : t(lang, 'অর্ডার ডাটাবেসে সেভ করুন', 'Save Order to Database')}
          </button>
        </div>
      </form>

      {/* Recent Voice-Captured Orders */}
      {recentVoiceOrders.length > 0 && (
        <section className="bg-white border border-[#e0e3e7] rounded-3xl p-5 sm:p-6 space-y-3">
          <h4 className="text-sm font-semibold text-[#1f1f1f]">
            {t(lang, 'সাম্প্রতিক ভয়েস-ক্যাপচার অর্ডারসমূহ', 'Recent Voice-Captured Orders')}
          </h4>
          <div className="divide-y divide-[#eef0f2] border border-[#e0e3e7] rounded-2xl overflow-hidden text-xs">
            {recentVoiceOrders.map((ord) => (
              <div key={ord.id} className="px-4 py-3 flex flex-wrap items-center justify-between gap-2">
                <div className="space-y-0.5 min-w-0">
                  <p className="font-semibold text-[#1f1f1f]">
                    <span className="font-mono text-[#0b57d0]">{ord.orderNumber}</span> · {ord.customerName} ({ord.phone})
                  </p>
                  <p className="text-[11px] text-[#5f6368] truncate max-w-xl">
                    {ord.itemsSummary} · {ord.address}
                  </p>
                </div>
                <span className="font-mono font-semibold text-[#137333] tabular-nums">
                  {formatTaka(ord.totalAmount)}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
