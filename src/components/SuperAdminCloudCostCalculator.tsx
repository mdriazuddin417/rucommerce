import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Calculator,
  CheckCircle2,
  Database,
  ExternalLink,
  Info,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  Store,
  Users,
} from 'lucide-react';
import type { LanguageCode, MerchantAdmin } from '../types';
import type { WorkspaceSnapshot } from '../hooks/useWorkspaceData';
import { t } from '../lib/i18n';
import { formatTaka } from '../utils/commerce';
import { loadPlatformSetting, savePlatformSetting } from '../utils/appStatePersistence';
import {
  calculateAllAdminsCloudCost,
  DEFAULT_USD_TO_BDT,
  GEMINI_MODEL_TIER_LIST,
  type AdminCostSource,
  type CloudCostInput,
  type DailyQuotaMetric,
  type GeminiModelTierId,
  type SharedCloudCostSettings,
} from '../utils/cloudCostCalculator';

interface SuperAdminCloudCostCalculatorProps {
  lang: LanguageCode;
  admins: MerchantAdmin[];
  isSandbox: boolean;
  activeUid?: string;
  sandboxTenants?: Record<string, WorkspaceSnapshot>;
  cloudSnapshots: WorkspaceSnapshot[];
  onRefreshSnapshots: () => Promise<void>;
  loadingSnapshots: boolean;
  onOpenAdminPanel: (admin: MerchantAdmin) => void | Promise<void>;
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

const DEFAULT_SHARED_SETTINGS: SharedCloudCostSettings = {
  modelTier: 'flash_lite',
  avgInputTokensPerReply: 1_200,
  avgOutputTokensPerReply: 220,
  usdToBdtRate: DEFAULT_USD_TO_BDT,
};

export function SuperAdminCloudCostCalculator({
  lang,
  admins,
  isSandbox,
  activeUid = 'super_admin',
  sandboxTenants,
  cloudSnapshots,
  onRefreshSnapshots,
  loadingSnapshots,
  onOpenAdminPanel,
}: SuperAdminCloudCostCalculatorProps) {
  const [selectedScope, setSelectedScope] = useState<'all' | string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [shared, setShared] = useState<SharedCloudCostSettings>(DEFAULT_SHARED_SETTINGS);
  const [overrides, setOverrides] = useState<Record<string, Partial<CloudCostInput>>>({});
  const [hydrated, setHydrated] = useState(false);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const skipNextSaveRef = useRef(true);

  useEffect(() => {
    let active = true;
    skipNextSaveRef.current = true;
    loadPlatformSetting<{
      shared?: Partial<SharedCloudCostSettings>;
      overrides?: Record<string, Partial<CloudCostInput>>;
    }>({
      settingId: 'cloud_cost_calculator',
      isSandbox,
      fallback: {},
    })
      .then(({ data, updatedAt }) => {
        if (!active) return;
        if (data.shared && typeof data.shared === 'object') {
          setShared((prev) => ({ ...prev, ...data.shared }));
        }
        if (data.overrides && typeof data.overrides === 'object') {
          setOverrides(data.overrides);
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
  }, [isSandbox]);

  useEffect(() => {
    if (!hydrated) return;
    if (skipNextSaveRef.current) {
      skipNextSaveRef.current = false;
      return;
    }
    const timer = window.setTimeout(() => {
      setSaving(true);
      setSaveError('');
      savePlatformSetting({
        settingId: 'cloud_cost_calculator',
        updatedBy: activeUid,
        isSandbox,
        payload: { shared, overrides },
      })
        .then(({ updatedAt }) => setSavedAt(updatedAt))
        .catch((err) => setSaveError(err instanceof Error ? err.message : String(err)))
        .finally(() => setSaving(false));
    }, 450);
    return () => window.clearTimeout(timer);
  }, [shared, overrides, hydrated, activeUid, isSandbox]);

  // Map available snapshots to each merchant admin so real replies/BYOK status populate automatically
  const adminSources: AdminCostSource[] = useMemo(() => {
    const snaps: WorkspaceSnapshot[] = isSandbox
      ? Object.entries(sandboxTenants || {})
          .filter(([key]) => key !== 'sandbox_super')
          .map(([, val]) => val)
      : cloudSnapshots;

    return admins.map((admin) => {
      const matchedSnap = snaps.find(
        (s) =>
          (admin.linkedUid && s.workspace?.ownerId === admin.linkedUid) ||
          s.workspace?.ownerId === admin.id ||
          s.workspace?.businessName?.trim().toLowerCase() === admin.businessName.trim().toLowerCase()
      );
      return {
        id: admin.id,
        businessName: admin.businessName,
        email: admin.email,
        status: admin.status,
        subscriptionPlan: admin.subscriptionPlan,
        creditsAllocated: admin.creditsAllocated,
        customModelKeyAllowed: admin.customModelKeyAllowed,
        totalRepliesUsed: matchedSnap?.workspace?.totalRepliesUsed,
        customModelKeyEnabled: matchedSnap?.workspace?.customModelKeyEnabled,
      };
    });
  }, [admins, cloudSnapshots, isSandbox, sandboxTenants]);

  const summary = useMemo(
    () => calculateAllAdminsCloudCost(adminSources, overrides, shared),
    [adminSources, overrides, shared]
  );

  const selectedItem = useMemo(
    () =>
      selectedScope === 'all'
        ? null
        : summary.items.find((item) => item.admin.id === selectedScope) || null,
    [selectedScope, summary.items]
  );

  const selectedMerchantAdmin = useMemo(
    () => (selectedItem ? admins.find((a) => a.id === selectedItem.admin.id) || null : null),
    [admins, selectedItem]
  );

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return summary.items;
    return summary.items.filter(
      (i) =>
        i.admin.businessName.toLowerCase().includes(q) ||
        i.admin.email.toLowerCase().includes(q) ||
        i.admin.subscriptionPlan.toLowerCase().includes(q)
    );
  }, [searchQuery, summary.items]);

  const updateAdminOverride = <K extends keyof CloudCostInput>(
    adminId: string,
    key: K,
    value: CloudCostInput[K]
  ) => {
    setOverrides((prev) => ({
      ...prev,
      [adminId]: {
        ...(prev[adminId] || {}),
        [key]: value,
      },
    }));
  };

  const resetAdminOverride = (adminId: string) => {
    setOverrides((prev) => {
      const next = { ...prev };
      delete next[adminId];
      return next;
    });
  };

  const resetAll = () => {
    setShared(DEFAULT_SHARED_SETTINGS);
    setOverrides({});
  };

  const tierBadge = (() => {
    if (summary.tierLevel === 'free_tier') {
      return {
        label: t(lang, 'ফ্রি টিয়ারের ভেতরে', 'Within Free Tier'),
        className: 'bg-[#e6f4ea] text-[#137333]',
      };
    }
    if (summary.tierLevel === 'low_usage') {
      return {
        label: t(lang, 'কম খরচের পে-অ্যাজ-ইউ-গো', 'Low Usage Tier'),
        className: 'bg-[#e8f0fe] text-[#0b57d0]',
      };
    }
    return {
      label: t(lang, 'হাই-স্কেল ইউসেজ', 'Scale Tier'),
      className: 'bg-[#fef7e0] text-[#b06000]',
    };
  })();

  const projectQuotas: DailyQuotaMetric[] = [
    summary.projectFirestoreReadsQuota,
    summary.projectFirestoreWritesQuota,
    summary.projectFirestoreRealtimeQuota,
    summary.projectPageSpeedQuota,
  ];

  const totalTokensMillions = (
    (summary.totalMonthlyInputTokens + summary.totalMonthlyOutputTokens) /
    1_000_000
  ).toFixed(2);

  return (
    <section
      aria-labelledby="super-cloud-cost-heading"
      className="bg-white rounded-3xl border border-[#e0e3e7] p-6 lg:p-8 space-y-6"
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1 max-w-2xl">
          <h3
            id="super-cloud-cost-heading"
            className="text-lg font-semibold text-[#1f1f1f] flex items-center gap-2"
          >
            <Calculator className="w-5 h-5 text-[#0b57d0]" />
            {t(
              lang,
              'সব অ্যাডমিনের মোট ও আলাদা ক্লাউড/API খরচ ক্যালকুলেটর',
              'Multi-Admin Cloud, Gemini API & Firebase Cost Calculator'
            )}
          </h3>
          <p className="text-xs text-[#444746]">
            {t(
              lang,
              'একসাথে সব মার্চেন্ট অ্যাডমিনের মোট খরচ দেখুন, অথবা নিচের তালিকা থেকে যেকোনো একটি অ্যাডমিন সিলেক্ট করে তার আলাদা ব্যবহার ও বিল হিসাব করুন।',
              'View combined project-wide costs across all merchants, or select any single admin to inspect and adjust their individual API and database usage.'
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
          <span className={`px-3 py-1.5 rounded-full text-xs font-semibold ${tierBadge.className}`}>
            {tierBadge.label}
          </span>
          {!isSandbox && (
            <button
              type="button"
              onClick={() => void onRefreshSnapshots()}
              disabled={loadingSnapshots}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border border-[#c4c7c5] text-xs font-medium text-[#1f1f1f] hover:bg-[#f3f6fc] disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingSnapshots ? 'animate-spin' : ''}`} />
              {loadingSnapshots
                ? t(lang, 'লোড হচ্ছে...', 'Syncing...')
                : t(lang, 'লাইভ ডাটা সিঙ্ক', 'Sync Live Usage')}
            </button>
          )}
          <button
            type="button"
            onClick={resetAll}
            aria-label={t(lang, 'সব রিসেট করুন', 'Reset all calculator settings')}
            title={t(lang, 'সব রিসেট করুন', 'Reset all')}
            className="p-2 rounded-full border border-[#c4c7c5] text-[#444746] hover:bg-[#f3f6fc]"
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

      {/* Scope Selector: All Admins Total OR Any Individual Admin */}
      <div className="p-4 rounded-2xl bg-[#f3f6fc] border border-[#d3e3fd] flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <label className="block flex-1 space-y-1">
          <span className="text-xs font-semibold text-[#041e49] flex items-center gap-1.5">
            <Users className="w-3.5 h-3.5" />
            {t(lang, 'হিসাব দেখার পরিসর নির্বাচন করুন', 'Select Scope (All Admins or Single Admin)')}
          </span>
          <select
            value={selectedScope}
            onChange={(e) => setSelectedScope(e.target.value)}
            className="w-full px-3.5 py-2.5 rounded-xl border border-[#0b57d0]/40 bg-white text-sm font-medium text-[#1f1f1f]"
          >
            <option value="all">
              {t(
                lang,
                `সব অ্যাডমিনের মোট হিসাব (${summary.totalAdmins} জন — ${summary.activeAdmins} সক্রিয়)`,
                `All Admins Combined Total (${summary.totalAdmins} admins — ${summary.activeAdmins} active)`
              )}
            </option>
            {summary.items.map((item) => (
              <option key={item.admin.id} value={item.admin.id}>
                {item.admin.businessName} — {item.admin.email} ({item.admin.subscriptionPlan.toUpperCase()} ·{' '}
                {item.admin.status === 'active'
                  ? t(lang, 'সক্রিয়', 'Active')
                  : t(lang, 'সাসপেন্ডেড', 'Suspended')}
                {item.isOverridden ? ' *' : ''})
              </option>
            ))}
          </select>
        </label>

        {selectedItem && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setSelectedScope('all')}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full bg-white border border-[#c4c7c5] text-xs font-medium text-[#1f1f1f] hover:bg-[#f8f9fa]"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              {t(lang, 'সব অ্যাডমিনের মোট', 'All Admins Total')}
            </button>
            {selectedMerchantAdmin && (
              <button
                type="button"
                onClick={() => void onOpenAdminPanel(selectedMerchantAdmin)}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full bg-[#0b57d0] text-white text-xs font-medium hover:bg-[#0842a0]"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                {t(lang, 'শপ প্যানেল খুলুন', 'Open Shop Panel')}
              </button>
            )}
          </div>
        )}
      </div>

      {/* ========================= VIEW A: ALL ADMINS TOTAL ========================= */}
      {!selectedItem ? (
        <div className="space-y-6">
          {/* KPI Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="p-4 rounded-2xl bg-[#f3f6fc] border border-[#d3e3fd] space-y-1">
              <p className="text-xs font-medium text-[#444746]">
                {t(lang, 'মোট প্ল্যাটফর্ম খরচ (মাসিক)', 'Total Platform Cost / Mo')}
              </p>
              <p
                data-testid="super-total-usd"
                className="text-2xl font-bold font-mono tabular-nums text-[#0b57d0]"
              >
                {formatUsd(summary.totalPlatformOwnerUsd)}
              </p>
              <p className="text-xs font-mono tabular-nums font-semibold text-[#1f1f1f]">
                ≈ {formatTaka(summary.totalPlatformOwnerBdt)}{' '}
                <span className="font-sans font-normal text-[#5f6368]">
                  {t(lang, '/ মাস', '/ mo')}
                </span>
              </p>
            </div>

            <div className="p-4 rounded-2xl bg-[#f8f9fa] border border-[#e0e3e7] space-y-1">
              <p className="text-xs font-medium text-[#444746] flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-[#0b57d0]" />
                {t(lang, 'মোট Gemini API', 'Combined Gemini API')}
              </p>
              <p className="text-xl font-bold font-mono tabular-nums text-[#1f1f1f]">
                {formatUsd(summary.geminiPlatformUsd)}
              </p>
              <p className="text-[11px] font-mono tabular-nums text-[#5f6368]">
                {summary.totalMonthlyAiReplies.toLocaleString()} {t(lang, 'রিপ্লাই', 'replies')} ·{' '}
                {totalTokensMillions}M {t(lang, 'টোকেন', 'tokens')}
              </p>
              {summary.byokAdmins > 0 && (
                <p className="text-[11px] text-[#137333]">
                  {t(
                    lang,
                    `${summary.byokAdmins} জন BYOK (মোট সরাসরি: ${formatUsd(summary.geminiDirectUsd)})`,
                    `${summary.byokAdmins} BYOK (direct total: ${formatUsd(summary.geminiDirectUsd)})`
                  )}
                </p>
              )}
            </div>

            <div className="p-4 rounded-2xl bg-[#f8f9fa] border border-[#e0e3e7] space-y-1">
              <p className="text-xs font-medium text-[#444746] flex items-center gap-1.5">
                <Database className="w-3.5 h-3.5 text-[#0b57d0]" />
                {t(lang, 'মোট Firestore (প্রজেক্ট)', 'Project Firestore')}
              </p>
              <p
                className={`text-xl font-bold font-mono tabular-nums ${
                  summary.hasFirestoreOverage ? 'text-[#b06000]' : 'text-[#137333]'
                }`}
              >
                {summary.hasFirestoreOverage
                  ? formatUsd(summary.projectFirestoreMonthlyUsd)
                  : '$0.00'}
              </p>
              <p className="text-[11px] text-[#5f6368]">
                {summary.hasFirestoreOverage
                  ? t(
                      lang,
                      `ওভারেজ ≈ ${formatTaka(summary.projectFirestoreMonthlyBdt)}/মাস`,
                      `Overage ≈ ${formatTaka(summary.projectFirestoreMonthlyBdt)}/mo`
                    )
                  : t(lang, 'ফ্রি কোটার ভেতরেই আছে', 'Within project free tier')}
              </p>
            </div>

            <div className="p-4 rounded-2xl bg-[#f8f9fa] border border-[#e0e3e7] space-y-1">
              <p className="text-xs font-medium text-[#444746] flex items-center gap-1.5">
                <Store className="w-3.5 h-3.5 text-[#0b57d0]" />
                {t(lang, 'মোট মার্চেন্ট অ্যাডমিন', 'Total Merchant Admins')}
              </p>
              <p className="text-xl font-bold font-mono tabular-nums text-[#1f1f1f]">
                {summary.activeAdmins}{' '}
                <span className="text-sm font-normal text-[#5f6368]">/ {summary.totalAdmins}</span>
              </p>
              <p className="text-[11px] text-[#5f6368]">
                {t(
                  lang,
                  `সাসপেন্ডেড: ${summary.suspendedAdmins} · BYOK: ${summary.byokAdmins}`,
                  `Suspended: ${summary.suspendedAdmins} · BYOK: ${summary.byokAdmins}`
                )}
              </p>
            </div>
          </div>

          {/* Global Shared Defaults */}
          <div className="p-4 rounded-2xl bg-[#f8f9fa] border border-[#e0e3e7] space-y-3">
            <p className="text-xs font-semibold text-[#1f1f1f]">
              {t(
                lang,
                'সব অ্যাডমিনের ডিফল্ট রেট ও মডেল (আলাদা এডিট না করলে এটি প্রযোজ্য)',
                'Shared Defaults Across All Admins (unless individually overridden)'
              )}
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <label className="block space-y-1">
                <span className="text-[11px] font-medium text-[#444746]">
                  {t(lang, 'ডিফল্ট Gemini মডেল', 'Default Gemini Model')}
                </span>
                <select
                  value={shared.modelTier}
                  onChange={(e) =>
                    setShared((prev) => ({
                      ...prev,
                      modelTier: e.target.value as GeminiModelTierId,
                    }))
                  }
                  className="w-full px-3 py-2 rounded-xl border border-[#c4c7c5] bg-white text-xs font-medium"
                >
                  {GEMINI_MODEL_TIER_LIST.map((tier) => (
                    <option key={tier.id} value={tier.id}>
                      {lang === 'bn' ? tier.labelBn : tier.labelEn} (${tier.inputPerMillionUsd}/$
                      {tier.outputPerMillionUsd})
                    </option>
                  ))}
                </select>
              </label>

              <label className="block space-y-1">
                <span className="text-[11px] font-medium text-[#444746]">
                  {t(lang, 'গড় ইনপুট টোকেন/রিপ্লাই', 'Avg Input Tokens/Reply')}
                </span>
                <input
                  type="number"
                  min={0}
                  max={200000}
                  step={100}
                  value={shared.avgInputTokensPerReply}
                  onChange={(e) =>
                    setShared((prev) => ({
                      ...prev,
                      avgInputTokensPerReply: Number(e.target.value),
                    }))
                  }
                  className="w-full px-3 py-2 rounded-xl border border-[#c4c7c5] bg-white text-xs font-mono tabular-nums"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-[11px] font-medium text-[#444746]">
                  {t(lang, 'গড় আউটপুট টোকেন/রিপ্লাই', 'Avg Output Tokens/Reply')}
                </span>
                <input
                  type="number"
                  min={0}
                  max={32000}
                  step={50}
                  value={shared.avgOutputTokensPerReply}
                  onChange={(e) =>
                    setShared((prev) => ({
                      ...prev,
                      avgOutputTokensPerReply: Number(e.target.value),
                    }))
                  }
                  className="w-full px-3 py-2 rounded-xl border border-[#c4c7c5] bg-white text-xs font-mono tabular-nums"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-[11px] font-medium text-[#444746]">
                  {t(lang, 'USD → BDT রেট (৳)', 'USD → BDT Rate (৳)')}
                </span>
                <input
                  type="number"
                  min={1}
                  max={500}
                  step={1}
                  value={shared.usdToBdtRate}
                  onChange={(e) =>
                    setShared((prev) => ({
                      ...prev,
                      usdToBdtRate: Number(e.target.value),
                    }))
                  }
                  className="w-full px-3 py-2 rounded-xl border border-[#c4c7c5] bg-white text-xs font-mono tabular-nums"
                />
              </label>
            </div>
          </div>

          {/* Project-Wide Free-Tier Progress Bars */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-sm font-semibold text-[#1f1f1f]">
                {t(
                  lang,
                  'প্রজেক্ট-ওয়াইড দৈনিক ফ্রি কোটা (সব অ্যাডমিন মিলিয়ে)',
                  'Project-Wide Daily Free-Tier Usage (All Admins Combined)'
                )}
              </h4>
              <span className="text-[11px] text-[#5f6368]">
                {t(
                  lang,
                  'Firebase ফ্রি কোটা প্রতি প্রজেক্টে ১ বার দেওয়া হয়',
                  'Free quotas are shared once per Google Cloud project'
                )}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {projectQuotas.map((metric) => {
                const barColor =
                  metric.status === 'over'
                    ? 'bg-[#d93025]'
                    : metric.status === 'warning'
                      ? 'bg-[#e37400]'
                      : 'bg-[#137333]';
                const textColor =
                  metric.status === 'over'
                    ? 'text-[#b3261e]'
                    : metric.status === 'warning'
                      ? 'text-[#b06000]'
                      : 'text-[#137333]';
                const clampedWidth = Math.min(
                  100,
                  Math.max(metric.dailyUsage > 0 ? 3 : 0, metric.utilizationPercent)
                );

                return (
                  <div
                    key={metric.id}
                    className="p-3.5 rounded-2xl bg-[#f8f9fa] border border-[#e0e3e7] space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2 text-xs">
                      <div>
                        <p className="font-semibold text-[#1f1f1f]">
                          {lang === 'bn' ? metric.labelBn : metric.labelEn}
                        </p>
                        <p className="text-[11px] text-[#5f6368] font-mono tabular-nums">
                          {formatCompactCount(metric.dailyUsage)} /{' '}
                          {formatCompactCount(metric.dailyFreeLimit)} (
                          {lang === 'bn' ? metric.unitLabelBn : metric.unitLabelEn})
                        </p>
                      </div>
                      <span
                        className={`font-mono tabular-nums font-semibold flex items-center gap-1 ${textColor}`}
                      >
                        {metric.status === 'ok' ? (
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        ) : (
                          <AlertTriangle className="w-3.5 h-3.5" />
                        )}
                        {metric.utilizationPercent}%
                      </span>
                    </div>
                    <div className="w-full h-2 rounded-full bg-[#e0e3e7] overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all ${barColor}`}
                        style={{ width: `${clampedWidth}%` }}
                      />
                    </div>
                    {metric.dailyOverage > 0 && metric.ratePerMillionUsd > 0 && (
                      <p className="text-[11px] text-[#b3261e] font-mono tabular-nums">
                        {t(
                          lang,
                          `ওভারেজ: +${formatCompactCount(metric.dailyOverage)}/দিন ≈ ${formatUsd(metric.estimatedMonthlyUsd)}/মাস`,
                          `Overage: +${formatCompactCount(metric.dailyOverage)}/day ≈ ${formatUsd(metric.estimatedMonthlyUsd)}/mo`
                        )}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Per-Admin Breakdown Table */}
          <div className="space-y-3 pt-2 border-t border-[#eef0f2]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-sm font-semibold text-[#1f1f1f]">
                {t(
                  lang,
                  'প্রতিটি অ্যাডমিন অনুযায়ী খরচের তালিকা',
                  'Per-Admin Cost Breakdown'
                )}
              </h4>
              <div className="relative w-full sm:w-64">
                <Search className="w-3.5 h-3.5 text-[#5f6368] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={t(lang, 'অ্যাডমিন খুঁজুন...', 'Search admin or email...')}
                  className="w-full pl-8 pr-3 py-1.5 rounded-full border border-[#c4c7c5] text-xs bg-white"
                />
              </div>
            </div>

            {filteredItems.length === 0 ? (
              <div className="p-8 text-center rounded-2xl border border-dashed border-[#c4c7c5] text-xs text-[#5f6368]">
                {t(lang, 'কোনো মার্চেন্ট অ্যাডমিন পাওয়া যায়নি।', 'No merchant admins found.')}
              </div>
            ) : (
              <div className="overflow-x-auto border border-[#e0e3e7] rounded-2xl">
                <table className="w-full text-left text-xs border-collapse">
                  <thead className="bg-[#f8f9fa] text-[#444746] border-b border-[#e0e3e7]">
                    <tr>
                      <th className="px-4 py-2.5 font-semibold">{t(lang, 'মার্চেন্ট শপ', 'Merchant Admin')}</th>
                      <th className="px-4 py-2.5 font-semibold">{t(lang, 'প্ল্যান / স্ট্যাটাস', 'Plan / Status')}</th>
                      <th className="px-4 py-2.5 font-semibold text-right">{t(lang, 'AI রিপ্লাই/মাস', 'Replies/Mo')}</th>
                      <th className="px-4 py-2.5 font-semibold text-right">{t(lang, 'রিড / রাইট/দিন', 'R/W per Day')}</th>
                      <th className="px-4 py-2.5 font-semibold text-right">{t(lang, 'Gemini খরচ', 'Gemini Est.')}</th>
                      <th className="px-4 py-2.5 font-semibold text-right">{t(lang, 'অ্যাকশন', 'Action')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#eef0f2]">
                    {filteredItems.map((item) => (
                      <tr key={item.admin.id} className="hover:bg-[#f3f6fc]/60">
                        <td className="px-4 py-3 align-top">
                          <p className="font-semibold text-[#1f1f1f] flex items-center gap-1.5">
                            {item.admin.businessName}
                            {item.isOverridden && (
                              <span
                                title={t(lang, 'কাস্টম মান সেট করা আছে', 'Custom override applied')}
                                className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-[#e8f0fe] text-[#0b57d0]"
                              >
                                {t(lang, 'কাস্টম', 'Edited')}
                              </span>
                            )}
                          </p>
                          <p className="text-[11px] text-[#5f6368] font-mono">{item.admin.email}</p>
                        </td>
                        <td className="px-4 py-3 align-top">
                          <p className="font-semibold uppercase text-[#1f1f1f]">
                            {item.admin.subscriptionPlan}
                          </p>
                          <p
                            className={`text-[11px] font-medium ${
                              item.admin.status === 'active' ? 'text-[#137333]' : 'text-[#b3261e]'
                            }`}
                          >
                            {item.admin.status === 'active'
                              ? t(lang, 'সক্রিয়', 'Active')
                              : t(lang, 'সাসপেন্ডেড', 'Suspended')}
                            {item.input.useOwnApiKey ? ' · BYOK' : ''}
                          </p>
                        </td>
                        <td className="px-4 py-3 align-top text-right font-mono tabular-nums text-[#1f1f1f]">
                          {item.input.monthlyAiReplies.toLocaleString()}
                          <p className="text-[10px] text-[#5f6368]">
                            {item.breakdown.selectedModel.id === 'flash_lite'
                              ? 'Flash-Lite'
                              : item.breakdown.selectedModel.id === 'flash'
                                ? 'Flash'
                                : 'Pro'}
                          </p>
                        </td>
                        <td className="px-4 py-3 align-top text-right font-mono tabular-nums text-[#444746] whitespace-nowrap">
                          {formatCompactCount(item.input.dailyFirestoreReads)} /{' '}
                          {formatCompactCount(item.input.dailyFirestoreWrites)}
                        </td>
                        <td className="px-4 py-3 align-top text-right font-mono tabular-nums whitespace-nowrap">
                          {item.input.useOwnApiKey ? (
                            <div>
                              <span className="font-semibold text-[#137333]">$0.00</span>
                              <p className="text-[10px] text-[#5f6368]">
                                {t(lang, 'নিজের কি:', 'Direct:')}{' '}
                                {formatUsd(item.breakdown.geminiDirectUsd)}
                              </p>
                            </div>
                          ) : (
                            <div>
                              <span className="font-semibold text-[#1f1f1f]">
                                {formatUsd(item.breakdown.geminiPlatformUsd)}
                              </span>
                              <p className="text-[10px] text-[#5f6368]">
                                ≈ {formatTaka(item.breakdown.geminiPlatformBdt)} (
                                {item.sharePercentOfPlatformCost}%)
                              </p>
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 align-top text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => setSelectedScope(item.admin.id)}
                            className="px-3 py-1.5 rounded-full border border-[#0b57d0] text-[#0b57d0] text-[11px] font-medium hover:bg-[#e8f0fe] transition-colors"
                          >
                            {t(lang, 'সিলেক্ট ও এডিট', 'Select & Edit')}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      ) : (
        /* ========================= VIEW B: SINGLE ADMIN DETAIL ========================= */
        <div className="space-y-6">
          {/* Selected Admin Banner */}
          <div className="p-4 rounded-2xl bg-[#f8f9fa] border border-[#e0e3e7] flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-base font-semibold text-[#1f1f1f] flex items-center gap-2">
                {selectedItem.admin.businessName}
                <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold uppercase bg-[#e8f0fe] text-[#0b57d0]">
                  {selectedItem.admin.subscriptionPlan}
                </span>
                <span
                  className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                    selectedItem.admin.status === 'active'
                      ? 'bg-[#e6f4ea] text-[#137333]'
                      : 'bg-[#fce8e6] text-[#b3261e]'
                  }`}
                >
                  {selectedItem.admin.status === 'active'
                    ? t(lang, 'সক্রিয়', 'Active')
                    : t(lang, 'সাসপেন্ডেড', 'Suspended')}
                </span>
              </p>
              <p className="text-xs text-[#5f6368] font-mono mt-0.5">
                {selectedItem.admin.email} · {t(lang, 'বরাদ্দ ক্রেডিট:', 'Credits:')}{' '}
                {selectedItem.admin.creditsAllocated.toLocaleString()}
              </p>
            </div>
            {selectedItem.isOverridden && (
              <button
                type="button"
                onClick={() => resetAdminOverride(selectedItem.admin.id)}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border border-[#c4c7c5] text-xs font-medium text-[#444746] hover:bg-white"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                {t(lang, 'এই অ্যাডমিন রিসেট করুন', 'Reset This Admin')}
              </button>
            )}
          </div>

          {/* Single Admin KPI Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="p-4 rounded-2xl bg-[#f3f6fc] border border-[#d3e3fd] space-y-1">
              <p className="text-xs font-medium text-[#444746]">
                {t(lang, 'এই অ্যাডমিনের মাসিক Gemini খরচ', 'Admin Monthly Gemini Cost')}
              </p>
              <p className="text-2xl font-bold font-mono tabular-nums text-[#0b57d0]">
                {formatUsd(selectedItem.breakdown.geminiPlatformUsd)}
              </p>
              <p className="text-xs font-mono tabular-nums text-[#1f1f1f]">
                ≈ {formatTaka(selectedItem.breakdown.geminiPlatformBdt)} (
                {selectedItem.sharePercentOfPlatformCost}% {t(lang, 'মোটের অংশ', 'of total')})
              </p>
              {selectedItem.input.useOwnApiKey && (
                <p className="text-[11px] text-[#137333]">
                  {t(
                    lang,
                    `BYOK চালু — সরাসরি বিল: ${formatUsd(selectedItem.breakdown.geminiDirectUsd)}`,
                    `BYOK active — direct bill: ${formatUsd(selectedItem.breakdown.geminiDirectUsd)}`
                  )}
                </p>
              )}
            </div>

            <div className="p-4 rounded-2xl bg-[#f8f9fa] border border-[#e0e3e7] space-y-1">
              <p className="text-xs font-medium text-[#444746]">
                {t(lang, 'এককভাবে থাকলে মাসিক মোট (DB সহ)', 'Standalone Est. (incl. DB)')}
              </p>
              <p className="text-xl font-bold font-mono tabular-nums text-[#1f1f1f]">
                {formatUsd(selectedItem.breakdown.totalPlatformOwnerUsd)}
              </p>
              <p className="text-[11px] font-mono tabular-nums text-[#5f6368]">
                ≈ {formatTaka(selectedItem.breakdown.totalPlatformOwnerBdt)}{' '}
                {t(lang, '/ মাস', '/ mo')}
              </p>
            </div>

            <div className="p-4 rounded-2xl bg-[#f8f9fa] border border-[#e0e3e7] space-y-1">
              <p className="text-xs font-medium text-[#444746]">
                {t(lang, 'সব অ্যাডমিন সহ প্রজেক্ট মোট', 'Combined All-Admins Total')}
              </p>
              <p className="text-xl font-bold font-mono tabular-nums text-[#1f1f1f]">
                {formatUsd(summary.totalPlatformOwnerUsd)}
              </p>
              <p className="text-[11px] font-mono tabular-nums text-[#5f6368]">
                ≈ {formatTaka(summary.totalPlatformOwnerBdt)} ({summary.activeAdmins}{' '}
                {t(lang, 'সক্রিয়', 'active')})
              </p>
            </div>
          </div>

          {/* Interactive Controls for This Single Admin */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 pt-2 border-t border-[#eef0f2]">
            <div className="space-y-4">
              <h4 className="text-sm font-semibold text-[#1f1f1f] flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-[#0b57d0]" />
                {t(lang, 'এই অ্যাডমিনের Gemini API ব্যবহার', 'Gemini API Inputs for This Admin')}
              </h4>

              <div className="grid grid-cols-3 gap-2">
                {GEMINI_MODEL_TIER_LIST.map((tier) => {
                  const selected = selectedItem.input.modelTier === tier.id;
                  return (
                    <button
                      key={tier.id}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => updateAdminOverride(selectedItem.admin.id, 'modelTier', tier.id)}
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
                      <p className="text-[11px] font-mono tabular-nums">
                        ${tier.inputPerMillionUsd} / ${tier.outputPerMillionUsd}
                      </p>
                    </button>
                  );
                })}
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="super-admin-replies" className="text-xs font-medium text-[#444746]">
                    {t(lang, 'মাসিক AI রিপ্লাই', 'Monthly AI Replies')}
                  </label>
                  <input
                    aria-label={t(lang, 'মাসিক AI রিপ্লাই লিখুন', 'Admin monthly AI replies')}
                    type="number"
                    min={0}
                    max={1000000}
                    step={100}
                    value={selectedItem.input.monthlyAiReplies}
                    onChange={(e) =>
                      updateAdminOverride(
                        selectedItem.admin.id,
                        'monthlyAiReplies',
                        Number(e.target.value)
                      )
                    }
                    className="w-28 px-2.5 py-1 rounded-lg border border-[#c4c7c5] text-xs font-mono tabular-nums text-right bg-white"
                  />
                </div>
                <input
                  id="super-admin-replies"
                  type="range"
                  min={0}
                  max={100000}
                  step={500}
                  value={Math.min(100000, selectedItem.input.monthlyAiReplies)}
                  onChange={(e) =>
                    updateAdminOverride(
                      selectedItem.admin.id,
                      'monthlyAiReplies',
                      Number(e.target.value)
                    )
                  }
                  className="w-full accent-[#0b57d0]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-[#444746]">
                    {t(lang, 'ইনপুট টোকেন/রিপ্লাই', 'Input Tokens/Reply')}
                  </span>
                  <input
                    type="number"
                    min={0}
                    max={200000}
                    step={100}
                    value={selectedItem.input.avgInputTokensPerReply}
                    onChange={(e) =>
                      updateAdminOverride(
                        selectedItem.admin.id,
                        'avgInputTokensPerReply',
                        Number(e.target.value)
                      )
                    }
                    className="w-full px-3 py-2 rounded-xl border border-[#c4c7c5] text-xs font-mono tabular-nums bg-white"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-[#444746]">
                    {t(lang, 'আউটপুট টোকেন/রিপ্লাই', 'Output Tokens/Reply')}
                  </span>
                  <input
                    type="number"
                    min={0}
                    max={32000}
                    step={50}
                    value={selectedItem.input.avgOutputTokensPerReply}
                    onChange={(e) =>
                      updateAdminOverride(
                        selectedItem.admin.id,
                        'avgOutputTokensPerReply',
                        Number(e.target.value)
                      )
                    }
                    className="w-full px-3 py-2 rounded-xl border border-[#c4c7c5] text-xs font-mono tabular-nums bg-white"
                  />
                </label>
              </div>

              <label className="flex items-start gap-2.5 p-3 rounded-2xl bg-[#f8f9fa] border border-[#e0e3e7] cursor-pointer">
                <input
                  type="checkbox"
                  checked={selectedItem.input.useOwnApiKey}
                  onChange={(e) =>
                    updateAdminOverride(selectedItem.admin.id, 'useOwnApiKey', e.target.checked)
                  }
                  className="mt-0.5 accent-[#0b57d0]"
                />
                <span className="space-y-0.5">
                  <span className="block text-xs font-semibold text-[#1f1f1f]">
                    {t(
                      lang,
                      'নিজের Gemini API কি (BYOK) ব্যবহার করছে',
                      'Using own Gemini API key (BYOK)'
                    )}
                  </span>
                  <span className="block text-[11px] text-[#5f6368]">
                    {t(
                      lang,
                      selectedItem.admin.customModelKeyAllowed
                        ? 'এই অ্যাডমিনের BYOK অনুমতি চালু আছে।'
                        : 'এখানে টগল করলে মোট বিলের প্রভাব দেখতে পারবেন।',
                      selectedItem.admin.customModelKeyAllowed
                        ? 'BYOK permission is enabled for this merchant.'
                        : 'Toggle to simulate offloading Gemini spend to this merchant.'
                    )}
                  </span>
                </span>
              </label>
            </div>

            <div className="space-y-4">
              <h4 className="text-sm font-semibold text-[#1f1f1f] flex items-center gap-1.5">
                <Database className="w-4 h-4 text-[#0b57d0]" />
                {t(lang, 'দৈনিক Firebase ও PageSpeed ব্যবহার', 'Daily Firebase & PageSpeed Inputs')}
              </h4>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="super-admin-reads" className="text-xs font-medium text-[#444746]">
                    {t(lang, 'দৈনিক Firestore রিড', 'Daily Firestore Reads')}
                  </label>
                  <input
                    aria-label={t(lang, 'দৈনিক Firestore রিড লিখুন', 'Admin daily reads')}
                    type="number"
                    min={0}
                    max={10000000}
                    step={1000}
                    value={selectedItem.input.dailyFirestoreReads}
                    onChange={(e) =>
                      updateAdminOverride(
                        selectedItem.admin.id,
                        'dailyFirestoreReads',
                        Number(e.target.value)
                      )
                    }
                    className="w-28 px-2.5 py-1 rounded-lg border border-[#c4c7c5] text-xs font-mono tabular-nums text-right bg-white"
                  />
                </div>
                <input
                  id="super-admin-reads"
                  type="range"
                  min={0}
                  max={250000}
                  step={2500}
                  value={Math.min(250000, selectedItem.input.dailyFirestoreReads)}
                  onChange={(e) =>
                    updateAdminOverride(
                      selectedItem.admin.id,
                      'dailyFirestoreReads',
                      Number(e.target.value)
                    )
                  }
                  className="w-full accent-[#0b57d0]"
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="super-admin-writes" className="text-xs font-medium text-[#444746]">
                    {t(lang, 'দৈনিক Firestore রাইট', 'Daily Firestore Writes')}
                  </label>
                  <input
                    aria-label={t(lang, 'দৈনিক Firestore রাইট লিখুন', 'Admin daily writes')}
                    type="number"
                    min={0}
                    max={10000000}
                    step={1000}
                    value={selectedItem.input.dailyFirestoreWrites}
                    onChange={(e) =>
                      updateAdminOverride(
                        selectedItem.admin.id,
                        'dailyFirestoreWrites',
                        Number(e.target.value)
                      )
                    }
                    className="w-28 px-2.5 py-1 rounded-lg border border-[#c4c7c5] text-xs font-mono tabular-nums text-right bg-white"
                  />
                </div>
                <input
                  id="super-admin-writes"
                  type="range"
                  min={0}
                  max={200000}
                  step={2000}
                  value={Math.min(200000, selectedItem.input.dailyFirestoreWrites)}
                  onChange={(e) =>
                    updateAdminOverride(
                      selectedItem.admin.id,
                      'dailyFirestoreWrites',
                      Number(e.target.value)
                    )
                  }
                  className="w-full accent-[#0b57d0]"
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="super-admin-rt" className="text-xs font-medium text-[#444746]">
                    {t(lang, 'দৈনিক রিয়েল-টাইম আপডেট', 'Daily Real-Time Updates')}
                  </label>
                  <input
                    aria-label={t(
                      lang,
                      'দৈনিক রিয়েল-টাইম আপডেট লিখুন',
                      'Admin daily real-time updates'
                    )}
                    type="number"
                    min={0}
                    max={10000000}
                    step={1000}
                    value={selectedItem.input.dailyRealtimeUpdates}
                    onChange={(e) =>
                      updateAdminOverride(
                        selectedItem.admin.id,
                        'dailyRealtimeUpdates',
                        Number(e.target.value)
                      )
                    }
                    className="w-28 px-2.5 py-1 rounded-lg border border-[#c4c7c5] text-xs font-mono tabular-nums text-right bg-white"
                  />
                </div>
                <input
                  id="super-admin-rt"
                  type="range"
                  min={0}
                  max={250000}
                  step={2500}
                  value={Math.min(250000, selectedItem.input.dailyRealtimeUpdates)}
                  onChange={(e) =>
                    updateAdminOverride(
                      selectedItem.admin.id,
                      'dailyRealtimeUpdates',
                      Number(e.target.value)
                    )
                  }
                  className="w-full accent-[#0b57d0]"
                />
              </div>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-[#444746]">
                  {t(lang, 'PageSpeed চেক/দিন', 'PageSpeed Checks/Day')}
                </span>
                <input
                  type="number"
                  min={0}
                  max={500000}
                  step={25}
                  value={selectedItem.input.dailyPageSpeedChecks}
                  onChange={(e) =>
                    updateAdminOverride(
                      selectedItem.admin.id,
                      'dailyPageSpeedChecks',
                      Number(e.target.value)
                    )
                  }
                  className="w-full px-3 py-2 rounded-xl border border-[#c4c7c5] text-xs font-mono tabular-nums bg-white"
                />
              </label>
            </div>
          </div>
        </div>
      )}

      {/* Disclaimer */}
      <div className="p-3.5 rounded-2xl bg-[#f3f6fc] border border-[#d3e3fd] flex items-start gap-2.5 text-[11px] text-[#444746]">
        <Info className="w-4 h-4 text-[#0b57d0] shrink-0 mt-0.5" />
        <p>
          {t(
            lang,
            'যেসব অ্যাডমিনের লাইভ রিপ্লাই ডাটা লোড হয়নি, তাদের জন্য প্ল্যান অনুযায়ী আনুমানিক মান (Starter: ১.৫K, Growth: ৫K, Pro: ১৫K রিপ্লাই/মাস) ধরা হয়েছে। Firestore Enterprise-এর দৈনিক ফ্রি কোটা (৫০K রিড, ৪০K রাইট, ৫০K রিয়েল-টাইম) পুরো প্রজেক্টে সব অ্যাডমিনের জন্য একসাথে হিসাব করা হয়।',
            'Admins without loaded live snapshots use plan-based baselines (Starter: 1.5K, Growth: 5K, Pro: 15K replies/mo; suspended: 0). Firestore Enterprise daily free quotas (50K reads, 40K writes, 50K real-time) are calculated once across the combined project.'
          )}
        </p>
      </div>
    </section>
  );
}
