import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatSttEngineBadge,
  getAudioFileExtensionFromMime,
  getPlatformSttSpec,
  normalizePlatformSttServiceId,
  PLATFORM_STT_SERVICE_LIST,
} from './sttProviders';

test('PLATFORM_STT_SERVICE_LIST exposes all 3 selectable Voice-to-Order STT engines', () => {
  const ids = PLATFORM_STT_SERVICE_LIST.map((s) => s.id);
  assert.deepEqual(ids, ['gemini_transcribe', 'web_speech_api', 'groq_whisper_v3']);
  assert.equal(getPlatformSttSpec('web_speech_api').isUnlimitedFree, true);
  assert.equal(getPlatformSttSpec('web_speech_api').usdPerMinute, 0);
  assert.equal(getPlatformSttSpec('groq_whisper_v3').freeMonthlyMinutes, 480);
  assert.equal(getPlatformSttSpec('groq_whisper_v3').usdPerMinute, 0.00185);
  assert.equal(normalizePlatformSttServiceId('invalid_stt'), 'gemini_transcribe');
});

test('getAudioFileExtensionFromMime maps audio MIME types accurately for Groq upload', () => {
  assert.equal(getAudioFileExtensionFromMime('audio/webm;codecs=opus'), 'webm');
  assert.equal(getAudioFileExtensionFromMime('audio/mpeg'), 'mp3');
  assert.equal(getAudioFileExtensionFromMime('audio/mp4'), 'm4a');
  assert.equal(getAudioFileExtensionFromMime('audio/wav'), 'wav');
  assert.equal(getAudioFileExtensionFromMime('audio/ogg'), 'ogg');
  assert.equal(getAudioFileExtensionFromMime(undefined), 'webm');
});

test('formatSttEngineBadge formats readable labels in Bangla and English', () => {
  assert.equal(formatSttEngineBadge('web_speech_api', 'bn'), 'Web Speech API (৳০)');
  assert.equal(formatSttEngineBadge('web_speech_api', 'en'), 'Web Speech API ($0)');
  assert.equal(formatSttEngineBadge('groq_whisper_v3', 'en'), 'Groq Whisper Large v3');
  assert.equal(formatSttEngineBadge('gemini_transcribe', 'bn'), 'Gemini 3.5 Transcribe');
});
