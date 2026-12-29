import { Component, input, provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter, Router } from '@angular/router';
import type { AnswerCardItem, MappableLocation } from '../atlas.models';
import { AnswerCardService } from '../answer-card.service';
import { AnswerQuizService } from '../answer-quiz.service';
import { AuthService } from '../auth.service';
import { AtlasService } from '../atlas.service';
import { DocumentsService } from '../documents.service';
import { ChatLocationMapComponent } from '../chat-location-map/chat-location-map';
import { AnswerCardComponent } from './answer-card';

@Component({ selector: 'app-chat-location-map', template: '' })
class MapFixture {
  readonly locations = input<MappableLocation[]>([]);
}
const card: AnswerCardItem = {
  id: 'recap-example-123',
  atlasId: 'atlas',
  atlasName: 'Benjamin Franklin',
  question: 'Could I speak with Franklin?',
  title: 'Practical science and lightning experiments',
  subtitle: 'The curiosity behind useful inventions.',
  answerPreview: 'Franklin studied electricity.\n\nHe sought useful applications.',
  keyFacts: ['Lightning is an electrical phenomenon.', 'Lightning rods protect buildings.'],
  didYouKnow: ['He also studied ocean currents.'],
  mappableLocations: [],
  likeCount: 2,
  sourceThreadId: null,
  sourceAnswerMode: 'wiki',
  createdAt: null,
  updatedAt: null,
};

