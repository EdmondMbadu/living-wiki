import { HttpsError } from 'firebase-functions/v2/https';
import { inferBoardWizardPromptCount } from './board-wizard-count-policy';
import { transferKey, transferSettings, transferText } from './talking-card-transfer-model';
import studio from './stack-narrator-voices.json';
import library from './stack-library-voices.json';
import type { Character, CouncilPlan, MemberPlan } from './mastermind-builder-types';

export const MAX_PEOPLE = 60;
export const catalog = [
  ...studio,
  ...library.map((v) => ({ ...v, id: 'shared-' + v.providerVoiceId, description: v.style })),
].filter((v, i, all) => all.findIndex((other) => other.providerVoiceId === v.providerVoiceId) === i);
export function requireInput(condition: unknown, message: string): asserts condition {
  if (!condition) throw new HttpsError('invalid-argument', message);
}

// Closed historical sets, checked against the National Archives signers lists.
// https://www.archives.gov/founding-docs/signers-factsheet
export const declaration = [
  'John Adams',
  'Samuel Adams',
  'Josiah Bartlett',
  'Carter Braxton',
  'Charles Carroll of Carrollton',
  'Samuel Chase',
  'Abraham Clark',
  'George Clymer',
  'William Ellery',
  'William Floyd',
  'Benjamin Franklin',
  'Elbridge Gerry',
  'Button Gwinnett',
  'Lyman Hall',
  'John Hancock',
  'Benjamin Harrison V',
  'John Hart',
  'Joseph Hewes',
  'Thomas Heyward Jr.',
  'William Hooper',
  'Stephen Hopkins',
  'Francis Hopkinson',
  'Samuel Huntington',
  'Thomas Jefferson',
  'Francis Lightfoot Lee',
  'Richard Henry Lee',
  'Francis Lewis',
  'Philip Livingston',
  'Thomas Lynch Jr.',
  'Thomas McKean',
  'Arthur Middleton',
  'Lewis Morris',
  'Robert Morris',
  'John Morton',
  'Thomas Nelson Jr.',
  'William Paca',
  'Robert Treat Paine',
  'John Penn',
  'George Read',
  'Caesar Rodney',
  'George Ross',
  'Benjamin Rush',
  'Edward Rutledge',
  'Roger Sherman',
  'James Smith',
  'Richard Stockton',
  'Thomas Stone',
  'George Taylor',
  'Matthew Thornton',
  'George Walton',
  'William Whipple',
  'William Williams',
  'James Wilson',
  'John Witherspoon',
  'Oliver Wolcott',
  'George Wythe',
];
// https://www.archives.gov/founding-docs/founding-fathers
export const constitution = [
  'George Washington',
  'John Langdon',
  'Nicholas Gilman',
  'Nathaniel Gorham',
  'Rufus King',
  'William Samuel Johnson',
  'Roger Sherman',
  'Alexander Hamilton',
  'William Livingston',
  'David Brearley',
  'William Paterson',
  'Jonathan Dayton',
  'Benjamin Franklin',
  'Thomas Mifflin',
  'Robert Morris',
  'George Clymer',
  'Thomas Fitzsimons',
  'Jared Ingersoll',
  'James Wilson',
  'Gouverneur Morris',
  'George Read',
  'Gunning Bedford Jr.',
  'John Dickinson',
  'Richard Bassett',
  'Jacob Broom',
  'James McHenry',
  'Daniel of St. Thomas Jenifer',
  'Daniel Carroll',
  'John Blair Jr.',
  'James Madison',
  'William Blount',
  'Richard Dobbs Spaight',
  'Hugh Williamson',
  'John Rutledge',
  'Charles Cotesworth Pinckney',
  'Charles Pinckney',
  'Pierce Butler',
  'William Few',
  'Abraham Baldwin',
];
const founders = [
  ['Benjamin Franklin', 'Inventor, printer and diplomat', 'warm conversational'],
  ['George Washington', 'Commander and first president', 'grounded authoritative'],
  ['Thomas Jefferson', 'Declaration drafter and statesman', 'reflective measured'],
  ['Alexander Hamilton', 'Treasury secretary and financier', 'energetic expressive'],
  ['John Adams', 'Lawyer and advocate for independence', 'confident direct'],
  ['James Madison', 'Constitutional thinker and legislator', 'calm clear'],
  ['John Jay', 'Diplomat and first chief justice', 'steady deep'],
  ['Samuel Adams', 'Organizer for independence', 'expressive bold'],
  ['Thomas Paine', 'Political writer and pamphleteer', 'passionate British'],
  ['Gouverneur Morris', 'Constitutional stylist and diplomat', 'polished sophisticated'],
  ['John Hancock', 'President of the Second Continental Congress'],
  ['Roger Sherman', 'Architect of the Connecticut Compromise'],
  ['Patrick Henry', 'Orator and advocate for individual liberties'],
  ['George Mason', 'Author of the Virginia Declaration of Rights'],
  ['James Wilson', 'Constitutional delegate and jurist'],
  ['Robert Morris', 'Financier of the Revolution'],
  ['Benjamin Rush', 'Physician and social reformer'],
  ['John Dickinson', 'Political writer and constitutional delegate'],
  ['Richard Henry Lee', 'Sponsor of the independence resolution'],
  ['George Wythe', 'Legal educator and Declaration signer'],
  ['Elbridge Gerry', 'Delegate and advocate for a bill of rights'],
  ['John Witherspoon', 'Educator and Declaration signer'],
  ['Charles Carroll of Carrollton', 'Maryland statesman'],
  ['Henry Knox', 'Artillery commander and secretary of war'],
  ['Nathanael Greene', 'Continental Army general'],
];

