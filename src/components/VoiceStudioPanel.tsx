import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  AudioWaveform,
  CheckCircle2,
  Mic,
  Play,
  Save,
  Sparkles,
  Square,
  Trash2,
  Upload,
  User,
  Volume2,
} from 'lucide-react';
import type { LanguageCode, WorkspaceProfile } from '../types';
import { t } from '../lib/i18n';
import { apiFetch } from '../lib/apiClient';
import {
  DEFAULT_FEMALE_VOICE,
  DEFAULT_MALE_VOICE,
  DEFAULT_STYLE_ID,
  getVoicesByGender,
  VOICE_PERSONAS,
  VOICE_STYLE_PRESETS,
  type CustomVoiceProfile,
  type GeminiPrebuiltVoiceName,
  type VoiceEngine,
  type VoiceGender,
} from '../utils/voiceProfiles';
import { formatTtsModelBadge } from '../utils/ttsProviders';

export interface ActiveVoiceSelection {
  voiceGender: VoiceGender;
  voiceName: GeminiPrebuiltVoiceName;
  voiceEngine: VoiceEngine;
  voiceStylePreset: string;
  voiceStylePrompt: string;
  customVoiceId: string;
  customVoiceLabel: string;
  useCustomRecordingGreeting: boolean;
}

interface VoiceStudioPanelProps {
  lang: LanguageCode;
  businessName: string;
  selection: ActiveVoiceSelection;
  onChange: (next: ActiveVoiceSelection) => void;
  onSaveDefault?: (patch: Partial<WorkspaceProfile>) => Promise<void>;
  compact?: boolean;
}

