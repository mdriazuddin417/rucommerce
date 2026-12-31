import { auth } from './firebase';

let cachedSandboxToken: { token: string; expiresAt: number } | null = null;

async function getBearerToken(): Promise<string | null> {
  const user = auth.currentUser;
  if (user) {
    try {
      return await user.getIdToken();
    } catch {
      return null;
    }
  }

  const now = Date.now();
  if (cachedSandboxToken && cachedSandboxToken.expiresAt - 30_000 > now) {
    return cachedSandboxToken.token;
  }

  try {
    const resp = await fetch('/api/auth/sandbox-session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    });
    if (!resp.ok) return null;
    const data = (await resp.json()) as { token?: string; expiresInMs?: number };
    if (data.token) {
      cachedSandboxToken = {
        token: data.token,
        expiresAt: now + (Number(data.expiresInMs) || 3600_000),
      };
      return data.token;
    }
  } catch {
    return null;
  }
  return null;
}

export async function apiFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const token = await getBearerToken();
  const headers = new Headers(init.headers || {});
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  return fetch(input, { ...init, headers });
}
