import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildLast30DaysCostAndTokenSeries,
  calculateBillableAmount,
  computeAllPlatformCosts,
  evaluateBudgetAlerts,
  getDefaultAllCostsTrackerState,
  getServiceCardProgressMetrics,
  type LivePlatformUsageSeeds,
} from './allCostsTracker';

const SAMPLE_LIVE: LivePlatformUsageSeeds = {
  geminiReplies: 2000,
  smsSent: 500,
  voiceCalls: 100,
  courierChecks: 300,
  totalOrdersCount: 250,
  totalProductsCount: 80,
  totalCustomersCount: 190,
  activeAdminsCount: 2,
  totalMrrBdt: 5000,
  paidInvoiceVolumeBdt: 5000,
};

test('calculateBillableAmount charges only overage above free monthly limit', () => {
  assert.equal(calculateBillableAmount(500_000, 1_500_000, 0.05, 1_000_000), 0);
  assert.equal(calculateBillableAmount(2_500_000, 1_500_000, 0.05, 1_000_000), 0.05);
  assert.equal(calculateBillableAmount(1_000, 0, 0.45, 1), 450);
  assert.equal(calculateBillableAmount(999_999, 0, 5, 1, true), 0);
});

test('computeAllPlatformCosts calculates used, left, and month-end forecast dynamically', () => {
  const base = getDefaultAllCostsTrackerState(new Date('2026-12-15T10:00:00Z'));
  const summary = computeAllPlatformCosts({
    state: {
      ...base,
      elapsedDays: 15,
      daysInMonth: 30,
      usdToBdtRate: 120,
      overrides: {
        gemini_text: { used: 1000, rate: 0.68 },
        firestore_reads: { used: 1_000_000 },
        bulk_sms: { used: 200, rate: 0.5 },
      },
    },
    live: SAMPLE_LIVE,
    health: {
      aiConfigured: true,
      smsConfigured: true,
      voiceCallingConfigured: false,
      bdCourierConfigured: true,
      bkashConfigured: true,
    },
  });

  const gemini = summary.rows.find((r) => r.id === 'gemini_text');
  assert.ok(gemini);
  assert.equal(gemini.used, 1000);
  assert.equal(gemini.costSoFarUsd, 0.68);
  assert.equal(gemini.projectedMonthEndUsage, 2000);
  assert.equal(gemini.projectedMonthEndCostUsd, 1.36);

  const fsReads = summary.rows.find((r) => r.id === 'firestore_reads');
  assert.ok(fsReads);
  assert.equal(fsReads.used, 1_000_000);
  assert.equal(fsReads.left, 500_000);
  assert.equal(fsReads.costSoFarUsd, 0);
  // At 1M in 15 days -> 2M in 30 days -> 500K overage * $0.05/1M = $0.025
  assert.equal(fsReads.projectedMonthEndUsage, 2_000_000);
  assert.equal(fsReads.projectedOverage, 500_000);
  assert.equal(fsReads.projectedMonthEndCostUsd, 0.025);
  assert.equal(fsReads.status, 'warning');
  assert.equal(fsReads.daysUntilExhausted, 8);

  const sms = summary.rows.find((r) => r.id === 'bulk_sms');
  assert.ok(sms);
  assert.equal(sms.mode, 'live');
  assert.equal(sms.costSoFarBdt, 100);
  assert.equal(sms.projectedMonthEndCostBdt, 200);

  // Voice OBD is sandbox without override -> $0 real charge
  const voice = summary.rows.find((r) => r.id === 'voice_obd');
  assert.ok(voice);
  assert.equal(voice.mode, 'sandbox');
  assert.equal(voice.costSoFarBdt, 0);
  assert.equal(voice.projectedMonthEndCostBdt, 0);

  assert.equal(summary.remainingDays, 15);
  assert.ok(summary.totalProjectedMonthEndBdt > summary.totalCostSoFarBdt);
});

test('computeAllPlatformCosts includes custom items in totals and margin', () => {
  const base = getDefaultAllCostsTrackerState(new Date('2026-12-10T10:00:00Z'));
  const summary = computeAllPlatformCosts({
    state: {
      ...base,
      elapsedDays: 10,
      daysInMonth: 30,
      usdToBdtRate: 120,
      customItems: [
        {
          id: 'custom_domain',
          title: 'Domain & CDN',
          unitLabel: 'month',
          currency: 'BDT',
          used: 1,
          monthlyLimit: 0,
          rate: 500,
          rateBasis: 1,
          active: true,
        },
      ],
    },
    live: SAMPLE_LIVE,
  });

  const custom = summary.rows.find((r) => r.id === 'custom_domain');
  assert.ok(custom);
  assert.equal(custom.isCustom, true);
  assert.equal(custom.costSoFarBdt, 500);
  assert.equal(custom.projectedMonthEndCostBdt, 1500);
  assert.equal(summary.categoryTotals.custom.activeCount, 1);
  assert.equal(summary.projectedNetMarginBdt, Math.round((5000 - summary.totalProjectedMonthEndBdt) * 100) / 100);
});

