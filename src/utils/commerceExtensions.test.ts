import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCustomersCsv,
  buildInventoryCsv,
  buildOrdersCsv,
  buildSmsMessage,
  computeFraudSavingsMetrics,
  csvEscape,
  detectAbandonedConversations,
  evaluateBillingQuota,
  evaluateTestPaymentVerification,
  generateBarcodeBars,
} from './commerceExtensions';
import type {
  AdminNotification,
  Conversation,
  Customer,
  FollowUp,
  Order,
  Product,
  WorkspaceProfile,
} from '../types';

describe('CSV Export & Formula Protection (#10)', () => {
  it('escapes formula injection prefixes and commas safely', () => {
    assert.equal(csvEscape('=SUM(A1:A2)'), "'=SUM(A1:A2)");
    assert.equal(csvEscape('+8801711'), "'+8801711");
    assert.equal(csvEscape('Dhaka, BD'), '"Dhaka, BD"');
  });

  it('builds UTF-8 BOM CSV for orders, customers, and inventory', () => {
    const orders: Order[] = [
      {
        id: 'o1',
        ownerId: 'u1',
        orderNumber: 'ORD-1001',
        customerId: 'c1',
        customerName: 'Tania',
        phone: '01712345678',
        address: 'Mirpur, Dhaka',
        itemsSummary: 'Kurti x 1',
        productId: 'p1',
        quantity: 1,
        subtotal: 1450,
        deliveryCharge: 70,
        totalAmount: 1520,
        status: 'booked',
        courierProvider: 'steadfast',
        trackingId: 'SF-123',
        paymentMethod: 'cod',
        sourceChannel: 'messenger',
        createdAt: '2026-12-28T00:00:00Z',
        updatedAt: '2026-12-28T00:00:00Z',
      },
    ];
    const ordersCsv = buildOrdersCsv(orders);
    assert.ok(ordersCsv.startsWith('\uFEFFOrder Number,'));
    assert.ok(ordersCsv.includes('ORD-1001'));
    assert.ok(ordersCsv.includes('SF-123'));

    const custs: Customer[] = [
      {
        id: 'c1',
        ownerId: 'u1',
        name: 'Tania',
        phone: '01712345678',
        address: 'Mirpur',
        channel: 'messenger',
        totalOrders: 2,
        totalSpent: 3000,
        tags: 'VIP',
        notes: 'Fast payer',
        aiSummary: '',
        lastMessageAt: '2026-12-28T00:00:00Z',
        createdAt: '2026-12-28T00:00:00Z',
        updatedAt: '2026-12-28T00:00:00Z',
      },
    ];
    assert.ok(buildCustomersCsv(custs).includes('Tania,01712345678'));

    const prods: Product[] = [
      {
        id: 'p1',
        ownerId: 'u1',
        sku: 'DCH-101',
        name: 'Sage Cotton Kurti',
        category: 'Fashion',
        price: 1450,
        stock: 10,
        lowStockThreshold: 3,
        sizes: 'M, L',
        color: 'Sage',
        imageUrl: '',
        description: '',
        createdAt: '2026-12-28T00:00:00Z',
        updatedAt: '2026-12-28T00:00:00Z',
      },
    ];
    assert.ok(buildInventoryCsv(prods).includes('DCH-101,Sage Cotton Kurti'));
  });
});

describe('Fraud Savings Analytics (#9)', () => {
  it('computes blocked fraud count and estimated return savings', () => {
    const notifs: AdminNotification[] = [
      {
        id: 'n1',
        ownerId: 'u1',
        type: 'fraud_alert',
        title: 'Low Courier Rate',
        message: 'Held',
        customerName: 'Risk 1',
        phone: '01711000000',
        address: 'Dhaka',
        productId: 'p1',
        productName: 'Kurti',
        quantity: 1,
        size: 'M',
        itemsSummary: 'Kurti x 1',
        sourceChannel: 'messenger',
        successRate: 44,
        courierSummary: '',
        status: 'rejected',
        createdAt: '2026-12-28T00:00:00Z',
        updatedAt: '2026-12-28T00:00:00Z',
      },
      {
        id: 'n2',
        ownerId: 'u1',
        type: 'order_hold',
        title: 'Low Courier Rate',
        message: 'Held',
        customerName: 'Risk 2',
        phone: '01811000000',
        address: 'Sylhet',
        productId: 'p1',
        productName: 'Kurti',
        quantity: 1,
        size: 'L',
        itemsSummary: 'Kurti x 1',
        sourceChannel: 'whatsapp',
        successRate: 60,
        courierSummary: '',
        status: 'unread',
        createdAt: '2026-12-28T00:00:00Z',
        updatedAt: '2026-12-28T00:00:00Z',
      },
    ];
    const metrics = computeFraudSavingsMetrics([], notifs, 180);
    assert.equal(metrics.flaggedOrdersCount, 2);
    assert.equal(metrics.preventedReturnCount, 2);
    assert.equal(metrics.estimatedReturnSavingsBdt, 360);
    assert.equal(metrics.averageRiskyRate, 52);
    assert.equal(metrics.channelCounts.whatsapp, 1);
  });
});

