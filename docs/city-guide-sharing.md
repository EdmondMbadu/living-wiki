# City page and voice guide sharing

Public city chat pages have a Share control with two destinations:

- **Talk to the guide:** `https://www.livingwiki.com/chat/{publicSlug}?voice=1`
- **City page:** `https://www.livingwiki.com/chat/{publicSlug}`

Localized routes retain their locale prefix. Links are rebuilt from the public slug and contain no conversation, participant, email, or capability data. Non-city, university, private workspace, and business chat pages do not acquire this city-specific entry flow. Explicit city guide overrides retain their configured identity.

The voice URL opens a focused welcome after the public city atlas loads. It never starts the microphone or creates a voice session on arrival. A visitor chooses a language and taps Start conversation; this uses the existing consent, ElevenLabs session creation, city identity, voice settings, interruptions, transcript and recap pipeline. Cancelling consent leaves the welcome usable. Errors provide a retry through the existing voice panel. The guide introduces itself by name and city.

Both destinations support copy, native link sharing, social links, and QR downloads as a 1200×1200 PNG or scalable SVG. They reuse the permanent QR-link registry and QR renderer, including the original-URL fallback if registration is unavailable. The dialog clearly identifies which destination is selected. Sharing never publishes a visitor's chat.

Run `npm run test:city-guide` for the welcome, selected-language handoff, duplicate-start guard, QR/link selection, downloadable file, cancellation and existing QR/session serialization regressions.
