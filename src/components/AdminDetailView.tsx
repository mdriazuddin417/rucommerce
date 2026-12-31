import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Ban,
  CheckCircle2,
  Clock,
  ExternalLink,
  Globe,
  MessageSquare,
  Package,
  Pencil,
  RefreshCw,
  ShoppingBag,
  Sparkles,
  Store,
  Users,
} from 'lucide-react';
import type { LanguageCode, MerchantAdmin, SubscriptionPlan } from '../types';
import type { WorkspaceSnapshot } from '../hooks/useWorkspaceData';
import { t } from '../lib/i18n';
import { SOCIAL_CHANNEL_DEFINITIONS } from '../utils/channels';

interface AdminDetailViewProps {
  lang: LanguageCode;
  admin: MerchantAdmin;
  isSandbox: boolean;
  onBack: () => void;
  onEdit: (admin: MerchantAdmin) => void;
  onToggleStatus: (admin: MerchantAdmin) => void;
  onOpenAdminPanel?: (admin: MerchantAdmin) => void | Promise<void>;
  onLoadSnapshot: (
    admin: MerchantAdmin
  ) => Promise<{ snapshot: WorkspaceSnapshot | null; notYetSignedIn?: boolean; error?: string }>;
}

type DetailTab = 'overview' | 'orders' | 'inventory' | 'inbox_crm' | 'ops';

const PLAN_LABEL: Record<SubscriptionPlan, string> = {
  payg: 'Pay-As-You-Go',
  starter: 'Starter (Legacy)',
  growth: 'Growth (Legacy)',
  pro: 'Pro (Legacy)',
};

function formatTaka(val: number): string {
  return `৳${Math.round(val).toLocaleString('en-US')}`;
}

