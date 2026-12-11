import { NO_ERRORS_SCHEMA, provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { AuthService } from '../auth.service';
import { TalkingCardConversationComponent } from '../talking-card-conversation/talking-card-conversation';
import { MastermindWorkspace } from './mastermind-workspace';
import { MastermindService } from './mastermind.service';
import { MastermindEntry } from './mastermind-entry';
import { isPrivateLinkPath } from '../analytics-report-route';
import {
  reviewConfig,
  retrieveReviewPassages,
  type ReviewView,
} from '../../../functions/src/mastermind-model';
const credential = { sessionId: 'private-review', key: 'a'.repeat(64), version: 1 };
const experts = [
  {
    cardId: 'hill',
    atlasId: 'hill-wiki',
    name: 'Napoleon Hill',
    imageUrl: '',
    specialty: 'Purpose and planning',
  },
  {
    cardId: 'edison',
    atlasId: 'edison-wiki',
    name: 'Thomas Edison',
    imageUrl: '',
    specialty: 'Practical experimentation',
  },
];
function view(): ReviewView {
  return {
    sessionId: credential.sessionId,
    version: 1,
    boardId: 'board',
    boardTitle: 'The Mastermind',
    name: 'Maya',
    email: '',
    goal: 'Test this project',
    filename: 'Project idea',
    state: 'ready',
    error: '',
    brief: 'A practical workshop project',
    warning: '',
    hostCardId: 'hill',
    experts,
    feedback: [],
    synthesis: null,
    emailStatus: 'none',
    pendingVoices: 0,
    expiresAt: '2027-01-10T12:00:00Z',
    turns: [],
    nextCursor: null,
    readOnly: false,
  };
}
describe('Private Mastermind workspace', () => {
  const api = {
    call: jasmine.createSpy('call'),
    read: jasmine.createSpy('read'),
    feedback: jasmine.createSpy('feedback'),
    upload: jasmine.createSpy('upload'),
  };
  beforeEach(async () => {
    sessionStorage.clear();
    Object.values(api).forEach((s) => s.calls.reset());
    api.read.and.resolveTo(view());
    api.call.and.resolveTo({ ...credential, uploadUrl: '' });
    api.feedback.and.resolveTo({ feedback: { perspective: 'An independent assessment' } });
    await TestBed.configureTestingModule({
      imports: [MastermindWorkspace, MastermindEntry],
      providers: [
        provideZonelessChangeDetection(),
        { provide: MastermindService, useValue: api },
        {
          provide: AuthService,
          useValue: {
            uid: () => '',
            user: () => null,
            displayName: () => '',
            email: () => '',
            waitForReady: async () => {},
          },
        },
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({}) } } },
      ],
    })
      .overrideComponent(MastermindWorkspace, {
        remove: { imports: [TalkingCardConversationComponent] },
        add: { schemas: [NO_ERRORS_SCHEMA] },
      })
      .compileComponents();
  });
  async function fixture() {
    const f = TestBed.createComponent(MastermindWorkspace);
    f.componentRef.setInput('boardId', 'board');
    f.detectChanges();
    await f.whenStable();
    return { f, c: f.componentInstance };
  }
  it('starts collapsed and clearly separates private reviews from ordinary board conversations', async () => {
    const f = TestBed.createComponent(MastermindEntry);
    f.componentRef.setInput('boardId', 'board');
    f.detectChanges();
    expect(f.nativeElement.querySelector('[aria-expanded]').getAttribute('aria-expanded')).toBe(
      'false',
    );
    expect(f.nativeElement.querySelector('.inside')).toBeNull();
    f.componentInstance.toggle();
    f.detectChanges();
    expect(f.nativeElement.textContent).toContain('Email recap');
    f.destroy();
  });
  it('requires name, goal, source and consent, then opens the host using the shared conversation engine', async () => {
    const { f, c } = await fixture();
    expect(f.nativeElement.querySelector('button[type=submit]').disabled).toBeTrue();
    c.name = 'Maya';
    c.goal = 'Find design risks';
    c.pasted = 'A solar-powered workshop project';
    c.consent = true;
    await c.start();
    expect(api.call).toHaveBeenCalledWith(
      'create',
      jasmine.objectContaining({ consent: true, name: 'Maya', boardId: 'board' }),
    );
    expect(api.call).toHaveBeenCalledWith('ingest', credential);
    expect(api.feedback).toHaveBeenCalledWith(credential, 'hill');
    expect(c.talking()).toBeTrue();
    expect(c.advisor()?.cardId).toBe('hill');
    f.destroy();
  });
  it('preserves review credentials, version and voice mode during a peer handoff', async () => {
    const { f, c } = await fixture();
    c.credential.set(credential);
    c.view.set(view());
    await c.transfer({ cardId: 'edison', voice: true, language: 'fr' });
    expect(api.feedback).toHaveBeenCalledWith(credential, 'edison');
    expect(c.voiceArrival()).toBeTrue();
    expect(c.language()).toBe('fr');
    expect(c.credential()).toEqual(credential);
    f.destroy();
  });
  it('returns to a recoverable private panel when an advisor cannot be prepared', async () => {
    const { f, c } = await fixture();
    c.credential.set(credential);
    c.view.set(view());
    api.feedback.and.rejectWith(Error('Advisor temporarily unavailable'));
    await c.transfer({ cardId: 'edison', voice: true, language: 'en' });
    expect(c.talking()).toBeFalse();
    expect(c.error()).toContain('temporarily unavailable');
    expect(c.credential()).toEqual(credential);
    expect(c.busy()).toBeFalse();
    f.destroy();
  });
  it('renders read-only receipts without email, delete or discussion controls', async () => {
    const { f, c } = await fixture();
    c.credential.set(credential);
    c.view.set({ ...view(), readOnly: true });
    f.detectChanges();
    expect(f.nativeElement.textContent).not.toContain('Delete private review');
    expect(f.nativeElement.textContent).not.toContain('Discuss →');
    expect(f.nativeElement.querySelector('[name=recap-email]')).toBeNull();
    f.destroy();
  });
  it('keeps view links private for all supported locale routes', () => {
    for (const prefix of [
      '',
      '/fr',
      '/ja',
      '/pt',
      '/es',
      '/de',
      '/zh',
      '/it',
      '/ko',
      '/ar',
      '/hi',
      '/ru',
    ])
      expect(isPrivateLinkPath(`${prefix}/mastermind-review/private`)).toBeTrue();
    expect(isPrivateLinkPath('/my-reviews')).toBeTrue();
  });
  it('validates board configuration and retrieves relevant original passages', () => {
    expect(reviewConfig({ enabled: true, hostCardId: 'hill' })).toEqual({
      enabled: true,
      hostCardId: 'hill',
    });
    expect(reviewConfig({ enabled: true, hostCardId: '../wrong' })).toBeNull();
    expect(
      retrieveReviewPassages(
        [
          { id: 'p1', location: 'Page 1', text: 'A greeting' },
          { id: 'p2', location: 'Page 2', text: 'Prototype budget is 200 dollars' },
        ],
        'prototype budget',
        1,
      )[0].id,
    ).toBe('p2');
  });
});
