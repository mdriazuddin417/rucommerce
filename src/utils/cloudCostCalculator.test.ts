import assert from 'node:assert/strict';
import test from 'node:test';
import {
  calculateAllAdminsCloudCost,
  calculateCloudCostEstimate,
  CLOUD_COST_PRESETS,
  DEFAULT_USD_TO_BDT,
  deriveDefaultInputForAdmin,
  FIRESTORE_FREE_TIER_DAILY,
  getDefaultCloudCostInput,
  type AdminCostSource,
} from './cloudCostCalculator';

test('starter preset stays within Firestore daily free tier with zero database cost', () => {
  const starter = CLOUD_COST_PRESETS.find((p) => p.id === 'starter');
  assert.ok(starter);
  const result = calculateCloudCostEstimate({
    ...starter.values,
    useOwnApiKey: false,
    usdToBdtRate: DEFAULT_USD_TO_BDT,
  });

  assert.equal(result.hasFirestoreOverage, false);
  assert.equal(result.firestoreMonthlyUsd, 0);
  assert.equal(result.firestoreReadsQuota.status, 'ok');
  assert.equal(result.firestoreWritesQuota.status, 'ok');
  assert.equal(result.firestoreRealtimeQuota.status, 'ok');
  assert.ok(result.geminiDirectUsd > 0);
  assert.equal(result.totalPlatformOwnerUsd, result.geminiDirectUsd);
  assert.equal(result.totalPlatformOwnerBdt, Math.round(result.geminiDirectUsd * DEFAULT_USD_TO_BDT));
});

test('high volume preset calculates Firestore Enterprise overage accurately', () => {
  const highVol = CLOUD_COST_PRESETS.find((p) => p.id === 'high_volume');
  assert.ok(highVol);
  const result = calculateCloudCostEstimate({
    ...highVol.values,
    useOwnApiKey: false,
    usdToBdtRate: 120,
  });

  assert.equal(result.hasFirestoreOverage, true);
  assert.equal(result.firestoreReadsQuota.dailyOverage, 180_000 - FIRESTORE_FREE_TIER_DAILY.readUnits);
  assert.equal(result.firestoreWritesQuota.dailyOverage, 85_000 - FIRESTORE_FREE_TIER_DAILY.writeUnits);
  assert.equal(
    result.firestoreRealtimeQuota.dailyOverage,
    150_000 - FIRESTORE_FREE_TIER_DAILY.realtimeUpdateUnits
  );

  // Expected overage:
  // Reads: 130,000 * 30 = 3.9M * $0.05 = $0.195
  // Writes: 45,000 * 30 = 1.35M * $0.26 = $0.351
  // Realtime: 100,000 * 30 = 3.0M * $0.30 = $0.90
  assert.equal(result.firestoreMonthlyUsd, 1.446);
  assert.equal(result.firestoreMonthlyBdt, Math.round(1.446 * 120));
  assert.equal(result.firestoreReadsQuota.status, 'over');
});

test('BYOK mode zeroes platform owner Gemini cost while retaining direct estimate', () => {
  const result = calculateCloudCostEstimate({
    monthlyAiReplies: 10_000,
    avgInputTokensPerReply: 1_000,
    avgOutputTokensPerReply: 200,
    modelTier: 'pro',
    useOwnApiKey: true,
    dailyFirestoreReads: 10_000,
    dailyFirestoreWrites: 5_000,
    dailyRealtimeUpdates: 10_000,
    dailyPageSpeedChecks: 100,
    usdToBdtRate: 125,
  });

  // 10M input * $2.00 + 2M output * $12.00 = $20 + $24 = $44
  assert.equal(result.geminiDirectUsd, 44);
  assert.equal(result.geminiDirectBdt, 5500);
  assert.equal(result.geminiPlatformUsd, 0);
  assert.equal(result.totalPlatformOwnerUsd, 0);
  assert.equal(result.totalDirectCloudUsd, 44);
  assert.equal(result.tierLevel, 'free_tier');
});

