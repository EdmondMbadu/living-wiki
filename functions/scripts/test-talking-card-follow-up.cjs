const { test } = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { readVisual } = require('../lib/recap-visual');
const { readFollowUp } = require('../lib/follow-up-content');
const { readTakeaway, takeawayIcons } = require('../lib/recap-takeaway');
const { prepareRecapEmailCopy } = require('../lib/recap-email-localization');
const {
  buildVoiceConversationSummaryEmail: render,
} = require('../lib/voice-conversation-summary-email');
const { followUpEnabled, selectedAdvisors } = require('../lib/talking-card-follow-up');
const { CONTENT_LANGUAGES } = require('../lib/content-language');

const takeaway = {
  title: 'A customer hypothesis to test',
  items: [
    { label: 'Purpose', text: 'Give founders a fresh way to reach buyers.', icon: 'target' },
    { label: 'People', text: 'Founders whose first sales have stalled.', icon: 'people' },
    { label: 'Pain', text: 'Their usual pitch has stopped working.', icon: 'mountain' },
    { label: 'Proof', text: 'Will they try a new pitch this week?', icon: 'flask' },
  ],
  example: {
    label: 'Your working pitch',
    text: 'I help founders with stalled sales find a fresh way to reach their next customer.',
  },
  next: 'Interview three founders. Ask each one, “What did you try the last time sales slowed down?”',
};
const advisors = [
  ['Benjamin Franklin', 'Design a low-cost sales experiment.'],
  ['Ada Lovelace', 'Choose a signal that shows real demand.'],
  ['Ralph Waldo Emerson', 'Explore what your customers value.'],
].map(([name, reason], index) => ({ name, reason, cardId: 'peer' + index, image: null }));
const base = {
  recipientEmail: 'guest@example.test',
  recipientName: null,
  atlasName: 'Sun Tzu',
  cityName: null,
  source: 'talking_card',
  cardId: 'strategy',
  talkingCardAvatar: { name: 'Sun Tzu', imageUrl: null },
  continueChatUrl: 'https://livingwiki.com/boards/strategy-group',
  answerCardUrl: 'https://livingwiki.com/answer-card/carddemo',
  placeLinks: [],
  visual: {
    art: 'business-07',
    headline: 'How do I identify my ideal customer?',
    lead: 'Start with a specific problem.',
    steps: [],
    question: 'Who might need help?',
    takeaway,
  },
  followUp: {
    boardTitle: 'Franklin’s Junto',
    topic: 'Strategy',
    panel: true,
    direct: true,
    advisors,
    note: 'You want to help people see a way forward when they feel stuck. I’d start with founders whose sales have stalled. What have they already tried?',
  },
  summary: {
    title: 'Customer strategy',
    summary: 'Start with a problem.',
    transcriptText: 'You: A private question\nLiving Wiki: A private answer',
  },
};

test('the complete email has a direct guide action, a separate share-safe return, a four-part framework, advisors and panel', () => {
  const mail = render(base);
  const doc = new JSDOM(mail.html).window.document;
  assert.equal(doc.querySelectorAll('.lw-tile').length, 4);
  assert.equal(doc.querySelectorAll('.lw-speak').length, 3);
  const links = [...doc.links].map((a) => a.href);
  const board = base.continueChatUrl;
  const destinations = links.map((link) => {
    const target = new URL(link);
    if (target.pathname.startsWith('/boards/')) {
      assert.equal(target.searchParams.get('utm_source'), 'email');
      assert.equal(target.searchParams.get('utm_medium'), 'email');
      assert.equal(target.searchParams.get('lw_channel'), 'online');
      for (const name of ['utm_source', 'utm_medium', 'utm_campaign', 'lw_channel'])
        target.searchParams.delete(name);
    }
    return target.href;
  });
  assert.deepEqual(destinations, [
    board + '?card=strategy',
    base.answerCardUrl + '#resume=%2Fboards%2Fstrategy-group%3Fcard%3Dstrategy',
    ...advisors.map((a) => board + '?card=' + a.cardId),
    board + '?view=cards&panel=setup',
  ]);
  for (const url of links) assert.ok(mail.text.includes(url));
  for (const s of [
    'Continue with Sun Tzu',
    'Proof',
    takeaway.example.text,
    takeaway.next,
    ...advisors.map((a) => a.reason),
  ]) {
    assert.ok(doc.body.textContent.includes(s) && mail.text.includes(s), s);
  }
  assert.doesNotMatch(mail.html + mail.text, /A private question|Who might need help/);
  assert.match(mail.transcript, /A private question/);
  assert.ok(Buffer.byteLength(mail.html) < 34000);
  for (const icon of takeawayIcons) {
    const png = readFileSync(join(__dirname, '../../public/assets/recaps/icons', icon + '.png'));
    assert.equal(png.toString('ascii', 1, 4), 'PNG');
  }
});

