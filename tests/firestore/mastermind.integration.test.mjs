import assert from 'node:assert/strict';
import { before, after, test } from 'node:test';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { initializeTestEnvironment, assertFails } from '@firebase/rules-unit-testing';
import { getDoc, doc } from 'firebase/firestore';
const require = createRequire(new URL('../../functions/package.json', import.meta.url));
process.env.GCLOUD_PROJECT = 'demo-living-wiki';
process.env.GEMINI_API_KEY = 'test';
process.env.SENDGRID_API_KEY = 'test';
process.env.ELEVENLABS_API_KEY = 'test';
const { db, storage } = require('./lib/firebase'),
  { Timestamp } = require('firebase-admin/firestore');
const ai = require('@google/genai'),
  original = ai.GoogleGenAI,
  mail = require('@sendgrid/mail'),
  oldSend = mail.send,
  oldFetch = globalThis.fetch;
let prompts = [],
  thinkingLevels = [],
  mailFailure = 0,
  sent = [],
  seq = 0,
  summaryTimeout=false,
  writtenBlocked = false,
  customReply = null;
ai.GoogleGenAI = class {
  models = {
    generateContent: async (args) => {
      const prompt = args.contents[0].parts[0].text;
      prompts.push(prompt);
      if (writtenBlocked) throw Object.assign(new Error('payment required'), {status:402});
      if (summaryTimeout && prompt.startsWith('Synthesize ONE')) throw Object.assign(new Error('deadline'),{status:504});
      thinkingLevels.push(args.config.thinkingConfig?.thinkingLevel);
      const value =
        customReply ||
        (prompt.startsWith('Create a faithful')
          ? { brief: 'A solar-powered community workshop with a 200 dollar prototype budget.' }
          : prompt.includes('You are an AI historical')
            ? {
                perspective: 'Test the small prototype before committing.',
                strengths: ['Clear budget'],
                concerns: ['Reliability remains untested'],
                assumptions: ['Enough sunlight'],
                improvements: ['Run a field trial'],
                nextStep: 'Build a small prototype',
                citations: ['p1_1', 'invented'],
              }
            : prompt.startsWith('Synthesize ONE')
              ? {
                  theme: 'business',
                  headline: 'What should you test first?',
                  lead: 'Your project needs a small field test.',
                  next_question: 'How would you recognize success?',
                  steps: ['Design it', 'Build it', 'Test it'],
                  text: 'Hill recommends a focused experiment; Edison proposes a prototype.',
                  agreements: ['Test before scaling'],
                  disagreements: ['Timing remains open'],
                  nextSteps: ['Build and measure'],
                }
              : { answer: 'Measure the prototype in sunlight before scaling (Paragraph 1).' });
      return { text: JSON.stringify(value) };
    },
  };
};
mail.send = async (msg) => {
  sent.push(msg);
  if (mailFailure) throw { code: mailFailure };
  return [{ statusCode: 202, headers: { 'x-message-id': 'mock_' + sent.length } }, {}];
};
const f = require('./lib/mastermind-functions');
const boardId = 'mastermind-test',
  host = 'hill',
  peer = 'edison';
const call = (action, data = {}, uid) =>
  f.mastermindReview.run({
    data: { ...data, action },
    auth: uid ? { uid } : undefined,
    rawRequest: { ip: `192.0.2.${++seq}`, headers: { origin: 'http://localhost:4301' } },
  });
const create = (overrides = {}, uid) =>
  call(
    'create',
    {
      boardId,
      name: 'Maya',
      goal: 'Find design risks and the next experiment',
      text: 'Solar-powered community workshop. The prototype budget is 200 dollars.',
      consent: true,
      ...overrides,
    },
    uid,
  );