export function AdminDetailView({
  lang,
  admin,
  isSandbox,
  onBack,
  onEdit,
  onToggleStatus,
  onOpenAdminPanel,
  onLoadSnapshot,
}: AdminDetailViewProps) {
  const [tab, setTab] = useState<DetailTab>('overview');
  const [loading, setLoading] = useState(true);
  const [notYetSignedIn, setNotYetSignedIn] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<WorkspaceSnapshot | null>(null);

  const loadData = async () => {
    setLoading(true);
    setError(null);
    setNotYetSignedIn(false);
    const res = await onLoadSnapshot(admin);
    if (res.error) setError(res.error);
    if (res.notYetSignedIn) setNotYetSignedIn(true);
    setSnapshot(res.snapshot);
    setLoading(false);
  };

  useEffect(() => {
    void loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [admin.id, admin.linkedUid]);

  const analytics = useMemo(() => {
    if (!snapshot) return null;
    const totalRevenue = snapshot.orders
      .filter((o) => o.status !== 'cancelled')
      .reduce((sum, o) => sum + (o.totalAmount || 0), 0);
    const orderStatusCounts = {
      pending: snapshot.orders.filter((o) => o.status === 'pending').length,
      confirmed: snapshot.orders.filter((o) => o.status === 'confirmed').length,
      booked: snapshot.orders.filter((o) => o.status === 'booked').length,
      delivered: snapshot.orders.filter((o) => o.status === 'delivered').length,
      cancelled: snapshot.orders.filter((o) => o.status === 'cancelled').length,
    };
    const channelCounts = {
      messenger: snapshot.conversations.filter((c) => c.channel === 'messenger').length,
      instagram: snapshot.conversations.filter((c) => c.channel === 'instagram').length,
      whatsapp: snapshot.conversations.filter((c) => c.channel === 'whatsapp').length,
      comment: snapshot.conversations.filter((c) => c.channel === 'comment').length,
    };
    const handoffs = snapshot.conversations.filter((c) => c.status === 'human_needed').length;
    const lowStock = snapshot.products.filter((p) => p.stock <= (p.lowStockThreshold ?? 5)).length;
    const totalCustomerSpend = snapshot.customers.reduce((sum, c) => sum + (c.totalSpent || 0), 0);
    const creditsUsed = snapshot.workspace.totalRepliesUsed || 0;
    const creditsRemaining = snapshot.workspace.creditsRemaining ?? admin.creditsAllocated;
    const creditsTotal = Math.max(1, creditsUsed + creditsRemaining);
    const usagePct = Math.min(100, Math.round((creditsUsed / creditsTotal) * 100));

    return {
      totalRevenue,
      orderStatusCounts,
      channelCounts,
      handoffs,
      lowStock,
      totalCustomerSpend,
      creditsUsed,
      creditsRemaining,
      usagePct,
    };
  }, [admin.creditsAllocated, snapshot]);

  return (
    <div className="space-y-6">
      {/* Top Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-white border border-[#c4c7c5] hover:bg-[#f3f6fc] text-sm font-medium text-[#1f1f1f] transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          {t(lang, 'অ্যাডমিন লিস্টে ফিরুন', 'Back to Admin List')}
        </button>

        <div className="flex flex-wrap items-center gap-2">
          {onOpenAdminPanel && (
            <button
              type="button"
              onClick={() => void onOpenAdminPanel(admin)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#0b57d0] hover:bg-[#0842a0] text-white text-xs font-medium whitespace-nowrap transition-colors"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              {t(lang, 'অ্যাডমিন প্যানেল', 'Admin Panel')}
            </button>
          )}
          <button
            type="button"
            onClick={() => void loadData()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white border border-[#c4c7c5] hover:bg-[#f3f6fc] text-xs font-medium text-[#444746]"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            {t(lang, 'রিফ্রেশ', 'Refresh')}
          </button>
          <button
            type="button"
            onClick={() => onEdit(admin)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[#f3f6fc] hover:bg-[#e8edf5] text-[#1f1f1f] text-xs font-medium"
          >
            <Pencil className="w-3.5 h-3.5" />
            {t(lang, 'এডিট', 'Edit')}
          </button>
          <button
            type="button"
            onClick={() => onToggleStatus(admin)}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-medium ${
              admin.status === 'active'
                ? 'bg-[#fef7e0] text-[#b06000] hover:bg-[#fcefc7]'
                : 'bg-[#e6f4ea] text-[#137333] hover:bg-[#d2ebd9]'
            }`}
          >
            {admin.status === 'active' ? (
              <>
                <Ban className="w-3.5 h-3.5" />
                {t(lang, 'স্থগিত করুন', 'Suspend')}
              </>
            ) : (
              <>
                <CheckCircle2 className="w-3.5 h-3.5" />
                {t(lang, 'চালু করুন', 'Activate')}
              </>
            )}
          </button>
        </div>
      </div>

      {/* Merchant Summary Header */}
      <div className="bg-white border border-[#e0e3e7] rounded-3xl p-5 lg:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
        <div className="flex items-start gap-4 min-w-0">
          <div className="w-12 h-12 rounded-2xl bg-[#d3e3fd] text-[#0b57d0] flex items-center justify-center shrink-0">
            <Store className="w-6 h-6" />
          </div>
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-[22px] font-semibold text-[#1f1f1f] truncate">{admin.businessName}</h2>
              <span
                className={`px-2.5 py-0.5 rounded-full text-xs font-medium ${
                  admin.status === 'active'
                    ? 'bg-[#e6f4ea] text-[#137333]'
                    : 'bg-[#f9dedc] text-[#b3261e]'
                }`}
              >
                {admin.status === 'active' ? t(lang, 'সক্রিয়', 'Active') : t(lang, 'স্থগিত', 'Suspended')}
              </span>
              <span className="px-2.5 py-0.5 rounded-full bg-[#eef2f8] text-[#0b57d0] text-xs font-medium">
                {PLAN_LABEL[admin.subscriptionPlan]}
              </span>
            </div>
            <p className="text-sm text-[#5f6368] truncate">{admin.email}</p>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#5f6368] pt-1">
              <span className="capitalize">{admin.businessType}</span>
              <span>
                {admin.linkedUid
                  ? `${t(lang, 'Google সংযুক্ত', 'Google Linked')}`
                  : t(lang, 'প্রথম লগইনের অপেক্ষায়', 'Pending first login')}
              </span>
              {admin.lastLoginAt && (
                <span>
                  {t(lang, 'সর্বশেষ লগইন:', 'Last login:')} {new Date(admin.lastLoginAt).toLocaleDateString()}
                </span>
              )}
              {admin.allowedDomain && (
                <span className="inline-flex items-center gap-1">
                  <Globe className="w-3.5 h-3.5" />
                  {admin.allowedDomain}
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="text-left lg:text-right shrink-0 border-t lg:border-t-0 pt-3 lg:pt-0 border-[#e0e3e7]">
          <p className="text-xs text-[#5f6368]">{t(lang, 'বরাদ্দ AI ক্রেডিট', 'Allocated AI Credits')}</p>
          <p className="text-2xl font-semibold font-mono tabular-nums text-[#0b57d0]">
            {admin.creditsAllocated.toLocaleString()}
          </p>
        </div>
      </div>

      {/* Loading / Error / Pending First Login */}
      {loading && (
        <div className="bg-white border border-[#e0e3e7] rounded-3xl p-10 text-center space-y-3">
          <div className="w-9 h-9 rounded-full border-2 border-[#d3e3fd] border-t-[#0b57d0] animate-spin mx-auto" />
          <p className="text-sm text-[#444746]">
            {t(lang, 'মার্চেন্টের ড্যাশবোর্ড ও অ্যানালিটিক্স লোড হচ্ছে...', 'Loading merchant dashboard and analytics...')}
          </p>
        </div>
      )}

      {!loading && error && (
        <div className="px-4 py-3 rounded-2xl bg-[#f9dedc] text-[#b3261e] text-sm">{error}</div>
      )}

      {!loading && !error && notYetSignedIn && (
        <div className="bg-white border border-[#e0e3e7] rounded-3xl p-8 text-center space-y-3">
          <div className="w-11 h-11 rounded-2xl bg-[#eef2f8] text-[#0b57d0] flex items-center justify-center mx-auto">
            <Clock className="w-5 h-5" />
          </div>
          <h3 className="text-base font-semibold text-[#1f1f1f]">
            {t(lang, 'এই অ্যাডমিন এখনও প্রথমবার Google দিয়ে লগইন করেননি', 'Merchant has not signed in yet')}
          </h3>
          <p className="text-sm text-[#5f6368] max-w-md mx-auto">
            {t(
              lang,
              `${admin.email} দিয়ে প্রথমবার সাইন ইন করলেই তার প্রোডাক্ট, অর্ডার, চ্যাট, CRM ও অ্যানালিটিক্স এখানে লাইভ দেখা যাবে।`,
              `Once ${admin.email} signs in with Google, their live orders, inventory, AI inbox, CRM, and analytics will appear here automatically.`
            )}
          </p>
          <div className="pt-3 grid grid-cols-1 sm:grid-cols-3 gap-3 max-w-2xl mx-auto text-left">
            <div className="rounded-2xl bg-[#f8f9fa] border border-[#e0e3e7] p-3.5">
              <p className="text-[11px] text-[#5f6368]">{t(lang, 'প্ল্যান ও ক্রেডিট', 'Plan & Credits')}</p>
              <p className="text-sm font-semibold text-[#1f1f1f] mt-0.5">
                {PLAN_LABEL[admin.subscriptionPlan]} · {admin.creditsAllocated.toLocaleString()}
              </p>
            </div>
            <div className="rounded-2xl bg-[#f8f9fa] border border-[#e0e3e7] p-3.5">
              <p className="text-[11px] text-[#5f6368]">{t(lang, 'ডোমেইন', 'Allowed Domain')}</p>
              <p className="text-sm font-medium text-[#1f1f1f] mt-0.5 truncate">
                {admin.allowedDomain || '—'}
              </p>
            </div>
            <div className="rounded-2xl bg-[#f8f9fa] border border-[#e0e3e7] p-3.5">
              <p className="text-[11px] text-[#5f6368]">Product API URL</p>
              <p className="text-sm font-medium text-[#1f1f1f] mt-0.5 truncate">
                {admin.productApiUrl || '—'}
              </p>
            </div>
          </div>
          {onOpenAdminPanel && (
            <div className="pt-2">
              <button
                type="button"
                onClick={() => void onOpenAdminPanel(admin)}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#0b57d0] hover:bg-[#0842a0] text-white text-sm font-medium transition-colors"
              >
                <ExternalLink className="w-4 h-4" />
                {t(lang, 'অ্যাডমিন প্যানেল খুলুন', 'Open Admin Panel')}
              </button>
            </div>
          )}
        </div>
      )}

      {/* Full Dashboard / Analytics / Overview */}
      {!loading && !error && snapshot && analytics && (
        <>
          {/* 6 KPI Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3">
            <div className="bg-white border border-[#e0e3e7] rounded-2xl p-4">
              <div className="flex items-center justify-between text-[#5f6368]">
                <span className="text-xs">{t(lang, 'মোট আয়', 'Revenue')}</span>
                <ShoppingBag className="w-4 h-4 text-[#137333]" />
              </div>
              <p className="mt-1.5 text-xl font-semibold font-mono tabular-nums text-[#1f1f1f]">
                {formatTaka(analytics.totalRevenue)}
              </p>
            </div>

            <div className="bg-white border border-[#e0e3e7] rounded-2xl p-4">
              <div className="flex items-center justify-between text-[#5f6368]">
                <span className="text-xs">{t(lang, 'মোট অর্ডার', 'Orders')}</span>
                <ShoppingBag className="w-4 h-4 text-[#0b57d0]" />
              </div>
              <p className="mt-1.5 text-xl font-semibold font-mono tabular-nums text-[#1f1f1f]">
                {snapshot.orders.length}
              </p>
              <p className="text-[11px] text-[#5f6368] mt-0.5">
                {analytics.orderStatusCounts.delivered} {t(lang, 'ডেলিভার্ড', 'delivered')}
              </p>
            </div>

            <div className="bg-white border border-[#e0e3e7] rounded-2xl p-4">
              <div className="flex items-center justify-between text-[#5f6368]">
                <span className="text-xs">{t(lang, 'চ্যাট ও হ্যান্ডঅফ', 'Chats')}</span>
                <MessageSquare className="w-4 h-4 text-[#0b57d0]" />
              </div>
              <p className="mt-1.5 text-xl font-semibold font-mono tabular-nums text-[#1f1f1f]">
                {snapshot.conversations.length}
              </p>
              <p className="text-[11px] text-[#b06000] mt-0.5">
                {analytics.handoffs} {t(lang, 'হিউম্যান দরকার', 'handoffs')}
              </p>
            </div>

            <div className="bg-white border border-[#e0e3e7] rounded-2xl p-4">
              <div className="flex items-center justify-between text-[#5f6368]">
                <span className="text-xs">{t(lang, 'প্রোডাক্ট', 'Products')}</span>
                <Package className="w-4 h-4 text-[#0b57d0]" />
              </div>
              <p className="mt-1.5 text-xl font-semibold font-mono tabular-nums text-[#1f1f1f]">
                {snapshot.products.length}
              </p>
              <p className="text-[11px] text-[#b3261e] mt-0.5">
                {analytics.lowStock} {t(lang, 'লো-স্টক', 'low stock')}
              </p>
            </div>

            <div className="bg-white border border-[#e0e3e7] rounded-2xl p-4">
              <div className="flex items-center justify-between text-[#5f6368]">
                <span className="text-xs">{t(lang, 'কাস্টমার CRM', 'Customers')}</span>
                <Users className="w-4 h-4 text-[#0b57d0]" />
              </div>
              <p className="mt-1.5 text-xl font-semibold font-mono tabular-nums text-[#1f1f1f]">
                {snapshot.customers.length}
              </p>
              <p className="text-[11px] text-[#5f6368] mt-0.5">
                {formatTaka(analytics.totalCustomerSpend)} LTV
              </p>
            </div>

            <div className="bg-white border border-[#e0e3e7] rounded-2xl p-4">
              <div className="flex items-center justify-between text-[#5f6368]">
                <span className="text-xs">{t(lang, 'AI ক্রেডিট', 'AI Credits')}</span>
                <Sparkles className="w-4 h-4 text-[#0b57d0]" />
              </div>
              <p className="mt-1.5 text-xl font-semibold font-mono tabular-nums text-[#0b57d0]">
                {analytics.creditsRemaining.toLocaleString()}
              </p>
              <p className="text-[11px] text-[#5f6368] mt-0.5">
                {analytics.creditsUsed.toLocaleString()} {t(lang, 'ব্যবহৃত', 'used')} ({analytics.usagePct}%)
              </p>
            </div>
          </div>

          {/* Section Tabs */}
          <div className="overflow-x-auto max-w-full">
            <div className="inline-flex items-center p-1 rounded-full bg-[#eef2f8] border border-[#e0e3e7] whitespace-nowrap">
              {([
                { id: 'overview', bn: 'ওভারভিউ ও অ্যানালিটিক্স', en: 'Overview & Analytics' },
                { id: 'orders', bn: `অর্ডার (${snapshot.orders.length})`, en: `Orders (${snapshot.orders.length})` },
                { id: 'inventory', bn: `ইনভেন্টরি (${snapshot.products.length})`, en: `Inventory (${snapshot.products.length})` },
                { id: 'inbox_crm', bn: `ইনবক্স ও CRM`, en: 'Inbox & CRM' },
                { id: 'ops', bn: 'KB, ফলো-আপ ও বুকিং', en: 'KB, Follow-ups & Bookings' },
              ] as const).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`px-4 py-1.5 rounded-full text-xs font-medium transition-colors ${
                    tab === item.id
                      ? 'bg-white text-[#0b57d0] shadow-xs'
                      : 'text-[#444746] hover:text-[#1f1f1f]'
                  }`}
                >
                  {t(lang, item.bn, item.en)}
                </button>
              ))}
            </div>
          </div>

          {/* OVERVIEW & ANALYTICS TAB */}
          {tab === 'overview' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* Order Status Breakdown */}
              <div className="bg-white border border-[#e0e3e7] rounded-3xl p-5 space-y-4">
                <h3 className="text-sm font-semibold text-[#1f1f1f]">
                  {t(lang, 'অর্ডার স্ট্যাটাস বিশ্লেষণ', 'Order Status Breakdown')}
                </h3>
                <div className="space-y-3">
                  {([
                    { key: 'pending', label: t(lang, 'পেন্ডিং', 'Pending'), color: 'bg-[#fbbc04]' },
                    { key: 'confirmed', label: t(lang, 'কনফার্মড', 'Confirmed'), color: 'bg-[#4285f4]' },
                    { key: 'booked', label: t(lang, 'কুরিয়ার বুকড', 'Booked'), color: 'bg-[#0b57d0]' },
                    { key: 'delivered', label: t(lang, 'ডেলিভার্ড', 'Delivered'), color: 'bg-[#34a853]' },
                    { key: 'cancelled', label: t(lang, 'বাতিল', 'Cancelled'), color: 'bg-[#ea4335]' },
                  ] as const).map(({ key, label, color }) => {
                    const count = analytics.orderStatusCounts[key];
                    const total = Math.max(1, snapshot.orders.length);
                    const pct = Math.round((count / total) * 100);
                    return (
                      <div key={key} className="space-y-1">
                        <div className="flex justify-between text-xs">
                          <span className="text-[#444746] font-medium">{label}</span>
                          <span className="font-mono tabular-nums text-[#1f1f1f]">
                            {count} ({pct}%)
                          </span>
                        </div>
                        <div className="h-2 rounded-full bg-[#eef2f8] overflow-hidden">
                          <div className={`h-full rounded-full ${color}`} style={{ width: `${pct}%` }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Channel Breakdown + Workspace Config */}
              <div className="space-y-4">
                <div className="bg-white border border-[#e0e3e7] rounded-3xl p-5 space-y-4">
                  <h3 className="text-sm font-semibold text-[#1f1f1f]">
                    {t(lang, 'চ্যানেল অনুযায়ী চ্যাট', 'Conversations by Channel')}
                  </h3>
                  <div className="space-y-3">
                    {([
                      { key: 'messenger', label: 'Messenger', color: 'bg-[#0b57d0]' },
                      { key: 'whatsapp', label: 'WhatsApp', color: 'bg-[#137333]' },
                      { key: 'instagram', label: 'Instagram', color: 'bg-[#c5221f]' },
                      { key: 'comment', label: 'Comments', color: 'bg-[#5f6368]' },
                    ] as const).map(({ key, label, color }) => {
                      const count = analytics.channelCounts[key];
                      const total = Math.max(1, snapshot.conversations.length);
                      const pct = Math.round((count / total) * 100);
                      return (
                        <div key={key} className="space-y-1">
                          <div className="flex justify-between text-xs">
                            <span className="text-[#444746] font-medium">{label}</span>
                            <span className="font-mono tabular-nums text-[#1f1f1f]">
                              {count} ({pct}%)
                            </span>
                          </div>
                          <div className="h-2 rounded-full bg-[#eef2f8] overflow-hidden">
                            <div className={`h-full rounded-full ${color}`} style={{ width: `${pct}%` }} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="bg-white border border-[#e0e3e7] rounded-3xl p-5 space-y-2.5 text-xs">
                  <h3 className="text-sm font-semibold text-[#1f1f1f] mb-1">
                    {t(lang, 'AI এজেন্ট ও ইন্টিগ্রেশন তথ্য', 'AI Agent & Integration Config')}
                  </h3>
                  <div className="flex justify-between gap-3">
                    <span className="text-[#5f6368]">{t(lang, 'অটো-রিপ্লাই', 'Auto-reply')}</span>
                    <span className="font-medium text-[#1f1f1f]">
                      {snapshot.workspace.autoReplyEnabled ? t(lang, 'চালু', 'Enabled') : t(lang, 'বন্ধ', 'Paused')}
                    </span>
                  </div>
                  <div className="flex justify-between gap-3">
                    <span className="text-[#5f6368]">{t(lang, 'টোন ও ভাষা', 'Tone & Lang')}</span>
                    <span className="font-medium text-[#1f1f1f] capitalize">
                      {snapshot.workspace.agentTone} · {snapshot.workspace.defaultLang.toUpperCase()}
                    </span>
                  </div>
                  <div className="flex justify-between gap-3">
                    <span className="text-[#5f6368]">{t(lang, 'ডেলিভারি চার্জ', 'Delivery Fees')}</span>
                    <span className="font-mono text-[#1f1f1f]">
                      ৳{snapshot.workspace.deliveryInsideDhaka} / ৳{snapshot.workspace.deliveryOutsideDhaka}
                    </span>
                  </div>
                  <div className="flex justify-between gap-3">
                    <span className="text-[#5f6368]">Widget Key</span>
                    <span className="font-mono text-[#0b57d0] truncate">{snapshot.workspace.widgetKey || '—'}</span>
                  </div>
                  <div className="flex justify-between gap-3">
                    <span className="text-[#5f6368]">Product API</span>
                    <span className="font-mono text-[#1f1f1f] truncate max-w-[260px]">
                      {snapshot.workspace.productApiUrl || admin.productApiUrl || '—'}
                    </span>
                  </div>
                  <div className="pt-3 mt-2 border-t border-[#eef0f2] space-y-2">
                    <p className="text-[11px] font-semibold text-[#444746] uppercase tracking-wide">
                      {t(lang, 'সংযুক্ত সোশ্যাল চ্যানেলসমূহ', 'Connected Social Channels')}
                    </p>
                    <div className="grid grid-cols-1 gap-2">
                      {SOCIAL_CHANNEL_DEFINITIONS.map((def) => {
                        const cfg = snapshot.workspace.channels?.[def.id];
                        return (
                          <div
                            key={def.id}
                            className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#f8f9fa] border border-[#e0e3e7]"
                          >
                            <div className="min-w-0">
                              <p className="text-xs font-medium text-[#1f1f1f] truncate">
                                {def.name}
                                {cfg?.accountName ? ` · ${cfg.accountName}` : ''}
                              </p>
                              <p className="text-[11px] font-mono text-[#5f6368] truncate">
                                {cfg?.accountId ? `ID: ${cfg.accountId}` : t(lang, 'সংযুক্ত নয়', 'Not connected')}
                                {cfg?.lastWebhookAt
                                  ? ` · Webhook: ${new Date(cfg.lastWebhookAt).toLocaleString()}`
                                  : ''}
                              </p>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              {cfg?.accountId ? (
                                <>
                                  <span
                                    className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                                      cfg.enabled
                                        ? 'bg-[#e6f4ea] text-[#137333]'
                                        : 'bg-[#fef7e0] text-[#8f4e00]'
                                    }`}
                                  >
                                    {cfg.enabled ? t(lang, 'চালু', 'Active') : t(lang, 'বিরতি', 'Paused')}
                                  </span>
                                  <span
                                    className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                                      cfg.secretConfigured
                                        ? 'bg-[#e8f0fe] text-[#0b57d0]'
                                        : 'bg-[#fce8e6] text-[#c5221f]'
                                    }`}
                                  >
                                    {cfg.secretConfigured
                                      ? t(lang, 'টোকেন সেট', 'Live Token')
                                      : t(lang, 'টোকেন নেই', 'No Token')}
                                  </span>
                                </>
                              ) : (
                                <span className="text-[11px] text-[#5f6368]">—</span>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ORDERS TAB */}
          {tab === 'orders' && (
            <div className="bg-white border border-[#e0e3e7] rounded-3xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-[#f3f6fc] text-[#444746] text-xs font-medium border-b border-[#e0e3e7]">
                    <tr>
                      <th className="py-3 px-4">{t(lang, 'অর্ডার #', 'Order #')}</th>
                      <th className="py-3 px-4">{t(lang, 'কাস্টমার', 'Customer')}</th>
                      <th className="py-3 px-4">{t(lang, 'পণ্য', 'Items')}</th>
                      <th className="py-3 px-4">{t(lang, 'কুরিয়ার', 'Courier')}</th>
                      <th className="py-3 px-4">{t(lang, 'মোট', 'Total')}</th>
                      <th className="py-3 px-4">{t(lang, 'স্ট্যাটাস', 'Status')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#e0e3e7]">
                    {snapshot.orders.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-8 text-center text-[#5f6368]">
                          {t(lang, 'কোনো অর্ডার নেই।', 'No orders yet.')}
                        </td>
                      </tr>
                    ) : (
                      snapshot.orders.map((o) => (
                        <tr key={o.id} className="hover:bg-[#f8f9fa]">
                          <td className="py-3 px-4 font-mono text-xs font-medium">{o.orderNumber}</td>
                          <td className="py-3 px-4">
                            <p className="font-medium text-[#1f1f1f]">{o.customerName}</p>
                            <p className="text-xs text-[#5f6368]">{o.phone}</p>
                          </td>
                          <td className="py-3 px-4 text-xs text-[#444746] max-w-[260px] truncate">{o.itemsSummary}</td>
                          <td className="py-3 px-4 text-xs capitalize">
                            {o.courierProvider === 'none' ? '—' : `${o.courierProvider} (${o.trackingId || 'pending'})`}
                          </td>
                          <td className="py-3 px-4 font-mono tabular-nums font-medium">{formatTaka(o.totalAmount)}</td>
                          <td className="py-3 px-4 capitalize text-xs font-medium">{o.status}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* INVENTORY TAB */}
          {tab === 'inventory' && (
            <div className="bg-white border border-[#e0e3e7] rounded-3xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-[#f3f6fc] text-[#444746] text-xs font-medium border-b border-[#e0e3e7]">
                    <tr>
                      <th className="py-3 px-4">SKU</th>
                      <th className="py-3 px-4">{t(lang, 'প্রোডাক্টের নাম', 'Product')}</th>
                      <th className="py-3 px-4">{t(lang, 'ক্যাটাগরি', 'Category')}</th>
                      <th className="py-3 px-4">{t(lang, 'দাম', 'Price')}</th>
                      <th className="py-3 px-4">{t(lang, 'স্টক', 'Stock')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#e0e3e7]">
                    {snapshot.products.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="py-8 text-center text-[#5f6368]">
                          {t(lang, 'কোনো প্রোডাক্ট নেই।', 'No products yet.')}
                        </td>
                      </tr>
                    ) : (
                      snapshot.products.map((p) => {
                        const isLow = p.stock <= (p.lowStockThreshold ?? 5);
                        return (
                          <tr key={p.id} className="hover:bg-[#f8f9fa]">
                            <td className="py-3 px-4 font-mono text-xs">{p.sku}</td>
                            <td className="py-3 px-4 font-medium text-[#1f1f1f]">{p.name}</td>
                            <td className="py-3 px-4 text-xs text-[#5f6368]">{p.category}</td>
                            <td className="py-3 px-4 font-mono tabular-nums">{formatTaka(p.price)}</td>
                            <td className="py-3 px-4">
                              <span
                                className={`inline-flex px-2.5 py-0.5 rounded-full text-xs font-mono font-medium ${
                                  isLow ? 'bg-[#f9dedc] text-[#b3261e]' : 'bg-[#e6f4ea] text-[#137333]'
                                }`}
                              >
                                {p.stock}
                              </span>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* INBOX & CRM TAB */}
          {tab === 'inbox_crm' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="bg-white border border-[#e0e3e7] rounded-3xl p-5 space-y-3">
                <h3 className="text-sm font-semibold text-[#1f1f1f]">
                  {t(lang, 'সাম্প্রতিক চ্যাটসমূহ', 'Recent Conversations')} ({snapshot.conversations.length})
                </h3>
                {snapshot.conversations.length === 0 ? (
                  <p className="text-xs text-[#5f6368]">{t(lang, 'কোনো চ্যাট নেই।', 'No conversations yet.')}</p>
                ) : (
                  <div className="divide-y divide-[#e0e3e7]">
                    {snapshot.conversations.slice(0, 10).map((c) => (
                      <div key={c.id} className="py-3 space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-sm font-medium text-[#1f1f1f]">{c.customerName}</p>
                          <span className="text-[11px] uppercase text-[#5f6368]">{c.channel} · {c.status.replace('_', ' ')}</span>
                        </div>
                        <p className="text-xs text-[#444746] line-clamp-2">{c.lastMessage}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="bg-white border border-[#e0e3e7] rounded-3xl p-5 space-y-3">
                <h3 className="text-sm font-semibold text-[#1f1f1f]">
                  {t(lang, 'কাস্টমার CRM তালিকা', 'CRM Customers')} ({snapshot.customers.length})
                </h3>
                {snapshot.customers.length === 0 ? (
                  <p className="text-xs text-[#5f6368]">{t(lang, 'কোনো কাস্টমার নেই।', 'No customers yet.')}</p>
                ) : (
                  <div className="divide-y divide-[#e0e3e7]">
                    {snapshot.customers.slice(0, 10).map((c) => (
                      <div key={c.id} className="py-3 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-[#1f1f1f] truncate">{c.name}</p>
                          <p className="text-xs text-[#5f6368] truncate">{c.phone || c.channel}</p>
                        </div>
                        <div className="text-right shrink-0">
                          <p className="text-xs font-mono font-medium text-[#1f1f1f]">{formatTaka(c.totalSpent)}</p>
                          <p className="text-[11px] text-[#5f6368]">{c.totalOrders} orders</p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* KB, FOLLOW-UPS & BOOKINGS TAB */}
          {tab === 'ops' && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              <div className="bg-white border border-[#e0e3e7] rounded-3xl p-5 space-y-3">
                <h3 className="text-sm font-semibold text-[#1f1f1f]">
                  {t(lang, 'নলেজ বেস', 'Knowledge Base')} ({snapshot.kb.length})
                </h3>
                <div className="space-y-2.5">
                  {snapshot.kb.length === 0 ? (
                    <p className="text-xs text-[#5f6368]">{t(lang, 'কোনো তথ্য নেই।', 'No KB entries.')}</p>
                  ) : (
                    snapshot.kb.map((k) => (
                      <div key={k.id} className="p-3 rounded-2xl bg-[#f8f9fa] border border-[#e0e3e7] text-xs space-y-1">
                        <p className="font-semibold text-[#1f1f1f]">{k.question}</p>
                        <p className="text-[#444746]">{k.answer}</p>
                      </div>
                    ))
                  )}
                </div>
              </div>

              <div className="bg-white border border-[#e0e3e7] rounded-3xl p-5 space-y-3">
                <h3 className="text-sm font-semibold text-[#1f1f1f]">
                  {t(lang, 'ফলো-আপ', 'Follow-ups')} ({snapshot.followups.length})
                </h3>
                <div className="space-y-2.5">
                  {snapshot.followups.length === 0 ? (
                    <p className="text-xs text-[#5f6368]">{t(lang, 'কোনো ফলো-আপ নেই।', 'No follow-ups.')}</p>
                  ) : (
                    snapshot.followups.map((f) => (
                      <div key={f.id} className="p-3 rounded-2xl bg-[#f8f9fa] border border-[#e0e3e7] text-xs space-y-1">
                        <div className="flex justify-between gap-2">
                          <span className="font-semibold text-[#1f1f1f]">{f.customerName}</span>
                          <span className="capitalize text-[#0b57d0]">{f.status}</span>
                        </div>
                        <p className="text-[#5f6368]">{f.productRef || f.reason}</p>
                      </div>
                    ))
                  )}
                </div>
              </div>

              <div className="bg-white border border-[#e0e3e7] rounded-3xl p-5 space-y-3">
                <h3 className="text-sm font-semibold text-[#1f1f1f]">
                  {t(lang, 'অ্যাপয়েন্টমেন্ট', 'Appointments')} ({snapshot.appointments.length})
                </h3>
                <div className="space-y-2.5">
                  {snapshot.appointments.length === 0 ? (
                    <p className="text-xs text-[#5f6368]">{t(lang, 'কোনো বুকিং নেই।', 'No appointments.')}</p>
                  ) : (
                    snapshot.appointments.map((a) => (
                      <div key={a.id} className="p-3 rounded-2xl bg-[#f8f9fa] border border-[#e0e3e7] text-xs space-y-1">
                        <div className="flex justify-between gap-2">
                          <span className="font-semibold text-[#1f1f1f]">{a.customerName}</span>
                          <span className="capitalize text-[#137333]">{a.status}</span>
                        </div>
                        <p className="text-[#444746]">{a.serviceName}</p>
                        <p className="text-[#5f6368]">{a.dateStr} · {a.timeStr}</p>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
