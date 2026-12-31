import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  FileSpreadsheet,
  Loader2,
  Printer,
  Sparkles,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { t } from '../lib/i18n';
import type { LanguageCode, Order, Product } from '../types';
import type { GaReportData, GscReportData } from '../utils/googleInsights';
import {
  buildWeeklyStoreMetrics,
  computeConversionGaps,
  detectMetricAnomalies,
  rowsToCsv,
  type ExecutiveGrowthReport,
} from '../utils/seoGrowth';

import { loadTenantAppState, saveTenantAppState } from '../utils/appStatePersistence';

interface GrowthIntelligencePanelProps {
  lang: LanguageCode;
  ownerId?: string;
  isSandbox?: boolean;
  canPersist?: boolean;
  businessName?: string;
  orders: Order[];
  products: Product[];
  gaReport: GaReportData | null;
  gscReport: GscReportData | null;
}

export function GrowthIntelligencePanel({
  lang,
  ownerId,
  isSandbox = false,
  canPersist = true,
  businessName,
  orders,
  products,
  gaReport,
  gscReport,
}: GrowthIntelligencePanelProps) {
  const [windowDays, setWindowDays] = useState<7 | 28>(7);
  const [report, setReport] = useState<ExecutiveGrowthReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const skipNextSaveRef = useRef(true);

  useEffect(() => {
    let active = true;
    if (!ownerId) {
      setHydrated(true);
      return;
    }
    skipNextSaveRef.current = true;
    loadTenantAppState<{ windowDays?: 7 | 28; report?: ExecutiveGrowthReport | null }>({
      ownerId,
      docId: 'growth_intelligence',
      isSandbox,
      fallback: {},
    })
      .then(({ data, updatedAt }) => {
        if (!active) return;
        if (data.windowDays === 7 || data.windowDays === 28) setWindowDays(data.windowDays);
        if (data.report) setReport(data.report);
        if (updatedAt) setSavedAt(updatedAt);
      })
      .catch(() => {
        // Non-fatal on read; save errors surface below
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
      saveTenantAppState({
        ownerId,
        docId: 'growth_intelligence',
        isSandbox,
        payload: { windowDays, report },
      })
        .then(({ updatedAt }) => setSavedAt(updatedAt))
        .catch((err) => setError(err instanceof Error ? err.message : String(err)));
    }, 400);
    return () => window.clearTimeout(timer);
  }, [windowDays, report, hydrated, canPersist, ownerId, isSandbox]);

  const storeSummary = useMemo(
    () => buildWeeklyStoreMetrics(orders, products, windowDays),
    [orders, products, windowDays]
  );

  const anomalies = useMemo(() => {
    const all = [
      ...detectMetricAnomalies(
        storeSummary.dailyOrders.map((d) => ({ date: d.date, value: d.orders })),
        'Store Orders',
        lang === 'bn' ? 'অর্ডার সংখ্যা' : 'Daily Orders'
      ),
      ...detectMetricAnomalies(
        storeSummary.dailyOrders.map((d) => ({ date: d.date, value: d.revenue })),
        'Store Orders',
        lang === 'bn' ? 'দৈনিক বিক্রি' : 'Daily Revenue'
      ),
    ];
    if (gaReport) {
      all.push(
        ...detectMetricAnomalies(
          gaReport.daily.map((d) => ({ date: d.date, value: d.sessions })),
          'GA4',
          'Sessions'
        ),
        ...detectMetricAnomalies(
          gaReport.daily.map((d) => ({ date: d.date, value: d.activeUsers })),
          'GA4',
          'Active Users'
        )
      );
    }
    if (gscReport) {
      all.push(
        ...detectMetricAnomalies(
          gscReport.daily.map((d) => ({ date: d.date, value: d.clicks })),
          'Search Console',
          'Organic Clicks'
        ),
        ...detectMetricAnomalies(
          gscReport.daily.map((d) => ({ date: d.date, value: d.impressions })),
          'Search Console',
          'Impressions'
        )
      );
    }
    return all;
  }, [gaReport, gscReport, lang, storeSummary]);

  const conversionGaps = useMemo(
    () =>
      computeConversionGaps(
        gaReport?.topPages || [],
        gscReport?.pages || [],
        products,
        orders
      ),
    [gaReport, gscReport, orders, products]
  );

  const generateReport = async () => {
    setLoading(true);
    setError('');
    try {
      const r = await fetch('/api/google/insights/growth-report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          businessName,
          lang,
          storeSummary,
          gaSummary: gaReport ? { totals: gaReport.totals, topChannels: gaReport.channels.slice(0, 5) } : null,
          gscSummary: gscReport ? { totals: gscReport.totals, topQueries: gscReport.queries.slice(0, 8) } : null,
          anomalies,
          conversionGaps: conversionGaps.slice(0, 8),
        }),
      });
      const json = await r.json().catch(() => ({}));
      if (!r.ok) {
        throw new Error((json as { error?: string }).error || `Report failed (HTTP ${r.status}).`);
      }
      setReport((json as { report?: ExecutiveGrowthReport }).report || null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  const handleExportCsv = () => {
    const csv = rowsToCsv(
      ['Page / Product', 'Traffic / Stock', 'Matched Orders', 'Revenue (BDT)', 'Gap Level', 'Recommendation'],
      conversionGaps.map((g) => [
        g.key,
        g.trafficLabel,
        g.orderCount,
        g.estimatedRevenue,
        g.gapLevel,
        g.recommendation,
      ])
    );
    const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `growth-conversion-report-${windowDays}d.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleCopySummary = async () => {
    if (!report) return;
    const text = [
      report.headline,
      `Status: ${report.overallStatus}`,
      '',
      report.executiveSummary,
      '',
      'Wins:',
      ...report.wins.map((w) => `- ${w}`),
      '',
      'Risks / Drops:',
      ...report.risksAndDrops.map((r) => `- ${r}`),
      '',
      'Next Week Targets:',
      ...report.nextWeekTargets.map((tItem) => `- ${tItem.metric}: ${tItem.current} -> ${tItem.target} (${tItem.actionPlan})`),
    ].join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  return (
    <div className="space-y-6">
      {/* Real Store + Google Snapshot Bar */}
      <div className="bg-white border border-[#e0e3e7] rounded-3xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-[#1f1f1f]">
              {t(lang, 'সাপ্তাহিক AI গ্রোথ রিপোর্ট ও ড্রপ অ্যালার্ট', 'Weekly AI Growth Report & Drop Alerts')}
            </h3>
            <p className="text-xs text-[#5f6368]">
              {t(
                lang,
                'আপনার আসল অর্ডার, লাভ, স্টক + সংযুক্ত GA4 ও Search Console ডাটা একত্রে বিশ্লেষণ করে ১ পৃষ্ঠার রিপোর্ট তৈরি করে।',
                'Combines your live store orders, profit, and stock with GA4 and Search Console data into a 1-page action report.'
              )}
            </p>
            {savedAt && (
              <span className="mt-1.5 inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#f3f6fc] text-[#444746] text-[11px] font-medium">
                <CheckCircle2 className="w-3 h-3 text-[#137333]" />
                {t(lang, 'DB-তে সংরক্ষিত', 'Saved to DB')}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex p-1 rounded-full bg-[#eef2f8] border border-[#e0e3e7]">
              {([7, 28] as const).map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setWindowDays(d)}
                  className={`px-3 py-1 rounded-full text-xs font-medium ${
                    windowDays === d ? 'bg-white text-[#0b57d0] shadow-xs' : 'text-[#444746]'
                  }`}
                >
                  {d === 7 ? t(lang, '৭ দিন', '7 Days') : t(lang, '২৮ দিন', '28 Days')}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => void generateReport()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#0b57d0] text-white text-xs font-medium hover:bg-[#0842a0] disabled:opacity-50 whitespace-nowrap"
            >
              {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
              {t(lang, 'AI গ্রোথ রিপোর্ট তৈরি', 'Generate AI Report')}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-2xl bg-[#f8f9fa] border border-[#e0e3e7] p-4">
            <p className="text-[11px] text-[#5f6368]">{t(lang, 'মোট অর্ডার', 'Active Orders')}</p>
            <p className="text-2xl font-bold text-[#1f1f1f] tabular-nums">{storeSummary.nonCancelledOrders}</p>
            <p className="text-[11px] text-[#5f6368]">
              {t(lang, 'ক্যান্সেল রেট', 'Cancel rate')}: {storeSummary.cancelRatePct}%
            </p>
          </div>
          <div className="rounded-2xl bg-[#f8f9fa] border border-[#e0e3e7] p-4">
            <p className="text-[11px] text-[#5f6368]">{t(lang, 'মোট বিক্রি', 'Revenue')}</p>
            <p className="text-2xl font-bold text-[#1f1f1f] tabular-nums">
              ৳{storeSummary.revenue.toLocaleString()}
            </p>
            <p className="text-[11px] text-[#5f6368]">
              AOV: ৳{storeSummary.avgOrderValue.toLocaleString()}
            </p>
          </div>
          <div className="rounded-2xl bg-[#f8f9fa] border border-[#e0e3e7] p-4">
            <p className="text-[11px] text-[#5f6368]">{t(lang, 'আনুমানিক লাভ', 'Est. Profit')}</p>
            <p className="text-2xl font-bold text-[#137333] tabular-nums">
              ৳{storeSummary.estimatedProfit.toLocaleString()}
            </p>
            <p className="text-[11px] text-[#5f6368]">
              {t(lang, 'ডেলিভার্ড', 'Delivered')}: {storeSummary.deliveredOrders}
            </p>
          </div>
          <div className="rounded-2xl bg-[#f8f9fa] border border-[#e0e3e7] p-4">
            <p className="text-[11px] text-[#5f6368]">{t(lang, 'লো-স্টক প্রোডাক্ট', 'Low-Stock Items')}</p>
            <p className="text-2xl font-bold text-[#b06000] tabular-nums">{storeSummary.lowStockProducts.length}</p>
            <p className="text-[11px] text-[#5f6368]">
              {gaReport && gscReport
                ? 'GA4 + GSC Linked'
                : gaReport
                  ? 'GA4 Linked'
                  : gscReport
                    ? 'GSC Linked'
                    : t(lang, 'শুধু শপ ডাটা', 'Store data only')}
            </p>
          </div>
        </div>

        {error && (
          <div className="px-4 py-3 rounded-2xl bg-[#fce8e6] border border-[#f6aea9] text-xs text-[#c5221f] flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {report && (
          <div className="rounded-2xl border border-[#d3e3fd] bg-[#f3f6fc] p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
              <div className="space-y-1">
                <span
                  className={`inline-flex px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                    report.overallStatus === 'Growing'
                      ? 'bg-[#e6f4ea] text-[#137333]'
                      : report.overallStatus === 'At Risk'
                        ? 'bg-[#fce8e6] text-[#c5221f]'
                        : 'bg-[#fef7e0] text-[#b06000]'
                  }`}
                >
                  {report.overallStatus}
                </span>
                <h4 className="text-lg font-semibold text-[#1f1f1f]">{report.headline}</h4>
                <p className="text-sm text-[#444746] leading-relaxed">{report.executiveSummary}</p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleCopySummary()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white border border-[#c4c7c5] text-xs font-medium hover:bg-[#e8f0fe]"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-[#137333]" /> : <Copy className="w-3.5 h-3.5" />}
                  {copied ? t(lang, 'কপি হয়েছে', 'Copied') : t(lang, 'কপি', 'Copy')}
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white border border-[#c4c7c5] text-xs font-medium hover:bg-[#e8f0fe]"
                >
                  <Printer className="w-3.5 h-3.5" />
                  {t(lang, 'প্রিন্ট / PDF', 'Print')}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="rounded-xl bg-white border border-[#e0e3e7] p-4 space-y-2">
                <p className="text-xs font-semibold text-[#137333] flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4" />
                  {t(lang, 'ভালো ফলাফল (Wins)', 'Key Wins')}
                </p>
                <ul className="space-y-1 text-xs text-[#1f1f1f]">
                  {report.wins.map((w, i) => (
                    <li key={i}>• {w}</li>
                  ))}
                </ul>
              </div>
              <div className="rounded-xl bg-white border border-[#e0e3e7] p-4 space-y-2">
                <p className="text-xs font-semibold text-[#c5221f] flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4" />
                  {t(lang, 'ঝুঁকি ও ড্রপ', 'Risks & Drops')}
                </p>
                <ul className="space-y-1 text-xs text-[#1f1f1f]">
                  {report.risksAndDrops.map((r, i) => (
                    <li key={i}>• {r}</li>
                  ))}
                </ul>
              </div>
            </div>

            {report.nextWeekTargets.length > 0 && (
              <div className="rounded-xl bg-white border border-[#e0e3e7] overflow-hidden">
                <div className="px-4 py-2.5 bg-[#f8f9fa] border-b border-[#e0e3e7] text-xs font-semibold text-[#1f1f1f]">
                  {t(lang, 'আগামী সপ্তাহের টার্গেট ও কর্মপরিকল্পনা', 'Next Week Targets & Action Plan')}
                </div>
                <div className="divide-y divide-[#eef0f2]">
                  {report.nextWeekTargets.map((tgt, i) => (
                    <div key={i} className="p-3.5 grid grid-cols-1 md:grid-cols-4 gap-2 text-xs">
                      <span className="font-semibold text-[#1f1f1f]">{tgt.metric}</span>
                      <span className="text-[#5f6368] tabular-nums">{tgt.current} → <strong className="text-[#0b57d0]">{tgt.target}</strong></span>
                      <span className="md:col-span-2 text-[#444746]">{tgt.actionPlan}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Traffic & Sales Drop Anomaly Alerts */}
      <div className="bg-white border border-[#e0e3e7] rounded-3xl p-5 space-y-4">
        <h3 className="text-sm font-semibold text-[#1f1f1f] flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-[#b06000]" />
          {t(lang, 'স্বয়ংক্রিয় ট্রাফিক ও সেল ড্রপ অ্যালার্ট', 'Automatic Traffic & Sales Drop Alerts')}
        </h3>
        {anomalies.length === 0 ? (
          <div className="px-4 py-5 rounded-2xl bg-[#f8f9fa] border border-dashed border-[#c4c7c5] text-xs text-[#5f6368] text-center">
            {t(
              lang,
              'কোনো হঠাৎ পতন বা অস্বাভাবিক পরিবর্তন শনাক্ত হয়নি। পর্যাপ্ত দৈনিক ডাটা জমলে এখানে স্বয়ংক্রিয় সতর্কবার্তা দেখাবে।',
              'No sharp drops or spikes detected across available daily metrics yet.'
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {anomalies.map((a) => (
              <div
                key={a.id}
                className={`rounded-2xl border p-4 space-y-1.5 ${
                  a.severity === 'critical'
                    ? 'bg-[#fce8e6] border-[#f6aea9] text-[#c5221f]'
                    : a.severity === 'warning'
                      ? 'bg-[#fef7e0] border-[#f6c85f] text-[#b06000]'
                      : 'bg-[#e6f4ea] border-[#b7e1cd] text-[#137333]'
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-xs font-semibold">
                  <span className="inline-flex items-center gap-1.5">
                    {a.direction === 'drop' ? (
                      <TrendingDown className="w-4 h-4" />
                    ) : (
                      <TrendingUp className="w-4 h-4" />
                    )}
                    {a.source} · {a.metric}
                  </span>
                  <span className="tabular-nums">
                    {a.percentChange > 0 ? `+${a.percentChange}%` : `${a.percentChange}%`}
                  </span>
                </div>
                <p className="text-xs opacity-90">{a.message}</p>
                <p className="text-[11px] opacity-80 tabular-nums">
                  {t(lang, 'সাম্প্রতিক গড়', 'Recent avg')}: {a.recentAverage} | {t(lang, 'আগের গড়', 'Prior avg')}: {a.baselineAverage}
                </p>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Traffic vs Actual Sales (Conversion Gap Analyzer) */}
      <div className="bg-white border border-[#e0e3e7] rounded-3xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-[#1f1f1f]">
              {t(lang, 'ট্রাফিক বনাম আসল সেল (Conversion Gap)', 'Traffic vs Actual Sales (Conversion Gap)')}
            </h3>
            <p className="text-[11px] text-[#5f6368]">
              {t(
                lang,
                'যেসব পেজ বা প্রোডাক্টে ভিজিটর/স্টক আছে কিন্তু অর্ডার কম, সেগুলো দ্রুত চিহ্নিত করুন।',
                'Spots pages or stocked products with weak order conversion so you can improve offers, photos, or copy.'
              )}
            </p>
          </div>
          {conversionGaps.length > 0 && (
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border border-[#c4c7c5] text-xs font-medium hover:bg-[#f3f6fc] self-start"
            >
              <Download className="w-3.5 h-3.5" />
              {t(lang, 'CSV এক্সপোর্ট (Sheets)', 'Export CSV')}
            </button>
          )}
        </div>

        {conversionGaps.length === 0 ? (
          <div className="px-4 py-6 rounded-2xl bg-[#f8f9fa] border border-dashed border-[#c4c7c5] text-xs text-[#5f6368] text-center">
            {t(
              lang,
              'ইনভেন্টরি বা Google ডাটা লোড হলে কনভার্সন গ্যাপ তালিকা এখানে দেখাবে।',
              'Add products or connect Google Analytics/Search Console to analyze conversion gaps.'
            )}
          </div>
        ) : (
          <div className="overflow-x-auto border border-[#e0e3e7] rounded-2xl">
            <table className="w-full text-xs text-left">
              <thead className="bg-[#f8f9fa] border-b border-[#e0e3e7] text-[#5f6368]">
                <tr>
                  <th className="p-3 font-medium">{t(lang, 'পেজ / প্রোডাক্ট', 'Page / Product')}</th>
                  <th className="p-3 font-medium">{t(lang, 'ভিজিট / স্টক', 'Traffic / Stock')}</th>
                  <th className="p-3 font-medium text-right">{t(lang, 'অর্ডার', 'Orders')}</th>
                  <th className="p-3 font-medium">{t(lang, 'অবস্থা', 'Gap')}</th>
                  <th className="p-3 font-medium">{t(lang, 'পরামর্শ', 'Recommendation')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#eef0f2]">
                {conversionGaps.map((row) => (
                  <tr key={row.key}>
                    <td className="p-3 font-medium text-[#1f1f1f] max-w-[220px] truncate">{row.key}</td>
                    <td className="p-3 tabular-nums whitespace-nowrap">{row.trafficLabel}</td>
                    <td className="p-3 text-right tabular-nums">{row.orderCount}</td>
                    <td className="p-3 whitespace-nowrap">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                          row.gapLevel === 'high'
                            ? 'bg-[#fce8e6] text-[#c5221f]'
                            : row.gapLevel === 'medium'
                              ? 'bg-[#fef7e0] text-[#b06000]'
                              : 'bg-[#e6f4ea] text-[#137333]'
                        }`}
                      >
                        {row.gapLevel === 'high'
                          ? t(lang, 'বেশি গ্যাপ', 'High gap')
                          : row.gapLevel === 'medium'
                            ? t(lang, 'মাঝারি', 'Medium')
                            : t(lang, 'ভালো', 'Healthy')}
                      </span>
                    </td>
                    <td className="p-3 text-[#444746] min-w-[200px]">{row.recommendation}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Honest Roadmap Note for Additional OAuth Google Products (#1-#5) */}
      <div className="bg-[#f3f6fc] border border-[#d3e3fd] rounded-3xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <FileSpreadsheet className="w-5 h-5 text-[#0b57d0] shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="text-xs font-semibold text-[#041e49]">
              {t(
                lang,
                'Google Sheets, Calendar, Gmail, Business Profile ও Google Ads',
                'Google Sheets, Calendar, Gmail, Business Profile & Ads'
              )}
            </p>
            <p className="text-[11px] text-[#444746] leading-relaxed">
              {t(
                lang,
                'আপাতত সব রিপোর্ট CSV আকারে ডাউনলোড করে সরাসরি Google Sheets-এ খুলতে পারবেন। সরাসরি লাইভ সিঙ্ক (Google Maps রিভিউ, Google Ads, Merchant Center, Calendar বা Gmail) চাইলে জানান—সেগুলোর আলাদা OAuth অনুমতি যোগ করে দেব।',
                'All reports export as CSV ready for Google Sheets right now. If you want live sync for Google Business Profile reviews, Google Ads, Merchant Center, Calendar, or Gmail, let us know and we can add their read/write OAuth scopes next.'
              )}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
