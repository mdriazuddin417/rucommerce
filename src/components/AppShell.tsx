import React, { useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  Bell,
  BookOpen,
  Bot,
  Calculator,
  CalendarClock,
  CheckCheck,
  ChevronDown,
  ChevronRight,
  CreditCard,
  FileText,
  Globe,
  Key,
  LayoutDashboard,
  LifeBuoy,
  LineChart,
  LogOut,
  Megaphone,
  Menu,
  MessageSquare,
  MessageSquareQuote,
  Package,
  PhoneCall,
  RefreshCw,
  ShieldCheck,
  ShoppingBag,
  Store,
  TrendingUp,
  Users,
  Volume2,
  VolumeX,
  Wallet,
  X,
  XCircle,
  Zap,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import type {
  AdminNotification,
  LanguageCode,
  NavTab,
  PlatformBroadcast,
  SubscriptionPlan,
  UserRole,
} from '../types';
import { NAV_LABELS, t } from '../lib/i18n';
import { FRAUD_SUCCESS_THRESHOLD } from '../utils/fraudCheck';
import { OfflineIndicator, PWAInstallButton } from './PWAControls';

export type SuperAdminTab =
  | 'merchants'
  | 'billing'
  | 'all_costs'
  | 'cloud_costs'
  | 'order_confirmation'
  | 'gateway_pool'
  | 'broadcasts_blacklist'
  | 'audit_support';

export const SUPER_ADMIN_NAV_ITEMS: Array<{
  id: SuperAdminTab;
  icon: React.ComponentType<{ className?: string }>;
  bn: string;
  en: string;
}> = [
  { id: 'merchants', icon: Store, bn: 'মার্চেন্ট ও ফ্রড রিপোর্ট', en: 'Merchants & Analytics' },
  { id: 'billing', icon: CreditCard, bn: 'বিলিং ও VAT ইনভয়েস', en: 'Billing & Invoices' },
  { id: 'all_costs', icon: TrendingUp, bn: 'সকল খরচ ও লাইভ ইউসেজ', en: 'All Costs & Live Usage' },
  { id: 'cloud_costs', icon: Calculator, bn: 'ক্লাউড ও API খরচ', en: 'Cloud & API Costs' },
  { id: 'order_confirmation', icon: PhoneCall, bn: 'অর্ডার কনফার্মেশন', en: 'Order confirmation' },
  { id: 'gateway_pool', icon: Activity, bn: 'গেটওয়ে পুল ও মার্জিন', en: 'Gateway Pool & Margins' },
  { id: 'broadcasts_blacklist', icon: Megaphone, bn: 'ব্রডকাস্ট ও ব্ল্যাকলিস্ট', en: 'Broadcasts & Blacklist' },
  { id: 'audit_support', icon: LifeBuoy, bn: 'সাপোর্ট ডেস্ক ও অডিট', en: 'Audit & Support Desk' },
];

export const ADMIN_NAV_GROUPS: Array<{
  id: string;
  titleBn: string;
  titleEn: string;
  icon: React.ComponentType<{ className?: string }>;
  items: Array<{
    id: NavTab;
    bn: string;
    en: string;
    subTab?: 'wallet' | 'calculator' | 'settings' | 'audit';
  }>;
}> = [
  {
    id: 'overview_group',
    titleBn: 'ড্যাশবোর্ড ও ওভারভিউ',
    titleEn: 'Dashboard & Insights',
    icon: LayoutDashboard,
    items: [
      { id: 'overview', bn: 'ড্যাশবোর্ড ওভারভিউ', en: 'Dashboard Overview' },
      { id: 'google_insights', bn: 'গুগল অ্যানালিটিক্স ও ইনসাইটস', en: 'Google Insights' },
    ],
  },
  {
    id: 'commerce_group',
    titleBn: 'অর্ডার, ইনবক্স ও কাস্টমার',
    titleEn: 'Orders, Inbox & CRM',
    icon: ShoppingBag,
    items: [
      { id: 'inbox', bn: 'এআই লাইভ ইনবক্স ও হ্যান্ডঅফ', en: 'AI Live Inbox' },
      { id: 'orders', bn: 'অর্ডার ও কুরিয়ার ম্যানেজমেন্ট', en: 'Orders & Courier' },
      { id: 'inventory', bn: 'ইনভেন্টরি ও স্টক', en: 'Inventory & Stock' },
      { id: 'crm', bn: 'কাস্টমার CRM ও ট্যাগ', en: 'Customer CRM' },
      { id: 'followups', bn: 'ফলো-আপ ও রিটেনশন', en: 'Follow-ups & Recovery' },
      { id: 'appointments', bn: 'বুকিং ও অ্যাপয়েন্টমেন্ট', en: 'Appointments & Booking' },
    ],
  },
  {
    id: 'marketing_group',
    titleBn: 'অটোমেশন ও মার্কেটিং',
    titleEn: 'Automation & Marketing',
    icon: Megaphone,
    items: [
      { id: 'comment_triggers', bn: 'কমেন্ট অটো-রিপ্লাই ট্রিগার', en: 'Comment Triggers' },
      { id: 'campaigns', bn: 'ব্রডকাস্ট ও ক্যাম্পেইন', en: 'Broadcasts & Campaigns' },
      { id: 'call_logs', bn: 'ভয়েস কল ও SMS লগ', en: 'Voice & SMS Call Logs' },
      { id: 'script_templates', bn: 'স্ক্রিপ্ট ও চ্যাট টেমপ্লেট', en: 'Script Templates' },
    ],
  },
  {
    id: 'agent_group',
    titleBn: 'এআই সেলস এজেন্ট ও বিলিং',
    titleEn: 'AI Sales Agent & Billing',
    icon: Bot,
    items: [
      { id: 'agent', bn: '💳 পে-অ্যাজ-ইউ-গো ওয়ালেট', en: '💳 PAYG Wallet', subTab: 'wallet' },
      { id: 'agent', bn: '📊 ক্লাউড ও API খরচ', en: '📊 Cloud Cost Calc', subTab: 'calculator' },
      { id: 'agent', bn: '⚙️ এজেন্ট ও গেটওয়ে সেটিংস', en: '⚙️ Agent & Gateways', subTab: 'settings' },
      { id: 'agent', bn: '📋 অডিট ও ইনভয়েস', en: '📋 Audit & Invoices', subTab: 'audit' },
    ],
  },
  {
    id: 'finance_group',
    titleBn: 'ফাইন্যান্স ও ইন্টিগ্রেশন',
    titleEn: 'Finance & Settings',
    icon: Wallet,
    items: [
      { id: 'accounting', bn: 'অ্যাকাউন্টিং ও খাতা', en: 'Accounting Ledger' },
      { id: 'integrations', bn: 'পেমেন্ট ও চ্যানেল ইন্টিগ্রেশন', en: 'Integrations & Pixels' },
      { id: 'custom_model', bn: 'কাস্টম এআই মডেল (BYOK)', en: 'Custom AI Model (BYOK)' },
      { id: 'kb', bn: 'নলেজ বেজ / প্রোডাক্ট ডাটা', en: 'Knowledge Base' },
      { id: 'notifications', bn: 'নোটিফিকেশন ও ফ্রড অ্যালার্ট', en: 'Notifications & Alerts' },
      { id: 'support_audit', bn: 'সাপোর্ট ডেস্ক ও টিকেট', en: 'Support & Tickets' },
    ],
  },
];

interface AppShellProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  activeSuperTab?: SuperAdminTab;
  onSelectSuperTab?: (tab: SuperAdminTab) => void;
  agentSubTab?: 'wallet' | 'calculator' | 'settings' | 'audit';
  onSelectAgentSubTab?: (tab: 'wallet' | 'calculator' | 'settings' | 'audit') => void;
  lang: LanguageCode;
  onToggleLang: (lang: LanguageCode) => void;
  businessName: string;
  handoffCount: number;
  pendingOrdersCount: number;
  user: User | null;
  role: UserRole;
  isSandbox: boolean;
  isInspectingMerchant?: boolean;
  activeEmail?: string;
  onSignOut: () => void;
  onBackToSuperSandbox?: () => void;
  notifications?: AdminNotification[];
  unreadNotificationsCount?: number;
  onMarkNotificationRead?: (id: string) => Promise<void>;
  onMarkAllNotificationsRead?: () => Promise<void>;
  onApproveNotificationOrder?: (
    notif: AdminNotification,
    advanceProof?: { provider: 'bkash' | 'nagad'; trxId: string }
  ) => Promise<void>;
  onRejectNotification?: (id: string) => Promise<void>;
  soundAlertsEnabled?: boolean;
  onToggleSoundAlerts?: () => void;
  lowCreditWarning?: boolean;
  creditsRemaining?: number;
  platformBroadcasts?: PlatformBroadcast[];
  subscriptionPlan?: SubscriptionPlan;
  brandAppName?: string;
  brandLogoUrl?: string;
  children: React.ReactNode;
}

