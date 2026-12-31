import {
  DEFAULT_USD_TO_BDT,
  FIRESTORE_ENTERPRISE_RATE_PER_MILLION_USD,
  FIRESTORE_FREE_TIER_DAILY,
  GEMINI_MODEL_TIERS,
  PAGESPEED_FREE_DAILY_LIMIT,
  type GeminiModelTierId,
} from './cloudCostCalculator';
import { GATEWAY_UNIT_COSTS_BDT } from './adminServices';
import {
  getPlatformTtsSpec,
  PLATFORM_TTS_SERVICE_CATALOG,
  type PlatformTtsServiceId,
} from './ttsProviders';
import {
  getPlatformSttSpec,
  PLATFORM_STT_SERVICE_CATALOG,
  type PlatformSttServiceId,
} from './sttProviders';

export type CostServiceCategory = 'google_ai' | 'firebase_free' | 'gateways' | 'custom';
export type CostServiceMode = 'live' | 'free' | 'sandbox' | 'custom';
export type CostCurrency = 'USD' | 'BDT';
export type TtsModelTierId = PlatformTtsServiceId;
export type SttModelTierId = PlatformSttServiceId;

export interface PlatformHealthFlags {
  aiConfigured?: boolean;
  azureTtsConfigured?: boolean;
  gcloudTtsConfigured?: boolean;
  groqSttConfigured?: boolean;
  activeTtsService?: PlatformTtsServiceId;
  activeSttService?: PlatformSttServiceId;
  bdCourierConfigured?: boolean;
  smsConfigured?: boolean;
  smsProvider?: string;
  bkashConfigured?: boolean;
  nagadConfigured?: boolean;
  voiceCallingConfigured?: boolean;
  voiceCallProvider?: string;
  whatsappConfigured?: boolean;
  sandboxMode?: {
    bkash?: boolean;
    nagad?: boolean;
    sms?: boolean;
    courier?: boolean;
    voiceCall?: boolean;
  };
}

export interface LivePlatformUsageSeeds {
  geminiReplies: number;
  smsSent: number;
  voiceCalls: number;
  courierChecks: number;
  totalOrdersCount: number;
  totalProductsCount: number;
  totalCustomersCount: number;
  activeAdminsCount: number;
  totalMrrBdt: number;
  paidInvoiceVolumeBdt: number;
}

export interface ServiceCostDefinition {
  id: string;
  category: CostServiceCategory;
  titleBn: string;
  titleEn: string;
  subtitleBn: string;
  subtitleEn: string;
  unitLabelBn: string;
  unitLabelEn: string;
  currency: CostCurrency;
  /** Default unit rate in `currency` per `rateBasis` units (e.g. per 1, per 1,000,000, etc.) */
  defaultRate: number;
  rateBasis: number;
  rateUnitLabelBn: string;
  rateUnitLabelEn: string;
  defaultMonthlyLimit: number;
  isUnlimitedFree?: boolean;
  defaultActive: boolean;
  /** If true, this service tracks usage as a percentage of volume (e.g. payment gateway fee) */
  isPercentOfVolume?: boolean;
  noteBn: string;
  noteEn: string;
}

export interface CustomCostServiceItem {
  id: string;
  title: string;
  subtitle?: string;
  unitLabel: string;
  currency: CostCurrency;
  used: number;
  monthlyLimit: number;
  rate: number;
  rateBasis: number;
  monthlyBudgetCapBdt?: number;
  active: boolean;
}

export interface ServiceOverrideEntry {
  active?: boolean;
  used?: number;
  monthlyLimit?: number;
  rate?: number;
  /** Optional per-service monthly budget cap in BDT (0 = unset) */
  monthlyBudgetCapBdt?: number;
}

export interface BudgetAlertHistoryItem {
  id: string;
  sentAt: string;
  recipientEmail: string;
  channel: 'email' | 'push' | 'email+push';
  deliveryStatus: 'sent' | 'logged' | 'push_only' | 'failed';
  thresholdPct: number;
  summary: string;
  triggeredCount: number;
}

export interface AllCostsTrackerState {
  usdToBdtRate: number;
  elapsedDays: number;
  daysInMonth: number;
  geminiModelTier: GeminiModelTierId;
  ttsModelTier: TtsModelTierId;
  sttModelTier?: SttModelTierId;
  avgInputTokensPerReply: number;
  avgOutputTokensPerReply: number;
  /** Global monthly budget cap in BDT (0 = unset) */
  globalMonthlyBudgetCapBdt: number;
  /** Global monthly Gemini API token cap (0 = unset) */
  geminiMonthlyTokenCap: number;
  /** Alert threshold percentage (default 80%) */
  alertThresholdPct: number;
  /** Super Admin recipient email for budget/token alerts */
  alertEmail: string;
  emailAlertsEnabled: boolean;
  pushAlertsEnabled: boolean;
  /** When true, any service that breaches its alert threshold is automatically paused/stopped until resumed or auto-stop is disabled */
  autoStopOnAlert: boolean;
  /** Service IDs manually continued by Super Admin even while an alert is active */
  manuallyContinuedIds: string[];
  lastAlertSignature?: string;
  lastAlertSentAt?: string;
  alertHistory: BudgetAlertHistoryItem[];
  overrides: Record<string, ServiceOverrideEntry>;
  customItems: CustomCostServiceItem[];
}

export interface ComputedServiceCostRow {
  id: string;
  category: CostServiceCategory;
  isCustom: boolean;
  titleBn: string;
  titleEn: string;
  subtitleBn: string;
  subtitleEn: string;
  unitLabelBn: string;
  unitLabelEn: string;
  rateUnitLabelBn: string;
  rateUnitLabelEn: string;
  currency: CostCurrency;
  mode: CostServiceMode;
  active: boolean;
  used: number;
  autoUsed: number;
  isUsedOverridden: boolean;
  monthlyLimit: number;
  isUnlimitedFree: boolean;
  left: number;
  utilizationPct: number;
  overage: number;
  rate: number;
  rateBasis: number;
  isPercentOfVolume: boolean;
  costSoFarUsd: number;
  costSoFarBdt: number;
  dailyPace: number;
  projectedMonthEndUsage: number;
  projectedOverage: number;
  projectedMonthEndCostUsd: number;
  projectedMonthEndCostBdt: number;
  daysUntilExhausted: number | null;
  monthlyBudgetCapBdt: number;
  budgetUtilizationPct: number;
  projectedBudgetPct: number;
  isBudgetAlert: boolean;
  isAutoStopped: boolean;
  isManuallyContinued: boolean;
  alertReason: 'none' | 'budget_cap' | 'quota_threshold' | 'token_cap';
  alertPct: number;
  status: 'free' | 'ok' | 'warning' | 'over' | 'inactive' | 'stopped';
  noteBn: string;
  noteEn: string;
}

export interface TriggeredBudgetAlertItem {
  id: string;
  titleBn: string;
  titleEn: string;
  reason: 'budget_cap' | 'quota_threshold' | 'token_cap' | 'global_budget_cap';
  utilizationPct: number;
  usedLabel: string;
  limitLabel: string;
  spentBdt: number;
  projectedBdt: number;
  capBdt: number;
  autoStopped?: boolean;
}

export interface BudgetAlertEvaluation {
  thresholdPct: number;
  estimatedMonthlyTokensUsed: number;
  geminiMonthlyTokenCap: number;
  tokenUtilizationPct: number;
  isGlobalTokenAlert: boolean;
  globalMonthlyBudgetCapBdt: number;
  globalBudgetUtilizationPct: number;
  globalProjectedBudgetPct: number;
  isGlobalBudgetAlert: boolean;
  triggeredServices: TriggeredBudgetAlertItem[];
  hasAnyAlert: boolean;
  signature: string;
}

