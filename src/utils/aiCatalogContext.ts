import { calculateOrderTotals } from './commerce';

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
    /(?<![\p{L}\p{M}])(?:dhaka|chittagong|cumilla|comilla|brahmanbaria|kasba|sylhet|rajshahi|khulna|barisal|rangpur|mymensingh|gazipur|narayanganj|uttara|mirpur|dhanmondi|gulshan|banani|mohammadpur|savar|bogra|jessore|dinajpur|tangail|feni|cox'?s\s*bazar|noakhali|pabna|sirajganj|kushtia|faridpur|jamalpur|kishoreganj|manikganj|munshiganj|narsingdi|netrokona|sherpur|gopalganj|madaripur|shariatpur|chandpur|lakshmipur|bagerhat|chuadanga|jhenaidah|magura|meherpur|narail|satkhira|natore|naogaon|chapainawabganj|joypurhat|gaibandha|kurigram|lalmonirhat|nilphamari|panchagarh|thakurgaon|habiganj|moulvibazar|sunamganj|barguna|bhola|jhalokati|patuakhali|pirojpur|bandarban|khagrachhari|rangamati|ঢাকা|কুমিল্লা|ব্রাহ্মণবাড়িয়া|ব্রাহ্মণবাড়িয়া|কসবা|সিলেট|চট্টগ্রাম|খুলনা|রাজশাহী|বরিশাল|রংপুর|ময়মনসিংহ|ময়মনসিংহ|মিরপুর|উত্তরা|ধানমন্ডি|গুলশান|বনানী|মোহাম্মদপুর|গাজীপুর|নারায়ণগঞ্জ|নারায়ণগঞ্জ|সাভার)(?![\p{L}\p{M}])[^\n]*/iu;
  const match = text.match(districtRegex);
  if (match) {
    return match[0].replace(/[;.,]+$/, '').trim();
  }
  return '';
}

export interface OrderFields {
  customerName: string;
  phone: string;
  address: string;
  productName: string;
  quantity: number;
  size: string;
  isComplete: boolean;
}

