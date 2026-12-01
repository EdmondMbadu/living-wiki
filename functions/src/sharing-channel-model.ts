/** Distribution format is independent of referral source (Facebook, email, etc.). */
export const SHARING_CHANNELS = ['flyer', 'mug', 'online', 'postcard', 'marker'] as const;
export type SharingChannel = typeof SHARING_CHANNELS[number];
export type RecordedChannel = SharingChannel | 'unknown';
export type ChannelFilter = RecordedChannel | 'all';
export type ChannelAttribution = 'link' | 'card-default' | 'unknown';
export type SharingContext = {
    sharingChannel?: RecordedChannel;
    channelEntryCardId?: string;
    channelVisitId?: string;
};
export type ChannelRow = {
    channel: RecordedChannel;
    views: number;
    opens: number;
    visitors: number;
    conversations: number;
    seconds: number;
    unknownDurations: number;
};
export function sharingChannel(value: unknown): SharingChannel | null {
    return SHARING_CHANNELS.includes(value as SharingChannel) ? value as SharingChannel : null;
}
export function recordedChannel(value: unknown): RecordedChannel { return sharingChannel(value) || 'unknown'; }
/** Prefer a known original attribution, while allowing older unknown records to be enriched. */
export function channelAttributionFrom(...values: Array<Record<string, any> | null | undefined>): {
    sharingChannel: RecordedChannel;
    channelAttribution: ChannelAttribution;
} {
    const value = values.find(candidate => sharingChannel(candidate?.['sharingChannel']));
    return { sharingChannel: recordedChannel(value?.['sharingChannel']), channelAttribution: value?.['channelAttribution'] === 'link' || value?.['channelAttribution'] === 'card-default' ? value['channelAttribution'] : 'unknown' };
}
export function channelFilter(value: unknown): ChannelFilter {
    return value === undefined || value === null || value === 'all' ? 'all' : recordedChannel(value);
}
export function channelLink(destination: string, channel: SharingChannel): string {
    if (!destination)
        return '';
    const url = new URL(destination, 'https://www.livingwiki.com');
    url.searchParams.set('lw_channel', channel);
    return url.toString();
}
type Data = Record<string, any>;
/** Unknown includes old shards, without retrospectively assigning them a channel. */
export function channelTraffic(value: Data, filter: ChannelFilter): Data {
    if (filter === 'all')
        return value;
    if (filter !== 'unknown')
        return { counts: {}, cards: {}, sources: {}, campaigns: {}, campaign_labels: {}, ...value['channels']?.[filter] };
    const subtract = (total: Data, parts: Data[]): Data => Object.fromEntries(Object.entries(total || {}).map(([key, raw]) => [key,
        typeof raw === 'number' ? Math.max(0, raw - parts.reduce((n, part) => n + (Number(part?.[key]) || 0), 0))
            : raw && typeof raw === 'object' ? subtract(raw, parts.map(part => part?.[key] || {})) : raw,
    ]));
    const known = SHARING_CHANNELS.map(channel => value['channels']?.[channel] || {});
    return Object.fromEntries(['counts', 'cards', 'sources', 'campaigns', 'campaign_labels'].map(key => [key,
        key === 'campaign_labels' ? value[key] || {} : subtract(value[key] || {}, known.map(part => part[key] || {})),
    ]));
}
export function visitorChannelDays(value: Data, filter: ChannelFilter, views = false): string[] {
    if (filter === 'all')
        return value[views ? 'view_days' : 'days'] || [];
    if (!value['channels_version'])
        return filter === 'unknown' ? value[views ? 'view_days' : 'days'] || [] : [];
    return value[views ? 'channel_view_days' : 'channel_days']?.[filter] || [];
}
/** Migrate legacy days to Unknown before adding today's channel; retain both on the same day. */
export function channelVisitorPatch(previous: Data, channel: RecordedChannel, day: string, oldest: string, view: boolean): Data {
    const update = (key: 'channel_days' | 'channel_view_days', legacy: 'days' | 'view_days', add: boolean) => {
        const old = previous['channels_version'] ? previous[key] || {} : { unknown: previous[legacy] || [] };
        return Object.fromEntries([...SHARING_CHANNELS, 'unknown'].map(name => [name,
            [...new Set([...(Array.isArray(old[name]) ? old[name].filter((d: unknown) => typeof d === 'string' && d >= oldest) : []),
                    ...(add && name === channel ? [day] : [])])],
        ]));
    };
    return { channels_version: 1, channel_days: update('channel_days', 'days', true),
        channel_view_days: update('channel_view_days', 'view_days', view) };
}
