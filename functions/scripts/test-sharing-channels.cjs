const assert = require('node:assert/strict');
const { test } = require('node:test');
const { channelLink, channelTraffic, channelVisitorPatch, visitorChannelDays, channelAttributionFrom } = require('../lib/sharing-channel-model');
const { buildBoardSharePageHtml } = require('../lib/answer-card-share');
const { validateAudubonBoard, assignments, ownerId, atlasId } = require('./configure-audubon-sharing-channels.cjs');
test('unknown residuals retain legacy activity and missing channels stay empty', () => {
    const value = { counts: { views: 5 }, cards: { a: { card_opens: 4 } }, channels: { mug: { counts: { views: 2 }, cards: { a: { card_opens: 1 } } } } };
    assert.equal(channelTraffic(value, 'unknown').counts.views, 3);
    assert.equal(channelTraffic(value, 'unknown').cards.a.card_opens, 3);
    assert.deepEqual(channelTraffic(value, 'marker').counts, {});
});
test('same-day legacy and tagged visits both remain in browser attribution history', () => {
    const day = '2026-12-01';
    const next = channelVisitorPatch({ days: [day], view_days: [day] }, 'mug', day, '2026-09-01', true);
    assert.deepEqual(visitorChannelDays(next, 'unknown'), [day]);
    assert.deepEqual(visitorChannelDays(next, 'mug'), [day]);
});
test('board social previews preserve sharing channel, referral, language and Live view into the content link', () => {
    const board = { id: 'board-123', title: 'Audubon', ownerName: 'Jim', description: 'Birds at Mill Grove', customSlug: 'audubon', visibility: 'unlisted', cards: [] };
    const html = buildBoardSharePageHtml(board, true, false, 'es', 'es', new URLSearchParams('lw_channel=mug&utm_source=facebook&utm_campaign=birds'));
    assert.ok(html.includes('/es/boards/audubon?'));
    assert.ok(html.includes('contentLang=es&amp;view=stack&amp;lw_channel=mug&amp;utm_source=facebook&amp;utm_campaign=birds'));
    const url = new URL(channelLink('https://www.livingwiki.com/es/boards/audubon?view=stack&utm_source=facebook#listen', 'mug'));
    assert.equal(url.searchParams.get('utm_source'), 'facebook');
    assert.equal(url.hash, '#listen');
});
test('known attribution survives duplicate receipts and Unknown can be enriched', () => {
    const known = { sharingChannel: 'mug', channelAttribution: 'card-default' };
    assert.deepEqual(channelAttributionFrom(known, { sharingChannel: 'online', channelAttribution: 'link' }), known);
    assert.deepEqual(channelAttributionFrom({ sharingChannel: 'unknown' }, known), known);
});
test('Audubon setup checks owner, board slug and every existing avatar before writing defaults', () => {
    const board = { owner_user_id: ownerId, custom_slug: 'mill-grove-john-james-audubon', visibility: 'unlisted', cards: Object.keys(assignments).map(id => ({ id, conversation: { atlasId } })) };
    assert.deepEqual(validateAudubonBoard(board), assignments);
    assert.throws(() => validateAudubonBoard({ ...board, owner_user_id: 'new-owner' }));
    assert.throws(() => validateAudubonBoard({ ...board, cards: board.cards.slice(1) }));
    assert.throws(() => validateAudubonBoard({ ...board, visibility: 'private' }));
});
