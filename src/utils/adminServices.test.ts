import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import type {
  CommentTrigger,
  FraudBlacklistEntry,
  MerchantAdmin,
  Order,
  PlatformInvoice,
  Product,
  TenantGatewayUsage,
} from '../types';
import {
  buildAccountingCsv,
  buildDeterministicQrMatrix,
  buildPrintableDocumentsHtml,
  calculateOrderAccounting,
  calculateSaasInvoiceTotals,
  computeCodDueAmount,
  computeGatewayPoolAnalytics,
  evaluateBlacklistRiskOverride,
  evaluateOverdueBilling,
  hashBdPhone,
  maskBdPhone,
  matchCommentTrigger,
  sha256HexSync,
  summarizeAccountingDashboard,
} from './adminServices';
import { evaluateDeterministicCourierRisk } from './fraudCheck';

const SAMPLE_PRODUCTS: Product[] = [
  {
    id: 'prod_1',
    ownerId: 'owner_1',
    sku: 'SKU-101',
    name: 'Katan Silk Saree',
    category: 'Saree',
    price: 2500,
    costPrice: 1450,
    stock: 18,
    lowStockThreshold: 5,
    sizes: 'Free',
    color: 'Crimson',
    imageUrl: '',
    description: 'Handloom Katan',
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  },
];

const SAMPLE_ORDERS: Order[] = [
  {
    id: 'ord_1',
    ownerId: 'owner_1',
    orderNumber: 'ORD-2026-01',
    customerId: 'cust_1',
    customerName: 'Nusrat Jahan',
    phone: '01712345678',
    address: 'Dhanmondi 27, Dhaka',
    itemsSummary: 'Katan Silk Saree',
    productId: 'prod_1',
    quantity: 1,
    subtotal: 2500,
    deliveryCharge: 70,
    totalAmount: 2570,
    status: 'delivered',
    courierProvider: 'steadfast',
    trackingId: 'SF-998811',
    paymentMethod: 'cod',
    codSettlementStatus: 'settled',
    sourceChannel: 'messenger',
    createdAt: '2026-12-01T10:00:00Z',
    updatedAt: '2026-12-02T10:00:00Z',
  },
  {
    id: 'ord_2',
    ownerId: 'owner_1',
    orderNumber: 'ORD-2026-02',
    customerId: 'cust_2',
    customerName: 'Tariqul Islam',
    phone: '01811223344',
    address: 'Agrabad, Chattogram',
    itemsSummary: 'Katan Silk Saree',
    productId: 'prod_1',
    quantity: 1,
    subtotal: 2500,
    deliveryCharge: 130,
    totalAmount: 2630,
    status: 'confirmed',
    courierProvider: 'pathao',
    trackingId: 'PT-774411',
    paymentMethod: 'bkash',
    advancePaymentStatus: 'verified',
    codSettlementStatus: 'pending',
    sourceChannel: 'comment',
    createdAt: '2026-12-03T10:00:00Z',
    updatedAt: '2026-12-03T10:00:00Z',
  },
  {
    id: 'ord_3',
    ownerId: 'owner_1',
    orderNumber: 'ORD-2026-03',
    customerId: 'cust_3',
    customerName: 'Rashed Khan',
    phone: '01700000000',
    address: 'Bogura Sadar',
    itemsSummary: 'Katan Silk Saree',
    productId: 'prod_1',
    quantity: 1,
    subtotal: 2500,
    deliveryCharge: 130,
    totalAmount: 2630,
    status: 'cancelled',
    courierProvider: 'redx',
    trackingId: 'RX-112233',
    paymentMethod: 'cod',
    codSettlementStatus: 'rto_deducted',
    sourceChannel: 'whatsapp',
    createdAt: '2026-12-04T10:00:00Z',
    updatedAt: '2026-12-04T10:00:00Z',
  },
];

