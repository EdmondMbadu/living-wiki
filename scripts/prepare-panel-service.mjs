import { build } from 'esbuild';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';

// Stage only the server dependency tree. No credentials, local environment
// files, browser assets or Firebase deployment hooks belong in the image.
const directory = resolve('tmp/panel-service');
await mkdir(directory, { recursive: true });
const result = await build({
  entryPoints: ['functions/lib/panel-server.js'],
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  bundle: true,
  packages: 'external',
  metafile: true,
  outfile: directory + '/panel.cjs',
});
const dependencies = {};
const lock = JSON.parse(await readFile('functions/package-lock.json', 'utf8'));
for (const output of Object.values(result.metafile.outputs))
  for (const item of output.imports) {
    if (!item.external || item.path.startsWith('node:')) continue;
    const name = item.path
      .split('/')
      .slice(0, item.path.startsWith('@') ? 2 : 1)
      .join('/');
    if (!lock.packages['node_modules/' + name]) throw Error('Unexpected import ' + name);
    dependencies[name] = lock.packages['node_modules/' + name].version;
  }
await writeFile(
  directory + '/package.json',
  JSON.stringify(
    {
      name: 'livingwiki-panel',
      private: true,
      engines: { node: '22' },
      scripts: { start: 'node panel.cjs' },
      dependencies,
    },
    null,
    2,
  ),
);
await writeFile(
  directory + '/Dockerfile',
  [
    'FROM node:22-bookworm-slim',
    'WORKDIR /app',
    'COPY package.json ./',
    'RUN npm install --ignore-scripts --omit=dev --no-audit --no-fund',
    'COPY panel.cjs ./',
    'USER node',
    'CMD ["node","panel.cjs"]',
    '',
  ].join('\n'),
);
await writeFile(directory + '/.gcloudignore', '*\n!Dockerfile\n!package.json\n!panel.cjs\n');
console.log('Panel service staged at ' + directory);