const ready = async (overrides = {}, uid) => {
  const c = await create(overrides, uid);
  await call('ingest', c, uid);
  return c;
};
before(async () => {
  assert(process.env.FIRESTORE_EMULATOR_HOST, 'Never run against production');
  for (const name of [host, peer])
    await db.doc(`atlases/${name}`).set({ user_id: 'owner', is_public: false, name });
  await db
    .doc(`boards/${boardId}`)
    .set({
      owner_user_id: 'owner',
      visibility: 'public',
      title: 'The Mastermind',
      mastermind: { enabled: true, hostCardId: host },
      cards: [host, peer].map((id) => ({
        id,
        title: id,
        conversation: { provider: 'atlas', atlasId: id },
      })),
    });
});
after(() => {
  ai.GoogleGenAI = original;
  mail.send = oldSend;
  globalThis.fetch = oldFetch;
});
test('one private source, shared by eligible experts, never writes the permanent corpus', async () => {
  const beforeDocs = (await db.collection('documents').get()).size,
    beforeMemory = (await db.collection('board_visitor_memories').get()).size;
  const c = await ready();
  const v = await call('read', c);
  assert.equal(v.state, 'ready');
  const passages = await call('lookup', { ...c, cardId: peer, question: 'budget' });
  assert.equal(passages.passages[0].location, 'Paragraph 1');
  assert.match(passages.passages[0].text, /200 dollars/);
  assert.equal((await db.collection('documents').get()).size, beforeDocs);
  assert.equal((await db.collection('board_visitor_memories').get()).size, beforeMemory);
});
test('review hosts and receiving advisors use the given name in voice and text without renaming the review', async () => {
  const c = await ready({ name: 'Jim Walker' });
  for (const cardId of [host, peer]) {
    await call('enter', { ...c, cardId });
    const voice = await f.mastermindVoiceContext({
      experience: 'mastermind', reviewSessionId: c.sessionId, reviewKey: c.key, reviewVersion: 1,
      boardId, cardId, atlasId: cardId,
    }, null);
    await call('ask', { ...c, cardId, question: 'What should I test first?', requestId: 'name_' + cardId });
    for (const prompt of [voice, prompts.at(-1)]) {
      assert.match(prompt, /"Jim"/);
      assert.doesNotMatch(prompt, /Walker/);
    }
  }
  assert.equal((await call('read', c)).name, 'Jim Walker');
});
test('Board SOUL stays consistent across review voices and text without entering public responses', async () => {
  const { soulCommand } = require('./lib/board-soul');
  const { current } = await soulCommand('owner', {
    action: 'save', boardId, revision: 0, text: 'Ask for a falsifiable hypothesis.', enabled: true,
  });
  const c = await ready();
  await soulCommand('owner', { boardId, action: 'delete', revision: current.revision });
  for (const cardId of [host, peer]) {
    await call('enter', { ...c, cardId });
    const voice = await f.mastermindVoiceContext({
      experience: 'mastermind', reviewSessionId: c.sessionId, reviewKey: c.key, reviewVersion: 1,
      boardId, cardId, atlasId: cardId,
    }, null);
    await call('ask', { ...c, cardId, question: 'What should I measure?', requestId: 'soul_' + cardId });
    for (const prompt of [voice, prompts.at(-1)]) {
      assert.match(prompt, /falsifiable hypothesis/);
      assert.match(prompt, /Solar-powered community workshop/);
    }
  }
  assert.doesNotMatch(JSON.stringify(await call('read', c)), /falsifiable hypothesis/);
});
test('one Talking Card supports a full private review without recommending unavailable transfers', async () => {
  const boardId = 'solo-review', board = db.doc('boards/' + boardId);
  const card = { id: host, title: 'Hill', conversation: { provider: 'atlas', atlasId: host } };
  const mastermind = { enabled: true, hostCardId: host };
  await board.set({ owner_user_id: 'owner', visibility: 'unlisted', title: 'A solo host', cards: [card] });
  await assert.rejects(create({ boardId }), /unavailable/);
  await board.update({ mastermind });
  const c = await ready({ boardId });
  const { view } = await call('enter', { ...c, cardId: host, returnView: true });
  assert.deepEqual(view.experts.map(x => x.cardId), [host]);
  assert.match(prompts.at(-1), /only advisor/);
  assert.doesNotMatch(prompts.at(-1), /recommend up to two/);
  const ctx = await f.mastermindVoiceContext({
    experience: 'mastermind', reviewSessionId:c.sessionId, reviewKey:c.key, reviewVersion:1,
    boardId, cardId:host, atlasId:host,
  }, null);
  assert.match(ctx, /only advisor/);
  assert.match(ctx, /lookup_review_document/);
  await call('ask', { ...c, cardId:host, question:'How can we test this?', requestId:'solo' });
  assert.match(prompts.at(-1), /only advisor/);
  assert.deepEqual((await call('synthesize', c)).synthesis.expertIds, [host]);
  await board.update({ mastermind: null });
  await assert.rejects(create({ boardId }), /unavailable/);
  await assert.rejects(call('enter', { ...c, cardId: host }), /unavailable/);
  assert.equal((await call('read', c)).hostCardId, host);
});

test('empty boards, hidden or specialized cards and stale host IDs cannot start a review', async () => {
  const boardId = 'ineligible-review', board = db.doc('boards/' + boardId);
  const card = { id: host, title: 'Hill', conversation: { provider: 'atlas', atlasId: host } };
  await board.set({ owner_user_id: 'owner', visibility: 'public', title: 'Test', mastermind: { enabled:true, hostCardId:host } });
  for (const cards of [
    [], [{id:host}], [{...card,id:'other'}], [{...card,authorOnly:true}],
    [{id:'parent',tags:['author-only'],relatedCards:[card]}],
    ...['event','interview','communitySummary','alterEgo'].map(mode =>
      [{...card,conversation:{...card.conversation,[mode]:{enabled:true}}}]),
  ]) {
    await board.update({ cards });
    await assert.rejects(create({ boardId }), /at least one regular Talking Card/);
  }
  await board.update({ cards: [{id:'parent',relatedCards:[card]}] });
  const c = await ready({ boardId });
  assert.equal((await call('read', c)).experts[0].cardId, host);
});

