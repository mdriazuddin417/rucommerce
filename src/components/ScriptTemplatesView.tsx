import React, { useState } from 'react';
import {
  CheckCircle2,
  FileText,
  MessageSquare,
  Mic,
  RefreshCw,
  Save,
  Sliders,
} from 'lucide-react';
import type { LanguageCode, WorkspaceProfile } from '../types';
import { t } from '../lib/i18n';
import { VoiceStudioPanel, type ActiveVoiceSelection } from './VoiceStudioPanel';
import { DEFAULT_FEMALE_VOICE, DEFAULT_STYLE_ID } from '../utils/voiceProfiles';

interface ScriptTemplatesViewProps {
  lang: LanguageCode;
  workspace: WorkspaceProfile;
  onUpdateWorkspace: (patch: Partial<WorkspaceProfile>) => Promise<void>;
}

export function ScriptTemplatesView({
  lang,
  workspace,
  onUpdateWorkspace,
}: ScriptTemplatesViewProps) {
  // Voice Script & SMS Template State
  const [voiceGreetingBn, setVoiceGreetingBn] = useState(
    workspace.voiceGreetingBn ||
      'আসসালামু আলাইকুম {customerName}, আমি {businessName} থেকে AI ভয়েস অ্যাসিস্ট্যান্ট বলছি। আপনার {orderNumber} নম্বর অর্ডারটি ভেরিফাই করার জন্য কল করেছি।'
  );
  const [voiceDetailsBn, setVoiceDetailsBn] = useState(
    workspace.voiceDetailsBn ||
      'আপনার অর্ডারে আছে {itemsSummary}, মোট বিল {totalAmount} টাকা ({paymentMethod}), ডেলিভারি ঠিকানা {address}।'
  );
  const [voicePromptBn, setVoicePromptBn] = useState(
    workspace.voicePromptBn ||
      'অর্ডারটি কনফার্ম করতে ১ চাপুন অথবা বলুন "হ্যাঁ, কনফার্ম", আর বাতিল করতে ২ চাপুন অথবা বলুন "বাতিল"।'
  );
  const [smsConfirmedTemplate, setSmsConfirmedTemplate] = useState(
    workspace.smsConfirmedTemplate ||
      'প্রিয় {customerName}, আপনার {orderNumber} নম্বর অর্ডারটি কনফার্ম হয়েছে! মোট বিল {totalAmount} ৳। ধন্যবাদ - {businessName}'
  );
  const [smsCourierTemplate, setSmsCourierTemplate] = useState(
    workspace.smsCourierTemplate ||
      'প্রিয় {customerName}, আপনার অর্ডারটি {courierProvider}-এ বুক করা হয়েছে। ট্র্যাকিং আইডি: {trackingId}। - {businessName}'
  );
  const [voiceSelection, setVoiceSelection] = useState<ActiveVoiceSelection>({
    voiceGender: workspace.voiceGender || 'female',
    voiceName: workspace.voiceName || DEFAULT_FEMALE_VOICE,
    voiceEngine: workspace.voiceEngine || 'gemini_flash_tts',
    voiceStylePreset: workspace.voiceStylePreset || DEFAULT_STYLE_ID,
    voiceStylePrompt: workspace.voiceStylePrompt || '',
    customVoiceId: workspace.customVoiceId || '',
    customVoiceLabel: workspace.customVoiceLabel || '',
    useCustomRecordingGreeting: Boolean(workspace.useCustomRecordingGreeting),
  });
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setSaved(false);
    try {
      await onUpdateWorkspace({
        voiceGreetingBn,
        voiceDetailsBn,
        voicePromptBn,
        smsConfirmedTemplate,
        smsCourierTemplate,
        ...voiceSelection,
      });
      setSaved(true);
      setTimeout(() => setSaved(false), 2500);
    } finally {
      setSaving(false);
    }
  };

  const handleResetDefaults = () => {
    setVoiceGreetingBn(
      'আসসালামু আলাইকুম {customerName}, আমি {businessName} থেকে AI ভয়েস অ্যাসিস্ট্যান্ট বলছি। আপনার {orderNumber} নম্বর অর্ডারটি ভেরিফাই করার জন্য কল করেছি।'
    );
    setVoiceDetailsBn(
      'আপনার অর্ডারে আছে {itemsSummary}, মোট বিল {totalAmount} টাকা ({paymentMethod}), ডেলিভারি ঠিকানা {address}।'
    );
    setVoicePromptBn(
      'অর্ডারটি কনফার্ম করতে ১ চাপুন অথবা বলুন "হ্যাঁ, কনফার্ম", আর বাতিল করতে ২ চাপুন অথবা বলুন "বাতিল"।'
    );
    setSmsConfirmedTemplate(
      'প্রিয় {customerName}, আপনার {orderNumber} নম্বর অর্ডারটি কনফার্ম হয়েছে! মোট বিল {totalAmount} ৳। ধন্যবাদ - {businessName}'
    );
    setSmsCourierTemplate(
      'প্রিয় {customerName}, আপনার অর্ডারটি {courierProvider}-এ বুক করা হয়েছে। ট্র্যাকিং আইডি: {trackingId}। - {businessName}'
    );
  };

  return (
    <div className="max-w-4xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold text-[#1f1f1f] flex items-center gap-2">
            <FileText className="w-6 h-6 text-[#0b57d0]" />
            {t(lang, 'ভয়েস কল স্ক্রিপ্ট ও SMS টেমপ্লেট ম্যানেজার', 'Custom SMS & Voice Script Template Manager')}
          </h2>
          <p className="text-xs text-[#444746] mt-1">
            {t(
              lang,
              'অটোমেটেড অর্ডার কনফার্মেশন কল (MuthoFun/Gemini) এবং SMS গেটওয়ের জন্য নিজস্ব স্ক্রিপ্ট ও বার্তা কাস্টমাইজ করুন।',
              'Customize automated order confirmation voice call prompts and SMS templates using dynamic placeholders.'
            )}
          </p>
        </div>
        <button
          type="button"
          onClick={handleResetDefaults}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-white border border-[#c4c7c5] text-xs font-medium text-[#1f1f1f] hover:bg-[#f3f6fc]"
        >
          <RefreshCw className="w-3.5 h-3.5 text-[#0b57d0]" />
          {t(lang, 'ডিফল্ট রিসেট', 'Reset Defaults')}
        </button>
      </div>

      <VoiceStudioPanel
        lang={lang}
        businessName={workspace.businessName}
        selection={voiceSelection}
        onChange={setVoiceSelection}
        onSaveDefault={onUpdateWorkspace}
      />

      <form onSubmit={(e) => void handleSave(e)} className="space-y-6">
        {/* 1. AI Voice Call Script Templates */}
        <section className="bg-white rounded-3xl border border-[#e0e3e7] p-6 lg:p-8 space-y-4">
          <h3 className="text-base font-semibold text-[#1f1f1f] flex items-center gap-2">
            <Mic className="w-5 h-5 text-[#0b57d0]" />
            {t(lang, 'AI ভয়েস কল স্ক্রিপ্ট (Voice Call Script)', 'AI Voice Call Script Prompts')}
          </h3>
          <p className="text-xs text-[#444746]">
            {t(
              lang,
              'ট্যাগ ব্যবহার করুন: {customerName}, {businessName}, {orderNumber}, {itemsSummary}, {totalAmount}, {address}, {paymentMethod}',
              'Available tags: {customerName}, {businessName}, {orderNumber}, {itemsSummary}, {totalAmount}, {address}, {paymentMethod}'
            )}
          </p>

          <div className="space-y-4 pt-2">
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-[#444746]">
                {t(lang, '১. কল গ্রিটিং ও পরিচয় অংশ', '1. Greeting & Introduction')}
              </span>
              <textarea
                rows={2}
                value={voiceGreetingBn}
                onChange={(e) => setVoiceGreetingBn(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#c4c7c5] text-sm"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-[#444746]">
                {t(lang, '২. অর্ডার বিবরণ ও বিল অংশ', '2. Order Details & Amount')}
              </span>
              <textarea
                rows={2}
                value={voiceDetailsBn}
                onChange={(e) => setVoiceDetailsBn(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#c4c7c5] text-sm"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-[#444746]">
                {t(lang, '৩. কনফার্ম/কেন্সেল প্রম্পট ও DTMF নির্দেশিকা', '3. Confirmation Prompt & DTMF Instruction')}
              </span>
              <textarea
                rows={2}
                value={voicePromptBn}
                onChange={(e) => setVoicePromptBn(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#c4c7c5] text-sm"
              />
            </label>
          </div>
        </section>

        {/* 2. SMS Templates */}
        <section className="bg-white rounded-3xl border border-[#e0e3e7] p-6 lg:p-8 space-y-4">
          <h3 className="text-base font-semibold text-[#1f1f1f] flex items-center gap-2">
            <MessageSquare className="w-5 h-5 text-[#0b57d0]" />
            {t(lang, 'অর্ডার ও কুরিয়ার SMS টেমপ্লেট', 'Order & Courier SMS Templates')}
          </h3>
          <p className="text-xs text-[#444746]">
            {t(
              lang,
              'ট্যাগ ব্যবহার করুন: {customerName}, {orderNumber}, {totalAmount}, {businessName}, {courierProvider}, {trackingId}',
              'Available tags: {customerName}, {orderNumber}, {totalAmount}, {businessName}, {courierProvider}, {trackingId}'
            )}
          </p>

          <div className="space-y-4 pt-2">
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-[#444746]">
                {t(lang, 'অর্ডার কনফার্মেশন SMS', 'Order Confirmation SMS')}
              </span>
              <textarea
                rows={2}
                value={smsConfirmedTemplate}
                onChange={(e) => setSmsConfirmedTemplate(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#c4c7c5] text-sm"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-[#444746]">
                {t(lang, 'কুরিয়ার বুকিং ও ট্র্যাকিং SMS', 'Courier Booking & Tracking SMS')}
              </span>
              <textarea
                rows={2}
                value={smsCourierTemplate}
                onChange={(e) => setSmsCourierTemplate(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#c4c7c5] text-sm"
              />
            </label>
          </div>
        </section>

        <div className="flex items-center justify-between pt-2">
          {saved ? (
            <span className="text-sm text-[#146c2e] inline-flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4" />
              {t(lang, 'টেমপ্লেট সফলভাবে সেভ হয়েছে', 'Templates saved successfully')}
            </span>
          ) : (
            <span />
          )}
          <button
            type="submit"
            disabled={saving}
            className="px-6 py-2.5 rounded-full bg-[#0b57d0] text-white text-sm font-medium hover:bg-[#0842a0] disabled:opacity-50 inline-flex items-center gap-2"
          >
            <Save className="w-4 h-4" />
            {saving
              ? t(lang, 'সেভ হচ্ছে...', 'Saving...')
              : t(lang, 'সব টেমপ্লেট সেভ করুন', 'Save All Templates')}
          </button>
        </div>
      </form>
    </div>
  );
}
