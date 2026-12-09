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
gemini.generateBoardCardImageAsset = async () => {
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
    save: async (b) => files.set(p, b),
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
      consentVersion: 1,
    }),
    { code: 'permission-denied' },
  );
  await db.doc('boards/ego-test-board').update({ visibility: 'public' });
  credential = await call(f.createAlterEgoSession, {
    ...target,
    name: 'Alex',
    photo,
    consent: true,
    consentVersion: 1,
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
    consentVersion: 1,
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
