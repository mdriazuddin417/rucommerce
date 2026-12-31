import type {
  CommentTrigger,
  FraudBlacklistEntry,
  MerchantAdmin,
  Order,
  PlatformInvoice,
  Product,
  SubscriptionPlan,
  TenantGatewayUsage,
} from '../types';
import {
  PLAN_MONTHLY_QUOTA,
  generateBarcodeBars,
  toUtf8BomCsv,
} from './commerceExtensions';
import {
  type FraudCheckResult,
  classifyRiskLevel,
  normalizeBdPhone,
} from './fraudCheck';

// --- #1 Print: Deterministic QR Matrix, COD Due Calculation & Self-Contained HTML Receipt ---

export function computeCodDueAmount(order: Order, advanceDefaultBdt = 100): number {
  const total = Math.max(0, Number(order.totalAmount) || 0);
  if (order.advancePaymentStatus === 'verified') {
    const advanceDeducted = Math.min(
      total,
      Math.max(0, Number(order.deliveryCharge) || advanceDefaultBdt)
    );
    return Math.max(0, total - advanceDeducted);
  }
  return total;
}

export function buildDeterministicQrMatrix(payload: string, size = 21): boolean[][] {
  const n = Math.max(17, size);
  const grid: boolean[][] = Array.from({ length: n }, () => Array(n).fill(false));

  const placeFinder = (top: number, left: number) => {
    for (let r = 0; r < 7; r++) {
      for (let c = 0; c < 7; c++) {
        const isBorder = r === 0 || r === 6 || c === 0 || c === 6;
        const isInner = r >= 2 && r <= 4 && c >= 2 && c <= 4;
        grid[top + r][left + c] = isBorder || isInner;
      }
    }
  };

  placeFinder(0, 0);
  placeFinder(0, n - 7);
  placeFinder(n - 7, 0);

  // Timing strips
  for (let i = 8; i < n - 8; i++) {
    grid[6][i] = i % 2 === 0;
    grid[i][6] = i % 2 === 0;
  }

  // Deterministic pseudo-data modules seeded by payload
  const seedText = payload || 'AIPRAKTOR';
  let hash = 2166136261;
  for (let i = 0; i < seedText.length; i++) {
    hash ^= seedText.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }

  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      const inTopLeft = r < 8 && c < 8;
      const inTopRight = r < 8 && c >= n - 8;
      const inBottomLeft = r >= n - 8 && c < 8;
      const inTiming = r === 6 || c === 6;
      if (inTopLeft || inTopRight || inBottomLeft || inTiming) continue;
      hash ^= (r * 31 + c * 17) & 0xff;
      hash = Math.imul(hash, 16777619);
      grid[r][c] = ((hash >>> 3) & 1) === 1;
    }
  }

  return grid;
}

