import {
  Component,
  ElementRef,
  HostListener,
  OnDestroy,
  OnInit,
  computed,
  inject,
  input,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { AuthService } from '../auth.service';
import { CardProgress } from '../card-progress/card-progress';
import { TalkingCardConversationComponent } from '../talking-card-conversation/talking-card-conversation';
import { trapCardDialogFocus } from '../boards/card-dialog-focus';
import { MastermindService } from './mastermind.service';
import {
  REVIEW_NOTICE,
  type ReviewCredential,
  type ReviewExpert,
  type ReviewView,
} from '../../../functions/src/mastermind-model';
import type { BoardTranslationLanguage } from '../boards/board-translation';
@Component({
  selector: 'app-mastermind-workspace',
  imports: [FormsModule, CardProgress, TalkingCardConversationComponent],
  templateUrl: './mastermind-workspace.html',
  styleUrl: './mastermind.css',
})
export class MastermindWorkspace implements OnInit, OnDestroy {
  readonly boardId = input('');
  readonly embedded = input(false);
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
  readonly sources = signal<Array<{ id: string; location: string; text: string }>>([]);
  readonly summaryStale = computed(
    () => !!this.view()?.synthesis && this.view()!.synthesis!.turnCount < this.view()!.turns.length,
  );
  name = '';
  email = '';
  goal = '';
  pasted = '';
  consent = false;
  emailConsent = false;
  file: File | null = null;
  private abort = new AbortController();
  private destroyed = false;
  private timer?: ReturnType<typeof setTimeout>;
  private uploadUrl = '';
  private previousFocus: HTMLElement | null = null;
  private key() {
    return `livingwiki:mastermind:${this.boardId()}:${this.auth.uid() || 'guest'}`;
  }
  async ngOnInit() {
    this.busy.set(true);
    if (typeof document !== 'undefined') {
      this.previousFocus = document.activeElement as HTMLElement;
      queueMicrotask(() =>
        this.element.nativeElement.querySelector<HTMLElement>('button,input')?.focus(),
      );
    }
    try {
      await this.auth.waitForReady();
      this.name = this.auth.user() && !this.auth.user()!.isAnonymous ? this.auth.displayName() : '';
      this.email = this.auth.email();
      const id = this.route.snapshot.paramMap.get('sessionId');
      if (id && !this.embedded()) {
        const key = new URLSearchParams(location.hash.slice(1)).get('k') || '';
        this.credential.set({ sessionId: id, key, version: 1 });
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
        try {
          const stored = sessionStorage.getItem(this.key());
          if (stored) {
            this.credential.set(JSON.parse(stored));
            await this.refresh();
          }
        } catch {
          this.credential.set(null);
          sessionStorage.removeItem(this.key());
        }
      }
    } catch (err) {
      this.error.set(this.message(err));
    } finally {
      this.busy.set(false);
    }
  }
  private message(e: unknown) {
    return e instanceof Error
      ? e.message
      : 'This step could not finish. Your review remains saved; please retry.';
  }
  private async run(label: string, work: () => Promise<void>) {
    if (this.busy()) return;
    this.busy.set(true);
    this.status.set(label);
    this.error.set('');
    try {
      await work();
    } catch (e) {
      this.error.set(this.message(e));
    } finally {
      if (this.credential() && !this.view()) {
        try {
          await this.refresh();
        } catch {}
      }
      this.busy.set(false);
      this.percent.set(null);
    }
  }
  choose(event: Event) {
    this.setFile((event.target as HTMLInputElement).files?.[0] || null);
  }
  drop(event: DragEvent) {
    event.preventDefault();
    this.setFile(event.dataTransfer?.files[0] || null);
  }
  private setFile(file: File | null) {
    if (this.busy()) return;
    this.error.set('');
    if (
      file &&
      (file.size > 20 * 1024 * 1024 || !/\.(pdf|docx|pptx|txt|md|png|jpe?g)$/i.test(file.name))
    ) {
      this.error.set('Choose PDF, DOCX, PPTX, TXT, Markdown, PNG, or JPG up to 20 MB.');
      return;
    }
    this.file = file;
  }
  async start() {
    if (
      !this.name.trim() ||
      !this.goal.trim() ||
      !this.consent ||
      (!this.file && !this.pasted.trim())
    )
      return;
    await this.run('Preparing your private review…', async () => {
      const c = await this.api.call<ReviewCredential & { uploadUrl: string }>('create', {
        boardId: this.boardId(),
        name: this.name,
        goal: this.goal,
        consent: true,
        text: this.file ? '' : this.pasted,
        filename: this.file?.name || 'Project idea',
        bytes: this.file?.size || 0,
      });
      this.credential.set({ sessionId: c.sessionId, key: c.key, version: c.version });
      this.uploadUrl = c.uploadUrl;
      try {
        sessionStorage.setItem(this.key(), JSON.stringify(this.credential()));
      } catch {}
      await this.uploadAndRead();
    });
    if (this.view()?.state === 'ready' && !this.error())
      await this.discuss(this.view()!.hostCardId);
  }
  private async uploadAndRead() {
    if (this.file && this.uploadUrl) {
      this.status.set('Uploading your document privately…');
      this.percent.set(0);
      await this.api.upload(
        this.file,
        this.uploadUrl,
        (n) => this.percent.set(n),
        this.abort.signal,
      );
      this.uploadUrl = '';
    }
    this.percent.set(null);
    this.status.set('Reading your source and preparing the shared project brief…');
    await this.api.call('ingest', this.credential()!);
    await this.refresh();
  }
  async retryRead() {
    await this.run('Preparing your document…', async () => {
      if (this.view()?.state === 'uploading') {
        if (!this.file) throw new Error('Choose your original file again to retry the upload.');
        const ticket = await this.api.call<{ uploadUrl: string }>(
          'retryUpload',
          this.credential()!,
        );
        this.uploadUrl = ticket.uploadUrl;
      }
      await this.uploadAndRead();
    });
    if (this.view()?.state === 'ready' && !this.error() && !this.view()?.feedback.length)
      await this.discuss(this.view()!.hostCardId);
  }
  async refresh() {
    if (!this.credential()) return;
    const v = await this.api.read(this.credential()!);
    if (this.destroyed) return;
    this.view.set(v);
    if (!this.goal) this.goal = v.goal;
    this.name = v.name;
    if (v.email) this.email = v.email;
    this.poll();
  }
  private poll() {
    clearTimeout(this.timer);
    if (this.destroyed) return;
    const v = this.view();
    if (
      v &&
      (['queued', 'sending'].includes(v.emailStatus) ||
        (v as ReviewView & { pendingVoices?: number }).pendingVoices)
    ) {
      this.timer = setTimeout(() => {
        void this.refresh().catch(() =>
          this.error.set('Connection interrupted. Use Refresh to check the saved review.'),
        );
      }, 4000);
    }
  }
  async discuss(cardId: string, voice = false, language?: BoardTranslationLanguage) {
    const v = this.view(),
      c = this.credential(),
      expert = v?.experts.find((x) => x.cardId === cardId);
    if (!v || !c || !expert || v.readOnly) return;
    await this.run(`Preparing ${expert.name}’s independent perspective…`, async () => {
      await this.api.feedback(c, cardId);
      await this.api.call('enter', { ...c, cardId });
      await this.refresh();
      this.advisor.set(expert);
      this.voiceArrival.set(voice);
      if (language) this.language.set(language);
      this.talking.set(true);
    });
  }
  async transfer(event: { cardId: string; voice: boolean; language: BoardTranslationLanguage;handoff?:Array<{role:'user'|'agent';text:string}> }) {
    this.talking.set(false);
    this.handoff.set(event.handoff || []);
    await this.discuss(event.cardId, event.voice, event.language);
  }
  async finished() {
    this.talking.set(false);
    await this.run('Saving your review discussion…', () => this.refresh());
    if (this.view()?.feedback.length && !this.view()?.pendingVoices && !this.error())
      await this.synthesis();
  }
  async synthesis() {
    await this.run(
      'Bringing the team’s perspectives and your full discussion together…',
      async () => {
        await this.api.call('synthesize', this.credential()!);
        await this.refresh();
      },
    );
  }
  async sendEmail(retry = false) {
    if (!this.emailConsent) return;
    await this.run('Queueing your personal recap email…', async () => {
      await this.api.call('email', {
        ...this.credential()!,
        name: this.name,
        email: this.email,
        emailConsent: true,
        retry,
      });
      await this.refresh();
    });
  }
  async inspect(cardId: string) {
    await this.run('Opening the source references…', async () => {
      const result = await this.api.call<{
        passages: Array<{ id: string; location: string; text: string }>;
      }>('lookup', { ...this.credential()!, cardId, question: this.goal });
      this.sources.set(result.passages);
    });
  }
  async remove() {
    await this.run('Deleting this private review and its document…', async () => {
      await this.api.call('delete', this.credential()!);
      try {
        sessionStorage.removeItem(this.key());
      } catch {}
      this.credential.set(null);
      this.view.set(null);
      this.confirmDelete.set(false);
      if (!this.embedded()) this.error.set('This private review has been deleted.');
    });
  }
  newReview() {
    this.credential.set(null);
    this.view.set(null);
    this.sources.set([]);
    this.file = null;
    this.uploadUrl = '';
    this.pasted = '';
    this.consent = false;
    try {
      sessionStorage.removeItem(this.key());
    } catch {}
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
  get opening() {
    const v = this.view(),
      a = this.advisor(),
      f = v?.feedback.find((x) => x.cardId === a?.cardId);
    return f?.perspective || 'Welcome back. Let’s continue reviewing your project.';
  }
  get advisorTurns() {
    return this.view()?.turns.filter((t) => t.cardId === this.advisor()?.cardId) || [];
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
    if (!this.busy()) {
      this.talking.set(false);
      this.onDismiss()();
    }
  }
  @HostListener('keydown', ['$event']) keydown(e: KeyboardEvent) {
    if (this.embedded() && !this.talking()) {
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
