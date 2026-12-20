import {
  explicitTransfer,
  isTransferRequest,
  needsNameClarification,
  transferKey,
  transferSelection,
  type TalkingCardPeer,
  type TalkingCardTransferProposal,
  type TransferTurn,
} from '../../../functions/src/talking-card-transfer-model';

// Speech recognition can produce "All right. C- please connect me ...".
// Only strip leading fillers, never search free-form document text for a command.
export function reviewRequest(text: string, current = ''): string {
  const request = text
    .trim()
    .replace(
      /^(?:(?:all right|alright|okay|ok|yes|yeah|well|um|uh|so)\b[,.!\s]+|[a-z]{1,2}[-–—]\s*)+/i,
      '',
    );
  return isTransferRequest(request, current) ? request : '';
}

export function requestsConnection(text: string): boolean {
  return /^(?:(?:please|can you|could you|would you|will you|go ahead and) )*(?:transfer|connect|switch|pass) (?:me|us)(?: (?:to|with) (?:him|her|them|that advisor|that guide))?(?: now| please)?(?: why (?:can t|cant|won t) you)?$/.test(
    transferKey(reviewRequest(text)),
  );
}

const surname = (name: string) => {
  const parts = transferKey(name).split(' ');
  const last = parts.at(-1) || '';
  return parts.length > 1 && last.length >= 4 ? last : '';
};

export function namedAdvisor(
  request: string,
  peers: TalkingCardPeer[],
  current: string,
): TalkingCardTransferProposal | null {
  if (!request) return null;
  const exact = explicitTransfer(request, peers, current);
  if (exact) return exact;
  // A mistranscribed given name is tolerable only in the destination slot.
  // A surname in "talk to someone about Tagore" is a topic, not a destination.
  const destination =
    /\b(?:(?:transfer|connect|switch|pass) (?:me|us) (?:to|with)|(?:speak|talk) (?:to|with)|switch to|take me to) ((?:[\p{L}]+ ){0,3}[\p{L}]+)$/u.exec(
      transferKey(request).replace(/(?: transfer me to (?:him|her|them)| please| now)$/, ''),
    )?.[1];
  if (
    !destination ||
    /\b(?:about|regarding|on|and|or|except|not|from|instead|discuss)\b/.test(destination)
  )
    return null;
  if (needsNameClarification(request, current)) return null;
  const last = destination.split(' ').at(-1)!;
  const matches = peers.filter((p) => surname(p.name) === last);
  if (!matches.length || surname(current) === last) return null;
  return {
    kind: matches.length === 1 ? 'explicit' : 'choices',
    peers: matches,
    reason: 'Which advisor would you like to speak with?',
  };
}

/** An advisor can propose a switch. Only the visitor can accept it. */
export function reviewOffer(
  text: string,
  peers: TalkingCardPeer[],
): TalkingCardTransferProposal | null {
  const turn = transferKey(text.replace(/\[[^\]]{1,30}\]/g, ''));
  if (/\b(?:unable|cannot|can t|couldn t|not able|won t|declined)\b/.test(turn)) return null;
  const offer =
    /\b(?:(?:would you like me to|shall i|should i|may i|can i) (?:connect|transfer|switch|introduce|put) you (?:to|with|over to|in touch with|through to)|would you like to (?:speak|talk) (?:to|with)) (.+)$/.exec(
      turn,
    );
  if (!offer) return null;
  // "I suggest speaking with X ... Would you like me to connect you with him?"
  // Only resolve pronouns inside this one offer, never against the whole chat.
  const names = /^(?:him|her|them)\b/.test(offer[1]) ? turn.slice(0, offer.index) : offer[1];
  const selection = transferSelection(names, peers);
  const matches = selection.length
    ? selection
    : peers.filter((p) => {
        const full = transferKey(p.name);
        const last = surname(p.name);
        return (
          !!full &&
          (` ${names} `.includes(` ${full} `) || (!!last && ` ${names} `.startsWith(` ${last} `)))
        );
      });
  if (!matches.length) return null;
  return {
    kind: matches.length === 1 ? 'suggestion' : 'choices',
    peers: matches,
    reason:
      matches.length === 1
        ? `Connect with ${matches[0].name}?`
        : 'Which advisor would you like to speak with?',
  };
}

// A repeated explicit command can recover the visitor's own named request after
// a refusal. Never infer permission from a generic "yes" or the advisor's claim.
export function retryAdvisor(turns: TransferTurn[], peers: TalkingCardPeer[], current: string) {
  // Walk back at most three consecutive failed attempts. Any intervening
  // discussion, changed destination or decline breaks the chain.
  for (let offset = 3; offset <= 7; offset += 2) {
    const previous = turns.at(-offset);
    const response = turns.at(1 - offset);
    if (
      previous?.role !== 'user' ||
      response?.role !== 'agent' ||
      !isTransferResponse(response.text)
    )
      break;
    if (!requestsConnection(previous.text))
      return namedAdvisor(reviewRequest(previous.text, current), peers, current);
  }
  return null;
}

export function isTransferResponse(text: string): boolean {
  return /\b(?:unable|cannot|can t|not able|i will|i ll|let me)\b.{0,60}\b(?:transfer|connect you|that connection|step aside)\b/.test(
    transferKey(text),
  );
}
