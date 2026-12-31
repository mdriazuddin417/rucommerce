import { useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  Eye,
  EyeOff,
  Lock,
  LogOut,
  Mail,
  MailCheck,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Store,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import type { AccessState } from '../hooks/useWorkspaceData';
import type { LanguageCode, MerchantAdmin } from '../types';
import { t } from '../lib/i18n';
import { BOOTSTRAPPED_SUPER_ADMIN_EMAIL } from '../utils/rbac';
import { validateEmailPasswordInput } from '../utils/authErrors';

type SignInMode = 'signin' | 'reset';

interface AuthGateViewProps {
  accessState: AccessState;
  lang: LanguageCode;
  onToggleLang: (lang: LanguageCode) => void;
  user: User | null;
  activeAdminRecord: MerchantAdmin | null;
  cloudError: string | null;
  authNotice?: string | null;
  signingIn?: boolean;
  onClearAuthMessages?: () => void;
  onSignIn: () => void;
  onSignInEmail?: (email: string, password: string) => Promise<boolean>;
  onResetPassword?: (email: string) => Promise<boolean>;
  onResendVerification?: () => Promise<void>;
  onCheckEmailVerified?: () => Promise<void>;
  onSignOut: () => void;
  onEnterSandboxSuper: () => void;
  onEnterSandboxMerchant: () => void;
}

function GoogleMark() {
  return (
    <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.745 12.27c0-.79-.07-1.54-.19-2.27h-11.3v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
      />
      <path
        fill="#34A853"
        d="M12.255 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96h-3.98v3.09C3.515 21.3 7.565 24 12.255 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.525 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62h-3.98a11.86 11.86 0 0 0 0 10.76l3.98-3.09z"
      />
      <path
        fill="#EA4335"
        d="M12.255 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C18.205 1.19 15.495 0 12.255 0c-4.69 0-8.74 2.7-10.71 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
      />
    </svg>
  );
}

export function AuthGateView({
  accessState,
  lang,
  onToggleLang,
  user,
  activeAdminRecord,
  cloudError,
  authNotice = null,
  signingIn = false,
  onClearAuthMessages,
  onSignIn,
  onSignInEmail,
  onResetPassword,
  onResendVerification,
  onCheckEmailVerified,
  onSignOut,
  onEnterSandboxSuper,
  onEnterSandboxMerchant,
}: AuthGateViewProps) {
  const [authMode, setAuthMode] = useState<SignInMode>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const switchMode = (nextMode: SignInMode) => {
    setAuthMode(nextMode);
    setLocalError(null);
    setPassword('');
    onClearAuthMessages?.();
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (signingIn) return;
    setLocalError(null);
    onClearAuthMessages?.();

    const validation = validateEmailPasswordInput(authMode, email, password, '', lang);
    if (!validation.ok) {
      setLocalError(validation.message || null);
      return;
    }

    if (authMode === 'signin') {
      await onSignInEmail?.(email.trim(), password);
    } else {
      const ok = await onResetPassword?.(email.trim());
      if (ok) {
        setPassword('');
      }
    }
  };

  const displayError = localError || cloudError;

  return (
    <div className="min-h-screen bg-[#f4f6fa] text-[#1f1f1f] flex flex-col items-center justify-center p-4 sm:p-8">
      <main className="w-full max-w-[440px]">
        <div className="w-full bg-white border border-[#e0e3e7] rounded-3xl p-6 sm:p-9 shadow-sm">
          {accessState === 'loading' && (
            <div className="py-10 text-center space-y-3">
              <div className="w-10 h-10 rounded-full border-2 border-[#d3e3fd] border-t-[#0b57d0] animate-spin mx-auto" />
              <p className="text-sm text-[#444746]">
                {t(lang, 'অ্যাকাউন্ট ও পারমিশন যাচাই হচ্ছে...', 'Verifying account and access permissions...')}
              </p>
            </div>
          )}

          {accessState === 'signed_out' && (
            <div className="space-y-6">
              <div className="flex flex-col items-center text-center space-y-3">
                <img
                  src="/favicon.ico"
                  alt="RUcommerce"
                  className="w-20 h-20 rounded-[22px] object-cover shadow-md shadow-[#023842]/15 ring-1 ring-black/5"
                />
                <div className="space-y-1.5">
                  <h1 className="text-[22px] font-bold tracking-tight text-[#1f1f1f]">
                    {authMode === 'reset'
                      ? t(lang, 'পাসওয়ার্ড রিসেট করুন', 'Reset Password')
                      : t(lang, 'RUcommerce মাল্টি-টেন্যান্ট পোর্টাল', 'RUcommerce Multi-Store Portal')}
                  </h1>
                  <p className="text-sm text-[#5f6368] leading-relaxed max-w-[340px] mx-auto">
                    {authMode === 'reset'
                      ? t(
                          lang,
                          'আপনার অ্যাকাউন্টের ইমেইল লিখুন, আমরা পাসওয়ার্ড রিসেট লিংক পাঠিয়ে দেব।',
                          'Enter your account email and we will send you a password reset link.'
                        )
                      : t(
                          lang,
                          'ইমেইল ও পাসওয়ার্ড অথবা Google দিয়ে সাইন ইন করে আপনার শপের AI ইনবক্স, অর্ডার ও CRM পরিচালনা করুন।',
                          'Sign in with Email & Password or Google to access your shop’s AI inbox, orders, and CRM.'
                        )}
                  </p>
                </div>
              </div>

              {authMode === 'reset' && (
                <button
                  type="button"
                  onClick={() => switchMode('signin')}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[#0b57d0] hover:text-[#0842a0] transition-colors"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>{t(lang, 'সাইন ইন পেজে ফিরে যান', 'Back to sign in')}</span>
                </button>
              )}

              {displayError && (
                <div
                  role="alert"
                  className="px-4 py-3 rounded-2xl bg-[#f9dedc] text-[#b3261e] text-xs leading-relaxed"
                >
                  {displayError}
                </div>
              )}

              {authNotice && (
                <div
                  role="status"
                  className="px-4 py-3 rounded-2xl bg-[#e6f4ea] text-[#137333] text-xs leading-relaxed"
                >
                  {authNotice}
                </div>
              )}

              <form noValidate onSubmit={(e) => void handleSubmit(e)} className="space-y-3.5">
                <div className="space-y-1.5">
                  <label htmlFor="auth-email" className="block text-xs font-medium text-[#444746]">
                    {t(lang, 'ইমেইল ঠিকানা', 'Email address')}
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-[#5f6368] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="auth-email"
                      name="email"
                      type="email"
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="owner@yourshop.com"
                      disabled={signingIn}
                      className="w-full h-11 pl-10 pr-4 rounded-xl border border-[#c4c7c5] bg-white text-sm text-[#1f1f1f] placeholder:text-[#747775] focus:outline-none focus:border-[#0b57d0] focus:ring-2 focus:ring-[#0b57d0]/15 disabled:opacity-60 transition-colors"
                    />
                  </div>
                </div>

                {authMode !== 'reset' && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <label htmlFor="auth-password" className="block text-xs font-medium text-[#444746]">
                        {t(lang, 'পাসওয়ার্ড', 'Password')}
                      </label>
                      {authMode === 'signin' && (
                        <button
                          type="button"
                          onClick={() => switchMode('reset')}
                          className="text-xs font-medium text-[#0b57d0] hover:text-[#0842a0] transition-colors"
                        >
                          {t(lang, 'পাসওয়ার্ড ভুলে গেছেন?', 'Forgot password?')}
                        </button>
                      )}
                    </div>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-[#5f6368] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="auth-password"
                        name="password"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="current-password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder={t(lang, 'আপনার পাসওয়ার্ড লিখুন', 'Enter your password')}
                        disabled={signingIn}
                        className="w-full h-11 pl-10 pr-11 rounded-xl border border-[#c4c7c5] bg-white text-sm text-[#1f1f1f] placeholder:text-[#747775] focus:outline-none focus:border-[#0b57d0] focus:ring-2 focus:ring-[#0b57d0]/15 disabled:opacity-60 transition-colors"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        aria-label={
                          showPassword
                            ? t(lang, 'পাসওয়ার্ড লুকান', 'Hide password')
                            : t(lang, 'পাসওয়ার্ড দেখান', 'Show password')
                        }
                        className="w-8 h-8 flex items-center justify-center rounded-lg text-[#5f6368] hover:text-[#1f1f1f] hover:bg-[#eef2f8] absolute right-1.5 top-1/2 -translate-y-1/2 transition-colors"
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={signingIn}
                  className="w-full h-11 rounded-full bg-[#0b57d0] hover:bg-[#0842a0] disabled:opacity-65 text-white font-medium text-sm flex items-center justify-center gap-2 transition-colors"
                >
                  {signingIn ? (
                    <span>{t(lang, 'অপেক্ষা করুন...', 'Please wait...')}</span>
                  ) : authMode === 'signin' ? (
                    <span>{t(lang, 'সাইন ইন করুন', 'Sign In')}</span>
                  ) : (
                    <span>{t(lang, 'রিসেট লিংক পাঠান', 'Send Reset Link')}</span>
                  )}
                </button>
              </form>

              <div className="relative flex items-center gap-3">
                <span className="h-px flex-1 bg-[#e0e3e7]" />
                <span className="text-[11px] font-medium text-[#5f6368] uppercase tracking-wider">
                  {t(lang, 'অথবা', 'OR')}
                </span>
                <span className="h-px flex-1 bg-[#e0e3e7]" />
              </div>

              <button
                type="button"
                disabled={signingIn}
                onClick={() => {
                  setLocalError(null);
                  onSignIn();
                }}
                className="w-full h-11 rounded-full border border-[#c4c7c5] bg-white hover:bg-[#f3f6fc] disabled:opacity-65 text-[#1f1f1f] font-medium text-sm flex items-center justify-center gap-2.5 transition-colors"
              >
                <GoogleMark />
                <span>{t(lang, 'Google দিয়ে সাইন ইন করুন', 'Sign in with Google')}</span>
              </button>

              <div className="pt-4 border-t border-[#e0e3e7] space-y-3">
                <p className="text-xs font-medium text-[#5f6368] text-center">
                  {t(lang, 'লোকাল ডেমো প্রিভিউ (অফলাইন স্যান্ডবক্স)', 'Local Demo Preview (Offline Sandbox)')}
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={onEnterSandboxSuper}
                    className="flex items-center justify-center gap-2 px-3 py-2.5 rounded-2xl bg-[#f3f6fc] hover:bg-[#d3e3fd] text-[#041e49] text-xs font-medium whitespace-nowrap transition-colors"
                  >
                    <ShieldCheck className="w-4 h-4 shrink-0" />
                    <span>{t(lang, 'Super Admin প্রিভিউ', 'Super Admin Demo')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={onEnterSandboxMerchant}
                    className="flex items-center justify-center gap-2 px-3 py-2.5 rounded-2xl bg-[#f3f6fc] hover:bg-[#d3e3fd] text-[#041e49] text-xs font-medium whitespace-nowrap transition-colors"
                  >
                    <Store className="w-4 h-4 shrink-0" />
                    <span>{t(lang, 'Shop Admin প্রিভিউ', 'Shop Admin Demo')}</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {accessState === 'email_unverified' && (
            <div className="space-y-5 text-center">
              <div className="w-12 h-12 rounded-2xl bg-[#d3e3fd] text-[#0b57d0] flex items-center justify-center mx-auto">
                <MailCheck className="w-6 h-6" />
              </div>
              <div className="space-y-2">
                <h1 className="text-[20px] font-semibold text-[#1f1f1f]">
                  {t(lang, 'আপনার ইমেইল যাচাই করুন', 'Verify Your Email')}
                </h1>
                <p className="text-sm text-[#444746] leading-relaxed">
                  {t(
                    lang,
                    `আমরা ${user?.email || ''} ঠিকানায় একটি যাচাইকরণ লিংক পাঠিয়েছি। নিরাপত্তা নিশ্চিত করতে শপ ড্যাশবোর্ডে প্রবেশের আগে ইমেইলের লিংকটিতে ক্লিক করুন।`,
                    `We sent a verification link to ${user?.email || ''}. Please click the link in your inbox before accessing the shop workspace.`
                  )}
                </p>
              </div>

              {cloudError && (
                <div
                  role="alert"
                  className="px-4 py-3 rounded-2xl bg-[#f9dedc] text-[#b3261e] text-xs text-left leading-relaxed"
                >
                  {cloudError}
                </div>
              )}

              {authNotice && (
                <div
                  role="status"
                  className="px-4 py-3 rounded-2xl bg-[#e6f4ea] text-[#137333] text-xs text-left leading-relaxed"
                >
                  {authNotice}
                </div>
              )}

              <div className="space-y-2.5">
                <button
                  type="button"
                  disabled={signingIn}
                  onClick={() => void onCheckEmailVerified?.()}
                  className="w-full h-11 rounded-full bg-[#0b57d0] hover:bg-[#0842a0] disabled:opacity-65 text-white font-medium text-sm flex items-center justify-center gap-2 transition-colors"
                >
                  <RefreshCw className={`w-4 h-4 ${signingIn ? 'animate-spin' : ''}`} />
                  <span>{t(lang, 'যাচাই সম্পন্ন হয়েছে — প্রবেশ করুন', "I've Verified — Continue")}</span>
                </button>
                <button
                  type="button"
                  disabled={signingIn}
                  onClick={() => void onResendVerification?.()}
                  className="w-full h-11 rounded-full border border-[#c4c7c5] hover:bg-[#f3f6fc] disabled:opacity-65 text-sm font-medium text-[#1f1f1f] flex items-center justify-center gap-2 transition-colors"
                >
                  <Mail className="w-4 h-4" />
                  <span>{t(lang, 'যাচাইকরণ ইমেইল আবার পাঠান', 'Resend Verification Email')}</span>
                </button>
                <button
                  type="button"
                  onClick={onSignOut}
                  className="w-full h-10 rounded-full hover:bg-[#f3f6fc] text-xs font-medium text-[#5f6368] flex items-center justify-center gap-1.5 transition-colors"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>{t(lang, 'সাইন আউট করুন', 'Sign out')}</span>
                </button>
              </div>
            </div>
          )}

          {accessState === 'unauthorized' && (
            <div className="space-y-5 text-center">
              <div className="w-12 h-12 rounded-2xl bg-[#f9dedc] text-[#b3261e] flex items-center justify-center mx-auto">
                <ShieldAlert className="w-6 h-6" />
              </div>
              <div className="space-y-2">
                <h1 className="text-[20px] font-semibold text-[#1f1f1f]">
                  {t(lang, 'অ্যাক্সেস অনুমোদিত নয়', 'Account Not Authorized')}
                </h1>
                <p className="text-sm text-[#444746] leading-relaxed">
                  {t(
                    lang,
                    `${user?.email || ''} ইমেইলটির জন্য কোনো ই-কমার্স অ্যাডমিন অ্যাকাউন্ট তৈরি করা হয়নি। সুপার অ্যাডমিনের (${BOOTSTRAPPED_SUPER_ADMIN_EMAIL}) সাথে যোগাযোগ করে আপনার অ্যাকাউন্টটি চালু করে নিন।`,
                    `No e-commerce admin account has been created for ${user?.email || ''}. Please contact the Super Admin (${BOOTSTRAPPED_SUPER_ADMIN_EMAIL}) to provision access for your email.`
                  )}
                </p>
              </div>
              {cloudError && (
                <div className="px-4 py-3 rounded-2xl bg-[#fef7e0] text-[#b06000] text-xs text-left">
                  {cloudError}
                </div>
              )}
              <button
                type="button"
                onClick={onSignOut}
                className="w-full h-11 rounded-full border border-[#c4c7c5] hover:bg-[#f3f6fc] text-sm font-medium text-[#1f1f1f] flex items-center justify-center gap-2 transition-colors"
              >
                <LogOut className="w-4 h-4" />
                {t(lang, 'সাইন আউট করুন', 'Sign out')}
              </button>
            </div>
          )}

          {accessState === 'suspended' && (
            <div className="space-y-5 text-center">
              <div className="w-12 h-12 rounded-2xl bg-[#fef7e0] text-[#b06000] flex items-center justify-center mx-auto">
                <ShieldAlert className="w-6 h-6" />
              </div>
              <div className="space-y-2">
                <h1 className="text-[20px] font-semibold text-[#1f1f1f]">
                  {t(lang, 'অ্যাকাউন্ট স্থগিত করা হয়েছে', 'Account Suspended')}
                </h1>
                <p className="text-sm text-[#444746] leading-relaxed">
                  {t(
                    lang,
                    `${activeAdminRecord?.businessName || user?.email || ''} শপের অ্যাক্সেস বর্তমানে স্থগিত আছে। পুনরায় চালু করতে সুপার অ্যাডমিনের (${BOOTSTRAPPED_SUPER_ADMIN_EMAIL}) সাথে যোগাযোগ করুন।`,
                    `Access for ${activeAdminRecord?.businessName || user?.email || ''} is currently suspended. Contact the Super Admin (${BOOTSTRAPPED_SUPER_ADMIN_EMAIL}) to reactivate.`
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={onSignOut}
                className="w-full h-11 rounded-full border border-[#c4c7c5] hover:bg-[#f3f6fc] text-sm font-medium text-[#1f1f1f] flex items-center justify-center gap-2 transition-colors"
              >
                <LogOut className="w-4 h-4" />
                {t(lang, 'সাইন আউট করুন', 'Sign out')}
              </button>
            </div>
          )}
        </div>

        <div className="mt-5 flex justify-center">
          <div
            className="inline-flex items-center p-0.5 rounded-full bg-white/80 border border-[#e0e3e7]"
            role="group"
            aria-label="Language toggle"
          >
            <button
              type="button"
              onClick={() => {
                setLocalError(null);
                onToggleLang('bn');
              }}
              className={`px-3 py-1 rounded-full text-xs font-medium transition-colors ${
                lang === 'bn' ? 'bg-[#eef2f8] text-[#0b57d0]' : 'text-[#5f6368] hover:text-[#1f1f1f]'
              }`}
            >
              বাংলা
            </button>
            <button
              type="button"
              onClick={() => {
                setLocalError(null);
                onToggleLang('en');
              }}
              className={`px-3 py-1 rounded-full text-xs font-medium transition-colors ${
                lang === 'en' ? 'bg-[#eef2f8] text-[#0b57d0]' : 'text-[#5f6368] hover:text-[#1f1f1f]'
              }`}
            >
              EN
            </button>
          </div>
        </div>
      </main>
    </div>
  );
}
