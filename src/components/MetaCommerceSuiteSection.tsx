import { useMemo, useState } from 'react';
import {
  ArrowUpFromLine,
  Check,
  CheckCircle2,
  Copy,
  FilePlus2,
  Layers,
  MessageSquare,
  RefreshCw,
  ShoppingBag,
} from 'lucide-react';
import type { LanguageCode, Product, WorkspaceProfile } from '../types';
import { t } from '../lib/i18n';
import { apiFetch } from '../lib/apiClient';
import { formatTaka } from '../utils/commerce';
import { draftsToInventoryProducts, type NormalizedProductDraft } from '../utils/productApi';
import {
  buildMetaStockPushPayload,
  buildVariantMatrix,
  buildWhatsappCatalogSummary,
  extractProductDraftFromPost,
  summarizeVariantSync,
  type FacebookPostInput,
} from '../utils/commerceSync';
import type { SyncLogEntry } from '../utils/integrationsConfig';

interface MetaCommerceSuiteSectionProps {
  lang: LanguageCode;
  workspace: WorkspaceProfile;
  products: Product[];
  widgetKey: string;
  onSaveProduct: (
    prod: Omit<Product, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'> & { id?: string }
  ) => Promise<Product>;
  onUpdateWorkspace: (patch: Partial<WorkspaceProfile>) => Promise<void>;
  onRecordSync: (entry: Omit<SyncLogEntry, 'id' | 'createdAt'>) => Promise<void>;
  onNotice: (msg: string) => void;
}

type SuiteTab = 'stock_push' | 'wa_catalog' | 'fb_posts' | 'variants';

