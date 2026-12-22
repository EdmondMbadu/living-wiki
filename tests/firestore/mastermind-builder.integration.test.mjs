import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { initializeTestEnvironment, assertFails } from '@firebase/rules-unit-testing';
import { getDoc, doc, updateDoc, serverTimestamp } from 'firebase/firestore';
const require = createRequire(new URL('../../functions/package.json', import.meta.url));
process.env.GCLOUD_PROJECT = 'demo-living-wiki';
if (!process.env.FIRESTORE_EMULATOR_HOST) throw Error('Use the Firestore emulator');
const { db, storage } = require('./lib/firebase');
const { placementSoul } = require('./lib/board-soul-runtime');
const { builderCommand, workTask } = require('./lib/mastermind-builder');
const { catalog } = require('./lib/mastermind-builder-model');
const { withGeneratedAvatar, useMastermindModel } = require('./lib/mastermind-vertex');
const { loadTalkingCardAtlas } = require('./lib/talking-card-access');
let env;
const uid = 'creator-test';
const voices = async () => catalog.map((v) => v.id);
const put = async (id, index, name, character) => ({
  path: 'private/' + id + '/' + index,
  bytes: 128,
  character,
});
const call = (action, fields = {}, user = uid) => builderCommand(user, { action, ...fields }, voices, put);
const generate = async (j, { index, stage }) => {
  const name = j.plan.people[index].name;
  return stage === 'portrait'
    ? 'https://example.org/' + j.id + '/' + index + '.jpg'
    : put(j.id, index, name, {
        bio: 'AI portrayal of ' + name,
        opening: 'Hello, my name is ' + name,
        soul: 'Approach history from the distinctive viewpoint of ' + name + '. Ask brief, clear questions.',
        narration: 'This is my life in my own words.',
        starters: ['Why?', 'How?', 'When?'],
        topics: ['history'],
        aliases: ['alias ' + index],
        sources: [],
        facts: [
          'An event from the life of ' + name,
          'A decision.',
          'A challenge.',
          'An idea.',
          'A contribution.',
        ],
      });
};
const draft = (id) => db.doc('mastermind_builds/' + id);
const run = async (id, gen = generate) => {
  for (let n = 0; n < 60; n++) {
    const j = (await draft(id).get()).data();
    if (j.state !== 'working') return (await call('status', { id })).job;
    await workTask(j.task, id, gen);
  }
  throw Error('Worker loop');
};
before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-living-wiki',
    firestore: { rules: await readFile('firestore.rules', 'utf8') },
  });
  await db
    .doc('users/' + uid)
    .set({ pricingPlan: 'creator', subscriptionStatus: 'active', displayName: 'Local Test' });
  await db.doc('users/another-creator').set({ role: 'admin' });
});
after(async () => {
  await env.cleanup();
});
test('server gates creation and keeps jobs and model markers private', async () => {
  await assert.rejects(call('plan', { prompt: '10 founding fathers' }, 'free'), /plan/);
  assert.ok((await call('plan', { prompt: 'all the founding fathers' })).choices);
  const client = env.authenticatedContext(uid).firestore();
  for (const c of [
    'mastermind_builds',
    'mastermind_generated',
    'mastermind_build_tasks',
    'mastermind_usage',
  ]) {
    await assertFails(getDoc(doc(client, c, 'example')));
  }
});
test('interruptions, stale events, partial failures, private edits, atomic publication and board access', async () => {
  const { plan } = await call('plan', { prompt: 'generate 3 founding faters', mode: 'advisory' });
  plan.host = 1;
  const start = { plan, nonce: 'private-idempotent-sample-001', boardSoul: 'Respect independent thinking' };
  const [{ job }, { job: second }] = await Promise.all([call('start', start), call('start', start)]);
  const { id } = job;
  assert.equal(id, second.id);
  assert.equal(job.rows.length, 3);
  assert.doesNotMatch(JSON.stringify(job), /Respect independent thinking/);
  const [summary] = (await call('list')).jobs;
  assert.equal(summary.id, id);
  assert.equal(summary.written + summary.portraits, 0);
  assert.equal(summary.state, 'working');
  assert.deepEqual((await call('list', {}, 'another-creator')).jobs, []);
  await assert.rejects(call('status', { id }, 'another-creator'), /could not be found/);
  await assert.rejects(call('finish', { id, revision: 1 }), /completed/);
  const task = (await draft(id).get()).get('task');
  const paused = (await call('pause', { id, revision: 1 })).job;
  assert.equal(paused.state, 'paused');
  assert.equal((await call('list')).jobs[0].state, 'paused');
  await workTask(task, id, () => assert.fail('stale task should not run'));
  await call('resume', { id, revision: paused.revision });
  const seen = [];
  const interrupted = await run(id, async (j, u) => {
    seen.push(u.stage + '-' + u.index);
    if (u.stage === 'portrait' && u.index === 1) throw Error('outage');
    return generate(j, u);
  });
  assert.equal(interrupted.state, 'attention');
  const [failed] = (await call('list')).jobs;
  assert.deepEqual([failed.written, failed.portraits, failed.ready, failed.failed], [3, 2, 2, 1]);
  assert.deepEqual(Object.keys(failed).sort(), ['count','failed','id','portraits','ready','state','title','updated','written']);
  assert.equal(interrupted.rows[1].written, true);
  assert.equal(interrupted.rows[1].image, '');
  assert.equal((await db.doc('boards/' + id).get()).exists, false);
  const { character } = await call('read', { id, index: 0 });
  character.opening = 'A manual introduction';
  character.soul += ' Always ask what problem the visitor wants to solve.';
  const edited = (
    await call('edit', { id, index: 0, revision: interrupted.revision, voiceId: catalog[3].id, character })
  ).job;
  await assert.rejects(call('retry', { id, revision: interrupted.revision }), /changed/);
  await call('retry', { id, revision: edited.revision });
  const ready = await run(id, async (j, u) => {
    seen.push(u.stage + '-' + u.index);
    return generate(j, u);
  });
  assert.equal(ready.state, 'ready');
  const [completed] = (await call('list')).jobs;
  assert.deepEqual([completed.state, completed.ready, completed.failed], ['ready', 3, 0]);
  assert.equal(seen.length, 7);
  assert.equal(seen.at(-1), 'portrait-1');
  await call('regenerate', { id, index: 0, stage: 'portrait', revision: ready.revision });
  const [replacing] = (await call('list')).jobs;
  assert.deepEqual([replacing.state, replacing.ready, replacing.written, replacing.portraits], ['working', 2, 3, 2]);
  const reviewed = await run(id, async (j, u) => {
    assert.deepEqual(u, { index: 0, stage: 'portrait' });
    return 'https://example.org/new.jpg';
  });
  await Promise.all([
    call('finish', { id, revision: reviewed.revision }),
    call('finish', { id, revision: reviewed.revision }),
  ]);
  const board = (await db.doc('boards/' + id).get()).data();
  assert.equal(board.visibility, 'private');
  assert.equal(board.mastermind.hostCardId, board.cards[1].id);
  const first = board.cards[0];
  assert.equal(first.imageUrl, 'https://example.org/new.jpg');
  assert.equal(first.conversation.openingMessage, 'A manual introduction');
  const atlasId = first.conversation.atlasId;
  const context = { boardId: id, cardId: first.id };
  assert.doesNotMatch(JSON.stringify(board), /Respect independent thinking/);
  assert.equal((await draft(id).get()).get('boardSoul'), undefined);
  assert.match(await placementSoul(context, uid, atlasId), /Respect independent thinking/);
  const avatar = await loadTalkingCardAtlas(atlasId, uid, context);
  assert.doesNotMatch(avatar.persona_prompt, /Respect independent thinking/);
  assert.match(avatar.persona_prompt, /what problem the visitor wants/);
  assert.equal(avatar.is_public, false);
  await assert.rejects(loadTalkingCardAtlas(atlasId, null, context));
  assert.equal((await db.doc('documents/' + atlasId).get()).get('status'), 'indexed');
  assert.equal(
    (await db.doc('atlas_integrations/' + atlasId).get()).get('speech_voice.catalog_voice_id'),
    first.narratorVoiceId,
  );
  assert.equal(first.narratorVoiceId, catalog[3].id);
  const owner = env.authenticatedContext(uid).firestore();
  await updateDoc(doc(owner, 'boards', id), { title: 'Updated title', server_updated_at: serverTimestamp() });
  await updateDoc(doc(owner, 'boards', id), { visibility: 'unlisted', server_updated_at: serverTimestamp() });
  assert.ok(await loadTalkingCardAtlas(atlasId, null, context));
  await assert.rejects(loadTalkingCardAtlas(atlasId, null, { boardId: id, cardId: 'absent' }));
  assert.equal((await call('list')).jobs.length, 0);
  await assert.rejects(withGeneratedAvatar(atlasId, async () => true, 'answers', 'wrong'));
  assert.deepEqual(
    await Promise.all([
      withGeneratedAvatar(atlasId, async () => useMastermindModel()),
      withGeneratedAvatar('ordinary', async () => useMastermindModel()),
    ]),
    [true, false],
  );
});
test('a full signers group saves all 56 avatars, survives a lost lease and respects the daily cap', async () => {
  const { plan } = await call('plan', { prompt: 'All the signers of the Declaration' });
  const {
    job: { id },
  } = await call('start', { plan, nonce: 'sample-complete-set-0001' });
  const old = (await draft(id).get()).get('task');
  await draft(id).update({ lease: 1, updated: 1 });
  await call('status', { id });
  await workTask(old, id, () => assert.fail('lost lease'));
  const ready = await run(id);
  assert.equal(ready.state, 'ready');
  await call('finish', { id, revision: ready.revision });
  const cards = (await db.doc('boards/' + id).get()).get('cards');
  assert.equal(new Set(cards.map((c) => c.conversation.atlasId)).size, 56);
  const saved = await db.getAll(...cards.map((c) => db.doc('atlases/' + c.conversation.atlasId)));
  assert.equal(saved.filter((d) => d.exists).length, 56);
  // Pick an early member after writing more profiles than the old 40-topic window.
  const { runAtlasQuery } = require('./lib/pipeline');
  const gemini = require('./lib/gemini');
  const original = gemini.answerQuestion;
  const atlasId = cards[0].conversation.atlasId;
  try {
    gemini.answerQuestion = async ({ entries, personaPrompt }) => {
      assert.ok(entries.length > 0 && entries.every(e => e.id.startsWith(atlasId + '_')));
      assert.ok(personaPrompt.includes(cards[0].title));
      return { answer: 'A grounded answer.', cited_entry_ids: [entries[0].id], knowledge_gap: false };
    };
    const result = await runAtlasQuery({ userId: uid, atlasId, question: 'Tell me about your life.', answerMode: 'wiki' });
    assert.equal(result.answer, 'A grounded answer.');
    assert.equal(result.citedPassages.length, 1);
  } finally {
    gemini.answerQuestion = original;
  }
  await assert.rejects(call('start', { plan, nonce: 'sample-complete-set-0002' }), /limit|daily/);
});
test('deleting a draft prevents delayed events from producing a board', async () => {
  const { plan } = await call('plan', { prompt: 'generate 10 founders', scope: 'ten' });
  const {
    job: { id, revision },
  } = await call('start', { plan, nonce: 'cancel-draft-0001' });
  const task = (await draft(id).get()).get('task');
  const old = storage.bucket;
  storage.bucket = () => ({ deleteFiles: async () => {} });
  try {
    await call('cancel', { id, revision });
  } finally {
    storage.bucket = old;
  }
  await workTask(task, id, () => assert.fail('cancelled'));
  assert.equal((await db.doc('boards/' + id).get()).exists, false);
  assert.equal((await call('list')).jobs.length, 0);
});
test('pausing an in-flight batch preserves its results and does not duplicate generation', async () => {
  const { plan } = await call('plan', { prompt: '3 Founding Fathers' });
  const { job } = await call('start', { plan, nonce: 'pause-in-flight-0001' });
  const { id, revision } = job;
  let release, started;
  const waiting = new Promise(resolve => { release = resolve; });
  const claimed = new Promise(resolve => { started = resolve; });
  const pending = workTask((await draft(id).get()).get('task'), id, async (view, unit) => {
    started();
    await waiting;
    return generate(view, unit);
  });
  await claimed;
  const paused = (await call('pause', {id,revision})).job;
  release();
  await pending;
  const stopped = (await call('status', {id})).job;
  assert.equal(stopped.state,'paused');
  assert.ok(stopped.rows[0].image && stopped.rows[0].written);
  await call('resume',{id,revision:paused.revision});
  let count = 0;
  const ready = await run(id, async (view, unit) => {
    count++;
    return generate(view, unit);
  });
  assert.equal(ready.state,'ready');
  assert.equal(count,3);
});
