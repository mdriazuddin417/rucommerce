export type SocialChannelId = 'facebook_page' | 'messenger' | 'whatsapp' | 'instagram';

export interface ChannelIntegrationConfig {
  enabled: boolean;
  accountName: string;
  accountId: string;
  verifyToken: string;
  autoReplyProducts: boolean;
  autoCollectOrders: boolean;
  autoHandoffComplaints: boolean;
  commentAutoDm: boolean;
  secretConfigured: boolean;
  connectedAt: string;
  lastWebhookAt?: string;
  lastPingAt?: string;
  greetingMessage?: string;
  autoReplyTone?: 'inherit' | 'friendly' | 'professional' | 'sales';
  officeHoursOnly?: boolean;
  officeHoursStart?: string;
  officeHoursEnd?: string;
  catalogId?: string;
  autoSyncCatalog?: boolean;
  /** Optional WhatsApp order-alert recipient phone (digits with country code, e.g. 8801711000000) */
  notifyTo?: string;
  /** Optional approved WhatsApp Cloud API template name for new-order alerts */
  templateName?: string;
  /** Optional template language code (e.g. en_US, bn) */
  templateLang?: string;
  /** Server-issued AES-256-GCM ciphertext backup (never plaintext) so published restarts rehydrate when CHANNEL_TOKEN_ENCRYPTION_KEY is set */
  encryptedTokenBackup?: string;
}

export type ChannelIntegrationsMap = Partial<Record<SocialChannelId, ChannelIntegrationConfig>>;

export interface ChannelMetaDefinition {
  id: SocialChannelId;
  name: string;
  subtitleBn: string;
  subtitleEn: string;
  inboxChannel: 'messenger' | 'instagram' | 'whatsapp' | 'comment';
  idLabelBn: string;
  idLabelEn: string;
  idPlaceholder: string;
  namePlaceholder: string;
  tokenLabelBn: string;
  tokenLabelEn: string;
  webhookFieldHintBn: string;
  webhookFieldHintEn: string;
  accentBg: string;
  accentText: string;
  sampleMessageBn: string;
  sampleMessageEn: string;
}

