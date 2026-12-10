import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
  AlterEgoShare,
  alterEgoSocialLinks,
  safeAlterEgoShareUrl,
  combineAlterEgoShareImages,
} from './alter-ego-share';
const pixel =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==';
const link = 'https://www.livingwiki.com/share/alter-ego/published-card';
describe('Alter Ego image and social sharing', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [AlterEgoShare],
      providers: [provideZonelessChangeDetection()],
    }).compileComponents();
  });
  function fixture() {
    const f = TestBed.createComponent(AlterEgoShare);
    f.componentRef.setInput('images', { front: pixel, back: pixel, combined: pixel });
    f.componentRef.setInput('title', 'Alex — The Explorer');
    f.detectChanges();
    return f;
  }
  it('prepares a real image file before the share click and supports all three choices without another generation', async () => {
    const f = fixture(),
      c = f.componentInstance;
    await c.open();
    await f.whenStable();
    f.detectChanges();
    expect(c.prepared() instanceof File).toBeTrue();
    expect(c.prepared()!.type).toBe('image/png');
    expect(c.prepared()!.name).toContain('-front.png');
    await c.select('back');
    await f.whenStable();
    expect(c.prepared()!.name).toContain('-back.png');
    await c.select('both');
    await f.whenStable();
    expect(c.prepared()!.name).toContain('-both.png');
    f.destroy();
  });
  it('combines two full-size board images into a single PNG without cropping either side', async () => {
    const source = (color: string) => {
      const canvas = document.createElement('canvas');
      canvas.width = 720;
      canvas.height = 1000;
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, 720, 1000);
      return canvas.toDataURL('image/png');
    };
    const blob = await combineAlterEgoShareImages({
      front: source('#ff0000'),
      back: source('#0000ff'),
    });
    expect(blob.type).toBe('image/png');
    const url = URL.createObjectURL(blob);
    try {
      const image = new Image();
      image.src = url;
      await image.decode();
      expect(image.naturalWidth).toBe(1488);
      expect(image.naturalHeight).toBe(1048);
      const canvas = document.createElement('canvas');
      canvas.width = 1488;
      canvas.height = 1048;
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(image, 0, 0);
      expect(Array.from(ctx.getImageData(20, 28, 1, 1).data)).toEqual([255, 0, 0, 255]);
      expect(Array.from(ctx.getImageData(756, 28, 1, 1).data)).toEqual([0, 0, 255, 255]);
    } finally {
      URL.revokeObjectURL(url);
    }
  });
  it('disables an old public link when a freshly loaded image response says the board is private', async () => {
    const f = TestBed.createComponent(AlterEgoShare);
    f.componentRef.setInput('link', link);
    f.componentRef.setInput('loadImages', async () => ({
      front: pixel,
      back: pixel,
      shareUrl: '',
    }));
    f.detectChanges();
    const c = f.componentInstance;
    await c.open();
    expect(c.publicUrl()).toBe('');
    expect(c.platforms()).toEqual([]);
    expect(c.shareCaption()).not.toContain('https://');
    f.destroy();
  });
  it('shares through the native API and treats cancellation as cancellation', async () => {
    const share = jasmine.createSpy('share').and.resolveTo();
    const oldShare = Object.getOwnPropertyDescriptor(navigator, 'share'),
      oldCan = Object.getOwnPropertyDescriptor(navigator, 'canShare');
    Object.defineProperty(navigator, 'share', { configurable: true, value: share });
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => true });
    const f = fixture(),
      c = f.componentInstance;
    try {
      await c.open();
      await f.whenStable();
      await c.shareImage();
      expect(share.calls.first().args[0].files[0] instanceof File).toBeTrue();
      expect(share.calls.first().args[0].url).toBeUndefined();
      expect(c.feedback()).toContain('Complete sharing');
      const download = spyOn(c, 'download');
      share.and.rejectWith(new DOMException('Cancelled', 'AbortError'));
      await c.shareImage();
      expect(c.feedback()).toContain('cancelled');
      expect(download).not.toHaveBeenCalled();
    } finally {
      f.destroy();
      if (oldShare) Object.defineProperty(navigator, 'share', oldShare);
      else delete (navigator as any).share;
      if (oldCan) Object.defineProperty(navigator, 'canShare', oldCan);
      else delete (navigator as any).canShare;
    }
  });
  it('offers a truthful download fallback when the browser cannot share files', async () => {
    const old = Object.getOwnPropertyDescriptor(navigator, 'canShare');
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => false });
    const f = fixture(),
      c = f.componentInstance;
    try {
      await c.open();
      await f.whenStable();
      const download = spyOn(c, 'download');
      await c.shareImage();
      expect(download).toHaveBeenCalled();
      expect(c.feedback()).toContain('Upload it');
    } finally {
      f.destroy();
      if (old) Object.defineProperty(navigator, 'canShare', old);
      else delete (navigator as any).canShare;
    }
  });
  it('shares only the canonical published URL and rejects capability-bearing and private links', async () => {
    for (const value of [
      'https://www.livingwiki.com/alter-ego/session#key=secret',
      'https://www.livingwiki.com/alter-ego-remove/card#key=secret',
      link + '#key=secret',
      link + '?key=secret',
      'https://evil.example/share/alter-ego/card',
    ])
      expect(safeAlterEgoShareUrl(value)).toBe('');
    const f = fixture(),
      c = f.componentInstance;
    f.componentRef.setInput('link', link);
    f.detectChanges();
    await c.open();
    await f.whenStable();
    expect(c.platforms().map((p) => p.name)).toContain('Facebook');
    expect(c.platforms().every((p) => !p.href.includes('key%3D'))).toBeTrue();
    expect(alterEgoSocialLinks('https://private.example', 'caption')).toEqual([]);
    f.destroy();
  });
  it('clears stale preview results when sharing is closed during image loading, and retries failed preparation', async () => {
    let resolve!: (value: any) => void;
    const f = TestBed.createComponent(AlterEgoShare);
    f.componentRef.setInput('loadImages', () => new Promise((r) => (resolve = r)));
    f.detectChanges();
    const c = f.componentInstance;
    const pending = c.open();
    c.close();
    resolve({ front: pixel, back: pixel });
    await pending;
    await f.whenStable();
    expect(c.prepared()).toBeNull();
    expect(c.preview()).toBe('');
    f.componentRef.setInput('loadImages', async () => {
      throw Error('offline');
    });
    f.detectChanges();
    await c.open();
    await f.whenStable();
    expect(c.error()).toContain('retry');
    f.componentRef.setInput('loadImages', async () => ({
      front: pixel,
      back: pixel,
      shareUrl: '',
    }));
    f.detectChanges();
    await c.prepare();
    await f.whenStable();
    expect(c.prepared()).not.toBeNull();
    expect(c.publicUrl()).toBe('');
    f.destroy();
  });
});
