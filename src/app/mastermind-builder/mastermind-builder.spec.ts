import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AuthService } from '../auth.service';
import { MastermindDrafts } from './mastermind-drafts';
import { buildSummary, type BuildSummary } from '../../../functions/src/mastermind-builder-types';
import { MastermindBuilder, BUILDER_API } from './mastermind-builder';

describe('Mastermind creator', () => {
  const key = 'lw.mastermind.plan.v1.builder-ui';
  const create = () => {
    const fixture = TestBed.createComponent(MastermindBuilder);
    fixture.detectChanges();
    return fixture;
  };
  const voices = ['jon-grounded', 'confident-narrator', 'friendly-explainer'];
  let calls: Record<string, any>[];
  const roster = () => ({
    title: 'American Founders',
    description: 'Explore early American government.',
    mode: 'historical',
    art: 'classical',
    host: 0,
    people: ['Benjamin Franklin', 'George Washington', 'John Adams'].map((name, i) => ({
      name,
      role: 'Founder',
      voiceId: voices[i],
    })),
  });
  const character = {
    soul: 'Private character details',
    bio: 'A portrayal.',
    opening: 'A question for you.',
    topics: ['diplomacy'],
    aliases: ['Ben Franklin'],
    facts: ['Fact 1', 'Fact 2', 'Fact 3'],
    starters: ['What?', 'Who?', 'Where?'],
    sources: [],
    narration: 'A story',
  };
  const ready = () => ({
    id: 'private-id',
    plan: roster(),
    rows: voices.map(() => ({ written: true, image: 'data:,', error: '' })),
    state: 'ready',
    revision: 1,
  });
  beforeEach(() => {
    localStorage.removeItem(key);
    calls = [];
    TestBed.configureTestingModule({
      imports: [MastermindBuilder],
      providers: [
        provideZonelessChangeDetection(),
        { provide: AuthService, useValue: { uid: () => 'builder-ui' } },
        {
          provide: BUILDER_API,
          useValue: async (request: Record<string, any>) => {
            calls.push(request);
            switch (request['action']) {
              case 'list':
                return {
                  data: {
                    jobs: [{ id: 'private-id', state: 'ready', title: 'My draft', count: 3, ready: 3 }],
                  },
                };
              case 'status':
                if (request['id'] === 'gone') throw Object.assign(new Error('Missing'), { code: 'functions/not-found' });
                return { data: { job: ready() } };
              case 'plan':
                return { data: request['scope'] ? { plan: roster(), voices } : { choices: true } };
              case 'read':
                return { data: { character: structuredClone(character), voices } };
              case 'finish':
                return { data: { job: { ...ready(), state: 'saved' } } };
              default:
                return { data: { job: ready() } };
            }
          },
        },
      ],
    });
  });
  afterEach(() => localStorage.removeItem(key));
  it('asks for scope, supports voice preview, keeps the host through moves and restores local edits', async () => {
    const fixture = create();
    const ui = fixture.componentInstance;
    await Promise.resolve();
    await fixture.whenStable();
    const root: HTMLElement = fixture.nativeElement;
    const button = (label: string) =>
      Array.from(root.querySelectorAll('button')).find((b) => b.textContent?.trim().includes(label))!;
    expect(root.querySelector('dialog')?.open).toBeTrue();
    const prompt = root.querySelector('textarea')!;
    prompt.value = 'all founding faters';
    prompt.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    button('Preview group').click();
    await Promise.resolve();
    await fixture.whenStable();
    expect(root.textContent).toContain('56 Declaration signers');
    button('10 leading founders').click();
    await Promise.resolve();
    await fixture.whenStable();
    expect(root.querySelectorAll('.member').length).toBe(3);
    const listen = jasmine.createSpy('preview');
    ui.preview.subscribe(listen);
    button('Listen').click();
    expect(listen.calls.mostRecent().args[0].id).toEqual(voices[0]);
    ui.move(0, 1);
    expect(ui.plan!.host).toBe(1);
    ui.rename(ui.plan!.people[2], 'Samuel Adams');
    fixture.destroy();
    const other = create();
    expect(other.componentInstance.plan!.people[2].name).toBe('Samuel Adams');
    expect(other.componentInstance.plan!.host).toBe(1);
    expect(calls.some((c) => c['action'] === 'start')).toBeFalse();
  });
  it('remembers optional Board SOUL separately from the roster until generation starts', async () => {
    const f = create();
    await f.whenStable();
    f.componentInstance.plan = roster() as any;
    f.componentInstance.setSoul({ current: { text: 'Trust evidence', enabled: true, revision: 0, updated: 0 }, history: [] });
    f.destroy();
    const again = create();
    await again.whenStable();
    expect(again.nativeElement.querySelector('.soul-choice').textContent).toContain('Added');
    again.componentInstance.start();
    await again.whenStable();
    const request = calls.find((c) => c['action'] === 'start')!;
    expect(request['boardSoul']).toBe('Trust evidence');
    expect(JSON.stringify(request['plan'])).not.toContain('Trust evidence');
  });
  it('can resume, edit the SOUL and open the privately saved board', async () => {
    const fixture = create();
    const ui = fixture.componentInstance;
    await Promise.resolve();
    await fixture.whenStable();
    const root: HTMLElement = fixture.nativeElement;
    root.querySelector<HTMLButtonElement>('.draft')!.click();
    await Promise.resolve();
    await fixture.whenStable();
    expect(root.textContent).toContain('3 / 3 ready');
    root.querySelector<HTMLButtonElement>('article button')!.click();
    await Promise.resolve();
    await fixture.whenStable();
    expect(ui.edit?.character.soul).toContain('Private character');
    ui.edit!.character.soul = 'Modified details';
    root.querySelector<HTMLButtonElement>('footer .primary')!.click();
    await Promise.resolve();
    await fixture.whenStable();
    expect(calls.at(-1)?.['character'].soul).toEqual('Modified details');
    const saved = jasmine.createSpy('openBoard');
    ui.dismiss.subscribe(saved);
    root.querySelector<HTMLButtonElement>('footer .primary')!.click();
    await Promise.resolve();
    await fixture.whenStable();
    expect(saved).toHaveBeenCalledOnceWith('private-id');
  });
  it('opens the draft from a private link, shows loading and hands progress back to Boards', async () => {
    const fixture = TestBed.createComponent(MastermindBuilder);
    fixture.componentRef.setInput('draftId', 'private-id');
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    const component = fixture.componentInstance;
    expect(root.querySelector('.pending progress')?.hasAttribute('value')).toBeFalse();
    expect(root.querySelector('.pending')?.textContent).toContain('Opening your Mastermind');
    await Promise.resolve();
    await fixture.whenStable();
    expect(calls.map(c => c['action'])).toEqual(['status']);
    expect(calls[0]['id']).toBe('private-id');
    expect(root.querySelector('.build')?.textContent).toContain('American Founders');
    expect(root.querySelector('progress')?.value).toBe(100);
    expect(root.textContent).toContain('Save private board');
    component.job = { ...component.job!, state: 'working', pending: [{index: 1,stage:'portrait'}] };
    fixture.changeDetectorRef.markForCheck();
    fixture.detectChanges();
    expect(root.querySelector('progress')?.value).toBe(83);
    expect(root.querySelectorAll('article')[1].textContent).toContain('Portrait updating');
    const notice = jasmine.createSpy('background');
    component.background.subscribe(notice);
    Array.from(root.querySelectorAll('button')).find(b => b.textContent?.includes('Run in background'))!.click();
    expect(notice).toHaveBeenCalledOnceWith(jasmine.objectContaining({
      owner: 'builder-ui', draft: jasmine.objectContaining({ id: 'private-id', ready: 2, written: 3, portraits: 2 }),
    }));
    expect(JSON.stringify(notice.calls.mostRecent().args)).not.toContain('data:,');
  });

  it('stops polling and refreshes the list if a working draft was deleted elsewhere', async () => {
    const fixture = create();
    const ui = fixture.componentInstance;
    await ui.run('status', { id: 'private-id' });
    ui.job = { ...ui.job!, id: 'gone', state: 'working' };
    await ui.run('status', {}, true);
    await fixture.whenStable();
    expect(ui.job).toBeUndefined();
    expect(ui.message).toContain('no longer available');
    expect(calls.map(c => c['action'])).toEqual(['list', 'status', 'status', 'list']);
    expect((fixture.nativeElement as HTMLElement).querySelector('article')).toBeNull();
  });

  it('shows portraits and an indeterminate progress bar during roster creation', async () => {
    const f = create();
    await f.whenStable();
    const root: HTMLElement = f.nativeElement;
    expect(root.querySelectorAll('.portraits img').length).toBe(3);
    const request = f.componentInstance.run('plan', {scope:'ten'});
    f.detectChanges();
    expect(root.querySelector('.pending')?.textContent).toContain('Finding your group');
    expect(root.querySelector('.pending progress')).toBeTruthy();
    expect(root.querySelector('.content')?.hasAttribute('hidden')).toBeTrue();
    await request;
    await f.whenStable();
    expect(root.querySelector('.pending')).toBeNull();
  });

  it('rejects duplicates and lets the creator choose a replacement', async () => {
    const fixture = create(),
      ui = fixture.componentInstance;
    await ui.run('plan', { scope: 'ten' });
    ui.rename(ui.plan!.people[0], 'JOHN ADAMS');
    expect(ui.validation).toContain('distinct');
    ui.move(0);
    expect(ui.validation).toBe('');
    expect(ui.plan?.host).toBe(-1);
    ui.add();
    expect(ui.validation).toContain('name');
    expect(calls.some((c) => c['action'] === 'start')).toBeFalse();
  });
});

