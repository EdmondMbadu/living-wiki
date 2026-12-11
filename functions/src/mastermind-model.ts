/** Browser-safe contract for private, single-project Mastermind reviews. */
export type ReviewCredential = { sessionId: string; key: string; version: number };
export type ReviewExpert = {
  cardId: string;
  atlasId: string;
  name: string;
  imageUrl: string;
  specialty: string;
};
export type ReviewPassage = { id: string; location: string; text: string };
export type ReviewTurn = {
  id: string;
  role: 'user' | 'agent';
  text: string;
  cardId: string;
  expert: string;
  seq: number;
};
export type ExpertFeedback = {
  cardId: string;
  name: string;
  perspective: string;
  strengths: string[];
  concerns: string[];
  assumptions: string[];
  improvements: string[];
  nextStep: string;
  citations: string[];
  discussed: boolean;
};
export type ReviewSynthesis = {
  text: string;
  agreements: string[];
  disagreements: string[];
  nextSteps: string[];
  expertIds: string[];
  turnCount: number;
};
export type ReviewView = {
  sessionId: string;
  version: number;
  boardId: string;
  boardTitle: string;
  name: string;
  email: string;
  goal: string;
  filename: string;
  state: string;
  error: string;
  brief: string;
  warning: string;
  hostCardId: string;
  experts: ReviewExpert[];
  feedback: ExpertFeedback[];
  synthesis: ReviewSynthesis | null;
  emailStatus: string;
  pendingVoices: number;
  expiresAt: string;
  turns: ReviewTurn[];
  nextCursor: number | null;
  readOnly: boolean;
};
export const REVIEW_NOTICE =
  'Your document and discussion stay in this private review, available to you and its AI advisors for 30 days. They are not added to the public board or the advisors’ permanent knowledge. AI and voice providers process your content under their service policies. Keep your private review link safe.';
export const reviewText = (v: unknown, n = 2000): string =>
  typeof v === 'string' ? v.trim().slice(0, n) : '';
export function reviewConfig(v: unknown): { enabled: boolean; hostCardId: string } | null {
  const x = v as Record<string, unknown> | null;
  return x &&
    typeof x === 'object' &&
    x['enabled'] === true &&
    /^[A-Za-z0-9_-]{1,180}$/.test(String(x['hostCardId'] || ''))
    ? { enabled: true, hostCardId: String(x['hostCardId']) }
    : null;
}
/** Stable source IDs are the only references an AI response may cite. */
export function reviewCitations(v: unknown, passages: ReviewPassage[]): string[] {
  const allowed = new Set(passages.map((p) => p.id));
  return Array.isArray(v)
    ? [...new Set(v.filter((s): s is string => typeof s === 'string' && allowed.has(s)))].slice(
        0,
        16,
      )
    : [];
}
export function retrieveReviewPassages(
  passages: ReviewPassage[],
  query: string,
  maximum = 12,
): ReviewPassage[] {
  const words = [...new Set(query.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) || [])];
  const ranked = passages
    .map((p, i) => ({
      p,
      i,
      score: words.reduce((n, w) => n + (p.text.toLowerCase().includes(w) ? 1 : 0), 0),
    }))
    .sort((a, b) => b.score - a.score || a.i - b.i);
  return ranked.slice(0, maximum).map((x) => x.p);
}
