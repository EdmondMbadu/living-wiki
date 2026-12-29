import { applyBoardTranslation } from './board-translation';
import { communityDraft, newSummary } from '../interview/community-draft';
import { duplicateCardRecord } from './card-duplicate';
import { INTERVIEW_DEFAULTS } from '../../../functions/src/interview-model';
import { signal } from '@angular/core';
import { FirebaseError } from 'firebase/app';
import type { TalkingCardEditorResult } from './talking-card';
import { BoardsComponent } from './boards';

const result: TalkingCardEditorResult = {
  atlasId: 'agent-atlas',
  title: 'Jenny Morgan',
  subtitle: 'Listing agent',
  imageUrl: '',
  openingMessage: 'Ask me about this home.',
  ctaLabel: 'Ask Jenny',
  actions: [],
  placement: 'end',
};

function harness(saved: boolean): any {
  const component = Object.create(BoardsComponent.prototype);
  const placeholder = {
    id: 'setup',
    title: 'Your Talking Card',
    tags: ['listing-talking-card-pla', 'author-only'],
    rank: 11,
    sourceUrl: '',
    createdAt: '2026-09-10T00:00:00.000Z',
  };
  const contact = { id: 'contact', title: 'Contact Jenny', tags: ['listing-contact'] };
  const board = { id: 'board', cards: [placeholder, contact], updatedAt: '' };
  const completeSave = jasmine.createSpy('completeSave').and.resolveTo();
  Object.assign(component, {
    boards: signal([board]),
    talkingCardConversion: signal(null),
    boardsSyncError: signal<string | null>(null),
    talkingCardEditorBoard: () => board,
    listingTalkingCardSetup: () => ({ boardId: board.id, placeholderCardId: placeholder.id }),
    canEditBoard: () => true,
    createId: () => 'guide',
    cardFromRecord: (value: unknown) => value,
    persistAndReplaceBoard: jasmine.createSpy('persistAndReplaceBoard').and.resolveTo(saved),
    closeTalkingCardEditor: jasmine.createSpy('closeTalkingCardEditor'),
    talkingCardEditor: { completeSave },
  });
  return { component, board, completeSave };
}

function ordinaryBoardHarness(saved = true): any {
  const context = harness(saved);
  const { component, board } = context;
  // Exercise the same card normalization used when loading saved boards.
  delete component.cardFromRecord;
  Object.assign(component, {
    cardTypes: [{ id: 'note' }],
    cardScopes: [{ id: 'place' }],
    cardStatuses: [{ id: 'saved' }],
    listingTalkingCardSetup: () => null,
  });
  board.title = 'An Introduction to Wet AMD';
  board.cards = [
    component.cardFromRecord({ id: 'intro', title: 'Introduction', type: 'note' }),
    component.cardFromRecord({ id: 'information', title: 'Learn more', type: 'note' }),
  ];
  return context;
}

function conversionHarness(saved = true): any {
  const context = ordinaryBoardHarness(saved);
  const { component, board } = context;
  const original = component.cardFromRecord({
    id: 'guide', type: 'note', title: 'Grace', subtitle: 'Engineer', rank: 2,
    notes: 'Keep these notes.', tags: ['mastermind', 'team'], sourceUrl: 'https://example.com/source',
    imageUrl: 'https://example.com/portrait.jpg',
    imageUrls: ['https://example.com/portrait.jpg', 'https://example.com/second.jpg'],
    childBoardId: 'inside', relatedCards: [{id: 'child', title: 'Notes', type: 'note'}],
  });
  board.cards.splice(1, 0, original);
  Object.assign(component, {
    listingTalkingCardSetup: signal(null), eventTalkingCardSetup: signal(false),
    interviewTalkingCardSetup: signal(false), alterEgoTalkingCardSetup: signal(false),
    talkingCardEditingCardId: signal(null), talkingCardEditorBoardId: signal(null),
    cardDraft: signal(null), cardDialogOpen: signal(false), cardImageLocked: signal(false),
    cardTalkDropUploading: signal(false), imageUploadError: signal(null),
    editingCardBoardId: signal(null), editingCardId: signal(null),
    relatedCardParentId: signal(null), relatedCardEditingId: signal(null),
    ensureCitiesLoaded: () => {}, resetCardWizard: () => {}, clearPlaceSearch: () => {},
    closeRelatedCardEditor: () => {},
  });
  delete component.closeTalkingCardEditor;
  component.openEditCard(original, board);
  return { ...context, original };
}

