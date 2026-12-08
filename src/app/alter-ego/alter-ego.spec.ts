import { AuthService } from '../auth.service';
import { isPrivateLinkPath } from '../analytics-report-route';
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AlterEgoGuest } from './alter-ego-guest';
import { AlterEgoResult } from './alter-ego-result';
import { AlterEgoService, type AlterEgoView } from './alter-ego.service';
import { ALTER_EGO_DEFAULTS } from '../../../functions/src/alter-ego-model';

describe('Alter Ego guest consent and collectible result', () => {
  const accountUser = signal<{ isAnonymous: boolean } | null>(null);
  const accountDisplayName = signal('');
  const api = {
    create: jasmine.createSpy('create'),
    read: jasmine.createSpy('read'),
    delete: jasmine.createSpy('delete'),
    retryEmail: jasmine.createSpy('retryEmail'),
  };
  beforeEach(async () => {
    sessionStorage.clear();
    accountUser.set(null);
    accountDisplayName.set('');
    api.create.calls.reset();
    api.read.calls.reset();
    api.delete.calls.reset();
    api.retryEmail.calls.reset();
    await TestBed.configureTestingModule({
      imports: [AlterEgoGuest, AlterEgoResult],
      providers: [
        provideZonelessChangeDetection(),
        { provide: AlterEgoService, useValue: api },
        { provide: AuthService, useValue: { user: accountUser, displayName: accountDisplayName } },
      ],
    }).compileComponents();
  });
  function guest() {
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
    return f;
  }
  it('prefills a signed-in account name and lets the visitor change it', async () => {
    accountUser.set({ isAnonymous: false });
    accountDisplayName.set('Edmond Mbadu');
    const f = guest();
    await f.whenStable();
    f.detectChanges();
    const input: HTMLInputElement = f.nativeElement.querySelector('input[name="egoName"]');
    expect(input.value).toBe('Edmond Mbadu');
    input.value = 'Captain Edmond';
    input.dispatchEvent(new Event('input'));
    await f.whenStable();
    expect(f.componentInstance.name).toBe('Captain Edmond');
    accountDisplayName.set('Updated Account Name');
    await f.whenStable();
    expect(f.componentInstance.name).toBe('Captain Edmond');
    f.destroy();
  });
  it('asks signed-out and anonymous visitors for their display name', async () => {
    accountDisplayName.set('LivingWiki');
    const f = guest();
    await f.whenStable();
    expect(f.componentInstance.name).toBe('');
    accountUser.set({ isAnonymous: true });
    await f.whenStable();
    expect(f.componentInstance.name).toBe('');
    f.destroy();
  });
  it('prefills when account loading finishes without overwriting a name already entered', async () => {
    const f = guest();
    await f.whenStable();
    accountDisplayName.set('Edmond Mbadu');
    accountUser.set({ isAnonymous: false });
    await f.whenStable();
    expect(f.componentInstance.name).toBe('Edmond Mbadu');
    f.componentInstance.name = 'My Character';
    accountDisplayName.set('Another Account Name');
    await f.whenStable();
    expect(f.componentInstance.name).toBe('My Character');
    f.destroy();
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
  it('shows email retry progress and confirmation without recreating the artwork', async () => {
    let confirm!: (value: { status: string }) => void;
    api.retryEmail.and.callFake(
      () =>
        new Promise((resolve) => {
          confirm = resolve;
        }),
    );
    const view = {
      status: 'ready',
      emailStatus: 'failed',
      error: '',
      profile: { name: 'Alex', nickname: 'The Fixer', description: 'Fictional entertainment.' },
      settings: ALTER_EGO_DEFAULTS,
      questionIndex: 6,
      expiresAt: '2026-12-09T00:00:00Z',
      images: {
        front: 'data:image/png;base64,front',
        back: 'data:image/png;base64,back',
        combined: 'data:image/png;base64,both',
      },
    } as AlterEgoView;
    api.read.and.resolveTo({ ...view, emailStatus: 'sent' });
    const f = guest();
    await f.whenStable();
    f.componentInstance.credential.set({ sessionId: 'private-session', key: 'private-key' });
    f.componentInstance.view.set(view);
    f.detectChanges();
    expect(f.nativeElement.textContent).toContain('Email delivery failed');
    const pending = f.componentInstance.retryEmail();
    await f.componentInstance.retryEmail();
    f.detectChanges();
    expect(f.nativeElement.textContent).toContain('Retrying email delivery');
    expect(api.retryEmail).toHaveBeenCalledTimes(1);
    confirm({ status: 'sent' });
    await pending;
    f.detectChanges();
    expect(f.nativeElement.textContent).toContain('Your card was emailed');
    expect(api.create).not.toHaveBeenCalled();
    f.destroy();
  });
  it('stops pending progress when a private session is no longer available', async () => {
    const f = guest();
    await f.whenStable();
    f.componentInstance.credential.set({ sessionId: 'gone-session', key: 'private-key' });
    f.componentInstance.view.set({
      status: 'generating',
      error: '',
      settings: ALTER_EGO_DEFAULTS,
    } as AlterEgoView);
    api.read.and.rejectWith({ code: 'functions/not-found' });
    await f.componentInstance.poll();
    f.detectChanges();
    expect(f.nativeElement.textContent).toContain('This private session is no longer available');
    expect(f.nativeElement.querySelector('app-card-progress [aria-busy="true"]')).toBeNull();
    expect(f.componentInstance.connectionIssue()).toBe('');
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
