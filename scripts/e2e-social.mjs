// Two real browsers against the real server: visiting a home by address, seeing each other (name tags, sitting, lying),
// a shared watch-party TV, and texting between two phones. npm run e2e:social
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
  server = spawn(process.execPath, [join(root, 'scripts/dev.mjs')], { env: { ...process.env, PORT: port, WORLD_DATA: join(outDir, 'social-test.json') }, stdio: 'ignore' });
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
const waitFor = async (fn, ms = 6000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (await fn()) return true;
    await sleep(120);
  }
  return false;
};

try {
  const A = await mk('A');
  const B = await mk('B');
  await sleep(1200);
  for (const p of [A, B]) { await p.click('#lobby-watch'); await p.waitForSelector('#w-go-home'); }
  // A furnishes the home (sofa, bed, 4K TV) and publishes it.
  await A.evaluate(() => {
    const w = window.__f1.watch.wallet;
    w.add(9000);
    for (const k of ['sofa', 'bed', 'tv_4k']) w.buyFurniture(k);
    const ok = [w.place('sofa', 6, 10, 2), w.place('bed', 12, 4, 0), w.place('tv_4k', 6, 4, 0)].every(Boolean);
    window.__placed = ok;
  });
  check('A furnished the home', await A.evaluate(() => window.__placed));
  await A.click('#w-go-home');
  await sleep(400);
  await A.evaluate(() => window.__f1.watch.publishResidence());
  const idA = await A.evaluate(() => ({ phone: window.__f1.world.phone, addr: window.__f1.world.address }));
  const idB = await B.evaluate(() => ({ phone: window.__f1.world.phone, addr: window.__f1.world.address }));
  check('two people, two addresses', idA.addr && idB.addr && idA.addr !== idB.addr, JSON.stringify([idA.addr, idB.addr]));
  check('A is placed at their own home address', await waitFor(async () => (await W(A)).place === `home:${idA.addr}`));

  // B goes Home too, then uses the phone's Maps to visit A by address.
  await B.click('#w-go-home');
  await sleep(300);
  await B.keyboard.press('KeyP');
  await B.click('#w-phone [data-app="maps"]');
  await sleep(500);
  const dirHas = await B.evaluate((addr) => [...document.querySelectorAll('#w-phone button[data-visit]')].some((b) => b.dataset.visit === addr), idA.addr);
  check("Maps lists A's home in the directory", dirHas);
  await B.fill('#p-addr', '1 Nowhere Street');
  await B.click('#p-visit');
  await sleep(500);
  check('a wrong address is refused', /No home/.test((await B.textContent('#w-phone .p-view.on .p-err')) ?? ''), await B.textContent('#w-phone .p-view.on .p-err'));
  await B.fill('#p-addr', idA.addr);
  await B.click('#p-visit');
  check("B arrives at A's home", await waitFor(async () => (await W(B)).visiting === idA.addr));
  const bd = await W(B);
  check("B's view uses A's house (their TV tier, A's place)", bd.tvTier === 2 && bd.place === `home:${idA.addr}` && bd.state === 'home', JSON.stringify({ t: bd.tvTier, p: bd.place }));

  // They see each other. Stand them apart, A looking at B.
  await B.evaluate(() => { const wm = window.__f1.watch; wm.walker.x = 4; wm.walker.y = 4.2; });
  await A.evaluate(() => { const wm = window.__f1.watch; wm.walker.x = 7; wm.walker.y = 6.2; wm.walker.yaw = Math.atan2(4.2 - 6.2, 4 - 7); });
  check('A sees B in the room', await waitFor(async () => (await W(A)).crowd.length === 1));
  check('B sees A in the room', await waitFor(async () => (await W(B)).crowd.length === 1));
  await sleep(500);
  const tags = await A.evaluate(() => [...document.querySelectorAll('.w-tag')].filter((t) => t.style.display !== 'none').map((t) => t.textContent));
  await A.screenshot({ path: join(outDir, 'social-A-sees-B.png') });
  check('A shows a name tag over B', tags.length >= 1 && tags[0].length > 0, JSON.stringify(tags));

  // B sits on A's sofa; A sees them sitting.
  const sofaSpot = await B.evaluate(() => {
    const wm = window.__f1.watch;
    const it = wm.visit.items.find((i) => i.kind === 'sofa');
    return { x: (it.x + 3) * 0.5, y: (it.y + 1.5) * 0.5 };
  });
  await B.evaluate((s) => { const wm = window.__f1.watch; wm.walker.x = s.x; wm.walker.y = s.y + 0.5; }, sofaSpot);
  await sleep(200);
  await B.keyboard.press('KeyF');
  check('B sits on the sofa', await waitFor(async () => (await W(B)).pose === 'sit'));
  check('A sees B sitting', await waitFor(async () => (await W(A)).crowd[0]?.pose === 'sit'));
  await B.keyboard.press('KeyF');
  check('F stands B up again', await waitFor(async () => (await W(B)).pose === 'stand'));
  // B lies on the bed.
  const bedSpot = await B.evaluate(() => {
    const wm = window.__f1.watch;
    const it = wm.visit.items.find((i) => i.kind === 'bed');
    return { x: (it.x + 2) * 0.5, y: (it.y + 3) * 0.5 };
  });
  await B.evaluate((s) => { const wm = window.__f1.watch; wm.walker.x = s.x - 0.2; wm.walker.y = s.y; }, bedSpot);
  await B.keyboard.press('KeyF');
  check('B lies on the bed and A sees it', await waitFor(async () => (await W(B)).pose === 'lie') && (await waitFor(async () => (await W(A)).crowd[0]?.pose === 'lie')));
  await B.screenshot({ path: join(outDir, 'social-B-lying.png') });
  await B.keyboard.press('KeyF');
  await sleep(200);

  // Watch party: A turns on the TV; B joins the same channel; A flips channel and B follows.
  const tvSpotA = await A.evaluate(() => {
    const wm = window.__f1.watch;
    const it = wm.wallet.items.find((i) => i.kind === 'tv_4k');
    return { x: (it.x + 3) * 0.5, y: (it.y + 0.5) * 0.5 + 1.4 };
  });
  await A.evaluate((s) => { const wm = window.__f1.watch; wm.walker.x = s.x; wm.walker.y = s.y; wm.walker.yaw = -Math.PI / 2; }, tvSpotA);
  await sleep(300);
  await A.keyboard.press('KeyE');
  check('A watches TV', await waitFor(async () => (await W(A)).tvOn));
  await A.keyboard.press('ArrowUp');
  await sleep(500);
  const chA = (await W(A)).channel;
  await B.evaluate((s) => { const wm = window.__f1.watch; wm.walker.x = s.x + 0.6; wm.walker.y = s.y; wm.walker.yaw = -Math.PI / 2; }, tvSpotA);
  await sleep(500);
  const prompt = (await W(B)).prompt;
  check('B is invited to the watch party', /watch party/.test(prompt), prompt);
  await B.keyboard.press('KeyE');
  check('B joins and sees the same channel as A', await waitFor(async () => (await W(B)).tvOn && (await W(B)).channel === chA), `${chA} / ${(await W(B)).channel}`);
  await A.keyboard.press('ArrowUp');
  await sleep(300);
  const chA2 = (await W(A)).channel;
  check('when A changes channel B follows', chA2 !== chA && (await waitFor(async () => (await W(B)).channel === chA2)), `${chA2} / ${(await W(B)).channel}`);
  const share = (await W(B)).tvShare;
  check('the server counts two watchers', share.watchers === 2, JSON.stringify(share));
  await B.screenshot({ path: join(outDir, 'social-B-watch-party.png') });
  await A.keyboard.press('Escape');
  await B.keyboard.press('Escape');

  // Texting between the two phones.
  await B.keyboard.press('KeyP');
  await B.click('#w-phone [data-app="messages"]');
  await B.click('#p-compose');
  await B.fill('#p-to', idA.phone);
  await B.click('#p-to-go');
  await B.fill('#p-input', 'nice house!');
  await B.keyboard.press('Enter');
  check('A receives the text from B', await waitFor(async () => (await A.evaluate(() => window.__f1.world.inbox.some((m) => m.body === 'nice house!' && m.from === window.__f1.world.inbox.at(-1).from)))), '');
  await A.keyboard.press('KeyP');
  await A.click('#w-phone [data-app="messages"]');
  check("A's phone shows an unread conversation from B's number", (await A.locator(`#w-phone .p-conv[data-with="${idB.phone}"]`).count()) === 1);
  await A.click(`#w-phone .p-conv[data-with="${idB.phone}"]`);
  await A.fill('#p-input', 'thanks, come again');
  await A.keyboard.press('Enter');
  check('B receives the reply', await waitFor(async () => (await B.locator('#w-phone .p-b.them').count()) === 1));
  await B.screenshot({ path: join(outDir, 'social-B-text.png') });
  await B.keyboard.press('Escape');

  // Leaving: B goes to the stands and is no longer in A's home.
  await B.keyboard.press('Escape');
  await sleep(200);
  await B.evaluate(() => window.__f1.watch.ui.onLive());
  check("B is no longer in A's home", await waitFor(async () => (await W(A)).crowd.length === 0));
} catch (e) {
  check('test run completed', false, String(e.stack ?? e).split('\n').slice(0, 4).join(' | '));
}
check('no page errors', problems.length === 0, problems.slice(0, 3).join(' | '));
await browser.close();
server?.kill();
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
process.exit(failed ? 1 : 0);
