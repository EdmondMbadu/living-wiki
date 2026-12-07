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
/** One acknowledgement and one proportionate image; previews use the destination directly. */
export function sponsorBannerEmail(sponsor: Sponsorship | null, trackingUrl?: string, label = 'Visit sponsor', heading = 'Supported by') {
  const banner = normalizeSponsorBanner(sponsor?.banner);
  if (!sponsor || !banner) return { text: '', html: '' };
  return renderSponsorFooter(sponsor, banner, trackingUrl, label, heading);
}
function renderSponsorFooter(sponsor: Sponsorship, banner: SponsorBanner | null, trackingUrl: string | undefined, label: string, heading: string) {
  const escape = (value: string) => value.replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]!);
  const url = banner ? trackingUrl && /^https:\/\/www\.livingwiki\.com\/sponsor-click\/[a-f0-9]{64}$/.test(trackingUrl) ? trackingUrl : banner.url : '';
  const title = label.replace('{sponsor}', () => sponsor.name);
  const wide = !!banner && banner.width / banner.height >= 2.5;
  const scale = banner ? Math.min(1, (wide ? 552 : 72) / banner.width, (wide ? 120 : 72) / banner.height) : 1;
  const width = banner ? Math.max(1, Math.round(banner.width * scale)) : 0;
  const height = banner ? Math.max(1, Math.round(banner.height * scale)) : 0;
  const image = banner ? `<a href="${escape(url)}" style="display:inline-block;text-decoration:none;"><img src="${escape(banner.imageUrl)}" alt="${escape(sponsor.name)}" width="${width}" height="${height}" style="display:block;width:${width}px;max-width:100%;height:auto;border:0;border-radius:8px;"></a>` : '';
  return {
    text: `\n${heading}\n${sponsor.name}\n${sponsor.message}\n${url ? `${title}: ${url}\n` : ''}`,
    html: `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:24px;border:1px solid #dfe7db;border-radius:14px;background:#f2f6ef;table-layout:fixed;"><tr><td style="padding:20px;overflow-wrap:anywhere;word-break:break-word;"><p style="margin:0 0 16px;font:700 11px/1.5 Arial,Helvetica,sans-serif;letter-spacing:1.5px;text-transform:uppercase;color:#55705b;">${escape(heading)}</p>${wide ? `<div style="margin:0 0 16px;text-align:center;">${image}</div>` : ''}<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="table-layout:fixed;"><tr>${banner && !wide ? `<td width="88" valign="top" style="width:88px;padding:0 16px 0 0;box-sizing:border-box;">${image}</td>` : ''}<td valign="top" style="overflow-wrap:anywhere;word-break:break-word;"><p dir="auto" style="margin:0 0 8px;font:700 18px/1.4 Arial,Helvetica,sans-serif;color:#183d29;">${escape(sponsor.name)}</p><p dir="auto" style="margin:0;font:14px/1.65 Arial,Helvetica,sans-serif;color:#47594b;">${escape(sponsor.message).replace(/\r?\n/g, '<br>')}</p>${url ? `<p style="margin:14px 0 0;"><a href="${escape(url)}" style="display:inline-block;padding:9px 13px;border:1px solid #1c5538;border-radius:8px;text-decoration:none;font:700 13px/1.5 Arial,Helvetica,sans-serif;color:#1c5538;">${escape(title)} &#8599;</a></p>` : ''}</td></tr></table></td></tr></table>`,
  };
}
export function sponsorshipEmail(sponsor: Sponsorship | null, heading = 'Sponsorship acknowledgement'): { text: string; html: string } {
  return sponsor ? renderSponsorFooter(sponsor, null, undefined, '', heading) : { text: '', html: '' };
}
