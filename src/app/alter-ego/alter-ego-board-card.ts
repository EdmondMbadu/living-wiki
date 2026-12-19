import { AlterEgoFaces } from './alter-ego-faces';
import { AlterEgoShare, type AlterEgoShareImages } from './alter-ego-share';
import {
  Component,
  ElementRef,
  AfterViewInit,
  OnDestroy,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { AlterEgoBoardService, type AlterEgoBoardCard } from './alter-ego-board.service';
import { ActivatedRoute } from '@angular/router';
import { CardProgress } from '../card-progress/card-progress';
@Component({
  selector: 'app-alter-ego-board-card',
  imports: [CardProgress, AlterEgoShare, AlterEgoFaces],
  template: `<article
      class="souvenir"
      [id]="'souvenir-' + card().id"
      [attr.aria-label]="card().profile.name + ' — ' + card().profile.nickname"
    >
      <header>
        <span
          ><span class="material-symbols-outlined" aria-hidden="true">theater_comedy</span> Alter
          Ego</span
        >
        @if (canEdit()) {
          <button type="button" aria-label="Delete Alter Ego card" (click)="confirming.set(true)">
            <span class="material-symbols-outlined" aria-hidden="true">delete</span>
          </button>
        }
      </header>
      @if (images(); as sides) {
        <button
          class="flip"
          type="button"
          [class.is-back]="back()"
          [attr.aria-label]="back() ? 'Show card front' : 'Show card back'"
          [attr.aria-pressed]="back()"
          (click)="back.update(toggle)"
        >
          <span class="faces"
            ><img
              class="front"
              [src]="sides.front"
              [alt]="'Fictional portrait of ' + card().profile.name"
              [attr.aria-hidden]="back()" /><img
              class="back"
              [src]="sides.back"
              alt="Fictional character stats and signature moves"
              [attr.aria-hidden]="!back()"
          /></span>
        </button>
      } @else {
        <div class="placeholder">
          @if (error()) {
            <p role="alert">{{ error() }}</p>
            <button type="button" (click)="load()">Retry image</button>
          } @else {
            <app-card-progress
              label="Loading character card…"
              detail="Preparing the front and back."
            />
          }
        </div>
      }
      <footer>
        <span
          ><strong>{{ card().profile.name }}</strong
          ><small>“{{ card().profile.nickname }}”</small></span
        ><button
          type="button"
          class="flip-control"
          [disabled]="!images()"
          (click)="back.update(toggle)"
        >
          <span class="material-symbols-outlined" aria-hidden="true">autorenew</span> Flip</button
        ><button
          type="button"
          [disabled]="!images()"
          (click)="open()"
          aria-label="Open full character card"
        >
          <span class="material-symbols-outlined" aria-hidden="true">open_in_full</span>
        </button>
        <app-alter-ego-share
          [loadImages]="shareImages"
          [title]="card().profile.name + ' — ' + card().profile.nickname"
          [disabled]="!images()"
        />
      </footer>
      @if (confirming()) {
        <div class="confirm" role="alert">
          <p>Remove this character card from the board?</p>
          <button type="button" [disabled]="removing()" (click)="remove()">
            {{ removing() ? 'Removing…' : 'Delete card' }}</button
          ><button type="button" [disabled]="removing()" (click)="confirming.set(false)">
            Keep card
          </button>
          @if (deleteError()) {
            <p>{{ deleteError() }}</p>
          }
        </div>
      }
    </article>
    @if (expanded()) {
      <div
        class="viewer"
        role="dialog"
        aria-modal="true"
        aria-label="Alter Ego character card"
        (keydown.escape)="expanded.set(false)"
      >
        <section>
          <button
            type="button"
            class="close"
            aria-label="Close character card"
            (click)="expanded.set(false)"
          >
            ×
          </button>
          <h2>{{ card().profile.name }} — {{ card().profile.nickname }}</h2>
          <p>{{ card().profile.description }}</p>
          @if (fullLoading()) {
            <app-card-progress label="Loading full-size images…" />
          }
          @if (fullError()) {
            <p role="alert">{{ fullError() }}</p>
            <button type="button" (click)="open()">Retry full-size images</button>
          }
          <app-alter-ego-share
            [images]="fullImages()"
            [loadImages]="shareImages"
            [title]="card().profile.name + ' — ' + card().profile.nickname"
          />
          <app-alter-ego-faces [images]="fullImages() || images()!" />
          @if (fullImages(); as full) {
            <div class="full-sides">
              <a [href]="full.front" download="alter-ego-front.png">Download front</a
              ><a [href]="full.back" download="alter-ego-back.png">Download back</a>
            </div>
          }
          <p class="hint">AI-created fictional entertainment · LivingWiki</p>
        </section>
      </div>
    } `,
  styles: [
    `
      :host {
        display: block;
        min-width: 0;
      }
      .souvenir {
        position: relative;
        display: flex;
        flex-direction: column;
        height: 100%;
        border-radius: var(--card-radius, 1.15rem);
        background: var(--card-paper, var(--surface));
        box-shadow: 0 0 0 1px var(--line), var(--card-shadow, 0 8px 26px #182c320b);
        overflow: hidden;
        color: var(--card-ink, var(--text));
      }
      header,
      footer {
        display: flex;
        justify-content: space-between;
        align-items: center;
        padding: 12px 16px;
        gap: 8px;
      }
      header {
        color: var(--card-green, var(--text));
        font-size: .88rem;
        font-weight: 550;
      }
      header > span {
        display: flex;
        align-items: center;
        gap: 6px;
      }
      button,
      a {
        font: inherit;
      }
      header button,
      footer button {
        border: 0;
        background: transparent;
        color: inherit;
        cursor: pointer;
        padding: 8px;
        border-radius: 50%;
      }
      button:focus-visible,
      a:focus-visible {
        outline: 3px solid #439c6b;
        outline-offset: 3px;
      }
      button:disabled {
        opacity: 0.55;
        cursor: wait;
      }
      .flip {
        display: block;
        border: 0;
        padding: 12px;
        flex: 1;
        background: linear-gradient(135deg, #ebe1d1, #faf5ed);
        cursor: pointer;
        perspective: 1200px;
        min-height: 300px;
      }
      .faces {
        position: relative;
        display: block;
        aspect-ratio: 720/1000;
        width: 100%;
        max-height: 440px;
        transform-style: preserve-3d;
        transition: transform 0.5s;
      }
      .is-back .faces {
        transform: rotateY(180deg);
      }
      .faces img {
        position: absolute;
        inset: 0;
        width: 100%;
        height: 100%;
        object-fit: contain;
        backface-visibility: hidden;
      }
      .back {
        transform: rotateY(180deg);
      }
      footer .flip-control {
        display: flex;
        align-items: center;
        gap: 3px;
        font-size: 12px;
      }
      footer > span {
        min-width: 0;
      }
      footer > a {
        color: inherit;
        padding: 6px;
      }
      footer strong,
      footer small {
        display: block;
      }
      footer strong {
        font: 400 1.4rem/1.1 WelcomeReader, Georgia, serif;
        overflow-wrap: anywhere;
      }
      footer small {
        font-size: 13px;
        opacity: 0.7;
        margin-top: 3px;
      }
      .placeholder {
        display: grid;
        place-content: center;
        min-height: 350px;
        padding: 20px;
      }
      .confirm {
        position: absolute;
        inset: auto 0 0;
        background: var(--surface, #fffdf9);
        padding: 20px;
        border-top: 1px solid #ddd;
        box-shadow: 0 -8px 20px #0001;
      }
      .confirm button {
        padding: 10px 14px;
        margin-right: 8px;
        border-radius: 12px;
        border: 1px solid #d7d1c6;
        background: transparent;
        color: inherit;
        cursor: pointer;
      }
      .viewer {
        position: fixed;
        inset: 0;
        z-index: 1300;
        background: #08180de0;
        display: grid;
        place-items: center;
        padding: 20px;
        overflow: auto;
      }
      .viewer section {
        position: relative;
        width: min(100%, 1100px);
        max-height: 90dvh;
        overflow: auto;
        border-radius: 24px;
        background: #fffdf8;
        color: #182c32;
        padding: 28px;
      }
      .close {
        position: absolute;
        right: 12px;
        top: 12px;
        background: none;
        border: 0;
        font-size: 30px;
        cursor: pointer;
      }
      .viewer h2 {
        padding-right: 20px;
      }
      .full-sides {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 20px;
      }
      .full-sides figure {
        margin: 0;
      }
      .full-sides img {
        width: 100%;
        height: auto;
        display: block;
      }
      .full-sides a {
        display: block;
        padding: 12px;
        text-align: center;
        color: #276244;
      }
      .hint {
        font-size: 12px;
        opacity: 0.7;
      }
      @media (max-width: 600px) {
        .full-sides {
          grid-template-columns: 1fr;
        }
        .viewer {
          padding: 10px;
        }
        .viewer section {
          padding: 20px;
        }
        .faces {
          max-height: 420px;
        }
      }
      @media (prefers-reduced-motion: reduce) {
        .faces {
          transition: none;
        }
      }
    `,
  ],
})
export class AlterEgoBoardCardComponent implements AfterViewInit, OnDestroy {
  readonly card = input.required<AlterEgoBoardCard>();
  readonly boardId = input.required<string>();
  readonly canEdit = input(false);
  readonly removed = output<string>();
  readonly accessLost = output<void>();
  private api = inject(AlterEgoBoardService);
  private route = inject(ActivatedRoute);
  private element = inject<ElementRef<HTMLElement>>(ElementRef);
  images = signal<AlterEgoShareImages | null>(null);
  fullImages = signal<AlterEgoShareImages | null>(null);
  error = signal('');
  back = signal(false);
  expanded = signal(false);
  confirming = signal(false);
  removing = signal(false);
  deleteError = signal('');
  fullError = signal('');
  fullLoading = signal(false);
  private shareLoading: Promise<AlterEgoShareImages> | null = null;
  readonly shareImages = async (): Promise<AlterEgoShareImages> => {
    if (this.fullImages()) return this.fullImages()!;
    if (!this.shareLoading)
      this.shareLoading = this.api
        .read(this.boardId(), this.card().id, true)
        .then((images) => {
          if (!this.destroyed) this.fullImages.set(images);
          return images;
        })
        .finally(() => {
          this.shareLoading = null;
        });
    return this.shareLoading;
  };
  private observer?: IntersectionObserver;
  private destroyed = false;
  private loading = false;
  toggle = (v: boolean) => !v;
  ngAfterViewInit() {
    if (this.route.snapshot.queryParamMap.get('generated') === this.card().id) {
      this.element.nativeElement.scrollIntoView?.({ block: 'center' });
      void this.load().then(() => {
        if (!this.destroyed && this.images()) void this.open();
      });
    }
    if (typeof IntersectionObserver === 'undefined') {
      if (typeof window !== 'undefined') void this.load();
      return;
    }
    this.observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          this.observer?.disconnect();
          void this.load();
        }
      },
      { rootMargin: '200px' },
    );
    this.observer.observe(this.element.nativeElement);
  }
  async load() {
    if (this.loading || this.images()) return;
    this.loading = true;
    this.error.set('');
    try {
      const images = await this.api.read(this.boardId(), this.card().id);
      if (!this.destroyed) this.images.set(images);
    } catch (e) {
      if (!this.destroyed) {
        if ((e as { code?: string })?.code === 'functions/not-found')
          this.removed.emit(this.card().id);
        else if ((e as { code?: string })?.code === 'functions/permission-denied')
          this.accessLost.emit();
        this.error.set('This card could not be loaded. Try again.');
      }
    } finally {
      this.loading = false;
    }
  }
  async open() {
    if (this.fullLoading()) return;
    this.expanded.set(true);
    setTimeout(() => {
      if (!this.destroyed)
        this.element.nativeElement.querySelector<HTMLButtonElement>('.close')?.focus();
    });
    if (this.fullImages()) return;
    this.fullLoading.set(true);
    this.fullError.set('');
    try {
      const images = await this.api.read(this.boardId(), this.card().id, true);
      if (!this.destroyed) this.fullImages.set(images);
    } catch {
      if (!this.destroyed) this.fullError.set('Full-size images could not be loaded.');
    } finally {
      if (!this.destroyed) this.fullLoading.set(false);
    }
  }
  async remove() {
    if (this.removing()) return;
    this.removing.set(true);
    this.deleteError.set('');
    try {
      await this.api.remove(this.boardId(), this.card().id);
      if (!this.destroyed) this.removed.emit(this.card().id);
    } catch {
      if (!this.destroyed) this.deleteError.set('The card could not be removed. Please retry.');
    } finally {
      if (!this.destroyed) this.removing.set(false);
    }
  }
  ngOnDestroy() {
    this.destroyed = true;
    this.observer?.disconnect();
  }
}
