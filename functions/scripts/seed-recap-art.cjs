// Build functions first. Existing illustrations are never overwritten or regenerated.
const { mkdir, access, writeFile } = require('node:fs/promises');
const { join } = require('node:path');
const { execFileSync } = require('node:child_process');
const sharp = require('sharp');
const { recapScenes, recapIllustrationPrompt } = require('../lib/recap-artwork');
const { generateBoardCardImageAsset } = require('../lib/gemini');

const output = join(__dirname, '../../public/assets/recaps/v1');
const args = process.argv.slice(2);
const jobs = Object.entries(recapScenes).flatMap(([theme, scenes]) =>
  scenes.map((scene, i) => ({ name: theme + '-' + String(i + 1).padStart(2, '0'), scene })),
);

async function main() {
  const selected = args.filter((a) => !a.startsWith('--'));
  if (selected.some((name) => !jobs.some((job) => job.name === name))) throw Error('Unknown scene');
  const pending = [];
  for (const job of jobs) {
    if (selected.length && !selected.includes(job.name)) continue;
    const path = join(output, job.name + '.jpg');
    if (
      !(await access(path).then(
        () => true,
        () => false,
      ))
    )
      pending.push({ ...job, path });
  }
  console.log(pending.length, 'missing illustrations');
  if (!args.includes('--generate') || !pending.length) return;
  if (!process.env.GEMINI_API_KEY && args.includes('--project-key')) {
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
  }
  if (!process.env.GEMINI_API_KEY) throw Error('Set GEMINI_API_KEY or pass --project-key');
  await mkdir(output, { recursive: true });
  let failed = 0;
  async function worker() {
    while (pending.length && failed < 3) {
      const { scene, path, name } = pending.shift();
      try {
        const image = await generateBoardCardImageAsset(recapIllustrationPrompt(scene), undefined, {
          aspectRatio: '21:9',
        });
        const bytes = await sharp(Buffer.from(image.base64, 'base64'))
          .resize(1120, 448)
          .jpeg({ quality: 84, mozjpeg: true })
          .toBuffer();
        await writeFile(path, bytes, { flag: 'wx' });
        console.log(name, image.model, bytes.length);
      } catch (e) {
        failed++;
        console.error(name, e.name, 'generation failed');
      }
    }
  }
  await Promise.all(Array.from({ length: 4 }, worker));
  if (failed) process.exitCode = 1;
}
main().catch((e) => {
  console.error(e.name, 'Unable to seed illustrations');
  process.exitCode = 1;
});
