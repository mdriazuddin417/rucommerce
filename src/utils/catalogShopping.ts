import type { CatalogPromptProduct as Item, ChatTurnForPrompt as Turn } from './aiCatalogContext';

const normalize = (s: string) => s.normalize('NFC').toLowerCase()
  .replace(/[০-৯]/g, d => String(d.charCodeAt(0) - 0x09e6))
  .replace(/power[ -]?banks?|পাও[য়য]়?ার\s*ব্যাংক|পাও[য়য]়?ার\s*ব্যাঙ্ক/g, 'powerbank').replace(/powerbank(?:ের|গুলো|টা)/g,'powerbank')
  .replace(/রাউটার/g, 'router').replace(/চার্জার/g, 'charger').replace(/ঘড়ি/g, 'watch')
  .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();

const generic = new Set(('i would like want to order buy a an the how can could do you have show me some all any your from side products product items item with for see list lists please give suggest recommend recommendations catalog catalogue related available photos pictures images image details options more other another change switch instead of new under below within budget taka tk price in stock cheap cheaper best what are is and this that one need looking get my us send brand model models also may find will tell about only just nice kind sale shop pls plz their full photo picture different ones option alternatives alternative than less lowest' +
  ' ami chai nibo kinbo korbo ache ase ki dekhan den dao din kichu er gula gulo ta dam koto shob sob pic chobi soho' +
  ' আমি একটা একটি কিছু আমাকে আপনার আপনাদের সব মডেল দিন দেন দেখান দেখাও চাই নিতে কিনতে অর্ডার করব করবো করতে আছে কি ছবি সহ ছবিসহ দাম কত লিস্ট তালিকা পণ্য পণ্যের পণ্যগুলো প্রোডাক্ট গুলো আর অন্য বিস্তারিত মধ্যে টাকা কম').split(' ').map(normalize));
const browse = /\b(?:list|catalog(?:ue)?|show|suggest|recommend|options|products|give me|some product|other models|more items|dekhan)\b|তালিকা|লিস্ট|দেখা[নও]|পণ্যগুলো|কিছু পণ্য/i;
const change = /\b(?:change|switch|another|different|instead|other)\b|বদল|পরিবর্তন|অন্য/i;
const details = /\b(?:details?|photos?|pictures?|images?|specs?|description|sizes?|colou?rs?|stock|price|cost|koto)\b|ছবি|বিস্তারিত|দাম|স্টক|রং|সাইজ/i;
const negotiate = /\b(?:discount|best price|last price|lowest|less|lower|cheaper|negotiate|offer|budget|under|below|within|kom|reduce|too expensive|can you do|can you make it)\b|ছাড়|ছাড়|কম[াে ]|কম$|ডিসকাউন্ট|বাজেট|শেষ দাম|টাকায় হবে|টাকায় হবে/i;
const purchase = /\b(?:order|buy|nibo|nebo|kinbo|checkout|take it|i['’]ll take|choose|select)\b|অর্ডার|নেব|নিব|কিনব/i;
const button = /^RU:(details|order):(.+)$/;
const shorten = (s: string, limit: number) => s.length <= limit ? s : s.slice(0, limit - 1) + '…';

export function optionIndex(text: string): number | null {
  const n = normalize(text);
  if (/^\d+\s*(?:টা|টি|পিস|pcs?)/i.test(n)) return null;
  const index = n.match(/^(?:i want |change to |switch to |order |number |no |option |details (?:of )?|select |take |আমি |নম্বর |নাম্বার )?(\d{1,2})(?:(?: নম্বর| নম্বরটা| নেব| নাম্বার| please| instead| details| নং|টা|টি| নম্বরটি)(?: নেব| নিব| নিন)?)?$/);
  if (index) return Number(index[1]) - 1;
  return [ /\b(first|1st)\b|প্রথম|1ম/, /\b(second|2nd)\b|দ্বিতী|2য়/, /\b(third|3rd)\b|তৃতী|3য়/,
    /\b(fourth|4th)\b|চতুর্থ|4র্থ/, /\b(fifth|5th)\b|পঞ্চম|5ম/ ].map((r,i) => r.test(n) ? i : null).find(i => i !== null) ?? null;
}

// Only assistant lists define option numbers. Keep the original IDs across inventory reordering.
export function listedIds(history: Turn[], products: Item[]): string[] | undefined {
  for (const h of [...history].reverse()) {
    if (h.sender !== 'ai') continue;
    if (h.catalogIds) return h.catalogIds;
    const lines = [...h.text.matchAll(/^\d+[.)] (.+?) [—–-] ৳/gm)];
    if (lines.length) return lines.map(([,name]) => {
      const matches = products.filter(p => p.name === name);
      return matches.length === 1 ? matches[0].id : '';
    });
  }
}

function identify<T extends Item>(text: string, products: T[], ids?: string[]) {
  const action = text.match(button);
  if (action) return products.filter(p => p.id === action[2]);
  if (!text.trim()) return [];
  const i = optionIndex(text);
  if (i !== null && ids) return products.filter(p => p.id === ids[i]);
  const message = ' ' + normalize(text) + ' ';
  const skuMatches = products.filter(p => p.sku && p.sku.length >= 2 && message.includes(' ' + normalize(p.sku) + ' '));
  if (skuMatches.length) return skuMatches;
  return products.filter(p => p.name && message.includes(' ' + normalize(p.name) + ' '));
}

export function selection<T extends Item>(products: T[], history: Turn[], message: string) {
  const ids = listedIds(history, products);
  for (const h of [{sender:'customer', text: message}, ...[...history].reverse()]) {
    if (h.sender !== 'customer') {
      if (h.catalogIds || /^\d+[.)] .+? [—–-] ৳/m.test(h.text)) break;
      continue;
    }
    const matches = identify(h.text, products, ids);
    if (matches.length !== 0) return matches.length === 1 ? matches[0] : null;
    if (button.test(h.text)) break;
  }
  return null;
}

