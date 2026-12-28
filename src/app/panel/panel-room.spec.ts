import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { PanelPlayer, RoomMicrophone } from './panel-audio';
import { PanelRoom, PANEL_CONNECT } from './panel-room';
import { panelSeats, type Packet, type State } from '../../../functions/src/panel-model';

const seats = panelSeats(
  ['Albert Einstein', 'Marie Curie', 'Benjamin Franklin', 'Richard Feynman'].map((title, i) => ({
    id: 'p' + i,
    title,
    conversation: { provider: 'atlas', atlasId: 'atlas' + i },
  })),
);
const base: State = {
  host: 'p0',
  topic: 'Test',
  language: 'en',
  mode: 'open',
  muted: [],
  allMuted: false,
  voice: false,
  solo: '',
  lines: [],
  active: '',
  paused: false,
  turn: 1,
  waiting: false,
  next: [],
  notice: '',
  choices: [],
  blocked: '',
  confirm: 0,
  retry: '',
  read: '',
  auto: true,
};

describe('Panel room', () => {
  async function mount(seconds = 0, suggested = '') {
    let ws: any;
    const sent: any[] = [];
    const connect = async () => ({
      token: 'test-token',
      ws: (ws = {
        readyState: 1,
        send: (v: string) => sent.push(JSON.parse(v)),
        close() {
          this.readyState = 3;
        },
      }),
    });
    TestBed.configureTestingModule({
      imports: [PanelRoom],
      providers: [provideZonelessChangeDetection(), { provide: PANEL_CONNECT, useValue: connect }],
    });
    const fixture = TestBed.createComponent(PanelRoom);
    fixture.componentRef.setInput('boardId', 'demo');
    fixture.componentRef.setInput('title', 'A board');
    fixture.componentRef.setInput('moderatorName', 'Alex Chen');
    fixture.detectChanges();
    await fixture.whenStable();
    const handle = (msg: object) => {
      ws.onmessage({ data: JSON.stringify(msg) });
      fixture.detectChanges();
    };
    ws.onopen();
    handle({
      type: 'ready',
      seats,
      seconds,
      suggested,
      room: 'demo-room',
      canEditRoster: true,
    });
    const c = fixture.componentInstance;
    return { c, fixture, sent, ws, handle };
  }
  it('starts with the first panelist when the board host is unavailable', async () => {
    const { c, fixture, sent } = await mount(0, 'missing');
    const root = fixture.nativeElement as HTMLElement;
    const start = root.querySelector<HTMLButtonElement>('.setup-footer button')!;
    expect(c.host()).toBe('p0');
    expect(root.querySelector('.roster .chosen')?.textContent).toContain('Albert Einstein');
    expect(start.disabled).toBeFalse();
    start.click();
    expect(sent.at(-1)).toEqual(jasmine.objectContaining({ type: 'start', host: 'p0' }));
    fixture.destroy();
  });
  it('preselects the board host and lets the moderator change the selection before starting', async () => {
    const { c, fixture, sent } = await mount(0, 'p2');
    const root = fixture.nativeElement as HTMLElement;
    const select = root.querySelector<HTMLSelectElement>('.intro select')!;
    await fixture.whenStable();
    expect(select.value).toBe('p2');
    expect(root.querySelector('.intro p')?.textContent).toContain('Benjamin Franklin');
    select.value = 'p1';
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(c.host()).toBe('p1');
    expect(root.querySelector('.roster .chosen')?.textContent).toContain('Marie Curie');
    await c.start();
    expect(sent.at(-1).host).toBe('p1');
    fixture.destroy();
  });
  it('keeps People, the stage, the host and the setup roster in sync, including after reconnect', async () => {
    const { c, fixture, sent, handle, ws } = await mount();
    const root = fixture.nativeElement as HTMLElement;
    const click = (label: string) => {
      root.querySelector<HTMLButtonElement>('button[aria-label="' + label + '"]')!.click();
      fixture.detectChanges();
    };
    c.toggleBefore('p1');
    click('Remove Albert Einstein from call');
    expect(c.host()).toBe('p2');
    expect(c.peopleCount()).toBe(4);
    expect(root.querySelector('.roster .self')?.textContent?.trim()).toBe('AC');
    root.querySelector<HTMLButtonElement>('.section-title .add')!.click();
    expect(document.activeElement?.classList.contains('available')).toBeTrue();
    click('Add Albert Einstein to call');
    click('Remove Marie Curie from call');
    await c.start();
    expect(sent.at(-1).members).toEqual(['p2', 'p3', 'p0']);
    expect(sent.at(-1).muted).toEqual([]);
    expect(JSON.stringify(sent)).not.toContain('Alex Chen');
    const state = {
      ...base,
      members: ['p0', 'p2', 'p3'],
      active: 'p3',
      lines: [{ id: 'p3', text: 'Hello' }],
    };
    handle({ type: 'state', revision: 0, state });
    expect(root.querySelectorAll('article').length).toBe(4);
    expect(root.querySelector('.moderator')?.textContent).toContain('You');
    c.pin('p3');
    c.focus.set('p3');
    c.toggleDrawer('people');
    fixture.detectChanges();
    click('Remove Richard Feynman from call');
    click('Remove Richard Feynman from call');
    expect(sent.filter((v) => v.action === 'remove').length).toBe(1);
    expect(sent.at(-1)).toEqual(jasmine.objectContaining({ action: 'remove', seq: 1, id: 'p3' }));
    handle({ type: 'state', revision: 0, state });
    expect(c.changing()).toBe(1);
    const removed = { ...state, active: '', members: ['p0', 'p2'] };
    handle({ type: 'state', revision: 1, state: removed });
    expect(c.pinned()).toBe('');
    expect(c.focus()).toBe('');
    expect(c.featured()).toBe('p0');
    expect(c.name('p3')).toBe('Richard Feynman');
    expect(root.querySelectorAll('article').length).toBe(3);
    c.search.set('Richard');
    fixture.detectChanges();
    click('Add Richard Feynman to call');
    expect(sent.at(-1)).toEqual(jasmine.objectContaining({ action: 'add', seq: 2, id: 'p3' }));
    handle({ type: 'state', revision: 2, state: { ...state, active: '' } });
    expect(c.peopleCount()).toBe(4);
    ws.onclose();
    await c.open();
    handle({ type: 'ready', seats, seconds: 0, canEditRoster: true });
    expect(c.search()).toBe('');
    await c.start();
    expect(sent.at(-1).members).toEqual(state.members);
    fixture.destroy();
  });
  it('selects the last remaining AI as host and lets the moderator replace it', async () => {
    const { c, fixture, sent } = await mount();
    const root = fixture.nativeElement as HTMLElement;
    const roster = root.querySelector<HTMLElement>('.roster')!;
    for (const p of seats.slice(0, -1)) {
      roster.querySelector<HTMLButtonElement>(`[aria-label="Remove ${p.name} from call"]`)!.click();
      fixture.detectChanges();
    }
    expect(c.host()).toBe('p3');
    expect(c.peopleCount()).toBe(2);
    expect(roster.querySelector('.remove')).toBeNull();
    expect(roster.textContent).toContain('Keep one AI in the call');
    expect(root.querySelector<HTMLButtonElement>('.setup-footer button')!.disabled).toBeFalse();
    roster.querySelector<HTMLButtonElement>('[aria-label="Add Marie Curie to call"]')!.click();
    fixture.detectChanges();
    roster
      .querySelector<HTMLButtonElement>('[aria-label="Remove Richard Feynman from call"]')!
      .click();
    await c.start();
    expect(sent.at(-1)).toEqual(jasmine.objectContaining({ host: 'p1', members: ['p1'] }));
    fixture.destroy();
  });
  it('keeps an opt-out and setup choices when the socket drops before the call starts', async () => {
    const { c, fixture, ws, handle } = await mount(1200);
    c.startMic = false;
    c.chooseHost('p1');
    c.changeMember('remove', seats[2]);
    c.toggleBefore('p3');
    ws.onclose();
    await c.open();
    handle({ type: 'ready', seats, seconds: 1200, suggested: 'p0', canEditRoster: true });
    expect(c.startMic).toBeFalse();
    expect(c.host()).toBe('p1');
    expect(c.memberIds()).toEqual(['p0', 'p1', 'p3']);
    expect(c.preMuted()).toEqual(['p3']);
    fixture.destroy();
  });
  it('starts the mic once on joining, allows muting, and stays off on resume and reconnect', async () => {
    spyOn(PanelPlayer.prototype, 'unlock').and.resolveTo({} as AudioContext);
    const connect = spyOn(RoomMicrophone.prototype, 'connect').and.resolveTo(true);
    const { c, fixture, sent, handle, ws } = await mount(600);
    const toggle = spyOn(c, 'toggleMic').and.callThrough();
    expect(c.startMic).toBeTrue();
    expect(c.host()).toBe('p0');
    await c.start();
    expect(sent.at(-1)).toEqual(
      jasmine.objectContaining({ type: 'start', host: 'p0', voice: true }),
    );
    expect(connect).not.toHaveBeenCalled();
    const state = { ...base, voice: true };
    handle({ type: 'state', revision: 0, state });
    await toggle.calls.mostRecent().returnValue;
    expect(connect).toHaveBeenCalledTimes(1);
    const epoch = sent.at(-1).epoch;
    expect(sent.at(-1)).toEqual({ type: 'mic', on: true, epoch });
    handle({ type: 'listening', epoch });
    expect(c.mic()).toBe('on');
    const root = fixture.nativeElement as HTMLElement;
    root.querySelector<HTMLButtonElement>('[aria-label="Mute yourself"]')!.click();
    expect(sent.at(-1)).toEqual({ type: 'mic', on: false });
    handle({ type: 'listening', epoch });
    handle({ type: 'state', revision: 0, state });
    expect(c.mic()).toBe('off');
    c.act('pause');
    handle({ type: 'state', revision: 1, state: { ...state, paused: true } });
    c.act('resume');
    handle({ type: 'state', revision: 2, state });
    ws.onclose();
    await c.open();
    handle({ type: 'ready', seats, seconds: 600 });
    expect(c.startMic).toBeFalse();
    await c.start();
    handle({ type: 'state', revision: 0, state: { ...state, paused: true } });
    expect(c.mic()).toBe('off');
    expect(connect).toHaveBeenCalledTimes(1);
    fixture.destroy();
  });
  it('cancels a pending microphone request and ignores late permission after pause', async () => {
    spyOn(PanelPlayer.prototype, 'unlock').and.resolveTo({} as AudioContext);
    let resolve!: (value: boolean) => void;
    const delayed = new Promise<boolean>((done) => (resolve = done));
    const connect = spyOn(RoomMicrophone.prototype, 'connect').and.returnValue(delayed);
    const { c, fixture, sent, handle } = await mount(600);
    const toggle = spyOn(c, 'toggleMic').and.callThrough();
    c.chooseHost('p0');
    await c.start();
    handle({ type: 'state', revision: 0, state: { ...base, voice: true } });
    await fixture.whenStable();
    expect(connect).toHaveBeenCalledTimes(1);
    c.act('pause');
    resolve(true);
    await toggle.calls.mostRecent().returnValue;
    expect(c.mic()).toBe('off');
    expect(sent.some((msg) => msg.type === 'mic' && msg.on)).toBeFalse();
    fixture.destroy();
  });
  it('honors joining muted and permits typing after microphone permission fails', async () => {
    spyOn(PanelPlayer.prototype, 'unlock').and.resolveTo({} as AudioContext);
    const connect = spyOn(RoomMicrophone.prototype, 'connect').and.rejectWith(new Error('Denied'));
    const { c, fixture, sent, handle } = await mount(1200);
    c.chooseHost('p0');
    c.startMic = false;
    await c.start();
    handle({ type: 'state', revision: 0, state: { ...base, voice: true } });
    expect(connect).not.toHaveBeenCalled();
    await c.toggleMic();
    expect(c.mic()).toBe('off');
    expect(c.status()).toContain('Microphone unavailable');
    c.draft = 'What do you think?';
    c.submit();
    expect(sent.at(-1).action).toBe('ask');
    fixture.destroy();
  });
  it('supports text-only and restores moderator control without a mic', async () => {
    const { c, fixture, sent, handle } = await mount();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector<HTMLButtonElement>('.setup-footer button')!.disabled).toBeFalse();
    expect(sent[0]).toEqual({ type: 'auth', board: 'demo', token: 'test-token' });
    c.chooseHost('p1');
    c.toggleBefore('p2');
    await c.start();
    expect(sent.at(-1)).toEqual(
      jasmine.objectContaining({ type: 'start', host: 'p1', voice: false, muted: ['p2'] }),
    );
    handle({
      type: 'state',
      revision: 0,
      state: { ...base, lines: [{ id: 'p1', text: 'Hello', written: true }] },
    });
    expect(c.drawer()).toBe('chat');
    c.draft = 'Marie, what do you think?';
    c.submit();
    expect(sent.at(-1)).toEqual(
      jasmine.objectContaining({ seq: 1, action: 'ask', text: 'Marie, what do you think?' }),
    );
    handle({ type: 'state', revision: 0, state: { ...base, active: 'p0' } });
    expect(c.active()).toBe('');
    handle({ type: 'state', revision: 1, state: { ...base, active: 'p1', turn: 2 } });
    expect(c.active()).toBe('p1');
    expect(c.mic()).toBe('off');
    c.act('pause');
    handle({ type: 'state', revision: 2, state: { ...base, paused: true } });
    c.draft = 'Wait';
    c.submit();
    expect(sent.at(-1).action).toBe('pause');
    c.act('resume');
    c.end();
    expect(sent.at(-1).type).toBe('end');
    expect(c.s()).toBeNull();
  });
  it('routes a spoken correction after a tap, without clearing a split name or replaying the interruption', async () => {
    const { c, sent, handle, fixture } = await mount();
    c.chooseHost('p0');
    await c.start();
    handle({ type: 'state', revision: 0, state: { ...base, voice: true, active: 'p0' } });
    c.mic.set('on');
    c.focus.set('p1');
    const say = (text: string, complete = true, epoch = 0) =>
      handle({ type: 'speech', epoch, text, complete });
    say('Richard', false);
    say('Richard.');
    say('Richard.');
    say('Do you agree with Marie?', false);
    say('Do you agree with Marie?');
    say('Benjamin', true, 50);
    expect(c.interim()).toBe('Richard. Do you agree with Marie?');
    expect(sent.filter((m) => m.action === 'stop').length).toBe(1);
    expect(sent.some((m) => m.action === 'ask')).toBeFalse();
    await new Promise((resolve) => setTimeout(resolve, 330));
    expect(sent.filter((m) => m.action === 'ask')).toEqual([
      jasmine.objectContaining({ seq: 2, id: '', text: 'Richard. Do you agree with Marie?' }),
    ]);
    expect(c.focus()).toBe('');
    expect(c.interim()).toBe('');
    fixture.destroy();
  });
  it('directs a single question from a portrait, then restores the group and preserves the discussion on reconnect', async () => {
    const { c, fixture, sent, ws, handle } = await mount();
    c.chooseHost('p0');
    await c.start();
    const lines = Array.from({ length: 32 }, (_, i) => ({
      id: i % 2 ? 'p3' : '',
      text: 'line ' + i,
    }));
    handle({ type: 'state', revision: 0, state: { ...base, lines } });
    const root = fixture.nativeElement as HTMLElement;
    root.querySelector<HTMLButtonElement>('button[aria-label="Ask Richard Feynman"]')!.click();
    expect(c.focus()).toBe('p3');
    c.draft = 'What about that example?';
    c.submit();
    expect(sent.at(-1)).toEqual(jasmine.objectContaining({ action: 'ask', id: 'p3' }));
    expect(c.focus()).toBe('');
    c.draft = 'Who else?';
    c.submit();
    expect(sent.at(-1)).toEqual(jasmine.objectContaining({ action: 'ask', id: '' }));
    ws.onclose();
    await c.open();
    handle({ type: 'ready', seats, seconds: 0, room: 'again' });
    await c.start();
    expect(sent.at(-1).resume.lines).toEqual(lines);
    fixture.destroy();
  });
  it('mutes one panelist, pins locally, discards old connection events and rejoins paused', async () => {
    const { c, sent, ws, handle, fixture } = await mount();
    c.chooseHost('p0');
    await c.start();
    handle({
      type: 'state',
      revision: 0,
      state: { ...base, lines: [{ id: 'p0', text: 'Hello' }] },
    });
    c.pin('p1');
    expect(c.featured()).toBe('p1');
    expect(sent.at(-1).type).toBe('start');
    c.act('mute', 'p2');
    expect(sent.at(-1).id).toBe('p2');
    handle({ type: 'state', revision: 1, state: { ...base, muted: ['p2'] } });
    ws.onclose();
    expect(c.phase()).toBe('disconnected');
    await c.open();
    ws.onmessage({ data: JSON.stringify({ type: 'state', revision: 50, state: base }) });
    expect(c.phase()).toBe('opening');
    handle({ type: 'ready', seats, seconds: 0, suggested: '', room: 'new-room' });
    await c.start();
    expect(sent.at(-1).resume.muted).toEqual(['p2']);
    handle({ type: 'state', revision: 0, state: { ...base, paused: true } });
    expect(c.s()?.paused).toBeTrue();
    fixture.destroy();
    expect(sent.at(-1).type).toBe('end');
  });
});

