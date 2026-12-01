import { createHash } from 'node:crypto';
import { Timestamp } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { db } from './firebase';
import { isLinkReadableVisibility } from './board-visibility';
import { isActiveTeamMember } from './teams';
import { recordedChannel, sharingChannel, type ChannelAttribution, type RecordedChannel } from './sharing-channel-model';
type Data = Record<string, any>;
const idPattern = /^[A-Za-z0-9_-]{1,180}$/;
const clientPattern = /^[A-Za-z0-9_-]{12,100}$/;
const settings = (boardId: string) => db.collection('board_channel_settings').doc(boardId);
function cardExists(cards: unknown, id: string, internal = false, depth = 0): boolean {
    return depth < 10 && Array.isArray(cards) && cards.some(card => card && typeof card === 'object'
        && (internal || !(card.authorOnly || Array.isArray(card.tags) && card.tags.includes('author-only') || card.visibility === 'author-only'))
        && (card.id === id || cardExists(card.relatedCards, id, internal, depth + 1)));
}
export const manageSharingChannels = onCall({ region: 'us-central1', cors: true, timeoutSeconds: 15 }, async (request) => {
    const boardId = String(request.data?.boardId || '');
    if (!idPattern.test(boardId))
        throw new HttpsError('invalid-argument', 'Choose a valid board.');
    const board = (await db.collection('boards').doc(boardId).get()).data();
    if (!board)
        throw new HttpsError('not-found', 'This board is no longer available.');
    const uid = request.auth?.uid;
    const admin = uid && (await db.collection('users').doc(uid).get()).data()?.role === 'admin';
    const canManage = !!uid && (board.owner_user_id === uid || !!admin
        || !!board.team_id && await isActiveTeamMember(board.team_id, uid));
    if (!isLinkReadableVisibility(board.visibility) && !canManage)
        throw new HttpsError('permission-denied', 'This board is not available.');
    if (request.data?.action === 'set-default') {
        if (!canManage)
            throw new HttpsError('permission-denied', 'Only board managers can change sharing defaults.');
        const cardId = String(request.data?.cardId || '');
        const channel = request.data?.channel === null ? null : sharingChannel(request.data?.channel);
        if (!idPattern.test(cardId) || !cardExists(board.cards, cardId, true) || channel === null && request.data?.channel !== null)
            throw new HttpsError('invalid-argument', 'Choose a card and a valid sharing channel.');
        await settings(boardId).set({ defaults: { [cardId]: channel }, updated_at: Timestamp.now() }, { merge: true });
    }
    else if (request.data?.action !== 'get')
        throw new HttpsError('invalid-argument', 'Choose a valid sharing action.');
    const value = (await settings(boardId).get()).data();
    return { canManage, defaults: Object.fromEntries(Object.entries(value?.defaults || {})
            .filter(([id, channel]) => sharingChannel(channel) && cardExists(board.cards, id, canManage))) };
});
export type ResolvedChannel = {
    sharingChannel: RecordedChannel;
    channelAttribution: ChannelAttribution;
};
/** Freeze attribution once per visit, shared by traffic and asynchronous conversations. */
export async function resolveSharingChannel(boardId: string, board: Data, data: Data, visitorId: string, internal = false): Promise<ResolvedChannel> {
    const unknown: ResolvedChannel = { sharingChannel: 'unknown', channelAttribution: 'unknown' };
    if (!clientPattern.test(visitorId) || !clientPattern.test(String(data.channelVisitId || '')))
        return unknown;
    const id = createHash('sha256').update(`${boardId}:${visitorId}:${data.channelVisitId}`).digest('hex');
    const ref = db.collection('board_channel_visits').doc(id);
    const previous = (await ref.get()).data();
    if (previous)
        return { sharingChannel: recordedChannel(previous.sharingChannel), channelAttribution: previous.channelAttribution || 'unknown' };
    const explicit = sharingChannel(data.sharingChannel);
    const entry = String(data.channelEntryCardId || '');
    const fallback = !explicit && cardExists(board.cards, entry, internal)
        ? sharingChannel((await settings(boardId).get()).data()?.defaults?.[entry]) : null;
    const resolved: ResolvedChannel = explicit ? { sharingChannel: explicit, channelAttribution: 'link' }
        : fallback ? { sharingChannel: fallback, channelAttribution: 'card-default' } : unknown;
    return db.runTransaction(async (tx) => {
        const coverage = db.collection('board_tracking').doc(boardId);
        const [snapshot, tracking] = await Promise.all([tx.get(ref), tx.get(coverage)]);
        if (snapshot.exists)
            return { sharingChannel: recordedChannel(snapshot.data()?.sharingChannel),
                channelAttribution: snapshot.data()?.channelAttribution || 'unknown' } as ResolvedChannel;
        const now = Timestamp.now();
        if (!tracking.data()?.channel_started_at)
            tx.set(coverage, { channel_started_at: now }, { merge: true });
        tx.create(ref, { ...resolved, board_id: boardId, created_at: now, expires_at: Timestamp.fromMillis(now.toMillis() + 91 * 86400000) });
        return resolved;
    });
}
