import { supportedLocale } from '../i18n/locales';

export type CityGuideShareMode = 'voice' | 'page';

/** Build from the public slug, never from a URL containing a visitor's chat or credentials. */
export function cityGuideUrl(slug: string, mode: CityGuideShareMode, locale = 'en-US'): string {
  if (!/^[a-z0-9][a-z0-9_-]{0,179}$/i.test(slug)) return '';
  const prefix = supportedLocale(locale).subPath;
  const url = new URL(`${prefix ? `/${prefix}` : ''}/chat/${slug}`, 'https://www.livingwiki.com');
  if (mode === 'voice') url.searchParams.set('voice', '1');
  return url.toString();
}

export function isCityVoiceLink(value: string | null): boolean {
  return value === '1';
}
