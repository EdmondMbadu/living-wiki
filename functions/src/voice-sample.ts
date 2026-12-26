import { HttpsError } from 'firebase-functions/v2/https';

// The transcript is needed only for speaker labels. Never save or log its contents.
export async function checkSampleSpeakers(
  file: Blob, filename: string, apiKey: string, request: typeof fetch = fetch,
): Promise<void> {
  const form = new FormData();
  form.append('file', file, filename);
  form.append('model_id', 'scribe_v2');
  form.append('diarize', 'true');
  form.append('tag_audio_events', 'false');
  const words = await request('https://api.elevenlabs.io/v1/speech-to-text', {
    method: 'POST', headers: { 'xi-api-key': apiKey }, body: form, signal: AbortSignal.timeout(60000),
  }).then(async response => response.ok ? (await response.json()).words : null).catch(() => null);
  const counts = new Map<string, number>();
  if (Array.isArray(words)) {
    for (const word of words) {
      if (word?.type === 'word' && typeof word.speaker_id === 'string' && word.speaker_id) {
        counts.set(word.speaker_id, (counts.get(word.speaker_id) ?? 0) + 1);
      }
    }
  }
  if (!counts.size) {
    throw new HttpsError('unavailable', 'The speaker check could not confirm speech. Listen to the recording and try again.');
  }
  // A single misattributed syllable should not disqualify a whole take.
  if ([...counts.values()].filter(count => count >= 3).length > 1) {
    throw new HttpsError('failed-precondition', 'The speaker check detected more than one voice. Try a recording with only your voice.');
  }
}

// Scoped to a single server-managed atlas_integrations document. The editor
// can choose the public key, never supply a provider voice ID or grant access.
export function licensedAvatarVoice(value: unknown, now = Date.now()) {
  const grant = value as Record<string, unknown> | undefined;
  if (grant?.enabled !== true || typeof grant.key !== 'string' || !/^[a-z0-9-]{1,64}$/.test(grant.key)
    || typeof grant.name !== 'string' || !grant.name.trim()
    || typeof grant.provider_voice_id !== 'string' || !/^[a-zA-Z0-9_-]{1,160}$/.test(grant.provider_voice_id)
    || typeof grant.expires_at_ms !== 'number' || !Number.isFinite(grant.expires_at_ms)
    || grant.expires_at_ms <= now) return null;
  return {
    id: 'licensed-' + grant.key, name: grant.name.trim().slice(0, 120),
    providerVoiceId: grant.provider_voice_id, style: 'Licensed voice',
  };
}

export function personalSpeechQuality(quality: unknown) {
  return quality === 'quality' ? {
    model: 'eleven_multilingual_v2',
    settings: { stability: 0.5, similarity_boost: 0.86, style: 0, use_speaker_boost: true },
  } : {
    model: 'eleven_flash_v2_5',
    settings: { stability: 0.5, similarity_boost: 0.75, style: 0, use_speaker_boost: false },
  };
}

export function voiceGrantValid(integration?: Record<string, unknown>): boolean {
  const voice = integration?.speech_voice as Record<string, unknown> | undefined;
  if (voice?.source !== 'catalog' || !String(voice.catalog_voice_id).startsWith('licensed-')) return true;
  const grant = licensedAvatarVoice(integration?.licensed_voice);
  return !!grant && voice.catalog_voice_id === grant.id && voice.provider_voice_id === grant.providerVoiceId;
}
