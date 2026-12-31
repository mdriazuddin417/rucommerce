import { doc, getDoc, setDoc } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  MAX_APP_STATE_JSON_LENGTH,
  MAX_PLATFORM_SETTING_JSON_LENGTH,
  safeParsePayload,
  safeSerializePayload,
  type SafeSerializedResult,
} from './appStateSerializer';

export {
  MAX_APP_STATE_JSON_LENGTH,
  MAX_PLATFORM_SETTING_JSON_LENGTH,
  safeParsePayload,
  safeSerializePayload,
  type SafeSerializedResult,
};

export type TenantAppStateDocId =
  | 'google_insights'
  | 'seo_tools'
  | 'growth_intelligence'
  | 'cloud_cost_calc';

export type PlatformSettingDocId = 'cloud_cost_calculator' | 'all_costs_tracker';

export async function loadTenantAppState<T>(params: {
  ownerId: string | null | undefined;
  docId: TenantAppStateDocId;
  isSandbox: boolean;
  fallback: T;
}): Promise<{ data: T; updatedAt: string | null }> {
  const { ownerId, docId, isSandbox, fallback } = params;
  if (!ownerId) {
    return { data: fallback, updatedAt: null };
  }

  if (isSandbox) {
    try {
      const raw = localStorage.getItem(`rucommerce_sandbox_state_${ownerId}_${docId}`);
      if (!raw) return { data: fallback, updatedAt: null };
      const parsed = JSON.parse(raw) as { payloadJson?: string; updatedAt?: string };
      return {
        data: safeParsePayload<T>(parsed.payloadJson, fallback),
        updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : null,
      };
    } catch {
      return { data: fallback, updatedAt: null };
    }
  }

  const path = `users/${ownerId}/app_state/${docId}`;
  try {
    const snap = await getDoc(doc(db, 'users', ownerId, 'app_state', docId));
    if (!snap.exists()) {
      return { data: fallback, updatedAt: null };
    }
    const raw = snap.data() as { payloadJson?: unknown; updatedAt?: unknown };
    return {
      data: safeParsePayload<T>(raw.payloadJson, fallback),
      updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : null,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function saveTenantAppState<T>(params: {
  ownerId: string | null | undefined;
  docId: TenantAppStateDocId;
  isSandbox: boolean;
  payload: T;
}): Promise<{ updatedAt: string; truncated: boolean }> {
  const { ownerId, docId, isSandbox, payload } = params;
  const now = new Date().toISOString();
  const { json, truncated } = safeSerializePayload(payload, MAX_APP_STATE_JSON_LENGTH);

  if (!ownerId) {
    return { updatedAt: now, truncated };
  }

  if (isSandbox) {
    try {
      localStorage.setItem(
        `rucommerce_sandbox_state_${ownerId}_${docId}`,
        JSON.stringify({ payloadJson: json, updatedAt: now })
      );
    } catch {
      // Ignore storage quota errors in sandbox preview
    }
    return { updatedAt: now, truncated };
  }

  const path = `users/${ownerId}/app_state/${docId}`;
  try {
    const ref = doc(db, 'users', ownerId, 'app_state', docId);
    const existing = await getDoc(ref);
    const createdAt =
      existing.exists() && typeof existing.data().createdAt === 'string'
        ? (existing.data().createdAt as string)
        : now;
    await setDoc(ref, {
      ownerId,
      kind: docId,
      payloadJson: json,
      createdAt,
      updatedAt: now,
    });
    return { updatedAt: now, truncated };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function loadPlatformSetting<T>(params: {
  settingId: PlatformSettingDocId;
  isSandbox: boolean;
  fallback: T;
}): Promise<{ data: T; updatedAt: string | null }> {
  const { settingId, isSandbox, fallback } = params;
  if (isSandbox) {
    try {
      const raw = localStorage.getItem(`rucommerce_sandbox_platform_${settingId}`);
      if (!raw) return { data: fallback, updatedAt: null };
      const parsed = JSON.parse(raw) as { payloadJson?: string; updatedAt?: string };
      return {
        data: safeParsePayload<T>(parsed.payloadJson, fallback),
        updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : null,
      };
    } catch {
      return { data: fallback, updatedAt: null };
    }
  }

  const path = `platform_settings/${settingId}`;
  try {
    const snap = await getDoc(doc(db, 'platform_settings', settingId));
    if (!snap.exists()) {
      return { data: fallback, updatedAt: null };
    }
    const raw = snap.data() as { payloadJson?: unknown; updatedAt?: unknown };
    return {
      data: safeParsePayload<T>(raw.payloadJson, fallback),
      updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : null,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function savePlatformSetting<T>(params: {
  settingId: PlatformSettingDocId;
  updatedBy: string;
  isSandbox: boolean;
  payload: T;
}): Promise<{ updatedAt: string; truncated: boolean }> {
  const { settingId, updatedBy, isSandbox, payload } = params;
  const now = new Date().toISOString();
  const { json, truncated } = safeSerializePayload(payload, MAX_PLATFORM_SETTING_JSON_LENGTH);

  if (isSandbox) {
    try {
      localStorage.setItem(
        `rucommerce_sandbox_platform_${settingId}`,
        JSON.stringify({ payloadJson: json, updatedAt: now })
      );
    } catch {
      // Ignore storage quota errors in sandbox preview
    }
    return { updatedAt: now, truncated };
  }

  const path = `platform_settings/${settingId}`;
  try {
    const ref = doc(db, 'platform_settings', settingId);
    const existing = await getDoc(ref);
    const createdAt =
      existing.exists() && typeof existing.data().createdAt === 'string'
        ? (existing.data().createdAt as string)
        : now;
    await setDoc(ref, {
      id: settingId,
      kind: settingId,
      payloadJson: json,
      updatedBy: (updatedBy || 'super_admin').slice(0, 128),
      createdAt,
      updatedAt: now,
    });
    return { updatedAt: now, truncated };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}