test('evaluateBudgetAlerts triggers at 80% threshold for budget caps and API token cap', () => {
  const base = getDefaultAllCostsTrackerState(new Date('2026-12-20T10:00:00Z'), 'owner@example.com');
  const state = {
    ...base,
    elapsedDays: 20,
    daysInMonth: 30,
    usdToBdtRate: 120,
    alertThresholdPct: 80,
    globalMonthlyBudgetCapBdt: 100,
    geminiMonthlyTokenCap: 1_500_000, // 1000 replies * 1450 tokens = 1,450,000 (~97% >= 80%)
    overrides: {
      gemini_text: { used: 1000, rate: 0.68, monthlyBudgetCapBdt: 90 }, // 0.68*120 = 81.6 BDT (~91% >= 80%)
      bulk_sms: { used: 200, rate: 0.5, monthlyBudgetCapBdt: 500 }, // 100 / 500 = 20% (no alert)
    },
  };

  const summary = computeAllPlatformCosts({
    state,
    live: SAMPLE_LIVE,
    health: { aiConfigured: true, smsConfigured: true },
  });

  const alerts = evaluateBudgetAlerts(summary, state);
  assert.equal(alerts.hasAnyAlert, true);
  assert.equal(alerts.isGlobalTokenAlert, true);
  assert.equal(alerts.tokenUtilizationPct >= 80, true);
  assert.equal(alerts.isGlobalBudgetAlert, true);

  const gemini = summary.rows.find((r) => r.id === 'gemini_text');
  assert.ok(gemini);
  assert.equal(gemini.isBudgetAlert, true);
  assert.equal(gemini.alertReason, 'budget_cap');

  const sms = summary.rows.find((r) => r.id === 'bulk_sms');
  assert.ok(sms);
  assert.equal(sms.isBudgetAlert, false);
  assert.ok(alerts.signature.includes('t80'));
});

test('autoStopOnAlert stops alerted services when enabled and continues them when disabled or resumed', () => {
  const base = getDefaultAllCostsTrackerState(new Date('2026-12-20T10:00:00Z'), 'owner@example.com');
  const sharedConfig = {
    ...base,
    elapsedDays: 20,
    daysInMonth: 30,
    usdToBdtRate: 120,
    alertThresholdPct: 80,
    globalMonthlyBudgetCapBdt: 0,
    geminiMonthlyTokenCap: 0,
    overrides: {
      gemini_text: { used: 1000, rate: 0.68, monthlyBudgetCapBdt: 90 }, // ~91% -> alerted
      bulk_sms: { used: 200, rate: 0.5, monthlyBudgetCapBdt: 500 }, // 20% -> safe
    },
  };

  // 1. Auto-stop ENABLED: alerted service stops automatically
  const stoppedSummary = computeAllPlatformCosts({
    state: { ...sharedConfig, autoStopOnAlert: true, manuallyContinuedIds: [] },
    live: SAMPLE_LIVE,
    health: { aiConfigured: true, smsConfigured: true },
  });
  const geminiStopped = stoppedSummary.rows.find((r) => r.id === 'gemini_text');
  const smsRunning = stoppedSummary.rows.find((r) => r.id === 'bulk_sms');
  assert.equal(geminiStopped?.isAutoStopped, true);
  assert.equal(geminiStopped?.status, 'stopped');
  assert.equal(smsRunning?.isAutoStopped, false);
  assert.ok(stoppedSummary.autoStoppedServiceIds.includes('gemini_text'));

  // 2. Auto-stop DISABLED: alerted service continues running (not stopped)
  const continuedSummary = computeAllPlatformCosts({
    state: { ...sharedConfig, autoStopOnAlert: false, manuallyContinuedIds: [] },
    live: SAMPLE_LIVE,
    health: { aiConfigured: true, smsConfigured: true },
  });
  const geminiContinued = continuedSummary.rows.find((r) => r.id === 'gemini_text');
  assert.equal(geminiContinued?.isBudgetAlert, true);
  assert.equal(geminiContinued?.isAutoStopped, false);
  assert.notEqual(geminiContinued?.status, 'stopped');
  assert.equal(continuedSummary.stoppedServicesCount, 0);

  // 3. Auto-stop ENABLED + manual continue for gemini_text -> resumes only that service
  const manualSummary = computeAllPlatformCosts({
    state: { ...sharedConfig, autoStopOnAlert: true, manuallyContinuedIds: ['gemini_text'] },
    live: SAMPLE_LIVE,
    health: { aiConfigured: true, smsConfigured: true },
  });
  const geminiManual = manualSummary.rows.find((r) => r.id === 'gemini_text');
  assert.equal(geminiManual?.isBudgetAlert, true);
  assert.equal(geminiManual?.isAutoStopped, false);
  assert.equal(geminiManual?.isManuallyContinued, true);
});

