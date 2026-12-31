import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  FileSpreadsheet,
  History,
  MessageSquare,
  RefreshCw,
  Send,
  SlidersHorizontal,
  Upload,
  X,
} from 'lucide-react';
import type {
  KnowledgeEntry,
  LanguageCode,
  NavTab,
  Product,
  SubscriptionPlan,
  WorkspaceProfile,
} from '../types';
import { t } from '../lib/i18n';
import { apiFetch } from '../lib/apiClient';
import {
  draftsToInventoryProducts,
  normalizeExternalProducts,
  RECOMMENDED_PRODUCT_API_RESPONSE,
  type NormalizedProductDraft,
} from '../utils/productApi';
import { formatTaka } from '../utils/commerce';
import { PAYG_RATES } from '../utils/commerceExtensions';
import {
  autoDetectFieldMapping,
  extractPayloadObjectKeys,
  normalizeProductsWithMapping,
  parseCsvToRecords,
  toGoogleSheetCsvUrl,
  validateProductDrafts,
  type ProductFieldMapping,
  type SyncInterval,
  type SyncLogEntry,
} from '../utils/integrationsConfig';
import { normalizeMetaCatalogProducts } from '../utils/facebookCatalog';
import { createDefaultChannelConfig } from '../utils/channels';
import { ChannelIntegrationsSection } from './ChannelIntegrationsSection';
import { WidgetCustomizerSection } from './WidgetCustomizerSection';
import { AdvancedIntegrationsSections } from './AdvancedIntegrationsSections';
import { MetaCommerceSuiteSection } from './MetaCommerceSuiteSection';

interface IntegrationsViewProps {
  lang: LanguageCode;
  workspace: WorkspaceProfile;
  products: Product[];
  kb: KnowledgeEntry[];
  onUpdateWorkspace: (patch: Partial<WorkspaceProfile>) => Promise<void>;
  onSaveProduct: (
    prod: Omit<Product, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'> & { id?: string }
  ) => Promise<Product>;
  onSaveProductsBatch?: (
    prods: Array<Omit<Product, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'> & { id?: string }>
  ) => Promise<{
    addedCount: number;
    updatedCount: number;
    removedDuplicatesCount: number;
    nextProducts: Product[];
  }>;
  onSyncPendingWebhooks?: (explicitKey?: string) => Promise<number>;
  onPushToInbox?: (input: {
    channel: 'messenger' | 'instagram' | 'whatsapp' | 'comment';
    customerName: string;
    incomingText: string;
    aiReply: string;
    needsHumanTransfer?: boolean;
  }) => Promise<void>;
  onNavigate?: (tab: NavTab) => void;
}

const LEGACY_PLAN_SUMMARY: Record<SubscriptionPlan, string> = {
  payg: 'Pay-As-You-Go (Credit)',
  starter: 'Starter (Legacy)',
  growth: 'Growth (Legacy)',
  pro: 'Pro (Legacy)',
};

const MAPPING_FIELDS: Array<{ key: keyof ProductFieldMapping; labelEn: string; labelBn: string }> = [
  { key: 'name', labelEn: 'Name', labelBn: 'নাম' },
  { key: 'price', labelEn: 'Price', labelBn: 'দাম' },
  { key: 'stock', labelEn: 'Stock', labelBn: 'স্টক' },
  { key: 'sku', labelEn: 'SKU', labelBn: 'SKU' },
  { key: 'category', labelEn: 'Category', labelBn: 'ক্যাটাগরি' },
  { key: 'sizes', labelEn: 'Sizes', labelBn: 'সাইজ' },
  { key: 'color', labelEn: 'Color', labelBn: 'রঙ' },
  { key: 'imageUrl', labelEn: 'Image URL', labelBn: 'ছবি URL' },
  { key: 'description', labelEn: 'Description', labelBn: 'বিবরণ' },
];

interface PreviewMessage {
  sender: 'customer' | 'ai';
  text: string;
  matchedProduct?: { name: string; price: number; stock: number; imageUrl?: string } | null;
}

