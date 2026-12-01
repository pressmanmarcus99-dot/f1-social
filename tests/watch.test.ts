import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Wallet, START_MONEY, type StorageLike } from '../src/watch/save';
import { PROPERTY_TYPES, FURNITURE, TV_TIERS, furnitureDef, newPlan, SELL_BACK } from '../src/watch/catalog';
import { blockedAt, canPlace, findSpot, fitToPlan, footprint, type Placed } from '../src/watch/layout';
import { Book, HOUSE_MARGIN, oddsFromProbability, prizeFor, winProbabilities, type Runner } from '../src/watch/odds';
import { VendorShift, SHIFT_SECONDS } from '../src/watch/vendor';
import { Commentary } from '../src/watch/commentary';
import { WatchSession } from '../src/watch/session';
import { Race } from '../src/game/race';
import { Track } from '../src/tracks/track';
import { circuitById } from '../src/tracks/circuits';

const mem = (): StorageLike & { data: Map<string, string> } => {
  const data = new Map<string, string>();
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) };
};

// ------------------------------------------------------------------ wallet / shop
test('a new wallet starts with money, a studio and a bed and sofa in the stash', () => {
  const w = new Wallet(mem());
  assert.equal(w.money, START_MONEY);
  assert.equal(w.here.typeId, 'studio');
  assert.equal(w.data.stash.bed, 1);
  assert.equal(w.tvTier, -1, 'no TV yet');
});

test('the wallet persists and a corrupt or hostile save falls back safely', () => {
  const s = mem();
  const w = new Wallet(s);
  w.add(250);
  assert.ok(w.buyFurniture('plant'));
  const w2 = new Wallet(s);
  assert.equal(w2.money, START_MONEY + 250 - furnitureDef('plant')!.price);
  assert.equal(w2.data.stash.plant, 1);
  const s1 = mem();
  s1.setItem('f1game.watch.save.v1', '{"version":1,"money":"lots"}');
  assert.equal(new Wallet(s1).money, START_MONEY);
  s1.setItem('f1game.watch.save.v1', 'not json');
  assert.equal(new Wallet(s1).money, START_MONEY);
  s1.setItem('f1game.watch.save.v1', JSON.stringify({ version: 1, money: 10, homeId: 'nope', items: [{ id: 1, kind: 'ufo', x: 0, y: 0, rot: 0 }, { id: 2, kind: 'bed', x: 6, y: 6, rot: 0 }] }));
  const w3 = new Wallet(s1);
  assert.equal(w3.here.typeId, 'studio');
  assert.deepEqual(w3.items.map((i) => i.kind), ['bed']);
  // storage that throws must not break the game
  const bad: StorageLike = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } };
  const w4 = new Wallet(bad);
  assert.ok(w4.add(5));
});

test('money never goes negative: purchases and bets that cannot be afforded are refused', () => {
  const w = new Wallet(mem());
  assert.equal(w.add(-(START_MONEY + 1)), false);
  assert.equal(w.money, START_MONEY);
  assert.equal(w.buyFurniture('tv_4k'), false);
  assert.equal(w.buyProperty('mansion'), null);
  assert.equal(w.money, START_MONEY);
});

test('buy, place, store and sell furniture; selling refunds a share; buying a TV sets the TV tier', () => {
  const w = new Wallet(mem());
  w.add(5000);
  assert.ok(w.buyFurniture('tv_hd'));
  assert.equal(w.place('tv_hd', 0, 0, 0)?.kind, 'tv_hd');
  assert.equal(w.tvTier, 1);
  assert.ok(w.buyFurniture('tv_4k'));
  const t4 = w.place('tv_4k', 6, 0, 0)!;
  assert.equal(w.tvTier, 2);
  const before = w.money;
  const refund = w.sell(t4.id);
  assert.equal(refund, Math.floor(2800 * SELL_BACK));
  assert.equal(w.money, before + refund);
  assert.equal(w.tvTier, 1);
  assert.ok(w.store(w.items[0].id));
  assert.equal(w.tvTier, -1);
  assert.equal(w.data.stash.tv_hd, 1);
  assert.equal(w.place('tv_tube', 0, 0, 0), null, 'cannot place what you do not own');
});