test('team reviews require a published board and public avatar and keep voice out of team history', async context => {
  const boardId = 'team-review', board = db.doc('boards/' + boardId);
  const card = { id: host, title: 'Hill', conversation: { provider:'atlas', atlasId:host } };
  await board.set({ team_id:'team', owner_user_id:'team:team', visibility:'private', title:'Draft',
    cards:[card], mastermind:{enabled:true,hostCardId:host} });
  await assert.rejects(create({ boardId }), /unavailable/);
  await board.update({ visibility:'public' });
  await assert.rejects(create({ boardId }, 'owner'), /unavailable/);
  await db.doc('atlases/public-guide').set({user_id:'another',is_public:true,name:'Public guide'});
  await board.update({ cards:[{...card,conversation:{...card.conversation,atlasId:'public-guide'}}] });
  const c = await ready({ boardId });
  await call('enter', { ...c, cardId:host });
  await assert.rejects(call('read', { ...c, key:'' }, 'owner'), /unavailable/);

  await db.doc('teams/team').set({status:'active'});
  await db.doc('team_published_configs/' + boardId).set({team_id:'team'});
  const { createElevenLabsVoiceSession } = require('./lib/index');
  const previousAgent = process.env.ELEVENLABS_AGENT_ID;
  process.env.ELEVENLABS_AGENT_ID = 'agent_local_fixture';
  context.after(() => {
    if (previousAgent === undefined) delete process.env.ELEVENLABS_AGENT_ID;
    else process.env.ELEVENLABS_AGENT_ID = previousAgent;
  });
  context.mock.method(globalThis, 'fetch', async () => Response.json({signed_url:'wss://example.test/solo',voices:[]}));
  const voice = await createElevenLabsVoiceSession.run({data: {
    boardId, cardId:host, atlasId:'public-guide', experience:'mastermind',
    anonymousVisitorId:'visitor_fixture_12345678', connectionType:'websocket',
    reviewSessionId:c.sessionId, reviewKey:c.key, reviewVersion:1,
  }});
  assert.match(voice.userId, /^card_/);
  assert.equal(voice.boardMemory, null);
  assert.match(voice.dynamicVariables.atlas_persona_instruction, /only advisor/);
  assert.equal((await db.doc('mastermind_reviews/' + c.sessionId + '/voices/' + voice.userId).get()).exists, true);
  assert.equal((await db.collection('team_voice_sessions').where('boardId','==',boardId).get()).empty, true);
});

test('a provider payment failure leaves verified passages usable by voice and retries text without another upload', async () => {
  const c = await ready();
  const enter = () => call('enter', { ...c, cardId:host, returnView:true });
  const q = { ...c, cardId:host, question:'What should I test first?', requestId:'retry-text' };
  writtenBlocked = true;
  try {
    const {view} = await enter();
    assert.equal(view.feedback[0].sourceOnly, true);
    assert.equal(view.feedback[0].perspective, '');
    assert.equal(view.turns.length, 0);
    const ctx = await f.mastermindVoiceContext({
      experience:'mastermind', reviewSessionId:c.sessionId, reviewKey:c.key, reviewVersion:1,
      boardId, cardId:host, atlasId:host,
    }, null);
    assert.match(ctx, /200 dollars/);
    assert.match(ctx, /Give your own assessment/);
    await assert.rejects(call('ask', q), /Switch to Voice/);
    const available = await call('ask', {...q, question:'Can you read my file?', requestId:'availability'});
    assert.match(available.answer, /200 dollars/);
    const summary = await call('synthesize', c);
    assert.equal(summary.synthesis.fallback, true);
    assert.match(summary.synthesis.text, /temporarily unavailable/);
  } finally {
    writtenBlocked = false;
  }
  const {view} = await enter();
  assert.equal(view.feedback[0].sourceOnly, undefined);
  assert.equal(view.feedback[0].discussed, true);
  assert.match(view.feedback[0].perspective, /prototype/);
  assert.equal(view.turns.filter(t => t.id === 'opening_' + host).length, 1);
  assert.match((await call('ask', q)).answer, /sunlight/);
});

