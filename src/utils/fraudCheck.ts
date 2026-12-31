export const FRAUD_SUCCESS_THRESHOLD = 75;

export interface CourierCheckBreakdown {
  provider: 'steadfast' | 'pathao' | 'redx';
  label: string;
  total: number;
  delivered: number;
  cancelled: number;
  successRate: number;
}

export interface FraudCheckResult {
  phone: string;
  overallSuccessRate: number;
  totalParcels: number;
  delivered: number;
  cancelled: number;
  threshold: number;
  passesThreshold: boolean;
  riskLevel: 'safe' | 'review' | 'high_risk';
  source: 'live_api' | 'simulated_courier_check';
  providerNote: string;
  couriers: CourierCheckBreakdown[];
  checkedAt: string;
}

export interface QuickReplyTemplate {
  id: string;
  labelBn: string;
  labelEn: string;
  textBn: string;
  textEn: string;
  category: 'shipping' | 'payment' | 'policy' | 'sizing' | 'order' | 'support' | 'custom';
}

export const BUILT_IN_QUICK_REPLIES: QuickReplyTemplate[] = [
  {
    id: 'qr_delivery',
    labelBn: 'ডেলিভারি চার্জ ও সময়',
    labelEn: 'Delivery Charge & Time',
    textBn:
      'ঢাকার ভেতরে ডেলিভারি চার্জ ৭০ টাকা (১-২ দিন) এবং ঢাকার বাইরে ১৩০ টাকা (২-৪ দিন)। সারা বাংলাদেশে হোম ডেলিভারি সুবিধা আছে।',
    textEn:
      'Delivery charge is ৳70 inside Dhaka (1-2 days) and ৳130 outside Dhaka (2-4 days). Nationwide home delivery is available.',
    category: 'shipping',
  },
  {
    id: 'qr_payment',
    labelBn: 'ক্যাশ অন ডেলিভারি / পেমেন্ট',
    labelEn: 'COD & Payment',
    textBn:
      'আমরা সারা দেশে ক্যাশ অন ডেলিভারি (COD) দিই। চাইলে bKash বা Nagad-এও পেমেন্ট করতে পারবেন। প্রোডাক্ট হাতে পেয়ে চেক করে টাকা দিন।',
    textEn:
      'We offer Cash on Delivery (COD) nationwide. You can also pay via bKash or Nagad after checking the product on delivery.',
    category: 'payment',
  },
  {
    id: 'qr_exchange',
    labelBn: 'রিটার্ন ও এক্সচেঞ্জ পলিসি',
    labelEn: 'Return & Exchange',
    textBn:
      'প্রোডাক্টে কোনো সমস্যা বা সাইজ মিসম্যাচ হলে ডেলিভারির ৭ দিনের মধ্যে এক্সচেঞ্জ করা যাবে। অনুগ্রহ করে আনবক্সিং ভিডিও রেখে আমাদের জানান।',
    textEn:
      'Size exchanges and defect replacements are accepted within 7 days of delivery. Please share a quick unboxing video or photo.',
    category: 'policy',
  },
  {
    id: 'qr_sizing',
    labelBn: 'সাইজ গাইড',
    labelEn: 'Size Guide',
    textBn:
      'আমাদের স্ট্যান্ডার্ড সাইজ চার্ট: M (চেস্ট ৩৮"), L (চেস্ট ৪০"), XL (চেস্ট ৪২"), XXL (চেস্ট ৪৪")। আপনার পছন্দমতো সাইজ বলুন, স্টক চেক করে দিচ্ছি।',
    textEn:
      'Standard size chart: M (Chest 38"), L (Chest 40"), XL (Chest 42"), XXL (Chest 44"). Let us know your preferred size to verify stock.',
    category: 'sizing',
  },
  {
    id: 'qr_order_info',
    labelBn: 'অর্ডারের তথ্য চাই',
    labelEn: 'Ask Order Details',
    textBn:
      'অর্ডার কনফার্ম করতে অনুগ্রহ করে আপনার ১) পূর্ণ নাম, ২) মোবাইল নম্বর (01XXXXXXXXX), ৩) সম্পূর্ণ ঠিকানা এবং ৪) সাইজ/পরিমাণ লিখে পাঠান।',
    textEn:
      'To confirm your order, please share your 1) Full Name, 2) Phone Number (01XXXXXXXXX), 3) Full Delivery Address, and 4) Size/Quantity.',
    category: 'order',
  },
  {
    id: 'qr_apology',
    labelBn: 'সমস্যা / হিউম্যান সাপোর্ট',
    labelEn: 'Complaint Apology',
    textBn:
      'আপনার অসুবিধার জন্য আমরা আন্তরিকভাবে দুঃখিত। আমাদের সিনিয়র সাপোর্ট টিম এখনই বিষয়টি দেখছে এবং খুব দ্রুত আপনাকে আপডেট জানাবে।',
    textEn:
      'We sincerely apologize for the inconvenience. A human support specialist is reviewing this now and will update you shortly.',
    category: 'support',
  },
];

const BN_DIGIT_MAP: Record<string, string> = {
  '০': '0',
  '১': '1',
  '২': '2',
  '৩': '3',
  '৪': '4',
  '৫': '5',
  '৬': '6',
  '৭': '7',
  '৮': '8',
  '৯': '9',
};