export function IntegrationsView({
  lang,
  workspace,
  products,
  kb,
  onUpdateWorkspace,
  onSaveProduct,
  onSaveProductsBatch,
  onSyncPendingWebhooks,
  onPushToInbox,
  onNavigate,
}: IntegrationsViewProps) {
  const widgetKey = workspace.widgetKey || 'apk_dhakacraft_demo01';
  const currentPlan: SubscriptionPlan = workspace.subscriptionPlan || 'payg';
  const remainingCredits = workspace.creditsRemaining ?? 2000;
  const prepaidBalanceBdt =
    workspace.prepaidBalanceBdt ?? Math.round(remainingCredits / PAYG_RATES.creditsPerBdt);
  const usingCustomModel = Boolean(workspace.customModelKeyEnabled);

  const [allowedDomain, setAllowedDomain] = useState(workspace.allowedDomain || '');
  const [apiUrl, setApiUrl] = useState(workspace.productApiUrl || '/api/demo/external-products');
  const [syncInterval, setSyncInterval] = useState<SyncInterval>(
    workspace.productApiSyncInterval || 'manual'
  );
  const [authHeader, setAuthHeader] = useState('');
  const [importMode, setImportMode] = useState<'api' | 'sheets' | 'csv' | 'fb_catalog'>('api');
  const [sheetUrl, setSheetUrl] = useState('');
  const [fbCatalogId, setFbCatalogId] = useState(
    workspace.channels?.facebook_page?.catalogId || ''
  );
  const [fbCatalogToken, setFbCatalogToken] = useState('');
  const [fbTokenSavedOnServer, setFbTokenSavedOnServer] = useState<boolean>(
    Boolean(workspace.channels?.facebook_page?.secretConfigured || workspace.channels?.messenger?.secretConfigured)
  );
  const [fbCatalogInfo, setFbCatalogInfo] = useState<string | null>(null);
  const [fetching, setFetching] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [detectedFormat, setDetectedFormat] = useState<string>('');
  const [fetchedSource, setFetchedSource] = useState<SyncLogEntry['source']>('external_api');
  const [rawPayload, setRawPayload] = useState<unknown>(null);
  const [availableKeys, setAvailableKeys] = useState<string[]>([]);
  const [fieldMapping, setFieldMapping] = useState<ProductFieldMapping | null>(null);
  const [showMapper, setShowMapper] = useState(false);
  const [fetchedDrafts, setFetchedDrafts] = useState<NormalizedProductDraft[]>([]);
  const [syncHistory, setSyncHistory] = useState<SyncLogEntry[]>([]);

  // Shopify & WooCommerce Two-Way Sync (#12)
  const [shopifyDomain, setShopifyDomain] = useState(workspace.shopifyDomain || '');
  const [shopifyToken, setShopifyToken] = useState('');
  const [wooCommerceUrl, setWooCommerceUrl] = useState(workspace.wooCommerceUrl || '');
  const [wooConsumerKey, setWooConsumerKey] = useState('');
  const [wooConsumerSecret, setWooConsumerSecret] = useState('');
  const [ecommerceBusy, setEcommerceBusy] = useState(false);
  const [ecommerceResult, setEcommerceResult] = useState<{ ok: boolean; msg: string } | null>(null);

  const [whatsappCatalogEnabled, setWhatsappCatalogEnabled] = useState(
    workspace.whatsappCatalogEnabled !== false
  );
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<'schema' | null>(null);

  // Live Storefront Widget Preview Modal (+ pageContext test field #10)
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewPageContext, setPreviewPageContext] = useState(
    products[0]?.name || ''
  );
  const [previewMsgs, setPreviewMsgs] = useState<PreviewMessage[]>([
    {
      sender: 'ai',
      text: t(
        lang,
        'হ্যালো! আমি আপনার ওয়েবসাইটের AI শপিং অ্যাসিস্ট্যান্ট। সিঙ্ক করা প্রোডাক্টের দাম, স্টক বা সাইজ জানতে লিখুন।',
        'Hello! Ask me about price, stock, or sizes for any product synced from your website API.'
      ),
    },
  ]);
  const [previewInput, setPreviewInput] = useState('');
  const [previewBusy, setPreviewBusy] = useState(false);

  const validation = useMemo(() => validateProductDrafts(fetchedDrafts), [fetchedDrafts]);

  const showToast = (msg: string, ms = 3500) => {
    setSyncNotice(msg);
    setTimeout(() => setSyncNotice((cur) => (cur === msg ? null : cur)), ms);
  };

  const loadSyncHistory = async () => {
    try {
      const resp = await apiFetch(`/api/integrations/sync-history/${encodeURIComponent(widgetKey)}`);
      if (!resp.ok) return;
      const data = await resp.json();
      if (Array.isArray(data.logs)) setSyncHistory(data.logs);
    } catch {
      // Ignore transient poll errors
    }
  };

  const recordSyncHistory = async (entry: Omit<SyncLogEntry, 'id' | 'createdAt'>) => {
    try {
      const resp = await apiFetch('/api/integrations/sync-history', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ shopKey: widgetKey, entry }),
      });
      if (!resp.ok) return;
      const data = await resp.json();
      if (Array.isArray(data.logs)) setSyncHistory(data.logs);
    } catch {
      // Ignore transient log errors
    }
  };

  const loadFbServerStatus = async () => {
    try {
      const resp = await apiFetch(`/api/integrations/channels/events/${encodeURIComponent(widgetKey)}`);
      if (!resp.ok) return;
      const data = await resp.json();
      if (typeof data.fbCatalogTokenConfigured === 'boolean') {
        setFbTokenSavedOnServer(
          Boolean(
            data.fbCatalogTokenConfigured ||
              workspace.channels?.facebook_page?.secretConfigured ||
              workspace.channels?.messenger?.secretConfigured
          )
        );
      }
      if (typeof data.fbCatalogId === 'string' && data.fbCatalogId && !fbCatalogId) {
        setFbCatalogId(data.fbCatalogId);
      }
    } catch {
      // Ignore transient poll errors
    }
  };

  useEffect(() => {
    void loadSyncHistory();
    void loadFbServerStatus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [widgetKey]);

  useEffect(() => {
    setSyncInterval(workspace.productApiSyncInterval || 'manual');
  }, [workspace.productApiSyncInterval]);

  useEffect(() => {
    if (workspace.channels?.facebook_page?.catalogId && !fbCatalogId) {
      setFbCatalogId(workspace.channels.facebook_page.catalogId);
    }
    if (workspace.channels?.facebook_page?.secretConfigured || workspace.channels?.messenger?.secretConfigured) {
      setFbTokenSavedOnServer(true);
    }
  }, [
    fbCatalogId,
    workspace.channels?.facebook_page?.catalogId,
    workspace.channels?.facebook_page?.secretConfigured,
    workspace.channels?.messenger?.secretConfigured,
  ]);

  const syncShopToServer = async (
    nextProducts: Product[] = products,
    nextKey = widgetKey,
    nextAllowedDomain = allowedDomain
  ) => {
    const resp = await apiFetch('/api/integrations/sync-shop', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        widgetKey: nextKey,
        businessName: workspace.businessName,
        agentTone: workspace.agentTone,
        defaultLang: workspace.defaultLang,
        deliveryInsideDhaka: workspace.deliveryInsideDhaka,
        deliveryOutsideDhaka: workspace.deliveryOutsideDhaka,
        allowedDomain: nextAllowedDomain.trim(),
        products: nextProducts,
        knowledgeBase: kb,
      }),
    });
    if (!resp.ok) {
      const data = await resp.json().catch(() => ({}));
      throw new Error(data.error || 'Could not sync shop catalog with chat server.');
    }
  };

  const applyPayloadForPreview = (
    payload: unknown,
    source: SyncLogEntry['source']
  ) => {
    const normalized = normalizeExternalProducts(payload);
    const keys = extractPayloadObjectKeys(payload);
    const detected = autoDetectFieldMapping(keys);
    setRawPayload(payload);
    setAvailableKeys(keys);
    setFieldMapping(detected);
    setFetchedSource(source);
    setShowMapper(false);
    setDetectedFormat(normalized.detectedFormat);
    setFetchedDrafts(normalized.items);
    if (normalized.items.length === 0) {
      throw new Error(
        t(
          lang,
          'কোনো প্রোডাক্ট পাওয়া যায়নি। JSON/CSV কলাম হেডারগুলো মিলিয়ে দেখুন।',
          'No products detected. Compare your column headers or JSON schema below.'
        )
      );
    }
  };

  const handleCopy = async (kind: 'schema', text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(kind);
      setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      // Fallback ignored
    }
  };

  const handleSwitchToPayg = async () => {
    await onUpdateWorkspace({ subscriptionPlan: 'payg' });
    showToast(
      t(
        lang,
        'Pay-As-You-Go (PAYG) ক্রেডিট বিলিং মোড চালু হয়েছে — কোনো মাসিক ফিক্সড চার্জ নেই।',
        'Switched to Pay-As-You-Go (PAYG) credit billing — zero fixed monthly plan lock-in.'
      ),
      3000
    );
  };

  const handleFetchProducts = async (e: React.FormEvent) => {
    e.preventDefault();
    setFetching(true);
    setFetchError(null);
    setSyncNotice(null);
    try {
      const resp = await apiFetch('/api/integrations/fetch-products', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          apiUrl: apiUrl.trim(),
          authHeader: authHeader.trim(),
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Failed to fetch external product API.');
      applyPayloadForPreview(data.payload, 'external_api');
    } catch (err) {
      setFetchError(err instanceof Error ? err.message : String(err));
      setFetchedDrafts([]);
      setRawPayload(null);
      await recordSyncHistory({
        source: 'external_api',
        status: 'error',
        added: 0,
        updated: 0,
        failed: 1,
        note: err instanceof Error ? err.message : 'API fetch failed',
      });
    } finally {
      setFetching(false);
    }
  };

  const handleFetchGoogleSheet = async (e: React.FormEvent) => {
    e.preventDefault();
    setFetching(true);
    setFetchError(null);
    setSyncNotice(null);
    try {
      const converted = toGoogleSheetCsvUrl(sheetUrl);
      if (!converted.ok || !converted.url) {
        throw new Error(converted.error || 'Invalid Google Sheet URL.');
      }
      const resp = await apiFetch('/api/integrations/fetch-sheet', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sheetUrl: converted.url }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Failed to fetch Google Sheet CSV.');
      const rows = parseCsvToRecords(String(data.csvText || ''));
      if (rows.length === 0) {
        throw new Error(
          t(lang, 'শিটে কোনো প্রোডাক্ট সারি পাওয়া যায়নি।', 'No product rows found in the Google Sheet.')
        );
      }
      applyPayloadForPreview(rows, 'google_sheet');
    } catch (err) {
      setFetchError(err instanceof Error ? err.message : String(err));
      setFetchedDrafts([]);
      await recordSyncHistory({
        source: 'google_sheet',
        status: 'error',
        added: 0,
        updated: 0,
        failed: 1,
        note: err instanceof Error ? err.message : 'Sheet fetch failed',
      });
    } finally {
      setFetching(false);
    }
  };

  const handleFetchFacebookCatalog = async (opts?: {
    pageId?: string;
    catalogId?: string;
    demoMode?: boolean;
    autoImport?: boolean;
  }) => {
    setFetching(true);
    setFetchError(null);
    setSyncNotice(null);
    setFbCatalogInfo(null);
    try {
      const resp = await apiFetch('/api/integrations/facebook-catalog/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          widgetKey,
          pageId: opts?.pageId ?? workspace.channels?.facebook_page?.accountId ?? undefined,
          catalogId: (opts?.catalogId ?? fbCatalogId).trim() || undefined,
          accessToken: fbCatalogToken.trim() || undefined,
          demoMode: Boolean(opts?.demoMode),
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Failed to sync Facebook Catalog.');
      const drafts = normalizeMetaCatalogProducts(data.products);
      if (drafts.length === 0) {
        throw new Error(
          t(
            lang,
            'এই Facebook Catalog-এ কোনো প্রোডাক্ট পাওয়া যায়নি।',
            'No products were returned from this Facebook Catalog.'
          )
        );
      }

      if (data.mode === 'live') {
        const nextCatId = String(data.catalogId || fbCatalogId || '').trim();
        if (nextCatId) setFbCatalogId(nextCatId);
        const tokenStored = Boolean(data.tokenSaved || fbTokenSavedOnServer);
        setFbTokenSavedOnServer(tokenStored);
        const existingFb = workspace.channels?.facebook_page || createDefaultChannelConfig('facebook_page');
        await onUpdateWorkspace({
          channels: {
            ...(workspace.channels || {}),
            facebook_page: {
              ...existingFb,
              catalogId: nextCatId || existingFb.catalogId,
              autoSyncCatalog: true,
              secretConfigured: Boolean(existingFb.secretConfigured || tokenStored),
            },
          },
        });
      }

      setFbCatalogToken('');

      if (opts?.autoImport) {
        const mapped = draftsToInventoryProducts(drafts, workspace.ownerId);
        let added = 0;
        let updated = 0;
        let removedDuplicates = 0;
        let nextProducts: Product[] = products;
        if (onSaveProductsBatch) {
          const res = await onSaveProductsBatch(mapped);
          added = res.addedCount;
          updated = res.updatedCount;
          removedDuplicates = res.removedDuplicatesCount;
          nextProducts = res.nextProducts;
        } else {
          for (const item of mapped) {
            await onSaveProduct(item);
          }
          added = mapped.length;
        }
        const lastSync = new Date().toISOString();
        await onUpdateWorkspace({
          productApiLastSyncAt: lastSync,
          productApiSyncInterval: syncInterval === 'manual' ? '24h' : syncInterval,
        });
        if (syncInterval === 'manual') {
          setSyncInterval('24h');
        }
        await syncShopToServer(nextProducts, widgetKey);
        await recordSyncHistory({
          source: 'facebook_catalog',
          status: 'success',
          added,
          updated,
          failed: 0,
          note: `1-Click FB sync (+${added} new, ↻${updated} updated${removedDuplicates > 0 ? `, -${removedDuplicates} duplicates cleaned` : ''})`,
        });
        setFetchedDrafts([]);
        setRawPayload(null);
        setShowMapper(false);
        const summaryMsg = t(
          lang,
          `FB Catalog থেকে ${drafts.length}টি ইউনিক প্রোডাক্ট সিঙ্ক হয়েছে (+${added} নতুন, ↻${updated} আপডেট${removedDuplicates > 0 ? `, ${removedDuplicates}টি ডুপ্লিকেট পরিষ্কার` : ''})।${data.tokenSaved ? ' টোকেন সার্ভারে সংরক্ষিত হয়েছে ✓' : ''}`,
          `Synced ${drafts.length} unique products from FB Catalog (+${added} new, ↻${updated} updated${removedDuplicates > 0 ? `, ${removedDuplicates} duplicates cleaned` : ''}).${data.tokenSaved ? ' Token stored securely ✓' : ''}`
        );
        setFbCatalogInfo(summaryMsg);
        showToast(summaryMsg, 4500);
        return;
      }

      setRawPayload({ products: data.products });
      setAvailableKeys(extractPayloadObjectKeys({ products: data.products }));
      setFieldMapping(autoDetectFieldMapping(extractPayloadObjectKeys({ products: data.products })));
      setFetchedSource('facebook_catalog');
      setDetectedFormat(
        data.mode === 'sandbox_demo' ? 'meta-catalog-demo' : 'meta-catalog-live'
      );
      setShowMapper(false);
      setFetchedDrafts(drafts);
      setFbCatalogInfo(
        data.mode === 'sandbox_demo'
          ? t(
              lang,
              `ডেমো Meta Catalog (${drafts.length}টি প্রোডাক্ট) লোড হয়েছে। লাইভ ফেচের জন্য catalog_management টোকেন ব্যবহার করুন।`,
              `Loaded ${drafts.length} sample Meta Catalog items. Add a catalog_management token to fetch live products.`
            )
          : t(
              lang,
              `${data.catalogName || data.catalogId} থেকে ${drafts.length}টি ইউনিক প্রোডাক্ট লোড হয়েছে! নিচে যাচাই করে ইমপোর্ট করুন।${data.tokenSaved ? ' (টোকেন সার্ভারে সংরক্ষিত হয়েছে ✓)' : ''}`,
              `Fetched ${drafts.length} unique product(s) from ${data.catalogName || data.catalogId}. Review and import below.${data.tokenSaved ? ' (Token saved on server ✓)' : ''}`
            )
      );
    } catch (err) {
      setFetchError(err instanceof Error ? err.message : String(err));
      setFetchedDrafts([]);
      await recordSyncHistory({
        source: 'facebook_catalog',
        status: 'error',
        added: 0,
        updated: 0,
        failed: 1,
        note: err instanceof Error ? err.message : 'FB Catalog sync failed',
      });
    } finally {
      setFetching(false);
    }
  };

  const handleCsvFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setFetchError(null);
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const text = String(reader.result || '');
        const rows = parseCsvToRecords(text);
        if (rows.length === 0) {
          throw new Error(
            t(lang, 'CSV ফাইলে কোনো বৈধ প্রোডাক্ট সারি পাওয়া যায়নি।', 'No valid rows found in CSV file.')
          );
        }
        applyPayloadForPreview(rows, 'csv_upload');
      } catch (err) {
        setFetchError(err instanceof Error ? err.message : String(err));
      }
    };
    reader.readAsText(file);
  };

  const handleMappingChange = (field: keyof ProductFieldMapping, keyName: string) => {
    if (!fieldMapping || !rawPayload) return;
    const nextMap: ProductFieldMapping = { ...fieldMapping, [field]: keyName };
    setFieldMapping(nextMap);
    const remapped = normalizeProductsWithMapping(rawPayload, nextMap);
    setDetectedFormat(remapped.detectedFormat);
    setFetchedDrafts(remapped.items);
  };

  const handleImportDrafts = async () => {
    if (fetchedDrafts.length === 0) return;
    setSyncNotice(null);
    try {
      const mapped = draftsToInventoryProducts(fetchedDrafts, workspace.ownerId);
      let added = 0;
      let updated = 0;
      let removedDuplicates = 0;
      let nextProducts: Product[] = products;
      if (onSaveProductsBatch) {
        const res = await onSaveProductsBatch(mapped);
        added = res.addedCount;
        updated = res.updatedCount;
        removedDuplicates = res.removedDuplicatesCount;
        nextProducts = res.nextProducts;
      } else {
        const existingSkus = new Set(products.map((p) => p.sku.trim().toLowerCase()));
        for (const item of mapped) {
          if (existingSkus.has(item.sku.trim().toLowerCase())) updated += 1;
          else added += 1;
          await onSaveProduct(item);
        }
        nextProducts = [
          ...mapped,
          ...products.filter((existing) => !mapped.some((m) => m.id === existing.id || m.sku.toLowerCase() === existing.sku.toLowerCase())),
        ];
      }
      const lastSync = new Date().toISOString();
      await onUpdateWorkspace({
        productApiUrl: importMode === 'api' ? apiUrl.trim() : workspace.productApiUrl,
        productApiLastSyncAt: lastSync,
        productApiSyncInterval: syncInterval,
      });
      await syncShopToServer(nextProducts, widgetKey);
      await recordSyncHistory({
        source: fetchedSource,
        status: validation.warningCount > 0 ? 'warning' : 'success',
        added,
        updated,
        failed: 0,
        note: `${mapped.length} unique items synced (+${added} new, ↻${updated} updated${removedDuplicates > 0 ? `, -${removedDuplicates} dupes removed` : ''})`,
      });
      showToast(
        t(
          lang,
          `${mapped.length}টি ইউনিক প্রোডাক্ট ইনভেন্টরি ও AI-তে সিঙ্ক হয়েছে (+${added} নতুন, ↻${updated} আপডেট)!`,
          `Synced ${mapped.length} unique products (+${added} new, ↻${updated} updated) into Inventory & Live AI.`
        ),
        4000
      );
      setFetchedDrafts([]);
      setRawPayload(null);
      setShowMapper(false);
    } catch (err) {
      setFetchError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleSaveEcommerce = async () => {
    setEcommerceBusy(true);
    setEcommerceResult(null);
    try {
      const resp = await apiFetch('/api/integrations/ecommerce/connect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          widgetKey,
          shopifyDomain: shopifyDomain.trim(),
          shopifyToken: shopifyToken.trim() || undefined,
          wooCommerceUrl: wooCommerceUrl.trim(),
          wooConsumerKey: wooConsumerKey.trim() || undefined,
          wooConsumerSecret: wooConsumerSecret.trim() || undefined,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Could not save store credentials.');
      await onUpdateWorkspace({
        shopifyDomain: shopifyDomain.trim(),
        wooCommerceUrl: wooCommerceUrl.trim(),
        productApiLastSyncAt: new Date().toISOString(),
      });
      setShopifyToken('');
      setWooConsumerKey('');
      setWooConsumerSecret('');
      const msg = t(
        lang,
        `শপিফাই ও উকমার্স কানেকশন সেভ হয়েছে (Shopify token: ${data.shopifySecretConfigured ? '✓' : '—'}, Woo keys: ${data.wooSecretConfigured ? '✓' : '—'})।`,
        `Saved store links (Shopify token: ${data.shopifySecretConfigured ? 'active' : 'not set'}, Woo keys: ${data.wooSecretConfigured ? 'active' : 'not set'}).`
      );
      setEcommerceResult({ ok: true, msg });
      await recordSyncHistory({
        source: shopifyDomain.trim() ? 'shopify' : 'woocommerce',
        status: 'success',
        added: 0,
        updated: products.length,
        failed: 0,
        note: 'Two-way credentials saved & catalog queued',
      });
      showToast(msg);
    } catch (err) {
      setEcommerceResult({ ok: false, msg: err instanceof Error ? err.message : String(err) });
    } finally {
      setEcommerceBusy(false);
    }
  };

  const handleTestEcommerce = async (platform: 'shopify' | 'woocommerce') => {
    setEcommerceBusy(true);
    setEcommerceResult(null);
    try {
      const resp = await apiFetch('/api/integrations/ecommerce/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          widgetKey,
          platform,
          url: platform === 'shopify' ? shopifyDomain.trim() : wooCommerceUrl.trim(),
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Connection test failed.');
      setEcommerceResult({ ok: true, msg: `${data.message} (${data.latencyMs}ms)` });
    } catch (err) {
      setEcommerceResult({ ok: false, msg: err instanceof Error ? err.message : String(err) });
    } finally {
      setEcommerceBusy(false);
    }
  };

  const handleSendPreviewChat = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = previewInput.trim();
    if (!text || previewBusy) return;
    setPreviewInput('');
    const nextHist = [...previewMsgs, { sender: 'customer' as const, text }];
    setPreviewMsgs(nextHist);
    setPreviewBusy(true);
    try {
      await syncShopToServer(products, widgetKey);
      const resp = await fetch('/api/public/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          shopKey: widgetKey,
          message: text,
          history: nextHist.slice(-6).map((m) => ({ sender: m.sender, text: m.text })),
          pageContext: previewPageContext.trim()
            ? {
                url: `${allowedDomain || 'https://myshop.com'}/products/active`,
                title: previewPageContext.trim(),
                productName: previewPageContext.trim(),
              }
            : undefined,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Chat failed.');
      setPreviewMsgs((prev) => [
        ...prev,
        { sender: 'ai', text: data.reply, matchedProduct: data.matchedProduct },
      ]);
    } catch (err) {
      setPreviewMsgs((prev) => [
        ...prev,
        {
          sender: 'ai',
          text: `Error: ${err instanceof Error ? err.message : String(err)}`,
        },
      ]);
    } finally {
      setPreviewBusy(false);
    }
  };

  const issueLabel = (issue: string) => {
    if (issue === 'missing_image') return t(lang, 'ছবি নেই', 'No image');
    if (issue === 'zero_price') return t(lang, 'দাম ০', 'Zero price');
    if (issue === 'zero_stock') return t(lang, 'স্টক ০', 'Zero stock');
    return t(lang, 'SKU নেই', 'No SKU');
  };

  return (
    <div className="space-y-8">
      {syncNotice && (
        <div className="px-4 py-3 rounded-2xl bg-[#c4eed0] text-[#072711] text-sm flex items-center justify-between gap-2">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            {syncNotice}
          </span>
          <button type="button" onClick={() => setSyncNotice(null)} aria-label="Dismiss">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* 0. Social & Messaging Channels: Health Ping, AI Rules & Multimodal Tester (#1, #2, #15) */}
      <ChannelIntegrationsSection
        lang={lang}
        workspace={workspace}
        products={products}
        kb={kb}
        widgetKey={widgetKey}
        onUpdateWorkspace={onUpdateWorkspace}
        onSyncCatalog={syncShopToServer}
        onSyncPendingWebhooks={onSyncPendingWebhooks}
        onPushToInbox={onPushToInbox}
        onSyncFacebookCatalog={(opts) => {
          setImportMode('fb_catalog');
          if (opts?.catalogId) setFbCatalogId(opts.catalogId);
          setTimeout(() => {
            document.getElementById('product-sync-hub')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }, 80);
          void handleFetchFacebookCatalog(opts);
        }}
      />

      {/* 1. Pay-As-You-Go Credit Wallet & Storefront Access Banner (No Monthly Lock-In) */}
      <section className="space-y-4">
        <div className="rounded-3xl bg-[#eef2f8] border border-[#d3e3fd] p-5 sm:p-6 space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <span className="w-11 h-11 rounded-2xl bg-[#0b57d0] text-white flex items-center justify-center shrink-0">
                <CreditCard className="w-5 h-5" />
              </span>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-semibold text-[#041e49]">
                    {t(lang, 'বিলিং মোড:', 'Billing Mode:')}{' '}
                    <span>{LEGACY_PLAN_SUMMARY[currentPlan]}</span>
                  </p>
                  <span className="px-2.5 py-0.5 rounded-full bg-white border border-[#c2d7fa] text-[11px] font-semibold text-[#0b57d0]">
                    {usingCustomModel
                      ? t(lang, `নিজস্ব AI মডেল · ৳${PAYG_RATES.customByokInfraRateBdt}/রিপ্লাই`, `Custom BYOK Model · ৳${PAYG_RATES.customByokInfraRateBdt}/reply`)
                      : t(lang, `প্ল্যাটফর্ম AI মডেল · ৳${PAYG_RATES.platformModelRateBdt}/রিপ্লাই`, `Platform AI Model · ৳${PAYG_RATES.platformModelRateBdt}/reply`)}
                  </span>
                </div>
                <p className="text-xs text-[#444746] mt-1">
                  {t(
                    lang,
                    `মাসিক ফিক্সড প্ল্যান ছাড়া সরাসরি ব্যবহার অনুযায়ী বিল (AWS/DigitalOcean স্টাইল) · আনলিমিটেড ওয়েবসাইট ডোমেইন ও Product API সিঙ্ক চালু · সর্বশেষ সিঙ্ক: ${workspace.productApiLastSyncAt ? new Date(workspace.productApiLastSyncAt).toLocaleString() : 'এখনো হয়নি'}`,
                    `No monthly fixed plan — metered credit billing (AWS/DigitalOcean style) · Unlimited website domains & live Product API sync included · Last Sync: ${workspace.productApiLastSyncAt ? new Date(workspace.productApiLastSyncAt).toLocaleString() : 'Not yet synced'}`
                  )}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {currentPlan !== 'payg' && (
                <button
                  type="button"
                  onClick={() => void handleSwitchToPayg()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#146c2e] text-white text-xs font-medium hover:opacity-95"
                >
                  {t(lang, 'PAYG মোডে সুইচ করুন', 'Switch to PAYG')}
                </button>
              )}
              {onNavigate && (
                <>
                  <button
                    type="button"
                    onClick={() => onNavigate('agent')}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#0b57d0] hover:bg-[#0842a0] text-white text-xs font-medium"
                  >
                    {t(lang, 'ক্রেডিট ডিপোজিট / PAYG বিলিং', 'Deposit Credits / PAYG')}
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('accounting')}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-white border border-[#c2d7fa] hover:bg-[#d3e3fd] text-[#041e49] text-xs font-medium"
                  >
                    {t(lang, 'অ্যাকাউন্টিং ও খরচ', 'Accounting & Ledger')}
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('orders')}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-white border border-[#c2d7fa] hover:bg-[#d3e3fd] text-[#041e49] text-xs font-medium"
                  >
                    {t(lang, 'অর্ডার ও ইনভয়েস', 'Orders & Invoices')}
                  </button>
                </>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
            <div className="p-3.5 rounded-2xl bg-white border border-[#d3e3fd]">
              <p className="text-[11px] text-[#5f6368]">{t(lang, 'অবশিষ্ট AI ক্রেডিট', 'Remaining AI Credits')}</p>
              <p className="text-lg font-bold font-mono tabular-nums text-[#0b57d0] mt-0.5">
                {remainingCredits.toLocaleString()}
              </p>
              <p className="text-[11px] text-[#5f6368]">
                {t(lang, 'প্রিপেইড ব্যালেন্স:', 'Prepaid Balance:')} {formatTaka(prepaidBalanceBdt)}
              </p>
            </div>
            <div className="p-3.5 rounded-2xl bg-white border border-[#d3e3fd]">
              <p className="text-[11px] text-[#5f6368]">{t(lang, 'ওয়েবসাইট ও API অ্যাক্সেস', 'Widget & API Access')}</p>
              <p className="text-lg font-bold text-[#1f1f1f] mt-0.5">
                {t(lang, 'আনলিমিটেড ডোমেইন', 'Unlimited Domains')}
              </p>
              <p className="text-[11px] text-[#5f6368]">
                {t(lang, 'লাইভ REST API, Webhook, Sheets ও Meta সিঙ্ক সক্রিয়', 'REST API, Webhooks, Sheets & Meta sync unlocked')}
              </p>
            </div>
            <div className="p-3.5 rounded-2xl bg-white border border-[#d3e3fd]">
              <p className="text-[11px] text-[#5f6368]">{t(lang, 'পেমেন্ট মাধ্যম', 'Supported Payments')}</p>
              <p className="text-lg font-bold text-[#146c2e] mt-0.5">Cash · bKash · Nagad</p>
              <p className="text-[11px] text-[#5f6368]">
                {t(lang, 'যেকোনো সময় ক্রেডিট কিনুন অথবা মাসের শেষে বিল দিন', 'Prepay credits anytime or settle metered spend at month-end')}
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* 2. Product Sync Hub: API / Google Sheets / CSV / Meta FB Catalog + Smart Field Mapper + Validation + Auto-Sync & Log */}
      <section id="product-sync-hub" className="bg-white rounded-3xl border border-[#e0e3e7] p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-[18px] font-semibold text-[#1f1f1f]">
              {t(lang, 'প্রোডাক্ট API, Sheets, CSV ও FB Catalog সিঙ্ক', 'Product API, Sheets, CSV & FB Catalog Sync')}
            </h3>
            <p className="text-xs text-[#444746] mt-0.5">
              {t(
                lang,
                'REST API, পাবলিক Google Sheet অথবা CSV ফাইল থেকে প্রোডাক্ট এনে ফিল্ড ম্যাপ, ভ্যালিডেশন ও লাইভ AI-তে সিঙ্ক করুন।',
                'Import products from a JSON API, public Google Sheet URL, or CSV upload with smart field mapping and validation.'
              )}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1.5 text-xs text-[#444746]">
              <span>{t(lang, 'অটো-সিঙ্ক:', 'Auto-Sync:')}</span>
              <select
                value={syncInterval}
                onChange={async (e) => {
                  const next = e.target.value as SyncInterval;
                  setSyncInterval(next);
                  await onUpdateWorkspace({ productApiSyncInterval: next });
                }}
                className="h-8 px-2.5 rounded-full border border-[#c4c7c5] bg-white text-xs font-medium text-[#1f1f1f]"
              >
                <option value="manual">{t(lang, 'ম্যানুয়াল', 'Manual')}</option>
                <option value="1h">{t(lang, 'প্রতি ১ ঘণ্টা', 'Every 1h')}</option>
                <option value="6h">{t(lang, 'প্রতি ৬ ঘণ্টা', 'Every 6h')}</option>
                <option value="24h">{t(lang, 'প্রতি ২৪ ঘণ্টা', 'Every 24h')}</option>
              </select>
            </label>
          </div>
        </div>

        {/* Source Switcher Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-full bg-[#eef2f8] border border-[#e0e3e7]">
            {(
              [
                { id: 'api', labelEn: 'REST API', labelBn: 'REST API' },
                { id: 'sheets', labelEn: 'Google Sheets', labelBn: 'Google Sheets' },
                { id: 'csv', labelEn: 'CSV Upload', labelBn: 'CSV আপলোড' },
                { id: 'fb_catalog', labelEn: 'Meta / FB Catalog', labelBn: 'FB Catalog' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setImportMode(tab.id);
                  setFetchError(null);
                }}
                className={`px-3.5 py-1 rounded-full text-xs font-medium transition-colors ${
                  importMode === tab.id
                    ? 'bg-white text-[#0b57d0] shadow-xs'
                    : 'text-[#444746] hover:text-[#1f1f1f]'
                }`}
              >
                {lang === 'bn' ? tab.labelBn : tab.labelEn}
              </button>
            ))}
          </div>

          {importMode === 'api' && (
            <button
              type="button"
              onClick={() => setApiUrl('/api/demo/external-products')}
              className="px-3.5 py-1.5 rounded-full bg-[#eef2f8] text-xs font-medium text-[#0b57d0] hover:bg-[#d3e3fd] whitespace-nowrap"
            >
              {t(lang, 'ডেমো শপ API ব্যবহার করুন', 'Use Demo Store API')}
            </button>
          )}
        </div>

        {importMode === 'api' && (
          <form onSubmit={handleFetchProducts} className="grid grid-cols-1 md:grid-cols-12 gap-3">
            <label className="md:col-span-6 space-y-1">
              <span className="text-xs font-medium text-[#444746]">Product List API URL</span>
              <input
                required
                value={apiUrl}
                onChange={(e) => setApiUrl(e.target.value)}
                placeholder="https://yourshop.com/api/products"
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#c4c7c5] text-sm font-mono focus:outline-none focus:border-[#0b57d0]"
              />
            </label>
            <label className="md:col-span-4 space-y-1">
              <span className="text-xs font-medium text-[#444746]">
                {t(lang, 'Authorization Header (ঐচ্ছিক)', 'Authorization Header (Optional)')}
              </span>
              <input
                type="password"
                value={authHeader}
                onChange={(e) => setAuthHeader(e.target.value)}
                placeholder="Bearer your_token"
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#c4c7c5] text-sm font-mono focus:outline-none focus:border-[#0b57d0]"
              />
            </label>
            <div className="md:col-span-2 flex items-end">
              <button
                type="submit"
                disabled={fetching}
                className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-full bg-[#0b57d0] text-white text-sm font-medium hover:bg-[#0842a0] disabled:opacity-50 whitespace-nowrap"
              >
                <RefreshCw className={`w-4 h-4 ${fetching ? 'animate-spin' : ''}`} />
                {fetching ? t(lang, 'লোড...', 'Fetching...') : t(lang, 'Fetch API', 'Fetch API')}
              </button>
            </div>
          </form>
        )}

        {importMode === 'sheets' && (
          <form onSubmit={handleFetchGoogleSheet} className="grid grid-cols-1 md:grid-cols-12 gap-3">
            <label className="md:col-span-9 space-y-1">
              <span className="text-xs font-medium text-[#444746] inline-flex items-center gap-1.5">
                <FileSpreadsheet className="w-3.5 h-3.5 text-[#137333]" />
                {t(lang, 'পাবলিক Google Sheet লিংক বা CSV URL', 'Public Google Sheet Link or CSV URL')}
              </span>
              <input
                required
                value={sheetUrl}
                onChange={(e) => setSheetUrl(e.target.value)}
                placeholder="https://docs.google.com/spreadsheets/d/YOUR_SHEET_ID/edit#gid=0"
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#c4c7c5] text-sm font-mono focus:outline-none focus:border-[#0b57d0]"
              />
            </label>
            <div className="md:col-span-3 flex items-end">
              <button
                type="submit"
                disabled={fetching}
                className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-full bg-[#146c2e] text-white text-sm font-medium hover:opacity-95 disabled:opacity-50 whitespace-nowrap"
              >
                <RefreshCw className={`w-4 h-4 ${fetching ? 'animate-spin' : ''}`} />
                {fetching ? t(lang, 'সিঙ্ক...', 'Fetching...') : t(lang, 'Sheet লোড করুন', 'Fetch Sheet')}
              </button>
            </div>
          </form>
        )}

        {importMode === 'csv' && (
          <div className="p-5 rounded-2xl border-2 border-dashed border-[#c2d7fa] bg-[#f8faff] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <p className="text-sm font-semibold text-[#041e49]">
                {t(lang, 'লোকাল CSV ফাইল আপলোড করুন', 'Upload a Local Product CSV File')}
              </p>
              <p className="text-xs text-[#5f6368] mt-0.5">
                {t(
                  lang,
                  'কলাম হেডার যেমন: name, price, stock, sku, category, sizes, color, imageUrl',
                  'Expected headers: name, price, stock, sku, category, sizes, color, imageUrl (remappable after upload).'
                )}
              </p>
            </div>
            <label className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-full bg-[#0b57d0] hover:bg-[#0842a0] text-white text-xs font-medium cursor-pointer shrink-0">
              <Upload className="w-4 h-4" />
              {t(lang, 'CSV বেছে নিন', 'Choose CSV File')}
              <input type="file" accept=".csv,text/csv" onChange={handleCsvFileUpload} className="sr-only" />
            </label>
          </div>
        )}

        {importMode === 'fb_catalog' && (
          <div className="space-y-3">
            <div className="p-3 rounded-2xl bg-[#f3f6fc] border border-[#d3e3fd] flex flex-wrap items-center justify-between gap-2.5 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                {fbTokenSavedOnServer ? (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#e6f4ea] text-[#137333] font-semibold">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    {t(lang, 'টোকেন সার্ভারে সংরক্ষিত ✓', 'Token Stored on Server ✓')}
                  </span>
                ) : (
                  <span className="px-2.5 py-0.5 rounded-full bg-[#fef7e0] text-[#b06000] font-medium">
                    {t(lang, 'টোকেন একবার দিলেই সার্ভারে সেভ থাকবে', 'Enter token once to store permanently')}
                  </span>
                )}
                {fbCatalogId && (
                  <span className="font-mono text-[#041e49]">
                    Catalog: {fbCatalogId}
                  </span>
                )}
                {workspace.productApiLastSyncAt && (
                  <span className="text-[#5f6368]">
                    · {t(lang, 'সর্বশেষ সিঙ্ক:', 'Last sync:')}{' '}
                    {new Date(workspace.productApiLastSyncAt).toLocaleString([], {
                      month: 'short',
                      day: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={async () => {
                  const next: SyncInterval = syncInterval === '24h' ? 'manual' : '24h';
                  setSyncInterval(next);
                  await onUpdateWorkspace({ productApiSyncInterval: next });
                  showToast(
                    next === '24h'
                      ? t(lang, 'প্রতিদিন ১ বার অটো-সিঙ্ক চালু হয়েছে ✓', 'Daily 1x Auto-Sync enabled ✓')
                      : t(lang, 'দৈনিক অটো-সিঙ্ক বন্ধ করা হয়েছে', 'Daily Auto-Sync turned off')
                  );
                }}
                className={`px-3 py-1 rounded-full text-xs font-medium border transition-colors ${
                  syncInterval === '24h'
                    ? 'bg-[#146c2e] text-white border-[#146c2e]'
                    : 'bg-white text-[#1f1f1f] border-[#c4c7c5] hover:bg-[#eef2f8]'
                }`}
              >
                {syncInterval === '24h'
                  ? t(lang, 'প্রতিদিন ১ বার অটো-সিঙ্ক: চালু ✓', 'Daily 1x Auto-Sync: ON ✓')
                  : t(lang, 'প্রতিদিন ১ বার অটো-সিঙ্ক চালু করুন', 'Enable Daily 1x Auto-Sync')}
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleFetchFacebookCatalog({ autoImport: true });
              }}
              className="grid grid-cols-1 md:grid-cols-12 gap-3"
            >
              <label className="md:col-span-4 space-y-1">
                <span className="text-xs font-medium text-[#444746]">
                  {t(lang, 'Meta Catalog ID (ঐচ্ছিক)', 'Meta Catalog ID (Optional)')}
                </span>
                <input
                  value={fbCatalogId}
                  onChange={(e) => setFbCatalogId(e.target.value)}
                  placeholder={t(lang, 'ফাঁকা রাখলে Page থেকে অটো-ডিটেক্ট', 'Auto-detect from FB Page')}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#c4c7c5] text-sm font-mono focus:outline-none focus:border-[#0b57d0]"
                />
              </label>
              <label className="md:col-span-5 space-y-1">
                <span className="text-xs font-medium text-[#444746]">
                  {t(lang, 'Page / System User Token (সার্ভারে সেভ থাকবে)', 'Access Token (Saved encrypted on server)')}
                </span>
                <input
                  type="password"
                  value={fbCatalogToken}
                  onChange={(e) => setFbCatalogToken(e.target.value)}
                  placeholder={
                    fbTokenSavedOnServer
                      ? t(lang, '✓ সংরক্ষিত টোকেন ব্যবহৃত হবে (বদলাতে নতুন দিন)', '✓ Saved server token active (leave blank to reuse)')
                      : 'EAA... (catalog_management)'
                  }
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#c4c7c5] text-sm font-mono focus:outline-none focus:border-[#0b57d0]"
                />
              </label>
              <div className="md:col-span-3 flex items-end gap-2">
                <button
                  type="submit"
                  disabled={fetching}
                  className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-full bg-[#0b57d0] text-white text-xs font-medium hover:bg-[#0842a0] disabled:opacity-50 whitespace-nowrap"
                >
                  <RefreshCw className={`w-4 h-4 ${fetching ? 'animate-spin' : ''}`} />
                  {fetching ? t(lang, 'সিঙ্ক হচ্ছে...', 'Syncing...') : t(lang, 'সিঙ্ক করে ইনভেন্টরিতে নিন', 'Sync to Inventory')}
                </button>
              </div>
            </form>
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#5f6368]">
              <span>
                {t(
                  lang,
                  'ডুপ্লিকেট ছাড়াই একই SKU আপডেট করে সরাসরি ইনভেন্টরিতে সিঙ্ক হবে এবং টোকেন সার্ভারে সংরক্ষিত থাকবে।',
                  'Updates existing SKUs in place without duplicates, syncs directly into Inventory, and saves token on server.'
                )}
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={fetching}
                  onClick={() => void handleFetchFacebookCatalog({ autoImport: false })}
                  className="px-3.5 py-1.5 rounded-full border border-[#c4c7c5] bg-white hover:bg-[#f3f6fc] text-[#1f1f1f] font-medium whitespace-nowrap"
                >
                  {t(lang, 'প্রিভিউ দেখুন', 'Fetch Preview')}
                </button>
                <button
                  type="button"
                  disabled={fetching}
                  onClick={() => void handleFetchFacebookCatalog({ demoMode: true })}
                  className="px-3.5 py-1.5 rounded-full bg-[#eef2f8] hover:bg-[#d3e3fd] text-[#0b57d0] font-medium whitespace-nowrap"
                >
                  {t(lang, 'ডেমো FB ক্যাটালগ প্রিভিউ', 'Preview Demo Catalog')}
                </button>
              </div>
            </div>
            {fbCatalogInfo && (
              <div className="p-3 rounded-2xl bg-[#e6f4ea] text-[#137333] text-xs">{fbCatalogInfo}</div>
            )}
          </div>
        )}

        {fetchError && (
          <div className="p-3 rounded-2xl bg-[#f9dedc] text-[#b3261e] text-xs">{fetchError}</div>
        )}

        {/* Smart JSON Field Mapper (#5) + Product Validation & Preview Table (#6) */}
        {fetchedDrafts.length > 0 && (
          <div className="space-y-3 pt-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-sm font-medium text-[#1f1f1f]">
                  {fetchedDrafts.length} {t(lang, 'টি প্রোডাক্ট পাওয়া গেছে', 'products ready')} ·{' '}
                  <span className="text-xs text-[#5f6368] font-mono">{detectedFormat}</span>
                </p>
                <span className="px-2 py-0.5 rounded-full bg-[#e6f4ea] text-[#137333] text-[11px] font-medium">
                  {validation.validCount} {t(lang, 'টি বৈধ', 'Valid')}
                </span>
                {validation.warningCount > 0 && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#fef7e0] text-[#b06000] text-[11px] font-medium">
                    <AlertTriangle className="w-3 h-3" />
                    {validation.warningCount} {t(lang, 'টি সতর্কতা', 'Warnings')}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {availableKeys.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowMapper((s) => !s)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border border-[#c4c7c5] bg-white hover:bg-[#f3f6fc] text-xs font-medium text-[#1f1f1f]"
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5 text-[#0b57d0]" />
                    {showMapper
                      ? t(lang, 'ফিল্ড ম্যাপার লুকান', 'Hide Field Mapper')
                      : t(lang, 'ফিল্ড ম্যাপ করুন', 'Map Fields')}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void handleImportDrafts()}
                  className="px-4 py-2 rounded-full bg-[#146c2e] text-white text-xs font-medium hover:opacity-95"
                >
                  {t(lang, 'ইনভেন্টরি ও AI-তে ইমপোর্ট করুন', 'Import to Inventory & Live AI')}
                </button>
              </div>
            </div>

            {showMapper && fieldMapping && availableKeys.length > 0 && (
              <div className="p-4 rounded-2xl bg-[#f3f6fc] border border-[#d3e3fd] space-y-2.5">
                <p className="text-xs font-semibold text-[#041e49]">
                  {t(lang, 'স্মার্ট JSON / CSV ফিল্ড ম্যাপার', 'Smart JSON / CSV Field Mapper')}
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
                  {MAPPING_FIELDS.map((field) => (
                    <label key={field.key} className="block space-y-1">
                      <span className="text-[11px] font-medium text-[#444746]">
                        {lang === 'bn' ? field.labelBn : field.labelEn}
                      </span>
                      <select
                        value={fieldMapping[field.key]}
                        onChange={(e) => handleMappingChange(field.key, e.target.value)}
                        className="w-full h-8 px-2 rounded-lg border border-[#c4c7c5] bg-white text-xs font-mono"
                      >
                        <option value="">{t(lang, '(স্বয়ংক্রিয়)', '(auto)')}</option>
                        {availableKeys.map((k) => (
                          <option key={k} value={k}>
                            {k}
                          </option>
                        ))}
                      </select>
                    </label>
                  ))}
                </div>
              </div>
            )}

            <div className="overflow-x-auto border border-[#e0e3e7] rounded-2xl">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-[#f8f9fa] text-[#444746] border-b border-[#e0e3e7]">
                  <tr>
                    <th className="py-2.5 px-3">SKU</th>
                    <th className="py-2.5 px-3">{t(lang, 'নাম', 'Name')}</th>
                    <th className="py-2.5 px-3 text-right">{t(lang, 'দাম', 'Price')}</th>
                    <th className="py-2.5 px-3 text-right">{t(lang, 'স্টক', 'Stock')}</th>
                    <th className="py-2.5 px-3">{t(lang, 'সাইজ', 'Sizes')}</th>
                    <th className="py-2.5 px-3">{t(lang, 'ভ্যালিডেশন', 'Status')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#eef0f2]">
                  {validation.results.map(({ draft, issues, isValid }) => (
                    <tr key={draft.id}>
                      <td className="py-2.5 px-3 font-mono">{draft.sku || '—'}</td>
                      <td className="py-2.5 px-3 font-medium text-[#1f1f1f]">{draft.name}</td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">{formatTaka(draft.price)}</td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">{draft.stock}</td>
                      <td className="py-2.5 px-3 text-[#444746]">{draft.sizes || '—'}</td>
                      <td className="py-2.5 px-3">
                        {isValid ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#e6f4ea] text-[#137333] text-[10px] font-semibold">
                            <Check className="w-3 h-3" />
                            OK
                          </span>
                        ) : (
                          <div className="flex flex-wrap gap-1">
                            {issues.map((issue) => (
                              <span
                                key={issue}
                                className="px-2 py-0.5 rounded-full bg-[#fef7e0] text-[#b06000] text-[10px] font-medium"
                              >
                                {issueLabel(issue)}
                              </span>
                            ))}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Sync History Log Table (#4) */}
        <div className="pt-4 border-t border-[#e0e3e7] space-y-2.5">
          <div className="flex items-center justify-between">
            <h4 className="text-sm font-semibold text-[#1f1f1f] flex items-center gap-1.5">
              <History className="w-4 h-4 text-[#0b57d0]" />
              {t(lang, 'সিঙ্ক হিস্ট্রি লগ', 'Sync History Log')}
            </h4>
            <span className="text-[11px] text-[#5f6368] font-mono">
              {syncHistory.length} {t(lang, 'টি রেকর্ড', 'entries')}
            </span>
          </div>
          {syncHistory.length === 0 ? (
            <p className="text-xs text-[#5f6368]">
              {t(lang, 'এখনো কোনো সিঙ্ক রেকর্ড হয়নি। API, Google Sheet বা CSV সিঙ্ক করলে এখানে দেখা যাবে।', 'No sync runs recorded yet. Import from API, Google Sheets, or CSV to see logs here.')}
            </p>
          ) : (
            <div className="overflow-x-auto border border-[#e0e3e7] rounded-2xl">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-[#f8f9fa] text-[#444746] border-b border-[#e0e3e7]">
                  <tr>
                    <th className="py-2 px-3 whitespace-nowrap">{t(lang, 'সময়', 'Time')}</th>
                    <th className="py-2 px-3 whitespace-nowrap">{t(lang, 'উৎস', 'Source')}</th>
                    <th className="py-2 px-3 whitespace-nowrap">{t(lang, 'অবস্থা', 'Status')}</th>
                    <th className="py-2 px-3 text-right whitespace-nowrap">+{t(lang, 'নতুন', 'Add')} / ↻{t(lang, 'আপডেট', 'Upd')}</th>
                    <th className="py-2 px-3">{t(lang, 'নোট', 'Note')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#eef0f2]">
                  {syncHistory.slice(0, 6).map((log) => (
                    <tr key={log.id}>
                      <td className="py-2 px-3 font-mono text-[#5f6368] whitespace-nowrap">
                        {new Date(log.createdAt).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                      </td>
                      <td className="py-2 px-3 font-medium text-[#1f1f1f] whitespace-nowrap">{log.source.replace('_', ' ')}</td>
                      <td className="py-2 px-3 whitespace-nowrap">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                            log.status === 'success'
                              ? 'bg-[#e6f4ea] text-[#137333]'
                              : log.status === 'warning'
                                ? 'bg-[#fef7e0] text-[#b06000]'
                                : 'bg-[#fce8e6] text-[#b3261e]'
                          }`}
                        >
                          {log.status}
                        </span>
                      </td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums">
                        +{log.added} / {log.updated}
                      </td>
                      <td className="py-2 px-3 text-[#5f6368]">{log.note}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Required Product List API Response JSON Schema */}
        <div className="pt-4 border-t border-[#e0e3e7] space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h4 className="text-sm font-semibold text-[#1f1f1f]">
                {t(lang, 'Product List API রেসপন্স ফরম্যাট (JSON)', 'Expected Product List API Response Format')}
              </h4>
              <p className="text-xs text-[#5f6368]">
                {t(
                  lang,
                  'বাধ্যতামূলক ফিল্ড: name, price, stock · ঐচ্ছিক: id, sku, category, sizes, color, imageUrl, description, productUrl (WooCommerce/Shopify ফরম্যাটও অটো-সাপোর্ট করে)।',
                  'Required: name, price, stock · Optional: id, sku, category, sizes, color, imageUrl, description, productUrl (WooCommerce & Shopify shapes also auto-mapped).'
                )}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleCopy('schema', RECOMMENDED_PRODUCT_API_RESPONSE)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-[#c4c7c5] text-xs font-medium text-[#1f1f1f] hover:bg-[#f3f6fc] shrink-0"
            >
              {copiedKey === 'schema' ? <Check className="w-3.5 h-3.5 text-[#146c2e]" /> : <Copy className="w-3.5 h-3.5" />}
              {copiedKey === 'schema' ? t(lang, 'কপি হয়েছে', 'Copied') : t(lang, 'JSON কপি', 'Copy JSON')}
            </button>
          </div>
          <pre className="p-4 rounded-2xl bg-[#f3f6fc] border border-[#e0e3e7] text-xs font-mono text-[#1f1f1f] overflow-x-auto leading-relaxed">
            {RECOMMENDED_PRODUCT_API_RESPONSE}
          </pre>
        </div>
      </section>

      {/* 2b. Meta & Omnichannel Commerce Suite (Stock Push, WA Catalog, FB Post Import, Variant Sync) */}
      <MetaCommerceSuiteSection
        lang={lang}
        workspace={workspace}
        products={products}
        widgetKey={widgetKey}
        onSaveProduct={onSaveProduct}
        onUpdateWorkspace={onUpdateWorkspace}
        onRecordSync={recordSyncHistory}
        onNotice={(msg) => showToast(msg)}
      />

      {/* 3. Widget Design & Branding Studio + Multi-Domain + Key Rotation + Fixed Embed Script Box (#8, #9, #10, #11) */}
      <WidgetCustomizerSection
        lang={lang}
        workspace={workspace}
        widgetKey={widgetKey}
        allowedDomain={allowedDomain}
        onAllowedDomainChange={setAllowedDomain}
        onUpdateWorkspace={onUpdateWorkspace}
        onSyncCatalog={(nextKey, nextDomain) => syncShopToServer(products, nextKey || widgetKey, nextDomain ?? allowedDomain)}
        onOpenPreviewModal={() => setPreviewOpen(true)}
        onNotice={(msg) => showToast(msg)}
      />

      {/* 4. Shopify & WooCommerce Two-Way API Sync with Server-Side Credentials (#12) */}
      <section className="bg-white rounded-3xl border border-[#e0e3e7] p-5 sm:p-6 space-y-5">
        <div>
          <h3 className="text-[18px] font-semibold text-[#1f1f1f] flex items-center gap-2">
            <RefreshCw className="w-4 h-4 text-[#0b57d0]" />
            {t(lang, 'শপিফাই ও উকমার্স টু-ওয়ে সিঙ্ক (Shopify & WooCommerce)', 'Shopify & WooCommerce Two-Way Sync')}
          </h3>
          <p className="text-xs text-[#444746] mt-0.5">
            {t(
              lang,
              'সার্ভার-সাইড API টোকেন যুক্ত করে রিয়েল-টাইমে কানেকশন টেস্ট ও প্রোডাক্ট/অর্ডার টু-ওয়ে সিঙ্ক চালান।',
              'Configure server-only API credentials, test connectivity live, and synchronize stock and orders bi-directionally.'
            )}
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="p-4 rounded-2xl bg-[#f8f9fa] border border-[#e0e3e7] space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#1f1f1f]">Shopify Store</span>
              <button
                type="button"
                disabled={ecommerceBusy || !shopifyDomain.trim()}
                onClick={() => void handleTestEcommerce('shopify')}
                className="px-3 py-1 rounded-full bg-white border border-[#c4c7c5] hover:bg-[#eef2f8] text-[11px] font-medium text-[#0b57d0] disabled:opacity-50"
              >
                {t(lang, 'কানেকশন টেস্ট', 'Test Connection')}
              </button>
            </div>
            <label className="block space-y-1">
              <span className="text-[11px] text-[#5f6368]">Store Domain (.myshopify.com)</span>
              <input
                value={shopifyDomain}
                onChange={(e) => setShopifyDomain(e.target.value)}
                placeholder="my-store.myshopify.com"
                className="w-full px-3 py-2 rounded-xl bg-white border border-[#c4c7c5] text-xs font-mono"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-[11px] text-[#5f6368]">
                {t(lang, 'Admin Access Token (সার্ভারে থাকবে)', 'Admin Access Token (Server-only)')}
              </span>
              <input
                type="password"
                value={shopifyToken}
                onChange={(e) => setShopifyToken(e.target.value)}
                placeholder="shpat_..."
                className="w-full px-3 py-2 rounded-xl bg-white border border-[#c4c7c5] text-xs font-mono"
              />
            </label>
          </div>

          <div className="p-4 rounded-2xl bg-[#f8f9fa] border border-[#e0e3e7] space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#1f1f1f]">WooCommerce REST v3</span>
              <button
                type="button"
                disabled={ecommerceBusy || !wooCommerceUrl.trim()}
                onClick={() => void handleTestEcommerce('woocommerce')}
                className="px-3 py-1 rounded-full bg-white border border-[#c4c7c5] hover:bg-[#eef2f8] text-[11px] font-medium text-[#0b57d0] disabled:opacity-50"
              >
                {t(lang, 'কানেকশন টেস্ট', 'Test Connection')}
              </button>
            </div>
            <label className="block space-y-1">
              <span className="text-[11px] text-[#5f6368]">Store URL</span>
              <input
                value={wooCommerceUrl}
                onChange={(e) => setWooCommerceUrl(e.target.value)}
                placeholder="https://mystore.com"
                className="w-full px-3 py-2 rounded-xl bg-white border border-[#c4c7c5] text-xs font-mono"
              />
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                type="password"
                value={wooConsumerKey}
                onChange={(e) => setWooConsumerKey(e.target.value)}
                placeholder="ck_... (Consumer Key)"
                aria-label="WooCommerce Consumer Key"
                className="w-full px-3 py-2 rounded-xl bg-white border border-[#c4c7c5] text-xs font-mono"
              />
              <input
                type="password"
                value={wooConsumerSecret}
                onChange={(e) => setWooConsumerSecret(e.target.value)}
                placeholder="cs_... (Consumer Secret)"
                aria-label="WooCommerce Consumer Secret"
                className="w-full px-3 py-2 rounded-xl bg-white border border-[#c4c7c5] text-xs font-mono"
              />
            </div>
          </div>
        </div>

        {ecommerceResult && (
          <div
            className={`px-3.5 py-2 rounded-xl text-xs ${
              ecommerceResult.ok ? 'bg-[#e6f4ea] text-[#137333]' : 'bg-[#f9dedc] text-[#b3261e]'
            }`}
          >
            {ecommerceResult.msg}
          </div>
        )}

        <div className="flex justify-end">
          <button
            type="button"
            disabled={ecommerceBusy}
            onClick={() => void handleSaveEcommerce()}
            className="px-6 py-2.5 rounded-full bg-[#0b57d0] text-white text-xs font-medium hover:bg-[#0842a0] disabled:opacity-50"
          >
            {t(lang, 'টু-ওয়ে সিঙ্ক সেভ ও রান করুন', 'Save & Run Two-Way Sync')}
          </button>
        </div>
      </section>

      {/* 5. WhatsApp Catalog & Payment Link Toggle */}
      <section className="bg-white rounded-3xl border border-[#e0e3e7] p-5 sm:p-6 space-y-4">
        <div>
          <h3 className="text-[18px] font-semibold text-[#1f1f1f] flex items-center gap-2">
            <MessageSquare className="w-4 h-4 text-[#0b57d0]" />
            {t(lang, 'হোয়াটসঅ্যাপ ক্যাটালগ ও পেমেন্ট লিংক (অ্যাডমিন টগল)', 'WhatsApp Catalog & Payment Links Toggle')}
          </h3>
          <p className="text-xs text-[#444746] mt-0.5">
            {t(
              lang,
              'চালু থাকলে কাস্টমার হোয়াটসঅ্যাপ ইনবক্স বা চ্যাট উইজেট থেকে সরাসরি প্রোডাক্ট ক্যাটালগ ব্রাউজ করে অর্ডার করতে পারবে এবং bKash/Nagad পেমেন্ট লিংক জেনারেট হবে।',
              'When enabled, customers can browse products via WhatsApp catalog directly in chat and receive bKash/Nagad payment links.'
            )}
          </p>
        </div>

        <label className="flex items-center justify-between p-4 rounded-2xl bg-[#f3f6fc] cursor-pointer">
          <div>
            <p className="text-sm font-semibold text-[#1f1f1f]">
              {t(lang, 'হোয়াটসঅ্যাপ ক্যাটালগ ও পেমেন্ট লিংক চালু রাখুন', 'Enable WhatsApp Catalog & Payment Links')}
            </p>
            <p className="text-xs text-[#444746] mt-0.5">
              {whatsappCatalogEnabled
                ? t(lang, 'বর্তমানে সক্রিয় আছে (Enabled)', 'Currently enabled for storefront & inbox')
                : t(lang, 'বর্তমানে বন্ধ আছে (Disabled)', 'Currently disabled')}
            </p>
          </div>
          <input
            type="checkbox"
            checked={whatsappCatalogEnabled}
            onChange={async (e) => {
              const val = e.target.checked;
              setWhatsappCatalogEnabled(val);
              await onUpdateWorkspace({ whatsappCatalogEnabled: val });
            }}
            className="w-5 h-5 accent-[#0b57d0]"
          />
        </label>
      </section>

      {/* 6. Meta Pixel & CAPI (#3), Courier/Payment/Alert Hub (#13), Outbound Webhooks (#14) */}
      <AdvancedIntegrationsSections
        lang={lang}
        workspace={workspace}
        widgetKey={widgetKey}
        onUpdateWorkspace={onUpdateWorkspace}
        onNavigate={onNavigate}
        onNotice={(msg) => showToast(msg)}
      />

      {/* Live Storefront Widget Preview Modal (with Page Context Simulation #10) */}
      {previewOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-md bg-white rounded-3xl border border-[#e0e3e7] overflow-hidden flex flex-col h-[600px]">
            <div className="px-5 py-3.5 bg-[#0b57d0] text-white flex items-center justify-between">
              <div>
                <p className="font-semibold text-[15px]">{workspace.businessName}</p>
                <p className="text-[11px] opacity-90">
                  {t(lang, 'এমবেডেড উইজেট প্রিভিউ · /api/public/chat', 'Embedded Widget Preview · /api/public/chat')}
                </p>
              </div>
              <button type="button" onClick={() => setPreviewOpen(false)} aria-label="Close widget preview">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="px-4 py-2 bg-[#eef2f8] border-b border-[#d3e3fd] flex items-center gap-2">
              <span className="text-[10px] font-semibold text-[#041e49] whitespace-nowrap">
                {t(lang, 'পেজ কনটেক্সট:', 'Page Context:')}
              </span>
              <input
                value={previewPageContext}
                onChange={(e) => setPreviewPageContext(e.target.value)}
                placeholder={t(lang, 'যেমন: প্রিমিয়াম পাঞ্জাবি', 'e.g. Active product page title')}
                className="flex-1 min-w-0 h-7 px-2.5 rounded-lg bg-white border border-[#c2d7fa] text-[11px]"
              />
            </div>
            <div className="flex-1 overflow-y-auto p-4 bg-[#f8f9fa] space-y-3">
              {previewMsgs.map((m, idx) => (
                <div key={idx} className={`flex flex-col ${m.sender === 'customer' ? 'items-end' : 'items-start'}`}>
                  <div
                    className={`max-w-[85%] px-3.5 py-2.5 rounded-2xl text-sm leading-relaxed ${
                      m.sender === 'customer'
                        ? 'bg-[#0b57d0] text-white rounded-tr-sm'
                        : 'bg-white border border-[#e0e3e7] text-[#1f1f1f] rounded-tl-sm'
                    }`}
                  >
                    <p className="whitespace-pre-wrap">{m.text}</p>
                    {m.matchedProduct && (
                      <div className="mt-2 p-2 rounded-xl bg-[#f3f6fc] text-xs text-[#1f1f1f]">
                        <p className="font-semibold">{m.matchedProduct.name}</p>
                        <p className="font-mono text-[#444746]">
                          {formatTaka(m.matchedProduct.price)} · Stock: {m.matchedProduct.stock}
                        </p>
                      </div>
                    )}
                  </div>
                </div>
              ))}
              {previewBusy && (
                <p className="text-xs text-[#5f6368] px-1">
                  {t(lang, 'Gemini সিঙ্ক করা প্রোডাক্ট থেকে উত্তর খুঁজছে...', 'Checking synced products...')}
                </p>
              )}
            </div>
            <form onSubmit={handleSendPreviewChat} className="p-3 border-t border-[#e0e3e7] flex gap-2 bg-white">
              <input
                value={previewInput}
                onChange={(e) => setPreviewInput(e.target.value)}
                placeholder={t(lang, 'প্রোডাক্টের দাম বা স্টক জিজ্ঞাসা করুন...', 'Ask about any synced product...')}
                className="flex-1 px-4 py-2 rounded-full border border-[#c4c7c5] text-sm focus:outline-none focus:border-[#0b57d0]"
              />
              <button
                type="submit"
                disabled={previewBusy || !previewInput.trim()}
                aria-label="Send widget message"
                className="p-2.5 rounded-full bg-[#0b57d0] text-white disabled:opacity-40"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
