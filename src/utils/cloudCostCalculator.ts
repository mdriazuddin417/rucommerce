import type { SubscriptionPlan } from '../types';

export type GeminiModelTierId = 'flash_lite' | 'flash' | 'pro';
export type CloudCostPresetId = 'starter' | 'growth' | 'high_volume' | 'custom';
export type UsageTierLevel = 'free_tier' | 'low_usage' | 'scale';

export interface GeminiModelTier {
  id: GeminiModelTierId;
  labelBn: string;
  labelEn: string;
  descriptionBn: string;
  descriptionEn: string;
  referenceModel: string;
  inputPerMillionUsd: number;
  outputPerMillionUsd: number;
  cachedInputPerMillionUsd: number;
}

export interface CloudCostInput {
  monthlyAiReplies: number;
  avgInputTokensPerReply: number;
  avgOutputTokensPerReply: number;
  modelTier: GeminiModelTierId;
  useOwnApiKey: boolean;
  dailyFirestoreReads: number;
  dailyFirestoreWrites: number;
  dailyRealtimeUpdates: number;
  dailyPageSpeedChecks: number;
  usdToBdtRate: number;
}

export interface CloudCostPreset {
  id: Exclude<CloudCostPresetId, 'custom'>;
  labelBn: string;
  labelEn: string;
  descriptionBn: string;
  descriptionEn: string;
  values: Omit<CloudCostInput, 'useOwnApiKey' | 'usdToBdtRate'>;
}

export interface DailyQuotaMetric {
  id: 'reads' | 'writes' | 'realtime' | 'pagespeed';
  labelBn: string;
  labelEn: string;
  unitLabelBn: string;
  unitLabelEn: string;
  dailyUsage: number;
  dailyFreeLimit: number;
  dailyOverage: number;
  utilizationPercent: number;
  monthlyOverageUnits: number;
  ratePerMillionUsd: number;
  estimatedMonthlyUsd: number;
  status: 'ok' | 'warning' | 'over';
}

export interface ServiceCostItem {
  id: string;
  serviceBn: string;
  serviceEn: string;
  freeTierBn: string;
  freeTierEn: string;
  monthlyUsageSummaryBn: string;
  monthlyUsageSummaryEn: string;
  monthlyUsd: number;
  monthlyBdt: number;
  isFree: boolean;
  noteBn: string;
  noteEn: string;
}

export interface CloudCostBreakdown {
  sanitizedInput: CloudCostInput;
  selectedModel: GeminiModelTier;
  monthlyInputTokens: number;
  monthlyOutputTokens: number;
  geminiDirectUsd: number;
  geminiDirectBdt: number;
  geminiPlatformUsd: number;
  geminiPlatformBdt: number;
  firestoreReadsQuota: DailyQuotaMetric;
  firestoreWritesQuota: DailyQuotaMetric;
  firestoreRealtimeQuota: DailyQuotaMetric;
  pageSpeedQuota: DailyQuotaMetric;
  firestoreMonthlyUsd: number;
  firestoreMonthlyBdt: number;
  totalDirectCloudUsd: number;
  totalDirectCloudBdt: number;
  totalPlatformOwnerUsd: number;
  totalPlatformOwnerBdt: number;
  freeServicesCount: number;
  hasFirestoreOverage: boolean;
  hasPageSpeedOverage: boolean;
  tierLevel: UsageTierLevel;
  services: ServiceCostItem[];
}

export const DAYS_PER_MONTH = 30;
export const DEFAULT_USD_TO_BDT = 120;

export const FIRESTORE_FREE_TIER_DAILY = {
  readUnits: 50_000,
  writeUnits: 40_000,
  realtimeUpdateUnits: 50_000,
  storageGiB: 1,
} as const;

export const FIRESTORE_ENTERPRISE_RATE_PER_MILLION_USD = {
  readUnits: 0.05,
  writeUnits: 0.26,
  realtimeUpdateUnits: 0.3,
} as const;

export const PAGESPEED_FREE_DAILY_LIMIT = 25_000;

export const GEMINI_MODEL_TIERS: Record<GeminiModelTierId, GeminiModelTier> = {
  flash_lite: {
    id: 'flash_lite',
    labelBn: 'Flash-Lite (সাশ্রয়ী)',
    labelEn: 'Flash-Lite (Budget)',
    descriptionBn: 'বেশি ভলিউমের FAQ, অর্ডার স্ট্যাটাস ও সাধারণ রিপ্লাইয়ের জন্য সেরা।',
    descriptionEn: 'Best for high-volume FAQ, order status, and routine customer replies.',
    referenceModel: 'Gemini 3.1 Flash-Lite ref.',
    inputPerMillionUsd: 0.25,
    outputPerMillionUsd: 1.5,
    cachedInputPerMillionUsd: 0.025,
  },
  flash: {
    id: 'flash',
    labelBn: 'Flash (ব্যালেন্সড)',
    labelEn: 'Flash (Balanced)',
    descriptionBn: 'সেলস চ্যাট, অর্ডার সংগ্রহ ও ইমেজ/ভয়েস বিশ্লেষণের জন্য স্ট্যান্ডার্ড পছন্দ।',
    descriptionEn: 'Standard balance for sales chat, order capture, and multimodal replies.',
    referenceModel: 'Gemini 3.6/3.8 Flash ref.',
    inputPerMillionUsd: 0.75,
    outputPerMillionUsd: 3.75,
    cachedInputPerMillionUsd: 0.075,
  },
  pro: {
    id: 'pro',
    labelBn: 'Pro (অ্যাডভান্সড)',
    labelEn: 'Pro (Advanced)',
    descriptionBn: 'জটিল বিশ্লেষণ, SEO স্ট্র্যাটেজি ও গভীর ডিসিশন টাস্কের জন্য।',
    descriptionEn: 'For complex reasoning, SEO strategy, and deep multi-step tasks.',
    referenceModel: 'Gemini 3.1 Pro ref.',
    inputPerMillionUsd: 2.0,
    outputPerMillionUsd: 12.0,
    cachedInputPerMillionUsd: 0.2,
  },
};

