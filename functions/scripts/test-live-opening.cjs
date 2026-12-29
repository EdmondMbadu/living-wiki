const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  openingTemplate,
  validOpeningTemplate,
  translatedOpeningMatches,
  readLiveOpening,
  renderOpening,
  usesWeather,
  openingKeys,
} = require('../lib/live-opening-model');
const {
  searchOpeningCities,
  openingCity,
  openingFacts,
  forecastHours,
  currentHour,
} = require('../lib/live-opening-data');
const { CONTENT_LANGUAGES } = require('../lib/content-language');

const city = searchOpeningCities('Philadelphia, PA')[0];
const philadelphia = openingCity(city.id);
const at = Date.parse('2026-12-29T17:30:00Z');
const conditions = { at: at - 1800000, celsius: 10, humidity: 47.8, condition: 'partly' };
const facts = openingFacts(philadelphia, 'F', 'en', at, conditions);
const greeting = {
  city,
  unit: 'F',
  context: true,
  template: openingTemplate(
    'Welcome to our Junto this (day_of_week) (time_of_day). It’s (philly_temp) here in Philly on this (Philly_weather_conditions) day. Sunset is at (sunset_time).',
  ),
};

test('accepts Jim’s example, selects the card city and renders complete voice-friendly phrases', () => {
  assert.equal(city.zone, 'America/New_York');
  assert.deepEqual(searchOpeningCities('Philly')[0], city);
  assert.equal(searchOpeningCities('Sao Paulo')[0].zone, 'America/Sao_Paulo');
  assert.deepEqual(searchOpeningCities(''), []);
  assert.equal(openingCity('untrusted'), undefined);
  assert.match(
    renderOpening(greeting, facts),
    /^Welcome to our Junto this Tuesday afternoon\. It’s 50 degrees Fahrenheit here in Philly on this partly cloudy day\. Sunset is at 4:4[23] PM\.$/,
  );
  assert.equal(facts.values.humidity, '48%');
  assert.equal(facts.values.city, 'Philadelphia');
  assert.equal(facts.values.current_date, 'December 29, 2026');
  assert.equal(usesWeather(greeting.template), true);
  assert.equal(usesWeather('{{sunset_time}}'), false);
});
test('resolves the same local calendar day across midnight, time zones and DST changes', () => {
  const time = (instant) => openingFacts(philadelphia, 'C', 'en', Date.parse(instant), null).values;
  assert.equal(time('2026-03-08T06:59Z').local_time, '1:59 AM');
  assert.equal(time('2026-03-08T07:00Z').local_time, '3:00 AM');
  assert.equal(time('2026-11-01T05:59Z').local_time, '1:59 AM');
  assert.equal(time('2026-11-01T06:00Z').local_time, '1:00 AM');
  assert.equal(time('2026-06-11T03:59Z').day_of_week, 'Wednesday');
  assert.equal(time('2026-06-11T04:00Z').day_of_week, 'Thursday');
  assert.equal(time('2026-06-11T00:42Z').sunset_time, time('2026-06-10T12:00Z').sunset_time);
  const tokyo = openingCity(searchOpeningCities('Tokyo')[0].id);
  assert.equal(openingFacts(tokyo, 'C', 'en', at, null).values.day_of_week, 'Wednesday');
  const polar = openingFacts(
    { ...philadelphia, lat: 78, lng: 15, timezone: 'Arctic/Longyearbyen' },
    'C',
    'en',
    at,
    null,
  );
  assert.equal(polar.values.sunrise_time, undefined);
  assert.equal(polar.values.sunset_time, undefined);
});
test('all supported languages provide all variables, preserve duplicate placeholders and reject drift', () => {
  const template = openingKeys.map((k) => '{{' + k + '}}').join(' ');
  for (const { id } of CONTENT_LANGUAGES) {
    const localized = openingFacts(philadelphia, 'C', id, at, conditions);
    assert.ok(renderOpening({ ...greeting, template }, localized), id);
  }
  assert.equal(openingFacts(philadelphia, 'C', 'fr', at, conditions).values.day_of_week, 'mardi');
  assert.equal(
    openingFacts(philadelphia, 'C', 'en', at, conditions).values.temperature,
    '10 degrees Celsius',
  );
  assert.equal(
    translatedOpeningMatches('Here in {{city}}, {{local_time}}', '{{local_time}} à {{city}}'),
    true,
  );
  assert.equal(translatedOpeningMatches('{{city}} {{city}}', '{{city}}'), false);
  assert.equal(translatedOpeningMatches('{{temperature}}', '{{humidity}}'), false);
});
test('invalid templates and unavailable facts fall back atomically', () => {
  for (const text of [
    '{{bad}}',
    '{{city}} {{local_time}',
    '{{city}} {',
    '{{city}} {{bad!}}',
    '{{city}}' + 'x'.repeat(493),
    '{{}}',
    '',
  ]) {
    assert.equal(validOpeningTemplate(text), false);
    assert.equal(readLiveOpening({ ...greeting, template: text }), null);
  }
  assert.equal(
    openingTemplate('At {{time}} (city) {{weather}}'),
    'At {{local_time}} (city) {{weather_conditions}}',
  );
  assert.equal(
    openingTemplate('Welcome (friends) {{ LOCAL_TIME }}'),
    'Welcome (friends) {{local_time}}',
  );
  assert.deepEqual(
    readLiveOpening({ ...greeting, url: 'ignored', city: { ...city, lat: 52 } }),
    greeting,
  );
  assert.equal(readLiveOpening({ ...greeting, city: { ...city, id: '../invalid' } }), null);
  assert.equal(renderOpening(greeting, null), null);
  assert.equal(renderOpening(greeting, { ...facts, cityId: 'elsewhere' }), null);
  assert.equal(renderOpening(greeting, openingFacts(philadelphia, 'F', 'en', at, null)), null);
  assert.equal(
    renderOpening({ ...greeting, template: 'x'.repeat(485) + '{{temperature}}' }, facts),
    null,
  );
});
test('only uses a valid forecast for the current hour, without forwarding provider text', () => {
  const row = (offset, temp = 8, symbol = 'rainshowersandthunder_day', humidity = 78) => ({
    time: new Date(conditions.at + 3600000 * offset).toISOString(),
    data: {
      instant: { details: { air_temperature: temp, relative_humidity: humidity } },
      next_1_hours: { summary: { symbol_code: symbol } },
    },
  });
  assert.deepEqual(forecastHours({}, at), []);
  const hours = forecastHours(
    {
      properties: {
        timeseries: [
          null,
          row(-1),
          row(0, null),
          row(0),
          row(1, 0, 'constructor', 105),
          row(2, -3, 'snow_night'),
          row(3, 4, 'untrusted words'),
          row(25),
        ],
      },
    },
    at,
  );
  assert.equal(hours.length, 4);
  assert.equal(currentHour(hours, at).condition, 'thunder');
  assert.equal(currentHour(hours, conditions.at + 3600000).condition, null);
  assert.equal(hours[1].humidity, null);
  assert.equal(hours[2].condition, 'snow');
  assert.equal(hours[3].condition, null);
  assert.equal(currentHour(hours, conditions.at - 1), null);
  assert.equal(currentHour(hours, conditions.at + 4 * 3600000), null);
});
