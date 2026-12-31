import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAiAnalysisContext,
  findLowCtrOpportunities,
  formatGaDuration,
  formatPercent,
  formatShortDate,
  getDateRangeBounds,
} from './googleInsights';

describe('Google Analytics & Search Console Helpers', () => {
  it('computes accurate date range bounds with optional lag days for Search Console', () => {
    const fixedNow = new Date(2026, 11, 28); // Dec 28, 2026
    const ga7 = getDateRangeBounds('7d', fixedNow, 0);
    assert.equal(ga7.startDate, '2026-12-22');
    assert.equal(ga7.endDate, '2026-12-28');
    assert.equal(ga7.days, 7);

    const gsc28 = getDateRangeBounds('28d', fixedNow, 2);
    assert.equal(gsc28.endDate, '2026-12-26');
    assert.equal(gsc28.startDate, '2026-11-29');
  });

  it('formats GA4 dates, durations, and percentages cleanly', () => {
    assert.equal(formatShortDate('20261228'), 'Dec 28');
    assert.equal(formatShortDate('2026-12-28'), 'Dec 28');
    assert.equal(formatGaDuration(134), '2m 14s');
    assert.equal(formatGaDuration(45), '45s');
    assert.equal(formatPercent(0.0423), '4.2%');
    assert.equal(formatPercent(4.23, true), '4.2%');
  });

  it('detects high-impression low-CTR SEO opportunities sorted by impressions', () => {
    const opps = findLowCtrOpportunities([
      { key: 'brand name', clicks: 50, impressions: 500, ctr: 0.1, position: 1.5 },
      { key: 'panjabi price bd', clicks: 6, impressions: 600, ctr: 0.01, position: 6.4 },
      { key: 'cotton kurti dhaka', clicks: 12, impressions: 1200, ctr: 0.01, position: 9.2 },
      { key: 'tiny keyword', clicks: 0, impressions: 5, ctr: 0, position: 12 },
    ]);
    assert.equal(opps.length, 2);
    assert.equal(opps[0].key, 'cotton kurti dhaka');
    assert.equal(opps[1].key, 'panjabi price bd');
  });

  it('builds compact AI analysis context handling null reports cleanly', () => {
    const ctx = buildAiAnalysisContext(null, null, '28d');
    assert.equal(ctx.range, '28d');
    assert.equal(ctx.googleAnalytics, null);
    assert.equal(ctx.googleSearchConsole, null);
  });
});
