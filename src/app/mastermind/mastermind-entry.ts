import { Component, computed, inject, input, signal } from '@angular/core';
import { MastermindWorkspace } from './mastermind-workspace';
import { MastermindSessions } from './mastermind-sessions';

@Component({
  selector: 'app-mastermind-entry',
  imports: [MastermindWorkspace],
  template: `
    <section aria-label="Mastermind review">
      <div>
        <strong>{{
          resume() ? 'Your private review' : 'Review a document with ' + hostName()
        }}</strong>
        <p>
          {{
            resume()
              ? 'Continue your conversation or email a recap.'
              : 'Upload a file or paste an idea. Discuss it privately by text or voice.'
          }}
        </p>
      </div>
      <div class="actions">
        <button type="button" (click)="open(false)" aria-haspopup="dialog">
          <span aria-hidden="true" class="material-symbols-outlined">{{
            resume() ? 'forum' : 'upload_file'
          }}</span>
          {{ resume() ? 'Continue review' : 'Add document or idea' }}
        </button>
        @if (resume()) {
          <button type="button" class="fresh" aria-haspopup="dialog" (click)="open(true)">
            New document
          </button>
        }
        <a href="/my-reviews">My reviews</a>
      </div>
    </section>
    @defer (when opened(); prefetch on idle) {
      @if (opened()) {
        <app-mastermind-workspace
          [boardId]="boardId()"
          [hostName]="hostName()"
          [embedded]="true"
          [startFresh]="fresh()"
          [onDismiss]="dismiss"
        />
      }
    } @loading {
      <p role="status">Opening your private review…</p>
    } @error {
      <p role="alert">The review could not load. Refresh this page to try again.</p>
    }
  `,
  styles: [
    `
      :host {
        display: block;
        margin: 20px 0 26px;
        color: var(--text, #183d30);
      }
      section,
      .actions,
      button {
        display: flex;
        align-items: center;
      }
      section {
        justify-content: space-between;
        gap: 20px;
        padding: 22px 24px;
        border: 1px solid #ae955966;
        border-radius: 20px;
        background: color-mix(in srgb, #ae9559 6%, var(--surface, #fffefa));
      }
      strong {
        font:
          500 clamp(21px, 2vw, 26px) / 1.2 Georgia,
          serif;
        letter-spacing: -0.025em;
      }
      p {
        margin: 6px 0 0;
        color: var(--muted, #52685a);
        font-size: 14px;
        line-height: 1.5;
      }
      .actions {
        gap: 16px;
        flex-shrink: 0;
      }
      button {
        gap: 8px;
        justify-content: center;
        min-height: 46px;
        padding: 10px 18px;
        border: 0;
        border-radius: 13px;
        background: #19583e;
        color: white;
        cursor: pointer;
        font: inherit;
        font-size: 14px;
        font-weight: 600;
      }
      button:hover {
        background: #10442e;
      }
      button.fresh {
        color: inherit;
        border: 1px solid #64877366;
        background: transparent;
      }
      button.fresh:hover {
        background: #64877314;
      }
      button span {
        font-size: 20px;
      }
      a {
        color: inherit;
        font-size: 13px;
        text-underline-offset: 4px;
        padding: 10px 0;
      }
      button:focus-visible,
      a:focus-visible {
        outline: 3px solid #bd9c53;
        outline-offset: 4px;
      }
      @media (max-width: 970px) {
        section {
          flex-direction: column;
          align-items: start;
          padding: 18px;
          gap: 14px;
        }
        .actions {
          flex-wrap: wrap;
          gap: 6px 16px;
        }
      }
      @media (max-width: 480px) {
        .actions,
        button {
          width: 100%;
        }
        .actions {
          justify-content: center;
        }
      }
    `,
  ],
})
export class MastermindEntry {
  private readonly sessions = inject(MastermindSessions);
  readonly boardId = input.required<string>();
  readonly hostName = input('your host');
  readonly resume = computed(() => !!this.sessions.get(this.boardId()));
  readonly opened = signal(false);
  readonly fresh = signal(false);
  open(fresh: boolean) {
    this.fresh.set(fresh);
    this.opened.set(true);
  }
  readonly dismiss = () => this.opened.set(false);
}