export interface AllCostsTrackerSummary {
  elapsedDays: number;
  daysInMonth: number;
  remainingDays: number;
  usdToBdtRate: number;
  totalServicesCount: number;
  activeServicesCount: number;
  liveServicesCount: number;
  freeServicesCount: number;
  sandboxServicesCount: number;
  warningCount: number;
  overLimitCount: number;
  alertedServicesCount: number;
  stoppedServicesCount: number;
  autoStopOnAlert: boolean;
  autoStoppedServiceIds: string[];
  alertThresholdPct: number;
  estimatedGeminiTokensUsed: number;
  estimatedProjectedGeminiTokens: number;
  totalCostSoFarUsd: number;
  totalCostSoFarBdt: number;
  totalProjectedMonthEndUsd: number;
  totalProjectedMonthEndBdt: number;
  dailyBurnRateBdt: number;
  totalMonthlyMrrBdt: number;
  projectedNetMarginBdt: number;
  projectedMarginPct: number;
  rows: ComputedServiceCostRow[];
  activeRows: ComputedServiceCostRow[];
  categoryTotals: Record<
    CostServiceCategory,
    { soFarBdt: number; projectedBdt: number; activeCount: number; totalCount: number }
  >;
}

export const TTS_MODEL_RATES_PER_MINUTE_USD: Record<
  TtsModelTierId,
  {
    labelBn: string;
    labelEn: string;
    usdPerMinute: number;
    freeMonthlyMinutes: number;
  }
> = {
  flash_lite_tts: {
    labelBn: 'Gemini Flash-Lite TTS (সাশ্রয়ী · PAYG)',
    labelEn: 'Gemini Flash-Lite TTS (Budget · PAYG)',
    usdPerMinute: PLATFORM_TTS_SERVICE_CATALOG.flash_lite_tts.usdPerMinute,
    freeMonthlyMinutes: PLATFORM_TTS_SERVICE_CATALOG.flash_lite_tts.freeMonthlyMinutes,
  },
  flash_hd_tts: {
    labelBn: 'Gemini Flash HD TTS (প্রিমিয়াম · PAYG)',
    labelEn: 'Gemini Flash HD TTS (Premium · PAYG)',
    usdPerMinute: PLATFORM_TTS_SERVICE_CATALOG.flash_hd_tts.usdPerMinute,
    freeMonthlyMinutes: PLATFORM_TTS_SERVICE_CATALOG.flash_hd_tts.freeMonthlyMinutes,
  },
  azure_neural_tts: {
    labelBn: 'Azure Speech Neural TTS (৫০০K অক্ষর ফ্রি · bn-BD)',
    labelEn: 'Azure Speech Neural TTS (500K Chars Free · bn-BD)',
    usdPerMinute: PLATFORM_TTS_SERVICE_CATALOG.azure_neural_tts.usdPerMinute,
    freeMonthlyMinutes: PLATFORM_TTS_SERVICE_CATALOG.azure_neural_tts.freeMonthlyMinutes,
  },
  gcloud_standard_tts: {
    labelBn: 'Google Cloud Standard TTS (৪M অক্ষর ফ্রি · সবচেয়ে সস্তা)',
    labelEn: 'Google Cloud Standard TTS (4M Chars Free · Cheapest)',
    usdPerMinute: PLATFORM_TTS_SERVICE_CATALOG.gcloud_standard_tts.usdPerMinute,
    freeMonthlyMinutes: PLATFORM_TTS_SERVICE_CATALOG.gcloud_standard_tts.freeMonthlyMinutes,
  },
  gcloud_wavenet_tts: {
    labelBn: 'Google Cloud WaveNet TTS (১M অক্ষর ফ্রি · উন্নত)',
    labelEn: 'Google Cloud WaveNet TTS (1M Chars Free · Enhanced)',
    usdPerMinute: PLATFORM_TTS_SERVICE_CATALOG.gcloud_wavenet_tts.usdPerMinute,
    freeMonthlyMinutes: PLATFORM_TTS_SERVICE_CATALOG.gcloud_wavenet_tts.freeMonthlyMinutes,
  },
};

export const STT_MODEL_RATES_PER_MINUTE_USD: Record<
  SttModelTierId,
  {
    labelBn: string;
    labelEn: string;
    usdPerMinute: number;
    freeMonthlyMinutes: number;
  }
> = {
  gemini_transcribe: {
    labelBn: 'Gemini 3.5 Transcribe (বর্তমান · PAYG)',
    labelEn: 'Gemini 3.5 Transcribe (Current · PAYG)',
    usdPerMinute: PLATFORM_STT_SERVICE_CATALOG.gemini_transcribe.usdPerMinute,
    freeMonthlyMinutes: PLATFORM_STT_SERVICE_CATALOG.gemini_transcribe.freeMonthlyMinutes,
  },
  web_speech_api: {
    labelBn: 'ব্রাউজার Web Speech API (৳০ লাইভ মাইক STT)',
    labelEn: 'Browser Web Speech API ($0 Live Mic STT)',
    usdPerMinute: PLATFORM_STT_SERVICE_CATALOG.web_speech_api.usdPerMinute,
    freeMonthlyMinutes: PLATFORM_STT_SERVICE_CATALOG.web_speech_api.freeMonthlyMinutes,
  },
  groq_whisper_v3: {
    labelBn: 'Groq Whisper Large v3 (৪৮০ মি. ফ্রি · ৳০.২২/মি.)',
    labelEn: 'Groq Whisper Large v3 (480m Free · Low Cost)',
    usdPerMinute: PLATFORM_STT_SERVICE_CATALOG.groq_whisper_v3.usdPerMinute,
    freeMonthlyMinutes: PLATFORM_STT_SERVICE_CATALOG.groq_whisper_v3.freeMonthlyMinutes,
  },
};

export function getCurrentCalendarBillingInfo(now = new Date()): {
  elapsedDays: number;
  daysInMonth: number;
} {
  const year = now.getFullYear();
  const month = now.getMonth();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const elapsedDays = Math.min(daysInMonth, Math.max(1, now.getDate()));
  return { elapsedDays, daysInMonth };
}

export function computeGeminiCostPerReplyUsd(
  modelTier: GeminiModelTierId,
  avgInputTokens: number,
  avgOutputTokens: number
): number {
  const tier = GEMINI_MODEL_TIERS[modelTier] || GEMINI_MODEL_TIERS.flash_lite;
  const safeIn = Math.max(0, Number.isFinite(avgInputTokens) ? avgInputTokens : 1200);
  const safeOut = Math.max(0, Number.isFinite(avgOutputTokens) ? avgOutputTokens : 250);
  return (
    (safeIn / 1_000_000) * tier.inputPerMillionUsd +
    (safeOut / 1_000_000) * tier.outputPerMillionUsd
  );
}

