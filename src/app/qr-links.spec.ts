import { computed } from '@angular/core';
import { create as createQrCode } from 'qrcode';
import { configureQrLinks, prepareQrContent, QrLinkCache } from './qr-links';
import { downloadPreparedQrSvg, generateQrSvg, generateQrSvgDataUrl } from './qr-code';
import { publicBoardQrImageUrl, publicBoardQrUrl } from './board-qr-code';
import { publicCardUrl } from './boards/card-share';

const destination = publicCardUrl('750dfe0a-d492-4965-86dd-b8dcc2d98aca', 'kitchen', 'fr');
const short = 'https://www.livingwiki.com/q/abcdefghijkl';

describe('shared short QR links', () => {
  afterEach(() => configureQrLinks());

  it('updates reactive previews only after durable registration, without duplicate requests', async () => {
    let finish!: (value: string) => void;
    const resolve = jasmine.createSpy('resolve').and.callFake(() => new Promise<string>((done) => { finish = done; }));
    const cache = new QrLinkCache(resolve);
    const content = computed(() => cache.content(destination));
    expect(content()).toBe(destination);
    const first = cache.prepare(destination);
    const second = cache.prepare(destination);
    expect(first).toBe(second);
    await Promise.resolve();
    expect(resolve).toHaveBeenCalledOnceWith(destination);
    expect(content()).toBe(destination);
    finish(short);
    expect(await first).toBe(short);
    expect(content()).toBe(short);
  });

  it('keeps working original payloads offline and rejects unexpected resolver output', async () => {
    for (const resolver of [async () => { throw new Error('Offline'); }, async () => 'https://untrusted.example/short', async () => destination]) {
      const cache = new QrLinkCache(resolver);
      expect(await cache.prepare(destination)).toBe(destination);
      expect(cache.content(destination)).toBe(destination);
    }
  });

  it('leaves short URLs, existing short links, local URLs, and non-URL QR data alone', async () => {
    const resolve = jasmine.createSpy('resolve');
    const cache = new QrLinkCache(resolve);
    for (const content of ['hello', 'https://example.com', short, 'http://localhost:4200/boards/test', 'WIFI:T:WPA;S:network;P:secret;;']) {
      expect(cache.content(content)).toBe(content);
      expect(await cache.prepare(content)).toBe(content);
    }
    expect(resolve).not.toHaveBeenCalled();
  });

  it('covers SVGs, data URLs and board helpers while keeping existing public routes unchanged', async () => {
    const resolve = jasmine.createSpy('resolve').and.resolveTo(short);
    configureQrLinks(resolve);
    await prepareQrContent(destination);
    const expected = generateQrSvg(short);
    expect(generateQrSvg(destination)).toBe(expected);
    expect(decodeURIComponent(generateQrSvgDataUrl(destination).split(',')[1])).toBe(expected);
    const boardUrl = publicBoardQrUrl('750dfe0a-d492-4965-86dd-b8dcc2d98aca');
    expect(boardUrl).toBe('https://www.livingwiki.com/boards/750dfe0a-d492-4965-86dd-b8dcc2d98aca');
    await prepareQrContent(boardUrl);
    expect(publicBoardQrImageUrl('750dfe0a-d492-4965-86dd-b8dcc2d98aca')).toBe(generateQrSvgDataUrl(short));
    expect(createQrCode(short, { errorCorrectionLevel: 'H' }).modules.size)
      .toBeLessThan(createQrCode(destination, { errorCorrectionLevel: 'H' }).modules.size);
  });

  it('preserves all supported languages and card parameters at registration', async () => {
    const resolve = jasmine.createSpy('resolve').and.resolveTo(short);
    configureQrLinks(resolve);
    for (const language of ['en', 'fr', 'ja', 'pt', 'es', 'de', 'zh', 'it', 'ko', 'ar', 'hi', 'ru'] as const) {
      const url = publicCardUrl('board-id', 'card/id', language);
      await prepareQrContent(url);
      expect(resolve).toHaveBeenCalledWith(url);
      const original = new URL(url);
      expect(original.searchParams.get('card')).toBe('card/id');
      expect(original.searchParams.get('contentLang')).toBe(language);
    }
  });

  it('retains the four-module quiet zone and full error correction', () => {
    const qr = createQrCode('plain text', { errorCorrectionLevel: 'H' });
    const size = qr.modules.size + 8;
    expect(generateQrSvg('plain text', { margin: 0 })).toContain(`viewBox="0 0 ${size} ${size}"`);
  });

  it('waits for the durable mapping before downloading a badge or QR SVG', async () => {
    let finish!: (value: string) => void;
    configureQrLinks(() => new Promise<string>((done) => { finish = done; }));
    const click = spyOn(HTMLAnchorElement.prototype, 'click');
    const event = new MouseEvent('click', { cancelable: true });
    const pending = downloadPreparedQrSvg(event, destination,
      () => generateQrSvgDataUrl(destination), 'badge.svg');
    expect(event.defaultPrevented).toBeTrue();
    await Promise.resolve();
    expect(click).not.toHaveBeenCalled();
    finish(short);
    await pending;
    expect(click).toHaveBeenCalledTimes(1);
    const anchor = click.calls.mostRecent().object as HTMLAnchorElement;
    expect(anchor.href).toBe(generateQrSvgDataUrl(short));
    expect(anchor.download).toBe('badge.svg');
  });
});
