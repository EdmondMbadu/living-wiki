import { Component, effect, ElementRef, inject, input, output, signal, untracked } from '@angular/core';
import type { BuildSummary } from '../../../functions/src/mastermind-builder-types';
import { AuthService } from '../auth.service';
import { BUILDER_API } from './mastermind-api';
import { MastermindProgress } from './mastermind-progress';

export interface DraftNotice { owner: string; draft: BuildSummary }

@Component({
  selector: 'app-mastermind-drafts',
  imports: [MastermindProgress],
  template: `
    @if (owner() && owner() === loadedFor()) {
      @if (error()) {
        <div class="notice" role="alert">
          <span>{{ jobs().length ? 'Showing the last saved progress.' : 'Could not check your Mastermind drafts.' }} Check your connection.</span>
          <button type="button" (click)="refresh()" [disabled]="checking()">Refresh</button>
        </div>
      } @else if (checking() && !jobs().length) {
        <div class="notice loading" role="status">Checking your Mastermind drafts…</div>
      }
      @for (draft of jobs(); track draft.id) {
        <app-mastermind-progress [draft]="draft" (openDraft)="openDraft.emit($event)" />
      }
    }
  `,
  styles: `
    :host { display: block; scroll-margin-top: 100px; }
    :host:focus-visible { outline: 2px solid var(--accent); outline-offset: 3px; }
    .notice, app-mastermind-progress { margin: 14px 0; }
    .notice { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 12px 16px;
      color: var(--ink); background: var(--surface); border-radius: 12px; font: 14px/1.45 system-ui, sans-serif; }
    .notice button { background: transparent; color: inherit; font-weight: 700; border: none; text-decoration: underline; cursor: pointer; }
    .loading { animation: show .1s .35s both; }
    @keyframes show { from { opacity: 0; } to { opacity: 1; } }
  `,
})
export class MastermindDrafts {
  readonly last = input<DraftNotice | null>(null);
  readonly countChange = output<number>();
  readonly openDraft = output<string>();
  readonly jobs = signal<BuildSummary[]>([]);
  readonly error = signal(false);
  readonly checking = signal(false);
  readonly owner = inject(AuthService).uid;
  readonly loadedFor = signal('');
  private readonly api = inject(BUILDER_API);
  private readonly host = inject(ElementRef<HTMLElement>);
  private readonly reload = signal(0);

  constructor() {
    effect(onCleanup => {
      const uid = this.owner();
      const last = untracked(this.last);
      const retry = this.reload();
      const initial = uid && last?.owner === uid ? last.draft : null;
      if (uid !== untracked(this.loadedFor)) {
        this.loadedFor.set(uid);
        this.jobs.set(initial ? [initial] : []);
        this.error.set(false);
      }
      if (!uid) return;
      let stopped = false;
      let inFlight = false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      let frame: number | undefined;
      if (initial && !retry) {
        frame = requestAnimationFrame(() => {
          const element = this.host.nativeElement;
          if (stopped || this.owner() !== uid) return;
          element.scrollIntoView({ block: 'nearest' });
          element.focus({ preventScroll: true });
        });
      }

      const check = async () => {
        clearTimeout(timer);
        if (inFlight || stopped || document.hidden || this.owner() !== uid) return;
        this.checking.set(true);
        inFlight = true;
        try {
          const { data } = await this.api({ action: 'list' });
          if (stopped || this.owner() !== uid) return;
          const jobs = data.jobs || [];
          this.jobs.set(jobs);
          this.countChange.emit(jobs.length);
          this.error.set(false);
          if (jobs.some(j => j.state === 'working')) timer = setTimeout(check, 6000);
        } catch {
          if (stopped || this.owner() !== uid) return;
          this.error.set(true);
          if (this.jobs().length) timer = setTimeout(check, 15000);
        } finally {
          inFlight = false;
          if (!stopped) this.checking.set(false);
        }
      };
      document.addEventListener('visibilitychange', check);
      window.addEventListener('online', check);
      void check();
      onCleanup(() => {
        stopped = true;
        clearTimeout(timer);
        if (frame !== undefined) cancelAnimationFrame(frame);
        document.removeEventListener('visibilitychange', check);
        window.removeEventListener('online', check);
      });
    });
  }

  refresh() { this.reload.update(n => n + 1); }
}
