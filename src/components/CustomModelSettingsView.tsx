import React, { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Key,
  Lock,
  Save,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { t } from '../lib/i18n';
import type { LanguageCode, MerchantAdmin, WorkspaceProfile } from '../types';

interface CustomModelSettingsViewProps {
  lang: LanguageCode;
  workspace: WorkspaceProfile;
  activeAdminRecord: MerchantAdmin | null;
  onUpdateWorkspace: (patch: Partial<WorkspaceProfile>) => Promise<void>;
}

export function CustomModelSettingsView({
  lang,
  workspace,
  activeAdminRecord,
  onUpdateWorkspace,
}: CustomModelSettingsViewProps) {
  const isAllowed = Boolean(activeAdminRecord?.customModelKeyAllowed);
  const [enabled, setEnabled] = useState<boolean>(Boolean(workspace.customModelKeyEnabled && isAllowed));
  const [apiKey, setApiKey] = useState(workspace.customModelApiKey || '');
  const [provider, setProvider] = useState<'gemini' | 'openai' | 'anthropic' | 'custom_endpoint'>(
    workspace.customModelProvider || 'gemini'
  );
  const [endpoint, setEndpoint] = useState(workspace.customModelEndpoint || '');
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [error, setError] = useState('');

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAllowed) {
      setError(
        t(
          lang,
          'সুপার অ্যাডমিন এখনও এই শপের জন্য কাস্টম AI মডেল ব্যবহারের অনুমতি (Permission) দেননি। অনুগ্রহ করে সুপার অ্যাডমিনের সাথে যোগাযোগ করুন।',
          'Super admin has not granted permission for custom AI model usage on this shop yet. Please request approval from super admin.'
        )
      );
      return;
    }
    setSaving(true);
    setError('');
    try {
      await onUpdateWorkspace({
        customModelKeyEnabled: enabled,
        customModelApiKey: apiKey.trim(),
        customModelProvider: provider,
        customModelEndpoint: endpoint.trim(),
      });
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 2500);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div className="bg-white border border-[#e0e3e7] rounded-3xl p-6 sm:p-8 space-y-6">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="w-12 h-12 rounded-2xl bg-[#d3e3fd] text-[#0b57d0] flex items-center justify-center shrink-0">
              <Key className="w-6 h-6" />
            </span>
            <div className="space-y-1">
              <h2 className="text-lg sm:text-xl font-semibold text-[#1f1f1f]">
                {t(lang, 'কাস্টম AI মডেল ও API কী সেটিংস', 'Custom AI Model & API Key Settings')}
              </h2>
              <p className="text-xs sm:text-sm text-[#5f6368]">
                {t(
                  lang,
                  'আপনার নিজের বা অন্য প্রোভাইডারের AI মডেল কি (Gemini, OpenAI, Anthropic) যুক্ত করে সমস্ত অটো-রিপ্লাই ও এআই ফিচার পরিচালনা করুন।',
                  'Connect your own custom AI model subscription key (Gemini, OpenAI, Anthropic, or custom endpoint) to power all automated customer replies and AI workflows.'
                )}
              </p>
            </div>
          </div>

          <span
            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold shrink-0 ${
              isAllowed ? 'bg-[#e6f4ea] text-[#137333]' : 'bg-[#fef7e0] text-[#b06000]'
            }`}
          >
            {isAllowed ? <ShieldCheck className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
            {isAllowed
              ? t(lang, 'সুপার অ্যাডমিন অনুমোদিত', 'Super Admin Approved')
              : t(lang, 'অনুমতি অপেক্ষমাণ', 'Approval Required')}
          </span>
        </div>

        {!isAllowed && (
          <div className="p-4 rounded-2xl bg-[#fef7e0] border border-[#f6c85f] text-xs text-[#693a00] flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#b06000]" />
            <div className="space-y-1">
              <p className="font-semibold">
                {t(lang, 'কাস্টম মডেল ব্যবহারের জন্য সুপার অ্যাডমিনের অনুমতি প্রয়োজন', 'Super Admin Permission Required')}
              </p>
              <p>
                {t(
                  lang,
                  'সুপার অ্যাডমিন প্যানেলে গিয়ে আপনার শপের জন্য "Allow Custom AI Model Key" অপশনটি চালু করলে এখানে আপনি নিজের কী সেট করতে পারবেন।',
                  'In the Super Admin control panel, your shop must have "Allow Custom AI Model Key" enabled before custom keys can be saved and activated here.'
                )}
              </p>
            </div>
          </div>
        )}

        <form onSubmit={handleSave} className="space-y-5">
          <div className="flex items-center justify-between p-4 rounded-2xl bg-[#f8f9fa] border border-[#e0e3e7]">
            <div className="space-y-0.5">
              <label className="text-xs font-semibold text-[#1f1f1f]">
                {t(lang, 'কাস্টম AI কি ব্যবহার সক্রিয় করুন', 'Enable Custom AI Model Key')}
              </label>
              <p className="text-[11px] text-[#5f6368]">
                {t(
                  lang,
                  'সক্রিয় করলে ডিফল্ট সিস্টেম ক্রেডিটের বদলে আপনার নিজস্ব কি ব্যবহার করে এআই কল প্রসেস হবে।',
                  'When enabled, automated replies route through your custom API key instead of platform quota.'
                )}
              </p>
            </div>
            <input
              type="checkbox"
              checked={enabled}
              disabled={!isAllowed}
              onChange={(e) => setEnabled(e.target.checked)}
              className="w-5 h-5 rounded border-[#c4c7c5] text-[#0b57d0] focus:ring-[#0b57d0] cursor-pointer disabled:opacity-50"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[#444746]">
              {t(lang, 'AI মডেল প্রোভাইডার', 'AI Model Provider')}
            </label>
            <select
              value={provider}
              disabled={!isAllowed}
              onChange={(e) => setProvider(e.target.value as typeof provider)}
              className="w-full h-11 px-4 rounded-xl border border-[#c4c7c5] bg-white text-sm text-[#1f1f1f] focus:outline-none focus:ring-2 focus:ring-[#0b57d0] disabled:opacity-50"
            >
              <option value="gemini">Google Gemini API (Gemini Flash / Pro)</option>
              <option value="openai">OpenAI (GPT-4o / GPT-4 Turbo)</option>
              <option value="anthropic">Anthropic (Claude 3.5 Sonnet)</option>
              <option value="custom_endpoint">Custom OpenAI-Compatible API Endpoint</option>
            </select>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[#444746]">
              {t(lang, 'API সিক্রেট কি (Secret API Key)', 'API Secret Key')}
            </label>
            <input
              type="password"
              value={apiKey}
              disabled={!isAllowed}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder="sk-proj-... or AIzaSy..."
              className="w-full h-11 px-4 rounded-xl border border-[#c4c7c5] bg-white text-sm font-mono text-[#1f1f1f] focus:outline-none focus:ring-2 focus:ring-[#0b57d0] disabled:opacity-50"
            />
          </div>

          {provider === 'custom_endpoint' && (
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[#444746]">
                {t(lang, 'কাস্টম API এন্ডপয়েন্ট URL', 'Custom API Endpoint URL')}
              </label>
              <input
                type="url"
                value={endpoint}
                disabled={!isAllowed}
                onChange={(e) => setEndpoint(e.target.value)}
                placeholder="https://api.yourcustomproxy.com/v1/chat/completions"
                className="w-full h-11 px-4 rounded-xl border border-[#c4c7c5] bg-white text-sm font-mono text-[#1f1f1f] focus:outline-none focus:ring-2 focus:ring-[#0b57d0] disabled:opacity-50"
              />
            </div>
          )}

          {error && (
            <div className="px-4 py-3 rounded-2xl bg-[#fce8e6] border border-[#f6aea9] text-xs text-[#c5221f] flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {savedNotice && (
            <div className="px-4 py-3 rounded-2xl bg-[#e6f4ea] border border-[#b7e1cd] text-xs text-[#137333] flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{t(lang, 'কাস্টম AI সেটিংস সফলভাবে সংরক্ষিত হয়েছে।', 'Custom AI model settings saved successfully.')}</span>
            </div>
          )}

          <div className="pt-3 flex justify-end">
            <button
              type="submit"
              disabled={saving || !isAllowed}
              className="inline-flex items-center gap-2 px-6 py-2.5 rounded-full bg-[#0b57d0] text-white text-sm font-medium hover:bg-[#0842a0] disabled:opacity-50 transition-colors cursor-pointer"
            >
              {saving ? <Sparkles className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              {t(lang, 'সেটিংস সংরক্ষণ করুন', 'Save Custom Model Settings')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
