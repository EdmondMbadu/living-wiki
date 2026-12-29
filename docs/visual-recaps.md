# Illustrated conversation recaps

## Talking Card follow-up

Visitors can request a recap after a voice or text conversation. For an ordinary Talking Card, the email opens with the guide, the topic, a short note and an invitation to continue. The existing recap generation call also produces a two-to-four-part takeaway, an optional worked example and one next move when the conversation supports them. A short conversation can use the simpler question or steps instead. The email includes both HTML and plain text.

**Continue** opens the same top-level card in the visitor's language, using the existing board memory and access checks. A different device may have different history. Cards without a direct route link back to the board. Advisor suggestions use up to three eligible guides from that board. The server checks their availability and supplies the names, portraits and links. If the lookup fails or there are no suitable recommendations, the email leaves out the section.

**Take your seat at the table** opens [panel setup](panel-conversation.md) on eligible boards. Guests can sign in and return to setup. The visitor still chooses when to start. When panel invitations are disabled, the group link opens the board instead.

**View full recap** opens the Answer Card when requested and available. From there anyone can copy the takeaway. To save it, sign in, select a Wiki you own and confirm. The picker shows which Wikis are public and private. Saving uploads the takeaway as a plain text source through the existing document upload flow. Opening an email link never saves a document.

The shareable record contains the generated headline, insight, takeaways, highlights and visual. The personal note, advisor recommendations, transcript, selected passages and board return route stay out of the record. The email carries the validated return route in the web link fragment. Copying the public share link omits the fragment. The transcript is a text attachment. Saved excerpts, requested links, map links, contact actions and sponsorship remain available in the email.

## Other recaps and fallbacks

Wiki voice emails provide a short insight plus a question or three steps and link to an Answer Card when available.

Mastermind uses the same design with its existing expiring read-only review and passage receipts. See [private review permissions](mastermind-reviews.md). Event guide and property emails keep their specialized layouts.

If synthesis fails, a Talking Card or voice email uses a labeled exchange from the conversation and a return link. This path skips public card creation, image generation and translation calls. The new Talking Card follow-up also uses this fallback if translation fails. Core fallback labels are built in for all supported languages. Optional third-party text remains in its source language. Mastermind falls back to saved advisor notes and a suggested next step.

## Artwork and spend

The 100 static 1120 × 448 JPEGs in `public/assets/recaps/v1` cover ten themes. The model classifies the topic during synthesis. The server selects a matching scene from the library and stores the selection for the web view. The selection falls back to local topic matching. The web view falls back to the bundled image if a variant fails. All meaningful text is HTML.

To verify the files locally, build the functions and run the seed script without flags. It reports any missing names without generating anything.

```sh
npm --prefix functions run build
node functions/scripts/seed-recap-art.cjs
```

To fill missing files only, supply `GEMINI_API_KEY` and pass `--generate`. The optional `--project-key` flag reads the project secret with gcloud. Individual names such as `literature-01` restrict the selection. The seed script uses the existing board image generator. Scene prompts live in `functions/src/recap-artwork.ts`. Keep the versioned paths immutable because previously delivered messages reference them.

For every tenth eligible selection, a Firestore transaction queues a background variation. Eligibility requires a successful recap and at least four turns. Selection happens before delivery, so counts can include failed submissions. The weekly budget resets Monday at 00:00 UTC. The default and maximum are ten jobs a week. Set `RECAP_ART_WEEKLY_CAP` to a smaller whole number on the functions to lower it, or zero to use only bundled art for new recaps. The Firestore emulator skips automatic refreshes.

The job uses only a scene ID and curated lighting. The image model receives no conversation, contact data, document or generated summary. The worker claims each job once and requests a single Gemini 3.1 Flash Image output without retries. A successful image is stored under `recap-art/v1` and becomes available for later recaps of that scene. Existing messages keep their original URLs. Failure leaves the previous artwork available. The server-only catalog and jobs are under `recap_art_library/v1`.

## Verification and release

```sh
npm --prefix functions run test:sponsorship
node functions/scripts/test-real-estate-talking-card-recap.cjs
npm run test:answer-recap
npm run test:qr
npm run test:mastermind
npm run i18n:check
node scripts/run-firestore-rule-tests.mjs tests/firestore/talking-card.integration.test.mjs tests/firestore/talking-card-transfer.integration.test.mjs tests/firestore/panel.integration.test.mjs tests/firestore/mastermind.integration.test.mjs tests/firestore/event-guide.integration.test.mjs
npm run build:hosting
```

Publish Hosting first so the web actions and the six PNG icons under `public/assets/recaps/icons` are available before sending the new emails. For this follow-up upgrade, release `getAnswerCard` and then `sendVoiceConversationSummary`. Existing cards need no migration. A first installation of the full recap system also needs `mastermindReview`, `runMastermindJob`, `maintainMastermindReviews` and `refreshRecapArtwork`.

The sender reads `TALKING_CARD_FOLLOWUP_BOARDS`. An unset or empty value or `*` enables all eligible boards. To pilot the design, supply a comma-separated list of board IDs. Use `off` to return to the previous template. Match the sender's `PANEL_VISITORS` setting to the panel service. Set it to `false` on the sender when visitor panels are unavailable. The sender also checks the `enabled` and `visitors` fields of `panel_settings/rollout`. The panel service enforces access when the room opens.

Direct board links include `lw_channel=online`, `utm_source=email` and `utm_medium=email`. The campaign distinguishes `recap-continue`, `recap-advisor`, `recap-board` and `recap-panel`.
