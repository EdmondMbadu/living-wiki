export type BoardsRootCanonicalizationContext = {
  isBrowser: boolean;
  isFriendsPage: boolean;
  isSongsPage: boolean;
  isTripsPage: boolean;
  boardId: string | null;
  ownerKey: string | null;
  userId: string | null;
  createQuery: string | null;
  wizardOpen: boolean;
};

// Both the route guard and the gallery redirect must preserve creator links.
export function isBoardCreatorLink(create: string | null): boolean {
  return ['gems', 'choose', 'real-estate', 'rental', 'mastermind'].includes(create ?? '');
}

export function privateMastermindId(id: string | null): string | null {
  return id && /^council-[a-f0-9]{24}$/.test(id) ? id : null;
}

export function shouldCanonicalizeBoardsRootRoute(
  context: BoardsRootCanonicalizationContext,
): boolean {
  return context.isBrowser
    && !context.isFriendsPage
    && !context.isSongsPage
    && !context.isTripsPage
    && !context.boardId
    && context.ownerKey === null
    && !!context.userId
    && !context.wizardOpen
    && !isBoardCreatorLink(context.createQuery);
}
