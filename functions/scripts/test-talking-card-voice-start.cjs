const { test } = require('node:test');
const assert = require('node:assert/strict');

// Local stubs only, including both provider endpoints.
Object.assign(process.env, {
  GCLOUD_PROJECT: 'demo-voice-entry',
  FIRESTORE_EMULATOR_HOST: '127.0.0.1:1',
  FIREBASE_CONFIG: JSON.stringify({ projectId: 'demo-voice-entry', storageBucket: 'demo-voice-entry.appspot.com' }),
  ELEVENLABS_API_KEY: 'mock',
  ELEVENLABS_AGENT_ID: 'agent_mock',
  ELEVENLABS_TTS_VOICE_OVERRIDES_ENABLED: 'true',
});
const { db } = require('../lib/firebase');
const { createElevenLabsVoiceSession } = require('../lib/index');

function setup(t) {
  const board = {
    visibility: 'unlisted', owner_user_id: 'creator',
    cards: [{ id: 'speaker', conversation: { provider: 'atlas', atlasId: 'guide' } }],
  };
  const docs = {
    'boards/exhibit': board,
    'atlases/guide': { name: 'Guide', user_id: 'creator', is_public: false },
    'atlas_integrations/guide': { speech_voice: { source: 'catalog', provider_voice_id: 'guideVoice' } },
  };
  const reads = [];
  const requests = [];
  t.mock.method(require('../lib/board-memory'), 'tryBoardMemory', async () => null);
  t.mock.method(require('../lib/board-soul-runtime'), 'placementSoul', async () => '');
  t.mock.method(db, 'getAll', async (...refs) => {
    reads.push(refs.map(ref => ref.path));
    if (refs[0].path === 'voice_credit_settings/policy' && !requests.length) {
      // A slow initial policy read should overlap the other independent checks.
      await new Promise(resolve => setImmediate(resolve));
      assert.ok(reads.flat().includes('atlases/guide'));
      assert.ok(reads.flat().includes('team_boards/exhibit'));
      assert.deepEqual(requests, []);
    }
    return refs.map(ref => ({
      id: ref.id, ref, exists: !!docs[ref.path], data: () => docs[ref.path],
    }));
  });
  t.mock.method(globalThis, 'fetch', async url => {
    const path = new URL(url).pathname;
    requests.push(path);
    if (path === '/v1/voices/guideVoice') return Response.json({});
    if (path === '/v1/convai/conversation/get-signed-url') return Response.json({ signed_url: 'wss://example.invalid' });
    throw new Error('Unexpected provider request');
  });
  const start = () => createElevenLabsVoiceSession.run({
    data: {
      anonymousVisitorId: 'guest-123456789', boardId: 'exhibit', cardId: 'speaker', atlasId: 'guide',
      experience: 'talking-card', voiceLanguageCode: 'en', connectionType: 'websocket',
    },
    rawRequest: { headers: { 'user-agent': 'HeadlessChrome' } },
  });
  return { start, board, reads, requests };
}

test('voice entry reuses the initial placement, verifies its saved voice and rechecks policy', async t => {
  const { start, reads, requests } = setup(t);
  const result = await start();
  assert.equal(result.voiceId, 'guideVoice');
  assert.equal(result.dynamicVariables.atlas_name, 'Guide');
  assert.deepEqual(requests, ['/v1/voices/guideVoice', '/v1/convai/conversation/get-signed-url']);
  assert.equal(reads.flat().filter(path => path === 'voice_credit_settings/policy').length, 2);
  // Team binding is batched separately. Keep the fresh analytics access check.
  assert.equal(reads.filter(batch => batch.length === 1 && batch[0] === 'boards/exhibit').length, 2);
});

test('a previous success cannot authorize a revoked or restricted placement', async t => {
  const { start, board, requests } = setup(t);
  await start();
  requests.length = 0;
  board.visibility = 'private';
  await assert.rejects(start(), { code: 'permission-denied' });
  board.visibility = 'public';
  board.cards[0].conversation.interview = {};
  await assert.rejects(start(), { code: 'failed-precondition' });
  assert.deepEqual(requests, []);
});
