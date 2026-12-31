import React, { useState } from 'react';
import { CalendarClock, Plus } from 'lucide-react';
import type { Appointment, AppointmentStatus, LanguageCode } from '../types';
import { t } from '../lib/i18n';
import { apiFetch } from '../lib/apiClient';
import { formatTaka } from '../utils/commerce';

interface AppointmentsViewProps {
  lang: LanguageCode;
  appointments: Appointment[];
  onSave: (
    apt: Omit<Appointment, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'> & { id?: string }
  ) => Promise<Appointment>;
}

const APT_STATUS_LABELS: Record<AppointmentStatus, { bn: string; en: string; cls: string }> = {
  pending: { bn: 'পেন্ডিং', en: 'Pending', cls: 'text-[#8f4e00]' },
  confirmed: { bn: 'কনফার্মড', en: 'Confirmed', cls: 'text-[#0b57d0]' },
  completed: { bn: 'সম্পন্ন', en: 'Completed', cls: 'text-[#146c2e]' },
  cancelled: { bn: 'বাতিল', en: 'Cancelled', cls: 'text-[#b3261e]' },
};

export function AppointmentsView({ lang, appointments, onSave }: AppointmentsViewProps) {
  const [nlText, setNlText] = useState('');
  const [parsing, setParsing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [customerName, setCustomerName] = useState('');
  const [phone, setPhone] = useState('');
  const [serviceName, setServiceName] = useState('');
  const [staffName, setStaffName] = useState('');
  const [dateStr, setDateStr] = useState('2026-12-30');
  const [timeStr, setTimeStr] = useState('04:00 PM');
  const [fee, setFee] = useState(500);
  const [notes, setNotes] = useState('');

  const handleParseWithGemini = async () => {
    if (!nlText.trim()) return;
    setParsing(true);
    setErrorMsg(null);
    try {
      const resp = await apiFetch('/api/ai/parse-appointment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: nlText.trim(),
          todayDate: new Date().toISOString().slice(0, 10),
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Could not parse booking message.');
      setCustomerName(data.customerName || '');
      setPhone(data.phone || '');
      setServiceName(data.serviceName || '');
      setStaffName(data.staffName || '');
      setDateStr(data.dateStr || dateStr);
      setTimeStr(data.timeStr || timeStr);
      setFee(Number(data.fee) || 500);
      setNotes(data.notes || '');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setParsing(false);
    }
  };

  const handleBook = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customerName.trim() || !phone.trim() || !serviceName.trim()) return;
    await onSave({
      customerName: customerName.trim(),
      phone: phone.trim(),
      serviceName: serviceName.trim(),
      staffName: staffName.trim() || 'Assigned Specialist',
      dateStr,
      timeStr,
      notes: notes.trim(),
      fee: Math.max(0, Number(fee) || 0),
      status: 'confirmed',
    });
    setNlText('');
    setCustomerName('');
    setPhone('');
    setServiceName('');
    setStaffName('');
    setNotes('');
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      {/* AI Natural Language Booking Parser + Form */}
      <div className="lg:col-span-5 bg-white rounded-3xl border border-[#e0e3e7] p-6 space-y-5">
        <div>
          <h3 className="text-base font-semibold text-[#1f1f1f] flex items-center gap-2">
            <img src="/favicon.ico" alt="RUcommerce" className="w-4 h-4 rounded-xs object-contain" />
            {t(lang, 'মেসেজ থেকে AI অ্যাপয়েন্টমেন্ট বুকিং', 'AI Booking Slot Extractor')}
          </h3>
          <p className="text-xs text-[#444746] mt-1">
            {t(
              lang,
              'কাস্টমারের বাংলা বা ইংরেজি মেসেজ পেস্ট করুন — Gemini নাম, তারিখ, সময় ও সার্ভিস বের করে দেবে।',
              'Paste a customer booking message in Bangla or English and let Gemini extract the structured slot.'
            )}
          </p>
        </div>

        <div className="space-y-2">
          <textarea
            rows={2}
            value={nlText}
            onChange={(e) => setNlText(e.target.value)}
            placeholder={t(
              lang,
              'যেমন: আগামীকাল বিকাল ৫টায় ডেন্টিস্ট অ্যাপয়েন্টমেন্ট চাই। নাম: তাসনিম, ফোন: 01755667788',
              'e.g. Need dental checkup tomorrow 5 PM. Name: Tasnim, Phone: 01755667788'
            )}
            className="w-full px-3.5 py-2.5 rounded-2xl border border-[#c4c7c5] text-sm focus:outline-none focus:border-[#0b57d0]"
          />
          <button
            type="button"
            disabled={parsing || !nlText.trim()}
            onClick={handleParseWithGemini}
            className="px-4 py-1.5 rounded-full bg-[#e8f0fe] text-[#0b57d0] text-xs font-medium hover:bg-[#d3e3fd] disabled:opacity-50"
          >
            {parsing ? t(lang, 'বিশ্লেষণ হচ্ছে...', 'Extracting...') : t(lang, 'Gemini দিয়ে ফর্ম পূরণ করুন', 'Extract with Gemini')}
          </button>
          {errorMsg && <p className="text-xs text-[#b3261e]">{errorMsg}</p>}
        </div>

        <form onSubmit={handleBook} className="space-y-3 pt-3 border-t border-[#e0e3e7]">
          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-[#444746]">{t(lang, 'কাস্টমারের নাম', 'Customer')}</span>
              <input required value={customerName} onChange={(e) => setCustomerName(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-[#c4c7c5] text-sm" />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-[#444746]">{t(lang, 'ফোন', 'Phone')}</span>
              <input required value={phone} onChange={(e) => setPhone(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-[#c4c7c5] text-sm font-mono" />
            </label>
          </div>
          <label className="block space-y-1">
            <span className="text-xs font-medium text-[#444746]">{t(lang, 'সার্ভিসের নাম', 'Service')}</span>
            <input required value={serviceName} onChange={(e) => setServiceName(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-[#c4c7c5] text-sm" />
          </label>
          <div className="grid grid-cols-3 gap-2">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-[#444746]">{t(lang, 'তারিখ', 'Date')}</span>
              <input type="date" value={dateStr} onChange={(e) => setDateStr(e.target.value)} className="w-full px-2.5 py-2 rounded-xl border border-[#c4c7c5] text-xs font-mono" />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-[#444746]">{t(lang, 'সময়', 'Time')}</span>
              <input value={timeStr} onChange={(e) => setTimeStr(e.target.value)} className="w-full px-2.5 py-2 rounded-xl border border-[#c4c7c5] text-xs font-mono" />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-[#444746]">{t(lang, 'ফি (৳)', 'Fee (৳)')}</span>
              <input type="number" min={0} value={fee} onChange={(e) => setFee(Number(e.target.value))} className="w-full px-2.5 py-2 rounded-xl border border-[#c4c7c5] text-xs font-mono" />
            </label>
          </div>
          <button
            type="submit"
            className="w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-full bg-[#0b57d0] text-white text-sm font-medium hover:bg-[#0842a0]"
          >
            <Plus className="w-4 h-4" />
            {t(lang, 'অ্যাপয়েন্টমেন্ট কনফার্ম করুন', 'Confirm Appointment')}
          </button>
        </form>
      </div>

      {/* Appointments Schedule List */}
      <div className="lg:col-span-7 bg-white rounded-3xl border border-[#e0e3e7] overflow-hidden">
        <div className="px-6 py-4 border-b border-[#e0e3e7] flex items-center justify-between">
          <h3 className="text-base font-semibold text-[#1f1f1f] flex items-center gap-2">
            <CalendarClock className="w-4 h-4 text-[#0b57d0]" />
            {t(lang, 'আসন্ন বুকিং তালিকা', 'Scheduled Appointments')}
          </h3>
          <span className="text-xs font-mono tabular-nums text-[#5f6368]">{appointments.length}</span>
        </div>
        <div className="divide-y divide-[#eef0f2]">
          {appointments.length === 0 ? (
            <div className="p-10 text-center text-sm text-[#5f6368]">
              {t(lang, 'কোনো অ্যাপয়েন্টমেন্ট নেই।', 'No appointments scheduled.')}
            </div>
          ) : (
            appointments.map((apt) => (
              <div key={apt.id} className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <p className="font-semibold text-[15px] text-[#1f1f1f]">{apt.serviceName}</p>
                  <p className="text-xs text-[#444746]">
                    {apt.customerName} · <span className="font-mono">{apt.phone}</span> · {apt.staffName}
                  </p>
                  <p className="text-xs font-mono text-[#0b57d0]">
                    {apt.dateStr} · {apt.timeStr} · {formatTaka(apt.fee)}
                  </p>
                  {apt.notes && <p className="text-xs text-[#5f6368]">{apt.notes}</p>}
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <span className={`text-xs font-semibold ${APT_STATUS_LABELS[apt.status].cls}`}>
                    {APT_STATUS_LABELS[apt.status][lang]}
                  </span>
                  {(apt.status === 'pending' || apt.status === 'confirmed') && (
                    <button
                      type="button"
                      onClick={() => onSave({ ...apt, status: 'completed' })}
                      className="px-3 py-1.5 rounded-full bg-[#e8f0fe] text-[#0b57d0] text-xs font-medium hover:bg-[#d3e3fd]"
                    >
                      {t(lang, 'সম্পন্ন', 'Complete')}
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
