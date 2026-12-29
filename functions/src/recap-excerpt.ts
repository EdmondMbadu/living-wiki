import type { ContentLanguage } from './content-language';
import type { RecapTranscriptTurn } from './recap-email-transcript';
import { selectVisual } from './recap-selection';

// Synthesis and translation depend on the same provider. Keep the core
// reading experience available even when both calls would fail.
const labels: Record<ContentLanguage, [string, string, string, string]> = {
  en: [
    'Conversation excerpt',
    'Continue the conversation',
    'Conversation transcript attached',
    'You',
  ],
  fr: [
    'Extrait de la conversation',
    'Poursuivre la conversation',
    'Transcription en pièce jointe',
    'Vous',
  ],
  ja: ['会話の抜粋', '会話を続ける', '会話の記録を添付しました', 'あなた'],
  pt: ['Trecho da conversa', 'Continuar a conversa', 'Transcrição da conversa em anexo', 'Você'],
  es: ['Fragmento de la conversación', 'Continuar la conversación', 'Transcripción adjunta', 'Tú'],
  de: ['Gesprächsauszug', 'Gespräch fortsetzen', 'Gesprächsprotokoll im Anhang', 'Du'],
  zh: ['对话节选', '继续对话', '已附上对话记录', '你'],
  it: ['Estratto della conversazione', 'Continua la conversazione', 'Trascrizione allegata', 'Tu'],
  ko: ['대화 발췌', '대화 계속하기', '대화 기록이 첨부되었습니다', '나'],
  ar: ['مقتطف من المحادثة', 'متابعة المحادثة', 'نص المحادثة مرفق', 'أنت'],
  hi: ['बातचीत का अंश', 'बातचीत जारी रखें', 'बातचीत की प्रतिलिपि संलग्न है', 'आप'],
  ru: ['Фрагмент разговора', 'Продолжить разговор', 'Текст разговора во вложении', 'Вы'],
};

export function excerptLabels(language: ContentLanguage) {
  const [label, action, notice, you] = labels[language];
  return { label, action, notice, you };
}

// These labels must work when neither generation nor translation is available.
const followUpLabels: Record<ContentLanguage, [string, string, string]> = {
  en: ['Conversation follow-up', 'Continue with {name}', 'Return to board'],
  fr: ['Suite de votre conversation', 'Poursuivre la conversation avec {name}', 'Revenir au tableau'],
  ja: ['会話の振り返り', '{name}との会話を続ける', 'ボードに戻る'],
  pt: ['Sobre sua conversa', 'Continuar com {name}', 'Voltar ao painel'],
  es: ['Seguimiento de tu conversación', 'Continuar con {name}', 'Volver al tablero'],
  de: ['Nach dem Gespräch', 'Mit {name} weitersprechen', 'Zurück zum Board'],
  zh: ['对话回顾', '继续与{name}交谈', '返回看板'],
  it: ['Dopo la conversazione', 'Continua con {name}', 'Torna alla bacheca'],
  ko: ['대화 돌아보기', '{name} 님과 대화 계속하기', '보드로 돌아가기'],
  ar: ['متابعة المحادثة', 'تابع المحادثة مع {name}', 'العودة إلى اللوحة'],
  hi: ['बातचीत की झलक', '{name} के साथ बातचीत जारी रखें', 'बोर्ड पर वापस जाएँ'],
  ru: ['Итоги беседы', 'Продолжить беседу с {name}', 'Вернуться к доске'],
};

export function offlineFollowUp(language: ContentLanguage) {
  const [label, resume, board] = followUpLabels[language];
  return { label, resume, board };
}

const farewell = /^(?:(?:well|oh|ah|okay|ok|alright|all right)[,!. ]+)?(?:goodbye|bye\b|farewell|thanks?\b|thank you\b|take care\b|it(?:'s|’s| is| was| has been) (?:a |an )?(?:genuine |real |great )?pleasure\b|au revoir\b|merci\b|adiós\b|gracias\b|tchau\b|obrigad[oa]\b|tschüss\b|danke\b|arrivederci\b|grazie\b|спасибо|до свидания|谢谢|再见|ありがとう|さようなら|감사합니다|안녕히|شكرا|شكرًا|مع السلامة|धन्यवाद|अलविदा)/iu;

/** Email-only. Pick one actual exchange and keep the answer in its original language.
 * No raw fallback text goes into public cards, art jobs or image requests. */
export function recapExcerpt(
  subject: string,
  turns: readonly RecapTranscriptTurn[],
  notice: string,
  guide?: string,
) {
  const usable = (s: string) => !/https?:\/\/|www\.|\S+@\S+|\d{6}|[<>]/iu.test(s);
  let question = '';
  let answer = '';
  let best = -1;
  for (let i = 1; i < turns.length; i++) {
    const a = turns[i],
      q = turns[i - 1];
    if (a.role !== 'assistant' || q.role !== 'user' || !usable(a.text)) continue;
    if (guide && (!a.text.trim() || (a.speaker && a.speaker !== guide) ||
        /^\[[^\]]+\]\s/u.test(a.text) || farewell.test(a.text))) continue;
    const prompt = usable(q.text) && q.text.length <= 96 && /[?？؟]$/u.test(q.text) ? q.text : '';
    if (guide && !prompt && farewell.test(q.text)) continue;
    const score = Math.min(a.text.length, 160) + (prompt ? 60 : 0);
    if (score > best || (!guide && score === best)) {
      best = score;
      question = prompt;
      answer = a.text.trim();
    }
  }
  const passage = Array.from(answer);
  if (passage.length > 280) {
    const prefix = passage.slice(0, 275).join('');
    const end = Math.max(
      ...['. ', '! ', '? ', '。', '！', '？', '।'].map((p) => prefix.lastIndexOf(p)),
    );
    answer = end >= 72 ? prefix.slice(0, end + 1) : prefix.trimEnd() + '…';
  }
  const context = [subject, question, answer].join(' ');
  return selectVisual({ headline: question || subject, lead: answer || notice }, context);
}