export function shoppingLanguage(history: Turn[], message: string) {
  const recent = [message, ...history.filter(h => h.sender === 'customer').map(h => h.text).reverse()]
    .find(t => !button.test(t) && /[a-z\u0980-\u09ff]/i.test(t));
  return /[\u0980-\u09ff]|\b(nibo|nebo|kinbo|kivabe|chai|korbo|dekhan|koto)\b/i.test(recent || '');
}

export function shoppingRequest(text: string) {
  return browse.test(text) || details.test(text) || change.test(text) || negotiate.test(text) || button.test(text);
}

function specs(p: Item, bn: boolean) {
  return [p.sku, bn ? `স্টকে ${p.stock}টি` : `${p.stock} in stock`,
    p.sizes && !/^(free|standard)$/i.test(p.sizes) ? (bn ? 'সাইজ ' : 'Sizes ') + p.sizes : '',
    p.color && p.color !== 'Standard' ? p.color : ''].filter(Boolean).join(' · ');
}

export function messengerCatalog(items: Item[], bn: boolean, more: boolean, origin?: string) {
  const elements = items.map((p, i) => {
    let image_url: string | undefined;
    try {
      const url = new URL(p.imageUrl || '', p.imageUrl?.startsWith('/') ? origin : undefined);
      if (url.protocol === 'https:' && !url.username && !url.password) image_url = url.href;
    } catch { /* An item without a public image can still be selected. */ }
    return {
      title: shorten(`${i+1}. ${p.name}`, 80), subtitle: shorten(`৳${p.price} · ${specs(p,bn)}`,80), image_url,
      buttons: [
        { type: 'postback', title: bn ? 'বিস্তারিত' : 'Details', payload: 'RU:details:' + p.id },
        { type: 'postback', title: bn ? 'অর্ডার করুন' : 'Order', payload: 'RU:order:' + p.id },
        ...(more ? [{ type: 'postback', title: bn ? 'আরও দেখুন' : 'More', payload: 'RU:more' }] : []),
      ],
    };
  });
  return { attachment: { type: 'template', payload: { template_type: 'generic', elements } } };
}

