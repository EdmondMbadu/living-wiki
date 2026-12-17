import { randomUUID } from 'node:crypto';
import { GoogleGenAI } from '@google/genai';
import { onDocumentCreated } from 'firebase-functions/v2/firestore';
import { logger } from 'firebase-functions';
import sharp from 'sharp';
import { db, storage } from './firebase';
import { geminiApiKey } from './gemini';
import { recapIllustrationPrompt, recapScenes } from './recap-artwork';
import { isRecapArt, readVisual, type RecapTheme, type RecapVisual } from './recap-visual';

const library = db.doc('recap_art_library/v1');
const lights = [
  'Pearl mist, soft sunlight and faint rose clouds',
  'Warm late afternoon sun with long blue shadows',
  'A break in the clouds just after the rain',
  'Brilliant autumn light, touches of ochre and copper',
];

export function nextArtSlot(previous: { week?: number; count?: number }, now: number, cap: number) {
  // Anchor to Monday 00:00 UTC. A failed job also consumes its slot.
  const week = Math.floor((now + 3 * 86400000) / 604800000);
  const count = (previous.week === week ? Number(previous.count) || 0 : 0) + 1;
  return { week, count, generate: count % 10 === 0 && count <= cap * 10 };
}

// Keep email delivery independent of the image provider. A new generic illustration
// enters rotation on subsequent sends for the same scene, never a different subject.
export async function libraryVisual(visual: RecapVisual, eligible: boolean): Promise<RecapVisual> {
  if (!eligible || visual.variant || !isRecapArt(visual.art) || process.env.FIRESTORE_EMULATOR_HOST)
    return visual;
  const cap = Math.min(10, Math.max(0, Math.floor(Number(process.env.RECAP_ART_WEEKLY_CAP ?? 10))));
  if (!cap) return visual;
  try {
    return await db.runTransaction(
      async (tx) => {
        const state = (await tx.get(library)).data() ?? {};
        const { week, count, generate } = nextArtSlot(state, Date.now(), cap);
        tx.set(library, { week, count }, { merge: true });
        if (generate) {
          tx.create(library.collection('jobs').doc(), { art: visual.art, state: 'queued' });
        }
        const variant = state.variants?.[visual.art];
        return variant && count % 2 === 0 ? (readVisual({ ...visual, variant }) ?? visual) : visual;
      },
      { maxAttempts: 2 },
    );
  } catch {
    logger.warn('Recap artwork cache unavailable. Using bundled artwork.');
    return visual;
  }
}

export const refreshRecapArtwork = onDocumentCreated(
  {
    document: 'recap_art_library/v1/jobs/{jobId}',
    region: 'us-central1',
    memory: '512MiB',
    timeoutSeconds: 90,
    secrets: [geminiApiKey],
  },
  async (event) => {
    const ref = event.data?.ref;
    const art = event.data?.get('art');
    if (
      !ref ||
      !isRecapArt(art) ||
      process.env.FIRESTORE_EMULATOR_HOST ||
      process.env.RECAP_ART_WEEKLY_CAP === '0'
    )
      return;
    // At most one billed request even if Firestore re-delivers this event.
    const claimed = await db.runTransaction(async (tx) => {
      if ((await tx.get(ref)).get('state') !== 'queued') return false;
      tx.update(ref, { state: 'claimed' });
      return true;
    });
    if (!claimed) return;
    try {
      const scene = recapScenes[art.slice(0, -3) as RecapTheme][Number(art.slice(-2)) - 1];
      const prompt = recapIllustrationPrompt(
        scene,
        lights[Math.floor(Math.random() * lights.length)],
      );
      const client = new GoogleGenAI({ apiKey: geminiApiKey.value() });
      const result = await client.models.generateContent({
        model: 'gemini-3.1-flash-image',
        contents: prompt,
        config: {
          responseModalities: ['IMAGE'],
          imageConfig: { aspectRatio: '21:9', imageSize: '1K' },
          httpOptions: { timeout: 60000, retryOptions: { attempts: 1 } },
        },
      });
      const image = result.candidates?.[0]?.content?.parts?.find((p) =>
        p.inlineData?.mimeType?.startsWith('image/'),
      )?.inlineData?.data;
      if (!image) throw Error('No artwork returned');
      const jpeg = await sharp(Buffer.from(image, 'base64'))
        .resize(1120, 448)
        .jpeg({ quality: 84, mozjpeg: true })
        .toBuffer();
      const id = randomUUID();
      await storage
        .bucket()
        .file('recap-art/v1/' + id + '.jpg')
        .save(jpeg, {
          resumable: false,
          metadata: {
            contentType: 'image/jpeg',
            cacheControl: 'public,max-age=31536000,immutable',
            metadata: { firebaseStorageDownloadTokens: id },
          },
        });
      const batch = db.batch();
      batch.set(library, { variants: { [art]: id } }, { merge: true });
      batch.delete(ref);
      await batch.commit();
    } catch {
      logger.warn('Recap artwork refresh failed. Keeping current illustration.');
      await ref.update({ state: 'failed' });
    }
  },
);
