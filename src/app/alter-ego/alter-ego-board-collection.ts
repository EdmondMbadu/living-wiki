import {
  Component,
  OnDestroy,
  PLATFORM_ID,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { ActivatedRoute } from '@angular/router';
import { AlterEgoBoardService, type AlterEgoBoardCard } from './alter-ego-board.service';
import { AlterEgoBoardCardComponent } from './alter-ego-board-card';
import { CardProgress } from '../card-progress/card-progress';
@Component({
  selector: 'app-alter-ego-board-collection',
  imports: [AlterEgoBoardCardComponent, CardProgress],
  template: `@for (card of visible(); track card.id) {
      <app-alter-ego-board-card
        [card]="card"
        [boardId]="boardId()"
        [canEdit]="canEdit()"
        (removed)="removed($event)"
        (accessLost)="lostAccess()"
      />
    }
    @if (loading() && !cards().length) {
      <div class="collection-status">
        <app-card-progress
          label="Checking for character cards…"
          detail="Loading this board’s generated souvenirs."
        />
      </div>
    }
    @if (error()) {
      <div class="collection-status" role="alert">
        <p>{{ error() }}</p>
        <button type="button" [disabled]="loading()" (click)="refresh()">
          Retry character cards
        </button>
      </div>
    }
    @if (cursor()) {
      <div class="collection-status">
        <button type="button" [disabled]="loading()" (click)="more()">
          {{ loading() ? 'Loading more…' : 'Load more character cards' }}
        </button>
        @if (search()) {
          <p>Search includes loaded character cards. Load more to search older souvenirs.</p>
        }
      </div>
    }`,
  styles: [
    `
      :host {
        display: contents;
      }
      .collection-status {
        grid-column: 1/-1;
        padding: 16px;
        text-align: center;
        color: var(--text, #182c32);
      }
      button {
        font: inherit;
        padding: 12px 20px;
        border-radius: 14px;
        border: 1px solid #cdd8cc;
        background: var(--surface, #fff);
        color: inherit;
        cursor: pointer;
      }
      button:disabled {
        opacity: 0.6;
      }
      p {
        font-size: 13px;
      }
    `,
  ],
})
export class AlterEgoBoardCollection implements OnDestroy {
  boardId = input.required<string>();
  canEdit = input(false);
  search = input('');
  changed = output<{ boardId: string; total: number; visible: number }>();
  private api = inject(AlterEgoBoardService);
  private route = inject(ActivatedRoute);
  private browser = isPlatformBrowser(inject(PLATFORM_ID));
  cards = signal<AlterEgoBoardCard[]>([]);
  total = signal(0);
  cursor = signal<string | null>(null);
  loading = signal(false);
  error = signal('');
  visible = computed(() => {
    const q = this.search().trim().toLowerCase();
    return this.cards().filter(
      (c) =>
        !q ||
        [
          c.title,
          c.hostName,
          c.profile.name,
          c.profile.nickname,
          c.profile.description,
          'alter ego',
        ]
          .join(' ')
          .toLowerCase()
          .includes(q),
    );
  });
  private generation = 0;
  private timer?: ReturnType<typeof setTimeout>;
  private destroyed = false;
  private pageCount = 1;
  constructor() {
    effect(() => {
      const board = this.boardId();
      untracked(() => {
        ++this.generation;
        clearTimeout(this.timer);
        this.cards.set([]);
        this.total.set(0);
        this.cursor.set(null);
        this.loading.set(false);
        this.error.set('');
        this.pageCount = 1;
        if (this.browser && board) void this.refresh();
      });
    });
    effect(() =>
      this.changed.emit({
        boardId: this.boardId(),
        total: this.total(),
        visible: this.visible().length,
      }),
    );
  }
  async refresh() {
    if (this.loading() || this.destroyed) return;
    clearTimeout(this.timer);
    this.loading.set(true);
    this.error.set('');
    const run = this.generation,
      boardId = this.boardId();
    try {
      let cursor: string | null = null;
      let result: AlterEgoBoardCard[] = [];
      let total = 0;
      for (let page = 0; page < this.pageCount; page++) {
        const r = await this.api.list(boardId, cursor);
        result.push(...r.cards);
        total = r.total;
        cursor = r.cursor;
        if (!cursor) break;
      }
      const linked = this.route.snapshot.queryParamMap.get('generated');
      if (linked && !result.some((c) => c.id === linked)) {
        try {
          const card = await this.api.detail(boardId, linked);
          result = [...result, card];
        } catch {
          /* Removed or inaccessible direct links reveal nothing. */
        }
      }
      if (this.destroyed || run !== this.generation) return;
      this.cards.set(result);
      this.total.set(total);
      this.cursor.set(cursor);
      this.error.set('');
    } catch (e) {
      if (!this.destroyed && run === this.generation) {
        if ((e as { code?: string })?.code === 'functions/permission-denied') {
          this.cards.set([]);
          this.total.set(0);
        }
        this.error.set('Character cards could not be loaded. Your board is still available.');
      }
    } finally {
      if (!this.destroyed && run === this.generation) {
        this.loading.set(false);
        this.timer = setTimeout(() => {
          if (document.visibilityState === 'visible') void this.refresh();
          else this.schedule();
        }, 30000);
      }
    }
  }
  private schedule() {
    if (this.destroyed) return;
    this.timer = setTimeout(() => {
      if (document.visibilityState === 'visible') void this.refresh();
      else this.schedule();
    }, 30000);
  }
  async more() {
    if (!this.cursor() || this.loading()) return;
    this.pageCount++;
    await this.refresh();
  }
  removed(id: string) {
    this.cards.update((cards) => cards.filter((c) => c.id !== id));
    this.total.update((n) => Math.max(0, n - 1));
    void this.refresh();
  }
  lostAccess() {
    ++this.generation;
    clearTimeout(this.timer);
    this.cards.set([]);
    this.total.set(0);
    this.loading.set(false);
    this.error.set('Access to these character cards has changed. Refresh the board.');
  }
  ngOnDestroy() {
    this.destroyed = true;
    ++this.generation;
    clearTimeout(this.timer);
  }
}
