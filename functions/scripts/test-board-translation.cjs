const assert = require('node:assert/strict');
const {
  detectBoardSourceLanguage,
  isOriginalEnglish,
  extractBoardTranslationSource,
  isBoardTranslationLanguage,
  normalizeTranslatedBoardSegments,
} = require('../lib/board-translation.js');

const board = {
  title: 'Cannery Row places',
  description: 'A short guide to waterfront landmarks.',
  stackCtaLabel: 'Book a tour',
  stackCtaUrl: 'https://example.com/book',
  cards: [
    {
      id: 'card-1',
      title: 'Steinbeck Plaza',
      subtitle: 'Historic waterfront plaza',
      notes: 'Meet beside the monument.',
      googleMapsUrl: 'https://maps.google.com/?q=Steinbeck+Plaza',
      what3wordsAddress: '///candy.sage.sticks',
      price: '$12.50',
      tags: ['history', 'waterfront'],
      tour: {
        address: 'Cannery Row, Monterey, CA',
        guideScript: 'Pause here to hear the story.',
        legToNext: {
          instruction: 'Walk toward the aquarium.',
          navScript: 'Continue west for two blocks.',
          encodedPolyline: 'exact-polyline',
        },
      },
    },
  ],
  learningQuiz: {
    title: 'Quick challenge',
    description: 'Test what you learned.',
    questions: [
      {
        sourceCardTitle: 'Steinbeck Plaza',
        prompt: 'Where should you meet?',
        explanation: 'The monument is the meeting point.',
        options: [{ id: 'a', text: 'Beside the monument' }],
      },
    ],
  },
};

const source = extractBoardTranslationSource(board);
const contactSource = extractBoardTranslationSource({ cards: [
  {id:'setup', title:'Setup', notes:'Author instructions.', authorOnly:true},
  {id:'contact', title:'Contact', notes:'Contact Alex.', liveDisplayText:'Questions about the listing?', stackNarration:'Call Alex for a viewing.', contactDetails:{phone:'2125550100'}},
] });
assert.ok(!contactSource.segments.some(segment => segment.key.startsWith('cardsById.setup.')));
assert.ok(contactSource.segments.some(segment => segment.key === 'cardsById.contact.stackNarration'));
assert.equal(contactSource.segments.find(segment => segment.key === 'cardsById.contact.liveDisplayText')?.text,
  'Questions about the listing?');
assert.ok(!contactSource.segments.some(segment => segment.text === '2125550100'));
assert.ok(source.segments.some((segment) => segment.key === 'board.title'));
assert.ok(source.segments.some((segment) => segment.key === 'cardsById.card-1.tour.legToNext.navScript'));
assert.equal(source.segments.find((segment) => segment.key === 'cardsById.card-1.shortSummary')?.text,
  'Historic waterfront plaza');
assert.ok(!source.segments.some((segment) => segment.key.includes('.tags.')));
assert.ok(source.segments.some((segment) => segment.key === 'board.learningQuiz.questions.0.options.0.text'));
assert.ok(!source.segments.some((segment) => segment.text.includes('maps.google.com')));
assert.ok(!source.segments.some((segment) => segment.text.includes('///candy.sage.sticks')));
assert.ok(!source.segments.some((segment) => segment.text.includes('$12.50')));

const sameSource = extractBoardTranslationSource(structuredClone(board));
assert.equal(source.fingerprint, sameSource.fingerprint);
const changedBoard = structuredClone(board);
changedBoard.cards[0].notes = 'Meet at the fountain.';
assert.notEqual(source.fingerprint, extractBoardTranslationSource(changedBoard).fingerprint);

const translated = normalizeTranslatedBoardSegments(source.segments, [
  ...source.segments.map((segment) => ({ ...segment })),
  { key: 'board.title', text: 'Lieux de Cannery Row' },
  { key: 'cardsById.card-1.title', text: 'Place Steinbeck' },
  { key: 'not.allowed', text: 'ignored' },
]);
assert.equal(translated.find((segment) => segment.key === 'board.title').text, 'Lieux de Cannery Row');
assert.equal(
  translated.find((segment) => segment.key === 'cardsById.card-1.subtitle').text,
  'Historic waterfront plaza',
);
assert.equal(translated.length, source.segments.length);
assert.throws(() => normalizeTranslatedBoardSegments(source.segments, [
  { key: 'board.title', text: 'Lieux de Cannery Row' },
]), /omitted/);