export const SOCIAL_CHANNEL_DEFINITIONS: ChannelMetaDefinition[] = [
  {
    id: 'facebook_page',
    name: 'Facebook Page',
    subtitleBn: 'পোস্ট কমেন্ট ও অটো-ইনবক্স রিপ্লাই',
    subtitleEn: 'Post comments & auto-DM replies',
    inboxChannel: 'comment',
    idLabelBn: 'Facebook Page ID',
    idLabelEn: 'Facebook Page ID',
    idPlaceholder: 'e.g., 104829104928172',
    namePlaceholder: 'e.g., kinboi Shop Official',
    tokenLabelBn: 'Page Access Token (ঐচ্ছিক)',
    tokenLabelEn: 'Page Access Token (Optional)',
    webhookFieldHintBn: 'Meta App → Messenger/Page Webhooks → "feed" সাবস্ক্রাইব করুন।',
    webhookFieldHintEn: 'Meta App → Page Webhooks → Subscribe to "feed" comments.',
    accentBg: 'bg-[#e8f0fe]',
    accentText: 'text-[#0b57d0]',
    sampleMessageBn: 'এই কুর্তিটার দাম কত? M সাইজ হবে কি?',
    sampleMessageEn: 'Price please? Is size M in stock?',
  },
  {
    id: 'messenger',
    name: 'Facebook Messenger',
    subtitleBn: '২৪/৭ ইনবক্স চ্যাট ও অর্ডার কালেকশন',
    subtitleEn: '24/7 inbox replies & order capture',
    inboxChannel: 'messenger',
    idLabelBn: 'Messenger Page ID',
    idLabelEn: 'Messenger Page ID',
    idPlaceholder: 'e.g., 104829104928172',
    namePlaceholder: 'e.g., kinboi Shop Messenger',
    tokenLabelBn: 'Page Access Token (ঐচ্ছিক)',
    tokenLabelEn: 'Page Access Token (Optional)',
    webhookFieldHintBn: 'Meta App → Messenger Webhooks → "messages" ও "messaging_postbacks" চালু করুন।',
    webhookFieldHintEn: 'Meta App → Messenger Webhooks → Subscribe to "messages".',
    accentBg: 'bg-[#ede7f6]',
    accentText: 'text-[#5e35b1]',
    sampleMessageBn: 'আমি নেভি পাঞ্জাবি ৪২ সাইজ ২টা অর্ডার করতে চাই। মিরপুর-১০, ঢাকা। ফোন ০১৭১১১২২৩৩৪।',
    sampleMessageEn: 'I want to order 1 Navy Panjabi size 42 to Mirpur-10, Dhaka. Phone 01711122334.',
  },
  {
    id: 'whatsapp',
    name: 'WhatsApp Messenger',
    subtitleBn: 'WhatsApp Business Cloud API অটো-রিপ্লাই',
    subtitleEn: 'WhatsApp Business Cloud API replies',
    inboxChannel: 'whatsapp',
    idLabelBn: 'WhatsApp Phone Number ID',
    idLabelEn: 'WhatsApp Phone Number ID',
    idPlaceholder: 'e.g., 289401293847102',
    namePlaceholder: 'e.g., +880 1711-000000',
    tokenLabelBn: 'Permanent System Token (ঐচ্ছিক)',
    tokenLabelEn: 'Permanent Access Token (Optional)',
    webhookFieldHintBn: 'Meta App → WhatsApp → Configuration → Callback URL ও Verify Token বসিয়ে "messages" সাবস্ক্রাইব করুন।',
    webhookFieldHintEn: 'Meta App → WhatsApp → Configuration → Paste Callback URL & Verify Token, subscribe "messages".',
    accentBg: 'bg-[#e6f4ea]',
    accentText: 'text-[#137333]',
    sampleMessageBn: 'ভাই সাদা কটন টি-শার্ট XL সাইজ আছে? ঢাকার বাইরে ডেলিভারি চার্জ কত?',
    sampleMessageEn: 'Is the oversized cotton T-shirt available in XL? Delivery fee outside Dhaka?',
  },
  {
    id: 'instagram',
    name: 'Instagram',
    subtitleBn: 'ইনস্টাগ্রাম DM ও কমেন্ট রিপ্লাই',
    subtitleEn: 'Instagram DMs & story replies',
    inboxChannel: 'instagram',
    idLabelBn: 'Instagram Business Account ID',
    idLabelEn: 'Instagram Business Account ID',
    idPlaceholder: 'e.g., 17841400991234567',
    namePlaceholder: 'e.g., @kinboishopbd',
    tokenLabelBn: 'IG Graph Access Token (ঐচ্ছিক)',
    tokenLabelEn: 'IG Graph Access Token (Optional)',
    webhookFieldHintBn: 'Meta App → Instagram Webhooks → "messages" ও "comments" সাবস্ক্রাইব করুন।',
    webhookFieldHintEn: 'Meta App → Instagram Webhooks → Subscribe to "messages" and "comments".',
    accentBg: 'bg-[#fce8e6]',
    accentText: 'text-[#c5221f]',
    sampleMessageBn: 'ভিটামিন সি সিরামটা অরিজিনাল? দাম কত এবং ক্যাশ অন ডেলিভারি হবে?',
    sampleMessageEn: 'Is the Vitamin C Serum authentic? What is the price with COD?',
  },
];

export function generateVerifyToken(channel: SocialChannelId): string {
  const rand = Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 6);
  const prefix =
    channel === 'facebook_page'
      ? 'fbp'
      : channel === 'messenger'
        ? 'msg'
        : channel === 'whatsapp'
          ? 'wa'
          : 'ig';
  return `aip_${prefix}_${rand}`.slice(0, 40);
}

export function createDefaultChannelConfig(channel: SocialChannelId): ChannelIntegrationConfig {
  return {
    enabled: false,
    accountName: '',
    accountId: '',
    verifyToken: generateVerifyToken(channel),
    autoReplyProducts: true,
    autoCollectOrders: true,
    autoHandoffComplaints: true,
    commentAutoDm: channel === 'facebook_page',
    secretConfigured: false,
    connectedAt: '',
  };
}

