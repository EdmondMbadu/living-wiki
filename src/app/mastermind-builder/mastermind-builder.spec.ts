import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AuthService } from '../auth.service';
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
