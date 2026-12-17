/** Persist only the connection on the board. Evidence never travels with a card copy. */
export type CommunitySummary = {
  version: 1;
  interviewCardId: string;
  audience: 'private' | 'community';
};

export const COMMUNITY_NOTICE_VERSION = 1;
export const MIN_COMMUNITY_RESPONSES = 5;
export const COMMUNITY_NOTICE =
  'Allow my confirmed answers to contribute to combined themes and statistics on this board’s Community Summary Talking Card. Board visitors may hear or read those insights. This is optional.';

export function communitySummary(value: unknown): CommunitySummary | null {
  if (!value || typeof value !== 'object') return null;
  const data = value as Partial<CommunitySummary>;
  const id = data.interviewCardId;
  if (data.version !== 1 || typeof id !== 'string' || !/^[a-zA-Z0-9_-]{0,180}$/.test(id))
    return null;
  return {
    version: 1,
    interviewCardId: id,
    audience: id && data.audience === 'community' ? 'community' : 'private',
  };
}

export type CommunityState = 'pending' | 'ready' | 'waiting' | 'failed';
export type CommunityStatus = {
  state: CommunityState;
  interviews: number;
  updatedAt: string;
  themes: number;
  revision: string;
};
export type CommunityReport = CommunityStatus & {
  id: string;
  name: string;
  audience: CommunitySummary['audience'];
};
