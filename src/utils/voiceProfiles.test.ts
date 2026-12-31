import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  getVoicesByGender,
  humanizeBanglaCallScript,
  isAllowedAudioMimeType,
  normalizeAudioMimeType,
  pickClosestVoiceForAnalysis,
  resolveEffectiveVoiceConfig,
  VOICE_PERSONAS,
  VOICE_STYLE_PRESETS,
} from './voiceProfiles';

describe('Voice Profiles & Human TTS Configuration', () => {
  it('provides distinct female and male voice personas mapped to valid Gemini voices', () => {
    const females = getVoicesByGender('female');
    const males = getVoicesByGender('male');
    assert.ok(females.length >= 2, 'Expected at least 2 female voices');
    assert.ok(males.length >= 2, 'Expected at least 2 male voices');
    assert.equal(females.length + males.length, VOICE_PERSONAS.length);
    assert.ok(VOICE_STYLE_PRESETS.length >= 3);
  });

  it('defaults to flagship gemini-3.8-flash-tts with bn-BD and Kore female voice', () => {
    const cfg = resolveEffectiveVoiceConfig();
    assert.equal(cfg.model, 'gemini-3.8-flash-tts');
    assert.equal(cfg.engine, 'gemini_flash_tts');
    assert.equal(cfg.voiceName, 'Kore');
    assert.equal(cfg.gender, 'female');
    assert.equal(cfg.language, 'bn-BD');
    assert.ok(cfg.styleInstruction.length > 20);
  });

  it('selects male voice defaults and respects explicit voice persona and custom style prompt', () => {
    const maleDefault = resolveEffectiveVoiceConfig({ voiceGender: 'male' });
    assert.equal(maleDefault.gender, 'male');
    assert.equal(maleDefault.voiceName, 'Puck');

    const custom = resolveEffectiveVoiceConfig({
      voiceName: 'Charon',
      voiceEngine: 'gemini_lite_tts',
      voiceStylePrompt: 'Deep, calm, sincere Bangladeshi boutique owner speaking gently with clear pauses.',
      customVoiceId: 'cv_owner_1',
      useCustomRecordingGreeting: true,
    });
    assert.equal(custom.model, 'gemini-3.8-flash-lite-tts');
    assert.equal(custom.voiceName, 'Charon');
    assert.equal(custom.gender, 'male');
    assert.equal(custom.customVoiceId, 'cv_owner_1');
    assert.equal(custom.useCustomRecordingGreeting, true);
    assert.ok(custom.styleInstruction.includes('boutique owner'));
  });

  it('matches uploaded voice audio analysis to closest realistic prebuilt voice', () => {
    assert.deepEqual(
      pickClosestVoiceForAnalysis({ gender: 'female', pitch: 'high', warmth: 'bright' }),
      { gender: 'female', voiceName: 'Zephyr' }
    );
    assert.deepEqual(
      pickClosestVoiceForAnalysis({ gender: 'female', pitch: 'medium', warmth: 'soft' }),
      { gender: 'female', voiceName: 'Kore' }
    );
    assert.deepEqual(
      pickClosestVoiceForAnalysis({ gender: 'male', pitch: 'low', warmth: 'balanced' }),
      { gender: 'male', voiceName: 'Charon' }
    );
    assert.deepEqual(
      pickClosestVoiceForAnalysis({ gender: 'male', pitch: 'medium', warmth: 'bright' }),
      { gender: 'male', voiceName: 'Puck' }
    );
    assert.deepEqual(
      pickClosestVoiceForAnalysis({ gender: 'পুরুষ', pitch: 'medium', warmth: 'balanced' }),
      { gender: 'male', voiceName: 'Fenrir' }
    );
  });

  it('humanizes Bangla scripts and normalizes audio MIME types safely', () => {
    const out = humanizeBanglaCallScript('আসসালামু আলাইকুম।আপনার বিল ১৫৫০ টাকা,ক্যাশ অন ডেলিভারি।');
    assert.ok(out.includes('আলাইকুম। আপনার'));
    assert.ok(out.includes('টাকা, ক্যাশ'));

    assert.equal(isAllowedAudioMimeType('audio/webm;codecs=opus'), true);
    assert.equal(isAllowedAudioMimeType('audio/mp3'), true);
    assert.equal(isAllowedAudioMimeType('application/javascript'), false);
    assert.equal(normalizeAudioMimeType('audio/x-m4a; charset=utf-8'), 'audio/mp4');
    assert.equal(normalizeAudioMimeType('audio/mp3'), 'audio/mpeg');
    assert.equal(normalizeAudioMimeType('video/mp4'), 'audio/webm');
  });
});
