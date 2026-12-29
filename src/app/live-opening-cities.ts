import type { CityData } from 'city-timezones';
import { readOpeningCity, type OpeningCity } from '../../functions/src/live-opening-model';

// The versioned catalog is copied by Angular. It loads only when someone edits
// a location. The server independently validates the selected ID for weather.
export const OPENING_CATALOG = '/assets/opening-cities/1.3.4/cityMap.json';

function normalized(value: string) {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/\b([a-z])\.(?=[a-z]\b)/g, '$1')
    .replace(/[,.\s-]+/g, ' ')
    .trim();
}

export function indexOpeningCities(rows: CityData[]) {
  const cities = new Map<
    string,
    { city: OpeningCity; name: string; names: string; region: string }
  >();
  const zones = new Map<string, boolean>();
  for (const c of rows
    .filter((c) => c?.timezone && c.iso2 && Number.isFinite(c.lat) && Number.isFinite(c.lng))
    .sort((a, b) => b.pop - a.pop)) {
    const city = readOpeningCity({
      id: [c.iso2, Math.trunc(c.lat * 10000), Math.trunc(c.lng * 10000)].join('_'),
      name: c.city,
      region: [c.province, c.iso2].filter(Boolean).join(', '),
      zone: c.timezone,
    });
    if (!city) continue;
    const name = normalized(city.name);
    cities.set(city.id, {
      city,
      name,
      names: ' ' + normalized([c.city, c.city_ascii].join(' ')),
      region:
        ' ' +
        normalized(
          [c.province, c.state_ansi, c.country, c.iso2, c.iso3, c.iso2 === 'GB' ? 'UK' : ''].join(
            ' ',
          ),
        ),
    });
  }
  if (!cities.size) throw new Error('Missing city directory');
  return (text: string) => {
    const input = normalized(text.slice(0, 80));
    if (input.length < 2) return [];
    const query = input.replace(/^philly\b/, 'philadelphia').replace(/^nyc\b/, 'new york');
    const [first, ...rest] = query.split(' ');
    const exact: OpeningCity[] = [],
      prefix: OpeningCity[] = [],
      other: OpeningCity[] = [];
    for (const { city, name, names, region } of cities.values()) {
      if (
        !names.includes(' ' + first) ||
        !rest.every((word) => names.includes(' ' + word) || region.includes(' ' + word))
      )
        continue;
      if (!zones.has(city.zone)) {
        try {
          new Intl.DateTimeFormat('en', { timeZone: city.zone });
          zones.set(city.zone, true);
        } catch {
          zones.set(city.zone, false);
        }
      }
      if (!zones.get(city.zone)) continue;
      const bucket =
        name === query || query.startsWith(name + ' ')
          ? exact
          : name.startsWith(first)
            ? prefix
            : other;
      if (bucket.length < 10) bucket.push(city);
      if (exact.length === 10) break;
    }
    return [...exact, ...prefix, ...other].slice(0, 10);
  };
}

export async function loadOpeningCities() {
  const response = await fetch(OPENING_CATALOG, { signal: AbortSignal.timeout(5000) });
  if (!response.ok) throw new Error('City directory unavailable');
  return indexOpeningCities(await response.json());
}
