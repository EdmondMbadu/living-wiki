const { test } = require('node:test');
const assert = require('node:assert/strict');
const { panelSeats, routeQuestion, allowed } = require('../lib/panel-model');
const { PanelDirector } = require('../lib/panel-director');
const seats = panelSeats(
  [
    'Benjamin Franklin',
    'Eleanor Roosevelt',
    'Theodore Roosevelt',
    'Mark Twain',
    'Albert Einstein',
    'Marie Curie',
    'Ada Lovelace',
    'Isaac Newton',
  ].map((title, i) => ({
    id: 'c' + i,
    title,
    conversation: {
      provider: 'atlas',
      atlasId: 'a' + i,
      transfer: {
        topics: [
          [
            'politics',
            'rights',
            'parks',
            'humor',
            'relativity',
            'radiation',
            'computers',
            'gravity',
          ][i],
        ],
      },
    },
  })),
);
function start(mode = 'open') {
  const jobs = [];
  const d = new PanelDirector(
    seats,
    { host: 'c0', mode, topic: '', muted: [], language: 'en', voice: true },
    {
      publish() {},
      generate(job) {
        jobs.push(job);
      },
      gap: 1,
    },
  );
  const complete = (proposal, kind = 'spoken') => {
    const id = d.s.turn;
    d.answer(id, 'An answer with insight', proposal);
    d.done(id, kind);
  };
  const ask = (text) => d.command({ action: 'ask', text });
  d.start();
  return { d, jobs, complete, ask };
}
const tick = () => new Promise((r) => setTimeout(r, 8));
test('seat access, recursion, hidden ancestors, exclusions and distinct identity', () => {
  const card = { title: 'Alex', id: 'a', conversation: { provider: 'atlas', atlasId: 'a' } };
  const nested = { ...card, id: 'b', conversation: { ...card.conversation, atlasId: 'b' } };
  assert.deepEqual(
    panelSeats([card, { ...card, id: 'other' }, { relatedCards: [nested] }]).map((s) => s.cardId),
    ['a', 'b'],
  );
  for (const flag of [
    { hidden: true },
    { deleted: true },
    { authorOnly: true },
    { tags: ['author-only'] },
    { visibility: 'author-only' },
  ])
    assert.equal(panelSeats([{ ...card, ...flag, relatedCards: [nested] }]).length, 0);
  for (const extra of [
    { event: true },
    { interview: true },
    { alterEgo: true },
    { communitySummary: true },
    { reviewExcluded: true },
    { transfer: { enabled: false } },
  ])
    assert.equal(
      panelSeats([{ ...card, conversation: { ...card.conversation, ...extra } }]).length,
      0,
    );
});
test('committed requests resolve addresses, corrections, shared surnames and mentions', () => {
  for (const [text, ids] of [
    ['Mark Twane, tell me more', [3]],
    ['Teddy do you agree with Twain?', [2]],
    ['Marie, what do you think of Einstein’s claim?', [5]],
    ['Only Ada for this question', [6]],
    ['Let Newton answer', [7]],
    ['Teddy first then Eleanor', [2, 1]],
    ['Can Einstein answer?', [4]],
    ['Teddy, actually Marie, explain', [5]],
    ['Ada and Mark, share your thoughts', [6, 3]],
    ['Mark Twain was a writer', []],
    ['Einstein was wrong', []],
    ['Why?', [5]],
    ['What do you think about Einstein?', []],
    ['What does “mute everyone” mean?', []],
    ['“mute everyone”', []],
    ['Ask Albert Einstien to explain motion', [4]],
    ['What do you think, Marie?', [5]],
    ['Say something about Ada Lovelace', []],
    ['What about you Teddy?', [2]],
    ['Marie Curie, que pensez-vous de Newton ?', [5]],
    ['Start with Franklin then go to Einstein', [0, 4]],
    ['Can you let Marie answer?', [5]],
    ['I would love to ask Franklin about it', [0]],
    ['Everybody, what do you think?', []],
    ['Einstein, can I hear from Mark Twain', [3]],
    ['Just Einstein, no one else', [4]],
  ])
    assert.deepEqual(
      routeQuestion(text, seats, 'c5').ids,
      ids.map((i) => 'c' + i),
      text,
    );
  assert.deepEqual(routeQuestion('Roosevelt, why?', seats).choices, ['c1', 'c2']);
});
test('only a delivered reply permits a bounded addition, never a chain', async (t) => {
  const { d, ask, complete, jobs } = start();
  t.after(() => d.close());
  complete();
  ask('Teddy, do you agree?');
  assert.equal(d.s.active, 'c2');
  d.answer(2, 'A first view', { id: 'c1', reason: 'An alternative perspective', confidence: 0.98 });
  await tick();
  assert.equal(jobs.length, 2);
  d.done(2, 'spoken');
  assert.ok(d.s.waiting);
  assert.equal(d.s.active, '');
  await tick();
  assert.equal(d.s.active, 'c1');
  complete({ id: 'c3', reason: 'A third perspective', confidence: 1 });
  await tick();
  assert.equal(jobs.length, 3);
  ask('Only Ada for this question');
  complete({ id: 'c2', reason: 'More info to add', confidence: 1 });
  assert.equal(d.s.waiting, false);
});
test('clarification retains the question, muted targets never reroute and solo is reversible', (t) => {
  const { d, ask, jobs } = start();
  t.after(() => d.close());
  ask('Roosevelt, why?');
  ask('yes');
  assert.equal(jobs.length, 1);
  ask('Eleanor');
  assert.equal(jobs.at(-1).question, 'Roosevelt, why?');
  ask('mute Eleanor');
  assert.equal(d.s.active, '');
  ask('Eleanor, what now?');
  assert.equal(d.s.blocked, 'c1');
  assert.equal(jobs.length, 2);
  d.command({ action: 'unmute', id: 'c1', text: 'ask' });
  assert.equal(d.s.active, 'c1');
  ask('mute Mark');
  ask('mute everyone except Teddy');
  assert.equal(d.s.solo, 'c2');
  ask('end solo');
  assert.deepEqual(d.s.muted, ['c3']);
  ask('mute Roosevelt');
  ask('Teddy');
  assert.ok(!allowed(d.s, 'c2'));
});
test('invitation, explicit rounds, stop while waiting, retry and no replay on resume', async (t) => {
  const { d, ask, complete, jobs } = start('invite');
  t.after(() => d.close());
  complete();
  ask('What is gravity?');
  assert.equal(d.s.choices.length, 8);
  d.command({ action: 'choose', id: 'c7' });
  complete({ id: 'c1', reason: 'An interesting fact', confidence: 1 });
  assert.equal(d.s.waiting, false);
  ask('Discuss this together');
  const n = jobs.length;
  for (let i = 0; i < 4; i++) {
    complete();
    await tick();
  }
  assert.equal(jobs.length, n + 3);
  assert.equal(d.s.active, '');
  ask('Everyone, one thought');
  assert.equal(d.s.confirm, 8);
  d.command({ action: 'confirm' });
  complete();
  d.command({ action: 'pause' });
  await tick();
  d.command({ action: 'resume' });
  assert.equal(d.s.active, '');
  ask('Teddy first then Eleanor');
  complete();
  ask('actually let Newton answer');
  await tick();
  assert.equal(d.s.active, 'c7');
  complete(undefined, 'failed');
  d.command({ action: 'read' });
  assert.equal(jobs.at(-1).read, 'An answer with insight');
});
test('interruption keeps only delivered characters and stale events cannot release a different speaker', (t) => {
  const { d, ask, jobs } = start();
  t.after(() => d.close());
  d.answer(1, 'Hi. Secret draft');
  d.cursor(1, 3);
  ask('Mark Twain, why?');
  d.done(1, 'spoken');
  d.fail(1);
  assert.equal(d.s.lines[0].text, 'Hi.');
  assert.equal(d.s.lines[0].partial, true);
  assert.equal(d.s.active, 'c3');
  assert.ok(jobs[0].signal.aborted);
  assert.equal(jobs.at(-1).context[0].text, 'Hi.');
  d.command({ action: 'muteAll' });
  assert.ok(jobs.at(-1).signal.aborted);
});
test('10,000 deterministic commands, late events, mutes and generation cancellations', (t) => {
  const { d, jobs } = start();
  t.after(() => d.close());
  let seed = 29384;
  const int = (n) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed / 2 ** 32) * n);
  };
  const covered = new Set();
  const acts = [
    'ask',
    'mute',
    'unmute',
    'solo',
    'muteAll',
    'unmuteAll',
    'stop',
    'skip',
    'pause',
    'resume',
    'retry',
    'ask',
    'host',
    'clearSolo',
  ];
  for (let i = 0; i < 10000; i++) {
    const action = acts[int(acts.length)];
    covered.add(action);
    d.command({ action, id: 'c' + int(8), text: 'Why?' });
    const before = d.s.turn;
    const old = before - 1;
    d.answer(old, 'stale');
    d.cursor(old, 5);
    d.done(old, 'spoken');
    d.fail(old);
    assert.equal(d.s.turn, before);
    assert.ok(!d.s.active || (allowed(d.s, d.s.active) && !d.s.paused));
    if (jobs.length > 1) assert.ok(jobs.at(-2).signal.aborted);
    assert.equal(
      d.s.lines.some((l) => l.text === 'stale'),
      false,
    );
  }
  assert.deepEqual(covered, new Set(acts));
});

