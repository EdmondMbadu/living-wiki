import type { DocumentData } from 'firebase-admin/firestore';
import { db } from './firebase';
import { isLinkReadableVisibility } from './board-visibility';
import { panelSeats, validPanelId } from './panel-model';
import { safeRecapHttpsUrl } from './real-estate-talking-card-recap';
import { transferText } from './talking-card-transfer-model';
import { followUpText } from './recap-takeaway';
import type { FollowUpSuggestion } from './follow-up-content';

type Advisor = { cardId: string; name: string; image: string | null; detail: string };
export type FollowUpDirectory = { advisors: Advisor[]; panel: boolean };
export type TalkingCardFollowUp = {
  boardTitle: string;
  direct: boolean;
  topic: string;
  note: string;
  advisors: (Omit<Advisor, 'detail'> & { reason: string })[];
  panel: boolean;
};

export function followUpEnabled(boardId: string, conversation: Record<string, unknown> | null) {
  const selection = process.env.TALKING_CARD_FOLLOWUP_BOARDS?.trim();
  return (
    !!conversation &&
    !conversation.event &&
    !conversation.alterEgo &&
    !conversation.interview &&
    !conversation.communitySummary &&
    !conversation.souvenir &&
    conversation.enabled !== false &&
    (!selection ||
      selection === '*' ||
      (selection !== 'off' && selection.split(',').some((s) => s.trim() === boardId)))
  );
}

// Only top-level cards have direct Live links. Reuse the panel's visibility,
// specialist, transfer opt-out and duplicate checks before reading any avatars.
export async function followUpDirectory(
  board: DocumentData,
  cardId: string,
  atlasId: string,
  guideName: string,
  topic: string,
): Promise<FollowUpDirectory> {
  const empty = { advisors: [], panel: false };
  if (
    !isLinkReadableVisibility(board.visibility) ||
    !board.owner_user_id ||
    !Array.isArray(board.cards) ||
    board.deleted ||
    board.archived ||
    board.teamDraft ||
    board.team_draft
  )
    return empty;
  const top = board.cards
    .filter((c) => c && validPanelId(c.id))
    .map((c) => ({ ...c, relatedCards: [] }));
  const seats = panelSeats(top);
  if (!seats.some((s) => s.cardId === cardId && s.atlasId === atlasId)) return empty;
  const words = [...new Set(topic.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? [])].slice(0, 100);
  const candidates = seats
    .filter((s) => s.atlasId !== atlasId && s.cardId !== cardId)
    .map((seat) => {
      const terms = [seat.role, ...seat.topics, seat.recommendFor, seat.name]
        .join(' ')
        .toLowerCase();
      return { seat, score: words.filter((w) => terms.includes(w)).length };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 24)
    .map((s) => s.seat);
  if (!candidates.length) return empty;
  const team = !!(board.teamId || board.team_id);
  const canPanel =
    !team && panelSeats(board.cards).length <= 100 && process.env.PANEL_VISITORS !== 'false';
  const [snapshots, policy] = await Promise.all([
    db.getAll(...candidates.map((s) => db.doc('atlases/' + s.atlasId)), {
      fieldMask: [
        'user_id',
        'is_public',
        'deleted',
        'disabled',
        'team_id',
        'teamId',
        'chat_guide.name',
        'chat_guide.image_url',
        'chat_guide.label',
        'logo_url',
        'name',
        'landing_summary',
        'description',
      ],
    }),
    canPanel
      ? db
          .doc('panel_settings/rollout')
          .get()
          .catch(() => null)
      : null,
  ]);
  const names = new Set([guideName.trim().toLowerCase()]);
  const advisors = candidates.flatMap((seat, i): Advisor[] => {
    const atlas = snapshots[i].data();
    if (
      !atlas ||
      !atlas.user_id ||
      atlas.deleted ||
      atlas.disabled ||
      atlas.team_id ||
      atlas.teamId ||
      (atlas.is_public !== true && (team || atlas.user_id !== board.owner_user_id))
    )
      return [];
    const name = transferText(atlas.chat_guide?.name || seat.name || atlas.name, 100);
    if (!name || names.has(name.toLowerCase())) return [];
    names.add(name.toLowerCase());
    return [
      {
        cardId: seat.cardId,
        name,
        image:
          safeRecapHttpsUrl(atlas.chat_guide?.image_url) ??
          safeRecapHttpsUrl(seat.image) ??
          safeRecapHttpsUrl(atlas.logo_url),
        detail: transferText(
          [
            seat.role || atlas.chat_guide?.label,
            ...seat.topics,
            seat.recommendFor || atlas.landing_summary || atlas.description,
          ]
            .filter(Boolean)
            .join(' · '),
          260,
        ),
      },
    ];
  });
  return {
    advisors,
    panel:
      !!advisors.length &&
      !!policy &&
      policy.get('enabled') !== false &&
      policy.get('visitors') !== false,
  };
}

// The model is allowed to select positions and explain its choices. It cannot
// supply an identity, a photo, a destination, or a panel entitlement.
export function selectedAdvisors(directory: FollowUpDirectory, suggestions?: FollowUpSuggestion[]) {
  const selected: TalkingCardFollowUp['advisors'] = [];
  for (const suggestion of suggestions || []) {
    const advisor = directory.advisors[suggestion.position - 1];
    const reason = followUpText(suggestion.reason, 180);
    if (
      !advisor ||
      !reason ||
      selected.some((s) => s.cardId === advisor.cardId || s.reason === reason)
    )
      continue;
    selected.push({ cardId: advisor.cardId, name: advisor.name, image: advisor.image, reason });
    if (selected.length === 3) break;
  }
  return selected;
}
