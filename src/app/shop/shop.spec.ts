import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { readBag, ShopBag } from './bag';
import { mugs, priceInCents } from './catalog';
import { boundFocus, MugGallery } from './mug-gallery';

describe('LivingWiki shop', () => {
  beforeEach(() => TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] }));

  it('gives each design its own route and board entry point', () => {
    expect(new Set(mugs.map(mug => mug.slug)).size).toBe(mugs.length);
    expect(new Set(mugs.map(mug => mug.boardId + '/' + mug.cardId)).size).toBe(mugs.length);
    for (const mug of mugs) {
      expect(mug.slug).toMatch(/^[a-z0-9-]+$/);
      expect(mug.cardId).toBeTruthy();
      expect(mug.boardId).toBeTruthy();
    }
  });

  it('restores only valid quantities of current products', () => {
    expect(readBag('broken')).toEqual({});
    const raw = JSON.stringify({
      [mugs[0].slug]: 2, [mugs[1].slug]: '5', [mugs[2].slug]: -1,
      [mugs[3].slug]: 100, [mugs[4].slug]: .3, expired: 1,
    });
    expect(readBag(raw)).toEqual({ [mugs[0].slug]: 2 });
  });

  it('uses integer cents and an itemized order request even when storage is blocked', () => {
    spyOn(Storage.prototype, 'setItem').and.throwError('unavailable');
    const bag = TestBed.inject(ShopBag);
    bag.set(mugs[0], 2);
    bag.set(mugs[1], 1);
    expect(bag.subtotal()).toBe(3 * priceInCents);
    const mail = new URL(bag.request());
    expect(mail.protocol).toBe('mailto:');
    expect(mail.searchParams.get('body')).toContain('2 × ' + mugs[0].name);
    expect(mail.searchParams.get('body')).toContain('$89.85');
    bag.set(mugs[0], 0);
    expect(bag.count()).toBe(1);
    expect(bag.request()).not.toContain(encodeURIComponent(mugs[0].name));
  });

  it('keeps the lens inside the image and centers the short axis on a tall phone', () => {
    expect(boundFocus({ x: 0, y: 1 }, 4)).toEqual({ x: .125, y: .875 });
    expect(boundFocus({ x: 0, y: 1 }, 2, { x: 1, y: 2.5 })).toEqual({ x: .25, y: .5 });
  });

  it('zooms toward the pointer, caps magnification and resets between views', () => {
    const fixture = TestBed.createComponent(MugGallery);
    fixture.componentRef.setInput('mug', mugs[0]);
    const gallery = fixture.componentInstance;
    gallery.zoom(2, { x: .25, y: .75 });
    expect(gallery.focus()).toEqual({ x: .375, y: .625 });
    gallery.zoom(10);
    expect(gallery.scale()).toBe(4);
    gallery.turn(-1);
    expect(gallery.frame()).toBe(23);
    gallery.turn(1);
    expect(gallery.frame()).toBe(0);
    gallery.select('back');
    expect(gallery.focus()).toEqual({ x: .5, y: .5 });
    expect(gallery.scale()).toBe(1);
    expect(gallery.view()).toBe('back');
  });
});
