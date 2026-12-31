import { useMemo, useState } from 'react';
import { Check, RefreshCw, Send, Sparkles } from 'lucide-react';
import type {
  ChatMessage,
  Conversation,
  FollowUp,
  FollowUpReason,
  LanguageCode,
  WorkspaceProfile,
} from '../types';
import { t } from '../lib/i18n';
import { apiFetch } from '../lib/apiClient';
import { detectAbandonedConversations } from '../utils/commerceExtensions';

interface FollowUpsViewProps {
  lang: LanguageCode;
  workspace: WorkspaceProfile;
  followups: FollowUp[];
  conversations: Conversation[];
  messages: Record<string, ChatMessage[]>;
  onSave: (
    fu: Omit<FollowUp, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'> & { id?: string }
  ) => Promise<void>;
}

const REASON_LABELS: Record<FollowUpReason, { bn: string; en: string }> = {
  price_inquiry: { bn: 'দাম জেনে চলে গেছেন', en: 'Price inquiry drop-off' },
  pending_order: { bn: 'অর্ডার কনফার্ম বাকি', en: 'Pending COD confirmation' },
  post_delivery_review: { bn: 'ডেলিভারির পর রিভিউ', en: 'Post-delivery review' },
};

export function FollowUpsView({
  lang,
  workspace,
  followups,
  conversations,
  messages,
  onSave,
}: FollowUpsViewProps) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [batchDrafting, setBatchDrafting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const abandonedCandidates = useMemo(
    () => detectAbandonedConversations(conversations, messages, followups),
    [conversations, messages, followups]
  );

  const handleGenerate = async (fu: FollowUp) => {
    setBusyId(fu.id);
    setErrorMsg(null);
    try {
      const resp = await apiFetch('/api/ai/followup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName: fu.customerName,
          reason: fu.reason,
          productRef: fu.productRef,
          channel: fu.channel,
          lang: workspace.defaultLang || lang,
          businessName: workspace.businessName,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Failed to draft follow-up.');
      await onSave({ ...fu, draftMessage: data.draftMessage });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyId(null);
    }
  };

  const handleScanAbandoned = async () => {
    setScanning(true);
    setErrorMsg(null);
    setNotice(null);
    try {
      const fresh = detectAbandonedConversations(conversations, messages, followups);
      if (fresh.length === 0) {
        setNotice(
          t(
            lang,
            '২–২৪ ঘণ্টা আগে চুপ হয়ে যাওয়া কোনো নতুন অসম্পূর্ণ চ্যাট পাওয়া যায়নি।',
            'No new 2–24 hour abandoned inquiries detected right now.'
          )
        );
        return;
      }
      for (const c of fresh) {
        await onSave({
          customerId: c.customerId,
          customerName: c.customerName,
          channel: c.channel,
          reason: c.reason,
          productRef: c.productRef,
          draftMessage: lang === 'en' ? c.suggestedDraftEn : c.suggestedDraftBn,
          status: 'pending',
          scheduledFor: t(lang, `অটো-ডিটেক্ট (${c.hoursInactive}ঘণ্টা পর)`, `Auto-detected (${c.hoursInactive}h idle)`),
        });
      }
      setNotice(
        t(
          lang,
          `${fresh.length}টি অসম্পূর্ণ চ্যাট থেকে বাংলা/বাংলিশ ফলো-আপ রিমাইন্ডার তৈরি হয়েছে!`,
          `Created ${fresh.length} automated follow-up reminders from abandoned chats!`
        )
      );
    } finally {
      setScanning(false);
    }
  };

  const handleAutoDraftPending = async () => {
    const pendingList = followups.filter((f) => f.status === 'pending');
    if (pendingList.length === 0) return;
    setBatchDrafting(true);
    setErrorMsg(null);
    setNotice(null);
    try {
      for (const fu of pendingList.slice(0, 5)) {
        await handleGenerate(fu);
      }
      setNotice(
        t(
          lang,
          'পেন্ডিং ফলো-আপগুলোর জন্য Gemini বাংলা/বাংলিশ মেসেজ আপডেট করেছে।',
          'Gemini updated all pending follow-up drafts.'
        )
      );
    } finally {
      setBatchDrafting(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="bg-white rounded-3xl border border-[#e0e3e7] p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <h2 className="text-base font-semibold text-[#1f1f1f]">
            {t(lang, 'স্বয়ংক্রিয় ২–২৪ ঘণ্টা ফলো-আপ ইঞ্জিন', 'Automated 2–24h Follow-Up Engine')}
          </h2>
          <p className="text-xs text-[#444746]">
            {t(
              lang,
              'কোনো কাস্টমার দাম জেনে ২–২৪ ঘণ্টা রিপ্লাই না দিলে AI নিজে থেকেই বাংলা/বাংলিশ রিমাইন্ডার ড্রাফট করে দেবে।',
              'Detects price inquiries idle for 2–24 hours and drafts Bangla/Banglish conversion reminders automatically.'
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={scanning}
            onClick={() => void handleScanAbandoned()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#0b57d0] text-white text-xs font-medium hover:bg-[#0842a0] disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${scanning ? 'animate-spin' : ''}`} />
            {t(lang, '২–২৪ ঘণ্টার চ্যাট স্ক্যান', 'Scan 2–24h Chats')}
            {abandonedCandidates.length > 0 ? ` (${abandonedCandidates.length})` : ''}
          </button>
          <button
            type="button"
            disabled={batchDrafting || followups.every((f) => f.status !== 'pending')}
            onClick={() => void handleAutoDraftPending()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#eef2f8] text-[#041e49] text-xs font-medium hover:bg-[#d3e3fd] disabled:opacity-50"
          >
            <Sparkles className="w-3.5 h-3.5 text-[#0b57d0]" />
            {batchDrafting
              ? t(lang, 'ড্রাফট হচ্ছে...', 'Drafting...')
              : t(lang, 'সব পেন্ডিং AI ড্রাফট', 'AI Draft All Pending')}
          </button>
        </div>
      </div>

      {notice && (
        <div className="p-3 rounded-2xl bg-[#e6f4ea] text-[#137333] text-xs font-medium">{notice}</div>
      )}
      {errorMsg && (
        <div className="p-3 rounded-2xl bg-[#f9dedc] text-[#b3261e] text-xs">{errorMsg}</div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {followups.map((fu) => (
          <div
            key={fu.id}
            className="bg-white rounded-3xl border border-[#e0e3e7] p-5 flex flex-col justify-between gap-4"
          >
            <div className="space-y-2.5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-[16px] font-semibold text-[#1f1f1f]">{fu.customerName}</h3>
                  <p className="text-xs text-[#5f6368]">
                    {fu.channel} · {REASON_LABELS[fu.reason][lang]} · {fu.scheduledFor}
                  </p>
                </div>
                <span className="text-xs font-semibold text-[#0b57d0] capitalize">{fu.status}</span>
              </div>

              <p className="text-xs text-[#444746]">
                {t(lang, 'পণ্য:', 'Product:')} <span className="font-medium text-[#1f1f1f]">{fu.productRef}</span>
              </p>

              <div className="p-3.5 rounded-2xl bg-[#f3f6fc] text-sm text-[#1f1f1f] leading-relaxed">
                {fu.draftMessage || t(lang, 'এখনো ড্রাফট তৈরি হয়নি।', 'No message drafted yet.')}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#eef0f2]">
              <button
                type="button"
                disabled={busyId === fu.id}
                onClick={() => handleGenerate(fu)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[#e8f0fe] text-[#0b57d0] text-xs font-medium hover:bg-[#d3e3fd] disabled:opacity-50"
              >
                <img src="/favicon.ico" alt="RUcommerce" className="w-3.5 h-3.5 rounded-xs object-contain" />
                {busyId === fu.id
                  ? t(lang, 'লেখা হচ্ছে...', 'Drafting...')
                  : t(lang, 'Gemini দিয়ে নতুন মেসেজ', 'Rewrite with Gemini')}
              </button>

              <div className="flex items-center gap-2">
                {fu.status === 'pending' && (
                  <button
                    type="button"
                    onClick={() => onSave({ ...fu, status: 'sent' })}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#0b57d0] text-white text-xs font-medium hover:bg-[#0842a0]"
                  >
                    <Send className="w-3.5 h-3.5" />
                    {t(lang, 'পাঠিয়ে দিন', 'Mark Sent')}
                  </button>
                )}
                {fu.status === 'sent' && (
                  <button
                    type="button"
                    onClick={() => onSave({ ...fu, status: 'converted' })}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#146c2e] text-white text-xs font-medium"
                  >
                    <Check className="w-3.5 h-3.5" />
                    {t(lang, 'অর্ডারে রূপান্তরিত', 'Converted')}
                  </button>
                )}
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
