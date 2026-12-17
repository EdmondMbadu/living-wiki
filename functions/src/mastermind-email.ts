import { visualRecapEmail } from './visual-recap-email';
import { selectVisual } from './recap-selection';
import { escapeEmail as e, recapResources } from './recap-resources';
import type {
  ExpertFeedback,
  ReviewExcerpt,
  ReviewSynthesis,
  ReviewTurn,
} from './mastermind-model';

export function mastermindEmail(data: {
  name: string;
  boardTitle: string;
  filename: string;
  url: string;
  expiry: string;
  summary: ReviewSynthesis;
  feedback: ExpertFeedback[];
  excerpts: ReviewExcerpt[];
  turns: ReviewTurn[];
}) {
  const { name, boardTitle, filename, url, expiry, summary, turns, excerpts } = data;
  const subject = 'Your Mastermind recap · ' + boardTitle.replace(/[\r\n]/g, ' ').slice(0, 90);
  const speaker = (t: ReviewTurn) => (t.role === 'user' ? name : t.expert);
  const transcript = turns.map((t) => `${t.seq}. ${speaker(t)}: ${t.text}`).join('\n\n');
  const resources = recapResources(turns.map((t) => t.text).join('\n'), summary.resources);
  const link = (p: ReviewExcerpt) => url + '&passage=' + encodeURIComponent(p.id);
  const quotes = excerpts
    .map(
      (p) =>
        `${p.location} · ${p.visual ? 'Visual reading' : 'Extracted text'}\n${p.text}\n${link(p)}`,
    )
    .join('\n\n');
  const visual =
    summary.visual ?? selectVisual({}, boardTitle + ' ' + filename + ' ' + summary.text);
  const headline = visual.headline || filename;
  const lead =
    visual.lead ||
    (summary.text.length > 360
      ? summary.text.slice(0, 355).replace(/\s+\S*$/, '') + '…'
      : summary.text);
  const question = summary.fallback
    ? summary.nextSteps[0] || ''
    : visual.question || 'Which idea would you like to explore next?';
  const steps = visual.steps;
  const notice =
    'Your full conversation is attached as a text file. Keep the report link private. It expires on ' +
    expiry +
    '.';
  const disclaimer =
    'AI advisors offer perspectives inspired by the people portrayed. They do not speak on their behalf.';
  const text = [
    name === 'Guest' ? 'Hello,' : `Hi ${name},`,
    filename,
    headline !== filename && headline,
    lead,
    steps.length ? steps.map((x, i) => i + 1 + '. ' + x).join('\n') : question,
    quotes && 'From your document\n' + quotes,
    resources.text,
    'Open your private report\n' + url,
    notice,
    disclaimer,
  ]
    .filter(Boolean)
    .join('\n\n');

  const title = (s: string) =>
    `<h2 style="margin:30px 0 14px;color:#113d33;font:normal 25px/1.25 Georgia,serif">${e(s)}</h2>`;
  const overline =
    'font:bold 11px/1.5 Arial,sans-serif;letter-spacing:1.6px;text-transform:uppercase';
  const evidence = excerpts
    .map(
      (
        p,
      ) => `<div style="margin:0 0 12px;border-radius:0 12px 12px 0;background:#faf7ed;padding:18px;border-left:3px solid #b68b42">
    <div style="color:#76531a;${overline}">${e(p.location)} &nbsp;·&nbsp; ${p.visual ? 'Visual reading · check original' : 'Extracted passage'}</div>
    <p dir="auto" style="margin:9px 0 12px;color:#283b30;white-space:pre-wrap;font:18px/1.55 Georgia,serif">${e(p.text)}</p>
    <a href="${e(link(p))}" style="color:#135c46;font:bold 14px/1.6 Arial,sans-serif">Open ${e(p.location.toLowerCase())} excerpt &#8599;</a></div>`,
    )
    .join('');
  const html = visualRecapEmail({
    subject,
    language: 'en',
    label: 'Private recap',
    context: 'Mastermind · ' + boardTitle,
    visual: { ...visual, headline, lead, question, steps },
    questionLabel: summary.fallback ? 'A suggested next step' : 'One question still open',
    action: 'Open your private report',
    url,
    notice,
    extraHtml: (evidence ? title('From your document') + evidence : '') + resources.html,
    footerHtml:
      '<p style="margin:20px 0 0;padding-top:16px;border-top:1px solid #d9e4db;color:#576b61;font:12px/1.5 Arial,sans-serif">' +
      e(disclaimer) +
      '</p>',
  });
  return { subject, text, html, transcript };
}