export function rosterRequest(prompt: string, scope?: string) {
  const text = prompt.toLowerCase();
  const count =
    Number(
      text.match(
        /\b(\d+)\b(?=\s+(?:of\s+the\s+)?(?:founding|founders|signers|people|members|advisors|characters|cards))/,
      )?.[1],
    ) ||
    inferBoardWizardPromptCount(text) ||
    inferBoardWizardPromptCount('generate ' + text);
  const all = /\b(all|every|complete|entire)\b/.test(text);
  const signing = /sign(?:ed|ers?|atories)\b/.test(text);
  const isFounder = /\b(?:founding\s+fa(?:th|t|d)ers?|american founders|us founders)\b/.test(text);
  const exact =
    scope ||
    (signing && /declaration/.test(text)
      ? 'declaration'
      : signing && /constitution\b/.test(text)
        ? 'constitution'
        : '');
  const isOpen = !exact && isFounder && all;
  if (isOpen) return { choices: true };
  requireInput(
    !count || count <= MAX_PEOPLE,
    'Choose up to 60 people per board. Split a larger group into several boards.',
  );
  const closed = exact === 'declaration' ? declaration : exact === 'constitution' ? constitution : null;
  const size = scope === 'ten' ? 10 : scope === 'broad' ? 25 : count;
  if (
    !closed &&
    !scope &&
    (!isFounder ||
      (size && size > 25) ||
      /\b(?:including|except|without|from|only|women|exclude|named|include|founding fathers of|for my|focus on|focused on|to help|who)\b/.test(
        text,
      ))
  ) {
    return { count, all };
  }
  const names = closed || founders.map((f) => f[0]);
  const n = scope || all ? closed?.length || size || 10 : size || closed?.length || 10;
  requireInput(
    n <= names.length,
    'That set contains only ' + names.length + ' people. Choose the full set or a smaller number.',
  );
  const role =
    closed === declaration ? 'Signer of the Declaration of Independence' : 'Signer of the U.S. Constitution';
  const topic = closed
    ? closed === declaration
      ? 'Declaration Signers'
      : 'Constitution Signers'
    : 'American Founders';
  return {
    preset: {
      title: topic,
      description:
        'Explore the formation of the United States through ' + n + ' distinct historical perspectives.',
      people: names.slice(0, n).map((name) => {
        const known = founders.find((f) => f[0] === name);
        return {
          name,
          role: known?.[1] || role,
          presentation: 'Male',
          style: known?.[2] || 'grounded storytelling',
        };
      }),
    },
  };
}