test('getServiceCardProgressMetrics tracks free allowance remaining, PAYG, budget cap, and token cap', () => {
  const base = getDefaultAllCostsTrackerState(new Date('2026-12-20T10:00:00Z'));
  const summary = computeAllPlatformCosts({
    state: {
      ...base,
      geminiMonthlyTokenCap: 10_000_000,
      overrides: {
        gemini_text: { used: 1600, monthlyLimit: 3000 }, // 1400 free remaining before charges
        gemini_transcribe: { used: 115, monthlyBudgetCapBdt: 200 }, // budget cap progress
        gemini_tts: { used: 154 }, // token cap fallback
        bulk_sms: { used: 100, monthlyLimit: 0 }, // pure PAYG when token cap is not applicable
      },
    },
    live: SAMPLE_LIVE,
    health: { aiConfigured: true, smsConfigured: true },
  });

  const geminiText = summary.rows.find((r) => r.id === 'gemini_text')!;
  const geminiTextProgress = getServiceCardProgressMetrics(geminiText, summary, 10_000_000);
  assert.equal(geminiTextProgress.mode, 'free_quota');
  assert.equal(geminiTextProgress.freeRemainingUnits, 1400);
  assert.equal(geminiTextProgress.paidOverageUnits, 0);
  assert.equal(geminiTextProgress.percent, 53);

  const geminiTrans = summary.rows.find((r) => r.id === 'gemini_transcribe')!;
  const geminiTransProgress = getServiceCardProgressMetrics(geminiTrans, summary, 10_000_000);
  assert.equal(geminiTransProgress.mode, 'budget_cap');

  const geminiTts = summary.rows.find((r) => r.id === 'gemini_tts')!;
  const geminiTtsProgress = getServiceCardProgressMetrics(geminiTts, summary, 10_000_000);
  assert.equal(geminiTtsProgress.mode, 'token_cap');

  const sms = summary.rows.find((r) => r.id === 'bulk_sms')!;
  const smsProgress = getServiceCardProgressMetrics(sms, summary, 10_000_000);
  assert.equal(smsProgress.mode, 'payg');
  assert.equal(smsProgress.percent, 100);
});

test('buildLast30DaysCostAndTokenSeries produces 30 points reconciling to total tokens and expense', () => {
  const series = buildLast30DaysCostAndTokenSeries(
    {
      estimatedGeminiTokensUsed: 2_820_000,
      totalCostSoFarBdt: 421.5,
      elapsedDays: 29,
    },
    new Date('2026-12-29T10:00:00Z')
  );

  assert.equal(series.length, 30);
  assert.equal(series[0].dateIso, '2026-11-30');
  assert.equal(series[29].dateIso, '2026-12-29');
  assert.equal(series[29].cumulativeTokens, 2_820_000);
  assert.equal(series[29].cumulativeExpenseBdt, 421.5);
  assert.ok(series[29].cumulativeTokens >= series[15].cumulativeTokens);
  assert.ok(series[29].cumulativeExpenseBdt >= series[15].cumulativeExpenseBdt);
});

