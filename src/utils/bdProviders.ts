import { isValidBdPhoneBasic, normalizeBdPhone } from './fraudCheck';

export type BdSmsProviderId = 'bdbulksms' | 'bulksmsbd' | 'alphasms' | 'custom';
export type BdVoiceProviderId = 'bd_obd' | 'bdbulksms_voice_sms' | 'twilio' | 'whatsapp_ai_voice';

export const BD_SMS_PROVIDERS: Array<{ id: BdSmsProviderId; labelBn: string; labelEn: string; endpoint: string }> = [
  {
    id: 'bdbulksms',
    labelBn: 'BDBulkSMS (bdbulksms.net)',
    labelEn: 'BDBulkSMS (bdbulksms.net)',
    endpoint: 'https://api.bdbulksms.net/api.php?json',
  },
  {
    id: 'bulksmsbd',
    labelBn: 'BulkSMSBD (bulksmsbd.net)',
    labelEn: 'BulkSMSBD (bulksmsbd.net)',
    endpoint: 'https://bulksmsbd.net/api/smsapi',
  },
  {
    id: 'alphasms',
    labelBn: 'Alpha SMS (sms.net.bd)',
    labelEn: 'Alpha SMS (sms.net.bd)',
    endpoint: 'https://api.sms.net.bd/sendsms',
  },
  {
    id: 'custom',
    labelBn: 'কাস্টম BD SMS গেটওয়ে',
    labelEn: 'Custom BD SMS Gateway',
    endpoint: '',
  },
];

export const BD_VOICE_PROVIDERS: Array<{ id: BdVoiceProviderId; labelBn: string; labelEn: string }> = [
  {
    id: 'bd_obd',
    labelBn: 'লোকাল BD বাল্ক ভয়েস / OBD গেটওয়ে (MuthoFun / Alpha / VoiceSending)',
    labelEn: 'Local BD Bulk Voice / OBD Gateway (MuthoFun / Alpha / VoiceSending)',
  },
  {
    id: 'bdbulksms_voice_sms',
    labelBn: 'BDBulkSMS + AI ভয়েস হাইব্রিড (কল + ব্যাকআপ SMS)',
    labelEn: 'BDBulkSMS + AI Voice Hybrid (Call + Backup SMS)',
  },
  {
    id: 'twilio',
    labelBn: 'Twilio ভয়েস (আন্তর্জাতিক ব্যাকআপ)',
    labelEn: 'Twilio Voice (International Backup)',
  },
  {
    id: 'whatsapp_ai_voice',
    labelBn: 'WhatsApp Cloud API + AI ভয়েস অর্ডার কনফার্মেশন (WhatsApp Voice/DM)',
    labelEn: 'WhatsApp Cloud API + AI Voice Order Confirmation (WhatsApp Voice/DM)',
  },
];

export function toBdInternationalPhone(rawPhone: string): string {
  const local = normalizeBdPhone(rawPhone);
  if (!isValidBdPhoneBasic(local)) return '';
  return `88${local}`;
}

export function validateSafeOutboundUrl(rawUrl: string): { ok: boolean; reason?: string } {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return { ok: false, reason: 'Gateway URL is empty.' };
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, reason: 'Invalid gateway URL.' };
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { ok: false, reason: 'Only HTTPS/HTTP gateway URLs are permitted.' };
  }
  const host = parsed.hostname.toLowerCase();
  if (
    ['localhost', '127.0.0.1', '0.0.0.0', '::1', 'metadata.google.internal'].includes(host) ||
    host.endsWith('.local') ||
    host.startsWith('10.') ||
    host.startsWith('192.168.') ||
    host.startsWith('169.254.') ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host)
  ) {
    return { ok: false, reason: 'Private or loopback gateway URLs are blocked.' };
  }
  return { ok: true };
}

