# Illustrated conversation recaps

Ordinary Talking Card and wiki voice emails provide a short insight plus a question or three steps. The button opens an answer card when requested and available. The email carries a validated board or chat return route in its fragment. Copying the public share link omits the route. The shareable record contains the generated headline, insight, takeaways, highlights and visual. The delivery code keeps the original transcript and selected passages out of that record. The transcript is a text attachment. Saved excerpts, requested links, map links, contact actions and sponsorship remain available in the email.

Mastermind uses the same design with its existing expiring read-only review and passage receipts. See [private review permissions](mastermind-reviews.md). Event guide and property emails keep their specialized layouts.

If synthesis fails, a Talking Card or voice email uses a labeled exchange from the conversation and a return link. This path skips public card creation, image generation and translation calls. Core fallback labels are built in for all supported languages. Optional third-party text remains in its source language. Mastermind falls back to saved advisor notes and a suggested next step.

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
npm run test:answer-recap
npm run test:mastermind
node scripts/run-firestore-rule-tests.mjs tests/firestore/mastermind.integration.test.mjs tests/firestore/talking-card.integration.test.mjs
npm run build:hosting
```

Publish Hosting before enabling the new senders so inboxes can load the assets. Include `getAnswerCard`, `sendVoiceConversationSummary`, `mastermindReview`, `runMastermindJob`, `maintainMastermindReviews` and `refreshRecapArtwork` in the functions release. No migration is needed for existing cards.
