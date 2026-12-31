import { useMemo, useState } from 'react';
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowRight, BarChart3, ShoppingBag, TrendingUp } from 'lucide-react';
import type { LanguageCode, NavTab, Order, Product } from '../types';
import { t } from '../lib/i18n';
import { formatTaka } from '../utils/commerce';
import {
  buildChannelBreakdown,
  buildOrderStatusBreakdown,
  buildSalesTrendSeries,
  filterOrdersByRange,
  type DailySalesPoint,
  type SalesRangeDays,
} from '../utils/salesAnalytics';

interface SalesPerformanceChartProps {
  lang: LanguageCode;
  orders: Order[];
  products: Product[];
  onNavigate: (tab: NavTab) => void;
}

type ChartMetricView = 'revenue' | 'orders';

const RANGE_OPTIONS: Array<{ days: SalesRangeDays; labelEn: string; labelBn: string }> = [
  { days: 7, labelEn: '7D', labelBn: '৭ দিন' },
  { days: 14, labelEn: '14D', labelBn: '১৪ দিন' },
  { days: 30, labelEn: '30D', labelBn: '৩০ দিন' },
];

const CHANNEL_DOT_CLASS: Record<string, string> = {
  messenger: 'bg-[#0b57d0]',
  whatsapp: 'bg-[#146c2e]',
  instagram: 'bg-[#b3261e]',
  comment: 'bg-[#ea8600]',
  manual: 'bg-[#5f6368]',
};

const STATUS_DOT_CLASS: Record<string, string> = {
  delivered: 'bg-[#146c2e]',
  booked: 'bg-[#0b57d0]',
  confirmed: 'bg-[#1a73e8]',
  pending: 'bg-[#ea8600]',
  cancelled: 'bg-[#b3261e]',
};