test('two visitors and two reviews on one board cannot cross access; board owner and admin gain no implicit access', async () => {
  const a = await ready(),
    b = await ready();
  await assert.rejects(call('read', { ...a, key: b.key }), /unavailable/);
  await assert.rejects(call('read', { ...a, key: '' }, 'owner'), /unavailable/);
  await assert.rejects(call('read', { ...a, key: '' }, 'admin'), /unavailable/);
  await assert.rejects(call('lookup', { ...a, key: b.key, cardId: host }), /unavailable/);
});
test('only the creating account can resume without a private key', async () => {
  const c = await ready({}, 'review-owner');
  assert.equal((await call('read', { ...c, key: '' }, 'review-owner')).name, 'Maya');
  await assert.rejects(call('read', { ...c, key: '' }, 'another'), /unavailable/);
  const library = await call('list', {}, 'review-owner');
  assert(library.reviews.some((x) => x.sessionId === c.sessionId));
});
test('email view keys are read-only, version is bound, expired reviews are rejected', async () => {
  const c = await ready(),
    ref = db.doc(`mastermind_reviews/${c.sessionId}`),
    s = (await ref.get()).data();
  const view = await call('read', { ...c, key: s.viewKey });
  assert.equal(view.readOnly, true);
  await assert.rejects(
    call('ask', { ...c, key: s.viewKey, cardId: host, question: 'Hi', requestId: 'r' }),
    /unavailable/,
  );
  await assert.rejects(call('lookup', { ...c, version: 2, cardId: host }), /version/);
  await ref.update({ expiresAt: Timestamp.fromMillis(Date.now() - 1) });
  await assert.rejects(call('read', c), /expired/);
});
test('independent assessments exclude other opinions; invalid citations are discarded', async () => {
  const c = await ready();
  await call('feedback', { ...c, cardId: host });
  const before = prompts.length;
  const r = await call('feedback', { ...c, cardId: peer });
  const prompt = prompts[before];
  assert(!prompt.includes('Hill recommends'));
  assert.match(prompt, /NOT seen any other advisor/);
  assert.deepEqual(r.feedback.citations, ['p1_1']);
  assert.equal(r.feedback.discussed, false);
  const calls = prompts.length;
  await call('feedback', { ...c, cardId: peer });
  assert.equal(prompts.length, calls);
});
test('duplicate text requests are idempotent; conversations are privately persisted', async () => {
  const c = await ready();
  const request = {
    ...c,
    cardId: host,
    question: 'What is the first experiment?',
    requestId: 'stable_request',
  };
  const a = await call('ask', request),
    b = await call('ask', request);
  assert.equal(a.answer, b.answer);
  assert.equal((await call('read', c)).turns.length, 2);
  await assert.rejects(call('ask', { ...request, question: 'Changed request' }), /already used/);
});
test('synthesis includes the complete long transcript and only actual prepared perspectives', async () => {
  const c = await ready(),
    ref = db.doc(`mastermind_reviews/${c.sessionId}`);
  await call('feedback', { ...c, cardId: host });
  const batch = db.batch();
  for (let i = 1; i <= 130; i++)
    batch.set(ref.collection('turns').doc(`turn_${i}`), {
      seq: i,
      role: i % 2 ? 'user' : 'agent',
      text: i === 1 ? 'FIRST_UNIQUE_REQUIREMENT' : `Full saved discussion ${i}`,
      cardId: host,
      expert: 'hill',
    });
  batch.update(ref, { turnCount: 130, turnCharacters: 4000 });
  await batch.commit();
  const result = await call('synthesize', c);
  assert.deepEqual(result.synthesis.expertIds, [host]);
  assert.match(prompts.at(-1), /FIRST_UNIQUE_REQUIREMENT/);
  assert.match(prompts.at(-1), /Full saved discussion 130/);
  const page = await call('read', c);
  assert.equal(page.turns.length, 100);
  assert.equal((await call('read', { ...c, cursor: page.nextCursor })).turns.length, 30);
});
test('deleted or substituted board experts are rejected, including voice bindings', async () => {
  const c = await ready();
  await assert.rejects(call('feedback', { ...c, cardId: 'not-on-board' }), /no longer/);
  await assert.rejects(
    f.mastermindVoiceContext(
      {
        ...c,
        experience: 'mastermind',
        reviewSessionId: c.sessionId,
        reviewKey: c.key,
        reviewVersion: 1,
        boardId,
        cardId: host,
        atlasId: 'wrong',
      },
      null,
    ),
    /does not match/,
  );
  await db
    .doc(`boards/${boardId}`)
    .update({
      cards: [{ id: host, title: host, conversation: { provider: 'atlas', atlasId: host } }],
    });
  await assert.rejects(call('feedback', { ...c, cardId: peer }), /no longer/);
  await db
    .doc(`boards/${boardId}`)
    .update({
      cards: [host, peer].map((id) => ({
        id,
        title: id,
        conversation: { provider: 'atlas', atlasId: id },
      })),
    });
});
test('voice tool is review/card/version bound; provider transcript is verified before synthesis', async () => {
  const c = await ready(),
    ref = db.doc(`mastermind_reviews/${c.sessionId}`);
  await call('feedback', { ...c, cardId: host });
  await f.registerMastermindVoice(
    { reviewSessionId: c.sessionId, reviewKey: c.key, reviewVersion: 1, cardId: host },
    'nonce_one',
    'agent_one',
  );
  await assert.rejects(
    call('lookup', { ...c, cardId: peer, nonce: 'nonce_one' }),
    /does not match/,
  );
  globalThis.fetch = async () => ({
    ok: true,
    json: async () => ({
      user_id: 'someone_else',
      agent_id: 'agent_one',
      conversation_id: 'conv_one',
      status: 'done',
      transcript: [],
    }),
  });
  await call('voice', { ...c, nonce: 'nonce_one', conversationId: 'conv_one', ended: true });
  assert.equal((await call('read', c)).pendingVoices, 1);
  await assert.rejects(call('synthesize', c), /still syncing/);
  globalThis.fetch = async () => ({
    ok: true,
    json: async () => ({
      user_id: 'nonce_one',
      agent_id: 'agent_one',
      conversation_id: 'conv_one',
      status: 'done',
      transcript: [
        { role: 'user', message: 'VOICE_ORIGINAL_REQUIREMENT' },
        { role: 'agent', message: 'A concrete review answer.' },
      ],
    }),
  });
  await call('voice', { ...c, nonce: 'nonce_one', conversationId: 'conv_one', ended: true });
  assert.equal((await call('read', c)).pendingVoices, 0);
  const turns = await f.allReviewTurns(ref);
  assert.equal(turns[0].text, 'VOICE_ORIGINAL_REQUIREMENT');
  await call('voice', { ...c, nonce: 'nonce_one', conversationId: 'conv_one', ended: true });
  assert.equal((await f.allReviewTurns(ref)).length, 2);
  globalThis.fetch = oldFetch;
});
test('recap email uses private read-only report link and complete transcript, without original document', async () => {
  const c = await ready(),
    ref = db.doc(`mastermind_reviews/${c.sessionId}`);
  await call('ask', {
    ...c,
    cardId: host,
    question: 'Include my exact question',
    requestId: 'email_question',
  });
  await call('synthesize', c);
  await call('email', { ...c, name: 'Maya', email: 'maya@example.com', emailConsent: true });
  await f.deliverReviewEmail(ref);
  assert.equal((await call('read', c)).emailStatus, 'accepted');
  const msg = sent.at(-1);
  assert.match(msg.html, /mastermind-review/);
  const s = (await ref.get()).data();
  assert(msg.html.includes(s.viewKey));
  assert(!msg.html.includes(c.key));
  assert.equal(msg.attachments.length, 1);
  assert.match(
    Buffer.from(msg.attachments[0].content, 'base64').toString(),
    /Include my exact question/,
  );
});
test('email 4xx failure and ambiguous network failure remain visibly retryable without automatic duplicates', async () => {
  for (const [code, status] of [
    [400, 'failed'],
    [503, 'uncertain'],
  ]) {
    const c = await ready(),
      ref = db.doc(`mastermind_reviews/${c.sessionId}`);
    await call('feedback', { ...c, cardId: host });
    await call('synthesize', c);
    await call('email', { ...c, name: 'Maya', email: 'maya@example.com', emailConsent: true });
    mailFailure = code;
    await f.deliverReviewEmail(ref);
    assert.equal((await call('read', c)).emailStatus, status);
    const count = sent.length;
    await f.deliverReviewEmail(ref);
    assert.equal(sent.length, count);
  }
  mailFailure = 0;
});
test('empty/unreadable sources and ungrounded feedback fail explicitly', async () => {
  await assert.rejects(
    create({ text: 'tiny' }).then((c) => call('ingest', c)),
    /could not read enough/,
  );
  const c = await ready();
  customReply = { perspective: 'Unsupported', nextStep: 'Guess', citations: ['not-real'] };
  await assert.rejects(call('feedback', { ...c, cardId: host }), /not sufficiently grounded/);
  customReply = null;
});
test('private Firestore collections reject direct reads for guests, owners, board owners and admins', async () => {
  const env = await initializeTestEnvironment({
    projectId: 'demo-living-wiki',
    firestore: { rules: await readFile('firestore.rules', 'utf8') },
  });
  const c = await ready();
  for (const who of [null, 'owner', 'admin', 'review-owner']) {
    const client = who
      ? env.authenticatedContext(who).firestore()
      : env.unauthenticatedContext().firestore();
    await assertFails(getDoc(doc(client, 'mastermind_reviews', c.sessionId)));
    await assertFails(getDoc(doc(client, 'mastermind_reviews', c.sessionId, 'passages', 'p1_1')));
  }
  await env.cleanup();
});