describe('Universal answer recaps', () => {
  let api: any;
  let quiz: any;
  let saveRecap: jasmine.Spy;
  const followUp: AnswerCardItem = {
    ...card, question: '',
    visual: {
      art: 'business-07', headline: card.title, lead: card.subtitle, steps: [], question: '',
      takeaway: {
        title: 'Test demand',
        items: [
          {label:'Purpose', text:'Offer a fresh approach.', icon:'target'},
          {label:'People', text:'Look for stalled sales.', icon:'people'},
          {label:'Pain', text:'Investigate the old pitch.', icon:'mountain'},
          {label:'Proof', text:'Test a new approach.', icon:'flask'},
        ],
        example: {label:'Draft', text:'Help founders find new customers.'}, next:'Interview three founders.',
      },
    },
  };
  const signedIn = signal(true);
  beforeEach(async () => {
    signedIn.set(true);
    saveRecap = jasmine.createSpy('saveRecap').and.resolveTo();
    api = {
      getAnswerCard: jasmine.createSpy('get').and.resolveTo({ ...card }),
      likeAnswerCard: jasmine.createSpy('like').and.resolveTo({ liked: true, likeCount: 3 }),
    };
    quiz = {
      createQuizFromAnswerCard: jasmine.createSpy('quiz').and.resolveTo({ id: 'quiz-fixture' }),
    };
    await TestBed.configureTestingModule({
      imports: [AnswerCardComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([]),
        {
          provide: ActivatedRoute,
          useValue: { snapshot: { paramMap: convertToParamMap({ cardId: card.id }) } },
        },
        { provide: AnswerCardService, useValue: api },
        { provide: AnswerQuizService, useValue: quiz },
        { provide: AuthService, useValue: { isAuthenticated: signedIn } },
        { provide: DocumentsService, useValue: { saveRecap } },
        { provide: AtlasService, useValue: {
          isLoading: signal(false), isAtlasOwner: (wiki: any) => wiki.id === 'mine',
          atlases: signal([{id:'mine', name:'Ideas', is_public:true},{id:'other', name:'Shared Wiki'}]),
        } },
      ],
    })
      .overrideComponent(AnswerCardComponent, {
        remove: { imports: [ChatLocationMapComponent] },
        add: { imports: [MapFixture] },
      })
      .compileComponents();
  });
  async function render(value: AnswerCardItem = card) {
    api.getAnswerCard.and.resolveTo({ ...value });
    const f = TestBed.createComponent(AnswerCardComponent);
    f.detectChanges();
    await f.whenStable();
    f.detectChanges();
    return f;
  }
  it('copies all four items and the draft, and only uploads after an owned Wiki is confirmed', async () => {
    const f = await render(followUp);
    const c = f.componentInstance;
    const el = f.nativeElement as HTMLElement;
    expect(el.querySelectorAll('.recap-framework li').length).toBe(4);
    const copy = spyOn<any>(c, 'copyShareText').and.resolveTo(true);
    await c.copyTakeaway();
    expect(copy).toHaveBeenCalledWith(c.takeaway());
    expect(c.takeaway()).toContain('4. Proof');
    expect(c.takeaway()).toContain('Help founders find new customers.');
    expect(c.takeaway()).toContain('Interview three founders.');
    expect(c.takeaway()).not.toContain('resume=');
    await c.chooseWiki();
    f.detectChanges();
    const select = el.querySelector('select')!;
    expect(select.options.length).toBe(2);
    expect(select.textContent).toContain('Ideas · Public');
    expect(el.textContent).not.toContain('Shared Wiki');
    const confirm = el.querySelector<HTMLButtonElement>('.confirm')!;
    expect(confirm.disabled).toBeTrue();
    select.value = 'mine';
    select.dispatchEvent(new Event('change'));
    f.detectChanges();
    expect(saveRecap).not.toHaveBeenCalled();
    saveRecap.and.rejectWith(new Error('retry'));
    confirm.click();
    await f.whenStable();
    f.detectChanges();
    expect(el.querySelector('[role=alert]')?.textContent).toContain('Try again');
    saveRecap.and.resolveTo();
    confirm.click();
    confirm.click();
    await f.whenStable();
    f.detectChanges();
    expect(saveRecap.calls.count()).toBe(2);
    expect(saveRecap).toHaveBeenCalledWith('mine', card.id, c.takeaway());
    expect(el.textContent).toContain('Takeaway saved to Ideas');
    f.destroy();
  });

  it('returns guests to the save picker after sign-in and never appends a board to shared URLs', async () => {
    signedIn.set(false);
    Object.assign(TestBed.inject(ActivatedRoute).snapshot, {fragment:'resume=/boards/group?card=guide'});
    const f = await render(followUp);
    const navigate = spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
    await f.componentInstance.chooseWiki();
    const redirectTo = navigate.calls.mostRecent().args[1]?.queryParams?.['redirectTo'];
    expect(redirectTo).toContain('/answer-card/' + card.id + '?save=takeaway');
    expect(decodeURIComponent(redirectTo)).toContain('#resume=/boards/group?card=guide');
    expect(f.componentInstance.shareUrl()).not.toContain('group');
    expect(saveRecap).not.toHaveBeenCalled();
    f.destroy();
  });

  it('checks ownership again before uploading a plain text source to the chosen Wiki', async () => {
    const uploadSingleFile = jasmine.createSpy('uploadSingleFile').and.resolveTo();
    const documents: DocumentsService = Object.assign(Object.create(DocumentsService.prototype), {
      storage: {}, functions: {}, uploadSingleFile,
      atlasService: {
        atlases: () => [{ id: 'mine' }, { id: 'other' }],
        isAtlasOwner: (wiki?: { id: string }) => wiki?.id === 'mine',
      },
    });
    const text = 'A draft\n\nInterview three founders. 明日';
    await expectAsync(documents.saveRecap('other', card.id, text)).toBeRejected();
    await expectAsync(documents.saveRecap('removed', card.id, text)).toBeRejected();
    await expectAsync(documents.saveRecap('mine', card.id, '   ')).toBeRejected();
    expect(uploadSingleFile).not.toHaveBeenCalled();
    await documents.saveRecap('mine', '../a?b', text);
    expect(uploadSingleFile).toHaveBeenCalledOnceWith(jasmine.any(File), 'mine');
    const file = uploadSingleFile.calls.mostRecent().args[0] as File;
    expect(file.type).toBe('text/plain');
    expect(file.name).toBe('LivingWiki-recap-ab.txt');
    expect(await file.text()).toBe(text);
  });

  it('uses the actual subject and readable saved content without a city-specific identity', async () => {
    const f = await render();
    const el: HTMLElement = f.nativeElement;
    expect(el.querySelector('h1')?.textContent).toBe(card.title);
    expect(el.textContent).toContain('Benjamin Franklin');
    expect(el.textContent).not.toMatch(/Philly|PHL|215/);
    expect(el.querySelectorAll('.recap-prose p').length).toBe(2);
    expect(el.querySelector('details')?.open).toBeFalse();
    expect(el.querySelector('blockquote')?.textContent).toBe(card.question);
    f.destroy();
  });
  it('keeps the email return route out of shared links and falls back when custom artwork fails', async () => {
    const route = TestBed.inject(ActivatedRoute);
    Object.assign(route.snapshot, { fragment: 'resume=/boards/my-reading?card=emerson' });
    const f = await render({
      ...card,
      question: '',
      visual: {
        headline: card.title,
        lead: card.subtitle,
        art: 'literature-01',
        steps: [],
        variant: 'dedca41a-e530-4ef9-aa62-c7b8d21f0a20',
        question: 'What changed your mind?',
      },
    });
    const el = f.nativeElement as HTMLElement;
    expect(el.querySelector('.recap-reflection p')?.textContent).toContain('What changed');
    expect(el.querySelector('.recap-reflection a')?.getAttribute('href')).toBe(
      '/boards/my-reading?card=emerson',
    );
    expect(f.componentInstance.shareUrl()).not.toContain('my-reading');
    const image = el.querySelector('app-recap-landscape img')!;
    image.dispatchEvent(new Event('error'));
    f.detectChanges();
    expect(el.querySelector('app-recap-landscape img')?.getAttribute('src')).toBe(
      '/assets/recaps/v1/literature-01.jpg',
    );
    f.destroy();
  });

  it('handles missing subject and empty optional sections without invented facts or numbered gaps', async () => {
    const f = await render({
      ...card,
      atlasName: null,
      keyFacts: [],
      didYouKnow: [],
      mappableLocations: [],
      question: '',
      answerPreview: '',
    });
    expect(f.componentInstance.contextName()).toBe('LivingWiki');
    expect(f.nativeElement.querySelector('.recap-takeaways')).toBeNull();
    expect(f.nativeElement.querySelector('.recap-details')).toBeNull();
    expect(f.nativeElement.querySelector('details')).toBeNull();
    expect(f.nativeElement.textContent).not.toContain('Philly');
    f.destroy();
  });
  it('presents complete paragraphs when an older recap preview ends mid-sentence', async () => {
    const f = await render({
      ...card,
      answerPreview: 'A complete conversation summary.\n\n' + 'unfinished '.repeat(90),
    });
    expect(f.componentInstance.answerParagraphs()).toEqual(['A complete conversation summary.']);
    f.destroy();
  });
  it('preserves real city context and safe map links without assigning it to unrelated cards', async () => {
    const f = await render({
      ...card,
      atlasName: 'Atlantic City, NJ',
      mappableLocations: [
        { name: 'Boardwalk', search_query: 'Atlantic City Boardwalk, NJ', address_hint: null },
      ],
    });
    const a: HTMLAnchorElement = f.nativeElement.querySelector('.answer-card-place');
    expect(a.href).toContain('query=Atlantic%20City%20Boardwalk%2C%20NJ');
    expect(a.rel).toContain('noopener');
    expect(f.nativeElement.textContent).toContain('Atlantic City, NJ');
    f.destroy();
  });
  it('escapes user content and keeps share links and refreshed story download URLs compatible', async () => {
    const f = await render({ ...card, title: '<img src=x onerror=alert(1)>' });
    expect(f.nativeElement.querySelector('h1 img')).toBeNull();
    expect(f.componentInstance.shareUrl()).toContain(`/share/answer-card/${card.id}`);
    expect(f.componentInstance.storyImageUrl()).toContain(
      `/share/answer-card/${card.id}/story.png?v=recap-v2`,
    );
    f.componentInstance.openShareModal();
    f.detectChanges();
    expect(f.nativeElement.querySelector('[role=dialog]')?.textContent).toContain(
      'Benjamin Franklin',
    );
    expect(f.nativeElement.querySelector('[role=dialog]')?.textContent).not.toContain('Philly');
    expect(f.componentInstance.shareHref('whatsapp')).toContain(
      encodeURIComponent(f.componentInstance.shareUrl()),
    );
    f.componentInstance.closeShareModal();
    f.detectChanges();
    expect(f.nativeElement.querySelector('[role=dialog]')).toBeNull();
    f.destroy();
  });
  it('preserves like and quiz behavior, including sign-in redirect', async () => {
    const f = await render();
    const c = f.componentInstance;
    const router = TestBed.inject(Router);
    const navigate = spyOn(router, 'navigate').and.resolveTo(true);
    await c.likeCard();
    expect(api.likeAnswerCard).toHaveBeenCalled();
    expect(c.card()?.likeCount).toBe(3);
    await c.createQuiz();
    expect(quiz.createQuizFromAnswerCard).toHaveBeenCalledOnceWith(card.id);
    expect(navigate).toHaveBeenCalledWith(['/quiz', 'quiz-fixture']);
    signedIn.set(false);
    await c.createQuiz();
    expect(navigate).toHaveBeenCalledWith(['/sign-in'], {
      queryParams: { redirectTo: `/answer-card/${card.id}` },
    });
    f.destroy();
  });
  it('shows pending and unavailable states clearly', async () => {
    let fail!: (error: Error) => void;
    api.getAnswerCard.and.returnValue(new Promise((_r, reject) => (fail = reject)));
    const f = TestBed.createComponent(AnswerCardComponent);
    f.detectChanges();
    expect(f.nativeElement.textContent).toContain('Opening your recap');
    fail(new Error('This recap is unavailable.'));
    await f.whenStable();
    f.detectChanges();
    expect(f.nativeElement.querySelector('[role=alert]')?.textContent).toContain(
      'This recap is unavailable.',
    );
    f.destroy();
  });
});
