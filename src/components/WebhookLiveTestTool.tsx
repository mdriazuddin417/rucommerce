import React, { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Loader2,
  MessageCircle,
  MessageSquare,
  Play,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import type { LanguageCode } from '../types';
import { t } from '../lib/i18n';
import { apiFetch } from '../lib/apiClient';
import { buildUnifiedWebhookUrl, type ChannelIntegrationsMap, type SocialChannelId } from '../utils/channels';
import {
  evaluateChannelWebhookReadiness,
  formatWebhookTestSummary,
  type LiveWebhookTestEventType,
  type LiveWebhookTestResponse,
} from '../utils/webhookLiveTest';

interface WebhookLiveTestToolProps {
  lang: LanguageCode;
  widgetKey: string;
  channels?: ChannelIntegrationsMap;
  metaAppSecretConfigured?: boolean;
  serverSecretActive?: Partial<Record<SocialChannelId, boolean>>;
  syncedProducts: number;
  onRefreshEvents: () => Promise<void>;
  onSyncPendingWebhooks?: (explicitKey?: string) => Promise<number>;
}

const DEFAULT_MESSAGES: Record<LiveWebhookTestEventType, { bn: string; en: string }> = {
  facebook_comment: {
    bn: 'এই প্রোডাক্টটির দাম কত? M সাইজ স্টকে আছে কি?',
    en: 'Price please? Is size M currently in stock?',
  },
  messenger_dm: {
    bn: 'হ্যালো, আমি একটি প্রোডাক্ট অর্ডার করতে চাই। ঢাকার ভেতরে ডেলিভারি চার্জ কত?',
    en: 'Hello, I would like to place an order. What is the delivery charge inside Dhaka?',
  },
  whatsapp_dm: {
    bn: 'হ্যালো, কিনবোই শপের প্রোডাক্ট লিস্ট ও দাম দেবেন?',
    en: 'Hi, can you share your product list and prices?',
  },
};

export function WebhookLiveTestTool({
  lang,
  widgetKey,
  channels,
  metaAppSecretConfigured,
  serverSecretActive,
  syncedProducts,
  onRefreshEvents,
  onSyncPendingWebhooks,
}: WebhookLiveTestToolProps) {
  const [eventType, setEventType] = useState<LiveWebhookTestEventType>('facebook_comment');
  const [senderName, setSenderName] = useState('Rahim Ahmed');
  const [message, setMessage] = useState(DEFAULT_MESSAGES.facebook_comment[lang]);
  const [running, setRunning] = useState(false);
  const [checking, setChecking] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<LiveWebhookTestResponse | null>(null);
  const [inboxSyncedCount, setInboxSyncedCount] = useState<number | null>(null);

  const unifiedUrl = useMemo(() => {
    const origin = typeof window !== 'undefined' ? window.location.origin : 'https://rucommerce.ai.studio';
    return buildUnifiedWebhookUrl(origin);
  }, []);

  const readinessItems = useMemo(
    () =>
      evaluateChannelWebhookReadiness({
        channels,
        eventType,
        metaAppSecretConfigured,
        serverSecretActive,
        syncedProducts,
      }),
    [channels, eventType, metaAppSecretConfigured, serverSecretActive, syncedProducts]
  );

  const handleSelectType = (next: LiveWebhookTestEventType) => {
    setEventType(next);
    setMessage(DEFAULT_MESSAGES[next][lang]);
    setResult(null);
    setError(null);
    setInboxSyncedCount(null);
  };

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(unifiedUrl);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 1800);
    } catch {
      // Ignore clipboard permission errors
    }
  };

  const handleCheckStatus = async () => {
    setChecking(true);
    setError(null);
    try {
      await onRefreshEvents();
      if (onSyncPendingWebhooks) {
        const count = await onSyncPendingWebhooks(widgetKey);
        if (count > 0) setInboxSyncedCount(count);
      }
    } finally {
      setChecking(false);
    }
  };

  const handleRunTest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!message.trim() || running) return;
    setRunning(true);
    setError(null);
    setResult(null);
    setInboxSyncedCount(null);
    try {
      const resp = await apiFetch('/api/integrations/channels/live-webhook-test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          widgetKey,
          eventType,
          senderName: senderName.trim() || 'Test Customer',
          message: message.trim(),
        }),
      });
      const data = (await resp.json()) as LiveWebhookTestResponse;
      if (!resp.ok) {
        setError(data.error || t(lang, 'ওয়েবহুক টেস্ট চালানো যায়নি।', 'Webhook test failed to run.'));
        return;
      }
      setResult(data);
      if (onSyncPendingWebhooks) {
        const synced = await onSyncPendingWebhooks(widgetKey);
        setInboxSyncedCount(synced);
      }
      await onRefreshEvents();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setRunning(false);
    }
  };

  const renderStatusIcon = (status: 'ok' | 'warn' | 'error') => {
    if (status === 'ok') return <CheckCircle2 className="w-4 h-4 text-[#137333] shrink-0" />;
    if (status === 'warn') return <AlertTriangle className="w-4 h-4 text-[#b06000] shrink-0" />;
    return <XCircle className="w-4 h-4 text-[#b3261e] shrink-0" />;
  };

  const hasResultIssue = Boolean(result?.steps.some((s) => s.status === 'error'));
  const hasResultWarn = Boolean(result?.steps.some((s) => s.status === 'warn'));

  return (
    <section
      id="webhook-live-tester"
      className="rounded-2xl border border-[#d3e3fd] bg-[#f8fbff] p-4 sm:p-5 space-y-4"
    >
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="space-y-1">
          <h4 className="text-sm sm:text-[15px] font-semibold text-[#1f1f1f] flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#0b57d0] shrink-0" />
            <span>
              {t(
                lang,
                'Facebook, Messenger ও WhatsApp লাইভ ওয়েবহুক টেস্ট টুল',
                'Facebook, Messenger & WhatsApp Live Webhook Test Tool'
              )}
            </span>
          </h4>
          <p className="text-xs text-[#444746]">
            {t(
              lang,
              'Meta পেলোড পার্স, Page / Phone ID রাউটিং, AI রিপ্লাই, ইনবক্স সিঙ্ক কিউ ও সার্ভার টোকেন প্রস্তুতি এক ক্লিকে যাচাই করুন।',
              'Verify Meta payload parsing, Page / Phone ID routing, AI reply generation, Inbox sync queue, and live server token readiness in one click.'
            )}
          </p>
        </div>

        <button
          type="button"
          onClick={handleCopyUrl}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white border border-[#c4c7c5] hover:bg-[#eef2f8] text-[11px] font-mono text-[#1f1f1f] self-start lg:self-auto whitespace-nowrap"
        >
          {copiedUrl ? (
            <Check className="w-3.5 h-3.5 text-[#137333] shrink-0" />
          ) : (
            <Copy className="w-3.5 h-3.5 text-[#0b57d0] shrink-0" />
          )}
          <span className="truncate max-w-[240px] sm:max-w-none">{unifiedUrl}</span>
        </button>
      </div>

      {/* Mode Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          className="inline-flex flex-wrap items-center gap-1.5"
          role="tablist"
          aria-label={t(lang, 'টেস্ট ইভেন্টের ধরন', 'Webhook event type')}
        >
          <button
            type="button"
            role="tab"
            aria-selected={eventType === 'facebook_comment'}
            onClick={() => handleSelectType('facebook_comment')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium transition-colors whitespace-nowrap ${
              eventType === 'facebook_comment'
                ? 'bg-[#0b57d0] text-white'
                : 'bg-white border border-[#c4c7c5] text-[#444746] hover:bg-[#eef2f8]'
            }`}
          >
            <MessageCircle className="w-3.5 h-3.5" />
            {t(lang, 'Facebook Page কমেন্ট', 'Facebook Page Comment')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={eventType === 'messenger_dm'}
            onClick={() => handleSelectType('messenger_dm')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium transition-colors whitespace-nowrap ${
              eventType === 'messenger_dm'
                ? 'bg-[#0b57d0] text-white'
                : 'bg-white border border-[#c4c7c5] text-[#444746] hover:bg-[#eef2f8]'
            }`}
          >
            <MessageSquare className="w-3.5 h-3.5" />
            {t(lang, 'Messenger ইনবক্স DM', 'Messenger Inbox DM')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={eventType === 'whatsapp_dm'}
            onClick={() => handleSelectType('whatsapp_dm')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium transition-colors whitespace-nowrap ${
              eventType === 'whatsapp_dm'
                ? 'bg-[#137333] text-white'
                : 'bg-white border border-[#c4c7c5] text-[#444746] hover:bg-[#e6f4ea]'
            }`}
          >
            <MessageSquare className="w-3.5 h-3.5" />
            {t(lang, 'WhatsApp মেসেজ', 'WhatsApp DM')}
          </button>
        </div>

        <button
          type="button"
          disabled={checking}
          onClick={() => void handleCheckStatus()}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white border border-[#c4c7c5] hover:bg-[#eef2f8] text-xs font-medium text-[#1f1f1f] disabled:opacity-60 whitespace-nowrap"
        >
          <RefreshCw className={`w-3.5 h-3.5 text-[#0b57d0] ${checking ? 'animate-spin' : ''}`} />
          {t(lang, 'লাইভ স্ট্যাটাস চেক', 'Check Live Status')}
        </button>
      </div>

      {/* Live Readiness Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
        {readinessItems.map((item) => (
          <div
            key={item.id}
            className="flex items-start gap-2.5 rounded-2xl bg-white border border-[#e0e3e7] px-3.5 py-2.5"
          >
            <div className="mt-0.5">{renderStatusIcon(item.status)}</div>
            <div className="min-w-0">
              <p className="text-xs font-semibold text-[#1f1f1f] truncate">
                {lang === 'bn' ? item.labelBn : item.labelEn}
              </p>
              <p className="text-[11px] text-[#5f6368] break-words">
                {lang === 'bn' ? item.detailBn : item.detailEn}
              </p>
            </div>
          </div>
        ))}
      </div>

      {/* Test Event Runner */}
      <form onSubmit={(e) => void handleRunTest(e)} className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
        <input
          value={senderName}
          onChange={(e) => setSenderName(e.target.value)}
          placeholder={t(lang, 'কাস্টমারের নাম', 'Sender name')}
          aria-label={t(lang, 'কাস্টমারের নাম', 'Sender name')}
          className="md:col-span-3 px-3.5 py-2.5 rounded-full border border-[#c4c7c5] bg-white text-sm text-[#1f1f1f] focus:outline-none focus:border-[#0b57d0]"
        />
        <input
          required
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder={
            eventType === 'facebook_comment'
              ? t(lang, 'টেস্ট কমেন্ট লিখুন...', 'Enter a test Page comment...')
              : eventType === 'whatsapp_dm'
                ? t(lang, 'টেস্ট WhatsApp মেসেজ লিখুন...', 'Enter a test WhatsApp message...')
                : t(lang, 'টেস্ট Messenger মেসেজ লিখুন...', 'Enter a test Messenger DM...')
          }
          aria-label={t(lang, 'টেস্ট মেসেজ', 'Test message')}
          className="md:col-span-6 px-4 py-2.5 rounded-full border border-[#c4c7c5] bg-white text-sm text-[#1f1f1f] focus:outline-none focus:border-[#0b57d0]"
        />
        <button
          type="submit"
          disabled={running || !message.trim()}
          className="md:col-span-3 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-full bg-[#0b57d0] hover:bg-[#0842a0] text-white text-xs sm:text-sm font-medium disabled:opacity-60 whitespace-nowrap"
        >
          {running ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
          {running
            ? t(lang, 'যাচাই হচ্ছে...', 'Testing...')
            : t(lang, 'লাইভ টেস্ট চালান', 'Run Live Test')}
        </button>
      </form>

      {error && (
        <div
          role="alert"
          className="px-3.5 py-2.5 rounded-2xl border border-[#f2b8b5] bg-[#fceeee] text-[#8c1d18] text-xs"
        >
          {error}
        </div>
      )}

      {/* Step-by-Step Verification Trace */}
      {result && (
        <div className="space-y-3 pt-1">
          <div
            role="status"
            className={`px-3.5 py-2.5 rounded-2xl border text-xs font-medium flex flex-wrap items-center justify-between gap-2 ${
              hasResultIssue
                ? 'border-[#f2b8b5] bg-[#fceeee] text-[#8c1d18]'
                : hasResultWarn
                  ? 'border-[#f6d690] bg-[#fef7e0] text-[#8a5300]'
                  : 'border-[#b7dfc1] bg-[#e6f4ea] text-[#137333]'
            }`}
          >
            <span className="inline-flex items-center gap-1.5">
              <Activity className="w-3.5 h-3.5 shrink-0" />
              {formatWebhookTestSummary(result, lang)}
            </span>
            {inboxSyncedCount !== null && inboxSyncedCount > 0 && (
              <span className="font-semibold">
                {t(
                  lang,
                  `${inboxSyncedCount}টি ইভেন্ট ইনবক্সে সিঙ্ক হয়েছে`,
                  `Synced ${inboxSyncedCount} event(s) to Inbox`
                )}
              </span>
            )}
          </div>

          <div className="divide-y divide-[#eef0f2] rounded-2xl border border-[#e0e3e7] bg-white overflow-hidden">
            {result.steps.map((step) => (
              <div key={step.id} className="px-4 py-2.5 flex items-start gap-3 text-xs">
                <div className="mt-0.5">{renderStatusIcon(step.status)}</div>
                <div className="min-w-0 flex-1 flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                  <span className="font-semibold text-[#1f1f1f]">
                    {lang === 'bn' ? step.labelBn : step.labelEn}
                  </span>
                  <span className="text-[#5f6368] sm:text-right">
                    {lang === 'bn' ? step.detailBn : step.detailEn}
                  </span>
                </div>
              </div>
            ))}
          </div>

          {result.event && (
            <div className="rounded-2xl border border-[#e0e3e7] bg-white p-3.5 space-y-1 text-xs">
              <p className="text-[#5f6368]">
                <span className="font-semibold text-[#0b57d0] uppercase mr-1.5">
                  {result.event.channel === 'whatsapp'
                    ? 'WhatsApp DM'
                    : result.event.isComment
                      ? 'FB Comment'
                      : 'Messenger DM'}
                </span>
                <span className="font-medium text-[#1f1f1f]">{result.event.senderName}:</span>{' '}
                {result.event.incomingText}
              </p>
              <p className="text-[#1f1f1f] leading-relaxed">
                <span className="font-semibold text-[#137333] mr-1">AI:</span>
                {result.event.replyText}
              </p>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