test('the actual displayed opening and visitor transfer request remain in the private transcript',async()=>{
 const c=await ready();await call('feedback',{...c,cardId:host});await call('enter',{...c,cardId:host});await call('enter',{...c,cardId:host});await call('control',{...c,cardId:host,question:'Please connect me to Edison',requestId:'switch-one'});await call('control',{...c,cardId:host,question:'Please connect me to Edison',requestId:'switch-one'});const v=await call('read',c);assert.equal(v.turns.length,2);assert.match(v.turns[0].text,/prototype/);assert.equal(v.turns[1].text,'Please connect me to Edison');assert.equal(v.feedback[0].discussed,false);
});

test('a real text PDF opens the host in one model call and proves access in text and voice', async () => {
  const { PDFDocument } = require('pdf-lib');
  const pdf = await PDFDocument.create();
  // At pdf-lib's default 24pt the last word extends past the visible page.
  const layout = { x: 40, y: 700, size: 14 };
  pdf.addPage().drawText('Willow pilot. Our budget is $248 for 16 gardeners.', layout);
  pdf.addPage().drawText('A workshop will take place every Wednesday at Pine Hall.', layout);
  const bytes = Buffer.from(await pdf.save());
  const originalBucket = storage.bucket;
  const file = {
    createResumableUpload: async () => ['https://example.test/private-upload'],
    getMetadata: async () => [{ size: bytes.length }],
    download: async () => [bytes],
  };
  storage.bucket = () => ({ file: () => file });
  try {
    const c = await create({ text: '', filename: 'Willow.pdf', bytes: bytes.length });
    const before = prompts.length;
    await assert.rejects(call('ask', { ...c, cardId: host, question: 'Can you see my document?', requestId: 'early' }), /still being prepared/);
    const { view: v } = await call('ingest', { ...c, returnView: true });
    assert.equal(v.state, 'ready');
    assert.equal(v.filename, 'Willow.pdf');
    assert.equal(prompts.length, before);
    customReply = {
      brief: 'Willow workshops for gardeners.',
      perspective: 'The $248 pilot needs a definite goal.',
      nextStep: 'Recruit the gardeners.', citations: ['p1_1', 'p2_1'],
    };
    const { view: entered } = await call('enter', { ...c, cardId: host, returnView: true });
    customReply = null;
    assert.equal(prompts.length, before + 1);
    assert.match(prompts.at(-1), /Pine Hall/);
    assert.equal(thinkingLevels.at(-1), ai.ThinkingLevel.MINIMAL);
    assert.equal(entered.turns[0].text, entered.feedback[0].perspective);
    assert.match(entered.brief, /Willow workshops/);
    for (const [i, question] of ['Have you seen the document yet?', 'Can you see the PDF I uploaded?', 'Did you get my file?'].entries()) {
      const response = await call('ask', { ...c, cardId: host, question, requestId: 'proof_' + i });
      assert.match(response.answer, /Willow.pdf/);
      assert.match(response.answer, /Page 1/);
      assert.doesNotMatch(response.answer, /\.”\./);
      assert.match(response.answer, /\$248/);
    }
    assert.equal(prompts.length, before + 1);
    const ctx = await f.mastermindVoiceContext({
      experience: 'mastermind', reviewSessionId: c.sessionId, reviewKey: c.key, reviewVersion: 1,
      boardId, cardId: host, atlasId: host,
    }, null);
    assert.match(ctx, /Willow.pdf/);
    assert.match(ctx, /\$248/);
    assert.match(ctx, /lookup_review_document/);
    assert(!ctx.includes(c.key));
    await call('ask', { ...c, cardId: host, question: 'Can you read my PDF and tell me where the workshop is?', requestId: 'analysis' });
    assert.equal(prompts.length, before + 2);
    assert.equal(thinkingLevels.at(-1), undefined);
    assert.match(prompts.at(-1), /Willow.pdf/);
    assert.match(prompts.at(-1), /Pine Hall/);
    assert.equal((await call('read', c)).turns.length, 9);
  } finally {
    customReply = null;
    storage.bucket = originalBucket;
  }
});

