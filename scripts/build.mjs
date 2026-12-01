// Production build: type-check is done by `npm run build` (tsc), this bundles src/main.ts with esbuild into dist/.
import { build } from 'esbuild';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');

await rm(dist, { recursive: true, force: true });
await mkdir(join(dist, 'assets'), { recursive: true });

const result = await build({
  entryPoints: [join(root, 'src/main.ts')],
  outfile: join(dist, 'assets/main.js'),
  bundle: true,
  format: 'esm',
  target: 'es2022',
  minify: true,
  sourcemap: true,
  legalComments: 'none',
  logLevel: 'info',
  metafile: true,
});

const html = (await readFile(join(root, 'index.html'), 'utf8')).replace('/src/main.ts', './assets/main.js');
if (!html.includes('./assets/main.js')) throw new Error('index.html does not reference /src/main.ts');
await writeFile(join(dist, 'index.html'), html);

const bytes = Object.values(result.metafile.outputs).reduce((n, o) => n + o.bytes, 0);
console.log(`Built dist/ (${(bytes / 1024).toFixed(0)} KiB incl. sourcemap)`);
