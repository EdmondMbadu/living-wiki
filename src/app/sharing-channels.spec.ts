import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { CardShareDialogComponent } from './boards/card-share-dialog';
import { SharingChannelAnalyticsComponent } from './sharing-channel-analytics';
import { SharingChannelsService } from './sharing-channels';
import { configureQrLinks } from './qr-links';
import { channelLink } from '../../functions/src/sharing-channel-model';
describe('channel sharing UI', () => {
    // Optional, isolated render fixtures for local desktop/mobile visual checks.
    const previewMode = new URL(location.href).searchParams.get('channel-preview');
    let preview: HTMLElement | null = null;
    let previewStyles: HTMLElement[] = [];
    function capture(element: HTMLElement, mode: string) { if (previewMode !== mode)
        return; preview = element.cloneNode(true) as HTMLElement; previewStyles = Array.from(document.querySelectorAll('style,link[rel=stylesheet]')).map(node => node.cloneNode(true) as HTMLElement); }
    afterAll(() => { if (preview) {
        preview.setAttribute('data-channel-preview-ready', 'true');
        document.body.replaceChildren(preview);
        document.head.append(...previewStyles);
        document.body.style.margin = '0';
    } });
    let settings: jasmine.SpyObj<SharingChannelsService>;
    beforeEach(() => {
        configureQrLinks();
        settings = jasmine.createSpyObj('SharingChannelsService', ['load', 'saveDefault']);
        settings.load.and.resolveTo({ canManage: true, defaults: { audubon: 'mug' } });
        settings.saveDefault.and.resolveTo({ canManage: true, defaults: { audubon: 'flyer' } });
        TestBed.configureTestingModule({ imports: [CardShareDialogComponent, SharingChannelAnalyticsComponent], providers: [provideZonelessChangeDetection(), provideRouter([]), { provide: SharingChannelsService, useValue: settings }] });
    });
    afterEach(() => configureQrLinks());
    async function render(card = true) {
        const fixture = TestBed.createComponent(CardShareDialogComponent);
        fixture.componentRef.setInput('boards', [{ id: 'board', title: 'Audubon board', visibility: 'unlisted', cards: [{ id: 'audubon', title: 'Mug: John James Audubon', conversation: { atlasId: 'avatar' } }] }]);
        fixture.componentRef.setInput('target', card ? { boardId: 'board', cardId: 'audubon' } : { boardId: 'board' });
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
        return fixture;
    }
    it('loads a saved channel and changes the link without silently changing the default', async () => {
        const fixture = await render(), component = fixture.componentInstance;
        expect(new URL(component.destination()).searchParams.get('lw_channel')).toBe('mug');
        capture(fixture.nativeElement, 'sharing');
        component.selectChannel('flyer');
        fixture.detectChanges();
        expect(new URL(component.destination()).searchParams.get('lw_channel')).toBe('flyer');
        expect(component.defaultChannel()).toBe('mug');
        expect(settings.saveDefault).not.toHaveBeenCalled();
        await component.saveDefault();
        expect(settings.saveDefault).toHaveBeenCalledWith('board', 'audubon', 'flyer');
        expect(component.defaultChannel()).toBe('flyer');
        fixture.destroy();
    });
    it('offers the same five choices for an entire board and preserves Live view and language', async () => {
        const fixture = await render(false), component = fixture.componentInstance;
        fixture.componentRef.setInput('contentLanguage', 'es');
        component.view.set('stack');
        component.selectChannel('marker');
        fixture.detectChanges();
        const url = new URL(component.destination());
        expect(url.pathname).toBe('/es/boards/board');
        expect(url.searchParams.has('card')).toBeFalse();
        expect(url.searchParams.get('view')).toBe('stack');
        expect(url.searchParams.get('contentLang')).toBe('es');
        expect(url.searchParams.get('lw_channel')).toBe('marker');
        expect(fixture.nativeElement.querySelectorAll('app-sharing-channel-picker button').length).toBe(5);
        fixture.destroy();
    });
    it('does not download a QR from a channel that changed while its link was being prepared', async () => {
        const fixture = await render(), component = fixture.componentInstance;
        let finish!: (url: string) => void;
        configureQrLinks(() => new Promise(resolve => finish = resolve));
        const download = spyOn(component as any, 'downloadBlob');
        const pending = component.download('svg');
        await Promise.resolve();
        component.selectChannel('flyer');
        finish('https://www.livingwiki.com/q/123456789012');
        await pending;
        expect(download).not.toHaveBeenCalled();
        expect(component.busy()).toBeFalse();
        fixture.destroy();
    });
    it('does not replace a user selection when settings arrive late', async () => {
        let finish!: (settings: any) => void;
        settings.load.and.returnValue(new Promise(resolve => finish = resolve));
        const fixture = TestBed.createComponent(CardShareDialogComponent);
        fixture.componentRef.setInput('boards', [{ id: 'board', visibility: 'public', cards: [{ id: 'audubon', title: 'Audubon' }] }]);
        fixture.componentRef.setInput('target', { boardId: 'board', cardId: 'audubon' });
        fixture.detectChanges();
        fixture.componentInstance.selectChannel('postcard');
        finish({ canManage: true, defaults: { audubon: 'mug' } });
        await fixture.whenStable();
        expect(fixture.componentInstance.channel()).toBe('postcard');
        fixture.destroy();
    });
    for (const visibility of ['public', 'unlisted', 'private'] as const) {
        for (const card of [false, true]) {
            it(`offers QR previews and SVG downloads for a ${visibility} ${card ? 'card' : 'board'}`, async () => {
                const fixture = await render(card), component = fixture.componentInstance;
                fixture.componentRef.setInput('boards', [{ id: 'board', visibility, cards: [{ id: 'audubon', authorOnly: card }] }]);
                fixture.detectChanges();
                const url = new URL(component.destination());
                expect(url.pathname).toBe('/boards/board');
                expect(url.searchParams.get('card')).toBe(card ? 'audubon' : null);
                expect(fixture.nativeElement.querySelector('app-sharing-channel-picker')).not.toBeNull();
                expect(fixture.nativeElement.querySelector('img').src).toBe(component.qrImage());
                expect(component.accessRestricted()).toBe(visibility === 'private' || card);
                const download = spyOn(component as any, 'downloadBlob');
                await component.download('svg');
                expect(download).toHaveBeenCalledOnceWith(jasmine.any(Blob), 'svg', component.channel());
                expect(component.board()?.visibility).toBe(visibility);
                expect(component.path()?.card.authorOnly).toBe(card ? true : undefined);
                fixture.destroy();
            });
        }
    }
    it('allows QR sharing for a nested card under an author-only parent', async () => {
        const fixture = await render(), component = fixture.componentInstance;
        fixture.componentRef.setInput('boards', [{ id: 'board', visibility: 'unlisted', cards: [{ id: 'parent', authorOnly: true, relatedCards: [{ id: 'audubon' }] }] }]);
        fixture.detectChanges();
        expect(component.allowed()).toBeTrue();
        expect(component.accessRestricted()).toBeTrue();
        expect(new URL(component.destination()).searchParams.get('card')).toBe('audubon');
        fixture.destroy();
    });
    it('does not generate a QR for a removed card or board', async () => {
        const fixture = await render(), component = fixture.componentInstance;
        fixture.componentRef.setInput('target', { boardId: 'board', cardId: 'removed' });
        fixture.detectChanges();
        expect(component.destination()).toBe('');
        expect(component.qrImage()).toBe('');
        fixture.componentRef.setInput('target', { boardId: 'removed' });
        fixture.detectChanges();
        expect(component.destination()).toBe('');
        expect(component.qrImage()).toBe('');
        fixture.destroy();
    });
    it('preserves referral tracking and localized destinations independently of the distribution channel', () => {
        const url = new URL(channelLink('https://www.livingwiki.com/es/boards/board?card=audubon&view=stack&utm_source=facebook&utm_campaign=birds#listen', 'online'));
        expect(url.pathname).toBe('/es/boards/board');
        expect(url.searchParams.get('utm_source')).toBe('facebook');
        expect(url.searchParams.get('card')).toBe('audubon');
        expect(url.hash).toBe('#listen');
    });
    it('shows deduplicated browser totals and filters through an accessible channel button', async () => {
        const fixture = TestBed.createComponent(SharingChannelAnalyticsComponent), component = fixture.componentInstance;
        const row = { views: 1, opens: 2, visitors: 1, conversations: 1, seconds: 60, unknownDurations: 0 };
        fixture.componentRef.setInput('rows', [{ ...row, channel: 'mug' }, { ...row, channel: 'flyer' }]);
        fixture.componentRef.setInput('totalVisitors', 1);
        fixture.detectChanges();
        const selected = spyOn(component.changed, 'emit');
        const buttons = fixture.nativeElement.querySelectorAll('tbody button');
        buttons[0].click();
        expect(selected).toHaveBeenCalledWith('mug');
        expect(component.totals().opens).toBe(4);
        const totals = fixture.nativeElement.querySelectorAll('tfoot td');
        expect(totals[1].textContent.trim()).toBe('1');
        if(previewMode==='analytics'){fixture.componentRef.setInput('board',true);fixture.componentRef.setInput('rows',[...component.rows(),...(['online','postcard','marker','unknown'] as const).map(channel=>({...row,channel,views:0,opens:0,visitors:0,conversations:0,seconds:0}))]);fixture.detectChanges();capture(fixture.nativeElement,'analytics');}
        fixture.destroy();
    });
});
