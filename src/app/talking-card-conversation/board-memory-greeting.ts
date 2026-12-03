import type { BoardMemoryView } from '../../../functions/src/board-memory-model';

/** A short, source-backed reminder; older memories need no migration or model call. */
export function briefBoardMemoryReminder(value: string | undefined): string {
  const clean = (value || '').replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim();
  const sentence = clean;
  let result = '';
  for (const word of sentence.split(' ').slice(0, 22)) {
    if (result.length + word.length + 1 > 150) break;
    result += `${result ? ' ' : ''}${word}`;
  }
  result = result.replace(/[.!?。！？,;:\s]+$/u, '');
  return result && result.length < sentence.replace(/[.!?。！？]+$/u, '').length ? `${result}…` : result;
}

/** Constant-time, local greeting: never an extra model call before speech. */
export function boardMemoryGreeting(original: string, memory: BoardMemoryView | null | undefined, cardId: string, language: string, includeOriginal = true): string {
  if (!memory) return original;
  const name = memory.preferredName;
  const peer = memory.handoffPeer;
  const last = memory.enabled ? peer
    ? [...memory.encounters].reverse().find(encounter => encounter.cardId === peer.cardId && encounter.atlasId === peer.atlasId)
      || { cardId: peer.cardId, avatarName: peer.name, summary: '', topic: '' }
    : memory.encounters.at(-1) : undefined;
  if (!name && !last) return original;
  const copies: Record<string, [string,string,string,string,string]> = {
    en: ['Hello', 'Welcome back', 'You last spoke with', 'Would you like to pick up that conversation, or start something new?', 'Last time'],
    fr: ['Bonjour', 'Bon retour', 'Vous avez parlé la dernière fois avec', 'Souhaitez-vous reprendre cette conversation ou commencer autre chose ?', 'La dernière fois'],
    es: ['Hola', 'Bienvenido de nuevo', 'La última vez hablaste con', '¿Quieres retomar esa conversación o empezar algo nuevo?', 'La última vez'],
    pt: ['Olá', 'Bem-vindo de volta', 'Você conversou pela última vez com', 'Quer continuar aquela conversa ou começar algo novo?', 'Da última vez'],
    de: ['Hallo', 'Willkommen zurück', 'Du hast zuletzt gesprochen mit', 'Möchtest du das Gespräch fortsetzen oder etwas Neues beginnen?', 'Beim letzten Mal'],
    it: ['Ciao', 'Bentornato', 'L’ultima volta hai parlato con', 'Vuoi riprendere quella conversazione o iniziare qualcosa di nuovo?', 'L’ultima volta'],
    ja: ['こんにちは', 'おかえりなさい', '前回お話しした相手は', '前の会話の続きを話しますか？それとも新しい話題にしますか？', '前回の話題'],
    ko: ['안녕하세요', '다시 오신 것을 환영합니다', '지난번에 대화한 상대는', '이전 대화를 이어갈까요, 아니면 새로운 이야기를 시작할까요?', '지난번 이야기'],
    zh: ['你好', '欢迎回来', '你上次交谈的对象是', '你想继续上次的对话，还是聊点新的？', '上次的话题'],
    ar: ['مرحبًا', 'أهلًا بعودتك', 'تحدثت آخر مرة مع', 'هل تود متابعة تلك المحادثة أم بدء موضوع جديد؟', 'في المرة السابقة'],
    hi: ['नमस्ते', 'फिर से स्वागत है', 'पिछली बार आपने बात की थी', 'क्या आप पिछली बातचीत जारी रखना चाहेंगे या कुछ नया शुरू करें?', 'पिछली बार'],
    ru: ['Здравствуйте', 'С возвращением', 'В прошлый раз вы говорили с', 'Хотите продолжить тот разговор или начать новый?', 'В прошлый раз'],
  };
  const c = copies[language] || copies['en'];
  const hello = `${last ? c[1] : c[0]}${name ? `, ${name}` : ''}.`;
  const reminder = last ? briefBoardMemoryReminder(last.topic || last.summary) : '';
  if (last && reminder) return [hello, last.cardId !== cardId ? `${c[2]} ${last.avatarName}.` : '', `${c[4]}: ${reminder}${/[.…!?。！？]$/u.test(reminder) ? '' : '.'}`, c[3]].filter(Boolean).join(' ');
  // Do not invite someone to resume an unidentified conversation while the
  // background summary is still pending. The normal opening remains useful.
  return !includeOriginal ? hello : `${hello} ${original.replace(/^(?:hi|hello|hey)[!,.]?\s*/i, '')}`;
}
