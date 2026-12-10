import assert from 'node:assert/strict';
import { before, after, test } from 'node:test';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { initializeTestEnvironment, assertFails } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc } from 'firebase/firestore';
const require = createRequire(new URL('../../functions/package.json', import.meta.url));
process.env.GCLOUD_PROJECT = 'demo-living-wiki';
process.env.GEMINI_API_KEY = 'test-no-network';
process.env.SENDGRID_API_KEY = 'SG.test-no-network';
const { db, storage } = require('./lib/firebase');
const { Timestamp } = require('firebase-admin/firestore');
const sharp = require('sharp');
const genai = require('@google/genai');
const OriginalAI = genai.GoogleGenAI;
let modelReply = {},
  modelCalls = 0;
genai.GoogleGenAI = class {
  models = {
    generateContent: async () => {
      modelCalls++;
      return { text: JSON.stringify(modelReply) };
    },
  };
};
const gemini = require('./lib/gemini');
let generated = 0;
let saveHook;
let lastArtworkCall;
gemini.generateBoardCardImageAsset = async (...args) => {
  lastArtworkCall = args;
  generated++;
  return {
    base64: (
      await sharp({ create: { width: 400, height: 600, channels: 3, background: '#c6a46a' } })
        .jpeg()
        .toBuffer()
    ).toString('base64'),
    mimeType: 'image/jpeg',
    model: 'nano-banana-test',
  };
};
const mail = require('@sendgrid/mail');
const originalSend = mail.send;
let emailed = 0;
let rejectMail = false;
mail.send = async (message) => {
  emailed++;
  assert.equal(message.to, 'guest@example.org');
  assert.equal(message.attachments.length, 1);
  assert.match(message.html, /cid:alter-ego-frame/);
  const {
    classes: { Mail },
  } = require('@sendgrid/helpers');
  const wire = Mail.create(message).toJSON();
  assert.equal(wire.attachments[0].content_id, 'alter-ego-frame');
  assert.equal(wire.attachments[0].contentId, undefined);
  if (rejectMail) throw { code: 400 };
  return [{ statusCode: 202 }, {}];
};
const files = new Map();
const oldBucket = storage.bucket;
storage.bucket = () => ({
  file: (p) => ({
    save: async (b) => { if(saveHook) await saveHook(p,b); files.set(p,b); },
    download: async () => {
      assert(files.has(p), p);
      return [files.get(p)];
    },
    delete: async () => files.delete(p),
  }),
  deleteFiles: async ({ prefix }) => {
    for (const p of files.keys()) if (p.startsWith(prefix)) files.delete(p);
  },
});
const f = require('./lib/alter-ego-functions');
const { ALTER_EGO_DEFAULTS } = require('./lib/alter-ego-model');
const target = { boardId: 'ego-test-board', cardId: 'ego-test-card' };
const key = 'a'.repeat(64);
const hash = (v) => createHash('sha256').update(v).digest('hex');
const call = (fn, data, uid) =>
  fn.run({ data, auth: uid ? { uid } : undefined, rawRequest: { ip: '192.0.2.101' } });
