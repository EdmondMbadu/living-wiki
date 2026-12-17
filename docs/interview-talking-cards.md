# Interview Talking Cards

Choose **Add card → Interview Card**. The interview editor shares the avatar, voice, image and interruption controls with Talking Cards. The board badge reads **Interview Card** in both formats. Cards created before the format selector default to **Conversation** mode. Each new session keeps a snapshot of the settings, question IDs and question version, even after the organizer changes the card.

## Convert a regular card

Open **Edit card → Card actions**. Under **Convert this card**, choose **Talking Card** for an open conversation or **Interview Card** for a questionnaire. Use the prefilled avatar or select an existing one. Review the suggested instructions before saving. The Talking Card suggestion uses the card’s title, subtitle and up to 12,000 characters of its notes. New avatars start private.

Choose **Convert to Talking Card** or **Convert to Interview Card** to save the change. The original card keeps its ID, position, photos, notes, links and boards inside. If it has no photo, the avatar portrait can fill that space. Cancel returns to the original edit form with your edits intact.

## Author and share

1. Choose **Conversation** for guided voice or text, or **Quick questions** for a structured questionnaire. An interview contains 1–12 ordered questions.
2. Write a title and purpose. Select a question to edit or reorder it, or choose **Import questions with AI** to preview a list from a document or pasted text. Open **Welcome and thank-you messages** to customize the optional avatar welcome. The avatar reads the welcome exactly as written. If you leave it blank, the script uses the purpose. Guests see the question count and instructions separately. Browsers that block autoplay show **Play intro**. **Read intro** stops playback and reveals the text. Guests can start immediately, even while audio is loading.
3. For quick questions, choose yes/no, one choice, several choices, short text, long text, rating from 1 to 5, date or **Open Field Conversation**. Custom choices require 2–20 distinct labels. The server validates selections against the version the guest started. Optional questions can be skipped. For conversations, choose whether to allow one neutral clarification per question. An explicit refusal counts as a response.
4. Open **Responses and privacy** to set the retention period and choose **Optional**, **Required**, or **Off** for personal email. Collecting without names uses the label Guest and disables email collection. Avoid asking for identifying details in the prompts if names are unnecessary. A participant can still identify themselves in a response or voice recording.
5. Choose **Preview questions and closing** to review the guest experience without creating a session. Select **Continue to avatar**, choose or create an avatar, then select **Add Interview Card**.
6. Use **Card actions → Findings → Share interview** to copy a guest link, download a QR code, or open an email or WhatsApp invitation. These options use one permanent LivingWiki short link. If the short link is unavailable, the original card URL still works. Sharing does not grant board access. A top-level, visible card link opens the interview welcome. The sender must send any invitation themselves.

## Community Summary Talking Cards

On a personal board, open **Add card → Interview Card → Questions**. Turn on **Include Community Summary Talking Card** at the top. It starts off for new interviews and stays on for linked interviews. Turning it on creates a private summary when you save. If the board has an available summary, you can select it under **Connection**. Set the name, welcome, avatar and audience. Save the interview and both cards appear together. The summary initially uses the interviewer’s avatar and voice unless you select another avatar. Voice settings are shared wherever that avatar speaks.

For an existing interview, use **Card actions → Community Summary Card**. After linking, choose **Manage Community Summary** to change the audience, switch cards or disconnect. An interview has one summary at a time. Disconnecting hides the summary, removes its knowledge and preserves the original interviews. Disconnected cards can be reused. Duplicates start disconnected. Removing a summary leaves interview records intact.

