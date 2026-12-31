import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildFallbackChannelReply,
  formatCompactCatalogLine,
  selectRelevantCatalogProducts,
  truncateForChannelDispatch,
} from './aiCatalogContext.ts';

const SAMPLE_CATALOG = [
  { id: 'p1', sku: 'PB-01', name: 'Baseus Power Bank Adaman 22.5w 20000Mah', category: 'Electronics', price: 2511, stock: 100 },
  { id: 'p2', sku: 'KD-02', name: 'Kids Premium Cotton Half Sleeve T-Shirt & Pant Set', category: 'Kids Fashion', price: 463, stock: 100 },
  { id: 'p3', sku: 'WF-03', name: '1200Mbps Wireless WiFi Router Dual-Band', category: 'Networking', price: 1501, stock: 100 },
  { id: 'p4', sku: 'MN-04', name: 'Mens Cotton Panjabi Navy Blue Casual Shirt', category: 'Mens Clothing', price: 1290, stock: 25 },
];

test('selectRelevantCatalogProducts keeps mens clothing matches on "man related cloth list"', () => {
  const catalog = [
    ...SAMPLE_CATALOG,
    ...Array.from({ length: 60 }, (_, idx) => ({
      id: `extra_${idx}`,
      sku: `EX-${idx}`,
      name: `Kitchen Gadget Tool #${idx}`,
      category: 'Home',
      price: 300 + idx,
      stock: 10,
    })),
  ];

  const picked = selectRelevantCatalogProducts(catalog, 'Can you man related cloth list?', [], 10);
  assert.equal(picked.length, 10);
  assert.equal(picked[0].id, 'p4');
});

test('selectRelevantCatalogProducts keeps historical numbered item in context for "first one"', () => {
  const catalog = Array.from({ length: 80 }, (_, idx) => ({
    id: `item_${idx}`,
    sku: `SKU-${idx}`,
    name: idx === 72 ? 'Baseus Power Bank Adaman 22.5w' : `Generic Item ${idx}`,
    category: 'General',
    price: 500 + idx,
    stock: 20,
  }));

  const picked = selectRelevantCatalogProducts(
    catalog,
    'ok, I want to buy first one with 1 quantity.',
    [{ sender: 'ai', text: '1. Baseus Power Bank Adaman 22.5w — ৳2511' }],
    10
  );
  assert.ok(picked.some((p) => p.id === 'item_72'));
});

test('buildFallbackChannelReply resolves "first one" + phone/Comilla to finalized order', () => {
  const res = buildFallbackChannelReply({
    products: SAMPLE_CATALOG,
    message: '01786552964 and Comilla, quantity 1',
    history: [
      { sender: 'customer', text: 'Can you give 10 product list?' },
      { sender: 'ai', text: '1. Baseus Power Bank Adaman 22.5w 20000Mah — ৳2511 (স্টক: 100)\n2. Kids Premium Cotton — ৳463' },
      { sender: 'customer', text: 'Can I order first one ?' },
    ],
    deliveryInsideDhaka: 70,
    deliveryOutsideDhaka: 130,
  });

  assert.equal(res.intent, 'order_collect');
  assert.equal(res.matchedProduct?.id, 'p1');
  assert.match(res.reply, /সফলভাবে গ্রহণ করা হয়েছে/);
  assert.match(res.reply, /01786552964/);
  assert.match(res.reply, /2641/);
  assert.equal(res.extractedOrder?.isComplete, true);
  assert.equal(res.extractedOrder?.address, 'Comilla, quantity 1');
});

test('buildFallbackChannelReply acknowledges already confirmed order without re-triggering new order', () => {
  const res = buildFallbackChannelReply({
    products: SAMPLE_CATALOG,
    message: 'amar order ta confirm koren',
    history: [
      { sender: 'customer', text: 'Riaz Uddin, 01786552964, brahmanbaria, Kasba' },
      { sender: 'ai', text: 'ধন্যবাদ Riaz Uddin! আপনার অর্ডারটি সফলভাবে গ্রহণ করা হয়েছে। মোট ৳২৬৪১' },
    ],
    deliveryInsideDhaka: 70,
    deliveryOutsideDhaka: 130,
  });

  assert.equal(res.intent, 'order_collect');
  assert.match(res.reply, /ইতিমধ্যে সফলভাবে গ্রহণ করা হয়েছে/);
  assert.equal(res.extractedOrder?.isComplete, false);
});

test('formatCompactCatalogLine & truncateForChannelDispatch enforce concise Messenger-safe bounds', () => {
  const line = formatCompactCatalogLine(SAMPLE_CATALOG[0]);
  assert.match(line, /ID:p1 \| SKU:PB-01 \| Baseus Power Bank/);
  const longText = 'ক'.repeat(2500);
  const clipped = truncateForChannelDispatch(longText, 'messenger');
  assert.ok(clipped.length <= 1850);
});
