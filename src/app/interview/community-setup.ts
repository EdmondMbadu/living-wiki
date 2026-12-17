import {
  Component,
  ElementRef,
  afterNextRender,
  computed,
  inject,
  input,
  model,
  output,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { NgTemplateOutlet } from '@angular/common';
import { AtlasService } from '../atlas.service';
import {
  communityDraft,
  defaultGreeting,
  newSummary,
  type CommunityDraft,
  type SummaryCardOption,
} from './community-draft';
import { MIN_COMMUNITY_RESPONSES } from '../../../functions/src/community-summary-model';

@Component({
  selector: 'app-community-setup',
  imports: [FormsModule, NgTemplateOutlet],
  templateUrl: './community-setup.html',
  styleUrls: ['./interview.css', './community-setup.css'],
})
export class CommunitySetup {
  readonly cards = input<readonly SummaryCardOption[]>([]);
  readonly title = input('');
  readonly modal = input(false);
  readonly disabled = input(false);
  readonly error = input('');
  readonly draft = model<CommunityDraft>(communityDraft());
  readonly saved = output<void>();
  readonly closed = output<void>();
  readonly minimum = MIN_COMMUNITY_RESPONSES;
  readonly create = newSummary;
  readonly dialog = viewChild<ElementRef<HTMLDialogElement>>('dialog');
  private readonly atlas = inject(AtlasService);
  readonly avatars = computed(() => this.atlas.atlases().filter((a) => this.atlas.isAtlasOwner(a)));
  readonly available = computed(() =>
    this.cards().filter((card) => {
      const link = card.conversation?.communitySummary;
      return link && (!link.interviewCardId || card.id === this.draft().original);
    }),
  );
  readonly currentAvatar = computed(
    () => this.draft().avatarId && !this.avatars().some((a) => a.id === this.draft().avatarId),
  );
  constructor() {
    afterNextRender(() => this.dialog()?.nativeElement.showModal());
  }
  update(patch: Partial<CommunityDraft>) {
    this.draft.update((value) => ({ ...value, ...patch }));
  }
  toggleSummary() {
    const { choice, pausedChoice, original } = this.draft();
    // Keep the selected card and its edits if the switch is turned back on before saving.
    this.update(choice
      ? { choice: '', pausedChoice: choice }
      : { choice: pausedChoice || original || newSummary, pausedChoice: undefined });
  }
  choose(choice: string) {
    const card = this.available().find((c) => c.id === choice);
    this.update({
      choice,
      name: card?.title || '',
      greeting: card?.conversation?.openingMessage || defaultGreeting,
      avatarId: card?.conversation?.atlasId || '',
      audience: card?.conversation?.communitySummary?.audience || 'private',
    });
  }
}