export function getBuiltInServiceDefinitions(params: {
  geminiModelTier: GeminiModelTierId;
  ttsModelTier: TtsModelTierId;
  sttModelTier?: SttModelTierId;
  avgInputTokensPerReply: number;
  avgOutputTokensPerReply: number;
}): ServiceCostDefinition[] {
  const model = GEMINI_MODEL_TIERS[params.geminiModelTier] || GEMINI_MODEL_TIERS.flash_lite;
  const per1kRepliesUsd =
    Math.round(
      computeGeminiCostPerReplyUsd(
        params.geminiModelTier,
        params.avgInputTokensPerReply,
        params.avgOutputTokensPerReply
      ) *
        1000 *
        10000
    ) / 10000;
  const ttsSpec = getPlatformTtsSpec(params.ttsModelTier);
  const sttSpec = getPlatformSttSpec(params.sttModelTier);

  return [
    {
      id: 'gemini_text',
      category: 'google_ai',
      titleBn: `Gemini API — টেক্সট ও AI রিপ্লাই (${model.labelBn})`,
      titleEn: `Gemini API — Text & AI Replies (${model.labelEn})`,
      subtitleBn: 'ইনবক্স রিপ্লাই, SEO ও গ্রোথ বিশ্লেষণ (BYOK ছাড়া সুপার অ্যাডমিনের বিল)',
      subtitleEn: 'Inbox replies, SEO & growth insights (Owner billed unless merchant uses BYOK)',
      unitLabelBn: 'রিপ্লাই',
      unitLabelEn: 'replies',
      currency: 'USD',
      defaultRate: per1kRepliesUsd,
      rateBasis: 1000,
      rateUnitLabelBn: '/১K রিপ্লাই',
      rateUnitLabelEn: '/1K replies',
      defaultMonthlyLimit: 0,
      defaultActive: true,
      noteBn: `$${model.inputPerMillionUsd}/1M ইনপুট · $${model.outputPerMillionUsd}/1M আউটপুট`,
      noteEn: `$${model.inputPerMillionUsd}/1M input · $${model.outputPerMillionUsd}/1M output`,
    },
    {
      id: 'gemini_transcribe',
      category: 'google_ai',
      titleBn: sttSpec.titleBn,
      titleEn: sttSpec.titleEn,
      subtitleBn: sttSpec.subtitleBn,
      subtitleEn: sttSpec.subtitleEn,
      unitLabelBn: 'মিনিট',
      unitLabelEn: 'minutes',
      currency: 'USD',
      defaultRate: sttSpec.usdPerMinute,
      rateBasis: 1,
      rateUnitLabelBn: '/মিনিট',
      rateUnitLabelEn: '/min',
      defaultMonthlyLimit: sttSpec.freeMonthlyMinutes,
      isUnlimitedFree: sttSpec.isUnlimitedFree,
      defaultActive: true,
      noteBn: sttSpec.noteBn,
      noteEn: sttSpec.noteEn,
    },
    {
      id: 'gemini_tts',
      category: 'google_ai',
      titleBn: ttsSpec.titleBn,
      titleEn: ttsSpec.titleEn,
      subtitleBn: ttsSpec.subtitleBn,
      subtitleEn: ttsSpec.subtitleEn,
      unitLabelBn: 'মিনিট',
      unitLabelEn: 'minutes',
      currency: 'USD',
      defaultRate: ttsSpec.usdPerMinute,
      rateBasis: 1,
      rateUnitLabelBn: '/মিনিট',
      rateUnitLabelEn: '/min',
      defaultMonthlyLimit: ttsSpec.freeMonthlyMinutes,
      defaultActive: true,
      noteBn: ttsSpec.noteBn,
      noteEn: ttsSpec.noteEn,
    },
    {
      id: 'cloud_run',
      category: 'google_ai',
      titleBn: 'Cloud Run / Node সার্ভার হোস্টিং',
      titleEn: 'Cloud Run / Node Server Hosting',
      subtitleBn: 'মাসিক ২০ লাখ রিকোয়েস্ট ফ্রি টিয়ার (অতিরিক্ত হলে পে-অ্যাজ-ইউ-গো)',
      subtitleEn: '2M free requests/mo (pay-as-you-go beyond free allowance)',
      unitLabelBn: 'রিকোয়েস্ট',
      unitLabelEn: 'requests',
      currency: 'USD',
      defaultRate: 0.4,
      rateBasis: 1_000_000,
      rateUnitLabelBn: '/১M রিকো.',
      rateUnitLabelEn: '/1M req',
      defaultMonthlyLimit: 2_000_000,
      defaultActive: true,
      noteBn: '১৮০K vCPU-সেকেন্ড ও ৩৬০K GiB-সেকেন্ড ফ্রি/মাস (রিজিয়ন ভেদে সামান্য ইগ্রেস চার্জ হতে পারে)',
      noteEn: 'Includes 180K vCPU-s & 360K GiB-s free/mo (egress varies by region)',
    },
    {
      id: 'firestore_reads',
      category: 'firebase_free',
      titleBn: 'Cloud Firestore — রিড ইউনিট',
      titleEn: 'Cloud Firestore — Read Units',
      subtitleBn: 'দৈনিক ৫০K ফ্রি (মাসিক ~১৫ লাখ শেয়ার্ড)',
      subtitleEn: '50K/day free (~1.5M/mo shared across all admins)',
      unitLabelBn: 'রিড',
      unitLabelEn: 'reads',
      currency: 'USD',
      defaultRate: FIRESTORE_ENTERPRISE_RATE_PER_MILLION_USD.readUnits,
      rateBasis: 1_000_000,
      rateUnitLabelBn: '/১M রিড',
      rateUnitLabelEn: '/1M reads',
      defaultMonthlyLimit: FIRESTORE_FREE_TIER_DAILY.readUnits * 30,
      defaultActive: true,
      noteBn: 'ফ্রি সীমার ভেতরে $০; অতিরিক্ত অংশে বিল',
      noteEn: '$0 inside free quota; billed on overage only',
    },
    {
      id: 'firestore_writes',
      category: 'firebase_free',
      titleBn: 'Cloud Firestore — রাইট ইউনিট',
      titleEn: 'Cloud Firestore — Write Units',
      subtitleBn: 'দৈনিক ৪০K ফ্রি (মাসিক ~১২ লাখ শেয়ার্ড)',
      subtitleEn: '40K/day free (~1.2M/mo shared across all admins)',
      unitLabelBn: 'রাইট',
      unitLabelEn: 'writes',
      currency: 'USD',
      defaultRate: FIRESTORE_ENTERPRISE_RATE_PER_MILLION_USD.writeUnits,
      rateBasis: 1_000_000,
      rateUnitLabelBn: '/১M রাইট',
      rateUnitLabelEn: '/1M writes',
      defaultMonthlyLimit: FIRESTORE_FREE_TIER_DAILY.writeUnits * 30,
      defaultActive: true,
      noteBn: 'অর্ডার, প্রোডাক্ট, সেটিংস ও চ্যাট সেভ',
      noteEn: 'Orders, products, settings & message writes',
    },
    {
      id: 'firestore_realtime',
      category: 'firebase_free',
      titleBn: 'Cloud Firestore — রিয়েল-টাইম আপডেট',
      titleEn: 'Cloud Firestore — Real-Time Updates',
      subtitleBn: 'দৈনিক ৫০K ফ্রি (মাসিক ~১৫ লাখ শেয়ার্ড)',
      subtitleEn: '50K/day free (~1.5M/mo shared across all admins)',
      unitLabelBn: 'আপডেট',
      unitLabelEn: 'updates',
      currency: 'USD',
      defaultRate: FIRESTORE_ENTERPRISE_RATE_PER_MILLION_USD.realtimeUpdateUnits,
      rateBasis: 1_000_000,
      rateUnitLabelBn: '/১M পুশ',
      rateUnitLabelEn: '/1M pushes',
      defaultMonthlyLimit: FIRESTORE_FREE_TIER_DAILY.realtimeUpdateUnits * 30,
      defaultActive: true,
      noteBn: 'লাইভ ইনবক্স ও অর্ডার লিসেনার সিঙ্ক',
      noteEn: 'Live inbox & order listener pushes',
    },
    {
      id: 'firebase_auth',
      category: 'firebase_free',
      titleBn: 'Firebase Authentication (লগইন)',
      titleEn: 'Firebase Authentication (Sign-In)',
      subtitleBn: 'Google ও Email/Password লগইন সম্পূর্ণ ফ্রি',
      subtitleEn: 'Google & Email/Password sign-ins included free',
      unitLabelBn: 'লগইন',
      unitLabelEn: 'logins',
      currency: 'USD',
      defaultRate: 0,
      rateBasis: 1,
      rateUnitLabelBn: 'ফ্রি',
      rateUnitLabelEn: 'free',
      defaultMonthlyLimit: 0,
      isUnlimitedFree: true,
      defaultActive: true,
      noteBn: 'SMS OTP চালু না করলে কোনো খরচ নেই',
      noteEn: '$0 unless paid SMS/phone OTP is enabled',
    },
    {
      id: 'ga4_gsc_oauth',
      category: 'firebase_free',
      titleBn: 'GA4, Search Console ও Google OAuth',
      titleEn: 'GA4, Search Console & Google OAuth',
      subtitleBn: 'নিজের Cloud প্রজেক্ট OAuth Client-এ ফ্রি Google API',
      subtitleEn: 'Free Google APIs via your Cloud OAuth Client',
      unitLabelBn: 'কুয়েরি',
      unitLabelEn: 'queries',
      currency: 'USD',
      defaultRate: 0,
      rateBasis: 1,
      rateUnitLabelBn: 'ফ্রি',
      rateUnitLabelEn: 'free',
      defaultMonthlyLimit: 0,
      isUnlimitedFree: true,
      defaultActive: true,
      noteBn: 'SEO রিপোর্ট ও অ্যানালিটিক্স ড্যাশবোর্ড সিঙ্ক',
      noteEn: 'SEO reports & analytics sync',
    },
    {
      id: 'pagespeed',
      category: 'firebase_free',
      titleBn: 'PageSpeed Insights API',
      titleEn: 'PageSpeed Insights API',
      subtitleBn: 'দৈনিক ২৫,০০০ কুয়েরি ফ্রি (মাসিক ৭.৫ লাখ)',
      subtitleEn: '25,000 queries/day free (~750K/mo)',
      unitLabelBn: 'চেক',
      unitLabelEn: 'checks',
      currency: 'USD',
      defaultRate: 0,
      rateBasis: 1,
      rateUnitLabelBn: 'ফ্রি',
      rateUnitLabelEn: 'free',
      defaultMonthlyLimit: PAGESPEED_FREE_DAILY_LIMIT * 30,
      defaultActive: true,
      noteBn: 'API কি সেট করলে দৈনিক ফ্রি কোটা প্রযোজ্য',
      noteEn: 'Uses 25K/day free quota with your API key',
    },
    {
      id: 'bulk_sms',
      category: 'gateways',
      titleBn: 'Bulk SMS (BDBulkSMS / BulkSMSBD / AlphaSMS)',
      titleEn: 'Bulk SMS (BDBulkSMS / BulkSMSBD / AlphaSMS)',
      subtitleBn: 'অর্ডার কনফার্মেশন ও কুরিয়ার ট্র্যাকিং SMS',
      subtitleEn: 'Order confirmation & courier tracking SMS',
      unitLabelBn: 'SMS',
      unitLabelEn: 'SMS',
      currency: 'BDT',
      defaultRate: GATEWAY_UNIT_COSTS_BDT.bdbulkPerSms,
      rateBasis: 1,
      rateUnitLabelBn: '/SMS',
      rateUnitLabelEn: '/SMS',
      defaultMonthlyLimit: 0,
      defaultActive: true,
      noteBn: 'স্যান্ডবক্স মোডে $০; লাইভ গেটওয়ে ব্যালেন্স থেকে কাটে',
      noteEn: '৳0 in sandbox mode; billed by SMS gateway when live',
    },
    {
      id: 'voice_obd',
      category: 'gateways',
      titleBn: 'ভয়েস কল / OBD (MuthoFun / Voice / Twilio)',
      titleEn: 'Voice Call / OBD (MuthoFun / Voice / Twilio)',
      subtitleBn: 'আউটবাউন্ড অর্ডার কনফার্মেশন কল চার্জ',
      subtitleEn: 'Outbound order confirmation telecom calls',
      unitLabelBn: 'কল',
      unitLabelEn: 'calls',
      currency: 'BDT',
      defaultRate: GATEWAY_UNIT_COSTS_BDT.muthofunPerCall,
      rateBasis: 1,
      rateUnitLabelBn: '/কল',
      rateUnitLabelEn: '/call',
      defaultMonthlyLimit: 0,
      defaultActive: true,
      noteBn: 'স্যান্ডবক্স মোডে $০; লাইভ ক্যারিয়ার রেট অনুযায়ী কাটে',
      noteEn: '৳0 in sandbox mode; billed per carrier call when live',
    },
    {
      id: 'bdcourier',
      category: 'gateways',
      titleBn: 'BDCourier ফ্রড চেক API',
      titleEn: 'BDCourier Fraud Check API',
      subtitleBn: 'কাস্টমার ডেলিভারি সাকসেস রেট যাচাই',
      subtitleEn: 'Customer delivery success-rate lookup',
      unitLabelBn: 'চেক',
      unitLabelEn: 'checks',
      currency: 'BDT',
      defaultRate: GATEWAY_UNIT_COSTS_BDT.bdcourierPerCheck,
      rateBasis: 1,
      rateUnitLabelBn: '/চেক',
      rateUnitLabelEn: '/check',
      defaultMonthlyLimit: 0,
      defaultActive: true,
      noteBn: 'লাইভ API কি থাকলে প্ল্যান অনুযায়ী কাটে',
      noteEn: 'Billed per lookup plan when live key is active',
    },
    {
      id: 'whatsapp_meta',
      category: 'gateways',
      titleBn: 'WhatsApp / Meta Cloud API',
      titleEn: 'WhatsApp / Meta Cloud API',
      subtitleBn: 'মাসিক ১,০০০ সার্ভিস মেসেজ ফ্রি (এরপর টেমপ্লেট ফি)',
      subtitleEn: '1,000 service conversations/mo free (template fees beyond)',
      unitLabelBn: 'মেসেজ',
      unitLabelEn: 'msgs',
      currency: 'USD',
      defaultRate: 0.008,
      rateBasis: 1,
      rateUnitLabelBn: '/মেসেজ',
      rateUnitLabelEn: '/msg',
      defaultMonthlyLimit: 1_000,
      defaultActive: false,
      noteBn: 'যার Meta টোকেন যুক্ত তার অ্যাকাউন্টে বিল হয়',
      noteEn: 'Billed to the connected Meta Business account',
    },
    {
      id: 'payment_gateway',
      category: 'gateways',
      titleBn: 'পেমেন্ট গেটওয়ে ফি (bKash / Nagad)',
      titleEn: 'Payment Gateway Fee (bKash / Nagad)',
      subtitleBn: 'পেইড ইনভয়েস ভলিউমের ওপর শতাংশ চার্জ',
      subtitleEn: 'Percentage fee on live paid invoice volume',
      unitLabelBn: '৳ ভলিউম',
      unitLabelEn: 'BDT vol',
      currency: 'BDT',
      defaultRate: 1.5,
      rateBasis: 100,
      rateUnitLabelBn: '% ফি',
      rateUnitLabelEn: '% fee',
      defaultMonthlyLimit: 0,
      defaultActive: true,
      isPercentOfVolume: true,
      noteBn: 'স্যান্ডবক্স মোডে ৳০; লাইভ কালেকশনে ~১.৫% ফি রেফারেন্স',
      noteEn: '৳0 in sandbox; ~1.5% reference fee on live payments',
    },
  ];
}

