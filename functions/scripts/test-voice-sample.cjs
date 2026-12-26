const { test } = require('node:test');
const assert = require('node:assert/strict');
const { checkSampleSpeakers, licensedAvatarVoice, personalSpeechQuality, voiceGrantValid } = require('../lib/voice-sample');

Object.assign(process.env, {
  GCLOUD_PROJECT: 'demo-voice-review',
  FIRESTORE_EMULATOR_HOST: '127.0.0.1:1',
  FIREBASE_CONFIG: JSON.stringify({ projectId: 'demo-voice-review', storageBucket: 'demo-voice-review.appspot.com' }),
  ELEVENLABS_API_KEY: 'mock',
});

const sample = new Blob(['sample'], { type: 'audio/webm' });
function speakers(...labels) {
  return async (url, { body }) => {
    assert.equal(url, 'https://api.elevenlabs.io/v1/speech-to-text');
    assert.equal(body.get('diarize'), 'true');
    assert.equal(body.get('file').size, sample.size);
    return Response.json({ words: labels.map(speaker_id => ({ type: 'word', speaker_id })) });
  };
}

test('speaker check accepts one speaker and stops multiple speakers before cloning', async () => {
  await checkSampleSpeakers(sample, 'sample.webm', 'mock', speakers('a', 'a', 'a', 'b'));
  await assert.rejects(checkSampleSpeakers(sample, 'sample.webm', 'mock', speakers('a','a','a','b','b','b')),
    { code: 'failed-precondition' });
  await assert.rejects(checkSampleSpeakers(sample, 'sample.webm', 'mock', speakers()), { code: 'unavailable' });
  await assert.rejects(checkSampleSpeakers(sample, 'sample.webm', 'mock', async () => new Response('', { status: 403 })),
    { code: 'unavailable' });
});

test('licensed voices require an active matching grant on this avatar', () => {
  const grant = { enabled: true, key: 'guide', provider_voice_id: 'voice123', name: 'Guide', expires_at_ms: Date.now() + 60000 };
  const voice = { source: 'catalog', provider_voice_id: 'voice123', catalog_voice_id: 'licensed-guide' };
  assert.equal(licensedAvatarVoice(grant).id, 'licensed-guide');
  assert.equal(voiceGrantValid({ speech_voice: voice, licensed_voice: grant }), true);
  for (const revoked of [null, {enabled:false}, {key:'other'}, {provider_voice_id:'wrong'}, {expires_at_ms:0}]) {
    assert.equal(voiceGrantValid({ speech_voice: voice, licensed_voice: revoked && { ...grant, ...revoked } }), false);
  }
  assert.equal(voiceGrantValid({ speech_voice: { source: 'catalog', catalog_voice_id: 'warm-storyteller' } }), true);
});

test('speech quality selects distinct models with speaker boost only for quality', () => {
  assert.equal(personalSpeechQuality('quality').model, 'eleven_multilingual_v2');
  assert.equal(personalSpeechQuality('quality').settings.use_speaker_boost, true);
  assert.equal(personalSpeechQuality('fast').model, 'eleven_flash_v2_5');
  assert.deepEqual(personalSpeechQuality('untrusted'), personalSpeechQuality('fast'));
});

