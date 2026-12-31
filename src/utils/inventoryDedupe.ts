import type { Product } from '../types';
import type { NormalizedProductDraft } from './productApi';

export function normalizeSkuKey(raw?: string): string {
  return String(raw || '').trim().toLowerCase();
}

export function sanitizeProductId(raw?: string): string {
  return String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 120);
}

/** Clamps product text fields to strictly match firestore.rules isValidProduct() limits with zero undefined values. */
export function clampProductFieldsForStorage(
  input: Omit<Product, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>
): Omit<Product, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'> {
  const base: Omit<Product, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'> = {
    sku: (String(input.sku || 'SKU-001').trim() || 'SKU-001').slice(0, 40),
    name: (String(input.name || 'Unnamed Product').trim() || 'Unnamed Product').slice(0, 140),
    category: (String(input.category || 'General').trim() || 'General').slice(0, 60),
    price: Math.max(0, Math.round(Number(input.price) || 0)),
    stock: Math.max(0, Math.floor(Number(input.stock) || 0)),
    lowStockThreshold: Math.max(0, Math.floor(Number(input.lowStockThreshold) || 0)),
    sizes: String(input.sizes || 'Standard').trim().slice(0, 120),
    color: String(input.color || '').trim().slice(0, 60),
    imageUrl: String(input.imageUrl || '').trim().slice(0, 500),
    description: String(input.description || '').trim().slice(0, 600),
  };
  if (typeof input.costPrice === 'number' && Number.isFinite(input.costPrice)) {
    base.costPrice = Math.max(0, Math.round(input.costPrice));
  }
  return base;
}

export interface BatchUpsertPlan {
  recordsToSave: Product[];
  nextProducts: Product[];
  duplicateIdsToDelete: string[];
  addedCount: number;
  updatedCount: number;
}

/**
 * Deduplicates incoming items by normalized SKU (or ID), matches them against existing inventory
 * by ID or SKU so re-syncing updates in place instead of creating duplicates, and flags any
 * redundant duplicate copies already present in inventory for cleanup.
 */
