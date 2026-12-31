import type { LanguageCode } from '../types';
import type { ChannelIntegrationsMap, SocialChannelId } from './channels';

export type LiveWebhookTestEventType = 'facebook_comment' | 'messenger_dm' | 'whatsapp_dm';

export interface WebhookReadinessItem {
  id: string;
  labelBn: string;
  labelEn: string;
  status: 'ok' | 'warn' | 'error';
  detailBn: string;
  detailEn: string;
}

export interface WebhookTestStepResult {
  id: string;
  labelBn: string;
  labelEn: string;
  status: 'ok' | 'warn' | 'error';
  detailBn: string;
  detailEn: string;
}

export interface LiveWebhookTestResponse {
  ok: boolean;
  eventType: LiveWebhookTestEventType;
  targetChannel: SocialChannelId;
  pageIdUsed: string;
  routingMatched: boolean;
  outboundReady: boolean;
  syncedProducts: number;
  inboxQueued: boolean;
  steps: WebhookTestStepResult[];
  event?: {
    id: string;
    channel: SocialChannelId;
    senderName: string;
    incomingText: string;
    replyText: string;
    intent: string;
    matchedProductName: string;
    isComment: boolean;
    createdAt: string;
  };
  readiness?: {
    metaAppSecretConfigured: boolean;
    syncedProducts: number;
    facebookPageConnected: boolean;
    messengerConnected: boolean;
    whatsappConnected?: boolean;
    lastMetaDiagnostic: {
      at: string;
      status: 'processed' | 'unmatched_account' | 'ignored_non_message' | 'invalid_signature';
      channel?: SocialChannelId;
      recipientId?: string;
      processedCount?: number;
      error?: string;
    } | null;
  };
  error?: string;
}

/** Builds a real Meta Graph API webhook payload for a Page feed comment, Messenger DM, or WhatsApp Cloud API DM. */
export function buildSampleMetaWebhookPayload(
  eventType: LiveWebhookTestEventType,
  input: {
    pageId: string;
    senderId?: string;
    senderName?: string;
    message: string;
    commentId?: string;
    postId?: string;
  }
): Record<string, unknown> {
  const cleanPageId = String(input.pageId || '').trim() || '100000000000001';
  const cleanSenderId = String(input.senderId || '').trim() || `test_user_${Date.now().toString().slice(-6)}`;
  const cleanSenderName = String(input.senderName || '').trim() || 'Test Customer';
  const cleanMessage = String(input.message || '').trim() || 'এই প্রোডাক্টটির দাম কত?';

  if (eventType === 'whatsapp_dm') {
    const waFrom = cleanSenderId.replace(/\D/g, '') || '8801711122334';
    return {
      object: 'whatsapp_business_account',
      entry: [
        {
          id: `waba_${cleanPageId}`,
          changes: [
            {
              field: 'messages',
              value: {
                messaging_product: 'whatsapp',
                metadata: {
                  display_phone_number: '+8801711000000',
                  phone_number_id: cleanPageId,
                },
                contacts: [
                  {
                    profile: { name: cleanSenderName },
                    wa_id: waFrom,
                  },
                ],
                messages: [
                  {
                    from: waFrom,
                    id: `wamid.test_${Date.now()}`,
                    timestamp: String(Math.floor(Date.now() / 1000)),
                    type: 'text',
                    text: { body: cleanMessage },
                  },
                ],
              },
            },
          ],
        },
      ],
    };
  }

  if (eventType === 'facebook_comment') {
    const commentId = String(input.commentId || '').trim() || `${cleanPageId}_cmt_${Date.now().toString().slice(-6)}`;
    const postId = String(input.postId || '').trim() || `${cleanPageId}_post_01`;
    return {
      object: 'page',
      entry: [
        {
          id: cleanPageId,
          time: Math.floor(Date.now() / 1000),
          changes: [
            {
              field: 'feed',
              value: {
                item: 'comment',
                verb: 'add',
                comment_id: commentId,
                post_id: postId,
                from: {
                  id: cleanSenderId,
                  name: cleanSenderName,
                },
                message: cleanMessage,
                created_time: Math.floor(Date.now() / 1000),
              },
            },
          ],
        },
      ],
    };
  }

  return {
    object: 'page',
    entry: [
      {
        id: cleanPageId,
        time: Math.floor(Date.now() / 1000),
        messaging: [
          {
            sender: { id: cleanSenderId },
            recipient: { id: cleanPageId },
            timestamp: Date.now(),
            message: {
              mid: `mid.test_${Date.now()}`,
              text: cleanMessage,
            },
          },
        ],
      },
    ],
  };
}

