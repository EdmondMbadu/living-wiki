import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { initializeTestEnvironment, assertFails } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc } from 'firebase/firestore';
const require = createRequire(new URL('../../functions/package.json', import.meta.url));
process.env.GCLOUD_PROJECT = 'demo-living-wiki';
const { db } = require('./lib/firebase');
const { Timestamp } = require('firebase-admin/firestore');
const { manageSharingChannels } = require('./lib/sharing-channels');
const { recordBoardAnalyticsEvent, getBoardInsights } = require('./lib/board-analytics');
const { beginCardText, finishCardText, issueCardVoice, getCardAnalytics } = require('./lib/card-analytics');
const { recordPlatformVerifiedVoice, capturePlatformUsage } = require('./lib/platform-analytics');
const { manageAnalyticsReportShares, getSharedAnalyticsReport } = require('./lib/analytics-report-sharing');
async function fixture(t) {
    assert.ok(process.env.FIRESTORE_EMULATOR_HOST, 'Use the emulator, never production.');
    const boardId = `channels_${randomUUID()}`, owner = `owner_${randomUUID()}`, atlasId = `avatar_${randomUUID()}`;
    const cardId = 'audubon-mug', other = 'audubon-online', visitor = 'channel_browser_123456789';
    const atlas = { id: atlasId, user_id: owner };
    await db.collection('boards').doc(boardId).set({ owner_user_id: owner, title: 'Audubon', visibility: 'unlisted', cards: [
            { id: cardId, title: 'Mug', conversation: { provider: 'atlas', atlasId } },
            { id: other, title: 'Online', conversation: { provider: 'atlas', atlasId } },
            { id: 'hidden', authorOnly: true, relatedCards: [{ id: 'hidden-child' }] },
        ] });
    await db.collection('atlases').doc(atlasId).set(atlas);
    let serial = 0;
    const request = (data = {}, uid) => ({ data: { boardId, ...data }, auth: uid ? { uid } : undefined, rawRequest: { headers: { 'user-agent': 'Mozilla/5.0' }, ip: '127.0.0.1' } });
    const defaults = (channel) => manageSharingChannels.run(request({ action: 'set-default', cardId, channel }, owner));
    const event = (channel, visit, type = 'board_view', card = null, extra = {}) => recordBoardAnalyticsEvent.run(request({ visitorId: visitor, sessionId: 'session_channels_123456', eventId: `channel_event_${++serial}`, eventType: type, cardId: card, sharingChannel: channel, channelVisitId: visit, ...extra }));
    const report = (channel = 'all') => getBoardInsights.run(request({ channel, days: 7 }, owner));
    const cardReport = (channel = 'all') => getCardAnalytics.run(request({ channel, days: 7, cardId }, owner));
    const text = (extra = {}) => request({ cardId, atlasId, anonymousVisitorId: 'anonymous_channels_123456', analyticsVisitorId: visitor,
        analyticsSessionId: `channel_text_${++serial}`, analyticsRequestId: `channel_request_${serial}`, question: 'Which birds live here?', ...extra });
    t.after(async () => {
        await db.recursiveDelete(db.collection('board_tracking').doc(boardId));
        for (const collection of ['board_channel_visits', 'board_analytics_daily_shards', 'board_analytics_event_receipts', 'board_analytics_unique_receipts', 'board_analytics_rate_limits', 'card_analytics_conversations', 'card_analytics_voice_sessions', 'card_analytics_questions', 'analytics_report_shares']) {
            const docs = await db.collection(collection).where('board_id', '==', boardId).get();
            for (const doc of docs.docs)
                await db.recursiveDelete(doc.ref);
        }
        await db.collection('board_channel_settings').doc(boardId).delete();
        await db.collection('boards').doc(boardId).delete();
        await db.collection('atlases').doc(atlasId).delete();
    });
    return { boardId, cardId, other, owner, atlasId, atlas, visitor, request, defaults, event, report, cardReport, text };
}
test('channel defaults require management permission and do not expose hidden cards', async (t) => {
    const f = await fixture(t);
    await f.defaults('mug');
    await assert.rejects(manageSharingChannels.run(f.request({ action: 'set-default', cardId: f.cardId, channel: 'flyer' }, 'unrelated-user')), { code: 'permission-denied' });
    await assert.rejects(f.defaults('facebook'), { code: 'invalid-argument' });
    await assert.rejects(manageSharingChannels.run(f.request({ action: 'set-default', cardId: 'missing', channel: 'mug' }, f.owner)), { code: 'invalid-argument' });
    await manageSharingChannels.run(f.request({ action: 'set-default', cardId: 'hidden-child', channel: 'flyer' }, f.owner));
    const publicSettings = await manageSharingChannels.run(f.request({ action: 'get' }));
    assert.deepEqual(publicSettings, { canManage: false, defaults: { [f.cardId]: 'mug' } });
    await f.defaults(null);
    assert.deepEqual((await manageSharingChannels.run(f.request({ action: 'get' }))).defaults, {});
});
test('channel totals reconcile, referral source stays independent, and browsers deduplicate across channels', async (t) => {
    const f = await fixture(t);
    for (const channel of ['mug', 'flyer']) {
        const visit = `visit_${channel}_channels_123456`;
        await f.event(channel, visit, 'board_view', null, { utmSource: 'facebook', utmMedium: 'social' });
        await f.event(channel, visit, 'card_open', f.cardId);
    }
    const report = await f.report();
    assert.equal(report.totals.views, 2);
    assert.equal(report.totals.uniqueVisitors, 1);
    assert.equal(report.channelTotalVisitors, 1);
    assert.equal(report.channels.reduce((n, c) => n + c.views, 0), 2);
    assert.equal(report.channels.reduce((n, c) => n + c.opens, 0), 2);
    assert.equal(report.channels.find(c => c.channel === 'mug').visitors, 1);
    assert.equal(report.channels.find(c => c.channel === 'flyer').visitors, 1);
    assert.deepEqual(report.sources, [{ source: 'facebook', views: 2 }]);
    const mug = await f.report('mug');
    assert.equal(mug.totals.views, 1);
    assert.equal(mug.cards.find(c => c.cardId === f.cardId).opens, 1);
    assert.equal((await f.report('marker')).totals.views, 0);
    assert.equal((await f.cardReport('mug')).opens, 1);
    assert.equal((await f.cardReport('marker')).visitors, 0);
});
test('direct-card defaults freeze once per visit; board browsing does not assign the destination card default', async (t) => {
    const f = await fixture(t);
    await f.defaults('mug');
    const visit = 'visit_default_channels_123456';
    await f.event('unknown', visit, 'board_view', null, { channelEntryCardId: f.cardId });
    await f.defaults('flyer');
    await f.event('flyer', visit, 'card_open', f.other, { channelEntryCardId: f.cardId });
    await f.event('unknown', 'visit_new_default_123456', 'board_view', null, { channelEntryCardId: f.cardId });
    await f.event('unknown', 'visit_plain_board_123456', 'card_open', f.cardId);
    await f.event('online','visit_explicit_override_123456','board_view',null,{channelEntryCardId:f.cardId});
    const report = await f.report();
    assert.equal(report.channels.find(c => c.channel === 'mug').views, 1);
    assert.equal(report.channels.find(c => c.channel === 'mug').opens, 1);
    assert.equal(report.channels.find(c => c.channel === 'flyer').views, 1);
    assert.equal(report.channels.find(c => c.channel === 'unknown').opens, 1);
    assert.equal(report.channels.find(c=>c.channel==='online').views,1);
});
test('legacy traffic stays Unknown, including a legacy and tagged visit by the same browser on one day', async (t) => {
    const f = await fixture(t), today = new Date().toISOString().slice(0, 10);
    await db.collection('board_analytics_daily_shards').doc(`${f.boardId}__${today}__0`).set({ board_id: f.boardId, day: today, counts: { views: 3, card_opens: 2 }, cards: { [f.cardId]: { card_opens: 2 } } });
    const hash = require('node:crypto').createHash('sha256').update(f.visitor).digest('hex');
    await db.collection('board_tracking').doc(f.boardId).collection('visitors').doc(hash).set({ days: [today], view_days: [today], last_day: today });
    await f.event('mug', 'visit_legacy_mug_123456');
    const all = await f.report(), unknown = await f.report('unknown');
    assert.equal(all.totals.views, 4);
    assert.equal(unknown.totals.views, 3);
    assert.equal(unknown.totals.cardOpens, 2);
    assert.equal(unknown.totals.uniqueVisitors, 1);
    assert.equal(all.channels.find(c => c.channel === 'unknown').visitors, 1);
    assert.equal(all.channels.reduce((n, c) => n + c.views, 0), 4);
});
test('text conversations retain their initial channel and reports filter their full activity', async (t) => {
    const f = await fixture(t);
    await f.defaults('mug');
    const input = f.text({ channelVisitId: 'visit_text_default_123456', channelEntryCardId: f.cardId });
    const first = await beginCardText(input, f.atlas);
    await finishCardText(first, { answer: 'There are many birds.' });
    const next = await beginCardText({ ...input, data: { ...input.data, sharingChannel: 'flyer', channelVisitId: 'visit_text_other_123456', analyticsRequestId: 'second_question_channels_123456' } }, f.atlas);
    await finishCardText(next, { answer: 'You can hear them outside.' });
    const report = await f.cardReport('mug');
    assert.equal(report.conversations.length, 1);
    assert.equal(report.conversations[0].questions, 2);
    assert.equal(report.conversations[0].channelAttribution, 'card-default');
    assert.equal((await f.cardReport('flyer')).conversations.length, 0);
    assert.equal(report.channels.find(c => c.channel === 'mug').conversations, 1);
});
test('verified voice attribution survives background processing and aggregate shared reports keep their channel scope', async (t) => {
    const f = await fixture(t);
    await f.defaults('mug');
    const nonce = await issueCardVoice(f.text({ channelVisitId: 'visit_voice_channels_123456', channelEntryCardId: f.cardId }), f.atlas, 'channel-agent');
    const job = (await db.collection('card_analytics_voice_sessions').doc(nonce).get()).data();
    assert.equal(job.sharingChannel, 'mug');
    await f.defaults('flyer');
    const details = { conversation_id: `provider_${randomUUID()}`, status: 'done', metadata: { start_time_unix_secs: Math.floor(Date.now() / 1000), call_duration_secs: 75 }, transcript: [{ role: 'user', message: 'Tell me about birds.' }] };
    await recordPlatformVerifiedVoice(nonce, job, details);
    // A second provider receipt must update the same durable conversation, not add another.
    await recordPlatformVerifiedVoice(nonce, job, details);
    const usageDoc = (await db.collection('platform_analytics_usage').where('value.boardId', '==', f.boardId).get()).docs[0];
    await capturePlatformUsage(`legacy:${nonce}`, { ...usageDoc.data().value, sharingChannel: 'unknown', channelAttribution: 'unknown' });
    const report = await f.report('mug');
    assert.equal(report.activity.totals.conversations, 1);
    assert.equal(report.activity.totals.seconds, 75);
    assert.equal(report.channels.find(c => c.channel === 'mug').seconds, 75);
    assert.equal((await f.report('flyer')).activity.totals.conversations, 0);
    await f.event('flyer','visit_other_browser_123456','board_view',null,{visitorId:'another_channel_browser_123456'});
    const shared = await manageAnalyticsReportShares.run(f.request({ action: 'create', days: 7, audience: 'visitors', channel: 'mug', expiresDays: 7 }, f.owner));
    const token = new URL(shared.url).hash.slice('#access='.length);
    const snapshot = (await getSharedAnalyticsReport.run(f.request({ token }))).report;
    assert.equal(snapshot.channel, 'mug');
    assert.ok(snapshot.channels.every(row=>row.channel==='mug'));
    assert.equal(snapshot.channelTotalVisitors,1);
    assert.equal(snapshot.totals.conversations, 1);
    assert.equal(snapshot.totals.seconds, 75);
    assert.ok(!JSON.stringify(snapshot).includes(f.visitor));
});
test('active team members can read channel aggregates without gaining transcript or report-sharing permission', async (t) => {
    const f = await fixture(t), teamId = `team_${randomUUID()}`, member = 'channel-team-member';
    await db.collection('teams').doc(teamId).set({ status: 'active' });
    await db.collection('teams').doc(teamId).collection('members').doc(member).set({ status: 'active', role: 'member' });
    await db.collection('boards').doc(f.boardId).update({ team_id: teamId, owner_user_id: `team:${teamId}` });
    t.after(() => db.recursiveDelete(db.collection('teams').doc(teamId)));
    const report = await getBoardInsights.run(f.request({ days: 7, channel: 'mug' }, member));
    assert.equal(report.channel, 'mug');
    assert.equal(report.canShareReport, false);
    const card = await getCardAnalytics.run(f.request({ days: 7, cardId: f.cardId, channel: 'mug' }, member));
    assert.equal(card.canReadTranscripts, false);
    assert.equal(card.canViewBoardAnalytics, true);
    await assert.rejects(getBoardInsights.run(f.request({ days: 7 }, 'unrelated-user')), { code: 'permission-denied' });
    await assert.rejects(manageAnalyticsReportShares.run(f.request({ action: 'create', days: 7, expiresDays: 7 }, member)), { code: 'permission-denied' });
});