test('translated links keep the visitor language and HTML escapes untrusted strings, even if card creation fails', async () => {
  const data = {
    ...base,
    talkingCardAvatar: { name: 'A & B', imageUrl: 'javascript:alert(1)' },
    followUp: { ...base.followUp, boardTitle: '<object> & Co', panel: false },
  };
  for (const { id, direction } of CONTENT_LANGUAGES) {
    const copy = await prepareRecapEmailCopy(
      id,
      (c) => render(data, id, c),
      async (parts) => parts.map((p) => ({ ...p, text: id + ' ' + p.text })),
    );
    const mail = render({ ...data, answerCardUrl: null }, id, copy);
    const doc = new JSDOM(mail.html).window.document;
    assert.equal(doc.documentElement.dir, direction);
    assert.equal(doc.querySelectorAll('object,script').length, 0);
    assert.equal(doc.querySelectorAll('img[src^="javascript"]').length, 0);
    assert.match(mail.html, /&lt;object&gt; &amp; Co/);
    assert.doesNotMatch(mail.text, /View full recap|panel=|answer-card/);
    assert.equal(doc.links[0].pathname, (id === 'en' ? '' : '/' + id) + '/boards/strategy-group');
    for (const a of doc.links)
      assert.equal(new URL(a.href).searchParams.get('contentLang'), id === 'en' ? null : id);
    assert.ok(doc.body.textContent.includes(copy(takeaway.next)));
  }
});

test('the board pilot uses exact IDs, supports rollback and preserves eligibility checks', (t) => {
  const key = 'TALKING_CARD_FOLLOWUP_BOARDS';
  const original = process.env[key];
  t.after(() => {
    if (original === undefined) delete process.env[key];
    else process.env[key] = original;
  });
  delete process.env[key];
  assert.equal(followUpEnabled('junto', {}), true);
  process.env[key] = 'first, junto ,third';
  assert.equal(followUpEnabled('junto', {}), true);
  assert.equal(followUpEnabled('jun', {}), false);
  assert.equal(followUpEnabled('junto', { enabled: false }), false);
  process.env[key] = 'off';
  assert.equal(followUpEnabled('junto', {}), false);
  process.env[key] = '*';
  assert.equal(followUpEnabled('another', {}), true);
  assert.equal(followUpEnabled('another', null), false);
  assert.equal(followUpEnabled('another', { event: {} }), false);
});

test('compact and excerpt paths omit empty sections and never promise unavailable destinations', () => {
  const compact = render({
    ...base,
    followUp: { ...base.followUp, direct: false, advisors: [] },
    visual: { ...base.visual, takeaway: undefined },
    answerCardUrl: null,
  });
  assert.match(compact.text, /Return to board/);
  assert.match(compact.text, /Who might need help/);
  assert.doesNotMatch(compact.html, /panel=|card=|Your takeaway|Bring your idea|Your next move/);
  for (const extras of [{ source: 'wiki_voice' }, { followUp: undefined }]) {
    const mail = render({ ...base, ...extras });
    assert.doesNotMatch(mail.text + mail.html, /Junto|Your working pitch|peer1|panel=/);
  }
  for (const key of ['communitySummary', 'event', 'interview', 'alterEgo', 'souvenir']) {
    assert.equal(followUpEnabled('board', { [key]: {} }), false);
  }
});

