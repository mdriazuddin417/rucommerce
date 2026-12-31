import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEMO_META_CATALOG_PRODUCTS,
  mapMetaAvailabilityToStock,
  normalizeMetaCatalogProducts,
  parseMetaPrice,
} from './facebookCatalog';

describe('Facebook / Meta Commerce Catalog Utilities', () => {
  it('parses BDT, symbol, comma, Bangla digits, and numeric prices', () => {
    assert.equal(parseMetaPrice('1,450 BDT'), 1450);
    assert.equal(parseMetaPrice('৳1,250.00'), 1250);
    assert.equal(parseMetaPrice('BDT 990'), 990);
    assert.equal(parseMetaPrice('১,৫৫০ টাকা'), 1550);
    assert.equal(parseMetaPrice(799), 799);
    assert.equal(parseMetaPrice('free'), 0);
    assert.equal(parseMetaPrice(undefined), 0);
  });

  it('maps Meta availability and explicit inventory counts to numeric stock', () => {
    assert.equal(mapMetaAvailabilityToStock('in stock', 24), 24);
    assert.equal(mapMetaAvailabilityToStock('in stock', undefined), 10);
    assert.equal(mapMetaAvailabilityToStock('out of stock', undefined), 0);
    assert.equal(mapMetaAvailabilityToStock('in stock', 0), 0);
    assert.equal(mapMetaAvailabilityToStock('discontinued', undefined), 0);
  });

  it('normalizes Meta Graph API products preferring sale_price over price', () => {
    const drafts = normalizeMetaCatalogProducts(DEMO_META_CATALOG_PRODUCTS);
    assert.equal(drafts.length, 3);
    assert.equal(drafts[0].sku, 'FB-PNJ-NAVY-42');
    assert.equal(drafts[0].price, 1590);
    assert.equal(drafts[0].stock, 24);
    assert.equal(drafts[0].sizes, '40, 42, 44');
    assert.equal(drafts[1].price, 1450);
    assert.equal(drafts[2].stock, 0);
    assert.equal(drafts[2].imageUrl, '');
  });

  it('skips malformed or nameless catalog entries safely', () => {
    const drafts = normalizeMetaCatalogProducts([null, {}, { id: 'x1' }, { name: 'Valid Cap', price: '450 BDT' }]);
    assert.equal(drafts.length, 1);
    assert.equal(drafts[0].name, 'Valid Cap');
    assert.equal(drafts[0].price, 450);
  });

  it('clamps SKU to 40 chars for Firestore rules and deduplicates duplicate retailer_ids', () => {
    const drafts = normalizeMetaCatalogProducts([
      { retailer_id: 'LONG-SKU-1234567890-1234567890-1234567890-EXTRA', name: 'Item A', price: 500 },
      { retailer_id: 'DUP-001', name: 'First Copy', price: 500 },
      { retailer_id: 'dup-001', name: 'Latest Copy', price: 650 },
    ]);
    assert.equal(drafts.length, 2);
    assert.equal(drafts[0].sku.length, 40);
    assert.equal(drafts[1].name, 'Latest Copy');
    assert.equal(drafts[1].price, 650);
  });
});