test('switching ttsModelTier to Azure or Google Cloud updates free quota, billing, health mode, and Gemini tokens', () => {
  const base = getDefaultAllCostsTrackerState(new Date('2026-12-20T10:00:00Z'));

  // 1. Azure Neural TTS (450 min free/mo, 80 used -> 370 free left, ৳0 billed, excludes from Gemini tokens)
  const azureSummary = computeAllPlatformCosts({
    state: {
      ...base,
      ttsModelTier: 'azure_neural_tts',
      overrides: {},
    },
    live: SAMPLE_LIVE, // 100 voice calls -> 80 TTS mins
    health: { aiConfigured: true, azureTtsConfigured: true, gcloudTtsConfigured: false },
  });
  const azureRow = azureSummary.rows.find((r) => r.id === 'gemini_tts')!;
  assert.equal(azureRow.monthlyLimit, 450);
  assert.equal(azureRow.left, 370);
  assert.equal(azureRow.costSoFarBdt, 0);
  assert.equal(azureRow.mode, 'live');
  assert.equal(azureSummary.estimatedGeminiTokensUsed, 2000 * 1450 + 60 * 1920);

  // 2. Google Cloud Standard TTS (3,600 min free/mo, cheapest $0.003/min overage)
  const stdSummary = computeAllPlatformCosts({
    state: {
      ...base,
      ttsModelTier: 'gcloud_standard_tts',
      overrides: { gemini_tts: { used: 4600 } },
    },
    live: SAMPLE_LIVE,
    health: { aiConfigured: true, azureTtsConfigured: false, gcloudTtsConfigured: true },
  });
  const stdRow = stdSummary.rows.find((r) => r.id === 'gemini_tts')!;
  assert.equal(stdRow.monthlyLimit, 3600);
  assert.equal(stdRow.overage, 1000);
  assert.equal(stdRow.costSoFarUsd, 3); // 1000 * $0.003 = $3.00
  assert.equal(stdRow.mode, 'live');

  // 3. Google Cloud WaveNet TTS without key shows sandbox mode and 900 min free tier
  const wnSummary = computeAllPlatformCosts({
    state: { ...base, ttsModelTier: 'gcloud_wavenet_tts' },
    live: SAMPLE_LIVE,
    health: { aiConfigured: true, gcloudTtsConfigured: false },
  });
  const wnRow = wnSummary.rows.find((r) => r.id === 'gemini_tts')!;
  assert.equal(wnRow.monthlyLimit, 900);
  assert.equal(wnRow.mode, 'sandbox');
});

test('switching sttModelTier to Web Speech API or Groq Whisper updates free quota, mode, billing, and Gemini tokens', () => {
  const base = getDefaultAllCostsTrackerState(new Date('2026-12-20T10:00:00Z'));

  // 1. Browser Web Speech API ($0 unlimited free dictation -> flash_lite text only, 0 audio tokens)
  const webSpeechSummary = computeAllPlatformCosts({
    state: {
      ...base,
      sttModelTier: 'web_speech_api',
      ttsModelTier: 'azure_neural_tts',
      overrides: {},
    },
    live: SAMPLE_LIVE, // 2000 replies, 60 transcribe mins, 80 TTS mins
    health: { aiConfigured: true, groqSttConfigured: false },
  });
  const webSpeechRow = webSpeechSummary.rows.find((r) => r.id === 'gemini_transcribe')!;
  assert.equal(webSpeechRow.isUnlimitedFree, true);
  assert.equal(webSpeechRow.mode, 'free');
  assert.equal(webSpeechRow.costSoFarBdt, 0);
  // Both STT (Web Speech) and TTS (Azure) are non-Gemini, so only gemini_text tokens count
  assert.equal(webSpeechSummary.estimatedGeminiTokensUsed, 2000 * 1450);

  // 2. Groq Whisper Large v3 (480 min free/mo, 600 used -> 120 paid mins @ $0.00185/min = $0.222)
  const groqSummary = computeAllPlatformCosts({
    state: {
      ...base,
      sttModelTier: 'groq_whisper_v3',
      ttsModelTier: 'azure_neural_tts',
      overrides: { gemini_transcribe: { used: 600 } },
    },
    live: SAMPLE_LIVE,
    health: { aiConfigured: true, groqSttConfigured: true },
  });
  const groqRow = groqSummary.rows.find((r) => r.id === 'gemini_transcribe')!;
  assert.equal(groqRow.monthlyLimit, 480);
  assert.equal(groqRow.overage, 120);
  assert.equal(groqRow.costSoFarUsd, 0.222);
  assert.equal(groqRow.mode, 'live');
  assert.equal(groqSummary.estimatedGeminiTokensUsed, 2000 * 1450);

  // 3. Groq Whisper without GROQ_API_KEY shows sandbox mode with 480 free allowance
  const groqSandbox = computeAllPlatformCosts({
    state: { ...base, sttModelTier: 'groq_whisper_v3', overrides: { gemini_transcribe: { used: 120 } } },
    live: SAMPLE_LIVE,
    health: { aiConfigured: true, groqSttConfigured: false },
  });
  const groqSandboxRow = groqSandbox.rows.find((r) => r.id === 'gemini_transcribe')!;
  assert.equal(groqSandboxRow.left, 360);
  assert.equal(groqSandboxRow.mode, 'sandbox');
});




