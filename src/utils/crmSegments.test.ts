import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Customer } from '../types';
import {
  addCustomerTag,
  buildSegmentCounts,
  collectUniqueTags,
  computeSegmentSummary,
  filterCustomers,
  MAX_CUSTOMER_TAGS_LENGTH,
  matchesSegment,
  parseCustomerTags,
  removeCustomerTag,
} from './crmSegments';

function makeCustomer(overrides: Partial<Customer> & { id: string; name: string }): Customer {
  return {
    ownerId: 'demo',
    phone: '01700000000',
    address: 'Dhaka',
    channel: 'messenger',
    totalOrders: 0,
    totalSpent: 0,
    tags: '',
    notes: '',
    aiSummary: '',
    lastMessageAt: '2026-12-28T10:00:00.000Z',
    createdAt: '2026-12-20T00:00:00.000Z',
    updatedAt: '2026-12-28T10:00:00.000Z',
    ...overrides,
  };
}

describe('crmSegments', () => {
  it('parses, normalizes, and deduplicates customer tags case-insensitively', () => {
    assert.deepEqual(parseCustomerTags(' VIP , repeat  buyer, vip, , Cotton '), [
      'VIP',
      'repeat buyer',
      'Cotton',
    ]);
    assert.deepEqual(parseCustomerTags(''), []);
  });

  it('adds and removes custom tags while enforcing duplicates and length limits', () => {
    const added = addCustomerTag('VIP, Cotton', '  Inside   Dhaka  ');
    assert.equal(added.ok, true);
    assert.equal(added.serialized, 'VIP, Cotton, Inside Dhaka');

    const dup = addCustomerTag('VIP, Cotton', 'vip');
    assert.equal(dup.ok, false);
    assert.equal(dup.error, 'duplicate');

    const empty = addCustomerTag('VIP', '   ');
    assert.equal(empty.ok, false);
    assert.equal(empty.error, 'empty');

    const tooLongTag = addCustomerTag('VIP', 'a'.repeat(33));
    assert.equal(tooLongTag.ok, false);
    assert.equal(tooLongTag.error, 'too_long');

    const longExisting = 'Tag' + Array.from({ length: 12 }, (_, i) => `CustomLongTag${i}`).join(', ');
    assert.ok(longExisting.length < MAX_CUSTOMER_TAGS_LENGTH);
    const overflow = addCustomerTag(longExisting, 'AnotherLongTagValueHere');
    assert.equal(overflow.ok, false);
    assert.equal(overflow.error, 'limit_exceeded');

    const removed = removeCustomerTag('VIP, Cotton, Repeat Buyer', 'cotton');
    assert.equal(removed.serialized, 'VIP, Repeat Buyer');
  });

  it('collects unique tags sorted by frequency then alphabetically', () => {
    const customers = [
      makeCustomer({ id: '1', name: 'A', tags: 'VIP, Cotton' }),
      makeCustomer({ id: '2', name: 'B', tags: 'vip, Hot Lead' }),
      makeCustomer({ id: '3', name: 'C', tags: 'Cotton, Wholesale' }),
    ];
    const tags = collectUniqueTags(customers);
    assert.deepEqual(tags, [
      { tag: 'Cotton', count: 2 },
      { tag: 'VIP', count: 2 },
      { tag: 'Hot Lead', count: 1 },
      { tag: 'Wholesale', count: 1 },
    ]);
  });

  it('classifies smart CRM segments accurately', () => {
    const vip = makeCustomer({ id: '1', name: 'Nusrat', totalOrders: 3, totalSpent: 5890, tags: 'VIP, Repeat Buyer' });
    const lead = makeCustomer({ id: '2', name: 'Rakib', totalOrders: 0, totalSpent: 0, tags: 'Price Inquiry, Hot Lead' });
    const escalated = makeCustomer({ id: '3', name: 'Farhana', totalOrders: 2, totalSpent: 4100, tags: 'Escalated, Exchange' });
    const untagged = makeCustomer({ id: '4', name: 'Sadia', totalOrders: 1, totalSpent: 1200, tags: '' });

    assert.equal(matchesSegment(vip, 'vip'), true);
    assert.equal(matchesSegment(vip, 'repeat'), true);
    assert.equal(matchesSegment(lead, 'leads'), true);
    assert.equal(matchesSegment(escalated, 'at_risk'), true);
    assert.equal(matchesSegment(escalated, 'vip'), true);
    assert.equal(matchesSegment(untagged, 'untagged'), true);

    const counts = buildSegmentCounts([vip, lead, escalated, untagged]);
    assert.deepEqual(counts, {
      all: 4,
      vip: 2,
      repeat: 2,
      leads: 1,
      at_risk: 1,
      untagged: 1,
    });
  });

  it('filters by segment, channel, multi-tag AND match, search, and sort order', () => {
    const customers = [
      makeCustomer({
        id: '1',
        name: 'Nusrat',
        channel: 'messenger',
        totalOrders: 3,
        totalSpent: 5890,
        tags: 'VIP, Repeat Buyer, Cotton',
        lastMessageAt: '2026-12-28T11:00:00.000Z',
      }),
      makeCustomer({
        id: '2',
        name: 'Farhana',
        channel: 'instagram',
        totalOrders: 2,
        totalSpent: 4100,
        tags: 'VIP, Exchange',
        lastMessageAt: '2026-12-28T09:00:00.000Z',
      }),
      makeCustomer({
        id: '3',
        name: 'Tanvir',
        channel: 'whatsapp',
        totalOrders: 1,
        totalSpent: 2020,
        tags: 'Menswear',
        lastMessageAt: '2026-12-28T10:00:00.000Z',
      }),
    ];

    const vipMulti = filterCustomers(customers, {
      search: '',
      segment: 'vip',
      channel: 'all',
      selectedTags: ['vip', 'cotton'],
      sortBy: 'spend_desc',
    });
    assert.deepEqual(vipMulti.map((c) => c.id), ['1']);

    const byChannel = filterCustomers(customers, {
      search: '',
      segment: 'all',
      channel: 'whatsapp',
      selectedTags: [],
      sortBy: 'recent',
    });
    assert.deepEqual(byChannel.map((c) => c.id), ['3']);

    const byName = filterCustomers(customers, {
      search: '',
      segment: 'all',
      channel: 'all',
      selectedTags: [],
      sortBy: 'name_asc',
    });
    assert.deepEqual(byName.map((c) => c.name), ['Farhana', 'Nusrat', 'Tanvir']);

    const summary = computeSegmentSummary([customers[0], customers[1]]);
    assert.deepEqual(summary, { totalCustomers: 2, totalSpend: 9990, avgSpend: 4995 });
  });
});
