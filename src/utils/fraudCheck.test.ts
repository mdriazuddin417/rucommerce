import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  BUILT_IN_QUICK_REPLIES,
  classifyRiskLevel,
  evaluateDeterministicCourierRisk,
  formatCourierSummary,
  FRAUD_SUCCESS_THRESHOLD,
  isOrderAutoAllowed,
  isValidBdPhoneBasic,
  normalizeBdPhone,
} from './fraudCheck';

describe('fraudCheck utilities', () => {
  it('normalizes Bangla digits and +880 prefixes correctly', () => {
    assert.equal(normalizeBdPhone('+880 1712-345678'), '01712345678');
    assert.equal(normalizeBdPhone('০১৭১২৩৪৫৬৭৮'), '01712345678');
    assert.equal(normalizeBdPhone('8801811223344'), '01811223344');
  });

  it('validates Bangladesh mobile numbers properly', () => {
    assert.equal(isValidBdPhoneBasic('01712345678'), true);
    assert.equal(isValidBdPhoneBasic('+8801912345678'), true);
    assert.equal(isValidBdPhoneBasic('01212345678'), false);
    assert.equal(isValidBdPhoneBasic('12345'), false);
  });

  it('enforces the 75% auto-order success rate threshold strictly', () => {
    assert.equal(FRAUD_SUCCESS_THRESHOLD, 75);
    assert.equal(isOrderAutoAllowed(74), false);
    assert.equal(isOrderAutoAllowed(75), true);
    assert.equal(isOrderAutoAllowed(88), true);
    assert.equal(isOrderAutoAllowed(Number.NaN), false);
    assert.equal(classifyRiskLevel(80), 'safe');
    assert.equal(classifyRiskLevel(64), 'review');
    assert.equal(classifyRiskLevel(40), 'high_risk');
  });

  it('returns deterministic safe and risky courier profiles', () => {
    const safeRes = evaluateDeterministicCourierRisk('01712345678', '2026-12-28T00:00:00.000Z');
    assert.equal(safeRes.passesThreshold, true);
    assert.ok(safeRes.overallSuccessRate >= 75);
    assert.equal(safeRes.source, 'simulated_courier_check');
    assert.equal(safeRes.couriers.length, 3);
    assert.match(formatCourierSummary(safeRes), /Steadfast/);

    const riskyRes = evaluateDeterministicCourierRisk('01711000000', '2026-12-28T00:00:00.000Z');
    assert.equal(riskyRes.passesThreshold, false);
    assert.ok(riskyRes.overallSuccessRate < 75);
    assert.equal(riskyRes.riskLevel, 'high_risk');
  });

  it('keeps overallSuccessRate bounded between 0 and 100', () => {
    for (let i = 0; i < 20; i++) {
      const phone = `01715${String(100000 + i * 7919).slice(0, 6)}`;
      const res = evaluateDeterministicCourierRisk(phone);
      assert.ok(res.overallSuccessRate >= 0 && res.overallSuccessRate <= 100);
      assert.equal(res.delivered + res.cancelled, res.totalParcels);
      assert.equal(res.passesThreshold, res.overallSuccessRate >= 75);
    }
  });

  it('provides curated bilingual quick reply templates', () => {
    assert.ok(BUILT_IN_QUICK_REPLIES.length >= 6);
    for (const qr of BUILT_IN_QUICK_REPLIES) {
      assert.ok(qr.labelBn.length > 0 && qr.labelEn.length > 0);
      assert.ok(qr.textBn.length > 10 && qr.textEn.length > 10);
    }
  });
});