export function deriveAutoUsedByService(
  live: LivePlatformUsageSeeds,
  daysElapsed: number
): Record<string, number> {
  const safeDays = Math.max(1, daysElapsed);
  const baseEntities = live.totalOrdersCount + live.totalProductsCount + live.totalCustomersCount;
  // Estimate Firestore & Cloud Run baseline from real entity/reply activity when real Cloud Monitoring isn't connected.
  const estReads = Math.max(0, live.geminiReplies * 6 + baseEntities * 18 + live.activeAdminsCount * 400 * safeDays);
  const estWrites = Math.max(0, live.geminiReplies * 2 + live.totalOrdersCount * 5 + live.totalProductsCount * 2);
  const estRealtime = Math.max(0, live.geminiReplies * 3 + live.totalOrdersCount * 4);
  const estRequests = Math.max(0, live.geminiReplies * 3 + live.smsSent + live.voiceCalls + live.courierChecks + live.activeAdminsCount * 120 * safeDays);
  const estTranscribeMins = Math.max(0, Math.round(live.voiceCalls * 0.6));
  const estTtsMins = Math.max(0, Math.round(live.voiceCalls * 0.8));

  return {
    gemini_text: Math.max(0, Math.round(live.geminiReplies)),
    gemini_transcribe: estTranscribeMins,
    gemini_tts: estTtsMins,
    cloud_run: Math.round(estRequests),
    firestore_reads: Math.round(estReads),
    firestore_writes: Math.round(estWrites),
    firestore_realtime: Math.round(estRealtime),
    firebase_auth: Math.max(0, live.activeAdminsCount * safeDays),
    ga4_gsc_oauth: Math.max(0, live.activeAdminsCount * safeDays * 2),
    pagespeed: 0,
    bulk_sms: Math.max(0, Math.round(live.smsSent)),
    voice_obd: Math.max(0, Math.round(live.voiceCalls)),
    bdcourier: Math.max(0, Math.round(live.courierChecks)),
    whatsapp_meta: 0,
    payment_gateway: Math.max(0, Math.round(live.paidInvoiceVolumeBdt)),
  };
}

