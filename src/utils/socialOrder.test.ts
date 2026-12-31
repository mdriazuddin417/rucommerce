import assert from 'node:assert/strict';
import test from 'node:test';
import type { WorkspaceProfile } from '../types';
import { ConfirmationCalls, explicitAnswer } from '../server/confirmationCalls';
import { MetaDelivery } from '../server/metaDelivery';
import { parseMetaWebhookPayload } from './channels';
import { buildFallbackChannelReply, collectChannelOrder } from './aiCatalogContext';
import { automaticCallRequest, callResultPatch, socialOrder, type PendingWebhookSyncItem } from './socialOrder';
import { evaluateDeterministicCourierRisk } from './fraudCheck';
import { saveSocialTurn } from '../lib/socialSync';

const message = (mid: string, text = 'How to order?') => parseMetaWebhookPayload({
  object: 'page', entry: [{ id: 'page', messaging: [{ sender: { id: 'buyer' }, recipient: { id: 'page' }, message: { mid, text } }] }],
})[0];
const product = { name: 'Power Bank', id: '2', sku: 'PB-02', price: 2511, stock: 4 };
const catalog = { products: [{ ...product, id: '1', sku: 'RT-01', name: 'Router' }, product],
  deliveryInsideDhaka: 70, deliveryOutsideDhaka: 130 };
const customer = (text: string) => ({ sender: 'customer', text });
const context = [customer('How to order?'), customer('I want PB-02')];
const workspace = { autoCallEnabled: true, autoCallTestMode: false, ...catalog } as unknown as WorkspaceProfile;

test('one Messenger mid produces one reply across concurrent retries and reload; new mid and shop still work', async () => {
  const deliveries = new MetaDelivery();
  const evt = message('m1');
  assert.equal(evt.messageId, 'm1');
  let sent = 0;
  const handle = async (id: string) => { sent++; await Promise.resolve(); return id; };
  const ids = await Promise.all(Array.from({ length: 9 }, () => deliveries.run('shop', evt, handle)));
  assert.equal(sent, 1);
  assert.equal(ids.filter(Boolean).length, 1);
  const restored = new MetaDelivery();
  restored.restore(deliveries.snapshot());
  assert.equal(await restored.run('shop', evt, handle), undefined);
  assert.ok(await restored.run('shop', message('m2'), handle));
  assert.ok(await restored.run('other', evt, handle));
  assert.equal(sent, 3);
});

test('messages from one buyer stay ordered and failures release their receipt', async () => {
  const queue = new MetaDelivery();
  const log: string[] = [];
  await Promise.all([
    queue.run('a', message('1'), async () => { await new Promise(resolve => setTimeout(resolve, 5)); log.push('first'); }),
    queue.run('a', message('2'), async () => { log.push('next'); }),
  ]);
  assert.deepEqual(log, ['first', 'next']);
  await assert.rejects(queue.run('a', message('3'), async () => { throw Error('failed before dispatch'); }));
  assert.ok(await queue.run('a', message('3'), async id => id));
});

test('generic inquiry asks for an item, never selects catalog[0] or uses assistant contact information', () => {
  const first = buildFallbackChannelReply({ ...catalog, message: 'How to order?' });
  assert.equal(first.matchedProduct, null);
  assert.match(first.reply, /Which item/);
  const turn = collectChannelOrder({ ...catalog, history: [...context, { sender: 'ai', text: 'Example 01712345678, Dhaka' }], message: 'Nadia' });
  assert.match(turn!.reply, /mobile/);
  assert.ok(!turn?.extractedOrder);
  const follow = collectChannelOrder({ ...catalog, history: [...context, customer('Nadia')], message: '01712345678' });
  assert.match(follow!.reply, /address/);
  assert.doesNotMatch(follow!.reply, /mobile|name/);
  assert.match(buildFallbackChannelReply({ ...catalog, history: context, message: 'Delivery charge?' }).reply, /130/);
  assert.ok(!collectChannelOrder({ ...catalog, history: context, message: 'Cancel' })?.extractedOrder);
});

test('Bangla quantity and phone are normalized and old details do not drive a new order', () => {
  const turn = collectChannelOrder({ ...catalog, history: [customer('PB-02 ২টি নেব')], message: 'নাদিয়া\n০১৭১২৩৪৫৬৭৮\nকুমিল্লা' });
  assert.equal(turn?.extractedOrder?.quantity, 2);
  assert.equal(turn?.extractedOrder?.phone, '01712345678');
  assert.equal(turn?.extractedOrder?.customerName, 'নাদিয়া');
  assert.match(turn!.reply, /5152/);
  const after = collectChannelOrder({ ...catalog, history: [...context, customer('Nadia\n01712345678\nComilla'),
    { sender: 'ai', text: 'pending confirmation WH-ABCDE' }], message: 'How to order?' });
  assert.equal(after?.matchedProduct, null);
  assert.ok(!after?.extractedOrder);
});

