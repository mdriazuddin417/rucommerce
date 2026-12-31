import type { VoiceGender } from './voiceProfiles';

export type PlatformTtsServiceId =
  | 'flash_lite_tts'
  | 'flash_hd_tts'
  | 'azure_neural_tts'
  | 'gcloud_standard_tts'
  | 'gcloud_wavenet_tts';

export interface PlatformTtsServiceSpec {
  id: PlatformTtsServiceId;
  provider: 'gemini' | 'azure' | 'gcloud';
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
  freeMonthlyCharsLabelBn: string;
  freeMonthlyCharsLabelEn: string;
  defaultVoices: {
    female: string;
    male: string;
  };
  envVarsRequired: string[];
}

export const PLATFORM_TTS_SERVICE_CATALOG: Record<PlatformTtsServiceId, PlatformTtsServiceSpec> = {
  flash_lite_tts: {
    id: 'flash_lite_tts',
    provider: 'gemini',
    titleBn: 'Gemini TTS — Flash-Lite সাশ্রয়ী',
    titleEn: 'Gemini TTS — Flash-Lite Budget',
    shortLabelBn: 'Gemini Flash-Lite TTS',
    shortLabelEn: 'Gemini Flash-Lite TTS',
    badgeBn: 'বর্তমান · PAYG',
    badgeEn: 'Current · PAYG',
    subtitleBn: 'দ্রুত ও স্বাভাবিক বাংলা AI ভয়েস (প্রতি মিনিটে পে-অ্যাজ-ইউ-গো)',
    subtitleEn: 'Fast natural Bangla AI voice (pay-as-you-go per minute)',
    noteBn: 'ফ্রি কোটা নেই · Gemini API বিলে যুক্ত হয় (~৳১.৩৮/মিনিট)',
    noteEn: 'No free tier · billed on Gemini API (~$0.0115/min)',
    usdPerMinute: 0.0115,
    freeMonthlyMinutes: 0,
    freeMonthlyCharsLabelBn: '০ ফ্রি (PAYG)',
    freeMonthlyCharsLabelEn: '0 Free (PAYG)',
    defaultVoices: { female: 'Kore', male: 'Puck' },
    envVarsRequired: ['GEMINI_API_KEY'],
  },
  flash_hd_tts: {
    id: 'flash_hd_tts',
    provider: 'gemini',
    titleBn: 'Gemini TTS — Flash HD প্রিমিয়াম',
    titleEn: 'Gemini TTS — Flash HD Premium',
    shortLabelBn: 'Gemini Flash HD TTS',
    shortLabelEn: 'Gemini Flash HD TTS',
    badgeBn: 'প্রিমিয়াম · PAYG',
    badgeEn: 'Premium · PAYG',
    subtitleBn: 'সর্বোচ্চ আবেগপূর্ণ ও মানবিক ঢাকা বাংলা কণ্ঠ',
    subtitleEn: 'Highest-realism empathetic Dhaka Bangla voice',
    noteBn: 'ফ্রি কোটা নেই · প্রিমিয়াম Gemini API বিল (~৳২.০৮/মিনিট)',
    noteEn: 'No free tier · premium Gemini API billing (~$0.0173/min)',
    usdPerMinute: 0.0173,
    freeMonthlyMinutes: 0,
    freeMonthlyCharsLabelBn: '০ ফ্রি (PAYG)',
    freeMonthlyCharsLabelEn: '0 Free (PAYG)',
    defaultVoices: { female: 'Kore', male: 'Puck' },
    envVarsRequired: ['GEMINI_API_KEY'],
  },
  azure_neural_tts: {
    id: 'azure_neural_tts',
    provider: 'azure',
    titleBn: 'Azure Speech Neural TTS (bn-BD)',
    titleEn: 'Azure Speech Neural TTS (bn-BD)',
    shortLabelBn: 'Azure Speech TTS',
    shortLabelEn: 'Azure Speech TTS',
    badgeBn: '৫ লাখ ফ্রি/মাস',
    badgeEn: '500K Free/Mo',
    subtitleBn: 'বাংলাদেশি ন্যাচারাল বাংলা কণ্ঠ (Nabanita / Pradeep) · প্রথম ৫ লাখ অক্ষর ফ্রি',
    subtitleEn: 'Native Bangladeshi Neural voices (Nabanita / Pradeep) · first 500K chars/mo FREE',
    noteBn: 'মাসিক ৫ লাখ অক্ষর (~৪৫০ মিনিট) ফ্রি, এরপর ~$১৫/১M অক্ষর',
    noteEn: '500K chars/mo (~450 min) FREE, then ~$15/1M chars',
    usdPerMinute: 0.011,
    freeMonthlyMinutes: 450,
    freeMonthlyCharsLabelBn: '৫ লাখ অক্ষর (~৪৫০ মিনিট) ফ্রি',
    freeMonthlyCharsLabelEn: '500K chars (~450 min) free',
    defaultVoices: { female: 'bn-BD-NabanitaNeural', male: 'bn-BD-PradeepNeural' },
    envVarsRequired: ['AZURE_SPEECH_KEY', 'AZURE_SPEECH_REGION'],
  },
  gcloud_standard_tts: {
    id: 'gcloud_standard_tts',
    provider: 'gcloud',
    titleBn: 'Google Cloud Standard TTS (সবচেয়ে সস্তা)',
    titleEn: 'Google Cloud Standard TTS (Lowest Rate)',
    shortLabelBn: 'Google Standard TTS',
    shortLabelEn: 'Google Standard TTS',
    badgeBn: '৪০ লাখ ফ্রি/মাস',
    badgeEn: '4M Free/Mo',
    subtitleBn: 'সবচেয়ে সস্তা পেইড রেট ($৪/১M অক্ষর) · প্রথম ৪০ লাখ অক্ষর/মাস ফ্রি',
    subtitleEn: 'Lowest paid rate ($4/1M chars) · first 4M chars/mo FREE',
    noteBn: 'মাসিক ৪০ লাখ অক্ষর (~৩,৬০০ মিনিট) ফ্রি, এরপর ~৳০.৩৬/মিনিট',
    noteEn: '4M chars/mo (~3,600 min) FREE, then ~$0.003/min',
    usdPerMinute: 0.003,
    freeMonthlyMinutes: 3600,
    freeMonthlyCharsLabelBn: '৪০ লাখ অক্ষর (~৩,৬০০ মিনিট) ফ্রি',
    freeMonthlyCharsLabelEn: '4M chars (~3,600 min) free',
    defaultVoices: { female: 'bn-IN-Standard-A', male: 'bn-IN-Standard-B' },
    envVarsRequired: ['GOOGLE_CLOUD_TTS_API_KEY'],
  },
  gcloud_wavenet_tts: {
    id: 'gcloud_wavenet_tts',
    provider: 'gcloud',
    titleBn: 'Google Cloud WaveNet TTS (উন্নত মান)',
    titleEn: 'Google Cloud WaveNet TTS (Enhanced)',
    shortLabelBn: 'Google WaveNet TTS',
    shortLabelEn: 'Google WaveNet TTS',
    badgeBn: '১০ লাখ ফ্রি/মাস',
    badgeEn: '1M Free/Mo',
    subtitleBn: 'Standard-এর চেয়ে মসৃণ বাংলা ভয়েস · প্রথম ১০ লাখ অক্ষর/মাস ফ্রি',
    subtitleEn: 'Smoother WaveNet Bangla voice · first 1M chars/mo FREE',
    noteBn: 'মাসিক ১০ লাখ অক্ষর (~৯০০ মিনিট) ফ্রি, এরপর $১৬/১M অক্ষর',
    noteEn: '1M chars/mo (~900 min) FREE, then $16/1M chars',
    usdPerMinute: 0.011,
    freeMonthlyMinutes: 900,
    freeMonthlyCharsLabelBn: '১০ লাখ অক্ষর (~৯০০ মিনিট) ফ্রি',
    freeMonthlyCharsLabelEn: '1M chars (~900 min) free',
    defaultVoices: { female: 'bn-IN-Wavenet-A', male: 'bn-IN-Wavenet-B' },
    envVarsRequired: ['GOOGLE_CLOUD_TTS_API_KEY'],
  },
};