export function normalizePlan(data: Partial<CouncilPlan>, available: string[]): CouncilPlan {
  const title = transferText(data.title, 110);
  const people = data.people;
  requireInput(
    title && Array.isArray(people) && people.length >= 1 && people.length <= MAX_PEOPLE,
    'Give this board a title and choose between 1 and 60 people.',
  );
  const seen = new Set<string>();
  const reserved = new Map<string, number>();
  const options = catalog.filter((v) => available.includes(v.id));
  for (const person of people) {
    if (person?.manual) {
      requireInput(
        options.some((v) => v.id === person.voiceId),
        'Choose an available voice for ' + transferText(person.name, 80) + '.',
      );
      reserved.set(person.voiceId, (reserved.get(person.voiceId) || 0) + 1);
    }
  }
  const cast = people.map((p): MemberPlan => {
    const name = transferText(p?.name, 90);
    const key = transferKey(name) || name.toLowerCase();
    requireInput(
      name && !seen.has(key),
      'Give each person a distinct name. Check ' + (name || 'the empty row') + '.',
    );
    seen.add(key);
    const role = transferText(p.role, 140);
    const style = transferText(p.style, 100);
    const presentation = transferText(p.presentation, 12);
    const manual = p.manual === true;
    const score = (v: (typeof options)[number]) => {
      const styleText = (v.accent + ' ' + v.style + ' ' + v.description).toLowerCase();
      const matches = style
        .toLowerCase()
        .split(/\W+/)
        .filter((word) => word.length > 3 && styleText.includes(word)).length;
      return (
        (v.presentation.toLowerCase() === presentation.toLowerCase() ? 1000 : 0) -
        (reserved.get(v.id) || 0) * 30 +
        Math.min(12, matches * 4) +
        (v.accent === 'American' ? 2 : 0) +
        (p.voiceId === v.id ? 3 : 0)
      );
    };
    const voiceId = manual
      ? p.voiceId
      : options
          .filter((v) => !/teen|child|kid|cute/i.test(v.id + v.style))
          .sort((a, b) => score(b) - score(a))[0]?.id;
    if (!voiceId)
      throw new HttpsError('unavailable', 'The voice library is temporarily unavailable. Please retry.');
    if (!manual) reserved.set(voiceId, (reserved.get(voiceId) || 0) + 1);
    return { name, role, style, presentation, voiceId, manual };
  });
  const host = Number.isInteger(data.host) && people[data.host!] ? data.host! : -1;
  return {
    title,
    description: transferText(data.description, 500),
    host,
    people: cast,
    mode: data.mode === 'advisory' ? 'advisory' : 'historical',
    art: data.art === 'cinematic' || data.art === 'illustrated' ? data.art : 'classical',
  };
}

export function characterFrom(data: Partial<Character>, sources: string[]): Character {
  const list = (value: unknown, max: number, count: number) =>
    Array.isArray(value)
      ? [...new Set(value.map((v) => transferText(v, max)).filter(Boolean))].slice(0, count)
      : [];
  const bio = transferText(data.bio, 550);
  const soul = typeof data.soul === 'string' ? data.soul.trim().slice(0, 3400) : '';
  const opening = transferText(data.opening, 300);
  const starters = list(data.starters, 150, 3);
  const narration = transferText(data.narration, 850);
  const facts = list(data.facts, 350, 6);
  const { topics, aliases } = transferSettings(data);
  requireInput(
    bio &&
      soul.length >= 60 &&
      opening &&
      starters.length === 3 &&
      narration &&
      facts.length >= 3 &&
      topics.length,
    'Include a biography, a detailed SOUL, a greeting, three different questions, narration, specialties and three or more facts.',
  );
  return { bio, soul, opening, starters, narration, facts, topics, aliases, sources };
}

export function persona(plan: CouncilPlan, i: number, c: Character) {
  const member = plan.people[i];
  return [
    'You portray ' +
      member.name +
      ' (' +
      member.role +
      ') in ' +
      plan.title +
      '. Speak naturally in first person.',
    'You are an AI interpretation. Be transparent about this. Never claim to be the real person or to quote them verbatim without evidence.',
    plan.mode === 'historical'
      ? 'Stay grounded in your era. Distinguish later events and speculation from what you experienced.'
      : 'Apply your distinctive perspective to the visitor’s situation. Ask one useful question and suggest a concrete next step. Label imagined advice as interpretation.',
    c.soul,
    'Topics: ' + c.topics.join(', '),
    'Background:\n' + c.facts.join('\n'),
    'Let the visitor guide the discussion. Keep voice replies concise. Use the actual board transfer tools for introductions.',
  ].join('\n\n');
}
