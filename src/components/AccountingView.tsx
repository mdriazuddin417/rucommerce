import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Download,
  RefreshCw,
  TrendingUp,
  Wallet,
  XCircle,
} from 'lucide-react';
import type { LanguageCode, Order, Product } from '../types';
import { t } from '../lib/i18n';
import { formatTaka } from '../utils/commerce';
import { triggerCsvDownload } from '../utils/commerceExtensions';
import {
  buildAccountingCsv,
  summarizeAccountingDashboard,
} from '../utils/adminServices';

interface AccountingViewProps {
  lang: LanguageCode;
  orders: Order[];
  products: Product[];
  onUpdateOrder: (orderId: string, patch: Partial<Order>) => Promise<void>;
}

export function AccountingView({
  lang,
  orders,
  products,
  onUpdateOrder,
}: AccountingViewProps) {
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'settled' | 'rto_deducted'>('all');
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);

  const summary = useMemo(
    () => summarizeAccountingDashboard(orders, products),
    [orders, products]
  );

  const filteredRows = useMemo(
    () =>
      summary.rows.filter((r) =>
        statusFilter === 'all' ? true : r.codSettlementStatus === statusFilter
      ),
    [statusFilter, summary.rows]
  );

  const handleSettlementChange = async (
    orderId: string,
    nextSettlement: 'settled' | 'rto_deducted' | 'pending'
  ) => {
    setBusyOrderId(orderId);
    try {
      const now = new Date().toISOString();
      await onUpdateOrder(orderId, {
        codSettlementStatus: nextSettlement,
        settledAt: nextSettlement === 'settled' ? now : '',
        ...(nextSettlement === 'settled' ? { status: 'delivered' as const } : {}),
      });
    } finally {
      setBusyOrderId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-[20px] font-semibold text-[#1f1f1f] flex items-center gap-2">
            <Wallet className="w-5 h-5 text-[#0b57d0]" />
            {t(lang, 'একাউন্টিং, COD সেটেলমেন্ট ও লাভ ড্যাশবোর্ড', 'Accounting, COD Reconciliation & Profit Dashboard')}
          </h2>
          <p className="text-xs text-[#5f6368] mt-0.5">
            {t(
              lang,
              'প্রতিটি অর্ডারের ক্রয়মূল্য (COGS), কুরিয়ার ও গেটওয়ে ফি বাদ দিয়ে প্রকৃত নিট লাভ এবং বকেয়া COD হিসাব দেখুন।',
              'Track unit COGS, courier & bKash/Nagad fees, pending vs. settled COD payouts, RTO losses, and net profit per order.'
            )}
          </p>
        </div>

        <button
          type="button"
          onClick={() => triggerCsvDownload('aipraktor-accounting-pnl.csv', buildAccountingCsv(filteredRows))}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-white border border-[#c4c7c5] text-sm font-medium text-[#1f1f1f] hover:bg-[#f3f6fc]"
        >
          <Download className="w-4 h-4 text-[#0b57d0]" />
          {t(lang, 'P&L CSV এক্সপোর্ট', 'Export Accounting CSV')}
        </button>
      </div>

      {/* Financial KPI Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
        <div className="bg-white border border-[#e0e3e7] rounded-2xl p-4">
          <p className="text-xs text-[#5f6368]">{t(lang, 'স্বীকৃত বিক্রি', 'Recognized Revenue')}</p>
          <p className="mt-1 text-xl font-bold font-mono tabular-nums text-[#1f1f1f]">
            {formatTaka(summary.recognizedRevenueBdt)}
          </p>
        </div>
        <div className="bg-white border border-[#e0e3e7] rounded-2xl p-4">
          <p className="text-xs text-[#5f6368]">{t(lang, 'পণ্যের ক্রয়মূল্য (COGS)', 'Total COGS')}</p>
          <p className="mt-1 text-xl font-bold font-mono tabular-nums text-[#444746]">
            {formatTaka(summary.totalCogsBdt)}
          </p>
        </div>
        <div className="bg-white border border-[#e0e3e7] rounded-2xl p-4">
          <p className="text-xs text-[#5f6368]">{t(lang, 'নিট লাভ', 'Net Profit')}</p>
          <p
            className={`mt-1 text-xl font-bold font-mono tabular-nums ${
              summary.netProfitBdt >= 0 ? 'text-[#146c2e]' : 'text-[#b3261e]'
            }`}
          >
            {formatTaka(summary.netProfitBdt)}
          </p>
          <p className="text-[11px] font-mono tabular-nums text-[#5f6368] mt-0.5 flex items-center gap-1">
            <TrendingUp className="w-3 h-3 text-[#146c2e]" />
            {summary.profitMarginPct}% {t(lang, 'মার্জিন', 'margin')}
          </p>
        </div>
        <div className="bg-white border border-[#e0e3e7] rounded-2xl p-4">
          <p className="text-xs text-[#5f6368]">{t(lang, 'বকেয়া COD পেআউট', 'Pending COD Payout')}</p>
          <p className="mt-1 text-xl font-bold font-mono tabular-nums text-[#8f4e00]">
            {formatTaka(summary.codPendingBdt)}
          </p>
          <p className="text-[11px] font-mono tabular-nums text-[#5f6368] mt-0.5">
            {summary.pendingCodCount} {t(lang, 'টি অর্ডার', 'orders')}
          </p>
        </div>
        <div className="bg-white border border-[#e0e3e7] rounded-2xl p-4">
          <p className="text-xs text-[#5f6368]">{t(lang, 'সেটেল্ড COD', 'Settled Payouts')}</p>
          <p className="mt-1 text-xl font-bold font-mono tabular-nums text-[#0b57d0]">
            {formatTaka(summary.codSettledBdt)}
          </p>
          <p className="text-[11px] font-mono tabular-nums text-[#5f6368] mt-0.5">
            {summary.settledCount} {t(lang, 'টি অর্ডার', 'settled')}
          </p>
        </div>
        <div className="bg-white border border-[#e0e3e7] rounded-2xl p-4">
          <p className="text-xs text-[#5f6368]">{t(lang, 'RTO / রিটার্ন ক্ষতি', 'RTO & Fee Loss')}</p>
          <p className="mt-1 text-xl font-bold font-mono tabular-nums text-[#b3261e]">
            {formatTaka(summary.rtoLossBdt)}
          </p>
          <p className="text-[11px] font-mono tabular-nums text-[#5f6368] mt-0.5">
            {t(lang, 'গেটওয়ে ফি:', 'Gateway:')} {formatTaka(summary.totalGatewayFeesBdt)}
          </p>
        </div>
      </div>

      {/* Filter Tabs */}
      <div className="inline-flex items-center p-1 rounded-full bg-[#eef2f8] border border-[#e0e3e7]">
        {(
          [
            { id: 'all', bn: 'সব অর্ডার', en: 'All Orders' },
            { id: 'pending', bn: 'COD বকেয়া', en: 'Pending COD' },
            { id: 'settled', bn: 'সেটেল্ড', en: 'Settled' },
            { id: 'rto_deducted', bn: 'RTO ক্ষতি', en: 'RTO Deducted' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setStatusFilter(tab.id)}
            className={`px-3.5 py-1.5 rounded-full text-xs font-medium transition-colors ${
              statusFilter === tab.id ? 'bg-white text-[#0b57d0] shadow-xs' : 'text-[#444746] hover:text-[#1f1f1f]'
            }`}
          >
            {lang === 'bn' ? tab.bn : tab.en}
          </button>
        ))}
      </div>

      {/* Per-Order Profit & COD Reconciliation Table */}
      <div className="bg-white border border-[#e0e3e7] rounded-3xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="bg-[#f8f9fa] border-b border-[#e0e3e7] text-xs font-medium text-[#444746]">
                <th className="py-3.5 px-5">{t(lang, 'অর্ডার ও কাস্টমার', 'Order & Customer')}</th>
                <th className="py-3.5 px-3 text-right">{t(lang, 'বিক্রি', 'Revenue')}</th>
                <th className="py-3.5 px-3 text-right">{t(lang, 'COGS', 'COGS')}</th>
                <th className="py-3.5 px-3 text-right">{t(lang, 'কুরিয়ার + ফি', 'Courier + Fee')}</th>
                <th className="py-3.5 px-3 text-right">{t(lang, 'নিট লাভ', 'Net Profit')}</th>
                <th className="py-3.5 px-4">{t(lang, 'COD সেটেলমেন্ট', 'Settlement')}</th>
                <th className="py-3.5 px-5 text-right">{t(lang, 'রিকনসাইল', 'Reconcile')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#eef0f2]">
              {filteredRows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-sm text-[#5f6368]">
                    {t(lang, 'কোনো একাউন্টিং রেকর্ড পাওয়া যায়নি।', 'No order accounting records found.')}
                  </td>
                </tr>
              ) : (
                filteredRows.map((row) => (
                  <tr key={row.orderId} className="hover:bg-[#f8f9fa] transition-colors">
                    <td className="py-3.5 px-5">
                      <p className="font-mono text-xs font-semibold text-[#1f1f1f]">{row.orderNumber}</p>
                      <p className="text-xs text-[#5f6368]">
                        {row.customerName} · <span className="uppercase font-mono">{row.paymentMethod}</span>
                      </p>
                    </td>
                    <td className="py-3.5 px-3 text-right font-mono tabular-nums text-[#1f1f1f]">
                      {formatTaka(row.revenue)}
                    </td>
                    <td className="py-3.5 px-3 text-right font-mono tabular-nums text-[#444746]">
                      {formatTaka(row.cogs)}
                    </td>
                    <td className="py-3.5 px-3 text-right font-mono tabular-nums text-xs text-[#5f6368]">
                      {row.rtoPenalty > 0
                        ? `RTO -${formatTaka(row.rtoPenalty)}`
                        : `${formatTaka(row.courierFee)} + ${formatTaka(row.gatewayFee)}`}
                    </td>
                    <td className="py-3.5 px-3 text-right font-mono tabular-nums font-semibold">
                      <span className={row.netProfit >= 0 ? 'text-[#146c2e]' : 'text-[#b3261e]'}>
                        {formatTaka(row.netProfit)}
                      </span>
                      <span className="block text-[10px] text-[#5f6368] font-normal">
                        {row.marginPct}%
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-xs font-medium">
                      {row.codSettlementStatus === 'settled' ? (
                        <span className="text-[#146c2e]">
                          {t(lang, 'সেটেল্ড', 'Settled')} · {formatTaka(row.codSettledAmount)}
                        </span>
                      ) : row.codSettlementStatus === 'rto_deducted' ? (
                        <span className="text-[#b3261e]">{t(lang, 'RTO কর্তন', 'RTO Deducted')}</span>
                      ) : (
                        <span className="text-[#8f4e00]">
                          {t(lang, 'বকেয়া', 'Pending')} · {formatTaka(row.codPendingAmount)}
                        </span>
                      )}
                    </td>
                    <td className="py-3.5 px-5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        {row.codSettlementStatus !== 'settled' && (
                          <button
                            type="button"
                            disabled={busyOrderId === row.orderId}
                            onClick={() => void handleSettlementChange(row.orderId, 'settled')}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#e6f4ea] text-[#146c2e] text-xs font-medium hover:opacity-90 disabled:opacity-50"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            {t(lang, 'সেটেল্ড', 'Mark Settled')}
                          </button>
                        )}
                        {row.codSettlementStatus !== 'rto_deducted' && (
                          <button
                            type="button"
                            disabled={busyOrderId === row.orderId}
                            onClick={() => void handleSettlementChange(row.orderId, 'rto_deducted')}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full border border-[#e0e3e7] text-[#b3261e] text-xs font-medium hover:bg-[#f9dedc]/40 disabled:opacity-50"
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            {t(lang, 'RTO', 'RTO Deduct')}
                          </button>
                        )}
                        {row.codSettlementStatus !== 'pending' && (
                          <button
                            type="button"
                            disabled={busyOrderId === row.orderId}
                            onClick={() => void handleSettlementChange(row.orderId, 'pending')}
                            title={t(lang, 'পেন্ডিংয়ে ফিরুন', 'Reset to pending')}
                            className="p-1.5 rounded-full border border-[#e0e3e7] text-[#5f6368] hover:bg-[#f3f6fc]"
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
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
    </div>
  );
}
