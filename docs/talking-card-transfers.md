# Pass the conversation

Talking cards can transfer a visitor to another eligible Talking Card on the **same board**. The guide picker is visible outside the memory panel. Explicit, unambiguous requests switch directly without another confirmation; relevant topics produce one offer. A spoken yes connects automatically, with optional accept/decline controls. Guide selection and earlier dialogue sit in the optional picker, and controls disappear during connection in favor of progress feedback. Genuinely ambiguous names produce choices labelled by experience type. If one avatar has a regular conversation and a souvenir experience, a plain request to talk selects the regular conversation automatically; an explicit Alter Ego/portrait request selects that experience. Ordinary topic matching does not recommend another copy of the current character; visitors can explicitly request or choose that experience. Declining suppresses further topic suggestions for those guides in the current board conversation; visitors can still request them explicitly.

## Access and routing

To control incoming transfers, edit the destination Talking Card and open **Pass the conversation**. **Allow incoming transfers to this card** defaults to on. Use **Other names visitors may use** for additional aliases. Existing enabled cards need no re-save.

The browser and transfer function share a name matcher. Explicit requests can use a full name, an authored alias, a unique first or last name, or a supported nickname. For example, “Transfer me to Teddy Roosevelt” selects Theodore even on a board with Eleanor Roosevelt. “Connect me with Roosevelt” asks for a name. “Teddy” then selects Theodore. A generic “yes” cannot resolve that choice. Typed messages during a call use the same logic.

A visitor can finish a thought and ask for another guide in the same turn. For example, “I don’t think the library should close early. Can I talk to Mark Twain, please?” routes directly to Twain. The library comment stays in the conversation excerpt without becoming a new question. “All right, if you can transfer me to Mark Twane” also works. A cancellation such as “Actually, no, stay here” in the same turn prevents the switch. The browser regression test follows Franklin → Roosevelt → Twain and requests a return to Franklin with the optional topic matcher offline.

The request can also come first. The app checks individual clauses for a named destination before normalizing punctuation. In “One moment. Can you, can you connect me to Teddy? I want to talk to him about Twain,” the destination stays Teddy. A later pronoun or explanation cannot displace the named request. Two distinct requests in one turn prompt a choice. Asking to speak with the current guide does not open the picker.

The browser handles polite requests such as “I was wondering if you could connect me with Mark Twain” and “I would like you to do a transfer to Theodore Roosevelt” before the guide generates a reply. This also works after a spoken introduction, a pause, or a previous switch. A nameless request opens a spoken choice. A later question or cancellation supersedes a pending lookup. A preparation failure keeps the current call available for a spoken “try again”.

Only unresolved requests and potential topic suggestions need a model. The callable sends Vertex AI one bounded request with the current text and compact guide descriptions. It validates the returned positions against the authorized directory. A weakly heard name requires a spoken confirmation. Only an independently recognized request for a specific description with one high-confidence match can connect directly. Private reviews and private interviews stay out of this lookup.

The optional lookup allows one attempt of up to three seconds. The daily limits are 200 model calls per board and 1,000 across the project, counted in UTC in `talking_card_transfer_limits`. Named switches and preparation remain available if that allowance runs out. Each preparation checks current board access and reloads just the source and destination avatars.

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

The conversation component starts a named switch from the voice transcript. A second provider tool call for the same turn shares that operation. A confirmed single offer accepts “please, yes” as well as “yes, please.” An actual ambiguity still requires a spoken name. The full directory remains behind the optional picker when there are many choices. A pause does not discard a pending offer. If destination preparation fails while the source is still connected, saying “try again” retries the same target.

### Diagnosing a missed transfer

1. Check the **whole** visitor turn, including false starts and the words after the name. Reproduce with a synthetic equivalent in the shared matcher and the component tests. Check that only the requested destination is passed to `prepare` even when optional routing fails.
2. Compare the latest spoken question with the current offer. A single named suggestion accepts consent. A list of choices waits for a name. A `none` result after consent means there was no matching pending action. Check whether the guide asked for confirmation while the app expected a name.
3. Verify a new voice session for the target card and the incoming handoff. An HTTP 200, a visible button, a normal disconnect or a provider label of “success” alone does not establish that the visitor reached the next guide. The old connection can close before its tool result arrives.
4. Inspect `Optional board guide matching unavailable` separately. Its numeric status comes from the optional topic provider. A named guide, a spoken approval of an existing offer, and a spoken retry should all work without this provider. Keep test transcripts synthetic and never include visitor content in logs.

