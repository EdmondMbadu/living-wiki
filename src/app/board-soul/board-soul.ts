import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { BoardSoulEditor } from './board-soul-editor';
import { BoardSoulStore, type SoulTarget } from './board-soul-api';
import type { SoulResponse } from '../../../functions/src/board-soul-model';

@Component({
  selector: 'app-board-soul',
  imports: [BoardSoulEditor],
  templateUrl: './board-soul.html',
  styleUrl: './board-soul.css',
})
export class BoardSoul {
  readonly target = input.required<SoulTarget>();
  readonly settings = input(false);
  readonly store = inject(BoardSoulStore);
  readonly entry = computed(() => this.store.get(this.target()));
  readonly current = computed(() => this.entry()?.value?.current);
  readonly open = signal(false);
  readonly notice = signal('');
  private readonly key = computed(() => this.store.key(this.target()));
  constructor() {
    effect((onCleanup) => {
      this.key();
      untracked(() => {
        this.open.set(false);
        this.notice.set('');
        onCleanup(this.store.attach(this.target()));
      });
    });
    effect((onCleanup) => {
      if (!this.notice()) return;
      const id = setTimeout(() => this.notice.set(''), 2800);
      onCleanup(() => clearTimeout(id));
    });
  }
  saved(value: SoulResponse) {
    this.store.update(this.target(), value);
    this.open.set(false);
    this.notice.set(value.current ? 'Saved' : 'Removed');
  }
}
