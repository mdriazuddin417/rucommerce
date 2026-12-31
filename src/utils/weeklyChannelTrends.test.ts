import test from 'node:test';
import assert from 'node:assert/strict';
import type { Conversation, Order } from '../types';
import { createDefaultChannelConfig } from './channels';
import { buildWeeklyChannelTrends, getConnectedChannelFlags } from './weeklyChannelTrends';

function makeOrder(partial: Partial<Order> & Pick<Order, 'id' | 'sourceChannel' | 'totalAmount' | 'createdAt'>): Order {
  return {
    ownerId: 'shop_1',
    orderNumber: `AP-${partial.id}`,
    customerId: 'c_1',
    customerName: 'Test Customer',
    phone: '01700000000',
    address: 'Dhaka',
    itemsSummary: 'Item x 1',
    productId: 'p_1',
    quantity: 1,
    subtotal: partial.totalAmount,
    deliveryCharge: 0,
    status: 'confirmed',
    courierProvider: 'none',
    trackingId: '',
    paymentMethod: 'cod',
    updatedAt: partial.createdAt,
    ...partial,
  };
}

function makeConv(partial: Partial<Conversation> & Pick<Conversation, 'id' | 'channel' | 'createdAt'>): Conversation {
  return {
    ownerId: 'shop_1',
    customerId: 'c_1',
    customerName: 'Test Lead',
    status: 'ai_active',
    intent: 'price_check',
    lastMessage: 'Price koto?',
    unreadCount: 0,
    updatedAt: partial.createdAt,
    ...partial,
  };
}

test('getConnectedChannelFlags accurately maps Facebook Page/Messenger and WhatsApp states', () => {
  assert.deepEqual(getConnectedChannelFlags(undefined), {
    facebook: false,
    whatsapp: false,
    anyConnected: false,
  });

  const fb = { ...createDefaultChannelConfig('facebook_page'), enabled: true };
  const waOff = { ...createDefaultChannelConfig('whatsapp'), enabled: false };
  assert.deepEqual(getConnectedChannelFlags({ facebook_page: fb, whatsapp: waOff }), {
    facebook: true,
    whatsapp: false,
    anyConnected: true,
  });

  const waOn = { ...createDefaultChannelConfig('whatsapp'), enabled: true };
  assert.deepEqual(getConnectedChannelFlags({ whatsapp: waOn }), {
    facebook: false,
    whatsapp: true,
    anyConnected: true,
  });
});

test('buildWeeklyChannelTrends aggregates 4 weekly buckets, ignores cancelled & unrelated channels', () => {
  const now = new Date('2026-12-30T12:00:00.000Z');
  const orders: Order[] = [
    makeOrder({ id: '1', sourceChannel: 'messenger', totalAmount: 1500, createdAt: '2026-12-29T10:00:00.000Z' }),
    makeOrder({ id: '2', sourceChannel: 'comment', totalAmount: 500, createdAt: '2026-12-28T10:00:00.000Z' }),
    makeOrder({ id: '3', sourceChannel: 'whatsapp', totalAmount: 2000, createdAt: '2026-12-27T10:00:00.000Z' }),
    makeOrder({ id: '4', sourceChannel: 'whatsapp', totalAmount: 1000, createdAt: '2026-12-20T10:00:00.000Z' }),
    // Cancelled & instagram/manual must be excluded from FB/WA comparison
    makeOrder({ id: '5', sourceChannel: 'messenger', totalAmount: 9999, status: 'cancelled', createdAt: '2026-12-29T10:00:00.000Z' }),
    makeOrder({ id: '6', sourceChannel: 'instagram', totalAmount: 4000, createdAt: '2026-12-29T10:00:00.000Z' }),
  ];
  const conversations: Conversation[] = [
    makeConv({ id: 'cv1', channel: 'messenger', createdAt: '2026-12-29T09:00:00.000Z' }),
    makeConv({ id: 'cv2', channel: 'comment', createdAt: '2026-12-28T09:00:00.000Z' }),
    makeConv({ id: 'cv3', channel: 'whatsapp', createdAt: '2026-12-27T09:00:00.000Z' }),
    makeConv({ id: 'cv4', channel: 'whatsapp', createdAt: '2026-12-20T09:00:00.000Z' }),
    makeConv({ id: 'cv5', channel: 'instagram', createdAt: '2026-12-29T09:00:00.000Z' }),
  ];

  const all = buildWeeklyChannelTrends({
    orders,
    conversations,
    filter: 'both',
    weeks: 4,
    now,
  });

  assert.equal(all.points.length, 4);
  assert.equal(all.fbSales, 2000);
  assert.equal(all.waSales, 3000);
  assert.equal(all.totalSales, 5000);
  assert.equal(all.fbInquiries, 2);
  assert.equal(all.waInquiries, 2);
  assert.equal(all.totalInquiries, 4);
  assert.equal(all.conversionRatePct, 100);
  // Latest week (4000) vs previous week (1000) = +300%
  assert.equal(all.salesWowPct, 300);

  const fbOnly = buildWeeklyChannelTrends({
    orders,
    conversations,
    filter: 'facebook',
    weeks: 4,
    now,
  });
  assert.equal(fbOnly.totalSales, 2000);
  assert.equal(fbOnly.waSales, 0);
  assert.equal(fbOnly.totalInquiries, 2);

  const waOnly = buildWeeklyChannelTrends({
    orders,
    conversations,
    filter: 'whatsapp',
    weeks: 4,
    now,
  });
  assert.equal(waOnly.totalSales, 3000);
  assert.equal(waOnly.fbSales, 0);
  assert.equal(waOnly.totalInquiries, 2);
});

test('buildWeeklyChannelTrends respects connectedOnly filter', () => {
  const now = new Date('2026-12-30T12:00:00.000Z');
  const orders: Order[] = [
    makeOrder({ id: '1', sourceChannel: 'messenger', totalAmount: 1500, createdAt: '2026-12-29T10:00:00.000Z' }),
    makeOrder({ id: '2', sourceChannel: 'whatsapp', totalAmount: 2500, createdAt: '2026-12-29T10:00:00.000Z' }),
  ];
  const conversations: Conversation[] = [
    makeConv({ id: 'cv1', channel: 'messenger', createdAt: '2026-12-29T09:00:00.000Z' }),
    makeConv({ id: 'cv2', channel: 'whatsapp', createdAt: '2026-12-29T09:00:00.000Z' }),
  ];

  const onlyWaConnected = {
    whatsapp: { ...createDefaultChannelConfig('whatsapp'), enabled: true },
  };
  const filtered = buildWeeklyChannelTrends({
    orders,
    conversations,
    channels: onlyWaConnected,
    filter: 'both',
    connectedOnly: true,
    weeks: 4,
    now,
  });
  assert.equal(filtered.fbSales, 0);
  assert.equal(filtered.waSales, 2500);
  assert.equal(filtered.totalInquiries, 1);
  assert.equal(filtered.connected.whatsapp, true);
  assert.equal(filtered.connected.facebook, false);
});
