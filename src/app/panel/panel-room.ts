import {
  Component,
  ElementRef,
  HostListener,
  InjectionToken,
  computed,
  inject,
  input,
  output,
  signal,
  viewChild,
  type AfterViewInit,
  type OnDestroy,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { NgTemplateOutlet } from '@angular/common';
import { getAuth } from 'firebase/auth';
import { getFirebaseApp } from '../firebase.client';
import {
  CONTENT_LANGUAGES,
  contentLanguageForLocale,
  type ContentLanguage,
} from '../../../functions/src/content-language';
import {
  allowed,
  PANEL_HISTORY,
  routeQuestion,
  type Action,
  type Command,
  type PanelEvent,
  type PanelMode,
  type Seat,
  type State,
} from '../../../functions/src/panel-model';
import { transferChoice, transferKey } from '../../../functions/src/talking-card-transfer-model';
import { PanelIcon } from './panel-icon';
import { PanelPlayer, RoomMicrophone } from './panel-audio';

export const PANEL_CONNECT = new InjectionToken('Panel connection', {
  providedIn: 'root',
  factory: () => async () => {
    const app = getFirebaseApp(),
      user = getAuth(app).currentUser;
    if (!user || user.isAnonymous) throw Error('Sign in to continue.');
    const project = app.options.messagingSenderId;
    if (!project || !/^\d+$/.test(project)) throw Error('Missing project number.');
    const token = await user.getIdToken();
    if (getAuth(app).currentUser?.uid !== user.uid) throw Error('Signed out.');
    return {
      token,
      ws: new WebSocket('wss://livingwiki-panel-' + project + '.us-central1.run.app/room'),
    };
  },
});
type Ready = Extract<PanelEvent, { type: 'ready' }>;
type Phase = 'opening' | 'setup' | 'joining' | 'running' | 'disconnected';

@Component({
  selector: 'app-panel-room',
  imports: [FormsModule, PanelIcon, NgTemplateOutlet],
  templateUrl: './panel-room.html',
  styleUrl: './panel-room.css',
})
export class PanelRoom implements AfterViewInit, OnDestroy {
  readonly boardId = input.required<string>();
  readonly title = input('Panel Conversation');
  readonly language = input('en');
  readonly moderatorName = input('');
  readonly moderatorPhoto = input('');
  readonly moderatorInitials = computed(() => this.initials(this.moderatorName().trim() || 'You'));
  readonly dismiss = output<void>();
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private readonly log = viewChild<ElementRef<HTMLElement>>('log');
  private readonly availableHeading = viewChild<ElementRef<HTMLElement>>('availableHeading');
  private readonly connect = inject(PANEL_CONNECT);
  readonly languages = CONTENT_LANGUAGES;
  readonly phase = signal<Phase>('opening');
  readonly info = signal<Ready | null>(null);
  readonly s = signal<State | null>(null);
  readonly memberIds = signal<string[]>([]);
  readonly seats = computed(() =>
    (this.info()?.seats || []).filter((p) => this.memberIds().includes(p.cardId)),
  );
  readonly peopleCount = computed(() => this.seats().length + 1);
  readonly changing = signal(0);
  readonly host = signal('');
  readonly preMuted = signal<string[]>([]);
  readonly mic = signal<'off' | 'opening' | 'on'>('off');
  readonly speaking = signal(false);
  readonly moderatorSpeaking = signal(false);
  readonly micStatus = computed(() => {
    if (!this.s()?.voice) return 'Text only';
    if (this.s()?.paused) return 'Paused';
    if (this.mic() === 'opening') return 'Connecting mic…';
    if (this.mic() === 'off') return 'Mic off';
    return this.moderatorSpeaking() ? 'Speaking' : 'Mic on';
  });
  readonly spoken = signal('');
  readonly interim = signal('');
  readonly status = signal('');
  readonly error = signal('');
  readonly time = signal(0);
  readonly pinned = signal('');
  readonly selected = signal('');
  readonly focus = signal('');
  readonly drawer = signal<'people' | 'chat' | ''>('');
  readonly captions = signal(true);
  readonly speakerView = signal(false);
  readonly search = signal('');
  readonly slow = signal(0);
  readonly active = computed(() => this.s()?.active || '');
  readonly featured = computed(() => {
    if (this.pinned()) return this.pinned();
    if (this.speakerView() && this.moderatorSpeaking()) return '';
    return (
      this.active() ||
      this.s()
        ?.lines.filter((l) => this.memberIds().includes(l.id))
        .at(-1)?.id ||
      this.s()?.host ||
      ''
    );
  });
  readonly filtered = computed(() =>
    (this.info()?.seats || []).filter((p) =>
      transferKey(p.name + ' ' + p.role).includes(transferKey(this.search())),
    ),
  );
  readonly included = computed(() =>
    this.filtered().filter((p) => this.memberIds().includes(p.cardId)),
  );
  readonly available = computed(() =>
    this.filtered().filter((p) => !this.memberIds().includes(p.cardId)),
  );
  readonly selectedPerson = computed(() => this.person(this.selected()));
  readonly canSpeak = allowed;
  readonly modes = [
    { id: 'open', label: 'Open discussion' },
    { id: 'invite', label: 'By invitation' },
    { id: 'round', label: 'Roundtable' },
  ] as const;
  topic = '';
  mode: PanelMode = 'open';
  lang: ContentLanguage = 'en';
  voice = true;
  startMic = false;
  draft = '';
  private ws?: WebSocket;
  private attempt = 0;
  private seq = 0;
  private fence = 0;
  private micEpoch = 0;
  private permission?: ReturnType<typeof setTimeout>;
  private micStop?: ReturnType<typeof setTimeout>;
  private keystroke = false;
  private stale?: ReturnType<typeof setTimeout>;
  private mutedTurn = 0;
  private clock?: ReturnType<typeof setTimeout>;
  private slowTimer?: ReturnType<typeof setTimeout>;
  private recovery?: ReturnType<typeof setTimeout>;
  private settle?: ReturnType<typeof setTimeout>;
  private speech = '';
  private lastVoice = 0;
  private speakerText = '';
  private speakerAt = 0;
  private interruptedTurn = 0;
  private lastChars = 0;
  private readonly player = new PanelPlayer({
    change: (playing, words, chars, turn) => {
      this.speaking.set(playing);
      this.spoken.set(words);
      if (playing) {
        // Compare suspected echo only with the audible tail. The buffered
        // script can already contain names the speaker hasn't said yet.
        this.speakerText = words.slice(-180);
        this.speakerAt = Date.now();
        if (chars !== this.lastChars) this.followDiscussion();
        this.slow.set(0);
        clearTimeout(this.slowTimer);
        if (chars && chars !== this.lastChars) {
          this.lastChars = chars;
          this.send({ type: 'cursor', turn, chars });
        }
      } else this.lastChars = 0;
    },
    heard: (turn) => this.send({ type: 'heard', turn }),
    failure: (turn) => {
      this.mutedTurn = turn;
      this.send({ type: 'silence', turn });
    },
  });
  private readonly microphone = new RoomMicrophone(
    (frame, loud, strong) => {
      if (this.mic() !== 'on' || this.ws?.readyState !== WebSocket.OPEN) return;
      if (this.ws.bufferedAmount > 128000) return this.micFailure();
      if (this.micStop) {
        this.ws.send(new Int16Array(frame.length));
        return;
      }
      this.ws.send(frame);
      if (loud) this.lastVoice = Date.now();
      this.moderatorSpeaking.set(loud);
      this.player.duck(loud);
      if (strong) this.interruptForSpeech();
    },
    () => this.micFailure(),
  );

  ngAfterViewInit() {
    this.dialog().nativeElement.showModal();
    this.lang = contentLanguageForLocale(this.language()) || 'en';
    void this.open();
  }
  ngOnDestroy() {
    this.shutdown();
  }
  @HostListener('document:visibilitychange') hidden() {
    if (document.hidden && this.phase() === 'running' && !this.s()?.paused) this.act('pause');
  }
  @HostListener('window:pagehide') away() {
    this.drop('Panel paused while away. Reconnect to continue.');
  }
  // Hold Space to speak without leaving a live mic. Do not intercept typing or button activation.
  hold(event: KeyboardEvent) {
    if (
      event.code !== 'Space' ||
      event.repeat ||
      this.phase() !== 'running' ||
      this.s()?.paused ||
      !this.s()?.voice ||
      (event.target as HTMLElement)?.closest('input,select,button,textarea,[contenteditable]')
    )
      return;
    event.preventDefault();
    if (this.mic() === 'off') {
      this.keystroke = true;
      this.floor();
    }
  }
  release(event: KeyboardEvent) {
    if (event.code !== 'Space' || !this.keystroke) return;
    this.keystroke = false;
    // Let VAD commit the tail. Frames after release are silence.
    this.micStop = setTimeout(() => this.off(), 1900);
  }
  person(id: string) {
    // Keep past speakers identifiable even after they leave this call.
    return this.info()?.seats.find((p) => p.cardId === id);
  }
  name(id: string) {
    return id ? this.person(id)?.name || 'Panelist' : 'You';
  }
  initials(name: string) {
    return name
      .split(/\s+/)
      .map((s) => s[0])
      .slice(0, 2)
      .join('')
      .toUpperCase();
  }
  duration(seconds: number) {
    return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
  }
  chooseHost(id: string) {
    if (!this.memberIds().includes(id)) return;
    this.host.set(id);
    this.preMuted.update((a) => a.filter((v) => v !== id));
  }
  private chooseDefaultHost(suggested = '') {
    const ids = this.memberIds();
    const unmuted = ids.filter((id) => !this.preMuted().includes(id));
    const host = unmuted.includes(suggested) ? suggested : unmuted[0] || ids[0];
    if (host) this.chooseHost(host);
    else this.host.set('');
  }
  changeMember(action: 'add' | 'remove', p: Seat) {
    const id = p.cardId;
    const ids = this.memberIds();
    if (
      !this.info()?.canEditRoster ||
      this.changing() ||
      !this.person(id) ||
      ids.includes(id) === (action === 'add') ||
      (action === 'remove' && ids.length === 1)
    )
      return;
    if (this.phase() === 'running') {
      this.changing.set(this.seq + 1);
      this.act(action, id);
      return;
    }
    if (this.phase() !== 'setup') return;
    if (action === 'add') {
      this.memberIds.set([...ids, id]);
    } else {
      const remaining = ids.filter((v) => v !== id);
      this.memberIds.set(remaining);
      this.preMuted.update((a) => a.filter((v) => v !== id));
      if (this.host() === id) this.chooseDefaultHost();
    }
  }
  toggleBefore(id: string) {
    this.preMuted.update((a) => (a.includes(id) ? a.filter((p) => p !== id) : [...a, id]));
  }
  showAvailable() {
    const heading = this.availableHeading()?.nativeElement;
    heading?.focus({ preventScroll: true });
    heading?.scrollIntoView({ block: 'start' });
  }
  private send(data: object) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(data));
  }
  async open() {
    const turn = ++this.attempt;
    this.accepted = 0;
    this.phase.set('opening');
    this.error.set('');
    this.status.set('');
    this.seq = this.fence = this.mutedTurn = this.interruptedTurn = 0;
    this.speakerText = '';
    this.clock = setTimeout(
      () => this.drop('The connection is taking too long. Please try again.'),
      20000,
    );
    try {
      const { token, ws } = await this.connect();
      if (turn !== this.attempt) {
        ws.close();
        return;
      }
      this.ws = ws;
      ws.onopen = () => {
        if (turn === this.attempt) this.send({ type: 'auth', token, board: this.boardId() });
      };
      ws.onmessage = (event) => {
        if (turn !== this.attempt) return;
        try {
          this.receive(JSON.parse(event.data));
        } catch {
          this.drop('The panel went out of sync. Reconnect to continue.');
        }
      };
      ws.onclose = () => {
        if (turn === this.attempt)
          this.drop('Connection lost. Rejoin paused without replaying audio.');
      };
      ws.onerror = () => {
        if (turn === this.attempt) this.drop('Couldn’t connect. Check your network and try again.');
      };
    } catch {
      if (turn === this.attempt) this.drop('Sign in and try opening the panel again.');
    }
  }
  private receive(e: PanelEvent) {
    switch (e.type) {
      case 'ready': {
        clearTimeout(this.clock);
        let old = this.s();
        const retrySetup = !old && !!this.info();
        this.info.set(e);
        if (old && old.lines.some((l) => l.id && !this.person(l.id))) {
          this.s.set(null);
          old = null;
        }
        const ids = e.seats.map((p) => p.cardId);
        const previous = (retrySetup ? this.memberIds() : old?.members)?.filter((id) =>
          ids.includes(id),
        );
        this.memberIds.set(e.canEditRoster && previous?.length ? previous : ids);
        this.changing.set(0);
        this.search.set('');
        this.pinned.set('');
        const muted = retrySetup ? this.preMuted() : old?.muted || [];
        this.preMuted.set(muted.filter((id) => this.memberIds().includes(id)));
        const previousHost = retrySetup ? this.host() : old?.host;
        if (previousHost && this.memberIds().includes(previousHost)) this.host.set(previousHost);
        else this.chooseDefaultHost(e.suggested);
        this.selected.set('');
        this.drawer.set('');
        this.focus.set('');
        this.voice = !!e.seconds && (retrySetup ? this.voice : (old?.voice ?? true));
        this.startMic = this.voice && !old && (!retrySetup || this.startMic);
        this.phase.set('setup');
        break;
      }
      case 'fatal':
        this.drop(e.message);
        break;
      case 'error':
        this.status.set(e.message);
        break;
      case 'state': {
        const s = e.state;
        if (e.revision < this.fence) return;
        clearTimeout(this.clock);
        clearTimeout(this.recovery);
        const prev = this.s();
        if (!s.active || this.player.active !== s.turn || s.paused || !allowed(s, s.active))
          this.player.stop();
        this.s.set(s);
        if (s.members) this.memberIds.set(s.members);
        if (this.changing() && e.revision >= this.changing()) this.changing.set(0);
        if (this.pinned() && !this.memberIds().includes(this.pinned())) this.pinned.set('');
        if (this.selected() && !this.memberIds().includes(this.selected())) this.selected.set('');
        if (this.phase() === 'joining') {
          this.phase.set('running');
          this.dialog().nativeElement.focus();
          if (this.startMic && s.voice && !s.paused && !document.hidden) void this.toggleMic();
        }
        if (s.paused || (this.focus() && !allowed(s, this.focus()))) this.focus.set('');
        if ((s.paused || !s.voice) && this.mic() !== 'off') this.off();
        if (s.turn !== prev?.turn || !s.active || !prev?.active) this.waitTime(!!s.active);
        if (s.choices.length || s.blocked || s.confirm || s.retry || s.read) this.drawer.set('');
        else if (
          this.drawer() !== 'people' &&
          (!s.voice || s.lines.at(-1)?.written) &&
          !s.paused &&
          s.lines.length &&
          s.lines.at(-1)?.id &&
          prev?.lines.at(-1)?.text !== s.lines.at(-1)?.text
        )
          this.drawer.set('chat');
        this.followDiscussion();
        if (!s.voice && prev?.voice) this.status.set('Voice time is over. Continue in text.');
        if (document.hidden && !s.paused) this.act('pause');
        if (!document.hidden && s.active && s.active !== prev?.active && !this.pinned()) {
          requestAnimationFrame(() => {
            const tile = this.dialog().nativeElement.querySelector<HTMLElement>('article.working');
            if (tile && this.speakerView()) tile.scrollIntoView({ block: 'nearest' });
          });
        }
        break;
      }
      case 'audio':
      case 'drain': {
        const s = this.s();
        if (
          !s?.voice ||
          this.fence > this.accepted ||
          s.paused ||
          !allowed(s, s.active) ||
          e.turn !== s.turn ||
          e.turn === this.mutedTurn
        )
          break;
        if (e.type === 'audio') this.player.packet(e);
        else this.player.drain(e.turn, e.count);
        break;
      }
      case 'time':
        this.time.set(e.seconds);
        break;
      case 'listening':
        if (this.micEpoch === e.epoch && this.mic() === 'opening') {
          clearTimeout(this.permission);
          this.mic.set('on');
        }
        break;
      case 'micError':
        this.micFailure(e.message);
        break;
      case 'speech':
        if (this.mic() === 'on' && this.micEpoch === e.epoch) this.transcribed(e.text, e.complete);
        break;
    }
    if (e.type === 'state') this.accepted = e.revision;
    if (this.phase() === 'running') {
      clearTimeout(this.stale);
      this.stale = setTimeout(
        () => this.drop('Network interrupted. Reconnect to continue.'),
        32000,
      );
    }
  }
  // Follow new words only while the moderator is near the latest reply.
  private followDiscussion() {
    const log = this.log()?.nativeElement;
    if (log && log.scrollHeight - log.clientHeight - log.scrollTop < 80)
      requestAnimationFrame(() => (log.scrollTop = log.scrollHeight));
  }
  private accepted = 0;
  waitTime(active = true) {
    clearTimeout(this.slowTimer);
    this.slow.set(0);
    if (active)
      this.slowTimer = setTimeout(() => {
        this.slow.set(3);
        this.slowTimer = setTimeout(() => this.slow.set(8), 5000);
      }, 3000);
  }
  async start() {
    if (!this.host() || this.phase() !== 'setup') return;
    this.phase.set('joining');
    this.status.set('');
    const current = this.attempt;
    this.clock = setTimeout(() => this.drop('Starting the room took too long. Try again.'), 24000);
    if (this.voice) {
      try {
        await this.player.unlock();
      } catch {
        this.voice = false;
        this.status.set('Sound is unavailable. Starting in text.');
      }
    }
    if (current !== this.attempt) return;
    const old = this.s();
    this.send({
      type: 'start',
      host: this.host(),
      topic: this.topic,
      mode: this.mode,
      language: this.lang,
      // A fresh host opens the call. Rejoining restores the full mute list
      // below while paused, including a host muted during the earlier call.
      muted: this.preMuted().filter((id) => id !== this.host()),
      members: this.memberIds(),
      voice: this.voice,
      resume: old
        ? {
            lines: old.lines.slice(-PANEL_HISTORY),
            muted: this.preMuted(),
            allMuted: old.allMuted,
            solo: old.solo,
          }
        : undefined,
    });
  }
  act(action: Action, id = '', text = '') {
    const s = this.s();
    if (this.phase() !== 'running' || !s) return;
    if (action === 'ask') {
      const route = routeQuestion(text, this.seats());
      if (route.kind === 'control') return this.actControl(route.command);
      // A spoken correction or a named question wins over an earlier tap.
      if (route.kind !== 'question' || route.ids.length || route.everyone || route.round) id = '';
    }
    if (action === 'pause' || action === 'text') this.off();
    if (action === 'resume' && s.voice) void this.player.unlock().catch(() => this.act('text'));
    if (action === 'mode') this.mode = text as PanelMode;
    if (
      action === 'ask' ||
      (action === 'stop' && text !== 'speech') ||
      action === 'pause' ||
      action === 'skip'
    )
      this.clearSpeech();
    if (action === 'ask' && s.voice && this.drawer() === 'chat') this.drawer.set('');
    const seq = ++this.seq;
    if (
      [
        'ask',
        'choose',
        'pause',
        'mode',
        'stop',
        'skip',
        'muteAll',
        'text',
        'retry',
        'read',
        'confirm',
      ].includes(action) ||
      ((action === 'mute' || action === 'remove') && this.active() === id) ||
      (action === 'solo' && this.active() !== id)
    ) {
      this.fence = seq;
      this.player.stop();
      this.waitTime(false);
    }
    this.send({ type: 'command', seq, action, id, text });
    this.selected.set('');
  }
  private actControl(cmd: Command): void {
    this.act(cmd.action, cmd.id, cmd.text);
  }
  // A second burst of speech can arrive before the server acknowledges
  // the first interruption. Keep already committed words through both.
  private interruptForSpeech() {
    const room = this.s();
    if (!room || (!room.active && !room.waiting) || this.interruptedTurn === room.turn) return;
    this.interruptedTurn = room.turn;
    this.act('stop', '', 'speech');
  }
  private transcribed(words: string, complete: boolean) {
    if (!words) return;
    const normalized = transferKey(words);
    if (
      normalized.length >= 5 &&
      Date.now() - this.speakerAt < 900 &&
      (' ' + transferKey(this.speakerText) + ' ').includes(' ' + normalized + ' ') &&
      !(
        complete &&
        transferChoice(words, this.seats()).length &&
        Date.now() - this.lastVoice < 1400
      )
    )
      return;
    clearTimeout(this.settle);
    this.interruptForSpeech();
    this.interim.set((this.speech + ' ' + words).trim());
    if (!complete) return;
    // Some committed events repeat the final phrase from the prior segment.
    if (this.speech && transferKey(this.speech) === normalized) this.interim.set(this.speech);
    this.speech = this.interim();
    const commit = () => {
      if (Date.now() - this.lastVoice < 240) {
        this.settle = setTimeout(commit, 220);
        return;
      }
      const line = this.speech;
      this.clearSpeech();
      if (this.micStop) this.off();
      if (line && !this.s()?.paused) this.act('ask', this.focus(), line);
      this.focus.set('');
    };
    this.settle = setTimeout(
      commit,
      /(?:\b(?:but|and|so|because|then)|[,，])$/i.test(words) || words.split(' ').length < 3
        ? 640
        : 200,
    );
  }
  private clearSpeech() {
    clearTimeout(this.settle);
    this.interim.set('');
    this.speech = '';
  }
  private off() {
    clearTimeout(this.permission);
    clearTimeout(this.micStop);
    this.micStop = undefined;
    this.keystroke = false;
    this.micEpoch++;
    this.clearSpeech();
    this.microphone.stop();
    this.moderatorSpeaking.set(false);
    this.player.duck(false);
    if (this.mic() !== 'off') this.send({ type: 'mic', on: false });
    this.mic.set('off');
  }
  private micFailure(message = 'Microphone unavailable. Check permissions or keep typing.') {
    this.off();
    this.status.set(message);
  }
  async toggleMic() {
    if (this.mic() !== 'off') {
      this.off();
      return;
    }
    if (!this.s()?.voice || this.s()?.paused) return;
    this.mic.set('opening');
    this.status.set('');
    const epoch = ++this.micEpoch;
    this.permission = setTimeout(() => {
      if (epoch === this.micEpoch && this.mic() === 'opening')
        this.micFailure(
          'The microphone took too long to connect. Check permissions, retry, or type instead.',
        );
    }, 15000);
    try {
      const audio = await this.player.unlock();
      if (
        epoch === this.micEpoch &&
        (await this.microphone.connect(audio)) &&
        epoch === this.micEpoch
      )
        this.send({ type: 'mic', on: true, epoch });
    } catch {
      if (epoch === this.micEpoch) this.micFailure();
    }
  }
  submit() {
    if (!this.draft.trim() || this.s()?.paused) return;
    this.act('ask', this.focus(), this.draft.trim());
    this.focus.set('');
    this.draft = '';
  }
  address(id: string) {
    this.selected.set('');
    if (this.s()?.active || this.s()?.waiting) this.act('stop');
    this.focus.set(id);
    if (id && this.mic() === 'on') {
      this.drawer.set('');
      return;
    }
    this.drawer.set('chat');
    requestAnimationFrame(() =>
      this.dialog().nativeElement.querySelector<HTMLInputElement>('.composer input')?.focus(),
    );
  }
  floor() {
    this.act('stop');
    if (this.s()?.voice && this.mic() === 'off') void this.toggleMic();
    else if (!this.s()?.voice) this.address('');
  }
  pin(id: string) {
    this.pinned.set(this.pinned() === id ? '' : id);
    this.speakerView.set(!!this.pinned());
    this.selected.set('');
  }
  toggleDrawer(name: 'people' | 'chat') {
    this.drawer.set(this.drawer() === name ? '' : name);
    this.search.set('');
    this.selected.set('');
  }
  private drop(message: string) {
    this.shutdown();
    this.error.set(message);
    this.phase.set('disconnected');
    this.recovery = setTimeout(() => {
      this.s.set(null);
      this.info.set(null);
      this.error.set('Recovery expired. Start a fresh panel.');
    }, 600000);
  }
  private shutdown() {
    this.attempt++;
    this.off();
    this.player.close();
    clearTimeout(this.clock);
    clearTimeout(this.recovery);
    clearTimeout(this.stale);
    this.waitTime(false);
    this.send({ type: 'end' });
    this.ws?.close();
    this.ws = undefined;
  }
  end() {
    this.shutdown();
    this.s.set(null);
    this.dialog().nativeElement.close();
    this.dismiss.emit();
  }
}