test('a saved PDF with embedded fonts can resume after a reader crash in Node', async () => {
  const { PDFDocument } = require('pdf-lib');
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(require('@pdf-lib/fontkit'));
  const font = await pdf.embedFont(
    await readFile(new URL('../../public/assets/talkthrus/newsreader-regular.ttf', import.meta.url)),
    { subset: true },
  );
  const layout = { font, x: 40, y: 700, size: 14 };
  pdf.addPage().drawText('The materials budget is $248 for 16 gardeners.', layout);
  pdf.addPage().drawText('Registration closes on March 8 at Pine Hall.', layout);
  const bytes = Buffer.from(await pdf.save());
  const originalBucket = storage.bucket;
  let uploads = 0;
  const file = {
    createResumableUpload: async () => [`https://example.test/upload/${++uploads}`],
    getMetadata: async () => [{ size: bytes.length }],
    download: async () => [bytes],
  };
  storage.bucket = () => ({ file: () => file });
  try {
    const c = await create({ text: '', filename: 'Embedded.pdf', bytes: bytes.length });
    const ref = db.doc('mastermind_reviews/' + c.sessionId);
    await ref.update({ state: 'reading', ingestLease: { token: 'interrupted', until: Date.now() - 1 } });
    const before = prompts.length;
    const progress = [];
    const { view } = await f.mastermindReview.run(
      { data: { action: 'ingest', ...c, returnView: true }, acceptsStreaming: true },
      { sendChunk: async (item) => progress.push(item) },
    );
    assert.deepEqual(progress, [
      { stage: 'opening' },
      { stage: 'pages', completed: 0, total: 2 },
      { stage: 'pages', completed: 1, total: 2 },
      { stage: 'pages', completed: 2, total: 2 },
      { stage: 'saving' },
    ]);
    // The previous parser threw in an asynchronous font callback after returning text.
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(view.state, 'ready');
    assert.equal(view.warning, '');
    assert.equal(view.reading, false);
    assert.equal(uploads, 1);
    assert.equal(prompts.length, before);
    const passages = await f.reviewPassages(ref);
    assert.deepEqual(passages.map(p => p.location), ['Page 1', 'Page 2']);
    assert.match(passages[0].text, /\$248/);
    assert.match(passages[1].text, /March 8 at Pine Hall/);
  } finally {
    storage.bucket = originalBucket;
  }
});

test('visual reading is limited to pages needing it and preserves original numbers across batches', async () => {
  const { PDFDocument } = require('pdf-lib');
  const { readReviewDocument } = require('./lib/mastermind-document');
  const pdf = await PDFDocument.create();
  pdf.addPage().drawText('This first page contains native text only.');
  for (let i = 0; i < 7; i++) {
    const page = pdf.addPage();
    page.drawText('This illustration needs visual reading too.');
    page.drawRectangle({x:20, y:80, height:80, width:120});
  }
  pdf.addPage().drawText('Last page, plain text with a project deadline.');
  const sizes = [], progress = [];
  const result = await readReviewDocument(Buffer.from(await pdf.save()), 'pdf', async (_, media) => {
    const part = await PDFDocument.load(Buffer.from(media.data, 'base64'));
    const count = part.getPageCount();
    sizes.push(count);
    return {warning:'None', pages: Array.from({length:count},(_,i)=>({page:i+1, text:i === 1 ? '' : 'A rectangular diagram on this page.'}))};
  }, update => progress.push(update));
  assert.deepEqual(sizes.sort(), [1, 3, 3]);
  assert.equal(result.passages.length, 9);
  assert.equal(result.warning, '');
  assert.match(result.passages[2].text, /This illustration needs visual reading too/);
  assert.match(result.passages[1].text, /rectangular diagram/);
  const visual = progress.filter(p => p.stage === 'visual');
  assert.equal(visual.length, 4);
  assert.equal(visual[0].completed, 2);
  assert.equal(visual.at(-1).completed, 9);
  assert.ok(visual.every((p,i) => p.total === 9 && (!i || p.completed > visual[i-1].completed)));
  assert.equal(result.passages.at(-2).location, 'Page 8');
  assert.equal(result.passages.at(-1).id, 'p9_1');
  assert.match(result.passages.at(-1).text, /deadline/);
  while (pdf.getPageCount() < 61) pdf.addPage();
  await assert.rejects(readReviewDocument(Buffer.from(await pdf.save()), 'pdf', async () => assert.fail('oversized file sent to model')), /60 pages/);
});