describe('Panel playback gate', () => {
  const packet = (turn: number, index = 0): Packet => ({
    type: 'audio',
    turn,
    index,
    pcm: 'AAAAAA==',
    part: 'Hi',
    marks: [[0, 2]],
  });
  async function player() {
    const sources: any[] = [],
      heard: number[] = [],
      failures: number[] = [];
    const clock = {
      state: 'running',
      currentTime: 0,
      sampleRate: 16000,
      destination: {},
      resume: async () => {},
      close: async () => {},
      createGain: () => ({ connect() {}, disconnect() {}, gain: { setTargetAtTime() {} } }),
      createBuffer: () => ({ duration: 0.25, getChannelData: () => new Float32Array(2) }),
      createBufferSource: () => {
        const source = {
          connect() {},
          disconnect() {},
          start() {},
          stop: jasmine.createSpy(),
          onended: null,
        };
        sources.push(source);
        return source;
      },
    };
    spyOn(window, 'AudioContext').and.returnValue(clock as unknown as AudioContext);
    const p = new PanelPlayer({
      change() {},
      heard: (n) => heard.push(n),
      failure: (n) => failures.push(n),
    });
    await p.unlock();
    return { p, sources, heard, failures };
  }
  it('requires final count plus natural completion, ignoring duplicates', async () => {
    const { p, sources, heard } = await player();
    p.packet(packet(1));
    p.packet(packet(1));
    p.packet(packet(1, 1));
    expect(sources.length).toBe(3);
    sources[1].onended();
    p.drain(1, 2);
    expect(heard).toEqual([]);
    sources[2].onended();
    expect(heard).toEqual([1]);
    p.close();
  });
  it('stops every scheduled source and ignores delayed ends after a new speaker', async () => {
    const { p, sources, heard, failures } = await player();
    p.packet(packet(1));
    p.packet(packet(1, 1));
    p.drain(1, 2);
    const late = sources[2].onended;
    p.stop();
    p.packet(packet(2));
    late();
    expect(sources[1].stop).toHaveBeenCalled();
    expect(sources[2].stop).toHaveBeenCalled();
    expect(heard).toEqual([]);
    p.packet(packet(2, 3));
    expect(failures).toEqual([2]);
    p.close();
  });
});
