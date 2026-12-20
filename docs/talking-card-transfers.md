# Pass the conversation

Talking cards can transfer a visitor to another eligible Talking Card on the **same board**. The guide picker is visible outside the memory panel. Explicit, unambiguous requests switch directly without another confirmation; relevant topics produce one offer. A spoken yes connects automatically, with optional accept/decline controls. Guide selection and earlier dialogue sit in the optional picker, and controls disappear during connection in favor of progress feedback. Genuinely ambiguous names produce choices labelled by experience type. If one avatar has a regular conversation and a souvenir experience, a plain request to talk selects the regular conversation automatically; an explicit Alter Ego/portrait request selects that experience. Ordinary topic matching does not recommend another copy of the current character; visitors can explicitly request or choose that experience. Declining suppresses further topic suggestions for those guides in the current board conversation; visitors can still request them explicitly.

## Access and routing

To control incoming transfers, edit the destination Talking Card and open **Pass the conversation**. **Allow incoming transfers to this card** defaults to on. Use **Other names visitors may use** for additional aliases. Existing enabled cards need no re-save.

The browser and transfer function share a name matcher. Explicit requests can use a full name, an authored alias, a unique first or last name, or a supported nickname. For example, “Transfer me to Teddy Roosevelt” selects Theodore even on a board with Eleanor Roosevelt. “Connect me with Roosevelt” asks for a name. “Teddy” then selects Theodore. A generic “yes” cannot resolve that choice. Typed messages during a call use the same logic.

The optional topic matcher can fail independently of the directory and preparation steps. If logs show `Optional board guide matching unavailable`, check the provider status separately. Reproduce with the same eligible names and a classifier that fails the test if invoked. When a request remains unresolved, the visitor can name or select a guide without leaving the current call.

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

Publish the compatible web client before enabling the provider tool. Browser regressions run in `npm run test:mastermind` and `npm run test:alter-ego`. The default `npm run test:firestore-rules` includes `tests/firestore/talking-card-transfer.integration.test.mjs` for access, aliases, shared surnames, semantic proposal validation, large boards and private-context exclusion. No guest emails are sent by these tests.


## Smooth voice handoffs

An approved voice handoff starts the receiving voice automatically, including on public boards where a fresh session normally shows the sponsored allowance first. Credit limits are still enforced by the existing voice factory; exhausted credit, browser permission or a new recording/privacy consent can still require action. A fresh event recording or Alter Ego photo/consent gate is not skipped.

Natural approvals (for example, “yes, please go ahead”) and a named guide choice from the current offer are accepted without an extra button. The transcript detector and ElevenLabs client tool share one in-flight transfer evaluation; an approval of an actual shown/spoken offer arriving during topic matching waits for that match instead of being dropped. A yes to an ordinary question never approves a future background suggestion. Explicit spoken requests are handled immediately, including requests after a spoken false start. Unsolicited topic suggestions still ask once; mere name mentions do not switch guides.

Once an approved transfer starts, the old guide's audio is silenced so it cannot talk over the connection. Failed preparation restores that audio and keeps the original session available. One progress panel replaces the checking/connecting/reply indicators and extra start controls until the receiving session connects. The live agent instructions explicitly prohibit repeated permission requests and holding phrases while the application displays connection progress.