const manyCards = extractBoardTranslationSource({cards:Array.from({length:251},(_,index)=>({id:`card-${index}`, title:`Stop ${index}`}))});
assert.ok(manyCards.segments.some((segment)=>segment.key==='cardsById.card-250.title'));

assert.equal(detectBoardSourceLanguage('これは日本語のボードです。'), 'ja');
assert.equal(
  detectBoardSourceLanguage('Une promenade dans la ville avec les meilleurs lieux et des histoires locales.'),
  'fr',
);
assert.equal(detectBoardSourceLanguage('A walk through the city with local stories.'), 'en');
const verneNotes = 'As an author, Verne took us to the sea. His work served as a guide, as a blueprint and as an inspiration.';
assert.equal(detectBoardSourceLanguage(verneNotes), 'en');
assert.equal(isOriginalEnglish(extractBoardTranslationSource({
  title: 'Mastermind', cards: [{id: 'verne', notes: verneNotes}],
}).segments), true);
assert.equal(detectBoardSourceLanguage('As soon as the doors open, visit example.com as well.'), 'en');
assert.equal(detectBoardSourceLanguage('As pessoas visitam as praias e as ruas com seus amigos.'), 'pt');
assert.equal(isOriginalEnglish(extractBoardTranslationSource({
  description: verneNotes,
  cards: [{id:'portuguese', notes:'Você pode conhecer os bairros da cidade e também descobrir sua história.'}],
}).segments), false);
assert.equal(
  detectBoardSourceLanguage('Você pode conhecer os bairros da cidade e também descobrir sua história.'),
  'pt',
);
assert.equal(isBoardTranslationLanguage('pt'), true);
assert.equal(isBoardTranslationLanguage('es'), true);
assert.equal(
  detectBoardSourceLanguage('Un recorrido por los barrios de la ciudad con las mejores historias del lugar y muy buena comida.'),
  'es',
);
assert.equal(detectBoardSourceLanguage('¿Dónde está la playa? ¡Vamos!'), 'es');
// Portuguese and French boards are not mistaken for Spanish.
assert.equal(
  detectBoardSourceLanguage('Você pode conhecer os bairros da cidade e também descobrir sua história.'),
  'pt',
);
assert.equal(
  detectBoardSourceLanguage('Une promenade dans la ville avec les meilleurs lieux et des histoires locales.'),
  'fr',
);

console.log('Board translation extraction and validation tests passed.');

for (const language of ['en', 'fr', 'ja', 'pt', 'es', 'de', 'zh', 'it', 'ko', 'ar', 'hi', 'ru']) assert.equal(isBoardTranslationLanguage(language), true);
assert.equal(isBoardTranslationLanguage('zh-Hans'), false, 'API uses zh, independent of Angular locale ID');
assert.equal(detectBoardSourceLanguage('这个博物馆的展览介绍了城市的历史和文化。'), 'zh');
assert.equal(detectBoardSourceLanguage('中国历史博物馆'), 'zh');
assert.equal(detectBoardSourceLanguage('中国の歴史を紹介する日本語の展示です。'), 'ja');
assert.equal(detectBoardSourceLanguage('Das Museum ist für die Besucher geöffnet und die Ausstellung zeigt die Geschichte der Stadt.'), 'de');
assert.equal(extractBoardTranslationSource({title:'中文展览',cards:[{id:'a',notes:'这里介绍了城市的历史。'}]}).sourceLanguage,'zh');

for (const [language, text] of [
  ['it', 'Il museo racconta la storia della città. Questa sala è per gli ospiti.'],
  ['ko', '이 박물관은 도시의 역사와 문화를 소개합니다.'],
  ['ar', 'يقدم هذا المتحف تاريخ المدينة وثقافتها.'],
  ['hi', 'यह संग्रहालय शहर के इतिहास और संस्कृति की कहानी बताता है।'],
  ['ru', 'Этот музей рассказывает об истории и культуре города.'],
]) {
  assert.equal(detectBoardSourceLanguage(text), language);
  assert.equal(extractBoardTranslationSource({title: text}).sourceLanguage, language);
}

assert.equal(isOriginalEnglish(source.segments), true);
assert.equal(isOriginalEnglish(extractBoardTranslationSource({title:'Bonjour'}).segments), false);
assert.equal(isOriginalEnglish(extractBoardTranslationSource({title:'Ciao, benvenuti al museo'}).segments), false);
assert.equal(isOriginalEnglish(extractBoardTranslationSource({title:'Une promenade dans la ville avec les lieux et des histoires.'}).segments), false);
