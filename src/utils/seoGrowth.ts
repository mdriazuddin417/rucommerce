import type { Order, Product } from '../types';
import type { GaBreakdownRow, GscQueryRow } from './googleInsights';

export type VitalRating = 'good' | 'needs-improvement' | 'poor';

export interface CoreWebVitalMetric {
  id: 'LCP' | 'INP' | 'CLS' | 'FCP' | 'TTFB';
  label: string;
  value: number;
  displayValue: string;
  rating: VitalRating;
}

export interface PageSpeedOpportunity {
  id: string;
  title: string;
  description: string;
  displayValue: string;
  score: number | null;
}

export interface PageSpeedResult {
  url: string;
  strategy: 'mobile' | 'desktop';
  fetchedAt: string;
  scores: {
    performance: number;
    seo: number;
    accessibility: number;
    bestPractices: number;
  };
  vitals: CoreWebVitalMetric[];
  opportunities: PageSpeedOpportunity[];
  aiAdvice?: {
    summary: string;
    priorityFixes: Array<{
      issue: string;
      howToFix: string;
      impact: 'High' | 'Medium' | 'Low';
    }>;
  };
}

export interface SiteAuditUrlResult {
  url: string;
  statusCode: number;
  ok: boolean;
  redirected: boolean;
  finalUrl: string;
  responseTimeMs: number;
  title: string;
  titleLength: number;
  metaDescription: string;
  metaDescriptionLength: number;
  h1Count: number;
  h1Text: string;
  hasCanonical: boolean;
  hasOgTitle: boolean;
  hasViewport: boolean;
  issues: string[];
  error?: string;
  gscInspection?: {
    verdict: string;
    coverageState: string;
    indexingState: string;
    lastCrawlTime?: string;
    pageFetchState?: string;
  };
}

export interface AiMetaSuggestionResult {
  query: string;
  url?: string;
  variants: Array<{
    angle: string;
    title: string;
    metaDescription: string;
    estimatedCtrBoost: string;
  }>;
  faqIdeas: Array<{
    question: string;
    answer: string;
  }>;
  suggestedH1: string;
}

export interface KeywordGapResult {
  marketSummary: string;
  gaps: Array<{
    keyword: string;
    intent: 'Buy Now' | 'Compare' | 'Informational' | 'Local';
    priority: 'High' | 'Medium' | 'Low';
    whyMissing: string;
    recommendedPageType: 'Product Page' | 'Category Page' | 'Blog Guide' | 'FAQ Section';
    titleIdea: string;
  }>;
  contentCalendar: Array<{
    week: string;
    topic: string;
    targetKeyword: string;
    goal: string;
  }>;
}

export interface MetricAnomaly {
  id: string;
  source: 'GA4' | 'Search Console' | 'Store Orders';
  metric: string;
  direction: 'drop' | 'spike';
  severity: 'critical' | 'warning' | 'positive';
  percentChange: number;
  recentAverage: number;
  baselineAverage: number;
  latestDate: string;
  message: string;
}

export interface ConversionGapRow {
  key: string;
  matchedProductName?: string;
  matchedProductPrice?: number;
  matchedProductStock?: number;
  trafficValue: number;
  trafficLabel: string;
  orderCount: number;
  estimatedRevenue: number;
  gapLevel: 'high' | 'medium' | 'healthy';
  recommendation: string;
}

export interface WeeklyStoreSummary {
  days: number;
  totalOrders: number;
  nonCancelledOrders: number;
  deliveredOrders: number;
  cancelledOrders: number;
  revenue: number;
  estimatedProfit: number;
  avgOrderValue: number;
  cancelRatePct: number;
  lowStockProducts: Array<{ id: string; name: string; stock: number; price: number }>;
  topProducts: Array<{ name: string; orders: number; revenue: number }>;
  dailyOrders: Array<{ date: string; label: string; orders: number; revenue: number }>;
}

