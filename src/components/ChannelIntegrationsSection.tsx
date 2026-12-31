import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Flag,
  ImagePlus,
  Instagram,
  MessageCircle,
  MessageSquare,
  Mic,
  RefreshCw,
  Send,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import type { KnowledgeEntry, LanguageCode, Product, WorkspaceProfile } from '../types';
import { t } from '../lib/i18n';
import { apiFetch } from '../lib/apiClient';
import { formatTaka } from '../utils/commerce';
import {
  buildUnifiedWebhookUrl,
  buildWebhookUrl,
  countConnectedChannels,
  createDefaultChannelConfig,
  generateVerifyToken,
  SOCIAL_CHANNEL_DEFINITIONS,
  validateChannelConnectInput,
  type ChannelIntegrationConfig,
  type ChannelIntegrationsMap,
  type ChannelMetaDefinition,
  type SocialChannelId,
} from '../utils/channels';
import { computeChannelHealth, isWithinOfficeHours } from '../utils/integrationsConfig';
import { WebhookLiveTestTool } from './WebhookLiveTestTool';

interface ChannelIntegrationsSectionProps {
  lang: LanguageCode;
  workspace: WorkspaceProfile;
  products: Product[];
  kb: KnowledgeEntry[];
  widgetKey: string;
  onUpdateWorkspace: (patch: Partial<WorkspaceProfile>) => Promise<void>;
  onSyncCatalog: (nextProducts?: Product[], nextKey?: string) => Promise<void>;
  onSyncPendingWebhooks?: (explicitKey?: string) => Promise<number>;
  onPushToInbox?: (input: {
    channel: 'messenger' | 'instagram' | 'whatsapp' | 'comment';
    customerName: string;
    incomingText: string;
    aiReply: string;
    needsHumanTransfer?: boolean;
  }) => Promise<void>;
  onSyncFacebookCatalog?: (opts?: { pageId?: string; catalogId?: string; demoMode?: boolean }) => void;
}

interface ChannelEventItem {
  id: string;
  channel: SocialChannelId;
  senderName: string;
  incomingText: string;
  replyText: string;
  intent: string;
  matchedProductName: string;
  needsHumanTransfer: boolean;
  isComment: boolean;
  source: 'webhook' | 'simulator';
  outboundDispatched: boolean;
  outboundError?: string;
  orderDecision?: 'none' | 'auto_create' | 'hold_fraud_alert';
  fraudScore?: number;
  createdAt: string;
}

interface SimResult {
  reply: string;
  intent: string;
  needsHumanTransfer: boolean;
  handoffReason: string;
  matchedProduct?: { name: string; price: number; stock: number; sku?: string } | null;
  extractedOrder?: {
    customerName: string;
    phone: string;
    address: string;
    productName: string;
    quantity: number;
    size: string;
    isComplete: boolean;
  };
}

function ChannelIcon({ id, className }: { id: SocialChannelId; className?: string }) {
  if (id === 'facebook_page') return <Flag className={className} />;
  if (id === 'messenger') return <MessageCircle className={className} />;
  if (id === 'whatsapp') return <MessageSquare className={className} />;
  return <Instagram className={className} />;
}

