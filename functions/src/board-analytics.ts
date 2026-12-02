import { channelFilter, channelTraffic, channelVisitorPatch } from './sharing-channel-model';
import { resolveSharingChannel } from './sharing-channels';
import { activityForChannel, sharingChannelRows } from './sharing-channel-report';
import { analyticsAudience, analyticsRange, readAnalyticsActivity } from './analytics-activity';
import { isLinkReadableVisibility } from './board-visibility';
import { createHash } from 'node:crypto';
import { FieldValue, Timestamp, type DocumentReference } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { db } from './firebase';
import { isActiveTeamMember } from './teams';
import { recordTeamActivity } from './team-analytics';
import { trafficVisitorRoot, trafficStartedAt, trafficVisitorCounts } from './analytics-traffic';
import { flattenAnalyticsCards, trackingRef } from './card-analytics';

export const BOARD_ANALYTICS_SHARD_COUNT = 8;
export const BOARD_ANALYTICS_EVENT_TYPES = [
  'board_view',
  'board_engaged',
  'card_open',
  'outbound_click',
  'board_share',
  'custom_link_copy',
  'talking_card_open',
  'talking_card_message',
  'talking_card_voice_start',
  'talking_card_voice_end',
] as const;

export type BoardAnalyticsEventType = typeof BOARD_ANALYTICS_EVENT_TYPES[number];
export type BoardAnalyticsSource =
  | 'direct'
  | 'facebook'
  | 'instagram'
  | 'linkedin'
  | 'x-twitter'
  | 'whatsapp'
  | 'qr-code'
  | 'partner-website'
  | 'google'
  | 'livingwiki'
  | 'email'
  | 'other';

type NumericMap = Record<string, number>;

const VALID_RANGES = new Set([7, 30, 90]);
const BOT_PATTERN = /(?:bot|crawler|spider|slurp|headless|preview|facebookexternalhit|whatsapp|telegrambot|discordbot|linkedinbot)/i;
const RESOURCE_ID_PATTERN = /^[A-Za-z0-9_-]{1,180}$/;
const CLIENT_ID_PATTERN = /^[A-Za-z0-9_-]{12,100}$/;

function cleanText(value: unknown, maxLength: number): string {
  return typeof value === 'string'
    ? value.replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim().slice(0, maxLength)
    : '';
}

function safeUrl(value: unknown, maxLength = 700): URL | null {
  const text = cleanText(value, maxLength);
  if (!text) return null;
  try {
    const url = new URL(text);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url : null;
  } catch {
    return null;
  }
}

export function analyticsDay(value: Date = new Date()): string {
  return value.toISOString().slice(0, 10);
}

export function analyticsDateKeys(days: number, end: Date = new Date()): string[] {
  const count = VALID_RANGES.has(days) ? days : 30;
  const endUtc = Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate());
  return Array.from({ length: count }, (_, index) =>
    new Date(endUtc - (count - index - 1) * 86_400_000).toISOString().slice(0, 10));
}

export function normalizeAnalyticsCampaign(value: unknown): string {
  return cleanText(value, 80)
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
}

export function classifyBoardAnalyticsSource(
  utmSourceValue: unknown,
  utmMediumValue: unknown,
  referrerValue: unknown,
): BoardAnalyticsSource {
  const utmSource = cleanText(utmSourceValue, 80).toLowerCase();
  const utmMedium = cleanText(utmMediumValue, 80).toLowerCase();
  const referrer = safeUrl(referrerValue)?.hostname.toLowerCase() ?? '';
  const signal = `${utmSource} ${utmMedium} ${referrer}`;
  if (/instagram/.test(signal)) return 'instagram';
  if (/facebook|fb\.com|threads/.test(signal)) return 'facebook';
  if (/linkedin/.test(signal)) return 'linkedin';
  if (/(?:^|\s)(?:x-twitter|twitter|x\.com)(?:\s|$)/.test(signal)) return 'x-twitter';
  if (/whatsapp|text-message|messaging/.test(signal)) return 'whatsapp';
  if (/qr-code|\sqr\s/.test(` ${signal} `)) return 'qr-code';
  if (/partner-website/.test(signal)) return 'partner-website';
  if (/google|bing|duckduckgo|yahoo|search/.test(signal)) return 'google';
  if (/email|newsletter|mail/.test(signal)) return 'email';
  if (/livingwiki|living-wiki|localhost|127\.0\.0\.1/.test(signal)) return 'livingwiki';
  if (!utmSource && !referrer) return 'direct';
  return 'other';
}

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function numeric(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, value) : 0;
}

