import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

if (!process.env.FIRESTORE_EMULATOR_HOST) throw Error('Use the Firestore emulator');
process.env.GCLOUD_PROJECT = 'demo-living-wiki';
const require = createRequire(new URL('../../functions/package.json', import.meta.url));
const { db } = require('./lib/firebase');
const { talkingCardOpening, openingContext } = require('./lib/live-opening');
const { searchOpeningCities } = require('./lib/live-opening-data');
const { placementSoul, soulRef } = require('./lib/board-soul-runtime');
const { publicTeamCard } = require('./lib/team-model');
const target = { boardId: 'live-test-board', cardId: 'live-card', atlasId: 'live-host' };
const auth = { uid: 'live-user', token: { firebase: { sign_in_provider: 'password' } } };
const run = (data, identity) => talkingCardOpening.run({ data, auth: identity });
const board = db.doc('boards/' + target.boardId);
const atlas = db.doc('atlases/' + target.atlasId);
const city = searchOpeningCities('Philly')[0];
const cache = db.doc('talking_card_weather/' + city.id);
const budget = db.doc('talking_card_weather/_requests');
const live = {
  template: 'Private template {{temperature}} {{local_time}}',
  city: { ...city, name: 'fake location' },
  unit: 'F',
  context: true,
};
const card = {
  id: target.cardId,
  title: 'Franklin',
  conversation: {
    provider: 'atlas',
    atlasId: target.atlasId,
    openingMessage: 'Hello.',
    liveOpening: live,
  },
};
const base = {
  cards: [{ id: 'parent', relatedCards: [card] }],
  owner_user_id: auth.uid,
  visibility: 'unlisted',
};
const configure = (changes) =>
  board.set({
    ...base,
    cards: [
      { ...card, conversation: { ...card.conversation, liveOpening: { ...live, ...changes } } },
    ],
  });
before(async () => {
  await cache.delete();
  await budget.delete();
  await board.delete();
  await board.set(base);
  await atlas.set({ user_id: auth.uid, persona_prompt: 'secret' });
});
after(async () => {
  await Promise.all([
    cache.delete(),
    budget.delete(),
    board.delete(),
    atlas.delete(),
    soulRef(board.id).delete(),
  ]);
  await db.terminate();
});

