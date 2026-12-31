export interface CatalogPromptProduct {
  id: string;
  sku?: string;
  name: string;
  category?: string;
  price: number;
  stock: number;
  sizes?: string;
  color?: string;
  description?: string;
}

export interface ChatTurnForPrompt {
  sender: string;
  text: string;
}

const TOKEN_SYNONYMS: Record<string, string[]> = {
  man: ['men', 'mens', 'male', 'boy', 'gents', 'panjabi', 'shirt', 't-shirt', 'tshirt', 'polo', 'pant'],
  men: ['man', 'mens', 'male', 'gents', 'panjabi', 'shirt', 't-shirt', 'tshirt', 'polo', 'pant'],
  cloth: ['shirt', 't-shirt', 'tshirt', 'panjabi', 'pant', 'kurti', 'saree', 'dress', 'cotton', 'fashion', 'wear', 'hoodie', 'jacket'],
  clothes: ['shirt', 't-shirt', 'tshirt', 'panjabi', 'pant', 'kurti', 'saree', 'dress', 'cotton', 'fashion', 'wear', 'hoodie'],
  clothing: ['shirt', 't-shirt', 'tshirt', 'panjabi', 'pant', 'kurti', 'saree', 'dress', 'cotton', 'fashion', 'wear'],
  baby: ['kids', 'child', 'children', 'infant', 'blanket'],
  kid: ['kids', 'baby', 'child', 'children'],
  kids: ['kid', 'baby', 'child', 'children'],
  power: ['powerbank', 'power bank', 'charger', 'battery', 'baseus', 'mah'],
  powerbank: ['power', 'charger', 'battery', 'baseus', 'mah'],
  light: ['ring', 'lamp', 'led', 'tripod'],
  wifi: ['router', 'extender', 'network', 'wireless'],
  watch: ['smartwatch', 'smart watch', 'strap', 'band'],
};

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'you', 'can', 'give', 'me', 'want', 'buy', 'order',
  'this', 'that', 'one', 'first', 'second', 'third', 'last', 'list', 'product',
  'products', 'price', 'stock', 'please', 'hello', 'hey', 'bro', 'vai', 'bhai',
  'apu', 'quantity', 'qty', 'how', 'much', 'is', 'are', 'in', 'to', 'of', 'a', 'an',
  'দাম', 'কত', 'আছে', 'অর্ডার', 'করব', 'করতে', 'চাই', 'প্রোডাক্ট', 'লিস্ট',
]);

function tokenizeQuery(text: string): string[] {
  const rawTokens = text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && !STOP_WORDS.has(t));

  const expanded = new Set<string>();
  for (const tok of rawTokens) {
    expanded.add(tok);
    const syns = TOKEN_SYNONYMS[tok];
    if (syns) {
      for (const s of syns) expanded.add(s);
    }
  }
  return Array.from(expanded);
}

/**
 * Selects the most relevant products (up to `maxCount`) using current customer text + recent history,
 * keeping AI system instructions fast (~2-3 KB) even when a store has 200-1000+ synced catalog items.
 */
export function selectRelevantCatalogProducts<T extends CatalogPromptProduct>(
  products: T[],
  message: string,
  history: ChatTurnForPrompt[] = [],
  maxCount = 45
): T[] {
  if (!Array.isArray(products) || products.length === 0) return [];
  if (products.length <= maxCount) return products;

  const recentText = [message, ...history.slice(-6).map((h) => h.text || '')].join(' ');
  const tokens = tokenizeQuery(recentText);

  const scored = products.map((p, idx) => {
    const nameLower = String(p.name || '').toLowerCase();
    const catLower = String(p.category || '').toLowerCase();
    const skuLower = String(p.sku || '').toLowerCase();
    const colorLower = String(p.color || '').toLowerCase();
    const descLower = String(p.description || '').slice(0, 160).toLowerCase();

    let score = p.stock > 0 ? 1 : -5;
    for (const tok of tokens) {
      if (nameLower.includes(tok)) score += 12;
      if (catLower.includes(tok)) score += 8;
      if (skuLower.includes(tok)) score += 10;
      if (colorLower.includes(tok)) score += 5;
      if (descLower.includes(tok)) score += 3;
    }
    return { product: p, score, idx };
  });

  scored.sort((a, b) => (b.score !== a.score ? b.score - a.score : a.idx - b.idx));
  return scored.slice(0, maxCount).map((entry) => entry.product);
}

export function formatCompactCatalogLine(p: CatalogPromptProduct): string {
  const cleanName = String(p.name || '').replace(/\s+/g, ' ').trim().slice(0, 75);
  const parts = [
    `ID:${p.id}`,
    p.sku ? `SKU:${p.sku}` : '',
    cleanName,
    p.category ? `Cat:${p.category}` : '',
    `Price:৳${p.price}`,
    `Stock:${p.stock}`,
    p.sizes && p.sizes !== 'Free' && p.sizes !== 'Standard' ? `Sizes:${p.sizes}` : '',
    p.color && p.color !== 'Standard' ? `Color:${p.color}` : '',
  ].filter(Boolean);
  return parts.join(' | ');
}

