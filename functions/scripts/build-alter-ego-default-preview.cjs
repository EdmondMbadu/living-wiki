// A deterministic layout preview; no AI call and no visitor image is used.
const { mkdir, writeFile } = require('node:fs/promises');
const { renderAlterEgoCards } = require('../lib/alter-ego-render');
const { ALTER_EGO_SAMPLE_PROFILE } = require('../lib/alter-ego-design');
(async () => {
  const placeholder = Buffer.from(
    '<svg xmlns="http://www.w3.org/2000/svg" width="636" height="760"><defs><linearGradient id="b" x2="1" y2="1"><stop stop-color="#d6c7a8"/><stop offset="1" stop-color="#9d9177"/></linearGradient></defs><rect width="636" height="760" fill="url(#b)"/><circle cx="318" cy="285" r="88" fill="#f2eadb" opacity=".8"/><path d="M145 620C145 420 491 420 491 620Z" fill="#f2eadb" opacity=".8"/><text x="318" y="698" text-anchor="middle" font-family="sans-serif" font-size="26" fill="#494231">Your generated portrait</text></svg>',
  );
  const cards = await renderAlterEgoCards(ALTER_EGO_SAMPLE_PROFILE, placeholder, 'Your Alter Ego');
  await mkdir('public/assets/alter-ego', { recursive: true });
  await writeFile('public/assets/alter-ego/default-souvenir.png', cards.combined);
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
