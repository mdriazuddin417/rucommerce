import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Bell,
  Calculator,
  CalendarDays,
  CheckCircle2,
  Cloud,
  Database,
  Mail,
  Mic,
  PauseCircle,
  PlayCircle,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  ShieldAlert,
  Sparkles,
  Trash2,
  TrendingUp,
  Volume2,
  Zap,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type {
  LanguageCode,
  MerchantAdmin,
  PlatformInvoice,
  TenantGatewayUsage,
} from '../types';
import type { WorkspaceSnapshot } from '../hooks/useWorkspaceData';
import { t } from '../lib/i18n';
import { apiFetch } from '../lib/apiClient';
import { formatTaka } from '../utils/commerce';
import { loadPlatformSetting, savePlatformSetting } from '../utils/appStatePersistence';
import { GEMINI_MODEL_TIER_LIST, type GeminiModelTierId } from '../utils/cloudCostCalculator';
import { PLAN_MONTHLY_QUOTA } from '../utils/commerceExtensions';
import { BOOTSTRAPPED_SUPER_ADMIN_EMAIL } from '../utils/rbac';
import {
  getBrowserNotificationPermission,
  playAlertChime,
  requestBrowserNotificationPermission,
  triggerBrowserPush,
} from '../utils/soundAlerts';
import {
  buildLast30DaysCostAndTokenSeries,
  computeAllPlatformCosts,
  evaluateBudgetAlerts,
  getDefaultAllCostsTrackerState,
  getServiceCardProgressMetrics,
  STT_MODEL_RATES_PER_MINUTE_USD,
  TTS_MODEL_RATES_PER_MINUTE_USD,
  type AllCostsTrackerState,
  type BudgetAlertHistoryItem,
  type ComputedServiceCostRow,
  type CostCurrency,
  type CostServiceCategory,
  type LivePlatformUsageSeeds,
  type PlatformHealthFlags,
  type ServiceCardProgressMetrics,
  type SttModelTierId,
  type TtsModelTierId,
} from '../utils/allCostsTracker';
import {
  normalizePlatformTtsServiceId,
  PLATFORM_TTS_SERVICE_LIST,
  type PlatformTtsServiceId,
} from '../utils/ttsProviders';
import {
  normalizePlatformSttServiceId,
  PLATFORM_STT_SERVICE_LIST,
  type PlatformSttServiceId,
} from '../utils/sttProviders';

type ExtendedPlatformHealthFlags = PlatformHealthFlags & { emailAlertsConfigured?: boolean };

interface SuperAdminAllCostsPageProps {
  lang: LanguageCode;
  admins: MerchantAdmin[];
  isSandbox: boolean;
  activeUid?: string;
  activeEmail?: string;
  sandboxTenants?: Record<string, WorkspaceSnapshot>;
  cloudSnapshots: WorkspaceSnapshot[];
  gatewayUsage: TenantGatewayUsage[];
  platformInvoices: PlatformInvoice[];
  loadingSnapshots: boolean;
  onRefreshSnapshots: () => Promise<void>;
  onOpenPerAdminCalculator: () => void;
}

type CategoryFilter = 'all' | 'active' | CostServiceCategory;

function formatUsd(amount: number): string {
  if (!Number.isFinite(amount) || amount <= 0) return '$0.00';
  if (amount < 0.01) return `$${amount.toFixed(4)}`;
  return `$${amount.toFixed(2)}`;
}

