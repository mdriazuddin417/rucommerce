import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Eye,
  Filter,
  Minus,
  Package,
  Pencil,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { KnowledgeEntry, LanguageCode, Product, WorkspaceProfile } from '../types';
import { t } from '../lib/i18n';
import { apiFetch } from '../lib/apiClient';
import { formatTaka } from '../utils/commerce';
import { buildInventoryCsv, triggerCsvDownload } from '../utils/commerceExtensions';
import { normalizeMetaCatalogProducts } from '../utils/facebookCatalog';
import { draftsToInventoryProducts } from '../utils/productApi';
import {
  filterAndSortInventory,
  planProductDeduplication,
  type InventorySortBy,
  type InventoryStockFilter,
} from '../utils/inventoryDedupe';

interface InventoryViewProps {
  lang: LanguageCode;
  workspace?: WorkspaceProfile;
  products: Product[];
  kb?: KnowledgeEntry[];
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
  onDeduplicateProducts?: () => Promise<{ removedCount: number; keptCount: number }>;
  onUpdateWorkspace?: (patch: Partial<WorkspaceProfile>) => Promise<void>;
  onDeleteProduct: (productId: string) => Promise<void>;
  onNavigateToIntegrations?: () => void;
}

const PAGE_SIZE = 48;

export function InventoryView({
  lang,
  workspace,
  products,
  kb = [],
  onSaveProduct,
  onSaveProductsBatch,
  onDeduplicateProducts,
  onUpdateWorkspace,
  onDeleteProduct,
  onNavigateToIntegrations,
}: InventoryViewProps) {
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Product | null>(null);
  const [viewingProduct, setViewingProduct] = useState<Product | null>(null);
  const [copiedSku, setCopiedSku] = useState(false);
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});

  // Filter, sort & pagination state
  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [stockFilter, setStockFilter] = useState<InventoryStockFilter>('all');
  const [sortBy, setSortBy] = useState<InventorySortBy>('recent');
  const [page, setPage] = useState(1);

  // Sync & deduplication feedback
  const [syncingFb, setSyncingFb] = useState(false);
  const [deduping, setDeduping] = useState(false);
  const [bannerNotice, setBannerNotice] = useState<{ ok: boolean; msg: string } | null>(null);

  // Add/edit form fields
  const [sku, setSku] = useState('');
  const [name, setName] = useState('');
  const [category, setCategory] = useState('Women Fashion');
  const [price, setPrice] = useState(1200);
  const [costPrice, setCostPrice] = useState(750);
  const [stock, setStock] = useState(10);
  const [lowStockThreshold, setLowStockThreshold] = useState(5);
  const [sizes, setSizes] = useState('S, M, L, XL');
  const [color, setColor] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [description, setDescription] = useState('');

  const dedupeSummary = useMemo(() => planProductDeduplication(products), [products]);

  const categories = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of products) {
      const cat = (p.category || 'General').trim() || 'General';
      counts.set(cat, (counts.get(cat) || 0) + 1);
    }
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  }, [products]);

  const stats = useMemo(() => {
    let inStock = 0;
    let lowStock = 0;
    let outOfStock = 0;
    let totalValue = 0;
    for (const p of products) {
      if (p.stock <= 0) {
        outOfStock += 1;
      } else {
        inStock += 1;
        if (p.stock <= p.lowStockThreshold) lowStock += 1;
      }
      totalValue += Math.max(0, p.price) * Math.max(0, p.stock);
    }
    return {
      total: products.length,
      uniqueCount: dedupeSummary.uniqueProducts.length,
      inStock,
      lowStock,
      outOfStock,
      totalValue,
    };
  }, [dedupeSummary.uniqueProducts.length, products]);

  const filtered = useMemo(
    () =>
      filterAndSortInventory(products, {
        search,
        category: selectedCategory,
        stockFilter,
        sortBy,
      }),
    [products, search, selectedCategory, stockFilter, sortBy]
  );

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  useEffect(() => {
    setPage(1);
  }, [search, selectedCategory, stockFilter, sortBy]);
  useEffect(() => {
    if (page > totalPages) setPage(totalPages);
  }, [page, totalPages]);

  const pagedProducts = useMemo(() => {
    const start = (page - 1) * PAGE_SIZE;
    return filtered.slice(start, start + PAGE_SIZE);
  }, [filtered, page]);

  const showBanner = (ok: boolean, msg: string, ms = 5000) => {
    setBannerNotice({ ok, msg });
    setTimeout(() => {
      setBannerNotice((cur) => (cur?.msg === msg ? null : cur));
    }, ms);
  };

  const openCreate = () => {
    setEditing(null);
    setSku(`DCH-${Math.floor(100 + Math.random() * 900)}`);
    setName('');
    setCategory('Women Fashion');
    setPrice(1200);
    setCostPrice(750);
    setStock(10);
    setLowStockThreshold(5);
    setSizes('S, M, L, XL');
    setColor('');
    setImageUrl('');
    setDescription('');
    setModalOpen(true);
  };

  const openEdit = (p: Product) => {
    setEditing(p);
    setSku(p.sku);
    setName(p.name);
    setCategory(p.category);
    setPrice(p.price);
    setCostPrice(typeof p.costPrice === 'number' ? p.costPrice : Math.round(p.price * 0.62));
    setStock(p.stock);
    setLowStockThreshold(p.lowStockThreshold);
    setSizes(p.sizes);
    setColor(p.color);
    setImageUrl(p.imageUrl || '');
    setDescription(p.description);
    setViewingProduct(null);
    setModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !sku.trim()) return;
    await onSaveProduct({
      id: editing?.id,
      sku: sku.trim(),
      name: name.trim(),
      category: category.trim(),
      price: Math.max(0, Number(price) || 0),
      costPrice: Math.max(0, Number(costPrice) || 0),
      stock: Math.max(0, Math.floor(Number(stock) || 0)),
      lowStockThreshold: Math.max(0, Math.floor(Number(lowStockThreshold) || 0)),
      sizes: sizes.trim(),
      color: color.trim(),
      imageUrl: imageUrl.trim(),
      description: description.trim(),
    });
    setModalOpen(false);
  };

  const adjustStock = async (p: Product, delta: number) => {
    const next = Math.max(0, p.stock + delta);
    const updated = await onSaveProduct({ ...p, stock: next });
    if (viewingProduct?.id === p.id) {
      setViewingProduct(updated);
    }
  };

  const handleCleanDuplicates = async () => {
    if (!onDeduplicateProducts || deduping) return;
    setDeduping(true);
    try {
      const res = await onDeduplicateProducts();
      if (workspace?.widgetKey) {
        const cleaned = dedupeSummary.uniqueProducts;
        await apiFetch('/api/integrations/sync-shop', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            widgetKey: workspace.widgetKey,
            businessName: workspace.businessName,
            agentTone: workspace.agentTone,
            defaultLang: workspace.defaultLang,
            deliveryInsideDhaka: workspace.deliveryInsideDhaka,
            deliveryOutsideDhaka: workspace.deliveryOutsideDhaka,
            allowedDomain: workspace.allowedDomain || '',
            products: cleaned,
            knowledgeBase: kb,
          }),
        }).catch(() => null);
      }
      showBanner(
        true,
        t(
          lang,
          `${res.removedCount}টি ডুপ্লিকেট প্রোডাক্ট পরিষ্কার করা হয়েছে! এখন ইউনিক প্রোডাক্ট: ${res.keptCount}টি।`,
          `Removed ${res.removedCount} duplicate products! Clean unique catalog: ${res.keptCount} items.`
        )
      );
    } catch (err) {
      showBanner(false, err instanceof Error ? err.message : 'Failed to clean duplicates.');
    } finally {
      setDeduping(false);
    }
  };

  const handleSyncFbCatalogNow = async () => {
    if (!workspace?.widgetKey || syncingFb) {
      onNavigateToIntegrations?.();
      return;
    }
    const fbCfg = workspace.channels?.facebook_page;
    setSyncingFb(true);
    try {
      const resp = await apiFetch('/api/integrations/facebook-catalog/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          widgetKey: workspace.widgetKey,
          pageId: fbCfg?.accountId || undefined,
          catalogId: fbCfg?.catalogId || undefined,
        }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        if (resp.status === 400 && onNavigateToIntegrations) {
          showBanner(
            false,
            t(
              lang,
              'প্রথমে Integrations → FB Catalog ট্যাবে একবার Token ও Catalog ID সংরক্ষণ করুন।',
              'Save your FB Catalog Token & ID once under Integrations → FB Catalog first.'
            )
          );
          onNavigateToIntegrations();
          return;
        }
        throw new Error(data.error || 'Facebook Catalog sync failed.');
      }
      const drafts = normalizeMetaCatalogProducts(data.products);
      if (drafts.length === 0) {
        throw new Error(
          t(lang, 'Facebook Catalog-এ কোনো প্রোডাক্ট পাওয়া যায়নি।', 'No products returned from FB Catalog.')
        );
      }
      const mapped = draftsToInventoryProducts(drafts, workspace.ownerId);
      let added = 0;
      let updated = 0;
      let removedDupes = 0;
      let nextProducts = products;
      if (onSaveProductsBatch) {
        const res = await onSaveProductsBatch(mapped);
        added = res.addedCount;
        updated = res.updatedCount;
        removedDupes = res.removedDuplicatesCount;
        nextProducts = res.nextProducts;
      } else {
        for (const item of mapped) {
          await onSaveProduct(item);
        }
        added = mapped.length;
      }
      if (onUpdateWorkspace) {
        await onUpdateWorkspace({ productApiLastSyncAt: new Date().toISOString() });
      }
      await apiFetch('/api/integrations/sync-shop', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          widgetKey: workspace.widgetKey,
          businessName: workspace.businessName,
          agentTone: workspace.agentTone,
          defaultLang: workspace.defaultLang,
          deliveryInsideDhaka: workspace.deliveryInsideDhaka,
          deliveryOutsideDhaka: workspace.deliveryOutsideDhaka,
          allowedDomain: workspace.allowedDomain || '',
          products: nextProducts,
          knowledgeBase: kb,
        }),
      }).catch(() => null);
      showBanner(
        true,
        t(
          lang,
          `FB Catalog সিঙ্ক সম্পন্ন: ${drafts.length}টি ইউনিক প্রোডাক্ট (+${added} নতুন, ↻${updated} আপডেট${removedDupes > 0 ? `, -${removedDupes} ডুপ্লিকেট পরিষ্কার` : ''})।`,
          `FB Catalog synced: ${drafts.length} unique products (+${added} new, ↻${updated} updated${removedDupes > 0 ? `, -${removedDupes} duplicates cleaned` : ''}).`
        )
      );
    } catch (err) {
      showBanner(false, err instanceof Error ? err.message : String(err));
    } finally {
      setSyncingFb(false);
    }
  };

  const dailyAutoSyncOn = workspace?.productApiSyncInterval === '24h';
  const hasFilters = Boolean(search.trim() || selectedCategory !== 'all' || stockFilter !== 'all' || sortBy !== 'recent');

  return (
    <div className="space-y-4">
      {/* Duplicate Warning & Cleanup Banner */}
      {dedupeSummary.duplicateCount > 0 && (
        <div className="p-4 rounded-2xl bg-[#fef7e0] border border-[#f29900]/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-5 h-5 text-[#b06000] shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-semibold text-[#5f3700]">
                {t(
                  lang,
                  `ইনভেন্টরিতে ${dedupeSummary.duplicateCount}টি ডুপ্লিকেট প্রোডাক্ট পাওয়া গেছে (${stats.total}টি থেকে ${stats.uniqueCount}টি ইউনিক)`,
                  `Detected ${dedupeSummary.duplicateCount} duplicate entries (${stats.uniqueCount} unique SKUs out of ${stats.total})`
                )}
              </p>
              <p className="text-xs text-[#7a4b00] mt-0.5">
                {t(
                  lang,
                  'এক ক্লিকে অতিরিক্ত ডুপ্লিকেট কপিগুলো মুছে পরিষ্কার ইউনিক ক্যাটালগ রাখুন। ভবিষ্যতের সিঙ্কে আর ডুপ্লিকেট তৈরি হবে না।',
                  'Remove duplicate copies in one click while keeping the latest unique SKU records. Future catalog syncs update SKUs in place.'
                )}
              </p>
            </div>
          </div>
          {onDeduplicateProducts && (
            <button
              type="button"
              disabled={deduping}
              onClick={() => void handleCleanDuplicates()}
              className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-full bg-[#b06000] text-white text-xs font-semibold hover:bg-[#8d4d00] disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              <Sparkles className={`w-3.5 h-3.5 ${deduping ? 'animate-spin' : ''}`} />
              {deduping
                ? t(lang, 'পরিষ্কার হচ্ছে...', 'Cleaning...')
                : t(lang, 'ডুপ্লিকেট পরিষ্কার করুন', 'Clean Duplicates')}
            </button>
          )}
        </div>
      )}

      {bannerNotice && (
        <div
          className={`px-4 py-3 rounded-2xl text-xs font-medium flex items-center justify-between gap-2 ${
            bannerNotice.ok ? 'bg-[#e6f4ea] text-[#137333]' : 'bg-[#f9dedc] text-[#b3261e]'
          }`}
        >
          <span>{bannerNotice.msg}</span>
          <button
            type="button"
            onClick={() => setBannerNotice(null)}
            aria-label={t(lang, 'বার্তা বন্ধ করুন', 'Dismiss notice')}
            className="p-0.5 hover:opacity-70"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Top KPI Summary + Quick Sync Header */}
      <div className="bg-white rounded-2xl border border-[#e0e3e7] p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-4 text-xs">
          <div>
            <span className="text-[#5f6368]">{t(lang, 'মোট প্রোডাক্ট', 'Products')}</span>
            <p className="text-base font-bold font-mono tabular-nums text-[#1f1f1f]">{stats.total}</p>
          </div>
          <div className="h-7 w-px bg-[#e0e3e7]" />
          <div>
            <span className="text-[#5f6368]">{t(lang, 'স্টকে আছে', 'In Stock')}</span>
            <p className="text-base font-bold font-mono tabular-nums text-[#146c2e]">{stats.inStock}</p>
          </div>
          <div className="h-7 w-px bg-[#e0e3e7]" />
          <div>
            <span className="text-[#5f6368]">{t(lang, 'কম স্টক', 'Low Stock')}</span>
            <p className="text-base font-bold font-mono tabular-nums text-[#b06000]">{stats.lowStock}</p>
          </div>
          <div className="h-7 w-px bg-[#e0e3e7]" />
          <div>
            <span className="text-[#5f6368]">{t(lang, 'স্টক শেষ', 'Out of Stock')}</span>
            <p className="text-base font-bold font-mono tabular-nums text-[#b3261e]">{stats.outOfStock}</p>
          </div>
          <div className="h-7 w-px bg-[#e0e3e7] hidden sm:block" />
          <div className="hidden sm:block">
            <span className="text-[#5f6368]">{t(lang, 'মোট স্টক মূল্য', 'Stock Value')}</span>
            <p className="text-base font-bold font-mono tabular-nums text-[#0b57d0]">{formatTaka(stats.totalValue)}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onUpdateWorkspace && (
            <button
              type="button"
              onClick={async () => {
                const next = dailyAutoSyncOn ? 'manual' : '24h';
                await onUpdateWorkspace({ productApiSyncInterval: next });
                showBanner(
                  true,
                  next === '24h'
                    ? t(lang, 'প্রতিদিন ১ বার FB Catalog অটো-সিঙ্ক চালু হয়েছে ✓', 'Daily 1x FB Catalog auto-sync enabled ✓')
                    : t(lang, 'দৈনিক অটো-সিঙ্ক বন্ধ করা হয়েছে', 'Daily auto-sync paused')
                );
              }}
              className={`px-3 py-1.5 rounded-full text-xs font-medium border transition-colors whitespace-nowrap ${
                dailyAutoSyncOn
                  ? 'bg-[#e6f4ea] text-[#137333] border-[#137333]/30'
                  : 'bg-[#f8f9fa] text-[#444746] border-[#c4c7c5] hover:bg-[#eef2f8]'
              }`}
            >
              {dailyAutoSyncOn
                ? t(lang, 'দৈনিক ১ বার সিঙ্ক: চালু ✓', 'Daily 1x Sync: ON ✓')
                : t(lang, 'দৈনিক ১ বার সিঙ্ক চালু করুন', 'Enable Daily 1x Sync')}
            </button>
          )}
          <button
            type="button"
            disabled={syncingFb}
            onClick={() => void handleSyncFbCatalogNow()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[#eef2f8] border border-[#d3e3fd] text-xs font-semibold text-[#0b57d0] hover:bg-[#d3e3fd] disabled:opacity-60 whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncingFb ? 'animate-spin' : ''}`} />
            {syncingFb
              ? t(lang, 'সিঙ্ক হচ্ছে...', 'Syncing FB...')
              : t(lang, 'FB ক্যাটালগ সিঙ্ক নাউ', 'Sync FB Catalog')}
          </button>
          <button
            type="button"
            onClick={() => triggerCsvDownload('aipraktor-inventory.csv', buildInventoryCsv(filtered))}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white border border-[#c4c7c5] text-xs font-medium text-[#1f1f1f] hover:bg-[#f3f6fc] whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5 text-[#0b57d0]" />
            {t(lang, 'CSV এক্সপোর্ট', 'Export CSV')}
          </button>
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[#0b57d0] text-white text-xs font-medium hover:bg-[#0842a0] whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            {t(lang, 'নতুন প্রোডাক্ট', 'Add Product')}
          </button>
        </div>
      </div>

      {/* Amazon-style Search, Filter & Sort Toolbar */}
      <div className="bg-white rounded-2xl border border-[#e0e3e7] p-3.5 space-y-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label={t(lang, 'প্রোডাক্ট খুঁজুন', 'Search products')}
            placeholder={t(lang, 'SKU, পণ্যের নাম বা ক্যাটাগরি খুঁজুন...', 'Search SKU, title, or category...')}
            className="flex-1 min-w-[200px] px-3.5 py-2 rounded-xl bg-[#f8f9fa] border border-[#c4c7c5] text-sm focus:outline-none focus:bg-white focus:border-[#0b57d0]"
          />

          <label className="inline-flex items-center gap-1.5 text-xs text-[#444746]">
            <Filter className="w-3.5 h-3.5 text-[#5f6368]" />
            <select
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value)}
              aria-label={t(lang, 'ক্যাটাগরি ফিল্টার', 'Filter by category')}
              className="h-9 px-3 rounded-xl border border-[#c4c7c5] bg-white text-xs font-medium text-[#1f1f1f] max-w-[200px]"
            >
              <option value="all">
                {t(lang, `সব ক্যাটাগরি (${products.length})`, `All Categories (${products.length})`)}
              </option>
              {categories.map(([cat, count]) => (
                <option key={cat} value={cat}>
                  {cat} ({count})
                </option>
              ))}
            </select>
          </label>

          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as InventorySortBy)}
            aria-label={t(lang, 'সর্ট অর্ডার', 'Sort products')}
            className="h-9 px-3 rounded-xl border border-[#c4c7c5] bg-white text-xs font-medium text-[#1f1f1f]"
          >
            <option value="recent">{t(lang, 'সর্বশেষ যুক্ত', 'Sort: Featured / Recent')}</option>
            <option value="price_asc">{t(lang, 'দাম: কম থেকে বেশি', 'Price: Low to High')}</option>
            <option value="price_desc">{t(lang, 'দাম: বেশি থেকে কম', 'Price: High to Low')}</option>
            <option value="name_asc">{t(lang, 'নাম (A–Z)', 'Name: A to Z')}</option>
            <option value="stock_asc">{t(lang, 'স্টক: কম আগে', 'Stock: Low First')}</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'all', bn: `সব (${stats.total})`, en: `All (${stats.total})` },
                { id: 'in_stock', bn: `স্টকে আছে (${stats.inStock})`, en: `In Stock (${stats.inStock})` },
                { id: 'low_stock', bn: `কম স্টক (${stats.lowStock})`, en: `Low Stock (${stats.lowStock})` },
                { id: 'out_of_stock', bn: `স্টক শেষ (${stats.outOfStock})`, en: `Out of Stock (${stats.outOfStock})` },
              ] as const
            ).map((pill) => (
              <button
                key={pill.id}
                type="button"
                onClick={() => setStockFilter(pill.id)}
                className={`px-3 py-1 rounded-full text-xs font-medium transition-colors ${
                  stockFilter === pill.id
                    ? 'bg-[#0b57d0] text-white'
                    : 'bg-[#f1f3f4] text-[#444746] hover:bg-[#e8eaed]'
                }`}
              >
                {lang === 'bn' ? pill.bn : pill.en}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 text-xs text-[#5f6368]">
            <span>
              {t(
                lang,
                `দেখানো হচ্ছে ${pagedProducts.length} / ${filtered.length}টি`,
                `Showing ${pagedProducts.length} of ${filtered.length}`
              )}
            </span>
            {hasFilters && (
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setSelectedCategory('all');
                  setStockFilter('all');
                  setSortBy('recent');
                }}
                className="text-[#0b57d0] font-medium hover:underline"
              >
                {t(lang, 'ফিল্টার রিসেট', 'Reset filters')}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Empty State */}
      {pagedProducts.length === 0 ? (
        <div className="bg-white rounded-2xl border border-[#e0e3e7] p-10 text-center space-y-2">
          <Package className="w-10 h-10 text-[#9aa0a6] mx-auto" />
          <p className="text-sm font-semibold text-[#1f1f1f]">
            {t(lang, 'এই ফিল্টারে কোনো প্রোডাক্ট পাওয়া যায়নি', 'No products match the active filters')}
          </p>
          <p className="text-xs text-[#5f6368]">
            {t(
              lang,
              'ফিল্টার পরিবর্তন করুন অথবা Facebook Catalog সিঙ্ক / নতুন প্রোডাক্ট যোগ করুন।',
              'Adjust your filters, or sync your Facebook Catalog / add a new product.'
            )}
          </p>
        </div>
      ) : (
        /* Amazon-style Compact Product Cards Grid */
        <div
          data-testid="inventory-product-grid"
          className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3.5"
        >
          {pagedProducts.map((p) => {
            const isOut = p.stock <= 0;
            const isLow = p.stock > 0 && p.stock <= p.lowStockThreshold;
            const cogs = typeof p.costPrice === 'number' ? p.costPrice : Math.round(p.price * 0.62);
            return (
              <article
                key={p.id}
                data-testid="inventory-product-card"
                className="bg-white rounded-2xl border border-[#e0e3e7] hover:border-[#c2d7fa] hover:shadow-md transition-all overflow-hidden flex flex-col"
              >
                <button
                  type="button"
                  onClick={() => setViewingProduct(p)}
                  aria-label={t(lang, `বিস্তারিত দেখুন: ${p.name}`, `View details for ${p.name}`)}
                  className="h-40 w-full bg-[#f7f8fa] p-2.5 flex items-center justify-center relative overflow-hidden border-b border-[#eef0f2]"
                >
                  {p.imageUrl && !brokenImages[p.id] ? (
                    <img
                      src={p.imageUrl}
                      alt={p.name}
                      loading="lazy"
                      referrerPolicy="no-referrer"
                      onError={() => setBrokenImages((prev) => ({ ...prev, [p.id]: true }))}
                      className="max-h-full max-w-full object-contain"
                    />
                  ) : (
                    <Package className="w-9 h-9 text-[#9aa0a6]" />
                  )}
                  {(isOut || isLow) && (
                    <span
                      className={`absolute top-2 left-2 px-2 py-0.5 rounded-md text-[10px] font-semibold ${
                        isOut ? 'bg-[#fce8e6] text-[#b3261e]' : 'bg-[#fef7e0] text-[#b06000]'
                      }`}
                    >
                      {isOut ? t(lang, 'স্টক শেষ', 'Out of stock') : t(lang, 'কম স্টক', 'Low stock')}
                    </span>
                  )}
                </button>

                <div className="p-3 flex-1 flex flex-col justify-between gap-2">
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center justify-between gap-1 text-[10px] text-[#5f6368]">
                      <span className="truncate font-medium text-[#444746]">{p.category}</span>
                      <span className="font-mono truncate max-w-[90px]" title={p.sku}>
                        {p.sku}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setViewingProduct(p)}
                      className="text-left w-full"
                    >
                      <h3 className="text-[13px] font-semibold text-[#1f1f1f] hover:text-[#0b57d0] leading-snug line-clamp-2 min-h-[2.25rem]">
                        {p.name}
                      </h3>
                    </button>
                    <div className="flex items-baseline justify-between gap-1 pt-0.5">
                      <span className="text-[15px] font-bold font-mono tabular-nums text-[#1f1f1f]">
                        {formatTaka(p.price)}
                      </span>
                      <span className="text-[10px] font-mono text-[#5f6368] tabular-nums">
                        COGS {formatTaka(cogs)}
                      </span>
                    </div>
                  </div>

                  <div className="space-y-2 pt-2 border-t border-[#eef0f2]">
                    <div className="flex items-center justify-between gap-1">
                      <span
                        className={`text-[11px] font-semibold tabular-nums ${
                          isOut ? 'text-[#b3261e]' : isLow ? 'text-[#b06000]' : 'text-[#146c2e]'
                        }`}
                      >
                        {t(lang, `স্টক: ${p.stock}`, `Stock: ${p.stock}`)}
                      </span>
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => void adjustStock(p, -1)}
                          aria-label={`Decrease stock for ${p.name}`}
                          className="w-6 h-6 rounded-md border border-[#dadce0] flex items-center justify-center hover:bg-[#f3f6fc]"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void adjustStock(p, 1)}
                          aria-label={`Increase stock for ${p.name}`}
                          className="w-6 h-6 rounded-md border border-[#dadce0] flex items-center justify-center hover:bg-[#f3f6fc]"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-1.5">
                      <button
                        type="button"
                        onClick={() => setViewingProduct(p)}
                        className="flex-1 inline-flex items-center justify-center gap-1 py-1.5 px-2.5 rounded-lg bg-[#eef2f8] hover:bg-[#d3e3fd] text-[#0b57d0] text-[11px] font-semibold transition-colors whitespace-nowrap"
                      >
                        <Eye className="w-3 h-3" />
                        {t(lang, 'বিস্তারিত', 'View Details')}
                      </button>
                      <button
                        type="button"
                        onClick={() => openEdit(p)}
                        aria-label={`Edit ${p.name}`}
                        className="p-1.5 rounded-lg border border-[#e0e3e7] text-[#444746] hover:bg-[#f3f6fc] hover:text-[#0b57d0]"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void onDeleteProduct(p.id)}
                        aria-label={`Delete ${p.name}`}
                        className="p-1.5 rounded-lg border border-[#e0e3e7] text-[#5f6368] hover:bg-[#fce8e6] hover:text-[#b3261e]"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Pagination Footer */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between gap-2 bg-white rounded-2xl border border-[#e0e3e7] px-4 py-2.5 text-xs">
          <span className="text-[#5f6368]">
            {t(lang, `পৃষ্ঠা ${page} / ${totalPages}`, `Page ${page} of ${totalPages}`)}
          </span>
          <div className="inline-flex items-center gap-1.5">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              aria-label={t(lang, 'আগের পৃষ্ঠা', 'Previous page')}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full border border-[#c4c7c5] text-[#1f1f1f] hover:bg-[#f3f6fc] disabled:opacity-40"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              {t(lang, 'আগে', 'Prev')}
            </button>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              aria-label={t(lang, 'পরের পৃষ্ঠা', 'Next page')}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full border border-[#c4c7c5] text-[#1f1f1f] hover:bg-[#f3f6fc] disabled:opacity-40"
            >
              {t(lang, 'পরের', 'Next')}
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* View Details Modal */}
      {viewingProduct && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-label={viewingProduct.name}
            className="w-full max-w-2xl bg-white rounded-3xl border border-[#e0e3e7] overflow-hidden shadow-xl max-h-[90vh] flex flex-col"
          >
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#e0e3e7]">
              <span className="text-xs font-semibold uppercase tracking-wide text-[#5f6368]">
                {t(lang, 'প্রোডাক্টের বিস্তারিত তথ্য', 'Product Details')}
              </span>
              <button
                type="button"
                onClick={() => setViewingProduct(null)}
                aria-label={t(lang, 'বিস্তারিত বন্ধ করুন', 'Close details modal')}
                className="p-1 rounded-full hover:bg-[#f1f3f4] text-[#444746]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto grid grid-cols-1 md:grid-cols-12 gap-5">
              <div className="md:col-span-5 bg-[#f7f8fa] rounded-2xl border border-[#eef0f2] p-4 flex items-center justify-center min-h-[220px]">
                {viewingProduct.imageUrl && !brokenImages[viewingProduct.id] ? (
                  <img
                    src={viewingProduct.imageUrl}
                    alt={viewingProduct.name}
                    referrerPolicy="no-referrer"
                    onError={() => setBrokenImages((prev) => ({ ...prev, [viewingProduct.id]: true }))}
                    className="max-h-64 max-w-full object-contain"
                  />
                ) : (
                  <Package className="w-12 h-12 text-[#9aa0a6]" />
                )}
              </div>

              <div className="md:col-span-7 space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="px-2.5 py-0.5 rounded-full bg-[#eef2f8] text-[#0b57d0] text-[11px] font-semibold">
                    {viewingProduct.category}
                  </span>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                      viewingProduct.stock <= 0
                        ? 'bg-[#fce8e6] text-[#b3261e]'
                        : viewingProduct.stock <= viewingProduct.lowStockThreshold
                          ? 'bg-[#fef7e0] text-[#b06000]'
                          : 'bg-[#e6f4ea] text-[#137333]'
                    }`}
                  >
                    {viewingProduct.stock <= 0
                      ? t(lang, 'স্টক শেষ', 'Out of Stock')
                      : t(lang, `স্টক: ${viewingProduct.stock} পিস`, `In Stock (${viewingProduct.stock})`)}
                  </span>
                </div>

                <h3 className="text-lg font-bold text-[#1f1f1f] leading-snug">{viewingProduct.name}</h3>

                <div className="flex items-center gap-2 text-xs text-[#5f6368]">
                  <span className="font-mono bg-[#f8f9fa] px-2.5 py-1 rounded-lg border border-[#e0e3e7]">
                    SKU: {viewingProduct.sku}
                  </span>
                  <button
                    type="button"
                    onClick={async () => {
                      await navigator.clipboard.writeText(viewingProduct.sku).catch(() => null);
                      setCopiedSku(true);
                      setTimeout(() => setCopiedSku(false), 1800);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#e0e3e7] hover:bg-[#f3f6fc] text-[#1f1f1f]"
                  >
                    {copiedSku ? <Check className="w-3 h-3 text-[#137333]" /> : <Copy className="w-3 h-3" />}
                    {copiedSku ? t(lang, 'কপি হয়েছে', 'Copied') : t(lang, 'কপি', 'Copy')}
                  </button>
                </div>

                {(() => {
                  const cogs =
                    typeof viewingProduct.costPrice === 'number'
                      ? viewingProduct.costPrice
                      : Math.round(viewingProduct.price * 0.62);
                  const margin =
                    viewingProduct.price > 0
                      ? Math.round(((viewingProduct.price - cogs) / viewingProduct.price) * 100)
                      : 0;
                  return (
                    <div className="grid grid-cols-3 gap-2 p-3 rounded-2xl bg-[#f8f9fa] border border-[#e0e3e7]">
                      <div>
                        <span className="text-[11px] text-[#5f6368]">{t(lang, 'বিক্রয়মূল্য', 'Price')}</span>
                        <p className="text-base font-bold font-mono text-[#0b57d0]">{formatTaka(viewingProduct.price)}</p>
                      </div>
                      <div>
                        <span className="text-[11px] text-[#5f6368]">COGS</span>
                        <p className="text-base font-semibold font-mono text-[#1f1f1f]">{formatTaka(cogs)}</p>
                      </div>
                      <div>
                        <span className="text-[11px] text-[#5f6368]">{t(lang, 'মার্জিন', 'Margin')}</span>
                        <p className="text-base font-semibold font-mono text-[#146c2e]">{margin}%</p>
                      </div>
                    </div>
                  );
                })()}

                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="p-2.5 rounded-xl bg-[#f8f9fa]">
                    <span className="text-[#5f6368] block">{t(lang, 'সাইজ / ভ্যারিয়েন্ট', 'Sizes')}</span>
                    <span className="font-medium text-[#1f1f1f]">{viewingProduct.sizes || 'Standard'}</span>
                  </div>
                  <div className="p-2.5 rounded-xl bg-[#f8f9fa]">
                    <span className="text-[#5f6368] block">{t(lang, 'রং', 'Color')}</span>
                    <span className="font-medium text-[#1f1f1f]">{viewingProduct.color || 'Standard'}</span>
                  </div>
                </div>

                {viewingProduct.description && (
                  <div className="text-xs text-[#444746] bg-[#f8f9fa] p-3 rounded-xl space-y-1">
                    <span className="font-semibold text-[#1f1f1f] block">
                      {t(lang, 'বিবরণ (AI এই তথ্য ব্যবহার করে)', 'Description (used by AI)')}
                    </span>
                    <p className="leading-relaxed whitespace-pre-line">{viewingProduct.description}</p>
                  </div>
                )}
              </div>
            </div>

            <div className="px-5 py-3.5 border-t border-[#e0e3e7] bg-[#f8f9fa] flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex items-center gap-2">
                <span className="text-xs text-[#5f6368]">{t(lang, 'দ্রুত স্টক পরিবর্তন:', 'Quick Stock:')}</span>
                <button
                  type="button"
                  onClick={() => void adjustStock(viewingProduct, -1)}
                  className="w-7 h-7 rounded-full bg-white border border-[#c4c7c5] flex items-center justify-center hover:bg-[#eef2f8]"
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>
                <span className="text-sm font-mono font-semibold px-1">{viewingProduct.stock}</span>
                <button
                  type="button"
                  onClick={() => void adjustStock(viewingProduct, 1)}
                  className="w-7 h-7 rounded-full bg-white border border-[#c4c7c5] flex items-center justify-center hover:bg-[#eef2f8]"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => openEdit(viewingProduct)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#0b57d0] text-white text-xs font-medium hover:bg-[#0842a0]"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  {t(lang, 'প্রোডাক্ট এডিট করুন', 'Edit Product')}
                </button>
                <button
                  type="button"
                  onClick={() => setViewingProduct(null)}
                  className="px-4 py-2 rounded-full border border-[#c4c7c5] bg-white text-xs font-medium text-[#1f1f1f]"
                >
                  {t(lang, 'বন্ধ করুন', 'Close')}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Create / Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <form
            onSubmit={handleSubmit}
            className="w-full max-w-lg bg-white rounded-3xl p-6 space-y-4 border border-[#e0e3e7] max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold text-[#1f1f1f]">
                {editing ? t(lang, 'প্রোডাক্ট আপডেট করুন', 'Edit Product') : t(lang, 'নতুন প্রোডাক্ট যোগ করুন', 'Add Product')}
              </h3>
              <button type="button" onClick={() => setModalOpen(false)} aria-label="Close modal">
                <X className="w-5 h-5 text-[#444746]" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="text-xs font-medium text-[#444746]">SKU</span>
                <input required value={sku} onChange={(e) => setSku(e.target.value)} className="w-full px-3.5 py-2 rounded-xl border border-[#c4c7c5] text-sm font-mono" />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium text-[#444746]">{t(lang, 'ক্যাটাগরি', 'Category')}</span>
                <input required value={category} onChange={(e) => setCategory(e.target.value)} className="w-full px-3.5 py-2 rounded-xl border border-[#c4c7c5] text-sm" />
              </label>
            </div>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-[#444746]">{t(lang, 'পণ্যের নাম', 'Product Name')}</span>
              <input required value={name} onChange={(e) => setName(e.target.value)} className="w-full px-3.5 py-2 rounded-xl border border-[#c4c7c5] text-sm" />
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <label className="block space-y-1">
                <span className="text-xs font-medium text-[#444746]">{t(lang, 'দাম (৳)', 'Sell Price (৳)')}</span>
                <input type="number" min={0} value={price} onChange={(e) => setPrice(Number(e.target.value))} className="w-full px-3 py-2 rounded-xl border border-[#c4c7c5] text-sm font-mono tabular-nums" />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium text-[#444746]">{t(lang, 'ক্রয়মূল্য (৳)', 'Cost COGS (৳)')}</span>
                <input type="number" min={0} value={costPrice} onChange={(e) => setCostPrice(Number(e.target.value))} className="w-full px-3 py-2 rounded-xl border border-[#c4c7c5] text-sm font-mono tabular-nums" />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium text-[#444746]">{t(lang, 'স্টক', 'Stock')}</span>
                <input type="number" min={0} value={stock} onChange={(e) => setStock(Number(e.target.value))} className="w-full px-3 py-2 rounded-xl border border-[#c4c7c5] text-sm font-mono tabular-nums" />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium text-[#444746]">{t(lang, 'লো-স্টক সীমা', 'Alert at')}</span>
                <input type="number" min={0} value={lowStockThreshold} onChange={(e) => setLowStockThreshold(Number(e.target.value))} className="w-full px-3 py-2 rounded-xl border border-[#c4c7c5] text-sm font-mono tabular-nums" />
              </label>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="text-xs font-medium text-[#444746]">{t(lang, 'সাইজ', 'Sizes')}</span>
                <input value={sizes} onChange={(e) => setSizes(e.target.value)} className="w-full px-3.5 py-2 rounded-xl border border-[#c4c7c5] text-sm" />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium text-[#444746]">{t(lang, 'রং', 'Color')}</span>
                <input value={color} onChange={(e) => setColor(e.target.value)} className="w-full px-3.5 py-2 rounded-xl border border-[#c4c7c5] text-sm" />
              </label>
            </div>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-[#444746]">{t(lang, 'ছবির URL (ঐচ্ছিক)', 'Image URL (Optional)')}</span>
              <input value={imageUrl} onChange={(e) => setImageUrl(e.target.value)} placeholder="https://..." className="w-full px-3.5 py-2 rounded-xl border border-[#c4c7c5] text-sm font-mono" />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-[#444746]">{t(lang, 'বিবরণ (AI-এর জন্য)', 'Description (used by AI)')}</span>
              <textarea rows={2} value={description} onChange={(e) => setDescription(e.target.value)} className="w-full px-3.5 py-2 rounded-xl border border-[#c4c7c5] text-sm" />
            </label>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setModalOpen(false)} className="px-4 py-2 rounded-full text-sm text-[#444746]">
                {t(lang, 'বাতিল', 'Cancel')}
              </button>
              <button type="submit" className="px-5 py-2 rounded-full bg-[#0b57d0] text-white text-sm font-medium">
                {t(lang, 'সেভ করুন', 'Save SKU')}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
