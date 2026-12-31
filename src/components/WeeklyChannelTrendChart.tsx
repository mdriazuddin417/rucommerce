import { useMemo, useState } from 'react';
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowRight, GitCompareArrows, TrendingDown, TrendingUp } from 'lucide-react';
import type { Conversation, LanguageCode, NavTab, Order, WorkspaceProfile } from '../types';
import { t } from '../lib/i18n';
import { formatTaka } from '../utils/commerce';
import {
  buildWeeklyChannelTrends,
  type ChannelFilterMode,
  type TrendWeekCount,
  type WeeklyChannelPoint,
} from '../utils/weeklyChannelTrends';

interface WeeklyChannelTrendChartProps {
  lang: LanguageCode;
  workspace: WorkspaceProfile;
  orders: Order[];
  conversations: Conversation[];
  onNavigate: (tab: NavTab) => void;
}

function formatCompactTaka(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 100000) return `৳${(value / 100000).toFixed(1).replace(/\.0$/, '')}L`;
  if (abs >= 1000) return `৳${(value / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  return `৳${value}`;
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: Array<{ payload: WeeklyChannelPoint }>;
  lang: LanguageCode;
  showFacebook: boolean;
  showWhatsApp: boolean;
}

function WeeklyTrendTooltip({
  active,
  payload,
  lang,
  showFacebook,
  showWhatsApp,
}: CustomTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const pt = payload[0].payload;

  return (
    <div className="bg-white rounded-2xl border border-[#e0e3e7] shadow-lg px-3.5 py-2.5 text-xs space-y-2 min-w-[210px]">
      <div className="border-b border-[#eef0f2] pb-1">
        <p className="font-semibold text-[#1f1f1f]">{pt.label}</p>
        <p className="text-[11px] text-[#5f6368] font-mono">{pt.rangeLabel}</p>
      </div>
      {showFacebook && (
        <div className="space-y-0.5">
          <div className="flex items-center justify-between gap-3">
            <span className="inline-flex items-center gap-1.5 text-[#0b57d0] font-medium">
              <span className="w-2 h-2 rounded-full bg-[#0b57d0]" />
              {t(lang, 'ফেসবুক বিক্রি', 'Facebook Sales')}
            </span>
            <span className="font-mono font-semibold text-[#1f1f1f]">
              {formatTaka(pt.fbSales)}
            </span>
          </div>
          <div className="flex items-center justify-between gap-3 pl-3.5 text-[11px] text-[#5f6368]">
            <span>{t(lang, 'ইনকোয়ারি / অর্ডার', 'Inquiries / Orders')}</span>
            <span className="font-mono">
              {pt.fbInquiries} / {pt.fbOrders}
            </span>
          </div>
        </div>
      )}
      {showWhatsApp && (
        <div className="space-y-0.5">
          <div className="flex items-center justify-between gap-3">
            <span className="inline-flex items-center gap-1.5 text-[#146c2e] font-medium">
              <span className="w-2 h-2 rounded-full bg-[#146c2e]" />
              {t(lang, 'হোয়াটসঅ্যাপ বিক্রি', 'WhatsApp Sales')}
            </span>
            <span className="font-mono font-semibold text-[#1f1f1f]">
              {formatTaka(pt.waSales)}
            </span>
          </div>
          <div className="flex items-center justify-between gap-3 pl-3.5 text-[11px] text-[#5f6368]">
            <span>{t(lang, 'ইনকোয়ারি / অর্ডার', 'Inquiries / Orders')}</span>
            <span className="font-mono">
              {pt.waInquiries} / {pt.waOrders}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

export function WeeklyChannelTrendChart({
  lang,
  workspace,
  orders,
  conversations,
  onNavigate,
}: WeeklyChannelTrendChartProps) {
  const [channelFilter, setChannelFilter] = useState<ChannelFilterMode>('both');
  const [weeks, setWeeks] = useState<TrendWeekCount>(4);
  const [connectedOnly, setConnectedOnly] = useState(false);

  const summary = useMemo(
    () =>
      buildWeeklyChannelTrends({
        orders,
        conversations,
        channels: workspace.channels,
        filter: channelFilter,
        connectedOnly,
        weeks,
      }),
    [orders, conversations, workspace.channels, channelFilter, connectedOnly, weeks]
  );

  const showFacebook =
    (channelFilter === 'both' || channelFilter === 'facebook') &&
    (!connectedOnly || summary.connected.facebook);
  const showWhatsApp =
    (channelFilter === 'both' || channelFilter === 'whatsapp') &&
    (!connectedOnly || summary.connected.whatsapp);

  const selectedFilterDisconnected =
    connectedOnly &&
    ((channelFilter === 'facebook' && !summary.connected.facebook) ||
      (channelFilter === 'whatsapp' && !summary.connected.whatsapp) ||
      (channelFilter === 'both' && !summary.connected.anyConnected));

  const filterButtons: Array<{ id: ChannelFilterMode; labelBn: string; labelEn: string; connected?: boolean }> = [
    { id: 'both', labelBn: 'সব (FB + WA)', labelEn: 'All (FB + WA)' },
    { id: 'facebook', labelBn: 'Facebook', labelEn: 'Facebook', connected: summary.connected.facebook },
    { id: 'whatsapp', labelBn: 'WhatsApp', labelEn: 'WhatsApp', connected: summary.connected.whatsapp },
  ];

  return (
    <section
      aria-label={t(lang, 'সাপ্তাহিক Facebook ও WhatsApp তুলনা', 'Weekly Facebook & WhatsApp Trend')}
      className="bg-white rounded-3xl border border-[#e0e3e7] overflow-hidden"
    >
      {/* Header & Filters */}
      <div className="px-6 py-5 border-b border-[#e0e3e7] space-y-3.5">
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <div className="flex items-start sm:items-center gap-2">
              <GitCompareArrows className="w-5 h-5 text-[#0b57d0] shrink-0 mt-0.5 sm:mt-0" />
              <h3 className="text-[17px] sm:text-[18px] font-semibold text-[#1f1f1f] leading-snug">
                {t(
                  lang,
                  'সাপ্তাহিক বিক্রি ও চ্যাট ইনকোয়ারি তুলনা (Facebook ও WhatsApp)',
                  'Weekly Sales & Chat Inquiry Comparison'
                )}
              </h3>
            </div>
            <p className="text-xs text-[#5f6368] sm:pl-7">
              {t(
                lang,
                'Facebook (Messenger ও কমেন্ট) এবং WhatsApp চ্যানেলের সাপ্তাহিক রেভিনিউ ও কাস্টমার মেসেজ ট্রেন্ড।',
                'Side-by-side weekly revenue and incoming customer inquiry trends filtered by connected Facebook and WhatsApp channels.'
              )}
            </p>
          </div>
          <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-[#e0e3e7] bg-[#f8f9fa] text-xs text-[#444746] cursor-pointer select-none whitespace-nowrap shrink-0 self-start">
            <input
              type="checkbox"
              checked={connectedOnly}
              onChange={(e) => setConnectedOnly(e.target.checked)}
              className="accent-[#0b57d0]"
            />
            {t(lang, 'শুধু সংযুক্ত চ্যানেল', 'Connected only')}
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 sm:pl-7">
          {/* Channel Filter Tabs */}
          <div
            role="tablist"
            aria-label={t(lang, 'চ্যানেল ফিল্টার', 'Channel filter')}
            className="inline-flex items-center p-1 rounded-full bg-[#f1f3f4] gap-0.5"
          >
            {filterButtons.map((btn) => {
              const active = channelFilter === btn.id;
              return (
                <button
                  key={btn.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setChannelFilter(btn.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-white text-[#0b57d0] shadow-xs'
                      : 'text-[#444746] hover:text-[#1f1f1f]'
                  }`}
                >
                  {typeof btn.connected === 'boolean' && (
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        btn.connected ? 'bg-[#146c2e]' : 'bg-[#9aa0a6]'
                      }`}
                    />
                  )}
                  {lang === 'bn' ? btn.labelBn : btn.labelEn}
                </button>
              );
            })}
          </div>

          {/* Weeks Range Toggle */}
          <div
            role="tablist"
            aria-label={t(lang, 'সপ্তাহের পরিসর', 'Week range')}
            className="inline-flex items-center p-1 rounded-full bg-[#f1f3f4] gap-0.5"
          >
            {([4, 8] as TrendWeekCount[]).map((w) => {
              const active = weeks === w;
              return (
                <button
                  key={w}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setWeeks(w)}
                  className={`px-2.5 py-1.5 rounded-full text-xs font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-white text-[#1f1f1f] shadow-xs'
                      : 'text-[#444746] hover:text-[#1f1f1f]'
                  }`}
                >
                  {lang === 'bn' ? `${w} সপ্তাহ` : `${w}W`}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-[#eef0f2] border-b border-[#e0e3e7] bg-[#fafbfc]">
        <div className="px-5 py-3.5">
          <p className="text-[11px] font-medium text-[#5f6368]">
            {t(lang, 'মোট বিক্রি (ফিল্টারকৃত)', 'Filtered Sales')}
          </p>
          <p className="text-lg font-semibold tabular-nums text-[#1f1f1f] mt-0.5">
            {formatTaka(summary.totalSales)}
          </p>
          <p className="text-[11px] text-[#5f6368] tabular-nums">
            {summary.totalOrders} {t(lang, 'টি অর্ডার', 'orders')}
          </p>
        </div>
        <div className="px-5 py-3.5">
          <p className="text-[11px] font-medium text-[#5f6368]">
            {t(lang, 'মোট চ্যাট ইনকোয়ারি', 'Chat Inquiries')}
          </p>
          <p className="text-lg font-semibold tabular-nums text-[#1f1f1f] mt-0.5">
            {summary.totalInquiries}
          </p>
          <p className="text-[11px] text-[#5f6368] tabular-nums">
            FB: {summary.fbInquiries} · WA: {summary.waInquiries}
          </p>
        </div>
        <div className="px-5 py-3.5">
          <p className="text-[11px] font-medium text-[#5f6368]">
            {t(lang, 'ইনকোয়ারি → অর্ডার হার', 'Inquiry-to-Order')}
          </p>
          <p className="text-lg font-semibold tabular-nums text-[#0b57d0] mt-0.5">
            {summary.conversionRatePct}%
          </p>
          <p className="text-[11px] text-[#5f6368]">
            {t(lang, 'সর্বশেষ ' + weeks + ' সপ্তাহের গড়', `Over last ${weeks} weeks`)}
          </p>
        </div>
        <div className="px-5 py-3.5">
          <p className="text-[11px] font-medium text-[#5f6368]">
            {t(lang, 'সপ্তাহ-ভিত্তিক বিক্রি পরিবর্তন', 'Week-over-Week Sales')}
          </p>
          <div className="flex items-center gap-1.5 mt-0.5">
            {summary.salesWowPct === null ? (
              <span className="text-lg font-semibold text-[#5f6368]">—</span>
            ) : (
              <>
                {summary.salesWowPct >= 0 ? (
                  <TrendingUp className="w-4 h-4 text-[#146c2e]" />
                ) : (
                  <TrendingDown className="w-4 h-4 text-[#b3261e]" />
                )}
                <span
                  className={`text-lg font-semibold tabular-nums ${
                    summary.salesWowPct >= 0 ? 'text-[#146c2e]' : 'text-[#b3261e]'
                  }`}
                >
                  {summary.salesWowPct >= 0 ? '+' : ''}
                  {summary.salesWowPct}%
                </span>
              </>
            )}
          </div>
          <p className="text-[11px] text-[#5f6368]">
            {t(lang, 'গত সপ্তাহের তুলনায়', 'vs previous week')}
          </p>
        </div>
      </div>

      {/* Chart Area */}
      <div className="p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#444746]">
          <div className="flex flex-wrap items-center gap-4">
            {showFacebook && (
              <>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-2.5 rounded-xs bg-[#0b57d0]" />
                  {t(lang, 'Facebook বিক্রি (৳)', 'Facebook Sales (৳)')}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3.5 h-0.5 bg-[#4285f4]" />
                  {t(lang, 'Facebook ইনকোয়ারি', 'Facebook Inquiries')}
                </span>
              </>
            )}
            {showWhatsApp && (
              <>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-2.5 rounded-xs bg-[#146c2e]" />
                  {t(lang, 'WhatsApp বিক্রি (৳)', 'WhatsApp Sales (৳)')}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3.5 h-0.5 bg-[#34a853]" />
                  {t(lang, 'WhatsApp ইনকোয়ারি', 'WhatsApp Inquiries')}
                </span>
              </>
            )}
          </div>

          <button
            type="button"
            onClick={() => onNavigate('integrations')}
            className="inline-flex items-center gap-1 text-[11px] font-medium text-[#0b57d0] hover:underline"
          >
            {t(lang, 'চ্যানেল সংযোগ পরিচালনা করুন', 'Manage channel connections')}
            <ArrowRight className="w-3 h-3" />
          </button>
        </div>

        <div className="relative h-[280px] sm:h-[310px] w-full">
          {selectedFilterDisconnected ? (
            <div className="h-full rounded-2xl border border-dashed border-[#c4c7c5] bg-[#f8f9fa] flex flex-col items-center justify-center text-center px-6 gap-3">
              <p className="text-sm font-medium text-[#1f1f1f]">
                {t(
                  lang,
                  'নির্বাচিত চ্যানেলটি এখনো সংযুক্ত করা হয়নি।',
                  'The selected channel is not connected yet.'
                )}
              </p>
              <p className="text-xs text-[#5f6368] max-w-md">
                {t(
                  lang,
                  'লাইভ ডেটা দেখতে "শুধু সংযুক্ত চ্যানেল" বন্ধ করুন অথবা ইন্টিগ্রেশন পেজ থেকে Facebook ও WhatsApp যুক্ত করুন।',
                  'Turn off "Connected only" to inspect historical channel records, or connect Facebook and WhatsApp in Integrations.'
                )}
              </p>
              <button
                type="button"
                onClick={() => onNavigate('integrations')}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#0b57d0] text-white text-xs font-medium hover:bg-[#0842a0]"
              >
                {t(lang, 'ইন্টিগ্রেশন খুলুন', 'Open Integrations')}
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <ComposedChart
                data={summary.points}
                margin={{ top: 10, right: 12, left: 0, bottom: 4 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#e8edf5" vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fill: '#5f6368', fontSize: 11 }}
                  axisLine={{ stroke: '#e0e3e7' }}
                  tickLine={false}
                />
                <YAxis
                  yAxisId="sales"
                  tickFormatter={formatCompactTaka}
                  tick={{ fill: '#5f6368', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  width={54}
                />
                <YAxis
                  yAxisId="inquiries"
                  orientation="right"
                  allowDecimals={false}
                  tick={{ fill: '#5f6368', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  width={34}
                />
                <Tooltip
                  content={
                    <WeeklyTrendTooltip
                      lang={lang}
                      showFacebook={showFacebook}
                      showWhatsApp={showWhatsApp}
                    />
                  }
                />
                {showFacebook && (
                  <Bar
                    yAxisId="sales"
                    dataKey="fbSales"
                    name={t(lang, 'Facebook বিক্রি', 'Facebook Sales')}
                    fill="#0b57d0"
                    radius={[6, 6, 0, 0]}
                    maxBarSize={32}
                  />
                )}
                {showWhatsApp && (
                  <Bar
                    yAxisId="sales"
                    dataKey="waSales"
                    name={t(lang, 'WhatsApp বিক্রি', 'WhatsApp Sales')}
                    fill="#146c2e"
                    radius={[6, 6, 0, 0]}
                    maxBarSize={32}
                  />
                )}
                {showFacebook && (
                  <Line
                    yAxisId="inquiries"
                    type="monotone"
                    dataKey="fbInquiries"
                    name={t(lang, 'Facebook ইনকোয়ারি', 'Facebook Inquiries')}
                    stroke="#4285f4"
                    strokeWidth={2.5}
                    dot={{ r: 3.5, fill: '#4285f4', strokeWidth: 0 }}
                    activeDot={{ r: 5 }}
                  />
                )}
                {showWhatsApp && (
                  <Line
                    yAxisId="inquiries"
                    type="monotone"
                    dataKey="waInquiries"
                    name={t(lang, 'WhatsApp ইনকোয়ারি', 'WhatsApp Inquiries')}
                    stroke="#34a853"
                    strokeWidth={2.5}
                    strokeDasharray="5 3"
                    dot={{ r: 3.5, fill: '#34a853', strokeWidth: 0 }}
                    activeDot={{ r: 5 }}
                  />
                )}
              </ComposedChart>
            </ResponsiveContainer>
          )}
        </div>

        {!summary.hasActivity && !selectedFilterDisconnected && (
          <p className="text-center text-xs text-[#5f6368]">
            {t(
              lang,
              'এই সময়সীমায় এখনো কোনো Facebook বা WhatsApp অর্ডার/ইনকোয়ারি রেকর্ড হয়নি।',
              'No Facebook or WhatsApp orders or chat inquiries recorded in this window yet.'
            )}
          </p>
        )}
      </div>
    </section>
  );
}
