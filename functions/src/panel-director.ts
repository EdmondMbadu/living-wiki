import {
  allowed,
  asksAnother,
  inPanel,
  PANEL_HISTORY,
  panelMode,
  rankSpeakers,
  routeQuestion,
  type Action,
  type Command,
  type Intent,
  type Line,
  type Seat,
  type Setup,
  type State,
} from './panel-model';
import { transferChoice, transferKey, transferText } from './talking-card-transfer-model';

export type Job = {
  turn: number;
  seat: Seat;
  intent: Intent;
  signal: AbortSignal;
  question: string;
  reason: string;
  context: Line[];
  alternatives: Seat[];
  voice: boolean;
  read: string;
};
export type Proposal = { id: string; reason: string; confidence: number };
type Call = { id: string; intent: Intent; reason?: string; read?: string };
type Pending = { action?: Action; question: string; only: boolean };
type Hooks = {
  publish(s: State): void;
  generate(job: Job): void;
  now?: () => number;
  gap?: number;
};

// One per authenticated connection. All state transitions are synchronous.
// Async work has to present the current grant before it can publish anything.
export class PanelDirector {
  readonly s: State & { members: string[] };
  private grant?: AbortController;
  private queue: Call[] = [];
  private current?: Call;
  private pending?: Pending;
  private add?: Proposal;
  private draft = '';
  private delivered = 0;
  private closed = false;
  private watchdog?: ReturnType<typeof setTimeout>;
  private gap?: ReturnType<typeof setTimeout>;
  private deadline?: ReturnType<typeof setTimeout>;
  private invited: string[] = [];
  private question = '';
  private address?: { id: string; until: number; only: boolean };
  private until = 0;
  private offers = 0;
  private retry?: Call;
  private replay?: Call;
  private now: () => number;

