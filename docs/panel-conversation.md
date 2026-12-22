# Panel Conversation

A panel is a private session for one signed-in moderator and the accessible talking cards on one personal board. Owners can use private boards. Signed-in visitors can use public or unlisted boards when visitor access is enabled. Starting a panel does not change the board, the card voices, personal chat threads or the review host.

## Using a panel

1. Open **Set up panel** below the board cover. Select a host, add an optional topic and choose a language. The existing review host is suggested when eligible.
2. Choose **Open discussion** for one main reply and at most one optional contribution, **By invitation** for directed questions, or **Roundtable** for short discussions of up to four replies or 90 seconds.
3. Turn on the microphone to ask by voice, or leave it off and use the composer. Turn off saved voices before starting for text only.
4. Say “Teddy, do you agree with Twain?” to give Theodore the first reply. A shared surname such as “Roosevelt” prompts for a choice. “Only Ada for this question” excludes additions. “Mute everyone except Ada” starts solo mode. Use the portrait menu to pin, ask next, solo, or change host.
5. **Take floor** interrupts immediately. **Pause** stops the microphone and playback. Pausing still uses elapsed room time. **End** closes the connection and releases media devices. After a network drop, the open dialog can rejoin paused for up to ten minutes. Closing the dialog or refreshing loses this in-memory recovery state.

## Room boundaries

- The browser checks candidate placements. The server independently verifies the board, owner and avatar records. Team boards, hidden ancestors, author-only cards, duplicate avatars, special workflows and transfer opt-outs do not participate.
- One authenticated socket owns a lease per user. The service revalidates access and watches the board, lease, rollout and current avatar. Raw input samples go to the transcription provider only while the mic is enabled. Personal voice records must still be ready and match the saved voice.
- Only a final moderator message can change the discussion or issue a command. English commands and name matching are deterministic. The model may propose a follow-up from the permitted list. The director alone assigns the next turn.
- Each turn has an abort signal, monotonic number, ordered audio packets and a browser acknowledgment. Cancellation silences scheduled sources immediately. Only delivered text or an acknowledged prefix is available to later speakers. The last eight delivered lines go to the selected speaker with its own profile and scoped facts.
- The server retains a rolling window of 32 lines in memory. Reconnection can resubmit up to 16 from the same open component. Neither transcripts nor raw audio are stored as panel records in Firestore. Provider processing and retention policies apply. Logs contain the random room identifier, turn, timing and outcome.
- The current limits are 20 minutes and 64 replies per room, 100 setup requests, 20 starts and 160 turns per account per UTC day. Generated Mastermind avatars also use the existing board answer limit. There is one shared voice reservation per applicable room. Its budget counts elapsed time including pauses. When it runs out, the room switches to text.
- A short-lived lease in `panel_leases` prevents concurrent connections. A heartbeat refreshes the lease and the voice reservation. The credit reconciler settles a lost panel from its last heartbeat. `panel_usage` contains counters. These collections and `panel_settings` are server-only.

## Checks and release

- `npm run test:panel` runs the policy and transport tests, Chrome playback and room tests, and the Firestore emulator suite. It uses no live model calls. `npm run test:mastermind` covers the adjacent flows.
- `npm run prepare:panel` builds the Node service in `tmp/panel-service`. The Firebase Hosting deployment does not update this service.
- The service name is `livingwiki-panel` in `us-central1`. The web client uses the Firebase project number and the Cloud Run regional URL. The application validates a Firebase ID token on the first socket message. The HTTP health endpoint is `/health` and the WebSocket path is `/room`.
- Use the project runtime identity with Firebase Auth, Firestore, Vertex AI and the ElevenLabs secret. Set `GCLOUD_PROJECT`, `PANEL_VISITORS`, and the existing voice credit administrator configuration. Inject `ELEVENLABS_API_KEY` from Secret Manager. The initial service uses 0–4 instances, concurrency 24, 512 MiB and a 1,650-second timeout.
- When changing credit settlement, deploy `reconcileVoiceCredits` alongside the service. Build Hosting with the repository PostCSS configuration and runtime config. Verify the board entry, sign-in page and existing one-on-one controls after publishing.
- The optional server-only Firestore document `panel_settings/rollout` accepts Boolean fields. Set `automatic` to false to stop automatic additions, `voice` to false for text-only rooms, `visitors` to false for owners only, or `enabled` to false to block the service. Affected running rooms close so they cannot keep an older policy. The board invitation can still appear while the service is disabled.

