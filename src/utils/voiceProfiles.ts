export type VoiceGender = 'female' | 'male';

export type VoiceEngine = 'gemini_flash_tts' | 'gemini_lite_tts';

export type GeminiPrebuiltVoiceName = 'Kore' | 'Zephyr' | 'Puck' | 'Charon' | 'Fenrir';

export interface VoicePersonaPreset {
  id: GeminiPrebuiltVoiceName;
  gender: VoiceGender;
  displayNameBn: string;
  displayNameEn: string;
  taglineBn: string;
  taglineEn: string;
  pitchLabelBn: string;
  pitchLabelEn: string;
  defaultStyleId: string;
  sampleSentenceBn: string;
  sampleSentenceEn: string;
}

export interface VoiceStylePreset {
  id: string;
  labelBn: string;
  labelEn: string;
  styleInstruction: string;
}

export interface CustomVoiceProfile {
  id: string;
  ownerId: string;
  label: string;
  gender: VoiceGender;
  matchedVoiceName: GeminiPrebuiltVoiceName;
  matchedStylePrompt: string;
  toneSummaryBn: string;
  toneSummaryEn: string;
  detectedPitch: 'low' | 'medium' | 'high';
  detectedPace: 'slow' | 'moderate' | 'fast';
  detectedWarmth: 'soft' | 'balanced' | 'bright';
  sampleTranscript: string;
  originalMimeType: string;
  originalSizeBytes: number;
  hasOriginalAudio: boolean;
  useForGreeting: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface EffectiveVoiceConfig {
  engine: VoiceEngine;
  model: 'gemini-3.8-flash-tts' | 'gemini-3.8-flash-lite-tts';
  voiceName: GeminiPrebuiltVoiceName;
  gender: VoiceGender;
  language: string;
  styleInstruction: string;
  stylePresetId: string;
  customVoiceId?: string;
  useCustomRecordingGreeting: boolean;
}

export const VOICE_PERSONAS: VoicePersonaPreset[] = [
  {
    id: 'Kore',
    gender: 'female',
    displayNameBn: 'নুসরাত',
    displayNameEn: 'Nusrat',
    taglineBn: 'উষ্ণ, মার্জিত ও আন্তরিক কাস্টমার কেয়ার নারী কণ্ঠ',
    taglineEn: 'Warm, polite & empathetic Dhaka customer care voice',
    pitchLabelBn: 'মাঝারি নরম',
    pitchLabelEn: 'Medium warm',
    defaultStyleId: 'warm_care',
    sampleSentenceBn:
      'আসসালামু আলাইকুম ভাইয়া, আমি আপনার অর্ডারটি কনফার্ম করার জন্য কল করেছি। ডেলিভারি নিয়ে আপনার কোনো প্রশ্ন থাকলে নিশ্চিন্তে আমাকে জিজ্ঞাসা করুন।',
    sampleSentenceEn:
      'Hello! I am calling from customer care to confirm your order. Please feel free to ask if you have any questions about delivery.',
  },
  {
    id: 'Zephyr',
    gender: 'female',
    displayNameBn: 'তানিয়া',
    displayNameEn: 'Tania',
    taglineBn: 'প্রাণবন্ত, মিষ্টি ও বন্ধুত্বপূর্ণ তরুণী নারী কণ্ঠ',
    taglineEn: 'Bright, cheerful & friendly conversational female voice',
    pitchLabelBn: 'উজ্জ্বল ও প্রাণবন্ত',
    pitchLabelEn: 'Bright airy',
    defaultStyleId: 'friendly_dhaka',
    sampleSentenceBn:
      'হ্যালো আপু! কেমন আছেন? আপনার পছন্দের প্রোডাক্টটি রেডি আছে। ঠিকানাটি একটু মিলিয়ে নেব, তারপরই আমরা পাঠিয়ে দেবো!',
    sampleSentenceEn:
      'Hi there! Your favorite item is packed and ready to go. Let me quickly double-check your delivery address before we dispatch it!',
  },
  {
    id: 'Puck',
    gender: 'male',
    displayNameBn: 'রাফি',
    displayNameEn: 'Rafi',
    taglineBn: 'বন্ধুত্বপূর্ণ, স্বাভাবিক ও প্রাণবন্ত তরুণ পুরুষ কণ্ঠ',
    taglineEn: 'Friendly, natural & approachable young male voice',
    pitchLabelBn: 'মাঝারি প্রাণবন্ত',
    pitchLabelEn: 'Medium lively',
    defaultStyleId: 'friendly_dhaka',
    sampleSentenceBn:
      'আসসালামু আলাইকুম ভাইয়া, আপনার শপ থেকে বলছি। আপনার অর্ডারটা রেডি হয়ে গেছে, একটু কনফার্ম করে দিলে আজই কুরিয়ারে দিয়ে দেবো।',
    sampleSentenceEn:
      'Assalamu Alaikum! Calling from the shop team. Your order is ready—once you confirm, we will hand it to the courier today.',
  },
  {
    id: 'Charon',
    gender: 'male',
    displayNameBn: 'তাহমিদ',
    displayNameEn: 'Tahmid',
    taglineBn: 'গভীর, শান্ত ও নির্ভরযোগ্য পেশাদার পুরুষ কণ্ঠ',
    taglineEn: 'Calm, deep & trustworthy senior support male voice',
    pitchLabelBn: 'গভীর ও শান্ত',
    pitchLabelEn: 'Deep calm',
    defaultStyleId: 'calm_professional',
    sampleSentenceBn:
      'শুভ দিন। আপনার অর্ডার নম্বরটি যাচাই করার জন্য ফোন করেছি। সব তথ্য ঠিক থাকলে অনুগ্রহ করে নিশ্চিত করুন, আমরা যত্নসহকারে পাঠিয়ে দেবো।',
    sampleSentenceEn:
      'Good day. I am calling to verify your order details. If everything looks accurate, kindly confirm and we will arrange delivery.',
  },
  {
    id: 'Fenrir',
    gender: 'male',
    displayNameBn: 'ফাহিম',
    displayNameEn: 'Fahim',
    taglineBn: 'স্পষ্ট, আত্মবিশ্বাসী ও এনার্জেটিক পুরুষ কণ্ঠ',
    taglineEn: 'Clear, confident & articulate male executive voice',
    pitchLabelBn: 'স্পষ্ট ও ভারী',
    pitchLabelEn: 'Clear resonant',
    defaultStyleId: 'energetic_sales',
    sampleSentenceBn:
      'হ্যালো! আপনার অর্ডার কনফার্মেশন কল করছি। ক্যাশ অন ডেলিভারিতে পার্সেল খুলে দেখে নেওয়ার সুবিধা আছে। আজই ডিসপ্যাচ করবো কি?',
    sampleSentenceEn:
      'Hello! Calling to confirm your order. You can inspect the parcel upon cash-on-delivery. Shall we dispatch it right away?',
  },
];

export const VOICE_STYLE_PRESETS: VoiceStylePreset[] = [
  {
    id: 'warm_care',
    labelBn: 'উষ্ণ ও আন্তরিক কাস্টমার কেয়ার (Recommended)',
    labelEn: 'Warm & Empathetic Customer Care (Recommended)',
    styleInstruction:
      'Speak like a real, warm, empathetic Bangladeshi customer care executive talking casually on a phone call in Dhaka. Use natural human breath pauses, gentle rising intonation on questions, authentic colloquial Bengali pronunciation, subtle warmth and smile in your voice, and moderate relaxed pacing. Never sound robotic, stiff, flat, or like an automated IVR recording.',
  },
  {
    id: 'friendly_dhaka',
    labelBn: 'বন্ধুত্বপূর্ণ ঘরোয়া আলাপচারিতা (Dhaka Conversational)',
    labelEn: 'Friendly Dhaka Conversational',
    styleInstruction:
      'Speak like a friendly, approachable Bangladeshi shop representative having a real one-to-one conversation with a regular customer in Dhaka. Relaxed everyday spoken Bengali rhythm, lively natural inflection, genuine friendliness, clear diction on prices and order details, zero robotic cadence.',
  },
  {
    id: 'calm_professional',
    labelBn: 'শান্ত, মার্জিত ও নির্ভরযোগ্য (Calm Professional)',
    labelEn: 'Calm & Trustworthy Professional',
    styleInstruction:
      'Speak with a calm, reassuring, respectful, and polished human phone voice. Clear steady articulation for order numbers and addresses, gentle pauses after key phrases, sincere politeness, and natural unhurried breathing without sounding scripted or monotone.',
  },
  {
    id: 'energetic_sales',
    labelBn: 'প্রাণবন্ত ও উৎসাহী ভয়েস (Energetic Sales)',
    labelEn: 'Energetic & Upbeat Sales',
    styleInstruction:
      'Speak with upbeat, genuine enthusiasm and confident warmth like a top Bangladeshi e-commerce specialist. Natural smile in the voice, crisp pacing, smooth conversational flow, friendly emphasis on helpful delivery benefits.',
  },
];

export const DEFAULT_FEMALE_VOICE: GeminiPrebuiltVoiceName = 'Kore';
export const DEFAULT_MALE_VOICE: GeminiPrebuiltVoiceName = 'Puck';
export const DEFAULT_STYLE_ID = 'warm_care';

const VALID_VOICE_NAMES = new Set<string>(VOICE_PERSONAS.map((v) => v.id));

export function getVoicesByGender(gender: VoiceGender): VoicePersonaPreset[] {
  return VOICE_PERSONAS.filter((v) => v.gender === gender);
}

export function getVoicePersona(name?: string): VoicePersonaPreset {
  if (name && VALID_VOICE_NAMES.has(name)) {
    return VOICE_PERSONAS.find((v) => v.id === name) || VOICE_PERSONAS[0];
  }
  return VOICE_PERSONAS[0];
}

export function getStylePreset(id?: string): VoiceStylePreset {
  if (id) {
    const found = VOICE_STYLE_PRESETS.find((s) => s.id === id);
    if (found) return found;
  }
  return VOICE_STYLE_PRESETS[0];
}

export function pickClosestVoiceForAnalysis(analysis: {
  gender?: string;
  pitch?: string;
  warmth?: string;
}): { gender: VoiceGender; voiceName: GeminiPrebuiltVoiceName } {
  const gRaw = (analysis.gender || '').toLowerCase();
  const gender: VoiceGender =
    gRaw === 'male' || gRaw === 'man' || gRaw === 'পুরুষ' ? 'male' : 'female';
  const pitch = (analysis.pitch || '').toLowerCase();
  const warmth = (analysis.warmth || '').toLowerCase();

  if (gender === 'female') {
    if (pitch === 'high' || warmth === 'bright') {
      return { gender: 'female', voiceName: 'Zephyr' };
    }
    return { gender: 'female', voiceName: 'Kore' };
  }

  if (pitch === 'low') {
    return { gender: 'male', voiceName: 'Charon' };
  }
  if (warmth === 'bright' || pitch === 'high') {
    return { gender: 'male', voiceName: 'Puck' };
  }
  return { gender: 'male', voiceName: 'Fenrir' };
}

export function resolveEffectiveVoiceConfig(input?: {
  voiceGender?: string;
  voiceName?: string;
  voiceEngine?: string;
  voiceStylePreset?: string;
  voiceStylePrompt?: string;
  customVoiceId?: string;
  useCustomRecordingGreeting?: boolean;
  language?: string;
}): EffectiveVoiceConfig {
  const engine: VoiceEngine =
    input?.voiceEngine === 'gemini_lite_tts' ? 'gemini_lite_tts' : 'gemini_flash_tts';
  const model =
    engine === 'gemini_lite_tts' ? 'gemini-3.8-flash-lite-tts' : 'gemini-3.8-flash-tts';

  let gender: VoiceGender =
    input?.voiceGender === 'male' ? 'male' : 'female';

  let voiceName: GeminiPrebuiltVoiceName =
    gender === 'male' ? DEFAULT_MALE_VOICE : DEFAULT_FEMALE_VOICE;

  if (input?.voiceName && VALID_VOICE_NAMES.has(input.voiceName)) {
    const matched = getVoicePersona(input.voiceName);
    voiceName = matched.id;
    // Keep gender consistent with selected voice persona when explicitly chosen
    gender = matched.gender;
  }

  const preset = getStylePreset(input?.voiceStylePreset);
  const customStyle = (input?.voiceStylePrompt || '').trim();
  const styleInstruction =
    customStyle.length >= 12 ? customStyle.slice(0, 900) : preset.styleInstruction;

  const language =
    input?.language && /^[a-z]{2}(-[A-Z]{2})?$/.test(input.language)
      ? input.language
      : 'bn-BD';

  return {
    engine,
    model,
    voiceName,
    gender,
    language,
    styleInstruction,
    stylePresetId: preset.id,
    customVoiceId: input?.customVoiceId ? String(input.customVoiceId).trim().slice(0, 80) : undefined,
    useCustomRecordingGreeting: Boolean(input?.useCustomRecordingGreeting),
  };
}

/**
 * Lightly refines automated Bengali call scripts so TTS delivers them with
 * natural human breathing pauses instead of flat unbroken sentences.
 */
export function humanizeBanglaCallScript(text: string): string {
  const cleaned = String(text || '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return '';

  return cleaned
    .replace(/অর্ডারটি সরাসরি কনফার্ম করতে ১ চাপুন অথবা বলুন/g, 'অর্ডারটি কনফার্ম করতে চাইলে বলতে পারেন')
    .replace(/\s*([।!?])\s*/g, '$1 ')
    .replace(/,(\S)/g, ', $1')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function isAllowedAudioMimeType(mime?: string): boolean {
  if (!mime) return false;
  const base = mime.split(';')[0].trim().toLowerCase();
  return [
    'audio/webm',
    'audio/wav',
    'audio/x-wav',
    'audio/wave',
    'audio/mp3',
    'audio/mpeg',
    'audio/mp4',
    'audio/m4a',
    'audio/x-m4a',
    'audio/ogg',
    'audio/aac',
  ].includes(base);
}

export function normalizeAudioMimeType(mime?: string): string {
  if (!mime) return 'audio/webm';
  const base = mime.split(';')[0].trim().toLowerCase();
  if (base === 'audio/mp3') return 'audio/mpeg';
  if (base === 'audio/x-m4a' || base === 'audio/m4a') return 'audio/mp4';
  if (base === 'audio/x-wav' || base === 'audio/wave') return 'audio/wav';
  return isAllowedAudioMimeType(base) ? base : 'audio/webm';
}
