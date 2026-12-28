import {
  transferKey as key,
  transferSettings,
  explicitTransfer,
  transferChoice,
  transferText as clean,
  transferSelection,
  type TalkingCardPeer,
} from './talking-card-transfer-model';
import type { ContentLanguage } from './content-language';

export type Seat = TalkingCardPeer & { image: string; voice?: boolean };
export type PanelMode = 'open' | 'invite' | 'round';
export const PANEL_HISTORY = 32;
export type Line = { id: string; text: string; to?: string; partial?: boolean; written?: boolean };
export type Setup = {
  host: string;
  /** Board card IDs included in this call. Older clients start with the whole board. */
  members?: string[];
  topic: string;
  mode: PanelMode;
  muted: string[];
  language: ContentLanguage;
  voice: boolean;
};
export type Action =
  | 'ask'
  | 'add'
  | 'remove'
  | 'next'
  | 'choose'
  | 'mute'
  | 'unmute'
  | 'muteAll'
  | 'unmuteAll'
  | 'solo'
  | 'clearSolo'
  | 'host'
  | 'mode'
  | 'pause'
  | 'resume'
  | 'stop'
  | 'skip'
  | 'retry'
  | 'read'
  | 'confirm'
  | 'text';
export type Command = { action: Action; id?: string; text?: string };
export type Intent = 'welcome' | 'answer' | 'addition' | 'round';
export type State = Setup & {
  paused: boolean;
  solo: string;
  allMuted: boolean;
  lines: Line[];
  notice: string;
  active: string;
  turn: number;
  waiting: boolean;
  next: string[];
  choices: string[];
  blocked: string;
  confirm: number;
  retry: string;
  read: string;
  auto: boolean;
};
export type Packet = {
  type: 'audio';
  turn: number;
  index: number;
  pcm: string;
  marks: [number, number][];
  part: string;
};
export type PanelEvent =
  | {
      type: 'ready';
      canEditRoster?: boolean;
      seats: Seat[];
      suggested: string;
      seconds: number;
      metered: boolean;
      info: string;
      room: string;
    }
  | { type: 'state'; state: State; revision: number }
  | Packet
  | { type: 'drain'; turn: number; count: number }
  | { type: 'speech'; text: string; complete: boolean; epoch: number }
  | { type: 'micError' | 'error' | 'fatal'; message: string }
  | { type: 'alive' }
  | { type: 'listening'; epoch: number }
  | { type: 'time'; seconds: number };

export const validPanelId = (v: unknown): v is string =>
  typeof v === 'string' && /^[A-Za-z0-9_-]{1,180}$/.test(v);
export const panelMode = (v: unknown): PanelMode => (v === 'invite' || v === 'round' ? v : 'open');
export const inPanel = (s: Setup, id: string) => !!id && (!s.members || s.members.includes(id));
export const allowed = (s: State, id: string) =>
  inPanel(s, id) && !s.allMuted && !s.muted.includes(id) && (!s.solo || s.solo === id);

// Limit specialist pronunciation variants to this person and to a name slot.
// Never replace words across a question or change a board's authored settings.
export function panelAliases(name: string, aliases: string[]): string[] {
  if (key(name) !== 'richard feynman') return aliases;
  return [
    ...new Set([
      ...aliases,
      'Rich',
      'Dick',
      'Fine Man',
      'Richard Fine Man',
      'Richard Fineman',
      'Fineman',
    ]),
  ];
}

// Evaluate placements before de-duplication so a hidden copy never masks a public one.
export function panelSeats(cards: unknown): Seat[] {
  const seen = new Set<string>(),
    ids = new Set<string>(),
    result: Seat[] = [];
  function walk(rows: unknown, depth: number) {
    if (!Array.isArray(rows) || depth > 10) return;
    for (const card of rows) {
      if (
        !card ||
        card.authorOnly ||
        card.hidden ||
        card.deleted ||
        card.archived ||
        card.visibility === 'author-only' ||
        card.visibility === 'hidden' ||
        card.tags?.includes?.('author-only')
      )
        continue;
      const c = card.conversation;
      if (
        c?.provider === 'atlas' &&
        validPanelId(card.id) &&
        validPanelId(c.atlasId) &&
        !ids.has(card.id) &&
        !seen.has(c.atlasId) &&
        !c.reviewExcluded &&
        !c.event &&
        !c.alterEgo &&
        !c.interview &&
        !c.communitySummary &&
        !c.souvenir &&
        c.enabled !== false &&
        c.transfer?.enabled !== false
      ) {
        const settings = transferSettings(c.transfer);
        seen.add(c.atlasId);
        ids.add(card.id);
        result.push({
          ...settings,
          aliases: panelAliases(clean(card.title, 100), settings.aliases),
          cardId: card.id,
          atlasId: c.atlasId,
          kind: 'talking',
          image: clean(card.imageUrl, 2048),
          name: clean(card.title, 100) || 'Talking Card',
          role: clean(card.subtitle, 140),
        });
      }
      walk(card.relatedCards, depth + 1);
    }
  }
  walk(cards, 0);
  return result;
}

