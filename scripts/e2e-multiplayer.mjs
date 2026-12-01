// Two-browser multiplayer test: room code, shared mods, synced start, remote cars, finish, back to lobby, leave.
//   node scripts/e2e-multiplayer.mjs     (starts its own dev server + relay on port 8098)
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = resolve(process.env.E2E_OUT ?? join(root, 'e2e-out'));
await mkdir(outDir, { recursive: true });
const port = process.env.E2E_PORT ?? '8098';
const url = process.env.E2E_URL ?? `http://localhost:${port}/`;
let server = null;
if (!process.env.E2E_URL) {
  server = spawn(process.execPath, [join(root, 'scripts/dev.mjs')], { env: { ...process.env, PORT: port }, stdio: 'ignore' });
  for (let i = 0; i < 50; i++) {
    try {
      if ((await fetch(url)).ok) break;
    } catch {
      /* starting */
    }
    await new Promise((r) => setTimeout(r, 100));
  }
}
const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`);
};
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || undefined,
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'],
});
const problems = [];
const open = async (name) => {
  const ctx = await browser.newContext({ viewport: { width: 960, height: 540 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => problems.push(`${name} pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') problems.push(`${name} console.error: ${m.text()}`);
  });
  await page.goto(url + '?scale=0.5');
  await page.waitForFunction(() => !!window.__f1);
  return page;
};
const until = (page, fn, arg, timeout = 20000) => page.waitForFunction(fn, arg, { timeout, polling: 100 });
const setName = async (page, n) => {
  await page.fill('#lobby-name', n);
  await page.dispatchEvent('#lobby-name', 'input');
};

