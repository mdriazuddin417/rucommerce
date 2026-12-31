import type { Product } from '../types';
import { sanitizeId } from './commerce';

export interface NormalizedProductDraft {
  id: string;
  sku: string;
  name: string;
  category: string;
  price: number;
  stock: number;
  lowStockThreshold: number;
  sizes: string;
  color: string;
  imageUrl: string;
  description: string;
  productUrl?: string;
}

export const RECOMMENDED_PRODUCT_API_RESPONSE = `{
  "products": [
    {
      "id": "ext_101",
      "sku": "TSH-BLK-M",
      "name": "Premium Cotton Oversized T-Shirt",
      "category": "Men Fashion",
      "price": 690,
      "currency": "BDT",
      "stock": 24,
      "sizes": ["M", "L", "XL"],
      "color": "Jet Black",
      "imageUrl": "https://yourshop.com/images/tshirt-black.jpg",
      "description": "220 GSM combed cotton, pre-shrunk, regular drop shoulder.",
      "productUrl": "https://yourshop.com/product/cotton-tshirt"
    },
    {
      "id": "ext_102",
      "sku": "SKN-SER-30",
      "name": "Vitamin C Brightening Serum 30ml",
      "category": "Skincare",
      "price": 1250,
      "currency": "BDT",
      "stock": 12,
      "sizes": ["30ml"],
      "color": "Standard",
      "imageUrl": "https://yourshop.com/images/serum.jpg",
      "description": "15% Vitamin C + Hyaluronic Acid for daily glow.",
      "productUrl": "https://yourshop.com/product/vit-c-serum"
    }
  ]
}`;

export function isValidExternalProductUrl(rawUrl: string): { ok: boolean; reason?: string; isLocalDemo?: boolean } {
  const trimmed = rawUrl.trim();
  if (!trimmed) return { ok: false, reason: 'Product API URL is required.' };
  if (trimmed === '/api/demo/external-products') {
    return { ok: true, isLocalDemo: true };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, reason: 'Invalid URL format. Use a full https:// URL or /api/demo/external-products.' };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { ok: false, reason: 'Only HTTP or HTTPS URLs are allowed.' };
  }

  const host = parsed.hostname.toLowerCase();
  const blockedHosts = ['localhost', '127.0.0.1', '0.0.0.0', '::1', 'metadata.google.internal'];
  if (
    blockedHosts.includes(host) ||
    host.endsWith('.local') ||
    host.startsWith('10.') ||
    host.startsWith('192.168.') ||
    host.startsWith('169.254.') ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host)
  ) {
    return { ok: false, reason: 'Private or loopback network addresses are blocked for security.' };
  }

  return { ok: true, isLocalDemo: false };
}

function toNumber(val: unknown, fallback = 0): number {
  if (typeof val === 'number' && Number.isFinite(val)) return Math.max(0, val);
  if (typeof val === 'string') {
    const cleaned = val.replace(/[^0-9.]/g, '');
    const parsed = Number(cleaned);
    if (Number.isFinite(parsed)) return Math.max(0, parsed);
  }
  return fallback;
}

function extractArray(payload: unknown): unknown[] {
  if (Array.isArray(payload)) return payload;
  if (payload && typeof payload === 'object') {
    const obj = payload as Record<string, unknown>;
    for (const key of ['products', 'data', 'items', 'results', 'catalog']) {
      if (Array.isArray(obj[key])) return obj[key] as unknown[];
      if (obj[key] && typeof obj[key] === 'object') {
        const nested = obj[key] as Record<string, unknown>;
        if (Array.isArray(nested.products)) return nested.products as unknown[];
        if (Array.isArray(nested.items)) return nested.items as unknown[];
      }
    }
  }
  return [];
}

function parseSizes(raw: unknown, variants: unknown): string {
  if (Array.isArray(raw)) {
    return raw.map((x) => String(x)).filter(Boolean).join(', ').slice(0, 120);
  }
  if (typeof raw === 'string' && raw.trim()) {
    return raw.trim().slice(0, 120);
  }
  if (Array.isArray(variants) && variants.length > 0) {
    return variants
      .map((v) => {
        if (v && typeof v === 'object') {
          const rec = v as Record<string, unknown>;
          return String(rec.title || rec.size || rec.name || '');
        }
        return '';
      })
      .filter((s) => s && s.toLowerCase() !== 'default title')
      .join(', ')
      .slice(0, 120);
  }
  return 'Standard';
}

