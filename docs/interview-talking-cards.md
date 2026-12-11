# Interview Talking Cards

Choose **Interview Talking Card** from Add card. The existing avatar, voice, image, knowledge and interruption controls are reused. The new interview section defines the title, purpose, 1–12 ordered questions, required/optional flags, one optional neutral clarification per question, closing message, and record retention (until deleted, 30, 90 or 365 days). Questions have stable IDs and each session keeps its own settings snapshot and question version when an author later edits the card.

## Participant experience

A signed-in participant's editable name and email are prefilled from their account. Guests enter a name before starting. Participants see and accept the private transcript/findings notice (including the existing voice provider’s audio/transcript retention) before any interview record is created. Responses can be given by text or voice using the existing conversation component. Private session credentials are kept in sessionStorage for resuming in the same tab/account.

Finish interview saves pending voice messages before opening the review. Participants review their individual summary, add corrections without overwriting original words, and provide a valid email with an explicit recap request. Required questions need an answer or explicit refusal. Submission is durable and recap delivery is asynchronous. Failures leave the original interview available for retry; ambiguous provider acceptance is never automatically resent. Participants can delete their interview from the review or their private recap link.

The personal email contains a summary, answers by question, a full written transcript attachment and a private 30-day recap link. It never contains combined findings or other participants' responses. `sent` means the email provider accepted the request, not proof of inbox delivery. A receipt token can read or delete that interview, but cannot change answers or submit or resend mail. Tokens live in URL fragments and private recap routes are excluded from analytics/context URL reporting.

## Findings is separate from Analytics

On an Interview Talking Card, **Card actions → Findings** opens its own private workspace. Existing Analytics routes and menu entries stay available. Combined findings appear above interview counts, followed by searchable individual interviews. Opening a participant shows their summary first, name/email, question version, recap status, answers with transcript citations, complete paginated transcript, full transcript download, explicit recap resend and deletion. A failed summary has its own retry action.

Only the board owner, platform administrators and active team administrators can review findings. Being an avatar administrator alone does not grant access to private interview responses. Interview answers are excluded from shared board memory, public Alter Ego collections and card transfers.

Combined themes contain validated supporting session IDs; displayed counts are computed from unique saved source IDs. Drafts are excluded, question versions are disclosed and sessions are not presented as verified unique people. New submissions, summary updates and deletions invalidate old combined findings. The current aggregate worker supports up to 5,000 submitted interviews per card; above that it reports a need for a narrower reporting window instead of silently dropping interviews. All individual interviews remain saved.

## Backend and recovery

- `interviewCard`: capability-protected participant operations and authenticated reviewer operations.
- `runInterviewJob`: document-created worker for private summaries, verified provider transcripts, recap submission and combined findings.
- `recoverInterviewJobs`: five-minute recovery for pending/expired jobs, uncertain interrupted mail submission and record retention cleanup.
- `createElevenLabsVoiceSession`: reuses the existing voice factory with a server-issued private interview nonce, isolated interview instructions and existing credit accounting.
- `talkingCardTransfer`: excludes Interview cards from both sides of transfers.

Private collections are `interview_sessions` (with turns, requests and voice bindings), `interview_jobs`, `interview_findings` and `interview_limits`. Existing Firestore default-deny rules block direct client access. There are no rules, IAM or existing ElevenLabs agent configuration changes. API checks enforce board visibility and session binding. Full transcripts are stored as individual turn documents and paginated; they do not use the ordinary short recap window. Provider transcripts replace provisional browser voice messages only after conversation ID, nonce and agent ID are verified. A provider transcript that omits saved user responses is not substituted for the browser record.

Worker leases and deterministic submission jobs prevent duplicate automatic sends. Unknown network acceptance is marked `uncertain`; explicit participant/reviewer retry may resend a previously accepted email and should be used deliberately. Deleted/expired records cannot be read through old participant or receipt credentials. Deletion invalidates aggregate findings. Retention applies to LivingWiki's saved records; provider processing and retention follow the existing voice provider configuration.

## Validation

`npm run test:interview` runs the new UI plus shared conversation, editor, serialization and persistence tests. `npm run test:interview:backend` runs emulator integration tests alongside existing Alter Ego, ordinary and event card tests. Provider and mail calls are mocked in automated tests; they do not send real emails or microphone recordings. `npm run test:alter-ego` covers the broader existing card and transfer UI suite. `npm run build:hosting` checks all localized production builds and board bundle performance.
