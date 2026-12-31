import { isValidBdPhoneBasic, normalizeBdPhone } from './fraudCheck';

export type VoiceWebhookProvider = 'muthofun' | 'bdbulksms' | 'alphavoice' | 'twilio' | 'bd_obd';

export type VoiceWebhookEventType =
  | 'CALL_INITIATED'
  | 'CALL_ANSWERED'
  | 'DTMF_CONFIRM'
  | 'DTMF_CANCEL'
  | 'INQUIRY_ANSWERED'
  | 'NO_ANSWER'
  | 'CALL_FAILED'
  | 'SMS_DELIVERED'
  | 'SMS_FAILED';

export interface VoiceWebhookLogEntry {
  id: string;
  provider: VoiceWebhookProvider;
  providerLabel: string;
  eventType: VoiceWebhookEventType;
  orderNumber: string;
  phone: string;
  deliveryStatus: 'delivered' | 'answered' | 'no_answer' | 'failed' | 'in_progress';
  customerResponse?: string;
  durationSec?: number;
  dtmfDigit?: string;
  dlrStatus?: string;
  rawPayloadSummary?: string;
  receivedAt: string;
}

export interface WebhookDeliveryMetrics {
  totalEvents: number;
  totalVoiceCalls: number;
  totalSms: number;
  voiceDeliveryRate: number;
  smsDeliveryRate: number;
  avgCallDurationSec: number;
  confirmedRate: number;
  cancelledRate: number;
  noAnswerRate: number;
}

export function parseMuthoFunVoiceWebhook(payload: Record<string, unknown>): VoiceWebhookLogEntry {
  const rawId = String(payload.call_id || payload.request_id || payload.id || `mutho_${Date.now()}`);
  const orderNumber = String(
    payload.orderNumber || payload.order_ref || payload.order_number || 'AP-ORD'
  ).slice(0, 40);
  const rawPhone = String(payload.to || payload.msisdn || payload.phone || payload.caller_id || '');
  const phone = normalizeBdPhone(rawPhone) || rawPhone;
  const statusStr = String(payload.status || payload.call_status || payload.callStatus || '').toLowerCase();
  const digits = String(payload.dtmf || payload.digits || payload.Digits || '').trim();
  const duration = Math.max(0, parseInt(String(payload.duration || payload.billsec || 0), 10) || 0);

  let eventType: VoiceWebhookEventType = 'CALL_INITIATED';
  let deliveryStatus: VoiceWebhookLogEntry['deliveryStatus'] = 'in_progress';
  let customerResponse = 'কল সংযুক্ত হচ্ছে';

  if (digits === '1' || digits === '১') {
    eventType = 'DTMF_CONFIRM';
    deliveryStatus = 'answered';
    customerResponse = '১ চেপে অর্ডার কনফার্ম করেছেন';
  } else if (digits === '2' || digits === '২') {
    eventType = 'DTMF_CANCEL';
    deliveryStatus = 'answered';
    customerResponse = '২ চেপে অর্ডার বাতিল করেছেন';
  } else if (
    statusStr.includes('busy') ||
    statusStr.includes('no_answer') ||
    statusStr.includes('unanswered') ||
    statusStr.includes('missed')
  ) {
    eventType = 'NO_ANSWER';
    deliveryStatus = 'no_answer';
    customerResponse = 'কল রিসিভ করেননি / লাইন ব্যস্ত';
  } else if (statusStr.includes('fail') || statusStr.includes('reject') || statusStr.includes('error')) {
    eventType = 'CALL_FAILED';
    deliveryStatus = 'failed';
    customerResponse = 'কল ফেইল্ড / নেটওয়ার্ক সংযোগ ব্যর্থ';
  } else if (statusStr.includes('answer') || statusStr.includes('success') || statusStr.includes('completed')) {
    eventType = 'CALL_ANSWERED';
    deliveryStatus = 'answered';
    customerResponse = `গ্রাহক কল রিসিভ করেছেন (${duration} সেকেন্ড কথা বলেছেন)`;
  }

  return {
    id: rawId,
    provider: 'muthofun',
    providerLabel: 'MuthoFun Voice OBD Gateway',
    eventType,
    orderNumber,
    phone,
    deliveryStatus,
    customerResponse,
    durationSec: duration,
    dtmfDigit: digits || undefined,
    rawPayloadSummary: JSON.stringify(payload).slice(0, 200),
    receivedAt: new Date().toISOString(),
  };
}

