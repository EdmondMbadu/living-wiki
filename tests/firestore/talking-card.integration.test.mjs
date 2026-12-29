import assert from 'node:assert/strict';
import { before, after, test } from 'node:test';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
const require = createRequire(new URL('../../functions/package.json', import.meta.url));
process.env.GCLOUD_PROJECT = 'demo-living-wiki';
const { db } = require('./lib/firebase');
const { loadTalkingCardAtlas, getTalkingCardAvatar } = require('./lib/talking-card-access');
const boardId = 'talking-access-board';
const atlasId = 'talking-private-avatar';
const cardId = 'talking-card';
const target = { boardId, cardId };
const card = { id: cardId, conversation: { provider: 'atlas', atlasId } };
const board = { owner_user_id: 'talking-owner', visibility: 'public', cards: [card] };
before(async () => {
  assert.ok(process.env.FIRESTORE_EMULATOR_HOST, 'Use the emulator, never production.');
  await db.collection('atlases').doc(atlasId).set({
    user_id: 'talking-owner', is_public: false, name: 'Private guide', wiki_type: 'person',
    persona_prompt: 'Private prompt', admin_user_ids: ['talking-admin'],
    chat_guide: { name: 'Private guide', image_url: '' },
  });
});
after(async () => {
  await db.collection('atlases').doc(atlasId).delete();
  await db.collection('boards').doc(boardId).delete();
});
for (const visibility of ['public', 'unlisted', 'private']) {
  test(`private avatar remains private and conversation access follows the ${visibility} board`, async () => {
    await db.collection('boards').doc(boardId).set({ ...board, visibility });
    for (const uid of [null, 'visitor']) {
      if (visibility === 'private') {
        await assert.rejects(loadTalkingCardAtlas(atlasId, uid, target), { code: 'permission-denied' });
      } else {
        const result = await loadTalkingCardAtlas(atlasId, uid, target);
        assert.equal(result.id, atlasId);
        assert.equal(result.is_public, false);
        const response = await getTalkingCardAvatar.run({ data: { atlasId, ...target }, auth: uid ? { uid } : undefined });
        assert.equal(response.atlas.name, 'Private guide');
        for (const key of ['persona_prompt', 'admin_user_ids', 'user_id']) assert.equal(key in response.atlas, false);
      }
    }
    assert.equal((await loadTalkingCardAtlas(atlasId, 'talking-owner', target)).is_public, false);
    assert.equal((await db.collection('atlases').doc(atlasId).get()).data().is_public, false);
  });
}
for (const [label, data, selectedTarget] of [
  ['foreign board owner', { ...board, owner_user_id: 'other-owner' }, target],
  ['hidden card', { ...board, cards: [{ ...card, authorOnly: true }] }, target],
  ['hidden by tag', { ...board, cards: [{ ...card, tags: ['author-only'] }] }, target],
  ['missing card', { ...board, cards: [] }, target],
  ['wrong avatar', { ...board, cards: [{ ...card, conversation: { provider: 'atlas', atlasId: 'other' } }] }, target],
  ['forged card id', board, { ...target, cardId: 'other-card' }],
  ['no board context', board, {}],
  ['missing board', board, { ...target, boardId: 'absent-board' }],
  ['team board', { ...board, team_id: 'private-team' }, target],
  ['hidden parent', { ...board, cards: [{ id: 'parent', authorOnly: true, relatedCards: [card] }] }, target],
]) {
  test(`visitor cannot access a private avatar with ${label}`, async () => {
    await db.collection('boards').doc(boardId).set(data);
    await assert.rejects(loadTalkingCardAtlas(atlasId, 'visitor', selectedTarget), { code: 'permission-denied' });
  });
}
test('a visible nested Talking Card grants access and removing it revokes access', async () => {
  await db.collection('boards').doc(boardId).set({ ...board, cards: [{ id: 'parent', relatedCards: [card] }] });
  await loadTalkingCardAtlas(atlasId, null, target);
  await db.collection('boards').doc(boardId).update({ cards: [] });
  await assert.rejects(loadTalkingCardAtlas(atlasId, null, target), { code: 'permission-denied' });
});