export function ChannelIntegrationsSection({
  lang,
  workspace,
  products,
  widgetKey,
  onUpdateWorkspace,
  onSyncCatalog,
  onSyncPendingWebhooks,
  onPushToInbox,
  onSyncFacebookCatalog,
}: ChannelIntegrationsSectionProps) {
  const channels: ChannelIntegrationsMap = workspace.channels || {};
  const connectedCount = countConnectedChannels(channels);

  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'https://your-aipraktor-app.run.app';
  const webhookUrl = useMemo(() => buildWebhookUrl(origin, widgetKey), [origin, widgetKey]);
  const unifiedWebhookUrl = useMemo(() => buildUnifiedWebhookUrl(origin), [origin]);

  const [editingDef, setEditingDef] = useState<ChannelMetaDefinition | null>(null);
  const [formState, setFormState] = useState<ChannelIntegrationConfig>(() =>
    createDefaultChannelConfig('facebook_page')
  );
  const [accessToken, setAccessToken] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [syncingEvents, setSyncingEvents] = useState(false);

  // Feature #2: Channel Health Ping state
  const [pingingChannel, setPingingChannel] = useState<SocialChannelId | null>(null);
  const [pingResultByChannel, setPingResultByChannel] = useState<
    Partial<Record<SocialChannelId, { status: 'healthy' | 'warning' | 'disconnected'; latencyMs: number; checkedAt: string; lastWebhookAt?: string; syncedProducts: number }>>
  >({});

  // Live Omnichannel Product AI Tester + Feature #15: Multimodal image & voice-note hint
  const [simChannel, setSimChannel] = useState<SocialChannelId>('messenger');
  const [simMessage, setSimMessage] = useState(
    SOCIAL_CHANNEL_DEFINITIONS[1].sampleMessageBn
  );
  const [simImage, setSimImage] = useState<{
    base64: string;
    mimeType: string;
    previewUrl: string;
    name: string;
  } | null>(null);
  const [simVoiceActive, setSimVoiceActive] = useState(false);
  const [simBusy, setSimBusy] = useState(false);
  const [simError, setSimError] = useState<string | null>(null);
  const [simResult, setSimResult] = useState<SimResult | null>(null);
  const [pushedNotice, setPushedNotice] = useState(false);
  const [events, setEvents] = useState<ChannelEventItem[]>([]);
  const [lastMetaDiagnostic, setLastMetaDiagnostic] = useState<{
    at: string;
    status: 'processed' | 'unmatched_account' | 'ignored_non_message' | 'invalid_signature' | 'outbound_failed';
    channel?: SocialChannelId;
    recipientId?: string;
    processedCount?: number;
    error?: string;
  } | null>(null);
  const [metaAppSecretConfigured, setMetaAppSecretConfigured] = useState<boolean | undefined>(undefined);
  const [encryptionKeyConfigured, setEncryptionKeyConfigured] = useState<boolean | undefined>(undefined);
  const [serverSecretActive, setServerSecretActive] = useState<Partial<Record<SocialChannelId, boolean>> | undefined>(undefined);
  const [verifyingChannel, setVerifyingChannel] = useState<SocialChannelId | null>(null);
  const [verifyResultByChannel, setVerifyResultByChannel] = useState<
    Partial<Record<SocialChannelId, { valid: boolean; label: string; at: string }>>
  >({});
  const [serverSyncedProducts, setServerSyncedProducts] = useState<number | null>(null);

  const loadEvents = async () => {
    try {
      const resp = await apiFetch(`/api/integrations/channels/events/${encodeURIComponent(widgetKey)}`);
      if (!resp.ok) return;
      const data = await resp.json();
      if (Array.isArray(data.events)) {
        setEvents(data.events);
      }
      if (data.lastMetaDiagnostic && typeof data.lastMetaDiagnostic === 'object') {
        setLastMetaDiagnostic(data.lastMetaDiagnostic);
      }
      if (typeof data.metaAppSecretConfigured === 'boolean') {
        setMetaAppSecretConfigured(data.metaAppSecretConfigured);
      }
      if (typeof data.encryptionKeyConfigured === 'boolean') {
        setEncryptionKeyConfigured(data.encryptionKeyConfigured);
      }
      if (data.serverSecretActive && typeof data.serverSecretActive === 'object') {
        setServerSecretActive(data.serverSecretActive);
      }
      if (typeof data.syncedProducts === 'number') {
        setServerSyncedProducts(data.syncedProducts);
      }
      if (onSyncPendingWebhooks && Array.isArray(data.pendingSync) && data.pendingSync.length > 0) {
        const synced = await onSyncPendingWebhooks(widgetKey);
        if (synced > 0) {
          setNotice(
            t(
              lang,
              `${synced}টি লাইভ সোশ্যাল ওয়েবহুক মেসেজ ও অর্ডার ইনবক্সে সিঙ্ক হয়েছে!`,
              `Synced ${synced} live webhook event(s) into Inbox & Orders!`
            )
          );
        }
      }
    } catch {
      // Ignore transient poll errors
    }
  };

  const handleManualSync = async () => {
    setSyncingEvents(true);
    try {
      if (workspace.channels) {
        await apiFetch('/api/integrations/channels/rehydrate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            widgetKey,
            businessName: workspace.businessName,
            channels: workspace.channels,
          }),
        }).catch(() => {});
      }
      if (onSyncPendingWebhooks) {
        await onSyncPendingWebhooks(widgetKey);
      }
      await loadEvents();
    } finally {
      setSyncingEvents(false);
    }
  };

  useEffect(() => {
    void (async () => {
      if (workspace.channels && /^apk_[a-zA-Z0-9_]{6,64}$/.test(widgetKey)) {
        await apiFetch('/api/integrations/channels/rehydrate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            widgetKey,
            businessName: workspace.businessName,
            channels: workspace.channels,
          }),
        }).catch(() => {});
      }
      await loadEvents();
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [widgetKey]);

  const copyText = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  const openConfigModal = (def: ChannelMetaDefinition) => {
    const existing = channels[def.id];
    setEditingDef(def);
    setFormState(existing ? { ...existing } : createDefaultChannelConfig(def.id));
    setAccessToken('');
    setFormError(null);
  };

  const handleSaveChannel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingDef) return;
    setFormError(null);

    const validation = validateChannelConnectInput({
      channel: editingDef.id,
      accountName: formState.accountName,
      accountId: formState.accountId,
      verifyToken: formState.verifyToken,
    });
    if (!validation.ok) {
      setFormError(validation.error || 'Please fill in all required fields.');
      return;
    }

    setSaving(true);
    try {
      await onSyncCatalog(products, widgetKey);
      const nextConfig: ChannelIntegrationConfig = {
        ...formState,
        enabled: true,
        accountName: formState.accountName.trim(),
        accountId: formState.accountId.trim(),
        verifyToken: formState.verifyToken.trim(),
        connectedAt: formState.connectedAt || new Date().toISOString(),
      };

      const resp = await apiFetch('/api/integrations/channels/connect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          widgetKey,
          channel: editingDef.id,
          config: nextConfig,
          accessToken: accessToken.trim() || undefined,
        }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        throw new Error(data.error || 'Could not save channel configuration.');
      }

      const persisted: ChannelIntegrationConfig = {
        ...nextConfig,
        secretConfigured: Boolean(data.secretConfigured),
        ...(typeof data.encryptedTokenBackup === 'string' && data.encryptedTokenBackup
          ? { encryptedTokenBackup: data.encryptedTokenBackup }
          : {}),
      };

      await onUpdateWorkspace({
        widgetKey,
        channels: {
          ...channels,
          [editingDef.id]: persisted,
        },
      });
      await loadEvents();

      const shouldAutoSyncCatalog =
        editingDef.id === 'facebook_page' && Boolean(nextConfig.autoSyncCatalog) && onSyncFacebookCatalog;
      setNotice(
        t(
          lang,
          `${editingDef.name} সফলভাবে যুক্ত হয়েছে!${shouldAutoSyncCatalog ? ' Facebook Catalog থেকে প্রোডাক্ট ফেচ হচ্ছে...' : ' এখন প্রোডাক্ট সংক্রান্ত মেসেজ AI অটো হ্যান্ডেল করবে।'}`,
          `${editingDef.name} connected!${shouldAutoSyncCatalog ? ' Fetching Facebook Catalog products...' : ' AI product auto-reply is now active for this channel.'}`
        )
      );
      setEditingDef(null);
      setAccessToken('');
      setTimeout(() => setNotice(null), 4000);
      if (shouldAutoSyncCatalog) {
        onSyncFacebookCatalog({
          pageId: nextConfig.accountId,
          catalogId: nextConfig.catalogId,
        });
      }
    } catch (err) {
      setFormError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const handleClearSavedToken = async () => {
    if (!editingDef || !formState.secretConfigured) return;
    setFormError(null);
    setSaving(true);
    try {
      const { encryptedTokenBackup: _strippedBackup, ...restForm } = formState;
      const nextConfig: ChannelIntegrationConfig = {
        ...restForm,
        accountName: formState.accountName.trim(),
        accountId: formState.accountId.trim(),
        verifyToken: formState.verifyToken.trim(),
        secretConfigured: false,
      };
      const resp = await apiFetch('/api/integrations/channels/connect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          widgetKey,
          channel: editingDef.id,
          config: nextConfig,
          clearToken: true,
        }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        throw new Error(data.error || 'Could not clear saved token.');
      }
      setFormState((prev) => ({ ...prev, secretConfigured: false, encryptedTokenBackup: undefined }));
      setAccessToken('');
      await onUpdateWorkspace({
        widgetKey,
        channels: {
          ...channels,
          [editingDef.id]: {
            ...nextConfig,
            secretConfigured: false,
          },
        },
      });
      await loadEvents();
      setNotice(
        t(
          lang,
          `${editingDef.name}-এর সেভ করা টোকেন সার্ভার থেকে মুছে ফেলা হয়েছে।`,
          `Cleared saved ${editingDef.name} token from the server.`
        )
      );
      setTimeout(() => setNotice(null), 3500);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const handleToggleEnabled = async (def: ChannelMetaDefinition) => {
    const existing = channels[def.id];
    if (!existing) {
      openConfigModal(def);
      return;
    }
    const nextConfig: ChannelIntegrationConfig = {
      ...existing,
      enabled: !existing.enabled,
    };
    await onUpdateWorkspace({
      channels: {
        ...channels,
        [def.id]: nextConfig,
      },
    });
    await apiFetch('/api/integrations/channels/connect', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ widgetKey, channel: def.id, config: nextConfig }),
    }).catch(() => {});
  };

  const handleSelectSimChannel = (id: SocialChannelId) => {
    setSimChannel(id);
    const def = SOCIAL_CHANNEL_DEFINITIONS.find((d) => d.id === id);
    if (def) {
      setSimMessage(lang === 'bn' ? def.sampleMessageBn : def.sampleMessageEn);
    }
    setSimResult(null);
    setSimError(null);
    setPushedNotice(false);
  };

  const handlePingChannel = async (def: ChannelMetaDefinition) => {
    setPingingChannel(def.id);
    try {
      await onSyncCatalog(products, widgetKey);
      const resp = await apiFetch('/api/integrations/channels/ping', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ widgetKey, channel: def.id }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) throw new Error(data.error || 'Ping failed.');
      const checkedAt = String(data.checkedAt || new Date().toISOString());
      setPingResultByChannel((prev) => ({
        ...prev,
        [def.id]: {
          status: data.status || 'disconnected',
          latencyMs: Number(data.latencyMs) || 1,
          checkedAt,
          lastWebhookAt: data.lastWebhookAt || undefined,
          syncedProducts: Number(data.syncedProducts) || products.length,
        },
      }));
      if (channels[def.id]) {
        await onUpdateWorkspace({
          channels: {
            ...channels,
            [def.id]: {
              ...channels[def.id]!,
              lastPingAt: checkedAt,
            },
          },
        });
      }
      setNotice(
        t(
          lang,
          `${def.name} হেলথ চেক সম্পন্ন (${Number(data.latencyMs) || 1}ms · ${Number(data.syncedProducts) || products.length}টি প্রোডাক্ট সিঙ্কড)।`,
          `${def.name} ping OK (${Number(data.latencyMs) || 1}ms · ${Number(data.syncedProducts) || products.length} products synced).`
        )
      );
      setTimeout(() => setNotice(null), 3500);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : String(err));
    } finally {
      setPingingChannel(null);
    }
  };

  const handleVerifyChannelToken = async (def: ChannelMetaDefinition) => {
    setVerifyingChannel(def.id);
    try {
      if (workspace.channels) {
        await apiFetch('/api/integrations/channels/rehydrate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            widgetKey,
            businessName: workspace.businessName,
            channels: workspace.channels,
          }),
        }).catch(() => {});
      }
      const resp = await apiFetch('/api/integrations/channels/verify-token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ widgetKey, channel: def.id }),
      });
      const data = await resp.json().catch(() => ({}));
      const at = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      if (data.valid) {
        const accountLabel = [
          data.metaAccount?.name,
          data.metaAccount?.displayPhoneNumber,
          data.metaAccount?.subscriptionNote,
        ]
          .filter(Boolean)
          .join(' · ');
        setVerifyResultByChannel((prev) => ({
          ...prev,
          [def.id]: {
            valid: true,
            label: accountLabel || data.metaAccount?.id || 'Meta API OK',
            at,
          },
        }));
        setNotice(
          t(
            lang,
            `${def.name} টোকেন যাচাই সফল: ${accountLabel || data.metaAccount?.id || 'Valid'}`,
            `${def.name} Meta token verified: ${accountLabel || data.metaAccount?.id || 'Valid'}`
          )
        );
        setTimeout(() => setNotice(null), 4000);
      } else {
        const errMsg = String(data.error || 'Token verification failed.');
        setVerifyResultByChannel((prev) => ({
          ...prev,
          [def.id]: {
            valid: false,
            label: errMsg,
            at,
          },
        }));
      }
      await loadEvents();
    } finally {
      setVerifyingChannel(null);
    }
  };

  const handleSimImagePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 3 * 1024 * 1024) {
      setSimError(t(lang, 'ছবির সাইজ সর্বোচ্চ ৩ MB হতে পারবে।', 'Image size must be 3 MB or less.'));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const commaIdx = dataUrl.indexOf(',');
      if (commaIdx === -1) return;
      setSimImage({
        base64: dataUrl.slice(commaIdx + 1),
        mimeType: file.type || 'image/jpeg',
        previewUrl: dataUrl,
        name: file.name,
      });
      setSimError(null);
    };
    reader.readAsDataURL(file);
  };

  const handleApplyVoiceTranscriptSample = () => {
    setSimVoiceActive(true);
    setSimMessage(
      lang === 'bn'
        ? '[ভয়েস নোট] আসসালামু আলাইকুম, এই প্রোডাক্টটার দাম কত এবং ঢাকার ভেতরে ডেলিভারি চার্জ কত পড়বে?'
        : '[Voice note] Hi, what is the price of this item and delivery charge inside Dhaka?'
    );
  };

  const handleRunSimulation = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = simMessage.trim();
    if ((!text && !simImage) || simBusy) return;
    setSimBusy(true);
    setSimError(null);
    setSimResult(null);
    setPushedNotice(false);
    try {
      await onSyncCatalog(products, widgetKey);
      const chCfg = channels[simChannel];
      const resp = await apiFetch('/api/integrations/channels/simulate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          shopKey: widgetKey,
          channel: simChannel,
          message: text || t(lang, 'এই ছবির প্রোডাক্টটির দাম ও স্টক জানান।', 'Tell me the price and stock for the product in this photo.'),
          senderName: `${SOCIAL_CHANNEL_DEFINITIONS.find((d) => d.id === simChannel)?.name || 'Customer'} Test`,
          autoCollectOrders: chCfg?.autoCollectOrders ?? true,
          autoHandoffComplaints: chCfg?.autoHandoffComplaints ?? true,
          toneOverride: chCfg?.autoReplyTone && chCfg.autoReplyTone !== 'inherit' ? chCfg.autoReplyTone : undefined,
          greetingHint: chCfg?.greetingMessage?.trim() || undefined,
          imageBase64: simImage?.base64,
          imageMimeType: simImage?.mimeType,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Could not simulate AI reply.');
      setSimResult(data);
      await loadEvents();
    } catch (err) {
      setSimError(err instanceof Error ? err.message : String(err));
    } finally {
      setSimBusy(false);
    }
  };

  const handlePushSimToInbox = async () => {
    if (!simResult || !onPushToInbox) return;
    const def = SOCIAL_CHANNEL_DEFINITIONS.find((d) => d.id === simChannel);
    if (!def) return;
    await onPushToInbox({
      channel: def.inboxChannel,
      customerName: `${def.name} Customer`,
      incomingText: simMessage.trim(),
      aiReply: simResult.reply,
      needsHumanTransfer: simResult.needsHumanTransfer,
    });
    setPushedNotice(true);
  };

  return (
    <section className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-start justify-between gap-3">
        <div className="min-w-0 max-w-3xl">
          <h2 className="text-[20px] font-semibold text-[#1f1f1f]">
            {t(
              lang,
              'সোশ্যাল ও মেসেজিং চ্যানেল ইন্টিগ্রেশন',
              'Social & Messaging Channel Integrations'
            )}
          </h2>
          <p className="text-sm text-[#444746] mt-0.5">
            {t(
              lang,
              'Facebook Page, Messenger, WhatsApp এবং Instagram সহজেই যুক্ত করুন — যেকোনো প্রোডাক্ট সংক্রান্ত মেসেজ এলে AI আপনার ক্যাটালগ থেকে দাম, স্টক ও অর্ডার নিজেই সামলাবে।',
              'Easily connect Facebook Page, Messenger, WhatsApp, and Instagram so AI handles every product question, stock check, and order automatically.'
            )}
          </p>
        </div>
        <div className="self-start shrink-0 px-3.5 py-1.5 rounded-full bg-[#eef2f8] border border-[#d3e3fd] text-xs font-semibold text-[#0b57d0] whitespace-nowrap">
          {connectedCount}/4 {t(lang, 'চ্যানেল সংযুক্ত', 'Channels Connected')}
        </div>
      </div>

      {notice && (
        <div className="px-4 py-3 rounded-2xl bg-[#e6f4ea] text-[#137333] text-sm flex items-center justify-between gap-2">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            {notice}
          </span>
          <button type="button" onClick={() => setNotice(null)} aria-label="Dismiss">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* 2x2 Channel Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {SOCIAL_CHANNEL_DEFINITIONS.map((def) => {
          const cfg = channels[def.id];
          const isConnected = Boolean(cfg?.enabled);
          const siblingServerActive =
            def.id === 'messenger'
              ? Boolean(serverSecretActive?.facebook_page)
              : def.id === 'facebook_page'
                ? Boolean(serverSecretActive?.messenger)
                : false;
          const liveTokenOnServer =
            serverSecretActive !== undefined
              ? Boolean(serverSecretActive[def.id] || siblingServerActive)
              : undefined;
          const health = computeChannelHealth(cfg, liveTokenOnServer);
          const pingInfo = pingResultByChannel[def.id];
          const verifyInfo = verifyResultByChannel[def.id];
          const inHours = cfg?.officeHoursOnly
            ? isWithinOfficeHours(cfg.officeHoursStart, cfg.officeHoursEnd)
            : true;

          return (
            <div
              key={def.id}
              className={`bg-white rounded-3xl border p-5 flex flex-col justify-between gap-4 transition-colors ${
                isConnected ? 'border-[#0b57d0]/40' : 'border-[#e0e3e7]'
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3 min-w-0">
                  <span
                    className={`w-11 h-11 rounded-2xl ${def.accentBg} ${def.accentText} flex items-center justify-center shrink-0`}
                  >
                    <ChannelIcon id={def.id} className="w-5 h-5" />
                  </span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-[16px] font-semibold text-[#1f1f1f]">{def.name}</h3>
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium ${
                          health.level === 'healthy'
                            ? 'bg-[#e6f4ea] text-[#137333]'
                            : health.level === 'warning'
                              ? 'bg-[#fef7e0] text-[#b06000]'
                              : 'bg-[#f3f6fc] text-[#5f6368]'
                        }`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${
                            health.level === 'healthy'
                              ? 'bg-[#137333]'
                              : health.level === 'warning'
                                ? 'bg-[#b06000]'
                                : 'bg-[#80868b]'
                          }`}
                        />
                        {lang === 'bn' ? health.labelBn : health.labelEn}
                      </span>
                    </div>
                    <p className="text-xs text-[#5f6368] mt-0.5">
                      {lang === 'bn' ? def.subtitleBn : def.subtitleEn}
                    </p>
                    {cfg?.accountName && (
                      <p className="text-xs font-medium text-[#1f1f1f] mt-1.5 truncate">
                        {cfg.accountName}
                        {cfg.accountId ? ` · ID: ${cfg.accountId}` : ''}
                      </p>
                    )}
                    {isConnected && (
                      <p
                        className={`text-[11px] mt-0.5 ${
                          liveTokenOnServer === false && cfg?.secretConfigured
                            ? 'text-[#b3261e] font-medium'
                            : 'text-[#5f6368]'
                        }`}
                      >
                        {liveTokenOnServer === true || (liveTokenOnServer === undefined && cfg?.secretConfigured)
                          ? t(lang, 'লাইভ Graph API টোকেন সার্ভারে সক্রিয়', 'Live Graph API token active on server')
                          : liveTokenOnServer === false && cfg?.secretConfigured
                            ? t(
                                lang,
                                'পাবলিশ/রিস্টার্টে সার্ভার থেকে টোকেন মুছে গেছে — "সেটিংস ও Webhook"-এ টোকেন পুনরায় সেভ করুন',
                                'Token missing on live server after publish/restart — re-save token in settings'
                              )
                            : t(
                                lang,
                                'Webhook ও AI রেডি (লাইভ অটো-রিপ্লাইয়ের জন্য Token যোগ করুন)',
                                'Webhook & AI ready (add token for live outbound send)'
                              )}
                      </p>
                    )}
                    {verifyInfo && (
                      <p
                        className={`text-[11px] mt-1 font-medium break-words ${
                          verifyInfo.valid ? 'text-[#137333]' : 'text-[#b3261e]'
                        }`}
                      >
                        {verifyInfo.valid ? 'Meta OK: ' : 'Meta Error: '}
                        {verifyInfo.label} ({verifyInfo.at})
                      </p>
                    )}
                    {(cfg?.officeHoursOnly || cfg?.autoReplyTone && cfg.autoReplyTone !== 'inherit' || cfg?.greetingMessage) && (
                      <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                        {cfg?.autoReplyTone && cfg.autoReplyTone !== 'inherit' && (
                          <span className="px-2 py-0.5 rounded-md bg-[#eef2f8] text-[#041e49] text-[10px] font-medium capitalize">
                            {t(lang, 'টোন:', 'Tone:')} {cfg.autoReplyTone}
                          </span>
                        )}
                        {cfg?.officeHoursOnly && (
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-medium ${
                              inHours ? 'bg-[#e6f4ea] text-[#137333]' : 'bg-[#fef7e0] text-[#b06000]'
                            }`}
                          >
                            <Clock className="w-2.5 h-2.5" />
                            {cfg.officeHoursStart || '09:00'}–{cfg.officeHoursEnd || '22:00'}
                          </span>
                        )}
                        {cfg?.greetingMessage && (
                          <span className="text-[10px] text-[#5f6368] truncate max-w-[200px]">
                            “{cfg.greetingMessage}”
                          </span>
                        )}
                      </div>
                    )}
                    {(pingInfo || cfg?.lastPingAt || cfg?.lastWebhookAt) && (
                      <p className="text-[10px] font-mono text-[#5f6368] mt-1">
                        {pingInfo
                          ? `Ping: ${pingInfo.latencyMs}ms · ${pingInfo.syncedProducts} items · ${new Date(pingInfo.checkedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
                          : cfg?.lastWebhookAt
                            ? `Last webhook: ${new Date(cfg.lastWebhookAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
                            : cfg?.lastPingAt
                              ? `Last ping: ${new Date(cfg.lastPingAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
                              : ''}
                      </p>
                    )}
                  </div>
                </div>

                {cfg && (
                  <button
                    type="button"
                    onClick={() => void handleToggleEnabled(def)}
                    aria-label={`Toggle ${def.name}`}
                    className={`relative w-10 h-6 rounded-full transition-colors shrink-0 ${
                      isConnected ? 'bg-[#0b57d0]' : 'bg-[#c4c7c5]'
                    }`}
                  >
                    <span
                      className={`absolute top-1 left-1 w-4 h-4 rounded-full bg-white transition-transform ${
                        isConnected ? 'translate-x-4' : 'translate-x-0'
                      }`}
                    />
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-[#eef0f2]">
                <button
                  type="button"
                  onClick={() => openConfigModal(def)}
                  className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-xs font-medium transition-colors ${
                    isConnected
                      ? 'bg-[#eef2f8] hover:bg-[#d3e3fd] text-[#041e49]'
                      : 'bg-[#0b57d0] hover:bg-[#0842a0] text-white'
                  }`}
                >
                  <Settings2 className="w-3.5 h-3.5" />
                  {cfg
                    ? t(lang, 'সেটিংস ও Webhook', 'Configure & Webhook')
                    : t(lang, 'সহজে সংযুক্ত করুন', 'Connect Now')}
                </button>
                {def.id === 'facebook_page' && onSyncFacebookCatalog && (
                  <button
                    type="button"
                    onClick={() =>
                      onSyncFacebookCatalog({
                        pageId: cfg?.accountId,
                        catalogId: cfg?.catalogId,
                      })
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-full bg-[#eef2f8] hover:bg-[#d3e3fd] text-[#041e49] text-xs font-medium"
                  >
                    <RefreshCw className="w-3.5 h-3.5 text-[#0b57d0]" />
                    {t(lang, 'ক্যাটালগ সিঙ্ক', 'Sync Catalog')}
                  </button>
                )}
                <button
                  type="button"
                  disabled={pingingChannel === def.id}
                  onClick={() => void handlePingChannel(def)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-full border border-[#c4c7c5] hover:bg-[#f3f6fc] text-[#444746] text-xs font-medium disabled:opacity-50"
                >
                  <Activity className={`w-3.5 h-3.5 text-[#137333] ${pingingChannel === def.id ? 'animate-pulse' : ''}`} />
                  {pingingChannel === def.id ? t(lang, 'চেক...', 'Pinging...') : t(lang, 'টেস্ট পিং', 'Test Ping')}
                </button>
                {cfg && (
                  <button
                    type="button"
                    disabled={verifyingChannel === def.id}
                    onClick={() => void handleVerifyChannelToken(def)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-full border border-[#c4c7c5] hover:bg-[#f3f6fc] text-[#041e49] text-xs font-medium disabled:opacity-50"
                  >
                    {verifyingChannel === def.id ? (
                      <RefreshCw className="w-3.5 h-3.5 text-[#0b57d0] animate-spin" />
                    ) : (
                      <ShieldCheck className="w-3.5 h-3.5 text-[#0b57d0]" />
                    )}
                    {verifyingChannel === def.id
                      ? t(lang, 'যাচাই হচ্ছে...', 'Verifying...')
                      : t(lang, 'Meta টোকেন যাচাই', 'Verify Meta Token')}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleSelectSimChannel(def.id)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border border-[#c4c7c5] hover:bg-[#f3f6fc] text-[#444746] text-xs font-medium"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[#0b57d0]" />
                  {t(lang, 'AI টেস্ট করুন', 'Test AI Reply')}
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {encryptionKeyConfigured === false && connectedCount > 0 && (
        <div className="px-4 py-3 rounded-2xl border border-[#f6d690] bg-[#fef7e0] text-[#7a4b00] text-xs flex items-start gap-2.5 leading-relaxed">
          <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-[#b06000]" />
          <div>
            {t(
              lang,
              'সার্ভারে CHANNEL_TOKEN_ENCRYPTION_KEY সেট করা নেই — অ্যাপ নতুন করে পাবলিশ বা সার্ভার রিস্টার্ট হলে Meta চ্যানেল টোকেন মুছে যেতে পারে। স্থায়ী অটো-রিপ্লাইয়ের জন্য Settings > Secrets-এ CHANNEL_TOKEN_ENCRYPTION_KEY যোগ করুন।',
              'CHANNEL_TOKEN_ENCRYPTION_KEY is not set on the server — publishing or server restarts may clear saved Meta tokens. Add CHANNEL_TOKEN_ENCRYPTION_KEY in server secrets for persistent encrypted token storage.'
            )}
          </div>
        </div>
      )}

      {/* Omnichannel Product AI Live Tester */}
      <div className="bg-white rounded-3xl border border-[#e0e3e7] p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-[17px] font-semibold text-[#1f1f1f] flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#0b57d0]" />
              {t(
                lang,
                'প্রোডাক্ট AI মেসেজ লাইভ টেস্ট (সব চ্যানেল)',
                'Test Product AI Replies Across All Channels'
              )}
            </h3>
            <p className="text-xs text-[#5f6368] mt-0.5">
              {t(
                lang,
                `যেকোনো চ্যানেল বেছে নিয়ে কাস্টমারের মতো মেসেজ পাঠান — AI আপনার ${products.length}টি সিঙ্ক করা প্রোডাক্ট দেখে সাথে সাথে উত্তর দেবে।`,
                `Pick any channel and send a sample product question to see how Gemini replies using your ${products.length} synced products.`
              )}
            </p>
          </div>
          <div className="inline-flex flex-wrap items-center gap-1.5 p-1 rounded-full bg-[#eef2f8] border border-[#e0e3e7]">
            {SOCIAL_CHANNEL_DEFINITIONS.map((def) => (
              <button
                key={def.id}
                type="button"
                onClick={() => handleSelectSimChannel(def.id)}
                className={`px-3 py-1 rounded-full text-xs font-medium transition-colors whitespace-nowrap ${
                  simChannel === def.id
                    ? 'bg-white text-[#0b57d0] shadow-xs'
                    : 'text-[#444746] hover:text-[#1f1f1f]'
                }`}
              >
                {def.name.replace('Facebook ', '')}
              </button>
            ))}
          </div>
        </div>

        <form onSubmit={(e) => void handleRunSimulation(e)} className="space-y-3">
          <div className="flex flex-col sm:flex-row gap-2.5">
            <input
              value={simMessage}
              onChange={(e) => {
                setSimMessage(e.target.value);
                if (simVoiceActive && !e.target.value.startsWith('[')) setSimVoiceActive(false);
              }}
              placeholder={t(
                lang,
                'প্রোডাক্টের দাম, সাইজ, স্টক বা অর্ডার মেসেজ লিখুন...',
                'Type a customer product question, voice note transcript, or attach a photo...'
              )}
              className="flex-1 h-11 px-4 rounded-full border border-[#c4c7c5] text-sm focus:outline-none focus:ring-2 focus:ring-[#0b57d0]"
            />
            <button
              type="submit"
              disabled={simBusy || (!simMessage.trim() && !simImage)}
              className="inline-flex items-center justify-center gap-2 px-5 h-11 rounded-full bg-[#0b57d0] hover:bg-[#0842a0] text-white text-sm font-medium disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Send className="w-4 h-4" />
              {simBusy ? t(lang, 'AI ভাবছে...', 'Testing...') : t(lang, 'টেস্ট পাঠান', 'Run AI Test')}
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#f3f6fc] hover:bg-[#d3e3fd] border border-[#d3e3fd] text-[#041e49] text-xs font-medium cursor-pointer">
              <ImagePlus className="w-3.5 h-3.5 text-[#0b57d0]" />
              {t(lang, 'প্রোডাক্ট ছবি যোগ করুন', 'Attach Product Photo')}
              <input
                type="file"
                accept="image/*"
                onChange={handleSimImagePick}
                className="sr-only"
              />
            </label>
            <button
              type="button"
              onClick={handleApplyVoiceTranscriptSample}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-medium transition-colors ${
                simVoiceActive
                  ? 'bg-[#e6f4ea] border-[#a8dab5] text-[#137333]'
                  : 'bg-white border-[#c4c7c5] hover:bg-[#f3f6fc] text-[#444746]'
              }`}
            >
              <Mic className="w-3.5 h-3.5 text-[#0b57d0]" />
              {t(lang, 'ভয়েস নোট নমুনা', 'Sample Voice Transcript')}
            </button>
            {simImage && (
              <span className="inline-flex items-center gap-2 pl-1 pr-2 py-1 rounded-full bg-white border border-[#c4c7c5] text-xs text-[#1f1f1f]">
                <img
                  src={simImage.previewUrl}
                  alt={simImage.name}
                  className="w-6 h-6 rounded-full object-cover"
                />
                <span className="max-w-[140px] truncate">{simImage.name}</span>
                <button
                  type="button"
                  onClick={() => setSimImage(null)}
                  aria-label="Remove attached image"
                  className="p-0.5 rounded-full hover:bg-[#fee4e2] text-[#5f6368] hover:text-[#b3261e]"
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            )}
          </div>
        </form>

        {simError && (
          <div className="px-4 py-3 rounded-2xl bg-[#f9dedc] text-[#b3261e] text-xs">{simError}</div>
        )}

        {simResult && (
          <div className="rounded-2xl bg-[#f3f6fc] border border-[#d3e3fd] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-[#041e49]">
                {t(lang, 'AI অটো-রিপ্লাই', 'AI Auto-Reply')} ·{' '}
                <span className="font-mono text-[#0b57d0]">{simResult.intent}</span>
                {simResult.needsHumanTransfer && (
                  <span className="ml-2 px-2 py-0.5 rounded-full bg-[#fef7e0] text-[#b06000]">
                    {t(lang, 'হিউম্যান হ্যান্ডঅফ', 'Human Handoff')}
                  </span>
                )}
              </span>
              {onPushToInbox && (
                <button
                  type="button"
                  onClick={() => void handlePushSimToInbox()}
                  disabled={pushedNotice}
                  className="px-3 py-1 rounded-full bg-white border border-[#c4c7c5] hover:bg-[#d3e3fd] text-[#0b57d0] text-xs font-medium disabled:opacity-60"
                >
                  {pushedNotice
                    ? t(lang, 'ইনবক্সে পাঠানো হয়েছে', 'Saved to AI Inbox')
                    : t(lang, 'AI ইনবক্সে সেভ করুন', 'Save to AI Inbox')}
                </button>
              )}
            </div>
            <p className="text-sm text-[#1f1f1f] whitespace-pre-wrap leading-relaxed">
              {simResult.reply}
            </p>
            <div className="flex flex-wrap gap-2">
              {simResult.matchedProduct && (
                <div className="px-3 py-1.5 rounded-xl bg-white border border-[#e0e3e7] text-xs text-[#1f1f1f]">
                  <strong>{simResult.matchedProduct.name}</strong> ·{' '}
                  <span className="font-mono">
                    {formatTaka(simResult.matchedProduct.price)} · Stock: {simResult.matchedProduct.stock}
                  </span>
                </div>
              )}
              {simResult.extractedOrder?.isComplete && (
                <div className="px-3 py-1.5 rounded-xl bg-[#e6f4ea] text-[#137333] text-xs font-medium">
                  {t(lang, 'অর্ডার ডিটেইলস শনাক্ত হয়েছে:', 'Order ready:')}{' '}
                  {simResult.extractedOrder.productName} × {simResult.extractedOrder.quantity} ·{' '}
                  {simResult.extractedOrder.phone}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Recent Webhook / AI Events */}
        <WebhookLiveTestTool
          lang={lang}
          widgetKey={widgetKey}
          channels={channels}
          metaAppSecretConfigured={metaAppSecretConfigured}
          serverSecretActive={serverSecretActive}
          syncedProducts={serverSyncedProducts ?? products.length}
          onRefreshEvents={loadEvents}
          onSyncPendingWebhooks={onSyncPendingWebhooks}
        />

        <div className="pt-3 border-t border-[#e0e3e7] space-y-2">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-xs font-semibold text-[#444746] uppercase tracking-wide">
              {t(lang, 'সাম্প্রতিক ওয়েবহুক ও চ্যানেল অ্যাক্টিভিটি', 'Recent Webhook & Channel Activity')}
            </h4>
            <button
              type="button"
              disabled={syncingEvents}
              onClick={() => void handleManualSync()}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#eef2f8] hover:bg-[#d3e3fd] text-[#0b57d0] text-[11px] font-medium disabled:opacity-50"
            >
              <RefreshCw className={`w-3 h-3 ${syncingEvents ? 'animate-spin' : ''}`} />
              {t(lang, 'লাইভ ওয়েবহুক সিঙ্ক', 'Sync Webhooks')}
            </button>
          </div>
          {lastMetaDiagnostic && lastMetaDiagnostic.status !== 'processed' && (
            <div className="px-3.5 py-2.5 rounded-2xl border border-[#f2b8b5] bg-[#fceeee] text-[#8c1d18] text-xs leading-relaxed">
              {lastMetaDiagnostic.status === 'invalid_signature'
                ? t(
                    lang,
                    'Meta ওয়েবহুক সিগনেচার মেলেনি — Super Admin এনভায়রনমেন্টে সঠিক META_APP_SECRET চেক করুন।',
                    'Meta webhook signature mismatch — verify META_APP_SECRET on the server.'
                  )
                : lastMetaDiagnostic.status === 'unmatched_account'
                  ? t(
                      lang,
                      `সার্ভারে একটি ${String(lastMetaDiagnostic.channel || 'Meta').replace('_', ' ')} ওয়েবহুক এসেছে (ID: ${lastMetaDiagnostic.recipientId || '—'}), কিন্তু কোনো সক্রিয় চ্যানেলের Account/Page ID-এর সাথে মেলেনি অথবা চ্যানেলটি চালু নেই।`,
                      `A ${String(lastMetaDiagnostic.channel || 'Meta').replace('_', ' ')} webhook hit the server (ID: ${lastMetaDiagnostic.recipientId || '—'}), but it did not match an enabled channel Account/Page ID.`
                    )
                  : lastMetaDiagnostic.status === 'outbound_failed'
                    ? t(
                        lang,
                        `${String(lastMetaDiagnostic.channel || 'Meta').replace('_', ' ')} আউটবাউন্ড রিপ্লাই পাঠানো যায়নি: ${lastMetaDiagnostic.error || 'Meta Graph API rejected the reply token or ID.'}`,
                        `${String(lastMetaDiagnostic.channel || 'Meta').replace('_', ' ')} outbound reply failed: ${lastMetaDiagnostic.error || 'Meta Graph API rejected the reply token or ID.'}`
                      )
                    : t(
                        lang,
                        'সার্ভারে একটি Meta ওয়েবহুক এসেছে, তবে সেটি নতুন কমেন্ট বা মেসেজ ছিল না (যেমন: স্ট্যাটাস আপডেট বা টেস্ট স্যাম্পল)।',
                        'A Meta webhook hit the server, but it was not a new comment or message (e.g., delivery status or sample payload).'
                      )}
              <span className="ml-2 opacity-75">
                ({new Date(lastMetaDiagnostic.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })})
              </span>
            </div>
          )}
          {events.length > 0 && (
            <div className="divide-y divide-[#eef0f2] border border-[#e0e3e7] rounded-2xl overflow-hidden">
              {events.slice(0, 6).map((ev) => (
                <div key={ev.id} className="p-3 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <p className="font-medium text-[#1f1f1f] truncate">
                      <span className="uppercase text-[10px] font-semibold text-[#0b57d0] mr-2">
                        {ev.channel.replace('_', ' ')}
                      </span>
                      {ev.incomingText}
                    </p>
                    <p className="text-[#5f6368] truncate mt-0.5">AI: {ev.replyText}</p>
                    {ev.outboundError && (
                      <p className="text-[#b3261e] text-[11px] mt-0.5 break-words">
                        Meta API Error: {ev.outboundError}
                      </p>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    {ev.orderDecision === 'auto_create' && (
                      <span className="px-2 py-0.5 rounded-full bg-[#e6f4ea] text-[#137333] font-medium">
                        {t(lang, `অটো অর্ডার (${ev.fraudScore ?? 100}%)`, `Auto Order (${ev.fraudScore ?? 100}%)`)}
                      </span>
                    )}
                    {ev.orderDecision === 'hold_fraud_alert' && (
                      <span className="px-2 py-0.5 rounded-full bg-[#fce8e6] text-[#c5221f] font-medium">
                        {t(lang, `হোল্ড (${ev.fraudScore ?? 0}%)`, `Held (${ev.fraudScore ?? 0}%)`)}
                      </span>
                    )}
                    {ev.matchedProductName && (
                      <span className="px-2 py-0.5 rounded-full bg-[#eef2f8] text-[#041e49]">
                        {ev.matchedProductName}
                      </span>
                    )}
                    <span
                      className={
                        ev.outboundError
                          ? 'text-[#b3261e] font-medium'
                          : ev.outboundDispatched
                            ? 'text-[#137333] font-medium'
                            : 'text-[#5f6368]'
                      }
                    >
                      {ev.source === 'webhook'
                        ? ev.outboundDispatched
                          ? t(lang, 'লাইভ রিপ্লাই হয়েছে', 'Sent')
                          : ev.outboundError
                            ? t(lang, 'পাঠানো যায়নি', 'Send Failed')
                            : t(lang, 'Webhook', 'Webhook')
                        : t(lang, 'টেস্ট', 'Test')}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Guided 3-Step Channel Connect Modal */}
      {editingDef && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="channel-modal-title"
            className="w-full max-w-xl bg-white rounded-3xl p-6 shadow-lg max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between gap-3 mb-5">
              <div className="flex items-center gap-3">
                <span
                  className={`w-10 h-10 rounded-2xl ${editingDef.accentBg} ${editingDef.accentText} flex items-center justify-center`}
                >
                  <ChannelIcon id={editingDef.id} className="w-5 h-5" />
                </span>
                <div>
                  <h3 id="channel-modal-title" className="text-lg font-semibold text-[#1f1f1f]">
                    {editingDef.name} {t(lang, 'ইন্টিগ্রেশন', 'Integration')}
                  </h3>
                  <p className="text-xs text-[#5f6368]">
                    {lang === 'bn' ? editingDef.subtitleBn : editingDef.subtitleEn}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEditingDef(null)}
                aria-label="Close channel settings"
                className="p-2 rounded-full hover:bg-[#f3f6fc] text-[#444746]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {formError && (
              <div className="mb-4 px-4 py-2.5 rounded-2xl bg-[#f9dedc] text-[#b3261e] text-xs">
                {formError}
              </div>
            )}

            <form onSubmit={(e) => void handleSaveChannel(e)} className="space-y-5">
              {/* Step 1: Account Details */}
              <div className="space-y-3">
                <p className="text-xs font-semibold text-[#0b57d0] uppercase tracking-wide">
                  {t(lang, 'ধাপ ১: পেজ / অ্যাকাউন্ট তথ্য', 'Step 1: Account Details')}
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-[#444746]">
                      {t(lang, 'পেজ / অ্যাকাউন্টের নাম *', 'Account / Page Name *')}
                    </span>
                    <input
                      required
                      value={formState.accountName}
                      onChange={(e) =>
                        setFormState((prev) => ({ ...prev, accountName: e.target.value }))
                      }
                      placeholder={editingDef.namePlaceholder}
                      className="w-full h-10 px-3.5 rounded-xl border border-[#c4c7c5] text-sm focus:outline-none focus:ring-2 focus:ring-[#0b57d0]"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-[#444746]">
                      {lang === 'bn' ? editingDef.idLabelBn : editingDef.idLabelEn} *
                    </span>
                    <input
                      required
                      value={formState.accountId}
                      onChange={(e) =>
                        setFormState((prev) => ({ ...prev, accountId: e.target.value }))
                      }
                      placeholder={editingDef.idPlaceholder}
                      className="w-full h-10 px-3.5 rounded-xl border border-[#c4c7c5] text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#0b57d0]"
                    />
                  </label>
                </div>
                <label className="block space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-medium text-[#444746]">
                      {lang === 'bn' ? editingDef.tokenLabelBn : editingDef.tokenLabelEn}
                    </span>
                    {formState.secretConfigured && (
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => void handleClearSavedToken()}
                        className="text-[11px] font-medium text-[#b3261e] hover:underline disabled:opacity-50"
                      >
                        {t(lang, 'সেভ করা টোকেন মুছুন', 'Clear saved token')}
                      </button>
                    )}
                  </div>
                  <input
                    type="password"
                    value={accessToken}
                    onChange={(e) => setAccessToken(e.target.value)}
                    placeholder={
                      formState.secretConfigured
                        ? '•••••••• (configured on server — paste to replace)'
                        : 'EAA...'
                    }
                    className="w-full h-10 px-3.5 rounded-xl border border-[#c4c7c5] text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#0b57d0]"
                  />
                  <p className="text-[11px] text-[#5f6368]">
                    {t(
                      lang,
                      'টোকেনটি ব্রাউজার বা Firestore-এ কখনোই সেভ হয় না — সার্ভারে AES-256-GCM এনক্রিপ্টেড অবস্থায় সংরক্ষিত থাকে। ডিপ্লয় বা রিস্টার্টের পর স্থায়ীভাবে রাখতে সার্ভার সিক্রেটে CHANNEL_TOKEN_ENCRYPTION_KEY সেট করুন।',
                      'Your token is never saved in browser storage or Firestore — it is encrypted at rest on the server (AES-256-GCM). Set CHANNEL_TOKEN_ENCRYPTION_KEY in server secrets so encrypted tokens persist across deployments and restarts.'
                    )}
                  </p>
                </label>
                {editingDef.id === 'whatsapp' && (
                  <div className="p-3 rounded-xl bg-[#f3f8f4] border border-[#cce8d1] space-y-2.5">
                    <p className="text-[11px] font-semibold text-[#137333]">
                      {t(lang, 'WhatsApp অর্ডার অ্যালার্ট সেটিংস (ঐচ্ছিক)', 'WhatsApp Order Alert Settings (Optional)')}
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <label className="block space-y-1 sm:col-span-1">
                        <span className="text-[11px] font-medium text-[#444746]">
                          {t(lang, 'অ্যালার্ট নম্বর', 'Alert Recipient #')}
                        </span>
                        <input
                          value={formState.notifyTo || ''}
                          onChange={(e) =>
                            setFormState((prev) => ({ ...prev, notifyTo: e.target.value }))
                          }
                          placeholder="8801712345678"
                          className="w-full h-9 px-3 rounded-lg bg-white border border-[#c4c7c5] text-xs font-mono"
                        />
                      </label>
                      <label className="block space-y-1 sm:col-span-1">
                        <span className="text-[11px] font-medium text-[#444746]">
                          {t(lang, 'টেমপ্লেট নাম', 'Template Name')}
                        </span>
                        <input
                          value={formState.templateName || ''}
                          onChange={(e) =>
                            setFormState((prev) => ({ ...prev, templateName: e.target.value }))
                          }
                          placeholder="new_order_alert"
                          className="w-full h-9 px-3 rounded-lg bg-white border border-[#c4c7c5] text-xs font-mono"
                        />
                      </label>
                      <label className="block space-y-1 sm:col-span-1">
                        <span className="text-[11px] font-medium text-[#444746]">
                          {t(lang, 'টেমপ্লেট ভাষা', 'Template Lang')}
                        </span>
                        <input
                          value={formState.templateLang || ''}
                          onChange={(e) =>
                            setFormState((prev) => ({ ...prev, templateLang: e.target.value }))
                          }
                          placeholder="en_US"
                          className="w-full h-9 px-3 rounded-lg bg-white border border-[#c4c7c5] text-xs font-mono"
                        />
                      </label>
                    </div>
                  </div>
                )}
              </div>

              {/* Step 2: Copy Webhook URL & Verify Token */}
              <div className="space-y-2.5 p-4 rounded-2xl bg-[#f3f6fc] border border-[#e0e3e7]">
                <p className="text-xs font-semibold text-[#0b57d0] uppercase tracking-wide">
                  {t(lang, 'ধাপ ২: Meta Webhook সেটআপ (কপি করে বসান)', 'Step 2: Copy Webhook into Meta Developers')}
                </p>
                <p className="text-[11px] text-[#444746]">
                  {lang === 'bn' ? editingDef.webhookFieldHintBn : editingDef.webhookFieldHintEn}
                </p>
                <div className="space-y-2">
                  <div>
                    <span className="text-[11px] text-[#5f6368]">
                      {t(lang, 'শপ-ভিত্তিক Callback URL (আলাদা Meta App-এর জন্য)', 'Shop-Specific Callback URL (Dedicated Meta App)')}
                    </span>
                    <div className="flex gap-2 mt-0.5">
                      <input
                        readOnly
                        value={webhookUrl}
                        className="flex-1 min-w-0 h-9 px-3 rounded-xl bg-white border border-[#c4c7c5] text-xs font-mono"
                      />
                      <button
                        type="button"
                        onClick={() => void copyText('webhook', webhookUrl)}
                        className="px-3 rounded-xl bg-white border border-[#c4c7c5] hover:bg-[#e8edf5] text-xs font-medium inline-flex items-center gap-1 shrink-0"
                      >
                        {copiedKey === 'webhook' ? (
                          <Check className="w-3.5 h-3.5 text-[#137333]" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        {copiedKey === 'webhook' ? t(lang, 'কপি', 'Copied') : t(lang, 'কপি', 'Copy')}
                      </button>
                    </div>
                  </div>
                  <div>
                    <span className="text-[11px] text-[#5f6368]">
                      {t(lang, 'শেয়ার্ড Callback URL (একটি কেন্দ্রীয় Meta App-এর জন্য — অটো রাউটিং)', 'Shared Single-Meta-App Callback URL (Auto-routes by Page / Phone ID)')}
                    </span>
                    <div className="flex gap-2 mt-0.5">
                      <input
                        readOnly
                        value={unifiedWebhookUrl}
                        className="flex-1 min-w-0 h-9 px-3 rounded-xl bg-white border border-[#c4c7c5] text-xs font-mono"
                      />
                      <button
                        type="button"
                        onClick={() => void copyText('unified-webhook', unifiedWebhookUrl)}
                        className="px-3 rounded-xl bg-white border border-[#c4c7c5] hover:bg-[#e8edf5] text-xs font-medium inline-flex items-center gap-1 shrink-0"
                      >
                        {copiedKey === 'unified-webhook' ? (
                          <Check className="w-3.5 h-3.5 text-[#137333]" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        {copiedKey === 'unified-webhook' ? t(lang, 'কপি', 'Copied') : t(lang, 'কপি', 'Copy')}
                      </button>
                    </div>
                  </div>
                  <div>
                    <span className="text-[11px] text-[#5f6368]">Verify Token</span>
                    <div className="flex gap-2 mt-0.5">
                      <input
                        value={formState.verifyToken}
                        onChange={(e) =>
                          setFormState((prev) => ({ ...prev, verifyToken: e.target.value }))
                        }
                        className="flex-1 min-w-0 h-9 px-3 rounded-xl bg-white border border-[#c4c7c5] text-xs font-mono"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setFormState((prev) => ({
                            ...prev,
                            verifyToken: generateVerifyToken(editingDef.id),
                          }))
                        }
                        className="px-2.5 rounded-xl bg-white border border-[#c4c7c5] hover:bg-[#e8edf5] text-xs text-[#444746]"
                      >
                        {t(lang, 'নতুন', 'New')}
                      </button>
                      <button
                        type="button"
                        onClick={() => void copyText('verify', formState.verifyToken)}
                        className="px-3 rounded-xl bg-white border border-[#c4c7c5] hover:bg-[#e8edf5] text-xs font-medium inline-flex items-center gap-1 shrink-0"
                      >
                        {copiedKey === 'verify' ? (
                          <Check className="w-3.5 h-3.5 text-[#137333]" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        {copiedKey === 'verify' ? t(lang, 'কপি', 'Copied') : t(lang, 'কপি', 'Copy')}
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              {/* Step 3: AI Automation Rules */}
              <div className="space-y-2.5">
                <p className="text-xs font-semibold text-[#0b57d0] uppercase tracking-wide">
                  {t(lang, 'ধাপ ৩: প্রোডাক্ট AI অটোমেশন', 'Step 3: AI Product Handling')}
                </p>
                <label className="flex items-start gap-2.5 text-xs text-[#1f1f1f] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formState.autoReplyProducts}
                    onChange={(e) =>
                      setFormState((prev) => ({ ...prev, autoReplyProducts: e.target.checked }))
                    }
                    className="mt-0.5 rounded border-[#c4c7c5]"
                  />
                  <span>
                    {t(
                      lang,
                      'প্রোডাক্টের দাম, স্টক, সাইজ ও ডেলিভারি চার্জ জিজ্ঞাসা করলে AI অটো-রিপ্লাই দেবে',
                      'Auto-reply to product price, stock, size, and delivery questions from live catalog'
                    )}
                  </span>
                </label>
                <label className="flex items-start gap-2.5 text-xs text-[#1f1f1f] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formState.autoCollectOrders}
                    onChange={(e) =>
                      setFormState((prev) => ({ ...prev, autoCollectOrders: e.target.checked }))
                    }
                    className="mt-0.5 rounded border-[#c4c7c5]"
                  />
                  <span>
                    {t(
                      lang,
                      'কাস্টমারের নাম, ফোন ও ঠিকানা নিয়ে অটো অর্ডার কনফার্মেশন সংগ্রহ করবে',
                      'Automatically collect Name, Phone, and Address for Cash on Delivery orders'
                    )}
                  </span>
                </label>
                <label className="flex items-start gap-2.5 text-xs text-[#1f1f1f] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formState.autoHandoffComplaints}
                    onChange={(e) =>
                      setFormState((prev) => ({
                        ...prev,
                        autoHandoffComplaints: e.target.checked,
                      }))
                    }
                    className="mt-0.5 rounded border-[#c4c7c5]"
                  />
                  <span>
                    {t(
                      lang,
                      'অভিযোগ, রিফান্ড বা অ্যাডমিন চাইলে সাথে সাথে হিউম্যান হ্যান্ডঅফে পাঠাবে',
                      'Automatically escalate complaints, refunds, or manager requests to human agents'
                    )}
                  </span>
                </label>
                {editingDef.id === 'facebook_page' && (
                  <div className="space-y-2.5">
                    <label className="flex items-start gap-2.5 text-xs text-[#1f1f1f] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={formState.commentAutoDm}
                        onChange={(e) =>
                          setFormState((prev) => ({ ...prev, commentAutoDm: e.target.checked }))
                        }
                        className="mt-0.5 rounded border-[#c4c7c5]"
                      />
                      <span>
                        {t(
                          lang,
                          'ফেসবুক পোস্ট কমেন্টে ("Price?") রিপ্লাই দেওয়ার পাশাপাশি ইনবক্সে দাম পাঠাতে বলবে',
                          'Reply to Facebook post comments ("Price?") and invite customers to inbox'
                        )}
                      </span>
                    </label>
                    <div className="p-3 rounded-xl bg-[#eef2f8] border border-[#d3e3fd] space-y-2">
                      <label className="block space-y-1">
                        <span className="text-[11px] font-semibold text-[#041e49]">
                          {t(lang, 'Meta Commerce Catalog ID (ঐচ্ছিক)', 'Meta Commerce Catalog ID (Optional)')}
                        </span>
                        <input
                          value={formState.catalogId || ''}
                          onChange={(e) =>
                            setFormState((prev) => ({ ...prev, catalogId: e.target.value }))
                          }
                          placeholder={t(
                            lang,
                            'ফাঁকা রাখলে Page থেকে অটো-ডিটেক্ট হবে',
                            'Leave blank to auto-detect from Page ID'
                          )}
                          className="w-full h-9 px-3 rounded-lg bg-white border border-[#c2d7fa] text-xs font-mono"
                        />
                      </label>
                      <label className="flex items-start gap-2 text-xs text-[#041e49] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={Boolean(formState.autoSyncCatalog)}
                          onChange={(e) =>
                            setFormState((prev) => ({ ...prev, autoSyncCatalog: e.target.checked }))
                          }
                          className="mt-0.5 accent-[#0b57d0]"
                        />
                        <span>
                          {t(
                            lang,
                            'সংরক্ষণের পর Facebook Catalog থেকে সব প্রোডাক্ট অটো-ফেচ করুন (catalog_management টোকেন প্রয়োজন)',
                            'Auto-fetch products from Facebook Catalog after saving (requires catalog_management token)'
                          )}
                        </span>
                      </label>
                    </div>
                  </div>
                )}

                {/* Feature #1: Per-Channel AI Greeting, Tone Override & Office Hours */}
                <div className="pt-3 mt-2 border-t border-[#e0e3e7] space-y-3">
                  <p className="text-xs font-semibold text-[#0b57d0] uppercase tracking-wide">
                    {t(lang, 'চ্যানেল-ভিত্তিক AI নিয়ম (ঐচ্ছিক)', 'Channel-Specific AI Rules (Optional)')}
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <label className="block space-y-1">
                      <span className="text-xs font-medium text-[#444746]">
                        {t(lang, 'কাস্টম ওয়েলকাম মেসেজ', 'Custom Greeting')}
                      </span>
                      <input
                        value={formState.greetingMessage || ''}
                        onChange={(e) =>
                          setFormState((prev) => ({ ...prev, greetingMessage: e.target.value }))
                        }
                        placeholder={t(lang, 'আসসালামু আলাইকুম! কীভাবে সাহায্য করতে পারি?', 'Hi! How can we help today?')}
                        className="w-full h-9 px-3 rounded-xl border border-[#c4c7c5] text-xs"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-xs font-medium text-[#444746]">
                        {t(lang, 'AI রিপ্লাই টোন', 'Auto-Reply Tone Override')}
                      </span>
                      <select
                        value={formState.autoReplyTone || 'inherit'}
                        onChange={(e) =>
                          setFormState((prev) => ({
                            ...prev,
                            autoReplyTone: e.target.value as ChannelIntegrationConfig['autoReplyTone'],
                          }))
                        }
                        className="w-full h-9 px-3 rounded-xl border border-[#c4c7c5] bg-white text-xs"
                      >
                        <option value="inherit">{t(lang, 'শপ ডিফল্ট ব্যবহার করুন', 'Use workspace default')}</option>
                        <option value="friendly">{t(lang, 'বন্ধুসুলভ (Friendly)', 'Friendly')}</option>
                        <option value="professional">{t(lang, 'পেশাদার (Professional)', 'Professional')}</option>
                        <option value="sales">{t(lang, 'সেলস-ফোকাসড (Sales)', 'Sales-focused')}</option>
                      </select>
                    </label>
                  </div>

                  <div className="flex flex-wrap items-center gap-3 p-3 rounded-xl bg-[#f8f9fa] border border-[#e0e3e7]">
                    <label className="inline-flex items-center gap-2 text-xs text-[#1f1f1f] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(formState.officeHoursOnly)}
                        onChange={(e) =>
                          setFormState((prev) => ({ ...prev, officeHoursOnly: e.target.checked }))
                        }
                        className="accent-[#0b57d0]"
                      />
                      {t(lang, 'অফিস আওয়ার সময়সীমা চালু রাখুন', 'Restrict auto-reply to office hours')}
                    </label>
                    {formState.officeHoursOnly && (
                      <div className="flex items-center gap-2 text-xs">
                        <input
                          type="time"
                          aria-label="Office hours start"
                          value={formState.officeHoursStart || '09:00'}
                          onChange={(e) =>
                            setFormState((prev) => ({ ...prev, officeHoursStart: e.target.value }))
                          }
                          className="h-8 px-2 rounded-lg border border-[#c4c7c5] bg-white text-xs font-mono"
                        />
                        <span className="text-[#5f6368]">–</span>
                        <input
                          type="time"
                          aria-label="Office hours end"
                          value={formState.officeHoursEnd || '22:00'}
                          onChange={(e) =>
                            setFormState((prev) => ({ ...prev, officeHoursEnd: e.target.value }))
                          }
                          className="h-8 px-2 rounded-lg border border-[#c4c7c5] bg-white text-xs font-mono"
                        />
                      </div>
                    )}
                  </div>
                </div>
              </div>

              <div className="pt-2 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setEditingDef(null)}
                  className="px-4 py-2 rounded-full border border-[#c4c7c5] text-sm font-medium text-[#444746] hover:bg-[#f3f6fc]"
                >
                  {t(lang, 'বাতিল', 'Cancel')}
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 rounded-full bg-[#0b57d0] hover:bg-[#0842a0] text-white text-sm font-medium disabled:opacity-60"
                >
                  {saving
                    ? t(lang, 'সংরক্ষণ হচ্ছে...', 'Connecting...')
                    : t(lang, 'সংরক্ষণ ও চালু করুন', 'Save & Connect')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
}