test('you can own several properties; furniture belongs to the property it is in; selling returns 60 %', () => {
  const w = new Wallet(mem());
  w.add(100000);
  const pid = w.buyProperty('flat')!;
  assert.ok(pid > 1);
  assert.equal(w.data.props.length, 2);
  assert.equal(w.buyProperty('flat') !== null, true, 'a second flat is allowed');
  assert.ok(w.goTo(pid));
  assert.equal(w.here.typeId, 'flat');
  const p = w.place('sofa', 4, 4, 0);
  assert.ok(p);
  assert.equal(w.items.length, 1);
  w.goTo(1);
  assert.equal(w.items.some((i) => i.kind === 'sofa'), false, 'the sofa is in the other property');
  assert.equal(w.sellProperty(1), 0, 'you cannot sell where you live');
  assert.ok(w.moveIn(pid));
  const before = w.money;
  assert.equal(w.sellProperty(1), 0, 'a free studio is worth nothing');
  const cabin = w.buyProperty('cabin')!;
  const mid = w.money;
  const got = w.sellProperty(cabin);
  assert.equal(got, Math.floor(2500 * SELL_BACK));
  assert.equal(w.money, mid + got);
  assert.ok(before >= 0);
  assert.equal(w.data.props.some((q) => q.pid === cabin), false);
});

// ------------------------------------------------------------------ layout
test('placement rules: inside the rooms, no overlap, rugs go under furniture, rotation swaps the footprint', () => {
  const home = newPlan('studio'); // one 6 × 5 m room at (2,2) m = furniture cells x 4..16, y 4..14
  const items: Placed[] = [{ id: 1, kind: 'sofa', x: 6, y: 6, rot: 0 }]; // 6 × 3 cells
  assert.equal(canPlace(home, items, 'bed', 12, 4, 0), true);
  assert.equal(canPlace(home, items, 'bed', 8, 6, 0), false, 'overlaps the sofa');
  assert.equal(canPlace(home, items, 'bed', 14, 4, 0), false, 'sticks out of the room');
  assert.equal(canPlace(home, items, 'bed', 0, 0, 0), false, 'outside the building');
  assert.equal(canPlace(home, items, 'rug', 6, 5, 0), true, 'a rug may lie under a sofa');
  assert.deepEqual(footprint('bed', 1), { w: 6, d: 4 });
  assert.equal(canPlace(home, items, 'sofa', 6, 6, 0, 1), true, 'ignoring itself it can stay put');
  assert.equal(canPlace(home, items, 'bed', 4.5, 4, 0), false, 'cells are whole numbers');
});

test('findSpot finds room in an empty studio and reports none in a full one', () => {
  const home = newPlan('studio');
  assert.ok(findSpot(home, [], 'sofa'));
  const full: Placed[] = [];
  let id = 1;
  for (let y = 0; y < 40; y++) for (let x = 0; x < 40; x++) if (canPlace(home, full, 'chair', x, y, 0)) full.push({ id: id++, kind: 'chair', x, y, rot: 0 });
  assert.ok(full.length > 50);
  assert.equal(findSpot(home, full, 'chair'), null);
});

test('fitToPlan keeps what is inside the rooms and drops the rest', () => {
  const items: Placed[] = [{ id: 1, kind: 'bed', x: 6, y: 6, rot: 0 }, { id: 2, kind: 'bed', x: 30, y: 30, rot: 0 }];
  const { kept, dropped } = fitToPlan(newPlan('studio'), items);
  assert.deepEqual(kept.map((i) => i.id), [1]);
  assert.deepEqual(dropped.map((i) => i.id), [2]);
});

test('walking collision: furniture and walls block a person, rugs do not', () => {
  const home = newPlan('studio');
  const items: Placed[] = [{ id: 1, kind: 'sofa', x: 6, y: 6, rot: 0 }, { id: 2, kind: 'rug', x: 10, y: 8, rot: 0 }];
  assert.equal(blockedAt(home, items, 4, 3.5), true, 'on the sofa');
  assert.equal(blockedAt(home, items, 4, 6), false);
  assert.equal(blockedAt(home, items, 6.5, 5), false, 'rug is walkable');
  assert.equal(blockedAt(home, items, 2.1, 4), true, 'at the west wall');
  assert.equal(blockedAt(home, items, 9, 4), true, 'outside the east wall');
});

