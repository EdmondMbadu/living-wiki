import { activityDays, emptyActivity, readAnalyticsActivity } from './analytics-activity';
import { channelTraffic, recordedChannel, SHARING_CHANNELS, type ChannelFilter, type ChannelRow, type RecordedChannel } from './sharing-channel-model';
type Data = Record<string, any>;
type ActivityResult = Awaited<ReturnType<typeof readAnalyticsActivity>>;
/** Filter the already deduplicated activity ledger, never issue one query per channel. */
export function activityForChannel(activity: ActivityResult, filter: ChannelFilter, range: {
    from: string;
    dates: string[];
}): ActivityResult {
    if (filter === 'all')
        return activity;
    const conversations = activity.conversations.filter((row) => recordedChannel(row.sharingChannel) === filter);
    const daily = activityDays(conversations, range.dates);
    const totals = daily.reduce((sum, row) => {
        for (const key of Object.keys(sum) as Array<keyof ReturnType<typeof emptyActivity>>)
            sum[key] += row[key];
        return sum;
    }, emptyActivity());
    const pending = (activity.pendingChannels || []).filter((row) => row.channel === filter);
    return { ...activity, conversations, daily, totals,
        pendingVoice: pending.filter((row) => row.pending).length, unverifiedVoice: pending.filter((row) => !row.pending).length,
        verifiedAt: conversations.map((row) => row.verifiedAt).filter(Boolean).sort().at(-1) || null,
        audienceVisitors: new Set(conversations.filter((row) => row.startedAt.slice(0, 10) >= range.from).map((row) => row.visitorKey).filter(Boolean)),
        knownVisitors:new Set(conversations.filter(row=>!row.internal && row.startedAt.slice(0,10)>=range.from).map(row=>row.visitorKey).filter(Boolean)),
        knownParticipants: new Set(conversations.map((row) => row.participantKey).filter(Boolean)) };
}
export function sharingChannelRows(traffic: Data[], activity: ActivityResult, identities: Map<RecordedChannel, Set<string>>, range: {
    from: string;
    dates: string[];
}, cardId?: string): ChannelRow[] {
    return [...SHARING_CHANNELS, 'unknown' as const].map(channel => {
        const scoped = activityForChannel(activity, channel, range);
        const visitors = new Set(identities.get(channel) || []);
        for (const visitor of scoped.audienceVisitors)
            visitors.add(visitor as string);
        let views = 0, opens = 0;
        for (const shard of traffic) {
            const value = channelTraffic(shard, channel);
            const counts = cardId ? value.cards?.[cardId] || {} : value.counts || {};
            views += Number(counts.views) || 0;
            opens += (Number(counts.card_opens) || 0) + (Number(counts.talking_card_opens) || 0);
        }
        return { channel, views, opens, visitors: visitors.size, conversations: scoped.totals.conversations,
            seconds: scoped.totals.seconds, unknownDurations: scoped.totals.unknownDurations };
    });
}
