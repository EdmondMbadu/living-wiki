import { contentLanguageDetails, type ContentLanguage } from './content-language';
import { safeRecapHttpsUrl } from './real-estate-talking-card-recap';
import type { RecapEmailCopy } from './recap-email-localization';
import { escapeEmail as e } from './recap-resources';
import { localizeTakeaway, takeawayText, type RecapTakeaway } from './recap-takeaway';
import type { RecapVisual } from './recap-visual';
import type { TalkingCardFollowUp } from './talking-card-follow-up';
import { excerptLabels, offlineFollowUp } from './recap-excerpt';

const table = 'role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"';
const gold =
  'color:#805009;font:bold 12px/1.4 Arial,sans-serif;letter-spacing:1.2px;text-transform:uppercase';
const serif = 'color:#123c30;font:16px/1.42 Georgia,serif';
const section = 'margin-top:21px;border-top:1px solid #d3ccb9;padding-top:17px';
const title =
  'margin:4px 0 12px;color:#103e30;font:normal 29px/1.15 Georgia,serif;letter-spacing:-.4px';

function portrait(name: string, image: string | null, size: number, round = false) {
  const url = safeRecapHttpsUrl(image);
  const style = 'border-radius:' + (round ? '50%' : '8px') + ';background:#e9eddd;';
  if (url)
    return `<img alt="" src="${e(url)}" width="${size}" height="${size}" style="${style}display:block;object-fit:cover;border:0">`;
  const initials = name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => Array.from(w)[0])
    .join('')
    .toUpperCase();
  return `<div aria-hidden="true" style="${style}width:${size}px;font:bold 18px/${size}px Georgia,serif;text-align:center;color:#164634">${e(initials)}</div>`;
}

function tiles(items: RecapTakeaway['items'], start: string) {
  let rows = '';
  for (let i = 0; i < items.length; i += 2) {
    const pair = items.slice(i, i + 2);
    rows +=
      '<tr>' +
      pair
        .map(
          (item, j) => `
      <td class="lw-tile" ${pair.length === 1 ? 'colspan="2"' : 'width="50%"'} valign="top" style="padding:4px">
        <table ${table} bgcolor="#eef1e4" style="border-radius:8px;table-layout:fixed"><tr>
          <td width="47" align="center"><img alt="" src="https://www.livingwiki.com/assets/recaps/icons/${item.icon}.png" width="35" height="35" style="display:block;border:0"></td>
          <td style="padding:12px 9px;padding-${start}:0"><div style="border-${start}:1px solid #7e9281;padding-${start}:10px">
            <div style="${gold};font-size:11px;letter-spacing:.8px">0${i + j + 1} ${e(item.label)}</div>
            <div dir="auto" style="${serif};margin-top:3px;font-size:15px;line-height:1.3">${e(item.text)}</div>
          </div></td>
        </tr></table>
      </td>`,
        )
        .join('') +
      '</tr>';
  }
  return `<table ${table} style="table-layout:fixed">${rows}</table>`;
}

