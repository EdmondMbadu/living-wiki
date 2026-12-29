import { excerptLabels, offlineFollowUp, recapExcerpt } from './recap-excerpt';
import { visualRecapEmail } from './visual-recap-email';
import { followUpSections } from './follow-up-email';
import type { TalkingCardFollowUp } from './talking-card-follow-up';
import { selectVisual } from './recap-selection';
import { recapReturnPath, type RecapVisual } from './recap-visual';
import { safeRecapHttpsUrl, type RealEstateTalkingCardRecapContext } from './real-estate-talking-card-recap';
import { sponsorshipEmail, sponsorBannerEmail, type Sponsorship } from './talking-card-sponsorship';
import { contentLanguageDetails, type ContentLanguage } from './content-language';
import type { RecapEmailCopy } from './recap-email-localization';
import { parseRecapTranscript, recapEmailTranscript, talkingCardTranscript, type RecapTranscriptTurn } from './recap-email-transcript';

export type VoiceConversationSummarySource = 'wiki_voice' | 'talking_card';

export type VoiceConversationSummary = {
  title: string;
  summary: string;
  keyQuestions: string[];
  takeaways: string[];
  contextualAnswer: string;
  transcriptText: string;
};

export type VoiceConversationPlaceLink = {
  name: string;
  reason: string;
  address: string | null;
  websiteUrl: string | null;
  googleMapsUrl: string;
  searchQuery: string;
  rating: number | null;
  ratingCount: number | null;
};

