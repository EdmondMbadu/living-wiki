const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  catalog,
  rosterRequest,
  characterFrom,
  normalizePlan,
  persona,
  declaration,
  constitution,
} = require('../lib/mastermind-builder-model');
const { boardRecord } = require('../lib/mastermind-board');
const { explicitTransfer } = require('../lib/talking-card-transfer-model');
const { reviewHost } = require('../lib/mastermind-model');
const voices = catalog.map((v) => v.id);
const example = (person) =>
  characterFrom(
    {
      bio: 'AI portrayal of ' + person.name,
      soul:
        'Speak as ' +
        person.name +
        ' in a warm, thoughtful, conversational tone with specific examples from your life.',
      opening: 'What is on your mind?',
      starters: ['Why?', 'When?', 'Who?'],
      narration: 'Welcome to the discussion.',
      topics: ['history', person.role],
      aliases: ['shared alias'],
      facts: ['First fact.', 'Another fact.', 'One more fact.'],
    },
    [],
  );
test('honors the requested scope, asks about ambiguous complete groups and handles dictation', () => {
  for (const prompt of ['generate 10 founding faters', 'ten Founding Fathers', 'make 10 founding fathers']) {
    assert.equal(rosterRequest(prompt).preset.people.length, 10);
  }
  assert.equal(rosterRequest('generate 10 or all the founding faters').choices, true);
  assert.equal(rosterRequest('all founding fathers', 'broad').preset.people.length, 25);
  assert.equal(rosterRequest('all signers of the Declaration').preset.people.length, 56);
  assert.equal(rosterRequest('all signers of the constitution').preset.people.length, 39);
  assert.equal(new Set(declaration).size, 56);
  assert.equal(new Set(constitution).size, 39);
  assert.equal(rosterRequest('generate 6 advisors for my business').count, 6);
  assert.throws(() => rosterRequest('generate 61 people'));
});
test('refuses duplicates and unavailable overrides, preserves manual voice selections', () => {
  const plan = normalizePlan(rosterRequest('10 founding fathers').preset, voices);
  assert.equal(new Set(plan.people.map((p) => p.voiceId)).size, 10);
  plan.people[0].manual = true;
  plan.people[0].voiceId = voices[4];
  assert.equal(normalizePlan(plan, voices).people[0].voiceId, voices[4]);
  assert.throws(() =>
    normalizePlan(
      plan,
      voices.filter((id) => id !== voices[4]),
    ),
  );
  plan.people[2].name = ' BENJAMÍN Franklin. ';
  assert.throws(() => normalizePlan(plan, voices));
});
for (const size of [3, 10, 39, 56])
  test(
    'validates all ' + size * (size - 1) + ' directed voice transfers on a ' + size + ' member board',
    () => {
      const raw = rosterRequest(
        size + ' founding fathers',
        size === 56 ? 'declaration' : size === 39 ? 'constitution' : '',
      ).preset;
      const plan = normalizePlan({ ...raw, host: 1 }, voices);
      const view = {
        plan,
        id: 'council-0123456789abcd0123456789',
        rows: plan.people.map((_, i) => ({ image: 'https://example.org/' + i })),
      };
      const materials = plan.people.map((p) => ({ character: example(p) }));
      const board = boardRecord(view, 'owner', {}, materials, 'owner');
      assert.equal(board.cards.length, size);
      assert.equal(board.visibility, 'private');
      assert.equal(reviewHost(board.mastermind, board.cards).name, plan.people[1].name);
      assert.ok(
        board.cards.every(
          (c, i) => !c.conversation.transfer.aliases.length && c.narratorVoiceId === plan.people[i].voiceId,
        ),
      );
      assert.ok(persona(plan, 0, materials[0].character).includes(plan.people[0].name));
      assert.ok(!JSON.stringify(board).includes('conversational tone with specific examples'));
      const peers = board.cards.map((c) => ({
        name: c.title,
        kind: 'talking',
        cardId: c.id,
        atlasId: c.conversation.atlasId,
        role: c.subtitle,
        ...c.conversation.transfer,
      }));
      const failures = [];
      for (const from of peers) {
        const others = peers.filter((p) => p !== from);
        for (const to of others) {
          const choice = explicitTransfer('Please connect me with ' + to.name, others, from.name);
          if (choice?.kind !== 'explicit' || choice.peers[0].cardId !== to.cardId)
            failures.push(from.name + ' → ' + to.name);
        }
      }
      assert.equal(failures.length, 0, 'Misrouted: ' + failures.slice(0, 8).join(', '));
    },
  );