function parseImageUrl(obj: Record<string, unknown>): string {
  if (typeof obj.imageUrl === 'string' && obj.imageUrl.trim()) return obj.imageUrl.trim().slice(0, 500);
  if (typeof obj.image_url === 'string' && obj.image_url.trim()) return obj.image_url.trim().slice(0, 500);
  if (typeof obj.thumbnail === 'string' && obj.thumbnail.trim()) return obj.thumbnail.trim().slice(0, 500);
  if (typeof obj.image === 'string' && obj.image.trim()) return obj.image.trim().slice(0, 500);
  if (obj.image && typeof obj.image === 'object') {
    const src = (obj.image as Record<string, unknown>).src;
    if (typeof src === 'string') return src.slice(0, 500);
  }
  if (Array.isArray(obj.images) && obj.images.length > 0) {
    const first = obj.images[0];
    if (typeof first === 'string') return first.slice(0, 500);
    if (first && typeof first === 'object') {
      const src = (first as Record<string, unknown>).src || (first as Record<string, unknown>).url;
      if (typeof src === 'string') return src.slice(0, 500);
    }
  }
  return '';
}

export function normalizeExternalProducts(payload: unknown): {
  items: NormalizedProductDraft[];
  detectedFormat: string;
} {
  const arr = extractArray(payload);
  let detectedFormat = 'standard';

  const items: NormalizedProductDraft[] = [];
  arr.forEach((rawItem, idx) => {
    if (!rawItem || typeof rawItem !== 'object') return;
    const obj = rawItem as Record<string, unknown>;
    const name = String(obj.name || obj.title || obj.product_name || '').trim();
    if (!name) return;

    const variants = Array.isArray(obj.variants) ? (obj.variants as Array<Record<string, unknown>>) : [];
    if (variants.length > 0) detectedFormat = 'shopify-compatible';
    if ('regular_price' in obj || 'stock_quantity' in obj) detectedFormat = 'woocommerce-compatible';

    const firstVariant = variants[0];
    const price = toNumber(
      obj.price ?? obj.sale_price ?? obj.regular_price ?? obj.unitPrice ?? firstVariant?.price,
      0
    );
    const stock = Math.floor(
      toNumber(
        obj.stock ??
          obj.quantity ??
          obj.stock_quantity ??
          obj.inventory ??
          obj.inventory_quantity ??
          firstVariant?.inventory_quantity,
        obj.inStock === false || obj.in_stock === false ? 0 : 10
      )
    );

    const rawId = String(obj.id || obj.sku || `ext_${idx + 1}`).replace(/[^a-zA-Z0-9_-]/g, '');
    const sku = String(obj.sku || firstVariant?.sku || `EXT-${idx + 101}`).trim().slice(0, 40);
    const category = String(
      obj.category ||
        obj.product_type ||
        (Array.isArray(obj.categories) && obj.categories[0] && typeof obj.categories[0] === 'object'
          ? (obj.categories[0] as Record<string, unknown>).name
          : 'General')
    )
      .trim()
      .slice(0, 60);

    const descRaw = String(obj.description || obj.short_description || obj.body_html || '')
      .replace(/<[^>]*>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 600);

    items.push({
      id: rawId ? `ext_${rawId}`.slice(0, 120) : sanitizeId('ext'),
      sku: sku || `EXT-${idx + 1}`,
      name: name.slice(0, 140),
      category: category || 'General',
      price,
      stock,
      lowStockThreshold: Math.max(2, Math.floor(toNumber(obj.lowStockThreshold, 5))),
      sizes: parseSizes(obj.sizes || obj.size, variants),
      color: String(obj.color || obj.colour || '').trim().slice(0, 60),
      imageUrl: parseImageUrl(obj),
      description: descRaw,
      productUrl: typeof obj.productUrl === 'string' ? obj.productUrl : typeof obj.url === 'string' ? obj.url : undefined,
    });
  });

  return { items, detectedFormat };
}

export function draftsToInventoryProducts(drafts: NormalizedProductDraft[], ownerId: string): Product[] {
  const now = new Date().toISOString();
  return drafts.map((d) => ({
    id: d.id,
    ownerId,
    sku: d.sku,
    name: d.name,
    category: d.category,
    price: d.price,
    stock: d.stock,
    lowStockThreshold: d.lowStockThreshold,
    sizes: d.sizes,
    color: d.color,
    imageUrl: d.imageUrl,
    description: d.description,
    createdAt: now,
    updatedAt: now,
  }));
}

export function generateWidgetKey(): string {
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
  let out = 'apk_';
  for (let i = 0; i < 16; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}