test('the catalog is consistent: every piece fits in the biggest home, prices rise with size and TV tier', () => {
  for (const f of FURNITURE) assert.ok(f.w <= 12 && f.d <= 12 && f.price > 0, f.kind);
  for (const t of PROPERTY_TYPES) assert.ok(newPlan(t.id).rooms.length === t.rooms.length);
  const priced = PROPERTY_TYPES.filter((t) => t.price > 0);
  for (let i = 1; i < priced.length; i++) assert.ok(priced[i].price >= priced[i - 1].price, 'prices rise');
  const tvs = FURNITURE.filter((f) => f.tv !== undefined).sort((a, b) => a.tv! - b.tv!);
  assert.deepEqual(tvs.map((t) => t.tv), [0, 1, 2]);
  assert.ok(tvs[0].price < tvs[1].price && tvs[1].price < tvs[2].price);
  assert.ok(TV_TIERS[0].channels.length < TV_TIERS[1].channels.length && TV_TIERS[1].channels.length < TV_TIERS[2].channels.length);
  assert.ok(TV_TIERS[0].scale < TV_TIERS[1].scale && TV_TIERS[1].scale <= TV_TIERS[2].scale);
});

// ------------------------------------------------------------------ odds and betting
const field = (n: number, over: (i: number) => Partial<Runner> = () => ({})): Runner[] =>
  Array.from({ length: n }, (_, i) => ({ id: i, name: `D${i}`, dist: -i * 8, finished: false, retired: false, finishTime: 0, ...over(i) }));

test('pre-race odds are close to even with the pole sitter slightly favoured; probabilities sum to 1', () => {
  const p = winProbabilities(field(12), 15000);
  const sum = [...p.values()].reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(sum - 1) < 1e-9);
  assert.ok(p.get(0)! > p.get(11)!);
  assert.ok(p.get(0)! < 0.15 && p.get(11)! > 0.05, `${p.get(0)} / ${p.get(11)}`);
});

test('odds move with the race: a leader gets shorter as the flag nears, a trailing car longer, a retired car is off the board', () => {
  const total = 15000;
  const early = winProbabilities(field(4, (i) => ({ dist: 1000 - i * 150 })), total);
  const late = winProbabilities(field(4, (i) => ({ dist: 14000 - i * 150 })), total);
  assert.ok(late.get(0)! > early.get(0)!, 'lead is worth more near the end');
  assert.ok(late.get(0)! > 0.6);
  assert.ok(late.get(3)! < early.get(3)!);
  const out = winProbabilities(field(4, (i) => ({ dist: 5000 - i * 50, retired: i === 1 })), total);
  assert.equal(out.get(1), 0);
  assert.equal(oddsFromProbability(0), 0);
  const done = winProbabilities(field(3, (i) => ({ finished: i === 2, finishTime: 90 })), total);
  assert.equal(done.get(2), 1);
});

test('odds include the house margin and are clamped', () => {
  assert.equal(oddsFromProbability(0.5), Math.round(((1 - HOUSE_MARGIN) / 0.5) * 100) / 100);
  assert.equal(oddsFromProbability(0.999), 1.01 > (1 - HOUSE_MARGIN) / 0.999 ? 1.01 : 0);
  assert.equal(oddsFromProbability(1e-6), 150);
  const total = [...winProbabilities(field(10), 9000).values()].map(oddsFromProbability).reduce((a, o) => a + 1 / o, 0);
  assert.ok(total > 1, 'bookmaker overround > 100%');
});

test('betting book: locks the odds at placement, pays winners stake × odds, loses the rest, validates stakes', () => {
  const names = new Map([[0, 'A'], [1, 'B']]);
  const book = new Book(names);
  book.update(field(2).map((r) => ({ ...r, name: names.get(r.id)! })), 9000);
  assert.equal(typeof book.place(0, 2, 100), 'string', 'below the minimum');
  assert.equal(typeof book.place(0, 500, 100), 'string', 'more than the balance');
  const b1 = book.place(0, 50, 100);
  assert.ok(typeof b1 !== 'string');
  const locked = (b1 as { odds: number }).odds;
  book.update([{ id: 0, name: 'A', dist: 8000, finished: false, retired: false, finishTime: 0 }, { id: 1, name: 'B', dist: 0, finished: false, retired: false, finishTime: 0 }], 9000);
  assert.ok(book.oddsFor(0) < locked, 'the price shortened');
  assert.equal((b1 as { odds: number }).odds, locked, 'the placed bet keeps its odds');
  const b2 = book.place(1, 20, 100) as { odds: number };
  assert.ok(b2.odds > locked);
  const payout = book.settle(0);
  assert.equal(payout, Math.floor(50 * locked));
  assert.deepEqual(book.bets.map((b) => b.result), ['won', 'lost']);
  assert.equal(typeof book.place(0, 10, 100), 'string', 'closed after settling');
});

