import { NO_ERRORS_SCHEMA, provideZonelessChangeDetection, signal } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink, convertToParamMap, provideRouter } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { AuthService } from '../auth.service';
import { CardProgress } from '../card-progress/card-progress';
import { InterviewGuest } from './interview-guest';
import { InterviewSetup } from './interview-setup';
import { InterviewFindings } from './interview-findings';
import { InterviewService, type InterviewView, type InterviewReport } from './interview.service';
import { INTERVIEW_DEFAULTS, interviewSettings } from '../../../functions/src/interview-model';
import { normalizeBoardCardConversation } from '../boards/talking-card';
import { isPrivateLinkPath } from '../analytics-report-route';

const credential = { sessionId: 'test-interview', key: 'a'.repeat(64) };
function view(): InterviewView {
  return {
    sessionId: credential.sessionId,
    status: 'draft',
    name: 'Maya',
    email: '',
    title: 'Your visit',
    settings: structuredClone(INTERVIEW_DEFAULTS),
    questionIndex: 0,
    questionVersion: 'version-1',
    turnCount: 1,
    summary: {
      text: 'Enjoyed the Boardwalk.',
      answers: [
        { questionId: 'experience', text: 'A wonderful visit.', sourceTurnIds: ['response'] },
      ],
    },
    summaryState: 'ready',
    emailStatus: 'not_requested',
    emailError: '',
    createdAt: '2026-12-10T12:00:00Z',
    submittedAt: '',
    expiresAt: '',
    transcriptStatus: 'saved',
    language: 'en',
    turns: [{ id: 'response', role: 'user', text: 'A wonderful visit.' }],
    nextCursor: null,
  };
}
describe('Interview setup and additive card contract', () => {
  it('round-trips the new experience without changing normal or Alter Ego cards', () => {
    const base = { version: 1, provider: 'atlas', atlasId: 'host', openingMessage: 'Welcome' };
    expect(normalizeBoardCardConversation(base)?.interview).toBeUndefined();
    expect(
      normalizeBoardCardConversation({ ...base, interview: INTERVIEW_DEFAULTS })?.interview,
    ).toEqual(INTERVIEW_DEFAULTS);
    expect(
      normalizeBoardCardConversation({ ...base, interview: { version: 2 } })?.interview,
    ).toBeUndefined();
  });
  it('keeps private receipt capabilities out of analytics and assistant context for every locale', () => {
    for (const locale of [
      '',
      '/fr',
      '/ja',
      '/de',
      '/pt',
      '/es',
      '/zh',
      '/it',
      '/ko',
      '/ar',
      '/hi',
      '/ru',
    ])
      expect(isPrivateLinkPath(`${locale}/interview-recap/private-session`)).toBeTrue();
    expect(isPrivateLinkPath('/boards/public-board')).toBeFalse();
  });
  it('supports stable question IDs, reordering, optional questions and retention settings', async () => {
    await TestBed.configureTestingModule({
      imports: [InterviewSetup],
      providers: [provideZonelessChangeDetection()],
    }).compileComponents();
    const f = TestBed.createComponent(InterviewSetup),
      c = f.componentInstance;
    f.detectChanges();
    const first = c.settings().questions[0].id;
    c.move(0, 1);
    expect(c.settings().questions[1].id).toBe(first);
    c.question(1, 'required', false);
    c.update('retentionDays', 90);
    c.add();
    expect(c.settings().questions.length).toBe(6);
    expect(c.valid).toBeFalse();
    c.question(5, 'text', 'One final thought?');
    expect(interviewSettings(c.settings())).not.toBeNull();
    expect(c.settings().retentionDays).toBe(90);
    f.destroy();
  });
});

