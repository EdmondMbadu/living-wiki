import { isContentLanguage } from './content-language';
import { memoryText, statedName, type BoardMemoryOpening } from './board-memory-model';

export const BOARD_MEMORY_OPENING_VERSION = 1;

/** Skip social/memory-navigation turns, not short but genuine questions or facts. */
export function hasSubstantiveMemoryTurn(turns: Array<{ role: string; text: string }>): boolean {
  return turns.some(turn => turn.role === 'user' && turn.text.split(/[.!?。！？;\n]+/u).some(part => {
    const text = memoryText(part, 1400).toLowerCase().replace(/[’‘]/g, "'");
    if (!text) return false;
    if (/^(?:(?:hi|hello|hey|good morning|good evening|good afternoon|thanks|thank you|goodbye|bye|yes|no|ok|okay|great|please|well|alright|perfect|i'm done|i am done|that's all|that is all)[,!\s]*)+$/u.test(text)) return false;
    if (/^(?:thank you|thanks|it (?:was|has been) (?:great|nice|lovely)|it's been (?:great|nice|lovely))\b/u.test(text) && !/\b(?:what|why|how|when|where|explain|tell me)\b/u.test(text)) return false;
    if (/^(?:please\s+)?(?:what (?:did|have|had) (?:we|i) (?:discuss|talk|speak)|what (?:was|were) (?:our|the|my) (?:last|previous|prior|earlier) (?:conversation|chat|discussion)|do you remember me|(?:can you )?remind me (?:what|about))\b/u.test(text)) return false;
    if (statedName(part) && text.split(/\s+/).length <= 9 && !/\b(?:prefer|like|interested|want|need|because)\b/u.test(text)) return false;
    return (text.match(/[\p{L}\p{N}]+/gu)?.length || 0) >= 2 || /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]{2}/u.test(text);
  }));
}

/** Reject unsuitable cached copy wholesale. Never truncate an internal note into speech. */
export function cleanSpokenMemoryLine(value: unknown): string {
  const line = memoryText(value, 1000);
  if (!line || line.length > 170 || line.split(/\s+/u).length > 20 || /…|\.\.\.|[?？]/u.test(line)) return '';
  if (/\b(?:the (?:visitor|user|guest|guide)|previous conversation|prior conversation|asked what|reminded (?:them|you)|conversation (?:summary|recap)|memory (?:recall|retrieval))\b/iu.test(line)) return '';
  if (/^(?:summary|topic|last time)\s*:/iu.test(line)) return '';
  return line;
}

export function cachedMemoryOpening(value: any): BoardMemoryOpening | null {
  if (value?.substantive === false) return { version: BOARD_MEMORY_OPENING_VERSION, skipped: true };
  const language = value?.language;
  const self = cleanSpokenMemoryLine(value?.self);
  const peer = cleanSpokenMemoryLine(value?.peer);
  return isContentLanguage(language) && self && peer
    ? { version: BOARD_MEMORY_OPENING_VERSION, language, self, peer } : null;
}

export function usableMemoryOpening(value: BoardMemoryOpening | undefined, language: string): boolean {
  return value?.version === BOARD_MEMORY_OPENING_VERSION && !value.skipped && value.language === language
    && !!cleanSpokenMemoryLine(value.self) && !!cleanSpokenMemoryLine(value.peer);
}

export const MEMORY_OPENING_INSTRUCTION = 'Opening copy is spoken directly to the returning visitor, never an internal report. Identify the underlying subject, not the act of recalling a conversation. For example, a visitor asking what they discussed about presidential terms still means the subject is presidential terms, not memory retrieval. Return a concrete 3–8 word topic and two natural, complete, short sentences in the visitor language: self addresses the visitor as the same guide (e.g. "We were talking about presidential terms."); peer attributes it to the exact guide name provided (e.g. "You were talking with Teddy about presidential terms."). At most 16 words per sentence. No greeting, visitor name, invitation, labels, ellipses, "the visitor", "the guide", or narration about what someone asked or remembered. Never invent a subject. If there is only a greeting, goodbye, or recall request without a recoverable subject, mark substantive false and leave opening copy empty.';
