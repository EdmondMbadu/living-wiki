import { voiceGrantValid } from './voice-sample';
import { createHash, randomUUID } from 'node:crypto';
import { HttpsError } from 'firebase-functions/v2/https';
import { db } from './firebase';
import voices from './stack-narrator-voices.json';

const model = 'eleven_multilingual_v2';
const defaultVoice = (voices.find((v) => v.id === 'warm-storyteller') || voices[0]).providerVoiceId;
const chunkSize = 800_000;

// Private, content-addressed recordings. Only caller-validated, published scripts
// reach this function. Neither participant input nor a download token is stored.
export async function interviewRecording(
  scope: string,
  atlasId: string,
  text: string,
  apiKey: string,
): Promise<string> {
  const integration = await db.doc('atlas_integrations/' + atlasId).get();
  const voice = integration.get('speech_voice');
  if (!voiceGrantValid({ speech_voice: voice, licensed_voice: integration.get('licensed_voice') })) {
    throw new HttpsError('failed-precondition', 'This licensed voice is unavailable.');
  }
  const voiceId =
    (['personal', 'designed', 'catalog'].includes(voice?.source) && voice.provider_voice_id) ||
    defaultVoice;
  const key = createHash('sha256')
    .update(JSON.stringify([scope, voiceId, model, text]))
    .digest('hex');
  const ref = db.collection('interview_audio').doc(key);
  const part = (i: number) => ref.collection('parts').doc(String(i));
  const token = randomUUID();
  const deadline = Date.now() + 55000;
  const unavailable = () =>
    new HttpsError(
      'unavailable',
      'The recording is unavailable. You can read the message or retry.',
    );
  // A cross-instance lease prevents concurrent opens or editor saves from
  // spending credits twice. Never do network synthesis inside a transaction.
  for (;;) {
    const count = await db.runTransaction(async (tx) => {
      const current = (await tx.get(ref)).data();
      if (current?.count) return Number(current.count);
      if (current?.until > Date.now()) return -1;
      tx.set(ref, { token, until: Date.now() + 60000 });
      return 0;
    });
    if (count > 0) {
      const parts = await db.getAll(...Array.from({ length: count }, (_, i) => part(i)));
      return Buffer.concat(parts.map((p) => p.get('bytes'))).toString('base64');
    }
    if (count === 0) break;
    if (Date.now() > deadline) throw unavailable();
    await new Promise((resolve) => setTimeout(resolve, 750));
  }
  try {
    const response = await fetch(
      'https://api.elevenlabs.io/v1/text-to-speech/' +
        encodeURIComponent(voiceId) +
        '?output_format=mp3_44100_128',
      {
        method: 'POST',
        headers: { 'xi-api-key': apiKey, 'Content-Type': 'application/json', Accept: 'audio/mpeg' },
        body: JSON.stringify({
          text,
          model_id: model,
          voice_settings: { stability: 0.45, similarity_boost: 0.8 },
        }),
        signal: AbortSignal.timeout(45000),
      },
    );
    if (!response.ok || !response.headers.get('content-type')?.startsWith('audio/'))
      throw unavailable();
    const bytes = Buffer.from(await response.arrayBuffer());
    if (!bytes.length || bytes.length > 7_000_000) throw unavailable();
    const count = Math.ceil(bytes.length / chunkSize);
    await db.runTransaction(async (tx) => {
      if ((await tx.get(ref)).get('token') !== token) throw unavailable();
      for (let i = 0; i < count; i++)
        tx.set(part(i), { bytes: bytes.subarray(i * chunkSize, (i + 1) * chunkSize) });
      tx.set(ref, { count });
    });
    return bytes.toString('base64');
  } catch {
    await db.runTransaction(async (tx) => {
      if ((await tx.get(ref)).get('token') === token) tx.delete(ref);
    });
    throw unavailable();
  }
}
