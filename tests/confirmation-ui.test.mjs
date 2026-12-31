import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import { build } from 'esbuild';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const require = createRequire(import.meta.url);
async function loadComponent(file, overrides={}, globals={}) {
  const result=await build({entryPoints:[file],platform:'node',format:'cjs',jsx:'automatic',
    bundle:true,write:false,packages:'external',external:['../lib/firebase']});
  const module={exports:{}};
  runInNewContext(result.outputFiles[0].text,{module,require:id=>overrides[id] || require(id),...globals});
  return module.exports;
}

test('Super Admin settings render the three options in both languages with paid calls off', async ()=>{
  const {ConfirmationSettings}=await loadComponent('src/components/ConfirmationSettings.tsx',{'../lib/firebase':{db:{}}});
  for (const lang of ['en','bn']) {
    const html=renderToStaticMarkup(React.createElement(ConfirmationSettings,{lang,isSandbox:true}));
    assert.equal(html.match(/type="checkbox"/g)?.length,3);
    assert.equal(html.match(/checked=""/g)?.length,2);
    assert.match(html,/Messenger/);
    assert.match(html,/Gemini/);
    assert.match(html,lang==='bn'?/মোবাইলে অটো কল/:/Automatic mobile call/);
  }
});

test('microphone produces 100 ms mono PCM frames at 16 kHz for common devices',async ()=>{
  const code=await readFile('public/confirmation-mic.js','utf8');
  for (const sampleRate of [44100,48000]) {
    let processor;
    const frames=[];
    runInNewContext(code,{sampleRate,AudioWorkletProcessor:class {},
      registerProcessor:(name,ctor)=>{assert.equal(name,'order-microphone');processor=new ctor();}});
    processor.port={postMessage:frame=>frames.push(frame)};
    processor.process([[new Float32Array(sampleRate).fill(.5)]]);
    assert.equal(frames.length,10);
    assert.equal(frames[0].byteLength,3200);
    assert.equal(new Int16Array(frames[0])[0],16383);
  }
});

test('browser voice waits for complete customer speech, ignores model words and releases the mic',async ()=>{
  let callbacks;
  let closed=0;
  let tracksStopped=0;
  const decisions=[];
  class LocalClient {
    constructor(options) {assert.equal(options.apiKey,'auth_tokens/mock');}
    live={connect:async params=>{
      callbacks=params.callbacks;
      callbacks.onmessage({setupComplete:{}});
      return {close:()=>closed++,sendRealtimeInput:()=>{}};
    }};
  }
  class AudioContext {
    audioWorklet={addModule:async()=>{}};
    async resume() {}
    createMediaStreamSource() {return {connect:()=>{}};}
    async close() {}
  }
  const {talkToShop}=await loadComponent('src/lib/confirmationAudio.ts',{
    '@google/genai':{GoogleGenAI:LocalClient,Modality:{AUDIO:'AUDIO'}},
  },{
    navigator:{mediaDevices:{getUserMedia:async()=>({getTracks:()=>[{stop:()=>tracksStopped++}]})}},
    AudioContext,AudioWorkletNode:class {port={};connect(){} disconnect(){}},setTimeout,clearTimeout,
  });
  const start=Promise.withResolvers();
  const stop=talkToShop({issue:async()=>({key:'auth_tokens/mock',model:'fixture'}),ready:start.resolve,
    transcript:()=>{},decide:value=>decisions.push(value),ended:error=>{if(error)start.reject(Error('Session failed'));}});
  await start.promise;
  const receive=serverContent=>callbacks.onmessage({serverContent});
  receive({outputTranscription:{text:'Confirm'},turnComplete:true});
  receive({inputTranscription:{text:'Cancel'}});
  receive({inputTranscription:{text:'?'},turnComplete:true});
  assert.deepEqual(decisions,[]);
  receive({inputTranscription:{text:'কনফার্ম '}});
  receive({inputTranscription:{text:'করুন।'},turnComplete:true});
  receive({inputTranscription:{text:'Cancel'},turnComplete:true});
  stop();
  assert.deepEqual(decisions,['confirmed']);
  assert.equal(tracksStopped,1);
  assert.equal(closed,1);
});

test('dashboard commits cancellation and restock once, and a review alerts the shop without duplicating the order',async()=>{
  const docs=new Map();
  const tx={
    get:async ref=>({exists:()=>docs.has(ref),id:ref.split('/').at(-1),data:()=>docs.get(ref)}),
    set:(ref,value)=>docs.set(ref,value),
    update:(ref,patch)=>docs.set(ref,{...docs.get(ref),...patch}),
  };
  const {saveCallResult}=await loadComponent('src/lib/socialSync.ts',{
    'firebase/firestore':{doc:(_, ...path)=>path.join('/'),runTransaction:(_,apply)=>apply(tx)},
  });
  const product='users/shop/products/b';
  const order='users/shop/orders/ord_evt_1';
  const notification='users/shop/notifications/review_ord_evt_1';
  const pending={ownerId:'shop',status:'pending',orderNumber:'WH-1',sourceChannel:'messenger',productId:'b',quantity:2,
    callStatus:'pending_call',itemsSummary:'Power bank x 2',customerName:'Buyer',phone:'01700000000',address:'Dhaka'};
  docs.set(order,pending);
  docs.set(product,{stock:3});
  const request={orderId:'ord_evt_1',orderNumber:'WH-1',decision:'cancelled',source:'messenger',summary:'messenger · cancelled'};
  await saveCallResult({},'shop',request);
  assert.equal(docs.get(order).status,'cancelled');
  assert.equal(docs.get(product).stock,5);
  assert.equal(await saveCallResult({},'shop',request),undefined);
  assert.equal(docs.get(product).stock,5);
  docs.set(order,pending);
  const review={...request,source:'browser',decision:'review',summary:'browser · review'};
  await saveCallResult({},'shop',review);
  assert.equal(docs.get(order).status,'pending');
  assert.equal(docs.get(order).callStatus,'not_required');
  assert.equal(docs.get(notification).type,'handoff');
  assert.equal(docs.get(notification).status,'unread');
  assert.equal(await saveCallResult({},'shop',review),undefined);
  assert.equal(docs.size,3);
  await saveCallResult({},'shop',{...request,source:'manual',decision:'confirmed',summary:'Manual review completed'});
  assert.equal(docs.get(order).status,'confirmed');
  assert.equal(docs.get(product).stock,5);
});
