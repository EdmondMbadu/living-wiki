import type { BoardMemoryView } from '../../../functions/src/board-memory-model';

/** Constant-time, local greeting: never an extra model call before speech. */
export function boardMemoryGreeting(original: string, memory: BoardMemoryView | null | undefined, cardId: string, language: string, includeOriginal = true): string {
  if (!memory) return original;
  const name = memory.preferredName;
  const last = memory.enabled ? memory.handoffPeer ? { cardId: memory.handoffPeer.cardId, avatarName: memory.handoffPeer.name } : memory.encounters.at(-1) : undefined;
  if (!name && !last) return original;
  const copies: Record<string, [string,string,string,string]> = {
    en: ['Hello', 'Welcome back', 'You last spoke with', 'Would you like to pick up that conversation, or start something new?'],
    fr: ['Bonjour', 'Bon retour', 'Vous avez parlé la dernière fois avec', 'Souhaitez-vous reprendre cette conversation ou commencer autre chose ?'],
    es: ['Hola', 'Bienvenido de nuevo', 'La última vez hablaste con', '¿Quieres retomar esa conversación o empezar algo nuevo?'],
    pt: ['Olá', 'Bem-vindo de volta', 'Você conversou pela última vez com', 'Quer continuar aquela conversa ou começar algo novo?'],
    de: ['Hallo', 'Willkommen zurück', 'Du hast zuletzt gesprochen mit', 'Möchtest du das Gespräch fortsetzen oder etwas Neues beginnen?'],
    it: ['Ciao', 'Bentornato', 'L’ultima volta hai parlato con', 'Vuoi riprendere quella conversazione o iniziare qualcosa di nuovo?'],
    ja: ['こんにちは', 'おかえりなさい', '前回お話しした相手は', '前の会話の続きを話しますか？それとも新しい話題にしますか？'],
    ko: ['안녕하세요', '다시 오신 것을 환영합니다', '지난번에 대화한 상대는', '이전 대화를 이어갈까요, 아니면 새로운 이야기를 시작할까요?'],
    zh: ['你好', '欢迎回来', '你上次交谈的对象是', '你想继续上次的对话，还是聊点新的？'],
    ar: ['مرحبًا', 'أهلًا بعودتك', 'تحدثت آخر مرة مع', 'هل تود متابعة تلك المحادثة أم بدء موضوع جديد؟'],
    hi: ['नमस्ते', 'फिर से स्वागत है', 'पिछली बार आपने बात की थी', 'क्या आप पिछली बातचीत जारी रखना चाहेंगे या कुछ नया शुरू करें?'],
    ru: ['Здравствуйте', 'С возвращением', 'В прошлый раз вы говорили с', 'Хотите продолжить тот разговор или начать новый?'],
  };
  const c = copies[language] || copies['en'];
  const hello = `${last ? c[1] : c[0]}${name ? `, ${name}` : ''}.`;
  return last ? [hello, last.cardId !== cardId ? `${c[2]} ${last.avatarName}.` : '', c[3]].filter(Boolean).join(' ')
    : !includeOriginal ? hello : `${hello} ${original.replace(/^(?:hi|hello|hey)[!,.]?\s*/i, '')}`;
}
