const assert = require('node:assert/strict');
const {
  sharedStackNarrationCacheMode,
  shouldUseProviderVoicePreviewUrl,
  boardAllowsNarrationText,
  publicNarratorCardScope,
  normalizeNarrationSpeechText,
  stackTrailerNarrationMatchesPreparedScript,
  stackVideoNarrationCardFromBoard,
  stackVideoNarrationRevisionCacheKey,
  stackVideoNarrationRevisionFromCard,
  stackVideoNarrationTextFromCard,
  boardTrailerFallbackScript,
  normalizeBoardTrailerScript,
} = require('../lib/stack-video-narration.js');

assert.equal(sharedStackNarrationCacheMode('tour'), 'tour');
assert.equal(sharedStackNarrationCacheMode('stack-video'), 'tour');
assert.equal(sharedStackNarrationCacheMode('stack-trailer'), 'stack-trailer');
assert.equal(shouldUseProviderVoicePreviewUrl('voice-preview', false), true);
assert.equal(shouldUseProviderVoicePreviewUrl('voice-preview', true), false);
assert.equal(shouldUseProviderVoicePreviewUrl('tour', false), false);
assert.equal(
  normalizeNarrationSpeechText('Thirty-nine **carefully chosen** places.'),
  'Thirty nine carefully chosen places.',
);
assert.equal(
  stackTrailerNarrationMatchesPreparedScript(
    'Thirty-nine carefully chosen places are waiting inside the full board.',
    'Thirty-nine carefully chosen places are waiting inside the full board.',
  ),
  true,
);
assert.equal(
  stackTrailerNarrationMatchesPreparedScript(
    'Open the [full board](https://livingwiki.com/boards/example) to see every card.',
    'Open the [full board](https://livingwiki.com/boards/example) to see every card.',
  ),
  true,
);
assert.equal(
  stackTrailerNarrationMatchesPreparedScript(
    'Thirty-nine carefully chosen places are waiting inside the full board.',
    'Forty carefully chosen places are waiting inside the full board.',
  ),
  false,
);

const board = {
  cards: [
    { id: 'card-1', title: 'First card', notes: 'Canonical first narration.' },
    { id: 'card-2', title: 'Second card', notes: 'Notes.', tour: { guideScript: 'Guide narration.' } },
    { id: 'card-3', title: 'Title-only card' },
  ],
};

assert.equal(stackVideoNarrationCardFromBoard(board, 'card-2')?.id, 'card-2');
assert.equal(stackVideoNarrationCardFromBoard(board, 'missing'), null);
assert.equal(stackVideoNarrationTextFromCard(board.cards[0]), 'Canonical first narration.');
assert.equal(stackVideoNarrationTextFromCard(board.cards[1]), 'Guide narration.');
assert.equal(stackVideoNarrationTextFromCard(board.cards[2]), 'Title-only card.');
assert.equal(stackVideoNarrationRevisionFromCard({ videoNarrationRevision: 4.8 }), 4);
assert.equal(stackVideoNarrationRevisionFromCard({ videoNarrationRevision: -10 }), 0);
assert.equal(stackVideoNarrationRevisionFromCard({ videoNarrationRevision: 'not-a-number' }), 0);
assert.equal(stackVideoNarrationRevisionCacheKey({ videoNarrationRevision: 0 }), '');
assert.equal(stackVideoNarrationRevisionCacheKey({ videoNarrationRevision: 5 }), ':r5');