export function parseBdBulkSmsDlrWebhook(payload: Record<string, unknown>): VoiceWebhookLogEntry {
  const rawId = String(payload.msg_id || payload.message_id || payload.id || `dlr_${Date.now()}`);
  const orderNumber = String(payload.orderNumber || payload.order_ref || payload.custom || 'AP-ORD').slice(0, 40);
  const rawPhone = String(payload.to || payload.number || payload.msisdn || '');
  const phone = normalizeBdPhone(rawPhone) || rawPhone;
  const statusStr = String(payload.status || payload.dlr_status || '').toUpperCase();

  const isDelivered = statusStr === 'DELIVRD' || statusStr === 'DELIVERED' || statusStr === 'SUCCESS';
  const isFailed = statusStr === 'UNDELIV' || statusStr === 'FAILED' || statusStr === 'EXPIRED' || statusStr === 'REJECTED';

  return {
    id: rawId,
    provider: 'bdbulksms',
    providerLabel: 'BDBulkSMS DLR Gateway',
    eventType: isDelivered ? 'SMS_DELIVERED' : 'SMS_FAILED',
    orderNumber,
    phone,
    deliveryStatus: isDelivered ? 'delivered' : isFailed ? 'failed' : 'in_progress',
    customerResponse: isDelivered ? 'হ্যান্ডসেটে সফলভাবে পৌঁছেছে (Delivered)' : `ব্যর্থ (${statusStr})`,
    dlrStatus: statusStr,
    rawPayloadSummary: JSON.stringify(payload).slice(0, 200),
    receivedAt: new Date().toISOString(),
  };
}