export const PLATFORM_TTS_SERVICE_LIST: PlatformTtsServiceSpec[] = [
  PLATFORM_TTS_SERVICE_CATALOG.flash_lite_tts,
  PLATFORM_TTS_SERVICE_CATALOG.flash_hd_tts,
  PLATFORM_TTS_SERVICE_CATALOG.azure_neural_tts,
  PLATFORM_TTS_SERVICE_CATALOG.gcloud_standard_tts,
  PLATFORM_TTS_SERVICE_CATALOG.gcloud_wavenet_tts,
];

export function normalizePlatformTtsServiceId(value?: string): PlatformTtsServiceId {
  if (value && value in PLATFORM_TTS_SERVICE_CATALOG) {
    return value as PlatformTtsServiceId;
  }
  return 'flash_lite_tts';
}

export function getPlatformTtsSpec(value?: string): PlatformTtsServiceSpec {
  return PLATFORM_TTS_SERVICE_CATALOG[normalizePlatformTtsServiceId(value)];
}

export function escapeSsmlXml(text: string): string {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function resolveAzureBanglaVoice(gender: VoiceGender, language = 'bn-BD'): {
  voiceName: string;
  xmlLang: string;
} {
  const isEn = language.toLowerCase().startsWith('en');
  if (isEn) {
    return {
      voiceName: gender === 'male' ? 'en-US-GuyNeural' : 'en-US-JennyNeural',
      xmlLang: 'en-US',
    };
  }
  return {
    voiceName: gender === 'male' ? 'bn-BD-PradeepNeural' : 'bn-BD-NabanitaNeural',
    xmlLang: 'bn-BD',
  };
}

export function buildAzureSsmlPayload(params: {
  text: string;
  gender: VoiceGender;
  language?: string;
}): { ssml: string; voiceName: string; xmlLang: string } {
  const { voiceName, xmlLang } = resolveAzureBanglaVoice(params.gender, params.language);
  const safeText = escapeSsmlXml(String(params.text || '').trim());
  const ssml = `<speak version='1.0' xml:lang='${xmlLang}'><voice xml:lang='${xmlLang}' name='${voiceName}'>${safeText}</voice></speak>`;
  return { ssml, voiceName, xmlLang };
}

export function resolveGoogleCloudBanglaVoice(
  tier: 'gcloud_standard_tts' | 'gcloud_wavenet_tts',
  gender: VoiceGender,
  language = 'bn-BD'
): { name: string; languageCode: string } {
  const isEn = language.toLowerCase().startsWith('en');
  if (isEn) {
    if (tier === 'gcloud_wavenet_tts') {
      return {
        languageCode: 'en-US',
        name: gender === 'male' ? 'en-US-Wavenet-D' : 'en-US-Wavenet-F',
      };
    }
    return {
      languageCode: 'en-US',
      name: gender === 'male' ? 'en-US-Standard-D' : 'en-US-Standard-F',
    };
  }
  if (tier === 'gcloud_wavenet_tts') {
    return {
      languageCode: 'bn-IN',
      name: gender === 'male' ? 'bn-IN-Wavenet-B' : 'bn-IN-Wavenet-A',
    };
  }
  return {
    languageCode: 'bn-IN',
    name: gender === 'male' ? 'bn-IN-Standard-B' : 'bn-IN-Standard-A',
  };
}

export function buildGoogleCloudTtsRequestBody(params: {
  text: string;
  tier: 'gcloud_standard_tts' | 'gcloud_wavenet_tts';
  gender: VoiceGender;
  language?: string;
}): {
  voiceName: string;
  languageCode: string;
  body: {
    input: { text: string };
    voice: { languageCode: string; name: string };
    audioConfig: { audioEncoding: 'LINEAR16'; sampleRateHertz: number; speakingRate: number };
  };
} {
  const voice = resolveGoogleCloudBanglaVoice(params.tier, params.gender, params.language);
  return {
    voiceName: voice.name,
    languageCode: voice.languageCode,
    body: {
      input: { text: String(params.text || '').trim() },
      voice: {
        languageCode: voice.languageCode,
        name: voice.name,
      },
      audioConfig: {
        audioEncoding: 'LINEAR16',
        sampleRateHertz: 16000,
        speakingRate: 0.96,
      },
    },
  };
}

export function formatTtsModelBadge(model?: string, voice?: string): string {
  const m = String(model || '').toLowerCase();
  const label = m.includes('azure')
    ? 'Azure Speech Neural (bn-BD)'
    : m.includes('gcloud-standard') || m.includes('standard-')
      ? 'Google Cloud Standard TTS'
      : m.includes('gcloud-wavenet') || m.includes('wavenet-')
        ? 'Google Cloud WaveNet TTS'
        : m === 'gemini-3.8-flash-tts'
          ? 'Gemini 3.8 HD Human'
          : 'Gemini 3.8 Lite';
  return voice ? `${label} • ${voice}` : label;
}
