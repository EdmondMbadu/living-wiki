import { configureQrLinks } from '../qr-links';
import { generateQrSvgDataUrl } from '../qr-code';
import { csvData, workbook, exportCells } from './interview-export';
import { unzipSync, strFromU8 } from 'fflate';
import type { InterviewSettings } from '../../../functions/src/interview-model';
import { NO_ERRORS_SCHEMA, provideZonelessChangeDetection, signal } from '@angular/core';
import { DatePipe, DecimalPipe, NgTemplateOutlet } from '@angular/common';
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
  it('opens and focuses an added question and marks unfinished choices in the list', async () => {
    TestBed.configureTestingModule({
      imports: [InterviewSetup],
      providers: [provideZonelessChangeDetection(), { provide: InterviewService, useValue: {} }],
    });
    const fixture = TestBed.createComponent(InterviewSetup);
    const setup = fixture.componentInstance;
    const host = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();
    expect(host.querySelector('.question-editor[open]')).toBeNull();
    host.querySelector<HTMLButtonElement>('.add-question')!.click();
    fixture.detectChanges();
    const row = host.querySelector<HTMLDetailsElement>('.question-editor[open]')!;
    expect(document.activeElement).toBe(row.querySelector('textarea'));
    const last = setup.settings().questions.length - 1;
    setup.question(last, 'text', 'Which day?');
    setup.update('mode', 'quick');
    setup.kind(last, 'single');
    fixture.detectChanges();
    expect(row.querySelector('.incomplete')).not.toBeNull();
    setup.option(last, 0, 'Tuesday');
    setup.option(last, 1, 'Wednesday');
    fixture.detectChanges();
    expect(row.querySelector('.incomplete')).toBeNull();
    expect(setup.valid).toBeTrue();
  });

  it('previews imports before applying them and keeps identity and retention settings', async () => {
    const questions = Array.from({ length: 13 }, (_, i) => ({
      id: 'new-' + i,
      kind: 'short',
      text: 'Question ' + i,
      required: false,
    }));
    const service = {
      call: jasmine.createSpy().and.resolveTo({ questions, suggestions: { title: 'A new title' } }),
    };
    await TestBed.configureTestingModule({
      imports: [InterviewSetup],
      providers: [
        provideZonelessChangeDetection(),
        { provide: InterviewService, useValue: service },
      ],
    }).compileComponents();
    const f = TestBed.createComponent(InterviewSetup),
      c = f.componentInstance;
    f.componentRef.setInput('boardId', 'board');
    c.update('unnamed', true);
    c.update('retentionDays', 90);
    c.source = 'Example list';
    const original = c.settings();
    c.wizard.set(true);
    await c.buildDraft();
    f.detectChanges();
    expect(c.settings()).toBe(original);
    expect(c.selected().length).toBe(12);
    expect(f.nativeElement.textContent).toContain('12 of 13');
    c.closeWizard();
    expect(c.settings()).toBe(original);
    c.wizard.set(true);
    c.source = 'Example list';
    await c.buildDraft();
    c.toggle('new-0');
    c.toggle('new-12');
    c.applyDraft(false);
    expect(c.settings().questions.length).toBe(12);
    expect(c.settings().questions.at(-1)?.id).toBe('new-12');
    expect(c.settings().mode).toBe('quick');
    expect(c.settings().title).toBe('A new title');
    expect(c.settings().unnamed).toBeTrue();
    expect(c.settings().retentionDays).toBe(90);
    c.kind(1, 'discussion');
    f.detectChanges();
    expect(c.settings().questions[1]).toEqual(
      jasmine.objectContaining({ required: false, minutes: 2, maxFollowups: 3 }),
    );
    expect(f.nativeElement.textContent).toContain('Maximum follow-ups');
    c.question(1, 'minutes', 4);
    expect(c.valid).toBeFalse();
    c.question(1, 'minutes', 5);
    expect(c.valid).toBeTrue();
    f.destroy();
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

describe('Question Wizard file import', () => {
  const call = jasmine.createSpy('importQuestions');
  const draft = {
    questions: Array.from({ length: 8 }, (_, i) => ({
      id: 'file-' + i, text: 'Survey question ' + i, kind: 'short' as const, required: i < 4,
    })),
    suggestions: { title: 'Reader survey' },
  };
  beforeEach(async () => {
    call.calls.reset();
    call.and.resolveTo(draft);
    await TestBed.configureTestingModule({
      imports: [InterviewSetup],
      providers: [provideZonelessChangeDetection(), { provide: InterviewService, useValue: { call } }],
    }).compileComponents();
  });

  function start() {
    const fixture = TestBed.createComponent(InterviewSetup);
    const component = fixture.componentInstance;
    fixture.componentRef.setInput('boardId', 'board');
    component.openWizard();
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    const upload = (file: File) => {
      const files = new DataTransfer();
      files.items.add(file);
      const input = host.querySelector<HTMLInputElement>('input[type=file]')!;
      input.files = files.files;
      input.dispatchEvent(new Event('change'));
      fixture.detectChanges();
    };
    return { fixture, component, host, upload };
  }

  it('shows the file, a busy state, and selection limits before applying in document order', async () => {
    const { fixture, component, host, upload } = start();
    const original = component.settings();
    upload(new File(['%PDF'], 'reader.pdf'));
    expect(host.querySelector('.ready-file')?.textContent).toContain('reader.pdf');
    const pending = component.buildDraft();
    fixture.detectChanges();
    expect(host.querySelector('.processing')?.textContent).toContain('reader.pdf');
    expect(host.querySelector('.wizard input[type=file]')).toBeNull();
    await component.buildDraft();
    await pending;
    fixture.detectChanges();
    expect(call).toHaveBeenCalledOnceWith('importQuestions', {
      boardId: 'board', file: { type: 'pdf', base64: 'JVBERg==' },
    });
    expect(component.settings()).toBe(original);
    expect(host.textContent).toContain('8 of 8 selected');
    const buttons = host.querySelectorAll<HTMLButtonElement>('.review-actions button');
    expect(buttons[1].disabled).toBeTrue();
    const bulk = host.querySelectorAll<HTMLButtonElement>('.selection-bar button');
    bulk[1].click();
    fixture.detectChanges();
    expect(component.selected()).toEqual([]);
    expect(buttons[2].disabled).toBeTrue();
    bulk[0].click();
    fixture.detectChanges();
    host.querySelector<HTMLLabelElement>('.review-row')!.click();
    fixture.detectChanges();
    expect(host.textContent).toContain('7 of 8 selected');
    expect(buttons[1].disabled).toBeFalse();
    buttons[1].click();
    fixture.detectChanges();
    expect(component.settings().questions.length).toBe(12);
    expect(component.settings().questions[5].id).toBe('file-1');
    expect(host.querySelector('.import-success')?.textContent).toContain('7 questions imported');
  });

  it('handles validation and retry without losing a file or changing the interview', async () => {
    const { fixture, component, host, upload } = start();
    const original = component.settings();
    upload(new File([], 'blank.pdf'));
    expect(host.querySelector('[role=alert]')?.textContent).toContain('empty');
    upload(new File(['a'], 'file.csv'));
    expect(component.file).toBeUndefined();
    expect(call).not.toHaveBeenCalled();
    upload(new File(['questions'], 'survey.docx'));
    call.and.rejectWith(new Error('Could not build the draft.'));
    await component.buildDraft();
    fixture.detectChanges();
    expect(host.querySelector('[role=alert]')?.textContent).toContain('Could not build');
    expect(component.importing()).toBeFalse();
    expect(component.settings()).toBe(original);
    call.and.resolveTo(draft);
    await component.buildDraft();
    expect(component.preview()).toBe(draft);
  });

  it('ignores late results after closing and sends only the active input source', async () => {
    const { component, upload } = start();
    upload(new File(['questions'], 'survey.txt'));
    component.inputMode.set('text');
    component.source = 'Pasted question?';
    let complete!: (data: typeof draft) => void;
    call.and.returnValue(new Promise((resolve) => (complete = resolve)));
    const pending = component.buildDraft();
    expect(call).toHaveBeenCalledWith('importQuestions', { boardId: 'board', text: 'Pasted question?' });
    component.closeWizard();
    component.openWizard();
    complete(draft);
    await pending;
    expect(component.preview()).toBeNull();
    expect(component.importing()).toBeFalse();
    expect(component.selected()).toEqual([]);
  });
});

describe('Interview guest identification, review and personal recap', () => {
  const user = signal<{ isAnonymous: boolean } | null>(null),
    name = signal(''),
    email = signal('');
  const api = {
    open: jasmine.createSpy('open'),
    narration: jasmine.createSpy('narration'),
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
    api.narration.and.resolveTo('https://example.test/intro.mp3');
    player = document.createElement('audio');
    spyOn(player, 'play').and.resolveTo();
    spyOn(player, 'pause');
    spyOn(window, 'Audio').and.returnValue(player);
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
        set: {
          imports: [FormsModule, CardProgress, NgTemplateOutlet],
          schemas: [NO_ERRORS_SCHEMA],
        },
      })
      .compileComponents();
  });
  let player: HTMLAudioElement;
  async function render(settings: InterviewSettings = INTERVIEW_DEFAULTS, server = settings) {
    api.open.and.resolveTo({ settings: server, atlasId: 'avatar', version: 'v1' });
    const f = TestBed.createComponent(InterviewGuest);
    for (const [key, value] of Object.entries({
      boardId: 'board',
      cardId: 'card',
      atlasId: 'avatar',
      hostName: 'Picamo',
      settings,
    }))
      f.componentRef.setInput(key, value);
    f.detectChanges();
    await f.whenStable();
    // Audio.play settles independently of Angular's render queue.
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    f.detectChanges();
    return f;
  }
  for (const mode of ['quick', 'conversation'] as const) {
    it('speaks the visible ' + mode + ' welcome once without creating a session', async () => {
      const f = await render({
        ...INTERVIEW_DEFAULTS,
        mode,
        introduction: 'Welcome to the reunion!',
      });
      const c = f.componentInstance;
      expect(api.narration).toHaveBeenCalledOnceWith('board', 'card', 'v1', undefined);
      expect(c.welcome()).toBe('Welcome to the reunion!');
      expect(f.nativeElement.querySelector('.welcome')).toBeNull();
      expect(player.play).toHaveBeenCalledTimes(1);
      expect(c.playback()).toBe('playing');
      expect(api.create).not.toHaveBeenCalled();
      c.dismiss();
      expect(player.pause).toHaveBeenCalled();
      expect(c.playback()).toBe('idle');
    });
  }
  it('offers a one-tap retry when autoplay is blocked and reuses the audio for replay', async () => {
    (player.play as jasmine.Spy).and.rejectWith(
      new DOMException('User gesture required', 'NotAllowedError'),
    );
    const f = await render(),
      c = f.componentInstance;
    expect(c.playback()).toBe('blocked');
    const control = f.nativeElement.querySelector('.voice-control');
    expect(control.textContent).toContain('Play intro');
    (player.play as jasmine.Spy).and.resolveTo();
    control.click();
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    await f.whenStable();
    expect(c.playback()).toBe('playing');
    player.dispatchEvent(new Event('ended'));
    await f.whenStable();
    expect(control.textContent).toContain('Replay');
    control.click();
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    await f.whenStable();
    expect(api.narration).toHaveBeenCalledTimes(1);
    expect(player.play).toHaveBeenCalledTimes(3);
  });
  it('offers the script and retry on an outage without ever substituting device speech', async () => {
    api.narration.and.rejectWith(new Error('offline'));
    const speak = spyOn(speechSynthesis, 'speak');
    const f = await render(),
      c = f.componentInstance;
    expect(speak).not.toHaveBeenCalled();
    expect(c.playback()).toBe('failed');
    expect(f.nativeElement.querySelector('.welcome').textContent.trim()).toBe(c.welcome());
    api.narration.and.resolveTo('audio');
    await c.listen();
    expect(c.playback()).toBe('playing');
  });
  it('uses the newest published questions instead of an empty stale draft', async () => {
    sessionStorage.setItem('livingwiki:interview:board:card:guest', JSON.stringify(credential));
    api.readAll.and.resolveTo({ ...view(), turns: [{ role: 'agent', id: 'old', text: 'old?' }] });
    const latest = {
      ...INTERVIEW_DEFAULTS,
      questions: [{ id: 'current', required: true, text: 'A new question?' }],
    };
    const f = await render(INTERVIEW_DEFAULTS, latest),
      c = f.componentInstance;
    expect(c.credential()).toBeNull();
    expect(c.effectiveSettings().questions).toEqual(latest.questions);
    expect(c.updated()).toBeTrue();
  });
  it('offers a choice for a changed interview with saved replies', async () => {
    sessionStorage.setItem('livingwiki:interview:board:card:guest', JSON.stringify(credential));
    const f = await render(INTERVIEW_DEFAULTS, { ...INTERVIEW_DEFAULTS, title: 'Newer' }),
      c = f.componentInstance;
    expect(f.nativeElement.textContent).toContain('Open updated interview');
    expect(api.narration).not.toHaveBeenCalled();
    c.chooseVersion(false);
    expect(c.credential()).toEqual(credential);
    expect(c.view()?.turns[0].text).toBe(view().turns[0].text);
  });
  it('refreshes and asks for consent again if edited between opening and starting', async () => {
    const f = await render(),
      c = f.componentInstance;
    api.open.and.resolveTo({
      settings: { ...INTERVIEW_DEFAULTS, title: 'Changed' },
      atlasId: 'avatar',
      version: 'v2',
    });
    api.create.and.rejectWith({ details: { updated: true } });
    c.name = 'A';
    c.consent = true;
    await c.start();
    expect(c.consent).toBeFalse();
    expect(c.effectiveSettings().title).toBe('Changed');
    expect(c.credential()).toBeNull();
  });
  it('ignores late voice results after closing or beginning questions', async () => {
    let resolve!: (url: string) => void;
    api.narration.and.returnValue(new Promise<string>((r) => (resolve = r)));
    const f = await render(),
      c = f.componentInstance;
    c.name = 'Maya';
    c.consent = true;
    await c.start();
    resolve('https://example.test/late.mp3');
    await Promise.resolve();
    expect(player.play).not.toHaveBeenCalled();
  });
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
  it('keeps community opt-in separate and attaches the displayed version only when selected', async () => {
    const f = await render(), c = f.componentInstance;
    expect(f.nativeElement.querySelector('[name="communityConsent"]')).toBeNull();
    c.published.update(value => ({ ...value!, communityNoticeVersion: 1 }));
    f.detectChanges();
    await f.whenStable();
    const input: HTMLInputElement = f.nativeElement.querySelector('[name="communityConsent"]');
    expect(input.checked).toBeFalse();
    input.click();
    await f.whenStable();
    expect(c.shareCommunity).toBeTrue();
    c.name = 'Maya';
    c.consent = true;
    await c.start();
    expect(api.create).toHaveBeenCalledOnceWith('board', 'card', 'Maya', 'en', 'v1', 1);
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
    expect(api.create).toHaveBeenCalledOnceWith('board', 'card', 'Maya', 'en', 'v1');
    expect(c.credential()).toEqual(credential);
    expect(c.talking()).toBeTrue();
    f.destroy();
  });
  it('restores the same saved interview and its question snapshot without creating a new response', async () => {
    sessionStorage.setItem('livingwiki:interview:board:card:guest', JSON.stringify(credential));
    const f = await render();
    expect(f.componentInstance.credential()).toEqual(credential);
    expect(api.narration).not.toHaveBeenCalled();
    expect(api.create).not.toHaveBeenCalled();
    expect(f.componentInstance.effectiveSettings().questions.length).toBe(5);
    f.destroy();
  });
  it('edits only participant turns, checks email and submits the exact reviewed revision', async () => {
    const f = await render(),
      c = f.componentInstance;
    c.credential.set(credential);
    const current = { ...view(), revision: 2 };
    c.view.set(current);
    c.name = 'Maya';
    c.email = 'invalid';
    await c.submit(true);
    expect(api.submit).not.toHaveBeenCalled();
    c.email = 'maya@example.org';
    c.edit({ id: 'agent', role: 'agent', text: 'Question' });
    expect(c.editing()).toBe('');
    c.edit(current.turns[0]);
    c.editText = 'My corrected reply';
    expect(c.canSubmit(true)).toBeFalse();
    api.call.and.resolveTo({ revision: 3 });
    await c.saveAnswer();
    expect(api.call).toHaveBeenCalledWith(
      'saveResponse',
      jasmine.objectContaining({ turnId: 'response', text: 'My corrected reply', revision: 2 }),
    );
    expect(c.view()?.turns[0].text).toBe('My corrected reply');
    expect(c.view()?.summary).toBeNull();
    await c.submit(true);
    expect(api.submit).toHaveBeenCalledOnceWith(credential, 'Maya', 'maya@example.org', 3);
    expect(c.view()?.status).toBe('submitted');
    expect(api.narration).toHaveBeenCalledTimes(1);
    f.destroy();
  });
  it('plays the closing on entering conversation review and cancels late audio on confirmation', async () => {
    const f = await render(),
      c = f.componentInstance;
    c.name = 'Maya';
    c.consent = true;
    await c.start();
    let resolve!: (url: string) => void;
    api.narration.and.returnValue(new Promise<string>((r) => (resolve = r)));
    await c.finished({ interrupted: false, language: 'en' });
    expect(api.narration).toHaveBeenCalledWith('board', 'card', 'v1', credential);
    expect(api.submit).not.toHaveBeenCalled();
    await c.submit(false);
    resolve('https://example.test/late.mp3');
    await Promise.resolve();
    expect(player.play).toHaveBeenCalledTimes(1);
    expect(api.narration).toHaveBeenCalledTimes(2);
    expect(c.playback()).toBe('idle');
    f.destroy();
  });
  it('does not thank a guest after an interrupted conversation', async () => {
    const f = await render(),
      c = f.componentInstance;
    c.name = 'Maya';
    c.consent = true;
    await c.start();
    await c.finished({ interrupted: true, language: 'en' });
    expect(api.narration).toHaveBeenCalledTimes(1);
    expect(c.closingOffered()).toBeFalse();
    f.destroy();
  });
  it('offers a final written reply after a voice interruption past the wrap-up target', async () => {
    const settings: InterviewSettings = {
      ...INTERVIEW_DEFAULTS, mode: 'quick',
      questions: [{ id: 'topic', text: 'Feedback?', kind: 'discussion', minutes: 2, maxFollowups: 3, required: true }],
    };
    const f = await render(settings);
    const c = f.componentInstance;
    const initial = { ...view(), settings, revision: 0, turns: [], summary: null };
    api.readAll.and.resolveTo(initial);
    c.name = 'Guest';
    c.consent = true;
    await c.start();
    const now = Date.now();
    api.readAll.and.resolveTo({
      ...initial,
      turns: [{ id: 'reply', role: 'user', questionId: 'topic', text: 'More places to sit.' }],
      transcriptStatus: 'verified',
      discussion: { questionId: 'topic', deadline: now - 1000, startedAt: now - 121000 },
      serverTime: now,
    });
    await c.finished({ interrupted: true, language: 'en' });
    f.detectChanges();
    expect(f.nativeElement.textContent).toContain('Anything to add?');
    expect(f.nativeElement.textContent).not.toContain('Talk with');
    expect(c.position()).toBe(0);
    expect(api.submit).not.toHaveBeenCalled();
    f.destroy();
  });

  it('moves from discussion to the next question, preserves the exchange, and waits for confirmation', async () => {
    const settings: InterviewSettings = {
      ...INTERVIEW_DEFAULTS,
      mode: 'quick',
      questions: [
        {
          id: 'topic',
          text: 'Feedback?',
          kind: 'discussion',
          minutes: 2,
          maxFollowups: 3,
          required: false,
        },
        { id: 'return', text: 'Come back?', kind: 'yes-no', required: true },
      ],
    };
    const f = await render(settings),
      c = f.componentInstance;
    const initial = { ...view(), settings, revision: 0, turns: [], summary: null };
    api.readAll.and.resolveTo(initial);
    c.name = 'Guest';
    c.consent = true;
    await c.start();
    await f.whenStable();
    expect(api.narration).toHaveBeenCalledWith('board', 'card', 'v1', credential, 'topic');
    expect(f.nativeElement.textContent).toContain('Type a reply');
    const now = Date.now();
    api.call.and.resolveTo({
      discussion: { questionId: 'topic', startedAt: now, deadline: now + 120000 },
      serverTime: now,
    });
    await c.openDiscussion('text');
    expect(c.talking()).toBeTrue();
    expect(c.discussionMode()).toBe('text');
    const turns = [
      { id: 'a', role: 'user', questionId: 'topic', text: 'More places to sit.' },
      { id: 'b', role: 'agent', questionId: 'topic', text: 'Where?' },
      { id: 'c', role: 'user', questionId: 'topic', text: 'In the park.' },
    ];
    api.readAll.and.resolveTo({
      ...initial,
      turns,
      transcriptStatus: 'syncing',
      discussion: { questionId: 'topic', deadline: now + 120000, startedAt: now },
      serverTime: now,
    });
    await c.finished({ interrupted: false, language: 'en' });
    expect(c.canSubmit(false)).toBeFalse();
    expect(c.position()).toBe(0);
    api.readAll.and.returnValues(
      Promise.resolve({
        ...initial,
        turns,
        transcriptStatus: 'verified',
        discussion: { questionId: 'topic', deadline: now + 120000, startedAt: now },
        serverTime: now,
      }),
      Promise.resolve({
        ...initial,
        turns,
        questionIndex: 1,
        revision: 2,
        responses: {
          topic: { text: 'More places to sit. In the park.', sourceTurnIds: ['a', 'c'] },
        },
      }),
    );
    await c.refresh();
    expect(c.position()).toBe(1);
    expect(c.closingOffered()).toBeFalse();
    api.call.and.resolveTo({
      revision: 3,
      questionIndex: 2,
      response: { text: 'Yes', selections: [0], sourceTurnIds: ['answer_return'] },
    });
    c.selected.set([0]);
    await c.saveAnswer();
    await f.whenStable();
    expect(c.closingOffered()).toBeTrue();
    expect(f.nativeElement.textContent).toContain('Where?');
    expect(f.nativeElement.querySelectorAll('.transcript-message .edit').length).toBe(2);
    expect(c.view()?.turns.at(-1)?.text).toBe('Yes');
    expect(api.submit).not.toHaveBeenCalled();
    f.destroy();
  });
  it('saves a quick answer, reopens the choice and can confirm without requesting mail', async () => {
    const f = await render(),
      c = f.componentInstance;
    c.credential.set(credential);
    const settings: InterviewSettings = {
      ...INTERVIEW_DEFAULTS,
      mode: 'quick',
      questions: [{ id: 'attend', text: 'Coming?', required: true, kind: 'yes-no' }],
    };
    c.view.set({ ...view(), revision: 0, settings, turns: [], summary: null });
    c.name = 'Maya';
    c.email = 'account@example.org';
    c.go(0);
    await f.whenStable();
    api.call.and.resolveTo({
      revision: 1,
      questionIndex: 1,
      response: { text: 'Yes', selections: [0], sourceTurnIds: ['answer_attend'] },
    });
    f.nativeElement.querySelector('.picks button').click();
    await new Promise((r) => setTimeout(r, 0));
    await f.whenStable();
    expect(f.nativeElement.textContent).toContain('Review your answers');
    expect(api.narration).toHaveBeenCalledWith('board', 'card', 'v1', credential);
    expect(c.playback()).toBe('playing');
    expect(api.submit).not.toHaveBeenCalled();
    f.nativeElement.querySelector('.answer .edit').click();
    await f.whenStable();
    expect(c.selected()).toEqual([0]);
    api.call.and.resolveTo({
      revision: 2,
      questionIndex: 1,
      response: { text: 'No', selections: [1], sourceTurnIds: ['answer_attend'] },
    });
    f.nativeElement.querySelectorAll('.picks button')[1].click();
    await new Promise((r) => setTimeout(r, 0));
    await f.whenStable();
    expect(c.view()?.responses?.['attend'].text).toBe('No');
    await c.submit(false);
    expect(api.submit).toHaveBeenCalledOnceWith(credential, 'Maya', '', 2);
    expect(api.narration).toHaveBeenCalledTimes(2);
    expect(c.view()?.emailStatus).toBe('not_requested');
    f.destroy();
  });
  it('keeps replies private during voice verification and clears the completed guest key on close', async () => {
    const f = await render(),
      c = f.componentInstance;
    c.name = 'Maya';
    c.credential.set(credential);
    c.view.set({ ...view(), transcriptStatus: 'syncing' });
    await f.whenStable();
    expect(f.nativeElement.querySelector('.edit')).toBeNull();
    expect(c.canSubmit(false)).toBeFalse();
    const key = 'livingwiki:interview:board:card:guest';
    sessionStorage.setItem(key, JSON.stringify(credential));
    c.dismiss();
    expect(sessionStorage.getItem(key)).not.toBeNull();
    c.view.set({ ...view(), status: 'submitted' });
    c.dismiss();
    expect(sessionStorage.getItem(key)).toBeNull();
    f.destroy();
  });
  it('enforces the organizer email setting without silently sending account mail', async () => {
    const f = await render(),
      c = f.componentInstance;
    c.name = 'Guest';
    c.email = 'maya@example.test';
    c.credential.set(credential);
    c.view.set({ ...view(), settings: { ...INTERVIEW_DEFAULTS, emailPolicy: 'disabled' } });
    await f.whenStable();
    expect(c.canSubmit(true)).toBeFalse();
    expect(c.canSubmit(false)).toBeTrue();
    expect(f.nativeElement.querySelector('input[type=email]')).toBeNull();
    c.view.set({ ...view(), settings: { ...INTERVIEW_DEFAULTS, emailPolicy: 'required' } });
    expect(c.canSubmit(false)).toBeFalse();
    expect(c.canSubmit(true)).toBeTrue();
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
  afterEach(() => configureQrLinks());
  it('starts the report beside the desktop rail, even when collapsed', async () => {
    const f = await render();
    const root: HTMLElement = f.nativeElement;
    const sidebar = root.querySelector<HTMLElement>('app-workspace-sidebar')!;
    sidebar.style.cssText = 'display:contents';
    const rail = document.createElement('aside');
    rail.style.cssText = 'position:sticky;top:0;height:100vh;flex:none';
    sidebar.appendChild(rail);
    const shell = root.querySelector<HTMLElement>('.findings-shell')!;
    const workspace = root.querySelector<HTMLElement>('.findings-workspace')!;
    for (const width of [0, 180]) {
      rail.style.width = width + 'px';
      expect(shell.getBoundingClientRect().top).toBe(workspace.getBoundingClientRect().top);
      expect(shell.offsetWidth + width).toBe(workspace.offsetWidth);
    }
    f.destroy();
  });
  it('shares a single short guest link across copy, QR, email and WhatsApp without moving the report', async () => {
    const short = 'https://www.livingwiki.com/q/abcdefghijkl';
    const register = jasmine.createSpy('register').and.resolveTo(short);
    configureQrLinks(register);
    const copy = spyOn(navigator.clipboard, 'writeText').and.resolveTo();
    const f = await render(),
      root: HTMLElement = f.nativeElement;
    const top = root.querySelector('.combined')!.getBoundingClientRect().top;
    const dialog = root.querySelector('dialog')!;
    expect(register).not.toHaveBeenCalled();
    await f.componentInstance.shareInterview(dialog);
    f.detectChanges();
    expect(register).toHaveBeenCalledOnceWith('https://www.livingwiki.com/boards/board?card=card');
    expect(dialog.querySelector('input')!.value).toBe(short);
    const image = dialog.querySelector('img')!;
    expect(image.src).toBe(generateQrSvgDataUrl(short));
    expect(dialog.querySelector<HTMLAnchorElement>('a[download]')!.href).toBe(image.src);
    for (const a of dialog.querySelectorAll<HTMLAnchorElement>('a:not([download])')) {
      expect(decodeURIComponent(a.href)).toContain(short);
    }
    await f.componentInstance.copyInvite();
    expect(copy).toHaveBeenCalledOnceWith(short);
    expect(root.querySelector('.combined')!.getBoundingClientRect().top).toBe(top);
    dialog.close();
    f.destroy();
  });
  it('keeps a working guest URL if the shortener is temporarily unavailable', async () => {
    configureQrLinks(async () => {
      throw new Error('offline');
    });
    const f = await render(),
      c = f.componentInstance;
    await c.shareInterview(f.nativeElement.querySelector('dialog'));
    expect(c.invite()).toBe('https://www.livingwiki.com/boards/board?card=card');
    f.destroy();
  });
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

describe('Private interview workbook', () => {
  it('adds a transcript column only when a discussion is included',()=>{
    const row={sessionId:'s',version:'v',name:'A',email:'',submittedAt:'',summary:'',answers:[{question:'Why?',answer:'Useful.'}]};
    expect(exportCells([row])[0].length).toBe(8);
    const cells=exportCells([row,{...row,answers:[{...row.answers[0],discussion:'Guest: Useful.'}]}]);
    expect(cells[0].at(-1)).toBe('Discussion transcript');
    expect(cells[1].at(-1)).toBe('');
    expect(cells[2].at(-1)).toBe('Guest: Useful.');
    expect(strFromU8(unzipSync(workbook(cells))['xl/worksheets/sheet1.xml'])).toContain('A1:I3');
  });
  it('keeps participant text literal and escapes XML and spreadsheet formulas', () => {
    const cells = [
      ['Name', 'Answer'],
      ['Alex & Bo', '=1+1'],
      ['A', '<note>'],
    ];
    expect(csvData(cells)).toContain("'=1+1");
    const data = unzipSync(workbook(cells));
    const sheet = strFromU8(data['xl/worksheets/sheet1.xml']);
    expect(sheet).toContain('Alex &amp; Bo');
    expect(sheet).toContain('&lt;note&gt;');
    expect(sheet).not.toContain('<f>');
    expect(sheet).toContain('=1+1');
  });
});
