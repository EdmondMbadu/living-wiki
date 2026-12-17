import { readVisual, recapThemes, type RecapTheme, type RecapVisual } from './recap-visual';

const topics: Record<RecapTheme, RegExp> = {
  faith:
    /\b(book of acts|acts \d+|jesus|bible|biblical|gospel|scripture|faith|theology|church|apostles?)\b/i,
  literature:
    /\b(emerson|self.reliance|thoreau|literature|essay|literary|poem|poetry|novel|reading)\b/i,
  business:
    /\b(pilot|entrepreneur|business|strategy|pricing|customer|startup|revenue|launch|market|product)\b/i,
  community: /\b(community|interviews?|neighbou?rhood|volunteer|residents|civic)\b/i,
  history: /\b(history|historical|ancient|medieval|revolution|century|empire|george washington)\b/i,
  science: /\b(technology|science|physics|biology|astronomy|research|laboratory)\b/i,
  growth: /\b(habits?|self.improvement|confidence|mindfulness|personal growth|career)\b/i,
  nature: /\b(ecology|nature|wildlife|forest|national park|hiking)\b/i,
  travel: /\b(itinerary|trip|visit|vacation|tour|destinations?|travel|museum)\b/i,
  general: /./,
};

const subjects: Partial<Record<RecapTheme, [RegExp, number][]>> = {
  literature: [
    [/emerson|self.reliance/i, 1],
    [/thoreau|walden/i, 4],
    [/plato|socrates/i, 5],
    [/poetry|poem/i, 9],
  ],
  faith: [
    [/antioch|acts.{0,14}15/i, 3],
    [/jerusalem/i, 1],
    [/galilee/i, 2],
    [/sinai/i, 9],
  ],
  history: [
    [/roman|rome/i, 1],
    [/philadelphia|george washington/i, 2],
    [/egypt/i, 5],
  ],
  business: [
    [/pilot|prototype/i, 2],
    [/pricing|customers?/i, 7],
    [/strategy/i, 6],
  ],
  travel: [
    [/lisbon/i, 1],
    [/kyoto/i, 2],
    [/new york/i, 3],
    [/philadelphia/i, 4],
    [/amsterdam/i, 7],
    [/paris/i, 8],
  ],
  community: [
    [/interview/i, 5],
    [/garden/i, 3],
  ],
};

export function selectVisual(source: Record<string, unknown>, context: string): RecapVisual {
  const theme =
    recapThemes.find((t) => source.theme === t) ??
    (Object.keys(topics) as RecapTheme[]).find((t) => topics[t].test(context)) ??
    'general';
  const hash = Array.from(context).reduce((n, c) => (Math.imul(n, 31) + c.charCodeAt(0)) >>> 0, 0);
  const index = subjects[theme]?.find(([pattern]) => pattern.test(context))?.[1] ?? (hash % 10) + 1;
  const art = theme + '-' + String(index).padStart(2, '0');
  return readVisual({
    art,
    headline: source.headline,
    lead: source.lead,
    question: source.next_question,
    steps: source.steps,
  })!;
}

export function visualInstructions(headline = 'headline', lead = 'lead') {
  return [
    'Choose theme from ' + recapThemes.join(', ') + ' based on the subject.',
    `Write a specific, inviting ${headline} in at most 10 words, a personal ${lead} in 1–2 sentences (under 40 words) naming the most interesting insight, and one short next_question to explore.`,
    'Use only details grounded in the discussion. Never invent scores, quotes, numbers, decisions or agreement. Omit private details, contact information and links.',
    'For a concrete plan or journey with three actual stages, steps is exactly three sequential labels up to 4 words each. Otherwise return [] and favor reflection.',
  ].join(' ');
}
