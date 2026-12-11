import { Component, input, signal, type Type } from '@angular/core';
import { NgComponentOutlet } from '@angular/common';
@Component({
  selector: 'app-mastermind-entry',
  imports: [NgComponentOutlet],
  template: `
    <section class="entry" [class.entry--expanded]="expanded()" aria-label="Mastermind review">
      <button
        type="button"
        class="toggle"
        [attr.aria-expanded]="expanded()"
        [attr.aria-controls]="'mastermind-entry-' + boardId()"
        (click)="toggle()"
      >
        <span class="icon" aria-hidden="true">
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.5"
            stroke-linecap="round"
            stroke-linejoin="round"
          >
            <path
              d="M13 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8M13 3v6h6M8 13h7M8 17h5"
            />
            <path d="m18 2 .8 2.2L21 5l-2.2.8L18 8l-.8-2.2L15 5l2.2-.8L18 2Z" />
          </svg>
        </span>
        <span class="copy"
          ><strong>Bring your Mastermind a challenge</strong
          ><span class="subtitle">Fresh perspectives on your document or idea.</span></span
        >
        <span class="disclosure" aria-hidden="true"
          ><span>{{ expanded() ? 'Close' : 'Explore' }}</span
          ><svg
            viewBox="0 0 20 20"
            fill="none"
            stroke="currentColor"
            stroke-width="1.6"
            stroke-linecap="round"
            stroke-linejoin="round"
          >
            <path d="m5 7.5 5 5 5-5" /></svg
        ></span>
      </button>
      @if (expanded()) {
        <div class="inside" [id]="'mastermind-entry-' + boardId()">
          <div class="actions">
            <button
              class="primary"
              type="button"
              (click)="open()"
              [disabled]="loading()"
              [attr.aria-busy]="loading()"
            >
              @if (loading()) {
                <span class="spinner" aria-hidden="true"></span>
              }
              <span>{{ loading() ? 'Opening your review…' : 'Start a private review' }}</span>
              @if (!loading()) {
                <svg
                  viewBox="0 0 20 20"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.6"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  aria-hidden="true"
                >
                  <path d="M4 10h12m-5-5 5 5-5 5" />
                </svg>
              }
            </button>
            <a class="saved" href="/my-reviews"
              >My saved reviews<svg
                viewBox="0 0 20 20"
                fill="none"
                stroke="currentColor"
                stroke-width="1.5"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <path d="m8 5 5 5-5 5" /></svg
            ></a>
          </div>
          <div class="details">
            <span class="privacy"
              ><svg
                viewBox="0 0 16 16"
                fill="none"
                stroke="currentColor"
                stroke-width="1.25"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <rect x="3.5" y="7" width="9" height="7" rx="1.5" />
                <path d="M5.5 7V4.5a2.5 2.5 0 0 1 5 0V7" /></svg
              >Private to your review</span
            >
            <span class="benefits">Text or voice<span aria-hidden="true">·</span>Email recap</span>
          </div>
          @if (error()) {
            <p class="error" role="alert">{{ error() }}</p>
          }
        </div>
      }
    </section>
    @if (workspace(); as component) {
      <ng-container
        *ngComponentOutlet="
          component;
          inputs: { boardId: boardId(), embedded: true, onDismiss: dismiss }
        "
      />
    }
  `,
  styles: [
    `
      :host {
        display: block;
        margin: 20px 0 26px;
        color: var(--text-primary, var(--text, #183d30));
      }
      * {
        box-sizing: border-box;
      }
      .entry {
        border: 1px solid color-mix(in srgb, var(--text, #183d30) 14%, transparent);
        border-radius: 20px;
        background: var(--surface, #fffefa);
        transition:
          border-color 0.18s ease,
          box-shadow 0.18s ease;
      }
      .entry:hover,
      .entry--expanded {
        border-color: color-mix(in srgb, #ae9559 48%, transparent);
      }
      .entry--expanded {
        box-shadow: 0 8px 28px #163c3005;
      }
      .toggle {
        display: grid;
        grid-template-columns: 44px minmax(0, 1fr) auto;
        align-items: center;
        gap: 16px;
        width: 100%;
        padding: 24px;
        border: 0;
        border-radius: 20px;
        background: transparent;
        color: inherit;
        text-align: left;
        cursor: pointer;
        font: inherit;
      }
      .icon {
        display: grid;
        place-items: center;
        width: 44px;
        height: 48px;
        border: 1px solid color-mix(in srgb, #718b74 22%, transparent);
        border-radius: 13px;
        background: color-mix(in srgb, #718b74 7%, transparent);
        color: var(--text-primary, var(--text, #25523e));
      }
      .icon svg {
        width: 25px;
        height: 25px;
      }
      .copy {
        min-width: 0;
      }
      .copy strong {
        display: block;
        font:
          500 clamp(20px, 1.9vw, 25px)/1.25 Georgia,
          serif;
        letter-spacing: -0.025em;
        text-wrap: balance;
      }
      .subtitle {
        display: block;
        margin-top: 6px;
        font-family: inherit;
        font-size: 14px;
        font-weight: 400;
        line-height: 1.5;
        color: var(--text-secondary, var(--muted, #67746c));
      }
      .disclosure {
        display: flex;
        align-items: center;
        gap: 9px;
        padding: 8px 0 8px 18px;
        font-size: 12px;
        font-weight: 500;
        color: var(--text-secondary, var(--muted, #67746c));
      }
      .disclosure svg {
        width: 18px;
        height: 18px;
        transition: transform 0.18s ease;
      }
      .entry--expanded .disclosure svg {
        transform: rotate(180deg);
      }
      .inside {
        padding: 0 24px 22px 84px;
      }
      .actions {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 12px 24px;
      }
      .primary {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 12px;
        min-height: 46px;
        padding: 12px 19px;
        border: 1px solid #19583e;
        border-radius: 12px;
        background: #19583e;
        color: #fff;
        font-family: inherit;
        font-size: 14px;
        font-weight: 600;
        line-height: 1.4;
        cursor: pointer;
        transition:
          background 0.18s ease,
          transform 0.18s ease;
      }
      .primary:hover:not(:disabled) {
        background: #12462f;
        transform: translateY(-1px);
      }
      .primary:disabled {
        opacity: 0.72;
        cursor: wait;
      }
      .primary svg,
      .saved svg {
        width: 18px;
        height: 18px;
        flex: none;
      }
      .saved {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 5px;
        min-height: 44px;
        color: var(--text-secondary, var(--muted, #50665a));
        font-size: 13px;
        font-weight: 500;
        text-decoration: none;
      }
      .saved:hover {
        color: inherit;
        text-decoration: underline;
        text-underline-offset: 4px;
      }
      .details {
        display: flex;
        align-items: center;
        justify-content: space-between;
        flex-wrap: wrap;
        gap: 8px 20px;
        margin-top: 20px;
        padding-top: 14px;
        border-top: 1px solid color-mix(in srgb, var(--text, #183d30) 9%, transparent);
        font-size: 11px;
        line-height: 1.5;
        color: var(--text-secondary, var(--muted, #718075));
      }
      .privacy,
      .benefits {
        display: inline-flex;
        align-items: center;
        gap: 7px;
      }
      .privacy svg {
        width: 13px;
        height: 13px;
        flex: none;
        opacity: 0.8;
      }
      .benefits {
        gap: 8px;
      }
      .error {
        margin: 14px 0 0;
        color: var(--danger, #a5413a);
        font-size: 13px;
        line-height: 1.5;
      }
      .spinner {
        width: 15px;
        height: 15px;
        border: 1.5px solid #ffffff55;
        border-top-color: #fff;
        border-radius: 50%;
        animation: review-spin 0.8s linear infinite;
      }
      button:focus-visible,
      a:focus-visible {
        outline: 3px solid #bd9c53;
        outline-offset: 4px;
      }
      @keyframes review-spin {
        to {
          transform: rotate(360deg);
        }
      }
      @media (max-width: 600px) {
        :host {
          margin: 16px 0 22px;
        }
        .toggle {
          grid-template-columns: 36px minmax(0, 1fr) 18px;
          gap: 12px;
          padding: 19px 18px;
        }
        .icon {
          width: 36px;
          height: 42px;
          border-radius: 11px;
        }
        .icon svg {
          width: 22px;
          height: 22px;
        }
        .copy strong {
          font-size: 20px;
          line-height: 1.25;
        }
        .subtitle {
          font-size: 12px;
          line-height: 1.6;
          margin-top: 5px;
        }
        .disclosure {
          padding: 0;
        }
        .disclosure > span {
          display: none;
        }
        .inside {
          padding: 0 18px 18px;
        }
        .actions {
          display: grid;
          grid-template-columns: 1fr;
          gap: 4px;
        }
        .primary {
          width: 100%;
          min-height: 48px;
        }
        .saved {
          justify-self: center;
        }
        .details {
          margin-top: 13px;
          justify-content: center;
          gap: 6px 18px;
          font-size: 10px;
        }
      }
      @media (prefers-reduced-motion: reduce) {
        .entry,
        .disclosure svg,
        .primary {
          transition: none;
        }
        .primary:hover:not(:disabled) {
          transform: none;
        }
        .spinner {
          animation: none;
        }
      }
    `,
  ],
})
export class MastermindEntry {
  readonly boardId = input.required<string>();
  readonly expanded = signal(false);
  readonly loading = signal(false);
  readonly error = signal('');
  readonly workspace = signal<Type<unknown> | null>(null);
  toggle() {
    this.expanded.update((v) => !v);
  }
  readonly dismiss = () => this.workspace.set(null);
  async open() {
    if (this.loading()) return;
    this.loading.set(true);
    this.error.set('');
    try {
      this.workspace.set((await import('./mastermind-workspace')).MastermindWorkspace);
    } catch {
      this.error.set('The review panel could not load. Please retry.');
    } finally {
      this.loading.set(false);
    }
  }
}
