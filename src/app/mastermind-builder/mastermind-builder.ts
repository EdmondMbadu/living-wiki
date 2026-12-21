import {
  AfterViewInit,
  ChangeDetectorRef,
  Component,
  ElementRef,
  inject,
  InjectionToken,
  input,
  OnDestroy,
  output,
  ViewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { httpsCallable } from 'firebase/functions';
import { getFirebaseFunctions } from '../firebase.client';
import { AuthService } from '../auth.service';
import {
  STACK_STUDIO_NARRATOR_VOICES,
  stackNarratorVoiceById,
  type StackNarratorVoice,
} from '../boards/stack-voice';
import type {
  BuilderResult,
  BuildView,
  Character,
  CouncilPlan,
  MemberPlan,
} from '../../../functions/src/mastermind-builder-types';

export const BUILDER_API = new InjectionToken('Mastermind creator', {
  providedIn: 'root',
  factory: () =>
    httpsCallable<Record<string, unknown>, BuilderResult>(getFirebaseFunctions(), 'mastermindBuilder', {
      timeout: 155000,
    }),
});

@Component({
  selector: 'app-mastermind-builder',
  imports: [FormsModule],
  templateUrl: './mastermind-builder.html',
  styleUrl: './mastermind-builder.css',
})
export class MastermindBuilder implements AfterViewInit, OnDestroy {
  readonly playing = input<string | null>();
  readonly loading = input<string | null>();
  readonly playbackError = input<string | null>();
  readonly preview = output<StackNarratorVoice>();
  readonly stopPreview = output<void>();
  readonly dismiss = output<string | undefined>();
  @ViewChild('panel') panel!: ElementRef<HTMLDialogElement>;
  @ViewChild('body') body!: ElementRef<HTMLElement>;
  private readonly auth = inject(AuthService);
  private readonly cd = inject(ChangeDetectorRef);
  private readonly key = 'lw.mastermind.plan.v1.' + this.auth.uid();
  private readonly api = inject(BUILDER_API);
  private timer?: ReturnType<typeof setTimeout>;
  private destroyed = false;
  private nonce = crypto.randomUUID() as string;
  prompt = '';
  mode: CouncilPlan['mode'] = 'historical';
  art: CouncilPlan['art'] = 'classical';
  plan?: CouncilPlan;
  job?: BuildView;
  edit?: { index: number; character: Character; voiceId: string };
  voices: StackNarratorVoice[] = [];
  jobs: BuilderResult['jobs'] = [];
  choices = false;
  busy = '';
  message = '';
  checking = false;
  readonly examples = [
    '10 Founding Fathers',
    'All the signers of the Declaration of Independence',
    'Six advisors for a first-time founder',
  ];
  readonly groups = [
    ['ten', '10 leading founders'],
    ['broad', '25 founders'],
    ['declaration', '56 Declaration signers'],
    ['constitution', '39 Constitution signers'],
    ['custom', 'Choose my own group'],
  ];
  readonly voice = stackNarratorVoiceById;

  ngAfterViewInit() {
    this.panel.nativeElement.showModal();
    try {
      const draft = JSON.parse(localStorage.getItem(this.key) || 'null');
      if (draft?.plan?.people && draft.nonce) {
        this.plan = draft.plan;
        this.nonce = draft.nonce;
        this.prompt = draft.prompt;
        this.mode = draft.plan.mode;
        this.art = draft.plan.art;
        this.setVoices(draft.ids || []);
      }
    } catch {
      /* The browser may disallow draft storage. */
    }
    this.cd.detectChanges();
    void this.refreshList();
  }
  ngOnDestroy() {
    this.destroyed = true;
    clearTimeout(this.timer);
  }
  close() {
    if (['finish', 'start', 'edit'].includes(this.busy)) return;
    if (this.edit && !confirm('Discard the changes to this character?')) return;
    this.remember();
    this.dismiss.emit(undefined);
  }
  private setVoices(ids: string[]) {
    this.voices = STACK_STUDIO_NARRATOR_VOICES.filter((v) => ids.includes(v.id)).sort((a, b) =>
      a.name.localeCompare(b.name),
    );
  }
  remember() {
    if (!this.plan || this.job) return;
    try {
      localStorage.setItem(
        this.key,
        JSON.stringify({
          plan: this.plan,
          prompt: this.prompt,
          nonce: this.nonce,
          ids: this.voices.map((v) => v.id),
        }),
      );
    } catch {
      /* Optional local preview, server jobs persist separately. */
    }
  }
  private clearPreview() {
    try {
      localStorage.removeItem(this.key);
    } catch {
      /* Storage disabled */
    }
    this.plan = undefined;
    this.nonce = crypto.randomUUID();
  }
  private top() {
    this.stopPreview.emit();
    this.body.nativeElement.scrollTop = 0;
  }
  private async refreshList() {
    try {
      this.jobs = (await this.api({ action: 'list' })).data.jobs || [];
    } catch {
      if (!this.job) this.message = 'Could not load drafts. Reopen the creator to try again.';
    }
    if (!this.destroyed) this.cd.markForCheck();
  }
  async run(action: string, extra: Record<string, unknown> = {}, poll = false) {
    if (this.busy || this.checking || this.destroyed) return;
    clearTimeout(this.timer);
    if (poll) this.checking = true;
    else this.busy = action;
    this.message = '';
    const prior = this.job;
    try {
      const { data } = await this.api({ action, id: prior?.id, revision: prior?.revision, ...extra });
      if (this.destroyed || this.job !== prior) return;
      if (data.voices) this.setVoices(data.voices);
      this.choices = !!data.choices;
      if (data.plan) {
        this.plan = data.plan;
        if (extra['scope'] === 'custom') {
          this.plan.people = [];
          this.add();
        }
        this.nonce = crypto.randomUUID();
        this.remember();
        this.top();
      }
      if (data.job) {
        if (action === 'start') this.clearPreview();
        this.job = data.job;
        this.edit = undefined;
        if (data.job.state === 'saved') {
          this.dismiss.emit(data.job.id);
          return;
        }
        if (data.job.state === 'cancelled') {
          this.home();
          return;
        }
        if (!prior || action === 'start') this.top();
      }
      if (data.character && prior) {
        const index = Number(extra['index']);
        this.edit = { index, character: data.character, voiceId: prior.plan.people[index].voiceId };
        this.top();
      }
    } catch (e) {
      if (this.destroyed || this.job !== prior) return;
      const reason = (e as Error).message;
      this.message = poll
        ? 'Reconnecting to your draft…'
        : !reason || reason === 'internal' || reason === 'INTERNAL'
          ? 'Unable to complete this step. Please try again.'
          : reason;
    } finally {
      this.checking = false;
      this.busy = '';
      if (!this.destroyed) {
        if (this.job?.state === 'working')
          this.timer = setTimeout(() => void this.run('status', {}, true), this.message ? 8500 : 4000);
        this.cd.markForCheck();
      }
    }
  }
  propose(scope = '') {
    void this.run('plan', { prompt: this.prompt || 'Custom group', mode: this.mode, art: this.art, scope });
  }
  home() {
    clearTimeout(this.timer);
    this.job = undefined;
    this.edit = undefined;
    this.message = '';
    this.choices = false;
    this.top();
    void this.refreshList();
  }
  reset() {
    this.clearPreview();
    this.home();
  }
  add() {
    const plan = this.plan!;
    if (plan.people.length >= 60) return;
    const voice = this.voices.find((v) => !plan.people.some((p) => p.voiceId === v.id)) || this.voices[0];
    plan.people.push({
      name: '',
      role: '',
      style: '',
      presentation: 'Neutral',
      voiceId: voice?.id || '',
      manual: false,
    });
    this.remember();
  }
  move(i: number, delta?: number) {
    const plan = this.plan!;
    const host = plan.people[plan.host];
    const [person] = plan.people.splice(i, 1);
    if (delta) plan.people.splice(i + delta, 0, person);
    plan.host = plan.people.indexOf(host);
    this.remember();
  }
  rename(p: MemberPlan, name: string) {
    p.name = name;
    this.remember();
  }
  listen(id: string) {
    const v = this.voice(id);
    if (v) this.preview.emit(v);
  }
  start() {
    this.remember();
    this.stopPreview.emit();
    void this.run('start', { plan: this.plan, nonce: this.nonce });
  }
  get ready() {
    return this.job?.rows.filter((r) => r.image && r.written && !r.error).length || 0;
  }
  get rosterSummary() {
    const names = this.plan?.people.map((p) => p.name.trim()).filter(Boolean) || [];
    return names.length > 10
      ? names.slice(0, 6).join(', ') + ' and ' + (names.length - 6) + ' more'
      : names.join(', ');
  }
  get validation() {
    if (!this.plan) return '';
    const names = this.plan.people.map((p) => p.name.toLowerCase().trim());
    if (!this.plan.title.trim() || !names.length || names.includes(''))
      return 'Give the board and each person a name.';
    if (names.length !== new Set(names).size) return 'Each person needs a distinct name for voice transfers.';
    return '';
  }
  get missingVoices() {
    return this.plan ? this.plan.people.length - new Set(this.plan.people.map((p) => p.voiceId)).size : 0;
  }
  cancel() {
    if (confirm('Delete this unfinished Mastermind and its generated materials?')) void this.run('cancel');
  }
  regenerate(index: number, stage: string) {
    const row = this.job!.rows[index];
    const exists = stage === 'portrait' ? row.image : row.written;
    if (
      !exists ||
      confirm(
        stage === 'portrait'
          ? 'Replace this portrait? The voice and text will stay the same.'
          : 'Replace this person’s SOUL, facts, greeting, questions and narration? The portrait and voice will stay the same.',
      )
    ) {
      void this.run('regenerate', { index, stage });
    }
  }
  split(text: string) {
    return text
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  }
}
