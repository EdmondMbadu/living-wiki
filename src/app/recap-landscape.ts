import { Component, computed, input, signal } from '@angular/core';
import { recapArtUrl, type RecapVisual } from '../../functions/src/recap-visual';

@Component({
  selector: 'app-recap-landscape',
  template: `
    @if (src(); as image) {
      <img [src]="image" width="1120" height="448" alt="" (error)="failed.set(image)" />
    }
  `,
  styles: `
    :host {
      display: block;
    }
    img {
      display: block;
      width: 100%;
      height: auto;
      max-height: 320px;
      object-fit: cover;
      border-radius: 16px;
      margin: 0 0 clamp(20px, 3vw, 32px);
    }
  `,
})
export class RecapLandscape {
  readonly visual = input.required<RecapVisual>();
  readonly failed = signal('');
  readonly src = computed(() => {
    const visual = this.visual();
    const image = recapArtUrl(visual);
    const bundled = recapArtUrl({ ...visual, variant: undefined });
    return this.failed() === bundled ? '' : this.failed() === image ? bundled : image;
  });
}
