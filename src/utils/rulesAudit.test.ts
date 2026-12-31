import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
const blueprintPath = path.resolve(process.cwd(), 'firebase-blueprint.json');

describe('Firestore Security Rules & Blueprint Integrity (#12)', () => {
  const rules = fs.readFileSync(rulesPath, 'utf8');
  const blueprint = JSON.parse(fs.readFileSync(blueprintPath, 'utf8')) as {
    entities: Record<string, unknown>;
    firestore: Record<string, unknown>;
  };

  it('enforces rules_version 2 and top-level default-deny safety net', () => {
    assert.ok(rules.includes("rules_version = '2';"));
    assert.ok(rules.includes('match /{document=**} {\n      allow read, write: if false;'));
  });

  it('requires verified email on admin and tenant writes (blocks email spoofing)', () => {
    assert.ok(rules.includes('request.auth.token.email_verified == true'));
    assert.ok(rules.includes('function isSuperAdmin()'));
    assert.ok(rules.includes('function isActiveMerchant()'));
  });

  it('never uses blanket allow read/list on tenant data and evaluates resource.data.ownerId', () => {
    assert.ok(!/allow\s+read\s*:\s*if\s+isSignedIn\(\)/.test(rules));
    assert.ok(!/allow\s+list\s*:\s*if\s+isSignedIn\(\)\s*;/.test(rules));
    const listMatches = rules.match(/allow list:.*resource\.data\.ownerId == request\.auth\.uid/g) || [];
    assert.ok(listMatches.length >= 10, `Expected >= 10 owner-scoped list rules, found ${listMatches.length}`);
  });

  it('keeps audit_logs immutable (no client update or delete) and messages append-only', () => {
    const auditSectionStart = rules.indexOf('match /audit_logs/{logId}');
    assert.ok(auditSectionStart !== -1, 'audit_logs match block missing');
    const auditBlock = rules.slice(auditSectionStart, auditSectionStart + 450);
    assert.ok(auditBlock.includes('allow update: if false;'));
    assert.ok(auditBlock.includes('allow delete: if false;'));

    const msgSectionStart = rules.indexOf('match /messages/{messageId}');
    assert.ok(msgSectionStart !== -1);
    const msgBlock = rules.slice(msgSectionStart, msgSectionStart + 750);
    assert.ok(msgBlock.includes('allow update: if false;'));
  });

  it('covers all subcollections in both blueprint and firestore.rules', () => {
    const requiredSubcollections = [
      'products',
      'customers',
      'conversations',
      'orders',
      'kb',
      'followups',
      'appointments',
      'notifications',
      'quick_replies',
      'audit_logs',
      'channel_events',
      'billing_requests',
      'comment_triggers',
      'app_state',
    ];
    for (const sub of requiredSubcollections) {
      assert.ok(rules.includes(`match /${sub}/{`), `Missing rules match block for ${sub}`);
      const bpKeys = Object.keys(blueprint.firestore);
      assert.ok(
        bpKeys.some((k) => k.includes(`/${sub}/`)),
        `Missing blueprint path for ${sub}`
      );
    }
  });
});
