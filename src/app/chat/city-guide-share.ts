import {
  Component,
  ElementRef,
  HostListener,
  LOCALE_ID,
  OnDestroy,
  ViewChild,
  computed,
  inject,
  input,
  signal,
} from '@angular/core';
import { trapCardDialogFocus } from '../boards/card-dialog-focus';
import { generateQrSvg, generateQrSvgDataUrl } from '../qr-code';
import { prepareShareLink, shareLinkUrl } from '../share-links';
import { cityGuideUrl, type CityGuideShareMode } from './city-guide-links';

@Component({
  selector: 'app-city-guide-share',
  templateUrl: './city-guide-share.html',
  styleUrl: './city-guide-share.css',
})
export class CityGuideShare implements OnDestroy {
  readonly slug = input.required<string>();
  readonly city = input.required<string>();
  readonly guideName = input('Picamo');
  readonly locale = inject(LOCALE_ID);
  readonly opened = signal(false);
  readonly mode = signal<CityGuideShareMode>('voice');
  readonly busy = signal(false);
  readonly feedback = signal('');
  readonly destination = computed(() => cityGuideUrl(this.slug(), this.mode(), this.locale));
  readonly url = computed(() =>
    this.opened() ? shareLinkUrl(this.destination()) : this.destination(),
  );
  readonly qrImage = computed(() => (this.opened() ? generateQrSvgDataUrl(this.url()) : ''));
  readonly title = computed(() =>
    this.mode() === 'voice'
      ? `Talk to ${this.guideName()}, your ${this.city()} city guide | LivingWiki`
      : `Explore ${this.city()} | LivingWiki`,
  );
  readonly socials = computed(() => {
    const url = encodeURIComponent(this.url()),
      title = encodeURIComponent(this.title());
    return [
      { name: 'Facebook', href: `https://www.facebook.com/sharer/sharer.php?u=${url}` },
      { name: 'X', href: `https://twitter.com/intent/tweet?text=${title}&url=${url}` },
      {
        name: 'WhatsApp',
        href: `https://wa.me/?text=${encodeURIComponent(this.title() + '\n' + this.url())}`,
      },
      { name: 'LinkedIn', href: `https://www.linkedin.com/sharing/share-offsite/?url=${url}` },
      { name: 'Email', href: `mailto:?subject=${title}&body=${url}` },
    ];
  });
  @ViewChild('closeButton') private closeButton?: ElementRef<HTMLButtonElement>;
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);
  private previousFocus: HTMLElement | null = null;
  private destroyed = false;
  open(): void {
    if (!this.destination()) return;
    this.previousFocus = document.activeElement as HTMLElement | null;
    this.feedback.set('');
    this.opened.set(true);
    setTimeout(() => {
      if (this.opened() && !this.destroyed) this.closeButton?.nativeElement.focus();
    });
  }
  close(): void {
    this.opened.set(false);
    this.feedback.set('');
    this.previousFocus?.focus();
  }
  select(mode: CityGuideShareMode): void {
    if (!this.busy()) {
      this.mode.set(mode);
      this.feedback.set('');
    }
  }
  @HostListener('document:keydown', ['$event'])
  keydown(event: KeyboardEvent): void {
    if (!this.opened()) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      this.close();
    } else if (event.key === 'Tab') {
      const root = this.element.nativeElement.querySelector<HTMLElement>('.dialog');
      if (root) trapCardDialogFocus(event, root);
    }
  }
  async copy(): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.feedback.set('');
    const destination = this.destination();
    try {
      const url = await prepareShareLink(destination);
      if (this.destroyed || !this.opened() || destination !== this.destination()) return;
      let copied = false;
      try {
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(url);
          copied = true;
        }
      } catch {}
      if (!copied) {
        const field = document.createElement('textarea');
        field.value = url;
        field.readOnly = true;
        field.style.position = 'fixed';
        field.style.opacity = '0';
        this.element.nativeElement.querySelector('.dialog')?.appendChild(field);
        field.select();
        copied = document.execCommand('copy');
        field.remove();
      }
      if (!this.destroyed && this.opened())
        this.feedback.set(
          copied
            ? $localize`City link copied.`
            : $localize`Copy failed. Select the link above to copy it.`,
        );
    } catch {
      if (!this.destroyed)
        this.feedback.set($localize`Copy failed. Select the link above to copy it.`);
    } finally {
      if (!this.destroyed) this.busy.set(false);
    }
  }
  async share(): Promise<void> {
    if (this.busy()) return;
    if (!navigator.share) {
      await this.copy();
      return;
    }
    this.busy.set(true);
    this.feedback.set('');
    try {
      await navigator.share({ title: this.title(), url: this.url() });
      if (!this.destroyed && this.opened())
        this.feedback.set($localize`Link handed to your device’s share menu.`);
    } catch (error) {
      if (!this.destroyed && this.opened())
        this.feedback.set(
          (error as { name?: string })?.name === 'AbortError'
            ? $localize`Sharing cancelled.`
            : $localize`Could not open sharing. Use Copy link or the social buttons.`,
        );
    } finally {
      if (!this.destroyed) this.busy.set(false);
    }
  }
  async download(format: 'png' | 'svg'): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.feedback.set('');
    const destination = this.destination(),
      mode = this.mode(),
      slug = this.slug();
    try {
      const url = await prepareShareLink(destination);
      if (this.destroyed || !this.opened() || destination !== this.destination()) return;
      const svg = generateQrSvg(url);
      let blob: Blob | null = new Blob([svg], { type: 'image/svg+xml' });
      if (format === 'png') {
        const image = new Image();
        image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
        await image.decode();
        const canvas = document.createElement('canvas');
        canvas.width = 1200;
        canvas.height = 1200;
        const ctx = canvas.getContext('2d');
        if (!ctx) throw Error('Canvas unavailable');
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(image, 0, 0, 1200, 1200);
        blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
      }
      if (!blob) throw Error('QR unavailable');
      if (this.destroyed || !this.opened() || destination !== this.destination()) return;
      const objectUrl = URL.createObjectURL(blob),
        anchor = document.createElement('a');
      anchor.href = objectUrl;
      anchor.download = `livingwiki-${slug}-${mode}-qr.${format}`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(objectUrl), 30000);
      this.feedback.set($localize`QR code downloaded.`);
    } catch {
      if (!this.destroyed && this.opened())
        this.feedback.set($localize`QR download failed. Please retry or choose SVG.`);
    } finally {
      if (!this.destroyed) this.busy.set(false);
    }
  }
  ngOnDestroy(): void {
    this.destroyed = true;
  }
}
