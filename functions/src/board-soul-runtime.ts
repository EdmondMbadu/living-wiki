import { db } from './firebase';
import { isLinkReadableVisibility } from './board-visibility';
import { boardSoulInstruction, boardSoulCards, soulId } from './board-soul-model';

type Data = FirebaseFirestore.DocumentData;
export const soulRef = (id: string) => db.collection('board_souls').doc(id);
export const personalBoard = (b?: Data) =>
  !!b?.owner_user_id &&
  !b.team_id &&
  !b.teamId &&
  !b.teamDraft &&
  !b.team_draft &&
  !b.deleted &&
  !b.archived;
// Builder publication writes both documents in one commit. Use its commit
// timestamp until the first edit can record the board's exact createTime.
export function belongsToBoard(
  doc: FirebaseFirestore.DocumentSnapshot,
  board: FirebaseFirestore.DocumentSnapshot,
) {
  return (
    doc.exists &&
    board.exists &&
    personalBoard(board.data()) &&
    doc.get('owner') === board.get('owner_user_id') &&
    (doc.get('created') ?? doc.updateTime)?.isEqual(board.createTime) === true
  );
}

function active(
  board: FirebaseFirestore.DocumentSnapshot,
  doc: FirebaseFirestore.DocumentSnapshot,
) {
  return belongsToBoard(doc, board) && doc.get('current.enabled') === true
    ? boardSoulInstruction(doc.get('current.text'))
    : '';
}

// Optional guidance must never delay a transfer indefinitely or block a call.
// Only the guidance can be skipped. Existing access checks still run separately.
async function optional(read: () => Promise<string>, fallback = () => '') {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      read(),
      new Promise<string>((resolve) => {
        timer = setTimeout(() => resolve(fallback()), 650);
      }),
    ]);
  } catch {
    return fallback();
  } finally {
    clearTimeout(timer);
  }
}
export function sessionSoul(board: FirebaseFirestore.DocumentSnapshot) {
  if (!personalBoard(board.data())) return Promise.resolve('');
  return optional(async () => active(board, await soulRef(board.id).get()));
}

export function placementSoul(data: Data | undefined, uid: string | undefined, atlasId: unknown,
  extra?: (opening: unknown) => Promise<string>) {
  const { boardId, cardId } = data || {};
  if (!soulId(boardId) || !soulId(cardId) || !soulId(atlasId)) return Promise.resolve('');
  let instruction = '';
  return optional(async () => {
    const [board, record] = await db.getAll(
      db.collection('boards').doc(boardId),
      soulRef(boardId),
      {
        fieldMask: [
          'owner_user_id',
          'visibility',
          'team_id',
          'teamId',
          'teamDraft',
          'team_draft',
          'deleted',
          'archived',
          'cards',
          'owner',
          'created',
          'current',
        ],
      },
    );
    const b = board.data();
    if (
      !b ||
      (b.owner_user_id !== uid && !isLinkReadableVisibility(b.visibility))
    )
      return '';
    const card = boardSoulCards(b.cards).find(c => c.id === cardId && c.conversation.atlasId === atlasId);
    if (!card) return '';
    instruction = record.exists ? active(board, record) : '';
    if (!extra || !card.conversation.liveOpening || b.deleted || b.archived || b.teamDraft || b.team_draft)
      return instruction;
    return [instruction, await extra(card.conversation.liveOpening)].filter(Boolean).join('\n');
  }, () => instruction);
}