export function buildWebhookUrl(origin: string, shopKey: string): string {
  const cleanOrigin = origin.replace(/\/+$/, '');
  const cleanKey = encodeURIComponent(shopKey || 'apk_dhakacraft_demo01');
  return `${cleanOrigin}/api/webhooks/meta/${cleanKey}`;
}

export function buildUnifiedWebhookUrl(origin: string): string {
  const cleanOrigin = origin.replace(/\/+$/, '');
  return `${cleanOrigin}/api/webhooks/meta`;
}

export function validateChannelConnectInput(input: {
  channel: SocialChannelId;
  accountName: string;
  accountId: string;
  verifyToken: string;
}): { ok: boolean; error?: string } {
  const validChannels: SocialChannelId[] = ['facebook_page', 'messenger', 'whatsapp', 'instagram'];
  if (!validChannels.includes(input.channel)) {
    return { ok: false, error: 'Unsupported channel selected.' };
  }
  if (!input.accountName.trim()) {
    return { ok: false, error: 'Account / Page name is required.' };
  }
  if (!input.accountId.trim()) {
    return { ok: false, error: 'Platform Account / Page / Phone Number ID is required.' };
  }
  if (!/^[a-zA-Z0-9._@+\-\s]{3,120}$/.test(input.accountId.trim())) {
    return { ok: false, error: 'Account ID contains unsupported characters.' };
  }
  if (input.verifyToken.trim().length < 6) {
    return { ok: false, error: 'Verify token must be at least 6 characters.' };
  }
  return { ok: true };
}

export function countConnectedChannels(channels?: ChannelIntegrationsMap): number {
  if (!channels) return 0;
  return SOCIAL_CHANNEL_DEFINITIONS.filter((def) => channels[def.id]?.enabled).length;
}

export interface NormalizedWebhookEvent {
  messageId?: string;
  timestamp?: string;
  channel: SocialChannelId;
  externalSenderId: string;
  senderName: string;
  recipientId: string;
  fallbackRecipientId?: string;
  text: string;
  isComment: boolean;
  commentId?: string;
}

/**
 * Parses real Meta Webhook JSON payloads for:
 * - Facebook Page comments (object: 'page', entry[].changes[].field === 'feed')
 * - Facebook Messenger DMs (object: 'page', entry[].messaging[])
 * - Instagram DMs & comments (object: 'instagram')
 * - WhatsApp Cloud API messages (object: 'whatsapp_business_account')
 */
