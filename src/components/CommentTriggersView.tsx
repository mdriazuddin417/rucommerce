import React, { useState } from 'react';
import {
  CheckCircle2,
  MessageSquareQuote,
  Play,
  Plus,
  Trash2,
} from 'lucide-react';
import type { CommentTrigger, LanguageCode, Product, WorkspaceProfile } from '../types';
import { t } from '../lib/i18n';
import { apiFetch } from '../lib/apiClient';
import { formatTaka } from '../utils/commerce';
import { matchCommentTrigger } from '../utils/adminServices';

interface CommentTriggersViewProps {
  lang: LanguageCode;
  workspace: WorkspaceProfile;
  products: Product[];
  triggers: CommentTrigger[];
  onSaveTrigger: (
    input: Omit<CommentTrigger, 'id' | 'ownerId' | 'hitCount' | 'createdAt' | 'updatedAt'> & {
      id?: string;
      hitCount?: number;
    }
  ) => Promise<CommentTrigger>;
  onDeleteTrigger: (triggerId: string) => Promise<void>;
}

const DEFAULT_TEMPLATE =
  'আসসালামু আলাইকুম! {productName} এর দাম মাত্র ৳{price} (স্টকে আছে {stock}টি)। সরাসরি অর্ডার লিংক: {checkoutLink}';

