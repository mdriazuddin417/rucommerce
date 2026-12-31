import type { Product } from '../types';
import type { NormalizedProductDraft } from './productApi';

export interface MetaBatchRequestItem {
  method: 'UPDATE';
  retailer_id: string;
  data: {
    availability: 'in stock' | 'out of stock';
    inventory: number;
    price: string;
    name: string;
  };
}

export interface FacebookPostInput {
  id: string;
  message: string;
  imageUrl?: string;
  createdAt?: string;
  permalinkUrl?: string;
}

export interface VariantRow {
  variantKey: string;
  productId: string;
  sku: string;
  size: string;
  color: string;
  stock: number;
  price: number;
}

function bnToEnDigits(str: string): string {
  return str.replace(/[০-৯]/g, (d) => String('০১২৩৪৫৬৭৮৯'.indexOf(d)));
}

/**
 * Builds a Meta Commerce Manager /items_batch payload from live inventory products.
 */
export function buildMetaStockPushPayload(products: Product[]): {
  requests: MetaBatchRequestItem[];
  inStockCount: number;
  outOfStockCount: number;
  skippedCount: number;
} {
  const requests: MetaBatchRequestItem[] = [];
  let inStockCount = 0;
  let outOfStockCount = 0;
  let skippedCount = 0;

  for (const prod of products) {
    const retailerId = (prod.sku || prod.id || '').trim();
    if (!retailerId || !prod.name?.trim()) {
      skippedCount += 1;
      continue;
    }
    const safeStock = Math.max(0, Math.floor(Number(prod.stock) || 0));
    const isInStock = safeStock > 0;
    if (isInStock) inStockCount += 1;
    else outOfStockCount += 1;

    requests.push({
      method: 'UPDATE',
      retailer_id: retailerId,
      data: {
        availability: isInStock ? 'in stock' : 'out of stock',
        inventory: safeStock,
        price: `${Math.max(0, Math.round(Number(prod.price) || 0))} BDT`,
        name: prod.name.trim().slice(0, 140),
      },
    });
  }

  return { requests, inStockCount, outOfStockCount, skippedCount };
}

/**
 * Formats a WhatsApp Business catalog summary and shareable customer message.
 */
export function buildWhatsappCatalogSummary(
  products: Product[],
  businessName: string,
  catalogId?: string
): {
  totalProducts: number;
  inStockProducts: number;
  categories: string[];
  shareMessageBn: string;
  shareMessageEn: string;
  catalogRefUrl: string;
} {
  const inStock = products.filter((p) => (Number(p.stock) || 0) > 0);
  const categories = Array.from(
    new Set(products.map((p) => (p.category || 'General').trim()).filter(Boolean))
  ).slice(0, 6);
  const cleanName = businessName.trim() || 'Our Shop';
  const catalogRefUrl = catalogId?.trim()
    ? `https://wa.me/c/${encodeURIComponent(catalogId.trim())}`
    : '';
  const sampleLines = inStock
    .slice(0, 3)
    .map((p) => `• ${p.name} — ৳${Math.round(Number(p.price) || 0)}`)
    .join('\n');

  const shareMessageBn = `আসসালামু আলাইকুম! ${cleanName}-এর ক্যাটালগে এখন ${inStock.length}টি পণ্য স্টকে আছে:\n${sampleLines || '• নতুন কালেকশন আপডেট হচ্ছে'}${catalogRefUrl ? `\nক্যাটালগ দেখুন: ${catalogRefUrl}` : ''}`;
  const shareMessageEn = `Welcome to ${cleanName}! ${inStock.length} items are currently in stock:\n${sampleLines || '• New collection updating soon'}${catalogRefUrl ? `\nBrowse catalog: ${catalogRefUrl}` : ''}`;

  return {
    totalProducts: products.length,
    inStockProducts: inStock.length,
    categories,
    shareMessageBn,
    shareMessageEn,
    catalogRefUrl,
  };
}

