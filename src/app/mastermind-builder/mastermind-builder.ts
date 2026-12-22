import {
  AfterViewInit,
  ChangeDetectorRef,
  Component,
  ElementRef,
  inject,
  input,
  OnDestroy,
  output,
  ViewChild,
} from '@angular/core';
import { BoardSoulEditor } from '../board-soul/board-soul-editor';
import type { SoulResponse } from '../../../functions/src/board-soul-model';
import { FormsModule } from '@angular/forms';
import { BUILDER_API } from './mastermind-api';
import { draftStatus, MastermindProgress } from './mastermind-progress';
import type { DraftNotice } from './mastermind-drafts';
import { buildSummary } from '../../../functions/src/mastermind-builder-types';
import { AuthService } from '../auth.service';
import {
  STACK_STUDIO_NARRATOR_VOICES,
  stackNarratorVoiceById,
  type StackNarratorVoice,
} from '../boards/stack-voice';
import type {
  BuilderResult,
  BuildStage,
  BuildView,
  Character,
  CouncilPlan,
  MemberPlan,
} from '../../../functions/src/mastermind-builder-types';

export { BUILDER_API };

@Component({
  selector: 'app-mastermind-builder',
  imports: [BoardSoulEditor, FormsModule, MastermindProgress],
  templateUrl: './mastermind-builder.html',
  styleUrl: './mastermind-builder.css',
})
export class MastermindBuilder implements AfterViewInit, OnDestroy {
  readonly draftId = input<string | null>(null);
  readonly background = output<DraftNotice>();
  readonly draftStatus = draftStatus;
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
  private readonly owner = this.auth.uid();
  private readonly key = 'lw.mastermind.plan.v1.' + this.owner;
  private readonly api = inject(BUILDER_API);
  private timer?: ReturnType<typeof setTimeout>;
  private destroyed = false;
  private nonce = crypto.randomUUID() as string;
  prompt = '';
  mode: CouncilPlan['mode'] = 'historical';
  art: CouncilPlan['art'] = 'classical';
  plan?: CouncilPlan;
  soulDraft: SoulResponse = { current: null, history: [], canDraft: true };
  soulOpen = false;
  setSoul(value: SoulResponse) {
    this.soulDraft = { ...value, canDraft: true };
    this.soulOpen = false;
    this.remember();
  }
  job?: BuildView;
  edit?: { index: number; character: Character; voiceId: string };
  voices: StackNarratorVoice[] = [];
  jobs: BuilderResult['jobs'] = [];
  choices = false;
  busy = '';
  message = '';
  checking = false;
  listing = false;
  listError = false;
  private listVersion = 0;
  private failures = 0;
  readonly loadingLabels: Record<string, string> = {
    plan: 'Finding your group…', start: 'Starting your private draft…',
    status: 'Opening your Mastermind…', finish: 'Saving your private board…',
    pause: 'Pausing generation…', resume: 'Resuming generation…',
    retry: 'Restarting failed steps…', regenerate: 'Starting a new version…',
    read: 'Loading character details…', edit: 'Saving this character…', cancel: 'Deleting this draft…',
  };
  readonly examples = [
    '10 Founding Fathers',
    'Five scientists who shaped modern physics',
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
        if (typeof draft.boardSoul === 'string' && draft.boardSoul) {
          this.soulDraft.current = { text: draft.boardSoul, enabled: true, revision: 0, updated: 0 };
        }
        this.nonce = draft.nonce;
        this.prompt = draft.prompt;
        this.mode = draft.plan.mode;
        this.art = draft.plan.art;
        this.setVoices(draft.ids || []);
      }
    } catch {
      /* The browser may disallow draft storage. */
    }
    if (this.draftId()) void this.run('status', { id: this.draftId() });
    else void this.refreshList();
    this.cd.detectChanges();
  }
  ngOnDestroy() {
    this.destroyed = true;
    clearTimeout(this.timer);
  }
  get canClose() {
    return !this.busy || this.busy === 'status' || this.busy === 'read';
  }
  close() {
    if (!this.canClose) return;
    if (this.edit && !confirm('Discard the changes to this character?')) return;
    this.remember();
    if (this.job && this.owner === this.auth.uid())
      this.background.emit({ owner: this.owner, draft: buildSummary(this.job) });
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
          boardSoul: this.soulDraft.current?.text,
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
    this.soulOpen = false;
    this.soulDraft = { current: null, history: [], canDraft: true };
    this.nonce = crypto.randomUUID();
  }
  private top() {
    this.stopPreview.emit();
    this.body.nativeElement.scrollTop = 0;
  }
  async refreshList() {
    const version = ++this.listVersion;
    this.listing = true;
    this.listError = false;
    try {
      const result = await this.api({ action: 'list' });
      if (this.destroyed || version !== this.listVersion || this.auth.uid() !== this.owner) return;
      this.jobs = result.data.jobs || [];
    } catch {
      if (version === this.listVersion) this.listError = true;
    } finally {
      if (!this.destroyed && version === this.listVersion) {
        this.listing = false;
        this.cd.markForCheck();
      }
    }
  }
  async run(action: string, extra: Record<string, unknown> = {}, poll = false) {
    if (this.busy || this.checking || this.destroyed) return;
    clearTimeout(this.timer);
    if (poll) this.checking = true;
    else this.busy = action;
    if (!poll) this.message = '';
    const prior = this.job;
    try {
      const { data } = await this.api({ action, id: prior?.id, revision: prior?.revision, ...extra });
      if (this.destroyed || this.job !== prior || this.auth.uid() !== this.owner) return;
      this.failures = 0;
      this.message = '';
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
      if (action === 'status' && prior &&
          ['functions/not-found', 'functions/permission-denied'].includes((e as { code?: string })?.code || '')) {
        this.home();
        this.message = 'This draft is no longer available to this account. Check your other drafts.';
        return;
      }
      if (action === 'status' && !prior) void this.refreshList();
      const reason = (e as Error)?.message;
      if (poll) this.failures++;
      this.message = poll
        ? this.failures > 1
          ? 'Progress is unavailable. Your draft is saved. We’ll check again automatically.'
          : 'Reconnecting to your draft…'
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
    this.failures = 0;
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
    const boardSoul = this.soulDraft.current?.text;
    void this.run('start', { plan: this.plan, nonce: this.nonce, ...(boardSoul ? { boardSoul } : {}) });
  }
  get summary() {
    return this.job ? buildSummary(this.job) : null;
  }
  stepLabel(job: BuildView, index: number, stage: BuildStage) {
    const row = job.rows[index];
    const portrait = stage === 'portrait';
    const label = portrait ? 'Portrait' : 'Character file';
    if (row.error?.includes(label)) return label + ' failed';
    const exists = portrait ? row.image : row.written;
    if (exists && job.pending?.some(unit => unit.index === index && unit.stage === stage))
      return label + ' updating';
    return label + (exists ? ' ready' : ' pending');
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
