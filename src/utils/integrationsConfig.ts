import type { SubscriptionPlan } from '../types';
import type { ChannelIntegrationConfig } from './channels';
import { normalizeExternalProducts, type NormalizedProductDraft } from './productApi';

export type SyncInterval = 'manual' | '1h' | '6h' | '24h';

export interface ProductFieldMapping {
  name: string;
  price: string;
  stock: string;
  sku: string;
  category: string;
  sizes: string;
  color: string;
  imageUrl: string;
  description: string;
}

export interface ProductValidationResult {
  draft: NormalizedProductDraft;
  issues: Array<'missing_image' | 'zero_price' | 'zero_stock' | 'missing_sku'>;
  isValid: boolean;
}

export interface SyncLogEntry {
  id: string;
  source: 'external_api' | 'google_sheet' | 'csv_upload' | 'shopify' | 'woocommerce' | 'facebook_catalog';
  status: 'success' | 'warning' | 'error';
  added: number;
  updated: number;
  failed: number;
  note: string;
  createdAt: string;
}

export interface WidgetConfigOptions {
  origin: string;
  widgetKey: string;
  title: string;
  color: string;
  position: 'bottom-right' | 'bottom-left';
  offset: number;
  greeting?: string;
  logoUrl?: string;
  prompts?: string;
  autoContext?: boolean;
}

export function getPlanDomainLimit(plan: SubscriptionPlan | undefined): number {
  if (plan === 'payg' || plan === 'pro') return Infinity;
  if (plan === 'growth') return 3;
  return 1;
}

export function normalizeDomainEntry(raw: string): string {
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) return '';
  const withProto = /^https?:\/\//.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(withProto);
    if (!parsed.hostname || !parsed.hostname.includes('.')) return '';
    return parsed.origin;
  } catch {
    return '';
  }
}

export function parseAllowedDomains(raw: string | undefined): string[] {
  if (!raw) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(',')) {
    const norm = normalizeDomainEntry(part) || part.trim().toLowerCase();
    if (!norm || seen.has(norm)) continue;
    seen.add(norm);
    out.push(norm);
  }
  return out;
}

export function addAllowedDomain(
  currentRaw: string,
  newDomain: string,
  plan: SubscriptionPlan | undefined
): { ok: boolean; domains: string[]; serialized: string; error?: 'invalid' | 'duplicate' | 'plan_limit' } {
  const existing = parseAllowedDomains(currentRaw);
  const normalized = normalizeDomainEntry(newDomain);
  if (!normalized) {
    return { ok: false, domains: existing, serialized: existing.join(', '), error: 'invalid' };
  }
  if (existing.some((d) => d.toLowerCase() === normalized.toLowerCase())) {
    return { ok: false, domains: existing, serialized: existing.join(', '), error: 'duplicate' };
  }
  const limit = getPlanDomainLimit(plan);
  if (existing.length >= limit) {
    return { ok: false, domains: existing, serialized: existing.join(', '), error: 'plan_limit' };
  }
  const next = [...existing, normalized];
  return { ok: true, domains: next, serialized: next.join(', ') };
}

export function removeAllowedDomain(
  currentRaw: string,
  domainToRemove: string
): { domains: string[]; serialized: string } {
  const target = domainToRemove.trim().toLowerCase();
  const next = parseAllowedDomains(currentRaw).filter((d) => d.toLowerCase() !== target);
  return { domains: next, serialized: next.join(', ') };
}

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function sanitizeHexColor(raw: string | undefined, fallback = '#0b57d0'): string {
  const trimmed = (raw || '').trim();
  return /^#[0-9a-fA-F]{6}$/.test(trimmed) ? trimmed : fallback;
}

export function buildWidgetEmbedSnippet(opts: WidgetConfigOptions): string {
  const cleanOrigin = opts.origin.replace(/\/+$/, '');
  const color = sanitizeHexColor(opts.color);
  const offset = Math.max(8, Math.min(120, Math.round(Number(opts.offset) || 20)));
  const attrs: string[] = [
    `src="${escapeHtmlAttr(`${cleanOrigin}/widget.js`)}"`,
    `data-shop-key="${escapeHtmlAttr(opts.widgetKey)}"`,
    `data-title="${escapeHtmlAttr(opts.title)}"`,
    `data-color="${color}"`,
    `data-position="${opts.position === 'bottom-left' ? 'bottom-left' : 'bottom-right'}"`,
    `data-offset="${offset}"`,
  ];
  if (opts.greeting?.trim()) {
    attrs.push(`data-greeting="${escapeHtmlAttr(opts.greeting.trim().slice(0, 240))}"`);
  }
  if (opts.logoUrl?.trim() && /^https?:\/\//i.test(opts.logoUrl.trim())) {
    attrs.push(`data-logo="${escapeHtmlAttr(opts.logoUrl.trim().slice(0, 300))}"`);
  }
  if (opts.prompts?.trim()) {
    attrs.push(`data-prompts="${escapeHtmlAttr(opts.prompts.trim().slice(0, 240))}"`);
  }
  if (opts.autoContext) {
    attrs.push(`data-auto-context="true"`);
  }
  return `<script ${attrs.join(' ')} async></script>`;
}

