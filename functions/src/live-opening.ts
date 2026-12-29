import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { db } from './firebase';
import { boardSoulCards, soulId } from './board-soul-model';
import { isLinkReadableVisibility } from './board-visibility';
import { isContentLanguage, type ContentLanguage } from './content-language';
import { loadTalkingCardAtlas } from './talking-card-access';
import { readLiveOpening, usesWeather, type LiveOpening } from './live-opening-model';
import type { Forecast } from './live-opening-data';
import type { CityData } from 'city-timezones';

const ongoing = new Map<string, Promise<Forecast[]>>();
type ForecastCache = {
  hours: Forecast[];
  expires: number;
  modified: string | null;
};

export async function fetchForecast(
  city: CityData,
  previous?: ForecastCache,
): Promise<ForecastCache> {
  const { forecastHours } = await import('./live-opening-data');
  const url = new URL('https://api.met.no/weatherapi/locationforecast/2.0/compact');
  url.searchParams.set('lat', String(Math.trunc(city.lat * 10000) / 10000));
  url.searchParams.set('lon', String(Math.trunc(city.lng * 10000) / 10000));
  const response = await fetch(url, {
    signal: AbortSignal.timeout(2200),
    redirect: 'error',
    headers: {
      'User-Agent': 'LivingWiki/1.0 https://livingwiki.com',
      ...(previous?.modified ? { 'If-Modified-Since': previous.modified } : {}),
    },
  });
  const now = Date.now();
  const expires = Math.max(Date.parse(response.headers.get('expires') || '') || 0, now + 900000);
  if (response.status === 304 && previous) return { ...previous, expires };
  if (!response.ok) {
    const retry = response.headers.get('retry-after');
    const until =
      retry && /^\d+$/.test(retry) ? now + Number(retry) * 1000 : Date.parse(retry || '');
    return {
      hours: previous?.hours ?? [],
      modified: previous?.modified ?? null,
      expires: Math.max(expires, until || 0),
    };
  }
  const hours = forecastHours(await response.json(), now);
  const modified = response.headers.get('last-modified');
  return { hours, expires, modified };
}

// A short transaction lease shares requests between concurrent visitors and
// instances. Provider requests run outside transactions, never on a retry.
async function cachedForecast(id: string, city: CityData) {
  const ref = db.collection('talking_card_weather').doc(id);
  const fresh = (data?: FirebaseFirestore.DocumentData) =>
    data &&
    (data.expires > Date.now() || data.loadingUntil > Date.now()) &&
    Array.isArray(data.hours)
      ? (data.hours as Forecast[])
      : null;
  const hit = fresh((await ref.get()).data());
  if (hit) return hit;

  // Reserve upstream requests across instances on cache misses only. Leave
  // headroom below the provider's 20 requests/second application limit.
  const budget = db.collection('talking_card_weather').doc('_requests');
  const reservation = await db.runTransaction(async (tx) => {
    const data = (await tx.get(ref)).data();
    const ready = fresh(data);
    if (ready) return { hit: ready };
    const recent: number[] = (await tx.get(budget)).get('starts') ?? [];
    const now = Date.now();
    const starts = recent.filter((at) => at > now - 1200);
    const previous: ForecastCache = {
      hours: data?.hours ?? [],
      modified: data?.modified ?? null,
      expires: 0,
    };
    if (starts.length >= 16) return { hit: previous.hours };
    tx.set(budget, { starts: [...starts, now] });
    tx.set(ref, { ...previous, loadingUntil: now + 8000 });
    return { previous };
  });
  if (reservation.hit) return reservation.hit;
  const previous = reservation.previous!;
  const result = await fetchForecast(city, previous).catch(() => ({
    ...previous,
    expires: Date.now() + 60000,
  }));
  await ref.set(result);
  return result.hours;
}

async function snapshot(
  id: string,
  unit: LiveOpening['unit'],
  language: ContentLanguage,
  weather: boolean,
) {
  const { openingCity, openingFacts, currentHour } = await import('./live-opening-data');
  const city = openingCity(id);
  if (!city) throw new HttpsError('invalid-argument', 'Select a city.');
  let hours: Forecast[] = [];
  if (weather) {
    let lookup = ongoing.get(id);
    if (!lookup) {
      lookup = cachedForecast(id, city)
        .catch(() => [])
        .finally(() => ongoing.delete(id));
      ongoing.set(id, lookup);
    }
    hours = await lookup;
  }
  const now = Date.now();
  return openingFacts(city, unit, language, now, currentHour(hours, now));
}

type Board = FirebaseFirestore.DocumentData;
function placement(board: Board | undefined, cardId: string, atlasId: string, uid?: string) {
  if (
    !board?.owner_user_id ||
    board.deleted ||
    board.archived ||
    board.teamDraft ||
    board.team_draft ||
    (board.owner_user_id !== uid && !isLinkReadableVisibility(board.visibility))
  )
    return null;
  const card = boardSoulCards(board.cards).find(
    (c) => c.id === cardId && c.conversation.atlasId === atlasId,
  );
  return readLiveOpening(card?.conversation?.liveOpening);
}

export const talkingCardOpening = onCall(
  { region: 'us-central1', cors: true, timeoutSeconds: 12 },
  async (request) => {
    const data = request.data || {},
      uid = request.auth?.uid;
    const language = isContentLanguage(data.language) ? data.language : 'en';
    if (data.action === 'cities' || data.action === 'preview') {
      if (!uid || request.auth?.token.firebase?.sign_in_provider === 'anonymous')
        throw new HttpsError('unauthenticated', 'Sign in to edit a greeting.');
      if (data.action === 'cities') {
        const { searchOpeningCities } = await import('./live-opening-data');
        return { cities: searchOpeningCities(typeof data.query === 'string' ? data.query : '') };
      }
      return snapshot(data.cityId, data.unit === 'F' ? 'F' : 'C', language, data.weather === true);
    }
    const { boardId, cardId, atlasId } = data;
    if (!soulId(boardId) || !soulId(cardId) || !soulId(atlasId))
      throw new HttpsError('invalid-argument', 'Choose a card.');
    const board = await db.doc('boards/' + boardId).get();
    const opening = placement(board.data(), cardId, atlasId, uid);
    if (!opening) throw new HttpsError('not-found', 'Opening unavailable.');
    await loadTalkingCardAtlas(atlasId, uid ?? null, { boardId, cardId }, board);
    return snapshot(opening.city.id, opening.unit, language, usesWeather(opening.template));
  },
);

/** Only the verified city's structured values are prompt context. Never add
 * the visitor's payload or the creator's template to system instructions. */
export async function openingContext(opening: unknown) {
  const live = readLiveOpening(opening);
  if (!live?.context) return '';
  const weather = usesWeather(live.template);
  const facts = await snapshot(live.city.id, live.unit, 'en', weather);
  const { openingCity } = await import('./live-opening-data');
  const city = openingCity(live.city.id)!;
  return [
    'Local facts at the start of this turn for the card location, not the visitor. Weather values are hourly forecast estimates from MET Norway. Use only if relevant. Do not repeat the introduction or infer missing weather or future conditions.',
    JSON.stringify({
      ...facts.values,
      region: city.province,
      country: city.iso2,
      zone: city.timezone,
      asOf: new Date(facts.at).toISOString(),
      forecastHour: facts.weatherAt ? new Date(facts.weatherAt).toISOString() : null,
    }),
  ].join('\n');
}
