const assert = require('node:assert/strict');
const { beforeEach, afterEach, test, mock } = require('node:test');
const sharp = require('sharp');
const { db, storage } = require('../lib/firebase');
const { reserveSponsorEmail, beginSponsorEmailSend, failSponsorEmailSend, markSponsorEmailSent, sponsorEmailRedirect } = require('../lib/sponsor-email-tracking');
const { prepareSponsorPng, uploadSponsorBanner } = require('../lib/sponsor-banner-upload');
const { sponsorBannerFileError, SPONSOR_BANNER_MAX_BYTES } = require('../lib/talking-card-sponsorship');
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
  for (const value of ['', 'not base64', Buffer.from('ffd8ff00','hex').toString('base64'), Buffer.from('89504e470d0a1a0a00','hex').toString('base64'), 'a'.repeat(Math.ceil(SPONSOR_BANNER_MAX_BYTES / 3) * 4 + 4)]) {
    await assert.rejects(prepareSponsorPng(value), { code: 'invalid-argument' });
  }
});


test('authorized JPEG uploads store a validated immutable PNG and reuse the same object for identical artwork', async () => {
  docs.set('boards/board', { owner_user_id: 'owner' });
  const objects = new Map();
  mock.method(storage, 'bucket', () => ({ name: 'fixture-bucket', file: path => ({
    bucket: { name: 'fixture-bucket' },
    save: async (data, options) => { if (objects.has(path)) throw Object.assign(new Error('exists'), { code: 412 }); objects.set(path, { data, options }); },
    getMetadata: async () => [{ metadata: objects.get(path).options.metadata.metadata }],
  }) }));
  const jpeg = await sharp({ create: { width: 120, height: 30, channels: 3, background: '#ff0000' } }).jpeg().toBuffer();
  const request = { auth: { uid: 'owner' }, data: { boardId: 'board', base64: jpeg.toString('base64') } };
  const first = await uploadSponsorBanner.run(request), second = await uploadSponsorBanner.run(request);
  assert.deepEqual(first, second); assert.equal(objects.size, 1);
  assert.match(first.storagePath, /^sponsor-banners\/board\/[a-f0-9]{64}\.png$/);
  assert.equal(first.width, 120); assert.equal(first.height, 30);
  assert.ok(first.imageUrl.includes('token='));
  assert.equal(objects.get(first.storagePath).options.preconditionOpts.ifGenerationMatch, 0);
});


test('JPEG banners are decoded, oriented from EXIF and normalized to email-safe PNG', async () => {
  const jpeg = await sharp({ create: { width: 120, height: 40, channels: 3, background: '#336633' } })
    .withMetadata({ orientation: 6 }).jpeg().toBuffer();
  const output = await prepareSponsorPng(jpeg.toString('base64'));
  assert.equal(output.width, 40); assert.equal(output.height, 120);
  const metadata = await sharp(output.data).metadata();
  assert.equal(metadata.format, 'png');
  assert.equal(metadata.orientation, undefined, 'orientation is applied to pixels and removed from metadata');
});

test('shared file validation accepts common image types and extensions with a 10 MB limit', () => {
  const types = [['logo.png','image/png'],['logo.jpg','image/jpeg'],['logo.jpeg','image/jpeg'],['logo.JPEG',''],['logo.webp','image/webp'],['logo.gif','image/gif'],['logo.svg','image/svg+xml'],['logo.avif','image/avif'],['logo.bmp','image/bmp'],['logo.tif','image/tiff'],['logo.tiff',''],['photo.heic','image/heic'],['photo.HEIF','application/octet-stream'],['icon.ico','image/x-icon'],['logo.jfif','']];
  for (const [name,type] of types) assert.equal(sponsorBannerFileError({name,type,size:3*1024*1024}), null, name);
  for (const file of [{name:'doc.pdf',type:'application/pdf',size:1024},{name:'logo.png',type:'image/png',size:0},{name:'photo.jpg',type:'image/jpeg',size:SPONSOR_BANNER_MAX_BYTES+1},{name:'unknown',type:'',size:1024}]) {
    assert.match(sponsorBannerFileError(file), /common image format.*10 MB/);
  }
});

test('WebP, GIF, SVG, AVIF and TIFF are decoded into bounded PNG artwork', async () => {
  for (const format of ['webp','gif','avif','tiff']) {
    const input = await sharp({create:{width:120,height:30,channels:4,background:'#00663380'}}).toFormat(format).toBuffer();
    const output = await prepareSponsorPng(input.toString('base64'));
    assert.equal(output.width,120,format); assert.equal(output.height,30,format);
    assert.equal((await sharp(output.data).metadata()).format,'png',format);
  }
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="120" height="30"><rect width="120" height="30" fill="green"/></svg>');
  const output = await prepareSponsorPng(svg.toString('base64'));
  assert.equal(output.width,120); assert.equal(output.height,30);
  assert.equal((await sharp(output.data).metadata()).format,'png');
});

test('animated GIF and WebP banners use only the first frame', async () => {
  const pixels=Buffer.from([255,0,0,255,0,255,0,255]);
  for (const format of ['gif','webp']) {
    const animation = await sharp(pixels,{raw:{width:1,height:2,channels:4,pageHeight:1}}).toFormat(format,{loop:0,delay:[100,100],lossless:true}).toBuffer();
    assert.equal((await sharp(animation).metadata()).pages,2,format);
    const output = await prepareSponsorPng(animation.toString('base64'));
    assert.equal(output.width,1); assert.equal(output.height,1,format);
    const pixel=await sharp(output.data).ensureAlpha().raw().toBuffer();
    assert.ok(pixel[0]>200 && pixel[1]<30,format+' keeps the red first frame');
  }
});
