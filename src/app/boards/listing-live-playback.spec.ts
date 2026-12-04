import { computed, signal } from '@angular/core';
import { BoardsComponent } from './boards';
import { buildStackStoryFrames } from './stack-story-frames';

describe('Live contact ending playback', () => {
  beforeEach(() => jasmine.clock().install());
  afterEach(() => jasmine.clock().uninstall());
  async function settle() { for (let i = 0; i < 8; i++) await Promise.resolve(); }
  const contact = { id: 'contact', title: 'Contact Alex', tags: ['listing-contact', 'real-estate'],
    notes: 'Ask Alex about a showing.', stackNarration: 'Call Alex.',
    contactDetails: { name: 'Alex', phone: '2125550100', email: 'alex@example.com' } };

  function harness(room: {
    id: string; title: string; tags?: string[]; notes?: string; imageUrls?: string[]; narratorVoiceId?: string;
  } = { id: 'room', title: 'Kitchen' }) {
    const c: any = Object.create(BoardsComponent.prototype);
    const frames = buildStackStoryFrames([room, contact], false, contact)
      .map((frame, index, all) => ({ ...frame, index, total: all.length }));
    Object.assign(c, {
      stackFrames: () => frames, stackFrameCount: () => frames.length,
      stackFrameIndex: signal(1), stackCurrentFrame: computed(() => frames[c.stackFrameIndex()]),
      stackCurrentCard: computed(() => c.stackCurrentFrame().card ?? null),
      stackCurrentCardPresentationImages: computed(() => {
        const card = c.stackCurrentCard();
        return card ? c.stackCardPresentationImages(card) : [];
      }),
      stackPlaying: signal(true), stackDirectView: () => true, isBrowser: true,
      stackFrameDurationMs: 4200, stackActiveFrameDurationMs: signal(4200),
      stackCardPhotoIndex: signal(0), stackExpandedCardId: signal(null),
      stackPlaybackTimer: null, stackCardPhotoTimer: null, stackTourNarrationSwitchToken: 1,
      stackNarrationSession: { audio: null },
      stackTourNarrationConsent: signal(false), stackStudioOpen: () => false,
      stackNarrationNeedsGesture: signal(false),
      stackNarratorVoiceId: () => 'voice', stackBoard: () => null,
      selectedBoard: () => ({ id: 'board' }),
      boardTranslationResult: () => null, boardTranslationTarget: () => null,
      boardTranslationReady: () => false,
      liveLanguageOpen: () => false, originalSelectedBoard: () => null,
      tourAudioNotice: signal(null), tourAudioLoadingKey: signal(null), tourSpeechPlaying: signal(false),
      tourAudioUrls: new Map(),
      ensureTourAudioUrl: jasmine.createSpy('audio').and.resolveTo('mock.wav'),
      syncStackLivePreviewAfterFrameChange: () => {}, preloadStackCardPhoto: () => {},
      prefetchNextStackNarration: jasmine.createSpy('prefetch'),
      unlockStackNarrationAudio: jasmine.createSpy('unlock').and.resolveTo(undefined),
    });
    const audio: any = { play: jasmine.createSpy('play').and.resolveTo(undefined), pause: () => {},
      currentTime: 0, duration: 1, onended: null, onerror: null, onloadedmetadata: null };
    c.stackNarrationAudio = audio;
    return { c, audio };
  }

  it('shows the remaining photos before leaving a card with a short talk track', async () => {
    const room = { id: 'room', title: 'Kitchen', tags: [], notes: 'Here is the kitchen.',
      imageUrls: ['a.jpg', 'b.jpg', 'c.jpg'] };
    const { c, audio } = harness(room);
    c.previousStackFrame();
    c.nextStackFrame();
    await settle();
    expect(audio.play).toHaveBeenCalledTimes(1);
    audio.onended();
    jasmine.clock().tick(1_000);
    expect(c.stackCurrentCard()).toBe(room);
    expect(c.stackCardPhotoIndex()).toBe(1);
    jasmine.clock().tick(1_000);
    expect(c.stackCardPhotoIndex()).toBe(2);
    jasmine.clock().tick(1_000);
    expect(c.stackCurrentCard()).toBe(contact);
  });

  it('uses the current notes for an older listing welcome card', () => {
    const { c } = harness();
    c.cardDisplaySubtitle = () => 'Welcome to the property';
    expect(c.stackCardSummary({}, {
      tags: ['real-estate', 'story-intro'], notes: 'Come see what makes this home special.',
      shortSummary: 'An earlier welcome message.',
    })).toBe('Come see what makes this home special.');
  });

  it('uses the card narrator when assigned and the board narrator on the next card', async () => {
    const card = { id: 'flamingo', title: 'Flamingo', tags: [], notes: 'I balance on one leg.',
      narratorVoiceId: 'personal-voice:flamingo' };
    const { c } = harness(card);
    await c.replayStackCardNarration(card);
    await settle();
    expect(c.ensureTourAudioUrl.calls.mostRecent().args.slice(1, 6))
      .toEqual(['I balance on one leg.', 'personal-voice:flamingo', 'board', 'tour', 'flamingo']);
    c.nextStackFrame();
    await settle();
    expect(c.ensureTourAudioUrl.calls.mostRecent().args.slice(1, 6))
      .toEqual(['Call Alex.', 'voice', 'board', 'tour', 'contact']);
  });

  it('uses authored display text independently of what the card says aloud', () => {
    const { c } = harness();
    const card = { title: 'Kitchen', liveDisplayText: 'A kitchen made for gathering.',
      notes: 'The kitchen opens to the dining room and overlooks the garden.', tags: [] };
    expect(c.stackCardSummary({}, card)).toBe(card.liveDisplayText);
    expect(c.stackCardHasMore({}, card)).toBeTrue();
    expect(c.persistedStackCardNarrationText(card)).toBe(card.notes);
  });

  it('plays the original contact card script, then advances to a separate silent ending', async () => {
    const { c, audio } = harness();
    c.advanceStackFrame();
    await settle();
    expect(c.stackCurrentFrame().kind).toBe('card');
    expect(c.stackCurrentFrame().card).toBe(contact);
    expect(c.ensureTourAudioUrl.calls.mostRecent().args[1]).toBe('Call Alex.');
    expect(audio.play).toHaveBeenCalledTimes(1);
    expect(c.stackPlaying()).toBeTrue();
    audio.onended();
    jasmine.clock().tick(449);
    expect(c.stackCurrentFrame().kind).toBe('card');
    jasmine.clock().tick(1);
    expect(c.stackCurrentFrame().kind).toBe('closing');
    expect(c.stackPlaying()).toBeFalse();
    expect(c.stackPlaybackTimer).toBeNull();
    jasmine.clock().tick(60_000);
    expect(c.stackFrameIndex()).toBe(3);
    expect(c.ensureTourAudioUrl).toHaveBeenCalledTimes(1);
    expect(c.stackCurrentFrame().contactCard.contactDetails.phone).toBe('2125550100');
  });

  it('holds the current card when audio and browser narration are unavailable', async () => {
    const { c } = harness();
    c.ensureTourAudioUrl.and.resolveTo(null);
    c.startStackBrowserNarration = () => false;
    c.advanceStackFrame();
    await settle();
    jasmine.clock().tick(60_000);
    expect(c.stackPlaying()).toBeFalse();
    expect(c.stackFrameIndex()).toBe(2);
    expect(c.stackPlaybackTimer).toBeNull();
    expect(c.stackNarrationNeedsGesture()).toBeTrue();
  });

  it('keeps contact controls available when the narration is completely empty', async () => {
    const { c, audio } = harness();
    c.stackNarrationTextForTourFrame = () => '';
    c.advanceStackFrame();
    await settle();
    jasmine.clock().tick(60_000);
    expect(audio.play).not.toHaveBeenCalled();
    expect(c.stackPlaying()).toBeFalse();
    expect(c.stackCurrentFrame().contactCard.contactDetails.email).toBe('alex@example.com');
  });

  it('retries failed media once, then holds the card for an explicit retry', async () => {
    const { c, audio } = harness();
    c.startStackBrowserNarration = () => false;
    c.advanceStackFrame();
    await settle();
    audio.onerror();
    await settle();
    expect(audio.play).toHaveBeenCalledTimes(2);
    audio.onerror();
    jasmine.clock().tick(60_000);
    expect(c.stackPlaying()).toBeFalse();
    expect(c.stackFrameIndex()).toBe(2);
    expect(c.stackPlaybackTimer).toBeNull();
    expect(c.stackNarrationNeedsGesture()).toBeTrue();
  });

  it('finishes browser speech on the original card, then stops on the silent ending', async () => {
    const { c } = harness();
    const utterances: SpeechSynthesisUtterance[] = [];
    spyOn(window.speechSynthesis, 'speak').and.callFake(value => utterances.push(value));
    c.ensureTourAudioUrl.and.resolveTo(null);
    c.advanceStackFrame();
    await settle();
    expect(utterances.length).toBe(1);
    utterances[0].onstart?.(new Event('start') as SpeechSynthesisEvent);
    utterances[0].onend?.(new Event('end') as SpeechSynthesisEvent);
    jasmine.clock().tick(60_000);
    expect(c.stackFrameIndex()).toBe(3);
    expect(c.stackPlaying()).toBeFalse();
  });

  it('does not silently replace a personal narrator when its clip is unavailable', async () => {
    const { c, audio } = harness();
    c.stackNarratorVoiceId = () => 'personal-voice:chip';
    c.ensureTourAudioUrl.and.resolveTo(null);
    c.startStackBrowserNarration = jasmine.createSpy('browser fallback');
    c.advanceStackFrame();
    await settle();
    jasmine.clock().tick(60_000);
    expect(c.startStackBrowserNarration).not.toHaveBeenCalled();
    expect(audio.play).not.toHaveBeenCalled();
    expect(c.stackFrameIndex()).toBe(2);
    expect(c.stackPlaying()).toBeFalse();
  });

  it('refreshes failed media on the same unlocked element and ignores the old ending', async () => {
    const { c, audio } = harness();
    c.advanceStackFrame();
    await settle();
    const oldEnd = audio.onended;
    audio.onerror();
    await settle();
    oldEnd();
    jasmine.clock().tick(60_000);
    expect(c.stackFrameIndex()).toBe(2);
    expect(c.stackNarrationAudio).toBe(audio);
    expect(c.ensureTourAudioUrl).toHaveBeenCalledTimes(2);
    audio.onended();
    jasmine.clock().tick(450);
    expect(c.stackFrameIndex()).toBe(3);
  });

  it('waits for a tap on the same card when the phone blocks playback', async () => {
    const { c, audio } = harness();
    audio.play.and.rejectWith(new DOMException('A gesture is required', 'NotAllowedError'));
    c.startStackBrowserNarration = jasmine.createSpy('browser fallback');
    c.advanceStackFrame();
    await settle();
    jasmine.clock().tick(60_000);
    expect(audio.play).toHaveBeenCalledTimes(1);
    expect(c.startStackBrowserNarration).not.toHaveBeenCalled();
    expect(c.stackFrameIndex()).toBe(2);
    expect(c.stackNarrationNeedsGesture()).toBeTrue();
    expect(c.stackPlaying()).toBeFalse();
  });

  it('does not advance when browser speech ends without ever starting', async () => {
    const { c } = harness();
    const utterances: SpeechSynthesisUtterance[] = [];
    spyOn(window.speechSynthesis, 'speak').and.callFake(value => utterances.push(value));
    c.ensureTourAudioUrl.and.resolveTo(null);
    c.advanceStackFrame();
    await settle();
    utterances[0].onend?.(new Event('end') as SpeechSynthesisEvent);
    jasmine.clock().tick(60_000);
    expect(c.stackFrameIndex()).toBe(2);
    expect(c.stackPlaying()).toBeFalse();
    expect(c.stackNarrationNeedsGesture()).toBeTrue();
  });

  it('cancels delayed ending audio after replay and starts again from the cover', async () => {
    const { c, audio } = harness();
    let resolve!: (url: string) => void;
    c.ensureTourAudioUrl.and.returnValue(new Promise<string>(done => { resolve = done; }));
    c.advanceStackFrame();
    void c.replayStack({ id: 'board' });
    await settle();
    expect(c.stackFrameIndex()).toBe(0);
    resolve('late.wav');
    await settle();
    expect(audio.play).not.toHaveBeenCalled();
    c.stopStackPlayback();
    jasmine.clock().tick(60_000);
    expect(c.stackFrameIndex()).toBe(0);
  });

  it('ignores stale completion callbacks and allows manual previous/next navigation', async () => {
    const { c, audio } = harness();
    c.advanceStackFrame();
    await settle();
    const end = audio.onended;
    c.previousStackFrame();
    await settle();
    end();
    expect(c.stackFrameIndex()).toBe(1);
    expect(c.stackPlaying()).toBeTrue();
    c.stopStackPlayback();
    c.nextStackFrame();
    await settle();
    expect(c.stackFrameIndex()).toBe(2);
    expect(c.stackPlaying()).toBeFalse();
    c.nextStackFrame();
    jasmine.clock().tick(60_000);
    expect(c.stackFrameIndex()).toBe(3);
    expect(c.stackPlaying()).toBeFalse();
  });

  it('never treats the final contact buttons as a narration script', async () => {
    const { c, audio } = harness();
    c.stackFrameIndex.set(2);
    c.advanceStackFrame();
    await settle();
    expect(c.stackCurrentFrame().contactCard).toBe(contact);
    expect(c.stackTourFrameFromStackFrame(c.stackCurrentFrame())).toBeNull();
    expect(c.stackNarrationLoading()).toBeFalse();
    c.stackPlaying.set(true);
    c.syncStackNarrationAfterFrameChange({ autoAdvance: true, forceNarration: true });
    jasmine.clock().tick(60_000);
    expect(c.ensureTourAudioUrl).not.toHaveBeenCalled();
    expect(audio.play).not.toHaveBeenCalled();
    expect(c.stackFrameIndex()).toBe(3);
    expect(c.stackPlaying()).toBeFalse();
  });

  it('does not start delayed contact audio after closing the Live view', async () => {
    const { c, audio } = harness();
    let resolve!: (url: string) => void;
    c.ensureTourAudioUrl.and.returnValue(new Promise<string>(done => { resolve = done; }));
    c.advanceStackFrame();
    c.stopStackPlayback();
    c.stackDirectView = () => false;
    resolve('late.wav');
    await settle();
    expect(audio.play).not.toHaveBeenCalled();
    expect(c.stackPlaying()).toBeFalse();
  });
});