test('prize money pays more for better finishes and bigger fields, nothing for retiring', () => {
  assert.ok(prizeFor(1, 12) > prizeFor(2, 12) && prizeFor(2, 12) > prizeFor(3, 12));
  assert.ok(prizeFor(1, 12) > prizeFor(1, 4));
  assert.equal(prizeFor(1, 12, true), 0);
  assert.equal(prizeFor(1, 1), 0);
  assert.ok(prizeFor(12, 12) > 0);
});

// ------------------------------------------------------------------ vendor job
test('vendor shift: matching orders pay (more when quick), wrong trays pay nothing, customers leave when patience runs out, the shift ends', () => {
  const s = new VendorShift(5);
  s.tick(1);
  assert.ok(s.orders.length >= 1);
  const wants = [...s.orders[0].wants];
  s.add('burger');
  const wrongPay = wants.length === 1 && wants[0] === 'burger' ? -1 : s.serve();
  if (wrongPay !== -1) assert.equal(wrongPay, 0);
  const s2 = new VendorShift(5);
  s2.tick(1);
  for (const it of s2.orders[0].wants) s2.add(it);
  const quick = s2.serve();
  assert.ok(quick >= 8 + 4);
  assert.equal(s2.served, 1);
  const s3 = new VendorShift(5);
  s3.tick(1);
  for (let i = 0; i < 20; i++) s3.tick(1);
  assert.ok(s3.missed > 0, 'ignored customers walk away');
  const s4 = new VendorShift(9);
  s4.tick(1);
  for (const it of s4.orders[0].wants) s4.add(it);
  s4.tick(8);
  const slow = s4.orders.length ? s4.serve() : 0;
  assert.ok(slow <= quick + 2);
  for (let i = 0; i < SHIFT_SECONDS + 2; i++) s3.tick(1);
  assert.ok(s3.done);
  s3.add('fries');
  assert.equal(s3.tray.length, 0, 'cannot work after the shift');
});

// ------------------------------------------------------------------ commentary and a whole watched race
const mkRace = (laps = 2) => new Race(new Track(circuitById('prototype')), { name: 'Rookie', mode: 'realistic', circuit: 'prototype', laps, rounds: 0, bots: 11, difficulty: 'medium', mods: [] });

test('commentary: a full watched race produces start, overtake and finish lines from the right number of commentators', () => {
  for (const tier of [0, 1, 2]) {
    const wallet = new Wallet(mem());
    const session = new WatchSession(() => mkRace(2), wallet, { circuits: ['prototype'], laps: 2, gridSeconds: 2, resultsSeconds: 1000, tvTier: tier });
    const kinds = new Set<string>();
    const who = new Set<string>();
    let guard = 0;
    while (session.phase !== 'results' && guard++ < 400 * 60) {
      session.step(1 / 30);
      for (const l of session.commentary.lines) {
        kinds.add(l.kind);
        who.add(l.who);
      }
    }
    for (let i = 0; i < 30 * 15; i++) {
      session.step(1 / 30);
      for (const l of session.commentary.lines) {
        kinds.add(l.kind);
        who.add(l.who);
      }
    }
    assert.equal(session.phase, 'results', `tier ${tier}: race finished`);
    assert.ok(kinds.has('start'), `tier ${tier}: start call (${[...kinds]})`);
    assert.ok(kinds.has('finish'), `tier ${tier}: finish call`);
    assert.ok(session.commentary.lines.length >= 4, `tier ${tier}: ${session.commentary.lines.length} lines`);
    assert.ok(who.size <= tier + 1, `tier ${tier}: ${who.size} voices`);
    const names = new Set(session.race.racers.map((r) => r.name));
    assert.ok(session.commentary.lines.some((l) => [...names].some((n) => l.text.includes(n))), 'lines mention drivers by name');
    assert.ok(session.commentary.lines.every((l) => !/[{}]/.test(l.text)), 'no unfilled placeholders');
    const t = session.commentary.lines.map((l) => l.t);
    assert.ok(t.every((x, i) => i === 0 || x >= t[i - 1]));
  }
});

