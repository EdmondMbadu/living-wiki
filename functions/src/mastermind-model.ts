/** Browser-safe contract for private, single-project Mastermind reviews. */
export type ReviewCredential = { sessionId: string; key: string; version: number };
/** Private callable updates contain only processing milestones and page counts. */
export type ReviewProgress = {
  stage: 'opening' | 'pages' | 'visual' | 'retry' | 'saving' | 'assessment' | 'joining';
  completed?: number;
  total?: number;
};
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
  reading?: boolean;
  bytes?: number;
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
export const DEFAULT_REVIEW_GOAL =
  'Summarize the key points, flag the biggest risk, and suggest one practical next step.';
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
  const lower = query.toLowerCase();
  const locations = new Set(
    Array.from(
      lower.matchAll(/\b(page|slide|paragraph|image)\s*#?\s*(\d+)\b/g),
      (m) => m[1] + ' ' + Number(m[2]),
    ),
  );
  const words = [...new Set(lower.match(/[\p{L}\p{N}]{3,}|\d+/gu) || [])].slice(0, 100);
  // Prefer explicitly named pages first, then distinctive terms over boilerplate.
  const frequency = new Map<string, number>();
  const ranked = passages.map((p, i) => {
    const value = p.text.toLowerCase();
    const matches = words.filter((word) => value.includes(word));
    for (const word of matches) frequency.set(word, (frequency.get(word) || 0) + 1);
    return { p, i, matches, requested: Number(locations.has(p.location.toLowerCase())), score: 0 };
  });
  for (const entry of ranked) {
    entry.score = entry.matches.reduce(
      (sum, word) => sum + Math.log((passages.length + 1) / frequency.get(word)!),
      0,
    );
  }
  ranked.sort((a, b) => b.requested - a.requested || b.score - a.score || a.i - b.i);
  return ranked.slice(0, maximum).map((x) => x.p);
}