type Request =
  | { kind: 'question'; ids: string[]; only: boolean; round: boolean; everyone: boolean }
  | { kind: 'control'; command: Command }
  | { kind: 'clarify'; choices: string[]; action?: Action }
  | { kind: 'unknown' };
const ids = (people: TalkingCardPeer[]) => people.map((p) => p.cardId);
const candidates = (s: string, seats: Seat[]) => transferSelection(s.trim(), seats);
const fillers =
  /^(?:(?:and|yeah|alright|all right|oh|ok|okay|um|uh|well|so|please|hey|hi|actually|i mean|no i meant|i meant|no|hello|thanks|thank you|now) )+/;
const starters =
  /^(?:let s|jump|weigh|chime|talk|join|over|help|walk|suppose|imagine|how|which|where|when|what|why|who|can|will|would|could|do|does|did|are|is|has|have|tell|give|explain|your|answer|go|please|first|next|then|let|speak|respond|share|take|comment|any|i|you|should|discuss|thoughts|agree|que|como|qu|quel|wie|pourquoi|comment|tu|puedes)\b/;
function vocative(text: string, seats: Seat[], explicit: boolean): TalkingCardPeer[] {
  const words = text.replace(/^(\p{L}{3,})(?: \1)+(?= |$)/u, '$1').split(' ');
  for (let n = Math.min(6, words.length); n; --n) {
    const rest = words.slice(n).join(' ');
    if (rest && !starters.test(rest) && !explicit) continue;
    const found = candidates(words.slice(0, n).join(' '), seats);
    if (found.length) return found;
  }
  return [];
}