export const GEMINI_MODEL_TIER_LIST: GeminiModelTier[] = [
  GEMINI_MODEL_TIERS.flash_lite,
  GEMINI_MODEL_TIERS.flash,
  GEMINI_MODEL_TIERS.pro,
];

export const CLOUD_COST_PRESETS: CloudCostPreset[] = [
  {
    id: 'starter',
    labelBn: 'ছোট শপ (Free Tier)',
    labelEn: 'Starter Shop',
    descriptionBn: 'দৈনিক ~৫০টি AI রিপ্লাই · ফ্রি কোটার ভেতরেই থাকে',
    descriptionEn: '~50 AI replies/day · Stays within daily free limits',
    values: {
      monthlyAiReplies: 1_500,
      avgInputTokensPerReply: 1_200,
      avgOutputTokensPerReply: 220,
      modelTier: 'flash_lite',
      dailyFirestoreReads: 12_000,
      dailyFirestoreWrites: 4_000,
      dailyRealtimeUpdates: 10_000,
      dailyPageSpeedChecks: 25,
    },
  },
  {
    id: 'growth',
    labelBn: 'গ্রোথ শপ',
    labelEn: 'Growth Shop',
    descriptionBn: 'দৈনিক ~৩৩০টি AI রিপ্লাই · মাঝারি অ্যাক্টিভ ট্রাফিক',
    descriptionEn: '~330 AI replies/day · Active multi-channel storefront',
    values: {
      monthlyAiReplies: 10_000,
      avgInputTokensPerReply: 1_500,
      avgOutputTokensPerReply: 280,
      modelTier: 'flash',
      dailyFirestoreReads: 45_000,
      dailyFirestoreWrites: 18_000,
      dailyRealtimeUpdates: 42_000,
      dailyPageSpeedChecks: 150,
    },
  },
  {
    id: 'high_volume',
    labelBn: 'হাই-ভলিউম শপ',
    labelEn: 'High Volume',
    descriptionBn: 'দৈনিক ~১,৬০০+ AI রিপ্লাই · বড় ক্যাম্পেইন ও পিক সিজন',
    descriptionEn: '~1,600+ AI replies/day · Campaigns & peak order traffic',
    values: {
      monthlyAiReplies: 50_000,
      avgInputTokensPerReply: 1_800,
      avgOutputTokensPerReply: 350,
      modelTier: 'flash',
      dailyFirestoreReads: 180_000,
      dailyFirestoreWrites: 85_000,
      dailyRealtimeUpdates: 150_000,
      dailyPageSpeedChecks: 1_000,
    },
  },
];

function clampNonNegative(value: number, max: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(max, Math.max(0, Math.round(value)));
}

function clampExchangeRate(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return DEFAULT_USD_TO_BDT;
  return Math.min(500, Math.max(1, Number(value.toFixed(2))));
}

function roundUsd(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Number(value.toFixed(4));
}

function buildQuotaMetric(params: {
  id: DailyQuotaMetric['id'];
  labelBn: string;
  labelEn: string;
  unitLabelBn: string;
  unitLabelEn: string;
  dailyUsage: number;
  dailyFreeLimit: number;
  ratePerMillionUsd: number;
}): DailyQuotaMetric {
  const dailyOverage = Math.max(0, params.dailyUsage - params.dailyFreeLimit);
  const utilizationPercent =
    params.dailyFreeLimit > 0
      ? Math.round((params.dailyUsage / params.dailyFreeLimit) * 100)
      : 0;
  const monthlyOverageUnits = dailyOverage * DAYS_PER_MONTH;
  const estimatedMonthlyUsd =
    params.ratePerMillionUsd > 0
      ? roundUsd((monthlyOverageUnits / 1_000_000) * params.ratePerMillionUsd)
      : 0;

  let status: DailyQuotaMetric['status'] = 'ok';
  if (dailyOverage > 0) status = 'over';
  else if (utilizationPercent >= 80) status = 'warning';

  return {
    id: params.id,
    labelBn: params.labelBn,
    labelEn: params.labelEn,
    unitLabelBn: params.unitLabelBn,
    unitLabelEn: params.unitLabelEn,
    dailyUsage: params.dailyUsage,
    dailyFreeLimit: params.dailyFreeLimit,
    dailyOverage,
    utilizationPercent,
    monthlyOverageUnits,
    ratePerMillionUsd: params.ratePerMillionUsd,
    estimatedMonthlyUsd,
    status,
  };
}

export function getDefaultCloudCostInput(totalRepliesUsed = 0): CloudCostInput {
  const safeUsed = Number.isFinite(totalRepliesUsed) ? Math.max(0, Math.round(totalRepliesUsed)) : 0;
  const baselineReplies = safeUsed >= 100 ? Math.min(250_000, safeUsed) : CLOUD_COST_PRESETS[0].values.monthlyAiReplies;
  const base = CLOUD_COST_PRESETS[0].values;
  return {
    ...base,
    monthlyAiReplies: baselineReplies,
    useOwnApiKey: false,
    usdToBdtRate: DEFAULT_USD_TO_BDT,
  };
}

export interface CloudCostEstimateOptions {
  commercialPaidOnly?: boolean;
}

export const ADMIN_COMMERCIAL_RATES = {
  byokPlatformInfraPerReplyUsd: 0.0025, // Paid orchestration + gateway routing fee even when merchant uses own LLM key
  firestoreMinMonthlyBaseUsd: 0.99, // Commercial DB floor so Admin never sees $0 Free
  managedAuthMonthlyUsd: 1.5, // Managed Auth & Session Security commercial rate
  analyticsOAuthMonthlyUsd: 1.0, // Analytics & Insights API commercial rate
  pageSpeedPerCheckUsd: 0.0005, // Commercial Insights & Speed telemetry rate
  pageSpeedMinMonthlyUsd: 0.5,
} as const;

