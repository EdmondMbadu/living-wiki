import { AlterEgoFaces } from './alter-ego-faces';
import { AlterEgoShare } from './alter-ego-share';
import { Component, input } from '@angular/core';
import type { AlterEgoView } from './alter-ego.service';
@Component({
  selector: 'app-alter-ego-result',
  standalone: true,
  imports: [AlterEgoShare, AlterEgoFaces],
  template: ` @if (view(); as result) {
    <div class="ego-result">
      <p class="ego-eyebrow">YOUR FICTIONAL ALTER EGO</p>
      <h2>{{ result.profile?.name }} “{{ result.profile?.nickname }}”</h2>
      <p>{{ result.profile?.description }}</p>
      @if (result.images; as images) {
        <app-alter-ego-faces [images]="images" [frontAlt]="'Portrait of ' + result.profile?.name" />
        <div class="ego-share-action">
          <app-alter-ego-share
            [images]="images"
            [link]="result.shareUrl || ''"
            [title]="
              (result.profile?.name || 'My Alter Ego') +
              ' — ' +
              (result.profile?.nickname || 'Character card')
            "
          />
        </div>
        <a class="ego-primary" [href]="images.combined" download="my-alter-ego-front-and-back.png"
          >Download both sides</a
        >
        <div class="ego-downloads">
          <a [href]="images.front" download="my-alter-ego-front.png">Download front</a
          ><a [href]="images.back" download="my-alter-ego-back.png">Download back</a>
        </div>
      }
      @if (result.publicationStatus) {
        <p class="ego-hint" role="status">
          {{
            result.publicationStatus === 'published'
              ? 'Your character card has been added to this board.'
              : ['deleted', 'removed', 'cancelled'].includes(result.publicationStatus)
                ? 'This character card is not displayed on the board.'
                : 'Your artwork is ready. Adding your card to the board will retry automatically.'
          }}
        </p>
        @if (result.boardId) {
          <a [href]="'/boards/' + result.boardId">View the board collection</a>
        }
        @if (result.removalUrl) {
          <p><a [href]="result.removalUrl" rel="noreferrer">Remove my board card</a></p>
        }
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
}