const characterBoard = {
  stackNarratorVoiceId: 'personal-voice:guide',
  cards: [
    { id: 'flamingo', narratorVoiceId: 'personal-voice:flamingo', title: 'Flamingo', notes: 'I balance on one leg.' },
    { id: 'lion', narratorVoiceId: 'personal-voice:lion', title: 'Lion', notes: 'Listen to my pride.' },
    { id: 'exit', title: 'Exit', notes: 'Thank you for visiting.' },
    { id: 'draft', narratorVoiceId: 'personal-voice:lion', authorOnly: true, notes: 'Private script.' },
  ],
};
const scope = publicNarratorCardScope(characterBoard, 'personal-voice:flamingo', 'tour', 'flamingo');
assert.deepEqual(scope, { cardId: 'flamingo' });
assert.equal(boardAllowsNarrationText(characterBoard, 'I balance on one leg.', 'en', scope.cardId), true);
assert.equal(boardAllowsNarrationText(characterBoard, 'Listen to my pride.', 'en', scope.cardId), false);
assert.equal(publicNarratorCardScope(characterBoard, 'personal-voice:lion', 'tour', 'flamingo'), null);
assert.equal(publicNarratorCardScope(characterBoard, 'personal-voice:guide', 'tour', 'flamingo'), null);
assert.equal(publicNarratorCardScope(characterBoard, 'personal-voice:guide', 'tour', ''), null);
assert.equal(publicNarratorCardScope(characterBoard, 'personal-voice:lion', 'tour', 'draft'), null);
assert.deepEqual(publicNarratorCardScope(characterBoard, 'personal-voice:guide', 'tour', 'exit'), { cardId: 'exit' });

// Live speech is normalized before personal-voice authorization. These are the
// punctuation patterns that made the Atlantic City tour fall silent halfway.
const punctuatedTour = {
  stackNarratorVoiceId: 'personal-voice:chip',
  cards: [
    { id: 'marlborough', title: 'Marlborough-Blenheim Site', tour: { sequence: 1,
      guideScript: 'The Marlborough-Blenheim was a sight to behold.',
      legToNext: { toCardId: 'brighton', navScript: 'Next stop: Brighton. See its old-school carpet joints.' } } },
    { id: 'brighton', title: 'Brighton', tour: { sequence: 2, guideScript: 'Old-school class and high-stakes gambling.' } },
    { id: 'ritz', title: 'Ritz-Carlton', notes: 'Look up at the **Ritz-Carlton**.' },
    { id: 'link', title: 'Linked narration', notes: 'Open the [full board](https://livingwiki.com/boards/example).' },
    { id: 'private', authorOnly: true, notes: 'Secret high-stakes plan.' },
  ],
};
for (const card of punctuatedTour.cards.filter(card => !card.authorOnly)) {
  const text = normalizeNarrationSpeechText(card.tour?.guideScript || card.notes);
  assert.equal(boardAllowsNarrationText(punctuatedTour, text), true, card.id);
  assert.equal(boardAllowsNarrationText(punctuatedTour, text, 'en', card.id), true, card.id);
}
const handoff = normalizeNarrationSpeechText(punctuatedTour.cards[0].tour.legToNext.navScript);
assert.equal(boardAllowsNarrationText(punctuatedTour, handoff), true);
assert.equal(boardAllowsNarrationText(punctuatedTour, handoff, 'en', 'marlborough'), true);
assert.equal(boardAllowsNarrationText(punctuatedTour, handoff, 'en', 'brighton'), false);
assert.equal(boardAllowsNarrationText(punctuatedTour, 'Unrelated high stakes narration.'), false);
assert.equal(boardAllowsNarrationText(punctuatedTour, 'Secret high stakes plan.'), false);
assert.equal(boardAllowsNarrationText(punctuatedTour, 'Old school class and high stakes gambling.', 'en', 'marlborough'), false);

const fallback = boardTrailerFallbackScript({
  title: 'Ten Dishes That Explain Philadelphia',
  cardTitles: ['Cheesesteak', 'Water ice', 'Tomato pie'],
});
assert.match(fallback, /Ten Dishes That Explain Philadelphia/);
assert.match(fallback, /3 carefully chosen cards/);
assert.equal(normalizeBoardTrailerScript('Too short.', fallback), fallback);
assert.equal(
  normalizeBoardTrailerScript('Embark on an iconic and breathtaking journey through this vibrant board, with enough generic words to pass an ordinary length check but not the LivingWiki voice rules.', fallback),
  fallback,
);
assert.equal(
  normalizeBoardTrailerScript('A polished trailer script with enough grounded words to pass the safety length check and remain suitable for one continuous, curious, inviting board voiceover today.', fallback),
  'A polished trailer script with enough grounded words to pass the safety length check and remain suitable for one continuous, curious, inviting board voiceover today.',
);

console.log('Stack video narration checks passed.');