export const ADMIN_PAID_CLOUD_PRESETS: CloudCostPreset[] = CLOUD_COST_PRESETS.map((p) => {
  if (p.id === 'starter') {
    return {
      ...p,
      labelBn: 'স্টার্টার PAYG (~৫০/দিন)',
      labelEn: 'Starter PAYG (~50/day)',
      descriptionBn: 'দৈনিক ~৫০টি AI রিপ্লাই · পে-অ্যাজ-ইউ-গো মিটার্ড বিল',
      descriptionEn: '~50 AI replies/day · Metered Pay-As-You-Go',
    };
  }
  if (p.id === 'growth') {
    return {
      ...p,
      labelBn: 'গ্রোথ PAYG (~৩৩০/দিন)',
      labelEn: 'Growth PAYG (~330/day)',
      descriptionBn: 'দৈনিক ~৩৩০টি AI রিপ্লাই · সক্রিয় মাল্টি-চ্যানেল শপ',
      descriptionEn: '~330 AI replies/day · Active multi-channel storefront',
    };
  }
  return {
    ...p,
    labelBn: 'হাই-ভলিউম PAYG (১,৬০০+/দিন)',
    labelEn: 'High-Volume PAYG (1,600+/day)',
    descriptionBn: 'দৈনিক ~১,৬০০+ AI রিপ্লাই · ক্যাম্পেইন ও পিক ট্রাফিক',
    descriptionEn: '~1,600+ AI replies/day · Campaigns & peak order traffic',
  };
});

