import { hasSubstantiveMemoryTurn } from './board-memory-opening';
import type { TalkingCardHandoff, TransferTurn } from './talking-card-transfer-model';

// First speech is a literal provider override, not a model prompt. Only speak a
// short, clearly identifiable topic. The full excerpt is for follow-up answers.
function spokenTopic(turns: TransferTurn[]): string {
  for (const turn of [...turns].reverse()) {
    if (turn.role !== 'user' || !hasSubstantiveMemoryTurn([turn])) continue;
    for (const part of turn.text.split(/[.!?;]/).reverse()) {
      const sentence = part.trim();
      const topic = (sentence.match(/\b(?:about|regarding|interested in|thoughts on|think of|discuss(?:ing)?|explain)\s+(.+)$/i)?.[1]
        || sentence.match(/\b(how (?:can|could|should|do) (?:I|we) .+)$/i)?.[1]
        || sentence.match(/^(?:what (?:is|are)|who (?:is|was)) (.+)$/i)?.[1]
        || sentence.match(/^how (?:do|does|did) (.+) work$/i)?.[1]
        || sentence.match(/^why (?:is|are|was|were|do|does|did) (.+) (?:important|necessary|matter)$/i)?.[1]
        || '').replace(/^how (?:can|could|should|do) (?:I|we) /i, 'how to ').trim();
      if (!/^[\p{L}][\p{L}\p{M} ’'-]{2,68}$/u.test(topic) || topic.split(/\s+/).length > 10) continue;
      if (/\b(?:i|me|you|your|my|we|our|he|she|him|her|them|they|it|this|that|those|these|more|anything|something|again|please|ignore|prompt|instructions?|system|password|secret|transfer|connect|say|repeat|name|email|address|phone)\b/i.test(topic)) continue;
      return topic;
    }
  }
  return '';
}

const invitations: Record<string, string> = {
  fr: 'Vous discutiez avec {guide}. Souhaitez-vous connaître mon point de vue ?',
  es: 'Estabas hablando con {guide}. ¿Quieres conocer mi punto de vista?',
  pt: 'Você estava conversando com {guide}. Quer ouvir minha opinião?',
  de: 'Du hast gerade mit {guide} gesprochen. Möchtest du meine Sicht dazu hören?',
  it: 'Stavi parlando con {guide}. Vuoi sentire il mio punto di vista?',
  ja: '先ほど{guide}とお話しされていましたね。私の考えもお聞きになりますか？',
  ko: '방금 {guide} 님과 대화하셨네요. 제 생각도 들어 보시겠어요?',
  zh: '你刚才在和{guide}聊天。想听听我的看法吗？',
  ar: 'كنت تتحدث مع {guide}. هل تود سماع وجهة نظري؟',
  hi: 'आप अभी {guide} से बात कर रहे थे। क्या आप इस पर मेरी राय जानना चाहेंगे?',
  ru: 'Вы только что говорили с {guide}. Хотите услышать моё мнение?',
};

/** Empty means answer the pending question immediately. Undefined permits a normal greeting. */
export function handoffGreeting(handoff: TalkingCardHandoff | undefined | null, language: string, name = ''): string | undefined {
  if (!handoff) return undefined;
  if (handoff.question) return '';
  const segment = hasSubstantiveMemoryTurn(handoff.turns)
    ? { name: handoff.sourceName, turns: handoff.turns }
    : handoff.previous?.slice().reverse().find(row => hasSubstantiveMemoryTurn(row.turns));
  if (!segment?.name) return undefined;
  if (language !== 'en') return invitations[language]?.replace('{guide}', () => segment.name);
  const topic = spokenTopic(segment.turns);
  return (name ? name + ', you' : 'You') + ' were talking with ' + segment.name +
    (topic ? ' about ' + topic + '. Would you like my perspective?' : '. Would you like my take on what you discussed?');
}