describe('adminServices unit tests', () => {
  it('computes COD due amount and deterministic QR + batch HTML output', () => {
    assert.equal(computeCodDueAmount(SAMPLE_ORDERS[0]), 2570);
    // Verified advance payment deducts delivery charge
    assert.equal(computeCodDueAmount(SAMPLE_ORDERS[1]), 2500);

    const qr1 = buildDeterministicQrMatrix('ORD-2026-01|SF-998811|2570', 21);
    const qr2 = buildDeterministicQrMatrix('ORD-2026-01|SF-998811|2570', 21);
    assert.equal(qr1.length, 21);
    assert.deepEqual(qr1, qr2);
    // Top-left finder corner must be active
    assert.equal(qr1[0][0], true);
    assert.equal(qr1[1][1], false);

    const html = buildPrintableDocumentsHtml({
      orders: [SAMPLE_ORDERS[0], SAMPLE_ORDERS[1]],
      businessName: 'Dhaka Loom House',
      mode: 'thermal_label',
    });
    assert.match(html, /ORD-2026-01/);
    assert.match(html, /ORD-2026-02/);
    assert.match(html, /COD ৳2500/);
  });

  it('calculates per-order accounting, COD reconciliation summary, and CSV with BOM', () => {
    const r1 = calculateOrderAccounting(SAMPLE_ORDERS[0], SAMPLE_PRODUCTS[0]);
    assert.equal(r1.revenue, 2570);
    assert.equal(r1.cogs, 1450);
    assert.equal(r1.courierFee, 70);
    assert.equal(r1.gatewayFee, 26); // 1% of 2570 rounded
    assert.equal(r1.netProfit, 2570 - 1450 - 70 - 26);

    const summary = summarizeAccountingDashboard(SAMPLE_ORDERS, SAMPLE_PRODUCTS);
    assert.equal(summary.codSettledBdt, 2570);
    assert.equal(summary.codPendingBdt, 2500);
    assert.equal(summary.rtoLossBdt, 130);
    assert.equal(summary.settledCount, 1);
    assert.equal(summary.pendingCodCount, 1);
    assert.equal(summary.rtoCount, 1);

    const csv = buildAccountingCsv(summary.rows);
    assert.ok(csv.startsWith('\uFEFF'));
    assert.match(csv, /ORD-2026-01/);
  });

  it('matches comment-to-DM triggers prioritizing exact postId over wildcard', () => {
    const triggers: CommentTrigger[] = [
      {
        id: 'trig_wild',
        ownerId: 'owner_1',
        postId: '*',
        keywords: 'price, pp, দাম',
        productId: 'prod_1',
        productName: 'Katan Silk Saree',
        dmTemplate: 'Generic: {productName} is ৳{price} ({checkoutLink})',
        checkoutUrl: '',
        active: true,
        hitCount: 0,
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
      },
      {
        id: 'trig_post',
        ownerId: 'owner_1',
        postId: 'POST_991',
        keywords: 'pp, order',
        productId: 'prod_1',
        productName: 'Katan Silk Saree',
        dmTemplate: 'VIP Post: {productName} ৳{price} Stock {stock}',
        checkoutUrl: 'https://shop.example/buy/prod_1',
        active: true,
        hitCount: 2,
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
      },
    ];

    const exact = matchCommentTrigger(
      { text: 'pp please vai', postId: 'POST_991' },
      triggers,
      SAMPLE_PRODUCTS
    );
    assert.equal(exact.matched, true);
    assert.equal(exact.trigger?.id, 'trig_post');
    assert.match(exact.dmReplyText, /VIP Post: Katan Silk Saree ৳2500 Stock 18/);

    const fallback = matchCommentTrigger(
      { text: 'দাম কত হবে?', postId: 'POST_OTHER' },
      triggers,
      SAMPLE_PRODUCTS
    );
    assert.equal(fallback.matched, true);
    assert.equal(fallback.trigger?.id, 'trig_wild');
    assert.match(fallback.dmReplyText, /checkout=prod_1/);
  });

  it('computes SaaS VAT totals and triggers overdue auto-suspend cleanly', () => {
    const vat = calculateSaasInvoiceTotals('growth', 0.15);
    assert.equal(vat.baseAmountBdt, 2490);
    assert.equal(vat.vatAmountBdt, 374);
    assert.equal(vat.totalBdt, 2864);

    const admins: MerchantAdmin[] = [
      {
        id: 'adm_1',
        email: 'shop@test.bd',
        businessName: 'Test Shop',
        businessType: 'ecommerce',
        subscriptionPlan: 'growth',
        creditsAllocated: 5000,
        status: 'active',
        nextBillingDate: '2026-12-01T00:00:00Z',
        billingStatus: 'due',
        autoSuspendOverdue: true,
        createdByUser: 'super@aipraktor.com',
        createdAt: '2026-11-01T00:00:00Z',
        updatedAt: '2026-11-01T00:00:00Z',
      },
    ];
    const invoices: PlatformInvoice[] = [
      {
        id: 'inv_1',
        adminId: 'adm_1',
        merchantEmail: 'shop@test.bd',
        businessName: 'Test Shop',
        plan: 'growth',
        baseAmountBdt: 2490,
        vatAmountBdt: 374,
        totalBdt: 2864,
        status: 'due',
        dueDate: '2026-12-01T00:00:00Z',
        createdAt: '2026-11-20T00:00:00Z',
        updatedAt: '2026-11-20T00:00:00Z',
      },
    ];

    const res = evaluateOverdueBilling(admins, invoices, '2026-12-10T00:00:00Z');
    assert.deepEqual(res.overdueAdminIds, ['adm_1']);
    assert.deepEqual(res.overdueInvoiceIds, ['inv_1']);
    assert.equal(res.updatedAdmins[0].status, 'suspended');
    assert.equal(res.updatedInvoices[0].status, 'overdue');
  });

  it('calculates per-tenant gateway pool margin analytics', () => {
    const usage: TenantGatewayUsage[] = [
      {
        ownerId: 'adm_1',
        businessName: 'Dhaka Fashion',
        subscriptionPlan: 'pro',
        subscriptionMrrBdt: 4990,
        muthofunCalls: 100, // 180
        bdbulkSmsSent: 200, // 90
        bdcourierChecks: 150, // 120
        geminiReplies: 1000, // 350 -> total 740
        updatedAt: '2026-12-10T00:00:00Z',
      },
    ];
    const pool = computeGatewayPoolAnalytics(usage);
    assert.equal(pool.totalMrrBdt, 4990);
    assert.equal(pool.totalGatewayCostBdt, 740);
    assert.equal(pool.netPlatformMarginBdt, 4250);
  });

  it('matches Node crypto SHA-256 exactly and overrides risk when blacklisted', () => {
    const expected = crypto.createHash('sha256').update('aipraktor-test').digest('hex');
    assert.equal(sha256HexSync('aipraktor-test'), expected);
    assert.equal(maskBdPhone('+8801712345678'), '017****5678');

    const safeCheck = evaluateDeterministicCourierRisk('01712345678');
    assert.equal(safeCheck.passesThreshold, true);

    const blacklist: FraudBlacklistEntry = {
      phoneHash: hashBdPhone('01712345678'),
      maskedPhone: '017****5678',
      reason: 'Multiple confirmed RTO parcels across 3 shops',
      riskScore: 82,
      reportCount: 4,
      reportedByShopCount: 3,
      status: 'active',
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-05T00:00:00Z',
    };

    const overridden = evaluateBlacklistRiskOverride(safeCheck, blacklist);
    assert.equal(overridden.passesThreshold, false);
    assert.equal(overridden.crossShopBlacklisted, true);
    assert.equal(overridden.riskLevel, 'high_risk');
  });
});
