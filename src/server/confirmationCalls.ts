import { randomUUID, createHmac, timingSafeEqual } from 'node:crypto';
import type { CallResult } from '../utils/socialOrder';
import { evaluateCallOutcome } from '../utils/voiceCalling';

type PendingCall = {
  uid: string;
  shopKey: string;
  orderId: string;
  orderNumber: string;
  provider: 'twilio' | 'bd';
  token: string;
  started: number;
  callSid?: string;
  result?: CallResult;
  synced?: boolean;
};

// Only unequivocal answers can change an order. In particular "not confirmed",
// a call connection, or a question containing "confirm" are not customer consent.
export function explicitAnswer(input: string) {
  const text = input.trim().toLowerCase().replace(/[।.!]+$/, '').replace(/[,，]/g, '').replace(/\s+/g, ' ');
  if (/^(1|১|yes|yes confirm|yes please|confirm|confirm my order|হ্যাঁ|হ্যাঁ কনফার্ম|হ্যাঁ পাঠিয়ে দিন|জি কনফার্ম|কনফার্ম|কনফার্ম করুন)$/.test(text)) return '1';
  if (/^(2|২|no|cancel|cancel my order|না|বাতিল|বাতিল করুন|না বাতিল করুন)$/.test(text)) return '2';
  return '';
}

export class ConfirmationCalls {
  private readonly calls = new Map<string, PendingCall>();

  snapshot() { return [...this.calls.values()]; }
  restore(rows: PendingCall[]) { for (const row of rows) this.calls.set(row.token, row); }

  start(input: Pick<PendingCall, 'shopKey' | 'uid' | 'orderId' | 'orderNumber' | 'provider'>) {
    const now = Date.now();
    for (const [key, call] of this.calls) {
      if (now - call.started > 48 * 3600_000) this.calls.delete(key);
      else if (call.shopKey === input.shopKey && call.orderId === input.orderId) return;
    }
    const call: PendingCall = { ...input, started: now, token: randomUUID() };
    this.calls.set(call.token, call);
    return call;
  }

  finish(token: string, provider: PendingCall['provider'], input: string, ref?: string, sid?: string) {
    const call = this.calls.get(token);
    if (!call || call.provider !== provider || (ref && call.orderNumber !== ref) ||
        (provider === 'twilio' && (!call.callSid || call.callSid !== sid))) return;
    if (!call.result) {
      const answer = Date.now() - call.started > 15 * 60_000 ? '' : explicitAnswer(input);
      const outcome = evaluateCallOutcome({ input: answer, orderNumber: call.orderNumber });
      call.result = {
        orderId: call.orderId, orderNumber: call.orderNumber,
        decision: answer === '1' ? 'confirmed' : answer === '2' ? 'cancelled' : 'no_answer',
        summary: answer ? outcome.summaryBn : 'স্পষ্ট উত্তর পাওয়া যায়নি। অর্ডার পেন্ডিং আছে।',
      };
    }
    return call.result;
  }

  results(uid: string, shopKey: string) {
    const results: CallResult[] = [];
    for (const call of this.calls.values()) {
      if (call.uid !== uid || call.shopKey !== shopKey || call.synced) continue;
      if (!call.result && Date.now() - call.started > 15 * 60_000) {
        call.result = { orderId: call.orderId, orderNumber: call.orderNumber,
          decision: 'no_answer', summary: 'কলের উত্তর পাওয়া যায়নি। অর্ডার পেন্ডিং আছে।' };
      }
      if (call.result) results.push(call.result);
    }
    return results;
  }

  ack(uid: string, shopKey: string, ids: string[]) {
    for (const call of this.calls.values()) {
      if (call.uid === uid && call.shopKey === shopKey && call.result && ids.includes(call.orderId)) call.synced = true;
    }
  }
}

// Twilio's default form-encoded voice callback signature, using the configured
// public origin rather than proxy-controlled Host headers.
export function validTwilioForm(url: string, body: Record<string, unknown>, header: string, authToken: string) {
  if (!authToken || !header || !body || !url.startsWith('https://')) return false;
  let data = url;
  for (const key of Object.keys(body).sort()) {
    if (typeof body[key] !== 'string') return false;
    data += key + body[key];
  }
  const expected = createHmac('sha1', authToken).update(data).digest();
  const actual = Buffer.from(header, 'base64');
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}
