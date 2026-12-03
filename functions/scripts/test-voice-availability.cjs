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

test('available choices include every page and exclude missing and non-catalog voices', async () => {
  let calls = 0;
  const availability = new VoiceAvailability(async (url) => {
    const query = new URL(url).searchParams;
    assert.deepEqual(query.getAll('voice_ids'), ['male', 'female', 'missing']);
    calls++;
    return query.has('next_page_token')
      ? Response.json({ voices: [{ voice_id: 'female' }, { voice_id: 'private' }], has_more: false })
      : Response.json({ voices: [{ voice_id: 'male' }], has_more: true, next_page_token: 'page2' });
  });
  assert.deepEqual([...await availability.availableIds(['male', 'female', 'missing'])], ['male', 'female']);
  assert.equal(calls, 2);
});

test('a failed or incomplete voice list never produces a partial list of available choices', async () => {
  for (const response of [
    Response.json({}, { status: 503 }),
    Response.json({ voices: [{ voice_id: 'male' }], has_more: true }),
    Response.json({}),
  ]) {
    const availability = new VoiceAvailability(async () => response);
    await assert.rejects(availability.availableIds(['male']));
  }
});
