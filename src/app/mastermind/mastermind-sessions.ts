import { Injectable, inject, signal } from '@angular/core';
import { AuthService } from '../auth.service';
import type { ReviewCredential } from '../../../functions/src/mastermind-model';

/** Same tab, board and participant only. Never put the key or file in a public card. */
@Injectable({ providedIn: 'root' })
export class MastermindSessions {
  private readonly auth = inject(AuthService);
  private readonly current = signal(new Map<string, ReviewCredential | null>());

  private key(boardId: string) {
    return `livingwiki:mastermind:${boardId}:${this.auth.uid() || 'guest'}`;
  }

  get(boardId: string): ReviewCredential | null {
    const key = this.key(boardId);
    const cached = this.current().get(key);
    if (cached !== undefined) return cached;
    try {
      const value = JSON.parse(sessionStorage.getItem(key) || 'null');
      if (value?.sessionId && value.key && value.version) return value;
    } catch {
      /* Storage is optional. */
    }
    return null;
  }

  set(boardId: string, value: ReviewCredential | null) {
    const key = this.key(boardId);
    this.current.update((map) => new Map(map).set(key, value));
    try {
      if (value) sessionStorage.setItem(key, JSON.stringify(value));
      else sessionStorage.removeItem(key);
    } catch {
      /* Keep the in-memory copy if storage is unavailable. */
    }
  }
}
