import { escapeEmail as e } from './recap-resources';
import { recapArtUrl, type RecapVisual } from './recap-visual';
import { contentLanguageDetails, type ContentLanguage } from './content-language';

/** All content is live text. The panorama is decorative, including with images blocked. */
export function visualRecapEmail(input: {
  subject: string;
  preheader?: string;
  language: ContentLanguage;
  visual: RecapVisual;
  label: string;
  context: string;
  questionLabel: string;
  action: string;
  url: string;
  notice: string;
  extraHtml: string;
  footerHtml: string;
  followUp?: { identity: string; html: string; leadLabel?: string };
}) {
  const { visual, language, subject } = input;
  const { direction } = contentLanguageDetails(language);
  const rtl = direction === 'rtl';
  const start = rtl ? 'right' : 'left';
  const end = rtl ? 'left' : 'right';
  const table = 'role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"';
  const overline =
    'color:#826021;font:bold 11px/1.5 Arial,sans-serif;letter-spacing:1.45px;text-transform:uppercase';
  const steps = visual.steps
    .map(
      (step, index) =>
        `<td width="33%" valign="top" align="center" style="padding:0 4px">
      <table ${table}><tr>
      <td width="40%" style="font-size:1px">${index ? '<div style="border-top:1px solid #cbb57c"></div>' : ''}</td>
      <td align="center" width="32"><div style="width:30px;line-height:30px;border-radius:50%;background:#f4ecd7;border:1px solid #d4bd81;font:bold 15px/30px Georgia,serif;color:#735117">${index + 1}</div></td>
      <td width="40%" style="font-size:1px">${index < 2 ? '<div style="border-top:1px solid #cbb57c"></div>' : ''}</td></tr></table>
      <p dir="auto" style="margin:9px 0 0;color:#174839;font:bold 14px/1.4 Arial,sans-serif">${e(step)}</p>
    </td>`,
    )
    .join('');
  const reflection = visual.question
    ? `<div style="border-${start}:3px solid #bd9444;padding:2px 17px">
      <div style="${overline}">${e(input.questionLabel)}</div>
      <p dir="auto" style="margin:7px 0 0;color:#194838;font:italic 22px/1.36 Georgia,serif">${e(visual.question)}</p>
    </div>`
    : '';
  const emphasis = steps
    ? `<table ${table} style="table-layout:fixed"><tr>${steps}</tr></table>`
    : reflection;
  return `<!doctype html><html lang="${language}" dir="${direction}"><head>
    <meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${e(subject)}</title>
    <style>@media(max-width:480px){.outer{padding:8px 5px!important}.pad{padding:23px 20px!important}.headline{font-size:30px!important}.mast{padding:13px 18px!important}}
    ${input.followUp ? '@media(max-width:520px){.pad{padding:20px 16px!important}.lw-tile,.lw-advisor,.lw-speak{display:block!important;width:auto!important}.lw-tile{padding:4px 0!important}.lw-speak{padding:0 10px 10px!important}.lw-speak a{padding:12px 4px!important}}' : ''}</style>
    </head><body style="margin:0;background:#f2f2eb;color:#223e32;font:16px/1.6 Arial,sans-serif">
    <div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all">${e(input.preheader || visual.headline + ' · ' + visual.lead.slice(0, 110))}</div>
    <table ${table} bgcolor="#f2f2eb"><tr><td class="outer" align="center" style="padding:26px 10px">
    <!--[if mso]><table width="580" role="presentation"><tr><td><![endif]-->
    <table ${table} dir="${direction}" bgcolor="#fffdf7" style="max-width:580px;border:1px solid #e1dccb;border-radius:18px;table-layout:fixed;overflow-wrap:anywhere;word-break:break-word">
    <tr><td class="mast" style="padding:17px 32px">
      <table ${table}><tr><td width="46%"><img src="https://www.livingwiki.com/assets/image/livingwiki-email-logo.png" alt="LivingWiki" width="134" style="display:block;width:134px;max-width:100%;height:auto;border:0"></td>
      <td align="${end}" style="${overline};color:#466552;font-size:10px">${e(input.label)}</td></tr></table>
    </td></tr>
    <tr><td><img alt="" src="${e(recapArtUrl(visual, 'https://www.livingwiki.com'))}" width="578" style="display:block;border:0;width:100%;max-width:578px;height:auto"></td></tr>
    <tr><td class="pad" align="${start}" style="padding:${input.followUp ? '16px 24px' : '29px 36px 25px'}">
      ${input.followUp?.identity ?? `<div dir="auto" style="${overline}">${e(input.context)}</div>`}
      <h1 dir="auto" class="headline" style="margin:9px 0 14px;color:#113f30;font:normal 38px/1.13 Georgia,serif;letter-spacing:-.7px;text-wrap:balance">${e(visual.headline)}</h1>
      ${input.followUp?.leadLabel ? '<div style="' + overline + ';margin-bottom:5px">' + e(input.followUp.leadLabel) + '</div>' : ''}
      <p dir="auto" style="margin:0;color:#354b40;font:${input.followUp ? '18px/1.4 Georgia,serif' : '17px/1.58 Arial,sans-serif'}">${e(visual.lead)}</p>
      ${!input.followUp && emphasis ? '<div style="margin:24px 0 0">' + emphasis + '</div>' : ''}
      <table ${table} style="margin:26px 0 0"><tr><td align="center" bgcolor="#10523b" style="border-radius:10px;mso-padding-alt:15px 18px">
        <a href="${e(input.url)}" style="display:block;padding:15px 18px;color:#ffffff;text-decoration:none;font:bold 16px/1.45 Arial,sans-serif">${e(input.action)} &nbsp; ${rtl ? '&#8592;' : '&#8594;'}</a>
      </td></tr></table>
      ${input.followUp?.html || ''}
      ${input.notice ? '<p style="margin:13px 0 0;text-align:center;color:#596c61;font:13px/1.55 Arial,sans-serif">' + e(input.notice) + '</p>' : ''}
      ${input.extraHtml ? '<div style="margin-top:24px">' + input.extraHtml + '</div>' : ''}
      ${input.footerHtml}
    </td></tr></table><!--[if mso]></td></tr></table><![endif]--></td></tr></table></body></html>`;
}