function formatCompactTaka(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 100000) {
    return `৳${(value / 100000).toFixed(1).replace(/\.0$/, '')}L`;
  }
  if (abs >= 1000) {
    return `৳${(value / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  }
  return `৳${value}`;
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: Array<{ payload: DailySalesPoint }>;
  lang: LanguageCode;
}

function TrendTooltip({ active, payload, lang }: CustomTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0].payload;

  return (
    <div className="bg-white rounded-2xl border border-[#e0e3e7] shadow-lg px-3.5 py-2.5 text-xs space-y-1.5 min-w-[168px]">
      <p className="font-semibold text-[#1f1f1f] border-b border-[#eef0f2] pb-1">
        {point.label}
      </p>
      <div className="flex items-center justify-between gap-4">
        <span className="inline-flex items-center gap-1.5 text-[#444746]">
          <span className="w-2 h-2 rounded-full bg-[#0b57d0]" />
          {t(lang, 'রেভিনিউ', 'Revenue')}
        </span>
        <span className="font-semibold tabular-nums text-[#1f1f1f]">
          {formatTaka(point.revenue)}
        </span>
      </div>
      <div className="flex items-center justify-between gap-4">
        <span className="inline-flex items-center gap-1.5 text-[#444746]">
          <span className="w-2 h-2 rounded-full bg-[#146c2e]" />
          {t(lang, 'আনুমানিক লাভ', 'Est. Profit')}
        </span>
        <span className="font-semibold tabular-nums text-[#146c2e]">
          {formatTaka(point.estimatedProfit)}
        </span>
      </div>
      <div className="flex items-center justify-between gap-4">
        <span className="inline-flex items-center gap-1.5 text-[#444746]">
          <span className="w-2 h-2 rounded-full bg-[#a8c7fa]" />
          {t(lang, 'অর্ডার', 'Orders')}
        </span>
        <span className="font-medium tabular-nums text-[#1f1f1f]">{point.orders}</span>
      </div>
      {point.cancelledOrders > 0 && (
        <div className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-1.5 text-[#b3261e]">
            <span className="w-2 h-2 rounded-full bg-[#b3261e]" />
            {t(lang, 'বাতিল', 'Cancelled')}
          </span>
          <span className="font-medium tabular-nums text-[#b3261e]">
            {point.cancelledOrders}
          </span>
        </div>
      )}
    </div>
  );
}

interface ChannelTooltipProps {
  active?: boolean;
  payload?: Array<{
    payload: { labelEn: string; labelBn: string; revenue: number; orders: number; sharePct: number };
  }>;
  lang: LanguageCode;
}

function ChannelTooltip({ active, payload, lang }: ChannelTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const item = payload[0].payload;
  return (
    <div className="bg-white rounded-xl border border-[#e0e3e7] shadow-md px-3 py-2 text-xs space-y-0.5">
      <p className="font-semibold text-[#1f1f1f]">{lang === 'bn' ? item.labelBn : item.labelEn}</p>
      <p className="tabular-nums text-[#0b57d0] font-medium">
        {formatTaka(item.revenue)} ({item.sharePct}%)
      </p>
      <p className="tabular-nums text-[#444746]">
        {item.orders} {t(lang, 'টি অর্ডার', 'orders')}
      </p>
    </div>
  );
}

export function SalesPerformanceChart({
  lang,
  orders,
  products,
  onNavigate,
}: SalesPerformanceChartProps) {
  const [rangeDays, setRangeDays] = useState<SalesRangeDays>(7);
  const [metricView, setMetricView] = useState<ChartMetricView>('revenue');

  const summary = useMemo(
    () => buildSalesTrendSeries(orders, products, rangeDays),
    [orders, products, rangeDays]
  );

  const rangeOrders = useMemo(
    () => filterOrdersByRange(orders, rangeDays),
    [orders, rangeDays]
  );

  const channelItems = useMemo(
    () => buildChannelBreakdown(rangeOrders),
    [rangeOrders]
  );

  const statusItems = useMemo(
    () => buildOrderStatusBreakdown(rangeOrders),
    [rangeOrders]
  );

  const totalStatusCount = Math.max(
    statusItems.reduce((sum, item) => sum + item.count, 0),
    1
  );

  return (
    <section
      aria-label={t(lang, 'সেলস পারফরম্যান্স অ্যানালিটিক্স', 'Sales Performance Analytics')}
      className="bg-white rounded-3xl border border-[#e0e3e7] overflow-hidden"
    >
      {/* Header & Controls */}
      <div className="px-5 sm:px-6 py-5 border-b border-[#e0e3e7] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center justify-center w-8 h-8 rounded-xl bg-[#e8f0fe] text-[#0b57d0] shrink-0">
              <TrendingUp className="w-4 h-4" />
            </span>
            <h3 className="text-[18px] font-semibold text-[#1f1f1f] truncate">
              {t(lang, 'সেলস পারফরম্যান্স অ্যানালিটিক্স', 'Sales Performance Analytics')}
            </h3>
          </div>
          <p className="text-xs text-[#444746] tabular-nums">
            {t(
              lang,
              `গত ${rangeDays} দিনে ${summary.totalOrders}টি অর্ডার · রেভিনিউ ${formatTaka(summary.totalRevenue)} · আনুমানিক লাভ ${formatTaka(summary.totalProfit)}`,
              `${summary.totalOrders} orders · ${formatTaka(summary.totalRevenue)} revenue · ${formatTaka(summary.totalProfit)} est. gross profit over last ${rangeDays} days`
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* Metric Switcher */}
          <div
            role="tablist"
            aria-label={t(lang, 'চার্ট ভিউ', 'Chart metric view')}
            className="inline-flex items-center p-1 rounded-full bg-[#f1f4f9] border border-[#e0e3e7]"
          >
            <button
              type="button"
              role="tab"
              aria-selected={metricView === 'revenue'}
              onClick={() => setMetricView('revenue')}
              className={`px-3 py-1 rounded-full text-xs font-medium transition-colors whitespace-nowrap ${
                metricView === 'revenue'
                  ? 'bg-white text-[#0b57d0] shadow-xs'
                  : 'text-[#444746] hover:text-[#1f1f1f]'
              }`}
            >
              {t(lang, 'রেভিনিউ ও লাভ', 'Revenue & Profit')}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={metricView === 'orders'}
              onClick={() => setMetricView('orders')}
              className={`px-3 py-1 rounded-full text-xs font-medium transition-colors whitespace-nowrap ${
                metricView === 'orders'
                  ? 'bg-white text-[#0b57d0] shadow-xs'
                  : 'text-[#444746] hover:text-[#1f1f1f]'
              }`}
            >
              {t(lang, 'অর্ডার সংখ্যা', 'Orders')}
            </button>
          </div>

          {/* Timeframe Switcher */}
          <div
            role="tablist"
            aria-label={t(lang, 'সময়সীমা', 'Date range')}
            className="inline-flex items-center p-1 rounded-full bg-[#f1f4f9] border border-[#e0e3e7]"
          >
            {RANGE_OPTIONS.map((opt) => (
              <button
                key={opt.days}
                type="button"
                role="tab"
                aria-selected={rangeDays === opt.days}
                onClick={() => setRangeDays(opt.days)}
                className={`px-3 py-1 rounded-full text-xs font-medium transition-colors whitespace-nowrap ${
                  rangeDays === opt.days
                    ? 'bg-[#0b57d0] text-white'
                    : 'text-[#444746] hover:text-[#1f1f1f]'
                }`}
              >
                {lang === 'bn' ? opt.labelBn : opt.labelEn}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Main Content Grid */}
      <div className="p-5 sm:p-6 space-y-6">
        {/* Highlight Metrics Row */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-2xl bg-[#f8faff] border border-[#d3e3fd] px-4 py-3 min-w-0">
            <p className="text-[11px] font-medium text-[#444746] truncate">
              {t(lang, 'মোট রেভিনিউ', 'Total Revenue')}
            </p>
            <p className="text-xl font-semibold tabular-nums text-[#0b57d0] mt-0.5 truncate">
              {formatTaka(summary.totalRevenue)}
            </p>
          </div>
          <div className="rounded-2xl bg-[#f4fbf6] border border-[#ccebd5] px-4 py-3 min-w-0">
            <p className="text-[11px] font-medium text-[#444746] truncate">
              {t(lang, 'আনুমানিক গ্রস লাভ', 'Est. Gross Profit')}
            </p>
            <p className="text-xl font-semibold tabular-nums text-[#146c2e] mt-0.5 truncate">
              {formatTaka(summary.totalProfit)}
            </p>
          </div>
          <div className="rounded-2xl bg-[#f8f9fa] border border-[#e0e3e7] px-4 py-3 min-w-0">
            <p className="text-[11px] font-medium text-[#444746] truncate">
              {t(lang, 'গড় অর্ডার মূল্য (AOV)', 'Avg Order Value')}
            </p>
            <p className="text-xl font-semibold tabular-nums text-[#1f1f1f] mt-0.5 truncate">
              {formatTaka(summary.avgOrderValue)}
            </p>
          </div>
          <div className="rounded-2xl bg-[#f8f9fa] border border-[#e0e3e7] px-4 py-3 min-w-0">
            <p className="text-[11px] font-medium text-[#444746] truncate">
              {t(lang, 'বুকড / ডেলিভারড হার', 'Fulfillment Rate')}
            </p>
            <p className="text-xl font-semibold tabular-nums text-[#1f1f1f] mt-0.5 truncate">
              {summary.fulfillmentRate}%
            </p>
          </div>
        </div>

        {/* Charts Grid */}
        {!summary.hasActivity ? (
          <div className="rounded-2xl border border-dashed border-[#c4c7c5] bg-[#f8f9fa] py-12 px-6 text-center space-y-3">
            <div className="mx-auto w-11 h-11 rounded-2xl bg-[#e8f0fe] text-[#0b57d0] flex items-center justify-center">
              <BarChart3 className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <p className="text-sm font-semibold text-[#1f1f1f]">
                {t(
                  lang,
                  `গত ${rangeDays} দিনে কোনো অর্ডার পাওয়া যায়নি`,
                  `No orders recorded in the last ${rangeDays} days`
                )}
              </p>
              <p className="text-xs text-[#444746]">
                {t(
                  lang,
                  'বড় সময়সীমা নির্বাচন করুন অথবা নতুন অর্ডার তৈরি করে লাইভ গ্রাফ দেখুন।',
                  'Try a wider date range or create a new order to see live revenue and channel performance.'
                )}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('orders')}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#0b57d0] text-white text-xs font-medium hover:bg-[#0842a0] transition-colors"
            >
              <ShoppingBag className="w-3.5 h-3.5" />
              {t(lang, 'অর্ডারে যান', 'Go to Orders')}
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
            {/* Trend Chart (Left 8 cols) */}
            <div className="lg:col-span-8 min-w-0 flex flex-col">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <p className="text-xs font-semibold text-[#1f1f1f]">
                  {metricView === 'revenue'
                    ? t(lang, 'দৈনিক রেভিনিউ ও আনুমানিক লাভ (৳)', 'Daily Revenue & Est. Profit (৳)')
                    : t(lang, 'দৈনিক অর্ডার ভলিউম', 'Daily Order Volume')}
                </p>
                <div className="flex items-center gap-3 text-[11px] text-[#444746]">
                  {metricView === 'revenue' ? (
                    <>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-full bg-[#0b57d0]" />
                        {t(lang, 'রেভিনিউ', 'Revenue')}
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-full bg-[#146c2e]" />
                        {t(lang, 'আনুমানিক লাভ', 'Est. Profit')}
                      </span>
                    </>
                  ) : (
                    <>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-full bg-[#0b57d0]" />
                        {t(lang, 'অ্যাক্টিভ অর্ডার', 'Active Orders')}
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-full bg-[#e46962]" />
                        {t(lang, 'বাতিল', 'Cancelled')}
                      </span>
                    </>
                  )}
                </div>
              </div>

              <div className="w-full min-w-0 h-[265px] rounded-2xl border border-[#eef0f2] bg-[#fcfdff] pt-3 pr-2 pb-1">
                <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                  {metricView === 'revenue' ? (
                    <ComposedChart
                      data={summary.points}
                      margin={{ top: 10, right: 22, left: 2, bottom: 4 }}
                    >
                      <defs>
                        <linearGradient id="salesRevenueFill" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#0b57d0" stopOpacity={0.22} />
                          <stop offset="95%" stopColor="#0b57d0" stopOpacity={0.01} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e8edf5" vertical={false} />
                      <XAxis
                        dataKey="label"
                        tick={{ fontSize: 11, fill: '#5f6368' }}
                        axisLine={{ stroke: '#e0e3e7' }}
                        tickLine={false}
                        interval="preserveStartEnd"
                        minTickGap={rangeDays === 30 ? 28 : 22}
                        padding={{ left: 8, right: 12 }}
                      />
                      <YAxis
                        tickFormatter={formatCompactTaka}
                        tick={{ fontSize: 11, fill: '#5f6368' }}
                        axisLine={false}
                        tickLine={false}
                        width={54}
                      />
                      <Tooltip content={<TrendTooltip lang={lang} />} />
                      <Area
                        type="monotone"
                        dataKey="revenue"
                        name={t(lang, 'রেভিনিউ', 'Revenue')}
                        stroke="#0b57d0"
                        strokeWidth={2.5}
                        fill="url(#salesRevenueFill)"
                        isAnimationActive={false}
                        activeDot={{ r: 5, fill: '#0b57d0', stroke: '#ffffff', strokeWidth: 2 }}
                      />
                      <Line
                        type="monotone"
                        dataKey="estimatedProfit"
                        name={t(lang, 'আনুমানিক লাভ', 'Est. Profit')}
                        stroke="#146c2e"
                        strokeWidth={2}
                        isAnimationActive={false}
                        dot={{ r: 2.5, fill: '#146c2e', strokeWidth: 0 }}
                        activeDot={{ r: 4.5, fill: '#146c2e', stroke: '#ffffff', strokeWidth: 2 }}
                      />
                    </ComposedChart>
                  ) : (
                    <BarChart
                      data={summary.points}
                      margin={{ top: 10, right: 22, left: 2, bottom: 4 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#e8edf5" vertical={false} />
                      <XAxis
                        dataKey="label"
                        tick={{ fontSize: 11, fill: '#5f6368' }}
                        axisLine={{ stroke: '#e0e3e7' }}
                        tickLine={false}
                        interval="preserveStartEnd"
                        minTickGap={rangeDays === 30 ? 28 : 22}
                        padding={{ left: 8, right: 12 }}
                      />
                      <YAxis
                        allowDecimals={false}
                        tick={{ fontSize: 11, fill: '#5f6368' }}
                        axisLine={false}
                        tickLine={false}
                        width={36}
                      />
                      <Tooltip content={<TrendTooltip lang={lang} />} />
                      <Bar
                        dataKey="orders"
                        name={t(lang, 'অর্ডার', 'Orders')}
                        fill="#0b57d0"
                        radius={[6, 6, 0, 0]}
                        maxBarSize={36}
                        isAnimationActive={false}
                      />
                      <Bar
                        dataKey="cancelledOrders"
                        name={t(lang, 'বাতিল', 'Cancelled')}
                        fill="#e46962"
                        radius={[6, 6, 0, 0]}
                        maxBarSize={36}
                        isAnimationActive={false}
                      />
                    </BarChart>
                  )}
                </ResponsiveContainer>
              </div>
            </div>

            {/* Channel Mix Donut (Right 4 cols) */}
            <div className="lg:col-span-4 min-w-0 flex flex-col justify-between rounded-2xl border border-[#eef0f2] bg-[#fcfdff] p-4">
              <div>
                <p className="text-xs font-semibold text-[#1f1f1f]">
                  {t(lang, 'চ্যানেল অনুযায়ী বিক্রি', 'Sales by Channel')}
                </p>
                <p className="text-[11px] text-[#5f6368] mt-0.5">
                  {t(lang, 'বাতিল অর্ডার বাদে রেভিনিউ শেয়ার', 'Non-cancelled revenue share')}
                </p>
              </div>

              {channelItems.length === 0 ? (
                <div className="py-10 text-center text-xs text-[#5f6368]">
                  {t(lang, 'এই সময়ে কোনো অ্যাক্টিভ বিক্রি নেই', 'No active sales in range')}
                </div>
              ) : (
                <>
                  <div className="relative w-full min-w-0 h-[180px] my-1">
                    <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                      <PieChart>
                        <Pie
                          data={channelItems}
                          dataKey="revenue"
                          nameKey="labelEn"
                          cx="50%"
                          cy="50%"
                          innerRadius={52}
                          outerRadius={74}
                          paddingAngle={2}
                          stroke="none"
                          isAnimationActive={false}
                        >
                          {channelItems.map((entry) => (
                            <Cell key={entry.channel} fill={entry.color} />
                          ))}
                        </Pie>
                        <Tooltip content={<ChannelTooltip lang={lang} />} />
                      </PieChart>
                    </ResponsiveContainer>
                    <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                      <span className="text-[10px] font-medium text-[#5f6368]">
                        {t(lang, 'মোট বিক্রি', 'Total')}
                      </span>
                      <span className="text-sm font-semibold tabular-nums text-[#1f1f1f]">
                        {formatCompactTaka(summary.totalRevenue)}
                      </span>
                    </div>
                  </div>

                  <div className="space-y-2 pt-2 border-t border-[#e8edf5]">
                    {channelItems.map((item) => (
                      <div key={item.channel} className="flex items-center justify-between gap-2 text-xs">
                        <span className="inline-flex items-center gap-2 min-w-0">
                          <span
                            className={`w-2.5 h-2.5 rounded-full shrink-0 ${CHANNEL_DOT_CLASS[item.channel] || 'bg-[#5f6368]'}`}
                          />
                          <span className="text-[#1f1f1f] font-medium truncate">
                            {lang === 'bn' ? item.labelBn : item.labelEn}
                          </span>
                          <span className="text-[#5f6368] tabular-nums shrink-0">
                            ({item.orders})
                          </span>
                        </span>
                        <span className="tabular-nums text-[#444746] whitespace-nowrap shrink-0">
                          <strong className="text-[#1f1f1f]">{formatTaka(item.revenue)}</strong>{' '}
                          · {item.sharePct}%
                        </span>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          </div>
        )}

        {/* Order Status Breakdown Footer */}
        <div className="pt-4 border-t border-[#e0e3e7] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 min-w-0">
            {statusItems.map((item) => {
              const pct = rangeOrders.length > 0 ? Math.round((item.count / totalStatusCount) * 100) : 0;
              return (
                <div key={item.status} className="flex items-center gap-2 text-xs">
                  <span
                    className={`w-2 h-2 rounded-full shrink-0 ${STATUS_DOT_CLASS[item.status] || 'bg-[#5f6368]'}`}
                  />
                  <span className="text-[#444746]">
                    {lang === 'bn' ? item.labelBn : item.labelEn}:
                  </span>
                  <span className="font-semibold tabular-nums text-[#1f1f1f]">{item.count}</span>
                  {item.count > 0 && (
                    <span className="text-[#5f6368] tabular-nums">({pct}%)</span>
                  )}
                </div>
              );
            })}
          </div>

          <div className="flex items-center gap-4 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('accounting')}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#0b57d0] hover:underline whitespace-nowrap"
            >
              {t(lang, 'অ্যাকাউন্টিং ও লাভ', 'Accounting & Profit')}
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onNavigate('orders')}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#444746] hover:text-[#1f1f1f] hover:underline whitespace-nowrap"
            >
              {t(lang, 'সব অর্ডার দেখুন', 'View all orders')}
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
