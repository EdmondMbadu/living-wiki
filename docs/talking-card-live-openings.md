# Live weather and time in a Talking Card

## Setting up Benjamin Franklin

1. Edit an ordinary Talking Card. Go to **Card → Opening message → Live weather and time**.
2. Type a greeting and use the buttons to insert variables at the cursor. You can also paste this example.

   > Welcome to our Junto this {{day_of_week}} {{time_of_day}}. It’s {{local_time}} in {{city}}, {{temperature}} and {{weather_conditions}}. Today’s sunset is at {{sunset_time}}. What shall we work on together?

3. Type **Philadelphia** or **Philly**. Matches appear automatically after two characters. Press Enter or **Find city** for an immediate search. Select **Philadelphia, Pennsylvania, US** and choose °F or °C. All times use the selected city’s time zone. Visitors never have to share their location.
4. Leave **Use these facts during the conversation** on to let the guide answer follow-up questions using the same location. Turn it off to use variables only in the opening. The greeting itself remains part of the conversation.
5. Check **Greeting if live data is unavailable**. A good example is “Welcome to our Junto. What shall we work on together?” The editor starts with the card’s existing plain greeting.
6. Choose **Preview greeting**. On supported devices **Hear device voice** reads the preview with the browser’s speech synthesizer. Save the card and reopen it to try the configured character voice.

To go back to a static greeting, replace the opening with plain text and save. Other placements of the same avatar can have different greetings.

## Variables

| Insert | Meaning |
| --- | --- |
| `{{city}}` | Selected city |
| `{{day_of_week}}` | Local weekday |
| `{{current_date}}` | Local date |
| `{{local_time}}` | Local hour and minute |
| `{{time_of_day}}` | Morning, afternoon, evening or night |
| `{{sunrise_time}}`, `{{sunset_time}}` | Calculated times for the local date |
| `{{temperature}}` | Rounded temperature including the chosen unit |
| `{{weather_conditions}}` | Short forecast description such as “partly cloudy” |
| `{{humidity}}` | Relative humidity as a percentage |

The editor also recognizes `(day_of_week)`, `(philly_temp)`, `(Philly_weather_conditions)` and `(sunset_time)` from Jim’s example. It converts them to the standard variables when saving. The selected city supplies the location for every variable. Avoid hardcoding “morning” or “sunset is coming” because a visitor can arrive at any hour.

## What visitors experience

- Existing static greetings need no migration. A live card stores the template in `conversation.liveOpening.template` and its plain fallback in `conversation.openingMessage`. Older readers can display the fallback.
- A new conversation resolves the greeting once, alongside the avatar lookup. Text and voice use that snapshot. Transfers and personal conversation reminders retain priority. The card uses the full fallback if a required value is missing, the lookup exceeds 3.2 seconds, or the rendered greeting exceeds 500 characters.
- Dates, times, units and condition labels use the conversation language. Translated templates must preserve every variable. The regular fallback takes over if a translation drops or changes a token.
- The editor downloads the versioned city catalog on demand and keeps it for later searches. If the download fails, the signed-in editor can search through Firebase instead. Keep the pinned `city-timezones` versions in both packages and the asset path in sync. The server validates each location ID against its own copy.
- The city catalog provides time zones and coordinates. Choose a nearby city if the precise location is missing. Time, day and solar calculations work independently of the weather provider. Some locations have no sunrise or sunset on a given date.
- Weather uses the current hour’s estimate from [MET Norway Locationforecast](https://api.met.no/weatherapi/locationforecast/2.0/documentation), adapted under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The provider receives only city coordinates from the server. It receives no visitor location, card text, name or conversation. The weather cache shares forecasts across cards by city and respects provider expiry and conditional requests.
- Optional guide context uses server-verified facts at the start of the voice session or text turn. Each snapshot has a timestamp. The guide does not continuously poll for changes.

## Release and verification

Deploy the callable `talkingCardOpening` and updates to `createElevenLabsVoiceSession`, `askAtlas`, `askPublicAtlas`, `translateBoard`, `translateLiveCard` and `teamCommand` before releasing the localized Hosting build. No new API key or Firestore index is required. The server-only collection `talking_card_weather` uses the existing default-deny rules.

Run the following checks from the repository root.

```sh
npm --prefix functions run test:live-opening
npm --prefix functions run test:board-translation
npm run test:mastermind
npm run i18n:check
node scripts/run-firestore-rule-tests.mjs tests/firestore/live-opening.integration.test.mjs tests/firestore/talking-card.integration.test.mjs tests/firestore/talking-card-transfer.integration.test.mjs tests/firestore/board-soul.integration.test.mjs tests/firestore/board-save.rules.test.mjs tests/firestore/teams.integration.test.mjs
```

For a release smoke test, preview the example, reopen the saved card from an unlisted link, compare text with the first spoken message, and verify a returning visitor can resume. Block the greeting lookup in a test browser to check that the fallback is spoken without raw variables.
