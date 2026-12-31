import type { Conversation, Order } from '../types';
import type { ChannelIntegrationsMap } from './channels';

export type ChannelFilterMode = 'both' | 'facebook' | 'whatsapp';
export type TrendWeekCount = 4 | 8;

export interface ConnectedChannelFlags {
  facebook: boolean;
  whatsapp: boolean;
  anyConnected: boolean;
}

export interface WeeklyChannelPoint {
  weekKey: string;
  label: string;
  rangeLabel: string;
  fbSales: number;
  waSales: number;
  fbOrders: number;
  waOrders: number;
  fbInquiries: number;
  waInquiries: number;
  totalSales: number;
  totalOrders: number;
  totalInquiries: number;
}

export interface WeeklyChannelSummary {
  points: WeeklyChannelPoint[];
  connected: ConnectedChannelFlags;
  totalSales: number;
  totalOrders: number;
  totalInquiries: number;
  fbSales: number;
  waSales: number;
  fbInquiries: number;
  waInquiries: number;
  conversionRatePct: number;
  salesWowPct: number | null;
  inquiriesWowPct: number | null;
  hasActivity: boolean;
}

export function getConnectedChannelFlags(channels?: ChannelIntegrationsMap): ConnectedChannelFlags {
  const facebook = Boolean(channels?.facebook_page?.enabled || channels?.messenger?.enabled);
  const whatsapp = Boolean(channels?.whatsapp?.enabled);
  return {
    facebook,
    whatsapp,
    anyConnected: facebook || whatsapp,
  };
}

function classifyFacebookOrWhatsApp(
  channel: Order['sourceChannel'] | Conversation['channel']
): 'facebook' | 'whatsapp' | null {
  if (channel === 'messenger' || channel === 'comment') return 'facebook';
  if (channel === 'whatsapp') return 'whatsapp';
  return null;
}

function toLocalDayStart(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function formatShortDate(date: Date): string {
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function toWeekKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function calcWowPct(current: number, previous: number): number | null {
  if (previous <= 0) return current > 0 ? 100 : null;
  return Math.round(((current - previous) / previous) * 100);
}

/**
 * Builds comparative rolling 7-day weekly buckets (oldest → newest)
 * for sales revenue and chat inquiries across Facebook (Messenger + Page comments)
 * and WhatsApp channels.
 */
export function buildWeeklyChannelTrends(input: {
  orders: Order[];
  conversations: Conversation[];
  channels?: ChannelIntegrationsMap;
  filter: ChannelFilterMode;
  connectedOnly?: boolean;
  weeks?: TrendWeekCount;
  now?: Date;
}): WeeklyChannelSummary {
  const weeks = input.weeks ?? 4;
  const now = input.now ?? new Date();
  const connected = getConnectedChannelFlags(input.channels);

  const includeFacebook =
    (input.filter === 'both' || input.filter === 'facebook') &&
    (!input.connectedOnly || connected.facebook);
  const includeWhatsApp =
    (input.filter === 'both' || input.filter === 'whatsapp') &&
    (!input.connectedOnly || connected.whatsapp);

  const todayStart = toLocalDayStart(now);
  const points: WeeklyChannelPoint[] = [];
  const windows: Array<{ startMs: number; endMs: number; point: WeeklyChannelPoint }> = [];

  for (let i = weeks - 1; i >= 0; i -= 1) {
    const endDay = new Date(todayStart);
    endDay.setDate(todayStart.getDate() - i * 7);
    const startDay = new Date(endDay);
    startDay.setDate(endDay.getDate() - 6);

    const endMs = new Date(
      endDay.getFullYear(),
      endDay.getMonth(),
      endDay.getDate(),
      23,
      59,
      59,
      999
    ).getTime();

    const point: WeeklyChannelPoint = {
      weekKey: toWeekKey(startDay),
      label: i === 0 ? 'This Wk' : `${formatShortDate(startDay)}`,
      rangeLabel: `${formatShortDate(startDay)} – ${formatShortDate(endDay)}`,
      fbSales: 0,
      waSales: 0,
      fbOrders: 0,
      waOrders: 0,
      fbInquiries: 0,
      waInquiries: 0,
      totalSales: 0,
      totalOrders: 0,
      totalInquiries: 0,
    };

    points.push(point);
    windows.push({ startMs: startDay.getTime(), endMs, point });
  }

  const findBucket = (iso?: string): WeeklyChannelPoint | null => {
    if (!iso) return null;
    const ts = new Date(iso).getTime();
    if (!Number.isFinite(ts)) return null;
    for (const w of windows) {
      if (ts >= w.startMs && ts <= w.endMs) {
        return w.point;
      }
    }
    return null;
  };

  for (const order of input.orders) {
    if (order.status === 'cancelled') continue;
    const kind = classifyFacebookOrWhatsApp(order.sourceChannel);
    if (!kind) continue;
    if (kind === 'facebook' && !includeFacebook) continue;
    if (kind === 'whatsapp' && !includeWhatsApp) continue;

    const bucket = findBucket(order.createdAt);
    if (!bucket) continue;

    const amount = Math.max(0, Number(order.totalAmount) || 0);
    if (kind === 'facebook') {
      bucket.fbSales += amount;
      bucket.fbOrders += 1;
    } else {
      bucket.waSales += amount;
      bucket.waOrders += 1;
    }
  }

  for (const conv of input.conversations) {
    const kind = classifyFacebookOrWhatsApp(conv.channel);
    if (!kind) continue;
    if (kind === 'facebook' && !includeFacebook) continue;
    if (kind === 'whatsapp' && !includeWhatsApp) continue;

    const bucket = findBucket(conv.createdAt || conv.updatedAt);
    if (!bucket) continue;

    if (kind === 'facebook') {
      bucket.fbInquiries += 1;
    } else {
      bucket.waInquiries += 1;
    }
  }

  let totalSales = 0;
  let totalOrders = 0;
  let totalInquiries = 0;
  let fbSales = 0;
  let waSales = 0;
  let fbInquiries = 0;
  let waInquiries = 0;

  for (const p of points) {
    p.totalSales = p.fbSales + p.waSales;
    p.totalOrders = p.fbOrders + p.waOrders;
    p.totalInquiries = p.fbInquiries + p.waInquiries;

    totalSales += p.totalSales;
    totalOrders += p.totalOrders;
    totalInquiries += p.totalInquiries;
    fbSales += p.fbSales;
    waSales += p.waSales;
    fbInquiries += p.fbInquiries;
    waInquiries += p.waInquiries;
  }

  const latest = points[points.length - 1];
  const prev = points.length >= 2 ? points[points.length - 2] : undefined;

  return {
    points,
    connected,
    totalSales,
    totalOrders,
    totalInquiries,
    fbSales,
    waSales,
    fbInquiries,
    waInquiries,
    conversionRatePct:
      totalInquiries > 0 ? Math.min(100, Math.round((totalOrders / totalInquiries) * 100)) : 0,
    salesWowPct: latest && prev ? calcWowPct(latest.totalSales, prev.totalSales) : null,
    inquiriesWowPct: latest && prev ? calcWowPct(latest.totalInquiries, prev.totalInquiries) : null,
    hasActivity: totalSales > 0 || totalInquiries > 0,
  };
}
