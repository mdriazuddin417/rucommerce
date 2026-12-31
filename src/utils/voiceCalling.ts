import type { CallConfirmationStatus, LanguageCode, OrderStatus } from '../types';

export interface OrderCallScriptParams {
  businessName: string;
  orderNumber: string;
  customerName: string;
  itemsSummary: string;
  totalAmount: number;
  address: string;
  paymentMethod?: 'cod' | 'bkash' | 'nagad';
  lang?: LanguageCode;
  customTemplates?: {
    voiceGreetingBn?: string;
    voiceDetailsBn?: string;
    voicePromptBn?: string;
  };
}

export interface CallOutcomeEvaluation {
  decision: 'confirmed' | 'cancelled' | 'inquiring' | 'no_answer';
  nextOrderStatus: OrderStatus;
  callStatus: CallConfirmationStatus;
  restockNeeded: boolean;
  stayOnCall: boolean;
  summaryBn: string;
  summaryEn: string;
  closingReplyBn: string;
  closingReplyEn: string;
}

export function resolveInitialOrderState(autoCallEnabled?: boolean): {
  status: OrderStatus;
  callStatus: CallConfirmationStatus;
} {
  if (autoCallEnabled) {
    return { status: 'pending', callStatus: 'pending_call' };
  }
  return { status: 'confirmed', callStatus: 'not_required' };
}

function interpolateVoiceTemplate(template: string, vars: Record<string, string>): string {
  return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (match, key) =>
    Object.prototype.hasOwnProperty.call(vars, key) ? vars[key] : match
  );
}

export function buildOrderCallScript(params: OrderCallScriptParams): {
  scriptBn: string;
  scriptEn: string;
} {
  const shop = (params.businessName || 'RUcommerce Shop').trim();
  const buyer = (params.customerName || 'গ্রাহক').trim();
  const orderNo = (params.orderNumber || 'AP-1000').trim();
  const items = (params.itemsSummary || 'পণ্য').trim();
  const amount = Math.max(0, Math.round(Number(params.totalAmount) || 0));
  const address = (params.address || 'নির্ধারিত ঠিকানা').trim();
  const paymentNoteBn =
    params.paymentMethod === 'cod' || !params.paymentMethod ? 'ক্যাশ অন ডেলিভারি' : params.paymentMethod.toUpperCase();
  const paymentNoteEn =
    params.paymentMethod === 'cod' || !params.paymentMethod ? 'Cash on Delivery' : params.paymentMethod.toUpperCase();

  const tpl = params.customTemplates;
  const hasCustom = Boolean(
    tpl?.voiceGreetingBn?.trim() || tpl?.voiceDetailsBn?.trim() || tpl?.voicePromptBn?.trim()
  );

  const vars: Record<string, string> = {
    businessName: shop,
    customerName: buyer,
    orderNumber: orderNo,
    itemsSummary: items,
    totalAmount: String(amount),
    address,
    paymentMethod: paymentNoteBn,
  };

  const defaultGreetingBn = `আসসালামু আলাইকুম ${buyer}, আমি ${shop} থেকে কাস্টমার কেয়ার প্রতিনিধি হিসেবে বলছি। আপনার ${orderNo} নম্বর অর্ডারটি নিশ্চিত করার জন্য কল করেছি।`;
  const defaultDetailsBn = `আপনার অর্ডারে রয়েছে ${items}, মোট বিল ${amount} টাকা (${paymentNoteBn}), ডেলিভারি ঠিকানা ${address}।`;
  const defaultPromptBn = `অর্ডারটি সরাসরি কনফার্ম করতে ১ চাপুন অথবা বলুন "হ্যাঁ, কনফার্ম", আর কোনো প্রশ্ন থাকলে নির্দ্বিধায় আমাকে জিজ্ঞাসা করুন।`;

  const scriptBn = hasCustom
    ? [
        tpl?.voiceGreetingBn?.trim()
          ? interpolateVoiceTemplate(tpl.voiceGreetingBn.trim(), vars)
          : defaultGreetingBn,
        tpl?.voiceDetailsBn?.trim()
          ? interpolateVoiceTemplate(tpl.voiceDetailsBn.trim(), vars)
          : defaultDetailsBn,
        tpl?.voicePromptBn?.trim()
          ? interpolateVoiceTemplate(tpl.voicePromptBn.trim(), vars)
          : defaultPromptBn,
      ].join(' ')
    : `${defaultGreetingBn} ${defaultDetailsBn} ${defaultPromptBn}`;

  const scriptEn = `Hello ${buyer}, this is customer support from ${shop} calling to confirm your order ${orderNo}. Items: ${items}, total payable ${amount} Taka via ${paymentNoteEn}, delivery address: ${address}. Press 1 or say "Yes, confirm" to confirm, or feel free to ask any question if you need assistance.`;

  return { scriptBn, scriptEn };
}

