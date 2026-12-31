import type {
  AdminNotification,
  BillingPaymentProvider,
  BillingTopUpRequest,
  Channel,
  ChatMessage,
  Conversation,
  Customer,
  FollowUp,
  Order,
  PlatformInvoice,
  Product,
  SubscriptionPlan,
  WorkspaceProfile,
} from '../types';
import { FRAUD_SUCCESS_THRESHOLD } from './fraudCheck';

// --- #10 CSV / Excel UTF-8 BOM Export (with formula-injection protection) ---

export function csvEscape(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  const escaped = safe.replace(/"/g, '""');
  return /[",\n\r]/.test(escaped) ? `"${escaped}"` : escaped;
}

export function toUtf8BomCsv(headers: string[], rows: unknown[][]): string {
  const headerLine = headers.map(csvEscape).join(',');
  const bodyLines = rows.map((row) => row.map(csvEscape).join(','));
  return `\uFEFF${[headerLine, ...bodyLines].join('\r\n')}`;
}

export function buildOrdersCsv(orders: Order[]): string {
  const headers = [
    'Order Number',
    'Customer Name',
    'Phone',
    'Address',
    'Items',
    'Quantity',
    'Subtotal (BDT)',
    'Delivery Charge (BDT)',
    'Total (BDT)',
    'Status',
    'Payment Method',
    'Advance Status',
    'Advance TrxID',
    'Courier',
    'Tracking ID',
    'Fraud Score (%)',
    'Channel',
    'Created At',
  ];
  const rows = orders.map((o) => [
    o.orderNumber,
    o.customerName,
    o.phone,
    o.address,
    o.itemsSummary,
    o.quantity,
    o.subtotal,
    o.deliveryCharge,
    o.totalAmount,
    o.status,
    o.paymentMethod,
    o.advancePaymentStatus || 'none',
    o.advanceTrxId || '',
    o.courierProvider,
    o.trackingId,
    typeof o.fraudScore === 'number' ? o.fraudScore : '',
    o.sourceChannel,
    o.createdAt,
  ]);
  return toUtf8BomCsv(headers, rows);
}

export function buildCustomersCsv(customers: Customer[]): string {
  const headers = [
    'Customer Name',
    'Phone',
    'Channel',
    'Address',
    'Total Orders',
    'Total Spent (BDT)',
    'Tags',
    'Notes',
    'Last Message At',
  ];
  const rows = customers.map((c) => [
    c.name,
    c.phone,
    c.channel,
    c.address,
    c.totalOrders,
    c.totalSpent,
    c.tags,
    c.notes,
    c.lastMessageAt,
  ]);
  return toUtf8BomCsv(headers, rows);
}

export function buildInventoryCsv(products: Product[]): string {
  const headers = [
    'SKU',
    'Product Name',
    'Category',
    'Price (BDT)',
    'Stock',
    'Low Stock Threshold',
    'Sizes',
    'Color',
    'Updated At',
  ];
  const rows = products.map((p) => [
    p.sku,
    p.name,
    p.category,
    p.price,
    p.stock,
    p.lowStockThreshold,
    p.sizes,
    p.color,
    p.updatedAt,
  ]);
  return toUtf8BomCsv(headers, rows);
}

export function triggerCsvDownload(filename: string, csvContent: string): void {
  if (typeof document === 'undefined' || typeof URL === 'undefined') return;
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// --- #9 Super Admin Fraud-Savings & Platform Analytics ---

export interface FraudSavingsMetrics {
  flaggedOrdersCount: number;
  preventedReturnCount: number;
  approvedOverrideCount: number;
  estimatedReturnSavingsBdt: number;
  averageRiskyRate: number;
  totalOrdersCount: number;
  cancelledOrdersCount: number;
  channelCounts: Record<string, number>;
}

export function computeFraudSavingsMetrics(
  orders: Order[],
  notifications: AdminNotification[],
  returnCostPerParcelBdt = 180,
  threshold = FRAUD_SUCCESS_THRESHOLD
): FraudSavingsMetrics {
  const fraudNotifs = notifications.filter(
    (n) => n.type === 'fraud_alert' || n.type === 'order_hold' || n.successRate < threshold
  );
  const prevented = fraudNotifs.filter((n) => n.status !== 'approved');
  const approved = fraudNotifs.filter((n) => n.status === 'approved');
  const cancelledOrders = orders.filter((o) => o.status === 'cancelled');

  // Include both prevented holds and cancelled high-risk orders without double counting
  const totalPrevented = prevented.length;
  const avgRate =
    fraudNotifs.length > 0
      ? Math.round(fraudNotifs.reduce((acc, n) => acc + (n.successRate || 0), 0) / fraudNotifs.length)
      : 0;

  const channelCounts: Record<string, number> = {
    messenger: 0,
    whatsapp: 0,
    instagram: 0,
    comment: 0,
    manual: 0,
  };
  for (const n of fraudNotifs) {
    const ch = n.sourceChannel || 'messenger';
    channelCounts[ch] = (channelCounts[ch] || 0) + 1;
  }

  return {
    flaggedOrdersCount: fraudNotifs.length,
    preventedReturnCount: totalPrevented,
    approvedOverrideCount: approved.length,
    estimatedReturnSavingsBdt: totalPrevented * Math.max(50, returnCostPerParcelBdt),
    averageRiskyRate: avgRate,
    totalOrdersCount: orders.length,
    cancelledOrdersCount: cancelledOrders.length,
    channelCounts,
  };
}

// --- #5 Automated Abandoned Inquiry Follow-up Detector (2–24h) ---

export interface AbandonedCandidate {
  conversationId: string;
  customerId: string;
  customerName: string;
  channel: Channel;
  productRef: string;
  hoursInactive: number;
  reason: 'price_inquiry' | 'pending_order';
  suggestedDraftBn: string;
  suggestedDraftEn: string;
}

export function detectAbandonedConversations(
  conversations: Conversation[],
  messages: Record<string, ChatMessage[]>,
  existingFollowups: FollowUp[],
  nowMs = Date.now(),
  minHours = 2,
  maxHours = 24
): AbandonedCandidate[] {
  const activeNames = new Set(
    existingFollowups
      .filter((f) => f.status === 'pending' || f.status === 'sent')
      .map((f) => f.customerName.trim().toLowerCase())
  );

  const candidates: AbandonedCandidate[] = [];

  for (const conv of conversations) {
    if (conv.status !== 'ai_active') continue;
    if (activeNames.has(conv.customerName.trim().toLowerCase())) continue;

    const updatedMs = Date.parse(conv.updatedAt);
    if (!Number.isFinite(updatedMs)) continue;
    const hoursInactive = Math.max(0, (nowMs - updatedMs) / (1000 * 60 * 60));
    if (hoursInactive < minHours || hoursInactive > maxHours) continue;

    const thread = messages[conv.id] || [];
    const lastCustMsg = [...thread].reverse().find((m) => m.sender === 'customer');
    const intent = conv.intent || lastCustMsg?.detectedIntent || 'price_inquiry';
    const isOrderFollowUp = intent === 'order_collect';
    const productRef =
      lastCustMsg?.text?.slice(0, 80) || conv.lastMessage.slice(0, 80) || 'আমাদের কালেকশন';

    candidates.push({
      conversationId: conv.id,
      customerId: conv.customerId,
      customerName: conv.customerName,
      channel: conv.channel,
      productRef,
      hoursInactive: Math.round(hoursInactive * 10) / 10,
      reason: isOrderFollowUp ? 'pending_order' : 'price_inquiry',
      suggestedDraftBn: `আসসালামু আলাইকুম ${conv.customerName} ভাইয়া/আপু, আপনি কিছুক্ষণ আগে "${productRef.slice(0, 45)}" নিয়ে জিজ্ঞেস করেছিলেন। স্টক সীমিত থাকায় আজই কনফার্ম করলে দ্রুত কুরিয়ারে পাঠাতে পারবো — অর্ডার কি কনফার্ম করবো?`,
      suggestedDraftEn: `Hi ${conv.customerName}, checking back regarding your inquiry on "${productRef.slice(0, 45)}". Stock is currently available for today's courier dispatch — would you like us to confirm your order?`,
    });
  }

  return candidates;
}

// --- #8 Billing & AI Credit Quota Evaluator ---

export interface TopUpPackage {
  id: string;
  credits: number;
  priceBdt: number;
  labelBn: string;
  labelEn: string;
}

export const PAYG_RATES = {
  bdtPerCredit: 0.5,
  creditsPerBdt: 2,
  minDepositBdt: 100,
  maxDepositBdt: 500_000,
  platformModelRateBdt: 1.5, // Super Admin Platform Modal (AI + Infra)
  platformCreditsPerReply: 3,
  customByokInfraRateBdt: 0.35, // Merchant Custom Modal / BYOK (Platform Infra + Gateway fee only)
  customByokCreditsPerReply: 1,
} as const;

export const TOPUP_PACKAGES: TopUpPackage[] = [
  { id: 'topup_1k', credits: 1000, priceBdt: 500, labelBn: '১,০০০ ক্রেডিট ডিপোজিট', labelEn: '1,000 Credits Deposit' },
  { id: 'topup_4k', credits: 4000, priceBdt: 1900, labelBn: '৪,০০০ ক্রেডিট ডিপোজিট', labelEn: '4,000 Credits Deposit' },
  { id: 'topup_10k', credits: 10000, priceBdt: 4500, labelBn: '১০,০০০ ক্রেডিট ডিপোজিট', labelEn: '10,000 Credits Deposit' },
];

export const PLAN_MONTHLY_QUOTA: Record<SubscriptionPlan, { credits: number; monthlyBdt: number }> = {
  payg: { credits: 2000, monthlyBdt: 0 },
  starter: { credits: 1000, monthlyBdt: 990 },
  growth: { credits: 5000, monthlyBdt: 2490 },
  pro: { credits: 15000, monthlyBdt: 4990 },
};

export interface CustomPaygDepositQuote {
  ok: boolean;
  amountBdt: number;
  credits: number;
  bdtPerCredit: number;
  error?: string;
}

export function evaluateCustomPaygDeposit(rawAmountBdt: number): CustomPaygDepositQuote {
  const cleanAmount = Number.isFinite(rawAmountBdt) ? Math.round(rawAmountBdt) : 0;
  if (cleanAmount < PAYG_RATES.minDepositBdt) {
    return {
      ok: false,
      amountBdt: cleanAmount,
      credits: 0,
      bdtPerCredit: PAYG_RATES.bdtPerCredit,
      error: `Minimum PAYG credit deposit is ৳${PAYG_RATES.minDepositBdt}.`,
    };
  }
  const clamped = Math.min(PAYG_RATES.maxDepositBdt, cleanAmount);
  const credits = Math.round(clamped * PAYG_RATES.creditsPerBdt);
  return {
    ok: true,
    amountBdt: clamped,
    credits,
    bdtPerCredit: PAYG_RATES.bdtPerCredit,
  };
}

export interface BillingQuotaStatus {
  plan: SubscriptionPlan;
  monthlyAllowance: number;
  used: number;
  remaining: number;
  remainingPercent: number;
  lowCreditWarning: boolean;
  exhausted: boolean;
}

export function evaluateBillingQuota(workspace: WorkspaceProfile): BillingQuotaStatus {
  const plan: SubscriptionPlan = workspace.subscriptionPlan || 'payg';
  const monthlyAllowance = PLAN_MONTHLY_QUOTA[plan]?.credits ?? PLAN_MONTHLY_QUOTA.payg.credits;
  const remaining = Math.max(0, Number(workspace.creditsRemaining) || 0);
  const used = Math.max(0, Number(workspace.totalRepliesUsed) || 0);
  const totalPool = Math.max(monthlyAllowance, remaining + used);
  const remainingPercent = totalPool > 0 ? Math.min(100, Math.round((remaining / totalPool) * 100)) : 0;

  return {
    plan,
    monthlyAllowance,
    used,
    remaining,
    remainingPercent,
    lowCreditWarning: remaining <= 200 || remainingPercent <= 15,
    exhausted: remaining <= 0,
  };
}

export interface PaygBillingSummary {
  modelSource: 'platform' | 'custom_byok';
  ratePerReplyBdt: number;
  creditsPerReply: number;
  creditsUsed: number;
  creditsRemaining: number;
  remainingPercent: number;
  lowCreditWarning: boolean;
  exhausted: boolean;
  prepaidWalletBdt: number;
  totalDepositedBdt: number;
  monthToDateSpendBdt: number;
  prepaidAppliedBdt: number;
  estimatedMonthEndDueBdt: number;
  outstandingInvoicesBdt: number;
}

export function evaluatePaygBillingSummary(params: {
  workspace: WorkspaceProfile;
  billingRequests?: BillingTopUpRequest[];
  platformInvoices?: PlatformInvoice[];
  customModelAllowed?: boolean;
}): PaygBillingSummary {
  const { workspace, billingRequests = [], platformInvoices = [], customModelAllowed = true } = params;
  const quota = evaluateBillingQuota(workspace);
  const usingCustomByok = Boolean(workspace.customModelKeyEnabled && customModelAllowed !== false);
  const modelSource: 'platform' | 'custom_byok' = usingCustomByok ? 'custom_byok' : 'platform';
  const ratePerReplyBdt = usingCustomByok
    ? PAYG_RATES.customByokInfraRateBdt
    : Math.max(0.5, Number(workspace.costPerReply) || PAYG_RATES.platformModelRateBdt);
  const creditsPerReply = usingCustomByok
    ? PAYG_RATES.customByokCreditsPerReply
    : PAYG_RATES.platformCreditsPerReply;

  const totalDepositedBdt = billingRequests
    .filter((r) => r.status === 'completed')
    .reduce((sum, r) => sum + (Number(r.amountBdt) || 0), 0);

  const computedSpendBdt = Math.round(quota.used * ratePerReplyBdt);
  const monthToDateSpendBdt = Number.isFinite(Number(workspace.monthToDateSpendBdt))
    ? Math.max(0, Math.round(Number(workspace.monthToDateSpendBdt)))
    : computedSpendBdt;

  const creditValueBdt = Math.round(quota.remaining * PAYG_RATES.bdtPerCredit);
  const prepaidWalletBdt = Number.isFinite(Number(workspace.prepaidBalanceBdt))
    ? Math.max(0, Math.round(Number(workspace.prepaidBalanceBdt)))
    : creditValueBdt;

  const outstandingInvoicesBdt = platformInvoices
    .filter(
      (inv) =>
        inv.status !== 'paid' &&
        (inv.adminId === workspace.ownerId ||
          inv.businessName.trim().toLowerCase() === workspace.businessName.trim().toLowerCase())
    )
    .reduce((sum, inv) => sum + (Number(inv.totalBdt) || 0), 0);

  const prepaidAppliedBdt = Math.min(monthToDateSpendBdt, prepaidWalletBdt);
  const estimatedMonthEndDueBdt = Math.max(0, monthToDateSpendBdt - prepaidAppliedBdt);

  return {
    modelSource,
    ratePerReplyBdt,
    creditsPerReply,
    creditsUsed: quota.used,
    creditsRemaining: quota.remaining,
    remainingPercent: quota.remainingPercent,
    lowCreditWarning: quota.lowCreditWarning,
    exhausted: quota.exhausted,
    prepaidWalletBdt,
    totalDepositedBdt,
    monthToDateSpendBdt,
    prepaidAppliedBdt,
    estimatedMonthEndDueBdt,
    outstandingInvoicesBdt,
  };
}

// --- #7 4x6" Thermal Label SVG Barcode Pattern ---

export interface BarcodeBar {
  x: number;
  w: number;
}

export function generateBarcodeBars(code: string): { bars: BarcodeBar[]; totalWidth: number } {
  const clean = (code || 'AIPRAKTOR').trim().toUpperCase();
  const bars: BarcodeBar[] = [];
  let cursor = 0;

  const pushModule = (dark: boolean, width: number) => {
    if (dark) bars.push({ x: cursor, w: width });
    cursor += width;
  };

  // Start guard
  pushModule(true, 3);
  pushModule(false, 2);
  pushModule(true, 1.5);
  pushModule(false, 3);

  for (let i = 0; i < clean.length; i++) {
    const charCode = clean.charCodeAt(i);
    for (let bit = 0; bit < 5; bit++) {
      const dark = bit % 2 === 0;
      const weight = ((charCode >> bit) & 1) === 1 ? 3.2 : 1.4;
      pushModule(dark, weight);
    }
    pushModule(false, 1.6);
  }

  // Stop guard
  pushModule(true, 1.5);
  pushModule(false, 2);
  pushModule(true, 3);

  return { bars, totalWidth: Math.ceil(cursor) };
}

// --- #2 bKash / Nagad Advance Payment & SMS Helpers ---

export interface PaymentVerificationInput {
  provider: Exclude<BillingPaymentProvider, 'sandbox'>;
  trxId: string;
  amount: number;
  testMode?: boolean;
}

export interface PaymentVerificationOutput {
  ok: boolean;
  verified: boolean;
  provider: Exclude<BillingPaymentProvider, 'sandbox'>;
  trxId: string;
  amount: number;
  mode: 'test' | 'live';
  messageBn: string;
  messageEn: string;
}

export function evaluateTestPaymentVerification(
  input: PaymentVerificationInput
): PaymentVerificationOutput {
  const provider: Exclude<BillingPaymentProvider, 'sandbox'> =
    input.provider === 'nagad' ? 'nagad' : input.provider === 'cash' ? 'cash' : 'bkash';
  const trxId = (input.trxId || '').trim().toUpperCase();
  const amount = Math.max(0, Number(input.amount) || 0);
  const label = provider === 'bkash' ? 'bKash' : provider === 'nagad' ? 'Nagad' : 'Cash';
  const minLen = provider === 'cash' ? 4 : 6;

  if (trxId.length < minLen || !/^[A-Z0-9_-]{4,32}$/.test(trxId)) {
    return {
      ok: false,
      verified: false,
      provider,
      trxId,
      amount,
      mode: 'test',
      messageBn:
        provider === 'cash'
          ? 'ক্যাশ ভাউচার / রসিদ নম্বর সঠিক নয় (কমপক্ষে ৪ অক্ষর দিন, যেমন CASH-1042)।'
          : `${label} TrxID সঠিক নয় (কমপক্ষে ৬ অক্ষরের অক্ষর/সংখ্যা দিন)।`,
      messageEn:
        provider === 'cash'
          ? 'Invalid Cash receipt/voucher code (use 4–32 alphanumeric characters, e.g. CASH-1042).'
          : `Invalid ${label} TrxID format (must be 6–32 alphanumeric characters).`,
    };
  }

  if (trxId.includes('FAIL') || trxId.includes('INVALID') || trxId.includes('FAKE')) {
    return {
      ok: true,
      verified: false,
      provider,
      trxId,
      amount,
      mode: 'test',
      messageBn: `টেস্ট মোড: ${label} পেমেন্ট (${trxId}) যাচাই সফল হয়নি।`,
      messageEn: `Test mode: ${label} payment (${trxId}) failed verification.`,
    };
  }

  if (amount <= 0) {
    return {
      ok: false,
      verified: false,
      provider,
      trxId,
      amount,
      mode: 'test',
      messageBn: 'টাকার পরিমাণ ০-এর বেশি হতে হবে।',
      messageEn: 'Payment amount must be greater than 0.',
    };
  }

  return {
    ok: true,
    verified: true,
    provider,
    trxId,
    amount,
    mode: 'test',
    messageBn:
      provider === 'cash'
        ? `ক্যাশ পেমেন্ট ৳${amount} (রসিদ: ${trxId}) রেকর্ড ও যাচাই হয়েছে।`
        : `টেস্ট কনফিগারেশন: ${label} ৳${amount} (${trxId}) সফলভাবে যাচাই হয়েছে।`,
    messageEn:
      provider === 'cash'
        ? `Cash payment ৳${amount} (Receipt: ${trxId}) verified cleanly.`
        : `Test mode: ${label} ৳${amount} (${trxId}) verified cleanly.`,
  };
}

function interpolateSmsTemplate(template: string, vars: Record<string, string>): string {
  return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (match, key) =>
    Object.prototype.hasOwnProperty.call(vars, key) ? vars[key] : match
  );
}

export function buildSmsMessage(params: {
  businessName: string;
  customerName: string;
  orderNumber: string;
  trackingId?: string;
  courierProvider?: string;
  totalAmount?: number;
  template: 'order_confirmed' | 'courier_booked' | 'advance_request';
  lang?: 'bn' | 'en';
  customTemplates?: {
    smsConfirmedTemplate?: string;
    smsCourierTemplate?: string;
  };
}): string {
  const biz = params.businessName || 'RUcommerce Shop';
  const name = params.customerName || 'Customer';
  const vars: Record<string, string> = {
    businessName: biz,
    customerName: name,
    orderNumber: params.orderNumber || 'ORD',
    trackingId: params.trackingId || 'Pending',
    courierProvider: String(params.courierProvider || 'Courier').toUpperCase(),
    totalAmount: String(params.totalAmount ?? 0),
  };

  if (params.template === 'order_confirmed' && params.customTemplates?.smsConfirmedTemplate?.trim()) {
    return interpolateSmsTemplate(params.customTemplates.smsConfirmedTemplate.trim(), vars);
  }
  if (params.template === 'courier_booked' && params.customTemplates?.smsCourierTemplate?.trim()) {
    return interpolateSmsTemplate(params.customTemplates.smsCourierTemplate.trim(), vars);
  }

  if (params.lang === 'en') {
    if (params.template === 'courier_booked') {
      return `${biz}: Hi ${name}, Order ${params.orderNumber} booked with ${String(params.courierProvider || 'Courier').toUpperCase()}. Tracking: ${params.trackingId || 'Pending'}.`;
    }
    if (params.template === 'advance_request') {
      return `${biz}: Hi ${name}, please send advance delivery charge via bKash/Nagad to confirm Order ${params.orderNumber}.`;
    }
    return `${biz}: Thank you ${name}! Your Order ${params.orderNumber} (৳${params.totalAmount ?? 0}) is confirmed.`;
  }

  if (params.template === 'courier_booked') {
    return `${biz}: প্রিয় ${name}, আপনার অর্ডার ${params.orderNumber} (${String(params.courierProvider || 'Courier').toUpperCase()}) কুরিয়ারে বুক হয়েছে। ট্র্যাকিং: ${params.trackingId || 'Pending'}।`;
  }
  if (params.template === 'advance_request') {
    return `${biz}: প্রিয় ${name}, আপনার অর্ডার ${params.orderNumber} কনফার্ম করতে অনুগ্রহ করে অগ্রিম ডেলিভারি চার্জ bKash/Nagad-এ পাঠিয়ে TrxID দিন।`;
  }
  return `${biz}: ধন্যবাদ ${name}! আপনার অর্ডার ${params.orderNumber} (মোট ৳${params.totalAmount ?? 0}) কনফার্ম হয়েছে।`;
}