const profile = {
  nickname: 'The Fixer',
  role: 'Fictional connector',
  description: 'A fictional character who adapts and makes friends.',
  traits: ['Charm', 'Strategy', 'Creativity', 'People', 'Risk', 'Composure'].map((label) => ({
    label,
    value: 88,
  })),
  moves: ['Finds common ground', 'Keeps the team together', 'Adapts the plan'],
  portraitBrief: 'One person in a Jazz Age suit on the Boardwalk.',
};
const turns = ALTER_EGO_DEFAULTS.questions.flatMap((q) => [
  { role: 'agent', text: q.text },
  { role: 'user', text: 'I would talk to people and calmly plan together.' },
]);
let credential;
before(async () => {
  assert(process.env.FIRESTORE_EMULATOR_HOST, 'Never use production');
  await db
    .doc('atlases/ego-test-atlas')
    .set({ user_id: 'ego-owner', is_public: false, name: 'Nucky' });
  await db.doc('boards/ego-test-board').set({
    owner_user_id: 'ego-owner',
    visibility: 'public',
    cards: [
      {
        id: target.cardId,
        title: 'Nucky',
        imageUrl: 'https://example.org/host.jpg',
        conversation: {
          provider: 'atlas',
          atlasId: 'ego-test-atlas',
          alterEgo: ALTER_EGO_DEFAULTS,
        },
      },
    ],
  });
});
after(async () => {
  genai.GoogleGenAI = OriginalAI;
  mail.send = originalSend;
  storage.bucket = oldBucket;
  for (const doc of (await db.collection('alter_ego_sessions').get()).docs) await doc.ref.delete();
  await db.doc('boards/ego-test-board').delete();
  await db.doc('atlases/ego-test-atlas').delete();
});
test('upload requires explicit consent and card access before processing', async () => {
  const photo =
    'data:image/jpeg;base64,' +
    (
      await sharp({ create: { width: 50, height: 60, channels: 3, background: '#ac8' } })
        .jpeg()
        .toBuffer()
    ).toString('base64');
  await assert.rejects(
    call(f.createAlterEgoSession, { ...target, name: 'Alex', photo, consent: false }),
    { code: 'failed-precondition' },
  );
  assert.equal(files.size, 0);
  await db.doc('boards/ego-test-board').update({ visibility: 'private' });
  await assert.rejects(
    call(f.createAlterEgoSession, {
      ...target,
      name: 'Alex',
      photo,
      consent: true,
      consentVersion: 1, publicationConsent: true, publicationConsentVersion: 1,
    }),
    { code: 'permission-denied' },
  );
  await db.doc('boards/ego-test-board').update({ visibility: 'public' });
  credential = await call(f.createAlterEgoSession, {
    ...target,
    name: 'Alex',
    photo,
    consent: true,
    consentVersion: 1, publicationConsent: true, publicationConsentVersion: 1,
  });
  const record = (await db.doc(`alter_ego_sessions/${credential.sessionId}`).get()).data();
  assert.equal(record.keyHash, hash(credential.key));
  assert.equal(record.key, undefined);
  assert.equal(record.email, undefined);
  assert.equal(record.consentVersion, 1);
  assert(files.has(`alter-ego-private/${credential.sessionId}/original.jpg`));
});
test('private session tokens cannot be forged, listed directly or used for another card', async () => {
  await assert.rejects(call(f.readAlterEgoSession, { ...credential, key }), { code: 'not-found' });
  await assert.rejects(f.alterEgoVoiceContext({ ...target, atlasId: 'ego-test-atlas' }, null), {
    code: 'not-found',
  });
  assert.match(
    await f.alterEgoVoiceContext(
      {
        ...target,
        atlasId: 'ego-test-atlas',
        alterEgoSessionId: credential.sessionId,
        alterEgoKey: credential.key,
      },
      null,
    ),
    /approved questions/i,
  );
  const env = await initializeTestEnvironment({
    projectId: 'demo-living-wiki',
    firestore: { rules: await readFile('firestore.rules', 'utf8') },
  });
  for (const context of [env.unauthenticatedContext(), env.authenticatedContext('ego-owner')]) {
    await assertFails(getDoc(doc(context.firestore(), 'alter_ego_sessions', credential.sessionId)));
    await assertFails(
      setDoc(doc(context.firestore(), 'alter_ego_sessions', 'forged'), { keyHash: hash(key) }),
    );
  }
  await env.cleanup();
});
test('fixed text questions advance once when a request is retried', async () => {
  modelReply = { reaction: 'An interesting choice.' };
  const request = {
    ...credential,
    answer: 'I would introduce myself and listen.',
    requestId: 'same-request',
  };
  const first = await call(f.askAlterEgo, request);
  const calls = modelCalls;
  assert.equal(first.questionIndex, 1);
  assert.match(first.answer, /unexpected opportunity/);
  assert.deepEqual(await call(f.askAlterEgo, request), first);
  assert.equal(modelCalls, calls);
  const resumed = await call(f.readAlterEgoSession, { ...credential, includeInterview: true });
  assert.deepEqual(resumed.turns[0], { role: 'agent', text: ALTER_EGO_DEFAULTS.questions[0].text });
  assert.equal(resumed.turns.length, 3);
});
test('paused voice answers resume privately against the frozen question edition', async () => {
  modelReply = { coveredQuestionIds: ['arrival', 'opportunity'] };
  const saved = await call(f.saveAlterEgoInterview, { ...credential, turns });
  assert.equal(saved.missingQuestions.length, 4);
  const resumed = await call(f.readAlterEgoSession, { ...credential, includeInterview: true });
  assert.equal(resumed.questionIndex, 2);
  assert.deepEqual(resumed.turns, turns);
  assert.match(
    await f.alterEgoVoiceContext(
      {
        ...target,
        atlasId: 'ego-test-atlas',
        alterEgoSessionId: credential.sessionId,
        alterEgoKey: credential.key,
      },
      null,
    ),
    /Already discussed/,
  );
});
test('missing answers block rendering; a complete interview queues exactly one job', async () => {
  modelReply = { coveredQuestionIds: ['arrival'] };
  await assert.rejects(
    call(f.completeAlterEgoInterview, { ...credential, email: 'guest@example.org', turns }),
    (e) => e.code === 'failed-precondition' && e.details.missingQuestions.length === 5,
  );
  assert.equal(generated, 0);
  modelReply = { coveredQuestionIds: ALTER_EGO_DEFAULTS.questions.map((q) => q.id), profile };
  assert.equal(
    (await call(f.completeAlterEgoInterview, { ...credential, email: 'guest@example.org', turns }))
      .status,
    'queued',
  );
  const ref = db.doc(`alter_ego_sessions/${credential.sessionId}`);
  const queued = (await ref.get()).data();
  const calls = modelCalls;
  assert.equal(
    (await call(f.completeAlterEgoInterview, { ...credential, email: 'other@example.org', turns }))
      .status,
    'queued',
  );
  assert.equal(modelCalls, calls);
  assert.equal((await ref.get()).data().email, 'guest@example.org');
  const event = {
    data: { before: { data: () => ({ status: 'interview' }) }, after: { ref, data: () => queued } },
  };
  await f.generateAlterEgoSouvenir.run(event);
  await f.generateAlterEgoSouvenir.run(event);
  assert.equal(generated, 1);
  assert.equal(emailed, 1);
  const ready = (await ref.get()).data();
  assert.equal(ready.status, 'ready');
  assert.equal(ready.emailStatus, 'sent');
  assert.equal(ready.cardBrandVersion, 1);
  assert.equal(ready.turns, undefined);
  assert.equal(ready.email, undefined);
  assert.equal(ready.deliveryKey, undefined);
  assert(!files.has(`alter-ego-private/${ref.id}/original.jpg`));
  const result = await call(f.readAlterEgoSession, { ...credential, includeImages: true });
  assert.match(result.images.combined, /^data:image\/png;base64,/);
  assert.equal(result.keyHash, undefined);
  assert.equal(result.viewKeyHash, undefined);
  await ref.update({ cardBrandVersion: 0 });
  const legacy = await call(f.readAlterEgoSession, { ...credential, includeImages: true });
  assert(
    (
      await sharp(Buffer.from(legacy.images.front.split(',')[1], 'base64'))
        .raw()
        .toBuffer()
    ).equals(
      await sharp(Buffer.from(result.images.front.split(',')[1], 'base64'))
        .raw()
        .toBuffer(),
    ),
  );
  assert.equal(
    (await ref.get()).data().cardBrandVersion,
    0,
    'Viewing an older card does not overwrite private stored assets',
  );
});
test('a rejected email retries the existing card without rerendering or losing its private link', async () => {
  const photo =
    'data:image/jpeg;base64,' +
    (
      await sharp({ create: { width: 40, height: 40, channels: 3, background: '#c6a46a' } })
        .jpeg()
        .toBuffer()
    ).toString('base64');
  const c = await call(f.createAlterEgoSession, {
    ...target,
    name: 'Alex',
    photo,
    consent: true,
    consentVersion: 1, publicationConsent: true, publicationConsentVersion: 1,
  });
  modelReply = { coveredQuestionIds: ALTER_EGO_DEFAULTS.questions.map((q) => q.id), profile };
  await call(f.completeAlterEgoInterview, { ...c, email: 'guest@example.org', turns });
  const ref = db.doc(`alter_ego_sessions/${c.sessionId}`);
  const queued = (await ref.get()).data();
  rejectMail = true;
  await f.generateAlterEgoSouvenir.run({
    data: { before: { data: () => ({ status: 'interview' }) }, after: { ref, data: () => queued } },
  });
  rejectMail = false;
  const failed = (await ref.get()).data();
  assert.equal(failed.status, 'ready');
  assert.equal(failed.emailStatus, 'failed');
  assert(failed.deliveryKey);
  assert.equal(failed.email, 'guest@example.org');
  const renders = generated;
  await ref.update({ cardBrandVersion: 0 });
  const retried = await call(f.retryAlterEgoEmail, c);
  assert.equal(retried.status, 'sent');
  assert.equal(generated, renders);
  const sent = (await ref.get()).data();
  assert.equal(sent.email, undefined);
  assert.equal(sent.deliveryKey, undefined);
  assert.equal(sent.viewKeyHash, failed.viewKeyHash);
  await call(f.deleteAlterEgoSession, c);
});
test('deletion revokes the capability and removes all private assets', async () => {
  await call(f.deleteAlterEgoSession, credential);
  await assert.rejects(call(f.readAlterEgoSession, credential), { code: 'not-found' });
  assert.equal([...files.keys()].filter((p) => p.includes(credential.sessionId)).length, 0);
  const record = (await db.doc(`alter_ego_sessions/${credential.sessionId}`).get()).data();
  assert.deepEqual(Object.keys(record).sort(), ['expiresAt', 'status']);
});

