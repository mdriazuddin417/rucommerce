import { initializeApp } from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  getAuth,
  getIdToken,
  GoogleAuthProvider,
  onAuthStateChanged,
  reload,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
export const GOOGLE_INSIGHTS_CLIENT_ID =
  (import.meta.env.VITE_GOOGLE_INSIGHTS_CLIENT_ID as string | undefined)?.trim() ||
  '518861310046-9bmgir4jevcmg4e3naue6g73v9qnji78.apps.googleusercontent.com';

export const GOOGLE_INSIGHTS_SCOPES = [
  'https://www.googleapis.com/auth/analytics.readonly',
  'https://www.googleapis.com/auth/webmasters.readonly',
] as const;

interface GisTokenResponse {
  access_token?: string;
  error?: string;
  error_description?: string;
}

interface GisErrorResponse {
  type?: string;
  message?: string;
}

interface GisTokenClient {
  requestAccessToken: (overrideConfig?: { prompt?: string; hint?: string }) => void;
}

interface GoogleIdentityWindow extends Window {
  google?: {
    accounts?: {
      oauth2?: {
        initTokenClient: (config: {
          client_id: string;
          scope: string;
          hint?: string;
          callback: (response: GisTokenResponse) => void;
          error_callback?: (error: GisErrorResponse) => void;
        }) => GisTokenClient;
      };
    };
  };
}

// Strict in-memory cache only (never stored in localStorage/sessionStorage/Firestore)
let cachedGoogleAccessToken: string | null = null;
let cachedGoogleAccountEmail: string | null = null;
let gisScriptPromise: Promise<void> | null = null;

function loadGoogleIdentityScript(): Promise<void> {
  const win = window as GoogleIdentityWindow;
  if (win.google?.accounts?.oauth2) {
    return Promise.resolve();
  }
  if (gisScriptPromise) {
    return gisScriptPromise;
  }
  gisScriptPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://accounts.google.com/gsi/client"]'
    );
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener(
        'error',
        () => {
          gisScriptPromise = null;
          reject(new Error('Failed to load Google Sign-In script. Please check your internet connection.'));
        },
        { once: true }
      );
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => {
      gisScriptPromise = null;
      reject(new Error('Failed to load Google Sign-In script. Please check your internet connection.'));
    };
    document.head.appendChild(script);
  });
  return gisScriptPromise;
}

export function getCachedGoogleAccessToken(): string | null {
  return cachedGoogleAccessToken;
}

export function getCachedGoogleAccountEmail(): string | null {
  return cachedGoogleAccountEmail;
}

export function clearCachedGoogleAccessToken(): void {
  cachedGoogleAccessToken = null;
  cachedGoogleAccountEmail = null;
}

onAuthStateChanged(auth, (user) => {
  if (!user) {
    clearCachedGoogleAccessToken();
  }
});

export async function connectGoogleInsightsAccount(loginHint?: string): Promise<{
  accessToken: string;
  email: string;
}> {
  if (!GOOGLE_INSIGHTS_CLIENT_ID) {
    throw new Error('Google OAuth Client ID is not configured.');
  }

  await loadGoogleIdentityScript();
  const oauth2 = (window as GoogleIdentityWindow).google?.accounts?.oauth2;
  if (!oauth2) {
    throw new Error('Google Identity Services could not be initialized. Please refresh and try again.');
  }

  const trimmedHint = loginHint && loginHint.includes('@') ? loginHint.trim() : undefined;
  const scope = [
    ...GOOGLE_INSIGHTS_SCOPES,
    'openid',
    'https://www.googleapis.com/auth/userinfo.email',
  ].join(' ');

  const accessToken = await new Promise<string>((resolve, reject) => {
    const tokenClient = oauth2.initTokenClient({
      client_id: GOOGLE_INSIGHTS_CLIENT_ID,
      scope,
      hint: trimmedHint,
      callback: (response) => {
        if (response.error) {
          reject(new Error(response.error_description || response.error || 'Google authorization failed.'));
          return;
        }
        if (!response.access_token) {
          reject(
            new Error(
              'Could not obtain Google access permission. Please allow Analytics & Search Console access and try again.'
            )
          );
          return;
        }
        resolve(response.access_token);
      },
      error_callback: (err) => {
        if (err.type === 'popup_closed') {
          reject(Object.assign(new Error('Popup closed'), { code: 'auth/popup-closed-by-user' }));
          return;
        }
        if (err.type === 'popup_failed_to_open') {
          reject(Object.assign(new Error('Popup blocked'), { code: 'auth/popup-blocked' }));
          return;
        }
        reject(new Error(err.message || 'Google authorization popup failed. Please try again.'));
      },
    });
    tokenClient.requestAccessToken({ prompt: 'select_account', hint: trimmedHint });
  });

  let accountEmail = trimmedHint || '';
  try {
    const userInfoRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (userInfoRes.ok) {
      const info = (await userInfoRes.json()) as { email?: string };
      if (info.email) {
        accountEmail = info.email;
      }
    }
  } catch {
    // Non-fatal; fall back to hint email
  }

  cachedGoogleAccessToken = accessToken;
  cachedGoogleAccountEmail = accountEmail;
  return {
    accessToken: cachedGoogleAccessToken,
    email: cachedGoogleAccountEmail,
  };
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testFirestoreConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

let activeGoogleSignIn: Promise<Awaited<ReturnType<typeof signInWithPopup>> | null> | null = null;

export async function signInWithGoogle() {
  if (activeGoogleSignIn) {
    return activeGoogleSignIn;
  }

  activeGoogleSignIn = signInWithPopup(auth, googleProvider)
    .then((result) => {
      const credential = GoogleAuthProvider.credentialFromResult(result);
      if (credential?.accessToken) {
        cachedGoogleAccessToken = credential.accessToken;
        cachedGoogleAccountEmail = result.user.email || '';
      }
      return result;
    })
    .catch((err: unknown) => {
      const code =
        err && typeof err === 'object' && 'code' in err
          ? String((err as { code?: unknown }).code)
          : '';
      if (code === 'auth/cancelled-popup-request' || code === 'auth/popup-closed-by-user') {
        return null;
      }
      throw err;
    })
    .finally(() => {
      activeGoogleSignIn = null;
    });

  return activeGoogleSignIn;
}

export async function signInWithEmailPassword(email: string, password: string) {
  return signInWithEmailAndPassword(auth, email.trim(), password);
}

export async function registerWithEmailPassword(email: string, password: string) {
  const credential = await createUserWithEmailAndPassword(auth, email.trim(), password);
  if (!credential.user.emailVerified) {
    await sendEmailVerification(credential.user);
  }
  return credential;
}

export async function sendPasswordReset(email: string) {
  return sendPasswordResetEmail(auth, email.trim());
}

export async function resendCurrentUserVerification() {
  if (!auth.currentUser) {
    throw new Error('No authenticated user found.');
  }
  await sendEmailVerification(auth.currentUser);
}

export async function reloadCurrentUser() {
  if (!auth.currentUser) return null;
  await reload(auth.currentUser);
  if (auth.currentUser.emailVerified) {
    await getIdToken(auth.currentUser, true);
  }
  return auth.currentUser;
}

export async function signOutUser() {
  clearCachedGoogleAccessToken();
  return signOut(auth);
}
