import React, { useMemo, useState } from 'react';
import {
  BellRing,
  Calculator,
  CheckCircle2,
  ClipboardList,
  CreditCard,
  FileText,
  PhoneCall,
  Printer,
  Shield,
  Volume2,
  X,
  Zap,
} from 'lucide-react';
import type {
  AuditLogEntry,
  BillingPaymentProvider,
  BillingTopUpRequest,
  LanguageCode,
  PlatformInvoice,
  WorkspaceProfile,
} from '../types';
import { t } from '../lib/i18n';
import { apiFetch } from '../lib/apiClient';
import { formatTaka } from '../utils/commerce';
import {
  evaluateCustomPaygDeposit,
  evaluatePaygBillingSummary,
  PAYG_RATES,
  TOPUP_PACKAGES,
} from '../utils/commerceExtensions';
import { FRAUD_SUCCESS_THRESHOLD } from '../utils/fraudCheck';
import {
  getBrowserNotificationPermission,
  playAlertChime,
  requestBrowserNotificationPermission,
} from '../utils/soundAlerts';
import {
  BD_SMS_PROVIDERS,
  BD_VOICE_PROVIDERS,
  type BdSmsProviderId,
  type BdVoiceProviderId,
} from '../utils/bdProviders';
import { CloudCostCalculator } from './CloudCostCalculator';

interface AgentSettingsViewProps {
  lang: LanguageCode;
  workspace: WorkspaceProfile;
  isSandbox?: boolean;
  canPersist?: boolean;
  customModelAllowed?: boolean;
  auditLogs: AuditLogEntry[];
  billingRequests: BillingTopUpRequest[];
  platformInvoices?: PlatformInvoice[];
  onPayPlatformInvoice?: (
    invoiceId: string,
    input: { paymentProvider: BillingPaymentProvider; trxId: string }
  ) => Promise<void>;
  onUpdateWorkspace: (patch: Partial<WorkspaceProfile>) => Promise<void>;
  onSubmitBillingTopUp: (input: {
    packageId: string;
    customAmountBdt?: number;
    paymentProvider: 'bkash' | 'nagad' | 'cash';
    trxId: string;
  }) => Promise<BillingTopUpRequest>;
  activeSubTab?: AgentSettingsTab;
  onSelectSubTab?: (tab: AgentSettingsTab) => void;
}

type AgentSettingsTab = 'wallet' | 'calculator' | 'settings' | 'audit';

