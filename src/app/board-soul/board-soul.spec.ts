import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { BoardSoulEditor } from './board-soul-editor';
import { BoardSoulStore, SOUL_API } from './board-soul-api';
import { BoardSoul } from './board-soul';

describe('Board SOUL', () => {
  const people = ['Ada', 'Marie'].map((name, i) => ({
    name,
    role: 'Role ' + i,
    cardId: 'a' + i,
    atlasId: 'b' + i,
  }));
  const target = { id: 'demo', owner: 'sample', title: 'The Lab', people };
  const current = { text: 'Share discoveries', revision: 6, updated: 10, enabled: true };
  let api: jasmine.Spy;
  beforeEach(() => {
    api = jasmine.createSpy().and.resolveTo({ current, history: [], canDraft: true });
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        BoardSoulStore,
        { provide: SOUL_API, useValue: api },
      ],
    });
  });
  function setup(builder = false) {
    const f = TestBed.createComponent(BoardSoulEditor);
    f.componentRef.setInput('title', target.title);
    f.componentRef.setInput('people', people);
    if (!builder) f.componentRef.setInput('boardId', target.id);
    f.componentRef.setInput('data', {
      current: builder ? null : current,
      canDraft: true,
      history: builder ? [] : [{ ...current, text: 'previous', revision: 1 }],
    });
    f.detectChanges();
    const ui = f.componentInstance;
    const root: HTMLElement = f.nativeElement;
    const saved = jasmine.createSpy();
    ui.saved.subscribe(saved);
    return { ui, root, f, saved };
  }
  it('shows the owner shortcut and settings with one shared read and synchronized pause state', async () => {
    const create = (settings: boolean) => {
      const f = TestBed.createComponent(BoardSoul);
      f.componentRef.setInput('settings', settings);
      f.componentRef.setInput('target', target);
      f.detectChanges();
      return f;
    };
    const a = create(false),
      b = create(true);
    await api.calls.first().returnValue;
    await a.whenStable();
    expect(api).toHaveBeenCalledOnceWith({ action: 'read', boardId: 'demo' });
    expect(a.nativeElement.textContent).toContain('Active');
    b.componentInstance.saved({ current: { ...current, enabled: false }, history: [] });
    await a.whenStable();
    expect(a.nativeElement.textContent).toContain('Paused');
  });
  it('keeps an empty board quick to skip and never persists the builder preview through the editor', async () => {
    const { ui, saved } = setup(true);
    expect(ui.dirty()).toBeFalse();
    ui.text.set('Make a prediction.');
    await ui.save();
    expect(api).not.toHaveBeenCalled();
    expect(saved.calls.first().args[0].current.text).toBe('Make a prediction.');
  });
  it('previews roles and saves revisions only after confirmation, with no AI call', async () => {
    const { ui, root, f, saved } = setup();
    expect(root.querySelector('dialog')!.open).toBeTrue();
    const select = root.querySelector('select')!;
    select.value = '1';
    select.dispatchEvent(new Event('change'));
    f.detectChanges();
    expect(root.textContent).toContain('Role 1');
    spyOn(window, 'confirm').and.returnValue(true);
    ui.restore(ui.data().history[0]);
    expect(api).not.toHaveBeenCalled();
    ui.enabled.set(false);
    await ui.save();
    expect(api).toHaveBeenCalledOnceWith({
      action: 'save',
      boardId: 'demo',
      text: 'previous',
      revision: 6,
      enabled: false,
    });
    expect(saved).toHaveBeenCalled();
  });
  it('blocks oversized edits and protects unsaved work on Escape, AI failure, and version conflicts', async () => {
    const { ui, root, f } = setup();
    const close = jasmine.createSpy();
    ui.dismiss.subscribe(close);
    spyOn(window, 'confirm').and.returnValue(false);
    ui.text.set('x'.repeat(4001));
    await ui.save();
    f.detectChanges();
    expect(root.querySelector('.problem')).toBeTruthy();
    expect(api).not.toHaveBeenCalled();
    ui.text.set('Keep this');
    root.querySelector('dialog')!.dispatchEvent(new Event('cancel', { cancelable: true }));
    expect(close).not.toHaveBeenCalled();
    api.and.rejectWith(new Error('Try again'));
    await ui.draft();
    expect(ui.text()).toBe('Keep this');
    api.and.rejectWith({ code: 'functions/aborted', message: 'Newer version' });
    await ui.save();
    expect(ui.conflict()).toBeTrue();
    expect(ui.text()).toBe('Keep this');
  });
  it('imports locally and lets the author decide before replacing content with AI', async () => {
    const { ui } = setup(true);
    const file = (name: string, text: string) =>
      ({ files: [new File([text], name)], value: name }) as unknown as HTMLInputElement;
    await ui.importFile(file('example.pdf', 'No'));
    expect(ui.error()).toContain('.txt');
    await ui.importFile(file('sample.md', 'Respect different views'));
    expect(ui.text()).toBe('Respect different views');
    expect(api).not.toHaveBeenCalled();
    api.and.resolveTo({ draft: 'Ask questions' });
    await ui.draft();
    expect(ui.suggestion()).toBe('Ask questions');
    expect(ui.text()).toBe('Respect different views');
    const payload = api.calls.first().args[0];
    expect(payload.people).toEqual([{ name: 'Ada' }, { name: 'Marie' }]);
    expect(payload.text).toBeUndefined();
  });
  it('keeps typing and saving available while a draft is in progress', async () => {
    const { ui, saved } = setup(true);
    let finish!: (value: { draft: string }) => void;
    api.and.callFake(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const request = ui.draft();
    expect(ui.drafting()).toBeTrue();
    expect(ui.busy()).toBe('');
    ui.text.set('I can type');
    finish({ draft: 'AI alternative' });
    await request;
    expect(ui.text()).toBe('I can type');
    expect(ui.suggestion()).toBe('AI alternative');
    await ui.save();
    expect(saved.calls.first().args[0].current.text).toBe('I can type');
  });
  it('does not submit delete without confirmation', async () => {
    const { ui } = setup();
    const ok = spyOn(window, 'confirm').and.returnValue(false);
    await ui.save(true);
    expect(api).not.toHaveBeenCalled();
    ok.and.returnValue(true);
    await ui.save(true);
    expect(api).toHaveBeenCalledOnceWith({ action: 'delete', boardId: 'demo', revision: 6 });
  });
});
