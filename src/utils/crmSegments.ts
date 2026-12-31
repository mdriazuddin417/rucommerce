import type { Channel, Customer } from '../types';

export const MAX_TAG_LENGTH = 32;
export const MAX_CUSTOMER_TAGS_LENGTH = 200;

export type CrmSegmentId =
  | 'all'
  | 'vip'
  | 'repeat'
  | 'leads'
  | 'at_risk'
  | 'untagged';

export type CrmChannelFilter = 'all' | Channel;
export type CrmSortBy = 'recent' | 'spend_desc' | 'orders_desc' | 'name_asc';

export interface CrmSegmentDefinition {
  id: CrmSegmentId;
  labelEn: string;
  labelBn: string;
  descEn: string;
  descBn: string;
}

export const CRM_SEGMENTS: CrmSegmentDefinition[] = [
  {
    id: 'all',
    labelEn: 'All Customers',
    labelBn: 'সব কাস্টমার',
    descEn: 'Every customer record in your workspace',
    descBn: 'সব কাস্টমার রেকর্ড',
  },
  {
    id: 'vip',
    labelEn: 'VIP / High Value',
    labelBn: 'VIP / হাই ভ্যালু',
    descEn: 'Spend ≥ ৳4,000 or tagged VIP',
    descBn: 'খরচ ≥ ৳৪,০০০ বা VIP ট্যাগ',
  },
  {
    id: 'repeat',
    labelEn: 'Repeat Buyers',
    labelBn: 'রিপিট ক্রেতা',
    descEn: '2+ orders or tagged repeat',
    descBn: '২ বা তার বেশি অর্ডার',
  },
  {
    id: 'leads',
    labelEn: 'Hot Leads',
    labelBn: 'হট লিড',
    descEn: '0 orders yet or tagged lead/inquiry',
    descBn: 'এখনো অর্ডার করেননি বা লিড ট্যাগ',
  },
  {
    id: 'at_risk',
    labelEn: 'Needs Attention',
    labelBn: 'সহায়তা প্রয়োজন',
    descEn: 'Tagged escalated, exchange, refund, or risk',
    descBn: 'এক্সচেঞ্জ, রিফান্ড বা অভিযোগ ট্যাগ',
  },
  {
    id: 'untagged',
    labelEn: 'Untagged',
    labelBn: 'ট্যাগবিহীন',
    descEn: 'Customers without any custom tags yet',
    descBn: 'যাদের এখনো কোনো ট্যাগ নেই',
  },
];

export const SUGGESTED_QUICK_TAGS: string[] = [
  'VIP',
  'Repeat Buyer',
  'Hot Lead',
  'COD Preferred',
  'Inside Dhaka',
  'Outside Dhaka',
  'Wholesale',
  'Follow Up',
  'Exchange',
];

function normalizeWhitespace(value: string): string {
  return value.trim().replace(/\s+/g, ' ');
}

export function parseCustomerTags(rawTags: string | undefined | null): string[] {
  if (!rawTags) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const part of rawTags.split(',')) {
    const cleaned = normalizeWhitespace(part);
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(cleaned);
  }
  return result;
}

export function serializeCustomerTags(tags: string[]): string {
  const unique = parseCustomerTags(tags.join(','));
  return unique.join(', ');
}

export interface AddTagResult {
  ok: boolean;
  tags: string[];
  serialized: string;
  error?: 'empty' | 'duplicate' | 'too_long' | 'limit_exceeded';
}

export function addCustomerTag(rawTags: string, newTag: string): AddTagResult {
  const existing = parseCustomerTags(rawTags);
  const cleaned = normalizeWhitespace(newTag.replace(/,/g, ' '));
  if (!cleaned) {
    return { ok: false, tags: existing, serialized: serializeCustomerTags(existing), error: 'empty' };
  }
  if (cleaned.length > MAX_TAG_LENGTH) {
    return {
      ok: false,
      tags: existing,
      serialized: serializeCustomerTags(existing),
      error: 'too_long',
    };
  }
  if (existing.some((t) => t.toLowerCase() === cleaned.toLowerCase())) {
    return {
      ok: false,
      tags: existing,
      serialized: serializeCustomerTags(existing),
      error: 'duplicate',
    };
  }
  const next = [...existing, cleaned];
  const serialized = next.join(', ');
  if (serialized.length > MAX_CUSTOMER_TAGS_LENGTH) {
    return {
      ok: false,
      tags: existing,
      serialized: serializeCustomerTags(existing),
      error: 'limit_exceeded',
    };
  }
  return { ok: true, tags: next, serialized };
}