### Names and consent

The app checks names against eligible guides before calling the optional topic matcher. A small spelling difference or word split can still match a direct request or a reply to a guide choice. For example, “Theodor Rosevelt” and “Teddy Rose felt” both select Theodore. “Rosevelt” by itself still asks which Roosevelt, and an agent guessing a first name cannot make that decision. The visitor can answer “I meant Eleanor, please.”

A named “I am ready to connect you to…” counts as an offer. It does not start a transfer on its own. The visitor can say “I'm ready” or “go ahead” once. A clear named request already starts the transfer, even if the agent never calls the tool. A validated offer takes precedence over a slower topic lookup. If preparation fails, the original guide's sound returns and Try again retries the selected guide. The receiving session enforces the voice allowance independently of the credit display refresh.

Selecting a Talking Card on a board starts voice automatically once the avatar, guest consent and any sponsored allowance are ready. Switching to text or closing the dialog cancels that start. Approved voice handoffs also continue automatically. The voice service enforces credit limits, and spending personal credits requires an explicit choice. Browser permissions, event recording consent and Alter Ego photo consent still apply.

Natural approvals (for example, “yes, please go ahead”) and a named guide choice from the current offer are accepted without an extra button. The transcript detector and ElevenLabs client tool share one in-flight transfer evaluation; an approval of an actual shown/spoken offer arriving during topic matching waits for that match instead of being dropped. A yes to an ordinary question never approves a future background suggestion. Explicit spoken requests are handled immediately, including requests after a spoken false start. Unsolicited topic suggestions still ask once; mere name mentions do not switch guides.

Brief time phrases such as “for a bit” and “for a few minutes” are removed from the requested name. Multiple requests for the same unambiguous guide in one turn count once. Different matching guides still require a choice. If only one of several requested alternatives matches, the visitor can confirm that specific candidate with a single yes. An unknown name on a two-card board cannot authorize a transfer on its own.

### One live spoken confirmation

Preparation silences the source while the app rechecks both guides. Failed preparation restores the source audio and keeps the original session available. On an approved, ordinary voice request the client can return `handoff_ready` to the existing ElevenLabs transfer tool exactly once, with a single sentence in the call language using the verified destination name. For example, “Okay, I’ll transfer you to Isaac Newton now.” The current voice speaks it live. LivingWiki creates no separate recording, issues no speech ticket and adds no artificial user turn. The line stays out of the outgoing handoff, memory and recap.

The transcript and the tool share one evaluation. The tool receives the verified result before playback, even if it arrived during preparation. The app mutes the microphone for that final line and waits for playback to finish before opening the new guide. A short silence between audio packets is tolerated. A missing tool (1.2 seconds after preparation), silent response (2 seconds), stalled audio (4.8 seconds), unexpected confirmation question or dropped connection releases the switch. Closing the conversation cancels it. Picker selections, text chats, private reviews and special experiences retain their existing direct transitions. `connecting` still instructs the agent to stop speaking.

### Continuing a discussion

For an answered question, the next guide acknowledges the previous guide and asks whether to continue. When a short English subject can be identified, the opening mentions it. The voice override, requested greeting and text screen use the same opening logic. The client sends a pending question only when it has not been answered. The greeting does not consume the transfer before the visitor can switch modes.

A live handoff takes precedence over the browser memory excerpt. It carries up to eight recent dialogue turns and up to two earlier guide segments of four shorter turns each. The server checks the board placements and guide identities. Commands and approvals are filtered out before applying length limits. The original transcript is unchanged.

If summarization is unavailable, enabled memory for a signed-in visitor can use up to two recent unsummarized excerpts from the visitor’s own board sessions. The fallback checks the generation, expiration, board, card and avatar. It does not save new copies, alter retention or speak raw stored dialogue as an opening. A completed summary supersedes the temporary excerpt. Forgetting or disabling memory revokes its generation.

Run `npm run test:mastermind`, `npm run test:board-memory` and `npm run test:board-memory:backend` for regression checks. The optional `node scripts/test-board-transfer-voice.mjs --continuation` uses the live Franklin board roster and a short synthetic provider call. It checks the greeting and two specific details that appear only in Franklin’s reply. It requires project credentials and consumes voice usage.

Use `node scripts/test-board-transfer-voice.mjs --chain` to prepare two successive transfers on the live board and open a synthetic voice session as Mark Twain. The check expects Twain to greet the visitor on Roosevelt’s topic and recall details from both previous guides. It uses the same credentials and consumes voice usage.
