const assert = require('node:assert/strict');
const { beforeEach, afterEach, test, mock } = require('node:test');
const sharp = require('sharp');
const { db, storage } = require('../lib/firebase');
const { reserveSponsorEmail, beginSponsorEmailSend, failSponsorEmailSend, markSponsorEmailSent, sponsorEmailRedirect } = require('../lib/sponsor-email-tracking');
const { prepareSponsorPng, uploadSponsorBanner } = require('../lib/sponsor-banner-upload');
const sponsor = { name: 'Sponsor', message: 'Thank you.', banner: { imageUrl: 'https://example.com/logo.png', storagePath: `sponsor-banners/board/${'a'.repeat(64)}.png`, url: 'https://sponsor.example/page?x=1#thanks', width: 1200, height: 300 } };
let docs, failWrites;
beforeEach(() => {
  docs = new Map(); failWrites = false;
  const snapshot = ref => ({ exists: docs.has(ref.path), data: () => docs.get(ref.path) });
  mock.method(db, 'collection', collection => ({ doc: id => {
    const ref = { path: `${collection}/${id}`, id };
    return { ...ref, get: async () => snapshot(ref), set: async value => { if (failWrites) throw new Error('offline'); docs.set(ref.path, value); }, update: async value => docs.set(ref.path, { ...docs.get(ref.path), ...value }) };
  } }));
  mock.method(db, 'runTransaction', async callback => callback({
    get: async ref => snapshot(ref),
    set: (ref, value) => { docs.set(ref.path, value); },
    create: (ref, value) => { assert.ok(!docs.has(ref.path)); docs.set(ref.path, value); },
    update: (ref, value) => { docs.set(ref.path, { ...docs.get(ref.path), ...value }); },
  }));
});
afterEach(() => mock.restoreAll());
async function redirect(token, method = 'GET', headers = { 'user-agent': 'Mozilla/5.0' }) {
  const result = { headers: {} };
  const response = { set(k,v) { typeof k === 'string' ? result.headers[k] = v : Object.assign(result.headers,k); return this; }, status(code) { result.status = code; return this; }, send(body) { result.body = body; return this; }, redirect(status,url) { result.status = status; result.url = url; return this; } };
  await sponsorEmailRedirect({ path: `/sponsor-click/${token}`, method, headers }, response);
  return result;
}
test('reserving and retrying one email preserves its original sponsor and counts sent once', async () => {
  const first = await reserveSponsorEmail(sponsor, 'board', 'card', 'delivery');
  const again = await reserveSponsorEmail({ ...sponsor, banner: { ...sponsor.banner, url: 'https://changed.example' } }, 'board', 'card', 'delivery');
  assert.equal(first.token, again.token); assert.deepEqual(again.sponsor, sponsor);
  assert.equal(await beginSponsorEmailSend(first), true);
  await assert.rejects(beginSponsorEmailSend(first), { code: 'failed-precondition' });
  await failSponsorEmailSend(first, { code: 429 });
  assert.equal(await beginSponsorEmailSend(first), true);
  const receipt = { answerCardId: 'answer-card', answerCardUrl: 'https://example.com/answer', continueChatUrl: 'https://example.com/board' };
  await markSponsorEmailSent(first, receipt);
  assert.deepEqual((await reserveSponsorEmail(sponsor, 'board', 'card', 'delivery')).receipt, receipt);
  const record = docs.get(`sponsor_email_links/${first.token}`);
  const sentAt = record.sent_at;
  await markSponsorEmailSent(first);
  assert.equal(docs.get(`sponsor_email_links/${first.token}`).sent_at, sentAt);
  assert.equal(await beginSponsorEmailSend(first), false);
  assert.equal(docs.size, 1);
  assert.equal(await reserveSponsorEmail(null, 'board', 'card'), null);
});
test('ambiguous submissions cannot be retried', async () => {
  const tracking = await reserveSponsorEmail(sponsor, 'board', 'card');
  await beginSponsorEmailSend(tracking); await failSponsorEmailSend(tracking, new Error('timeout'));
  await assert.rejects(beginSponsorEmailSend(tracking), { code: 'failed-precondition' });
});
test('redirects only to the stored destination, records normal clicks and continues on write failure', async () => {
  const tracking = await reserveSponsorEmail(sponsor, 'board', 'card');
  const result = await redirect(tracking.token);
  assert.equal(result.url, sponsor.banner.url); assert.equal(result.status, 302);
  assert.equal(result.headers['Cache-Control'], 'no-store');
  assert.equal([...docs.keys()].filter(k => k.startsWith('sponsor_email_clicks_daily/')).length, 1);
  failWrites = true;
  assert.equal((await redirect(tracking.token)).url, sponsor.banner.url);
});
test('HEAD, known scanners and prefetch requests redirect without counting clicks', async () => {
  const tracking = await reserveSponsorEmail(sponsor, 'board', 'card');
  for (const [method, headers] of [['HEAD', { 'user-agent': 'Mozilla/5.0' }], ['GET', { 'user-agent': 'Proofpoint scanner' }], ['GET', { 'user-agent': 'Mozilla/5.0', 'sec-purpose': 'prefetch' }], ['GET', {}]]) {
    assert.equal((await redirect(tracking.token, method, headers)).status, 302);
  }
  assert.equal(docs.size, 1);
  assert.equal((await redirect(tracking.token, 'POST')).status, 405);
  assert.equal((await redirect('invalid')).status, 404);
  assert.equal((await redirect('a'.repeat(64))).status, 404);
});
test('upload requires authentication and permission to edit the board', async () => {
  await assert.rejects(uploadSponsorBanner.run({ data: { boardId: 'board' } }), { code: 'unauthenticated' });
  await assert.rejects(uploadSponsorBanner.run({ data: { boardId: 'board' }, auth: { uid: 'outsider' } }), { code: 'permission-denied' });
});
test('PNG processor preserves transparency, bounds dimensions and rejects disguised or corrupt images', async () => {
  const original = await sharp({ create: { width: 3000, height: 300, channels: 4, background: { r: 255, g: 0, b: 0, alpha: 0.5 } } }).png().toBuffer();
  const output = await prepareSponsorPng(original.toString('base64'));
  assert.equal(output.width, 2400); assert.equal(output.height, 240);
  assert.equal((await sharp(output.data).metadata()).hasAlpha, true);
  const jpeg = await sharp(original).jpeg().toBuffer();
  for (const value of ['', 'not base64', jpeg.toString('base64'), Buffer.from('89504e470d0a1a0a00','hex').toString('base64'), 'a'.repeat(2_796_208)]) {
    await assert.rejects(prepareSponsorPng(value), { code: 'invalid-argument' });
  }
});