test('browser clients cannot directly read or write channel settings and visit receipts',async t=>{
    const f=await fixture(t);await f.defaults('mug');
    const environment=await initializeTestEnvironment({projectId:'demo-living-wiki'});
    t.after(()=>environment.cleanup());
    for(const client of [environment.unauthenticatedContext().firestore(),environment.authenticatedContext(f.owner).firestore()]){
        for(const path of [`board_channel_settings/${f.boardId}`,'board_channel_visits/guessed-receipt']){
            await assertFails(getDoc(doc(client,path)));
            await assertFails(setDoc(doc(client,path),{defaults:{[f.cardId]:'flyer'}}));
        }
    }
});

test('duplicate provider receipts from another card cannot assign that card’s channel to the original conversation',async t=>{
    const f=await fixture(t);
    const usage={boardId:f.boardId,cardId:f.cardId,ownerKey:`user:${f.owner}`,ownerId:f.owner,teamId:'',boardTitle:'Audubon',cardTitle:'Mug',mode:'voice',internal:false,startedAt:new Date().toISOString(),seconds:30,questions:1,failedAnswers:0,providerId:`provider_${randomUUID()}`,sharingChannel:'unknown',channelAttribution:'unknown'};
    await capturePlatformUsage(`original:${f.boardId}`,usage);
    await capturePlatformUsage(`other-card:${f.boardId}`,{...usage,cardId:f.other,sharingChannel:'flyer',channelAttribution:'link'});
    const report=await f.cardReport();
    assert.equal(report.conversations.length,1);
    assert.equal(report.conversations[0].sharingChannel,'unknown');
    assert.equal(report.channels.find(row=>row.channel==='flyer').conversations,0);
});