test('typed conversation uses the verified private-avatar owner and rejects forged board context', async () => {
  const pipeline = require('./lib/pipeline');
  const originalQuery = pipeline.runPublicAtlasQuery;
  let captured;
  pipeline.runPublicAtlasQuery = async (options) => { captured = options; return { answer: 'Fixture answer' }; };
  try {
    const { askPublicAtlas } = require('./lib/index');
    await db.collection('boards').doc(boardId).set(board);
    const request = { data: { atlasId, ...target, question: 'What can I learn?', anonymousVisitorId: 'visitor_fixture_12345678' } };
    const response = await askPublicAtlas.run(request);
    assert.equal(response.answer, 'Fixture answer');
    assert.equal(captured.atlasOwnerUserId, 'talking-owner');
    await assert.rejects(askPublicAtlas.run({ data: { ...request.data, cardId: 'forged' } }), { code: 'permission-denied' });
    await db.collection('boards').doc(boardId).update({ visibility: 'private' });
    await assert.rejects(askPublicAtlas.run(request), { code: 'permission-denied' });
  } finally { pipeline.runPublicAtlasQuery = originalQuery; }
});

test('voice sessions follow board access without publishing the avatar or calling a live provider', async () => {
  const originalFetch = globalThis.fetch;
  const keys = ['ELEVENLABS_API_KEY', 'ELEVENLABS_AGENT_ID'];
  const previous = keys.map(key => process.env[key]);
  process.env.ELEVENLABS_API_KEY = 'local-fixture-key';
  process.env.ELEVENLABS_AGENT_ID = 'agent_local_fixture';
  globalThis.fetch = async () => new Response(JSON.stringify({ signed_url: 'wss://example.test/fixture', voices: [] }), { status: 200 });
  try {
    const { createElevenLabsVoiceSession } = require('./lib/index');
    await db.collection('boards').doc(boardId).set(board);
    const request = { data: { atlasId, ...target, experience: 'talking-card', anonymousVisitorId: 'visitor_fixture_12345678', connectionType: 'websocket' } };
    const session = await createElevenLabsVoiceSession.run(request);
    assert.equal(session.signedUrl, 'wss://example.test/fixture');
    assert.equal(session.dynamicVariables.board_id, boardId);
    assert.equal(session.dynamicVariables.card_id, cardId);
    await assert.rejects(createElevenLabsVoiceSession.run({ data: { ...request.data, cardId: 'forged' } }), { code: 'permission-denied' });
    await db.collection('boards').doc(boardId).update({ visibility: 'private' });
    await assert.rejects(createElevenLabsVoiceSession.run(request), { code: 'permission-denied' });
    assert.equal((await db.collection('atlases').doc(atlasId).get()).data().is_public, false);
  } finally {
    globalThis.fetch = originalFetch;
    keys.forEach((key, index) => { if (previous[index] === undefined) delete process.env[key]; else process.env[key] = previous[index]; });
  }
});

