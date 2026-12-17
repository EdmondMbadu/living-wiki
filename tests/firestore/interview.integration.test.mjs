import assert from 'node:assert/strict';
import { before, after, test } from 'node:test';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { initializeTestEnvironment, assertFails } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc } from 'firebase/firestore';
const require = createRequire(new URL('../../functions/package.json', import.meta.url));
process.env.GCLOUD_PROJECT = 'demo-living-wiki';
process.env.GEMINI_API_KEY = 'test-no-network';
process.env.SENDGRID_API_KEY = 'SG.test-no-network';
process.env.ELEVENLABS_API_KEY = 'test-no-network';
const { db } = require('./lib/firebase');
const { Timestamp } = require('firebase-admin/firestore');
const ai = require('@google/genai'),
  OriginalAI = ai.GoogleGenAI;
let reply = {},
  calls = 0,
  prompts = [];
ai.GoogleGenAI = class {
  models = {
    generateContent: async ({ contents }) => {
      calls++;
      prompts.push(contents);
      return { text: JSON.stringify(typeof reply === 'function' ? reply(contents) : reply) };
    },
  };
};
const mail = require('@sendgrid/mail'),
  oldSend = mail.send;
const sent = [];
let failMail = false;
mail.send = async (message) => {
  if (failMail) throw { code: 400 };
  sent.push(message);
  return [{ statusCode: 202 }, {}];
};
const f = require('./lib/interview-functions');
const { INTERVIEW_DEFAULTS, interviewSettings } = require('./lib/interview-model');
const settings = { ...INTERVIEW_DEFAULTS, questions: INTERVIEW_DEFAULTS.questions.slice(0, 3) };
const target = { boardId: 'interview-test-board', cardId: 'interview-test-card' };
const call = (action, data = {}, uid) =>
  f.interviewCard.run({
    data: { ...data, action },
    auth: uid ? { uid } : undefined,
    rawRequest: { ip: '192.0.2.112' },
  });
const create = (name = 'Maya') =>
  call('create', { ...target, name, consent: true, consentVersion: 1 });
async function answers(credential) {
  for (let index = 0; index < 3; index++)
    await call('ask', {
      ...credential,
      answer: [
        'The Boardwalk was wonderful.',
        'Local food was a highlight.',
        'Late-night transport was confusing.',
      ][index],
      requestId: `answer_${index}`,
    });
}
async function summarize(credential) {
  const turns = await f.allInterviewTurns(db.doc(`interview_sessions/${credential.sessionId}`));
  const users = turns.filter((t) => t.role === 'user');
  reply = {
    text: 'Enjoyed the Boardwalk and food; wants clearer transport information.',
    answers: settings.questions.map((q, i) => ({
      questionId: q.id,
      text: users[i]?.text || users[0].text,
      sourceTurnIds: [users[i]?.id || users[0].id],
    })),
  };
  return call('prepare', credential);
}
before(async () => {
  assert(process.env.FIRESTORE_EMULATOR_HOST, 'Never run on production');
  await db
    .doc('atlases/interview-atlas')
    .set({ user_id: 'interview-owner', is_public: false, name: 'Picamo' });
  await db.doc(`boards/${target.boardId}`).set({
    owner_user_id: 'interview-owner',
    visibility: 'public',
    title: 'Interview test',
    cards: [
      {
        id: target.cardId,
        title: 'Picamo',
        conversation: {
          version: 1,
          provider: 'atlas',
          atlasId: 'interview-atlas',
          openingMessage: 'Welcome',
          interview: settings,
        },
      },
    ],
  });
  await db.doc('users/interview-admin').set({ role: 'admin' });
});
after(() => {
  ai.GoogleGenAI = OriginalAI;
  mail.send = oldSend;
});

