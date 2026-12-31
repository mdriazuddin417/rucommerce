import type { LanguageCode } from '../types';

export type AuthMode = 'signin' | 'signup' | 'reset';

export interface AuthValidationResult {
  ok: boolean;
  message?: string;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function extractFirebaseAuthCode(err: unknown): string {
  if (err && typeof err === 'object' && 'code' in err) {
    return String((err as { code?: unknown }).code || '');
  }
  return '';
}

export function validateEmailPasswordInput(
  mode: AuthMode,
  rawEmail: string,
  password: string,
  confirmPassword: string,
  lang: LanguageCode
): AuthValidationResult {
  const email = rawEmail.trim();
  if (!email || !EMAIL_PATTERN.test(email)) {
    return {
      ok: false,
      message:
        lang === 'bn'
          ? 'অনুগ্রহ করে একটি সঠিক ইমেইল ঠিকানা লিখুন।'
          : 'Please enter a valid email address.',
    };
  }

  if (mode === 'reset') {
    return { ok: true };
  }

  if (!password) {
    return {
      ok: false,
      message:
        lang === 'bn' ? 'অনুগ্রহ করে পাসওয়ার্ড লিখুন।' : 'Please enter your password.',
    };
  }

  if (mode === 'signup') {
    if (password.length < 6) {
      return {
        ok: false,
        message:
          lang === 'bn'
            ? 'পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।'
            : 'Password must be at least 6 characters long.',
      };
    }
    if (password !== confirmPassword) {
      return {
        ok: false,
        message:
          lang === 'bn'
            ? 'পাসওয়ার্ড ও কনফার্ম পাসওয়ার্ড মিলছে না।'
            : 'Passwords do not match.',
      };
    }
  }

  return { ok: true };
}

export function mapFirebaseAuthError(err: unknown, lang: LanguageCode): string {
  const code = extractFirebaseAuthCode(err);
  const bn = lang === 'bn';

  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/user-not-found':
    case 'auth/wrong-password':
      return bn
        ? 'ইমেইল অথবা পাসওয়ার্ড সঠিক নয়। আবার চেষ্টা করুন।'
        : 'Invalid email or password. Please try again.';
    case 'auth/invalid-email':
      return bn
        ? 'ইমেইল ঠিকানাটি সঠিক ফরম্যাটে নেই।'
        : 'The email address is badly formatted.';
    case 'auth/email-already-in-use':
      return bn
        ? 'এই ইমেইল দিয়ে আগেই অ্যাকাউন্ট তৈরি করা আছে। লগইন করুন।'
        : 'An account with this email already exists. Try signing in instead.';
    case 'auth/weak-password':
      return bn
        ? 'পাসওয়ার্ডটি দুর্বল — কমপক্ষে ৬ অক্ষর ব্যবহার করুন।'
        : 'Password is too weak. Please use at least 6 characters.';
    case 'auth/too-many-requests':
      return bn
        ? 'অনেকবার ভুল চেষ্টা হয়েছে। কিছুক্ষণ পর আবার চেষ্টা করুন।'
        : 'Too many failed attempts. Please wait a moment and try again.';
    case 'auth/user-disabled':
      return bn
        ? 'এই Firebase অ্যাকাউন্টটি নিষ্ক্রিয় করা হয়েছে।'
        : 'This account has been disabled.';
    case 'auth/operation-not-allowed':
      return bn
        ? 'Firebase কনসোলে Email/Password লগইন চালু নেই (Authentication > Sign-in method > Email/Password এনাবল করুন)।'
        : 'Email/Password sign-in is not enabled yet in Firebase Console (enable it under Authentication > Sign-in method > Email/Password).';
    case 'auth/network-request-failed':
      return bn
        ? 'নেটওয়ার্ক সমস্যা হয়েছে। ইন্টারনেট সংযোগ পরীক্ষা করুন।'
        : 'Network error. Please check your connection and try again.';
    case 'auth/popup-blocked':
      return bn
        ? 'ব্রাউজার Google পপআপ ব্লক করেছে। পপআপ অনুমতি দিয়ে আবার চেষ্টা করুন।'
        : 'Browser blocked the Google sign-in popup. Please allow popups for this site and try again.';
    default:
      if (err instanceof Error && err.message.trim()) {
        return err.message;
      }
      return bn
        ? 'লগইন সম্পন্ন হয়নি। আবার চেষ্টা করুন।'
        : 'Authentication failed. Please try again.';
  }
}
