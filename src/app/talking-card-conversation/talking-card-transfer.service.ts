import { Injectable, inject } from '@angular/core';
import { httpsCallable } from 'firebase/functions';
import { AuthService } from '../auth.service';
import { getFirebaseFunctions } from '../firebase.client';
import type { BoardTranslationLanguage } from '../boards/board-translation';
import type {
  EventItineraryDraft,
  EventPreferences,
} from '../../../functions/src/event-guide-model';
import {
  cleanHandoff,
  type PreviousGuide,
  type TalkingCardPeer,
  type TalkingCardHandoff,
  type TalkingCardTransferProposal,
  type TransferTurn,
} from '../../../functions/src/talking-card-transfer-model';
export type TransferState = {
  handoffTurns?: TransferTurn[];
  messages: Array<TransferTurn & { id: string }>;
  transcript: TransferTurn[];
  voiceSessions: string[];
  textSessions: string[];
  threadId: string | null;
  eventDraft?: EventItineraryDraft | null;
  preferences?: EventPreferences;
  eventConsent?: boolean;
};
export type TransferArrival = {
  sourceCardId: string;
  sourceName: string;
  mode: 'voice' | 'text';
  language: BoardTranslationLanguage;
  handoff: TalkingCardHandoff | null;
  restore?: TransferState;
};
@Injectable({ providedIn: 'root' })
export class TalkingCardTransferService {
  private readonly auth = inject(AuthService);
  private owner = '';
  private board = '';
  private at = 0;
  private pending: { target: string; arrival: TransferArrival } | null = null;
  private priorGuides: PreviousGuide[] = [];
  private readonly states = new Map<string, TransferState>();
  private segments: Array<{ cardId: string; name: string; turns: TransferTurn[] }> = [];
  private readonly declined = new Set<string>();
  private readonly checkpoints = new Map<string, TransferTurn>();
  private identity() {
    return this.auth.user?.()?.uid || 'guest';
  }
  private valid(board: string) {
    return (
      this.owner === this.identity() && this.board === board && Date.now() - this.at < 30 * 60_000
    );
  }
  receive(board: string, card: string): TransferArrival | null {
    if (this.valid(board) && this.pending?.target === card) {
      const a = this.pending.arrival;
      this.pending = null;
      this.at = Date.now();
      return a;
    }
    this.clear();
    this.owner = this.identity();
    this.board = board;
    this.at = Date.now();
    return null;
  }
  cancel() {
    this.pending = null;
  }
  clear() {
    this.pending = null;
    this.owner = this.board = '';
    this.priorGuides = [];
    this.states.clear();
    this.segments = [];
    this.declined.clear();
    this.checkpoints.clear();
    this.at = 0;
  }
  async directory(boardId: string, cardId: string): Promise<TalkingCardPeer[]> {
    return (await this.call<{ peers: TalkingCardPeer[] }>({ action: 'directory', boardId, cardId }))
      .peers;
  }
  async route(
    boardId: string,
    cardId: string,
    question: string,
  ): Promise<TalkingCardTransferProposal> {
    const result = await this.call<TalkingCardTransferProposal>({
      action: 'route',
      boardId,
      cardId,
      question,
    });
    return { ...result, peers: result.peers.filter((p) => !this.declined.has(p.cardId)) };
  }
  decline(peers: TalkingCardPeer[]) {
    peers.forEach((p) => this.declined.add(p.cardId));
  }
  async prepare(boardId: string, cardId: string, targetCardId: string) {
    return this.call<{ peer: TalkingCardPeer; source: TalkingCardPeer; privateSource: boolean }>({
      action: 'prepare',
      boardId,
      cardId,
      targetCardId,
    });
  }
  stage(
    board: string,
    from: string,
    to: TalkingCardPeer,
    sourceName: string,
    mode: 'voice' | 'text',
    language: BoardTranslationLanguage,
    state: TransferState,
    question: string,
    privateSource = false,
  ) {
    if (this.owner && (this.owner !== this.identity() || this.board !== board)) {
      this.clear();
      return;
    }
    if (!this.valid(board)) {
      this.clear();
      this.owner = this.identity();
      this.board = board;
    }
    this.at = Date.now();
    if (!privateSource) {
      this.states.set(from, state);
      const turns = this.newTurns(from, state.transcript);
      if (turns.length) this.segments.push({ cardId: from, name: sourceName, turns });
      const last = state.transcript.at(-1);
      if (last) this.checkpoints.set(from, last);
      this.segments = this.segments.slice(-20);
    }
    const handoff = privateSource || to.kind === 'alter-ego' ? null : cleanHandoff({
      sourceCardId: from, targetCardId: to.cardId, sourceName, question,
      turns: state.handoffTurns ?? state.messages,
      previous: this.priorGuides,
    });
    // Retain only short, attributed public segments across successive switches.
    this.priorGuides = handoff ? [...(handoff.previous ?? []), ...(handoff.turns.some(t => t.role === 'user')
      ? [{cardId: from, name: sourceName, turns: handoff.turns}] : [])].slice(-2) : [];
    this.pending = {
      target: to.cardId,
      arrival: {
        sourceCardId: from,
        sourceName,
        mode,
        language,
        restore: to.kind === 'alter-ego' ? undefined : this.states.get(to.cardId),
        handoff,
      },
    };
  }
  earlier(board: string) {
    return this.valid(board) ? this.segments : [];
  }
  recap(board: string, card: string, name: string, current: TransferTurn[]): TransferTurn[] {
    if (!this.valid(board) || !this.segments.length) return current;
    // Each segment contains only new turns since the last departure from that card.
    return [
      ...this.segments.flatMap((s) =>
        s.turns.map((t) => ({ ...t, text: t.role === 'agent' ? `[${s.name}] ${t.text}` : t.text })),
      ),
      ...this.newTurns(card, current).map((t) => ({
        ...t,
        text: t.role === 'agent' ? `[${name}] ${t.text}` : t.text,
      })),
    ].slice(-80);
  }
  private newTurns(card: string, turns: TransferTurn[]): TransferTurn[] {
    const checkpoint = this.checkpoints.get(card);
    const index = checkpoint ? turns.lastIndexOf(checkpoint) : -1;
    return turns.slice(index + 1);
  }
  private async call<T>(data: Record<string, unknown>): Promise<T> {
    return (
      await httpsCallable<Record<string, unknown>, T>(
        getFirebaseFunctions(),
        'talkingCardTransfer',
        // Never leave a muted call waiting on the SDK's long default timeout.
        { timeout: data['action'] === 'route' ? 4_500 : 10_000 },
      )(data)
    ).data;
  }
}
