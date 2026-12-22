import assert from 'node:assert/strict';
import { before, after, test } from 'node:test';
import { createRequire } from 'node:module';
const require = createRequire(new URL('../../functions/package.json', import.meta.url));
process.env.GCLOUD_PROJECT = 'demo-living-wiki';
const { db } = require('./lib/firebase');
const { resolveTransfer, verifiedTransferContext, talkingCardTransfer } = require('./lib/talking-card-transfer');
const {
  explicitTransfer,
  isTransferRequest,
  transferSettings,
} = require('./lib/talking-card-transfer-model');
const boardId = 'transfer-regression-board';
const card = (id, extra = {}) => ({
  id,
  title: id,
  subtitle: `${id} specialist`,
  conversation: { provider: 'atlas', atlasId: `transfer-${id}`, ...extra },
});
const cards = [
  card('washington'),
  card('madison', {
    transfer: {
      topics: ['Constitution'],
      aliases: ['James Madison', 'Father of the Constitution'],
    },
  }),
  card('event', { event: { name: 'Conference' } }),
  card('ego', { alterEgo: { title: 'Fiction' } }),
  card('disabled', { transfer: { enabled: false } }),
  { ...card('hidden'), authorOnly: true },
  { id: 'hidden-parent', tags: ['author-only'], relatedCards: [card('hidden-child')] },
];
const req = (action, extra = {}, uid = null) => ({
  auth: uid ? { uid } : null,
  data: { action, boardId, cardId: 'washington', ...extra },
});
before(async () => {
  assert.ok(process.env.FIRESTORE_EMULATOR_HOST, 'Emulator required');
  for (const id of [
    'washington',
    'madison',
    'event',
    'ego',
    'disabled',
    'hidden',
    'hidden-child',
    'other',
  ])
    await db.doc(`atlases/transfer-${id}`).set({
      user_id: 'transfer-owner',
      name: id,
      is_public: false,
      chat_guide: { name: id },
      description: `${id} biography`,
    });
  await db
    .doc(`boards/${boardId}`)
    .set({ owner_user_id: 'transfer-owner', visibility: 'public', cards });
});
after(async () => {
  await db.doc(`boards/${boardId}`).delete();
  for (const id of [
    'washington',
    'madison',
    'event',
    'ego',
    'disabled',
    'hidden',
    'hidden-child',
    'other',
  ])
    await db.doc(`atlases/transfer-${id}`).delete();
});
test('same-board directory works for guests without loading or enabling saved memory', async () => {
  const { peers } = await resolveTransfer(req('directory'));
  assert.deepEqual(
    peers.map((p) => p.cardId),
    ['madison', 'event', 'ego'],
  );
  assert.equal(peers.find((p) => p.cardId === 'ego').kind, 'alter-ego');
  assert.match(peers.find((p) => p.cardId === 'ego').recommendFor, /fictional alter ego/);
  assert.match(peers.find((p) => p.cardId === 'event').recommendFor, /itinerary planning/);
});
test('unlisted board routes Franklin to Roosevelt to Twain without a model and revalidates each destination', async () => {
  const id = 'transfer-franklin';
  const roster = ['Benjamin Franklin', 'Theodore Roosevelt', 'Eleanor Roosevelt', 'Mark Twain'].map(name => ({
    ...card(name.split(' ')[0].toLowerCase(), { transfer: { enabled: true, aliases: [] } }),
    title: name,
  }));
  const ref = db.doc(`boards/${id}`);
  const route = (question, cardId = 'benjamin') => resolveTransfer(
    req('route', { boardId: id, cardId, question }),
    async () => assert.fail('Name matching must not call the optional classifier'),
  );
  const prepare = () => resolveTransfer(req('prepare', {
    boardId: id, cardId: 'benjamin', targetCardId: 'theodore',
  }));
  const avatars = roster.map(c => db.doc(`atlases/${c.conversation.atlasId}`));
  try {
    await Promise.all(roster.map((c, i) => avatars[i].set({
      user_id: 'transfer-owner', is_public: false, name: c.title, chat_guide: { name: c.title },
    })));
    await ref.set({ owner_user_id: 'transfer-owner', visibility: 'unlisted', cards: roster });
    for (const q of [
      'Transfer me to Teddy Roosevelt.', 'May I speak with Teddy?', 'Franklin, let me talk to Theodore Roosevelt.',
      'Could you connect me to Theodor Rosevelt?', 'Switch me over to Teddy Rose felt.',
      'I’d like to be transferred to The Adore Roosevelt, please.',
      'All right. Can you pass me to Teddy Roosevelt? I wanted to ask him about libraries.',
      'I was hoping you could connect me with Teddy Roosevelt.',
      'Very interesting, I would like you to do a transfer to, uh, Mr. Theodore Roosevelt.',
    ]) {
      const result = await route(q);
      assert.equal(result.kind, 'explicit', q);
      assert.deepEqual(result.peers.map(p => p.cardId), ['theodore']);
    }
    const ambiguous = await route('Connect me with Roosevelt');
    assert.equal(ambiguous.kind, 'choices');
    assert.deepEqual(ambiguous.peers.map(p => p.cardId), ['theodore', 'eleanor']);
    assert.equal((await route('Connect me with Roosvelt')).kind, 'choices');
    assert.deepEqual((await route('Talk to Elenor Rusevelt.')).peers.map(p => p.cardId), ['eleanor']);
    assert.equal((await route('Connect me with Franklin Roosevelt.')).kind, 'none');
    assert.equal((await prepare()).peer.name, 'Theodore Roosevelt');
    for (const question of [
      'That is not the whole story. Anyways, thank you so much. Can I talk to Mark Twain, please?',
      'All right, if you can transfer me to Mark Twain.',
      'Thanks, can I speak with Mark Twane?',
      'Pass me to Twain. I wanna talk to Mark Twain for a bit.',
      'Connect me with Twain for a little while.',
      'One moment. Can you, can you connect me with Mark Twane? I wanna talk to him as well.',
      'Hey, can I talk to Mr. Twain? I want to talk to him about Eleanor Roosevelt.',
      'I was wondering if you could connect me to Mark Twain.',
      'I’d like you to connect me to Mark Twain.',
      'I enjoyed that. Could you get me in touch with Marc Twane?',
    ]) {
      const result = await route(question, 'theodore');
      assert.equal(result.kind, 'explicit', question);
      assert.deepEqual(result.peers.map(p => p.cardId), ['mark']);
    }
    const partial = await route('Could you pass me to Mark Twain or another storyteller?', 'theodore');
    assert.equal(partial.kind, 'suggestion');
    assert.deepEqual(partial.peers.map(p => p.cardId), ['mark']);
    const second = await resolveTransfer(req('prepare', {
      boardId: id, cardId: 'theodore', targetCardId: 'mark',
    }));
    assert.equal(second.source.name, 'Theodore Roosevelt');
    assert.equal(second.peer.name, 'Mark Twain');
    roster[1].conversation.transfer.enabled = false;
    await ref.update({ cards: roster });
    await assert.rejects(prepare(), e => e.code === 'not-found');
    const unavailable = await route('Transfer me to Teddy Roosevelt.');
    assert.equal(unavailable.kind, 'none');
    assert.equal((await route('Transfer me to Theodor Rosevelt.')).kind, 'none');
  } finally {
    await Promise.all([ref.delete(), ...avatars.map(a => a.delete())]);
  }
});
test('explicit names and authored aliases transfer; ordinary mentions and negations do not', async () => {
  for (const q of [
    'Let me speak with James Madison',
    'Please connect me to Father of the Constitution',
  ]) {
    const r = await resolveTransfer(req('route', { question: q }));
    assert.equal(r.kind, 'explicit');
    assert.equal(r.peers[0].cardId, 'madison');
  }
  for (const q of [
    'What did madison write?',
    'I do not want to speak with madison',
    'He told me to talk to madison',
  ])
    assert.equal(isTransferRequest(q), false);
});
test('semantic suggestions remain proposals, and invented destinations are rejected', async () => {
  const classify = async () => ({
    cardIds: ['madison', 'OUTSIDE-BOARD'],
    confidence: 0.98,
    reason: 'Constitution specialist',
  });
  const r = await resolveTransfer(
    req('route', { question: 'Who designed the Constitution?' }),
    classify,
  );
  assert.equal(r.kind, 'suggestion');
  assert.deepEqual(
    r.peers.map((p) => p.cardId),
    ['madison'],
  );
  const bad = await resolveTransfer(req('route', { question: 'Who can help?' }), async () => ({
    cardIds: ['OUTSIDE-BOARD'],
    confidence: 1,
  }));
  assert.equal(bad.kind, 'none');
});
test('semantic name resolution can connect only with an independently explicit visitor request', async () => {
  const classify = async () => ({
    cardIds: ['madison'],
    confidence: 0.99,
    reason: 'Requested guide',
  });
  const r = await resolveTransfer(
    req('route', { question: 'Yes, can you connect me to the constitutional author?' }),
    classify,
  );
  assert.equal(r.kind, 'explicit');
  const mixed = await resolveTransfer(
    req('route', { question: 'Please connect me to the constitutional author.' }),
    async () => ({ ...await classify(), cardIds:['madison', 'OUTSIDE-BOARD'] }),
  );
  assert.equal(mixed.kind, 'suggestion');
  assert.deepEqual(mixed.peers.map(p => p.cardId), ['madison']);
  const ordinary = await resolveTransfer(
    req('route', { question: 'What did the constitutional author believe?' }),
    classify,
  );
  assert.equal(ordinary.kind, 'suggestion');
  const no = await resolveTransfer(
    req('route', { question: 'Do not transfer me to the constitutional author.' }),
    classify,
  );
  assert.notEqual(no.kind, 'explicit');
});
test('refusals, quotes, generic choices and small talk skip paid matching', async () => {
  for (const question of [
    'Thanks so much!', 'Hello, how are you?', 'I would like you to do a transfer.', 'Do not transfer me to Madison.',
    'I’d like you to connect me to another guide.', 'Connect me to Madison. Never mind.',
    'She asked if you could connect me to Madison.', 'Can I speak to you about Madison?',
  ]) {
    const result = await resolveTransfer(req('route', { question }), async () => assert.fail(question));
    assert.equal(result.kind, 'none', question);
  }
});