/** Evaluates whether Facebook Page comment, Messenger inbox, or WhatsApp webhooks are ready for live traffic. */
export function evaluateChannelWebhookReadiness(input: {
  channels?: ChannelIntegrationsMap;
  eventType: LiveWebhookTestEventType;
  metaAppSecretConfigured?: boolean;
  syncedProducts: number;
  serverSecretActive?: Partial<Record<SocialChannelId, boolean>>;
}): WebhookReadinessItem[] {
  const targetChannel: SocialChannelId =
    input.eventType === 'whatsapp_dm'
      ? 'whatsapp'
      : input.eventType === 'facebook_comment'
        ? 'facebook_page'
        : 'messenger';
  const cfg = input.channels?.[targetChannel];
  const siblingChannel: SocialChannelId | undefined =
    targetChannel === 'facebook_page'
      ? 'messenger'
      : targetChannel === 'messenger'
        ? 'facebook_page'
        : undefined;
  const siblingCfg = siblingChannel ? input.channels?.[siblingChannel] : undefined;
  const effectivePageId = String(cfg?.accountId || siblingCfg?.accountId || '').trim();
  const hasEnabled = Boolean(cfg?.enabled);
  const hasSiblingEnabled = Boolean(siblingCfg?.enabled);
  const serverHasDirectOrSibling =
    targetChannel === 'whatsapp'
      ? input.serverSecretActive?.whatsapp
      : Boolean(
          input.serverSecretActive?.[targetChannel] ||
            (siblingChannel ? input.serverSecretActive?.[siblingChannel] : false)
        );
  const hasToken =
    input.serverSecretActive !== undefined
      ? Boolean(serverHasDirectOrSibling)
      : Boolean(cfg?.secretConfigured || siblingCfg?.secretConfigured);
  const tokenWasSavedBeforeReset =
    input.serverSecretActive !== undefined &&
    !hasToken &&
    Boolean(cfg?.secretConfigured || siblingCfg?.secretConfigured);
  const hasVerifyToken = Boolean(String(cfg?.verifyToken || siblingCfg?.verifyToken || '').trim());
  const channelLabelBn =
    targetChannel === 'whatsapp'
      ? 'WhatsApp'
      : targetChannel === 'facebook_page'
        ? 'Facebook Page'
        : 'Messenger';
  const channelLabelEn = channelLabelBn;

  const items: WebhookReadinessItem[] = [
    {
      id: 'channel_enabled',
      labelBn: `${channelLabelBn} চ্যানেল`,
      labelEn: `${channelLabelEn} Channel`,
      status: hasEnabled ? 'ok' : hasSiblingEnabled ? 'warn' : 'error',
      detailBn: hasEnabled
        ? 'চালু (Connected)'
        : hasSiblingEnabled
          ? 'বন্ধ — তবে অন্য পেজ কার্ড চালু আছে'
          : 'বন্ধ — আগে কানেক্ট করুন',
      detailEn: hasEnabled
        ? 'Connected & enabled'
        : hasSiblingEnabled
          ? 'Disabled — enable this card for outbound replies'
          : 'Disconnected — connect channel first',
    },
    {
      id: 'page_id',
      labelBn: targetChannel === 'whatsapp' ? 'Phone Number ID' : 'Numeric Page ID',
      labelEn: targetChannel === 'whatsapp' ? 'Phone Number ID' : 'Numeric Page ID',
      status: effectivePageId ? 'ok' : 'error',
      detailBn: effectivePageId
        ? effectivePageId
        : targetChannel === 'whatsapp'
          ? 'WhatsApp Phone Number ID দেওয়া হয়নি'
          : 'Page ID দেওয়া হয়নি',
      detailEn: effectivePageId
        ? effectivePageId
        : targetChannel === 'whatsapp'
          ? 'Missing WhatsApp Phone Number ID'
          : 'Missing Facebook Page ID',
    },
    {
      id: 'access_token',
      labelBn: targetChannel === 'whatsapp' ? 'WhatsApp System Token' : 'Page Access Token',
      labelEn: targetChannel === 'whatsapp' ? 'WhatsApp System Token' : 'Page Access Token',
      status: hasToken ? 'ok' : tokenWasSavedBeforeReset ? 'error' : 'warn',
      detailBn: hasToken
        ? 'লাইভ সার্ভারে টোকেন সক্রিয়'
        : tokenWasSavedBeforeReset
          ? 'সার্ভার পাবলিশ/রিস্টার্টে টোকেন মুছে গেছে — পুনরায় সেভ করুন'
          : 'সেভ নেই (লাইভ রিপ্লাই পাঠাতে টোকেন দিন)',
      detailEn: hasToken
        ? 'Active on live server'
        : tokenWasSavedBeforeReset
          ? 'Token cleared on publish/restart — re-enter token on server'
          : 'Not saved (needed to send live outbound replies)',
    },
    {
      id: 'verify_token',
      labelBn: 'Webhook Verify Token',
      labelEn: 'Webhook Verify Token',
      status: hasVerifyToken ? 'ok' : 'warn',
      detailBn: hasVerifyToken ? 'কনফিগার করা আছে' : 'Meta ভেরিফিকেশনের জন্য Verify Token দিন',
      detailEn: hasVerifyToken ? 'Configured' : 'Set a Verify Token for Meta verification',
    },
    {
      id: 'app_secret',
      labelBn: 'META_APP_SECRET (সার্ভার)',
      labelEn: 'META_APP_SECRET (Server)',
      status: input.metaAppSecretConfigured === undefined ? 'warn' : input.metaAppSecretConfigured ? 'ok' : 'warn',
      detailBn:
        input.metaAppSecretConfigured === undefined
          ? 'স্ট্যাটাস চেক করতে টেস্ট বা চেক চালান'
          : input.metaAppSecretConfigured
            ? 'সিগনেচার যাচাই সক্রিয়'
            : 'সেট নেই (লাইভ নিরাপত্তার জন্য Super Admin সেট করবেন)',
      detailEn:
        input.metaAppSecretConfigured === undefined
          ? 'Run status check to verify'
          : input.metaAppSecretConfigured
            ? 'HMAC signature check active'
            : 'Not set (Super Admin should configure for live security)',
    },
    {
      id: 'catalog_sync',
      labelBn: 'সিঙ্ক করা প্রোডাক্ট ক্যাটালগ',
      labelEn: 'Synced Product Catalog',
      status: input.syncedProducts > 0 ? 'ok' : 'warn',
      detailBn:
        input.syncedProducts > 0
          ? `${input.syncedProducts}টি প্রোডাক্ট AI-তে সিঙ্কড`
          : '0টি প্রোডাক্ট সিঙ্কড — প্রোডাক্ট সিঙ্ক করুন',
      detailEn:
        input.syncedProducts > 0
          ? `${input.syncedProducts} product(s) synced for AI replies`
          : '0 synced products — sync catalog for price/stock answers',
    },
  ];

  return items;
}

export function formatWebhookTestSummary(result: LiveWebhookTestResponse, lang: LanguageCode): string {
  const hasError = result.steps.some((s) => s.status === 'error');
  const hasWarn = result.steps.some((s) => s.status === 'warn');
  if (hasError) {
    return lang === 'bn'
      ? 'টেস্টে সমস্যা পাওয়া গেছে — নিচের লাল ধাপটি দেখে ঠিক করুন।'
      : 'Test completed with blocking issues — check the highlighted step below.';
  }
  if (hasWarn) {
    return lang === 'bn'
      ? 'ইভেন্ট ও ইনবক্স সিঙ্ক সফল! লাইভ রিপ্লাই পাঠানোর আগে হলুদ ধাপগুলো নিশ্চিত করুন।'
      : 'Event & inbox sync passed! Review the yellow warning items before going fully live.';
  }
  return lang === 'bn'
    ? 'সব ধাপ সফল! ওয়েবহুক রাউটিং, AI রিপ্লাই ও ইনবক্স সিঙ্ক সম্পূর্ণ সচল।'
    : 'All checks passed! Webhook routing, AI reply, and inbox sync are working cleanly.';
}
