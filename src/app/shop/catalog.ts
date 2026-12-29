export const categories = [
  'History', 'Arts & Culture', 'Science', 'Faith', 'Health & Performance',
] as const;

export interface Mug {
  slug: string;
  name: string;
  category: typeof categories[number];
  artwork: string;
  board: string;
  boardId: string;
  cardId: string;
  subject: string;
  narrated?: boolean;
  story: string;
  prompt: string;
}

export const priceInCents = 2995;
const dailyLegends = { board: 'Daily Legends', boardId: 'council-30e3711f1fcf0e10df84ef36' };

// The reverse of each mug encodes this same board and card with lw_channel=mug.
// Keep these stable when changing display copy or the order of the collection.
export const mugs: readonly Mug[] = [
  {
    slug: 'franklins-junto',
    name: 'Franklin’s Junto',
    category: 'History',
    artwork: 'Franklin in a scarlet coat, surrounded by Ada Lovelace, Frederick Douglass and Mark Twain.',
    board: 'Franklin’s Junto',
    boardId: 'aed99255-fdf4-4ccd-a5f5-98dd5847ea01',
    cardId: '78259cd0-9f08-4e2c-b792-d8135d7adc18',
    subject: 'Benjamin Franklin',
    story: 'Pull up a chair at Franklin’s discussion club. Bring a problem from your own neighborhood and ask Ben how he’d get a roomful of people to solve it together.',
    prompt: 'How would you persuade a group of strangers to build a library?',
  },
  {
    slug: 'map-squad-daily',
    name: 'Map Squad Daily',
    category: 'History',
    artwork: 'A gathering of mapmakers around a blue and gold globe, framed by an antique world map.',
    board: 'The Daily Map Squad',
    boardId: 'council-73c659a28d4c3deb664b348a',
    cardId: 'member-1',
    subject: 'Abraham Ortelius',
    story: 'Open an atlas with Abraham Ortelius. Follow a coastline to the edge of the page and discover how mapmakers decided whose account of a distant shore to trust.',
    prompt: 'What did you draw when two sailors disagreed about a coastline?',
  },
  {
    slug: 'daily-leonardo',
    name: 'Daily Leonardo',
    category: 'Science',
    artwork: 'Leonardo in a crimson cap with an open sketchbook and studies of a mechanical wing.',
    ...dailyLegends,
    cardId: 'member-6',
    subject: 'Leonardo da Vinci',
    story: 'Take a moment to look at an ordinary object through an inventor’s eyes. Join Leonardo at his sketchbook and follow a question from the shape of a wing to the possibility of flight.',
    prompt: 'If we watched a bird take flight, what would you sketch first?',
  },
  {
    slug: 'birdsong',
    name: 'Birdsong',
    category: 'Science',
    artwork: 'A cardinal, a golden finch and a bluebird perched among white blossoms and green leaves.',
    board: 'Mill Grove · John James Audubon',
    boardId: 'f8fda11e-e941-440d-bad6-bedcd1955b66',
    cardId: 'ba66272a-5ee6-4487-a207-fe7ebb21a586',
    subject: 'John James Audubon',
    story: 'Listen for the first call outside your window. Join Audubon at Mill Grove to explore the gestures, colors and habits that bring a bird to life on the page.',
    prompt: 'How do you capture the movement of a bird that won’t sit still?',
  },
  {
    slug: 'american-revolution',
    name: 'American Revolution',
    category: 'History',
    artwork: 'George Washington and his officers beneath a billowing early American flag.',
    board: 'Washington’s Great Escape · The 1776 Retreat from Brooklyn',
    boardId: 'cd5cbb35-30f6-41ba-b1be-5073a093ce72',
    cardId: '30c491a8-6dd0-4549-9b92-21410cdeafc9',
    subject: 'George Washington',
    story: 'Return to the Brooklyn waterfront in 1776. Ask Washington about the night his army had to cross the East River without alerting the British.',
    prompt: 'How did you decide it was time to retreat?',
  },
  {
    slug: 'great-inventors',
    name: 'Great Inventors',
    category: 'Science',
    artwork: 'Thomas Edison, Marie Curie and Henry Ford gathered around a glowing light bulb.',
    board: 'Napoleon Hill’s Mastermind · The Power of What If',
    boardId: 'e6c2a544-4372-4f8b-b38d-fa68ad1222bc',
    cardId: 'd18650d4-ed9e-4a5d-a569-bbd8d291000b',
    subject: 'Thomas Edison',
    story: 'Bring a half-finished idea into Edison’s workshop. Explore how inventors choose the next experiment when a promising prototype fails.',
    prompt: 'Which experiment taught you the most by going wrong?',
  },
  {
    slug: 'academie-dauteuil',
    name: 'L’Académie d’Auteuil',
    category: 'Arts & Culture',
    artwork: 'Anne-Catherine Helvétius and her guests in the soft greens and pinks of a Paris garden.',
    board: 'L’Académie d’Auteuil',
    boardId: 'council-ee2c39ba7c5e73049c5dafe9',
    cardId: 'member-1',
    subject: 'Anne-Catherine Helvétius',
    story: 'Spend a morning in an Enlightenment salon. Meet the host who brought philosophers, writers and diplomats to the same table in Auteuil.',
    prompt: 'Who would you seat next to Franklin to start a lively debate?',
  },
  {
    slug: 'morning-marcus',
    name: 'Morning Marcus',
    category: 'Health & Performance',
    artwork: 'A laurel-crowned Marcus Aurelius in a red cloak with the arches of Rome behind him.',
    ...dailyLegends,
    cardId: 'member-4',
    subject: 'Marcus Aurelius',
    story: 'Before the day gets busy, take a quiet moment with Marcus Aurelius. Put one of today’s frustrations to the Roman emperor and explore a Stoic response.',
    prompt: 'How would you prepare for a difficult conversation this morning?',
  },
  {
    slug: 'cup-of-will',
    name: 'Cup of Will',
    category: 'Arts & Culture',
    artwork: 'Shakespeare poised with a quill and manuscript, the Globe Theatre just behind him.',
    ...dailyLegends,
    cardId: 'member-2',
    subject: 'William Shakespeare',
    story: 'Step backstage at the Globe with Shakespeare. Bring him a line you love, a character you can’t forgive or a plot twist you’d like to rewrite.',
    prompt: 'How would you tell the story of Macbeth as a comedy?',
  },
  {
    slug: 'tea-with-jane',
    name: 'Tea with Jane',
    category: 'Arts & Culture',
    artwork: 'Jane Austen with a book and a floral teacup against a sunlit country estate.',
    ...dailyLegends,
    cardId: 'member-7',
    subject: 'Jane Austen',
    story: 'Join Jane Austen over tea to look for the small gestures that give a character away. A dinner invitation or an awkward pause can set a whole novel in motion.',
    prompt: 'How would you write a proposal that makes the reader cringe?',
  },
  {
    slug: 'new-testament-voices',
    name: 'New Testament Voices',
    category: 'Faith',
    artwork: 'Three travelers in rust, blue and ochre robes with a scroll in the streets of Antioch.',
    board: 'Acts Chapter 13 · The First Missionary Journey Begins',
    boardId: 'a01061ee-7221-422d-b6be-724800b334b3',
    cardId: '47ae69df-5b3a-4ee9-ba11-dfcf99567899',
    subject: 'The Church at Antioch',
    narrated: true,
    story: 'Begin in Antioch with a narrated walk through Acts 13. Follow Barnabas and Saul from the gathering of the early church to the start of their journey.',
    prompt: 'What stands out about the people gathered in Antioch?',
  },
  {
    slug: 'sugarwise',
    name: 'SugarWise',
    category: 'Health & Performance',
    artwork: 'A physician holding a red apple, framed by two young listeners and an orchard canopy.',
    board: 'Diabetes 101',
    boardId: '3e275a78-22ce-4d50-81b4-408d0470bf34',
    cardId: '26371197-c7ff-493a-bef7-09a019e433bf',
    subject: 'What is Diabetes?',
    narrated: true,
    story: 'Listen to a short introduction to diabetes. Move through the illustrated board at your own pace to explore glucose, insulin and the vocabulary of blood sugar.',
    prompt: 'How would you explain the role of insulin in your own words?',
  },
];