test('avatar integration only exposes the licensed name and key and rechecks access on use', async t => {
  const { db } = require('../lib/firebase');
  const { getAtlasSpeechVoiceConfig, selectAtlasCatalogVoice, synthesizeChatAnswerSpeech } = require('../lib/index');
  const grant = { enabled: true, key: 'guide', name: 'Test guide', expires_at_ms: Date.now() + 60000, provider_voice_id: 'providerKey' };
  const integration = { licensed_voice: grant };
  const docs = {
    'atlases/test': { user_id: 'owner' },
    'atlas_integrations/test': integration,
  };
  t.mock.method(db, 'getAll', async (...refs) => refs.map(ref => ({
    id: ref.id, ref, exists: !!docs[ref.path], data: () => docs[ref.path],
  })));
  const ref = db.doc('atlas_integrations/test');
  t.mock.method(Object.getPrototypeOf(ref), 'set', async function(data) {
    assert.equal(this.path, 'atlas_integrations/test');
    Object.assign(integration, data);
  });
  const fetch = t.mock.method(globalThis, 'fetch', async url => {
    assert.equal(new URL(url).pathname, '/v1/voices/providerKey');
    return Response.json({});
  });
  const request = { auth: { uid: 'owner' }, data: { atlasId: 'test', catalogVoiceId: 'licensed-guide' } };
  const { config } = await getAtlasSpeechVoiceConfig.run(request);
  assert.deepEqual(config.licensedVoice, { id: 'licensed-guide', name: 'Test guide' });
  assert.ok(!JSON.stringify(config).includes('providerKey'));
  await assert.rejects(selectAtlasCatalogVoice.run({ ...request, auth: { uid: 'other' } }), { code: 'permission-denied' });
  await assert.rejects(selectAtlasCatalogVoice.run({ ...request, data: { ...request.data, catalogVoiceId: 'licensed-other' } }), { code: 'not-found' });
  await selectAtlasCatalogVoice.run(request);
  assert.equal(integration.speech_voice.provider_voice_id, 'providerKey');
  grant.enabled = false;
  await assert.rejects(synthesizeChatAnswerSpeech.run({ ...request, data: { atlasId: 'test', text: 'Test', mode: 'full' } }), { code: 'failed-precondition' });
  await assert.rejects(synthesizeChatAnswerSpeech.run({ ...request, data: { atlasId: 'test', text: 'Test', mode: 'voice-preview', narratorVoiceId: 'licensed-guide' } }), { code: 'permission-denied' });
  assert.equal(fetch.mock.callCount(), 1);
});

test('voice creation checks consent and speakers before sending the original file for voice creation', async t => {
  const { db, storage } = require('../lib/firebase');
  const { createPersonalNarratorVoice } = require('../lib/index');
  const voice = { owner_user_id: 'owner', provider_voice_id: 'existing', status: 'ready', name: 'Test' };
  const docs = {
    'users/owner': {},
    'user_narrator_voices/owner': { voice_count: 1, default_voice_id: 'demo' },
    'user_narrator_voices/owner/voices/demo': voice,
  };
  const snapshot = ref => ({ id: ref.id, ref, exists: !!docs[ref.path], data: () => docs[ref.path] });
  t.mock.method(db, 'getAll', async (...refs) => refs.map(snapshot));
  t.mock.method(Object.getPrototypeOf(db.collection('users')), 'get', async () => ({
    empty: false, docs: [snapshot(db.doc('user_narrator_voices/owner/voices/demo'))],
  }));
  t.mock.method(db, 'runTransaction', async fn => fn({
    get: async ref => snapshot(ref),
    set: (ref, data) => Object.assign(docs[ref.path], data),
  }));
  const removed = t.mock.fn(async () => {});
  t.mock.method(storage, 'bucket', () => ({
    file: () => ({
      exists: async () => [true],
      getMetadata: async () => [{ contentType: 'audio/webm', size: 6 }],
      download: async () => [Buffer.from('sample')],
      delete: removed,
    }),
    deleteFiles: async () => {},
  }));
  const requests = [];
  const fetch = t.mock.method(globalThis, 'fetch', async (url, options) => {
    const { body } = options;
    requests.push(new URL(url).pathname);
    if (url.endsWith('/speech-to-text')) return speakers('a','a','a','b','b','b')(url, options);
    assert.equal(await body.get('files').text(), 'sample');
    assert.equal(body.get('remove_background_noise'), 'false');
    return Response.json({ voice_id: 'existing' });
  });
  const data = {
    name: 'Test', voiceId: 'demo', operation: 'replace',
    sampleStoragePath: 'users/owner/voice-samples/demo/new.webm', sampleDurationSeconds: 60,
    checkSpeakers: true, removeBackgroundNoise: false,
  };
  const create = () => createPersonalNarratorVoice.run({ auth: { uid: 'owner' }, data });
  await assert.rejects(create(), { code: 'failed-precondition' });
  assert.equal(fetch.mock.callCount(), 0);
  Object.assign(data, { consentConfirmed: true, ownVoiceConfirmed: true });
  await assert.rejects(create(), { code: 'failed-precondition' });
  assert.deepEqual(requests, ['/v1/speech-to-text']);
  assert.equal(removed.mock.callCount(), 1);
  data.checkSpeakers = false;
  const created = await create();
  assert.equal(created.voice.id, 'demo');
  assert.equal(removed.mock.callCount(), 1);
  assert.deepEqual(requests, ['/v1/speech-to-text', '/v1/voices/add']);
});