export function followUpSections(input: {
  data: TalkingCardFollowUp;
  avatar: { name: string; imageUrl: string | null };
  visual: RecapVisual;
  boardUrl: string;
  cardId: string;
  recapUrl: string | null;
  language: ContentLanguage;
  copy: RecapEmailCopy;
  excerptOnly?: boolean;
}) {
  const { avatar, visual, language, copy } = input;
  const offline = input.excerptOnly ? offlineFollowUp(language) : null;
  const data = offline
    ? { ...input.data, topic: '', note: '', advisors: [], panel: false }
    : input.data;
  const rtl = contentLanguageDetails(language).direction === 'rtl';
  const start = rtl ? 'right' : 'left';
  const arrow = rtl ? '←' : '→';
  const named = (label: string, name: string) => copy(label).replace('{name}', () => name);
  const boardLink = (
    query: Record<string, string>,
    action: 'continue' | 'advisor' | 'board' | 'panel',
  ) => {
    const url = new URL(input.boardUrl);
    if (language !== 'en') url.pathname = '/' + language + url.pathname;
    for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value);
    if (language !== 'en') url.searchParams.set('contentLang', language);
    url.searchParams.set('lw_channel', 'online');
    url.searchParams.set('utm_source', 'email');
    url.searchParams.set('utm_medium', 'email');
    url.searchParams.set('utm_campaign', 'recap-' + action);
    return url.href;
  };
  const topic = [data.boardTitle, data.topic && copy(data.topic)].filter(Boolean).join(' · ');
  const action = data.direct
    ? offline ? offline.resume.replace('{name}', () => avatar.name) : named('Continue with {name}', avatar.name)
    : offline?.board ?? copy('Return to board');
  const url = boardLink(
    data.direct ? { card: input.cardId } : {},
    data.direct ? 'continue' : 'board',
  );
  const identity = `<table ${table}><tr>
    <td width="76">${portrait(avatar.name, avatar.imageUrl, 62, true)}</td>
    <td><div dir="auto" style="${gold};font-size:14px;letter-spacing:1.6px">${e(avatar.name)}</div>
    <div dir="auto" style="margin-top:3px;${serif}">${e(topic)}</div></td></tr></table>`;
  const lead = data.note ? copy(data.note) : visual.lead;
  const text = [avatar.name, topic, visual.headline, lead, action + '\n' + url];
  if (offline) {
    const { label, notice } = excerptLabels(language);
    const leadLabel = visual.headline !== label && lead !== notice ? label : '';
    if (leadLabel) text.splice(3, 0, leadLabel);
    return { identity, lead, leadLabel, action, url, html: '', text: text.join('\n\n') };
  }
  const content: string[] = [];
  const takeaway = visual.takeaway && localizeTakeaway(visual.takeaway, copy);
  const heading = copy('Your takeaway');
  const next = copy('Your next move');
  const reflection = copy('A question to carry with you');

  if (takeaway) {
    text.push(heading, takeawayText(takeaway, next));
    content.push(`<div style="${section}">
      <div style="${gold}">${e(heading)}</div><h2 dir="auto" style="${title}">${e(takeaway.title)}</h2>
      ${tiles(takeaway.items, start)}
      ${
        takeaway.example
          ? `<div style="margin-top:10px;border:1px solid #d8cfbb;border-radius:9px;padding:13px 16px">
        <h3 dir="auto" style="margin:0 0 5px;font:normal 23px/1.2 Georgia,serif;color:#123c30">${e(takeaway.example.label)}</h3>
        <div dir="auto" style="${serif};font-style:italic">${e(takeaway.example.text)}</div></div>`
          : ''
      }
      <div style="margin-top:13px;background:#fbefd2;padding:14px 16px;border-radius:8px">
        <div style="${gold}">${e(next)}</div>
        <div dir="auto" style="${serif};margin-top:4px">${e(takeaway.next)}</div>
      </div>
    </div>`);
  } else if (visual.steps.length || visual.question) {
    const steps = visual.steps.length > 0;
    const label = steps ? heading : reflection;
    const lines = steps ? visual.steps.map((s, i) => i + 1 + '. ' + s) : [visual.question];
    content.push(`<div style="${section}"><div style="${gold}">${e(label)}</div>
      ${lines.map((s) => `<div dir="auto" style="${serif};margin-top:5px">${e(s)}</div>`).join('')}</div>`);
    text.push(label, ...lines);
  }
  if (input.recapUrl) {
    const view = copy('View full recap');
    content.push(
      `<div style="margin-top:14px;text-align:center"><a href="${e(input.recapUrl)}" style="color:#12513c;font:bold 16px/1.5 Georgia,serif;text-decoration:underline">${e(view)} ${arrow}</a></div>`,
    );
    text.push(view + '\n' + input.recapUrl);
  }
  if (data.advisors.length) {
    const heading = named(
      visual.art.startsWith('business-')
        ? 'Bring your idea to {name}'
        : 'Other perspectives on {name}',
      data.boardTitle,
    );
    content.push(`<div style="${section}"><h2 style="${title}">${e(heading)}</h2>`);
    text.push(heading);
    for (const advisor of data.advisors) {
      const link = boardLink({ card: advisor.cardId }, 'advisor');
      const reason = copy(advisor.reason);
      const speak = named('Speak with {name}', advisor.name);
      text.push(advisor.name + '\n' + reason + '\n' + speak + '\n' + link);
      content.push(`<table ${table} bgcolor="#fcf9f0" style="margin-top:8px;border:1px solid #e4dcc7;border-radius:8px;table-layout:fixed">
        <tr><td class="lw-advisor"><table ${table} style="table-layout:fixed"><tr>
        <td width="62" align="center" valign="top" style="padding-top:10px">${portrait(advisor.name, advisor.image, 44)}</td>
        <td style="padding:10px 6px"><div dir="auto" style="color:#153b30;font:bold 14px/1.35 Georgia,serif;letter-spacing:.5px;text-transform:uppercase">${e(advisor.name)}</div>
          <div dir="auto" style="${serif};margin-top:3px;font-size:15px;line-height:1.3">${e(reason)}</div></td>
        </tr></table></td>
        <td width="31%" class="lw-speak" style="padding:10px"><a href="${e(link)}" style="display:block;border:1px solid #154738;border-radius:6px;padding:8px 4px;color:#123e30;text-decoration:none;text-align:center;font:bold 13px/1.3 Arial,sans-serif">${e(speak)}</a></td>
        </tr></table>`);
    }
    const group = data.panel
      ? copy('Take your seat at the table')
      : named('Explore {name}', data.boardTitle);
    const destination = data.panel
      ? boardLink({ view: 'cards', panel: 'setup' }, 'panel')
      : boardLink({ view: 'cards' }, 'board');
    text.push(group + '\n' + destination);
    content.push(`<table ${table} style="margin-top:15px"><tr><td align="center" bgcolor="#10523b" style="border-radius:8px;mso-padding-alt:12px 16px">
      <a href="${e(destination)}" style="display:block;padding:12px 16px;color:#fff;text-decoration:none;font:bold 16px/1.4 Arial,sans-serif">${e(group)} ${arrow}</a>
      </td></tr></table></div>`);
  }
  return { identity, lead, action, url, html: content.join(''), text: text.join('\n\n') };
}