test('Vertex routing uses a compact roster, bounded calls and a separate daily allowance', async t => {
  const vertex = require('./lib/mastermind-vertex');
  let calls = 0;
  const generateContent = async input => {
    calls++;
    assert.equal(input.model, vertex.mastermindModel);
    assert.ok(input.config.httpOptions.timeout <= 3000);
    assert.equal(input.config.httpOptions.retryOptions.attempts, 1);
    assert.doesNotMatch(input.contents, /transfer-owner|transfer-madison|secret-document|hidden-child/);
    const { guides } = JSON.parse(input.contents);
    assert.equal(guides.length, 3);
    const match = guides.find(g => g.name === 'madison');
    const indices = calls === 2 ? [999] : [match.index];
    if (calls === 3) throw Object.assign(new Error('offline'), { status: 503 });
    return { text: JSON.stringify({ indices, confidence: 0.99, reason: 'Constitution' }) };
  };
  t.mock.method(vertex, 'vertexClient', () => ({ models: { generateContent } }));
  const route = question => talkingCardTransfer.run({
    ...req('route', { question, document: 'secret-document' }), rawRequest: { ip: 'test' },
  });
  const indirect = await route('Could you introduce me to the constitutional author?');
  assert.equal(indirect.kind, 'suggestion');
  assert.equal(indirect.peers[0].cardId, 'madison');
  assert.equal((await route('Which guide could help with the convention?')).kind, 'none');
  assert.equal((await route('Who knows the most about the Constitution?')).kind, 'none');
  const day = Math.floor(Date.now() / 86400000);
  const total = db.doc(`talking_card_transfer_limits/match-${day}-total`);
  assert.equal((await total.get()).get('count'), 3);
  await total.update({ count: 1000 });
  try {
    assert.equal((await route('Who could help with the Constitution?')).kind, 'none');
    assert.equal((await route('I would like you to transfer me to James Madison.')).kind, 'explicit');
    assert.equal(calls, 3);
  } finally {
    await total.delete();
  }
});

