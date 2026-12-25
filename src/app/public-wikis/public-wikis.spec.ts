import { PLATFORM_ID, provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { AtlasService } from '../atlas.service';
import { AuthService } from '../auth.service';
import { routes } from '../app.routes';
import {
  appendDiscoverBoardPage,
  PublicWikisComponent,
  shouldAutoLoadDiscoverBoards,
  shouldAutoLoadPublicWikis,
  shouldFallbackDiscoverNewestFirstQuery,
  sortDiscoverBoardsNewestFirst,
} from './public-wikis';

describe('PublicWikisComponent home pagination', () => {
  function createComponent(path = 'home'): PublicWikisComponent {
    const routeConfig = routes.find(route => route.path === path)!;
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        { provide: PLATFORM_ID, useValue: 'server' },
        {
          provide: AuthService,
          useValue: {
            isAuthenticated: signal(true),
            profile: signal(null),
            uid: () => 'user-1',
            waitForReady: async () => undefined,
            updateHomePreferences: async () => undefined,
          },
        },
        { provide: AtlasService, useValue: {} },
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: {
              data: routeConfig.data ?? {},
              routeConfig,
            },
          },
        },
        { provide: Router, useValue: { navigate: async () => true } },
      ],
    });
    return TestBed.runInInjectionContext(() => new PublicWikisComponent());
  }

  function board(index: number): any {
    return {
      id: `board-${index}`,
      kind: 'standard',
      sortOrder: index,
      ownerUserId: 'user-1',
      ownerPublicSlug: 'owner',
      ownerDisplayName: 'Owner',
      ownerPhotoUrl: '',
      ownerProfileIcon: '',
      ownerProfilePictureType: null,
      visibility: 'private',
      title: `Board ${index}`,
      description: '',
      icon: 'dashboard_customize',
      tone: 'blue',
      imageUrl: '',
      logoUrl: '',
      cards: [],
      createdAt: '',
      updatedAt: '',
    };
  }

  it('reveals board cards 10 at a time until every loaded board is visible', async () => {
    const component = createComponent();
    component.mobileBoards.set(Array.from({ length: 25 }, (_, index) => board(index)));

    let section = component.mobileSections().find((item) => item.id === 'boards')!;
    expect(section.cards.length).toBe(10);

    await component.showMoreMobileSection(section);
    section = component.mobileSections().find((item) => item.id === 'boards')!;
    expect(section.cards.length).toBe(20);

    await component.showMoreMobileSection(section);
    section = component.mobileSections().find((item) => item.id === 'boards')!;
    expect(section.cards.length).toBe(25);
    expect(component.hasMoreMobileSection(section)).toBeFalse();
  });

  it('shows saved videos in a dedicated home section that links to My Videos', () => {
    const component = createComponent();
    component.mobileVideos.set([{
      id: 'video-1',
      sourceTitle: 'Philadelphia neighborhood guide',
      videoKind: 'full',
      posterUrl: '/poster.jpg',
    } as any]);

    const section = component.mobileSections().find((item) => item.id === 'videos')!;
    expect(section.label).toBe('My Videos');
    expect(section.cards.length).toBe(1);
    expect(section.cards[0].title).toBe('Philadelphia neighborhood guide');
    expect(section.cards[0].imageUrl).toBe('/poster.jpg');
    expect(section.cards[0].link).toBe('/videos');
    expect(component.mobileSectionViewAllLink(section)).toBe('/videos');
  });

  it('uses the same 10-item reveal behavior for discover boards', async () => {
    const component = createComponent();
    component.mobileDiscoverBoards.set(Array.from({ length: 25 }, (_, index) => board(index)));

    expect(component.mobileDiscoverPreviewBoards().length).toBe(10);
    await component.showMoreMobileDiscoverBoards();
    expect(component.mobileDiscoverPreviewBoards().length).toBe(20);
    await component.showMoreMobileDiscoverBoards();
    expect(component.mobileDiscoverPreviewBoards().length).toBe(25);
    expect(component.hasMoreMobileDiscoverBoards()).toBeFalse();
  });

  function prepareInitialDiscoverLoad(component: PublicWikisComponent) {
    // Exercise browser loading with page requests stubbed below.
    (component as any).isBrowser = true;
    (component as any).firestore = {};
    return spyOn<any>(component, 'restoreMobileDiscoverSessionCache').and.returnValue(false);
  }

  it('fills the initial home Discover preview across sparse and property-only pages', async () => {
    const component = createComponent();
    prepareInitialDiscoverLoad(component);
    const property = (index: number) => ({
      ...board(index),
      cards: [{ title: 'Kitchen', tags: ['listing', 'real-estate'] }],
    });
    const pages = [
      [board(1), board(2), ...Array.from({ length: 9 }, (_, index) => property(index + 3))],
      Array.from({ length: 11 }, (_, index) => property(index + 12)),
      Array.from({ length: 11 }, (_, index) => board(index + 23)),
    ];
    const fetchPage = spyOn<any>(component, 'fetchNextMobileDiscoverPage').and.callFake(async () => {
      const page = pages.shift();
      if (!page) return false;
      component.mobileDiscoverBoards.update((boards) => [...boards, ...page]);
      return true;
    });

    await (component as any).loadMobileDiscoverBoards();

    expect(component.mobileDiscoverPreviewBoards().map((item) => item.id)).toEqual([
      'board-1', 'board-2', 'board-23', 'board-24', 'board-25',
      'board-26', 'board-27', 'board-28', 'board-29', 'board-30',
    ]);
    expect(fetchPage).toHaveBeenCalledTimes(3);
    expect(component.mobileDiscoverLimit()).toBe(10);
    expect(component.mobileDiscoverLoading()).toBeFalse();
  });

  for (const cachedCount of [2, 10]) {
    it(`fills only missing Discover slots when restoring ${cachedCount} cached boards`, async () => {
      const component = createComponent();
      prepareInitialDiscoverLoad(component).and.callFake(() => {
        component.mobileDiscoverBoards.set(Array.from({ length: cachedCount }, (_, index) => board(index)));
        component.mobileDiscoverHasMore.set(true);
        return true;
      });
      const fetchPage = spyOn<any>(component, 'fetchNextMobileDiscoverPage').and.callFake(async () => {
        component.mobileDiscoverBoards.update((boards) => [
          ...boards,
          ...Array.from({ length: 10 - cachedCount }, (_, index) => board(index + cachedCount)),
        ]);
        return true;
      });

      await (component as any).loadMobileDiscoverBoards();

      expect(component.mobileDiscoverPreviewBoards().length).toBe(10);
      expect(component.mobileDiscoverLimit()).toBe(10);
      expect(fetchPage).toHaveBeenCalledTimes(cachedCount < 10 ? 1 : 0);
      expect(component.mobileDiscoverLoading()).toBeFalse();
    });
  }

  it('shows fewer than ten Discover boards when the initial results are exhausted', async () => {
    const component = createComponent();
    prepareInitialDiscoverLoad(component);
    const fetchPage = spyOn<any>(component, 'fetchNextMobileDiscoverPage').and.callFake(async () => {
      component.mobileDiscoverBoards.set([board(1), board(2)]);
      component.mobileDiscoverHasMore.set(false);
      return true;
    });

    await (component as any).loadMobileDiscoverBoards();

    expect(component.mobileDiscoverPreviewBoards().length).toBe(2);
    expect(component.hasMoreMobileDiscoverBoards()).toBeFalse();
    expect(fetchPage).toHaveBeenCalledTimes(1);
    expect(component.mobileDiscoverLoading()).toBeFalse();
  });

  it('keeps loaded Discover boards and stops filling when a page request fails', async () => {
    const component = createComponent();
    prepareInitialDiscoverLoad(component);
    const fetchPage = spyOn<any>(component, 'fetchNextMobileDiscoverPage').and.callFake(async () => {
      if (component.mobileDiscoverBoards().length) return false;
      component.mobileDiscoverBoards.set([board(1), board(2)]);
      return true;
    });

    await (component as any).loadMobileDiscoverBoards();

    expect(component.mobileDiscoverPreviewBoards().length).toBe(2);
    expect(fetchPage).toHaveBeenCalledTimes(2);
    expect(component.mobileDiscoverLoading()).toBeFalse();
  });

  it('fills a sparse category before advancing to another reveal batch', async () => {
    const component = createComponent();
    component.mobileDiscoverBoards.set(Array.from({ length: 4 }, (_, index) => board(index)));

    await component.showMoreMobileDiscoverBoards();

    expect(component.mobileDiscoverLimit()).toBe(10);
    expect(component.mobileDiscoverPreviewBoards().length).toBe(4);
  });

  it('separates real-estate boards from general discovery', () => {
    const component = createComponent();
    component.mobileDiscoverBoards.set([
      { ...board(1), id: 'food', title: 'Neighborhood restaurants' },
      {
        ...board(2),
        id: 'listing',
        title: '1428 Pine Street',
        cards: [{ title: 'Living room', tags: ['listing', 'real-estate', 'listing-story'] }],
      },
      {
        ...board(3),
        id: 'rental',
        title: 'Beach holiday condo',
        cards: [{ title: 'Ocean view', tags: ['listing', 'lodging'] }],
      },
      {
        ...board(4),
        id: 'legacy-listing',
        title: '3110 Atlantic Ave Unit 205',
        cards: [
          { title: 'Beach Holiday Condominiums', tags: ['condo', 'real-estate'] },
          { title: 'View full listing', tags: ['listing'] },
        ],
      },
      {
        ...board(5),
        id: 'legacy-condo',
        title: 'Beach Holiday Condo',
        cards: [
          { title: 'Welcome from the owner', tags: ['agent-intro'] },
          { title: 'Exterior', tags: ['condominium'] },
          { title: 'Contact the owner', tags: ['contact-card'] },
        ],
      },
      {
        ...board(6),
        id: 'legacy-home-tour',
        title: 'Ohana Breeze Getaway',
        description: 'A tropical-inspired retreat for the whole family.',
        cards: [
          { title: 'Primary bedroom', tags: [] },
          { title: 'Kitchen and island', tags: [] },
          { title: 'Living room', tags: [] },
          { title: 'Second floor bathroom', tags: [] },
        ],
      },
    ]);

    expect(component.mobileDiscoverPreviewBoards().map((item) => item.id)).toEqual(['food']);
    expect(component.mobilePropertyPreviewBoards().map((item) => item.id)).toEqual([
      'listing',
      'rental',
      'legacy-listing',
      'legacy-condo',
      'legacy-home-tour',
    ]);
  });

  it('uses only real-estate boards on the Properties page', () => {
    const component = createComponent('properties');
    component.mobileDiscoverBoards.set([
      { ...board(1), id: 'food', title: 'Neighborhood restaurants' },
      {
        ...board(2),
        id: 'listing',
        title: '1428 Pine Street',
        cards: [{ title: 'Kitchen', tags: ['listing', 'real-estate', 'listing-story'] }],
      },
    ]);

    expect(component.mobileDiscoverPreviewBoards().map((item) => item.id)).toEqual(['listing']);
  });

  it('loads Properties without fetching unrelated home or atlas data', async () => {
    const component = createComponent('properties');
    const atlasService = TestBed.inject(AtlasService) as any;
    atlasService.listPublicAtlases = jasmine.createSpy('listPublicAtlases');
    const home = spyOn<any>(component, 'loadHomePreferences');
    const personalBoards = spyOn<any>(component, 'loadMobileBoards');
    const friends = spyOn<any>(component, 'scheduleMobileFriendsLoad');
    const feed = spyOn<any>(component, 'loadMobileDiscoverBoards').and.resolveTo();
    await component.ngOnInit();
    expect(feed).toHaveBeenCalledTimes(1);
    expect(atlasService.listPublicAtlases).not.toHaveBeenCalled();
    expect(home).not.toHaveBeenCalled();
    expect(personalBoards).not.toHaveBeenCalled();
    expect(friends).not.toHaveBeenCalled();
    expect(component.isLoadingLiveWikis()).toBeFalse();
  });

  for (const page of ['properties', 'discover', 'home']) {
    it(`includes the viewer's public boards only in the Properties directory (${page})`, () => {
      const component = createComponent(page);
      const include = (value: any) => (component as any).shouldIncludeMobileDiscoverBoard(value, 'user-1');
      const ownPublicProperty = { ...board(1), visibility: 'public', isProperty: true };
      expect(include(ownPublicProperty)).toBe(page === 'properties');
      expect(include({ ...ownPublicProperty, ownerUserId: 'another-owner' })).toBeTrue();
      expect(include({ ...ownPublicProperty, visibility: 'private' })).toBeFalse();
      expect(include({ ...ownPublicProperty, ownerUserId: 'another-owner', visibility: 'private' })).toBeFalse();
      expect(include({ ...ownPublicProperty, id: 'board-eats', ownerUserId: 'another-owner' })).toBeFalse();
    });
  }

  it('renders and searches compact property previews without downloading cards', () => {
    const component = createComponent('properties');
    const summary = (component as any).mobileBoardFromRecord('pine', {
      title: 'Pine Street home tour', visibility: 'public', is_property: true,
      card_count: 18, like_count: 12, imageUrl: '/cover.jpg',
      image_webp_srcset: '/cover-small.webp 320w, /cover.webp 640w',
      search_text: 'Philadelphia Garden view 1428 Pine Street',
    });
    component.mobileDiscoverBoards.set([summary]);
    expect(component.mobileDiscoverPreviewBoards().length).toBe(1);
    expect(summary.cards).toEqual([]);
    expect(summary.cardCount).toBe(18);
    expect(summary.likeCount).toBe(12);
    expect(summary.imageWebpSrcset).toContain('320w');
    expect(component.boardViewLink(summary)).toBe('/boards/pine');
    component.onDiscoverSearchInput('Philadelphia garden');
    expect(component.mobileDiscoverFilteredBoards().map((item) => item.id)).toEqual(['pine']);
  });

  it('finishes a property feed shorter than 10 without scanning general boards', async () => {
    const component = createComponent('properties');
    prepareInitialDiscoverLoad(component);
    const fetchPage = spyOn<any>(component, 'fetchNextMobileDiscoverPage').and.callFake(async () => {
      component.mobileDiscoverBoards.set([{ ...board(1), isProperty: true, cardCount: 18 }]);
      component.mobileDiscoverHasMore.set(false);
      return true;
    });
    await (component as any).loadMobileDiscoverBoards();
    expect(fetchPage).toHaveBeenCalledTimes(1);
    expect(component.mobileDiscoverPreviewBoards().length).toBe(1);
    expect(component.mobileDiscoverLoading()).toBeFalse();
  });

  it('keeps cached Properties previews and cursors separate from Discover', () => {
    const properties = createComponent('properties');
    const uid = 'property-cache-test';
    properties.mobileDiscoverBoards.set([{ ...board(4), isProperty: true }]);
    (properties as any).mobileDiscoverCursor = { id: 'property-cursor' };
    (properties as any).saveMobileDiscoverSessionCache(uid);
    TestBed.resetTestingModule();
    const discover = createComponent('discover');
    expect((discover as any).restoreMobileDiscoverSessionCache(uid)).toBeFalse();
    discover.mobileDiscoverBoards.set([board(9)]);
    (discover as any).saveMobileDiscoverSessionCache(uid);
    TestBed.resetTestingModule();
    const revisit = createComponent('properties');
    expect((revisit as any).restoreMobileDiscoverSessionCache(uid)).toBeTrue();
    expect(revisit.mobileDiscoverPreviewBoards().map((item) => item.id)).toEqual(['board-4']);
    expect((revisit as any).mobileDiscoverCursor.id).toBe('property-cursor');
  });

  it('does not start concurrent pagination while the initial feed is loading', async () => {
    const component = createComponent('properties');
    component.mobileDiscoverLoading.set(true);
    component.mobileDiscoverHasMore.set(true);
    const fetchPage = spyOn<any>(component, 'fetchNextMobileDiscoverPage');
    await component.onDiscoverLoadSentinelIntersection(true);
    await component.showMoreMobileDiscoverBoards();
    expect(fetchPage).not.toHaveBeenCalled();
  });

  it('retries a failed page without discarding visible properties or its cursor', async () => {
    const component = createComponent('properties');
    component.mobileDiscoverBoards.set([{ ...board(1), isProperty: true }]);
    component.mobileDiscoverError.set(true);
    component.mobileDiscoverHasMore.set(false);
    const cursor = { id: 'last-successful-preview' };
    (component as any).mobileDiscoverCursor = cursor;
    const queue = spyOn<any>(component, 'queueDiscoverLoadIfSentinelStillNearViewport');
    const fetchPage = spyOn<any>(component, 'fetchNextMobileDiscoverPage').and.callFake(async () => {
      expect((component as any).mobileDiscoverCursor).toBe(cursor);
      component.mobileDiscoverBoards.update((boards) => [...boards, { ...board(2), isProperty: true }]);
      component.mobileDiscoverHasMore.set(false);
      return true;
    });
    await component.retryMobileDiscoverBoards();
    expect(fetchPage).toHaveBeenCalledTimes(1);
    expect(component.mobileDiscoverError()).toBeFalse();
    expect(component.mobileDiscoverPreviewBoards().map((item) => item.id)).toEqual(['board-1', 'board-2']);
    expect(queue).toHaveBeenCalledTimes(1);
  });

  it('searches discover boards across titles, places, creators, and card details', () => {
    const component = createComponent('discover');
    component.mobileDiscoverBoards.set([
      {
        ...board(1),
        id: 'montreal-coffee',
        title: 'Café guide to Montréal',
        ownerDisplayName: 'Amélie Tremblay',
      },
      {
        ...board(2),
        id: 'philadelphia-weekend',
        title: 'A quiet weekend',
        cards: [{
          title: 'Morning walk',
          subtitle: 'Center City, Philadelphia',
          notes: 'Architecture and public art',
          entityName: 'Rittenhouse Square',
          locationText: 'Philadelphia Pennsylvania ///parks.porch.green',
          searchText: 'museum neighborhood',
          type: 'place',
          status: 'visited',
          spotifyArtistName: '',
          spotifyAlbumName: '',
          shortSummary: 'A leafy city square',
          tags: ['outdoors'],
        }],
      },
    ]);

    component.onDiscoverSearchInput('cafe montreal');
    expect(component.mobileDiscoverFilteredBoards().map((item) => item.id)).toEqual(['montreal-coffee']);

    component.onDiscoverSearchInput('rittenhouse philadelphia');
    expect(component.mobileDiscoverFilteredBoards().map((item) => item.id)).toEqual(['philadelphia-weekend']);

    component.onDiscoverSearchInput('architecture museum');
    expect(component.mobileDiscoverFilteredBoards().map((item) => item.id)).toEqual(['philadelphia-weekend']);

    component.onDiscoverSearchInput('amelie');
    expect(component.mobileDiscoverFilteredBoards().map((item) => item.id)).toEqual(['montreal-coffee']);
  });

  it('ranks a board-title match ahead of a match found only inside a card', () => {
    const component = createComponent('discover');
    component.mobileDiscoverBoards.set([
      {
        ...board(1),
        id: 'card-match',
        title: 'European weekends',
        cards: [{ title: 'Paris', entityName: '', subtitle: '', notes: '', locationText: '', searchText: '', type: 'place', status: 'saved', spotifyArtistName: '', spotifyAlbumName: '', shortSummary: '', tags: [] }],
      },
      { ...board(2), id: 'title-match', title: 'Paris food guide' },
    ]);

    component.onDiscoverSearchInput('Paris');

    expect(component.mobileDiscoverFilteredBoards().map((item) => item.id)).toEqual(['title-match', 'card-match']);
  });

  it('keeps Firestore place and tour metadata available to discover search', () => {
    const component = createComponent('discover');
    const parsedBoard = (component as any).mobileBoardFromRecord('tour-board', {
      title: 'Hidden corners',
      visibility: 'public',
      summarySearchText: 'historic landmarks in Pennsylvania',
      cards: [{
        id: 'stop-1',
        title: 'First stop',
        subtitle: 'Historic district',
        entityName: 'Eastern State Penitentiary',
        what3wordsAddress: 'stone.arches.history',
        tour: {
          address: '2027 Fairmount Avenue, Philadelphia',
          guideScript: 'A landmark known for its radial prison design.',
        },
      }],
    });
    component.mobileDiscoverBoards.set([parsedBoard]);

    component.onDiscoverSearchInput('fairmount philadelphia');
    expect(component.mobileDiscoverFilteredBoards().map((item) => item.id)).toEqual(['tour-board']);

    component.onDiscoverSearchInput('radial prison');
    expect(component.mobileDiscoverFilteredBoards().map((item) => item.id)).toEqual(['tour-board']);

    component.onDiscoverSearchInput('pennsylvania landmarks');
    expect(component.mobileDiscoverFilteredBoards().map((item) => item.id)).toEqual(['tour-board']);
  });

  it('paginates filtered discover results and restores the full list when cleared', async () => {
    const component = createComponent('discover');
    component.mobileDiscoverBoards.set(Array.from({ length: 25 }, (_, index) => ({
      ...board(index),
      title: index < 15 ? `Garden board ${index}` : `City board ${index}`,
    })));

    component.onDiscoverSearchInput('garden');
    expect(component.mobileDiscoverPreviewBoards().length).toBe(10);

    await component.showMoreMobileDiscoverBoards();
    expect(component.mobileDiscoverPreviewBoards().length).toBe(15);

    component.clearDiscoverSearch();
    expect(component.mobileDiscoverFilteredBoards().length).toBe(25);
    expect(component.mobileDiscoverPreviewBoards().length).toBe(10);
  });

  it('automatically reveals the next discover batch when its sentinel enters view', async () => {
    const component = createComponent('discover');
    component.mobileDiscoverBoards.set(Array.from({ length: 25 }, (_, index) => board(index)));

    await component.onDiscoverLoadSentinelIntersection(false);
    expect(component.mobileDiscoverPreviewBoards().length).toBe(10);

    await component.onDiscoverLoadSentinelIntersection(true);
    expect(component.mobileDiscoverPreviewBoards().length).toBe(20);
  });

  it('only auto-loads on Discover when more boards are available and no request is active', () => {
    expect(shouldAutoLoadDiscoverBoards({
      isDiscoverRoute: true,
      isIntersecting: true,
      hasMore: true,
      loading: false,
    })).toBeTrue();
    expect(shouldAutoLoadDiscoverBoards({
      isDiscoverRoute: false,
      isIntersecting: true,
      hasMore: true,
      loading: false,
    })).toBeFalse();
    expect(shouldAutoLoadDiscoverBoards({
      isDiscoverRoute: true,
      isIntersecting: true,
      hasMore: true,
      loading: true,
    })).toBeFalse();
    expect(shouldAutoLoadDiscoverBoards({
      isDiscoverRoute: false,
      isPropertiesRoute: true,
      isIntersecting: true,
      hasMore: true,
      loading: false,
    })).toBeTrue();
  });

  it('reveals public directory pages 10 at a time when the landing sentinel enters view', async () => {
    const component = createComponent();
    component.liveWikis.set(Array.from({ length: 25 }, (_, index) => ({
      title: `LivingWiki: City ${index}`,
      subtitle: 'Cities & Regions',
      description: `City ${index}`,
      category: 'Cities & Regions',
      status: 'live',
      population: 25 - index,
    } as any)));

    expect(component.visibleWikis().length).toBe(10);
    await component.onPublicWikiLoadSentinelIntersection(false);
    expect(component.visibleWikis().length).toBe(10);
    await component.onPublicWikiLoadSentinelIntersection(true);
    expect(component.visibleWikis().length).toBe(20);
  });

  it('only auto-loads the public directory when more results are available and no reveal is active', () => {
    expect(shouldAutoLoadPublicWikis({ isIntersecting: true, hasMore: true, loading: false })).toBeTrue();
    expect(shouldAutoLoadPublicWikis({ isIntersecting: false, hasMore: true, loading: false })).toBeFalse();
    expect(shouldAutoLoadPublicWikis({ isIntersecting: true, hasMore: false, loading: false })).toBeFalse();
    expect(shouldAutoLoadPublicWikis({ isIntersecting: true, hasMore: true, loading: true })).toBeFalse();
  });

  it('ranks discover boards by newest creation date with deterministic ties', () => {
    const boards = [
      { id: 'older', title: 'Older', createdAt: '2026-01-01T00:00:00.000Z' },
      { id: 'newer-b', title: 'Bravo', createdAt: '2026-03-01T00:00:00.000Z' },
      { id: 'newer-a', title: 'Alpha', createdAt: '2026-03-01T00:00:00.000Z' },
      { id: 'undated', title: 'Undated', createdAt: '' },
    ];

    expect(sortDiscoverBoardsNewestFirst(boards).map((item) => item.id)).toEqual([
      'newer-a',
      'newer-b',
      'older',
      'undated',
    ]);
  });

  it('falls back on the first page while the newest-first Firestore index is unavailable', () => {
    expect(shouldFallbackDiscoverNewestFirstQuery({ code: 'failed-precondition' }, true)).toBeTrue();
    expect(shouldFallbackDiscoverNewestFirstQuery({ code: 'firestore/failed-precondition' }, true)).toBeTrue();
    expect(shouldFallbackDiscoverNewestFirstQuery({ code: 'permission-denied' }, true)).toBeFalse();
    expect(shouldFallbackDiscoverNewestFirstQuery({ code: 'failed-precondition' }, false)).toBeFalse();
  });

  it('appends later discover pages without moving cards that are already visible', () => {
    const existing = [
      { id: 'first', title: 'First', createdAt: '2026-03-03T00:00:00.000Z', version: 1 },
      { id: 'second', title: 'Second', createdAt: '2026-03-02T00:00:00.000Z', version: 1 },
    ];
    const incoming = [
      { id: 'fourth', title: 'Fourth', createdAt: '2026-02-28T00:00:00.000Z', version: 1 },
      { id: 'second', title: 'Second updated', createdAt: '2026-03-02T00:00:00.000Z', version: 2 },
      { id: 'third', title: 'Third', createdAt: '2026-03-01T00:00:00.000Z', version: 1 },
    ];

    const merged = appendDiscoverBoardPage(existing, incoming);

    expect(merged.map((item) => item.id)).toEqual(['first', 'second', 'third', 'fourth']);
    expect(merged[1].version).toBe(2);
  });

  it('switches the home directory between cities and universities', () => {
    const component = createComponent();
    component.liveWikis.set([
      {
        title: 'LivingWiki: Philadelphia',
        subtitle: 'Philadelphia',
        description: 'A city wiki',
        category: 'Cities & Regions',
        status: 'live',
        link: '/chat/philly',
      } as any,
      {
        title: 'LivingWiki: University of Pennsylvania',
        subtitle: 'University of Pennsylvania',
        description: 'A university wiki',
        category: 'Universities',
        status: 'live',
        link: '/chat/university-of-pennsylvania',
        universityCity: 'Philadelphia',
        universityState: 'Pennsylvania',
        cohortRank: 1,
      } as any,
    ]);

    expect(component.mobileFeaturedWikis().map((wiki) => wiki.title)).toEqual(['LivingWiki: Philadelphia']);
    expect(component.mobileDirectorySearchPlaceholder()).toContain('cities');

    component.setHomeDirectoryCategory('Universities');

    expect(component.mobileFeaturedWikis().map((wiki) => wiki.title)).toEqual(['LivingWiki: University of Pennsylvania']);
    expect(component.mobileDirectorySearchPlaceholder()).toContain('universities');
  });

  it('filters universities by campus city or state', () => {
    const component = createComponent();
    component.liveWikis.set([
      {
        title: 'LivingWiki: University of Pennsylvania',
        subtitle: 'University of Pennsylvania',
        description: 'A university wiki',
        category: 'Universities',
        status: 'live',
        link: '/chat/university-of-pennsylvania',
        universityCity: 'Philadelphia',
        universityState: 'Pennsylvania',
      } as any,
      {
        title: 'LivingWiki: Northwestern University',
        subtitle: 'Northwestern University',
        description: 'A university wiki',
        category: 'Universities',
        status: 'live',
        link: '/chat/northwestern-university',
        universityCity: 'Evanston',
        universityState: 'Illinois',
      } as any,
    ]);
    component.setHomeDirectoryCategory('Universities');
    component.onSearchInput('Philadelphia');

    expect(component.mobileDirectoryWikis().map((wiki) => wiki.title)).toEqual(['LivingWiki: University of Pennsylvania']);
  });

  it('keeps university empty until the user selects one', () => {
    const component = createComponent();
    component.setHomeDirectoryCategory('Universities');

    expect(component.mobileSelectedUniversity()).toBeNull();
    expect(component.mobileDirectoryPreferenceName()).toBe('Choose a university');
  });

  for (const path of ['', 'public-wikis'] as const) {
    it(`uses the public landing page at /${path}`, () => {
      expect(routes.find(route => route.path === path)?.component).toBe(PublicWikisComponent);
      expect(createComponent(path).isFrontPage).toBeTrue();
    });
  }

  it('finds campuses from the public city view without changing home preferences', () => {
    const component = createComponent('public-wikis');
    component.liveWikis.set([
      {
        title: 'Drexel University', subtitle: 'Pennsylvania', description: '', category: 'Universities',
        status: 'live', slug: 'drexel', link: '/chat/drexel', universityCity: 'Philadelphia',
      },
    ]);
    component.onSearchInput('Drexel');
    expect(component.welcomeSuggestions().map(wiki => wiki.slug)).toEqual(['drexel']);
    expect(component.activeCategory()).toBe('Cities');
    component.submitWelcomeSearch(document.createElement('input'));
    expect(component.activeCategory()).toBe('Universities');
    expect(component.filteredWikis().length).toBe(1);
    expect(component.mobileSelectedUniversitySlug()).toBeNull();
  });

  it('supports keyboard exploration and dismissal on the public landing page', () => {
    const component = createComponent('');
    component.liveWikis.set([
      {
        title: 'Tokyo', subtitle: 'Japan', description: '', category: 'Cities & Regions',
        status: 'live', slug: 'tokyo', link: '/chat/tokyo', heroUrl: '/tokyo.webp',
      },
    ]);
    const input = document.createElement('input');
    component.openWelcomeSearch();
    component.welcomeKey(new KeyboardEvent('keydown', {key: 'ArrowDown'}), input);
    expect(component.welcomeIndex()).toBe(0);
    component.welcomeKey(new KeyboardEvent('keydown', {key: 'Escape'}), input);
    expect(component.directoryAutocompleteOpen()).toBeFalse();
    expect(component.welcomeIndex()).toBe(-1);
  });

  it('returns only the two best city suggestions and supports acronym matches', () => {
    const component = createComponent();
    component.liveWikis.set([
      {
        title: 'LivingWiki: Philadelphia', subtitle: 'Philadelphia', description: '', category: 'Cities & Regions',
        status: 'live', link: '/chat/philly', slug: 'philly', countryLabel: 'United States',
      } as any,
      {
        title: 'LivingWiki: Phoenix', subtitle: 'Phoenix', description: '', category: 'Cities & Regions',
        status: 'live', link: '/chat/phoenix', slug: 'phoenix', countryLabel: 'United States',
      } as any,
      {
        title: 'LivingWiki: Phnom Penh', subtitle: 'Phnom Penh', description: '', category: 'Cities & Regions',
        status: 'live', link: '/chat/phnom-penh', slug: 'phnom-penh', countryLabel: 'Cambodia',
      } as any,
    ]);
    component.onSearchInput('Ph');

    expect(component.directorySuggestions().length).toBe(2);
    expect(component.directorySuggestions()[0].slug).toBe('philly');
  });

  it('selects and clears a university preference independently from the city', async () => {
    const component = createComponent();
    const university = {
      title: 'LivingWiki: Massachusetts Institute of Technology',
      subtitle: 'Massachusetts Institute of Technology',
      description: '',
      category: 'Universities',
      status: 'live',
      link: '/chat/mit',
      slug: 'massachusetts-institute-of-technology',
      universityCity: 'Cambridge',
      universityState: 'Massachusetts',
    } as any;
    component.liveWikis.set([university]);
    component.setHomeDirectoryCategory('Universities');
    component.onSearchInput('MIT');

    expect(component.directorySuggestions()[0]).toBe(university);
    await component.selectHomeDirectoryPreference(university);
    expect(component.mobileSelectedUniversitySlug()).toBe('massachusetts-institute-of-technology');
    expect(component.mobileSelectedCitySlug()).toBe('philly');

    await component.clearHomeDirectoryPreference();
    expect(component.mobileSelectedUniversitySlug()).toBeNull();
    expect(component.mobileSelectedCitySlug()).toBe('philly');
  });

  it('does not save a displayed fallback city when only the university changes', async () => {
    const component = createComponent();
    (component as any).isBrowser = true;
    const auth = TestBed.inject(AuthService);
    const save = spyOn(auth, 'updateHomePreferences').and.resolveTo();
    component.setHomeDirectoryCategory('Universities');
    await component.selectHomeDirectoryPreference({ slug: 'mit' } as any);
    expect(save).toHaveBeenCalledOnceWith({ preferredCitySlug: null, preferredUniversitySlug: 'mit' });
  });

  it('shows failed city saves and lets the user retry without falsely updating the account', async () => {
    const component = createComponent();
    (component as any).isBrowser = true;
    const auth = TestBed.inject(AuthService);
    const save = spyOn(auth, 'updateHomePreferences').and.rejectWith(new Error('Offline'));
    await component.selectHomeDirectoryPreference({ slug: 'boston' } as any);
    expect(component.homePreferenceError()).toContain('last saved city');
    expect(component.isSavingHomePreference()).toBeFalse();
    save.and.resolveTo();
    await component.retryHomePreferenceSave();
    expect(save).toHaveBeenCalledWith({ preferredCitySlug: 'boston', preferredUniversitySlug: null });
    expect(component.homePreferenceError()).toBeNull();
  });

  it('serializes rapid city changes so the latest selection is saved last', async () => {
    const component = createComponent();
    (component as any).isBrowser = true;
    const auth = TestBed.inject(AuthService);
    let finish!: () => void;
    const save = spyOn(auth, 'updateHomePreferences').and.returnValues(new Promise<void>(resolve => finish = resolve), Promise.resolve());
    const first = component.selectHomeDirectoryPreference({ slug: 'boston' } as any);
    await Promise.resolve();
    const second = component.selectHomeDirectoryPreference({ slug: 'chicago' } as any);
    expect(save).toHaveBeenCalledTimes(1);
    finish(); await Promise.all([first, second]);
    expect(save.calls.mostRecent().args[0].preferredCitySlug).toBe('chicago');
    expect(component.isSavingHomePreference()).toBeFalse();
  });
});
