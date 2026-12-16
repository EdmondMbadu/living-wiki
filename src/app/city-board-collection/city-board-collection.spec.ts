import { PLATFORM_ID, provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter, Router } from '@angular/router';
import { of } from 'rxjs';
import { CityBoardCollectionComponent } from './city-board-collection';
import { BoardCollectionsService, type BoardCollection } from '../board-collections.service';
import { AuthService } from '../auth.service';
import { AtlasService } from '../atlas.service';
import { CityBoardListingsService, type CityBoardListing } from '../city-board-listings.service';
import { StackNarrationSessionService } from '../stack-narration-session.service';

const collection: BoardCollection = {
  id:'collection', slug:'music', customSlug:'', ownerUserId:'owner', ownerPublicSlug:'owner',
  ownerDisplayName:'Owner', ownerPhotoUrl:'', ownerProfileIcon:'', ownerProfilePictureType:null,
  visibility:'public', title:'Music', description:'Favorites', boardIds:['first','second'], createdAt:'created', updatedAt:'updated',
};
const boards = ['first','second'].map((id,index) => ({
  id,title:id,description:'',atlasId:'',icon:'music_note',tone:'teal',imageUrl:'',kind:'standard',cardCount:10,
  publisherName:'Owner',templateId:'',categoryId:'',topicIds:[],featuredRank:index,approvedAt:null,updatedAt:null,
})) as CityBoardListing[];

describe('CityBoardCollectionComponent management', () => {
  async function setup(uid='owner',admin=false) {
    const service={getPublic:jasmine.createSpy().and.resolveTo({collection,boards}),delete:jasmine.createSpy().and.resolveTo(undefined)};
    await TestBed.configureTestingModule({
      imports:[CityBoardCollectionComponent],
      providers:[provideZonelessChangeDetection(),provideRouter([]),{provide:PLATFORM_ID,useValue:'server'},
        {provide:ActivatedRoute,useValue:{paramMap:of(convertToParamMap({slug:'music',ownerKey:'owner'})),snapshot:{paramMap:convertToParamMap({slug:'music',ownerKey:'owner'}),data:{userCollection:true}}}},
        {provide:BoardCollectionsService,useValue:service},
        {provide:AuthService,useValue:{uid:signal(uid),isAdmin:()=>admin,hasActivePersonalWikiPlan:()=>false}},
        {provide:AtlasService,useValue:{}},{provide:CityBoardListingsService,useValue:{}},
        {provide:StackNarrationSessionService,useValue:{unlock:jasmine.createSpy().and.resolveTo(undefined)}},
      ],
    }).overrideComponent(CityBoardCollectionComponent,{set:{template:'',imports:[]}}).compileComponents();
    const fixture=TestBed.createComponent(CityBoardCollectionComponent);fixture.detectChanges();await fixture.whenStable();
    return {component:fixture.componentInstance,service,router:TestBed.inject(Router)};
  }

  it('shows editing only to the owner while retaining admin URL and deletion management', async () => {
    const {component}=await setup('admin',true);
    expect(component.canManageCollection()).toBeTrue();expect(component.canEditCollection()).toBeFalse();
    component.openEditor('details');expect(component.editorTab()).toBeNull();
  });
  it('keeps the saved board order in the spotlight and refreshes every view after editing', async () => {
    const {component}=await setup();expect(component.featuredBoards().map(b=>b.id)).toEqual(['first','second']);
    component.openEditor('boards');component.searchQuery.set('old search');
    component.handleCollectionSaved({collection:{...collection,title:'New title',boardIds:['second','first']},boards:[boards[1],boards[0]]});
    expect(component.featuredBoards().map(b=>b.id)).toEqual(['second','first']);
    expect(component.activeFeatured()?.id).toBe('second');expect(component.searchQuery()).toBe('');expect(component.editorTab()).toBeNull();
    expect(component.pageHeading()).toBe('New title');
  });
  it('keeps drafts open when a custom URL is saved inside the editor', async () => {
    const {component,router}=await setup();const navigate=spyOn(router,'navigate').and.resolveTo(true);
    component.openEditor('details');component.handleCustomUrlSaved({resourceType:'collection',resourceId:'collection',slug:'new-link',path:'/collections/new-link'});
    expect(component.userCollection()?.customSlug).toBe('new-link');expect(component.editorTab()).toBe('details');expect(navigate).not.toHaveBeenCalled();
  });
  it('returns to the owner profile after deleting only the collection', async () => {
    const {component,service,router}=await setup();const navigate=spyOn(router,'navigate').and.resolveTo(true);
    await component.deleteCollection();expect(service.delete).toHaveBeenCalledOnceWith(collection);expect(navigate).toHaveBeenCalledWith(['/boards/u','owner']);
  });
  it('retains the page and reports deletion failures', async () => {
    const {component,service,router}=await setup();service.delete.and.rejectWith(new Error('Denied'));const navigate=spyOn(router,'navigate');
    component.deleteOpen.set(true);await component.deleteCollection();expect(component.deleteOpen()).toBeTrue();expect(component.managementError()).toBeTruthy();expect(component.deleting()).toBeFalse();expect(navigate).not.toHaveBeenCalled();
  });
});