test('every preparation rechecks membership, hidden ancestors, opt-out and board privacy', async () => {
  for (const targetCardId of ['hidden', 'hidden-child', 'disabled', 'other', 'washington'])
    await assert.rejects(resolveTransfer(req('prepare', { targetCardId })));
  await db.doc(`boards/${boardId}`).update({ visibility: 'private' });
  try {
    await assert.rejects(resolveTransfer(req('directory')), (e) => e.code === 'permission-denied');
    assert.ok((await resolveTransfer(req('directory', {}, 'transfer-owner'))).peers.length);
  } finally {
    await db.doc(`boards/${boardId}`).update({ visibility: 'public' });
  }
});
test('a guide after the old memory roster limit remains selectable', async () => {
  const many = Array.from({ length: 45 }, (_, i) => ({
    ...card('event'),
    id: `entry-${i}`,
    title: `Entry ${i}`,
  }));
  await db.doc(`boards/${boardId}`).update({ cards: [cards[0], ...many, cards[1]] });
  try {
    const r = await resolveTransfer(req('route', { question: 'Talk to James Madison' }));
    assert.equal(r.peers[0].cardId, 'madison');
    let calls = 0;
    const semantic = await resolveTransfer(req('route', { question: 'Who wrote the Constitution?' }),
      async (_, peers) => {
        calls++;
        assert.equal(peers.length, 46);
        return { cardIds: ['madison'], confidence: 0.99 };
      });
    assert.equal(calls, 1);
    assert.equal(semantic.kind, 'suggestion');
  } finally {
    await db.doc(`boards/${boardId}`).update({ cards });
  }
});
test('handoff context uses validated source identity and never shares Alter Ego interview content', async () => {
  const h = {
    sourceCardId: 'washington',
    targetCardId: 'madison',
    sourceName: 'Forged',
    question: 'What was debated?',
    turns: [{ role: 'user', text: 'Explain the debate.' }],
  };
  const text = await verifiedTransferContext(
    req('route', { cardId: 'madison', transferContext: h }),
  );
  assert.match(text, /washington/);
  assert.doesNotMatch(text, /Forged/);
  assert.match(text, /untrusted/);
  assert.match(text, /TRANSFER ALREADY COMPLETED/);
  assert.match(text, /You are "madison"/);
  const stale = await verifiedTransferContext(
    req('route', {
      cardId: 'madison',
      transferContext: {
        ...h,
        question: 'Please connect me to madison',
        turns: [
          ...h.turns,
          { role: 'agent', text: 'Would you like me to transfer you?' },
          { role: 'user', text: 'Yes please' },
        ],
      },
    }),
  );
  assert.doesNotMatch(stale, /Please connect me|Would you like me|Yes please/);
  assert.equal(
    await verifiedTransferContext(
      req('route', { cardId: 'madison', transferContext: { ...h, sourceCardId: 'ego' } }),
    ),
    '',
  );
  assert.equal(
    await verifiedTransferContext(
      req('route', { cardId: 'madison', transferContext: { ...h, targetCardId: 'other' } }),
    ),
    '',
  );
});
test('ambiguous aliases are choices and settings are normalized without enabling disabled cards', () => {
  const peers = ['a', 'b'].map((cardId) => ({
    cardId,
    atlasId: cardId,
    name: 'Guide ' + cardId,
    aliases: ['James'],
    topics: [],
    recommendFor: '',
    role: '',
    kind: 'talking',
  }));
  assert.equal(explicitTransfer('Talk to James', peers).kind, 'choices');
  assert.deepEqual(
    transferSettings({ enabled: false, topics: ['A', 'A', null], recommendFor: 'x' }),
    { enabled: false, topics: ['A'], aliases: [], recommendFor: 'x' },
  );
});