describe('Talking Card board persistence', () => {
  for (const kind of ['talking', 'interview'] as const) {
    it(`converts a regular card to ${kind} in place and preserves its content on reload and edit`, async () => {
      const { component, board, original } = conversionHarness();
      await component.saveCard(new Event('click'), kind);
      expect(component.talkingCardEditorBoardId()).toBe(board.id);
      expect(component.talkingCardConversion().kind).toBe(kind);
      expect(component.persistAndReplaceBoard).not.toHaveBeenCalled();
      const settings = kind === 'interview' ? structuredClone(INTERVIEW_DEFAULTS) : undefined;
      await component.addTalkingCard({ ...result, conversionCardId: original.id, interview: settings });
      const saved = component.persistAndReplaceBoard.calls.mostRecent().args[0];
      expect(saved.cards.map((card: any) => card.id)).toEqual(['intro', 'guide', 'information']);
      const converted = component.cardFromRecord(JSON.parse(JSON.stringify(saved.cards[1])));
      expect(converted).toEqual({ ...original, conversation: jasmine.any(Object), updatedAt: jasmine.any(String) });
      expect(converted.conversation.atlasId).toBe(result.atlasId);
      expect(converted.conversation.interview).toEqual(settings);
      expect(component.talkingCardConversion()).toBeNull();
      expect(component.cardDialogOpen()).toBeFalse();
      board.cards = saved.cards;
      await component.addTalkingCard({ ...result, cardId: original.id, placement: 'keep', openingMessage: 'Hello!' });
      expect(component.persistAndReplaceBoard.calls.mostRecent().args[0].cards[1].notes).toBe(original.notes);
    });
  }

  it('keeps unsaved edits on cancel and applies them only on successful conversion', async () => {
    const { component, original, board } = conversionHarness();
    component.cardDraft.update((draft: any) => ({ ...draft, notes: 'Updated notes' }));
    await component.saveCard(new Event('click'), 'interview');
    component.closeTalkingCardEditor();
    expect(component.talkingCardConversion()).toBeNull();
    expect(component.cardDialogOpen()).toBeTrue();
    expect(component.cardDraft().notes).toBe('Updated notes');
    expect(board.cards[1].notes).toBe('Keep these notes.');
    expect(component.persistAndReplaceBoard).not.toHaveBeenCalled();
    await component.saveCard(new Event('click'), 'talking');
    await component.addTalkingCard({ ...result, conversionCardId: original.id });
    expect(component.persistAndReplaceBoard.calls.mostRecent().args[0].cards[1].notes).toBe('Updated notes');
  });

  it('keeps a failed conversion retryable and refuses to replace a changed or missing card', async () => {
    const { component, board, original, completeSave } = conversionHarness(false);
    await component.saveCard(new Event('click'), 'talking');
    const converted = { ...result, conversionCardId: original.id };
    await component.addTalkingCard(converted);
    expect(component.talkingCardConversion()).toBeTruthy();
    expect(board.cards[1].conversation).toBeFalsy();
    board.cards[1] = { ...original, updatedAt: 'later' };
    await component.addTalkingCard(converted);
    board.cards.splice(1, 1);
    await component.addTalkingCard(converted);
    expect(component.persistAndReplaceBoard).toHaveBeenCalledTimes(1);
    expect(completeSave).toHaveBeenCalledWith(jasmine.stringContaining('original card'));
  });

  it('limits conversion to editable regular cards', () => {
    const { component, board, original } = conversionHarness();
    expect(component.canConvertCard(board, original)).toBeTrue();
    for (const special of [{ authorOnly: true }, { tags: ['contact-card'] }, { tags: ['intro-card'] },
      { tags: ['qr-code-card'] }, { conversation: { atlasId: 'already-talking' } }]) {
      expect(component.canConvertCard(board, { ...original, ...special })).withContext(JSON.stringify(special)).toBeFalse();
    }
    component.canEditBoard = () => false;
    expect(component.canConvertCard(board, original)).toBeFalse();
  });

  for (const placement of ['start', 'end'] as const) {
    it(`saves a Talking Card at the ${placement} of an ordinary board and reloads its conversation`, async () => {
      const { component, board, completeSave } = ordinaryBoardHarness();
      const originalCards = [...board.cards];
      const value: TalkingCardEditorResult = {
        ...result, placement, title: 'Patient guide', subtitle: 'Eye health educator',
        openingMessage: 'What would you like to learn about?', ctaLabel: 'Ask the guide',
        imageUrl: 'https://example.com/guide.jpg',
        actions: [{ id: 'learn-more', kind: 'link', label: 'Learn more', url: 'https://example.com/information' }],
      };

      await component.addTalkingCard(value);

      const [savedBoard, intent] = component.persistAndReplaceBoard.calls.mostRecent().args;
      expect(intent).toBe('cards');
      expect(savedBoard.id).toBe(board.id);
      expect(savedBoard.cards.map((card: any) => card.id)).toEqual(
        placement === 'end' ? ['intro', 'information', 'guide'] : ['guide', 'intro', 'information'],
      );
      expect(savedBoard.cards.filter((card: any) => card.id !== 'guide')).toEqual(originalCards);
      const reloaded = component.cardFromRecord(JSON.parse(JSON.stringify(savedBoard.cards.find((card: any) => card.id === 'guide'))));
      expect(component.isTalkingCard(reloaded)).toBeTrue();
      expect(reloaded.title).toBe(value.title);
      expect(reloaded.subtitle).toBe(value.subtitle);
      expect(reloaded.conversation).toEqual({
        version: 1, provider: 'atlas', atlasId: value.atlasId,
        openingMessage: value.openingMessage, ctaLabel: value.ctaLabel, actions: value.actions,
      });
      expect(reloaded.imageUrls).toEqual([value.imageUrl]);
      expect(reloaded.authorOnly).toBeFalse();
      expect(completeSave).toHaveBeenCalledWith();
      expect(component.closeTalkingCardEditor).toHaveBeenCalled();
    });
  }

  it('saves both cards together, retaining an independent summary after reload, edit and duplication', async () => {
    const { component } = ordinaryBoardHarness();
    component.createId = jasmine.createSpy().and.returnValues('interview', 'community');
    const draft = { ...communityDraft(), choice: newSummary, name: 'Residents' };
    await component.addTalkingCard({ ...result, interview: INTERVIEW_DEFAULTS, communityDraft: draft });
    expect(component.persistAndReplaceBoard).toHaveBeenCalledTimes(1);
    const board = component.persistAndReplaceBoard.calls.first().args[0];
    expect(board.cards.slice(-2).map((c: any) => c.id)).toEqual(['interview', 'community']);
    const card = component.cardFromRecord(board.cards.at(-1));
    expect(card.title).toBe('Residents');
    expect(card.authorOnly).toBeTrue();
    expect(card.conversation.interview).toBeUndefined();
    expect(card.conversation.communitySummary.interviewCardId).toBe('interview');
    const copy = duplicateCardRecord(card, () => 'copy', new Date().toISOString());
    expect(copy.conversation.communitySummary.interviewCardId).toBe('');
    component.talkingCardEditorBoard = () => board;
    await component.addTalkingCard({...result, cardId: card.id, title: 'Community', placement: 'keep'});
    expect(component.persistAndReplaceBoard.calls.mostRecent().args[0].cards.at(-1).conversation.communitySummary)
      .toEqual(card.conversation.communitySummary);
  });

  it('connects an existing interview, disconnects and reuses its CSC without stealing active links', async () => {
    const { component, board } = ordinaryBoardHarness();
    await component.addTalkingCard({ ...result, interview: INTERVIEW_DEFAULTS });
    const saved = component.persistAndReplaceBoard.calls.first().args[0];
    const source = saved.cards.at(-1).id;
    component.createId = () => 'summary';
    const added = component.connectCommunity(saved, source, { ...communityDraft(), choice: newSummary, audience: 'community' });
    expect(added.cards.at(-1).authorOnly).toBeFalse();
    expect(added.cards.length).toBe(board.cards.length + 2);
    const current = communityDraft(added.cards, source);
    const disconnected = component.connectCommunity(added, source, { ...current, choice: '' });
    expect(disconnected.cards.at(-1).authorOnly).toBeTrue();
    expect(disconnected.cards.at(-1).conversation.communitySummary.interviewCardId).toBe('');
    expect(() => component.connectCommunity(disconnected, source, current)).toThrow();
    const reconnected = component.connectCommunity(disconnected, source, { ...communityDraft(), choice: 'summary' });
    expect(reconnected.cards.length).toBe(added.cards.length);
    expect(reconnected.cards.at(-1).conversation.communitySummary.interviewCardId).toBe(source);
    expect(() => component.connectCommunity(added, source, { ...communityDraft(), choice: newSummary })).toThrow();
  });

  it('persists live templates separately from the fallback and removes them on return to plain text',async()=>{
    const {component,board}=ordinaryBoardHarness();
    const liveOpening={city:{id:'US_399999_-751699',name:'Philadelphia',region:'Pennsylvania, US',zone:'America/New_York'},
      template:'Welcome to {{city}} this {{time_of_day}}.',unit:'F',context:false};
    await component.addTalkingCard({...result,liveOpening});
    const saved=component.persistAndReplaceBoard.calls.mostRecent().args[0];
    const card=component.cardFromRecord(JSON.parse(JSON.stringify(saved.cards.at(-1))));
    expect(card.conversation.liveOpening).toEqual(liveOpening);
    expect(card.notes).toBe(result.openingMessage);
    const key='cardsById.'+card.id+'.conversation.liveOpening.template';
    const text='Bienvenue à {{city}} ce {{time_of_day}}.';
    const translate=(value:string)=>applyBoardTranslation(saved,[{key,text:value}]).cards.at(-1).conversation.liveOpening.template;
    expect(translate(text)).toBe(text);
    expect(translate('Bienvenue à {{ville}}.')).toBe('');
    expect(saved.cards.at(-1).conversation.liveOpening).toEqual(liveOpening);
    board.cards=saved.cards;
    await component.addTalkingCard({...result,cardId:card.id,placement:'keep',openingMessage:'No variables.'});
    const edited=component.persistAndReplaceBoard.calls.mostRecent().args[0].cards.at(-1);
    expect(edited.conversation.liveOpening).toBeUndefined();
    expect(edited.conversation.openingMessage).toBe('No variables.');
  });

  it('preserves interview questions on creation, reload and edit without changing other cards',async()=>{
    const {component,board}=ordinaryBoardHarness();
    await component.addTalkingCard({...result,interview:structuredClone(INTERVIEW_DEFAULTS)});
    const saved=component.persistAndReplaceBoard.calls.mostRecent().args[0];
    const card=component.cardFromRecord(JSON.parse(JSON.stringify(saved.cards.at(-1))));
    expect(card.conversation.interview).toEqual(INTERVIEW_DEFAULTS);
    expect(card.tags).toContain('interview-talking-card');
    board.cards=saved.cards;
    const updated={...structuredClone(INTERVIEW_DEFAULTS),title:'Tell us more',questions:[{id:'one',text:'What could improve?',required:true}]};
    await component.addTalkingCard({...result,cardId:card.id,placement:'keep',interview:updated});
    const edited=component.persistAndReplaceBoard.calls.mostRecent().args[0];
    expect(edited.cards.length).toBe(saved.cards.length);
    expect(edited.cards.at(-1).conversation.interview).toEqual(updated);
    expect(edited.cards[0]).toEqual(saved.cards[0]);
  });

  it('preserves the published event dataset reference on creation, reload, and edit', async () => {
    const { component, board } = ordinaryBoardHarness();
    const event = {
      datasetId: 'a'.repeat(64), name: 'CES 2027', startDate: '2027-01-05', endDate: '2027-01-09',
      timeZone: 'America/Los_Angeles', informationUrl: '', privacyUrl: '', travelMinutes: 30,
    };
    await component.addTalkingCard({ ...result, title: 'Amy', event });
    const [saved] = component.persistAndReplaceBoard.calls.mostRecent().args;
    const reloaded = component.cardFromRecord(JSON.parse(JSON.stringify(saved.cards.at(-1))));
    expect(reloaded.conversation.event).toEqual(event);
    expect(reloaded.tags).toContain('event-talking-card');
    board.cards = saved.cards;
    const replacement = { ...event, datasetId: 'b'.repeat(64) };
    await component.addTalkingCard({ ...result, title: 'Amy', cardId: reloaded.id, placement: 'keep', event: replacement });
    const [updated] = component.persistAndReplaceBoard.calls.mostRecent().args;
    expect(updated.cards.length).toBe(saved.cards.length);
    expect(updated.cards.at(-1).conversation.event).toEqual(replacement);
  });

  it('edits an existing ordinary Talking Card without duplicating it or moving it', async () => {
    const { component, board } = ordinaryBoardHarness();
    const originalCards = [...board.cards];
    const existing = component.cardFromRecord({
      id: 'guide', title: 'Patient guide', type: 'note',
      conversation: { provider: 'atlas', atlasId: 'original-avatar', openingMessage: 'Welcome', starters: ['Where do I start?'] },
    });
    board.cards = [originalCards[0], existing, originalCards[1]];

    await component.addTalkingCard({ ...result, cardId: 'guide', title: 'Updated guide', placement: 'keep' });

    const savedBoard = component.persistAndReplaceBoard.calls.mostRecent().args[0];
    expect(savedBoard.cards.map((card: any) => card.id)).toEqual(['intro', 'guide', 'information']);
    expect(savedBoard.cards[1].title).toBe('Updated guide');
    expect(savedBoard.cards[1].conversation.atlasId).toBe(result.atlasId);
    expect(savedBoard.cards[1].conversation.starters).toEqual(['Where do I start?']);
    expect(savedBoard.cards.filter((card: any) => card.id !== 'guide')).toEqual(originalCards);
  });

  it('keeps the ordinary board and editor intact if adding the card fails', async () => {
    const { component, board, completeSave } = ordinaryBoardHarness(false);
    const originalCards = [...board.cards];

    await component.addTalkingCard(result);

    expect(component.boards()[0].cards).toEqual(originalCards);
    expect(component.closeTalkingCardEditor).not.toHaveBeenCalled();
    expect(completeSave).toHaveBeenCalledWith(jasmine.stringMatching(/could not be saved/i));
  });

  it('does not claim completion or replace local state when Firestore save fails', async () => {
    const { component, board, completeSave } = harness(false);

    await component.addTalkingCard(result);

    expect(component.persistAndReplaceBoard).toHaveBeenCalled();
    expect(component.boards()[0]).toBe(board);
    expect(component.closeTalkingCardEditor).not.toHaveBeenCalled();
    expect(completeSave).toHaveBeenCalledWith(jasmine.stringMatching(/could not be saved/i));
  });

  it('preserves the underlying Firebase error in the modal instead of blaming the connection', async () => {
    const { component, completeSave } = harness(false);
    const error = 'Firebase denied the save (permission-denied). Check board ownership, visibility, and content limits.';
    component.boardsSyncError.set(error);
    await component.addTalkingCard(result);
    expect(completeSave).toHaveBeenCalledWith(error);
    expect(component.closeTalkingCardEditor).not.toHaveBeenCalled();
  });

  for (const error of [
    new FirebaseError('invalid-argument', 'Document boards/board cannot be written because its size (1100000 bytes) exceeds the maximum allowed size (1048576 bytes).'),
    new FirebaseError('resource-exhausted', 'The document size exceeds the maximum allowed size.'),
    { code: 'functions/invalid-argument', message: 'maximum entity size is 1048576 bytes' },
  ]) {
    it(`explains the board size limit in the Talking Card modal for ${error.code}`, async () => {
      const { component, completeSave } = harness(false);
      const message = component.boardSaveErrorMessage(error);
      expect(message).toContain('1 MiB (1,048,576 bytes)');
      expect(message).toContain('split the cards across smaller boards');
      expect(message).not.toContain('connection');
      component.boardsSyncError.set(message);

      await component.addTalkingCard(result);

      expect(completeSave).toHaveBeenCalledWith(message);
      expect(component.closeTalkingCardEditor).not.toHaveBeenCalled();
    });
  }

  it('explains an oversized field without calling it a total board size failure', () => {
    const { component } = harness(false);
    const message = component.boardSaveErrorMessage(new FirebaseError(
      'invalid-argument', 'The value of property "cards" is longer than 1048487 bytes.',
    ));
    expect(message).toContain('One field on this board');
    expect(message).toContain('Shorten long card text');
    expect(message).not.toContain('1,048,576');
  });

  it('does not misdiagnose a quota failure as oversized content', () => {
    const { component } = harness(false);
    const message = component.boardSaveErrorMessage(new FirebaseError('resource-exhausted', 'Quota exceeded.'));
    expect(message).toContain('quota limit (resource-exhausted)');
    expect(message).toContain('Try again later');
    expect(message).not.toContain('Shorten');
    expect(message).not.toContain('1 MiB');
  });

  it('keeps unrelated invalid arguments separate from size failures', () => {
    const { component } = harness(false);
    expect(component.boardSaveErrorMessage(new FirebaseError('invalid-argument', 'Invalid document path.')))
      .toContain('Firebase save failed (invalid-argument)');
  });

  it('includes current text limits in a rule denial without asserting that size caused it', () => {
    const { component } = harness(false);
    const message = component.boardSaveErrorMessage(new FirebaseError('permission-denied', 'Missing or insufficient permissions.'));
    expect(message).toContain('Check board ownership and visibility');
    expect(message).toContain('If you edited the board text');
    expect(message).toContain('titles allow 240 characters');
    expect(message).toContain('descriptions allow 5,000');
  });

  for (const visibility of ['public', 'unlisted']) {
    it(`allows a ${visibility} board to use its owner's private avatar`, async () => {
      const { component, board } = ordinaryBoardHarness();
      board.visibility = visibility;
      board.ownerUserId = 'owner';
      board.cards.push({ id: 'guide', conversation: { atlasId: 'private-avatar' } });
      component.atlasService = { getAccessibleAtlasById: jasmine.createSpy().and.resolveTo({ user_id: 'owner', is_public: false }) };
      await expectAsync(component.assertBoardVisitorKnowledge(board)).toBeResolved();
    });
  }

  it('closes the editor only after Firestore confirms the Talking Card save', async () => {
    const { component, completeSave } = harness(true);

    await component.addTalkingCard(result);

    expect(completeSave).toHaveBeenCalledWith();
    expect(component.closeTalkingCardEditor).toHaveBeenCalled();
    const savedBoard = component.persistAndReplaceBoard.calls.mostRecent().args[0];
    expect(savedBoard.cards.map((card: { id: string }) => card.id)).toEqual(['guide', 'contact']);
  });
});

