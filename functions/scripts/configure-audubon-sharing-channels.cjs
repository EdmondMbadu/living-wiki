/* Run after deploying sharing-channel functions/rules:
 * node functions/scripts/configure-audubon-sharing-channels.cjs --project=living-atlas-7622a
 * Add --apply to save the defaults. Omitting it is a read-only preview.
 * Requires Firebase Admin credentials for the explicitly selected project.
 */
const boardId = 'f8fda11e-e941-440d-bad6-bedcd1955b66';
const ownerId = 'NK90KJ8mxlVC3VJyiXInxYIhsqt1';
const atlasId = 'ZW8LOOOOJKjXxHnPtLtC';
const assignments = {
    'dc09b216-5831-431a-9dd1-5a05c7df4c51': 'flyer',
    'ba66272a-5ee6-4487-a207-fe7ebb21a586': 'mug',
    'b53b93e4-86fa-48c6-bb62-0eb2eac4b8e7': 'online',
    'ddfa44c1-8d95-4161-bd02-1c5f3b96c2e3': 'postcard',
};
function validateAudubonBoard(board) {
    if (!board || board.owner_user_id !== ownerId || board.custom_slug !== 'mill-grove-john-james-audubon')
        throw Error('The expected Audubon board or owner changed; review before applying.');
    for (const id of Object.keys(assignments)) {
        const card = board.cards?.find(card => card.id === id);
        if (!card || card.authorOnly || card.tags?.includes('author-only') || card.visibility==='author-only' || card.conversation?.atlasId !== atlasId)
            throw Error(`Audubon card ${id} changed or is no longer shareable; review before applying.`);
    }
    if (!['public', 'unlisted'].includes(board.visibility))
        throw Error('The Audubon board is no longer link-readable.');
    return assignments;
}
async function main() {
    const projectId = process.argv.find(value => value.startsWith('--project='))?.slice('--project='.length);
    if (!projectId || !/^[a-z0-9-]+$/.test(projectId))
        throw Error('Pass --project=PROJECT_ID explicitly.');
    const { initializeApp, deleteApp } = require('firebase-admin/app');
    const { getFirestore, Timestamp } = require('firebase-admin/firestore');
    const app = initializeApp({ projectId });
    try {
        const db = getFirestore(app), apply = process.argv.includes('--apply');
        const result = await db.runTransaction(async (tx) => {
            const ref = db.collection('boards').doc(boardId), snapshot = await tx.get(ref);
            const defaults = validateAudubonBoard(snapshot.data());
            const settings = db.collection('board_channel_settings').doc(boardId);
            const previous = (await tx.get(settings)).data()?.defaults || {};
            const changes = Object.fromEntries(Object.entries(defaults).filter(([id, channel]) => previous[id] !== channel));
            if (apply && Object.keys(changes).length)
                tx.set(settings, { defaults: changes, updated_at: Timestamp.now() }, { merge: true });
            return { projectId, boardId, apply, changes };
        });
        console.log(JSON.stringify(result, null, 2));
    }
    finally {
        await deleteApp(app);
    }
}
module.exports = { validateAudubonBoard, assignments, boardId, ownerId, atlasId };
if (require.main === module)
    main().catch(error => { console.error(error.message); process.exitCode = 1; });
