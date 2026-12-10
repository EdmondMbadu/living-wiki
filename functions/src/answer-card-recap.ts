/** Presentation for existing public recap excerpts; never reads private transcripts. */
export function answerRecapParagraphs(value: unknown): string[] {
  if (typeof value !== 'string') return [];
  const preview = value.trim().slice(0, 900);
  const paragraphs = preview
    .split(/\n\s*\n/)
    .map((part) => part.trim())
    .filter(Boolean);
  // Legacy storage caps excerpts at 900 characters. Prefer complete paragraphs
  // to an unfinished question; use an ellipsis for a single truncated paragraph.
  if (value.length >= 900 && !/[.!?…。！？؟۔]["”'»]?$/.test(preview)) {
    if (paragraphs.length > 1) paragraphs.pop();
    else if (paragraphs.length) paragraphs[0] = paragraphs[0].replace(/\s+\S*$/, '') + '…';
  }
  return paragraphs;
}
