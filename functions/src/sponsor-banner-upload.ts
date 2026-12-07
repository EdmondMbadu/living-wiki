import { createHash, randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { db, storage } from './firebase';
import { SPONSOR_BANNER_MAX_BYTES } from './talking-card-sponsorship';

/** Decode the first frame/page, apply orientation, and store only bounded PNG pixels. */
export async function prepareSponsorPng(base64: unknown) {
  if (typeof base64 !== 'string' || !base64.length || base64.length > Math.ceil(SPONSOR_BANNER_MAX_BYTES / 3) * 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) {
    throw new HttpsError('invalid-argument', 'Choose an image up to 10 MB.');
  }
  const bytes = Buffer.from(base64, 'base64');
  if (!bytes.length || bytes.length > SPONSOR_BANNER_MAX_BYTES) {
    throw new HttpsError('invalid-argument', 'Choose an image up to 10 MB.');
  }
  try {
    const image = sharp(bytes, { pages: 1, limitInputPixels: 64_000_000, failOn: 'warning' });
    const metadata = await image.metadata();
    if (!['png', 'jpeg', 'webp', 'gif', 'svg', 'heif', 'tiff'].includes(metadata.format || '')) throw new Error('Unsupported image');
    const { data, info } = await image.rotate().resize({ width: 2400, height: 2400, fit: 'inside', withoutEnlargement: true }).png().toBuffer({ resolveWithObject: true });
    return { data, width: info.width, height: info.height };
  } catch {
    throw new HttpsError('invalid-argument', 'This image could not be read. Choose a different image.');
  }
}

export const uploadSponsorBanner = onCall({ region: 'us-central1', cors: true, timeoutSeconds: 30, memory: '512MiB', maxInstances: 10 }, async request => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Sign in before uploading a sponsor banner.');
  const boardId = typeof request.data?.boardId === 'string' ? request.data.boardId : '';
  if (!/^[A-Za-z0-9_-]{1,180}$/.test(boardId)) throw new HttpsError('invalid-argument', 'Choose a board.');
  const [personal, teamBoard] = await Promise.all([
    db.collection('boards').doc(boardId).get(), db.collection('team_boards').doc(boardId).get(),
  ]);
  const board = teamBoard.exists ? teamBoard.data() : personal.data();
  let allowed = !!board && board['owner_user_id'] === uid && !board['team_id'];
  if (board?.['team_id']) {
    const team = db.collection('teams').doc(String(board['team_id']));
    const [teamDoc, member] = await Promise.all([team.get(), team.collection('members').doc(uid).get()]);
    allowed = teamDoc.data()?.['status'] === 'active' && member.data()?.['status'] === 'active' && board['team_status'] !== 'archived';
  }
  if (!allowed) throw new HttpsError('permission-denied', 'You need permission to edit this board before uploading a sponsor banner.');
  const quota = db.collection('sponsor_banner_upload_limits').doc(uid);
  const day = new Date().toISOString().slice(0, 10);
  await db.runTransaction(async tx => {
    const previous = (await tx.get(quota)).data();
    const count = previous?.['day'] === day ? Number(previous['count']) || 0 : 0;
    if (count >= 50) throw new HttpsError('resource-exhausted', 'Please try uploading another banner tomorrow.');
    tx.set(quota, { day, count: count + 1 });
  });
  const { data, width, height } = await prepareSponsorPng(request.data?.base64);
  const digest = createHash('sha256').update(data).digest('hex');
  const storagePath = `sponsor-banners/${boardId}/${digest}.png`;
  const file = storage.bucket().file(storagePath);
  // Content-addressed objects are immutable. Concurrent identical uploads reuse one object.
  const token = randomUUID();
  try {
    await file.save(data, { resumable: false, preconditionOpts: { ifGenerationMatch: 0 }, metadata: {
      contentType: 'image/png', cacheControl: 'public,max-age=31536000,immutable',
      metadata: { firebaseStorageDownloadTokens: token },
    } });
  } catch (error) {
    if (Number((error as { code?: unknown })?.code) !== 412) throw error;
  }
  const [metadata] = await file.getMetadata();
  const downloadToken = String(metadata.metadata?.['firebaseStorageDownloadTokens'] || '').split(',')[0];
  return {
    imageUrl: `https://firebasestorage.googleapis.com/v0/b/${file.bucket.name}/o/${encodeURIComponent(storagePath)}?alt=media&token=${encodeURIComponent(downloadToken)}`,
    storagePath, width, height,
  };
});
