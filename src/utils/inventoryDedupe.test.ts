import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Product } from '../types';
import {
  filterAndSortInventory,
  isDailySyncDue,
  planProductBatchUpsert,
  planProductDeduplication,
} from './inventoryDedupe';

function makeProd(overrides: Partial<Product>): Product {
  return {
    id: 'prod_1',
    ownerId: 'owner_1',
    sku: 'SKU-1',
    name: 'Test Item',
    category: 'General',
    price: 500,
    stock: 10,
    lowStockThreshold: 5,
    sizes: 'Standard',
    color: '',
    imageUrl: '',
    description: '',
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('inventoryDedupe utilities', () => {
  it('updates matching SKUs in place and eliminates existing duplicate copies', () => {
    const existing = [
      makeProd({ id: 'rand_1', sku: 'ABC-101', name: 'Jacket Old', price: 800 }),
      makeProd({ id: 'rand_2', sku: 'abc-101', name: 'Jacket Duplicate', price: 820 }),
      makeProd({ id: 'rand_3', sku: 'XYZ-202', name: 'Bag', price: 900 }),
    ];

    const plan = planProductBatchUpsert(
      [
        {
          id: 'prod_fb_ABC101',
          sku: 'ABC-101',
          name: 'Jacket Updated',
          category: 'Fashion',
          price: 854,
          stock: 100,
          lowStockThreshold: 5,
          sizes: 'M, L',
          color: 'Blue',
          imageUrl: '',
          description: '',
        },
        {
          id: 'prod_fb_NEW303',
          sku: 'NEW-303',
          name: 'Comforter',
          category: 'Home',
          price: 2580,
          stock: 50,
          lowStockThreshold: 5,
          sizes: 'King',
          color: 'Gold',
          imageUrl: '',
          description: '',
        },
      ],
      existing,
      'owner_1',
      '2026-12-30T10:00:00.000Z'
    );

    assert.equal(plan.updatedCount, 1);
    assert.equal(plan.addedCount, 1);
    assert.deepEqual(plan.duplicateIdsToDelete, ['rand_2']);
    assert.equal(plan.nextProducts.length, 3);
    assert.equal(plan.recordsToSave[1].id, 'prod_fb_NEW303');
  });

  it('finds all duplicate SKUs in bloated inventory and keeps newest unique entries', () => {
    const bloated = [
      makeProd({ id: 'a1', sku: 'SKU-A', updatedAt: '2026-12-29T10:00:00.000Z' }),
      makeProd({ id: 'a2', sku: 'SKU-A', updatedAt: '2026-12-30T10:00:00.000Z' }),
      makeProd({ id: 'a3', sku: 'sku-a', updatedAt: '2026-12-28T10:00:00.000Z' }),
      makeProd({ id: 'b1', sku: 'SKU-B', updatedAt: '2026-12-29T10:00:00.000Z' }),
    ];
    const plan = planProductDeduplication(bloated);
    assert.equal(plan.uniqueProducts.length, 2);
    assert.equal(plan.duplicateCount, 2);
    assert.ok(plan.uniqueProducts.some((p) => p.id === 'a2'));
    assert.ok(plan.duplicateIdsToDelete.includes('a1'));
    assert.ok(plan.duplicateIdsToDelete.includes('a3'));
  });

  it('filters by category/stock and sorts by price cleanly', () => {
    const items = [
      makeProd({ id: '1', sku: 'S1', name: 'Zebra Bag', category: 'Bags', price: 1500, stock: 0 }),
      makeProd({ id: '2', sku: 'S2', name: 'Alpha Jacket', category: 'Fashion', price: 850, stock: 3, lowStockThreshold: 5 }),
      makeProd({ id: '3', sku: 'S3', name: 'Beta Comforter', category: 'Home', price: 2580, stock: 100 }),
    ];
    const inStock = filterAndSortInventory(items, { stockFilter: 'in_stock', sortBy: 'price_asc' });
    assert.deepEqual(
      inStock.map((p) => p.id),
      ['2', '3']
    );
    const low = filterAndSortInventory(items, { stockFilter: 'low_stock' });
    assert.deepEqual(
      low.map((p) => p.id),
      ['2']
    );
    const out = filterAndSortInventory(items, { stockFilter: 'out_of_stock' });
    assert.deepEqual(
      out.map((p) => p.id),
      ['1']
    );
  });

  it('evaluates daily 24h sync schedule accurately', () => {
    const now = Date.parse('2026-12-30T12:00:00.000Z');
    assert.equal(isDailySyncDue('', '24h', now), true);
    assert.equal(isDailySyncDue('2026-12-29T11:00:00.000Z', '24h', now), true);
    assert.equal(isDailySyncDue('2026-12-30T08:00:00.000Z', '24h', now), false);
    assert.equal(isDailySyncDue('2026-12-01T00:00:00.000Z', 'manual', now), false);
  });
});