test('offline follow-ups retain the guide and board, select a useful exchange, and remove voice cues in every locale', () => {
  const input = {
    ...base, excerptOnly: true, subjectName: 'Mark Twain',
    talkingCardAvatar: {name:'Mark Twain', imageUrl:'https://example.test/twain.png'},
    transcriptTurns: [
      {role:'user',text:'Please keep [warm] in my notes.'},
      {role:'assistant',text:'[Ada Lovelace] [warm] Another guide’s reply. '.repeat(8)},
      {role:'user',text:'What makes a writing exercise useful?'},
      {role:'assistant',text:'[Mark Twain] [warm] Read it aloud. [chuckles softly] Ask what people remember.'},
      {role:'user',text:'Thanks, goodbye.'},
      {role:'assistant',text:'[Mark Twain] [warm] It has been a genuine pleasure speaking with you. ' + 'Farewell. '.repeat(24)},
    ],
  };
  for (const {id, direction} of CONTENT_LANGUAGES) {
    const mail = render(input,id);
    const doc = new JSDOM(mail.html).window.document;
    assert.equal(doc.documentElement.dir,direction);
    assert.ok(doc.querySelector('img[src="https://example.test/twain.png"]'));
    assert.equal(doc.querySelector('h1').textContent,'What makes a writing exercise useful?');
    assert.equal(doc.links.length,1);
    assert.match(doc.links[0].textContent,/Mark Twain/);
    const url = new URL(doc.links[0].href);
    assert.equal(url.searchParams.get('card'),base.cardId);
    assert.equal(url.searchParams.get('utm_campaign'),'recap-continue');
    assert.equal(url.searchParams.get('contentLang'),id === 'en' ? null : id);
    for (const content of [mail.text,doc.body.textContent]) {
      assert.match(content,/Franklin’s Junto/);
      assert.match(content,/Read it aloud\. Ask what people remember/);
      assert.doesNotMatch(content,/\[warm\]|\[Mark Twain\]|pleasure speaking|Another guide|Your working pitch|peer1|panel=|answer-card|{name}/);
    }
    assert.match(mail.transcript,/Please keep \[warm\] in my notes/);
    assert.match(mail.transcript,/Mark Twain: Read it aloud\. Ask/);
    assert.match(mail.transcript,/Ada Lovelace: Another guide/);
    assert.doesNotMatch(mail.transcript,/\[Mark Twain\]|\[chuckles softly\]/);
    assert.ok(mail.text.includes(url.href));
  }
  const sparse = render({...input,followUp:{...input.followUp,direct:false},transcriptTurns:input.transcriptTurns.slice(-2)});
  assert.match(sparse.text,/Return to board/);
  assert.match(sparse.text,/Conversation transcript attached/);
  assert.doesNotMatch(sparse.html,/Farewell|pleasure speaking|card=|panel=|answer-card/);
});

