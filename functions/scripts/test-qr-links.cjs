const assert = require('node:assert/strict');
const { beforeEach, afterEach, test, mock } = require('node:test');
const { createHash } = require('node:crypto');
const { db } = require('../lib/firebase');
const { createQrLink, registerQrLink, qrLinkRedirect } = require('../lib/qr-links');
const { qrLinkDestination, QR_LINK_PREFIX } = require('../lib/qr-link-model');

let documents;
beforeEach(() => {
  documents = new Map();
  const snapshot = (ref) => ({ id: ref.id, exists: documents.has(ref.path), data: () => documents.get(ref.path) });
  mock.method(db, 'collection', (collection) => ({ doc: (id) => {
    const ref = { id, path: `${collection}/${id}` };
    return { ...ref, get: async () => snapshot(ref) };
  } }));
  mock.method(db, 'runTransaction', async (callback) => {
    const writes = [];
    const result = await callback({
      get: async (ref) => snapshot(ref),
      set: (ref, value) => writes.push([ref.path, value]),
      create: (ref, value) => { assert.ok(!documents.has(ref.path)); writes.push([ref.path, value]); },
    });
    for (const [path, value] of writes) documents.set(path, value);
    return result;
  });
});
afterEach(() => mock.restoreAll());

const destination = 'https://www.livingwiki.com/fr/boards/750dfe0a-d492-4965-86dd-b8dcc2d98aca?card=kitchen&contentLang=fr&utm_source=qr#details';
const call = (url, ip = '192.0.2.1') => createQrLink.run({ data: { url }, rawRequest: { ip } });
const hash = (value) => createHash('sha256').update(value).digest('base64url');
async function redirect(path, method = 'GET') {
  const result = { headers: {}, code: 200 };
  const response = {
    set(key, value) { typeof key === 'string' ? result.headers[key] = value : Object.assign(result.headers, key); return this; },
    status(code) { result.code = code; return this; },
    send(body) { result.body = body; return this; },
    redirect(code, url) { result.code = code; result.url = url; return this; },
  };
  await qrLinkRedirect({ path, method, headers: {} }, response);
  return result;
}

test('creates one permanent mapping and redirects to the exact language, card, tracking and fragment', async () => {
  const { url } = await call(destination);
  assert.match(url, /^https:\/\/www\.livingwiki\.com\/q\/[A-Za-z0-9_-]{12}$/);
  assert.ok(url.length < destination.length);
  assert.deepEqual(await call(destination, '192.0.2.2'), { url });
  assert.equal([...documents.keys()].filter((key) => key.startsWith('qr_links/')).length, 1);
  const result = await redirect(new URL(url).pathname + '/');
  assert.equal(result.code, 302);
  assert.equal(result.url, destination);
  assert.equal(result.headers['Cache-Control'], 'no-store');
  assert.equal(result.headers['Referrer-Policy'], 'no-referrer');
  assert.equal((await redirect(new URL(url).pathname, 'HEAD')).url, destination);
});

test('also supports external maps, menus and forms without removing signed or repeated parameters', async () => {
  const external = 'https://maps.example.org/menu?signature=A%2fb%3D&item=one&item=two#booking';
  const { url } = await call(external);
  assert.equal((await redirect(new URL(url).pathname)).url, external);
});

test('collision handling never changes an existing printed QR destination', async () => {
  const id = hash(destination).slice(0, 12);
  documents.set(`qr_links/${id}`, { destination: 'https://example.com/an-existing-printed-code' });
  const url = await registerQrLink(destination, 'user:owner', 1);
  assert.equal(url, QR_LINK_PREFIX + hash(destination).slice(0, 16));
  assert.equal(documents.get(`qr_links/${id}`).destination, 'https://example.com/an-existing-printed-code');
  assert.equal(await registerQrLink(destination, 'user:owner', 1), url);
});

test('limits new allocations atomically while allowing existing codes to be reused', async () => {
  const url = await registerQrLink(destination, 'user:limited', 1);
  await assert.rejects(registerQrLink(destination + '&other=1', 'user:limited', 1), { code: 'resource-exhausted' });
  assert.equal(await registerQrLink(destination, 'user:limited', 1), url);
  assert.equal([...documents.keys()].filter((key) => key.startsWith('qr_links/')).length, 1);
});

test('rejects malformed, device-local, credentialed, non-web and recursive destinations', async () => {
  for (const value of ['hello', '/boards/one', 'javascript:alert(1)', 'data:text/html,test', 'https://user:password@example.com',
    'http://localhost:4200/boards/one', 'https://127.0.0.1/private', 'https://10.1.2.3/private',
    'https://www.livingwiki.com/q/abcdefghijkl', destination + '\nX-Test:bad', 'https://example.com/' + 'x'.repeat(4096)]) {
    assert.equal(qrLinkDestination(value), null, value);
    await assert.rejects(call(value), { code: 'invalid-argument' });
  }
  assert.deepEqual(await call('https://example.com'), { url: 'https://example.com' });
  assert.equal(documents.size, 0);
});

test('missing and malformed codes return 404; unsupported methods cannot redirect', async () => {
  for (const path of ['/q/abcdefghijkl', '/q/../../users', '/q/invalid', '/fr/q/abcdefghijkl', '/q/abcdefghijkl/extra']) {
    const result = await redirect(path);
    assert.equal(result.code, 404, path);
    assert.equal(result.url, undefined);
  }
  assert.equal((await redirect('/q/abcdefghijkl', 'POST')).code, 405);
});

test('database failures are temporary errors, never cached missing links or arbitrary redirects', async () => {
  mock.method(db, 'collection', () => { throw new Error('Unavailable'); });
  const result = await redirect('/q/abcdefghijkl');
  assert.equal(result.code, 503);
  assert.equal(result.headers['Cache-Control'], 'no-store');
});