test('a 503 retries only the affected group, retaining page numbers and warnings for blank scans', async () => {
  const { PDFDocument } = require('pdf-lib');
  const { readReviewDocument } = require('./lib/mastermind-document');
  const pdf = await PDFDocument.create();
  for (let i = 0; i < 4; i++) pdf.addPage().drawRectangle({ width: 45, height: 60 });
  const batches = [], progress = [];
  const result = await readReviewDocument(Buffer.from(await pdf.save()), 'pdf', async (_,media) => {
    const count = (await PDFDocument.load(Buffer.from(media.data,'base64'))).getPageCount();
    batches.push(count);
    if (count === 1 && batches.filter(n => n === 1).length === 1) throw { status: 503 };
    return {pages: Array.from({length: count},(_,i) => ({page:i+1, text:i === 1 ? '' : 'Scanned project details from the submitted page.'}))};
  }, p => progress.push(p));
  assert.deepEqual(batches.sort(), [1,1,3]);
  assert.ok(progress.some(p => p.stage === 'retry'));
  assert.match(result.warning, /not readable: 2/);
  assert.equal(result.passages.at(-1).location, 'Page 4');
});

test('visual outages retain available text with a warning and never claim to have read an unavailable scan', async () => {
  const { PDFDocument } = require('pdf-lib');
  const { readReviewDocument } = require('./lib/mastermind-document');
  const pdf = await PDFDocument.create();
  const page=pdf.addPage();
  page.drawText('The verified budget is 235 dollars.');
  page.drawRectangle({width:80,height:50});
  const unavailable = async () => {throw {code:'unavailable'};};
  const result=await readReviewDocument(Buffer.from(await pdf.save()),'pdf',unavailable);
  assert.match(result.passages[0].text,/235 dollars/);
  assert.match(result.warning,/Only the text/);
  const blocked = async () => {throw {status:402};};
  const textOnly = await readReviewDocument(Buffer.from(await pdf.save()),'pdf',blocked);
  assert.match(textOnly.passages[0].text,/235 dollars/);
  assert.match(textOnly.warning,/Only the text/);
  await assert.rejects(readReviewDocument(Buffer.from('test'),'png',blocked), /paste the text/);
  await assert.rejects(readReviewDocument(Buffer.from('test'),'png',unavailable), /Retry reading/);
});

test('private advisor transfer streams only processing stages and reuses the opening', async () => {
  const c = await ready();
  const updates = [];
  const enter = () => f.mastermindReview.run(
    { data: { ...c, action: 'enter', cardId: peer, returnView: true }, acceptsStreaming: true },
    { sendChunk: async p => updates.push(p) }
  );
  await enter();
  assert.deepEqual(updates, [{stage:'opening'},{stage:'assessment'},{stage:'joining'}]);
  updates.length=0;
  const {view} = await enter();
  assert.deepEqual(updates, [{stage:'opening'},{stage:'joining'}]);
  assert.equal(view.turns.length,1);
});

test('recap excerpts are sliced on the server, limited to the chosen receipt and never grant access to the file', async () => {
  const c=await ready({text:'First private paragraph for testing.\n\nA budget of 300 dollars. Other unrelated content.'});
  const ref=db.doc('mastermind_reviews/'+c.sessionId);
  await call('enter',{...c,cardId:host});
  const q={...c,cardId:host,question:'Where is the budget? Look at https://example.org/books.',requestId:'source_question'};
  const a=await call('ask',q);
  assert.deepEqual(a.citations,['p1_1']);
  assert.deepEqual((await call('ask',q)).citations,a.citations);
  await call('synthesize',c);
  const send={...c,name:'Maya',email:'maya@example.com',emailConsent:true};
  const excerpt={id:'p2_1',start:12,length:11,text:'untrusted replacement'};
  for(const bad of [{...excerpt,start:-1},{...excerpt,id:'bad'}, {...excerpt,length:500}])
    await assert.rejects(call('email',{...send,excerpts:[bad]}),/excerpt/);
  await call('email',{...send,excerpts:[excerpt]});
  await f.deliverReviewEmail(ref);
  const msg=sent.at(-1);
  assert.match(msg.html,/300 dollars/);
  assert.match(msg.html,/What should you test first/);
  assert.match(msg.html,/Design it/);
  assert.doesNotMatch(msg.html,/Timing remains open/);
  assert.doesNotMatch(msg.html,/untrusted replacement|Other unrelated content/);
  assert.match(msg.html,/href="https:\/\/example.org\/books"/);
  assert.equal(msg.trackingSettings.clickTracking.enable,false);
  const link=new URL(msg.text.split('\n').find(line=>line.includes('&passage=')));
  const {k,receipt,passage}=Object.fromEntries(new URLSearchParams(link.hash.slice(1)));
  assert.equal(passage,'p2_1');
  assert.notEqual(k,c.key);
  assert.deepEqual((await call('sources',c)).passages.map(p=>p.id),['p1_1','p2_1']);
  const guest={...c,key:k,receipt};
  const view=await call('read',guest);
  assert.equal(view.readOnly,true);
  assert.equal(view.excerpts.length,1);
  assert.ok(msg.html.includes('/assets/recaps/v1/' + view.synthesis.visual.art + '.jpg'));
  assert.equal(view.synthesis.visual.question,'How would you recognize success?');
  assert.equal(view.excerpts[0].text,'300 dollars');
  assert.equal(view.passages,undefined);
  assert.equal(view.email,'');
  await assert.rejects(call('sources',guest));
  await assert.rejects(call('lookup',{...guest,cardId:host}));
  const wrong=await call('read',{...guest,receipt:'0'.repeat(64)});
  assert.deepEqual(wrong.excerpts,[]);
  await call('email',{...send,retry:true,excerpts:[]});
  await f.deliverReviewEmail(ref);
  assert.doesNotMatch(sent.at(-1).text,/&receipt=|300 dollars/);
  assert.equal((await call('read',guest)).excerpts[0].text,'300 dollars');
});