describe('Abandoned Inquiry Detector (#5)', () => {
  it('flags ai_active chats inactive between 2h and 24h without existing follow-up', () => {
    const now = Date.parse('2026-12-28T12:00:00Z');
    const convs: Conversation[] = [
      {
        id: 'conv_1',
        ownerId: 'u1',
        customerId: 'cust_1',
        customerName: 'Nadia',
        channel: 'messenger',
        status: 'ai_active',
        intent: 'stock_check',
        lastMessage: 'Sage Kurti দাম কত?',
        unreadCount: 0,
        createdAt: '2026-12-28T06:00:00Z',
        updatedAt: '2026-12-28T07:00:00Z', // 5 hours ago
      },
      {
        id: 'conv_recent',
        ownerId: 'u1',
        customerId: 'cust_2',
        customerName: 'Karim',
        channel: 'whatsapp',
        status: 'ai_active',
        intent: 'faq',
        lastMessage: 'Hi',
        unreadCount: 0,
        createdAt: '2026-12-28T11:30:00Z',
        updatedAt: '2026-12-28T11:30:00Z', // 0.5 hours ago -> too fresh
      },
    ];
    const existingFu: FollowUp[] = [];
    const results = detectAbandonedConversations(convs, {}, existingFu, now, 2, 24);
    assert.equal(results.length, 1);
    assert.equal(results[0].customerName, 'Nadia');
    assert.equal(results[0].hoursInactive, 5);
  });
});

describe('Billing Quota & Barcode (#7 & #8)', () => {
  it('warns when remaining AI credits drop to 15% or <= 200', () => {
    const ws = {
      subscriptionPlan: 'starter',
      creditsRemaining: 120,
      totalRepliesUsed: 880,
    } as WorkspaceProfile;
    const status = evaluateBillingQuota(ws);
    assert.equal(status.lowCreditWarning, true);
    assert.equal(status.remainingPercent, 12);
    assert.equal(status.exhausted, false);
  });

  it('generates deterministic barcode bars for tracking numbers', () => {
    const b1 = generateBarcodeBars('SF-908122-1001');
    const b2 = generateBarcodeBars('SF-908122-1001');
    assert.ok(b1.bars.length > 20);
    assert.equal(b1.totalWidth, b2.totalWidth);
  });
});

describe('bKash / Nagad & SMS Test Verification (#2)', () => {
  it('accepts valid test transaction IDs and rejects invalid or FAILED tokens', () => {
    const ok = evaluateTestPaymentVerification({
      provider: 'bkash',
      trxId: 'TEST-BKASH-70',
      amount: 70,
      testMode: true,
    });
    assert.equal(ok.verified, true);

    const fail = evaluateTestPaymentVerification({
      provider: 'nagad',
      trxId: 'TEST-FAIL-01',
      amount: 130,
      testMode: true,
    });
    assert.equal(fail.verified, false);
  });

  it('builds bilingual order and tracking SMS messages', () => {
    const sms = buildSmsMessage({
      businessName: 'Dhaka Craft House',
      customerName: 'Tania',
      orderNumber: 'ORD-1042',
      trackingId: 'SF-778899',
      courierProvider: 'steadfast',
      template: 'courier_booked',
      lang: 'bn',
    });
    assert.ok(sms.includes('ORD-1042'));
    assert.ok(sms.includes('SF-778899'));
  });

  it('interpolates custom SMS templates when configured in workspace', () => {
    const confirmed = buildSmsMessage({
      businessName: 'Dhaka Craft House',
      customerName: 'Rashed',
      orderNumber: 'ORD-5501',
      totalAmount: 1450,
      template: 'order_confirmed',
      lang: 'bn',
      customTemplates: {
        smsConfirmedTemplate: 'প্রিয় {customerName}, অর্ডার {orderNumber} ({totalAmount}৳) কনফার্ম! - {businessName}',
      },
    });
    assert.equal(confirmed, 'প্রিয় Rashed, অর্ডার ORD-5501 (1450৳) কনফার্ম! - Dhaka Craft House');

    const booked = buildSmsMessage({
      businessName: 'Dhaka Craft House',
      customerName: 'Rashed',
      orderNumber: 'ORD-5501',
      courierProvider: 'pathao',
      trackingId: 'PT-8899',
      template: 'courier_booked',
      lang: 'bn',
      customTemplates: {
        smsCourierTemplate: '{customerName}: {courierProvider} ট্র্যাকিং {trackingId} ({businessName})',
      },
    });
    assert.equal(booked, 'Rashed: PATHAO ট্র্যাকিং PT-8899 (Dhaka Craft House)');
  });
});
