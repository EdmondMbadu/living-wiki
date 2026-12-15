import {
  CARD_CREATION_OPTIONS,
  specialCardCue,
  emptySpecialCardDraft,
  isQrCodeCardLike,
  specialCardDraftError,
} from './card-creation';

describe('card creation chooser', () => {
  it('offers Talking Cards alongside the other top-level card types', () => {
    expect(CARD_CREATION_OPTIONS.map((option) => option.kind)).toEqual([
      'general', 'talking', 'event-talking', 'interview', 'alter-ego', 'intro', 'contact', 'qr-code',
    ]);
  });

  it('validates only the information each focused card requires', () => {
    expect(specialCardDraftError(emptySpecialCardDraft('intro'))).toContain('welcome');
    expect(specialCardDraftError(emptySpecialCardDraft('intro', { message: 'Welcome to this story.' }))).toBe('');
    expect(specialCardDraftError(emptySpecialCardDraft('contact', { name: 'Jenny' }))).toContain('email address or phone');
    expect(specialCardDraftError(emptySpecialCardDraft('contact', { name: 'Jenny', email: 'jenny@example.com' }))).toBe('');
    expect(specialCardDraftError(emptySpecialCardDraft('qr-code', { qrValue: 'https://livingwiki.com' }))).toBe('');
  });

  it('recognizes QR cards without changing the legacy card type model', () => {
    expect(isQrCodeCardLike({ tags: ['note', 'qr-code-card'] })).toBeTrue();
    expect(isQrCodeCardLike({ tags: ['qr-code'] })).toBeFalse();
  });
});

describe('admin card labels', () => {
  it('distinguishes every voice experience, including legacy conversation interviews', () => {
    const cards = [{}, {event:{}}, {alterEgo:{}}, {interview:{}}, {interview:{mode:'quick'}}];
    const labels = cards.map(extra => specialCardCue({conversation: {atlasId:'host', ...extra}, tags:['intro-card']}));
    expect(labels.map(cue => cue?.label)).toEqual(['Talking Card','Event','Alter Ego','Interview · Chat','Interview · Quick']);
    expect(new Set(labels.map(cue => cue?.icon)).size).toBe(cards.length);
  });
  it('recognizes existing special cards and leaves general cards to their own category', () => {
    expect(['story-intro','contact-card','qr-code-card','note'].map(tag => specialCardCue({tags:[tag]})?.label))
      .toEqual(['Intro','Contact','QR code',undefined]);
  });
});