test('asking next preserves the current speaker, and restore preserves individual mutes', async (t) => {
  const { d, jobs, complete } = start();
  t.after(() => d.close());
  d.command({ action: 'next', id: 'c3' });
  assert.equal(d.s.active, 'c0');
  assert.equal(jobs.length, 1);
  complete();
  await tick();
  assert.equal(d.s.active, 'c3');
  d.command({ action: 'mute', id: 'c2' });
  d.command({ action: 'muteAll' });
  assert.ok(jobs.at(-1).signal.aborted);
  d.command({ action: 'unmuteAll' });
  assert.deepEqual(d.s.muted, ['c2']);
  assert.equal(d.s.active, '');
});

const { EventEmitter } = require('node:events');
const { serveRoom } = require('../lib/panel-server');
const { boardData, permittedAvatar } = require('../lib/panel-access');
test('private, team, owner, unlisted and rollout gates', () => {
  const b = {
    owner_user_id: 'alice',
    cards: seats.map((p) => ({
      id: p.cardId,
      title: p.name,
      conversation: { provider: 'atlas', atlasId: p.atlasId },
    })),
  };
  assert.throws(() => boardData(b, 'eve', true));
  assert.throws(() => boardData({ ...b, team_id: 'x' }, 'alice', true));
  assert.throws(() => boardData({ ...b, visibility: 'public' }, 'eve', false));
  assert.equal(boardData(b, 'alice', false).seats.length, 8);
  assert.equal(boardData({ ...b, visibility: 'unlisted' }, 'eve', true).seats.length, 8);
  assert.equal(permittedAvatar({ user_id: 'mallory' }, 'alice'), false);
  assert.equal(permittedAvatar({ user_id: 'alice' }, 'alice'), true);
  assert.equal(permittedAvatar({ user_id: 'alice', disabled: true }, 'alice'), false);
});
test('socket authorizes first, drops stale audio and repeated commands and requires drain before advancing', async (t) => {
  const out = [],
    jobs = [],
    streams = [],
    inputs = [];
  class Socket extends EventEmitter {
    readyState = 1;
    bufferedAmount = 0;
    send(v) {
      out.push(JSON.parse(v));
    }
    close() {
      this.readyState = 3;
      this.emit('close');
    }
    in(data) {
      this.emit('message', Buffer.from(JSON.stringify(data)), false);
    }
  }
  const fake = {
    room: 'fake',
    auto: true,
    open: async () => ({ seats, seconds: 1200 }),
    start: async () => 1200,
    watch: () => () => {},
    monitor: () => {},
    close: async () => {},
    left: () => 1199,
  };
  const ws = new Socket();
  serveRoom(ws, {
    authorize: async (token, id) => {
      assert.equal(token, 'user');
      assert.equal(id, 'demo');
      return fake;
    },
    answer: async (r, j) => {
      jobs.push(j);
      return { text: 'Welcome.', voice: 'saved' };
    },
    stream: (j, r, send) =>
      new Promise((resolve) =>
        streams.push(() => {
          send({ type: 'audio', turn: j.turn, index: 0 });
          resolve({ count: 1 });
        }),
      ),
    input: () => {
      const mic = {
        bytes: 0,
        feed(buf) {
          this.bytes += buf.length;
        },
        close() {
          this.closed = true;
        },
      };
      inputs.push(mic);
      return mic;
    },
  });
  t.after(() => ws.close());
  ws.in({ type: 'auth', board: 'demo', token: 'user' });
  await tick();
  ws.in({ type: 'start', host: 'c0', voice: true });
  await tick();
  assert.equal(jobs.length, 1);
  ws.in({ type: 'heard', turn: 1 });
  assert.ok(!jobs[0].signal.aborted);
  ws.in({ type: 'command', seq: 1, action: 'ask', text: 'Teddy, what do you think?' });
  ws.in({ type: 'command', seq: 1, action: 'ask', text: 'Mark?' });
  await tick();
  assert.equal(jobs.length, 2);
  assert.equal(jobs[1].seat.cardId, 'c2');
  streams[0]();
  streams[1]();
  await tick();
  assert.deepEqual(
    out.filter((p) => p.type === 'audio').map((p) => p.turn),
    [2],
  );
  ws.in({ type: 'heard', turn: 1 });
  assert.equal(out.at(-1).type, 'drain');
  ws.in({ type: 'heard', turn: 2 });
  assert.equal(out.at(-1).state.active, '');
  ws.in({ type: 'mic', on: true, epoch: 1 });
  ws.emit('message', Buffer.alloc(256), true);
  ws.in({ type: 'command', seq: 2, action: 'pause' });
  ws.emit('message', Buffer.alloc(256), true);
  assert.equal(inputs[0].closed, true);
  assert.equal(inputs[0].bytes, 256);
  ws.in({ type: 'command', seq: 4, action: 'resume' });
  assert.equal(ws.readyState, 3);
});
test('failed playback never opens another voice and a replay cannot create a duplicate line', (t) => {
  const { d, ask, complete } = start();
  t.after(() => d.close());
  complete();
  ask('Teddy first then Eleanor');
  complete(undefined, 'failed');
  assert.equal(d.s.next.length, 0);
  const size = d.s.lines.length;
  d.command({ action: 'read' });
  complete();
  assert.equal(d.s.lines.length, size);
  assert.equal(d.s.active, '');
});