test('creator references require edit permission and cannot borrow another private board’s assets', async () => {
  const design = require('./lib/alter-ego-design');
  const base64 = (
    await sharp({ create: { width: 80, height: 100, channels: 3, background: '#456a5b' } })
      .png()
      .toBuffer()
  ).toString('base64');
  await assert.rejects(
    call(design.alterEgoDesign, { action: 'upload', boardId: target.boardId, base64 }),
    { code: 'unauthenticated' },
  );
  await assert.rejects(
    call(
      design.alterEgoDesign,
      { action: 'upload', boardId: target.boardId, base64 },
      'someone-else',
    ),
    { code: 'permission-denied' },
  );
  await db
    .doc('boards/ego-foreign-board')
    .set({ owner_user_id: 'someone-else', visibility: 'private', cards: [] });
  try {
    await assert.rejects(
      design.readAlterEgoDesignReference(target.boardId, {
        boardId: 'ego-foreign-board',
        id: 'd'.repeat(64),
      }),
      { code: 'permission-denied' },
    );
  } finally {
    await db.doc('boards/ego-foreign-board').delete();
  }
});
test('custom sessions freeze the reference, preserve likeness input, and deliver matching branded front/back assets', async () => {
  const design = require('./lib/alter-ego-design');
  const base64 = (
    await sharp({ create: { width: 80, height: 100, channels: 3, background: '#385e4b' } })
      .png()
      .toBuffer()
  ).toString('base64');
  const uploaded = await call(
    design.alterEgoDesign,
    { action: 'upload', boardId: target.boardId, base64 },
    'ego-owner',
  );
  const boardRef = db.doc('boards/' + target.boardId);
  const before = (await boardRef.get()).data();
  const settings = {
    ...ALTER_EGO_DEFAULTS,
    portraitStyle: 'Mona Lisa-inspired painting',
    design: { mode: 'custom', frame: 'match', reference: uploaded.reference },
  };
  await boardRef.update({
    cards: before.cards.map((c) => ({
      ...c,
      conversation: { ...c.conversation, alterEgo: settings },
    })),
  });
  const photo =
    'data:image/jpeg;base64,' +
    (
      await sharp({ create: { width: 60, height: 80, channels: 3, background: '#c59983' } })
        .jpeg()
        .toBuffer()
    ).toString('base64');
  await assert.rejects(
    call(f.createAlterEgoSession, { ...target, name: 'Alex', consent: true, consentVersion: 1, publicationConsent:true, publicationConsentVersion:1 }),
    { code: 'invalid-argument' },
  );
  const c = await call(f.createAlterEgoSession, {
    ...target,
    name: 'Alex',
    photo,
    consent: true,
    consentVersion: 1, publicationConsent: true, publicationConsentVersion: 1,
  });
  const prefix = `alter-ego-private/${c.sessionId}/`;
  assert(files.has(prefix + 'style-reference.jpg'));
  const frozen = Buffer.from(files.get(prefix + 'style-reference.jpg'));
  await boardRef.update({ cards: before.cards });
  files.delete(`alter-ego-designs/${target.boardId}/${uploaded.reference.id}.jpg`);
  modelReply = { coveredQuestionIds: settings.questions.map((q) => q.id), profile };
  await call(f.completeAlterEgoInterview, { ...c, email: 'guest@example.org', turns });
  const ref = db.doc(`alter_ego_sessions/${c.sessionId}`);
  const queued = (await ref.get()).data();
  await f.generateAlterEgoSouvenir.run({
    data: { before: { data: () => ({ status: 'interview' }) }, after: { ref, data: () => queued } },
  });
  const ready = (await ref.get()).data();
  assert.equal(ready.status, 'ready');
  assert.equal(ready.emailStatus, 'sent');
  assert(ready.designPalette);
  assert.equal(ready.settings.portraitStyle, settings.portraitStyle);
  assert(Buffer.from(lastArtworkCall[2].references[0].base64, 'base64').equals(frozen));
  assert.notEqual(lastArtworkCall[1].base64, lastArtworkCall[2].references[0].base64);
  assert.match(lastArtworkCall[0], /Image 1.*likeness/);
  assert.match(lastArtworkCall[0], /Image 2.*STYLE/);
  assert(!files.has(prefix + 'original.jpg'));
  assert(!files.has(prefix + 'style-reference.jpg'));
  const result = await call(f.readAlterEgoSession, { ...c, includeImages: true });
  await ref.update({ cardBrandVersion: 0 });
  const reopened = await call(f.readAlterEgoSession, { ...c, includeImages: true });
  assert.deepEqual(
    await sharp(Buffer.from(reopened.images.front.split(',')[1], 'base64'))
      .raw()
      .toBuffer(),
    await sharp(Buffer.from(result.images.front.split(',')[1], 'base64'))
      .raw()
      .toBuffer(),
  );
  await call(f.deleteAlterEgoSession, c);
});
test('an explicit sample preview never creates a visitor session or sends an email', async () => {
  const { alterEgoDesign } = require('./lib/alter-ego-design');
  const sessionCount = (await db.collection('alter_ego_sessions').get()).size;
  const emails = emailed;
  const result = await call(
    alterEgoDesign,
    {
      action: 'preview',
      boardId: target.boardId,
      settings: {
        ...ALTER_EGO_DEFAULTS,
        portraitStyle: 'Renaissance painting',
        design: { mode: 'custom', frame: 'match' },
      },
    },
    'ego-owner',
  );
  const meta = await sharp(Buffer.from(result.image.split(',')[1], 'base64')).metadata();
  assert.equal(meta.width, 1488);
  assert.equal(meta.height, 1048);
  assert.equal((await db.collection('alter_ego_sessions').get()).size, sessionCount);
  assert.equal(emailed, emails);
  assert.equal(lastArtworkCall[1], undefined);
  assert.match(lastArtworkCall[0], /entirely fictional adult/);
});

