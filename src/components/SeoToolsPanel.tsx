import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  Gauge,
  Globe,
  Link2,
  Loader2,
  Monitor,
  Smartphone,
  Sparkles,
  Target,
  Zap,
} from 'lucide-react';
import { t } from '../lib/i18n';
import type { LanguageCode, Product } from '../types';
import { findLowCtrOpportunities, type GscReportData } from '../utils/googleInsights';
import {
  rowsToCsv,
  type AiMetaSuggestionResult,
  type KeywordGapResult,
  type PageSpeedResult,
  type SiteAuditUrlResult,
} from '../utils/seoGrowth';

import { loadTenantAppState, saveTenantAppState } from '../utils/appStatePersistence';

interface SeoToolsPanelProps {
  lang: LanguageCode;
  ownerId?: string;
  isSandbox?: boolean;
  canPersist?: boolean;
  token: string | null;
  selectedSiteUrl: string;
  gscReport: GscReportData | null;
  products: Product[];
  businessName?: string;
}

interface PersistedSeoToolsState {
  psiUrl?: string;
  psiStrategy?: 'mobile' | 'desktop';
  psiResult?: PageSpeedResult | null;
  auditInput?: string;
  auditResults?: SiteAuditUrlResult[];
  metaQuery?: string;
  metaUrl?: string;
  metaResult?: AiMetaSuggestionResult | null;
  nicheInput?: string;
  gapResult?: KeywordGapResult | null;
}

type ToolSubTab = 'pagespeed' | 'audit' | 'meta' | 'keyword_gap';

function scoreTone(score: number): string {
  if (score >= 90) return 'text-[#137333] bg-[#e6f4ea] border-[#b7e1cd]';
  if (score >= 50) return 'text-[#b06000] bg-[#fef7e0] border-[#f6c85f]';
  return 'text-[#c5221f] bg-[#fce8e6] border-[#f6aea9]';
}

function vitalTone(rating: 'good' | 'needs-improvement' | 'poor'): string {
  if (rating === 'good') return 'bg-[#e6f4ea] text-[#137333]';
  if (rating === 'needs-improvement') return 'bg-[#fef7e0] text-[#b06000]';
  return 'bg-[#fce8e6] text-[#c5221f]';
}