export function catalogTurn<T extends Item>({ products, message, history = [] }: {products:T[]; message:string; history?:Turn[]}) {
  const text = message.trim();
  const bn = shoppingLanguage(history, text);
  const say = (en:string, bangla:string) => bn ? bangla : en;
  const result = (reply: string, matchedProduct: T | null = null, cards?: T[], more = false) => ({
    reply, matchedProduct, cards, more, bn, needsHumanTransfer: false, handoffReason: '', remainingIds: [] as string[], reset: false, intent: 'stock_check' as const, extractedOrder: undefined,
  });
  const next = /^(more|next|show more|আরও|আরও দেখুন|আরো|RU:more)[!. ]*$/i.test(text);
  const action = text.match(button);
  const ids = listedIds(history, products);
  const exact = identify(text, products, ids);
  const choice = exact.length === 1 ? exact[0] : null;
  const previous = selection(products, history, '');
  if (ids?.length && !choice && !previous && /(?:01[3-9]\d{8}|^(?:order|buy|অর্ডার)$)/i.test(normalize(text)))
    return result(say('Please pick a product number first. I haven’t placed an order.', 'আগে পণ্যের নম্বরটি বেছে নিন। এখনও অর্ডার করিনি।'));
  const current = choice || previous;
  if ((action || (ids && optionIndex(text) !== null)) && !choice)
    return result(say('That option isn’t available. Ask for a fresh list.', 'এই অপশনটি পাওয়া যাচ্ছে না। নতুন তালিকা চাইতে পারেন।'));
  if (exact.length > 1 && !browse.test(text)) {
    return result(say('Which one do you prefer? Please send one item code.', 'কোনটি পছন্দ? একটি পণ্যের কোড লিখুন।'));
  }
  if (action?.[1] === 'order') return;
  if (action && choice) return productDetails(choice);
  if (current && /ask (?:the )?(?:shop|seller|owner)|send (?:my |this )?offer|দোকানে বলুন|অফার পাঠান/i.test(text)) {
    const offer = history.findLast(h => h.sender === 'customer' && /(?:^|\s|৳)[0-9০-৯]{3,6}(?![0-9০-৯])/.test(h.text));
    return {
      ...result(say('I’ve flagged this for the shop to review. The price hasn’t changed yet.',
        'দামের বিষয়ে দোকানের প্রতিনিধিকে দেখতে বলেছি। দাম এখনও বদলায়নি।'), current),
      needsHumanTransfer: true,
      handoffReason: ['Price request', current.sku || current.name, offer?.text || text].join(' · ').slice(0, 240),
    };
  }
  if (previous && /^(?:show (?:me )?(?:its |the )?)?(?:details|image|picture|photo|specs|বিস্তারিত|ছবি)(?: please| দেখান)?[.!? ]*$/i.test(text)) return productDetails(previous);
  if (previous && /^(?:size|change size to|সাইজ)\s*[:=]?\s*[\w-]+$/i.test(text) && !/^size (?:list|chart|options)$/i.test(text)) return;
  if (/\b(cancel|stop|complaint|refund|human|delivery|shipping|address|qty|quantity|pcs|order status|track|how to order)\b|বাতিল|অভিযোগ|ডেলিভারি|ঠিকানা|পরিমাণ|\d\s*(?:টি|টা|পিস)|01[3-9]\d{8}/i.test(text)) return;

  const bargaining = negotiate.test(text) || /^৳?\d{3,6}\s*(?:tk|taka|টাকা)?\s*(?:হবে|hobe|ok|দিবেন|diben)?$/i.test(normalize(text));
  const amount = bargaining ? Number(normalize(text).match(/(?:^| )(\d{3,6})(?= |$)/)?.[1] || 0) : 0;
  if (bargaining && current && !/cheaper|alternatives?|under|below|within|অন্য|কম দামে|কম দামের/i.test(text)) {
    const price = `${current.name} — ৳${current.price}`;
    return result(say(`${price}. ${amount && amount < current.price ? 'For ৳' + amount + ', reply “ask the shop” for approval. ' : ''}That’s our listed price. Would you like to order it or see cheaper options?`,
      `${price}। ${amount && amount < current.price ? '৳' + amount + ' প্রস্তাব করতে “দোকানে বলুন” লিখুন। ' : ''}এটাই দোকানের নির্ধারিত দাম। এটা নেবেন নাকি কম দামের বিকল্প দেখাব?`), current);
  }
  const query = normalize(text).split(' ').filter(t => t.length > 1 && !generic.has(t) && !/^\d+$/.test(t));
  const categoryRequest = query.length === 1 && ['powerbank', 'router', 'charger', 'watch', 'shirt'].includes(query[0]);
  const lastList = history.findLastIndex(h => h.sender === 'ai' && (h.catalogIds || /^\d+[.)] .+? [—–-] ৳/m.test(h.text)));
  const wasOrdering = history.slice(lastList + 1).some(h => h.sender === 'customer' && purchase.test(h.text));
  if (!categoryRequest && choice && !bargaining && !browse.test(text) &&
      (purchase.test(text) || (change.test(text) && wasOrdering) || (/\bwant\b/i.test(text) && choice.sku) ||
      (choice.sku && normalize(choice.sku) === normalize(text) && wasOrdering))) return;
  if (!categoryRequest && current && !bargaining && !next && ((choice && (!browse.test(text) || details.test(text))) ||
      (details.test(text) && !browse.test(text) && !change.test(text) && !purchase.test(text)))) {
    return productDetails(current);
  }
  function productDetails(current: T) {
    const description = String(current.description || '').replace(/<[^>]+>/g,' ').replace(/\s+/g,' ').trim();
    return result([`${current.name} — ৳${current.price}`, specs(current,bn), current.category, shorten(description,1300),
      current.stock > 0 ? say('Reply “order” to get this one, or pick another number.', 'এটি নিতে “অর্ডার” লিখুন অথবা অন্য নম্বর বেছে নিন।') : say('Out of stock.', 'স্টক শেষ।')].filter(Boolean).join('\n'), current);
  }
  const available = products.filter(p => p.stock > 0 && p.name && Number.isFinite(p.price));
  let matches = available.filter(p => {
    const haystack = ' ' + normalize([p.name,p.category,p.sku,p.color].join(' ')) + ' ';
    return query.every(t => haystack.includes(' ' + t + ' ') || haystack.includes(' ' + t + 's ') ||
      (t === 'powerbank' && normalize(p.description || '').includes('powerbank')));
  });
  if (next || (bargaining && current && !query.length) ||
      (!query.length && ids?.length && (change.test(text) || /some product|more options/i.test(text)))) {
    const pool = history.findLast(h => h.sender === 'ai' && h.catalogIds)?.remainingIds || [];
    const relevant = next ? pool : [...(ids || []), ...pool];
    matches = relevant.map(id => available.find(p => p.id === id)).filter((p): p is T => !!p);
    if (!next && !relevant.length && current) {
      matches = available.filter(p => normalize(current.name).includes('powerbank')
        ? normalize(p.name).includes('powerbank') : current.category && p.category === current.category);
    }
  }
  if (bargaining) {
    matches = matches.filter(p => (!current || p.price < current.price) && (!amount || p.price <= amount)).sort((a,b) => a.price - b.price);
  }
  if (change.test(text) && !choice && /\b(address|mobile|phone|name|size|quantity|qty)\b|ঠিকানা|নাম|সাইজ|পরিমাণ/i.test(text)) return;
  if (!next && !bargaining && !browse.test(text) && !change.test(text) && !(query.length && matches.length) &&
      !(purchase.test(text) && query.length && !choice)) return;
  if (!matches.length) return { ...result(next ? say('That was the last page.', 'এটাই শেষ পাতা।') :
    say('I couldn’t find an in-stock match. Could you share a different model or budget?', 'এমন পণ্য এখন স্টকে পেলাম না। অন্য কোনো মডেল বা বাজেট বলবেন?')), reset: !next && !bargaining };
  const cards = matches.slice(0,5);
  const remainingIds = matches.slice(cards.length).map(p => p.id);
  const list = cards.map((p,i) => `${i+1}. ${p.name} — ৳${p.price} · ${shorten(specs(p,bn),135)}`).join('\n');
  const hint = say('Which one do you like? Send its number for details.', 'কোনটি পছন্দ? বিস্তারিত জানতে নম্বরটি লিখুন।');
  return { ...result(list + '\n' + hint + (remainingIds.length ? say(' Reply “more” to see more.', ' আরও দেখতে “আরও” লিখুন।') : ''), null, cards, !!remainingIds.length), remainingIds };
}
