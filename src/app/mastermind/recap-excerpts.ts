import { Component, ElementRef, inject, computed, input, output, signal } from '@angular/core';
import {
  MAX_QUOTE_LENGTH,
  MAX_REVIEW_QUOTES,
  reviewExcerpt,
  type ReviewExcerpt,
  type ReviewPassage,
} from '../../../functions/src/mastermind-model';

@Component({
  selector: 'app-recap-excerpts',
  template: `
    <div class="top">
      <strong>Document excerpts</strong
      ><span aria-live="polite">{{ saved().length }} of {{ limit }} selected</span>
    </div>
    @for (p of saved(); track p.id) {
      <article>
        <div class="top">
          <b>{{ p.location }} · {{ p.visual ? 'Visual reading' : 'Extracted text' }}</b>
          <button type="button" [attr.aria-label]="'Remove ' + p.location" (click)="toggle.emit(p)">
            Remove
          </button>
        </div>
        <blockquote dir="auto">{{ p.text }}</blockquote>
        <button type="button" (click)="open(p)">Change lines</button>
      </article>
    }
    @if (!saved().length) {
      <p>No excerpts selected. You can send just the recap and transcript.</p>
    }
    <button
      type="button"
      class="browse"
      [attr.aria-expanded]="expanded()"
      (click)="expanded.set(!expanded()); editing.set(null)"
    >
      {{ expanded() ? 'Close passage picker' : 'Choose passages from your document' }}
    </button>
    @if (expanded()) {
      @if (editing(); as p) {
        <label
          >{{ p.location }} · Select the words you want in your email
          <textarea
            #source
            dir="auto"
            readonly
            [value]="p.text"
            (select)="choose(source)"
            (keyup)="choose(source)"
            (mouseup)="choose(source)"
            rows="7"
          ></textarea>
        </label>
        <p aria-live="polite">
          {{ length() }} of {{ max }} characters ·
          {{ length() > max ? 'Shorten your selection' : 'Extracted text' }}
        </p>
        <button
          type="button"
          class="apply"
          (click)="apply(p)"
          [disabled]="!length() || length() > max"
        >
          Use selection
        </button>
        <button type="button" (click)="editing.set(null)">Back</button>
      } @else {
        <input
          type="search"
          aria-label="Search the document"
          placeholder="Find a phrase, page or paragraph"
          [value]="query()"
          (input)="query.set($any($event.target).value)"
        />
        <div class="results">
          @for (p of filtered(); track p.id) {
            <button type="button" (click)="open(p)" [disabled]="!has(p) && saved().length >= limit">
              <b>{{ p.location }}{{ has(p) ? ' · In recap' : '' }}</b
              ><span>{{ preview(p) }}</span>
            </button>
          } @empty {
            <p>No matching passages.</p>
          }
        </div>
      }
    }
  `,
  styles: `
    :host {
      display: block;
      font:
        14px/1.5 Arial,
        sans-serif;
      min-width: 0;
    }
    .top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
    }
    strong {
      font:
        22px Georgia,
        serif;
    }
    .top span {
      font-size: 12px;
    }
    b {
      font-size: 12px;
      letter-spacing: 0.02em;
    }
    article {
      margin-top: 10px;
      padding: 10px 15px;
      background: color-mix(in srgb, #c6a567 10%, transparent);
      border-inline-start: 3px solid #b79350;
      border-radius: 0 12px 12px 0;
    }
    blockquote {
      margin: 6px 0;
      white-space: pre-wrap;
      font:
        16px/1.5 Georgia,
        serif;
      overflow-wrap: anywhere;
    }
    button {
      background: transparent;
      border: 0;
      color: inherit;
      text-decoration: underline;
      text-underline-offset: 3px;
      font:
        600 13px/1.5 Arial,
        sans-serif;
      padding: 6px 2px;
      cursor: pointer;
    }
    .apply,
    .browse {
      border-radius: 12px;
      padding: 11px 15px;
      margin: 14px 8px 14px 0;
      border: 1px solid #889f8f;
      text-decoration: none;
    }
    .apply {
      background: #19583e;
      color: white;
    }
    button:disabled {
      opacity: 0.45;
      cursor: default;
    }
    input,
    textarea {
      box-sizing: border-box;
      display: block;
      border: 1px solid #889f8f;
      border-radius: 12px;
      color: inherit;
      background: var(--surface, #fff);
      padding: 12px;
      font:
        16px/1.5 Arial,
        sans-serif;
      width: 100%;
      margin-top: 6px;
    }
    .results {
      max-height: 260px;
      overflow: auto;
    }
    .results button {
      display: block;
      padding: 12px 3px;
      text-align: start;
      text-decoration: none;
      border-bottom: 1px solid #889f8f55;
      width: 100%;
      overflow-wrap: anywhere;
    }
    .results span {
      display: block;
      font-weight: 400;
    }
  `,
})
export class RecapExcerpts {
  readonly saved = input<ReviewExcerpt[]>([]);
  readonly passages = input<ReviewPassage[]>([]);
  readonly toggle = output<ReviewExcerpt>();
  readonly replace = output<ReviewExcerpt>();
  readonly expanded = signal(false);
  readonly query = signal('');
  readonly editing = signal<ReviewPassage | null>(null);
  readonly limit = MAX_REVIEW_QUOTES;
  readonly max = MAX_QUOTE_LENGTH;
  readonly start = signal(0);
  readonly length = signal(0);
  readonly filtered = computed(() =>
    this.passages().filter(
      (p) =>
        p.text.trim() &&
        (p.location + ' ' + p.text).toLowerCase().includes(this.query().trim().toLowerCase()),
    ),
  );
  has(p: ReviewPassage) {
    return this.saved().some((x) => x.id === p.id);
  }
  preview(p: ReviewPassage) {
    const i = Math.max(0, p.text.toLowerCase().indexOf(this.query().trim().toLowerCase()) - 32);
    return (i ? '…' : '') + p.text.slice(i, i + 118) + (p.text.length > i + 118 ? '…' : '');
  }
  open(item: ReviewPassage) {
    const p = this.passages().find((x) => x.id === item.id);
    if (!p) return;
    this.expanded.set(true);
    this.editing.set(p);
    const selection = this.saved().find((x) => x.id === p.id) || reviewExcerpt(p, this.query());
    this.start.set(selection.start);
    this.length.set(selection.text.length);
    requestAnimationFrame(() => {
      const area = this.host.nativeElement.querySelector('textarea');
      if (!area || this.editing() !== p) return;
      area.focus();
      area.setSelectionRange(selection.start, selection.start + selection.text.length);
    });
  }
  choose(area: HTMLTextAreaElement) {
    this.start.set(area.selectionStart);
    this.length.set(area.selectionEnd - area.selectionStart);
  }
  apply(p: ReviewPassage) {
    const text = p.text.slice(this.start(), this.start() + this.length()).trim();
    if (!text || text.length > this.max) return;
    this.replace.emit({ ...p, start: p.text.indexOf(text, this.start()), text });
    this.editing.set(null);
    this.expanded.set(false);
  }
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
}
