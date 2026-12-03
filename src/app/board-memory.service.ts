import { isPlatformBrowser } from '@angular/common';
import { inject, Injectable, PLATFORM_ID } from '@angular/core';
import { getAuth } from 'firebase/auth';
import { httpsCallable } from 'firebase/functions';
import { getFirebaseApp, getFirebaseFunctions } from './firebase.client';
import { statedName, type BoardMemoryView } from '../../functions/src/board-memory-model';

export type MemoryTarget = { boardId: string; cardId: string };
const GUEST_KEY = 'livingwiki:board-memory-credential';

@Injectable({ providedIn: 'root' })
export class BoardMemoryService {
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private volatileToken = '';
  private readonly handoffs = new Map<string, { cardId: string; at: number; turns: Array<{ role: 'user'|'assistant'; text: string }>; nameTurn?: string }>();
  private handoffKey(boardId: string): string { return `${this.identity()}:${this.guestToken() || ''}:${boardId}`; }
  rememberHandoff(target: MemoryTarget, turns: Array<{ role: 'user'|'agent'; text: string }>): void {
    if (!target.boardId || !turns.some(t => t.role === 'user')) return;
    this.handoffs.set(this.handoffKey(target.boardId), { cardId: target.cardId, at: Date.now(), nameTurn: [...turns].reverse().find(t => t.role === 'user' && statedName(t.text))?.text.slice(0,180), turns: turns.slice(-4).map(t => ({ role: t.role === 'agent' ? 'assistant' : 'user', text: t.text.slice(0, 180) })) });
    if (this.handoffs.size > 12) this.handoffs.delete(this.handoffs.keys().next().value!);
  }
  handoff(target: MemoryTarget): unknown {
    const recent = this.handoffs.get(this.handoffKey(target.boardId));
    return recent && Date.now()-recent.at < 30*60_000 ? { cardId: recent.cardId, turns: recent.turns, nameTurn: recent.nameTurn } : undefined;
  }
  clearHandoff(boardId: string): void { this.handoffs.delete(this.handoffKey(boardId)); }
  private identity(): string {
    try { const user = getAuth(getFirebaseApp()).currentUser; return user && !user.isAnonymous ? user.uid : 'guest'; } catch { return 'guest'; }
  }
  guestToken(): string | undefined {
    if (!this.browser || this.identity() !== 'guest') return undefined;
    try { return localStorage.getItem(GUEST_KEY) || this.volatileToken || undefined; }
    catch { return this.volatileToken || undefined; }
  }
  accept(view?: BoardMemoryView | null): BoardMemoryView | null {
    if (!view) return null;
    if (view.guestToken && this.identity() === 'guest') {
      this.volatileToken = view.guestToken;
      try { localStorage.setItem(GUEST_KEY, view.guestToken); } catch { /* Tab-local memory still works. */ }
    }
    return view;
  }
  async load(target: MemoryTarget, signedIn: boolean): Promise<BoardMemoryView | null> {
    // First-time guests receive their credential in the existing conversation request.
    // No bootstrap request is added before their first call.
    if (!target.boardId || !target.cardId || (!signedIn && !this.guestToken())) return null;
    try { return this.accept(await this.call('getBoardConversationMemory', target)); } catch { return null; }
  }
  async manage(target: MemoryTarget, action: 'forget'|'enabled'|'name'|'remove', values: Record<string, unknown> = {}): Promise<BoardMemoryView> {
    return this.accept(await this.call('manageBoardConversationMemory', { ...target, action, ...values }))!;
  }
  finish(target: MemoryTarget, sessionId: string): void {
    if (!this.browser || !target.boardId || !target.cardId || !sessionId) return;
    void this.call('finishBoardConversationMemory', { ...target, sessionId }).catch(() => undefined);
  }
  private async call(name: string, data: Record<string, unknown>): Promise<BoardMemoryView> {
    if (!this.browser) throw new Error('Memory is unavailable.');
    const response = await httpsCallable<Record<string, unknown>, BoardMemoryView>(getFirebaseFunctions(), name)({ ...data, memoryGuestToken: this.guestToken() });
    return response.data;
  }
}
