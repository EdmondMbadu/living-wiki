import { conversationalName, type BoardMemoryView } from '../../../functions/src/board-memory-model';
import { usableMemoryOpening } from '../../../functions/src/board-memory-opening';

export function boardVisitorName(memory: BoardMemoryView | null | undefined, accountName?: string | null): string {
  if (memory?.preferredName) return conversationalName(memory.preferredName, memory.preferredNameSource !== 'account');
  return accountName?.includes('@') ? '' : conversationalName(accountName);
}

/** Cached spoken copy only: never read internal notes or wait for a model before speech. */
export function boardMemoryGreeting(original: string, memory: BoardMemoryView | null | undefined, cardId: string, language: string, includeOriginal = true, name = boardVisitorName(memory)): string {
  const peer = memory?.handoffPeer;
  const ready = memory?.enabled ? memory.encounters.filter(row => usableMemoryOpening(row.opening, language))
    .sort((a,b) => (a.opening?.sourceAt ?? a.at) - (b.opening?.sourceAt ?? b.at)) : [];
  const last = peer ? [...ready].reverse().find(row => row.cardId === peer.cardId && row.atlasId === peer.atlasId) : ready.at(-1);
  const recent = memory?.enabled ? memory.recentDialogue?.[0] : undefined;
  const returning = memory?.enabled && (memory.encounters.length > 0 || !!peer || !!recent);
  if (!name && !returning) return original;
  const copies: Record<string, [string, string, string]> = {
    en: ['Hello', 'Welcome back', 'Want to continue there?'],
    fr: ['Bonjour', 'Bon retour', 'On continue sur ce sujet ?'],
    es: ['Hola', 'Bienvenido de nuevo', '¿Seguimos con ese tema?'],
    pt: ['Olá', 'Bem-vindo de volta', 'Quer continuar nesse assunto?'],
    de: ['Hallo', 'Willkommen zurück', 'Möchtest du daran anknüpfen?'],
    it: ['Ciao', 'Bentornato', 'Vuoi continuare da lì?'],
    ja: ['こんにちは', 'おかえりなさい', '続きをお話ししますか？'],
    ko: ['안녕하세요', '다시 오신 것을 환영합니다', '이어서 이야기할까요?'],
    zh: ['你好', '欢迎回来', '想接着聊吗？'],
    ar: ['مرحبًا', 'أهلًا بعودتك', 'هل نتابع الحديث عن ذلك؟'],
    hi: ['नमस्ते', 'फिर से स्वागत है', 'क्या वहीं से आगे बढ़ें?'],
    ru: ['Здравствуйте', 'С возвращением', 'Продолжим эту тему?'],
  };
  const c = copies[language] || copies['en'];
  const hello = `${returning ? c[1] : c[0]}${name ? `, ${name}` : ''}.`;
  // Never speak raw stored dialogue. Offer to resume before using older cached copy.
  if (recent && (!peer || recent.cardId === peer.cardId)) {
    if (language !== 'en') return hello;
    const subject = recent.cardId === cardId ? 'our conversation' : 'your conversation with ' + recent.name;
    return hello + ' Would you like to continue ' + subject + '?';
  }
  if (last?.opening) return [hello, last.cardId === cardId ? last.opening.self : last.opening.peer, c[2]].join(' ');
  return !includeOriginal ? hello : `${hello} ${original.replace(/^(?:hi|hello|hey)[!,.]?\s*/i, '')}`.trim();
}
