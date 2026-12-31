import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Calculator,
  CheckCircle2,
  Database,
  Info,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import type { LanguageCode, WorkspaceProfile } from '../types';
import { t } from '../lib/i18n';
import { formatTaka } from '../utils/commerce';
import { loadTenantAppState, saveTenantAppState } from '../utils/appStatePersistence';
import {
  ADMIN_PAID_CLOUD_PRESETS,
  calculateAdminPaidCostEstimate,
  CLOUD_COST_PRESETS,
  DEFAULT_USD_TO_BDT,
  GEMINI_MODEL_TIER_LIST,
  getDefaultCloudCostInput,
  type CloudCostInput,
  type CloudCostPresetId,
  type GeminiModelTierId,
} from '../utils/cloudCostCalculator';

interface CloudCostCalculatorProps {
  lang: LanguageCode;
  workspace: WorkspaceProfile;
  isSandbox?: boolean;
  canPersist?: boolean;
}

function formatUsd(amount: number): string {
  if (!Number.isFinite(amount) || amount <= 0) return '$0.00';
  if (amount < 0.01) return `$${amount.toFixed(4)}`;
  return `$${amount.toFixed(2)}`;
}

function formatCompactCount(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(2)}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(value % 1_000 === 0 ? 0 : 1)}K`;
  return value.toLocaleString();
}

export function CloudCostCalculator({
  lang,
  workspace,
  isSandbox = false,
  canPersist = true,
}: CloudCostCalculatorProps) {
  const [input, setInput] = useState<CloudCostInput>(() => {
    const base = getDefaultCloudCostInput(workspace.totalRepliesUsed);
    return {
      ...base,
      useOwnApiKey: Boolean(workspace.customModelKeyEnabled),
    };
  });
  const [activePreset, setActivePreset] = useState<CloudCostPresetId>('starter');
  const [hydrated, setHydrated] = useState(false);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const skipNextSaveRef = useRef(true);

  // Hydrate saved calculator configuration from Firestore (or sandbox localStorage)
  useEffect(() => {
    let active = true;
    const ownerId = workspace.ownerId;
    if (!ownerId) {
      setHydrated(true);
      return;
    }
    skipNextSaveRef.current = true;
    loadTenantAppState<{ activePreset?: CloudCostPresetId; input?: Partial<CloudCostInput> }>({
      ownerId,
      docId: 'cloud_cost_calc',
      isSandbox,
      fallback: {},
    })
      .then(({ data, updatedAt }) => {
        if (!active) return;
        if (data.activePreset) setActivePreset(data.activePreset);
        if (data.input && typeof data.input === 'object') {
          setInput((prev) => ({ ...prev, ...data.input }));
        }
        if (updatedAt) setSavedAt(updatedAt);
      })
      .catch((err) => {
        if (active) setSaveError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (active) setHydrated(true);
      });
    return () => {
      active = false;
    };
  }, [workspace.ownerId, isSandbox]);

  // Persist changes to Firestore (debounced for smooth slider drags)
  useEffect(() => {
    if (!hydrated || !canPersist || !workspace.ownerId) return;
    if (skipNextSaveRef.current) {
      skipNextSaveRef.current = false;
      return;
    }
    const timer = window.setTimeout(() => {
      setSaving(true);
      setSaveError('');
      saveTenantAppState({
        ownerId: workspace.ownerId,
        docId: 'cloud_cost_calc',
        isSandbox,
        payload: { activePreset, input },
      })
        .then(({ updatedAt }) => setSavedAt(updatedAt))
        .catch((err) => setSaveError(err instanceof Error ? err.message : String(err)))
        .finally(() => setSaving(false));
    }, 450);
    return () => window.clearTimeout(timer);
  }, [activePreset, input, hydrated, canPersist, workspace.ownerId, isSandbox]);

  const estimate = useMemo(() => calculateAdminPaidCostEstimate(input), [input]);

  const updateField = <K extends keyof CloudCostInput>(key: K, value: CloudCostInput[K]) => {
    setInput((prev) => ({ ...prev, [key]: value }));
    if (key !== 'usdToBdtRate' && key !== 'useOwnApiKey') {
      setActivePreset('custom');
    }
  };

  const applyPreset = (presetId: Exclude<CloudCostPresetId, 'custom'>) => {
    const preset = CLOUD_COST_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setActivePreset(presetId);
    setInput((prev) => ({
      ...prev,
      ...preset.values,
    }));
  };

  const handleReset = () => {
    setActivePreset('starter');
    setInput({
      ...getDefaultCloudCostInput(workspace.totalRepliesUsed),
      useOwnApiKey: Boolean(workspace.customModelKeyEnabled),
      usdToBdtRate: DEFAULT_USD_TO_BDT,
    });
  };

  const tierBadge = (() => {
    if (estimate.tierLevel === 'scale') {
      return {
        label: t(lang, 'হাই-স্কেল PAYG বিলিং', 'Scale PAYG Billing'),
        className: 'bg-[#fef7e0] text-[#b06000]',
      };
    }
    return {
      label: t(lang, 'Pay-As-You-Go (পেইড মিটারিং)', 'Pay-As-You-Go (Paid Tier)'),
      className: 'bg-[#e8f0fe] text-[#0b57d0]',
    };
  })();

  const dbAndInfraMonthlyUsd = Number(
    (
      estimate.totalPlatformOwnerUsd - estimate.geminiPlatformUsd
    ).toFixed(4)
  );
  const dbAndInfraMonthlyBdt = Math.max(0, estimate.totalPlatformOwnerBdt - estimate.geminiPlatformBdt);

  const meteredResources = [
    estimate.firestoreReadsQuota,
    estimate.firestoreWritesQuota,
    estimate.firestoreRealtimeQuota,
    estimate.pageSpeedQuota,
  ];

  const totalTokensMillions = (
    (estimate.monthlyInputTokens + estimate.monthlyOutputTokens) /
    1_000_000
  ).toFixed(2);

  return (
    <section
      aria-labelledby="cloud-cost-calc-heading"
      className="bg-white rounded-3xl border border-[#e0e3e7] p-6 lg:p-8 space-y-6"
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1 max-w-2xl">
          <h3
            id="cloud-cost-calc-heading"
            className="text-lg font-semibold text-[#1f1f1f] flex items-center gap-2"
          >
            <Calculator className="w-5 h-5 text-[#0b57d0]" />
            {t(
              lang,
              'Pay-As-You-Go (PAYG) ক্লাউড ও AI খরচ ক্যালকুলেটর',
              'Pay-As-You-Go (PAYG) Cloud & AI Cost Estimator'
            )}
          </h3>
          <p className="text-xs text-[#444746]">
            {t(
              lang,
              'কোনো মাসিক ফিক্সড প্ল্যান ছাড়াই আপনার AI মডেল (প্ল্যাটফর্ম বা নিজস্ব BYOK) ও ক্লাউড ডাটাবেজ ব্যবহারের উপর ভিত্তি করে আনুমানিক কমার্শিয়াল পেইড বিল (USD এবং BDT) হিসাব করুন।',
              'Estimate commercial Pay-As-You-Go cloud, AI model (Platform or BYOK), and managed infrastructure spending in USD and BDT without fixed monthly lock-in.'
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {(saving || savedAt) && (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#f3f6fc] text-[#444746] text-[11px] font-medium">
              <CheckCircle2 className="w-3 h-3 text-[#137333]" />
              {saving
                ? t(lang, 'সংরক্ষণ হচ্ছে...', 'Saving...')
                : t(lang, 'DB-তে সংরক্ষিত', 'Saved to DB')}
            </span>
          )}
          <span
            data-testid="cloud-cost-tier-badge"
            className={`px-3 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap ${tierBadge.className}`}
          >
            {tierBadge.label}
          </span>
          <button
            type="button"
            onClick={handleReset}
            aria-label={t(lang, 'ডিফল্ট মানে রিসেট করুন', 'Reset calculator to defaults')}
            className="p-2 rounded-full border border-[#c4c7c5] text-[#444746] hover:bg-[#f3f6fc] transition-colors"
            title={t(lang, 'রিসেট', 'Reset')}
          >
            <RotateCcw className="w-4 h-4" />
          </button>
        </div>
      </div>

      {saveError && (
        <p className="text-xs text-[#b3261e] bg-[#fce8e6] px-3.5 py-2 rounded-xl border border-[#f6aea9]">
          {saveError}
        </p>
      )}

      {/* Presets */}
      <div className="space-y-2">
        <p className="text-xs font-medium text-[#444746]">
          {t(lang, 'দ্রুত PAYG প্রিসেট নির্বাচন করুন:', 'Quick PAYG Usage Presets:')}
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          {ADMIN_PAID_CLOUD_PRESETS.map((preset) => {
            const isActive = activePreset === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                aria-pressed={isActive}
                onClick={() => applyPreset(preset.id)}
                className={`p-3 rounded-2xl border text-left transition-colors ${
                  isActive
                    ? 'bg-[#e8f0fe] border-[#0b57d0]'
                    : 'bg-[#f8f9fa] border-[#e0e3e7] hover:bg-[#f3f6fc]'
                }`}
              >
                <p className="text-sm font-semibold text-[#1f1f1f]">
                  {lang === 'bn' ? preset.labelBn : preset.labelEn}
                </p>
                <p className="text-[11px] text-[#5f6368] mt-0.5">
                  {lang === 'bn' ? preset.descriptionBn : preset.descriptionEn}
                </p>
              </button>
            );
          })}
        </div>
      </div>

      {/* Summary KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="p-4 rounded-2xl bg-[#f3f6fc] border border-[#d3e3fd] space-y-1">
          <p className="text-xs font-medium text-[#444746]">
            {t(lang, 'মোট আনুমানিক মাসিক PAYG বিল', 'Est. Monthly PAYG Bill')}
          </p>
          <p
            data-testid="cloud-cost-total-usd"
            className="text-2xl font-bold font-mono tabular-nums text-[#0b57d0]"
          >
            {formatUsd(estimate.totalPlatformOwnerUsd)}
          </p>
          <p
            data-testid="cloud-cost-total-bdt"
            className="text-xs font-mono tabular-nums font-semibold text-[#1f1f1f]"
          >
            ≈ {formatTaka(estimate.totalPlatformOwnerBdt)}{' '}
            <span className="font-sans font-normal text-[#5f6368]">
              {t(lang, '/ মাস', '/ month')}
            </span>
          </p>
          {estimate.sanitizedInput.useOwnApiKey && (
            <p className="text-[11px] text-[#0b57d0] pt-0.5">
              {t(
                lang,
                `BYOK অর্কেস্ট্রেশন ফি + সরাসরি AI বিল ≈ ${formatUsd(estimate.geminiDirectUsd)}`,
                `Includes BYOK platform fee (direct AI bill ≈ ${formatUsd(estimate.geminiDirectUsd)})`
              )}
            </p>
          )}
        </div>

        <div className="p-4 rounded-2xl bg-[#f8f9fa] border border-[#e0e3e7] space-y-1">
          <p className="text-xs font-medium text-[#444746] flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-[#0b57d0]" />
            {estimate.sanitizedInput.useOwnApiKey
              ? t(lang, 'BYOK মডেল অর্কেস্ট্রেশন', 'BYOK Model Orchestration')
              : t(lang, 'Gemini AI মডেল (PAYG)', 'Gemini AI Model (PAYG)')}
          </p>
          <p className="text-xl font-bold font-mono tabular-nums text-[#1f1f1f]">
            {formatUsd(estimate.geminiPlatformUsd)}
          </p>
          <p className="text-[11px] font-mono tabular-nums text-[#5f6368]">
            {formatTaka(estimate.geminiPlatformBdt)} · {totalTokensMillions}M{' '}
            {t(lang, 'টোকেন', 'tokens')}
          </p>
        </div>

        <div className="p-4 rounded-2xl bg-[#f8f9fa] border border-[#e0e3e7] space-y-1">
          <p className="text-xs font-medium text-[#444746] flex items-center gap-1.5">
            <Database className="w-3.5 h-3.5 text-[#0b57d0]" />
            {t(lang, 'ক্লাউড DB ও ইনফ্রা (PAYG)', 'Cloud DB & Infra (PAYG)')}
          </p>
          <p className="text-xl font-bold font-mono tabular-nums text-[#1f1f1f]">
            {formatUsd(dbAndInfraMonthlyUsd)}
          </p>
          <p className="text-[11px] font-mono tabular-nums text-[#5f6368]">
            ≈ {formatTaka(dbAndInfraMonthlyBdt)}/
            {t(lang, 'মাস (DB, Auth ও অ্যানালিটিক্স)', 'mo (DB, Auth & Telemetry)')}
          </p>
        </div>
      </div>

      {/* Controls Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 pt-2 border-t border-[#eef0f2]">
        {/* Left: Gemini API Controls */}
        <div className="space-y-4">
          <h4 className="text-sm font-semibold text-[#1f1f1f] flex items-center gap-1.5">
            <Sparkles className="w-4 h-4 text-[#0b57d0]" />
            {t(lang, 'Gemini API ব্যবহারের হিসাব', 'Gemini API Usage Inputs')}
          </h4>

          {/* Model Tier */}
          <div className="space-y-1.5">
            <span className="text-xs font-medium text-[#444746]">
              {t(lang, 'মডেল টিয়ার', 'Model Tier')}
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {GEMINI_MODEL_TIER_LIST.map((tier) => {
                const selected = input.modelTier === tier.id;
                return (
                  <button
                    key={tier.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => updateField('modelTier', tier.id as GeminiModelTierId)}
                    className={`p-2.5 rounded-xl border text-left transition-colors ${
                      selected
                        ? 'bg-[#d3e3fd] border-[#0b57d0] text-[#041e49]'
                        : 'bg-white border-[#c4c7c5] text-[#444746] hover:bg-[#f3f6fc]'
                    }`}
                  >
                    <p className="text-xs font-semibold">
                      {tier.id === 'flash_lite'
                        ? 'Flash-Lite'
                        : tier.id === 'flash'
                          ? 'Flash'
                          : 'Pro'}
                    </p>
                    <p className="text-[11px] font-mono tabular-nums mt-0.5">
                      ${tier.inputPerMillionUsd} / ${tier.outputPerMillionUsd}
                    </p>
                  </button>
                );
              })}
            </div>
            <p className="text-[11px] text-[#5f6368]">
              {lang === 'bn'
                ? estimate.selectedModel.descriptionBn
                : estimate.selectedModel.descriptionEn}{' '}
              <span className="font-mono">({estimate.selectedModel.referenceModel})</span>
            </p>
          </div>

          {/* Monthly AI Replies */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="calc-ai-replies" className="text-xs font-medium text-[#444746]">
                {t(lang, 'মাসিক AI রিপ্লাই সংখ্যা', 'Monthly AI Replies')}
              </label>
              <input
                id="calc-ai-replies-num"
                aria-label={t(lang, 'মাসিক AI রিপ্লাই সংখ্যা লিখুন', 'Monthly AI replies value')}
                type="number"
                min={0}
                max={1000000}
                step={100}
                value={input.monthlyAiReplies}
                onChange={(e) => updateField('monthlyAiReplies', Number(e.target.value))}
                className="w-28 px-2.5 py-1 rounded-lg border border-[#c4c7c5] text-xs font-mono tabular-nums text-right bg-white"
              />
            </div>
            <input
              id="calc-ai-replies"
              type="range"
              min={0}
              max={100000}
              step={500}
              value={Math.min(100000, input.monthlyAiReplies)}
              onChange={(e) => updateField('monthlyAiReplies', Number(e.target.value))}
              className="w-full accent-[#0b57d0]"
            />
          </div>

          {/* Token Averages */}
          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-[#444746]">
                {t(lang, 'গড় ইনপুট টোকেন/রিপ্লাই', 'Avg Input Tokens/Reply')}
              </span>
              <input
                type="number"
                min={0}
                max={200000}
                step={100}
                value={input.avgInputTokensPerReply}
                onChange={(e) => updateField('avgInputTokensPerReply', Number(e.target.value))}
                className="w-full px-3 py-2 rounded-xl border border-[#c4c7c5] text-xs font-mono tabular-nums bg-white"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-[#444746]">
                {t(lang, 'গড় আউটপুট টোকেন/রিপ্লাই', 'Avg Output Tokens/Reply')}
              </span>
              <input
                type="number"
                min={0}
                max={32000}
                step={50}
                value={input.avgOutputTokensPerReply}
                onChange={(e) => updateField('avgOutputTokensPerReply', Number(e.target.value))}
                className="w-full px-3 py-2 rounded-xl border border-[#c4c7c5] text-xs font-mono tabular-nums bg-white"
              />
            </label>
          </div>

          {/* BYOK Toggle */}
          <label className="flex items-start gap-2.5 p-3 rounded-2xl bg-[#f8f9fa] border border-[#e0e3e7] cursor-pointer">
            <input
              type="checkbox"
              checked={input.useOwnApiKey}
              onChange={(e) => updateField('useOwnApiKey', e.target.checked)}
              className="mt-0.5 accent-[#0b57d0]"
            />
            <span className="space-y-0.5">
              <span className="block text-xs font-semibold text-[#1f1f1f]">
                {t(
                  lang,
                  'নিজস্ব কাস্টম AI মডেল কি (BYOK) ব্যবহার করছি',
                  'Using Own Custom AI Model Key (BYOK)'
                )}
              </span>
              <span className="block text-[11px] text-[#5f6368]">
                {t(
                  lang,
                  'চালু করলে শুধু প্ল্যাটফর্ম গেটওয়ে ও ইনফ্রাস্ট্রাকচার পেইড রেট ($0.0025/রিপ্লাই) দেখাবে; AI টোকেনের সরাসরি বিল আপনার নিজস্ব প্রোভাইডারে হবে।',
                  'Bills only the platform orchestration & infrastructure rate ($0.0025/reply); raw LLM token billing goes directly to your provider.'
                )}
              </span>
            </span>
          </label>
        </div>

        {/* Right: Firebase & PageSpeed Controls */}
        <div className="space-y-4">
          <h4 className="text-sm font-semibold text-[#1f1f1f] flex items-center gap-1.5">
            <Database className="w-4 h-4 text-[#0b57d0]" />
            {t(lang, 'Firebase ও PageSpeed দৈনিক ব্যবহার', 'Daily Firebase & PageSpeed Usage')}
          </h4>

          {/* Reads */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="calc-fs-reads" className="text-xs font-medium text-[#444746]">
                {t(lang, 'দৈনিক Firestore রিড ইউনিট', 'Daily Firestore Read Units')}
              </label>
              <input
                aria-label={t(lang, 'দৈনিক Firestore রিড ইউনিট লিখুন', 'Daily Firestore reads value')}
                type="number"
                min={0}
                max={10000000}
                step={1000}
                value={input.dailyFirestoreReads}
                onChange={(e) => updateField('dailyFirestoreReads', Number(e.target.value))}
                className="w-28 px-2.5 py-1 rounded-lg border border-[#c4c7c5] text-xs font-mono tabular-nums text-right bg-white"
              />
            </div>
            <input
              id="calc-fs-reads"
              type="range"
              min={0}
              max={250000}
              step={2500}
              value={Math.min(250000, input.dailyFirestoreReads)}
              onChange={(e) => updateField('dailyFirestoreReads', Number(e.target.value))}
              className="w-full accent-[#0b57d0]"
            />
          </div>

          {/* Writes */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="calc-fs-writes" className="text-xs font-medium text-[#444746]">
                {t(lang, 'দৈনিক Firestore রাইট ইউনিট', 'Daily Firestore Write Units')}
              </label>
              <input
                aria-label={t(lang, 'দৈনিক Firestore রাইট ইউনিট লিখুন', 'Daily Firestore writes value')}
                type="number"
                min={0}
                max={10000000}
                step={1000}
                value={input.dailyFirestoreWrites}
                onChange={(e) => updateField('dailyFirestoreWrites', Number(e.target.value))}
                className="w-28 px-2.5 py-1 rounded-lg border border-[#c4c7c5] text-xs font-mono tabular-nums text-right bg-white"
              />
            </div>
            <input
              id="calc-fs-writes"
              type="range"
              min={0}
              max={200000}
              step={2000}
              value={Math.min(200000, input.dailyFirestoreWrites)}
              onChange={(e) => updateField('dailyFirestoreWrites', Number(e.target.value))}
              className="w-full accent-[#0b57d0]"
            />
          </div>

          {/* Realtime */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="calc-fs-rt" className="text-xs font-medium text-[#444746]">
                {t(lang, 'দৈনিক রিয়েল-টাইম আপডেট ইউনিট', 'Daily Real-Time Update Units')}
              </label>
              <input
                aria-label={t(
                  lang,
                  'দৈনিক রিয়েল-টাইম আপডেট ইউনিট লিখুন',
                  'Daily real-time updates value'
                )}
                type="number"
                min={0}
                max={10000000}
                step={1000}
                value={input.dailyRealtimeUpdates}
                onChange={(e) => updateField('dailyRealtimeUpdates', Number(e.target.value))}
                className="w-28 px-2.5 py-1 rounded-lg border border-[#c4c7c5] text-xs font-mono tabular-nums text-right bg-white"
              />
            </div>
            <input
              id="calc-fs-rt"
              type="range"
              min={0}
              max={250000}
              step={2500}
              value={Math.min(250000, input.dailyRealtimeUpdates)}
              onChange={(e) => updateField('dailyRealtimeUpdates', Number(e.target.value))}
              className="w-full accent-[#0b57d0]"
            />
          </div>

          {/* PageSpeed & FX Rate */}
          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-[#444746]">
                {t(lang, 'PageSpeed চেক/দিন', 'PageSpeed Checks/Day')}
              </span>
              <input
                type="number"
                min={0}
                max={500000}
                step={25}
                value={input.dailyPageSpeedChecks}
                onChange={(e) => updateField('dailyPageSpeedChecks', Number(e.target.value))}
                className="w-full px-3 py-2 rounded-xl border border-[#c4c7c5] text-xs font-mono tabular-nums bg-white"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-[#444746]">
                {t(lang, 'USD → BDT রেট (৳)', 'USD → BDT Rate (৳)')}
              </span>
              <input
                type="number"
                min={1}
                max={500}
                step={1}
                value={input.usdToBdtRate}
                onChange={(e) => updateField('usdToBdtRate', Number(e.target.value))}
                className="w-full px-3 py-2 rounded-xl border border-[#c4c7c5] text-xs font-mono tabular-nums bg-white"
              />
            </label>
          </div>
        </div>
      </div>

      {/* Metered PAYG Resource Consumption */}
      <div className="pt-4 border-t border-[#eef0f2] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-sm font-semibold text-[#1f1f1f]">
            {t(lang, 'মিটার্ড ক্লাউড রিসোর্স ও ইউনিট খরচ (PAYG)', 'Metered Cloud Resources & Unit Cost (PAYG)')}
          </h4>
          <span className="text-[11px] text-[#5f6368]">
            {t(
              lang,
              'প্রতিটি রিকোয়েস্ট ইউনিট ১ থেকেই কমার্শিয়াল PAYG রেটে বিল হয়',
              'All requests meter at commercial PAYG rates from unit 1'
            )}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {meteredResources.map((metric) => {
            const bdtEst = Math.round(metric.estimatedMonthlyUsd * estimate.sanitizedInput.usdToBdtRate);
            return (
              <div
                key={metric.id}
                className="p-3.5 rounded-2xl bg-[#f8f9fa] border border-[#e0e3e7] flex items-center justify-between gap-2 text-xs"
              >
                <div>
                  <p className="font-semibold text-[#1f1f1f]">
                    {lang === 'bn' ? metric.labelBn : metric.labelEn}
                  </p>
                  <p className="text-[11px] text-[#5f6368] font-mono tabular-nums mt-0.5">
                    {formatCompactCount(metric.dailyUsage)}/{t(lang, 'দিন', 'day')} ·{' '}
                    {formatCompactCount(metric.dailyUsage * 30)}/{t(lang, 'মাস', 'mo')} (
                    {lang === 'bn' ? metric.unitLabelBn : metric.unitLabelEn})
                  </p>
                </div>
                <div className="text-right font-mono tabular-nums shrink-0">
                  <p className="font-semibold text-[#0b57d0]">{formatUsd(metric.estimatedMonthlyUsd)}</p>
                  <p className="text-[11px] text-[#5f6368]">≈ {formatTaka(bdtEst)}/mo</p>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Itemized Paid Services Table */}
      <div className="pt-4 border-t border-[#eef0f2] space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-sm font-semibold text-[#1f1f1f]">
            {t(lang, 'সার্ভিসভিত্তিক মাসিক পেইড ব্রেকডাউন (PAYG)', 'Service-by-Service Monthly Paid Breakdown')}
          </h4>
          <span className="text-xs font-medium text-[#0b57d0]">
            {t(
              lang,
              `${estimate.services.length} / ${estimate.services.length} সার্ভিস পেইড মিটারিংয়ে`,
              `All ${estimate.services.length} services on commercial PAYG billing`
            )}
          </span>
        </div>

        <div className="overflow-x-auto border border-[#e0e3e7] rounded-2xl">
          <table className="w-full text-left text-xs border-collapse">
            <thead className="bg-[#f8f9fa] text-[#444746] border-b border-[#e0e3e7]">
              <tr>
                <th className="px-4 py-2.5 font-semibold">{t(lang, 'সার্ভিস', 'Service')}</th>
                <th className="px-4 py-2.5 font-semibold">{t(lang, 'কমার্শিয়াল রেট', 'Unit Rate')}</th>
                <th className="px-4 py-2.5 font-semibold">{t(lang, 'ব্যবহার', 'Usage')}</th>
                <th className="px-4 py-2.5 font-semibold text-right">
                  {t(lang, 'মাসিক বিল', 'Monthly Cost')}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#eef0f2]">
              {estimate.services.map((item) => (
                <tr key={item.id} className="hover:bg-[#f8f9fa]/70">
                  <td className="px-4 py-3 align-top">
                    <p className="font-semibold text-[#1f1f1f]">
                      {lang === 'bn' ? item.serviceBn : item.serviceEn}
                    </p>
                    <p className="text-[11px] text-[#5f6368] mt-0.5">
                      {lang === 'bn' ? item.noteBn : item.noteEn}
                    </p>
                  </td>
                  <td className="px-4 py-3 align-top text-[#444746]">
                    {lang === 'bn' ? item.freeTierBn : item.freeTierEn}
                  </td>
                  <td className="px-4 py-3 align-top text-[#444746] font-mono tabular-nums whitespace-nowrap">
                    {lang === 'bn' ? item.monthlyUsageSummaryBn : item.monthlyUsageSummaryEn}
                  </td>
                  <td className="px-4 py-3 align-top text-right whitespace-nowrap font-mono tabular-nums">
                    <div>
                      <p className="font-semibold text-[#1f1f1f]">{formatUsd(item.monthlyUsd)}</p>
                      <p className="text-[11px] text-[#5f6368]">≈ {formatTaka(item.monthlyBdt)}</p>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Commercial Billing Info */}
      <div className="p-3.5 rounded-2xl bg-[#f3f6fc] border border-[#d3e3fd] flex items-start gap-2.5 text-[11px] text-[#444746]">
        <Info className="w-4 h-4 text-[#0b57d0] shrink-0 mt-0.5" />
        <p>
          {t(
            lang,
            'এই ক্যালকুলেটরটি কমার্শিয়াল Pay-As-You-Go (PAYG) রেটে সকল AI, ডাটাবেজ, অথেনটিকেশন ও অ্যানালিটিক্স চার্জ প্রদর্শন করে। মাসের শেষে মোট ব্যবহৃত খরচের উপর বিল তৈরি হয় এবং আগে থেকে ক্রেডিট ডিপোজিট রাখলে তা স্বয়ংক্রিয়ভাবে বিলের সাথে সমন্বয় হয়।',
            'Estimates reflect commercial Pay-As-You-Go (PAYG) rates across AI inference/orchestration, cloud database ops, auth security, and analytics telemetry. Month-end invoices automatically deduct any prepaid deposits.'
          )}
        </p>
      </div>
    </section>
  );
}