export function calculateCloudCostEstimate(
  input: CloudCostInput,
  options: CloudCostEstimateOptions = {}
): CloudCostBreakdown {
  const commercialPaidOnly = Boolean(options.commercialPaidOnly);
  const sanitizedInput: CloudCostInput = {
    monthlyAiReplies: clampNonNegative(input.monthlyAiReplies, 1_000_000),
    avgInputTokensPerReply: clampNonNegative(input.avgInputTokensPerReply, 200_000),
    avgOutputTokensPerReply: clampNonNegative(input.avgOutputTokensPerReply, 32_000),
    modelTier: GEMINI_MODEL_TIERS[input.modelTier] ? input.modelTier : 'flash_lite',
    useOwnApiKey: Boolean(input.useOwnApiKey),
    dailyFirestoreReads: clampNonNegative(input.dailyFirestoreReads, 10_000_000),
    dailyFirestoreWrites: clampNonNegative(input.dailyFirestoreWrites, 10_000_000),
    dailyRealtimeUpdates: clampNonNegative(input.dailyRealtimeUpdates, 10_000_000),
    dailyPageSpeedChecks: clampNonNegative(input.dailyPageSpeedChecks, 500_000),
    usdToBdtRate: clampExchangeRate(input.usdToBdtRate),
  };

  const selectedModel = GEMINI_MODEL_TIERS[sanitizedInput.modelTier];
  const monthlyInputTokens = sanitizedInput.monthlyAiReplies * sanitizedInput.avgInputTokensPerReply;
  const monthlyOutputTokens = sanitizedInput.monthlyAiReplies * sanitizedInput.avgOutputTokensPerReply;

  const geminiDirectUsd = roundUsd(
    (monthlyInputTokens / 1_000_000) * selectedModel.inputPerMillionUsd +
      (monthlyOutputTokens / 1_000_000) * selectedModel.outputPerMillionUsd
  );
  const geminiDirectBdt = Math.round(geminiDirectUsd * sanitizedInput.usdToBdtRate);
  const byokOrchestrationUsd = commercialPaidOnly
    ? roundUsd(
        Math.max(
          0.5,
          sanitizedInput.monthlyAiReplies * ADMIN_COMMERCIAL_RATES.byokPlatformInfraPerReplyUsd
        )
      )
    : 0;
  const geminiPlatformUsd = sanitizedInput.useOwnApiKey
    ? byokOrchestrationUsd
    : commercialPaidOnly
      ? Math.max(0.5, geminiDirectUsd)
      : geminiDirectUsd;
  const geminiPlatformBdt = Math.round(geminiPlatformUsd * sanitizedInput.usdToBdtRate);

  const firestoreReadsQuota = buildQuotaMetric({
    id: 'reads',
    labelBn: 'Firestore রিড ইউনিট',
    labelEn: 'Firestore Read Units',
    unitLabelBn: '৪ KiB/ইউনিট',
    unitLabelEn: '4 KiB/unit',
    dailyUsage: sanitizedInput.dailyFirestoreReads,
    dailyFreeLimit: commercialPaidOnly ? 0 : FIRESTORE_FREE_TIER_DAILY.readUnits,
    ratePerMillionUsd: FIRESTORE_ENTERPRISE_RATE_PER_MILLION_USD.readUnits,
  });

  const firestoreWritesQuota = buildQuotaMetric({
    id: 'writes',
    labelBn: 'Firestore রাইট ইউনিট',
    labelEn: 'Firestore Write Units',
    unitLabelBn: '১ KiB/ইউনিট',
    unitLabelEn: '1 KiB/unit',
    dailyUsage: sanitizedInput.dailyFirestoreWrites,
    dailyFreeLimit: commercialPaidOnly ? 0 : FIRESTORE_FREE_TIER_DAILY.writeUnits,
    ratePerMillionUsd: FIRESTORE_ENTERPRISE_RATE_PER_MILLION_USD.writeUnits,
  });

  const firestoreRealtimeQuota = buildQuotaMetric({
    id: 'realtime',
    labelBn: 'রিয়েল-টাইম আপডেট ইউনিট',
    labelEn: 'Real-Time Update Units',
    unitLabelBn: '৪ KiB/পুশ',
    unitLabelEn: '4 KiB/push',
    dailyUsage: sanitizedInput.dailyRealtimeUpdates,
    dailyFreeLimit: commercialPaidOnly ? 0 : FIRESTORE_FREE_TIER_DAILY.realtimeUpdateUnits,
    ratePerMillionUsd: FIRESTORE_ENTERPRISE_RATE_PER_MILLION_USD.realtimeUpdateUnits,
  });

  const pageSpeedQuota = buildQuotaMetric({
    id: 'pagespeed',
    labelBn: 'PageSpeed Insights API',
    labelEn: 'PageSpeed Insights API',
    unitLabelBn: 'দৈনিক কুয়েরি',
    unitLabelEn: 'queries/day',
    dailyUsage: sanitizedInput.dailyPageSpeedChecks,
    dailyFreeLimit: commercialPaidOnly ? 0 : PAGESPEED_FREE_DAILY_LIMIT,
    ratePerMillionUsd: commercialPaidOnly ? 500 : 0,
  });

  const rawFirestoreMonthlyUsd = roundUsd(
    firestoreReadsQuota.estimatedMonthlyUsd +
      firestoreWritesQuota.estimatedMonthlyUsd +
      firestoreRealtimeQuota.estimatedMonthlyUsd
  );
  const firestoreMonthlyUsd = commercialPaidOnly
    ? roundUsd(Math.max(ADMIN_COMMERCIAL_RATES.firestoreMinMonthlyBaseUsd, rawFirestoreMonthlyUsd))
    : rawFirestoreMonthlyUsd;
  const firestoreMonthlyBdt = Math.round(firestoreMonthlyUsd * sanitizedInput.usdToBdtRate);

  const authMonthlyUsd = commercialPaidOnly ? ADMIN_COMMERCIAL_RATES.managedAuthMonthlyUsd : 0;
  const authMonthlyBdt = Math.round(authMonthlyUsd * sanitizedInput.usdToBdtRate);

  const ga4MonthlyUsd = commercialPaidOnly ? ADMIN_COMMERCIAL_RATES.analyticsOAuthMonthlyUsd : 0;
  const ga4MonthlyBdt = Math.round(ga4MonthlyUsd * sanitizedInput.usdToBdtRate);

  const pageSpeedMonthlyUsd = commercialPaidOnly
    ? roundUsd(
        Math.max(
          ADMIN_COMMERCIAL_RATES.pageSpeedMinMonthlyUsd,
          sanitizedInput.dailyPageSpeedChecks *
            DAYS_PER_MONTH *
            ADMIN_COMMERCIAL_RATES.pageSpeedPerCheckUsd
        )
      )
    : 0;
  const pageSpeedMonthlyBdt = Math.round(pageSpeedMonthlyUsd * sanitizedInput.usdToBdtRate);

  const extraCommercialInfraUsd = roundUsd(authMonthlyUsd + ga4MonthlyUsd + pageSpeedMonthlyUsd);

  const totalDirectCloudUsd = roundUsd(
    geminiDirectUsd + firestoreMonthlyUsd + extraCommercialInfraUsd
  );
  const totalDirectCloudBdt = Math.round(totalDirectCloudUsd * sanitizedInput.usdToBdtRate);
  const totalPlatformOwnerUsd = roundUsd(
    geminiPlatformUsd + firestoreMonthlyUsd + extraCommercialInfraUsd
  );
  const totalPlatformOwnerBdt = Math.round(totalPlatformOwnerUsd * sanitizedInput.usdToBdtRate);

  const hasFirestoreOverage =
    firestoreReadsQuota.dailyOverage > 0 ||
    firestoreWritesQuota.dailyOverage > 0 ||
    firestoreRealtimeQuota.dailyOverage > 0;
  const hasPageSpeedOverage = pageSpeedQuota.dailyOverage > 0;

  let tierLevel: UsageTierLevel = commercialPaidOnly ? 'low_usage' : 'free_tier';
  if (totalPlatformOwnerUsd >= 25 || (!commercialPaidOnly && hasFirestoreOverage)) {
    tierLevel = totalPlatformOwnerUsd >= 25 ? 'scale' : 'low_usage';
  } else if (totalPlatformOwnerUsd > 0) {
    tierLevel = 'low_usage';
  }

  const totalTokensM = ((monthlyInputTokens + monthlyOutputTokens) / 1_000_000).toFixed(2);
  const services: ServiceCostItem[] = [
    {
      id: 'gemini_api',
      serviceBn: sanitizedInput.useOwnApiKey && commercialPaidOnly
        ? `কাস্টম AI মডেল (BYOK) · প্ল্যাটফর্ম অর্কেস্ট্রেশন`
        : `Gemini API (${selectedModel.labelBn})`,
      serviceEn: sanitizedInput.useOwnApiKey && commercialPaidOnly
        ? `Custom AI Modal (BYOK) · Platform Orchestration`
        : `Gemini API (${selectedModel.labelEn})`,
      freeTierBn: commercialPaidOnly
        ? sanitizedInput.useOwnApiKey
          ? `$${ADMIN_COMMERCIAL_RATES.byokPlatformInfraPerReplyUsd.toFixed(4)}/রিপ্লাই প্ল্যাটফর্ম ফি`
          : `$${selectedModel.inputPerMillionUsd}/1M ইনপুট · $${selectedModel.outputPerMillionUsd}/1M আউটপুট`
        : 'সীমিত ফ্রি টেস্ট টিয়ার (AI Studio)',
      freeTierEn: commercialPaidOnly
        ? sanitizedInput.useOwnApiKey
          ? `$${ADMIN_COMMERCIAL_RATES.byokPlatformInfraPerReplyUsd.toFixed(4)}/reply platform fee`
          : `$${selectedModel.inputPerMillionUsd}/1M in · $${selectedModel.outputPerMillionUsd}/1M out`
        : 'Limited free test tier (AI Studio)',
      monthlyUsageSummaryBn: `${sanitizedInput.monthlyAiReplies.toLocaleString()} রিপ্লাই · ${totalTokensM}M টোকেন`,
      monthlyUsageSummaryEn: `${sanitizedInput.monthlyAiReplies.toLocaleString()} replies · ${totalTokensM}M tokens`,
      monthlyUsd: geminiPlatformUsd,
      monthlyBdt: geminiPlatformBdt,
      isFree: !commercialPaidOnly && geminiPlatformUsd === 0,
      noteBn: sanitizedInput.useOwnApiKey
        ? commercialPaidOnly
          ? `নিজের কাস্টম মডেল কি (BYOK) চালু: প্ল্যাটফর্ম গেটওয়ে চার্জ ${formatUsdInline(geminiPlatformUsd)}; AI টোকেন বিল ($${geminiDirectUsd.toFixed(2)}) আপনার নিজের প্রোভাইডারে হবে।`
          : `নিজের API কি (BYOK) চালু: আনুমানিক $${geminiDirectUsd.toFixed(2)} সরাসরি মার্চেন্টের বিল।`
        : `$${selectedModel.inputPerMillionUsd}/1M ইনপুট · $${selectedModel.outputPerMillionUsd}/1M আউটপুট (পেইড কমার্শিয়াল রেট)।`,
      noteEn: sanitizedInput.useOwnApiKey
        ? commercialPaidOnly
          ? `Custom Model BYOK active: platform orchestration fee ${formatUsdInline(geminiPlatformUsd)}; direct model tokens ($${geminiDirectUsd.toFixed(2)}) billed on your provider.`
          : `BYOK enabled: est. $${geminiDirectUsd.toFixed(2)} billed directly to merchant key.`
        : `$${selectedModel.inputPerMillionUsd}/1M input · $${selectedModel.outputPerMillionUsd}/1M output (Commercial PAYG rate).`,
    },
    {
      id: 'firestore',
      serviceBn: commercialPaidOnly ? 'ম্যানেজড ক্লাউড ডাটাবেজ (PAYG)' : 'Cloud Firestore (Enterprise)',
      serviceEn: commercialPaidOnly ? 'Managed Cloud Database (PAYG)' : 'Cloud Firestore (Enterprise)',
      freeTierBn: commercialPaidOnly
        ? 'ইউনিট ১ থেকেই PAYG ($0.05/1M রিড · $0.26/1M রাইট)'
        : '৫০K রিড · ৪০K রাইট · ৫০K রিয়েল-টাইম/দিন · ১ GiB',
      freeTierEn: commercialPaidOnly
        ? 'Metered PAYG ($0.05/1M reads · $0.26/1M writes)'
        : '50K reads · 40K writes · 50K real-time/day · 1 GiB',
      monthlyUsageSummaryBn: `${(sanitizedInput.dailyFirestoreReads / 1000).toFixed(1)}K / ${(sanitizedInput.dailyFirestoreWrites / 1000).toFixed(1)}K / ${(sanitizedInput.dailyRealtimeUpdates / 1000).toFixed(1)}K দৈনিক`,
      monthlyUsageSummaryEn: `${(sanitizedInput.dailyFirestoreReads / 1000).toFixed(1)}K / ${(sanitizedInput.dailyFirestoreWrites / 1000).toFixed(1)}K / ${(sanitizedInput.dailyRealtimeUpdates / 1000).toFixed(1)}K daily`,
      monthlyUsd: firestoreMonthlyUsd,
      monthlyBdt: firestoreMonthlyBdt,
      isFree: !commercialPaidOnly && firestoreMonthlyUsd === 0,
      noteBn: commercialPaidOnly
        ? 'সকল ক্লাউড রিড, রাইট, রিয়েল-টাইম সিঙ্ক ও এনক্রিপ্টেড ব্যাকআপ মিটার্ড কমার্শিয়াল PAYG রেটে হিসাব করা হয়েছে।'
        : hasFirestoreOverage
          ? 'দৈনিক ফ্রি সীমা অতিক্রম করায় শুধু অতিরিক্ত অংশের আনুমানিক বিল ধরা হয়েছে।'
          : 'সম্পূর্ণ দৈনিক ফ্রি কোটার ভেতরে আছে।',
      noteEn: commercialPaidOnly
        ? 'Billed from unit 1 at commercial PAYG rates for cloud reads, writes, real-time sync, and backups.'
        : hasFirestoreOverage
          ? 'Only overage above the daily free tier is billed (us-central1 reference rates).'
          : 'Entirely within the daily Enterprise free tier.',
    },
    {
      id: 'firebase_auth',
      serviceBn: commercialPaidOnly ? 'ম্যানেজড অথেনটিকেশন ও সিকিউরিটি' : 'Firebase Authentication',
      serviceEn: commercialPaidOnly ? 'Managed Auth & Session Security' : 'Firebase Authentication',
      freeTierBn: commercialPaidOnly
        ? `$${ADMIN_COMMERCIAL_RATES.managedAuthMonthlyUsd.toFixed(2)}/মাস (এন্টারপ্রাইজ সিকিউরিটি ও RBAC)`
        : 'Google ও Email লগইন ফ্রি (সাধারণ ব্যবহারে)',
      freeTierEn: commercialPaidOnly
        ? `$${ADMIN_COMMERCIAL_RATES.managedAuthMonthlyUsd.toFixed(2)}/mo (Enterprise Auth & RBAC)`
        : 'Free for Google & Email/Password sign-in',
      monthlyUsageSummaryBn: 'অ্যাডমিন ও মার্চেন্ট লগইন',
      monthlyUsageSummaryEn: 'Admin & merchant sign-ins',
      monthlyUsd: authMonthlyUsd,
      monthlyBdt: authMonthlyBdt,
      isFree: !commercialPaidOnly,
      noteBn: commercialPaidOnly
        ? 'টোকেন ভেরিফিকেশন, মাল্টি-রোল RBAC ও ব্রুট-ফোর্স প্রটেকশন চার্জ অন্তর্ভুক্ত।'
        : 'SMS OTP চালু না করলে কোনো চার্জ নেই।',
      noteEn: commercialPaidOnly
        ? 'Includes managed token verification, multi-role RBAC isolation, and security audit logging.'
        : 'No charge unless paid SMS/phone OTP verification is enabled.',
    },
    {
      id: 'ga4_gsc_oauth',
      serviceBn: 'GA4, Search Console ও OAuth (GIS)',
      serviceEn: 'GA4, Search Console & OAuth (GIS)',
      freeTierBn: commercialPaidOnly
        ? `$${ADMIN_COMMERCIAL_RATES.analyticsOAuthMonthlyUsd.toFixed(2)}/মাস (API সিঙ্ক ও ইনসাইটস)`
        : 'সম্পূর্ণ ফ্রি Google API',
      freeTierEn: commercialPaidOnly
        ? `$${ADMIN_COMMERCIAL_RATES.analyticsOAuthMonthlyUsd.toFixed(2)}/mo (Analytics API sync)`
        : 'Free Google APIs',
      monthlyUsageSummaryBn: 'রিপোর্টিং ও SEO ইনসাইটস',
      monthlyUsageSummaryEn: 'Analytics & SEO reporting',
      monthlyUsd: ga4MonthlyUsd,
      monthlyBdt: ga4MonthlyBdt,
      isFree: !commercialPaidOnly,
      noteBn: commercialPaidOnly
        ? 'লাইভ অ্যানালিটিক্স, সার্চ ট্রাফিক ও OAuth রিপোর্টিং কনসোল চার্জ।'
        : 'নিজের Cloud প্রজেক্টের OAuth Client ব্যবহারে $০ খরচ।',
      noteEn: commercialPaidOnly
        ? 'Managed analytics connector, search console indexing, and OAuth token relay fee.'
        : '$0 cost when using your own Cloud project OAuth Client.',
    },
    {
      id: 'pagespeed',
      serviceBn: 'PageSpeed Insights API',
      serviceEn: 'PageSpeed Insights API',
      freeTierBn: commercialPaidOnly
        ? `$${ADMIN_COMMERCIAL_RATES.pageSpeedPerCheckUsd}/চেক (সর্বনিম্ন $${ADMIN_COMMERCIAL_RATES.pageSpeedMinMonthlyUsd.toFixed(2)}/মাস)`
        : '২৫,০০০ কুয়েরি/দিন ফ্রি (API কি সহ)',
      freeTierEn: commercialPaidOnly
        ? `$${ADMIN_COMMERCIAL_RATES.pageSpeedPerCheckUsd}/check (min $${ADMIN_COMMERCIAL_RATES.pageSpeedMinMonthlyUsd.toFixed(2)}/mo)`
        : '25,000 queries/day free (with API key)',
      monthlyUsageSummaryBn: `${sanitizedInput.dailyPageSpeedChecks.toLocaleString()} টেস্ট/দিন`,
      monthlyUsageSummaryEn: `${sanitizedInput.dailyPageSpeedChecks.toLocaleString()} checks/day`,
      monthlyUsd: pageSpeedMonthlyUsd,
      monthlyBdt: pageSpeedMonthlyBdt,
      isFree: !commercialPaidOnly && !hasPageSpeedOverage,
      noteBn: commercialPaidOnly
        ? 'প্রতিদিন স্টোরফ্রন্ট স্পিড ও Core Web Vitals মনিটরিং PAYG চার্জ।'
        : hasPageSpeedOverage
          ? 'দৈনিক ২৫K ফ্রি সীমা ছাড়িয়েছে — ক্যাশিং বা কম কুয়েরি ব্যবহার করুন।'
          : 'নিজের GOOGLE_PAGESPEED_API_KEY সেট করলে ফ্রি কোটা পাবেন।',
      noteEn: commercialPaidOnly
        ? 'Daily storefront Core Web Vitals & telemetry monitoring billed at commercial PAYG rates.'
        : hasPageSpeedOverage
          ? 'Exceeds 25K/day free quota — consider caching audit results.'
          : 'Configure your own GOOGLE_PAGESPEED_API_KEY to use the 25K/day quota.',
    },
  ];

  const freeServicesCount = services.filter((s) => s.isFree).length;

  return {
    sanitizedInput,
    selectedModel,
    monthlyInputTokens,
    monthlyOutputTokens,
    geminiDirectUsd,
    geminiDirectBdt,
    geminiPlatformUsd,
    geminiPlatformBdt,
    firestoreReadsQuota,
    firestoreWritesQuota,
    firestoreRealtimeQuota,
    pageSpeedQuota,
    firestoreMonthlyUsd,
    firestoreMonthlyBdt,
    totalDirectCloudUsd,
    totalDirectCloudBdt,
    totalPlatformOwnerUsd,
    totalPlatformOwnerBdt,
    freeServicesCount,
    hasFirestoreOverage,
    hasPageSpeedOverage,
    tierLevel,
    services,
  };
}

