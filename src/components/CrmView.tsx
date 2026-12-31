import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Download,
  Filter,
  Plus,
  RotateCcw,
  Tag,
  Users,
  X,
} from 'lucide-react';
import type { Customer, LanguageCode, Order } from '../types';
import { t } from '../lib/i18n';
import { apiFetch } from '../lib/apiClient';
import { formatTaka } from '../utils/commerce';
import { buildCustomersCsv, triggerCsvDownload } from '../utils/commerceExtensions';
import {
  addCustomerTag,
  buildSegmentCounts,
  collectUniqueTags,
  computeSegmentSummary,
  CRM_SEGMENTS,
  filterCustomers,
  MAX_CUSTOMER_TAGS_LENGTH,
  MAX_TAG_LENGTH,
  parseCustomerTags,
  removeCustomerTag,
  SUGGESTED_QUICK_TAGS,
  type CrmChannelFilter,
  type CrmSegmentId,
  type CrmSortBy,
} from '../utils/crmSegments';

interface CrmViewProps {
  lang: LanguageCode;
  customers: Customer[];
  orders: Order[];
  onSaveCustomer: (
    cust: Omit<Customer, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'> & { id?: string }
  ) => Promise<void>;
}

export function CrmView({ lang, customers, orders, onSaveCustomer }: CrmViewProps) {
  const [search, setSearch] = useState('');
  const [segment, setSegment] = useState<CrmSegmentId>('all');
  const [channelFilter, setChannelFilter] = useState<CrmChannelFilter>('all');
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [sortBy, setSortBy] = useState<CrmSortBy>('recent');

  const [selectedId, setSelectedId] = useState(customers[0]?.id || '');
  const [tagDraft, setTagDraft] = useState('');
  const [tagError, setTagError] = useState<string | null>(null);
  const [tagSaving, setTagSaving] = useState(false);
  const [tagSaved, setTagSaved] = useState(false);

  const [notesDraft, setNotesDraft] = useState('');
  const [notesSaved, setNotesSaved] = useState(false);
  const [summarizing, setSummarizing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const segmentCounts = useMemo(() => buildSegmentCounts(customers), [customers]);
  const allUniqueTags = useMemo(() => collectUniqueTags(customers), [customers]);

  const filtered = useMemo(
    () =>
      filterCustomers(customers, {
        search,
        segment,
        channel: channelFilter,
        selectedTags,
        sortBy,
      }),
    [customers, search, segment, channelFilter, selectedTags, sortBy]
  );

  const summary = useMemo(() => computeSegmentSummary(filtered), [filtered]);

  const hasActiveFilters =
    search.trim().length > 0 ||
    segment !== 'all' ||
    channelFilter !== 'all' ||
    selectedTags.length > 0;

  const active =
    filtered.find((c) => c.id === selectedId) ||
    filtered[0] ||
    null;

  const activeTags = useMemo(() => parseCustomerTags(active?.tags), [active?.tags]);
  const activeTagSet = useMemo(
    () => new Set(activeTags.map((tag) => tag.toLowerCase())),
    [activeTags]
  );
  const quickSuggestions = useMemo(
    () => SUGGESTED_QUICK_TAGS.filter((tag) => !activeTagSet.has(tag.toLowerCase())),
    [activeTagSet]
  );

  const customerOrders = active
    ? orders.filter((o) => o.customerId === active.id || (active.phone && o.phone === active.phone))
    : [];

  useEffect(() => {
    setNotesDraft(active?.notes || '');
    setTagDraft('');
    setTagError(null);
    setTagSaved(false);
    setNotesSaved(false);
  }, [active?.id, active?.notes]);

  const resetFilters = () => {
    setSearch('');
    setSegment('all');
    setChannelFilter('all');
    setSelectedTags([]);
    setSortBy('recent');
  };

  const toggleTagFilter = (tag: string) => {
    const key = tag.toLowerCase();
    setSelectedTags((prev) => {
      const exists = prev.some((item) => item.toLowerCase() === key);
      if (exists) {
        return prev.filter((item) => item.toLowerCase() !== key);
      }
      return [...prev, tag];
    });
  };

  const handleAddTag = async (rawValue: string) => {
    if (!active) return;
    setTagError(null);
    setTagSaved(false);

    const res = addCustomerTag(active.tags, rawValue);
    if (!res.ok) {
      switch (res.error) {
        case 'empty':
          setTagError(t(lang, 'একটি ট্যাগের নাম লিখুন।', 'Enter a tag name.'));
          break;
        case 'duplicate':
          setTagError(t(lang, 'এই ট্যাগটি ইতিমধ্যে যুক্ত আছে।', 'This tag is already applied.'));
          break;
        case 'too_long':
          setTagError(
            t(
              lang,
              `প্রতিটি ট্যাগ সর্বোচ্চ ${MAX_TAG_LENGTH} অক্ষরের হতে পারবে।`,
              `Each tag can be up to ${MAX_TAG_LENGTH} characters.`
            )
          );
          break;
        case 'limit_exceeded':
          setTagError(
            t(
              lang,
              `একজন কাস্টমারের সব ট্যাগ মিলিয়ে সর্বোচ্চ ${MAX_CUSTOMER_TAGS_LENGTH} অক্ষর রাখা যাবে।`,
              `Total tags per customer cannot exceed ${MAX_CUSTOMER_TAGS_LENGTH} characters.`
            )
          );
          break;
      }
      return;
    }

    setTagSaving(true);
    try {
      await onSaveCustomer({ ...active, tags: res.serialized });
      setTagDraft('');
      setTagSaved(true);
      window.setTimeout(() => setTagSaved(false), 1800);
    } catch (err) {
      setTagError(err instanceof Error ? err.message : String(err));
    } finally {
      setTagSaving(false);
    }
  };

  const handleRemoveTag = async (tagToRemove: string) => {
    if (!active) return;
    setTagError(null);
    setTagSaved(false);
    setTagSaving(true);
    try {
      const res = removeCustomerTag(active.tags, tagToRemove);
      await onSaveCustomer({ ...active, tags: res.serialized });
      setSelectedTags((prev) => {
        const key = tagToRemove.toLowerCase();
        if (!prev.some((item) => item.toLowerCase() === key)) return prev;
        const stillUsed = customers.some(
          (c) =>
            c.id !== active.id &&
            parseCustomerTags(c.tags).some((tag) => tag.toLowerCase() === key)
        );
        return stillUsed ? prev : prev.filter((item) => item.toLowerCase() !== key);
      });
      setTagSaved(true);
      window.setTimeout(() => setTagSaved(false), 1800);
    } catch (err) {
      setTagError(err instanceof Error ? err.message : String(err));
    } finally {
      setTagSaving(false);
    }
  };

  const handleGenerateSummary = async () => {
    if (!active) return;
    setSummarizing(true);
    setErrorMsg(null);
    try {
      const resp = await apiFetch('/api/ai/crm-summary', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customer: active,
          orders: customerOrders,
          lang,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Summary failed.');
      await onSaveCustomer({ ...active, aiSummary: data.summary });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setSummarizing(false);
    }
  };

  const handleSaveNotes = async () => {
    if (!active) return;
    await onSaveCustomer({ ...active, notes: notesDraft });
    setNotesSaved(true);
    window.setTimeout(() => setNotesSaved(false), 1800);
  };

  const activeTagsLength = (active?.tags || '').length;

  return (
    <div className="space-y-5">
      {/* Segment & Custom Tag Filter Panel */}
      <section
        aria-label={t(lang, 'কাস্টমার সেগমেন্ট ও ট্যাগ ফিল্টার', 'Customer segments and tag filters')}
        className="bg-white rounded-3xl border border-[#e0e3e7] p-5 space-y-4"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="inline-flex items-center justify-center w-9 h-9 rounded-2xl bg-[#e8f0fe] text-[#0b57d0] shrink-0">
              <Users className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <h3 className="text-base font-semibold text-[#1f1f1f] truncate">
                {t(lang, 'কাস্টমার সেগমেন্ট ও কাস্টম ট্যাগ', 'Customer Segments & Custom Tags')}
              </h3>
              <p className="text-xs text-[#444746] tabular-nums">
                {t(
                  lang,
                  `মোট ${customers.length} জনের মধ্যে ${summary.totalCustomers} জন দেখানো হচ্ছে · মোট খরচ ${formatTaka(summary.totalSpend)} · গড় ${formatTaka(summary.avgSpend)}`,
                  `Showing ${summary.totalCustomers} of ${customers.length} customers · ${formatTaka(summary.totalSpend)} spend · ${formatTaka(summary.avgSpend)} avg`
                )}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#f1f4f9] text-[#444746] text-xs font-medium hover:bg-[#e8edf5] hover:text-[#1f1f1f]"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                {t(lang, 'ফিল্টার রিসেট', 'Reset Filters')}
              </button>
            )}
            <button
              type="button"
              onClick={() =>
                triggerCsvDownload(
                  `aipraktor-customers-${segment}.csv`,
                  buildCustomersCsv(filtered)
                )
              }
              title={t(lang, 'ফিল্টার করা CSV এক্সপোর্ট', 'Export Filtered Customers CSV')}
              aria-label={t(lang, 'ফিল্টার করা CSV এক্সপোর্ট', 'Export Customers CSV')}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white border border-[#c4c7c5] text-xs font-medium text-[#1f1f1f] hover:bg-[#f3f6fc] whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5 text-[#0b57d0]" />
              {t(lang, 'CSV এক্সপোর্ট', 'Export CSV')}
            </button>
          </div>
        </div>

        {/* Smart Segments Grid */}
        <div
          role="tablist"
          aria-label={t(lang, 'কাস্টমার সেগমেন্ট', 'Customer segments')}
          className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2"
        >
          {CRM_SEGMENTS.map((seg) => {
            const isActive = segment === seg.id;
            const count = segmentCounts[seg.id];
            return (
              <button
                key={seg.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                title={lang === 'bn' ? seg.descBn : seg.descEn}
                onClick={() => setSegment(seg.id)}
                className={`text-left px-3 py-2.5 rounded-2xl border transition-colors min-w-0 ${
                  isActive
                    ? 'bg-[#e8f0fe] border-[#0b57d0] text-[#041e49]'
                    : 'bg-[#f8f9fa] border-[#e0e3e7] text-[#444746] hover:bg-[#f1f4f9]'
                }`}
              >
                <div className="flex items-center justify-between gap-1.5">
                  <span className="text-xs font-semibold truncate">
                    {lang === 'bn' ? seg.labelBn : seg.labelEn}
                  </span>
                  <span
                    className={`text-[11px] font-mono tabular-nums px-1.5 py-0.5 rounded-md shrink-0 ${
                      isActive ? 'bg-[#0b57d0] text-white' : 'bg-white text-[#444746] border border-[#e0e3e7]'
                    }`}
                  >
                    {count}
                  </span>
                </div>
              </button>
            );
          })}
        </div>

        {/* Custom Tag Filter Strip */}
        <div className="pt-3 border-t border-[#eef0f2] flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#5f6368] mr-1">
            <Filter className="w-3.5 h-3.5" />
            {t(lang, 'ট্যাগ ফিল্টার:', 'Filter by Tag:')}
          </span>
          {allUniqueTags.length === 0 ? (
            <span className="text-xs text-[#5f6368]">
              {t(lang, 'এখনো কোনো কাস্টম ট্যাগ তৈরি হয়নি।', 'No custom tags yet. Add tags on any customer below.')}
            </span>
          ) : (
            allUniqueTags.map((item) => {
              const activeFilter = selectedTags.some(
                (selected) => selected.toLowerCase() === item.tag.toLowerCase()
              );
              return (
                <button
                  key={item.tag}
                  type="button"
                  aria-pressed={activeFilter}
                  onClick={() => toggleTagFilter(item.tag)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs font-medium transition-colors ${
                    activeFilter
                      ? 'bg-[#0b57d0] border-[#0b57d0] text-white'
                      : 'bg-white border-[#c4c7c5] text-[#1f1f1f] hover:border-[#0b57d0] hover:bg-[#f3f6fc]'
                  }`}
                >
                  <Tag className="w-3 h-3 shrink-0" />
                  <span>{item.tag}</span>
                  <span
                    className={`text-[10px] tabular-nums ${
                      activeFilter ? 'text-white/85' : 'text-[#5f6368]'
                    }`}
                  >
                    ({item.count})
                  </span>
                </button>
              );
            })
          )}
        </div>
      </section>

      {/* Main Directory + Customer Profile Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Directory */}
        <div className="lg:col-span-5 bg-white rounded-3xl border border-[#e0e3e7] overflow-hidden flex flex-col min-w-0">
          <div className="p-4 border-b border-[#e0e3e7] space-y-2.5">
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t(
                lang,
                'নাম, ফোন, ঠিকানা বা ট্যাগ খুঁজুন...',
                'Search name, phone, address, or tag...'
              )}
              className="w-full min-w-0 px-4 py-2 rounded-xl bg-[#f3f6fc] border border-[#e0e3e7] text-sm focus:outline-none focus:border-[#0b57d0]"
            />
            <div className="grid grid-cols-2 gap-2">
              <select
                aria-label={t(lang, 'চ্যানেল ফিল্টার', 'Filter by channel')}
                value={channelFilter}
                onChange={(e) => setChannelFilter(e.target.value as CrmChannelFilter)}
                className="w-full min-w-0 px-2.5 py-1.5 rounded-xl border border-[#c4c7c5] bg-white text-xs text-[#1f1f1f] focus:outline-none focus:border-[#0b57d0]"
              >
                <option value="all">{t(lang, 'সব চ্যানেল', 'All Channels')}</option>
                <option value="messenger">Messenger</option>
                <option value="whatsapp">WhatsApp</option>
                <option value="instagram">Instagram</option>
                <option value="comment">{t(lang, 'কমেন্ট', 'Comments')}</option>
              </select>
              <select
                aria-label={t(lang, 'সাজানোর ধরন', 'Sort customers')}
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as CrmSortBy)}
                className="w-full min-w-0 px-2.5 py-1.5 rounded-xl border border-[#c4c7c5] bg-white text-xs text-[#1f1f1f] focus:outline-none focus:border-[#0b57d0]"
              >
                <option value="recent">{t(lang, 'সাম্প্রতিক মেসেজ', 'Most Recent')}</option>
                <option value="spend_desc">{t(lang, 'সর্বোচ্চ খরচ', 'Highest Spend')}</option>
                <option value="orders_desc">{t(lang, 'সর্বাধিক অর্ডার', 'Most Orders')}</option>
                <option value="name_asc">{t(lang, 'নাম (A–Z)', 'Name (A–Z)')}</option>
              </select>
            </div>
          </div>

          <div className="divide-y divide-[#eef0f2] max-h-[600px] overflow-y-auto">
            {filtered.length === 0 ? (
              <div className="p-8 text-center space-y-3">
                <p className="text-sm font-medium text-[#1f1f1f]">
                  {t(lang, 'এই ফিল্টারে কোনো কাস্টমার পাওয়া যায়নি', 'No matching customers found')}
                </p>
                <p className="text-xs text-[#5f6368]">
                  {t(
                    lang,
                    'অন্য সেগমেন্ট নির্বাচন করুন অথবা সব ফিল্টার রিসেট করুন।',
                    'Try choosing a different segment or clear active tag filters.'
                  )}
                </p>
                <button
                  type="button"
                  onClick={resetFilters}
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-[#e8f0fe] text-[#0b57d0] text-xs font-medium hover:bg-[#d3e3fd]"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  {t(lang, 'সব ফিল্টার রিসেট করুন', 'Reset Filters')}
                </button>
              </div>
            ) : (
              filtered.map((c) => {
                const isSel = active?.id === c.id;
                const rowTags = parseCustomerTags(c.tags);
                const visibleTags = rowTags.slice(0, 3);
                const extraCount = rowTags.length - visibleTags.length;

                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => {
                      setSelectedId(c.id);
                      setErrorMsg(null);
                    }}
                    className={`w-full text-left px-5 py-4 transition-colors flex items-start justify-between gap-3 ${
                      isSel ? 'bg-[#e8f0fe]' : 'hover:bg-[#f8f9fa]'
                    }`}
                  >
                    <div className="min-w-0 space-y-1">
                      <p className="font-semibold text-sm text-[#1f1f1f] truncate">{c.name}</p>
                      <p className="text-xs text-[#5f6368] font-mono truncate">
                        {c.phone || t(lang, 'ফোন নেই', 'No phone')} · {c.channel}
                      </p>
                      {visibleTags.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1 pt-0.5">
                          {visibleTags.map((tag) => (
                            <span
                              key={tag}
                              className={`inline-block px-2 py-0.5 rounded-md text-[10px] font-medium ${
                                isSel
                                  ? 'bg-white text-[#0b57d0] border border-[#d3e3fd]'
                                  : 'bg-[#f1f4f9] text-[#041e49]'
                              }`}
                            >
                              {tag}
                            </span>
                          ))}
                          {extraCount > 0 && (
                            <span className="text-[10px] font-medium text-[#5f6368] tabular-nums">
                              +{extraCount}
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-sm font-semibold font-mono tabular-nums text-[#1f1f1f]">
                        {formatTaka(c.totalSpent)}
                      </p>
                      <p className="text-[11px] text-[#5f6368] tabular-nums">
                        {c.totalOrders} {t(lang, 'অর্ডার', 'orders')}
                      </p>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Customer Profile Detail */}
        <div className="lg:col-span-7 space-y-4 min-w-0">
          {active ? (
            <div className="bg-white rounded-3xl border border-[#e0e3e7] p-5 sm:p-6 space-y-6">
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#e0e3e7] pb-4">
                <div className="min-w-0">
                  <h3 className="text-xl font-semibold text-[#1f1f1f] truncate">{active.name}</h3>
                  <p className="text-sm text-[#444746] font-mono mt-0.5">
                    {active.phone || '—'} · {active.channel}
                  </p>
                  <p className="text-xs text-[#5f6368] mt-1">
                    {active.address || t(lang, 'ঠিকানা যুক্ত হয়নি', 'No address saved')}
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <p className="text-xs text-[#5f6368]">{t(lang, 'মোট খরচ', 'Lifetime Spend')}</p>
                  <p className="text-2xl font-semibold font-mono tabular-nums text-[#0b57d0]">
                    {formatTaka(active.totalSpent)}
                  </p>
                </div>
              </div>

              {/* Custom Tags Manager */}
              <div className="p-4 rounded-2xl bg-[#f8faff] border border-[#d3e3fd] space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#041e49] inline-flex items-center gap-1.5">
                    <Tag className="w-3.5 h-3.5 text-[#0b57d0]" />
                    {t(lang, 'কাস্টম ট্যাগ ম্যানেজার', 'Custom Tags')}
                  </span>
                  <span className="text-[11px] text-[#5f6368] tabular-nums inline-flex items-center gap-1.5">
                    {tagSaving && t(lang, 'সেভ হচ্ছে...', 'Saving...')}
                    {!tagSaving && tagSaved && (
                      <span className="inline-flex items-center gap-1 text-[#146c2e] font-medium">
                        <Check className="w-3.5 h-3.5" />
                        {t(lang, 'সেভ হয়েছে', 'Saved')}
                      </span>
                    )}
                    {!tagSaving && !tagSaved && activeTagsLength > 120 && (
                      <span>
                        {activeTagsLength}/{MAX_CUSTOMER_TAGS_LENGTH}
                      </span>
                    )}
                  </span>
                </div>

                {/* Current Applied Tags */}
                <div className="flex flex-wrap items-center gap-1.5 min-h-[28px]">
                  {activeTags.length === 0 ? (
                    <span className="text-xs text-[#5f6368]">
                      {t(
                        lang,
                        'এই কাস্টমারে এখনো কোনো ট্যাগ নেই। নিচে থেকে যোগ করুন।',
                        'No tags assigned yet. Add a custom tag or pick a quick preset below.'
                      )}
                    </span>
                  ) : (
                    activeTags.map((tag) => (
                      <span
                        key={tag}
                        className="inline-flex items-center gap-1 pl-2.5 pr-1.5 py-1 rounded-lg bg-white border border-[#c2d7fa] text-xs font-medium text-[#041e49]"
                      >
                        <span>{tag}</span>
                        <button
                          type="button"
                          disabled={tagSaving}
                          onClick={() => void handleRemoveTag(tag)}
                          aria-label={t(lang, `${tag} ট্যাগ মুছুন`, `Remove tag ${tag}`)}
                          className="p-0.5 rounded hover:bg-[#fee4e2] text-[#5f6368] hover:text-[#b3261e] disabled:opacity-50"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    ))
                  )}
                </div>

                {/* Add New Tag Input */}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void handleAddTag(tagDraft);
                  }}
                  className="flex items-center gap-2"
                >
                  <input
                    type="text"
                    value={tagDraft}
                    maxLength={MAX_TAG_LENGTH + 4}
                    onChange={(e) => {
                      setTagDraft(e.target.value);
                      if (tagError) setTagError(null);
                    }}
                    placeholder={t(
                      lang,
                      'নতুন ট্যাগ লিখুন (যেমন: Wholesale, Eid Buyer)...',
                      'Add custom tag (e.g. Wholesale, Eid Buyer)...'
                    )}
                    className="flex-1 min-w-0 px-3 py-2 rounded-xl border border-[#c4c7c5] bg-white text-xs text-[#1f1f1f] focus:outline-none focus:border-[#0b57d0]"
                  />
                  <button
                    type="submit"
                    disabled={tagSaving || !tagDraft.trim()}
                    className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl bg-[#0b57d0] text-white text-xs font-medium hover:bg-[#0842a0] disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    {t(lang, 'যোগ করুন', 'Add Tag')}
                  </button>
                </form>

                {tagError && <p className="text-xs text-[#b3261e]">{tagError}</p>}

                {/* Quick Preset Tags */}
                {quickSuggestions.length > 0 && (
                  <div className="space-y-1.5 pt-1">
                    <p className="text-[11px] font-medium text-[#5f6368]">
                      {t(lang, 'দ্রুত যোগ করুন:', 'Quick Add:')}
                    </p>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {quickSuggestions.map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          disabled={tagSaving}
                          onClick={() => void handleAddTag(preset)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white border border-dashed border-[#a8c7fa] text-[11px] font-medium text-[#0b57d0] hover:bg-[#e8f0fe] disabled:opacity-50"
                        >
                          <Plus className="w-3 h-3" />
                          {preset}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* AI Customer Summary */}
              <div className="p-4 rounded-2xl bg-[#f3f6fc] space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#041e49] flex items-center gap-1.5">
                    <img src="/favicon.ico" alt="RUcommerce" className="w-4 h-4 rounded-xs object-contain" />
                    {t(lang, 'AI কাস্টমার সারাংশ', 'AI Customer Insight')}
                  </span>
                  <button
                    type="button"
                    disabled={summarizing}
                    onClick={handleGenerateSummary}
                    className="px-3 py-1 rounded-full bg-white border border-[#c4c7c5] text-xs font-medium text-[#0b57d0] hover:bg-[#e8f0fe] disabled:opacity-50"
                  >
                    {summarizing
                      ? t(lang, 'বিশ্লেষণ হচ্ছে...', 'Analyzing...')
                      : t(lang, 'নতুন সারাংশ তৈরি করুন', 'Refresh AI Summary')}
                  </button>
                </div>
                <p className="text-sm text-[#1f1f1f] leading-relaxed">
                  {active.aiSummary ||
                    t(
                      lang,
                      'বাটনে ক্লিক করে এই কাস্টমারের সারাংশ তৈরি করুন।',
                      'Click Refresh AI Summary to generate customer insights.'
                    )}
                </p>
                {errorMsg && <p className="text-xs text-[#b3261e]">{errorMsg}</p>}
              </div>

              {/* Notes */}
              <div className="space-y-2">
                <label className="block text-xs font-semibold text-[#444746]">
                  {t(lang, 'মডারেটর নোট', 'Internal Notes')}
                </label>
                <textarea
                  rows={3}
                  value={notesDraft}
                  onChange={(e) => setNotesDraft(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-2xl border border-[#c4c7c5] text-sm focus:outline-none focus:border-[#0b57d0]"
                />
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={handleSaveNotes}
                    className="px-4 py-1.5 rounded-full bg-[#e8f0fe] text-[#0b57d0] text-xs font-medium hover:bg-[#d3e3fd]"
                  >
                    {t(lang, 'নোট সেভ করুন', 'Save Note')}
                  </button>
                  {notesSaved && (
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-[#146c2e]">
                      <Check className="w-3.5 h-3.5" />
                      {t(lang, 'নোট সেভ হয়েছে', 'Saved')}
                    </span>
                  )}
                </div>
              </div>

              {/* Order History */}
              <div className="space-y-2.5">
                <h4 className="text-xs font-semibold text-[#444746]">
                  {t(lang, 'পুরোনো অর্ডার তালিকা', 'Order History')} ({customerOrders.length})
                </h4>
                {customerOrders.length === 0 ? (
                  <p className="text-sm text-[#5f6368]">{t(lang, 'এখনো কোনো অর্ডার নেই।', 'No orders yet.')}</p>
                ) : (
                  <div className="divide-y divide-[#eef0f2] border border-[#e0e3e7] rounded-2xl overflow-hidden">
                    {customerOrders.map((o) => (
                      <div key={o.id} className="px-4 py-3 flex items-center justify-between text-xs gap-2">
                        <div className="min-w-0">
                          <p className="font-semibold text-[#1f1f1f]">
                            <span className="font-mono">{o.orderNumber}</span> · {o.itemsSummary}
                          </p>
                          <p className="text-[#5f6368] capitalize mt-0.5">
                            {o.status} {o.trackingId ? `· ${o.trackingId}` : ''}
                          </p>
                        </div>
                        <span className="font-mono tabular-nums font-semibold text-[#1f1f1f] shrink-0">
                          {formatTaka(o.totalAmount)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="bg-white rounded-3xl border border-[#e0e3e7] p-10 text-center space-y-2">
              <p className="text-sm font-medium text-[#1f1f1f]">
                {hasActiveFilters
                  ? t(lang, 'ফিল্টারের সাথে কোনো কাস্টমার মিলেনি।', 'No customers match the current filters.')
                  : t(lang, 'বিস্তারিত দেখতে একজন কাস্টমার নির্বাচন করুন।', 'Select a customer to view CRM details.')}
              </p>
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-[#e8f0fe] text-[#0b57d0] text-xs font-medium hover:bg-[#d3e3fd]"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  {t(lang, 'সব ফিল্টার রিসেট করুন', 'Reset Filters')}
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
