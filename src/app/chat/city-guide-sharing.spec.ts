import { LOCALE_ID, provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { cityGuideUrl, isCityVoiceLink } from './city-guide-links';
import { CityGuideShare } from './city-guide-share';
import { CityVoiceWelcome } from './city-voice-welcome';
import { ChatComponent } from './chat';
import { configureQrLinks } from '../qr-links';
import { generateQrSvg } from '../qr-code';

const slug = 'livingwiki-atlantic-city';
const voice = cityGuideUrl(slug, 'voice');
const languages = [
  { code: 'en', country: 'United States', language: 'English', flag: '🇺🇸', greeting: 'Hello' },
  { code: 'fr', country: 'France', language: 'Français', flag: '🇫🇷', greeting: 'Bonjour' },
] as const;

describe('City guide sharing and QR destinations', () => {
  afterEach(() => configureQrLinks());
  it('builds separate voice and city page URLs with no conversation, account, or visitor data', () => {
    expect(voice).toBe('https://www.livingwiki.com/chat/livingwiki-atlantic-city?voice=1');
    expect(cityGuideUrl(slug, 'page')).toBe(
      'https://www.livingwiki.com/chat/livingwiki-atlantic-city',
    );
    for (const invalid of [
      '../secret',
      'city?thread=private',
      'https://other.test',
      'city#key',
      '',
    ])
      expect(cityGuideUrl(invalid, 'voice')).toBe('');
    expect(isCityVoiceLink('1')).toBeTrue();
    for (const value of [null, '', '0', 'true', 'auto']) expect(isCityVoiceLink(value)).toBeFalse();
  });
  it('preserves localized city routes for both destinations', () => {
    for (const locale of ['fr', 'ja', 'pt', 'es', 'de', 'zh', 'it', 'ko', 'ar', 'hi', 'ru']) {
      expect(new URL(cityGuideUrl(slug, 'voice', locale)).pathname).toBe(`/${locale}/chat/${slug}`);
      expect(new URL(cityGuideUrl(slug, 'page', locale)).search).toBe('');
    }
  });
  async function fixture() {
    await TestBed.configureTestingModule({
      imports: [CityGuideShare],
      providers: [provideZonelessChangeDetection(), { provide: LOCALE_ID, useValue: 'en-US' }],
    }).compileComponents();
    const f = TestBed.createComponent(CityGuideShare);
    f.componentRef.setInput('slug', slug);
    f.componentRef.setInput('city', 'Atlantic City');
    f.detectChanges();
    f.componentInstance.open();
    await f.whenStable();
    f.detectChanges();
    return f;
  }
  it('defaults to voice sharing and updates both the visible link and QR for city page sharing', async () => {
    const f = await fixture(),
      c = f.componentInstance;
    expect(c.destination()).toBe(voice);
    expect(decodeURIComponent(c.qrImage().split(',')[1])).toBe(generateQrSvg(voice));
    const buttons = [...f.nativeElement.querySelectorAll('.choices button')] as HTMLButtonElement[];
    buttons[1].click();
    f.detectChanges();
    expect(c.mode()).toBe('page');
    expect((f.nativeElement.querySelector('input') as HTMLInputElement).value).toBe(
      cityGuideUrl(slug, 'page'),
    );
    expect(decodeURIComponent(c.qrImage().split(',')[1])).toBe(
      generateQrSvg(cityGuideUrl(slug, 'page')),
    );
    expect(c.socials().every((item) => !item.href.includes('voice%3D1'))).toBeTrue();
  });
  it('uses the existing permanent QR mapping and waits for it when copying', async () => {
    let finish!: (url: string) => void;
    const resolve = jasmine
      .createSpy('resolve')
      .and.callFake(() => new Promise<string>((done) => (finish = done)));
    configureQrLinks(resolve);
    const f = await fixture(),
      c = f.componentInstance;
    const clipboard = spyOn(navigator.clipboard, 'writeText').and.resolveTo();
    const copy = c.copy();
    await Promise.resolve();
    expect(c.busy()).toBeTrue();
    expect(clipboard).not.toHaveBeenCalled();
    finish('https://www.livingwiki.com/q/abcdefghijkl');
    await copy;
    f.detectChanges();
    expect(resolve).toHaveBeenCalledOnceWith(voice);
    expect(clipboard).toHaveBeenCalledOnceWith('https://www.livingwiki.com/q/abcdefghijkl');
    expect(c.feedback()).toContain('copied');
    expect(c.busy()).toBeFalse();
  });
  it('keeps an original working URL and QR when link registration is unavailable', async () => {
    configureQrLinks(async () => {
      throw Error('Offline');
    });
    const f = await fixture(),
      c = f.componentInstance;
    const clipboard = spyOn(navigator.clipboard, 'writeText').and.resolveTo();
    await c.copy();
    expect(clipboard).toHaveBeenCalledOnceWith(voice);
    expect(c.url()).toBe(voice);
  });
  it('calls native sharing directly from the user action and treats cancellation without a false success', async () => {
    const f = await fixture(),
      c = f.componentInstance;
    const original = Object.getOwnPropertyDescriptor(navigator, 'share');
    const share = jasmine
      .createSpy('share')
      .and.rejectWith(new DOMException('Cancelled', 'AbortError'));
    Object.defineProperty(navigator, 'share', { configurable: true, value: share });
    try {
      const pending = c.share();
      expect(share).toHaveBeenCalledOnceWith({ title: c.title(), url: voice });
      await pending;
      expect(c.feedback()).toBe('Sharing cancelled.');
      expect(c.busy()).toBeFalse();
    } finally {
      if (original) Object.defineProperty(navigator, 'share', original);
      else delete (navigator as any).share;
    }
  });
  it('exports a real PNG QR with the selected voice destination and printable dimensions', async () => {
    const f = await fixture(),
      c = f.componentInstance;
    let saved: Blob | null = null,
      filename = '';
    spyOn(URL, 'createObjectURL').and.callFake((blob) => {
      saved = blob as Blob;
      return 'blob:qa';
    });
    spyOn(HTMLAnchorElement.prototype, 'click').and.callFake(function (this: HTMLAnchorElement) {
      filename = this.download;
    });
    await c.download('png');
    expect(saved).not.toBeNull();
    expect((saved! as Blob).type).toBe('image/png');
    const image = await createImageBitmap(saved!);
    expect(image.width).toBe(1200);
    expect(image.height).toBe(1200);
    image.close();
    expect(filename).toBe('livingwiki-livingwiki-atlantic-city-voice-qr.png');
  });
  it('exports a real SVG QR with the page destination', async () => {
    const f = await fixture(),
      c = f.componentInstance;
    c.select('page');
    let saved: Blob | null = null;
    spyOn(URL, 'createObjectURL').and.callFake((blob) => {
      saved = blob as Blob;
      return 'blob:qa';
    });
    spyOn(HTMLAnchorElement.prototype, 'click');
    await c.download('svg');
    expect(await (saved! as Blob).text()).toBe(generateQrSvg(cityGuideUrl(slug, 'page')));
  });
  it('does not copy or download after the dialog closes during registration', async () => {
    let finish!: (url: string) => void;
    configureQrLinks(() => new Promise<string>((done) => (finish = done)));
    const f = await fixture(),
      c = f.componentInstance;
    const clipboard = spyOn(navigator.clipboard, 'writeText');
    const pending = c.copy();
    await Promise.resolve();
    c.close();
    finish('https://www.livingwiki.com/q/abcdefghijkl');
    await pending;
    expect(clipboard).not.toHaveBeenCalled();
    expect(c.busy()).toBeFalse();
  });
});

describe('City voice welcome', () => {
  it('does not start a conversation on arrival or language selection; starts only on the explicit tap', async () => {
    await TestBed.configureTestingModule({
      imports: [CityVoiceWelcome],
      providers: [provideZonelessChangeDetection()],
    }).compileComponents();
    const f = TestBed.createComponent(CityVoiceWelcome),
      c = f.componentInstance;
    f.componentRef.setInput('city', 'Atlantic City');
    f.componentRef.setInput('greeting', "Hi, I'm Picamo, your curious guide to Atlantic City.");
    f.componentRef.setInput('languages', languages);
    const start = jasmine.createSpy('start'),
      change = jasmine.createSpy('change');
    c.started.subscribe(start);
    c.languageChanged.subscribe(change);
    f.detectChanges();
    await f.whenStable();
    expect(f.nativeElement.textContent).toContain('Picamo in Atlantic City');
    expect(start).not.toHaveBeenCalled();
    const select = f.nativeElement.querySelector('select') as HTMLSelectElement;
    expect(select.value).toBe('en:United States');
    select.value = 'fr:France';
    select.dispatchEvent(new Event('change'));
    expect(change).toHaveBeenCalledOnceWith('fr:France');
    expect(start).not.toHaveBeenCalled();
    (f.nativeElement.querySelector('.start') as HTMLButtonElement).click();
    expect(start).toHaveBeenCalledTimes(1);
    f.componentRef.setInput('starting', true);
    f.detectChanges();
    expect((f.nativeElement.querySelector('.start') as HTMLButtonElement).disabled).toBeTrue();
    expect(f.nativeElement.textContent).toContain('Preparing your conversation');
  });
  function chatHarness() {
    const c = Object.create(ChatComponent.prototype) as any;
    Object.assign(c, {
      cityVoiceEntryStarting: signal(false),
      cityVoiceEntryPending: signal(true),
      cityVoiceEntryVisible: () => true,
      voiceLanguages: () => languages,
      selectedVoiceLanguage: () => null,
      realtimeVoicePanelOpen: signal(false),
      realtimeVoiceError: signal(null),
      currentWikiName: () => 'Atlantic City',
      cityGuide: () => ({ name: 'Picamo' }),
    });
    return c;
  }
  it('starts the existing voice engine in the selected language and prevents duplicate starts', async () => {
    const c = chatHarness();
    let finish!: () => void;
    c.startVoiceInLanguage = jasmine
      .createSpy()
      .and.callFake(() => new Promise<void>((done) => (finish = done)));
    const first = c.startCityVoiceEntry();
    await c.startCityVoiceEntry();
    expect(c.startVoiceInLanguage).toHaveBeenCalledOnceWith(languages[0]);
    c.realtimeVoicePanelOpen.set(true);
    finish();
    await first;
    expect(c.cityVoiceEntryPending()).toBeFalse();
    expect(c.cityVoiceEntryStarting()).toBeFalse();
  });
  it('leaves the welcome usable if the visitor cancels the existing conversation consent', async () => {
    const c = chatHarness();
    c.startVoiceInLanguage = async () => {};
    await c.startCityVoiceEntry();
    expect(c.cityVoiceEntryPending()).toBeTrue();
    expect(c.cityVoiceEntryStarting()).toBeFalse();
  });
  it('introduces the configured city guide rather than a previous city persona', () => {
    const c = chatHarness();
    for (const code of ['en', 'fr', 'es', 'pt', 'ja', 'de', 'ar', 'zh', 'ko', 'ru', 'hi']) {
      const greeting = c.voiceSessionGreeting({ code });
      expect(greeting).toContain('Picamo');
      expect(greeting).toContain('Atlantic City');
    }
    c.cityGuide = () => ({ name: 'Harbor Guide', city_persona_override: true });
    expect(c.voiceSessionGreeting({ code: 'en' })).toContain('Harbor Guide');
  });
});
