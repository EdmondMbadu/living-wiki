import { Component, input, provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter, Router } from '@angular/router';
import type { AnswerCardItem, MappableLocation } from '../atlas.models';
import { AnswerCardService } from '../answer-card.service';
import { AnswerQuizService } from '../answer-quiz.service';
import { AuthService } from '../auth.service';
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
  const signedIn = signal(true);
  beforeEach(async () => {
    signedIn.set(true);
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
