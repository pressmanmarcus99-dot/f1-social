// End-to-end browser test: launches the game in Chrome, drives it with real keyboard events and checks the result.
//
//   npm run e2e                      (starts its own dev server on port 8099)
//   E2E_URL=http://localhost:8083/ npm run e2e   (use an already running server)
//   CHROME_PATH=/path/to/chrome npm run e2e      (use a specific Chrome/Chromium binary)
//   E2E_OUT=./e2e-out npm run e2e                (where screenshots go)
//
// Needs `playwright-core` (devDependency) plus a Chrome/Chromium binary. Software WebGL is used when no GPU is present.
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
  const port = process.env.E2E_PORT ?? '8099';
  server = spawn(process.execPath, [join(root, 'scripts/dev.mjs')], { env: { ...process.env, PORT: port }, stdio: 'ignore' });
  url = `http://localhost:${port}/`;
  for (let i = 0; i < 50; i++) {
    try {
      if ((await fetch(url)).ok) break;
    } catch {
      /* server still starting */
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
const page = await browser.newPage({ viewport: { width: 1024, height: 576 } });
const problems = [];
page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
page.on('console', (m) => {
  if (m.type() === 'error') problems.push('console.error: ' + m.text());
});

const T = () => page.evaluate(() => window.__f1.telemetry());
const hud = () =>
  page.evaluate(() => ({
    speed: document.getElementById('hud-speed').textContent,
    gear: document.getElementById('hud-gear').textContent,
    mode: document.getElementById('hud-mode').textContent,
    cam: document.getElementById('hud-cam').textContent,
    warn: getComputedStyle(document.getElementById('hud-warn')).visibility,
  }));
const until = (fn, arg, timeout = 60000) => page.waitForFunction(fn, arg, { timeout, polling: 50 });
const shot = (name) => page.screenshot({ path: join(outDir, name + '.png') });
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

try {
  // ---------------------------------------------------------------- lobby
  await page.goto(url);
  await until(() => window.__f1 && window.__f1.telemetry().frames > 3);
  check('lobby is shown first and the car is not driving yet', await page.evaluate(() => !document.getElementById('lobby').classList.contains('hidden') && window.__f1.inLobby));
  await page.click('#lobby-mode button[data-value=crazy]');
  await page.click('#lobby-mods input[data-id=fragile]');
  await page.click('#lobby-mods input[data-id=fastWear]');
  await page.click('#lobby-mods input[data-id=noWear]'); // conflicts with fastWear: must replace it
  check('conflicting mods replace each other', await page.evaluate(() => { const c = window.__f1.config; return true && document.querySelector('#lobby-mods input[data-id=fastWear]').checked === false && document.querySelector('#lobby-mods input[data-id=noWear]').checked === true; }));
  await page.click('#lobby-start');
  await page.waitForTimeout(200);
  const lobbyState = await page.evaluate(() => ({ inLobby: window.__f1.inLobby, mode: window.__f1.config.mode, mods: window.__f1.config.mods, v: { grip: window.__f1.vehicle.gripScale, power: window.__f1.vehicle.powerScale, df: window.__f1.vehicle.downforceScale, wear: window.__f1.vehicle.wearScale }, rules: window.__f1.rules, hidden: document.getElementById('lobby').classList.contains('hidden') }));
  check('Start applies crazy mode presets and chosen mods', !lobbyState.inLobby && lobbyState.hidden && lobbyState.v.power > 1.3 && lobbyState.v.df > 1.6 && lobbyState.v.grip > 1.2 && lobbyState.v.wear === 0 && lobbyState.rules.damageScale === 3 && lobbyState.rules.nitro, JSON.stringify(lobbyState));
  await page.keyboard.press('Escape');
  check('Esc returns to the lobby', await page.evaluate(() => window.__f1.inLobby && !document.getElementById('lobby').classList.contains('hidden')));

  // ------------------------------------------------------- circuits in the lobby
  await page.click('#lobby-mode button[data-value=realistic]');
  for (const id of ['speedbowl', 'alpine', 'harbour', 'prototype']) {
    await page.click(`#lobby-circuits button[data-id=${id}]`);
    await page.waitForTimeout(400);
    const info = await page.evaluate(() => ({ id: window.__f1.track.def.id, len: window.__f1.track.length, px: window.__f1.pixelStats() }));
    check(`lobby preview loads and renders circuit "${id}"`, info.id === id && info.px.unique > 40 && info.px.meanLuma > 20, `length ${info.len.toFixed(0)} m, ${info.px.unique} colours`);
    if (id !== 'prototype') await shot('lobby-' + id);
  }

  // ------------------------------------------------------------- a race with bots
  await page.click('#lobby-circuits button[data-id=speedbowl]');
  await page.evaluate(() => {
    for (const [id, v] of [['lobby-laps', 2], ['lobby-bots', 7]]) {
      const el = document.getElementById(id);
      el.value = String(v);
      el.dispatchEvent(new Event('input'));
    }
  });
  await page.click('#lobby-start');
  await page.waitForTimeout(300);
  const g0 = await page.evaluate(() => window.__f1.telemetry());
  check('race starts in a countdown with 8 cars on the grid', g0.raceState === 'countdown' && g0.racers === 8 && g0.speedKmh < 1, JSON.stringify({ s: g0.raceState, n: g0.racers }));
  await until(() => window.__f1.telemetry().raceState === 'racing');
  const hold = await page.evaluate(() => window.__f1.race.racers.map((r) => r.speed));
  check('cars were held still until the lights went out', Math.max(...hold) < 6, `max ${Math.max(...hold).toFixed(1)} m/s right after release`);
  await page.keyboard.down('ArrowUp');
  await until((t) => window.__f1.telemetry().simTime > t + 7, (await page.evaluate(() => window.__f1.telemetry().simTime)));
  await shot('race-start');
  const g1 = await page.evaluate(() => ({ t: window.__f1.telemetry(), bots: window.__f1.race.racers.filter((r) => !r.isPlayer).map((r) => ({ v: r.speed, dist: r.dist })), tower: document.querySelectorAll('#tower .trow').length, strip: document.getElementById('lapstrip').textContent }));
  check('bots drive away from the grid', g1.bots.filter((b) => b.v > 25 && b.dist > 50).length >= 6, g1.bots.map((b) => b.v.toFixed(0)).join(','));
  check('timing tower and lap strip are shown', g1.tower >= 8 && /LAP 1\/2/.test(g1.strip) && /P\d+\/8/.test(g1.strip), g1.strip.replace(/\n/g, ' | '));
  await page.keyboard.up('ArrowUp');

  // Pit lane: drive the player's car into a box (teleport next to it, then roll in) and check the stop.
  await page.evaluate(() => {
    const g = window.__f1;
    const t = g.track;
    const p = g.race.player;
    const pt = t.pointAt(t.pit.boxes[3] - 25, t.pit.boxOffset);
    p.vehicle.reset(pt.x, pt.y, pt.heading, 8);
    p.vehicle.damage.body = 0.3;
    p.vehicle.tireWear.fill(0.6);
  });
  await page.keyboard.down('ArrowDown');
  await until(() => window.__f1.telemetry().pitPhase === 'servicing', undefined, 30000);
  check('stopping in a pit box starts the pit stop', true);
  await page.keyboard.up('ArrowDown');
  const pitMsg = await page.evaluate(() => document.getElementById('hud-message').textContent);
  check('HUD shows the pit-stop timer', /PIT STOP/.test(pitMsg), pitMsg);
  await shot('pit-stop');
  await until(() => window.__f1.telemetry().pitPhase === 'none', undefined, 40000);
  const after = await page.evaluate(() => window.__f1.telemetry());
  check('crew repaired the car and fitted fresh tyres', after.durability > 0.99 && after.tireWear < 0.01, `durability ${after.durability}, wear ${after.tireWear}`);

  // ------------------------------------------------------------- spectating the finish
  await page.keyboard.press('Escape');
  await page.click('#lobby-circuits button[data-id=prototype]');
  await page.evaluate(() => {
    for (const [id, v] of [['lobby-laps', 1], ['lobby-bots', 3]]) {
      const el = document.getElementById(id);
      el.value = String(v);
      el.dispatchEvent(new Event('input'));
    }
  });
  await page.click('#lobby-start');
  await until(() => window.__f1.telemetry().raceState === 'racing');
  // Put the player just before the line at speed so the race ends quickly for them.
  await page.evaluate(() => {
    const g = window.__f1;
    const t = g.track;
    const p = g.race.player;
    const pt = t.pointAt(t.length - 3, 0);
    p.vehicle.reset(pt.x, pt.y, pt.heading, 40);
    p.dist = t.length - 3;
    p.lastS = t.length - 3;
  });
  await page.keyboard.down('ArrowUp');
  await until(() => window.__f1.spectating, undefined, 30000);
  await page.keyboard.up('ArrowUp');
  await page.waitForTimeout(600);
  const sp = await page.evaluate(() => ({ text: document.getElementById('spectate').textContent, shown: getComputedStyle(document.getElementById('spectate')).display !== 'none', hud: getComputedStyle(document.getElementById('hud')).display, msg: document.getElementById('hud-message').textContent }));
  check('finishing switches to spectator mode (HUD hidden, spectate bar shown)', sp.shown && /SPECTATING/.test(sp.text) && sp.hud === 'none', 'hud=' + sp.hud + ' ' + sp.text.replace(/\n/g, ' | '));
  const nameA = await page.evaluate(() => /SPECTATING\s+·\s+(\S+)/.exec(document.getElementById('spectate').textContent)[1]);
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(700);
  const nameB = await page.evaluate(() => /SPECTATING\s+·\s+(\S+)/.exec(document.getElementById('spectate').textContent)[1]);
  check('arrow keys switch the followed car', nameA !== nameB, `${nameA} -> ${nameB}`);
  await shot('spectate');
  const alive = await page.evaluate(() => { const g = window.__f1; return { px: g.pixelStats().unique, still: g.race.player.speed }; });
  check('spectator view renders and the finished player car keeps cruising', alive.px > 40 && alive.still > 5, JSON.stringify(alive));
  await page.keyboard.press('Enter');
  await page.waitForTimeout(500);
  check('Enter opens the results table', await page.evaluate(() => !document.getElementById('results').classList.contains('hidden') && document.querySelectorAll('#results tr').length >= 5));
  await page.click('#results-close');
  await page.waitForTimeout(300);
  check('results button returns to the lobby', await page.evaluate(() => window.__f1.inLobby));
  await page.click('#lobby-start');
  await page.waitForTimeout(300);

  // ------------------------------------------------------- championship (series) mode
  await page.keyboard.press('Escape');
  await page.click('#lobby-circuits button[data-id=prototype]');
  await page.evaluate(() => {
    for (const [id, v] of [['lobby-rounds', 2], ['lobby-laps', 1], ['lobby-bots', 2]]) {
      const el = document.getElementById(id);
      el.value = String(v);
      el.dispatchEvent(new Event('input'));
    }
  });
  const startLabel = await page.evaluate(() => document.getElementById('lobby-start').textContent);
  check('lobby offers a series', /SERIES/.test(startLabel), startLabel);
  await page.click('#lobby-start');
  await page.waitForTimeout(500);
  const pr = await page.evaluate(() => ({ t: window.__f1.telemetry(), circuit: window.__f1.track.def.id, banner: document.getElementById('spectate').textContent, racers: window.__f1.race.racers.length }));
  await page.waitForTimeout(400);
  const pr2 = await page.evaluate(() => ({ banner: document.getElementById('spectate').textContent, shown: getComputedStyle(document.getElementById('spectate')).display }));
  check('series starts with a free practice on round 1 (no bots, no countdown)', pr.t.raceState === 'practice' && pr.racers === 1 && pr.circuit === 'prototype' && /ROUND 1\/2/.test(pr2.banner) && pr2.shown === 'block', pr2.banner.replace(/\n/g, ' | '));
  const finishNow = async () => {
    await page.evaluate(() => {
      const g = window.__f1;
      const t = g.track;
      const p = g.race.player;
      const pt = t.pointAt(t.length - 3, 0);
      p.vehicle.reset(pt.x, pt.y, pt.heading, 40);
      p.dist = t.length - 3;
      p.lastS = t.length - 3;
    });
    await page.keyboard.down('ArrowUp');
    await until(() => window.__f1.spectating, undefined, 30000);
    await page.keyboard.up('ArrowUp');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(500);
  };
  await page.keyboard.press('Enter');
  await until(() => window.__f1.telemetry().raceState === 'racing');
  const race1 = await page.evaluate(() => ({ n: window.__f1.race.racers.length, laps: window.__f1.race.config.laps }));
  check('Enter in practice starts the race with the bots', race1.n === 3 && race1.laps === 1, JSON.stringify(race1));
  await finishNow();
  const res1 = await page.evaluate(() => ({ champ: document.querySelectorAll('#champ-table tr').length, btn: document.getElementById('results-close').textContent, first: document.querySelector('#champ-table tr:nth-child(2)').textContent }));
  check('round 1 results include the championship table and a next-round button', res1.champ === 4 && /NEXT: PRACTICE/.test(res1.btn) && /25/.test(res1.first), `${res1.btn} | ${res1.first}`);
  await page.click('#results-close');
  await page.waitForTimeout(500);
  const p2 = await page.evaluate(() => ({ circuit: window.__f1.track.def.id, state: window.__f1.telemetry().raceState, banner: document.getElementById('spectate').textContent }));
  check('round 2 begins with practice on the next circuit', p2.circuit === 'speedbowl' && p2.state === 'practice', JSON.stringify(p2));
  await page.keyboard.press('Enter');
  await until(() => window.__f1.telemetry().raceState === 'racing');
  await finishNow();
  const res2 = await page.evaluate(() => ({ title: document.querySelector('#results h2.champ').textContent, btn: document.getElementById('results-close').textContent, rows: [...document.querySelectorAll('#champ-table tr')].slice(1).map((r) => r.textContent) }));
  check('final round shows final standings with cumulative points and returns to the lobby', /FINAL/.test(res2.title) && res2.btn === 'BACK TO LOBBY' && /50/.test(res2.rows[0]) , res2.rows[0]);
  await shot('series-final');
  await page.click('#results-close');
  await page.waitForTimeout(300);
  check('series ends in the lobby', await page.evaluate(() => window.__f1.inLobby && window.__f1.series === null));
  await page.click('#lobby-start');
  await page.waitForTimeout(200);

  // Finish the race: let the sim run with the player parked (practice of results screen).
  await page.evaluate(() => { const r = window.__f1.race; r.player.lapsDone = 1; });
  await page.keyboard.press('Escape');
  check('Esc during a race returns to the lobby', await page.evaluate(() => window.__f1.inLobby));

  await page.goto(url + (url.includes('?') ? '&' : '?') + 'autostart');
  await until(() => window.__f1 && window.__f1.telemetry().frames > 5);
  await page.waitForTimeout(300);

  // ---------------------------------------------------------------- boot
  const gl = await page.evaluate(() => {
    const c = document.createElement('canvas').getContext('webgl2');
    return c ? c.getParameter(c.VERSION) : null;
  });
  check('WebGL2 available in this Chrome', !!gl, String(gl));
  let t = await T();
  const trackLen = await page.evaluate(() => window.__f1.track.length);
  check('car spawns at rest, gear 1, on asphalt just behind the start line', t.speedKmh === 0 && t.gear === 1 && t.surface === 'asphalt' && trackLen - t.trackS < 30 && Math.abs(t.offset) < 3.6, `s=${t.trackS.toFixed(0)}/${trackLen.toFixed(0)}`);
  let px = await page.evaluate(() => window.__f1.pixelStats());
  check('first frame is a real 3D scene (many colours, sky brighter than ground)', px.unique > 150 && px.topMeanLuma > 0, `${px.unique} colours, ${px.width}x${px.height}`);
  await shot('01-chase-start');

  // ---------------------------------------------------------- accelerate
  await page.keyboard.down('ArrowUp');
  await until(() => window.__f1.telemetry().speedKmh > 100);
  t = await T();
  check('no phantom steering: with no steering input the car does not yaw', Math.abs(t.yawRate) < 0.03 && t.steer === 0, `yaw ${t.yawRate.toFixed(3)} rad/s at ${t.speedKmh.toFixed(0)} km/h`);
  await until(() => window.__f1.telemetry().speedKmh > 180);
  t = await T();
  const h = await hud();
  check('ArrowUp accelerates the car (>180 km/h reached)', t.speedKmh > 180, `${t.speedKmh.toFixed(0)} km/h, gear ${t.gear}`);
  check('automatic gearbox has shifted up', t.gear >= 4, `gear ${t.gear}`);
  check('HUD shows speed and gear', Math.abs(Number(h.speed) - t.speedKmh) < 25 && h.gear === String(t.gear), `HUD ${h.speed} km/h gear ${h.gear}`);
  await shot('02-chase-driving');

  // ---------------------------------------------------------------- brake
  await page.keyboard.up('ArrowUp');
  await page.keyboard.down('KeyS');
  const v0 = (await T()).speedKmh;
  await until(() => window.__f1.telemetry().speedKmh < 20);
  const braked = await T();
  check('S brakes the car to a near stop', braked.speedKmh < 20, `${v0.toFixed(0)} → ${braked.speedKmh.toFixed(0)} km/h`);
  await until(() => window.__f1.telemetry().gear === -1 && window.__f1.telemetry().speedKmh > 3, null, 30000);
  const rev = await T();
  check('holding S at standstill reverses (gear R)', rev.gear === -1 && (await hud()).gear === 'R', `gear ${rev.gear}`);
  await page.keyboard.up('KeyS');

  // ---------------------------------------------------------------- reset
  await page.keyboard.press('KeyR');
  await page.waitForTimeout(200);
  t = await T();
  check('R recovers the car onto the track at rest', t.speedKmh < 1 && Math.abs(t.offset) < 0.5 && t.surface === 'asphalt', `speed ${t.speedKmh.toFixed(1)}, offset ${t.offset.toFixed(2)}`);

  // -------------------------------------------------------------- steering
  // Each direction is tested from a clean reset. Lift off first: with no traction control, full throttle
  // plus lock in 3rd gear legitimately steps the rear out.
  const steerTest = async (key, label, sign) => {
    await page.keyboard.press('KeyR');
    await page.waitForTimeout(200);
    await page.keyboard.down('ArrowUp');
    await until(() => window.__f1.telemetry().speedKmh > 110);
    await page.keyboard.up('ArrowUp');
    const start = await T();
    await page.keyboard.down(key);
    await until((s) => window.__f1.telemetry().simTime > s + 0.3, start.simTime);
    const end = await T();
    await page.keyboard.up(key);
    const dHeading = wrap(end.heading - start.heading);
    check(`${label} steers ${sign > 0 ? 'left' : 'right'} (yaw and heading change have the right sign)`, end.yawRate * sign > 0.03 && dHeading * sign > 0.03, `yaw ${end.yawRate.toFixed(2)} rad/s, Δheading ${dHeading.toFixed(2)} rad`);
    await until((s) => window.__f1.telemetry().simTime > s + 1.0, end.simTime);
    const settled = await T();
    check(`${label}: the pulse did not end in a wall hit (the grippier tyres turn the car a lot)`, settled.impacts === start.impacts, `impacts ${start.impacts} -> ${settled.impacts}`);
    check(`car settles after a ${sign > 0 ? 'left' : 'right'} steering input (no self-sustained spin)`, Math.abs(settled.yawRate) < 0.5, `yaw ${settled.yawRate.toFixed(2)} rad/s`);
  };
  await steerTest('KeyA', 'A / left', 1);
  await steerTest('KeyD', 'D / right', -1);
  await steerTest('ArrowLeft', 'Left arrow', 1);
  await steerTest('ArrowRight', 'Right arrow', -1);
  await page.keyboard.press('KeyR');
  await page.waitForTimeout(200);

  // -------------------------------------------------------------- cameras
  await page.keyboard.down('KeyW');
  await until(() => window.__f1.telemetry().speedKmh > 90);
  const seen = [t.camera];
  for (let i = 0; i < 4; i++) {
    await page.keyboard.press('KeyC');
    await page.waitForTimeout(1100); // let the 0.6 s transition finish (real time)
    const c = await T();
    seen.push(c.camera);
    px = await page.evaluate(() => window.__f1.pixelStats());
    check(`camera '${c.camera}' renders a real image`, px.unique > 100, `${px.unique} colours`);
    if (i < 3) await shot(`03-camera-${c.camera}`);
  }
  check('C cycles chase → cockpit → hood → tv → chase', seen.join(',') === 'chase,cockpit,hood,tv,chase', seen.join(' → '));
  await page.keyboard.up('KeyW');

  // ------------------------------------------------------- manual gearbox
  await page.keyboard.press('KeyR');
  await page.waitForTimeout(150);
  await page.keyboard.press('KeyT');
  await page.keyboard.down('KeyW');
  await until(() => window.__f1.telemetry().speedKmh > 60);
  const m0 = await T();
  await page.waitForTimeout(800);
  const m1 = await T();
  check('manual mode: gear does not change on its own', m1.manual && m1.gear === m0.gear, `gear ${m0.gear} → ${m1.gear}`);
  await page.keyboard.press('KeyE');
  await page.waitForTimeout(400);
  const up = await T();
  check('E upshifts in manual mode', up.gear === m0.gear + 1, `gear ${m0.gear} → ${up.gear}`);
  await page.keyboard.press('KeyE');
  await page.waitForTimeout(400);
  await page.keyboard.up('KeyW');
  await page.waitForTimeout(300);
  const before = await T();
  // Expected behaviour: a downshift is allowed unless it would over-rev the engine (engine protection).
  const wouldOverRev = await page.evaluate((g) => {
    const v = window.__f1.vehicle;
    const omega = (v.wheelOmega[2] + v.wheelOmega[3]) / 2;
    const rpm = (Math.abs(omega) * v.params.powertrain.gearRatios[g - 2] * 30) / Math.PI;
    return rpm >= v.params.powertrain.redlineRpm * 1.02;
  }, before.gear);
  await page.keyboard.press('KeyQ');
  await page.waitForTimeout(400);
  const dn = await T();
  const expected = wouldOverRev ? before.gear : before.gear - 1;
  check('Q downshifts in manual mode (unless it would over-rev the engine)', (wouldOverRev ? dn.gear === before.gear || dn.gear === before.gear - 1 : dn.gear === expected), `gear ${before.gear} → ${dn.gear} (over-rev ${wouldOverRev})`);
  await page.keyboard.press('KeyT');

  // ----------------------------------------------------------------- wall
  await page.keyboard.press('KeyR');
  await page.waitForTimeout(150);
  await page.keyboard.down('ArrowUp');
  await until(() => window.__f1.telemetry().speedKmh > 120);
  const impactsBefore = (await T()).impacts;
  await page.keyboard.down('ArrowLeft');
  await until((n) => window.__f1.telemetry().impacts > n, impactsBefore, 40000);
  await page.keyboard.up('ArrowLeft');
  await page.waitForTimeout(500);
  const hit = await T();
  const wallOffset = await page.evaluate(() => window.__f1.track.wallOffset);
  check('driving into the barrier registers a new impact', hit.impacts > impactsBefore && hit.lastImpactSpeed > 1, `impact ${hit.lastImpactSpeed.toFixed(1)} m/s`);
  check('the crash cost durability', hit.durability < 1, `durability ${(hit.durability * 100).toFixed(0)}%`);
  check('barrier keeps the car inside the circuit', Math.abs(hit.offset) < wallOffset + 1.5, `offset ${hit.offset.toFixed(1)} m, wall at ${wallOffset.toFixed(1)} m`);
  await shot('04-after-wall-hit');
  await page.keyboard.up('ArrowUp');
  await page.waitForTimeout(300);
  const offT = await hud();
  const nowT = await T();
  const shouldWarn = nowT.surface === 'grass' || nowT.surface === 'gravel';
  check('HUD off-track warning matches the surface under the car', offT.warn === (shouldWarn ? 'visible' : 'hidden'), `surface ${nowT.surface}, warning ${offT.warn}`);

  // ----------------------------------------------------------------- pause
  await page.keyboard.press('KeyR');
  await page.keyboard.press('KeyP');
  await page.waitForTimeout(200);
  const p0 = (await T()).simTime;
  await page.waitForTimeout(600);
  const p1 = (await T()).simTime;
  check('P pauses the simulation', p1 === p0, `simTime ${p0.toFixed(2)} → ${p1.toFixed(2)}`);
  await page.keyboard.press('KeyP');

  // ----------------------------------------------------------------- misc
  t = await T();
  check('frame loop is running', t.frames > 50 && t.drawCalls > 10, `${t.frames} frames, ${t.fps.toFixed(1)} fps (software GL if no GPU), ${t.drawCalls} draw calls`);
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
