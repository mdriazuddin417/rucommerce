import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { Product } from '../types';
import {
  buildMetaStockPushPayload,
  buildVariantMatrix,
  buildWhatsappCatalogSummary,
  DEMO_FACEBOOK_POSTS,
  extractProductDraftFromPost,
  summarizeVariantSync,
} from './commerceSync';

const SAMPLE_PRODUCTS: Product[] = [
  {
    id: 'p1',
    ownerId: 'u1',
    sku: 'PNJ-NAVY',
    name: 'Navy Panjabi',
    category: 'Menswear',
    price: 1550,
    stock: 10,
    lowStockThreshold: 3,
    sizes: '40, 42, 44',
    color: 'Navy',
    imageUrl: 'https://example.com/p1.jpg',
    description: 'Cotton',
    createdAt: '2026-12-01',
    updatedAt: '2026-12-01',
  },
  {
    id: 'p2',
    ownerId: 'u1',
    sku: 'TOTE-01',
    name: 'Canvas Tote',
    category: 'Bags',
    price: 950,
    stock: 0,
    lowStockThreshold: 2,
    sizes: 'One Size',
    color: 'Beige',
    imageUrl: '',
    description: 'Tote',
    createdAt: '2026-12-01',
    updatedAt: '2026-12-01',
  },
];

describe('Omnichannel Commerce Sync Helpers', () => {
  it('builds Meta Commerce items_batch UPDATE payload with accurate availability counts', () => {
    const res = buildMetaStockPushPayload(SAMPLE_PRODUCTS);
    assert.equal(res.requests.length, 2);
    assert.equal(res.inStockCount, 1);
    assert.equal(res.outOfStockCount, 1);
    assert.equal(res.requests[0].data.availability, 'in stock');
    assert.equal(res.requests[0].data.inventory, 10);
    assert.equal(res.requests[0].data.price, '1550 BDT');
    assert.equal(res.requests[1].data.availability, 'out of stock');
  });

  it('builds WhatsApp Business catalog summary and reference link', () => {
    const summary = buildWhatsappCatalogSummary(SAMPLE_PRODUCTS, 'Dhaka Craft', '998877');
    assert.equal(summary.totalProducts, 2);
    assert.equal(summary.inStockProducts, 1);
    assert.ok(summary.catalogRefUrl.includes('998877'));
    assert.ok(summary.shareMessageBn.includes('Navy Panjabi'));
  });

  it('extracts bilingual product drafts from Facebook post captions', () => {
    const shirt = extractProductDraftFromPost(DEMO_FACEBOOK_POSTS[0], 0);
    assert.ok(shirt);
    assert.equal(shirt.price, 1250);
    assert.equal(shirt.stock, 18);
    assert.ok(shirt.sizes.includes('XL'));
    assert.equal(shirt.category, 'Menswear');

    const serum = extractProductDraftFromPost(DEMO_FACEBOOK_POSTS[2], 2);
    assert.ok(serum);
    assert.equal(serum.price, 890);
    assert.equal(serum.category, 'Skincare');
  });

  it('expands size × color variant matrix preserving total stock sum', () => {
    const rows = buildVariantMatrix(SAMPLE_PRODUCTS[0]);
    assert.equal(rows.length, 3);
    const total = rows.reduce((sum, r) => sum + r.stock, 0);
    assert.equal(total, 10);
    assert.equal(rows[0].sku, 'PNJ-NAVY-NAV-40');

    const summary = summarizeVariantSync(SAMPLE_PRODUCTS, { [rows[0].variantKey]: 2 });
    assert.equal(summary.totalVariants, 4);
    assert.equal(summary.outOfStockVariants, 1);
    assert.equal(summary.lowStockVariants, 3);
  });
});