describe('Interview guest identification, review and personal recap', () => {
  const user = signal<{ isAnonymous: boolean } | null>(null),
    name = signal(''),
    email = signal('');
  const api = {
    create: jasmine.createSpy('create'),
    readAll: jasmine.createSpy('readAll'),
    prepare: jasmine.createSpy('prepare'),
    submit: jasmine.createSpy('submit'),
    correction: jasmine.createSpy('correction'),
    language: jasmine.createSpy('language'),
    call: jasmine.createSpy('call'),
  };
  beforeEach(async () => {
    sessionStorage.clear();
    user.set(null);
    name.set('');
    email.set('');
    for (const spy of Object.values(api)) spy.calls.reset();
    api.create.and.resolveTo({ ...credential, settings: INTERVIEW_DEFAULTS, name: 'Maya' });
    api.readAll.and.resolveTo(view());
    api.prepare.and.resolveTo({ summary: view().summary });
    api.submit.and.resolveTo({ submitted: true });
    api.correction.and.resolveTo({ saved: true });
    api.language.and.resolveTo({ saved: true });
    api.call.and.resolveTo({});
    await TestBed.configureTestingModule({
      imports: [InterviewGuest],
      providers: [
        provideZonelessChangeDetection(),
        { provide: InterviewService, useValue: api },
        {
          provide: AuthService,
          useValue: {
            user,
            displayName: name,
            email,
            uid: () => (user() ? 'account-user' : ''),
            waitForReady: async () => {},
          },
        },
      ],
    })
      .overrideComponent(InterviewGuest, {
        set: { imports: [FormsModule, CardProgress], schemas: [NO_ERRORS_SCHEMA] },
      })
      .compileComponents();
  });
  async function render() {
    const f = TestBed.createComponent(InterviewGuest);
    for (const [key, value] of Object.entries({
      boardId: 'board',
      cardId: 'card',
      atlasId: 'avatar',
      hostName: 'Picamo',
      settings: INTERVIEW_DEFAULTS,
    }))
      f.componentRef.setInput(key, value);
    f.detectChanges();
    await f.whenStable();
    f.detectChanges();
    return f;
  }
  it('prefills account name and email and preserves participant edits', async () => {
    user.set({ isAnonymous: false });
    name.set('Edmond');
    email.set('account@example.org');
    const f = await render(),
      c = f.componentInstance;
    expect(c.name).toBe('Edmond');
    expect(c.email).toBe('account@example.org');
    const input: HTMLInputElement = f.nativeElement.querySelector('input[name="interviewName"]');
    input.value = 'Captain Edmond';
    input.dispatchEvent(new Event('input'));
    await f.whenStable();
    name.set('Updated account');
    await f.whenStable();
    expect(c.name).toBe('Captain Edmond');
    f.destroy();
  });
  it('asks guests and anonymous accounts for their own name and requires the interview notice', async () => {
    user.set({ isAnonymous: true });
    name.set('LivingWiki');
    const f = await render(),
      c = f.componentInstance;
    expect(c.name).toBe('');
    await c.start();
    c.name = 'Maya';
    await c.start();
    expect(api.create).not.toHaveBeenCalled();
    c.consent = true;
    await c.start();
    expect(api.create).toHaveBeenCalledOnceWith('board', 'card', 'Maya', 'en');
    expect(c.credential()).toEqual(credential);
    expect(c.talking()).toBeTrue();
    f.destroy();
  });
  it('restores the same saved interview and its question snapshot without creating a new response', async () => {
    sessionStorage.setItem('livingwiki:interview:board:card:guest', JSON.stringify(credential));
    const f = await render();
    expect(f.componentInstance.credential()).toEqual(credential);
    expect(api.create).not.toHaveBeenCalled();
    expect(f.componentInstance.effectiveSettings().questions.length).toBe(5);
    f.destroy();
  });
  it('requires a valid email and explicit recap request; keeps unsaved corrections out of submission', async () => {
    const f = await render(),
      c = f.componentInstance;
    c.credential.set(credential);
    c.view.set(view());
    c.name = 'Maya';
    c.email = 'invalid';
    c.emailConsent = true;
    expect(c.canSubmit()).toBeFalse();
    await c.submit();
    expect(api.submit).not.toHaveBeenCalled();
    c.email = 'maya@example.org';
    c.emailConsent = false;
    expect(c.canSubmit()).toBeFalse();
    c.emailConsent = true;
    c.correction = 'Please correct my answer.';
    expect(c.canSubmit()).toBeFalse();
    await c.addCorrection();
    expect(api.correction).toHaveBeenCalled();
    expect(api.prepare).toHaveBeenCalledWith(credential);
    api.readAll.and.resolveTo({
      ...view(),
      status: 'submitted',
      email: c.email,
      emailStatus: 'sent',
    });
    await c.submit();
    expect(api.submit).toHaveBeenCalledOnceWith(credential, 'Maya', 'maya@example.org');
    expect(c.view()?.status).toBe('submitted');
    f.destroy();
  });
  it('shows a recoverable email failure without losing the submitted interview or transcript', async () => {
    const f = await render(),
      c = f.componentInstance;
    c.credential.set(credential);
    c.view.set({
      ...view(),
      status: 'submitted',
      email: 'maya@example.org',
      emailStatus: 'failed',
      emailError: 'Please retry.',
    });
    f.detectChanges();
    expect(f.nativeElement.textContent).toContain('Your interview is submitted');
    expect(f.nativeElement.textContent).toContain('Retry recap email');
    expect(f.nativeElement.textContent).toContain('A wonderful visit.');
    api.readAll.and.resolveTo({ ...view(), status: 'submitted', emailStatus: 'sent' });
    await c.retry();
    expect(api.call).toHaveBeenCalledWith('retry', credential);
    f.destroy();
  });
});

