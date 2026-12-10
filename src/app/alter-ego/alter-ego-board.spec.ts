import { AuthService } from '../auth.service';
import { AlterEgoService } from './alter-ego.service';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { AlterEgoBoardCardComponent } from './alter-ego-board-card';
import { AlterEgoBoardCollection } from './alter-ego-board-collection';
import { AlterEgoRemovePage } from './alter-ego-remove-page';
import { AlterEgoBoardService, type AlterEgoBoardCard } from './alter-ego-board.service';
const card = (id = 'one'): AlterEgoBoardCard => ({
  id,
  sourceCardId: 'host',
  title: 'Renaissance',
  hostName: 'Leonardo',
  createdAt: '2026-12-09T00:00:00Z',
  profile: {
    name: 'Alex',
    nickname: 'The Inventor',
    role: 'Artisan',
    description: 'A fictional creative character',
    traits: [],
    moves: [],
    portraitBrief: '',
  },
});
describe('Alter Ego board collection', () => {
  let api: {
    list: jasmine.Spy;
    detail: jasmine.Spy;
    read: jasmine.Spy;
    remove: jasmine.Spy;
    withdraw: jasmine.Spy;
  };
  beforeEach(async () => {
    api = {
      list: jasmine.createSpy('list').and.resolveTo({ cards: [card()], total: 1, cursor: null }),
      detail: jasmine.createSpy('detail'),
      read: jasmine.createSpy('read').and.resolveTo({
        front: 'data:image/png;base64,front',
        back: 'data:image/png;base64,back',
      }),
      remove: jasmine.createSpy('remove').and.resolveTo({ deleted: true }),
      withdraw: jasmine.createSpy('withdraw').and.resolveTo({ deleted: true }),
    };
    await TestBed.configureTestingModule({
      imports: [AlterEgoBoardCollection, AlterEgoBoardCardComponent, AlterEgoRemovePage],
      providers: [
        provideZonelessChangeDetection(),
        { provide: AlterEgoBoardService, useValue: api },
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: {
              queryParamMap: convertToParamMap({}),
              paramMap: convertToParamMap({ publicationId: 'one' }),
              fragment: 'key=' + 'a'.repeat(64),
            },
          },
        },
      ],
    }).compileComponents();
  });
  it('loads board metadata without eagerly requesting full-size images, filters character names and preserves pagination', async () => {
    api.list.and.resolveTo({ cards: [card()], total: 22, cursor: 'next' });
    const f = TestBed.createComponent(AlterEgoBoardCollection);
    f.componentRef.setInput('boardId', 'board');
    f.detectChanges();
    await f.whenStable();
    const c = f.componentInstance;
    expect(c.total()).toBe(22);
    expect(c.visible().length).toBe(1);
    expect(api.read.calls.allArgs().every((args) => args[2] !== true)).toBeTrue();
    f.componentRef.setInput('search', 'inventor');
    f.detectChanges();
    expect(c.visible().length).toBe(1);
    f.componentRef.setInput('search', 'missing');
    f.detectChanges();
    expect(c.visible().length).toBe(0);
    api.list.and.callFake(async (_board: string, cursor: string | null) =>
      cursor
        ? { cards: [card('two')], total: 22, cursor: null }
        : { cards: [card()], total: 22, cursor: 'next' },
    );
    await c.more();
    expect(c.cards().map((c) => c.id)).toEqual(['one', 'two']);
    f.destroy();
  });
  it('drops stale board responses and clears displayed cards if access changes', async () => {
    let resolve!: (v: unknown) => void;
    api.list.and.returnValue(new Promise((r) => (resolve = r)));
    const f = TestBed.createComponent(AlterEgoBoardCollection);
    f.componentRef.setInput('boardId', 'old');
    f.detectChanges();
    api.list.and.resolveTo({ cards: [card('new')], total: 1, cursor: null });
    f.componentRef.setInput('boardId', 'new');
    f.detectChanges();
    await Promise.resolve();
    await Promise.resolve();
    resolve({ cards: [card('old')], total: 1, cursor: null });
    await f.whenStable();
    expect(f.componentInstance.cards().map((c) => c.id)).toEqual(['new']);
    f.componentInstance.lostAccess();
    expect(f.componentInstance.cards()).toEqual([]);
    expect(f.componentInstance.total()).toBe(0);
    f.destroy();
  });
  it('flips between actual images and loads full-resolution downloads only when opened', async () => {
    const f = TestBed.createComponent(AlterEgoBoardCardComponent);
    f.componentRef.setInput('boardId', 'board');
    f.componentRef.setInput('card', card());
    f.detectChanges();
    await f.componentInstance.load();
    f.detectChanges();
    expect(f.nativeElement.querySelector('img.front').src).toContain('front');
    expect(f.nativeElement.querySelector('img.back').src).toContain('back');
    f.nativeElement.querySelector('.flip').click();
    f.detectChanges();
    expect(f.componentInstance.back()).toBeTrue();
    expect(f.nativeElement.querySelector('.flip').getAttribute('aria-label')).toBe(
      'Show card front',
    );
    await f.componentInstance.open();
    f.detectChanges();
    expect(api.read).toHaveBeenCalledWith('board', 'one', true);
    expect(f.nativeElement.querySelectorAll('a[download]').length).toBe(2);
    f.destroy();
  });
  it('keeps failed admin deletions visible and emits removal only after server confirmation', async () => {
    const f = TestBed.createComponent(AlterEgoBoardCardComponent);
    f.componentRef.setInput('boardId', 'board');
    f.componentRef.setInput('card', card());
    f.componentRef.setInput('canEdit', true);
    f.detectChanges();
    const removed = jasmine.createSpy('removed');
    f.componentInstance.removed.subscribe(removed);
    api.remove.and.rejectWith(new Error('offline'));
    await f.componentInstance.remove();
    expect(removed).not.toHaveBeenCalled();
    expect(f.componentInstance.deleteError()).toContain('retry');
    api.remove.and.resolveTo({ deleted: true });
    await f.componentInstance.remove();
    expect(removed).toHaveBeenCalledWith('one');
    f.destroy();
  });
  it('does not withdraw a board card simply by opening its private removal link', async () => {
    const f = TestBed.createComponent(AlterEgoRemovePage);
    f.detectChanges();
    expect(api.withdraw).not.toHaveBeenCalled();
    await f.componentInstance.remove();
    expect(api.withdraw).toHaveBeenCalledWith('one', 'a'.repeat(64));
    expect(f.componentInstance.done()).toBeTrue();
    f.destroy();
  });
});