function mergeNumericMap(target: NumericMap, value: unknown): void {
  if (!value || typeof value !== 'object') return;
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    target[key] = (target[key] ?? 0) + numeric(raw);
  }
}

function eventType(value: unknown): BoardAnalyticsEventType | null {
  return BOARD_ANALYTICS_EVENT_TYPES.includes(value as BoardAnalyticsEventType)
    ? value as BoardAnalyticsEventType
    : null;
}

function eventCounter(type: BoardAnalyticsEventType): string {
  switch (type) {
    case 'board_view': return 'views';
    case 'board_engaged': return 'engaged_visits';
    case 'card_open': return 'card_opens';
    case 'outbound_click': return 'outbound_clicks';
    case 'board_share': return 'shares';
    case 'custom_link_copy': return 'custom_link_copies';
    case 'talking_card_open': return 'talking_card_opens';
    case 'talking_card_message': return 'talking_card_messages';
    case 'talking_card_voice_start': return 'talking_card_voice_starts';
    case 'talking_card_voice_end': return 'talking_card_voice_ends';
  }
}

function mapIncrement(key: string): Record<string, unknown> {
  return { [key]: FieldValue.increment(1) };
}

function cardMapIncrement(cardKey: string, counter: string): Record<string, unknown> {
  return { [cardKey]: { [counter]: FieldValue.increment(1) } };
}

async function readReferences(references: DocumentReference[]): Promise<Awaited<ReturnType<typeof db.getAll>>> {
  const batches: DocumentReference[][] = [];
  for (let index = 0; index < references.length; index += 200) {
    batches.push(references.slice(index, index + 200));
  }
  const snapshots = await Promise.all(batches.map((batch) => db.getAll(...batch)));
  return snapshots.flat() as Awaited<ReturnType<typeof db.getAll>>;
}