export function CommentTriggersView({
  lang,
  workspace,
  products,
  triggers,
  onSaveTrigger,
  onDeleteTrigger,
}: CommentTriggersViewProps) {
  const [postId, setPostId] = useState('*');
  const [keywords, setKeywords] = useState('price, pp, দাম, order');
  const [productId, setProductId] = useState(products[0]?.id || '');
  const [dmTemplate, setDmTemplate] = useState(DEFAULT_TEMPLATE);
  const [checkoutUrl, setCheckoutUrl] = useState('');
  const [active, setActive] = useState(true);
  const [saving, setSaving] = useState(false);

  // Simulator state
  const [simPostId, setSimPostId] = useState('*');
  const [simCommentText, setSimCommentText] = useState('Vaiya ei saree tar price koto? pp please');
  const [simBusy, setSimBusy] = useState(false);
  const [simResult, setSimResult] = useState<{
    matched: boolean;
    matchedKeyword?: string;
    dmReplyText: string;
    checkoutLink: string;
    productName?: string;
  } | null>(null);

  const selectedProduct = products.find((p) => p.id === productId) || products[0];

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!keywords.trim() || !selectedProduct) return;
    setSaving(true);
    try {
      await onSaveTrigger({
        postId: postId.trim() || '*',
        keywords: keywords.trim(),
        productId: selectedProduct.id,
        productName: selectedProduct.name,
        dmTemplate: dmTemplate.trim() || DEFAULT_TEMPLATE,
        checkoutUrl: checkoutUrl.trim(),
        active,
      });
      setPostId('*');
      setCheckoutUrl('');
    } finally {
      setSaving(false);
    }
  };

  const handleRunSimulator = async () => {
    if (!simCommentText.trim() || simBusy) return;
    setSimBusy(true);
    try {
      const resp = await apiFetch('/api/triggers/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          shopKey: workspace.widgetKey || 'apk_dhakacraft_demo01',
          postId: simPostId.trim() || '*',
          text: simCommentText.trim(),
          triggers,
          products,
        }),
      });
      if (resp.ok) {
        const data = await resp.json();
        setSimResult({
          matched: Boolean(data.matched),
          matchedKeyword: data.matchedKeyword,
          dmReplyText: data.dmReplyText || '',
          checkoutLink: data.checkoutLink || '',
          productName:
            data.productName || data.product?.name || data.trigger?.productName || '',
        });
        return;
      }
      // Fallback pure evaluation if server offline
      const localMatch = matchCommentTrigger(
        { text: simCommentText, postId: simPostId },
        triggers,
        products
      );
      setSimResult({
        matched: localMatch.matched,
        matchedKeyword: localMatch.matchedKeyword,
        dmReplyText: localMatch.dmReplyText,
        checkoutLink: localMatch.checkoutLink,
        productName: localMatch.product?.name || localMatch.trigger?.productName,
      });
    } finally {
      setSimBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Create Rule Form */}
        <form
          onSubmit={(e) => void handleCreate(e)}
          className="lg:col-span-5 bg-white border border-[#e0e3e7] rounded-3xl p-6 space-y-4 self-start"
        >
          <div>
            <h2 className="text-base font-semibold text-[#1f1f1f] flex items-center gap-2">
              <MessageSquareQuote className="w-5 h-5 text-[#0b57d0]" />
              {t(lang, 'নতুন কমেন্ট-টু-DM ট্রিগার', 'New Comment-to-DM Rule')}
            </h2>
            <p className="text-xs text-[#5f6368] mt-1">
              {t(
                lang,
                'Facebook বা Instagram পোস্টে নির্দিষ্ট কীওয়ার্ড কমেন্ট করলে কাস্টমারের ইনবক্সে অটোমেটিক প্রোডাক্ট কার্ড ও লিংক যাবে।',
                'Automatically send a product card & checkout DM when customers comment matching keywords on FB/IG posts.'
              )}
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-[#444746]">
                {t(lang, 'পোস্ট ID (* = সব পোস্ট)', 'Post ID (* = All Posts)')}
              </span>
              <input
                value={postId}
                onChange={(e) => setPostId(e.target.value)}
                placeholder="* or FB_POST_102"
                className="w-full px-3.5 py-2 rounded-xl border border-[#c4c7c5] text-sm font-mono"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-medium text-[#444746]">
                {t(lang, 'সংযুক্ত প্রোডাক্ট', 'Linked Product')}
              </span>
              <select
                value={selectedProduct?.id || ''}
                onChange={(e) => setProductId(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl border border-[#c4c7c5] text-sm bg-white"
              >
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({formatTaka(p.price)})
                  </option>
                ))}
              </select>
            </label>
          </div>

          <label className="block space-y-1">
            <span className="text-xs font-medium text-[#444746]">
              {t(lang, 'কীওয়ার্ড (কমা দিয়ে আলাদা করুন)', 'Keywords (comma-separated)')}
            </span>
            <input
              required
              value={keywords}
              onChange={(e) => setKeywords(e.target.value)}
              placeholder="price, pp, দাম, order, link"
              className="w-full px-3.5 py-2 rounded-xl border border-[#c4c7c5] text-sm"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-xs font-medium text-[#444746]">
              {t(lang, 'অটো DM মেসেজ টেমপ্লেট', 'Auto DM Template')}
            </span>
            <textarea
              rows={3}
              value={dmTemplate}
              onChange={(e) => setDmTemplate(e.target.value)}
              className="w-full px-3.5 py-2 rounded-xl border border-[#c4c7c5] text-xs"
            />
            <span className="block text-[11px] font-mono text-[#5f6368]">
              Variables: {'{productName}'}, {'{price}'}, {'{stock}'}, {'{checkoutLink}'}
            </span>
          </label>

          <label className="block space-y-1">
            <span className="text-xs font-medium text-[#444746]">
              {t(lang, 'কাস্টম চেকআউট লিংক (ঐচ্ছিক)', 'Custom Checkout URL (Optional)')}
            </span>
            <input
              value={checkoutUrl}
              onChange={(e) => setCheckoutUrl(e.target.value)}
              placeholder="https://myshop.com/checkout/item"
              className="w-full px-3.5 py-2 rounded-xl border border-[#c4c7c5] text-xs font-mono"
            />
          </label>

          <label className="flex items-center justify-between px-3.5 py-2.5 rounded-2xl bg-[#f3f6fc] text-xs cursor-pointer">
            <span className="font-medium text-[#1f1f1f]">
              {t(lang, 'ট্রিগার সক্রিয় রাখুন', 'Activate trigger immediately')}
            </span>
            <input
              type="checkbox"
              checked={active}
              onChange={(e) => setActive(e.target.checked)}
              className="w-4 h-4 accent-[#0b57d0]"
            />
          </label>

          <button
            type="submit"
            disabled={saving || !selectedProduct}
            className="w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-full bg-[#0b57d0] text-white text-sm font-medium hover:bg-[#0842a0] disabled:opacity-50"
          >
            <Plus className="w-4 h-4" />
            {saving ? t(lang, 'সেভ হচ্ছে...', 'Saving...') : t(lang, 'ট্রিগার যুক্ত করুন', 'Save Comment Trigger')}
          </button>
        </form>

        {/* Right: Active Rules + Live Simulator */}
        <div className="lg:col-span-7 space-y-6">
          {/* Live Comment-to-DM Simulator */}
          <section className="bg-white border border-[#e0e3e7] rounded-3xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-[#1f1f1f]">
                {t(lang, 'লাইভ কমেন্ট-টু-DM সিমুলেটর', 'Live Comment-to-DM Match Tester')}
              </h3>
              <span className="text-xs font-mono text-[#5f6368]">POST /api/triggers/test</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input
                value={simPostId}
                onChange={(e) => setSimPostId(e.target.value)}
                placeholder="Post ID (*)"
                className="px-3.5 py-2 rounded-xl border border-[#c4c7c5] text-sm font-mono"
              />
              <input
                value={simCommentText}
                onChange={(e) => setSimCommentText(e.target.value)}
                placeholder={t(lang, 'টেস্ট কমেন্ট লিখুন...', 'Enter sample Facebook comment...')}
                className="sm:col-span-2 px-3.5 py-2 rounded-xl border border-[#c4c7c5] text-sm"
              />
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                disabled={simBusy || !simCommentText.trim()}
                onClick={() => void handleRunSimulator()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#e8f0fe] text-[#0b57d0] text-xs font-semibold hover:bg-[#d3e3fd] disabled:opacity-50"
              >
                <Play className="w-3.5 h-3.5" />
                {simBusy ? t(lang, 'টেস্ট চলছে...', 'Testing...') : t(lang, 'ম্যাচ টেস্ট করুন', 'Test Comment Match')}
              </button>
            </div>

            {simResult && (
              <div
                className={`p-4 rounded-2xl border text-xs space-y-2 ${
                  simResult.matched
                    ? 'bg-[#e6f4ea] border-[#a8dab5] text-[#072711]'
                    : 'bg-[#f8f9fa] border-[#e0e3e7] text-[#444746]'
                }`}
              >
                <div className="flex items-center justify-between font-semibold">
                  <span className="inline-flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4" />
                    {simResult.matched
                      ? t(
                          lang,
                          `ম্যাচ হয়েছে (${simResult.matchedKeyword}) · প্রোডাক্ট: ${simResult.productName || ''}`,
                          `Matched keyword "${simResult.matchedKeyword}" · Product: ${simResult.productName || ''}`
                        )
                      : t(lang, 'কোনো সক্রিয় ট্রিগার মেলেনি (AI ফ্লো-তে যাবে)', 'No trigger matched (falls back to AI reply)')}
                  </span>
                </div>
                {simResult.matched && (
                  <>
                    <p className="p-3 rounded-xl bg-white/90 text-[#1f1f1f] border border-[#c4eed0]">
                      {simResult.dmReplyText}
                    </p>
                    <p className="font-mono text-[11px] truncate">Checkout: {simResult.checkoutLink}</p>
                  </>
                )}
              </div>
            )}
          </section>

          {/* Triggers List */}
          <section className="bg-white border border-[#e0e3e7] rounded-3xl overflow-hidden">
            <div className="px-6 py-4 border-b border-[#e0e3e7] flex items-center justify-between">
              <h3 className="text-base font-semibold text-[#1f1f1f]">
                {t(lang, 'সক্রিয় কমেন্ট ট্রিগার সমূহ', 'Configured Comment Rules')}
              </h3>
              <span className="text-xs font-mono tabular-nums text-[#5f6368]">{triggers.length}</span>
            </div>

            {triggers.length === 0 ? (
              <div className="p-8 text-center text-sm text-[#5f6368]">
                {t(lang, 'এখনও কোনো কমেন্ট ট্রিগার তৈরি হয়নি।', 'No comment-to-DM triggers configured yet.')}
              </div>
            ) : (
              <div className="divide-y divide-[#eef0f2]">
                {triggers.map((tr) => (
                  <div key={tr.id} className="p-5 flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-semibold text-[#1f1f1f] text-sm">{tr.productName}</span>
                        <span className="text-[#5f6368]">·</span>
                        <span className="font-mono text-[#0b57d0]">Post: {tr.postId}</span>
                        <span className="text-[#5f6368]">·</span>
                        <span className="font-mono tabular-nums text-[#5f6368]">
                          {tr.hitCount} {t(lang, 'হিট', 'hits')}
                        </span>
                      </div>
                      <p className="text-xs text-[#444746]">
                        <strong>{t(lang, 'কীওয়ার্ড:', 'Keywords:')}</strong>{' '}
                        <span className="font-mono">{tr.keywords}</span>
                      </p>
                      <p className="text-xs text-[#5f6368] line-clamp-2">{tr.dmTemplate}</p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => void onSaveTrigger({ ...tr, active: !tr.active })}
                        className={`px-3 py-1 rounded-full text-xs font-medium border ${
                          tr.active
                            ? 'bg-[#e6f4ea] border-[#a8dab5] text-[#146c2e]'
                            : 'bg-[#f8f9fa] border-[#c4c7c5] text-[#5f6368]'
                        }`}
                      >
                        {tr.active ? t(lang, 'সক্রিয়', 'Active') : t(lang, 'বন্ধ', 'Paused')}
                      </button>
                      <button
                        type="button"
                        onClick={() => void onDeleteTrigger(tr.id)}
                        aria-label={`Delete trigger for ${tr.productName}`}
                        className="p-2 rounded-full border border-[#e0e3e7] text-[#5f6368] hover:text-[#b3261e] hover:bg-[#f9dedc]/40"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
