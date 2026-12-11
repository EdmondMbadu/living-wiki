import {
  Component,
  ElementRef,
  HostListener,
  OnDestroy,
  OnInit,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AuthService } from '../auth.service';
import { CardProgress } from '../card-progress/card-progress';
import { TalkingCardConversationComponent } from '../talking-card-conversation/talking-card-conversation';
import type { BoardTranslationLanguage } from '../boards/board-translation';
import { trapCardDialogFocus } from '../boards/card-dialog-focus';
import {
  interviewEmail,
  interviewNotice,
  type InterviewCredential,
  type InterviewSettings,
} from '../../../functions/src/interview-model';
import { InterviewService, type InterviewView } from './interview.service';

@Component({
  selector: 'app-interview-guest',
  imports: [FormsModule, CardProgress, TalkingCardConversationComponent],
  templateUrl: './interview-guest.html',
  styleUrl: './interview.css',
})
export class InterviewGuest implements OnInit, OnDestroy {
  readonly boardId = input.required<string>();
  readonly cardId = input.required<string>();
  readonly atlasId = input.required<string>();
  readonly hostName = input.required<string>();
  readonly hostImage = input('');
  readonly settings = input.required<InterviewSettings>();
  readonly contentLanguage = input<BoardTranslationLanguage>('en');
  readonly publicVoiceCredits = input(false);
  readonly closed = output<void>();
  private readonly api = inject(InterviewService);
  private readonly auth = inject(AuthService);
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);
  readonly credential = signal<InterviewCredential | null>(null);
  readonly view = signal<InterviewView | null>(null);
  readonly effectiveSettings = computed(() => this.view()?.settings || this.settings());
  readonly notice = computed(() => interviewNotice(this.effectiveSettings()));
  readonly restoring = signal(true);
  readonly talking = signal(false);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly operation = signal('Saving your interview…');
  readonly missing = signal<Array<{ id: string; text: string }>>([]);
  name = '';
  email = '';
  consent = false;
  emailConsent = false;
  correction = '';
  nameTouched = false;
  emailTouched = false;
  readonly accountName = computed(() =>
    this.auth.user() && !this.auth.user()!.isAnonymous ? this.auth.displayName().trim() : '',
  );
  readonly accountEmail = computed(() =>
    this.auth.user() && !this.auth.user()!.isAnonymous ? this.auth.email().trim() : '',
  );
  readonly confirmDelete = signal(false);
  private pollStopped = false;
  private destroyed = false;
  private timer?: ReturnType<typeof setTimeout>;
  private correctionId = '';
  constructor() {
    effect(() => {
      const name = this.accountName(),
        email = this.accountEmail();
      if (!this.nameTouched && !this.credential()) this.name = name;
      if (!this.emailTouched && !this.credential()) this.email = email;
    });
  }
  private storageKey() {
    return `livingwiki:interview:${this.boardId()}:${this.cardId()}:${this.auth.uid() || 'guest'}`;
  }
  async ngOnInit() {
    await this.auth.waitForReady();
    if (this.destroyed) return;
    try {
      const raw = sessionStorage.getItem(this.storageKey());
      if (raw) {
        const credential = JSON.parse(raw) as InterviewCredential;
        const view = await this.api.readAll(credential);
        if (this.destroyed) return;
        this.credential.set(credential);
        this.accept(view);
        if (view.status === 'submitted') this.schedulePoll();
      }
    } catch {
      try {
        sessionStorage.removeItem(this.storageKey());
      } catch {}
    } finally {
      this.restoring.set(false);
    }
  }
  private accept(view: InterviewView) {
    this.view.set(view);
    this.name = view.name;
    if (view.email) this.email = view.email;
  }
  async start() {
    if (this.busy() || !this.name.trim() || !this.consent) return;
    this.busy.set(true);
    this.error.set('');
    this.operation.set('Preparing your private interview…');
    const storageKey = this.storageKey();
    try {
      const credential = await this.api.create(
        this.boardId(),
        this.cardId(),
        this.name.trim(),
        this.contentLanguage(),
      );
      this.credential.set({ sessionId: credential.sessionId, key: credential.key });
      try {
        sessionStorage.setItem(storageKey, JSON.stringify(this.credential()));
      } catch {}
      if (this.destroyed) return;
      this.accept(await this.api.readAll(this.credential()!));
      this.talking.set(true);
    } catch (e) {
      this.error.set(this.message(e));
    } finally {
      this.busy.set(false);
    }
  }
  continue() {
    if (this.view()?.status === 'draft' && !this.busy()) {
      this.error.set('');
      this.talking.set(true);
    }
  }
  async finished(value: { interrupted: boolean; language: string }) {
    this.talking.set(false);
    const credential = this.credential();
    if (!credential) return;
    this.busy.set(true);
    this.operation.set('Saving your interview and preparing your recap…');
    this.error.set('');
    try {
      await this.api.language(credential, value.language);
      this.accept(await this.api.readAll(credential));
      if (this.view()!.turns.some((t) => t.role === 'user')) await this.prepare();
    } catch (e) {
      this.error.set(this.message(e));
    } finally {
      this.busy.set(false);
    }
  }
  async prepare() {
    const credential = this.credential();
    if (!credential) return;
    this.error.set('');
    this.operation.set('Summarizing your saved answers…');
    this.busy.set(true);
    try {
      await this.api.prepare(credential);
      this.accept(await this.api.readAll(credential));
    } catch (e) {
      this.error.set(this.message(e));
    } finally {
      this.busy.set(false);
    }
  }
  async addCorrection() {
    const credential = this.credential();
    if (!credential || !this.correction.trim() || this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    this.operation.set('Saving your correction…');
    this.correctionId ||= crypto.randomUUID();
    try {
      await this.api.correction(credential, this.correction, this.correctionId);
      this.correction = '';
      this.correctionId = '';
      await this.prepare();
    } catch (e) {
      this.error.set(this.message(e));
    } finally {
      this.busy.set(false);
    }
  }
  canSubmit() {
    return (
      !!this.name.trim() &&
      !!interviewEmail(this.email) &&
      this.emailConsent &&
      !this.correction.trim() &&
      !!this.view()?.summary &&
      this.view()?.summaryState === 'ready' &&
      !this.busy()
    );
  }
  async submit() {
    const credential = this.credential();
    if (!credential || !this.canSubmit()) return;
    this.busy.set(true);
    this.error.set('');
    this.missing.set([]);
    this.operation.set('Submitting your interview and queuing your recap email…');
    try {
      await this.api.submit(credential, this.name.trim(), this.email.trim());
      this.accept(await this.api.readAll(credential));
      this.schedulePoll();
    } catch (e) {
      const details = (
        e as { details?: { missingQuestions?: Array<{ id: string; text: string }> } }
      ).details;
      this.missing.set(details?.missingQuestions || []);
      this.error.set(this.message(e));
    } finally {
      this.busy.set(false);
    }
  }
  async retry() {
    if (this.busy() || !this.credential()) return;
    this.busy.set(true);
    this.error.set('');
    try {
      await this.api.call('retry', this.credential()!);
      this.accept(await this.api.readAll(this.credential()!));
      this.schedulePoll();
    } catch (e) {
      this.error.set(this.message(e));
    } finally {
      this.busy.set(false);
    }
  }
  async remove() {
    if (!this.confirmDelete() || !this.credential() || this.busy()) return;
    this.busy.set(true);
    try {
      await this.api.call('remove', this.credential()!);
      try {
        sessionStorage.removeItem(this.storageKey());
      } catch {}
      clearTimeout(this.timer);
      this.credential.set(null);
      this.view.set(null);
      this.closed.emit();
    } catch (e) {
      this.error.set(this.message(e));
    } finally {
      this.busy.set(false);
    }
  }
  async refresh() {
    if (!this.credential() || this.busy()) return;
    this.busy.set(true);
    try {
      this.accept(await this.api.readAll(this.credential()!));
    } catch (e) {
      if (/not-found|permission-denied/.test(String((e as { code?: string }).code)))
        this.pollStopped = true;
      this.error.set(this.message(e));
    } finally {
      this.busy.set(false);
    }
  }
  private schedulePoll() {
    clearTimeout(this.timer);
    if (this.pollStopped) return;
    if (this.destroyed || ['sent', 'failed', 'uncertain'].includes(this.view()?.emailStatus || ''))
      return;
    this.timer = setTimeout(async () => {
      if (this.destroyed) return;
      await this.refresh();
      this.schedulePoll();
    }, 5000);
  }
  emailLabel() {
    switch (this.view()?.emailStatus) {
      case 'sent':
        return 'Your recap was sent';
      case 'failed':
        return 'Recap email could not be sent';
      case 'uncertain':
        return 'Email confirmation is unavailable';
      case 'sending':
        return 'Sending your recap…';
      default:
        return 'Your recap email is queued';
    }
  }
  question(id: string) {
    return this.effectiveSettings().questions.find((q) => q.id === id)?.text || id;
  }
  download() {
    const turns = this.view()?.turns || [];
    const text = turns
      .map((t) => `${t.role === 'user' ? this.name : this.hostName()}: ${t.text}`)
      .join('\n\n');
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' })),
      a = document.createElement('a');
    a.href = url;
    a.download = 'livingwiki-interview-transcript.txt';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
  dismiss() {
    if (!this.busy()) this.closed.emit();
  }
  @HostListener('document:keydown', ['$event'])
  keydown(event: KeyboardEvent) {
    if (this.talking()) return;
    if (event.key === 'Escape' && !this.busy()) {
      event.preventDefault();
      this.dismiss();
    } else if (event.key === 'Tab') {
      const root = this.element.nativeElement.querySelector<HTMLElement>('.dialog');
      if (root) trapCardDialogFocus(event, root);
    }
  }
  private message(e: unknown) {
    return (e as { message?: string })?.message || 'Your interview is saved. Please try again.';
  }
  ngOnDestroy() {
    this.destroyed = true;
    clearTimeout(this.timer);
  }
}