export function parseMetaWebhookPayload(payload: unknown): NormalizedWebhookEvent[] {
  if (!payload || typeof payload !== 'object') return [];
  const body = payload as Record<string, unknown>;
  const objectType = typeof body.object === 'string' ? body.object : '';
  const entries = Array.isArray(body.entry) ? body.entry : [];
  const events: NormalizedWebhookEvent[] = [];

  for (const rawEntry of entries) {
    if (!rawEntry || typeof rawEntry !== 'object') continue;
    const entry = rawEntry as Record<string, unknown>;
    const entryId = typeof entry.id === 'string' ? entry.id : '';

    // 1. Facebook Messenger or Instagram DMs (entry.messaging[])
    if (Array.isArray(entry.messaging)) {
      for (const rawMsg of entry.messaging) {
        if (!rawMsg || typeof rawMsg !== 'object') continue;
        const msgEvent = rawMsg as Record<string, unknown>;
        const sender = (msgEvent.sender as Record<string, unknown> | undefined) || {};
        const recipient = (msgEvent.recipient as Record<string, unknown> | undefined) || {};
        const message = (msgEvent.message as Record<string, unknown> | undefined) || {};
        const postback = (msgEvent.postback as Record<string, unknown> | undefined) || {};
        const quickReply = (message.quick_reply as Record<string, unknown> | undefined) || {};
        if (message.is_echo === true || (entryId && sender.id === entryId)) continue;
        const text =
          (typeof postback.payload === 'string' && /^RU:(?:order:|details:|more$|confirm:|cancel:)/.test(postback.payload) && postback.payload) ||
          (typeof message.text === 'string' && message.text.trim()) ||
          (typeof postback.title === 'string' && postback.title.trim()) ||
          (typeof postback.payload === 'string' && postback.payload.trim()) ||
          (typeof quickReply.payload === 'string' && quickReply.payload.trim()) ||
          '';
        if (!text) continue;
        events.push({
          channel: objectType === 'instagram' ? 'instagram' : 'messenger',
          messageId: String(message.mid || postback.mid || '') || undefined,
          timestamp: String(msgEvent.timestamp || '') || undefined,
          externalSenderId: typeof sender.id === 'string' ? sender.id : 'unknown',
          senderName: typeof sender.id === 'string' ? `Customer ${sender.id.slice(-4)}` : 'Customer',
          recipientId: typeof recipient.id === 'string' ? recipient.id : entryId,
          fallbackRecipientId: entryId || undefined,
          text,
          isComment: false,
        });
      }
    }

    // 2. Changes array: WhatsApp Cloud API, Facebook Page comments, Instagram comments
    if (Array.isArray(entry.changes)) {
      for (const rawChange of entry.changes) {
        if (!rawChange || typeof rawChange !== 'object') continue;
        const change = rawChange as Record<string, unknown>;
        const field = typeof change.field === 'string' ? change.field : '';
        const value = (change.value as Record<string, unknown> | undefined) || {};

        if (objectType === 'whatsapp_business_account' || field === 'messages') {
          const messages = Array.isArray(value.messages) ? value.messages : [];
          const contacts = Array.isArray(value.contacts) ? value.contacts : [];
          const metadata = (value.metadata as Record<string, unknown> | undefined) || {};
          const phoneNumberId =
            typeof metadata.phone_number_id === 'string' && metadata.phone_number_id.trim()
              ? metadata.phone_number_id.trim()
              : entryId;

          for (const rawWa of messages) {
            if (!rawWa || typeof rawWa !== 'object') continue;
            const wa = rawWa as Record<string, unknown>;
            const from = typeof wa.from === 'string' ? wa.from : 'unknown';
            const textObj = (wa.text as Record<string, unknown> | undefined) || {};
            const buttonObj = (wa.button as Record<string, unknown> | undefined) || {};
            const interactiveObj = (wa.interactive as Record<string, unknown> | undefined) || {};
            const btnReply = (interactiveObj.button_reply as Record<string, unknown> | undefined) || {};
            const listReply = (interactiveObj.list_reply as Record<string, unknown> | undefined) || {};
            const imageObj = (wa.image as Record<string, unknown> | undefined) || {};
            const docObj = (wa.document as Record<string, unknown> | undefined) || {};
            const videoObj = (wa.video as Record<string, unknown> | undefined) || {};
            const text =
              (typeof textObj.body === 'string' && textObj.body.trim()) ||
              (typeof btnReply.title === 'string' && btnReply.title.trim()) ||
              (typeof listReply.title === 'string' && listReply.title.trim()) ||
              (typeof buttonObj.text === 'string' && buttonObj.text.trim()) ||
              (typeof imageObj.caption === 'string' && imageObj.caption.trim()) ||
              (typeof docObj.caption === 'string' && docObj.caption.trim()) ||
              (typeof videoObj.caption === 'string' && videoObj.caption.trim()) ||
              '';
            if (!text) continue;
            const matchedContact = contacts.find(
              (c): c is Record<string, unknown> =>
                Boolean(c && typeof c === 'object' && (c as Record<string, unknown>).wa_id === from)
            );
            const profile = (matchedContact?.profile as Record<string, unknown> | undefined) || {};
            events.push({
              channel: 'whatsapp',
              messageId: String(wa.id || '') || undefined,
              timestamp: String(wa.timestamp || '') || undefined,
              externalSenderId: from,
              senderName: typeof profile.name === 'string' ? profile.name : from,
              recipientId: phoneNumberId,
              fallbackRecipientId: entryId && entryId !== phoneNumberId ? entryId : undefined,
              text,
              isComment: false,
            });
          }
        } else if (field === 'feed' && value.item === 'comment' && value.verb === 'add') {
          const message = typeof value.message === 'string' ? value.message.trim() : '';
          if (!message) continue;
          const from = (value.from as Record<string, unknown> | undefined) || {};
          const fromId = typeof from.id === 'string' ? from.id : 'unknown';
          if (entryId && fromId === entryId) continue; // Ignore page's own comment reply
          events.push({
            channel: 'facebook_page',
            externalSenderId: fromId,
            senderName: typeof from.name === 'string' ? from.name : 'Facebook User',
            recipientId: entryId,
            text: message,
            isComment: true,
            commentId: typeof value.comment_id === 'string' ? value.comment_id : undefined,
          });
        } else if (objectType === 'instagram' && field === 'comments') {
          const text = typeof value.text === 'string' ? value.text.trim() : '';
          if (!text) continue;
          const from = (value.from as Record<string, unknown> | undefined) || {};
          if (entryId && from.id === entryId) continue;
          events.push({
            channel: 'instagram',
            externalSenderId: typeof from.id === 'string' ? from.id : 'unknown',
            senderName: typeof from.username === 'string' ? `@${from.username}` : 'Instagram User',
            recipientId: entryId,
            text,
            isComment: true,
            commentId: typeof value.id === 'string' ? value.id : undefined,
          });
        }
      }
    }
  }

  return events;
}

