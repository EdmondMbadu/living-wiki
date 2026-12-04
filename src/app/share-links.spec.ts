import { provideRouter } from '@angular/router';
import { SharingChannelsService } from './sharing-channels';
import { channelLink } from '../../functions/src/sharing-channel-model';
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { configureQrLinks, prepareQrContent } from './qr-links';
import { prepareShareLink, shareLinkUrl } from './share-links';
import { generateQrSvgDataUrl } from './qr-code';
import { publicBoardQrUrl } from './board-qr-code';
import { publicCardUrl } from './boards/card-share';
import { CardShareDialogComponent } from './boards/card-share-dialog';
import { BoardsComponent } from './boards/boards';
import { TeamsComponent } from './teams/teams';
import { CityBoardCollectionComponent } from './city-board-collection/city-board-collection';
import { BoardInsightsComponent } from './board-insights/board-insights';
import { VideoLibraryComponent } from './video-library/video-library';

const boardId = '8c7817cf-0013-442d-ab6f-402685db3981';
const cardId = 'd763bd68-5b7e-4a09-96d3-ee3318631b4e';
const short = 'https://www.livingwiki.com/q/abcdefghijkl';

describe('public sharing with permanent short links', () => {
  let clipboard: jasmine.Spy;
  let originalConfig: Window['__LIVING_ATLAS_CONFIG__'];

  beforeEach(() => {
    clipboard = spyOn(navigator.clipboard, 'writeText').and.resolveTo();
    originalConfig = window.__LIVING_ATLAS_CONFIG__;
    window.__LIVING_ATLAS_CONFIG__ = { ...originalConfig, publicAppUrl: 'https://www.livingwiki.com' };
  });
  afterEach(() => {
    configureQrLinks();
    window.__LIVING_ATLAS_CONFIG__ = originalConfig;
  });

  function cardDialog(visibility: 'public' | 'private' = 'public') {
    TestBed.configureTestingModule({ imports: [CardShareDialogComponent], providers: [provideZonelessChangeDetection(),provideRouter([]),{provide:SharingChannelsService,useValue:{load:async()=>({canManage:false,defaults:{}})}}] });
    const fixture = TestBed.createComponent(CardShareDialogComponent);
    fixture.componentRef.setInput('boards', [{ id: boardId, visibility, cards: [{ id: cardId, title: 'Kitchen', notes: 'Welcome.' }] }]);
    fixture.componentRef.setInput('target', { boardId, cardId });
    fixture.componentRef.setInput('contentLanguage', 'fr');
    fixture.detectChanges();
    return fixture;
  }

  it('shows and copies the same short URL as the individual-card QR, preserving its language and IDs', async () => {
    const resolve = jasmine.createSpy('resolve').and.resolveTo(short);
    configureQrLinks(resolve);
    const fixture = cardDialog();
    const destination = channelLink(publicCardUrl(boardId, cardId, 'fr'),'online');
    await prepareShareLink(destination);
    fixture.detectChanges();
    const field = fixture.nativeElement.querySelector('input') as HTMLInputElement;
    const image = fixture.nativeElement.querySelector('img') as HTMLImageElement;
    expect(field.value).toBe(short);
    expect(image.src).toBe(generateQrSvgDataUrl(short));
    await fixture.componentInstance.copyUrl();
    expect(clipboard).toHaveBeenCalledOnceWith(short);
    expect(resolve).toHaveBeenCalledOnceWith(destination);
  });

  it('waits for registration when Copy is clicked before the preview is ready', async () => {
    let finish!: (url: string) => void;
    configureQrLinks(() => new Promise<string>((resolve) => { finish = resolve; }));
    const fixture = cardDialog();
    const pending = fixture.componentInstance.copyUrl();
    await Promise.resolve();
    expect(clipboard).not.toHaveBeenCalled();
    finish(short);
    await pending;
    expect(clipboard).toHaveBeenCalledOnceWith(short);
  });

  it('retains a working visible and copied card link when shortening is unavailable', async () => {
    configureQrLinks(async () => { throw new Error('Offline'); });
    const fixture = cardDialog();
    await fixture.componentInstance.copyUrl();
    fixture.detectChanges();
    const destination = channelLink(publicCardUrl(boardId, cardId, 'fr'),'online');
    expect(clipboard).toHaveBeenCalledOnceWith(destination);
    expect(fixture.nativeElement.querySelector('input').value).toBe(destination);
  });

  it('shows, registers and copies a private card QR without changing its visibility', async () => {
    const resolve = jasmine.createSpy('resolve').and.resolveTo(short);
    configureQrLinks(resolve);
    const fixture = cardDialog('private');
    await fixture.componentInstance.copyUrl();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('input').value).toBe(short);
    expect(fixture.nativeElement.querySelector('img').src).toBe(generateQrSvgDataUrl(short));
    expect(resolve).toHaveBeenCalledOnceWith(channelLink(publicCardUrl(boardId, cardId, 'fr'), 'online'));
    expect(clipboard).toHaveBeenCalledOnceWith(short);
    expect(fixture.componentInstance.board()?.visibility).toBe('private');
  });

  it('shares one cached mapping with QR generation instead of making a second short link', async () => {
    const resolve = jasmine.createSpy('resolve').and.resolveTo(short);
    configureQrLinks(resolve);
    const destination = publicBoardQrUrl(boardId);
    await prepareQrContent(destination);
    expect(shareLinkUrl(destination)).toBe(short);
    expect(await prepareShareLink(destination)).toBe(short);
    expect(resolve).toHaveBeenCalledOnceWith(destination);
  });

  it('keeps readable custom links and local development URLs intact', async () => {
    const resolve = jasmine.createSpy('resolve');
    configureQrLinks(resolve);
    const custom = 'https://www.livingwiki.com/collections/philadelphia-favorites';
    expect(shareLinkUrl(custom, true)).toBe(custom);
    expect(await prepareShareLink(custom, true)).toBe(custom);
    expect(await prepareShareLink('http://localhost:4200/boards/test')).toBe('http://localhost:4200/boards/test');
    expect(resolve).not.toHaveBeenCalled();
  });

  it('copies a short board link and preserves the social-preview destination', async () => {
    const resolve = jasmine.createSpy('resolve').and.resolveTo(short);
    configureQrLinks(resolve);
    const destination = `https://www.livingwiki.com/share/board/${boardId}?v=updated&ui=fr&lang=fr`;
    const copy = jasmine.createSpy('copy').and.resolveTo(true);
    const page = {
      isBrowser: true, boardShareUrl: () => destination, copyTextToClipboard: copy,
      boardAnalytics: { trackShare: jasmine.createSpy('trackShare') }, setShareMessage: jasmine.createSpy('message'),
    };
    await BoardsComponent.prototype.copyBoardUrl.call(page as any, {} as any);
    expect(copy).toHaveBeenCalledOnceWith(short);
    expect(resolve).toHaveBeenCalledOnceWith(destination);
  });

  it('adds Live-view options to the destination before shortening', async () => {
    const resolve = jasmine.createSpy('resolve').and.resolveTo(short);
    configureQrLinks(resolve);
    const destination = `https://www.livingwiki.com/share/board/${boardId}?ui=fr&lang=fr`;
    const page = { boardShareUrl: () => destination, stackShareUrl: BoardsComponent.prototype.stackShareUrl };
    const live = page.stackShareUrl({ visibility: 'public' } as any);
    expect(live).toBe(destination + '&view=stack');
    await prepareShareLink(live);
    expect(BoardsComponent.prototype.stackSocialShareUrl.call(page as any, { visibility: 'public' } as any)).toBe(short);
    expect(resolve).toHaveBeenCalledOnceWith(live);
  });

  it('copies the same short team-listing URL used by the preview', async () => {
    configureQrLinks(async () => short);
    const page = { notice: signal(''), modalError: signal(''),modal:()=>null,qrChannel:()=> 'online' };
    await TeamsComponent.prototype.copyLink.call(page as any, { id: boardId } as any);
    expect(clipboard).toHaveBeenCalledOnceWith(short);
    expect(TeamsComponent.prototype.publicShareUrl.call(page as any,{ id: boardId } as any)).toBe(short);
  });

  it('shortens ordinary collection links and preserves custom collection links', async () => {
    const resolve = jasmine.createSpy('resolve').and.resolveTo(short);
    configureQrLinks(resolve);
    for (const customSlug of ['', 'philadelphia-favorites']) {
      clipboard.calls.reset();
      const page = {
        isBrowser: true, userCollection: () => ({ customSlug, ownerPublicSlug: 'edmond', slug: 'favorite-city-stories' }),
        moreOpen: signal(true), managementError: signal<string | null>(null), managementNotice: signal(''),
      };
      await CityBoardCollectionComponent.prototype.copyCollectionLink.call(page as any);
      expect(clipboard).toHaveBeenCalledOnceWith(customSlug ? `https://www.livingwiki.com/collections/${customSlug}` : short);
    }
    expect(resolve).toHaveBeenCalledOnceWith('https://www.livingwiki.com/boards/u/edmond/collections/favorite-city-stories');
  });

  it('shortens tracked links only after all attribution parameters are present', async () => {
    const resolve = jasmine.createSpy('resolve').and.resolveTo(short);
    configureQrLinks(resolve);
    const destination = `${publicBoardQrUrl(boardId)}?utm_source=qr-code&utm_medium=print&utm_campaign=summer%20launch`;
    const page = {
      isBrowser: true, trackedUrl: () => destination, copied: signal(false), copyError: signal(''),
    };
    await BoardInsightsComponent.prototype.copyTrackedLink.call(page as any);
    expect(clipboard).toHaveBeenCalledOnceWith(short);
    expect(resolve).toHaveBeenCalledOnceWith(destination);
    expect(page.copied()).toBeTrue();
  });

  it('shortens public video links without changing stored media URLs', async () => {
    const resolve = jasmine.createSpy('resolve').and.resolveTo(short);
    configureQrLinks(resolve);
    const item = { publicShareUrl: `https://www.livingwiki.com/share/board/${boardId}/video?v=updated` };
    const original = item.publicShareUrl;
    await VideoLibraryComponent.prototype.copyPublicLink.call({ message: signal(null) } as any, item as any);
    expect(clipboard).toHaveBeenCalledOnceWith(short);
    expect(item.publicShareUrl).toBe(original);
    expect(resolve).toHaveBeenCalledOnceWith(original);
  });
});
