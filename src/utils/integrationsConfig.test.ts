import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  addAllowedDomain,
  autoDetectFieldMapping,
  buildWidgetEmbedSnippet,
  computeChannelHealth,
  extractPayloadObjectKeys,
  isWithinOfficeHours,
  normalizeProductsWithMapping,
  parseAllowedDomains,
  parseCsvToRecords,
  removeAllowedDomain,
  toGoogleSheetCsvUrl,
  validateProductDrafts,
} from './integrationsConfig';
import { createDefaultChannelConfig } from './channels';

describe('integrationsConfig', () => {
  it('enforces multi-domain plan limits and deduplication', () => {
    const starter1 = addAllowedDomain('', 'myshop.com', 'starter');
    assert.equal(starter1.ok, true);
    assert.equal(starter1.serialized, 'https://myshop.com');

    const starterDup = addAllowedDomain(starter1.serialized, 'https://myshop.com/', 'starter');
    assert.equal(starterDup.ok, false);
    assert.equal(starterDup.error, 'duplicate');

    const starter2 = addAllowedDomain(starter1.serialized, 'shop2.com', 'starter');
    assert.equal(starter2.ok, false);
    assert.equal(starter2.error, 'plan_limit');

    const growth2 = addAllowedDomain(starter1.serialized, 'shop2.com', 'growth');
    assert.equal(growth2.ok, true);
    assert.deepEqual(parseAllowedDomains(growth2.serialized), [
      'https://myshop.com',
      'https://shop2.com',
    ]);

    const removed = removeAllowedDomain(growth2.serialized, 'https://myshop.com');
    assert.deepEqual(removed.domains, ['https://shop2.com']);
  });

  it('builds safe escaped widget embed snippets with branding and auto-context', () => {
    const snippet = buildWidgetEmbedSnippet({
      origin: 'https://app.example.com/',
      widgetKey: 'apk_test123',
      title: 'Dhaka "Craft" House',
      color: '#146c2e',
      position: 'bottom-left',
      offset: 28,
      greeting: 'Welcome!',
      logoUrl: 'https://cdn.example.com/logo.png',
      prompts: 'Price?,Delivery?',
      autoContext: true,
    });
    assert.ok(snippet.includes('data-title="Dhaka &quot;Craft&quot; House"'));
    assert.ok(snippet.includes('data-color="#146c2e"'));
    assert.ok(snippet.includes('data-position="bottom-left"'));
    assert.ok(snippet.includes('data-offset="28"'));
    assert.ok(snippet.includes('data-auto-context="true"'));
  });

  it('converts Google Sheet URLs to CSV export and parses quoted CSV rows', () => {
    const sheet = toGoogleSheetCsvUrl(
      'https://docs.google.com/spreadsheets/d/abc123XYZ/edit#gid=456'
    );
    assert.equal(sheet.ok, true);
    assert.equal(
      sheet.url,
      'https://docs.google.com/spreadsheets/d/abc123XYZ/export?format=csv&gid=456'
    );

    const rows = parseCsvToRecords(
      'sku,name,price,stock\n"SKU-1","Cotton Kurti, Sage",1450,12\nSKU-2,"Linen ""Slim"" Panjabi",1890,4'
    );
    assert.equal(rows.length, 2);
    assert.equal(rows[0].name, 'Cotton Kurti, Sage');
    assert.equal(rows[1].name, 'Linen "Slim" Panjabi');
  });

  it('auto-detects and re-maps arbitrary JSON product shapes', () => {
    const payload = {
      items: [
        {
          product_title: 'Silk Saree',
          regular_price: '4250',
          qty: 5,
          code: 'SAR-9',
          photo: 'https://img.example.com/saree.jpg',
        },
      ],
    };
    const keys = extractPayloadObjectKeys(payload);
    const mapping = autoDetectFieldMapping(keys);
    assert.equal(mapping.name, 'product_title');
    assert.equal(mapping.price, 'regular_price');
    assert.equal(mapping.stock, 'qty');

    const mapped = normalizeProductsWithMapping(payload, mapping);
    assert.equal(mapped.items.length, 1);
    assert.equal(mapped.items[0].name, 'Silk Saree');
    assert.equal(mapped.items[0].price, 4250);
    assert.equal(mapped.items[0].stock, 5);
  });

  it('validates product drafts and reports missing image / zero price / zero stock warnings', () => {
    const validated = validateProductDrafts([
      {
        id: '1',
        sku: 'OK-1',
        name: 'Good Item',
        category: 'Fashion',
        price: 900,
        stock: 5,
        lowStockThreshold: 2,
        sizes: 'M',
        color: 'Blue',
        imageUrl: 'https://img.example.com/1.jpg',
        description: 'Nice',
      },
      {
        id: '2',
        sku: '',
        name: 'Warn Item',
        category: 'Fashion',
        price: 0,
        stock: 0,
        lowStockThreshold: 2,
        sizes: 'M',
        color: 'Red',
        imageUrl: '',
        description: '',
      },
    ]);
    assert.equal(validated.validCount, 1);
    assert.equal(validated.warningCount, 1);
    assert.deepEqual(validated.results[1].issues, [
      'missing_image',
      'zero_price',
      'zero_stock',
      'missing_sku',
    ]);
  });

  it('evaluates channel health and office hours including overnight schedules', () => {
    const base = createDefaultChannelConfig('messenger');
    assert.equal(computeChannelHealth(base).level, 'disconnected');
    assert.equal(computeChannelHealth({ ...base, enabled: true }).level, 'warning');
    assert.equal(
      computeChannelHealth({ ...base, enabled: true, secretConfigured: true }).level,
      'healthy'
    );

    assert.equal(isWithinOfficeHours('09:00', '18:00', new Date('2026-12-28T12:00:00')), true);
    assert.equal(isWithinOfficeHours('09:00', '18:00', new Date('2026-12-28T21:00:00')), false);
    assert.equal(isWithinOfficeHours('22:00', '06:00', new Date('2026-12-28T23:30:00')), true);
    assert.equal(isWithinOfficeHours('22:00', '06:00', new Date('2026-12-28T12:00:00')), false);
  });
});
