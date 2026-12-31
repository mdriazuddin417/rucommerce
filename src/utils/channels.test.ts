import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildUnifiedWebhookUrl,
  buildWebhookUrl,
  countConnectedChannels,
  createDefaultChannelConfig,
  findConflictingChannelOwner,
  parseMetaWebhookPayload,
  resolveEffectiveChannelConfig,
  resolveOutboundChannelToken,
  resolveShopKeyByAccountId,
  resolveWhatsAppAlertConfig,
  sanitizeChannelsOverview,
  validateChannelConnectInput,
} from './channels';

test('buildWebhookUrl builds clean Meta callback URL with encoded shop key', () => {
  assert.equal(
    buildWebhookUrl('https://shop.aipraktor.app/', 'apk_demo_123'),
    'https://shop.aipraktor.app/api/webhooks/meta/apk_demo_123'
  );
});

test('validateChannelConnectInput rejects blank IDs and short verify tokens', () => {
  assert.equal(
    validateChannelConnectInput({
      channel: 'whatsapp',
      accountName: 'kinboi Shop',
      accountId: '',
      verifyToken: 'aip_wa_12345',
    }).ok,
    false
  );
  assert.equal(
    validateChannelConnectInput({
      channel: 'messenger',
      accountName: 'kinboi Shop',
      accountId: '123456789',
      verifyToken: '123',
    }).ok,
    false
  );
  assert.equal(
    validateChannelConnectInput({
      channel: 'facebook_page',
      accountName: 'kinboi Shop',
      accountId: '104829104928172',
      verifyToken: 'aip_fbp_987654',
    }).ok,
    true
  );
});

test('countConnectedChannels counts only enabled channel records', () => {
  const fb = createDefaultChannelConfig('facebook_page');
  fb.enabled = true;
  const wa = createDefaultChannelConfig('whatsapp');
  wa.enabled = true;
  const ig = createDefaultChannelConfig('instagram');
  assert.equal(countConnectedChannels({ facebook_page: fb, whatsapp: wa, instagram: ig }), 2);
});

test('parseMetaWebhookPayload parses Messenger DMs, postbacks, and ignores echoes', () => {
  const events = parseMetaWebhookPayload({
    object: 'page',
    entry: [
      {
        id: '1001',
        messaging: [
          {
            sender: { id: '998877' },
            recipient: { id: '1001' },
            message: { text: 'Price koto?' },
          },
          {
            sender: { id: '998877' },
            recipient: { id: '1001' },
            postback: { title: 'View Catalog', payload: 'VIEW_CATALOG' },
          },
          {
            sender: { id: '1001' },
            recipient: { id: '998877' },
            message: { text: 'Echo', is_echo: true },
          },
        ],
      },
    ],
  });
  assert.equal(events.length, 2);
  assert.equal(events[0].channel, 'messenger');
  assert.equal(events[0].text, 'Price koto?');
  assert.equal(events[0].isComment, false);
  assert.equal(events[1].text, 'View Catalog');
});

test('parseMetaWebhookPayload parses Facebook Page comments and skips page own comment', () => {
  const events = parseMetaWebhookPayload({
    object: 'page',
    entry: [
      {
        id: '1001',
        changes: [
          {
            field: 'feed',
            value: {
              item: 'comment',
              verb: 'add',
              comment_id: 'c_1',
              message: 'Ei panjabi tar price koto?',
              from: { id: '555', name: 'Karim' },
            },
          },
          {
            field: 'feed',
            value: {
              item: 'comment',
              verb: 'add',
              comment_id: 'c_2',
              message: 'Check inbox!',
              from: { id: '1001', name: 'Shop Page' },
            },
          },
        ],
      },
    ],
  });
  assert.equal(events.length, 1);
  assert.equal(events[0].channel, 'facebook_page');
  assert.equal(events[0].isComment, true);
  assert.equal(events[0].senderName, 'Karim');
});

test('parseMetaWebhookPayload parses WhatsApp Cloud API text/interactive/caption messages and Instagram DMs', () => {
  const waEvents = parseMetaWebhookPayload({
    object: 'whatsapp_business_account',
    entry: [
      {
        id: 'waba_1',
        changes: [
          {
            field: 'messages',
            value: {
              metadata: { phone_number_id: '289401293847102' },
              contacts: [{ wa_id: '8801711122334', profile: { name: 'Rafi' } }],
              messages: [
                { from: '8801711122334', text: { body: 'XL size hobe?' } },
                { from: '8801711122334', interactive: { button_reply: { id: 'btn_1', title: 'Product List' } } },
                { from: '8801711122334', image: { caption: 'Ei dress ta ache?' } },
              ],
            },
          },
        ],
      },
    ],
  });
  assert.equal(waEvents.length, 3);
  assert.equal(waEvents[0].channel, 'whatsapp');
  assert.equal(waEvents[0].senderName, 'Rafi');
  assert.equal(waEvents[0].recipientId, '289401293847102');
  assert.equal(waEvents[0].fallbackRecipientId, 'waba_1');
  assert.equal(waEvents[1].text, 'Product List');
  assert.equal(waEvents[2].text, 'Ei dress ta ache?');

  const igEvents = parseMetaWebhookPayload({
    object: 'instagram',
    entry: [
      {
        id: 'ig_99',
        messaging: [
          {
            sender: { id: 'ig_user_42' },
            recipient: { id: 'ig_99' },
            message: { text: 'Serum original?' },
          },
        ],
      },
    ],
  });
  assert.equal(igEvents.length, 1);
  assert.equal(igEvents[0].channel, 'instagram');
  assert.equal(igEvents[0].text, 'Serum original?');
});

