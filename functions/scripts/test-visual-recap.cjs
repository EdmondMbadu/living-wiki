const { test } = require('node:test');
const assert = require('node:assert/strict');
const { join } = require('node:path');
const { readFile } = require('node:fs/promises');
const { createHash } = require('node:crypto');
const { JSDOM } = require('jsdom');
const sharp = require('sharp');
const { db, storage } = require('../lib/firebase');
const { recapScenes } = require('../lib/recap-artwork');
const { nextArtSlot, libraryVisual, refreshRecapArtwork } = require('../lib/recap-art-library');
const { recapArtUrl, readVisual, recapReturnPath, recapThemes } = require('../lib/recap-visual');
const { selectVisual } = require('../lib/recap-selection');
const { buildVoiceConversationSummaryEmail } = require('../lib/voice-conversation-summary-email');
const { prepareRecapEmailCopy } = require('../lib/recap-email-localization');
const path = join(__dirname, '../../public/assets/recaps/v1');

test('all 100 art slots resolve to different optimized panoramas', async () => {
  const seen = new Set();
  for (const theme of recapThemes) {
    assert.equal(recapScenes[theme].length, 10);
    for (let i = 1; i <= 10; i++) {
      const art = theme + '-' + String(i).padStart(2, '0');
      const url = recapArtUrl({ art });
      assert.equal(url, '/assets/recaps/v1/' + art + '.jpg');
      const bytes = await readFile(join(path, art + '.jpg'));
      const { width, height, format } = await sharp(bytes).metadata();
      assert.deepEqual([width, height, format], [1120, 448, 'jpeg']);
      assert.ok(bytes.length < 256000);
      seen.add(createHash('sha256').update(bytes).digest('hex'));
    }
  }
  assert.equal(seen.size, 100);
});

test('scene choice is deterministic and restricted to library artwork', () => {
  assert.equal(selectVisual({}, 'Emerson · Self-Reliance').art, 'literature-01');
  assert.equal(selectVisual({}, 'The book of Acts · Chapter 15').art, 'faith-03');
  assert.equal(selectVisual({ theme: 'https://example.test/' }, 'your pilot').art, 'business-02');
  assert.equal(readVisual({ art: 'business-11' }), null);
  assert.equal(readVisual({ art: '../business-01' }), null);
  assert.equal(
    recapArtUrl({ art: 'business-02', variant: 'https://untrusted.test' }),
    '/assets/recaps/v1/business-02.jpg',
  );
  assert.equal(recapReturnPath('/boards/my-board?card=card1'), '/boards/my-board?card=card1');
  for (const value of [
    '//example.org',
    '/boards/x?card=//bad',
    '/chat/../admin',
    '/chat/x?token=abc',
    '/boards/url#fragment',
  ]) {
    assert.equal(recapReturnPath(value), '');
  }
});

