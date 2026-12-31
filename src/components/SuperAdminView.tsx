import { ConfirmationSettings } from './ConfirmationSettings';
import React, { useMemo, useState } from 'react';
import {
  Activity,
  Ban,
  BarChart3,
  Calculator,
  CheckCircle2,
  ChevronRight,
  CreditCard,
  ExternalLink,
  LifeBuoy,
  Megaphone,
  Pencil,
  Plus,
  Printer,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Store,
  Trash2,
  TrendingUp,
  X,
} from 'lucide-react';
import type {
  BillingPaymentProvider,
  FraudBlacklistEntry,
  LanguageCode,
  MerchantAdmin,
  PlatformBroadcast,
  PlatformInvoice,
  SubscriptionPlan,
  SupportTicket,
  TenantGatewayUsage,
} from '../types';
import type { WorkspaceSnapshot } from '../hooks/useWorkspaceData';
import { t } from '../lib/i18n';
import { apiFetch } from '../lib/apiClient';
import { formatTaka } from '../utils/commerce';
import { computeFraudSavingsMetrics } from '../utils/commerceExtensions';
import { computeGatewayPoolAnalytics } from '../utils/adminServices';
import type { ChannelOverviewEntry } from '../utils/channels';
import { planDefaultCredits, type CreateMerchantAdminInput } from '../utils/rbac';
import { AdminDetailView } from './AdminDetailView';
import { SuperAdminCloudCostCalculator } from './SuperAdminCloudCostCalculator';
import { SuperAdminAllCostsPage } from './SuperAdminAllCostsPage';
import type { SuperAdminTab } from './AppShell';

interface SuperAdminViewProps {
  lang: LanguageCode;
  admins: MerchantAdmin[];
  isSandbox: boolean;
  activeUid?: string;
  activeEmail?: string;
  activeSuperTab?: SuperAdminTab;
  onSelectSuperTab?: (tab: SuperAdminTab) => void;
  sandboxTenants?: Record<string, WorkspaceSnapshot>;
  platformInvoices?: PlatformInvoice[];
  platformBroadcasts?: PlatformBroadcast[];
  fraudBlacklist?: FraudBlacklistEntry[];
  supportTickets?: SupportTicket[];
  gatewayUsage?: TenantGatewayUsage[];
  onCreateAdmin: (
    input: Omit<CreateMerchantAdminInput, 'createdBy'>
  ) => Promise<{ ok: boolean; error?: string; admin?: MerchantAdmin }>;
  onUpdateAdmin: (
    adminId: string,
    patch: Partial<
      Pick<
        MerchantAdmin,
        | 'businessName'
        | 'businessType'
        | 'subscriptionPlan'
        | 'creditsAllocated'
        | 'status'
        | 'allowedDomain'
        | 'productApiUrl'
        | 'customModelKeyAllowed'
      >
    >
  ) => Promise<void>;
  onDeleteAdmin: (adminId: string) => Promise<void>;
  onOpenAdminPanel: (admin: MerchantAdmin) => void | Promise<void>;
  onLoadSnapshot: (
    admin: MerchantAdmin
  ) => Promise<{ snapshot: WorkspaceSnapshot | null; notYetSignedIn?: boolean; error?: string }>;
  onCreatePlatformInvoice?: (input: {
    admin: MerchantAdmin;
    dueDate?: string;
    vatRate?: number;
    customBaseBdt?: number;
    meteredSpendBdt?: number;
    prepaidAppliedBdt?: number;
    billingPeriod?: string;
    modelSource?: 'platform' | 'custom_byok';
  }) => Promise<PlatformInvoice>;
  onPayPlatformInvoice?: (
    invoiceId: string,
    input: { paymentProvider: BillingPaymentProvider; trxId: string }
  ) => Promise<void>;
  onRunOverdueAutoSuspend?: () => Promise<{
    suspendedCount: number;
    overdueInvoiceCount: number;
  }>;
  onSavePlatformBroadcast?: (input: {
    id?: string;
    title: string;
    message: string;
    severity: PlatformBroadcast['severity'];
    targetPlan: PlatformBroadcast['targetPlan'];
    active: boolean;
  }) => Promise<PlatformBroadcast>;
  onUpdateBlacklistStatus?: (
    phoneHash: string,
    status: FraudBlacklistEntry['status']
  ) => Promise<void>;
  onReplySupportTicket?: (
    ticketId: string,
    message: string,
    nextStatus?: SupportTicket['status']
  ) => Promise<void>;
  onUpdateSupportTicketStatus?: (
    ticketId: string,
    status: SupportTicket['status']
  ) => Promise<void>;
}

const PLAN_LABEL: Record<SubscriptionPlan, string> = {
  payg: 'Pay-As-You-Go',
  starter: 'Starter (Legacy)',
  growth: 'Growth (Legacy)',
  pro: 'Pro (Legacy)',
};