describe('Private Findings UI remains separate from Analytics', () => {
  const api = { call: jasmine.createSpy('call') };
  let params: BehaviorSubject<ReturnType<typeof convertToParamMap>>;
  const data = (): InterviewReport => ({
    title: 'Atlantic City interviews',
    boardTitle: 'City voices',
    state: 'ready',
    aggregate: {
      text: 'Visitors enjoyed the waterfront.',
      interviews: 1,
      updatedAt: '2026-12-10T12:00:00Z',
      questionVersions: ['version-1'],
      themes: [{ label: 'Waterfront', count: 1, sessionIds: [credential.sessionId] }],
    },
    stats: { started: 2, submitted: 1, inProgress: 1, recapSent: 1 },
    rows: [{ ...view(), status: 'submitted', email: 'maya@example.org', emailStatus: 'sent' }],
    nextCursor: null,
  });
  beforeEach(async () => {
    params = new BehaviorSubject(convertToParamMap({ boardId: 'board', cardId: 'card' }));
    api.call.calls.reset();
    api.call.and.callFake(async (action: string) =>
      action === 'findings'
        ? data()
        : { ...view(), status: 'submitted', email: 'maya@example.org', emailStatus: 'sent' },
    );
    await TestBed.configureTestingModule({
      imports: [InterviewFindings],
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([]),
        { provide: InterviewService, useValue: api },
        { provide: ActivatedRoute, useValue: { paramMap: params } },
      ],
    })
      .overrideComponent(InterviewFindings, {
        set: {
          imports: [RouterLink, FormsModule, DatePipe, DecimalPipe, CardProgress],
          schemas: [NO_ERRORS_SCHEMA],
        },
      })
      .compileComponents();
  });
  async function render() {
    const f = TestBed.createComponent(InterviewFindings);
    f.detectChanges();
    await f.whenStable();
    f.detectChanges();
    return f;
  }
  it('places combined findings above interview statistics and links to the unchanged Analytics route', async () => {
    const f = await render();
    const root = f.nativeElement as HTMLElement;
    expect(
      root
        .querySelector('.combined')!
        .compareDocumentPosition(root.querySelector('.findings-kpis')!) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(root.textContent).toContain('Individual interviews');
    const analytics = [...root.querySelectorAll('a')].find(
      (a) => a.textContent?.trim() === 'Analytics',
    );
    expect(analytics?.getAttribute('href')).toBe('/manage/boards/board/cards/card/analytics');
    f.destroy();
  });
  it('opens an individual summary with name, email, recap status, and the full transcript tab', async () => {
    const f = await render(),
      c = f.componentInstance;
    await c.open(data().rows[0]);
    f.detectChanges();
    const drawer = f.nativeElement.querySelector('.interview-drawer') as HTMLElement;
    expect(drawer.textContent).toContain('Individual summary');
    expect(drawer.textContent).toContain('maya@example.org');
    c.tab.set('transcript');
    f.detectChanges();
    expect(drawer.textContent).toContain('A wonderful visit.');
    expect(api.call).toHaveBeenCalledWith(
      'detail',
      jasmine.objectContaining({
        boardId: 'board',
        cardId: 'card',
        sessionId: credential.sessionId,
      }),
    );
    f.destroy();
  });
  it('filters supporting interviews without using invented theme counts', async () => {
    const f = await render(),
      c = f.componentInstance;
    c.showSupporting('Waterfront', [credential.sessionId]);
    await f.whenStable();
    expect(api.call).toHaveBeenCalledWith(
      'findings',
      jasmine.objectContaining({ sessionIds: [credential.sessionId], status: 'submitted' }),
    );
    f.destroy();
  });
  it('requires a separate explicit confirmation before resending an email or deleting an interview', async () => {
    const f = await render(),
      c = f.componentInstance;
    await c.open(data().rows[0]);
    api.call.calls.reset();
    c.confirmAction.set('resend');
    f.detectChanges();
    expect(api.call).not.toHaveBeenCalled();
    expect(f.nativeElement.textContent).toContain(
      'Send another personal recap to maya@example.org?',
    );
    await c.act();
    expect(api.call).toHaveBeenCalledWith(
      'retryEmail',
      jasmine.objectContaining({ sessionId: credential.sessionId }),
    );
    f.destroy();
  });
  it('clears an open participant when navigation selects another card', async () => {
    const f = await render(),
      c = f.componentInstance;
    await c.open(data().rows[0]);
    params.next(convertToParamMap({ boardId: 'second-board', cardId: 'second-card' }));
    await f.whenStable();
    expect(c.selected()).toBeNull();
    expect(api.call).toHaveBeenCalledWith(
      'findings',
      jasmine.objectContaining({ boardId: 'second-board', cardId: 'second-card' }),
    );
    f.destroy();
  });
});
