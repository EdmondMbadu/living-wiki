# Alter Ego Talking Cards

Choose **Add card → Alter Ego Card**. Open **Approved questions** to adjust the interview and **Souvenir design** to change the portrait and card style. The existing avatar picker, avatar/voice setup, editing, draft persistence, conversation window, language selection, voice credits, interruption and closing handling remain shared with other talking cards. Existing cards have no `conversation.alterEgo` property and retain their current behavior.

Creators configure a title, world, portrait direction and 3–8 ordered questions. Each question has a stable ID and a trait hint; questions can be edited, reordered, added and removed. Visitors receive a fictional role, nickname, description, six playful stats and signature moves. Outcomes are generated from their answers, never their appearance. The session snapshots the published settings, so editing the host card does not change an ongoing interview.

## Guest experience

A display name, portrait and explicit photo consent are required before starting. Signed-in visitors start with their editable account display name; signed-out and anonymous visitors enter one. A private capability is issued by the server; it is also required by the existing voice-session endpoint when the card has an Alter Ego configuration. Voice still uses the existing client/session/credit/interruption machinery. Text uses a private endpoint with fixed question progression. Paused voice transcripts can be saved to the private interview and resumed. Guests can switch between voice and text.

After the interview, a delivery email is entered explicitly. The backend validates that the approved questions were answered (an explicit pass counts); incomplete interviews return the missing questions. The result and portrait brief are generated, validated, and queued. Background rendering continues if the guest leaves the page.

The existing Nano Banana adapter accepts an optional reference image. Calls without a reference retain their previous landscape behavior. For this experience, the guest portrait is supplied as a likeness reference. Nano Banana renders portrait art; Sharp places the art and real typography into separate 720×1000 front/back PNGs and a 1488×1048 combined frame. This avoids misspelled AI-rendered names and statistics.

The website offers a keyboard-accessible flip button, a both-sides view, downloads, and reduced-motion support. Email uses the existing application SendGrid sender and reply-to identity, showing the host and a combined front/back frame inline. The frame is also an attachment. A private, expiring link opens the flippable web result; email clients do not need JavaScript.

## Privacy and retention

- New private collections: `alter_ego_sessions`, `alter_ego_limits`. The current default-deny Firestore rules reject direct access, including by the board creator. The callable capability checks are separate from ordinary board permissions.
- Original and rendered images use the private GCS prefix `alter-ego-private/{sessionId}/`. No Firebase public download tokens or public image paths are created. Storage's current default-deny rule blocks direct guest access.
- Originals are normalized to JPEG without EXIF. They are deleted after successful rendering. Abandoned/failed sessions expire after 23 hours; the cleanup job runs every 30 minutes, allowing normal cleanup within the stated 24 hours.
- Completed results are accessible for seven days. Original transcripts are removed when artwork succeeds. The email address and temporary email-link capability are removed once SendGrid accepts delivery.
- Photos, delivery addresses and interview answers do not enter board memory, ordinary recap/answer-card creation, creator leads or conversation analytics. The existing voice provider still processes the voice conversation under its own policies; no photo is sent to it.
- The notice explicitly identifies fictional entertainment, delivery-only use, local retention, and AI-provider processing. It does not make unverifiable promises about a provider's independent retention.
- Deletion first replaces the session with a brief tombstone, then deletes its assets. The worker rechecks canonical state before saving a result, so an in-flight render cannot restore a deleted session.
- Private result routes use browser rendering, noindex/nofollow, no-store and no-referrer. They reuse the existing private-link guard to keep capability URLs out of Firebase analytics and the global assistant context. The result capability is in the URL fragment, not a request query string. The recipient can keep downloaded and emailed copies after web expiration/deletion.

## Reliability and limits

An atomic worker claim prevents duplicate trigger delivery from rendering twice. Completion requests reuse already queued/ready results. At most two rendering attempts are permitted per session. A generation interrupted for over 15 minutes becomes retryable when the guest checks it. Per-network creation, per-session request and per-board daily generation limits bound abuse. Current defaults are 60 new sessions per network/hour and 100 renders per board/day.

SendGrid submission is separately reserved. Confirmed rejections can be retried. Ambiguous network failures are marked uncertain and are not automatically resent, avoiding duplicate delivery; guests can download the card. A provider acceptance is not a guarantee of inbox placement. Cleanup must be deployed and healthy before enabling the public guest experience.

