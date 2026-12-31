import type { LanguageCode } from '../types';

export type PlatformSttServiceId = 'gemini_transcribe' | 'web_speech_api' | 'groq_whisper_v3';

export interface PlatformSttServiceSpec {
  id: PlatformSttServiceId;
  provider: 'gemini' | 'browser' | 'groq';
  titleBn: string;
  titleEn: string;
  shortLabelBn: string;
  shortLabelEn: string;
  badgeBn: string;
  badgeEn: string;
  subtitleBn: string;
  subtitleEn: string;
  noteBn: string;
  noteEn: string;
  usdPerMinute: number;
  freeMonthlyMinutes: number;
  isUnlimitedFree: boolean;
  envVarsRequired: string[];
}

export const PLATFORM_STT_SERVICE_CATALOG: Record<PlatformSttServiceId, PlatformSttServiceSpec> = {
  gemini_transcribe: {
    id: 'gemini_transcribe',
    provider: 'gemini',
    titleBn: 'Gemini ভয়েস ট্রান্সক্রিপশন (Voice-to-Order)',
    titleEn: 'Gemini Voice Transcription (Voice-to-Order)',
    shortLabelBn: 'Gemini 3.5 Transcribe',
    shortLabelEn: 'Gemini 3.5 Transcribe',
    badgeBn: 'বর্তমান · PAYG',
    badgeEn: 'Current · PAYG',
    subtitleBn: 'কল অডিও ও ভয়েস নোট সরাসরি Gemini Audio দিয়ে টেক্সট ও অর্ডার এক্সট্রাকশন',
    subtitleEn: 'Cloud audio transcription + extraction via Gemini Audio API',
    noteBn: '~৩২ টোকেন/সেকেন্ড · প্রতি মিনিটে ~৳০.৭০ (PAYG)',
    noteEn: '~32 tokens/sec audio input rate (~$0.0058/min)',
    usdPerMinute: 0.0058,
    freeMonthlyMinutes: 0,
    isUnlimitedFree: false,
    envVarsRequired: ['GEMINI_API_KEY'],
  },
  web_speech_api: {
    id: 'web_speech_api',
    provider: 'browser',
    titleBn: 'ব্রাউজার Web Speech API — ৳০ Voice-to-Order',
    titleEn: 'Browser Web Speech API — $0 Voice-to-Order',
    shortLabelBn: 'Web Speech API (৳০)',
    shortLabelEn: 'Web Speech API ($0)',
    badgeBn: '১০০% ফ্রি · ৳০',
    badgeEn: '100% Free · $0',
    subtitleBn: 'ব্রাউজারেই বাংলা/ইংরেজি ভয়েস থেকে টেক্সট -> শুধু ছোট টেক্সট Flash-Lite-এ অর্ডার পার্স',
    subtitleEn: 'Live speech-to-text in browser -> parses small text inside Gemini 30K free tier',
    noteBn: 'অডিও ট্রান্সক্রিপশন খরচ ৳০ (ব্রাউজারে চলে, কোনো অডিও API বিল নেই)',
    noteEn: '$0 audio transcription cost (runs in browser; parses small text only)',
    usdPerMinute: 0,
    freeMonthlyMinutes: 0,
    isUnlimitedFree: true,
    envVarsRequired: [],
  },
  groq_whisper_v3: {
    id: 'groq_whisper_v3',
    provider: 'groq',
    titleBn: 'Groq Whisper Large v3 (অডিও ফাইল STT)',
    titleEn: 'Groq Whisper Large v3 (Audio File STT)',
    shortLabelBn: 'Groq Whisper Large v3',
    shortLabelEn: 'Groq Whisper Large v3',
    badgeBn: '৪৮০ মি. ফ্রি · সাশ্রয়ী',
    badgeEn: '480m Free · Low Cost',
    subtitleBn: 'কল রেকর্ডিং ও হোয়াটসঅ্যাপ অডিও ফাইলের জন্য Groq-এ দ্রুত বাংলা Whisper ট্রান্সক্রিপশন',
    subtitleEn: 'Ultra-fast cloud Whisper v3 Bangla STT for uploaded audio & recordings',
    noteBn: 'মাসিক ~৪৮০ মিনিট ফ্রি টিয়ার, এরপর ~$০.১১১/ঘণ্টা (~৳০.২২/মিনিট)',
    noteEn: '~480 min/mo free tier, then ~$0.111/hr (~$0.00185/min)',
    usdPerMinute: 0.00185,
    freeMonthlyMinutes: 480,
    isUnlimitedFree: false,
    envVarsRequired: ['GROQ_API_KEY'],
  },
};

export const PLATFORM_STT_SERVICE_LIST: PlatformSttServiceSpec[] = [
  PLATFORM_STT_SERVICE_CATALOG.gemini_transcribe,
  PLATFORM_STT_SERVICE_CATALOG.web_speech_api,
  PLATFORM_STT_SERVICE_CATALOG.groq_whisper_v3,
];

export function normalizePlatformSttServiceId(value?: string): PlatformSttServiceId {
  if (value && value in PLATFORM_STT_SERVICE_CATALOG) {
    return value as PlatformSttServiceId;
  }
  return 'gemini_transcribe';
}

export function getPlatformSttSpec(value?: string): PlatformSttServiceSpec {
  return PLATFORM_STT_SERVICE_CATALOG[normalizePlatformSttServiceId(value)];
}

export function getAudioFileExtensionFromMime(mime?: string): string {
  const base = String(mime || '').split(';')[0].trim().toLowerCase();
  if (base === 'audio/wav' || base === 'audio/x-wav' || base === 'audio/wave') return 'wav';
  if (base === 'audio/mpeg' || base === 'audio/mp3') return 'mp3';
  if (base === 'audio/mp4' || base === 'audio/m4a' || base === 'audio/x-m4a') return 'm4a';
  if (base === 'audio/ogg') return 'ogg';
  if (base === 'audio/flac') return 'flac';
  return 'webm';
}

export function formatSttEngineBadge(serviceId?: string, lang: LanguageCode = 'bn'): string {
  const spec = getPlatformSttSpec(serviceId);
  return lang === 'en' ? spec.shortLabelEn : spec.shortLabelBn;
}
