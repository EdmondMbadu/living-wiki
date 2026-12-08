import { ALTER_EGO_DEFAULTS } from '../../../functions/src/alter-ego-model';
import {
  normalizeBoardCardConversation,
  normalizeTalkingCardActions,
  talkingCardCtaLabel,
  talkingCardQuestionLabel,
  talkingCardStarters,
} from './talking-card';

describe('Talking Card model', () => {
  it('normalizes a valid Atlas reference without retaining unknown fields', () => {
    expect(normalizeBoardCardConversation({
      version: 99,
      provider: 'atlas',
      atlasId: ' atlas-123 ',
      openingMessage: ' Hello ',
      ctaLabel: ' Ask me ',
      systemPrompt: 'must not be stored on a board',
    })).toEqual({
      version: 1,
      provider: 'atlas',
      atlasId: 'atlas-123',
      openingMessage: 'Hello',
      ctaLabel: 'Ask me',
    });
  });

  it('rejects missing and unsupported provider references', () => {
    expect(normalizeBoardCardConversation(null)).toBeNull();
    expect(normalizeBoardCardConversation({ provider: 'other', atlasId: 'a' })).toBeNull();
    expect(normalizeBoardCardConversation({ provider: 'atlas', atlasId: '' })).toBeNull();
  });

  it('uses an accessible default call to action', () => {
    expect(talkingCardCtaLabel(null)).toBe('Talk to me');
    expect(talkingCardCtaLabel({ version: 1, provider: 'atlas', atlasId: 'a', openingMessage: '' })).toBe('Talk to me');
    expect(talkingCardCtaLabel(null, 'pt')).toBe('Fale comigo');
    expect(talkingCardCtaLabel(null, 'fr')).toBe('Parlez-moi');
    expect(talkingCardCtaLabel(null, 'ja')).toBe('話しかける');
    expect(talkingCardCtaLabel(null, 'es')).toBe('Háblame');
    expect(talkingCardCtaLabel(null, 'de')).toBe('Sprechen Sie mit mir');
    expect(talkingCardCtaLabel(null, 'zh')).toBe('和我聊聊');
  });

  for (const [language, cta] of [['it','Parla con me'],['ko','나와 대화하기'],['ar','تحدث معي'],['hi','मुझसे बात करें'],['ru','Поговорите со мной']] as const) {
    it(`provides ${language} character invitations without a translation request`, () => {
      expect(talkingCardCtaLabel(null, language)).toBe(cta);
      expect(talkingCardQuestionLabel('Character', language)).toBeTruthy();
      expect(talkingCardQuestionLabel('Character', language)).not.toContain('Ask');
      expect(talkingCardCtaLabel({version:1, provider:'atlas', atlasId:'a', openingMessage:'', ctaLabel:'Curated invitation'}, language)).toBe('Curated invitation');
    });
  }

  it('turns the avatar title into an unambiguous question invitation', () => {
    expect(talkingCardQuestionLabel('Edmond Mbadu')).toBe('Ask Edmond Mbadu a question');
    expect(talkingCardQuestionLabel('Ask Edmond')).toBe('Ask Edmond a question');
    expect(talkingCardQuestionLabel('Ask Jenny any questions')).toBe('Ask Jenny a question');
    expect(talkingCardQuestionLabel('')).toBe('Ask the virtual agent a question');
    expect(talkingCardQuestionLabel('Ask Jenny', 'pt')).toBe('Faça uma pergunta ao agente virtual');
    expect(talkingCardQuestionLabel('Ask Jenny', 'es')).toBe('Hazle una pregunta al agente virtual');
    expect(talkingCardQuestionLabel('Ask Jenny', 'de')).toBe('Stellen Sie dem virtuellen Assistenten eine Frage');
    expect(talkingCardQuestionLabel('Ask Jenny', 'zh')).toBe('向虚拟助手提问');
  });

  it('normalizes scheduling and additional links while rejecting unsafe URLs', () => {
    expect(normalizeTalkingCardActions([
      { id: 'schedule-1', kind: 'schedule', label: ' Book a showing ', url: 'https://calendly.com/maya/showing', description: ' Pick a time. ' },
      { id: 'listing', kind: 'link', label: 'View listing', url: 'https://example.com/listing' },
      { id: 'fcc', kind: 'link', label: 'FCC', url: 'https://fcc.gov/consumer' },
      { id: 'unsafe', kind: 'link', label: 'Unsafe', url: 'javascript:alert(1)' },
      { id: 'private', kind: 'link', label: 'Private', url: 'https://127.0.0.1/admin' },
    ])).toEqual([
      { id: 'schedule-1', kind: 'schedule', label: 'Book a showing', url: 'https://calendly.com/maya/showing', description: 'Pick a time.' },
      { id: 'listing', kind: 'link', label: 'View listing', url: 'https://example.com/listing' },
      { id: 'fcc', kind: 'link', label: 'FCC', url: 'https://fcc.gov/consumer' },
    ]);
  });

  it('preserves normalized actions on the board conversation model', () => {
    expect(normalizeBoardCardConversation({
      provider: 'atlas',
      atlasId: 'avatar-1',
      openingMessage: 'Hello',
      actions: [{ kind: 'schedule', label: 'Schedule', url: 'https://cal.com/maya' }],
    })?.actions).toEqual([
      { id: 'schedule-1', kind: 'schedule', label: 'Schedule', url: 'https://cal.com/maya' },
    ]);
  });

  it('keeps at most three concise, unique starter questions', () => {
    const longQuestion = 'x'.repeat(140);
    const conversation = normalizeBoardCardConversation({
      provider: 'atlas',
      atlasId: 'agent-avatar',
      openingMessage: 'Ask me about this home.',
      starters: ['  What are the key features?  ', 'What are the key features?', longQuestion, 'How do I book a tour?'],
    });

    expect(talkingCardStarters(conversation)).toEqual([
      'What are the key features?',
      longQuestion.slice(0, 120),
      'How do I book a tour?',
    ]);
  });
});

 describe('Alter Ego conversation compatibility', () => {
  it('round-trips the optional experience without changing legacy talking cards', () => {
    const base = {version:1,provider:'atlas',atlasId:'nucky',openingMessage:'Hello'};
    const normalized = normalizeBoardCardConversation({...base,alterEgo:ALTER_EGO_DEFAULTS});
    expect(normalized?.alterEgo).toEqual(ALTER_EGO_DEFAULTS);
    expect(normalizeBoardCardConversation(base)?.alterEgo).toBeUndefined();
    expect(normalizeBoardCardConversation({...base,alterEgo:{version:2}})?.alterEgo).toBeUndefined();
  });
 });