function extractNumberedProductNamesFromHistory(history: ChatTurnForPrompt[]): string[] {
  for (let i = history.length - 1; i >= 0; i--) {
    const turn = history[i];
    if (turn.sender === 'customer') continue;
    const lines = String(turn.text || '').split('\n');
    const numbered: string[] = [];
    for (const line of lines) {
      const m = line.match(/^\s*(\d+)[.)]\s+(.+?)(?:\s+[—\-–]\s+৳|$)/);
      if (m && m[2]) {
        numbered.push(m[2].trim());
      }
    }
    if (numbered.length > 0) return numbered;
  }
  return [];
}

function detectOrdinalIndex(text: string): number | null {
  const lower = text.toLowerCase();
  if (/\b(1st|first)\b|প্রথম|১ম/.test(lower)) return 0;
  if (/\b(2nd|second)\b|দ্বিতীয়|২য়/.test(lower)) return 1;
  if (/\b(3rd|third)\b|তৃতীয়|৩য়/.test(lower)) return 2;
  if (/\b(4th|fourth)\b|চতুর্থ|৪র্থ/.test(lower)) return 3;
  if (/\b(5th|fifth)\b|পঞ্চম|৫ম/.test(lower)) return 4;
  return null;
}

export function extractAddressFromText(text: string): string {
  const explicitAddr = text.match(/(?:address|ঠিকানা|location|লোকেশন|এলাকা)\s*[:=]\s*([^\n,]+(?:,[^\n,]+)?)/i);
  if (explicitAddr && explicitAddr[1]) {
    return explicitAddr[1].trim();
  }
  const districtRegex =
    /\b(?:dhaka|chittagong|comilla|brahmanbaria|kasba|sylhet|rajshahi|khulna|barisal|rangpur|mymensingh|gazipur|narayanganj|uttara|mirpur|dhanmondi|gulshan|banani|mohammadpur|savar|bogra|jessore|dinajpur|tangail|feni|cox'?s\s*bazar|noakhali|pabna|sirajganj|kushtia|faridpur|jamalpur|kishoreganj|manikganj|munshiganj|narsingdi|netrokona|sherpur|gopalganj|madaripur|shariatpur|chandpur|lakshmipur|bagerhat|chuadanga|jhenaidah|magura|meherpur|narail|satkhira|natore|naogaon|chapainawabganj|joypurhat|gaibandha|kurigram|lalmonirhat|nilphamari|panchagarh|thakurgaon|habiganj|moulvibazar|sunamganj|barguna|bhola|jhalokati|patuakhali|pirojpur|bandarban|khagrachhari|rangamati|ঢাকা|কুমিল্লা|ব্রাহ্মণবাড়িয়া|ব্রাহ্মণবাড়িয়া|কসবা|সিলেট|চট্টগ্রাম|খুলনা|রাজশাহী|বরিশাল|রংপুর|ময়মনসিংহ|ময়মনসিংহ|মিরপুর|উত্তরা|ধানমন্ডি|গুলশান|বনানী|মোহাম্মদপুর|গাজীপুর|নারায়ণগঞ্জ|নারায়ণগঞ্জ|সাভার)\b[^\n]*/i;
  const match = text.match(districtRegex);
  if (match) {
    return match[0].replace(/[;.,]+$/, '').trim();
  }
  return '';
}

export function extractCustomerNameFromText(text: string, fallback = ''): string {
  const nameMatch = text.match(/(?:my\s*name\s*is|name\s*is|নাম\s*(?:হলো|হচ্ছে|:|is)?)\s*([A-Za-z\u0980-\u09FF\s.]{2,30})/i);
  if (nameMatch && nameMatch[1]) {
    return nameMatch[1].replace(/[,\n;]/g, '').trim();
  }
  const lines = text.split(/[\n,]+/).map((l) => l.trim()).filter(Boolean);
  for (const line of lines) {
    if (/^(?:md\.?|mohammed|riaz|uddin|ahmed|khan|hassan|hossain|akter|begum|rahman|[a-z]{3,}\s+[a-z]{3,})/i.test(line)) {
      if (!/\d{5,}/.test(line) && !/power\s*bank|router|panjabi|saree|delivery|order|t-shirt/i.test(line)) {
        return line;
      }
    }
  }
  if (fallback && !fallback.toLowerCase().startsWith('customer ') && !fallback.toLowerCase().startsWith('test ')) {
    return fallback;
  }
  return '';
}

/**
 * Context-aware fallback used only if Gemini times out or fails, ensuring ordinal choices
 * ("first one") or phone/address replies don't blindly dump a generic 5-product catalog list.
 */
export function buildFallbackChannelReply<T extends CatalogPromptProduct>(params: {
  products: T[];
  message: string;
  history?: ChatTurnForPrompt[];
  deliveryInsideDhaka: number;
  deliveryOutsideDhaka: number;
  customerName?: string;
}): {
  reply: string;
  intent: 'faq' | 'stock_check' | 'order_collect';
  matchedProduct: T | null;
  extractedOrder?: {
    customerName: string;
    phone: string;
    address: string;
    productName: string;
    quantity: number;
    size: string;
    isComplete: boolean;
  };
} {
  const history = params.history || [];
  const combinedHistory = [...history.map((h) => h.text), params.message].join(' ');
  const ordinalIdx = detectOrdinalIndex(combinedHistory);
  const numberedFromHistory = extractNumberedProductNamesFromHistory(history);

  let selectedProd: T | null = null;
  if (ordinalIdx !== null && numberedFromHistory[ordinalIdx]) {
    const targetName = numberedFromHistory[ordinalIdx].toLowerCase();
    selectedProd =
      params.products.find((p) => p.name.toLowerCase().includes(targetName.slice(0, 24))) ||
      params.products.find((p) => targetName.includes(p.name.toLowerCase().slice(0, 20))) ||
      null;
  }
  if (!selectedProd) {
    const relevant = selectRelevantCatalogProducts(params.products, params.message, history, 10);
    selectedProd = relevant[0] || params.products[0] || null;
  }

  const phoneMatch = combinedHistory.match(/(?:\+?88)?(01[3-9]\d{8})/);
  const qtyMatch = combinedHistory.match(/(?:qty|quantity|পিস|টা)\s*[:=]?\s*(\d+)/i) || combinedHistory.match(/\b(\d+)\s*(?:qty|quantity|pcs|piece|পিস|টা)/i);
  const qty = qtyMatch ? Math.max(1, Math.min(20, Number(qtyMatch[1]) || 1)) : 1;
  const addressFound = extractAddressFromText(combinedHistory);
  const customerNameFound = extractCustomerNameFromText(combinedHistory, params.customerName);

  // Check if order was already confirmed previously in the chat
  const alreadyConfirmed = history.some(
    (h) =>
      h.sender === 'ai' &&
      (h.text.includes('সফলভাবে গ্রহণ করা হয়েছে') ||
        h.text.includes('সফলভাবে গ্রহণ করা হয়েছে') ||
        h.text.includes('সফলভাবে কনফার্ম করা হয়েছে') ||
        h.text.includes('ইতিপূর্বে সফলভাবে') ||
        h.text.includes('অর্ডার নম্বর WH-'))
  );

  if (alreadyConfirmed && selectedProd) {
    const phoneStr = phoneMatch ? ` (${phoneMatch[1]})` : '';
    return {
      intent: 'order_collect',
      matchedProduct: selectedProd,
      reply: `আপনার অর্ডারটি (প্রোডাক্ট: "${selectedProd.name.slice(0, 50)}") ইতিমধ্যে সফলভাবে গ্রহণ করা হয়েছে। ডেলিভারি নিশ্চিত করতে আমাদের প্রতিনিধি খুব শীঘ্রই${phoneStr} আপনার সাথে যোগাযোগ করবে। অন্য কোনো প্রশ্ন বা নতুন কোনো প্রোডাক্ট দেখতে চাইলে জানান!`,
      extractedOrder: {
        customerName: customerNameFound || params.customerName || 'Customer',
        phone: phoneMatch ? phoneMatch[1] : '',
        address: addressFound || 'Dhaka',
        productName: selectedProd.name,
        quantity: qty,
        size: '',
        isComplete: false, // Already placed, do not re-trigger new order
      },
    };
  }

  const hasOrderIntent =
    Boolean(phoneMatch) ||
    Boolean(addressFound) ||
    ordinalIdx !== null ||
    /\b(order|buy|confirm|chay|chai|nibo|নিব|অর্ডার)\b/i.test(params.message);

  if (hasOrderIntent && selectedProd) {
    const isDhaka = /\bdhaka\b|ঢাকা|mirpur|uttara|dhanmondi|gulshan|banani|mohammadpur/i.test(addressFound || combinedHistory);
    const deliveryFee = isDhaka ? params.deliveryInsideDhaka : params.deliveryOutsideDhaka;
    const total = selectedProd.price * qty + deliveryFee;

    // Both phone and address/location present -> Finalize order immediately!
    if (phoneMatch && addressFound) {
      const nameGreeting = customerNameFound ? ` ${customerNameFound}` : '';
      return {
        intent: 'order_collect',
        matchedProduct: selectedProd,
        reply: `ধন্যবাদ${nameGreeting}! আপনার অর্ডারটি সফলভাবে গ্রহণ করা হয়েছে।\nপ্রোডাক্ট: "${selectedProd.name.slice(0, 55)}"\nপরিমাণ: ${qty}টি (৳${selectedProd.price})\nডেলিভারি চার্জ: ৳${deliveryFee} (${addressFound})\nসর্বমোট: ৳${total} (ক্যাশ অন ডেলিভারি)\nফোন: ${phoneMatch[1]}\nঅর্ডারটি নিশ্চিত করতে আমাদের প্রতিনিধি/অটো-কল খুব শীঘ্রই আপনার সাথে যোগাযোগ করবে।`,
        extractedOrder: {
          customerName: customerNameFound || params.customerName || 'Customer',
          phone: phoneMatch[1],
          address: addressFound,
          productName: selectedProd.name,
          quantity: qty,
          size: '',
          isComplete: true,
        },
      };
    }

    // Phone present, but address missing -> Ask strictly for address
    if (phoneMatch) {
      return {
        intent: 'order_collect',
        matchedProduct: selectedProd,
        reply: `ধন্যবাদ! আপনার ফোন নম্বর (${phoneMatch[1]}) ও পছন্দের প্রোডাক্ট "${selectedProd.name.slice(0, 50)}" (${qty} পিস × ৳${selectedProd.price} + ডেলিভারি ৳${deliveryFee} = মোট ৳${total}) পেয়েছি। অর্ডারটি ফাইনাল কনফার্ম করতে অনুগ্রহ করে আপনার বিস্তারিত ডেলিভারি ঠিকানা (জেলা/থানা/এলাকা) দিন।`,
        extractedOrder: {
          customerName: customerNameFound || params.customerName || 'Customer',
          phone: phoneMatch[1],
          address: '',
          productName: selectedProd.name,
          quantity: qty,
          size: '',
          isComplete: false,
        },
      };
    }

    return {
      intent: 'order_collect',
      matchedProduct: selectedProd,
      reply: `জ্বি অবশ্যই! "${selectedProd.name.slice(0, 65)}" স্টকে আছে (দাম ৳${selectedProd.price}, ডেলিভারি ঢাকার ভেতরে ৳${params.deliveryInsideDhaka}, বাইরে ৳${params.deliveryOutsideDhaka})। অর্ডার কনফার্ম করতে আপনার নাম, ফোন নম্বর (01XXXXXXXXX) এবং ডেলিভারি ঠিকানা জানান।`,
      extractedOrder: {
        customerName: customerNameFound || params.customerName || '',
        phone: '',
        address: addressFound,
        productName: selectedProd.name,
        quantity: qty,
        size: '',
        isComplete: false,
      },
    };
  }

  const requestedCount = /\b10\b|১০/.test(params.message) ? 8 : 5;
  const candidates = selectRelevantCatalogProducts(params.products, params.message, history, requestedCount);
  if (candidates.length === 0) {
    return {
      intent: 'faq',
      matchedProduct: null,
      reply: `ধন্যবাদ আপনার মেসেজের জন্য! ঢাকার ভেতরে ডেলিভারি ৳${params.deliveryInsideDhaka}, বাইরে ৳${params.deliveryOutsideDhaka}। প্রোডাক্ট ক্যাটালগ সিঙ্ক করা হলে দাম ও স্টক অটোমেটিক জানানো হবে।`,
    };
  }

  const listText = candidates
    .map(
      (p, idx) =>
        `${idx + 1}. ${p.name.slice(0, 62)} — ৳${p.price}${p.stock > 0 ? ` (স্টক: ${p.stock})` : ' (স্টক শেষ)'}`
    )
    .join('\n');

  return {
    intent: 'stock_check',
    matchedProduct: candidates[0],
    reply: `আসসালামু আলাইকুম! আমাদের কিছু জনপ্রিয় প্রোডাক্ট:\n${listText}\nডেলিভারি: ঢাকার ভেতরে ৳${params.deliveryInsideDhaka}, বাইরে ৳${params.deliveryOutsideDhaka}। পছন্দের প্রোডাক্টের নম্বর (যেমন 1 বা 2) অথবা নাম লিখে অর্ডার করতে আপনার নাম, ফোন ও ঠিকানা দিন।`,
  };
}

export function truncateForChannelDispatch(text: string, channel: 'facebook_page' | 'messenger' | 'whatsapp' | 'instagram'): string {
  const maxLen = channel === 'whatsapp' ? 3800 : 1850;
  const trimmed = String(text || '').trim();
  if (trimmed.length <= maxLen) return trimmed;
  return `${trimmed.slice(0, maxLen - 3)}...`;
}
