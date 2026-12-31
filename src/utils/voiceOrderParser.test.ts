import assert from 'node:assert/strict';
import test from 'node:test';
import type { Product } from '../types';
import {
  buildOrderPayloadFromVoiceOrder,
  matchProductFromCatalog,
  normalizeParsedVoiceOrder,
  normalizePaymentMethod,
} from './voiceOrderParser';

const SAMPLE_PRODUCTS: Product[] = [
  {
    id: 'prod_panjabi',
    ownerId: 'u1',
    sku: 'PAN-101',
    name: 'Premium Cotton Panjabi',
    category: 'Fashion',
    price: 1450,
    stock: 20,
    lowStockThreshold: 5,
    sizes: 'M,L,XL',
    color: 'White',
    imageUrl: '',
    description: '',
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
  },
  {
    id: 'prod_shoe',
    ownerId: 'u1',
    sku: 'SHO-202',
    name: 'Leather Loafer Shoes',
    category: 'Footwear',
    price: 2600,
    stock: 8,
    lowStockThreshold: 3,
    sizes: '40,41,42',
    color: 'Black',
    imageUrl: '',
    description: '',
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
  },
];

test('normalizePaymentMethod recognizes Bangla and English mobile wallets', () => {
  assert.equal(normalizePaymentMethod('বিকাশে দিব'), 'bkash');
  assert.equal(normalizePaymentMethod('Nagad payment'), 'nagad');
  assert.equal(normalizePaymentMethod('cash on delivery'), 'cod');
});

test('matchProductFromCatalog resolves exact id, sku, and fuzzy name tokens', () => {
  assert.equal(matchProductFromCatalog('', 'prod_shoe', SAMPLE_PRODUCTS)?.id, 'prod_shoe');
  assert.equal(matchProductFromCatalog('pan-101', '', SAMPLE_PRODUCTS)?.id, 'prod_panjabi');
  assert.equal(matchProductFromCatalog('cotton panjabi', '', SAMPLE_PRODUCTS)?.id, 'prod_panjabi');
  assert.equal(matchProductFromCatalog('nonexistent item', '', SAMPLE_PRODUCTS), null);
});

test('normalizeParsedVoiceOrder marks complete catalog order as high confidence & auto-saveable', () => {
  const parsed = normalizeParsedVoiceOrder(
    {
      customerName: 'Tanvir Ahmed',
      phone: '+880 1711-223344',
      address: 'Mirpur 10, Dhaka',
      productQuery: 'Cotton Panjabi',
      quantity: 2,
      size: 'XL',
      color: 'White',
      paymentMethod: 'bkash',
      confidence: 'high',
    },
    'Ami Tanvir, 01711223344, Mirpur 10 Dhaka. 2ta white Cotton Panjabi XL lagbe, bkash korbo.',
    SAMPLE_PRODUCTS
  );

  assert.equal(parsed.phone, '01711223344');
  assert.equal(parsed.matchedProductId, 'prod_panjabi');
  assert.equal(parsed.unitPrice, 1450);
  assert.equal(parsed.quantity, 2);
  assert.equal(parsed.paymentMethod, 'bkash');
  assert.equal(parsed.confidence, 'high');
  assert.equal(parsed.canAutoSave, true);
  assert.deepEqual(parsed.missingFields, []);
});

test('normalizeParsedVoiceOrder flags missing required fields cleanly', () => {
  const parsed = normalizeParsedVoiceOrder(
    {
      customerName: '',
      phone: '1234',
      address: '',
      productQuery: '',
      quantity: -5,
    },
    'hello ekta shirt lagbe',
    SAMPLE_PRODUCTS
  );

  assert.equal(parsed.quantity, 1);
  assert.equal(parsed.canAutoSave, false);
  assert.ok(parsed.missingFields.includes('customerName'));
  assert.ok(parsed.missingFields.includes('phone'));
  assert.ok(parsed.missingFields.includes('address'));
  assert.ok(parsed.missingFields.includes('product'));
});

test('buildOrderPayloadFromVoiceOrder computes Dhaka/outside totals and enforces rule bounds', () => {
  const dhakaOrder = buildOrderPayloadFromVoiceOrder({
    existingOrdersCount: 5,
    customerName: 'Nusrat Jahan',
    phone: '01812345678',
    address: 'Dhanmondi 27, Dhaka',
    productId: 'prod_panjabi',
    itemName: 'Premium Cotton Panjabi',
    unitPrice: 1450,
    quantity: 2,
    size: 'L',
    color: 'White',
    paymentMethod: 'cod',
    transcript: 'x'.repeat(2500),
    deliveryInsideDhaka: 70,
    deliveryOutsideDhaka: 130,
  });

  assert.equal(dhakaOrder.subtotal, 2900);
  assert.equal(dhakaOrder.deliveryCharge, 70);
  assert.equal(dhakaOrder.totalAmount, 2970);
  assert.equal(dhakaOrder.callStatus, 'confirmed');
  assert.equal(dhakaOrder.callTranscript?.length, 2000);
  assert.ok((dhakaOrder.callSummary || '').length <= 400);

  const outsideOrder = buildOrderPayloadFromVoiceOrder({
    existingOrdersCount: 6,
    customerName: 'Kamal',
    phone: '01911223344',
    address: 'Agrabad, Chattogram',
    itemName: 'Leather Loafer Shoes',
    unitPrice: 2600,
    quantity: 1,
    paymentMethod: 'nagad',
    transcript: 'Chattogram e pathaben',
    deliveryInsideDhaka: 70,
    deliveryOutsideDhaka: 130,
  });
  assert.equal(outsideOrder.deliveryCharge, 130);
  assert.equal(outsideOrder.totalAmount, 2730);
});
