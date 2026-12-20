# Private Mastermind Reviews

**Board settings → Add document or idea** is off by default, including on copies. Turning it on requires one regular Talking Card visible to visitors. A single card hosts automatically. With several cards, choose the review host and save. Board search does not affect this list. Hidden cards, cards beneath hidden parents, Event, Alter Ego, Interview and Community Summary cards do not participate. Removing the host turns reviews off until a new host is chosen. Turning reviews off hides the board entry and blocks new discussions. Participants retain read access to saved reviews through My reviews until expiry or deletion.

Team editors can configure reviews in the working copy. Visitors see the setting on the published listing only. Team public and unlisted listings require public avatars. Private review calls are kept out of team voice history.

The document button below the board hero opens the form in one click and names the host. When a visitor returns to a regular advisor in the same tab with a private review on that board, they can explicitly continue with the document or start a separate chat. Ordinary board conversations never inherit the private source.

## Visitor experience

The visitor chooses a document or image (up to 20 MiB), or pastes an idea of at least 20 characters. Name and focus are optional. Blank fields default to Guest and a request for key points, the biggest risk and one next step. Account names and email addresses prefill the private forms and remain editable. The visitor agrees to the private review notice before processing. Upload progress, reading status, advisor preparation, transcript synchronization, synthesis, and email delivery have explicit states and retry controls.

After upload, the server saves the original passages before preparing feedback. The host opens automatically with a grounded assessment and can recommend other advisors when available. With one host, text and voice stay with that host throughout the review. The first assessment also produces the shared brief. If assessment fails, the saved source can be reused. Both ingest and enter support returning the first page of the updated review, with the same pagination as read. A filename and reading notes remain visible in the private chat. Simple English document availability questions return the verified source name and an excerpt directly. Voice receives a source sample and a bound lookup tool. Each advisor's initial assessment uses the same versioned original source and forms independently of other advisor opinions. Text and voice reuse the shared Talking Card component, including interruptions and approved automatic transfers. “Next advisor” and explicit named transfers stay inside the private review; they never stage private messages in the ordinary board transfer cache or board visitor memory.

The report separates individual assessments, written perspectives versus discussed advisors, and synthesis. A synthesis uses the complete saved transcript, not the short transfer context. Voice transcripts must be verified against ElevenLabs agent ID, conversation ID, and the server-issued review/card/version nonce before synthesis. Downloadable transcripts retain speaker attribution and all saved turns, with paginated reads beyond 100 messages.

An original source is immutable after ingestion. Starting a different document or revision creates a fresh review/round, so expert feedback and citations cannot silently mix versions.

### Voice handoffs

When an advisor offers to connect the visitor with another advisor, the app looks for a name on this review’s roster. For example, “I suggest Rabindranath Tagore. Would you like me to connect you with him?” opens a choice. “Yes” or “Please connect me” starts the switch immediately. A decline or a change of subject clears the offer.

In an explicit English request, a unique surname can resolve a misheard given name. Shared surnames prompt a choice. A repeated transfer command can recover a named request across up to three consecutive failed exchanges. An ordinary “yes” cannot revive those past requests.

The app mutes the departing advisor, syncs the voice session, and starts the new advisor with the same review and language. The voice transcript and provider tool share one switch. The short handoff omits transfer instructions while the saved discussion remains available for synthesis.

## Source handling and limits

- PDF files can have up to 60 pages. The reader keeps the text layer and checks illustrations separately. Scans and visual details are processed in up to three concurrent batches of up to three pages each, preserving original page numbers. The whole document goes to the visual reader if the parser cannot split it. A transient failure or invalid reader response triggers one retry of the affected batch within the reading deadline. If only native text is available, the review identifies pages with unverified visuals. Unreadable pages are reported.
- PNG/JPG: visual reading and text extraction, distinguishing observations from interpretations.
- DOCX/PPTX: existing extraction helpers preserve paragraphs/slide numbers. Embedded images, charts, and layout are explicitly not reviewed; PDF/images provide visual feedback.
- TXT/Markdown/pasted text: original passages with paragraph/line references.
- Maximum extracted source: 180,000 characters / 450 passages. Maximum complete transcript: 200,000 characters. Oversized or unreadable inputs fail visibly rather than silently truncating an entire project.
- Office ZIP expansion is bounded. Private Cloud Storage resumable sessions validate expected byte count. Uploads have no Firebase download token or public read rule.

## Privacy and authorization

`mastermind_reviews/{id}` stores the private source brief, goal, owner UID (optional), expiry, source hash/version, and hashed participant capability. Nested `passages`, `feedback`, `turns`, `requests`, and `voices` remain server-only under default-deny Firestore rules. Original files use `mastermind-originals/{id}/source`, also default-denied in Storage. The existing wiki document trigger ignores this prefix.

The public board stores only `{mastermind: {enabled, hostCardId}}`. Its existing owner-only validators type-check this optional configuration. Being a board owner or platform admin does not grant access to somebody else's private review. A signed-in creator may resume their own reviews; guests resume with their secret capability. Email receipts use a separate read-only capability in a URL fragment. Private routes are excluded from analytics and assistant context. Never log document text or capabilities.

Reviews expire after 30 days. The scheduled worker deletes expired originals and the entire nested review tree and removes expired jobs/rate limits. A visitor with the participant capability can delete earlier. Source content remains private to the review; AI and voice processing follows existing provider policies. This feature does not promise provider-side erasure beyond those policies.

## Recovering a document review