describe('Shared city board library', () => {
  async function setup(slug: string, university = false) {
    const params = convertToParamMap({ slug });
    const atlas = { id: 'atlas', slug, wiki_type: university ? 'university' : 'city', city_config: { enabled: !university } };
    const entries = boards.map((board, index) => ({
      ...board, title: 'Local guide ' + index, categoryId: index ? 'food' : 'places',
      imageUrl: '/photos/' + board.id,
    }));
    await TestBed.configureTestingModule({
      imports: [CityBoardCollectionComponent],
      providers: [
        provideZonelessChangeDetection(), provideRouter([]),
        { provide: PLATFORM_ID, useValue: 'server' },
        { provide: ActivatedRoute, useValue: { paramMap: of(params), snapshot: { paramMap: params, data: {} } } },
        { provide: AtlasService, useValue: { getPublicAtlasBySlug: async () => atlas, displayName: () => slug } },
        { provide: CityBoardListingsService, useValue: { list: async () => entries } },
        { provide: AuthService, useValue: { uid: signal(null) } },
        { provide: BoardCollectionsService, useValue: {} },
        { provide: StackNarrationSessionService, useValue: {} },
      ],
    }).overrideComponent(CityBoardCollectionComponent, { set: { template: '', imports: [] } }).compileComponents();
    const fixture = TestBed.createComponent(CityBoardCollectionComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    return fixture.componentInstance;
  }

  for (const slug of ['philadelphia', 'livingwiki-atlantic-city', 'another-city']) {
    it('uses the shared carousel and supplied photos for ' + slug, async () => {
      const page = await setup(slug);
      expect(page.cityLibrary()).toBeTrue();
      expect(page.activeHeroImage()).toBe('/photos/first');
      page.moveFeatured(1);
      expect(page.activeHeroImage()).toBe('/photos/second');
      page.moveFeatured(1);
      expect(page.activeHeroImage()).toBe('/photos/first');
    });
  }

  it('shortens unique picker labels while keeping full titles and descriptions searchable', async () => {
    const page = await setup('example');
    page.boards.set(page.boards().map((board, index) => ({
      ...board, title: index ? 'Markets' : 'City walks: The waterfront', description: index ? '' : 'Lighthouses',
    })));
    expect(page.featuredLabels()).toEqual(['City walks', 'Markets']);
    expect(page.activeFeatured()?.title).toBe('City walks: The waterfront');
    for (const query of ['waterfront', 'lighthouses']) {
      page.searchQuery.set(query);
      expect(page.filteredBoards().map(board => board.id)).toEqual(['first']);
    }
  });

  it('keeps subtitles that distinguish similarly named featured boards', async () => {
    const page = await setup('example');
    const titles = ['City walks: Old town', 'City walks: The waterfront'];
    page.boards.set(page.boards().map((board, index) => ({ ...board, title: titles[index] })));
    expect(page.featuredLabels()).toEqual(titles);
  });

  it('keeps the city carousel paused after the pointer leaves until play is pressed', async () => {
    const page = await setup('example');
    page.onSpotlightPointerEnter();
    page.toggleRotation();
    page.onSpotlightPointerLeave();
    expect(page.spotlightPaused()).toBeTrue();
    page.toggleRotation();
    expect(page.spotlightPaused()).toBeFalse();
  });

  it('searches within the selected city topic', async () => {
    const page = await setup('example');
    page.selectFilter('food');
    const input = document.createElement('input');
    input.value = 'guide';
    input.addEventListener('input', event => page.onSearch(event));
    input.dispatchEvent(new Event('input'));
    expect(page.filteredBoards().map(board => board.id)).toEqual(['second']);
    page.selectFilter('all');
    expect(page.filteredBoards().length).toBe(2);
  });

  it('keeps university libraries on their original layout', async () => {
    expect((await setup('campus', true)).cityLibrary()).toBeFalse();
  });
});
