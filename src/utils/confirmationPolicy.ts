export type ConfirmationPolicy = {
  messenger: boolean;
  browser: boolean;
  mobile: boolean;
  delayMinutes: number;
};

export const defaultPolicy: ConfirmationPolicy = {
  messenger: true, browser: true, mobile: false, delayMinutes: 15,
};

export function parsePolicy(value: unknown): ConfirmationPolicy {
  const p = value as ConfirmationPolicy;
  if (!p || typeof p.messenger !== 'boolean' || typeof p.browser !== 'boolean' ||
      typeof p.mobile !== 'boolean' || !Number.isInteger(p.delayMinutes) || p.delayMinutes < 1 || p.delayMinutes > 720)
    throw new Error('Invalid confirmation settings');
  return { messenger: p.messenger, browser: p.browser, mobile: p.mobile, delayMinutes: p.delayMinutes };
}

export type CustomerDecision = 'confirmed' | 'cancelled' | 'review';

// Only a complete, unambiguous customer utterance may settle an order.
// Never use the model's transcript, an inferred sentiment or a partial result.
export function spokenDecision(speech: string): CustomerDecision | undefined {
  const t = speech.trim().toLowerCase().normalize('NFC').replace(/[।.!]+$/, '').replace(/[,，]/g,'').replace(/\s+/g,' ');
  if (/^(?:(?:yes|হ্যাঁ|জি) )?(?:confirm(?: (?:my |the )?order)?|কনফার্ম(?: করুন)?|অর্ডার(?:টি|টা)? কনফার্ম করুন)$/.test(t)) return 'confirmed';
  if (/^(?:cancel(?: (?:my |the )?order)?|বাতিল(?: করুন)?|অর্ডার(?:টি|টা)? বাতিল করুন|ক্যানসেল করুন)$/.test(t)) return 'cancelled';
  if (/^(?:human|agent|talk to an agent|প্রতিনিধি|প্রতিনিধির সাথে কথা বলতে চাই)$/.test(t)) return 'review';
}
