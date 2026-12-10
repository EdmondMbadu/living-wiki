const assert = require('node:assert/strict');
const { test } = require('node:test');
const { answerRecapParagraphs } = require('../lib/answer-card-recap');
const { buildSharePageHtml, buildShareImageHtml } = require('../lib/answer-card-share');
const { generateAnswerCard, generateAnswerQuiz } = require('../lib/gemini');
const card = {
  id: 'recap-test-123',
  atlasId: null,
  atlasSlug: null,
  atlasName: 'Benjamin Franklin',
  question: 'Please transfer me to Franklin.',
  answerPreview: 'A discussion about practical science.',
  title: 'Practical science and lightning',
  subtitle: 'Curiosity and useful inventions.',
  keyFacts: ['Lightning is electrical.'],
  didYouKnow: [],
  mappableLocations: [],
  likeCount: 0,
  updatedAt: '2026-12-09',
};
test('recap share pages use real subject context, safe text and existing full-card links', () => {
  const html = buildSharePageHtml({ ...card, title: '<script>not markup</script>' });
  assert.match(html, /Benjamin Franklin/);
  assert.doesNotMatch(html, /Philly|PHL|215/);
  assert.match(html, /&lt;script&gt;not markup&lt;\/script&gt;/);
  assert.match(html, /answer-card\/recap-test-123/);
  assert.match(html, /recap-v2/);
  assert.match(html, /<details[^>]*><summary>Original question/);
  assert.match(html, /data:image\/png;base64/);
});
test('missing context stays neutral and real city names remain intact', () => {
  assert.doesNotMatch(buildSharePageHtml({ ...card, atlasName: null }), /Philly/);
  assert.match(
    buildSharePageHtml({ ...card, atlasName: 'Atlantic City, NJ' }),
    /Atlantic City, NJ/,
  );
});
test('story artwork leads with the recap title rather than transfer logistics and reuses the official logo', () => {
  const html = buildShareImageHtml(card, 'story');
  assert.match(html, /<h1>Practical science and lightning<\/h1>/);
  assert.doesNotMatch(html, /<h1>Please transfer/);
  assert.match(html, /data:image\/png;base64/);
  for (const kind of ['og', 'story'])
    assert.doesNotMatch(buildShareImageHtml({ ...card, atlasName: null }, kind), /Philly|PHL|215/);
});
test('fallback generation does not invent a Philadelphia angle for sparse non-city content', async () => {
  const recap = await generateAnswerCard({
    question: '',
    answer: 'Lightning is an electrical phenomenon. Franklin studied practical applications.',
  });
  assert.doesNotMatch(JSON.stringify(recap), /Philly|Philadelphia|neighborhood/);
  assert.deepEqual(recap.did_you_know, []);
  const quiz = await generateAnswerQuiz({
    title: 'Science',
    question: '',
    answerPreview: '',
    keyFacts: ['Lightning is electrical.'],
    didYouKnow: [],
  });
  assert.doesNotMatch(JSON.stringify(quiz), /Philly|Philadelphia/);
});

test('public recap excerpts handle old truncation and international sentence endings consistently', () => {
  assert.deepEqual(answerRecapParagraphs('Complete paragraph.\n\n' + 'unfinished '.repeat(90)), [
    'Complete paragraph.',
  ]);
  assert.match(answerRecapParagraphs('word '.repeat(180))[0], /…$/);
  assert.deepEqual(answerRecapParagraphs(null), []);
  const text = '科'.repeat(899) + '。';
  assert.equal(answerRecapParagraphs(text)[0], text);
});
