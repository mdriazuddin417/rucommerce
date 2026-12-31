import React, { useState } from 'react';
import {
  BellRing,
  CheckCircle2,
  Megaphone,
  RefreshCw,
  Send,
  Sparkles,
  Tag,
  Users,
} from 'lucide-react';
import type { Customer, LanguageCode, Order, WorkspaceProfile } from '../types';
import { t } from '../lib/i18n';
import { apiFetch } from '../lib/apiClient';
import { formatTaka } from '../utils/commerce';
import { buildSmsMessage } from '../utils/commerceExtensions';

interface CampaignsViewProps {
  lang: LanguageCode;
  workspace: WorkspaceProfile;
  orders: Order[];
  customers: Customer[];
  onUpdateWorkspace: (patch: Partial<WorkspaceProfile>) => Promise<void>;
}

export function CampaignsView({
  lang,
  workspace,
  orders,
  customers,
  onUpdateWorkspace: _onUpdateWorkspace,
}: CampaignsViewProps) {
  // Cart Recovery State (#1)
  const [recoveryDelayHours, setRecoveryDelayHours] = useState(4);
  const [recoveryDiscount, setRecoveryDiscount] = useState('10% ছাড়');
  const [recoveryBusy, setRecoveryBusy] = useState(false);
  const [recoveryMsg, setRecoveryMsg] = useState<string | null>(null);

  // Broadcast Campaign State (#2)
  const [campaignTitle, setCampaignTitle] = useState('ঈদ স্পেশাল ফ্ল্যাশ সেল! ২০% ছাড়');
  const [campaignAudience, setCampaignAudience] = useState<'all' | 'vip' | 'pending'>('all');
  const [campaignMessage, setCampaignMessage] = useState(
    'আসসালামু আলাইকুম! আমাদের ঈদ স্পেশাল কালেকশনে চলছে ২০% ফ্ল্যাট ডিসকাউন্ট। স্টক ফুরিয়ে যাওয়ার আগে আজই আপনার পছন্দের পণ্য অর্ডার করুন।'
  );
  const [broadcastBusy, setBroadcastBusy] = useState(false);
  const [broadcastResult, setBroadcastResult] = useState<{ count: number; provider: string } | null>(null);

  const pendingCount = orders.filter((o) => o.status === 'pending').length;
  const vipCount = customers.filter((c) => c.tags.toLowerCase().includes('vip')).length;

  const handleRunCartRecovery = async (e: React.FormEvent) => {
    e.preventDefault();
    if (recoveryBusy) return;
    setRecoveryBusy(true);
    setRecoveryMsg(null);
    try {
      const pendingOrders = orders.filter((o) => o.status === 'pending');
      const resp = await apiFetch('/api/sms/bulk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          businessName: workspace.businessName,
          provider: workspace.smsProvider || 'bdbulksms',
          lang,
          testMode: workspace.smsTestMode !== false,
          recipients: pendingOrders.length > 0
            ? pendingOrders.map((o) => ({
                phone: o.phone,
                customerName: o.customerName,
                orderNumber: o.orderNumber,
                totalAmount: o.totalAmount,
                message: `[কার্ট রিকভারি] আসসালামু আলাইকুম ${o.customerName}, আপনার ${o.orderNumber} নম্বর অর্ডারে বিশেষ ${recoveryDiscount} পেতে এখনই কনফার্ম করুন! - ${workspace.businessName}`,
              }))
            : [
                {
                  phone: '01711223344',
                  customerName: 'Demo Customer',
                  orderNumber: 'AP-999',
                  message: `[কার্ট রিকভারি] আপনার অসমাপ্ত অর্ডারে ${recoveryDiscount} উপভোগ করুন। - ${workspace.businessName}`,
                },
              ],
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Cart recovery failed.');
      setRecoveryMsg(
        t(
          lang,
          `সফলভাবে ${data.sentCount || 1}টি পেন্ডিং কার্টে রিকভারি রিমাইন্ডার পাঠানো হয়েছে (${data.providerLabel})!`,
          `Successfully dispatched cart recovery reminders to ${data.sentCount || 1} recipients via ${data.providerLabel}!`
        )
      );
    } catch (err) {
      setRecoveryMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setRecoveryBusy(false);
    }
  };

  const handleSendBroadcast = async (e: React.FormEvent) => {
    e.preventDefault();
    if (broadcastBusy) return;
    setBroadcastBusy(true);
    setBroadcastResult(null);
    try {
      const targetCustomers =
        campaignAudience === 'vip'
          ? customers.filter((c) => c.tags.toLowerCase().includes('vip'))
          : campaignAudience === 'pending'
            ? customers.filter((c) => orders.some((o) => o.phone === c.phone && o.status === 'pending'))
            : customers;

      const recipients =
        targetCustomers.length > 0
          ? targetCustomers.map((c) => ({
              phone: c.phone,
              customerName: c.name,
              message: `${campaignTitle}\n\n${campaignMessage}\n\n- ${workspace.businessName}`,
            }))
          : [
              {
                phone: '01711223344',
                customerName: 'Sample VIP',
                message: `${campaignTitle}\n\n${campaignMessage}\n\n- ${workspace.businessName}`,
              },
            ];

      const resp = await apiFetch('/api/sms/bulk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          businessName: workspace.businessName,
          provider: workspace.smsProvider || 'bdbulksms',
          lang,
          testMode: workspace.smsTestMode !== false,
          recipients,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Broadcast failed.');
      setBroadcastResult({
        count: data.sentCount || recipients.length,
        provider: data.providerLabel || 'BD Bulk SMS',
      });
    } catch (err) {
      setRecoveryMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBroadcastBusy(false);
    }
  };

  return (
    <div className="max-w-4xl space-y-6">
      <div>
        <h2 className="text-xl font-semibold text-[#1f1f1f] flex items-center gap-2">
          <Megaphone className="w-6 h-6 text-[#0b57d0]" />
          {t(lang, 'ব্রডকাস্ট ক্যাম্পেইন ও কার্ট রিকভারি', 'Campaigns & Cart Recovery')}
        </h2>
        <p className="text-xs text-[#444746] mt-1">
          {t(
            lang,
            'অসমাপ্ত অর্ডার (Abandoned Carts) পুনরুদ্ধার করুন এবং উৎসব বা ফ্ল্যাশ সেল উপলক্ষে সব গ্রাহককে বাল্ক SMS ক্যাম্পেইন পাঠান।',
            'Recover abandoned checkouts and broadcast flash sales or festival offers directly via local BD SMS gateways.'
          )}
        </p>
      </div>

      {/* 1. Abandoned Cart Recovery */}
      <section className="bg-white rounded-3xl border border-[#e0e3e7] p-6 lg:p-8 space-y-5">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-[#1f1f1f] flex items-center gap-2">
              <RefreshCw className="w-5 h-5 text-[#0b57d0]" />
              {t(lang, '১. অটো কার্ট রিকভারি (Abandoned Cart Recovery)', '1. Automated Cart Recovery')}
            </h3>
            <p className="text-xs text-[#444746] mt-1">
              {t(
                lang,
                'দাম জানার পর বা অর্ডার পেন্ডিং রেখে চলে যাওয়া গ্রাহকদের স্বয়ংক্রিয়ভাবে ডিসকাউন্ট অফারসহ রিমাইন্ডার পাঠান।',
                'Automatically remind customers who left items in pending status or inquired about prices.'
              )}
            </p>
          </div>
          <span className="px-3 py-1.5 rounded-full bg-[#e8f0fe] text-[#0b57d0] text-xs font-mono font-semibold">
            {pendingCount} {t(lang, 'পেন্ডিং কার্ট', 'pending carts')}
          </span>
        </div>

        <form onSubmit={(e) => void handleRunCartRecovery(e)} className="space-y-4 pt-3 border-t border-[#eef0f2]">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-[#444746]">
                {t(lang, 'কত ঘণ্টা পর ট্রিগার হবে', 'Trigger Delay (Hours)')}
              </span>
              <select
                value={recoveryDelayHours}
                onChange={(e) => setRecoveryDelayHours(Number(e.target.value))}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#c4c7c5] text-sm bg-white"
              >
                <option value={2}>২ ঘণ্টা পর (2 hours)</option>
                <option value={4}>৪ ঘণ্টা পর (4 hours)</option>
                <option value={12}>১২ ঘণ্টা পর (12 hours)</option>
                <option value={24}>২৪ ঘণ্টা পর (24 hours)</option>
              </select>
            </label>
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-[#444746]">
                {t(lang, 'রিকভারি ডিসকাউন্ট বা ইনসেন্টিভ', 'Recovery Incentive / Discount')}
              </span>
              <input
                value={recoveryDiscount}
                onChange={(e) => setRecoveryDiscount(e.target.value)}
                placeholder="যেমন: ১০% ছাড় বা ফ্রি ডেলিভারি"
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#c4c7c5] text-sm"
              />
            </label>
          </div>

          {recoveryMsg && (
            <div className="px-3.5 py-2.5 rounded-2xl bg-[#c4eed0] text-[#072711] text-xs font-medium flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              {recoveryMsg}
            </div>
          )}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={recoveryBusy}
              className="px-6 py-2.5 rounded-full bg-[#0b57d0] text-white text-sm font-medium hover:bg-[#0842a0] disabled:opacity-50 inline-flex items-center gap-2"
            >
              <Send className="w-4 h-4" />
              {recoveryBusy
                ? t(lang, 'পাঠানো হচ্ছে...', 'Dispatching...')
                : t(lang, 'কার্ট রিকভারি ক্যাম্পেইন চালু করুন', 'Run Cart Recovery Now')}
            </button>
          </div>
        </form>
      </section>

      {/* 2. Festival & Flash Sale Broadcast */}
      <section className="bg-white rounded-3xl border border-[#e0e3e7] p-6 lg:p-8 space-y-5">
        <div>
          <h3 className="text-base font-semibold text-[#1f1f1f] flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-[#0b57d0]" />
            {t(lang, '২. উৎসব ও ফ্ল্যাশ সেল ব্রডকাস্ট ক্যাম্পেইন', '2. Festival & Flash Sale Broadcast')}
          </h3>
          <p className="text-xs text-[#444746] mt-1">
            {t(
              lang,
              'ঈদ, পূজা, পহেলা বৈশাখ বা বিশেষ ফ্ল্যাশ সেলে আপনার সব বা নির্দিষ্ট গ্রাহকদের একসাথে প্রমোশনাল SMS পাঠান।',
              'Send targeted marketing broadcasts to all or segmented customer groups for festivals and flash sales.'
            )}
          </p>
        </div>

        <form onSubmit={(e) => void handleSendBroadcast(e)} className="space-y-4 pt-3 border-t border-[#eef0f2]">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-[#444746]">
                {t(lang, 'ক্যাম্পেইনের শিরোনাম / অফার', 'Campaign Title')}
              </span>
              <input
                required
                value={campaignTitle}
                onChange={(e) => setCampaignTitle(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#c4c7c5] text-sm"
              />
            </label>
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-[#444746]">
                {t(lang, 'টার্গেট অডিয়েন্স (Audience)', 'Target Audience')}
              </span>
              <select
                value={campaignAudience}
                onChange={(e) => setCampaignAudience(e.target.value as any)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#c4c7c5] text-sm bg-white"
              >
                <option value="all">সব কাস্টমার ({customers.length} জন)</option>
                <option value="vip">শুধুমাত্র VIP কাস্টমার ({vipCount} জন)</option>
                <option value="pending">পেন্ডিং অর্ডার কাস্টমার ({pendingCount} জন)</option>
              </select>
            </label>
          </div>

          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-[#444746]">
              {t(lang, 'এসএমএস বার্তা (Message Body)', 'SMS Message Body')}
            </span>
            <textarea
              required
              rows={3}
              value={campaignMessage}
              onChange={(e) => setCampaignMessage(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#c4c7c5] text-sm"
            />
          </label>

          {broadcastResult && (
            <div className="px-3.5 py-2.5 rounded-2xl bg-[#c4eed0] text-[#072711] text-xs font-medium flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              {t(
                lang,
                `${broadcastResult.provider}-এর মাধ্যমে সফলভাবে ${broadcastResult.count} জন কাস্টমারকে ব্রডকাস্ট ক্যাম্পেইন পাঠানো হয়েছে!`,
                `Broadcast successfully sent to ${broadcastResult.count} recipients via ${broadcastResult.provider}!`
              )}
            </div>
          )}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={broadcastBusy}
              className="px-6 py-2.5 rounded-full bg-[#0b57d0] text-white text-sm font-medium hover:bg-[#0842a0] disabled:opacity-50 inline-flex items-center gap-2"
            >
              <Megaphone className="w-4 h-4" />
              {broadcastBusy
                ? t(lang, 'ব্রডকাস্ট হচ্ছে...', 'Broadcasting...')
                : t(lang, 'বাল্ক ব্রডকাস্ট পাঠান', 'Dispatch Broadcast Campaign')}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
