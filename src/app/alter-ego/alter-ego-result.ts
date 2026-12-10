import { Component, input, signal } from '@angular/core';
import type { AlterEgoView } from './alter-ego.service';
@Component({
  selector: 'app-alter-ego-result',
  standalone: true,
  template: ` @if (view(); as result) {
    <div class="ego-result">
      <p class="ego-eyebrow">YOUR FICTIONAL ALTER EGO</p>
      <h2>{{ result.profile?.name }} “{{ result.profile?.nickname }}”</h2>
      <p>{{ result.profile?.description }}</p>
      @if (result.images; as images) {
        <div class="ego-view-controls" role="group" aria-label="Card layout">
          <button type="button" [attr.aria-pressed]="!both()" (click)="both.set(false)">
            Flip card</button
          ><button type="button" [attr.aria-pressed]="both()" (click)="both.set(true)">
            Both sides
          </button>
        </div>
        @if (both()) {
          <img
            class="ego-combined"
            [src]="images.combined"
            alt="Front and back of your fictional character card"
          />
        } @else {
          <button
            type="button"
            class="ego-flip"
            [class.is-back]="back()"
            (click)="back.update(toggle)"
            [attr.aria-label]="back() ? 'Show card front' : 'Show card back'"
          >
            <span class="ego-flip-inner"
              ><img
                class="ego-front"
                [src]="images.front"
                [alt]="'Portrait of ' + result.profile?.name"
                [attr.aria-hidden]="back()" /><img
                class="ego-back"
                [src]="images.back"
                alt="Fictional character stats and signature moves"
                [attr.aria-hidden]="!back()"
            /></span>
          </button>
          <p class="ego-hint">Tap the card to turn it over.</p>
        }
        <a class="ego-primary" [href]="images.combined" download="my-alter-ego-front-and-back.png"
          >Download both sides</a
        >
        <div class="ego-downloads">
          <a [href]="images.front" download="my-alter-ego-front.png">Download front</a
          ><a [href]="images.back" download="my-alter-ego-back.png">Download back</a>
        </div>
      }
      @if(result.publicationStatus){
        <p class="ego-hint" role="status">{{result.publicationStatus==='published' ? 'Your character card has been added to this board.' : ['deleted','removed','cancelled'].includes(result.publicationStatus) ? 'This character card is not displayed on the board.' : 'Your artwork is ready. Adding your card to the board will retry automatically.'}}</p>
        @if(result.boardId){<a [href]="'/boards/'+result.boardId">View the board collection</a>}
        @if(result.removalUrl){<p><a [href]="result.removalUrl" rel="noreferrer">Remove my board card</a></p>}
      }
      <p class="ego-hint">
        Fictional entertainment. Story stats are not a personality assessment. Your private web
        result expires after 7 days.
      </p>
    </div>
  }`,
  styleUrl: './alter-ego.css',
})
export class AlterEgoResult {
  readonly view = input<AlterEgoView | null>(null);
  readonly back = signal(false);
  readonly both = signal(false);
  readonly toggle = (v: boolean) => !v;
}
