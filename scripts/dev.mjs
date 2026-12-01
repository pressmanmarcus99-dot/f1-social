// Dev server: bundles src/main.ts with esbuild on every request (so a browser refresh picks up edits)
// and serves index.html. `npm start` runs this on port 8083. `node scripts/dev.mjs --dist` serves dist/ instead.
import { build } from 'esbuild';
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { dirname, extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { attachRelay } from './relay.mjs';
import { attachWorld } from './world.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.env.PORT ?? 8083);
const host = process.env.HOST ?? '0.0.0.0';
const serveDist = process.argv.includes('--dist');

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.map': 'application/json',
  '.css': 'text/css',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

async function bundle() {
  const out = await build({
    entryPoints: [join(root, 'src/main.ts')],
    bundle: true,
    format: 'esm',
    target: 'es2022',
    sourcemap: 'inline',
    write: false,
    outfile: 'main.js',
    logLevel: 'silent',
  });
  return out.outputFiles[0].text;
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const path = url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname);
    if (serveDist) {
      const file = normalize(join(root, 'dist', path));
      if (!file.startsWith(join(root, 'dist'))) throw Object.assign(new Error('forbidden'), { code: 'EACCES' });
      const body = await readFile(file);
      res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-store' });
      res.end(body);
      return;
    }
    if (path === '/index.html') {
      res.writeHead(200, { 'Content-Type': TYPES['.html'], 'Cache-Control': 'no-store' });
      res.end(await readFile(join(root, 'index.html')));
    } else if (path === '/src/main.ts') {
      res.writeHead(200, { 'Content-Type': TYPES['.js'], 'Cache-Control': 'no-store' });
      res.end(await bundle());
    } else {
      const file = normalize(join(root, 'public', path));
      if (!file.startsWith(join(root, 'public'))) throw Object.assign(new Error('forbidden'), { code: 'EACCES' });
      await stat(file);
      res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream' });
      res.end(await readFile(file));
    }
  } catch (err) {
    const missing = err && (err.code === 'ENOENT' || err.code === 'EACCES');
    res.writeHead(missing ? 404 : 500, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(missing ? 'Not found' : 'Build error:\n' + (err && err.message ? err.message : String(err)));
    if (!missing) console.error(err);
  }
});

attachRelay(server); // multiplayer rooms at ws://host:port/ws
await attachWorld(server); // shared world (race channels, betting, social) at ws://host:port/world
server.on('upgrade', (req, socket) => {
  const p = new URL(req.url ?? '/', 'http://localhost').pathname;
  if (p !== '/ws' && p !== '/world') socket.destroy();
});

server.on('error', (err) => {
  console.error(err.code === 'EADDRINUSE' ? `Port ${port} is already in use.` : err);
  process.exit(1);
});
server.listen(port, host, () => {
  console.log(`F1 game${serveDist ? ' (dist)' : ''} running at http://localhost:${port}/`);
});