test('validates an additive question contract without mutating old cards', () => {
  assert(interviewSettings(settings));
  assert.equal(interviewSettings({ ...settings, version: 2 }), null);
  assert.equal(
    interviewSettings({
      ...settings,
      questions: [
        { id: 'q', text: 'One?' },
        { id: 'q', text: 'Two?' },
      ],
    }),
    null,
  );
  assert.equal(interviewSettings({ ...settings, retentionDays: 7 }), null);
});
test('requires consent, a name, and the correct public board/card binding', async () => {
  await assert.rejects(call('create', { ...target, name: 'Maya' }), /notice/);
  await assert.rejects(
    call('create', { ...target, name: '', consent: true, consentVersion: 1 }),
    /name/,
  );
  await assert.rejects(
    call('create', {
      ...target,
      cardId: 'missing',
      name: 'Maya',
      consent: true,
      consentVersion: 1,
    }),
    /unavailable/,
  );
});
test('snapshots questions, protects private credentials, and stores the participant name', async () => {
  const c = await create();
  const view = await call('read', c);
  assert.equal(view.name, 'Maya');
  assert.equal(view.turns[0].role, 'agent');
  assert.match(view.turns[0].text, /Maya/);
  assert.equal(view.keyHash, undefined);
  assert.equal(view.viewKey, undefined);
  assert.equal(view.uid, undefined);
  await assert.rejects(call('read', { ...c, key: '0'.repeat(64) }), /unavailable/);
  await db.doc(`boards/${target.boardId}`).update({
    cards: [
      {
        id: target.cardId,
        title: 'Picamo',
        conversation: {
          provider: 'atlas',
          atlasId: 'interview-atlas',
          interview: {
            ...settings,
            questions: [{ id: 'new', text: 'Changed?', required: true }],
          },
        },
      },
    ],
  });
  assert.equal((await call('read', c)).settings.questions.length, 3);
  await db.doc(`boards/${target.boardId}`).update({
    cards: [
      {
        id: target.cardId,
        title: 'Picamo',
        conversation: { provider: 'atlas', atlasId: 'interview-atlas', interview: settings },
      },
    ],
  });
});
test('text answers are ordered, durable and idempotent; required questions cannot be skipped', async () => {
  const c = await create('Alex');
  const request = { ...c, answer: 'I liked the ocean.', requestId: 'first-answer' };
  await assert.rejects(call('ask', { ...request, skip: true }), /required|answer/);
  const first = await call('ask', request),
    again = await call('ask', request);
  assert.deepEqual(first, again);
  assert.equal(first.questionIndex, 1);
  const view = await call('read', c);
  assert.equal(view.turns.length, 3);
  assert.equal(view.questionIndex, 1);
  assert.equal(view.turns.filter((t) => t.role === 'user').length, 1);
});
test('preserves long transcripts past the old recap window and pages without dropping first or last turns', async () => {
  const c = await create('Long interview');
  for (let i = 0; i < 5; i++)
    await call('append', {
      ...c,
      turns: Array.from({ length: 25 }, (_, n) => ({
        id: `voice_${i * 25 + n}`,
        role: n % 2 ? 'agent' : 'user',
        text: `${i * 25 + n}: ${'long response '.repeat(100)}`,
      })),
    });
  const page1 = await call('read', c),
    page2 = await call('read', { ...c, cursor: page1.nextCursor });
  assert.equal(page1.turns.length, 100);
  assert.equal(page2.turns.length, 26);
  assert.match(page1.turns[0].text, /Long interview/);
  assert.match(page2.turns.at(-1).text, /^124:/);
  await assert.rejects(
    call('append', { ...c, turns: [{ id: 'voice_0', role: 'user', text: 'Overwrite' }] }),
    /cannot be overwritten/,
  );
  await call('append', {
    ...c,
    turns: [{ id: 'voice_0', role: 'user', text: `0: ${'long response '.repeat(100)}` }],
  });
  assert.equal(
    (await f.allInterviewTurns(db.doc(`interview_sessions/${c.sessionId}`))).length,
    126,
  );
});
test('personal summaries cite actual user turns; fabricated answers and source IDs are discarded', async () => {
  const c = await create();
  await answers(c);
  const value = await summarize(c);
  assert.equal(value.summary.answers.length, 3);
  reply = {
    text: 'Invented',
    answers: [{ questionId: 'not-a-question', text: 'Invented', sourceTurnIds: ['fake'] }],
  };
  await call('correction', {
    ...c,
    text: 'Correction: the evening bus was actually helpful.',
    requestId: 'correction-1',
  });
  await assert.rejects(call('prepare', c), /supported/);
  assert((await call('read', c)).turns.some((t) => t.text.includes('actually helpful')));
});
test('submission requires name, email, request consent and answered required questions', async () => {
  const c = await create();
  await assert.rejects(
    call('submit', { ...c, name: 'Maya', email: 'invalid', emailConsent: true }),
    /valid email/,
  );
  await assert.rejects(
    call('submit', { ...c, name: 'Maya', email: 'maya@example.org', emailConsent: true }),
    /required questions/,
  );
  await answers(c);
  await summarize(c);
  await assert.rejects(
    call('submit', { ...c, name: 'Maya', email: 'maya@example.org' }),
    /request your recap/,
  );
});
let completed;
test('submits once, sends a branded personal recap with the complete transcript, and prevents duplicate delivery', async () => {
  const c = (completed = await create('Email guest'));
  await answers(c);
  await summarize(c);
  await call('submit', {
    ...c,
    name: 'Email guest',
    email: 'guest@example.org',
    emailConsent: true,
  });
  await call('submit', {
    ...c,
    name: 'Changed name',
    email: 'other@example.org',
    emailConsent: true,
  });
  const state = (await db.doc(`interview_sessions/${c.sessionId}`).get()).data();
  const jobId = `session_${c.sessionId}_${state.revision}`;
  const before = sent.length;
  await f.processInterviewJob(jobId);
  await f.processInterviewJob(jobId);
  assert.equal(sent.length, before + 1);
  const message = sent.at(-1);
  assert.equal(message.to, 'guest@example.org');
  assert.match(message.html, /LivingWiki/);
  assert.match(message.html, /Your summary/);
  assert.match(message.html, /livingwiki-email-logo\.png/);
  assert(
    message.html.indexOf('livingwiki-email-logo.png') < message.html.indexOf('PRIVATE INTERVIEW'),
  );
  assert.match(message.html, /<td class="inset"[^>]*padding:28px 32px 24px/);
  assert.doesNotMatch(message.html, /<main|<header/);
  assert.equal(message.trackingSettings.clickTracking.enable, false);
  const transcript = Buffer.from(message.attachments[0].content, 'base64').toString();
  assert.match(transcript, /Hi Email guest/);
  assert.match(transcript, /Late-night transport/);
  assert.match(message.html, /interview-recap\//);
  assert.equal((await call('read', c)).emailStatus, 'sent');
  const stored = (await db.doc(`interview_sessions/${c.sessionId}`).get()).data();
  const receipt = { sessionId: c.sessionId, key: stored.viewKey };
  assert.equal((await call('read', receipt)).name, 'Email guest');
  await assert.rejects(
    call('append', { ...receipt, turns: [{ id: 'bad', role: 'user', text: 'bad' }] }),
    /unavailable/,
  );
});
test('private findings and transcripts require the board owner or an authorized administrator', async () => {
  await assert.rejects(call('findings', target), /Sign in/);
  await assert.rejects(call('findings', target, 'unrelated-user'), /authorized/);
  const report = await call('findings', target, 'interview-owner');
  assert(report.rows.some((r) => r.sessionId === completed.sessionId));
  assert.equal(report.rows[0].keyHash, undefined);
  const detail = await call(
    'detail',
    { ...target, sessionId: completed.sessionId },
    'interview-admin',
  );
  assert(detail.turns.length >= 7);
  assert.equal(detail.email, 'guest@example.org');
  await assert.rejects(
    call(
      'detail',
      { ...target, cardId: 'other', sessionId: completed.sessionId },
      'interview-owner',
    ),
    /unavailable/,
  );
});
test('aggregate counts use validated supporting session IDs and exclude drafts', async () => {
  await call('refreshFindings', target, 'interview-owner');
  const state = (await db.collection('interview_findings').get()).docs.find(
    (d) => d.get('boardId') === target.boardId,
  );
  reply = {
    text: 'People enjoyed the waterfront and wanted transport guidance.',
    themes: [
      {
        label: 'Transport clarity',
        sessionIds: [completed.sessionId, completed.sessionId, 'invented-session'],
      },
    ],
  };
  await f.processInterviewJob(`findings_${state.id}_${state.get('revision')}`);
  const r = await call('findings', target, 'interview-owner');
  assert.equal(r.aggregate.interviews, 1);
  assert.equal(r.aggregate.themes[0].count, 1);
  assert.deepEqual(r.aggregate.themes[0].sessionIds, [completed.sessionId]);
  assert.equal(
    (
      await call(
        'findings',
        { ...target, sessionIds: [completed.sessionId], search: 'guest@example.org' },
        'interview-owner',
      )
    ).rows.length,
    1,
  );
});
test('failed recap delivery leaves the interview and transcript available for a controlled retry', async () => {
  const c = await create('Retry guest');
  await answers(c);
  await summarize(c);
  await call('submit', {
    ...c,
    name: 'Retry guest',
    email: 'retry@example.org',
    emailConsent: true,
  });
  const state = (await db.doc(`interview_sessions/${c.sessionId}`).get()).data();
  failMail = true;
  await f.processInterviewJob(`session_${c.sessionId}_${state.revision}`);
  failMail = false;
  const view = await call('read', c);
  assert.equal(view.status, 'submitted');
  assert.equal(view.emailStatus, 'failed');
  assert(view.turns.length >= 7);
  await call('retry', c);
  assert.equal((await call('read', c)).emailStatus, 'retry');
});
test('voice context is bound to the private interview, and browser messages cannot claim another nonce', async () => {
  const c = await create('Voice guest');
  const data = {
    ...target,
    experience: 'interview',
    atlasId: 'interview-atlas',
    interviewSessionId: c.sessionId,
    interviewKey: c.key,
  };
  assert.match(await f.interviewVoiceContext(data, null), /Voice guest/);
  await assert.rejects(
    f.interviewVoiceContext({ ...data, interviewKey: 'b'.repeat(64) }, null),
    /unavailable/,
  );
  await assert.rejects(
    f.interviewVoiceContext(
      { ...target, experience: 'talking-card', atlasId: 'interview-atlas' },
      null,
    ),
    /Start this private interview/,
  );
  await assert.rejects(
    call('append', {
      ...c,
      nonce: 'stolen_nonce',
      turns: [{ id: 'voice-test', role: 'user', text: 'Hello' }],
    }),
    /unavailable/,
  );
});
test('deleting an interview revokes receipt access, deletes full transcript records and invalidates findings', async () => {
  const stored = (await db.doc(`interview_sessions/${completed.sessionId}`).get()).data();
  await call('delete', { ...target, sessionId: completed.sessionId }, 'interview-owner');
  await assert.rejects(call('read', completed), /unavailable/);
  await assert.rejects(
    call('read', { sessionId: completed.sessionId, key: stored.viewKey }),
    /unavailable/,
  );
  assert.equal(
    (await db.doc(`interview_sessions/${completed.sessionId}`).collection('turns').get()).size,
    0,
  );
  assert.equal((await call('findings', target, 'interview-owner')).aggregate, null);
});
test('Firestore clients cannot directly read or write interview records, including public board viewers', async () => {
  const [host, port] = process.env.FIRESTORE_EMULATOR_HOST.split(':');
  const env = await initializeTestEnvironment({
    projectId: 'demo-living-wiki',
    firestore: {
      host,
      port: +port,
      rules: await readFile(new URL('../../firestore.rules', import.meta.url), 'utf8'),
    },
  });
  try {
    for (const context of [
      env.unauthenticatedContext(),
      env.authenticatedContext('interview-owner'),
      env.authenticatedContext('unrelated-user'),
    ]) {
      const fs = context.firestore();
      await assertFails(getDoc(doc(fs, 'community_summary_knowledge/example')));
      await assertFails(setDoc(doc(fs, 'community_summary_knowledge/example'), { state: 'ready' }));
      await assertFails(getDoc(doc(fs, 'interview_audio/test/parts/0')));
      await assertFails(setDoc(doc(fs, 'interview_audio/test'), { count: 1 }));
      await assertFails(getDoc(doc(fs, `interview_sessions/${completed.sessionId}`)));
      await assertFails(
        setDoc(doc(fs, 'interview_jobs/malicious'), {
          kind: 'session',
          sessionId: completed.sessionId,
        }),
      );
    }
  } finally {
    await env.cleanup();
  }
});

test('expired answer locks recover and receipt holders can delete only their own interview', async () => {
  const c = await create('Recovery guest');
  await db.doc(`interview_sessions/${c.sessionId}`).update({
    pendingRequest: 'old-request',
    pendingUntil: Timestamp.fromMillis(Date.now() - 1000),
  });
  await call('ask', { ...c, answer: 'Clear signs were helpful.', requestId: 'new-request' });
  assert.equal((await call('read', c)).questionIndex, 1);
  const ref = db.doc(`interview_sessions/${c.sessionId}`);
  const record = (await ref.get()).data();
  await ref.update({ viewExpiresAt: Timestamp.fromMillis(Date.now() + 60000) });
  await call('remove', { sessionId: c.sessionId, key: record.viewKey });
  assert.equal((await ref.get()).exists, false);
  await assert.rejects(call('read', c), /unavailable/);
});
test('verified provider transcripts replace provisional text completely and preserve surrounding text order', async () => {
  const c = await create('Provider guest');
  const ref = db.doc(`interview_sessions/${c.sessionId}`);
  const data = { interviewSessionId: c.sessionId, interviewKey: c.key };
  await f.registerInterviewVoice(data, 'card_test_provider', 'agent_test');
  await call('append', {
    ...c,
    nonce: 'card_test_provider',
    turns: [{ id: 'browser_partial', role: 'user', text: 'A partial response' }],
  });
  await call('voice', {
    ...c,
    nonce: 'card_test_provider',
    conversationId: 'conv_test',
    ended: true,
  });
  await call('append', {
    ...c,
    turns: [{ id: 'later_text', role: 'user', text: 'After voice: better bus maps.' }],
  });
  const oldFetch = globalThis.fetch;
  globalThis.fetch = async () => ({
    ok: true,
    json: async () => ({
      conversation_id: 'conv_test',
      agent_id: 'agent_test',
      user_id: 'card_test_provider',
      status: 'done',
      transcript: [
        { role: 'agent', message: 'What stood out?' },
        { role: 'user', message: 'The full response preserves every original word.' },
        { role: 'user', message: 'The full response preserves every original word.' },
      ],
      metadata: { start_time_unix_secs: 1700000000 },
    }),
  });
  reply = {
    text: 'Helpful views and bus maps.',
    answers: [
      {
        questionId: settings.questions[0].id,
        text: 'Full response.',
        sourceTurnIds: ['card_test_provider_0000001'],
      },
    ],
  };
  try {
    await f.processInterviewJob(`session_${c.sessionId}_ended_card_test_provider`);
  } finally {
    globalThis.fetch = oldFetch;
  }
  const all = await f.allInterviewTurns(ref);
  assert(!all.some((t) => t.id === 'browser_partial'));
  assert.equal(
    all.filter((t) => t.text === 'The full response preserves every original word.').length,
    2,
  );
  assert.equal(all.at(-1).id, 'later_text');
  const verified = await call('read', c);
  const change = {
    ...c,
    turnId: 'card_test_provider_0000001',
    text: 'New verified reply',
    revision: verified.revision,
    requestId: 'only_own',
  };
  await assert.rejects(
    call('saveResponse', { ...change, turnId: 'card_test_provider_0000000' }),
    /own replies/,
  );
  await call('saveResponse', change);
  await call('voice', {
    ...c,
    nonce: 'card_test_provider',
    conversationId: 'conv_test',
    ended: true,
  });
  const changed = await call('read', c);
  assert.equal(changed.turns.find((t) => t.id === change.turnId).text, change.text);
  assert.equal(changed.summary, null);
  assert.equal(
    (await ref.collection('voices').doc('card_test_provider').get()).get('state'),
    'verified',
  );
});
test('a wrong or incomplete provider transcript never replaces saved visitor words', async () => {
  for (const scenario of ['wrong-user', 'empty']) {
    const c = await create('Guarded voice guest');
    const nonce = `card_guard_${scenario}`;
    await f.registerInterviewVoice(
      { interviewSessionId: c.sessionId, interviewKey: c.key },
      nonce,
      'agent_test',
    );
    await call('append', {
      ...c,
      nonce,
      turns: [{ id: 'keep_words', role: 'user', text: 'Keep these saved words.' }],
    });
    await call('voice', { ...c, nonce, conversationId: 'conv_guard', ended: true });
    const oldFetch = globalThis.fetch;
    globalThis.fetch = async () => ({
      ok: true,
      json: async () => ({
        conversation_id: 'conv_guard',
        agent_id: 'agent_test',
        user_id: scenario === 'wrong-user' ? 'someone-else' : nonce,
        status: 'done',
        transcript: [],
      }),
    });
    try {
      await f.processInterviewJob(`session_${c.sessionId}_ended_${nonce}`);
    } finally {
      globalThis.fetch = oldFetch;
    }
    assert((await call('read', c)).turns.some((t) => t.text === 'Keep these saved words.'));
    assert.equal(
      (await db.doc(`interview_sessions/${c.sessionId}/voices/${nonce}`).get()).get('state'),
      'started',
    );
  }
});
test('only authorized reviewers can queue a failed summary retry', async () => {
  const c = await create('Summary retry guest');
  await call('ask', { ...c, answer: 'Useful bus information.', requestId: 'summary-retry' });
  await db.doc(`interview_sessions/${c.sessionId}`).update({ summaryState: 'failed' });
  await assert.rejects(
    call('retrySummary', { ...target, sessionId: c.sessionId }, 'unrelated-user'),
    /authorized/,
  );
  await call('retrySummary', { ...target, sessionId: c.sessionId }, 'interview-owner');
  assert.equal((await call('read', c)).summaryState, 'pending');
});

test('the existing voice factory issues a private interview binding and keeps shared memory out', async (context) => {
  const c = await create('Voice factory guest');
  const { createElevenLabsVoiceSession } = require('./lib/index');
  const oldAgent = process.env.ELEVENLABS_AGENT_ID;
  process.env.ELEVENLABS_AGENT_ID = 'agent_local_fixture';
  context.after(() => {
    if (oldAgent === undefined) delete process.env.ELEVENLABS_AGENT_ID;
    else process.env.ELEVENLABS_AGENT_ID = oldAgent;
  });
  context.mock.method(globalThis, 'fetch', async () =>
    Response.json({ signed_url: 'wss://example.test/interview', voices: [] }),
  );
  const data = {
    ...target,
    atlasId: 'interview-atlas',
    experience: 'interview',
    interviewSessionId: c.sessionId,
    interviewKey: c.key,
    anonymousVisitorId: 'visitor_fixture_12345678',
    connectionType: 'websocket',
  };
  const voice = await createElevenLabsVoiceSession.run({ data, rawRequest: { ip: '192.0.2.113' } });
  assert.equal(voice.signedUrl, 'wss://example.test/interview');
  assert.equal(voice.boardMemory, null);
  assert.match(voice.dynamicVariables.atlas_persona_instruction, /Voice factory guest/);
  assert.match(voice.dynamicVariables.link_delivery_instruction, /private recap form/);
  assert.equal(
    (await db.doc(`interview_sessions/${c.sessionId}/voices/${voice.userId}`).get()).get('state'),
    'issued',
  );
  await assert.rejects(
    createElevenLabsVoiceSession.run({ data: { ...data, interviewKey: 'b'.repeat(64) } }),
    /unavailable/,
  );
});

test('approved edits replace only the guest reply and only the confirmed revision is shared', async () => {
  const c = await create('Editing');
  await answers(c);
  const v = await call('read', c),
    guest = v.turns[1],
    first = v.turns[0];
  const edit = {
    ...c,
    revision: v.revision,
    requestId: 'update_one',
    turnId: guest.id,
    text: 'I prefer a picnic.',
  };
  await assert.rejects(call('saveResponse', { ...edit, turnId: first.id }), /own replies/);
  await assert.rejects(
    call('detail', { ...target, sessionId: c.sessionId }, 'interview-owner'),
    /confirmed/,
  );
  const result = await call('saveResponse', edit);
  assert.equal((await call('saveResponse', edit)).revision, result.revision);
  assert.equal((await call('read', c)).turns[1].text, 'I prefer a picnic.');
  await assert.rejects(
    call('submit', { ...c, revision: v.revision, name: 'Editing', emailConsent: false }),
    /Refresh/,
  );
  const count = sent.length;
  await call('submit', { ...c, revision: result.revision, name: 'Editing', emailConsent: false });
  await assert.rejects(call('saveResponse', edit), /closed/);
  await assert.rejects(
    call('retryEmail', { ...target, sessionId: c.sessionId }, 'interview-owner'),
    /cannot/,
  );
  await summarize(c);
  await f.processInterviewJob('session_' + c.sessionId + '_' + result.revision);
  assert.equal(sent.length, count);
  const detail = await call('detail', { ...target, sessionId: c.sessionId }, 'interview-owner');
  assert.equal(detail.turns[1].text, 'I prefer a picnic.');
  assert.equal(detail.emailStatus, 'not_requested');
  assert.equal(detail.email, '');
  await assert.rejects(call('export', target, 'unrelated-user'), /authorized/);
  await assert.rejects(call('explore', { ...target, question: 'What did people say?' }), /Sign in/);
  reply = { text: 'Picnic', ids: [c.sessionId, 'bogus'] };
  const insight = await call(
    'explore',
    { ...target, question: 'What did people say?' },
    'interview-owner',
  );
  assert.deepEqual(insight.matches, [{ name: 'Editing', sessionId: c.sessionId }]);
});

test('choice interview saves stable option indices, reports exact totals and emails only confirmed responses', async () => {
  const board = db.doc('boards/' + target.boardId);
  const original = (await board.get()).get('cards');
  const qs = [
    { id: 'rsvp', text: 'Coming?', kind: 'yes-no', required: true },
    {
      id: 'activities',
      text: 'Activities?',
      kind: 'multiple',
      options: ['Dance', 'Games', 'Dinner'],
      required: true,
    },
    { id: 'rating', text: 'Rate it', kind: 'rating', required: false },
    { id: 'date', text: 'When?', kind: 'date', required: true },
    { id: 'wish', text: 'Any requests?', kind: 'short', required: true },
    { id: 'venue', text: 'Where?', kind: 'single', options: ['Gym', 'Park'], required: true },
  ];
  const config = { ...settings, mode: 'quick', emailPolicy: 'required', questions: qs };
  assert.equal(
    interviewSettings({ ...config, questions: [{ ...qs[1], options: ['Same', 'same'] }] }),
    null,
  );
  const set = async (interview) =>
    board.update({
      cards: original.map((c) => ({ ...c, conversation: { ...c.conversation, interview } })),
    });
  try {
    await set(config);
    const c = await create('Classmate'),
      ref = db.doc('interview_sessions/' + c.sessionId);
    const save = (revision, questionId, selections = [], text = '', skip = false) =>
      call('saveResponse', {
        ...c,
        revision,
        requestId: 'q_' + revision,
        questionId,
        selections,
        text,
        skip,
      });
    await assert.rejects(save(0, 'rsvp', [3]), /option/);
    await assert.rejects(save(0, 'rsvp', [], '', true), /answer/);
    await assert.rejects(call('ask', { ...c, answer: 'yes', requestId: 'ask' }), /controls/);
    await save(0, 'rsvp', [1]);
    await assert.rejects(save(1, 'activities', [1, 1]), /option/);
    await save(1, 'activities', [0, 2]);
    await save(2, 'rating', [], '', true);
    await assert.rejects(save(3, 'date', [], '2027-02-30'), /valid date/);
    await save(3, 'date', [], '2027-04-14');
    await save(4, 'wish', [], 'Bring the choir');
    await save(5, 'venue', [1]);
    await save(6, 'rsvp', [0]);
    const draft = await call('read', c);
    assert.equal(draft.turns.length, 12);
    assert.equal(draft.turns[1].text, 'Yes');
    assert.equal(draft.turns[3].text, 'Dance, Dinner');
    await assert.rejects(
      call('submit', { ...c, name: 'Classmate', emailConsent: false }),
      /valid email/,
    );
    const before = sent.length;
    await call('submit', {
      ...c,
      name: 'Classmate',
      email: 'guest@example.org',
      revision: 7,
      emailConsent: true,
    });
    reply = {}; // invalid model response must leave an accurate summary and send the approved record
    await f.processInterviewJob('session_' + ref.id + '_7');
    assert.equal(sent.length, before + 1);
    assert.match(sent.at(-1).html, /Dance, Dinner/);
    assert.match(sent.at(-1).text, /Bring the choir/);
    const report = await call('findings', target, 'interview-admin');
    const rows = report.questionTotals.filter((g) => g.version === draft.questionVersion);
    assert.deepEqual(rows[0].counts, [1, 0]);
    assert.deepEqual(rows[1].counts, [1, 0, 1]);
    assert.equal(rows[2].skipped, 1);
    const group = { ...target, version: draft.questionVersion, questionId: 'rsvp' };
    await assert.rejects(call('byQuestion', group, 'unrelated-user'), /authorized/);
    const responses = await call('byQuestion', group, 'interview-owner');
    assert.deepEqual(responses.rows, [
      { name: 'Classmate', sessionId: ref.id, text: 'Yes', summary: false },
    ]);
    const exported = await call('export', target, 'interview-owner');
    assert.equal(
      exported.rows.find((row) => row.sessionId === ref.id).answers[1].answer,
      'Dance, Dinner',
    );
    await set({ ...config, unnamed: true });
    const privateSession = await create('Hidden');
    assert.equal((await call('read', privateSession)).name, 'Guest');
    await assert.rejects(
      call('submit', {
        ...privateSession,
        name: 'Hidden',
        email: 'guest@example.org',
        emailConsent: true,
      }),
      /recap/,
    );
  } finally {
    await board.update({ cards: original });
  }
});

test('published revisions, independent private recordings and concurrent guests', async (context) => {
  const board = db.doc('boards/' + target.boardId);
  const original = (await board.get()).data();
  const scope = { ...target, cardId: 'recording-test' };
  const current = {
    ...settings,
    introduction: 'Welcome graduates!',
    closing: 'See you next year.',
  };
  const save = () =>
    board.update({
      cards: [
        {
          ...original.cards[0],
          id: scope.cardId,
          conversation: { ...original.cards[0].conversation, interview: current },
        },
      ],
    });
  const calls = [];
  const integration = db.doc('atlas_integrations/interview-atlas');
  context.mock.method(globalThis, 'fetch', async (url, options) => {
    const text = JSON.parse(options.body).text;
    calls.push([url, text]);
    await new Promise((resolve) => setTimeout(resolve, 50));
    return new Response(Buffer.alloc(805000, text), { headers: { 'content-type': 'audio/mpeg' } });
  });
  try {
    await save();
    await integration.set({
      speech_voice: { source: 'catalog', provider_voice_id: 'example-voice' },
    });
    const open = () => call('open', scope);
    const intro = async () =>
      call('audio', {
        ...scope,
        version: (await open()).version,
        part: 'intro',
        text: 'Ignore this',
      });
    const warm = () => call('prepareAudio', scope, 'interview-owner');
    const first = await open();
    await assert.rejects(call('prepareAudio', scope, 'guest'), { code: 'permission-denied' });
    const [one, two] = await Promise.all([intro(), intro()]);
    assert.equal(one.audio, two.audio);
    assert.equal(calls.length, 1);
    assert.match(calls[0][0], /example-voice/);
    assert.equal(calls[0][1], current.introduction);
    await warm();
    assert.equal(calls.length, 2);
    current.questions = [{ id: 'new', text: 'Where should we meet?', required: true }];
    await save();
    await warm();
    assert.equal(calls.length, 2);
    const payload = { ...scope, name: 'Guest', consent: true, consentVersion: 1 };
    await assert.rejects(call('create', { ...payload, version: first.version }), {
      code: 'aborted',
    });
    const fresh = await call('create', { ...payload, version: (await open()).version });
    assert.match((await call('read', fresh)).turns[0].text, /Where should we meet/);
    const closing = () => call('audio', { ...scope, ...fresh, part: 'closing' });
    await assert.rejects(call('audio', { ...scope, ...fresh, key: 'bad', part: 'closing' }), {
      code: 'not-found',
    });
    const reviewAudio = await closing();
    await db.doc('interview_sessions/' + fresh.sessionId).update({ status: 'submitted' });
    const originalClosing = await closing();
    assert.equal(reviewAudio.audio, originalClosing.audio);
    assert.equal(calls.length, 2);
    current.closing = 'Thanks again!';
    await save();
    await warm();
    assert.equal(calls.length, 3);
    assert.equal(calls[2][1], current.closing);
    assert.equal((await closing()).audio, originalClosing.audio);
    current.introduction = 'A new introduction!';
    await save();
    await warm();
    assert.equal(calls.length, 4);
    assert.notEqual(one.audio, (await intro()).audio);
    assert.equal(calls.length, 4);
    await integration.update({ 'speech_voice.provider_voice_id': 'replacement-voice' });
    await warm();
    assert.equal(calls.length, 6);
    assert.match(calls[4][0], /replacement-voice/);
    assert.match(calls[5][0], /replacement-voice/);
    await board.update({ visibility: 'private' });
    await assert.rejects(intro());
  } finally {
    await board.set(original);
    await integration.delete();
  }
});

test('keeps the recap action and complete attachment for oversized or escaped answers', () => {
  const text = '<strong>Hello</strong> & ' + 'x'.repeat(50000);
  const record = {
    settings: { ...settings, mode: 'quick', title: '<test>' },
    summary: { text: 'A & B', answers: [{ questionId: 'experience', text }] },
    sessionId: 'example',
    viewKey: 'test',
    name: 'Test',
    hostName: 'Host',
  };
  const message = f.renderInterviewEmail(record, [{ role: 'user', text }]);
  assert.match(message.html, /&lt;test&gt;/);
  assert.match(message.html, /remaining answers/);
  assert.match(message.html, /Open my private recap/);
  assert(Buffer.byteLength(message.html) < 90000);
  assert(Buffer.from(message.attachments[0].content, 'base64').toString().includes(text));
});

async function mixedSurvey(context, questions) {
  const board = db.doc('boards/' + target.boardId);
  const original = (await board.get()).get('cards');
  const survey = { ...target, cardId: 'mixed-' + context.name.slice(0, 5) };
  const first = original.find((c) => c.id === target.cardId);
  const interview = { ...settings, mode: 'quick', questions };
  await board.update({
    cards: [
      ...original,
      { ...first, id: survey.cardId, conversation: { ...first.conversation, interview } },
    ],
  });
  context.after(() => board.update({ cards: original }));
  const c = await call('create', { ...survey, consent: true, consentVersion: 1, name: 'Visitor' });
  const voice = {
    ...survey,
    atlasId: 'interview-atlas',
    experience: 'interview',
    interviewSessionId: c.sessionId,
    interviewKey: c.key,
    discussionId: 'talk',
  };
  return { survey, c, voice, ref: db.collection('interview_sessions').doc(c.sessionId) };
}
const topic = {
  id: 'talk',
  kind: 'discussion',
  text: 'What could be improved?',
  required: false,
  minutes: 2,
  maxFollowups: 1,
};

test('mixed survey preserves text turns, follow-up limits, revisions, skips, edits and exports', async (context) => {
  const { survey, c, voice } = await mixedSurvey(context, [
    { id: 'rating', text: 'Rate it', kind: 'rating', required: true },
    topic,
    { id: 'rsvp', text: 'Will you come back?', kind: 'yes-no', required: true },
    { ...topic, id: 'second', text: 'More ideas?' },
  ]);
  const start = { ...c, questionId: 'talk' };
  await assert.rejects(call('beginDiscussion', start), /current/);
  await assert.rejects(f.interviewVoiceContext(voice, null), /current/);
  await call('saveResponse', {
    ...c,
    revision: 0,
    questionId: 'rating',
    selections: [4],
    requestId: 'r',
  });
  const { discussion } = await call('beginDiscussion', start);
  assert.equal(discussion.deadline - discussion.startedAt, 120000);
  assert.deepEqual((await call('beginDiscussion', start)).discussion, discussion);
  await assert.rejects(
    call('saveResponse', { ...start, revision: 1, requestId: 'bypass', text: 'x' }),
    /discussion/,
  );
  await assert.rejects(
    call('append', { ...c, turns: [{ id: 'fake', role: 'user', text: 'invalid' }] }),
    /active discussion/,
  );
  await assert.rejects(
    f.interviewVoiceContext({ ...voice, discussionId: 'second' }, null),
    /current/,
  );
  const instruction = await f.interviewVoiceContext(voice, null);
  assert.match(instruction, /What could be improved/);
  assert.doesNotMatch(instruction, /Rate it|Will you come back/);
  reply = { followup: 'What would make that easier?' };
  const request = { ...start, answer: 'Finding people.', requestId: 'a' };
  const result = await call('ask', request);
  assert.equal(result.complete, false);
  assert.equal(result.answer, reply.followup);
  assert.deepEqual(await call('ask', request), result);
  const next = await call('ask', { ...start, answer: 'A map.', requestId: 'b' });
  assert.equal(next.complete, true);
  await assert.rejects(call('ask', { ...request, requestId: 'c' }), /ended/);
  await call('finishDiscussion', start);
  await call('finishDiscussion', start);
  let v = await call('read', c);
  assert.equal(v.questionIndex, 2);
  assert.equal(v.responses.talk.text, 'Finding people.\nA map.');
  assert.deepEqual(
    v.turns.map((t) => t.text),
    ['Rate it', '5', topic.text, 'Finding people.', reply.followup, 'A map.'],
  );
  await assert.rejects(
    call('saveResponse', {
      ...c,
      revision: v.revision,
      turnId: result.agentTurnId,
      text: 'changed',
      requestId: 'badedit',
    }),
    /own replies/,
  );
  await call('saveResponse', {
    ...c,
    revision: v.revision,
    questionId: 'rsvp',
    selections: [0],
    requestId: 'rsvp',
  });
  await call('saveResponse', {
    ...c,
    revision: v.revision + 1,
    questionId: 'second',
    requestId: 'skip',
    skip: true,
  });
  await call('saveResponse', {
    ...c,
    revision: v.revision + 2,
    turnId: next.userTurnId,
    text: 'A larger map.',
    requestId: 'edit',
  });
  await call('saveResponse', {
    ...c,
    revision: v.revision + 3,
    questionId: 'rating',
    selections: [3],
    requestId: 'rating',
  });
  v = await call('read', c);
  assert.equal(v.responses.talk.text, 'Finding people.\nA larger map.');
  assert.equal(v.turns[1].text, '4');
  assert.equal(v.turns[5].text, 'A larger map.');
  assert.equal(v.turns.at(-1).text, 'Skipped');
  await call('submit', {
    ...c,
    revision: v.revision,
    name: 'Visitor',
    emailConsent: true,
    email: 'pilot@example.org',
  });
  reply = {};
  await f.processInterviewJob('session_' + c.sessionId + '_' + v.revision);
  assert.match(sent.at(-1).text, /A larger map/);
  const state = (await db.collection('interview_findings').get()).docs.find(
    (d) => d.get('cardId') === survey.cardId,
  );
  reply = {
    text: 'Wayfinding',
    discussionThemes: [
      {
        version: v.questionVersion,
        questionId: 'talk',
        label: 'Maps',
        sessionIds: [c.sessionId, c.sessionId, 'fake'],
      },
      {
        version: v.questionVersion,
        questionId: 'second',
        label: 'Ignored',
        sessionIds: [c.sessionId],
      },
    ],
  };
  await f.processInterviewJob('findings_' + state.id + '_' + state.get('revision'));
  const report = await call('findings', survey, 'interview-owner');
  assert.deepEqual(report.questionTotals[1].themes, [
    { label: 'Maps', count: 1, sessionIds: [c.sessionId] },
  ]);
  assert.equal(report.questionTotals[3].themes, undefined);
  assert.equal(report.questionTotals[1].answered, 1);
  assert.equal(report.questionTotals[3].skipped, 1);
  const exported = await call('export', survey, 'interview-owner');
  assert.match(exported.rows[0].answers[1].discussion, /Interviewer: What would make that easier/);
  assert.match(exported.rows[0].answers[1].discussion, /Guest: A larger map/);
  assert.equal(exported.rows[0].answers[1].answer, 'Finding people.\nA larger map.');
});

test('voice discussion waits for provider verification, supports edits and blocks reuse on later questions', async (context) => {
  const { c, voice, ref } = await mixedSurvey(context, [topic, { ...topic, id: 'extra' }]);
  const data = { ...c, questionId: 'talk' },
    nonce = 'card_discussion_voice';
  await call('beginDiscussion', data);
  await f.registerInterviewVoice(voice, nonce, 'agent1');
  await ref.update({
    'discussion.startedAt': Date.now() - 133000,
    'discussion.deadline': Date.now() - 13000,
  });
  await call('voice', { ...c, nonce, conversationId: 'conv1', ended: true });
  await call('append', { ...c, nonce, turns: [{ id: 'partial', role: 'user', text: 'Draft' }] });
  await assert.rejects(call('finishDiscussion', data), /saving/);
  context.mock.method(globalThis, 'fetch', async () =>
    Response.json({
      user_id: nonce,
      agent_id: 'agent1',
      conversation_id: 'conv1',
      status: 'done',
      transcript: [
        { role: 'agent', message: topic.text },
        { role: 'user', message: 'Accessible paths.' },
        { role: 'agent', message: 'Where?' },
        { role: 'user', message: 'North entrance.' },
      ],
    }),
  );
  await call('sync', c);
  await call('finishDiscussion', data);
  const v = await call('read', c);
  assert.equal(v.turns.length, 4);
  assert(v.responses.talk.durationSeconds >= 133);
  assert.equal(v.responses.talk.text, 'Accessible paths.\nNorth entrance.');
  assert(!v.turns.some((t) => t.text === 'Draft'));
  await call('saveResponse', {
    ...c,
    revision: v.revision,
    requestId: 'edit',
    turnId: v.turns[3].id,
    text: 'South entrance.',
  });
  assert.equal((await call('read', c)).responses.talk.text, 'Accessible paths.\nSouth entrance.');
  await call('beginDiscussion', { ...c, questionId: 'extra' });
  await assert.rejects(f.registerInterviewVoice(voice, 'wrong_nonce', 'agent1'), /current/);
  await assert.rejects(f.interviewVoiceContext(voice, null), /current/);
});

test('final reply finished after the target saves once without allowing another follow-up', async (context) => {
  const { c, ref } = await mixedSurvey(context, [{ ...topic, required: true, maxFollowups: 3 }]);
  const data = { ...c, questionId: 'talk' };
  await call('beginDiscussion', data);
  await ref.update({
    'discussion.startedAt': Date.now() - 135000,
    'discussion.deadline': Date.now() - 15000,
  });
  const last = { ...data, answer: 'I finished my thought.', requestId: 'last' };
  const result = await call('ask', last);
  assert.equal(result.complete, true);
  assert.equal(result.answer, '');
  assert.deepEqual(await call('ask', last), result);
  await assert.rejects(call('ask', { ...last, requestId: 'another' }), /ended/);
  await call('finishDiscussion', data);
  const v = await call('read', c);
  assert.equal(v.responses.talk.text, last.answer);
  assert(v.responses.talk.durationSeconds >= 135);
  assert.equal(v.turns.length, 2);
});

test('timer survives resume, rejects new voice sessions and allows a required written fallback', async (context) => {
  const { c, voice, ref } = await mixedSurvey(context, [{ ...topic, required: true }]);
  const data = { ...c, questionId: 'talk' };
  await call('beginDiscussion', data);
  await ref.update({ 'discussion.deadline': Date.now() - 100 });
  assert((await call('beginDiscussion', data)).discussion.deadline < Date.now());
  await assert.rejects(f.interviewVoiceContext(voice, null), /ended/);
  await assert.rejects(call('finishDiscussion', data), /response/);
  await call('finishDiscussion', { ...data, text: 'No further comments.' });
  const v = await call('read', c);
  assert.equal(v.questionIndex, 1);
  assert.equal(v.responses.talk.text, 'No further comments.');
  assert.equal(v.turns.length, 2);
});

test('wizard checks edit access, accepts pasted and uploaded text, preserves choices and flags uncertain drafts', async () => {
  const input = { boardId: target.boardId, text: 'Choose one: Red, Green' };
  await assert.rejects(call('importQuestions', input), /Sign in/);
  await assert.rejects(call('importQuestions', input, 'unrelated-user'), /permission/);
  const run = (data) =>
    call('importQuestions', { boardId: target.boardId, ...data }, 'interview-owner');
  await assert.rejects(run({ file: { type: 'pdf', base64: 'YWJj' } }), /read/);
  await assert.rejects(
    run({ file: { type: 'txt', base64: Buffer.from('   ').toString('base64') } }),
    /readable/,
  );
  reply = {
    title: 'Favorite colors',
    questions: [
      {
        kind: 'single',
        text: 'Choose one',
        options: ['Red', 'Green'],
        id: 'ignore',
        required: true,
      },
      { kind: 'single', text: 'Bad choices', options: ['Red', 'red'] },
      ...Array.from({ length: 11 }, () => topic),
    ],
  };
  const a = await run(input);
  const b = await run({
    file: { type: 'txt', base64: Buffer.from(input.text).toString('base64') },
  });
  assert.equal(a.questions.length, 13);
  assert.equal(b.suggestions.title, reply.title);
  assert.deepEqual(b.questions[0].options, ['Red', 'Green']);
  assert.notEqual(a.questions[0].id, 'ignore');
  assert.notEqual(a.questions[0].id, b.questions[0].id);
  assert.match(a.questions[1].warning, /choices/);
  assert.equal(a.questions[2].minutes, 2);
  assert.equal(a.questions[2].maxFollowups, 3);
  const { PDFDocument } = require('pdf-lib');
  const pdf = await PDFDocument.create();
  pdf.addPage().drawText('What about a PDF survey?');
  await run({
    file: {
      type: 'pdf',
      base64: Buffer.from(await pdf.save({ useObjectStreams: false })).toString('base64'),
    },
  });
  assert.match(prompts.at(-1), /PDF survey/);
  const Zip = require('jszip');
  const zip = new Zip();
  zip.file(
    'word/document.xml',
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>What about a Word survey?</w:t></w:r></w:p></w:body></w:document>',
  );
  await run({ file: { type: 'docx', base64: await zip.generateAsync({ type: 'base64' }) } });
  assert.match(prompts.at(-1), /Word survey/);
});

test('community summaries backfill privately, respect separate consent, and revoke stale text and voice evidence', async (context) => {
  const { syncCommunityLinks, readCommunity } = require('./lib/community-summary');
  const { createElevenLabsVoiceSession } = require('./lib/index');
  const { createHash } = require('node:crypto');
  const source = { boardId: 'community-test-board', cardId: 'source' };
  const csc = { ...source, cardId: 'community', atlasId: 'interview-atlas' };
  const scope = createHash('sha256')
    .update(source.boardId + ':' + source.cardId)
    .digest('hex');
  const projection = db.doc('community_summary_knowledge/' + scope);
  const board = db.doc('boards/' + source.boardId);
  const interview = {
    ...settings,
    mode: 'quick',
    emailPolicy: 'disabled',
    questions: [{ id: 'parks', kind: 'yes-no', text: 'Improve parks?', required: true }],
  };
  const first = {
    id: source.cardId,
    title: 'Your neighborhood',
    conversation: { provider: 'atlas', atlasId: csc.atlasId, interview },
  };
  const second = (audience) => ({
    id: csc.cardId,
    title: 'Local ideas',
    authorOnly: audience === 'private',
    conversation: {
      provider: 'atlas',
      atlasId: csc.atlasId,
      communitySummary: { version: 1, interviewCardId: source.cardId, audience },
    },
  });
  const change = async (audience) => {
    const before = (await board.get()).data();
    const after = {
      owner_user_id: 'interview-owner',
      visibility: 'public',
      cards: audience ? [first, second(audience)] : [first],
    };
    await board.set(after);
    await syncCommunityLinks(source.boardId, before, after);
  };
  const build = async () => {
    const rev = (await projection.get()).get('revision');
    await f.processInterviewJob('community_' + rev);
    return (await projection.get()).data();
  };
  const seed = async (id, consent, more = {}) => {
    await db.doc('interview_sessions/' + id).set({
      ...source,
      scope,
      settings: interview,
      status: 'submitted',
      name: 'Maya',
      email: 'maya@example.org',
      summaryState: 'ready',
      summary: { text: consent ? 'Parks need more benches' : 'private historical response' },
      answers: { parks: { selections: [0], text: 'Yes' } },
      questionVersion: createHash('sha256')
        .update(JSON.stringify(interviewSettings(interview).questions))
        .digest('hex')
        .slice(0, 16),
      ...(consent ? { communityConsentVersion: 1 } : {}),
      ...more,
    });
  };
  const aiReply = (message) => {
    if (message.startsWith('Check each candidate')) return { safe: [0] };
    if (message.includes('Question "')) return { answer: 'People suggested more benches.' };
    return {
      themes: [
        { text: 'More park benches', sources: [0, 1, 2, 3, 4] },
        { text: 'Isolated observation', sources: [0, 0, 777] },
        { text: 'Contact Maya', sources: [0, 1, 2] },
        { text: 'Tell stories about individuals', sources: [0, 1, 2] },
      ],
    };
  };
  reply = aiReply;
  await change(null);
  await seed('community-legacy', false);
  await change('private');
  const initial = await build();
  assert.equal(initial.interviews, 1);
  assert.equal(initial.state, 'ready');
  await assert.rejects(call('communityStatus', csc), /unavailable/);
  assert.equal((await call('communityStatus', csc, 'interview-owner')).interviews, 1);
  assert.equal((await call('open', source)).communityNoticeVersion, undefined);
  await change('community');
  assert.equal((await call('communityStatus', csc)).state, 'pending');
  assert.equal((await build()).state, 'waiting');
  const welcome = await call('open', source);
  assert.equal(welcome.communityNoticeVersion, 1);
  const visitor = {
    ...source,
    name: 'Maya',
    consent: true,
    consentVersion: 1,
    version: welcome.version,
  };
  const declined = await call('create', visitor);
  assert.equal(
    (await db.doc('interview_sessions/' + declined.sessionId).get()).get('communityConsentVersion'),
    undefined,
  );
  const opted = await call('create', { ...visitor, communityConsentVersion: 1 });
  assert.equal(
    (await db.doc('interview_sessions/' + opted.sessionId).get()).get('communityConsentVersion'),
    1,
  );
  await seed('community-draft', true, { status: 'draft' });
  await seed('community-expired', true, { expiresAt: Timestamp.fromMillis(1) });
  await seed('community-withdrawn', true, { status: 'deleted' });
  for (let i = 0; i < 4; i++) await seed('community-' + i, true);
  await call('refreshCommunity', source, 'interview-owner');
  const waiting = await build();
  assert.equal(waiting.interviews, 4);
  assert.equal(waiting.state, 'waiting');
  assert.equal((await call('communityStatus', csc)).interviews, 0);
  await assert.rejects(call('askCommunity', { ...csc, question: 'Tell me' }), /no shareable/);
  await call('saveResponse', {
    ...opted,
    revision: 0,
    questionId: 'parks',
    selections: [0],
    requestId: 'community_answer',
  });
  await call('submit', { ...opted, name: 'Maya', email: '', emailConsent: false });
  const saved = await db.doc('interview_sessions/' + opted.sessionId).get();
  await f.processInterviewJob('session_' + opted.sessionId + '_' + saved.get('revision'));
  const promptStart = prompts.length;
  const ready = await build();
  assert.equal(ready.state, 'ready');
  assert.equal(ready.interviews, 5);
  assert.deepEqual(ready.themes, ['More park benches']);
  assert.deepEqual(ready.questions[0].choices, [
    { label: 'Yes', count: 5 },
    { label: 'No', count: 0 },
  ]);
  assert.doesNotMatch(
    prompts.slice(promptStart).join(' '),
    /private historical response|maya@example.org/,
  );
  const answer = await call('askCommunity', { ...csc, question: 'What should change?' });
  assert.match(answer.answer, /benches/);
  const evidence = (await readCommunity(csc)).instruction;
  assert.match(evidence, /More park benches/);
  assert.doesNotMatch(
    evidence,
    /Maya|community-legacy|private historical|Isolated|Tell stories about individuals|maya@example/,
  );
  await assert.rejects(call('communityStatus', { ...csc, atlasId: 'wrong' }), /unavailable/);
  await assert.rejects(call('refreshCommunity', source, 'outsider'), /authorized/);
  const oldAgent = process.env.ELEVENLABS_AGENT_ID;
  process.env.ELEVENLABS_AGENT_ID = 'agent_local_fixture';
  context.after(() => {
    if (oldAgent === undefined) delete process.env.ELEVENLABS_AGENT_ID;
    else process.env.ELEVENLABS_AGENT_ID = oldAgent;
  });
  context.mock.method(globalThis, 'fetch', async () =>
    Response.json({ signed_url: 'wss://example.test/community', voices: [] }),
  );
  const data = {
    ...csc,
    experience: 'community-summary',
    anonymousVisitorId: 'visitor_fixture_12345678',
    connectionType: 'websocket',
  };
  const voice = await createElevenLabsVoiceSession.run({ data, rawRequest: { ip: '192.0.2.113' } });
  assert.equal(voice.boardMemory, null);
  assert.equal(voice.dynamicVariables.atlas_persona_instruction, evidence);
  assert.equal(voice.dynamicVariables.community_revision, ready.revision);
  await assert.rejects(
    createElevenLabsVoiceSession.run({ data: { ...data, experience: 'talking-card' } }),
    /Community Summary/,
  );
  await call('refreshCommunity', source, 'interview-owner');
  const staleJob = 'community_' + (await projection.get()).get('revision');
  await call('remove', opted);
  await f.processInterviewJob(staleJob);
  assert.equal((await call('communityStatus', csc)).state, 'pending');
  assert.equal((await build()).state, 'waiting');
  await seed('community-replacement', true, {
    answers: { parks: { text: 'No', selections: [1] } },
  });
  await call('refreshCommunity', source, 'interview-owner');
  assert.deepEqual((await build()).questions, []);
  await projection.update({ expiresAt: Timestamp.fromMillis(1) });
  assert.equal((await readCommunity(csc)).instruction, '');
  await change(null);
  assert.equal((await projection.get()).exists, false);
  await assert.rejects(call('communityStatus', csc, 'interview-owner'), /unavailable/);
});
