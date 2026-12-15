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
  const { name, boardTitle, filename, url, expiry, summary, feedback, turns, excerpts } = data;
  const subject = 'Your Mastermind recap · ' + boardTitle.replace(/[\r\n]/g, ' ').slice(0, 90);
  const speaker = (t: ReviewTurn) => (t.role === 'user' ? name : t.expert);
  const transcript = turns.map((t) => `${t.seq}. ${speaker(t)}: ${t.text}`).join('\n\n');
  const resources = recapResources(turns.map((t) => t.text).join('\n'), summary.resources);
  const link = (p: ReviewExcerpt) => url + '&passage=' + encodeURIComponent(p.id);
  const highlights = feedback
    .map(
      (f) =>
        `${f.name} · ${f.discussed ? 'Discussed' : 'Written perspective'}\n${f.perspective}\nNext step — ${f.nextStep}`,
    )
    .join('\n\n');
  const quotes = excerpts
    .map(
      (p) =>
        `${p.location} · ${p.visual ? 'Visual reading' : 'Extracted text'}\n${p.text}\n${link(p)}`,
    )
    .join('\n\n');
  const list = (label: string, items: string[]) =>
    items?.length ? label + '\n' + items.map((x, i) => `${i + 1}. ${x}`).join('\n') : '';
  const notice =
    'Your full conversation is attached as a text file. Keep the report link private. It expires on ' +
    expiry +
    '.';
  const disclaimer =
    'AI advisors offer perspectives inspired by the people portrayed. They do not speak on their behalf.';
  const text = [
    `Hi ${name},`,
    filename,
    summary.text,
    list('Your next steps', summary.nextSteps),
    quotes && 'From your document\n' + quotes,
    highlights,
    list('Common ground', summary.agreements),
    list('Open questions', summary.disagreements),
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
  const short = (s: string, n: number) => e(s.length > n ? s.slice(0, n).trimEnd() + '…' : s);
  const steps = (summary.nextSteps || [])
    .slice(0, 5)
    .map(
      (x, i) =>
        `<tr><td valign="top" width="42" style="padding:11px 0;border-top:1px solid #dce7df;font:22px Georgia,serif;color:#8c681c">0${i + 1}</td><td style="padding:11px 0;border-top:1px solid #dce7df;font:15px/1.6 Arial,sans-serif;color:#173e35">${short(x, 320)}</td></tr>`,
    )
    .join('');
  const cards = feedback
    .slice(0, 6)
    .map(
      (
        f,
      ) => `<div style="font:15px/1.65 Arial,sans-serif;padding:17px 0;border-top:1px solid #dce7df">
    <div style="${overline};color:#68755f">${f.discussed ? 'Discussed' : 'Written perspective'}</div>
    <h3 style="margin:4px 0 7px;color:#103f32;font:bold 17px/1.4 Arial,sans-serif">${e(f.name)}</h3>
    ${short(f.perspective, 370)}<div style="margin-top:9px;color:#175841"><strong>Try this</strong> &nbsp; ${short(f.nextStep, 190)}</div></div>`,
    )
    .join('');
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
  const comparison = (label: string, items: string[]) =>
    items?.length
      ? `<div style="margin:16px 0"><strong style="color:#154e3c">${label}</strong><ul style="margin:6px 0;padding-left:20px">${items
          .slice(0, 3)
          .map((x) => '<li>' + short(x, 230) + '</li>')
          .join('')}</ul></div>`
      : '';
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${e(subject)}</title>
  <style>@media(max-width:480px){.pad{padding:22px 18px!important}.headline{font-size:29px!important}}</style></head>
  <body style="margin:0;background:#eef1eb;color:#334f45;font:16px/1.65 Arial,sans-serif">
  <div style="display:none;max-height:0;overflow:hidden">${short(summary.text, 110)}</div>
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" bgcolor="#eef1eb"><tr><td align="center" style="padding:20px 9px">
  <!--[if mso]><table width="640" role="presentation"><tr><td><![endif]-->
  <table role="presentation" cellpadding="0" cellspacing="0" width="100%" bgcolor="#ffffff" style="max-width:640px;table-layout:fixed;border-radius:20px;overflow-wrap:anywhere;word-break:break-word">
  <tr><td align="left" style="padding:19px 28px"><a href="https://www.livingwiki.com"><img src="https://www.livingwiki.com/assets/image/livingwiki-email-logo.png" width="150" alt="LivingWiki" style="display:block;border:0;height:auto"></a></td></tr>
  <tr><td class="pad" align="left" bgcolor="#103e33" style="padding:31px 34px;color:white;border-bottom:4px solid #c6a567">
  <div style="${overline};color:#efd294">Private &nbsp; / &nbsp; Mastermind recap</div>
  <h1 class="headline" style="margin:12px 0;color:white;font:normal 35px/1.14 Georgia,serif">${e(filename)}</h1>
  <div style="color:#d3e5da;font:14px/1.6 Arial,sans-serif">${feedback.length} ${feedback.length === 1 ? 'advisor' : 'advisors'} &nbsp;·&nbsp; ${turns.length} messages${excerpts.length ? ' &nbsp;·&nbsp; ' + excerpts.length + (excerpts.length === 1 ? ' excerpt' : ' excerpts') : ''}</div>
  </td></tr><tr><td align="left" class="pad" style="padding:28px 34px;font:16px/1.65 Arial,sans-serif;color:#345146">
  <p style="margin:0 0 10px">${name === 'Guest' ? 'Hello' : 'Hi ' + e(name)},</p>
  <div dir="auto" style="white-space:pre-line">${short(summary.text, 1700)}</div>
  ${steps ? title('Your next steps') + '<table role="presentation" width="100%" cellspacing="0" cellpadding="0">' + steps + '</table>' : ''}
  ${evidence ? title('From your document') + evidence : ''}
  ${title('The advisors’ perspectives')}${cards}
  ${comparison('Common ground', summary.agreements)}${comparison('Open questions', summary.disagreements)}
  ${resources.html}
  <a href="${e(url)}" style="display:block;background:#145440;border-radius:12px;padding:16px;text-align:center;text-decoration:none;color:white;font:bold 16px/1.5 Arial,sans-serif;margin:24px 0 16px">Open your private report &nbsp; &#8594;</a>
  <p style="color:#536a60;font:14px/1.55 Arial,sans-serif">${e(notice)}</p>
  <p style="margin:20px 0 0;padding-top:16px;border-top:1px solid #d9e4db;color:#65766f;font:12px/1.5 Arial,sans-serif">${disclaimer}</p>
  </td></tr></table><!--[if mso]></td></tr></table><![endif]--></td></tr></table></body></html>`;
  return { subject, text, html, transcript };
}