export function toGoogleSheetCsvUrl(rawUrl: string): { ok: boolean; url?: string; error?: string } {
  const trimmed = rawUrl.trim();
  if (!trimmed) return { ok: false, error: 'Sheet or CSV URL is required.' };
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'Enter a valid https:// Google Sheet or CSV URL.' };
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { ok: false, error: 'Only HTTP/HTTPS URLs are supported.' };
  }

  if (parsed.hostname.includes('docs.google.com') && parsed.pathname.includes('/spreadsheets/d/')) {
    const match = parsed.pathname.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/);
    if (!match) return { ok: false, error: 'Could not extract Google Sheet ID from URL.' };
    if (parsed.pathname.includes('/pub')) {
      const pubUrl = new URL(parsed.toString());
      pubUrl.searchParams.set('output', 'csv');
      return { ok: true, url: pubUrl.toString() };
    }
    const gid = parsed.searchParams.get('gid') || parsed.hash.match(/gid=(\d+)/)?.[1] || '0';
    return {
      ok: true,
      url: `https://docs.google.com/spreadsheets/d/${match[1]}/export?format=csv&gid=${gid}`,
    };
  }

  return { ok: true, url: parsed.toString() };
}

/** Parses RFC-4180 style CSV text (handles quoted commas and escaped quotes). */
export function parseCsvToRecords(csvText: string): Array<Record<string, string>> {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  const normalized = csvText.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  for (let i = 0; i < normalized.length; i += 1) {
    const ch = normalized[i];
    const next = normalized[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field.trim());
      field = '';
    } else if (ch === '\n') {
      row.push(field.trim());
      if (row.some((cell) => cell.length > 0)) rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  row.push(field.trim());
  if (row.some((cell) => cell.length > 0)) rows.push(row);

  if (rows.length < 2) return [];
  const headers = rows[0].map((h, i) => h || `column_${i + 1}`);
  return rows.slice(1).map((cells) => {
    const record: Record<string, string> = {};
    headers.forEach((header, idx) => {
      record[header] = cells[idx] ?? '';
    });
    return record;
  });
}

function extractRawArray(payload: unknown): Array<Record<string, unknown>> {
  if (Array.isArray(payload)) {
    return payload.filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'));
  }
  if (payload && typeof payload === 'object') {
    const obj = payload as Record<string, unknown>;
    for (const key of ['products', 'data', 'items', 'results', 'catalog']) {
      const val = obj[key];
      if (Array.isArray(val)) {
        return val.filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'));
      }
      if (val && typeof val === 'object') {
        const nested = val as Record<string, unknown>;
        if (Array.isArray(nested.products)) {
          return nested.products.filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'));
        }
        if (Array.isArray(nested.items)) {
          return nested.items.filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'));
        }
      }
    }
  }
  return [];
}

export function extractPayloadObjectKeys(payload: unknown): string[] {
  const arr = extractRawArray(payload);
  const keySet = new Set<string>();
  for (const item of arr.slice(0, 5)) {
    for (const k of Object.keys(item)) {
      keySet.add(k);
    }
  }
  return Array.from(keySet);
}

function pickKey(keys: string[], candidates: string[]): string {
  const lowerMap = new Map(keys.map((k) => [k.toLowerCase(), k]));
  for (const cand of candidates) {
    const exact = lowerMap.get(cand.toLowerCase());
    if (exact) return exact;
  }
  for (const cand of candidates) {
    const partial = keys.find((k) => k.toLowerCase().includes(cand.toLowerCase()));
    if (partial) return partial;
  }
  return '';
}

export function autoDetectFieldMapping(keys: string[]): ProductFieldMapping {
  return {
    name: pickKey(keys, ['name', 'title', 'product_name', 'product']),
    price: pickKey(keys, ['price', 'sale_price', 'regular_price', 'unitPrice', 'amount', 'cost']),
    stock: pickKey(keys, ['stock', 'stock_quantity', 'quantity', 'qty', 'inventory_quantity', 'inventory']),
    sku: pickKey(keys, ['sku', 'code', 'product_code', 'id']),
    category: pickKey(keys, ['category', 'product_type', 'type', 'group']),
    sizes: pickKey(keys, ['sizes', 'size', 'variant', 'variants']),
    color: pickKey(keys, ['color', 'colour']),
    imageUrl: pickKey(keys, ['imageUrl', 'image_url', 'thumbnail', 'image', 'photo', 'img']),
    description: pickKey(keys, ['description', 'short_description', 'body_html', 'details']),
  };
}

export function normalizeProductsWithMapping(
  payload: unknown,
  mapping: ProductFieldMapping
): { items: NormalizedProductDraft[]; detectedFormat: string } {
  const rawArr = extractRawArray(payload);
  if (rawArr.length === 0) return { items: [], detectedFormat: 'empty' };

  const remapped = rawArr.map((row, idx) => ({
    id: row.id ?? row[mapping.sku] ?? `map_${idx + 1}`,
    sku: mapping.sku ? row[mapping.sku] : row.sku,
    name: mapping.name ? row[mapping.name] : row.name ?? row.title,
    category: mapping.category ? row[mapping.category] : row.category,
    price: mapping.price ? row[mapping.price] : row.price,
    stock: mapping.stock ? row[mapping.stock] : row.stock,
    sizes: mapping.sizes ? row[mapping.sizes] : row.sizes,
    color: mapping.color ? row[mapping.color] : row.color,
    imageUrl: mapping.imageUrl ? row[mapping.imageUrl] : row.imageUrl,
    description: mapping.description ? row[mapping.description] : row.description,
  }));

  const normalized = normalizeExternalProducts({ products: remapped });
  return { items: normalized.items, detectedFormat: 'custom-mapped' };
}

export function validateProductDrafts(drafts: NormalizedProductDraft[]): {
  results: ProductValidationResult[];
  validCount: number;
  warningCount: number;
} {
  let validCount = 0;
  let warningCount = 0;
  const results = drafts.map((draft) => {
    const issues: ProductValidationResult['issues'] = [];
    if (!draft.imageUrl || !draft.imageUrl.trim()) issues.push('missing_image');
    if (!Number.isFinite(draft.price) || draft.price <= 0) issues.push('zero_price');
    if (!Number.isFinite(draft.stock) || draft.stock <= 0) issues.push('zero_stock');
    if (!draft.sku || !draft.sku.trim()) issues.push('missing_sku');

    const isValid = issues.length === 0;
    if (isValid) validCount += 1;
    else warningCount += 1;

    return { draft, issues, isValid };
  });
  return { results, validCount, warningCount };
}

export function computeChannelHealth(
  config: ChannelIntegrationConfig | undefined,
  serverTokenActive?: boolean
): {
  level: 'healthy' | 'warning' | 'disconnected';
  labelEn: string;
  labelBn: string;
} {
  if (!config || !config.enabled) {
    return { level: 'disconnected', labelEn: 'Disconnected', labelBn: 'বিচ্ছিন্ন' };
  }
  const tokenLive = serverTokenActive !== undefined ? serverTokenActive : config.secretConfigured;
  if (tokenLive) {
    return { level: 'healthy', labelEn: 'Healthy', labelBn: 'সক্রিয়' };
  }
  if (serverTokenActive === false && config.secretConfigured) {
    return { level: 'warning', labelEn: 'Token Re-save Needed', labelBn: 'টোকেন দিন' };
  }
  return { level: 'warning', labelEn: 'Webhook Ready', labelBn: 'টোকেন বাকি' };
}

export function isWithinOfficeHours(
  startHHMM: string | undefined,
  endHHMM: string | undefined,
  now: Date = new Date()
): boolean {
  if (!startHHMM || !endHHMM) return true;
  const sMatch = startHHMM.match(/^(\d{2}):(\d{2})$/);
  const eMatch = endHHMM.match(/^(\d{2}):(\d{2})$/);
  if (!sMatch || !eMatch) return true;
  const currentMins = now.getHours() * 60 + now.getMinutes();
  const startMins = Number(sMatch[1]) * 60 + Number(sMatch[2]);
  const endMins = Number(eMatch[1]) * 60 + Number(eMatch[2]);
  if (startMins <= endMins) {
    return currentMins >= startMins && currentMins <= endMins;
  }
  // Overnight window (e.g., 22:00 to 06:00)
  return currentMins >= startMins || currentMins <= endMins;
}