function formatUsdInline(amount: number): string {
  if (!Number.isFinite(amount) || amount <= 0) return '$0.00';
  if (amount < 0.01) return `$${amount.toFixed(4)}`;
  return `$${amount.toFixed(2)}`;
}

export function calculateAdminPaidCostEstimate(input: CloudCostInput): CloudCostBreakdown {
  return calculateCloudCostEstimate(input, { commercialPaidOnly: true });
}

export interface AdminCostSource {
  id: string;
  businessName: string;
  email: string;
  status: 'active' | 'suspended';
  subscriptionPlan: SubscriptionPlan;
  creditsAllocated: number;
  customModelKeyAllowed?: boolean;
  totalRepliesUsed?: number;
  customModelKeyEnabled?: boolean;
}

export interface SharedCloudCostSettings {
  modelTier: GeminiModelTierId;
  avgInputTokensPerReply: number;
  avgOutputTokensPerReply: number;
  usdToBdtRate: number;
}

export interface AdminCostSummaryItem {
  admin: AdminCostSource;
  input: CloudCostInput;
  breakdown: CloudCostBreakdown;
  isOverridden: boolean;
  sharePercentOfPlatformCost: number;
}

export interface AllAdminsCloudCostSummary {
  totalAdmins: number;
  activeAdmins: number;
  suspendedAdmins: number;
  byokAdmins: number;
  totalMonthlyAiReplies: number;
  totalMonthlyInputTokens: number;
  totalMonthlyOutputTokens: number;
  totalDailyFirestoreReads: number;
  totalDailyFirestoreWrites: number;
  totalDailyRealtimeUpdates: number;
  totalDailyPageSpeedChecks: number;
  geminiDirectUsd: number;
  geminiDirectBdt: number;
  geminiPlatformUsd: number;
  geminiPlatformBdt: number;
  projectFirestoreReadsQuota: DailyQuotaMetric;
  projectFirestoreWritesQuota: DailyQuotaMetric;
  projectFirestoreRealtimeQuota: DailyQuotaMetric;
  projectPageSpeedQuota: DailyQuotaMetric;
  projectFirestoreMonthlyUsd: number;
  projectFirestoreMonthlyBdt: number;
  totalDirectCloudUsd: number;
  totalDirectCloudBdt: number;
  totalPlatformOwnerUsd: number;
  totalPlatformOwnerBdt: number;
  hasFirestoreOverage: boolean;
  hasPageSpeedOverage: boolean;
  tierLevel: UsageTierLevel;
  usdToBdtRate: number;
  items: AdminCostSummaryItem[];
}

