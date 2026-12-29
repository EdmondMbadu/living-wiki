import { cityMapping, type CityData } from 'city-timezones';
import { getTimes } from 'suncalc';
import { contentLanguageDetails, type ContentLanguage } from './content-language';
import { type OpeningFacts, type OpeningCity, type LiveOpening } from './live-opening-model';

type Condition =
  | 'clear'
  | 'fair'
  | 'partly'
  | 'cloudy'
  | 'fog'
  | 'rain'
  | 'snow'
  | 'sleet'
  | 'thunder';
export type Forecast = {
  at: number;
  celsius: number;
  humidity: number | null;
  condition: Condition | null;
};
const key = (city: CityData) =>
  [city.iso2, Math.trunc(city.lat * 10000), Math.trunc(city.lng * 10000)].join('_');
const normalize = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[,.-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
const places = new Map(
  cityMapping
    .filter((c) => c.timezone && c.iso2 && Number.isFinite(c.lat) && Number.isFinite(c.lng))
    .sort((a, b) => b.pop - a.pop)
    .map((c) => [key(c), c]),
);
export function openingCity(id: string) {
  return places.get(id);
}
function publicCity(c: CityData): OpeningCity {
  return {
    id: key(c),
    name: c.city,
    region: [c.province, c.iso2].filter(Boolean).join(', '),
    zone: c.timezone,
  };
}
export function searchOpeningCities(text: string) {
  const input = normalize(text.slice(0, 80));
  const query = input === 'philly' ? 'philadelphia' : input === 'nyc' ? 'new york' : input;
  if (query.length < 2) return [];
  const terms = query.split(' ');
  const exact: OpeningCity[] = [],
    others: OpeningCity[] = [];
  for (const c of places.values()) {
    const city = normalize(c.city + ' ' + c.city_ascii);
    if (!city.split(' ').some((word) => word.startsWith(terms[0]))) continue;
    const description = normalize([city, c.country, c.state_ansi, c.province, c.iso2].join(' '));
    if (!terms.every((term) => description.includes(term))) continue;
    try {
      new Intl.DateTimeFormat('en', { timeZone: c.timezone });
    } catch {
      continue;
    }
    const name = normalize(c.city);
    (query === name || query.startsWith(name + ' ') ? exact : others).push(publicCity(c));
    if (exact.length >= 10) break;
  }
  return [...exact, ...others].slice(0, 10);
}

const rows: Record<ContentLanguage, string> = {
  en: 'morning|afternoon|evening|night|clear|mostly clear|partly cloudy|cloudy|foggy|rainy|snowy|sleeting|stormy',
  fr: 'matin|après-midi|soir|nuit|ciel dégagé|ciel plutôt dégagé|ciel partiellement nuageux|ciel couvert|brouillard|pluie|neige|pluie et neige mêlées|orages',
  es: 'mañana|tarde|tarde|noche|despejado|mayormente despejado|parcialmente nublado|nublado|con niebla|lluvioso|con nieve|con aguanieve|con tormentas',
  pt: 'manhã|tarde|noite|noite|céu limpo|céu quase limpo|parcialmente nublado|nublado|com nevoeiro|chuvoso|com neve|chuva e neve|com trovoadas',
  de: 'Morgen|Nachmittag|Abend|Nacht|klar|meist klar|teilweise bewölkt|bewölkt|neblig|regnerisch|verschneit|Schneeregen|Gewitter',
  it: 'mattina|pomeriggio|sera|notte|sereno|quasi sereno|parzialmente nuvoloso|nuvoloso|nebbia|pioggia|neve|nevischio|temporali',
  ja: '朝|午後|夕方|夜|快晴|晴れ|晴れ時々曇り|曇り|霧|雨|雪|みぞれ|雷雨',
  zh: '早上|下午|傍晚|晚上|晴朗|大致晴朗|多云|阴天|有雾|有雨|有雪|雨夹雪|雷雨',
  ko: '아침|오후|저녁|밤|맑음|대체로 맑음|구름 조금|흐림|안개|비|눈|진눈깨비|뇌우',
  ar: 'صباح|بعد الظهر|مساء|ليل|صافٍ|صافٍ غالبًا|غائم جزئيًا|غائم|ضبابي|ممطر|مثلج|مطر وثلج|عواصف رعدية',
  hi: 'सुबह|दोपहर|शाम|रात|साफ़|ज़्यादातर साफ़|आंशिक बादल|बादल|कोहरा|बारिश|बर्फ़बारी|बर्फ़ीली बारिश|आंधी और बारिश',
  ru: 'утро|день|вечер|ночь|ясно|преимущественно ясно|переменная облачность|облачно|туман|дождь|снег|мокрый снег|гроза',
};
const conditions: Condition[] = [
  'clear',
  'fair',
  'partly',
  'cloudy',
  'fog',
  'rain',
  'snow',
  'sleet',
  'thunder',
];
const sky = new Map<string, Condition>([
  ['clearsky', 'clear'],
  ['fair', 'fair'],
  ['partlycloudy', 'partly'],
  ['cloudy', 'cloudy'],
  ['fog', 'fog'],
]);
function condition(symbol: unknown): Condition | null {
  if (typeof symbol !== 'string') return null;
  const code = symbol.split('_')[0];
  for (const kind of ['thunder', 'sleet', 'snow', 'rain'] as const)
    if (code.includes(kind)) return kind;
  return sky.get(code) ?? null;
}

/** Keep only the current and following hours. Never send raw provider strings to an agent. */
export function forecastHours(payload: unknown, now: number): Forecast[] {
  const times = (payload as { properties?: { timeseries?: unknown } })?.properties?.timeseries;
  if (!Array.isArray(times)) return [];
  return times.slice(0, 36).flatMap((row) => {
    const at = Date.parse(row?.time);
    const details = row?.data?.instant?.details;
    const celsius = details?.air_temperature;
    if (
      !Number.isFinite(at) ||
      at < now - 3600000 ||
      at > now + 24 * 3600000 ||
      !Number.isFinite(celsius) ||
      Math.abs(celsius) > 100
    )
      return [];
    const humidity = details.relative_humidity;
    return [
      {
        at,
        celsius,
        humidity: Number.isFinite(humidity) && humidity >= 0 && humidity <= 100 ? humidity : null,
        condition: condition(row?.data?.next_1_hours?.summary?.symbol_code),
      },
    ];
  });
}
export function currentHour(hours: Forecast[], now: number) {
  return hours.find((h) => h.at <= now && now - h.at < 3600000) ?? null;
}
export function openingFacts(
  city: CityData,
  unit: LiveOpening['unit'],
  language: ContentLanguage,
  at: number,
  weather: Forecast | null,
): OpeningFacts {
  const timeZone = city.timezone,
    locale = contentLanguageDetails(language).locale;
  const local = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    hourCycle: 'h23',
  });
  const parts = Object.fromEntries(local.formatToParts(at).map((p) => [p.type, Number(p.value)]));
  const hour = parts.hour;
  const offset =
    (Date.UTC(parts.year, parts.month - 1, parts.day, hour, parts.minute) -
      Math.floor(at / 60000) * 60000) /
    60000;
  const sun = getTimes(new Date(at), city.lat, city.lng, 0, offset);
  const time = new Intl.DateTimeFormat(locale, { timeZone, hour: 'numeric', minute: '2-digit' });
  const labels = rows[language].split('|');
  const values: OpeningFacts['values'] = {
    city: city.city,
    day_of_week: new Intl.DateTimeFormat(locale, { timeZone, weekday: 'long' }).format(at),
    current_date: new Intl.DateTimeFormat(locale, { timeZone, dateStyle: 'long' }).format(at),
    local_time: time.format(at),
    time_of_day: labels[hour < 5 ? 3 : hour < 12 ? 0 : hour < 17 ? 1 : hour < 21 ? 2 : 3],
  };
  if (sun.sunrise) values.sunrise_time = time.format(sun.sunrise);
  if (sun.sunset) values.sunset_time = time.format(sun.sunset);
  if (weather) {
    values.temperature = new Intl.NumberFormat(locale, {
      style: 'unit',
      unit: unit === 'F' ? 'fahrenheit' : 'celsius',
      unitDisplay: 'long',
      maximumFractionDigits: 0,
    }).format(unit === 'F' ? weather.celsius * 1.8 + 32 : weather.celsius);
    if (weather.condition && conditions.includes(weather.condition))
      values.weather_conditions = labels[4 + conditions.indexOf(weather.condition)];
    if (weather.humidity !== null)
      values.humidity = new Intl.NumberFormat(locale, { style: 'percent' }).format(
        weather.humidity / 100,
      );
  }
  return { values, cityId: key(city), at, weatherAt: weather?.at ?? null };
}
