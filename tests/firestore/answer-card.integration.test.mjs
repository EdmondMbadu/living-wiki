import assert from 'node:assert/strict';
import { before, after, test } from 'node:test';
import { createRequire } from 'node:module';
const require = createRequire(new URL('../../functions/package.json', import.meta.url));
process.env.GCLOUD_PROJECT = 'demo-living-wiki';
const { db } = require('./lib/firebase');
const { getAnswerCard } = require('./lib/index');
const { handleAnswerCardShare } = require('./lib/answer-card-share');
const id = 'universal-recap-fixture';
before(async () => {
  assert.ok(process.env.FIRESTORE_EMULATOR_HOST, 'Emulator required');
  await db
    .doc(`answer_cards/${id}`)
    .set({
      atlas_name: 'Atlantic City, NJ',
      question: 'What can I discover?',
      answer_preview: 'There are places to explore.',
      key_facts: ['The boardwalk is a local landmark.'],
      did_you_know: [],
      mappable_locations: [],
      like_count: 3,
    });
});
after(async () => {
  await db.doc(`answer_cards/${id}`).delete();
});
test('old recap links and sparse records resolve with neutral defaults and their original subject', async () => {
  const { card } = await getAnswerCard.run({ data: { cardId: id } });
  assert.equal(card.id, id);
  assert.equal(card.atlasName, 'Atlantic City, NJ');
  assert.equal(card.likeCount, 3);
  assert.doesNotMatch(card.title + ' ' + card.subtitle, /Philly|Philadelphia/);
  assert.equal(card.answerPreview, 'There are places to explore.');
});
test('shared recap route keeps the exact full-card destination and neutral unknown-subject branding', async () => {
  const headers = {};
  let output = '';
  let status;
  const response = {
    status(code) {
      status = code;
      return this;
    },
    set(key, value) {
      headers[key] = value;
      return this;
    },
    send(body) {
      output = body;
      return this;
    },
  };
  await handleAnswerCardShare(
    { method: 'GET', originalUrl: `/share/answer-card/${id}?v=recap-v2` },
    response,
  );
  assert.equal(status, 200);
  assert.match(headers['Content-Type'], /text\/html/);
  assert.match(output, new RegExp(`/answer-card/${id}`));
  assert.match(output, /Atlantic City, NJ/);
  assert.doesNotMatch(output, /Philly|PHL|215/);
  await db.doc(`answer_cards/${id}`).update({ atlas_name: null });
  await handleAnswerCardShare(
    { method: 'HEAD', originalUrl: `/share/answer-card/${id}` },
    response,
  );
  assert.equal(status, 200);
  assert.equal(output, undefined);
});
