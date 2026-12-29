import { Component, computed, inject, input, output, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AtlasService } from '../atlas.service';
import { DocumentsService } from '../documents.service';

@Component({
  selector: 'app-recap-wiki-save',
  imports: [RouterLink],
  template: `
    @if (saved()) {
      <p role="status">
        <span i18n="@@recapSavedTo">Takeaway saved to</span><strong>{{ ' ' + saved() }}</strong>
      </p>
    } @else {
      @if (atlases.isLoading()) {
        <p role="status" i18n>Loading...</p>
      } @else if (choices().length) {
        <label for="takeaway-wiki" i18n="@@recapDestination">Choose a Wiki for this takeaway</label>
        <select id="takeaway-wiki" [disabled]="busy()" (change)="pick($event)">
          <option value="" i18n="@@recapSelect">Select a Wiki</option>
          @for (wiki of choices(); track wiki.id) {
            <option [value]="wiki.id">
              {{ wiki.name }} · {{ wiki.is_public ? publicLabel : privateLabel }}
            </option>
          }
        </select>
        <p i18n="@@recapSourceNote">The takeaway will become a source for answers in this Wiki.</p>
        @if (failed()) {
          <p role="alert" i18n="@@recapSaveError">Couldn’t save the takeaway. Try again.</p>
        }
        <button
          class="confirm"
          type="button"
          [disabled]="busy() || !destination()"
          (click)="save()"
        >
          @if (busy()) {
            <span i18n>Saving...</span>
          } @else {
            <span i18n>Save</span>
          }
        </button>
      } @else {
        <p i18n="@@recapNoWiki">You need a Wiki you own to save this takeaway.</p>
        <a routerLink="/wikis" i18n>Wikis</a>
      }
      <button type="button" [disabled]="busy()" (click)="cancel.emit()" i18n>Cancel</button>
    }
  `,
  styles: [
    `
      :host {
        display: block;
        margin-top: 14px;
        font-size: 0.9rem;
        line-height: 1.5;
        overflow-wrap: anywhere;
      }
      label {
        font-weight: 650;
      }
      select,
      button {
        color: var(--text);
        border: 1px solid var(--line);
        background: var(--surface);
        padding: 10px;
        border-radius: 8px;
        min-height: 44px;
        font: inherit;
      }
      select {
        display: block;
        width: 100%;
        margin-top: 6px;
      }
      button,
      a {
        cursor: pointer;
        margin-inline-end: 8px;
      }
      button.confirm {
        background: var(--card-green);
        color: white;
        padding-inline: 22px;
      }
      button:disabled {
        opacity: 0.65;
        cursor: default;
      }
    `,
  ],
})
export class RecapWikiSave {
  readonly cardId = input.required<string>();
  readonly text = input.required<string>();
  readonly cancel = output<void>();
  readonly atlases = inject(AtlasService);
  private readonly documents = inject(DocumentsService);
  readonly publicLabel = $localize`Public`;
  readonly privateLabel = $localize`Private`;
  readonly choices = computed(() =>
    this.atlases.atlases().filter((wiki) => this.atlases.isAtlasOwner(wiki)),
  );
  readonly selection = signal('');
  readonly destination = computed(() => this.choices().find((w) => w.id === this.selection()));
  readonly busy = signal(false);
  readonly saved = signal('');
  readonly failed = signal(false);

  pick(event: Event) {
    this.selection.set((event.target as HTMLSelectElement).value);
    this.failed.set(false);
  }

  async save() {
    const wiki = this.destination();
    if (!wiki || this.busy() || this.saved()) return;
    this.busy.set(true);
    this.failed.set(false);
    try {
      await this.documents.saveRecap(wiki.id, this.cardId(), this.text());
      this.saved.set(wiki.name || wiki.id);
    } catch {
      this.failed.set(true);
    } finally {
      this.busy.set(false);
    }
  }
}
