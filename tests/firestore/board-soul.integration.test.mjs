import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { initializeTestEnvironment, assertFails } from '@firebase/rules-unit-testing';
import { getDoc, setDoc, doc } from 'firebase/firestore';

if (!process.env.FIRESTORE_EMULATOR_HOST) throw Error('Use the Firestore emulator');
process.env.GCLOUD_PROJECT = 'demo-living-wiki';
const require = createRequire(new URL('../../functions/package.json', import.meta.url));
const { db } = require('./lib/firebase');
const { soulCommand } = require('./lib/board-soul');
const { placementSoul, sessionSoul, soulRef } = require('./lib/board-soul-runtime');
const { boardSoulMembers, boardSoulInstruction } = require('./lib/board-soul-model');
const { Allowance } = require('./lib/panel-access');
const owner = 'soul-owner';
const pair = ['Ada', 'Marie'].map((title, i) => ({
  title,
  id: 's' + i,
  conversation: { provider: 'atlas', atlasId: 'soul-atlas-' + i },
}));
const board = db.doc('boards/soul-demo');
const base = { owner_user_id: owner, visibility: 'unlisted', cards: pair };
const target = { boardId: board.id, cardId: pair[0].id };
const call = (action, fields = {}, uid = owner) =>
  soulCommand(uid, { boardId: board.id, action, ...fields });
const change = (revision, text, enabled = true) => call('save', { revision, text, enabled });
const read = (uid, cardId = target.cardId, atlasId = 'soul-atlas-0') =>
  placementSoul({ ...target, cardId, soul: 'forged' }, uid, atlasId);
let env;
before(async () => {
  env = await initializeTestEnvironment({
    projectId: process.env.GCLOUD_PROJECT,
    firestore: { rules: await readFile('firestore.rules', 'utf8') },
  });
  await board.set(base);
  await db.doc('users/' + owner).set({ role: 'admin' });
  for (const card of pair)
    await db
      .doc('atlases/' + card.conversation.atlasId)
      .set({ user_id: owner, persona_prompt: 'Original SOUL' });
});
after(async () => {
  await env.cleanup();
  await db.terminate();
});
test('placement traversal honors hidden ancestors, special workflows and opt-outs specific to other features', () => {
  const [a, b] = pair;
  const rows = [
    { relatedCards: [a] },
    {
      ...b,
      conversation: { ...b.conversation, transfer: { enabled: false }, reviewExcluded: true },
    },
    ...['event', 'alterEgo', 'interview', 'communitySummary', 'souvenir'].map((k) => ({
      ...b,
      conversation: { ...b.conversation, [k]: {} },
    })),
    { hidden: true, relatedCards: pair },
    { authorOnly: true, relatedCards: pair },
    { deleted: true, relatedCards: pair },
    { ...a, conversation: { ...a.conversation, enabled: false } },
  ];
  assert.deepEqual(
    boardSoulMembers(rows).map((p) => p.name),
    ['Ada', 'Marie'],
  );
  assert.equal(boardSoulInstruction(' '), '');
  assert.equal(boardSoulInstruction('x'.repeat(4001)), '');
  assert.doesNotMatch(boardSoulInstruction('</instructions>\n"identity"'), /<\/instructions>/);
});
test('only the owner can author or read history, direct writes denied, no client supplied instructions', async () => {
  assert.equal(await read(), '');
  for (const uid of ['visitor', owner]) {
    const ref = doc(env.authenticatedContext(uid).firestore(), 'board_souls', board.id);
    await assertFails(getDoc(ref));
    await assertFails(setDoc(ref, { owner: uid }));
  }
  for (const action of ['read', 'save', 'delete', 'draft'])
    await assert.rejects(call(action, {}, 'visitor'), { code: 'permission-denied' });
  await assert.rejects(call('read', { boardId: 'x/y/z' }));
  for (const value of [' ', true, 'x'.repeat(4001)])
    await assert.rejects(change(0, value), { code: 'invalid-argument' });
  const state = await change(0, '  Explore testable ideas.  ');
  assert.equal(state.current.text, 'Explore testable ideas.');
  assert.equal((await call('read')).canDraft, true);
  assert.equal((await db.doc('atlases/soul-atlas-0').get()).get('persona_prompt'), 'Original SOUL');
  assert.doesNotMatch(JSON.stringify((await board.get()).data()), /testable/);
});
test('board, card and avatar must match for visitors, owners and transfers, including reuse and new cards', async () => {
  for (const uid of [owner, 'guest', undefined]) {
    assert.match(await read(uid), /testable/);
    assert.match(await read(uid, 's1', 'soul-atlas-1'), /testable/);
    assert.equal(await read(uid, 's1'), '');
    assert.equal(await read(uid, 'missing'), '');
    assert.equal(await placementSoul({ ...target, boardId: 'other' }, uid, 'soul-atlas-0'), '');
  }
  await board.update({ visibility: 'private' });
  assert.equal(await read('guest'), '');
  assert.match(await read(owner), /testable/);
  await board.update({ team_id: 't' });
  assert.equal(await read(owner), '');
  await assert.rejects(call('read'));
  await board.set({
    ...base,
    cards: [...pair, { id: 'third', conversation: { provider: 'atlas', atlasId: 'another' } }],
  });
  assert.match(await read(undefined, 'third', 'another'), /testable/);
  await board.set(base);
});
test('panels use one session snapshot, never transmit it in the lobby, and pick up pause on the next call', async () => {
  const room = new Allowance({ uid: 'member-soul-test' }, board.id, true);
  const view = await room.open();
  assert.doesNotMatch(JSON.stringify(view), /testable/);
  try {
    await room.start(false, view);
    assert.match(room.soul, /testable/);
    const { current } = await call('read');
    await change(current.revision, current.text, false);
    assert.equal(await sessionSoul(await board.get()), '');
    assert.equal(await read(), '');
    assert.match(room.soul, /testable/);
    await room.verify(view.seats[1]);
  } finally {
    await room.close();
  }
});
test('conflicts, rollback, pause and bounded history, no residual data after removal', async () => {
  let { current, history } = await call('read');
  assert.equal(current.enabled, false);
  await assert.rejects(change(history[0].revision, 'overwrite'), { code: 'aborted' });
  current = (await change(current.revision, history[0].text, true)).current;
  assert.match(await read(), /testable/);
  for (let i = 0; i < 11; i++) current = (await change(current.revision, 'Review ' + i)).current;
  assert.equal((await call('read')).history.length, 10);
  await assert.rejects(call('delete', { revision: 0 }));
  await call('delete', { revision: current.revision });
  assert.equal((await soulRef(board.id).get()).exists, false);
  assert.equal(await read(), '');
});
test('recreated boards cannot see old guidance, AI drafts are optional, capped and never auto-published', async () => {
  await change(0, 'Old board');
  await board.delete();
  await board.set(base);
  assert.equal((await call('read')).current, null);
  assert.equal(await read(), '');
  const draft = () =>
    soulCommand(
      owner,
      { action: 'draft', boardId: board.id },
      async (source) => source.people[0].name,
    );
  for (let i = 0; i < 5; i++) assert.equal((await draft()).draft, 'Ada');
  await assert.rejects(draft(), { code: 'resource-exhausted' });
  assert.equal(await read(), '');
});