export function planProductBatchUpsert(
  incomingList: Array<Omit<Product, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'> & { id?: string }>,
  existingProducts: Product[],
  ownerId: string,
  nowIso = new Date().toISOString()
): BatchUpsertPlan {
  const existingById = new Map<string, Product>();
  const existingBySku = new Map<string, Product[]>();

  for (const prod of existingProducts) {
    existingById.set(prod.id, prod);
    const skuKey = normalizeSkuKey(prod.sku);
    if (skuKey) {
      const list = existingBySku.get(skuKey) || [];
      list.push(prod);
      existingBySku.set(skuKey, list);
    }
  }

  // Deduplicate incoming batch itself (latest wins on same SKU/ID)
  const dedupedIncoming = new Map<string, (typeof incomingList)[number]>();
  incomingList.forEach((raw, idx) => {
    const skuKey = normalizeSkuKey(raw.sku);
    const idKey = sanitizeProductId(raw.id);
    const key = skuKey ? `sku:${skuKey}` : idKey ? `id:${idKey}` : `row:${idx}`;
    dedupedIncoming.set(key, raw);
  });

  const recordsToSave: Product[] = [];
  const upsertedById = new Map<string, Product>();
  const duplicateIdsToDeleteSet = new Set<string>();
  let addedCount = 0;
  let updatedCount = 0;

  for (const raw of dedupedIncoming.values()) {
    const clamped = clampProductFieldsForStorage(raw);
    const skuKey = normalizeSkuKey(clamped.sku);
    const preferredId = sanitizeProductId(raw.id);

    const matchedById = preferredId ? existingById.get(preferredId) : undefined;
    const skuMatches = skuKey ? existingBySku.get(skuKey) || [] : [];
    const primaryMatch = matchedById || skuMatches[0];

    // If multiple legacy duplicates share this SKU, mark extras for removal
    if (skuMatches.length > 0 && primaryMatch) {
      for (const candidate of skuMatches) {
        if (candidate.id !== primaryMatch.id) {
          duplicateIdsToDeleteSet.add(candidate.id);
        }
      }
    }

    const fallbackId = `prod_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const recordId = primaryMatch?.id || preferredId || fallbackId;

    const record: Product = {
      ...clamped,
      id: recordId,
      ownerId,
      createdAt: primaryMatch?.createdAt || nowIso,
      updatedAt: nowIso,
    };

    if (primaryMatch) updatedCount += 1;
    else addedCount += 1;

    recordsToSave.push(record);
    upsertedById.set(record.id, record);
  }

  const nextProducts: Product[] = [
    ...recordsToSave,
    ...existingProducts.filter(
      (p) => !upsertedById.has(p.id) && !duplicateIdsToDeleteSet.has(p.id)
    ),
  ];

  return {
    recordsToSave,
    nextProducts,
    duplicateIdsToDelete: Array.from(duplicateIdsToDeleteSet),
    addedCount,
    updatedCount,
  };
}

export interface DeduplicationPlan {
  uniqueProducts: Product[];
  duplicateIdsToDelete: string[];
  duplicateCount: number;
}

/**
 * Finds duplicate products sharing the same normalized SKU (or identical name+price if SKU missing),
 * keeping the newest/canonical entry and listing duplicate IDs to remove.
 */
export function planProductDeduplication(products: Product[]): DeduplicationPlan {
  const seen = new Map<string, Product>();
  const duplicateIdsToDelete: string[] = [];

  // Sort newest updatedAt first, preferring deterministic prod_fb_ IDs on ties
  const ordered = [...products].sort((a, b) => {
    const timeCmp = String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''));
    if (timeCmp !== 0) return timeCmp;
    const aFb = a.id.startsWith('prod_fb_') ? 1 : 0;
    const bFb = b.id.startsWith('prod_fb_') ? 1 : 0;
    return bFb - aFb;
  });

  for (const prod of ordered) {
    const skuKey = normalizeSkuKey(prod.sku);
    const key = skuKey
      ? `sku:${skuKey}`
      : `name:${prod.name.trim().toLowerCase()}|${Math.round(prod.price)}`;
    if (seen.has(key)) {
      duplicateIdsToDelete.push(prod.id);
    } else {
      seen.set(key, prod);
    }
  }

  return {
    uniqueProducts: Array.from(seen.values()),
    duplicateIdsToDelete,
    duplicateCount: duplicateIdsToDelete.length,
  };
}

export type InventoryStockFilter = 'all' | 'in_stock' | 'low_stock' | 'out_of_stock';
export type InventorySortBy = 'recent' | 'price_asc' | 'price_desc' | 'name_asc' | 'stock_asc';

/** Filters and sorts products for the Amazon-style Inventory view. */
export function filterAndSortInventory(
  products: Product[],
  opts: {
    search?: string;
    category?: string;
    stockFilter?: InventoryStockFilter;
    sortBy?: InventorySortBy;
  }
): Product[] {
  const q = String(opts.search || '').trim().toLowerCase();
  const cat = String(opts.category || '').trim();
  const stockFilter = opts.stockFilter || 'all';
  const sortBy = opts.sortBy || 'recent';

  const filtered = products.filter((p) => {
    if (cat && cat !== 'all' && p.category !== cat) return false;

    if (stockFilter === 'out_of_stock' && p.stock > 0) return false;
    if (stockFilter === 'low_stock' && (p.stock === 0 || p.stock > p.lowStockThreshold)) return false;
    if (stockFilter === 'in_stock' && p.stock <= 0) return false;

    if (q) {
      const hay = `${p.name} ${p.sku} ${p.category} ${p.color || ''} ${p.description || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  if (sortBy === 'price_asc') {
    return [...filtered].sort((a, b) => a.price - b.price);
  }
  if (sortBy === 'price_desc') {
    return [...filtered].sort((a, b) => b.price - a.price);
  }
  if (sortBy === 'name_asc') {
    return [...filtered].sort((a, b) => a.name.localeCompare(b.name));
  }
  if (sortBy === 'stock_asc') {
    return [...filtered].sort((a, b) => a.stock - b.stock);
  }
  return filtered;
}

export function isDailySyncDue(lastSyncAt: string | undefined, interval: string | undefined, nowMs = Date.now()): boolean {
  if (!interval || interval === 'manual') return false;
  const intervalMs =
    interval === '1h'
      ? 3600_000
      : interval === '6h'
        ? 6 * 3600_000
        : 24 * 3600_000; // 24h daily default
  if (!lastSyncAt) return true;
  const parsed = Date.parse(lastSyncAt);
  if (!Number.isFinite(parsed)) return true;
  return nowMs - parsed >= intervalMs;
}