export interface ExecutiveGrowthReport {
  headline: string;
  overallStatus: 'Growing' | 'Steady' | 'At Risk';
  executiveSummary: string;
  wins: string[];
  risksAndDrops: string[];
  nextWeekTargets: Array<{
    metric: string;
    current: string;
    target: string;
    actionPlan: string;
  }>;
  conversionFixList: Array<{
    pageOrProduct: string;
    problem: string;
    fix: string;
  }>;
}

export function validatePublicAuditUrl(rawUrl: string): { ok: boolean; normalizedUrl?: string; reason?: string } {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) {
    return { ok: false, reason: 'Please enter a website URL.' };
  }
  const hasScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed);
  const withProtocol = hasScheme ? trimmed : `https://${trimmed}`;
  let parsed: URL;
  try {
    parsed = new URL(withProtocol);
  } catch {
    return { ok: false, reason: 'Invalid URL format. Example: https://example.com' };
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { ok: false, reason: 'Only HTTP and HTTPS URLs are allowed.' };
  }
  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host === 'metadata.google.internal' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.startsWith('10.') ||
    host.startsWith('192.168.') ||
    host.startsWith('169.254.') ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
    /^\d+\.\d+\.\d+\.\d+$/.test(host)
  ) {
    return { ok: false, reason: 'Private, loopback, or raw IP addresses are not allowed for security.' };
  }
  return { ok: true, normalizedUrl: parsed.toString() };
}

export function formatCoreWebVitalStatus(
  id: CoreWebVitalMetric['id'],
  rawValue: number
): VitalRating {
  const v = Number(rawValue) || 0;
  switch (id) {
    case 'LCP': // ms
      return v <= 2500 ? 'good' : v <= 4000 ? 'needs-improvement' : 'poor';
    case 'INP': // ms
      return v <= 200 ? 'good' : v <= 500 ? 'needs-improvement' : 'poor';
    case 'CLS': // unitless
      return v <= 0.1 ? 'good' : v <= 0.25 ? 'needs-improvement' : 'poor';
    case 'FCP': // ms
      return v <= 1800 ? 'good' : v <= 3000 ? 'needs-improvement' : 'poor';
    case 'TTFB': // ms
      return v <= 800 ? 'good' : v <= 1800 ? 'needs-improvement' : 'poor';
    default:
      return 'needs-improvement';
  }
}

