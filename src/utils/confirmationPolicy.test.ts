import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultPolicy, parsePolicy, spokenDecision } from './confirmationPolicy';
import { OrderConfirmations, confirmationPrompt } from '../server/orderConfirmations';
import { callResultPatch } from './socialOrder';
import type { Order } from '../types';

const order = {
  uid:'owner', shopKey:'shop', page:'page', sender:'customer', phone:'01700000000',
  orderId:'ord_evt_fixture', orderNumber:'WH-100', items:'Charger x 1', total:500, business:'Shop', bn:true,
};
const pending = {id:order.orderId, orderNumber:order.orderNumber, status:'pending', callStatus:'pending_call'} as Order;

test('default has no paid fallback and invalid settings are rejected', () => {
  assert.deepEqual(parsePolicy(defaultPolicy),{messenger:true,browser:true,mobile:false,delayMinutes:15});
  for (const p of [null,{}, {mobile:1},{browser:'true'},{messenger:null},{delayMinutes:0},{delayMinutes:721},{delayMinutes:1.5}]) {
    assert.throws(()=>parsePolicy(p && Object.keys(p).length ? {...defaultPolicy,...p} : p));
  }
});

test('all eight confirmation flows honor button and delay settings', () => {
  for (const messenger of [true,false]) for (const browser of [true,false]) for (const mobile of [true,false]) {
    const policy = parsePolicy({messenger,browser,mobile,delayMinutes:10});
    const ledger = new OrderConfirmations();
    const now = Date.now();
    const invite = ledger.create({...order,policy},now)!;
    assert.equal(ledger.create({...order,policy}),undefined);
    const prompt = confirmationPrompt(invite,'https://shop.example');
    assert.equal(prompt.buttons.length,Number(messenger)*2+Number(browser));
    assert.equal(!!ledger.browser(invite.token),browser);
    assert.equal(!!ledger.messenger(invite.buttonKey,order.shopKey,order.page,order.sender),messenger);
    assert.equal(ledger.canDial(invite,now),mobile && !messenger && !browser);
    assert.equal(ledger.canDial(invite,now+600000),mobile);
    invite.voiceUntil=now+660000;
    assert.equal(ledger.canDial(invite,now+600000),false);
    assert.equal(ledger.canDial(invite,now+660000),mobile);
    invite.dialing=true;
    assert.equal(ledger.canDial(invite,now+660001),false);
    assert.equal(ledger.decide(invite,'confirmed','browser'),false);
  }
});

test('single decision across channels survives reload, suppresses fallback, belongs to one merchant', () => {
  const ledger = new OrderConfirmations();
  const row = ledger.create({...order,policy:{...defaultPolicy,mobile:true}})!;
  assert.equal(ledger.browser(row.buttonKey),undefined);
  for (const args of [['other','page','customer'],['shop','other','customer'],['shop','page','other']]) {
    assert.equal(ledger.messenger(row.buttonKey,args[0],args[1],args[2]),undefined);
  }
  assert.ok(ledger.decide(row,'cancelled','browser'));
  assert.equal(ledger.decide(row,'confirmed','messenger'),false);
  const restored = new OrderConfirmations();
  restored.restore(JSON.parse(JSON.stringify(ledger.snapshot())));
  assert.equal(restored.canDial(restored.get(row.orderId)!,row.due+1),false);
  assert.deepEqual(restored.results('other','shop'),[]);
  restored.ack('owner','other',[row.orderId]);
  const [result]=restored.results('owner','shop');
  assert.equal(callResultPatch(pending,result)?.status,'cancelled');
  assert.equal(callResultPatch({...pending,status:'confirmed'},result),undefined);
  restored.ack('owner','shop',[row.orderId]);
  assert.deepEqual(restored.results('owner','shop'),[]);
});

test('review stays pending without another phone attempt, expired links and mismatched orders are ignored', () => {
  const ledger=new OrderConfirmations();
  const row=ledger.create({...order,policy:{...defaultPolicy,mobile:true}})!;
  ledger.decide(row,'review','browser');
  assert.equal(ledger.canDial(row,row.due+1),false);
  const patch=callResultPatch(pending,row.result!)!;
  assert.equal(patch.status,'pending');
  assert.equal(patch.callStatus,'not_required');
  assert.equal(callResultPatch({...pending,...patch},row.result!),undefined);
  assert.equal(callResultPatch({...pending,orderNumber:'WH-101'},row.result!),undefined);
  row.expires=Date.now()-1;
  assert.equal(ledger.browser(row.token),undefined);
  assert.equal(ledger.messenger(row.buttonKey,order.shopKey,order.page,order.sender),undefined);
});

test('voice accepts explicit Bangla and English choices, never questions, partial or negative speech', () => {
  for (const s of ['জি, কনফার্ম করুন।','অর্ডারটা কনফার্ম করুন','Confirm my order.','Yes, confirm!']) {
    assert.equal(spokenDecision(s),'confirmed',s);
  }
  for (const s of ['বাতিল করুন।','Cancel my order','cancel']) assert.equal(spokenDecision(s),'cancelled');
  for (const s of ['প্রতিনিধি','talk to an agent']) assert.equal(spokenDecision(s),'review');
  for (const s of ['','yes','not confirmed','cancel?','confirm or cancel','কনফার্ম করবেন না','না','আমি কি বাতিল করতে পারি?']) {
    assert.equal(spokenDecision(s),undefined,s);
  }
});