try {
  const A = await open('A');
  const B = await open('B');

  // ---- rooms
  await setName(A, 'Ann');
  await A.click('#mp-create');
  await until(A, () => !!document.getElementById('mp-room'));
  const code = (await A.textContent('#mp-room')).trim();
  check('create room shows a 5-character code', /^[A-HJ-NP-Z2-9]{5}$/.test(code), code);

  const C = await open('C');
  await C.fill('#mp-code', 'ZZZZZ');
  await C.dispatchEvent('#mp-code', 'input');
  await C.click('#mp-join');
  await until(C, () => !!document.getElementById('mp-msg'));
  check('joining a wrong code shows an error', /No room/.test(await C.textContent('#mp-msg')), await C.textContent('#mp-msg'));
  await C.context().close();

  await setName(B, 'Bob');
  await B.fill('#mp-code', code.toLowerCase());
  await B.dispatchEvent('#mp-code', 'input');
  await B.click('#mp-join');
  await until(B, () => !!document.getElementById('mp-room'));
  await until(A, () => document.querySelectorAll('#mp-players div').length === 2);
  const list = await A.evaluate(() => [...document.querySelectorAll('#mp-players div')].map((d) => d.textContent));
  check('both players are listed, host marked', list.length === 2 && /host/.test(list[0]) && /Bob/.test(list[1]), list.join(' | '));

  // ---- shared settings
  await A.evaluate(() => {
    const el = document.getElementById('lobby-bots');
    el.value = '2';
    el.dispatchEvent(new Event('input'));
    el.dispatchEvent(new Event('change'));
  });
  await A.click('#lobby-mods input[data-id="turbo"]');
  await A.click('#lobby-mods input[data-id="fastWear"]');
  await A.click('#lobby-circuits button[data-id="speedbowl"]');
  await A.evaluate(() => {
    const el = document.getElementById('lobby-laps');
    el.value = '1';
    el.dispatchEvent(new Event('input'));
    el.dispatchEvent(new Event('change'));
  });
  await until(B, () => document.querySelector('#lobby-mods input[data-id="turbo"]')?.checked && document.querySelector('#lobby-circuits button.on')?.dataset.id === 'speedbowl' && document.getElementById('lobby-laps').value === '1');
  const guest = await B.evaluate(() => ({
    turbo: document.querySelector('#lobby-mods input[data-id="turbo"]').checked,
    wear: document.querySelector('#lobby-mods input[data-id="fastWear"]').checked,
    gripOff: !document.querySelector('#lobby-mods input[data-id="gripPlus"]').checked,
    modsDisabled: [...document.querySelectorAll('#lobby-mods input')].every((i) => i.disabled),
    startDisabled: document.getElementById('lobby-start').disabled,
    bots: document.getElementById('lobby-bots')?.value, botsLocked: document.getElementById('lobby-bots')?.disabled,
  }));
  check('guest sees the host\'s mods, circuit and bots, controls are locked', guest.turbo && guest.wear && guest.gripOff && guest.modsDisabled && guest.startDisabled && guest.bots === '2' && guest.botsLocked, JSON.stringify(guest));
  await A.screenshot({ path: join(outDir, 'mp-host-lobby.png') });
  await B.screenshot({ path: join(outDir, 'mp-guest-lobby.png') });

  // ---- start
  await A.click('#lobby-start');
  const racing = () => window.__f1.telemetry().raceState === 'racing' && !window.__f1.netInfo().waiting;
  await until(A, racing, undefined, 30000);
  await until(B, racing, undefined, 30000);
  const snap = (p) =>
    p.evaluate(() => {
      const g = window.__f1;
      const v = g.race.player.vehicle;
      return { circuit: g.track.def.id, laps: g.race.config.laps, n: g.race.racers.length, names: g.race.racers.map((r) => r.name), power: v.powerScale, wear: v.wearScale, grip: v.gripScale, remote: g.race.racers.map((r) => r.remote), lobby: g.inLobby };
    });
  const sa = await snap(A);
  const sb = await snap(B);
  check('both clients started the same race with identical mods', sa.circuit === 'speedbowl' && sb.circuit === 'speedbowl' && sa.laps === 1 && sb.laps === 1 && sa.power === 1.35 && sb.power === 1.35 && sa.wear === 4 && sb.wear === 4 && sa.grip === sb.grip, JSON.stringify([sa, sb]));
  check('each client has its own car and the other as a remote car', sa.n === 4 && sb.n === 4 && sa.names.slice(0, 2).join() === 'Ann,Bob' && sb.names.join() === sa.names.join() && sa.remote.join() === 'false,true,false,false' && sb.remote.join() === 'true,false,true,true', '');

  // ---- remote car visible and moving
  await A.keyboard.down('ArrowUp');
  await B.keyboard.down('ArrowUp');
  await A.waitForTimeout(5000);
  const pos = async () => {
    const a = await A.evaluate(() => ({ real: [window.__f1.race.player.vehicle.x, window.__f1.race.player.vehicle.y], pup: [window.__f1.race.racers[1].vehicle.x, window.__f1.race.racers[1].vehicle.y, window.__f1.race.racers[1].speed] }));
    const b = await B.evaluate(() => ({ real: [window.__f1.race.player.vehicle.x, window.__f1.race.player.vehicle.y], pup: [window.__f1.race.racers[0].vehicle.x, window.__f1.race.racers[0].vehicle.y, window.__f1.race.racers[0].speed] }));
    return { a, b };
  };
  await A.keyboard.up('ArrowUp');
  await B.keyboard.up('ArrowUp');
  await A.waitForTimeout(1500);
  const p = await pos();
  const dA = Math.hypot(p.b.real[0] - p.a.pup[0], p.b.real[1] - p.a.pup[1]);
  const dB = Math.hypot(p.a.real[0] - p.b.pup[0], p.a.real[1] - p.b.pup[1]);
  check('each side shows the other car where it really is (after coasting to a similar state)', dA < 12 && dB < 12, `puppet error A→B ${dA.toFixed(1)} m, B→A ${dB.toFixed(1)} m`);
  await A.screenshot({ path: join(outDir, 'mp-host-race.png') });
  await B.screenshot({ path: join(outDir, 'mp-guest-race.png') });

  // ---- finish
  const finishNow = (page) =>
    page.evaluate(() => {
      const g = window.__f1;
      const t = g.track;
      const pl = g.race.player;
      const pt = t.pointAt(t.length - 3, 0);
      pl.vehicle.reset(pt.x, pt.y, pt.heading, 40);
      pl.dist = t.length - 3;
      pl.lastS = t.length - 3;
    });
  await A.evaluate(() => window.__f1.race.recover(window.__f1.race.player));
  await finishNow(A);
  await finishNow(B);
  await A.keyboard.down('ArrowUp');
  await B.keyboard.down('ArrowUp');
  await until(A, () => window.__f1.spectating, undefined, 30000);
  await until(B, () => window.__f1.spectating, undefined, 30000);
  await A.keyboard.up('ArrowUp');
  await B.keyboard.up('ArrowUp');
  await until(A, () => document.getElementById('results') && !document.getElementById('results').classList.contains('hidden'), undefined, 150000);
  await until(B, () => document.getElementById('results') && !document.getElementById('results').classList.contains('hidden'), undefined, 150000);
  const order = (page) => page.evaluate(() => window.__f1.race.standings().map((r) => r.name).join(','));
  const oa = await order(A);
  const ob = await order(B);
  check('both players get results and agree on the finishing order', oa === ob && oa.split(',').length === 4, `${oa} / ${ob}`);
  await A.screenshot({ path: join(outDir, 'mp-host-results.png') });

  // ---- back to the lobby, then leave
  await A.click('#results-close');
  await B.click('#results-close');
  await until(A, () => window.__f1.inLobby && !document.getElementById('lobby-start').disabled);
  const backs = await A.evaluate(() => ({ room: document.getElementById('mp-room')?.textContent, n: document.querySelectorAll('#mp-players div').length, running: window.__f1.netInfo().running }));
  check('after the race both return to the same room and the host can start again', backs.room === code && backs.n === 2 && backs.running === false, JSON.stringify(backs));
  // ---- championship (2 rounds) with both players
  await A.evaluate(() => {
    const el = document.getElementById('lobby-bots');
    el.value = '0';
    el.dispatchEvent(new Event('input'));
    el.dispatchEvent(new Event('change'));
  });
  await A.evaluate(() => {
    const el = document.getElementById('lobby-rounds');
    el.value = '2';
    el.dispatchEvent(new Event('input'));
    el.dispatchEvent(new Event('change'));
  });
  await until(B, () => document.getElementById('lobby-rounds')?.value === '2' && document.getElementById('lobby-rounds').disabled);
  check('guest sees the championship length, locked', true);
  await until(A, () => document.getElementById('lobby-start').textContent === 'START SERIES');
  await A.click('#lobby-start');
  const inSession = (laps, round) => ({ laps, round });
  const sess = (page) => page.evaluate(() => ({ laps: window.__f1.race.config.laps, round: window.__f1.series?.index, phase: window.__f1.series?.phase, circuit: window.__f1.track.def.id, n: window.__f1.race.racers.length, waiting: window.__f1.race.waiting, state: window.__f1.telemetry().raceState, lobby: window.__f1.inLobby }));
  const practiceReady = () => !window.__f1.inLobby && window.__f1.race.config.laps === 0 && !window.__f1.race.waiting && window.__f1.series;
  await until(A, practiceReady, undefined, 30000);
  await until(B, practiceReady, undefined, 30000);
  let pa = await sess(A);
  let pb = await sess(B);
  check('series starts with a shared practice with both players on the grid', pa.round === 0 && pb.round === 0 && pa.phase === 'practice' && pb.phase === 'practice' && pa.n === 2 && pb.n === 2 && pa.circuit === pb.circuit, JSON.stringify([pa, pb]));
  await B.keyboard.press('Enter'); // guest cannot start the race
  await A.waitForTimeout(800);
  check('a guest pressing Enter in practice does nothing', (await sess(B)).laps === 0);
  await A.keyboard.press('Enter');
  const raceReady = () => !window.__f1.inLobby && window.__f1.race.config.laps === 1 && !window.__f1.race.waiting && window.__f1.telemetry().raceState === 'racing';
  await until(A, raceReady, undefined, 30000);
  await until(B, raceReady, undefined, 30000);
  pa = await sess(A);
  pb = await sess(B);
  check('host Enter starts the race for both players (series phase = race)', pa.phase === 'race' && pb.phase === 'race' && pa.round === 0 && pb.round === 0, JSON.stringify([pa, pb]));
  const finishBoth = async () => {
    for (const pg of [A, B]) await finishNow(pg);
    await A.keyboard.down('ArrowUp');
    await B.keyboard.down('ArrowUp');
    await until(A, () => window.__f1.spectating, undefined, 30000);
    await until(B, () => window.__f1.spectating, undefined, 30000);
    await A.keyboard.up('ArrowUp');
    await B.keyboard.up('ArrowUp');
    const shown = () => document.getElementById('results') && !document.getElementById('results').classList.contains('hidden');
    await until(A, shown, undefined, 20000);
    await until(B, shown, undefined, 20000);
  };
  await finishBoth();
  const champ = (page) => page.evaluate(() => ({ rows: [...document.querySelectorAll('#champ-table tr')].slice(1).map((r) => r.textContent), btn: document.getElementById('results-close').textContent, dis: document.getElementById('results-close').disabled }));
  const ca = await champ(A);
  const cb = await champ(B);
  check('round 1 championship table matches on both and only the host can continue', ca.rows.length === 2 && ca.rows.join() === cb.rows.join() && !ca.dis && cb.dis && /NEXT/.test(ca.btn), JSON.stringify([ca, cb]));
  await A.click('#results-close');
  const prac2 = () => !window.__f1.inLobby && window.__f1.race.config.laps === 0 && !window.__f1.race.waiting && window.__f1.series?.index === 1;
  await until(A, prac2, undefined, 30000);
  await until(B, prac2, undefined, 30000);
  pa = await sess(A);
  pb = await sess(B);
  check('round 2 practice starts for both on the next circuit', pa.circuit === pb.circuit && pa.circuit !== 'speedbowl' && pa.phase === 'practice' && pb.phase === 'practice', JSON.stringify([pa, pb]));
  await A.keyboard.press('Enter');
  await until(A, () => window.__f1.race.config.laps === 1 && !window.__f1.race.waiting && window.__f1.telemetry().raceState === 'racing', undefined, 30000);
  await until(B, () => window.__f1.race.config.laps === 1 && !window.__f1.race.waiting && window.__f1.telemetry().raceState === 'racing', undefined, 30000);
  await finishBoth();
  const fa = await champ(A);
  const fb = await champ(B);
  check('final standings: points add up to the same table on both, back-to-lobby for everybody', fa.rows.join() === fb.rows.join() && /BACK TO LOBBY/.test(fb.btn) && !fb.dis, JSON.stringify([fa, fb]));
  await A.screenshot({ path: join(outDir, 'mp-series-final.png') });
  await B.click('#results-close');
  await until(A, () => window.__f1.inLobby && !!document.getElementById('mp-room'));
  await until(B, () => window.__f1.inLobby && !!document.getElementById('mp-room'));
  check('after the championship both are back in the room lobby', true);
  await B.click('#mp-leave');
  await until(A, () => document.querySelectorAll('#mp-players div').length === 1);
  const afterLeave = await B.evaluate(() => ({ create: !!document.getElementById('mp-create'), info: window.__f1.netInfo() }));
  check('leaving a room removes the player from the host\'s list', afterLeave.create && afterLeave.info === null, '');
  check('no page errors or console errors', problems.length === 0, problems.join(' | '));
} catch (err) {
  check('test run completed without exception', false, String(err && err.stack ? err.stack : err));
} finally {
  await browser.close();
  if (server) server.kill();
}
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed. Screenshots: ${outDir}`);
process.exit(failed.length ? 1 : 0);