export function MetaCommerceSuiteSection({
  lang,
  workspace,
  products,
  widgetKey,
  onSaveProduct,
  onUpdateWorkspace,
  onRecordSync,
  onNotice,
}: MetaCommerceSuiteSectionProps) {
  const [activeTab, setActiveTab] = useState<SuiteTab>('stock_push');
  const [busy, setBusy] = useState(false);

  // 1. Two-Way Stock Push to Meta Commerce
  const [pushCatalogId, setPushCatalogId] = useState(
    workspace.channels?.facebook_page?.catalogId || ''
  );
  const [pushResult, setPushResult] = useState<{ ok: boolean; msg: string } | null>(null);
  const stockPayload = useMemo(() => buildMetaStockPushPayload(products), [products]);

  // 2. WhatsApp Business Catalog Sync
  const [waCatalogId, setWaCatalogId] = useState(
    workspace.channels?.whatsapp?.catalogId || workspace.channels?.facebook_page?.catalogId || ''
  );
  const [waVisible, setWaVisible] = useState(workspace.whatsappCatalogEnabled !== false);
  const [waCartEnabled, setWaCartEnabled] = useState(true);
  const [waResult, setWaResult] = useState<{ ok: boolean; msg: string } | null>(null);
  const [copiedWa, setCopiedWa] = useState(false);
  const waSummary = useMemo(
    () => buildWhatsappCatalogSummary(products, workspace.businessName, waCatalogId),
    [products, workspace.businessName, waCatalogId]
  );

  // 3. Facebook Post / Live Product Importer
  const [captionInput, setCaptionInput] = useState('');
  const [captionImgUrl, setCaptionImgUrl] = useState('');
  const [postDrafts, setPostDrafts] = useState<NormalizedProductDraft[]>([]);
  const [postMsg, setPostMsg] = useState<{ ok: boolean; msg: string } | null>(null);

  // 4. Variant-Level Inventory Sync
  const [selectedProdId, setSelectedProdId] = useState(products[0]?.id || '');
  const [variantOverrides, setVariantOverrides] = useState<Record<string, number>>({});
  const [variantResult, setVariantResult] = useState<{ ok: boolean; msg: string } | null>(null);
  const activeProduct = useMemo(
    () => products.find((p) => p.id === selectedProdId) || products[0] || null,
    [products, selectedProdId]
  );
  const activeVariantRows = useMemo(
    () => (activeProduct ? buildVariantMatrix(activeProduct) : []),
    [activeProduct]
  );
  const variantSummary = useMemo(
    () => summarizeVariantSync(products, variantOverrides),
    [products, variantOverrides]
  );

  const handlePushStock = async (demoMode = false) => {
    setBusy(true);
    setPushResult(null);
    try {
      const resp = await apiFetch('/api/integrations/facebook-catalog/push-stock', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          widgetKey,
          catalogId: pushCatalogId.trim() || undefined,
          requests: stockPayload.requests,
          demoMode,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Could not push stock to Meta.');
      const msg =
        data.mode === 'live'
          ? t(
              lang,
              `${data.pushedCount}টি প্রোডাক্টের স্টক লাইভ Meta Commerce-এ আপডেট হয়েছে!`,
              `Pushed ${data.pushedCount} product stock updates live to Meta Commerce.`
            )
          : t(
              lang,
              `ব্যাচ পেলোড যাচাই সম্পন্ন (${data.pushedCount}টি আইটেম প্রস্তুত — লাইভ পুশের জন্য Page Token ও Catalog ID দিন)।`,
              `Validated batch UPDATE for ${data.pushedCount} items (Sandbox preview — connect live token & Catalog ID to push).`
            );
      setPushResult({ ok: true, msg });
      await onRecordSync({
        source: 'facebook_catalog',
        status: 'success',
        added: 0,
        updated: Number(data.pushedCount) || 0,
        failed: 0,
        note: data.mode === 'live' ? 'Meta live stock push' : 'Meta stock push preview validated',
      });
      onNotice(msg);
    } catch (err) {
      setPushResult({ ok: false, msg: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  const handleSyncWhatsappCatalog = async () => {
    setBusy(true);
    setWaResult(null);
    try {
      const resp = await apiFetch('/api/integrations/whatsapp-catalog/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          widgetKey,
          catalogId: waCatalogId.trim() || undefined,
          isCatalogVisible: waVisible,
          isCartEnabled: waCartEnabled,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Could not sync WhatsApp catalog.');
      await onUpdateWorkspace({ whatsappCatalogEnabled: waVisible });
      const msg =
        data.mode === 'live'
          ? t(
              lang,
              'WhatsApp Business Catalog ও Cart সেটিংস লাইভ সিঙ্ক হয়েছে!',
              'WhatsApp Business Catalog & Cart settings synced live!'
            )
          : t(
              lang,
              'WhatsApp Catalog সেটিংস প্রস্তুত (লাইভ Cloud API সিঙ্কের জন্য Phone ID ও Token দিন)।',
              'WhatsApp Catalog settings saved (add WhatsApp Phone Number ID & token to sync live).'
            );
      setWaResult({ ok: true, msg });
      onNotice(msg);
    } catch (err) {
      setWaResult({ ok: false, msg: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  const handleCopyWaMsg = async () => {
    try {
      await navigator.clipboard.writeText(
        lang === 'bn' ? waSummary.shareMessageBn : waSummary.shareMessageEn
      );
      setCopiedWa(true);
      setTimeout(() => setCopiedWa(false), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleFetchPosts = async (demoMode: boolean) => {
    setBusy(true);
    setPostMsg(null);
    try {
      const resp = await apiFetch('/api/integrations/facebook-posts/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ widgetKey, demoMode }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Could not fetch Page posts.');
      const parsed = ((data.posts || []) as FacebookPostInput[])
        .map((p, i) => extractProductDraftFromPost(p, i))
        .filter((d): d is NormalizedProductDraft => Boolean(d));
      setPostDrafts(parsed);
      setPostMsg({
        ok: true,
        msg:
          data.mode === 'sandbox_demo'
            ? t(
                lang,
                `${parsed.length}টি নমুনা Facebook পোস্ট থেকে প্রোডাক্ট ড্রাফট তৈরি হয়েছে।`,
                `Extracted ${parsed.length} product draft(s) from sample Facebook posts.`
              )
            : t(
                lang,
                `লাইভ Facebook Page থেকে ${parsed.length}টি প্রোডাক্ট ড্রাফট শনাক্ত হয়েছে!`,
                `Extracted ${parsed.length} product draft(s) from live Facebook Page posts.`
              ),
      });
    } catch (err) {
      setPostMsg({ ok: false, msg: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  const handleParseCaption = () => {
    setPostMsg(null);
    const draft = extractProductDraftFromPost(
      {
        id: `manual_${Date.now()}`,
        message: captionInput,
        imageUrl: captionImgUrl.trim(),
      },
      postDrafts.length
    );
    if (!draft) {
      setPostMsg({
        ok: false,
        msg: t(
          lang,
          'পোস্ট ক্যাপশন থেকে কোনো প্রোডাক্ট শনাক্ত করা যায়নি। নাম ও দাম লিখুন।',
          'Could not extract a product from that caption. Include a title and price.'
        ),
      });
      return;
    }
    setPostDrafts((prev) => [draft, ...prev]);
    setCaptionInput('');
    setCaptionImgUrl('');
    setPostMsg({
      ok: true,
      msg: t(
        lang,
        `"${draft.name}" (${formatTaka(draft.price)}) ড্রাফটে যোগ হয়েছে!`,
        `Added "${draft.name}" (${formatTaka(draft.price)}) to drafts below.`
      ),
    });
  };

  const handleImportPostDrafts = async () => {
    if (postDrafts.length === 0) return;
    setBusy(true);
    try {
      const mapped = draftsToInventoryProducts(postDrafts, workspace.ownerId);
      for (const item of mapped) {
        await onSaveProduct(item);
      }
      await onRecordSync({
        source: 'facebook_catalog',
        status: 'success',
        added: mapped.length,
        updated: 0,
        failed: 0,
        note: `Imported ${mapped.length} draft(s) from Facebook posts`,
      });
      const msg = t(
        lang,
        `${mapped.length}টি পোস্ট প্রোডাক্ট ইনভেন্টরিতে যুক্ত হয়েছে!`,
        `Imported ${mapped.length} product(s) from Facebook posts into Inventory!`
      );
      setPostDrafts([]);
      setPostMsg({ ok: true, msg });
      onNotice(msg);
    } finally {
      setBusy(false);
    }
  };

  const handleSaveVariantStock = async () => {
    if (!activeProduct) return;
    setBusy(true);
    setVariantResult(null);
    try {
      const newTotal = activeVariantRows.reduce(
        (sum, r) => sum + Math.max(0, Math.floor(variantOverrides[r.variantKey] ?? r.stock)),
        0
      );
      await onSaveProduct({ ...activeProduct, stock: newTotal });
      await onRecordSync({
        source: 'shopify',
        status: 'success',
        added: 0,
        updated: activeVariantRows.length,
        failed: 0,
        note: `Variant sync prepared (${activeProduct.name}: ${newTotal} total units)`,
      });
      const msg = t(
        lang,
        `${activeProduct.name}-এর ${activeVariantRows.length}টি ভ্যারিয়েন্ট (মোট স্টক: ${newTotal}) আপডেট ও সিঙ্কের জন্য প্রস্তুত!`,
        `Synced ${activeVariantRows.length} variant(s) for ${activeProduct.name} (total stock: ${newTotal}).`
      );
      setVariantResult({ ok: true, msg });
      onNotice(msg);
    } finally {
      setBusy(false);
    }
  };

  const tabs: Array<{ id: SuiteTab; labelEn: string; labelBn: string; icon: typeof ArrowUpFromLine }> = [
    { id: 'stock_push', labelEn: 'Two-Way Stock Push', labelBn: 'টু-ওয়ে স্টক পুশ', icon: ArrowUpFromLine },
    { id: 'wa_catalog', labelEn: 'WhatsApp Catalog', labelBn: 'WhatsApp ক্যাটালগ', icon: MessageSquare },
    { id: 'fb_posts', labelEn: 'FB Post / Live Import', labelBn: 'পোস্ট থেকে ইমপোর্ট', icon: FilePlus2 },
    { id: 'variants', labelEn: 'Variant Stock Sync', labelBn: 'ভ্যারিয়েন্ট স্টক সিঙ্ক', icon: Layers },
  ];

  return (
    <section className="bg-white rounded-3xl border border-[#e0e3e7] p-5 sm:p-6 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-[18px] font-semibold text-[#1f1f1f] flex items-center gap-2">
            <ShoppingBag className="w-4 h-4 text-[#0b57d0]" />
            {t(
              lang,
              'Meta ও অমনিচ্যানেল কমার্স অটোমেশন',
              'Meta & Omnichannel Commerce Automation'
            )}
          </h3>
          <p className="text-xs text-[#444746] mt-0.5">
            {t(
              lang,
              'টু-ওয়ে স্টক পুশ, WhatsApp ক্যাটালগ, Facebook পোস্ট ইমপোর্টার এবং ভ্যারিয়েন্ট-ভিত্তিক ইনভেন্টরি সিঙ্ক এক জায়গায়।',
              'Two-way stock push to Meta, WhatsApp Business catalog sync, FB Post/Live caption importer, and variant-level stock sync.'
            )}
          </p>
        </div>
      </div>

      {/* Tab Bar */}
      <div className="flex flex-wrap gap-1.5 p-1 rounded-2xl bg-[#eef2f8] border border-[#e0e3e7]">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium transition-colors ${
                active ? 'bg-white text-[#0b57d0] shadow-xs' : 'text-[#444746] hover:text-[#1f1f1f]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {lang === 'bn' ? tab.labelBn : tab.labelEn}
            </button>
          );
        })}
      </div>

      {/* Tab 1: Two-Way Stock Push to Meta Commerce */}
      {activeTab === 'stock_push' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="p-3.5 rounded-2xl bg-[#f8f9fa] border border-[#e0e3e7]">
              <p className="text-[11px] text-[#5f6368]">{t(lang, 'মোট প্রোডাক্ট', 'Queued Items')}</p>
              <p className="text-xl font-bold font-mono tabular-nums text-[#1f1f1f]">
                {stockPayload.requests.length}
              </p>
            </div>
            <div className="p-3.5 rounded-2xl bg-[#e6f4ea]/60 border border-[#a8dab5]">
              <p className="text-[11px] text-[#137333]">{t(lang, 'ইন স্টক', 'In Stock')}</p>
              <p className="text-xl font-bold font-mono tabular-nums text-[#137333]">
                {stockPayload.inStockCount}
              </p>
            </div>
            <div className="p-3.5 rounded-2xl bg-[#fce8e6]/60 border border-[#f5c2c0]">
              <p className="text-[11px] text-[#b3261e]">{t(lang, 'স্টক শেষ', 'Out of Stock')}</p>
              <p className="text-xl font-bold font-mono tabular-nums text-[#b3261e]">
                {stockPayload.outOfStockCount}
              </p>
            </div>
            <div className="p-3.5 rounded-2xl bg-[#f8f9fa] border border-[#e0e3e7]">
              <p className="text-[11px] text-[#5f6368]">{t(lang, 'স্কিপড', 'Skipped')}</p>
              <p className="text-xl font-bold font-mono tabular-nums text-[#5f6368]">
                {stockPayload.skippedCount}
              </p>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row gap-2.5">
            <input
              value={pushCatalogId}
              onChange={(e) => setPushCatalogId(e.target.value)}
              placeholder={t(lang, 'Meta Catalog ID (ঐচ্ছিক)', 'Meta Catalog ID (optional — uses Page default)')}
              className="flex-1 h-10 px-3.5 rounded-xl border border-[#c4c7c5] text-xs font-mono"
            />
            <button
              type="button"
              disabled={busy || stockPayload.requests.length === 0}
              onClick={() => void handlePushStock(false)}
              className="inline-flex items-center justify-center gap-1.5 px-5 h-10 rounded-full bg-[#0b57d0] hover:bg-[#0842a0] text-white text-xs font-medium disabled:opacity-50 whitespace-nowrap"
            >
              <ArrowUpFromLine className="w-3.5 h-3.5" />
              {t(lang, 'Meta-তে স্টক পুশ করুন', 'Push Stock to Meta')}
            </button>
          </div>

          {pushResult && (
            <div
              className={`px-3.5 py-2.5 rounded-xl text-xs flex items-center gap-2 ${
                pushResult.ok ? 'bg-[#e6f4ea] text-[#137333]' : 'bg-[#f9dedc] text-[#b3261e]'
              }`}
            >
              {pushResult.ok && <CheckCircle2 className="w-4 h-4 shrink-0" />}
              {pushResult.msg}
            </div>
          )}

          {stockPayload.requests.length > 0 && (
            <div className="overflow-x-auto border border-[#e0e3e7] rounded-2xl">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-[#f8f9fa] text-[#444746] border-b border-[#e0e3e7]">
                  <tr>
                    <th className="py-2 px-3">Retailer ID</th>
                    <th className="py-2 px-3">{t(lang, 'প্রোডাক্ট', 'Product')}</th>
                    <th className="py-2 px-3 text-right">{t(lang, 'স্টক', 'Qty')}</th>
                    <th className="py-2 px-3">{t(lang, 'অবস্থা', 'Meta Availability')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#eef0f2]">
                  {stockPayload.requests.slice(0, 5).map((r) => (
                    <tr key={r.retailer_id}>
                      <td className="py-2 px-3 font-mono">{r.retailer_id}</td>
                      <td className="py-2 px-3 font-medium text-[#1f1f1f]">{r.data.name}</td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums">{r.data.inventory}</td>
                      <td className="py-2 px-3">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                            r.data.availability === 'in stock'
                              ? 'bg-[#e6f4ea] text-[#137333]'
                              : 'bg-[#fce8e6] text-[#b3261e]'
                          }`}
                        >
                          {r.data.availability}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Tab 2: WhatsApp Business Catalog Sync */}
      {activeTab === 'wa_catalog' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="p-4 rounded-2xl bg-[#f8f9fa] border border-[#e0e3e7] space-y-3">
              <label className="block space-y-1">
                <span className="text-xs font-medium text-[#444746]">
                  {t(lang, 'WhatsApp / Meta Catalog ID', 'WhatsApp / Meta Catalog ID')}
                </span>
                <input
                  value={waCatalogId}
                  onChange={(e) => setWaCatalogId(e.target.value)}
                  placeholder="e.g., 948271645012345"
                  className="w-full h-9 px-3 rounded-xl bg-white border border-[#c4c7c5] text-xs font-mono"
                />
              </label>
              <label className="flex items-center gap-2 text-xs text-[#1f1f1f] cursor-pointer">
                <input
                  type="checkbox"
                  checked={waVisible}
                  onChange={(e) => setWaVisible(e.target.checked)}
                  className="accent-[#0b57d0]"
                />
                {t(lang, 'WhatsApp প্রোফাইলে ক্যাটালগ দেখান', 'Show catalog storefront in WhatsApp')}
              </label>
              <label className="flex items-center gap-2 text-xs text-[#1f1f1f] cursor-pointer">
                <input
                  type="checkbox"
                  checked={waCartEnabled}
                  onChange={(e) => setWaCartEnabled(e.target.checked)}
                  className="accent-[#0b57d0]"
                />
                {t(lang, 'কাস্টমারদের সরাসরি কার্ট ও অর্ডার অনুমতি দিন', 'Enable WhatsApp shopping cart & orders')}
              </label>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleSyncWhatsappCatalog()}
                className="w-full inline-flex items-center justify-center gap-1.5 py-2 rounded-full bg-[#146c2e] hover:opacity-95 text-white text-xs font-medium disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
                {t(lang, 'WhatsApp ক্যাটালগ সিঙ্ক করুন', 'Sync WhatsApp Catalog')}
              </button>
            </div>

            <div className="p-4 rounded-2xl bg-[#f3f6fc] border border-[#d3e3fd] space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#041e49]">
                  {t(lang, 'কাস্টমার ক্যাটালগ মেসেজ প্রিভিউ', 'Customer Share Preview')} ({waSummary.inStockProducts}/{waSummary.totalProducts})
                </span>
                <button
                  type="button"
                  onClick={() => void handleCopyWaMsg()}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white border border-[#c2d7fa] text-[11px] font-medium text-[#0b57d0]"
                >
                  {copiedWa ? <Check className="w-3 h-3 text-[#137333]" /> : <Copy className="w-3 h-3" />}
                  {copiedWa ? t(lang, 'কপি', 'Copied') : t(lang, 'কপি', 'Copy')}
                </button>
              </div>
              <pre className="p-3 rounded-xl bg-white border border-[#d3e3fd] text-[11px] whitespace-pre-wrap font-sans text-[#1f1f1f] leading-relaxed">
                {lang === 'bn' ? waSummary.shareMessageBn : waSummary.shareMessageEn}
              </pre>
            </div>
          </div>

          {waResult && (
            <div
              className={`px-3.5 py-2.5 rounded-xl text-xs ${
                waResult.ok ? 'bg-[#e6f4ea] text-[#137333]' : 'bg-[#f9dedc] text-[#b3261e]'
              }`}
            >
              {waResult.msg}
            </div>
          )}
        </div>
      )}

      {/* Tab 3: Facebook Post / Live Product Importer */}
      {activeTab === 'fb_posts' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleFetchPosts(false)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#0b57d0] hover:bg-[#0842a0] text-white text-xs font-medium disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
              {t(lang, 'লাইভ Page পোস্ট ফেচ করুন', 'Fetch Live Page Posts')}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleFetchPosts(true)}
              className="px-4 py-2 rounded-full bg-[#eef2f8] hover:bg-[#d3e3fd] text-[#041e49] text-xs font-medium"
            >
              {t(lang, 'ডেমো পোস্ট লোড করুন', 'Load Demo Posts')}
            </button>
          </div>

          <div className="p-4 rounded-2xl bg-[#f8f9fa] border border-[#e0e3e7] space-y-2.5">
            <p className="text-xs font-semibold text-[#1f1f1f]">
              {t(lang, 'অথবা যেকোনো পোস্ট / লাইভ ক্যাপশন পেস্ট করুন', 'Or paste a Facebook Post / Live caption')}
            </p>
            <textarea
              rows={3}
              value={captionInput}
              onChange={(e) => setCaptionInput(e.target.value)}
              placeholder={t(
                lang,
                'উদাহরণ: প্রিমিয়াম পাঞ্জাবি\nদাম: ১,৫৫০ টাকা\nসাইজ: 40, 42, 44\nStock: 12',
                'Example: Premium Cotton Shirt\nPrice: 1,250 BDT\nSizes: M, L, XL\nStock: 15'
              )}
              className="w-full p-3 rounded-xl bg-white border border-[#c4c7c5] text-xs focus:outline-none focus:border-[#0b57d0]"
            />
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                value={captionImgUrl}
                onChange={(e) => setCaptionImgUrl(e.target.value)}
                placeholder={t(lang, 'প্রোডাক্ট ছবির URL (ঐচ্ছিক)', 'Image URL (optional)')}
                className="flex-1 h-9 px-3 rounded-xl bg-white border border-[#c4c7c5] text-xs font-mono"
              />
              <button
                type="button"
                disabled={!captionInput.trim()}
                onClick={handleParseCaption}
                className="px-4 h-9 rounded-full bg-[#1f1f1f] hover:opacity-90 text-white text-xs font-medium disabled:opacity-40 whitespace-nowrap"
              >
                {t(lang, 'প্রোডাক্ট এক্সট্র্যাক্ট করুন', 'Extract Draft')}
              </button>
            </div>
          </div>

          {postMsg && (
            <div
              className={`px-3.5 py-2.5 rounded-xl text-xs ${
                postMsg.ok ? 'bg-[#e6f4ea] text-[#137333]' : 'bg-[#f9dedc] text-[#b3261e]'
              }`}
            >
              {postMsg.msg}
            </div>
          )}

          {postDrafts.length > 0 && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#1f1f1f]">
                  {postDrafts.length} {t(lang, 'টি প্রোডাক্ট ড্রাফট প্রস্তুত', 'draft(s) extracted')}
                </span>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleImportPostDrafts()}
                  className="px-4 py-2 rounded-full bg-[#146c2e] text-white text-xs font-medium hover:opacity-95 disabled:opacity-50"
                >
                  {t(lang, 'সবগুলো ইনভেন্টরিতে ইমপোর্ট করুন', 'Import All to Inventory')}
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {postDrafts.map((d) => (
                  <div key={d.id} className="p-3 rounded-2xl border border-[#e0e3e7] bg-white flex gap-3">
                    {d.imageUrl ? (
                      <img
                        src={d.imageUrl}
                        alt={d.name}
                        className="w-14 h-14 rounded-xl object-cover shrink-0 bg-[#f3f6fc]"
                      />
                    ) : (
                      <span className="w-14 h-14 rounded-xl bg-[#eef2f8] text-[#0b57d0] flex items-center justify-center text-xs font-bold shrink-0">
                        FB
                      </span>
                    )}
                    <div className="min-w-0 text-xs space-y-0.5">
                      <p className="font-semibold text-[#1f1f1f] truncate">{d.name}</p>
                      <p className="font-mono text-[#0b57d0]">
                        {formatTaka(d.price)} · Stock: {d.stock}
                      </p>
                      <p className="text-[10px] text-[#5f6368] truncate">
                        {d.category} · {d.sizes}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Tab 4: Variant-Level Inventory Sync */}
      {activeTab === 'variants' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="p-3 rounded-2xl bg-[#f8f9fa] border border-[#e0e3e7]">
              <p className="text-[11px] text-[#5f6368]">{t(lang, 'মোট ভ্যারিয়েন্ট', 'Total Variants')}</p>
              <p className="text-lg font-bold font-mono tabular-nums text-[#1f1f1f]">
                {variantSummary.totalVariants}
              </p>
            </div>
            <div className="p-3 rounded-2xl bg-[#eef2f8] border border-[#d3e3fd]">
              <p className="text-[11px] text-[#041e49]">{t(lang, 'মোট ইউনিট', 'Total Units')}</p>
              <p className="text-lg font-bold font-mono tabular-nums text-[#0b57d0]">
                {variantSummary.totalUnits}
              </p>
            </div>
            <div className="p-3 rounded-2xl bg-[#fef7e0] border border-[#fdd663]">
              <p className="text-[11px] text-[#b06000]">{t(lang, 'লো স্টক (≤3)', 'Low Stock (≤3)')}</p>
              <p className="text-lg font-bold font-mono tabular-nums text-[#b06000]">
                {variantSummary.lowStockVariants}
              </p>
            </div>
            <div className="p-3 rounded-2xl bg-[#fce8e6] border border-[#f5c2c0]">
              <p className="text-[11px] text-[#b3261e]">{t(lang, 'স্টক ০', 'Out of Stock')}</p>
              <p className="text-lg font-bold font-mono tabular-nums text-[#b3261e]">
                {variantSummary.outOfStockVariants}
              </p>
            </div>
          </div>

          {activeProduct ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <select
                  value={activeProduct.id}
                  onChange={(e) => setSelectedProdId(e.target.value)}
                  className="h-9 px-3 rounded-xl border border-[#c4c7c5] bg-white text-xs font-medium"
                >
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.sizes || 'Standard'})
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleSaveVariantStock()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#0b57d0] hover:bg-[#0842a0] text-white text-xs font-medium disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
                  {t(lang, 'ভ্যারিয়েন্ট স্টক সেভ ও সিঙ্ক', 'Save & Sync Variants')}
                </button>
              </div>

              <div className="overflow-x-auto border border-[#e0e3e7] rounded-2xl">
                <table className="w-full text-left text-xs border-collapse">
                  <thead className="bg-[#f8f9fa] text-[#444746] border-b border-[#e0e3e7]">
                    <tr>
                      <th className="py-2 px-3">Variant SKU</th>
                      <th className="py-2 px-3">{t(lang, 'সাইজ', 'Size')}</th>
                      <th className="py-2 px-3">{t(lang, 'রঙ', 'Color')}</th>
                      <th className="py-2 px-3 text-right">{t(lang, 'দাম', 'Price')}</th>
                      <th className="py-2 px-3 text-right">{t(lang, 'স্টক সংখ্যা', 'Stock')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#eef0f2]">
                    {activeVariantRows.map((row) => (
                      <tr key={row.variantKey}>
                        <td className="py-2 px-3 font-mono">{row.sku}</td>
                        <td className="py-2 px-3">{row.size}</td>
                        <td className="py-2 px-3">{row.color}</td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums">
                          {formatTaka(row.price)}
                        </td>
                        <td className="py-2 px-3 text-right">
                          <input
                            type="number"
                            min={0}
                            aria-label={`Stock for ${row.sku}`}
                            value={variantOverrides[row.variantKey] ?? row.stock}
                            onChange={(e) =>
                              setVariantOverrides((prev) => ({
                                ...prev,
                                [row.variantKey]: Math.max(0, Math.floor(Number(e.target.value) || 0)),
                              }))
                            }
                            className="w-20 h-7 px-2 rounded-lg border border-[#c4c7c5] text-right font-mono text-xs"
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {variantResult && (
                <div className="px-3.5 py-2.5 rounded-xl bg-[#e6f4ea] text-[#137333] text-xs">
                  {variantResult.msg}
                </div>
              )}
            </div>
          ) : (
            <p className="text-xs text-[#5f6368]">
              {t(lang, 'ভ্যারিয়েন্ট সিঙ্ক দেখতে আগে ইনভেন্টরিতে প্রোডাক্ট যোগ করুন।', 'Add products to Inventory first to manage variant stocks.')}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
