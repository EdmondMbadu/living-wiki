/** Shared, provider-independent sponsorship data. Treat configured wording as literal copy. */
import { qrLinkDestination } from './qr-link-model';

export type SponsorBannerAsset = { imageUrl: string; storagePath: string; width: number; height: number };
export type SponsorBanner = SponsorBannerAsset & { url: string };
export type Sponsorship = { name: string; message: string; banner?: SponsorBanner };
export type SponsorshipChoice = { mode: 'inherit' | 'off' } | ({ mode: 'custom' } & Sponsorship);
export const SPONSOR_BANNER_MAX_BYTES = 10 * 1024 * 1024;
export const SPONSOR_BANNER_ACCEPT = 'image/png,image/jpeg,image/webp,image/gif,image/svg+xml,image/avif,image/bmp,image/tiff,image/heic,image/heif,image/x-icon,image/vnd.microsoft.icon,.png,.apng,.jpg,.jpeg,.jpe,.jfif,.webp,.gif,.svg,.avif,.bmp,.tif,.tiff,.heic,.heif,.ico';
/** Some browsers omit or generalize image MIME types; the decoder verifies the actual bytes. */
export function sponsorBannerFileError(file: { name: string; type: string; size: number }): string | null {
  const type = file.type.toLowerCase();
  const supported = /^image\/(png|apng|jpeg|jpg|pjpeg|webp|gif|svg\+xml|avif|bmp|x-bmp|x-ms-bmp|tiff|x-tiff|heic(?:-sequence)?|heif(?:-sequence)?|x-icon|vnd\.microsoft\.icon)$/.test(type)
    || ((!type || type === 'application/octet-stream') && /\.(png|apng|jpe?g|jpe|jfif|webp|gif|svg|avif|bmp|tiff?|hei[cf]|ico)$/i.test(file.name));
  return supported && file.size > 0 && file.size <= SPONSOR_BANNER_MAX_BYTES
    ? null : 'Choose a common image format up to 10 MB (JPG, PNG, WebP, GIF, SVG, AVIF, BMP, TIFF, HEIC/HEIF, or ICO).';
}
export function sponsorHttpsUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const url = qrLinkDestination(value.trim());
  if (!url || !url.startsWith('https://')) return null;
  const parsed = new URL(url);
  if (['livingwiki.com', 'www.livingwiki.com'].includes(parsed.hostname) && parsed.pathname.startsWith('/sponsor-click/')) return null;
  return url;
}
export function normalizeSponsorBannerAsset(value: unknown): SponsorBannerAsset | null {
  if (!value || typeof value !== 'object') return null;
  const data = value as Record<string, unknown>;
  const imageUrl = sponsorHttpsUrl(data['imageUrl']);
  const storagePath = typeof data['storagePath'] === 'string' ? data['storagePath'] : '';
  const width = data['width'], height = data['height'];
  if (!imageUrl || !/^sponsor-banners\/[A-Za-z0-9_-]+\/[a-f0-9]{64}\.png$/.test(storagePath)
    || typeof width !== 'number' || typeof height !== 'number'
    || !Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || width > 2400 || height > 2400) return null;
  return { imageUrl, storagePath, width, height };
}
export function normalizeSponsorBanner(value: unknown): SponsorBanner | null {
  const asset = normalizeSponsorBannerAsset(value);
  const url = sponsorHttpsUrl(value && typeof value === 'object' ? (value as Record<string, unknown>)['url'] : null);
  return asset && url ? { ...asset, url } : null;
}
export function normalizeSponsorship(value: unknown): Sponsorship | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const data = value as Record<string, unknown>;
  if (typeof data['name'] !== 'string' || typeof data['message'] !== 'string') return null;
  const name = data['name'].trim(), message = data['message'].trim();
  if (!name || name.length > 120 || !message || message.length > 500) return null;
  const banner = normalizeSponsorBanner(data['banner']);
  return { name, message, ...(banner ? { banner } : {}) };
}
export function normalizeSponsorshipChoice(value: unknown): SponsorshipChoice {
  const data = value && typeof value === 'object' ? value as Record<string, unknown> : {};
  if (data['mode'] === 'off') return { mode: 'off' };
  if (data['mode'] === 'custom') {
    const sponsor = normalizeSponsorship(data);
    return sponsor ? { mode: 'custom', ...sponsor } : { mode: 'off' };
  }
  return { mode: 'inherit' };
}
export function resolveSponsorship(board: unknown, choice: unknown): Sponsorship | null {
  const normalized = normalizeSponsorshipChoice(choice);
  return normalized.mode === 'off' ? null : normalized.mode === 'custom'
    ? normalizeSponsorship(normalized) : normalizeSponsorship(board);
}
/** The caller supplies a server-issued tracking URL; editor previews use the destination directly. */
export function sponsorBannerEmail(sponsor: Sponsorship | null, trackingUrl?: string, label = 'Visit {sponsor}') {
  const banner = normalizeSponsorBanner(sponsor?.banner);
  if (!sponsor || !banner) return { text: '', html: '' };
  const escape = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const url = trackingUrl && /^https:\/\/www\.livingwiki\.com\/sponsor-click\/[a-f0-9]{64}$/.test(trackingUrl) ? trackingUrl : banner.url;
  const title = label.replace('{sponsor}', () => sponsor.name);
  return {
    text: `\n${title}: ${url}\n`,
    html: `<div style="border-top:1px solid #e0e5e0;margin-top:24px;padding:24px 16px;text-align:center;background:#ffffff;"><a href="${escape(url)}" style="display:block;text-decoration:none;"><img src="${escape(banner.imageUrl)}" alt="${escape(sponsor.name)}" width="${Math.min(600, banner.width)}" style="display:block;width:100%;max-width:${Math.min(600, banner.width)}px;height:auto;margin:0 auto;border:0;"></a><p style="margin:12px 0 0;font:14px/1.5 Arial,Helvetica,sans-serif;"><a href="${escape(url)}" style="color:#3659ce;text-decoration:underline;">${escape(title)}</a></p></div>`,
  };
}
export function sponsorshipEmail(sponsor: Sponsorship | null, heading = 'Sponsorship acknowledgement'): { text: string; html: string } {
  if (!sponsor) return { text: '', html: '' };
  const escape = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  return { text: `\n${heading}\n${sponsor.message}\n`, html: `<div style="border-top:1px solid #dde5df;margin-top:24px;padding-top:18px;color:#526057;font-size:14px;line-height:1.6;"><strong>${escape(heading)}</strong><p>${escape(sponsor.message)}</p></div>` };
}