describe('Add document or idea in Board settings', () => {
  const guide = (id: string) => ({id, title: id, conversation: { provider:'atlas', atlasId:id }});
  function settings(cards: any[], config?: unknown, saved = true) {
    const {component, board} = ordinaryBoardHarness(saved);
    Object.assign(board, { cards, mastermind:config, visibility:'public', description:'Test' });
    Object.assign(component, {
      boardSettingsBoard: () => component.boards()[0],
      boardSettingsBoardId: signal(null), boardSettingsSaving: signal(false),
      boardSettingsDraft: signal({}), boardSettingsError: signal(null),
      cardSearch: signal('No matches'), voiceCreditStatus: {refresh: async () => {}},
      closeBoardSettings: jasmine.createSpy('close'), assertBoardVisitorKnowledge: async () => {},
      persistVisibilityAndReplaceBoard: jasmine.createSpy('visibility only'),
      activeAlongsideBoardIds: signal(new Set()), nestedBoardsUnder: () => [],
      publishedStackVideoFiles:new Map(), publishedStackTrailerFiles:new Map(),
      stackPublishedVideoReady:signal(false), stackPublishedTrailerReady:signal(false),
    });
    component.openBoardSettings(board);
    return component;
  }

  it('keeps the switch off and requests a Talking Card if no visible regular card is ready', async () => {
    const c = settings([
      {id:'plain'}, {...guide('hidden'),authorOnly:true},
      {id:'hidden-group', tags:['author-only'],relatedCards:[guide('child')]},
      ...['event','alterEgo','interview','communitySummary'].map(mode => ({
        ...guide(mode), conversation:{...guide(mode).conversation,[mode]:{}},
      })),
    ]);
    expect(c.boardSettingsDraft().mastermindEnabled).toBeFalse();
    c.toggleDocumentReviews();
    expect(c.boardSettingsDraft().mastermindEnabled).toBeFalse();
    expect(c.boardSettingsDraft().mastermindNeedsCard).toBeTrue();
    await c.saveBoardSettings(new Event('submit'));
    expect(c.persistAndReplaceBoard).not.toHaveBeenCalled();
  });

  it('enables only on request and saves the sole host even when changing visibility or filtering cards', async () => {
    const c = settings([guide('Franklin')]);
    expect(c.mastermindHostName(c.boards()[0])).toBe('');
    c.toggleDocumentReviews();
    expect(c.boardSettingsDraft().mastermindHost).toBe('Franklin');
    c.updateBoardSettingsDraft('visibility','unlisted');
    await c.saveBoardSettings(new Event('submit'));
    expect(c.persistVisibilityAndReplaceBoard).not.toHaveBeenCalled();
    expect(c.persistAndReplaceBoard).toHaveBeenCalledWith(jasmine.objectContaining({
      visibility:'unlisted',mastermind:{enabled:true,hostCardId:'Franklin'},
    }), 'settings');
    expect(c.mastermindHostName(c.boards()[0])).toBe('Franklin');
    c.openBoardSettings(c.boards()[0]);
    expect(c.boardSettingsDraft().mastermindEnabled).toBeTrue();
    c.toggleDocumentReviews();
    await c.saveBoardSettings(new Event('submit'));
    expect(c.boards()[0].mastermind).toBeNull();
    expect(c.mastermindHostName(c.boards()[0])).toBe('');
  });

  it('preserves an existing host, supports a nested choice and blocks a missing host at save', async () => {
    const c = settings([{id:'group',relatedCards:[guide('Teddy')]}, guide('Franklin')], {enabled:true,hostCardId:'Franklin'});
    expect(c.boardSettingsDraft().mastermindHost).toBe('Franklin');
    c.updateBoardSettingsDraft('mastermindHost','Teddy');
    await c.saveBoardSettings(new Event('submit'));
    expect(c.mastermindHostName(c.boards()[0])).toBe('Teddy');
    c.openBoardSettings(c.boards()[0]);
    c.boards.set([{...c.boards()[0],cards:[]}]);
    expect(c.mastermindHostName(c.boards()[0])).toBe('');
    await c.saveBoardSettings(new Event('submit'));
    expect(c.boardSettingsError()).toContain('at least one Talking Card');
    expect(c.persistAndReplaceBoard).toHaveBeenCalledTimes(1);
    c.openBoardSettings(c.boards()[0]);
    expect(c.boardSettingsDraft().mastermindEnabled).toBeFalse();
  });

  it('restores the opt-in after a failed save and never offers a review in a team draft', async () => {
    const c = settings([guide('Franklin')], {enabled:true,hostCardId:'Franklin'}, false);
    expect(c.mastermindHostName({...c.boards()[0],teamDraft:true})).toBe('');
    c.toggleDocumentReviews();
    await c.saveBoardSettings(new Event('submit'));
    expect(c.boardSettingsError()).toBeTruthy();
    expect(c.mastermindHostName(c.boards()[0])).toBe('Franklin');
  });
});
