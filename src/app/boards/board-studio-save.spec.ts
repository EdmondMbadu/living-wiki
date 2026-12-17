import { signal } from '@angular/core';
import { BoardsComponent } from './boards';

const board: any = {
  id: 'published-board', ownerUserId: 'owner', title: 'Case board', description: 'Cases', imageUrl: '',
  cards: [{ id: 'case-1', title: 'The case', notes: 'A narrated case.', videoNarrationRevision: 1 }],
  socialVideoUrl: 'https://example.com/full.mp4', trailerVideoUrl: 'https://example.com/trailer.mp4',
  socialVideoAudioTrackId: 'golden-hour-square', socialVideoAudioVolume: 0.18,
  stackNarratorVoiceId: 'warm-storyteller',
};

function harness(): any {
  const c = Object.create(BoardsComponent.prototype);
  Object.assign(c, {
    isBrowser: true,
    boardQrUrl:()=> 'https://www.livingwiki.com/boards/published-board?lw_channel=online',
    boards: signal([board]), stackBoard: () => c.boards()[0], canEditBoard: () => true,
    boardsSyncError: signal(null),
    talkingCardConversion: signal(null),
    stackCoverSaving: signal(false), stackCoverImageUploading: signal(false), stackScriptSaving: signal(false),
    stackCoverError: signal(null), stackCoverSavedAt: signal(''),
    stackScriptBoardTitle: signal(board.title), stackScriptBoardDescription: signal(board.description),
    stackCoverImageDraft: signal(board.imageUrl),
    stackFinalScreenSaving: signal(false), stackFinalScreenImageUploading: signal(false),
    stackFinalScreenError: signal(null),
    stackScriptRegeneratingCardId: signal(null), stackScriptError: signal(null),
    stackAudioTrackId: signal('none'), stackAudioVolume: signal(0.2), stackAudioError: signal(null),
    stackNarratorVoiceId: signal('calm-documentary'), stackVoiceError: signal(null),
    stackPublishedVideoReady: signal(true), stackPublishedTrailerReady: signal(true),
    boardCardNumbersSavingId: signal(null), boardInsideDisplaySavingId: signal(null),
    activeAlongsideBoardIds: signal(new Set()),
    publishedStackVideoFiles: new Map(), publishedStackTrailerFiles: new Map(),
    stackPublishedFileKey: (id: string, ratio: string) => `${id}:${ratio}`,
    stopStackVoicePreview: () => {}, setStackShareMessage: () => {},
    applyStackCoverState: () => {}, applyStackFinalScreenState: () => {},
    stackScriptDirty: () => false,
    stackScriptNarration: (card: any) => card.notes,
    currentStackFinalScreen: () => ({ headline: 'Read on', message: 'Open the board',
      showQrCode: true, image: 'cover', customImageUrl: '', durationSeconds: 3 }),
    persistAndReplaceBoard: jasmine.createSpy('save').and.resolveTo(true),
  });
  return c;
}