export type TalkingCardSummaryAction = {
  kind: 'schedule' | 'link';
  label: string;
  url: string;
  description: string | null;
};

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildVoiceConversationSummaryEmail(params: {
  recipientEmail: string;
  recipientName: string | null;
  atlasName: string;
  cityName: string | null;
  subjectName?: string | null;
  source?: VoiceConversationSummarySource;
  summary: VoiceConversationSummary;
  visual?: RecapVisual;
  followUp?: TalkingCardFollowUp;
  excerptOnly?: boolean;
  resources?: string[];
  excerpts?: {location:string;text:string}[];
  answerCardUrl: string | null;
  placeLinks: VoiceConversationPlaceLink[];
  continueChatUrl: string;
  cardId?: string;
  talkingCardActions?: TalkingCardSummaryAction[];
  realEstate?: RealEstateTalkingCardRecapContext | null;
  talkingCardAvatar?: { name: string; imageUrl: string | null } | null;
  sponsorship?: Sponsorship | null;
  sponsorTrackingUrl?: string;
  transcriptTurns?: readonly RecapTranscriptTurn[];
}, language: ContentLanguage = 'en', copy: RecapEmailCopy = source => source) {
  const locale = contentLanguageDetails(language);
  const htmlCopy = (source: string) => escapeHtml(copy(source));
  const isTalkingCard = params.source === 'talking_card';
  const sponsorship = isTalkingCard ? params.sponsorship : null;
  const banner = sponsorship?.banner ? sponsorBannerEmail({ ...sponsorship, message: copy(sponsorship.message) }, params.sponsorTrackingUrl, copy('Visit sponsor'), copy('Supported by')) : { html: '', text: '' };
  const sponsor = sponsorship ? sponsorshipEmail(
    { ...sponsorship, message: copy(sponsorship.message) }, copy('Supported by'),
  ) : { text: '', html: '' };
  const placeName = params.subjectName || params.cityName || params.atlasName || 'this wiki';
  const realEstate = isTalkingCard ? params.realEstate ?? null : null;
  const excerpt = params.excerptOnly && !realEstate ? excerptLabels(language) : null;
  const followUp = isTalkingCard && !realEstate ? params.followUp : undefined;
  const subject = excerpt ? 'LivingWiki · ' + placeName.replace(/[\r\n]/g,' ') : copy(followUp ? 'Your conversation with {place} · LivingWiki' : realEstate ? '{place} — conversation recap & agent contact'
    : isTalkingCard ? 'Your Living Wiki conversation recap for {place}' : 'Your Living Wiki voice recap for {place}')
    .replace('{place}', () => (followUp && params.talkingCardAvatar?.name || realEstate?.propertyTitle || placeName).replace(/[\r\n]/g,' '));
  const greetingName = params.recipientName || params.recipientEmail;
  const greeting = copy('Hi {name},');
  const safeContinueChatUrl = escapeHtml(params.continueChatUrl);
  const safeAnswerCardUrl = params.answerCardUrl ? escapeHtml(params.answerCardUrl) : null;
  const talkingCardActions = isTalkingCard ? params.talkingCardActions ?? [] : [];
  const scheduleAction = talkingCardActions.find((action) => action.kind === 'schedule') ?? null;
  const additionalActions = talkingCardActions.filter((action) => action.kind === 'link');
  const scheduleActionHtml = scheduleAction && (!realEstate || !realEstate.contact) ? `
    <div style="background:#fffaf0;border:1px solid #e4c86d;border-radius:16px;padding:20px;margin:0 0 20px;text-align:center;">
      <p style="margin:0 0 5px;color:#74540c;font-size:12px;font-weight:900;letter-spacing:.12em;text-transform:uppercase;">${htmlCopy('Continue the conversation')}</p>
      <h3 style="margin:0 0 7px;color:#0d1f15;font-size:20px;line-height:1.2;">${htmlCopy(scheduleAction.label)}</h3>
      ${scheduleAction.description ? `<p style="margin:0 0 15px;color:#526057;font-size:14px;line-height:1.55;">${htmlCopy(scheduleAction.description)}</p>` : ''}
      <a href="${escapeHtml(scheduleAction.url)}" style="display:inline-block;border-radius:999px;padding:13px 22px;color:#ffffff;background:#187a50;text-decoration:none;font-size:14px;font-weight:900;">${htmlCopy(scheduleAction.label)}</a>
    </div>
  ` : '';
  const propertyHeroUrl = realEstate?.propertyImageUrls[0] ?? null;
  const propertyFactsHtml = realEstate?.propertyFacts.length
    ? realEstate.propertyFacts.map((fact) => `<span style="display:inline-block;margin:0 7px 7px 0;padding:7px 10px;border-radius:999px;background:#edf4ef;color:#173c29;font-size:12px;font-weight:800;">${htmlCopy(fact)}</span>`).join('')
    : '';
  const propertyHeroHtml = realEstate ? `
    <div style="margin:0 0 20px;border:1px solid #dfe8dc;border-radius:18px;overflow:hidden;background:#f7faf7;">
      ${propertyHeroUrl ? `<a href="${safeContinueChatUrl}" style="display:block;text-decoration:none;"><img src="${escapeHtml(propertyHeroUrl)}" alt="${escapeHtml(realEstate.propertyTitle)}" width="618" style="display:block;width:100%;max-width:618px;height:auto;max-height:360px;object-fit:cover;border:0;"></a>` : ''}
      <div style="padding:20px 21px;">
        <p style="margin:0 0 6px;color:#7a5a13;font-size:11px;font-weight:900;letter-spacing:.14em;text-transform:uppercase;">${htmlCopy('Property follow-up')}</p>
        <h2 style="margin:0 0 8px;color:#0d1f15;font-size:24px;line-height:1.2;font-weight:900;letter-spacing:-.02em;">${escapeHtml(realEstate.propertyTitle)}</h2>
        ${realEstate.propertySubtitle && !realEstate.propertyFacts.length ? `<p style="margin:0 0 11px;color:#526057;font-size:14px;line-height:1.5;">${htmlCopy(realEstate.propertySubtitle)}</p>` : ''}
        ${propertyFactsHtml ? `<div style="margin:0 0 8px;">${propertyFactsHtml}</div>` : ''}
        ${realEstate.propertyDescription ? `<p style="margin:0 0 15px;color:#3f4d45;font-size:13px;line-height:1.55;">${htmlCopy(realEstate.propertyDescription)}</p>` : ''}
        <a href="${safeContinueChatUrl}" style="display:inline-block;border-radius:999px;padding:12px 18px;color:#ffffff;background:#173c29;text-decoration:none;font-size:13px;font-weight:900;">${htmlCopy('View VirtualTalkThru')}</a>
        ${realEstate.listingUrl ? `<a href="${escapeHtml(realEstate.listingUrl)}" style="display:inline-block;margin-left:12px;color:#1c7c41;text-decoration:none;font-size:13px;font-weight:850;">${htmlCopy('View original listing →')}</a>` : ''}
      </div>
    </div>
  ` : '';
  const contact = realEstate?.contact ?? null;
  const contactName = contact?.name || params.talkingCardAvatar?.name || 'the listing agent';
  const contactHeading = contact ? copy('Contact {name}').replace('{name}', () => contactName) : '';
  const avatarImageUrl = safeRecapHttpsUrl(params.talkingCardAvatar?.imageUrl) ?? null;
  const avatarInitials = contactName.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase() || '').join('') || 'RE';
  const phoneTarget = contact?.phone.replace(/[^+\d]/g, '') || '';
  const agentContactHtml = contact ? `
    <div style="margin:0 0 22px;padding:20px;border:1px solid #dcc681;border-radius:18px;background:#fffaf0;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">
        <tr>
          <td width="78" valign="top" style="padding:0 14px 0 0;">
            ${avatarImageUrl
              ? `<img src="${escapeHtml(avatarImageUrl)}" alt="${escapeHtml(contactName)}" width="64" height="64" style="display:block;width:64px;height:64px;border-radius:50%;object-fit:cover;border:2px solid #ffffff;">`
              : `<div style="width:64px;height:64px;line-height:64px;border-radius:50%;background:#173c29;color:#ffffff;text-align:center;font-size:18px;font-weight:900;">${escapeHtml(avatarInitials)}</div>`}
          </td>
          <td valign="top">
            <p style="margin:0 0 4px;color:#7a5a13;font-size:11px;font-weight:900;letter-spacing:.13em;text-transform:uppercase;">${htmlCopy('Interested in this property?')}</p>
            <h3 style="margin:0 0 4px;color:#0d1f15;font-size:20px;line-height:1.2;font-weight:900;">${escapeHtml(contactHeading)}</h3>
            ${contact.agency ? `<p style="margin:0 0 10px;color:#66736b;font-size:13px;line-height:1.4;">${escapeHtml(contact.agency)}</p>` : ''}
            ${contact.phone ? `<p style="margin:0 0 5px;color:#24352b;font-size:14px;line-height:1.4;"><strong>${htmlCopy('Phone:')}</strong> ${phoneTarget ? `<a href="tel:${escapeHtml(phoneTarget)}" style="color:#173c29;text-decoration:none;font-weight:800;">${escapeHtml(contact.phone)}</a>` : `<strong>${escapeHtml(contact.phone)}</strong>`}</p>` : ''}
            ${contact.email ? `<p style="margin:0;color:#24352b;font-size:14px;line-height:1.4;"><strong>${htmlCopy('Email:')}</strong> <a href="mailto:${escapeHtml(contact.email)}" style="color:#173c29;text-decoration:none;font-weight:800;">${escapeHtml(contact.email)}</a></p>` : ''}
          </td>
        </tr>
      </table>
      <div style="margin:16px 0 0;">
        ${phoneTarget ? `<a href="tel:${escapeHtml(phoneTarget)}" style="display:inline-block;margin:0 7px 7px 0;border-radius:999px;padding:12px 18px;background:#173c29;color:#ffffff;text-decoration:none;font-size:13px;font-weight:900;">${escapeHtml(copy('Call {name}').replace('{name}', () => contactName))}</a>` : ''}
        ${contact.email ? `<a href="mailto:${escapeHtml(contact.email)}" style="display:inline-block;margin:0 7px 7px 0;border-radius:999px;padding:11px 18px;border:1px solid #173c29;color:#173c29;text-decoration:none;font-size:13px;font-weight:900;">${htmlCopy('Email')}</a>` : ''}
        ${scheduleAction ? `<a href="${escapeHtml(scheduleAction.url)}" style="display:inline-block;margin:0 0 7px;border-radius:999px;padding:12px 18px;background:#b48624;color:#ffffff;text-decoration:none;font-size:13px;font-weight:900;">${htmlCopy(scheduleAction.label)}</a>` : ''}
      </div>
    </div>
  ` : '';
  const galleryImages = realEstate?.propertyImageUrls.slice(1, 4) ?? [];
  const propertyGalleryHtml = galleryImages.length ? `
    <div style="margin:0 0 22px;">
      <p style="margin:0 0 11px;color:#0d1f15;font-size:13px;font-weight:900;letter-spacing:.13em;text-transform:uppercase;">${htmlCopy('More property photos')}</p>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;"><tr>
        ${galleryImages.map((url) => `<td width="33.33%" valign="top" style="padding:0 5px;"><a href="${safeContinueChatUrl}"><img src="${escapeHtml(url)}" alt="${htmlCopy('Property photo')}" width="190" style="display:block;width:100%;height:120px;object-fit:cover;border-radius:10px;border:0;"></a></td>`).join('')}
      </tr></table>
    </div>
  ` : '';
  const additionalActionsHtml = additionalActions.length ? `
    <div style="margin:0 0 20px;padding:16px 18px;border:1px solid #e2e8df;border-radius:15px;background:#f8faf7;">
      <p style="margin:0 0 10px;color:#0d1f15;font-size:12px;font-weight:900;letter-spacing:.12em;text-transform:uppercase;">${htmlCopy('More from this guide')}</p>
      ${additionalActions.map((action) => `<p style="margin:0 0 8px;"><a href="${escapeHtml(action.url)}" style="color:#1c7c41;text-decoration:none;font-size:14px;font-weight:850;">${htmlCopy(action.label)} →</a>${action.description ? `<br><span style="color:#6f7d74;font-size:12px;">${htmlCopy(action.description)}</span>` : ''}</p>`).join('')}
    </div>
  ` : '';
  const placeLinksHtml = params.placeLinks.length
    ? params.placeLinks.map((place) => {
        const safeName = escapeHtml(place.name);
        const safeReason = htmlCopy(place.reason);
        const safeAddress = place.address ? escapeHtml(place.address) : '';
        const safeWebsite = place.websiteUrl ? escapeHtml(place.websiteUrl) : null;
        const safeMaps = escapeHtml(place.googleMapsUrl);
        const rating = typeof place.rating === 'number'
          ? `<span style="color:#6f7d74;font-size:12px;">${place.rating.toFixed(1)}${place.ratingCount ? ` · ${escapeHtml(copy('{count} reviews').replace('{count}', () => String(place.ratingCount)))}` : ''}</span>`
          : '';
        return `
          <div style="border:1px solid #e2e8df;border-radius:14px;padding:14px 15px;margin:0 0 10px;background:#ffffff;">
            <p style="margin:0 0 5px;color:#0d1f15;font-size:15px;font-weight:900;">${safeName}</p>
            ${safeAddress ? `<p style="margin:0 0 6px;color:#526057;font-size:13px;line-height:1.45;">${safeAddress}</p>` : ''}
            <p style="margin:0 0 10px;color:#3f4d45;font-size:13px;line-height:1.5;">${safeReason}</p>
            <p style="margin:0;display:flex;gap:12px;flex-wrap:wrap;align-items:center;font-size:13px;font-weight:800;">
              ${safeWebsite ? `<a href="${safeWebsite}" style="color:#1c7c41;text-decoration:none;">${htmlCopy('Website')}</a>` : ''}
              <a href="${safeMaps}" style="color:#1c7c41;text-decoration:none;">${htmlCopy('Open in Maps')}</a>
              ${rating}
            </p>
          </div>
        `;
      }).join('')
    : '';
  const excerpts=params.excerpts?.slice(0,6) || [];
  const heading=excerpts.length?copy('Passages you saved'):'';
  const quotesHtml=excerpts.length?`<section style="margin:24px 0"><h2 style="color:#173f34;font:normal 24px Georgia,serif">${escapeHtml(heading)}</h2>${excerpts.map(p=>`<div style="padding:16px 18px;background:#faf7ed;border-left:3px solid #b68b42;margin-bottom:10px"><strong style="font: bold 13px Arial,sans-serif;color:#73531d">${escapeHtml(p.location)}</strong><p dir="auto" style="margin:8px 0 0;font:17px/1.55 Georgia,serif;color:#284236;white-space:pre-wrap">${escapeHtml(p.text)}</p></div>`).join('')}</section>`:'';
  const quotesText=excerpts.length?heading+'\n'+excerpts.map(p=>p.location+'\n'+p.text).join('\n\n')+'\n\n':'';
  const rawTurns = params.transcriptTurns ?? parseRecapTranscript(params.summary.transcriptText);
  const guide = followUp ? params.talkingCardAvatar?.name : undefined;
  const turns = guide ? talkingCardTranscript(rawTurns, guide) : rawTurns;
  const transcript = recapEmailTranscript(turns, value => excerpt && value === 'You' ? excerpt.you : copy(value), guide || 'Living Wiki', params.resources, !!realEstate);
  const propertyText = realEstate ? [
    `${copy('Property')}:\n${realEstate.propertyTitle}`,
    realEstate.propertyFacts.length ? realEstate.propertyFacts.map(copy).join(' · ') : copy(realEstate.propertySubtitle),
    copy(realEstate.propertyDescription),
    `${copy('View the VirtualTalkThru')}: ${params.continueChatUrl}`,
    realEstate.listingUrl ? `${copy('Original listing')}: ${realEstate.listingUrl}` : '',
  ].filter(Boolean).join('\n') + '\n\n' : '';
  const contactText = contact ? [
    `${contactHeading}:`,
    contact.agency,
    contact.phone ? `${copy('Phone:')} ${contact.phone}` : '',
    contact.email ? `${copy('Email:')} ${contact.email}` : '',
    scheduleAction ? `${copy(scheduleAction.label)}: ${scheduleAction.url}` : '',
  ].filter(Boolean).join('\n') + '\n\n' : '';
  const scheduleText = scheduleAction && !realEstate
    ? `${copy(scheduleAction.label)}:\n${scheduleAction.description ? `${copy(scheduleAction.description)}\n` : ''}${scheduleAction.url}\n\n`
    : '';
  const additionalActionsText = additionalActions.length
    ? `${copy('More links')}:\n${additionalActions.map(action => `- ${copy(action.label)}: ${action.url}${action.description ? ` — ${copy(action.description)}` : ''}`).join('\n')}\n\n`
    : '';
  const placesText = params.placeLinks.length ? `${copy('Places and links')}:\n${params.placeLinks.map(place => [
    `- ${place.name}${place.address ? `, ${place.address}` : ''}`,
    place.websiteUrl ? `  ${copy('Website')}: ${place.websiteUrl}` : '',
    `  ${copy('Maps')}: ${place.googleMapsUrl}`,
  ].filter(Boolean).join('\n')).join('\n')}\n\n` : '';

  if (!realEstate) {
    const visual = excerpt ? recapExcerpt(placeName, turns, excerpt.notice, guide)
      : params.visual ?? selectVisual({}, placeName + ' ' + params.summary.title);
    const reading = visual.art.startsWith('literature-');
    const study = visual.art.startsWith('faith-');
    const title = excerpt && guide && visual.headline === placeName ? excerpt.label : copy(visual.headline || params.summary.title);
    const lead = copy(visual.lead || params.summary.summary);
    const question = excerpt ? '' : copy(visual.question || 'What would you like to explore next?');
    const steps = visual.steps.map(copy);
    // Collect both actions on the translation pass, even if saving the web recap later fails.
    const open = copy(reading ? 'Revisit my reading' : study ? 'Revisit my study' : 'Open full recap');
    const resume = copy(isTalkingCard ? 'Return to board' : 'Continue the chat');
    let path = '';
    try {
      const boardPath = decodeURIComponent(new URL(params.continueChatUrl).pathname);
      path = recapReturnPath(boardPath + (params.cardId ? '?card=' + params.cardId : '')) || recapReturnPath(boardPath);
    } catch { /* A missing return path must not prevent delivery. */ }
    const url = params.answerCardUrl
      ? params.answerCardUrl + (path ? '#resume=' + encodeURIComponent(path) : '')
      : params.continueChatUrl + (params.cardId ? '?card=' + encodeURIComponent(params.cardId) : '');
    const action = excerpt?.action ?? (params.answerCardUrl ? open : resume);
    const notice = transcript.transcript && lead !== excerpt?.notice
      ? excerpt?.notice ?? copy('Conversation transcript attached') : '';
    const translated = { ...visual, headline: title, lead, question, steps };
    const sections = followUp && params.cardId && params.talkingCardAvatar ? followUpSections({
      data: followUp, avatar: params.talkingCardAvatar, visual: translated,
      boardUrl: params.continueChatUrl, cardId: params.cardId, recapUrl: params.answerCardUrl ? url : null,
      language, copy, excerptOnly: !!excerpt,
    }) : undefined;
    const label = sections ? (excerpt ? offlineFollowUp(language).label : copy('Conversation follow-up')) :
      excerpt?.label ?? copy(reading ? 'Reading recap' : study ? 'Study recap' : isTalkingCard ? 'Conversation recap' : 'Voice recap');
    const html = visualRecapEmail({
      subject, language, preheader: excerpt?.notice ?? (sections ? title + ' · ' + lead.slice(0, 110) : undefined), label, followUp: sections,
      context: excerpt && title === placeName ? 'LivingWiki' : placeName, visual: { ...translated, lead: sections?.lead ?? lead },
      questionLabel: copy('A question to carry with you'), action: sections?.action ?? action, url: sections?.url ?? url, notice,
      extraHtml: quotesHtml + scheduleActionHtml + additionalActionsHtml
        + (placeLinksHtml ? '<h2 style="font:normal 24px Georgia,serif;color:#173f34">' + htmlCopy('Places from your conversation') + '</h2>' + placeLinksHtml : '')
        + transcript.html,
      footerHtml: banner.html || sponsor.html,
    });
    const main = sections ? [label, sections.text] : [excerpt?.label ?? greeting.replace('{name}', () => greetingName), title !== placeName && placeName, title, lead,
      steps.length ? steps.map((step, i) => (i + 1) + '. ' + step).join('\n') : question,
      action + '\n' + url];
    const plain = [...main, notice, quotesText, scheduleText, additionalActionsText, placesText,
      transcript.text, banner.text || sponsor.text].filter(Boolean).join('\n\n');
    return { subject, text: plain, html, transcript: transcript.transcript };
  }

  const safeTitle = htmlCopy(params.summary.title);
  const safeSummary = htmlCopy(params.summary.summary);
  const keyQuestionsHtml = params.summary.keyQuestions.map(text => `<li style="margin:0 0 10px;padding-inline-start:4px;">${htmlCopy(text)}</li>`).join('');
  const takeawaysHtml = params.summary.takeaways.map((text, index) => `<tr><td width="42" valign="top" style="width:42px;padding:0 12px 16px 0;"><span style="display:inline-block;border-radius:9px;padding:8px;background:#f0f5ed;color:#917334;font-size:14px;font-weight:bold;">${String(index + 1).padStart(2, '0')}</span></td><td valign="top" style="padding:5px 0 16px;font-size:15px;line-height:1.65;color:#34463a;overflow-wrap:anywhere;">${htmlCopy(text)}</td></tr>`).join('');
  const text = `${greeting.replace('{name}', () => greetingName)}

${copy('Here is your property conversation recap.')}

${propertyText}${contactText}${copy(params.summary.summary)}

${copy('Questions and prompts')}:
${params.summary.keyQuestions.map(item => `- ${copy(item)}`).join('\n') || `- ${copy('See transcript below.')}`}

${copy('Useful takeaways')}:
${params.summary.takeaways.map(item => `- ${copy(item)}`).join('\n') || `- ${copy(isTalkingCard ? 'Return to the board to continue the conversation.' : 'Continue in the wiki chat.')}`}

${quotesText}${scheduleText}${additionalActionsText}${placesText}${params.answerCardUrl ? `${copy('Open the full recap card')}:\n${params.answerCardUrl}\n\n` : ''}${copy(isTalkingCard ? 'Return to the board' : 'Continue the chat')}:
${params.continueChatUrl}

${contact ? `${copy('Questions or want to arrange a showing?')}\n${contactText}` : ''}

${transcript.text}
${copy('The Living Wiki Team')}${banner.text || sponsor.text}`;

  const primaryUrl = safeAnswerCardUrl || safeContinueChatUrl;
  const primaryLabel = safeAnswerCardUrl ? htmlCopy('Open full recap') : isTalkingCard ? htmlCopy('Return to board') : escapeHtml(copy('Continue in {place}').replace('{place}', () => placeName));
  const preheader = copy('Property details, photos, conversation highlights, and contact information for {name}.').replace('{name}', () => contactName);
  const html = `<!doctype html><html lang="${locale.id}" dir="${locale.direction}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(subject)}</title><style>@media(max-width:480px){.recap-email-padding{padding:24px 20px!important}.recap-email-title{font-size:25px!important}}</style></head>
    <body style="margin:0;padding:0;background:#f3f4ef;font-family:Arial,Helvetica,sans-serif;">
    <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${escapeHtml(preheader)}</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#f3f4ef"><tr><td align="center" style="padding:24px 12px;">
    <!--[if mso]><table role="presentation" width="640" align="center"><tr><td><![endif]-->
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" dir="${locale.direction}" style="max-width:640px;border:1px solid #e1e7dd;border-radius:18px;background:#ffffff;table-layout:fixed;"><tr><td class="recap-email-padding" style="padding:28px 28px 24px;overflow-wrap:anywhere;word-break:break-word;">
      <a href="https://www.livingwiki.com" style="display:inline-block;text-decoration:none;"><img src="https://www.livingwiki.com/assets/image/livingwiki-email-logo.png" alt="LivingWiki" width="176" height="48" style="display:block;width:176px;max-width:100%;height:auto;border:0;"></a>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:20px 0 24px;"><tr><td height="4" width="80%" bgcolor="#175239" style="height:4px;border-radius:3px 0 0 3px;"></td><td height="4" bgcolor="#b79b4d" style="height:4px;border-radius:0 3px 3px 0;"></td></tr></table>
      <p style="margin:0 0 22px;color:#60715f;font-size:11px;font-weight:bold;letter-spacing:1.8px;text-transform:uppercase;">${htmlCopy('Property conversation recap')}</p>
      <p style="margin:0 0 18px;font-size:15px;line-height:1.65;color:#34443b;">${escapeHtml(greeting).replace('{name}', () => `<strong>${escapeHtml(greetingName)}</strong>`)}</p>
      ${propertyHeroHtml}${agentContactHtml}
      <h1 class="recap-email-title" style="margin:0 0 14px;color:#163c29;font-family:Georgia,serif;font-weight:normal;font-size:34px;line-height:1.25;letter-spacing:-0.5px;">${safeTitle}</h1>
      <p style="margin:0 0 24px;padding:18px 20px;border-left:3px solid #b29147;background:#f8f7ef;border-radius:0 10px 10px 0;font-size:16px;line-height:1.75;color:#344d42;">${safeSummary}</p>
      ${takeawaysHtml ? `<section style="border-top:1px solid #dfe7dc;padding-top:22px;margin-top:22px;"><h2 style="margin:0 0 18px;font-size:21px;line-height:1.35;color:#183d29;">${htmlCopy('Key takeaways')}</h2><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="table-layout:fixed;">${takeawaysHtml}</table></section>` : ''}
      ${keyQuestionsHtml ? `<section style="border-top:1px solid #dfe7dc;padding-top:22px;margin-top:6px;"><h2 style="margin:0 0 16px;font-size:21px;line-height:1.35;color:#183d29;">${htmlCopy('Questions you explored')}</h2><ul style="margin:0 0 24px;padding-inline-start:20px;font-size:15px;line-height:1.65;color:#48574c;">${keyQuestionsHtml}</ul></section>` : ''}
      ${quotesHtml}
      ${scheduleActionHtml}${additionalActionsHtml}
      ${placeLinksHtml ? `<section style="margin:24px 0;"><h2 style="margin:0 0 16px;color:#183d29;font-size:20px;">${htmlCopy('Places from your conversation')}</h2>${placeLinksHtml}</section>` : ''}
      ${propertyGalleryHtml}
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:24px 0 12px;"><tr><td align="center" bgcolor="#174c33" style="border-radius:11px;"><a href="${primaryUrl}" style="display:block;padding:16px 20px;font-size:16px;font-weight:bold;line-height:1.5;color:#ffffff;text-decoration:none;">${primaryLabel} &#8594;</a></td></tr></table>
      ${safeAnswerCardUrl ? `<p style="margin:0 0 24px;font-size:14px;line-height:1.6;"><a href="${safeContinueChatUrl}" style="color:#28563d;text-decoration:underline;">${isTalkingCard ? htmlCopy('Return to board') : htmlCopy('Continue the chat')}</a></p>` : ''}
      ${transcript.html}
      <p style="border-top:1px solid #dfe7dc;padding-top:20px;margin:24px 0 0;font-size:13px;line-height:1.6;color:#748072;">${htmlCopy('The Living Wiki Team')}</p>
      ${banner.html || sponsor.html}
    </td></tr></table><!--[if mso]></td></tr></table><![endif]-->
    </td></tr></table></body></html>`;

  return { subject, text, html, transcript: transcript.transcript };
}