  constructor(
    readonly seats: Seat[],
    setup: Setup,
    private hooks: Hooks,
    auto = true,
  ) {
    this.now = hooks.now || Date.now;
    const members = seats.filter((p) => inPanel(setup, p.cardId)).map((p) => p.cardId);
    if (seats.length < 2 || !members.includes(setup.host) || setup.muted.includes(setup.host))
      throw Error('Choose an available host.');
    this.s = {
      ...setup,
      members,
      muted: members.filter((id) => setup.muted.includes(id)),
      solo: '',
      allMuted: false,
      lines: [],
      notice: '',
      active: '',
      turn: 0,
      paused: false,
      waiting: false,
      next: [],
      choices: [],
      blocked: '',
      confirm: 0,
      retry: '',
      read: '',
      auto,
    };
  }
  start(resume?: Partial<State>) {
    if (resume) {
      this.s.paused = true;
      this.s.allMuted = !!resume.allMuted;
      this.s.solo = resume.solo && inPanel(this.s, resume.solo) ? resume.solo : '';
      this.s.muted = this.s.members.filter((id) => resume.muted?.includes(id));
      this.s.lines = (resume.lines || [])
        .slice(-PANEL_HISTORY)
        .filter((l) => l && (l.id === '' || this.person(l.id)))
        .map((l) => ({
          id: l.id,
          text: transferText(l.text, 1200),
          ...(!l.id && this.person(l.to) ? { to: l.to } : {}),
          partial: !!l.partial,
          written: !!l.written,
        }));
      this.question = this.s.lines.filter((l) => !l.id).at(-1)?.text || '';
      this.publish('Reconnected and paused. Resume when ready.');
    } else this.begin({ id: this.s.host, intent: 'welcome' });
  }
  private person(id?: string) {
    return this.seats.find((p) => p.cardId === id);
  }
  private participants() {
    return this.seats.filter((p) => inPanel(this.s, p.cardId));
  }
  private eligible() {
    return this.seats.filter((p) => allowed(this.s, p.cardId));
  }
  private publish(note = '') {
    this.s.next = this.queue.map((q) => q.id);
    this.s.notice = note;
    if (!this.closed) this.hooks.publish(this.s);
  }
  private line(line: Line) {
    this.s.lines = [...this.s.lines.slice(1 - PANEL_HISTORY), line];
  }
  private forgetPrompt() {
    this.s.choices = [];
    this.s.blocked = '';
    this.s.confirm = 0;
    this.pending = undefined;
    this.retry = this.replay = undefined;
    this.s.retry = this.s.read = '';
  }
  private finishTurn() {
    clearTimeout(this.watchdog);
    this.grant?.abort();
    this.grant = undefined;
    this.current = undefined;
    this.draft = '';
    this.delivered = 0;
    this.add = undefined;
    this.s.active = '';
  }
  private cut(keepQueue = false) {
    if (this.current && this.delivered && !this.current.read) {
      this.line({
        id: this.current.id,
        text: this.draft.slice(0, this.delivered).trimEnd(),
        partial: true,
      });
    }
    this.finishTurn();
    clearTimeout(this.gap);
    this.s.waiting = false;
    if (!keepQueue) {
      this.queue = [];
      this.offers = 0;
      this.until = 0;
      this.invited = [];
      clearTimeout(this.deadline);
    }
  }
  close() {
    this.closed = true;
    this.cut();
  }
  valid(turn: number) {
    return (
      !this.closed &&
      !this.s.paused &&
      turn === this.s.turn &&
      !!this.current &&
      allowed(this.s, this.s.active)
    );
  }
  private begin(call: Call) {
    const seat = this.person(call.id);
    if (!seat || this.closed || this.current || this.s.paused) return;
    if (!allowed(this.s, call.id)) return this.block(call.id);
    this.forgetPrompt();
    this.current = call;
    this.s.waiting = false;
    this.s.active = call.id;
    this.invited.push(call.id);
    this.grant = new AbortController();
    const turn = ++this.s.turn;
    this.watchdog = setTimeout(() => this.fail(turn), 45000);
    this.publish();
    this.hooks.generate({
      turn,
      seat,
      question: this.question,
      intent: call.intent,
      reason: call.reason || '',
      signal: this.grant.signal,
      context: this.s.lines.slice(),
      voice: this.s.voice && seat.voice !== false,
      alternatives:
        this.offers && this.s.auto
          ? this.eligible().filter((p) => !this.invited.includes(p.cardId))
          : [],
      read: call.read || '',
    });
  }
  answer(turn: number, text: string, proposal?: Proposal) {
    if (!this.valid(turn)) return;
    this.draft = text;
    this.add = proposal;
  }
  cursor(turn: number, chars: number) {
    if (this.valid(turn) && Number.isInteger(chars))
      this.delivered = Math.max(this.delivered, Math.min(chars, this.draft.length));
  }
  fail(turn: number, note = 'That reply didn’t arrive. Try again or choose another speaker.') {
    if (!this.valid(turn)) return;
    const prior = this.current!;
    this.cut();
    this.retry = prior;
    this.s.retry = prior.id;
    this.publish(note);
  }
  done(turn: number, delivery: 'spoken' | 'written' | 'failed') {
    if (!this.valid(turn) || !this.draft) return;
    const call = this.current!,
      suggestion = this.add;
    if (delivery === 'failed' && this.delivered > 0) {
      this.cut();
      this.publish('Audio stopped. Ask to continue from the last words you heard.');
      return;
    }
    this.address = undefined;
    if (!call.read) this.line({ id: call.id, text: this.draft, written: delivery !== 'spoken' });
    if (delivery === 'failed') {
      this.replay = { ...call, read: this.draft };
      this.s.read = call.id;
      this.cut();
      this.publish('Voice unavailable. The reply is here in text.');
      return;
    }
    this.finishTurn();
    if (
      !this.queue.length &&
      this.offers &&
      this.s.auto &&
      (!this.until || this.now() < this.until)
    ) {
      const ranked = rankSpeakers(
        [this.question, this.s.topic, this.s.lines.at(-1)?.text].join(' '),
        this.eligible(),
        this.s.lines,
        this.s.host,
        this.invited,
      );
      const proposed = ranked.find((p) => p.id === suggestion?.id);
      const useful =
        proposed &&
        suggestion &&
        suggestion.reason.trim().length >= 8 &&
        suggestion.confidence >= 0.72 &&
        suggestion.confidence <= 1 &&
        (proposed.score >= 0.7 || suggestion.confidence >= 0.9);
      const next = useful ? proposed : this.until ? ranked[0] : null;
      --this.offers;
      if (next)
        this.queue.push({
          id: next.id,
          intent: this.until ? 'round' : 'addition',
          reason: useful ? suggestion!.reason : '',
        });
    }
    this.advance();
  }
  private advance() {
    this.queue = this.queue.filter((q) => allowed(this.s, q.id));
    if (!this.queue.length || (this.until && this.now() >= this.until)) {
      this.cut();
      this.publish();
      return;
    }
    this.s.waiting = true;
    this.publish();
    this.gap = setTimeout(() => {
      if (this.s.paused || this.closed || !this.s.waiting) return;
      const next = this.queue.shift();
      if (next) this.begin(next);
      else {
        this.s.waiting = false;
        this.publish();
      }
    }, this.hooks.gap ?? 700);
  }
  private prompt(choices: string[], question: string, action?: Action, only = false) {
    this.pending = { question, action, only };
    this.s.choices = choices;
    this.publish(choices.length ? 'Who did you mean?' : 'Choose who should answer.');
  }
  private block(id: string) {
    this.cut();
    this.address = undefined;
    this.s.blocked = id;
    this.publish(this.person(id)!.name + ' is muted. No one else will answer.');
  }
  private schedule(order: string[], only: boolean, round: boolean, everyone = false) {
    this.cut();
    this.forgetPrompt();
    const blocked = order.find((id) => !allowed(this.s, id));
    if (blocked) return this.block(blocked);
    if (!order.length) return this.publish('Everyone is muted. Unmute a panelist to continue.');
    if (everyone && order.length > 64 - this.s.turn) {
      this.publish(
        'This group is larger than the remaining reply limit. Choose a smaller group or begin a new room.',
      );
      return;
    }
    if (everyone && order.length > 4) {
      this.s.confirm = order.length;
      return this.publish(
        'One thought each, about ' +
          Math.ceil((order.length * 15) / 60) +
          ' min. Start the full round?',
      );
    }
    if (!only && order.length === 1 && this.s.auto && (this.s.mode !== 'invite' || round)) {
      this.offers = round ? 3 : 1;
      if (round) {
        this.until = this.now() + 90000;
        this.deadline = setTimeout(() => {
          this.cut();
          this.publish('Round finished. Your turn.');
        }, 90000);
      }
    }
    this.queue = order.slice(1).map((id) => ({ id, intent: 'round' }));
    this.begin({ id: order[0], intent: round || everyone ? 'round' : 'answer' });
  }
  private ask(raw: string, id = ''): void {
    const text = transferText(raw, 1200);
    if (!text && !id) return;
    const participants = this.participants();
    const last = this.s.lines.filter((l) => inPanel(this.s, l.id)).at(-1)?.id;
    // Speech recognition can commit "Richard" before the actual question.
    // Hold that address for one continuation, only until a reply is heard.
    const held =
      this.address && this.now() < this.address.until && !this.delivered && !this.s.lines.at(-1)?.id
        ? this.address
        : undefined;
    if (!id && this.pending) {
      const matches = transferChoice(
        text,
        participants.filter((p) => this.s.choices.includes(p.cardId)),
      );
      if (matches.length === 1) return this.command({ action: 'choose', id: matches[0].cardId });
      if (/^(?:yes|ok|okay|sure|please|go ahead|that one)$/.test(transferKey(text)))
        return this.publish('Please say a name or pick a panelist.');
    }
    const result = id ? null : routeQuestion(text, participants, held?.id || last);
    this.address = undefined;
    if (result?.kind === 'control') return this.command(result.command);
    const another = asksAnother(text);
    if (result?.kind === 'question' && !result.round && !result.everyone && !another) {
      if (
        held &&
        !result.ids.length &&
        !/\b(?:everyone|everybody|panel|all of you)\b/.test(transferKey(text))
      ) {
        result.ids = [held.id];
        result.only ||= held.only;
      } else if (
        result.ids.length === 1 &&
        transferChoice(text, participants).some((p) => p.cardId === result.ids[0])
      ) {
        this.address = { id: result.ids[0], until: this.now() + 6500, only: result.only };
      }
    }
    this.cut();
    this.forgetPrompt();
    if (result?.kind === 'clarify' && result.action)
      return this.prompt(result.choices, text, result.action);
    if (text) {
      const to =
        id || (result?.kind === 'question' && result.ids.length === 1 ? result.ids[0] : '');
      this.line({ id: '', text, ...(to ? { to } : {}) });
      this.question = text;
    }
    if (id) return this.schedule([id], false, false);
    if (!result) return;
    if (result.kind === 'clarify')
      return this.prompt(
        result.choices,
        text,
        undefined,
        /^(?:only|just) /.test(transferKey(text)),
      );
    if (result.kind === 'unknown') {
      if (/^(?:mute|unmute|solo|make|change host to) /.test(transferKey(text))) {
        this.publish('I couldn’t identify that panelist. Try the full name or choose People.');
        return;
      }
      return this.prompt(
        participants.map((p) => p.cardId),
        text,
      );
    }
    if (result.everyone)
      return this.schedule(
        this.eligible().map((p) => p.cardId),
        true,
        false,
        true,
      );
    if (result.ids.length) return this.schedule(result.ids, result.only, result.round);
    const options = this.eligible();
    if (this.s.mode === 'invite' && !result.round)
      return this.prompt(
        options.map((p) => p.cardId),
        text,
      );
    const ranked = rankSpeakers(
      another
        ? [text, this.s.topic, ...this.s.lines.slice(-4, -1).map((l) => l.text)].join(' ')
        : text,
      options,
      this.s.lines,
      this.s.host,
      another && last ? [last] : [],
    );
    if (another && !ranked.length) return this.publish('No other panelist can speak right now.');
    const first =
      ranked.find((r) => r.matches)?.id ||
      (!another && options.find((p) => p.cardId === this.s.host)?.cardId) ||
      ranked[0]?.id;
    this.schedule(first ? [first] : [], false, result.round || this.s.mode === 'round');
  }
  private changeMembership(action: 'add' | 'remove', id: string) {
    const s = this.s;
    if (!id || !this.person(id) || inPanel(s, id) === (action === 'add')) return;
    if (action === 'remove' && s.members.length === 1)
      return this.publish('Keep at least one AI panelist in the call.');

    // Invalidate prompts tied to the previous roster, but keep delivered lines
    // and their original speaker identities in the history.
    if (s.confirm || this.pending || s.blocked === id || s.retry === id || s.read === id) {
      this.forgetPrompt();
      s.notice = '';
    }
    if (action === 'add') {
      s.members = [...s.members, id];
    } else {
      s.members = s.members.filter((v) => v !== id);
      s.muted = s.muted.filter((v) => v !== id);
      if (s.solo === id) s.solo = '';
      if (s.host === id) s.host = s.members.find((v) => allowed(s, v)) || s.members[0];
      if (this.address?.id === id) this.address = undefined;
      this.queue = this.queue.filter((q) => q.id !== id);
      if (s.active === id) {
        this.cut(true);
        return this.advance();
      }
      if (s.waiting && !this.queue.length) this.cut();
    }
    this.publish(s.notice);
  }
  command({ action, id = '', text = '' }: Command): void {
    if (this.closed) return;
    if (action === 'add' || action === 'remove') return this.changeMembership(action, id);
    if (this.s.paused && action !== 'resume' && action !== 'text') return;
    if (id && !inPanel(this.s, id)) return;
    if (action !== 'ask' && !(action === 'stop' && text === 'speech')) this.address = undefined;
    switch (action) {
      case 'ask':
        return this.ask(text, id);
      case 'next':
        if (!id || !allowed(this.s, id)) return this.publish('Choose an unmuted participant.');
        if (!this.current && !this.s.waiting) return this.schedule([id], true, false);
        this.offers = 0;
        this.queue = [{ id, intent: 'answer' }, ...this.queue.filter((q) => q.id !== id)];
        this.publish();
        return;
      case 'choose': {
        if (!id || !this.pending || !this.s.choices.includes(id)) return;
        const pending = this.pending;
        this.forgetPrompt();
        if (pending.action) return this.command({ action: pending.action, id });
        this.question = pending.question;
        const line = this.s.lines.at(-1);
        if (line && !line.id && line.text === pending.question)
          this.s.lines = [...this.s.lines.slice(0, -1), { ...line, to: id }];
        return this.schedule([id], pending.only, false);
      }
      case 'confirm':
        if (this.s.confirm)
          this.schedule(
            this.eligible().map((p) => p.cardId),
            true,
            false,
          );
        return;
      case 'retry':
      case 'read': {
        const item = action === 'read' ? this.replay : this.retry || this.current;
        if (item) {
          this.cut();
          this.begin(item);
        }
        return;
      }
      case 'pause':
        this.s.paused = true;
        this.cut();
        this.forgetPrompt();
        break;
      case 'resume':
        this.s.paused = false;
        break;
      case 'text':
        this.s.voice = false;
        this.cut();
        this.forgetPrompt();
        break;
      case 'stop':
        this.cut();
        this.forgetPrompt();
        break;
      case 'skip':
        if (this.s.waiting) this.queue.shift();
        this.cut(true);
        this.forgetPrompt();
        this.advance();
        return;
      case 'mode':
        this.s.mode = panelMode(text);
        this.cut();
        this.forgetPrompt();
        break;
      case 'host':
        if (!allowed(this.s, id)) return this.publish('Unmute the new host first.');
        this.s.host = id;
        break;
      case 'muteAll':
        this.s.allMuted = true;
        this.cut();
        this.forgetPrompt();
        break;
      case 'unmuteAll':
        if (!this.s.allMuted) {
          this.s.solo = '';
          this.s.muted = [];
        }
        this.s.allMuted = false;
        break;
      case 'clearSolo':
        this.s.solo = '';
        break;
      case 'mute':
      case 'unmute':
      case 'solo': {
        if (!id) return;
        if (action === 'mute') {
          if (!this.s.muted.includes(id)) this.s.muted = [...this.s.muted, id];
        } else {
          if (action === 'solo') {
            this.s.solo = id;
            this.s.allMuted = false;
          } else if (this.s.allMuted || (this.s.solo && this.s.solo !== id)) {
            this.s.muted = this.participants()
              .filter((p) => !allowed(this.s, p.cardId))
              .map((p) => p.cardId);
            this.s.allMuted = false;
            this.s.solo = '';
          }
          this.s.muted = this.s.muted.filter((v) => v !== id);
          if (action === 'unmute' && this.s.blocked === id && text === 'ask')
            return this.schedule([id], true, false);
        }
        if (this.s.active && !allowed(this.s, this.s.active)) this.cut();
        this.queue = this.queue.filter((q) => allowed(this.s, q.id));
        if (this.s.waiting && !this.queue.length) this.cut();
        if (this.s.blocked && allowed(this.s, this.s.blocked)) this.s.blocked = '';
        break;
      }
      default:
        return;
    }
    this.publish();
  }
}
