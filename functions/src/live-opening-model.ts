/** Shared by the editor, board translator and trusted greeting resolver.
 * Only the template is translated. openingMessage remains safe for older clients.
 */
export const openingKeys = [
  'day_of_week',
  'time_of_day',
  'local_time',
  'current_date',
  'city',
  'sunrise_time',
  'sunset_time',
  'temperature',
  'weather_conditions',
  'humidity',
] as const;
export type OpeningKey = (typeof openingKeys)[number];
export type OpeningCity = { id: string; name: string; region: string; zone: string };
export type LiveOpening = {
  template: string;
  city: OpeningCity;
  unit: 'C' | 'F';
  context: boolean;
};
export type OpeningDraft = Omit<LiveOpening, 'template' | 'city'> & {
  city: OpeningCity | null;
  fallback: string;
};
export type OpeningFacts = {
  cityId: string;
  at: number;
  weatherAt: number | null;
  values: Partial<Record<OpeningKey, string>>;
};

const variable = /\{\{([a-z_]+)\}\}/g;
const aliases: Record<string, string> = {
  time: 'local_time',
  weather: 'weather_conditions',
  date: 'current_date',
  temp: 'temperature',
  philly_temperature: 'temperature',
  philly_temp: 'temperature',
  philly_weather_conditions: 'weather_conditions',
};
export function openingTemplate(text: string) {
  return text.trim().replace(/\(\s*([a-z_]+)\s*\)|\{\{\s*([a-z_]+)\s*\}\}/gi, (match, a, b) => {
    const raw = (a || b).toLowerCase();
    // Only underscored names use the parenthesized shorthand. Leave natural
    // parentheticals such as "(city)" in existing greetings alone.
    if (a && !raw.includes('_')) return match;
    const key = Object.hasOwn(aliases, raw) ? aliases[raw] : raw;
    return openingKeys.includes(key) ? '{{' + key + '}}' : match;
  });
}

export function templateKeys(template: string): OpeningKey[] {
  return [...template.matchAll(variable)].map((m) => m[1] as OpeningKey);
}

export function validOpeningTemplate(text: string) {
  const keys = templateKeys(text);
  return (
    text.length <= 500 &&
    keys.length > 0 &&
    keys.every((key) => openingKeys.includes(key)) &&
    !/[{}]/.test(text.replace(variable, ''))
  );
}
export function usesWeather(text: string) {
  return templateKeys(text).some((k) =>
    ['temperature', 'weather_conditions', 'humidity'].includes(k),
  );
}
export function translatedOpeningMatches(original: string, translated: string) {
  return (
    validOpeningTemplate(translated) &&
    templateKeys(original).sort().join() === templateKeys(translated).sort().join()
  );
}

export function readOpeningCity(value: unknown): OpeningCity | null {
  const city = value as Partial<OpeningCity> | undefined;
  if (
    !city ||
    typeof city.id !== 'string' ||
    !/^[A-Z]{2}_-?\d+_-?\d+$/.test(city.id) ||
    typeof city.name !== 'string' ||
    !city.name.trim() ||
    city.name.length > 140 ||
    typeof city.region !== 'string' ||
    city.region.length > 140 ||
    typeof city.zone !== 'string' ||
    !city.zone.trim() ||
    city.zone.length > 140
  )
    return null;
  return { id: city.id, name: city.name, region: city.region, zone: city.zone };
}

export function readLiveOpening(value: unknown): LiveOpening | null {
  const opening = value as Partial<LiveOpening> | undefined;
  const city = readOpeningCity(opening?.city);
  if (!city || typeof opening?.template !== 'string' || !validOpeningTemplate(opening.template))
    return null;
  return {
    template: opening.template,
    city,
    unit: opening.unit === 'F' ? 'F' : 'C',
    context: opening.context === true,
  };
}

/** An unavailable field drops the whole live greeting, never just half a sentence. */
export function renderOpening(opening: LiveOpening, facts: OpeningFacts | null): string | null {
  if (!facts || facts.cityId !== opening.city.id || !validOpeningTemplate(opening.template))
    return null;
  if (!templateKeys(opening.template).every((k) => facts.values[k]?.trim())) return null;
  const text = opening.template.replace(variable, (_, k: OpeningKey) => facts.values[k]!).trim();
  return text.length <= 500 && !/[{}]/.test(text) ? text : null;
}