export function buildAutomatedCallTriggerWebhookEntry(params: {
  callId?: string;
  voiceProvider?: string;
  orderNumber: string;
  phone: string;
  mode?: 'live' | 'test';
  scriptPreview?: string;
  receivedAt?: string;
}): VoiceWebhookLogEntry {
  const cleanProvider: VoiceWebhookProvider =
    params.voiceProvider === 'twilio'
      ? 'twilio'
      : params.voiceProvider === 'bd_obd'
        ? 'muthofun'
        : params.voiceProvider === 'bdbulksms_voice_sms'
          ? 'muthofun'
          : 'muthofun';

  const modeTag = params.mode === 'live' ? 'Live' : 'Sandbox';
  const providerLabel =
    params.voiceProvider === 'twilio'
      ? `Twilio Programmable Voice (${modeTag})`
      : params.voiceProvider === 'bdbulksms_voice_sms'
        ? `MuthoFun OBD + BDBulkSMS Hybrid (${modeTag})`
        : `MuthoFun Voice OBD (${modeTag})`;

  const phone = normalizeBdPhone(params.phone || '') || params.phone || '';
  const orderNumber = (params.orderNumber || 'AP-ORD').trim().slice(0, 40);
  const receivedAt = params.receivedAt || new Date().toISOString();

  return {
    id: params.callId || `trig_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    provider: cleanProvider,
    providerLabel,
    eventType: 'CALL_INITIATED',
    orderNumber,
    phone,
    deliveryStatus: 'in_progress',
    customerResponse: `অটোমেটেড ভয়েস কল ট্রিগার করা হয়েছে (${modeTag})`,
    durationSec: 0,
    rawPayloadSummary: JSON.stringify({
      trigger: 'automated_outbound_call',
      voiceProvider: params.voiceProvider || 'bd_obd',
      mode: params.mode || 'test',
      orderNumber,
      to: phone,
      scriptPreview: (params.scriptPreview || '').slice(0, 100),
    }),
    receivedAt,
  };
}

export function buildCallOutcomeWebhookEntry(params: {
  orderNumber: string;
  phone?: string;
  voiceProvider?: string;
  decision: 'confirmed' | 'cancelled' | 'inquiring' | 'no_answer';
  customerInput?: string;
  durationSec?: number;
  receivedAt?: string;
}): VoiceWebhookLogEntry {
  const cleanProvider: VoiceWebhookProvider =
    params.voiceProvider === 'twilio' ? 'twilio' : 'muthofun';
  const providerLabel =
    cleanProvider === 'twilio' ? 'Twilio Voice Webhook' : 'MuthoFun Voice OBD Gateway';
  const phone = normalizeBdPhone(params.phone || '') || params.phone || '01700000000';
  const orderNumber = (params.orderNumber || 'AP-ORD').trim().slice(0, 40);
  const duration = Math.max(0, Math.round(Number(params.durationSec) || 0));

  let eventType: VoiceWebhookEventType = 'CALL_ANSWERED';
  let deliveryStatus: VoiceWebhookLogEntry['deliveryStatus'] = 'answered';
  let customerResponse = 'গ্রাহক কল রিসিভ করে কথা বলেছেন';
  let dtmfDigit: string | undefined;

  if (params.decision === 'confirmed') {
    eventType = 'DTMF_CONFIRM';
    deliveryStatus = 'answered';
    dtmfDigit = '1';
    customerResponse = '১ চেপে / কথা বলে অর্ডার কনফার্ম করেছেন';
  } else if (params.decision === 'cancelled') {
    eventType = 'DTMF_CANCEL';
    deliveryStatus = 'answered';
    dtmfDigit = '2';
    customerResponse = '২ চেপে / কথা বলে অর্ডার বাতিল করেছেন';
  } else if (params.decision === 'inquiring') {
    eventType = 'INQUIRY_ANSWERED';
    deliveryStatus = 'answered';
    customerResponse = `গ্রাহক প্রশ্ন করেছেন: "${(params.customerInput || '').trim().slice(0, 60)}"`;
  } else {
    eventType = 'NO_ANSWER';
    deliveryStatus = 'no_answer';
    customerResponse = 'কল রিসিভ করেননি / লাইন ব্যস্ত';
  }

  return {
    id: `muth_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    provider: cleanProvider,
    providerLabel,
    eventType,
    orderNumber,
    phone,
    deliveryStatus,
    customerResponse,
    durationSec: params.decision === 'no_answer' ? 0 : duration || 24,
    dtmfDigit,
    rawPayloadSummary: JSON.stringify({
      orderNumber,
      phone,
      decision: params.decision,
      dtmf: dtmfDigit || null,
      durationSec: params.decision === 'no_answer' ? 0 : duration || 24,
    }),
    receivedAt: params.receivedAt || new Date().toISOString(),
  };
}

