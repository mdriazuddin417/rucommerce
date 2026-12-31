import type { KbCategory, KnowledgeEntry } from '../types';
import { toUtf8BomCsv } from './commerceExtensions';
import { parseCsvToRecords } from './integrationsConfig';

export interface ParsedKbDraft {
  category: KbCategory;
  question: string;
  answer: string;
  active: boolean;
}

export interface KbImportResult {
  items: ParsedKbDraft[];
  skippedCount: number;
}

export interface KbImportPlanItem extends ParsedKbDraft {
  id?: string;
}

export interface KbImportPlan {
  items: KbImportPlanItem[];
  createCount: number;
  updateCount: number;
}

const MAX_QUESTION_LEN = 300;
const MAX_ANSWER_LEN = 2000;

const QUESTION_KEYS = [
  'question',
  'questions',
  'q',
  'topic',
  'faq',
  'question / topic',
  'প্রশ্ন',
  'প্রশ্ন / বিষয়',
];

const ANSWER_KEYS = [
  'answer',
  'answers',
  'a',
  'reply',
  'response',
  'approved ai answer',
  'উত্তর',
  'ai উত্তর',
  'ai যে উত্তর দেবে',
];

const CATEGORY_KEYS = ['category', 'cat', 'type', 'ক্যাটাগরি'];
const ACTIVE_KEYS = ['active', 'status', 'enabled', 'স্ট্যাটাস'];

function normalizeHeader(raw: string): string {
  return raw.replace(/^\uFEFF/, '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function pickField(record: Record<string, string>, aliases: string[]): string {
  const entries = Object.entries(record);
  for (const [key, value] of entries) {
    if (aliases.includes(normalizeHeader(key))) {
      return String(value ?? '').trim();
    }
  }
  return '';
}

export function normalizeKbCategory(raw?: string): KbCategory {
  const val = String(raw || '').trim().toLowerCase();
  if (!val) return 'faq';
  if (val === 'shipping' || val.includes('ship') || val.includes('deliver') || val.includes('ডেলিভারি')) {
    return 'shipping';
  }
  if (
    val === 'policy' ||
    val.includes('return') ||
    val.includes('refund') ||
    val.includes('exchange') ||
    val.includes('রিটার্ন') ||
    val.includes('পলিসি')
  ) {
    return 'policy';
  }
  if (
    val === 'payment' ||
    val.includes('pay') ||
    val.includes('bkash') ||
    val.includes('nagad') ||
    val.includes('cod') ||
    val.includes('পেমেন্ট')
  ) {
    return 'payment';
  }
  if (val === 'sizing' || val.includes('size') || val.includes('সাইজ')) {
    return 'sizing';
  }
  return 'faq';
}

function normalizeActiveFlag(raw?: string): boolean {
  const val = String(raw || '').trim().toLowerCase();
  if (!val) return true;
  if (['false', 'no', '0', 'paused', 'inactive', 'off', 'disabled', 'বন্ধ', 'নিষ্ক্রিয়'].includes(val)) {
    return false;
  }
  return true;
}

/** Converts TSV text (e.g., pasted or exported from Excel as tab-delimited) into RFC-4180 CSV text. */
function tsvToCsv(tsvText: string): string {
  const normalized = tsvText.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const lines = normalized.split('\n');
  return lines
    .map((line) =>
      line
        .split('\t')
        .map((cell) => {
          const escaped = cell.replace(/"/g, '""');
          return /[",\n\r]/.test(escaped) ? `"${escaped}"` : escaped;
        })
        .join(',')
    )
    .join('\n');
}

/** Builds an Excel-friendly UTF-8 BOM CSV containing all Knowledge Base questions and answers. */
export function buildKnowledgeBaseCsv(entries: KnowledgeEntry[]): string {
  const headers = ['Category', 'Question', 'Answer', 'Active'];
  const rows = entries.map((e) => [
    e.category,
    e.question,
    e.answer,
    e.active ? 'true' : 'false',
  ]);
  return toUtf8BomCsv(headers, rows);
}

/** Parses uploaded CSV/TSV Knowledge Base sheet text into validated Question & Answer items. */
export function parseKnowledgeBaseSheet(rawText: string): KbImportResult {
  const cleaned = String(rawText || '').replace(/^\uFEFF/, '').trim();
  if (!cleaned) return { items: [], skippedCount: 0 };

  const firstLine = cleaned.split(/\r?\n/, 1)[0] || '';
  const isTsv = firstLine.includes('\t') && !firstLine.includes(',');
  const records = parseCsvToRecords(isTsv ? tsvToCsv(cleaned) : cleaned);

  const items: ParsedKbDraft[] = [];
  let skippedCount = 0;

  for (const rec of records) {
    const question = pickField(rec, QUESTION_KEYS).slice(0, MAX_QUESTION_LEN).trim();
    const answer = pickField(rec, ANSWER_KEYS).slice(0, MAX_ANSWER_LEN).trim();
    if (!question || !answer) {
      skippedCount += 1;
      continue;
    }
    const category = normalizeKbCategory(pickField(rec, CATEGORY_KEYS));
    const active = normalizeActiveFlag(pickField(rec, ACTIVE_KEYS));
    items.push({ category, question, answer, active });
  }

  return { items, skippedCount };
}

/** Matches parsed Q&A rows against existing entries (by question) so edits update instead of duplicating. */
export function buildKnowledgeBaseImportPlan(
  parsedItems: ParsedKbDraft[],
  existingEntries: KnowledgeEntry[]
): KbImportPlan {
  const existingByQuestion = new Map<string, KnowledgeEntry>();
  for (const entry of existingEntries) {
    existingByQuestion.set(entry.question.trim().toLowerCase(), entry);
  }

  const deduped = new Map<string, KbImportPlanItem>();
  for (const item of parsedItems) {
    const key = item.question.trim().toLowerCase();
    const existing = existingByQuestion.get(key);
    deduped.set(key, {
      ...item,
      id: existing?.id,
    });
  }

  const items = Array.from(deduped.values());
  const updateCount = items.filter((item) => Boolean(item.id)).length;
  return {
    items,
    createCount: items.length - updateCount,
    updateCount,
  };
}