describe('Mastermind drafts on the owner’s Boards page', () => {
  const owner = signal('edmond');
  const api = jasmine.createSpy('mastermindBuilder');
  const job = (state: BuildSummary['state']): BuildSummary => ({
    id:'science', title:'Legends of Physics', state, count:5, written:5,
    portraits:state === 'ready' ? 5 : 2, ready:state === 'ready' ? 5 : 2,
    failed:state === 'attention' ? 1 : 0, updated:Date.now(),
  });
  beforeEach(() => {
    owner.set('edmond');
    api.calls.reset();
    api.and.resolveTo({data:{jobs:[job('working')]}});
    TestBed.configureTestingModule({
      imports: [MastermindDrafts],
      providers: [provideZonelessChangeDetection(), {provide: AuthService, useValue:{uid:owner}},
        { provide: BUILDER_API, useValue: api }],
    });
  });

  it('shows partial progress and lets the owner open the exact ready draft after a refresh', async () => {
    const f = TestBed.createComponent(MastermindDrafts);
    const root: HTMLElement = f.nativeElement;
    const open = jasmine.createSpy('open');
    f.componentInstance.openDraft.subscribe(open);
    f.detectChanges();
    await Promise.resolve();
    await f.whenStable();
    expect(api).toHaveBeenCalledOnceWith({action:'list'});
    expect(root.querySelector('progress')?.value).toBe(70);
    expect(root.textContent).toContain('5 / 5 character files');
    expect(root.textContent).toContain('2 / 5 portraits');
    api.and.resolveTo({data:{jobs:[job('ready')]}});
    document.dispatchEvent(new Event('visibilitychange'));
    await Promise.resolve();
    await f.whenStable();
    expect(root.querySelector('progress')?.value).toBe(100);
    expect(root.textContent).toContain('Review & save');
    root.querySelector('button')!.click();
    expect(open).toHaveBeenCalledOnceWith('science');
    f.destroy();
    window.dispatchEvent(new Event('online'));
    expect(api).toHaveBeenCalledTimes(2);
  });

  it('distinguishes a generation failure from a lost connection and preserves the last result', async () => {
    api.and.resolveTo({data:{jobs:[job('attention'), {...job('paused'),id:'paused'}]}});
    const f = TestBed.createComponent(MastermindDrafts);
    const root: HTMLElement = f.nativeElement;
    f.detectChanges();
    await Promise.resolve();
    await f.whenStable();
    expect(root.textContent).toContain('Review & retry');
    expect(root.textContent).toContain('Paused');
    api.and.rejectWith(Error('offline'));
    window.dispatchEvent(new Event('online'));
    await Promise.resolve();
    await f.whenStable();
    expect(root.querySelector('[role=alert]')?.textContent).toContain('last saved progress');
    expect(root.textContent).toContain('Legends of Physics');
    api.and.resolveTo({data:{jobs:[]}});
    root.querySelector('button')!.click();
    await f.whenStable();
    expect(root.querySelector('progress')).toBeNull();
  });

  it('keeps an earlier account’s result out of the new account, even if it arrives late', async () => {
    let release!: (result: unknown) => void;
    api.and.callFake(() => new Promise(resolve => {release = resolve;}));
    const f = TestBed.createComponent(MastermindDrafts);
    f.detectChanges();
    api.and.resolveTo({data:{jobs:[]}});
    owner.set('other');
    f.detectChanges();
    release({data:{jobs:[job('ready')]}});
    await Promise.resolve();
    await f.whenStable();
    expect(f.nativeElement.textContent).not.toContain('Legends of Physics');
    expect(api).toHaveBeenCalledTimes(2);
  });

  it('never reports 100% for an old file awaiting replacement or a failed replacement', () => {
    const draft = {id:'x',plan:{title:'x'},state:'working' as const,updated:123,
      rows:[{written:true,image:'stored',error:''}]};
    expect(buildSummary({...draft,pending:[{index:0,stage:'portrait'}]}).portraits).toBe(0);
    draft.rows[0].error = 'Character file';
    const summary = buildSummary({...draft,state:'attention'});
    expect([summary.failed,summary.ready,summary.written,summary.portraits]).toEqual([1,0,0,1]);
  });
});