export function VoiceStudioPanel({
  lang,
  businessName,
  selection,
  onChange,
  onSaveDefault,
  compact = false,
}: VoiceStudioPanelProps) {
  const [studioTab, setStudioTab] = useState<'female' | 'male' | 'custom'>(
    selection.customVoiceId ? 'custom' : selection.voiceGender
  );
  const [customProfiles, setCustomProfiles] = useState<CustomVoiceProfile[]>([]);
  const [loadingProfiles, setLoadingProfiles] = useState(false);

  // Audio playback state
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [previewingId, setPreviewingId] = useState<string | null>(null);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);

  // Upload / Record custom voice state
  const [customLabel, setCustomLabel] = useState('');
  const [preferredGender, setPreferredGender] = useState<'auto' | VoiceGender>('auto');
  const [useForGreeting, setUseForGreeting] = useState(true);
  const [pendingAudioDataUrl, setPendingAudioDataUrl] = useState('');
  const [pendingAudioMime, setPendingAudioMime] = useState('audio/webm');
  const [pendingFileName, setPendingFileName] = useState('');
  const [analyzing, setAnalyzing] = useState(false);
  const [savingDefault, setSavingDefault] = useState(false);
  const [savedDefaultOk, setSavedDefaultOk] = useState(false);

  // Mic recorder
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const [isRecording, setIsRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const loadCustomProfiles = async () => {
    setLoadingProfiles(true);
    try {
      const resp = await apiFetch('/api/voices/custom');
      if (resp.ok) {
        const data = await resp.json();
        if (data.ok && Array.isArray(data.profiles)) {
          setCustomProfiles(data.profiles);
        }
      }
    } catch {
      // Non-fatal
    } finally {
      setLoadingProfiles(false);
    }
  };

  useEffect(() => {
    void loadCustomProfiles();
    return () => {
      stopPlayback();
      cleanupRecorder();
    };
  }, []);

  useEffect(() => {
    if (!isRecording) return;
    const timer = setInterval(() => {
      setRecordSeconds((s) => s + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [isRecording]);

  const stopPlayback = () => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    setPreviewingId(null);
  };

  const cleanupRecorder = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // Ignore
      }
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((tr) => tr.stop());
      mediaStreamRef.current = null;
    }
    setIsRecording(false);
  };

  const playBase64OrUrl = async (id: string, src: string) => {
    stopPlayback();
    setVoiceError(null);
    try {
      const audio = new Audio(src);
      audioRef.current = audio;
      setPreviewingId(id);
      audio.onended = () => {
        setPreviewingId(null);
        audioRef.current = null;
      };
      audio.onerror = () => {
        setPreviewingId(null);
        audioRef.current = null;
        setVoiceError(t(lang, 'অডিওটি প্লে করা যায়নি।', 'Unable to play this audio clip.'));
      };
      await audio.play();
    } catch {
      setPreviewingId(null);
      setVoiceError(t(lang, 'ব্রাউজার অডিও প্লেব্যাক ব্লক করেছে। আবার ক্লিক করুন।', 'Browser blocked audio playback. Click play again.'));
    }
  };

  const playOriginalServerClip = async (profile: CustomVoiceProfile) => {
    const key = `orig_${profile.id}`;
    if (previewingId === key) {
      stopPlayback();
      return;
    }
    setVoiceError(null);
    try {
      const resp = await apiFetch(`/api/voices/custom/${encodeURIComponent(profile.id)}/audio`);
      if (!resp.ok) {
        throw new Error(t(lang, 'মূল রেকর্ডিং খুঁজে পাওয়া যায়নি।', 'Original recording not found.'));
      }
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      stopPlayback();
      const audio = new Audio(url);
      audioRef.current = audio;
      setPreviewingId(key);
      audio.onended = () => {
        URL.revokeObjectURL(url);
        setPreviewingId(null);
        audioRef.current = null;
      };
      audio.onerror = () => {
        URL.revokeObjectURL(url);
        setPreviewingId(null);
        audioRef.current = null;
      };
      await audio.play();
    } catch (err) {
      setVoiceError(err instanceof Error ? err.message : String(err));
    }
  };

  const handlePreviewPersona = async (params: {
    id: string;
    text: string;
    voiceGender: VoiceGender;
    voiceName: GeminiPrebuiltVoiceName;
    voiceStylePreset?: string;
    voiceStylePrompt?: string;
    customVoiceId?: string;
  }) => {
    if (previewingId === params.id) {
      stopPlayback();
      return;
    }
    stopPlayback();
    setVoiceError(null);
    setVoiceNotice(null);
    setPreviewingId(`load_${params.id}`);

    try {
      const resp = await apiFetch('/api/calls/synthesize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: params.text,
          voiceGender: params.voiceGender,
          voiceName: params.voiceName,
          voiceEngine: selection.voiceEngine,
          voiceStylePreset: params.voiceStylePreset || selection.voiceStylePreset,
          voiceStylePrompt: params.voiceStylePrompt || selection.voiceStylePrompt,
          customVoiceId: params.customVoiceId || '',
          language: lang === 'en' ? 'en-US' : 'bn-BD',
        }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.audioBase64) {
        throw new Error(data.error || t(lang, 'HD ভয়েস তৈরি করা যায়নি।', 'Could not generate HD voice preview.'));
      }
      await playBase64OrUrl(
        params.id,
        `data:${data.mimeType || 'audio/wav'};base64,${data.audioBase64}`
      );
      const badge = formatTtsModelBadge(data.model, data.voice);
      setVoiceNotice(
        t(
          lang,
          `${badge} প্লে হচ্ছে${data.cached ? ' • ক্যাশড' : ''}`,
          `Playing ${badge}${data.cached ? ' • cached' : ''}`
        )
      );
    } catch (err) {
      setPreviewingId(null);
      setVoiceError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleSelectGenderTab = (tab: 'female' | 'male' | 'custom') => {
    setStudioTab(tab);
    setVoiceError(null);
    if (tab === 'female' || tab === 'male') {
      const currentPersona = VOICE_PERSONAS.find((v) => v.id === selection.voiceName);
      const nextVoice =
        currentPersona && currentPersona.gender === tab
          ? currentPersona.id
          : tab === 'female'
            ? DEFAULT_FEMALE_VOICE
            : DEFAULT_MALE_VOICE;
      onChange({
        ...selection,
        voiceGender: tab,
        voiceName: nextVoice,
        customVoiceId: '',
        customVoiceLabel: '',
        useCustomRecordingGreeting: false,
        voiceStylePrompt: '',
      });
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setVoiceError(null);
    setVoiceNotice(null);
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 8 * 1024 * 1024) {
      setVoiceError(
        t(lang, 'অডিও ফাইলটি সর্বোচ্চ ৮ MB হতে পারবে (১০–৩০ সেকেন্ডের ক্লিপ দিন)।', 'Audio file must be 8 MB or smaller (10–30 second clip recommended).')
      );
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      if (result) {
        setPendingAudioDataUrl(result);
        setPendingAudioMime(file.type || 'audio/mpeg');
        setPendingFileName(file.name);
        if (!customLabel.trim()) {
          setCustomLabel(file.name.replace(/\.[^.]+$/, '').slice(0, 40));
        }
      }
    };
    reader.readAsDataURL(file);
  };

  const startMicRecording = async () => {
    setVoiceError(null);
    setVoiceNotice(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setVoiceError(
        t(
          lang,
          'এই ব্রাউজারে মাইক্রোফোন রেকর্ডিং সাপোর্ট নেই। অনুগ্রহ করে অডিও ফাইল আপলোড করুন।',
          'Microphone recording is not supported in this browser. Please upload an audio file instead.'
        )
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
          ? 'audio/webm'
          : '';
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        const reader = new FileReader();
        reader.onload = () => {
          const result = typeof reader.result === 'string' ? reader.result : '';
          if (result) {
            setPendingAudioDataUrl(result);
            setPendingAudioMime(blob.type || 'audio/webm');
            setPendingFileName(`recording-${Math.max(1, recordSeconds)}s.webm`);
            if (!customLabel.trim()) {
              setCustomLabel(t(lang, 'আমার নিজের কণ্ঠ', 'My Own Voice'));
            }
          }
        };
        reader.readAsDataURL(blob);
        if (mediaStreamRef.current) {
          mediaStreamRef.current.getTracks().forEach((tr) => tr.stop());
          mediaStreamRef.current = null;
        }
        setIsRecording(false);
      };
      mediaRecorderRef.current = recorder;
      setRecordSeconds(0);
      setIsRecording(true);
      recorder.start();
    } catch {
      setVoiceError(
        t(
          lang,
          'মাইক্রোফোন অনুমতি পাওয়া যায়নি। অনুমতি দিন অথবা অডিও ফাইল আপলোড করুন।',
          'Microphone permission denied. Please allow mic access or upload an audio file.'
        )
      );
    }
  };

  const stopMicRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
  };

  const handleAnalyzeAndCreate = async () => {
    if (!pendingAudioDataUrl || analyzing) return;
    setAnalyzing(true);
    setVoiceError(null);
    setVoiceNotice(null);
    try {
      const resp = await apiFetch('/api/voices/analyze-and-save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          label: customLabel.trim() || t(lang, 'আমার নিজের কণ্ঠ', 'My Custom Voice'),
          audioBase64: pendingAudioDataUrl,
          mimeType: pendingAudioMime,
          preferredGender: preferredGender === 'auto' ? undefined : preferredGender,
          useForGreeting,
          businessName,
        }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.ok || !data.profile) {
        throw new Error(data.error || t(lang, 'ভয়েস বিশ্লেষণ করা যায়নি।', 'Failed to analyze voice sample.'));
      }

      const created = data.profile as CustomVoiceProfile;
      setCustomProfiles((prev) => [created, ...prev]);
      onChange({
        ...selection,
        voiceGender: created.gender,
        voiceName: created.matchedVoiceName,
        voiceStylePrompt: created.matchedStylePrompt,
        customVoiceId: created.id,
        customVoiceLabel: created.label,
        useCustomRecordingGreeting: created.useForGreeting,
      });
      setPendingAudioDataUrl('');
      setPendingFileName('');
      setCustomLabel('');
      setVoiceNotice(
        t(
          lang,
          `সফল! "${created.label}" বিশ্লেষণ করে ${created.gender === 'male' ? 'পুরুষ' : 'নারী'} AI ভয়েস (${created.matchedVoiceName}) তৈরি হয়েছে।`,
          `Created "${created.label}" — matched to realistic ${created.gender} voice (${created.matchedVoiceName}) with your tone and pace!`
        )
      );
      if (data.previewAudioBase64) {
        await playBase64OrUrl(
          `ai_${created.id}`,
          `data:${data.previewMimeType || 'audio/wav'};base64,${data.previewAudioBase64}`
        );
      } else if (data.previewError) {
        setVoiceError(data.previewError);
      }
    } catch (err) {
      setVoiceError(err instanceof Error ? err.message : String(err));
    } finally {
      setAnalyzing(false);
    }
  };

  const handleToggleProfileGreeting = async (profile: CustomVoiceProfile) => {
    const nextVal = !profile.useForGreeting;
    try {
      const resp = await apiFetch(`/api/voices/custom/${encodeURIComponent(profile.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ useForGreeting: nextVal }),
      });
      if (resp.ok) {
        const data = await resp.json();
        const updated = (data.profile || { ...profile, useForGreeting: nextVal }) as CustomVoiceProfile;
        setCustomProfiles((prev) => prev.map((p) => (p.id === profile.id ? updated : p)));
        if (selection.customVoiceId === profile.id) {
          onChange({ ...selection, useCustomRecordingGreeting: nextVal });
        }
      }
    } catch {
      // Non-fatal
    }
  };

  const handleDeleteProfile = async (profile: CustomVoiceProfile) => {
    try {
      const resp = await apiFetch(`/api/voices/custom/${encodeURIComponent(profile.id)}`, {
        method: 'DELETE',
      });
      if (resp.ok) {
        setCustomProfiles((prev) => prev.filter((p) => p.id !== profile.id));
        if (selection.customVoiceId === profile.id) {
          onChange({
            ...selection,
            customVoiceId: '',
            customVoiceLabel: '',
            useCustomRecordingGreeting: false,
            voiceStylePrompt: '',
          });
        }
      }
    } catch {
      // Non-fatal
    }
  };

  const handleSaveAsDefault = async () => {
    if (!onSaveDefault || savingDefault) return;
    setSavingDefault(true);
    setSavedDefaultOk(false);
    try {
      await onSaveDefault({
        voiceGender: selection.voiceGender,
        voiceName: selection.voiceName,
        voiceEngine: selection.voiceEngine,
        voiceStylePreset: selection.voiceStylePreset,
        voiceStylePrompt: selection.voiceStylePrompt,
        customVoiceId: selection.customVoiceId,
        customVoiceLabel: selection.customVoiceLabel,
        useCustomRecordingGreeting: selection.useCustomRecordingGreeting,
      });
      setSavedDefaultOk(true);
      setTimeout(() => setSavedDefaultOk(false), 2500);
    } finally {
      setSavingDefault(false);
    }
  };

  const visiblePersonas =
    studioTab === 'female' || studioTab === 'male' ? getVoicesByGender(studioTab) : [];

  return (
    <div
      className={`bg-white rounded-2xl border border-[#d3e3fd] ${
        compact ? 'p-3.5 space-y-3' : 'p-4 sm:p-5 space-y-4'
      }`}
    >
      {/* Header row + Gender segmented switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="w-8 h-8 rounded-xl bg-[#edf2fa] text-[#0b57d0] flex items-center justify-center shrink-0">
            <AudioWaveform className="w-4 h-4" />
          </span>
          <div>
            <h4 className="text-xs font-bold text-[#041e49]">
              {t(lang, 'রিয়েল হিউম্যান AI ভয়েস স্টুডিও', 'Real Human AI Voice Studio')}
            </h4>
            <p className="text-[11px] text-[#5f6368]">
              {t(
                lang,
                'নারী/পুরুষ কণ্ঠ বেছে নিন অথবা নিজের ভয়েস আপলোড করে কাস্টম AI ভয়েস তৈরি করুন',
                'Choose a Woman/Man HD voice or upload your own voice to design a matched AI persona'
              )}
            </p>
          </div>
        </div>

        {/* Gender + My Voice Switcher */}
        <div
          className="inline-flex items-center p-1 rounded-2xl bg-[#eef2f8] border border-[#e0e3e7]"
          role="tablist"
          aria-label={t(lang, 'ভয়েস নির্বাচন', 'Voice selection')}
        >
          <button
            type="button"
            role="tab"
            aria-selected={studioTab === 'female'}
            onClick={() => handleSelectGenderTab('female')}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap ${
              studioTab === 'female'
                ? 'bg-white text-[#0b57d0] shadow-xs'
                : 'text-[#444746] hover:text-[#1f1f1f]'
            }`}
          >
            {t(lang, 'নারী (Woman)', 'Woman')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={studioTab === 'male'}
            onClick={() => handleSelectGenderTab('male')}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap ${
              studioTab === 'male'
                ? 'bg-white text-[#0b57d0] shadow-xs'
                : 'text-[#444746] hover:text-[#1f1f1f]'
            }`}
          >
            {t(lang, 'পুরুষ (Man)', 'Man')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={studioTab === 'custom'}
            onClick={() => handleSelectGenderTab('custom')}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap inline-flex items-center gap-1 ${
              studioTab === 'custom'
                ? 'bg-white text-[#0b57d0] shadow-xs'
                : 'text-[#444746] hover:text-[#1f1f1f]'
            }`}
          >
            <Upload className="w-3 h-3" />
            <span>{t(lang, 'আমার ভয়েস', 'My Voice')}</span>
          </button>
        </div>
      </div>

      {/* Inline error / notice feedback */}
      {voiceError && (
        <div
          role="alert"
          className="px-3 py-2 rounded-xl bg-[#fce8e6] text-[#b3261e] text-xs flex items-start gap-2"
        >
          <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span className="leading-relaxed">{voiceError}</span>
        </div>
      )}
      {voiceNotice && !voiceError && (
        <div
          role="status"
          className="px-3 py-2 rounded-xl bg-[#e6f4ea] text-[#137333] text-xs flex items-start gap-2"
        >
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span className="leading-relaxed">{voiceNotice}</span>
        </div>
      )}

      {/* Woman / Man Persona Cards */}
      {(studioTab === 'female' || studioTab === 'male') && (
        <div className="space-y-3">
          <div
            className={`grid grid-cols-1 gap-2.5 ${
              visiblePersonas.length === 2 ? 'sm:grid-cols-2' : 'sm:grid-cols-2 lg:grid-cols-3'
            }`}
          >
            {visiblePersonas.map((persona) => {
              const selected = !selection.customVoiceId && selection.voiceName === persona.id;
              const isLoadingSample = previewingId === `load_${persona.id}`;
              const isPlayingSample = previewingId === persona.id;
              return (
                <div
                  key={persona.id}
                  onClick={() =>
                    onChange({
                      ...selection,
                      voiceGender: persona.gender,
                      voiceName: persona.id,
                      voiceStylePreset: selection.voiceStylePreset || persona.defaultStyleId,
                      voiceStylePrompt: '',
                      customVoiceId: '',
                      customVoiceLabel: '',
                      useCustomRecordingGreeting: false,
                    })
                  }
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onChange({
                        ...selection,
                        voiceGender: persona.gender,
                        voiceName: persona.id,
                        voiceStylePreset: selection.voiceStylePreset || persona.defaultStyleId,
                        voiceStylePrompt: '',
                        customVoiceId: '',
                        customVoiceLabel: '',
                        useCustomRecordingGreeting: false,
                      });
                    }
                  }}
                  className={`rounded-2xl border p-3 cursor-pointer transition-all flex flex-col justify-between gap-2 ${
                    selected
                      ? 'border-[#0b57d0] bg-[#edf2fa]/70 ring-1 ring-[#0b57d0]/30'
                      : 'border-[#e0e3e7] bg-[#f8f9fa]/60 hover:border-[#a8c7fa] hover:bg-white'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${
                          selected ? 'bg-[#0b57d0] text-white' : 'bg-white border border-[#d3e3fd] text-[#0b57d0]'
                        }`}
                      >
                        <User className="w-3.5 h-3.5" />
                      </span>
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-[#1f1f1f] truncate">
                          {lang === 'bn' ? persona.displayNameBn : persona.displayNameEn}
                          <span className="ml-1.5 text-[10px] font-normal text-[#5f6368]">
                            ({persona.id})
                          </span>
                        </p>
                        <p className="text-[10px] text-[#5f6368]">
                          {lang === 'bn' ? persona.pitchLabelBn : persona.pitchLabelEn}
                        </p>
                      </div>
                    </div>
                    {selected && <CheckCircle2 className="w-4 h-4 text-[#0b57d0] shrink-0" />}
                  </div>

                  <p className="text-[11px] text-[#444746] leading-snug">
                    {lang === 'bn' ? persona.taglineBn : persona.taglineEn}
                  </p>

                  <div className="flex items-center justify-between pt-1">
                    <span className="text-[10px] font-medium text-[#5f6368]">
                      {persona.gender === 'female' ? t(lang, 'নারী কণ্ঠ', 'Female') : t(lang, 'পুরুষ কণ্ঠ', 'Male')}
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void handlePreviewPersona({
                          id: persona.id,
                          text: lang === 'en' ? persona.sampleSentenceEn : persona.sampleSentenceBn,
                          voiceGender: persona.gender,
                          voiceName: persona.id,
                        });
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white border border-[#c4c7c5] hover:border-[#0b57d0] hover:text-[#0b57d0] text-[11px] font-semibold text-[#1f1f1f] transition-colors"
                    >
                      {isLoadingSample ? (
                        <Sparkles className="w-3 h-3 animate-spin text-[#0b57d0]" />
                      ) : isPlayingSample ? (
                        <Square className="w-3 h-3 fill-current text-[#b3261e]" />
                      ) : (
                        <Play className="w-3 h-3 fill-current text-[#0b57d0]" />
                      )}
                      <span>
                        {isLoadingSample
                          ? t(lang, 'তৈরি হচ্ছে...', 'Loading...')
                          : isPlayingSample
                            ? t(lang, 'বন্ধ করুন', 'Stop')
                            : t(lang, 'শুনুন', 'Preview')}
                      </span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Style + Engine Controls */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
            <div>
              <label htmlFor="voice-style-select" className="block text-[10px] font-semibold text-[#5f6368] mb-1">
                {t(lang, 'কথার ধরন / ইমোশন', 'Speaking Style & Warmth')}
              </label>
              <select
                id="voice-style-select"
                value={selection.voiceStylePreset || DEFAULT_STYLE_ID}
                onChange={(e) =>
                  onChange({
                    ...selection,
                    voiceStylePreset: e.target.value,
                    voiceStylePrompt: '',
                  })
                }
                className="w-full h-9 px-3 rounded-xl border border-[#c4c7c5] bg-white text-xs text-[#1f1f1f]"
              >
                {VOICE_STYLE_PRESETS.map((st) => (
                  <option key={st.id} value={st.id}>
                    {lang === 'bn' ? st.labelBn : st.labelEn}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="voice-engine-select" className="block text-[10px] font-semibold text-[#5f6368] mb-1">
                {t(lang, 'ভয়েস কোয়ালিটি ইঞ্জিন', 'Voice Quality Engine')}
              </label>
              <select
                id="voice-engine-select"
                value={selection.voiceEngine}
                onChange={(e) =>
                  onChange({
                    ...selection,
                    voiceEngine: e.target.value as VoiceEngine,
                  })
                }
                className="w-full h-9 px-3 rounded-xl border border-[#c4c7c5] bg-white text-xs text-[#1f1f1f]"
              >
                <option value="gemini_flash_tts">
                  {t(lang, 'Gemini 3.8 HD Human (সর্বোচ্চ রিয়েলিস্টিক)', 'Gemini 3.8 HD Human (Most Realistic)')}
                </option>
                <option value="gemini_lite_tts">
                  {t(lang, 'Gemini 3.8 Fast Lite (দ্রুত স্পিড)', 'Gemini 3.8 Fast Lite (Faster)')}
                </option>
              </select>
            </div>
          </div>
        </div>
      )}

      {/* Custom Voice Upload / Record Studio */}
      {studioTab === 'custom' && (
        <div className="space-y-4">
          <div className="p-3.5 rounded-2xl bg-[#f8faff] border border-[#d3e3fd] space-y-3">
            <p className="text-[11px] text-[#041e49] leading-relaxed">
              {t(
                lang,
                'আপনার ১০–৩০ সেকেন্ডের একটি পরিষ্কার ভয়েস আপলোড করুন বা সরাসরি রেকর্ড করুন। Gemini আপনার কণ্ঠের ধরন, টোন, গতি ও উষ্ণতা বিশ্লেষণ করে সবচেয়ে কাছাকাছি রিয়েলিস্টিক AI ভয়েস তৈরি করবে এবং চাইলে কলের শুরুতে সরাসরি আপনার আসল রেকর্ডিং প্লে করবে।',
                'Upload a clear 10–30 second sample or record directly with your mic. Gemini analyzes your pitch, pace, warmth, and style to craft a matching realistic AI voice persona—and optionally plays your exact recorded clip for the opening greeting.'
              )}
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label htmlFor="custom-voice-label" className="block text-[10px] font-semibold text-[#5f6368] mb-1">
                  {t(lang, 'কাস্টম ভয়েসের নাম', 'Voice Profile Name')}
                </label>
                <input
                  id="custom-voice-label"
                  type="text"
                  value={customLabel}
                  onChange={(e) => setCustomLabel(e.target.value)}
                  placeholder={t(lang, 'যেমন: রিয়াজের আসল কণ্ঠ', 'e.g. Owner Warm Voice')}
                  className="w-full h-9 px-3 rounded-xl border border-[#c4c7c5] bg-white text-xs text-[#1f1f1f]"
                />
              </div>

              <div>
                <label htmlFor="custom-voice-gender" className="block text-[10px] font-semibold text-[#5f6368] mb-1">
                  {t(lang, 'কণ্ঠের ধরন', 'Voice Gender Match')}
                </label>
                <select
                  id="custom-voice-gender"
                  value={preferredGender}
                  onChange={(e) => setPreferredGender(e.target.value as 'auto' | VoiceGender)}
                  className="w-full h-9 px-3 rounded-xl border border-[#c4c7c5] bg-white text-xs text-[#1f1f1f]"
                >
                  <option value="auto">{t(lang, 'স্বয়ংক্রিয় শনাক্ত করুন (Auto)', 'Auto-detect from audio')}</option>
                  <option value="female">{t(lang, 'নারী (Woman)', 'Woman (Female)')}</option>
                  <option value="male">{t(lang, 'পুরুষ (Man)', 'Man (Male)')}</option>
                </select>
              </div>
            </div>

            {/* Upload or Record controls */}
            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept="audio/*"
                onChange={handleFileChange}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={isRecording || analyzing}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-[#c4c7c5] hover:border-[#0b57d0] text-xs font-medium text-[#1f1f1f] transition-colors disabled:opacity-60"
              >
                <Upload className="w-3.5 h-3.5 text-[#0b57d0]" />
                <span>{t(lang, 'ভয়েস ফাইল আপলোড করুন (MP3/WAV/M4A)', 'Upload Audio (MP3/WAV/M4A)')}</span>
              </button>

              {!isRecording ? (
                <button
                  type="button"
                  onClick={() => void startMicRecording()}
                  disabled={analyzing}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#edf2fa] border border-[#a8c7fa] hover:bg-[#d3e3fd] text-xs font-semibold text-[#0b57d0] transition-colors disabled:opacity-60"
                >
                  <Mic className="w-3.5 h-3.5" />
                  <span>{t(lang, 'মাইক্রোফোনে রেকর্ড করুন', 'Record with Mic')}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={stopMicRecording}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#b3261e] text-white text-xs font-semibold animate-pulse"
                >
                  <Square className="w-3 h-3 fill-current" />
                  <span>{t(lang, `রেকর্ডিং বন্ধ করুন (${recordSeconds}s)`, `Stop Recording (${recordSeconds}s)`)}</span>
                </button>
              )}
            </div>

            {pendingAudioDataUrl && (
              <div className="p-3 rounded-xl bg-white border border-[#d3e3fd] space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#1f1f1f] truncate">
                    {pendingFileName || t(lang, 'রেকর্ড করা ভয়েস ক্লিপ প্রস্তুত', 'Recorded voice sample ready')}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setPendingAudioDataUrl('');
                      setPendingFileName('');
                    }}
                    className="text-[11px] text-[#b3261e] hover:underline"
                  >
                    {t(lang, 'বাদ দিন', 'Remove')}
                  </button>
                </div>
                <audio controls src={pendingAudioDataUrl} className="w-full h-9" />

                <label className="flex items-center gap-2 text-xs text-[#444746] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={useForGreeting}
                    onChange={(e) => setUseForGreeting(e.target.checked)}
                    className="rounded border-[#c4c7c5] text-[#0b57d0]"
                  />
                  <span>
                    {t(
                      lang,
                      'কলের শুরুতে সরাসরি আমার এই আসল রেকর্ডিং প্লে করুন (বাকি প্রশ্নের উত্তর AI ম্যাচড ভয়েসে দেবে)',
                      'Play my exact recorded clip for the opening greeting (matched AI voice answers follow-up questions)'
                    )}
                  </span>
                </label>

                <button
                  type="button"
                  disabled={analyzing}
                  onClick={() => void handleAnalyzeAndCreate()}
                  className="w-full h-10 rounded-full bg-[#0b57d0] hover:bg-[#0842a0] disabled:opacity-65 text-white text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors"
                >
                  <Sparkles className={`w-4 h-4 ${analyzing ? 'animate-spin' : ''}`} />
                  <span>
                    {analyzing
                      ? t(lang, 'ভয়েস বিশ্লেষণ ও AI প্রোফাইল তৈরি হচ্ছে...', 'Analyzing voice & creating AI profile...')
                      : t(lang, 'বিশ্লেষণ করে আমার AI ভয়েস তৈরি করুন', 'Analyze & Create My AI Voice')}
                  </span>
                </button>
              </div>
            )}
          </div>

          {/* Saved Custom Voices */}
          <div className="space-y-2">
            <p className="text-[11px] font-bold text-[#444746]">
              {t(lang, `সংরক্ষিত কাস্টম ভয়েস (${customProfiles.length})`, `Saved Custom Voices (${customProfiles.length})`)}
            </p>
            {loadingProfiles ? (
              <p className="text-xs text-[#5f6368] py-2">{t(lang, 'লোড হচ্ছে...', 'Loading saved voices...')}</p>
            ) : customProfiles.length === 0 ? (
              <p className="text-xs text-[#5f6368] py-2">
                {t(
                  lang,
                  'এখনো কোনো কাস্টম ভয়েস যোগ করা হয়নি। উপরে আপনার ভয়েস আপলোড বা রেকর্ড করুন।',
                  'No custom voices yet. Upload or record your voice above to create one.'
                )}
              </p>
            ) : (
              <div className="space-y-2">
                {customProfiles.map((profile) => {
                  const isActive = selection.customVoiceId === profile.id;
                  const origKey = `orig_${profile.id}`;
                  const aiKey = `ai_${profile.id}`;
                  return (
                    <div
                      key={profile.id}
                      className={`rounded-2xl border p-3 space-y-2 ${
                        isActive ? 'border-[#0b57d0] bg-[#edf2fa]/70' : 'border-[#e0e3e7] bg-white'
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="space-y-0.5 min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-xs font-bold text-[#1f1f1f]">{profile.label}</span>
                            <span className="text-[10px] px-2 py-0.5 rounded-full bg-[#e8f0fe] text-[#0b57d0] font-medium">
                              {profile.gender === 'male' ? t(lang, 'পুরুষ', 'Man') : t(lang, 'নারী', 'Woman')} • {profile.matchedVoiceName}
                            </span>
                            <span className="text-[10px] text-[#5f6368]">
                              {profile.detectedPitch}/{profile.detectedPace}/{profile.detectedWarmth}
                            </span>
                          </div>
                          <p className="text-[11px] text-[#444746]">
                            {lang === 'bn' ? profile.toneSummaryBn : profile.toneSummaryEn}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              onChange({
                                ...selection,
                                voiceGender: profile.gender,
                                voiceName: profile.matchedVoiceName,
                                voiceStylePrompt: profile.matchedStylePrompt,
                                customVoiceId: profile.id,
                                customVoiceLabel: profile.label,
                                useCustomRecordingGreeting: profile.useForGreeting,
                              })
                            }
                            className={`px-3 py-1 rounded-full text-[11px] font-semibold transition-colors ${
                              isActive
                                ? 'bg-[#0b57d0] text-white'
                                : 'bg-white border border-[#0b57d0] text-[#0b57d0] hover:bg-[#edf2fa]'
                            }`}
                          >
                            {isActive ? t(lang, 'সক্রিয়', 'Active') : t(lang, 'ব্যবহার করুন', 'Use')}
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteProfile(profile)}
                            aria-label={t(lang, 'মুছে ফেলুন', 'Delete voice')}
                            className="p-1.5 rounded-lg text-[#5f6368] hover:text-[#b3261e] hover:bg-[#fce8e6] transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 pt-0.5">
                        {profile.hasOriginalAudio && (
                          <button
                            type="button"
                            onClick={() => void playOriginalServerClip(profile)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#f1f3f4] hover:bg-[#e3e5e8] text-[11px] font-medium text-[#1f1f1f]"
                          >
                            {previewingId === origKey ? (
                              <Square className="w-3 h-3 fill-current text-[#b3261e]" />
                            ) : (
                              <Play className="w-3 h-3 fill-current text-[#1f1f1f]" />
                            )}
                            <span>{t(lang, 'আমার আসল ক্লিপ', 'Play My Original')}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            void handlePreviewPersona({
                              id: aiKey,
                              text: `আসসালামু আলাইকুম, আমি ${businessName || 'আপনার শপ'} থেকে বলছি। আপনার অর্ডারটি কনফার্ম করার জন্য কল করেছি—সব তথ্য কি ঠিক আছে?`,
                              voiceGender: profile.gender,
                              voiceName: profile.matchedVoiceName,
                              voiceStylePrompt: profile.matchedStylePrompt,
                              customVoiceId: profile.id,
                            })
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#edf2fa] hover:bg-[#d3e3fd] text-[11px] font-semibold text-[#0b57d0]"
                        >
                          {previewingId === `load_${aiKey}` ? (
                            <Sparkles className="w-3 h-3 animate-spin" />
                          ) : previewingId === aiKey ? (
                            <Square className="w-3 h-3 fill-current text-[#b3261e]" />
                          ) : (
                            <Volume2 className="w-3 h-3" />
                          )}
                          <span>{t(lang, 'ম্যাচড AI ভয়েস শুনুন', 'Preview Matched AI')}</span>
                        </button>
                        <label className="inline-flex items-center gap-1.5 text-[11px] text-[#444746] cursor-pointer ml-auto">
                          <input
                            type="checkbox"
                            checked={profile.useForGreeting}
                            onChange={() => void handleToggleProfileGreeting(profile)}
                            className="rounded border-[#c4c7c5] text-[#0b57d0]"
                          />
                          <span>{t(lang, 'গ্রিটিংয়ে আসল অডিও', 'Use real clip greeting')}</span>
                        </label>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Active summary & Save default button */}
      {onSaveDefault && (
        <div className="pt-2.5 border-t border-[#e0e3e7] flex flex-wrap items-center justify-between gap-2">
          <div className="text-[11px] text-[#444746]">
            {t(lang, 'সক্রিয় ভয়েস:', 'Active Voice:')}{' '}
            <strong className="text-[#041e49]">
              {selection.customVoiceId
                ? `${selection.customVoiceLabel || 'Custom Voice'} (${selection.voiceGender === 'male' ? t(lang, 'পুরুষ', 'Man') : t(lang, 'নারী', 'Woman')} • ${selection.voiceName})`
                : `${selection.voiceGender === 'male' ? t(lang, 'পুরুষ', 'Man') : t(lang, 'নারী', 'Woman')} • ${
                    lang === 'bn'
                      ? VOICE_PERSONAS.find((v) => v.id === selection.voiceName)?.displayNameBn || selection.voiceName
                      : VOICE_PERSONAS.find((v) => v.id === selection.voiceName)?.displayNameEn || selection.voiceName
                  } (${selection.voiceName})`}
            </strong>
          </div>
          <button
            type="button"
            disabled={savingDefault}
            onClick={() => void handleSaveAsDefault()}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#0b57d0] hover:bg-[#0842a0] disabled:opacity-65 text-white text-xs font-semibold transition-colors"
          >
            {savedDefaultOk ? <CheckCircle2 className="w-3.5 h-3.5" /> : <Save className="w-3.5 h-3.5" />}
            <span>
              {savedDefaultOk
                ? t(lang, 'সংরক্ষিত হয়েছে!', 'Saved!')
                : savingDefault
                  ? t(lang, 'সংরক্ষণ হচ্ছে...', 'Saving...')
                  : t(lang, 'শপের ডিফল্ট ভয়েস সেভ করুন', 'Save as Shop Default')}
            </span>
          </button>
        </div>
      )}
    </div>
  );
}
