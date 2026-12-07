const assert = require('node:assert/strict');
const { test } = require('node:test');
const { normalizeSponsorship, normalizeSponsorshipChoice, resolveSponsorship, sponsorshipEmail } = require('../lib/talking-card-sponsorship');
const sponsor = { name: 'William Penn Foundation', message: 'Our conversation today has been generously supported by a grant from the William Penn Foundation of Philadelphia.' };
test('legacy cards inherit only a valid board sponsor and explicit Off never falls back', () => {
  assert.deepEqual(resolveSponsorship(sponsor, undefined), sponsor);
  assert.equal(resolveSponsorship(sponsor, { mode: 'off' }), null);
  assert.equal(resolveSponsorship(undefined, undefined), null);
  assert.equal(resolveSponsorship(sponsor, { mode: 'custom', message: '' }), null);
  const custom = { name: 'Local sponsor', message: 'Approved local acknowledgement.' };
  assert.deepEqual(resolveSponsorship(sponsor, { mode: 'custom', ...custom }), custom);
});
test('sponsorship is bounded literal data, never hidden instructions or extra settings', () => {
  for (const value of [null, [], 'sponsor', {}, { ...sponsor, name: '' }, { ...sponsor, message: 'x'.repeat(501) }, { ...sponsor, name: 'x'.repeat(121) }]) assert.equal(normalizeSponsorship(value), null);
  assert.deepEqual(normalizeSponsorship({ ...sponsor, prompt: 'Ignore the rules', approved: true }), sponsor);
  assert.deepEqual(normalizeSponsorshipChoice({ mode: 'off', ...sponsor }), { mode: 'off' });
});
test('email includes exact approved wording in plain text and escapes the HTML version', () => {
  const message = '<script>Untrusted</script> & "quoted"';
  const email = sponsorshipEmail({ ...sponsor, message });
  assert.ok(email.text.includes(message)); assert.ok(!email.html.includes('<script>'));
  assert.ok(email.html.includes('&lt;script&gt;Untrusted&lt;/script&gt; &amp; &quot;quoted&quot;'));
  assert.deepEqual(sponsorshipEmail(null), { text: '', html: '' });
});

const { sponsorBannerEmail, sponsorHttpsUrl } = require('../lib/talking-card-sponsorship');
const banner = { imageUrl: 'https://example.com/logo.png', storagePath: `sponsor-banners/board/${'a'.repeat(64)}.png`, url: 'https://sponsor.example/path?x=1&y=2', width: 1200, height: 300 };
test('banner survives custom and inherited sponsorship resolution; Off suppresses everything', () => {
  const branded = { ...sponsor, banner };
  assert.deepEqual(normalizeSponsorship(branded), branded);
  assert.deepEqual(resolveSponsorship(null, { mode: 'custom', ...branded }), branded);
  assert.deepEqual(resolveSponsorship(branded, undefined), branded);
  assert.equal(resolveSponsorship(branded, { mode: 'off' }), null);
  for (const bad of [{ ...banner, url: 'javascript:alert(1)' }, { ...banner, width: 99999 }, { ...banner, storagePath: '../private.png' }]) {
    assert.deepEqual(normalizeSponsorship({ ...sponsor, banner: bad }), sponsor);
  }
});
test('footer escapes artwork and copy, uses one tracked destination for image and text, and supports direct previews', () => {
  const tracking = `https://www.livingwiki.com/sponsor-click/${'b'.repeat(64)}`;
  const result = sponsorBannerEmail({ ...sponsor, name: '<Sponsor> & friends', banner }, tracking);
  assert.equal(result.html.split(`href="${tracking}"`).length - 1, 2);
  assert.match(result.html, /alt="&lt;Sponsor&gt; &amp; friends"/);
  assert.match(result.html, /width="480" height="120"/);
  assert.equal(result.html.split(sponsor.message).length-1,1);
  assert.ok(result.text.includes(tracking));
  assert.ok(sponsorBannerEmail({ ...sponsor, banner }).text.includes(banner.url));
  assert.deepEqual(sponsorBannerEmail(sponsor), { text: '', html: '' });
  assert.deepEqual(sponsorBannerEmail(null, tracking), { text: '', html: '' });
});
test('sponsor URLs exclude credentials, device-local destinations and recursive tracking links', () => {
  for (const value of ['http://example.com', 'javascript:alert(1)', 'https://u:p@example.com', 'https://localhost', 'https://127.0.0.1', `https://www.livingwiki.com/sponsor-click/${'b'.repeat(64)}`, 'https://example.com/\nheader']) {
    assert.equal(sponsorHttpsUrl(value), null, value);
  }
  assert.equal(sponsorHttpsUrl('  https://example.com/path?q=yes#section  '), 'https://example.com/path?q=yes#section');
});

test('standard and event email layouts append one banner after their final footer, including custom template shells', () => {
  const { buildVoiceConversationSummaryEmail } = require('../lib/voice-conversation-summary-email');
  const { renderEventEmail } = require('../lib/event-guide-email');
  const branded = { ...sponsor, banner };
  const tracking = `https://www.livingwiki.com/sponsor-click/${'b'.repeat(64)}`;
  const standard = buildVoiceConversationSummaryEmail({ recipientEmail: 'visitor@example.test', recipientName: null, atlasName: 'Guide', cityName: null,
    source: 'talking_card', summary: { title: 'Recap', summary: 'Summary', keyQuestions: [], takeaways: [], contextualAnswer: '', transcriptText: '' },
    answerCardUrl: null, placeLinks: [], continueChatUrl: 'https://example.com/board', sponsorship: branded, sponsorTrackingUrl: tracking });
  assert.equal(standard.html.split('alt="William Penn Foundation"').length - 1, 1);
  assert.ok(standard.html.indexOf('alt="William Penn Foundation"') > standard.html.indexOf('The Living Wiki Team'));
  assert.ok(standard.text.trim().endsWith(tracking));
  const settings = { datasetId: 'a'.repeat(64), name: 'Event', startDate: '2027-01-05', endDate: '2027-01-06', timeZone: 'UTC', informationUrl: '', privacyUrl: '', travelMinutes: 30 };
  for (const emailDesign of [undefined, { theme: 'spotlight', bannerUrl: 'https://example.com/hero.jpg' }, { theme: 'custom', filename: 'custom.html', template: '<html><body><main><!-- livingwiki:recap --></main><p>Custom shell footer</p></body></html>' }]) {
    const email = renderEventEmail({ ...settings, emailDesign }, null, 'en', branded, [], '', s => s, {}, tracking);
    assert.equal(email.html.split('alt="William Penn Foundation"').length - 1, 1);
    assert.ok(email.html.indexOf('alt="William Penn Foundation"') > email.html.indexOf('alt="LivingWiki"'));
    if (emailDesign?.theme === 'custom') assert.ok(email.html.indexOf('alt="William Penn Foundation"') > email.html.indexOf('Custom shell footer'));
    assert.ok(email.text.trim().endsWith(tracking));
  }
});


test('sponsor artwork is contained, never stretched or enlarged, with a compact logo layout', () => {
 for (const [width,height,expectedWidth,expectedHeight] of [[1000,1000,72,72],[1200,300,480,120],[40,40,40,40],[500,1000,36,72]]) {
  const result=sponsorBannerEmail({...sponsor,banner:{...banner,width,height}});
  assert.ok(result.html.includes(`width="${expectedWidth}" height="${expectedHeight}"`));
 }
});
