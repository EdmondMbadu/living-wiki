import { Component, computed, input, output } from '@angular/core';
import {
  citedPassages,
  reviewExcerpt,
  type ReviewExcerpt,
  type ReviewPassage,
  MAX_REVIEW_QUOTES,
} from '../../../functions/src/mastermind-model';

@Component({
  selector: 'app-review-citations',
  template: `
    @for (p of matches(); track p.id) {
      <details>
        <summary>
          {{ p.location }} <span> · {{ p.visual ? 'Visual reading' : 'View passage' }}</span>
        </summary>
        <blockquote dir="auto">
          {{ p.start ? '…' : '' }}{{ p.text }}{{ p.more ? '…' : '' }}
        </blockquote>
        <button
          type="button"
          [disabled]="!p.selected && saved().length >= limit"
          (click)="toggle.emit(p)"
        >
          {{
            p.selected
              ? '✓ In recap · Remove'
              : saved().length >= limit
                ? 'Recap full'
                : '+ Add to recap'
          }}
        </button>
      </details>
    }
  `,
  styles: `
    :host {
      display: contents;
    }
    details {
      margin: 8px 0 0;
      color: var(--text, #194a38);
      font:
        500 13px/1.5 Arial,
        sans-serif;
    }
    summary {
      cursor: pointer;
      text-decoration: underline;
      text-underline-offset: 3px;
      color: var(--accent, #176046);
    }
    blockquote {
      border-inline-start: 3px solid #bd9e5d;
      margin: 8px 0;
      padding: 5px 10px;
      font:
        16px/1.55 Georgia,
        serif;
      overflow-wrap: anywhere;
    }
    button {
      color: inherit;
      background: var(--surface, #fff);
      border: 1px solid #94a699;
      border-radius: 16px;
      cursor: pointer;
      font: inherit;
      padding: 7px 11px;
    }
  `,
})
export class ReviewCitations {
  readonly limit = MAX_REVIEW_QUOTES;
  readonly passages = input<ReviewPassage[]>([]);
  readonly answer = input('');
  readonly ids = input<string[]>();
  readonly saved = input<ReviewExcerpt[]>([]);
  readonly toggle = output<ReviewExcerpt>();
  readonly matches = computed(() =>
    citedPassages(this.answer(), this.passages(), this.ids()).map((p) => {
      const selected = this.saved().find((x) => x.id === p.id);
      const quote = selected || reviewExcerpt(p, this.answer());
      return {
        ...quote,
        selected: !!selected,
        more: quote.start + quote.text.length < p.text.length,
      };
    }),
  );
}
