# Pass the conversation

Talking cards can transfer a visitor to another eligible Talking Card on the **same board**. The guide picker is visible outside the memory panel. Explicit, unambiguous requests switch directly without another confirmation; relevant topics produce one offer. A spoken yes connects automatically, with optional accept/decline controls. Guide selection and earlier dialogue sit in the optional picker, and controls disappear during connection in favor of progress feedback. Ambiguous names produce choices labelled by experience type. Ordinary topic matching does not recommend another copy of the current character; visitors can explicitly request or choose that experience. Declining suppresses further topic suggestions for those guides in the current board conversation; visitors can still request them explicitly.

## Access and routing

`talkingCardTransfer` handles directory, route and prepare operations. Every operation rechecks board visibility/team access, visible card placement and avatar availability. Hidden ancestors, author-only cards and cards with incoming transfers disabled are excluded. Preparation validates the target again immediately before switching. The directory is independent of board visitor memory and is fetched only inside an opened experience, never while initially loading a board.

The optional `conversation.transfer` settings contain incoming-transfer enablement, specialties, aliases and a recommendation description. These are card-specific and survive the existing editor/draft/board persistence flow. Existing cards use their current names, role and atlas description/landing summary as defaults. Routing uses compact descriptions rather than raw private documents or persona prompts; creators should add specialties for precise knowledge matching. Semantic matching processes the eligible directory in bounded batches, including guides beyond the old memory-roster limits. A model result can only propose existing allowed card IDs; it cannot authorize an automatic switch.

## Continuity and privacy

The application releases the old voice session and recreates the destination experience with its own identity, voice and knowledge. The previous mode/language and each guide's own text history are retained in tab-local service state for up to 30 minutes. Returning event cards restore preferences and the itinerary draft with its server revision/edit credential. Account changes, board changes and a normal conversation close clear this transient state. No photo, private access key or original document is part of a handoff.

A normal/event handoff carries the latest substantive question and up to eight shortened turns. Transfer requests, confirmations, and connection offers are excluded; context is captured before the transfer discussion. The complete original transcript stays available for history and recap. An explicit switch does not replay a question already answered; a topic offer retains its pending question through approval. The receiving endpoint verifies both placements before adding the excerpt as untrusted reference context. The receiving guide is explicitly told the arrival is already complete and given its own identity. Voice startup installs this context before sending a pending question. Speaker-labelled history remains available inside the guide picker. Normal-card recap emails can include the successive nonprivate segments with named speakers. Event recap delivery keeps its existing verified event-session/itinerary scope; transferring does not silently expand recording consent or send an email.

Alter Ego destinations always retain the required photo/consent gate. Outgoing private interviews save their progress before the wrapper switches cards. Private interview turns never become another guide's handoff, board memory, ordinary transcript history or ordinary recap. Requests and confirmations used solely to transfer are removed from the private character-answer transcript.

## Voice capability

All talking-card clients register `request_board_transfer` alongside existing event tools. It uses the actual latest visitor transcript rather than trusting an LLM-supplied destination or permission flag. The additive provider migration defaults `board_transfer_available` to false, so non-card/older clients retain existing behavior. New board clients set the capability, validate proposals in LivingWiki and reuse the application switcher. Existing tool IDs, voices, models, interruption behavior and recording policies are preserved.

Inspect provider configuration with `node scripts/configure-board-transfer-voice.mjs`; only `--apply` mutates it. The migration reads the existing Secret Manager credential without printing it and writes private backup snapshots under ignored `tmp/board-transfer-agent-backups/`. It is idempotent and verifies the stored tool attachment after each update.

Deploy the backend serially:

```sh
node scripts/deploy-functions.mjs talkingCardTransfer,createElevenLabsVoiceSession,askAtlas,askPublicAtlas,askEventGuide --batch-size=1
firebase deploy --only hosting --project living-atlas-7622a
node scripts/configure-board-transfer-voice.mjs --apply
```

Publish the compatible web client before enabling the provider tool. Browser regressions are included in `npm run test:alter-ego`. Emulator regressions in `tests/firestore/talking-card-transfer.integration.test.mjs` cover access, aliases, semantic proposal validation, large boards and private-context exclusion. Existing card, memory, event and Alter Ego suites are run alongside them. No guest emails are sent by these tests.
