import test from 'node:test';
import assert from 'node:assert/strict';
import type { KnowledgeEntry } from '../types';
import {
  buildKnowledgeBaseCsv,
  buildKnowledgeBaseImportPlan,
  normalizeKbCategory,
  parseKnowledgeBaseSheet,
} from './kbSheet';

const SAMPLE_ENTRIES: KnowledgeEntry[] = [
  {
    id: 'kb_1',
    ownerId: 'shop_1',
    category: 'shipping',
    question: 'ডেলিভারি চার্জ কত?',
    answer: 'ঢাকার ভেতরে ৭০ টাকা, ঢাকার বাইরে ১৩০ টাকা।',
    active: true,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  },
  {
    id: 'kb_2',
    ownerId: 'shop_1',
    category: 'payment',
    question: 'Do you accept bKash?',
    answer: 'Yes, we accept COD, bKash, and Nagad.',
    active: false,
    createdAt: '2026-12-02T00:00:00.000Z',
    updatedAt: '2026-12-02T00:00:00.000Z',
  },
];

test('buildKnowledgeBaseCsv exports UTF-8 BOM CSV with Bangla Q&A and neutralizes formulas', () => {
  const csv = buildKnowledgeBaseCsv([
    ...SAMPLE_ENTRIES,
    {
      id: 'kb_3',
      ownerId: 'shop_1',
      category: 'faq',
      question: '=HYPERLINK("http://bad")',
      answer: 'Safe answer',
      active: true,
      createdAt: '2026-12-03T00:00:00.000Z',
      updatedAt: '2026-12-03T00:00:00.000Z',
    },
  ]);

  assert.equal(csv.startsWith('\uFEFF'), true);
  assert.equal(csv.includes('Category,Question,Answer,Active'), true);
  assert.equal(csv.includes('ডেলিভারি চার্জ কত?'), true);
  assert.equal(csv.includes('"\'=HYPERLINK(""http://bad"")"'), true);

  // Round-trip parse
  const parsed = parseKnowledgeBaseSheet(csv);
  assert.equal(parsed.items.length, 3);
  assert.equal(parsed.items[0].category, 'shipping');
  assert.equal(parsed.items[0].question, 'ডেলিভারি চার্জ কত?');
  assert.equal(parsed.items[1].active, false);
});

test('parseKnowledgeBaseSheet accepts Bangla headers, TSV Excel format, and skips incomplete rows', () => {
  const banglaCsv = [
    'ক্যাটাগরি,প্রশ্ন,উত্তর,স্ট্যাটাস',
    'রিটার্ন পলিসি,রিটার্ন করা যাবে কি?,৭ দিনের মধ্যে এক্সচেঞ্জ করা যাবে।,চালু',
    'সাইজ গাইড,পাঞ্জাবির সাইজ কী?,M/L/XL/XXL,নিষ্ক্রিয়',
    'faq,,উত্তর আছে কিন্তু প্রশ্ন নেই,চালু',
  ].join('\n');

  const res = parseKnowledgeBaseSheet(banglaCsv);
  assert.equal(res.items.length, 2);
  assert.equal(res.skippedCount, 1);
  assert.equal(res.items[0].category, 'policy');
  assert.equal(res.items[0].active, true);
  assert.equal(res.items[1].category, 'sizing');
  assert.equal(res.items[1].active, false);

  const tsv = 'Question\tAnswer\nWarranty?\t6 months replacement warranty';
  const tsvRes = parseKnowledgeBaseSheet(tsv);
  assert.equal(tsvRes.items.length, 1);
  assert.equal(tsvRes.items[0].category, 'faq');
  assert.equal(tsvRes.items[0].question, 'Warranty?');
});

test('buildKnowledgeBaseImportPlan updates matching questions and creates new ones', () => {
  const plan = buildKnowledgeBaseImportPlan(
    [
      {
        category: 'shipping',
        question: '  ডেলিভারি চার্জ কত?  ',
        answer: 'আপডেটেড ডেলিভারি চার্জ ৮০ টাকা।',
        active: true,
      },
      {
        category: 'faq',
        question: 'শপের ঠিকানা কোথায়?',
        answer: 'ধানমন্ডি ২৭, ঢাকা।',
        active: true,
      },
    ],
    SAMPLE_ENTRIES
  );

  assert.equal(plan.createCount, 1);
  assert.equal(plan.updateCount, 1);
  assert.equal(plan.items[0].id, 'kb_1');
  assert.equal(plan.items[1].id, undefined);
});

test('normalizeKbCategory maps English and Bangla aliases accurately', () => {
  assert.equal(normalizeKbCategory('Shipping'), 'shipping');
  assert.equal(normalizeKbCategory('ডেলিভারি'), 'shipping');
  assert.equal(normalizeKbCategory('Return Policy'), 'policy');
  assert.equal(normalizeKbCategory('bKash Payment'), 'payment');
  assert.equal(normalizeKbCategory('Size Chart'), 'sizing');
  assert.equal(normalizeKbCategory('Unknown'), 'faq');
});
