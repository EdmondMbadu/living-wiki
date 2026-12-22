import { inject, Injectable, InjectionToken, signal } from '@angular/core';
import { httpsCallable } from 'firebase/functions';
import { getFirebaseFunctions } from '../firebase.client';
import type { SoulMember, SoulResponse } from '../../../functions/src/board-soul-model';

export const SOUL_API = new InjectionToken('Board SOUL', {
  providedIn: 'root',
  factory: () => (payload: Record<string, unknown>) =>
    httpsCallable<Record<string, unknown>, SoulResponse>(getFirebaseFunctions(), 'boardSoul', {
      timeout: payload['action'] === 'draft' ? 35000 : 15000,
    })(payload).then((r) => r.data),
});

export type SoulTarget = { id: string; owner: string; title: string; people: SoulMember[] };

// The settings and board shortcuts share one request and update together.
// Scope this to the board page and never put owner text in persistent board caches.
@Injectable()
export class BoardSoulStore {
  private api = inject(SOUL_API);
  private readonly entries = signal(new Map<string, { value?: SoulResponse; failed?: boolean }>());
  private readonly users = new Map<string, number>();

  key(target: SoulTarget) {
    return JSON.stringify([target.owner, target.id]);
  }
  get(target: SoulTarget) {
    return this.entries().get(this.key(target));
  }
  attach(target: SoulTarget) {
    const key = this.key(target);
    this.users.set(key, (this.users.get(key) || 0) + 1);
    if (!this.get(target)) void this.load(target);
    return () => {
      const remaining = (this.users.get(key) || 1) - 1;
      if (remaining) this.users.set(key, remaining);
      else {
        this.users.delete(key);
        this.entries.update((entries) => {
          const next = new Map(entries);
          next.delete(key);
          return next;
        });
      }
    };
  }
  update(target: SoulTarget, value: SoulResponse) {
    this.entries.update((entries) => new Map(entries).set(this.key(target), { value }));
  }
  async load(target: SoulTarget) {
    const key = this.key(target);
    const token = {};
    this.entries.update((entries) => new Map(entries).set(key, token));
    try {
      const value = await this.api({ action: 'read', boardId: target.id });
      if (this.get(target) === token) this.update(target, value);
    } catch {
      if (this.get(target) === token)
        this.entries.update((entries) => new Map(entries).set(key, { failed: true }));
    }
  }
}
