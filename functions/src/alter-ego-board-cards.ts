import { publicAlterEgoShareUrl } from './alter-ego-sharing';
import { createHash, timingSafeEqual } from 'node:crypto';
import { FieldPath, FieldValue, Timestamp } from 'firebase-admin/firestore';
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { onDocumentDeleted } from 'firebase-functions/v2/firestore';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import sharp from 'sharp';
import { db, storage } from './firebase';
import { isActiveTeamMember } from './teams';
import type { AlterEgoProfile } from './alter-ego-model';

const region = 'us-central1';
const jobs = db.collection('alter_ego_publications');
const bucket = () =>
  storage.bucket(process.env.STORAGE_BUCKET || 'living-atlas-7622a.firebasestorage.app');
const id = (v: unknown): string =>
  typeof v === 'string' && /^[A-Za-z0-9_-]{1,180}$/.test(v) ? v : '';
const hash = (key: string) => createHash('sha256').update(key).digest('hex');
const cards = (boardId: string) =>
  db.collection('boards').doc(boardId).collection('alter_ego_cards');
const folder = (boardId: string, cardId: string) => `alter-ego-board/${boardId}/${cardId}/`;
function sourceExists(values: any, cardId: string, depth = 0): boolean {
  return (
    depth < 12 &&
    Array.isArray(values) &&
    values.some(
      (c) =>
        c &&
        !c.authorOnly &&
        !c.tags?.includes('author-only') &&
        ((c.id === cardId && c.conversation?.alterEgo) ||
          sourceExists(c.relatedCards, cardId, depth + 1)),
    )
  );
}
async function access(boardId: string, uid?: string, edit = false) {
  if (!id(boardId)) throw new HttpsError('invalid-argument', 'Choose a board.');
  const b = (await db.doc(`boards/${boardId}`).get()).data();
  const owner = !!uid && b?.owner_user_id === uid;
  const team =
    !!uid &&
    !!b?.team_id &&
    b?.team_status !== 'archived' &&
    (await isActiveTeamMember(b.team_id, uid));
  const readable =
    b && !b.team_draft && !b.teamDraft && ['public', 'unlisted'].includes(b.visibility);
  if (!b || !(owner || team || (!edit && readable)))
    throw new HttpsError('permission-denied', 'This board is unavailable.');
  return b;
}
export function publicationRemovalUrl(record: Record<string, any>): string {
  return record.publicationId && record.publicationRemovalKey
    ? `https://www.livingwiki.com/alter-ego-remove/${record.publicationId}#key=${record.publicationRemovalKey}`
    : '';
}
/** Stable publication ID + a server-only tombstone make both retries and deletion idempotent. */
export async function publishAlterEgo(sessionId: string): Promise<void> {
  const session = db.doc(`alter_ego_sessions/${sessionId}`);
  const s = (await session.get()).data();
  if (!s || s.status !== 'ready' || s.publicationConsentVersion !== 1 || !id(s.publicationId))
    return;
  const ref = jobs.doc(s.publicationId);
  const claimed = await db.runTransaction(async (tx) => {
    const job = (await tx.get(ref)).data();
    if (
      !job ||
      ['published', 'deleted', 'removed', 'cancelled'].includes(job.status) ||
      job.leaseUntil?.toMillis() > Date.now()
    )
      return false;
    tx.update(ref, { status: 'publishing', leaseUntil: Timestamp.fromMillis(Date.now() + 120000) });
    return true;
  });
  if (!claimed) return;
  const prefix = folder(s.boardId, s.publicationId);
  try {
    const originals = await Promise.all(
      ['front', 'back'].map(async (side) => {
        const [bytes] = await bucket()
          .file(`alter-ego-private/${sessionId}/${side}.png`)
          .download();
        const thumb = await sharp(bytes)
          .resize({ width: 540, withoutEnlargement: true })
          .jpeg({ quality: 85 })
          .toBuffer();
        await bucket()
          .file(`${prefix}${side}.png`)
          .save(bytes, {
            resumable: false,
            metadata: { contentType: 'image/png', cacheControl: 'private,no-store' },
          });
        await bucket()
          .file(`${prefix}${side}-preview.jpg`)
          .save(thumb, {
            resumable: false,
            metadata: { contentType: 'image/jpeg', cacheControl: 'private,no-store' },
          });
        return side;
      }),
    );
    const committed = await db.runTransaction(async (tx) => {
      const [job, current, board] = await tx.getAll(ref, session, db.doc(`boards/${s.boardId}`));
      if (
        job.data()?.status !== 'publishing' ||
        current.data()?.status !== 'ready' ||
        !board.exists ||
        !sourceExists(board.data()?.cards, s.cardId)
      ) {
        if (job.exists && job.data()?.status !== 'deleted')
          tx.update(ref, { status: 'cancelled', leaseUntil: FieldValue.delete() });
        return false;
      }
      tx.set(cards(s.boardId).doc(s.publicationId), {
        version: 1,
        sourceCardId: s.cardId,
        profile: s.profile as AlterEgoProfile,
        title: s.settings.title,
        hostName: s.hostName,
        createdAt: Timestamp.now(),
        sides: originals,
      });
      tx.update(ref, {
        status: 'published',
        publishedAt: Timestamp.now(),
        leaseUntil: FieldValue.delete(),
      });
      tx.update(session, { publicationStatus: 'published' });
      return true;
    });
    if (!committed) await bucket().deleteFiles({ prefix });
  } catch (error) {
    await db.runTransaction(async (tx) => {
      const job = (await tx.get(ref)).data();
      if (job?.status === 'publishing')
        tx.update(ref, { status: 'retry', leaseUntil: FieldValue.delete() });
    });
    // Rendering and email delivery remain successful even if publication needs another attempt.
    await session.set({ publicationStatus: 'retry' }, { merge: true });
  }
}
export async function removeAlterEgoPublication(publicationId: string): Promise<void> {
  const ref = jobs.doc(publicationId);
  const boardId = await db.runTransaction(async (tx) => {
    const job = (await tx.get(ref)).data();
    if (!job) return '';
    tx.update(ref, {
      status: 'deleted',
      deletedAt: Timestamp.now(),
      leaseUntil: FieldValue.delete(),
    });
    tx.delete(cards(job.boardId).doc(publicationId));
    // Keep only the unlink capability and tombstone, never the visitor's profile.
    return String(job.boardId);
  });
  if (boardId) await bucket().deleteFiles({ prefix: folder(boardId, publicationId) });
}
export const alterEgoBoardCards = onCall(
  { region, cors: true, memory: '512MiB', timeoutSeconds: 60, maxInstances: 10 },
  async (request) => {
    const data = request.data || {},
      action = data.action;
    if (action === 'withdraw') {
      const publicationId = id(data.publicationId),
        key = data.key;
      const job = publicationId ? (await jobs.doc(publicationId).get()).data() : null;
      if (
        !job ||
        typeof key !== 'string' ||
        !/^[a-f0-9]{64}$/.test(key) ||
        typeof job.removalKeyHash !== 'string' ||
        !/^[a-f0-9]{64}$/.test(job.removalKeyHash) ||
        !timingSafeEqual(Buffer.from(hash(key), 'hex'), Buffer.from(job.removalKeyHash, 'hex'))
      )
        throw new HttpsError('not-found', 'This removal link is unavailable.');
      await removeAlterEgoPublication(publicationId);
      return { deleted: true };
    }
    const boardId = id(data.boardId);
    await access(boardId, request.auth?.uid, action === 'remove');
    if (action === 'remove') {
      const cardId = id(data.cardId),
        job = cardId ? (await jobs.doc(cardId).get()).data() : null;
      if (!job || job.boardId !== boardId)
        throw new HttpsError('not-found', 'This card is unavailable.');
      await removeAlterEgoPublication(cardId);
      return { deleted: true };
    }
    if (action === 'list') {
      const take = Math.min(40, Math.max(1, Number(data.take) || 20));
      let query = cards(boardId)
        .orderBy('createdAt', 'desc')
        .orderBy(FieldPath.documentId(), 'desc')
        .limit(take + 1);
      if (data.cursor) {
        const cursor = id(data.cursor),
          snap = cursor ? await cards(boardId).doc(cursor).get() : null;
        if (!snap?.exists)
          throw new HttpsError('failed-precondition', 'Refresh the collection to load more cards.');
        query = query.startAfter(snap);
      }
      const [result, total] = await Promise.all([query.get(), cards(boardId).count().get()]);
      const page = result.docs.slice(0, take);
      return {
        cards: page.map((doc) => ({
          id: doc.id,
          ...doc.data(),
          createdAt: doc.get('createdAt').toDate().toISOString(),
        })),
        total: total.data().count,
        cursor: result.size > take ? page.at(-1)?.id : null,
      };
    }
    if (action === 'detail') {
      const cardId = id(data.cardId),
        doc = cardId ? await cards(boardId).doc(cardId).get() : null;
      if (!doc?.exists) throw new HttpsError('not-found', 'This card is unavailable.');
      return { id: doc.id, ...doc.data(), createdAt: doc.get('createdAt').toDate().toISOString() };
    }
    if (action === 'read') {
      const cardId = id(data.cardId),
        doc = cardId ? await cards(boardId).doc(cardId).get() : null;
      if (!doc?.exists) throw new HttpsError('not-found', 'This card is unavailable.');
      const full = data.full === true;
      const images = await Promise.all(
        ['front', 'back'].map(async (side) => {
          const [bytes] = await bucket()
            .file(`${folder(boardId, cardId)}${side}${full ? '.png' : '-preview.jpg'}`)
            .download();
          return `data:image/${full ? 'png' : 'jpeg'};base64,${bytes.toString('base64')}`;
        }),
      );
      // Recheck deletion and visibility after the storage reads.
      await access(boardId, request.auth?.uid);
      if (!(await cards(boardId).doc(cardId).get()).exists)
        throw new HttpsError('not-found', 'This card was removed.');
      return { front: images[0], back: images[1], shareUrl: await publicAlterEgoShareUrl(cardId) };
    }
    throw new HttpsError('invalid-argument', 'Choose a valid card action.');
  },
);
export const retryAlterEgoPublications = onSchedule(
  { region, schedule: 'every 5 minutes', timeoutSeconds: 540, memory: '512MiB' },
  async () => {
    const position = db.doc('alter_ego_publication_maintenance/awaiting');
    const previous = (await position.get()).get('cursor');
    let awaitingQuery = jobs
      .where('status', '==', 'awaiting')
      .orderBy(FieldPath.documentId())
      .limit(50);
    if (typeof previous === 'string') awaitingQuery = awaitingQuery.startAfter(previous);
    const [urgent, awaiting] = await Promise.all([
      jobs.where('status', 'in', ['retry', 'publishing']).limit(50).get(),
      awaitingQuery.get(),
    ]);
    if (awaiting.size === 50) await position.set({ cursor: awaiting.docs[49].id });
    else await position.delete();
    for (const job of [...urgent.docs, ...awaiting.docs]) {
      const data = job.data(),
        s = await db.doc(`alter_ego_sessions/${data.sessionId}`).get();
      if (
        !s.exists ||
        s.get('status') === 'deleted' ||
        s.get('expiresAt')?.toMillis() <= Date.now()
      ) {
        await removeAlterEgoPublication(job.id);
      } else if (s.get('status') === 'ready') await publishAlterEgo(data.sessionId);
    }
    // Retry storage cleanup after a removal even if its first attempt was interrupted.
    for (const job of (await jobs.where('status', '==', 'deleted').limit(50).get()).docs) {
      await bucket().deleteFiles({ prefix: folder(job.get('boardId'), job.id) });
      await job.ref.update({ status: 'removed' });
    }
  },
);
export const cleanupAlterEgoBoardCards = onDocumentDeleted(
  { region, document: 'boards/{boardId}', timeoutSeconds: 540, memory: '256MiB', retry: true },
  async (event) => {
    const boardId = event.params.boardId;
    // Cancel outstanding publishers before removing assets.
    const linked = await jobs.where('boardId', '==', boardId).get();
    for (const job of linked.docs) await removeAlterEgoPublication(job.id);
    await bucket().deleteFiles({ prefix: `alter-ego-board/${boardId}/` });
  },
);
