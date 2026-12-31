import { useMemo, useState } from 'react';
import { ArrowRight, MessageSquare, Package, RefreshCw, ShoppingBag, Sparkles, Users } from 'lucide-react';
import type {
  Appointment,
  Conversation,
  FollowUp,
  LanguageCode,
  NavTab,
  Order,
  Product,
  WorkspaceProfile,
} from '../types';
import { AIPRAKTOR_FEATURES, t } from '../lib/i18n';
import { calculateCostComparison, formatTaka } from '../utils/commerce';
import { SalesPerformanceChart } from './SalesPerformanceChart';
import { WeeklyChannelTrendChart } from './WeeklyChannelTrendChart';

interface OverviewViewProps {
  lang: LanguageCode;
  workspace: WorkspaceProfile;
  products: Product[];
  conversations: Conversation[];
  orders: Order[];
  followups: FollowUp[];
  appointments: Appointment[];
  onNavigate: (tab: NavTab) => void;
}

export function OverviewView({
  lang,
  workspace,
  products,
  conversations,
  orders,
  followups,
  appointments,
  onNavigate,
}: OverviewViewProps) {
  const [monthlyReplies, setMonthlyReplies] = useState(12000);
  const [moderatorCount, setModeratorCount] = useState(2);
  const [moderatorSalary, setModeratorSalary] = useState(15000);

  const cost = useMemo(
    () =>
      calculateCostComparison({
        monthlyReplies,
        moderatorSalary,
        moderatorsNeeded: moderatorCount,
        aiCostPerReply: workspace.costPerReply || 1.5,
      }),
    [monthlyReplies, moderatorSalary, moderatorCount, workspace.costPerReply]
  );

  const handoffCount = conversations.filter((c) => c.status === 'human_needed').length;
  const openOrdersCount = orders.filter((o) => o.status === 'pending' || o.status === 'confirmed').length;
  const lowStockCount = products.filter((p) => p.stock <= p.lowStockThreshold).length;
  const pendingFollowUps = followups.filter((f) => f.status === 'pending').length;
  const totalRevenue = orders
    .filter((o) => o.status !== 'cancelled')
    .reduce((sum, o) => sum + o.totalAmount, 0);

  const creditTotal = Math.max(workspace.creditsRemaining + workspace.totalRepliesUsed, 1);
  const creditPct = Math.round((workspace.creditsRemaining / creditTotal) * 100);

  return (
    <div className="space-y-8">
      {/* Hero Banner */}
      <section className="bg-white rounded-3xl border border-[#e0e3e7] p-6 lg:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
        <div className="max-w-2xl space-y-2.5">
          <p className="text-xs font-medium text-[#0b57d0]">
            {t(lang, 'অমনিচ্যানেল AI কমার্স অটোমেশন', 'Omnichannel AI Commerce Automation')}
            {' · '}
            {t(lang, 'Messenger · Instagram · WhatsApp', 'Messenger · Instagram · WhatsApp')}
          </p>
          <h2 className="text-[28px] lg:text-[34px] font-bold tracking-tight text-[#1f1f1f] leading-tight text-balance">
            {t(lang, 'ব্যবসা চালান আপনি, ঝামেলা সামলাবে AI', 'You run the business, AI handles the hassle')}
          </h2>
          <p className="text-[15px] text-[#444746] leading-relaxed">
            {t(
              lang,
              'রাত ৩টার কাস্টমার মেসেজ, ছবির দাম খোঁজা, ভয়েস নোট শোনা, স্টক চেক, অর্ডার কালেকশন এবং কুরিয়ার বুকিং — সবকিছু এক জায়গায় Google Material UI ও Gemini AI দিয়ে।',
              'Handle late-night inquiries, photo price checks, voice notes, live stock lookups, automatic order capture, and courier booking from one clean Gemini-powered workspace.'
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('inbox')}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#0b57d0] text-white text-sm font-medium hover:bg-[#0842a0] transition-colors whitespace-nowrap"
          >
            <MessageSquare className="w-4 h-4" />
            {t(lang, 'AI ইনবক্স খুলুন', 'Launch AI Inbox')}
          </button>
          <button
            type="button"
            onClick={() => onNavigate('orders')}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#e8f0fe] text-[#041e49] text-sm font-medium hover:bg-[#d3e3fd] transition-colors whitespace-nowrap"
          >
            <ShoppingBag className="w-4 h-4" />
            {t(lang, 'অর্ডার ও কুরিয়ার', 'Orders & Courier')}
          </button>
          <button
            type="button"
            onClick={() => onNavigate('integrations')}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full border border-[#c4c7c5] bg-white text-[#1f1f1f] text-sm font-medium hover:bg-[#f0f4f9] transition-colors whitespace-nowrap"
          >
            <Sparkles className="w-4 h-4 text-[#0b57d0]" />
            {t(lang, 'ওয়েবহুক টেস্ট', 'Webhook Test')}
          </button>
        </div>
      </section>

      {/* KPI Row */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <button
          type="button"
          onClick={() => onNavigate('inbox')}
          className="text-left bg-white rounded-2xl border border-[#e0e3e7] p-5 hover:border-[#0b57d0]/40 transition-colors"
        >
          <div className="flex items-center justify-between text-[#444746] mb-3">
            <span className="text-xs font-medium">{t(lang, 'অ্যাক্টিভ চ্যাট ও হ্যান্ডঅফ', 'Active Conversations')}</span>
            <MessageSquare className="w-4 h-4" />
          </div>
          <p className="text-3xl font-semibold tabular-nums text-[#1f1f1f]">{conversations.length}</p>
          <p className="text-xs text-[#444746] mt-1.5 tabular-nums">
            {handoffCount > 0
              ? t(lang, `${handoffCount}টি হিউম্যান ট্রান্সফার দরকার`, `${handoffCount} need human attention`)
              : t(lang, 'সবগুলো AI সামলাচ্ছে', 'All handled by AI')}
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('orders')}
          className="text-left bg-white rounded-2xl border border-[#e0e3e7] p-5 hover:border-[#0b57d0]/40 transition-colors"
        >
          <div className="flex items-center justify-between text-[#444746] mb-3">
            <span className="text-xs font-medium">{t(lang, 'মোট অর্ডার ও আয়', 'Orders & Revenue')}</span>
            <ShoppingBag className="w-4 h-4" />
          </div>
          <p className="text-3xl font-semibold tabular-nums text-[#1f1f1f]">{formatTaka(totalRevenue)}</p>
          <p className="text-xs text-[#444746] mt-1.5 tabular-nums">
            {openOrdersCount} {t(lang, 'টি কুরিয়ার বুকিং বাকি', 'ready for courier')} · {orders.length} {t(lang, 'মোট', 'total')}
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('inventory')}
          className="text-left bg-white rounded-2xl border border-[#e0e3e7] p-5 hover:border-[#0b57d0]/40 transition-colors"
        >
          <div className="flex items-center justify-between text-[#444746] mb-3">
            <span className="text-xs font-medium">{t(lang, 'ইনভেন্টরি ও স্টক অ্যালার্ট', 'Inventory SKUs')}</span>
            <Package className="w-4 h-4" />
          </div>
          <p className="text-3xl font-semibold tabular-nums text-[#1f1f1f]">{products.length}</p>
          <p className="text-xs mt-1.5 tabular-nums text-[#444746]">
            {lowStockCount > 0
              ? t(lang, `${lowStockCount}টি প্রোডাক্টের স্টক কম`, `${lowStockCount} low stock alert`)
              : t(lang, 'সব প্রোডাক্ট স্টকে আছে', 'All SKUs healthy')}
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('followups')}
          className="text-left bg-white rounded-2xl border border-[#e0e3e7] p-5 hover:border-[#0b57d0]/40 transition-colors"
        >
          <div className="flex items-center justify-between text-[#444746] mb-3">
            <span className="text-xs font-medium">{t(lang, 'ফলো-আপ ও বুকিং', 'Follow-ups & Bookings')}</span>
            <RefreshCw className="w-4 h-4" />
          </div>
          <p className="text-3xl font-semibold tabular-nums text-[#1f1f1f]">{pendingFollowUps + appointments.length}</p>
          <p className="text-xs text-[#444746] mt-1.5 tabular-nums">
            {pendingFollowUps} {t(lang, 'টি ফলো-আপ', 'follow-ups')} · {appointments.length} {t(lang, 'টি বুকিং', 'bookings')}
          </p>
        </button>
      </section>

      {/* Sales Performance Analytics (Recharts) */}
      <SalesPerformanceChart
        lang={lang}
        orders={orders}
        products={products}
        onNavigate={onNavigate}
      />

      {/* Comparative Weekly Sales & Chat Inquiry Trend (Facebook & WhatsApp) */}
      <WeeklyChannelTrendChart
        lang={lang}
        workspace={workspace}
        orders={orders}
        conversations={conversations}
        onNavigate={onNavigate}
      />

      {/* 12 Core RUcommerce Solutions Matrix */}
      <section className="bg-white rounded-3xl border border-[#e0e3e7] overflow-hidden">
        <div className="px-6 py-5 border-b border-[#e0e3e7] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="text-[18px] font-semibold text-[#1f1f1f]">
              {t(lang, 'RUcommerce কী কী সমস্যা সমাধান করে?', '12 Business Problems Solved by RUcommerce')}
            </h3>
            <p className="text-xs text-[#444746] mt-0.5">
              {t(lang, 'যেকোনো সুবিধায় ক্লিক করে সরাসরি লাইভ মডিউলে কাজ করুন।', 'Select any row to jump directly into its live module.')}
            </p>
          </div>
          <span className="text-xs font-mono tabular-nums text-[#444746]">
            {AIPRAKTOR_FEATURES.length} {t(lang, 'টি ফিচার চালু', 'active modules')}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#e0e3e7] bg-[#f8f9fa] text-xs font-medium text-[#444746]">
                <th className="py-3 px-6 w-12">#</th>
                <th className="py-3 px-4">{t(lang, 'ব্যবসায়ীদের সমস্যা', 'Merchant Challenge')}</th>
                <th className="py-3 px-4">{t(lang, 'AI দিয়ে সমাধান', 'Gemini AI Solution')}</th>
                <th className="py-3 px-6 text-right">{t(lang, 'অ্যাকশন', 'Open')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#eef0f2] text-[14px]">
              {AIPRAKTOR_FEATURES.map((feat, idx) => (
                <tr key={feat.id} className="hover:bg-[#f3f6fc]/70 transition-colors">
                  <td className="py-3.5 px-6 text-xs font-mono tabular-nums text-[#5f6368]">
                    {String(idx + 1).padStart(2, '0')}
                  </td>
                  <td className="py-3.5 px-4 text-[#444746]">
                    {lang === 'bn' ? feat.problemBn : feat.problemEn}
                  </td>
                  <td className="py-3.5 px-4 font-medium text-[#1f1f1f]">
                    {lang === 'bn' ? feat.solutionBn : feat.solutionEn}
                  </td>
                  <td className="py-3.5 px-6 text-right">
                    <button
                      type="button"
                      onClick={() => onNavigate(feat.tab)}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-[#0b57d0] hover:underline whitespace-nowrap"
                    >
                      {t(lang, 'ব্যবহার করুন', 'Launch')}
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* AI Credits & Pay-as-you-go Cost Calculator */}
      <section className="grid grid-cols-1 lg:grid-cols-5 gap-6">
        <div className="lg:col-span-3 bg-white rounded-3xl border border-[#e0e3e7] p-6 space-y-5">
          <div>
            <h3 className="text-[18px] font-semibold text-[#1f1f1f]">
              {t(lang, 'খরচ বনাম সাশ্রয় ক্যালকুলেটর', 'Cost-per-Reply & Savings Calculator')}
            </h3>
            <p className="text-xs text-[#444746] mt-0.5">
              {t(
                lang,
                'মাসিক ফি নেই — যতটুকু রিপ্লাই, ততটুকুই খরচ (প্রতি রিপ্লাই প্রায় ১–২ টাকা)।',
                'Pay-as-you-go comparison against manual moderator staffing.'
              )}
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-[#444746]">
                {t(lang, 'মাসিক রিপ্লাই', 'Monthly replies')}
              </span>
              <input
                type="number"
                min={500}
                step={500}
                value={monthlyReplies}
                onChange={(e) => setMonthlyReplies(Math.max(500, Number(e.target.value) || 500))}
                className="w-full px-3.5 py-2 rounded-xl border border-[#c4c7c5] text-sm font-mono tabular-nums focus:outline-none focus:border-[#0b57d0]"
              />
            </label>
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-[#444746]">
                {t(lang, 'মডারেটর সংখ্যা', 'Moderators needed')}
              </span>
              <input
                type="number"
                min={1}
                max={20}
                value={moderatorCount}
                onChange={(e) => setModeratorCount(Math.max(1, Number(e.target.value) || 1))}
                className="w-full px-3.5 py-2 rounded-xl border border-[#c4c7c5] text-sm font-mono tabular-nums focus:outline-none focus:border-[#0b57d0]"
              />
            </label>
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-[#444746]">
                {t(lang, 'গড় বেতন (৳)', 'Avg salary (৳)')}
              </span>
              <input
                type="number"
                min={5000}
                step={1000}
                value={moderatorSalary}
                onChange={(e) => setModeratorSalary(Math.max(0, Number(e.target.value) || 0))}
                className="w-full px-3.5 py-2 rounded-xl border border-[#c4c7c5] text-sm font-mono tabular-nums focus:outline-none focus:border-[#0b57d0]"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-3 border-t border-[#e0e3e7]">
            <div>
              <p className="text-xs text-[#444746]">{t(lang, 'মডারেটর খরচ', 'Human team cost')}</p>
              <p className="text-xl font-semibold tabular-nums text-[#1f1f1f] mt-1">
                {formatTaka(cost.humanMonthlyCost)}
              </p>
              <p className="text-xs text-[#5f6368] tabular-nums">
                ৳{cost.humanCostPerReply.toFixed(2)} / {t(lang, 'রিপ্লাই', 'reply')}
              </p>
            </div>
            <div>
              <p className="text-xs text-[#444746]">{t(lang, 'RUcommerce খরচ', 'RUcommerce AI cost')}</p>
              <p className="text-xl font-semibold tabular-nums text-[#0b57d0] mt-1">
                {formatTaka(cost.aiMonthlyCost)}
              </p>
              <p className="text-xs text-[#5f6368] tabular-nums">
                ৳{workspace.costPerReply.toFixed(2)} / {t(lang, 'রিপ্লাই', 'reply')}
              </p>
            </div>
            <div>
              <p className="text-xs text-[#444746]">{t(lang, 'মাসিক সাশ্রয়', 'Estimated savings')}</p>
              <p className="text-xl font-semibold tabular-nums text-[#146c2e] mt-1">
                {formatTaka(cost.monthlySavings)}
              </p>
              <p className="text-xs text-[#146c2e] tabular-nums">
                {cost.savingsPercent}% {t(lang, 'কম খরচ', 'lower cost')}
              </p>
            </div>
          </div>
        </div>

        {/* AI Credit Meter */}
        <div className="lg:col-span-2 bg-white rounded-3xl border border-[#e0e3e7] p-6 flex flex-col justify-between gap-5">
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-[18px] font-semibold text-[#1f1f1f]">
                {t(lang, 'AI ক্রেডিট ব্যালেন্স', 'AI Credit Balance')}
              </h3>
              <Users className="w-4 h-4 text-[#444746]" />
            </div>
            <p className="text-4xl font-semibold tabular-nums text-[#1f1f1f]">
              {workspace.creditsRemaining.toLocaleString('en-IN')}
            </p>
            <p className="text-xs text-[#444746] tabular-nums">
              {t(lang, 'ব্যবহৃত রিপ্লাই', 'Replies used')}: {workspace.totalRepliesUsed.toLocaleString('en-IN')}
            </p>
            <div className="w-full h-2.5 rounded-full bg-[#e8edf5] overflow-hidden">
              <div
                className="h-full rounded-full bg-[#0b57d0] transition-all"
                style={{ width: `${Math.min(100, Math.max(4, creditPct))}%` }}
              />
            </div>
          </div>

          <div className="space-y-2.5 pt-3 border-t border-[#e0e3e7]">
            <p className="text-xs text-[#444746]">
              {t(
                lang,
                'অটো-রিপ্লাই চালু আছে — ২৪ ঘণ্টা Messenger, Instagram ও WhatsApp-এ সাড়া দিচ্ছে।',
                '24/7 auto-reply stays active across Messenger, Instagram, WhatsApp, and Comments.'
              )}
            </p>
            <button
              type="button"
              onClick={() => onNavigate('agent')}
              className="text-sm font-medium text-[#0b57d0] hover:underline inline-flex items-center gap-1.5"
            >
              {t(lang, 'AI এজেন্ট কনফিগার করুন', 'Configure AI Sales Agent')}
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