test('sanitizes negative, NaN, and invalid inputs safely', () => {
  const result = calculateCloudCostEstimate({
    monthlyAiReplies: -500,
    avgInputTokensPerReply: Number.NaN,
    avgOutputTokensPerReply: -10,
    modelTier: 'flash_lite',
    useOwnApiKey: false,
    dailyFirestoreReads: Number.POSITIVE_INFINITY,
    dailyFirestoreWrites: -1,
    dailyRealtimeUpdates: 40_000,
    dailyPageSpeedChecks: 30_000,
    usdToBdtRate: 0,
  });

  assert.equal(result.sanitizedInput.monthlyAiReplies, 0);
  assert.equal(result.sanitizedInput.avgInputTokensPerReply, 0);
  assert.equal(result.sanitizedInput.dailyFirestoreReads, 0);
  assert.equal(result.sanitizedInput.dailyFirestoreWrites, 0);
  assert.equal(result.sanitizedInput.usdToBdtRate, DEFAULT_USD_TO_BDT);
  assert.equal(result.firestoreRealtimeQuota.status, 'warning');
  assert.equal(result.hasPageSpeedOverage, true);
  assert.equal(result.pageSpeedQuota.status, 'over');
});

test('getDefaultCloudCostInput scales from workspace totalRepliesUsed when meaningful', () => {
  const emptyDefault = getDefaultCloudCostInput(0);
  assert.equal(emptyDefault.monthlyAiReplies, CLOUD_COST_PRESETS[0].values.monthlyAiReplies);

  const activeDefault = getDefaultCloudCostInput(4_200);
  assert.equal(activeDefault.monthlyAiReplies, 4_200);
});

test('calculateAllAdminsCloudCost aggregates across project-wide Firestore free tier', () => {
  const admins: AdminCostSource[] = [
    {
      id: 'a1',
      businessName: 'Shop One',
      email: 'one@example.com',
      status: 'active',
      subscriptionPlan: 'pro',
      creditsAllocated: 20_000,
      totalRepliesUsed: 10_000,
    },
    {
      id: 'a2',
      businessName: 'Shop Two',
      email: 'two@example.com',
      status: 'active',
      subscriptionPlan: 'growth',
      creditsAllocated: 5_000,
      customModelKeyEnabled: true,
    },
    {
      id: 'a3',
      businessName: 'Paused Shop',
      email: 'paused@example.com',
      status: 'suspended',
      subscriptionPlan: 'starter',
      creditsAllocated: 1_000,
    },
  ];

  const shared = {
    modelTier: 'flash_lite' as const,
    avgInputTokensPerReply: 1_200,
    avgOutputTokensPerReply: 220,
    usdToBdtRate: 120,
  };

  // Suspended admin defaults to zero usage
  const pausedDefault = deriveDefaultInputForAdmin(admins[2], shared);
  assert.equal(pausedDefault.monthlyAiReplies, 0);
  assert.equal(pausedDefault.dailyFirestoreReads, 0);

  // Sum of reads: pro (35k) + growth (18k) + suspended (0) = 53k -> over 50k project limit!
  const summary = calculateAllAdminsCloudCost(admins, {}, shared);
  assert.equal(summary.totalAdmins, 3);
  assert.equal(summary.activeAdmins, 2);
  assert.equal(summary.suspendedAdmins, 1);
  assert.equal(summary.byokAdmins, 1);
  assert.equal(summary.totalDailyFirestoreReads, 53_000);
  assert.equal(summary.projectFirestoreReadsQuota.dailyOverage, 3_000);
  assert.equal(summary.hasFirestoreOverage, true);
  // Only non-BYOK admin contributes to platform Gemini bill
  assert.equal(summary.geminiPlatformUsd, summary.items[0].breakdown.geminiPlatformUsd);
  assert.ok(summary.geminiDirectUsd > summary.geminiPlatformUsd);

  // Per-admin override updates total immediately
  const withOverride = calculateAllAdminsCloudCost(
    admins,
    { a1: { dailyFirestoreReads: 10_000 } },
    shared
  );
  assert.equal(withOverride.items[0].isOverridden, true);
  assert.equal(withOverride.totalDailyFirestoreReads, 28_000);
  assert.equal(withOverride.hasFirestoreOverage, false);
  assert.equal(withOverride.projectFirestoreMonthlyUsd, 0);
});
