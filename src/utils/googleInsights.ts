export type GoogleDateRange = '7d' | '28d' | '90d';

export interface GaPropertySummary {
  propertyId: string;
  displayName: string;
  accountName: string;
}

export interface GaDailyPoint {
  date: string;
  label: string;
  activeUsers: number;
  sessions: number;
  pageViews: number;
  conversions: number;
  revenue: number;
}

export interface GaBreakdownRow {
  name: string;
  activeUsers: number;
  sessions: number;
  pageViews: number;
  avgDurationSec: number;
}

export interface GaReportData {
  propertyId: string;
  range: GoogleDateRange;
  totals: {
    activeUsers: number;
    sessions: number;
    pageViews: number;
    conversions: number;
    revenue: number;
    bounceRate: number;
    avgSessionDurationSec: number;
  };
  daily: GaDailyPoint[];
  channels: GaBreakdownRow[];
  topPages: GaBreakdownRow[];
  devices: GaBreakdownRow[];
  countries: GaBreakdownRow[];
}

export interface GscSiteSummary {
  siteUrl: string;
  permissionLevel: string;
}

export interface GscDailyPoint {
  date: string;
  label: string;
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
}

export interface GscQueryRow {
  key: string;
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
}

export interface GscReportData {
  siteUrl: string;
  range: GoogleDateRange;
  totals: {
    clicks: number;
    impressions: number;
    ctr: number;
    position: number;
  };
  daily: GscDailyPoint[];
  queries: GscQueryRow[];
  pages: GscQueryRow[];
  devices: GscQueryRow[];
  countries: GscQueryRow[];
}

export interface GoogleAiExplanation {
  healthScore: number;
  statusLabel: 'Strong' | 'Needs Attention' | 'Critical';
  executiveSummary: string;
  keyFindings: string[];
  quickWins: Array<{
    priority: 'High' | 'Medium' | 'Low';
    area: 'Traffic' | 'Engagement' | 'SEO' | 'Conversion' | 'Technical';
    problem: string;
    solution: string;
    expectedImpact: string;
  }>;
  seoOpportunities: Array<{
    query: string;
    reason: string;
    action: string;
  }>;
  directAnswer?: string;
}

function toIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function getDateRangeBounds(
  range: GoogleDateRange,
  now: Date = new Date(),
  lagDays = 0
): { startDate: string; endDate: string; days: number } {
  const days = range === '7d' ? 7 : range === '90d' ? 90 : 28;
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() - lagDays);
  const start = new Date(end.getFullYear(), end.getMonth(), end.getDate() - (days - 1));
  return {
    startDate: toIsoDate(start),
    endDate: toIsoDate(end),
    days,
  };
}

export function formatShortDate(raw: string): string {
  // Supports YYYYMMDD (GA4) or YYYY-MM-DD (GSC)
  const clean = raw.replace(/-/g, '');
  if (/^\d{8}$/.test(clean)) {
    const y = Number(clean.slice(0, 4));
    const m = Number(clean.slice(4, 6)) - 1;
    const d = Number(clean.slice(6, 8));
    const dt = new Date(y, m, d);
    return dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  }
  return raw;
}

export function formatGaDuration(seconds: number): string {
  const safe = Math.max(0, Math.round(Number(seconds) || 0));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  if (mins === 0) return `${secs}s`;
  return `${mins}m ${secs}s`;
}

export function formatPercent(ratio: number, alreadyPercent = false): string {
  const val = Number(ratio) || 0;
  const pct = alreadyPercent ? val : val * 100;
  return `${pct.toFixed(1)}%`;
}

/**
 * Surfaces SEO queries with meaningful impressions that rank near Page 1/2
 * but suffer low CTR — highest ROI quick wins.
 */
export function findLowCtrOpportunities(queries: GscQueryRow[]): GscQueryRow[] {
  return [...queries]
    .filter((q) => q.impressions >= 20 && q.ctr < 0.035 && q.position >= 3 && q.position <= 25)
    .sort((a, b) => b.impressions - a.impressions)
    .slice(0, 8);
}

/**
 * Compact, PII-free summary sent to Gemini for structured explanation & Q&A.
 */
export function buildAiAnalysisContext(
  ga: GaReportData | null,
  gsc: GscReportData | null,
  range: GoogleDateRange
): Record<string, unknown> {
  return {
    range,
    googleAnalytics: ga
      ? {
          totals: ga.totals,
          topChannels: ga.channels.slice(0, 6),
          topPages: ga.topPages.slice(0, 8),
          devices: ga.devices.slice(0, 4),
          topCountries: ga.countries.slice(0, 5),
        }
      : null,
    googleSearchConsole: gsc
      ? {
          totals: gsc.totals,
          topQueries: gsc.queries.slice(0, 12),
          lowCtrOpportunities: findLowCtrOpportunities(gsc.queries),
          topPages: gsc.pages.slice(0, 8),
          devices: gsc.devices.slice(0, 4),
        }
      : null,
  };
}
