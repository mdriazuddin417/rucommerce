import assert from 'node:assert/strict';
import test from 'node:test';
import type { ChatMessage, Conversation } from '../types.ts';
import {
  deduplicateNotifications,
  deduplicateOrders,
  findMatchingConversation,
  mergeDuplicateConversations,
} from './conversationThreads.ts';

function makeConv(id: string, name: string, updatedAt: string, lastMessage: string, status: Conversation['status'] = 'ai_active'): Conversation {
  return {
    id,
    ownerId: 'u1',
    customerId: `cust_${id}`,
    customerName: name,
    channel: 'messenger',
    status,
    intent: 'order_collect',
    lastMessage,
    unreadCount: 1,
    createdAt: updatedAt,
    updatedAt,
  };
}

function makeMsg(id: string, sender: ChatMessage['sender'], text: string, createdAt: string): ChatMessage {
  return {
    id,
    ownerId: 'u1',
    sender,
    type: 'text',
    text,
    createdAt,
  };
}

test('findMatchingConversation matches returning customer even if previous thread was resolved', () => {
  const convs = [makeConv('c1', 'Customer 2648', '2026-12-30T10:00:00Z', 'old chat', 'resolved')];
  const matched = findMatchingConversation(convs, 'messenger', 'customer 2648');
  assert.equal(matched?.id, 'c1');
});

test('mergeDuplicateConversations collapses multiple Customer 2648 threads into 1 Messenger-style thread', () => {
  const convs = [
    makeConv('c3', 'Customer 2648', '2026-12-30T10:03:00Z', 'ok, I want to buy first one'),
    makeConv('c1', 'Customer 2648', '2026-12-30T10:01:00Z', 'Can you give 10 product list?'),
    makeConv('c2', 'Customer 2648', '2026-12-30T10:02:00Z', 'Can I order first one?'),
    makeConv('other', 'Customer 4008', '2026-12-30T09:00:00Z', 'hi'),
  ];
  const msgs: Record<string, ChatMessage[]> = {
    c1: [makeMsg('m1', 'customer', 'Can you give 10 product list?', '2026-12-30T10:01:00Z')],
    c2: [makeMsg('m2', 'customer', 'Can I order first one?', '2026-12-30T10:02:00Z')],
    c3: [
      makeMsg('m3', 'customer', 'ok, I want to buy first one', '2026-12-30T10:03:00Z'),
      makeMsg('m4', 'ai', 'Confirmed!', '2026-12-30T10:03:05Z'),
    ],
    other: [makeMsg('m5', 'customer', 'hi', '2026-12-30T09:00:00Z')],
  };

  const merged = mergeDuplicateConversations(convs, msgs);
  assert.equal(merged.conversations.length, 2);
  assert.deepEqual(merged.removedConvIds.sort(), ['c2', 'c3']);
  assert.equal(merged.conversations[0].id, 'c1');
  assert.equal(merged.conversations[0].lastMessage, 'Confirmed!');
  assert.equal(merged.messages['c1'].length, 4);
  assert.equal(merged.messages['c1'][0].text, 'Can you give 10 product list?');
  assert.equal(merged.messages['c1'][3].text, 'Confirmed!');
});

test('deduplicateOrders filters out rapid duplicate webhook orders for the same phone', () => {
  const orders = [
    { id: 'ord_1', phone: '01786552964', createdAt: '2026-12-30T10:05:00Z' },
    { id: 'ord_2', phone: '01786552964', createdAt: '2026-12-30T10:05:10Z' },
    { id: 'ord_3', phone: '01786552964', createdAt: '2026-12-30T10:05:20Z' },
    { id: 'ord_4', phone: '01812345678', createdAt: '2026-12-30T10:06:00Z' },
  ];
  const { orders: deduped, removedOrderIds } = deduplicateOrders(orders);
  assert.equal(deduped.length, 2);
  assert.equal(removedOrderIds.length, 2);
  assert.ok(removedOrderIds.includes('ord_1'));
  assert.ok(removedOrderIds.includes('ord_2'));
  assert.equal(deduped.find((o) => o.phone === '01786552964')?.id, 'ord_3');
});

test('deduplicateNotifications retains only 1 fraud alert for the same phone within 24h', () => {
  const notifs = [
    { id: 'n1', type: 'fraud_alert', phone: '01786552964', createdAt: '2026-12-30T10:05:00Z' },
    { id: 'n2', type: 'fraud_alert', phone: '01786552964', createdAt: '2026-12-30T10:05:10Z' },
    { id: 'n3', type: 'fraud_alert', phone: '01786552964', createdAt: '2026-12-30T10:05:20Z' },
    { id: 'n4', type: 'system', phone: '01786552964', createdAt: '2026-12-30T10:06:00Z' },
  ];
  const { notifications: deduped, removedNotifIds } = deduplicateNotifications(notifs);
  assert.equal(deduped.length, 2);
  assert.equal(removedNotifIds.length, 2);
  assert.ok(removedNotifIds.includes('n1'));
  assert.ok(removedNotifIds.includes('n2'));
});

