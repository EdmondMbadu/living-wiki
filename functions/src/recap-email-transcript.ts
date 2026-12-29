import { linkedRecapText, recapResources } from './recap-resources';
type RecapEmailCopy = (source: string) => string;

export type RecapTranscriptTurn = { role: 'user' | 'assistant'; text: string; speaker?: string };

// Voice directions belong to the audio renderer. Keep visitor text, citations,
// Markdown links and unrelated bracketed content intact.
const direction = /\[(?:(?:very|slightly|softly|gently|quietly|warmly)\s+)?(?:warm(?:ly)?|thoughtful(?:ly)?|reflective(?:ly)?|amused|playful(?:ly)?|chuckles?|laughs?|sighs?|whispers?|smiles?|soft(?:ly)?|pauses?|short pause|long pause|clears throat|curious(?:ly)?|excited(?:ly)?|serious(?:ly)?|calm(?:ly)?|gentle|gently|reassuring(?:ly)?|quiet(?:ly)?|sarcastic(?:ally)?|wry(?:ly)?|enthusiastic(?:ally)?)(?:\s+(?:softly|warmly|quietly|gently))?\](?!\()/giu;

export function cleanGuideSpeech(text: string): string {
  return text.replace(direction, '').replace(/[ \t]{2,}/g, ' ').replace(/ +([,.!?])/g, '$1').trim();
}

export function talkingCardTranscript(turns: readonly RecapTranscriptTurn[], guide: string): RecapTranscriptTurn[] {
  return turns.map(turn => {
    if (turn.role === 'user') return turn;
    const text = cleanGuideSpeech(turn.text);
    // Transfers prefix each guide's words with their name. Do not present
    // another speaker's words under this guide's portrait.
    const tag = /^\[([^\]\r\n]{1,140})\]\s+/u.exec(text);
    if (!tag) return { ...turn, text };
    const name = tag[1].trim();
    const current = name.toLowerCase() === guide.trim().toLowerCase();
    if (!current && !/^\p{Lu}[\p{L}\p{M} .’'-]{0,99}$/u.test(name)) return { ...turn, text };
    return { ...turn, speaker: current ? guide : name, text: text.slice(tag[0].length) };
  });
}
const escape = (value: string) => value.replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]!);

/** Older callers provide a labelled string; current senders pass structured turns. */
export function parseRecapTranscript(text: string): RecapTranscriptTurn[] {
  const turns: RecapTranscriptTurn[] = [];
  for (const line of text.split('\n')) {
    const match = /^(You|Living Wiki):\s?(.*)$/.exec(line);
    if (match) turns.push({ role: match[1] === 'You' ? 'user' : 'assistant', text: match[2] });
    else if (turns.length) turns[turns.length - 1].text += `\n${line}`;
    else if (line.trim()) turns.push({ role: 'assistant', text: line });
  }
  return turns;
}

/** Preserve the actual words spoken; localization applies only to interface labels. */
export function recapEmailTranscript(turns: readonly RecapTranscriptTurn[], copy: RecapEmailCopy, guideName = 'Living Wiki', resources: string[] = [], inline = true) {
  const meaningful = turns.filter(turn => turn.text.trim());
  if (!meaningful.length) return { html: '', text: '', transcript: '', complete: true };
  const you = copy('You');
  const transcript = meaningful.map(turn => `${turn.role === 'user' ? you : turn.speaker || guideName}: ${turn.text}`).join('\n\n');
  const links = recapResources(meaningful.map(t=>t.text).join('\n'), resources, copy);
  if (!inline) return { html: links.html, text: links.text, transcript, complete: false };
  const fragments: string[] = [];
  let bytes = 0;
  for (const turn of meaningful) {
    const label = turn.role === 'user' ? you : guideName;
    const fragment = `<div style="margin:0 0 14px;padding:14px 16px;border-left:3px solid ${turn.role === 'user' ? '#b99a48' : '#d9e5d7'};background:${turn.role === 'user' ? '#faf8f1' : '#f5f8f3'};border-radius:0 8px 8px 0;overflow-wrap:anywhere;word-break:break-word;"><p style="margin:0 0 5px;font-size:12px;line-height:1.5;font-weight:bold;color:#36533e;">${escape(label)}</p><p dir="auto" style="margin:0;font-size:14px;line-height:1.7;color:#34443b;white-space:pre-wrap;">${linkedRecapText(turn.text)}</p></div>`;
    const size = new TextEncoder().encode(fragment).byteLength;
    // Keep the HTML below common mail-app clipping limits. The attachment and
    // plain-text alternative always contain every supplied turn.
    if (bytes + size > 32_000) break;
    fragments.push(fragment); bytes += size;
  }
  const complete = fragments.length === meaningful.length;
  // Translation can change the HTML byte count; collect both labels so the
  // final render can safely cross the inline-preview threshold.
  const completeNote = copy('A complete text transcript is also attached to this email.');
  const previewNote = copy('Showing the beginning of your conversation. The complete transcript is attached to this email.');
  const note = complete ? completeNote : previewNote;
  return {
    html: links.html + `<section style="margin:28px 0 0;padding-top:24px;border-top:1px solid #dfe7dc;"><h2 style="margin:0 0 8px;font-size:20px;line-height:1.35;color:#183d29;">${escape(copy('Conversation transcript'))}</h2><p style="margin:0 0 18px;color:#647168;font-size:13px;line-height:1.6;">${escape(note)}</p>${fragments.join('')}</section>`,
    text: links.text + `\n${copy('Conversation transcript')}\n${transcript}\n`, transcript, complete,
  };
}