function decodeBasicEntities(text: string): string {
  return text
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripTags(html: string): string {
  return decodeBasicEntities(html.replace(/<[^>]+>/g, ' '));
}

export function extractSeoHtmlSignals(
  html: string,
  url: string,
  statusCode: number
): Pick<
  SiteAuditUrlResult,
  | 'title'
  | 'titleLength'
  | 'metaDescription'
  | 'metaDescriptionLength'
  | 'h1Count'
  | 'h1Text'
  | 'hasCanonical'
  | 'hasOgTitle'
  | 'hasViewport'
  | 'issues'
> {
  const safeHtml = String(html || '');
  const titleMatch = safeHtml.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? stripTags(titleMatch[1]) : '';

  const metaDescRegex =
    /<meta[^>]+(?:name=["']description["'][^>]+content=["']([^"']*)["']|content=["']([^"']*)["'][^>]+name=["']description["'])[^>]*>/i;
  const metaDescMatch = safeHtml.match(metaDescRegex);
  const metaDescription = metaDescMatch
    ? decodeBasicEntities(metaDescMatch[1] || metaDescMatch[2] || '')
    : '';

  const h1Matches = [...safeHtml.matchAll(/<h1[^>]*>([\s\S]*?)<\/h1>/gi)];
  const h1Count = h1Matches.length;
  const h1Text = h1Matches[0] ? stripTags(h1Matches[0][1]) : '';

  const hasCanonical = /<link[^>]+rel=["']canonical["'][^>]*>/i.test(safeHtml);
  const hasOgTitle = /<meta[^>]+property=["']og:title["'][^>]*>/i.test(safeHtml);
  const hasViewport = /<meta[^>]+name=["']viewport["'][^>]*>/i.test(safeHtml);

  const issues: string[] = [];
  if (statusCode >= 400 || statusCode === 0) {
    issues.push(`HTTP ${statusCode || 'ERR'} broken page`);
  } else {
    if (!title) issues.push('Missing <title> tag');
    else if (title.length < 25) issues.push('Title too short (< 25 chars)');
    else if (title.length > 65) issues.push('Title too long (> 65 chars)');

    if (!metaDescription) issues.push('Missing meta description');
    else if (metaDescription.length < 70) issues.push('Meta description too short (< 70 chars)');
    else if (metaDescription.length > 165) issues.push('Meta description too long (> 165 chars)');

    if (h1Count === 0) issues.push('Missing H1 heading');
    else if (h1Count > 1) issues.push(`Multiple H1 tags (${h1Count})`);

    if (!hasCanonical) issues.push('Missing canonical link');
    if (!hasOgTitle) issues.push('Missing OpenGraph og:title');
    if (!hasViewport) issues.push('Missing mobile viewport meta');
  }

  return {
    title,
    titleLength: title.length,
    metaDescription,
    metaDescriptionLength: metaDescription.length,
    h1Count,
    h1Text,
    hasCanonical,
    hasOgTitle,
    hasViewport,
    issues,
  };
}

export function detectMetricAnomalies(
  series: Array<{ date: string; value: number }>,
  source: MetricAnomaly['source'],
  metric: string
): MetricAnomaly[] {
  if (series.length < 6) return [];
  const sorted = [...series].sort((a, b) => a.date.localeCompare(b.date));
  const half = Math.min(7, Math.floor(sorted.length / 2));
  const recentSlice = sorted.slice(-half);
  const priorSlice = sorted.slice(-half * 2, -half);
  if (recentSlice.length === 0 || priorSlice.length === 0) return [];

  const avg = (arr: typeof sorted) =>
    arr.reduce((sum, item) => sum + (Number(item.value) || 0), 0) / arr.length;

  const recentAvg = avg(recentSlice);
  const priorAvg = avg(priorSlice);
  const latestDate = recentSlice[recentSlice.length - 1]?.date || '';

  const anomalies: MetricAnomaly[] = [];
  if (priorAvg <= 0) return anomalies;

  const pct = ((recentAvg - priorAvg) / priorAvg) * 100;
  if (pct <= -25) {
    anomalies.push({
      id: `${source}-${metric}-drop`.toLowerCase().replace(/\s+/g, '-'),
      source,
      metric,
      direction: 'drop',
      severity: pct <= -45 ? 'critical' : 'warning',
      percentChange: Number(pct.toFixed(1)),
      recentAverage: Number(recentAvg.toFixed(1)),
      baselineAverage: Number(priorAvg.toFixed(1)),
      latestDate,
      message: `${metric} dropped ${Math.abs(pct).toFixed(1)}% over the last ${half} days vs prior ${half} days.`,
    });
  } else if (pct >= 40) {
    anomalies.push({
      id: `${source}-${metric}-spike`.toLowerCase().replace(/\s+/g, '-'),
      source,
      metric,
      direction: 'spike',
      severity: 'positive',
      percentChange: Number(pct.toFixed(1)),
      recentAverage: Number(recentAvg.toFixed(1)),
      baselineAverage: Number(priorAvg.toFixed(1)),
      latestDate,
      message: `${metric} surged +${pct.toFixed(1)}% over the last ${half} days vs prior ${half} days.`,
    });
  }
  return anomalies;
}

function tokenizeSlug(input: string): string[] {
  return input
    .toLowerCase()
    .replace(/https?:\/\/[^/]+/g, ' ')
    .replace(/[^a-z0-9\u0980-\u09ff]+/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !['www', 'com', 'product', 'products', 'shop', 'page', 'category', 'the', 'and'].includes(w));
}

function matchProductByPath(pathOrUrl: string, products: Product[]): Product | undefined {
  const pathTokens = new Set(tokenizeSlug(pathOrUrl));
  if (pathTokens.size === 0) return undefined;
  let best: Product | undefined;
  let bestScore = 0;
  for (const p of products) {
    const tokens = tokenizeSlug(`${p.name} ${p.sku || ''} ${p.category || ''}`);
    let score = 0;
    for (const tok of tokens) {
      if (pathTokens.has(tok)) score += 1;
    }
    if (score > bestScore) {
      bestScore = score;
      best = p;
    }
  }
  return bestScore > 0 ? best : undefined;
}

export function computeConversionGaps(
  gaPages: GaBreakdownRow[],
  gscPages: GscQueryRow[],
  products: Product[],
  orders: Order[]
): ConversionGapRow[] {
  const activeOrders = orders.filter((o) => o.status !== 'cancelled');
  const rows: ConversionGapRow[] = [];

  const orderStatsByProductId = new Map<string, { count: number; revenue: number }>();
  for (const ord of activeOrders) {
    if (!ord.productId) continue;
    const prev = orderStatsByProductId.get(ord.productId) || { count: 0, revenue: 0 };
    orderStatsByProductId.set(ord.productId, {
      count: prev.count + Math.max(1, ord.quantity || 1),
      revenue: prev.revenue + (Number(ord.totalAmount) || 0),
    });
  }

  const combined: Array<{ key: string; trafficValue: number; trafficLabel: string }> =
    gaPages.length > 0
      ? gaPages.slice(0, 12).map((p) => ({
          key: p.name,
          trafficValue: p.pageViews || p.sessions,
          trafficLabel: `${(p.pageViews || p.sessions).toLocaleString()} views`,
        }))
      : gscPages.slice(0, 12).map((p) => ({
          key: p.key,
          trafficValue: p.clicks,
          trafficLabel: `${p.clicks.toLocaleString()} clicks`,
        }));

  if (combined.length === 0) {
    // Fallback strictly to real store products & orders when Google isn't connected yet
    for (const p of products.slice(0, 10)) {
      const stat = orderStatsByProductId.get(p.id) || { count: 0, revenue: 0 };
      const gapLevel: ConversionGapRow['gapLevel'] =
        p.stock > 0 && stat.count === 0 ? 'high' : stat.count <= 1 ? 'medium' : 'healthy';
      rows.push({
        key: p.name,
        matchedProductName: p.name,
        matchedProductPrice: p.price,
        matchedProductStock: p.stock,
        trafficValue: p.stock,
        trafficLabel: `${p.stock} in stock`,
        orderCount: stat.count,
        estimatedRevenue: stat.revenue,
        gapLevel,
        recommendation:
          stat.count === 0
            ? 'In stock with zero recorded orders — test sharper photo, offer badge, or Messenger promo.'
            : stat.count <= 1
              ? 'Slow mover — bundle with a bestseller or improve description & pricing clarity.'
              : 'Healthy sales velocity — keep stock replenished and scale SEO/ads.',
      });
    }
    return rows.sort((a, b) => a.orderCount - b.orderCount || b.trafficValue - a.trafficValue);
  }

  for (const item of combined) {
    const matched = matchProductByPath(item.key, products);
    const stat = matched ? orderStatsByProductId.get(matched.id) || { count: 0, revenue: 0 } : { count: 0, revenue: 0 };
    const isHighTraffic = item.trafficValue >= 20;
    const gapLevel: ConversionGapRow['gapLevel'] =
      isHighTraffic && stat.count === 0
        ? 'high'
        : isHighTraffic && stat.count <= 2
          ? 'medium'
          : 'healthy';

    rows.push({
      key: item.key,
      matchedProductName: matched?.name,
      matchedProductPrice: matched?.price,
      matchedProductStock: matched?.stock,
      trafficValue: item.trafficValue,
      trafficLabel: item.trafficLabel,
      orderCount: stat.count,
      estimatedRevenue: stat.revenue,
      gapLevel,
      recommendation:
        gapLevel === 'high'
          ? 'High traffic with zero matched orders — review price, delivery fee clarity, trust badges & CTA.'
          : gapLevel === 'medium'
            ? 'Moderate gap — add customer reviews, size chart, or WhatsApp quick-order button.'
            : 'Healthy alignment between traffic and recorded orders.',
    });
  }

  return rows.sort((a, b) => {
    const rank = { high: 0, medium: 1, healthy: 2 };
    return rank[a.gapLevel] - rank[b.gapLevel] || b.trafficValue - a.trafficValue;
  });
}

function toIsoDay(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function buildWeeklyStoreMetrics(
  orders: Order[],
  products: Product[],
  days = 7,
  now: Date = new Date()
): WeeklyStoreSummary {
  const safeDays = Math.max(1, Math.min(90, Math.round(days)));
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (safeDays - 1));
  const startMs = start.getTime();
  const costMap = new Map<string, number>();
  for (const p of products) {
    if (typeof p.costPrice === 'number' && p.costPrice > 0) {
      costMap.set(p.id, p.costPrice);
    }
  }

  const dailyBuckets = new Map<string, { orders: number; revenue: number }>();
  for (let i = 0; i < safeDays; i++) {
    const dt = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    dailyBuckets.set(toIsoDay(dt), { orders: 0, revenue: 0 });
  }

  let totalOrders = 0;
  let nonCancelledOrders = 0;
  let deliveredOrders = 0;
  let cancelledOrders = 0;
  let revenue = 0;
  let estimatedProfit = 0;
  const productAgg = new Map<string, { name: string; orders: number; revenue: number }>();

  for (const o of orders) {
    const ts = o.createdAt ? Date.parse(o.createdAt) : NaN;
    if (!Number.isFinite(ts) || ts < startMs) continue;
    totalOrders += 1;
    if (o.status === 'cancelled') {
      cancelledOrders += 1;
      continue;
    }
    nonCancelledOrders += 1;
    if (o.status === 'delivered') deliveredOrders += 1;
    const amt = Number(o.totalAmount) || 0;
    const qty = Math.max(1, Number(o.quantity) || 1);
    revenue += amt;
    const unitCost = costMap.get(o.productId);
    const estCost = unitCost ? unitCost * qty : amt * 0.58;
    estimatedProfit += amt - estCost - (Number(o.deliveryCharge) || 0) * 0.1;

    const iso = toIsoDay(new Date(ts));
    const bucket = dailyBuckets.get(iso);
    if (bucket) {
      bucket.orders += 1;
      bucket.revenue += amt;
    }

    const label = o.itemsSummary || 'Product';
    const prevProd = productAgg.get(label) || { name: label, orders: 0, revenue: 0 };
    productAgg.set(label, {
      name: label,
      orders: prevProd.orders + qty,
      revenue: prevProd.revenue + amt,
    });
  }

  const dailyOrders = [...dailyBuckets.entries()].map(([date, val]) => {
    const dt = new Date(`${date}T00:00:00`);
    return {
      date,
      label: dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
      orders: val.orders,
      revenue: Math.round(val.revenue),
    };
  });

  const lowStockProducts = products
    .filter((p) => (Number(p.stock) || 0) <= (p.lowStockThreshold ?? 5))
    .sort((a, b) => (a.stock || 0) - (b.stock || 0))
    .slice(0, 8)
    .map((p) => ({ id: p.id, name: p.name, stock: p.stock || 0, price: p.price || 0 }));

  const topProducts = [...productAgg.values()]
    .sort((a, b) => b.revenue - a.revenue)
    .slice(0, 6);

  return {
    days: safeDays,
    totalOrders,
    nonCancelledOrders,
    deliveredOrders,
    cancelledOrders,
    revenue: Math.round(revenue),
    estimatedProfit: Math.round(estimatedProfit),
    avgOrderValue: nonCancelledOrders > 0 ? Math.round(revenue / nonCancelledOrders) : 0,
    cancelRatePct: totalOrders > 0 ? Number(((cancelledOrders / totalOrders) * 100).toFixed(1)) : 0,
    lowStockProducts,
    topProducts,
    dailyOrders,
  };
}

export function rowsToCsv(headers: string[], rows: Array<Array<string | number>>): string {
  const esc = (v: string | number) => {
    const s = String(v ?? '');
    if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
    return s;
  };
  return [headers.map(esc).join(','), ...rows.map((r) => r.map(esc).join(','))].join('\n');
}