export function normalizeBdPhone(raw: string): string {
  const ascii = String(raw || '').replace(/[০-৯]/g, (ch) => BN_DIGIT_MAP[ch] ?? ch);
  let digits = ascii.replace(/\D/g, '');
  if (digits.startsWith('880') && digits.length === 13) {
    digits = digits.slice(2);
  } else if (digits.startsWith('00880') && digits.length === 15) {
    digits = digits.slice(4);
  }
  return digits;
}

export function isValidBdPhoneBasic(raw: string): boolean {
  const normalized = normalizeBdPhone(raw);
  return /^01[3-9]\d{8}$/.test(normalized);
}

export function isOrderAutoAllowed(
  successRate: number,
  threshold: number = FRAUD_SUCCESS_THRESHOLD
): boolean {
  if (!Number.isFinite(successRate)) return false;
  return successRate >= threshold;
}

export function classifyRiskLevel(
  successRate: number,
  threshold: number = FRAUD_SUCCESS_THRESHOLD
): 'safe' | 'review' | 'high_risk' {
  if (successRate >= threshold) return 'safe';
  if (successRate >= 55) return 'review';
  return 'high_risk';
}

export function formatCourierSummary(result: FraudCheckResult): string {
  const parts = result.couriers
    .filter((c) => c.total > 0)
    .map((c) => `${c.label} ${c.successRate}% (${c.delivered}/${c.total})`);
  if (parts.length === 0) {
    return `${result.delivered}/${result.totalParcels} delivered (${result.overallSuccessRate}%)`;
  }
  return parts.join(' · ');
}

function hashDigits(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

function buildBreakdown(
  provider: 'steadfast' | 'pathao' | 'redx',
  label: string,
  total: number,
  delivered: number
): CourierCheckBreakdown {
  const safeTotal = Math.max(0, total);
  const safeDelivered = Math.max(0, Math.min(safeTotal, delivered));
  const cancelled = Math.max(0, safeTotal - safeDelivered);
  const successRate = safeTotal > 0 ? Math.round((safeDelivered / safeTotal) * 100) : 0;
  return { provider, label, total: safeTotal, delivered: safeDelivered, cancelled, successRate };
}

/**
 * Deterministic multi-courier delivery success ratio evaluator used when no live
 * third-party courier fraud-check API key (e.g. BDCOURIER_API_KEY) is configured.
 */
export function evaluateDeterministicCourierRisk(
  rawPhone: string,
  now: string = new Date().toISOString()
): FraudCheckResult {
  const phone = normalizeBdPhone(rawPhone);
  const h = hashDigits(phone || '01700000000');

  // Predictable high-risk vs trusted sample numbers for QA & admin demos
  let couriers: CourierCheckBreakdown[];
  if (phone === '01700000000' || phone.endsWith('000') || phone.endsWith('999')) {
    couriers = [
      buildBreakdown('steadfast', 'Steadfast', 7, 3),
      buildBreakdown('pathao', 'Pathao', 5, 2),
      buildBreakdown('redx', 'RedX', 4, 2),
    ];
  } else if (phone.endsWith('111') || phone.endsWith('444')) {
    couriers = [
      buildBreakdown('steadfast', 'Steadfast', 6, 4),
      buildBreakdown('pathao', 'Pathao', 5, 3),
      buildBreakdown('redx', 'RedX', 3, 2),
    ];
  } else if (phone === '01712345678') {
    couriers = [
      buildBreakdown('steadfast', 'Steadfast', 9, 8),
      buildBreakdown('pathao', 'Pathao', 5, 5),
      buildBreakdown('redx', 'RedX', 2, 1),
    ];
  } else {
    const sfTotal = 3 + (h % 9);
    const ptTotal = 2 + ((h >> 3) % 7);
    const rxTotal = 1 + ((h >> 6) % 5);
    // Target ~40%–96% spread deterministically
    const baseRate = 0.4 + ((h % 57) / 100);
    const sfDel = Math.round(sfTotal * Math.min(1, baseRate + 0.04));
    const ptDel = Math.round(ptTotal * Math.max(0.15, baseRate - 0.03));
    const rxDel = Math.round(rxTotal * baseRate);
    couriers = [
      buildBreakdown('steadfast', 'Steadfast', sfTotal, sfDel),
      buildBreakdown('pathao', 'Pathao', ptTotal, ptDel),
      buildBreakdown('redx', 'RedX', rxTotal, rxDel),
    ];
  }

  const totalParcels = couriers.reduce((acc, c) => acc + c.total, 0);
  const delivered = couriers.reduce((acc, c) => acc + c.delivered, 0);
  const cancelled = couriers.reduce((acc, c) => acc + c.cancelled, 0);
  const overallSuccessRate = totalParcels > 0 ? Math.round((delivered / totalParcels) * 100) : 0;
  const passesThreshold = isOrderAutoAllowed(overallSuccessRate, FRAUD_SUCCESS_THRESHOLD);

  return {
    phone,
    overallSuccessRate,
    totalParcels,
    delivered,
    cancelled,
    threshold: FRAUD_SUCCESS_THRESHOLD,
    passesThreshold,
    riskLevel: classifyRiskLevel(overallSuccessRate, FRAUD_SUCCESS_THRESHOLD),
    source: 'simulated_courier_check',
    providerNote: 'Simulated Steadfast/Pathao/RedX ratio (set BDCOURIER_API_KEY on server for live API)',
    couriers,
    checkedAt: now,
  };
}
