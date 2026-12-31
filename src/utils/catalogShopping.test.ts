import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildFallbackChannelReply, type ChatTurnForPrompt } from './aiCatalogContext';
import { catalogTurn, messengerCatalog } from './catalogShopping';
import { restockOnDelete, removeCustomerPurchase } from './orderDeletion';

const products = [
  { id: 't', name: 'Everyday Cotton Tee', sku: 'TS-01', stock: 1, price: 600, sizes: 'M,L' },
  { id: 'p', name: 'Baseus Power Bank', sku: 'PB-01', stock: 5, price: 2511, color: 'Black', description: 'USB-C 20000mAh', imageUrl: 'https://example.org/p.png' },
  { id: 'b', name: 'Mini Powerbank', sku: 'PB-02', stock: 4, price: 1800, imageUrl: '/p.png' },
  { id: 'x', name: 'Old Power bank', sku: 'PB-03', stock: 0, price: 700 },
];
function conversation() {
  const history: ChatTurnForPrompt[] = [];
  return (message: string) => {
    const r = buildFallbackChannelReply({ products, history, message, deliveryInsideDhaka: 70, deliveryOutsideDhaka: 130 });
    history.push({sender:'customer', text:message}, {sender:'ai', text:r.reply,
      ...('cards' in r && r.cards ? {catalogIds:r.cards.map(p=>p.id), remainingIds:r.remainingIds} : {})});
    return r;
  };
}

test('screenshot transcript never orders the first product or treats a shopping request as a name', () => {
  const send = conversation();
  send('How to order?');
  for (const query of ['I want to order a Power bank', 'give me some power bank list', 'পাওয়ার ব্যাংক দেখান']) {
    const r = send(query);
    assert.match(r.reply, /Baseus.*2511/);
    assert.match(r.reply, /Mini.*1800/);
    assert.doesNotMatch(r.reply, /Cotton|Old|name|phone/);
    assert.equal(r.matchedProduct, null);
  }
  for (const text of ['give me some product from your side', '8801712345678', 'Comilla']) {
    const r = send(text);
    assert.equal(r.extractedOrder, undefined);
    assert.doesNotMatch(r.reply, /Thanks, give|pending|confirmed/i);
  }
  assert.match(send('RU:order:p').reply, /name/);
});

test('details, counteroffer, cheaper products and a new selection use actual stock and prices', () => {
  const send = conversation();
  send('power bank list');
  assert.match(send('1').reply, /Black.*\nUSB-C 20000mAh/);
  const offer = send('can you do 1200?');
  assert.match(offer.reply, /2511/);
  assert.equal(offer.extractedOrder, undefined);
  const cheap = send('cheaper options');
  assert.match(cheap.reply,/1. Mini Powerbank/);
  assert.doesNotMatch(cheap.reply,/Baseus|Tee/);
  assert.match(send('order 1').reply, /name/i);
  assert.equal(send('Nadia\n01712345678\nComilla').extractedOrder?.productName, 'Mini Powerbank');
});

test('button and ordinal switches keep buyer name and last valid quantity, price and selection', () => {
  const send = conversation();
  send('give me some power bank list');
  assert.match(send('RU:details:b').reply,/1800/);
  send('RU:order:b');
  send('Nadia');
  assert.match(send('switch to first one').reply,/mobile/);
  send('quantity 6');
  send('change quantity to 2');
  send('01712345678');
  const r = send('Comilla');
  assert.equal(r.extractedOrder?.customerName, 'Nadia');
  assert.equal(r.extractedOrder?.quantity, 2);
  assert.equal(r.matchedProduct?.id, 'p');
  assert.match(r.reply, /5152/);
});

test('numbered options stay bound to IDs, missing products are not substituted and no matches stay empty', () => {
  const history = [{sender:'ai',text:'',catalogIds:['b','p']}];
  assert.equal(catalogTurn({products,history,message:'১'})?.matchedProduct?.id, 'b');
  assert.match(catalogTurn({products:products.slice(0,2),history,message:'1'})!.reply,/available/);
  assert.equal(catalogTurn({products, message:'show me cameras'})?.cards, undefined);
  const cards = messengerCatalog(products.slice(1),false,true,'https://example.org');
  const items = cards.attachment.payload.elements;
  assert.equal(items[1].image_url, 'https://example.org/p.png');
  assert.equal(items[2].image_url, undefined);
  assert.equal(items[0].buttons[1].payload, 'RU:order:p');
  assert.equal(items[1].buttons[2].payload, 'RU:more');
});

test('deletion reverses reserved stock only and never drives customer counters below zero', () => {
  for (const status of ['pending','confirmed','booked','delivered','cancelled'] as const) {
    assert.equal(restockOnDelete({status,productId:'p',quantity:2}), ['pending','confirmed'].includes(status) ? 2 : 0);
  }
  assert.deepEqual(removeCustomerPurchase({totalOrders:1,totalSpent:0}, 1250),{totalOrders:0,totalSpent:0});
});

test('a later page and a budget filter preserve only the products shown', () => {
  const many = Array.from({length:8},(_,i) => ({...products[1],id:'p'+i,name:'Model '+i+' Power Bank'}));
  const first = catalogTurn({products:many,message:'power bank list'})!;
  assert.equal(first.cards?.length, 5);
  const more = catalogTurn({products:many, message:'RU:more', history:[{sender:'ai',text:first.reply,
    catalogIds:first.cards!.map(p=>p.id),remainingIds:first.remainingIds}]});
  assert.deepEqual(more?.cards?.map(p=>p.id), ['p5','p6','p7']);
  assert.deepEqual(catalogTurn({products,message:'show power banks under 2000'})?.cards?.map(p=>p.id), ['b']);
});

test('no reuse of premature contact details, requested variants and corrected quantities are honored', () => {
  const send = conversation();
  send('product list');
  send('01712345678');
  send('Comilla');
  assert.match(send('RU:order:t').reply, /size/);
  send('size M');
  send('change size to L');
  assert.match(send('Nadia').reply, /mobile/);
  send('01712345678');
  assert.equal(send('Comilla').extractedOrder?.size, 'L');
});
