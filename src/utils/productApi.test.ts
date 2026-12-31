import test from 'node:test';
import assert from 'node:assert/strict';
import { isValidExternalProductUrl, normalizeExternalProducts } from './productApi';

test('normalizeExternalProducts parses canonical { products: [...] } format', () => {
  const res = normalizeExternalProducts({
    products: [
      {
        id: 'p1',
        sku: 'SKU-1',
        name: 'Cotton Shirt',
        category: 'Apparel',
        price: 950,
        stock: 15,
        sizes: ['M', 'L'],
        color: 'White',
        imageUrl: 'https://example.com/a.jpg',
        description: 'Soft cotton',
      },
    ],
  });
  assert.equal(res.items.length, 1);
  assert.equal(res.items[0].price, 950);
  assert.equal(res.items[0].sizes, 'M, L');
  assert.equal(res.items[0].stock, 15);
});

test('normalizeExternalProducts parses WooCommerce and Shopify shapes', () => {
  const woo = normalizeExternalProducts([
    {
      id: 44,
      name: 'Leather Wallet',
      regular_price: '790.00',
      stock_quantity: 8,
      images: [{ src: 'https://shop.com/wallet.jpg' }],
      categories: [{ name: 'Accessories' }],
      short_description: '<p>Full grain leather</p>',
    },
  ]);
  assert.equal(woo.detectedFormat, 'woocommerce-compatible');
  assert.equal(woo.items[0].price, 790);
  assert.equal(woo.items[0].imageUrl, 'https://shop.com/wallet.jpg');
  assert.equal(woo.items[0].description, 'Full grain leather');

  const shopify = normalizeExternalProducts({
    data: [
      {
        id: 99,
        title: 'Minimal Watch',
        product_type: 'Watches',
        variants: [
          { title: '40mm Black', sku: 'WT-40', price: '2400', inventory_quantity: 6 },
          { title: '42mm Silver', sku: 'WT-42', price: '2500', inventory_quantity: 4 },
        ],
        image: { src: 'https://shop.com/watch.jpg' },
      },
    ],
  });
  assert.equal(shopify.detectedFormat, 'shopify-compatible');
  assert.equal(shopify.items[0].sku, 'WT-40');
  assert.equal(shopify.items[0].sizes, '40mm Black, 42mm Silver');
});

test('isValidExternalProductUrl allows safe https and local demo endpoint while blocking SSRF', () => {
  assert.equal(isValidExternalProductUrl('/api/demo/external-products').ok, true);
  assert.equal(isValidExternalProductUrl('https://myshop.com/api/products').ok, true);
  assert.equal(isValidExternalProductUrl('http://localhost:8080/products').ok, false);
  assert.equal(isValidExternalProductUrl('http://127.0.0.1/admin').ok, false);
  assert.equal(isValidExternalProductUrl('http://169.254.169.254/latest/meta-data').ok, false);
  assert.equal(isValidExternalProductUrl('http://192.168.1.1/api').ok, false);
  assert.equal(isValidExternalProductUrl('file:///etc/passwd').ok, false);
});