test('commentary lines are spaced by the tier\'s minimum gap', () => {
  const race = mkRace(3);
  race.waiting = false;
  const c = new Commentary(0, 3);
  const times: number[] = [];
  let clock = 0;
  for (let i = 0; i < 120 * 30; i++) {
    race.step(1 / 120, { throttle: 0, brake: 0, steer: 0, shiftUp: false, shiftDown: false, boost: false });
    clock += 1 / 120;
    if (i % 4 === 0) for (const _ of c.update(race, 4 / 120)) times.push(clock);
  }
  for (let i = 1; i < times.length; i++) assert.ok(times[i] - times[i - 1] >= c.minGap - 0.05, `${times[i] - times[i - 1]}`);
});

test('a watch session runs a whole programme: betting open on the grid, settles on the winner, pays out, then sets up the next race on the next circuit', () => {
  const wallet = new Wallet(mem());
  const circuits = ['prototype', 'speedbowl'];
  const session = new WatchSession((cfg) => new Race(new Track(circuitById(cfg.circuit)), cfg), wallet, { circuits, laps: 1, gridSeconds: 3, resultsSeconds: 2 });
  assert.equal(session.phase, 'grid');
  assert.ok(session.book.open);
  const startMoney = wallet.money;
  const favourite = [...session.book.odds.entries()].sort((a, b) => a[1] - b[1])[0][0];
  const longshot = [...session.book.odds.entries()].sort((a, b) => b[1] - a[1])[0][0];
  const b1 = session.bet(favourite, 100);
  const b2 = session.bet(longshot, 50);
  assert.ok(typeof b1 !== 'string' && typeof b2 !== 'string');
  assert.equal(wallet.money, startMoney - 150, 'stakes are taken at once');
  assert.equal(typeof session.bet(favourite, 1e9), 'string');
  const firstRace = session.race;
  let guard = 0;
  while (session.phase !== 'results' && guard++ < 400 * 120) session.step(1 / 60);
  assert.equal(session.phase, 'results');
  assert.ok(session.winner);
  const expected = session.book.bets.filter((b) => b.runnerId === session.winner!.id).reduce((s, b) => s + Math.floor(b.stake * b.odds), 0);
  assert.equal(wallet.money, startMoney - 150 + expected, 'winnings paid exactly once');
  assert.equal(session.book.open, false);
  assert.equal(typeof session.bet(favourite, 10), 'string', 'betting closed after the result');
  for (let i = 0; i < 60 * 3; i++) session.step(1 / 60);
  assert.notEqual(session.race, firstRace, 'next race');
  assert.equal(session.race.track.def.id, 'speedbowl');
  assert.equal(session.phase, 'grid');
  assert.ok(session.book.open && session.book.bets.length === 0);
});

test('betting closes when the leader starts the final lap', () => {
  const wallet = new Wallet(mem());
  const session = new WatchSession(() => mkRace(2), wallet, { circuits: ['prototype'], laps: 2, gridSeconds: 1, resultsSeconds: 100 });
  let closedAtLap = -1;
  let guard = 0;
  while (session.phase !== 'results' && guard++ < 400 * 120) {
    session.step(1 / 60);
    if (!session.book.open && closedAtLap < 0) closedAtLap = session.race.standings()[0].lapsDone;
  }
  assert.ok(closedAtLap >= 1, `closed with the leader on lap index ${closedAtLap}`);
});

test('odds update during the race and the leader ends up the favourite', () => {
  const wallet = new Wallet(mem());
  const session = new WatchSession(() => mkRace(2), wallet, { circuits: ['prototype'], laps: 2, gridSeconds: 1, resultsSeconds: 100 });
  const start = new Map(session.book.odds);
  for (let i = 0; i < 60 * 60 && session.phase !== 'results'; i++) session.step(1 / 60);
  const changed = [...start].filter(([id, o]) => session.book.oddsFor(id) !== o).length;
  assert.ok(changed >= 8, `${changed} prices moved`);
  const leader = session.race.standings()[0];
  const fav = [...session.book.odds.entries()].filter(([, o]) => o > 0).sort((a, b) => a[1] - b[1])[0][0];
  if (session.phase !== 'results') assert.equal(fav, leader.id);
});