export const recordBoardAnalyticsEvent = onCall(
  { region: 'us-central1', timeoutSeconds: 15, memory: '256MiB', cors: true },
  async (request) => {
    const boardId = cleanText(request.data?.boardId, 180);
    const eventId = cleanText(request.data?.eventId, 100);
    const visitorId = cleanText(request.data?.visitorId, 100);
    const sessionId = cleanText(request.data?.sessionId, 100);
    const type = eventType(request.data?.eventType);
    if (!RESOURCE_ID_PATTERN.test(boardId)
      || !CLIENT_ID_PATTERN.test(eventId)
      || !CLIENT_ID_PATTERN.test(visitorId)
      || !CLIENT_ID_PATTERN.test(sessionId)
      || !type) {
      throw new HttpsError('invalid-argument', 'The analytics event is invalid.');
    }

    const userAgent = cleanText(request.rawRequest.headers['user-agent'], 500);
    if (!userAgent || BOT_PATTERN.test(userAgent)) return { accepted: false, reason: 'automated' };

    const boardSnapshot = await db.collection('boards').doc(boardId).get();
    if (!boardSnapshot.exists) throw new HttpsError('not-found', 'The board could not be found.');
    const board = boardSnapshot.data() as Record<string, unknown>;
    const uid = request.auth?.uid;
    const teamId = typeof board['team_id'] === 'string' ? board['team_id'] : '';
    const profile = uid ? (await db.collection('users').doc(uid).get()).data() : null;
    let internal = !!uid && (uid === board['owner_user_id'] || profile?.role === 'admin'
      || !!teamId && await isActiveTeamMember(teamId, uid));
    if (!isLinkReadableVisibility(board['visibility']) && !internal) return {accepted:false,reason:'private'};

    const day = analyticsDay();
    const source = classifyBoardAnalyticsSource(
      request.data?.utmSource,
      request.data?.utmMedium,
      request.data?.referrer,
    );
    const campaign = normalizeAnalyticsCampaign(request.data?.utmCampaign);
    const cardId = cleanText(request.data?.cardId, 180);
    const cardKey = cardId && RESOURCE_ID_PATTERN.test(cardId) ? cardId : '';
    if (cardKey && !flattenAnalyticsCards(board['cards'], internal).some(card => card.id === cardKey)) throw new HttpsError('invalid-argument', 'This card is not on this board.');
    if (cardKey && request.auth?.uid && !internal) {
      const avatarId = flattenAnalyticsCards(board['cards'], internal).find(card => card.id === cardKey)?.conversation?.atlasId;
      if (avatarId && RESOURCE_ID_PATTERN.test(String(avatarId))) {
        const avatar = (await db.collection('atlases').doc(String(avatarId)).get()).data();
        if (avatar && (avatar['user_id'] === request.auth.uid || avatar['admin_user_ids']?.includes(request.auth.uid))) internal = true;
      }
    }
    if ((type === 'card_open' || type === 'outbound_click' || type.startsWith('talking_card_')) && !cardKey) throw new HttpsError('invalid-argument', 'A card is required.');
    const counter = eventCounter(type);
    const eventReceiptId = sha256(`${boardId}:${eventId}`);
    const uniqueReceiptId = sha256(`${boardId}:${day}:${internal ? "internal:" : ""}${visitorId}`);
    const rateIdentity = cleanText(request.rawRequest.ip, 120) || visitorId;
    const rateId = sha256(`${boardId}:${day}:${rateIdentity}`);
    const shard = Number.parseInt(sha256(`${visitorId}:${eventId}`).slice(0, 8), 16) % BOARD_ANALYTICS_SHARD_COUNT;
    const receiptReference = db.collection('board_analytics_event_receipts').doc(eventReceiptId);
    const uniqueReference = db.collection('board_analytics_unique_receipts').doc(uniqueReceiptId);
    const rateReference = db.collection('board_analytics_rate_limits').doc(rateId);
    const shardReference = db.collection('board_analytics_daily_shards').doc(`${boardId}__${day}__${internal ? "internal__" : ""}${shard}`);
    const now = Timestamp.now();
    const ledger = trackingRef(boardId);
    const visitorKey = sha256(visitorId);
    const visitorRoot = trafficVisitorRoot(boardId, internal);
    const visitorRef = visitorRoot.collection('visitors').doc(visitorKey);
    const cardVisitorRef = cardKey ? visitorRoot.collection('cards').doc(cardKey).collection('visitors').doc(visitorKey) : null;

    let acceptedChannel = 'unknown';
    let acceptedAttribution = 'unknown';
    const transactionResult = await db.runTransaction(async (transaction) => {
      const receiptSnapshot = await transaction.get(receiptReference);
      if (receiptSnapshot.exists) return 'duplicate';

      const [rateSnapshot, uniqueSnapshot] = await Promise.all([
        transaction.get(rateReference),
        type === 'board_view' ? transaction.get(uniqueReference) : Promise.resolve(null),
      ]);
      if (numeric(rateSnapshot.data()?.['count']) >= 500) return 'rate_limited';
      const attribution = await resolveSharingChannel(boardId, board, request.data || {}, visitorId, internal);
      acceptedChannel = attribution.sharingChannel;acceptedAttribution=attribution.channelAttribution;

      const [ledgerSnapshot, visitorSnapshot, cardVisitorSnapshot] = await Promise.all([transaction.get(ledger), transaction.get(visitorRef), cardVisitorRef ? transaction.get(cardVisitorRef) : Promise.resolve(null)]);
      if (teamId && !internal) await recordTeamActivity(transaction, { teamId, boardId, visitorId, sessionId, type, day });

      const oldestDay = new Date(Date.now() - 90 * 86400000).toISOString().slice(0, 10);
      const visitorDays = (old: unknown) => [...new Set([...(Array.isArray(old) ? old.filter(d => typeof d === 'string' && d >= oldestDay) : []), day])];
      const startField = internal ? 'internal_started_at' : 'started_at';
      if (!ledgerSnapshot.data()?.[startField]) transaction.set(ledger, {[startField]: now}, {merge:true});
      if (!ledgerSnapshot.data()?.channel_started_at) transaction.set(ledger, {channel_started_at:now}, {merge:true});
      transaction.set(visitorRef, { ...channelVisitorPatch(visitorSnapshot.data() || {}, attribution.sharingChannel, day, oldestDay, type === 'board_view'), days: visitorDays(visitorSnapshot.data()?.['days']),
        ...(type==='board_view'?{view_days:visitorDays(visitorSnapshot.data()?.view_days)}:Array.isArray(visitorSnapshot.data()?.view_days)?{view_days:visitorSnapshot.data()!.view_days}:{}),last_day: day, expires_at: Timestamp.fromMillis(now.toMillis()+91*86400000) });
      if (cardVisitorRef && cardVisitorSnapshot) transaction.set(cardVisitorRef, { ...channelVisitorPatch(cardVisitorSnapshot.data() || {}, attribution.sharingChannel, day, oldestDay, false), days: visitorDays(cardVisitorSnapshot.data()?.['days']), last_day: day, expires_at: Timestamp.fromMillis(now.toMillis()+91*86400000) });
      transaction.set(rateReference, {
        board_id: boardId,
        day,
        count: FieldValue.increment(1),
        expires_at: Timestamp.fromMillis(now.toMillis() + 3 * 86_400_000),
      }, { merge: true });
      transaction.create(receiptReference, {
        board_id: boardId,
        event_type: type,
        ...attribution,
        created_at: now,
        expires_at: Timestamp.fromMillis(now.toMillis() + 3 * 86_400_000),
      });

      const isNewVisitor = type === 'board_view' && uniqueSnapshot !== null && !uniqueSnapshot.exists;
      if (isNewVisitor) {
        transaction.create(uniqueReference, {
          board_id: boardId,
          day,
          created_at: now,
          expires_at: Timestamp.fromMillis(now.toMillis() + 400 * 86_400_000),
        });
      }

      const shardUpdate: Record<string, unknown> = {
        board_id: boardId,
        day,
        shard,
        internal,
        counts: {
          [counter]: FieldValue.increment(1),
          ...(isNewVisitor ? { unique_visitors: FieldValue.increment(1) } : {}),
        },
        // Firestore merge writes replace an explicitly empty map. Omit maps
        // untouched by this event so a shared shard retains earlier counters.
        ...(type === 'board_view' ? { sources: mapIncrement(source) } : {}),
        ...(type === 'board_view' && campaign ? {
          campaigns: mapIncrement(campaign), campaign_labels: { [campaign]: campaign },
        } : {}),
        ...(cardKey && (type === 'card_open' || type === 'outbound_click' || type.startsWith('talking_card_'))
          ? { cards: cardMapIncrement(cardKey, counter) } : {}),
        updated_at: now,
      };
      shardUpdate['channels'] = {[attribution.sharingChannel]:Object.fromEntries(
        ['counts', 'sources', 'campaigns', 'campaign_labels', 'cards']
          .filter(key => shardUpdate[key] !== undefined).map(key => [key, shardUpdate[key]]),
      )};
      transaction.set(shardReference, shardUpdate, { merge: true });
      return 'accepted';
    });

    return { accepted: transactionResult === 'accepted', reason: transactionResult, internal, sharingChannel:acceptedChannel, channelAttribution:acceptedAttribution };
  },
);

