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
  styleUrl: './interview.css',
  styles: `
    :host {
      display: block;
    }
    fieldset {
      margin: 18px 0;
      padding: 16px 18px;
      border: 1px solid var(--interview-line);
      background: color-mix(in srgb, var(--interview-green) 4%, var(--interview-surface));
      border-radius: 16px;
      min-width: 0;
    }
    legend {
      padding: 0 6px;
      font-weight: 700;
      font-size: 15px;
    }
    .source {
      font-family: Georgia, serif;
      font-size: 22px;
      overflow-wrap: anywhere;
    }
    dialog {
      color: inherit;
      background: var(--interview-surface);
      width: min(520px, 94vw);
      max-height: 90dvh;
      border: 1px solid var(--interview-line);
      border-radius: 22px;
      padding: 22px;
    }
    dialog::backdrop {
      background: rgb(12 28 24 / 54%);
    }
    .actions {
      justify-content: flex-end;
    }
    input,
    select,
    textarea {
      max-width: 100%;
      min-width: 0;
    }
  `,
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
