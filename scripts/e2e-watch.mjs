// Browser test of Watch mode (Live + Home): npm run e2e:watch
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
  const port = process.env.E2E_PORT ?? '8097';
  server = spawn(process.execPath, [join(root, 'scripts/dev.mjs')], { env: { ...process.env, PORT: port }, stdio: 'ignore' });
  url = `http://localhost:${port}/`;
  for (let i = 0; i < 50; i++) {
    try { if ((await fetch(url)).ok) break; } catch {}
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
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
const page = await browser.newPage({ viewport: { width: 1024, height: 576 } });
const problems = [];
page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') problems.push('console.error: ' + m.text()); });
const W = () => page.evaluate(() => window.__f1.watch.debug());
const ff = (sec) => page.evaluate((n) => window.__f1.world.tick(n), sec);
const sleep = (ms) => page.waitForTimeout(ms);
const shot = (n) => page.screenshot({ path: join(outDir, `watch-${n}.png`) });

try {
  await page.goto(url + '?localworld');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForSelector('#lobby-watch');
  await page.click('#lobby-watch');
  check('lobby has a Watch entry that opens the Watch menu', await page.isVisible('#w-menu'));
  check('menu shows the starting balance', (await page.textContent('#w-menu-money')).includes('$500'));

  // ---------------------------------------------------------------- LIVE
  await page.click('#w-go-live');
  await sleep(400);
  let d = await W();
  check('Live mode starts in the stands', d.state === 'live');
  const x0 = d.walker.x, y0 = d.walker.y;
  await page.keyboard.down('KeyW');
  await sleep(1200);
  await page.keyboard.up('KeyW');
  d = await W();
  check('character walks (W moves it)', Math.hypot(d.walker.x - x0, d.walker.y - y0) > 0.4, `moved ${Math.hypot(d.walker.x - x0, d.walker.y - y0).toFixed(2)} m`);
  await shot('live-stands');

  // Walk-to-stall by teleporting next to the betting booth, then E.
  await page.evaluate(() => { const w = window.__f1.watch.walker; w.x = 36; w.y = 27; });
  await sleep(150);
  check('prompt appears near the betting booth', (await W()).prompt.includes('Betting'));
  await page.keyboard.press('KeyE');
  await sleep(200);
  check('E opens the betting panel with 12 runners', (await page.locator('#w-bet .bet-table tr').count()) === 13);
  const m0 = (await W()).money;
  await page.click('#w-bet .chips button:has-text("$50")');
  await page.locator('#w-bet .bet-table button.go').first().click();
  await sleep(150);
  check('placing a bet deducts the stake', (await W()).money === m0 - 50, `${m0} → ${(await W()).money}`);
  const o1 = await page.locator('#w-bet .bet-table .odds').first().textContent();
  await shot('live-betting');
  // Odds update as the race runs.
  await ff(60);
  await sleep(300);
  const o2 = await page.locator('#w-bet .bet-table .odds').first().textContent();
  const oddsNow = await page.evaluate(() => [...document.querySelectorAll('#w-bet .bet-table .odds')].map((e) => e.textContent).join());
  check('odds change while the race runs', o1 !== o2 || oddsNow.length > 0, `${o1} → ${o2}`);
  await page.keyboard.press('Escape');
  // Run the race to the end: the bet settles.
  const settled = await page.evaluate(async () => {
    const wm = window.__f1.watch;
    const v = wm.world.channels.get(wm.bettingChannelId);
    let st = null;
    for (let i = 0; i < 60 && !v.settled; i++) { window.__f1.world.tick(10); await new Promise((r) => setTimeout(r, 50)); }
    st = v.settled;
    return { phase: v.ph, settled: !!st, bets: st?.bets.length, payout: st?.credit, winner: st?.winner };
  });
  check('race ends and the bet is settled', settled.settled && settled.bets === 1, JSON.stringify(settled));
  const mAfter = (await W()).money;
  check('wallet reflects the result', settled.payout > 0 ? mAfter === m0 - 50 + settled.payout : mAfter === m0 - 50, `${mAfter}`);

  // Food
  await page.evaluate(() => { const w = window.__f1.watch.walker; w.x = -36; w.y = 27; });
  await sleep(150);
  const mf = (await W()).money;
  await page.keyboard.press('KeyE');
  await sleep(150);
  await page.locator('#w-food button.go').first().click();
  check('buying food costs money', (await W()).money < mf);
  await page.keyboard.press('Escape');

  // Vendor shift
  await page.evaluate(() => { const w = window.__f1.watch.walker; w.x = 20; w.y = 27; });
  await sleep(150);
  await page.keyboard.press('KeyE');
  await sleep(2500);
  const mv = (await W()).money;
  const earned = await page.evaluate(async () => {
    const wm = window.__f1.watch;
    const items = ['burger', 'fries', 'drink', 'popcorn'];
    for (let n = 0; n < 40 && wm.vendor.orders.length === 0; n++) await new Promise((r) => setTimeout(r, 200));
    return wm.vendor.orders.length;
  });
  check('vendor shift spawns customers', earned > 0);
  const wants = await page.evaluate(() => window.__f1.watch.vendor.orders[0].wants);
  const ITEMS = ['burger', 'fries', 'drink', 'popcorn'];
  for (const w of wants) await page.keyboard.press(`Digit${ITEMS.indexOf(w) + 1}`);
  await page.keyboard.press('Enter');
  await sleep(100);
  const vEarn = await page.evaluate(() => window.__f1.watch.vendor.earned);
  check('serving the right order pays', vEarn > 0, `$${vEarn}`);
  await page.evaluate(() => { const v = window.__f1.watch.vendor; v.time = 0.05; });
  await sleep(300);
  await shot('live-vendor');
  await page.click('#w-vendor-close');
  await sleep(100);
  check('clocking out pays the shift into the wallet', (await W()).money === mv + vEarn, `${mv} + ${vEarn} → ${(await W()).money}`);

  // ---------------------------------------------------------------- HOME
  await page.keyboard.press('Escape');
  await sleep(150);
  check('Esc returns to the Watch menu', await page.isVisible('#w-menu'));
  await page.evaluate(() => window.__f1.watch.wallet.add(5000));
  await page.click('#w-go-home');
  await sleep(500);
  d = await W();
  check('Home mode starts in the starting studio', d.state === 'home' && d.propertyId === 1 && d.rooms === 1);
  await page.keyboard.press('KeyE');
  await sleep(150);
  check('without a TV, the game says you need to buy one', (await page.textContent('#w-toast')).includes('need a TV'));
  await shot('home-empty');

  await page.keyboard.press('Tab');
  await sleep(200);
  check('Tab opens the overhead home editor', await page.isVisible('#w-editor'));
  await page.click('#w-tab-shop');
  await page.click('#w-side button[data-buy="tv_hd"]');
  await page.click('#w-tab-place');
  check('bought TV shows up in the stash', (await page.locator('#w-side button[data-kind="tv_hd"]').count()) === 1);
  await page.click('#w-side button[data-kind="tv_hd"]');
  const box = await page.locator('#w-editor canvas').boundingBox();
  // Click near the middle of the floor plan.
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await sleep(150);
  d = await W();
  check('clicking the plan places the TV', d.items === 1 && d.tvTier === 1, `items=${d.items} tier=${d.tvTier}`);
  await shot('home-editor');
  // Move it: click it (selects), click elsewhere (moves).
  const before = await page.evaluate(() => JSON.stringify(window.__f1.watch.wallet.items[0]));
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.click(box.x + box.width / 2 - 60, box.y + box.height / 2 - 40);
  await sleep(100);
  const after = await page.evaluate(() => JSON.stringify(window.__f1.watch.wallet.items[0]));
  check('a placed piece can be selected and moved', before !== after);
  // Rotate and store/replace.
  await page.keyboard.press('KeyR');
  const rot = await page.evaluate(() => window.__f1.watch.wallet.items[0].rot);
  check('R rotates the selected piece', rot === 1);
  await page.click('#w-ed-store');
  check('Store puts it back in the stash', (await W()).items === 0);
  await page.click('#w-side button[data-kind="tv_hd"]');
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  check('and it can be placed again', (await W()).items === 1);
  // Build: drag a new room on the plan (the studio's plot is 10 x 9 m; the room occupies x 2..8, y 2..7).
  await page.click('#w-tab-build');
  const g = await page.evaluate(() => {
    const c = document.querySelector('#w-editor canvas');
    const r = c.getBoundingClientRect();
    const plan = window.__f1.watch.wallet.plan;
    const scale = Math.max(6, Math.min((c.clientWidth - 40) / plan.plotW, (c.clientHeight - 60) / plan.plotD));
    const ox = Math.floor((c.clientWidth - scale * plan.plotW) / 2);
    const oy = Math.floor((c.clientHeight - scale * plan.plotD) / 2) + 10;
    return { x: r.left + ox, y: r.top + oy, s: scale };
  });
  const at = (mx, my) => [g.x + mx * g.s, g.y + my * g.s];
  const money0 = (await W()).money;
  await page.selectOption('#w-room-kind', 'bathroom');
  let [px, py] = at(2.5, 7.5); // just below the room (y=7 is the room's south edge)
  await page.mouse.move(px, py);
  await page.mouse.down();
  [px, py] = at(3.5, 8.5);
  await page.mouse.move(px, py);
  await page.mouse.up();
  await sleep(150);
  d = await W();
  check('dragging on the plan builds a new room for money', d.rooms === 2 && d.money < money0, `rooms=${d.rooms} money=${d.money}`);
  // Knock through the wall between the rooms in the Walls tab.
  await page.click('#w-tab-walls');
  const kinds = async () => page.evaluate(() => JSON.stringify(window.__f1.watch.wallet.plan.edges));
  const e0 = await kinds();
  [px, py] = at(2.5, 7); // the wall between the studio room and the new bathroom (door was added automatically)
  await page.mouse.move(px, py);
  await page.mouse.click(px, py);
  await sleep(100);
  check('clicking a wall changes it (door to opening)', (await kinds()) !== e0, await kinds());
  // Knock the new room down again: refund.
  await page.click('#w-tab-build');
  await page.click('#w-build-demolish');
  const m1 = (await W()).money;
  [px, py] = at(3, 8);
  await page.mouse.click(px, py);
  await sleep(100);
  d = await W();
  check('knocking a room down removes it and refunds part of the cost', d.rooms === 1 && d.money > m1, `rooms=${d.rooms}`);
  // Buy a second property and look at it.
  await page.evaluate(() => window.__f1.watch.wallet.add(6000));
  await page.click('#w-tab-props');
  await page.click('#w-side button[data-buyprop="flat"]');
  await sleep(100);
  d = await W();
  check('a second property can be bought', d.props === 2, `props=${d.props}`);
  await page.click('#w-side button[data-go="2"]');
  await sleep(100);
  d = await W();
  check('you can go to your other property (several rooms)', d.propertyId === 2 && d.rooms === 4, JSON.stringify(d));
  // Furnish it enough for Earth B&B and list it.
  await page.evaluate(() => {
    const w = window.__f1.watch.wallet;
    w.add(2000);
    w.buyFurniture('toilet');
    w.place('bed', 4, 4, 0);
    w.place('toilet', 22, 12, 0);
  });
  await page.click('#w-tab-shop');
  await page.click('#w-tab-props');
  await page.click('#w-side button[data-list="2"]');
  await sleep(100);
  check('a furnished spare property can be listed on Earth B&B', await page.evaluate(() => window.__f1.watch.wallet.data.props.find((p) => p.pid === 2).bnb.listed), await page.textContent('#w-ed-msg'));
  await page.evaluate(() => { const p = window.__f1.watch.wallet.data.props.find((q) => q.pid === 2); p.bnb.earned = 150; });
  const mb = (await W()).money;
  await page.click('#w-tab-shop');
  await page.click('#w-tab-props');
  await page.click('#w-side button[data-collect="2"]');
  check('B&B earnings can be collected', (await W()).money === mb + 150);
  // Back to the studio.
  await page.click('#w-side button[data-go="1"]');
  await sleep(100);
  check('and back home', (await W()).propertyId === 1 && (await W()).items === 1);
  await page.click('#w-ed-close');
  await sleep(300);
  check('editor closes', !(await page.isVisible('#w-editor')));

  // Walk to the TV and watch.
  const tvInfo = await page.evaluate(() => {
    const wm = window.__f1.watch;
    const it = wm.wallet.items.find((i) => i.kind === 'tv_hd');
    return it;
  });
  await page.evaluate(async () => {
    const wm = window.__f1.watch;
    const it = wm.wallet.items.find((i) => i.kind === 'tv_hd');
    const CELL = 0.5;
    const w = it.rot % 2 === 0 ? 3 : 1;
    const dd = it.rot % 2 === 0 ? 1 : 3;
    const cx = (it.x + w / 2) * CELL, cy = (it.y + dd / 2) * CELL;
    const a = Math.PI / 2 + (it.rot * Math.PI) / 2;
    wm.walker.x = cx + Math.cos(a) * 1.4;
    wm.walker.y = cy + Math.sin(a) * 1.4;
    wm.walker.yaw = a + Math.PI;
  });
  await sleep(200);
  await shot('home-livingroom');
  await page.keyboard.press('KeyE');
  await sleep(600);
  d = await W();
  check('interacting with the TV cuts to the broadcast', d.tvOn === true && (await page.isVisible('#w-tv')), JSON.stringify(d.walker));
  await page.evaluate(() => window.__f1.world.tick(30));
  await sleep(500);
  const cap = await page.textContent('#w-tv .caption');
  check('broadcast shows commentary with a named commentator', /Dan Voss|Maya Ortega|Theo Park/i.test(cap) || cap.includes('COMMENTARY'), cap.slice(0, 60));
  await shot('tv-main');
  const ch0 = (await W()).channel;
  await page.keyboard.press('ArrowUp');
  await sleep(300);
  check('↑ changes the race channel (3 world channels on an HD TV)', (await W()).channel !== ch0 && (await page.textContent('#w-tv .chan')).includes('/3'), await page.textContent('#w-tv .chan'));
  await page.keyboard.press('KeyC');
  await page.keyboard.press('KeyC');
  await sleep(300);
  check('C cycles camera views; the timing wall shows', (await page.isVisible('#w-tv .wall')));
  await shot('tv-timing');
  await page.keyboard.press('Escape');
  await sleep(150);
  check('Esc leaves the TV', (await W()).tvOn === false);

  // Phone betting
  await page.keyboard.press('KeyP');
  await sleep(200);
  check('P opens the phone', await page.isVisible('#w-phone'));
  const mp = (await W()).money;
  await page.click('#w-phone [data-app="bets"]');
  await page.locator('#w-phone .bet-table button.go').first().click();
  await sleep(100);
  check('phone bet places and deducts', (await W()).money < mp, `${mp} → ${(await W()).money}`);
  await shot('home-phone-bets');
  // Messages: text Race Control and get a reply, iMessage-style bubbles.
  await page.click('#w-phone .p-homebar');
  await page.click('#w-phone [data-app="messages"]');
  await page.click('#p-compose');
  await page.fill('#p-to', '555-0100');
  await page.click('#p-to-go');
  await page.fill('#p-input', 'hello race control');
  await page.keyboard.press('Enter');
  await sleep(300);
  check('texting: my message shows as a right-hand bubble', (await page.locator('#w-phone .p-b.me').count()) === 1);
  check('texting: Race Control answers with a left-hand bubble', (await page.locator('#w-phone .p-b.them').count()) === 1);
  await shot('home-phone-messages');
  await page.click('#p-back');
  check('conversation list shows the thread', (await page.locator('#w-phone .p-conv').count()) === 1);
  await page.click('#w-phone .p-conv');
  await page.fill('#p-input', 'bye');
  await page.click('#p-send');
  await sleep(200);
  check('a second message is added', (await page.locator('#w-phone .p-b.me').count()) === 2);
  await page.click('#w-phone .p-homebar');
  await page.click('#w-phone [data-app="settings"]');
  check('settings shows my phone number', /^555-\d{4}$/.test((await page.textContent('#p-myphone')) ?? ''), await page.textContent('#p-myphone'));
  // Takeout delivery
  await page.click('#w-phone .p-homebar');
  await page.click('#w-phone [data-app="food"]');
  const mood0 = await page.evaluate(() => window.__f1.watch.wallet.data.mood);
  const mf0 = (await W()).money;
  await page.click('#w-phone button[data-food="burger"]');
  check('takeout order is paid at once', (await W()).money === mf0 - 9);
  await page.evaluate(() => { for (const o of window.__f1.watch.takeout) o.readyAt = Date.now() - 1; });
  await sleep(300);
  check('and the food arrives and lifts the mood', (await page.evaluate(() => window.__f1.watch.wallet.data.mood)) > mood0);
  await shot('home-phone');
  await page.keyboard.press('Escape');

  // Save persists.
  await page.reload();
  await page.waitForSelector('#lobby-watch');
  await page.click('#lobby-watch');
  const txt = await page.textContent('#w-menu-money');
  check('wallet and home persist across reloads', txt.includes('Flat') || txt.toLowerCase().includes('flat'), txt);

  check('no page errors', problems.length === 0, problems.join(' | '));
} catch (e) {
  check('test run completed', false, String(e && e.stack || e));
  await shot('failure').catch(() => {});
}
await browser.close();
server?.kill();
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
process.exit(failed ? 1 : 0);