export function removeCustomerTag(
  rawTags: string,
  tagToRemove: string
): { tags: string[]; serialized: string } {
  const target = normalizeWhitespace(tagToRemove).toLowerCase();
  const next = parseCustomerTags(rawTags).filter((t) => t.toLowerCase() !== target);
  return { tags: next, serialized: next.join(', ') };
}

export interface TagCountItem {
  tag: string;
  count: number;
}

export function collectUniqueTags(customers: Customer[]): TagCountItem[] {
  const map = new Map<string, { label: string; count: number }>();
  for (const customer of customers) {
    for (const tag of parseCustomerTags(customer.tags)) {
      const key = tag.toLowerCase();
      const current = map.get(key);
      if (current) {
        current.count += 1;
      } else {
        map.set(key, { label: tag, count: 1 });
      }
    }
  }
  return Array.from(map.values())
    .map((entry) => ({ tag: entry.label, count: entry.count }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
}

export function matchesSegment(customer: Customer, segment: CrmSegmentId): boolean {
  const tags = parseCustomerTags(customer.tags).map((t) => t.toLowerCase());
  const hasTagMatching = (pattern: RegExp) => tags.some((t) => pattern.test(t));

  switch (segment) {
    case 'all':
      return true;
    case 'vip':
      return (Number(customer.totalSpent) || 0) >= 4000 || hasTagMatching(/\bvip\b|high[\s-]*value/);
    case 'repeat':
      return (Number(customer.totalOrders) || 0) >= 2 || hasTagMatching(/repeat|loyal/);
    case 'leads':
      return (
        (Number(customer.totalOrders) || 0) === 0 ||
        hasTagMatching(/lead|inquiry|prospect/)
      );
    case 'at_risk':
      return hasTagMatching(/escalat|exchange|refund|complaint|risk|hold|return|damaged/);
    case 'untagged':
      return tags.length === 0;
    default:
      return true;
  }
}

export function buildSegmentCounts(customers: Customer[]): Record<CrmSegmentId, number> {
  const counts: Record<CrmSegmentId, number> = {
    all: customers.length,
    vip: 0,
    repeat: 0,
    leads: 0,
    at_risk: 0,
    untagged: 0,
  };
  for (const customer of customers) {
    if (matchesSegment(customer, 'vip')) counts.vip += 1;
    if (matchesSegment(customer, 'repeat')) counts.repeat += 1;
    if (matchesSegment(customer, 'leads')) counts.leads += 1;
    if (matchesSegment(customer, 'at_risk')) counts.at_risk += 1;
    if (matchesSegment(customer, 'untagged')) counts.untagged += 1;
  }
  return counts;
}

export interface CustomerFilterOptions {
  search: string;
  segment: CrmSegmentId;
  channel: CrmChannelFilter;
  selectedTags: string[];
  sortBy: CrmSortBy;
}

export function filterCustomers(
  customers: Customer[],
  options: CustomerFilterOptions
): Customer[] {
  const query = options.search.trim().toLowerCase();
  const requiredTags = options.selectedTags.map((t) => t.toLowerCase());

  const filtered = customers.filter((customer) => {
    if (!matchesSegment(customer, options.segment)) return false;
    if (options.channel !== 'all' && customer.channel !== options.channel) return false;

    if (requiredTags.length > 0) {
      const custTags = new Set(parseCustomerTags(customer.tags).map((t) => t.toLowerCase()));
      for (const req of requiredTags) {
        if (!custTags.has(req)) return false;
      }
    }

    if (query) {
      const haystack = [
        customer.name,
        customer.phone,
        customer.address,
        customer.tags,
        customer.notes,
        customer.channel,
      ]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(query)) return false;
    }

    return true;
  });

  return [...filtered].sort((a, b) => {
    switch (options.sortBy) {
      case 'spend_desc':
        return (Number(b.totalSpent) || 0) - (Number(a.totalSpent) || 0);
      case 'orders_desc':
        return (Number(b.totalOrders) || 0) - (Number(a.totalOrders) || 0);
      case 'name_asc':
        return a.name.localeCompare(b.name);
      case 'recent':
      default: {
        const tA = new Date(a.lastMessageAt || a.updatedAt).getTime() || 0;
        const tB = new Date(b.lastMessageAt || b.updatedAt).getTime() || 0;
        return tB - tA;
      }
    }
  });
}

export function computeSegmentSummary(customers: Customer[]): {
  totalCustomers: number;
  totalSpend: number;
  avgSpend: number;
} {
  const totalCustomers = customers.length;
  const totalSpend = customers.reduce((sum, c) => sum + (Number(c.totalSpent) || 0), 0);
  const avgSpend = totalCustomers > 0 ? Math.round(totalSpend / totalCustomers) : 0;
  return { totalCustomers, totalSpend, avgSpend };
}