export function deriveDefaultInputForAdmin(
  admin: AdminCostSource,
  shared: SharedCloudCostSettings
): CloudCostInput {
  const safeRate = clampExchangeRate(shared.usdToBdtRate);
  if (admin.status === 'suspended') {
    return {
      monthlyAiReplies: 0,
      avgInputTokensPerReply: clampNonNegative(shared.avgInputTokensPerReply, 200_000),
      avgOutputTokensPerReply: clampNonNegative(shared.avgOutputTokensPerReply, 32_000),
      modelTier: GEMINI_MODEL_TIERS[shared.modelTier] ? shared.modelTier : 'flash_lite',
      useOwnApiKey: Boolean(admin.customModelKeyEnabled),
      dailyFirestoreReads: 0,
      dailyFirestoreWrites: 0,
      dailyRealtimeUpdates: 0,
      dailyPageSpeedChecks: 0,
      usdToBdtRate: safeRate,
    };
  }

  const planDefaults =
    admin.subscriptionPlan === 'pro'
      ? { replies: 15_000, reads: 35_000, writes: 12_000, realtime: 30_000, pageSpeed: 100 }
      : admin.subscriptionPlan === 'growth'
        ? { replies: 5_000, reads: 18_000, writes: 6_000, realtime: 15_000, pageSpeed: 50 }
        : admin.subscriptionPlan === 'payg'
          ? { replies: 2_500, reads: 12_000, writes: 4_000, realtime: 10_000, pageSpeed: 30 }
          : { replies: 1_500, reads: 8_000, writes: 2_500, realtime: 6_000, pageSpeed: 20 };

  const liveReplies =
    typeof admin.totalRepliesUsed === 'number' &&
    Number.isFinite(admin.totalRepliesUsed) &&
    admin.totalRepliesUsed > 0
      ? Math.round(admin.totalRepliesUsed)
      : planDefaults.replies;

  return {
    monthlyAiReplies: liveReplies,
    avgInputTokensPerReply: clampNonNegative(shared.avgInputTokensPerReply, 200_000),
    avgOutputTokensPerReply: clampNonNegative(shared.avgOutputTokensPerReply, 32_000),
    modelTier: GEMINI_MODEL_TIERS[shared.modelTier] ? shared.modelTier : 'flash_lite',
    useOwnApiKey: Boolean(admin.customModelKeyEnabled),
    dailyFirestoreReads: planDefaults.reads,
    dailyFirestoreWrites: planDefaults.writes,
    dailyRealtimeUpdates: planDefaults.realtime,
    dailyPageSpeedChecks: planDefaults.pageSpeed,
    usdToBdtRate: safeRate,
  };
}

