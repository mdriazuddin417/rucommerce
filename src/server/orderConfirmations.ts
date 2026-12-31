import { randomUUID } from 'node:crypto';
import type { ConfirmationPolicy, CustomerDecision } from '../utils/confirmationPolicy';
import type { CallResult } from '../utils/socialOrder';

export type Invite = {
  uid: string; shopKey: string; page: string; sender: string; orderId: string; orderNumber: string;
  items: string; total: number; business: string; bn: boolean; phone: string;
  policy: ConfirmationPolicy; token: string; buttonKey: string; expires: number;
  due: number; voiceUntil: number; attempts: number; dialing?: boolean;
  result?: CallResult; synced?: boolean;
};

export function confirmationPrompt(row: Invite, origin: string) {
  const { policy, bn } = row;
  const text = [row.orderNumber, row.items, '৳' + row.total,
    bn ? 'অর্ডারটি কি ঠিক আছে?' : 'Is this order correct?'].join('\n');
  const buttons: Array<{type: string; title: string; payload?: string; url?: string}> = [];
  if (policy.messenger) {
    buttons.push({ type:'postback', title:bn?'কনফার্ম':'Confirm', payload:'RU:confirm:' + row.buttonKey },
      { type:'postback', title:bn?'বাতিল':'Cancel', payload:'RU:cancel:' + row.buttonKey });
  }
  if (policy.browser && origin) buttons.push({type:'web_url', title:bn?'ভয়েসে কথা বলুন':'Talk by voice', url:origin+'/confirm#'+row.token});
  return {text, buttons, template: {attachment:{type:'template',payload:{template_type:'button', text, buttons}}}};
}

// One winner per order. Message IDs, private browser links and the dialer have
// distinct credentials. Only the merchant polling the order receives its result.
export class OrderConfirmations {
  private entries = new Map<string, Invite>();
  snapshot() {
    const now = Date.now();
    for (const [id,row] of this.entries) {
      if (row.expires < now && (!row.result || row.synced || now > row.expires + 86400000)) this.entries.delete(id);
    }
    return [...this.entries.values()];
  }
  restore(rows: Invite[]) { for (const row of rows) this.entries.set(row.orderId, row); }
  get(orderId: string) { return this.entries.get(orderId); }
  create(input: Omit<Invite,'buttonKey'|'token'|'expires'|'due'|'voiceUntil'|'attempts'>, now=Date.now()) {
    if (this.entries.has(input.orderId)) return;
    const digital = input.policy.messenger || input.policy.browser;
    const row: Invite = { ...input, token:randomUUID(), buttonKey:randomUUID(), expires:now + 24*3600000,
      due:now + (digital ? input.policy.delayMinutes*60000 : 0), voiceUntil:0, attempts:0 };
    this.entries.set(row.orderId, row);
    return row;
  }
  active(row: Invite, now=Date.now()) {
    return !row.dialing && !row.result && now < row.expires;
  }
  browser(token: unknown) {
    if (typeof token !== 'string' || token.length !== 36) return;
    return [...this.entries.values()].find(r=>r.token === token && r.policy.browser && r.expires > Date.now());
  }
  messenger(key: string, shopKey: string, page: string, sender: string) {
    return [...this.entries.values()].find(r=>r.buttonKey === key && r.policy.messenger &&
      r.shopKey === shopKey && r.page === page && r.sender === sender && r.expires > Date.now());
  }
  decide(row: Invite, choice: CustomerDecision, source: 'browser'|'messenger') {
    if (!this.active(row) || !row.policy[source]) return false;
    row.result = {orderId:row.orderId, orderNumber:row.orderNumber, source,
      decision:choice==='review'?'no_answer':choice, summary:source+' · '+choice};
    return true;
  }
  canDial(row: Invite, now=Date.now()) {
    return row.policy.mobile && this.active(row,now) && now >= Math.max(row.due,row.voiceUntil);
  }
  due(uid:string, shopKey:string) {
    return [...this.entries.values()].filter(r=>r.uid===uid && r.shopKey===shopKey && this.canDial(r)).map(r=>r.orderId);
  }
  results(uid:string, shopKey:string) {
    return [...this.entries.values()].flatMap(r=>r.uid===uid && r.shopKey===shopKey && !r.synced && r.result ? [r.result] : []);
  }
  ack(uid:string, shopKey:string, ids:string[]) {
    for (const id of ids) {
      const row = this.entries.get(id);
      if (row && row.uid===uid && row.shopKey===shopKey && row.result) row.synced = true;
    }
  }
}
