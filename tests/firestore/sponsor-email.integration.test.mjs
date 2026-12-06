import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test, after } from 'node:test';
const require = createRequire(new URL('../../functions/package.json', import.meta.url));
process.env.GCLOUD_PROJECT = 'demo-living-wiki';
const { db } = require('./lib/firebase');
const { reserveSponsorEmail, markSponsorEmailSent, readSponsorEmailMetrics, sponsorEmailRedirect } = require('./lib/sponsor-email-tracking');
const boardId = 'sponsor-email-metrics-fixture';
const sponsor = { name: 'Sponsor', message: 'Thank you.', banner: { imageUrl: 'https://example.com/logo.png', storagePath: `sponsor-banners/${boardId}/${'a'.repeat(64)}.png`, url: 'https://sponsor.example/page', width: 1200, height: 300 } };
after(async () => {
  for (const name of ['sponsor_email_links', 'sponsor_email_clicks_daily']) {
    const snapshot = await db.collection(name).where('board_id', '==', boardId).get();
    for (const doc of snapshot.docs) await doc.ref.delete();
  }
});
test('real Firestore counts repeated clicks, distinct emails and independent send/click date ranges', async () => {
  assert.ok(process.env.FIRESTORE_EMULATOR_HOST, 'Use the emulator only.');
  const first = await reserveSponsorEmail(sponsor, boardId, 'card', 'integration-first');
  const second = await reserveSponsorEmail(sponsor, boardId, 'card', 'integration-second');
  await Promise.all([markSponsorEmailSent(first), markSponsorEmailSent(first), markSponsorEmailSent(second)]);
  const click = async token => {
    const result = {};
    const response = { set() { return this; }, status(code) { result.status = code; return this; }, send() { return this; }, redirect(code,url) { result.status = code; result.url = url; return this; } };
    await sponsorEmailRedirect({ path: `/sponsor-click/${token}`, method: 'GET', headers: { 'user-agent': 'Mozilla/5.0' } }, response);
    assert.equal(result.status, 302); assert.equal(result.url, sponsor.banner.url);
  };
  await Promise.all([click(first.token), click(first.token), click(second.token)]);
  const day = new Date().toISOString().slice(0,10);
  assert.deepEqual(await readSponsorEmailMetrics(boardId, 'card', day, day), { sent: 2, clicks: 3, clickedEmails: 2 });
  await db.collection('sponsor_email_links').doc(first.token).update({ sent_day: '2020-01-01' });
  await db.collection('sponsor_email_clicks_daily').doc(`${first.token}_2020-01-01`).set({ board_id: boardId, card_id: 'card', token: first.token, day: '2020-01-01', clicks: 5 });
  assert.deepEqual(await readSponsorEmailMetrics(boardId, 'card', '2020-01-01', day), { sent: 2, clicks: 8, clickedEmails: 2 });
  assert.deepEqual(await readSponsorEmailMetrics(boardId, 'card', day, day), { sent: 1, clicks: 3, clickedEmails: 2 });
  assert.deepEqual(await readSponsorEmailMetrics(boardId, 'other-card', day, day), { sent: 0, clicks: 0, clickedEmails: 0 });
});