export function AgentSettingsView({
  lang,
  workspace,
  isSandbox = false,
  canPersist = true,
  customModelAllowed = true,
  auditLogs,
  billingRequests,
  platformInvoices = [],
  onPayPlatformInvoice,
  onUpdateWorkspace,
  onSubmitBillingTopUp,
  activeSubTab,
  onSelectSubTab,
}: AgentSettingsViewProps) {
  const [internalTab, setInternalTab] = useState<AgentSettingsTab>(activeSubTab || 'wallet');
  const activeTab = activeSubTab !== undefined ? activeSubTab : internalTab;
  const setActiveTab = (tab: AgentSettingsTab) => {
    setInternalTab(tab);
    onSelectSubTab?.(tab);
  };

  const [businessName, setBusinessName] = useState(workspace.businessName);
  const [businessType, setBusinessType] = useState(workspace.businessType);
  const [agentTone, setAgentTone] = useState(workspace.agentTone);
  const [defaultLang, setDefaultLang] = useState(workspace.defaultLang);
  const [autoReplyEnabled, setAutoReplyEnabled] = useState(workspace.autoReplyEnabled);
  const [insideDhaka, setInsideDhaka] = useState(workspace.deliveryInsideDhaka);
  const [outsideDhaka, setOutsideDhaka] = useState(workspace.deliveryOutsideDhaka);

  // Extended settings
  const [fraudThreshold, setFraudThreshold] = useState(
    workspace.fraudThreshold || FRAUD_SUCCESS_THRESHOLD
  );
  const [advanceCharge, setAdvanceCharge] = useState(workspace.advanceChargeAmount || 100);
  const [soundAlertsEnabled, setSoundAlertsEnabled] = useState(
    workspace.soundAlertsEnabled !== false
  );
  const [pushAlertsEnabled, setPushAlertsEnabled] = useState(Boolean(workspace.pushAlertsEnabled));
  const [bkashTestMode, setBkashTestMode] = useState(workspace.bkashTestMode !== false);
  const [nagadTestMode, setNagadTestMode] = useState(workspace.nagadTestMode !== false);
  const [smsTestMode, setSmsTestMode] = useState(workspace.smsTestMode !== false);
  const [autoCallEnabled, setAutoCallEnabled] = useState(Boolean(workspace.autoCallEnabled));
  const [autoCallTestMode, setAutoCallTestMode] = useState(workspace.autoCallTestMode !== false);
  const [fraudNetworkOptIn, setFraudNetworkOptIn] = useState(workspace.fraudNetworkOptIn !== false);
  const [smsProvider, setSmsProvider] = useState<BdSmsProviderId>(workspace.smsProvider || 'bdbulksms');
  const [voiceCallProvider, setVoiceCallProvider] = useState<BdVoiceProviderId>(
    workspace.voiceCallProvider || 'bd_obd'
  );
  const [pushPermission, setPushPermission] = useState(() => getBrowserNotificationPermission());
  const [saved, setSaved] = useState(false);
  const [receiptInvoice, setReceiptInvoice] = useState<PlatformInvoice | null>(null);
  const [payingInvId, setPayingInvId] = useState<string | null>(null);
  const [invoicePayMethodById, setInvoicePayMethodById] = useState<
    Record<string, 'cash' | 'bkash' | 'nagad'>
  >({});

  React.useEffect(() => {
    setAutoCallEnabled(Boolean(workspace.autoCallEnabled));
    setAutoCallTestMode(workspace.autoCallTestMode !== false);
    setSmsProvider(workspace.smsProvider || 'bdbulksms');
    setVoiceCallProvider(workspace.voiceCallProvider || 'bd_obd');
  }, [
    workspace.autoCallEnabled,
    workspace.autoCallTestMode,
    workspace.smsProvider,
    workspace.voiceCallProvider,
  ]);

  // PAYG Credit Deposit state
  const [depositMode, setDepositMode] = useState<'preset' | 'custom'>('preset');
  const [selectedPkgId, setSelectedPkgId] = useState(TOPUP_PACKAGES[0].id);
  const [customDepositBdt, setCustomDepositBdt] = useState<number>(1200);
  const [topupProvider, setTopupProvider] = useState<'cash' | 'bkash' | 'nagad'>('bkash');
  const [topupTrxId, setTopupTrxId] = useState('');
  const [topupBusy, setTopupBusy] = useState(false);
  const [topupMsg, setTopupMsg] = useState<string | null>(null);
  const [topupErr, setTopupErr] = useState<string | null>(null);

  // Server-side BD Voice & SMS gateway status
  const [gatewayHealth, setGatewayHealth] = useState<{
    bdBulkSmsConfigured: boolean;
    bdVoiceConfigured: boolean;
    smsConfigured: boolean;
    voiceCallingConfigured: boolean;
  } | null>(null);
  const [gatewayTestBusy, setGatewayTestBusy] = useState(false);
  const [gatewayTestMsg, setGatewayTestMsg] = useState<string | null>(null);

  React.useEffect(() => {
    let active = true;
    fetch('/api/health')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (active && d) {
          setGatewayHealth({
            bdBulkSmsConfigured: Boolean(d.bdBulkSmsConfigured),
            bdVoiceConfigured: Boolean(d.bdVoiceConfigured),
            smsConfigured: Boolean(d.smsConfigured),
            voiceCallingConfigured: Boolean(d.voiceCallingConfigured),
          });
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const handleTestGatewayConnection = async () => {
    if (gatewayTestBusy) return;
    setGatewayTestBusy(true);
    setGatewayTestMsg(null);
    try {
      const [healthResp, webhookResp] = await Promise.all([
        fetch('/api/health'),
        apiFetch('/api/calls/webhooks/logs'),
      ]);
      const health = healthResp.ok ? await healthResp.json() : null;
      const webhooks = webhookResp.ok ? await webhookResp.json() : null;
      if (!health) throw new Error('Server health check unreachable.');
      setGatewayHealth({
        bdBulkSmsConfigured: Boolean(health.bdBulkSmsConfigured),
        bdVoiceConfigured: Boolean(health.bdVoiceConfigured),
        smsConfigured: Boolean(health.smsConfigured),
        voiceCallingConfigured: Boolean(health.voiceCallingConfigured),
      });
      const eventCount = Array.isArray(webhooks?.logs) ? webhooks.logs.length : 0;
      const modeSummary =
        health.bdVoiceConfigured && health.bdBulkSmsConfigured
          ? t(lang, 'লাইভ গেটওয়ে সক্রিয়', 'Live gateway credentials active')
          : t(lang, 'স্যান্ডবক্স / টেস্ট মোড সক্রিয়', 'Sandbox / Test simulator active');
      setGatewayTestMsg(
        t(
          lang,
          `কানেকশন সফল (${modeSummary}) · ${eventCount}টি ওয়েবহুক লগ সিঙ্কড।`,
          `Connection verified (${modeSummary}) · ${eventCount} webhook logs synced.`
        )
      );
    } catch (err) {
      setGatewayTestMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setGatewayTestBusy(false);
    }
  };

  const paygSummary = useMemo(
    () =>
      evaluatePaygBillingSummary({
        workspace,
        billingRequests,
        platformInvoices,
        customModelAllowed,
      }),
    [workspace, billingRequests, platformInvoices, customModelAllowed]
  );

  const customDepositQuote = useMemo(
    () => evaluateCustomPaygDeposit(customDepositBdt),
    [customDepositBdt]
  );

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    await onUpdateWorkspace({
      businessName: businessName.trim() || workspace.businessName,
      businessType,
      agentTone,
      defaultLang,
      autoReplyEnabled,
      deliveryInsideDhaka: Math.max(0, Number(insideDhaka) || 0),
      deliveryOutsideDhaka: Math.max(0, Number(outsideDhaka) || 0),
      fraudThreshold: Math.min(95, Math.max(50, Number(fraudThreshold) || FRAUD_SUCCESS_THRESHOLD)),
      advanceChargeAmount: Math.max(0, Number(advanceCharge) || 100),
      soundAlertsEnabled,
      pushAlertsEnabled,
      bkashTestMode,
      nagadTestMode,
      smsTestMode,
      smsProvider,
      autoCallEnabled,
      autoCallTestMode,
      fraudNetworkOptIn,
      voiceCallProvider,
    });
    setSaved(true);
    setTimeout(() => setSaved(false), 2500);
  };

  const handleEnableBrowserPush = async () => {
    const perm = await requestBrowserNotificationPermission();
    setPushPermission(perm);
    if (perm === 'granted') {
      setPushAlertsEnabled(true);
      await onUpdateWorkspace({ pushAlertsEnabled: true });
    }
  };

  const handleTopUpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!topupTrxId.trim() || topupBusy) return;
    if (depositMode === 'custom' && !customDepositQuote.ok) {
      setTopupErr(
        t(
          lang,
          `সর্বনিম্ন ৳${PAYG_RATES.minDepositBdt} ডিপোজিট করতে হবে।`,
          customDepositQuote.error || `Minimum deposit is ৳${PAYG_RATES.minDepositBdt}.`
        )
      );
      return;
    }
    setTopupBusy(true);
    setTopupMsg(null);
    setTopupErr(null);
    try {
      const req = await onSubmitBillingTopUp({
        packageId: depositMode === 'preset' ? selectedPkgId : `custom_${customDepositQuote.amountBdt}bdt`,
        customAmountBdt: depositMode === 'custom' ? customDepositQuote.amountBdt : undefined,
        paymentProvider: topupProvider,
        trxId: topupTrxId.trim(),
      });
      setTopupTrxId('');
      setTopupMsg(
        t(
          lang,
          `৳${req.amountBdt.toLocaleString()} ডিপোজিট সফল (${req.paymentProvider.toUpperCase()} · ${req.trxId}) — +${req.credits.toLocaleString()} ক্রেডিট যোগ হয়েছে!`,
          `Deposited ৳${req.amountBdt.toLocaleString()} (${req.paymentProvider.toUpperCase()} · ${req.trxId}) — +${req.credits.toLocaleString()} PAYG credits added!`
        )
      );
    } catch (err) {
      setTopupErr(err instanceof Error ? err.message : String(err));
    } finally {
      setTopupBusy(false);
    }
  };

  const tenantInvoices = useMemo(
    () =>
      platformInvoices.filter(
        (inv) =>
          inv.adminId === workspace.ownerId ||
          inv.businessName.trim().toLowerCase() === workspace.businessName.trim().toLowerCase()
      ),
    [platformInvoices, workspace.ownerId, workspace.businessName]
  );

  return (
    <div className="max-w-4xl space-y-6">
      {/* Top Header & Sub-Page Navigation Tabs */}
      <div className="bg-white rounded-3xl border border-[#e0e3e7] p-4 lg:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-xl font-bold text-[#1f1f1f]">
              {t(lang, 'এআই সেলস এজেন্ট ও বিলিং কন্ট্রোল', 'AI Sales Agent & Billing Center')}
            </h2>
            <p className="text-xs text-[#444746] mt-0.5">
              {t(
                lang,
                'অ্যাডভান্সড PAYG ওয়ালেট, ক্লাউড খরচ ক্যালকুলেটর, ২৪/৭ এজেন্ট আচরণ ও SMS/ভয়েস গেটওয়ে কনফিগারেশন ম্যানেজ করুন।',
                'Manage PAYG wallet, cloud cost estimation, 24/7 AI sales persona, and communication gateways.'
              )}
            </p>
          </div>
          <span
            data-testid="payg-credits-badge"
            className={`px-3.5 py-1.5 rounded-full text-xs font-mono tabular-nums font-semibold ${
              paygSummary.lowCreditWarning
                ? 'bg-[#fef7e0] text-[#b06000]'
                : 'bg-[#e6f4ea] text-[#137333]'
            }`}
          >
            {paygSummary.creditsRemaining.toLocaleString()} {t(lang, 'ক্রেডিট বাকি', 'credits left')}
          </span>
        </div>

        {/* Tab Buttons */}
        <div className="flex flex-wrap gap-2 pt-2 border-t border-[#eef0f2]">
          {[
            {
              id: 'wallet',
              labelBn: '💳 পে-অ্যাজ-ইউ-গো ওয়ালেট',
              labelEn: '💳 PAYG Wallet & Billing',
            },
            {
              id: 'calculator',
              labelBn: '📊 ক্লাউড ও এপিআই খরচ',
              labelEn: '📊 Cloud Cost Calculator',
            },
            {
              id: 'settings',
              labelBn: '⚙️ এজেন্ট ও গেটওয়ে সেটিংস',
              labelEn: '⚙️ Agent & Gateways',
            },
            {
              id: 'audit',
              labelBn: '📋 অডিট ও ইনভয়েস',
              labelEn: '📋 Audit & Invoices',
            },
          ].map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id as AgentSettingsTab)}
                className={`px-4 py-2 rounded-full text-xs font-semibold transition-colors ${
                  isActive
                    ? 'bg-[#0b57d0] text-white shadow-xs'
                    : 'bg-[#f3f6fc] text-[#444746] hover:bg-[#e8f0fe] hover:text-[#0b57d0]'
                }`}
              >
                {lang === 'bn' ? tab.labelBn : tab.labelEn}
              </button>
            );
          })}
        </div>
      </div>

      {/* TAB 1: PAYG Wallet & Billing */}
      {activeTab === 'wallet' && (
        <div className="bg-white rounded-3xl border border-[#e0e3e7] p-6 lg:p-8 space-y-6">
          <div className="space-y-1 max-w-2xl">
            <h3 className="text-lg font-semibold text-[#1f1f1f] flex items-center gap-2">
              <CreditCard className="w-5 h-5 text-[#0b57d0]" />
              {t(lang, 'Pay-As-You-Go (PAYG) ক্রেডিট ওয়ালেট', 'Pay-As-You-Go (PAYG) Credit Wallet')}
            </h3>
            <p className="text-xs text-[#444746]">
              {t(
                lang,
                'কোনো মাসিক ফিক্সড প্ল্যান নেই (AWS/DigitalOcean মডেল) — শুধু ব্যবহৃত ক্রেডিট অনুযায়ী বিল। মাস-শেষে Cash / bKash / Nagad-এ পেমেন্ট করুন অথবা যেকোনো সময় অগ্রিম ক্রেডিট কিনে ডিপোজিট রাখুন।',
                'No fixed monthly plan lock-in — billed strictly by active Pay-As-You-Go usage. Deposit credits anytime or settle usage bills via Cash, bKash, or Nagad.'
              )}
            </p>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="p-3.5 rounded-2xl bg-[#f3f6fc] border border-[#d3e3fd] space-y-1">
              <p className="text-[11px] font-medium text-[#444746]">
                {t(lang, 'সক্রিয় AI মডেল ও রেট', 'Active Model & PAYG Rate')}
              </p>
              <p className="text-sm font-semibold text-[#0b57d0]">
                {paygSummary.modelSource === 'custom_byok'
                  ? t(lang, 'নিজস্ব কাস্টম মডেল (BYOK)', 'Own Custom Model (BYOK)')
                  : t(lang, 'সুপার অ্যাডমিন মডেল', 'Super Admin Platform Model')}
              </p>
              <p className="text-[11px] font-mono tabular-nums text-[#5f6368]">
                {formatTaka(paygSummary.ratePerReplyBdt)}/{t(lang, 'রিপ্লাই', 'reply')} · {paygSummary.creditsPerReply} cr
              </p>
            </div>

            <div className="p-3.5 rounded-2xl bg-[#f8f9fa] border border-[#e0e3e7] space-y-1">
              <p className="text-[11px] font-medium text-[#444746]">
                {t(lang, 'প্রিপেইড ওয়ালেট ব্যালেন্স', 'Prepaid Wallet Balance')}
              </p>
              <p className="text-lg font-bold font-mono tabular-nums text-[#137333]">
                {formatTaka(paygSummary.prepaidWalletBdt)}
              </p>
              <p className="text-[11px] font-mono tabular-nums text-[#5f6368]">
                {t(lang, 'ডিপোজিট:', 'Deposited:')} {formatTaka(paygSummary.totalDepositedBdt)}
              </p>
            </div>

            <div className="p-3.5 rounded-2xl bg-[#f8f9fa] border border-[#e0e3e7] space-y-1">
              <p className="text-[11px] font-medium text-[#444746]">
                {t(lang, 'এই মাসের মিটার্ড খরচ', 'Month-to-Date Spend')}
              </p>
              <p className="text-lg font-bold font-mono tabular-nums text-[#1f1f1f]">
                {formatTaka(paygSummary.monthToDateSpendBdt)}
              </p>
              <p className="text-[11px] font-mono tabular-nums text-[#5f6368]">
                {paygSummary.creditsUsed.toLocaleString()} {t(lang, 'রিপ্লাই/ইউজ', 'calls used')}
              </p>
            </div>

            <div className="p-3.5 rounded-2xl bg-[#f8f9fa] border border-[#e0e3e7] space-y-1">
              <p className="text-[11px] font-medium text-[#444746]">
                {t(lang, 'মাস-শেষ আনুমানিক বকেয়া', 'Est. Month-End Due')}
              </p>
              <p className="text-lg font-bold font-mono tabular-nums text-[#0b57d0]">
                {formatTaka(paygSummary.estimatedMonthEndDueBdt)}
              </p>
              <p className="text-[11px] font-mono tabular-nums text-[#5f6368]">
                {paygSummary.prepaidAppliedBdt > 0
                  ? t(lang, `প্রিপেইড কাটা: ${formatTaka(paygSummary.prepaidAppliedBdt)}`, `Prepaid covered: ${formatTaka(paygSummary.prepaidAppliedBdt)}`)
                  : t(lang, 'ক্যাশ / bKash / Nagad-এ পে', 'Pay via Cash / bKash / Nagad')}
              </p>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs text-[#444746]">
              <span>
                {t(lang, 'মোট ক্রেডিট ব্যবহার:', 'Credits consumed:')}{' '}
                <strong className="font-mono tabular-nums">{paygSummary.creditsUsed.toLocaleString()}</strong> ·{' '}
                <span className="font-mono tabular-nums">{paygSummary.creditsRemaining.toLocaleString()}</span>{' '}
                {t(lang, 'বাকি', 'remaining')}
              </span>
              <span className="font-mono tabular-nums">{paygSummary.remainingPercent}%</span>
            </div>
            <div className="w-full h-2.5 rounded-full bg-[#eef2f8] overflow-hidden">
              <div
                className={`h-full rounded-full transition-all ${
                  paygSummary.lowCreditWarning ? 'bg-[#d93025]' : 'bg-[#0b57d0]'
                }`}
                style={{ width: `${Math.min(100, Math.max(4, paygSummary.remainingPercent))}%` }}
              />
            </div>
          </div>

          <form onSubmit={(e) => void handleTopUpSubmit(e)} className="space-y-4 pt-3 border-t border-[#eef0f2]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-sm font-semibold text-[#1f1f1f]">
                  {t(lang, 'মাস শেষের আগেই ক্রেডিট কিনুন ও টাকা ডিপোজিট করুন', 'Advance Credit Deposit (Buy Before Month-End)')}
                </p>
                <p className="text-[11px] text-[#5f6368]">
                  {t(
                    lang,
                    `১ ক্রেডিট = ৳${PAYG_RATES.bdtPerCredit.toFixed(2)} (৳১ = ${PAYG_RATES.creditsPerBdt} ক্রেডিট)। Cash, bKash বা Nagad দিয়ে যেকোনো পরিমাণ ডিপোজিট করুন।`,
                    `Standard PAYG rate: ৳${PAYG_RATES.bdtPerCredit.toFixed(2)}/credit (${PAYG_RATES.creditsPerBdt} credits per ৳1). Buy via Cash, bKash, or Nagad.`
                  )}
                </p>
              </div>
              <div className="inline-flex p-1 rounded-full bg-[#f3f6fc] border border-[#e0e3e7] text-xs">
                <button
                  type="button"
                  onClick={() => setDepositMode('preset')}
                  className={`px-3 py-1 rounded-full font-medium transition-colors ${
                    depositMode === 'preset' ? 'bg-white text-[#0b57d0] shadow-xs' : 'text-[#444746]'
                  }`}
                >
                  {t(lang, 'কুইক প্যাক', 'Preset Packs')}
                </button>
                <button
                  type="button"
                  onClick={() => setDepositMode('custom')}
                  className={`px-3 py-1 rounded-full font-medium transition-colors ${
                    depositMode === 'custom' ? 'bg-white text-[#0b57d0] shadow-xs' : 'text-[#444746]'
                  }`}
                >
                  {t(lang, 'কাস্টম টাকা', 'Custom BDT')}
                </button>
              </div>
            </div>

            {depositMode === 'preset' ? (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {TOPUP_PACKAGES.map((pkg) => {
                  const selected = selectedPkgId === pkg.id;
                  return (
                    <button
                      key={pkg.id}
                      type="button"
                      onClick={() => setSelectedPkgId(pkg.id)}
                      className={`p-3.5 rounded-2xl border text-left transition-colors ${
                        selected
                          ? 'bg-[#e8f0fe] border-[#0b57d0]'
                          : 'bg-[#f8f9fa] border-[#e0e3e7] hover:bg-[#f3f6fc]'
                      }`}
                    >
                      <p className="text-sm font-semibold text-[#1f1f1f]">
                        {lang === 'bn' ? pkg.labelBn : pkg.labelEn}
                      </p>
                      <p className="text-base font-bold font-mono tabular-nums text-[#0b57d0] mt-1">
                        {formatTaka(pkg.priceBdt)}
                      </p>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="p-4 rounded-2xl bg-[#f8f9fa] border border-[#e0e3e7] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <label className="space-y-1 flex-1">
                  <span className="text-xs font-medium text-[#444746]">
                    {t(lang, 'ডিপোজিট টাকার পরিমাণ (৳)', 'Deposit Amount (BDT ৳)')}
                  </span>
                  <input
                    type="number"
                    min={PAYG_RATES.minDepositBdt}
                    max={PAYG_RATES.maxDepositBdt}
                    step={50}
                    value={customDepositBdt}
                    onChange={(e) => setCustomDepositBdt(Number(e.target.value))}
                    className="w-full px-3.5 py-2 rounded-xl border border-[#c4c7c5] bg-white text-sm font-mono tabular-nums"
                  />
                </label>
                <div className="sm:text-right space-y-0.5">
                  <p className="text-[11px] text-[#5f6368]">
                    {t(lang, 'অ্যাকাউন্টে যোগ হবে', 'Credits Added')}
                  </p>
                  <p className="text-lg font-bold font-mono tabular-nums text-[#0b57d0]">
                    +{customDepositQuote.credits.toLocaleString()} {t(lang, 'ক্রেডিট', 'credits')}
                  </p>
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-medium text-[#444746]">{t(lang, 'পেমেন্ট মাধ্যম:', 'Payment Method:')}</span>
              {([
                { id: 'cash', labelBn: 'Cash (ক্যাশ)', labelEn: 'Cash' },
                { id: 'bkash', labelBn: 'bKash', labelEn: 'bKash' },
                { id: 'nagad', labelBn: 'Nagad', labelEn: 'Nagad' },
              ] as const).map((pv) => (
                <button
                  key={pv.id}
                  type="button"
                  onClick={() => setTopupProvider(pv.id)}
                  className={`px-3.5 py-1.5 rounded-full border font-semibold transition-colors ${
                    topupProvider === pv.id
                      ? 'bg-[#d3e3fd] border-[#0b57d0] text-[#041e49]'
                      : 'bg-white border-[#c4c7c5] text-[#444746] hover:bg-[#f3f6fc]'
                  }`}
                >
                  {lang === 'bn' ? pv.labelBn : pv.labelEn}
                </button>
              ))}
              <button
                type="button"
                onClick={() =>
                  setTopupTrxId(
                    topupProvider === 'cash'
                      ? `CASH-${Date.now().toString().slice(-4)}`
                      : `TEST-${topupProvider.toUpperCase()}-${Date.now().toString().slice(-4)}`
                  )
                }
                className="ml-auto text-[#0b57d0] font-medium hover:underline"
              >
                {topupProvider === 'cash'
                  ? t(lang, 'ক্যাশ রসিদ নম্বর বসান', 'Fill Cash Receipt Ref')
                  : t(lang, 'টেস্ট TrxID বসান', 'Fill Test TrxID')}
              </button>
            </div>

            {topupErr && <p className="text-xs text-[#b3261e]">{topupErr}</p>}
            {topupMsg && (
              <div className="px-3.5 py-2.5 rounded-2xl bg-[#c4eed0] text-[#072711] text-xs font-medium flex items-center gap-2">
                <Zap className="w-4 h-4 shrink-0" />
                {topupMsg}
              </div>
            )}

            <div className="flex flex-col sm:flex-row gap-2.5">
              <input
                value={topupTrxId}
                onChange={(e) => setTopupTrxId(e.target.value)}
                placeholder={
                  topupProvider === 'cash'
                    ? t(lang, 'ক্যাশ রসিদ / ভাউচার নম্বর (যেমন CASH-1042)...', 'Enter Cash slip / receipt ref (e.g. CASH-1042)...')
                    : t(lang, 'bKash / Nagad TrxID লিখুন...', 'Enter bKash / Nagad TrxID...')
                }
                className="flex-1 px-4 py-2.5 rounded-full border border-[#c4c7c5] text-sm font-mono bg-white"
              />
              <button
                type="submit"
                disabled={topupBusy || !topupTrxId.trim()}
                className="px-6 py-2.5 rounded-full bg-[#0b57d0] text-white text-sm font-medium hover:bg-[#0842a0] disabled:opacity-50 whitespace-nowrap"
              >
                {topupBusy
                  ? t(lang, 'প্রসেস হচ্ছে...', 'Processing...')
                  : t(lang, 'ডিপোজিট ও ক্রেডিট যোগ করুন', 'Buy & Deposit Credits')}
              </button>
            </div>
          </form>

          {billingRequests.length > 0 && (
            <div className="pt-3 border-t border-[#eef0f2] space-y-2">
              <p className="text-xs font-semibold text-[#444746]">
                {t(lang, 'সাম্প্রতিক ক্রেডিট ডিপোজিট ও টপ-আপ ইতিহাস', 'Recent Prepaid Deposits & Credit History')}
              </p>
              <div className="divide-y divide-[#eef0f2] border border-[#e0e3e7] rounded-2xl overflow-hidden text-xs">
                {billingRequests.slice(0, 6).map((br) => (
                  <div key={br.id} className="px-4 py-2.5 flex items-center justify-between gap-2">
                    <div>
                      <span className="font-semibold text-[#1f1f1f]">
                        +{br.credits.toLocaleString()} {t(lang, 'ক্রেডিট', 'credits')}
                      </span>
                      <span className="text-[#5f6368] ml-2 uppercase font-mono">
                        {br.paymentProvider} · {br.trxId}
                      </span>
                    </div>
                    <span className="font-mono tabular-nums font-semibold text-[#146c2e]">
                      {formatTaka(br.amountBdt)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: Cloud Cost Calculator */}
      {activeTab === 'calculator' && (
        <CloudCostCalculator
          lang={lang}
          workspace={workspace}
          isSandbox={isSandbox}
          canPersist={canPersist}
        />
      )}

      {/* TAB 3: Agent & Gateway Settings */}
      {activeTab === 'settings' && (
        <form
          onSubmit={handleSave}
          className="bg-white rounded-3xl border border-[#e0e3e7] p-6 lg:p-8 space-y-6"
        >
          <div>
            <h3 className="text-lg font-semibold text-[#1f1f1f]">
              {t(lang, 'AI সেলস এজেন্ট, ফ্রড ও গেটওয়ে সেটিংস', 'AI Sales Agent, Fraud & Gateway Settings')}
            </h3>
            <p className="text-xs text-[#444746] mt-1">
              {t(
                lang,
                'এখানকার প্রতিটি সেটিং সরাসরি আপনার ২৪/৭ Gemini ইনবক্স এজেন্ট, ফ্রড চেকার, সাউন্ড অ্যালার্ট ও টেস্ট পেমেন্ট কনফিগারেশনে কাজ করবে।',
                'Controls Gemini auto-replies, courier fraud threshold, real-time alerts, and bKash/Nagad/SMS test modes.'
              )}
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-[#444746]">{t(lang, 'ব্যবসার নাম', 'Business Name')}</span>
              <input
                value={businessName}
                onChange={(e) => setBusinessName(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#c4c7c5] text-sm"
              />
            </label>
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-[#444746]">{t(lang, 'ব্যবসার ধরন', 'Business Type')}</span>
              <select
                value={businessType}
                onChange={(e) => setBusinessType(e.target.value as WorkspaceProfile['businessType'])}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#c4c7c5] text-sm bg-white"
              >
                <option value="ecommerce">{t(lang, 'ই-কমার্স / এফ-কমার্স', 'E-commerce / F-commerce')}</option>
                <option value="service">{t(lang, 'সার্ভিস / বুকিং', 'Service / Appointment')}</option>
                <option value="hybrid">{t(lang, 'হাইব্রিড (পণ্য ও সার্ভিস)', 'Hybrid (Products & Services)')}</option>
              </select>
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-[#444746]">{t(lang, 'কথাবার্তার ধরন (Tone)', 'Agent Tone')}</span>
              <select
                value={agentTone}
                onChange={(e) => setAgentTone(e.target.value as WorkspaceProfile['agentTone'])}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#c4c7c5] text-sm bg-white"
              >
                <option value="friendly">{t(lang, 'বন্ধুত্বপূর্ণ ও ভদ্র', 'Friendly & polite')}</option>
                <option value="professional">{t(lang, 'প্রফেশনাল ও সংক্ষিপ্ত', 'Professional & concise')}</option>
                <option value="sales">{t(lang, 'সেলস-ফোকাসড', 'Sales-focused & proactive')}</option>
              </select>
            </label>
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-[#444746]">{t(lang, 'প্রধান ভাষা', 'Default Fallback Language')}</span>
              <select
                value={defaultLang}
                onChange={(e) => setDefaultLang(e.target.value as WorkspaceProfile['defaultLang'])}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#c4c7c5] text-sm bg-white"
              >
                <option value="bn">বাংলা (Bangla)</option>
                <option value="banglish">Banglish</option>
                <option value="en">English</option>
              </select>
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-[#444746]">{t(lang, 'ঢাকার ভেতরে (৳)', 'Inside Dhaka (৳)')}</span>
              <input
                type="number"
                min={0}
                value={insideDhaka}
                onChange={(e) => setInsideDhaka(Number(e.target.value))}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#c4c7c5] text-sm font-mono tabular-nums"
              />
            </label>
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-[#444746]">{t(lang, 'ঢাকার বাইরে (৳)', 'Outside Dhaka (৳)')}</span>
              <input
                type="number"
                min={0}
                value={outsideDhaka}
                onChange={(e) => setOutsideDhaka(Number(e.target.value))}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#c4c7c5] text-sm font-mono tabular-nums"
              />
            </label>
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-[#444746] flex items-center gap-1">
                <Shield className="w-3.5 h-3.5 text-[#0b57d0]" />
                {t(lang, 'ফ্রড সীমা (%)', 'Fraud Threshold (%)')}
              </span>
              <input
                type="number"
                min={50}
                max={95}
                value={fraudThreshold}
                onChange={(e) => setFraudThreshold(Number(e.target.value))}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#c4c7c5] text-sm font-mono tabular-nums"
              />
            </label>
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-[#444746]">{t(lang, 'অগ্রিম চার্জ (৳)', 'Advance Fee (৳)')}</span>
              <input
                type="number"
                min={0}
                value={advanceCharge}
                onChange={(e) => setAdvanceCharge(Number(e.target.value))}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#c4c7c5] text-sm font-mono tabular-nums"
              />
            </label>
          </div>

          <div className="space-y-3">
            <label className="flex items-center justify-between p-4 rounded-2xl bg-[#f3f6fc] cursor-pointer">
              <div>
                <p className="text-sm font-semibold text-[#1f1f1f]">
                  {t(lang, '২৪/৭ অটো রিপ্লাই চালু রাখুন', 'Enable 24/7 AI Auto Reply')}
                </p>
                <p className="text-xs text-[#444746] mt-0.5">
                  {t(lang, 'বন্ধ রাখলে AI ড্রাফট ও হ্যান্ডঅফ শনাক্ত করবে, কিন্তু সরাসরি মেসেজ পাঠাবে না।', 'When off, messages wait for manual moderator approval.')}
                </p>
              </div>
              <input
                type="checkbox"
                checked={autoReplyEnabled}
                onChange={(e) => setAutoReplyEnabled(e.target.checked)}
                className="w-5 h-5 accent-[#0b57d0]"
              />
            </label>

            <label className="flex items-center justify-between p-4 rounded-2xl bg-[#f8f9fa] border border-[#e0e3e7] cursor-pointer">
              <div>
                <p className="text-sm font-semibold text-[#1f1f1f]">
                  {t(lang, 'ক্রস-শপ ফ্রড ব্ল্যাকলিস্ট নেটওয়ার্ক (অপ্ট-ইন)', 'Shared Cross-Shop Fraud Blacklist Network (Opt-in)')}
                </p>
                <p className="text-xs text-[#444746] mt-0.5">
                  {t(
                    lang,
                    'শুধুমাত্র SHA-256 হ্যাশ করা ঝুঁকিপূর্ণ ফোন নম্বর শেয়ার করে সিরিয়াল ভুয়া অর্ডারকারী শনাক্ত করুন।',
                    'Anonymously share SHA-256 hashed serial fake-order phone numbers across RUcommerce shops (zero raw PII).'
                  )}
                </p>
              </div>
              <input
                type="checkbox"
                checked={fraudNetworkOptIn}
                onChange={(e) => setFraudNetworkOptIn(e.target.checked)}
                className="w-5 h-5 accent-[#0b57d0]"
              />
            </label>

            {/* MuthoFun & Gateway Status */}
            <div className="p-5 rounded-3xl bg-white border border-[#d3e3fd] shadow-xs space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e0e3e7] pb-3">
                <div>
                  <h4 className="text-sm font-bold text-[#1f1f1f] flex items-center gap-2">
                    <PhoneCall className="w-4 h-4 text-[#0b57d0]" />
                    {t(lang, 'MuthoFun ও BDBulkSMS গেটওয়ে স্ট্যাটাস', 'MuthoFun & BDBulkSMS Gateway Status')}
                  </h4>
                  <p className="text-xs text-[#444746] mt-0.5">
                    {t(
                      lang,
                      'নিরাপত্তার জন্য API সিক্রেট সার্ভারে সংরক্ষিত থাকে। নিচে লাইভ ও স্যান্ডবক্স স্ট্যাটাস দেখুন।',
                      'API secrets stay securely on the server. View live gateway readiness below.'
                    )}
                  </p>
                </div>
                <span className="px-2.5 py-1 rounded-full bg-[#e8f0fe] text-[#0b57d0] font-mono text-[11px] font-semibold">
                  {BD_SMS_PROVIDERS.find((p) => p.id === smsProvider)?.labelEn || smsProvider}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="p-3.5 rounded-2xl bg-[#f8f9fa] border border-[#e0e3e7] space-y-1">
                  <p className="font-semibold text-[#1f1f1f] flex items-center justify-between">
                    <span>BDBulkSMS Gateway</span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-mono ${
                        gatewayHealth?.bdBulkSmsConfigured
                          ? 'bg-[#c4eed0] text-[#072711]'
                          : 'bg-[#fef7e0] text-[#7c4a00]'
                      }`}
                    >
                      {gatewayHealth?.bdBulkSmsConfigured ? 'LIVE SECRET SET' : 'SANDBOX MODE'}
                    </span>
                  </p>
                  <p className="text-[11px] text-[#5f6368] font-mono">Env: BDBULKSMS_TOKEN</p>
                </div>

                <div className="p-3.5 rounded-2xl bg-[#f8f9fa] border border-[#e0e3e7] space-y-1">
                  <p className="font-semibold text-[#1f1f1f] flex items-center justify-between">
                    <span>MuthoFun / BD Voice OBD</span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-mono ${
                        gatewayHealth?.bdVoiceConfigured
                          ? 'bg-[#c4eed0] text-[#072711]'
                          : 'bg-[#fef7e0] text-[#7c4a00]'
                      }`}
                    >
                      {gatewayHealth?.bdVoiceConfigured ? 'LIVE SECRET SET' : 'SANDBOX MODE'}
                    </span>
                  </p>
                  <p className="text-[11px] text-[#5f6368] font-mono">Env: BD_VOICE_API_KEY</p>
                </div>
              </div>

              {gatewayTestMsg && (
                <div className="px-3.5 py-2.5 rounded-2xl bg-[#eef2f8] text-[#041e49] text-xs font-medium flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-[#0b57d0] shrink-0" />
                  <span>{gatewayTestMsg}</span>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#eef0f2]">
                <span className="text-[11px] text-[#146c2e] font-medium inline-flex items-center gap-1">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  {t(lang, 'স্যান্ডবক্স ও টেস্ট মোড সক্রিয় আছে', 'Sandbox & Test Simulator Mode Ready')}
                </span>
                <button
                  type="button"
                  disabled={gatewayTestBusy}
                  onClick={() => void handleTestGatewayConnection()}
                  className="px-4 py-2 rounded-full bg-[#e8f0fe] text-[#0b57d0] text-xs font-medium hover:bg-[#d3e3fd] disabled:opacity-50"
                >
                  {gatewayTestBusy
                    ? t(lang, 'যাচাই হচ্ছে...', 'Checking...')
                    : t(lang, 'API কানেকশন টেস্ট করুন', 'Test API Connection')}
                </button>
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-[#f8f9fa] border border-[#e0e3e7] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-semibold text-[#1f1f1f] flex items-center gap-2">
                  <BellRing className="w-4 h-4 text-[#0b57d0]" />
                  {t(lang, 'রিয়েল-টাইম সাউন্ড ও ব্রাউজার নোটিফিকেশন', 'Real-Time Sound & Push Notifications')}
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => playAlertChime('fraud')}
                    className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-white border border-[#c4c7c5] text-xs font-medium text-[#1f1f1f] hover:bg-[#e8f0fe]"
                  >
                    <Volume2 className="w-3.5 h-3.5 text-[#0b57d0]" />
                    {t(lang, 'সাউন্ড টেস্ট', 'Test Chime')}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleEnableBrowserPush()}
                    className="px-3 py-1 rounded-full bg-[#e8f0fe] text-[#0b57d0] text-xs font-medium hover:bg-[#d3e3fd]"
                  >
                    {pushPermission === 'granted'
                      ? t(lang, 'পুশ অনুমতি চালু', 'Push Permitted')
                      : t(lang, 'ব্রাউজার পুশ চালু করুন', 'Enable Browser Push')}
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={soundAlertsEnabled}
                    onChange={(e) => setSoundAlertsEnabled(e.target.checked)}
                    className="accent-[#0b57d0]"
                  />
                  <span>{t(lang, 'নতুন ফ্রড অ্যালার্ট / হ্যান্ডঅফে সাউন্ড বাজবে', 'Play sound chime on fraud or handoff alerts')}</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={pushAlertsEnabled}
                    onChange={(e) => setPushAlertsEnabled(e.target.checked)}
                    className="accent-[#0b57d0]"
                  />
                  <span>{t(lang, 'ব্রাউজার ডেস্কটপ পুশ নোটিফিকেশন দেখাবে', 'Show desktop/mobile browser notifications')}</span>
                </label>
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-[#f8f9fa] border border-[#e0e3e7] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-semibold text-[#1f1f1f]">
                  {t(lang, 'bKash / Nagad ও লোকাল BD বাল্ক SMS গেটওয়ে', 'bKash / Nagad & BD Bulk SMS Gateway')}
                </p>
                <span className="text-[11px] font-mono text-[#0b57d0]">
                  {BD_SMS_PROVIDERS.find((p) => p.id === smsProvider)?.endpoint || 'Custom Endpoint'}
                </span>
              </div>
              <label className="block space-y-1">
                <span className="block text-xs font-medium text-[#444746]">
                  {t(lang, 'লোকাল বাংলাদেশি বাল্ক SMS প্রোভাইডার', 'Bangladesh Bulk SMS Provider')}
                </span>
                <select
                  value={smsProvider}
                  onChange={(e) => setSmsProvider(e.target.value as BdSmsProviderId)}
                  className="w-full sm:max-w-md px-3.5 py-2 rounded-xl border border-[#c4c7c5] text-xs bg-white"
                >
                  {BD_SMS_PROVIDERS.map((sp) => (
                    <option key={sp.id} value={sp.id}>
                      {lang === 'bn' ? sp.labelBn : sp.labelEn}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block space-y-1 pt-1">
                <span className="block text-xs font-medium text-[#444746]">
                  {t(
                    lang,
                    'ভয়েস কল ও অর্ডার কনফার্মেশন গেটওয়ে (লোকাল OBD বনাম WhatsApp AI Voice)',
                    'Voice Call & Order Confirmation Gateway (Local OBD vs WhatsApp AI Voice)'
                  )}
                </span>
                <select
                  value={voiceCallProvider}
                  onChange={(e) => setVoiceCallProvider(e.target.value as BdVoiceProviderId)}
                  className="w-full sm:max-w-md px-3.5 py-2 rounded-xl border border-[#c4c7c5] text-xs bg-white font-medium text-[#0b57d0]"
                >
                  {BD_VOICE_PROVIDERS.map((vp) => (
                    <option key={vp.id} value={vp.id}>
                      {lang === 'bn' ? vp.labelBn : vp.labelEn}
                    </option>
                  ))}
                </select>
              </label>
              <div className="space-y-2 text-xs text-[#444746]">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={autoCallEnabled} onChange={e => setAutoCallEnabled(e.target.checked)} className="accent-[#0b57d0]" />
                  {t(lang, 'পেন্ডিং অর্ডার যাচাই করতে অটো-কল চালু করুন', 'Enable automatic pending order calls')}
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={autoCallTestMode} onChange={e => setAutoCallTestMode(e.target.checked)} className="accent-[#0b57d0]" />
                  {t(lang, 'কল টেস্ট মোড (গ্রাহককে কল যাবে না)', 'Call test mode (no customer calls)')}
                </label>
                {autoCallEnabled && !autoCallTestMode && (
                  <p className="text-[#8f4e00]">
                    {t(lang, 'লাইভ কলের চার্জ প্রযোজ্য। মেসেঞ্জার অর্ডার সিঙ্ক ও কলের ফল পেতে অ্যাডমিন ড্যাশবোর্ড খোলা রাখুন।',
                      'Live calls may incur charges. Keep the admin dashboard open to sync Messenger orders and call results.')}
                  </p>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={bkashTestMode}
                    onChange={(e) => setBkashTestMode(e.target.checked)}
                    className="accent-[#0b57d0]"
                  />
                  <span>{t(lang, 'bKash টেস্ট কনফিগারেশন', 'bKash Test Mode')}</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={nagadTestMode}
                    onChange={(e) => setNagadTestMode(e.target.checked)}
                    className="accent-[#0b57d0]"
                  />
                  <span>{t(lang, 'Nagad টেস্ট কনফিগারেশন', 'Nagad Test Mode')}</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={smsTestMode}
                    onChange={(e) => setSmsTestMode(e.target.checked)}
                    className="accent-[#0b57d0]"
                  />
                  <span>{t(lang, 'SMS গেটওয়ে টেস্ট মোড', 'SMS Test Mode')}</span>
                </label>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between pt-2">
            {saved ? (
              <span className="text-sm text-[#146c2e] inline-flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4" />
                {t(lang, 'সেটিংস সেভ হয়েছে', 'Settings saved')}
              </span>
            ) : (
              <span />
            )}
            <button
              type="submit"
              className="px-6 py-2.5 rounded-full bg-[#0b57d0] text-white text-sm font-medium hover:bg-[#0842a0]"
            >
              {t(lang, 'পরিবর্তন সেভ করুন', 'Save Agent Settings')}
            </button>
          </div>
        </form>
      )}

      {/* TAB 4: Audit Logs & Invoices */}
      {activeTab === 'audit' && (
        <div className="space-y-6">
          {tenantInvoices.length > 0 && (
            <section className="bg-white rounded-3xl border border-[#e0e3e7] p-6 lg:p-8 space-y-4">
              <h3 className="text-base font-semibold text-[#1f1f1f] flex items-center gap-2">
                <FileText className="w-4 h-4 text-[#0b57d0]" />
                {t(
                  lang,
                  'মাস-শেষ PAYG ইউসেজ বিল ও পরিশোধ (Cash / bKash / Nagad)',
                  'Month-End PAYG Usage Bills & Settlement (Cash / bKash / Nagad)'
                )}
              </h3>
              <div className="divide-y divide-[#eef0f2] border border-[#e0e3e7] rounded-2xl overflow-hidden text-xs">
                {tenantInvoices.map((inv) => {
                  const chosenMethod = invoicePayMethodById[inv.id] || 'bkash';
                  return (
                    <div key={inv.id} className="px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                      <div className="space-y-0.5">
                        <p className="font-semibold text-[#1f1f1f]">
                          <span className="font-mono">{inv.id}</span> ·{' '}
                          {inv.billingPeriod || (inv.plan === 'payg' ? 'Pay-As-You-Go Usage' : `${inv.plan.toUpperCase()} Usage`)}
                        </p>
                        <p className="text-[11px] text-[#5f6368] font-mono tabular-nums">
                          {typeof inv.meteredSpendBdt === 'number' && typeof inv.prepaidAppliedBdt === 'number' && inv.prepaidAppliedBdt > 0
                            ? `Usage ${formatTaka(inv.meteredSpendBdt)} − Prepaid ${formatTaka(inv.prepaidAppliedBdt)} = `
                            : ''}
                          Net {formatTaka(inv.baseAmountBdt)} + VAT {formatTaka(inv.vatAmountBdt)} ={' '}
                          <strong>{formatTaka(inv.totalBdt)}</strong> · Due {inv.dueDate.slice(0, 10)}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`font-mono text-[11px] font-semibold uppercase ${
                            inv.status === 'paid'
                              ? 'text-[#146c2e]'
                              : inv.status === 'overdue'
                                ? 'text-[#b3261e]'
                                : 'text-[#8f4e00]'
                          }`}
                        >
                          {inv.status}
                        </span>
                        {inv.status !== 'paid' && onPayPlatformInvoice && (
                          <>
                            <select
                              aria-label={t(lang, 'বিল পরিশোধের মাধ্যম', 'Invoice payment method')}
                              value={chosenMethod}
                              onChange={(e) =>
                                setInvoicePayMethodById((prev) => ({
                                  ...prev,
                                  [inv.id]: e.target.value as 'cash' | 'bkash' | 'nagad',
                                }))
                              }
                              className="px-2.5 py-1 rounded-full border border-[#c4c7c5] bg-white text-[11px] font-medium"
                            >
                              <option value="cash">Cash</option>
                              <option value="bkash">bKash</option>
                              <option value="nagad">Nagad</option>
                            </select>
                            <button
                              type="button"
                              disabled={payingInvId === inv.id}
                              onClick={async () => {
                                setPayingInvId(inv.id);
                                try {
                                  await onPayPlatformInvoice(inv.id, {
                                    paymentProvider: chosenMethod,
                                    trxId: `${chosenMethod.toUpperCase()}-${Date.now().toString().slice(-6)}`,
                                  });
                                } finally {
                                  setPayingInvId(null);
                                }
                              }}
                              className="px-3 py-1 rounded-full bg-[#0b57d0] text-white text-[11px] font-medium hover:bg-[#0842a0] disabled:opacity-50"
                            >
                              {payingInvId === inv.id
                                ? t(lang, 'হচ্ছে...', 'Paying...')
                                : t(lang, 'বিল পরিশোধ করুন', `Pay (${chosenMethod.toUpperCase()})`)}
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => setReceiptInvoice(inv)}
                          className="px-3 py-1 rounded-full border border-[#c4c7c5] text-[#1f1f1f] text-[11px] font-medium hover:bg-[#f3f6fc]"
                        >
                          {t(lang, 'রসিদ / VAT', 'Receipt')}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          <section className="bg-white rounded-3xl border border-[#e0e3e7] p-6 lg:p-8 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-semibold text-[#1f1f1f] flex items-center gap-2">
                <ClipboardList className="w-4 h-4 text-[#0b57d0]" />
                {t(lang, 'অপারেশনাল অডিট লগ', 'Operational Audit Logs')}
              </h3>
              <span className="text-xs font-mono text-[#5f6368]">{auditLogs.length}</span>
            </div>

            {auditLogs.length === 0 ? (
              <p className="text-xs text-[#5f6368]">
                {t(
                  lang,
                  'অর্ডার অনুমোদন, বাতিল, প্রোডাক্ট আপডেট বা ক্রেডিট রিচার্জ করলে ইতিহাস এখানে সংরক্ষিত হবে।',
                  'Order approvals, rejections, product changes, and credit top-ups are recorded here.'
                )}
              </p>
            ) : (
              <div className="divide-y divide-[#eef0f2] border border-[#e0e3e7] rounded-2xl overflow-hidden text-xs">
                {auditLogs.map((log) => (
                  <div key={log.id} className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-medium text-[#1f1f1f]">
                        <span className="px-2 py-0.5 rounded-full bg-[#eef2f8] text-[#041e49] font-mono text-[10px] mr-2 uppercase">
                          {log.action}
                        </span>{' '}
                        {log.summary}
                      </p>
                      <p className="text-[11px] text-[#5f6368] mt-0.5 font-mono">{log.actorEmail}</p>
                    </div>
                    <span className="text-[11px] font-mono text-[#5f6368] shrink-0">
                      {new Date(log.createdAt).toLocaleString()}
                    </span>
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
                <div className="flex justify-between">
                  <span>
                    {receiptInvoice.billingPeriod ||
                      (receiptInvoice.plan === 'payg'
                        ? 'Pay-As-You-Go Usage'
                        : `${receiptInvoice.plan.toUpperCase()} Subscription`)}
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
    </div>
  );
}
