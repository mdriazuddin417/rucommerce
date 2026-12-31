import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowUpRight,
  BarChart3,
  CheckCircle2,
  Gauge,
  Globe,
  HelpCircle,
  Lightbulb,
  Loader2,
  LogOut,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Target,
  TrendingUp,
  Users,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  clearCachedGoogleAccessToken,
  connectGoogleInsightsAccount,
  getCachedGoogleAccessToken,
  getCachedGoogleAccountEmail,
} from '../lib/firebase';
import { t } from '../lib/i18n';
import type { LanguageCode, Order, Product } from '../types';
import { SeoToolsPanel } from './SeoToolsPanel';
import { GrowthIntelligencePanel } from './GrowthIntelligencePanel';
import {
  buildAiAnalysisContext,
  findLowCtrOpportunities,
  formatGaDuration,
  formatPercent,
  type GaPropertySummary,
  type GaReportData,
  type GoogleAiExplanation,
  type GoogleDateRange,
  type GscReportData,
  type GscSiteSummary,
} from '../utils/googleInsights';

import { loadTenantAppState, saveTenantAppState } from '../utils/appStatePersistence';

interface GoogleInsightsViewProps {
  lang: LanguageCode;
  ownerId?: string;
  isSandbox?: boolean;
  canPersist?: boolean;
  activeEmail?: string;
  businessName?: string;
  orders?: Order[];
  products?: Product[];
}

interface PersistedGoogleInsightsState {
  connectedEmail?: string;
  range?: GoogleDateRange;
  properties?: GaPropertySummary[];
  selectedPropertyId?: string;
  sites?: GscSiteSummary[];
  selectedSiteUrl?: string;
  gaReport?: GaReportData | null;
  gscReport?: GscReportData | null;
  aiAnalysis?: GoogleAiExplanation | null;
  lastQuestion?: string;
}

type InsightsSection = 'google_data' | 'seo_tools' | 'growth';
type InsightsSubTab = 'overview' | 'analytics' | 'search_console';

interface ApiFetchError extends Error {
  status?: number;
}

const DATE_RANGES: Array<{ id: GoogleDateRange; bn: string; en: string }> = [
  { id: '7d', bn: '৭ দিন', en: '7 Days' },
  { id: '28d', bn: '২৮ দিন', en: '28 Days' },
  { id: '90d', bn: '৯০ দিন', en: '90 Days' },
];

function GoogleLogoSvg() {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 48 48"
      className="w-5 h-5 shrink-0"
      aria-hidden="true"
    >
      <path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
      />
      <path
        fill="#FBBC05"
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
      />
      <path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
    </svg>
  );
}

function cleanHintEmail(raw?: string): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.replace(/\s*\(demo\)\s*$/i, '').trim();
  return trimmed.includes('@') ? trimmed : undefined;
}

function extractApiError(payload: unknown, fallback: string, status: number): ApiFetchError {
  const msg =
    payload && typeof payload === 'object' && 'error' in payload && typeof (payload as { error?: unknown }).error === 'string'
      ? (payload as { error: string }).error
      : fallback;
  const err = new Error(msg) as ApiFetchError;
  err.status = status;
  return err;
}

function KpiCard({
  label,
  value,
  hint,
}: {
  label: string;
  value: string;
  hint?: string;
}) {
  return (
    <div className="bg-white border border-[#e0e3e7] rounded-2xl p-4 sm:p-5 flex flex-col justify-between gap-1">
      <p className="text-xs font-medium text-[#5f6368] truncate">{label}</p>
      <p className="text-2xl font-bold text-[#1f1f1f] tabular-nums tracking-tight">{value}</p>
      {hint && <p className="text-[11px] text-[#5f6368] truncate">{hint}</p>}
    </div>
  );
}

function SkeletonBlock({ className = '' }: { className?: string }) {
  return <div className={`animate-pulse bg-[#e8edf5] rounded-2xl ${className}`} />;
}