export function buildSmsDispatchWebhookEntry(params: {
  provider?: string;
  orderNumber?: string;
  phone: string;
  ok: boolean;
  mode?: 'live' | 'test';
  message?: string;
  receivedAt?: string;
}): VoiceWebhookLogEntry {
  const phone = normalizeBdPhone(params.phone || '') || params.phone || '';
  const orderNumber = (params.orderNumber || 'AP-SMS').trim().slice(0, 40);
  const modeTag = params.mode === 'live' ? 'Live' : 'Sandbox';
  const dlrStatus = params.ok ? 'DELIVRD' : 'UNDELIV';

  return {
    id: `dlr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    provider: 'bdbulksms',
    providerLabel:
      params.provider && params.provider !== 'bdbulksms'
        ? `${params.provider.toUpperCase()} DLR (${modeTag})`
        : `BDBulkSMS DLR (${modeTag})`,
    eventType: params.ok ? 'SMS_DELIVERED' : 'SMS_FAILED',
    orderNumber,
    phone,
    deliveryStatus: params.ok ? 'delivered' : 'failed',
    customerResponse: params.ok
      ? `হ্যান্ডসেটে সফলভাবে পৌঁছেছে (DLR: DELIVRD · ${modeTag})`
      : 'SMS ডেলিভারি ব্যর্থ (UNDELIV)',
    dlrStatus,
    rawPayloadSummary: JSON.stringify({
      gateway: params.provider || 'bdbulksms',
      mode: params.mode || 'test',
      orderNumber,
      to: phone,
      dlr_status: dlrStatus,
      preview: (params.message || '').slice(0, 80),
    }),
    receivedAt: params.receivedAt || new Date().toISOString(),
  };
}

export function calculateWebhookDeliveryMetrics(logs: VoiceWebhookLogEntry[]): WebhookDeliveryMetrics {
  const totalEvents = logs.length;
  const voiceLogs = logs.filter((l) => l.provider !== 'bdbulksms' && !l.eventType.startsWith('SMS_'));
  const smsLogs = logs.filter((l) => l.provider === 'bdbulksms' || l.eventType.startsWith('SMS_'));

  // Exclude intermediate CALL_INITIATED dispatch logs from completion ratios once completed/attempted events exist
  const settledVoiceLogs = voiceLogs.filter((l) => l.deliveryStatus !== 'in_progress');
  const voiceDenominatorLogs = settledVoiceLogs.length > 0 ? settledVoiceLogs : voiceLogs;

  const totalVoiceCalls = voiceDenominatorLogs.length;
  const totalSms = smsLogs.length;

  const answeredVoice = voiceDenominatorLogs.filter((l) => l.deliveryStatus === 'answered').length;
  const voiceDeliveryRate = totalVoiceCalls > 0 ? Math.round((answeredVoice / totalVoiceCalls) * 1000) / 10 : 0;

  const deliveredSms = smsLogs.filter((l) => l.deliveryStatus === 'delivered').length;
  const smsDeliveryRate = totalSms > 0 ? Math.round((deliveredSms / totalSms) * 1000) / 10 : 0;

  const totalDuration = voiceDenominatorLogs.reduce((acc, curr) => acc + (curr.durationSec || 0), 0);
  const avgCallDurationSec = answeredVoice > 0 ? Math.round(totalDuration / answeredVoice) : 0;

  const confirmedCalls = voiceDenominatorLogs.filter(
    (l) => l.eventType === 'DTMF_CONFIRM' || (l.customerResponse && l.customerResponse.includes('কনফার্ম'))
  ).length;
  const cancelledCalls = voiceDenominatorLogs.filter(
    (l) => l.eventType === 'DTMF_CANCEL' || (l.customerResponse && l.customerResponse.includes('বাতিল'))
  ).length;
  const noAnswerCalls = voiceDenominatorLogs.filter(
    (l) => l.deliveryStatus === 'no_answer' || l.eventType === 'NO_ANSWER'
  ).length;

  const confirmedRate = totalVoiceCalls > 0 ? Math.round((confirmedCalls / totalVoiceCalls) * 1000) / 10 : 0;
  const cancelledRate = totalVoiceCalls > 0 ? Math.round((cancelledCalls / totalVoiceCalls) * 1000) / 10 : 0;
  const noAnswerRate = totalVoiceCalls > 0 ? Math.round((noAnswerCalls / totalVoiceCalls) * 1000) / 10 : 0;

  return {
    totalEvents,
    totalVoiceCalls,
    totalSms,
    voiceDeliveryRate,
    smsDeliveryRate,
    avgCallDurationSec,
    confirmedRate,
    cancelledRate,
    noAnswerRate,
  };
}

export function filterWebhookLogs(
  logs: VoiceWebhookLogEntry[],
  filters: { provider?: string; eventType?: string; search?: string }
): VoiceWebhookLogEntry[] {
  const q = (filters.search || '').trim().toLowerCase();
  const prov = filters.provider || 'all';
  const evt = filters.eventType || 'all';

  return logs.filter((item) => {
    if (prov !== 'all' && item.provider !== prov) return false;
    if (evt !== 'all' && item.eventType !== evt) return false;
    if (q) {
      const matchOrder = item.orderNumber.toLowerCase().includes(q);
      const matchPhone = item.phone.includes(q);
      const matchResp = (item.customerResponse || '').toLowerCase().includes(q);
      if (!matchOrder && !matchPhone && !matchResp) return false;
    }
    return true;
  });
}
