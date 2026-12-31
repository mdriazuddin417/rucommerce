import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildBdSmsRequestPayload,
  buildBdVoiceRequestPayload,
  toBdInternationalPhone,
  validateSafeOutboundUrl,
} from './bdProviders';

test('BD Bulk SMS & Voice Gateway Utilities', async (t) => {
  await t.test('normalizes BD numbers to international 8801XXXXXXXXX format', () => {
    assert.equal(toBdInternationalPhone('01712345678'), '8801712345678');
    assert.equal(toBdInternationalPhone('+8801812-345678'), '8801812345678');
    assert.equal(toBdInternationalPhone('০১৭১২৩৪৫৬৭৮'), '8801712345678');
    assert.equal(toBdInternationalPhone('12345'), '');
  });

  await t.test('blocks SSRF private/loopback gateway URLs and allows valid https endpoints', () => {
    assert.equal(validateSafeOutboundUrl('https://api.bdbulksms.net/api.php?json').ok, true);
    assert.equal(validateSafeOutboundUrl('http://127.0.0.1:8080/send').ok, false);
    assert.equal(validateSafeOutboundUrl('http://169.254.169.254/latest').ok, false);
    assert.equal(validateSafeOutboundUrl('http://192.168.1.10/obd').ok, false);
    assert.equal(validateSafeOutboundUrl('ftp://example.com').ok, false);
  });

  await t.test('builds BDBulkSMS, BulkSMSBD, and Alpha SMS form payloads with deduplicated numbers', () => {
    const bdb = buildBdSmsRequestPayload({
      provider: 'bdbulksms',
      phones: ['01712345678', '+8801712345678', '01812345678'],
      message: 'অর্ডার কনফার্ম হয়েছে',
      tokenOrKey: 'tok_test',
    });
    assert.equal(bdb.ok, true);
    assert.equal(bdb.url, 'https://api.bdbulksms.net/api.php?json');
    assert.deepEqual(bdb.sanitizedPhones, ['8801712345678', '8801812345678']);
    assert.ok(bdb.body?.includes('token=tok_test'));
    assert.ok(bdb.body?.includes('8801712345678%2C8801812345678'));

    const alpha = buildBdSmsRequestPayload({
      provider: 'alphasms',
      phones: ['01911223344'],
      message: 'Confirmed',
      tokenOrKey: 'key_123',
      senderId: 'DhakaCraft',
    });
    assert.equal(alpha.ok, true);
    assert.equal(alpha.url, 'https://api.sms.net.bd/sendsms');
    assert.ok(alpha.body?.includes('sender_id=DhakaCraft'));
  });

  await t.test('builds BD Bulk Voice OBD payload with DTMF options and callback URL', () => {
    const obd = buildBdVoiceRequestPayload({
      provider: 'bd_obd',
      phones: ['01712345678'],
      scriptBn: 'অর্ডার কনফার্ম করতে ১ চাপুন',
      gatewayUrl: 'https://voice.example.com.bd/api/v1/obd',
      orderNumbers: ['AP-1044'],
      callbackUrl: 'https://app.example.com/api/webhooks/bd-voice/dtmf',
    });
    assert.equal(obd.ok, true);
    const parsed = JSON.parse(obd.body || '{}');
    assert.deepEqual(parsed.recipients, ['8801712345678']);
    assert.equal(parsed.language, 'bn-BD');
    assert.equal(parsed.dtmf_options['1'], 'confirm');
  });
});