test('Alter Ego voice startup accepts the private session credentials and rejects missing or wrong keys', async (context) => {
  const { createElevenLabsVoiceSession } = require('./lib/index');
  const { ALTER_EGO_DEFAULTS } = require('./lib/alter-ego-model');
  const { Timestamp } = require('firebase-admin/firestore');
  const sessionId = 'talking-alter-ego-private-session';
  const key = 'a'.repeat(64);
  const ref = db.collection('alter_ego_sessions').doc(sessionId);
  const keys = { ELEVENLABS_API_KEY: 'local-fixture-key', ELEVENLABS_AGENT_ID: 'agent_local_fixture' };
  const previous = Object.entries(keys).map(([name]) => [name, process.env[name]]);
  Object.assign(process.env, keys);
  context.after(async () => {
    await ref.delete();
    for (const [name, value] of previous) {
      if (value === undefined) delete process.env[name]; else process.env[name] = value;
    }
  });
  context.mock.method(globalThis, 'fetch', async () => Response.json({signed_url:'wss://example.test/alter-ego',voices:[]}));
  await db.collection('boards').doc(boardId).set({...board,cards:[{...card,title:'George Washington',conversation:{...card.conversation,alterEgo:ALTER_EGO_DEFAULTS}}]});
  await ref.set({boardId,cardId,atlasId,name:'Alex',hostName:'George Washington',settings:ALTER_EGO_DEFAULTS,turns:[],status:'interview',keyHash:createHash('sha256').update(key).digest('hex'),expiresAt:Timestamp.fromMillis(Date.now()+3600000)});
  const data={atlasId,...target,experience:'alter-ego',anonymousVisitorId:'visitor_fixture_12345678',connectionType:'websocket'};
  await assert.rejects(createElevenLabsVoiceSession.run({data}), {code:'not-found'});
  await assert.rejects(createElevenLabsVoiceSession.run({data:{...data,alterEgoSessionId:sessionId,alterEgoKey:'b'.repeat(64)}}), {code:'not-found'});
  const session=await createElevenLabsVoiceSession.run({data:{...data,alterEgoSessionId:sessionId,alterEgoKey:key}});
  assert.equal(session.signedUrl,'wss://example.test/alter-ego');
  assert.equal(session.boardMemory,null);
  assert.match(session.dynamicVariables.atlas_persona_instruction,/approved questions/i);
  assert.match(session.dynamicVariables.atlas_persona_instruction,/Alex/);
});

test('a shared board-library voice can be previewed, saved, and used by a Talking Card', async (context) => {
  const { createElevenLabsVoiceSession, getAtlasSpeechVoiceConfig, selectAtlasCatalogVoice, synthesizeChatAnswerSpeech } = require('./lib/index');
  const [voice] = JSON.parse(readFileSync(new URL('../../functions/src/stack-library-voices.json', import.meta.url)));
  const previews = JSON.parse(readFileSync(new URL('../../functions/src/stack-library-voice-previews.json', import.meta.url)));
  const catalogVoiceId = `shared-${voice.providerVoiceId}`;
  const data = { atlasId, catalogVoiceId };
  const auth = { uid: board.owner_user_id, token: {} };
  const settings = db.collection('atlas_integrations').doc(atlasId);
  const keys = { ELEVENLABS_API_KEY: 'local-fixture-key', ELEVENLABS_AGENT_ID: 'agent_local_fixture', ELEVENLABS_TTS_VOICE_OVERRIDES_ENABLED: 'true' };
  const previous = Object.keys(keys).map((key) => [key, process.env[key]]);
  Object.assign(process.env, keys);
  context.after(async () => {
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await settings.delete();
  });
  const provider = context.mock.method(globalThis, 'fetch', async (input) => {
    const url = new URL(String(input));
    assert.equal(url.origin, 'https://api.elevenlabs.io');
    if (url.pathname === `/v1/voices/${voice.providerVoiceId}`) return Response.json({ voice_id: voice.providerVoiceId });
    assert.equal(url.pathname, '/v1/convai/conversation/get-signed-url');
    return Response.json({ signed_url: 'wss://example.test/fixture' });
  });

  const preview = await synthesizeChatAnswerSpeech.run({ auth, data: {
    mode: 'voice-preview', narratorVoiceId: catalogVoiceId, text: 'Welcome to this board.',
  } });
  assert.equal(preview.audioUrl, previews[voice.providerVoiceId]);
  assert.equal(provider.mock.callCount(), 0);

  await assert.rejects(selectAtlasCatalogVoice.run({ data, auth: { uid: 'visitor', token: {} } }), { code: 'permission-denied' });
  await assert.rejects(selectAtlasCatalogVoice.run({ data: { ...data, catalogVoiceId: 'shared-unknown' }, auth }), { code: 'not-found' });
  const { config } = await selectAtlasCatalogVoice.run({ data, auth });
  assert.equal(config.catalogVoiceId, catalogVoiceId);
  assert.equal(config.name, voice.name);
  assert.equal(config.source, 'catalog');
  assert.equal((await getAtlasSpeechVoiceConfig.run({ data: { atlasId }, auth })).config.catalogVoiceId, catalogVoiceId);
  assert.equal((await settings.get()).data().speech_voice.provider_voice_id, voice.providerVoiceId);

  await db.collection('boards').doc(boardId).set(board);
  const session = await createElevenLabsVoiceSession.run({ data: {
    atlasId, ...target, experience: 'talking-card', connectionType: 'websocket', anonymousVisitorId: 'visitor_fixture_12345678',
  } });
  assert.equal(session.voiceId, voice.providerVoiceId);
  assert.equal(session.voiceName, voice.name);
  // Saving verifies the voice, and starting a session deliberately rechecks it fresh.
  assert.deepEqual(provider.mock.calls.map(c=>new URL(String(c.arguments[0])).pathname), [
    `/v1/voices/${voice.providerVoiceId}`, `/v1/voices/${voice.providerVoiceId}`, '/v1/convai/conversation/get-signed-url',
  ]);
});

