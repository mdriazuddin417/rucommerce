import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildOrderCallScript,
  buildTwilioTwiML,
  evaluateCallOutcome,
  resolveInitialOrderState,
} from './voiceCalling.ts';

describe('AI Voice Call Confirmation Utilities', () => {
  it('routes newly created orders to pending + pending_call when autoCallEnabled is checked', () => {
    assert.deepEqual(resolveInitialOrderState(true), {
      status: 'pending',
      callStatus: 'pending_call',
    });
    assert.deepEqual(resolveInitialOrderState(false), {
      status: 'confirmed',
      callStatus: 'not_required',
    });
    assert.deepEqual(resolveInitialOrderState(undefined), {
      status: 'confirmed',
      callStatus: 'not_required',
    });
  });

  it('builds bilingual order verification script containing item, amount, and DTMF options', () => {
    const { scriptBn, scriptEn } = buildOrderCallScript({
      businessName: 'Dhaka Craft House',
      orderNumber: 'AP-2055',
      customerName: 'Karim',
      itemsSummary: 'Jamdani Saree x 1',
      totalAmount: 2450,
      address: 'Mirpur 10, Dhaka',
      paymentMethod: 'cod',
    });
    assert.match(scriptBn, /AP-2055/);
    assert.match(scriptBn, /2450/);
    assert.match(scriptBn, /১ চাপুন/);
    assert.match(scriptEn, /Press 1/);
  });

  it('interpolates custom voice script templates when provided', () => {
    const { scriptBn } = buildOrderCallScript({
      businessName: 'Dhaka Craft House',
      orderNumber: 'AP-9901',
      customerName: 'Nadia',
      itemsSummary: 'Kurti x 2',
      totalAmount: 1800,
      address: 'Dhanmondi',
      paymentMethod: 'bkash',
      customTemplates: {
        voiceGreetingBn: 'হ্যালো {customerName}, {businessName} থেকে অর্ডার {orderNumber} কল।',
        voiceDetailsBn: 'পণ্য {itemsSummary}, বিল {totalAmount} ({paymentMethod}), ঠিকানা {address}।',
        voicePromptBn: '১ চাপুন কনফার্ম করতে।',
      },
    });
    assert.equal(
      scriptBn,
      'হ্যালো Nadia, Dhaka Craft House থেকে অর্ডার AP-9901 কল। পণ্য Kurti x 2, বিল 1800 (BKASH), ঠিকানা Dhanmondi। ১ চাপুন কনফার্ম করতে।'
    );
  });

  it('evaluates confirm, cancel, and no_answer inputs strictly', () => {
    const confirmed = evaluateCallOutcome({ input: '1', orderNumber: 'AP-2055' });
    assert.equal(confirmed.decision, 'confirmed');
    assert.equal(confirmed.nextOrderStatus, 'confirmed');
    assert.equal(confirmed.restockNeeded, false);

    const confirmedBn = evaluateCallOutcome({ input: 'হ্যাঁ পাঠিয়ে দিন', orderNumber: 'AP-2055' });
    assert.equal(confirmedBn.decision, 'confirmed');

    const cancelled = evaluateCallOutcome({ input: '2', orderNumber: 'AP-2055' });
    assert.equal(cancelled.decision, 'cancelled');
    assert.equal(cancelled.nextOrderStatus, 'cancelled');
    assert.equal(cancelled.restockNeeded, true);

    const cancelledBn = evaluateCallOutcome({ input: 'না বাতিল করুন লাগবে না', orderNumber: 'AP-2055' });
    assert.equal(cancelledBn.decision, 'cancelled');
    assert.equal(cancelledBn.restockNeeded, true);

    const missed = evaluateCallOutcome({ input: 'no_answer', orderNumber: 'AP-2055' });
    assert.equal(missed.decision, 'no_answer');
    assert.equal(missed.nextOrderStatus, 'pending');
    assert.equal(missed.callStatus, 'no_answer');
    assert.equal(missed.stayOnCall, false);

    const questionCharge = evaluateCallOutcome({
      input: 'ডেলিভারি চার্জ কত এবং কবে পাবো?',
      orderNumber: 'AP-2055',
    });
    assert.equal(questionCharge.decision, 'inquiring');
    assert.equal(questionCharge.nextOrderStatus, 'pending');
    assert.equal(questionCharge.callStatus, 'calling');
    assert.equal(questionCharge.stayOnCall, true);
    assert.match(questionCharge.closingReplyBn, /ডেলিভারি চার্জ/);

    const questionSize = evaluateCallOutcome({
      input: 'সাইজ ঠিক না হলে চেঞ্জ করা যাবে কি?',
      orderNumber: 'AP-2055',
    });
    assert.equal(questionSize.decision, 'inquiring');
    assert.equal(questionSize.stayOnCall, true);
  });

  it('escapes XML characters safely inside Twilio TwiML responses', () => {
    const xml = buildTwilioTwiML('Order <AP-1> & "Item"', 'https://example.com/gather?id=1&lang=bn');
    assert.match(xml, /&lt;AP-1&gt; &amp; &quot;Item&quot;/);
    assert.match(xml, /id=1&amp;lang=bn/);
  });
});
