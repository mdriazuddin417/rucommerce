import type { Order, OrderStatus, Product } from '../types';

export type SalesRangeDays = 7 | 14 | 30;
export type SalesSourceChannel = Order['sourceChannel'];

export interface DailySalesPoint {
  dateKey: string;
  label: string;
  revenue: number;
  estimatedProfit: number;
  orders: number;
  cancelledOrders: number;
}

export interface SalesAnalyticsSummary {
  points: DailySalesPoint[];
  totalRevenue: number;
  totalProfit: number;
  totalOrders: number;
  cancelledOrders: number;
  avgOrderValue: number;
  fulfillmentRate: number;
  hasActivity: boolean;
}

export interface ChannelSalesItem {
  channel: SalesSourceChannel;
  labelEn: string;
  labelBn: string;
  revenue: number;
  orders: number;
  sharePct: number;
  color: string;
}

export interface OrderStatusSummaryItem {
  status: OrderStatus;
  labelEn: string;
  labelBn: string;
  count: number;
  revenue: number;
  color: string;
}

const CHANNEL_META: Record<
  SalesSourceChannel,
  { labelEn: string; labelBn: string; color: string }
> = {
  messenger: { labelEn: 'Messenger', labelBn: 'মেসেঞ্জার', color: '#0b57d0' },
  whatsapp: { labelEn: 'WhatsApp', labelBn: 'হোয়াটসঅ্যাপ', color: '#146c2e' },
  instagram: { labelEn: 'Instagram', labelBn: 'ইনস্টাগ্রাম', color: '#b3261e' },
  comment: { labelEn: 'Comments', labelBn: 'কমেন্ট', color: '#ea8600' },
  manual: { labelEn: 'Manual', labelBn: 'ম্যানুয়াল', color: '#5f6368' },
};

const STATUS_META: Record<
  OrderStatus,
  { labelEn: string; labelBn: string; color: string }
> = {
  delivered: { labelEn: 'Delivered', labelBn: 'ডেলিভারড', color: '#146c2e' },
  booked: { labelEn: 'Booked', labelBn: 'বুকড', color: '#0b57d0' },
  confirmed: { labelEn: 'Confirmed', labelBn: 'কনফার্মড', color: '#1a73e8' },
  pending: { labelEn: 'Pending', labelBn: 'পেন্ডিং', color: '#ea8600' },
  cancelled: { labelEn: 'Cancelled', labelBn: 'বাতিল', color: '#b3261e' },
};

const STATUS_ORDER: OrderStatus[] = [
  'delivered',
  'booked',
  'confirmed',
  'pending',
  'cancelled',
];

function toDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatDayLabel(date: Date): string {
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export function estimateOrderProfit(
  order: Order,
  productCostById: Map<string, number>
): number {
  if (order.status === 'cancelled') return 0;
  const qty = Math.max(1, Number(order.quantity) || 1);
  const subtotal = Number(order.subtotal) || 0;
  const unitCost = productCostById.get(order.productId);
  const productCost =
    typeof unitCost === 'number' && Number.isFinite(unitCost) && unitCost >= 0
      ? unitCost * qty
      : subtotal * 0.58;
  const gatewayFee = Number(order.gatewayFee) || 0;
  const courierFee = Number(order.courierFee) || 0;
  return Math.round(subtotal - productCost - gatewayFee - courierFee);
}

export function buildSalesTrendSeries(
  orders: Order[],
  products: Product[],
  rangeDays: SalesRangeDays = 7,
  now: Date = new Date()
): SalesAnalyticsSummary {
  const productCostById = new Map<string, number>();
  for (const product of products) {
    if (typeof product.costPrice === 'number' && Number.isFinite(product.costPrice)) {
      productCostById.set(product.id, product.costPrice);
    }
  }

  const endDay = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const bucketMap = new Map<string, DailySalesPoint>();
  const points: DailySalesPoint[] = [];

  for (let offset = rangeDays - 1; offset >= 0; offset -= 1) {
    const day = new Date(endDay);
    day.setDate(endDay.getDate() - offset);
    const dateKey = toDateKey(day);
    const point: DailySalesPoint = {
      dateKey,
      label: formatDayLabel(day),
      revenue: 0,
      estimatedProfit: 0,
      orders: 0,
      cancelledOrders: 0,
    };
    bucketMap.set(dateKey, point);
    points.push(point);
  }

  let totalRevenue = 0;
  let totalProfit = 0;
  let totalOrders = 0;
  let cancelledOrders = 0;
  let fulfilledOrders = 0;

  for (const order of orders) {
    const parsed = new Date(order.createdAt);
    if (Number.isNaN(parsed.getTime())) continue;
    const key = toDateKey(new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate()));
    const bucket = bucketMap.get(key);
    if (!bucket) continue;

    if (order.status === 'cancelled') {
      bucket.cancelledOrders += 1;
      cancelledOrders += 1;
      continue;
    }

    const rev = Number(order.totalAmount) || 0;
    const profit = estimateOrderProfit(order, productCostById);

    bucket.revenue += rev;
    bucket.estimatedProfit += profit;
    bucket.orders += 1;

    totalRevenue += rev;
    totalProfit += profit;
    totalOrders += 1;
    if (order.status === 'delivered' || order.status === 'booked') {
      fulfilledOrders += 1;
    }
  }

  const avgOrderValue = totalOrders > 0 ? Math.round(totalRevenue / totalOrders) : 0;
  const totalInRange = totalOrders + cancelledOrders;
  const fulfillmentRate =
    totalInRange > 0 ? Math.round((fulfilledOrders / totalInRange) * 100) : 0;

  return {
    points,
    totalRevenue,
    totalProfit,
    totalOrders,
    cancelledOrders,
    avgOrderValue,
    fulfillmentRate,
    hasActivity: totalInRange > 0,
  };
}

export function buildChannelBreakdown(orders: Order[]): ChannelSalesItem[] {
  const map = new Map<SalesSourceChannel, { revenue: number; orders: number }>();
  let totalRevenue = 0;

  for (const order of orders) {
    if (order.status === 'cancelled') continue;
    const ch: SalesSourceChannel = CHANNEL_META[order.sourceChannel]
      ? order.sourceChannel
      : 'manual';
    const current = map.get(ch) || { revenue: 0, orders: 0 };
    const rev = Number(order.totalAmount) || 0;
    current.revenue += rev;
    current.orders += 1;
    map.set(ch, current);
    totalRevenue += rev;
  }

  return Array.from(map.entries())
    .map(([channel, stats]) => {
      const meta = CHANNEL_META[channel];
      return {
        channel,
        labelEn: meta.labelEn,
        labelBn: meta.labelBn,
        revenue: stats.revenue,
        orders: stats.orders,
        sharePct: totalRevenue > 0 ? Math.round((stats.revenue / totalRevenue) * 100) : 0,
        color: meta.color,
      };
    })
    .sort((a, b) => b.revenue - a.revenue);
}

export function buildOrderStatusBreakdown(orders: Order[]): OrderStatusSummaryItem[] {
  const counts = new Map<OrderStatus, { count: number; revenue: number }>();
  for (const status of STATUS_ORDER) {
    counts.set(status, { count: 0, revenue: 0 });
  }

  for (const order of orders) {
    const status: OrderStatus = counts.has(order.status) ? order.status : 'pending';
    const bucket = counts.get(status)!;
    bucket.count += 1;
    bucket.revenue += Number(order.totalAmount) || 0;
  }

  return STATUS_ORDER.map((status) => {
    const meta = STATUS_META[status];
    const stats = counts.get(status)!;
    return {
      status,
      labelEn: meta.labelEn,
      labelBn: meta.labelBn,
      count: stats.count,
      revenue: stats.revenue,
      color: meta.color,
    };
  });
}

export function filterOrdersByRange(
  orders: Order[],
  rangeDays: SalesRangeDays,
  now: Date = new Date()
): Order[] {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  start.setDate(start.getDate() - (rangeDays - 1));
  const startTime = start.getTime();
  const endDay = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
  const endTime = endDay.getTime();

  return orders.filter((order) => {
    const t = new Date(order.createdAt).getTime();
    return Number.isFinite(t) && t >= startTime && t <= endTime;
  });
}
