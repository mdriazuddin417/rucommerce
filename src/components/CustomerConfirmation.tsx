import { useEffect, useRef, useState } from 'react';
import { Check, Headphones, Mic, PhoneOff, ShoppingBag, X } from 'lucide-react';
import { talkToShop } from '../lib/confirmationAudio';
import type { CustomerDecision } from '../utils/confirmationPolicy';

type View = {
  orderNumber:string; items:string; business:string; total:number; bn:boolean;
  voiceReady:boolean; active:boolean; dialing?:boolean; decision?:string;
};

const token = location.hash.slice(1);
async function request<T>(action:string,choice?:CustomerDecision):Promise<T> {
  const response=await fetch('/api/customer/confirmation/'+action,{
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token,choice}),
    cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(12000),
  });
  if (!response.ok && !(response.status===409 && action==='decide')) throw Error('Unavailable');
  return response.json();
}

export function CustomerConfirmation() {
  const [order,setOrder]=useState<View>();
  const [error,setError]=useState(false);
  const [voice,setVoice]=useState<'idle'|'connecting'|'active'|'failed'>('idle');
  const [caption,setCaption]=useState('');
  const [busy,setBusy]=useState(false);
  const stop=useRef<()=>void>(undefined);
  const saving=useRef(false);
  const bn=order?.bn!==false;
  const say=(b:string,e:string)=>bn?b:e;
  useEffect(()=>{
    document.title='RUcommerce · Order confirmation';
    let mounted=true;
    void request<View>('view').then(o=>{if (mounted) setOrder(o);}).catch(()=>setError(true));
    const close=()=>stop.current?.();
    window.addEventListener('pagehide',close);
    return ()=>{mounted=false; close(); window.removeEventListener('pagehide',close);};
  },[]);
  async function choose(choice:CustomerDecision) {
    if (saving.current) return;
    saving.current=true;
    stop.current?.();
    setBusy(true);setError(false);
    try {setOrder(await request<View>('decide',choice));}
    catch {setError(true);}
    finally {saving.current=false;setBusy(false);}
  }
  function start() {
    setVoice('connecting');setCaption('');
    try {
      stop.current=talkToShop({
        issue:()=>request('voice'), ready:()=>setVoice('active'), transcript:setCaption,
        decide:choice=>void choose(choice), ended:failed=>setVoice(failed?'failed':'idle'),
      });
    } catch { setVoice('failed'); }
  }
  const talking=voice==='active'||voice==='connecting';
  return <main className="min-h-dvh bg-[#eef3fa] grid place-items-center px-4 py-8 text-[#1f1f1f]">
    <section className="bg-white w-full max-w-md rounded-3xl p-6 space-y-5 shadow-sm">
      <header className="flex gap-3 items-center"><span className="p-3 rounded-2xl bg-[#e8f0fe] text-[#0b57d0]"><ShoppingBag/></span>
        <div className="min-w-0"><h1 className="font-semibold break-words text-xl">{order?.business || 'RUcommerce'}</h1>
          <span className="text-sm text-[#5f6368]">{say('অর্ডার যাচাই','Order confirmation')} {order?.orderNumber}</span></div>
      </header>
      {!order && !error && <p>লোড হচ্ছে… / Loading…</p>}
      {error && <p role="alert" className="text-red-800">{order?say('সেভ হয়নি। আবার চেষ্টা করুন।','Could not save. Please retry.'):'লিংকটি পাওয়া যায়নি বা মেয়াদ শেষ। / Link unavailable or expired.'}</p>}
      {order && <>
        <div className="rounded-2xl bg-slate-50 space-y-3 p-4">
          <p className="break-words">{order.items}</p>
          <div className="flex justify-between border-t border-slate-200 pt-3 font-semibold">
            <span>{say('ডেলিভারিসহ মোট','Total with delivery')}</span><span>৳{order.total.toLocaleString('en-IN')}</span>
          </div>
        </div>
        {!order.active ? <p role="status" className="rounded-xl p-4 bg-blue-50 text-blue-900">
          {order.dialing ? say('ফোনে যাচাই শুরু হয়েছে।','Phone verification started.') :
            order.decision==='confirmed'?say('কনফার্ম করার অনুরোধ পেয়েছি।','Confirmation received.') :
            order.decision==='cancelled'?say('বাতিলের অনুরোধ পেয়েছি।','Cancellation received.') :
            say('দোকানের প্রতিনিধির কাছে যাচাইয়ের অনুরোধ পাঠানো হয়েছে।','Review requested from the shop.')}
        </p> : <>
          {order.voiceReady && <div className="space-y-3">
            <button disabled={busy} onClick={()=>talking?stop.current?.():start()}
              className={'flex items-center justify-center gap-2 w-full rounded-full py-3 text-white font-semibold '+(talking?'bg-[#b3261e]':'bg-[#0b57d0]')}>
              {talking?<PhoneOff size={19}/>:<Mic size={19}/>}
              {talking?say('কথা শেষ করুন','End conversation'):say('AI-এর সঙ্গে কথা বলুন','Talk to the AI assistant')}
            </button>
            <p role="status" className="text-sm text-[#444746] leading-relaxed">
              {voice==='connecting'?say('সংযোগ হচ্ছে…','Connecting…'):voice==='failed'?
                say('ভয়েস চালু হয়নি। মাইক্রোফোনের অনুমতি দিন অথবা নিচের বাটন ব্যবহার করুন।','Voice unavailable. Allow microphone access or use the buttons below.'):
                voice==='active'?say('শুনছি। “কনফার্ম করুন” বা “বাতিল করুন” বলতে পারেন।','Listening. Say “Confirm” or “Cancel”.'):
                say('চালু করলে মাইক্রোফোনের অডিও Gemini-তে যাবে। স্পষ্টভাবে কনফার্ম বা বাতিল বললে সিদ্ধান্ত পাঠানো হবে।','Starting voice sends microphone audio to Gemini. Saying Confirm or Cancel submits your choice.')}
            </p>
            {caption && <p className="text-sm italic">{caption}</p>}
          </div>}
          {!order.voiceReady && <p className="text-sm">{say('ভয়েস এখন পাওয়া যাচ্ছে না। নিচের বাটন বেছে নিন।','Voice is unavailable. Please use the buttons below.')}</p>}
          <div className="grid grid-cols-2 gap-3">
            <button disabled={busy} onClick={()=>void choose('confirmed')} className="flex justify-center items-center gap-1 rounded-full text-white bg-[#146c2e] py-3"><Check size={18}/>{say('কনফার্ম','Confirm')}</button>
            <button disabled={busy} onClick={()=>void choose('cancelled')} className="flex justify-center items-center gap-1 rounded-full border border-red-200 text-red-800 py-3"><X size={18}/>{say('বাতিল','Cancel')}</button>
          </div>
          <button disabled={busy} onClick={()=>void choose('review')} className="flex w-full items-center justify-center gap-2 text-[#0b57d0] text-sm py-2"><Headphones size={18}/>{say('প্রতিনিধির সাহায্য চাই','Ask the shop for help')}</button>
        </>}
      </>}
    </section>
  </main>;
}