describe('Alter Ego collection authentication recovery', () => {
  it('refreshes an existing Firebase identity once after a read authentication failure', async () => {
    const getIdToken = jasmine.createSpy('getIdToken').and.resolveTo('new-token');
    const call = jasmine.createSpy('call').and.rejectWith({ code: 'functions/unauthenticated' });
    await TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        { provide: AuthService, useValue: { user: () => ({ getIdToken }) } },
        { provide: AlterEgoService, useValue: { call } },
      ],
    }).compileComponents();
    const service = TestBed.inject(AlterEgoBoardService);
    let requests = 0;
    call.and.callFake(async () => {
      if (++requests === 1) throw { code: 'functions/unauthenticated' };
      return { cards: [], total: 0, cursor: null };
    });
    expect((await service.list('board')).cards).toEqual([]);
    expect(getIdToken).toHaveBeenCalledOnceWith(true);
    expect(call).toHaveBeenCalledTimes(2);
  });
  it('does not retry denied board access or automatically repeat a deletion', async () => {
    const getIdToken = jasmine.createSpy('getIdToken');
    const call = jasmine.createSpy('call').and.rejectWith({ code: 'functions/permission-denied' });
    await TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        { provide: AuthService, useValue: { user: () => ({ getIdToken }) } },
        { provide: AlterEgoService, useValue: { call } },
      ],
    }).compileComponents();
    const service = TestBed.inject(AlterEgoBoardService);
    await expectAsync(service.list('private')).toBeRejected();
    expect(call).toHaveBeenCalledTimes(1);
    expect(getIdToken).not.toHaveBeenCalled();
    call.calls.reset();
    call.and.rejectWith({ code: 'functions/unauthenticated' });
    await expectAsync(service.remove('board', 'card')).toBeRejected();
    expect(call).toHaveBeenCalledTimes(1);
    expect(getIdToken).not.toHaveBeenCalled();
  });
});
