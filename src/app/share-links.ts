import { prepareQrContent, qrContent } from './qr-links';

/** Sharing and QR codes reuse the same permanent mapping and reactive cache. */
export function shareLinkUrl(destination: string, preserveCustomUrl = false): string {
  return preserveCustomUrl ? destination : qrContent(destination);
}

/** Copy actions wait for registration; unavailable shortening keeps the original. */
export function prepareShareLink(destination: string, preserveCustomUrl = false): Promise<string> {
  return preserveCustomUrl ? Promise.resolve(destination) : prepareQrContent(destination);
}
