import type { Order, PaymentMethod, Product } from '../types';
import { calculateOrderTotals, generateOrderNumber, isValidBdPhone } from './commerce';
import { normalizeBdPhone } from './fraudCheck';

export type VoiceOrderConfidence = 'high' | 'medium' | 'low';

export interface RawParsedVoiceOrder {
  customerName?: unknown;
  phone?: unknown;
  address?: unknown;
  productQuery?: unknown;
  matchedProductId?: unknown;
  quantity?: unknown;
  size?: unknown;
  color?: unknown;
  paymentMethod?: unknown;
  confidence?: unknown;
  notes?: unknown;
}

export interface ParsedVoiceOrder {
  transcript: string;
  customerName: string;
  phone: string;
  address: string;
  productQuery: string;
  matchedProductId: string;
  matchedProductName: string;
  unitPrice: number;
  quantity: number;
  size: string;
  color: string;
  paymentMethod: PaymentMethod;
  confidence: VoiceOrderConfidence;
  missingFields: Array<'customerName' | 'phone' | 'address' | 'product'>;
  canAutoSave: boolean;
  notes: string;
}

function cleanText(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

export function normalizePaymentMethod(value: unknown): PaymentMethod {
  const raw = typeof value === 'string' ? value.toLowerCase() : '';
  if (raw.includes('bkash') || raw.includes('বিকাশ')) return 'bkash';
  if (raw.includes('nagad') || raw.includes('নগদ')) return 'nagad';
  return 'cod';
}

export function matchProductFromCatalog(
  query: string,
  matchedProductId: string,
  products: Product[]
): Product | null {
  if (!products.length) return null;

  if (matchedProductId) {
    const byId = products.find((p) => p.id === matchedProductId);
    if (byId) return byId;
  }

  const normalizedQuery = query.trim().toLowerCase();
  if (!normalizedQuery) return null;

  // Exact SKU or name match first
  const exact = products.find(
    (p) =>
      p.sku.toLowerCase() === normalizedQuery ||
      p.name.toLowerCase() === normalizedQuery
  );
  if (exact) return exact;

  // Substring match
  const partial = products.find(
    (p) =>
      p.name.toLowerCase().includes(normalizedQuery) ||
      normalizedQuery.includes(p.name.toLowerCase()) ||
      normalizedQuery.includes(p.sku.toLowerCase())
  );
  if (partial) return partial;

  // Token overlap scoring (handles Bangla/Banglish partial product names)
  const queryTokens = normalizedQuery
    .split(/[\s,.\-_/()]+/)
    .filter((tok) => tok.length >= 2);
  if (!queryTokens.length) return null;

  let bestProduct: Product | null = null;
  let bestScore = 0;

  for (const product of products) {
    const haystack = `${product.name} ${product.sku} ${product.category} ${product.color}`.toLowerCase();
    let score = 0;
    for (const token of queryTokens) {
      if (haystack.includes(token)) {
        score += 1;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      bestProduct = product;
    }
  }

  return bestScore > 0 ? bestProduct : null;
}

export function normalizeParsedVoiceOrder(
  raw: RawParsedVoiceOrder | null | undefined,
  transcript: string,
  products: Product[],
  fallbackPhone = ''
): ParsedVoiceOrder {
  const safeTranscript = cleanText(transcript, 2000);
  const customerName = cleanText(raw?.customerName, 120);
  const rawPhone = cleanText(raw?.phone, 30) || cleanText(fallbackPhone, 30);
  const phoneDigits = normalizeBdPhone(rawPhone);
  const phone = phoneDigits.length >= 10 ? phoneDigits : rawPhone;
  const address = cleanText(raw?.address, 400);
  const productQuery = cleanText(raw?.productQuery, 160);
  const requestedProductId = cleanText(raw?.matchedProductId, 128);
  const size = cleanText(raw?.size, 32);
  const color = cleanText(raw?.color, 40);
  const notes = cleanText(raw?.notes, 240);

  const qtyNum = Number(raw?.quantity);
  const quantity =
    Number.isFinite(qtyNum) && qtyNum >= 1 ? Math.min(999, Math.round(qtyNum)) : 1;

  const matched = matchProductFromCatalog(productQuery, requestedProductId, products);
  const paymentMethod = normalizePaymentMethod(raw?.paymentMethod);

  const missingFields: ParsedVoiceOrder['missingFields'] = [];
  if (!customerName) missingFields.push('customerName');
  if (!phone || !isValidBdPhone(phone)) missingFields.push('phone');
  if (!address) missingFields.push('address');
  if (!matched && !productQuery) missingFields.push('product');

  const rawConf = typeof raw?.confidence === 'string' ? raw.confidence.toLowerCase() : '';
  let confidence: VoiceOrderConfidence = 'low';
  if (missingFields.length === 0 && (rawConf === 'high' || matched)) {
    confidence = 'high';
  } else if (missingFields.length <= 1 && (customerName || phone)) {
    confidence = 'medium';
  }

  return {
    transcript: safeTranscript,
    customerName,
    phone,
    address,
    productQuery: productQuery || matched?.name || '',
    matchedProductId: matched?.id || '',
    matchedProductName: matched?.name || productQuery || '',
    unitPrice: matched?.price ?? 0,
    quantity,
    size,
    color,
    paymentMethod,
    confidence,
    missingFields,
    canAutoSave: missingFields.length === 0 && Boolean(matched || productQuery),
    notes,
  };
}

export function formatVoiceItemsSummary(params: {
  itemName: string;
  size?: string;
  color?: string;
  quantity: number;
}): string {
  const name = params.itemName.trim() || 'Voice Order Item';
  const extras = [params.color?.trim(), params.size?.trim()].filter(Boolean).join(', ');
  const base = extras ? `${name} (${extras})` : name;
  return `${base} x${Math.max(1, Math.round(params.quantity || 1))}`.slice(0, 400);
}

export function buildOrderPayloadFromVoiceOrder(params: {
  existingOrdersCount: number;
  customerName: string;
  phone: string;
  address: string;
  productId?: string;
  itemName: string;
  unitPrice: number;
  quantity: number;
  size?: string;
  color?: string;
  paymentMethod: PaymentMethod;
  transcript: string;
  notes?: string;
  deliveryInsideDhaka?: number;
  deliveryOutsideDhaka?: number;
  status?: 'pending' | 'confirmed';
}): Omit<Order, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'> {
  const safeQty = Math.max(1, Math.round(Number(params.quantity) || 1));
  const safePrice = Math.max(0, Number(params.unitPrice) || 0);
  const totals = calculateOrderTotals(
    safePrice,
    safeQty,
    params.address,
    params.deliveryInsideDhaka ?? 70,
    params.deliveryOutsideDhaka ?? 130
  );

  const itemsSummary = formatVoiceItemsSummary({
    itemName: params.itemName,
    size: params.size,
    color: params.color,
    quantity: safeQty,
  });

  const summaryPrefix = params.notes?.trim()
    ? `Voice Order (${params.notes.trim()})`
    : 'Created automatically from voice call transcript';

  return {
    orderNumber: generateOrderNumber(params.existingOrdersCount),
    customerId: '',
    customerName: params.customerName.trim().slice(0, 120),
    phone: normalizeBdPhone(params.phone) || params.phone.trim().slice(0, 30),
    address: params.address.trim().slice(0, 400),
    itemsSummary,
    productId: (params.productId || '').slice(0, 128),
    quantity: safeQty,
    subtotal: totals.subtotal,
    deliveryCharge: totals.deliveryCharge,
    totalAmount: totals.totalAmount,
    status: params.status ?? 'confirmed',
    courierProvider: 'none',
    trackingId: '',
    paymentMethod: params.paymentMethod,
    callStatus: 'confirmed',
    callSummary: `${summaryPrefix} — ${itemsSummary}`.slice(0, 400),
    callTranscript: params.transcript.trim().slice(0, 2000),
    callAttempts: 1,
    lastCallAt: new Date().toISOString(),
    sourceChannel: 'manual',
  };
}