export function SuperAdminView({
  lang,
  admins,
  isSandbox,
  activeUid = 'super_admin',
  activeEmail,
  activeSuperTab,
  onSelectSuperTab,
  sandboxTenants,
  platformInvoices = [],
  platformBroadcasts = [],
  fraudBlacklist = [],
  supportTickets = [],
  gatewayUsage = [],
  onCreateAdmin,
  onUpdateAdmin,
  onDeleteAdmin,
  onOpenAdminPanel,
  onLoadSnapshot,
  onCreatePlatformInvoice,
  onPayPlatformInvoice,
  onRunOverdueAutoSuspend,
  onSavePlatformBroadcast,
  onUpdateBlacklistStatus,
  onReplySupportTicket,
  onUpdateSupportTicketStatus,
}: SuperAdminViewProps) {
  const [internalSuperTab, setInternalSuperTab] = useState<SuperAdminTab>('merchants');
  const superTab = activeSuperTab ?? internalSuperTab;
  const setSuperTab = onSelectSuperTab ?? setInternalSuperTab;
  const [selectedAdminId, setSelectedAdminId] = useState<string | null>(null);
  React.useEffect(() => {
    setSelectedAdminId(null);
  }, [superTab]);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'suspended'>('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<MerchantAdmin | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [cloudSnapshots, setCloudSnapshots] = useState<WorkspaceSnapshot[]>([]);
  const [loadingReport, setLoadingReport] = useState(false);

  const [channelsOverview, setChannelsOverview] = useState<{
    totalChannels: number;
    activeChannels: number;
    liveTokenCount: number;
    encryptionKeyConfigured: boolean;
    metaAppSecretConfigured: boolean;
    channels: ChannelOverviewEntry[];
  } | null>(null);
  const [loadingChannelsOverview, setLoadingChannelsOverview] = useState(false);
  const [channelsOverviewError, setChannelsOverviewError] = useState<string | null>(null);

  const loadChannelsOverview = React.useCallback(async () => {
    setLoadingChannelsOverview(true);
    setChannelsOverviewError(null);
    try {
      const resp = await apiFetch('/api/platform/channels-overview');
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        throw new Error(data.error || 'Failed to load connected channels.');
      }
      setChannelsOverview({
        totalChannels: Number(data.totalChannels) || 0,
        activeChannels: Number(data.activeChannels) || 0,
        liveTokenCount: Number(data.liveTokenCount) || 0,
        encryptionKeyConfigured: Boolean(data.encryptionKeyConfigured),
        metaAppSecretConfigured: Boolean(data.metaAppSecretConfigured),
        channels: Array.isArray(data.channels) ? data.channels : [],
      });
    } catch (err) {
      setChannelsOverviewError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoadingChannelsOverview(false);
    }
  }, []);

  React.useEffect(() => {
    if (superTab === 'gateway_pool') {
      void loadChannelsOverview();
    }
  }, [superTab, loadChannelsOverview]);

  // Billing & Broadcast & Support local state
  const [invoiceAdminId, setInvoiceAdminId] = useState(admins[0]?.id || '');
  const [invoiceMeteredBdt, setInvoiceMeteredBdt] = useState('1800');
  const [invoicePrepaidBdt, setInvoicePrepaidBdt] = useState('500');
  const [invoiceBillingPeriod, setInvoiceBillingPeriod] = useState(() =>
    new Date().toISOString().slice(0, 7)
  );
  const [invoicePayProviders, setInvoicePayProviders] = useState<
    Record<string, 'cash' | 'bkash' | 'nagad'>
  >({});
  const [invoiceDueDate, setInvoiceDueDate] = useState(
    new Date(Date.now() + 7 * 86400_000).toISOString().slice(0, 10)
  );
  const [receiptInvoice, setReceiptInvoice] = useState<PlatformInvoice | null>(null);
  const [bcTitle, setBcTitle] = useState('');
  const [bcMessage, setBcMessage] = useState('');
  const [bcSeverity, setBcSeverity] = useState<PlatformBroadcast['severity']>('info');
  const [bcTargetPlan, setBcTargetPlan] = useState<PlatformBroadcast['targetPlan']>('all');
  const [ticketReplies, setTicketReplies] = useState<Record<string, string>>({});

  const selectedAdmin = useMemo(
    () => (selectedAdminId ? admins.find((a) => a.id === selectedAdminId) || null : null),
    [admins, selectedAdminId]
  );

  // Form state
  const [email, setEmail] = useState('');
  const [businessName, setBusinessName] = useState('');
  const [businessType, setBusinessType] = useState<'ecommerce' | 'service' | 'hybrid'>('ecommerce');
  const [subscriptionPlan, setSubscriptionPlan] = useState<SubscriptionPlan>('payg');
  const [creditsAllocated, setCreditsAllocated] = useState<number>(planDefaultCredits('payg'));
  const [allowedDomain, setAllowedDomain] = useState('');
  const [productApiUrl, setProductApiUrl] = useState('');
  const [customModelKeyAllowed, setCustomModelKeyAllowed] = useState(false);

  const filtered = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return admins.filter((a) => {
      if (statusFilter !== 'all' && a.status !== statusFilter) return false;
      if (!q) return true;
      return (
        a.businessName.toLowerCase().includes(q) ||
        a.email.toLowerCase().includes(q) ||
        (a.allowedDomain || '').toLowerCase().includes(q)
      );
    });
  }, [admins, searchTerm, statusFilter]);

  const stats = useMemo(() => {
    const active = admins.filter((a) => a.status === 'active').length;
    const suspended = admins.filter((a) => a.status === 'suspended').length;
    const credits = admins.reduce((acc, a) => acc + (a.creditsAllocated || 0), 0);
    return { total: admins.length, active, suspended, credits };
  }, [admins]);

  const platformFraudMetrics = useMemo(() => {
    const snaps = isSandbox
      ? Object.entries(sandboxTenants || {})
          .filter(([key]) => key !== 'sandbox_super')
          .map(([, val]) => val)
      : cloudSnapshots;
    const allOrders = snaps.flatMap((s) => s.orders || []);
    const allNotifs = snaps.flatMap((s) => s.notifications || []);
    return computeFraudSavingsMetrics(allOrders, allNotifs);
  }, [cloudSnapshots, isSandbox, sandboxTenants]);

  const gatewayPoolSummary = useMemo(
    () => computeGatewayPoolAnalytics(gatewayUsage),
    [gatewayUsage]
  );

  const platformAuditFeed = useMemo(() => {
    const snaps = isSandbox
      ? Object.entries(sandboxTenants || {})
          .filter(([key]) => key !== 'sandbox_super')
          .map(([, val]) => val)
      : cloudSnapshots;
    return snaps
      .flatMap((s) => s.auditLogs || [])
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 40);
  }, [cloudSnapshots, isSandbox, sandboxTenants]);

  const handleLoadCloudFraudReport = async () => {
    if (isSandbox) return;
    setLoadingReport(true);
    try {
      const results = await Promise.all(
        admins.filter((a) => a.linkedUid).map((a) => onLoadSnapshot(a))
      );
      setCloudSnapshots(
        results.map((r) => r.snapshot).filter((s): s is WorkspaceSnapshot => Boolean(s))
      );
    } finally {
      setLoadingReport(false);
    }
  };

  const openCreateModal = () => {
    setEditing(null);
    setEmail('');
    setBusinessName('');
    setBusinessType('ecommerce');
    setSubscriptionPlan('payg');
    setCreditsAllocated(planDefaultCredits('payg'));
    setAllowedDomain('');
    setProductApiUrl('');
    setCustomModelKeyAllowed(false);
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (admin: MerchantAdmin) => {
    setEditing(admin);
    setEmail(admin.email);
    setBusinessName(admin.businessName);
    setBusinessType(admin.businessType);
    setSubscriptionPlan(admin.subscriptionPlan);
    setCreditsAllocated(admin.creditsAllocated);
    setAllowedDomain(admin.allowedDomain || '');
    setProductApiUrl(admin.productApiUrl || '');
    setCustomModelKeyAllowed(Boolean(admin.customModelKeyAllowed));
    setFormError(null);
    setModalOpen(true);
  };

  const handlePlanChange = (plan: SubscriptionPlan) => {
    setSubscriptionPlan(plan);
    if (!editing) {
      setCreditsAllocated(planDefaultCredits(plan));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setSaving(true);
    try {
      if (editing) {
        await onUpdateAdmin(editing.id, {
          businessName: businessName.trim(),
          businessType,
          subscriptionPlan,
          creditsAllocated: Math.max(0, Number(creditsAllocated) || 0),
          allowedDomain: allowedDomain.trim(),
          productApiUrl: productApiUrl.trim(),
          customModelKeyAllowed,
        });
        setNotice(t(lang, `${businessName} আপডেট হয়েছে।`, `${businessName} updated.`));
        setModalOpen(false);
      } else {
        const res = await onCreateAdmin({
          email,
          businessName,
          businessType,
          subscriptionPlan,
          creditsAllocated: Math.max(0, Number(creditsAllocated) || 0),
          allowedDomain,
          productApiUrl,
          customModelKeyAllowed,
        });
        if (!res.ok) {
          setFormError(res.error || 'Could not create admin.');
          return;
        }
        setNotice(
          t(
            lang,
            `${businessName} (${email.trim().toLowerCase()}) তৈরি হয়েছে। এখন Google দিয়ে লগইন করলে শুধু নিজের শপ দেখতে পাবে।`,
            `${businessName} (${email.trim().toLowerCase()}) created. They can now sign in with Google to access only their shop.`
          )
        );
        setModalOpen(false);
      }
    } finally {
      setSaving(false);
    }
  };

  const handleToggleStatus = async (admin: MerchantAdmin) => {
    const nextStatus = admin.status === 'active' ? 'suspended' : 'active';
    await onUpdateAdmin(admin.id, { status: nextStatus });
    setNotice(
      nextStatus === 'suspended'
        ? t(lang, `${admin.businessName} স্থগিত করা হয়েছে।`, `${admin.businessName} suspended.`)
        : t(lang, `${admin.businessName} পুনরায় চালু হয়েছে।`, `${admin.businessName} reactivated.`)
    );
  };

  return (
    <div className="space-y-6">
      {selectedAdmin ? (
        <>
          {notice && (
            <div className="px-4 py-3 rounded-2xl bg-[#e6f4ea] text-[#137333] text-sm flex items-center justify-between gap-3">
              <span>{notice}</span>
              <button type="button" onClick={() => setNotice(null)} aria-label="Dismiss notice">
                <X className="w-4 h-4" />
              </button>
            </div>
          )}
          <AdminDetailView
            lang={lang}
            admin={selectedAdmin}
            isSandbox={isSandbox}
            onBack={() => setSelectedAdminId(null)}
            onEdit={openEditModal}
            onToggleStatus={(a) => void handleToggleStatus(a)}
            onOpenAdminPanel={onOpenAdminPanel}
            onLoadSnapshot={onLoadSnapshot}
          />
        </>
      ) : (
        <>
      {/* Header Banner */}
      <div className="bg-white border border-[#e0e3e7] rounded-3xl p-5 lg:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-[#0b57d0] text-xs font-semibold uppercase tracking-wide">
            <ShieldCheck className="w-4 h-4" />
            <span>{t(lang, 'মাল্টি-টেন্যান্ট কন্ট্রোল সেন্টার', 'Multi-Tenant Control Center')}</span>
          </div>
          <h2 className="text-[20px] font-semibold text-[#1f1f1f]">
            {t(lang, 'ই-কমার্স অ্যাডমিন ম্যানেজমেন্ট', 'E-Commerce Admin Management')}
          </h2>
          <p className="text-sm text-[#5f6368]">
            {t(
              lang,
              'নতুন ই-কমার্স শপের জন্য Google ইমেইল যুক্ত করুন। প্রতিটি অ্যাডমিন লগইন করলে শুধু নিজের প্রোডাক্ট, অর্ডার, চ্যাট ও CRM দেখতে পাবে।',
              'Provision merchant Google emails. Each admin sees strictly their own products, orders, AI inbox, and CRM after signing in.'
            )}
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-full bg-[#0b57d0] hover:bg-[#0842a0] text-white text-sm font-medium whitespace-nowrap shrink-0 transition-colors"
        >
          <Plus className="w-4 h-4" />
          {t(lang, 'নতুন অ্যাডমিন তৈরি করুন', 'Create E-Commerce Admin')}
        </button>
      </div>

      {notice && (
        <div className="px-4 py-3 rounded-2xl bg-[#e6f4ea] text-[#137333] text-sm flex items-center justify-between gap-3">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)} aria-label="Dismiss notice">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {superTab === 'merchants' && (
        <>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 lg:gap-4">
        <div className="bg-white border border-[#e0e3e7] rounded-2xl p-4">
          <p className="text-xs text-[#5f6368]">{t(lang, 'মোট শপ অ্যাডমিন', 'Total Shop Admins')}</p>
          <p className="mt-1 text-2xl font-semibold font-mono tabular-nums text-[#1f1f1f]">{stats.total}</p>
        </div>
        <div className="bg-white border border-[#e0e3e7] rounded-2xl p-4">
          <p className="text-xs text-[#5f6368]">{t(lang, 'সক্রিয় শপ', 'Active Shops')}</p>
          <p className="mt-1 text-2xl font-semibold font-mono tabular-nums text-[#137333]">{stats.active}</p>
        </div>
        <div className="bg-white border border-[#e0e3e7] rounded-2xl p-4">
          <p className="text-xs text-[#5f6368]">{t(lang, 'স্থগিত শপ', 'Suspended')}</p>
          <p className="mt-1 text-2xl font-semibold font-mono tabular-nums text-[#b3261e]">{stats.suspended}</p>
        </div>
        <div className="bg-white border border-[#e0e3e7] rounded-2xl p-4">
          <p className="text-xs text-[#5f6368]">{t(lang, 'বরাদ্দ AI ক্রেডিট', 'Allocated AI Credits')}</p>
          <p className="mt-1 text-2xl font-semibold font-mono tabular-nums text-[#0b57d0]">
            {stats.credits.toLocaleString()}
          </p>
        </div>
      </div>

      {/* Platform Fraud-Savings & Courier Protection Report (#9) */}
      <section className="bg-white border border-[#e0e3e7] rounded-3xl p-5 lg:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-[#1f1f1f] flex items-center gap-2">
              <ShieldAlert className="w-5 h-5 text-[#0b57d0]" />
              {t(lang, 'ফ্রড-সেভিংস ও কুরিয়ার সুরক্ষা রিপোর্ট', 'Platform Fraud-Savings & Courier Protection Report')}
            </h3>
            <p className="text-xs text-[#5f6368] mt-0.5">
              {t(
                lang,
                'মার্চেন্টদের <৭৫% ঝুঁকিপূর্ণ অর্ডার আটকে আনুমানিক কত টাকা রিটার্ন কুরিয়ার খরচ বাঁচানো হয়েছে।',
                'Blocked <75% high-risk orders and estimated courier return fees saved across merchant shops.'
              )}
            </p>
          </div>
          {!isSandbox && (
            <button
              type="button"
              disabled={loadingReport}
              onClick={() => void handleLoadCloudFraudReport()}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#eef2f8] text-[#0b57d0] text-xs font-medium hover:bg-[#d3e3fd] disabled:opacity-50 self-start"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingReport ? 'animate-spin' : ''}`} />
              {loadingReport ? t(lang, 'লোড হচ্ছে...', 'Loading...') : t(lang, 'রিপোর্ট আপডেট', 'Sync Report')}
            </button>
          )}
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="p-3.5 rounded-2xl bg-[#f3f6fc] border border-[#e0e3e7]">
            <p className="text-[11px] text-[#5f6368]">{t(lang, 'আটকানো ভুয়া/ঝুঁকিপূর্ণ অর্ডার', 'Flagged Risky Orders')}</p>
            <p className="text-xl font-bold font-mono text-[#b06000] mt-0.5">
              {platformFraudMetrics.flaggedOrdersCount}
            </p>
          </div>
          <div className="p-3.5 rounded-2xl bg-[#f3f6fc] border border-[#e0e3e7]">
            <p className="text-[11px] text-[#5f6368]">{t(lang, 'প্রতিরোধকৃত রিটার্ন', 'Prevented Returns')}</p>
            <p className="text-xl font-bold font-mono text-[#1f1f1f] mt-0.5">
              {platformFraudMetrics.preventedReturnCount}
            </p>
          </div>
          <div className="p-3.5 rounded-2xl bg-[#e6f4ea] border border-[#a8dab5]">
            <p className="text-[11px] text-[#137333]">{t(lang, 'বাঁচানো কুরিয়ার খরচ', 'Est. Return Cost Saved')}</p>
            <p className="text-xl font-bold font-mono text-[#137333] mt-0.5">
              {formatTaka(platformFraudMetrics.estimatedReturnSavingsBdt)}
            </p>
          </div>
          <div className="p-3.5 rounded-2xl bg-[#f3f6fc] border border-[#e0e3e7]">
            <p className="text-[11px] text-[#5f6368]">{t(lang, 'ঝুঁকিপূর্ণ গড় ডেলিভারি রেট', 'Avg Risky Delivery Rate')}</p>
            <p className="text-xl font-bold font-mono text-[#c5221f] mt-0.5">
              {platformFraudMetrics.averageRiskyRate}%
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 pt-1 text-xs">
          {Object.entries(platformFraudMetrics.channelCounts).map(([ch, cnt]) => {
            const maxVal = Math.max(1, ...Object.values(platformFraudMetrics.channelCounts));
            const pct = Math.round((cnt / maxVal) * 100);
            return (
              <div key={ch} className="p-2.5 rounded-xl bg-[#f8f9fa] border border-[#eef0f2] space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="capitalize font-medium text-[#444746]">{ch}</span>
                  <span className="font-mono font-semibold text-[#1f1f1f]">{cnt}</span>
                </div>
                <div className="w-full h-1.5 rounded-full bg-[#e0e3e7] overflow-hidden">
                  <div className="h-full rounded-full bg-[#0b57d0]" style={{ width: `${pct}%` }} />
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-[#5f6368] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder={t(lang, 'শপের নাম বা Google ইমেইল খুঁজুন...', 'Search shop name or Google email...')}
            className="w-full h-10 pl-10 pr-4 rounded-full bg-white border border-[#c4c7c5] text-sm focus:outline-none focus:ring-2 focus:ring-[#0b57d0]"
          />
        </div>

        <div className="inline-flex items-center p-1 rounded-full bg-[#eef2f8] border border-[#e0e3e7] self-start">
          {(['all', 'active', 'suspended'] as const).map((status) => (
            <button
              key={status}
              type="button"
              onClick={() => setStatusFilter(status)}
              className={`px-3.5 py-1.5 rounded-full text-xs font-medium transition-colors whitespace-nowrap ${
                statusFilter === status
                  ? 'bg-white text-[#0b57d0] shadow-xs'
                  : 'text-[#444746] hover:text-[#1f1f1f]'
              }`}
            >
              {status === 'all'
                ? t(lang, 'সবগুলো', 'All')
                : status === 'active'
                  ? t(lang, 'সক্রিয়', 'Active')
                  : t(lang, 'স্থগিত', 'Suspended')}
            </button>
          ))}
        </div>
      </div>

      {/* Desktop Table */}
      <div className="hidden md:block bg-white border border-[#e0e3e7] rounded-3xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-[#f3f6fc] text-[#444746] text-xs font-medium border-b border-[#e0e3e7]">
              <tr>
                <th className="py-3.5 px-5">{t(lang, 'শপ ও ইমেইল', 'Shop & Google Email')}</th>
                <th className="py-3.5 px-4">{t(lang, 'প্ল্যান', 'Plan')}</th>
                <th className="py-3.5 px-4">{t(lang, 'AI ক্রেডিট', 'Credits')}</th>
                <th className="py-3.5 px-4">{t(lang, 'Google লগইন', 'Login Link')}</th>
                <th className="py-3.5 px-4">{t(lang, 'স্ট্যাটাস', 'Status')}</th>
                <th className="py-3.5 px-5 text-right">{t(lang, 'অ্যাকশন', 'Actions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#e0e3e7]">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-[#5f6368] text-sm">
                    {t(lang, 'কোনো ই-কমার্স অ্যাডমিন পাওয়া যায়নি।', 'No merchant admins found.')}
                  </td>
                </tr>
              ) : (
                filtered.map((admin) => (
                  <tr
                    key={admin.id}
                    onClick={() => setSelectedAdminId(admin.id)}
                    className="hover:bg-[#f3f6fc] cursor-pointer transition-colors group"
                  >
                    <td className="py-3.5 px-5">
                      <div className="flex items-center gap-3">
                        <span className="w-9 h-9 rounded-xl bg-[#d3e3fd] text-[#0b57d0] flex items-center justify-center shrink-0">
                          <Store className="w-4 h-4" />
                        </span>
                        <div className="min-w-0">
                          <p className="font-medium text-[#1f1f1f] group-hover:text-[#0b57d0] transition-colors truncate">
                            {admin.businessName}
                          </p>
                          <p className="text-xs text-[#5f6368] truncate">{admin.email}</p>
                        </div>
                      </div>
                    </td>
                    <td className="py-3.5 px-4 font-medium text-[#444746]">
                      {PLAN_LABEL[admin.subscriptionPlan]}
                    </td>
                    <td className="py-3.5 px-4 font-mono tabular-nums text-[#1f1f1f]">
                      {admin.creditsAllocated.toLocaleString()}
                    </td>
                    <td className="py-3.5 px-4 text-xs text-[#5f6368]">
                      {admin.linkedUid
                        ? t(lang, 'সংযুক্ত', 'Linked')
                        : t(lang, 'প্রথম লগইনের অপেক্ষায়', 'Pending login')}
                    </td>
                    <td className="py-3.5 px-4">
                      <span
                        className={`inline-flex items-center px-2.5 py-1 rounded-full text-xs font-medium ${
                          admin.status === 'active'
                            ? 'bg-[#e6f4ea] text-[#137333]'
                            : 'bg-[#f9dedc] text-[#b3261e]'
                        }`}
                      >
                        {admin.status === 'active' ? t(lang, 'সক্রিয়', 'Active') : t(lang, 'স্থগিত', 'Suspended')}
                      </span>
                    </td>
                    <td className="py-3.5 px-5" onClick={(e) => e.stopPropagation()}>
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => setSelectedAdminId(admin.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-[#d3e3fd] hover:bg-[#c2d7fa] text-[#041e49] text-xs font-medium whitespace-nowrap transition-colors"
                        >
                          <BarChart3 className="w-3.5 h-3.5" />
                          {t(lang, 'ড্যাশবোর্ড', 'Dashboard')}
                        </button>
                        <button
                          type="button"
                          onClick={() => void onOpenAdminPanel(admin)}
                          aria-label={`Open ${admin.businessName} admin panel`}
                          title={t(lang, 'অ্যাডমিন প্যানেল', 'Admin Panel')}
                          className="p-2 rounded-full hover:bg-[#e8edf5] text-[#0b57d0]"
                        >
                          <ExternalLink className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditModal(admin)}
                          aria-label={`Edit ${admin.businessName}`}
                          className="p-2 rounded-full hover:bg-[#e8edf5] text-[#444746]"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleToggleStatus(admin)}
                          aria-label={admin.status === 'active' ? `Suspend ${admin.businessName}` : `Activate ${admin.businessName}`}
                          className="p-2 rounded-full hover:bg-[#e8edf5] text-[#444746]"
                        >
                          {admin.status === 'active' ? (
                            <Ban className="w-4 h-4 text-[#b06000]" />
                          ) : (
                            <CheckCircle2 className="w-4 h-4 text-[#137333]" />
                          )}
                        </button>
                        {confirmDeleteId === admin.id ? (
                          <button
                            type="button"
                            onClick={async () => {
                              await onDeleteAdmin(admin.id);
                              if (selectedAdminId === admin.id) setSelectedAdminId(null);
                              setConfirmDeleteId(null);
                              setNotice(t(lang, `${admin.businessName} মুছে ফেলা হয়েছে।`, `${admin.businessName} removed.`));
                            }}
                            className="px-2.5 py-1 rounded-full bg-[#b3261e] text-white text-xs font-medium"
                          >
                            {t(lang, 'নিশ্চিত', 'Confirm')}
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(admin.id)}
                            aria-label={`Delete ${admin.businessName}`}
                            className="p-2 rounded-full hover:bg-[#f9dedc] text-[#b3261e]"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Mobile Card List */}
      <div className="md:hidden space-y-3">
        {filtered.length === 0 ? (
          <div className="bg-white border border-[#e0e3e7] rounded-2xl p-6 text-center text-sm text-[#5f6368]">
            {t(lang, 'কোনো ই-কমার্স অ্যাডমিন পাওয়া যায়নি।', 'No merchant admins found.')}
          </div>
        ) : (
          filtered.map((admin) => (
            <div
              key={admin.id}
              onClick={() => setSelectedAdminId(admin.id)}
              className="bg-white border border-[#e0e3e7] hover:border-[#0b57d0]/40 rounded-2xl p-4 space-y-3 cursor-pointer transition-colors"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-semibold text-[#1f1f1f] truncate">{admin.businessName}</p>
                  <p className="text-xs text-[#5f6368] truncate">{admin.email}</p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-xs font-medium ${
                      admin.status === 'active'
                        ? 'bg-[#e6f4ea] text-[#137333]'
                        : 'bg-[#f9dedc] text-[#b3261e]'
                    }`}
                  >
                    {admin.status === 'active' ? t(lang, 'সক্রিয়', 'Active') : t(lang, 'স্থগিত', 'Suspended')}
                  </span>
                  <ChevronRight className="w-4 h-4 text-[#5f6368]" />
                </div>
              </div>
              <div className="flex items-center gap-4 text-xs text-[#444746]">
                <span>{PLAN_LABEL[admin.subscriptionPlan]}</span>
                <span className="font-mono tabular-nums">{admin.creditsAllocated.toLocaleString()} credits</span>
                <span>{admin.linkedUid ? t(lang, 'সংযুক্ত', 'Linked') : t(lang, 'অপেক্ষায়', 'Pending')}</span>
              </div>
              <div
                className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#e0e3e7]"
                onClick={(e) => e.stopPropagation()}
              >
                <button
                  type="button"
                  onClick={() => setSelectedAdminId(admin.id)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#d3e3fd] text-[#041e49] text-xs font-medium"
                >
                  <BarChart3 className="w-3.5 h-3.5" />
                  {t(lang, 'ড্যাশবোর্ড', 'Dashboard')}
                </button>
                <button
                  type="button"
                  onClick={() => void onOpenAdminPanel(admin)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#eef2f8] text-[#041e49] text-xs font-medium"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  {t(lang, 'অ্যাডমিন প্যানেল', 'Admin Panel')}
                </button>
                <button
                  type="button"
                  onClick={() => openEditModal(admin)}
                  className="px-3 py-1.5 rounded-full bg-[#f3f6fc] text-[#1f1f1f] text-xs font-medium"
                >
                  {t(lang, 'এডিট', 'Edit')}
                </button>
                <button
                  type="button"
                  onClick={() => void handleToggleStatus(admin)}
                  className="px-3 py-1.5 rounded-full bg-[#f3f6fc] text-[#1f1f1f] text-xs font-medium"
                >
                  {admin.status === 'active' ? t(lang, 'স্থগিত', 'Suspend') : t(lang, 'চালু করুন', 'Activate')}
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await onDeleteAdmin(admin.id);
                    if (selectedAdminId === admin.id) setSelectedAdminId(null);
                  }}
                  className="px-3 py-1.5 rounded-full bg-[#f9dedc] text-[#b3261e] text-xs font-medium"
                >
                  {t(lang, 'মুছুন', 'Delete')}
                </button>
              </div>
            </div>
          ))
        )}
      </div>
        </>
      )}

      {superTab === 'order_confirmation' && <ConfirmationSettings lang={lang} isSandbox={isSandbox} />}

      {superTab === 'all_costs' && (
        <SuperAdminAllCostsPage
          lang={lang}
          admins={admins}
          isSandbox={isSandbox}
          activeUid={activeUid}
          activeEmail={activeEmail}
          sandboxTenants={sandboxTenants}
          cloudSnapshots={cloudSnapshots}
          gatewayUsage={gatewayUsage}
          platformInvoices={platformInvoices}
          loadingSnapshots={loadingReport}
          onRefreshSnapshots={handleLoadCloudFraudReport}
          onOpenPerAdminCalculator={() => setSuperTab('cloud_costs')}
        />
      )}

      {superTab === 'cloud_costs' && (
        <SuperAdminCloudCostCalculator
          lang={lang}
          admins={admins}
          isSandbox={isSandbox}
          activeUid={activeUid}
          sandboxTenants={sandboxTenants}
          cloudSnapshots={cloudSnapshots}
          onRefreshSnapshots={handleLoadCloudFraudReport}
          loadingSnapshots={loadingReport}
          onOpenAdminPanel={onOpenAdminPanel}
        />
      )}

      {superTab === 'billing' && (
        <section className="space-y-5">
          <div className="bg-white border border-[#e0e3e7] rounded-3xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold text-[#1f1f1f]">
                  {t(lang, 'Pay-As-You-Go (PAYG) মাস-শেষ বিলিং ও VAT ইনভয়েস', 'Pay-As-You-Go (PAYG) Month-End Billing & VAT Invoices')}
                </h3>
                <p className="text-xs text-[#5f6368] mt-0.5">
                  {t(
                    lang,
                    'মার্চেন্টদের মাসের শেষের মিটার্ড ইউসেজ বিল (১৫% VAT সহ, প্রিপেইড ক্রেডিট বাদ দিয়ে) ইস্যু করুন, Cash/bKash/Nagad পেমেন্ট ভেরিফাই করুন এবং বকেয়া শপ অটো-সাসপেন্ড করুন।',
                    'Issue month-end metered PAYG usage invoices with 15% VAT (net of prepaid deposits), verify Cash/bKash/Nagad payments, and auto-suspend overdue shops.'
                  )}
                </p>
              </div>
              {onRunOverdueAutoSuspend && (
                <button
                  type="button"
                  onClick={async () => {
                    const res = await onRunOverdueAutoSuspend();
                    setNotice(
                      t(
                        lang,
                        `বকেয়া যাচাই সম্পন্ন: ${res.overdueInvoiceCount}টি ইনভয়েস ওভারডিউ ও ${res.suspendedCount}টি শপ সাসপেন্ড হয়েছে।`,
                        `Overdue sweep complete: ${res.overdueInvoiceCount} invoice(s) marked overdue, ${res.suspendedCount} shop(s) processed.`
                      )
                    );
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#f9dedc] text-[#b3261e] text-xs font-semibold hover:opacity-90"
                >
                  <ShieldAlert className="w-3.5 h-3.5" />
                  {t(lang, 'বকেয়া চেক ও অটো-সাসপেন্ড', 'Run Overdue Check & Auto-Suspend')}
                </button>
              )}
            </div>

            {onCreatePlatformInvoice && admins.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end p-4 rounded-2xl bg-[#f3f6fc] border border-[#e0e3e7] text-xs">
                <label className="lg:col-span-2 space-y-1">
                  <span className="font-medium text-[#444746]">{t(lang, 'মার্চেন্ট শপ', 'Target Merchant')}</span>
                  <select
                    value={invoiceAdminId || admins[0].id}
                    onChange={(e) => setInvoiceAdminId(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-[#c4c7c5] bg-white"
                  >
                    {admins.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.businessName} ({PLAN_LABEL[a.subscriptionPlan]})
                      </option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="font-medium text-[#444746]">{t(lang, 'মোট ব্যবহার খরচ (৳)', 'Metered Spend (৳)')}</span>
                  <input
                    type="number"
                    min={0}
                    value={invoiceMeteredBdt}
                    onChange={(e) => setInvoiceMeteredBdt(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-[#c4c7c5] bg-white font-mono"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-medium text-[#444746]">{t(lang, 'প্রিপেইড সমন্বয় (৳)', 'Prepaid Credit (৳)')}</span>
                  <input
                    type="number"
                    min={0}
                    value={invoicePrepaidBdt}
                    onChange={(e) => setInvoicePrepaidBdt(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-[#c4c7c5] bg-white font-mono"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-medium text-[#444746]">{t(lang, 'বিলিং মাস / তারিখ', 'Period & Due Date')}</span>
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={invoiceBillingPeriod}
                      onChange={(e) => setInvoiceBillingPeriod(e.target.value)}
                      placeholder="2026-12"
                      className="w-24 px-2.5 py-2 rounded-xl border border-[#c4c7c5] bg-white font-mono"
                    />
                    <input
                      type="date"
                      value={invoiceDueDate}
                      onChange={(e) => setInvoiceDueDate(e.target.value)}
                      className="flex-1 min-w-0 px-2.5 py-2 rounded-xl border border-[#c4c7c5] bg-white font-mono"
                    />
                  </div>
                </label>
                <button
                  type="button"
                  onClick={async () => {
                    const target = admins.find((a) => a.id === (invoiceAdminId || admins[0].id)) || admins[0];
                    if (!target) return;
                    const meteredSpendBdt = Math.max(0, Math.round(Number(invoiceMeteredBdt) || 0));
                    const prepaidAppliedBdt = Math.max(0, Math.round(Number(invoicePrepaidBdt) || 0));
                    const customBaseBdt = Math.max(0, meteredSpendBdt - prepaidAppliedBdt);
                    const created = await onCreatePlatformInvoice({
                      admin: target,
                      dueDate: new Date(invoiceDueDate).toISOString(),
                      vatRate: 0.15,
                      customBaseBdt,
                      meteredSpendBdt,
                      prepaidAppliedBdt,
                      billingPeriod: invoiceBillingPeriod.trim() || new Date().toISOString().slice(0, 7),
                      modelSource: target.customModelKeyAllowed ? 'custom_byok' : 'platform',
                    });
                    setNotice(`Generated PAYG invoice ${created.id} for ${target.businessName} (${formatTaka(created.totalBdt)})`);
                  }}
                  className="px-4 py-2 rounded-full bg-[#0b57d0] text-white font-medium hover:bg-[#0842a0] whitespace-nowrap"
                >
                  {t(lang, '+ PAYG ইনভয়েস', '+ Issue PAYG Bill')}
                </button>
              </div>
            )}

            <div className="overflow-x-auto border border-[#e0e3e7] rounded-2xl">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-[#f8f9fa] border-b border-[#e0e3e7] text-[#444746]">
                  <tr>
                    <th className="py-3 px-4">Invoice</th>
                    <th className="py-3 px-4">Merchant</th>
                    <th className="py-3 px-4">Billing Mode</th>
                    <th className="py-3 px-4 text-right">Net + 15% VAT</th>
                    <th className="py-3 px-4">Due Date</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#eef0f2]">
                  {platformInvoices.map((inv) => {
                    const selectedProvider = invoicePayProviders[inv.id] || 'bkash';
                    return (
                    <tr key={inv.id}>
                      <td className="py-3 px-4 font-mono font-semibold">{inv.id}</td>
                      <td className="py-3 px-4">
                        <p className="font-medium text-[#1f1f1f]">{inv.businessName}</p>
                        <p className="text-[11px] text-[#5f6368] font-mono">{inv.merchantEmail}</p>
                      </td>
                      <td className="py-3 px-4 font-mono">
                        <span className="uppercase">{inv.plan === 'payg' ? 'PAYG' : inv.plan}</span>
                        {inv.billingPeriod && (
                          <span className="block text-[10px] text-[#5f6368]">{inv.billingPeriod}</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        <strong>{formatTaka(inv.totalBdt)}</strong>
                        <span className="block text-[10px] text-[#5f6368]">
                          {formatTaka(inv.baseAmountBdt)} + {formatTaka(inv.vatAmountBdt)} VAT
                          {typeof inv.meteredSpendBdt === 'number' && typeof inv.prepaidAppliedBdt === 'number'
                            ? ` (${formatTaka(inv.meteredSpendBdt)} - ${formatTaka(inv.prepaidAppliedBdt)})`
                            : ''}
                        </span>
                      </td>
                      <td className="py-3 px-4 font-mono">{inv.dueDate.slice(0, 10)}</td>
                      <td className="py-3 px-4 font-mono font-semibold uppercase">
                        <span
                          className={
                            inv.status === 'paid'
                              ? 'text-[#146c2e]'
                              : inv.status === 'overdue'
                                ? 'text-[#b3261e]'
                                : 'text-[#8f4e00]'
                          }
                        >
                          {inv.status}
                        </span>
                        {inv.paymentProvider && inv.status === 'paid' && (
                          <span className="block text-[10px] text-[#5f6368]">
                            {inv.paymentProvider.toUpperCase()}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          {inv.status !== 'paid' && onPayPlatformInvoice && (
                            <>
                              <select
                                aria-label={`Payment method for ${inv.id}`}
                                value={selectedProvider}
                                onChange={(e) =>
                                  setInvoicePayProviders((prev) => ({
                                    ...prev,
                                    [inv.id]: e.target.value as 'cash' | 'bkash' | 'nagad',
                                  }))
                                }
                                className="px-2 py-1 rounded-full border border-[#c4c7c5] bg-white text-[11px] font-medium"
                              >
                                <option value="cash">Cash</option>
                                <option value="bkash">bKash</option>
                                <option value="nagad">Nagad</option>
                              </select>
                              <button
                                type="button"
                                onClick={() =>
                                  void onPayPlatformInvoice(inv.id, {
                                    paymentProvider: selectedProvider,
                                    trxId: `${selectedProvider.toUpperCase()}-SA-${Date.now().toString().slice(-5)}`,
                                  })
                                }
                                className="px-2.5 py-1 rounded-full bg-[#e6f4ea] text-[#146c2e] font-medium"
                              >
                                {t(lang, 'পেইড মার্ক করুন', 'Verify Paid')}
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            onClick={() => setReceiptInvoice(inv)}
                            className="px-2.5 py-1 rounded-full border border-[#c4c7c5] text-[#1f1f1f] hover:bg-[#f3f6fc]"
                          >
                            {t(lang, 'VAT রসিদ', 'Receipt')}
                          </button>
                        </div>
                      </td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      )}

      {superTab === 'gateway_pool' && (
        <section className="space-y-5">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-white border border-[#e0e3e7] rounded-2xl p-4">
              <p className="text-xs text-[#5f6368]">{t(lang, 'মোট মাসিক MRR', 'Total Platform MRR')}</p>
              <p className="mt-1 text-xl font-bold font-mono tabular-nums text-[#1f1f1f]">
                {formatTaka(gatewayPoolSummary.totalMrrBdt)}
              </p>
            </div>
            <div className="bg-white border border-[#e0e3e7] rounded-2xl p-4">
              <p className="text-xs text-[#5f6368]">{t(lang, 'মোট API / গেটওয়ে খরচ', 'Gateway API Cost')}</p>
              <p className="mt-1 text-xl font-bold font-mono tabular-nums text-[#b06000]">
                {formatTaka(gatewayPoolSummary.totalGatewayCostBdt)}
              </p>
            </div>
            <div className="bg-white border border-[#e0e3e7] rounded-2xl p-4">
              <p className="text-xs text-[#5f6368]">{t(lang, 'নিট প্ল্যাটফর্ম মার্জিন', 'Net SaaS Margin')}</p>
              <p className="mt-1 text-xl font-bold font-mono tabular-nums text-[#146c2e]">
                {formatTaka(gatewayPoolSummary.netPlatformMarginBdt)} ({gatewayPoolSummary.platformMarginPct}%)
              </p>
            </div>
            <div className="bg-white border border-[#e0e3e7] rounded-2xl p-4">
              <p className="text-xs text-[#5f6368]">{t(lang, 'মোট গেটওয়ে ইভেন্ট', 'Total Metered Calls')}</p>
              <p className="mt-1 text-xs font-mono tabular-nums text-[#444746] space-y-0.5">
                <span className="block">OBD: {gatewayPoolSummary.totalCalls} · SMS: {gatewayPoolSummary.totalSms}</span>
                <span className="block">Courier: {gatewayPoolSummary.totalCourierChecks} · Gemini: {gatewayPoolSummary.totalGeminiReplies}</span>
              </p>
            </div>
          </div>

          <div className="bg-white border border-[#e0e3e7] rounded-3xl overflow-hidden">
            <div className="px-6 py-4 border-b border-[#e0e3e7]">
              <h3 className="text-base font-semibold text-[#1f1f1f]">
                {t(lang, 'টেন্যান্ট-ভিত্তিক গেটওয়ে মিটারিং ও মার্জিন', 'Per-Tenant Gateway Pool Cost vs. Subscription Margin')}
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-[#f8f9fa] border-b border-[#e0e3e7] text-[#444746]">
                  <tr>
                    <th className="py-3 px-5">Merchant</th>
                    <th className="py-3 px-4 text-right">MRR</th>
                    <th className="py-3 px-3 text-right">MuthoFun OBD</th>
                    <th className="py-3 px-3 text-right">BDBulkSMS</th>
                    <th className="py-3 px-3 text-right">BDCourier</th>
                    <th className="py-3 px-3 text-right">Gemini AI</th>
                    <th className="py-3 px-4 text-right">Net Margin</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#eef0f2] font-mono tabular-nums">
                  {gatewayPoolSummary.rows.map((row) => (
                    <tr key={row.ownerId}>
                      <td className="py-3 px-5 font-sans">
                        <p className="font-medium text-[#1f1f1f]">{row.businessName}</p>
                        <p className="text-[11px] uppercase font-mono text-[#5f6368]">{row.subscriptionPlan}</p>
                      </td>
                      <td className="py-3 px-4 text-right font-semibold">{formatTaka(row.mrrBdt)}</td>
                      <td className="py-3 px-3 text-right">{formatTaka(row.muthofunCostBdt)}</td>
                      <td className="py-3 px-3 text-right">{formatTaka(row.smsCostBdt)}</td>
                      <td className="py-3 px-3 text-right">{formatTaka(row.courierCheckCostBdt)}</td>
                      <td className="py-3 px-3 text-right">{formatTaka(row.geminiCostBdt)}</td>
                      <td className="py-3 px-4 text-right font-bold text-[#146c2e]">
                        {formatTaka(row.netMarginBdt)} ({row.marginPct}%)
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Connected Tenant Channels (Meta & WhatsApp) */}
          <div className="bg-white border border-[#e0e3e7] rounded-3xl overflow-hidden">
            <div className="px-6 py-4 border-b border-[#e0e3e7] flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold text-[#1f1f1f]">
                  {t(lang, 'সংযুক্ত টেন্যান্ট চ্যানেল (Meta ও WhatsApp)', 'Connected Tenant Channels (Meta & WhatsApp)')}
                </h3>
                <p className="text-xs text-[#5f6368] mt-0.5">
                  {t(
                    lang,
                    'প্রতিটি মার্চেন্টের পেজ আইডি ও হোয়াটসঅ্যাপ সংযোগের স্ট্যাটাস — কোনো গোপন টোকেন এখানে দেখানো হয় না।',
                    'Per-merchant Page and WhatsApp routing overview — tokens and verify secrets are never exposed here.'
                  )}
                </p>
              </div>
              <button
                type="button"
                disabled={loadingChannelsOverview}
                onClick={() => void loadChannelsOverview()}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#eef2f8] hover:bg-[#d3e3fd] text-[#0b57d0] text-xs font-medium disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingChannelsOverview ? 'animate-spin' : ''}`} />
                {t(lang, 'রিফ্রেশ', 'Refresh')}
              </button>
            </div>

            {channelsOverview && (
              <div className="px-6 py-3 bg-[#f8f9fa] border-b border-[#e0e3e7] flex flex-wrap items-center gap-2 text-[11px]">
                <span
                  className={`px-2.5 py-1 rounded-full font-medium ${
                    channelsOverview.encryptionKeyConfigured
                      ? 'bg-[#e6f4ea] text-[#137333]'
                      : 'bg-[#fef7e0] text-[#8f4e00]'
                  }`}
                >
                  {channelsOverview.encryptionKeyConfigured
                    ? t(lang, 'টোকেন এনক্রিপশন কী: সেট আছে', 'Token Encryption Key: Configured')
                    : t(lang, 'টোকেন এনক্রিপশন কী: অস্থায়ী (CHANNEL_TOKEN_ENCRYPTION_KEY সেট করুন)', 'Token Encryption Key: Ephemeral (set CHANNEL_TOKEN_ENCRYPTION_KEY)')}
                </span>
                <span
                  className={`px-2.5 py-1 rounded-full font-medium ${
                    channelsOverview.metaAppSecretConfigured
                      ? 'bg-[#e8f0fe] text-[#0b57d0]'
                      : 'bg-[#f1f3f4] text-[#444746]'
                  }`}
                >
                  Meta App Secret: {channelsOverview.metaAppSecretConfigured ? 'ON' : 'OFF'}
                </span>
                <span className="ml-auto font-mono text-[#444746] whitespace-nowrap">
                  {channelsOverview.liveTokenCount}/{channelsOverview.activeChannels} live tokens · {channelsOverview.totalChannels} total
                </span>
              </div>
            )}

            {channelsOverviewError && (
              <div className="px-6 py-3 bg-[#fce8e6] text-[#c5221f] text-xs">{channelsOverviewError}</div>
            )}

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-[#f8f9fa] border-b border-[#e0e3e7] text-[#444746]">
                  <tr>
                    <th className="py-3 px-5">{t(lang, 'মার্চেন্ট', 'Merchant')}</th>
                    <th className="py-3 px-4">{t(lang, 'চ্যানেল', 'Channel')}</th>
                    <th className="py-3 px-4">{t(lang, 'অ্যাকাউন্ট / পেজ আইডি', 'Account / ID')}</th>
                    <th className="py-3 px-4">{t(lang, 'স্ট্যাটাস', 'Status')}</th>
                    <th className="py-3 px-4">{t(lang, 'টোকেন', 'Live Token')}</th>
                    <th className="py-3 px-4">{t(lang, 'সর্বশেষ Webhook', 'Last Webhook')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#eef0f2]">
                  {channelsOverview && channelsOverview.channels.length === 0 && (
                    <tr>
                      <td colSpan={6} className="py-6 px-5 text-center text-[#5f6368]">
                        {t(
                          lang,
                          'এখনও কোনো মার্চেন্ট Facebook Page বা WhatsApp সংযুক্ত করেননি।',
                          'No merchant has connected a Facebook Page, Messenger, Instagram, or WhatsApp channel yet.'
                        )}
                      </td>
                    </tr>
                  )}
                  {channelsOverview?.channels.map((row) => (
                    <tr key={`${row.shopKey}:${row.channel}`}>
                      <td className="py-3 px-5">
                        <p className="font-medium text-[#1f1f1f]">{row.businessName}</p>
                        <p className="text-[11px] font-mono text-[#5f6368]">{row.shopKey}</p>
                      </td>
                      <td className="py-3 px-4 uppercase text-[11px] font-semibold text-[#0b57d0]">
                        {row.channel.replace('_', ' ')}
                      </td>
                      <td className="py-3 px-4">
                        <p className="text-[#1f1f1f]">{row.accountName || '—'}</p>
                        <p className="text-[11px] font-mono text-[#5f6368]">{row.accountId || '—'}</p>
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                            row.enabled
                              ? 'bg-[#e6f4ea] text-[#137333]'
                              : 'bg-[#fef7e0] text-[#8f4e00]'
                          }`}
                        >
                          {row.enabled ? t(lang, 'চালু', 'Active') : t(lang, 'বিরতি', 'Paused')}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                            row.secretConfigured
                              ? 'bg-[#e8f0fe] text-[#0b57d0]'
                              : 'bg-[#fce8e6] text-[#c5221f]'
                          }`}
                        >
                          {row.secretConfigured
                            ? t(lang, 'সেভড', 'Configured')
                            : t(lang, 'নেই', 'Missing')}
                        </span>
                        {row.channel === 'whatsapp' && row.notifyToConfigured && (
                          <span className="ml-1.5 text-[10px] text-[#137333] font-medium">
                            {t(lang, 'অ্যালার্ট ✓', 'Alert ✓')}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 font-mono text-[11px] text-[#5f6368]">
                        {row.lastWebhookAt ? new Date(row.lastWebhookAt).toLocaleString() : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      )}

      {superTab === 'broadcasts_blacklist' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Platform Broadcast Publisher */}
          <section className="bg-white border border-[#e0e3e7] rounded-3xl p-6 space-y-4">
            <h3 className="text-base font-semibold text-[#1f1f1f]">
              {t(lang, 'প্ল্যাটফর্ম ব্রডকাস্ট ও সিস্টেম ঘোষণা', 'Platform Broadcasts & System Announcements')}
            </h3>
            {onSavePlatformBroadcast && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!bcTitle.trim() || !bcMessage.trim()) return;
                  await onSavePlatformBroadcast({
                    title: bcTitle.trim(),
                    message: bcMessage.trim(),
                    severity: bcSeverity,
                    targetPlan: bcTargetPlan,
                    active: true,
                  });
                  setBcTitle('');
                  setBcMessage('');
                  setNotice('Platform announcement published to target merchant dashboards.');
                }}
                className="space-y-3 text-xs"
              >
                <input
                  required
                  value={bcTitle}
                  onChange={(e) => setBcTitle(e.target.value)}
                  placeholder={t(lang, 'ঘোষণার শিরোনাম...', 'Announcement title...')}
                  className="w-full px-3.5 py-2 rounded-xl border border-[#c4c7c5] text-sm"
                />
                <textarea
                  required
                  rows={2}
                  value={bcMessage}
                  onChange={(e) => setBcMessage(e.target.value)}
                  placeholder={t(lang, 'সিস্টেম মেইনটেনেন্স বা ফিচার আপডেটের বার্তা...', 'Banner message shown inside merchant dashboards...')}
                  className="w-full px-3.5 py-2 rounded-xl border border-[#c4c7c5]"
                />
                <div className="grid grid-cols-2 gap-3">
                  <select
                    value={bcSeverity}
                    onChange={(e) => setBcSeverity(e.target.value as PlatformBroadcast['severity'])}
                    className="px-3 py-2 rounded-xl border border-[#c4c7c5] bg-white"
                  >
                    <option value="info">Info Banner</option>
                    <option value="feature">Feature Release</option>
                    <option value="warning">Warning Alert</option>
                    <option value="maintenance">Maintenance Notice</option>
                  </select>
                  <select
                    value={bcTargetPlan}
                    onChange={(e) => setBcTargetPlan(e.target.value as PlatformBroadcast['targetPlan'])}
                    className="px-3 py-2 rounded-xl border border-[#c4c7c5] bg-white"
                  >
                    <option value="all">All Merchants</option>
                    <option value="payg">Pay-As-You-Go (PAYG)</option>
                    <option value="starter">Starter Tier (Legacy)</option>
                    <option value="growth">Growth Tier (Legacy)</option>
                    <option value="pro">Pro Tier (Legacy)</option>
                  </select>
                </div>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-full bg-[#0b57d0] text-white font-medium hover:bg-[#0842a0]"
                >
                  {t(lang, 'ব্রডকাস্ট প্রকাশ করুন', 'Publish Announcement')}
                </button>
              </form>
            )}

            <div className="divide-y divide-[#eef0f2] border border-[#e0e3e7] rounded-2xl overflow-hidden text-xs">
              {platformBroadcasts.map((bc) => (
                <div key={bc.id} className="p-3.5 flex items-start justify-between gap-3">
                  <div className="space-y-0.5">
                    <p className="font-semibold text-[#1f1f1f]">
                      {bc.title} · <span className="font-mono uppercase text-[#0b57d0]">{bc.targetPlan}</span>
                    </p>
                    <p className="text-[#5f6368]">{bc.message}</p>
                  </div>
                  {onSavePlatformBroadcast && (
                    <button
                      type="button"
                      onClick={() =>
                        void onSavePlatformBroadcast({
                          id: bc.id,
                          title: bc.title,
                          message: bc.message,
                          severity: bc.severity,
                          targetPlan: bc.targetPlan,
                          active: !bc.active,
                        })
                      }
                      className={`px-2.5 py-1 rounded-full font-medium shrink-0 ${
                        bc.active ? 'bg-[#e6f4ea] text-[#146c2e]' : 'bg-[#f8f9fa] text-[#5f6368]'
                      }`}
                    >
                      {bc.active ? 'Active' : 'Paused'}
                    </button>
                  )}
                </div>
              ))}
            </div>
          </section>

          {/* Shared Cross-Shop Fraud Blacklist Network */}
          <section className="bg-white border border-[#e0e3e7] rounded-3xl p-6 space-y-4">
            <div>
              <h3 className="text-base font-semibold text-[#1f1f1f]">
                {t(lang, 'ক্রস-শপ ফ্রড ব্ল্যাকলিস্ট মডারেশন', 'Cross-Shop Fraud Blacklist Network')}
              </h3>
              <p className="text-xs text-[#5f6368] mt-0.5">
                {t(
                  lang,
                  'জিরো-PII SHA-256 হ্যাশ ও মাস্কড নম্বর — কোনো কাঁচা ব্যক্তিগত তথ্য সংরক্ষিত হয় না।',
                  'Zero-PII SHA-256 phone hashes shared platform-wide to flag serial fake orders.'
                )}
              </p>
            </div>
            <div className="divide-y divide-[#eef0f2] border border-[#e0e3e7] rounded-2xl overflow-hidden text-xs">
              {fraudBlacklist.map((entry) => (
                <div key={entry.phoneHash} className="p-3.5 flex flex-wrap items-center justify-between gap-2">
                  <div className="space-y-0.5 min-w-0">
                    <p className="font-mono font-semibold text-[#1f1f1f]">
                      {entry.maskedPhone} · Risk {entry.riskScore}% · {entry.reportCount} reports ({entry.reportedByShopCount} shops)
                    </p>
                    <p className="text-[#5f6368] truncate">{entry.reason}</p>
                    <p className="font-mono text-[10px] text-[#5f6368] truncate">
                      Hash: {entry.phoneHash.slice(0, 20)}...
                    </p>
                  </div>
                  {onUpdateBlacklistStatus && (
                    <div className="flex items-center gap-1.5">
                      {(['active', 'disputed', 'cleared'] as const).map((st) => (
                        <button
                          key={st}
                          type="button"
                          onClick={() => void onUpdateBlacklistStatus(entry.phoneHash, st)}
                          className={`px-2.5 py-1 rounded-full capitalize font-medium border ${
                            entry.status === st
                              ? 'bg-[#d3e3fd] border-[#0b57d0] text-[#041e49]'
                              : 'bg-white border-[#e0e3e7] text-[#5f6368]'
                          }`}
                        >
                          {st}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {superTab === 'audit_support' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Support Ticket Queue */}
          <section className="lg:col-span-7 bg-white border border-[#e0e3e7] rounded-3xl p-6 space-y-4">
            <h3 className="text-base font-semibold text-[#1f1f1f]">
              {t(lang, 'মার্চেন্ট সাপোর্ট টিকিট কিউ', 'Merchant Support Ticket Queue')} ({supportTickets.length})
            </h3>
            <div className="space-y-4">
              {supportTickets.map((ticket) => (
                <article key={ticket.id} className="p-4 rounded-2xl border border-[#e0e3e7] space-y-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-semibold text-sm text-[#1f1f1f]">{ticket.subject}</p>
                      <p className="font-mono text-[#5f6368]">
                        {ticket.businessName} ({ticket.merchantEmail}) · {ticket.priority.toUpperCase()}
                      </p>
                    </div>
                    {onUpdateSupportTicketStatus && (
                      <select
                        value={ticket.status}
                        onChange={(e) =>
                          void onUpdateSupportTicketStatus(
                            ticket.id,
                            e.target.value as SupportTicket['status']
                          )
                        }
                        className="px-2.5 py-1 rounded-full border border-[#c4c7c5] bg-white font-mono text-[11px]"
                      >
                        <option value="open">OPEN</option>
                        <option value="in_progress">IN PROGRESS</option>
                        <option value="resolved">RESOLVED</option>
                      </select>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    {ticket.replies.map((rep) => (
                      <div
                        key={rep.id}
                        className={`p-2.5 rounded-xl ${
                          rep.senderRole === 'super_admin' ? 'bg-[#eef2f8] text-[#041e49]' : 'bg-[#f8f9fa]'
                        }`}
                      >
                        <p className="font-mono text-[10px] text-[#5f6368]">
                          {rep.senderRole === 'super_admin' ? 'Super Admin' : rep.senderEmail} ·{' '}
                          {new Date(rep.createdAt).toLocaleString()}
                        </p>
                        <p className="mt-0.5 text-[#1f1f1f]">{rep.message}</p>
                      </div>
                    ))}
                  </div>

                  {onReplySupportTicket && (
                    <div className="flex gap-2">
                      <input
                        value={ticketReplies[ticket.id] || ''}
                        onChange={(e) =>
                          setTicketReplies((prev) => ({ ...prev, [ticket.id]: e.target.value }))
                        }
                        placeholder={t(lang, 'সুপার অ্যাডমিন উত্তর লিখুন...', 'Reply as Super Admin...')}
                        className="flex-1 px-3 py-1.5 rounded-full border border-[#c4c7c5]"
                      />
                      <button
                        type="button"
                        disabled={!(ticketReplies[ticket.id] || '').trim()}
                        onClick={async () => {
                          const msg = (ticketReplies[ticket.id] || '').trim();
                          if (!msg) return;
                          await onReplySupportTicket(ticket.id, msg, 'in_progress');
                          setTicketReplies((prev) => ({ ...prev, [ticket.id]: '' }));
                        }}
                        className="px-4 py-1.5 rounded-full bg-[#0b57d0] text-white font-medium disabled:opacity-50"
                      >
                        {t(lang, 'উত্তর পাঠান', 'Send Reply')}
                      </button>
                    </div>
                  )}
                </article>
              ))}
            </div>
          </section>

          {/* Platform Audit Stream */}
          <section className="lg:col-span-5 bg-white border border-[#e0e3e7] rounded-3xl p-6 space-y-4 self-start">
            <h3 className="text-base font-semibold text-[#1f1f1f]">
              {t(lang, 'প্ল্যাটফর্ম অডিট স্ট্রিম', 'Recent Tenant Audit Events')}
            </h3>
            {platformAuditFeed.length === 0 ? (
              <p className="text-xs text-[#5f6368]">
                {t(lang, 'কোনো সাম্প্রতিক অডিট লগ নেই।', 'No audit logs loaded yet.')}
              </p>
            ) : (
              <div className="divide-y divide-[#eef0f2] border border-[#e0e3e7] rounded-2xl overflow-hidden text-xs">
                {platformAuditFeed.map((log, idx) => (
                  <div key={`${log.ownerId || 'tenant'}_${log.id}_${idx}`} className="p-3 space-y-0.5">
                    <p className="font-medium text-[#1f1f1f]">
                      <span className="font-mono text-[10px] uppercase text-[#0b57d0] mr-1.5">
                        {log.action}
                      </span>{' '}
                      {log.summary}
                    </p>
                    <p className="font-mono text-[10px] text-[#5f6368]">
                      {log.actorEmail} · {new Date(log.createdAt).toLocaleString()}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* Printable VAT Receipt Modal */}
      {receiptInvoice && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          onClick={() => setReceiptInvoice(null)}
        >
          <div
            className="w-full max-w-md bg-white rounded-3xl border border-[#e0e3e7] p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="no-print flex items-center justify-between">
              <h4 className="text-base font-semibold text-[#1f1f1f]">
                {t(lang, 'SaaS VAT ইনভয়েস রসিদ', 'SaaS Tax / VAT Receipt')}
              </h4>
              <button type="button" onClick={() => setReceiptInvoice(null)} aria-label="Close VAT receipt">
                <X className="w-5 h-5 text-[#444746]" />
              </button>
            </div>

            <div id="printable-vat-receipt" className="p-4 rounded-2xl border border-[#c4c7c5] space-y-3 text-xs">
              <div className="flex justify-between border-b border-[#e0e3e7] pb-2">
                <div>
                  <p className="font-bold text-sm">RUcommerce SaaS Billing</p>
                  <p className="text-[#5f6368]">BIN / VAT Reg: BD-992014-01</p>
                </div>
                <div className="text-right font-mono">
                  <p className="font-bold">#{receiptInvoice.id}</p>
                  <p className="text-[11px] uppercase">{receiptInvoice.status}</p>
                </div>
              </div>
              <div>
                <p className="font-semibold text-[#1f1f1f]">{receiptInvoice.businessName}</p>
                <p className="font-mono text-[#5f6368]">{receiptInvoice.merchantEmail}</p>
              </div>
              <div className="space-y-1 font-mono tabular-nums border-t border-[#eef0f2] pt-2">
                {typeof receiptInvoice.meteredSpendBdt === 'number' && (
                  <div className="flex justify-between text-[#5f6368]">
                    <span>Metered Spend</span>
                    <span>{formatTaka(receiptInvoice.meteredSpendBdt)}</span>
                  </div>
                )}
                {typeof receiptInvoice.prepaidAppliedBdt === 'number' && receiptInvoice.prepaidAppliedBdt > 0 && (
                  <div className="flex justify-between text-[#146c2e]">
                    <span>Prepaid Credits Deducted</span>
                    <span>-{formatTaka(receiptInvoice.prepaidAppliedBdt)}</span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span>
                    {receiptInvoice.plan === 'payg'
                      ? `Pay-As-You-Go Usage${receiptInvoice.billingPeriod ? ` (${receiptInvoice.billingPeriod})` : ''}`
                      : `${receiptInvoice.plan.toUpperCase()} Subscription`}
                  </span>
                  <span>{formatTaka(receiptInvoice.baseAmountBdt)}</span>
                </div>
                <div className="flex justify-between text-[#5f6368]">
                  <span>Govt. VAT (15%)</span>
                  <span>{formatTaka(receiptInvoice.vatAmountBdt)}</span>
                </div>
                <div className="flex justify-between font-bold text-sm border-t border-[#e0e3e7] pt-1">
                  <span>Total BDT</span>
                  <span>{formatTaka(receiptInvoice.totalBdt)}</span>
                </div>
              </div>
              {receiptInvoice.trxId && (
                <p className="font-mono text-[11px] text-[#146c2e]">
                  Paid via {receiptInvoice.paymentProvider?.toUpperCase()} · {receiptInvoice.trxId}
                </p>
              )}
            </div>

            <button
              type="button"
              onClick={() => window.print()}
              className="no-print w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-full bg-[#0b57d0] text-white text-sm font-medium hover:bg-[#0842a0]"
            >
              <Printer className="w-4 h-4" />
              {t(lang, 'রসিদ প্রিন্ট / PDF সেভ', 'Print / Save PDF Receipt')}
            </button>
          </div>
        </div>
      )}
        </>
      )}

      {/* Create / Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="admin-modal-title"
            className="w-full max-w-lg bg-white rounded-3xl p-6 shadow-lg max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between mb-5">
              <h3 id="admin-modal-title" className="text-lg font-semibold text-[#1f1f1f]">
                {editing
                  ? t(lang, 'ই-কমার্স অ্যাডমিন এডিট করুন', 'Edit E-Commerce Admin')
                  : t(lang, 'নতুন ই-কমার্স অ্যাডমিন তৈরি করুন', 'Create E-Commerce Admin')}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Close modal"
                className="p-2 rounded-full hover:bg-[#f3f6fc] text-[#444746]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {formError && (
              <div className="mb-4 px-4 py-2.5 rounded-2xl bg-[#f9dedc] text-[#b3261e] text-xs">
                {formError}
              </div>
            )}

            <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
              <div>
                <label htmlFor="admin-shop-name" className="block text-xs font-medium text-[#444746] mb-1">
                  {t(lang, 'শপ / ব্যবসার নাম *', 'Shop / Business Name *')}
                </label>
                <input
                  id="admin-shop-name"
                  required
                  value={businessName}
                  onChange={(e) => setBusinessName(e.target.value)}
                  placeholder="e.g., Dhaka Fashion BD"
                  className="w-full h-10 px-3.5 rounded-xl border border-[#c4c7c5] text-sm focus:outline-none focus:ring-2 focus:ring-[#0b57d0]"
                />
              </div>

              <div>
                <label htmlFor="admin-google-email" className="block text-xs font-medium text-[#444746] mb-1">
                  {t(lang, 'মার্চেন্ট Google ইমেইল *', 'Merchant Google Email *')}
                </label>
                <input
                  id="admin-google-email"
                  type="email"
                  required
                  disabled={Boolean(editing)}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="shopowner@gmail.com"
                  className="w-full h-10 px-3.5 rounded-xl border border-[#c4c7c5] text-sm disabled:bg-[#f3f6fc] disabled:text-[#5f6368] focus:outline-none focus:ring-2 focus:ring-[#0b57d0]"
                />
                {!editing && (
                  <p className="mt-1 text-[11px] text-[#5f6368]">
                    {t(
                      lang,
                      'মার্চেন্ট এই Google ইমেইল দিয়ে সাইন ইন করলে শুধু তার নিজের শপের ডাটা দেখতে পাবে।',
                      'When this Google email signs in, they can see only their own isolated shop workspace.'
                    )}
                  </p>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label htmlFor="admin-type" className="block text-xs font-medium text-[#444746] mb-1">
                    {t(lang, 'ধরন', 'Business Type')}
                  </label>
                  <select
                    id="admin-type"
                    value={businessType}
                    onChange={(e) => setBusinessType(e.target.value as 'ecommerce' | 'service' | 'hybrid')}
                    className="w-full h-10 px-3 rounded-xl border border-[#c4c7c5] text-sm bg-white"
                  >
                    <option value="ecommerce">E-Commerce</option>
                    <option value="service">Service</option>
                    <option value="hybrid">Hybrid</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="admin-plan" className="block text-xs font-medium text-[#444746] mb-1">
                    {t(lang, 'বিলিং মোড', 'Billing Mode')}
                  </label>
                  <select
                    id="admin-plan"
                    value={subscriptionPlan}
                    onChange={(e) => handlePlanChange(e.target.value as SubscriptionPlan)}
                    className="w-full h-10 px-3 rounded-xl border border-[#c4c7c5] text-sm bg-white"
                  >
                    <option value="payg">Pay-As-You-Go (Credit)</option>
                    <option value="starter">Starter (Legacy)</option>
                    <option value="growth">Growth (Legacy)</option>
                    <option value="pro">Pro (Legacy)</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="admin-credits" className="block text-xs font-medium text-[#444746] mb-1">
                    {t(lang, 'প্রিপেইড ক্রেডিট', 'Prepaid Credits')}
                  </label>
                  <input
                    id="admin-credits"
                    type="number"
                    min={0}
                    max={1000000}
                    value={creditsAllocated}
                    onChange={(e) => setCreditsAllocated(Number(e.target.value))}
                    className="w-full h-10 px-3 rounded-xl border border-[#c4c7c5] text-sm font-mono"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="admin-domain" className="block text-xs font-medium text-[#444746] mb-1">
                  {t(lang, 'ওয়েবসাইট ডোমেইন (ঐচ্ছিক)', 'Website Domain (Optional)')}
                </label>
                <input
                  id="admin-domain"
                  value={allowedDomain}
                  onChange={(e) => setAllowedDomain(e.target.value)}
                  placeholder="https://myshop.com"
                  className="w-full h-10 px-3.5 rounded-xl border border-[#c4c7c5] text-sm focus:outline-none focus:ring-2 focus:ring-[#0b57d0]"
                />
              </div>

              <div>
                <label htmlFor="admin-api-url" className="block text-xs font-medium text-[#444746] mb-1">
                  {t(lang, 'Product List API URL (ঐচ্ছিক)', 'Product List API URL (Optional)')}
                </label>
                <input
                  id="admin-api-url"
                  value={productApiUrl}
                  onChange={(e) => setProductApiUrl(e.target.value)}
                  placeholder="https://myshop.com/api/products"
                  className="w-full h-10 px-3.5 rounded-xl border border-[#c4c7c5] text-sm focus:outline-none focus:ring-2 focus:ring-[#0b57d0]"
                />
              </div>

              <div className="flex items-center justify-between p-3.5 rounded-2xl bg-[#f8f9fa] border border-[#e0e3e7]">
                <div className="space-y-0.5">
                  <label htmlFor="admin-custom-model-allowed" className="text-xs font-semibold text-[#1f1f1f] cursor-pointer">
                    {t(lang, 'কাস্টম AI মডেল কি ব্যবহারের অনুমতি (Allow Custom Key)', 'Allow Custom AI Model Key')}
                  </label>
                  <p className="text-[11px] text-[#5f6368]">
                    {t(
                      lang,
                      'চালু করলে মার্চেন্ট তার অ্যাডমিন প্যানেল থেকে নিজস্ব OpenAI, Gemini বা Anthropic কি দিয়ে চ্যাট ও এআই ফিচার চালাতে পারবেন।',
                      'Allows this merchant to configure and use their own custom LLM API subscription key in their admin panel.'
                    )}
                  </p>
                </div>
                <input
                  id="admin-custom-model-allowed"
                  type="checkbox"
                  checked={customModelKeyAllowed}
                  onChange={(e) => setCustomModelKeyAllowed(e.target.checked)}
                  className="w-5 h-5 rounded border-[#c4c7c5] text-[#0b57d0] focus:ring-[#0b57d0] cursor-pointer"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 rounded-full border border-[#c4c7c5] text-sm font-medium text-[#444746] hover:bg-[#f3f6fc]"
                >
                  {t(lang, 'বাতিল', 'Cancel')}
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 rounded-full bg-[#0b57d0] hover:bg-[#0842a0] text-white text-sm font-medium disabled:opacity-60"
                >
                  {saving
                    ? t(lang, 'সংরক্ষণ হচ্ছে...', 'Saving...')
                    : editing
                      ? t(lang, 'আপডেট করুন', 'Save Changes')
                      : t(lang, 'অ্যাডমিন তৈরি করুন', 'Create Admin')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