function resolveServiceMode(
  id: string,
  def: ServiceCostDefinition,
  health?: PlatformHealthFlags,
  ttsModelTier?: TtsModelTierId,
  sttModelTier?: SttModelTierId
): CostServiceMode {
  if (def.isUnlimitedFree) return 'free';
  if (!health) return def.defaultActive ? 'live' : 'sandbox';
  switch (id) {
    case 'gemini_text':
      return health.aiConfigured ? 'live' : 'sandbox';
    case 'gemini_transcribe': {
      const sttSpec = getPlatformSttSpec(sttModelTier);
      if (sttSpec.provider === 'browser') return 'free';
      if (sttSpec.provider === 'groq') return health.groqSttConfigured ? 'live' : 'sandbox';
      return health.aiConfigured ? 'live' : 'sandbox';
    }
    case 'gemini_tts': {
      const ttsSpec = getPlatformTtsSpec(ttsModelTier);
      if (ttsSpec.provider === 'azure') return health.azureTtsConfigured ? 'live' : 'sandbox';
      if (ttsSpec.provider === 'gcloud') return health.gcloudTtsConfigured ? 'live' : 'sandbox';
      return health.aiConfigured ? 'live' : 'sandbox';
    }
    case 'bulk_sms':
      return health.smsConfigured ? 'live' : 'sandbox';
    case 'voice_obd':
      return health.voiceCallingConfigured ? 'live' : 'sandbox';
    case 'bdcourier':
      return health.bdCourierConfigured ? 'live' : 'sandbox';
    case 'whatsapp_meta':
      return health.whatsappConfigured ? 'live' : 'sandbox';
    case 'payment_gateway':
      return health.bkashConfigured || health.nagadConfigured ? 'live' : 'sandbox';
    case 'cloud_run':
    case 'firestore_reads':
    case 'firestore_writes':
    case 'firestore_realtime':
    case 'pagespeed':
      return 'live';
    default:
      return def.defaultActive ? 'live' : 'sandbox';
  }
}

export function calculateBillableAmount(
  units: number,
  monthlyLimit: number,
  rate: number,
  rateBasis: number,
  isUnlimitedFree?: boolean
): number {
  if (isUnlimitedFree || rate <= 0 || units <= 0) return 0;
  const safeBasis = rateBasis > 0 ? rateBasis : 1;
  const billableUnits = monthlyLimit > 0 ? Math.max(0, units - monthlyLimit) : Math.max(0, units);
  return Math.round(((billableUnits / safeBasis) * rate) * 10000) / 10000;
}

export function getDefaultAllCostsTrackerState(
  now = new Date(),
  defaultAlertEmail = ''
): AllCostsTrackerState {
  const { elapsedDays, daysInMonth } = getCurrentCalendarBillingInfo(now);
  return {
    usdToBdtRate: DEFAULT_USD_TO_BDT,
    elapsedDays,
    daysInMonth,
    geminiModelTier: 'flash_lite',
    ttsModelTier: 'flash_lite_tts',
    sttModelTier: 'gemini_transcribe',
    avgInputTokensPerReply: 1200,
    avgOutputTokensPerReply: 250,
    globalMonthlyBudgetCapBdt: 0,
    geminiMonthlyTokenCap: 0,
    alertThresholdPct: 80,
    alertEmail: defaultAlertEmail,
    emailAlertsEnabled: true,
    pushAlertsEnabled: true,
    autoStopOnAlert: true,
    manuallyContinuedIds: [],
    alertHistory: [],
    overrides: {},
    customItems: [],
  };
}

