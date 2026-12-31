import React, { useMemo, useState } from 'react';
import {
  ClipboardList,
  LifeBuoy,
  Send,
  ShieldCheck,
} from 'lucide-react';
import type {
  AuditLogEntry,
  LanguageCode,
  SupportTicket,
} from '../types';
import { t } from '../lib/i18n';

interface SupportAuditViewProps {
  lang: LanguageCode;
  auditLogs: AuditLogEntry[];
  tickets: SupportTicket[];
  ownerId: string;
  onCreateTicket: (input: {
    subject: string;
    category: SupportTicket['category'];
    priority: SupportTicket['priority'];
    initialMessage: string;
  }) => Promise<SupportTicket>;
  onReplyTicket: (
    ticketId: string,
    message: string,
    nextStatus?: SupportTicket['status']
  ) => Promise<void>;
}

export function SupportAuditView({
  lang,
  auditLogs,
  tickets,
  ownerId,
  onCreateTicket,
  onReplyTicket,
}: SupportAuditViewProps) {
  const [subTab, setSubTab] = useState<'tickets' | 'audit'>('tickets');
  const [subject, setSubject] = useState('');
  const [category, setCategory] = useState<SupportTicket['category']>('courier');
  const [priority, setPriority] = useState<SupportTicket['priority']>('medium');
  const [initialMessage, setInitialMessage] = useState('');
  const [creating, setCreating] = useState(false);

  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [auditFilter, setAuditFilter] = useState<string>('all');

  const shopTickets = useMemo(() => {
    const owned = tickets.filter((tk) => tk.ownerId === ownerId || tk.ownerId === 'sandbox_shop_1');
    return owned.length > 0 ? owned : tickets;
  }, [ownerId, tickets]);

  const filteredAudit = useMemo(
    () =>
      auditLogs.filter((log) =>
        auditFilter === 'all' ? true : log.targetType === auditFilter
      ),
    [auditFilter, auditLogs]
  );

  const handleOpenTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subject.trim() || !initialMessage.trim() || creating) return;
    setCreating(true);
    try {
      await onCreateTicket({
        subject: subject.trim(),
        category,
        priority,
        initialMessage: initialMessage.trim(),
      });
      setSubject('');
      setInitialMessage('');
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-[20px] font-semibold text-[#1f1f1f] flex items-center gap-2">
            <LifeBuoy className="w-5 h-5 text-[#0b57d0]" />
            {t(lang, 'সাপোর্ট টিকিট ডেস্ক ও অ্যাক্টিভিটি অডিট', 'Support Ticket Desk & Audit Trail')}
          </h2>
          <p className="text-xs text-[#5f6368] mt-0.5">
            {t(
              lang,
              'প্ল্যাটফর্ম সুপার অ্যাডমিনের কাছে সাপোর্ট টিকিট খুলুন এবং শপের প্রতিটি প্রশাসনিক পরিবর্তন পর্যবেক্ষণ করুন।',
              'Raise priority support tickets with Platform Super Admin and review immutable shop activity logs.'
            )}
          </p>
        </div>

        <div className="inline-flex items-center p-1 rounded-full bg-[#eef2f8] border border-[#e0e3e7]">
          <button
            type="button"
            onClick={() => setSubTab('tickets')}
            className={`px-4 py-1.5 rounded-full text-xs font-medium transition-colors ${
              subTab === 'tickets' ? 'bg-white text-[#0b57d0] shadow-xs' : 'text-[#444746]'
            }`}
          >
            {t(lang, 'সাপোর্ট টিকিট', 'Support Tickets')} ({shopTickets.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('audit')}
            className={`px-4 py-1.5 rounded-full text-xs font-medium transition-colors ${
              subTab === 'audit' ? 'bg-white text-[#0b57d0] shadow-xs' : 'text-[#444746]'
            }`}
          >
            {t(lang, 'অ্যাক্টিভিটি অডিট লগ', 'Activity Audit Trail')} ({auditLogs.length})
          </button>
        </div>
      </div>

      {subTab === 'tickets' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={(e) => void handleOpenTicket(e)}
            className="lg:col-span-4 bg-white border border-[#e0e3e7] rounded-3xl p-6 space-y-4 self-start"
          >
            <h3 className="text-base font-semibold text-[#1f1f1f]">
              {t(lang, 'নতুন সাপোর্ট টিকিট খুলুন', 'Open Support Ticket')}
            </h3>

            <label className="block space-y-1">
              <span className="text-xs font-medium text-[#444746]">{t(lang, 'বিষয়', 'Subject')}</span>
              <input
                required
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder={t(lang, 'যেমন: Steadfast API বা বিলিং সহায়তা', 'e.g., Steadfast webhook or VAT invoice query')}
                className="w-full px-3.5 py-2 rounded-xl border border-[#c4c7c5] text-sm"
              />
            </label>

            <div className="grid grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="text-xs font-medium text-[#444746]">{t(lang, 'বিভাগ', 'Category')}</span>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as SupportTicket['category'])}
                  className="w-full px-3 py-2 rounded-xl border border-[#c4c7c5] text-sm bg-white"
                >
                  <option value="courier">Courier</option>
                  <option value="billing">Billing / VAT</option>
                  <option value="gateway">SMS / Voice</option>
                  <option value="ai_agent">AI Agent</option>
                  <option value="other">Other</option>
                </select>
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-[#444746]">{t(lang, 'অগ্রাধিকার', 'Priority')}</span>
                <select
                  value={priority}
                  onChange={(e) => setPriority(e.target.value as SupportTicket['priority'])}
                  className="w-full px-3 py-2 rounded-xl border border-[#c4c7c5] text-sm bg-white"
                >
                  <option value="low">Low</option>
                  <option value="medium">Medium</option>
                  <option value="high">High</option>
                </select>
              </label>
            </div>

            <label className="block space-y-1">
              <span className="text-xs font-medium text-[#444746]">{t(lang, 'বিস্তারিত বার্তা', 'Details')}</span>
              <textarea
                required
                rows={4}
                value={initialMessage}
                onChange={(e) => setInitialMessage(e.target.value)}
                placeholder={t(lang, 'আপনার সমস্যার বিস্তারিত লিখুন...', 'Describe the issue or request...')}
                className="w-full px-3.5 py-2 rounded-xl border border-[#c4c7c5] text-xs"
              />
            </label>

            <button
              type="submit"
              disabled={creating}
              className="w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-full bg-[#0b57d0] text-white text-sm font-medium hover:bg-[#0842a0] disabled:opacity-50"
            >
              <Send className="w-4 h-4" />
              {creating ? t(lang, 'পাঠানো হচ্ছে...', 'Submitting...') : t(lang, 'টিকিট সাবমিট করুন', 'Submit Ticket')}
            </button>
          </form>

          <div className="lg:col-span-8 space-y-4">
            {shopTickets.length === 0 ? (
              <div className="bg-white border border-[#e0e3e7] rounded-3xl p-8 text-center text-sm text-[#5f6368]">
                {t(lang, 'এখনও কোনো সাপোর্ট টিকিট নেই।', 'No support tickets opened yet.')}
              </div>
            ) : (
              shopTickets.map((ticket) => (
                <article
                  key={ticket.id}
                  className="bg-white border border-[#e0e3e7] rounded-3xl p-5 space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[#eef0f2] pb-3">
                    <div>
                      <p className="font-semibold text-sm text-[#1f1f1f]">{ticket.subject}</p>
                      <p className="text-xs text-[#5f6368] mt-0.5 font-mono">
                        #{ticket.id} · {ticket.category.toUpperCase()} · Priority {ticket.priority.toUpperCase()}
                      </p>
                    </div>
                    <span
                      className={`text-xs font-semibold uppercase font-mono ${
                        ticket.status === 'resolved'
                          ? 'text-[#146c2e]'
                          : ticket.status === 'in_progress'
                            ? 'text-[#0b57d0]'
                            : 'text-[#8f4e00]'
                      }`}
                    >
                      {ticket.status.replace('_', ' ')}
                    </span>
                  </div>

                  <div className="space-y-2">
                    {ticket.replies.map((rep) => (
                      <div
                        key={rep.id}
                        className={`p-3 rounded-2xl text-xs ${
                          rep.senderRole === 'super_admin'
                            ? 'bg-[#eef2f8] text-[#041e49]'
                            : 'bg-[#f8f9fa] text-[#1f1f1f]'
                        }`}
                      >
                        <div className="flex items-center justify-between text-[11px] font-mono text-[#5f6368] mb-1">
                          <span className="inline-flex items-center gap-1 font-semibold">
                            {rep.senderRole === 'super_admin' && <ShieldCheck className="w-3.5 h-3.5 text-[#0b57d0]" />}
                            {rep.senderRole === 'super_admin' ? 'Platform Super Admin' : rep.senderEmail}
                          </span>
                          <span>{new Date(rep.createdAt).toLocaleString()}</span>
                        </div>
                        <p>{rep.message}</p>
                      </div>
                    ))}
                  </div>

                  {ticket.status !== 'resolved' && (
                    <div className="flex gap-2 pt-1">
                      <input
                        value={replyDrafts[ticket.id] || ''}
                        onChange={(e) =>
                          setReplyDrafts((prev) => ({ ...prev, [ticket.id]: e.target.value }))
                        }
                        placeholder={t(lang, 'উত্তর লিখুন...', 'Write a follow-up message...')}
                        className="flex-1 px-3.5 py-2 rounded-full border border-[#c4c7c5] text-xs"
                      />
                      <button
                        type="button"
                        disabled={!(replyDrafts[ticket.id] || '').trim()}
                        onClick={async () => {
                          const msg = (replyDrafts[ticket.id] || '').trim();
                          if (!msg) return;
                          await onReplyTicket(ticket.id, msg);
                          setReplyDrafts((prev) => ({ ...prev, [ticket.id]: '' }));
                        }}
                        className="px-4 py-2 rounded-full bg-[#0b57d0] text-white text-xs font-medium disabled:opacity-50"
                      >
                        {t(lang, 'পাঠান', 'Reply')}
                      </button>
                    </div>
                  )}
                </article>
              ))
            )}
          </div>
        </div>
      ) : (
        <section className="bg-white border border-[#e0e3e7] rounded-3xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-base font-semibold text-[#1f1f1f] flex items-center gap-2">
              <ClipboardList className="w-4 h-4 text-[#0b57d0]" />
              {t(lang, 'অপরিবর্তনীয় অডিট ট্রেইল', 'Immutable Audit Log')}
            </h3>
            <select
              value={auditFilter}
              onChange={(e) => setAuditFilter(e.target.value)}
              className="px-3.5 py-1.5 rounded-full border border-[#c4c7c5] text-xs bg-white"
            >
              <option value="all">{t(lang, 'সব ইভেন্ট', 'All Categories')}</option>
              <option value="order">Orders & COD</option>
              <option value="product">Products</option>
              <option value="comment_trigger">Comment Triggers</option>
              <option value="settings">Scripts & Settings</option>
              <option value="billing">Billing & Invoices</option>
              <option value="blacklist">Fraud Network</option>
              <option value="ticket">Support Tickets</option>
            </select>
          </div>

          {filteredAudit.length === 0 ? (
            <p className="text-xs text-[#5f6368] py-4">
              {t(lang, 'এই ক্যাটাগরিতে কোনো অডিট রেকর্ড নেই।', 'No audit events recorded for this category.')}
            </p>
          ) : (
            <div className="divide-y divide-[#eef0f2] border border-[#e0e3e7] rounded-2xl overflow-hidden text-xs">
              {filteredAudit.slice(0, 60).map((log) => (
                <div
                  key={log.id}
                  className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <p className="font-medium text-[#1f1f1f]">
                      <span className="font-mono text-[11px] uppercase text-[#0b57d0] mr-2">
                        {log.action}
                      </span>{' '}
                      {log.summary}
                    </p>
                    <p className="text-[11px] text-[#5f6368] mt-0.5 font-mono">
                      {log.actorEmail} · {log.targetType}
                    </p>
                  </div>
                  <span className="text-[11px] font-mono tabular-nums text-[#5f6368] shrink-0">
                    {new Date(log.createdAt).toLocaleString()}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