If the written review provider returns HTTP 402, a review with readable source text stays available for private voice and document lookup. The advisor record is marked `sourceOnly`. No written assessment or fake opening is added to the transcript. Reopening the chat retries written feedback on the saved material. An illustrated PDF can use its existing text layer with an explicit warning about unread visuals. Image-only uploads require the visual reader or pasted text.

The private ingest and enter calls can stream processing stages and page counts. The reading bar counts completed pages across text and visual checks. It shows activity and elapsed time when a total is unavailable. A transfer shows who is leaving and joining, with the same private file and conversation. Clients without streaming support can still use the normal callable response.

After a successful upload, a server error or timeout during reading can arrive even when the document was saved. The form checks that same private review and opens the host chat when the source is ready. If processing is still active, the form checks progress automatically. If reading stops, **Retry reading document** uses the stored file. A visitor who closed the form can use **Continue review** in the original tab.

Mastermind reads PDFs with the serverless build of PDF.js and browser font loading disabled. The embedded-font regression test generates a two-page PDF using the project's Newsreader font and simulates an interrupted review. A PDF using only standard fonts does not exercise this case.

## Email and background recovery

`mastermindReview` handles authenticated/capability-bound actions. `runMastermindJob` processes durable email/voice jobs; `maintainMastermindReviews` recovers jobs each minute and cleans expiry. Email statuses are `queued`, `sending`, `accepted` (SendGrid accepted), `delivered` (recipient mail server accepted), `failed` (including a confirmed delivery failure), or `uncertain`. Ambiguous outcomes are not automatically resent. A stale sending lease becomes uncertain. Explicit retry is rate-limited.

**Continue review** opens the saved filename with options to continue, upload another document, or request a recap. **View full review** reveals the report and its management tools. **New document** goes straight to the upload form. Closing that form before creating a new review preserves the previous session.

**Finish & recap** opens a short email form. **Edit** expands the excerpt picker. Only submitting the form requests an email. The transcript includes everything said, including passages discussed aloud.

The owner can see the request time and live progress. After SendGrid accepts a request, delivery checks use its message ID. The client polls during the first two minutes and scheduled checks continue with increasing delays. Failed lookups leave the status at accepted. A delivered status cannot establish inbox placement. Older emails without message IDs have no provider lookup. Read-only reports cannot check email status.

The server confirms the queued request before generating the summary. Retries reuse the request ID after a dropped response. The worker waits for verification of recordings already closed at submission. Additional discussion after submission requires a fresh request. A combined summary gets one 18-second attempt. If that fails, the recap uses saved advisor notes and next steps with the complete transcript. The participant can retry the summary from the full review.

The workspace suggests up to three excerpts from advisor citations and explicit locations in the transcript. Use **Change lines** to select a contiguous range or search the stored passages for more choices. Each email can include up to six excerpts, one per source passage, each up to 480 characters. A visual reading may include OCR or a model description of an illustration. Older PDFs with unknown extraction methods are labeled conservatively. Compare those readings against the original.

Only the participant can load the full passage list. At send time the server checks each requested source ID, offset and length against the immutable review and copies the text from storage. The [illustrated recap](visual-recaps.md) includes an insight, a question or three short steps, selected excerpts and a link to the private report. The complete text transcript is attached. The private report holds the full synthesis, individual perspectives and recommendations. The original file stays private. The report key and random receipt token live in the URL fragment. A passage link focuses that selection on the read-only report. Receipts expire with the review. The report key alone cannot open the passage list or retrieve another receipt’s excerpts. Email link tracking is disabled for private reports.

Conversation links come from addresses in the transcript. When a recommendation names a public work without an address, the recap may include a labeled search link for the exact title mentioned. The renderer does not visit links or send private documents to a search engine. Ordinary Talking Card excerpts are optional and excluded from public answer cards.

The additive ElevenLabs migration (`scripts/configure-mastermind-voice.mjs`) inspects by default. `--apply` backs up the shared agent, adds `lookup_review_document`, defaults `review_available` to false, and verifies the existing voice/model/tools/privacy settings remain intact. The client fulfills lookups using the current review capability and the server-issued card/version nonce; no arbitrary review identifier comes from the model.

## Verification

UI suite: `npm run test:mastermind`. Backend and board regression suite:

```
node scripts/run-firestore-rule-tests.mjs tests/firestore/mastermind.integration.test.mjs tests/firestore/board-save.rules.test.mjs tests/firestore/talking-card-transfer.integration.test.mjs tests/firestore/talking-card.integration.test.mjs tests/firestore/event-guide.integration.test.mjs tests/firestore/interview.integration.test.mjs
```

Tests cover two visitors/reviews on one board, read-only receipts, account resume boundaries, expiry, nonexistent/deleted experts, version and voice nonce binding, independently grounded feedback, idempotent text requests, full long transcripts, email ambiguity, and direct Firestore read denial. Board regression checks preserve old visibility, language settings, and generated media while rejecting malformed/cross-owner configuration writes.

Live QA on 2026-12-11 also verified DOCX/PPTX/PDF/PNG/JPG private uploads, two-advisor text review and synthesis, a real voice document lookup using the app's session factory, SendGrid sandbox validation (no delivered email), anonymous 403 responses for stored originals, and the existing Benjamin Franklin arrival behavior. The legacy PDF parser can reject otherwise valid design PDFs; the visual reader is used in that case and the report explicitly warns when the page count could not be independently verified. The board entry and all new report routes passed the production bundle budgets across every locale.