## Checks and deployment

Validation passed: 207 Angular regression tests, 29 Firebase integration tests covering the new flow plus existing Talking Cards and Event Talking Cards, and six model/rendering/email checks. The localized production build and bundle budgets passed. Live Gemini checks exercised both structured profile generation and Nano Banana reference-image rendering with synthetic test data; email submission is mocked in integration tests.

```sh
npm run test:alter-ego
npm run test:alter-ego:backend
npm run build:hosting
```

Target only the new endpoints plus the existing voice-session factory:

```sh
node scripts/deploy-functions.mjs createAlterEgoSession,askAlterEgo,saveAlterEgoInterview,completeAlterEgoInterview,generateAlterEgoSouvenir,readAlterEgoSession,retryAlterEgoEmail,deleteAlterEgoSession,cleanupAlterEgoSessions,createElevenLabsVoiceSession --batch-size=1
firebase deploy --only hosting --project living-atlas-7622a
```

A parallel deployment hit the project’s regional Cloud Run CPU quota; deploying one function at a time succeeded. The first failed creation also required restoring the normal public invocation policy for the guest callable; private session keys remain mandatory inside the handler. The deployment script stops on failure so the remaining batches can be retried without disturbing successful functions.

The new handlers use the existing `GEMINI_API_KEY` and `SENDGRID_API_KEY`. No new paid provider or credential is required. Billing was enabled and live checks succeeded with `gemini-3.1-flash-image`, including a reference-image request. The exact AI Studio prepaid balance was not exposed by the available CLI and the AI Studio dashboard required Google sign-in; successful requests verify current availability, not the size of a remaining balance.

## Voice startup regression

The shared `ChatService.createElevenLabsVoiceSession` must forward `alterEgoSessionId` and `alterEgoKey` in its callable payload for this experience. Declaring these fields in the TypeScript options alone does not transmit them. Omitting them produces the callable’s HTTP 404 / “This private session is unavailable” response even when the photo session exists. The browser regression suite now exercises the real Firebase callable serializer with a replaced network transport; the backend integration suite also starts the real voice-session factory with valid and invalid private credentials.

## Activity and email delivery feedback

All three talking-card experiences share a visible activity panel for character loading, voice connection, waiting for an answer, saving/ending, itinerary preparation and email submission. Active panels show a spinner, an explicit stage and elapsed time. Longer waits are acknowledged without inventing a completion percentage. Timers stop when panels close, and reduced-motion settings are respected. Alter Ego also distinguishes queued artwork from running generation, reports the last successful status check, allows a manual status refresh and shows email status above the finished card. Expired or deleted sessions stop polling and show a terminal error.

SendGrid’s Mail helper preserves plain attachment objects inside arrays, so a camel-case `contentId` was reaching the API without the required `content_id`. The Alter Ego sender now uses the SDK Attachment helper so its `toJSON` produces the correct wire shape. A live no-delivery sandbox check reproduced the original 400 and accepted the corrected payload with HTTP 200. Integration tests inspect the real SDK wire payload and verify retry reuses the existing artwork and private link. Failed provider submissions log only session ID, numeric status and delivery state; addresses, keys and email content are not logged.

## LivingWiki card logo

The official LivingWiki logo is bundled in `functions/assets/livingwiki-card-logo.png` and rendered into the footer on both card sides, next to the fictional-entertainment notice. It is embedded in the image bytes, so it appears in the combined email frame, flipped web card and downloads without an external logo request.

New artwork records the branding version. Existing private cards receive the same footer when their images are read or an email is retried. This reuses their stored front/back artwork, preserves all pixels outside the footer and keeps their access keys and expiration unchanged. Previously downloaded or emailed files remain their recipient’s original copies; reopen the private web card to download the branded version.

## Portrait selection

The portrait step prioritizes **Take a picture**, with a separate **Upload a picture** alternative. The camera uses a front-facing preview without microphone access, captures a JPEG locally and releases the stream on capture, cancellation or dialog close. Browsers without the live-camera API use their native capture picker. Camera errors leave upload available. A selected portrait can be retaken, replaced or removed before the interview. Both sources use the existing file validation, privacy notice, explicit consent and private-session upload flow; opening the camera alone never uploads a photo.
