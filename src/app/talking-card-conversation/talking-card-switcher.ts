import { Component, input, output, signal, computed } from '@angular/core';
import type {
  TalkingCardPeer,
  TalkingCardTransferProposal,
} from '../../../functions/src/talking-card-transfer-model';
@Component({
  selector: 'app-talking-card-switcher',
  standalone: true,
  host: {'[style.display]': "peers().length || error() ? 'block' : 'none'"},
  template: ` @if (peers().length || error()) {
    <div class="switcher">
      <button
        class="switch-toggle"
        type="button"
        [attr.aria-expanded]="open()"
        (click)="open.set(!open())"
        [disabled]="busy()"
      >
        ↔ Change guide on this board
      </button>
      @if (open()) {
        <section aria-label="Guides on this board">
          <label
            >Find a guide<input
              type="search"
              [value]="query()"
              (input)="query.set($any($event.target).value)"
              placeholder="Name or topic"
          /></label>
          <div class="guide-list">
            @for (peer of filtered(); track peer.cardId) {
              <button type="button" [disabled]="busy()" (click)="selected.emit(peer.cardId)">
                <strong>{{ peer.name }}</strong
                ><small>{{ peer.role }}</small>
                @if (peer.kind === 'alter-ego') {
                  <small>Photo and entertainment consent required</small>
                }
              </button>
            } @empty {
              <p>No matching guide on this board.</p>
            }
          </div>
        </section>
      }
      @if (error()) {
        <p role="alert">{{ error() }}</p>
        <button type="button" (click)="retry.emit()" [disabled]="busy()">Try again</button>
      }
      @if (proposal(); as p) {
        @if (p.peers.length) {
          <section class="transfer-offer" role="status" aria-label="Continue with another guide">
            <p>{{ p.reason || 'Another guide on this board may be able to help.' }}</p>
            @for (peer of p.peers; track peer.cardId) {
              <button
                class="transfer-accept"
                type="button"
                [disabled]="busy()"
                (click)="selected.emit(peer.cardId)"
              >
                Speak with {{ peer.name }}
              </button>
            }
            <button type="button" [disabled]="busy()" (click)="dismissed.emit()">Stay here</button>
          </section>
        }
      }
    </div>
  }`,
  styles: [
    `
      :host {
        display: block;
      }
      .switcher {
        padding: 8px 0;
        color: var(--text, #203b35);
        font-size: 13px;
      }
      .switcher button {
        font: inherit;
        cursor: pointer;
        border: 1px solid #b8c6bf;
        background: var(--surface, #fff);
        color: inherit;
        border-radius: 10px;
        padding: 10px 12px;
        min-height: 42px;
      }
      .switcher button:disabled {
        opacity: 0.5;
        cursor: wait;
      }
      .switch-toggle {
        background: transparent !important;
      }
      .switcher section {
        padding: 12px;
        margin-top: 8px;
        border: 1px solid #b8c6bf;
        border-radius: 12px;
        background: var(--surface, #fff);
      }
      label {
        display: grid;
        gap: 6px;
      }
      input {
        font: inherit;
        width: 100%;
        box-sizing: border-box;
        border: 1px solid #b8c6bf;
        border-radius: 8px;
        padding: 10px;
      }
      .guide-list {
        display: grid;
        gap: 8px;
        max-height: 220px;
        overflow: auto;
        margin-top: 10px;
      }
      .guide-list button {
        text-align: left;
      }
      strong,
      small {
        display: block;
      }
      small {
        opacity: 0.8;
        margin-top: 4px;
      }
      .transfer-offer {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
      }
      .transfer-offer p {
        width: 100%;
        margin: 0 0 4px;
      }
      .transfer-accept {
        background: #28634c !important;
        color: #fff !important;
      }
      button:focus-visible,
      input:focus-visible {
        outline: 3px solid #a46b26;
        outline-offset: 3px;
      }
      [role='alert'] {
        color: #a12b34;
      }
    `,
  ],
})
export class TalkingCardSwitcher {
  readonly peers = input<TalkingCardPeer[]>([]);
  readonly proposal = input<TalkingCardTransferProposal | null>(null);
  readonly busy = input(false);
  readonly error = input('');
  readonly selected = output<string>();
  readonly dismissed = output<void>();
  readonly retry = output<void>();
  readonly open = signal(false);
  readonly query = signal('');
  readonly filtered = computed(() => {
    const q = this.query().toLocaleLowerCase().trim();
    return this.peers().filter((p) =>
      [p.name, p.role, ...p.topics, ...p.aliases].join(' ').toLocaleLowerCase().includes(q),
    );
  });
}
