# Interview Talking Cards

Choose **Add card → Interview Talking Card**. The interview editor shares the avatar, voice, image and interruption controls with Talking Cards. Existing interviews open in **Conversation** mode. Each new session keeps a snapshot of the settings, question IDs and question version, even after the organizer changes the card.

## Author and share

1. Choose **Conversation** for guided voice or text, or **Quick questions** for a structured questionnaire. An interview contains 1–12 ordered questions.
2. Write a title, purpose and optional avatar welcome. The introduction includes the number of questions and how to answer. Both modes read the welcome aloud through the avatar narration service when a new interview opens. If the service is slow or unavailable, the card tries the device voice. Browsers that block autoplay show **Play intro**. The guest can stop or replay the introduction, and starting the interview stops the audio. Resuming a saved interview skips the welcome.
3. For quick questions, choose yes/no, one choice, several choices, short text, long text, rating from 1 to 5 or date. Custom choices require 2–20 distinct labels. The server validates selections against the version the guest started. Optional questions can be skipped. For conversations, choose whether to allow one neutral clarification per question. An explicit refusal counts as a response.
4. Choose **Optional**, **Required**, or **Off** for personal email. Collecting without names uses the label Guest and disables email collection. Avoid asking for identifying details in the prompts if names are unnecessary. A participant can still identify themselves in a response or voice recording.
5. Set the avatar thank-you and retention period, then preview the interview. The preview does not create a session.
6. Use **Card actions → Findings → Share interview** to copy a link, download a QR code, or open an email or WhatsApp invitation. Sharing does not grant board access. A top-level, visible card link opens the interview welcome. The sender must send any invitation themselves.

## Guest experience

A guest accepts the privacy notice before a record is created. Name and email can be prefilled from the signed-in account and changed. Account email is only submitted when requesting a recap. Each guest has a private session credential in session storage for the current tab, card and account. Closing a draft retains that key for resuming on the same device and tab. Closing a completed interview clears the key so the next guest starts fresh. A reusable invitation counts submissions and does not verify uniqueness.

Quick answers save on selection for single-choice controls or on Next for multiple choice and typed answers. Closing before a typed answer is saved may discard the unfinished input. Conversations save each completed exchange. The voice path verifies the conversation, interview nonce and agent ID before replacing provisional browser text. The guest waits for voice synchronization before confirming. The original provider's audio and transcript retention is independent of LivingWiki.

Guests review their own full transcript or questionnaire. Only guest responses can be changed. Saves check the version and carry a retry identifier. A correction invalidates an old summary. Confirming locks the responses and creates a durable job in the same transaction. The job prepares the summary, sends a requested personal recap, and updates Findings. If generation fails after confirmation, the approved answers provide a fallback. No email is required for processing a submission when the organizer allows submission without email.

The receipt includes the participant’s summary, answers, complete transcript attachment and a private link valid for up to 30 days, bounded by the interview's retention. A holder can read or delete that interview. They cannot change answers, resend mail or see other guests. The link uses a URL fragment, excludes private recap routes from analytics and turns off provider click/open tracking. Sent means the provider accepted the message. If confirmation is uncertain, check the inbox before explicitly retrying.

## Findings and privacy

**Findings** is separate from **Analytics**. Only the board owner, platform administrators and active team administrators may open it. An avatar administrator alone cannot see responses. Drafts contribute to the progress count only. Completed interviews appear in these views.

- **Overview** shows combined findings, themes with supporting interviews and session totals.
- **Questions** shows counts per question version and links to the corresponding responses. Selection percentages use answered sessions as the denominator. Skips are counted separately. Multiple selections may sum to more than 100%.
- **Participants** provides search, personal summaries, transcript citations, transcript downloads, deliberate recap resend for previously requested email and deletion.
- **Explore** answers organizer questions using ready summaries with validated links back to the supporting interviews. Check AI interpretations against the saved records. Use the structured counts for exact numbers. Explore supports up to 600 ready responses per query. Combined findings support 5,000 submissions per card.

CSV and Excel exports contain private confirmed responses across the card. The client builds files locally. Print findings / Save PDF opens the browser print dialog with combined findings and question results. Keep exports private. Deleting a record revokes access and invalidates aggregate findings. Previously downloaded copies remain outside LivingWiki.

## Operations and validation

- `interviewCard` handles participant credentials, approved edits, submission and reviewer authorization.
- `createElevenLabsVoiceSession` binds a private interview nonce and disables shared memory and transfers. `talkingCardTransfer` excludes interview cards.
- `runInterviewJob` handles provider sync, summaries, requested email and combined findings. `recoverInterviewJobs` handles pending or expired jobs, interrupted mail submission and retention cleanup.
- Firestore stores private sessions, turns, requests, voices, jobs, rate limits and findings. Existing default-deny rules prevent direct client access. A scheduled cleanup applies the chosen 30, 90 or 365 day retention or keeps records until deletion.

Run `npm run test:interview`, `npm run test:interview:backend` and `npm run build:hosting`. Tests use mock providers and a local Firestore emulator. A release includes Hosting, interviewCard, runInterviewJob, recoverInterviewJobs and createElevenLabsVoiceSession.
