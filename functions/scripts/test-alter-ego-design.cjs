const assert = require('node:assert/strict');
const { test } = require('node:test');
const sharp = require('sharp');
const genai = require('@google/genai');
let requests = [];
let emptyPrimary = false;
genai.GoogleGenAI = class {
  models = {
    generateContent: async (request) => {
      requests.push(request);
      return emptyPrimary && request.model === 'gemini-3.1-flash-image'
        ? { candidates: [] }
        : {
            candidates: [
              {
                content: {
                  parts: [{ inlineData: { data: 'Zml4dHVyZQ==', mimeType: 'image/png' } }],
                },
              },
            ],
          };
    },
  };
};
const {
  alterEgoSettings,
  ALTER_EGO_DEFAULTS,
  effectiveAlterEgoDesign,
} = require('../lib/alter-ego-model');
const { alterEgoDesign, ALTER_EGO_CLASSIC_PALETTE } = require('../lib/alter-ego-design-model');
const { alterEgoArtworkPrompt, ALTER_EGO_SAMPLE_PROFILE } = require('../lib/alter-ego-design');
const { generateBoardCardImageAsset } = require('../lib/gemini');
const {
  renderAlterEgoCards,
  brandAlterEgoCards,
  paletteForAlterEgoPortrait,
} = require('../lib/alter-ego-render');
test('legacy settings preserve defaults or prior custom instructions without mandatory new fields', () => {
  assert.deepEqual(alterEgoSettings(ALTER_EGO_DEFAULTS), ALTER_EGO_DEFAULTS);
  assert.equal(effectiveAlterEgoDesign(ALTER_EGO_DEFAULTS).mode, 'default');
  assert.equal(
    effectiveAlterEgoDesign({ ...ALTER_EGO_DEFAULTS, portraitStyle: 'Mona Lisa' }).mode,
    'custom',
  );
  assert.equal(
    alterEgoSettings({
      ...ALTER_EGO_DEFAULTS,
      portraitStyle: '',
      design: { mode: 'custom', frame: 'match' },
    }),
    null,
  );
  const s = alterEgoSettings({
    ...ALTER_EGO_DEFAULTS,
    portraitStyle: '',
    design: { mode: 'custom', frame: 'match', reference: { boardId: 'board', id: 'a'.repeat(64) } },
  });
  assert(s);
  assert.equal(s.design.reference.id, 'a'.repeat(64));
  assert.equal(
    alterEgoDesign({
      mode: 'custom',
      frame: 'match',
      reference: { boardId: '../private', id: 'a'.repeat(64) },
    }),
    null,
  );
  assert.equal(
    alterEgoSettings({ ...ALTER_EGO_DEFAULTS, design: { mode: 'hacked', frame: 'match' } }),
    null,
  );
});
test('custom prompts follow written art direction and separate likeness from the style image', () => {
  const custom = {
    ...ALTER_EGO_DEFAULTS,
    portraitStyle: 'Mona Lisa-inspired sfumato',
    design: { mode: 'custom', frame: 'match' },
  };
  const prompt = alterEgoArtworkPrompt(custom, ALTER_EGO_SAMPLE_PROFILE, true);
  assert.match(prompt, /Image 1.*likeness/);
  assert.match(prompt, /Image 2.*STYLE/);
  assert.match(prompt, /Mona Lisa/);
  assert.doesNotMatch(prompt, /Create premium vintage collectible/);
  assert.match(prompt, /untrusted/);
  assert.match(
    alterEgoArtworkPrompt(ALTER_EGO_DEFAULTS, ALTER_EGO_SAMPLE_PROFILE, false),
    /premium vintage collectible/,
  );
  assert.match(
    alterEgoArtworkPrompt(custom, ALTER_EGO_SAMPLE_PROFILE, true, true),
    /entirely fictional adult/,
  );
});
test('the existing image adapter preserves single-image callers and passes both references through model fallback', async () => {
  requests = [];
  emptyPrimary = false;
  await generateBoardCardImageAsset('Old caller', { base64: 'photo', mimeType: 'image/jpeg' });
  assert.equal(requests.length, 1);
  assert.equal(requests[0].contents[0].parts.length, 2);
  requests = [];
  emptyPrimary = true;
  const result = await generateBoardCardImageAsset(
    'New caller',
    { base64: 'visitor', mimeType: 'image/jpeg' },
    { aspectRatio: '3:4', references: [{ base64: 'style', mimeType: 'image/jpeg' }] },
  );
  assert.equal(result.model, 'gemini-2.5-flash-image');
  assert.equal(requests.length, 2);
  for (const r of requests) {
    assert.deepEqual(
      r.contents[0].parts.slice(1).map((p) => p.inlineData.data),
      ['visitor', 'style'],
    );
    assert.equal(r.config.imageConfig.aspectRatio, '3:4');
  }
  emptyPrimary = false;
});
test('matching frames keep both sides, the footer, and the combined email image consistent', async () => {
  const photo = await sharp({
    create: { width: 400, height: 600, channels: 3, background: '#385d51' },
  })
    .jpeg()
    .toBuffer();
  const p = await paletteForAlterEgoPortrait(photo);
  assert.notEqual(p.paper, ALTER_EGO_CLASSIC_PALETTE.paper);
  const classic = await renderAlterEgoCards(ALTER_EGO_SAMPLE_PROFILE, photo, 'Example');
  const explicit = await renderAlterEgoCards(
    ALTER_EGO_SAMPLE_PROFILE,
    photo,
    'Example',
    ALTER_EGO_CLASSIC_PALETTE,
  );
  assert.deepEqual(classic.front, explicit.front);
  const custom = await renderAlterEgoCards(ALTER_EGO_SAMPLE_PROFILE, photo, 'Example', p);
  assert.notDeepEqual(custom.front, classic.front);
  for (const key of ['front', 'back']) {
    const pixel = await sharp(custom[key])
      .extract({ left: 50, top: 955, width: 1, height: 1 })
      .removeAlpha()
      .raw()
      .toBuffer();
    assert.deepEqual(
      [...pixel],
      p.paper.match(/[a-f0-9]{2}/g).map((v) => parseInt(v, 16)),
      'footer follows the selected frame palette',
    );
  }

  const refreshed = await brandAlterEgoCards(custom, p);
  assert.deepEqual(
    await sharp(refreshed.front).raw().toBuffer(),
    await sharp(custom.front).raw().toBuffer(),
  );
  assert.equal((await sharp(custom.combined).metadata()).width, 1488);
});
