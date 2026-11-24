import { createHash } from 'node:crypto';
import { FieldValue } from 'firebase-admin/firestore';
import { HttpsError, onCall, onRequest } from 'firebase-functions/v2/https';
import { db } from './firebase';
import { QR_LINK_ID_PATTERN, QR_LINK_PREFIX, qrLinkDestination } from './qr-link-model';

const digest = (value: string) => createHash('sha256').update(value).digest('base64url');

/** Immutable, deduplicated mappings. There is deliberately no expiry or retarget API. */
export async function registerQrLink(destination: string, identity: string, limit: number): Promise<string> {
  const hash = digest(destination);
  const references = [12, 16].map((length) => db.collection('qr_links').doc(hash.slice(0, length)));
  const quota = db.collection('qr_link_limits').doc(digest(identity));
  const day = new Date().toISOString().slice(0, 10);
  return db.runTransaction(async (transaction) => {
    const snapshots = await Promise.all(references.map((ref) => transaction.get(ref)));
    const existing = snapshots.find((snapshot) => snapshot.data()?.['destination'] === destination);
    if (existing) return `${QR_LINK_PREFIX}${existing.id}`;
    // Never overwrite another destination, even in the event of a hash collision.
    const available = snapshots.findIndex((snapshot) => !snapshot.exists);
    if (available < 0) throw new HttpsError('already-exists', 'This QR link could not be allocated.');
    const quotaSnapshot = await transaction.get(quota);
    const previous = quotaSnapshot.data();
    const count = previous?.['day'] === day ? Number(previous['count']) || 0 : 0;
    if (count >= limit) throw new HttpsError('resource-exhausted', 'Please try creating a QR link tomorrow.');
    transaction.set(quota, { day, count: count + 1 });
    transaction.create(references[available], { destination, created_at: FieldValue.serverTimestamp() });
    return `${QR_LINK_PREFIX}${references[available].id}`;
  });
}

export const createQrLink = onCall(
  { region: 'us-central1', timeoutSeconds: 10, memory: '256MiB', maxInstances: 10 },
  async (request) => {
    const destination = qrLinkDestination(request.data?.url);
    if (!destination) throw new HttpsError('invalid-argument', 'Use a public HTTP or HTTPS destination.');
    if (destination.length <= QR_LINK_PREFIX.length + 12) return { url: destination };
    // Public previews also need QR codes. Bound new allocations per caller; reusing
    // an existing mapping doesn't consume quota. Store only a hash of the identity.
    const identity = request.auth ? `user:${request.auth.uid}` : `ip:${request.rawRequest.ip || 'unknown'}`;
    const url = await registerQrLink(destination, identity, request.auth ? 2000 : 200);
    return { url };
  },
);

export const qrLinkRedirect = onRequest(
  { region: 'us-central1', timeoutSeconds: 10, memory: '256MiB', maxInstances: 20 },
  async (request, response) => {
    response.set({
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
      'X-Robots-Tag': 'noindex, nofollow',
    });
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      response.set('Allow', 'GET, HEAD').status(405).send('Method not allowed.');
      return;
    }
    const match = /^\/q\/([^/]+)\/?$/.exec(request.path);
    const id = match?.[1] || '';
    if (!QR_LINK_ID_PATTERN.test(id)) {
      response.status(404).send('This QR link could not be found.');
      return;
    }
    try {
      const snapshot = await db.collection('qr_links').doc(id).get();
      const destination = qrLinkDestination(snapshot.data()?.['destination']);
      if (!destination) {
        response.status(404).send('This QR link could not be found.');
        return;
      }
      // Redirect to the stored destination only. Scanning never bypasses the
      // destination's normal authorization, visibility or deleted-content checks.
      response.redirect(302, destination);
    } catch {
      response.status(503).send('This QR link is temporarily unavailable. Please try again.');
    }
  },
);