test('search and previews are editor-only and accept catalog locations only', async () => {
  for (const identity of [
    undefined,
    { uid: 'guest', token: { firebase: { sign_in_provider: 'anonymous' } } },
  ]) {
    await assert.rejects(run({ action: 'cities', query: 'Philly' }, identity), {
      code: 'unauthenticated',
    });
    await assert.rejects(run({ action: 'preview', cityId: city.id }, identity), {
      code: 'unauthenticated',
    });
  }
  const { cities } = await run({ action: 'cities', query: 'Philly' }, auth);
  assert.deepEqual(cities[0], city);
  await assert.rejects(run({ action: 'preview', cityId: 'untrusted', weather: true }, auth), {
    code: 'invalid-argument',
  });
  await assert.rejects(run({ ...target, cardId: '../x' }), { code: 'invalid-argument' });
  await assert.rejects(run({ ...target, atlasId: 'different' }), { code: 'not-found' });
});
test('one forecast serves concurrent visits, previews and verified card context, including nested cards', async (t) => {
  const modified = new Date(Date.now() - 3600000).toUTCString();
  const request = t.mock.method(globalThis, 'fetch', async (url, opts) => {
    if (opts.headers['If-Modified-Since']) return new Response(null, { status: 304 });
    assert.equal(url.hostname, 'api.met.no');
    assert.match(opts.headers['User-Agent'], /LivingWiki/);
    assert.deepEqual([...url.searchParams.keys()], ['lat', 'lon']);
    const at = Math.floor(Date.now() / 3600000) * 3600000;
    return Response.json(
      {
        properties: {
          timeseries: [0, 1].map((i) => ({
            time: new Date(at + i * 3600000).toISOString(),
            data: {
              instant: { details: { air_temperature: 10, relative_humidity: 74 } },
              next_1_hours: { summary: { symbol_code: 'cloudy' } },
            },
          })),
        },
      },
      { headers: { expires: new Date(at + 7200000).toUTCString(), 'last-modified': modified } },
    );
  });
  const [first, second, preview] = await Promise.all([
    run({ ...target, cityId: 'wrong', unit: 'C', template: 'unsafe', language: 'en' }),
    run(target),
    run({ action: 'preview', cityId: city.id, unit: 'C', weather: true }, auth),
  ]);
  assert.equal(first.values.temperature, '50 degrees Fahrenheit');
  assert.equal(second.values.weather_conditions, 'cloudy');
  assert.equal(first.values.city, 'Philadelphia');
  assert.equal(preview.values.temperature, '10 degrees Celsius');
  assert.doesNotMatch(JSON.stringify(first), /unsafe|template|secret|fake location/);
  const context = await placementSoul(
    { ...target, liveOpening: { name: 'spoof' } },
    undefined,
    target.atlasId,
    openingContext,
  );
  assert.match(context, /Philadelphia/);
  assert.match(context, /50 degrees Fahrenheit/);
  assert.doesNotMatch(context, /spoof|template|fake location/);
  assert.equal(request.mock.callCount(), 1);
  const stored = (await cache.get()).data();
  assert.ok(stored.expires >= Date.now() + 3500000);
  assert.doesNotMatch(JSON.stringify(stored), /live-user|live-card|template/);
  await cache.update({ expires: 0 });
  assert.equal((await run(target)).values.temperature, first.values.temperature);
  assert.equal(request.mock.calls[1].arguments[1].headers['If-Modified-Since'], modified);
  assert.ok((await cache.get()).get('expires') > Date.now());
  assert.equal((await cache.get()).get('loadingUntil'), undefined);
  await budget.set({ starts: Array(16).fill(Date.now()) });
  await cache.delete();
  assert.equal((await run(target)).values.temperature, undefined);
  assert.equal(request.mock.callCount(), 2);
  await budget.delete();
  const projected = publicTeamCard({
    ...card,
    conversation: { ...card.conversation, liveOpening: { ...live, secret: 'redacted' } },
  });
  assert.deepEqual(projected.conversation.liveOpening, live);
});
test('visibility and avatar permissions still apply to time-only cards, with no forecast even if requested', async (t) => {
  const request = t.mock.method(globalThis, 'fetch', async () => {
    throw Error('offline');
  });
  await cache.delete();
  await configure({ template: 'It is {{local_time}}', context: false });
  const now = await run({ ...target, weather: true });
  assert.ok(now.values.local_time);
  assert.equal(now.values.temperature, undefined);
  assert.equal(await placementSoul(target, undefined, target.atlasId, openingContext), '');
  assert.equal(request.mock.callCount(), 0);
  await board.update({ visibility: 'private' });
  await assert.rejects(run(target), { code: 'not-found' });
  assert.equal((await run(target, auth)).cityId, city.id);
  await board.set({ ...base, cards: [{ ...base.cards[0], authorOnly: true }] });
  await assert.rejects(run(target), { code: 'not-found' });
  await board.set(base);
  await atlas.update({ user_id: 'other' });
  await assert.rejects(run(target), { code: 'permission-denied' });
  await atlas.update({ user_id: auth.uid });
});
test('provider outage preserves the local time, avoids stale data and backs off', async (t) => {
  const request = t.mock.method(globalThis, 'fetch', async () => {
    throw Error('offline');
  });
  await cache.set({
    expires: 0,
    hours: [{ at: Date.now() - 7200000, celsius: 42, humidity: null, condition: 'fog' }],
  });
  for (let i = 0; i < 2; i++) {
    const facts = await run(target);
    assert.equal(facts.weatherAt, null);
    assert.equal(facts.values.temperature, undefined);
    assert.ok(facts.values.local_time);
    assert.ok(facts.values.sunset_time);
  }
  assert.equal(request.mock.callCount(), 1);
});
test('existing board instructions survive timeouts and failures in the optional lookup', async () => {
  const snapshot = await board.get();
  await soulRef(board.id).set({
    owner: auth.uid,
    created: snapshot.createTime,
    current: { enabled: true, text: 'Consider other perspectives.' },
  });
  for (const lookup of [
    async () => {
      throw Error('offline');
    },
    () => new Promise(() => {}),
  ]) {
    const result = await placementSoul(target, auth.uid, target.atlasId, lookup);
    assert.match(result, /Consider other perspectives/);
  }
});
