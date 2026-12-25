import { BoardTranslationCache } from './board-translation-cache';
import { signal } from '@angular/core';
import { BoardsComponent } from './boards';
import { BOARD_TRANSLATION_SCHEMA_VERSION, boardAlreadyInEnglish, type BoardTranslationResult } from './board-translation';
import { LIVE_LANGUAGE_STORAGE_KEY, liveLanguageEntry, savedLiveLanguage } from './live-language';
import { LiveTranslationQueue } from './live-translation-queue';

describe('Live visitor language', () => {
  it('defaults to English and prompts only when the board asks and no preference exists', () => {
    expect(liveLanguageEntry({ saved: null, explicit: null, ask: false })).toEqual({ language: 'en', prompt: false, translate: true });
    expect(liveLanguageEntry({ saved: null, explicit: null, ask: true }).prompt).toBeTrue();
    expect(liveLanguageEntry({ saved: 'de', explicit: null, ask: true })).toEqual({ language: 'de', prompt: false, translate: true });
    expect(liveLanguageEntry({ saved: 'zh', explicit: 'original', ask: false }).translate).toBeFalse();
    expect(liveLanguageEntry({ saved: 'unsupported', explicit: null, ask: true }).prompt).toBeTrue();
    expect(savedLiveLanguage('zh-Hans')).toBeNull(); // Stored preferences use API language IDs.
  });

  it('honors an explicitly localized shared link while still offering an enabled first-visit chooser', () => {
    expect(liveLanguageEntry({ saved: 'de', explicit: 'fr', ask: true }).language).toBe('fr');
    expect(liveLanguageEntry({ saved: null, explicit: 'fr', ask: true }).prompt).toBeTrue();
    expect(liveLanguageEntry({ saved: null, explicit: 'original', ask: false }).translate).toBeFalse();
    const localized = harness(); localized.localeId = 'de'; localized.initializeLiveLanguage();
    expect(localized.boardTranslationTarget()).toBe('de');
  });

  function harness() {
    const c: any = Object.create(BoardsComponent.prototype);
    const board = { id: 'board-123', updatedAt: 'v1', askVisitorLanguage: false, cards: [] };
    Object.assign(c, {
      isBrowser: true, originalBoardIsEnglish: () => false, boardTranslationStreaming: signal(false), boardTranslationComplete: signal(false), boardTranslationProgress: signal({completed:0,total:0}), functions: {}, originalSelectedBoard: signal(board),
      boardTranslationTarget: signal('de'), boardTranslationResult: signal(null), boardTranslationVersion: signal(''),
      liveCardTranslations: signal({}), liveCardTranslationCache: new Map(), liveTranslationPartial: signal(false), liveTranslationQueue: new LiveTranslationQueue(),
      liveDesiredCardIds: new Set(['one','two']), liveTranslationSession: 'board-123:v1:de',
      stackDirectView: signal(true), liveLanguageOpen: signal(false), liveLanguageFirstVisit: signal(false), liveLanguageInitial: signal('en'),
      boardTranslationMenuOpen: signal(false),
      stackPlaying: signal(false), boardTranslationRun: 0, boardTranslationRequestKey: '',
      route: { snapshot: { queryParamMap: { get: () => null } } }, teamContextId: signal(''), localeId: 'en-US',
      boardTranslationLoading: signal(false), boardTranslationError: signal(null),
    });
    c.stopStackPlayback = jasmine.createSpy('stop playback');
    c.startStackPlayback = jasmine.createSpy('start playback');
    c.unlockStackNarrationAudio = jasmine.createSpy('unlock audio').and.resolveTo();
    c.router = { navigate: jasmine.createSpy('navigate').and.resolveTo(true) };
    c.syncLiveFrameTranslation = jasmine.createSpy('sync Live').and.resolveTo();
    return c;
  }

  function result(cardId: string, language = 'de') {
    return { data: { boardId: 'board-123', cardId, targetLanguage: language, sourceLanguage: 'en', fingerprint: 'hash',
      schemaVersion: BOARD_TRANSLATION_SCHEMA_VERSION, expectedSegmentCount: 1,
      segments: [{ key: `cardsById.${cardId}.notes`, text: 'Übersetzt' }], changed: true, cached: false } };
  }

  it('asks once for a linked conversation even on boards with optional language selection', () => {
    spyOn(Storage.prototype, 'getItem').and.returnValues(null, 'es');
    const first = harness();
    first.initializeLiveLanguage(true);
    expect(first.liveLanguageOpen()).toBeTrue();
    const returning = harness();
    returning.initializeLiveLanguage(true);
    expect(returning.liveLanguageOpen()).toBeFalse();
    expect(returning.boardTranslationTarget()).toBe('es');
  });

  it('continues a character link without resuming the slide timer or narration', () => {
    spyOn(Storage.prototype, 'setItem');
    const c = harness();
    c.pendingConversationRoute = 'board-123:one';
    c.liveLanguageFirstVisit.set(true);
    c.selectLiveLanguage('fr');
    expect(c.liveResumePlayback).toBeFalse();
    expect(c.unlockStackNarrationAudio).not.toHaveBeenCalled();
    expect(c.syncLiveFrameTranslation).toHaveBeenCalled();
  });

  it('initializes the first-visit chooser before any playback', () => {
    const old = localStorage.getItem(LIVE_LANGUAGE_STORAGE_KEY);
    try {
      localStorage.removeItem(LIVE_LANGUAGE_STORAGE_KEY);
      const c = harness(); c.originalSelectedBoard.update((board: any) => ({ ...board, askVisitorLanguage: true }));
      c.initializeLiveLanguage();
      expect(c.liveLanguageOpen()).toBeTrue();
      expect(c.stopStackPlayback).toHaveBeenCalled();
      expect(c.liveLanguageFirstVisit()).toBeTrue();
      expect(c.startStackPlayback).not.toHaveBeenCalled();
    } finally { old === null ? localStorage.removeItem(LIVE_LANGUAGE_STORAGE_KEY) : localStorage.setItem(LIVE_LANGUAGE_STORAGE_KEY, old); }
  });

  it('saves a confirmed preference across boards and preserves the route card parameter', () => {
    const old = localStorage.getItem(LIVE_LANGUAGE_STORAGE_KEY);
    const oldLocale = localStorage.getItem('livingwiki.locale');
    try {
      const c = harness(); c.liveLanguageFirstVisit.set(true);
      c.selectLiveLanguage('zh');
      expect(localStorage.getItem(LIVE_LANGUAGE_STORAGE_KEY)).toBe('zh');
      expect(c.router.navigate).toHaveBeenCalledWith([], jasmine.objectContaining({ queryParams: { contentLang: 'zh' }, queryParamsHandling: 'merge' }));
      expect(c.liveLanguageOpen()).toBeFalse();
      const another = harness(); another.initializeLiveLanguage();
      expect(another.boardTranslationTarget()).toBe('zh');
      expect(another.liveLanguageOpen()).toBeFalse();
    } finally {
      old === null ? localStorage.removeItem(LIVE_LANGUAGE_STORAGE_KEY) : localStorage.setItem(LIVE_LANGUAGE_STORAGE_KEY, old);
      oldLocale === null ? localStorage.removeItem('livingwiki.locale') : localStorage.setItem('livingwiki.locale', oldLocale);
    }
  });

  for (const language of ['it', 'ko', 'ar', 'hi', 'ru'] as const) {
    it(`persists ${language}, updates the matching interface locale, and restores it on another board`, () => {
      const old = localStorage.getItem(LIVE_LANGUAGE_STORAGE_KEY);
      const oldLocale = localStorage.getItem('livingwiki.locale');
      try {
        localStorage.setItem('livingwiki.locale', 'fr');
        const c = harness(); c.selectLiveLanguage(language);
        expect(c.boardTranslationTarget()).toBe(language);
        expect(c.boardContentDirection()).toBe(language === 'ar' ? 'rtl' : 'ltr');
        expect(localStorage.getItem('livingwiki.locale')).toBe(language);
        const another = harness(); another.initializeLiveLanguage();
        expect(another.boardTranslationTarget()).toBe(language);
        expect(c.router.navigate).toHaveBeenCalledWith([], jasmine.objectContaining({queryParams: {contentLang: language}, queryParamsHandling: 'merge'}));
      } finally {
        old === null ? localStorage.removeItem(LIVE_LANGUAGE_STORAGE_KEY) : localStorage.setItem(LIVE_LANGUAGE_STORAGE_KEY, old);
        oldLocale === null ? localStorage.removeItem('livingwiki.locale') : localStorage.setItem('livingwiki.locale', oldLocale);
      }
    });
  }

  it('keeps an English board original through Live entry and return without starting translation', async () => {
    const c = harness();
    c.originalSelectedBoard.update((board: any) => ({...board,
      description: 'This is the story of our city and the people who lived here.',
      cards: [{id:'verne', notes:'As a writer, he served as a guide, as a teacher and as a friend.'}]}));
    c.originalBoardIsEnglish = () => boardAlreadyInEnglish(c.originalSelectedBoard());
    spyOn(Storage.prototype, 'getItem').and.returnValue('en');
    spyOn(Storage.prototype, 'setItem');
    c.requestBoardTranslation = jasmine.createSpy('translate board');
    c.initializeLiveLanguage();
    expect(c.boardTranslationTarget()).toBeNull();
    expect(c.boardTranslationLoading()).toBeFalse();
    c.selectLiveLanguage('en');
    expect(c.router.navigate).toHaveBeenCalledWith([], jasmine.objectContaining({queryParams:{contentLang:'original'}}));
    c.stopSongPreview = jasmine.createSpy('stop song'); c.stackShareDialogOpen = signal(false);
    c.boardViewRoute = () => ['/boards', 'board-123'];
    c.closeStackView(c.originalSelectedBoard());
    expect(c.router.navigate).toHaveBeenCalledWith(['/boards', 'board-123'], {queryParams: {contentLang: 'original'}});
    c.requestedCardId = signal('');
    await c.syncRequestedBoardTranslation();
    c.selectBoardTranslation('en');
    expect(c.router.navigate.calls.mostRecent().args[1].queryParams).toEqual({contentLang:'original'});
    expect(c.requestBoardTranslation).not.toHaveBeenCalled();
    expect(c.boardTranslationLoading()).toBeFalse();
    expect(c.boardTranslationRequestKey).toBe('');
    expect(c.boardTranslationResult()).toBeNull();
    expect(c.boardTranslationError()).toBeNull();
  });

  it('clears a pending English request when the English source arrives after route initialization', async () => {
    const c = harness(); c.originalBoardIsEnglish = () => true;
    c.boardTranslationTarget.set('en'); c.boardTranslationLoading.set(true);
    c.requestedCardId = signal(''); c.stackDirectView.set(false);
    await c.syncRequestedBoardTranslation();
    expect(c.boardTranslationTarget()).toBeNull();
    expect(c.boardTranslationLoading()).toBeFalse();
    expect(c.boardTranslationResult()).toBeNull();
  });

  it('still requests English for a foreign board and other languages for an English board', () => {
    const c = harness(); c.originalBoardIsEnglish = () => false;
    c.syncBoardTranslationLanguage('en');
    expect(c.boardTranslationTarget()).toBe('en');
    c.originalBoardIsEnglish = () => true;
    c.syncBoardTranslationLanguage('fr');
    expect(c.boardTranslationTarget()).toBe('fr');
  });

  it('restores the full original after a failed stream and permits an explicit retry', async () => {
    const c = harness(); c.stackDirectView.set(false); c.requestedCardId = signal('');
    c.selectedBoardId = signal('board-123'); c.boardTranslationCache = new BoardTranslationCache(null);
    const translated = result('one').data;
    spyOn(console, 'error');
    c.requestBoardTranslation = jasmine.createSpy('translate').and.callFake(async (_id:string, _lang:string, progress:(v: unknown)=>void) => {
      progress({...translated, totalSegmentCount:2});
      expect(c.boardTranslationResult()?.changed).toBeTrue();
      throw new Error('Interrupted translation');
    });
    await c.syncRequestedBoardTranslation();
    expect(c.boardTranslationError()).toBeTruthy();
    expect(c.boardTranslationLoading()).toBeFalse();
    expect(c.boardTranslationProgress()).toEqual({completed:0,total:0});
    expect(c.boardTranslationResult()).toBeNull();
    expect(c.boardTranslationTarget()).toBe('de');
    c.requestBoardTranslation.and.resolveTo(translated);
    await c.syncRequestedBoardTranslation();
    expect(c.boardTranslationComplete()).toBeTrue();
    expect(c.boardTranslationError()).toBeNull();
    expect(c.boardTranslationResult().changed).toBeTrue();
  });

  it('discards pending board and Live work when the reader chooses Original', async () => {
    const c = harness(); c.stackDirectView.set(false); c.requestedCardId = signal('');
    c.selectedBoardId = signal('board-123'); c.boardTranslationCache = new BoardTranslationCache(null);
    c.liveCardTranslations.set({one:result('one').data});
    let reject!: (error:Error)=>void;
    c.requestBoardTranslation = (_id:string, _lang:string, progress:(v:unknown)=>void) => {
      progress({...result('one').data, totalSegmentCount:2});
      return new Promise((_done,fail)=>{ reject=fail; });
    };
    const pending = c.syncRequestedBoardTranslation();
    c.showOriginalBoard();
    reject(new Error('Cancelled'));
    await pending;
    expect(c.boardTranslationTarget()).toBeNull();
    expect(c.boardTranslationError()).toBeNull();
    expect(c.boardTranslationLoading()).toBeFalse();
    expect(c.boardTranslationProgress()).toEqual({completed:0,total:0});
    expect(c.boardTranslationResult()).toBeNull();
    expect(c.liveCardTranslations()).toEqual({});
    expect(c.liveTranslationSession).toBe('');
  });

  it('shows a section before the final response, then restores it without another request', async () => {
    const c = harness(); c.stackDirectView.set(false); c.requestedCardId = signal('');
    c.selectedBoardId = signal('board-123'); c.boardTranslationCache = new BoardTranslationCache(null);
    const partial = {boardId:'board-123',targetLanguage:'de',sourceLanguage:'en',fingerprint:'hash',schemaVersion:3,
      expectedSegmentCount:1,segments:[{key:'board.title',text:'Museum'}],cached:false,changed:true};
    let progress!: (value:unknown)=>void; let finish!: (value:unknown)=>void;
    c.requestBoardTranslation = jasmine.createSpy('stream').and.callFake((_board:string,_language:string, callback:(value:unknown)=>void)=>{
      progress=callback; return new Promise(done=>{finish=done;});
    });
    const pending = c.syncRequestedBoardTranslation();
    progress({...partial,totalSegmentCount:2});
    expect(c.boardTranslationResult().segments.length).toBe(1);
    expect(c.boardTranslationLoading()).toBeTrue();
    expect(c.boardTranslationComplete()).toBeFalse();
    expect(c.boardTranslationProgress()).toEqual({completed:1,total:2});
    const complete = {...partial,expectedSegmentCount:2,segments:[...partial.segments,{key:'board.description',text:'Geschichte'}]};
    finish(complete); await pending;
    expect(c.boardTranslationComplete()).toBeTrue();
    expect(c.boardTranslationLoading()).toBeFalse();
    c.syncBoardTranslationLanguage('fr'); c.syncBoardTranslationLanguage('de');
    await c.syncRequestedBoardTranslation();
    expect(c.requestBoardTranslation).toHaveBeenCalledTimes(1);
    expect(c.boardTranslationResult().cached).toBeTrue();
  });

  it('ignores stale stream chunks and completion after a language switch', async () => {
    const c = harness(); c.stackDirectView.set(false); c.requestedCardId = signal('');
    c.selectedBoardId = signal('board-123'); c.boardTranslationCache = new BoardTranslationCache(null);
    let progress!: (value:unknown)=>void; let finish!: (value:unknown)=>void;
    c.requestBoardTranslation = (_board:string,_language:string, callback:(value:unknown)=>void)=>{
      progress=callback; return new Promise(done=>{finish=done;});
    };
    const pending = c.syncRequestedBoardTranslation();
    c.syncBoardTranslationLanguage('fr');
    const value = {boardId:'board-123',targetLanguage:'de',sourceLanguage:'en',fingerprint:'hash',schemaVersion:3,
      expectedSegmentCount:1,segments:[{key:'board.title',text:'Alte Sprache'}],cached:false,changed:true,totalSegmentCount:1};
    progress(value); finish(value); await pending;
    expect(c.boardTranslationTarget()).toBe('fr');
    expect(c.boardTranslationResult()).toBeNull();
    expect(c.boardTranslationError()).toBeNull();
  });

  it('reuses a translated card immediately when switching back, but requests edited content again', async () => {
    const c = harness();
    c.requestLiveCardTranslation = jasmine.createSpy('request').and.resolveTo(result('one', 'ar'));
    c.boardTranslationTarget.set('ar'); c.liveTranslationSession = 'board-123:v1:ar';
    await c.prepareLiveCard('one');
    c.boardTranslationTarget.set('ko'); c.liveTranslationSession = 'board-123:v1:ko'; c.liveCardTranslations.set({});
    c.requestLiveCardTranslation.and.resolveTo(result('one', 'ko'));
    await c.prepareLiveCard('one');
    c.boardTranslationTarget.set('ar'); c.liveTranslationSession = 'board-123:v1:ar'; c.liveCardTranslations.set({});
    await c.prepareLiveCard('one');
    expect(c.requestLiveCardTranslation).toHaveBeenCalledTimes(2);
    expect(c.boardTranslationResult().targetLanguage).toBe('ar');
    expect(c.boardTranslationResult().cached).toBeTrue();
    c.originalSelectedBoard.update((board: any) => ({...board, updatedAt: 'v2'}));
    c.liveTranslationSession = 'board-123:v2:ar';
    c.requestLiveCardTranslation.and.resolveTo(result('one', 'ar'));
    await c.prepareLiveCard('one');
    expect(c.requestLiveCardTranslation).toHaveBeenCalledTimes(3);
  });

  it('pauses while choosing and resumes the existing language when cancelled', () => {
    const c = harness(); c.stackPlaying.set(true);
    c.openLiveLanguage();
    expect(c.stopStackPlayback).toHaveBeenCalled();
    c.dismissLiveLanguage();
    expect(c.startStackPlayback).toHaveBeenCalled();
    expect(c.boardTranslationTarget()).toBe('de');
  });

  it('waits for the scanned card route before starting translation from an already loaded board', async () => {
    const c = harness();
    c.requestedCardId = signal('one');
    c.boardRouteLoadState = signal({ complete: false });
    for (const direct of [false, true]) {
      c.stackDirectView.set(direct);
      await c.syncRequestedBoardTranslation();
      expect(c.boardTranslationRequestKey).toBe('');
      expect(c.syncLiveFrameTranslation).not.toHaveBeenCalled();
    }
    expect(c.boardTranslationError()).toBeNull();
  });

  it('keeps language choice and a stable anonymous ID usable when browser storage is blocked', () => {
    spyOn(Storage.prototype, 'getItem').and.throwError('Storage blocked');
    spyOn(Storage.prototype, 'setItem').and.throwError('Storage blocked');
    const c = harness();
    c.initializeLiveLanguage();
    expect(c.boardTranslationTarget()).toBe('en');
    c.selectLiveLanguage('fr');
    c.liveLanguageBoardId = '';
    c.initializeLiveLanguage();
    expect(c.boardTranslationTarget()).toBe('fr');
    const visitor = c.ensureTourAnonymousVisitorId();
    expect(visitor.length).toBeGreaterThan(8);
    expect(c.ensureTourAnonymousVisitorId()).toBe(visitor);
  });

  it('shares an in-flight card request and merges partial results without replacing previous cards', async () => {
    const c = harness();
    let resolve!: (value: unknown) => void;
    c.requestLiveCardTranslation = jasmine.createSpy('request').and.returnValue(new Promise((done) => resolve = done));
    const one = c.prepareLiveCard('one'); const duplicate = c.prepareLiveCard('one');
    expect(c.requestLiveCardTranslation).toHaveBeenCalledTimes(1);
    resolve(result('one')); await Promise.all([one, duplicate]);
    c.requestLiveCardTranslation.and.resolveTo(result('two'));
    await c.prepareLiveCard('two');
    expect(c.boardTranslationResult().segments.length).toBe(2);
    expect(c.liveCardTranslations()['one']).toBeDefined();
    expect(c.liveTranslationPartial()).toBeTrue();
  });

  it('ignores a late translation after language or source revision changes', async () => {
    for (const change of ['language','revision']) {
      const c = harness(); let resolve!: (value: unknown) => void;
      c.requestLiveCardTranslation = () => new Promise((done) => resolve = done);
      const pending = c.prepareLiveCard('one');
      if (change === 'language') c.boardTranslationTarget.set('fr');
      else c.originalSelectedBoard.update((board: any) => ({ ...board, updatedAt: 'v2' }));
      resolve(result('one')); await pending;
      expect(c.boardTranslationResult()).toBeNull();
      expect(Object.keys(c.liveCardTranslations()).length).toBe(0);
    }
  });

  it('rejects a response for a different card', async () => {
    const c = harness(); c.requestLiveCardTranslation = async () => result('two');
    await expectAsync(c.prepareLiveCard('one')).toBeRejected();
    expect(c.boardTranslationResult()).toBeNull();
  });
});

describe('Live translation scheduling', () => {
  it('bounds concurrency, prioritizes a newly selected card and skips obsolete queued work', async () => {
    const queue = new LiveTranslationQueue(1); const calls: string[] = [];
    let finish!: () => void;
    const first = queue.schedule('first', () => new Promise<void>((done) => { calls.push('first'); finish = done; }), () => true, true);
    const old = queue.schedule('obsolete', async () => { calls.push('obsolete'); }, () => false, true);
    const speculative = queue.schedule('next', async () => { calls.push('next'); }, () => true, false);
    const chosen = queue.schedule('chosen', async () => { calls.push('chosen'); }, () => true, true);
    expect(calls).toEqual(['first']); finish();
    await Promise.all([first, old, speculative, chosen]);
    expect(calls).toEqual(['first', 'chosen', 'next']);
  });
});
