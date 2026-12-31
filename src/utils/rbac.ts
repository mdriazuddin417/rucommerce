import type { MerchantAdmin, SubscriptionPlan, UserRole } from '../types';

export const BOOTSTRAPPED_SUPER_ADMIN_EMAIL = 'bongosoftwarebd@gmail.com';

export function normalizeAdminEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

export function isValidAdminEmail(raw: string): boolean {
  const email = normalizeAdminEmail(raw);
  if (email.length < 5 || email.length > 160) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

/**
 * Deterministic Firestore document ID matching the CEL rule:
 * `email.lower().replace('[^a-z0-9]', '_')`
 */
export function emailToAdminDocId(raw: string): string {
  const email = normalizeAdminEmail(raw);
  const replaced = email.replace(/[^a-z0-9]/g, '_');
  return replaced.slice(0, 128);
}

export function resolveUserAccess(params: {
  email: string | null | undefined;
  isSuperAdminDoc?: boolean;
  adminRecord: MerchantAdmin | null | undefined;
}): { role: UserRole | 'unauthorized' | 'suspended'; canAccessWorkspace: boolean } {
  const email = normalizeAdminEmail(params.email || '');
  if (!email) {
    return { role: 'unauthorized', canAccessWorkspace: false };
  }
  if (email === BOOTSTRAPPED_SUPER_ADMIN_EMAIL || params.isSuperAdminDoc) {
    return { role: 'super_admin', canAccessWorkspace: true };
  }
  if (!params.adminRecord) {
    return { role: 'unauthorized', canAccessWorkspace: false };
  }
  if (params.adminRecord.status !== 'active') {
    return { role: 'suspended', canAccessWorkspace: false };
  }
  return { role: 'admin', canAccessWorkspace: true };
}

export interface CreateMerchantAdminInput {
  email: string;
  businessName: string;
  businessType: 'ecommerce' | 'service' | 'hybrid';
  subscriptionPlan: SubscriptionPlan;
  creditsAllocated: number;
  allowedDomain?: string;
  productApiUrl?: string;
  customModelKeyAllowed?: boolean;
  createdBy: string;
}

export function buildMerchantAdminRecord(
  input: CreateMerchantAdminInput,
  now = new Date().toISOString()
): MerchantAdmin {
  const email = normalizeAdminEmail(input.email);
  const credits = Number.isFinite(input.creditsAllocated)
    ? Math.max(0, Math.min(1_000_000, Math.floor(input.creditsAllocated)))
    : 1000;

  return {
    id: emailToAdminDocId(email),
    email,
    businessName: input.businessName.trim().slice(0, 120),
    businessType: input.businessType,
    subscriptionPlan: input.subscriptionPlan,
    creditsAllocated: credits,
    status: 'active',
    allowedDomain: (input.allowedDomain || '').trim().slice(0, 200),
    productApiUrl: (input.productApiUrl || '').trim().slice(0, 500),
    linkedUid: '',
    lastLoginAt: '',
    createdBy: input.createdBy.trim().slice(0, 128),
    createdByUser: input.createdBy.trim().slice(0, 128),
    customModelKeyAllowed: Boolean(input.customModelKeyAllowed),
    createdAt: now,
    updatedAt: now,
  };
}

export function planDefaultCredits(plan: SubscriptionPlan): number {
  if (plan === 'pro') return 15000;
  if (plan === 'growth') return 5000;
  if (plan === 'payg') return 2000;
  return 1000;
}