export interface ChannelOverviewEntry {
  shopKey: string;
  businessName: string;
  channel: SocialChannelId;
  enabled: boolean;
  accountName: string;
  accountId: string;
  secretConfigured: boolean;
  notifyToConfigured: boolean;
  lastWebhookAt: string;
  lastPingAt: string;
  connectedAt: string;
}

function normalizeAccountId(raw?: string): string {
  return String(raw || '').trim().toLowerCase();
}

/**
 * Prevents two different merchant workspaces from claiming the exact same active
 * Facebook Page ID, WhatsApp Phone Number ID, or Instagram Business Account ID.
 */
export function findConflictingChannelOwner(
  registry: Iterable<[string, ChannelIntegrationsMap]>,
  channel: SocialChannelId,
  accountId: string,
  excludeShopKey?: string
): string | null {
  const target = normalizeAccountId(accountId);
  if (!target) return null;
  for (const [shopKey, map] of registry) {
    if (excludeShopKey && shopKey === excludeShopKey) continue;
    const cfg = map?.[channel];
    if (!cfg || !cfg.enabled) continue;
    if (normalizeAccountId(cfg.accountId) === target) {
      return shopKey;
    }
  }
  return null;
}

/**
 * Routes an incoming Meta webhook event to its owning merchant workspace using
 * the Page ID, Messenger Page ID, WhatsApp Phone Number ID (with WABA fallback), or Instagram Account ID.
 * Falls back between `messenger` and `facebook_page` when a merchant connects one ID for both.
 */
export function resolveShopKeyByAccountId(
  registry: Iterable<[string, ChannelIntegrationsMap]>,
  channel: SocialChannelId,
  recipientId: string,
  fallbackRecipientId?: string
): string | null {
  const candidates = [normalizeAccountId(recipientId), normalizeAccountId(fallbackRecipientId)].filter(Boolean);
  if (candidates.length === 0) return null;

  const entries = Array.from(registry);
  for (const target of candidates) {
    for (const [shopKey, map] of entries) {
      const cfg = map?.[channel];
      if (cfg?.enabled && normalizeAccountId(cfg.accountId) === target) {
        return shopKey;
      }
    }

    // Fallback for Facebook Page <-> Messenger sharing the same numeric Page ID
    if (channel === 'messenger' || channel === 'facebook_page') {
      const sibling: SocialChannelId = channel === 'messenger' ? 'facebook_page' : 'messenger';
      for (const [shopKey, map] of entries) {
        const cfg = map?.[sibling];
        if (cfg?.enabled && normalizeAccountId(cfg.accountId) === target) {
          return shopKey;
        }
      }
    }
  }

  return null;
}

/** Resolves effective channel configuration with Facebook Page <-> Messenger sibling fallback when unconfigured. */
export function resolveEffectiveChannelConfig(
  map: ChannelIntegrationsMap | undefined,
  channel: SocialChannelId
): ChannelIntegrationConfig | undefined {
  if (!map) return undefined;
  const direct = map[channel];
  if (direct) return direct;
  if (channel === 'messenger') return map.facebook_page;
  if (channel === 'facebook_page') return map.messenger;
  return undefined;
}

