import { NO_ERRORS_SCHEMA, provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { AuthService } from '../auth.service';
import { TalkingCardConversationComponent } from '../talking-card-conversation/talking-card-conversation';
import { MastermindWorkspace } from './mastermind-workspace';
import { MastermindService, consumeReviewProgress } from './mastermind.service';
import { MastermindPricing } from './pricing/mastermind-pricing';
import { MastermindEntry } from './mastermind-entry';
import { isPrivateLinkPath } from '../analytics-report-route';
import {
  DEFAULT_REVIEW_GOAL,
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
    advance: jasmine.createSpy('advance'),
    upload: jasmine.createSpy('upload'),
    sources: jasmine.createSpy('sources'),
  };
  beforeEach(async () => {
    sessionStorage.clear();
    Object.values(api).forEach((s) => s.calls.reset());
    api.read.and.resolveTo(view());
    api.call.and.resolveTo({ ...credential, uploadUrl: '' });
    api.advance.and.callFake(async (_c: unknown, cardId: string) => ({
      ...view(),
      feedback: cardId ? [{ cardId, perspective: 'An independent assessment' }] : [],
    }));
    api.upload.and.resolveTo();
    api.sources.and.resolveTo({ passages: [] });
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
    await new Promise((resolve) => setTimeout(resolve, 0));
    await f.whenStable();
    f.detectChanges();
    return { f, c: f.componentInstance };
  }
  it('opens the document form in one click and names the host', async () => {
    const f = TestBed.createComponent(MastermindEntry);
    f.componentRef.setInput('boardId', 'board');
    f.componentRef.setInput('hostName', 'Napoleon Hill');
    f.detectChanges();
    expect(f.nativeElement.textContent).toContain('Review a document with Napoleon Hill');
    f.nativeElement.querySelector('button').click();
    expect(f.componentInstance.opened()).toBeTrue();
    f.destroy();
  });
  it('accepts only the chosen source and opens the host with no extra questionnaire', async () => {
    const { f, c } = await fixture();
    expect(f.nativeElement.querySelector('button[type=submit]').disabled).toBeTrue();
    c.sourceMode.set('text');
    c.pasted = 'A solar-powered workshop project';
    await c.start();
    expect(api.call).not.toHaveBeenCalled();
    c.consent = true;
    await c.start();
    expect(api.call).toHaveBeenCalledWith(
      'create',
      jasmine.objectContaining({
        consent: true,
        name: 'Guest',
        goal: DEFAULT_REVIEW_GOAL,
        boardId: 'board',
        text: c.pasted,
      }),
    );
    expect(api.advance.calls.allArgs()).toEqual([
      [credential, undefined, jasmine.any(Function)],
      [credential, 'hill', jasmine.any(Function)],
    ]);
    expect(c.talking()).toBeTrue();
    expect(c.advisor()?.cardId).toBe('hill');
    f.destroy();
  });
  it('submits an actual PDF selection, waits for upload, and keeps the user in the private chat', async () => {
    const { f, c } = await fixture();
    api.call.and.resolveTo({ ...credential, uploadUrl: 'private-upload' });
    const file = new File(['%PDF-example'], 'pricing.pdf');
    const transfer = new DataTransfer();
    transfer.items.add(file);
    const input = f.nativeElement.querySelector('input[type=file]');
    input.files = transfer.files;
    input.dispatchEvent(new Event('change'));
    f.nativeElement.querySelector('[name=review-consent]').click();
    f.detectChanges();
    expect(f.nativeElement.textContent).toContain('pricing.pdf');
    expect(f.nativeElement.querySelector('button[type=submit]').disabled).toBeFalse();
    let complete!: () => void;
    api.upload.and.returnValue(new Promise<void>((resolve) => (complete = resolve)));
    const start = c.start();
    await Promise.resolve();
    expect(api.upload).toHaveBeenCalledWith(
      file,
      'private-upload',
      jasmine.any(Function),
      jasmine.any(AbortSignal),
    );
    expect(api.advance).not.toHaveBeenCalled();
    f.detectChanges();
    expect(f.nativeElement.textContent).toContain('Uploading pricing.pdf');
    complete();
    await start;
    expect(c.credential()).toEqual(credential);
    expect(c.talking()).toBeTrue();
    expect(api.advance.calls.allArgs()).toEqual([
      [credential, undefined, jasmine.any(Function)],
      [credential, 'hill', jasmine.any(Function)],
    ]);
    f.destroy();
  });
  it('shows actual page and illustration counts, and indeterminate progress before totals arrive', async () => {
    const { f, c } = await fixture();
    c.credential.set(credential);
    c.file = new File(['test'], 'design.pdf');
    let release!: () => void;
    api.advance.and.callFake(async (_c: unknown, cardId?: string) => {
      if (cardId) return { ...view(), feedback: [{ cardId, perspective: 'Ready.' }] };
      await new Promise<void>((resolve) => (release = resolve));
      return view();
    });
    const pending = c.retryRead();
    f.detectChanges();
    const bar = () => f.nativeElement.querySelector('[role=progressbar]');
    expect(bar().hasAttribute('aria-valuenow')).toBeFalse();
    const emit = api.advance.calls.mostRecent().args[2];
    emit({ stage: 'pages', completed: 3, total: 12 });
    f.detectChanges();
    expect(bar().getAttribute('aria-valuenow')).toBe('25');
    expect(f.nativeElement.textContent).toContain('3 of 12 pages checked');
    emit({ stage: 'visual', completed: 6, total: 12 });
    f.detectChanges();
    expect(f.nativeElement.textContent).toContain('6 of 12 pages checked');
    expect(bar().getAttribute('aria-valuenow')).toBe('50');
    emit({ stage: 'retry', completed: 6, total: 12 });
    f.detectChanges();
    expect(f.nativeElement.textContent).toContain('Retrying a section');
    release();
    await pending;
    expect(c.talking()).toBeTrue();
    f.destroy();
  });
  it('keeps the same handoff visible until the next advisor has an opening', async () => {
    const { f, c } = await fixture();
    c.credential.set(credential);
    c.view.set({ ...view(), filename: 'plan.pdf', bytes: 4000 });
    c.advisor.set(experts[0]);
    c.talking.set(true);
    c.changingAdvisor('edison');
    f.detectChanges();
    const node = f.nativeElement.querySelector('app-mastermind-progress');
    expect(node.textContent).toContain('Wrapping up with Napoleon Hill');
    let release!: () => void;
    api.advance.and.callFake(async (_c: unknown, cardId: string, report: Function) => {
      report({ stage: 'assessment' });
      await new Promise<void>((resolve) => (release = resolve));
      return { ...view(), feedback: [{ cardId, perspective: 'Ready.' }] };
    });
    const pending = c.transfer({ cardId: 'edison', language: 'en', voice: true });
    f.detectChanges();
    expect(f.nativeElement.querySelector('app-mastermind-progress')).toBe(node);
    expect(node.textContent).toContain('Thomas Edison is reviewing');
    expect(node.textContent).toContain('Voice will reconnect');
    expect(f.nativeElement.textContent).toContain('plan.pdf');
    expect(node.textContent).not.toContain('Upload');
    release();
    await pending;
    expect(c.advisor()?.cardId).toBe('edison');
    expect(c.showingProgress()).toBeFalse();
    f.destroy();
  });
  it('rejects empty files, multi-file drops, and short pasted ideas before upload', async () => {
    const { f, c } = await fixture();
    const files = new DataTransfer();
    files.items.add(new File([], 'empty.pdf'));
    c.drop(new DragEvent('drop', { dataTransfer: files }));
    expect(c.error()).toContain('empty');
    files.items.add(new File(['1'], 'two.pdf'));
    c.drop(new DragEvent('drop', { dataTransfer: files }));
    expect(c.error()).toContain('one file');
    c.consent = true;
    c.sourceMode.set('text');
    c.pasted = 'tiny';
    await c.start();
    expect(api.call).not.toHaveBeenCalled();
    f.destroy();
  });
  it('offers to reopen the selected advisor with the original document, without starting an ordinary call', async () => {
    sessionStorage.setItem('livingwiki:mastermind:board:guest', JSON.stringify(credential));
    const f = TestBed.createComponent(MastermindWorkspace);
    f.componentRef.setInput('boardId', 'board');
    f.componentRef.setInput('requestedAdvisor', 'hill');
    f.detectChanges();
    await new Promise((resolve) => setTimeout(resolve, 0));
    await f.whenStable();
    f.detectChanges();
    expect(f.nativeElement.textContent).toContain('Continue with this document');
    expect(f.nativeElement.textContent).toContain('separate chat without the document');
    expect(api.advance).not.toHaveBeenCalled();
    await f.componentInstance.discuss('hill');
    expect(api.advance).toHaveBeenCalledOnceWith(credential, 'hill', jasmine.any(Function));
    expect(f.componentInstance.talking()).toBeTrue();
    f.destroy();
  });
  for (const initiallyReading of [false, true]) {
    it(`recovers a 500 when the saved PDF is ${initiallyReading ? 'still processing' : 'already ready'}`, async () => {
      const { f, c } = await fixture();
      c.file = new File(['example'], 'pricing.pdf');
      c.consent = true;
      api.call.and.resolveTo({ ...credential, uploadUrl: 'first' });
      const ready = { ...view(), filename: c.file.name, bytes: c.file.size };
      api.read.and.resolveTo(
        initiallyReading ? { ...ready, state: 'reading', reading: true } : ready,
      );
      api.advance.and.callFake(async (_c: unknown, cardId?: string) => {
        if (!cardId) throw { code: 'functions/internal' };
        return { ...ready, feedback: [{ cardId, perspective: 'The budget is clear.' }] };
      });
      await c.start();
      expect(api.read).toHaveBeenCalledOnceWith(credential);
      if (initiallyReading) {
        expect(c.talking()).toBeFalse();
        api.read.and.resolveTo(ready);
        await c.refresh();
      }
      expect(c.error()).toBe('');
      expect(c.talking()).toBeTrue();
      expect(api.advance.calls.allArgs()).toEqual([
        [credential, undefined, jasmine.any(Function)],
        [credential, 'hill', jasmine.any(Function)],
      ]);
      expect(api.upload).toHaveBeenCalledTimes(1);
      f.destroy();
    });
  }
  it('retries reading a confirmed upload when the server did not start processing', async () => {
    const { f, c } = await fixture();
    c.file = new File(['example'], 'pricing.pdf');
    c.consent = true;
    api.call.and.resolveTo({ ...credential, uploadUrl: 'first' });
    api.read.and.resolveTo({
      ...view(),
      state: 'uploading',
      filename: c.file.name,
      bytes: c.file.size,
    });
    api.advance.and.rejectWith({ code: 'functions/internal' });
    await c.start();
    f.detectChanges();
    expect(f.nativeElement.textContent).toContain('Retry reading document');
    expect(f.nativeElement.textContent).not.toContain('connection was interrupted');
    api.advance.and.resolveTo({ ...view(), feedback: [{ cardId: 'hill', perspective: 'Ready.' }] });
    await c.retryRead();
    expect(api.upload).toHaveBeenCalledTimes(1);
    expect(api.call.calls.allArgs().map((args) => args[0])).toEqual(['create']);
    expect(c.talking()).toBeTrue();
    f.destroy();
  });
  it('recovers a failed upload with the original file and does not recreate the review', async () => {
    const { f, c } = await fixture();
    const file = new File(['example'], 'pricing.pdf');
    c.file = file;
    c.consent = true;
    api.call.and.resolveTo({ ...credential, uploadUrl: 'first' });
    api.read.and.resolveTo({
      ...view(),
      filename: file.name,
      bytes: file.size,
      state: 'uploading',
    });
    api.upload.and.rejectWith(new Error('Upload interrupted'));
    await c.start();
    expect(c.error()).toContain('interrupted');
    expect(c.talking()).toBeFalse();
    expect(api.advance).not.toHaveBeenCalled();
    api.upload.and.resolveTo();
    api.call.and.resolveTo({ uploadUrl: 'retry' });
    await c.retryRead();
    expect(api.call.calls.allArgs().map((args) => args[0])).toEqual(['create', 'retryUpload']);
    expect(c.talking()).toBeTrue();
    f.destroy();
  });
  it('preserves review credentials, version and voice mode during a peer handoff', async () => {
    const { f, c } = await fixture();
    c.credential.set(credential);
    c.view.set(view());
    await c.transfer({ cardId: 'edison', voice: true, language: 'fr' });
    expect(api.advance).toHaveBeenCalledWith(credential, 'edison', jasmine.any(Function));
    expect(c.voiceArrival()).toBeTrue();
    expect(c.language()).toBe('fr');
    expect(c.credential()).toEqual(credential);
    f.destroy();
  });
  it('returns to a recoverable private panel when an advisor cannot be prepared', async () => {
    const { f, c } = await fixture();
    c.credential.set(credential);
    c.view.set(view());
    api.advance.and.rejectWith(Error('Advisor temporarily unavailable'));
    await c.transfer({ cardId: 'edison', voice: true, language: 'en' });
    expect(c.talking()).toBeFalse();
    expect(c.error()).toContain('temporarily unavailable');
    expect(c.credential()).toEqual(credential);
    expect(c.busy()).toBeFalse();
    f.destroy();
  });
  async function reopen(emailStatus = 'accepted', fresh = false) {
    sessionStorage.setItem('livingwiki:mastermind:board:guest', JSON.stringify(credential));
    const v: ReviewView = {
      ...view(),
      filename: 'self-reliance.pdf',
      email: 'maya@example.test',
      emailStatus,
      emailRequestedAt: Date.now() - 3600000,
      emailRequestId: 'old_request',
      feedback: [
        {
          cardId: 'hill',
          name: 'Hill',
          perspective: 'written assessment',
          citations: [],
          nextStep: 'Go',
          strengths: [],
          concerns: [],
          assumptions: [],
          improvements: [],
          discussed: true,
        },
      ],
    };
    api.read.and.resolveTo(v);
    const f = TestBed.createComponent(MastermindWorkspace);
    f.componentRef.setInput('boardId', 'board');
    f.componentRef.setInput('embedded', true);
    f.componentRef.setInput('startFresh', fresh);
    f.detectChanges();
    await new Promise((resolve) => setTimeout(resolve, 0));
    await f.whenStable();
    return { f, c: f.componentInstance, el: f.nativeElement as HTMLElement };
  }

  it('keeps the full report out of the saved file chooser and preserves the previous file on cancel', async () => {
    const { f, el } = await reopen();
    expect(el.querySelector('h1')!.textContent).toContain('self-reliance.pdf');
    expect(el.textContent).not.toContain('Download transcript');
    expect(el.textContent).not.toContain('Individual perspectives');
    expect(el.textContent).not.toContain('Delete private review');
    expect(el.textContent).toContain('Continue with Napoleon Hill');
    expect(api.sources).not.toHaveBeenCalled();
    el.querySelector<HTMLButtonElement>('.quiet')!.click();
    await f.whenStable();
    expect(el.textContent).toContain('Download transcript');
    el.querySelector<HTMLButtonElement>('button:not(.close)')!.click();
    await f.whenStable();
    el.querySelector<HTMLButtonElement>('.new-file')!.click();
    await f.whenStable();
    expect(el.querySelector('input[type=file]')).not.toBeNull();
    expect(sessionStorage.getItem('livingwiki:mastermind:board:guest')).toContain(
      credential.sessionId,
    );
    f.destroy();
  });

  it('opens the new document shortcut without requesting the old report', async () => {
    const { f, el } = await reopen('none', true);
    expect(el.querySelector('input[type=file]')).not.toBeNull();
    expect(api.read).not.toHaveBeenCalled();
    f.destroy();
  });

  it('opens an actual resend form after a previous acceptance, shows progress and checks delivery', async () => {
    const { f, c, el } = await reopen();
    el.querySelector<HTMLButtonElement>('.recap-choice')!.click();
    await f.whenStable();
    expect(el.textContent).toContain('Last request');
    expect(el.querySelector<HTMLInputElement>('[type=email]')!.value).toBe('maya@example.test');
    expect(api.call).not.toHaveBeenCalled();
    let accept!: (value: unknown) => void;
    api.call.and.callFake(() => new Promise((resolve) => (accept = resolve)));
    el.querySelector<HTMLButtonElement>('[form=finish-recap]')!.click();
    f.detectChanges();
    expect(el.textContent).toContain('Requesting your email');
    expect(el.querySelector('.mail-spinner')).not.toBeNull();
    expect(api.call).toHaveBeenCalledOnceWith(
      'email',
      jasmine.objectContaining({ retry: true, emailConsent: true }),
    );
    accept({ queued: true });
    await new Promise((resolve) => setTimeout(resolve, 0));
    await f.whenStable();
    expect(el.textContent).toContain('Preparing recap');
    expect(c.view()?.emailRequestId).not.toBe('old_request');
    api.call.and.resolveTo({ emailStatus: 'delivered', emailChecking: false });
    await new Promise((resolve) => setTimeout(resolve, 2200));
    await f.whenStable();
    expect(api.call).toHaveBeenCalledWith('emailStatus', credential);
    expect(el.textContent).toContain('Recap delivered');
    expect(el.querySelector('.mail-spinner')).toBeNull();
    f.destroy();
  });

  it('shows pending mail when reopened and lets the visitor correct a failed delivery', async () => {
    const { f, c, el } = await reopen('sending');
    expect(el.textContent).toContain('Sending email');
    el.querySelector<HTMLButtonElement>('.recap-choice')!.click();
    await f.whenStable();
    expect(el.querySelector('.mail-spinner')).not.toBeNull();
    expect(el.querySelector('[type=email]')).toBeNull();
    c.view.update((v) => v && { ...v, emailStatus: 'failed' });
    await f.whenStable();
    expect(el.textContent).toContain('Check the address');
    expect(el.querySelector('[type=email]')).not.toBeNull();
    f.destroy();
  });

  it('opens a compact recap while voice syncs and queues an exact selection without a summary call', async () => {
    const { f, c } = await fixture();
    c.credential.set(credential);
    const item = {
      cardId: 'hill',
      name: 'Hill',
      perspective: 'Build the trial.',
      nextStep: 'Start now',
      citations: ['p1_1'],
      strengths: [],
      concerns: [],
      improvements: [],
      assumptions: [],
      discussed: true,
    };
    const source = {
      id: 'p1_1',
      location: 'Page 1',
      text: 'Plan: Start on Tuesday. There are 16 places.',
    };
    const saved = { ...view(), feedback: [item] };
    api.sources.and.resolveTo({ passages: [source] });
    api.read.and.resolveTo({ ...saved, pendingVoices: 1 });
    api.call.and.resolveTo({ queued: true });
    await c.finished();
    f.detectChanges();
    expect(f.nativeElement.querySelector('[name=recap-email]')).not.toBeNull();
    expect(api.call).not.toHaveBeenCalled();
    expect(c.savedQuotes()[0].text).toBe(source.text);
    expect(f.nativeElement.textContent).not.toContain('Your advisors');
    expect(f.nativeElement.textContent).not.toContain('Individual perspectives');
    expect(f.nativeElement.querySelector('.passages').open).toBeFalse();
    expect(f.nativeElement.querySelector('.finish-panel')).not.toBeNull();
    f.nativeElement.querySelector('.passages summary').click();
    const picker = f.nativeElement.querySelector('app-recap-excerpts');
    picker.querySelector('article button:last-child:not([aria-label])').click();
    f.detectChanges();
    const area = picker.querySelector('textarea');
    area.setSelectionRange(6, 23);
    area.dispatchEvent(new Event('select'));
    f.detectChanges();
    picker.querySelector('button.apply').click();
    f.detectChanges();
    expect(c.savedQuotes()[0].text).toBe('Start on Tuesday.');
    await f.whenStable();
    const address = f.nativeElement.querySelector('[name=recap-email]');
    address.value = 'maya@example.test';
    address.dispatchEvent(new Event('input'));
    await f.whenStable();
    f.nativeElement.querySelector('[form=finish-recap]').click();
    await f.whenStable();
    f.detectChanges();
    expect(api.call).toHaveBeenCalledOnceWith(
      'email',
      jasmine.objectContaining({ excerpts: [{ id: 'p1_1', start: 6, length: 17 }] }),
    );
    expect(c.queued()).toBeTrue();
    expect(f.nativeElement.textContent).toContain('You can close this window');
    expect(api.read).toHaveBeenCalledTimes(1);
    c.showRecap(false);
    f.detectChanges();
    expect(f.nativeElement.textContent).toContain('Individual perspectives');
    expect(f.nativeElement.querySelector('.advisors')).toBeNull();
    f.destroy();
  });

  it('reuses the same request after a dropped queue response and never asks for synthesis', async () => {
    const { f, c } = await fixture();
    const v: ReviewView = {
      ...view(),
      feedback: [
        {
          cardId: 'hill',
          name: 'Hill',
          strengths: [],
          concerns: [],
          improvements: [],
          assumptions: [],
          discussed: true,
          nextStep: 'Start now',
          citations: [],
          perspective: 'Plan',
        },
      ],
    };
    c.credential.set(credential);
    c.view.set(v);
    c.showRecap(true);
    await f.whenStable();
    c.email = 'maya@example.test';
    api.read.and.resolveTo(v);
    api.call.and.rejectWith({ code: 'functions/unavailable' });
    await c.sendEmail();
    expect(c.error()).toContain('couldn’t confirm');
    api.call.and.resolveTo({ queued: true });
    await c.sendEmail();
    expect(api.call.calls.allArgs().map((args) => args[0])).toEqual(['email', 'email']);
    expect(api.call.calls.argsFor(0)[1].requestId).toBe(api.call.calls.argsFor(1)[1].requestId);
    expect(c.queued()).toBeTrue();
    f.destroy();
  });

  it('shows only the read-only receipt excerpt and provides a focus target', async () => {
    const { f, c } = await fixture();
    c.credential.set(credential);
    c.view.set({
      ...view(),
      readOnly: true,
      excerpts: [{ id: 'p2_1', location: 'Page 2', text: 'The exact selection.', start: 17 }],
    });
    f.detectChanges();
    expect(f.nativeElement.querySelector('#excerpt-p2_1').textContent).toContain(
      'The exact selection.',
    );
    expect(f.nativeElement.querySelector('app-recap-excerpts')).toBeNull();
    expect(api.sources).not.toHaveBeenCalled();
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

describe('Mastermind document transport', () => {
  it('consumes milestones and the saved result, including simultaneous stream errors', async () => {
    const events: string[] = [];
    const ok = { view: view() };
    const result = await consumeReviewProgress(
      {
        data: Promise.resolve(ok),
        stream: (async function* () {
          yield { stage: 'opening' as const };
          yield { stage: 'saving' as const };
        })(),
      },
      (p) => events.push(p.stage),
    );
    expect(result).toEqual(ok);
    expect(events).toEqual(['opening', 'saving']);
    const error = new Error('interrupted');
    await expectAsync(
      consumeReviewProgress(
        {
          data: Promise.reject(error),
          stream: (async function* () {
            throw error;
          })(),
        },
        () => {},
      ),
    ).toBeRejectedWith(error);
  });
  it('uses one request each to read and enter with no redundant feedback or read call', async () => {
    const service = new MastermindService();
    const call = spyOn(service, 'call').and.resolveTo({ view: view() });
    await service.advance(credential);
    await service.advance(credential, 'hill');
    expect(call.calls.allArgs()).toEqual([
      ['ingest', { ...credential, returnView: true }],
      ['enter', { ...credential, cardId: 'hill', returnView: true }],
    ]);
  });
  it('does not count an incomplete final chunk as uploaded', async () => {
    const service = new MastermindService();
    const progress = jasmine.createSpy('progress');
    spyOn(XMLHttpRequest.prototype, 'send').and.callFake(function (this: XMLHttpRequest) {
      Object.defineProperty(this, 'status', { value: 308 });
      this.dispatchEvent(new ProgressEvent('load'));
    });
    await expectAsync(
      service.upload(
        new File(['unfinished'], 'plan.txt'),
        '/upload',
        progress,
        new AbortController().signal,
      ),
    ).toBeRejectedWithError(/interrupted/);
    expect(progress).not.toHaveBeenCalledWith(100);
  });
  it('targets page references past the default first twelve passages', () => {
    const pages = Array.from({ length: 25 }, (_, i) => ({
      id: 'p' + (i + 1),
      location: 'Page ' + (i + 1),
      text: i === 23 ? 'Rare deadline' : 'What does the document say?',
    }));
    expect(retrieveReviewPassages(pages, 'What does page 24 say?')[0].location).toBe('Page 24');
    expect(
      retrieveReviewPassages(pages, 'What does the document say about the deadline?')[0].id,
    ).toBe('p24');
  });
});


describe('Mastermind pricing preview', () => {
  function setup() {
    TestBed.configureTestingModule({
      imports: [MastermindPricing],
      providers: [provideRouter([]), provideZonelessChangeDetection()],
    });
    const fixture = TestBed.createComponent(MastermindPricing);
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    return { fixture, root };
  }

  it('presents the annual recommendation and a separate Studio inquiry', () => {
    const { root } = setup();
    const prices = Array.from(root.querySelectorAll('.price strong'), el => el.textContent?.trim());
    expect(prices).toEqual(['$0', '$19', '$49', '$199', '$399']);
    expect(root.querySelector('.featured h2')?.textContent).toContain('Mastermind 365');
    const inquiry = root.querySelector<HTMLAnchorElement>('.studio a')!;
    expect(inquiry.protocol).toBe('mailto:');
    expect(decodeURIComponent(inquiry.search)).toContain('Venture Studio pilot inquiry');
  });

  it('opens a sample review and each pass without checkout', () => {
    const { fixture, root } = setup();
    const dialog = root.querySelector('dialog')!;
    const buttons = root.querySelectorAll<HTMLButtonElement>('.plans button');
    expect(buttons.length).toBe(4);
    buttons.forEach((button, index) => {
      button.click();
      fixture.detectChanges();
      expect(dialog.open).toBeTrue();
      if (index === 0) {
        expect(dialog.querySelectorAll('ol li').length).toBe(3);
        expect(dialog.querySelector('.prompt p')?.textContent).toBe(fixture.componentInstance.prompt);
      } else {
        expect(dialog.querySelector('h2')?.textContent).toBe(fixture.componentInstance.passes[index].name);
      }
      expect(dialog.querySelector('a')?.protocol).toBe('mailto:');
      dialog.close();
    });
  });

  it('switches the whole Weekly Five example', () => {
    const { fixture, root } = setup();
    const book = root.querySelector<HTMLButtonElement>('.switch button:last-child')!;
    book.click();
    fixture.detectChanges();
    expect(book.getAttribute('aria-pressed')).toBe('true');
    expect(root.querySelectorAll('.paper li').length).toBe(5);
    expect(root.querySelector('.paper h3')?.textContent).toContain('chapter');
  });
});
