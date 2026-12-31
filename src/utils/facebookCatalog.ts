import type { NormalizedProductDraft } from './productApi';

export interface MetaCatalogRawProduct {
  id?: string;
  retailer_id?: string;
  name?: string;
  description?: string;
  price?: string | number;
  sale_price?: string | number;
  currency?: string;
  availability?: string;
  inventory?: number | string;
  image_url?: string;
  url?: string;
  brand?: string;
  category?: string;
  color?: string;
  size?: string;
}

/**
 * Parses Meta Commerce Manager price strings such as "1,450 BDT", "৳1,250.00", "BDT 990", or 1450.
 */
export function parseMetaPrice(raw: string | number | undefined): number {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw > 0 ? Math.round(raw) : 0;
  }
  if (typeof raw !== 'string') return 0;
  const cleaned = raw
    .replace(/[০-৯]/g, (d) => String('০১২৩৪৫৬৭৮৯'.indexOf(d)))
    .replace(/,/g, '')
    .trim();
  const match = cleaned.match(/(\d+(?:\.\d{1,2})?)/);
  if (!match) return 0;
  const val = Number(match[1]);
  return Number.isFinite(val) && val > 0 ? Math.round(val) : 0;
}

/**
 * Maps Meta availability strings and inventory count into a safe numeric stock value.
 */
export function mapMetaAvailabilityToStock(
  availability: string | undefined,
  inventory: number | string | undefined
): number {
  const numInv = Number(inventory);
  if (Number.isFinite(numInv) && inventory !== undefined && inventory !== '' && numInv >= 0) {
    return Math.floor(numInv);
  }
  const avail = (availability || '').trim().toLowerCase();
  if (avail === 'out of stock' || avail === 'discontinued') return 0;
  if (avail === 'in stock' || avail === 'available for order' || avail === 'preorder') return 10;
  return 0;
}

/**
 * Normalizes Meta Graph API /{catalog_id}/products items into Inventory-ready drafts.
 */
export function normalizeMetaCatalogProducts(
  rawProducts: unknown
): NormalizedProductDraft[] {
  if (!Array.isArray(rawProducts)) return [];
  const byKey = new Map<string, NormalizedProductDraft>();
  rawProducts.forEach((entry, idx) => {
    if (!entry || typeof entry !== 'object') return;
    const item = entry as MetaCatalogRawProduct;
    const name = String(item.name || '').trim();
    if (!name) return;
    const rawSku = String(item.retailer_id || item.id || `FB-${idx + 1}`).trim() || `FB-${idx + 1}`;
    const sku = rawSku.slice(0, 40);
    const salePrice = parseMetaPrice(item.sale_price);
    const regularPrice = parseMetaPrice(item.price);
    const price = salePrice > 0 ? salePrice : regularPrice;
    const stock = mapMetaAvailabilityToStock(item.availability, item.inventory);
    const idSlug = rawSku.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48) || `fb_${idx + 1}`;
    const dedupeKey = sku.toLowerCase();
    byKey.set(dedupeKey, {
      id: `prod_fb_${idSlug}`,
      sku,
      name: name.slice(0, 140),
      category: (String(item.category || item.brand || 'Facebook Catalog').trim() || 'Facebook Catalog').slice(0, 60),
      price,
      stock,
      lowStockThreshold: 5,
      sizes: (String(item.size || 'Standard').trim() || 'Standard').slice(0, 120),
      color: String(item.color || 'Standard').trim().slice(0, 60),
      imageUrl: String(item.image_url || '').trim().slice(0, 500),
      description: String(item.description || '').trim().slice(0, 600),
      productUrl: String(item.url || '').trim().slice(0, 500),
    });
  });
  return Array.from(byKey.values());
}

/**
 * Realistic sample Meta Commerce Manager catalog items used when testing without a live token.
 */
export const DEMO_META_CATALOG_PRODUCTS: MetaCatalogRawProduct[] = [
  {
    id: 'fb_item_901',
    retailer_id: 'FB-PNJ-NAVY-42',
    name: 'Premium Cotton Embroidered Panjabi (Navy)',
    description: 'Soft 100% breathable cotton Eid collection panjabi with contrast collar embroidery.',
    price: '1,850 BDT',
    sale_price: '1,590 BDT',
    currency: 'BDT',
    availability: 'in stock',
    inventory: 24,
    category: 'Menswear',
    color: 'Navy Blue',
    size: '40, 42, 44',
    image_url: 'https://images.unsplash.com/photo-1610030469983-98e550d6193c?w=400&q=80',
    url: 'https://facebook.com/commerce/products/fb_item_901',
  },
  {
    id: 'fb_item_902',
    retailer_id: 'FB-KRT-SAGE-M',
    name: 'Linen Block-Print Kurti Set',
    description: 'Two-piece artisan block-print kurti with matching cotton palazzo pants.',
    price: '৳1,450.00',
    currency: 'BDT',
    availability: 'in stock',
    inventory: 16,
    category: 'Womenswear',
    color: 'Sage Green',
    size: 'M, L, XL',
    image_url: 'https://images.unsplash.com/photo-1583391733956-6c78276477e2?w=400&q=80',
    url: 'https://facebook.com/commerce/products/fb_item_902',
  },
  {
    id: 'fb_item_903',
    retailer_id: 'FB-BAG-TOTE-01',
    name: 'Minimalist Leather Tote Bag',
    description: 'Spacious daily tote bag with padded laptop pocket and magnetic snap closure.',
    price: 'BDT 2,200',
    currency: 'BDT',
    availability: 'out of stock',
    inventory: 0,
    category: 'Accessories',
    color: 'Tan',
    size: 'One Size',
    image_url: '',
    url: 'https://facebook.com/commerce/products/fb_item_903',
  },
];
