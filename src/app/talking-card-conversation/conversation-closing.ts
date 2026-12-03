import { contentLanguageDetails, type ContentLanguage } from '../../../functions/src/content-language';

/** Match a complete closing clause, rather than a keyword inside another request. */
function isClosingClause(message: string, guideName = ''): boolean {
  const normalize = (value: string) => value.normalize('NFKC').toLowerCase().replace(/[’‘]/g, "'")
    .replace(/[.!?,。！？，、]+/g, ' ').replace(/\s+/g, ' ').trim();
  let text = normalize(message);
  if (text.length > 240) return false;
  // Addressing the actual guide should work for every avatar, without accepting
  // arbitrary trailing words that could contain a new question.
  const name = normalize(guideName);
  for (const address of [...new Set([name, name.split(' ')[0]])].filter(Boolean)) {
    if (text.startsWith(`${address} `)) text = text.slice(address.length).trim();
    if (text.endsWith(` ${address}`)) text = text.slice(0, -address.length).trim();
  }
  if (/^(?:no|not)\s+(?:goodbye|bye|end (?:the|this))/u.test(text)) return false;
  const polite = '(?:(?:ok(?:ay)?|alright|great|perfect|well|yes|no|and|thank you(?: very much)?|thanks(?: so much)?|amy)\\s+)*';
  const finish = "(?:(?:i (?:think|guess) )?(?:i(?:'m| am) (?:(?:all )?(?:done|finished)|all set)|we(?:'re| are) (?:(?:all )?(?:done|finished)|all set)|all done|that(?:'s| is) (?:all(?: i need)?|it)|that (?:should|will) be (?:all|it)|no (?:(?:more|further|other) )?questions|(?:i|we) (?:don't|do not) have (?:any )?(?:(?:more|further|other) )?questions|(?:i|we) have no (?:(?:more|further|other) )?questions|that answers (?:all )?my questions|you(?:'ve| have) answered (?:all )?my questions|nothing else|goodbye|bye(?: bye)?|end (?:the|this) (?:call|conversation)))";
  const pleasure = "(?:(?:it (?:was|has been)|it's been|this was|that was)\\s+)?(?:(?:really|so|very)\\s+)?(?:great|nice|lovely|wonderful|a pleasure) (?:talking|speaking|chatting) (?:to|with) you";
  const closing = `(?:${finish}|${pleasure})`;
  const tail = `(?:for now|for today|now|today|thank(?: you(?: very much)?)?|thanks(?: so much)?|amy|please|and|you too|${closing})`;
  if (new RegExp(`^${polite}${closing}(?:\\s+${tail})*$`).test(text)) return true;
  return /^(?:c'est tout|j'ai terminé|au revoir|terminé|ya terminé|eso es todo|adiós|terminei|é tudo|até logo|das war alles|ich bin fertig|auf wiedersehen|ho finito|è tutto|arrivederci|もう大丈夫です|以上です|さようなら|我说完了|就这些|再见|다 됐어요|이제 끝났어요|안녕히 계세요|انتهيت|هذا كل شيء|مع السلامة|बस इतना ही|मेरी बात पूरी हो गई|до свидания|я закончил|я закончила|это всё)(?:\s+(?:merci|gracias|obrigad[oa]|danke|grazie|ありがとう|谢谢|감사합니다|شكرا|धन्यवाद|спасибо))*$/u.test(text);
}

/** Polite acknowledgements after a goodbye are not a request to reopen the call. */
export function isClosingAcknowledgement(message: string, guideName = ''): boolean {
  let text = message.normalize('NFKC').toLowerCase().replace(/[’‘]/g, "'").replace(/[.!?,。！？，、]+/g, ' ').replace(/\s+/g, ' ').trim();
  const name = guideName.normalize('NFKC').toLowerCase().trim();
  for (const address of [...new Set([name, name.split(' ')[0]])].filter(Boolean)) {
    if (text === address) return true;
    if (text.endsWith(` ${address}`)) text = text.slice(0, -address.length).trim();
  }
  return /^(?:(?:yes|yeah|ok|okay|alright|great|perfect|thanks(?: so much)?|thank you(?: so| very)? much|thank you|please|and|you too|take care|see you(?: later| soon| next time)?|have a (?:nice|good|great|wonderful) (?:day|evening|night|weekend)|i appreciate (?:it|your help|your time)|you(?: were| are| have been|'ve been) (?:(?:really|very|so) )?(?:amazing|helpful|great|kind|wonderful|excellent)|you (?:did|have done) a (?:(?:really|very) )?(?:great|good|wonderful|amazing) job)(?:\s+|$))+$/u.test(text);
}

/** A closing may follow praise or thanks in a longer turn. Every later clause
 * must still be a closing/courtesy, so a new question always keeps the call open. */
export function isConversationGoodbye(message: string, guideName = ''): boolean {
  if (message.length > 2000) return false;
  const text = message.normalize('NFKC').toLowerCase().replace(/[’‘]/g, "'");
  if (/\b(?:do not|don't|never)\s+(?:(?:please|ever)\s+)?(?:end|stop|close|hang up)|\b(?:i'm|i am|we're|we are)\s+not\s+(?:done|finished|all set)/u.test(text)) return false;
  if (isClosingClause(message, guideName)) return true;
  const clauses = message.split(/[.!?。！？,，;；\n]+/u).map(clause => clause.trim()).filter(Boolean);
  return clauses.some((clause, index) => isClosingClause(clause, guideName)
    && clauses.slice(index + 1).every(tail => isClosingClause(tail, guideName) || isClosingAcknowledgement(tail, guideName)));
}

export function conversationClosingInstruction(language: ContentLanguage): string {
  return `When the visitor clearly says they have no more questions, are finished, or says something like "it was great talking to you", give a brief, warm farewell in ${contentLanguageDetails(language).name}. A casual thank-you during an ongoing discussion is not a request to end the call. Do not ask another question after the farewell. Let them know they can return for another conversation. Finish speaking the whole farewell before using end_call if available; the app can also end the call after your farewell audio finishes. Do not claim you cannot end the conversation or ask the visitor to hang up. If they ask a new question or say they are not finished, continue the conversation instead.`;
}