export function evaluateCallOutcome(params: {
  input: string;
  orderNumber: string;
}): CallOutcomeEvaluation {
  const raw = (params.input || '').trim().toLowerCase();
  const orderNo = (params.orderNumber || 'ORD').trim();

  const noAnswerPatterns = [
    'no_answer',
    'no answer',
    'missed',
    'busy',
    'unanswered',
    'ধরেনি',
    'রিসিভ করেনি',
    'ব্যস্ত',
    'সুইচ অফ',
  ];
  if (!raw || noAnswerPatterns.some((p) => raw.includes(p))) {
    return {
      decision: 'no_answer',
      nextOrderStatus: 'pending',
      callStatus: 'no_answer',
      restockNeeded: false,
      stayOnCall: false,
      summaryBn: `${orderNo}: কাস্টমার কল রিসিভ করেননি — অর্ডার পেন্ডিং রয়েছে এবং অ্যাডমিন নোটিফিকেশন তৈরি হয়েছে।`,
      summaryEn: `${orderNo}: Customer did not answer call — order remains pending with admin alert created.`,
      closingReplyBn: 'গ্রাহক কল রিসিভ করেননি। অনুগ্রহ করে পরে পুনরায় কল করুন।',
      closingReplyEn: 'Customer did not answer. Please retry later.',
    };
  }

  const cancelPatterns = [
    '2',
    '২',
    'cancel',
    'বাতিল',
    'ক্যানসেল',
    'লাগবে না',
    'নিব না',
    'নেব না',
    'ভুল অর্ডার',
    'দরকার নেই',
    'lagbe na',
    'nibo na',
    'cancel koren',
  ];
  const confirmPatterns = [
    '1',
    '১',
    'yes',
    'confirm',
    'ok',
    'okay',
    'sure',
    'হ্যাঁ',
    'জ্বি',
    'জি',
    'কনফার্ম',
    'পাঠান',
    'পাঠিয়ে দিন',
    'পাঠিয়ে দিন',
    'পাঠিয়ে দেন',
    'ঠিক আছে',
    'হবে',
    'pathan',
    'thika ase',
  ];
  const questionPatterns = [
    '?',
    'কত',
    'কবে',
    'কখন',
    'চার্জ',
    'ডেলিভারি',
    'সময়',
    'সময়',
    'সাইজ',
    'কালার',
    'রিটার্ন',
    'এক্সচেঞ্জ',
    'চেঞ্জ',
    'কোয়ালিটি',
    'কোয়ালিটি',
    'ক্যাশ অন',
    'বিকাশ',
    'নগদ',
    'টাকা',
    'অফার',
    'দাম',
    'koto',
    'kobe',
    'kokhon',
    'charge',
    'delivery',
    'size',
    'color',
    'return',
    'exchange',
    'change',
    'real',
    'original',
    'bujhini',
    'shunte paini',
  ];

  const isQuestion = questionPatterns.some((q) => raw.includes(q));
  const wantsCancel =
    raw === 'না' ||
    raw === 'no' ||
    raw === '2' ||
    raw === '২' ||
    cancelPatterns.some((p) => (p.length <= 2 ? raw === p : raw.includes(p)));
  const wantsConfirm = confirmPatterns.some((p) => (p.length === 1 ? raw === p : raw.includes(p)));

  // If customer is asking a question or inquiry, prioritize answering their question over ambiguous partial cancel
  if (isQuestion && !wantsConfirm && !raw.includes('বাতিল') && !raw.includes('ক্যানসেল') && !raw.includes('লাগবে না')) {
    return {
      decision: 'inquiring',
      nextOrderStatus: 'pending',
      callStatus: 'calling',
      restockNeeded: false,
      stayOnCall: true,
      summaryBn: `${orderNo}: কাস্টমার কলে প্রশ্ন করেছেন ("${params.input.slice(0, 60)}") — AI উত্তর দিয়ে কল চালু রেখেছে।`,
      summaryEn: `${orderNo}: Customer inquired during call — AI answered and kept call active.`,
      closingReplyBn: 'অবশ্যই! আমাদের ডেলিভারি ঢাকায় ২৪-৪৮ ঘণ্টা এবং ঢাকার বাইরে ২-৩ দিন লাগে। ডেলিভারি চার্জ ঢাকায় ৬০ টাকা এবং বাইরে ১২০ টাকা। আপনার কি অর্ডারটি কনফার্ম করে পাঠিয়ে দেবো?',
      closingReplyEn: 'Certainly! Delivery takes 24-48 hrs in Dhaka and 2-3 days outside. Delivery fee is 60 Tk in Dhaka, 120 Tk outside. Shall we confirm and dispatch your order?',
    };
  }

  if (wantsCancel && !wantsConfirm) {
    return {
      decision: 'cancelled',
      nextOrderStatus: 'cancelled',
      callStatus: 'cancelled',
      restockNeeded: true,
      stayOnCall: false,
      summaryBn: `${orderNo}: কাস্টমার AI কলে অর্ডারটি বাতিল করেছেন — ইনভেন্টরি স্টক ফেরত দেওয়া হয়েছে।`,
      summaryEn: `${orderNo}: Customer cancelled via AI call — inventory stock restored.`,
      closingReplyBn: 'ধন্যবাদ, আপনার অনুরোধ অনুযায়ী অর্ডারটি বাতিল করা হয়েছে। ভবিষ্যতে কোনো সেবা লাগলে আমাদের জানাবেন। ভালো থাকবেন!',
      closingReplyEn: 'Thank you, your order has been cancelled as requested. Wishing you a great day!',
    };
  }

  if (wantsConfirm && !wantsCancel) {
    return {
      decision: 'confirmed',
      nextOrderStatus: 'confirmed',
      callStatus: 'confirmed',
      restockNeeded: false,
      stayOnCall: false,
      summaryBn: `${orderNo}: কাস্টমার AI ভয়েস কলে অর্ডার কনফার্ম করেছেন — কুরিয়ার বুকিংয়ের জন্য প্রস্তুত।`,
      summaryEn: `${orderNo}: Customer confirmed via AI voice call — ready for courier booking.`,
      closingReplyBn: 'অসংখ্য ধন্যবাদ! আপনার অর্ডারটি নিশ্চিত করা হয়েছে। আমরা দ্রুততম সময়ে আপনার ঠিকানায় পার্সেলটি পাঠিয়ে দেবো। ভালো থাকবেন!',
      closingReplyEn: 'Thank you very much! Your order has been confirmed and we are dispatching it to your address shortly.',
    };
  }

  // Ambiguous response defaults to pending no_answer for manual review
  return {
    decision: 'no_answer',
    nextOrderStatus: 'pending',
    callStatus: 'no_answer',
    restockNeeded: false,
    stayOnCall: false,
    summaryBn: `${orderNo}: কাস্টমারের উত্তর অস্পষ্ট ("${params.input.slice(0, 60)}") — রিভিউ প্রয়োজন।`,
    summaryEn: `${orderNo}: Customer response unclear ("${params.input.slice(0, 60)}") — manual review advised.`,
    closingReplyBn: 'দুঃখিত, আমি স্পষ্ট বুঝতে পারিনি। আমাদের একজন প্রতিনিধি শীঘ্রই কল করবেন।',
    closingReplyEn: 'Sorry, I could not confirm clearly. Our team will follow up shortly.',
  };
}

export function escapeXmlText(input: string): string {
  return String(input || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function buildTwilioTwiML(scriptText: string, gatherActionUrl: string): string {
  const safeScript = escapeXmlText(scriptText);
  const safeAction = escapeXmlText(gatherActionUrl);
  return `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Gather input="dtmf speech" numDigits="1" timeout="8" language="bn-BD" action="${safeAction}" method="POST">
    <Say language="bn-IN">${safeScript}</Say>
  </Gather>
  <Say language="bn-IN">কোনো উত্তর পাওয়া যায়নি। ধন্যবাদ।</Say>
</Response>`;
}
