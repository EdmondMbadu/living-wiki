import { gzipSync } from 'node:zlib';
import { readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';

const outputDirectory = join(process.cwd(), 'dist', 'living-atlast', 'browser');
const names = await readdir(outputDirectory);
// Angular can build successfully without PostCSS, leaving the utility
// classes used by sign-in, the account menu and responsive navigation empty.
const shell = await readFile(join(outputDirectory, 'index.csr.html'), 'utf8');
const stylesheet = shell.match(/\bstyles-[\w-]+\.css\b/)?.[0];
if (!stylesheet) throw new Error('The app shell is missing its global stylesheet.');
const css = await readFile(join(outputDirectory, stylesheet), 'utf8');
const required = ['h-5', 'w-5', 'h-9', 'w-9', 'h-full', 'w-full', 'rounded-full', 'hidden', 'md\\:flex'];
const missing = required.filter(name => !css.includes('.' + name + '{'));
if (missing.length) {
  throw new Error('Missing Tailwind rules in ' + stylesheet + ': ' + missing.join(', ') +
    '. Check .postcssrc.json and the source templates before releasing.');
}
const javascriptNames = names.filter((name) => name.endsWith('.js'));
const entries = await Promise.all(
  javascriptNames.map(async (name) => {
    const path = join(outputDirectory, name);
    const bytes = await readFile(path);
    return {
      name,
      path,
      bytes,
      gzipBytes: gzipSync(bytes).byteLength,
      rawBytes: (await stat(path)).size,
    };
  }),
);

const main = entries.find((entry) => entry.name.startsWith('main-'));
const componentBundle = (selector) =>
  entries.find((entry) => entry.bytes.includes(Buffer.from(`selectors:[["${selector}"]]`)));
const boards = componentBundle('app-boards');
const offGrids = componentBundle('app-off-grids');
const offGridEditor = componentBundle('app-off-grid-editor');
const offGridDetail = componentBundle('app-off-grid-detail');
if (!main || !boards) throw new Error('Could not identify the main and boards production bundles.');

const budgets = [
  { label: 'main', entry: main, maxGzipBytes: 450_000 },
  // Localizing previously unmarked Boards copy and dynamic labels adds about 13 KiB gzip.
  // Card deep-link entry points add about 200 bytes after their dialogs are deferred.
  // Validating authored tour coordinates adds less than 0.5 KiB gzip.
  // Keep a narrow ceiling until the remaining large board feature bundle is split.
  { label: 'boards feature', entry: boards, maxGzipBytes: 465_750 },
  ...(offGrids ? [{ label: 'Off Grids', entry: offGrids, maxGzipBytes: 60_000 }] : []),
  ...(offGridDetail ? [{ label: 'Off Grid detail', entry: offGridDetail, maxGzipBytes: 60_000 }] : []),
  ...(offGridEditor
    ? [{ label: 'Off Grid editor', entry: offGridEditor, maxGzipBytes: 60_000 }]
    : []),
];

let failed = false;
for (const budget of budgets) {
  const kib = (budget.entry.gzipBytes / 1024).toFixed(1);
  const maxKib = (budget.maxGzipBytes / 1024).toFixed(1);
  console.log(`${budget.label}: ${budget.entry.name} — ${kib} KiB gzip (budget ${maxKib} KiB)`);
  if (budget.entry.gzipBytes > budget.maxGzipBytes) failed = true;
}
if (failed) {
  throw new Error(
    'A production JavaScript performance budget was exceeded. Split or defer code before shipping.',
  );
}
