import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseMetaWebhookPayload } from './channels';
import {
  buildSampleMetaWebhookPayload,
  evaluateChannelWebhookReadiness,
  formatWebhookTestSummary,
} from './webhookLiveTest';

describe('webhookLiveTest helpers', () => {
  it('builds a valid Meta feed comment payload parsed by parseMetaWebhookPayload', () => {
    const payload = buildSampleMetaWebhookPayload('facebook_comment', {
      pageId: '104829104928172',
      senderId: 'user_999',
      senderName: 'Karim Uddin',
      message: 'এই পাঞ্জাবির দাম কত?',
    });
    const parsed = parseMetaWebhookPayload(payload);
    assert.equal(parsed.length, 1);
    assert.equal(parsed[0].channel, 'facebook_page');
    assert.equal(parsed[0].isComment, true);
    assert.equal(parsed[0].recipientId, '104829104928172');
    assert.equal(parsed[0].senderName, 'Karim Uddin');
    assert.equal(parsed[0].text, 'এই পাঞ্জাবির দাম কত?');
  });

  it('builds a valid Meta Messenger DM payload parsed by parseMetaWebhookPayload', () => {
    const payload = buildSampleMetaWebhookPayload('messenger_dm', {
      pageId: '104829104928172',
      senderId: 'psid_4455',
      message: 'M size stock ase?',
    });
    const parsed = parseMetaWebhookPayload(payload);
    assert.equal(parsed.length, 1);
    assert.equal(parsed[0].channel, 'messenger');
    assert.equal(parsed[0].isComment, false);
    assert.equal(parsed[0].recipientId, '104829104928172');
    assert.equal(parsed[0].text, 'M size stock ase?');
  });

  it('builds a valid Meta WhatsApp Cloud API DM payload parsed by parseMetaWebhookPayload', () => {
    const payload = buildSampleMetaWebhookPayload('whatsapp_dm', {
      pageId: '289401293847102',
      senderId: '8801711122334',
      senderName: 'Kinboi Buyer',
      message: 'Can you give me product list?',
    });
    const parsed = parseMetaWebhookPayload(payload);
    assert.equal(parsed.length, 1);
    assert.equal(parsed[0].channel, 'whatsapp');
    assert.equal(parsed[0].isComment, false);
    assert.equal(parsed[0].recipientId, '289401293847102');
    assert.equal(parsed[0].text, 'Can you give me product list?');
  });

  it('evaluates readiness accurately when channel and token are connected, reset on server, or missing', () => {
    const ready = evaluateChannelWebhookReadiness({
      eventType: 'messenger_dm',
      metaAppSecretConfigured: true,
      serverSecretActive: { messenger: true },
      syncedProducts: 12,
      channels: {
        messenger: {
          enabled: true,
          accountName: 'Kinboi Shop',
          accountId: '104829104928172',
          verifyToken: 'aip_msg_1234',
          autoReplyProducts: true,
          autoCollectOrders: true,
          autoHandoffComplaints: true,
          commentAutoDm: false,
          secretConfigured: true,
          connectedAt: '2026-12-30T00:00:00.000Z',
        },
      },
    });
    assert.ok(ready.every((item) => item.status === 'ok'));

    const wipedAfterPublish = evaluateChannelWebhookReadiness({
      eventType: 'whatsapp_dm',
      metaAppSecretConfigured: true,
      serverSecretActive: { whatsapp: false },
      syncedProducts: 229,
      channels: {
        whatsapp: {
          enabled: true,
          accountName: 'Kinboi WA',
          accountId: '289401293847102',
          verifyToken: 'aip_wa_1234',
          autoReplyProducts: true,
          autoCollectOrders: true,
          autoHandoffComplaints: true,
          commentAutoDm: false,
          secretConfigured: true,
          connectedAt: '2026-12-30T00:00:00.000Z',
        },
      },
    });
    assert.equal(wipedAfterPublish.find((i) => i.id === 'access_token')?.status, 'error');

    const missing = evaluateChannelWebhookReadiness({
      eventType: 'facebook_comment',
      metaAppSecretConfigured: false,
      syncedProducts: 0,
      channels: {},
    });
    assert.equal(missing.find((i) => i.id === 'channel_enabled')?.status, 'error');
    assert.equal(missing.find((i) => i.id === 'page_id')?.status, 'error');
    assert.equal(missing.find((i) => i.id === 'access_token')?.status, 'warn');
    assert.equal(missing.find((i) => i.id === 'catalog_sync')?.status, 'warn');
  });

  it('formats bilingual test summary messages cleanly', () => {
    const summaryBn = formatWebhookTestSummary(
      {
        ok: true,
        eventType: 'facebook_comment',
        targetChannel: 'facebook_page',
        pageIdUsed: '123',
        routingMatched: true,
        outboundReady: true,
        syncedProducts: 4,
        inboxQueued: true,
        steps: [
          {
            id: 'parse',
            labelBn: 'পার্স',
            labelEn: 'Parse',
            status: 'ok',
            detailBn: 'ঠিক',
            detailEn: 'OK',
          },
        ],
      },
      'bn'
    );
    assert.ok(summaryBn.includes('সব ধাপ সফল'));
  });
});