test('queues instantly without a summary, falls back after provider deadline and deduplicates attempts',async()=>{
  const c=await ready(),ref=db.doc('mastermind_reviews/'+c.sessionId);
  await call('enter',{...c,cardId:host});
  const req={...c,emailConsent:true,name:'Guest',email:'test@example.org',requestId:'fast_email'};
  const before=prompts.length,count=sent.length;
  await assert.rejects(call('email',{...req,emailConsent:false}),/confirm/);
  await call('email',req);
  assert.equal(prompts.length,before);
  assert.equal((await call('read',c)).emailStatus,'queued');
  try{
    summaryTimeout=true;
    await f.deliverReviewEmail(ref);
    assert.equal(prompts.length,before+1);
    const result=await call('read',c);
    assert.equal(result.synthesis.fallback,true);
    assert.equal(result.emailStatus,'accepted');
    assert.match(sent.at(-1).text,/Build a small prototype/);
    assert.equal(sent.at(-1).attachments.length,1);
    await call('email',{...req,retry:true});
    await f.deliverReviewEmail(ref);
    assert.equal(sent.length,count+1);
    assert.equal((await call('synthesize',c)).synthesis.fallback,true);
  } finally {summaryTimeout=false;}
  assert.equal((await call('synthesize',c)).synthesis.fallback,undefined);
});

test('a queued recap waits for a verified closing recording and rejects later discussion',async()=>{
  const c=await ready(),ref=db.doc('mastermind_reviews/'+c.sessionId);
  await call('enter',{...c,cardId:host});
  await f.registerMastermindVoice({reviewSessionId:c.sessionId,reviewKey:c.key,reviewVersion:1,cardId:host},'closing_voice','agent_one');
  const voice={...c,nonce:'closing_voice',conversationId:'closing_call',ended:true,background:true};
  const req={...c,emailConsent:true,name:'Guest',email:'test@example.org',requestId:'voice_request'};
  const count=sent.length;
  globalThis.fetch=async()=>{throw new Error('must defer');};
  try {
    assert.equal((await call('voice',voice)).pending,true);
    await call('email',req);
    assert.equal(sent.length,count);
    globalThis.fetch=async()=>({ok:true,json:async()=>({user_id:'closing_voice',agent_id:'agent_one',conversation_id:'closing_call',status:'done',transcript:[{role:'user',message:'The final recording.'}]})});
    await f.deliverReviewEmail(ref);
    assert.equal(sent.length,count+1);
    assert.match(Buffer.from(sent.at(-1).attachments[0].content,'base64').toString(),/final recording/);
    await call('email',{...req,retry:true,requestId:'another_copy'});
    await call('ask',{...c,cardId:host,question:'New private topic',requestId:'after_queue'});
    await f.deliverReviewEmail(ref);
    assert.equal(sent.length,count+1);
    assert.equal((await call('read',c)).emailStatus,'failed');
  } finally {globalThis.fetch=oldFetch;}
});


test('tracks the current message only, checks delivery privately and sends again only on request', async () => {
  const c = await ready(), ref = db.doc('mastermind_reviews/' + c.sessionId);
  await call('enter', { ...c, cardId: host });
  const req = { ...c, emailConsent: true, name: 'Guest', email: 'test@example.org', requestId: 'delivery_one' };
  const count = sent.length;
  await call('email', req);
  assert.equal((await call('emailStatus', c)).emailStatus, 'queued');
  await f.deliverReviewEmail(ref);
  const s = (await ref.get()).data();
  const guest = { ...c, key: s.viewKey };
  assert.equal((await call('read', guest)).emailStatus, 'none');
  await assert.rejects(call('emailStatus', guest));
  const check = async (id, status) => {
    await ref.update({ emailCheckAt: Timestamp.fromMillis(Date.now() - 1000) });
    globalThis.fetch = async () => ({
      ok: true, json: async () => ({ messages: [{ msg_id: id + '.filter123', status }] }),
    });
    return call('emailStatus', c);
  };
  try {
    assert.equal((await check(s.emailMessageId+'other', 'delivered')).emailStatus, 'accepted');
    const result = await check(s.emailMessageId, 'delivered');
    assert.equal(result.emailStatus, 'delivered');
    assert.equal(result.emailRequestId, req.requestId);
    assert.ok(result.emailRequestedAt > 0);
    assert.equal(result.emailChecking, false);
    assert.equal(result.emailMessageId, undefined);
    await call('email', req);
    await f.deliverReviewEmail(ref);
    assert.equal(sent.length, count + 1);
    await call('email', { ...req, requestId: 'delivery_two', retry: true });
    await f.deliverReviewEmail(ref);
    const newId = (await ref.get()).get('emailMessageId');
    assert.notEqual(newId, s.emailMessageId);
    assert.equal((await check(s.emailMessageId, 'delivered')).emailStatus, 'accepted');
    assert.equal((await check(newId, 'not_delivered')).emailStatus, 'failed');
    assert.equal(sent.length, count + 2);
  } finally {
    globalThis.fetch = oldFetch;
  }
});