test('only three concise steps replace the question, preserving both localized fallback actions', async () => {
  const details = {
    recipientEmail: 'guest@example.test',
    recipientName: 'Test',
    atlasName: 'Emerson',
    cityName: null,
    source: 'talking_card',
    summary: {
      title: 'A <title>',
      summary: 'A <lead>',
      transcriptText: 'You: PRIVATE',
      keyQuestions: [],
      takeaways: [],
      contextualAnswer: '',
    },
    placeLinks: [],
    continueChatUrl: 'https://www.livingwiki.com/boards/essay',
    cardId: 'essay1',
    visual: selectVisual(
      { theme: 'literature', next_question: 'Question?', steps: ['Read', 'Reflect', 'Revisit'] },
      'Emerson',
    ),
  };
  const render = (copy, answerCardUrl = 'https://www.livingwiki.com/ar/answer-card/demo') =>
    buildVoiceConversationSummaryEmail({ ...details, answerCardUrl }, 'ar', copy);
  const copy = await prepareRecapEmailCopy('ar', render, async (segments) =>
    segments.map((s) => ({ ...s, text: 'ترجمة ' + s.text })),
  );
  const email = render(copy);
  const doc = new JSDOM(email.html).window.document;
  assert.equal(doc.documentElement.dir, 'rtl');
  assert.equal(doc.querySelectorAll('a').length, 1);
  assert.match(doc.querySelector('a').href, /#resume=%2Fboards%2Fessay%3Fcard%3Dessay1$/);
  assert.match(doc.querySelector('h1').textContent, /ترجمة A <title>/);
  assert.match(doc.body.textContent, /ترجمة Reflect/);
  assert.doesNotMatch(doc.body.textContent, /PRIVATE|Question\?/);
  assert.match(email.transcript, /PRIVATE/);
  assert.match(
    render(copy, null).html,
    /href="https:\/\/www.livingwiki.com\/boards\/essay\?card=essay1"/,
  );
  assert.deepEqual(readVisual({ ...details.visual, steps: ['One', 'Two'] }).steps, []);
});

test('artwork quota is weekly, capped, and never includes conversation data', async (t) => {
  const monday = Date.parse('2026-12-14T00:00:00Z');
  let previous = {},
    jobs = 0;
  for (let i = 0; i < 250; i++) {
    previous = nextArtSlot(previous, monday, 10);
    if (previous.generate) jobs++;
  }
  assert.equal(jobs, 10);
  assert.equal(nextArtSlot(previous, monday + 7 * 86400000, 10).count, 1);
  const input = selectVisual(
    { headline: 'private headline', next_question: 'private question' },
    'Emerson',
  );
  const stored = {},
    requests = [];
  t.mock.method(db, 'runTransaction', async (fn) =>
    fn({
      get: async () => ({ data: () => stored }),
      set: (_, data) => Object.assign(stored, data),
      create: (_, data) => requests.push(data),
    }),
  );
  await libraryVisual(input, false);
  assert.deepEqual(stored, {});
  for (let i = 0; i < 10; i++) await libraryVisual(input, true);
  assert.deepEqual(requests, [{ art: input.art, state: 'queued' }]);
  assert.doesNotMatch(JSON.stringify(stored), /private/);
  stored.variants = { [input.art]: '0487fb22-e7d4-42a3-8e25-91dfc1b02b21' };
  await libraryVisual(input, true);
  const selected = await libraryVisual(input, true);
  assert.equal(selected.variant, stored.variants[input.art]);
  assert.match(recapArtUrl(selected), /recap-art%2Fv1%2F0487fb22/);
});

test('duplicate background events cannot bill twice, and only curated subjects reach the model', async (t) => {
  const ai = require('@google/genai'),
    previousKey = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = 'local-test';
  t.after(() => {
    if (previousKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = previousKey;
  });
  const calls = [],
    assets = [],
    saved = [];
  const data = await readFile(join(path, 'literature-01.jpg'));
  t.mock.method(ai, 'GoogleGenAI', function () {
    this.models = {
      generateContent: async (args) => {
        calls.push(args);
        return {
          candidates: [
            {
              content: {
                parts: [{ inlineData: { mimeType: 'image/jpeg', data: data.toString('base64') } }],
              },
            },
          ],
        };
      },
    };
  });
  let state = 'queued';
  t.mock.method(db, 'runTransaction', async (fn) =>
    fn({
      get: async () => ({ get: () => state }),
      update: (_, d) => (state = d.state),
    }),
  );
  t.mock.method(db, 'batch', () => ({
    set: (_, v) => saved.push(v),
    delete: () => {},
    commit: async () => {},
  }));
  t.mock.method(storage, 'bucket', () => ({
    file: (key) => ({ save: async (bytes, meta) => assets.push({ key, bytes, meta }) }),
  }));
  const event = {
    data: {
      get: (key) => (key === 'art' ? 'literature-01' : 'private sentinel'),
      ref: { update: async (data) => (state = data.state) },
    },
  };
  await refreshRecapArtwork.run(event);
  await refreshRecapArtwork.run(event);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].config.httpOptions.retryOptions.attempts, 1);
  assert.ok(calls[0].contents.includes(recapScenes.literature[0]));
  assert.doesNotMatch(calls[0].contents, /private sentinel/);
  assert.equal(assets.length, 1);
  const id = saved[0].variants['literature-01'];
  assert.equal(assets[0].key, 'recap-art/v1/' + id + '.jpg');
  assert.equal(assets[0].meta.metadata.metadata.firebaseStorageDownloadTokens, id);
});

test('the summary request produces both web and email fields, and never falls back to public transcript text', async (t) => {
  const { generateVoiceConversationRecap } = require('../lib/gemini');
  const ai = require('@google/genai');
  const original = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = 'fixture';
  t.after(() => {
    if (original === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = original;
  });
  let result = {
    title: 'How does self-trust work?',
    summary: 'Emerson asks us to think again.',
    theme: 'literature',
    steps: [],
    next_question: 'Which promise would you reconsider?',
    contextual_answer: 'Explore how judgment changes.',
    key_questions: [],
    useful_takeaways: ['Trust your judgment.'],
    suggested_places: [],
  };
  const prompts = [];
  t.mock.method(ai, 'GoogleGenAI', function () {
    this.models = {
      generateContent: async (args) => {
        prompts.push(args);
        return { text: JSON.stringify(result) };
      },
    };
  });
  const params = {
    experience: 'talking_card',
    subjectName: 'Emerson',
    transcript: [
      { role: 'user', text: 'Private question sentinel' },
      { role: 'agent', text: 'An answer about an essay.' },
    ],
  };
  const recap = await generateVoiceConversationRecap(params);
  assert.equal(prompts.length, 1);
  assert.deepEqual(prompts[0].config.responseJsonSchema.properties.theme.enum, recapThemes);
  assert.equal(recap.visual.art, 'literature-01');
  assert.equal(recap.visual.headline, result.title);
  assert.equal(recap.visual.question, result.next_question);
  assert.equal(recap.visual.lead, result.summary);
  result = {};
  const missing = await generateVoiceConversationRecap(params);
  assert.equal(missing.fallback, true);
  assert.equal(missing.contextual_answer, '');
  assert.doesNotMatch(JSON.stringify(missing), /Private question sentinel/);
});
