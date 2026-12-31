import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAzureSsmlPayload,
  buildGoogleCloudTtsRequestBody,
  formatTtsModelBadge,
  getPlatformTtsSpec,
  normalizePlatformTtsServiceId,
  PLATFORM_TTS_SERVICE_LIST,
} from './ttsProviders';

test('PLATFORM_TTS_SERVICE_LIST exposes all 5 selectable TTS engines with accurate free limits', () => {
  const ids = PLATFORM_TTS_SERVICE_LIST.map((s) => s.id);
  assert.deepEqual(ids, [
    'flash_lite_tts',
    'flash_hd_tts',
    'azure_neural_tts',
    'gcloud_standard_tts',
    'gcloud_wavenet_tts',
  ]);
  assert.equal(getPlatformTtsSpec('azure_neural_tts').freeMonthlyMinutes, 450);
  assert.equal(getPlatformTtsSpec('gcloud_standard_tts').freeMonthlyMinutes, 3600);
  assert.equal(getPlatformTtsSpec('gcloud_wavenet_tts').freeMonthlyMinutes, 900);
  assert.equal(normalizePlatformTtsServiceId('unknown_value'), 'flash_lite_tts');
});

test('buildAzureSsmlPayload escapes XML entities and picks bn-BD Neural voices by gender', () => {
  const fem = buildAzureSsmlPayload({
    text: 'অর্ডার & দাম <১০০০> "কনফার্ম"',
    gender: 'female',
    language: 'bn-BD',
  });
  assert.equal(fem.voiceName, 'bn-BD-NabanitaNeural');
  assert.ok(fem.ssml.includes('&amp;'));
  assert.ok(fem.ssml.includes('&lt;১০০০&gt;'));
  assert.ok(fem.ssml.includes('&quot;কনফার্ম&quot;'));

  const male = buildAzureSsmlPayload({ text: 'হ্যালো ভাইয়া', gender: 'male' });
  assert.equal(male.voiceName, 'bn-BD-PradeepNeural');
});

test('buildGoogleCloudTtsRequestBody selects Standard or WaveNet bn-IN voice and LINEAR16 audio', () => {
  const std = buildGoogleCloudTtsRequestBody({
    text: 'আপনার অর্ডার কনফার্ম করুন',
    tier: 'gcloud_standard_tts',
    gender: 'female',
  });
  assert.equal(std.voiceName, 'bn-IN-Standard-A');
  assert.equal(std.body.audioConfig.audioEncoding, 'LINEAR16');

  const wn = buildGoogleCloudTtsRequestBody({
    text: 'আপনার অর্ডার কনফার্ম করুন',
    tier: 'gcloud_wavenet_tts',
    gender: 'male',
  });
  assert.equal(wn.voiceName, 'bn-IN-Wavenet-B');
});

test('formatTtsModelBadge formats readable labels for Azure, Google Cloud, and Gemini TTS', () => {
  assert.equal(
    formatTtsModelBadge('azure-neural-bn-bd', 'bn-BD-NabanitaNeural'),
    'Azure Speech Neural (bn-BD) • bn-BD-NabanitaNeural'
  );
  assert.equal(
    formatTtsModelBadge('gcloud-standard-tts', 'bn-IN-Standard-A'),
    'Google Cloud Standard TTS • bn-IN-Standard-A'
  );
  assert.equal(
    formatTtsModelBadge('gcloud-wavenet-tts', 'bn-IN-Wavenet-B'),
    'Google Cloud WaveNet TTS • bn-IN-Wavenet-B'
  );
  assert.equal(formatTtsModelBadge('gemini-3.8-flash-tts', 'Kore'), 'Gemini 3.8 HD Human • Kore');
});