- **Private** is the default. The owner can ask about eligible historical and future confirmed submissions. Only authorized organizers can access the combined insights.
- **Community** allows board visitors to ask about combined findings. A separate unchecked option on the interview welcome lets participants share their contribution. Earlier submissions without this acknowledgement, drafts, deleted records and expired interviews are excluded. At least five eligible submissions and a reportable theme or distribution are needed. Submissions are not verified unique people.
- Community themes require at least three supporting submissions and a separate automated privacy review. The review can make mistakes. Avoid sensitive or identifying interview questions. Choice counts stay separate across question versions. Small nonzero groups and their complements suppress the whole distribution.
- **Findings → Community Summary** shows the connection, audience, eligible submissions, theme count and update time. The owner can preview or manage the connection. Use **Refresh insights** to retry a failed update. While a summary is being rebuilt, visitors see a status message.
- **Share your perspective** opens the original interview. Questions to the summary do not become interview evidence. Text and voice use the same version of the combined themes and statistics. These conversations skip shared board memory, transfers, general avatar knowledge and personal recap email.

The server stores only the link and presentation settings with the board. The server-only `community_summary_knowledge` collection holds the current result. The `syncCommunitySummaryCards` board trigger handles linking, audience changes, unlinking and deletion. The interview queue handles generation, retry and expiry. A new revision invalidates previous work. Open conversations periodically recheck access and close stale voice connections. Issued content cannot be recalled from someone who already received it.

## Open Field Conversation

In **Quick questions**, add a question, select **Open Field Conversation** and write the exact opening you want the interviewer to speak. For example, “Thanks for your feedback. Is there anything else you’d like to discuss before we wrap up?” The default is optional with two minutes and up to three neutral follow-ups. Choose 1, 2, 3 or 5 minutes and zero to three follow-ups. The discussion can appear anywhere in the sequence and can be used more than once.

Guests hear or read the question before choosing voice or text. The timer starts on that choice and includes connection time. Reloading or changing input methods keeps the same target time. The interviewer receives only the current discussion as context.

**Start wrapping up after** sets a target. A notice appears 15 seconds before it. The avatar gets a reminder to let the guest finish, thank them and close without another question. At zero the app leaves the microphone connected for the final exchange, or accepts a final typed reply. Voice availability and voice credit limits still apply. Guests can use text without granting microphone permission.

**Finish discussion** returns to the next question or the review screen after voice verification. Closing the window returns to the question with any unsent text for review. Guests can reconnect before the target time. A required discussion with no saved reply offers a written response afterwards. Guests can edit their own replies before confirming the whole survey. No timer submits the survey.

## Question Wizard

Choose **Import questions with AI**. Paste a list or select a text-based PDF, DOCX or TXT file up to 3 MB. The importer accepts up to 40,000 characters and 60 proposed questions. It extracts text on the server and sends that text to the AI for a draft. The importer does not save the source document to the board or knowledge library.

Check the proposed questions, answer types, choices and warnings. Select up to 12. Choose whether to use the suggested title, purpose, welcome and closing. **Append selected** appears when the combined list fits. **Replace current questions** replaces the list in the editor. Applying either option selects Quick questions. Review and edit the result before saving the card. Cancel leaves the survey unchanged. Avatar, voice, retention and identity settings stay unchanged.

## Avatar recordings

When an owner saves a published card, LivingWiki requests both ElevenLabs recordings in the background. The welcome plays on a fresh visit and the thank-you plays once as the guest enters review, before confirmation or email delivery. If preparation fails, the guest screen can request a missing recording. If playback fails, the text is available immediately alongside **Retry audio**. There is no browser speech fallback.

