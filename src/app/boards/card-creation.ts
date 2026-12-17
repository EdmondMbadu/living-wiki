export type CardCreationKind = 'general' | 'talking' | 'event-talking' | 'alter-ego' | 'interview' | 'intro' | 'contact' | 'qr-code';
export type SpecialCardCreationKind = Exclude<CardCreationKind, 'general' | 'talking' | 'event-talking' | 'alter-ego' | 'interview'>;

export type SpecialCardDraft = {
  kind: SpecialCardCreationKind;
  message: string;
  name: string;
  organization: string;
  email: string;
  phone: string;
  qrValue: string;
  qrLabel: string;
};

export const CARD_CREATION_OPTIONS: ReadonlyArray<{
  kind: CardCreationKind;
  title: string;
  description: string;
  icon: string;
}> = [
  { kind: 'general', title: $localize`General card`, description: $localize`Describe a place, idea, memory, recommendation, or anything else.`, icon: 'sticky_note_2' },
  { kind: 'talking', title: $localize`Talking Card`, description: $localize`Let visitors ask your virtual agent questions by text or voice.`, icon: 'record_voice_over' },
  { kind: 'event-talking', title: $localize`Event Talking Card`, description: $localize`Guide visitors through an event, answer schedule questions, and email personalized itineraries.`, icon: 'event_available' },
  { kind: 'interview', title: 'Interview Talking Card', description: 'Gather answers by text or voice, email personal recaps, and review private findings and full transcripts.', icon: 'assignment' },
  { kind: 'alter-ego', title: 'Alter Ego Talking Card', description: 'Interview visitors in character and create a private portrait card with a front, back and email souvenir.', icon: 'theater_comedy' },
  { kind: 'intro', title: $localize`Intro card`, description: $localize`Welcome visitors and introduce the story in your own words.`, icon: 'waving_hand' },
  { kind: 'contact', title: $localize`Contact card`, description: $localize`Share a name, phone number, email, and optional organization.`, icon: 'contact_mail' },
  { kind: 'qr-code', title: $localize`QR code card`, description: $localize`Add a QR code people can scan.`, icon: 'qr_code_2' },
];

export function emptySpecialCardDraft(kind: SpecialCardCreationKind, defaults: Partial<SpecialCardDraft> = {}): SpecialCardDraft {
  return {
    kind,
    message: '',
    name: '',
    organization: '',
    email: '',
    phone: '',
    qrValue: '',
    qrLabel: '',
    ...defaults,
  };
}

export function specialCardDraftError(draft: SpecialCardDraft): string {
  if (draft.kind === 'intro') {
    return draft.message.replace(/\s+/g, ' ').trim().length >= 12
      ? ''
      : 'Add a short welcome message of at least 12 characters.';
  }
  if (draft.kind === 'contact') {
    if (!draft.name.replace(/\s+/g, ' ').trim()) return 'Add the contact’s name.';
    if (!draft.email.trim() && !draft.phone.trim()) return 'Add an email address or phone number.';
    if (draft.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(draft.email.trim())) return 'Enter a valid email address.';
    return '';
  }
  return draft.qrValue.trim() ? '' : 'Add the link or text for the QR code.';
}

export function isQrCodeCardLike(card: { tags?: readonly string[] | null } | null | undefined): boolean {
  return !!card?.tags?.some((tag) => tag.trim().toLowerCase() === 'qr-code-card');
}

export type CardCue = { label: string; icon: string; tint?: string };

const cues = {
  community: { label: 'Community Summary', icon: 'forum', tint: '#93eac9' },
  interview: { label: $localize`Interview Card`, icon: 'assignment', tint: '#80e9ff' },
  event: { label: $localize`Event`, icon: 'event_available', tint: '#ffcc82' },
  alterEgo: { label: 'Alter Ego', icon: 'theater_comedy', tint: '#ffadd6' },
  talking: { label: $localize`Talking Card`, icon: 'record_voice_over', tint: '#74f1b2' },
  intro: { label: $localize`Intro`, icon: 'waving_hand', tint: '#ffda8c' },
  contact: { label: $localize`Contact`, icon: 'contact_mail', tint: '#9fd8ff' },
  qr: { label: $localize`QR code`, icon: 'qr_code_2', tint: '#fff' },
} satisfies Record<string, CardCue>;

export function specialCardCue(card: {
  conversation?: { atlasId: string; interview?: {mode?: string}; communitySummary?: unknown; alterEgo?: unknown; event?: unknown } | null;
  tags: readonly string[];
}): CardCue | null {
  const voice = card.conversation;
  if (voice?.atlasId) {
    if (voice.communitySummary) return cues.community;
    if (voice.interview) return cues.interview;
    if (voice.alterEgo) return cues.alterEgo;
    if (voice.event) return cues.event;
    return cues.talking;
  }
  if (isQrCodeCardLike(card)) return cues.qr;
  if (card.tags.includes('contact-card') || card.tags.includes('listing-contact')) return cues.contact;
  if (card.tags.includes('story-intro') || card.tags.includes('intro-card')) return cues.intro;
  return null;
}
