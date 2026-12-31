import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Order, Product } from '../types';
import {
  buildChannelBreakdown,
  buildOrderStatusBreakdown,
  buildSalesTrendSeries,
  estimateOrderProfit,
  filterOrdersByRange,
} from './salesAnalytics';

const sampleProducts: Product[] = [
  {
    id: 'p1',
    ownerId: 'demo',
    sku: 'SKU-1',
    name: 'Kurti',
    category: 'Fashion',
    price: 1450,
    costPrice: 820,
    stock: 10,
    lowStockThreshold: 3,
    sizes: 'M',
    color: 'Green',
    imageUrl: '',
    description: '',
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  },
];

function makeOrder(overrides: Partial<Order> & { id: string; createdAt: string }): Order {
  return {
    ownerId: 'demo',
    orderNumber: `AP-${overrides.id}`,
    customerId: 'c1',
    customerName: 'Customer',
    phone: '01700000000',
    address: 'Dhaka',
    itemsSummary: 'Kurti x 1',
    productId: 'p1',
    quantity: 1,
    subtotal: 1450,
    deliveryCharge: 70,
    totalAmount: 1520,
    status: 'delivered',
    courierProvider: 'steadfast',
    trackingId: 'SF-1',
    paymentMethod: 'cod',
    sourceChannel: 'messenger',
    updatedAt: overrides.createdAt,
    ...overrides,
  };
}

describe('salesAnalytics', () => {
  const fixedNow = new Date('2026-12-28T12:00:00.000Z');

  it('buckets non-cancelled orders across exact day windows and zero-fills empty days', () => {
    const orders: Order[] = [
      makeOrder({ id: '1', createdAt: '2026-12-28T10:00:00.000Z', totalAmount: 1520, status: 'confirmed' }),
      makeOrder({ id: '2', createdAt: '2026-12-26T09:00:00.000Z', totalAmount: 2020, status: 'booked' }),
      makeOrder({ id: '3', createdAt: '2026-12-26T15:00:00.000Z', totalAmount: 900, status: 'cancelled' }),
      // Outside 7-day range
      makeOrder({ id: '4', createdAt: '2026-12-10T12:00:00.000Z', totalAmount: 4000, status: 'delivered' }),
    ];

    const result = buildSalesTrendSeries(orders, sampleProducts, 7, fixedNow);
    assert.equal(result.points.length, 7);
    assert.equal(result.totalOrders, 2);
    assert.equal(result.cancelledOrders, 1);
    assert.equal(result.totalRevenue, 3540);
    assert.equal(result.avgOrderValue, 1770);
    assert.equal(result.fulfillmentRate, 33); // 1 booked out of 3 total in range
    assert.equal(result.hasActivity, true);

    const dec26 = result.points.find((p) => p.dateKey === '2026-12-26');
    assert.ok(dec26);
    assert.equal(dec26.revenue, 2020);
    assert.equal(dec26.orders, 1);
    assert.equal(dec26.cancelledOrders, 1);
  });

  it('calculates estimated profit using product costPrice and fees', () => {
    const costMap = new Map<string, number>([['p1', 820]]);
    const order = makeOrder({
      id: 'p',
      createdAt: '2026-12-28T10:00:00.000Z',
      quantity: 2,
      subtotal: 2900,
      gatewayFee: 40,
      courierFee: 60,
    });
    assert.equal(estimateOrderProfit(order, costMap), 1160);

    const cancelled = makeOrder({
      id: 'c',
      createdAt: '2026-12-28T10:00:00.000Z',
      status: 'cancelled',
    });
    assert.equal(estimateOrderProfit(cancelled, costMap), 0);
  });

  it('falls back to 58% cost estimate when product costPrice is missing', () => {
    const costMap = new Map<string, number>();
    const order = makeOrder({
      id: 'f',
      createdAt: '2026-12-28T10:00:00.000Z',
      productId: 'unknown',
      subtotal: 1000,
    });
    assert.equal(estimateOrderProfit(order, costMap), 420);
  });

  it('aggregates channel revenue shares excluding cancelled orders', () => {
    const orders: Order[] = [
      makeOrder({ id: '1', createdAt: '2026-12-28T10:00:00.000Z', sourceChannel: 'instagram', totalAmount: 3000 }),
      makeOrder({ id: '2', createdAt: '2026-12-27T10:00:00.000Z', sourceChannel: 'messenger', totalAmount: 1000 }),
      makeOrder({ id: '3', createdAt: '2026-12-27T11:00:00.000Z', sourceChannel: 'whatsapp', totalAmount: 5000, status: 'cancelled' }),
    ];

    const breakdown = buildChannelBreakdown(orders);
    assert.equal(breakdown.length, 2);
    assert.equal(breakdown[0].channel, 'instagram');
    assert.equal(breakdown[0].sharePct, 75);
    assert.equal(breakdown[1].channel, 'messenger');
    assert.equal(breakdown[1].sharePct, 25);
  });

  it('returns empty zero-filled series when no orders fall in range', () => {
    const result = buildSalesTrendSeries([], sampleProducts, 14, fixedNow);
    assert.equal(result.points.length, 14);
    assert.equal(result.totalRevenue, 0);
    assert.equal(result.hasActivity, false);
    assert.equal(result.avgOrderValue, 0);
  });

  it('builds status breakdown in fixed order and filters orders by range', () => {
    const orders: Order[] = [
      makeOrder({ id: '1', createdAt: '2026-12-28T10:00:00.000Z', status: 'delivered', totalAmount: 4320 }),
      makeOrder({ id: '2', createdAt: '2026-12-20T10:00:00.000Z', status: 'pending', totalAmount: 1000 }),
    ];

    const filtered7 = filterOrdersByRange(orders, 7, fixedNow);
    assert.equal(filtered7.length, 1);
    assert.equal(filtered7[0].id, '1');

    const statusSummary = buildOrderStatusBreakdown(orders);
    assert.equal(statusSummary.length, 5);
    assert.equal(statusSummary[0].status, 'delivered');
    assert.equal(statusSummary[0].count, 1);
    assert.equal(statusSummary[3].status, 'pending');
    assert.equal(statusSummary[3].count, 1);
  });
});
