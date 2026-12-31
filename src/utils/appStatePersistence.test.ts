import assert from 'node:assert/strict';
import test from 'node:test';
import { safeParsePayload, safeSerializePayload } from './appStateSerializer';

test('safeSerializePayload preserves small JSON objects verbatim', () => {
  const sample = { range: '28d', selectedPropertyId: 'properties/123', queries: ['panjabi'] };
  const result = safeSerializePayload(sample, 1000);
  assert.equal(result.truncated, false);
  assert.deepEqual(safeParsePayload(result.json, {}), sample);
});

test('safeSerializePayload prunes oversized arrays to stay within Firestore limit', () => {
  const big = {
    range: '90d',
    gaReport: {
      daily: Array.from({ length: 120 }, (_, i) => ({ date: `2026-01-${i}`, sessions: i })),
      topPages: Array.from({ length: 120 }, (_, i) => ({ key: `/page-${i}`, value: i })),
    },
  };
  const result = safeSerializePayload(big, 6000);
  assert.equal(result.truncated, true);
  const parsed = safeParsePayload<{ range: string; gaReport: { daily: unknown[] } }>(result.json, {
    range: '',
    gaReport: { daily: [] },
  });
  assert.equal(parsed.range, '90d');
  assert.equal(parsed.gaReport.daily.length, 40);
});

test('safeParsePayload falls back cleanly on invalid or empty JSON', () => {
  assert.deepEqual(safeParsePayload('{bad', { ok: false }), { ok: false });
  assert.deepEqual(safeParsePayload('', { ok: true }), { ok: true });
  assert.deepEqual(safeParsePayload(null, { ok: true }), { ok: true });
});
