import { signal } from '@angular/core';
import { BoardsComponent } from './boards';
import { VEGAS_SHOWCASE_ID, vegasOpening } from './vegas-showcase';

describe('shared card Live route', () => {
  function harness(cardId: string, cards: any[]) {
    const component: any = Object.create(BoardsComponent.prototype);
    const board = { id: 'board', cards };
    const frames = [
      { kind: 'cover' },
      ...cards.map((card) => ({ kind: 'card', card })),
      { kind: 'closing' },
    ];
    Object.assign(component, {
      isBrowser: true,
      initializeLiveLanguage: jasmine.createSpy('initializeLiveLanguage'),
      liveLanguageOpen: signal(false),
      boardTranslationTarget: signal(null),
      boardTranslationReady: signal(false),
      openTalkingCardConversation: jasmine.createSpy('openTalkingCardConversation'),
      talkingConversationSurface: signal('live'),
      closeTalkingCardConversation: jasmine.createSpy('closeTalkingCardConversation'),
      boardAnalytics: {trackCardOpen:jasmine.createSpy('trackCardOpen')},
      requestedCardId: signal(cardId),
      selectedBoard: () => board,
      originalSelectedBoard: () => board,
      boardRouteLoadState: signal({ requestId: 1, routeKey: 'board', complete: true }),
      cardLiveRouteKey: '',
      stackDirectView: signal(false),
      stackFrameIndex: signal(0),
      stackCardPhotoIndex: signal(2),
      stackPlaying: signal(false),
      stackTourNarrationConsent: signal(false),
      stackNarrationNeedsGesture: signal(false),
      stackFrames: () => frames,
      stackCurrentFrame: () => frames[component.stackFrameIndex()],
      stackCurrentNarrationFrame: () => frames[component.stackFrameIndex()],
      stopStackPlayback: jasmine.createSpy('stopStackPlayback'),
      syncStackDirectView: jasmine.createSpy('syncStackDirectView'),
      startStackPlayback: jasmine.createSpy('startStackPlayback'),
      unlockStackNarrationAudio: jasmine.createSpy('unlockStackNarrationAudio').and.resolveTo(undefined),
      syncStackNarrationAfterFrameChange: jasmine.createSpy('syncStackNarrationAfterFrameChange'),
    });
    return component;
  }

  it('only opens panel setup once after a signed-in board has loaded and the panel invitation is visible', () => {
    const c = harness('', []);
    Object.assign(c, {
      requestedPanel: signal(true), panelInvite: signal(null), authService: { initialized: signal(true) },
      isSignedIn: signal(true), boardRouteLoadReady: signal(false), panelRoster: signal([{},{}]),
      openPanel: jasmine.createSpy('setup'), router: {navigate:jasmine.createSpy('consume')},
    });
    c.syncPanelInvite();
    c.boardRouteLoadReady.set(true);
    c.syncPanelInvite();
    expect(c.openPanel).not.toHaveBeenCalled();
    c.panelInvite.set({nativeElement: document.createElement('button')});
    c.syncPanelInvite();
    c.syncPanelInvite();
    expect(c.openPanel).toHaveBeenCalledOnceWith(c.selectedBoard());
    expect(c.router.navigate).toHaveBeenCalledTimes(1);
    expect(c.openTalkingCardConversation).not.toHaveBeenCalled();
  });

  it('selects the exact narrated card before starting its voice', () => {
    const component = harness('second', [
      { id: 'first', title: 'First' },
      { id: 'second', title: 'Second', notes: 'The second card narration.' },
    ]);
    component.startStackPlayback.and.callFake(() => expect(component.stackFrameIndex()).toBe(2));

    component.syncRequestedCardRoute();

    expect(component.stackDirectView()).toBeTrue();
    expect(component.stackFrameIndex()).toBe(2);
    expect(component.stackCardPhotoIndex()).toBe(0);
    expect(component.stackTourNarrationConsent()).toBeTrue();
    expect(component.stackNarrationNeedsGesture()).toBeTrue();
    expect(component.syncStackDirectView).toHaveBeenCalledWith({ deferPlayback: true });
    expect(component.startStackPlayback).toHaveBeenCalledTimes(1);

    component.syncRequestedCardRoute();
    expect(component.startStackPlayback).toHaveBeenCalledTimes(1);
    expect(component.boardAnalytics.trackCardOpen).toHaveBeenCalledOnceWith('second');
  });

  it('unlocks and starts the same card when the visitor taps Play', async () => {
    const component = harness('second', [
      { id: 'first', title: 'First' },
      { id: 'second', title: 'Second', notes: 'Narrate the second card.' },
    ]);
    component.syncRequestedCardRoute();

    await component.replayStackCurrentNarration(new Event('click'));

    expect(component.stackFrameIndex()).toBe(2);
    expect(component.unlockStackNarrationAudio).toHaveBeenCalledTimes(1);
    expect(component.stackNarrationNeedsGesture()).toBeFalse();
    expect(component.syncStackNarrationAfterFrameChange).toHaveBeenCalledWith({ autoAdvance: true, forceNarration: true });
  });

  it('opens the Event Talking Card directly from its shared QR route without starting microphone access', () => {
    const eventCard = { id: 'event', title: 'Amy', conversation: { atlasId: 'amy-avatar', event: { name: 'CES 2027' } } };
    const component = harness('event', [eventCard]);
    component.openTalkingCardConversation = jasmine.createSpy('openTalkingCardConversation');

    component.syncRequestedCardRoute();
    component.syncRequestedCardRoute();

    expect(component.openTalkingCardConversation).toHaveBeenCalledOnceWith(eventCard, undefined, 'live');
    expect(component.boardAnalytics.trackCardOpen).not.toHaveBeenCalled();
    expect(component.startStackPlayback).not.toHaveBeenCalled();
    expect(component.stackNarrationNeedsGesture()).toBeFalse();
  });

  it('opens the linked character exactly once without starting stack narration', () => {
    const component = harness('talking', [
      { id: 'first', title: 'First' },
      { id: 'talking', title: 'Ask me', conversation: { atlasId: 'agent' } },
    ]);
    component.isTalkingCard = (card: any) => !!card?.conversation?.atlasId;

    component.syncRequestedCardRoute();
    component.syncRequestedCardRoute();

    expect(component.initializeLiveLanguage).toHaveBeenCalledOnceWith(true);
    expect(component.openTalkingCardConversation).toHaveBeenCalledOnceWith(component.stackCurrentFrame().card, undefined, 'live');
    expect(component.stackDirectView()).toBeTrue();
    expect(component.stackFrameIndex()).toBe(2);
    expect(component.stackTourNarrationConsent()).toBeFalse();
    expect(component.stackNarrationNeedsGesture()).toBeFalse();
    expect(component.startStackPlayback).not.toHaveBeenCalled();
    expect(component.boardAnalytics.trackCardOpen).toHaveBeenCalledOnceWith('talking');
  });

  it('warms the guest profile during language selection and can speak a reviewed opening before captions arrive', () => {
    const card = { id: 'talking', conversation: {
      atlasId: 'agent', openingMessage: "Give me one word for how you want to feel. We'll turn it into a pose.",
    } };
    const component = harness(card.id, [card]);
    Object.assign(component.selectedBoard(), { id: VEGAS_SHOWCASE_ID, visibility: 'public' });
    component.atlasService = { prepareGuestAvatar: jasmine.createSpy('prepareGuestAvatar') };
    component.liveLanguageOpen.set(true);
    component.boardTranslationTarget.set('es');
    component.syncRequestedCardRoute();
    expect(component.atlasService.prepareGuestAvatar).toHaveBeenCalledOnceWith('agent', VEGAS_SHOWCASE_ID, card.id);
    expect(component.openTalkingCardConversation).not.toHaveBeenCalled();
    component.liveLanguageOpen.set(false);
    component.openPendingConversation();
    expect(component.openTalkingCardConversation).toHaveBeenCalledOnceWith(card, undefined, 'live');
    component.boardTranslationReady.set(true);
    component.openPendingConversation();
    expect(component.openTalkingCardConversation).toHaveBeenCalledTimes(1);
  });

  it('waits for language choice and the translated greeting, even across route refreshes', () => {
    const card = { id: 'talking', conversation: { atlasId: 'agent', openingMessage: 'Hello!' } };
    const component = harness(card.id, [card]);
    component.liveLanguageOpen.set(true);
    component.syncRequestedCardRoute();
    component.boardTranslationTarget.set('es');
    component.liveLanguageOpen.set(false);
    component.syncRequestedCardRoute();
    component.openPendingConversation();
    expect(component.openTalkingCardConversation).not.toHaveBeenCalled();
    card.conversation.openingMessage = '¡Hola!';
    component.boardTranslationReady.set(true);
    component.openPendingConversation();
    component.openPendingConversation();
    expect(component.openTalkingCardConversation).toHaveBeenCalledOnceWith(card, undefined, 'live');
    expect(component.startStackPlayback).not.toHaveBeenCalled();
  });

  for (const action of ['dismiss', 'leave', 'swipe']) {
    it(`cancels the pending automatic call on ${action}`, () => {
      const component = harness('talking', [{ id: 'talking', conversation: { atlasId: 'agent' } }]);
      component.liveLanguageOpen.set(true);
      component.syncRequestedCardRoute();
      if (action === 'dismiss') component.dismissLiveLanguage();
      else if (action === 'leave') {
        component.requestedCardId.set(null);
        component.syncRequestedCardRoute();
      } else component.stackFrameIndex.set(0);
      component.liveLanguageOpen.set(false);
      component.openPendingConversation();
      component.stackFrameIndex.set(1);
      component.openPendingConversation();
      expect(component.openTalkingCardConversation).not.toHaveBeenCalled();
    });
  }

  it('leaves cards without Live narration in the focused card view', () => {
    const component = harness('silent', [{ id: 'silent', title: '' }]);

    component.syncRequestedCardRoute();

    expect(component.stackDirectView()).toBeFalse();
    expect(component.startStackPlayback).not.toHaveBeenCalled();
  });

  it('keeps the Vegas boxing reference in Spanish and respects edits and other translations', () => {
    const source = "You've got a corner now. Tell me one thing you're proud of, and I'll give you a ring name.";
    expect(vegasOpening(source, 'es', '')).toContain('apodo para el ring');
    expect(vegasOpening(source, 'fr', 'Bonjour')).toBe('Bonjour');
    expect(vegasOpening('Edited opening', 'es', 'Hola')).toBe('Hola');
  });
});