export function computeAllPlatformCosts(params: {
  state: AllCostsTrackerState;
  live: LivePlatformUsageSeeds;
  health?: PlatformHealthFlags;
}): AllCostsTrackerSummary {
  const { state, live, health } = params;
  const usdToBdtRate = Math.min(500, Math.max(1, Number(state.usdToBdtRate) || DEFAULT_USD_TO_BDT));
  const daysInMonth = Math.min(31, Math.max(28, Math.round(Number(state.daysInMonth) || 30)));
  const elapsedDays = Math.min(daysInMonth, Math.max(1, Math.round(Number(state.elapsedDays) || 1)));
  const remainingDays = Math.max(0, daysInMonth - elapsedDays);
  const alertThresholdPct = Math.min(100, Math.max(10, Math.round(Number(state.alertThresholdPct) || 80)));
  const avgTokensPerReply =
    Math.max(0, Number(state.avgInputTokensPerReply) || 1200) +
    Math.max(0, Number(state.avgOutputTokensPerReply) || 250);
  const geminiTokenCap = Math.max(0, Math.round(Number(state.geminiMonthlyTokenCap) || 0));
  const autoStopOnAlert = state.autoStopOnAlert !== false;
  const manuallyContinuedSet = new Set(
    Array.isArray(state.manuallyContinuedIds) ? state.manuallyContinuedIds : []
  );
  const globalCapBdt = Math.max(0, Math.round(Number(state.globalMonthlyBudgetCapBdt) || 0));

  const defs = getBuiltInServiceDefinitions({
    geminiModelTier: state.geminiModelTier,
    ttsModelTier: state.ttsModelTier,
    sttModelTier: state.sttModelTier,
    avgInputTokensPerReply: state.avgInputTokensPerReply,
    avgOutputTokensPerReply: state.avgOutputTokensPerReply,
  });

  const autoMap = deriveAutoUsedByService(live, elapsedDays);

  const toCurrencyPair = (amount: number, currency: CostCurrency) => {
    if (currency === 'USD') {
      const usd = Math.round(amount * 10000) / 10000;
      const bdt = Math.round(usd * usdToBdtRate * 100) / 100;
      return { usd, bdt };
    }
    const bdt = Math.round(amount * 100) / 100;
    const usd = Math.round((bdt / usdToBdtRate) * 10000) / 10000;
    return { usd, bdt };
  };

  const buildRow = (input: {
    id: string;
    category: CostServiceCategory;
    isCustom: boolean;
    titleBn: string;
    titleEn: string;
    subtitleBn: string;
    subtitleEn: string;
    unitLabelBn: string;
    unitLabelEn: string;
    rateUnitLabelBn: string;
    rateUnitLabelEn: string;
    currency: CostCurrency;
    mode: CostServiceMode;
    active: boolean;
    autoUsed: number;
    used: number;
    isUsedOverridden: boolean;
    monthlyLimit: number;
    monthlyBudgetCapBdt: number;
    isUnlimitedFree: boolean;
    rate: number;
    rateBasis: number;
    isPercentOfVolume: boolean;
    noteBn: string;
    noteEn: string;
  }): ComputedServiceCostRow => {
    const safeUsed = Math.max(0, Math.round(Number.isFinite(input.used) ? input.used : 0));
    const safeLimit = Math.max(0, Math.round(Number.isFinite(input.monthlyLimit) ? input.monthlyLimit : 0));
    const safeRate = Math.max(0, Number.isFinite(input.rate) ? input.rate : 0);
    const left = safeLimit > 0 ? Math.max(0, safeLimit - safeUsed) : 0;
    const overage = safeLimit > 0 ? Math.max(0, safeUsed - safeLimit) : 0;
    const utilizationPct =
      safeLimit > 0 ? Math.min(999, Math.round((safeUsed / safeLimit) * 100)) : 0;

    const dailyPace = Math.round((safeUsed / elapsedDays) * 100) / 100;
    const projectedMonthEndUsage = Math.round((safeUsed / elapsedDays) * daysInMonth);
    const projectedOverage =
      safeLimit > 0 ? Math.max(0, projectedMonthEndUsage - safeLimit) : 0;

    // In sandbox mode, non-overridden third-party gateways do not incur real billing charges.
    const chargeRate =
      !input.active || (input.mode === 'sandbox' && input.category === 'gateways' && !input.isUsedOverridden)
        ? 0
        : safeRate;

    const rawSoFar = input.active
      ? calculateBillableAmount(safeUsed, safeLimit, chargeRate, input.rateBasis, input.isUnlimitedFree)
      : 0;
    const rawProjected = input.active
      ? calculateBillableAmount(
          projectedMonthEndUsage,
          safeLimit,
          chargeRate,
          input.rateBasis,
          input.isUnlimitedFree
        )
      : 0;

    const soFarPair = toCurrencyPair(rawSoFar, input.currency);
    const projectedPair = toCurrencyPair(rawProjected, input.currency);

    let daysUntilExhausted: number | null = null;
    if (safeLimit > 0 && left > 0 && dailyPace > 0) {
      daysUntilExhausted = Math.ceil(left / dailyPace);
    }

    const monthlyBudgetCapBdt = Math.max(
      0,
      Math.round(Number.isFinite(input.monthlyBudgetCapBdt) ? input.monthlyBudgetCapBdt : 0)
    );
    const budgetUtilizationPct =
      monthlyBudgetCapBdt > 0
        ? Math.min(999, Math.round((soFarPair.bdt / monthlyBudgetCapBdt) * 100))
        : 0;
    const projectedBudgetPct =
      monthlyBudgetCapBdt > 0
        ? Math.min(999, Math.round((projectedPair.bdt / monthlyBudgetCapBdt) * 100))
        : 0;

    // Evaluate 80% (or configured threshold) budget, API token, or quota alert
    let isBudgetAlert = false;
    let alertReason: ComputedServiceCostRow['alertReason'] = 'none';
    let alertPct = 0;

    if (input.active) {
      const capPct = monthlyBudgetCapBdt > 0 ? budgetUtilizationPct : 0;
      const quotaPct = safeLimit > 0 && !input.isUnlimitedFree ? utilizationPct : 0;
      let tokenPct = 0;
      if (input.id === 'gemini_text' && geminiTokenCap > 0) {
        const estTokens = safeUsed * avgTokensPerReply;
        tokenPct = Math.min(999, Math.round((estTokens / geminiTokenCap) * 100));
      }

      if (capPct >= alertThresholdPct) {
        isBudgetAlert = true;
        alertReason = 'budget_cap';
        alertPct = capPct;
      } else if (tokenPct >= alertThresholdPct) {
        isBudgetAlert = true;
        alertReason = 'token_cap';
        alertPct = tokenPct;
      } else if (quotaPct >= alertThresholdPct) {
        isBudgetAlert = true;
        alertReason = 'quota_threshold';
        alertPct = quotaPct;
      }
    }

    let status: ComputedServiceCostRow['status'] = 'ok';
    if (!input.active) {
      status = 'inactive';
    } else if (input.isUnlimitedFree && !isBudgetAlert) {
      status = 'free';
    } else if ((safeLimit > 0 && overage > 0) || (monthlyBudgetCapBdt > 0 && budgetUtilizationPct >= 100)) {
      status = 'over';
    } else if (isBudgetAlert || (safeLimit > 0 && projectedOverage > 0)) {
      status = 'warning';
    }

    return {
      ...input,
      used: safeUsed,
      monthlyLimit: safeLimit,
      monthlyBudgetCapBdt,
      budgetUtilizationPct,
      projectedBudgetPct,
      isBudgetAlert,
      isAutoStopped: false,
      isManuallyContinued: false,
      alertReason,
      alertPct,
      rate: safeRate,
      left,
      overage,
      utilizationPct,
      dailyPace,
      projectedMonthEndUsage,
      projectedOverage,
      costSoFarUsd: soFarPair.usd,
      costSoFarBdt: soFarPair.bdt,
      projectedMonthEndCostUsd: projectedPair.usd,
      projectedMonthEndCostBdt: projectedPair.bdt,
      daysUntilExhausted,
      status,
    };
  };

  const builtInRows = defs.map((def) => {
    const ov = state.overrides[def.id] || {};
    const autoUsed = autoMap[def.id] ?? 0;
    const mode = resolveServiceMode(def.id, def, health, state.ttsModelTier, state.sttModelTier);
    const isUsedOverridden = typeof ov.used === 'number' && Number.isFinite(ov.used);
    const defaultActive =
      def.id === 'whatsapp_meta' ? Boolean(health?.whatsappConfigured) : def.defaultActive;
    const active = typeof ov.active === 'boolean' ? ov.active : defaultActive;

    return buildRow({
      id: def.id,
      category: def.category,
      isCustom: false,
      titleBn: def.titleBn,
      titleEn: def.titleEn,
      subtitleBn: def.subtitleBn,
      subtitleEn: def.subtitleEn,
      unitLabelBn: def.unitLabelBn,
      unitLabelEn: def.unitLabelEn,
      rateUnitLabelBn: def.rateUnitLabelBn,
      rateUnitLabelEn: def.rateUnitLabelEn,
      currency: def.currency,
      mode,
      active,
      autoUsed,
      used: isUsedOverridden ? (ov.used as number) : autoUsed,
      isUsedOverridden,
      monthlyLimit:
        typeof ov.monthlyLimit === 'number' && Number.isFinite(ov.monthlyLimit)
          ? ov.monthlyLimit
          : def.defaultMonthlyLimit,
      monthlyBudgetCapBdt:
        typeof ov.monthlyBudgetCapBdt === 'number' && Number.isFinite(ov.monthlyBudgetCapBdt)
          ? ov.monthlyBudgetCapBdt
          : 0,
      isUnlimitedFree: Boolean(def.isUnlimitedFree),
      rate:
        typeof ov.rate === 'number' && Number.isFinite(ov.rate) ? ov.rate : def.defaultRate,
      rateBasis: def.rateBasis,
      isPercentOfVolume: Boolean(def.isPercentOfVolume),
      noteBn: def.noteBn,
      noteEn: def.noteEn,
    });
  });

  const customRows = (state.customItems || []).map((item) =>
    buildRow({
      id: item.id,
      category: 'custom',
      isCustom: true,
      titleBn: item.title,
      titleEn: item.title,
      subtitleBn: item.subtitle || 'কাস্টম প্ল্যাটফর্ম খরচ',
      subtitleEn: item.subtitle || 'Custom platform cost item',
      unitLabelBn: item.unitLabel || 'ইউনিট',
      unitLabelEn: item.unitLabel || 'unit',
      rateUnitLabelBn: `/${item.unitLabel || 'ইউনিট'}`,
      rateUnitLabelEn: `/${item.unitLabel || 'unit'}`,
      currency: item.currency === 'USD' ? 'USD' : 'BDT',
      mode: 'custom',
      active: Boolean(item.active),
      autoUsed: item.used,
      used: item.used,
      isUsedOverridden: false,
      monthlyLimit: item.monthlyLimit,
      monthlyBudgetCapBdt:
        typeof item.monthlyBudgetCapBdt === 'number' && Number.isFinite(item.monthlyBudgetCapBdt)
          ? item.monthlyBudgetCapBdt
          : 0,
      isUnlimitedFree: false,
      rate: item.rate,
      rateBasis: item.rateBasis > 0 ? item.rateBasis : 1,
      isPercentOfVolume: false,
      noteBn: 'কাস্টম যোগ করা আইটেম',
      noteEn: 'User-added custom cost item',
    })
  );

  const rawRows = [...builtInRows, ...customRows];
  const rawActiveRows = rawRows.filter((r) => r.active);

  const rawTotalCostSoFarBdt =
    Math.round(rawActiveRows.reduce((s, r) => s + r.costSoFarBdt, 0) * 100) / 100;
  const globalBudgetBreached =
    globalCapBdt > 0 && Math.round((rawTotalCostSoFarBdt / globalCapBdt) * 100) >= alertThresholdPct;

  const isGeminiTtsSelected = getPlatformTtsSpec(state.ttsModelTier).provider === 'gemini';
  const isGeminiSttSelected = getPlatformSttSpec(state.sttModelTier).provider === 'gemini';
  const geminiTextRowRaw = rawRows.find((r) => r.id === 'gemini_text');
  const geminiTranscribeRowRaw = rawRows.find((r) => r.id === 'gemini_transcribe');
  const geminiTtsRowRaw = rawRows.find((r) => r.id === 'gemini_tts');
  const estimatedGeminiTokensUsed =
    Math.round((geminiTextRowRaw?.used || 0) * avgTokensPerReply) +
    (isGeminiSttSelected ? Math.round((geminiTranscribeRowRaw?.used || 0) * 1920) : 0) +
    (isGeminiTtsSelected ? Math.round((geminiTtsRowRaw?.used || 0) * 1920) : 0);
  const estimatedProjectedGeminiTokens = Math.round((estimatedGeminiTokensUsed / elapsedDays) * daysInMonth);
  const globalTokenPct =
    geminiTokenCap > 0 ? Math.min(999, Math.round((estimatedGeminiTokensUsed / geminiTokenCap) * 100)) : 0;
  const globalTokenBreached = geminiTokenCap > 0 && globalTokenPct >= alertThresholdPct;

  const GEMINI_TOKEN_SERVICE_IDS = new Set([
    'gemini_text',
    ...(isGeminiSttSelected ? ['gemini_transcribe'] : []),
    ...(isGeminiTtsSelected ? ['gemini_tts'] : []),
  ]);

  const rows: ComputedServiceCostRow[] = rawRows.map((row) => {
    let isBudgetAlert = row.isBudgetAlert;
    let alertReason = row.alertReason;
    let alertPct = row.alertPct;

    if (row.active && globalTokenBreached && GEMINI_TOKEN_SERVICE_IDS.has(row.id) && !isBudgetAlert) {
      isBudgetAlert = true;
      alertReason = 'token_cap';
      alertPct = globalTokenPct;
    }

    const shouldStopFromGlobalBudget =
      row.active && globalBudgetBreached && !row.isUnlimitedFree && row.costSoFarBdt > 0;
    const breachTrigger = row.active && (isBudgetAlert || shouldStopFromGlobalBudget);
    const isManuallyContinued = Boolean(
      breachTrigger && autoStopOnAlert && manuallyContinuedSet.has(row.id)
    );
    const isAutoStopped = Boolean(breachTrigger && autoStopOnAlert && !isManuallyContinued);

    let status = row.status;
    if (isAutoStopped) {
      status = 'stopped';
    } else if (isBudgetAlert && status === 'ok') {
      status = 'warning';
    }

    return {
      ...row,
      isBudgetAlert,
      alertReason,
      alertPct,
      isAutoStopped,
      isManuallyContinued,
      status,
    };
  });

  const activeRows = rows.filter((r) => r.active);
  const autoStoppedServiceIds = activeRows.filter((r) => r.isAutoStopped).map((r) => r.id);

  const totalCostSoFarBdt =
    Math.round(activeRows.reduce((s, r) => s + r.costSoFarBdt, 0) * 100) / 100;
  const totalCostSoFarUsd =
    Math.round(activeRows.reduce((s, r) => s + r.costSoFarUsd, 0) * 10000) / 10000;
  const totalProjectedMonthEndBdt =
    Math.round(activeRows.reduce((s, r) => s + r.projectedMonthEndCostBdt, 0) * 100) / 100;
  const totalProjectedMonthEndUsd =
    Math.round(activeRows.reduce((s, r) => s + r.projectedMonthEndCostUsd, 0) * 10000) / 10000;

  const dailyBurnRateBdt = Math.round((totalCostSoFarBdt / elapsedDays) * 100) / 100;
  const totalMonthlyMrrBdt = Math.max(0, Math.round(live.totalMrrBdt * 100) / 100);
  const projectedNetMarginBdt = Math.round((totalMonthlyMrrBdt - totalProjectedMonthEndBdt) * 100) / 100;
  const projectedMarginPct =
    totalMonthlyMrrBdt > 0
      ? Math.round((projectedNetMarginBdt / totalMonthlyMrrBdt) * 1000) / 10
      : 0;

  const emptyCat = () => ({ soFarBdt: 0, projectedBdt: 0, activeCount: 0, totalCount: 0 });
  const categoryTotals: AllCostsTrackerSummary['categoryTotals'] = {
    google_ai: emptyCat(),
    firebase_free: emptyCat(),
    gateways: emptyCat(),
    custom: emptyCat(),
  };

  for (const r of rows) {
    const bucket = categoryTotals[r.category];
    bucket.totalCount += 1;
    if (r.active) {
      bucket.activeCount += 1;
      bucket.soFarBdt = Math.round((bucket.soFarBdt + r.costSoFarBdt) * 100) / 100;
      bucket.projectedBdt =
        Math.round((bucket.projectedBdt + r.projectedMonthEndCostBdt) * 100) / 100;
    }
  }

  return {
    elapsedDays,
    daysInMonth,
    remainingDays,
    usdToBdtRate,
    totalServicesCount: rows.length,
    activeServicesCount: activeRows.length,
    liveServicesCount: activeRows.filter((r) => r.mode === 'live' || r.mode === 'custom').length,
    freeServicesCount: activeRows.filter((r) => r.mode === 'free').length,
    sandboxServicesCount: activeRows.filter((r) => r.mode === 'sandbox').length,
    warningCount: activeRows.filter((r) => r.status === 'warning').length,
    overLimitCount: activeRows.filter((r) => r.status === 'over').length,
    alertedServicesCount: activeRows.filter((r) => r.isBudgetAlert).length,
    stoppedServicesCount: autoStoppedServiceIds.length,
    autoStopOnAlert,
    autoStoppedServiceIds,
    alertThresholdPct,
    estimatedGeminiTokensUsed,
    estimatedProjectedGeminiTokens,
    totalCostSoFarUsd,
    totalCostSoFarBdt,
    totalProjectedMonthEndUsd,
    totalProjectedMonthEndBdt,
    dailyBurnRateBdt,
    totalMonthlyMrrBdt,
    projectedNetMarginBdt,
    projectedMarginPct,
    rows,
    activeRows,
    categoryTotals,
  };
}

