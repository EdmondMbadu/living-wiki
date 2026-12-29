import { readTakeaway, type RecapTakeaway } from './recap-takeaway';

/** Shared by the email renderer and the two web views. Never accept arbitrary image URLs. */
export const recapThemes = [
  'literature',
  'business',
  'history',
  'faith',
  'travel',
  'science',
  'growth',
  'community',
  'nature',
  'general',
] as const;
export type RecapTheme = (typeof recapThemes)[number];
export type RecapVisual = {
  art: string;
  variant?: string;
  headline: string;
  lead: string;
  question: string;
  steps: string[];
  takeaway?: RecapTakeaway;
};

export function isRecapArt(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /-(0[1-9]|10)$/.test(value) &&
    recapThemes.some((theme) => theme === value.slice(0, -3))
  );
}

export function readVisual(value: unknown): RecapVisual | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as Partial<Record<keyof RecapVisual, unknown>>;
  if (!isRecapArt(v.art)) return null;
  const variant =
    typeof v.variant === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(v.variant)
      ? v.variant
      : '';
  const clean = (s: unknown, n: number) =>
    typeof s === 'string' ? s.replace(/\s+/g, ' ').trim().slice(0, n) : '';
  const steps = Array.isArray(v.steps)
    ? v.steps
        .slice(0, 3)
        .map((s) => clean(s, 128))
        .filter(Boolean)
    : [];
  const takeaway = readTakeaway(v.takeaway);
  return {
    art: v.art,
    ...(takeaway && { takeaway }),
    ...(variant && { variant }),
    headline: clean(v.headline, 110),
    lead: clean(v.lead, 380),
    question: clean(v.question, 200),
    steps: steps.length === 3 && steps.every((step) => step.length <= 38) ? steps : [],
  };
}

export function recapArtUrl(visual: RecapVisual, origin = ''): string {
  const v = readVisual(visual);
  if (v?.variant) {
    return (
      'https://firebasestorage.googleapis.com/v0/b/living-atlas-7622a.firebasestorage.app/o/recap-art%2Fv1%2F' +
      v.variant +
      '.jpg?alt=media&token=' +
      v.variant
    );
  }
  return origin + '/assets/recaps/v1/' + (v?.art || 'general-01') + '.jpg';
}

// The email keeps this route in its fragment. It is never stored on a public card.
export function recapReturnPath(value: string | null): string {
  return value &&
    /^\/(?:chat\/[\p{L}\p{N}_-]{1,160}|boards\/[\p{L}\p{N}_-]{1,160}(?:\?card=[\p{L}\p{N}_-]{1,180})?)$/u.test(
      value,
    )
    ? value
    : '';
}