describe('published board Studio saves', () => {
  it('sends every ordinary and grouped card photo to full-video rendering', async () => {
    const c = harness();
    const photos = Array.from({ length: 8 }, (_, index) => `bedroom-${index}.jpg`);
    const cards = [
      { ...board.cards[0], imageUrl: photos[0], imageUrls: photos },
      { ...board.cards[0], id: 'group', imageUrl: photos[0], imageUrls: photos,
        listingPresentation: { kind: 'listing-group', presentationImageUrls: photos.slice(0, 4) } },
    ];
    Object.assign(c, {
      stackSelectedCards: () => cards, stackVideoBackgroundAudio: () => null,
      stackVideoNarrationEnabled: () => false, ownerName: () => 'Owner',
      stackCoverImage: () => '', boardShowsCardNumbers: () => false,
      effectiveStackVideoBranding: () => ({ mode: 'none', logoUrl: '' }),
      stackFinalScreenShowQrCode: () => false, stackScriptTitle: (card: any) => card.title,
      cardDisplaySubtitle: () => '',
    });
    const prepared = await c.prepareStackVideoRender(board);
    expect(prepared.payload.cards.map((card: any) => card.imageUrls)).toEqual([photos, photos]);
  });

  it('requests each card’s saved narrator for a full video', async () => {
    const c = harness();
    const flamingo = { id: 'flamingo', title: 'Flamingo', notes: 'I balance on one leg.', narratorVoiceId: 'personal-voice:flamingo' };
    const lion = { id: 'lion', title: 'Lion', notes: 'Listen to my pride.', narratorVoiceId: 'personal-voice:lion' };
    c.ensureTourAudioUrl = jasmine.createSpy('speech').and.resolveTo('https://example.com/narration.mp3');
    const narration = await c.stackVideoNarration([flamingo, lion, board.cards[0]], board);
    expect(narration.cardAudioUrls.length).toBe(3);
    expect(c.ensureTourAudioUrl.calls.allArgs().map((args: unknown[]) => args.slice(2, 6))).toEqual([
      ['personal-voice:flamingo', board.id, 'stack-video', 'flamingo'],
      ['personal-voice:lion', board.id, 'stack-video', 'lion'],
      ['calm-documentary', board.id, 'stack-video', 'case-1'],
    ]);
  });

  it('uploads only the changed cover and writes its download URL without touching legacy content', async () => {
    const c = harness();
    const previous = { ...board, description: 'Legacy text. '.repeat(40), logoUrl: 'data:image/png;base64,old-logo',
      visibility: 'unlisted' };
    const next = { ...previous, imageUrl: 'data:image/jpeg;base64,new-cover', updatedAt: '2026-09-26T12:00:00.000Z' };
    c.persistImageIfNeeded = jasmine.createSpy('upload').and.resolveTo('https://example.com/uploaded-cover.jpg');
    c.assertBoardVisitorKnowledge = jasmine.createSpy('check knowledge');
    const patch = await c.prepareBoardDetailsForFirestore(next, previous, 'owner');
    expect(c.persistImageIfNeeded).toHaveBeenCalledOnceWith(next.imageUrl, `users/owner/boards/${board.id}/cover.jpg`);
    expect(patch.imageUrl).toBe('https://example.com/uploaded-cover.jpg');
    expect(patch.updated_at_iso).toBe(next.updatedAt);
    expect(patch.cards).toBeUndefined();
    expect(patch.description).toBeUndefined();
    expect(patch.logoUrl).toBeUndefined();
    expect(c.assertBoardVisitorKnowledge).not.toHaveBeenCalled();
    expect(previous.imageUrl).toBe('');
  });

  it('checks knowledge when changing visibility and propagates an image upload failure', async () => {
    const c = harness();
    const previous = { ...board, visibility: 'private' };
    const next = { ...previous, imageUrl: 'data:image/jpeg;base64,new-cover', visibility: 'public' };
    c.assertBoardVisitorKnowledge = jasmine.createSpy('check knowledge').and.resolveTo();
    c.persistImageIfNeeded = jasmine.createSpy('upload').and.rejectWith(new Error('Image upload failed'));
    await expectAsync(c.prepareBoardDetailsForFirestore(next, previous, 'owner')).toBeRejectedWithError('Image upload failed');
    expect(c.assertBoardVisitorKnowledge).toHaveBeenCalledOnceWith(next);
    expect(previous.imageUrl).toBe('');
  });

  it('routes cover and final-screen saves through focused writes', async () => {
    const c = harness();
    expect(await c.saveStackCover(board)).toBeTrue();
    expect(c.persistAndReplaceBoard).toHaveBeenCalledWith(jasmine.objectContaining({
      title: board.title, socialVideoUrl: board.socialVideoUrl,
      socialVideoRenderVersion: '', trailerVideoRenderVersion: '',
    }), 'cover');
    expect(await c.saveStackFinalScreen(board)).toBeTrue();
    expect(c.persistAndReplaceBoard).toHaveBeenCalledWith(jasmine.objectContaining({
      socialVideoClosingHeadline: 'Read on', socialLandscapeVideoRenderVersion: '',
    }), 'final-screen');
  });

  it('routes a fresh narration revision through the card-only write', async () => {
    const c = harness();
    c.persistAndReplaceBoard.and.resolveTo(false);
    c.boardsSyncError.set('Firebase denied the save (permission-denied).');
    await c.regenerateStackScriptCardNarration(board.cards[0]);
    expect(c.persistAndReplaceBoard).toHaveBeenCalledWith(jasmine.objectContaining({
      socialVideoUrl: board.socialVideoUrl,
      cards: [jasmine.objectContaining({ videoNarrationRevision: 2 })],
      trailerVideoRenderVersion: '',
    }), 'fresh-narration');
    expect(c.stackScriptError()).toContain('permission-denied');
  });

  it('restores the last saved music and voice after rejected writes', async () => {
    const c = harness();
    c.boardsSyncError.set('Firebase denied the save (permission-denied).');
    c.persistStackAudioPreferences = jasmine.createSpy('music').and.resolveTo(false);
    c.persistStackNarratorPreference = jasmine.createSpy('voice').and.resolveTo(false);

    c.saveStackAudioPreferences(board);
    c.saveStackNarratorPreference(board);
    await Promise.resolve();
    await Promise.resolve();

    expect(c.stackAudioTrackId()).toBe(board.socialVideoAudioTrackId);
    expect(c.stackAudioVolume()).toBe(board.socialVideoAudioVolume);
    expect(c.stackAudioError()).toContain('permission-denied');
    expect(c.stackNarratorVoiceId()).toBe(board.stackNarratorVoiceId);
    expect(c.stackVoiceError()).toContain('permission-denied');
    expect(c.boards()[0]).toBe(board);
    expect(c.stackPublishedVideoReady()).toBeTrue();
    expect(c.stackPublishedTrailerReady()).toBeTrue();
  });

  it('invalidates render versions for a card edit while keeping published video URLs', async () => {
    const c = harness();
    c.persistAndReplaceBoard = BoardsComponent.prototype['persistAndReplaceBoard'];
    c.persistBoardStudio = jasmine.createSpy('focused card write').and.callFake(async (value: any) => value);
    const edited = { ...board, cards: [{ ...board.cards[0], notes: 'Updated card.' }],
      socialVideoRenderVersion: 'old-render', trailerVideoRenderVersion: 'old-trailer',
      updatedAt: '2026-09-23T12:00:00.000Z' };
    c.boards.set([edited]);

    expect(await c.persistAndReplaceBoard(edited, 'cards')).toBeTrue();
    expect(c.persistBoardStudio).toHaveBeenCalledWith(jasmine.objectContaining({
      socialVideoUrl: board.socialVideoUrl, trailerVideoUrl: board.trailerVideoUrl,
      socialVideoRenderVersion: '', trailerVideoRenderVersion: '',
    }), 'cards');
    expect(c.boards()[0].socialVideoRenderVersion).toBe('');
    expect(c.boards()[0].cards[0].notes).toBe('Updated card.');
  });

  it('routes display toggles through a focused settings write without clearing video URLs', async () => {
    const c = harness();
    await c.setBoardShowCardNumbers(board, false);
    expect(c.persistAndReplaceBoard).toHaveBeenCalledWith(jasmine.objectContaining({
      showCardNumbers: false, socialVideoUrl: board.socialVideoUrl,
      trailerVideoUrl: board.trailerVideoUrl, socialVideoRenderVersion: '',
    }), 'settings');
    await c.setBoardInsideDisplay(board, 'alongside');
    expect(c.persistAndReplaceBoard).toHaveBeenCalledWith(jasmine.objectContaining({
      insideCardsDisplay: 'alongside', socialVideoUrl: board.socialVideoUrl,
    }), 'settings');
  });

  it('keeps the general editor open and restores the last saved board on a rejected write', async () => {
    const c = harness();
    const previous = { ...board, visibility: 'public', backNote: '', icon: 'space_dashboard',
      tone: 'teal', logoUrl: '', logoLinkUrl: '', stackCtaLabel: '', stackCtaUrl: '', stickers: [] };
    c.boards.set([previous]);
    c.editingBoardId = signal(board.id);
    c.creatingBoardInside = signal(null);
    c.boardDraft = signal({ title: 'Edited title', description: board.description,
      backNote: '', icon: 'space_dashboard', tone: 'teal', visibility: 'public',
      imageUrl: '', logoUrl: '', logoLinkUrl: '', stackCtaLabel: '', stackCtaUrl: '', stickers: [] });
    c.boardDialogError = signal(null);
    c.isVisibilityOnlyBoardEdit = () => false;
    c.closeBoardDialog = jasmine.createSpy('close editor');
    c.persistAndReplaceBoard.and.resolveTo(false);
    c.boardsSyncError.set('Firebase denied the save (permission-denied).');

    await c.saveBoardDraft(new Event('submit'));

    expect(c.boards()[0]).toBe(previous);
    expect(c.boardDialogError()).toContain('permission-denied');
    expect(c.closeBoardDialog).not.toHaveBeenCalled();
    expect(c.persistAndReplaceBoard).toHaveBeenCalledWith(jasmine.objectContaining({
      title: 'Edited title', cards: previous.cards,
    }), 'details', previous);
    expect(c.boardDraft().title).toBe('Edited title');
    c.nestedBoardsUnder = () => [];
    c.persistAndReplaceBoard.and.resolveTo(true);
    await c.saveBoardDraft(new Event('submit'));
    expect(c.closeBoardDialog).toHaveBeenCalled();
  });

  it('saves a cover from the general editor through a focused write and closes only after success', async () => {
    const c = harness();
    const previous = { ...board, visibility: 'unlisted', backNote: '', icon: 'school',
      tone: 'teal', logoUrl: '', logoLinkUrl: '', stackCtaLabel: '', stackCtaUrl: '', stickers: [] };
    c.boards.set([previous]);
    c.editingBoardId = signal(board.id);
    c.creatingBoardInside = signal(null);
    c.boardDraft = signal({ ...previous, imageUrl: 'data:image/jpeg;base64,replacement' });
    c.boardDialogError = signal(null);
    c.closeBoardDialog = jasmine.createSpy('close editor');
    c.nestedBoardsUnder = () => [];
    let complete!: (value: boolean) => void;
    c.persistAndReplaceBoard.and.callFake(() => new Promise<boolean>(resolve => { complete = resolve; }));

    const saving = c.saveBoardDraft(new Event('submit'));
    expect(c.persistAndReplaceBoard).toHaveBeenCalledWith(jasmine.objectContaining({
      imageUrl: 'data:image/jpeg;base64,replacement', visibility: 'unlisted', cards: previous.cards,
      socialVideoUrl: previous.socialVideoUrl,
    }), 'details', previous);
    expect(c.closeBoardDialog).not.toHaveBeenCalled();
    complete(true);
    await saving;
    expect(c.closeBoardDialog).toHaveBeenCalled();
    expect(c.stackPublishedVideoReady()).toBeFalse();
    expect(c.stackPublishedTrailerReady()).toBeFalse();
  });
  it('saves board acknowledgement and card override in one Talking Card write', async () => {
    const c = harness();
    const sponsor = { name: 'Board sponsor', message: 'Approved board acknowledgement.' };
    const card = { ...board.cards[0], subtitle: '', imageUrl: '', imageUrls: [], conversation: { version: 1, provider: 'atlas', atlasId: 'avatar', openingMessage: 'Hello' } };
    c.talkingCardEditorBoard = () => ({ ...board, cards: [card] }); c.listingTalkingCardSetup = () => null;
    c.persistTalkingCardAndFinish = jasmine.createSpy('atomic save').and.resolveTo();
    await c.addTalkingCard({ cardId: card.id, atlasId: 'avatar', title: 'Guide', subtitle: '', imageUrl: '', openingMessage: 'Ask me about history.', ctaLabel: 'Talk to me', actions: [], placement: 'keep', sponsorship: { mode: 'off' }, boardSponsorship: sponsor });
    const saved = c.persistTalkingCardAndFinish.calls.mostRecent().args[0];
    expect(saved.sponsorship).toEqual(sponsor); expect(saved.cards[0].conversation.sponsorship).toEqual({ mode: 'off' });
    expect(saved.cards[0].conversation.openingMessage).toBe('Ask me about history.');
  });

  it('preserves an existing card acknowledgement when an older caller omits the new fields', async () => {
    const c = harness();
    const choice = { mode: 'custom', name: 'Sponsor', message: 'Approved acknowledgement.' };
    const card = { ...board.cards[0], subtitle: '', imageUrl: '', imageUrls: [], conversation: { version: 1, provider: 'atlas', atlasId: 'avatar', openingMessage: 'Hello', sponsorship: choice } };
    c.talkingCardEditorBoard = () => ({ ...board, cards: [card] }); c.listingTalkingCardSetup = () => null;
    c.persistTalkingCardAndFinish = jasmine.createSpy('save').and.resolveTo();
    await c.addTalkingCard({ cardId: card.id, atlasId: 'avatar', title: 'Guide', subtitle: '', imageUrl: '', openingMessage: 'Hello', ctaLabel: 'Talk to me', actions: [], placement: 'keep' });
    expect(c.persistTalkingCardAndFinish.calls.mostRecent().args[0].cards[0].conversation.sponsorship).toEqual(choice);
  });

});
