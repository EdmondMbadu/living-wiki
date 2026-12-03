import { contentLanguageDetails, type ContentLanguage } from '../../../functions/src/content-language';

/** A thank-you alone, a negation, or a follow-up question must not hang up the call. */
export function isConversationGoodbye(message: string, guideName = ''): boolean {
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
  const finish = "(?:i(?:'m| am) (?:(?:all )?(?:done|finished)|all set)|we(?:'re| are) (?:(?:all )?(?:done|finished)|all set)|all done|that(?:'s| is) (?:all(?: i need)?|it)|no (?:more|further|other) questions|i (?:don't|do not) have (?:any )?(?:more|further|other) questions|i have no (?:more|further|other) questions|that answers (?:all )?my questions|you(?:'ve| have) answered (?:all )?my questions|nothing else|goodbye|bye(?: bye)?|end (?:the|this) (?:call|conversation))";
  const pleasure = "(?:(?:it (?:was|has been)|it's been|this was|that was)\\s+)?(?:(?:really|so|very)\\s+)?(?:great|nice|lovely|wonderful|a pleasure) (?:talking|speaking|chatting) (?:to|with) you";
  const closing = `(?:${finish}|${pleasure})`;
  const tail = `(?:for now|now|today|thank(?: you(?: very much)?)?|thanks(?: so much)?|amy|please|and|you too|${closing})`;
  if (new RegExp(`^${polite}${closing}(?:\\s+${tail})*$`).test(text)) return true;
  return /^(?:c'est tout|j'ai terminé|au revoir|terminé|ya terminé|eso es todo|adiós|terminei|é tudo|até logo|das war alles|ich bin fertig|auf wiedersehen|ho finito|è tutto|arrivederci|もう大丈夫です|以上です|さようなら|我说完了|就这些|再见|다 됐어요|이제 끝났어요|안녕히 계세요|انتهيت|هذا كل شيء|مع السلامة|बस इतना ही|मेरी बात पूरी हो गई|до свидания|я закончил|я закончила|это всё)(?:\s+(?:merci|gracias|obrigad[oa]|danke|grazie|ありがとう|谢谢|감사합니다|شكرا|धन्यवाद|спасибо))*$/u.test(text);
}

export function conversationClosingInstruction(language: ContentLanguage): string {
  return `When the visitor clearly says they have no more questions, are finished, or says something like "it was great talking to you", give a brief, warm farewell in ${contentLanguageDetails(language).name}. A casual thank-you during an ongoing discussion is not a request to end the call. Do not ask another question after the farewell. Let them know they can return for another conversation. Finish speaking the whole farewell before using end_call if available; the app can also end the call after your farewell audio finishes. Do not claim you cannot end the conversation or ask the visitor to hang up. If they ask a new question or say they are not finished, continue the conversation instead.`;
}
