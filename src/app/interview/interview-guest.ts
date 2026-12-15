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
  interviewWelcome,
  choicesFor,
  type InterviewTurn,
  type SavedResponse,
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
        this.credential.set(credential);
        const view = await this.api.readAll(credential);
        if (this.destroyed) return;
        this.credential.set(credential);
        this.accept(view);
        if (
          view.status === 'draft' &&
          this.quick() &&
          view.questionIndex < view.settings.questions.length
        )
          this.go(view.questionIndex);
        this.schedulePoll();
      }
    } catch (e) {
      if (
        !/not-found|permission-denied/.test(String((e as { code?: string }).code)) &&
        this.credential()
      ) {
        this.error.set('Couldn’t open the saved interview. Retry to continue.');
        return;
      }
      this.credential.set(null);
      try {
        sessionStorage.removeItem(this.storageKey());
      } catch {}
    } finally {
      this.restoring.set(false);
      if (!this.destroyed && !this.credential() && typeof window !== 'undefined')
        this.listen(this.welcome());
    }
  }
  private accept(view: InterviewView) {
    this.view.set(view);
    this.name = view.name;
    if (view.email) this.email = view.email;
  }
  async start() {
    if (this.settings().unnamed) this.name = 'Guest';
    if (this.busy() || !this.name.trim() || !this.consent || this.credential()) return;
    this.stopAudio();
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
      if (this.quick()) this.go(0);
      else this.talking.set(true);
    } catch (e) {
      this.error.set(this.message(e));
    } finally {
      this.busy.set(false);
    }
  }
  continue() {
    if (this.view()?.status === 'draft' && !this.busy()) {
      this.error.set('');
      clearTimeout(this.timer);
      this.talking.set(true);
    }
  }
  readonly quick = computed(() => this.effectiveSettings().mode === 'quick');
  readonly policy = computed(() =>
    this.effectiveSettings().unnamed
      ? 'disabled'
      : this.effectiveSettings().emailPolicy || 'optional',
  );
  readonly welcome = computed(() => interviewWelcome(this.effectiveSettings()));
  readonly position = signal<number | null>(null);
  readonly prompt = computed(() => this.effectiveSettings().questions[this.position() ?? -1]);
  readonly options = computed(() => (this.prompt() ? choicesFor(this.prompt()) : []));
  readonly selected = signal<number[]>([]);
  readonly editing = signal('');
  readonly saved = signal(false);
  readonly playback = signal<'idle' | 'loading' | 'playing' | 'blocked' | 'ended' | 'failed'>(
    'idle',
  );
  private editToken?: { payload: string; id: string };
  private player?: HTMLAudioElement;
  private utterance?: SpeechSynthesisUtterance;
  private voiceRun = 0;
  private voiceTimer?: ReturnType<typeof setTimeout>;
  private narration?: { key: string; url: Promise<string> };
  private revisiting = false;
  response = '';
  editText = '';
  async listen(text: string) {
    if (this.busy() || this.destroyed) return;
    if (this.playback() === 'loading' || this.playback() === 'playing') {
      this.stopAudio();
      return;
    }
    const run = ++this.voiceRun;
    const lang = this.contentLanguage();
    const key = JSON.stringify([this.atlasId(), lang, text]);
    this.playback.set('loading');
    // The welcome never holds up the form. Use the device voice on a slow or unavailable connection.
    const fallback = () => {
      if (run !== this.voiceRun) return;
      this.stopAudio();
      this.speakLocally(text, lang);
    };
    this.voiceTimer = setTimeout(fallback, 4500);
    try {
      if (this.narration?.key !== key) {
        const url = this.api.narration(this.atlasId(), text, lang);
        this.narration = { key, url };
        void url.catch(() => {
          if (this.narration?.url === url) this.narration = undefined;
        });
      }
      const url = await this.narration.url;
      if (run !== this.voiceRun) return;
      if (!url) return fallback();
      const player = (this.player = new Audio(url));
      player.onended = () => {
        if (run === this.voiceRun) this.stopAudio('ended');
      };
      player.onerror = () => {
        if (run !== this.voiceRun) return;
        this.narration = undefined;
        if (this.playback() === 'playing') this.stopAudio('failed');
        else fallback();
      };
      await player.play();
      if (run !== this.voiceRun) return;
      clearTimeout(this.voiceTimer);
      this.playback.set('playing');
    } catch (error) {
      if (run !== this.voiceRun) return;
      if ((error as Error)?.name === 'NotAllowedError') this.stopAudio('blocked');
      else fallback();
    }
  }
  private speakLocally(text: string, lang: string) {
    try {
      const speech = (this.utterance = new SpeechSynthesisUtterance(text));
      speech.lang = lang;
      this.playback.set('loading');
      this.voiceTimer = setTimeout(() => this.stopAudio('blocked'), 3000);
      speech.onstart = () => {
        if (this.utterance !== speech) return;
        clearTimeout(this.voiceTimer);
        this.playback.set('playing');
      };
      speech.onend = () => {
        if (this.utterance === speech) this.stopAudio('ended');
      };
      speech.onerror = (event) => {
        if (this.utterance === speech)
          this.stopAudio(event.error === 'not-allowed' ? 'blocked' : 'failed');
      };
      window.speechSynthesis.speak(speech);
    } catch {
      this.stopAudio('failed');
    }
  }
  private stopAudio(state: 'idle' | 'blocked' | 'ended' | 'failed' = 'idle') {
    ++this.voiceRun;
    clearTimeout(this.voiceTimer);
    if (this.player) {
      this.player.onended = this.player.onerror = null;
      this.player.pause();
      this.player = undefined;
    }
    if (this.utterance) {
      this.utterance = undefined;
      if (state === 'idle' || state === 'blocked') window.speechSynthesis?.cancel();
    }
    this.playback.set(state);
  }
  private top() {
    if (typeof requestAnimationFrame !== 'undefined')
      requestAnimationFrame(() => {
        const panel = this.element.nativeElement.querySelector<HTMLElement>('.dialog');
        if (panel) {
          panel.scrollTop = 0;
          panel.querySelector<HTMLElement>('h1')?.focus({ preventScroll: true });
        }
      });
  }
  go(index: number, review = false) {
    if (this.busy() && this.position() !== null) return;
    const q = this.effectiveSettings().questions[index];
    if (!q) return;
    const prior = this.view()?.responses?.[q.id];
    this.revisiting = review;
    this.response = prior && !prior.skipped ? prior.text : '';
    this.selected.set(prior?.selections || []);
    this.position.set(index);
    this.error.set('');
    this.top();
  }
  choose(index: number) {
    if (this.busy()) return;
    if (this.prompt()?.kind === 'multiple') {
      this.selected.update((values) =>
        values.includes(index) ? values.filter((i) => i !== index) : [...values, index],
      );
    } else {
      this.selected.set([index]);
      void this.saveAnswer();
    }
  }
  edit(turn: InterviewTurn) {
    if (turn.role !== 'user' || this.view()?.status !== 'draft' || this.busy()) return;
    this.editText = turn.text;
    this.editing.set(turn.id);
    this.error.set('');
  }
  async saveAnswer(skip = false) {
    const c = this.credential(),
      v = this.view(),
      q = this.prompt();
    if (!c || !v || v.status !== 'draft' || this.busy() || (!q && !this.editing())) return;
    const payload = q
      ? { questionId: q.id, skip, selections: this.selected(), text: this.response }
      : { turnId: this.editing(), text: this.editText };
    const key = JSON.stringify([v.revision, payload]);
    if (key !== this.editToken?.payload) this.editToken = { payload: key, id: crypto.randomUUID() };
    this.busy.set(true);
    this.error.set('');
    this.operation.set('Saving your answer…');
    let next = -1;
    try {
      const result = await this.api.call<{
        revision: number;
        response?: SavedResponse;
        questionIndex: number;
      }>('saveResponse', { ...c, ...payload, revision: v.revision, requestId: this.editToken.id });
      if (q && result.response) {
        const a = result.response;
        const responses = { ...v.responses, [q.id]: a };
        const turns = v.settings.questions.flatMap((item) =>
          responses[item.id]
            ? [
                { id: 'prompt_' + item.id, role: 'agent' as const, text: item.text },
                { id: 'answer_' + item.id, role: 'user' as const, text: responses[item.id].text },
              ]
            : [],
        );
        this.view.set({
          ...v,
          revision: result.revision,
          questionIndex: result.questionIndex,
          responses,
          turns,
          turnCount: turns.length,
        });
        next = this.revisiting ? -1 : this.position()! + 1;
        this.position.set(null);
      } else {
        this.view.set({
          ...v,
          revision: result.revision,
          summary: null,
          summaryState: 'pending',
          turns: v.turns.map((t) =>
            t.id === this.editing() ? { ...t, text: this.editText.trim() } : t,
          ),
        });
        this.editing.set('');
      }
      this.saved.set(true);
      if (v.transcriptStatus === 'verified') this.schedulePoll();
      this.editToken = undefined;
      if (q && next >= 0 && next < v.settings.questions.length) this.go(next);
      else if (q) this.top();
    } catch (e) {
      this.error.set(this.message(e));
      this.revealError();
    } finally {
      this.busy.set(false);
    }
  }
  async finished(value: { interrupted: boolean; language: string }) {
    this.talking.set(false);
    const c = this.credential();
    if (!c) return;
    this.busy.set(true);
    this.error.set('');
    this.operation.set('Opening your transcript…');
    try {
      if (value.language !== this.view()?.language)
        await this.api.language(c, value.language).catch(() => {});
      this.accept(await this.api.readAll(c));
      this.schedulePoll();
    } catch (e) {
      this.error.set(this.message(e));
    } finally {
      this.busy.set(false);
      this.top();
    }
  }
  canSubmit(withEmail: boolean) {
    const v = this.view();
    return (
      !!v &&
      v.status === 'draft' &&
      v.transcriptStatus !== 'syncing' &&
      !this.editing() &&
      !this.busy() &&
      !!this.name.trim() &&
      (withEmail
        ? this.policy() !== 'disabled' && !!interviewEmail(this.email)
        : this.policy() !== 'required') &&
      (this.quick()
        ? v.questionIndex >= v.settings.questions.length
        : v.turns.some((t) => t.role === 'user'))
    );
  }
  async submit(withEmail: boolean) {
    const c = this.credential(),
      v = this.view();
    if (!c || !v || !this.canSubmit(withEmail)) return;
    this.busy.set(true);
    this.error.set('');
    this.missing.set([]);
    this.operation.set('Confirming your responses…');
    try {
      const email = withEmail ? this.email.trim() : '';
      const result = await this.api.submit(c, this.name.trim(), email, v.revision);
      if (result?.alreadySubmitted) {
        this.accept(await this.api.readAll(c));
        this.schedulePoll();
        this.top();
        return;
      }
      this.accept({
        ...v,
        status: 'submitted',
        email,
        emailStatus: withEmail ? 'queued' : 'not_requested',
      });
      this.schedulePoll();
      this.top();
    } catch (e) {
      const missing =
        (e as { details?: { missingQuestions?: Array<{ id: string; text: string }> } }).details
          ?.missingQuestions || [];
      this.missing.set(missing);
      const current = await this.api.readAll(c).catch(() => null);
      if (current) this.accept(current);
      if (current?.status !== 'submitted') this.error.set(this.message(e));
      this.schedulePoll();
      if (current?.status === 'submitted') this.top();
      else this.revealError();
    } finally {
      this.busy.set(false);
    }
  }
  private revealError() {
    requestAnimationFrame(() =>
      this.element.nativeElement
        .querySelector<HTMLElement>('.error')
        ?.scrollIntoView({ block: 'nearest' }),
    );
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
  private attempts = 0;
  async refresh(background = false) {
    const c = this.credential();
    if (!c || this.busy() || this.talking() || this.editing()) return;
    if (!background) {
      this.operation.set('Refreshing your interview…');
      this.busy.set(true);
    }
    const before = this.view();
    try {
      if (before?.transcriptStatus === 'syncing') await this.api.call('sync', c).catch(() => {});
      const v = await this.api.readAll(c);
      if (this.destroyed || this.view() !== before || this.talking() || this.editing()) return;
      this.accept(v);
      this.error.set('');
      if (this.quick() && v.status === 'draft' && v.questionIndex < v.settings.questions.length) {
        this.position.set(null);
        this.go(v.questionIndex);
      }
    } catch (e) {
      if (/not-found|permission-denied/.test(String((e as { code?: string }).code)))
        this.pollStopped = true;
      this.error.set(this.message(e));
    } finally {
      if (!background) this.busy.set(false);
      this.schedulePoll();
    }
  }
  private schedulePoll() {
    clearTimeout(this.timer);
    const v = this.view();
    if (this.destroyed || this.pollStopped || !v || this.talking()) return;
    if (
      v.status === 'draft'
        ? v.transcriptStatus !== 'syncing' &&
          !(v.transcriptStatus === 'verified' && v.summaryState === 'pending')
        : ['sent', 'failed', 'uncertain', 'not_requested'].includes(v.emailStatus) &&
          v.summaryState !== 'pending'
    )
      return;
    this.timer = setTimeout(
      async () => {
        this.attempts++;
        await this.refresh(true);
      },
      this.attempts < 6 ? 3000 : 15000,
    );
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
    if (this.busy()) return;
    this.stopAudio();
    // Leave the server record intact. On shared devices the next guest starts clean.
    if (this.view()?.status === 'submitted') {
      try {
        sessionStorage.removeItem(this.storageKey());
      } catch {}
    }
    this.closed.emit();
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
    this.stopAudio();
    this.destroyed = true;
    clearTimeout(this.timer);
  }
}
