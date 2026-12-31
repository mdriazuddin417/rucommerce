import { useEffect, useState } from 'react';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { MessageSquare, AudioLines, PhoneCall, Check } from 'lucide-react';
import { db } from '../lib/firebase';
import { defaultPolicy, parsePolicy, type ConfirmationPolicy } from '../utils/confirmationPolicy';
import type { LanguageCode } from '../types';

function validDelay(value: number) {
  return Number.isInteger(value) && value >= 1 && value <= 720;
}

export function ConfirmationSettings({lang, isSandbox}: {lang: LanguageCode; isSandbox: boolean}) {
  const bn = lang === 'bn';
  const [policy, setPolicy] = useState(defaultPolicy);
  const [status, setStatus] = useState<'loading'|'ready'|'saving'|'saved'|'failed'|'unavailable'>('loading');
  const [setup,setSetup] = useState<{signed:boolean;https:boolean;voice:boolean;gateway:boolean}>();
  const previewKey = 'rucommerce.sandbox.confirmation';
  useEffect(() => {
    let active = true;
    if (!isSandbox) {
      void fetch('/api/health',{cache:'no-store'}).then(r=>r.json()).then(data=>{
        if (active) setSetup(data.confirmationSetup);
      }).catch(()=>{ /* An unavailable readiness check should not block settings changes. */ });
    }
    async function load() {
      const raw = isSandbox ? JSON.parse(localStorage.getItem(previewKey) || 'null')
        : (await getDoc(doc(db, 'confirmation_policy', 'global'))).data();
      if (active) {
        setPolicy(raw ? parsePolicy(raw) : defaultPolicy);
        setStatus('ready');
      }
    }
    void load().catch(() => { if (active) setStatus('unavailable'); });
    return () => { active = false; };
  }, [isSandbox]);
  function change(patch: Partial<ConfirmationPolicy>) {
    setPolicy(p => {
      const next = {...p,...patch};
      if (!next.mobile || (!next.messenger && !next.browser)) {
        if (!validDelay(next.delayMinutes)) next.delayMinutes = defaultPolicy.delayMinutes;
      }
      return next;
    });
    setStatus('ready');
  }
  async function save() {
    setStatus('saving');
    try {
      const value = parsePolicy(policy);
      if (isSandbox) localStorage.setItem(previewKey,JSON.stringify(value));
      else await setDoc(doc(db,'confirmation_policy','global'),value);
      setStatus('saved');
    } catch { setStatus('failed'); }
  }
  const channels = [
    {key:'messenger',Icon:MessageSquare, title:'Messenger', desc:bn?'ক্রেতা মেসেজেই কনফার্ম বা বাতিল করবেন।':'Send Confirm and Cancel buttons in Messenger.'},
    {key:'browser',Icon:AudioLines, title:bn?'ব্রাউজারে Gemini ভয়েস':'Gemini browser voice', desc:bn?'মেসেজের লিংক থেকে ক্রেতা কথা বলতে পারবেন। Gemini ব্যবহার খরচ হতে পারে।':'Include a private voice link. Gemini usage may incur charges.'},
    {key:'mobile',Icon:PhoneCall, title:bn?'মোবাইলে অটো কল':'Automatic mobile call', desc:bn?'দোকানের লাইভ অটো কল চালু থাকলে একবার কল যাবে। কল চার্জ প্রযোজ্য।':'Call once if the shop has enabled live auto calls. Carrier charges apply.'},
  ] as const;
  const digital = policy.messenger || policy.browser;
  const delayed = policy.mobile && digital;
  const warnings = setup && !isSandbox ? [
    (digital || policy.mobile) && !setup.signed && (bn?'Messenger যাচাইয়ের জন্য META_APP_SECRET দিন।':'Set META_APP_SECRET to verify Messenger events.'),
    (policy.browser || policy.mobile) && !setup.https && (bn?'APP_URL-এ এই সার্ভারের পাবলিক HTTPS ঠিকানা দিন।':'Set APP_URL to the public HTTPS origin of this server.'),
    policy.browser && !setup.voice && (bn?'ভয়েস চালু করতে GEMINI_API_KEY দিন।':'Set GEMINI_API_KEY for voice conversations.'),
    policy.mobile && !setup.gateway && (bn?'মোবাইল কলের জন্য কল গেটওয়ে ও কলব্যাক সেট করুন।':'Configure a phone gateway and authenticated callbacks.'),
  ].filter(Boolean) : [];
  const blocked = ['loading','saving','unavailable'].includes(status);
  return <section className="mx-auto max-w-4xl rounded-3xl bg-white border border-[#e0e3e7] p-5 md:p-8 space-y-5">
    <div>
      <h2 className="text-xl font-semibold">{bn?'অর্ডার কনফার্মেশন':'Order confirmation'}</h2>
      <p className="mt-2 text-sm text-[#444746]">{bn?'সব দোকানের নতুন Messenger অর্ডারে প্রযোজ্য। রিভিউ চালু থাকলে অনুমোদনের পর এই ধাপগুলো শুরু হবে।':'Applies to new Messenger orders across all shops, after approval when required.'}</p>
      <p className="mt-2 text-sm text-[#444746]">{bn?'এক বা একাধিক মাধ্যম বেছে নিন। সব বন্ধ রাখলে দোকান নিজে যাচাই করবে। অর্ডার ও সিদ্ধান্ত সিঙ্ক করতে দোকানের ড্যাশবোর্ড খোলা রাখতে হবে।':'Choose any combination. Turn all three off for manual review. Keep the merchant dashboard open to sync orders and decisions.'}</p>
      {isSandbox && <p className="mt-2 text-sm text-amber-800">{bn?'স্যান্ডবক্সে শুধু এই ব্রাউজারে সেভ হবে।':'Sandbox preview only. Saved in this browser.'}</p>}
    </div>
    <fieldset disabled={blocked} className="space-y-3">
      {channels.map(({key,Icon,title,desc})=><label key={key}
        className={'flex gap-4 cursor-pointer rounded-2xl p-4 border items-center '+(policy[key]?'bg-[#f3f7ff] border-[#a8c7fa]':'border-[#dadce0]')}>
        <Icon className="shrink-0 text-[#0b57d0]" size={22}/>
        <span className="flex-1"><span className="block font-semibold">{title}</span>
          <span className="text-sm text-[#444746]">{desc}</span></span>
        <input className="size-5 accent-[#0b57d0]" type="checkbox" checked={policy[key]} onChange={e=>change({[key]:e.target.checked})}/>
      </label>)}
      {delayed && <label className="flex flex-wrap gap-3 items-center text-sm">{bn?'উত্তর না পেলে কত মিনিট পর কল যাবে?':'Minutes to wait for a decision'}
        <input type="number" min="1" max="720" className="w-24 rounded-xl border px-3 py-2" value={policy.delayMinutes || ''}
          onChange={e=>change({delayMinutes:Number(e.target.value)})}/> (1–720)
      </label>}
    </fieldset>
    <div className="rounded-xl bg-[#eef3fa] p-4 text-sm">
      {digital && channels.slice(0,2).filter(c=>policy[c.key]).map(c=>c.title).join(' + ')}
      {delayed && validDelay(policy.delayMinutes) && (bn?' → উত্তর না পেলে ':' → If unanswered after ') + policy.delayMinutes + (bn?' মিনিট পর কল':' min, call once')}
      {!digital && (policy.mobile ? (bn?'সরাসরি মোবাইল কল':'Call immediately') : (bn?'শুধু ম্যানুয়াল যাচাই':'Manual confirmation only'))}
    </div>
    {warnings.length>0 && <ul role="status" className="list-disc pl-8 pr-4 py-3 space-y-1 rounded-xl text-sm text-amber-900 bg-amber-50">
      {warnings.map(message=><li key={String(message)}>{message}</li>)}
    </ul>}
    <div className="flex items-center gap-3 flex-wrap">
      <button disabled={blocked || !validDelay(policy.delayMinutes)}
        onClick={save} className="rounded-full bg-[#0b57d0] text-white inline-flex gap-2 items-center px-5 py-2.5 disabled:opacity-50">
        <Check size={16}/>{bn?'সেভ করুন':'Save settings'}</button>
      <span role="status" className="text-sm">{status==='saving' ? (bn?'সেভ হচ্ছে…':'Saving…') :
        status==='loading' ? (bn?'লোড হচ্ছে…':'Loading…') :
        delayed && !validDelay(policy.delayMinutes) ? (bn?'১ থেকে ৭২০ পর্যন্ত পূর্ণসংখ্যা দিন।':'Enter a whole number from 1 to 720.') :
        status==='saved' ? (bn?'সেভ হয়েছে।':'Saved.') :
        status==='failed' || status==='unavailable' ? (bn?'সেটিংস পাওয়া বা সেভ করা যায়নি। Firestore rules যাচাই করুন।':'Settings unavailable. Check Firestore rules.') : ''}</span>
    </div>
  </section>;
}