const digits = (text: string) => text.replace(/[০-৯]/g, d => String(d.charCodeAt(0) - 0x09e6));
const phonePattern = /(?<!\d)(?:\+?88)?(01[3-9](?:[ -]?\d){8})(?!\d)/;
const qtyPattern = /(?:qty|quantity|পরিমাণ)\s*[:=]?\s*(\d+)|(\d+)\s*(?:qty|quantity|pcs?|pieces?|পিস|টা|টি)/i;
const orderIntent = /\b(order|buy|nibo|nebo|kinbo|chai|checkout)\b|কিনতে|নেব|নিব|অর্ডার|পাঠান/i;
const stopOrder = /\b(cancel|stop|refund|don't|do not|not now|lagbe na|nibo na)\b|বাতিল|লাগবে না|চাই না|করব না|নেব না|নিব না/i;
const howToOrder = /^(?:how (?:do i |can i |to )?(?:place (?:an? )?)?order|ক[িী]ভাবে অর্ডার করব[ো]?|kivabe order korbo)[?!. ]*$/i;

function selectedProduct<T extends CatalogPromptProduct>(products: T[], history: ChatTurnForPrompt[], turns: string[]) {
  const options = extractNumberedProductNamesFromHistory(history);
  for (const turn of [...turns].reverse()) {
    const text = turn.toLowerCase();
    const ordinal = /^\d{1,2}$/.test(text) ? Number(text) - 1 : detectOrdinalIndex(text);
    if (ordinal !== null && options[ordinal]) {
      const name = options[ordinal].toLowerCase();
      const matches = products.filter(p => p.name.toLowerCase().startsWith(name) || name.startsWith(p.name.toLowerCase()));
      if (matches.length === 1) return matches[0];
    }
    const exact = products.filter(p => (p.name.trim() && text.includes(p.name.toLowerCase())) ||
      (p.sku && p.sku.length > 2 && text.split(/[\s,!?]+/).includes(p.sku.toLowerCase())));
    if (exact.length === 1) return exact[0];
    if (exact.length > 1) return null;
    if (phonePattern.test(text) || extractAddressFromText(text)) continue;
    const words = text.match(/[\p{L}\p{M}\d-]+/gu)?.filter(w => w.length >= 3 && !STOP_WORDS.has(w)) || [];
    const matches = products.filter(p => words.some(w => p.name.toLowerCase().split(/\s+/).includes(w)));
    if (matches.length === 1) return matches[0];
  }
  return null;
}

type TurnParams<T> = {
  products: T[];
  message: string;
  history?: ChatTurnForPrompt[];
  deliveryInsideDhaka: number;
  deliveryOutsideDhaka: number;
  model?: { extractedOrder?: OrderFields };
};

// Read contact details only from the customer. A price, example phone or address in
// the assistant's own messages is never evidence for placing an order.
export function collectChannelOrder<T extends CatalogPromptProduct>(params: TurnParams<T>) {
  const all = params.history || [];
  const boundary = all.findLastIndex(h => h.sender === 'customer' ? stopOrder.test(h.text)
    : /WH-[A-Z0-9]+|সফলভাবে (?:গ্রহণ|কনফার্ম)|pending confirmation/i.test(h.text));
  const history = all.slice(boundary + 1);
  const message = digits(params.message.trim());
  const turns = [...history.filter(h => h.sender === 'customer').map(h => digits(h.text.trim())), message];
  const english = !/[\u0980-\u09ff]/.test(turns.join(' ')) && !/\b(nibo|nebo|kinbo|kivabe|chai|korbo)\b/i.test(turns.join(' '));
  const ask = (bn: string, en: string) => english ? en : bn;
  const product = selectedProduct(params.products, history, turns);
  const question = (reply: string) => ({ reply, intent: 'order_collect' as const, matchedProduct: product, extractedOrder: undefined });
  if (/\b(order status|where is my order|track my order|confirm koren)\b|অর্ডার.*(?:অবস্থা|কোথায়)/i.test(message)) return;
  if (stopOrder.test(message)) return question(ask('ঠিক আছে, নতুন অর্ডার করছি না।', 'Understood. I won’t place a new order.'));
  if (howToOrder.test(message) && !product) {
    return question(ask('এখানেই অর্ডার করতে পারবেন। কোন পণ্যটি নিতে চান? নাম বা কোডটি পাঠাবেন?', 'You can order right here. Which item would you like? Send its name or code.'));
  }
  const text = turns.join('\n');
  const model = params.model?.extractedOrder;
  const phone = [...text.matchAll(new RegExp(phonePattern, 'g'))].at(-1)?.[1].replace(/\D/g, '') || '';
  const buying = turns.some(t => orderIntent.test(t) && !howToOrder.test(t) && !/status|track|where|অবস্থা|কোথায়/i.test(t)) ||
    (Boolean(product || phone) && turns.some(t => howToOrder.test(t)));
  if (!buying && !howToOrder.test(message)) return;
  if (/[?？]|\b(price|cost|stock|charge|koto|when|why|status)\b|দাম|কত|কবে|স্ট্যাটাস/i.test(message) && !howToOrder.test(message) && !orderIntent.test(message)) return;
  if (howToOrder.test(message) && phone) return question(ask('নতুন অর্ডার করতে পণ্যের নাম ও পরিমাণ জানাবেন?', 'For a new order, please send the item and quantity.'));
  if (!product) return question(phone
    ? ask('আপনার তথ্য পেয়েছি। কোন পণ্যটি রাখব? নাম বা কোডটি লিখবেন?', 'Thanks for the details. Which item should I put down for you?')
    : ask('কোন পণ্যটি নিতে চান? নাম বা কোডটি দিন।', 'Which item would you like? Please send the name or code.'));
  const quantityMatch = [...text.matchAll(new RegExp(qtyPattern, 'gi'))].at(-1);
  const quantity = quantityMatch ? Number(quantityMatch[1] || quantityMatch[2]) : 1;
  if (!Number.isSafeInteger(quantity) || quantity < 1 || !(product.stock >= quantity)) {
    return question(ask(`এই মুহূর্তে ${product.name} আছে ${product.stock}টি। অন্য কোনো পণ্য দেখাব?`, `We have ${product.stock} of ${product.name} available. Would you like another option?`));
  }
  const supplied = (value?: string) => typeof value === 'string' && text.toLowerCase().includes(value.trim().toLowerCase()) ? value.trim() : '';
  const lines = text.replace(new RegExp(phonePattern, 'g'), '\n').split(/[\n,;]+/).map(l => l.trim()).filter(Boolean);
  const nameLine = [...lines].reverse().find(l => !orderIntent.test(l) && !extractAddressFromText(l) && detectOrdinalIndex(l) === null &&
    !/^(?:delivery|price|can |what |how |which |size|color|show |list |কত|দাম|সাইজ|ডেলিভারি|হ্যাঁ|জি|ধন্যবাদ)/i.test(l) &&
    !product.name.toLowerCase().includes(l.toLowerCase()) && !/^(hi|hello|yes|ok|first|second|thanks|thank you|please|হ্যাঁ|জি|ধন্যবাদ)\b/i.test(l) &&
    /^(?:name\s*[:=]?|নাম\s*[:=]?)?\s*[\p{L}\p{M}. ]{2,60}$/iu.test(l));
  const customerName = (supplied(model?.customerName) || nameLine?.replace(/^(?:name|নাম)\s*[:=]?\s*/i, '') || '').slice(0, 120);
  const address = (supplied(model?.address) || [...turns].reverse().map(t => {
    if (/[?？]|\b(?:charge|cost|fee|price)\b|চার্জ|কত/i.test(t)) return '';
    const rest = t.replace(phonePattern, '\n').replace(qtyPattern, '').trim();
    const line = rest.split('\n').find(l => extractAddressFromText(l))?.trim();
    if (!line) return '';
    return (!orderIntent.test(line) && !/^(?:address|ঠিকানা|location|and )/i.test(line) ? line.replace(customerName, '') : extractAddressFromText(line))
      .replace(/^[ ,]+|[ ,]+$/g, '');
  }).find(Boolean) || '').slice(0, 300);
  const sizes = String(product.sizes || '').split(/[,/|]/).map(s => s.trim()).filter(Boolean);
  const size = sizes.find(s => text.toLowerCase().split(/[\s,]+/).includes(s.toLowerCase())) || supplied(model?.size).slice(0, 60);
  if (sizes.length > 1 && !sizes.some(s => s.toLowerCase() === size.toLowerCase())) {
    return question(ask(`কোন সাইজটি নেবেন? ${sizes.join(', ')} আছে।`, `Which size would you like? We have ${sizes.join(', ')}.`));
  }
  if (!customerName || sizes.some(size => size.toLowerCase() === customerName.toLowerCase())) {
    return question(ask(`${product.name} কার নামে রাখব?`, `What name should I use for the ${product.name} order?`));
  }
  if (!phone) return question(ask(`ধন্যবাদ ${customerName}। অর্ডার যাচাইয়ের জন্য কোন মোবাইল নম্বরে কল করতে পারি?`, `Thanks, ${customerName}. Which mobile number can we call to verify the order?`));
  if (!address) return question(ask('ডেলিভারির জন্য আপনার এলাকা ও বিস্তারিত ঠিকানাটা লিখবেন?', 'What’s the delivery address, including your area?'));
  const totals = calculateOrderTotals(product.price, quantity, address, params.deliveryInsideDhaka, params.deliveryOutsideDhaka);
  return {
    intent: 'order_collect' as const,
    reply: ask(`ধন্যবাদ ${customerName}। ${product.name} × ${quantity}, ডেলিভারিসহ মোট ৳${totals.totalAmount}। অর্ডারটি যাচাইয়ের অপেক্ষায় আছে।`,
      `Thanks, ${customerName}. ${product.name} × ${quantity} comes to ৳${totals.totalAmount} including delivery. Your order is pending confirmation.`),
    matchedProduct: product,
    extractedOrder: { customerName, phone, address, productName: product.name, quantity, size, isComplete: true },
  };
}

export function buildFallbackChannelReply<T extends CatalogPromptProduct>(params: TurnParams<T>) {
  const order = collectChannelOrder(params);
  if (order) return order;
  const { message, history = [] } = params;
  const english = !/[\u0980-\u09ff]/.test(message);
  const answer = (bn: string, en: string) => ({ reply: english ? en : bn, intent: 'faq' as const, matchedProduct: null, extractedOrder: undefined });
  if (/delivery|shipping|ডেলিভারি/i.test(message)) {
    return answer(`ঢাকার ভেতরে ৳${params.deliveryInsideDhaka}, বাইরে ৳${params.deliveryOutsideDhaka}।`, `Delivery is ৳${params.deliveryInsideDhaka} inside Dhaka and ৳${params.deliveryOutsideDhaka} elsewhere.`);
  }
  if (/^(thanks?|thank you|ধন্যবাদ)[!. ]*$/i.test(message)) return answer('আপনাকেও ধন্যবাদ!', 'You’re welcome!');
  if (/^(hi|hello|hey|হ্যালো|হাই)[!. ]*$/i.test(message)) return answer('হ্যালো! কী খুঁজছেন?', 'Hi! What are you looking for?');
  const selected = selectedProduct(params.products, history, [...history.filter(h => h.sender === 'customer').map(h => h.text), message]);
  if (selected) return answer(`${selected.name} এর দাম ৳${selected.price}। স্টকে আছে ${selected.stock}টি।`, `${selected.name} costs ৳${selected.price}. We have ${selected.stock} in stock.`);
  if (!/list|catalog|products|লিস্ট|তালিকা|দেখান/i.test(message)) return answer('আরেকটু বিস্তারিত বলবেন?', 'Could you tell me a little more?');
  const candidates = selectRelevantCatalogProducts(params.products, message, history, 5);
  if (!candidates.length) return answer('এই মুহূর্তে পণ্যের তালিকা পাওয়া যাচ্ছে না।', 'The catalog is unavailable right now.');
  const list = candidates.map((p,i) => `${i+1}. ${p.name} — ৳${p.price}`).join('\n');
  return answer(`${list}\nকোনটি দেখতে চান?`, `${list}\nWhich one would you like to see?`);
}

export function truncateForChannelDispatch(text: string, channel: 'facebook_page' | 'messenger' | 'whatsapp' | 'instagram'): string {
  const maxLen = channel === 'whatsapp' ? 3800 : 1850;
  const trimmed = String(text || '').trim();
  if (trimmed.length <= maxLen) return trimmed;
  return `${trimmed.slice(0, maxLen - 3)}...`;
}
