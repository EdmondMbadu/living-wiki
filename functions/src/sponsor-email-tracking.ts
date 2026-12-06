import { createHash, randomBytes } from 'node:crypto';
import { FieldValue } from 'firebase-admin/firestore';
import { HttpsError, onRequest } from 'firebase-functions/v2/https';
import * as logger from 'firebase-functions/logger';
import { db } from './firebase';
import { normalizeSponsorBanner, sponsorHttpsUrl, type Sponsorship } from './talking-card-sponsorship';

const links = () => db.collection('sponsor_email_links');
type SponsorEmailReceipt = { answerCardId: string | null; answerCardUrl: string | null; continueChatUrl: string };
export const sponsorTrackingUrl = (token: string) => `https://www.livingwiki.com/sponsor-click/${token}`;

/** A stable key is used by event send retries; standard recaps allocate one per submission. */
export async function reserveSponsorEmail(sponsor: Sponsorship | null, boardId: string, cardId: string, deliveryKey?: string) {
  const banner = normalizeSponsorBanner(sponsor?.banner);
  if (!sponsor || !banner) return null;
  const token = deliveryKey ? createHash('sha256').update(`sponsor-email:${deliveryKey}`).digest('hex') : randomBytes(32).toString('hex');
  const ref = links().doc(token);
  const saved = await db.runTransaction(async tx => {
    const existing = (await tx.get(ref)).data();
    if (existing) return { sponsor: existing['sponsorship'] as Sponsorship, receipt: existing['receipt'] as SponsorEmailReceipt | undefined };
    tx.create(ref, { board_id: boardId, card_id: cardId, sponsor_name: sponsor.name, sponsorship: sponsor,
      banner_path: banner.storagePath, destination: banner.url, created_at: FieldValue.serverTimestamp(), state: 'prepared' });
    return { sponsor, receipt: undefined };
  });
  return { token, url: sponsorTrackingUrl(token), ...saved };
}

/** Once submission is ambiguous, don't risk sending a duplicate sponsored email. */
export async function beginSponsorEmailSend(tracking: { token: string } | null): Promise<boolean> {
  if (!tracking) return true;
  const ref = links().doc(tracking.token);
  return db.runTransaction(async tx => {
    const record = (await tx.get(ref)).data();
    if (record?.['state'] === 'sent') return false;
    if (record?.['state'] === 'sending' || record?.['state'] === 'unknown') {
      throw new HttpsError('failed-precondition', 'This recap was already submitted. Check your inbox before trying again.');
    }
    tx.update(ref, { state: 'sending' });
    return true;
  });
}

export async function failSponsorEmailSend(tracking: { token: string } | null, error: unknown) {
  if (!tracking) return;
  const status = Number((error as { code?: unknown })?.code);
  await links().doc(tracking.token).update({ state: status >= 400 && status < 500 ? 'retry' : 'unknown' });
}

export async function markSponsorEmailSent(tracking: { token: string } | null, receipt?: SponsorEmailReceipt) {
  if (!tracking) return;
  const ref = links().doc(tracking.token);
  await db.runTransaction(async tx => {
    const record = (await tx.get(ref)).data();
    if (!record || record['state'] === 'sent') return;
    tx.update(ref, { state: 'sent', sent_at: FieldValue.serverTimestamp(), sent_day: new Date().toISOString().slice(0, 10), ...(receipt ? { receipt } : {}) });
  });
}

export function countSponsorRequest(method: string, headers: Record<string, unknown>): boolean {
  const agent = String(headers['user-agent'] || '');
  const purpose = `${headers['purpose'] || ''} ${headers['sec-purpose'] || ''} ${headers['x-purpose'] || ''}`;
  return method === 'GET' && !!agent && !/bot|crawler|spider|scanner|preview|headless|safelinks|proofpoint|mimecast|barracuda/i.test(agent)
    && !/prefetch|preview/i.test(purpose);
}

export const sponsorEmailRedirect = onRequest({ region: 'us-central1', timeoutSeconds: 10, memory: '256MiB', maxInstances: 20 }, async (request, response) => {
  response.set({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex, nofollow' });
  if (!['GET', 'HEAD'].includes(request.method)) { response.set('Allow', 'GET, HEAD').status(405).send('Method not allowed.'); return; }
  const token = /^\/sponsor-click\/([a-f0-9]{64})\/?$/.exec(request.path)?.[1];
  if (!token) { response.status(404).send('This sponsor link could not be found.'); return; }
  let record;
  try { record = (await links().doc(token).get()).data(); }
  catch { response.status(503).send('Please try this sponsor link again.'); return; }
  const destination = sponsorHttpsUrl(record?.['destination']);
  if (!record || !destination) { response.status(404).send('This sponsor link could not be found.'); return; }
  if (countSponsorRequest(request.method, request.headers)) {
    try {
      const day = new Date().toISOString().slice(0, 10);
      await db.collection('sponsor_email_clicks_daily').doc(`${token}_${day}`).set({
        board_id: record['board_id'], card_id: record['card_id'], token, day,
        clicks: FieldValue.increment(1), last_clicked_at: FieldValue.serverTimestamp(),
      }, { merge: true });
    } catch { logger.warn('Sponsor click recording failed.'); }
  }
  response.redirect(302, destination);
});

export async function readSponsorEmailMetrics(boardId: string, cardId: string, from: string, to: string) {
  const [sent, clicked] = await Promise.all([
    links().where('board_id', '==', boardId).where('card_id', '==', cardId).where('sent_day', '>=', from).where('sent_day', '<=', to).count().get(),
    db.collection('sponsor_email_clicks_daily').where('board_id', '==', boardId).where('card_id', '==', cardId).where('day', '>=', from).where('day', '<=', to).get(),
  ]);
  const tokens = new Set<string>();
  let clicks = 0;
  for (const doc of clicked.docs) { const row = doc.data(); tokens.add(row['token']); clicks += Number(row['clicks']) || 0; }
  return { sent: sent.data().count, clicks, clickedEmails: tokens.size };
}
