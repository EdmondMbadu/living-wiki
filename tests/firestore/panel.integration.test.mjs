import { test, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
if (!process.env.FIRESTORE_EMULATOR_HOST) throw Error('Use the Firestore emulator');
process.env.GCLOUD_PROJECT = 'demo-living-wiki';
process.env.ELEVENLABS_API_KEY = 'emulator-tests-only';
const require = createRequire(new URL('../../functions/package.json', import.meta.url));
const { db } = require('./lib/firebase');
const { Allowance, participants, boardData } = require('./lib/panel-access');
const { settleVoiceCreditSession } = require('./lib/voice-credits');
const board = db.doc('boards/test-panel');
const cards = ['Ada', 'Mark Twain', 'Hidden', 'Other'].map((title, i) => ({
  id: 'p' + i,
  title,
  authorOnly: i === 2,
  conversation: { provider: 'atlas', atlasId: 'test-panel-' + i },
}));
const actor = { uid: 'test-panel-visitor' };
const newRoom = (a = actor) => new Allowance(a, board.id, true);
const settings = db.doc('voice_credit_settings/policy');
const rooms = [];
beforeEach(async () => {
  await settings.set({ enabled: false });
  await board.set({
    owner_user_id: 'panel-owner',
    visibility: 'unlisted',
    cards,
    mastermind: { enabled: true, hostCardId: 'p1' },
  });
  for (let i = 0; i < 4; i++) {
    await db
      .doc('atlases/test-panel-' + i)
      .set({
        user_id: i === 3 ? 'outsider' : 'panel-owner',
        is_public: false,
        persona_prompt: 'never on the wire',
      });
    await db
      .doc('atlas_integrations/test-panel-' + i)
      .set({ speech_voice: { source: 'catalog', provider_voice_id: 'private-key' } });
  }
});
after(async () => {
  await settings.delete();
  await db.terminate();
});
test('owner, signed-in visitor and private or cross-owner placements', async () => {
  const room = newRoom();
  const view = await room.open();
  assert.deepEqual(
    view.seats.map((p) => p.name),
    ['Ada', 'Mark Twain'],
  );
  assert.equal(view.suggested, 'p1');
  assert.doesNotMatch(JSON.stringify(view), /private-key|never on the wire|Hidden/);
  await board.update({ visibility: 'private' });
  await assert.rejects(() => newRoom().open());
  assert.equal((await newRoom({ uid: 'panel-owner' }).open()).seats.length, 2);
  await board.update({ team_id: 'team' });
  await assert.rejects(() => newRoom({ uid: 'panel-owner' }).open());
});
test('one connection wins, active placement and access rechecked, release permits reconnect', async () => {
  const a = newRoom(),
    b = newRoom();
  const view = await a.open();
  await b.open();
  await a.start(false, view);
  try {
    await assert.rejects(() => b.start(false, view), /active panel/);
    await a.verify(view.seats[0]);
    await db.doc('atlases/test-panel-0').update({ disabled: true });
    await assert.rejects(() => a.verify(view.seats[0]));
    await board.update({ visibility: 'private' });
    await assert.rejects(() => a.heartbeat());
  } finally {
    await a.close();
    await b.close();
  }
  await board.update({ visibility: 'public' });
  await db.doc('atlases/test-panel-0').update({ disabled: false });
  const c = newRoom();
  await c.start(false, await c.open());
  await c.close();
});
test('one billable reservation covers multiple turns, heartbeat and idempotent disconnect', async () => {
  await settings.set({ enabled: true, monthlyMinutes: 60, boardMinutes: 60 });
  const r = newRoom({ uid: 'test-panel-metered' });
  const view = await r.open();
  assert.equal(view.metered, true);
  assert.equal(view.seconds, 180);
  await r.start(true, view);
  try {
    await r.verify(view.seats[0]);
    await r.verify(view.seats[1]);
    await r.heartbeat();
    const all = await db.collection('voice_credit_sessions').where('boardId', '==', board.id).get();
    assert.equal(all.size, 1);
    const entry = all.docs[0];
    assert.equal(entry.get('state'), 'panel');
    await Promise.all([r.close(), r.close()]);
    const settled = await entry.ref.get();
    assert.equal(settled.get('state'), 'settled');
    await settleVoiceCreditSession(entry.id, 180, Date.now());
    assert.equal((await entry.ref.get()).get('seconds'), settled.get('seconds'));
  } finally {
    await r.close();
  }
});
test('rollout, stale quote, disabled transfer and too few eligible participants', async () => {
  const r = newRoom();
  const view = await r.open();
  await settings.set({ enabled: true });
  await assert.rejects(() => r.start(true, view));
  await r.close();
  const [first, second] = cards;
  const saved = (await board.get()).data();
  assert.throws(() =>
    boardData(
      {
        ...saved,
        cards: [
          first,
          { ...second, conversation: { ...second.conversation, transfer: { enabled: false } } },
        ],
      },
      actor.uid,
      true,
    ),
  );
  assert.throws(() => boardData(saved, actor.uid, false));
  assert.throws(() => boardData(saved, '', true));
  assert.equal((await participants(boardData(saved, 'panel-owner', false))).length, 2);
});
