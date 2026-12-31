export const MAX_APP_STATE_JSON_LENGTH = 420_000;
export const MAX_PLATFORM_SETTING_JSON_LENGTH = 240_000;

export interface SafeSerializedResult {
  json: string;
  truncated: boolean;
}

export function safeSerializePayload(
  value: unknown,
  maxChars = MAX_APP_STATE_JSON_LENGTH
): SafeSerializedResult {
  try {
    const raw = JSON.stringify(value ?? {});
    if (raw.length <= maxChars) {
      return { json: raw, truncated: false };
    }
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      const cloned: Record<string, unknown> = { ...(value as Record<string, unknown>) };
      for (const [k, v] of Object.entries(cloned)) {
        if (Array.isArray(v) && v.length > 50) {
          cloned[k] = v.slice(0, 50);
        } else if (v && typeof v === 'object' && !Array.isArray(v)) {
          const inner: Record<string, unknown> = { ...(v as Record<string, unknown>) };
          for (const [ik, iv] of Object.entries(inner)) {
            if (Array.isArray(iv) && iv.length > 40) {
              inner[ik] = iv.slice(0, 40);
            }
          }
          cloned[k] = inner;
        }
      }
      const pruned = JSON.stringify(cloned);
      if (pruned.length <= maxChars) {
        return { json: pruned, truncated: true };
      }
    }
    return { json: '{}', truncated: true };
  } catch {
    return { json: '{}', truncated: true };
  }
}

export function safeParsePayload<T>(json: unknown, fallback: T): T {
  if (typeof json !== 'string' || !json.trim()) return fallback;
  try {
    const parsed = JSON.parse(json) as T;
    return parsed === null || parsed === undefined ? fallback : parsed;
  } catch {
    return fallback;
  }
}