export function evaluateBudgetAlerts(
  summary: AllCostsTrackerSummary,
  state: Pick<
    AllCostsTrackerState,
    'globalMonthlyBudgetCapBdt' | 'geminiMonthlyTokenCap' | 'alertThresholdPct'
  >
): BudgetAlertEvaluation {
  const thresholdPct = Math.min(100, Math.max(10, Math.round(Number(state.alertThresholdPct) || 80)));
  const globalCapBdt = Math.max(0, Math.round(Number(state.globalMonthlyBudgetCapBdt) || 0));
  const tokenCap = Math.max(0, Math.round(Number(state.geminiMonthlyTokenCap) || 0));

  const globalBudgetUtilizationPct =
    globalCapBdt > 0 ? Math.min(999, Math.round((summary.totalCostSoFarBdt / globalCapBdt) * 100)) : 0;
  const globalProjectedBudgetPct =
    globalCapBdt > 0
      ? Math.min(999, Math.round((summary.totalProjectedMonthEndBdt / globalCapBdt) * 100))
      : 0;
  const isGlobalBudgetAlert = globalCapBdt > 0 && globalBudgetUtilizationPct >= thresholdPct;

  const tokenUtilizationPct =
    tokenCap > 0 ? Math.min(999, Math.round((summary.estimatedGeminiTokensUsed / tokenCap) * 100)) : 0;
  const isGlobalTokenAlert = tokenCap > 0 && tokenUtilizationPct >= thresholdPct;

  const triggeredServices: TriggeredBudgetAlertItem[] = summary.activeRows
    .filter((r) => r.isBudgetAlert)
    .map((r) => ({
      id: r.id,
      titleBn: r.titleBn,
      titleEn: r.titleEn,
      reason: r.alertReason === 'none' ? 'quota_threshold' : r.alertReason,
      utilizationPct: r.alertPct,
      usedLabel:
        r.alertReason === 'budget_cap'
          ? `৳${r.costSoFarBdt.toLocaleString()}`
          : `${r.used.toLocaleString()} ${r.unitLabelEn}`,
      limitLabel:
        r.alertReason === 'budget_cap'
          ? `৳${r.monthlyBudgetCapBdt.toLocaleString()}`
          : r.alertReason === 'token_cap'
            ? `${tokenCap.toLocaleString()} tokens`
            : `${r.monthlyLimit.toLocaleString()} ${r.unitLabelEn}`,
      spentBdt: r.costSoFarBdt,
      projectedBdt: r.projectedMonthEndCostBdt,
      capBdt: r.monthlyBudgetCapBdt,
      autoStopped: r.isAutoStopped,
    }));

  if (isGlobalBudgetAlert) {
    triggeredServices.unshift({
      id: '__global_budget__',
      titleBn: 'মোট মাসিক প্ল্যাটফর্ম বাজেট',
      titleEn: 'Global Monthly Platform Budget',
      reason: 'global_budget_cap',
      utilizationPct: globalBudgetUtilizationPct,
      usedLabel: `৳${summary.totalCostSoFarBdt.toLocaleString()}`,
      limitLabel: `৳${globalCapBdt.toLocaleString()}`,
      spentBdt: summary.totalCostSoFarBdt,
      projectedBdt: summary.totalProjectedMonthEndBdt,
      capBdt: globalCapBdt,
    });
  }

  const hasAnyAlert = triggeredServices.length > 0 || isGlobalTokenAlert;
  // Bucket utilization into 10% bands so small live fluctuations don't spam duplicate emails
  const sigParts = [
    `t${thresholdPct}`,
    isGlobalBudgetAlert ? `gb:${Math.floor(globalBudgetUtilizationPct / 10) * 10}` : '',
    isGlobalTokenAlert ? `gt:${Math.floor(tokenUtilizationPct / 10) * 10}` : '',
    ...triggeredServices
      .filter((s) => s.id !== '__global_budget__')
      .map((s) => `${s.id}:${s.reason}:${Math.floor(s.utilizationPct / 10) * 10}`),
  ].filter(Boolean);

  return {
    thresholdPct,
    estimatedMonthlyTokensUsed: summary.estimatedGeminiTokensUsed,
    geminiMonthlyTokenCap: tokenCap,
    tokenUtilizationPct,
    isGlobalTokenAlert,
    globalMonthlyBudgetCapBdt: globalCapBdt,
    globalBudgetUtilizationPct,
    globalProjectedBudgetPct,
    isGlobalBudgetAlert,
    triggeredServices,
    hasAnyAlert,
    signature: sigParts.join('|'),
  };
}