export function AppShell({
  activeTab,
  onSelectTab,
  activeSuperTab = 'merchants',
  onSelectSuperTab,
  agentSubTab = 'wallet',
  onSelectAgentSubTab,
  lang,
  onToggleLang,
  businessName,
  handoffCount,
  pendingOrdersCount,
  user,
  role,
  isSandbox,
  isInspectingMerchant = false,
  activeEmail,
  onSignOut,
  onBackToSuperSandbox,
  notifications = [],
  unreadNotificationsCount = 0,
  onMarkNotificationRead,
  onMarkAllNotificationsRead,
  onApproveNotificationOrder,
  onRejectNotification,
  soundAlertsEnabled = true,
  onToggleSoundAlerts,
  lowCreditWarning = false,
  creditsRemaining = 0,
  platformBroadcasts = [],
  subscriptionPlan = 'payg',
  brandAppName,
  brandLogoUrl,
  children,
}: AppShellProps) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [notifModalOpen, setNotifModalOpen] = useState(false);
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({
    overview_group: true,
    commerce_group: true,
    marketing_group: true,
    agent_group: true,
    finance_group: true,
  });

  const [dismissedBroadcastIds, setDismissedBroadcastIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem('aipraktor_dismissed_broadcasts_v1');
      return raw ? (JSON.parse(raw) as string[]) : [];
    } catch {
      return [];
    }
  });

  const activeBroadcast =
    role === 'admin'
      ? platformBroadcasts.find(
          (b) =>
            b.active &&
            !dismissedBroadcastIds.includes(b.id) &&
            (b.targetPlan === 'all' || b.targetPlan === subscriptionPlan)
        )
      : undefined;

  const dismissBroadcast = (id: string) => {
    const next = [...dismissedBroadcastIds, id];
    setDismissedBroadcastIds(next);
    try {
      localStorage.setItem('aipraktor_dismissed_broadcasts_v1', JSON.stringify(next));
    } catch {
      // Ignore storage quota errors
    }
  };

  const handleNav = (tab: NavTab) => {
    onSelectTab(tab);
    setDrawerOpen(false);
  };

  const handleSuperNav = (tab: SuperAdminTab) => {
    onSelectTab('super_admin');
    onSelectSuperTab?.(tab);
    setDrawerOpen(false);
  };

  const activeSuperItem = SUPER_ADMIN_NAV_ITEMS.find((i) => i.id === activeSuperTab);

  return (
    <div className="min-h-screen flex bg-[#f8f9fa] text-[#1f1f1f]">
      {/* Mobile Drawer Backdrop */}
      {drawerOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/30 lg:hidden"
          onClick={() => setDrawerOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Material 3 Navigation Drawer */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 w-[272px] shrink-0 bg-[#f3f6fc] border-r border-[#e0e3e7] flex flex-col transition-transform duration-200 lg:sticky lg:top-0 lg:h-screen lg:translate-x-0 ${
          drawerOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="h-16 px-5 flex items-center justify-between border-b border-[#e0e3e7]/70">
          <button
            type="button"
            onClick={() => handleNav(role === 'super_admin' ? 'super_admin' : 'overview')}
            className="flex items-center gap-2.5 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0b57d0] rounded-lg min-w-0"
          >
            <img
              src={brandLogoUrl || '/favicon.ico'}
              alt="RUcommerce"
              onError={(e) => {
                (e.currentTarget as HTMLImageElement).src = '/favicon.ico';
              }}
              className="w-8 h-8 rounded-xl object-contain shrink-0 border border-[#c4c7c5] bg-white p-0.5 shadow-xs"
            />
            <div className="min-w-0">
              <span className="text-[17px] font-bold tracking-tight text-[#1f1f1f] block leading-tight truncate">
                {brandAppName || 'RUcommerce'}
              </span>
              {businessName && businessName !== 'RUcommerce' && role !== 'super_admin' && (
                <span className="text-[11px] font-medium text-[#444746] block truncate">
                  {businessName}
                </span>
              )}
            </div>
          </button>
          <button
            type="button"
            onClick={() => setDrawerOpen(false)}
            aria-label="Close navigation menu"
            className="lg:hidden p-2 rounded-full hover:bg-[#e8edf5] text-[#444746]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-2" aria-label="Workspace navigation">
          {role === 'super_admin' ? (
            <>
              <div className="px-4 pb-2 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wide text-[#0b57d0]">
                <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{NAV_LABELS.super_admin[lang]}</span>
              </div>
              {SUPER_ADMIN_NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const isActive = activeSuperTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSuperNav(item.id)}
                    className={`w-full flex items-center gap-3 px-4 py-2.5 rounded-full text-[13.5px] font-medium transition-colors text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0b57d0] ${
                      isActive
                        ? 'bg-[#d3e3fd] text-[#041e49]'
                        : 'text-[#444746] hover:bg-[#e8edf5] hover:text-[#1f1f1f]'
                    }`}
                  >
                    <Icon className="w-[18px] h-[18px] shrink-0" />
                    <span className="truncate">{lang === 'bn' ? item.bn : item.en}</span>
                  </button>
                );
              })}
            </>
          ) : (
            ADMIN_NAV_GROUPS.map((group) => {
              const GroupIcon = group.icon;
              const isOpen = openGroups[group.id] !== false;
              const isGroupActive = group.items.some(
                (sub) => activeTab === sub.id && (!sub.subTab || sub.subTab === agentSubTab)
              );

              return (
                <div key={group.id} className="space-y-1">
                  <div
                    className={`w-full flex items-center justify-between px-3 py-2 rounded-2xl text-[13px] font-semibold transition-colors ${
                      isGroupActive ? 'bg-[#e8f0fe] text-[#0b57d0]' : 'text-[#444746] hover:bg-[#e8edf5]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        const firstSub = group.items[0];
                        handleNav(firstSub.id);
                        if (firstSub.subTab) onSelectAgentSubTab?.(firstSub.subTab);
                      }}
                      className="flex items-center gap-2.5 min-w-0 text-left flex-1"
                    >
                      <GroupIcon className="w-4 h-4 shrink-0 text-[#0b57d0]" />
                      <span className="truncate">{lang === 'bn' ? group.titleBn : group.titleEn}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setOpenGroups((prev) => ({ ...prev, [group.id]: !isOpen }))}
                      className="p-1 rounded-full hover:bg-black/5 text-[#444746]"
                      aria-label="Toggle group collapse"
                    >
                      {isOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                    </button>
                  </div>

                  {isOpen && (
                    <div className="pl-6 space-y-1 border-l-2 border-[#0b57d0]/25 ml-3 my-1">
                      {group.items.map((sub, idx) => {
                        const isSubActive =
                          activeTab === sub.id && (!sub.subTab || sub.subTab === agentSubTab);
                        const count =
                          sub.id === 'inbox'
                            ? handoffCount
                            : sub.id === 'orders'
                              ? pendingOrdersCount
                              : sub.id === 'notifications'
                                ? unreadNotificationsCount
                                : 0;

                        return (
                          <button
                            key={`${sub.id}-${idx}`}
                            type="button"
                            onClick={() => {
                              handleNav(sub.id);
                              if (sub.subTab) onSelectAgentSubTab?.(sub.subTab);
                            }}
                            className={`w-full flex items-center justify-between px-3 py-1.5 rounded-xl text-xs font-medium transition-colors ${
                              isSubActive
                                ? 'bg-[#0b57d0] text-white shadow-xs'
                                : 'text-[#444746] hover:bg-[#e8edf5] hover:text-[#1f1f1f]'
                            }`}
                          >
                            <span className="truncate">{lang === 'bn' ? sub.bn : sub.en}</span>
                            {count > 0 && (
                              <span className={`text-[10px] font-mono tabular-nums font-bold px-1.5 py-0.2 rounded-full ${
                                isSubActive ? 'bg-white/20 text-white' : 'bg-[#d3e3fd] text-[#0b57d0]'
                              }`}>
                                {count}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </nav>

        <div className="p-4 border-t border-[#e0e3e7]/70 space-y-2.5">
          {(isInspectingMerchant || (isSandbox && role === 'admin')) && onBackToSuperSandbox && (
            <button
              type="button"
              onClick={onBackToSuperSandbox}
              className="w-full flex items-center justify-center gap-1.5 px-3 py-2 rounded-full bg-[#d3e3fd] text-[#041e49] text-xs font-medium hover:bg-[#c2d7fa] transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              {t(lang, 'Super Admin-এ ফিরুন', 'Back to Super Admin')}
            </button>
          )}

          <div className="text-xs text-[#444746] px-1">
            <p className="font-semibold text-[#1f1f1f] truncate">
              {role === 'super_admin' ? 'RUcommerce Platform' : businessName || 'RUcommerce'}
            </p>
            <p className="mt-0.5 text-[#0b57d0] font-medium">
              {role === 'super_admin'
                ? t(lang, 'সুপার অ্যাডমিন', 'Super Admin')
                : isInspectingMerchant
                  ? t(lang, 'সুপার অ্যাডমিন ভিউ', 'Super Admin View')
                  : t(lang, 'ই-কমার্স অ্যাডমিন', 'E-Commerce Admin')}
              {isSandbox ? ` · ${t(lang, 'স্যান্ডবক্স', 'Demo')}` : ''}
            </p>
            <p className="mt-0.5 text-[#5f6368] truncate">
              {activeEmail || user?.email || ''}
            </p>
          </div>

          <button
            type="button"
            onClick={onSignOut}
            className="w-full flex items-center justify-center gap-2 px-4 py-2 rounded-full border border-[#c4c7c5] text-sm font-medium text-[#1f1f1f] hover:bg-[#e8edf5] transition-colors whitespace-nowrap"
          >
            <LogOut className="w-4 h-4" />
            {isSandbox ? t(lang, 'স্যান্ডবক্স ছাড়ুন', 'Exit Demo') : t(lang, 'সাইন আউট', 'Sign out')}
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Clean Material 3 Top App Bar */}
        <header className="sticky top-0 z-30 h-16 bg-white/95 backdrop-blur border-b border-[#e0e3e7] px-4 lg:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 -ml-2 rounded-full hover:bg-[#f3f6fc] text-[#444746]"
            >
              <Menu className="w-5 h-5" />
            </button>
            <h1 className="text-[18px] lg:text-[20px] font-semibold tracking-tight text-[#1f1f1f] truncate">
              {role === 'super_admin' && activeSuperItem
                ? lang === 'bn'
                  ? activeSuperItem.bn
                  : activeSuperItem.en
                : NAV_LABELS[activeTab][lang]}
            </h1>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <PWAInstallButton lang={lang} />

            {/* Bilingual Language Switch */}
            <div
              className="inline-flex items-center p-1 rounded-full bg-[#eef2f8] border border-[#e0e3e7]"
              role="group"
              aria-label="Language toggle"
            >
              <button
                type="button"
                onClick={() => onToggleLang('bn')}
                className={`px-3 py-1 rounded-full text-xs font-medium transition-colors whitespace-nowrap ${
                  lang === 'bn' ? 'bg-white text-[#0b57d0] shadow-xs' : 'text-[#444746] hover:text-[#1f1f1f]'
                }`}
              >
                বাংলা
              </button>
              <button
                type="button"
                onClick={() => onToggleLang('en')}
                className={`px-3 py-1 rounded-full text-xs font-medium transition-colors whitespace-nowrap ${
                  lang === 'en' ? 'bg-white text-[#0b57d0] shadow-xs' : 'text-[#444746] hover:text-[#1f1f1f]'
                }`}
              >
                EN
              </button>
            </div>

            {role === 'admin' && (
              <>
                {onToggleSoundAlerts && (
                  <button
                    type="button"
                    onClick={onToggleSoundAlerts}
                    aria-label={
                      soundAlertsEnabled
                        ? t(lang, 'সাউন্ড অ্যালার্ট বন্ধ করুন', 'Mute sound alerts')
                        : t(lang, 'সাউন্ড অ্যালার্ট চালু করুন', 'Enable sound alerts')
                    }
                    title={
                      soundAlertsEnabled
                        ? t(lang, 'সাউন্ড অ্যালার্ট চালু আছে', 'Sound alerts enabled')
                        : t(lang, 'সাউন্ড মিউট আছে', 'Sound alerts muted')
                    }
                    className={`p-2 rounded-full transition-colors shrink-0 ${
                      soundAlertsEnabled
                        ? 'bg-[#eef2f8] hover:bg-[#d3e3fd] text-[#0b57d0]'
                        : 'bg-[#f1f3f4] hover:bg-[#e0e3e7] text-[#5f6368]'
                    }`}
                  >
                    {soundAlertsEnabled ? (
                      <Volume2 className="w-[18px] h-[18px]" />
                    ) : (
                      <VolumeX className="w-[18px] h-[18px]" />
                    )}
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setNotifModalOpen(true)}
                  aria-label={t(lang, 'নোটিফিকেশন তালিকা খুলুন', 'Open notifications')}
                  className="relative p-2 rounded-full bg-[#eef2f8] hover:bg-[#d3e3fd] text-[#1f1f1f] transition-colors shrink-0"
                >
                  <Bell className="w-[18px] h-[18px]" />
                  {unreadNotificationsCount > 0 && (
                    <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[#d93025] text-white text-[10px] font-bold font-mono flex items-center justify-center">
                      {unreadNotificationsCount > 99 ? '99+' : unreadNotificationsCount}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => onSelectTab('inbox')}
                  className="hidden sm:inline-flex items-center gap-2 px-4 py-2 rounded-full bg-[#0b57d0] text-white text-sm font-medium hover:bg-[#0842a0] transition-colors whitespace-nowrap shrink-0"
                >
                  <MessageSquare className="w-4 h-4" />
                  {t(lang, 'লাইভ AI টেস্ট', 'Open AI Inbox')}
                </button>
              </>
            )}
          </div>
        </header>

        <main className="flex-1 w-full max-w-[1380px] mx-auto px-4 py-6 lg:px-8 lg:py-8 pb-20 lg:pb-8">
          {activeBroadcast && (
            <div
              role="status"
              className={`mb-4 px-4 py-2.5 rounded-2xl border flex items-center justify-between gap-3 text-xs ${
                activeBroadcast.severity === 'warning' || activeBroadcast.severity === 'maintenance'
                  ? 'bg-[#fef7e0] border-[#f6c85f] text-[#693a00]'
                  : 'bg-[#eef2f8] border-[#d3e3fd] text-[#041e49]'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <Megaphone className="w-4 h-4 shrink-0 text-[#0b57d0]" />
                <p className="truncate sm:whitespace-normal">
                  <strong className="font-semibold">{activeBroadcast.title}:</strong>{' '}
                  {activeBroadcast.message}
                </p>
              </div>
              <button
                type="button"
                onClick={() => dismissBroadcast(activeBroadcast.id)}
                aria-label="Dismiss announcement"
                className="p-1 rounded-full hover:bg-black/5 shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
          {role === 'admin' && lowCreditWarning && activeTab !== 'agent' && (
            <div className="mb-5 px-4 py-3 rounded-2xl bg-[#fef7e0] border border-[#f6c85f] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-[#693a00]">
              <span className="flex items-center gap-2 font-medium">
                <Zap className="w-4 h-4 text-[#b06000] shrink-0" />
                {t(
                  lang,
                  `সতর্কতা: আপনার AI ক্রেডিট কমে ${creditsRemaining.toLocaleString()} টি বাকি আছে। ২৪/৭ অটো-রিপ্লাই সচল রাখতে ক্রেডিট টপ-আপ করুন।`,
                  `Low AI credit warning: Only ${creditsRemaining.toLocaleString()} AI replies remaining. Top up to keep 24/7 automation uninterrupted.`
                )}
              </span>
              <button
                type="button"
                onClick={() => onSelectTab('agent')}
                className="self-start sm:self-auto px-3.5 py-1.5 rounded-full bg-[#8f4e00] text-white font-semibold hover:opacity-90 whitespace-nowrap"
              >
                {t(lang, 'ক্রেডিট টপ-আপ করুন', 'Top Up Credits')}
              </button>
            </div>
          )}
          {children}
        </main>
      </div>

      {/* Navbar Notifications List Modal */}
      {notifModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-end bg-black/35 p-4 sm:p-6"
          onClick={() => setNotifModalOpen(false)}
        >
          <div
            className="w-full max-w-md mt-12 bg-white rounded-3xl border border-[#e0e3e7] shadow-xl overflow-hidden flex flex-col max-h-[82vh]"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-label={t(lang, 'নোটিফিকেশন তালিকা', 'Notifications List')}
          >
            <div className="px-5 py-4 border-b border-[#e0e3e7] flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Bell className="w-4 h-4 text-[#0b57d0]" />
                <h2 className="text-[15px] font-semibold text-[#1f1f1f]">
                  {t(lang, 'নোটিফিকেশন', 'Notifications')}
                </h2>
                {unreadNotificationsCount > 0 && (
                  <span className="text-[11px] font-mono font-semibold px-2 py-0.5 rounded-full bg-[#fce8e6] text-[#c5221f]">
                    {unreadNotificationsCount}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1">
                {unreadNotificationsCount > 0 && onMarkAllNotificationsRead && (
                  <button
                    type="button"
                    onClick={() => void onMarkAllNotificationsRead()}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium text-[#0b57d0] hover:bg-[#e8f0fe]"
                  >
                    <CheckCheck className="w-3.5 h-3.5" />
                    {t(lang, 'সব পঠিত', 'Mark all')}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setNotifModalOpen(false)}
                  aria-label="Close notifications modal"
                  className="p-1.5 rounded-full hover:bg-[#f3f6fc] text-[#444746]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-[#eef0f2]">
              {notifications.length === 0 ? (
                <div className="p-8 text-center space-y-1.5">
                  <Bell className="w-7 h-7 text-[#9aa0a6] mx-auto" />
                  <p className="text-sm font-medium text-[#1f1f1f]">
                    {t(lang, 'কোনো নতুন নোটিফিকেশন নেই', 'All caught up!')}
                  </p>
                  <p className="text-xs text-[#5f6368]">
                    {t(
                      lang,
                      '৭৫%-এর নিচে কুরিয়ার রেট থাকলে অর্ডার হোল্ড হয়ে এখানে দেখাবে।',
                      'Orders held below 75% delivery success rate will appear here.'
                    )}
                  </p>
                </div>
              ) : (
                notifications.slice(0, 8).map((n) => {
                  const isActionable =
                    (n.type === 'fraud_alert' || n.type === 'order_hold') &&
                    n.status !== 'approved' &&
                    n.status !== 'rejected';

                  return (
                    <div
                      key={n.id}
                      className={`p-4 space-y-2 ${n.status === 'unread' ? 'bg-[#fffdf5]' : 'bg-white'}`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-start gap-2 min-w-0">
                          <AlertTriangle
                            className={`w-4 h-4 mt-0.5 shrink-0 ${
                              n.status === 'approved'
                                ? 'text-[#146c2e]'
                                : n.status === 'rejected'
                                  ? 'text-[#5f6368]'
                                  : 'text-[#b06000]'
                            }`}
                          />
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-[#1f1f1f]">{n.title}</p>
                            <p className="text-[11px] text-[#444746] mt-0.5 line-clamp-2">{n.message}</p>
                          </div>
                        </div>
                        <span
                          className={`text-[11px] font-mono font-semibold shrink-0 px-2 py-0.5 rounded-full ${
                            n.successRate >= FRAUD_SUCCESS_THRESHOLD
                              ? 'bg-[#e6f4ea] text-[#137333]'
                              : 'bg-[#fce8e6] text-[#c5221f]'
                          }`}
                        >
                          {n.successRate}%
                        </span>
                      </div>

                      {(n.customerName || n.phone) && (
                        <p className="text-[11px] text-[#5f6368] pl-6 truncate">
                          {n.customerName} · <span className="font-mono">{n.phone}</span>
                          {n.itemsSummary ? ` · ${n.itemsSummary}` : ''}
                        </p>
                      )}

                      <div className="flex flex-wrap items-center gap-2 pl-6">
                        {isActionable && onApproveNotificationOrder && (
                          <button
                            type="button"
                            onClick={() => void onApproveNotificationOrder(n).catch(err => window.alert(err.message))}
                            className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-[#0b57d0] text-white text-[11px] font-medium hover:bg-[#0842a0]"
                          >
                            <ShoppingBag className="w-3 h-3" />
                            {t(lang, 'অর্ডার তৈরি', 'Approve Order')}
                          </button>
                        )}
                        {isActionable && onRejectNotification && (
                          <button
                            type="button"
                            onClick={() => void onRejectNotification(n.id)}
                            className="inline-flex items-center gap-1 px-3 py-1 rounded-full border border-[#c4c7c5] text-[#b3261e] text-[11px] font-medium hover:bg-[#f9dedc]/60"
                          >
                            <XCircle className="w-3 h-3" />
                            {t(lang, 'বাতিল', 'Reject')}
                          </button>
                        )}
                        {n.status === 'unread' && onMarkNotificationRead && (
                          <button
                            type="button"
                            onClick={() => void onMarkNotificationRead(n.id)}
                            className="text-[11px] text-[#0b57d0] hover:underline ml-auto"
                          >
                            {t(lang, 'পঠিত', 'Mark read')}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <div className="p-3 border-t border-[#e0e3e7] bg-[#f8f9fa]">
              <button
                type="button"
                onClick={() => {
                  setNotifModalOpen(false);
                  onSelectTab('notifications');
                }}
                className="w-full py-2.5 rounded-full bg-[#d3e3fd] hover:bg-[#c2d7fb] text-[#041e49] text-xs font-semibold transition-colors"
              >
                {t(lang, 'সব নোটিফিকেশন ও ফ্রড চেকার দেখুন', 'View All Notifications & Fraud Checker')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Mobile Bottom Navigation Bar (Bottom Page Icon System) */}
      {role === 'admin' && (
        <nav
          aria-label="Mobile Bottom Navigation"
          className="lg:hidden fixed bottom-0 inset-x-0 z-40 h-16 bg-white border-t border-[#e0e3e7] px-2 flex items-center justify-around shadow-lg"
        >
          <button
            type="button"
            onClick={() => handleNav('overview')}
            className={`flex flex-col items-center justify-center flex-1 py-1 text-[11px] font-medium transition-colors ${
              activeTab === 'overview' ? 'text-[#0b57d0]' : 'text-[#444746]'
            }`}
          >
            <LayoutDashboard className="w-5 h-5 mb-0.5" />
            <span>{t(lang, 'হোম', 'Home')}</span>
          </button>

          <button
            type="button"
            onClick={() => handleNav('inbox')}
            className={`relative flex flex-col items-center justify-center flex-1 py-1 text-[11px] font-medium transition-colors ${
              activeTab === 'inbox' ? 'text-[#0b57d0]' : 'text-[#444746]'
            }`}
          >
            <MessageSquare className="w-5 h-5 mb-0.5" />
            <span>{t(lang, 'ইনবক্স', 'Inbox')}</span>
            {handoffCount > 0 && (
              <span className="absolute top-1 right-3 min-w-[16px] h-[16px] px-1 rounded-full bg-[#d93025] text-white text-[9px] font-bold font-mono flex items-center justify-center">
                {handoffCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => handleNav('orders')}
            className={`relative flex flex-col items-center justify-center flex-1 py-1 text-[11px] font-medium transition-colors ${
              activeTab === 'orders' ? 'text-[#0b57d0]' : 'text-[#444746]'
            }`}
          >
            <ShoppingBag className="w-5 h-5 mb-0.5" />
            <span>{t(lang, 'অর্ডার', 'Orders')}</span>
            {pendingOrdersCount > 0 && (
              <span className="absolute top-1 right-3 min-w-[16px] h-[16px] px-1 rounded-full bg-[#0b57d0] text-white text-[9px] font-bold font-mono flex items-center justify-center">
                {pendingOrdersCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => handleNav('agent')}
            className={`flex flex-col items-center justify-center flex-1 py-1 text-[11px] font-medium transition-colors ${
              activeTab === 'agent' ? 'text-[#0b57d0]' : 'text-[#444746]'
            }`}
          >
            <Bot className="w-5 h-5 mb-0.5" />
            <span>{t(lang, 'এজেন্ট', 'Agent')}</span>
          </button>

          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            className="flex flex-col items-center justify-center flex-1 py-1 text-[11px] font-medium text-[#444746] hover:text-[#0b57d0]"
          >
            <Menu className="w-5 h-5 mb-0.5" />
            <span>{t(lang, 'মেনু', 'Menu')}</span>
          </button>
        </nav>
      )}

      <OfflineIndicator lang={lang} />
    </div>
  );
}
