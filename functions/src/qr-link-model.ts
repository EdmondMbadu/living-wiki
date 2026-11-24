/** Shared by the QR renderer and redirect service. Keep this module browser-safe. */
export const QR_LINK_PREFIX = 'https://www.livingwiki.com/q/';
export const QR_LINK_ID_PATTERN = /^[A-Za-z0-9_-]{12}(?:[A-Za-z0-9_-]{4})?$/;

/** Non-URLs and device-local destinations must keep their original QR payload. */
export function qrLinkDestination(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 4096 || /[\u0000-\u0020\u007f]/.test(value)) return null;
  try {
    const url = new URL(value);
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return null;
    const host = url.hostname.toLowerCase();
    if (!host.includes('.') || host.endsWith('.localhost') || host.endsWith('.local')
      || host.endsWith('.internal') || /^(?:127|10|0)\./.test(host)
      || /^192\.168\./.test(host) || /^169\.254\./.test(host)
      || /^172\.(?:1[6-9]|2\d|3[01])\./.test(host)) return null;
    if (['livingwiki.com', 'www.livingwiki.com'].includes(host) && url.pathname.startsWith('/q/')) return null;
    // Keep the exact query, fragment, encoding and locale; they can affect navigation.
    return value;
  } catch {
    return null;
  }
}

export function isShortQrLink(value: unknown): value is string {
  return typeof value === 'string' && value.startsWith(QR_LINK_PREFIX)
    && QR_LINK_ID_PATTERN.test(value.slice(QR_LINK_PREFIX.length));
}
