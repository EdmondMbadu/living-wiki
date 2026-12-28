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
function start(mode = 'open', members) {
  const jobs = [];
  const d = new PanelDirector(
    seats,
    { host: 'c0', mode, topic: '', muted: [], language: 'en', voice: true, members },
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
test('removing a speaking host cancels audio, preserves delivered history and advances the queue', async (t) => {
  const { d, jobs } = start('open', ['c0', 'c1', 'c2']);
  t.after(() => d.close());
  d.answer(1, 'Welcome to the panel');
  d.cursor(1, 7);
  d.command({ action: 'next', id: 'c2' });
  d.command({ action: 'remove', id: 'c0' });
  assert.equal(d.s.host, 'c1');
  assert.equal(jobs[0].signal.aborted, true);
  d.done(1, 'spoken');
  await tick();
  assert.equal(d.s.active, 'c2');
  assert.deepEqual(d.s.lines, [{ id: 'c0', text: 'Welcome', partial: true }]);
  const context = sharedDiscussion(jobs[1], d.s, seats);
  assert.deepEqual(context.panelists, ['Eleanor Roosevelt', 'Theodore Roosevelt']);
  assert.equal(context.conversation[0].speaker, 'Benjamin Franklin');
  d.command({ action: 'next', id: 'c1' });
  d.command({ action: 'remove', id: 'c1' });
  assert.deepEqual(d.s.next, []);
  d.command({ action: 'remove', id: 'c2' });
  assert.deepEqual(d.s.members, ['c2']);
  assert.equal(d.s.host, 'c2');
});
test('only eligible board cards can be added and removed cards stay out of routing and unmute', (t) => {
  const { d, jobs, complete, ask } = start('open', ['c0', 'c1', 'c2', 'unknown']);
  t.after(() => d.close());
  complete();
  d.command({ action: 'solo', id: 'c1' });
  d.command({ action: 'remove', id: 'c1' });
  assert.equal(d.s.solo, '');
  d.command({ action: 'unmuteAll' });
  d.command({ action: 'add', id: 'unknown' });
  d.command({ action: 'add', id: 'c2' });
  assert.deepEqual(d.s.members, ['c0', 'c2']);
  assert.equal(allowed(d.s, 'c1'), false);
  for (const action of ['ask', 'unmute', 'host', 'next', 'solo']) d.command({ action, id: 'c1' });
  assert.equal(jobs.length, 1);
  assert.equal(d.s.host, 'c0');
  ask('Roosevelt, what do you think?');
  assert.equal(d.s.active, 'c2');
  assert.deepEqual(
    jobs.at(-1).alternatives.map((p) => p.cardId),
    ['c0'],
  );
  d.command({ action: 'pause' });
  d.command({ action: 'add', id: 'c1' });
  assert.equal(d.s.active, '');
  d.command({ action: 'resume' });
  ask('Roosevelt, what do you think?');
  assert.deepEqual(d.s.choices, ['c1', 'c2']);
  d.command({ action: 'remove', id: 'c2' });
  assert.deepEqual(d.s.choices, []);
  d.command({ action: 'ask', id: 'c1', text: 'Why?' });
  assert.equal(d.s.active, 'c1');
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
    'add',
    'remove',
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
    assert.ok(d.s.members.includes(d.s.host));
    assert.ok(d.s.next.every((id) => d.s.members.includes(id)));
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
  assert.equal(out.at(-1).canEditRoster, true);
  ws.in({ type: 'start', host: 'c0', voice: true, members: ['c0', 'c2', 'c2', 'other'] });
  await tick();
  assert.equal(jobs.length, 1);
  assert.deepEqual(out.at(-1).state.members, ['c0', 'c2']);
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

const { sharedDiscussion } = require('../lib/panel-provider');
const physics = panelSeats(
  ['Albert Einstein', 'Isaac Newton', 'Marie Curie', 'Niels Bohr', 'Richard Feynman'].map(
    (title, i) => ({
      id: 'p' + i,
      title,
      conversation: {
        provider: 'atlas',
        atlasId: 's' + i,
        transfer: { aliases: i === 4 ? ['Dick Feynman', 'The Great Explainer'] : [] },
      },
    }),
  ),
);
test('physics call resolves spoken addresses even without punctuation or handoff verbs', () => {
  for (const phrase of [
    'Richard',
    'Richard Feynman?',
    'Richard Fine Man what about you?',
    'And you Richard what was the object?',
    'How about you Richard, what was the color?',
    'Can we get Richard to weigh in?',
    'Can you please let Richard answer that one?',
    'What would you say to that Richard?',
    'I want to hear Richard',
    'Richerd are you there',
    'Professor Feynman',
    'Dick Feynman',
    'Rich, your thoughts?',
    'The Great Explainer',
    'What do you think about this Richard',
    'And you Richard',
    'How about you Richard?',
    'And Richard what do you make of that?',
    'What are your thoughts Richard?',
    'Can I get Richard’s take?',
    'I’d like Richard to weigh in',
    'Let’s go to Richard.',
    'I have a question for Richard',
    'Can Richard jump in?',
    'Can you get Richard in on this?',
    'Can you put me through to Richard for a minute?',
    'I want to speak with Richard please',
    'I wanna talk to Richard for a little bit',
    'I’d like to talk with Richard',
    'Thank you Albert. Richard what do you think?',
    'Richard, do you agree with Marie?',
    'How do you see it Richard?',
    'Are you there Richard?',
    'Actually I meant Richard',
    'Isaac no I meant Richard are you listening',
    'Richard what was Einstein saying?',
    'Richard Richard what do you think',
    'Richard, are you with us?',
  ]) {
    assert.deepEqual(routeQuestion(phrase, physics, 'p1').ids, ['p4'], phrase);
  }
  for (const phrase of [
    'Was Richard right?',
    'What is Richard famous for?',
    'What did Richard discover?',
    'Did Einstein ever talk to Richard?',
    'What do you think about Richard?',
    'Do you agree with Richard?',
    'What about Richard’s theory?',
    'Richard was a physicist',
    'I do not want to speak with Richard',
    'He said “let me talk to Richard”',
    'What if I wanted to talk to Richard?',
    '“Richard, tell us more”',
  ])
    assert.deepEqual(routeQuestion(phrase, physics, 'p1').ids, [], phrase);
  assert.deepEqual(routeQuestion('Albert, do you agree with Richard?', physics).ids, ['p0']);
  assert.deepEqual(routeQuestion('Can I talk to Richard or Marie?', physics).choices.sort(), [
    'p2',
    'p4',
  ]);
  const two = [...physics, { ...physics[0], cardId: 'p5', name: 'Richard Dawkins' }];
  assert.deepEqual(routeQuestion('How about you Richard', two).choices, ['p4', 'p5']);
  assert.deepEqual(routeQuestion('Richard Feynman', two).ids, ['p4']);
});
function science(t, mode = 'open') {
  let now = 0;
  const jobs = [];
  const d = new PanelDirector(
    physics,
    { host: 'p0', mode, topic: 'Light', muted: [], language: 'en', voice: true },
    {
      publish() {},
      generate(j) {
        jobs.push(j);
      },
      gap: 1,
      now: () => now,
    },
  );
  t.after(() => d.close());
  const finish = (text) => {
    d.answer(d.s.turn, text);
    d.done(d.s.turn, 'spoken');
  };
  d.start();
  finish('What do we know about light?');
  return {
    d,
    jobs,
    finish,
    ask: (text) => d.command({ action: 'ask', text }),
    advanceTime: (ms) => (now += ms),
  };
}
test('a split spoken question holds its addressee, respects a correction and expires', (t) => {
  const { d, jobs, ask, finish, advanceTime } = science(t);
  ask('Richard.');
  const first = jobs.at(-1);
  d.command({ action: 'stop', text: 'speech' });
  ask('Why does light bend?');
  assert.ok(first.signal.aborted);
  assert.equal(d.s.active, 'p4');
  assert.equal(jobs.at(-1).context.at(-1).to, 'p4');
  finish('Refraction.');
  ask('Could you elaborate on that?');
  assert.equal(d.s.active, 'p4');
  finish('Angles matter.');
  ask('Richard');
  ask('Marie can you take that one instead?');
  assert.equal(d.s.active, 'p2');
  finish('Yes.');
  ask('Richard');
  d.command({ action: 'stop' });
  ask('A new question.');
  assert.equal(d.s.active, 'p0');
  ask('Richard');
  d.command({ action: 'stop', text: 'speech' });
  advanceTime(7000);
  ask('A different question.');
  assert.equal(d.s.active, 'p0');
  ask('Mute Richard');
  ask('Can I hear from Richard?');
  assert.equal(d.s.blocked, 'p4');
  assert.equal(d.s.active, '');
});
test('all panelists share a bounded delivered discussion including directed and interrupted lines', (t) => {
  const { d, ask, jobs, finish } = science(t);
  d.command({ action: 'ask', id: 'p2', text: 'Remember the blue prism.' });
  finish('Our sample is blue.');
  for (let i = 0; i < 5; i++) {
    ask('Isaac, try ' + i);
    finish('Trial ' + i);
  }
  ask('Richard what do you think?');
  const j = jobs.at(-1);
  assert.equal(j.seat.name, 'Richard Feynman');
  const data = sharedDiscussion(j, d.s, physics);
  assert.equal(data.host, 'Albert Einstein');
  assert.equal(data.panelists.length, 5);
  assert.equal(data.conversation[1].addressedTo, 'Marie Curie');
  assert.equal(data.conversation[2].delivered, 'Our sample is blue.');
  d.answer(d.s.turn, 'Agreed. Secret unspoken draft.');
  d.cursor(d.s.turn, 7);
  ask('Albert weigh in');
  const next = sharedDiscussion(jobs.at(-1), d.s, physics);
  assert.deepEqual(next.conversation.at(-2), {
    speaker: 'Richard Feynman',
    delivered: 'Agreed.',
    interrupted: true,
  });
  assert.ok(!JSON.stringify(next).includes('Secret'));
  finish('One angle.');
  ask('Who else has a different perspective?');
  assert.notEqual(d.s.active, 'p0');
  assert.ok(d.s.active);
  finish('Two angles.');
  for (let i = 0; i < 18; i++) {
    ask('Marie?');
    finish('Round ' + i);
  }
  assert.equal(d.s.lines.length, 32);
  assert.equal(jobs.at(-1).context.length, 32);
});