export interface ServiceCardProgressMetrics {
  mode: 'free_quota' | 'unlimited_free' | 'budget_cap' | 'token_cap' | 'payg';
  percent: number;
  tone: 'green' | 'amber' | 'red' | 'blue';
  hasFreeAllowance: boolean;
  freeRemainingUnits: number;
  paidOverageUnits: number;
}

const GEMINI_TOKEN_SERVICE_ID_SET = new Set(['gemini_text', 'gemini_transcribe', 'gemini_tts']);

export function getServiceCardProgressMetrics(
  row: ComputedServiceCostRow,
  summary: Pick<AllCostsTrackerSummary, 'estimatedGeminiTokensUsed'>,
  geminiMonthlyTokenCap: number
): ServiceCardProgressMetrics {
  if (row.isUnlimitedFree) {
    return {
      mode: 'unlimited_free',
      percent: 100,
      tone: 'green',
      hasFreeAllowance: true,
      freeRemainingUnits: 0,
      paidOverageUnits: 0,
    };
  }

  if (row.monthlyLimit > 0) {
    const tone: ServiceCardProgressMetrics['tone'] = row.isAutoStopped
      ? 'red'
      : row.overage > 0
        ? 'red'
        : row.utilizationPct >= 80 || row.projectedOverage > 0
          ? 'amber'
          : 'green';
    return {
      mode: 'free_quota',
      percent: Math.min(100, Math.max(0, row.utilizationPct)),
      tone,
      hasFreeAllowance: true,
      freeRemainingUnits: row.left,
      paidOverageUnits: row.overage,
    };
  }

  if (row.monthlyBudgetCapBdt > 0) {
    const tone: ServiceCardProgressMetrics['tone'] = row.isAutoStopped
      ? 'red'
      : row.budgetUtilizationPct >= 100
        ? 'red'
        : row.isBudgetAlert || row.budgetUtilizationPct >= 80
          ? 'amber'
          : 'blue';
    return {
      mode: 'budget_cap',
      percent: Math.min(100, Math.max(0, row.budgetUtilizationPct)),
      tone,
      hasFreeAllowance: false,
      freeRemainingUnits: 0,
      paidOverageUnits: row.used,
    };
  }

  if (geminiMonthlyTokenCap > 0 && GEMINI_TOKEN_SERVICE_ID_SET.has(row.id)) {
    const pct = Math.min(
      100,
      Math.max(0, Math.round((summary.estimatedGeminiTokensUsed / geminiMonthlyTokenCap) * 100))
    );
    const tone: ServiceCardProgressMetrics['tone'] = row.isAutoStopped
      ? 'red'
      : pct >= 100
        ? 'red'
        : pct >= 80 || row.isBudgetAlert
          ? 'amber'
          : 'blue';
    return {
      mode: 'token_cap',
      percent: pct,
      tone,
      hasFreeAllowance: false,
      freeRemainingUnits: 0,
      paidOverageUnits: row.used,
    };
  }

  // Pure Pay-As-You-Go with 0 free monthly quota configured
  return {
    mode: 'payg',
    percent: row.used > 0 ? 100 : 0,
    tone: row.isAutoStopped ? 'red' : row.used > 0 ? 'amber' : 'green',
    hasFreeAllowance: false,
    freeRemainingUnits: 0,
    paidOverageUnits: row.used,
  };
}

export interface DailyCostAndTokenPoint {
  dateIso: string;
  label: string;
  dailyTokens: number;
  cumulativeTokens: number;
  dailyExpenseBdt: number;
  cumulativeExpenseBdt: number;
}

/**
 * Builds a deterministic 30-day time series of API token usage and platform expense (BDT)
 * anchored strictly to the current live summary totals so cumulative Day-30 values reconcile
 * exactly with `summary.estimatedGeminiTokensUsed` and `summary.totalCostSoFarBdt`.
 */
export function buildLast30DaysCostAndTokenSeries(
  summary: Pick<
    AllCostsTrackerSummary,
    'estimatedGeminiTokensUsed' | 'totalCostSoFarBdt' | 'elapsedDays'
  >,
  now = new Date()
): DailyCostAndTokenPoint[] {
  const days = 30;
  const totalTokens = Math.max(0, Math.round(summary.estimatedGeminiTokensUsed || 0));
  const totalExpense = Math.max(0, Math.round((summary.totalCostSoFarBdt || 0) * 100) / 100);

  // Smooth upward growth weights over 30 days with distinct token vs expense commerce cadence
  const tokenWeights: number[] = [];
  const expenseWeights: number[] = [];
  let tokenWeightSum = 0;
  let expenseWeightSum = 0;
  for (let i = 0; i < days; i++) {
    const progress = i / (days - 1);
    const tokenPulse = 1 + 0.16 * Math.sin((i / 7) * Math.PI * 2);
    const expensePulse = 1 + 0.18 * Math.cos(((i + 2) / 7) * Math.PI * 2);
    const tw = Math.max(0.1, (0.52 + progress * 0.96) * tokenPulse);
    const ew = Math.max(0.1, (0.62 + progress * 0.78) * expensePulse);
    tokenWeights.push(tw);
    expenseWeights.push(ew);
    tokenWeightSum += tw;
    expenseWeightSum += ew;
  }

  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const monthShort = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  let runningTokens = 0;
  let runningExpense = 0;
  const points: DailyCostAndTokenPoint[] = [];

  for (let i = 0; i < days; i++) {
    const d = new Date(end);
    d.setDate(end.getDate() - (days - 1 - i));
    const dateIso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
      d.getDate()
    ).padStart(2, '0')}`;
    const label = `${monthShort[d.getMonth()]} ${d.getDate()}`;

    const isLast = i === days - 1;
    const tokenShare = tokenWeights[i] / tokenWeightSum;
    const expenseShare = expenseWeights[i] / expenseWeightSum;

    const dailyTokens = isLast
      ? Math.max(0, totalTokens - runningTokens)
      : Math.max(0, Math.round(totalTokens * tokenShare));
    runningTokens += dailyTokens;

    const dailyExpenseBdt = isLast
      ? Math.max(0, Math.round((totalExpense - runningExpense) * 100) / 100)
      : Math.max(0, Math.round(totalExpense * expenseShare * 100) / 100);
    runningExpense = Math.round((runningExpense + dailyExpenseBdt) * 100) / 100;

    points.push({
      dateIso,
      label,
      dailyTokens,
      cumulativeTokens: runningTokens,
      dailyExpenseBdt,
      cumulativeExpenseBdt: runningExpense,
    });
  }

  return points;
}


