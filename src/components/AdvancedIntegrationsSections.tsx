import { useState } from 'react';
import {
  Activity,
  ArrowRight,
  Bell,
  CheckCircle2,
  CreditCard,
  PhoneCall,
  Send,
  Truck,
  Webhook,
} from 'lucide-react';
import type { LanguageCode, NavTab, WorkspaceProfile } from '../types';
import { t } from '../lib/i18n';
import { apiFetch } from '../lib/apiClient';

interface AdvancedIntegrationsSectionsProps {
  lang: LanguageCode;
  workspace: WorkspaceProfile;
  widgetKey: string;
  onUpdateWorkspace: (patch: Partial<WorkspaceProfile>) => Promise<void>;
  onNavigate?: (tab: NavTab) => void;
  onNotice: (msg: string) => void;
}

const CAPI_EVENT_OPTIONS = ['Purchase', 'Lead', 'ViewContent', 'InitiateCheckout'];
const WEBHOOK_EVENT_OPTIONS = [
  { id: 'order.created', labelEn: 'Order Created', labelBn: 'নতুন অর্ডার' },
  { id: 'order.confirmed', labelEn: 'Order Confirmed', labelBn: 'অর্ডার কনফার্ম' },
  { id: 'lead.captured', labelEn: 'Lead Captured', labelBn: 'নতুন লিড' },
  { id: 'handoff.requested', labelEn: 'Human Handoff', labelBn: 'হিউম্যান হ্যান্ডঅফ' },
];