test('sponsor speech uses server-approved text and rechecks board/card access before using cached audio', async () => {
  const { storage } = require('./lib/firebase');
  const originalBucket = storage.bucket, originalFetch = globalThis.fetch;
  const previousKey = process.env.ELEVENLABS_API_KEY;
  process.env.ELEVENLABS_API_KEY = 'local-fixture-key';
  const file = { exists: async () => [true], getMetadata: async () => [{ metadata: { firebaseStorageDownloadTokens: 'fixture-token' } }] };
  storage.bucket = () => ({ name: 'demo-living-wiki', file: () => file });
  globalThis.fetch = async () => { throw new Error('No live provider calls are allowed in this test.'); };
  const sponsor = { name: 'William Penn Foundation', message: 'Our conversation today has been generously supported by a grant from the William Penn Foundation of Philadelphia.' };
  try {
    const { synthesizeChatAnswerSpeech } = require('./lib/index');
    await db.collection('boards').doc(boardId).set({ ...board, sponsorship: sponsor });
    const data = { mode: 'sponsorship', atlasId, ...target, anonymousVisitorId: 'visitor_fixture_12345678', expectedMessage: sponsor.message, text: 'Injected visitor text must never be spoken.' };
    const result = await synthesizeChatAnswerSpeech.run({ data });
    assert.equal(result.speechText, sponsor.message); assert.equal(result.cached, true);
    assert.ok(result.audioUrl.startsWith('https://firebasestorage.googleapis.com/'));
    await assert.rejects(synthesizeChatAnswerSpeech.run({ data: { ...data, expectedMessage: 'Stale message' } }), { code: 'failed-precondition' });
    await assert.rejects(synthesizeChatAnswerSpeech.run({ data: { ...data, cardId: 'forged' } }));
    await db.collection('boards').doc(boardId).update({ visibility: 'private' });
    await assert.rejects(synthesizeChatAnswerSpeech.run({ data }), { code: 'permission-denied' });
    await db.collection('boards').doc(boardId).set({ ...board, sponsorship: sponsor, cards: [{ ...card, conversation: { ...card.conversation, sponsorship: { mode: 'off' } } }] });
    await assert.rejects(synthesizeChatAnswerSpeech.run({ data }), { code: 'failed-precondition' });
    await assert.rejects(synthesizeChatAnswerSpeech.run({ data: { ...data, preview: true, sponsor } }), { code: 'permission-denied' });
    await db.collection('boards').doc(boardId).set({ ...board, sponsorship: sponsor, cards: [{ id: 'parent', relatedCards: [card] }] });
    assert.equal((await synthesizeChatAnswerSpeech.run({ data })).speechText, sponsor.message);
    await db.collection('boards').doc(boardId).update({ cards: [{ id: 'parent', authorOnly: true, relatedCards: [card] }] });
    await assert.rejects(synthesizeChatAnswerSpeech.run({ data }));
  } finally {
    storage.bucket = originalBucket; globalThis.fetch = originalFetch;
    if (previousKey === undefined) delete process.env.ELEVENLABS_API_KEY; else process.env.ELEVENLABS_API_KEY = previousKey;
  }
});