export function buildBdSmsRequestPayload(params: {
  provider: BdSmsProviderId;
  phones: string[];
  message: string;
  tokenOrKey: string;
  senderId?: string;
  customUrl?: string;
}): {
  ok: boolean;
  url?: string;
  contentType?: string;
  body?: string;
  sanitizedPhones: string[];
  error?: string;
} {
  const sanitizedPhones = Array.from(
    new Set(params.phones.map((p) => toBdInternationalPhone(p)).filter(Boolean))
  );
  if (sanitizedPhones.length === 0) {
    return { ok: false, sanitizedPhones: [], error: 'At least one valid BD mobile number is required.' };
  }
  const msg = (params.message || '').trim();
  if (!msg) {
    return { ok: false, sanitizedPhones, error: 'SMS message body is required.' };
  }
  const joinedNumbers = sanitizedPhones.join(',');

  if (params.provider === 'bdbulksms') {
    const form = new URLSearchParams({
      token: params.tokenOrKey,
      to: joinedNumbers,
      message: msg,
    });
    return {
      ok: true,
      url: 'https://api.bdbulksms.net/api.php?json',
      contentType: 'application/x-www-form-urlencoded',
      body: form.toString(),
      sanitizedPhones,
    };
  }

  if (params.provider === 'bulksmsbd') {
    const form = new URLSearchParams({
      api_key: params.tokenOrKey,
      senderid: params.senderId || 'RUcommerce',
      number: joinedNumbers,
      message: msg,
    });
    return {
      ok: true,
      url: 'https://bulksmsbd.net/api/smsapi',
      contentType: 'application/x-www-form-urlencoded',
      body: form.toString(),
      sanitizedPhones,
    };
  }

  if (params.provider === 'alphasms') {
    const form = new URLSearchParams({
      api_key: params.tokenOrKey,
      to: joinedNumbers,
      msg,
      ...(params.senderId ? { sender_id: params.senderId } : {}),
    });
    return {
      ok: true,
      url: 'https://api.sms.net.bd/sendsms',
      contentType: 'application/x-www-form-urlencoded',
      body: form.toString(),
      sanitizedPhones,
    };
  }

  const urlCheck = validateSafeOutboundUrl(params.customUrl || '');
  if (!urlCheck.ok) {
    return { ok: false, sanitizedPhones, error: urlCheck.reason };
  }
  return {
    ok: true,
    url: (params.customUrl || '').trim(),
    contentType: 'application/json',
    body: JSON.stringify({
      to: joinedNumbers,
      recipients: sanitizedPhones,
      senderId: params.senderId || 'RUcommerce',
      message: msg,
    }),
    sanitizedPhones,
  };
}

export function buildBdVoiceRequestPayload(params: {
  provider: BdVoiceProviderId;
  phones: string[];
  scriptBn: string;
  callerId?: string;
  gatewayUrl?: string;
  orderNumbers?: string[];
  callbackUrl?: string;
  audioBase64?: string;
}): {
  ok: boolean;
  url?: string;
  body?: string;
  sanitizedPhones: string[];
  error?: string;
} {
  const sanitizedPhones = Array.from(
    new Set(params.phones.map((p) => toBdInternationalPhone(p)).filter(Boolean))
  );
  if (sanitizedPhones.length === 0) {
    return { ok: false, sanitizedPhones: [], error: 'Valid BD recipient number required for Bulk Voice OBD.' };
  }

  const urlCheck = validateSafeOutboundUrl(params.gatewayUrl || '');
  if (!urlCheck.ok) {
    return { ok: false, sanitizedPhones, error: urlCheck.reason };
  }

  return {
    ok: true,
    url: (params.gatewayUrl || '').trim(),
    sanitizedPhones,
    body: JSON.stringify({
      provider: params.provider,
      to: sanitizedPhones.join(','),
      recipients: sanitizedPhones,
      caller_id: params.callerId || 'RUcommerce',
      language: 'bn-BD',
      tts_text: params.scriptBn,
      audio_format: params.audioBase64 ? 'audio/wav' : 'tts',
      audio_base64: params.audioBase64 || undefined,
      dtmf_options: { '1': 'confirm', '2': 'cancel' },
      order_refs: params.orderNumbers || [],
      callback_url: params.callbackUrl || '',
    }),
  };
}