/**
 * Resolves outbound WhatsApp Cloud API order-alert credentials strictly for a specific merchant.
 * Each merchant admin configures their own Phone Number ID, Access Token, alert recipient, and template in the dashboard.
 */
export function resolveWhatsAppAlertConfig(input: {
  tenantConfig?: ChannelIntegrationConfig;
  tenantToken?: string;
}): {
  source: 'tenant' | 'none';
  phoneId: string;
  token: string;
  notifyTo: string;
  templateName: string;
  templateLang: string;
} {
  const tenantPhoneId = String(input.tenantConfig?.accountId || '').trim();
  const tenantToken = String(input.tenantToken || '').trim();
  const tenantNotifyTo = String(input.tenantConfig?.notifyTo || '').replace(/\D/g, '');
  const tenantTemplateName = String(input.tenantConfig?.templateName || 'new_order_alert').trim() || 'new_order_alert';
  const tenantTemplateLang = String(input.tenantConfig?.templateLang || 'en_US').trim() || 'en_US';

  if (input.tenantConfig?.enabled && tenantPhoneId && tenantToken && tenantNotifyTo) {
    return {
      source: 'tenant',
      phoneId: tenantPhoneId,
      token: tenantToken,
      notifyTo: tenantNotifyTo,
      templateName: tenantTemplateName,
      templateLang: tenantTemplateLang,
    };
  }

  return {
    source: 'none',
    phoneId: tenantPhoneId,
    token: tenantToken,
    notifyTo: tenantNotifyTo,
    templateName: tenantTemplateName,
    templateLang: tenantTemplateLang,
  };
}

/**
 * Returns the trimmed per-merchant outbound channel token strictly for that tenant.
 * Allows Facebook Page <-> Messenger sibling token reuse for the same shop when sharing a Page.
 * Never falls back to global environment tokens or another merchant's credentials.
 */
export function resolveOutboundChannelToken(input: {
  channel: SocialChannelId;
  tenantConfig?: ChannelIntegrationConfig;
  tenantToken?: string;
  siblingConfig?: ChannelIntegrationConfig;
  siblingToken?: string;
}): string {
  if (input.tenantConfig) {
    if (!input.tenantConfig.enabled) return '';
    const direct = input.tenantToken ? input.tenantToken.trim() : '';
    if (direct) return direct;
    if ((input.channel === 'messenger' || input.channel === 'facebook_page') && input.siblingToken) {
      return input.siblingToken.trim();
    }
    return '';
  }
  if (
    (input.channel === 'messenger' || input.channel === 'facebook_page') &&
    input.siblingConfig?.enabled &&
    input.siblingToken
  ) {
    return input.siblingToken.trim();
  }
  return '';
}

/** Builds a token-free, verifyToken-free channel overview list for Super Admin monitoring. */
export function sanitizeChannelsOverview(
  registry: Iterable<[string, ChannelIntegrationsMap]>,
  businessNameLookup: (shopKey: string) => string
): ChannelOverviewEntry[] {
  const rows: ChannelOverviewEntry[] = [];
  for (const [shopKey, map] of registry) {
    if (!map) continue;
    const businessName = businessNameLookup(shopKey) || shopKey;
    for (const def of SOCIAL_CHANNEL_DEFINITIONS) {
      const cfg = map[def.id];
      if (!cfg) continue;
      rows.push({
        shopKey,
        businessName,
        channel: def.id,
        enabled: Boolean(cfg.enabled),
        accountName: String(cfg.accountName || ''),
        accountId: String(cfg.accountId || ''),
        secretConfigured: Boolean(cfg.secretConfigured),
        notifyToConfigured: Boolean(String(cfg.notifyTo || '').replace(/\D/g, '')),
        lastWebhookAt: String(cfg.lastWebhookAt || ''),
        lastPingAt: String(cfg.lastPingAt || ''),
        connectedAt: String(cfg.connectedAt || ''),
      });
    }
  }
  return rows;
}

