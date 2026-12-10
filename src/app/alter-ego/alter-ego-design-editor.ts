import {
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  OnDestroy,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AlterEgoService } from './alter-ego.service';
import { CardProgress } from '../card-progress/card-progress';
import {
  ALTER_EGO_DEFAULTS,
  effectiveAlterEgoDesign,
  type AlterEgoSettings,
} from '../../../functions/src/alter-ego-model';
import type { AlterEgoDesignReference } from '../../../functions/src/alter-ego-design-model';
@Component({
  selector: 'app-alter-ego-design-editor',
  standalone: true,
  imports: [FormsModule, CardProgress],
  template: ` <section class="design" aria-labelledby="souvenir-design-title">
    <div class="heading">
      <span class="material-symbols-outlined" aria-hidden="true">palette</span>
      <div>
        <h4 id="souvenir-design-title">Souvenir design</h4>
        <p>Choose the look of the visitor’s finished character card.</p>
      </div>
    </div>
    <div class="choices" role="group" aria-label="Souvenir design options">
      <button
        type="button"
        [class.selected]="!custom()"
        [attr.aria-pressed]="!custom()"
        [disabled]="locked()"
        (click)="restoreDefault()"
      >
        <strong>Current default</strong
        ><span>Classic collectible · gold, burgundy and midnight blue</span>
      </button>
      <button
        type="button"
        [class.selected]="custom()"
        [attr.aria-pressed]="custom()"
        [disabled]="locked()"
        (click)="customize()"
      >
        <strong>Custom design</strong><span>Use a reference image, words, or both</span>
      </button>
    </div>
    @if (!custom()) {
      <figure class="default-preview">
        <img
          src="/assets/alter-ego/default-souvenir.png"
          alt="Default front and back layout with a placeholder portrait and sample character"
        />
        <figcaption>
          Default layout example. Each visitor receives their own generated portrait and fictional
          profile.
        </figcaption>
      </figure>
    } @else {
      <div class="custom-fields">
        <div class="reference">
          <div>
            <strong>Style reference image <small>(optional)</small></strong>
            <p>
              Guide the artwork’s colors, clothing and atmosphere. The visitor’s own photo supplies
              their likeness.
            </p>
          </div>
          @if (referenceImage()) {
            <img
              class="reference-image"
              [src]="referenceImage()"
              alt="Your chosen visual style reference"
            />
          }
          <div class="reference-actions">
            <label class="upload" [class.is-disabled]="locked()"
              ><span class="material-symbols-outlined" aria-hidden="true">add_photo_alternate</span
              >{{ design().reference ? 'Replace reference' : 'Add reference image'
              }}<input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                [disabled]="locked()"
                (change)="chooseFile($event)"
            /></label>
            @if (design().reference) {
              <button class="quiet" type="button" [disabled]="locked()" (click)="removeReference()">
                Remove image
              </button>
            }
          </div>
          <small
            >JPG, PNG or WebP · up to 10 MB. This is separate from the host’s avatar and visitor
            photos.</small
          >
          @if (referenceError()) {
            <p class="error" role="alert">{{ referenceError() }}</p>
            <button class="quiet" type="button" [disabled]="locked()" (click)="loadReference()">
              Retry reference preview
            </button>
          }
        </div>
        <label class="description"
          ><strong
            >Describe the desired look <small>(optional with a reference image)</small></strong
          ><textarea
            rows="4"
            maxlength="1200"
            [disabled]="locked()"
            [ngModel]="settings().portraitStyle"
            (ngModelChange)="describe($event)"
            placeholder="For example: Mona Lisa-inspired Renaissance oil painting, soft light, muted earth tones and a distant landscape. Preserve the visitor’s recognizable features."
          ></textarea
          ><small
            >Use words alone, or explain what to borrow or change from your reference.</small
          ></label
        >
        <label class="frame"
          ><span>Card frame</span
          ><select [disabled]="locked()" [ngModel]="design().frame" (ngModelChange)="frame($event)">
            <option value="match">Coordinate colors with the artwork</option>
            <option value="classic">Keep the classic frame colors</option>
          </select></label
        >
        @if (!settings().portraitStyle.trim() && !design().reference) {
          <p class="hint" role="status">Add a reference image or describe a style before saving.</p>
        }
        <button class="quiet" type="button" [disabled]="locked()" (click)="restoreDefault()">
          Restore current default
        </button>
      </div>
    }
    <div class="test">
      <button
        class="test-button"
        type="button"
        [disabled]="locked() || !valid()"
        (click)="testStyle()"
      >
        <span class="material-symbols-outlined" aria-hidden="true">auto_awesome</span>Test this
        style
      </button>
      <p>
        Creates one sample using Nano Banana and a fictional character. Saving the design does not
        generate an image.
      </p>
    </div>
    @if (referenceLoading()) {
      <app-card-progress
        label="Loading your style reference…"
        detail="Restoring the image saved with this design."
      />
    }
    @if (busy()) {
      <app-card-progress [label]="busyLabel()" [detail]="busyDetail()" />
    }
    @if (error()) {
      <p class="error" role="alert">{{ error() }}</p>
    }
    @if (previewImage()) {
      <figure class="sample">
        <img
          [src]="previewImage()"
          alt="Generated sample showing the front and back of your chosen souvenir design"
        />
        <figcaption>
          Sample character only. Your visitors’ results use their own photos and interview answers.
        </figcaption>
      </figure>
    }
  </section>`,
  styles: [
    `
      :host {
        display: block;
        margin: 22px 0;
      }
      .design {
        border: 1px solid var(--line, #d7dfd9);
        border-radius: 18px;
        padding: 20px;
        background: color-mix(in srgb, var(--surface, #fff) 96%, #c9d8c8);
      }
      .heading {
        display: flex;
        gap: 12px;
        align-items: flex-start;
      }
      .heading > .material-symbols-outlined {
        color: var(--accent, #286347);
        font-size: 26px;
      }
      h4 {
        margin: 0;
        font-size: 1.07rem;
      }
      p {
        color: var(--muted, #66736c);
        font-size: 0.85rem;
        line-height: 1.6;
        margin: 5px 0 0;
      }
      small {
        font-size: 0.76rem;
        color: var(--muted, #66736c);
        line-height: 1.6;
        font-weight: 400;
      }
      button,
      input,
      select,
      textarea {
        font: inherit;
      }
      button,
      .upload {
        cursor: pointer;
      }
      .choices {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 10px;
        margin: 18px 0;
      }
      .choices button {
        text-align: left;
        border: 1px solid var(--line, #d7dfd9);
        border-radius: 12px;
        background: var(--surface, #fff);
        color: var(--text, #182c32);
        padding: 14px;
      }
      .choices button.selected {
        border-color: var(--accent, #286347);
        box-shadow: inset 0 0 0 1px var(--accent, #286347);
        background: color-mix(in srgb, var(--accent, #286347) 7%, var(--surface, #fff));
      }
      .choices strong,
      .choices span {
        display: block;
      }
      .choices span {
        font-size: 0.77rem;
        line-height: 1.55;
        color: var(--muted, #66736c);
        margin-top: 5px;
      }
      .custom-fields {
        display: grid;
        gap: 18px;
      }
      .reference {
        border: 1px dashed var(--line, #c7d2c9);
        padding: 16px;
        border-radius: 12px;
        background: var(--surface, #fff);
      }
      .reference-image {
        display: block;
        max-width: 100%;
        height: 150px;
        object-fit: contain;
        margin: 14px 0;
      }
      .reference-actions {
        display: flex;
        flex-wrap: wrap;
        gap: 12px;
        margin: 14px 0 8px;
        align-items: center;
      }
      .upload {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        min-height: 44px;
        border: 1px solid var(--line, #d7dfd9);
        padding: 9px 12px;
        border-radius: 9px;
        font-weight: 600;
        font-size: 0.84rem;
        position: relative;
      }
      .upload input {
        position: absolute;
        inset: 0;
        opacity: 0;
        width: 100%;
        cursor: pointer;
      }
      .description {
        display: grid;
        gap: 8px;
      }
      textarea,
      select {
        width: 100%;
        box-sizing: border-box;
        border: 1px solid var(--line, #c7d2c9);
        border-radius: 9px;
        background: var(--surface, #fff);
        color: var(--text, #182c32);
        padding: 11px;
        line-height: 1.6;
      }
      .frame {
        display: grid;
        gap: 8px;
        font-size: 0.86rem;
      }
      .quiet {
        border: 0;
        background: transparent;
        color: var(--text, #182c32);
        text-decoration: underline;
        text-underline-offset: 3px;
        font-size: 0.83rem;
        padding: 8px 0;
        text-align: left;
      }
      .test {
        display: flex;
        gap: 15px;
        align-items: center;
        border-top: 1px solid var(--line, #d7dfd9);
        margin-top: 20px;
        padding-top: 18px;
      }
      .test p {
        font-size: 0.76rem;
        margin: 0;
      }
      .test-button {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 8px;
        flex: 0 0 auto;
        border: 0;
        border-radius: 10px;
        background: #286347;
        color: white;
        min-height: 44px;
        padding: 10px 15px;
        font-weight: 600;
      }
      .test-button .material-symbols-outlined {
        font-size: 19px;
      }
      figure {
        margin: 16px 0 0;
      }
      figure img {
        display: block;
        width: 100%;
        height: auto;
        border-radius: 10px;
      }
      figcaption {
        margin-top: 8px;
        color: var(--muted, #66736c);
        font-size: 0.75rem;
        line-height: 1.6;
      }
      .default-preview img {
        max-width: 540px;
      }
      .error {
        color: var(--danger-text, #a12b34);
      }
      .hint {
        padding: 10px;
        border-radius: 8px;
        background: var(--surface, #fff);
      }
      button:disabled,
      .is-disabled {
        opacity: 0.55;
        cursor: wait;
      }
      button:focus-visible,
      textarea:focus-visible,
      select:focus-visible,
      .upload:focus-within {
        outline: 3px solid var(--accent, #286347);
        outline-offset: 3px;
      }
      app-card-progress {
        display: block;
        margin-top: 16px;
      }
      @media (max-width: 560px) {
        .design {
          padding: 16px;
        }
        .choices {
          grid-template-columns: 1fr;
        }
        .test {
          align-items: flex-start;
          flex-direction: column;
        }
      }
    `,
  ],
})
export class AlterEgoDesignEditor implements OnDestroy {
  readonly settings = input.required<AlterEgoSettings>();
  readonly boardId = input.required<string>();
  readonly disabled = input(false);
  readonly settingsChange = output<AlterEgoSettings>();
  private readonly api = inject(AlterEgoService);
  readonly design = computed(() => effectiveAlterEgoDesign(this.settings()));
  readonly custom = computed(() => this.design().mode === 'custom');
  readonly busy = signal(false);
  readonly referenceLoading = signal(false);
  readonly busyLabel = signal('');
  readonly busyDetail = signal('');
  readonly error = signal('');
  readonly referenceError = signal('');
  readonly referenceImage = signal('');
  readonly previewImage = signal('');
  readonly valid = computed(
    () =>
      !this.referenceError() &&
      (!this.custom() || !!(this.settings().portraitStyle.trim() || this.design().reference)),
  );
  readonly locked = computed(() => this.disabled() || this.busy() || this.referenceLoading());
  readonly savingBlocked = computed(() => this.busy() || this.referenceLoading() || !this.valid());
  private destroyed = false;
  private run = 0;
  private referenceRun = 0;
  private loadedKey = '';
  private previewSettings = '';
  constructor() {
    effect(() => {
      const s = this.settings();
      const fingerprint = JSON.stringify([s.title, s.world, s.portraitStyle, s.design]);
      if (fingerprint !== this.previewSettings) {
        this.previewSettings = fingerprint;
        this.previewImage.set('');
        ++this.run;
      }
      const ref = this.design().reference;
      const key = ref ? `${ref.boardId}/${ref.id}` : '';
      if (key !== this.loadedKey) {
        this.loadedKey = key;
        this.referenceImage.set('');
        this.referenceError.set('');
        if (ref) void this.loadReference();
        else {
          ++this.referenceRun;
          this.referenceLoading.set(false);
        }
      }
    });
  }
  private update(next: AlterEgoSettings) {
    this.previewImage.set('');
    this.error.set('');
    ++this.run;
    this.settingsChange.emit(next);
  }
  restoreDefault() {
    if (this.locked()) return;
    this.update({
      ...this.settings(),
      portraitStyle: ALTER_EGO_DEFAULTS.portraitStyle,
      design: { mode: 'default', frame: 'classic' },
    });
  }
  customize() {
    if (this.locked() || this.custom()) return;
    this.update({
      ...this.settings(),
      portraitStyle: '',
      design: { mode: 'custom', frame: 'match' },
    });
  }
  describe(value: string) {
    this.update({ ...this.settings(), portraitStyle: value.slice(0, 1200) });
  }
  frame(frame: 'classic' | 'match') {
    this.update({ ...this.settings(), design: { ...this.design(), mode: 'custom', frame } });
  }
  removeReference() {
    if (this.locked()) return;
    const { reference, ...design } = this.design();
    this.referenceImage.set('');
    this.referenceError.set('');
    this.update({ ...this.settings(), design: { ...design, mode: 'custom' } });
  }
  async loadReference() {
    const attempt = ++this.referenceRun;
    if (!this.design().reference) return;
    this.referenceLoading.set(true);
    try {
      const r = await this.api.call<{ image: string }>('alterEgoDesign', {
        action: 'read',
        boardId: this.boardId(),
        settings: this.settings(),
      });
      if (!this.destroyed && attempt === this.referenceRun) {
        this.referenceImage.set(r.image);
        this.referenceError.set('');
      }
    } catch {
      if (!this.destroyed && attempt === this.referenceRun)
        this.referenceError.set(
          'This reference could not be loaded. Retry, replace it, or restore the default.',
        );
    } finally {
      if (!this.destroyed && attempt === this.referenceRun) this.referenceLoading.set(false);
    }
  }
  async chooseFile(event: Event) {
    const el = event.target as HTMLInputElement;
    const file = el.files?.[0];
    el.value = '';
    if (file) await this.upload(file);
  }
  async upload(file: File) {
    if (this.locked()) return;
    if (
      !['image/jpeg', 'image/png', 'image/webp'].includes(file.type) ||
      !file.size ||
      file.size > 10 * 1024 * 1024
    ) {
      this.error.set('Choose a JPG, PNG or WebP image up to 10 MB.');
      return;
    }
    this.busy.set(true);
    this.busyLabel.set('Preparing your style reference…');
    this.busyDetail.set(
      'Uploading and preparing the image. Your current design is kept until this succeeds.',
    );
    this.error.set('');
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
        reader.onerror = () => reject(new Error());
        reader.readAsDataURL(file);
      });
      const r = await this.api.call<{ reference: AlterEgoDesignReference; image: string }>(
        'alterEgoDesign',
        { action: 'upload', boardId: this.boardId(), base64 },
      );
      if (this.destroyed) return;
      this.loadedKey = `${r.reference.boardId}/${r.reference.id}`;
      this.referenceImage.set(r.image);
      this.referenceError.set('');
      this.update({
        ...this.settings(),
        design: { ...this.design(), mode: 'custom', reference: r.reference },
      });
    } catch {
      if (!this.destroyed)
        this.error.set(
          'The reference could not be uploaded. Your previous design is kept. Try again.',
        );
    } finally {
      if (!this.destroyed) this.busy.set(false);
    }
  }
  async testStyle() {
    if (this.locked() || !this.valid()) return;
    this.busy.set(true);
    this.error.set('');
    this.previewImage.set('');
    this.busyLabel.set('Creating your sample character…');
    this.busyDetail.set(
      'Nano Banana is creating the artwork, then LivingWiki will prepare both sides. This can take a minute.',
    );
    const attempt = ++this.run;
    try {
      const r = await this.api.call<{ image: string }>('alterEgoDesign', {
        action: 'preview',
        boardId: this.boardId(),
        settings: this.settings(),
      });
      if (!this.destroyed && attempt === this.run) this.previewImage.set(r.image);
    } catch {
      if (!this.destroyed && attempt === this.run)
        this.error.set(
          'The sample could not be created. Your design is saved in this draft; you can retry.',
        );
    } finally {
      if (!this.destroyed) this.busy.set(false);
    }
  }
  ngOnDestroy() {
    this.destroyed = true;
    ++this.run;
    ++this.referenceRun;
  }
}
