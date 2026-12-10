import {
  Component,
  ElementRef,
  HostListener,
  OnDestroy,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { trapCardDialogFocus } from '../boards/card-dialog-focus';
import { CardProgress } from '../card-progress/card-progress';
export type AlterEgoShareImages = {
  front: string;
  back: string;
  combined?: string;
  shareUrl?: string;
};
export type AlterEgoShareSide = 'front' | 'back' | 'both';
export function safeAlterEgoShareUrl(value: unknown): string {
  if (typeof value !== 'string') return '';
  try {
    const url = new URL(value);
    return url.origin === 'https://www.livingwiki.com' &&
      /^\/share\/alter-ego\/[A-Za-z0-9_-]{1,180}$/.test(url.pathname) &&
      !url.search &&
      !url.hash
      ? url.href
      : '';
  } catch {
    return '';
  }
}
export function alterEgoSocialLinks(url: string, caption: string) {
  const link = safeAlterEgoShareUrl(url),
    u = encodeURIComponent(link),
    text = encodeURIComponent(caption);
  return link
    ? [
        { name: 'Facebook', href: `https://www.facebook.com/sharer/sharer.php?u=${u}` },
        { name: 'X', href: `https://twitter.com/intent/tweet?text=${text}&url=${u}` },
        { name: 'LinkedIn', href: `https://www.linkedin.com/sharing/share-offsite/?url=${u}` },
        {
          name: 'WhatsApp',
          href: `https://wa.me/?text=${encodeURIComponent(caption + '\n' + link)}`,
        },
        { name: 'Reddit', href: `https://www.reddit.com/submit?url=${u}&title=${text}` },
        {
          name: 'Email',
          href: `mailto:?subject=${text}&body=${encodeURIComponent(caption + '\n' + link)}`,
        },
      ]
    : [];
}
async function imageBlob(url: string): Promise<Blob> {
  if (!/^data:image\/(png|jpeg|webp);base64,/.test(url)) throw Error('Invalid image');
  const blob = await (await fetch(url)).blob();
  if (!blob.size) throw Error('Empty image');
  return blob;
}
/** Combine already-rendered sides, retaining all text, proportions and LivingWiki logos. */
export async function combineAlterEgoShareImages(images: AlterEgoShareImages): Promise<Blob> {
  if (images.combined) return imageBlob(images.combined);
  const sides = await Promise.all(
    [images.front, images.back].map(
      (src) =>
        new Promise<HTMLImageElement>((resolve, reject) => {
          const image = new Image();
          image.onload = () => resolve(image);
          image.onerror = reject;
          image.src = src;
        }),
    ),
  );
  const canvas = document.createElement('canvas');
  canvas.width = 1488;
  canvas.height = 1048;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw Error('Canvas unavailable');
  ctx.fillStyle = '#f5f0e7';
  ctx.fillRect(0, 0, 1488, 1048);
  sides.forEach((image, i) => ctx.drawImage(image, 16 + i * 736, 24, 720, 1000));
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(Error('Image unavailable'))),
      'image/png',
    ),
  );
}
@Component({
  selector: 'app-alter-ego-share',
  standalone: true,
  imports: [CardProgress],
  template: `
    <button type="button" class="share-trigger" [disabled]="disabled()" (click)="open()">
      <span class="material-symbols-outlined" aria-hidden="true">ios_share</span> Share
    </button>
    @if (opened()) {
      <div class="share-backdrop" (click)="close()">
        <section
          class="share-dialog"
          role="dialog"
          aria-modal="true"
          aria-labelledby="ego-share-heading"
          (keydown.escape)="$event.stopPropagation(); close()"
          (click)="$event.stopPropagation()"
        >
          <button
            type="button"
            class="close"
            #closeButton
            aria-label="Close character sharing"
            (click)="close()"
          >
            ×
          </button>
          <p class="eyebrow">LIVINGWIKI · ALTER EGO</p>
          <h2 id="ego-share-heading">Share your character</h2>
          <p class="intro">Choose the image you want to send.</p>
          <div class="choices" role="group" aria-label="Image to share">
            @for (option of options; track option.value) {
              <button
                type="button"
                [attr.aria-pressed]="side() === option.value"
                (click)="select(option.value)"
                [disabled]="preparing() || sharing()"
              >
                {{ option.label }}
              </button>
            }
          </div>
          @if (preparing()) {
            <app-card-progress
              label="Preparing your share image…"
              detail="Loading the full-size card and preserving both sides."
            />
          }
          @if (prepared(); as file) {
            <img class="preview" [src]="preview()" [alt]="'Share preview: ' + sideLabel()" /><button
              type="button"
              class="primary"
              [disabled]="sharing()"
              (click)="shareImage()"
            >
              {{ sharing() ? 'Opening sharing…' : 'Share image' }}
            </button>
            <p class="hint">
              Choose an app from your device’s share menu. Available apps depend on your device.
            </p>
            <div class="exports">
              <button type="button" (click)="download()" [disabled]="sharing()">
                Download {{ sideLabel().toLowerCase() }}</button
              ><button type="button" (click)="copyCaption()">Copy caption</button>
            </div>
          }
          @if (error()) {
            <p role="alert" class="error">{{ error() }}</p>
            <button type="button" [disabled]="preparing()" (click)="prepare()">
              Retry preparing image
            </button>
          }
          @if (feedback()) {
            <p role="status" class="feedback">{{ feedback() }}</p>
          }
          <div class="link-section">
            <h3>Share a link</h3>
            @if (publicUrl()) {
              <p>
                The link opens this lasting board card. These buttons share the link with an image
                preview.
              </p>
              <div class="socials">
                @for (platform of platforms(); track platform.name) {
                  <a [href]="platform.href" target="_blank" rel="noopener noreferrer">{{
                    platform.name
                  }}</a>
                }
              </div>
              <button type="button" (click)="copyLink()">Copy card link</button>
            } @else {
              <p>
                This card has no public sharing link. You can still share or download its image.
                Board access stays unchanged.
              </p>
            }
          </div>
          <p class="hint">
            For Instagram or TikTok, share the image through your device’s menu, or download it and
            upload it in the app. Shared image files are static; visitors can flip the card on
            LivingWiki.
          </p>
        </section>
      </div>
    }
  `,
  styles: [
    `
      :host {
        display: inline-block;
      }
      button,
      a {
        font: inherit;
      }
      .share-trigger {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 7px;
        padding: 10px 14px;
        border: 1px solid var(--border, #d4dfd7);
        border-radius: 16px;
        background: var(--surface, #fff);
        color: var(--text, #193b2d);
        cursor: pointer;
      }
      button:disabled {
        opacity: 0.55;
        cursor: wait;
      }
      button:focus-visible,
      a:focus-visible {
        outline: 3px solid #76b38b;
        outline-offset: 3px;
      }
      .share-backdrop {
        position: fixed;
        inset: 0;
        z-index: 1600;
        background: #08180de0;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 20px;
        text-align: center;
      }
      .share-dialog {
        position: relative;
        width: min(100%, 580px);
        max-height: 90dvh;
        overflow: auto;
        background: var(--surface, #fffdf9);
        color: var(--text, #193b2d);
        border-radius: 26px;
        padding: 28px;
        box-sizing: border-box;
        box-shadow: 0 25px 80px #0004;
      }
      .close {
        position: absolute;
        right: 12px;
        top: 12px;
        border: 0;
        background: transparent;
        color: inherit;
        font-size: 30px;
        cursor: pointer;
      }
      .eyebrow {
        font-size: 10px;
        letter-spacing: 0.16em;
        opacity: 0.7;
        padding-right: 22px;
      }
      h2 {
        font:
          700 30px Georgia,
          serif;
        margin: 10px 0;
      }
      h3 {
        font-size: 16px;
        margin-bottom: 8px;
      }
      .intro,
      .hint,
      .link-section p {
        font-size: 13px;
        line-height: 1.55;
      }
      .choices,
      .exports,
      .socials {
        display: flex;
        gap: 8px;
        justify-content: center;
        flex-wrap: wrap;
      }
      .choices {
        margin: 18px 0;
      }
      .choices button,
      .exports button,
      .socials a,
      .link-section > button {
        border: 1px solid var(--border, #d4dfd7);
        border-radius: 14px;
        background: transparent;
        color: inherit;
        padding: 10px 14px;
        cursor: pointer;
        text-decoration: none;
        font-size: 13px;
      }
      .choices [aria-pressed='true'] {
        background: #216040;
        color: white;
        border-color: #216040;
      }
      .preview {
        display: block;
        max-height: 300px;
        max-width: 100%;
        width: auto;
        height: auto;
        object-fit: contain;
        margin: 16px auto;
        border-radius: 12px;
      }
      .primary {
        display: block;
        width: 100%;
        border: 0;
        border-radius: 16px;
        padding: 14px;
        background: #216040;
        color: white;
        font-weight: 700;
        cursor: pointer;
      }
      .exports {
        margin: 14px 0;
      }
      .socials {
        margin: 12px 0;
      }
      .link-section {
        border-top: 1px solid var(--border, #d4dfd7);
        margin-top: 22px;
        padding-top: 6px;
      }
      .hint {
        opacity: 0.75;
      }
      .error {
        color: #ac3333;
      }
      .feedback {
        padding: 12px;
        background: #21604012;
        border-radius: 12px;
        font-size: 13px;
      }
      @media (max-width: 520px) {
        .share-backdrop {
          padding: 10px;
        }
        .share-dialog {
          padding: 22px 18px;
        }
        .preview {
          max-height: 260px;
        }
      }
    `,
  ],
})
export class AlterEgoShare implements OnDestroy {
  images = input<AlterEgoShareImages | null>(null);
  loadImages = input<(() => Promise<AlterEgoShareImages>) | null>(null);
  title = input('My Alter Ego');
  link = input('');
  disabled = input(false);
  opened = signal(false);
  side = signal<AlterEgoShareSide>('front');
  preparing = signal(false);
  sharing = signal(false);
  prepared = signal<File | null>(null);
  preview = signal('');
  error = signal('');
  feedback = signal('');
  resolvedLink = signal<string | null>(null);
  publicUrl = computed(() => safeAlterEgoShareUrl(this.resolvedLink() ?? this.link()));
  caption = computed(() => `${this.title()} — an Alter Ego character card, made with LivingWiki.`);
  shareCaption = computed(() => [this.caption(), this.publicUrl()].filter(Boolean).join('\n'));
  platforms = computed(() => alterEgoSocialLinks(this.publicUrl(), this.caption()));
  options = [
    { value: 'front' as const, label: 'Front' },
    { value: 'back' as const, label: 'Back' },
    { value: 'both' as const, label: 'Both sides' },
  ];
  sideLabel = computed(() => this.options.find((o) => o.value === this.side())!.label);
  private element = inject<ElementRef<HTMLElement>>(ElementRef);
  private closeButton = viewChild<ElementRef<HTMLButtonElement>>('closeButton');
  private previousFocus: HTMLElement | null = null;
  private loaded: AlterEgoShareImages | null = null;
  private files = new Map<AlterEgoShareSide, File>();
  private run = 0;
  private destroyed = false;
  constructor() {
    effect(() => {
      const images = this.images(),
        loader = this.loadImages();
      untracked(() => {
        this.loaded = images;
        this.files.clear();
        ++this.run;
        this.preparing.set(false);
        this.prepared.set(null);
        this.releasePreview();
        this.resolvedLink.set(null);
        if (this.opened()) void this.prepare();
      });
    });
  }
  open() {
    if (this.disabled()) return;
    this.previousFocus =
      typeof document === 'undefined' ? null : (document.activeElement as HTMLElement);
    this.opened.set(true);
    this.feedback.set('');
    setTimeout(() => this.closeButton()?.nativeElement.focus());
    return this.prepare();
  }
  close() {
    this.opened.set(false);
    ++this.run;
    this.preparing.set(false);
    this.sharing.set(false);
    this.error.set('');
    this.releasePreview();
    this.previousFocus?.focus();
  }
  select(side: AlterEgoShareSide) {
    if (this.preparing() || this.sharing()) return;
    this.side.set(side);
    this.feedback.set('');
    return this.prepare();
  }
  async prepare() {
    const attempt = ++this.run,
      side = this.side();
    this.preparing.set(true);
    this.error.set('');
    this.prepared.set(null);
    this.releasePreview();
    try {
      const images = this.loaded || this.images() || (await this.loadImages()?.());
      if (!images) throw Error('Images unavailable');
      const file =
        this.files.get(side) ||
        new File(
          [
            side === 'both'
              ? await combineAlterEgoShareImages(images)
              : await imageBlob(images[side]),
          ],
          `livingwiki-alter-ego-${side}.${side === 'both' || (side === 'front' ? images.front : images.back).startsWith('data:image/png') ? 'png' : 'jpg'}`,
          {
            type:
              side === 'both'
                ? 'image/png'
                : (side === 'front' ? images.front : images.back).startsWith('data:image/png')
                  ? 'image/png'
                  : 'image/jpeg',
          },
        );
      if (this.destroyed || attempt !== this.run || !this.opened()) return;
      this.loaded = images;
      this.resolvedLink.set(
        images.shareUrl === undefined ? null : safeAlterEgoShareUrl(images.shareUrl),
      );
      this.files.set(side, file);
      this.prepared.set(file);
      this.preview.set(URL.createObjectURL(file));
    } catch {
      if (!this.destroyed && attempt === this.run)
        this.error.set('The share image could not be prepared. Please retry.');
    } finally {
      if (!this.destroyed && attempt === this.run) this.preparing.set(false);
    }
  }
  async shareImage() {
    const file = this.prepared();
    if (!file || this.sharing()) return;
    this.feedback.set('');
    let supported = false;
    try {
      supported = !!navigator.share && !!navigator.canShare?.({ files: [file] });
    } catch {}
    if (!supported) {
      this.download();
      this.feedback.set(
        'Image downloaded. Upload it to your social app; use Copy caption if you want to include the text.',
      );
      return;
    }
    this.sharing.set(true);
    const run = this.run;
    try {
      await navigator.share({ files: [file], title: this.title(), text: this.shareCaption() });
      if (!this.destroyed && run === this.run)
        this.feedback.set(
          'Image handed to your device’s share menu. Complete sharing in the selected app.',
        );
    } catch (error) {
      if (!this.destroyed && run === this.run) {
        if ((error as { name?: string })?.name === 'AbortError')
          this.feedback.set('Sharing cancelled.');
        else
          this.feedback.set(
            'The share menu could not open. Use Download image and upload it in your social app.',
          );
      }
    } finally {
      if (!this.destroyed && run === this.run) this.sharing.set(false);
    }
  }
  download() {
    const file = this.prepared();
    if (!file) return;
    const url = URL.createObjectURL(file);
    const a = document.createElement('a');
    a.href = url;
    a.download = file.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    this.feedback.set('Image downloaded. You can upload it in your social app.');
  }
  async copyCaption() {
    await this.copy(this.shareCaption(), 'Caption copied.');
  }
  async copyLink() {
    if (this.publicUrl()) await this.copy(this.publicUrl(), 'Public card link copied.');
  }
  private async copy(text: string, message: string) {
    try {
      if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(text);
      else {
        const field = document.createElement('textarea');
        field.value = text;
        field.style.position = 'fixed';
        field.style.opacity = '0';
        document.body.appendChild(field);
        field.select();
        const copied = document.execCommand('copy');
        field.remove();
        if (!copied) throw Error('Copy failed');
      }
      if (!this.destroyed) this.feedback.set(message);
    } catch {
      if (!this.destroyed) this.feedback.set('Copy could not complete. Please try again.');
    }
  }
  private releasePreview() {
    const preview = this.preview();
    if (preview) URL.revokeObjectURL(preview);
    this.preview.set('');
  }
  @HostListener('document:keydown', ['$event']) keydown(event: KeyboardEvent) {
    if (!this.opened()) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      this.close();
    } else if (event.key === 'Tab') {
      const root = this.element.nativeElement.querySelector<HTMLElement>('.share-dialog');
      if (root) trapCardDialogFocus(event, root);
    }
  }
  ngOnDestroy() {
    this.destroyed = true;
    ++this.run;
    this.releasePreview();
  }
}