const publications = require('./lib/alter-ego-board-cards');
async function readyPublication(label, consent = true) {
  const sessionId = `publication-session-${label}`, publicationId = `publication-card-${label}`;
  const portrait = await sharp({create:{width:80,height:110,channels:3,background:'#85684a'}}).png().toBuffer();
  for (const side of ['front','back']) files.set(`alter-ego-private/${sessionId}/${side}.png`,portrait);
  await db.doc(`alter_ego_sessions/${sessionId}`).set({ ...target, status:'ready', publicationId,
    ...(consent?{publicationConsentVersion:1}:{}), publicationRemovalKey:key, settings:ALTER_EGO_DEFAULTS,
    hostName:'Nucky', profile:{...profile,name:'Alex'}, expiresAt:Timestamp.fromMillis(Date.now()+86400000) });
  await db.doc(`alter_ego_publications/${publicationId}`).set({boardId:target.boardId,sessionId,status:'awaiting',removalKeyHash:hash(key)});
  return {sessionId,publicationId};
}
test('publication requires its own acknowledgement before any photo is saved',async()=>{
  const count=files.size;
  await assert.rejects(call(f.createAlterEgoSession,{...target,name:'Alex',consent:true,consentVersion:1}),{code:'failed-precondition'});
  assert.equal(files.size,count);
});
test('a finished souvenir publishes once, leaves normal board edits intact, and exposes no private session fields',async()=>{
  const {sessionId,publicationId}=await readyPublication('once');
  const board=db.doc(`boards/${target.boardId}`);await board.update({description:'Concurrent admin edit'});
  const count=generated;
  await Promise.all([publications.publishAlterEgo(sessionId),publications.publishAlterEgo(sessionId)]);
  await publications.publishAlterEgo(sessionId);
  const published=await db.doc(`boards/${target.boardId}/alter_ego_cards/${publicationId}`).get();assert(published.exists);
  assert.equal((await board.get()).get('description'),'Concurrent admin edit');
  assert.equal(generated,count,'Publication never generates another portrait');
  const page=await call(publications.alterEgoBoardCards,{action:'list',boardId:target.boardId});
  const card=page.cards.find(c=>c.id===publicationId);assert(card);assert.equal(card.profile.name,'Alex');
  for(const field of ['email','key','keyHash','removalKeyHash','publicationRemovalKey','sessionId','turns'])assert.equal(card[field],undefined);
  const image=await call(publications.alterEgoBoardCards,{action:'read',boardId:target.boardId,cardId:publicationId});assert.match(image.front,/^data:image\/jpeg/);
  const full=await call(publications.alterEgoBoardCards,{action:'read',boardId:target.boardId,cardId:publicationId,full:true});assert.match(full.back,/^data:image\/png/);
  assert.equal((await db.doc(`alter_ego_sessions/${sessionId}`).get()).get('publicationStatus'),'published');
});
test('private board images require access and only admins can remove entries',async()=>{
  const {sessionId,publicationId}=await readyPublication('private');await publications.publishAlterEgo(sessionId);
  const board=db.doc(`boards/${target.boardId}`);await board.update({visibility:'private'});
  for(const action of ['list','detail','read','remove'])await assert.rejects(call(publications.alterEgoBoardCards,{action,boardId:target.boardId,cardId:publicationId}),{code:'permission-denied'});
  assert((await call(publications.alterEgoBoardCards,{action:'list',boardId:target.boardId},'ego-owner')).cards.length);
  await call(publications.alterEgoBoardCards,{action:'remove',boardId:target.boardId,cardId:publicationId},'ego-owner');
  assert(!(await db.doc(`boards/${target.boardId}/alter_ego_cards/${publicationId}`).get()).exists);
  await publications.publishAlterEgo(sessionId);assert(!(await db.doc(`boards/${target.boardId}/alter_ego_cards/${publicationId}`).get()).exists);
  assert(![...files.keys()].some(p=>p.startsWith(`alter-ego-board/${target.boardId}/${publicationId}/`)));
  await board.update({visibility:'public'});
});
test('private-session expiry keeps board images, and the guest removal capability outlives that session',async()=>{
  const {sessionId,publicationId}=await readyPublication('expiry');await publications.publishAlterEgo(sessionId);
  const session=db.doc(`alter_ego_sessions/${sessionId}`);await session.update({expiresAt:Timestamp.fromMillis(Date.now()-1000)});
  await f.cleanupAlterEgoSessions.run({});assert(!(await session.get()).exists);
  assert((await db.doc(`boards/${target.boardId}/alter_ego_cards/${publicationId}`).get()).exists);
  await assert.rejects(call(publications.alterEgoBoardCards,{action:'withdraw',publicationId,key:'b'.repeat(64)}),{code:'not-found'});
  await call(publications.alterEgoBoardCards,{action:'withdraw',publicationId,key});
  await publications.retryAlterEgoPublications.run({});
  await call(publications.alterEgoBoardCards,{action:'withdraw',publicationId,key});
  assert(!(await db.doc(`boards/${target.boardId}/alter_ego_cards/${publicationId}`).get()).exists);
  assert(![...files.keys()].some(p=>p.startsWith(`alter-ego-board/${target.boardId}/${publicationId}/`)));
});
test('deletion during asset copying prevents an in-flight publisher from resurrecting a card',async()=>{
  const {sessionId,publicationId}=await readyPublication('race');let called=false;
  saveHook=async p=>{if(!called&&p===`alter-ego-board/${target.boardId}/${publicationId}/front.png`){called=true;await publications.removeAlterEgoPublication(publicationId);}};
  try{await publications.publishAlterEgo(sessionId);}finally{saveHook=undefined;}
  assert(called);assert(!(await db.doc(`boards/${target.boardId}/alter_ego_cards/${publicationId}`).get()).exists);
  assert(![...files.keys()].some(p=>p.startsWith(`alter-ego-board/${target.boardId}/${publicationId}/`)));
  await publications.publishAlterEgo(sessionId);assert(!(await db.doc(`boards/${target.boardId}/alter_ego_cards/${publicationId}`).get()).exists);
});
test('recovery prioritizes failed publications even while more than fifty other interviews are active',async()=>{
  const active='active-queue-session';await db.doc(`alter_ego_sessions/${active}`).set({status:'interview',expiresAt:Timestamp.fromMillis(Date.now()+86400000)});
  const batch=db.batch();for(let i=0;i<51;i++)batch.set(db.doc('alter_ego_publications/a-active-'+String(i).padStart(3,'0')),{status:'awaiting',sessionId:active,boardId:target.boardId});await batch.commit();
  const retry=await readyPublication('urgent');await db.doc(`alter_ego_publications/${retry.publicationId}`).update({status:'retry'});
  await publications.retryAlterEgoPublications.run({});assert((await db.doc(`boards/${target.boardId}/alter_ego_cards/${retry.publicationId}`).get()).exists);
  const cleanup=db.batch();for(let i=0;i<51;i++)cleanup.delete(db.doc('alter_ego_publications/a-active-'+String(i).padStart(3,'0')));cleanup.delete(db.doc(`alter_ego_sessions/${active}`));await cleanup.commit();
});
const sharing = require('./lib/alter-ego-sharing');
async function shareRequest(path, method='GET') {
  const response={statusCode:200,headers:{},body:null};
  const res={set(key,value){if(typeof key==='object')Object.assign(response.headers,key);else response.headers[key]=value;return this;},status(code){response.statusCode=code;return this;},type(value){response.type=value;return this;},send(value){response.body=value;return this;}};
  await sharing.alterEgoShare({path,method},res);return response;
}
test('public share pages contain crawlable image metadata and no private session capabilities',async()=>{
  const {sessionId,publicationId}=await readyPublication('sharing');await publications.publishAlterEgo(sessionId);
  const url=await sharing.publicAlterEgoShareUrl(publicationId);assert.equal(url,`https://www.livingwiki.com/share/alter-ego/${publicationId}`);
  const page=await shareRequest(`/share/alter-ego/${publicationId}`);assert.equal(page.statusCode,200);assert.match(page.body,/property="og:image"/);assert.match(page.body,/name="twitter:card"/);assert.match(page.body,/Open &amp; flip this card/);assert(!page.body.includes(sessionId));assert(!page.body.includes('key='));assert(!page.body.includes('guest@example.org'));
  assert.equal(page.headers['Cache-Control'],'private, no-store');assert.match(page.headers['Content-Security-Policy'],/default-src 'none'/);
  const image=await shareRequest(`/share/alter-ego/${publicationId}/preview.jpg`);assert.equal(image.statusCode,200);const metadata=await sharp(image.body).metadata();assert.equal(metadata.width,1200);assert.equal(metadata.height,630);
  assert.equal((await shareRequest(`/share/alter-ego/${publicationId}/front.png`)).statusCode,200);
  assert.equal((await call(publications.alterEgoBoardCards,{action:'read',boardId:target.boardId,cardId:publicationId})).shareUrl,url);
  await db.doc(`boards/${target.boardId}`).update({visibility:'private'});
  for(const suffix of ['', '/preview.jpg','/front.png','/back.png'])assert.equal((await shareRequest(`/share/alter-ego/${publicationId}${suffix}`)).statusCode,404);
  assert.equal(await sharing.publicAlterEgoShareUrl(publicationId),'');
  assert.equal((await call(publications.alterEgoBoardCards,{action:'read',boardId:target.boardId,cardId:publicationId},'ego-owner')).shareUrl,'');
  await db.doc(`boards/${target.boardId}`).update({visibility:'unlisted'});assert.equal((await shareRequest(`/share/alter-ego/${publicationId}`)).statusCode,200);
  await publications.removeAlterEgoPublication(publicationId);assert.equal((await shareRequest(`/share/alter-ego/${publicationId}`)).statusCode,404);assert.equal((await shareRequest(`/share/alter-ego/${publicationId}/preview.jpg`)).statusCode,404);
  await db.doc(`boards/${target.boardId}`).update({visibility:'public'});
});
test('share routes escape profile text, reject arbitrary asset paths and do not accept mutations',async()=>{
  const {sessionId,publicationId}=await readyPublication('sharing-escape');await publications.publishAlterEgo(sessionId);
  await db.doc(`boards/${target.boardId}/alter_ego_cards/${publicationId}`).update({'profile.name':'<script>alert(1)</script>','profile.description':'" onload="alert(1)'});
  const page=await shareRequest(`/share/alter-ego/${publicationId}`);assert.equal(page.statusCode,200);assert(!page.body.includes('<script>'));assert.match(page.body,/&lt;script&gt;/);
  assert.equal((await shareRequest(`/share/alter-ego/${publicationId}/original.jpg`)).statusCode,404);
  assert.equal((await shareRequest('/share/alter-ego/../../private')).statusCode,404);
  assert.equal((await shareRequest(`/share/alter-ego/${publicationId}`,'POST')).statusCode,405);
});
test('legacy ready sessions stay private, publication failure retries without rendering, and board deletion cleans assets',async()=>{
  const legacy=await readyPublication('legacy',false);await publications.publishAlterEgo(legacy.sessionId);
  assert(!(await db.doc(`boards/${target.boardId}/alter_ego_cards/${legacy.publicationId}`).get()).exists);
  const retry=await readyPublication('retry');const portrait=files.get(`alter-ego-private/${retry.sessionId}/front.png`);files.delete(`alter-ego-private/${retry.sessionId}/front.png`);
  await publications.publishAlterEgo(retry.sessionId);assert.equal((await db.doc(`alter_ego_publications/${retry.publicationId}`).get()).get('status'),'retry');
  files.set(`alter-ego-private/${retry.sessionId}/front.png`,portrait);await publications.retryAlterEgoPublications.run({});
  assert((await db.doc(`boards/${target.boardId}/alter_ego_cards/${retry.publicationId}`).get()).exists);
  await publications.cleanupAlterEgoBoardCards.run({params:{boardId:target.boardId}});
  assert.equal((await db.collection(`boards/${target.boardId}/alter_ego_cards`).get()).size,0);
  assert(![...files.keys()].some(p=>p.startsWith(`alter-ego-board/${target.boardId}/`)));
  await publications.publishAlterEgo(retry.sessionId);assert.equal((await db.collection(`boards/${target.boardId}/alter_ego_cards`).get()).size,0);
});