test('buildUnifiedWebhookUrl builds shared single-Meta-App webhook URL', () => {
  assert.equal(
    buildUnifiedWebhookUrl('https://shop.aipraktor.app///'),
    'https://shop.aipraktor.app/api/webhooks/meta'
  );
});

test('findConflictingChannelOwner prevents two merchants claiming same active account ID', () => {
  const fbA = { ...createDefaultChannelConfig('facebook_page'), enabled: true, accountId: '100200300' };
  const waB = { ...createDefaultChannelConfig('whatsapp'), enabled: false, accountId: '999888' };
  const reg = new Map([
    ['apk_shop_a', { facebook_page: fbA }],
    ['apk_shop_b', { whatsapp: waB }],
  ]);

  assert.equal(findConflictingChannelOwner(reg, 'facebook_page', '100200300', 'apk_shop_b'), 'apk_shop_a');
  assert.equal(findConflictingChannelOwner(reg, 'facebook_page', '100200300', 'apk_shop_a'), null);
  assert.equal(findConflictingChannelOwner(reg, 'whatsapp', '999888', 'apk_shop_a'), null); // disabled
});

test('resolveShopKeyByAccountId routes events to exact merchant and supports FB Page <-> Messenger & WABA fallbacks', () => {
  const fbA = { ...createDefaultChannelConfig('facebook_page'), enabled: true, accountId: '111' };
  const waB = { ...createDefaultChannelConfig('whatsapp'), enabled: true, accountId: 'waba_999' };
  const reg = new Map([
    ['apk_shop_a', { facebook_page: fbA }],
    ['apk_shop_b', { whatsapp: waB }],
  ]);

  assert.equal(resolveShopKeyByAccountId(reg, 'facebook_page', '111'), 'apk_shop_a');
  assert.equal(resolveShopKeyByAccountId(reg, 'messenger', '111'), 'apk_shop_a');
  assert.equal(resolveShopKeyByAccountId(reg, 'whatsapp', '222', 'waba_999'), 'apk_shop_b');
  assert.equal(resolveShopKeyByAccountId(reg, 'instagram', '999'), null);

  assert.equal(resolveEffectiveChannelConfig({ facebook_page: fbA }, 'messenger')?.accountId, '111');
});

test('resolveWhatsAppAlertConfig uses only merchant credentials and returns none when incomplete', () => {
  const waTenant = {
    ...createDefaultChannelConfig('whatsapp'),
    enabled: true,
    accountId: 'PHONE_B',
    notifyTo: '+880 1711-000111',
    templateName: 'shop_b_order',
    templateLang: 'bn',
  };

  const own = resolveWhatsAppAlertConfig({
    tenantConfig: waTenant,
    tenantToken: 'tok_b',
  });
  assert.equal(own.source, 'tenant');
  assert.equal(own.phoneId, 'PHONE_B');
  assert.equal(own.notifyTo, '8801711000111');
  assert.equal(own.templateName, 'shop_b_order');
  assert.equal(own.templateLang, 'bn');

  const missingToken = resolveWhatsAppAlertConfig({
    tenantConfig: waTenant,
    tenantToken: '',
  });
  assert.equal(missingToken.source, 'none');

  const unconfigured = resolveWhatsAppAlertConfig({});
  assert.equal(unconfigured.source, 'none');
  assert.equal(unconfigured.templateName, 'new_order_alert');
  assert.equal(unconfigured.templateLang, 'en_US');
});

test('resolveOutboundChannelToken requires enabled channel and supports FB Page <-> Messenger sibling fallback', () => {
  const waEnabled = { ...createDefaultChannelConfig('whatsapp'), enabled: true, accountId: 'WA_B', secretConfigured: true };
  const waPaused = { ...createDefaultChannelConfig('whatsapp'), enabled: false, accountId: 'WA_B', secretConfigured: true };
  const fbEnabled = { ...createDefaultChannelConfig('facebook_page'), enabled: true, accountId: '1048', secretConfigured: true };
  const msgEnabledNoToken = { ...createDefaultChannelConfig('messenger'), enabled: true, accountId: '1048', secretConfigured: false };

  assert.equal(
    resolveOutboundChannelToken({
      channel: 'whatsapp',
      tenantConfig: waEnabled,
      tenantToken: 'tenant_wa_tok',
    }),
    'tenant_wa_tok'
  );
  assert.equal(
    resolveOutboundChannelToken({
      channel: 'whatsapp',
      tenantConfig: waPaused,
      tenantToken: 'tenant_wa_tok',
    }),
    ''
  );
  assert.equal(
    resolveOutboundChannelToken({
      channel: 'messenger',
      tenantConfig: msgEnabledNoToken,
      siblingConfig: fbEnabled,
      siblingToken: 'shared_page_tok',
    }),
    'shared_page_tok'
  );
  assert.equal(
    resolveOutboundChannelToken({
      channel: 'facebook_page',
      tenantConfig: { ...createDefaultChannelConfig('facebook_page'), enabled: true, accountId: 'FB_B' },
    }),
    ''
  );
});

test('sanitizeChannelsOverview strips verifyToken and secrets from Super Admin summary', () => {
  const fb = {
    ...createDefaultChannelConfig('facebook_page'),
    enabled: true,
    accountName: 'Dhaka Craft',
    accountId: '12345',
    verifyToken: 'super_secret_verify',
    secretConfigured: true,
  };
  const reg = new Map([['apk_dhakacraft_demo01', { facebook_page: fb }]]);
  const rows = sanitizeChannelsOverview(reg, () => 'Dhaka Craft House');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].businessName, 'Dhaka Craft House');
  assert.equal(rows[0].secretConfigured, true);
  assert.equal('verifyToken' in rows[0], false);
});


