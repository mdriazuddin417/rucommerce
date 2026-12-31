import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  Check,
  CheckCheck,
  CheckCircle2,
  Phone,
  Search,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  Trash2,
  Wallet,
  XCircle,
} from 'lucide-react';
import type { AdminNotification, LanguageCode, WorkspaceProfile } from '../types';
import { t } from '../lib/i18n';
import { apiFetch } from '../lib/apiClient';
import { buildSmsMessage } from '../utils/commerceExtensions';
import { FRAUD_SUCCESS_THRESHOLD, type FraudCheckResult } from '../utils/fraudCheck';

interface NotificationsViewProps {
  lang: LanguageCode;
  workspace: WorkspaceProfile;
  notifications: AdminNotification[];
  onApproveOrder: (
    notification: AdminNotification,
    advanceProof?: { provider: 'bkash' | 'nagad'; trxId: string }
  ) => Promise<void>;
  onReject: (notificationId: string) => Promise<void>;
  onMarkRead: (notificationId: string) => Promise<void>;
  onMarkAllRead: () => Promise<void>;
  onDelete: (notificationId: string) => Promise<void>;
}

type FilterMode = 'all' | 'unread' | 'fraud_alert' | 'approved' | 'rejected';

export function NotificationsView({
  lang,
  workspace,
  notifications,
  onApproveOrder,
  onReject,
  onMarkRead,
  onMarkAllRead,
  onDelete,
}: NotificationsViewProps) {
  const [filter, setFilter] = useState<FilterMode>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // bKash/Nagad advance fee verification state
  const [verifyingId, setVerifyingId] = useState<string | null>(null);
  const [advProvider, setAdvProvider] = useState<'bkash' | 'nagad'>('bkash');
  const [advTrxId, setAdvTrxId] = useState('');
  const [advError, setAdvError] = useState<string | null>(null);

  // Live Phone Fraud Checker state
  const [checkPhone, setCheckPhone] = useState('');
  const [checking, setChecking] = useState(false);
  const [checkError, setCheckError] = useState<string | null>(null);
  const [checkResult, setCheckResult] = useState<FraudCheckResult | null>(null);

  const fraudThreshold = workspace.fraudThreshold || FRAUD_SUCCESS_THRESHOLD;
  const advanceCharge = workspace.advanceChargeAmount || 100;

  const unreadCount = useMemo(
    () => notifications.filter((n) => n.status === 'unread').length,
    [notifications]
  );

  const filtered = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return notifications.filter((n) => {
      if (filter === 'unread' && n.status !== 'unread') return false;
      if (filter === 'fraud_alert' && n.type !== 'fraud_alert' && n.type !== 'order_hold') return false;
      if (filter === 'approved' && n.status !== 'approved') return false;
      if (filter === 'rejected' && n.status !== 'rejected') return false;
      if (q) {
        const hay = `${n.title} ${n.customerName} ${n.phone} ${n.itemsSummary} ${n.address}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [notifications, filter, searchTerm]);

  const handleCheckPhone = async (e: React.FormEvent) => {
    e.preventDefault();
    setCheckError(null);
    setCheckResult(null);
    if (!checkPhone.trim()) return;
    setChecking(true);
    try {
      const resp = await apiFetch('/api/orders/fraud-check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: checkPhone.trim(), threshold: fraudThreshold }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        throw new Error(data.error || 'Could not verify phone number.');
      }
      setCheckResult(data as FraudCheckResult);
    } catch (err) {
      setCheckError(err instanceof Error ? err.message : String(err));
    } finally {
      setChecking(false);
    }
  };

  const handleApprove = async (n: AdminNotification) => {
    setBusyId(n.id);
    setToast(null);
    try {
      await onApproveOrder(n);
      setToast(
        t(
          lang,
          `${n.customerName}-এর অর্ডার অনুমোদন করে তৈরি করা হয়েছে।`,
          `Approved and created order for ${n.customerName}.`
        )
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleVerifyAdvanceAndUnlock = async (n: AdminNotification) => {
    if (!advTrxId.trim()) return;
    setBusyId(n.id);
    setAdvError(null);
    setToast(null);
    try {
      const resp = await apiFetch('/api/payments/verify-advance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider: advProvider,
          trxId: advTrxId.trim(),
          amount: advanceCharge,
          testMode:
            advProvider === 'bkash' ? workspace.bkashTestMode !== false : workspace.nagadTestMode !== false,
        }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.verified) {
        throw new Error(lang === 'bn' ? data.messageBn || data.error : data.messageEn || data.error);
      }
      await onApproveOrder(n, { provider: advProvider, trxId: data.trxId });
      setVerifyingId(null);
      setAdvTrxId('');
      setToast(
        t(
          lang,
          `${advProvider.toUpperCase()} অগ্রিম (${data.trxId}) যাচাই করে ${n.customerName}-এর অর্ডার কনফার্ম হয়েছে।`,
          `Verified ${advProvider.toUpperCase()} advance (${data.trxId}) and unlocked order for ${n.customerName}.`
        )
      );
    } catch (err) {
      setAdvError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyId(null);
    }
  };

  const handleSendAdvanceSms = async (n: AdminNotification) => {
    setBusyId(n.id);
    setToast(null);
    try {
      const message = buildSmsMessage({
        businessName: workspace.businessName,
        customerName: n.customerName,
        orderNumber: n.id.slice(-6).toUpperCase(),
        template: 'advance_request',
        lang,
      });
      const resp = await apiFetch('/api/sms/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phone: n.phone,
          message,
          provider: workspace.smsProvider || 'bdbulksms',
          testMode: workspace.smsTestMode !== false,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'SMS send failed.');
      setToast(lang === 'bn' ? data.messageBn : data.messageEn);
    } catch (err) {
      setToast(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyId(null);
    }
  };

  const handleReject = async (id: string) => {
    setBusyId(id);
    try {
      await onReject(id);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Live Courier Fraud Check Card */}
      <section className="bg-white rounded-3xl border border-[#e0e3e7] p-5 lg:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-[17px] font-semibold text-[#1f1f1f] flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-[#0b57d0]" />
              {t(lang, 'কুরিয়ার ফ্রড ও ফেক অর্ডার চেকার', 'Courier Fraud & Delivery Ratio Check')}
            </h2>
            <p className="text-xs text-[#444746] mt-1">
              {t(
                lang,
                `অর্ডার তৈরির আগে Pathao, Steadfast ও RedX ইতিহাস যাচাই হয়। ডেলিভারি সাকসেস রেট ${FRAUD_SUCCESS_THRESHOLD}% বা বেশি হলে AI অটো অর্ডার করবে, নাহলে এখানে অ্যাডমিন নোটিফিকেশন আসবে।`,
                `Checks Pathao, Steadfast & RedX history before order creation. Success rate >= ${FRAUD_SUCCESS_THRESHOLD}% auto-creates the order; below ${FRAUD_SUCCESS_THRESHOLD}% triggers an admin alert here.`
              )}
            </p>
          </div>
          <span className="text-xs font-mono tabular-nums font-semibold text-[#0b57d0] bg-[#e8f0fe] px-3 py-1.5 rounded-full self-start shrink-0">
            {t(lang, `থ্রেশহোল্ড ≥ ${FRAUD_SUCCESS_THRESHOLD}%`, `Auto-Order ≥ ${FRAUD_SUCCESS_THRESHOLD}%`)}
          </span>
        </div>

        <form onSubmit={handleCheckPhone} className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Phone className="w-4 h-4 text-[#5f6368] absolute left-4 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={checkPhone}
              onChange={(e) => setCheckPhone(e.target.value)}
              placeholder={t(
                lang,
                'মোবাইল নম্বর লিখুন (যেমন: 01712345678 বা 01711000000)',
                'Enter customer phone (e.g. 01712345678 or 01711000000)'
              )}
              className="w-full pl-11 pr-4 py-2.5 rounded-full bg-[#f3f6fc] border border-[#e0e3e7] text-sm font-mono focus:outline-none focus:border-[#0b57d0] focus:bg-white"
            />
          </div>
          <button
            type="submit"
            disabled={checking || !checkPhone.trim()}
            className="px-6 py-2.5 rounded-full bg-[#0b57d0] text-white text-sm font-medium hover:bg-[#0842a0] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
          >
            {checking
              ? t(lang, 'যাচাই চলছে...', 'Checking...')
              : t(lang, 'ফ্রড চেক করুন', 'Check Number')}
          </button>
        </form>

        <div className="flex flex-wrap items-center gap-2 text-xs text-[#5f6368]">
          <span>{t(lang, 'দ্রুত টেস্ট নম্বর:', 'Quick test:')}</span>
          <button
            type="button"
            onClick={() => setCheckPhone('01712345678')}
            className="px-2.5 py-1 rounded-full bg-[#e6f4ea] text-[#137333] font-mono hover:opacity-80"
          >
            01712345678 (Trusted)
          </button>
          <button
            type="button"
            onClick={() => setCheckPhone('01711000000')}
            className="px-2.5 py-1 rounded-full bg-[#fce8e6] text-[#c5221f] font-mono hover:opacity-80"
          >
            01711000000 (Fraud Risk)
          </button>
        </div>

        {checkError && (
          <div className="px-4 py-2.5 rounded-2xl bg-[#f9dedc] text-[#b3261e] text-xs">{checkError}</div>
        )}

        {checkResult && (
          <div
            className={`p-4 rounded-2xl border space-y-3 ${
              checkResult.passesThreshold
                ? 'bg-[#f1f8f3] border-[#a8dab5]'
                : 'bg-[#fef7e0] border-[#f6c85f]'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {checkResult.passesThreshold ? (
                  <ShieldCheck className="w-5 h-5 text-[#146c2e]" />
                ) : (
                  <ShieldAlert className="w-5 h-5 text-[#b06000]" />
                )}
                <span className="text-sm font-semibold text-[#1f1f1f]">
                  {checkResult.phone} — {checkResult.overallSuccessRate}%{' '}
                  {t(lang, 'ডেলিভারি সাকসেস রেট', 'Delivery Success Rate')}
                </span>
              </div>
              <span
                className={`text-xs font-medium px-3 py-1 rounded-full ${
                  checkResult.passesThreshold
                    ? 'bg-[#c4eed0] text-[#072711]'
                    : 'bg-[#ffdfba] text-[#693a00]'
                }`}
              >
                {checkResult.passesThreshold
                  ? t(lang, 'অটো অর্ডার অনুমোদিত (≥75%)', 'Auto-Order Allowed (≥75%)')
                  : t(lang, 'অ্যাডমিন রিভিউ প্রয়োজন (<75%)', 'Admin Review Required (<75%)')}
              </span>
            </div>

            <div className="w-full h-2.5 rounded-full bg-black/10 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all ${
                  checkResult.passesThreshold ? 'bg-[#146c2e]' : 'bg-[#d93025]'
                }`}
                style={{ width: `${Math.min(100, Math.max(0, checkResult.overallSuccessRate))}%` }}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {checkResult.couriers.map((c) => (
                <div key={c.provider} className="bg-white rounded-xl p-3 border border-[#e0e3e7]">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-[#1f1f1f]">{c.label}</span>
                    <span className="font-mono font-semibold text-[#0b57d0]">{c.successRate}%</span>
                  </div>
                  <p className="text-[11px] text-[#5f6368] mt-1 font-mono tabular-nums">
                    {t(lang, 'সফল', 'Delivered')}: {c.delivered}/{c.total} ·{' '}
                    {t(lang, 'বাতিল', 'Cancel')}: {c.cancelled}
                  </p>
                </div>
              ))}
            </div>

            <p className="text-[11px] text-[#444746]">
              {checkResult.source === 'live_api'
                ? t(lang, 'লাইভ কুরিয়ার API রেজাল্ট', 'Live Courier API')
                : t(lang, 'সিমুলেটেড কুরিয়ার রেশিও চেক', 'Simulated Risk Check')}
              {' · '}
              {checkResult.providerNote}
            </p>
          </div>
        )}
      </section>

      {toast && (
        <div className="px-4 py-3 rounded-2xl bg-[#c4eed0] text-[#072711] text-xs font-medium flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          {toast}
        </div>
      )}

      {/* Filter Toolbar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5 p-1 rounded-full bg-[#eef2f8] border border-[#e0e3e7]">
          {(
            [
              { id: 'all', bn: 'সবগুলো', en: 'All' },
              { id: 'unread', bn: `অপঠিত (${unreadCount})`, en: `Unread (${unreadCount})` },
              { id: 'fraud_alert', bn: 'ফ্রড অ্যালার্ট', en: 'Fraud Alerts' },
              { id: 'approved', bn: 'অনুমোদিত', en: 'Approved' },
              { id: 'rejected', bn: 'বাতিল', en: 'Rejected' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setFilter(item.id)}
              className={`px-3.5 py-1.5 rounded-full text-xs font-medium transition-colors whitespace-nowrap ${
                filter === item.id
                  ? 'bg-white text-[#0b57d0] shadow-xs'
                  : 'text-[#444746] hover:text-[#1f1f1f]'
              }`}
            >
              {t(lang, item.bn, item.en)}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <div className="relative flex-1 sm:w-60">
            <Search className="w-4 h-4 text-[#5f6368] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder={t(lang, 'নাম বা ফোন খুঁজুন...', 'Search name or phone...')}
              className="w-full pl-9 pr-3 py-2 rounded-full bg-white border border-[#c4c7c5] text-xs focus:outline-none focus:border-[#0b57d0]"
            />
          </div>
          {unreadCount > 0 && (
            <button
              type="button"
              onClick={() => void onMarkAllRead()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white border border-[#c4c7c5] text-xs font-medium text-[#1f1f1f] hover:bg-[#f3f6fc] whitespace-nowrap"
            >
              <CheckCheck className="w-3.5 h-3.5" />
              {t(lang, 'সব পঠিত করুন', 'Mark All Read')}
            </button>
          )}
        </div>
      </div>

      {/* Notifications List */}
      <div className="space-y-3">
        {filtered.length === 0 ? (
          <div className="bg-white rounded-3xl border border-[#e0e3e7] p-12 text-center space-y-2">
            <Bell className="w-8 h-8 text-[#9aa0a6] mx-auto" />
            <p className="text-sm font-medium text-[#1f1f1f]">
              {t(lang, 'কোনো নোটিফিকেশন পাওয়া যায়নি।', 'No notifications found.')}
            </p>
            <p className="text-xs text-[#5f6368]">
              {t(
                lang,
                '৭৫%-এর কম ডেলিভারি রেটযুক্ত অর্ডার হলে স্বয়ংক্রিয়ভাবে এখানে অ্যালার্ট জমা হবে।',
                'Orders held below the 75% delivery success rate will appear here automatically.'
              )}
            </p>
          </div>
        ) : (
          filtered.map((n) => {
            const isActionable =
              (n.type === 'fraud_alert' || n.type === 'order_hold') &&
              n.status !== 'approved' &&
              n.status !== 'rejected';
            const isBusy = busyId === n.id;

            return (
              <div
                key={n.id}
                className={`bg-white rounded-3xl border p-5 transition-colors ${
                  n.status === 'unread' ? 'border-[#f6c85f] bg-[#fffdf5]' : 'border-[#e0e3e7]'
                }`}
              >
                <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                  <div className="space-y-2.5 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <AlertTriangle
                        className={`w-4 h-4 shrink-0 ${
                          n.status === 'approved'
                            ? 'text-[#146c2e]'
                            : n.status === 'rejected'
                              ? 'text-[#5f6368]'
                              : 'text-[#b06000]'
                        }`}
                      />
                      <h3 className="text-[15px] font-semibold text-[#1f1f1f]">{n.title}</h3>
                      <span
                        className={`text-[11px] font-medium px-2.5 py-0.5 rounded-full ${
                          n.status === 'unread'
                            ? 'bg-[#ffdfba] text-[#693a00]'
                            : n.status === 'approved'
                              ? 'bg-[#c4eed0] text-[#072711]'
                              : n.status === 'rejected'
                                ? 'bg-[#f1f3f4] text-[#5f6368]'
                                : 'bg-[#e8f0fe] text-[#0b57d0]'
                        }`}
                      >
                        {n.status === 'unread'
                          ? t(lang, 'অপঠিত', 'Unread')
                          : n.status === 'approved'
                            ? t(lang, 'অর্ডার তৈরি হয়েছে', 'Order Created')
                            : n.status === 'rejected'
                              ? t(lang, 'বাতিল', 'Rejected')
                              : t(lang, 'পঠিত', 'Read')}
                      </span>
                    </div>

                    <p className="text-xs text-[#444746] leading-relaxed">{n.message}</p>

                    {(n.customerName || n.phone || n.itemsSummary) && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 text-xs bg-[#f8f9fa] rounded-2xl p-3 border border-[#eef0f2]">
                        <div>
                          <span className="text-[#5f6368] block text-[11px]">
                            {t(lang, 'কাস্টমার', 'Customer')}
                          </span>
                          <span className="font-medium text-[#1f1f1f]">{n.customerName || '—'}</span>
                        </div>
                        <div>
                          <span className="text-[#5f6368] block text-[11px]">
                            {t(lang, 'ফোন', 'Phone')}
                          </span>
                          <span className="font-mono font-medium text-[#1f1f1f]">{n.phone || '—'}</span>
                        </div>
                        <div>
                          <span className="text-[#5f6368] block text-[11px]">
                            {t(lang, 'প্রোডাক্ট', 'Order Items')}
                          </span>
                          <span className="font-medium text-[#1f1f1f]">{n.itemsSummary || n.productName || '—'}</span>
                        </div>
                        <div>
                          <span className="text-[#5f6368] block text-[11px]">
                            {t(lang, 'ঠিকানা', 'Address')}
                          </span>
                          <span className="font-medium text-[#1f1f1f] truncate block">{n.address || '—'}</span>
                        </div>
                      </div>
                    )}

                    {/* Success rate meter */}
                    <div className="space-y-1 max-w-md">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-[#5f6368]">
                          {n.courierSummary || t(lang, 'কুরিয়ার ডেলিভারি রেট', 'Courier delivery rate')}
                        </span>
                        <span
                          className={`font-mono font-semibold ml-2 shrink-0 ${
                            n.successRate >= FRAUD_SUCCESS_THRESHOLD ? 'text-[#146c2e]' : 'text-[#c5221f]'
                          }`}
                        >
                          {n.successRate}%
                        </span>
                      </div>
                      <div className="w-full h-2 rounded-full bg-[#e0e3e7] overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            n.successRate >= FRAUD_SUCCESS_THRESHOLD ? 'bg-[#146c2e]' : 'bg-[#d93025]'
                          }`}
                          style={{ width: `${Math.min(100, Math.max(0, n.successRate))}%` }}
                        />
                      </div>
                    </div>
                  </div>

                  {/* Action Buttons */}
                  <div className="flex flex-wrap lg:flex-col items-stretch gap-2 shrink-0">
                    {isActionable && (
                      <>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleApprove(n)}
                          className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-full bg-[#0b57d0] text-white text-xs font-medium hover:bg-[#0842a0] disabled:opacity-50 whitespace-nowrap"
                        >
                          <ShoppingBag className="w-3.5 h-3.5" />
                          {t(lang, 'অনুমোদন ও অর্ডার তৈরি', 'Approve & Create Order')}
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => {
                            setVerifyingId(verifyingId === n.id ? null : n.id);
                            setAdvError(null);
                          }}
                          className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-full bg-[#e8f0fe] text-[#041e49] text-xs font-medium hover:bg-[#d3e3fd] whitespace-nowrap"
                        >
                          <Wallet className="w-3.5 h-3.5 text-[#0b57d0]" />
                          {t(lang, 'bKash / Nagad অগ্রিম যাচাই', 'Verify bKash / Nagad')}
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleReject(n.id)}
                          className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-full border border-[#c4c7c5] text-[#b3261e] text-xs font-medium hover:bg-[#f9dedc]/60 disabled:opacity-50 whitespace-nowrap"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          {t(lang, 'বাতিল করুন', 'Reject')}
                        </button>
                      </>
                    )}
                    <div className="flex items-center gap-2 justify-end">
                      {n.status === 'unread' && (
                        <button
                          type="button"
                          onClick={() => void onMarkRead(n.id)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#f3f6fc] text-[#444746] text-xs hover:bg-[#e8f0fe] hover:text-[#0b57d0]"
                        >
                          <Check className="w-3.5 h-3.5" />
                          {t(lang, 'পঠিত', 'Mark Read')}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void onDelete(n.id)}
                        aria-label="Delete notification"
                        className="p-2 rounded-full text-[#5f6368] hover:bg-[#f9dedc]/60 hover:text-[#b3261e]"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>

                {/* Inline bKash / Nagad Advance Payment + SMS Drawer */}
                {isActionable && verifyingId === n.id && (
                  <div className="mt-4 pt-4 border-t border-[#eef0f2] space-y-3 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-[#041e49]">
                        {t(
                          lang,
                          `অগ্রিম ডেলিভারি চার্জ (৳${advanceCharge}) যাচাই করে অর্ডার আনলক করুন`,
                          `Verify Advance Delivery Charge (৳${advanceCharge}) to Unlock Order`
                        )}
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleSendAdvanceSms(n)}
                        disabled={isBusy}
                        className="text-[#0b57d0] font-medium hover:underline"
                      >
                        {t(lang, 'অগ্রিম চেয়ে SMS পাঠান', 'Send Advance Request SMS')}
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {(['bkash', 'nagad'] as const).map((pv) => (
                        <button
                          key={pv}
                          type="button"
                          onClick={() => setAdvProvider(pv)}
                          className={`px-3 py-1 rounded-full border font-semibold uppercase ${
                            advProvider === pv
                              ? 'bg-[#d3e3fd] border-[#0b57d0] text-[#041e49]'
                              : 'bg-white border-[#c4c7c5] text-[#444746]'
                          }`}
                        >
                          {pv}
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() => setAdvTrxId(`TEST-${advProvider.toUpperCase()}-100`)}
                        className="px-2.5 py-1 rounded-full bg-[#eef2f8] text-[#0b57d0] font-medium"
                      >
                        {t(lang, 'টেস্ট TrxID বসান', 'Fill Test TrxID')}
                      </button>
                    </div>

                    {advError && <p className="text-[#b3261e]">{advError}</p>}

                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        value={advTrxId}
                        onChange={(e) => setAdvTrxId(e.target.value)}
                        placeholder={t(lang, 'bKash / Nagad TrxID লিখুন...', 'Enter bKash / Nagad TrxID...')}
                        className="flex-1 px-3.5 py-2 rounded-xl border border-[#c4c7c5] font-mono bg-white"
                      />
                      <button
                        type="button"
                        disabled={isBusy || !advTrxId.trim()}
                        onClick={() => void handleVerifyAdvanceAndUnlock(n)}
                        className="px-5 py-2 rounded-full bg-[#146c2e] text-white font-medium disabled:opacity-50 whitespace-nowrap"
                      >
                        {t(lang, 'অগ্রিম যাচাই ও অর্ডার কনফার্ম', 'Verify & Create Order')}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
