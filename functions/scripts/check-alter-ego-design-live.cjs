// Explicit provider smoke test with a fictional adult, never a visitor photo or email.
const { execFileSync } = require('node:child_process');
const { mkdir, writeFile, readFile } = require('node:fs/promises');
const sharp = require('sharp');
if (!process.argv.includes('--live'))
  throw Error('Pass --live to run two Nano Banana generations.');
process.env.GEMINI_API_KEY = execFileSync(
  'gcloud',
  [
    'secrets',
    'versions',
    'access',
    'latest',
    '--secret=GEMINI_API_KEY',
    '--project=living-atlas-7622a',
  ],
  { encoding: 'utf8' },
).trim();
const { generateAlterEgoArtwork, ALTER_EGO_SAMPLE_PROFILE } = require('../lib/alter-ego-design');
const { ALTER_EGO_DEFAULTS } = require('../lib/alter-ego-model');
const { renderAlterEgoCards } = require('../lib/alter-ego-render');
(async () => {
  await mkdir('tmp/alter-ego-design-check', { recursive: true });
  const text = {
    ...ALTER_EGO_DEFAULTS,
    title: 'A Renaissance alter ego',
    world: 'A fictional Renaissance studio in Florence.',
    portraitStyle:
      'Mona Lisa-inspired Renaissance oil painting, subtle sfumato, muted olive and warm earth tones, period clothing, a distant landscape. One fictional adult with a calm expression.',
    design: { mode: 'custom', frame: 'match' },
  };
  const a = await generateAlterEgoArtwork(text, ALTER_EGO_SAMPLE_PROFILE);
  const first = await renderAlterEgoCards(
    ALTER_EGO_SAMPLE_PROFILE,
    a.portrait,
    text.title,
    a.palette,
  );
  await writeFile('tmp/alter-ego-design-check/text-style.png', first.combined);
  const original = await sharp(a.portrait).jpeg().toBuffer();
  const reference = await sharp(await readFile('public/assets/alter-ego/default-souvenir.png'))
    .jpeg()
    .toBuffer();
  const secondSettings = {
    ...text,
    portraitStyle:
      'Borrow the reference’s warm collectible palette and rich painted finish. Preserve the person from Image 1.',
    design: { mode: 'custom', frame: 'match' },
  };
  const b = await generateAlterEgoArtwork(
    secondSettings,
    ALTER_EGO_SAMPLE_PROFILE,
    original,
    reference,
  );
  const second = await renderAlterEgoCards(
    ALTER_EGO_SAMPLE_PROFILE,
    b.portrait,
    'Reference-guided example',
    b.palette,
  );
  await writeFile('tmp/alter-ego-design-check/reference-style.png', second.combined);
  console.log(
    JSON.stringify({
      textStyle: { model: a.model, bytes: first.combined.length },
      twoImageStyle: { model: b.model, bytes: second.combined.length },
      visitorPhotosUsed: false,
      emailsSent: false,
    }),
  );
})().catch((error) => {
  console.error('Live design check failed:', error?.status || error?.code || 'provider error');
  process.exitCode = 1;
});
