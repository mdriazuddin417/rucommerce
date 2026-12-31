import React, { useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Download, Loader2, Plus, Trash2, Upload, X } from 'lucide-react';
import type { KbCategory, KnowledgeEntry, LanguageCode } from '../types';
import { t } from '../lib/i18n';
import { triggerCsvDownload } from '../utils/commerceExtensions';
import {
  buildKnowledgeBaseCsv,
  buildKnowledgeBaseImportPlan,
  parseKnowledgeBaseSheet,
} from '../utils/kbSheet';

const MAX_IMPORT_BYTES = 2 * 1024 * 1024;

interface SheetNotice {
  type: 'success' | 'error';
  message: string;
}

interface KnowledgeBaseViewProps {
  lang: LanguageCode;
  entries: KnowledgeEntry[];
  onSave: (
    entry: Omit<KnowledgeEntry, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'> & { id?: string }
  ) => Promise<void>;
  onDelete: (kbId: string) => Promise<void>;
}

const CAT_LABELS: Record<KbCategory, { bn: string; en: string }> = {
  faq: { bn: 'সাধারণ প্রশ্ন', en: 'FAQ' },
  shipping: { bn: 'ডেলিভারি', en: 'Shipping' },
  policy: { bn: 'রিটার্ন পলিসি', en: 'Return Policy' },
  payment: { bn: 'পেমেন্ট', en: 'Payment' },
  sizing: { bn: 'সাইজ গাইড', en: 'Sizing' },
};