The server derives the scripts from the card or authorized interview session. It caches recordings separately by card, voice, synthesis model and spoken text. Discussion openings are requested on demand for the current question using the private session snapshot. Editing questions or their order reuses the recordings. Changing one script only regenerates that message. Changing the selected voice regenerates both. Private Firestore documents under \`interview_audio\` contain the recording chunks. Access requires a fresh card authorization check. Cached messages do not include participant answers.

## Guest experience

Each visit checks the latest published settings. Empty drafts with outdated questions open the new welcome. Guests who already answered can start over with the latest version or continue the saved questions. Starting over replaces this tab’s resume key and leaves the original record intact. If the questions change between opening and starting, the guest sees the updated welcome and reviews consent again.

A guest accepts the privacy notice before a record is created. Name and email can be prefilled from the signed-in account and changed. Account email is only submitted when requesting a recap. Each guest has a private session credential in session storage for the current tab, card and account. Closing a draft retains that key for resuming on the same device and tab. Closing a completed interview clears the key so the next guest starts fresh. A reusable invitation counts submissions and does not verify uniqueness.

Quick answers save on selection for single-choice controls or on Next for multiple choice and typed answers. Closing before a typed answer is saved may discard the unfinished input. Conversations save each completed exchange. The voice path verifies the conversation, interview nonce and agent ID before replacing provisional browser text. The guest waits for voice synchronization before confirming. The original provider's audio and transcript retention is independent of LivingWiki.

Guests review their own full transcript or questionnaire. Only guest responses can be changed. Saves check the version and carry a retry identifier. A correction invalidates an old summary. Confirming locks the responses and creates a durable job in the same transaction. The job prepares the summary, sends a requested personal recap, and updates Findings. If generation fails after confirmation, the approved answers provide a fallback. No email is required for processing a submission when the organizer allows submission without email.

The receipt includes the participant’s summary, answers, complete transcript attachment and a private link valid for up to 30 days, bounded by the interview's retention. A holder can read or delete that interview. They cannot change answers, resend mail or see other guests. The link uses a URL fragment, excludes private recap routes from analytics and turns off provider click/open tracking. Sent means the provider accepted the message. If confirmation is uncertain, check the inbox before explicitly retrying.

## Findings and privacy

**Findings** is separate from **Analytics**. Only the board owner, platform administrators and active team administrators may open it. An avatar administrator alone cannot see responses. Drafts contribute to the progress count only. Completed interviews appear in these views.

- **Overview** shows combined findings, themes with supporting interviews and session totals.
- **Questions** shows counts per question version and links to the corresponding responses. Selection percentages use answered sessions as the denominator. Skips are counted separately. Multiple selections may sum to more than 100%. Discussion results include total elapsed minutes and, when available, AI themes linked to supporting confirmed answers for that question version.
- **Participants** provides search, personal summaries, transcript citations, transcript downloads, deliberate recap resend for previously requested email and deletion.
- **Explore** answers organizer questions using ready summaries with validated links back to the supporting interviews. Check AI interpretations against the saved records. Use the structured counts for exact numbers. Explore supports up to 600 ready responses per query. Combined findings support 5,000 submissions per card.

CSV and Excel exports contain private confirmed responses across the card. Surveys with discussion exchanges include a **Discussion transcript** column. The per-question answer preview is capped at 6,000 characters. Full exchanges are retained in transcript downloads and exports. The client builds files locally. Print findings / Save PDF opens the browser print dialog with combined findings and question results. Keep exports private. Deleting a record revokes access and invalidates aggregate findings. Previously downloaded copies remain outside LivingWiki.

## Operations and validation

- `interviewCard` handles participant credentials, approved edits, submission and reviewer authorization.
- `createElevenLabsVoiceSession` binds a private interview nonce and disables shared memory and transfers. `talkingCardTransfer` excludes interview cards.
- `runInterviewJob` handles provider sync, summaries, requested email and combined findings. `recoverInterviewJobs` handles pending or expired jobs, interrupted mail submission and retention cleanup.
- Firestore stores private sessions, turns, requests, voices, jobs, rate limits and findings. Existing default-deny rules prevent direct client access. A scheduled cleanup applies the chosen 30, 90 or 365 day retention or keeps records until deletion.

Run `npm run test:interview`, `npm run test:interview:backend` and `npm run build:hosting`. Tests use mock providers and a local Firestore emulator. A release with Community Summary support includes Hosting, interviewCard, runInterviewJob, recoverInterviewJobs, syncCommunitySummaryCards, createElevenLabsVoiceSession, talkingCardTransfer and mastermindReview. Publish the backend before enabling the new UI. No client reads of summary knowledge or interviews are needed.