test('authorized uploads store a validated immutable PNG and reuse the same object for identical artwork', async () => {
  docs.set('boards/board', { owner_user_id: 'owner' });
  const objects = new Map();
  mock.method(storage, 'bucket', () => ({ name: 'fixture-bucket', file: path => ({
    bucket: { name: 'fixture-bucket' },
    save: async (data, options) => { if (objects.has(path)) throw Object.assign(new Error('exists'), { code: 412 }); objects.set(path, { data, options }); },
    getMetadata: async () => [{ metadata: objects.get(path).options.metadata.metadata }],
  }) }));
  const png = await sharp({ create: { width: 120, height: 30, channels: 4, background: '#ff000080' } }).png().toBuffer();
  const request = { auth: { uid: 'owner' }, data: { boardId: 'board', base64: png.toString('base64') } };
  const first = await uploadSponsorBanner.run(request), second = await uploadSponsorBanner.run(request);
  assert.deepEqual(first, second); assert.equal(objects.size, 1);
  assert.match(first.storagePath, /^sponsor-banners\/board\/[a-f0-9]{64}\.png$/);
  assert.equal(first.width, 120); assert.equal(first.height, 30);
  assert.ok(first.imageUrl.includes('token='));
  assert.equal(objects.get(first.storagePath).options.preconditionOpts.ifGenerationMatch, 0);
});
