import React, { useMemo, useState } from 'react';
import { Download, FileText, PackageCheck, Printer, Tag, X } from 'lucide-react';
import type { LanguageCode, Order } from '../types';
import { t } from '../lib/i18n';
import { formatTaka } from '../utils/commerce';
import { generateBarcodeBars } from '../utils/commerceExtensions';
import {
  buildDeterministicQrMatrix,
  buildPrintableDocumentsHtml,
  computeCodDueAmount,
} from '../utils/adminServices';

type PrintDocMode = 'thermal_label' | 'packing_slip' | 'a4_invoice';

interface PrintDocumentsModalProps {
  lang: LanguageCode;
  orders: Order[];
  businessName: string;
  advanceDefaultBdt?: number;
  initialMode?: PrintDocMode;
  onClose: () => void;
}

export function PrintDocumentsModal({
  lang,
  orders,
  businessName,
  advanceDefaultBdt = 100,
  initialMode = 'thermal_label',
  onClose,
}: PrintDocumentsModalProps) {
  const [mode, setMode] = useState<PrintDocMode>(initialMode);

  const downloadHtmlHref = useMemo(() => {
    const html = buildPrintableDocumentsHtml({
      orders,
      businessName,
      mode,
    });
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    return URL.createObjectURL(blob);
  }, [businessName, mode, orders]);

  React.useEffect(() => {
    return () => {
      URL.revokeObjectURL(downloadHtmlHref);
    };
  }, [downloadHtmlHref]);

  const docCountLabel =
    orders.length === 1
      ? orders[0].orderNumber
      : t(lang, `${orders.length}টি অর্ডার ব্যাচ`, `${orders.length} Orders Batch`);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
      role="dialog"
      aria-modal="true"
      aria-label={t(lang, 'ইনভয়েস, প্যাকিং স্লিপ ও থার্মাল লেবেল প্রিন্ট', 'Print Invoices, Packing Slips & Thermal Labels')}
    >
      <div className="w-full max-w-4xl bg-white rounded-3xl border border-[#e0e3e7] shadow-xl flex flex-col max-h-[92vh] overflow-hidden">
        {/* Header (hidden when printing) */}
        <div className="no-print px-6 py-4 border-b border-[#e0e3e7] flex flex-wrap items-center justify-between gap-3 bg-[#f8f9fa]">
          <div>
            <h3 className="text-base font-semibold text-[#1f1f1f]">
              {t(lang, 'ডকুমেন্ট প্রিন্ট সেন্টার', 'Document Print Center')} ·{' '}
              <span className="font-mono text-[#0b57d0]">{docCountLabel}</span>
            </h3>
            <p className="text-xs text-[#5f6368] mt-0.5">
              {t(
                lang,
                '৮০মিমি/৪×৬ থার্মাল লেবেল, প্যাকিং স্লিপ বা A4 ইনভয়েস প্রিন্ট বা HTML ডাউনলোড করুন।',
                'Print or download 4x6/80mm thermal shipping labels, packing slips, or A4 VAT invoices.'
              )}
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close print modal"
            className="p-2 rounded-full hover:bg-[#e8edf5] text-[#444746]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Format Selector + Print/Download Toolbar */}
        <div className="no-print px-6 py-3 border-b border-[#e0e3e7] flex flex-wrap items-center justify-between gap-3 bg-white">
          <div className="inline-flex items-center p-1 rounded-full bg-[#eef2f8] border border-[#e0e3e7]">
            {(
              [
                { id: 'thermal_label', icon: Tag, bn: 'থার্মাল লেবেল (৪×৬)', en: 'Thermal Label (4x6)' },
                { id: 'packing_slip', icon: PackageCheck, bn: 'প্যাকিং স্লিপ', en: 'Packing Slip' },
                { id: 'a4_invoice', icon: FileText, bn: 'A4 ইনভয়েস', en: 'A4 Invoice' },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              const active = mode === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setMode(tab.id)}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium transition-colors ${
                    active ? 'bg-white text-[#0b57d0] shadow-xs' : 'text-[#444746] hover:text-[#1f1f1f]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{lang === 'bn' ? tab.bn : tab.en}</span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <a
              href={downloadHtmlHref}
              download={`aipraktor-${mode}-${orders.length === 1 ? orders[0].orderNumber : 'batch'}.html`}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full border border-[#c4c7c5] bg-white text-xs font-medium text-[#1f1f1f] hover:bg-[#f3f6fc]"
            >
              <Download className="w-3.5 h-3.5 text-[#0b57d0]" />
              {t(lang, 'অফলাইন HTML সেভ', 'Download HTML')}
            </a>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-5 py-2 rounded-full bg-[#0b57d0] text-white text-xs font-medium hover:bg-[#0842a0]"
            >
              <Printer className="w-3.5 h-3.5" />
              {t(lang, 'এখনই প্রিন্ট করুন', 'Print Batch')}
            </button>
          </div>
        </div>

        {/* Scrollable Document Preview Sheet */}
        <div className="flex-1 overflow-y-auto p-6 bg-[#f3f6fc]">
          <div id="printable-batch-docs" className="space-y-6 flex flex-col items-center">
            {orders.map((ord) => {
              const codDue = computeCodDueAmount(ord, advanceDefaultBdt);
              const barcodeCode = ord.trackingId || ord.orderNumber;
              const { bars, totalWidth } = generateBarcodeBars(barcodeCode);
              const qrMatrix = buildDeterministicQrMatrix(
                `${ord.orderNumber}|${ord.trackingId || 'COD'}|${codDue}`,
                21
              );
              const isDhaka =
                ord.address.toLowerCase().includes('dhaka') || ord.address.includes('ঢাকা');

              if (mode === 'thermal_label') {
                return (
                  <article
                    key={ord.id}
                    className="print-page-break w-full max-w-[380px] bg-white border-2 border-[#1f1f1f] rounded-xl p-4 space-y-3 text-xs text-[#1f1f1f]"
                  >
                    <div className="flex items-start justify-between border-b border-[#e0e3e7] pb-2">
                      <div>
                        <p className="font-bold text-sm">{businessName}</p>
                        <p className="text-[11px] text-[#5f6368]">
                          {isDhaka ? 'Dhaka Metro · 24-48h' : 'Nationwide · 48-72h'}
                        </p>
                      </div>
                      <div className="text-right font-mono tabular-nums">
                        <p className="font-bold uppercase">
                          {ord.courierProvider !== 'none' ? ord.courierProvider : 'DIRECT'}
                        </p>
                        <p className="text-[11px] text-[#444746]">{ord.orderNumber}</p>
                      </div>
                    </div>

                    <div className="p-2.5 rounded-lg border border-[#e0e3e7] bg-[#f8f9fa] space-y-0.5">
                      <p className="text-[10px] font-semibold uppercase tracking-wide text-[#5f6368]">
                        {t(lang, 'প্রাপক / SHIP TO', 'SHIP TO')}
                      </p>
                      <p className="font-bold text-sm">{ord.customerName}</p>
                      <p className="font-mono font-semibold">{ord.phone}</p>
                      <p className="text-[#444746] leading-snug">{ord.address}</p>
                    </div>

                    <div className="p-2.5 rounded-lg border border-[#e0e3e7] space-y-1">
                      <p className="font-semibold">{ord.itemsSummary}</p>
                      <div className="flex items-center justify-between text-[11px] text-[#5f6368] font-mono tabular-nums">
                        <span>Qty: {ord.quantity}</span>
                        <span>Sub: {formatTaka(ord.subtotal)}</span>
                        <span>Del: {formatTaka(ord.deliveryCharge)}</span>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-3 pt-1">
                      <div className="flex-1 min-w-0">
                        <svg
                          viewBox={`0 0 ${Math.max(60, totalWidth)} 36`}
                          className="w-full h-10"
                          aria-label={`Barcode ${barcodeCode}`}
                        >
                          {bars.map((b, i) => (
                            <rect key={i} x={b.x} y={0} width={b.w} height={36} fill="#1f1f1f" />
                          ))}
                        </svg>
                        <p className="font-mono text-[10px] font-semibold tracking-wider text-center mt-0.5">
                          {barcodeCode}
                        </p>
                      </div>

                      <svg
                        viewBox={`0 0 ${qrMatrix.length * 3} ${qrMatrix.length * 3}`}
                        className="w-16 h-16 shrink-0 border border-[#e0e3e7] p-0.5 bg-white"
                        aria-label={`QR code for ${ord.orderNumber}`}
                      >
                        {qrMatrix.flatMap((row, r) =>
                          row.map((on, c) =>
                            on ? (
                              <rect
                                key={`${r}-${c}`}
                                x={c * 3}
                                y={r * 3}
                                width={3}
                                height={3}
                                fill="#1f1f1f"
                              />
                            ) : null
                          )
                        )}
                      </svg>
                    </div>

                    <div className="flex items-center justify-between pt-2 border-t border-[#1f1f1f]">
                      <div className="text-[11px]">
                        <span className="font-mono font-semibold uppercase">
                          {ord.advancePaymentStatus === 'verified'
                            ? `${ord.paymentMethod.toUpperCase()} ADV PAID`
                            : ord.paymentMethod.toUpperCase()}
                        </span>
                        {ord.advanceTrxId && (
                          <p className="font-mono text-[10px] text-[#5f6368]">TrxID: {ord.advanceTrxId}</p>
                        )}
                      </div>
                      <div className="text-right font-mono tabular-nums">
                        <p className="text-[10px] uppercase text-[#5f6368]">
                          {codDue > 0 ? 'COD COLLECT' : 'PAID IN FULL'}
                        </p>
                        <p className="text-base font-bold text-[#1f1f1f]">
                          {formatTaka(ord.paymentMethod === 'cod' ? codDue : 0)}
                        </p>
                      </div>
                    </div>
                  </article>
                );
              }

              if (mode === 'packing_slip') {
                return (
                  <article
                    key={ord.id}
                    className="print-page-break w-full max-w-[700px] bg-white border border-[#c4c7c5] rounded-xl p-6 space-y-4 text-xs text-[#1f1f1f]"
                  >
                    <div className="flex items-start justify-between border-b border-[#e0e3e7] pb-3">
                      <div>
                        <h4 className="text-base font-bold uppercase tracking-wide">
                          {t(lang, 'প্যাকিং স্লিপ', 'Packing Slip')}
                        </h4>
                        <p className="text-xs text-[#5f6368]">{businessName}</p>
                      </div>
                      <div className="text-right font-mono tabular-nums">
                        <p className="font-bold">{ord.orderNumber}</p>
                        <p className="text-[11px] text-[#5f6368]">{ord.createdAt.slice(0, 10)}</p>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-4 text-xs">
                      <div className="space-y-0.5">
                        <p className="text-[10px] uppercase font-semibold text-[#5f6368]">Recipient</p>
                        <p className="font-semibold text-sm">{ord.customerName}</p>
                        <p className="font-mono">{ord.phone}</p>
                        <p className="text-[#444746]">{ord.address}</p>
                      </div>
                      <div className="text-right space-y-0.5 font-mono tabular-nums">
                        <p className="text-[10px] uppercase font-semibold text-[#5f6368]">Dispatch Info</p>
                        <p className="uppercase font-semibold">
                          Courier: {ord.courierProvider !== 'none' ? ord.courierProvider : 'Direct'}
                        </p>
                        <p>Tracking: {ord.trackingId || 'Pending'}</p>
                        <p>Source: {ord.sourceChannel}</p>
                      </div>
                    </div>

                    <table className="w-full border-collapse text-xs">
                      <thead>
                        <tr className="bg-[#f8f9fa] border border-[#e0e3e7] text-left">
                          <th className="py-2 px-3">Item Description</th>
                          <th className="py-2 px-3 text-center">Qty</th>
                          <th className="py-2 px-3 text-right">QC Check</th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr className="border border-[#e0e3e7]">
                          <td className="py-2.5 px-3 font-medium">{ord.itemsSummary}</td>
                          <td className="py-2.5 px-3 text-center font-mono tabular-nums">{ord.quantity}</td>
                          <td className="py-2.5 px-3 text-right font-mono">[ ] Packed & Sealed</td>
                        </tr>
                      </tbody>
                    </table>

                    <div className="flex items-center justify-between pt-2 text-[11px] text-[#5f6368]">
                      <span>Packed By: ____________________</span>
                      <span className="font-mono font-semibold text-[#1f1f1f]">
                        COD Due: {formatTaka(ord.paymentMethod === 'cod' ? codDue : 0)}
                      </span>
                    </div>
                  </article>
                );
              }

              // A4 Invoice
              return (
                <article
                  key={ord.id}
                  className="print-page-break w-full max-w-[700px] bg-white border border-[#c4c7c5] rounded-xl p-6 space-y-4 text-xs text-[#1f1f1f]"
                >
                  <div className="flex items-start justify-between border-b border-[#e0e3e7] pb-3">
                    <div>
                      <h4 className="text-base font-bold uppercase tracking-wide">
                        {t(lang, 'অর্ডার ইনভয়েস', 'Order Invoice')}
                      </h4>
                      <p className="font-semibold text-[#0b57d0]">{businessName}</p>
                    </div>
                    <div className="text-right font-mono tabular-nums">
                      <p className="font-bold">#{ord.orderNumber}</p>
                      <p className="text-[11px] text-[#5f6368]">Date: {ord.createdAt.slice(0, 10)}</p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="space-y-0.5">
                      <p className="text-[10px] uppercase font-semibold text-[#5f6368]">Billed To</p>
                      <p className="font-semibold text-sm">{ord.customerName}</p>
                      <p className="font-mono">{ord.phone}</p>
                      <p className="text-[#444746] max-w-sm">{ord.address}</p>
                    </div>
                    <svg
                      viewBox={`0 0 ${qrMatrix.length * 3} ${qrMatrix.length * 3}`}
                      className="w-16 h-16 border border-[#e0e3e7] p-0.5"
                      aria-label={`Invoice QR ${ord.orderNumber}`}
                    >
                      {qrMatrix.flatMap((row, r) =>
                        row.map((on, c) =>
                          on ? (
                            <rect key={`${r}-${c}`} x={c * 3} y={r * 3} width={3} height={3} fill="#1f1f1f" />
                          ) : null
                        )
                      )}
                    </svg>
                  </div>

                  <table className="w-full border-collapse text-xs">
                    <thead>
                      <tr className="bg-[#f8f9fa] border border-[#e0e3e7] text-left">
                        <th className="py-2 px-3">Product</th>
                        <th className="py-2 px-3 text-center">Qty</th>
                        <th className="py-2 px-3 text-right">Subtotal</th>
                        <th className="py-2 px-3 text-right">Delivery</th>
                        <th className="py-2 px-3 text-right">Total</th>
                      </tr>
                    </thead>
                    <tbody className="font-mono tabular-nums">
                      <tr className="border border-[#e0e3e7]">
                        <td className="py-2.5 px-3 font-sans font-medium">{ord.itemsSummary}</td>
                        <td className="py-2.5 px-3 text-center">{ord.quantity}</td>
                        <td className="py-2.5 px-3 text-right">{formatTaka(ord.subtotal)}</td>
                        <td className="py-2.5 px-3 text-right">{formatTaka(ord.deliveryCharge)}</td>
                        <td className="py-2.5 px-3 text-right font-bold">{formatTaka(ord.totalAmount)}</td>
                      </tr>
                    </tbody>
                  </table>

                  <div className="flex items-center justify-between pt-2 border-t border-[#e0e3e7] font-mono tabular-nums">
                    <span className="text-[11px] text-[#5f6368]">
                      Payment: {ord.paymentMethod.toUpperCase()}
                      {ord.advancePaymentStatus === 'verified'
                        ? ord.advanceTrxId
                          ? ` (Advance Verified · ${ord.advanceTrxId})`
                          : ' (Advance Verified)'
                        : ''}
                    </span>
                    <div className="text-right">
                      <p className="text-xs text-[#5f6368]">
                        COD Receivable: <strong className="text-[#1f1f1f] text-sm">{formatTaka(ord.paymentMethod === 'cod' ? codDue : 0)}</strong>
                      </p>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
