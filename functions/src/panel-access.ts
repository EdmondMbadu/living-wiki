import { voiceGrantValid } from './voice-sample';
import { createHash, randomUUID } from 'node:crypto';
import type { DocumentData } from 'firebase-admin/firestore';
import { sessionSoul } from './board-soul-runtime';
import { db } from './firebase';
import { isLinkReadableVisibility } from './board-visibility';
import { panelAliases, panelSeats, validPanelId, type Seat } from './panel-model';
import { transferText } from './talking-card-transfer-model';
import {
  reserveBoardVoice,
  settleVoiceCreditSession,
  voiceCreditsBoardHost,
} from './voice-credits';
import catalog from './stack-narrator-voices.json';

export class PanelError extends Error {}
export const ROOM_SECONDS = 1200;
const unavailable = () =>
  new PanelError('This panel changed or is no longer available. Reopen the board.');
const digest = (s: string) => createHash('sha256').update(s).digest('hex');
export type Actor = { uid: string; claim?: boolean };
export type BoardData = { owner: string; visibility: string; seats: Seat[]; suggested: string };

export function boardData(b: DocumentData | undefined, uid: string, visitors: boolean): BoardData {
  if (
    !uid ||
    !b ||
    !b.owner_user_id ||
    b.team_id ||
    b.teamId ||
    b.teamDraft ||
    b.team_draft ||
    b.deleted ||
    b.archived ||
    (b.owner_user_id !== uid && (!visitors || !isLinkReadableVisibility(b.visibility)))
  )
    throw unavailable();
  const seats = panelSeats(b.cards);
  if (seats.length < 2) throw new PanelError('At least two eligible talking cards are needed.');
  if (seats.length > 100) throw new PanelError('Panels support up to 100 different talking cards.');
  return {
    owner: b.owner_user_id,
    visibility: b.visibility || 'private',
    seats,
    suggested: b.mastermind?.enabled ? b.mastermind.hostCardId || '' : '',
  };
}
export function permittedAvatar(atlas: DocumentData | undefined, owner: string) {
  return (
    !!atlas &&
    !atlas.deleted &&
    !atlas.disabled &&
    !atlas.team_id &&
    !atlas.teamId &&
    !!atlas.user_id &&
    (atlas.user_id === owner || atlas.is_public === true)
  );
}
function voiceKey(integration?: DocumentData) {
  if (!voiceGrantValid(integration)) return '';
  const v = integration?.speech_voice;
  if (!v || v.source === 'default')
    return catalog.find((c) => c.id === 'warm-storyteller')!.providerVoiceId;
  if (!['personal', 'catalog', 'designed'].includes(v.source) || !validPanelId(v.provider_voice_id))
    return '';
  return v.provider_voice_id as string;
}
export async function verifiedVoice(integration?: DocumentData) {
  const voice = integration?.speech_voice;
  const key = voiceKey(integration);
  if (!key || voice?.source !== 'personal') return key;
  const owner = voice.personal_voice_owner_id,
    id = voice.personal_voice_id;
  if (!validPanelId(owner) || !validPanelId(id)) return '';
  const saved = (await db.doc('user_narrator_voices/' + owner + '/voices/' + id).get()).data();
  return saved?.owner_user_id === owner &&
    saved?.status === 'ready' &&
    saved?.provider_voice_id === key
    ? key
    : '';
}
export async function participants(board: BoardData) {
  const speakers = board.seats;
  const snapshots = await db.getAll(
    ...speakers.flatMap((p) => [
      db.doc('atlases/' + p.atlasId),
      db.doc('atlas_integrations/' + p.atlasId),
    ]),
    {
      fieldMask: [
        'user_id',
        'is_public',
        'deleted',
        'disabled',
        'team_id',
        'teamId',
        'chat_guide',
        'name',
        'logo_url',
        'speech_voice',
        'licensed_voice',
      ],
    },
  );
  return speakers.flatMap((p, i): Seat[] => {
    const atlas = snapshots[2 * i].data();
    if (!atlas || !permittedAvatar(atlas, board.owner)) return [];
    const saved = snapshots[2 * i + 1].data();
    const name = transferText(atlas.chat_guide?.name || atlas.name, 100) || p.name;
    // Expose presentation fields, never private instructions or provider identifiers.
    return [
      {
        ...p,
        name,
        aliases: panelAliases(name, [...new Set([...p.aliases, p.name])]),
        role: p.role || transferText(atlas.chat_guide?.label, 140),
        image: p.image || transferText(atlas.logo_url, 2048),
        voice: !!voiceKey(saved),
      },
    ];
  });
}