export function GoogleInsightsView({
  lang,
  ownerId,
  isSandbox = false,
  canPersist = true,
  activeEmail,
  businessName,
  orders = [],
  products = [],
}: GoogleInsightsViewProps) {
  const hintEmail = cleanHintEmail(activeEmail);

  const [section, setSection] = useState<InsightsSection>('google_data');
  const [token, setToken] = useState<string | null>(() => getCachedGoogleAccessToken());
  const [connectedEmail, setConnectedEmail] = useState<string | null>(() => getCachedGoogleAccountEmail());
  const [connecting, setConnecting] = useState(false);
  const [authError, setAuthError] = useState('');

  const [range, setRange] = useState<GoogleDateRange>('28d');
  const [subTab, setSubTab] = useState<InsightsSubTab>('overview');

  const [properties, setProperties] = useState<GaPropertySummary[]>([]);
  const [selectedPropertyId, setSelectedPropertyId] = useState('');
  const [sites, setSites] = useState<GscSiteSummary[]>([]);
  const [selectedSiteUrl, setSelectedSiteUrl] = useState('');

  const [loadingLists, setLoadingLists] = useState(false);
  const [gaError, setGaError] = useState<{ message: string; status?: number } | null>(null);
  const [gscError, setGscError] = useState<{ message: string; status?: number } | null>(null);

  const [gaReport, setGaReport] = useState<GaReportData | null>(null);
  const [loadingGa, setLoadingGa] = useState(false);

  const [gscReport, setGscReport] = useState<GscReportData | null>(null);
  const [loadingGsc, setLoadingGsc] = useState(false);

  const [queryFilter, setQueryFilter] = useState('');
  const [lowCtrOnly, setLowCtrOnly] = useState(false);

  const [aiAnalysis, setAiAnalysis] = useState<GoogleAiExplanation | null>(null);
  const [loadingAi, setLoadingAi] = useState(false);
  const [aiError, setAiError] = useState('');
  const [questionInput, setQuestionInput] = useState('');
  const [lastQuestion, setLastQuestion] = useState('');

  const [hydrated, setHydrated] = useState(false);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [savingDb, setSavingDb] = useState(false);
  const [dbError, setDbError] = useState('');
  const skipNextSaveRef = useRef(true);
  const restoredAiKeyRef = useRef('');

  const autoAnalyzedKeyRef = useRef('');

  // Load saved Google Insights snapshot from Firestore on mount/login (never loads or stores OAuth tokens)
  useEffect(() => {
    let active = true;
    if (!ownerId) {
      setHydrated(true);
      return;
    }
    skipNextSaveRef.current = true;
    loadTenantAppState<PersistedGoogleInsightsState>({
      ownerId,
      docId: 'google_insights',
      isSandbox,
      fallback: {},
    })
      .then(({ data, updatedAt }) => {
        if (!active) return;
        if (data.connectedEmail && !getCachedGoogleAccountEmail()) {
          setConnectedEmail(data.connectedEmail);
        }
        const restoredRange =
          data.range === '7d' || data.range === '28d' || data.range === '90d' ? data.range : '28d';
        if (data.range === '7d' || data.range === '28d' || data.range === '90d') {
          setRange(data.range);
        }
        if (Array.isArray(data.properties)) setProperties(data.properties);
        if (typeof data.selectedPropertyId === 'string') {
          setSelectedPropertyId(data.selectedPropertyId);
        }
        if (Array.isArray(data.sites)) setSites(data.sites);
        if (typeof data.selectedSiteUrl === 'string') setSelectedSiteUrl(data.selectedSiteUrl);
        if (data.gaReport) setGaReport(data.gaReport);
        if (data.gscReport) setGscReport(data.gscReport);
        if (data.aiAnalysis) {
          setAiAnalysis(data.aiAnalysis);
          const restoredKey = `${data.selectedPropertyId || ''}|${data.selectedSiteUrl || ''}|${restoredRange}`;
          restoredAiKeyRef.current = restoredKey;
          autoAnalyzedKeyRef.current = `${restoredKey}|${lang}`;
        }
        if (typeof data.lastQuestion === 'string') setLastQuestion(data.lastQuestion);
        if (updatedAt) setSavedAt(updatedAt);
      })
      .catch((err) => {
        if (active) setDbError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (active) setHydrated(true);
      });
    return () => {
      active = false;
    };
  }, [ownerId, isSandbox]);

  // Persist every fetched report, selection, and AI explanation to Firestore
  useEffect(() => {
    if (!hydrated || !canPersist || !ownerId) return;
    if (skipNextSaveRef.current) {
      skipNextSaveRef.current = false;
      return;
    }
    const timer = window.setTimeout(() => {
      setSavingDb(true);
      setDbError('');
      const payload: PersistedGoogleInsightsState = {
        connectedEmail: connectedEmail || undefined,
        range,
        properties,
        selectedPropertyId,
        sites,
        selectedSiteUrl,
        gaReport,
        gscReport,
        aiAnalysis,
        lastQuestion,
      };
      saveTenantAppState({ ownerId, docId: 'google_insights', isSandbox, payload })
        .then(({ updatedAt }) => setSavedAt(updatedAt))
        .catch((err) => setDbError(err instanceof Error ? err.message : String(err)))
        .finally(() => setSavingDb(false));
    }, 350);
    return () => window.clearTimeout(timer);
  }, [
    hydrated,
    canPersist,
    ownerId,
    isSandbox,
    connectedEmail,
    range,
    properties,
    selectedPropertyId,
    sites,
    selectedSiteUrl,
    gaReport,
    gscReport,
    aiAnalysis,
    lastQuestion,
  ]);

  const handleUnauthorized = useCallback(
    (msg?: string) => {
      clearCachedGoogleAccessToken();
      setToken(null);
      setAuthError(
        msg ||
          t(
            lang,
            'Google অনুমোদনের মেয়াদ শেষ হয়েছে। অনুগ্রহ করে আবার সাইন ইন করুন।',
            'Your Google authorization expired. Please sign in again to refresh live reports.'
          )
      );
    },
    [lang]
  );

  const authHeaders = useCallback(
    (activeToken: string) => ({
      Authorization: `Bearer ${activeToken}`,
      'Content-Type': 'application/json',
    }),
    []
  );

  const fetchAccountResources = useCallback(
    async (activeToken: string) => {
      setLoadingLists(true);
      setGaError(null);
      setGscError(null);
      try {
        const [propRes, siteRes] = await Promise.allSettled([
          fetch('/api/google/analytics/properties', { headers: authHeaders(activeToken) }).then(
            async (r) => {
              const json = await r.json().catch(() => ({}));
              if (!r.ok) {
                throw extractApiError(json, `GA4 properties failed (HTTP ${r.status}).`, r.status);
              }
              return json as { properties?: GaPropertySummary[] };
            }
          ),
          fetch('/api/google/search-console/sites', { headers: authHeaders(activeToken) }).then(
            async (r) => {
              const json = await r.json().catch(() => ({}));
              if (!r.ok) {
                throw extractApiError(json, `Search Console sites failed (HTTP ${r.status}).`, r.status);
              }
              return json as { sites?: GscSiteSummary[] };
            }
          ),
        ]);

        let saw401 = false;

        if (propRes.status === 'fulfilled') {
          const list = Array.isArray(propRes.value.properties) ? propRes.value.properties : [];
          setProperties(list);
          setSelectedPropertyId((prev) =>
            prev && list.some((p) => p.propertyId === prev) ? prev : list[0]?.propertyId || ''
          );
        } else {
          const err = propRes.reason as ApiFetchError;
          if (err.status === 401) saw401 = true;
          else setGaError({ message: err.message, status: err.status });
          setProperties([]);
          setSelectedPropertyId('');
        }

        if (siteRes.status === 'fulfilled') {
          const list = Array.isArray(siteRes.value.sites) ? siteRes.value.sites : [];
          setSites(list);
          setSelectedSiteUrl((prev) =>
            prev && list.some((s) => s.siteUrl === prev) ? prev : list[0]?.siteUrl || ''
          );
        } else {
          const err = siteRes.reason as ApiFetchError;
          if (err.status === 401) saw401 = true;
          else setGscError({ message: err.message, status: err.status });
          setSites([]);
          setSelectedSiteUrl('');
        }

        if (saw401) {
          handleUnauthorized();
        }
      } finally {
        setLoadingLists(false);
      }
    },
    [authHeaders, handleUnauthorized]
  );

  const fetchGaReport = useCallback(
    async (activeToken: string, propertyId: string, activeRange: GoogleDateRange) => {
      if (!propertyId) {
        setGaReport(null);
        return;
      }
      setLoadingGa(true);
      setGaError(null);
      try {
        const r = await fetch('/api/google/analytics/report', {
          method: 'POST',
          headers: authHeaders(activeToken),
          body: JSON.stringify({ propertyId, range: activeRange }),
        });
        const json = await r.json().catch(() => ({}));
        if (!r.ok) {
          const err = extractApiError(json, `Failed to load GA4 report (HTTP ${r.status}).`, r.status);
          if (err.status === 401) {
            handleUnauthorized(err.message);
            return;
          }
          setGaError({ message: err.message, status: err.status });
          setGaReport(null);
          return;
        }
        setGaReport((json as { report?: GaReportData }).report || null);
      } catch (err) {
        setGaError({ message: err instanceof Error ? err.message : String(err) });
        setGaReport(null);
      } finally {
        setLoadingGa(false);
      }
    },
    [authHeaders, handleUnauthorized]
  );

  const fetchGscReport = useCallback(
    async (activeToken: string, siteUrl: string, activeRange: GoogleDateRange) => {
      if (!siteUrl) {
        setGscReport(null);
        return;
      }
      setLoadingGsc(true);
      setGscError(null);
      try {
        const r = await fetch('/api/google/search-console/report', {
          method: 'POST',
          headers: authHeaders(activeToken),
          body: JSON.stringify({ siteUrl, range: activeRange }),
        });
        const json = await r.json().catch(() => ({}));
        if (!r.ok) {
          const err = extractApiError(
            json,
            `Failed to load Search Console report (HTTP ${r.status}).`,
            r.status
          );
          if (err.status === 401) {
            handleUnauthorized(err.message);
            return;
          }
          setGscError({ message: err.message, status: err.status });
          setGscReport(null);
          return;
        }
        setGscReport((json as { report?: GscReportData }).report || null);
      } catch (err) {
        setGscError({ message: err instanceof Error ? err.message : String(err) });
        setGscReport(null);
      } finally {
        setLoadingGsc(false);
      }
    },
    [authHeaders, handleUnauthorized]
  );

  const runAiExplanation = useCallback(
    async (question?: string) => {
      if (!gaReport && !gscReport) return;
      setLoadingAi(true);
      setAiError('');
      const trimmedQ = question?.trim() || '';
      if (trimmedQ) setLastQuestion(trimmedQ);
      try {
        const context = buildAiAnalysisContext(gaReport, gscReport, range);
        const r = await fetch('/api/google/insights/explain', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            context,
            lang,
            question: trimmedQ || undefined,
          }),
        });
        const json = await r.json().catch(() => ({}));
        if (!r.ok) {
          throw extractApiError(json, `AI explanation failed (HTTP ${r.status}).`, r.status);
        }
        const parsed = (json as { analysis?: GoogleAiExplanation }).analysis;
        if (!parsed) {
          throw new Error(t(lang, 'AI বিশ্লেষণ খালি এসেছে। আবার চেষ্টা করুন।', 'AI returned an empty analysis. Please retry.'));
        }
        setAiAnalysis(parsed);
        if (trimmedQ) setQuestionInput('');
      } catch (err) {
        setAiError(err instanceof Error ? err.message : String(err));
      } finally {
        setLoadingAi(false);
      }
    },
    [gaReport, gscReport, lang, range]
  );

  useEffect(() => {
    if (token) {
      void fetchAccountResources(token);
    }
  }, [token, fetchAccountResources]);

  useEffect(() => {
    if (token && selectedPropertyId) {
      void fetchGaReport(token, selectedPropertyId, range);
    }
  }, [token, selectedPropertyId, range, fetchGaReport]);

  useEffect(() => {
    if (token && selectedSiteUrl) {
      void fetchGscReport(token, selectedSiteUrl, range);
    }
  }, [token, selectedSiteUrl, range, fetchGscReport]);

  // Reset AI analysis only when user actively switches property/site/range (not on initial DB restore)
  useEffect(() => {
    const currentKey = `${selectedPropertyId}|${selectedSiteUrl}|${range}`;
    if (restoredAiKeyRef.current && restoredAiKeyRef.current === currentKey) {
      restoredAiKeyRef.current = '';
      return;
    }
    if (!token) return;
    autoAnalyzedKeyRef.current = '';
    setAiAnalysis(null);
    setAiError('');
    setLastQuestion('');
  }, [selectedPropertyId, selectedSiteUrl, range, token]);

  // Auto-generate AI explanation once per loaded report set
  useEffect(() => {
    if (!token || loadingGa || loadingGsc || loadingAi) return;
    if (!gaReport && !gscReport) return;
    const key = `${selectedPropertyId}|${selectedSiteUrl}|${range}|${lang}`;
    if (autoAnalyzedKeyRef.current === key) return;
    autoAnalyzedKeyRef.current = key;
    void runAiExplanation();
  }, [token, gaReport, gscReport, loadingGa, loadingGsc, loadingAi, selectedPropertyId, selectedSiteUrl, range, lang, runAiExplanation]);

  const handleConnect = async () => {
    setConnecting(true);
    setAuthError('');
    try {
      const result = await connectGoogleInsightsAccount(hintEmail);
      setToken(result.accessToken);
      setConnectedEmail(result.email || hintEmail || '');
    } catch (err) {
      const code =
        err && typeof err === 'object' && 'code' in err ? String((err as { code?: unknown }).code) : '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setAuthError(
          t(lang, 'Google পপ-আপটি বন্ধ হয়ে গেছে। অনুগ্রহ করে আবার চেষ্টা করুন।', 'Google sign-in popup was closed before completing. Please try again.')
        );
      } else if (code === 'auth/popup-blocked') {
        setAuthError(
          t(
            lang,
            'ব্রাউজার পপ-আপ ব্লক করেছে। পপ-আপ অনুমতি দিয়ে আবার চেষ্টা করুন।',
            'Your browser blocked the Google sign-in popup. Please allow popups and try again.'
          )
        );
      } else {
        setAuthError(err instanceof Error ? err.message : String(err));
      }
    } finally {
      setConnecting(false);
    }
  };

  const handleDisconnect = () => {
    clearCachedGoogleAccessToken();
    setToken(null);
    setConnectedEmail(null);
    setProperties([]);
    setSites([]);
    setSelectedPropertyId('');
    setSelectedSiteUrl('');
    setGaReport(null);
    setGscReport(null);
    setAiAnalysis(null);
    setGaError(null);
    setGscError(null);
    setAiError('');
    setAuthError('');
  };

  const handleRefreshAll = () => {
    if (!token) return;
    if (!properties.length && !sites.length) {
      void fetchAccountResources(token);
      return;
    }
    autoAnalyzedKeyRef.current = '';
    if (selectedPropertyId) void fetchGaReport(token, selectedPropertyId, range);
    if (selectedSiteUrl) void fetchGscReport(token, selectedSiteUrl, range);
  };

  const lowCtrQueries = useMemo(
    () => (gscReport ? findLowCtrOpportunities(gscReport.queries) : []),
    [gscReport]
  );

  const visibleQueries = useMemo(() => {
    const base = lowCtrOnly ? lowCtrQueries : gscReport?.queries || [];
    const needle = queryFilter.trim().toLowerCase();
    if (!needle) return base;
    return base.filter((row) => row.key.toLowerCase().includes(needle));
  }, [gscReport, lowCtrOnly, lowCtrQueries, queryFilter]);

  const statusColors = (status?: GoogleAiExplanation['statusLabel']) => {
    if (status === 'Strong') return 'bg-[#e6f4ea] text-[#137333] border-[#b7e1cd]';
    if (status === 'Critical') return 'bg-[#fce8e6] text-[#c5221f] border-[#f6aea9]';
    return 'bg-[#fef7e0] text-[#b06000] border-[#f6c85f]';
  };

  const priorityColors = (priority: 'High' | 'Medium' | 'Low') => {
    if (priority === 'High') return 'bg-[#fce8e6] text-[#c5221f]';
    if (priority === 'Medium') return 'bg-[#fef7e0] text-[#b06000]';
    return 'bg-[#e8f0fe] text-[#0b57d0]';
  };

  const renderSectionSwitcher = () => (
    <div className="flex flex-wrap items-center gap-2">
      {(
        [
          { id: 'google_data', bn: 'GA4 ও Search Console', en: 'GA4 & Search Console', icon: BarChart3 },
          { id: 'seo_tools', bn: 'SEO অডিট, স্পিড ও কীওয়ার্ড', en: 'SEO Audit & Speed', icon: Gauge },
          { id: 'growth', bn: 'সাপ্তাহিক গ্রোথ ও ড্রপ অ্যালার্ট', en: 'Growth & Drop Alerts', icon: TrendingUp },
        ] as const
      ).map((item) => {
        const Icon = item.icon;
        const active = section === item.id;
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => setSection(item.id)}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-full text-xs sm:text-sm font-medium transition-colors whitespace-nowrap ${
              active
                ? 'bg-[#0b57d0] text-white'
                : 'bg-white border border-[#e0e3e7] text-[#444746] hover:bg-[#eef2f8]'
            }`}
          >
            <Icon className="w-4 h-4" />
            {lang === 'bn' ? item.bn : item.en}
          </button>
        );
      })}
    </div>
  );

  const hasSavedGoogleData = Boolean(
    gaReport || gscReport || properties.length > 0 || sites.length > 0 || aiAnalysis
  );

  // Disconnected state with NO saved DB snapshot: clean Google Connect Screen
  if (!token && !hasSavedGoogleData) {
    return (
      <div className="space-y-6">
        {renderSectionSwitcher()}

        {section === 'seo_tools' && (
          <SeoToolsPanel
            lang={lang}
            ownerId={ownerId}
            isSandbox={isSandbox}
            canPersist={canPersist}
            token={null}
            selectedSiteUrl={selectedSiteUrl}
            gscReport={gscReport}
            products={products}
            businessName={businessName}
          />
        )}

        {section === 'growth' && (
          <GrowthIntelligencePanel
            lang={lang}
            ownerId={ownerId}
            isSandbox={isSandbox}
            canPersist={canPersist}
            businessName={businessName}
            orders={orders}
            products={products}
            gaReport={gaReport}
            gscReport={gscReport}
          />
        )}

        {section === 'google_data' && (
        <div className="bg-white border border-[#e0e3e7] rounded-3xl p-6 sm:p-10 max-w-3xl mx-auto">
          <div className="flex flex-col items-center text-center space-y-5">
            <div className="w-14 h-14 rounded-2xl bg-[#eef2f8] text-[#0b57d0] flex items-center justify-center">
              <BarChart3 className="w-7 h-7" />
            </div>

            <div className="space-y-2 max-w-xl">
              <h2 className="text-xl sm:text-2xl font-semibold text-[#1f1f1f] tracking-tight">
                {t(
                  lang,
                  'Google Analytics ও Search Console সংযুক্ত করুন',
                  'Connect Google Analytics & Search Console'
                )}
              </h2>
              <p className="text-sm text-[#444746] leading-relaxed">
                {t(
                  lang,
                  `${businessName ? `${businessName}-এর ` : ''}আপনার Google অ্যাকাউন্ট দিয়ে লাইভ ভিজিটর, ট্রাফিক সোর্স, সার্চ ক্লিক, র‍্যাঙ্কিং এবং AI ভিত্তিক সহজ ব্যাখ্যা ও সমাধান দেখুন।`,
                  `Authorize your Google account${businessName ? ` for ${businessName}` : ''} to view live visitor traffic, Google Search rankings, and plain-language AI explanations with fast action steps.`
                )}
              </p>
            </div>

            {hintEmail && (
              <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-[#f3f6fc] border border-[#e0e3e7] text-xs text-[#444746]">
                <ShieldCheck className="w-4 h-4 text-[#0b57d0]" />
                <span>
                  {t(lang, 'নির্ধারিত অ্যাডমিন ইমেইল:', 'Admin email hint:')}{' '}
                  <strong className="text-[#1f1f1f] font-medium">{hintEmail}</strong>
                </span>
              </div>
            )}

            <button
              type="button"
              onClick={() => void handleConnect()}
              disabled={connecting}
              className="gsi-material-button inline-flex items-center justify-center gap-3 px-6 py-3 rounded-full bg-white border border-[#747775] hover:bg-[#f8f9fa] hover:shadow-sm text-[14px] font-medium text-[#1f1f1f] transition-all cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed min-w-[260px]"
            >
              {connecting ? (
                <Loader2 className="w-5 h-5 animate-spin text-[#0b57d0]" />
              ) : (
                <GoogleLogoSvg />
              )}
              <span>
                {connecting
                  ? t(lang, 'Google সংযুক্ত হচ্ছে...', 'Connecting to Google...')
                  : t(lang, 'Sign in with Google', 'Sign in with Google')}
              </span>
            </button>

            {authError && (
              <div className="w-full max-w-lg px-4 py-3 rounded-2xl bg-[#fce8e6] border border-[#f6aea9] text-xs text-[#c5221f] flex items-start gap-2 text-left">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{authError}</span>
              </div>
            )}

            <div className="w-full grid grid-cols-1 sm:grid-cols-3 gap-3 pt-4 border-t border-[#eef0f2] text-left">
              <div className="p-4 rounded-2xl bg-[#f8f9fa] space-y-1.5">
                <Users className="w-4 h-4 text-[#0b57d0]" />
                <p className="text-xs font-semibold text-[#1f1f1f]">
                  {t(lang, 'Google Analytics (GA4)', 'Google Analytics (GA4)')}
                </p>
                <p className="text-[11px] text-[#5f6368] leading-relaxed">
                  {t(
                    lang,
                    'অ্যাক্টিভ ইউজার, সেশন, বাউন্স রেট, টপ পেজ, ডিভাইস ও ট্রাফিক সোর্স।',
                    'Active users, sessions, bounce rate, top pages, devices, and traffic channels.'
                  )}
                </p>
              </div>
              <div className="p-4 rounded-2xl bg-[#f8f9fa] space-y-1.5">
                <Search className="w-4 h-4 text-[#0b57d0]" />
                <p className="text-xs font-semibold text-[#1f1f1f]">
                  {t(lang, 'Search Console (SEO)', 'Search Console (SEO)')}
                </p>
                <p className="text-[11px] text-[#5f6368] leading-relaxed">
                  {t(
                    lang,
                    'ক্লিক, ইম্প্রেশন, CTR, গড় পজিশন, সার্চ কুয়েরি ও Low-CTR সুযোগ।',
                    'Clicks, impressions, CTR, average position, top queries, and low-CTR quick wins.'
                  )}
                </p>
              </div>
              <div className="p-4 rounded-2xl bg-[#f8f9fa] space-y-1.5">
                <Sparkles className="w-4 h-4 text-[#0b57d0]" />
                <p className="text-xs font-semibold text-[#1f1f1f]">
                  {t(lang, 'AI ব্যাখ্যা ও সমাধান', 'AI Analyst & Fixes')}
                </p>
                <p className="text-[11px] text-[#5f6368] leading-relaxed">
                  {t(
                    lang,
                    'হেলথ স্কোর, সমস্যা চিহ্নিতকরণ, দ্রুত সমাধান ও ফলো-আপ প্রশ্নোত্তর।',
                    'Health score, plain-language diagnosis, prioritized fixes, and Q&A.'
                  )}
                </p>
              </div>
            </div>

            <p className="text-[11px] text-[#5f6368]">
              {t(
                lang,
                'শুধুমাত্র Read-only অনুমতি নেওয়া হয়। আপনার অ্যাক্সেস টোকেন কখনো ডাটাবেস বা ব্রাউজার স্টোরেজে সেভ করা হয় না।',
                'Read-only access only. Your Google access token stays strictly in memory and is never saved to storage or the database.'
              )}
            </p>
          </div>
        </div>
        )}
      </div>
    );
  }

  const aiQuickPrompts =
    lang === 'bn'
      ? [
          'বাউন্স রেট কেন বেশি এবং কীভাবে কমাবো?',
          'কোন পেজ বা কীওয়ার্ডে আগে কাজ করা উচিত?',
          'অর্গানিক ট্রাফিক দ্রুত বাড়ানোর ৩টি কাজ কী?',
        ]
      : [
          'Why is bounce rate high and how do I lower it?',
          'Which page or keyword should I optimize first?',
          'What are the top 3 steps to grow organic clicks?',
        ];

  const renderApiErrorBanner = (
    title: string,
    err: { message: string; status?: number }
  ) => (
    <div className="px-4 py-3 rounded-2xl bg-[#fce8e6] border border-[#f6aea9] text-xs text-[#c5221f] space-y-1">
      <div className="flex items-start gap-2">
        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
        <div className="min-w-0 space-y-1">
          <p className="font-semibold">{title}</p>
          <p className="break-words">{err.message}</p>
          {err.status === 403 && (
            <p className="text-[#8c1d18]">
              {t(
                lang,
                'টিপস: Google Cloud Console-এ Google Analytics Admin API, Google Analytics Data API এবং Google Search Console API চালু আছে কিনা এবং এই ইমেইলে প্রোপার্টি অ্যাক্সেস আছে কিনা নিশ্চিত করুন।',
                'Tip: Confirm that Google Analytics Admin API, Analytics Data API, and Search Console API are enabled in your Google Cloud project (elated-rune-c3zd3), and that this Google account has access to the property/site.'
              )}
            </p>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <div className="space-y-6">
      {renderSectionSwitcher()}

      {section === 'seo_tools' && (
        <SeoToolsPanel
          lang={lang}
          ownerId={ownerId}
          isSandbox={isSandbox}
          canPersist={canPersist}
          token={token}
          selectedSiteUrl={selectedSiteUrl}
          gscReport={gscReport}
          products={products}
          businessName={businessName}
        />
      )}

      {section === 'growth' && (
        <GrowthIntelligencePanel
          lang={lang}
          ownerId={ownerId}
          isSandbox={isSandbox}
          canPersist={canPersist}
          businessName={businessName}
          orders={orders}
          products={products}
          gaReport={gaReport}
          gscReport={gscReport}
        />
      )}

      {section === 'google_data' && (
      <>
      {/* Top Connected / Saved Toolbar */}
      <div className="bg-white border border-[#e0e3e7] rounded-3xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <span
              className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-medium ${
                token ? 'bg-[#e6f4ea] text-[#137333]' : 'bg-[#fef7e0] text-[#b06000]'
              }`}
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span className="truncate max-w-[240px]">
                {token
                  ? connectedEmail || hintEmail || t(lang, 'Google সংযুক্ত', 'Google Connected')
                  : t(
                      lang,
                      `সংরক্ষিত ডাটা (${connectedEmail || hintEmail || 'Google'})`,
                      `Saved DB Snapshot (${connectedEmail || hintEmail || 'Google'})`
                    )}
              </span>
            </span>

            {(savingDb || savedAt) && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#f3f6fc] text-[#444746] text-[11px] font-medium">
                <CheckCircle2 className="w-3 h-3 text-[#137333]" />
                {savingDb
                  ? t(lang, 'DB-তে সংরক্ষণ হচ্ছে...', 'Saving to DB...')
                  : t(lang, 'DB-তে সংরক্ষিত', 'Saved to DB')}
              </span>
            )}

            {token ? (
              <button
                type="button"
                onClick={handleRefreshAll}
                disabled={loadingLists || loadingGa || loadingGsc}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-[#c4c7c5] text-xs font-medium text-[#1f1f1f] hover:bg-[#f3f6fc] disabled:opacity-50"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${loadingLists || loadingGa || loadingGsc ? 'animate-spin' : ''}`}
                />
                {t(lang, 'রিফ্রেশ', 'Refresh')}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void handleConnect()}
                disabled={connecting}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#0b57d0] text-white text-xs font-medium hover:bg-[#0842a0] disabled:opacity-50"
              >
                <GoogleLogoSvg />
                {connecting
                  ? t(lang, 'কানেক্ট হচ্ছে...', 'Connecting...')
                  : t(lang, 'লাইভ রিফ্রেশ করতে কানেক্ট করুন', 'Reconnect to Refresh Live')}
              </button>
            )}

            {token && (
              <button
                type="button"
                onClick={() => void handleConnect()}
                disabled={connecting}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-[#c4c7c5] text-xs font-medium text-[#0b57d0] hover:bg-[#e8f0fe] disabled:opacity-50"
              >
                <GoogleLogoSvg />
                {t(lang, 'অ্যাকাউন্ট পরিবর্তন', 'Switch Account')}
              </button>
            )}

            <button
              type="button"
              onClick={handleDisconnect}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-[#c4c7c5] text-xs font-medium text-[#444746] hover:bg-[#fce8e6] hover:text-[#c5221f] hover:border-[#f6aea9]"
            >
              <LogOut className="w-3.5 h-3.5" />
              {t(lang, 'সংযোগ ও সংরক্ষিত ডাটা মুছুন', 'Disconnect & Clear')}
            </button>
          </div>

          {/* Date Range Segmented Control */}
          <div
            className="inline-flex items-center p-1 rounded-full bg-[#eef2f8] border border-[#e0e3e7] self-start lg:self-auto"
            role="group"
            aria-label="Date range"
          >
            {DATE_RANGES.map((dr) => (
              <button
                key={dr.id}
                type="button"
                onClick={() => setRange(dr.id)}
                className={`px-3.5 py-1.5 rounded-full text-xs font-medium transition-colors whitespace-nowrap ${
                  range === dr.id
                    ? 'bg-white text-[#0b57d0] shadow-xs'
                    : 'text-[#444746] hover:text-[#1f1f1f]'
                }`}
              >
                {lang === 'bn' ? dr.bn : dr.en}
              </button>
            ))}
          </div>
        </div>

        {(authError || dbError) && (
          <div className="space-y-1.5">
            {authError && (
              <p className="text-xs text-[#b06000] bg-[#fef7e0] px-3.5 py-2 rounded-xl border border-[#f6c85f]">
                {authError}
              </p>
            )}
            {dbError && (
              <p className="text-xs text-[#b3261e] bg-[#fce8e6] px-3.5 py-2 rounded-xl border border-[#f6aea9]">
                {dbError}
              </p>
            )}
          </div>
        )}

        {/* Property & Site Selectors */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-3 border-t border-[#eef0f2]">
          <div className="space-y-1">
            <label className="text-[11px] font-medium text-[#5f6368] flex items-center gap-1.5">
              <BarChart3 className="w-3.5 h-3.5 text-[#0b57d0]" />
              {t(lang, 'Google Analytics (GA4) প্রোপার্টি', 'Google Analytics (GA4) Property')}
            </label>
            {loadingLists ? (
              <SkeletonBlock className="h-10" />
            ) : properties.length > 0 ? (
              <select
                value={selectedPropertyId}
                onChange={(e) => setSelectedPropertyId(e.target.value)}
                className="w-full h-10 px-3 rounded-xl border border-[#c4c7c5] bg-white text-sm text-[#1f1f1f] focus:outline-none focus:ring-2 focus:ring-[#0b57d0]"
              >
                {properties.map((p) => (
                  <option key={p.propertyId} value={p.propertyId}>
                    {p.displayName} ({p.accountName})
                  </option>
                ))}
              </select>
            ) : (
              <div className="h-10 px-3 rounded-xl border border-dashed border-[#c4c7c5] bg-[#f8f9fa] flex items-center text-xs text-[#5f6368]">
                {t(
                  lang,
                  'এই Google অ্যাকাউন্টে কোনো GA4 প্রোপার্টি পাওয়া যায়নি।',
                  'No GA4 properties found for this Google account.'
                )}
              </div>
            )}
          </div>

          <div className="space-y-1">
            <label className="text-[11px] font-medium text-[#5f6368] flex items-center gap-1.5">
              <Globe className="w-3.5 h-3.5 text-[#0b57d0]" />
              {t(lang, 'Search Console ভেরিফায়েড সাইট', 'Search Console Verified Site')}
            </label>
            {loadingLists ? (
              <SkeletonBlock className="h-10" />
            ) : sites.length > 0 ? (
              <select
                value={selectedSiteUrl}
                onChange={(e) => setSelectedSiteUrl(e.target.value)}
                className="w-full h-10 px-3 rounded-xl border border-[#c4c7c5] bg-white text-sm text-[#1f1f1f] focus:outline-none focus:ring-2 focus:ring-[#0b57d0]"
              >
                {sites.map((s) => (
                  <option key={s.siteUrl} value={s.siteUrl}>
                    {s.siteUrl}
                  </option>
                ))}
              </select>
            ) : (
              <div className="h-10 px-3 rounded-xl border border-dashed border-[#c4c7c5] bg-[#f8f9fa] flex items-center text-xs text-[#5f6368]">
                {t(
                  lang,
                  'এই Google অ্যাকাউন্টে কোনো ভেরিফায়েড Search Console সাইট নেই।',
                  'No verified Search Console sites found for this account.'
                )}
              </div>
            )}
          </div>
        </div>

        {(gaError || gscError) && (
          <div className="space-y-2">
            {gaError &&
              renderApiErrorBanner(
                t(lang, 'Google Analytics (GA4) ত্রুটি', 'Google Analytics (GA4) Error'),
                gaError
              )}
            {gscError &&
              renderApiErrorBanner(
                t(lang, 'Search Console ত্রুটি', 'Search Console Error'),
                gscError
              )}
          </div>
        )}
      </div>

      {/* Sub-navigation tabs */}
      <div className="flex flex-wrap items-center gap-2">
        {(
          [
            { id: 'overview', bn: 'ওভারভিউ ও AI বিশ্লেষণ', en: 'Overview & AI', icon: Sparkles },
            { id: 'analytics', bn: 'Google Analytics (GA4)', en: 'Google Analytics (GA4)', icon: BarChart3 },
            { id: 'search_console', bn: 'Search Console (SEO)', en: 'Search Console (SEO)', icon: Search },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = subTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-full text-xs sm:text-sm font-medium transition-colors whitespace-nowrap ${
                active
                  ? 'bg-[#0b57d0] text-white'
                  : 'bg-white border border-[#e0e3e7] text-[#444746] hover:bg-[#eef2f8]'
              }`}
            >
              <Icon className="w-4 h-4" />
              {lang === 'bn' ? tab.bn : tab.en}
            </button>
          );
        })}
      </div>

      {/* OVERVIEW & AI TAB */}
      {subTab === 'overview' && (
        <div className="space-y-6">
          {/* AI Analyst Card */}
          <div className="bg-white border border-[#e0e3e7] rounded-3xl p-5 sm:p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="w-10 h-10 rounded-2xl bg-[#d3e3fd] text-[#0b57d0] flex items-center justify-center shrink-0">
                  <Sparkles className="w-5 h-5" />
                </span>
                <div>
                  <h3 className="text-base font-semibold text-[#1f1f1f]">
                    {t(lang, 'AI অবস্থা বিশ্লেষক ও দ্রুত সমাধান', 'AI Situation Analyst & Quick Solutions')}
                  </h3>
                  <p className="text-xs text-[#5f6368]">
                    {t(
                      lang,
                      'আপনার লাইভ GA4 ও Search Console ডাটা বিশ্লেষণ করে সহজ ভাষায় সমস্যা ও সমাধান।',
                      'Plain-language diagnostics and prioritized actions grounded strictly in your live GA4 and Search Console data.'
                    )}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => void runAiExplanation()}
                disabled={loadingAi || (!gaReport && !gscReport)}
                className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-full bg-[#0b57d0] text-white text-xs sm:text-sm font-medium hover:bg-[#0842a0] disabled:opacity-50 whitespace-nowrap self-start sm:self-auto"
              >
                {loadingAi ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Sparkles className="w-4 h-4" />
                )}
                {t(lang, 'AI দিয়ে ব্যাখ্যা করুন', 'Explain My Data with AI')}
              </button>
            </div>

            {aiError && (
              <div className="px-4 py-3 rounded-2xl bg-[#fce8e6] border border-[#f6aea9] text-xs text-[#c5221f] flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{aiError}</span>
              </div>
            )}

            {loadingAi && !aiAnalysis && (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <SkeletonBlock className="h-28" />
                <SkeletonBlock className="h-28 md:col-span-2" />
              </div>
            )}

            {!loadingAi && !aiAnalysis && !aiError && (
              <div className="px-5 py-6 rounded-2xl bg-[#f8f9fa] border border-dashed border-[#c4c7c5] text-center text-xs text-[#5f6368]">
                {!gaReport && !gscReport
                  ? t(
                      lang,
                      'উপরে একটি GA4 প্রোপার্টি বা Search Console সাইট নির্বাচন করুন এবং রিপোর্ট লোড হলে AI ব্যাখ্যা তৈরি হবে।',
                      'Select a GA4 property or Search Console site above. Once live metrics load, AI diagnostics will appear here.'
                    )
                  : t(
                      lang,
                      'আপনার লাইভ রিপোর্টের সহজ ব্যাখ্যা ও সমাধান দেখতে "AI দিয়ে ব্যাখ্যা করুন" বাটনে ক্লিক করুন।',
                      'Click "Explain My Data with AI" to generate a diagnostic summary and action plan.'
                    )}
              </div>
            )}

            {aiAnalysis && (
              <div className="space-y-5">
                {/* Score & Executive Summary */}
                <div className="grid grid-cols-1 md:grid-cols-4 gap-4 items-stretch">
                  <div className="rounded-2xl bg-[#f3f6fc] border border-[#d3e3fd] p-5 flex flex-col justify-between gap-2">
                    <p className="text-xs font-medium text-[#444746]">
                      {t(lang, 'সাইট হেলথ স্কোর', 'Health Score')}
                    </p>
                    <div className="flex items-baseline gap-1">
                      <span className="text-4xl font-bold text-[#0b57d0] tabular-nums">
                        {Math.round(aiAnalysis.healthScore || 0)}
                      </span>
                      <span className="text-sm text-[#5f6368]">/100</span>
                    </div>
                    <span
                      className={`inline-flex self-start px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${statusColors(
                        aiAnalysis.statusLabel
                      )}`}
                    >
                      {aiAnalysis.statusLabel}
                    </span>
                  </div>

                  <div className="md:col-span-3 rounded-2xl bg-[#f8f9fa] border border-[#e0e3e7] p-5 space-y-3">
                    <p className="text-sm text-[#1f1f1f] leading-relaxed">
                      {aiAnalysis.executiveSummary}
                    </p>
                    {aiAnalysis.keyFindings.length > 0 && (
                      <ul className="space-y-1.5 pt-2 border-t border-[#e0e3e7]">
                        {aiAnalysis.keyFindings.map((finding, idx) => (
                          <li key={idx} className="text-xs text-[#444746] flex items-start gap-2">
                            <TrendingUp className="w-3.5 h-3.5 text-[#0b57d0] shrink-0 mt-0.5" />
                            <span>{finding}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>

                {/* Direct Q&A Answer */}
                {aiAnalysis.directAnswer && (
                  <div className="rounded-2xl bg-[#eef2f8] border border-[#d3e3fd] p-4 space-y-1.5">
                    <p className="text-[11px] font-semibold text-[#0b57d0] flex items-center gap-1.5">
                      <HelpCircle className="w-3.5 h-3.5" />
                      {lastQuestion
                        ? `${t(lang, 'প্রশ্ন:', 'Question:')} ${lastQuestion}`
                        : t(lang, 'AI উত্তর', 'AI Answer')}
                    </p>
                    <p className="text-sm text-[#1f1f1f] leading-relaxed">{aiAnalysis.directAnswer}</p>
                  </div>
                )}

                {/* Quick Wins */}
                {aiAnalysis.quickWins.length > 0 && (
                  <div className="space-y-3">
                    <h4 className="text-sm font-semibold text-[#1f1f1f] flex items-center gap-2">
                      <Lightbulb className="w-4 h-4 text-[#b06000]" />
                      {t(lang, 'দ্রুত সমাধানের অগ্রাধিকার তালিকা', 'Prioritized Quick Wins')}
                    </h4>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {aiAnalysis.quickWins.map((win, idx) => (
                        <div
                          key={idx}
                          className="rounded-2xl border border-[#e0e3e7] bg-white p-4 space-y-2"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span
                              className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${priorityColors(
                                win.priority
                              )}`}
                            >
                              {win.priority}
                            </span>
                            <span className="text-[11px] font-medium text-[#5f6368]">{win.area}</span>
                          </div>
                          <p className="text-xs font-semibold text-[#1f1f1f]">{win.problem}</p>
                          <p className="text-xs text-[#444746] leading-relaxed">{win.solution}</p>
                          <p className="text-[11px] font-medium text-[#137333] pt-1 border-t border-[#f1f3f4]">
                            {t(lang, 'প্রত্যাশিত ফল:', 'Expected impact:')} {win.expectedImpact}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* SEO Opportunities */}
                {aiAnalysis.seoOpportunities.length > 0 && (
                  <div className="space-y-3">
                    <h4 className="text-sm font-semibold text-[#1f1f1f] flex items-center gap-2">
                      <Target className="w-4 h-4 text-[#0b57d0]" />
                      {t(lang, 'SEO উন্নতির সুযোগ', 'SEO Growth Opportunities')}
                    </h4>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {aiAnalysis.seoOpportunities.map((opp, idx) => (
                        <div
                          key={idx}
                          className="rounded-2xl border border-[#e0e3e7] bg-[#f8f9fa] p-4 space-y-1.5"
                        >
                          <p className="text-xs font-semibold text-[#0b57d0]">“{opp.query}”</p>
                          <p className="text-[11px] text-[#5f6368]">{opp.reason}</p>
                          <p className="text-xs text-[#1f1f1f]">{opp.action}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Follow-up Question Input */}
            {(gaReport || gscReport) && (
              <div className="pt-4 border-t border-[#eef0f2] space-y-3">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!questionInput.trim() || loadingAi) return;
                    void runAiExplanation(questionInput);
                  }}
                  className="flex flex-col sm:flex-row gap-2"
                >
                  <input
                    type="text"
                    value={questionInput}
                    onChange={(e) => setQuestionInput(e.target.value)}
                    placeholder={t(
                      lang,
                      'AI-কে যেকোনো প্রশ্ন করুন (যেমন: কোন পেজটি আগে অপ্টিমাইজ করবো?)',
                      'Ask AI a follow-up question (e.g., Which page should I optimize first?)'
                    )}
                    className="flex-1 h-10 px-4 rounded-full border border-[#c4c7c5] bg-white text-sm text-[#1f1f1f] focus:outline-none focus:ring-2 focus:ring-[#0b57d0]"
                  />
                  <button
                    type="submit"
                    disabled={loadingAi || !questionInput.trim()}
                    className="inline-flex items-center justify-center gap-1.5 px-5 h-10 rounded-full bg-[#1f1f1f] text-white text-xs font-medium hover:bg-[#333] disabled:opacity-50 whitespace-nowrap"
                  >
                    <Send className="w-3.5 h-3.5" />
                    {t(lang, 'জিজ্ঞাসা করুন', 'Ask AI')}
                  </button>
                </form>

                <div className="flex flex-wrap gap-2">
                  {aiQuickPrompts.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      disabled={loadingAi}
                      onClick={() => void runAiExplanation(prompt)}
                      className="px-3 py-1.5 rounded-full bg-[#eef2f8] hover:bg-[#d3e3fd] text-[#041e49] text-[11px] font-medium transition-colors disabled:opacity-50"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Combined Snapshot KPIs */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            <KpiCard
              label={t(lang, 'অ্যাক্টিভ ইউজার (GA4)', 'Active Users (GA4)')}
              value={gaReport ? gaReport.totals.activeUsers.toLocaleString() : '—'}
              hint={gaReport ? `${gaReport.totals.sessions.toLocaleString()} sessions` : undefined}
            />
            <KpiCard
              label={t(lang, 'বাউন্স রেট (GA4)', 'Bounce Rate (GA4)')}
              value={gaReport ? formatPercent(gaReport.totals.bounceRate) : '—'}
              hint={
                gaReport
                  ? `${t(lang, 'গড় সময়', 'Avg time')}: ${formatGaDuration(gaReport.totals.avgSessionDurationSec)}`
                  : undefined
              }
            />
            <KpiCard
              label={t(lang, 'সার্চ ক্লিক (GSC)', 'Search Clicks (GSC)')}
              value={gscReport ? gscReport.totals.clicks.toLocaleString() : '—'}
              hint={gscReport ? `${gscReport.totals.impressions.toLocaleString()} impressions` : undefined}
            />
            <KpiCard
              label={t(lang, 'গড় CTR / পজিশন', 'Avg CTR / Position')}
              value={gscReport ? formatPercent(gscReport.totals.ctr) : '—'}
              hint={
                gscReport
                  ? `${t(lang, 'গড় পজিশন', 'Avg pos')}: ${gscReport.totals.position.toFixed(1)}`
                  : undefined
              }
            />
          </div>
        </div>
      )}

      {/* GOOGLE ANALYTICS TAB */}
      {subTab === 'analytics' && (
        <div className="space-y-6">
          {loadingGa ? (
            <div className="space-y-4">
              <div className="grid grid-cols-2 lg:grid-cols-3 gap-4">
                <SkeletonBlock className="h-24" />
                <SkeletonBlock className="h-24" />
                <SkeletonBlock className="h-24" />
              </div>
              <SkeletonBlock className="h-72" />
            </div>
          ) : !gaReport ? (
            <div className="bg-white border border-dashed border-[#c4c7c5] rounded-3xl p-10 text-center text-sm text-[#5f6368]">
              {t(
                lang,
                'উপরে একটি GA4 প্রোপার্টি নির্বাচন করুন যাতে লাইভ ট্রাফিক রিপোর্ট লোড হয়।',
                'Select a GA4 property above to view live traffic, channels, top pages, and devices.'
              )}
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                <KpiCard
                  label={t(lang, 'অ্যাক্টিভ ইউজার', 'Active Users')}
                  value={gaReport.totals.activeUsers.toLocaleString()}
                />
                <KpiCard
                  label={t(lang, 'সেশন', 'Sessions')}
                  value={gaReport.totals.sessions.toLocaleString()}
                />
                <KpiCard
                  label={t(lang, 'পেজ ভিউ', 'Page Views')}
                  value={gaReport.totals.pageViews.toLocaleString()}
                />
                <KpiCard
                  label={t(lang, 'বাউন্স রেট', 'Bounce Rate')}
                  value={formatPercent(gaReport.totals.bounceRate)}
                />
                <KpiCard
                  label={t(lang, 'গড় সেশন সময়', 'Avg. Duration')}
                  value={formatGaDuration(gaReport.totals.avgSessionDurationSec)}
                />
                <KpiCard
                  label={t(lang, 'কনভার্সন', 'Conversions')}
                  value={gaReport.totals.conversions.toLocaleString()}
                  hint={
                    gaReport.totals.revenue > 0
                      ? `Rev: ${gaReport.totals.revenue.toLocaleString()}`
                      : undefined
                  }
                />
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                {/* Daily Trend */}
                <div className="lg:col-span-2 bg-white border border-[#e0e3e7] rounded-3xl p-5 space-y-3">
                  <h3 className="text-sm font-semibold text-[#1f1f1f]">
                    {t(lang, 'দৈনিক ইউজার ও সেশন ট্রেন্ড', 'Daily Users & Sessions')}
                  </h3>
                  <div className="h-64 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={gaReport.daily} margin={{ top: 8, right: 22, left: -10, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#eef0f2" />
                        <XAxis
                          dataKey="label"
                          tick={{ fontSize: 11, fill: '#5f6368' }}
                          interval="preserveStartEnd"
                          minTickGap={24}
                        />
                        <YAxis tick={{ fontSize: 11, fill: '#5f6368' }} />
                        <Tooltip />
                        <Area
                          type="monotone"
                          dataKey="sessions"
                          name="Sessions"
                          stroke="#0b57d0"
                          fill="#d3e3fd"
                          strokeWidth={2}
                          isAnimationActive={false}
                        />
                        <Area
                          type="monotone"
                          dataKey="activeUsers"
                          name="Active Users"
                          stroke="#137333"
                          fill="#e6f4ea"
                          strokeWidth={2}
                          isAnimationActive={false}
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                {/* Channels Bar Chart */}
                <div className="bg-white border border-[#e0e3e7] rounded-3xl p-5 space-y-3">
                  <h3 className="text-sm font-semibold text-[#1f1f1f]">
                    {t(lang, 'ট্রাফিক চ্যানেল', 'Traffic Channels')}
                  </h3>
                  <div className="h-64 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={gaReport.channels.slice(0, 6)}
                        layout="vertical"
                        margin={{ top: 4, right: 22, left: 10, bottom: 0 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke="#eef0f2" />
                        <XAxis type="number" tick={{ fontSize: 11, fill: '#5f6368' }} />
                        <YAxis
                          type="category"
                          dataKey="name"
                          width={96}
                          tick={{ fontSize: 11, fill: '#1f1f1f' }}
                        />
                        <Tooltip />
                        <Bar
                          dataKey="sessions"
                          name="Sessions"
                          fill="#0b57d0"
                          radius={[0, 8, 8, 0]}
                          isAnimationActive={false}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>

              {/* Top Pages + Devices & Countries */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                <div className="lg:col-span-2 bg-white border border-[#e0e3e7] rounded-3xl p-5 space-y-3 overflow-hidden">
                  <h3 className="text-sm font-semibold text-[#1f1f1f]">
                    {t(lang, 'সবচেয়ে দেখা পেজসমূহ', 'Top Pages')}
                  </h3>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs text-left">
                      <thead>
                        <tr className="border-b border-[#e0e3e7] text-[#5f6368]">
                          <th className="py-2 pr-3 font-medium">{t(lang, 'পেজ পাথ', 'Page Path')}</th>
                          <th className="py-2 px-2 font-medium text-right">{t(lang, 'ভিউ', 'Views')}</th>
                          <th className="py-2 px-2 font-medium text-right">{t(lang, 'ইউজার', 'Users')}</th>
                          <th className="py-2 pl-2 font-medium text-right">{t(lang, 'গড় সময়', 'Avg Time')}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#f1f3f4]">
                        {gaReport.topPages.map((p) => (
                          <tr key={p.name}>
                            <td className="py-2.5 pr-3 font-mono text-[11px] text-[#1f1f1f] max-w-[280px] truncate">
                              {p.name}
                            </td>
                            <td className="py-2.5 px-2 text-right tabular-nums">{p.pageViews.toLocaleString()}</td>
                            <td className="py-2.5 px-2 text-right tabular-nums">{p.activeUsers.toLocaleString()}</td>
                            <td className="py-2.5 pl-2 text-right tabular-nums text-[#5f6368]">
                              {formatGaDuration(p.avgDurationSec)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="space-y-5">
                  <div className="bg-white border border-[#e0e3e7] rounded-3xl p-5 space-y-3">
                    <h3 className="text-sm font-semibold text-[#1f1f1f]">
                      {t(lang, 'ডিভাইস', 'Devices')}
                    </h3>
                    <div className="space-y-2">
                      {gaReport.devices.map((d) => (
                        <div key={d.name} className="flex items-center justify-between text-xs">
                          <span className="capitalize text-[#1f1f1f]">{d.name}</span>
                          <span className="tabular-nums font-medium text-[#0b57d0]">
                            {d.sessions.toLocaleString()} sessions
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="bg-white border border-[#e0e3e7] rounded-3xl p-5 space-y-3">
                    <h3 className="text-sm font-semibold text-[#1f1f1f]">
                      {t(lang, 'শীর্ষ দেশসমূহ', 'Top Countries')}
                    </h3>
                    <div className="space-y-2">
                      {gaReport.countries.slice(0, 6).map((c) => (
                        <div key={c.name} className="flex items-center justify-between text-xs">
                          <span className="text-[#1f1f1f] truncate pr-2">{c.name}</span>
                          <span className="tabular-nums font-medium text-[#444746]">
                            {c.activeUsers.toLocaleString()}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* SEARCH CONSOLE TAB */}
      {subTab === 'search_console' && (
        <div className="space-y-6">
          {loadingGsc ? (
            <div className="space-y-4">
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <SkeletonBlock className="h-24" />
                <SkeletonBlock className="h-24" />
                <SkeletonBlock className="h-24" />
                <SkeletonBlock className="h-24" />
              </div>
              <SkeletonBlock className="h-72" />
            </div>
          ) : !gscReport ? (
            <div className="bg-white border border-dashed border-[#c4c7c5] rounded-3xl p-10 text-center text-sm text-[#5f6368]">
              {t(
                lang,
                'উপরে একটি ভেরিফায়েড Search Console সাইট নির্বাচন করুন।',
                'Select a verified Search Console site above to view clicks, impressions, queries, and SEO quick wins.'
              )}
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
                <KpiCard
                  label={t(lang, 'মোট ক্লিক', 'Total Clicks')}
                  value={gscReport.totals.clicks.toLocaleString()}
                />
                <KpiCard
                  label={t(lang, 'মোট ইম্প্রেশন', 'Impressions')}
                  value={gscReport.totals.impressions.toLocaleString()}
                />
                <KpiCard
                  label={t(lang, 'গড় CTR', 'Avg. CTR')}
                  value={formatPercent(gscReport.totals.ctr)}
                />
                <KpiCard
                  label={t(lang, 'গড় পজিশন', 'Avg. Position')}
                  value={gscReport.totals.position.toFixed(1)}
                  hint={t(lang, 'কম সংখ্যা মানে ভালো র‍্যাঙ্ক', 'Lower is better')}
                />
              </div>

              {/* Clicks vs Impressions ComposedChart */}
              <div className="bg-white border border-[#e0e3e7] rounded-3xl p-5 space-y-3">
                <h3 className="text-sm font-semibold text-[#1f1f1f]">
                  {t(lang, 'ক্লিক বনাম ইম্প্রেশন ট্রেন্ড', 'Clicks vs Impressions')}
                </h3>
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={gscReport.daily} margin={{ top: 8, right: 22, left: -10, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#eef0f2" />
                      <XAxis
                        dataKey="label"
                        tick={{ fontSize: 11, fill: '#5f6368' }}
                        interval="preserveStartEnd"
                        minTickGap={24}
                      />
                      <YAxis yAxisId="left" tick={{ fontSize: 11, fill: '#0b57d0' }} />
                      <YAxis yAxisId="right" orientation="right" tick={{ fontSize: 11, fill: '#5f6368' }} />
                      <Tooltip />
                      <Bar
                        yAxisId="left"
                        dataKey="clicks"
                        name="Clicks"
                        fill="#0b57d0"
                        radius={[4, 4, 0, 0]}
                        isAnimationActive={false}
                      />
                      <Line
                        yAxisId="right"
                        type="monotone"
                        dataKey="impressions"
                        name="Impressions"
                        stroke="#b06000"
                        strokeWidth={2}
                        dot={false}
                        isAnimationActive={false}
                      />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* Search Queries Table with Low-CTR toggle */}
              <div className="bg-white border border-[#e0e3e7] rounded-3xl p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-semibold text-[#1f1f1f]">
                      {t(lang, 'শীর্ষ সার্চ কুয়েরি', 'Top Search Queries')}
                    </h3>
                    <p className="text-[11px] text-[#5f6368]">
                      {t(
                        lang,
                        `${lowCtrQueries.length}টি Low-CTR সুযোগ পাওয়া গেছে (হাই ইম্প্রেশন, কম ক্লিক)।`,
                        `${lowCtrQueries.length} low-CTR quick-win opportunities detected (high impressions, low clicks).`
                      )}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      value={queryFilter}
                      onChange={(e) => setQueryFilter(e.target.value)}
                      placeholder={t(lang, 'কীওয়ার্ড খুঁজুন...', 'Search queries...')}
                      className="h-9 px-3.5 rounded-full border border-[#c4c7c5] text-xs bg-white focus:outline-none focus:ring-2 focus:ring-[#0b57d0]"
                    />
                    <button
                      type="button"
                      onClick={() => setLowCtrOnly((prev) => !prev)}
                      className={`inline-flex items-center gap-1.5 px-3.5 h-9 rounded-full text-xs font-medium transition-colors whitespace-nowrap ${
                        lowCtrOnly
                          ? 'bg-[#fef7e0] text-[#b06000] border border-[#f6c85f]'
                          : 'bg-[#eef2f8] text-[#041e49] border border-transparent hover:bg-[#d3e3fd]'
                      }`}
                    >
                      <Target className="w-3.5 h-3.5" />
                      {t(lang, 'Low-CTR দ্রুত সুযোগ', 'Low-CTR Quick Wins')} ({lowCtrQueries.length})
                    </button>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead>
                      <tr className="border-b border-[#e0e3e7] text-[#5f6368]">
                        <th className="py-2 pr-3 font-medium">{t(lang, 'কীওয়ার্ড', 'Query')}</th>
                        <th className="py-2 px-2 font-medium text-right">{t(lang, 'ক্লিক', 'Clicks')}</th>
                        <th className="py-2 px-2 font-medium text-right">{t(lang, 'ইম্প্রেশন', 'Impressions')}</th>
                        <th className="py-2 px-2 font-medium text-right">CTR</th>
                        <th className="py-2 pl-2 font-medium text-right">{t(lang, 'পজিশন', 'Position')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#f1f3f4]">
                      {visibleQueries.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="py-6 text-center text-[#5f6368]">
                            {t(lang, 'কোনো মিল পাওয়া যায়নি।', 'No matching search queries found.')}
                          </td>
                        </tr>
                      ) : (
                        visibleQueries.map((q) => (
                          <tr key={q.key}>
                            <td className="py-2.5 pr-3 font-medium text-[#1f1f1f]">{q.key}</td>
                            <td className="py-2.5 px-2 text-right tabular-nums">{q.clicks.toLocaleString()}</td>
                            <td className="py-2.5 px-2 text-right tabular-nums">{q.impressions.toLocaleString()}</td>
                            <td className="py-2.5 px-2 text-right tabular-nums">{formatPercent(q.ctr)}</td>
                            <td className="py-2.5 pl-2 text-right tabular-nums text-[#5f6368]">
                              {q.position.toFixed(1)}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Landing Pages + Devices & Countries */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                <div className="lg:col-span-2 bg-white border border-[#e0e3e7] rounded-3xl p-5 space-y-3 overflow-hidden">
                  <h3 className="text-sm font-semibold text-[#1f1f1f]">
                    {t(lang, 'শীর্ষ ল্যান্ডিং পেজ', 'Top Landing Pages')}
                  </h3>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs text-left">
                      <thead>
                        <tr className="border-b border-[#e0e3e7] text-[#5f6368]">
                          <th className="py-2 pr-3 font-medium">{t(lang, 'পেজ URL', 'Page')}</th>
                          <th className="py-2 px-2 font-medium text-right">{t(lang, 'ক্লিক', 'Clicks')}</th>
                          <th className="py-2 px-2 font-medium text-right">CTR</th>
                          <th className="py-2 pl-2 font-medium text-right">{t(lang, 'পজিশন', 'Pos')}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#f1f3f4]">
                        {gscReport.pages.slice(0, 12).map((p) => (
                          <tr key={p.key}>
                            <td className="py-2.5 pr-3 font-mono text-[11px] text-[#0b57d0] max-w-[300px] truncate">
                              <span className="inline-flex items-center gap-1">
                                <span className="truncate">{p.key}</span>
                                <ArrowUpRight className="w-3 h-3 shrink-0" />
                              </span>
                            </td>
                            <td className="py-2.5 px-2 text-right tabular-nums">{p.clicks.toLocaleString()}</td>
                            <td className="py-2.5 px-2 text-right tabular-nums">{formatPercent(p.ctr)}</td>
                            <td className="py-2.5 pl-2 text-right tabular-nums text-[#5f6368]">
                              {p.position.toFixed(1)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="space-y-5">
                  <div className="bg-white border border-[#e0e3e7] rounded-3xl p-5 space-y-3">
                    <h3 className="text-sm font-semibold text-[#1f1f1f]">
                      {t(lang, 'ডিভাইস', 'Devices')}
                    </h3>
                    <div className="space-y-2">
                      {gscReport.devices.map((d) => (
                        <div key={d.key} className="flex items-center justify-between text-xs">
                          <span className="capitalize text-[#1f1f1f]">{d.key.toLowerCase()}</span>
                          <span className="tabular-nums font-medium text-[#0b57d0]">
                            {d.clicks.toLocaleString()} clicks
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="bg-white border border-[#e0e3e7] rounded-3xl p-5 space-y-3">
                    <h3 className="text-sm font-semibold text-[#1f1f1f]">
                      {t(lang, 'দেশসমূহ', 'Countries')}
                    </h3>
                    <div className="space-y-2">
                      {gscReport.countries.slice(0, 6).map((c) => (
                        <div key={c.key} className="flex items-center justify-between text-xs">
                          <span className="uppercase text-[#1f1f1f]">{c.key}</span>
                          <span className="tabular-nums font-medium text-[#444746]">
                            {c.clicks.toLocaleString()} clicks
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      )}
      </>
      )}
    </div>
  );
}