function escapeHtml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function buildPrintableDocumentsHtml(params: {
  orders: Order[];
  businessName: string;
  mode: 'thermal_label' | 'packing_slip' | 'a4_invoice';
}): string {
  const { orders, businessName, mode } = params;
  const pages = orders
    .map((order) => {
      const codDue = computeCodDueAmount(order);
      const barcode = generateBarcodeBars(order.trackingId || order.orderNumber);
      const barsSvg = barcode.bars
        .map((b) => `<rect x="${b.x}" y="0" width="${b.w}" height="32" fill="#0f172a" />`)
        .join('');
      const qr = buildDeterministicQrMatrix(
        `${order.orderNumber}|${order.trackingId || 'COD'}|${codDue}`,
        21
      );
      const qrCells = qr
        .flatMap((row, r) =>
          row.map((on, c) =>
            on ? `<rect x="${c * 3}" y="${r * 3}" width="3" height="3" fill="#0f172a" />` : ''
          )
        )
        .join('');

      if (mode === 'thermal_label') {
        return `
        <section class="doc-page thermal">
          <div class="row between border-b">
            <div>
              <strong>${escapeHtml(businessName)}</strong>
              <div class="muted">Courier: ${escapeHtml(order.courierProvider.toUpperCase())}</div>
            </div>
            <div class="right">
              <div class="mono">${escapeHtml(order.orderNumber)}</div>
              <div class="badge">${codDue > 0 ? `COD ৳${codDue}` : 'PREPAID'}</div>
            </div>
          </div>
          <div class="box">
            <div class="label">SHIP TO</div>
            <div class="title">${escapeHtml(order.customerName)}</div>
            <div class="mono">${escapeHtml(order.phone)}</div>
            <div>${escapeHtml(order.address)}</div>
          </div>
          <div class="box">
            <div class="label">ITEMS</div>
            <div>${escapeHtml(order.itemsSummary)} (Qty: ${order.quantity})</div>
          </div>
          <div class="row between" style="align-items:center;margin-top:8px;">
            <svg viewBox="0 0 ${barcode.totalWidth} 32" width="175" height="38">${barsSvg}</svg>
            <svg viewBox="0 0 ${qr.length * 3} ${qr.length * 3}" width="56" height="56">${qrCells}</svg>
          </div>
        </section>`;
      }

      if (mode === 'packing_slip') {
        return `
        <section class="doc-page a4">
          <div class="row between border-b">
            <div><h2>PACKING SLIP</h2><div class="muted">${escapeHtml(businessName)}</div></div>
            <div class="right mono">Order: ${escapeHtml(order.orderNumber)}</div>
          </div>
          <p><strong>Recipient:</strong> ${escapeHtml(order.customerName)} · ${escapeHtml(order.phone)}</p>
          <p><strong>Address:</strong> ${escapeHtml(order.address)}</p>
          <table>
            <thead><tr><th>Item Description</th><th>Qty</th><th>Check</th></tr></thead>
            <tbody>
              <tr><td>${escapeHtml(order.itemsSummary)}</td><td class="mono">${order.quantity}</td><td>[ ] Packed</td></tr>
            </tbody>
          </table>
          <p class="muted">Courier: ${escapeHtml(order.courierProvider.toUpperCase())} · Tracking: ${escapeHtml(order.trackingId || 'Pending')}</p>
        </section>`;
      }

      return `
      <section class="doc-page a4">
        <div class="row between border-b">
          <div><h2>TAX / ORDER INVOICE</h2><div>${escapeHtml(businessName)}</div></div>
          <div class="right mono">
            <div>Invoice #${escapeHtml(order.orderNumber)}</div>
            <div>${escapeHtml(order.createdAt.slice(0, 10))}</div>
          </div>
        </div>
        <p><strong>Bill To:</strong> ${escapeHtml(order.customerName)} · ${escapeHtml(order.phone)}<br/>${escapeHtml(order.address)}</p>
        <table>
          <thead><tr><th>Item</th><th>Qty</th><th>Subtotal</th><th>Delivery</th><th>Total</th></tr></thead>
          <tbody>
            <tr>
              <td>${escapeHtml(order.itemsSummary)}</td>
              <td class="mono">${order.quantity}</td>
              <td class="mono">৳${order.subtotal}</td>
              <td class="mono">৳${order.deliveryCharge}</td>
              <td class="mono"><strong>৳${order.totalAmount}</strong></td>
            </tr>
          </tbody>
        </table>
        <p class="right"><strong>COD Receivable on Delivery: ৳${codDue}</strong></p>
      </section>`;
    })
    .join('\n');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(businessName)} — Print Batch</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; color: #0f172a; margin: 16px; }
    .doc-page { border: 1px solid #cbd5e1; padding: 16px; margin-bottom: 18px; page-break-after: always; }
    .doc-page.thermal { max-width: 340px; font-size: 12px; }
    .doc-page.a4 { max-width: 720px; font-size: 13px; }
    .row { display: flex; gap: 12px; }
    .between { justify-content: space-between; }
    .border-b { border-bottom: 1px solid #cbd5e1; padding-bottom: 8px; margin-bottom: 10px; }
    .box { border: 1px solid #e2e8f0; padding: 8px; margin-top: 8px; border-radius: 4px; }
    .label { font-size: 10px; color: #64748b; font-weight: 700; }
    .title { font-size: 15px; font-weight: 700; }
    .muted { font-size: 11px; color: #475569; }
    .mono { font-family: monospace; }
    .right { text-align: right; }
    .badge { display: inline-block; background: #0f172a; color: #fff; padding: 2px 6px; font-weight: 700; font-size: 11px; border-radius: 3px; }
    table { width: 100%; border-collapse: collapse; margin: 12px 0; }
    th, td { border: 1px solid #cbd5e1; padding: 6px 8px; text-align: left; }
    th { background: #f8fafc; }
    @media print { .doc-page:last-child { page-break-after: auto; } body { margin: 0; } }
  </style>
</head>
<body>${pages}</body>
</html>`;
}

// --- #2 Accounting, COD Reconciliation & Profit Dashboard ---

export interface OrderAccountingRow {
  orderId: string;
  orderNumber: string;
  customerName: string;
  status: Order['status'];
  paymentMethod: Order['paymentMethod'];
  codSettlementStatus: 'pending' | 'settled' | 'rto_deducted';
  revenue: number;
  cogs: number;
  courierFee: number;
  gatewayFee: number;
  rtoPenalty: number;
  netProfit: number;
  marginPct: number;
  codPendingAmount: number;
  codSettledAmount: number;
  createdAt: string;
}

export interface AccountingDashboardSummary {
  grossSalesBdt: number;
  recognizedRevenueBdt: number;
  totalCogsBdt: number;
  totalCourierFeesBdt: number;
  totalGatewayFeesBdt: number;
  rtoLossBdt: number;
  codPendingBdt: number;
  codSettledBdt: number;
  netProfitBdt: number;
  profitMarginPct: number;
  settledCount: number;
  pendingCodCount: number;
  rtoCount: number;
  rows: OrderAccountingRow[];
}

export function estimateDefaultGatewayFee(order: Order): number {
  if (typeof order.gatewayFee === 'number' && Number.isFinite(order.gatewayFee)) {
    return Math.max(0, Math.round(order.gatewayFee));
  }
  const total = Math.max(0, Number(order.totalAmount) || 0);
  if (order.paymentMethod === 'bkash') {
    return Math.round(total * 0.015);
  }
  if (order.paymentMethod === 'nagad') {
    return Math.round(total * 0.014);
  }
  // Standard 1% COD cash-handling fee on COD orders
  return Math.round(total * 0.01);
}

export function estimateDefaultCourierFee(order: Order): number {
  if (typeof order.courierFee === 'number' && Number.isFinite(order.courierFee)) {
    return Math.max(0, Math.round(order.courierFee));
  }
  return Math.max(0, Number(order.deliveryCharge) || 0);
}

export function calculateOrderAccounting(
  order: Order,
  product?: Product
): OrderAccountingRow {
  const quantity = Math.max(1, Number(order.quantity) || 1);
  const totalAmount = Math.max(0, Number(order.totalAmount) || 0);
  const subtotal = Math.max(0, Number(order.subtotal) || 0);
  const unitCost =
    typeof product?.costPrice === 'number' && Number.isFinite(product.costPrice)
      ? Math.max(0, product.costPrice)
      : Math.round((subtotal / quantity) * 0.62);
  const cogs = unitCost * quantity;
  const courierFee = estimateDefaultCourierFee(order);
  const gatewayFee = estimateDefaultGatewayFee(order);

  const settlementStatus: 'pending' | 'settled' | 'rto_deducted' =
    order.codSettlementStatus ||
    (order.status === 'cancelled'
      ? 'rto_deducted'
      : order.status === 'delivered'
        ? 'settled'
        : 'pending');

  const isCancelledOrRto = order.status === 'cancelled' || settlementStatus === 'rto_deducted';
  const revenue = isCancelledOrRto ? 0 : totalAmount;
  const recognizedCogs = isCancelledOrRto ? 0 : cogs;
  const recognizedGateway = isCancelledOrRto ? 0 : gatewayFee;
  const rtoPenalty = isCancelledOrRto ? courierFee : 0;
  const recognizedCourier = isCancelledOrRto ? 0 : courierFee;

  const netProfit = isCancelledOrRto
    ? -rtoPenalty
    : revenue - recognizedCogs - recognizedCourier - recognizedGateway;

  const marginPct = revenue > 0 ? Math.round((netProfit / revenue) * 1000) / 10 : 0;
  const codDue = computeCodDueAmount(order);
  const codPendingAmount = !isCancelledOrRto && settlementStatus === 'pending' ? codDue : 0;
  const codSettledAmount = !isCancelledOrRto && settlementStatus === 'settled' ? totalAmount : 0;

  return {
    orderId: order.id,
    orderNumber: order.orderNumber,
    customerName: order.customerName,
    status: order.status,
    paymentMethod: order.paymentMethod,
    codSettlementStatus: settlementStatus,
    revenue,
    cogs: recognizedCogs,
    courierFee: recognizedCourier,
    gatewayFee: recognizedGateway,
    rtoPenalty,
    netProfit,
    marginPct,
    codPendingAmount,
    codSettledAmount,
    createdAt: order.createdAt,
  };
}

export function summarizeAccountingDashboard(
  orders: Order[],
  products: Product[]
): AccountingDashboardSummary {
  const productMap = new Map(products.map((p) => [p.id, p]));
  const rows = orders.map((order) => calculateOrderAccounting(order, productMap.get(order.productId)));

  let grossSalesBdt = 0;
  let recognizedRevenueBdt = 0;
  let totalCogsBdt = 0;
  let totalCourierFeesBdt = 0;
  let totalGatewayFeesBdt = 0;
  let rtoLossBdt = 0;
  let codPendingBdt = 0;
  let codSettledBdt = 0;
  let netProfitBdt = 0;
  let settledCount = 0;
  let pendingCodCount = 0;
  let rtoCount = 0;

  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const orig = orders[i];
    grossSalesBdt += Math.max(0, Number(orig.totalAmount) || 0);
    recognizedRevenueBdt += r.revenue;
    totalCogsBdt += r.cogs;
    totalCourierFeesBdt += r.courierFee;
    totalGatewayFeesBdt += r.gatewayFee;
    rtoLossBdt += r.rtoPenalty;
    codPendingBdt += r.codPendingAmount;
    codSettledBdt += r.codSettledAmount;
    netProfitBdt += r.netProfit;

    if (r.codSettlementStatus === 'settled') settledCount += 1;
    else if (r.codSettlementStatus === 'rto_deducted') rtoCount += 1;
    else pendingCodCount += 1;
  }

  const profitMarginPct =
    recognizedRevenueBdt > 0 ? Math.round((netProfitBdt / recognizedRevenueBdt) * 1000) / 10 : 0;

  return {
    grossSalesBdt,
    recognizedRevenueBdt,
    totalCogsBdt,
    totalCourierFeesBdt,
    totalGatewayFeesBdt,
    rtoLossBdt,
    codPendingBdt,
    codSettledBdt,
    netProfitBdt,
    profitMarginPct,
    settledCount,
    pendingCodCount,
    rtoCount,
    rows,
  };
}

export function buildAccountingCsv(rows: OrderAccountingRow[]): string {
  const headers = [
    'Order Number',
    'Customer Name',
    'Order Status',
    'Payment Method',
    'COD Settlement',
    'Revenue (BDT)',
    'COGS (BDT)',
    'Courier Fee (BDT)',
    'Gateway Fee (BDT)',
    'RTO Loss (BDT)',
    'Net Profit (BDT)',
    'Margin (%)',
    'Created At',
  ];
  const body = rows.map((r) => [
    r.orderNumber,
    r.customerName,
    r.status,
    r.paymentMethod,
    r.codSettlementStatus,
    r.revenue,
    r.cogs,
    r.courierFee,
    r.gatewayFee,
    r.rtoPenalty,
    r.netProfit,
    r.marginPct,
    r.createdAt,
  ]);
  return toUtf8BomCsv(headers, body);
}

// --- #3 Product-Level Comment-to-DM Keyword Matching ---

export interface CommentTriggerMatch {
  matched: boolean;
  trigger?: CommentTrigger;
  product?: Product;
  matchedKeyword?: string;
  dmReplyText: string;
  checkoutLink: string;
}

export function parseKeywords(raw: string): string[] {
  return String(raw || '')
    .split(',')
    .map((k) => k.trim().toLowerCase())
    .filter(Boolean);
}

function interpolateTemplate(template: string, vars: Record<string, string>): string {
  return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (match, key) =>
    Object.prototype.hasOwnProperty.call(vars, key) ? vars[key] : match
  );
}

export function matchCommentTrigger(
  input: { text: string; postId?: string },
  triggers: CommentTrigger[],
  products: Product[],
  shopOrigin = 'https://aipraktor.shop'
): CommentTriggerMatch {
  const textLower = String(input.text || '').trim().toLowerCase();
  const postId = String(input.postId || '').trim();
  const activeTriggers = triggers.filter((t) => t.active);

  // Prioritize specific postId rules before wildcard '*' rules
  const ordered = [
    ...activeTriggers.filter((t) => t.postId !== '*' && t.postId.trim() !== ''),
    ...activeTriggers.filter((t) => t.postId === '*' || t.postId.trim() === ''),
  ];

  for (const trig of ordered) {
    const rulePost = (trig.postId || '*').trim();
    if (rulePost !== '*' && postId && rulePost !== postId) {
      continue;
    }
    if (rulePost !== '*' && !postId) {
      continue;
    }

    const keywords = parseKeywords(trig.keywords);
    const hitKw = keywords.find((kw) => textLower.includes(kw));
    if (!hitKw) continue;

    const product = products.find((p) => p.id === trig.productId);
    const baseCheckout =
      trig.checkoutUrl?.trim() ||
      `${shopOrigin.replace(/\/$/, '')}/?checkout=${encodeURIComponent(trig.productId)}`;

    const vars: Record<string, string> = {
      productName: product?.name || trig.productName || 'Product',
      price: String(product?.price ?? 0),
      stock: String(product?.stock ?? 0),
      sku: product?.sku || '',
      checkoutLink: baseCheckout,
    };

    const defaultTemplate =
      'আসসালামু আলাইকুম! {productName} এর দাম মাত্র ৳{price} (স্টকে আছে {stock}টি)। সরাসরি অর্ডার করতে এখানে ক্লিক করুন: {checkoutLink}';
    const dmReplyText = interpolateTemplate(trig.dmTemplate?.trim() || defaultTemplate, vars);

    return {
      matched: true,
      trigger: trig,
      product,
      matchedKeyword: hitKw,
      dmReplyText,
      checkoutLink: baseCheckout,
    };
  }

  return {
    matched: false,
    dmReplyText: '',
    checkoutLink: '',
  };
}

// --- #4 Subscription Billing & VAT Invoices ---

export interface SaasInvoiceTotals {
  baseAmountBdt: number;
  vatAmountBdt: number;
  totalBdt: number;
  vatRate: number;
}

export function calculateSaasInvoiceTotals(
  plan: SubscriptionPlan,
  vatRate = 0.15,
  customBaseBdt?: number
): SaasInvoiceTotals {
  const defaultBase =
    typeof customBaseBdt === 'number' && Number.isFinite(customBaseBdt)
      ? Math.max(0, Math.round(customBaseBdt))
      : plan === 'payg'
        ? 1500
        : PLAN_MONTHLY_QUOTA[plan]?.monthlyBdt ?? PLAN_MONTHLY_QUOTA.growth.monthlyBdt;
  const safeRate = Math.max(0, Math.min(0.5, Number(vatRate) || 0));
  const vatAmountBdt = Math.round(defaultBase * safeRate);
  return {
    baseAmountBdt: defaultBase,
    vatAmountBdt,
    totalBdt: defaultBase + vatAmountBdt,
    vatRate: safeRate,
  };
}

export function calculatePaygMonthEndInvoiceTotals(params: {
  meteredSpendBdt: number;
  prepaidAppliedBdt?: number;
  vatRate?: number;
}): SaasInvoiceTotals & { meteredSpendBdt: number; prepaidAppliedBdt: number } {
  const meteredSpendBdt = Math.max(0, Math.round(Number(params.meteredSpendBdt) || 0));
  const rawPrepaid = Math.max(0, Math.round(Number(params.prepaidAppliedBdt) || 0));
  const prepaidAppliedBdt = Math.min(meteredSpendBdt, rawPrepaid);
  const netBaseBdt = Math.max(0, meteredSpendBdt - prepaidAppliedBdt);
  const totals = calculateSaasInvoiceTotals('payg', params.vatRate ?? 0.15, netBaseBdt);
  return {
    ...totals,
    meteredSpendBdt,
    prepaidAppliedBdt,
  };
}

export function evaluateOverdueBilling(
  admins: MerchantAdmin[],
  invoices: PlatformInvoice[],
  nowIso = new Date().toISOString()
): {
  overdueAdminIds: string[];
  overdueInvoiceIds: string[];
  updatedAdmins: MerchantAdmin[];
  updatedInvoices: PlatformInvoice[];
} {
  const nowMs = Date.parse(nowIso);
  const overdueInvoiceIds: string[] = [];
  const overdueAdminSet = new Set<string>();

  const updatedInvoices = invoices.map((inv) => {
    if (inv.status === 'paid') return inv;
    const dueMs = Date.parse(inv.dueDate);
    if (Number.isFinite(dueMs) && Number.isFinite(nowMs) && dueMs < nowMs) {
      overdueInvoiceIds.push(inv.id);
      overdueAdminSet.add(inv.adminId);
      if (inv.status !== 'overdue') {
        return { ...inv, status: 'overdue' as const, updatedAt: nowIso };
      }
    }
    return inv;
  });

  const overdueAdminIds: string[] = [];
  const updatedAdmins = admins.map((admin) => {
    const dueMs = admin.nextBillingDate ? Date.parse(admin.nextBillingDate) : NaN;
    const isAdminPastDue =
      overdueAdminSet.has(admin.id) ||
      (Number.isFinite(dueMs) && Number.isFinite(nowMs) && dueMs < nowMs && admin.billingStatus !== 'current');
    if (!isAdminPastDue) return admin;
    overdueAdminIds.push(admin.id);
    const shouldSuspend = admin.autoSuspendOverdue !== false;
    return {
      ...admin,
      billingStatus: 'overdue' as const,
      status: shouldSuspend ? ('suspended' as const) : admin.status,
      updatedAt: nowIso,
    };
  });

  return {
    overdueAdminIds,
    overdueInvoiceIds,
    updatedAdmins,
    updatedInvoices,
  };
}

// --- #5 Global Gateway Pool & Margin Analytics ---

export const GATEWAY_UNIT_COSTS_BDT = {
  muthofunPerCall: 1.8,
  bdbulkPerSms: 0.45,
  bdcourierPerCheck: 0.8,
  geminiPerReply: 0.35,
};

export interface TenantMarginRow {
  ownerId: string;
  businessName: string;
  subscriptionPlan: SubscriptionPlan;
  mrrBdt: number;
  muthofunCostBdt: number;
  smsCostBdt: number;
  courierCheckCostBdt: number;
  geminiCostBdt: number;
  totalGatewayCostBdt: number;
  netMarginBdt: number;
  marginPct: number;
}

export interface GatewayPoolAnalyticsSummary {
  totalMrrBdt: number;
  totalGatewayCostBdt: number;
  netPlatformMarginBdt: number;
  platformMarginPct: number;
  totalCalls: number;
  totalSms: number;
  totalCourierChecks: number;
  totalGeminiReplies: number;
  rows: TenantMarginRow[];
}

export function computeGatewayPoolAnalytics(
  usageList: TenantGatewayUsage[]
): GatewayPoolAnalyticsSummary {
  let totalMrrBdt = 0;
  let totalGatewayCostBdt = 0;
  let totalCalls = 0;
  let totalSms = 0;
  let totalCourierChecks = 0;
  let totalGeminiReplies = 0;

  const rows: TenantMarginRow[] = usageList.map((u) => {
    const mrrBdt = Math.max(
      0,
      Number(u.subscriptionMrrBdt) || PLAN_MONTHLY_QUOTA[u.subscriptionPlan]?.monthlyBdt || 0
    );
    const muthofunCostBdt = Math.round(u.muthofunCalls * GATEWAY_UNIT_COSTS_BDT.muthofunPerCall * 100) / 100;
    const smsCostBdt = Math.round(u.bdbulkSmsSent * GATEWAY_UNIT_COSTS_BDT.bdbulkPerSms * 100) / 100;
    const courierCheckCostBdt = Math.round(u.bdcourierChecks * GATEWAY_UNIT_COSTS_BDT.bdcourierPerCheck * 100) / 100;
    const geminiCostBdt = Math.round(u.geminiReplies * GATEWAY_UNIT_COSTS_BDT.geminiPerReply * 100) / 100;
    const tenantCost =
      Math.round((muthofunCostBdt + smsCostBdt + courierCheckCostBdt + geminiCostBdt) * 100) / 100;
    const netMarginBdt = Math.round((mrrBdt - tenantCost) * 100) / 100;
    const marginPct = mrrBdt > 0 ? Math.round((netMarginBdt / mrrBdt) * 1000) / 10 : 0;

    totalMrrBdt += mrrBdt;
    totalGatewayCostBdt += tenantCost;
    totalCalls += u.muthofunCalls;
    totalSms += u.bdbulkSmsSent;
    totalCourierChecks += u.bdcourierChecks;
    totalGeminiReplies += u.geminiReplies;

    return {
      ownerId: u.ownerId,
      businessName: u.businessName,
      subscriptionPlan: u.subscriptionPlan,
      mrrBdt,
      muthofunCostBdt,
      smsCostBdt,
      courierCheckCostBdt,
      geminiCostBdt,
      totalGatewayCostBdt: tenantCost,
      netMarginBdt,
      marginPct,
    };
  });

  const roundedTotalCost = Math.round(totalGatewayCostBdt * 100) / 100;
  const netPlatformMarginBdt = Math.round((totalMrrBdt - roundedTotalCost) * 100) / 100;
  const platformMarginPct =
    totalMrrBdt > 0 ? Math.round((netPlatformMarginBdt / totalMrrBdt) * 1000) / 10 : 0;

  return {
    totalMrrBdt,
    totalGatewayCostBdt: roundedTotalCost,
    netPlatformMarginBdt,
    platformMarginPct,
    totalCalls,
    totalSms,
    totalCourierChecks,
    totalGeminiReplies,
    rows,
  };
}

// --- #7 Cross-Shop Fraud Blacklist Privacy & Risk Override Helpers ---

export function maskBdPhone(raw: string): string {
  const digits = normalizeBdPhone(raw);
  if (digits.length < 7) return '01***00';
  return `${digits.slice(0, 3)}****${digits.slice(-4)}`;
}

// Compact pure-JS SHA-256 so normalized BD phones hash deterministically in both Browser and Node without async WebCrypto divergence
const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

export function sha256HexSync(input: string): string {
  const bytes = new TextEncoder().encode(input);
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000) >>> 0, false);

  const H = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  const W = new Uint32Array(64);
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) W[i] = view.getUint32(offset + i * 4, false);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(W[i - 15], 7) ^ rotr(W[i - 15], 18) ^ (W[i - 15] >>> 3);
      const s1 = rotr(W[i - 2], 17) ^ rotr(W[i - 2], 19) ^ (W[i - 2] >>> 10);
      W[i] = (W[i - 16] + s0 + W[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + W[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }
    H[0] = (H[0] + a) >>> 0;
    H[1] = (H[1] + b) >>> 0;
    H[2] = (H[2] + c) >>> 0;
    H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0;
    H[5] = (H[5] + f) >>> 0;
    H[6] = (H[6] + g) >>> 0;
    H[7] = (H[7] + h) >>> 0;
  }

  return Array.from(H)
    .map((v) => v.toString(16).padStart(8, '0'))
    .join('');
}

export function hashBdPhone(raw: string): string {
  const normalized = normalizeBdPhone(raw);
  return sha256HexSync(`aipraktor-fraud-v1:${normalized}`);
}

export interface BlacklistAugmentedFraudResult extends FraudCheckResult {
  crossShopBlacklisted?: boolean;
  blacklistReason?: string;
  blacklistReports?: number;
}

export function evaluateBlacklistRiskOverride(
  fraudResult: FraudCheckResult,
  blacklistEntry?: FraudBlacklistEntry | null
): BlacklistAugmentedFraudResult {
  if (!blacklistEntry || blacklistEntry.status !== 'active') {
    return fraudResult;
  }
  const cappedRate = Math.min(fraudResult.overallSuccessRate, Math.max(15, 100 - blacklistEntry.riskScore));
  return {
    ...fraudResult,
    overallSuccessRate: cappedRate,
    passesThreshold: false,
    riskLevel: classifyRiskLevel(cappedRate, fraudResult.threshold),
    crossShopBlacklisted: true,
    blacklistReason: blacklistEntry.reason,
    blacklistReports: blacklistEntry.reportCount,
    providerNote: `Cross-Shop Blacklist Alert (${blacklistEntry.reportCount} reports): ${blacklistEntry.reason}`,
  };
}