/**
 * Deterministically parses a bilingual Facebook Post / Live caption into an Inventory draft.
 */
export function extractProductDraftFromPost(
  post: FacebookPostInput,
  index = 0
): NormalizedProductDraft | null {
  const raw = (post.message || '').trim();
  if (!raw) return null;

  const normalizedDigits = bnToEnDigits(raw);

  // Extract price from patterns like "৳1,450", "Price: 1200", "দাম ১২৫০", "1450 Tk", "BDT 990"
  let price = 0;
  const pricePatterns = [
    /(?:৳|BDT|Tk\.?|price\s*[:=-]?|দাম\s*[:=-]?|মূল্য\s*[:=-]?)\s*([\d,]+(?:\.\d{1,2})?)/i,
    /([\d,]+(?:\.\d{1,2})?)\s*(?:৳|BDT|Tk\.?|টাকা|taka)/i,
  ];
  for (const regex of pricePatterns) {
    const match = normalizedDigits.match(regex);
    if (match) {
      const parsed = Math.round(Number(match[1].replace(/,/g, '')));
      if (Number.isFinite(parsed) && parsed > 0 && parsed < 1_000_000) {
        price = parsed;
        break;
      }
    }
  }

  // Extract sizes (letter or numeric sizes)
  const sizeTokens = new Set<string>();
  const letterSizes = normalizedDigits.match(/\b(?:XXXL|XXL|XL|XS|S|M|L)\b/g);
  if (letterSizes) letterSizes.forEach((s) => sizeTokens.add(s));
  const numSizes = normalizedDigits.match(/\b(36|38|40|42|44|46)\b/g);
  if (numSizes) numSizes.forEach((s) => sizeTokens.add(s));

  // Extract stock if explicitly mentioned
  let stock = 10;
  const stockMatch = normalizedDigits.match(/(?:stock|স্টক|qty|quantity)\s*[:=-]?\s*(\d+)/i);
  if (stockMatch) {
    const parsedStock = Math.floor(Number(stockMatch[1]));
    if (Number.isFinite(parsedStock) && parsedStock >= 0) stock = parsedStock;
  }

  // Pick first non-empty line without hashtags as product title
  const firstLine =
    raw
      .split(/\n+/)
      .map((line) => line.replace(/#\S+/g, '').trim())
      .find((line) => line.length >= 3) || raw.slice(0, 60);
  const name = firstLine.replace(/[|•✨🔥💥🎉]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
  if (!name) return null;

  // Guess category lightly
  const lower = raw.toLowerCase();
  const category = /panjabi|পাঞ্জাবি|shirt|শার্ট|t-shirt|টি-শার্ট/.test(lower)
    ? 'Menswear'
    : /kurti|কুর্তি|saree|শাড়ি|dress|থ্রি-পিস/.test(lower)
      ? 'Womenswear'
      : /serum|সিরাম|cream|skincare/.test(lower)
        ? 'Skincare'
        : /bag|ব্যাগ|shoe|জুতা|watch|ঘড়ি/.test(lower)
          ? 'Accessories'
          : 'Social Import';

  const cleanPostId = (post.id || `post_${index + 1}`).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24);
  return {
    id: `prod_post_${cleanPostId || index + 1}`,
    sku: `FB-POST-${(cleanPostId || String(index + 1)).slice(-6).toUpperCase()}`,
    name,
    category,
    price,
    stock,
    lowStockThreshold: 5,
    sizes: sizeTokens.size > 0 ? Array.from(sizeTokens).join(', ') : 'Standard',
    color: 'As shown',
    imageUrl: (post.imageUrl || '').trim(),
    description: raw.slice(0, 360),
    productUrl: (post.permalinkUrl || '').trim(),
  };
}

/**
 * Expands a product's comma-separated sizes & colors into an evenly allocated variant matrix.
 */
export function buildVariantMatrix(product: Product): VariantRow[] {
  const sizes = (product.sizes || 'Standard')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const colors = (product.color || 'Standard')
    .split(',')
    .map((c) => c.trim())
    .filter(Boolean);

  const finalSizes = sizes.length > 0 ? sizes : ['Standard'];
  const finalColors = colors.length > 0 ? colors : ['Standard'];
  const totalCombos = finalSizes.length * finalColors.length;
  const parentStock = Math.max(0, Math.floor(Number(product.stock) || 0));
  const baseQty = totalCombos > 0 ? Math.floor(parentStock / totalCombos) : 0;
  let remainder = totalCombos > 0 ? parentStock % totalCombos : 0;

  const baseSku = (product.sku || product.id || 'ITEM').replace(/\s+/g, '-').toUpperCase();
  const rows: VariantRow[] = [];

  for (const color of finalColors) {
    for (const size of finalSizes) {
      const extra = remainder > 0 ? 1 : 0;
      if (remainder > 0) remainder -= 1;
      const colorCode = color.replace(/[^a-zA-Z0-9]/g, '').slice(0, 3).toUpperCase() || 'CLR';
      const sizeCode = size.replace(/[^a-zA-Z0-9]/g, '').slice(0, 4).toUpperCase() || 'STD';
      rows.push({
        variantKey: `${product.id}__${color}__${size}`,
        productId: product.id,
        sku: `${baseSku}-${colorCode}-${sizeCode}`,
        size,
        color,
        stock: baseQty + extra,
        price: Math.max(0, Math.round(Number(product.price) || 0)),
      });
    }
  }

  return rows;
}

export function summarizeVariantSync(
  products: Product[],
  overrides: Record<string, number> = {}
): {
  totalProducts: number;
  totalVariants: number;
  lowStockVariants: number;
  outOfStockVariants: number;
  totalUnits: number;
} {
  let totalVariants = 0;
  let lowStockVariants = 0;
  let outOfStockVariants = 0;
  let totalUnits = 0;

  for (const prod of products) {
    const rows = buildVariantMatrix(prod);
    for (const row of rows) {
      const qty = Math.max(0, Math.floor(overrides[row.variantKey] ?? row.stock));
      totalVariants += 1;
      totalUnits += qty;
      if (qty === 0) outOfStockVariants += 1;
      else if (qty <= 3) lowStockVariants += 1;
    }
  }

  return {
    totalProducts: products.length,
    totalVariants,
    lowStockVariants,
    outOfStockVariants,
    totalUnits,
  };
}

export const DEMO_FACEBOOK_POSTS: FacebookPostInput[] = [
  {
    id: 'fb_post_101',
    message:
      '🔥 Eid Special Premium Oxford Shirt\nদাম: ৳১,২৫০ টাকা\nSizes: M, L, XL, XXL\nStock: 18\nক্যাশ অন ডেলিভারি সারাদেশে। #eid #menswear',
    imageUrl: 'https://images.unsplash.com/photo-1602810318383-e386cc2a3ccf?w=400&q=80',
    createdAt: '2026-12-28T10:30:00Z',
    permalinkUrl: 'https://facebook.com/demo/posts/101',
  },
  {
    id: 'fb_post_102',
    message:
      '✨ Soft Muslin Block-Print Saree\nPrice: 2,490 BDT\nStock: 9\nFree matching blouse piece included! #saree #dhaka',
    imageUrl: 'https://images.unsplash.com/photo-1610030469983-98e550d6193c?w=400&q=80',
    createdAt: '2026-12-27T15:00:00Z',
    permalinkUrl: 'https://facebook.com/demo/posts/102',
  },
  {
    id: 'fb_post_103',
    message:
      'Live Offer: Vitamin C Glow Serum 30ml\nমাত্র 890 Tk (সীমিত স্টক: 12)\nইনবক্স করুন অর্ডারের জন্য। #skincare',
    imageUrl: 'https://images.unsplash.com/photo-1620916566398-39f1143ab7be?w=400&q=80',
    createdAt: '2026-12-26T20:15:00Z',
    permalinkUrl: 'https://facebook.com/demo/posts/103',
  },
];
