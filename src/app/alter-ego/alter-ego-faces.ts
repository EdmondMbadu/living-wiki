import { Component, input, signal } from '@angular/core';
import type { AlterEgoShareImages } from './alter-ego-share';
@Component({
  selector: 'app-alter-ego-faces',
  standalone: true,
  template: `
    <div class="ego-view-controls" role="group" aria-label="Card layout">
      <button type="button" [attr.aria-pressed]="!both() && !back()" (click)="showFront()">
        Front
      </button>
      <button type="button" [attr.aria-pressed]="!both() && back()" (click)="showBack()">
        Back
      </button>
      <button type="button" [attr.aria-pressed]="both()" (click)="both.set(true)">
        Both sides
      </button>
    </div>
    @if (both()) {
      @if (images().combined) {
        <img
          class="ego-combined"
          [src]="images().combined"
          alt="Front and back of your fictional character card"
        />
      } @else {
        <div class="two-sides">
          <img [src]="images().front" [alt]="frontAlt()" /><img
            [src]="images().back"
            alt="Character card back"
          />
        </div>
      }
    } @else {
      <button
        type="button"
        class="ego-flip"
        [class.is-back]="back()"
        [attr.aria-label]="back() ? 'Show card front' : 'Show card back'"
        [attr.aria-pressed]="back()"
        (click)="back.update(toggle)"
      >
        <span class="ego-flip-inner"
          ><img
            class="ego-front"
            [src]="images().front"
            [alt]="frontAlt()"
            [attr.aria-hidden]="back()" /><img
            class="ego-back"
            [src]="images().back"
            alt="Fictional character stats and signature moves"
            [attr.aria-hidden]="!back()"
        /></span>
      </button>
      <button type="button" class="ego-turn" (click)="back.update(toggle)">
        Turn card over · {{ back() ? 'Show front' : 'Show back' }}
      </button>
      <p class="hint">Tap the card or use the button to turn it over.</p>
    }
  `,
  styles: [
    `
      :host {
        display: block;
        text-align: center;
      }
      .ego-view-controls {
        display: flex;
        gap: 8px;
        flex-wrap: wrap;
        justify-content: center;
        margin: 20px 0;
      }
      button {
        font: inherit;
        cursor: pointer;
      }
      .ego-view-controls button,
      .ego-turn {
        border: 1px solid var(--border, #d4dfd7);
        background: var(--surface, #fffdf9);
        color: var(--text, #193b2d);
        border-radius: 14px;
        padding: 10px 15px;
      }
      .ego-view-controls [aria-pressed='true'] {
        background: #216040;
        border-color: #216040;
        color: white;
      }
      button:focus-visible {
        outline: 3px solid #76b38b;
        outline-offset: 3px;
      }
      .ego-flip {
        display: block;
        width: min(360px, 100%);
        aspect-ratio: 720/1000;
        background: transparent;
        border: 0;
        padding: 0;
        margin: 0 auto;
        perspective: 1400px;
      }
      .ego-flip-inner {
        position: relative;
        display: block;
        width: 100%;
        height: 100%;
        transform-style: preserve-3d;
        transition: transform 0.6s cubic-bezier(0.2, 0.8, 0.2, 1);
      }
      .ego-flip.is-back .ego-flip-inner {
        transform: rotateY(180deg);
      }
      .ego-flip img {
        position: absolute;
        inset: 0;
        width: 100%;
        height: 100%;
        object-fit: contain;
        backface-visibility: hidden;
        -webkit-backface-visibility: hidden;
        border-radius: 18px;
        box-shadow: 0 14px 35px #38271c30;
      }
      .ego-back {
        transform: rotateY(180deg);
      }
      .ego-turn {
        display: block;
        margin: 15px auto;
      }
      .hint {
        font-size: 13px;
        opacity: 0.75;
      }
      .ego-combined {
        width: 100%;
        height: auto;
        border-radius: 12px;
      }
      .two-sides {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 18px;
      }
      .two-sides img {
        width: 100%;
        height: auto;
        border-radius: 15px;
      }
      @media (max-width: 600px) {
        .two-sides {
          grid-template-columns: 1fr;
        }
      }
      @media (prefers-reduced-motion: reduce) {
        .ego-flip-inner {
          transition: none;
        }
      }
    `,
  ],
})
export class AlterEgoFaces {
  images = input.required<AlterEgoShareImages>();
  frontAlt = input('Character card front');
  back = signal(false);
  both = signal(false);
  toggle = (value: boolean) => !value;
  showFront() {
    this.both.set(false);
    this.back.set(false);
  }
  showBack() {
    this.both.set(false);
    this.back.set(true);
  }
}
