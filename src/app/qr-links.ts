import { signal, type WritableSignal } from '@angular/core';
import { isShortQrLink, QR_LINK_PREFIX, qrLinkDestination } from '../../functions/src/qr-link-model';

type LinkResolver = (destination: string) => Promise<string>;
type LinkEntry = { url: WritableSignal<string>; pending?: Promise<string>; timer?: ReturnType<typeof setTimeout> };

/** One registry for every QR surface, including badges, cards and exports. */
export class QrLinkCache {
  private readonly entries = new Map<string, LinkEntry>();

  constructor(private readonly resolve: LinkResolver) {}

  private entry(content: string): LinkEntry | null {
    if (content.length <= QR_LINK_PREFIX.length + 12 || !qrLinkDestination(content)) return null;
    let entry = this.entries.get(content);
    if (!entry) {
      entry = { url: signal(content) };
      this.entries.set(content, entry);
    }
    return entry;
  }

  /** Reactive previews stay scannable while the persistent mapping is prepared. */
  content(content: string): string {
    const entry = this.entry(content);
    if (!entry) return content;
    if (!entry.pending && !entry.timer) {
      // Avoid firing requests during synchronous rendering / a computed write.
      entry.timer = setTimeout(() => { void this.prepare(content); }, 300);
    }
    return entry.url();
  }

  /** Exports wait for registration before taking their one-time QR snapshot. */
  prepare(content: string): Promise<string> {
    const entry = this.entry(content);
    if (!entry) return Promise.resolve(content);
    if (entry.timer) { clearTimeout(entry.timer); entry.timer = undefined; }
    entry.pending ??= Promise.resolve().then(() => this.resolve(content)).then((url) => {
      const result = isShortQrLink(url) && url.length < content.length ? url : content;
      entry.url.set(result);
      return result;
    }).catch(() => content); // Offline or unavailable: preserve the working original.
    return entry.pending;
  }
}

// Enabled only by the browser entry point; SSR and isolated renderers remain pure.
let cache: QrLinkCache | undefined;

export function configureQrLinks(resolve?: LinkResolver): void {
  cache = resolve ? new QrLinkCache(resolve) : undefined;
}

export function qrContent(content: string): string {
  return cache?.content(content) ?? content;
}

export function prepareQrContent(content: string): Promise<string> {
  return cache?.prepare(content) ?? Promise.resolve(content);
}