export async function buildBoardInsights(request: {auth?: {uid: string}; data?: any}) {

    const userId = request.auth?.uid;
    if (!userId) throw new HttpsError('unauthenticated', 'Sign in to view board insights.');
    const boardId = cleanText(request.data?.boardId, 180);
    if (!RESOURCE_ID_PATTERN.test(boardId)) throw new HttpsError('invalid-argument', 'Choose a valid board.');
    const requestedDays = Number(request.data?.days);
    const days = VALID_RANGES.has(requestedDays) ? requestedDays : 30;

    const [boardSnapshot, profileSnapshot] = await Promise.all([
      db.collection('boards').doc(boardId).get(),
      db.collection('users').doc(userId).get(),
    ]);
    if (!boardSnapshot.exists) throw new HttpsError('not-found', 'The board could not be found.');
    const board = boardSnapshot.data() as Record<string, unknown>;
    const isAdmin = profileSnapshot.data()?.['role'] === 'admin';
    const teamAccess = !!board['team_id'] && await isActiveTeamMember(String(board['team_id']),userId);
    if (!isAdmin && board['owner_user_id'] !== userId && !teamAccess) {
      throw new HttpsError('permission-denied', 'Only the board owner can view these insights.');
    }

    const selectedRange = analyticsRange(request.data || {});
    const audience = analyticsAudience(request.data?.audience);
    const channel = channelFilter(request.data?.channel);
    const dateKeys = selectedRange.dates;
    const scopes = audience === 'all' ? [false, true] : [audience === 'internal'];
    const references = dateKeys.flatMap(day => scopes.flatMap(internal =>
      Array.from({length:BOARD_ANALYTICS_SHARD_COUNT}, (_, shard) =>
        db.collection('board_analytics_daily_shards').doc(`${boardId}__${day}__${internal ? 'internal__' : ''}${shard}`))));
    const snapshots = await readReferences(references);
    const daily = new Map(dateKeys.map((day) => [day, {
      day,
      views: 0,
      uniqueVisitors: 0,
      engagedVisits: 0,
      cardOpens: 0,
      outboundClicks: 0,
      shares: 0,
      customLinkCopies: 0,
      talkingCardOpens: 0,
      talkingCardMessages: 0,
      talkingCardVoiceStarts: 0,
      talkingCardVoiceEnds: 0,
    }]));
    const sources: NumericMap = {};
    const campaigns: NumericMap = {};
    const cards = new Map<string, {
      opens: number;
      outboundClicks: number;
      talkingCardOpens: number;
      talkingCardMessages: number;
      talkingCardVoiceStarts: number;
      talkingCardVoiceEnds: number;
    }>();
    let lastUpdatedAt = '';

    for (const snapshot of snapshots) {
      if (!snapshot.exists) continue;
      const rawValue = snapshot.data() as Record<string, unknown>;
      const value = {...rawValue,...channelTraffic(rawValue,channel)};
      const day = cleanText(value['day'], 10);
      const row = daily.get(day);
      if (!row) continue;
      const counts = value['counts'] && typeof value['counts'] === 'object'
        ? value['counts'] as Record<string, unknown>
        : {};
      row.views += numeric(counts['views']);
      row.uniqueVisitors += numeric(counts['unique_visitors']);
      row.engagedVisits += numeric(counts['engaged_visits']);
      row.cardOpens += numeric(counts['card_opens']);
      row.outboundClicks += numeric(counts['outbound_clicks']);
      row.shares += numeric(counts['shares']);
      row.customLinkCopies += numeric(counts['custom_link_copies']);
      row.talkingCardOpens += numeric(counts['talking_card_opens']);
      row.talkingCardMessages += numeric(counts['talking_card_messages']);
      row.talkingCardVoiceStarts += numeric(counts['talking_card_voice_starts']);
      row.talkingCardVoiceEnds += numeric(counts['talking_card_voice_ends']);
      mergeNumericMap(sources, value['sources']);
      mergeNumericMap(campaigns, value['campaigns']);
      if (value['cards'] && typeof value['cards'] === 'object') {
        for (const [cardId, rawCard] of Object.entries(value['cards'] as Record<string, unknown>)) {
          const cardCounts = rawCard && typeof rawCard === 'object'
            ? rawCard as Record<string, unknown>
            : {};
          const existing = cards.get(cardId) ?? {
            opens: 0,
            outboundClicks: 0,
            talkingCardOpens: 0,
            talkingCardMessages: 0,
            talkingCardVoiceStarts: 0,
            talkingCardVoiceEnds: 0,
          };
          existing.opens += numeric(cardCounts['card_opens']);
          existing.outboundClicks += numeric(cardCounts['outbound_clicks']);
          existing.talkingCardOpens += numeric(cardCounts['talking_card_opens']);
          existing.talkingCardMessages += numeric(cardCounts['talking_card_messages']);
          existing.talkingCardVoiceStarts += numeric(cardCounts['talking_card_voice_starts']);
          existing.talkingCardVoiceEnds += numeric(cardCounts['talking_card_voice_ends']);
          cards.set(cardId, existing);
        }
      }
      const updatedAt = value['updated_at'];
      if (updatedAt instanceof Timestamp) {
        const iso = updatedAt.toDate().toISOString();
        if (iso > lastUpdatedAt) lastUpdatedAt = iso;
      }
    }

    const totals = [...daily.values()].reduce((total, row) => ({
      views: total.views + row.views,
      uniqueVisitors: total.uniqueVisitors + row.uniqueVisitors,
      engagedVisits: total.engagedVisits + row.engagedVisits,
      cardOpens: total.cardOpens + row.cardOpens,
      outboundClicks: total.outboundClicks + row.outboundClicks,
      shares: total.shares + row.shares,
      customLinkCopies: total.customLinkCopies + row.customLinkCopies,
      talkingCardOpens: total.talkingCardOpens + row.talkingCardOpens,
      talkingCardMessages: total.talkingCardMessages + row.talkingCardMessages,
      talkingCardVoiceStarts: total.talkingCardVoiceStarts + row.talkingCardVoiceStarts,
      talkingCardVoiceEnds: total.talkingCardVoiceEnds + row.talkingCardVoiceEnds,
    }), {
      views: 0,
      uniqueVisitors: 0,
      engagedVisits: 0,
      cardOpens: 0,
      outboundClicks: 0,
      shares: 0,
      customLinkCopies: 0,
      talkingCardOpens: 0,
      talkingCardMessages: 0,
      talkingCardVoiceStarts: 0,
      talkingCardVoiceEnds: 0,
    });
    const boardCards = flattenAnalyticsCards(board['cards'], true);
    const [trafficIdentities, allConversations, tracking] = await Promise.all([trafficVisitorCounts(boardId, dateKeys[0], selectedRange.to, audience, undefined, channel), readAnalyticsActivity(boardId, selectedRange, audience), trackingRef(boardId).get()]);
    const conversations = activityForChannel(allConversations,channel,selectedRange);
    const channels = sharingChannelRows(snapshots.filter(snapshot=>snapshot.exists).map(snapshot=>snapshot.data()!),allConversations,trafficIdentities.channels,selectedRange);
    if(channel !== 'all')for(const [day,row] of daily)row.uniqueVisitors=trafficIdentities.dailyVisitors.get(day)?.size || 0;
    const visitors=trafficIdentities.visitors;
    for(const [day,duplicates] of channel === 'all' ? trafficIdentities.overlapByDay : []){const value=daily.get(day);if(value)value.uniqueVisitors=Math.max(0,value.uniqueVisitors-duplicates);}
    for (const visitor of conversations.audienceVisitors) visitors.add(visitor);
    totals.uniqueVisitors = visitors.size;
    const conversationCounts = new Map<string, number>();
    for (const row of conversations.conversations) { if (row.startedAt.slice(0,10) < dateKeys[0]) continue; const id = row.cardId; conversationCounts.set(id, (conversationCounts.get(id) || 0) + 1); }
    for (const card of boardCards) if (!cards.has(card.id)) cards.set(card.id, { opens: 0, outboundClicks: 0, talkingCardOpens: 0, talkingCardMessages: 0, talkingCardVoiceStarts: 0, talkingCardVoiceEnds: 0 });
    const cardTitles = new Map(boardCards.map((card) => [cleanText(card['id'], 180), cleanText(card['title'], 120)]));

    return {
      board: {
        id: boardId,
        title: cleanText(board['title'], 120) || 'Untitled board',
        customSlug: cleanText(board['custom_slug'], 60),
        visibility: board['visibility'] === 'unlisted' ? 'unlisted' : board['visibility'] === 'public' ? 'public' : 'private',
      },
      canShareReport:isAdmin || board['owner_user_id'] === userId,
      range: { days:selectedRange.days, from: dateKeys[0], to: dateKeys.at(-1)! },
      audience, channel, channels, channelTotalVisitors:new Set([...trafficIdentities.channels.values()].flatMap(ids=>[...ids]).concat([...allConversations.audienceVisitors])).size, channelTrackingStartedAt:tracking.data()?.channel_started_at?.toDate().toISOString() || null,
      activity: {totals:conversations.totals,daily:conversations.daily,pendingVoice:conversations.pendingVoice,unverifiedVoice:conversations.unverifiedVoice,knownParticipants:conversations.knownParticipants.size,verifiedAt:conversations.verifiedAt},
      totals: { ...totals, conversations: conversations.totals.conversations },
      trackingStartedAt: trafficStartedAt(tracking.data(), audience),
      internalTrackingStartedAt: tracking.data()?.internal_started_at?.toDate().toISOString() || null,
      daily: [...daily.values()],
      sources: Object.entries(sources).filter(([,views])=>views>0)
        .map(([source, views]) => ({ source, views }))
        .sort((left, right) => right.views - left.views),
      campaigns: Object.entries(campaigns).filter(([,views])=>views>0)
        .map(([campaign, views]) => ({ campaign, views }))
        .sort((left, right) => right.views - left.views)
        .slice(0, 20),
      cards: [...cards.entries()]
        .map(([cardId, activity]) => ({ cardId, title: cardTitles.get(cardId) || 'Removed card', conversations: conversationCounts.get(cardId) || 0, ...activity }))
        .sort((left, right) =>
          (right.outboundClicks + right.opens + right.talkingCardOpens + right.talkingCardMessages + right.talkingCardVoiceStarts)
          - (left.outboundClicks + left.opens + left.talkingCardOpens + left.talkingCardMessages + left.talkingCardVoiceStarts))
        ,
      lastUpdatedAt,
      definitions: {
        uniqueVisitors: 'Distinct browsers across the selected period, since visitor tracking began. A browser may represent more than one person.',
        engagedVisits: 'Visits with at least ten seconds of attention or a board interaction.',
      },
    };
}
export const getBoardInsights = onCall({ region: 'us-central1', timeoutSeconds: 60, memory: '512MiB', cors: true }, buildBoardInsights);
