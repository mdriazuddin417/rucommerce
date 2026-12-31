import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildWeeklyStoreMetrics,
  computeConversionGaps,
  detectMetricAnomalies,
  extractSeoHtmlSignals,
  formatCoreWebVitalStatus,
  rowsToCsv,
  validatePublicAuditUrl,
} from './seoGrowth';

describe('seoGrowth utilities', () => {
  it('validates public URLs and blocks SSRF/private hosts', () => {
    assert.equal(validatePublicAuditUrl('https://example.com').ok, true);
    assert.equal(validatePublicAuditUrl('shop.bd').normalizedUrl, 'https://shop.bd/');
    assert.equal(validatePublicAuditUrl('http://localhost:3000').ok, false);
    assert.equal(validatePublicAuditUrl('http://127.0.0.1/admin').ok, false);
    assert.equal(validatePublicAuditUrl('http://192.168.1.5').ok, false);
    assert.equal(validatePublicAuditUrl('http://169.254.169.254/latest/meta-data').ok, false);
    assert.equal(validatePublicAuditUrl('http://10.0.0.1').ok, false);
    assert.equal(validatePublicAuditUrl('ftp://example.com').ok, false);
  });

  it('classifies Core Web Vitals against official thresholds', () => {
    assert.equal(formatCoreWebVitalStatus('LCP', 2100), 'good');
    assert.equal(formatCoreWebVitalStatus('LCP', 3200), 'needs-improvement');
    assert.equal(formatCoreWebVitalStatus('LCP', 4600), 'poor');
    assert.equal(formatCoreWebVitalStatus('CLS', 0.08), 'good');
    assert.equal(formatCoreWebVitalStatus('CLS', 0.18), 'needs-improvement');
    assert.equal(formatCoreWebVitalStatus('CLS', 0.35), 'poor');
    assert.equal(formatCoreWebVitalStatus('INP', 150), 'good');
    assert.equal(formatCoreWebVitalStatus('TTFB', 1900), 'poor');
  });

  it('extracts SEO HTML signals and flags missing tags accurately', () => {
    const html = `
      <html>
        <head>
          <title>Cotton Panjabi Store</title>
          <meta name="viewport" content="width=device-width, initial-scale=1" />
        </head>
        <body><h1>Welcome</h1><h1>Extra</h1></body>
      </html>
    `;
    const res = extractSeoHtmlSignals(html, 'https://shop.example', 200);
    assert.equal(res.title, 'Cotton Panjabi Store');
    assert.equal(res.h1Count, 2);
    assert.equal(res.hasViewport, true);
    assert.equal(res.hasCanonical, false);
    assert.equal(res.hasOgTitle, false);
    assert.ok(res.issues.some((i) => i.includes('Missing meta description')));
    assert.ok(res.issues.some((i) => i.includes('Multiple H1 tags')));
    assert.ok(res.issues.some((i) => i.includes('Missing canonical')));

    const errRes = extractSeoHtmlSignals('', 'https://shop.example/404', 404);
    assert.deepEqual(errRes.issues, ['HTTP 404 broken page']);
  });

  it('detects sharp drops and surges across daily series', () => {
    const dropSeries = [
      { date: '2026-12-01', value: 100 },
      { date: '2026-12-02', value: 110 },
      { date: '2026-12-03', value: 90 },
      { date: '2026-12-04', value: 40 },
      { date: '2026-12-05', value: 35 },
      { date: '2026-12-06', value: 30 },
    ];
    const drops = detectMetricAnomalies(dropSeries, 'GA4', 'Sessions');
    assert.equal(drops.length, 1);
    assert.equal(drops[0].direction, 'drop');
    assert.equal(drops[0].severity, 'critical');

    const spikeSeries = [
      { date: '2026-12-01', value: 20 },
      { date: '2026-12-02', value: 20 },
      { date: '2026-12-03', value: 20 },
      { date: '2026-12-04', value: 40 },
      { date: '2026-12-05', value: 45 },
      { date: '2026-12-06', value: 50 },
    ];
    const spikes = detectMetricAnomalies(spikeSeries, 'Search Console', 'Clicks');
    assert.equal(spikes.length, 1);
    assert.equal(spikes[0].direction, 'spike');
    assert.equal(spikes[0].severity, 'positive');
  });

  it('computes conversion gaps and weekly store summaries', () => {
    const now = new Date('2026-12-28T12:00:00Z');
    const products = [
      { id: 'p1', name: 'Vitamin C Serum', sku: 'VITC', category: 'Skincare', price: 1200, stock: 3, costPrice: 700, lowStockThreshold: 5 },
      { id: 'p2', name: 'Cotton Oversized Tee', sku: 'OTEE', category: 'Fashion', price: 690, stock: 25, costPrice: 350, lowStockThreshold: 5 },
    ] as Parameters<typeof computeConversionGaps>[2];
    const orders = [
      {
        id: 'o1',
        productId: 'p1',
        quantity: 2,
        totalAmount: 2470,
        deliveryCharge: 70,
        status: 'delivered',
        itemsSummary: 'Vitamin C Serum x2',
        createdAt: '2026-12-27T10:00:00Z',
      },
      {
        id: 'o2',
        productId: 'p2',
        quantity: 1,
        totalAmount: 760,
        deliveryCharge: 70,
        status: 'cancelled',
        itemsSummary: 'Cotton Oversized Tee x1',
        createdAt: '2026-12-26T10:00:00Z',
      },
    ] as Parameters<typeof computeConversionGaps>[3];

    const gaps = computeConversionGaps(
      [
        { name: '/products/cotton-oversized-tee', activeUsers: 120, sessions: 140, pageViews: 190, avgDurationSec: 45 },
        { name: '/products/vitamin-c-serum', activeUsers: 90, sessions: 110, pageViews: 150, avgDurationSec: 80 },
      ],
      [],
      products,
      orders
    );
    assert.equal(gaps[0].key, '/products/cotton-oversized-tee');
    assert.equal(gaps[0].gapLevel, 'high');

    const weekly = buildWeeklyStoreMetrics(orders, products, 7, now);
    assert.equal(weekly.totalOrders, 2);
    assert.equal(weekly.nonCancelledOrders, 1);
    assert.equal(weekly.cancelledOrders, 1);
    assert.equal(weekly.revenue, 2470);
    assert.equal(weekly.cancelRatePct, 50);
    assert.equal(weekly.lowStockProducts.length, 1);

    const csv = rowsToCsv(['Name', 'Note'], [['Tea, Green', 'Best "seller"']]);
    assert.equal(csv, 'Name,Note\n"Tea, Green","Best ""seller"""');
  });
});
