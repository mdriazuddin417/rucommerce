import { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Globe,
  KeyRound,
  MessageSquare,
  Plus,
  RefreshCw,
  Send,
  Sparkles,
  X,
} from 'lucide-react';
import type { LanguageCode, WorkspaceProfile } from '../types';
import { t } from '../lib/i18n';
import {
  addAllowedDomain,
  buildWidgetEmbedSnippet,
  getPlanDomainLimit,
  parseAllowedDomains,
  removeAllowedDomain,
  sanitizeHexColor,
} from '../utils/integrationsConfig';
import { generateWidgetKey } from '../utils/productApi';

const COLOR_SWATCHES = ['#0b57d0', '#146c2e', '#b3261e', '#6d28d9', '#ea580c', '#0f172a'];

interface WidgetCustomizerSectionProps {
  lang: LanguageCode;
  workspace: WorkspaceProfile;
  widgetKey: string;
  allowedDomain: string;
  onAllowedDomainChange: (next: string) => void;
  onUpdateWorkspace: (patch: Partial<WorkspaceProfile>) => Promise<void>;
  onSyncCatalog: (nextKey?: string, nextAllowedDomain?: string) => Promise<void>;
  onOpenPreviewModal: () => void;
  onNotice: (msg: string) => void;
}

export function WidgetCustomizerSection({
  lang,
  workspace,
  widgetKey,
  allowedDomain,
  onAllowedDomainChange,
  onUpdateWorkspace,
  onSyncCatalog,
  onOpenPreviewModal,
  onNotice,
}: WidgetCustomizerSectionProps) {
  const [domainDraft, setDomainDraft] = useState('');
  const [domainError, setDomainError] = useState<string | null>(null);
  const [confirmRotate, setConfirmRotate] = useState(false);
  const [saving, setSaving] = useState(false);
  const [copiedScript, setCopiedScript] = useState(false);

  const [color, setColor] = useState(sanitizeHexColor(workspace.widgetPrimaryColor, '#0b57d0'));
  const [position, setPosition] = useState<'bottom-right' | 'bottom-left'>(
    workspace.widgetPosition === 'bottom-left' ? 'bottom-left' : 'bottom-right'
  );
  const [offset, setOffset] = useState<number>(workspace.widgetOffset ?? 20);
  const [greeting, setGreeting] = useState(
    workspace.widgetGreeting ||
      t(
        lang,
        'হ্যালো! যেকোনো প্রোডাক্টের দাম, সাইজ বা স্টক জানতে লিখুন।',
        'Hello! Ask me about price, stock, or sizes for any product.'
      )
  );
  const [logoUrl, setLogoUrl] = useState(workspace.widgetLogoUrl || '');
  const [prompts, setPrompts] = useState(
    workspace.widgetPrompts ||
      t(lang, 'দাম কত?,ডেলিভারি চার্জ?,স্টক আছে কি?', 'Price?,Delivery fee?,In stock?')
  );
  const [autoContext, setAutoContext] = useState(workspace.widgetAutoContext !== false);

  const domains = useMemo(() => parseAllowedDomains(allowedDomain), [allowedDomain]);
  const domainLimit = getPlanDomainLimit(workspace.subscriptionPlan);
  const promptList = useMemo(
    () =>
      prompts
        .split(',')
        .map((p) => p.trim())
        .filter(Boolean)
        .slice(0, 4),
    [prompts]
  );

  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'https://your-aipraktor-app.run.app';

  const embedSnippet = useMemo(
    () =>
      buildWidgetEmbedSnippet({
        origin,
        widgetKey,
        title: workspace.businessName,
        color,
        position,
        offset,
        greeting,
        logoUrl,
        prompts,
        autoContext,
      }),
    [origin, widgetKey, workspace.businessName, color, position, offset, greeting, logoUrl, prompts, autoContext]
  );

  const handleCopyScript = async () => {
    try {
      await navigator.clipboard.writeText(embedSnippet);
      setCopiedScript(true);
      setTimeout(() => setCopiedScript(false), 2000);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleAddDomain = async () => {
    setDomainError(null);
    const res = addAllowedDomain(allowedDomain, domainDraft, workspace.subscriptionPlan);
    if (!res.ok) {
      if (res.error === 'invalid') {
        setDomainError(t(lang, 'সঠিক ডোমেইন লিখুন (যেমন: myshop.com)।', 'Enter a valid domain (e.g. myshop.com).'));
      } else if (res.error === 'duplicate') {
        setDomainError(t(lang, 'এই ডোমেইনটি ইতিমধ্যে যুক্ত আছে।', 'This domain is already added.'));
      } else {
        setDomainError(
          t(
            lang,
            `আপনার বর্তমান প্ল্যানে সর্বোচ্চ ${domainLimit}টি ডোমেইন যুক্ত করা যাবে।`,
            `Your current plan allows up to ${domainLimit} domain(s). Upgrade for more.`
          )
        );
      }
      return;
    }
    onAllowedDomainChange(res.serialized);
    setDomainDraft('');
    await onUpdateWorkspace({ allowedDomain: res.serialized });
    await onSyncCatalog(widgetKey, res.serialized);
    onNotice(t(lang, 'অনুমোদিত ডোমেইন যুক্ত ও সিঙ্ক হয়েছে।', 'Allowed domain added and synced.'));
  };

  const handleRemoveDomain = async (dom: string) => {
    const res = removeAllowedDomain(allowedDomain, dom);
    onAllowedDomainChange(res.serialized);
    await onUpdateWorkspace({ allowedDomain: res.serialized });
    await onSyncCatalog(widgetKey, res.serialized);
  };

  const handleRotateKey = async () => {
    setSaving(true);
    try {
      const nextKey = generateWidgetKey();
      await onUpdateWorkspace({ widgetKey: nextKey });
      await onSyncCatalog(nextKey, allowedDomain);
      setConfirmRotate(false);
      onNotice(
        t(
          lang,
          'নতুন Widget Key তৈরি হয়েছে! আপনার ওয়েবসাইটের এম্বেড কোডটি আপডেট করুন।',
          'New Widget Key generated! Update the embed script on your storefront.'
        )
      );
    } finally {
      setSaving(false);
    }
  };

  const handleSaveBranding = async () => {
    setSaving(true);
    try {
      await onUpdateWorkspace({
        widgetKey,
        allowedDomain: allowedDomain.trim(),
        widgetPrimaryColor: sanitizeHexColor(color),
        widgetPosition: position,
        widgetOffset: Math.max(8, Math.min(120, Math.round(Number(offset) || 20))),
        widgetGreeting: greeting.trim().slice(0, 300),
        widgetLogoUrl: logoUrl.trim().slice(0, 500),
        widgetPrompts: prompts.trim().slice(0, 300),
        widgetAutoContext: autoContext,
      });
      await onSyncCatalog(widgetKey, allowedDomain);
      onNotice(
        t(
          lang,
          'উইজেট ডিজাইন, ব্র্যান্ডিং ও ক্যাটালগ লাইভ সিঙ্ক হয়েছে!',
          'Widget branding, design, and catalog synced live!'
        )
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="bg-white rounded-3xl border border-[#e0e3e7] p-5 sm:p-6 space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-[18px] font-semibold text-[#1f1f1f] flex items-center gap-2">
            <Globe className="w-4 h-4 text-[#0b57d0] shrink-0" />
            {t(lang, 'ওয়েবসাইটে AI চ্যাট উইজেট ও ব্র্যান্ডিং কাস্টমাইজার', 'Website AI Chat Widget & Branding Studio')}
          </h3>
          <p className="text-xs text-[#444746] mt-0.5">
            {t(
              lang,
              'রঙ, অবস্থান, লোগো, কুইক প্রম্পট ও একাধিক ডোমেইন সেট করে নিচের কোডটি আপনার ওয়েবসাইটের </body>-এর আগে বসান।',
              'Customize colors, position, logo, quick prompts, multi-domain whitelist, and auto page-context detection.'
            )}
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenPreviewModal}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-[#0b57d0] text-white text-xs font-medium hover:bg-[#0842a0] whitespace-nowrap shrink-0"
        >
          <MessageSquare className="w-4 h-4" />
          {t(lang, 'লাইভ উইজেট টেস্ট করুন', 'Test Live Widget')}
        </button>
      </div>

      {/* Widget Key & Rotation + Multi-Domain Manager */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="p-4 rounded-2xl bg-[#f8faff] border border-[#d3e3fd] space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[#041e49] inline-flex items-center gap-1.5">
              <KeyRound className="w-3.5 h-3.5 text-[#0b57d0]" />
              {t(lang, 'Shop Widget Key ও নিরাপত্তা', 'Shop Widget Key & Security')}
            </span>
            {!confirmRotate ? (
              <button
                type="button"
                onClick={() => setConfirmRotate(true)}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-[#b3261e] hover:underline"
              >
                <RefreshCw className="w-3 h-3" />
                {t(lang, 'কী রোটেট করুন', 'Rotate Key')}
              </button>
            ) : (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleRotateKey()}
                  className="px-2.5 py-0.5 rounded-full bg-[#b3261e] text-white text-[11px] font-medium"
                >
                  {t(lang, 'নিশ্চিত', 'Confirm')}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmRotate(false)}
                  className="px-2 py-0.5 rounded-full bg-white border border-[#c4c7c5] text-[11px]"
                >
                  {t(lang, 'না', 'Cancel')}
                </button>
              </div>
            )}
          </div>
          <input
            readOnly
            value={widgetKey}
            aria-label="Shop Widget Key"
            className="w-full px-3.5 py-2 rounded-xl bg-white border border-[#c2d7fa] text-xs font-mono text-[#1f1f1f]"
          />
          <p className="text-[11px] text-[#5f6368]">
            {t(
              lang,
              'কী পরিবর্তন করলে পুরোনো এম্বেড স্ক্রিপ্ট কাজ করবে না — তাই আপডেটের পর নতুন কোড কপি করে বসান।',
              'Rotating replaces the active key immediately. Paste the updated embed script after rotating.'
            )}
          </p>
        </div>

        <div className="p-4 rounded-2xl bg-[#f8f9fa] border border-[#e0e3e7] space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[#1f1f1f]">
              {t(lang, 'অনুমোদিত ডোমেইন তালিকা', 'Allowed Storefront Domains')}
            </span>
            <span className="text-[11px] font-mono tabular-nums text-[#5f6368]">
              {domains.length}/{Number.isFinite(domainLimit) ? domainLimit : '∞'}
            </span>
          </div>
          <div className="flex gap-2">
            <input
              value={domainDraft}
              onChange={(e) => {
                setDomainDraft(e.target.value);
                if (domainError) setDomainError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void handleAddDomain();
                }
              }}
              placeholder="myshop.com"
              className="flex-1 min-w-0 px-3 py-1.5 rounded-xl bg-white border border-[#c4c7c5] text-xs font-mono focus:outline-none focus:border-[#0b57d0]"
            />
            <button
              type="button"
              onClick={() => void handleAddDomain()}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#0b57d0] text-white text-xs font-medium hover:bg-[#0842a0] shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              {t(lang, 'যোগ', 'Add')}
            </button>
          </div>
          {domainError && <p className="text-[11px] text-[#b3261e]">{domainError}</p>}
          <div className="flex flex-wrap gap-1.5 min-h-[24px]">
            {domains.length === 0 ? (
              <span className="text-[11px] text-[#5f6368]">
                {t(lang, 'সব ডোমেইনের জন্য উন্মুক্ত (নিরাপত্তার জন্য আপনার শপ ডোমেইন যোগ করুন)।', 'Open to any domain until you add your storefront host(s).')}
              </span>
            ) : (
              domains.map((dom) => (
                <span
                  key={dom}
                  className="inline-flex items-center gap-1 pl-2.5 pr-1.5 py-0.5 rounded-lg bg-white border border-[#c4c7c5] text-[11px] font-mono text-[#1f1f1f]"
                >
                  {dom.replace(/^https?:\/\//, '')}
                  <button
                    type="button"
                    onClick={() => void handleRemoveDomain(dom)}
                    aria-label={`Remove ${dom}`}
                    className="p-0.5 rounded hover:bg-[#fee4e2] text-[#5f6368] hover:text-[#b3261e]"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Branding Customizer Controls + Live Side-by-Side Preview */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-7 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <span className="block text-xs font-medium text-[#444746]">
                {t(lang, 'ব্র্যান্ড কালার', 'Primary Brand Color')}
              </span>
              <div className="flex flex-wrap items-center gap-2">
                {COLOR_SWATCHES.map((swatch) => (
                  <button
                    key={swatch}
                    type="button"
                    aria-label={`Pick color ${swatch}`}
                    onClick={() => setColor(swatch)}
                    className={`w-7 h-7 rounded-full border-2 transition-transform ${
                      color.toLowerCase() === swatch ? 'border-[#1f1f1f] scale-110' : 'border-transparent'
                    }`}
                    style={{ backgroundColor: swatch }}
                  />
                ))}
                <input
                  type="color"
                  aria-label="Custom widget color"
                  value={sanitizeHexColor(color)}
                  onChange={(e) => setColor(e.target.value)}
                  className="w-8 h-8 rounded-lg border border-[#c4c7c5] cursor-pointer p-0.5 bg-white"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <label className="block space-y-1">
                <span className="text-xs font-medium text-[#444746]">
                  {t(lang, 'অবস্থান', 'Position')}
                </span>
                <select
                  value={position}
                  onChange={(e) => setPosition(e.target.value as 'bottom-right' | 'bottom-left')}
                  className="w-full h-9 px-2.5 rounded-xl border border-[#c4c7c5] bg-white text-xs"
                >
                  <option value="bottom-right">{t(lang, 'ডান নিচে', 'Bottom Right')}</option>
                  <option value="bottom-left">{t(lang, 'বাম নিচে', 'Bottom Left')}</option>
                </select>
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium text-[#444746]">
                  {t(lang, 'অফসেট (px)', 'Offset (px)')}
                </span>
                <input
                  type="number"
                  min={8}
                  max={120}
                  value={offset}
                  onChange={(e) => setOffset(Number(e.target.value) || 20)}
                  className="w-full h-9 px-2.5 rounded-xl border border-[#c4c7c5] bg-white text-xs font-mono tabular-nums"
                />
              </label>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-[#444746]">
                {t(lang, 'শপ লোগো URL (ঐচ্ছিক)', 'Shop Logo URL (Optional)')}
              </span>
              <input
                value={logoUrl}
                onChange={(e) => setLogoUrl(e.target.value)}
                placeholder="https://myshop.com/logo.png"
                className="w-full px-3 py-2 rounded-xl border border-[#c4c7c5] text-xs font-mono focus:outline-none focus:border-[#0b57d0]"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-[#444746]">
                {t(lang, 'কুইক প্রম্পট (কমা দিয়ে আলাদা)', 'Quick Prompt Suggestions')}
              </span>
              <input
                value={prompts}
                onChange={(e) => setPrompts(e.target.value)}
                placeholder="Price?, Delivery?, Size chart?"
                className="w-full px-3 py-2 rounded-xl border border-[#c4c7c5] text-xs focus:outline-none focus:border-[#0b57d0]"
              />
            </label>
          </div>

          <label className="block space-y-1">
            <span className="text-xs font-medium text-[#444746]">
              {t(lang, 'ওয়েলকাম মেসেজ', 'Welcome Greeting Message')}
            </span>
            <input
              value={greeting}
              onChange={(e) => setGreeting(e.target.value)}
              maxLength={240}
              className="w-full px-3.5 py-2 rounded-xl border border-[#c4c7c5] text-xs focus:outline-none focus:border-[#0b57d0]"
            />
          </label>

          <label className="flex items-start gap-2.5 p-3 rounded-2xl bg-[#f3f6fc] border border-[#e0e3e7] cursor-pointer">
            <input
              type="checkbox"
              checked={autoContext}
              onChange={(e) => setAutoContext(e.target.checked)}
              className="mt-0.5 w-4 h-4 accent-[#0b57d0]"
            />
            <div className="text-xs">
              <p className="font-semibold text-[#1f1f1f]">
                {t(lang, 'পেজ-ভিত্তিক প্রোডাক্ট কনটেক্সট ডিটেকশন', 'Auto Page-Based Product Context Detection')}
              </p>
              <p className="text-[#444746] mt-0.5">
                {t(
                  lang,
                  'কাস্টমার যে প্রোডাক্ট পেজে আছে, চ্যাট উইজেট স্বয়ংক্রিয়ভাবে সেই প্রোডাক্ট চিনে দাম ও স্টক বলবে।',
                  'Automatically detects the active product page title & URL so visitors get instant item-specific answers.'
                )}
              </p>
            </div>
          </label>

          <div className="flex justify-end">
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSaveBranding()}
              className="px-5 py-2 rounded-full bg-[#0b57d0] hover:bg-[#0842a0] text-white text-xs font-medium disabled:opacity-60"
            >
              {saving
                ? t(lang, 'সেভ হচ্ছে...', 'Saving...')
                : t(lang, 'উইজেট ডিজাইন ও সিঙ্ক সেভ করুন', 'Save Branding & Sync')}
            </button>
          </div>
        </div>

        {/* Live Visual Preview */}
        <div className="lg:col-span-5 rounded-2xl border border-[#e0e3e7] bg-[#f4f6fa] p-4 space-y-3">
          <div className="flex items-center justify-between text-[11px] font-semibold text-[#5f6368]">
            <span className="inline-flex items-center gap-1">
              <Sparkles className="w-3.5 h-3.5 text-[#0b57d0]" />
              {t(lang, 'লাইভ উইজেট প্রিভিউ', 'Live Widget Preview')}
            </span>
            <span className="font-mono">{position} · {offset}px</span>
          </div>

          <div className={`flex flex-col ${position === 'bottom-left' ? 'items-start' : 'items-end'} gap-2.5`}>
            <div className="w-full max-w-[300px] bg-white rounded-2xl border border-[#e0e3e7] shadow-md overflow-hidden">
              <div
                className="px-3.5 py-2.5 text-white flex items-center gap-2.5"
                style={{ backgroundColor: sanitizeHexColor(color) }}
              >
                {logoUrl && /^https?:\/\//i.test(logoUrl.trim()) ? (
                  <img
                    src={logoUrl.trim()}
                    alt={workspace.businessName}
                    className="w-7 h-7 rounded-full object-cover bg-white shrink-0"
                  />
                ) : (
                  <img
                    src="/favicon.ico"
                    alt="RUcommerce"
                    className="w-7 h-7 rounded-full object-contain bg-white p-0.5 shrink-0"
                  />
                )}
                <div className="min-w-0">
                  <p className="text-xs font-semibold truncate">{workspace.businessName}</p>
                  <p className="text-[10px] opacity-90">AI Shopping Assistant</p>
                </div>
              </div>
              <div className="p-3 bg-[#f8f9fa] space-y-2">
                <div className="bg-white border border-[#e0e3e7] rounded-xl rounded-tl-sm px-3 py-2 text-[11px] text-[#1f1f1f] leading-relaxed">
                  {greeting || 'Hello!'}
                </div>
                {promptList.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {promptList.map((p) => (
                      <span
                        key={p}
                        className="px-2 py-0.5 rounded-full bg-[#e8f0fe] text-[#041e49] text-[10px] font-medium"
                      >
                        {p}
                      </span>
                    ))}
                  </div>
                )}
              </div>
              <div className="p-2 border-t border-[#e0e3e7] bg-white flex items-center gap-1.5">
                <span className="flex-1 text-[10px] text-[#9aa0a6] px-2.5 py-1.5 rounded-full border border-[#e0e3e7]">
                  {t(lang, 'বাংলা বা English-এ লিখুন...', 'Type a message...')}
                </span>
                <span
                  className="w-7 h-7 rounded-full flex items-center justify-center text-white shrink-0"
                  style={{ backgroundColor: sanitizeHexColor(color) }}
                >
                  <Send className="w-3 h-3" />
                </span>
              </div>
            </div>

            <div
              className="inline-flex items-center gap-2 px-4 py-2 rounded-full text-white text-xs font-semibold shadow-md"
              style={{ backgroundColor: sanitizeHexColor(color) }}
            >
              <MessageSquare className="w-3.5 h-3.5" />
              Chat with AI
            </div>
          </div>
        </div>
      </div>

      {/* Fixed Embed Snippet Box — Dedicated Header Bar (Zero Overlap!) */}
      <div className="rounded-2xl overflow-hidden border border-[#2b2d30] bg-[#16181d]">
        <div className="px-4 py-2.5 bg-[#20232a] border-b border-[#2f333c] flex items-center justify-between gap-2">
          <span className="text-[11px] font-mono text-[#c4c7c5] truncate">
            {t(lang, 'এম্বেড স্ক্রিপ্ট (</body>-এর আগে বসান)', 'Embed Script (paste before </body>)')}
          </span>
          <button
            type="button"
            onClick={() => void handleCopyScript()}
            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/15 hover:bg-white/25 text-white text-xs font-medium whitespace-nowrap shrink-0"
          >
            {copiedScript ? <Check className="w-3.5 h-3.5 text-[#81c995]" /> : <Copy className="w-3.5 h-3.5" />}
            {copiedScript ? t(lang, 'কপি হয়েছে', 'Copied') : t(lang, 'কোড কপি করুন', 'Copy Script')}
          </button>
        </div>
        <pre className="p-4 text-[#e8f0fe] text-xs font-mono overflow-x-auto leading-relaxed whitespace-pre-wrap break-all">
          {embedSnippet}
        </pre>
      </div>
    </section>
  );
}
