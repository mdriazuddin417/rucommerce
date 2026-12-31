import { useEffect, useState } from 'react';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { MessageSquare, AudioLines, PhoneCall, Check } from 'lucide-react';
import { db } from '../lib/firebase';
import { defaultPolicy, parsePolicy, type ConfirmationPolicy } from '../utils/confirmationPolicy';
import type { LanguageCode } from '../types';

export function ConfirmationSettings({lang, isSandbox}: {lang: LanguageCode; isSandbox: boolean}) {
  const bn = lang === 'bn';
  const [policy, setPolicy] = useState(defaultPolicy);
  const [status, setStatus] = useState<'loading'|'ready'|'saving'|'saved'|'failed'|'unavailable'>('loading');
  const previewKey = 'rucommerce.sandbox.confirmation';
  useEffect(() => {
    let active = true;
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
    setPolicy(p => ({...p,...patch}));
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
  const blocked = ['loading','saving','unavailable'].includes(status);
  return <section className="mx-auto max-w-4xl rounded-3xl bg-white border border-[#e0e3e7] p-5 md:p-8 space-y-5">
    <div>
      <h2 className="text-xl font-semibold">{bn?'অর্ডার কনফার্মেশন':'Order confirmation'}</h2>
      <p className="mt-2 text-sm text-[#444746]">{bn?'সব দোকানের নতুন Messenger অর্ডারে প্রযোজ্য। রিভিউ চালু থাকলে অনুমোদনের পর এই ধাপগুলো শুরু হবে।':'Applies to new Messenger orders across all shops, after approval when required.'}</p>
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
      {delayed && (bn?' → উত্তর না পেলে ':' → If unanswered after ') + policy.delayMinutes + (bn?' মিনিট পর কল':' min, call once')}
      {!digital && (policy.mobile ? (bn?'সরাসরি মোবাইল কল':'Call immediately') : (bn?'শুধু ম্যানুয়াল যাচাই':'Manual confirmation only'))}
    </div>
    <div className="flex items-center gap-3 flex-wrap">
      <button disabled={blocked || !Number.isInteger(policy.delayMinutes) || policy.delayMinutes<1 || policy.delayMinutes>720}
        onClick={save} className="rounded-full bg-[#0b57d0] text-white inline-flex gap-2 items-center px-5 py-2.5 disabled:opacity-50">
        <Check size={16}/>{bn?'সেভ করুন':'Save settings'}</button>
      <span role="status" className="text-sm">{status==='saved' ? (bn?'সেভ হয়েছে।':'Saved.') :
        status==='failed' || status==='unavailable' ? (bn?'সেটিংস পাওয়া বা সেভ করা যায়নি। Firestore rules যাচাই করুন।':'Settings unavailable. Check Firestore rules.') : ''}</span>
    </div>
  </section>;
}