export function KnowledgeBaseView({ lang, entries, onSave, onDelete }: KnowledgeBaseViewProps) {
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<KnowledgeEntry | null>(null);
  const [category, setCategory] = useState<KbCategory>('faq');
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState('');
  const [importing, setImporting] = useState(false);
  const [notice, setNotice] = useState<SheetNotice | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const openCreate = () => {
    setEditing(null);
    setCategory('faq');
    setQuestion('');
    setAnswer('');
    setModalOpen(true);
  };

  const openEdit = (entry: KnowledgeEntry) => {
    setEditing(entry);
    setCategory(entry.category);
    setQuestion(entry.question);
    setAnswer(entry.answer);
    setModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!question.trim() || !answer.trim()) return;
    await onSave({
      id: editing?.id,
      category,
      question: question.trim(),
      answer: answer.trim(),
      active: editing?.active ?? true,
    });
    setModalOpen(false);
  };

  const handleExportCsv = () => {
    const csv = buildKnowledgeBaseCsv(entries);
    const dateStamp = new Date().toISOString().slice(0, 10);
    triggerCsvDownload(`knowledge-base-${dateStamp}.csv`, csv);
    setNotice({
      type: 'success',
      message: t(
        lang,
        `${entries.length}টি প্রশ্ন ও উত্তরসহ CSV/Excel শিট ডাউনলোড হয়েছে।`,
        `Exported ${entries.length} Q&A ${entries.length === 1 ? 'entry' : 'entries'} to CSV (Excel-ready UTF-8).`
      ),
    });
  };

  const handleImportClick = () => {
    if (importing) return;
    fileInputRef.current?.click();
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (file.size > MAX_IMPORT_BYTES) {
      setNotice({
        type: 'error',
        message: t(
          lang,
          'ফাইলের সাইজ ২ MB এর বেশি। অনুগ্রহ করে ছোট CSV/TSV ফাইল আপলোড করুন।',
          'File exceeds the 2 MB limit. Please upload a smaller CSV or TSV sheet.'
        ),
      });
      return;
    }

    if (/\.xlsx?$/i.test(file.name)) {
      setNotice({
        type: 'error',
        message: t(
          lang,
          'Excel ফাইলটি প্রথমে CSV (UTF-8) হিসেবে সেভ করে তারপর ইমপোর্ট করুন।',
          'Please save your Excel workbook as CSV (UTF-8) or TSV before importing.'
        ),
      });
      return;
    }

    setImporting(true);
    setNotice(null);
    try {
      const text = await file.text();
      const { items, skippedCount } = parseKnowledgeBaseSheet(text);

      if (items.length === 0) {
        setNotice({
          type: 'error',
          message: t(
            lang,
            'কোনো বৈধ প্রশ্ন ও উত্তর পাওয়া যায়নি। শিটে Question/Answer অথবা প্রশ্ন/উত্তর কলাম রাখুন।',
            'No valid Q&A rows found. Include Question and Answer columns (or প্রশ্ন / উত্তর).'
          ),
        });
        return;
      }

      const plan = buildKnowledgeBaseImportPlan(items, entries);
      for (const item of plan.items) {
        await onSave(item);
      }

      const skippedBn = skippedCount > 0 ? ` (${skippedCount}টি অসম্পূর্ণ সারি বাদ গেছে)` : '';
      const skippedEn = skippedCount > 0 ? ` (${skippedCount} incomplete row${skippedCount === 1 ? '' : 's'} skipped)` : '';

      setNotice({
        type: 'success',
        message: t(
          lang,
          `সফলভাবে ইমপোর্ট হয়েছে: ${plan.createCount}টি নতুন যোগ, ${plan.updateCount}টি আপডেট${skippedBn}।`,
          `Imported successfully: ${plan.createCount} added, ${plan.updateCount} updated${skippedEn}.`
        ),
      });
    } catch {
      setNotice({
        type: 'error',
        message: t(
          lang,
          'ফাইলটি পড়া যায়নি। সঠিক UTF-8 CSV/TSV ফাইল ব্যবহার করে আবার চেষ্টা করুন।',
          'Could not read this file. Please try again with a valid UTF-8 CSV or TSV file.'
        ),
      });
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-3">
        <div className="space-y-1 max-w-2xl">
          <p className="text-sm text-[#444746]">
            {t(
              lang,
              'এখানে যে তথ্য যোগ করবেন, Gemini AI ইনবক্সের প্রতিটি উত্তরে তা সরাসরি অনুসরণ করবে।',
              'Every active entry below is grounded directly into your Gemini AI Sales Agent replies.'
            )}
          </p>
          <p className="text-xs text-[#5f6368]">
            {t(
              lang,
              'Excel/Google Sheets থেকে CSV (UTF-8) বা TSV ইমপোর্ট করুন — কলাম: Category, Question, Answer, Active (অথবা ক্যাটাগরি, প্রশ্ন, উত্তর, স্ট্যাটাস)।',
              'Supports Excel/Google Sheets CSV (UTF-8) or TSV — columns: Category, Question, Answer, Active.'
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,.tsv,text/csv,text/tab-separated-values"
            onChange={handleImportFile}
            className="sr-only"
            aria-label={t(lang, 'নলেজ বেস CSV শিট ইমপোর্ট করুন', 'Import Knowledge Base CSV sheet')}
          />
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border border-[#c4c7c5] bg-white text-[#1f1f1f] text-sm font-medium hover:bg-[#f0f4f9] whitespace-nowrap"
          >
            <Download className="w-4 h-4 text-[#0b57d0]" />
            {t(lang, 'এক্সপোর্ট শিট', 'Export Sheet')}
          </button>
          <button
            type="button"
            onClick={handleImportClick}
            disabled={importing}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border border-[#c4c7c5] bg-white text-[#1f1f1f] text-sm font-medium hover:bg-[#f0f4f9] disabled:opacity-60 whitespace-nowrap"
          >
            {importing ? (
              <Loader2 className="w-4 h-4 animate-spin text-[#0b57d0]" />
            ) : (
              <Upload className="w-4 h-4 text-[#0b57d0]" />
            )}
            {importing
              ? t(lang, 'ইমপোর্ট হচ্ছে...', 'Importing...')
              : t(lang, 'ইমপোর্ট শিট', 'Import Sheet')}
          </button>
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#0b57d0] text-white text-sm font-medium hover:bg-[#0842a0] whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            {t(lang, 'নতুন তথ্য যোগ করুন', 'Add Knowledge Entry')}
          </button>
        </div>
      </div>

      {notice && (
        <div
          role="status"
          className={`flex items-start justify-between gap-3 rounded-2xl border px-4 py-3 text-sm ${
            notice.type === 'success'
              ? 'border-[#c2e7ff] bg-[#f0f7ff] text-[#0842a0]'
              : 'border-[#f2b8b5] bg-[#fceeee] text-[#8c1d18]'
          }`}
        >
          <div className="flex items-start gap-2">
            {notice.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            )}
            <span>{notice.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setNotice(null)}
            aria-label={t(lang, 'বার্তা বন্ধ করুন', 'Dismiss message')}
            className="shrink-0 opacity-70 hover:opacity-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      <div className="bg-white rounded-3xl border border-[#e0e3e7] divide-y divide-[#eef0f2]">
        {entries.length === 0 ? (
          <div className="p-10 text-center text-sm text-[#5f6368]">
            {t(lang, 'এখনো কোনো নলেজ বেস তথ্য যোগ করা হয়নি।', 'No knowledge entries yet.')}
          </div>
        ) : (
          entries.map((entry) => (
            <div key={entry.id} className="p-5 flex flex-col sm:flex-row sm:items-start justify-between gap-4">
              <div className="space-y-1.5 max-w-3xl">
                <p className="text-xs font-medium text-[#0b57d0]">
                  {CAT_LABELS[entry.category][lang]}
                  {' · '}
                  {entry.active ? t(lang, 'AI ব্যবহার করছে', 'Active') : t(lang, 'নিষ্ক্রিয়', 'Paused')}
                </p>
                <h3 className="text-[15px] font-semibold text-[#1f1f1f]">{entry.question}</h3>
                <p className="text-sm text-[#444746] leading-relaxed">{entry.answer}</p>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <button
                  type="button"
                  onClick={() => onSave({ ...entry, active: !entry.active })}
                  className="text-xs font-medium text-[#444746] hover:text-[#1f1f1f] whitespace-nowrap"
                >
                  {entry.active ? t(lang, 'বিরতি দিন', 'Pause') : t(lang, 'চালু করুন', 'Enable')}
                </button>
                <button
                  type="button"
                  onClick={() => openEdit(entry)}
                  className="text-xs font-medium text-[#0b57d0] hover:underline whitespace-nowrap"
                >
                  {t(lang, 'এডিট', 'Edit')}
                </button>
                <button
                  type="button"
                  onClick={() => onDelete(entry.id)}
                  aria-label={`Delete ${entry.question}`}
                  className="p-1 text-[#5f6368] hover:text-[#b3261e]"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))
        )}
      </div>

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <form
            onSubmit={handleSubmit}
            className="w-full max-w-lg bg-white rounded-3xl p-6 space-y-4 border border-[#e0e3e7]"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold text-[#1f1f1f]">
                {editing ? t(lang, 'তথ্য আপডেট করুন', 'Edit Entry') : t(lang, 'নতুন FAQ / পলিসি', 'Add Knowledge Entry')}
              </h3>
              <button type="button" onClick={() => setModalOpen(false)} aria-label="Close modal">
                <X className="w-5 h-5 text-[#444746]" />
              </button>
            </div>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-[#444746]">{t(lang, 'ক্যাটাগরি', 'Category')}</span>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as KbCategory)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#c4c7c5] text-sm bg-white"
              >
                {(Object.keys(CAT_LABELS) as KbCategory[]).map((cat) => (
                  <option key={cat} value={cat}>
                    {CAT_LABELS[cat][lang]}
                  </option>
                ))}
              </select>
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-[#444746]">{t(lang, 'প্রশ্ন / বিষয়', 'Question / Topic')}</span>
              <input
                required
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#c4c7c5] text-sm"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-[#444746]">{t(lang, 'AI যে উত্তর দেবে', 'Approved AI Answer')}</span>
              <textarea
                rows={4}
                required
                value={answer}
                onChange={(e) => setAnswer(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#c4c7c5] text-sm"
              />
            </label>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setModalOpen(false)} className="px-4 py-2 rounded-full text-sm text-[#444746]">
                {t(lang, 'বাতিল', 'Cancel')}
              </button>
              <button type="submit" className="px-5 py-2 rounded-full bg-[#0b57d0] text-white text-sm font-medium">
                {t(lang, 'সেভ করুন', 'Save Entry')}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