export class Allowance {
  readonly room = randomUUID();
  private lease;
  private ticket = '';
  private started = 0;
  private seconds = 0;
  private ended = false;
  private acquired = false;
  private closing?: Promise<void>;
  private readonly boardRef;
  private activeAvatar?: () => void;
  private readonly visitors: boolean;
  private layout = '';
  private voiceAllowed = true;
  auto = true;
  board!: BoardData;
  private openedBoard?: FirebaseFirestore.DocumentSnapshot;
  soul = '';
  seats: Seat[] = [];
  constructor(
    readonly actor: Actor,
    readonly boardId: string,
    visitors = process.env.PANEL_VISITORS === 'true',
  ) {
    if (!validPanelId(boardId)) throw unavailable();
    this.boardRef = db.doc('boards/' + boardId);
    this.lease = db.doc('panel_leases/' + digest(actor.uid));
    this.visitors = visitors;
  }
  private inspect(b?: DocumentData) {
    const current = boardData(b, this.actor.uid, this.visitors);
    const signature = digest(JSON.stringify(current));
    if (this.layout && signature !== this.layout) throw unavailable();
    this.layout = signature;
    return current;
  }
  watch(stop: () => void) {
    const board = this.boardRef.onSnapshot((s) => {
      try {
        this.inspect(s.data());
      } catch {
        stop();
      }
    }, stop);
    const lease = this.lease.onSnapshot((s) => {
      if (s.get('room') !== this.room) stop();
    }, stop);
    const policy = db.doc('panel_settings/rollout').onSnapshot((s) => {
      if (
        s.get('enabled') === false ||
        (this.actor.uid !== this.board.owner && s.get('visitors') === false) ||
        (s.get('voice') === false && this.seconds) ||
        (s.get('automatic') === false && this.auto)
      )
        stop();
    }, stop);
    return () => {
      board();
      lease();
      policy();
      this.activeAvatar?.();
    };
  }
  private reserve(seat: Seat, quote: boolean) {
    if (!isLinkReadableVisibility(this.board.visibility)) return Promise.resolve(null);
    return reserveBoardVoice({
      ...this.actor,
      boardId: this.boardId,
      cardId: seat.cardId,
      atlasId: seat.atlasId,
      expectedHost: voiceCreditsBoardHost({ owner_user_id: this.board.owner })!,
      paid: false,
      upstream: '',
      providerUserId: this.room,
      agentId: 'panel',
      quote,
      panel: true,
    });
  }
  async open() {
    const [snap, policy] = await Promise.all([
      this.boardRef.get(),
      db.doc('panel_settings/rollout').get(),
    ]);
    this.board = this.inspect(snap.data());
    this.openedBoard = snap;
    if (
      policy.get('enabled') === false ||
      (this.actor.uid !== this.board.owner && policy.get('visitors') === false)
    )
      throw unavailable();
    this.auto = policy.get('automatic') !== false;
    this.voiceAllowed = !!process.env.ELEVENLABS_API_KEY && policy.get('voice') !== false;
    const day = new Date().toISOString().slice(0, 10);
    await db.runTransaction(async (tx) => {
      const visits = db.doc('panel_usage/' + day + '-' + digest(this.actor.uid));
      const count = Number((await tx.get(visits)).get('opens') || 0);
      if (count >= 100) throw new PanelError('Daily panel limit reached. Try again tomorrow.');
      tx.set(visits, { opens: count + 1 }, { merge: true });
    });
    this.seats = await participants(this.board);
    if (this.seats.length < 2) throw unavailable();
    let seconds = 0,
      metered = false,
      info = '';
    if (this.voiceAllowed) {
      try {
        const quote = await this.reserve(this.seats[0], true);
        metered = !!quote;
        seconds = quote?.seconds ?? ROOM_SECONDS;
      } catch {
        info = 'Voice time is unavailable. You can still start in text.';
      }
    } else info = 'Voice is offline. You can still start in text.';
    const suggested = this.seats.find((p) => p.cardId === this.board.suggested)?.cardId || '';
    return { seats: this.seats, room: this.room, suggested, seconds, metered, info };
  }
  private async check(enter = false, answer = false) {
    const day = new Date().toISOString().slice(0, 10);
    await db.runTransaction(async (tx) => {
      const [lock, snap] = await Promise.all([tx.get(this.lease), tx.get(this.boardRef)]);
      this.inspect(snap.data());
      const now = Date.now();
      if (this.ended) throw unavailable();
      if (enter && lock.get('until') > now)
        throw new PanelError('You have an active panel. End it first or reconnect in 35 seconds.');
      if (!enter && (lock.get('room') !== this.room || lock.get('until') < now))
        throw unavailable();
      const usage = db.doc('panel_usage/' + day + '-' + digest(this.actor.uid));
      if (enter || answer) {
        const key = enter ? 'starts' : 'turns';
        const count = Number((await tx.get(usage)).get(key) || 0);
        if (count >= (enter ? 20 : 160))
          throw new PanelError('Daily panel limit reached. Try again tomorrow.');
        tx.set(usage, { [key]: count + 1 }, { merge: true });
      }
      tx.set(this.lease, { room: this.room, until: now + 35000 });
    });
  }
  async start(voice: boolean, quoted: { seconds: number; metered: boolean }) {
    if (voice && (!this.voiceAllowed || !quoted.seconds)) throw unavailable();
    const [, guidance] = await Promise.all([
      this.check(true),
      this.openedBoard ? sessionSoul(this.openedBoard) : '',
    ]);
    this.soul = guidance;
    this.openedBoard = undefined;
    this.acquired = true;
    try {
      if (voice) {
        // A fixed placement keeps one shared visitor window across host changes.
        const credit = await this.reserve(this.seats[0], false);
        this.ticket = credit && 'panelTicket' in credit ? credit.panelTicket || '' : '';
        this.started = Date.now();
        this.seconds = Math.min(quoted.seconds, credit?.seconds ?? ROOM_SECONDS);
        if (credit && !quoted.metered) throw unavailable();
      }
      if (this.ended) throw unavailable();
      return this.seconds;
    } catch (e) {
      await this.release();
      throw e;
    }
  }
  left() {
    return this.seconds
      ? Math.max(0, this.seconds - Math.floor((Date.now() - this.started) / 1000))
      : 0;
  }
  async heartbeat() {
    await this.check();
    const ticket = this.ticket;
    if (ticket) {
      const ref = db.doc('voice_credit_sessions/' + ticket);
      await db.runTransaction(async (tx) => {
        const s = await tx.get(ref);
        if (ticket !== this.ticket) return;
        if (s.get('state') !== 'panel' || s.get('disabledAt')) throw unavailable();
        tx.update(ref, {
          panelSeconds: this.seconds - this.left(),
          reconcileAt: Date.now() + 45000,
        });
      });
    }
  }
  monitor(seat: Seat, signal: AbortSignal, stop: () => void) {
    this.activeAvatar?.();
    if (signal.aborted) return;
    const unsubscribe = db.doc('atlases/' + seat.atlasId).onSnapshot(
      (s) => {
        if (!signal.aborted && !permittedAvatar(s.data(), this.board.owner)) stop();
      },
      () => {
        if (!signal.aborted) stop();
      },
    );
    this.activeAvatar = unsubscribe;
    signal.addEventListener('abort', unsubscribe, { once: true });
  }
  async verify(seat: Seat) {
    const [, atlas, voice] = await Promise.all([
      this.check(false, true),
      db.doc('atlases/' + seat.atlasId).get(),
      db.doc('atlas_integrations/' + seat.atlasId).get(),
    ]);
    if (!permittedAvatar(atlas.data(), this.board.owner)) throw unavailable();
    return { atlas: atlas.data()!, voice: voice.data() };
  }
  async settle(interrupted = false) {
    const ticket = this.ticket;
    this.seconds = 0;
    this.ticket = '';
    if (ticket)
      await settleVoiceCreditSession(
        ticket,
        (Date.now() - this.started) / 1000,
        this.started,
        interrupted,
      );
  }
  private async release() {
    await this.settle(true).catch(() => {});
    if (!this.acquired) return;
    this.acquired = false;
    await db.runTransaction(async (tx) => {
      if ((await tx.get(this.lease)).get('room') === this.room) tx.delete(this.lease);
    });
  }
  close(interrupted = false) {
    this.ended = true;
    this.activeAvatar?.();
    return (this.closing ??= this.settle(interrupted)
      .catch(() => {})
      .then(() => this.release()));
  }
}
