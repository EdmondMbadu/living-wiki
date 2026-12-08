import { isPrivateLinkPath } from '../analytics-report-route';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AlterEgoGuest } from './alter-ego-guest';
import { AlterEgoResult } from './alter-ego-result';
import { AlterEgoService, type AlterEgoView } from './alter-ego.service';
import { ALTER_EGO_DEFAULTS } from '../../../functions/src/alter-ego-model';

describe('Alter Ego guest consent and collectible result', () => {
  const api = {
    create: jasmine.createSpy('create'),
    read: jasmine.createSpy('read'),
    delete: jasmine.createSpy('delete'),
  };
  beforeEach(async () => {
    sessionStorage.clear();
    api.create.calls.reset();
    api.read.calls.reset();
    api.delete.calls.reset();
    await TestBed.configureTestingModule({
      imports: [AlterEgoGuest, AlterEgoResult],
      providers: [provideZonelessChangeDetection(), { provide: AlterEgoService, useValue: api }],
    }).compileComponents();
  });
  it('requires a portrait, consent and display name before creating a private session', async () => {
    const f = TestBed.createComponent(AlterEgoGuest);
    for (const [k, v] of Object.entries({
      boardId: 'test',
      cardId: 'host',
      atlasId: 'nucky',
      hostName: 'Nucky',
      settings: ALTER_EGO_DEFAULTS,
    }))
      f.componentRef.setInput(k, v);
    f.detectChanges();
    await f.whenStable();
    const c = f.componentInstance;
    await c.start();
    c.name = 'Alex';
    await c.start();
    c.photo.set('data:image/jpeg;base64,fixture');
    await c.start();
    expect(api.create).not.toHaveBeenCalled();
    expect(f.nativeElement.textContent).toContain('only to create and deliver');
    expect(f.nativeElement.textContent).toContain('required');
  });
  it('restores a failed render after refresh and offers retry using the privately saved interview', async () => {
    api.read.and.resolveTo({
      status: 'failed',
      profile: null,
      error: 'Artwork creation was interrupted.',
      emailStatus: 'pending',
      questionIndex: 6,
      settings: ALTER_EGO_DEFAULTS,
      expiresAt: '2026-12-09T00:00:00Z',
    });
    sessionStorage.setItem(
      'livingwiki:alter-ego:test:host',
      JSON.stringify({ sessionId: 'session', key: 'private-key' }),
    );
    const f = TestBed.createComponent(AlterEgoGuest);
    for (const [k, v] of Object.entries({
      boardId: 'test',
      cardId: 'host',
      atlasId: 'nucky',
      hostName: 'Nucky',
      settings: ALTER_EGO_DEFAULTS,
    }))
      f.componentRef.setInput(k, v);
    f.detectChanges();
    await f.whenStable();
    f.detectChanges();
    expect(f.componentInstance.turns()).toEqual([]);
    expect(f.nativeElement.querySelector('input[type="email"]')).not.toBeNull();
    expect(f.nativeElement.textContent).toContain('Retry artwork & email');
    expect(f.nativeElement.textContent).toContain('Artwork creation was interrupted.');
    expect(f.nativeElement.textContent).not.toContain('Continue interview');
    f.destroy();
  });
  it('shows both sides together or an accessible card that turns over without a second generation', () => {
    const f = TestBed.createComponent(AlterEgoResult);
    const view = {
      status: 'ready',
      profile: { name: 'Alex', nickname: 'The Fixer', description: 'A fictional story.' },
      images: {
        front: 'data:image/png;base64,front',
        back: 'data:image/png;base64,back',
        combined: 'data:image/png;base64,both',
      },
    } as AlterEgoView;
    f.componentRef.setInput('view', view);
    f.detectChanges();
    const button: HTMLButtonElement = f.nativeElement.querySelector('.ego-flip');
    expect(button.getAttribute('aria-label')).toBe('Show card back');
    button.click();
    f.detectChanges();
    expect(button.classList.contains('is-back')).toBeTrue();
    expect(button.getAttribute('aria-label')).toBe('Show card front');
    const controls = f.nativeElement.querySelectorAll('.ego-view-controls button');
    controls[1].click();
    f.detectChanges();
    expect(f.nativeElement.querySelector('.ego-combined').getAttribute('src')).toBe(
      view.images!.combined,
    );
    expect(api.create).not.toHaveBeenCalled();
  });
});

// Use the existing private-link guard before analytics or the global assistant starts.
describe('Alter Ego private links', () => {
  it('excludes result capabilities from analytics and assistant context across every locale', () => {
    for (const locale of ['', 'fr', 'ja', 'pt', 'es', 'de', 'zh', 'it', 'ko', 'ar', 'hi', 'ru']) {
      const prefix = locale ? `/${locale}` : '';
      expect(isPrivateLinkPath(`${prefix}/alter-ego/session#key=private-capability`)).toBeTrue();
      expect(
        isPrivateLinkPath(`${prefix}/event-itinerary/session#key=private-capability`),
      ).toBeTrue();
      expect(
        isPrivateLinkPath(`${prefix}/reports/boards/example#access=private-capability`),
      ).toBeTrue();
      expect(isPrivateLinkPath(`${prefix}/boards/example`)).toBeFalse();
    }
  });
});