// Only the moderator's final utterance enters this function. A mention in the
// body of a question, a quoted command, or an AI proposal cannot grant the floor.
export function routeQuestion(raw: string, seats: Seat[], last = ''): Request {
  const quoted = raw.trim().replace(/["“][^"”]*["”]/g, ' quotation ');
  const k = key(quoted)
    .replace(fillers, '')
    .replace(/ (?:please|thanks|thank you)$/, '');
  const controls: Record<string, Action> = {
    'mute all': 'muteAll',
    'mute everyone': 'muteAll',
    'mute all ai': 'muteAll',
    'unmute all': 'unmuteAll',
    'unmute everyone': 'unmuteAll',
    'end solo': 'clearSolo',
    'stop solo': 'clearSolo',
    'stop talking': 'stop',
    'stop speaking': 'stop',
    'hold on': 'stop',
    wait: 'stop',
    pause: 'pause',
    'pause the panel': 'pause',
    stop: 'stop',
    'take the floor': 'stop',
    skip: 'skip',
    'next speaker': 'skip',
  };
  if (Object.hasOwn(controls, k)) return { kind: 'control', command: { action: controls[k] } };
  const cmd =
    /^(unmute|mute (?:all|everyone) (?:but|except)|mute|solo|only|make|change host to) (.+)$/.exec(
      k,
    );
  if (
    cmd &&
    (cmd[1] !== 'only' || / until i say otherwise$/.test(k)) &&
    (cmd[1] !== 'make' || / (?:the )?host$/.test(k))
  ) {
    const action =
      (
        { mute: 'mute', unmute: 'unmute', make: 'host', 'change host to': 'host' } as Record<
          string,
          Action
        >
      )[cmd[1]] || 'solo';
    const name = cmd[2].replace(/(?: until i say otherwise| (?:the )?host)$/, '');
    const found = candidates(name, seats);
    return found.length === 1
      ? { kind: 'control', command: { action, id: found[0].cardId } }
      : found.length
        ? { kind: 'clarify', choices: ids(found), action }
        : { kind: 'unknown' };
  }
  const round = /\b(?:discuss (?:this|it) together|round ?table|go around the room)\b/.test(k);
  const everyone =
    /\b(?:everyone|everybody|each of you|all of you) (?:give |share |offer )?(?:me )?(?:one|a) (?:thought|opinion|answer|idea|sentence|view)\b/.test(
      k,
    );
  const only =
    /^(only|just) | (no one else|only|alone|for this question only)$/.test(k) ||
    / (?:for )?this question only\b/.test(k);
  const question = (people: string[]): Request => ({
    kind: 'question',
    ids: people,
    only,
    round,
    everyone,
  });
  if (everyone) return question([]);
  const resolve = (peers: TalkingCardPeer[]): Request =>
    peers.length === 1 ? question(ids(peers)) : { kind: 'clarify', choices: ids(peers) };
  const correction = k
    .split(/\b(?:no actually|actually|no i meant|i mean|i meant|sorry i meant|rather let)\b/)
    .at(-1)!
    .trim();
  let lead = correction
    .replace(fillers, '')
    .replace(/^(?:just |only )/, '')
    .replace(/(?: for this question| no one else| only| alone| instead)$/, '');
  // "Thanks Albert. Richard, do you agree?" also arrives without punctuation.
  // Strip the previous person's name only if another address follows it.
  if (/^(?:thank you|thanks)\b/.test(key(quoted))) {
    const words = lead.split(' ');
    for (let n = 1; n < Math.min(6, words.length); n++) {
      const rest = words.slice(n).join(' ').replace(fillers, '');
      if (
        candidates(words.slice(0, n).join(' '), seats).length &&
        vocative(rest, seats, false).length
      ) {
        lead = rest;
        break;
      }
    }
  }
  // "And you, Richard, what did she say?" is a direct address. Strip
  // the lead-in only when the next words actually name someone.
  const afterYou = lead.replace(/^(?:(?:what|how) about )?you /, '');
  if (lead !== afterYou && vocative(afterYou, seats, false).length) lead = afterYou;
  // In a panel the one-on-one recognizer only nominates a speaker. It cannot
  // start a transfer, create a chat or make its own speaker selection.
  const request = explicitTransfer(quoted, seats);
  const ordered = /\b(?:then|followed by)\b/.test(lead);
  if (!ordered && request?.kind === 'explicit' && request.peers.length === 1)
    return question(ids(request.peers));
  if (!ordered && request?.kind === 'choices' && /\bor\b/.test(lead))
    return { kind: 'clarify', choices: ids(request.peers) };
  if (
    /\b(?:don t|do not|never|not yet|never mind|cancel that|scratch that)\b/.test(lead) &&
    /^(?:let|ask|can|could|would|i |transfer|connect|talk|speak|hear|go to)/.test(lead)
  )
    return question([]);
  const prefix =
    /^(?:(?:i d like to |i d love to |i would love to |i would like to |i want to |i wanna |can we |can i |let s |could we |could i |may i |let me )?(?:start with|go (?:back )?to|turn to|hear (?:more )?from|hear|talk (?:to|with)|speak (?:to|with)|ask|switch to|transfer (?:me )?to|connect (?:me )?to|let|bring in|over to|question for|(?:my|this) question is for|i have a question for)|(?:could|can|would) you (?:please )?(?:ask|let|bring in|connect me to|transfer me to)) /;
  const explicit =
    /^.{2,45} (?:can i|could i|may i|i want to|i would like to|i d like to) (?:hear from|talk to|speak to|ask) (.+)$/.exec(
      lead,
    );
  const invitation =
    /^(?:(?:can|could|would|will)(?: (?:you|we|i) (?:please )?(?:get|have|let))?|i (?:want|d like|would like|d love)|let s have) (.{2,50}?) (?:please )?(?:to )?(?:answer|comment|respond|speak|explain|share|start|go first|weigh in|chime in|jump in|join|take (?:this|that)|in on this|give (?:us|me))\b/.exec(
      lead,
    ) ||
    /^(?:(?:can|could|may) (?:i|we) (?:get|hear|have)|i (?:want|d like|would like)(?: to hear)?) (.{2,50}?) s (?:take|opinion|thoughts|answer|view|perspective|response)\b/.exec(
      lead,
    );
  const addressee = (explicit?.[1] || lead).replace(prefix, '').replace(/^(?:please|uh|um) /, '');
  const target = invitation && addressee === lead ? invitation[1] : addressee;
  const parts = target.split(/\s+(?:first )?(?:and then|then|followed by)\s+/);
  const pair =
    /^(.{2,50}?) and (.{2,50}?)(?= (?:what|how|do|please|share|respond|give|can|would|could|your)\b|$)/.exec(
      target,
    );
  if (parts.length === 1 && pair && candidates(pair[1], seats).length)
    parts.splice(0, 1, pair[1], pair[2]);
  const sequence: string[] = [];
  for (const part of parts) {
    const found = vocative(
      part.replace(/^(?:go to|let|ask|hear from) /, ''),
      seats,
      target !== lead,
    );
    if (found.length > 1) return { kind: 'clarify', choices: ids(found) };
    if (!found.length) break;
    if (!sequence.includes(found[0].cardId)) sequence.push(found[0].cardId);
  }
  if (sequence.length && sequence.length === parts.length) return question(sequence);
  if (request?.peers.length) {
    if (request.kind === 'explicit') return resolve(request.peers);
    return { kind: 'clarify', choices: ids(request.peers) };
  }
  // Keep an unpunctuated final address narrow: "agree with Richard" is
  // about Richard, whereas "do you agree Richard" gives him the floor.
  const endName =
    /^(?:(?:what|how) about(?: you)?|you|over to|(?:what (?:are|would be) )?your (?:thoughts|take|opinion|view)(?: on (?:that|this|it))?|(?:what|how) (?:do|would|did) you (?:think|say|feel|make of (?:that|this|it)|see (?:that|this|it))(?: (?:about|of|on|to) (?:that|this|it))?|(?:do|would) you agree(?: with (?:that|this|him|her|them))?|are you (?:there|with us|listening)|can you (?:hear me|hear us|respond|comment|weigh in|help)) (.{2,60})$/.exec(
      lead,
    );
  if (endName && !/^(?:about|of|on|with|to|for|that|when|if|is|was)\b/.test(endName[1])) {
    const matches = transferChoice(endName[1], seats);
    if (matches.length) return resolve(matches);
  }
  const addressed = transferChoice(lead, seats);
  if (addressed.length) return resolve(addressed);
  if (sequence.length || target !== lead || only) return { kind: 'unknown' };
  const tail = /(?:,|，|؟)\s*([^,，؟?!]{2,48})[?!.\s]*$/.exec(quoted);
  if (tail) {
    const found = candidates(key(tail[1]), seats);
    if (found.length)
      return found.length === 1 ? question(ids(found)) : { kind: 'clarify', choices: ids(found) };
  }
  const first = quoted.split(/[,，、:]/)[0];
  if (first !== quoted && !starters.test(key(first))) {
    const found = candidates(key(first).replace(fillers, ''), seats);
    if (found.length)
      return found.length === 1 ? question(ids(found)) : { kind: 'clarify', choices: ids(found) };
    if (
      /^\p{Lu}[\p{L}.' -]{1,30}$/u.test(first) &&
      !/^(?:everyone|everybody|panel|all|hello|okay|hey|so|well|please|now|thanks|folks|friends|team|panelists)$/i.test(
        first,
      )
    )
      return { kind: 'unknown' };
  }
  if (
    last &&
    /^(?:go on|continue|why|why not|say more|tell me more|elaborate|and then|keep going|(?:can|could|would|will) you (?:elaborate|expand|continue|clarify|explain|give (?:us|me) an example|say more|go on|go deeper|tell me more)|what (?:do|did) you mean|why (?:do|did|would) you|how (?:do|did|would) you know|you (?:said|mentioned|were saying)|what about (?:you|that)$|do you agree$|what do you think$)\b/.test(
      k,
    )
  )
    return question([last]);
  return question([]);
}

// Only apply this to unaddressed questions. An explicit person, mute,
// invitation-only rule or round always takes priority.
export function asksAnother(text: string): boolean {
  return /^(?:what (?:about|do) the (?:others|rest of you)|(?:does |can |would )?(?:anyone|somebody|someone|who) else|another (?:view|perspective|opinion)|any other (?:views|thoughts|ideas|opinions))\b/.test(
    key(text).replace(fillers, ''),
  );
}

export function rankSpeakers(
  text: string,
  seats: Seat[],
  history: Line[],
  host: string,
  exclude: string[] = [],
) {
  const words = new Set(
    key(text)
      .split(' ')
      .filter(
        (w) =>
          w.length > 2 &&
          !/^(?:the|that|what|why|and|you|how|from|can|please|with|would|this|about|your|for|are|think|give|one|all)$/.test(
            w,
          ),
      ),
  );
  const recent = history.filter((l) => l.id).slice(-4);
  return seats
    .filter((p) => !exclude.includes(p.cardId))
    .map((p) => {
      const bio = new Set(key([p.role, p.recommendFor, ...p.topics].join(' ')).split(' '));
      const matches = [...words].filter((w) => bio.has(w)).length;
      const count = recent.filter((l) => l.id === p.cardId).length;
      const score =
        0.55 * Math.min(1, matches) +
        0.25 * Number(recent.at(-1)?.id === p.cardId) +
        0.2 * Number(!count) -
        0.15 * Math.max(0, count - 1);
      return { id: p.cardId, score, matches };
    })
    .sort((a, b) => b.score - a.score || Number(b.id === host) - Number(a.id === host));
}