test('follow-up uses only accessible same-board guides, keeps the note and unlisted links private, and handles translation outages', async t => {
  const gemini = require('./lib/gemini');
  const translation = require('./lib/board-translation-provider');
  const mail = require('@sendgrid/mail');
  const previousKey = process.env.SENDGRID_API_KEY;
  process.env.SENDGRID_API_KEY = 'SG.local.fixture';
  t.after(() => {
    if (previousKey === undefined) delete process.env.SENDGRID_API_KEY;
    else process.env.SENDGRID_API_KEY = previousKey;
  });
  const peer = id => ({ id, title: id, conversation: {provider:'atlas', atlasId:'followup-' + id} });
  const cards = [
    card, peer('franklin'), peer('ada'), { ...peer('ada'),id:'duplicate' },
    { ...peer('optout'), conversation:{...peer('optout').conversation, transfer:{enabled:false}} },
    { ...peer('hidden'), authorOnly:true, relatedCards:[peer('nested')] },
    { ...peer('event'), conversation:{...peer('event').conversation,event:{}} },
    peer('private'), peer('disabled'), peer('gone'),
  ];
  const ids = ['franklin','ada','optout','hidden','nested','event','private','disabled'];
  const slug = 'followup-private-group';
  await db.doc('boards/' + boardId).set({ ...board, title:'Unlisted group', custom_slug:slug, visibility:'unlisted', cards });
  await Promise.all(ids.map(id => db.doc('atlases/followup-' + id).set({
    user_id: id === 'private' ? 'another-owner' : board.owner_user_id, disabled:id === 'disabled',
    chat_guide:{ name:id, image_url:'https://example.test/' + id + '.jpg', system_prompt:'private prompt' },
  })));
  const saved = [];
  t.after(async () => {
    await Promise.all([...ids.map(id => db.doc('atlases/followup-' + id)), ...saved].map(ref => ref.delete()));
    await db.doc('boards/' + boardId).set(board);
  });
  const sent = [];
  t.mock.method(mail, 'send', async m => { sent.push(m); return [{ statusCode:202, headers:{} }]; });
  t.mock.method(gemini, 'extractMappableLocations', async () => []);
  const takeaway = {title:'Test an idea',next:'Ask a customer.',items:['Purpose','People','Pain','Proof'].map(label => ({
    label, text:label + ' in context.',icon:'target',
  }))};
  let context;
  t.mock.method(gemini, 'generateVoiceConversationRecap', async input => {
    context = input.followUp;
    return { title:'Which customers?', summary:'Choose a group.', contextual_answer:'Study their needs.',
      key_questions:[], useful_takeaways:['Test your idea'], suggested_places:[],
      followUp:{ topic:'Strategy', note:'Private recipient note',takeaway,
        recommendations:[{position:2,reason:'Measure demand.'},{position:1,reason:'Try an experiment.'},{position:3,reason:'Missing choice.'}] } };
  });
  let outage = false;
  t.mock.method(translation, 'translateRecapEmailTextSegments', async parts => {
    if (outage) throw Error('offline');
    return parts.map(p => ({ ...p, text:'FR ' + p.text }));
  });
  const { sendVoiceConversationSummary, getAnswerCard } = require('./lib/index');
  const request = { data:{ ...target,atlasId,source:'talking_card',language:'fr',recipientEmail:'guest@example.test',
    anonymousVisitorId:'visitor_followup_12345678', advisors:[{name:'forged'}], transcript:[
      {role:'user',text:'A private visitor message'}, {role:'agent',text:'A private response'},
    ] } };
  const result = await sendVoiceConversationSummary.run(request);
  saved.push(db.doc('answer_cards/' + result.answerCardId),db.doc('voice_conversation_summaries/' + result.summaryId));
  assert.deepEqual(context.advisors.map(a => a.name),['franklin','ada']);
  assert.doesNotMatch(JSON.stringify(context), /private prompt|followup-ada|example.test/);
  assert.match(sent[0].html,/FR Private recipient note/);
  assert.match(sent[0].html,/FR Proof/);
  assert.match(sent[0].html,/fr\/boards\/followup-private-group\?card=ada&amp;contentLang=fr/);
  assert.match(sent[0].html,/panel=setup/);
  assert.doesNotMatch(sent[0].html,/forged|Missing choice|card=disabled|card=private|card=optout/);
  const publicCard = (await getAnswerCard.run({data:{cardId:result.answerCardId}})).card;
  assert.equal(publicCard.visual.takeaway.items[3].label,'FR Proof');
  assert.doesNotMatch(JSON.stringify(publicCard), /Private recipient|private visitor|guest@example|Unlisted group|followup-private-group|Measure demand|#resume|franklin/);
  outage = true;
  const offline = await sendVoiceConversationSummary.run(request);
  saved.push(db.doc('voice_conversation_summaries/' + offline.summaryId));
  assert.equal(offline.answerCardId,null);
  assert.match(sent[1].html,/Extrait de la conversation/);
  assert.match(sent[1].html,/Poursuivre la conversation avec Private guide/);
  assert.match(sent[1].html,/Suite de votre conversation/);
  assert.doesNotMatch(sent[1].html,/Private recipient|panel=setup/);
  assert.equal(sent.length,2);
});

test('the sender recovers from exhausted Gemini credits and still sends one clean personal email if both calls fail', async t => {
  const {sendVoiceConversationSummary, getAnswerCard} = require('./lib/index');
  const ai = require('@google/genai');
  const sent = [], saved = [], attempts = [];
  const env = {SENDGRID_API_KEY:'SG.local.fixture',GEMINI_API_KEY:'fixture',TALKING_CARD_RECAP_VERTEX:'true'};
  const previous = Object.fromEntries(Object.keys(env).map(k => [k, process.env[k]]));
  Object.assign(process.env,env);
  t.after(async () => {
    for (const [key,value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await Promise.all(saved.map(ref => ref.delete()));
    await db.doc('boards/' + boardId).set(board);
  });
  await db.doc('boards/' + boardId).set({...board,title:'Writers',cards:[{...card,imageUrl:'https://example.test/writer.png'}]});
  t.mock.method(require('@sendgrid/mail'),'send',async message => {
    sent.push(message);
    return [{statusCode:202,headers:{}}];
  });
  let outage = false;
  t.mock.method(ai,'GoogleGenAI',function(options) {
    this.models={generateContent:async request => {
      attempts.push({vertex:!!options.vertexai, contents:request.contents});
      if (!options.vertexai) throw Object.assign(new Error('Prepayment credits are depleted'),{status:402});
      if (outage) throw new Error('offline');
      return {text:JSON.stringify({
        title:'A stronger opening',summary:'Bring the scene to life.',contextual_answer:'Draw on the senses.',
        topic:'Writing',guide_note:'Find one sound you remember.',recommendations:[],
        takeaway:{title:'Writing a scene',items:[
          {label:'Sound',text:'Name one sound.',icon:'book'},
          {label:'Movement',text:'Show a reaction.',icon:'people'},
        ],next:'Read your opening aloud.'},
      })};
    }};
  });
  const request={data:{...target,atlasId,source:'talking_card',language:'en',recipientEmail:'writer@example.test',
    anonymousVisitorId:'visitor_recovery_12345678',transcript:[
      {role:'user',text:'What makes a scene vivid?'},
      {role:'agent',text:'[Private guide] [thoughtful] Begin with the sound of the river.'},
      {role:'user',text:'Thank you!'},
      {role:'agent',text:'[Private guide] [warm] It has been a genuine pleasure speaking with you.'},
    ]}};
  const recovered=await sendVoiceConversationSummary.run(request);
  saved.push(db.doc('voice_conversation_summaries/'+recovered.summaryId));
  assert.ok(recovered.answerCardId);
  saved.push(db.doc('answer_cards/'+recovered.answerCardId));
  const publicCard=(await getAnswerCard.run({data:{cardId:recovered.answerCardId}})).card;
  assert.equal(publicCard.visual.takeaway.next,'Read your opening aloud.');
  assert.doesNotMatch(JSON.stringify(publicCard),/sound of the river|one sound you remember|pleasure speaking/);
  assert.match(sent[0].html,/Find one sound you remember/);
  assert.match(sent[0].html,/View full recap/);
  outage=true;
  const offline=await sendVoiceConversationSummary.run(request);
  saved.push(db.doc('voice_conversation_summaries/'+offline.summaryId));
  assert.equal(offline.answerCardId,null);
  assert.equal(sent.length,2);
  assert.deepEqual(attempts.map(a=>a.vertex),[false,true,false,true]);
  assert.doesNotMatch(JSON.stringify(attempts),/\[warm\]|\[thoughtful\]/);
  for (const message of sent) {
    assert.match(message.html,/Conversation follow-up/);
    assert.match(message.html,/writer\.png/);
    assert.match(message.text,/Continue with Private guide/);
    assert.doesNotMatch(message.html+message.text,/\[warm\]|\[Private guide\]|pleasure speaking/);
    const text=Buffer.from(message.attachments[0].content,'base64').toString();
    assert.match(text,/Private guide: It has been a genuine pleasure/);
    assert.doesNotMatch(text,/\[warm\]|\[Private guide\]|\[thoughtful\]/);
  }
  assert.match(sent[1].html,/Begin with the sound of the river/);
  assert.doesNotMatch(sent[1].html,/View full recap|answer-card\/|Read your opening/);
});

test('recap email includes the saved acknowledgement exactly once even when the AI summary omits it', async () => {
  const gemini = require('./lib/gemini');
  const mail = require('@sendgrid/mail');
  const originalRecap = gemini.generateVoiceConversationRecap, originalLocations = gemini.extractMappableLocations, originalSend = mail.send;
  const previousKey = process.env.SENDGRID_API_KEY;
  process.env.SENDGRID_API_KEY = 'SG.local.fixture';
  const sponsor = { name: 'William Penn Foundation', message: 'Approved sponsor acknowledgement <literal> & exact wording.', banner: { imageUrl: 'https://example.com/sponsor.png', storagePath: `sponsor-banners/${boardId}/${'a'.repeat(64)}.png`, url: 'https://sponsor.example/visit', width: 1200, height: 300 } };
  let sent, submissions = 0;
  gemini.generateVoiceConversationRecap = async () => ({ title: 'Our conversation', summary: 'An educational conversation.', key_questions: [], useful_takeaways: [], contextual_answer: 'A useful answer.', suggested_places: [] });
  gemini.extractMappableLocations = async () => [];
  mail.send = async message => { sent = message; submissions += 1; return [{ statusCode: 202, headers: { 'x-message-id': 'local-fixture' } }]; };
  try {
    const { sendVoiceConversationSummary } = require('./lib/index');
    const { beginCardText, finishCardText, getCardConversation } = require('./lib/card-analytics');
    await db.collection('boards').doc(boardId).set({ ...board, sponsorship: sponsor });
    const sessionId = 'talking-recap-test-session';
    const conversation = await beginCardText({ data: { ...target, question: 'What can I learn about history?',
      anonymousVisitorId: 'visitor_fixture_12345678', analyticsVisitorId: 'recap-test-browser',
      analyticsSessionId: sessionId, analyticsRequestId: 'recap-test-question' } }, { id: atlasId, user_id: 'talking-owner' });
    await finishCardText(conversation, { answer: 'You can explore the record and ask questions about it.' });
    const recapRequest = { data: { requestId: 'sponsor-recap-request-fixture', atlasId, ...target, source: 'talking_card', anonymousVisitorId: 'visitor_fixture_12345678', recipientEmail: 'visitor@example.test', createAnswerCard: false,
      textSessions: [sessionId], shareRecapEmailWithAnalytics: true,
      sponsorship: { name: 'Forged', message: 'FORGED SPONSOR' }, transcript: [{ role: 'user', text: 'What can I learn about history?' }, { role: 'agent', text: 'You can explore the record and ask questions about it.' }] } };
    const result = await sendVoiceConversationSummary.run(recapRequest);
    assert.equal(result.sent, true);
    assert.match(sent.html, /livingwiki-email-logo\.png/);
    assert.equal(sent.attachments?.[0]?.filename, 'conversation-transcript.txt');
    assert.match(Buffer.from(sent.attachments[0].content,'base64').toString('utf8'), /What can I learn about history\?/);
    assert.match(sent.html, /https:\/\/www.livingwiki.com\/sponsor-click\/[a-f0-9]{64}/);
    assert.ok(sent.html.indexOf('alt="William Penn Foundation"') > sent.html.indexOf('Conversation transcript attached'));
    assert.equal((await sendVoiceConversationSummary.run(recapRequest)).sent, true);
    assert.equal(submissions, 1, 'retry must not submit another sponsored email');
    const tracked = await db.collection('sponsor_email_links').where('board_id', '==', boardId).get();
    assert.equal(tracked.size, 1); assert.equal(tracked.docs[0].data().state, 'sent');
    for (const doc of tracked.docs) await doc.ref.delete();
    assert.equal(sent.text.split(sponsor.message).length - 1, 1);
    assert.ok(sent.html.includes('Approved sponsor acknowledgement &lt;literal&gt; &amp; exact wording.'));
    assert.ok(!sent.html.includes('FORGED SPONSOR')); assert.ok(!sent.text.includes('FORGED SPONSOR'));
    const detail = await getCardConversation.run({ data: { ...target, conversationId: conversation.ref.id }, auth: { uid: 'talking-owner' } });
    assert.deepEqual(detail.conversation.participant, { recapEmail: 'visitor@example.test' });
    const followUp = { ...recapRequest.data, requestId:'recap-illustrated-followup', createAnswerCard:true,
      transcript: [{role:'user',text:'Private transcript sentinel'}, {role:'agent',text:'Private answer sentinel',
        excerpts:[{location:'Page 3',text:'Private excerpt sentinel'}]}] };
    const saved = await sendVoiceConversationSummary.run({data:followUp});
    assert.ok(saved.answerCardId);
    const publicCard = await db.doc('answer_cards/' + saved.answerCardId).get();
    assert.doesNotMatch(JSON.stringify(publicCard.data()),/sentinel|visitor@example|#resume/);
    assert.ok(sent.html.includes('/assets/recaps/v1/' + publicCard.get('visual.art') + '.jpg'));
    assert.ok(sent.html.includes(saved.answerCardUrl + '#resume='));
    assert.match(sent.html,/Private excerpt sentinel/);
    assert.doesNotMatch(sent.html,/Private transcript sentinel/);
    assert.match(Buffer.from(sent.attachments[0].content,'base64').toString(),/Private transcript sentinel/);
    await publicCard.ref.delete();
    gemini.generateVoiceConversationRecap = async () => ({
      fallback:true, title:'Recap', summary:'Recap', contextual_answer:'', suggested_places:[], useful_takeaways:[], key_questions:[]
    });
    const offline = await sendVoiceConversationSummary.run({data:{...followUp, requestId:'offline-recap-example', language:'fr',
      transcript:[{role:'user',text:'Que signifie cette phrase ?'}, {role:'agent',text:'Elle invite à réfléchir par soi-même.'}]}});
    assert.equal(offline.answerCardId,null);
    assert.match(sent.html,/Extrait de la conversation/);
    assert.match(sent.html,/Elle invite à réfléchir par soi-même/);
    assert.match(sent.html,/Poursuivre la conversation/);
    assert.match(sent.html,/assets\/recaps\/v1/);
    assert.doesNotMatch(sent.html,/answer-card\//);
    const cleanup = await db.collection('sponsor_email_links').where('board_id', '==', boardId).get();
    for (const doc of cleanup.docs) await doc.ref.delete();
    await db.recursiveDelete(conversation.ref);
    const summaries = await db.collection('voice_conversation_summaries').where('board_id', '==', boardId).get();
    for (const doc of summaries.docs) { assert.deepEqual(doc.data().sponsorship, sponsor); await doc.ref.delete(); }
  } finally {
    gemini.generateVoiceConversationRecap = originalRecap; gemini.extractMappableLocations = originalLocations; mail.send = originalSend;
    if (previousKey === undefined) delete process.env.SENDGRID_API_KEY; else process.env.SENDGRID_API_KEY = previousKey;
  }
});
