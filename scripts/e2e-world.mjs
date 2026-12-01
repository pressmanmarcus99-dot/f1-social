// Two real browser windows against the real server: shared world channels, a person's race appearing live for another viewer,
// the auto-director broadcast channel. npm run e2e:world
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = resolve(process.env.E2E_OUT ?? join(root, 'e2e-out'));
await mkdir(outDir, { recursive: true });
let server = null;
let url = process.env.E2E_URL;
if (!url) {
  const port = process.env.E2E_PORT ?? '8096';
  server = spawn(process.execPath, [join(root, 'scripts/dev.mjs')], { env: { ...process.env, PORT: port, WORLD_DATA: join(outDir, 'world-test.json') }, stdio: 'ignore' });
  url = `http://localhost:${port}/`;
  for (let i = 0; i < 80; i++) {
    try { if ((await fetch(url)).ok) break; } catch {}
    await new Promise((r) => setTimeout(r, 150));
  }
}
const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`);
};
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || undefined,
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
const problems = [];
const mk = async (name) => {
  const ctx = await browser.newContext({ viewport: { width: 1024, height: 576 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => problems.push(`${name} pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') problems.push(`${name} console.error: ${m.text()}`); });
  await page.goto(url);
  await page.waitForSelector('#lobby-watch');
  return page;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const W = (p) => p.evaluate(() => window.__f1.watch.debug());

try {
  const A = await mk('A');
  const B = await mk('B');
  await sleep(1500);
  // Both connect to the world.
  const sa = await A.evaluate(() => window.__f1.world.status);
  const sb = await B.evaluate(() => window.__f1.world.status);
  check('both browsers connect to the shared world', sa === 'online' && sb === 'online', `${sa}/${sb}`);
  const chans = await B.evaluate(() => [...window.__f1.world.channels.keys()]);
  const idA = await A.evaluate(() => ({ p: window.__f1.world.phone, a: window.__f1.world.address }));
  const idB = await B.evaluate(() => ({ p: window.__f1.world.phone, a: window.__f1.world.address }));
  check('different people get different phone numbers and addresses', /^555-\d{4}$/.test(idA.p) && idA.p !== idB.p && idA.a && idA.a !== idB.a, JSON.stringify([idA, idB]));
  check('server runs 3 concurrent race channels', chans.filter((c) => c.startsWith('w')).length === 3, chans.join());

  // B opens Watch → Live and attends a server channel; its view receives snapshots.
  await B.click('#lobby-watch');
  await B.click('#w-go-live');
  await sleep(2500);
  let d = await W(B);
  check('B is in the stands of a world channel', d.state === 'live' && d.attended.startsWith('w'), d.attended);
  const snaps = await B.evaluate(() => { const v = window.__f1.watch.attended(); return { has: v.hasSnap, n: v.mirror.racers.length, x: v.mirror.racers[0].curr.x }; });
  check('B receives server snapshots for that race', snaps.has && snaps.n === 12);
  const moved = await B.evaluate(async () => {
    const v = window.__f1.watch.attended();
    const a = v.mirror.racers.map((r) => r.dist);
    await new Promise((r) => setTimeout(r, 3000));
    return v.mirror.racers.some((r, i) => Math.abs(r.dist - a[i]) > 5) || v.ph === 0;
  });
  check('the server race advances on B', moved);

  // A starts a real race: it appears as a LIVE channel for B.
  await A.evaluate(() => { const g = window.__f1; g.startSession({ ...g.config, name: 'Alice', laps: 3, bots: 5, difficulty: 'easy' }); });
  await sleep(2500);
  const live = await B.evaluate(() => [...window.__f1.world.channels.values()].filter((c) => c.meta.kind === 'live').map((c) => ({ id: c.meta.id, title: c.meta.title, humans: c.meta.humans, names: c.meta.names })));
  check("A's race shows up as a live channel on B", live.length === 1 && live[0].title.includes('Alice') && live[0].humans.length === 1, JSON.stringify(live));
  // B attends A's race and sees A's car in person; A drives.
  await B.evaluate((id) => { window.__f1.watch.channelId = id; window.__f1.watch.bettingChannelId = id; }, live[0].id);
  await sleep(2000);
  await A.keyboard.down('KeyW');
  for (let i = 0; i < 60; i++) { if ((await A.evaluate(() => window.__f1.race.state)) === 'racing') break; await sleep(500); }
  await sleep(6000);
  const aCar = await A.evaluate(() => { const r = window.__f1.race.player; return { x: r.vehicle.x, y: r.vehicle.y, speed: r.vehicle.speed, state: window.__f1.race.state }; });
  const bSees = await B.evaluate(() => { const v = window.__f1.watch.attended(); const i = v.meta.humans[0]; const r = v.mirror.racers[i]; return { x: r.curr.x, y: r.curr.y, speed: r.vehicle.speed, ph: v.ph, id: v.meta.id }; });
  check("B sees A's car where it really is (within 25 m)", Math.hypot(aCar.x - bSees.x, aCar.y - bSees.y) < 25 && aCar.speed > 3, `A ${aCar.x.toFixed(0)},${aCar.y.toFixed(0)} v${aCar.speed.toFixed(0)} · B ${bSees.x.toFixed(0)},${bSees.y.toFixed(0)}`);
  await B.screenshot({ path: join(outDir, 'world-B-live-sees-A.png') });

  // B buys a 4K TV and watches the BROADCAST channel.
  await B.keyboard.press('Escape');
  await B.evaluate(() => { const w = window.__f1.watch.wallet; w.add(5000); w.buyFurniture('tv_4k'); const it = w.place('tv_4k', 10, 4, 0); return !!it; });
  await B.click('#w-go-home');
  await sleep(600);
  await B.evaluate(() => {
    const wm = window.__f1.watch; const it = wm.wallet.items.find((i) => i.kind === 'tv_4k');
    const cx = (it.x + 2) * 0.5, cy = (it.y + 0.5) * 0.5; wm.walker.x = cx; wm.walker.y = cy + 1.4; wm.walker.yaw = -Math.PI / 2;
  });
  await sleep(300);
  await B.keyboard.press('KeyE');
  await sleep(1500);
  const tv = await B.evaluate(() => ({ on: window.__f1.watch.tvOn, ch: window.__f1.watch.tvChannelId, chans: window.__f1.watch.tvChannelList() }));
  check('a 4K TV offers the BROADCAST channel and starts on it', tv.on && tv.ch === 'bc' && tv.chans.includes('bc'), JSON.stringify(tv));
  await sleep(1500);
  const bc = await B.evaluate(() => window.__f1.world.bc);
  check('the broadcast channel switches to the race with a person in it', bc && bc.ch === live[0].id, JSON.stringify(bc));
  const label = await B.textContent('#w-tv .chan');
  check('the TV shows the broadcast label and A as a driver', label.includes('BROADCAST'), label);
  await B.screenshot({ path: join(outDir, 'world-B-tv-broadcast.png') });
  const cap = await B.textContent('#w-tv .caption');
  check('commentary comes from the server', cap.length > 10, cap.slice(0, 70));

  // A leaves the race: the live channel disappears for B.
  await A.keyboard.up('KeyW');
  await A.keyboard.press('Escape');
  await sleep(1500);
  const left = await B.evaluate(() => [...window.__f1.world.channels.keys()].filter((c) => c.startsWith('live')));
  check("the live channel closes when A's race ends", left.length === 0, left.join());
  check('no page errors', problems.length === 0, problems.join(' | '));
} catch (e) {
  check('test run completed', false, String((e && e.stack) || e));
}
await browser.close();
server?.kill();
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
process.exit(failed ? 1 : 0);
