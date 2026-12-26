# Personal voice recordings

**Edit Card → Voice → My voices → Record or upload** and Studio use the same recorder. A short microphone test is playable. A voice needs 20–180 seconds of audio, up to 60 MB. Microphone recordings stop at 120 seconds. Aim for 60–90 seconds of natural speech from the person creating their own voice.

High fidelity requests unprocessed microphone audio at 48 kHz, mono, with a target encoding rate of 192 kbps. Browser support varies. It also disables the provider's noise removal. Turn it off before recording for browser processing and provider noise reduction. For an upload, this option controls provider noise removal only.

Playback uses the local file. Level checks estimate volume, clipping, long pauses and background noise. They cannot verify speaker identity or predict similarity. Discarding or replacing a take resets consent. Creating a voice uploads the sample to the private voice library. In the card editor the last original is available for comparison until the editor closes or another recording setup opens.

The optional speaker check runs after consent and before voice creation. It uses the ElevenLabs speech-to-text permission and can incur transcription charges. LivingWiki counts speaker labels without saving the transcript. If multiple speakers have at least three words each, or the check fails, creation stops and the user can review their sample. A check can miss a brief interruption or mistake a change in delivery for a second speaker.

The personal voice quality setting applies to synthesized previews and generated avatar replies. New selections default to Multilingual v2. Existing avatars without an explicit preference retain Flash v2.5. Save the card to apply the setting. Live calls use the configured conversational agent. Studio tour and video narration retain their existing settings.

## Licensed avatar voices

A platform operator can provision one approved ElevenLabs voice per existing avatar. Verify that the provider account has access and that the license covers the avatar and its uses. In the server-managed Firestore document `atlas_integrations/{atlasId}`, set a `licensed_voice` map with these fields.

| Field | Value |
| --- | --- |
| `enabled` | Boolean set to true for an active grant |
| `key` | Unique public key for this grant, 1–64 lowercase letters, numbers or hyphens |
| `name` | Display name |
| `provider_voice_id` | Approved ElevenLabs voice ID |
| `expires_at_ms` | Expiration in Unix milliseconds |

Reopen the card editor. The licensed voice appears first in the voice catalog for that avatar. Select and save it. Use a new key when changing voices. To revoke a grant, set `enabled` to false. Future requests for the saved voice will fail until a replacement is selected. Already issued call credentials and rendered audio may remain usable.

## Verification

Run `npm run test:avatar-voice` to exercise the recorder in muted headless Chrome with a synthetic microphone. Run `npm --prefix functions run build` followed by `node --test functions/scripts/test-voice-sample.cjs` for provider and avatar integration checks with local stubs.
