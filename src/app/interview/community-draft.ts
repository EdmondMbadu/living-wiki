import type { BoardCardConversation } from '../boards/talking-card';
import type { CommunitySummary } from '../../../functions/src/community-summary-model';

export type SummaryCardOption = {
  id: string;
  title: string;
  conversation?: BoardCardConversation | null;
};
export type CommunityDraft = {
  original: string;
  choice: string;
  pausedChoice?: string;
  name: string;
  greeting: string;
  audience: CommunitySummary['audience'];
  avatarId: string;
};
export const newSummary = '+new';
export const defaultGreeting =
  'What would you like to know about the experiences and ideas people shared in this interview?';

export function linkedSummary(cards: readonly SummaryCardOption[], interviewId: string) {
  return interviewId
    ? cards.find((c) => c.conversation?.communitySummary?.interviewCardId === interviewId)
    : undefined;
}

export function communityDraft(
  cards: readonly SummaryCardOption[] = [],
  interviewId = '',
): CommunityDraft {
  const current = linkedSummary(cards, interviewId);
  return {
    original: current?.id || '',
    choice: current?.id || '',
    name: current?.title || '',
    greeting: current?.conversation?.openingMessage || defaultGreeting,
    audience: current?.conversation?.communitySummary?.audience || 'private',
    avatarId: current?.conversation?.atlasId || '',
  };
}

export function restoreCommunityDraft(value: unknown): CommunityDraft | null {
  const data = value as CommunityDraft;
  if (
    !data ||
    !['community', 'private'].includes(data.audience) ||
    ![data.original, data.choice, data.name, data.greeting, data.avatarId].every(
      (v) => typeof v === 'string',
    )
  )
    return null;
  return {
    original: data.original,
    choice: data.choice,
    ...(!data.choice && typeof data.pausedChoice === 'string' ? { pausedChoice: data.pausedChoice } : {}),
    name: data.name.slice(0, 120),
    greeting: data.greeting.slice(0, 500),
    audience: data.audience,
    avatarId: data.avatarId,
  };
}