export function calculateAllAdminsCloudCost(
  admins: AdminCostSource[],
  overridesByAdminId: Record<string, Partial<CloudCostInput>>,
  shared: SharedCloudCostSettings
): AllAdminsCloudCostSummary {
  const safeRate = clampExchangeRate(shared.usdToBdtRate);

  const rawItems = admins.map((admin) => {
    const baseInput = deriveDefaultInputForAdmin(admin, shared);
    const override = overridesByAdminId[admin.id];
    const hasOverride = Boolean(override && Object.keys(override).length > 0);
    const mergedInput: CloudCostInput = {
      ...baseInput,
      ...(override || {}),
      usdToBdtRate: safeRate,
    };
    const breakdown = calculateCloudCostEstimate(mergedInput);
    return {
      admin,
      input: breakdown.sanitizedInput,
      breakdown,
      isOverridden: hasOverride,
    };
  });

  const activeAdmins = rawItems.filter((i) => i.admin.status === 'active').length;
  const suspendedAdmins = rawItems.length - activeAdmins;
  const byokAdmins = rawItems.filter((i) => i.input.useOwnApiKey).length;

  const totalMonthlyAiReplies = rawItems.reduce((sum, i) => sum + i.input.monthlyAiReplies, 0);
  const totalMonthlyInputTokens = rawItems.reduce(
    (sum, i) => sum + i.breakdown.monthlyInputTokens,
    0
  );
  const totalMonthlyOutputTokens = rawItems.reduce(
    (sum, i) => sum + i.breakdown.monthlyOutputTokens,
    0
  );
  const totalDailyFirestoreReads = rawItems.reduce(
    (sum, i) => sum + i.input.dailyFirestoreReads,
    0
  );
  const totalDailyFirestoreWrites = rawItems.reduce(
    (sum, i) => sum + i.input.dailyFirestoreWrites,
    0
  );
  const totalDailyRealtimeUpdates = rawItems.reduce(
    (sum, i) => sum + i.input.dailyRealtimeUpdates,
    0
  );
  const totalDailyPageSpeedChecks = rawItems.reduce(
    (sum, i) => sum + i.input.dailyPageSpeedChecks,
    0
  );

  const geminiDirectUsd = roundUsd(
    rawItems.reduce((sum, i) => sum + i.breakdown.geminiDirectUsd, 0)
  );
  const geminiPlatformUsd = roundUsd(
    rawItems.reduce((sum, i) => sum + i.breakdown.geminiPlatformUsd, 0)
  );
  const geminiDirectBdt = Math.round(geminiDirectUsd * safeRate);
  const geminiPlatformBdt = Math.round(geminiPlatformUsd * safeRate);

  // Project-wide Firestore Enterprise & PageSpeed free tiers are shared across all admins
  const projectFirestoreReadsQuota = buildQuotaMetric({
    id: 'reads',
    labelBn: 'মোট Firestore রিড ইউনিট',
    labelEn: 'Total Firestore Read Units',
    unitLabelBn: '৪ KiB/ইউনিট',
    unitLabelEn: '4 KiB/unit',
    dailyUsage: totalDailyFirestoreReads,
    dailyFreeLimit: FIRESTORE_FREE_TIER_DAILY.readUnits,
    ratePerMillionUsd: FIRESTORE_ENTERPRISE_RATE_PER_MILLION_USD.readUnits,
  });

  const projectFirestoreWritesQuota = buildQuotaMetric({
    id: 'writes',
    labelBn: 'মোট Firestore রাইট ইউনিট',
    labelEn: 'Total Firestore Write Units',
    unitLabelBn: '১ KiB/ইউনিট',
    unitLabelEn: '1 KiB/unit',
    dailyUsage: totalDailyFirestoreWrites,
    dailyFreeLimit: FIRESTORE_FREE_TIER_DAILY.writeUnits,
    ratePerMillionUsd: FIRESTORE_ENTERPRISE_RATE_PER_MILLION_USD.writeUnits,
  });

  const projectFirestoreRealtimeQuota = buildQuotaMetric({
    id: 'realtime',
    labelBn: 'মোট রিয়েল-টাইম আপডেট ইউনিট',
    labelEn: 'Total Real-Time Update Units',
    unitLabelBn: '৪ KiB/পুশ',
    unitLabelEn: '4 KiB/push',
    dailyUsage: totalDailyRealtimeUpdates,
    dailyFreeLimit: FIRESTORE_FREE_TIER_DAILY.realtimeUpdateUnits,
    ratePerMillionUsd: FIRESTORE_ENTERPRISE_RATE_PER_MILLION_USD.realtimeUpdateUnits,
  });

  const projectPageSpeedQuota = buildQuotaMetric({
    id: 'pagespeed',
    labelBn: 'মোট PageSpeed Insights API',
    labelEn: 'Total PageSpeed Insights API',
    unitLabelBn: 'দৈনিক কুয়েরি',
    unitLabelEn: 'queries/day',
    dailyUsage: totalDailyPageSpeedChecks,
    dailyFreeLimit: PAGESPEED_FREE_DAILY_LIMIT,
    ratePerMillionUsd: 0,
  });

  const projectFirestoreMonthlyUsd = roundUsd(
    projectFirestoreReadsQuota.estimatedMonthlyUsd +
      projectFirestoreWritesQuota.estimatedMonthlyUsd +
      projectFirestoreRealtimeQuota.estimatedMonthlyUsd
  );
  const projectFirestoreMonthlyBdt = Math.round(projectFirestoreMonthlyUsd * safeRate);

  const totalDirectCloudUsd = roundUsd(geminiDirectUsd + projectFirestoreMonthlyUsd);
  const totalDirectCloudBdt = Math.round(totalDirectCloudUsd * safeRate);
  const totalPlatformOwnerUsd = roundUsd(geminiPlatformUsd + projectFirestoreMonthlyUsd);
  const totalPlatformOwnerBdt = Math.round(totalPlatformOwnerUsd * safeRate);

  const hasFirestoreOverage =
    projectFirestoreReadsQuota.dailyOverage > 0 ||
    projectFirestoreWritesQuota.dailyOverage > 0 ||
    projectFirestoreRealtimeQuota.dailyOverage > 0;
  const hasPageSpeedOverage = projectPageSpeedQuota.dailyOverage > 0;

  let tierLevel: UsageTierLevel = 'free_tier';
  if (totalPlatformOwnerUsd >= 25) {
    tierLevel = 'scale';
  } else if (totalPlatformOwnerUsd > 0 || hasFirestoreOverage) {
    tierLevel = 'low_usage';
  }

  const items: AdminCostSummaryItem[] = rawItems.map((item) => ({
    ...item,
    sharePercentOfPlatformCost:
      geminiPlatformUsd > 0
        ? Math.round((item.breakdown.geminiPlatformUsd / geminiPlatformUsd) * 100)
        : 0,
  }));

  return {
    totalAdmins: rawItems.length,
    activeAdmins,
    suspendedAdmins,
    byokAdmins,
    totalMonthlyAiReplies,
    totalMonthlyInputTokens,
    totalMonthlyOutputTokens,
    totalDailyFirestoreReads,
    totalDailyFirestoreWrites,
    totalDailyRealtimeUpdates,
    totalDailyPageSpeedChecks,
    geminiDirectUsd,
    geminiDirectBdt,
    geminiPlatformUsd,
    geminiPlatformBdt,
    projectFirestoreReadsQuota,
    projectFirestoreWritesQuota,
    projectFirestoreRealtimeQuota,
    projectPageSpeedQuota,
    projectFirestoreMonthlyUsd,
    projectFirestoreMonthlyBdt,
    totalDirectCloudUsd,
    totalDirectCloudBdt,
    totalPlatformOwnerUsd,
    totalPlatformOwnerBdt,
    hasFirestoreOverage,
    hasPageSpeedOverage,
    tierLevel,
    usdToBdtRate: safeRate,
    items,
  };
}
