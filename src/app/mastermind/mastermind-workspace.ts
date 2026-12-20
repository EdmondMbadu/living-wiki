import {
  Component,
  ElementRef,
  HostListener,
  OnDestroy,
  OnInit,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { RecapLandscape } from '../recap-landscape';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { AuthService } from '../auth.service';
import { CardProgress } from '../card-progress/card-progress';
import { TalkingCardConversationComponent } from '../talking-card-conversation/talking-card-conversation';
import { trapCardDialogFocus } from '../boards/card-dialog-focus';
import { ReviewCitations } from './review-citations';
import { RecapExcerpts } from './recap-excerpts';
import { MastermindProgress } from './mastermind-progress';
import { MastermindSessions } from './mastermind-sessions';
import { MastermindService } from './mastermind.service';
import {
  MAX_REVIEW_QUOTES,
  reviewHighlights,
  type ReviewExcerpt,
  type ReviewPassage,
  DEFAULT_REVIEW_GOAL,
  REVIEW_NOTICE,
  type ReviewCredential,
  type ReviewProgress,
  type ReviewExpert,
  type ReviewView,
} from '../../../functions/src/mastermind-model';
import type { BoardTranslationLanguage } from '../boards/board-translation';
@Component({
  selector: 'app-mastermind-workspace',
  imports: [
    FormsModule,
    RecapLandscape,
    ReviewCitations,
    RecapExcerpts,
    CardProgress,
    MastermindProgress,
    TalkingCardConversationComponent,
  ],
  templateUrl: './mastermind-workspace.html',
  styleUrl: './mastermind.css',
})
export class MastermindWorkspace implements OnInit, OnDestroy {
  readonly boardId = input('');
  readonly embedded = input(false);
  readonly startFresh = input(false);
  readonly fullReview = signal(false);
  readonly hostName = input('your host');
  readonly requestedAdvisor = input('');
  readonly separateChat = output<void>();
  readonly choosingChat = signal(false);
  readonly selectedAdvisor = computed(() =>
    this.view()?.experts.find((a) => a.cardId === this.requestedAdvisor()),
  );
  readonly host = computed(() =>
    this.view()?.experts.find((a) => a.cardId === this.view()?.hostCardId),
  );
  readonly step = signal(0);
  readonly sourceMode = signal<'file' | 'text'>('file');
  private readonly sessions = inject(MastermindSessions);
  readonly onDismiss = input<() => void>(() => {});
  private readonly api = inject(MastermindService);
  private readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute);
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);
  readonly credential = signal<ReviewCredential | null>(null);
  readonly view = signal<ReviewView | null>(null);
  readonly advisor = signal<ReviewExpert | null>(null);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly status = signal('Opening your private review…');
  readonly percent = signal<number | null>(null);
  readonly progress = signal<ReviewProgress | null>(null);
  readonly destination = signal<ReviewExpert | null>(null);
  readonly departing = signal<ReviewExpert | null>(null);
  readonly leaving = signal(false);
  readonly initialChat = signal(false);
  readonly transitionVoice = signal(false);
  readonly showingProgress = computed(() => this.leaving() || (this.busy() && this.step() > 0));
  private readonly report = (item: ReviewProgress) => {
    if (!this.destroyed) this.progress.set(item);
  };
  readonly talking = signal(false);
  readonly voiceArrival = signal(false);
  readonly handoff = signal<Array<{ role: 'user' | 'agent'; text: string }>>([]);
  readonly language = signal<BoardTranslationLanguage>('en');
  readonly saved = signal<
    Array<{
      sessionId: string;
      version: number;
      boardTitle: string;
      goal: string;
      filename: string;
    }>
  >([]);
  readonly library = signal(false);
  readonly confirmDelete = signal(false);
  readonly notice = REVIEW_NOTICE;
  readonly sources = signal<ReviewPassage[]>([]);
  readonly sourceError = signal(false);
  readonly sourceLoading = signal(false);
  readonly chosen = signal<ReviewExcerpt[] | null>(null);
  readonly savedQuotes = computed(() => {
    if (this.chosen()) return this.chosen()!;
    const v = this.view();
    if (!v || v.readOnly || !this.sources().length) return [];
    return reviewHighlights(this.sources(), v.feedback, v.turns).slice(0, 3);
  });
  readonly recapOpen = signal(false);
  readonly editRecipient = signal(false);
  private emailAttempt?: { fingerprint: string; id: string };
  readonly recap = computed(() => {
    const v = this.view();
    return this.recapOpen() &&
      !this.choosingChat() &&
      v &&
      !v.readOnly &&
      v.state === 'ready' &&
      v.feedback.length
      ? v
      : null;
  });
  readonly queued = computed(() => ['queued', 'sending'].includes(this.view()?.emailStatus || ''));
  readonly resume = computed(() => {
    const v = this.view();
    return this.embedded() &&
      this.boardId() &&
      !this.fullReview() &&
      !this.recap() &&
      !this.choosingChat() &&
      v &&
      !v.readOnly &&
      v.state === 'ready'
      ? v
      : null;
  });
  readonly compactReview = computed(() => !!this.recap() || !!this.resume());
  readonly emailSent = computed(() =>
    ['accepted', 'delivered'].includes(this.view()?.emailStatus || ''),
  );
  readonly emailComplete = computed(
    () => this.queued() || (this.emailSent() && !this.editRecipient()),
  );
  readonly emailPending = computed(() => this.queued() || !!this.view()?.emailChecking);
  readonly emailLabel = computed(() => {
    const v = this.view();
    switch (v?.emailStatus) {
      case 'queued':
        return v.pendingVoices ? 'Saving voice transcript…' : 'Preparing recap…';
      case 'sending':
        return 'Sending email…';
      case 'accepted':
        return v.emailChecking ? 'Checking delivery…' : 'Sent to email provider';
      case 'delivered':
        return 'Delivered';
      case 'failed':
        return 'Email failed';
      case 'uncertain':
        return 'Delivery unconfirmed';
      default:
        return '';
    }
  });
  readonly requestedAt = computed(() => {
    const time = this.view()?.emailRequestedAt;
    return time
      ? new Date(time).toLocaleString(undefined, {
          month: 'short',
          day: 'numeric',
          hour: 'numeric',
          minute: '2-digit',
        })
      : '';
  });
  showRecap(open: boolean) {
    this.recapOpen.set(open);
    this.fullReview.set(!open);
    if (this.view()?.feedback.length && !this.sourceError()) void this.loadSources();
    if (!open && this.view()?.emailRequestedAt) void this.checkStatus();
    // Opening the email action always presents a fresh form after an old send.
    this.editRecipient.set(open && !this.emailPending());
    this.focusPanel();
  }
  showSaved() {
    this.fullReview.set(false);
    this.recapOpen.set(false);
    this.confirmDelete.set(false);
    this.focusPanel();
  }
  readonly targetPassage = signal('');
  toggleQuote(p: ReviewExcerpt) {
    if (this.savedQuotes().some((q) => q.id === p.id))
      this.chosen.set(this.savedQuotes().filter((q) => q.id !== p.id));
    else this.saveQuote(p);
  }
  saveQuote(p: ReviewExcerpt) {
    const others = this.savedQuotes().filter((q) => q.id !== p.id);
    if (others.length < MAX_REVIEW_QUOTES) this.chosen.set([...others, p]);
  }
  async loadSources() {
    const c = this.credential();
    if (!c || this.view()?.readOnly || this.sourceLoading() || this.sources().length) return;
    this.sourceError.set(false);
    this.sourceLoading.set(true);
    try {
      const { passages } = await this.api.sources(c);
      if (this.credential() === c && !this.destroyed) this.sources.set(passages);
    } catch {
      if (this.credential() === c) this.sourceError.set(true);
    } finally {
      if (this.credential() === c) this.sourceLoading.set(false);
    }
  }
  @HostListener('window:hashchange')
  focusExcerpt() {
    if (this.embedded() || !this.view()?.readOnly || typeof location === 'undefined') return;
    const id = new URLSearchParams(location.hash.slice(1)).get('passage') || '';
    this.targetPassage.set(id);
    if (!this.view()?.excerpts?.some((q) => q.id === id)) return;
    requestAnimationFrame(() => {
      const el = document.getElementById('excerpt-' + id);
      el?.focus({ preventScroll: true });
      el?.scrollIntoView({ block: 'center' });
    });
  }
  readonly summaryStale = computed(
    () => !!this.view()?.synthesis && this.view()!.synthesis!.turnCount < this.view()!.turns.length,
  );
  name = '';
  email = '';
  goal = '';
  pasted = '';
  consent = false;
  file: File | null = null;
  private abort = new AbortController();
  private destroyed = false;
  private timer?: ReturnType<typeof setTimeout>;
  private uploadUrl = '';
  private uploadCompleted = false;
  private waitingForHost = false;
  private previousFocus: HTMLElement | null = null;
  private focusPanel() {
    if (
      typeof requestAnimationFrame === 'undefined' ||
      !this.embedded() ||
      this.destroyed ||
      (this.talking() && !this.leaving())
    )
      return;
    requestAnimationFrame(() => {
      if (this.destroyed) return;
      const panel = this.element.nativeElement.querySelector<HTMLElement>('.backdrop');
      if (panel) panel.scrollTop = 0;
      this.element.nativeElement
        .querySelector<HTMLElement>('#review-title')
        ?.focus({ preventScroll: true });
    });
  }
  async ngOnInit() {
    this.busy.set(true);
    this.choosingChat.set(!!this.requestedAdvisor());
    if (typeof document !== 'undefined') {
      this.previousFocus = document.activeElement as HTMLElement;
    }
    try {
      await this.auth.waitForReady();
      this.name = this.auth.user() && !this.auth.user()!.isAnonymous ? this.auth.displayName() : '';
      this.email = this.auth.email();
      const id = this.route.snapshot.paramMap.get('sessionId');
      if (id && !this.embedded()) {
        const hash = new URLSearchParams(location.hash.slice(1));
        const key = hash.get('k') || '',
          receipt = hash.get('receipt');
        this.credential.set({ sessionId: id, key, version: 1, ...(receipt ? { receipt } : {}) });
        await this.refresh();
      } else if (!this.boardId()) {
        this.library.set(true);
        if (!this.auth.uid())
          throw new Error(
            'Sign in to see your saved reviews. Private links from your recap email also open without signing in.',
          );
        const result = await this.api.call<{
          reviews: Array<{
            sessionId: string;
            version: number;
            boardTitle: string;
            goal: string;
            filename: string;
          }>;
        }>('list');
        this.saved.set(result.reviews);
      } else {
        const stored = !this.startFresh() && this.sessions.get(this.boardId());
        if (stored) {
          this.credential.set(stored);
          try {
            await this.refresh();
          } catch (err) {
            if ((err as { code?: string })?.code !== 'functions/not-found') throw err;
            this.newReview();
            this.error.set('That private review has expired or is no longer available.');
          }
        }
      }
    } catch (err) {
      this.error.set(this.message(err));
    } finally {
      this.busy.set(false);
      this.poll();
      this.focusPanel();
      this.focusExcerpt();
    }
  }
  private uncertainResult(e: unknown) {
    const code = (e as { code?: string })?.code;
    return (
      code === 'functions/deadline-exceeded' ||
      code === 'functions/unavailable' ||
      code === 'functions/internal'
    );
  }
  private message(e: unknown) {
    if (this.uncertainResult(e)) {
      if (this.step() === 3)
        return 'Your document is saved. The advisor could not connect. Try opening the chat again.';
      if (this.step() === 2)
        return 'Your content was saved. We could not confirm whether it was read. Check the saved review to continue.';
      if ((e as { code?: string }).code === 'functions/internal')
        return 'The review service had a problem. Please try again.';
      if (this.credential())
        return 'The connection was interrupted. Check your review below before retrying.';
      return 'Could not reach the review service. Check your connection and try again.';
    }
    return e instanceof Error ? e.message : 'This step could not finish. Please try again.';
  }
  private async run(label: string, work: () => Promise<void>) {
    if (this.busy() || this.destroyed) return;
    clearTimeout(this.timer);
    this.busy.set(true);
    if (!this.view() || this.view()?.state !== 'ready') this.focusPanel();
    this.status.set(label);
    this.error.set('');
    try {
      await work();
    } catch (e) {
      this.error.set(this.message(e));
      this.focusPanel();
    } finally {
      if (!this.destroyed && this.credential() && !this.view()) {
        try {
          await this.refresh();
        } catch {}
      }
      this.busy.set(false);
      this.percent.set(null);
      this.step.set(0);
      this.progress.set(null);
      this.leaving.set(false);
      this.departing.set(null);
      this.destination.set(null);
      this.initialChat.set(false);
      this.poll();
    }
  }
  choose(event: Event) {
    const input = event.target as HTMLInputElement;
    if (input.files?.length) this.setFile(input.files);
    input.value = '';
  }
  drop(event: DragEvent) {
    event.preventDefault();
    if (event.dataTransfer?.files.length) this.setFile(event.dataTransfer.files);
  }
  private setFile(files: FileList) {
    if (this.busy()) return;
    this.file = null;
    this.error.set('');
    const file = files[0];
    if (files.length !== 1) {
      this.error.set('Choose one file per review.');
    } else if (!file.size) {
      this.error.set('This file is empty. Choose another file or paste the text.');
    } else if (
      file.size > 20 * 1024 * 1024 ||
      !/\.(pdf|docx|pptx|txt|md|png|jpe?g)$/i.test(file.name)
    ) {
      this.error.set('Choose PDF, DOCX, PPTX, TXT, Markdown, PNG, or JPG up to 20 MB.');
    } else if (file.name.length > 180) {
      this.error.set('Shorten the filename to 180 characters or fewer.');
    } else if (
      this.view() &&
      (file.name !== this.view()!.filename ||
        (this.view()!.bytes && file.size !== this.view()!.bytes))
    ) {
      this.error.set('Choose the same file, or start a new review for a different document.');
    } else {
      this.file = file;
    }
  }
  get fileSize() {
    const bytes = this.file?.size || 0;
    return bytes >= 1048576
      ? (bytes / 1048576).toFixed(1) + ' MB'
      : Math.ceil(bytes / 1024) + ' KB';
  }
  get hasSource() {
    return this.sourceMode() === 'file' ? !!this.file : this.pasted.trim().length >= 20;
  }
  async start() {
    if (this.busy() || this.credential() || !this.consent || !this.hasSource) return;
    if (this.sourceMode() === 'text') this.file = null;
    this.step.set(1);
    await this.run('Starting your private review…', async () => {
      const c = await this.api.call<ReviewCredential & { uploadUrl: string }>('create', {
        boardId: this.boardId(),
        name: this.name.trim() || 'Guest',
        goal: this.goal.trim() || DEFAULT_REVIEW_GOAL,
        consent: true,
        text: this.file ? '' : this.pasted,
        filename: this.file?.name || 'Project idea',
        bytes: this.file?.size || 0,
      });
      if (this.destroyed) return;
      const credential = { sessionId: c.sessionId, key: c.key, version: c.version };
      this.credential.set(credential);
      this.sessions.set(this.boardId(), credential);
      this.uploadUrl = c.uploadUrl;
      await this.uploadAndRead();
    });
  }
  private async uploadAndRead() {
    if (this.file && this.uploadUrl) {
      this.status.set('Uploading ' + this.file.name + '…');
      this.percent.set(0);
      await this.api.upload(
        this.file,
        this.uploadUrl,
        (n) => this.percent.set(n),
        this.abort.signal,
      );
      this.uploadUrl = '';
      this.uploadCompleted = true;
    }
    this.percent.set(null);
    this.step.set(2);
    this.status.set(
      this.file || this.view()?.bytes ? 'Reading your document…' : 'Reading your idea…',
    );
    const c = this.credential()!;
    let v: ReviewView;
    try {
      v = await this.api.advance(c, undefined, this.report);
    } catch (error) {
      if (!this.uncertainResult(error) || this.destroyed) throw error;
      // The reader can persist the source even if the callable response fails.
      // Check that same review before retrying any work or replacing its file.
      this.progress.set(null);
      this.status.set('Checking your saved review…');
      v = await this.api.read(c);
    }
    if (this.destroyed) return;
    this.applyView(v);
    this.waitingForHost = !!v.reading;
    if (v.state === 'ready') await this.enter(v.hostCardId);
  }
  async retryRead() {
    await this.run('Preparing your document…', async () => {
      if (this.needsUpload) {
        if (!this.file) throw new Error('Choose your original file again to retry the upload.');
        this.step.set(1);
        const ticket = await this.api.call<{ uploadUrl: string }>(
          'retryUpload',
          this.credential()!,
        );
        this.uploadUrl = ticket.uploadUrl;
      }
      try {
        await this.uploadAndRead();
      } catch (err) {
        await this.refresh().catch(() => {});
        throw err;
      }
    });
  }
  async refresh() {
    const c = this.credential();
    if (!c) return;
    const v = await this.api.read(c);
    if (this.destroyed || this.credential() !== c) return;
    this.applyView(v);
    if (this.waitingForHost && !v.reading) {
      this.waitingForHost = false;
      if (v.state === 'ready') {
        if (this.busy()) await this.enter(v.hostCardId);
        else await this.discuss(v.hostCardId);
      }
    }
  }
  get needsUpload() {
    return this.view()?.state === 'uploading' && !this.uploadCompleted;
  }
  private applyView(v: ReviewView) {
    if (
      v.sessionId !== this.credential()?.sessionId ||
      v.version !== this.credential()?.version ||
      (this.boardId() && this.boardId() !== v.boardId)
    ) {
      throw new Error('Reopen this document from its original board.');
    }
    if ((v.state === 'ready' && this.view()?.reading) || this.error().includes('Reconnecting'))
      this.error.set('');
    const first = !this.view() || this.view()?.sessionId !== v.sessionId;
    this.view.set(v);
    if (!v.readOnly && v.feedback.length && !this.sourceError() && !this.resume())
      void this.loadSources();
    if (!this.goal.trim()) this.goal = v.goal;
    if (first || !this.name) this.name = v.name;
    if (first && v.email) this.email = v.email;
    this.poll();
  }
  private async checkEmail() {
    const c = this.credential(),
      previous = this.view();
    if (!c || !previous) return;
    const update = await this.api.call<
      Pick<
        ReviewView,
        'emailStatus' | 'email' | 'emailRequestedAt' | 'emailChecking' | 'emailRequestId'
      >
    >('emailStatus', c);
    if (this.destroyed || this.credential() !== c || this.view() !== previous || this.busy())
      return;
    this.view.set({ ...previous, ...update });
    if (this.error().includes('Reconnecting')) this.error.set('');
    if (!this.emailPending() && this.fullReview()) await this.refresh();
  }
  private poll() {
    clearTimeout(this.timer);
    const v = this.view();
    if (this.destroyed || this.talking() || this.busy() || !v) return;
    const mail = this.emailPending();
    if (v.reading || mail || v.pendingVoices) {
      this.timer = setTimeout(
        async () => {
          try {
            if (mail && !v.pendingVoices) await this.checkEmail();
            else await this.refresh();
          } catch {
            if (!this.destroyed && !this.busy() && this.view() === v)
              this.error.set(
                mail
                  ? 'Reconnecting to check email delivery…'
                  : 'Connection interrupted. Reconnecting…',
              );
          } finally {
            this.poll();
          }
        },
        v.reading || this.queued() ? 2000 : v.emailChecking ? 5000 : 4000,
      );
    }
  }
  private async enter(cardId: string, voice = false, language?: BoardTranslationLanguage) {
    const v = this.view(),
      c = this.credential(),
      expert = v?.experts.find((x) => x.cardId === cardId);
    if (!v || !c || !expert || v.readOnly || v.state !== 'ready') return;
    this.initialChat.set(this.step() === 2);
    this.progress.set(null);
    this.transitionVoice.set(voice);
    this.destination.set(expert);
    this.leaving.set(false);
    this.step.set(3);
    this.focusPanel();
    this.status.set('Opening your chat with ' + expert.name + '…');
    let updated: ReviewView;
    try {
      updated = await this.api.advance(c, cardId, this.report);
    } catch (error) {
      if (!this.uncertainResult(error) || this.destroyed) throw error;
      // A dropped response can follow a successful, persisted advisor opening.
      updated = await this.api.read(c);
      if (!updated.turns.some((t) => t.cardId === cardId && t.role === 'agent')) throw error;
    }
    if (this.destroyed) return;
    this.applyView(updated);
    if (!updated.feedback.some((f) => f.cardId === cardId) || updated.state !== 'ready')
      throw new Error(
        'The advisor is not ready yet. Your document is saved. Try opening the chat again.',
      );
    this.recapOpen.set(false);
    void this.loadSources();
    this.advisor.set(expert);
    this.choosingChat.set(false);
    this.voiceArrival.set(voice);
    if (language) this.language.set(language);
    this.talking.set(true);
  }
  async discuss(cardId: string, voice = false, language?: BoardTranslationLanguage) {
    await this.run('Opening your discussion…', () => this.enter(cardId, voice, language));
  }
  changingAdvisor(cardId: string | null) {
    const next = this.view()?.experts.find((e) => e.cardId === cardId);
    this.departing.set(next ? this.advisor() : null);
    this.destination.set(next || null);
    this.leaving.set(!!next);
    if (next) this.focusPanel();
  }
  async transfer(event: {
    cardId: string;
    voice: boolean;
    language: BoardTranslationLanguage;
    handoff?: Array<{ role: 'user' | 'agent'; text: string }>;
  }) {
    this.departing.set(this.advisor());
    this.talking.set(false);
    this.handoff.set(event.handoff || []);
    await this.discuss(event.cardId, event.voice, event.language);
  }
  async finished() {
    this.talking.set(false);
    this.showRecap(true);
    await this.run('Saving your conversation…', () => this.refresh());
    if (this.summaryStale()) this.editRecipient.set(true);
  }
  async synthesis() {
    await this.run('Preparing your summary…', async () => {
      await this.api.call('synthesize', this.credential()!);
      await this.refresh();
    });
  }
  async sendEmail() {
    const v = this.recap(),
      email = this.email.trim().toLowerCase();
    if (!v || this.busy() || this.sourceLoading() || this.emailComplete()) return;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      this.error.set('Enter a valid email address.');
      return;
    }
    // Only the explicit email form submission opts the visitor in. Reuse
    // the request ID after a dropped response, including on a resend.
    const excerpts = this.savedQuotes().map((q) => ({
      id: q.id,
      start: q.start,
      length: q.text.length,
    }));
    const fingerprint = JSON.stringify([v.sessionId, email, excerpts]);
    if (this.emailAttempt?.fingerprint !== fingerprint)
      this.emailAttempt = { fingerprint, id: crypto.randomUUID() };
    const requestId = this.emailAttempt.id;
    await this.run('Requesting your email…', async () => {
      let result: { queued?: boolean; accepted?: boolean };
      try {
        result = await this.api.call('email', {
          ...this.credential()!,
          name: this.name.trim() || v.name || 'Guest',
          email,
          emailConsent: true,
          excerpts,
          requestId,
          retry: ['uncertain', 'accepted', 'delivered', 'failed'].includes(v.emailStatus),
        });
      } catch (error) {
        if (!this.uncertainResult(error)) throw error;
        await this.refresh().catch(() => {});
        if (this.view()?.emailRequestId === requestId && (this.queued() || this.emailSent())) {
          this.emailAttempt = undefined;
          this.editRecipient.set(false);
          return;
        }
        throw new Error(
          'We couldn’t confirm the request. Check your inbox or retry this same request.',
        );
      }
      if (!result.queued && !result.accepted)
        throw new Error('The email request could not be confirmed.');
      this.emailAttempt = undefined;
      this.editRecipient.set(false);
      this.view.update(
        (current) =>
          current && {
            ...current,
            email,
            emailStatus: result.accepted ? 'accepted' : 'queued',
            emailRequestedAt: Date.now(),
            emailRequestId: requestId,
            emailChecking: false,
          },
      );
      this.focusPanel();
    });
  }
  async remove() {
    await this.run('Deleting this private review and its document…', async () => {
      await this.api.call('delete', this.credential()!);
      this.newReview();
      if (!this.embedded()) this.error.set('This private review has been deleted.');
    });
  }
  newReview(keepSaved = false) {
    this.fullReview.set(false);
    this.credential.set(null);
    this.view.set(null);
    this.sources.set([]);
    this.chosen.set(null);
    this.recapOpen.set(false);
    this.sourceLoading.set(false);
    this.sourceError.set(false);
    this.file = null;
    this.uploadUrl = '';
    this.uploadCompleted = false;
    this.waitingForHost = false;
    this.pasted = '';
    this.consent = false;
    this.goal = '';
    this.error.set('');
    this.advisor.set(null);
    this.handoff.set([]);
    this.sourceMode.set('file');
    this.confirmDelete.set(false);
    this.emailAttempt = undefined;
    this.editRecipient.set(false);
    this.email = this.auth.email();
    clearTimeout(this.timer);
    if (this.boardId() && !keepSaved) this.sessions.set(this.boardId(), null);
    this.focusPanel();
  }
  transcript() {
    const v = this.view();
    if (!v) return;
    const blob = new Blob(
        [
          v.turns
            .map((t) => `${t.seq}. ${t.role === 'user' ? v.name : t.expert}: ${t.text}`)
            .join('\n\n'),
        ],
        { type: 'text/plain;charset=utf-8' },
      ),
      url = URL.createObjectURL(blob),
      a = document.createElement('a');
    a.href = url;
    a.download = 'mastermind-review-transcript.txt';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  readonly sourceOnly = computed(() =>
    !!this.view()?.feedback.some(f => f.cardId === this.advisor()?.cardId && f.sourceOnly));
  get opening() {
    if (this.sourceOnly()) return 'Your content is ready. What would you like to discuss?';
    const v = this.view(),
      a = this.advisor(),
      f = v?.feedback.find((x) => x.cardId === a?.cardId);
    return f?.perspective || 'Welcome back. Let’s continue reviewing your project.';
  }
  get advisorTurns() {
    const id = this.advisor()?.cardId;
    const feedback = this.view()?.feedback.find((f) => f.cardId === id);
    return (
      this.view()
        ?.turns.filter((t) => t.cardId === id)
        .map((t) =>
          t.id === 'opening_' + id && !t.citations ? { ...t, citations: feedback?.citations } : t,
        ) || []
    );
  }
  async checkStatus() {
    await this.run('Checking the saved review…', () => this.refresh());
  }
  async copyLink() {
    const c = this.credential();
    if (c)
      try {
        await navigator.clipboard.writeText(
          `${location.origin}/mastermind-review/${c.sessionId}#k=${c.key}`,
        );
        this.status.set('Private review link copied. Keep this link safe.');
      } catch {
        this.error.set('Your browser could not copy the private link.');
      }
  }
  dismiss() {
    if (!this.busy() && !this.leaving()) {
      this.talking.set(false);
      this.onDismiss()();
    }
  }
  @HostListener('keydown', ['$event']) keydown(e: KeyboardEvent) {
    if (this.embedded() && (!this.talking() || this.leaving())) {
      if (e.key === 'Escape') this.dismiss();
      if (e.key === 'Tab') trapCardDialogFocus(e, this.element.nativeElement);
    }
  }
  ngOnDestroy() {
    this.destroyed = true;
    this.abort.abort();
    clearTimeout(this.timer);
    this.previousFocus?.focus();
  }
}
