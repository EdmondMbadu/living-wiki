import { Component, computed, input, output } from '@angular/core';
import type { BuildSummary } from '../../../functions/src/mastermind-builder-types';

export function draftStatus(draft: BuildSummary) {
  switch (draft.state) {
    case 'ready': return { label: 'Ready to review', action: 'Review & save', icon: 'check_circle' };
    case 'attention': return { label: 'Needs attention', action: 'Review & retry', icon: 'error' };
    case 'paused': return { label: 'Paused', action: 'Open draft', icon: 'pause_circle' };
    default:
      if (draft.updated && Date.now() - draft.updated > 240000)
        return { label: 'Taking longer than usual', action: 'Check progress', icon: 'schedule' };
      return { label: 'Building', action: 'View progress', icon: 'progress_activity' };
  }
}

@Component({
  selector: 'app-mastermind-progress',
  templateUrl: './mastermind-progress.html',
  styleUrl: './mastermind-progress.css',
})
export class MastermindProgress {
  readonly draft = input.required<BuildSummary>();
  readonly inCreator = input(false);
  readonly openDraft = output<string>();
  readonly status = computed(() => draftStatus(this.draft()));
  readonly percent = computed(() => {
    const job = this.draft();
    // Also handle an older server that reports only whole cards.
    const done = (job.written ?? job.ready) + (job.portraits ?? job.ready);
    return Math.round(100 * done / Math.max(1, job.count * 2));
  });
}
