/** Public, shareable fields only. Never put delivery context or board links here. */
export const takeawayIcons = ['target', 'people', 'mountain', 'flask', 'book', 'compass'] as const;
export type TakeawayIcon = (typeof takeawayIcons)[number];
export type RecapTakeaway = {
  title: string;
  items: { label: string; text: string; icon: TakeawayIcon }[];
  example?: { label: string; text: string };
  next: string;
};

// Discard incomplete and unsafe optional sections instead of cutting off prose.
export function followUpText(value: unknown, limit: number): string {
  if (typeof value !== 'string') return '';
  const text = value.replace(/\s+/gu, ' ').trim();
  return text.length <= limit &&
    !/[<>@\u0000-\u001f\u202a-\u202e\u2066-\u2069]|(?:https?:|www\.|mailto:|tel:|\/boards\/|#resume=)|(?:\d[ ()+.-]*){8}/iu.test(
      text,
    )
    ? text
    : '';
}

export function readTakeaway(value: unknown): RecapTakeaway | undefined {
  if (!value || typeof value !== 'object') return;
  const data = value as Partial<RecapTakeaway>;
  const title = followUpText(data.title, 120);
  const next = followUpText(data.next, 360);
  if (
    !title ||
    !next ||
    !Array.isArray(data.items) ||
    data.items.length < 2 ||
    data.items.length > 4
  )
    return;
  const items: RecapTakeaway['items'] = [];
  for (const item of data.items) {
    const label = followUpText(item?.label, 52);
    const text = followUpText(item?.text, 220);
    if (
      !label ||
      !text ||
      items.some((i) => i.label.toLowerCase() === label.toLowerCase() || i.text === text)
    )
      return;
    const icon = takeawayIcons.includes(item.icon) ? item.icon : 'compass';
    items.push({ label, text, icon });
  }
  const label = followUpText(data.example?.label, 90);
  const text = followUpText(data.example?.text, 450);
  return { title, items, ...(label && text ? { example: { label, text } } : {}), next };
}

export function localizeTakeaway(value: RecapTakeaway, copy: (s: string) => string) {
  return readTakeaway({
    title: copy(value.title),
    items: value.items.map(({ label, text, icon }) => ({
      label: copy(label),
      text: copy(text),
      icon,
    })),
    ...(value.example && {
      example: { label: copy(value.example.label), text: copy(value.example.text) },
    }),
    next: copy(value.next),
  });
}

export function takeawayText(value: RecapTakeaway, nextLabel: string) {
  return [
    value.title,
    ...value.items.map((item, i) => i + 1 + '. ' + item.label + '\n' + item.text),
    ...(value.example ? [value.example.label + '\n' + value.example.text] : []),
    nextLabel + '\n' + value.next,
  ].join('\n\n');
}
