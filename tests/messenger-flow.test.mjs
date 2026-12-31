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
    let reviewSaved = false;
    globalThis.fetch = async (url, options) => {
      if (String(url).startsWith('https://firestore.googleapis.com/v1/projects/demo-order-flow/databases/(default)/documents/users/shop-owner/')) {
        if (options.headers.Authorization !== 'Bearer fixture') throw Error('Wrong review credentials');
        const notification = url.includes('/notifications/hold_');
        const status = notification ? (reviewSaved ? 'approved' : 'unread') : 'pending';
        if (notification) reviewSaved = true;
        return Response.json({ fields: { status:{stringValue:status}, phone:{stringValue:'01712345678'},
          orderNumber:{stringValue:'AP-1001'},productId:{stringValue:'b'} } });
      }
      if (String(url).startsWith('https://graph.facebook.com/')) {
        const body = JSON.parse(options.body);
        console.log('MOCK_REPLY', JSON.stringify(body.message));
        if (body.message.attachment?.payload.elements[0].image_url?.endsWith('broken.png')) {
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
      APP_URL: 'https://merchant.example.org', META_APP_SECRET: 'test-secret',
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
    const data = await resp.json();
    assert.equal(resp.status, expected, JSON.stringify(data));
    return data;
  }
  const send = (mid, text, perShop = false) => {
    const payload = { object: 'page', entry: [{ id: '12345', messaging: [{ sender: { id: 'customer1' },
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
  await api('calls/initiate', {...approved,adminApproved:true});
  await api('calls/initiate', {...approved,adminApproved:true}, {}, 403);
  assert.equal(output.split('MOCK_CALL').length - 1, 2);

  catalog[1].imageUrl = 'https://shop.example.org/broken.png';
  await api('integrations/sync-shop', {widgetKey:shopKey,products:catalog,adminReviewEnabled:false});
  await send('fallback', 'show power banks');
  assert.match(JSON.parse(output.split('MOCK_REPLY ').at(-1).split('\n')[0]).text, /1. Power bank A/);
  await send('order', 'order 2');
  await send('checkout', 'Nadia\n01712345678\nComilla');
  assert.equal((await events()).pendingSync[0].orderDecision, 'auto_create');
});