test('pending order uses exact item, quantity, total and reference; only eligible live orders dial', async () => {
  const fields = collectChannelOrder({ ...catalog, history: context, message: 'Nadia\n01712345678\nComilla' })!.extractedOrder!;
  const item: PendingWebhookSyncItem = {
    id: 'evt_abc', signedMeta: true, senderName: 'Customer 1234', channel: 'messenger', inboxChannel: 'messenger', orderNumber: 'WH-ABC',
    incomingText: 'details', replyText: 'pending', intent: 'order_collect', createdAt: new Date().toISOString(),
    matchedProductId: product.id, matchedProductName: product.name, needsHumanTransfer: false, handoffReason: '',
    extractedOrder: { ...fields, productId: product.id }, fraudCheck: evaluateDeterministicCourierRisk(fields.phone),
    orderDecision: 'auto_create',
  };
  const order = socialOrder(item, 'c', 'owner', product, workspace)!;
  assert.equal(order.status, 'pending');
  assert.equal(socialOrder({ ...item, signedMeta: false }, 'c', 'owner', product, workspace)?.callStatus, 'failed');
  assert.equal(socialOrder({ ...item, quotedTotal: 99 }, 'c', 'owner', product, workspace), undefined);
  assert.equal(order.orderNumber, 'WH-ABC');
  assert.equal(order.totalAmount, 2641);
  assert.equal(order.callStatus, 'pending_call');
  assert.equal(socialOrder(item, 'c', 'owner', undefined, workspace), undefined);
  assert.equal(socialOrder(item, 'c', 'owner', { ...product, stock: 0 }, workspace), undefined);
  assert.equal(socialOrder(item, 'c', 'owner', product, { ...workspace, autoCallEnabled: false })?.status, 'pending');
  assert.equal(automaticCallRequest(order, workspace, false), undefined);
  assert.equal(automaticCallRequest(order, { ...workspace, autoCallTestMode: true }, true), undefined);
  assert.equal(automaticCallRequest(order, workspace, true)?.phone, fields.phone);
  assert.equal(automaticCallRequest({ ...order, callAttempts: 1 }, workspace, true), undefined);
  const held = await saveSocialTurn(null, 'owner', { ...item, orderDecision: 'hold_fraud_alert' }, workspace);
  assert.equal(held?.order, undefined);
  assert.equal(held?.notification?.type, 'fraud_alert');
  assert.equal(held?.messages.length, 2);
  const calls = new ConfirmationCalls();
  const job = { uid: 'owner', shopKey: 'shop', orderId: order.id, orderNumber: order.orderNumber, provider: 'bd' as const };
  const attempt = calls.start(job)!;
  assert.equal(calls.start(job), undefined);
  assert.equal(calls.finish('bad', 'bd', '1'), undefined);
  assert.equal(calls.finish(attempt.token, 'bd', '1', 'wrong'), undefined);
  assert.equal(calls.results('owner', 'shop').length, 0);
  const result = calls.finish(attempt.token, 'bd', '1')!;
  assert.equal(calls.finish(attempt.token, 'bd', '2')?.decision, 'confirmed');
  assert.equal(calls.results('other', 'shop').length, 0);
  assert.equal(callResultPatch({ ...order, callStatus: 'calling' }, result)?.status, 'confirmed');
  assert.equal(callResultPatch({ ...order, status: 'cancelled', callStatus: 'calling' }, result), undefined);
  calls.ack('owner', 'shop', [order.id]);
  assert.equal(calls.results('owner', 'shop').length, 0);
});

test('only explicit phone choices are final; wrong call SID or ambiguous answers cannot confirm', () => {
  assert.equal(explicitAnswer('হ্যাঁ, কনফার্ম'), '1');
  assert.equal(explicitAnswer('2'), '2');
  for (const text of ['not confirmed', 'completed', 'confirmed?', 'হবে না', 'busy', '']) assert.equal(explicitAnswer(text), '');
  const calls = new ConfirmationCalls();
  const job = calls.start({ uid: 'u', shopKey: 's', orderId: '1', orderNumber: 'a', provider: 'twilio' })!;
  job.callSid = 'sid';
  assert.equal(calls.finish(job.token, 'twilio', '1', 'a', 'other'), undefined);
  assert.equal(calls.finish(job.token, 'twilio', 'not confirmed', 'a', 'sid')?.decision, 'no_answer');
});

test('contact-first sequence asks for the product, preserves details and rejects ambiguous product selection', () => {
  const turns = [customer('How to order?')];
  const details = 'Nadia\n01712345678\nComilla';
  const question = collectChannelOrder({ ...catalog, message: details, history: turns });
  assert.match(question!.reply, /Which item/);
  assert.equal(question?.extractedOrder, undefined);
  turns.push(customer(details));
  const checkout = collectChannelOrder({ ...catalog, message: 'PB-02', history: turns });
  assert.equal(checkout?.extractedOrder?.customerName, 'Nadia');
  assert.equal(checkout?.extractedOrder?.phone, '01712345678');
  assert.equal(checkout?.extractedOrder?.address, 'Comilla');
  assert.equal(collectChannelOrder({ ...catalog, message: 'PB-02 or RT-01', history: turns })?.extractedOrder, undefined);
});