function formatCompact(value: number): string {
  if (!Number.isFinite(value)) return '0';
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(2)}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(value % 1_000 === 0 ? 0 : 1)}K`;
  return value.toLocaleString();
}

export function SuperAdminAllCostsPage({
  lang,
  admins,
  isSandbox,
  activeUid = 'super_admin',
  activeEmail,
  sandboxTenants,
  cloudSnapshots,
  gatewayUsage,
  platformInvoices,
  loadingSnapshots,
  onRefreshSnapshots,
  onOpenPerAdminCalculator,
}: SuperAdminAllCostsPageProps) {
  const defaultAlertEmail = (activeEmail || BOOTSTRAPPED_SUPER_ADMIN_EMAIL).trim();
  const [state, setState] = useState<AllCostsTrackerState>(() =>
    getDefaultAllCostsTrackerState(new Date(), defaultAlertEmail)
  );
  const [health, setHealth] = useState<ExtendedPlatformHealthFlags | undefined>(undefined);
  const [healthLoading, setHealthLoading] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [hydrated, setHydrated] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [saveError, setSaveError] = useState('');
  const [sendingAlert, setSendingAlert] = useState(false);
  const [alertFeedback, setAlertFeedback] = useState<{ kind: 'ok' | 'warn' | 'err'; text: string } | null>(null);
  const [notifPerm, setNotifPerm] = useState<NotificationPermission | 'unsupported'>(() =>
    getBrowserNotificationPermission()
  );
  const skipNextSaveRef = useRef(true);
  const autoAlertInFlightRef = useRef(false);

  // Add custom item form state
  const [showAddForm, setShowAddForm] = useState(false);
  const [chartMode, setChartMode] = useState<'cumulative' | 'daily'>('cumulative');
  const [editingLimitRowId, setEditingLimitRowId] = useState<string | null>(null);
  const [editingLimitDraft, setEditingLimitDraft] = useState('');
  const [customTitle, setCustomTitle] = useState('');
  const [customSubtitle, setCustomSubtitle] = useState('');
  const [customUnit, setCustomUnit] = useState('month');
  const [customCurrency, setCustomCurrency] = useState<CostCurrency>('BDT');
  const [customUsed, setCustomUsed] = useState('1');
  const [customLimit, setCustomLimit] = useState('0');
  const [customRate, setCustomRate] = useState('0');

  const fetchHealth = async () => {
    setHealthLoading(true);
    try {
      const res = await apiFetch('/api/health');
      if (res.ok) {
        const json = (await res.json()) as PlatformHealthFlags;
        setHealth(json);
      }
    } catch {
      // Keep UI functional even if health endpoint is momentarily unreachable
    } finally {
      setHealthLoading(false);
    }
  };

  useEffect(() => {
    void fetchHealth();
  }, []);

  // Load persisted dynamic tracker config from Firestore platform_settings
  useEffect(() => {
    let active = true;
    skipNextSaveRef.current = true;
    loadPlatformSetting<Partial<AllCostsTrackerState>>({
      settingId: 'all_costs_tracker',
      isSandbox,
      fallback: {},
    })
      .then(({ data, updatedAt }) => {
        if (!active) return;
        const defaults = getDefaultAllCostsTrackerState(new Date(), defaultAlertEmail);
        setState({
          ...defaults,
          ...data,
          // Keep current calendar day/month fresh if not explicitly saved with valid numbers
          elapsedDays:
            typeof data.elapsedDays === 'number' && data.elapsedDays >= 1
              ? data.elapsedDays
              : defaults.elapsedDays,
          daysInMonth:
            typeof data.daysInMonth === 'number' && data.daysInMonth >= 28
              ? data.daysInMonth
              : defaults.daysInMonth,
          ttsModelTier: normalizePlatformTtsServiceId(data.ttsModelTier),
          sttModelTier: normalizePlatformSttServiceId(data.sttModelTier),
          globalMonthlyBudgetCapBdt:
            typeof data.globalMonthlyBudgetCapBdt === 'number' ? data.globalMonthlyBudgetCapBdt : 0,
          geminiMonthlyTokenCap:
            typeof data.geminiMonthlyTokenCap === 'number' ? data.geminiMonthlyTokenCap : 0,
          alertThresholdPct:
            typeof data.alertThresholdPct === 'number' && data.alertThresholdPct >= 10
              ? data.alertThresholdPct
              : 80,
          alertEmail:
            typeof data.alertEmail === 'string' && data.alertEmail.trim()
              ? data.alertEmail.trim()
              : defaultAlertEmail,
          emailAlertsEnabled:
            typeof data.emailAlertsEnabled === 'boolean' ? data.emailAlertsEnabled : true,
          pushAlertsEnabled:
            typeof data.pushAlertsEnabled === 'boolean' ? data.pushAlertsEnabled : true,
          autoStopOnAlert:
            typeof data.autoStopOnAlert === 'boolean' ? data.autoStopOnAlert : true,
          manuallyContinuedIds: Array.isArray(data.manuallyContinuedIds)
            ? data.manuallyContinuedIds.filter((id): id is string => typeof id === 'string')
            : [],
          alertHistory: Array.isArray(data.alertHistory) ? data.alertHistory.slice(0, 20) : [],
          overrides: data.overrides && typeof data.overrides === 'object' ? data.overrides : {},
          customItems: Array.isArray(data.customItems) ? data.customItems : [],
        });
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

  // Debounced auto-save to Firestore platform_settings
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
        settingId: 'all_costs_tracker',
        updatedBy: activeUid,
        isSandbox,
        payload: state,
      })
        .then(({ updatedAt }) => setSavedAt(updatedAt))
        .catch((err) => setSaveError(err instanceof Error ? err.message : String(err)))
        .finally(() => setSaving(false));
    }, 450);
    return () => window.clearTimeout(timer);
  }, [state, hydrated, activeUid, isSandbox]);

  // Aggregate real usage seeds from live snapshots, gateway meters, admins, and paid invoices
  const liveSeeds: LivePlatformUsageSeeds = useMemo(() => {
    const snaps: WorkspaceSnapshot[] = isSandbox
      ? Object.entries(sandboxTenants || {})
          .filter(([key]) => key !== 'sandbox_super')
          .map(([, val]) => val)
      : cloudSnapshots;

    const activeAdmins = admins.filter((a) => a.status === 'active');
    const meterGemini = gatewayUsage.reduce((s, g) => s + (g.geminiReplies || 0), 0);
    const snapGemini = snaps.reduce((s, snap) => s + (snap.workspace?.totalRepliesUsed || 0), 0);
    const totalOrdersCount = snaps.reduce((s, snap) => s + (snap.orders?.length || 0), 0);
    const totalProductsCount = snaps.reduce((s, snap) => s + (snap.products?.length || 0), 0);
    const totalCustomersCount = snaps.reduce((s, snap) => s + (snap.customers?.length || 0), 0);

    const adminPlanMrr = activeAdmins.reduce(
      (s, a) => s + (PLAN_MONTHLY_QUOTA[a.subscriptionPlan]?.monthlyBdt || 0),
      0
    );
    const meterMrr = gatewayUsage.reduce((s, g) => s + (g.subscriptionMrrBdt || 0), 0);
    const paidInvoiceVolumeBdt = platformInvoices
      .filter((inv) => inv.status === 'paid')
      .reduce((s, inv) => s + (inv.totalBdt || 0), 0);

    return {
      geminiReplies: Math.max(meterGemini, snapGemini),
      smsSent: gatewayUsage.reduce((s, g) => s + (g.bdbulkSmsSent || 0), 0),
      voiceCalls: gatewayUsage.reduce((s, g) => s + (g.muthofunCalls || 0), 0),
      courierChecks: gatewayUsage.reduce((s, g) => s + (g.bdcourierChecks || 0), 0),
      totalOrdersCount,
      totalProductsCount,
      totalCustomersCount,
      activeAdminsCount: activeAdmins.length,
      totalMrrBdt: Math.max(adminPlanMrr, meterMrr),
      paidInvoiceVolumeBdt,
    };
  }, [admins, cloudSnapshots, gatewayUsage, isSandbox, platformInvoices, sandboxTenants]);

  const summary = useMemo(
    () =>
      computeAllPlatformCosts({
        state,
        live: liveSeeds,
        health,
      }),
    [state, liveSeeds, health]
  );

  const alertEval = useMemo(
    () =>
      evaluateBudgetAlerts(summary, {
        globalMonthlyBudgetCapBdt: state.globalMonthlyBudgetCapBdt,
        geminiMonthlyTokenCap: state.geminiMonthlyTokenCap,
        alertThresholdPct: state.alertThresholdPct,
      }),
    [summary, state.globalMonthlyBudgetCapBdt, state.geminiMonthlyTokenCap, state.alertThresholdPct]
  );

  const trend30Days = useMemo(
    () =>
      buildLast30DaysCostAndTokenSeries({
        estimatedGeminiTokensUsed: summary.estimatedGeminiTokensUsed,
        totalCostSoFarBdt: summary.totalCostSoFarBdt,
        elapsedDays: summary.elapsedDays,
      }),
    [summary.estimatedGeminiTokensUsed, summary.totalCostSoFarBdt, summary.elapsedDays]
  );

  // Sync Auto-Stop enforcement & Active Platform TTS / STT Services to backend API routing
  const autoStoppedKey = summary.autoStoppedServiceIds.join(',');
  useEffect(() => {
    if (!hydrated) return;
    void apiFetch('/api/platform/service-controls', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        autoStopOnAlert: state.autoStopOnAlert,
        stoppedServiceIds: summary.autoStoppedServiceIds,
        activeTtsService: normalizePlatformTtsServiceId(state.ttsModelTier),
        activeSttService: normalizePlatformSttServiceId(state.sttModelTier),
      }),
    }).catch(() => {
      // Keep UI responsive even if backend sync is temporarily unreachable
    });
  }, [hydrated, state.autoStopOnAlert, autoStoppedKey, state.ttsModelTier, state.sttModelTier]);

  const handleSelectTtsService = (nextTier: PlatformTtsServiceId) => {
    const normalized = normalizePlatformTtsServiceId(nextTier);
    setState((prev) => {
      const nextOverrides = { ...(prev.overrides || {}) };
      if (nextOverrides.gemini_tts) {
        const cleaned = { ...nextOverrides.gemini_tts };
        delete cleaned.rate;
        delete cleaned.monthlyLimit;
        if (Object.keys(cleaned).length === 0) {
          delete nextOverrides.gemini_tts;
        } else {
          nextOverrides.gemini_tts = cleaned;
        }
      }
      return {
        ...prev,
        ttsModelTier: normalized,
        overrides: nextOverrides,
      };
    });
  };

  const handleSelectSttService = (nextTier: PlatformSttServiceId) => {
    const normalized = normalizePlatformSttServiceId(nextTier);
    setState((prev) => {
      const nextOverrides = { ...(prev.overrides || {}) };
      if (nextOverrides.gemini_transcribe) {
        const cleaned = { ...nextOverrides.gemini_transcribe };
        delete cleaned.rate;
        delete cleaned.monthlyLimit;
        if (Object.keys(cleaned).length === 0) {
          delete nextOverrides.gemini_transcribe;
        } else {
          nextOverrides.gemini_transcribe = cleaned;
        }
      }
      return {
        ...prev,
        sttModelTier: normalized,
        overrides: nextOverrides,
      };
    });
  };

  const toggleAutoStopOnAlert = () => {
    setState((prev) => ({
      ...prev,
      autoStopOnAlert: !prev.autoStopOnAlert,
    }));
  };

  const setServiceContinued = (serviceId: string, continueRunning: boolean) => {
    setState((prev) => {
      const existing = Array.isArray(prev.manuallyContinuedIds) ? prev.manuallyContinuedIds : [];
      const next = continueRunning
        ? Array.from(new Set([...existing, serviceId]))
        : existing.filter((id) => id !== serviceId);
      return {
        ...prev,
        manuallyContinuedIds: next,
      };
    });
  };

  const dispatchBudgetAlert = async (options: { testMode: boolean; isAuto?: boolean }) => {
    const email = (state.alertEmail || defaultAlertEmail).trim();
    if (!options.isAuto) {
      setSendingAlert(true);
      setAlertFeedback(null);
    }

    const pushEnabled = state.pushAlertsEnabled;
    const emailEnabled = state.emailAlertsEnabled;
    const title = options.testMode
      ? t(lang, 'RUcommerce বাজেট টেস্ট অ্যালার্ট', 'RUcommerce Budget Test Alert')
      : t(
          lang,
          `RUcommerce বাজেট অ্যালার্ট (${alertEval.triggeredServices.length}টি সার্ভিস ≥${alertEval.thresholdPct}%)`,
          `RUcommerce Budget Alert (${alertEval.triggeredServices.length} service(s) ≥${alertEval.thresholdPct}%)`
        );
    const bodyText =
      alertEval.triggeredServices.length > 0
        ? alertEval.triggeredServices
            .slice(0, 3)
            .map((s) => `${lang === 'bn' ? s.titleBn : s.titleEn} (${s.utilizationPct}%)`)
            .join(', ')
        : t(
            lang,
            `বর্তমান খরচ: ${formatTaka(summary.totalCostSoFarBdt)} · মাস-শেষ আনুমানিক: ${formatTaka(summary.totalProjectedMonthEndBdt)}`,
            `Spent so far: ${formatTaka(summary.totalCostSoFarBdt)} · Est. month-end: ${formatTaka(summary.totalProjectedMonthEndBdt)}`
          );

    if (pushEnabled) {
      playAlertChime('fraud');
      triggerBrowserPush(title, bodyText);
    }

    let deliveryStatus: BudgetAlertHistoryItem['deliveryStatus'] = 'push_only';
    let feedback: { kind: 'ok' | 'warn' | 'err'; text: string } | null = null;

    if (emailEnabled && email) {
      try {
        const res = await apiFetch('/api/platform/budget-alerts/send', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            recipientEmail: email,
            thresholdPct: alertEval.thresholdPct,
            globalBudgetCapBdt: alertEval.globalMonthlyBudgetCapBdt,
            totalCostSoFarBdt: summary.totalCostSoFarBdt,
            totalProjectedMonthEndBdt: summary.totalProjectedMonthEndBdt,
            tokenUsed: alertEval.estimatedMonthlyTokensUsed,
            tokenCap: alertEval.geminiMonthlyTokenCap,
            autoStopOnAlert: state.autoStopOnAlert,
            testMode: options.testMode,
            alerts: alertEval.triggeredServices,
          }),
        });
        const json = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          delivered?: boolean;
          mode?: string;
          message?: string;
          error?: string;
        };
        if (!res.ok) {
          deliveryStatus = 'failed';
          feedback = {
            kind: 'err',
            text: json.error || t(lang, 'ইমেইল অ্যালার্ট পাঠাতে ব্যর্থ হয়েছে।', 'Failed to send alert email.'),
          };
        } else if (json.delivered) {
          deliveryStatus = 'sent';
          feedback = {
            kind: 'ok',
            text: t(
              lang,
              `বিস্তারিত অ্যালার্ট ইমেইল ${email}-এ পাঠানো হয়েছে।`,
              `Detailed alert email sent to ${email}.`
            ),
          };
        } else {
          deliveryStatus = 'logged';
          feedback = {
            kind: 'warn',
            text:
              json.message ||
              t(
                lang,
                'RESEND_API_KEY সেট না থাকায় অ্যালার্টটি লগে সংরক্ষিত হয়েছে ও ব্রাউজার পুশ দেখানো হয়েছে।',
                'Alert logged & push triggered. Configure RESEND_API_KEY for live inbox email delivery.'
              ),
          };
        }
      } catch (err) {
        deliveryStatus = 'failed';
        feedback = {
          kind: 'err',
          text: err instanceof Error ? err.message : 'Network error sending alert email.',
        };
      }
    } else if (pushEnabled) {
      feedback = {
        kind: 'ok',
        text: t(lang, 'ব্রাউজার পুশ অ্যালার্ট পাঠানো হয়েছে।', 'Browser push alert triggered.'),
      };
    } else {
      feedback = {
        kind: 'warn',
        text: t(lang, 'ইমেইল বা পুশ অ্যালার্টের যেকোনো একটি চালু করুন।', 'Enable email or push alerts first.'),
      };
    }

    const entry: BudgetAlertHistoryItem = {
      id: `alert_${Date.now()}`,
      sentAt: new Date().toISOString(),
      recipientEmail: email || '—',
      channel: emailEnabled && pushEnabled ? 'email+push' : emailEnabled ? 'email' : 'push',
      deliveryStatus,
      thresholdPct: alertEval.thresholdPct,
      summary: bodyText.slice(0, 220),
      triggeredCount: alertEval.triggeredServices.length,
    };

    setState((prev) => ({
      ...prev,
      lastAlertSignature: options.testMode ? prev.lastAlertSignature : alertEval.signature,
      lastAlertSentAt: entry.sentAt,
      alertHistory: [entry, ...(prev.alertHistory || [])].slice(0, 20),
    }));

    if (!options.isAuto) {
      setSendingAlert(false);
      setAlertFeedback(feedback);
    }
  };

  // Automatically trigger push / email alert when usage crosses threshold (deduplicated by signature)
  useEffect(() => {
    if (!hydrated || !alertEval.hasAnyAlert || !alertEval.signature) return;
    if (!state.emailAlertsEnabled && !state.pushAlertsEnabled) return;
    if (state.lastAlertSignature === alertEval.signature) return;
    if (autoAlertInFlightRef.current) return;

    autoAlertInFlightRef.current = true;
    void dispatchBudgetAlert({ testMode: false, isAuto: true }).finally(() => {
      autoAlertInFlightRef.current = false;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated, alertEval.hasAnyAlert, alertEval.signature, state.emailAlertsEnabled, state.pushAlertsEnabled]);

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return summary.rows.filter((row) => {
      if (categoryFilter === 'active' && !row.active) return false;
      if (
        categoryFilter !== 'all' &&
        categoryFilter !== 'active' &&
        row.category !== categoryFilter
      ) {
        return false;
      }
      if (!q) return true;
      return (
        row.titleBn.toLowerCase().includes(q) ||
        row.titleEn.toLowerCase().includes(q) ||
        row.subtitleBn.toLowerCase().includes(q) ||
        row.subtitleEn.toLowerCase().includes(q)
      );
    });
  }, [categoryFilter, searchQuery, summary.rows]);

  const updateOverride = (
    serviceId: string,
    patch: Partial<{
      active: boolean;
      used: number | undefined;
      monthlyLimit: number;
      rate: number;
      monthlyBudgetCapBdt: number;
    }>
  ) => {
    setState((prev) => {
      const current = { ...(prev.overrides[serviceId] || {}) };
      if ('active' in patch && typeof patch.active === 'boolean') current.active = patch.active;
      if ('used' in patch) {
        if (typeof patch.used === 'number' && Number.isFinite(patch.used)) {
          current.used = Math.max(0, patch.used);
        } else {
          delete current.used;
        }
      }
      if ('monthlyLimit' in patch && typeof patch.monthlyLimit === 'number') {
        current.monthlyLimit = Math.max(0, patch.monthlyLimit);
      }
      if ('rate' in patch && typeof patch.rate === 'number') {
        current.rate = Math.max(0, patch.rate);
      }
      if ('monthlyBudgetCapBdt' in patch && typeof patch.monthlyBudgetCapBdt === 'number') {
        current.monthlyBudgetCapBdt = Math.max(0, patch.monthlyBudgetCapBdt);
      }
      return {
        ...prev,
        overrides: {
          ...prev.overrides,
          [serviceId]: current,
        },
      };
    });
  };

  const resetRowOverride = (serviceId: string) => {
    setState((prev) => {
      const next = { ...prev.overrides };
      delete next[serviceId];
      return { ...prev, overrides: next };
    });
  };

  const updateCustomItemField = (
    id: string,
    patch: Partial<{
      active: boolean;
      used: number;
      monthlyLimit: number;
      rate: number;
      monthlyBudgetCapBdt: number;
    }>
  ) => {
    setState((prev) => ({
      ...prev,
      customItems: prev.customItems.map((item) =>
        item.id === id ? { ...item, ...patch } : item
      ),
    }));
  };

  const removeCustomItem = (id: string) => {
    setState((prev) => ({
      ...prev,
      customItems: prev.customItems.filter((item) => item.id !== id),
    }));
  };

  const handleAddCustomItem = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = customTitle.trim();
    if (!trimmed) return;
    const newItem = {
      id: `custom_${Date.now()}`,
      title: trimmed,
      subtitle: customSubtitle.trim() || undefined,
      unitLabel: customUnit.trim() || 'unit',
      currency: customCurrency,
      used: Math.max(0, Number(customUsed) || 0),
      monthlyLimit: Math.max(0, Number(customLimit) || 0),
      rate: Math.max(0, Number(customRate) || 0),
      rateBasis: 1,
      active: true,
    };
    setState((prev) => ({
      ...prev,
      customItems: [...prev.customItems, newItem],
    }));
    setCustomTitle('');
    setCustomSubtitle('');
    setCustomUsed('1');
    setCustomLimit('0');
    setCustomRate('0');
    setShowAddForm(false);
  };

  const handleSyncAll = async () => {
    await Promise.all([
      fetchHealth(),
      !isSandbox ? onRefreshSnapshots() : Promise.resolve(),
    ]);
  };

  const handleResetAll = () => {
    setState(getDefaultAllCostsTrackerState(new Date(), defaultAlertEmail));
  };

  const renderModeBadge = (row: ComputedServiceCostRow) => {
    if (!row.active) {
      return (
        <span className="px-2 py-0.5 rounded-full bg-[#f1f3f4] text-[#5f6368] text-[10px] font-semibold uppercase">
          {t(lang, 'বন্ধ', 'OFF')}
        </span>
      );
    }
    if (row.mode === 'free') {
      return (
        <span className="px-2 py-0.5 rounded-full bg-[#e6f4ea] text-[#137333] text-[10px] font-semibold uppercase">
          {t(lang, 'ফ্রি', 'FREE')}
        </span>
      );
    }
    if (row.mode === 'live') {
      return (
        <span className="px-2 py-0.5 rounded-full bg-[#e8f0fe] text-[#0b57d0] text-[10px] font-semibold uppercase">
          {t(lang, 'লাইভ', 'LIVE')}
        </span>
      );
    }
    if (row.mode === 'custom') {
      return (
        <span className="px-2 py-0.5 rounded-full bg-[#f3e8fd] text-[#7627bb] text-[10px] font-semibold uppercase">
          {t(lang, 'কাস্টম', 'CUSTOM')}
        </span>
      );
    }
    return (
      <span className="px-2 py-0.5 rounded-full bg-[#fef7e0] text-[#b06000] text-[10px] font-semibold uppercase">
        {t(lang, 'স্যান্ডবক্স', 'SANDBOX')}
      </span>
    );
  };

  const progressBarColor = (
    row: ComputedServiceCostRow,
    metrics?: ServiceCardProgressMetrics
  ) => {
    if (metrics) {
      if (metrics.tone === 'red') return 'bg-[#d93025]';
      if (metrics.tone === 'amber') return 'bg-[#e37400]';
      if (metrics.tone === 'blue') return 'bg-[#0b57d0]';
      return 'bg-[#137333]';
    }
    if (row.isAutoStopped || row.status === 'over') return 'bg-[#d93025]';
    if (row.status === 'warning') return 'bg-[#e37400]';
    if (row.status === 'free' || row.status === 'ok') return 'bg-[#137333]';
    return 'bg-[#dadce0]';
  };

  const categoryLabel = (cat: CostServiceCategory) => {
    if (cat === 'google_ai') return t(lang, 'Google Cloud ও AI', 'Google Cloud & AI');
    if (cat === 'firebase_free') return t(lang, 'Firebase ও ফ্রি API', 'Firebase & Free APIs');
    if (cat === 'gateways') return t(lang, 'লোকাল ও Meta গেটওয়ে', 'BD & Meta Gateways');
    return t(lang, 'কাস্টম আইটেম', 'Custom Items');
  };

  const syncing = healthLoading || loadingSnapshots;

  return (
    <div className="space-y-6">
      {/* ================================================================= */}
      {/* 1. PAGE TITLE & TOP LIVE CONTROLS                                 */}
      {/* ================================================================= */}
      <section className="bg-white border border-[#e0e3e7] rounded-3xl p-5 lg:p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#e8f0fe] text-[#0b57d0] text-[11px] font-semibold">
                <TrendingUp className="w-3.5 h-3.5" />
                {t(lang, 'সুপার অ্যাডমিন · সকল খরচ কেন্দ্র', 'Super Admin · Master Cost Center')}
              </span>
              {saving ? (
                <span className="text-[11px] text-[#5f6368]">{t(lang, 'সেভ হচ্ছে...', 'Saving...')}</span>
              ) : savedAt ? (
                <span className="inline-flex items-center gap-1 text-[11px] text-[#137333]">
                  <CheckCircle2 className="w-3 h-3" />
                  {t(lang, 'DB-তে সংরক্ষিত', 'Saved to DB')}
                </span>
              ) : null}
            </div>
            <h2 className="text-xl lg:text-2xl font-bold text-[#1f1f1f]">
              {t(
                lang,
                'সকল প্ল্যাটফর্ম খরচ, লাইভ ইউসেজ ও মাস-শেষ পূর্বাভাস',
                'All Platform Costs, Live Usage & Month-End Forecast'
              )}
            </h2>
            <p className="text-xs sm:text-sm text-[#5f6368] max-w-3xl">
              {t(
                lang,
                'বর্তমানে কোন কোন সার্ভিস চলছে, কতটুকু ব্যবহৃত হয়েছে ও কত বাকি আছে, এবং একই গতিতে চললে মাস শেষে মোট কত খরচ হবে—সবকিছু লাইভ ও এডিটযোগ্য।',
                'Track every active service right now, how much quota is used and left, and what your total end-of-month bill will be if the current pace continues—all live and editable.'
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={syncing}
              onClick={() => void handleSyncAll()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[#0b57d0] hover:bg-[#0842a0] text-white text-xs font-medium disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
              {syncing ? t(lang, 'সিঙ্ক হচ্ছে...', 'Syncing...') : t(lang, 'লাইভ ডাটা সিঙ্ক', 'Sync Live Data')}
            </button>
            <button
              type="button"
              onClick={onOpenPerAdminCalculator}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[#eef2f8] hover:bg-[#d3e3fd] text-[#0b57d0] text-xs font-medium"
            >
              <Calculator className="w-3.5 h-3.5" />
              {t(lang, 'অ্যাডমিনভিত্তিক ক্যালকুলেটর', 'Per-Admin Simulator')}
            </button>
            <button
              type="button"
              onClick={handleResetAll}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-full border border-[#c4c7c5] text-[#444746] hover:bg-[#f3f6fc] text-xs font-medium"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              {t(lang, 'রিসেট', 'Reset')}
            </button>
          </div>
        </div>

        {saveError && (
          <div className="px-4 py-2.5 rounded-2xl bg-[#fce8e6] text-[#b3261e] text-xs flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{saveError}</span>
          </div>
        )}

        {/* Active Threshold Breach Banner (Red Border + Red/5 Background) */}
        {alertEval.hasAnyAlert && (
          <div className="p-4 rounded-2xl border-2 border-[#d93025] bg-[#d93025]/5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-sm font-bold text-[#b3261e] flex items-center gap-2">
                  <ShieldAlert className="w-4 h-4 shrink-0" />
                  {t(
                    lang,
                    `বাজেট / API টোকেন অ্যালার্ট! (${alertEval.thresholdPct}% সীমা অতিক্রম করেছে)`,
                    `Budget / API Token Alert! (Exceeded ${alertEval.thresholdPct}% Threshold)`
                  )}
                </p>
                {summary.stoppedServicesCount > 0 ? (
                  <span className="px-2.5 py-0.5 rounded-full bg-[#d93025] text-white text-[11px] font-bold">
                    {t(
                      lang,
                      `${summary.stoppedServicesCount}টি সার্ভিস অ্যালার্টে বন্ধ হয়েছে`,
                      `${summary.stoppedServicesCount} Service(s) Stopped`
                    )}
                  </span>
                ) : (
                  <span className="px-2.5 py-0.5 rounded-full bg-[#e6f4ea] border border-[#137333]/30 text-[#137333] text-[11px] font-bold">
                    {t(
                      lang,
                      'অটো-স্টপ বন্ধ · সার্ভিস চালু রয়েছে',
                      'Auto-Stop Disabled · Service Continuing'
                    )}
                  </span>
                )}
              </div>
              <p className="text-xs text-[#7c1d18]">
                {alertEval.triggeredServices
                  .slice(0, 4)
                  .map((s) => `${lang === 'bn' ? s.titleBn : s.titleEn} (${s.utilizationPct}%)`)
                  .join(' · ')}
                {alertEval.isGlobalTokenAlert &&
                  ` · Gemini Tokens (${alertEval.tokenUtilizationPct}%)`}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                data-testid="banner-auto-stop-toggle"
                onClick={toggleAutoStopOnAlert}
                className={`inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-semibold whitespace-nowrap border transition-colors ${
                  state.autoStopOnAlert
                    ? 'bg-white border-[#d93025] text-[#b3261e] hover:bg-[#fce8e6]'
                    : 'bg-[#137333] border-[#137333] text-white hover:bg-[#0f5c28]'
                }`}
              >
                {state.autoStopOnAlert ? (
                  <>
                    <PlayCircle className="w-3.5 h-3.5" />
                    {t(
                      lang,
                      'অটো-স্টপ: চালু (বন্ধ করে চালান)',
                      'Auto-Stop: Enabled (Disable to Continue)'
                    )}
                  </>
                ) : (
                  <>
                    <PauseCircle className="w-3.5 h-3.5" />
                    {t(
                      lang,
                      'অটো-স্টপ: বন্ধ (চালু করতে ক্লিক)',
                      'Auto-Stop: Disabled (Enable Auto-Stop)'
                    )}
                  </>
                )}
              </button>
              <button
                type="button"
                disabled={sendingAlert}
                onClick={() => void dispatchBudgetAlert({ testMode: false })}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-full bg-[#d93025] hover:bg-[#b3261e] text-white text-xs font-semibold whitespace-nowrap disabled:opacity-50"
              >
                <Send className="w-3.5 h-3.5" />
                {sendingAlert
                  ? t(lang, 'পাঠানো হচ্ছে...', 'Sending...')
                  : t(lang, 'এখনই অ্যালার্ট ইমেইল পাঠান', 'Send Alert Email Now')}
              </button>
            </div>
          </div>
        )}

        {/* Executive Forecast KPI Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="p-4 rounded-2xl bg-[#f3f6fc] border border-[#e0e3e7] space-y-1">
            <p className="text-[11px] font-medium text-[#5f6368] flex items-center gap-1.5">
              <Zap className="w-3.5 h-3.5 text-[#0b57d0]" />
              {t(lang, 'এখন চালু থাকা সার্ভিস', 'Services Active Now')}
            </p>
            <p className="text-2xl font-bold font-mono tabular-nums text-[#1f1f1f]">
              {summary.activeServicesCount - summary.stoppedServicesCount}
              <span className="text-sm font-normal text-[#5f6368]"> / {summary.totalServicesCount}</span>
            </p>
            <p className="text-[11px] text-[#5f6368]">
              {summary.liveServicesCount} {t(lang, 'লাইভ', 'Live')} · {summary.freeServicesCount}{' '}
              {t(lang, 'ফ্রি', 'Free')} ·{' '}
              {summary.stoppedServicesCount > 0 ? (
                <span className="text-[#b3261e] font-semibold">
                  {summary.stoppedServicesCount} {t(lang, 'অ্যালার্টে বন্ধ', 'Stopped')}
                </span>
              ) : (
                <>
                  {summary.sandboxServicesCount} {t(lang, 'স্যান্ডবক্স', 'Sandbox')}
                </>
              )}
            </p>
          </div>

          <div className="p-4 rounded-2xl bg-[#f3f6fc] border border-[#e0e3e7] space-y-1">
            <p className="text-[11px] font-medium text-[#5f6368] flex items-center gap-1.5">
              <Activity className="w-3.5 h-3.5 text-[#444746]" />
              {t(
                lang,
                `এ পর্যন্ত খরচ (${summary.elapsedDays} দিনে)`,
                `Spent So Far (Day ${summary.elapsedDays})`
              )}
            </p>
            <p className="text-2xl font-bold font-mono tabular-nums text-[#1f1f1f]">
              {formatTaka(summary.totalCostSoFarBdt)}
            </p>
            <p className="text-[11px] font-mono text-[#5f6368]">
              ≈ {formatUsd(summary.totalCostSoFarUsd)} · {formatTaka(summary.dailyBurnRateBdt)}/
              {t(lang, 'দিন', 'day')}
            </p>
          </div>

          <div className="p-4 rounded-2xl bg-[#e8f0fe] border border-[#a8c7fa] space-y-1">
            <p className="text-[11px] font-semibold text-[#0b57d0] flex items-center gap-1.5">
              <CalendarDays className="w-3.5 h-3.5" />
              {t(
                lang,
                'একই গতিতে চললে মাস শেষে খরচ',
                'Projected End-of-Month Cost'
              )}
            </p>
            <p className="text-2xl font-bold font-mono tabular-nums text-[#0b57d0]">
              {formatTaka(summary.totalProjectedMonthEndBdt)}
            </p>
            <p className="text-[11px] font-mono text-[#0842a0]">
              ≈ {formatUsd(summary.totalProjectedMonthEndUsd)} · {summary.remainingDays}{' '}
              {t(lang, 'দিন বাকি', 'days left')}
            </p>
          </div>

          <div
            className={`p-4 rounded-2xl border space-y-1 ${
              summary.projectedNetMarginBdt >= 0
                ? 'bg-[#e6f4ea] border-[#a8dab5]'
                : 'bg-[#fce8e6] border-[#f2b8b5]'
            }`}
          >
            <p
              className={`text-[11px] font-medium flex items-center gap-1.5 ${
                summary.projectedNetMarginBdt >= 0 ? 'text-[#137333]' : 'text-[#b3261e]'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              {t(lang, 'মাস শেষে সম্ভাব্য নিট মার্জিন', 'Projected Net Margin')}
            </p>
            <p
              className={`text-2xl font-bold font-mono tabular-nums ${
                summary.projectedNetMarginBdt >= 0 ? 'text-[#137333]' : 'text-[#b3261e]'
              }`}
            >
              {formatTaka(summary.projectedNetMarginBdt)}
            </p>
            <p
              className={`text-[11px] font-mono ${
                summary.projectedNetMarginBdt >= 0 ? 'text-[#137333]' : 'text-[#b3261e]'
              }`}
            >
              MRR {formatTaka(summary.totalMonthlyMrrBdt)} · {summary.projectedMarginPct}%
            </p>
          </div>
        </div>

        {/* ================================================================= */}
        {/* 2. TOP ACTIVE SERVICES LIVE USAGE STRIP (USED, LEFT & FORECAST)   */}
        {/* ================================================================= */}
        <div className="space-y-3 pt-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-[#1f1f1f] flex items-center gap-2">
              <Cloud className="w-4 h-4 text-[#0b57d0]" />
              {t(
                lang,
                'এখন যেসব সার্ভিস চলছে — ব্যবহৃত, বাকি ও মাস-শেষ পূর্বাভাস',
                'Active Services Right Now — Used, Left & End-of-Month Projection'
              )}
            </h3>
            <div className="flex flex-wrap items-center gap-2 text-[11px]">
              {summary.stoppedServicesCount > 0 && (
                <span className="px-2.5 py-0.5 rounded-full bg-[#d93025] text-white font-semibold">
                  {summary.stoppedServicesCount} {t(lang, 'অ্যালার্টে বন্ধ', 'Auto-Stopped')}
                </span>
              )}
              {summary.overLimitCount > 0 && (
                <span className="px-2.5 py-0.5 rounded-full bg-[#fce8e6] text-[#b3261e] font-semibold">
                  {summary.overLimitCount} {t(lang, 'কোটা অতিক্রম', 'Over Quota')}
                </span>
              )}
              {summary.warningCount > 0 && (
                <span className="px-2.5 py-0.5 rounded-full bg-[#fef7e0] text-[#b06000] font-semibold">
                  {summary.warningCount} {t(lang, 'সতর্কতা', 'Near Limit')}
                </span>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            {summary.activeRows.map((row) => {
              const progress = getServiceCardProgressMetrics(
                row,
                summary,
                state.geminiMonthlyTokenCap
              );
              const isEditingLimit = editingLimitRowId === row.id;
              return (
              <div
                key={row.id}
                className={`p-3.5 rounded-2xl transition-colors space-y-2.5 ${
                  row.isBudgetAlert || row.isAutoStopped
                    ? 'border-2 border-[#d93025] bg-[#d93025]/5'
                    : 'border border-[#e0e3e7] bg-[#fcfdff] hover:border-[#a8c7fa]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className={`text-xs font-semibold truncate ${row.isBudgetAlert || row.isAutoStopped ? 'text-[#b3261e]' : 'text-[#1f1f1f]'}`}>
                      {lang === 'bn' ? row.titleBn : row.titleEn}
                    </p>
                    <p className="text-[11px] text-[#5f6368] truncate">
                      {categoryLabel(row.category)}
                      {row.monthlyBudgetCapBdt > 0 && (
                        <> · {t(lang, 'ক্যাপ', 'Cap')}: {formatTaka(row.monthlyBudgetCapBdt)}</>
                      )}
                    </p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {row.isAutoStopped ? (
                      <span className="px-2 py-0.5 rounded-full bg-[#d93025] text-white text-[10px] font-bold">
                        {t(lang, 'বন্ধ', 'STOPPED')} {row.alertPct > 0 ? `${row.alertPct}%` : ''}
                      </span>
                    ) : row.isBudgetAlert ? (
                      <span className="px-2 py-0.5 rounded-full bg-[#d93025] text-white text-[10px] font-bold font-mono">
                        {t(lang, 'চলছে', 'CONT')} {row.alertPct}%
                      </span>
                    ) : null}
                    {renderModeBadge(row)}
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2 text-[11px] font-mono tabular-nums">
                  <div className="bg-white rounded-xl p-2 border border-[#eef2f8]">
                    <span className="block text-[10px] font-sans text-[#5f6368]">
                      {t(lang, 'ব্যবহৃত', 'Used')}
                    </span>
                    <span className="font-semibold text-[#1f1f1f]">
                      {formatCompact(row.used)}
                    </span>
                  </div>
                  <div className="bg-white rounded-xl p-2 border border-[#eef2f8]">
                    <span className="block text-[10px] font-sans text-[#5f6368]">
                      {t(lang, 'ফ্রি বাকি আছে', 'Free Left')}
                    </span>
                    <span
                      className={`font-semibold ${
                        row.isUnlimitedFree
                          ? 'text-[#137333]'
                          : row.monthlyLimit > 0
                            ? row.left === 0
                              ? 'text-[#b3261e]'
                              : 'text-[#137333]'
                            : row.monthlyBudgetCapBdt > 0
                              ? 'text-[#0b57d0]'
                              : 'text-[#b06000]'
                      }`}
                    >
                      {row.isUnlimitedFree
                        ? '∞'
                        : row.monthlyLimit > 0
                          ? row.left > 0
                            ? formatCompact(row.left)
                            : t(lang, '০ ফ্রি', '0 left')
                          : row.monthlyBudgetCapBdt > 0
                            ? formatTaka(Math.max(0, row.monthlyBudgetCapBdt - row.costSoFarBdt))
                            : t(lang, '০ ফ্রি (PAYG)', '0 free (PAYG)')}
                    </span>
                  </div>
                  <div className="bg-[#f3f6fc] rounded-xl p-2 border border-[#d3e3fd]">
                    <span className="block text-[10px] font-sans text-[#0b57d0]">
                      {t(lang, 'মাস শেষে', 'Month-End')}
                    </span>
                    <span className="font-bold text-[#0b57d0]">
                      {formatTaka(row.projectedMonthEndCostBdt)}
                    </span>
                  </div>
                </div>

                {/* Progress Bar (Shown on EVERY active card — tracks Free Quota before billing, Cap, or PAYG) */}
                <div className="space-y-1">
                  <div className="w-full h-1.5 rounded-full bg-[#e8eaed] overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${progressBarColor(row, progress)}`}
                      style={{ width: `${Math.min(100, progress.percent)}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between gap-2 text-[10px] text-[#5f6368] font-mono">
                    {progress.mode === 'free_quota' && (
                      <>
                        <span>
                          {row.utilizationPct}% of {formatCompact(row.monthlyLimit)}{' '}
                          {t(lang, 'ফ্রি', 'free')}
                        </span>
                        {row.overage > 0 ? (
                          <span className="text-[#b3261e] font-semibold">
                            {t(
                              lang,
                              `ফ্রি শেষ · +${formatCompact(row.overage)} এ ${formatTaka(row.costSoFarBdt)} বিল`,
                              `Free used · +${formatCompact(row.overage)} billed (${formatTaka(row.costSoFarBdt)})`
                            )}
                          </span>
                        ) : row.daysUntilExhausted !== null &&
                          row.daysUntilExhausted <= summary.daysInMonth ? (
                          <span
                            className={
                              row.daysUntilExhausted <= summary.remainingDays
                                ? 'text-[#b3261e] font-semibold'
                                : 'text-[#137333]'
                            }
                          >
                            {t(
                              lang,
                              `~${row.daysUntilExhausted} দিনে ফ্রি শেষ · এরপর বিল`,
                              `~${row.daysUntilExhausted}d free left · then paid`
                            )}
                          </span>
                        ) : (
                          <span className="text-[#137333]">
                            {t(
                              lang,
                              `${formatCompact(row.left)} ফ্রি বাকি · এরপর বিল`,
                              `${formatCompact(row.left)} free left · then paid`
                            )}
                          </span>
                        )}
                      </>
                    )}

                    {progress.mode === 'unlimited_free' && (
                      <>
                        <span className="text-[#137333]">
                          {t(lang, '১০০% ফ্রি · কোনো লিমিট নেই', '100% free · no paid limit')}
                        </span>
                        <span>
                          {t(lang, 'পূর্বাভাস:', 'Pace:')} {formatCompact(row.projectedMonthEndUsage)}{' '}
                          {lang === 'bn' ? row.unitLabelBn : row.unitLabelEn}
                        </span>
                      </>
                    )}

                    {progress.mode === 'budget_cap' && (
                      <>
                        <span>
                          {row.budgetUtilizationPct}% of {formatTaka(row.monthlyBudgetCapBdt)}{' '}
                          {t(lang, 'ক্যাপ', 'cap')}
                        </span>
                        <span>
                          {t(lang, 'বাকি:', 'Left:')}{' '}
                          {formatTaka(Math.max(0, row.monthlyBudgetCapBdt - row.costSoFarBdt))}
                        </span>
                      </>
                    )}

                    {progress.mode === 'token_cap' && (
                      <>
                        <span>
                          {progress.percent}% of {formatCompact(state.geminiMonthlyTokenCap)}{' '}
                          {t(lang, 'টোকেন', 'tokens')}
                        </span>
                        <span>
                          {t(lang, 'এ পর্যন্ত:', 'So far:')} {formatTaka(row.costSoFarBdt)} (
                          {formatUsd(row.costSoFarUsd)})
                        </span>
                      </>
                    )}

                    {progress.mode === 'payg' && (
                      <>
                        <span className="text-[#b06000]">
                          {row.used > 0
                            ? t(
                                lang,
                                '০ ফ্রি · ১ম থেকেই বিল হচ্ছে',
                                '0 free · billed from unit 1'
                              )
                            : t(lang, '০ ফ্রি · ব্যবহার শুরু হয়নি', '0 free quota · idle')}
                        </span>
                        <span>
                          {formatTaka(row.costSoFarBdt)} ·{' '}
                          {t(lang, 'পূর্বাভাস:', 'Pace:')} {formatCompact(row.projectedMonthEndUsage)}
                        </span>
                      </>
                    )}
                  </div>
                </div>

                {/* Inline Free Limit setter / quick AI Studio Free Tier preset directly on cards */}
                {!row.isUnlimitedFree && (
                  <div className="flex flex-wrap items-center justify-between gap-1.5 text-[10px] pt-0.5">
                    {isEditingLimit ? (
                      <div className="w-full flex items-center gap-1.5">
                        <input
                          type="number"
                          min={0}
                          value={editingLimitDraft}
                          onChange={(e) => setEditingLimitDraft(e.target.value)}
                          placeholder={t(lang, 'মাসিক ফ্রি সীমা', 'Monthly free limit')}
                          className="flex-1 min-w-0 px-2 py-1 rounded-lg border border-[#0b57d0] bg-white font-mono text-[11px] text-[#1f1f1f]"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const nextLimit = Math.max(0, Math.round(Number(editingLimitDraft) || 0));
                            if (row.isCustom) {
                              updateCustomItemField(row.id, { monthlyLimit: nextLimit });
                            } else {
                              updateOverride(row.id, { monthlyLimit: nextLimit });
                            }
                            setEditingLimitRowId(null);
                          }}
                          className="px-2.5 py-1 rounded-full bg-[#0b57d0] text-white font-semibold"
                        >
                          {t(lang, 'সেভ', 'Apply')}
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingLimitRowId(null)}
                          className="px-2 py-1 rounded-full border border-[#c4c7c5] text-[#444746]"
                        >
                          {t(lang, 'বাতিল', 'Cancel')}
                        </button>
                      </div>
                    ) : (
                      <>
                        <button
                          type="button"
                          data-testid={`set-free-limit-${row.id}`}
                          onClick={() => {
                            setEditingLimitRowId(row.id);
                            setEditingLimitDraft(String(row.monthlyLimit || 0));
                          }}
                          className="text-[#0b57d0] hover:underline font-medium"
                        >
                          {row.monthlyLimit > 0
                            ? t(lang, 'ফ্রি লিমিট এডিট করুন', 'Edit free limit')
                            : t(lang, '+ ফ্রি লিমিট / কোটা সেট করুন', '+ Set free limit before billing')}
                        </button>
                        {row.id === 'gemini_text' && row.monthlyLimit === 0 && (
                          <button
                            type="button"
                            onClick={() => updateOverride('gemini_text', { monthlyLimit: 30000 })}
                            className="px-2 py-0.5 rounded-full bg-[#e6f4ea] hover:bg-[#ceead6] text-[#137333] font-semibold"
                          >
                            {t(lang, 'AI Studio ফ্রি (30K)', 'AI Studio Free (30K)')}
                          </button>
                        )}
                      </>
                    )}
                  </div>
                )}

                {(row.isAutoStopped || row.isManuallyContinued) && (
                  <div className="pt-1 flex items-center justify-between gap-2 border-t border-[#f2b8b5]/60">
                    <span className="text-[10px] font-semibold text-[#b3261e]">
                      {row.isAutoStopped
                        ? t(lang, 'অ্যালার্টের কারণে API বন্ধ আছে', 'API paused after alert')
                        : t(lang, 'ম্যানুয়ালি চালু রাখা হয়েছে', 'Manually continued')}
                    </span>
                    {row.isAutoStopped ? (
                      <button
                        type="button"
                        onClick={() => setServiceContinued(row.id, true)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#137333] hover:bg-[#0f5c28] text-white text-[10px] font-semibold"
                      >
                        <PlayCircle className="w-3 h-3" />
                        {t(lang, 'চালু রাখুন', 'Continue')}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setServiceContinued(row.id, false)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border border-[#d93025] text-[#b3261e] hover:bg-[#fce8e6] text-[10px] font-semibold"
                      >
                        <PauseCircle className="w-3 h-3" />
                        {t(lang, 'বন্ধ করুন', 'Stop')}
                      </button>
                    )}
                  </div>
                )}
              </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* ================================================================= */}
      {/* 2.0 ACTIVE PLATFORM VOICE TTS SERVICE SELECTOR (SINGLE SELECT)    */}
      {/* ================================================================= */}
      <section
        data-testid="tts-service-selector"
        className="bg-white border border-[#e0e3e7] rounded-3xl p-5 lg:p-6 space-y-4"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-semibold text-[#1f1f1f] flex items-center gap-2">
              <Volume2 className="w-4 h-4 text-[#0b57d0]" />
              {t(
                lang,
                'সক্রিয় AI ভয়েস (TTS) সার্ভিস নির্বাচন — যেটি সিলেক্ট করবেন সেটিই কাজ করবে',
                'Active AI Voice (TTS) Service Selector — All Calls Use Selected Engine'
              )}
            </h3>
            <p className="text-xs text-[#5f6368] mt-0.5">
              {t(
                lang,
                'সুপার অ্যাডমিন হিসেবে এখান থেকে যেকোনো ১টি TTS সার্ভিস বেছে নিন। সব মার্চেন্টের অর্ডার কনফার্মেশন কল, প্রিভিউ এবং মাসিক ফ্রি কোটা ও খরচের হিসাব সাথে সাথে সেই সার্ভিস অনুযায়ী কাজ করবে।',
                'Select any one TTS service below as Super Admin. All merchant call synthesis, previews, free monthly allowances, and cost forecasts immediately switch to the selected engine.'
              )}
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#e8f0fe] text-[#0b57d0] text-xs font-semibold shrink-0">
            <CheckCircle2 className="w-3.5 h-3.5" />
            {t(lang, 'সক্রিয়:', 'Active:')}{' '}
            {lang === 'bn'
              ? PLATFORM_TTS_SERVICE_LIST.find((p) => p.id === state.ttsModelTier)?.shortLabelBn
              : PLATFORM_TTS_SERVICE_LIST.find((p) => p.id === state.ttsModelTier)?.shortLabelEn}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-5 gap-3">
          {PLATFORM_TTS_SERVICE_LIST.map((spec) => {
            const isSelected = state.ttsModelTier === spec.id;
            const isEnvReady =
              spec.provider === 'azure'
                ? Boolean(health?.azureTtsConfigured)
                : spec.provider === 'gcloud'
                  ? Boolean(health?.gcloudTtsConfigured)
                  : Boolean(health?.aiConfigured);
            const approxRateBdt = Math.round(spec.usdPerMinute * state.usdToBdtRate * 100) / 100;

            return (
              <button
                key={spec.id}
                type="button"
                data-testid={`tts-option-${spec.id}`}
                aria-pressed={isSelected}
                onClick={() => handleSelectTtsService(spec.id)}
                className={`text-left p-3.5 rounded-2xl border transition-all flex flex-col justify-between gap-2.5 ${
                  isSelected
                    ? 'border-2 border-[#0b57d0] bg-[#f3f6fc] shadow-xs'
                    : 'border-[#e0e3e7] bg-[#fcfdff] hover:border-[#a8c7fa] hover:bg-[#f8fbff]'
                }`}
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-1.5">
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-semibold whitespace-nowrap ${
                        spec.freeMonthlyMinutes > 0
                          ? 'bg-[#e6f4ea] text-[#137333]'
                          : 'bg-[#fef7e0] text-[#b06000]'
                      }`}
                    >
                      {lang === 'bn' ? spec.badgeBn : spec.badgeEn}
                    </span>
                    {isSelected && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#0b57d0] text-white text-[10px] font-bold whitespace-nowrap">
                        <CheckCircle2 className="w-2.5 h-2.5" />
                        {t(lang, 'সিলেক্টেড', 'Active')}
                      </span>
                    )}
                  </div>
                  <p className="text-xs font-bold text-[#1f1f1f] leading-snug">
                    {lang === 'bn' ? spec.shortLabelBn : spec.shortLabelEn}
                  </p>
                  <p className="text-[11px] text-[#5f6368] leading-snug">
                    {lang === 'bn' ? spec.subtitleBn : spec.subtitleEn}
                  </p>
                </div>

                <div className="pt-2 border-t border-[#e0e3e7]/70 space-y-1 text-[10px] font-mono">
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[#5f6368] font-sans">{t(lang, 'ফ্রি কোটা:', 'Free tier:')}</span>
                    <span className={spec.freeMonthlyMinutes > 0 ? 'text-[#137333] font-semibold' : 'text-[#b06000]'}>
                      {spec.freeMonthlyMinutes > 0
                        ? `${formatCompact(spec.freeMonthlyMinutes)} ${t(lang, 'মি./মাস', 'min/mo')}`
                        : t(lang, '০ (PAYG)', '0 (PAYG)')}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[#5f6368] font-sans">{t(lang, 'রেট:', 'Rate:')}</span>
                    <span className="text-[#1f1f1f] font-semibold">
                      ${spec.usdPerMinute.toFixed(4)} (~৳{approxRateBdt}/{t(lang, 'মি.', 'm')})
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-1 pt-0.5">
                    <span
                      className={`px-2 py-0.5 rounded-md text-[10px] font-sans font-semibold whitespace-nowrap truncate max-w-full ${
                        isEnvReady
                          ? 'bg-[#e6f4ea] text-[#137333]'
                          : 'bg-[#f1f3f4] text-[#5f6368]'
                      }`}
                    >
                      {isEnvReady
                        ? t(lang, 'সার্ভার Key রেডি', 'Server Key Ready')
                        : spec.provider === 'azure'
                          ? t(lang, 'Azure Key প্রয়োজন', 'Azure Env Key Needed')
                          : spec.provider === 'gcloud'
                            ? t(lang, 'GCloud Key প্রয়োজন', 'GCloud Env Key Needed')
                            : t(lang, 'Gemini Key প্রয়োজন', 'Gemini Env Key Needed')}
                    </span>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* ================================================================= */}
      {/* 2.1 ACTIVE VOICE TRANSCRIPTION / VOICE-TO-ORDER (STT) SELECTOR     */}
      {/* ================================================================= */}
      <section
        data-testid="stt-service-selector"
        className="bg-white border border-[#e0e3e7] rounded-3xl p-5 lg:p-6 space-y-4"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-semibold text-[#1f1f1f] flex items-center gap-2">
              <Mic className="w-4 h-4 text-[#0b57d0]" />
              {t(
                lang,
                'সক্রিয় ভয়েস ট্রান্সক্রিপশন (Voice-to-Order STT) সার্ভিস নির্বাচন',
                'Active Voice Transcription (Voice-to-Order STT) Service Selector'
              )}
            </h3>
            <p className="text-xs text-[#5f6368] mt-0.5">
              {t(
                lang,
                'সুপার অ্যাডমিন হিসেবে ১টি STT ইঞ্জিন বেছে নিন: ৳০-এ ব্রাউজারে লাইভ মাইক ডিক্টেশন (Web Speech API -> Flash-Lite টেক্সট), কল রেকর্ডিং/ভয়েস নোটের জন্য Groq Whisper Large v3, অথবা Gemini Audio।',
                'Select one active Voice-to-Order STT engine: $0 browser live mic (Web Speech API -> Flash-Lite text), Groq Whisper Large v3 for recorded audio files, or Gemini Audio.'
              )}
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#e8f0fe] text-[#0b57d0] text-xs font-semibold shrink-0 whitespace-nowrap">
            <CheckCircle2 className="w-3.5 h-3.5" />
            {t(lang, 'সক্রিয়:', 'Active:')}{' '}
            {lang === 'bn'
              ? PLATFORM_STT_SERVICE_LIST.find(
                  (p) => p.id === normalizePlatformSttServiceId(state.sttModelTier)
                )?.shortLabelBn
              : PLATFORM_STT_SERVICE_LIST.find(
                  (p) => p.id === normalizePlatformSttServiceId(state.sttModelTier)
                )?.shortLabelEn}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {PLATFORM_STT_SERVICE_LIST.map((spec) => {
            const activeSttId = normalizePlatformSttServiceId(state.sttModelTier);
            const isSelected = activeSttId === spec.id;
            const isEnvReady =
              spec.provider === 'browser'
                ? true
                : spec.provider === 'groq'
                  ? Boolean(health?.groqSttConfigured)
                  : Boolean(health?.aiConfigured);
            const approxRateBdt = Math.round(spec.usdPerMinute * state.usdToBdtRate * 100) / 100;

            return (
              <button
                key={spec.id}
                type="button"
                data-testid={`stt-option-${spec.id}`}
                aria-pressed={isSelected}
                onClick={() => handleSelectSttService(spec.id)}
                className={`text-left p-3.5 rounded-2xl border transition-all flex flex-col justify-between gap-2.5 ${
                  isSelected
                    ? 'border-2 border-[#0b57d0] bg-[#f3f6fc] shadow-xs'
                    : 'border-[#e0e3e7] bg-[#fcfdff] hover:border-[#a8c7fa] hover:bg-[#f8fbff]'
                }`}
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-1.5">
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-semibold whitespace-nowrap ${
                        spec.isUnlimitedFree || spec.freeMonthlyMinutes > 0
                          ? 'bg-[#e6f4ea] text-[#137333]'
                          : 'bg-[#fef7e0] text-[#b06000]'
                      }`}
                    >
                      {lang === 'bn' ? spec.badgeBn : spec.badgeEn}
                    </span>
                    {isSelected && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#0b57d0] text-white text-[10px] font-bold whitespace-nowrap">
                        <CheckCircle2 className="w-2.5 h-2.5" />
                        {t(lang, 'সিলেক্টেড', 'Active')}
                      </span>
                    )}
                  </div>
                  <p className="text-xs font-bold text-[#1f1f1f] leading-snug">
                    {lang === 'bn' ? spec.shortLabelBn : spec.shortLabelEn}
                  </p>
                  <p className="text-[11px] text-[#5f6368] leading-snug">
                    {lang === 'bn' ? spec.subtitleBn : spec.subtitleEn}
                  </p>
                </div>

                <div className="pt-2 border-t border-[#e0e3e7]/70 space-y-1 text-[10px] font-mono">
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[#5f6368] font-sans">{t(lang, 'ফ্রি কোটা:', 'Free tier:')}</span>
                    <span
                      className={
                        spec.isUnlimitedFree || spec.freeMonthlyMinutes > 0
                          ? 'text-[#137333] font-semibold'
                          : 'text-[#b06000]'
                      }
                    >
                      {spec.isUnlimitedFree
                        ? t(lang, 'সীমাহীন ফ্রি (৳০)', 'Unlimited Free ($0)')
                        : spec.freeMonthlyMinutes > 0
                          ? `${formatCompact(spec.freeMonthlyMinutes)} ${t(lang, 'মি./মাস', 'min/mo')}`
                          : t(lang, '০ (PAYG)', '0 (PAYG)')}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[#5f6368] font-sans">{t(lang, 'রেট:', 'Rate:')}</span>
                    <span className="text-[#1f1f1f] font-semibold">
                      {spec.usdPerMinute === 0
                        ? t(lang, '৳০.০০ / মিনিট', '$0.00 / min')
                        : `$${spec.usdPerMinute.toFixed(4)} (~৳${approxRateBdt}/${t(lang, 'মি.', 'm')})`}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-1 pt-0.5">
                    <span
                      className={`px-2 py-0.5 rounded-md text-[10px] font-sans font-semibold whitespace-nowrap truncate max-w-full ${
                        isEnvReady
                          ? 'bg-[#e6f4ea] text-[#137333]'
                          : 'bg-[#f1f3f4] text-[#5f6368]'
                      }`}
                    >
                      {spec.provider === 'browser'
                        ? t(lang, 'ব্রাউজারেই রেডি (৳০)', 'Browser Built-in Ready ($0)')
                        : isEnvReady
                          ? t(lang, 'সার্ভার Key রেডি', 'Server Key Ready')
                          : spec.provider === 'groq'
                            ? t(lang, 'Groq Key প্রয়োজন', 'Groq Env Key Needed')
                            : t(lang, 'Gemini Key প্রয়োজন', 'Gemini Env Key Needed')}
                    </span>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* ================================================================= */}
      {/* 2A. 30-DAY API TOKEN USAGE & EXPENSE GROWTH AREA CHART (RECHARTS) */}
      {/* ================================================================= */}
      <section
        data-testid="cost-growth-chart-section"
        className="bg-white border border-[#e0e3e7] rounded-3xl p-5 lg:p-6 space-y-4"
      >
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-[#1f1f1f] flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-[#0b57d0]" />
              {t(
                lang,
                'গত ৩০ দিনের API টোকেন ও খরচ বৃদ্ধির গ্রাফ',
                'Last 30 Days API Token Usage & Expense Growth'
              )}
            </h3>
            <p className="text-xs text-[#5f6368] mt-0.5">
              {t(
                lang,
                'প্রতিদিন এবং মাসজুড়ে ক্রমবর্ধমান Gemini API টোকেন ব্যবহার ও মোট খরচের (৳) প্রবণতা — আপনার লাইভ মিটারের সাথে সরাসরি সংযুক্ত।',
                'Track cumulative growth or daily pace for Gemini API tokens and total platform spend (৳) across the last 30 days—reconciled with your live counters.'
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="inline-flex items-center rounded-full bg-[#f1f3f4] p-0.5 text-xs">
              <button
                type="button"
                data-testid="chart-mode-cumulative"
                onClick={() => setChartMode('cumulative')}
                className={`px-3 py-1 rounded-full font-medium transition-colors ${
                  chartMode === 'cumulative'
                    ? 'bg-white text-[#0b57d0] shadow-xs font-semibold'
                    : 'text-[#5f6368] hover:text-[#1f1f1f]'
                }`}
              >
                {t(lang, 'ক্রমবর্ধমান বৃদ্ধি', 'Cumulative Growth')}
              </button>
              <button
                type="button"
                data-testid="chart-mode-daily"
                onClick={() => setChartMode('daily')}
                className={`px-3 py-1 rounded-full font-medium transition-colors ${
                  chartMode === 'daily'
                    ? 'bg-white text-[#0b57d0] shadow-xs font-semibold'
                    : 'text-[#5f6368] hover:text-[#1f1f1f]'
                }`}
              >
                {t(lang, 'দৈনিক ব্যবহার', 'Daily Trend')}
              </button>
            </div>
          </div>
        </div>

        {/* Compact Metric Legend Pills */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="px-3.5 py-2.5 rounded-2xl bg-[#f3f6fc] border border-[#d3e3fd] flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-[#0b57d0] shrink-0" />
              <span className="text-xs font-medium text-[#1f1f1f]">
                {t(lang, '৩০ দিনে API টোকেন', '30d API Tokens')}
              </span>
            </div>
            <span className="text-sm font-bold font-mono tabular-nums text-[#0b57d0]">
              {formatCompact(summary.estimatedGeminiTokensUsed)}
            </span>
          </div>

          <div className="px-3.5 py-2.5 rounded-2xl bg-[#fef7f6] border border-[#f2b8b5] flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-[#d93025] shrink-0" />
              <span className="text-xs font-medium text-[#1f1f1f]">
                {t(lang, '৩০ দিনে মোট খরচ', '30d Total Expense')}
              </span>
            </div>
            <span className="text-sm font-bold font-mono tabular-nums text-[#b3261e]">
              {formatTaka(summary.totalCostSoFarBdt)}
            </span>
          </div>

          <div className="px-3.5 py-2.5 rounded-2xl bg-[#f8f9fa] border border-[#e0e3e7] flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[#5f6368]">
              {t(lang, 'দৈনিক গড় গতি', 'Avg Daily Pace')}
            </span>
            <span className="text-xs font-bold font-mono tabular-nums text-[#1f1f1f]">
              {formatCompact(Math.round(summary.estimatedGeminiTokensUsed / 30))}{' '}
              {t(lang, 'টোকেন', 'tok')} · {formatTaka(Math.round((summary.totalCostSoFarBdt / 30) * 100) / 100)}/
              {t(lang, 'দিন', 'd')}
            </span>
          </div>
        </div>

        <div className="h-72 w-full min-w-0 pt-1">
          <ResponsiveContainer width="100%" height="100%" minWidth={0}>
            <AreaChart data={trend30Days} margin={{ top: 10, right: 16, left: 0, bottom: 0 }}>
              <defs>
                <linearGradient id="tokenAreaFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#0b57d0" stopOpacity={0.28} />
                  <stop offset="95%" stopColor="#0b57d0" stopOpacity={0.02} />
                </linearGradient>
                <linearGradient id="expenseAreaFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#d93025" stopOpacity={0.25} />
                  <stop offset="95%" stopColor="#d93025" stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#eef0f2" />
              <XAxis
                dataKey="label"
                tick={{ fontSize: 11, fill: '#5f6368' }}
                interval="preserveStartEnd"
                minTickGap={26}
              />
              <YAxis
                yAxisId="tokens"
                orientation="left"
                tick={{ fontSize: 11, fill: '#0b57d0' }}
                tickFormatter={(val: number) => formatCompact(Number(val) || 0)}
                width={52}
              />
              <YAxis
                yAxisId="expense"
                orientation="right"
                tick={{ fontSize: 11, fill: '#b3261e' }}
                tickFormatter={(val: number) => `৳${Math.round(Number(val) || 0)}`}
                width={56}
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: '#ffffff',
                  borderColor: '#e0e3e7',
                  borderRadius: '14px',
                  fontSize: '12px',
                  boxShadow: '0 6px 20px rgba(15, 23, 42, 0.08)',
                }}
                formatter={(value, name) => {
                  const num = Number(value) || 0;
                  if (String(name).includes('৳') || String(name).toLowerCase().includes('expense') || String(name).includes('খরচ')) {
                    return [formatTaka(num), String(name)];
                  }
                  return [num.toLocaleString(), String(name)];
                }}
              />
              {chartMode === 'cumulative' && state.globalMonthlyBudgetCapBdt > 0 && (
                <ReferenceLine
                  yAxisId="expense"
                  y={state.globalMonthlyBudgetCapBdt}
                  stroke="#d93025"
                  strokeDasharray="4 4"
                  label={{
                    value: `${t(lang, 'বাজেট ক্যাপ', 'Cap')}: ৳${state.globalMonthlyBudgetCapBdt}`,
                    position: 'insideTopRight',
                    fill: '#b3261e',
                    fontSize: 10,
                  }}
                />
              )}
              {chartMode === 'cumulative' && state.geminiMonthlyTokenCap > 0 && (
                <ReferenceLine
                  yAxisId="tokens"
                  y={state.geminiMonthlyTokenCap}
                  stroke="#0b57d0"
                  strokeDasharray="4 4"
                  label={{
                    value: `${t(lang, 'টোকেন ক্যাপ', 'Token Cap')}: ${formatCompact(state.geminiMonthlyTokenCap)}`,
                    position: 'insideTopLeft',
                    fill: '#0b57d0',
                    fontSize: 10,
                  }}
                />
              )}
              <Area
                yAxisId="tokens"
                type="monotone"
                dataKey={chartMode === 'cumulative' ? 'cumulativeTokens' : 'dailyTokens'}
                name={
                  chartMode === 'cumulative'
                    ? t(lang, 'মোট API টোকেন', 'Cumulative API Tokens')
                    : t(lang, 'দৈনিক API টোকেন', 'Daily API Tokens')
                }
                stroke="#0b57d0"
                fill="url(#tokenAreaFill)"
                strokeWidth={2.2}
                isAnimationActive={false}
              />
              <Area
                yAxisId="expense"
                type="monotone"
                dataKey={chartMode === 'cumulative' ? 'cumulativeExpenseBdt' : 'dailyExpenseBdt'}
                name={
                  chartMode === 'cumulative'
                    ? t(lang, 'মোট খরচ (৳)', 'Cumulative Expense (৳)')
                    : t(lang, 'দৈনিক খরচ (৳)', 'Daily Expense (৳)')
                }
                stroke="#d93025"
                fill="url(#expenseAreaFill)"
                strokeWidth={2.2}
                isAnimationActive={false}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </section>

      {/* ================================================================= */}
      {/* 2B. MONTHLY BUDGET CAPS, API TOKEN CAP & EMAIL/PUSH ALERTS        */}
      {/* ================================================================= */}
      <section className="bg-white border border-[#e0e3e7] rounded-3xl p-5 lg:p-6 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-[#1f1f1f] flex items-center gap-2">
              <Bell className="w-4 h-4 text-[#d93025]" />
              {t(
                lang,
                'মাসিক বাজেট ক্যাপ ও ৮০% অটো অ্যালার্ট (ইমেইল ও পুশ)',
                'Monthly Budget Caps & 80% Threshold Alerts (Email & Push)'
              )}
            </h3>
            <p className="text-xs text-[#5f6368] mt-0.5">
              {t(
                lang,
                'API টোকেন বা যেকোনো সার্ভিসের খরচ নির্ধারিত সীমার ৮০% (বা আপনার দেওয়া %) ছাড়ালে লাল বর্ডার হাইলাইট ও সুপার অ্যাডমিন ইমেইলে বিস্তারিত অ্যালার্ট যাবে।',
                'When API token usage or any service spend crosses 80% (or your custom threshold), it highlights with a red border and alerts the Super Admin email and browser push.'
              )}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="auto-stop-toggle-btn"
              onClick={toggleAutoStopOnAlert}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold border transition-colors ${
                state.autoStopOnAlert
                  ? 'bg-[#d93025]/5 border-[#d93025] text-[#b3261e] hover:bg-[#fce8e6]'
                  : 'bg-[#e6f4ea] border-[#137333] text-[#137333] hover:bg-[#ceead6]'
              }`}
            >
              {state.autoStopOnAlert ? (
                <>
                  <PauseCircle className="w-3.5 h-3.5" />
                  {t(lang, 'অটো-স্টপ: Enable (অ্যালার্টে বন্ধ হবে)', 'Auto-Stop: Enabled')}
                </>
              ) : (
                <>
                  <PlayCircle className="w-3.5 h-3.5" />
                  {t(lang, 'অটো-স্টপ: Disable (সার্ভিস চালু থাকবে)', 'Auto-Stop: Disabled (Continues)')}
                </>
              )}
            </button>
            <span
              className={`px-2.5 py-1 rounded-full text-[11px] font-semibold ${
                health?.emailAlertsConfigured
                  ? 'bg-[#e6f4ea] text-[#137333]'
                  : 'bg-[#fef7e0] text-[#b06000]'
              }`}
            >
              {health?.emailAlertsConfigured
                ? t(lang, 'ইমেইল সার্ভার লাইভ', 'Email Delivery Live')
                : t(lang, 'RESEND_API_KEY সেট নেই (লগ মোড)', 'No RESEND_API_KEY (Log Mode)')}
            </span>
            <button
              type="button"
              disabled={sendingAlert}
              onClick={() => void dispatchBudgetAlert({ testMode: true })}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#d93025] hover:bg-[#b3261e] text-white text-xs font-medium disabled:opacity-50"
            >
              <Mail className="w-3.5 h-3.5" />
              {sendingAlert
                ? t(lang, 'পাঠানো হচ্ছে...', 'Sending...')
                : t(lang, 'টেস্ট অ্যালার্ট পাঠান', 'Send Test Alert')}
            </button>
          </div>
        </div>

        {alertFeedback && (
          <div
            className={`px-4 py-2.5 rounded-2xl text-xs border flex items-center gap-2 ${
              alertFeedback.kind === 'ok'
                ? 'bg-[#e6f4ea] border-[#a8dab5] text-[#137333]'
                : alertFeedback.kind === 'err'
                  ? 'bg-[#d93025]/5 border-[#d93025] text-[#b3261e]'
                  : 'bg-[#fef7e0] border-[#f6c85f] text-[#8f4e00]'
            }`}
          >
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{alertFeedback.text}</span>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
          {/* Global Monthly Budget Cap */}
          <div
            className={`p-3.5 rounded-2xl space-y-2 ${
              alertEval.isGlobalBudgetAlert
                ? 'border-2 border-[#d93025] bg-[#d93025]/5'
                : 'border border-[#e0e3e7] bg-[#f8f9fa]'
            }`}
          >
            <label className="block space-y-1">
              <span className="text-[11px] font-semibold text-[#1f1f1f]">
                {t(lang, 'মোট মাসিক বাজেট ক্যাপ (৳)', 'Global Budget Cap (৳/mo)')}
              </span>
              <input
                type="number"
                min={0}
                step={100}
                value={state.globalMonthlyBudgetCapBdt}
                onChange={(e) =>
                  setState((prev) => ({
                    ...prev,
                    globalMonthlyBudgetCapBdt: Math.max(0, Number(e.target.value) || 0),
                  }))
                }
                placeholder="e.g. 5000"
                className="w-full px-3 py-1.5 rounded-xl border border-[#c4c7c5] bg-white text-xs font-mono"
              />
            </label>
            {alertEval.globalMonthlyBudgetCapBdt > 0 && (
              <div className="space-y-1">
                <div className="w-full h-1.5 rounded-full bg-[#e8eaed] overflow-hidden">
                  <div
                    className={`h-full rounded-full ${
                      alertEval.isGlobalBudgetAlert ? 'bg-[#d93025]' : 'bg-[#0b57d0]'
                    }`}
                    style={{ width: `${Math.min(100, alertEval.globalBudgetUtilizationPct)}%` }}
                  />
                </div>
                <p
                  className={`text-[10px] font-mono ${
                    alertEval.isGlobalBudgetAlert ? 'text-[#b3261e] font-bold' : 'text-[#5f6368]'
                  }`}
                >
                  {formatTaka(summary.totalCostSoFarBdt)} / {formatTaka(alertEval.globalMonthlyBudgetCapBdt)} ({alertEval.globalBudgetUtilizationPct}%)
                </p>
              </div>
            )}
          </div>

          {/* Global Gemini API Token Cap */}
          <div
            className={`p-3.5 rounded-2xl space-y-2 ${
              alertEval.isGlobalTokenAlert
                ? 'border-2 border-[#d93025] bg-[#d93025]/5'
                : 'border border-[#e0e3e7] bg-[#f8f9fa]'
            }`}
          >
            <label className="block space-y-1">
              <span className="text-[11px] font-semibold text-[#1f1f1f]">
                {t(lang, 'Gemini API টোকেন ক্যাপ / মাস', 'API Token Cap / Month')}
              </span>
              <input
                type="number"
                min={0}
                step={100000}
                value={state.geminiMonthlyTokenCap}
                onChange={(e) =>
                  setState((prev) => ({
                    ...prev,
                    geminiMonthlyTokenCap: Math.max(0, Number(e.target.value) || 0),
                  }))
                }
                placeholder="e.g. 10000000"
                className="w-full px-3 py-1.5 rounded-xl border border-[#c4c7c5] bg-white text-xs font-mono"
              />
            </label>
            <p
              className={`text-[10px] font-mono ${
                alertEval.isGlobalTokenAlert ? 'text-[#b3261e] font-bold' : 'text-[#5f6368]'
              }`}
            >
              {t(lang, 'আনুমানিক ব্যবহৃত:', 'Est. used:')} {formatCompact(summary.estimatedGeminiTokensUsed)}
              {alertEval.geminiMonthlyTokenCap > 0 &&
                ` / ${formatCompact(alertEval.geminiMonthlyTokenCap)} (${alertEval.tokenUtilizationPct}%)`}
            </p>
          </div>

          {/* Alert Threshold % + Email Recipient */}
          <div className="p-3.5 rounded-2xl border border-[#e0e3e7] bg-[#f8f9fa] space-y-2">
            <label className="block space-y-1">
              <span className="text-[11px] font-semibold text-[#1f1f1f]">
                {t(lang, 'অ্যালার্ট সীমা (%)', 'Alert Threshold (%)')}
              </span>
              <input
                type="number"
                min={10}
                max={100}
                value={state.alertThresholdPct}
                onChange={(e) =>
                  setState((prev) => ({
                    ...prev,
                    alertThresholdPct: Math.min(100, Math.max(10, Number(e.target.value) || 80)),
                  }))
                }
                className="w-full px-3 py-1.5 rounded-xl border border-[#c4c7c5] bg-white text-xs font-mono"
              />
            </label>
            <p className="text-[10px] text-[#5f6368]">
              {t(lang, 'ডিফল্ট ৮০% হলেই অ্যালার্ট ট্রিগার হবে।', 'Triggers red highlight & alert at this % (default 80%).')}
            </p>
          </div>

          {/* Super Admin Email & Channel Toggles */}
          <div className="p-3.5 rounded-2xl border border-[#e0e3e7] bg-[#f8f9fa] space-y-2">
            <label className="block space-y-1">
              <span className="text-[11px] font-semibold text-[#1f1f1f]">
                {t(lang, 'সুপার অ্যাডমিন অ্যালার্ট ইমেইল', 'Super Admin Alert Email')}
              </span>
              <input
                type="email"
                value={state.alertEmail}
                onChange={(e) => setState((prev) => ({ ...prev, alertEmail: e.target.value }))}
                placeholder="admin@yourdomain.com"
                className="w-full px-3 py-1.5 rounded-xl border border-[#c4c7c5] bg-white text-xs"
              />
            </label>
            <div className="flex flex-wrap items-center gap-3 text-[11px] text-[#444746]">
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={state.emailAlertsEnabled}
                  onChange={(e) =>
                    setState((prev) => ({ ...prev, emailAlertsEnabled: e.target.checked }))
                  }
                  className="accent-[#d93025]"
                />
                <span>{t(lang, 'ইমেইল', 'Email')}</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={state.pushAlertsEnabled}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setState((prev) => ({ ...prev, pushAlertsEnabled: checked }));
                    if (checked && notifPerm !== 'granted') {
                      void requestBrowserNotificationPermission().then((p) => setNotifPerm(p));
                    }
                  }}
                  className="accent-[#d93025]"
                />
                <span>{t(lang, 'পুশ নোটিফিকেশন', 'Push')}</span>
              </label>
            </div>
            <p className="text-[10px] text-[#5f6368]">
              {state.autoStopOnAlert
                ? t(
                    lang,
                    'অটো-স্টপ চালু: সীমা পেরোলেই সার্ভিস থামবে।',
                    'Auto-Stop ON: service stops on alert.'
                  )
                : t(
                    lang,
                    'অটো-স্টপ বন্ধ: অ্যালার্টের পরেও সার্ভিস চলবে।',
                    'Auto-Stop OFF: service keeps running after alert.'
                  )}
            </p>
          </div>
        </div>

        {/* Recent Alert History Log */}
        {state.alertHistory.length > 0 && (
          <div className="pt-2 border-t border-[#eef2f8] space-y-2">
            <p className="text-xs font-semibold text-[#444746]">
              {t(lang, 'সাম্প্রতিক অ্যালার্ট লগ', 'Recent Budget Alert Log')} ({state.alertHistory.length})
            </p>
            <div className="max-h-36 overflow-y-auto divide-y divide-[#eef2f8] rounded-2xl border border-[#e0e3e7] bg-[#fcfdff]">
              {state.alertHistory.slice(0, 6).map((item) => (
                <div
                  key={item.id}
                  className="px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px]"
                >
                  <div className="min-w-0">
                    <span className="font-semibold text-[#1f1f1f]">{item.recipientEmail}</span>
                    <span className="text-[#5f6368]"> · {item.summary}</span>
                  </div>
                  <div className="flex items-center gap-2 font-mono text-[10px] shrink-0">
                    <span
                      className={`px-2 py-0.5 rounded-full font-semibold ${
                        item.deliveryStatus === 'sent'
                          ? 'bg-[#e6f4ea] text-[#137333]'
                          : item.deliveryStatus === 'failed'
                            ? 'bg-[#fce8e6] text-[#b3261e]'
                            : 'bg-[#fef7e0] text-[#b06000]'
                      }`}
                    >
                      {item.deliveryStatus}
                    </span>
                    <span className="text-[#5f6368]">
                      {new Date(item.sentAt).toLocaleString()}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* ================================================================= */}
      {/* 3. DYNAMIC SIMULATION SETTINGS (CYCLE DAY, MODEL TIERS, RATE)     */}
      {/* ================================================================= */}
      <section className="bg-white border border-[#e0e3e7] rounded-3xl p-5 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
          <label className="block space-y-1">
            <span className="text-[11px] font-medium text-[#5f6368]">
              {t(lang, 'বিলিং মাসের কততম দিন', 'Elapsed Billing Days')}
            </span>
            <input
              type="number"
              min={1}
              max={state.daysInMonth}
              value={state.elapsedDays}
              onChange={(e) =>
                setState((prev) => ({
                  ...prev,
                  elapsedDays: Math.min(prev.daysInMonth, Math.max(1, Number(e.target.value) || 1)),
                }))
              }
              className="w-full px-3 py-2 rounded-xl border border-[#c4c7c5] text-sm font-mono text-[#1f1f1f] focus:outline-none focus:border-[#0b57d0]"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-[11px] font-medium text-[#5f6368]">
              {t(lang, 'মাসের মোট দিন', 'Days in Month')}
            </span>
            <input
              type="number"
              min={28}
              max={31}
              value={state.daysInMonth}
              onChange={(e) => {
                const days = Math.min(31, Math.max(28, Number(e.target.value) || 30));
                setState((prev) => ({
                  ...prev,
                  daysInMonth: days,
                  elapsedDays: Math.min(prev.elapsedDays, days),
                }));
              }}
              className="w-full px-3 py-2 rounded-xl border border-[#c4c7c5] text-sm font-mono text-[#1f1f1f] focus:outline-none focus:border-[#0b57d0]"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-[11px] font-medium text-[#5f6368]">
              {t(lang, 'Gemini টেক্সট মডেল', 'Gemini Text Model')}
            </span>
            <select
              value={state.geminiModelTier}
              onChange={(e) =>
                setState((prev) => ({
                  ...prev,
                  geminiModelTier: e.target.value as GeminiModelTierId,
                }))
              }
              className="w-full px-3 py-2 rounded-xl border border-[#c4c7c5] text-sm bg-white text-[#1f1f1f] focus:outline-none focus:border-[#0b57d0]"
            >
              {GEMINI_MODEL_TIER_LIST.map((m) => (
                <option key={m.id} value={m.id}>
                  {lang === 'bn' ? m.labelBn : m.labelEn}
                </option>
              ))}
            </select>
          </label>

          <label className="block space-y-1">
            <span className="text-[11px] font-medium text-[#5f6368]">
              {t(lang, 'সক্রিয় ভয়েস TTS সার্ভিস', 'Active Voice TTS Service')}
            </span>
            <select
              value={state.ttsModelTier}
              onChange={(e) => handleSelectTtsService(e.target.value as TtsModelTierId)}
              className="w-full px-3 py-2 rounded-xl border border-[#c4c7c5] text-sm bg-white text-[#1f1f1f] focus:outline-none focus:border-[#0b57d0]"
            >
              {(Object.entries(TTS_MODEL_RATES_PER_MINUTE_USD) as Array<[TtsModelTierId, { labelBn: string; labelEn: string }]>).map(
                ([id, meta]) => (
                  <option key={id} value={id}>
                    {lang === 'bn' ? meta.labelBn : meta.labelEn}
                  </option>
                )
              )}
            </select>
          </label>

          <label className="block space-y-1">
            <span className="text-[11px] font-medium text-[#5f6368]">
              {t(lang, 'সক্রিয় ভয়েস STT সার্ভিস', 'Active Voice STT Service')}
            </span>
            <select
              value={normalizePlatformSttServiceId(state.sttModelTier)}
              onChange={(e) => handleSelectSttService(e.target.value as SttModelTierId)}
              className="w-full px-3 py-2 rounded-xl border border-[#c4c7c5] text-sm bg-white text-[#1f1f1f] focus:outline-none focus:border-[#0b57d0]"
            >
              {(Object.entries(STT_MODEL_RATES_PER_MINUTE_USD) as Array<[SttModelTierId, { labelBn: string; labelEn: string }]>).map(
                ([id, meta]) => (
                  <option key={id} value={id}>
                    {lang === 'bn' ? meta.labelBn : meta.labelEn}
                  </option>
                )
              )}
            </select>
          </label>

          <label className="block space-y-1">
            <span className="text-[11px] font-medium text-[#5f6368]">
              {t(lang, '১ ডলার = কত টাকা', 'USD → BDT Rate')}
            </span>
            <input
              type="number"
              min={1}
              max={500}
              step={0.5}
              value={state.usdToBdtRate}
              onChange={(e) =>
                setState((prev) => ({
                  ...prev,
                  usdToBdtRate: Math.min(500, Math.max(1, Number(e.target.value) || 120)),
                }))
              }
              className="w-full px-3 py-2 rounded-xl border border-[#c4c7c5] text-sm font-mono text-[#1f1f1f] focus:outline-none focus:border-[#0b57d0]"
            />
          </label>
        </div>

        {/* Category Summary Mini-Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
          {(['google_ai', 'firebase_free', 'gateways', 'custom'] as CostServiceCategory[]).map(
            (cat) => {
              const tot = summary.categoryTotals[cat];
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategoryFilter(categoryFilter === cat ? 'all' : cat)}
                  className={`text-left p-3 rounded-2xl border transition-colors ${
                    categoryFilter === cat
                      ? 'bg-[#e8f0fe] border-[#0b57d0]'
                      : 'bg-[#f8f9fa] border-[#e0e3e7] hover:border-[#a8c7fa]'
                  }`}
                >
                  <p className="text-[11px] font-medium text-[#444746] flex items-center justify-between gap-2">
                    <span>{categoryLabel(cat)}</span>
                    <span className="font-mono text-[10px] text-[#5f6368]">
                      {tot.activeCount}/{tot.totalCount}
                    </span>
                  </p>
                  <p className="mt-1 text-sm font-bold font-mono tabular-nums text-[#1f1f1f]">
                    {formatTaka(tot.projectedBdt)}
                    <span className="text-[10px] font-normal text-[#5f6368]">
                      {' '}
                      {t(lang, '/মাস শেষে', '/mo proj')}
                    </span>
                  </p>
                </button>
              );
            }
          )}
        </div>
      </section>

      {/* ================================================================= */}
      {/* 4. FULL DYNAMIC ALL-COSTING TABLE (EVERY SERVICE EDITABLE)        */}
      {/* ================================================================= */}
      <section className="bg-white border border-[#e0e3e7] rounded-3xl overflow-hidden">
        <div className="p-5 border-b border-[#e0e3e7] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-[#1f1f1f] flex items-center gap-2">
              <Database className="w-4 h-4 text-[#0b57d0]" />
              {t(
                lang,
                'সব খরচের বিস্তারিত ও ডাইনামিক তালিকা',
                'Complete Dynamic Cost Breakdown (All Services)'
              )}
            </h3>
            <p className="text-xs text-[#5f6368] mt-0.5">
              {t(
                lang,
                'যেকোনো সার্ভিসের ব্যবহৃত সংখ্যা, মাসিক ফ্রি কোটা বা রেট পরিবর্তন করলেই সাথে সাথে বাকি কোটা ও মাস-শেষ খরচ আপডেট হবে।',
                'Edit any service usage, monthly free limit, or unit rate to recalculate remaining quota and end-of-month cost immediately.'
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#5f6368] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t(lang, 'সার্ভিস খুঁজুন...', 'Search service...')}
                className="pl-8 pr-3 py-1.5 rounded-full border border-[#c4c7c5] text-xs w-48 focus:outline-none focus:border-[#0b57d0]"
              />
            </div>

            <button
              type="button"
              onClick={() => setShowAddForm((prev) => !prev)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#e8f0fe] hover:bg-[#d3e3fd] text-[#0b57d0] text-xs font-medium"
            >
              <Plus className="w-3.5 h-3.5" />
              {t(lang, 'কাস্টম খরচ যোগ করুন', 'Add Custom Item')}
            </button>
          </div>
        </div>

        {/* Filter Chips */}
        <div className="px-5 py-3 bg-[#f8f9fa] border-b border-[#e0e3e7] flex flex-wrap items-center gap-2">
          {(
            [
              { id: 'all', bn: 'সব সার্ভিস', en: 'All Services' },
              { id: 'active', bn: 'শুধু চালু', en: 'Active Only' },
              { id: 'google_ai', bn: 'Google Cloud ও AI', en: 'Google Cloud & AI' },
              { id: 'firebase_free', bn: 'Firebase ও ফ্রি', en: 'Firebase & Free' },
              { id: 'gateways', bn: 'BD ও Meta গেটওয়ে', en: 'BD & Meta Gateways' },
              { id: 'custom', bn: 'কাস্টম', en: 'Custom' },
            ] as const
          ).map((chip) => (
            <button
              key={chip.id}
              type="button"
              onClick={() => setCategoryFilter(chip.id)}
              className={`px-3 py-1 rounded-full text-xs font-medium transition-colors ${
                categoryFilter === chip.id
                  ? 'bg-[#0b57d0] text-white'
                  : 'bg-white border border-[#e0e3e7] text-[#444746] hover:text-[#1f1f1f]'
              }`}
            >
              {lang === 'bn' ? chip.bn : chip.en}
            </button>
          ))}
        </div>

        {/* Add Custom Item Inline Form */}
        {showAddForm && (
          <form
            onSubmit={handleAddCustomItem}
            className="p-5 bg-[#f3f6fc] border-b border-[#e0e3e7] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end"
          >
            <label className="block space-y-1 lg:col-span-2">
              <span className="text-[11px] font-medium text-[#444746]">
                {t(lang, 'খরচের নাম', 'Cost Item Title')}
              </span>
              <input
                type="text"
                required
                value={customTitle}
                onChange={(e) => setCustomTitle(e.target.value)}
                placeholder={t(lang, 'যেমন: ডোমেইন ও CDN / VPS', 'e.g., Domain, CDN, Dedicated VPS')}
                className="w-full px-3 py-1.5 rounded-xl border border-[#c4c7c5] bg-white text-xs focus:outline-none focus:border-[#0b57d0]"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-[11px] font-medium text-[#444746]">
                {t(lang, 'কারেন্সি', 'Currency')}
              </span>
              <select
                value={customCurrency}
                onChange={(e) => setCustomCurrency(e.target.value as CostCurrency)}
                className="w-full px-3 py-1.5 rounded-xl border border-[#c4c7c5] bg-white text-xs"
              >
                <option value="BDT">BDT (৳)</option>
                <option value="USD">USD ($)</option>
              </select>
            </label>
            <label className="block space-y-1">
              <span className="text-[11px] font-medium text-[#444746]">
                {t(lang, 'ব্যবহৃত', 'Used')}
              </span>
              <input
                type="number"
                min={0}
                value={customUsed}
                onChange={(e) => setCustomUsed(e.target.value)}
                className="w-full px-3 py-1.5 rounded-xl border border-[#c4c7c5] bg-white text-xs font-mono"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-[11px] font-medium text-[#444746]">
                {t(lang, 'প্রতি ইউনিট রেট', 'Rate / Unit')}
              </span>
              <input
                type="number"
                min={0}
                step="0.01"
                value={customRate}
                onChange={(e) => setCustomRate(e.target.value)}
                className="w-full px-3 py-1.5 rounded-xl border border-[#c4c7c5] bg-white text-xs font-mono"
              />
            </label>
            <div className="flex items-center gap-2">
              <button
                type="submit"
                className="flex-1 px-3 py-1.5 rounded-xl bg-[#0b57d0] text-white text-xs font-medium hover:bg-[#0842a0]"
              >
                {t(lang, 'যোগ করুন', 'Add')}
              </button>
              <button
                type="button"
                onClick={() => setShowAddForm(false)}
                className="px-3 py-1.5 rounded-xl border border-[#c4c7c5] bg-white text-xs text-[#444746]"
              >
                {t(lang, 'বাতিল', 'Cancel')}
              </button>
            </div>
            <label className="block space-y-1 lg:col-span-3">
              <span className="text-[11px] font-medium text-[#444746]">
                {t(lang, 'নোট (ঐচ্ছিক)', 'Note (optional)')}
              </span>
              <input
                type="text"
                value={customSubtitle}
                onChange={(e) => setCustomSubtitle(e.target.value)}
                placeholder={t(lang, 'সংক্ষিপ্ত বিবরণ', 'Short description')}
                className="w-full px-3 py-1.5 rounded-xl border border-[#c4c7c5] bg-white text-xs"
              />
            </label>
            <label className="block space-y-1 lg:col-span-2">
              <span className="text-[11px] font-medium text-[#444746]">
                {t(lang, 'ইউনিট নাম', 'Unit Label')}
              </span>
              <input
                type="text"
                value={customUnit}
                onChange={(e) => setCustomUnit(e.target.value)}
                placeholder="month / GB / seat"
                className="w-full px-3 py-1.5 rounded-xl border border-[#c4c7c5] bg-white text-xs"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-[11px] font-medium text-[#444746]">
                {t(lang, 'ফ্রি সীমা', 'Free Limit')}
              </span>
              <input
                type="number"
                min={0}
                value={customLimit}
                onChange={(e) => setCustomLimit(e.target.value)}
                className="w-full px-3 py-1.5 rounded-xl border border-[#c4c7c5] bg-white text-xs font-mono"
              />
            </label>
          </form>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse min-w-[1100px]">
            <thead className="bg-[#f8f9fa] border-b border-[#e0e3e7] text-[#444746]">
              <tr>
                <th className="py-3 px-4">{t(lang, 'সার্ভিস ও স্ট্যাটাস', 'Service & Status')}</th>
                <th className="py-3 px-3 text-right">{t(lang, 'ব্যবহৃত (এডিট)', 'Used (Edit)')}</th>
                <th className="py-3 px-3 text-right">{t(lang, 'মাসিক ফ্রি সীমা', 'Free Limit/Mo')}</th>
                <th className="py-3 px-3 text-right">{t(lang, 'বাকি আছে', 'Left')}</th>
                <th className="py-3 px-3 text-right">{t(lang, 'রেট (এডিট)', 'Rate (Edit)')}</th>
                <th className="py-3 px-3 text-right">{t(lang, 'বাজেট ক্যাপ (৳)', 'Budget Cap (৳)')}</th>
                <th className="py-3 px-3 text-right">{t(lang, 'এ পর্যন্ত খরচ', 'Spent So Far')}</th>
                <th className="py-3 px-4 text-right text-[#0b57d0]">
                  {t(lang, 'মাস শেষে সম্ভাব্য খরচ', 'If Same → Month-End')}
                </th>
                <th className="py-3 px-3 text-center">{t(lang, 'অ্যাকশন', 'Action')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#eef2f8]">
              {filteredRows.map((row) => (
                <tr
                  key={row.id}
                  className={
                    !row.active
                      ? 'bg-[#fafafa] opacity-65'
                      : row.isBudgetAlert || row.isAutoStopped
                        ? 'bg-[#d93025]/5 border-l-4 border-l-[#d93025]'
                        : 'hover:bg-[#fcfdff]'
                  }
                >
                  <td className="py-3 px-4 max-w-[260px]">
                    <div className="flex items-start gap-2">
                      <input
                        type="checkbox"
                        checked={row.active}
                        onChange={(e) =>
                          row.isCustom
                            ? updateCustomItemField(row.id, { active: e.target.checked })
                            : updateOverride(row.id, { active: e.target.checked })
                        }
                        className="mt-0.5 rounded border-[#c4c7c5] accent-[#0b57d0]"
                        aria-label={`Toggle ${row.titleEn}`}
                      />
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className={`font-semibold ${row.isBudgetAlert || row.isAutoStopped ? 'text-[#b3261e]' : 'text-[#1f1f1f]'}`}>
                            {lang === 'bn' ? row.titleBn : row.titleEn}
                          </span>
                          {row.isAutoStopped ? (
                            <span className="px-2 py-0.5 rounded-full bg-[#d93025] text-white text-[10px] font-bold">
                              {t(lang, 'অ্যালার্টে বন্ধ', 'STOPPED')} {row.alertPct > 0 ? `${row.alertPct}%` : ''}
                            </span>
                          ) : row.isBudgetAlert ? (
                            <span className="px-2 py-0.5 rounded-full bg-[#137333] text-white text-[10px] font-bold font-mono">
                              {t(lang, 'চালু আছে', 'CONTINUING')} {row.alertPct}%
                            </span>
                          ) : null}
                          {renderModeBadge(row)}
                        </div>
                        <p className="text-[11px] text-[#5f6368]">
                          {lang === 'bn' ? row.subtitleBn : row.subtitleEn}
                        </p>
                      </div>
                    </div>
                  </td>

                  <td className="py-3 px-3 text-right whitespace-nowrap">
                    <div className="inline-flex flex-col items-end gap-0.5">
                      <input
                        type="number"
                        min={0}
                        value={row.used}
                        onChange={(e) => {
                          const next = Math.max(0, Number(e.target.value) || 0);
                          if (row.isCustom) updateCustomItemField(row.id, { used: next });
                          else updateOverride(row.id, { used: next });
                        }}
                        className="w-24 px-2 py-1 rounded-lg border border-[#c4c7c5] text-right font-mono text-xs text-[#1f1f1f] focus:outline-none focus:border-[#0b57d0]"
                      />
                      <span className="text-[10px] text-[#5f6368]">
                        {lang === 'bn' ? row.unitLabelBn : row.unitLabelEn}
                        {!row.isCustom && (
                          <> · {row.isUsedOverridden ? t(lang, 'ম্যানুয়াল', 'manual') : t(lang, 'অটো', 'auto')}</>
                        )}
                      </span>
                    </div>
                  </td>

                  <td className="py-3 px-3 text-right whitespace-nowrap">
                    {row.isUnlimitedFree ? (
                      <span className="font-mono text-[#137333] font-semibold">∞ {t(lang, 'ফ্রি', 'Free')}</span>
                    ) : (
                      <input
                        type="number"
                        min={0}
                        value={row.monthlyLimit}
                        onChange={(e) => {
                          const next = Math.max(0, Number(e.target.value) || 0);
                          if (row.isCustom) updateCustomItemField(row.id, { monthlyLimit: next });
                          else updateOverride(row.id, { monthlyLimit: next });
                        }}
                        className="w-24 px-2 py-1 rounded-lg border border-[#c4c7c5] text-right font-mono text-xs text-[#1f1f1f] focus:outline-none focus:border-[#0b57d0]"
                      />
                    )}
                  </td>

                  <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                    {row.isUnlimitedFree ? (
                      <span className="text-[#137333]">∞</span>
                    ) : row.monthlyLimit > 0 ? (
                      <div className="space-y-0.5">
                        <span
                          className={`font-semibold ${
                            row.overage > 0 ? 'text-[#b3261e]' : 'text-[#137333]'
                          }`}
                        >
                          {row.overage > 0
                            ? `-${formatCompact(row.overage)}`
                            : formatCompact(row.left)}
                        </span>
                        <span className="block text-[10px] text-[#5f6368]">
                          {row.utilizationPct}% {t(lang, 'ব্যবহৃত', 'used')}
                        </span>
                      </div>
                    ) : (
                      <span className="text-[#5f6368] text-[11px]">PAYG</span>
                    )}
                  </td>

                  <td className="py-3 px-3 text-right whitespace-nowrap">
                    {row.isUnlimitedFree ? (
                      <span className="text-[#137333] font-mono">$0</span>
                    ) : (
                      <div className="inline-flex flex-col items-end gap-0.5">
                        <div className="inline-flex items-center gap-1">
                          <span className="text-[10px] text-[#5f6368] font-mono">
                            {row.currency === 'USD' ? '$' : '৳'}
                          </span>
                          <input
                            type="number"
                            min={0}
                            step="0.0001"
                            value={row.rate}
                            onChange={(e) => {
                              const next = Math.max(0, Number(e.target.value) || 0);
                              if (row.isCustom) updateCustomItemField(row.id, { rate: next });
                              else updateOverride(row.id, { rate: next });
                            }}
                            className="w-20 px-2 py-1 rounded-lg border border-[#c4c7c5] text-right font-mono text-xs text-[#1f1f1f] focus:outline-none focus:border-[#0b57d0]"
                          />
                        </div>
                        <span className="text-[10px] text-[#5f6368]">
                          {lang === 'bn' ? row.rateUnitLabelBn : row.rateUnitLabelEn}
                        </span>
                      </div>
                    )}
                  </td>

                  <td className="py-3 px-3 text-right whitespace-nowrap">
                    <div className="inline-flex flex-col items-end gap-0.5">
                      <input
                        type="number"
                        min={0}
                        step={50}
                        value={row.monthlyBudgetCapBdt}
                        onChange={(e) => {
                          const next = Math.max(0, Number(e.target.value) || 0);
                          if (row.isCustom) updateCustomItemField(row.id, { monthlyBudgetCapBdt: next });
                          else updateOverride(row.id, { monthlyBudgetCapBdt: next });
                        }}
                        placeholder="0"
                        className={`w-20 px-2 py-1 rounded-lg border text-right font-mono text-xs focus:outline-none ${
                          row.isBudgetAlert && row.alertReason === 'budget_cap'
                            ? 'border-[#d93025] bg-[#d93025]/5 text-[#b3261e] font-bold'
                            : 'border-[#c4c7c5] text-[#1f1f1f] focus:border-[#0b57d0]'
                        }`}
                      />
                      {row.monthlyBudgetCapBdt > 0 && (
                        <span
                          className={`text-[10px] font-mono ${
                            row.budgetUtilizationPct >= state.alertThresholdPct
                              ? 'text-[#b3261e] font-bold'
                              : 'text-[#5f6368]'
                          }`}
                        >
                          {row.budgetUtilizationPct}% {t(lang, 'ক্যাপ', 'cap')}
                        </span>
                      )}
                    </div>
                  </td>

                  <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                    <span className="block font-semibold text-[#1f1f1f]">
                      {formatTaka(row.costSoFarBdt)}
                    </span>
                    <span className="block text-[10px] text-[#5f6368]">
                      {formatUsd(row.costSoFarUsd)}
                    </span>
                  </td>

                  <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap bg-[#f8fbff]">
                    <span className="block font-bold text-[#0b57d0]">
                      {formatTaka(row.projectedMonthEndCostBdt)}
                    </span>
                    <span className="block text-[10px] text-[#444746]">
                      {formatUsd(row.projectedMonthEndCostUsd)} · {formatCompact(row.projectedMonthEndUsage)}
                    </span>
                  </td>

                  <td className="py-3 px-3 text-center whitespace-nowrap">
                    <div className="inline-flex items-center gap-1.5">
                      {row.isAutoStopped ? (
                        <button
                          type="button"
                          onClick={() => setServiceContinued(row.id, true)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#137333] hover:bg-[#0f5c28] text-white text-[10px] font-semibold"
                        >
                          <PlayCircle className="w-3 h-3" />
                          {t(lang, 'চালু রাখুন', 'Continue')}
                        </button>
                      ) : row.isManuallyContinued ? (
                        <button
                          type="button"
                          onClick={() => setServiceContinued(row.id, false)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border border-[#d93025] text-[#b3261e] hover:bg-[#fce8e6] text-[10px] font-semibold"
                        >
                          <PauseCircle className="w-3 h-3" />
                          {t(lang, 'বন্ধ', 'Pause')}
                        </button>
                      ) : null}
                      {row.isCustom ? (
                        <button
                          type="button"
                          onClick={() => removeCustomItem(row.id)}
                          className="p-1.5 rounded-full text-[#b3261e] hover:bg-[#fce8e6]"
                          aria-label="Delete custom item"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      ) : state.overrides[row.id] ? (
                        <button
                          type="button"
                          onClick={() => resetRowOverride(row.id)}
                          className="px-2 py-1 rounded-full text-[10px] font-medium bg-[#f1f3f4] text-[#444746] hover:bg-[#e0e3e7]"
                        >
                          {t(lang, 'অটো', 'Reset')}
                        </button>
                      ) : !row.isAutoStopped && !row.isManuallyContinued ? (
                        <span className="text-[10px] text-[#5f6368]">—</span>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot className="bg-[#f3f6fc] border-t border-[#d3e3fd] font-mono tabular-nums text-xs">
              <tr>
                <td className="py-3.5 px-4 font-sans font-bold text-[#1f1f1f]" colSpan={6}>
                  {t(
                    lang,
                    `মোট হিসাব (${summary.activeServicesCount}টি চালু সার্ভিস · দিন ${summary.elapsedDays}/${summary.daysInMonth})`,
                    `Total (${summary.activeServicesCount} active services · Day ${summary.elapsedDays}/${summary.daysInMonth})`
                  )}
                </td>
                <td className="py-3.5 px-3 text-right font-bold text-[#1f1f1f]">
                  {formatTaka(summary.totalCostSoFarBdt)}
                  <span className="block text-[10px] font-normal text-[#5f6368]">
                    {formatUsd(summary.totalCostSoFarUsd)}
                  </span>
                </td>
                <td className="py-3.5 px-4 text-right font-bold text-[#0b57d0] bg-[#e8f0fe]">
                  {formatTaka(summary.totalProjectedMonthEndBdt)}
                  <span className="block text-[10px] font-normal text-[#0842a0]">
                    {formatUsd(summary.totalProjectedMonthEndUsd)}
                  </span>
                </td>
                <td />
              </tr>
            </tfoot>
          </table>
        </div>
      </section>

      <p className="text-[11px] text-[#5f6368] px-1">
        {t(
          lang,
          'নোট: Gemini রিপ্লাই, SMS, ভয়েস কল, BDCourier ও অর্ডার সংখ্যা অ্যাপের লাইভ মিটার/ডাটাবেস থেকে অটো লোড হয়। Cloud Run, Firestore ও অডিও মিনিট রেফারেন্স এস্টিমেট হিসেবে প্রাক-পূরণ থাকে—সঠিক Google Cloud Console বিলিং সংখ্যা বসিয়ে নিলেই মাস-শেষ পূর্বাভাস নিখুঁত হবে।',
          'Note: Gemini replies, SMS, voice calls, BDCourier checks, and order counts auto-populate from live app meters/database. Cloud Run, Firestore, and audio minutes start as activity-based estimates—enter exact Google Cloud Console figures anytime for precise month-end forecasting.'
        )}
      </p>
    </div>
  );
}
