/** Browser-safe contract for private, single-project Mastermind reviews. */
export type ReviewCredential = {
  sessionId: string;
  key: string;
  version: number;
  receipt?: string;
};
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
export type ReviewPassage = { id: string; location: string; text: string; visual?: boolean };
export type ReviewExcerpt = ReviewPassage & { start: number };
export const MAX_REVIEW_QUOTES = 6;
export const MAX_QUOTE_LENGTH = 480;
export type ReviewTurn = {
  id: string;
  role: 'user' | 'agent';
  text: string;
  cardId: string;
  expert: string;
  seq: number;
  citations?: string[];
};
export type ExpertFeedback = {
  /** Source is ready for private voice, but no written assessment was generated. */
  sourceOnly?: boolean;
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
  visual?: import('./recap-visual').RecapVisual;
  fallback?: boolean;
  text: string;
  agreements: string[];
  disagreements: string[];
  nextSteps: string[];
  expertIds: string[];
  turnCount: number;
  resources?: string[];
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
  emailRequestedAt?: number;
  emailChecking?: boolean;
  emailRequestId?: string;
  pendingVoices: number;
  expiresAt: string;
  turns: ReviewTurn[];
  excerpts?: ReviewExcerpt[];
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
    typeof x['hostCardId'] === 'string' && /^[A-Za-z0-9_-]{1,180}$/.test(x['hostCardId'])
    ? { enabled: true, hostCardId: x['hostCardId'] }
    : null;
}

/** Settings, the visitor entry, and the callable must use the same unfiltered roster. */
export function reviewAdvisors(cards: unknown, depth = 0): ReviewExpert[] {
  if (!Array.isArray(cards) || depth > 10) return [];
  const validId = (value: unknown): value is string =>
    typeof value === 'string' && /^[A-Za-z0-9_-]{1,180}$/.test(value);
  const advisors: ReviewExpert[] = [];
  for (const card of cards) {
    if (!card || card.authorOnly || card.visibility === 'author-only' || card.tags?.includes?.('author-only')) continue;
    const c = card.conversation;
    if (c?.provider === 'atlas' && validId(card.id) && validId(c.atlasId)
        && !c.reviewExcluded && !c.event && !c.alterEgo && !c.interview && !c.communitySummary) {
      advisors.push({
        cardId: card.id, atlasId: c.atlasId, name: reviewText(card.title, 120) || 'Talking Card',
        imageUrl: reviewText(card.imageUrl, 2000), specialty: reviewText(card.subtitle || card.notes, 320),
      });
    }
    if (card.relatedCards) advisors.push(...reviewAdvisors(card.relatedCards, depth + 1));
  }
  return advisors;
}

export function reviewHost(config: unknown, cards: unknown): ReviewExpert | undefined {
  const host = reviewConfig(config);
  return host ? reviewAdvisors(cards).find(card => card.cardId === host.hostCardId) : undefined;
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

/** Use only actual location mentions or validated citation IDs. A retrieval hit alone is not a citation. */
export function citedPassages(answer: string, passages: ReviewPassage[], ids: unknown = []) {
  const explicit = new Set(reviewCitations(ids, passages));
  const locations = new Set(
    Array.from(
      answer.matchAll(/\b(page|slide|paragraph|image|lines?)\s*#?\s*(\d+(?:[–-]\d+)?)\b/gi),
      (m) => (m[1] + ' ' + m[2]).toLowerCase().replace('-', '–'),
    ),
  );
  const cited = passages.filter((p) => explicit.has(p.id));
  const seen = new Set(cited.map((p) => p.location.toLowerCase()));
  for (const p of passages) {
    const location = p.location.toLowerCase();
    if (!seen.has(location) && locations.has(location)) {
      cited.push(p);
      seen.add(location);
    }
  }
  return cited.slice(0, 16);
}

/** Pick a contiguous section from the stored extraction. Never quote generated prose. */
export function reviewExcerpt(p: ReviewPassage, context: string): ReviewExcerpt {
  const words = new Set(context.toLowerCase().match(/[\p{L}]{4,}|\d+/gu) || []);
  const sentences = Array.from(p.text.matchAll(/[^.!?\n]+[.!?]*/gu));
  let start = 0,
    best = 0;
  for (const m of sentences) {
    const score = Array.from(new Set(m[0].toLowerCase().match(/[\p{L}]{4,}|\d+/gu) || [])).reduce(
      (n, w) => n + (words.has(w) ? (/\d/.test(w) ? 4 : 1) : 0),
      0,
    );
    if (score > best) {
      best = score;
      start = m.index!;
    }
  }
  if (p.text.length <= 320) start = 0;
  else {
    // Long extracted lines often have no sentence boundaries. Keep the
    // matched phrase in view even when it appears late in a paragraph.
    const hits = Array.from(
      p.text
        .slice(start)
        .toLowerCase()
        .matchAll(/[\p{L}]{4,}|\d+/gu),
    ).filter((m) => words.has(m[0]));
    const anchor = hits.find((m) => /\d/.test(m[0])) || hits[0];
    if (anchor && anchor.index! > 220) {
      start += anchor.index! - 110;
      const gap = p.text.indexOf(' ', start);
      if (gap >= start && gap < start + 60) start = gap + 1;
    }
  }
  const part = p.text.slice(start, start + 320);
  const boundary = Math.max(part.lastIndexOf('. '), part.lastIndexOf('\n'), part.lastIndexOf('? '));
  const end =
    start + part.length === p.text.length
      ? part.length
      : boundary >= 70
        ? boundary + 1
        : part.lastIndexOf(' ') > 160
          ? part.lastIndexOf(' ')
          : part.length;
  const text = part.slice(0, end).trim() || p.text.slice(0, 320).trim();
  return {
    ...p,
    start: p.text.indexOf(text, start) < 0 ? p.text.indexOf(text) : p.text.indexOf(text, start),
    text,
  };
}

export function reviewHighlights(
  passages: ReviewPassage[],
  feedback: ExpertFeedback[],
  turns: ReviewTurn[],
) {
  const matches = new Map<string, ReviewExcerpt>();
  const add = (p: ReviewPassage, context: string) => {
    if (!matches.has(p.id) && p.text.trim()) matches.set(p.id, reviewExcerpt(p, context));
  };
  for (const turn of [...turns].reverse()) {
    if (turn.role !== 'agent') continue;
    for (const p of citedPassages(turn.text, passages, turn.citations)) add(p, turn.text);
    if (matches.size >= 24) break;
  }
  for (const f of feedback)
    for (const p of citedPassages(f.perspective, passages, f.citations)) add(p, f.perspective);
  return [...matches.values()];
}
