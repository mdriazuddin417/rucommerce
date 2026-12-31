import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAutomatedCallTriggerWebhookEntry,
  buildCallOutcomeWebhookEntry,
  buildSmsDispatchWebhookEntry,
  calculateWebhookDeliveryMetrics,
  filterWebhookLogs,
  parseBdBulkSmsDlrWebhook,
  parseMuthoFunVoiceWebhook,
  type VoiceWebhookLogEntry,
} from './webhookLogs.ts';

describe('Voice & SMS Webhook Parsing and Metrics Utilities', () => {
  it('parses MuthoFun voice webhook DTMF confirm response correctly', () => {
    const entry = parseMuthoFunVoiceWebhook({
      call_id: 'call_9901',
      order_number: 'AP-2055',
      to: '01711842310',
      status: 'completed',
      digits: '1',
      billsec: '45',
    });

    assert.equal(entry.id, 'call_9901');
    assert.equal(entry.orderNumber, 'AP-2055');
    assert.equal(entry.phone, '01711842310');
    assert.equal(entry.eventType, 'DTMF_CONFIRM');
    assert.equal(entry.deliveryStatus, 'answered');
    assert.equal(entry.durationSec, 45);
    assert.match(entry.customerResponse || '', /১ চেপে অর্ডার কনফার্ম/);
  });

  it('parses MuthoFun missed call as no_answer', () => {
    const entry = parseMuthoFunVoiceWebhook({
      request_id: 'call_missed_2',
      order_ref: 'AP-3011',
      phone: '8801819553201',
      call_status: 'no_answer',
    });

    assert.equal(entry.eventType, 'NO_ANSWER');
    assert.equal(entry.deliveryStatus, 'no_answer');
    assert.match(entry.customerResponse || '', /রিসিভ করেননি/);
  });

  it('parses BDBulkSMS delivery report (DLR) payload', () => {
    const delivered = parseBdBulkSmsDlrWebhook({
      msg_id: 'msg_5501',
      order_ref: 'AP-1041',
      number: '01913448902',
      status: 'DELIVRD',
    });

    assert.equal(delivered.eventType, 'SMS_DELIVERED');
    assert.equal(delivered.deliveryStatus, 'delivered');
    assert.equal(delivered.provider, 'bdbulksms');

    const failed = parseBdBulkSmsDlrWebhook({
      msg_id: 'msg_5502',
      order_ref: 'AP-1042',
      number: '01913448902',
      status: 'UNDELIV',
    });

    assert.equal(failed.eventType, 'SMS_FAILED');
    assert.equal(failed.deliveryStatus, 'failed');
  });

  it('calculates aggregate delivery rates, avg call durations and confirmation ratios', () => {
    const logs: VoiceWebhookLogEntry[] = [
      {
        id: '1',
        provider: 'muthofun',
        providerLabel: 'MuthoFun OBD',
        eventType: 'DTMF_CONFIRM',
        orderNumber: 'AP-1',
        phone: '01711000000',
        deliveryStatus: 'answered',
        customerResponse: '১ চেপে কনফার্ম করেছেন',
        durationSec: 50,
        receivedAt: new Date().toISOString(),
      },
      {
        id: '2',
        provider: 'muthofun',
        providerLabel: 'MuthoFun OBD',
        eventType: 'DTMF_CANCEL',
        orderNumber: 'AP-2',
        phone: '01711000001',
        deliveryStatus: 'answered',
        customerResponse: '২ চেপে বাতিল করেছেন',
        durationSec: 30,
        receivedAt: new Date().toISOString(),
      },
      {
        id: '3',
        provider: 'muthofun',
        providerLabel: 'MuthoFun OBD',
        eventType: 'NO_ANSWER',
        orderNumber: 'AP-3',
        phone: '01711000002',
        deliveryStatus: 'no_answer',
        durationSec: 0,
        receivedAt: new Date().toISOString(),
      },
      {
        id: '4',
        provider: 'bdbulksms',
        providerLabel: 'BDBulkSMS',
        eventType: 'SMS_DELIVERED',
        orderNumber: 'AP-4',
        phone: '01711000003',
        deliveryStatus: 'delivered',
        receivedAt: new Date().toISOString(),
      },
      {
        id: '5',
        provider: 'bdbulksms',
        providerLabel: 'BDBulkSMS',
        eventType: 'SMS_FAILED',
        orderNumber: 'AP-5',
        phone: '01711000004',
        deliveryStatus: 'failed',
        receivedAt: new Date().toISOString(),
      },
    ];

    const metrics = calculateWebhookDeliveryMetrics(logs);
    assert.equal(metrics.totalEvents, 5);
    assert.equal(metrics.totalVoiceCalls, 3);
    assert.equal(metrics.totalSms, 2);
    // 2 answered out of 3 = 66.7%
    assert.equal(metrics.voiceDeliveryRate, 66.7);
    // 1 delivered out of 2 = 50%
    assert.equal(metrics.smsDeliveryRate, 50);
    // Avg duration = (50+30)/2 = 40s
    assert.equal(metrics.avgCallDurationSec, 40);
    // Confirmed rate = 1 out of 3 = 33.3%
    assert.equal(metrics.confirmedRate, 33.3);
  });

  it('creates automated MuthoFun trigger, call outcome, and BDBulkSMS DLR entries without skewing settled rate', () => {
    const trig = buildAutomatedCallTriggerWebhookEntry({
      callId: 'call_auto_1',
      voiceProvider: 'bdbulksms_voice_sms',
      orderNumber: 'AP-9100',
      phone: '8801711842310',
      mode: 'test',
      scriptPreview: 'আসসালামু আলাইকুম...',
    });
    assert.equal(trig.eventType, 'CALL_INITIATED');
    assert.equal(trig.deliveryStatus, 'in_progress');
    assert.equal(trig.phone, '01711842310');
    assert.equal(trig.provider, 'muthofun');

    const outcome = buildCallOutcomeWebhookEntry({
      orderNumber: 'AP-9100',
      phone: '01711842310',
      decision: 'confirmed',
      durationSec: 28,
    });
    assert.equal(outcome.eventType, 'DTMF_CONFIRM');
    assert.equal(outcome.deliveryStatus, 'answered');
    assert.equal(outcome.dtmfDigit, '1');
    assert.equal(outcome.durationSec, 28);

    const sms = buildSmsDispatchWebhookEntry({
      provider: 'bdbulksms',
      orderNumber: 'AP-9100',
      phone: '01711842310',
      ok: true,
      mode: 'test',
      message: 'অর্ডার কনফার্ম হয়েছে',
    });
    assert.equal(sms.eventType, 'SMS_DELIVERED');
    assert.equal(sms.provider, 'bdbulksms');
    assert.equal(sms.dlrStatus, 'DELIVRD');

    const metrics = calculateWebhookDeliveryMetrics([outcome, trig, sms]);
    assert.equal(metrics.totalEvents, 3);
    assert.equal(metrics.totalVoiceCalls, 1);
    assert.equal(metrics.voiceDeliveryRate, 100);
    assert.equal(metrics.smsDeliveryRate, 100);
    assert.equal(metrics.confirmedRate, 100);
  });

  it('filters webhook stream by provider, eventType and search string', () => {
    const logs: VoiceWebhookLogEntry[] = [
      {
        id: '1',
        provider: 'muthofun',
        providerLabel: 'MuthoFun OBD',
        eventType: 'DTMF_CONFIRM',
        orderNumber: 'AP-2055',
        phone: '01711842310',
        deliveryStatus: 'answered',
        customerResponse: '১ চেপে কনফার্ম',
        receivedAt: new Date().toISOString(),
      },
      {
        id: '2',
        provider: 'bdbulksms',
        providerLabel: 'BDBulkSMS',
        eventType: 'SMS_DELIVERED',
        orderNumber: 'AP-9901',
        phone: '01819553201',
        deliveryStatus: 'delivered',
        customerResponse: 'Delivered',
        receivedAt: new Date().toISOString(),
      },
    ];

    const muthoOnly = filterWebhookLogs(logs, { provider: 'muthofun' });
    assert.equal(muthoOnly.length, 1);
    assert.equal(muthoOnly[0].provider, 'muthofun');

    const searchOrder = filterWebhookLogs(logs, { search: '2055' });
    assert.equal(searchOrder.length, 1);
    assert.equal(searchOrder[0].orderNumber, 'AP-2055');
  });
});
