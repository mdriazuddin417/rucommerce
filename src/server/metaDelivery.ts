import { createHash, randomUUID } from 'node:crypto';
import type { NormalizedWebhookEvent } from '../utils/channels';

// Both webhook URLs share a receipt ledger. A retry may arrive while Gemini is still answering.
export class MetaDelivery {
  private readonly receipts = new Map<string, number>();
  private readonly inFlight = new Set<string>();
  private readonly threads = new Map<string, Promise<void>>();

  restore(entries: [string, number][]) {
    for (const [id, expires] of entries) if (expires > Date.now()) this.receipts.set(id, expires);
  }

  snapshot() {
    return [...this.receipts];
  }

  async run<T>(shop: string, evt: NormalizedWebhookEvent, handle: (id: string) => Promise<T>): Promise<T | undefined> {
    const thread = JSON.stringify([shop, evt.channel, evt.recipientId, evt.externalSenderId]);
    const external = evt.messageId || evt.commentId;
    const identity = external ? ['id', external] : ['fallback', evt.timestamp || '', evt.text];
    const digest = createHash('sha256').update(JSON.stringify([thread, identity])).digest('hex').slice(0, 32);
    const now = Date.now();
    if (this.inFlight.has(digest) || (this.receipts.get(digest) || 0) > now) return;
    this.inFlight.add(digest);
    const prior = this.threads.get(thread);
    let release!: () => void;
    const current = new Promise<void>((done) => { release = done; });
    this.threads.set(thread, current);
    try {
      await prior;
      const stable = external || evt.timestamp;
      const result = await handle('evt_' + (stable ? digest : randomUUID()));
      this.receipts.delete(digest);
      this.receipts.set(digest, Date.now() + (stable ? 48 * 3600_000 : 30_000));
      while (this.receipts.size > 5000) this.receipts.delete(this.receipts.keys().next().value!);
      return result;
    } finally {
      this.inFlight.delete(digest);
      release();
      if (this.threads.get(thread) === current) this.threads.delete(thread);
    }
  }
}
