import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BOOTSTRAPPED_SUPER_ADMIN_EMAIL,
  buildMerchantAdminRecord,
  emailToAdminDocId,
  isValidAdminEmail,
  normalizeAdminEmail,
  planDefaultCredits,
  resolveUserAccess,
} from './rbac';

test('normalizeAdminEmail trims and lowercases', () => {
  assert.equal(normalizeAdminEmail('  ShopOwner@Gmail.COM '), 'shopowner@gmail.com');
});

test('isValidAdminEmail validates standard email strings', () => {
  assert.equal(isValidAdminEmail('owner@myshop.com'), true);
  assert.equal(isValidAdminEmail('not-an-email'), false);
  assert.equal(isValidAdminEmail(''), false);
});

test('emailToAdminDocId produces Firestore-safe deterministic IDs', () => {
  const id = emailToAdminDocId('My.Shop+1@Gmail.com');
  assert.equal(id, 'my_shop_1_gmail_com');
  assert.match(id, /^[a-zA-Z0-9_-]+$/);
  assert.ok(id.length <= 128);
});

test('resolveUserAccess grants super_admin to bootstrapped email and superAdmin doc', () => {
  assert.deepEqual(
    resolveUserAccess({ email: BOOTSTRAPPED_SUPER_ADMIN_EMAIL.toUpperCase(), adminRecord: null }),
    { role: 'super_admin', canAccessWorkspace: true }
  );
  assert.deepEqual(
    resolveUserAccess({ email: 'other@example.com', isSuperAdminDoc: true, adminRecord: null }),
    { role: 'super_admin', canAccessWorkspace: true }
  );
});

test('resolveUserAccess isolates active, suspended, and unauthorized merchants', () => {
  const active = buildMerchantAdminRecord({
    email: 'merchant@gmail.com',
    businessName: 'Padma Mart',
    businessType: 'ecommerce',
    subscriptionPlan: 'growth',
    creditsAllocated: 5000,
    createdBy: 'super_uid',
  });

  assert.deepEqual(resolveUserAccess({ email: 'merchant@gmail.com', adminRecord: active }), {
    role: 'admin',
    canAccessWorkspace: true,
  });

  assert.deepEqual(
    resolveUserAccess({ email: 'merchant@gmail.com', adminRecord: { ...active, status: 'suspended' } }),
    { role: 'suspended', canAccessWorkspace: false }
  );

  assert.deepEqual(resolveUserAccess({ email: 'stranger@gmail.com', adminRecord: null }), {
    role: 'unauthorized',
    canAccessWorkspace: false,
  });

  assert.deepEqual(resolveUserAccess({ email: '', adminRecord: active }), {
    role: 'unauthorized',
    canAccessWorkspace: false,
  });
});

test('buildMerchantAdminRecord clamps credits and sanitizes lengths', () => {
  const rec = buildMerchantAdminRecord(
    {
      email: '  Boss@Shop.BD ',
      businessName: '  Fashion Hub  ',
      businessType: 'hybrid',
      subscriptionPlan: 'pro',
      creditsAllocated: -50,
      allowedDomain: 'https://fashionhub.bd',
      productApiUrl: 'https://fashionhub.bd/api/products',
      createdBy: 'uid_super',
    },
    '2026-12-28T10:00:00.000Z'
  );
  assert.equal(rec.id, 'boss_shop_bd');
  assert.equal(rec.email, 'boss@shop.bd');
  assert.equal(rec.businessName, 'Fashion Hub');
  assert.equal(rec.creditsAllocated, 0);
  assert.equal(rec.status, 'active');
  assert.equal(planDefaultCredits('pro'), 15000);
});
