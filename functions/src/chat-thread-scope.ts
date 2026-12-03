/** A board placement and the general avatar chat never reuse each other's history. */
export function chatThreadMatchesBoard(
  thread: { board_id?: string; card_id?: string },
  context?: { boardId: string; cardId: string },
): boolean {
  return context
    ? thread.board_id === context.boardId && thread.card_id === context.cardId
    : !thread.board_id;
}