function downloadCsvFile(filename: string, headers: string[], rows: Array<Array<string | number>>) {
  const csv = rowsToCsv(headers, rows);
  const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function SeoToolsPanel({
  lang,
  ownerId,
  isSandbox = false,
  canPersist = true,
  token,
  selectedSiteUrl,
  gscReport,
  products,
  businessName,
}: SeoToolsPanelProps) {
  const defaultSite = useMemo(() => {
    if (!selectedSiteUrl) return '';
    if (selectedSiteUrl.startsWith('sc-domain:')) {
      return `https://${selectedSiteUrl.replace('sc-domain:', '')}`;
    }
    return selectedSiteUrl;
  }, [selectedSiteUrl]);

  const [tool, setTool] = useState<ToolSubTab>('pagespeed');
  const [copiedKey, setCopiedKey] = useState('');

  // PageSpeed state
  const [psiUrl, setPsiUrl] = useState(defaultSite);
  const [psiStrategy, setPsiStrategy] = useState<'mobile' | 'desktop'>('mobile');
  const [psiLoading, setPsiLoading] = useState(false);
  const [psiError, setPsiError] = useState('');
  const [psiResult, setPsiResult] = useState<PageSpeedResult | null>(null);

  // Site audit state
  const [auditInput, setAuditInput] = useState(defaultSite);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditError, setAuditError] = useState('');
  const [auditResults, setAuditResults] = useState<SiteAuditUrlResult[]>([]);

  // AI Meta Generator state
  const [metaQuery, setMetaQuery] = useState('');
  const [metaUrl, setMetaUrl] = useState(defaultSite);
  const [metaLoading, setMetaLoading] = useState(false);
  const [metaError, setMetaError] = useState('');
  const [metaResult, setMetaResult] = useState<AiMetaSuggestionResult | null>(null);

  // Keyword Gap state
  const [nicheInput, setNicheInput] = useState('');
  const [gapLoading, setGapLoading] = useState(false);
  const [gapError, setGapError] = useState('');
  const [gapResult, setGapResult] = useState<KeywordGapResult | null>(null);

  const [hydrated, setHydrated] = useState(false);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const skipNextSaveRef = useRef(true);

  useEffect(() => {
    let active = true;
    if (!ownerId) {
      setHydrated(true);
      return;
    }
    skipNextSaveRef.current = true;
    loadTenantAppState<PersistedSeoToolsState>({
      ownerId,
      docId: 'seo_tools',
      isSandbox,
      fallback: {},
    })
      .then(({ data, updatedAt }) => {
        if (!active) return;
        if (typeof data.psiUrl === 'string' && data.psiUrl) setPsiUrl(data.psiUrl);
        if (data.psiStrategy === 'mobile' || data.psiStrategy === 'desktop') {
          setPsiStrategy(data.psiStrategy);
        }
        if (data.psiResult) setPsiResult(data.psiResult);
        if (typeof data.auditInput === 'string' && data.auditInput) setAuditInput(data.auditInput);
        if (Array.isArray(data.auditResults)) setAuditResults(data.auditResults);
        if (typeof data.metaQuery === 'string') setMetaQuery(data.metaQuery);
        if (typeof data.metaUrl === 'string' && data.metaUrl) setMetaUrl(data.metaUrl);
        if (data.metaResult) setMetaResult(data.metaResult);
        if (typeof data.nicheInput === 'string') setNicheInput(data.nicheInput);
        if (data.gapResult) setGapResult(data.gapResult);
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
  }, [ownerId, isSandbox]);

  useEffect(() => {
    if (!hydrated || !canPersist || !ownerId) return;
    if (skipNextSaveRef.current) {
      skipNextSaveRef.current = false;
      return;
    }
    const timer = window.setTimeout(() => {
      setSaving(true);
      setSaveError('');
      const payload: PersistedSeoToolsState = {
        psiUrl,
        psiStrategy,
        psiResult,
        auditInput,
        auditResults,
        metaQuery,
        metaUrl,
        metaResult,
        nicheInput,
        gapResult,
      };
      saveTenantAppState({ ownerId, docId: 'seo_tools', isSandbox, payload })
        .then(({ updatedAt }) => setSavedAt(updatedAt))
        .catch((err) => setSaveError(err instanceof Error ? err.message : String(err)))
        .finally(() => setSaving(false));
    }, 500);
    return () => window.clearTimeout(timer);
  }, [
    hydrated,
    canPersist,
    ownerId,
    isSandbox,
    psiUrl,
    psiStrategy,
    psiResult,
    auditInput,
    auditResults,
    metaQuery,
    metaUrl,
    metaResult,
    nicheInput,
    gapResult,
  ]);

  const lowCtrChips = useMemo(
    () => (gscReport ? findLowCtrOpportunities(gscReport.queries).slice(0, 6) : []),
    [gscReport]
  );

  const handleCopy = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(''), 1600);
    } catch {
      // Ignore clipboard failures in restricted environments
    }
  };

  const runPageSpeed = async () => {
    const target = psiUrl.trim() || defaultSite;
    if (!target) {
      setPsiError(t(lang, 'একটি ওয়েবসাইট URL লিখুন।', 'Please enter a website URL.'));
      return;
    }
    setPsiLoading(true);
    setPsiError('');
    try {
      const r = await fetch('/api/google/pagespeed', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: target, strategy: psiStrategy, lang, explainWithAi: true }),
      });
      const json = await r.json().catch(() => ({}));
      if (!r.ok) {
        throw new Error((json as { error?: string }).error || `PageSpeed failed (HTTP ${r.status}).`);
      }
      setPsiResult((json as { result?: PageSpeedResult }).result || null);
    } catch (err) {
      setPsiError(err instanceof Error ? err.message : String(err));
    } finally {
      setPsiLoading(false);
    }
  };

  const runSiteAudit = async () => {
    const rawLines = auditInput
      .split(/[\n,]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const urls =
      rawLines.length > 0
        ? rawLines.slice(0, 8)
        : gscReport?.pages.slice(0, 5).map((p) => p.key) || (defaultSite ? [defaultSite] : []);
    if (urls.length === 0) {
      setAuditError(
        t(lang, 'চেক করার জন্য কমপক্ষে একটি URL লিখুন।', 'Enter at least one public URL to audit.')
      );
      return;
    }
    setAuditLoading(true);
    setAuditError('');
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers.Authorization = `Bearer ${token}`;
      const r = await fetch('/api/google/site-audit', {
        method: 'POST',
        headers,
        body: JSON.stringify({ urls, siteUrl: selectedSiteUrl || undefined }),
      });
      const json = await r.json().catch(() => ({}));
      if (!r.ok) {
        throw new Error((json as { error?: string }).error || `Site audit failed (HTTP ${r.status}).`);
      }
      setAuditResults((json as { results?: SiteAuditUrlResult[] }).results || []);
    } catch (err) {
      setAuditError(err instanceof Error ? err.message : String(err));
    } finally {
      setAuditLoading(false);
    }
  };

  const runMetaGenerator = async (overrideQuery?: string) => {
    const q = (overrideQuery ?? metaQuery).trim();
    if (!q) {
      setMetaError(
        t(lang, 'একটি টার্গেট কীওয়ার্ড বা প্রোডাক্ট নাম লিখুন।', 'Enter a target keyword or product name.')
      );
      return;
    }
    if (overrideQuery) setMetaQuery(overrideQuery);
    setMetaLoading(true);
    setMetaError('');
    try {
      const r = await fetch('/api/google/seo/generate-meta', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: q,
          url: metaUrl.trim() || undefined,
          businessName,
          lang,
        }),
      });
      const json = await r.json().catch(() => ({}));
      if (!r.ok) {
        throw new Error((json as { error?: string }).error || `Meta generation failed (HTTP ${r.status}).`);
      }
      setMetaResult((json as { suggestion?: AiMetaSuggestionResult }).suggestion || null);
    } catch (err) {
      setMetaError(err instanceof Error ? err.message : String(err));
    } finally {
      setMetaLoading(false);
    }
  };

  const runKeywordGap = async () => {
    setGapLoading(true);
    setGapError('');
    try {
      const r = await fetch('/api/google/seo/keyword-gap', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          businessName,
          niche: nicheInput.trim() || undefined,
          products: products.slice(0, 15).map((p) => ({
            name: p.name,
            category: p.category,
            price: p.price,
          })),
          existingQueries: gscReport?.queries.slice(0, 20).map((q) => q.key) || [],
          lang,
        }),
      });
      const json = await r.json().catch(() => ({}));
      if (!r.ok) {
        throw new Error((json as { error?: string }).error || `Keyword gap failed (HTTP ${r.status}).`);
      }
      setGapResult((json as { report?: KeywordGapResult }).report || null);
    } catch (err) {
      setGapError(err instanceof Error ? err.message : String(err));
    } finally {
      setGapLoading(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Tool switcher */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            { id: 'pagespeed', bn: 'PageSpeed ও স্পিড টেস্ট', en: 'PageSpeed & Vitals', icon: Gauge },
            { id: 'audit', bn: 'URL ইনডেক্স ও 404 অডিট', en: 'URL Index & 404 Audit', icon: Link2 },
            { id: 'meta', bn: 'AI মেটা টাইটেল জেনারেটর', en: 'AI Meta Generator', icon: Sparkles },
            { id: 'keyword_gap', bn: 'কীওয়ার্ড গ্যাপ ও কন্টেন্ট', en: 'Keyword Gap Ideas', icon: Target },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = tool === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTool(item.id)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-medium transition-colors whitespace-nowrap ${
                active
                  ? 'bg-[#d3e3fd] text-[#041e49]'
                  : 'bg-white border border-[#e0e3e7] text-[#444746] hover:bg-[#f3f6fc]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {lang === 'bn' ? item.bn : item.en}
            </button>
          );
        })}
        {(saving || savedAt) && (
          <span className="ml-auto inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#f3f6fc] text-[#444746] text-[11px] font-medium self-center">
            <CheckCircle2 className="w-3 h-3 text-[#137333]" />
            {saving
              ? t(lang, 'সংরক্ষণ হচ্ছে...', 'Saving...')
              : t(lang, 'DB-তে সংরক্ষিত', 'Saved to DB')}
          </span>
        )}
      </div>

      {saveError && (
        <p className="text-xs text-[#b3261e] bg-[#fce8e6] px-3.5 py-2 rounded-xl border border-[#f6aea9]">
          {saveError}
        </p>
      )}

      {/* 1. PageSpeed & Core Web Vitals */}
      {tool === 'pagespeed' && (
        <div className="bg-white border border-[#e0e3e7] rounded-3xl p-5 sm:p-6 space-y-5">
          <div className="space-y-1">
            <h3 className="text-base font-semibold text-[#1f1f1f]">
              {t(lang, 'Google PageSpeed ও Core Web Vitals চেকার', 'Google PageSpeed & Core Web Vitals')}
            </h3>
            <p className="text-xs text-[#5f6368]">
              {t(
                lang,
                'সরাসরি Google PageSpeed Insights API দিয়ে মোবাইল/ডেস্কটপ স্পিড টেস্ট এবং AI দিয়ে সহজ বাংলায় সমাধান।',
                'Runs live Google PageSpeed Insights checks and uses AI to explain what slows down your store and how to fix it first.'
              )}
            </p>
          </div>

          <div className="flex flex-col md:flex-row gap-3">
            <input
              type="url"
              value={psiUrl}
              onChange={(e) => setPsiUrl(e.target.value)}
              placeholder="https://yourstore.com"
              className="flex-1 h-10 px-4 rounded-full border border-[#c4c7c5] bg-white text-sm focus:outline-none focus:ring-2 focus:ring-[#0b57d0]"
            />
            <div className="inline-flex p-1 rounded-full bg-[#eef2f8] border border-[#e0e3e7] self-start">
              <button
                type="button"
                onClick={() => setPsiStrategy('mobile')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium ${
                  psiStrategy === 'mobile' ? 'bg-white text-[#0b57d0] shadow-xs' : 'text-[#444746]'
                }`}
              >
                <Smartphone className="w-3.5 h-3.5" />
                {t(lang, 'মোবাইল', 'Mobile')}
              </button>
              <button
                type="button"
                onClick={() => setPsiStrategy('desktop')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium ${
                  psiStrategy === 'desktop' ? 'bg-white text-[#0b57d0] shadow-xs' : 'text-[#444746]'
                }`}
              >
                <Monitor className="w-3.5 h-3.5" />
                {t(lang, 'ডেস্কটপ', 'Desktop')}
              </button>
            </div>
            <button
              type="button"
              onClick={() => void runPageSpeed()}
              disabled={psiLoading}
              className="inline-flex items-center justify-center gap-2 px-5 h-10 rounded-full bg-[#0b57d0] text-white text-xs sm:text-sm font-medium hover:bg-[#0842a0] disabled:opacity-50 whitespace-nowrap"
            >
              {psiLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Zap className="w-4 h-4" />}
              {t(lang, 'স্পিড টেস্ট করুন', 'Run Speed Test')}
            </button>
          </div>

          {psiError && (
            <div className="px-4 py-3 rounded-2xl bg-[#fce8e6] border border-[#f6aea9] text-xs text-[#c5221f] flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{psiError}</span>
            </div>
          )}

          {psiResult && (
            <div className="space-y-5 pt-2">
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                {(
                  [
                    { label: 'Performance', val: psiResult.scores.performance },
                    { label: 'SEO', val: psiResult.scores.seo },
                    { label: 'Accessibility', val: psiResult.scores.accessibility },
                    { label: 'Best Practices', val: psiResult.scores.bestPractices },
                  ] as const
                ).map((s) => (
                  <div
                    key={s.label}
                    className={`rounded-2xl border p-4 flex flex-col gap-1 ${scoreTone(s.val)}`}
                  >
                    <span className="text-xs font-medium opacity-80">{s.label}</span>
                    <span className="text-3xl font-bold tabular-nums">{s.val}</span>
                  </div>
                ))}
              </div>

              {psiResult.vitals.length > 0 && (
                <div className="space-y-2">
                  <h4 className="text-xs font-semibold text-[#1f1f1f]">Core Web Vitals</h4>
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
                    {psiResult.vitals.map((v) => (
                      <div key={v.id} className="rounded-2xl border border-[#e0e3e7] bg-[#f8f9fa] p-3 space-y-1">
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-xs font-semibold text-[#1f1f1f]">{v.id}</span>
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${vitalTone(v.rating)}`}>
                            {v.rating === 'good' ? 'Good' : v.rating === 'poor' ? 'Poor' : 'Needs work'}
                          </span>
                        </div>
                        <p className="text-lg font-bold tabular-nums text-[#1f1f1f]">{v.displayValue}</p>
                        <p className="text-[10px] text-[#5f6368] truncate">{v.label}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {psiResult.aiAdvice && (
                <div className="rounded-2xl bg-[#f3f6fc] border border-[#d3e3fd] p-4 space-y-3">
                  <p className="text-xs font-semibold text-[#0b57d0] flex items-center gap-1.5">
                    <Sparkles className="w-4 h-4" />
                    {t(lang, 'AI স্পিড ব্যাখ্যা ও সমাধান', 'AI Speed Diagnosis & Fixes')}
                  </p>
                  <p className="text-sm text-[#1f1f1f] leading-relaxed">{psiResult.aiAdvice.summary}</p>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                    {psiResult.aiAdvice.priorityFixes.map((fix, idx) => (
                      <div key={idx} className="rounded-xl bg-white border border-[#e0e3e7] p-3 space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-xs font-semibold text-[#1f1f1f]">{fix.issue}</p>
                          <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[#e8f0fe] text-[#0b57d0]">
                            {fix.impact}
                          </span>
                        </div>
                        <p className="text-xs text-[#444746]">{fix.howToFix}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {psiResult.opportunities.length > 0 && (
                <div className="space-y-2">
                  <h4 className="text-xs font-semibold text-[#1f1f1f]">
                    {t(lang, 'প্রধান প্রযুক্তিগত সমস্যা', 'Top Technical Audits')}
                  </h4>
                  <div className="divide-y divide-[#eef0f2] border border-[#e0e3e7] rounded-2xl overflow-hidden">
                    {psiResult.opportunities.map((opp) => (
                      <div key={opp.id} className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-white">
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-[#1f1f1f]">{opp.title}</p>
                          <p className="text-[11px] text-[#5f6368] mt-0.5">{opp.description}</p>
                        </div>
                        <span className="text-xs font-mono font-semibold text-[#b06000] shrink-0">
                          {opp.displayValue}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* 2. URL Indexing & Broken Link (404) / Meta Audit */}
      {tool === 'audit' && (
        <div className="bg-white border border-[#e0e3e7] rounded-3xl p-5 sm:p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1">
              <h3 className="text-base font-semibold text-[#1f1f1f]">
                {t(lang, 'URL ইনডেক্সিং ও Broken Link (404) অডিট', 'URL Indexing & Broken Link (404) Audit')}
              </h3>
              <p className="text-xs text-[#5f6368]">
                {token && selectedSiteUrl
                  ? t(
                      lang,
                      'HTTP স্ট্যাটাস, মেটা ট্যাগ ও Google Search Console-এর লাইভ ইনডেক্সিং স্ট্যাটাস একসাথে যাচাই করে।',
                      'Checks HTTP status, SEO meta tags, and live Google Search Console index status together.'
                    )
                  : t(
                      lang,
                      'প্রতিটি পেজের HTTP স্ট্যাটাস (200/404), Title, Meta Description, H1, Canonical ও মোবাইল ট্যাগ যাচাই করে। Google সংযুক্ত থাকলে ইনডেক্সিং স্ট্যাটাসও দেখাবে।',
                      'Checks HTTP status (200/404), title, meta description, H1, canonical, and mobile viewport tags. Connect Google above to include live index inspection.'
                    )}
              </p>
            </div>

            {auditResults.length > 0 && (
              <button
                type="button"
                onClick={() =>
                  downloadCsvFile(
                    'site-seo-audit.csv',
                    ['URL', 'Status', 'Response ms', 'Title', 'Meta Length', 'H1 Count', 'Google Index', 'Issues'],
                    auditResults.map((r) => [
                      r.url,
                      r.statusCode,
                      r.responseTimeMs,
                      r.title,
                      r.metaDescriptionLength,
                      r.h1Count,
                      r.gscInspection?.coverageState || 'Not checked',
                      r.issues.join(' | '),
                    ])
                  )
                }
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border border-[#c4c7c5] text-xs font-medium hover:bg-[#f3f6fc] self-start"
              >
                <Download className="w-3.5 h-3.5" />
                {t(lang, 'CSV ডাউনলোড (Sheets)', 'Export CSV')}
              </button>
            )}
          </div>

          <div className="space-y-2">
            <textarea
              rows={3}
              value={auditInput}
              onChange={(e) => setAuditInput(e.target.value)}
              placeholder={t(
                lang,
                'প্রতি লাইনে একটি URL লিখুন (সর্বোচ্চ ৮টি), যেমন:\nhttps://yourstore.com\nhttps://yourstore.com/products',
                'Enter up to 8 URLs (one per line), e.g.\nhttps://yourstore.com\nhttps://yourstore.com/products'
              )}
              className="w-full p-3.5 rounded-2xl border border-[#c4c7c5] text-xs font-mono bg-white focus:outline-none focus:ring-2 focus:ring-[#0b57d0]"
            />
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void runSiteAudit()}
                disabled={auditLoading}
                className="inline-flex items-center gap-2 px-5 h-10 rounded-full bg-[#0b57d0] text-white text-xs sm:text-sm font-medium hover:bg-[#0842a0] disabled:opacity-50"
              >
                {auditLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Globe className="w-4 h-4" />}
                {t(lang, 'অডিট শুরু করুন', 'Run URL Audit')}
              </button>
              {gscReport && gscReport.pages.length > 0 && (
                <button
                  type="button"
                  onClick={() => setAuditInput(gscReport.pages.slice(0, 6).map((p) => p.key).join('\n'))}
                  className="px-4 h-10 rounded-full bg-[#eef2f8] text-[#041e49] text-xs font-medium hover:bg-[#d3e3fd]"
                >
                  {t(lang, 'Search Console টপ পেজ লোড করুন', 'Load Top GSC Pages')}
                </button>
              )}
            </div>
          </div>

          {auditError && (
            <div className="px-4 py-3 rounded-2xl bg-[#fce8e6] border border-[#f6aea9] text-xs text-[#c5221f] flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{auditError}</span>
            </div>
          )}

          {auditResults.length > 0 && (
            <div className="overflow-x-auto border border-[#e0e3e7] rounded-2xl">
              <table className="w-full text-xs text-left">
                <thead className="bg-[#f8f9fa] text-[#5f6368] border-b border-[#e0e3e7]">
                  <tr>
                    <th className="p-3 font-medium">URL</th>
                    <th className="p-3 font-medium">HTTP</th>
                    <th className="p-3 font-medium">{t(lang, 'ইনডেক্স', 'Index')}</th>
                    <th className="p-3 font-medium">{t(lang, 'সমস্যাসমূহ', 'SEO Checks')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#eef0f2]">
                  {auditResults.map((res) => (
                    <tr key={res.url} className="align-top">
                      <td className="p-3 font-mono text-[11px] max-w-[260px] break-all">
                        <p className="text-[#0b57d0]">{res.url}</p>
                        {res.title && <p className="text-[#5f6368] font-sans mt-1 truncate">{res.title}</p>}
                      </td>
                      <td className="p-3 whitespace-nowrap">
                        <span
                          className={`px-2 py-0.5 rounded-full font-semibold ${
                            res.ok ? 'bg-[#e6f4ea] text-[#137333]' : 'bg-[#fce8e6] text-[#c5221f]'
                          }`}
                        >
                          {res.statusCode || 'ERR'}
                        </span>
                        <span className="block text-[10px] text-[#5f6368] mt-1 tabular-nums">
                          {res.responseTimeMs}ms
                        </span>
                      </td>
                      <td className="p-3 whitespace-nowrap">
                        {res.gscInspection ? (
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                              res.gscInspection.verdict === 'PASS'
                                ? 'bg-[#e6f4ea] text-[#137333]'
                                : 'bg-[#fef7e0] text-[#b06000]'
                            }`}
                          >
                            {res.gscInspection.coverageState}
                          </span>
                        ) : (
                          <span className="text-[#5f6368] text-[11px]">—</span>
                        )}
                      </td>
                      <td className="p-3">
                        {res.issues.length === 0 ? (
                          <span className="inline-flex items-center gap-1 text-[#137333] font-medium">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            {t(lang, 'সব ঠিক আছে', 'All passed')}
                          </span>
                        ) : (
                          <ul className="space-y-1">
                            {res.issues.map((iss, idx) => (
                              <li key={idx} className="text-[#c5221f]">• {iss}</li>
                            ))}
                          </ul>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* 3. AI SEO Meta Title & Description Generator */}
      {tool === 'meta' && (
        <div className="bg-white border border-[#e0e3e7] rounded-3xl p-5 sm:p-6 space-y-5">
          <div className="space-y-1">
            <h3 className="text-base font-semibold text-[#1f1f1f]">
              {t(lang, 'AI SEO Meta Title ও Description জেনারেটর', 'AI SEO Meta Title & Description Generator')}
            </h3>
            <p className="text-xs text-[#5f6368]">
              {t(
                lang,
                'Low-CTR কীওয়ার্ড বা যেকোনো প্রোডাক্টের জন্য ক্লিক-বাড়ানো ৩টি টাইটেল, মেটা ডেসক্রিপশন ও FAQ আইডিয়া তৈরি করুন।',
                'Generate 3 high-CTR title and meta description variations plus FAQ ideas for any keyword or product page.'
              )}
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <input
              type="text"
              value={metaQuery}
              onChange={(e) => setMetaQuery(e.target.value)}
              placeholder={t(lang, 'টার্গেট কীওয়ার্ড বা প্রোডাক্ট...', 'Target keyword or product...')}
              className="h-10 px-4 rounded-full border border-[#c4c7c5] bg-white text-sm focus:outline-none focus:ring-2 focus:ring-[#0b57d0]"
            />
            <input
              type="url"
              value={metaUrl}
              onChange={(e) => setMetaUrl(e.target.value)}
              placeholder={t(lang, 'পেজ URL (ঐচ্ছিক)', 'Page URL (optional)')}
              className="h-10 px-4 rounded-full border border-[#c4c7c5] bg-white text-sm focus:outline-none focus:ring-2 focus:ring-[#0b57d0]"
            />
            <button
              type="button"
              onClick={() => void runMetaGenerator()}
              disabled={metaLoading}
              className="inline-flex items-center justify-center gap-2 h-10 px-5 rounded-full bg-[#0b57d0] text-white text-xs sm:text-sm font-medium hover:bg-[#0842a0] disabled:opacity-50"
            >
              {metaLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
              {t(lang, 'টাইটেল তৈরি করুন', 'Generate Meta Tags')}
            </button>
          </div>

          {lowCtrChips.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] text-[#5f6368]">
                {t(lang, 'Low-CTR কুয়েরি:', 'Low-CTR queries:')}
              </span>
              {lowCtrChips.map((q) => (
                <button
                  key={q.key}
                  type="button"
                  onClick={() => void runMetaGenerator(q.key)}
                  className="px-3 py-1 rounded-full bg-[#fef7e0] text-[#b06000] text-[11px] font-medium hover:bg-[#fce8b2]"
                >
                  {q.key}
                </button>
              ))}
            </div>
          )}

          {metaError && (
            <div className="px-4 py-3 rounded-2xl bg-[#fce8e6] border border-[#f6aea9] text-xs text-[#c5221f] flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{metaError}</span>
            </div>
          )}

          {metaResult && (
            <div className="space-y-4">
              <div className="rounded-2xl bg-[#eef2f8] p-3.5 flex items-center justify-between gap-2">
                <p className="text-xs text-[#041e49]">
                  <strong>Suggested H1:</strong> {metaResult.suggestedH1}
                </p>
                <button
                  type="button"
                  onClick={() => void handleCopy(metaResult.suggestedH1, 'h1')}
                  className="p-1.5 rounded-full hover:bg-white text-[#0b57d0]"
                  aria-label="Copy H1"
                >
                  {copiedKey === 'h1' ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                </button>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
                {metaResult.variants.map((v, idx) => (
                  <div key={idx} className="rounded-2xl border border-[#e0e3e7] bg-[#f8f9fa] p-4 space-y-2.5 flex flex-col justify-between">
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold text-[#0b57d0]">{v.angle}</span>
                        <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[#e6f4ea] text-[#137333]">
                          {v.estimatedCtrBoost}
                        </span>
                      </div>
                      <p className="text-sm font-semibold text-[#1a0dab] leading-snug">{v.title}</p>
                      <p className="text-xs text-[#4d5156] leading-relaxed">{v.metaDescription}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        void handleCopy(`Title: ${v.title}\nDescription: ${v.metaDescription}`, `var_${idx}`)
                      }
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-full bg-white border border-[#c4c7c5] text-xs font-medium hover:bg-[#e8f0fe]"
                    >
                      {copiedKey === `var_${idx}` ? <Check className="w-3.5 h-3.5 text-[#137333]" /> : <Copy className="w-3.5 h-3.5" />}
                      {copiedKey === `var_${idx}` ? t(lang, 'কপি হয়েছে', 'Copied') : t(lang, 'কপি করুন', 'Copy')}
                    </button>
                  </div>
                ))}
              </div>

              {metaResult.faqIdeas.length > 0 && (
                <div className="rounded-2xl border border-[#e0e3e7] p-4 space-y-2">
                  <h4 className="text-xs font-semibold text-[#1f1f1f]">
                    {t(lang, 'সাজেস্টেড FAQ (Schema/SEO এর জন্য)', 'Suggested FAQ Ideas')}
                  </h4>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {metaResult.faqIdeas.map((f, idx) => (
                      <div key={idx} className="text-xs space-y-0.5">
                        <p className="font-semibold text-[#1f1f1f]">Q: {f.question}</p>
                        <p className="text-[#444746]">{f.answer}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* 4. Competitor & Keyword Gap Idea Engine */}
      {tool === 'keyword_gap' && (
        <div className="bg-white border border-[#e0e3e7] rounded-3xl p-5 sm:p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1">
              <h3 className="text-base font-semibold text-[#1f1f1f]">
                {t(lang, 'কম্পিটিটর ও কীওয়ার্ড গ্যাপ আইডিয়া', 'Competitor & Keyword Gap Ideas')}
              </h3>
              <p className="text-xs text-[#5f6368]">
                {t(
                  lang,
                  'আপনার শপের প্রোডাক্ট ও বর্তমান Search Console কুয়েরি বিশ্লেষণ করে মিসিং কীওয়ার্ড ও ৪ সপ্তাহের কন্টেন্ট প্ল্যান তৈরি করে।',
                  'Analyzes your catalog and existing Search Console queries to surface missing buyer-intent keywords and a 4-week content plan.'
                )}
              </p>
            </div>
            {gapResult && (
              <button
                type="button"
                onClick={() =>
                  downloadCsvFile(
                    'keyword-gap-ideas.csv',
                    ['Keyword', 'Intent', 'Priority', 'Page Type', 'Title Idea', 'Reason'],
                    gapResult.gaps.map((g) => [g.keyword, g.intent, g.priority, g.recommendedPageType, g.titleIdea, g.whyMissing])
                  )
                }
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border border-[#c4c7c5] text-xs font-medium hover:bg-[#f3f6fc] self-start"
              >
                <Download className="w-3.5 h-3.5" />
                {t(lang, 'CSV ডাউনলোড (Sheets)', 'Export CSV')}
              </button>
            )}
          </div>

          <div className="flex flex-col sm:flex-row gap-3">
            <input
              type="text"
              value={nicheInput}
              onChange={(e) => setNicheInput(e.target.value)}
              placeholder={t(
                lang,
                'আপনার নিস/বিভাগ লিখুন (যেমন: স্কিনকেয়ার, মেন ফ্যাশন, গ্যাজেট)...',
                'Your niche / focus (e.g. skincare, men fashion, gadgets)...'
              )}
              className="flex-1 h-10 px-4 rounded-full border border-[#c4c7c5] bg-white text-sm focus:outline-none focus:ring-2 focus:ring-[#0b57d0]"
            />
            <button
              type="button"
              onClick={() => void runKeywordGap()}
              disabled={gapLoading}
              className="inline-flex items-center justify-center gap-2 h-10 px-5 rounded-full bg-[#0b57d0] text-white text-xs sm:text-sm font-medium hover:bg-[#0842a0] disabled:opacity-50 whitespace-nowrap"
            >
              {gapLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Target className="w-4 h-4" />}
              {t(lang, 'কীওয়ার্ড গ্যাপ বের করুন', 'Find Keyword Gaps')}
            </button>
          </div>

          {gapError && (
            <div className="px-4 py-3 rounded-2xl bg-[#fce8e6] border border-[#f6aea9] text-xs text-[#c5221f] flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{gapError}</span>
            </div>
          )}

          {gapResult && (
            <div className="space-y-4">
              <p className="text-sm text-[#1f1f1f] bg-[#f3f6fc] border border-[#d3e3fd] rounded-2xl p-4">
                {gapResult.marketSummary}
              </p>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {gapResult.gaps.map((g, idx) => (
                  <div key={idx} className="rounded-2xl border border-[#e0e3e7] bg-[#f8f9fa] p-4 space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#0b57d0]">{g.keyword}</span>
                      <div className="flex gap-1.5">
                        <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[#eef2f8] text-[#041e49]">
                          {g.intent}
                        </span>
                        <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[#fef7e0] text-[#b06000]">
                          {g.priority}
                        </span>
                      </div>
                    </div>
                    <p className="text-[11px] text-[#5f6368]">{g.whyMissing}</p>
                    <p className="text-xs text-[#1f1f1f]">
                      <strong>{g.recommendedPageType}:</strong> {g.titleIdea}
                    </p>
                  </div>
                ))}
              </div>

              {gapResult.contentCalendar.length > 0 && (
                <div className="border border-[#e0e3e7] rounded-2xl overflow-hidden">
                  <div className="bg-[#f8f9fa] px-4 py-2.5 border-b border-[#e0e3e7] text-xs font-semibold text-[#1f1f1f]">
                    {t(lang, '৪ সপ্তাহের SEO কন্টেন্ট প্ল্যান', '4-Week Content Calendar')}
                  </div>
                  <div className="divide-y divide-[#eef0f2]">
                    {gapResult.contentCalendar.map((c, idx) => (
                      <div key={idx} className="p-3.5 grid grid-cols-1 sm:grid-cols-4 gap-2 text-xs">
                        <span className="font-semibold text-[#0b57d0]">{c.week}</span>
                        <span className="font-medium text-[#1f1f1f] sm:col-span-2">{c.topic}</span>
                        <span className="text-[#5f6368]">{c.goal}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
