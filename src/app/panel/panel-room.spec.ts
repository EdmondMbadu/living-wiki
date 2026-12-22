import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { PanelPlayer } from './panel-audio';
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
  async function mount() {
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
    fixture.detectChanges();
    await fixture.whenStable();
    const handle = (msg: object) => {
      ws.onmessage({ data: JSON.stringify(msg) });
      fixture.detectChanges();
    };
    ws.onopen();
    handle({ type: 'ready', seats, seconds: 0, suggested: '', room: 'demo-room' });
    const c = fixture.componentInstance;
    return { c, fixture, sent, ws, handle };
  }
  it('requires a host, supports text-only and restores moderator control without a mic', async () => {
    const { c, fixture, sent, handle } = await mount();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector<HTMLButtonElement>('.setup-footer button')!.disabled).toBeTrue();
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
