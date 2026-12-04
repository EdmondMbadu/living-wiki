const { test } = require('node:test');
const assert = require('node:assert/strict');
const { VoiceAvailability } = require('../lib/voice-availability');

test('missing voices expire after one minute and saves bypass a positive cache', async () => {
  let now = 0, calls = 0, missing = true;
  const availability = new VoiceAvailability(async () => {
    calls++;
    return missing ? Response.json({ detail: { code: 'voice_not_found' } }, { status: 400 }) : Response.json({});
  }, () => now);
  assert.equal(await availability.check('voice'), false);
  missing = false;
  now = 59_000;
  assert.equal(await availability.check('voice'), false);
  assert.equal(calls, 1);
  now = 60_000;
  assert.equal(await availability.check('voice'), true);
  missing = true;
  assert.equal(await availability.check('voice', true), false);
  assert.equal(calls, 3);
});

test('provider outages and timeouts are retryable, not cached as missing voices', async () => {
  for (const failure of [
    () => Response.json({ detail: { code: 'quota_exceeded' } }, { status: 429 }),
    () => Response.json({}, { status: 503 }),
    () => { throw new Error('timeout'); },
  ]) {
    let failing = true;
    const availability = new VoiceAvailability(async () => failing ? failure() : Response.json({}));
    await assert.rejects(availability.check('voice'));
    failing = false;
    assert.equal(await availability.check('voice'), true);
  }
});

test('an existing account voice is verified without a shared-library lookup or activation', async () => {
  const calls = [];
  const availability = new VoiceAvailability(async (url, init) => {
    calls.push({ url, init });
    return Response.json({});
  });
  assert.equal(await availability.ensureCatalogVoice('existing', 'Adam'), 'existing');
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /\/v1\/voices\/existing$/);
});

test('a missing account voice is found by exact ID, activated, and verified before use', async () => {
  const calls = [];
  const availability = new VoiceAvailability(async (url, init) => {
    calls.push({ url, init });
    if (url.endsWith('/voices/shared-id')) return Response.json({ detail: { code: 'voice_not_found' } }, { status: 400 });
    if (url.includes('/shared-voices')) {
      const page = new URL(url).searchParams.get('page');
      return page === '0'
        ? Response.json({ voices: [{ voice_id: 'wrong-id', name: 'Same name', public_owner_id: 'wrong-owner' }], has_more: true })
        : Response.json({ voices: [{ voice_id: 'shared-id', public_owner_id: 'right-owner' }], has_more: false });
    }
    if (url.includes('/voices/add/')) {
      assert.match(url, /\/right-owner\/shared-id$/);
      assert.equal(init.method, 'POST');
      assert.deepEqual(JSON.parse(init.body), { new_name: 'Jarnathan' });
      return Response.json({ voice_id: 'enabled-id' });
    }
    assert.match(url, /\/voices\/enabled-id$/);
    return Response.json({});
  });
  assert.equal(await availability.ensureCatalogVoice('shared-id', 'Jarnathan'), 'enabled-id');
  assert.equal(calls.length, 5);
});

test('a voice genuinely absent from the shared library is never replaced with a similar speaker', async () => {
  let posts = 0;
  const availability = new VoiceAvailability(async (url, init) => {
    if (init?.method === 'POST') posts++;
    return url.includes('/shared-voices')
      ? Response.json({ voices: [{ voice_id: 'different', name: 'Jarnathan', public_owner_id: 'other' }], has_more: false })
      : Response.json({ detail: { code: 'voice_not_found' } }, { status: 400 });
  });
  assert.equal(await availability.ensureCatalogVoice('removed', 'Jarnathan'), null);
  assert.equal(posts, 0);
});

test('activation failures and voices still missing after activation cannot be saved', async () => {
  for (const activated of [false, true]) {
    const availability = new VoiceAvailability(async (url) => {
      if (url.includes('/shared-voices')) return Response.json({ voices: [{ voice_id: 'shared', public_owner_id: 'owner' }], has_more: false });
      if (url.includes('/voices/add/')) return activated
        ? Response.json({ voice_id: 'shared' })
        : Response.json({ detail: { status: 'voice_limit_reached' } }, { status: 400 });
      return Response.json({ detail: { code: 'voice_not_found' } }, { status: 400 });
    });
    await assert.rejects(availability.ensureCatalogVoice('shared', 'Voice'));
  }
});

test('shared-library outages and incomplete searches stay retryable', async () => {
  for (const result of [
    () => Response.json({}, { status: 503 }),
    () => Response.json({}),
    () => Response.json({ voices: [], has_more: true }),
  ]) {
    const availability = new VoiceAvailability(async (url) => url.includes('/shared-voices')
      ? result() : Response.json({}, { status: 404 }));
    await assert.rejects(availability.ensureCatalogVoice('voice', 'Voice'));
  }
});

// The catalog response must not be reduced to the account's current collection.
// Run the real callable with its auth branch; no credentials or network are needed.
test('all 200 catalog entries, including Jarnathan, remain selectable candidates', async () => {
  process.env.GCLOUD_PROJECT = 'living-atlas-7622a';
  process.env.FIREBASE_CONFIG = JSON.stringify({ projectId: 'living-atlas-7622a', storageBucket: 'living-atlas-7622a.firebasestorage.app' });
  const { getAvailableAtlasCatalogVoices } = require('../lib/index');
  const catalog = await getAvailableAtlasCatalogVoices.run({ auth: { uid: 'catalog-test-user' } });
  assert.equal(catalog.voiceIds.length, 200);
  assert.equal(new Set(catalog.voiceIds).size, 200);
  assert.ok(catalog.voiceIds.includes('shared-c6SfcYrb2t09NHXiT80T'));
  assert.ok(catalog.voiceIds.includes('confident-narrator'));
  await assert.rejects(getAvailableAtlasCatalogVoices.run({}), { code: 'unauthenticated' });
});