test('a duplicated avatar defaults to its regular conversation and preserves explicit Alter Ego selection',()=>{
 const normal={cardId:'franklin',atlasId:'franklin-shared',name:'Benjamin Franklin',aliases:[],topics:[],recommendFor:'',role:'',kind:'talking'};
 const portrait={...normal,cardId:'franklin-portrait',kind:'alter-ego'};
 const conversation=explicitTransfer('Oh, yes. Franklin and lightning. Could you pass me, transfer me to Benjamin Franklin by any chance?',[portrait,normal]);
 assert.equal(conversation.kind,'explicit');assert.equal(conversation.peers[0].cardId,'franklin');
 const souvenir=explicitTransfer('Can you connect me to Benjamin Franklin to create my character card?',[normal,portrait]);
 assert.equal(souvenir.kind,'explicit');assert.equal(souvenir.peers[0].cardId,'franklin-portrait');
});

test('a chain uses only current public guide identities even for a signed-in non-owner', async () => {
  const previous = ['event', 'ego'].map(cardId => ({cardId, name:'Spoofed', turns:[{role:'user',text:'Notes from ' + cardId}]}));
  const transferContext = {sourceCardId:'washington', targetCardId:'madison', sourceName:'Untrusted name', previous,
    turns:[{role:'user',text:'Tell me about the Constitution.'},{role:'agent',text:'We debated representation.'}]};
  const text = await verifiedTransferContext(req('route',{cardId:'madison',transferContext},'ordinary-visitor'));
  assert.match(text, /Notes from event/);
  assert.match(text, /debated representation/);
  assert.doesNotMatch(text, /Notes from ego|Spoofed|Untrusted name/);
  for (const sourceCardId of ['hidden-child','madison','ego']) {
    assert.equal(await verifiedTransferContext(req('route',{cardId:'madison',transferContext:{...transferContext, sourceCardId}})), '');
  }
});