test('only eligible payment failures try Vertex once, with the same schema and no fallback transcript disclosure', async (t) => {
  const {generateVoiceConversationRecap} = require('../lib/gemini');
  const {mastermindModel} = require('../lib/mastermind-vertex');
  const ai = require('@google/genai');
  const old = {key:process.env.GEMINI_API_KEY, backup:process.env.TALKING_CARD_RECAP_VERTEX};
  process.env.GEMINI_API_KEY = 'fixture';
  process.env.TALKING_CARD_RECAP_VERTEX = 'true';
  t.after(()=>{
    for (const [key,value] of Object.entries({GEMINI_API_KEY:old.key,TALKING_CARD_RECAP_VERTEX:old.backup})) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  const calls=[];
  let status=402, failed=false;
  t.mock.method(ai,'GoogleGenAI',function(options){
    this.models = {generateContent:async (request)=>{
      calls.push({vertex:!!options.vertexai, request});
      if (!options.vertexai) throw Object.assign(new Error(status===0?'Prepayment credits are depleted':'rejected'),{status});
      if (failed) throw new Error('unavailable');
      return {text:JSON.stringify({title:'Idea',summary:'Experiment.',guide_note:'Test this idea.',takeaway})};
    }};
  });
  const input={experience:'talking_card',followUp:{guide:'Guide',advisors:[],multipleGuides:false},
    transcript:[{role:'user',text:'Private visitor text'},{role:'agent',text:'Private answer'}]};
  const generated = await generateVoiceConversationRecap(input);
  assert.equal(generated.usedVertex,true);
  assert.equal(generated.fallback,false);
  assert.deepEqual(generated.followUp.takeaway,takeaway);
  assert.deepEqual(calls.map(x=>x.vertex),[false,true]);
  assert.equal(calls[1].request.model,mastermindModel);
  assert.deepEqual(calls[1].request.config.responseJsonSchema,calls[0].request.config.responseJsonSchema);
  assert.equal(calls[1].request.config.httpOptions.retryOptions.attempts,1);
  assert.equal(calls[1].request.config.thinkingConfig,undefined);
  failed=true;
  status=0;
  const offline=await generateVoiceConversationRecap(input);
  assert.equal(offline.fallback,true);
  assert.doesNotMatch(JSON.stringify(offline),/Private/);
  assert.deepEqual(calls.slice(2).map(x=>x.vertex),[false,true]);
  status=400;
  await generateVoiceConversationRecap(input);
  status=402;
  await generateVoiceConversationRecap({...input,followUp:undefined});
  process.env.TALKING_CARD_RECAP_VERTEX='false';
  await generateVoiceConversationRecap(input);
  assert.deepEqual(calls.slice(4).map(x=>x.vertex),[false,false,false]);
});

test('only complete safe frameworks survive, and public hydration drops private or unknown fields', () => {
  for (const k of [2, 3, 4]) {
    assert.equal(readTakeaway({ ...takeaway, items: takeaway.items.slice(0, k) }).items.length, k);
  }
  for (const override of [
    { items: [null, null] },
    { items: [takeaway.items[0]] },
    { items: [...takeaway.items, {}] },
    { next: 'Send to me@example.org' },
    { next: 'See https://example.org/' },
    { next: 'a'.repeat(500) },
  ]) {
    assert.equal(readTakeaway({ ...takeaway, ...override }), undefined);
  }
  const visual = readVisual({
    ...base.visual,
    advisors,
    takeaway: {
      ...takeaway,
      privateNote: 'secret',
      example: { ...takeaway.example, privateNote: 'secret' },
    },
  });
  assert.deepEqual(visual.takeaway, takeaway);
  assert.doesNotMatch(JSON.stringify(visual), /secret|Franklin/);
  const parsed = readFollowUp(
    {
      takeaway,
      guide_note: '<a>',
      recommendations: [
        { position: 1, reason: 'Study the experiment', url: 'https://evil.test' },
        { position: 1, reason: 'Duplicate' },
        { position: 999, reason: 'Missing' },
      ],
    },
    [{ role: 'user', text: takeaway.next }],
  );
  assert.equal(parsed.takeaway, undefined);
  assert.equal(parsed.note, '');
  const chosen = selectedAdvisors({ advisors }, parsed.recommendations);
  assert.equal(chosen.length, 1);
  assert.equal(chosen[0].name, advisors[0].name);
  assert.equal(chosen[0].url, undefined);
});

test('one synthesis request selects indexed suggestions without passing directory URLs, identifiers or private prompts', async (t) => {
  const { generateVoiceConversationRecap } = require('../lib/gemini');
  const ai = require('@google/genai');
  const original = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = 'fixture';
  t.after(() => {
    if (original === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = original;
  });
  const requests = [];
  t.mock.method(ai, 'GoogleGenAI', function () {
    this.models = {
      generateContent: async (request) => {
        requests.push(request);
        return {
          text: JSON.stringify({
            title: 'Customer discovery',
            summary: 'Test one idea.',
            takeaway,
            topic: 'Strategy',
            guide_note: 'Think like a customer.',
            recommendations: [{ position: 1, reason: 'Measure results.' }],
          }),
        };
      },
    };
  });
  const input = {
    experience: 'talking_card',
    transcript: [
      { role: 'user', text: 'What should I test?' },
      { role: 'agent', text: 'Try a new pitch.' },
    ],
    followUp: {
      guide: 'Sun Tzu',
      multipleGuides: false,
      advisors: [
        { name: 'Ada', detail: 'Experiments', cardId: 'private-id', image: 'private-url' },
      ],
    },
  };
  const result = await generateVoiceConversationRecap(input);
  assert.equal(requests.length, 1);
  assert.match(requests[0].contents, /"position":1,"name":"Ada"/);
  assert.doesNotMatch(requests[0].contents, /private-id|private-url/);
  assert.equal(
    requests[0].config.responseJsonSchema.properties.takeaway.properties.items.maxItems,
    4,
  );
  assert.deepEqual(result.followUp.takeaway, takeaway);
  assert.equal(result.followUp.recommendations[0].position, 1);
  const wiki = await generateVoiceConversationRecap({ ...input, experience: 'wiki_voice' });
  assert.equal(wiki.followUp, undefined);
  assert.equal(requests[1].config.responseJsonSchema.properties.takeaway, undefined);
});
