import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, symlink, copyFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import { createHmac } from 'node:crypto';
import { createServer } from 'node:net';
import { once } from 'node:events';
import { spawn } from 'node:child_process';

// Use a private copy with no .env or user data. All provider I/O is stubbed.
test('Messenger retry → one response → pending order → one voice request → authenticated result', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'rucommerce-test-'));
  const socket = createServer().listen(0, '127.0.0.1');
  await once(socket, 'listening');
  const port = socket.address().port;
  socket.close();
  await once(socket, 'close');
  const origin = 'http://127.0.0.1:' + port;
  for (const path of ['src', 'node_modules']) await symlink(resolve(path), join(dir, path), 'dir');
  for (const path of ['server.ts', 'package.json']) await copyFile(path, join(dir, path));
  await writeFile(join(dir, 'firebase-applet-config.json'), '{"projectId":"demo-order-flow"}');
  await writeFile(join(dir, 'start.mjs'), `
    import { initializeApp } from 'firebase-admin/app';
    import { getAuth } from 'firebase-admin/auth';
    const app = initializeApp({ projectId: 'demo-order-flow' });
    getAuth(app).verifyIdToken = async () => ({ uid: 'shop-owner' });
    import {readFileSync} from 'node:fs';
    const clock = Date.now;
    let offset = 0;
    Date.now = () => clock() + offset;
    globalThis.fetch = async (url, options) => {
      if (String(url?.url || url).startsWith('https://generativelanguage.googleapis.com/v1beta/auth_tokens')) {
        const payload=options?.body || await url.text();
        console.log('MOCK_VOICE',payload);
        return Response.json({name:'auth_tokens/fixture'});
      }
      if (String(url).startsWith('https://firestore.googleapis.com/v1/projects/demo-order-flow/databases/(default)/documents/')) {
        if (options.headers.Authorization !== 'Bearer fixture') throw Error('Wrong credentials');
        const saved = JSON.parse(readFileSync('mock-store.json','utf8'));
        offset = saved.offset || 0;
        const path = String(url).split('/documents/')[1];
        let doc;
        if (path === 'confirmation_policy/global') doc = saved.policy;
        else if (path === 'users/shop-owner') doc = {widgetKey:'apk_integration_test',autoCallEnabled:true,
          autoCallTestMode:!!saved.testMode,businessName:'Test shop'};
        else if (path.startsWith('users/shop-owner/notifications/hold_')) doc = {
          status:saved.approved ? 'approved':'unread',phone:saved.phone,productId:saved.productId};
        else if (path.startsWith('users/shop-owner/orders/ord_')) doc = {status:saved.status || 'pending',
          phone:saved.phone,orderNumber:saved.orderNumber,productId:saved.productId,callStatus:'pending_call',
          callAttempts:0,sourceChannel:'messenger',itemsSummary:'Power bank B x 1',totalAmount:1730};
        if (!doc) return new Response('',{status:404});
        return Response.json({fields:Object.fromEntries(Object.entries(doc).map(([k,v])=>[k,
          typeof v==='boolean'? {booleanValue:v}:typeof v==='number'? {integerValue:String(v)}:{stringValue:v}
        ]))});
      }
      if (String(url).startsWith('https://graph.facebook.com/')) {
        const body = JSON.parse(options.body);
        console.log('MOCK_REPLY', JSON.stringify(body.message));
        if (body.message.attachment?.payload.elements?.[0]?.image_url?.endsWith('broken.png')) {
          return Response.json({ error: { code: 100 } }, { status: 400 });
        }
        return Response.json({ message_id: 'fake' });
      }
      if (String(url) === 'https://voice.example.org/calls') {
        console.log('MOCK_CALL ' + JSON.parse(options.body).callback_url);
        return Response.json({ success: true });
      }
      throw Error('External request blocked by test');
    };
    await import('./server.ts');
  `);
  const child = spawn(process.execPath, ['--import', 'tsx', 'start.mjs'], {
    cwd: dir, env: { PATH: process.env.PATH, PORT: String(port), NODE_ENV: 'production',
      APP_URL: 'https://merchant.example.org', GEMINI_API_KEY:'test-only-never-send-to-browser', META_APP_SECRET: 'test-secret',
      BD_VOICE_API_URL: 'https://voice.example.org/calls', BD_VOICE_API_KEY: 'fixture',
      BD_VOICE_WEBHOOK_SECRET: 'fixture-voice' },
  });
  let output = '';
  child.stdout.on('data', data => { output += data; });
  child.stderr.on('data', data => { output += data; });
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill();
      await once(child, 'exit');
    }
    await rm(dir, { recursive: true, force: true });
  });
  for (let i = 0; i < 150 && !output.includes('server running'); i++) await new Promise(r => setTimeout(r, 50));
  assert.match(output, /server running/);
  const shopKey = 'apk_integration_test';
  async function api(path, payload, headers = {}, expected = 200) {
    const resp = await fetch(origin + '/api/' + path, { method: payload ? 'POST' : 'GET',
      headers: { 'content-type': 'application/json', authorization: 'Bearer fixture', ...headers },
      body: JSON.stringify(payload) });
    const data = resp.headers.get('content-type')?.includes('json') ? await resp.json() : await resp.text();
    assert.equal(resp.status, expected, JSON.stringify(data));
    return data;
  }
  const direct = {messenger:false,browser:false,mobile:true,delayMinutes:1};
  const persist = data => writeFile(join(dir,'mock-store.json'),JSON.stringify({phone:'01712345678',productId:'b',policy:direct,...data}));
  const activate = (eventId,status=200)=>api('integrations/confirmations/start',{shopKey,eventId},{},status);
  const send = (mid, text, perShop = false, sender='customer1') => {
    const payload = { object: 'page', entry: [{ id: '12345', messaging: [{ sender: { id: sender },
      recipient: { id: '12345' }, ...(typeof text === 'string' ? {message: {mid,text}} : {postback: {mid,...text}}) }] }] };
    const sig = createHmac('sha256', 'test-secret').update(JSON.stringify(payload)).digest('hex');
    return api('webhooks/meta' + (perShop ? '/' + shopKey : ''), payload, { 'x-hub-signature-256': 'sha256=' + sig });
  };
  await api('integrations/sync-shop', { widgetKey: shopKey, products: [
    { id: 'p1', name: 'Router', sku: 'RT-01', stock: 5, price: 3600 },
    { id: 'p2', name: 'Power Bank', sku: 'PB-02', stock: 5, price: 2511 }] });
  await api('integrations/channels/connect', { widgetKey: shopKey, channel: 'messenger',
    config: { accountId: '12345', enabled: true }, accessToken: 'fake_test_token_only' });
  const retries = await Promise.all(Array.from({ length: 8 }, (_, i) => send('first', 'How to order?', i % 2)));
  assert.equal(retries.reduce((n, r) => n + r.processed, 0), 1);
  await send('second', 'I want PB-02');
  await send('third', 'Nadia\n01712345678\nComilla');
  await send('first', 'How to order?');
  const events = () => api('integrations/channels/events/' + shopKey);
  const { pendingSync: queue } = await events();
  assert.equal(queue.length, 3);
  assert.equal(output.split('MOCK_REPLY').length - 1, 3);
  assert.match(queue[2].replyText, /Which item/);
  const [order] = queue;
  assert.equal(order.orderDecision, 'auto_create');
  assert.equal(order.extractedOrder.productId, 'p2');
  assert.match(order.replyText, /pending confirmation/);
  const request = { orderId: 'ord_' + order.id, orderNumber: order.orderNumber, shopKey, eventId: order.id,
    phone: order.extractedOrder.phone, voiceProvider: 'bd_obd', automatic: true, testMode: false };
  await api('calls/initiate',request,{},403);
  await persist({orderNumber:order.orderNumber,productId:'p2',status:'cancelled'});
  await activate(order.id,403);
  await persist({orderNumber:order.orderNumber,productId:'p2'});
  assert.equal((await activate(order.id)).immediate,true);
  const dial = await api('calls/initiate', request);
  assert.equal(dial.mode, 'live');
  await api('calls/initiate', request, {}, 409);
  assert.equal(output.split('MOCK_CALL').length - 1, 1);
  const callback = output.match(/MOCK_CALL https:\/\/merchant.example.org\/api\/(\S+)/)?.[1];
  assert.ok(callback, output);
  const body = { dtmf: '1', orderNumber: order.orderNumber };
  await api(callback, body, {}, 401);
  assert.deepEqual((await events()).callResults, []);
  await api(callback, body, { 'x-voice-signature': 'fixture-voice' });
  await api(callback, { ...body, dtmf: '2' }, { 'x-voice-signature': 'fixture-voice' });
  const [result] = (await events()).callResults;
  assert.equal(result.decision, 'confirmed');
  assert.equal(result.orderId, request.orderId);
  await api('integrations/channels/ack-sync', { shopKey, itemIds: queue.map(x => x.id), completed: [result.orderId] });
  assert.deepEqual((await events()).callResults, []);
  await send('fourth', 'Delivery charge?');
  const after = (await events()).pendingSync;
  assert.equal(after.length, 1);
  assert.equal(after[0].orderDecision, 'none');
  assert.doesNotMatch(after[0].replyText, /confirmed|WH-/i);

  const catalog = [
    { id: 'tee', name: 'Tee', sku: 'TEE', stock: 4, price: 600 },
    { id: 'a', name: 'Power bank A', sku: 'PB-A', stock: 2, price: 1500, imageUrl: 'https://shop.example.org/a.png' },
    { id: 'b', name: 'Power bank B', sku: 'PB-B', stock: 3, price: 1600, imageUrl: 'https://shop.example.org/b.png', description: 'USB-C, 22.5W' },
  ];
  await api('integrations/sync-shop', {widgetKey: shopKey, products: catalog, adminReviewEnabled:true});
  await send('list', 'give me some power bank list');
  const card = JSON.parse(output.split('MOCK_REPLY ').at(-1).split('\n')[0]).attachment.payload;
  assert.equal(card.template_type, 'generic');
  assert.equal(card.elements.length, 2);
  assert.equal(card.elements[1].image_url, catalog[2].imageUrl);
  const [details, buy] = card.elements[1].buttons;
  await send('detail', details);
  assert.match((await events()).pendingSync[0].replyText,/USB-C/);
  await send('offer','can you do 1400?');
  await send('ask','ask the shop');
  const [handoff] = (await events()).pendingSync;
  assert.equal(handoff.needsHumanTransfer, true);
  assert.match(handoff.handoffReason, /PB-B.*1400/);
  assert.equal(handoff.orderDecision,'none');
  await send('select', buy);
  await send('select', buy, true);
  assert.match((await events()).pendingSync[0].replyText, /name/);
  await send('contact', 'Nadia\n01712345678\nComilla');
  const [review] = (await events()).pendingSync;
  assert.equal(review.extractedOrder.productId, 'b');
  assert.equal(review.orderDecision, 'hold_admin_review');
  assert.equal(review.orderNumber, undefined);
  assert.match(review.replyText, /review/);
  const approved = { ...request, eventId: review.id, orderNumber:'AP-1001', orderId:'ord_' + review.id };
  await api('calls/initiate', approved, {}, 403);
  await api('integrations/channels/ack-sync', {shopKey,itemIds:[review.id]});
  await api('calls/initiate', approved, {}, 403);
  await api('calls/initiate', {...approved,adminApproved:true,phone:'01712345679'}, {}, 403);
  await api('calls/initiate', {...approved,adminApproved:true}, {}, 403);
  await persist({orderNumber:'AP-1001'});
  await activate(review.id,403);
  await persist({orderNumber:'AP-1001',approved:true});
  assert.equal((await activate(review.id)).immediate,true);
  await api('calls/initiate', {...approved,adminApproved:true,phone:'01712345679'}, {}, 403);
  await api('calls/initiate', {...approved,adminApproved:true});
  await api('calls/initiate', {...approved,adminApproved:true}, {}, 409);
  assert.equal(output.split('MOCK_CALL').length - 1, 2);

  catalog[1].imageUrl = 'https://shop.example.org/broken.png';
  await api('integrations/sync-shop', {widgetKey:shopKey,products:catalog,adminReviewEnabled:false});
  await send('fallback', 'show power banks');
  assert.match(JSON.parse(output.split('MOCK_REPLY ').at(-1).split('\n')[0]).text, /1. Power bank A/);
  await send('order', 'order 2');
  await send('checkout', 'Nadia\n01712345678\nComilla');
  const [digital] = (await events()).pendingSync;
  assert.equal(digital.orderDecision,'auto_create');
  const all = {...direct,browser:true,messenger:true};
  await persist({orderNumber:digital.orderNumber,policy:all});
  const sent = await activate(digital.id);
  assert.ok(sent.delivered && sent.mobile && !sent.immediate);
  assert.ok((await activate(digital.id)).duplicate);
  const buttons = () => JSON.parse(output.split('MOCK_REPLY ').at(-1).split('\n')[0]).attachment.payload.buttons;
  const [confirm,cancel,link] = buttons();
  assert.equal(confirm.title,'Confirm');
  assert.equal(cancel.title,'Cancel');
  assert.match(link.url,/^https:\/\/merchant.example.org\/confirm#/);
  const token = link.url.split('#')[1];
  const publicApi = (action,body,status=200)=>api('customer/confirmation/'+action,body,{authorization:''},status);
  await publicApi('view',{token:'unknown'},404);
  const view = await publicApi('view',{token});
  assert.equal(view.active,true);
  assert.equal(view.total,1730);
  assert.equal(view.phone,undefined);
  const delayedRequest = {...request,orderId:'ord_'+digital.id,orderNumber:digital.orderNumber,eventId:digital.id};
  await api('calls/initiate',delayedRequest,{},403);
  await send('wrong',confirm,false,'not-this-customer');
  assert.equal((await publicApi('view',{token})).active,true);
  await send('approve',confirm);
  await send('approve',confirm,true);
  await send('stale',cancel);
  const conflict = await publicApi('decide',{token,choice:'cancelled'},409);
  assert.equal(conflict.decision,'confirmed');
  const synced = await events();
  assert.deepEqual(synced.dueCalls,[]);
  assert.equal(synced.callResults.length,1);
  assert.equal(synced.callResults[0].source,'messenger');
  assert.equal(synced.callResults[0].decision,'confirmed');
  await api('integrations/channels/ack-sync',{shopKey,itemIds:[digital.id],completed:[delayedRequest.orderId]});

  await send('pick2','I want PB-B',false,'customer2');
  await send('checkout2','Nadia\n01712345678\nComilla',false,'customer2');
  const [another] = (await events()).pendingSync;
  assert.equal(another.orderDecision,'auto_create');
  await persist({orderNumber:another.orderNumber,policy:{...all,messenger:false},testMode:true});
  const browserOnly=await activate(another.id);
  assert.ok(browserOnly.delivered && !browserOnly.mobile);
  assert.equal(buttons().length,1);
  const token2=buttons()[0].url.split('#')[1];
  const issued = await publicApi('voice',{token:token2});
  assert.deepEqual(issued,{key:'auth_tokens/fixture',model:'gemini-live-1'});
  const constraints=JSON.parse(output.split('MOCK_VOICE ').at(-1).split('\n')[0]);
  assert.equal(constraints.uses,1);
  assert.match(JSON.stringify(constraints),/Power bank B/);
  assert.doesNotMatch(JSON.stringify(constraints),/01712345678/);
  await publicApi('decide',{token:token2,choice:'maybe'},400);
  const decided = await publicApi('decide',{token:token2,choice:'review'});
  assert.equal(decided.active,false);
  const [help]=(await events()).callResults;
  assert.equal(help.source,'browser');
  assert.equal(help.decision,'review');
  await publicApi('voice',{token:token2},409);
  assert.equal(output.split('MOCK_CALL').length-1,2);
  await api('integrations/confirmations/close',{orderId:help.orderId},{},204);
  await publicApi('view',{token:token2},404);

  await send('pick3','I want PB-B',false,'customer3');
  await send('checkout3','Nadia\n01712345678\nComilla',false,'customer3');
  const [unanswered]=(await events()).pendingSync;
  const dialAfterDelay={...request,eventId:unanswered.id,orderId:'ord_'+unanswered.id,orderNumber:unanswered.orderNumber};
  await persist({orderNumber:unanswered.orderNumber,policy:all});
  assert.equal((await activate(unanswered.id)).immediate,false);
  const delayedToken=buttons()[2].url.split('#')[1];
  assert.deepEqual((await events()).dueCalls,[]);
  // Advance the private clock during a new Firestore lookup.
  await persist({orderNumber:unanswered.orderNumber,policy:all,offset:61000});
  await send('pick4','I want PB-B',false,'customer4');
  await send('checkout4','Nadia\n01712345678\nComilla',false,'customer4');
  const [next]=(await events()).pendingSync;
  await activate(next.id,403);
  assert.deepEqual((await events()).dueCalls,[dialAfterDelay.orderId]);
  await persist({orderNumber:unanswered.orderNumber,policy:{...all,mobile:false},offset:61000});
  await api('calls/initiate',dialAfterDelay,{},403);
  await persist({orderNumber:unanswered.orderNumber,policy:all,offset:61000});
  await api('calls/initiate',dialAfterDelay);
  await api('calls/initiate',dialAfterDelay,{},409);
  await publicApi('decide',{token:delayedToken,choice:'confirmed'},409);
  assert.equal(output.split('MOCK_CALL').length-1,3);
  assert.deepEqual((await events()).dueCalls,[]);
  await persist({orderNumber:next.orderNumber,policy:{...direct,mobile:false,messenger:true},offset:61000});
  assert.equal((await activate(next.id)).delivered,true);
  assert.equal(buttons().length,2);
  await send('wrong-order-owner','Confirm '+next.orderNumber,false,'customer3');
  assert.deepEqual((await events()).callResults,[]);
  await send('typed','বাতিল '+next.orderNumber,false,'customer4');
  const [typed]=(await events()).callResults;
  assert.equal(typed.decision,'cancelled');
  assert.equal(typed.source,'messenger');
});