export function AdvancedIntegrationsSections({
  lang,
  workspace,
  widgetKey,
  onUpdateWorkspace,
  onNavigate,
  onNotice,
}: AdvancedIntegrationsSectionsProps) {
  // Feature #3: Meta Pixel & CAPI
  const [pixelId, setPixelId] = useState(workspace.metaPixelId || '');
  const [capiToken, setCapiToken] = useState('');
  const [capiEnabled, setCapiEnabled] = useState(Boolean(workspace.metaCapiEnabled));
  const [capiEvents, setCapiEvents] = useState<string[]>(
    (workspace.metaCapiEvents || 'Purchase,Lead')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
  );
  const [capiResult, setCapiResult] = useState<{ ok: boolean; msg: string } | null>(null);
  const [capiBusy, setCapiBusy] = useState(false);

  // Feature #14: Outbound Webhook (Zapier / Make / n8n)
  const [webhookUrl, setWebhookUrl] = useState(workspace.outboundWebhookUrl || '');
  const [webhookSecret, setWebhookSecret] = useState('');
  const [webhookEnabled, setWebhookEnabled] = useState(Boolean(workspace.outboundWebhookEnabled));
  const [webhookEvents, setWebhookEvents] = useState<string[]>(
    (workspace.outboundWebhookEvents || 'order.created,order.confirmed,lead.captured')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
  );
  const [webhookResult, setWebhookResult] = useState<{ ok: boolean; msg: string } | null>(null);
  const [webhookBusy, setWebhookBusy] = useState(false);

  const toggleInList = (list: string[], value: string, setter: (next: string[]) => void) => {
    setter(list.includes(value) ? list.filter((x) => x !== value) : [...list, value]);
  };

  const handleSaveCapi = async () => {
    setCapiBusy(true);
    setCapiResult(null);
    try {
      const resp = await apiFetch('/api/integrations/meta-capi/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          widgetKey,
          pixelId: pixelId.trim(),
          accessToken: capiToken.trim() || undefined,
          events: capiEvents,
          enabled: capiEnabled,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Could not save Pixel/CAPI config.');
      await onUpdateWorkspace({
        metaPixelId: pixelId.trim(),
        metaCapiEnabled: capiEnabled,
        metaCapiEvents: capiEvents.join(','),
      });
      setCapiToken('');
      setCapiResult({
        ok: true,
        msg: data.secretConfigured
          ? t(lang, 'Pixel ও লাইভ CAPI টোকেন সার্ভারে সংরক্ষিত হয়েছে।', 'Pixel & live CAPI token saved on server.')
          : t(lang, 'Pixel সেটিংস সেভ হয়েছে (লাইভ পাঠাতে সার্ভার টোকেন যোগ করুন)।', 'Pixel settings saved (add server token to send live).'),
      });
      onNotice(t(lang, 'Meta Pixel & CAPI সেটিংস আপডেট হয়েছে।', 'Meta Pixel & CAPI settings updated.'));
    } catch (err) {
      setCapiResult({ ok: false, msg: err instanceof Error ? err.message : String(err) });
    } finally {
      setCapiBusy(false);
    }
  };

  const handleTestCapi = async () => {
    setCapiBusy(true);
    setCapiResult(null);
    try {
      const resp = await apiFetch('/api/integrations/meta-capi/test-event', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          widgetKey,
          pixelId: pixelId.trim(),
          eventName: capiEvents[0] || 'Purchase',
          testValueBdt: 1450,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Test event failed.');
      setCapiResult({
        ok: true,
        msg:
          data.mode === 'live'
            ? t(lang, `লাইভ ${capiEvents[0] || 'Purchase'} ইভেন্ট Meta Events Manager-এ পাঠানো হয়েছে!`, `Live event transmitted (${data.eventsReceived} received).`)
            : t(lang, 'SHA-256 হ্যাশসহ CAPI ইভেন্ট পেলোড যাচাই হয়েছে (Sandbox)।', 'CAPI payload validated with SHA-256 hash (Sandbox).'),
      });
    } catch (err) {
      setCapiResult({ ok: false, msg: err instanceof Error ? err.message : String(err) });
    } finally {
      setCapiBusy(false);
    }
  };

  const handleSaveWebhook = async () => {
    setWebhookBusy(true);
    setWebhookResult(null);
    try {
      const resp = await apiFetch('/api/integrations/outbound-webhook/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          widgetKey,
          url: webhookUrl.trim(),
          secret: webhookSecret.trim() || undefined,
          events: webhookEvents,
          enabled: webhookEnabled,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Could not save webhook config.');
      await onUpdateWorkspace({
        outboundWebhookUrl: webhookUrl.trim(),
        outboundWebhookEnabled: webhookEnabled,
        outboundWebhookEvents: webhookEvents.join(','),
      });
      setWebhookSecret('');
      setWebhookResult({
        ok: true,
        msg: t(
          lang,
          `ওয়েবহুক সেভ হয়েছে${data.secretConfigured ? ' (HMAC সাইন চালু)' : ''}।`,
          `Outbound webhook saved${data.secretConfigured ? ' (HMAC signing active)' : ''}.`
        ),
      });
    } catch (err) {
      setWebhookResult({ ok: false, msg: err instanceof Error ? err.message : String(err) });
    } finally {
      setWebhookBusy(false);
    }
  };

  const handleTestWebhook = async () => {
    setWebhookBusy(true);
    setWebhookResult(null);
    try {
      const resp = await apiFetch('/api/integrations/outbound-webhook/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          widgetKey,
          url: webhookUrl.trim(),
          event: webhookEvents[0] || 'order.created',
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Webhook delivery failed.');
      setWebhookResult({
        ok: Boolean(data.ok),
        msg: `${data.message} (${data.latencyMs}ms${data.signed ? ' · HMAC' : ''})`,
      });
    } catch (err) {
      setWebhookResult({ ok: false, msg: err instanceof Error ? err.message : String(err) });
    } finally {
      setWebhookBusy(false);
    }
  };

  const hubItems: Array<{
    titleEn: string;
    titleBn: string;
    statusEn: string;
    statusBn: string;
    ready: boolean;
    tab: NavTab;
    icon: typeof Truck;
  }> = [
    {
      titleEn: 'Steadfast · Pathao · RedX',
      titleBn: 'Steadfast · Pathao · RedX',
      statusEn: 'Ready for booking',
      statusBn: 'বুকিংয়ের জন্য প্রস্তুত',
      ready: true,
      tab: 'orders',
      icon: Truck,
    },
    {
      titleEn: 'bKash & Nagad Payments',
      titleBn: 'bKash ও Nagad পেমেন্ট',
      statusEn: workspace.bkashTestMode === false || workspace.nagadTestMode === false ? 'Live mode' : 'Sandbox mode',
      statusBn: workspace.bkashTestMode === false || workspace.nagadTestMode === false ? 'লাইভ মোড' : 'টেস্ট মোড',
      ready: true,
      tab: 'accounting',
      icon: CreditCard,
    },
    {
      titleEn: 'MuthoFun Voice & BDBulkSMS',
      titleBn: 'MuthoFun ভয়েস ও BDBulkSMS',
      statusEn: workspace.autoCallEnabled ? 'Auto-call enabled' : 'Manual / Ready',
      statusBn: workspace.autoCallEnabled ? 'অটো-কল চালু' : 'ম্যানুয়াল / প্রস্তুত',
      ready: Boolean(workspace.autoCallEnabled),
      tab: 'call_logs',
      icon: PhoneCall,
    },
    {
      titleEn: 'Fraud Alerts & Notifications',
      titleBn: 'ফ্রড অ্যালার্ট ও নোটিফিকেশন',
      statusEn: workspace.soundAlertsEnabled !== false ? 'Alerts active' : 'Muted',
      statusBn: workspace.soundAlertsEnabled !== false ? 'অ্যালার্ট চালু' : 'মিউট',
      ready: workspace.soundAlertsEnabled !== false,
      tab: 'notifications',
      icon: Bell,
    },
  ];

  return (
    <div className="space-y-6">
      {/* Feature #3: Facebook Pixel & Conversions API (CAPI) */}
      <section className="bg-white rounded-3xl border border-[#e0e3e7] p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-[18px] font-semibold text-[#1f1f1f] flex items-center gap-2">
              <Activity className="w-4 h-4 text-[#0b57d0]" />
              {t(lang, 'Facebook Pixel ও Conversions API (CAPI)', 'Facebook Pixel & Conversions API (CAPI)')}
            </h3>
            <p className="text-xs text-[#444746] mt-0.5">
              {t(
                lang,
                'চ্যাট বা উইজেট থেকে অর্ডার কনফার্ম হলে সরাসরি Meta Ads-এ Purchase ও Lead ইভেন্ট পাঠান।',
                'Send server-side SHA-256 hashed Purchase and Lead events straight to Meta Events Manager.'
              )}
            </p>
          </div>
          <label className="inline-flex items-center gap-2 text-xs font-medium text-[#1f1f1f] cursor-pointer">
            <input
              type="checkbox"
              checked={capiEnabled}
              onChange={(e) => setCapiEnabled(e.target.checked)}
              className="w-4 h-4 accent-[#0b57d0]"
            />
            {t(lang, 'CAPI চালু', 'Enable CAPI')}
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="block space-y-1">
            <span className="text-xs font-medium text-[#444746]">Meta Pixel ID</span>
            <input
              value={pixelId}
              onChange={(e) => setPixelId(e.target.value)}
              placeholder="e.g., 948271645012345"
              className="w-full px-3.5 py-2 rounded-xl border border-[#c4c7c5] text-xs font-mono"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-xs font-medium text-[#444746]">
              {t(lang, 'CAPI Access Token (সার্ভারেই থাকবে)', 'CAPI Access Token (Server-only)')}
            </span>
            <input
              type="password"
              value={capiToken}
              onChange={(e) => setCapiToken(e.target.value)}
              placeholder="EAA..."
              className="w-full px-3.5 py-2 rounded-xl border border-[#c4c7c5] text-xs font-mono"
            />
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[11px] font-semibold text-[#5f6368]">
            {t(lang, 'ইভেন্টসমূহ:', 'Events:')}
          </span>
          {CAPI_EVENT_OPTIONS.map((ev) => (
            <label
              key={ev}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#f3f6fc] border border-[#e0e3e7] text-xs cursor-pointer"
            >
              <input
                type="checkbox"
                checked={capiEvents.includes(ev)}
                onChange={() => toggleInList(capiEvents, ev, setCapiEvents)}
                className="accent-[#0b57d0]"
              />
              {ev}
            </label>
          ))}
        </div>

        {capiResult && (
          <div
            className={`px-3.5 py-2 rounded-xl text-xs ${
              capiResult.ok ? 'bg-[#e6f4ea] text-[#137333]' : 'bg-[#f9dedc] text-[#b3261e]'
            }`}
          >
            {capiResult.msg}
          </div>
        )}

        <div className="flex flex-wrap justify-end gap-2">
          <button
            type="button"
            disabled={capiBusy}
            onClick={() => void handleTestCapi()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full border border-[#c4c7c5] text-xs font-medium text-[#1f1f1f] hover:bg-[#f3f6fc] disabled:opacity-50"
          >
            <Send className="w-3.5 h-3.5 text-[#0b57d0]" />
            {t(lang, 'টেস্ট ইভেন্ট পাঠান', 'Send Test Event')}
          </button>
          <button
            type="button"
            disabled={capiBusy}
            onClick={() => void handleSaveCapi()}
            className="px-5 py-2 rounded-full bg-[#0b57d0] hover:bg-[#0842a0] text-white text-xs font-medium disabled:opacity-50"
          >
            {t(lang, 'Pixel সেভ করুন', 'Save Pixel & CAPI')}
          </button>
        </div>
      </section>

      {/* Feature #13: Courier, Payment & Notification Hub */}
      <section className="bg-white rounded-3xl border border-[#e0e3e7] p-5 sm:p-6 space-y-4">
        <div>
          <h3 className="text-[18px] font-semibold text-[#1f1f1f]">
            {t(lang, 'কুরিয়ার, পেমেন্ট ও নোটিফিকেশন হাব', 'Courier, Payment & Alert Hub')}
          </h3>
          <p className="text-xs text-[#444746] mt-0.5">
            {t(
              lang,
              'এক নজরে কুরিয়ার, bKash/Nagad, ভয়েস/SMS ও অ্যালার্ট স্ট্যাটাস দেখে সরাসরি সংশ্লিষ্ট মডিউলে যান।',
              'Monitor connected courier, payment, voice/SMS, and alert gateways with one-click shortcuts.'
            )}
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {hubItems.map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.titleEn}
                className="p-4 rounded-2xl bg-[#f8f9fa] border border-[#e0e3e7] flex flex-col justify-between gap-3"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="w-8 h-8 rounded-xl bg-white border border-[#e0e3e7] flex items-center justify-center text-[#0b57d0]">
                      <Icon className="w-4 h-4" />
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                        item.ready ? 'bg-[#e6f4ea] text-[#137333]' : 'bg-[#fef7e0] text-[#b06000]'
                      }`}
                    >
                      <CheckCircle2 className="w-3 h-3" />
                      {lang === 'bn' ? item.statusBn : item.statusEn}
                    </span>
                  </div>
                  <p className="text-xs font-semibold text-[#1f1f1f]">
                    {lang === 'bn' ? item.titleBn : item.titleEn}
                  </p>
                </div>
                {onNavigate && (
                  <button
                    type="button"
                    onClick={() => onNavigate(item.tab)}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[#0b57d0] hover:underline self-start"
                  >
                    {t(lang, 'মডিউল খুলুন', 'Manage')}
                    <ArrowRight className="w-3 h-3" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Feature #14: Outbound Webhook / Zapier / Make / n8n Connector */}
      <section className="bg-white rounded-3xl border border-[#e0e3e7] p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-[18px] font-semibold text-[#1f1f1f] flex items-center gap-2">
              <Webhook className="w-4 h-4 text-[#0b57d0]" />
              {t(lang, 'আউটবাউন্ড ওয়েবহুক (Zapier / Make / n8n / ERP)', 'Outbound Webhooks (Zapier / Make / n8n)')}
            </h3>
            <p className="text-xs text-[#444746] mt-0.5">
              {t(
                lang,
                'নতুন অর্ডার, লিড বা হ্যান্ডঅফ তৈরি হলে আপনার নিজের CRM বা অটোমেশন ফ্লো-তে JSON পেলোড পাঠান।',
                'Push HMAC-signed JSON events straight to Zapier, Make, n8n, or your internal ERP.'
              )}
            </p>
          </div>
          <label className="inline-flex items-center gap-2 text-xs font-medium text-[#1f1f1f] cursor-pointer">
            <input
              type="checkbox"
              checked={webhookEnabled}
              onChange={(e) => setWebhookEnabled(e.target.checked)}
              className="w-4 h-4 accent-[#0b57d0]"
            />
            {t(lang, 'ওয়েবহুক চালু', 'Enable')}
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="block space-y-1">
            <span className="text-xs font-medium text-[#444746]">Target HTTPS Webhook URL</span>
            <input
              value={webhookUrl}
              onChange={(e) => setWebhookUrl(e.target.value)}
              placeholder="https://hooks.zapier.com/hooks/catch/..."
              className="w-full px-3.5 py-2 rounded-xl border border-[#c4c7c5] text-xs font-mono"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-xs font-medium text-[#444746]">
              {t(lang, 'HMAC Signing Secret (ঐচ্ছিক, সার্ভারে থাকবে)', 'HMAC Signing Secret (Optional, server-only)')}
            </span>
            <input
              type="password"
              value={webhookSecret}
              onChange={(e) => setWebhookSecret(e.target.value)}
              placeholder="whsec_..."
              className="w-full px-3.5 py-2 rounded-xl border border-[#c4c7c5] text-xs font-mono"
            />
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {WEBHOOK_EVENT_OPTIONS.map((ev) => (
            <label
              key={ev.id}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#f3f6fc] border border-[#e0e3e7] text-xs cursor-pointer"
            >
              <input
                type="checkbox"
                checked={webhookEvents.includes(ev.id)}
                onChange={() => toggleInList(webhookEvents, ev.id, setWebhookEvents)}
                className="accent-[#0b57d0]"
              />
              {lang === 'bn' ? ev.labelBn : ev.labelEn}
            </label>
          ))}
        </div>

        {webhookResult && (
          <div
            className={`px-3.5 py-2 rounded-xl text-xs ${
              webhookResult.ok ? 'bg-[#e6f4ea] text-[#137333]' : 'bg-[#f9dedc] text-[#b3261e]'
            }`}
          >
            {webhookResult.msg}
          </div>
        )}

        <div className="flex flex-wrap justify-end gap-2">
          <button
            type="button"
            disabled={webhookBusy || !webhookUrl.trim()}
            onClick={() => void handleTestWebhook()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full border border-[#c4c7c5] text-xs font-medium text-[#1f1f1f] hover:bg-[#f3f6fc] disabled:opacity-50"
          >
            <Send className="w-3.5 h-3.5 text-[#0b57d0]" />
            {t(lang, 'টেস্ট পেলোড পাঠান', 'Send Test Payload')}
          </button>
          <button
            type="button"
            disabled={webhookBusy}
            onClick={() => void handleSaveWebhook()}
            className="px-5 py-2 rounded-full bg-[#0b57d0] hover:bg-[#0842a0] text-white text-xs font-medium disabled:opacity-50"
          >
            {t(lang, 'ওয়েবহুক সেভ করুন', 'Save Webhook')}
          </button>
        </div>
      </section>
    </div>
  );
}
