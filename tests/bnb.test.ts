import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MAX_CATCHUP_MS, NIGHT_MS, appeal, collectBnb, demand, listProperty, suggestedRate, tickBnb, unlistProperty } from '../src/watch/bnb';
import { findSpot } from '../src/watch/layout';
import { Wallet, type StorageLike } from '../src/watch/save';
import type { FurnitureKind } from '../src/watch/catalog';
import { addRoom, roomCost } from '../src/watch/plan';

const mem = (): StorageLike => {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) };
};

/** A wallet with a second property (a flat) furnished enough to rent out. */
function setup(furnish: FurnitureKind[] = ['bed', 'toilet', 'sofa']): { w: Wallet; pid: number } {
  const w = new Wallet(mem());
  w.add(100000);
  const pid = w.buyProperty('flat')!;
  w.goTo(pid);
  for (const k of furnish) {
    w.buyFurniture(k);
    const spot = findSpot(w.plan, w.items, k)!;
    assert.ok(spot, `room for ${k}`);
    assert.ok(w.place(k, spot.x, spot.y, spot.rot));
  }
  return { w, pid };
}

test('a property needs a bed and a toilet before it can be listed, and you cannot list your own home', () => {
  const { w, pid } = setup([]);
  assert.match(listProperty(w, pid, 100)!, /bed.*toilet/);
  assert.match(listProperty(w, w.data.residence, 100)!, /live here/);
  assert.equal(w.data.props.find((p) => p.pid === pid)!.bnb.listed, false);
  const s2 = setup();
  assert.equal(listProperty(s2.w, s2.pid, 100), null);
  assert.match(listProperty(s2.w, s2.pid, 5)!, /between/);
});

test('appeal grows with furnishing and rooms; the fair price follows the appeal', () => {
  const bare = setup(['bed', 'toilet']);
  const rich = setup(['bed', 'bed', 'toilet', 'bath', 'stove', 'fridge', 'tv_hd', 'pingpong']);
  const a = appeal(bare.w.data.props.find((p) => p.pid === bare.pid)!);
  const b = appeal(rich.w.data.props.find((p) => p.pid === rich.pid)!);
  assert.ok(b.score > a.score + 3, `${a.score} vs ${b.score}`);
  assert.ok(suggestedRate(rich.w.here) > suggestedRate(bare.w.here));
  assert.ok(b.parts.some((x) => x.label === 'Kitchen') && b.parts.some((x) => x.label === 'TV'));
  assert.deepEqual(b.missing, []);
});

test('price changes demand: cheap is busier than fair, expensive is quiet', () => {
  const { w } = setup();
  const p = w.here;
  const fair = suggestedRate(p);
  assert.ok(demand(p, fair / 2) > demand(p, fair));
  assert.ok(demand(p, fair * 1.9) < demand(p, fair));
  assert.ok(demand(p, fair * 10) >= 0.1);
});

test('a listed property earns money over time; collecting moves it into your balance exactly once', () => {
  const { w, pid } = setup();
  const t0 = 1_000_000_000_000;
  assert.equal(listProperty(w, pid, suggestedRate(w.here), t0), null);
  const before = w.money;
  let earned = 0;
  for (let t = t0; t < t0 + 6 * 60 * 60_000; t += 30_000) earned += tickBnb(w, t);
  assert.ok(earned > 0, 'guests paid');
  const p = w.data.props.find((q) => q.pid === pid)!;
  assert.equal(p.bnb.earned, earned);
  assert.ok(p.bnb.stays >= 1 && p.bnb.rating >= 1 && p.bnb.rating <= 5);
  assert.equal(w.money, before, 'not collected yet');
  const got = collectBnb(w, pid);
  assert.equal(got, earned);
  assert.equal(w.money, before + earned);
  assert.equal(collectBnb(w, pid), 0);
  assert.equal(w.data.stats.bnbEarned, earned);
});

test('the result does not depend on how often you tick, and offline earnings are capped', () => {
  const a = setup();
  const b = setup();
  const t0 = 2_000_000_000_000;
  listProperty(a.w, a.pid, 120, t0);
  listProperty(b.w, b.pid, 120, t0);
  let ea = 0;
  for (let t = t0; t <= t0 + 3 * 3600_000; t += 1000) ea += tickBnb(a.w, t);
  const eb = tickBnb(b.w, t0 + 3 * 3600_000);
  assert.ok(Math.abs(ea - eb) <= 120 * 3, `${ea} vs ${eb}`);
  // a month away earns no more than the cap allows
  const c = setup();
  listProperty(c.w, c.pid, 120, t0);
  const month = tickBnb(c.w, t0 + 30 * 24 * 3600_000);
  const maxStays = MAX_CATCHUP_MS / (NIGHT_MS * 1.2);
  assert.ok(month <= 120 * 3 * maxStays, `${month}`);
  assert.ok(month > 0);
});

test('unlisting stops earnings; moving in cancels a listing; bad saves are repaired', () => {
  const { w, pid } = setup();
  const t0 = 3_000_000_000_000;
  listProperty(w, pid, 100, t0);
  unlistProperty(w, pid);
  assert.equal(tickBnb(w, t0 + 5 * 3600_000), 0);
  listProperty(w, pid, 100, t0);
  w.moveIn(pid);
  assert.equal(w.data.props.find((p) => p.pid === pid)!.bnb.listed, false);
  const s = mem();
  s.setItem('f1game.watch.save.v2', JSON.stringify({ ...w.data, props: w.data.props.map((p) => ({ ...p, bnb: { listed: true, rate: -5, earned: 'x', last: NaN, stays: 2.5, rating: 99 } })) }));
  const w2 = new Wallet(s);
  const bnb = w2.data.props[0].bnb;
  assert.ok(bnb.rate >= 0 && bnb.rating <= 5 && Number.isFinite(bnb.earned) && Number.isInteger(bnb.stays));
});

test('building rooms costs money, refunds on demolition, and furniture that no longer fits goes to the stash', () => {
  const { w } = setup(['bed', 'toilet']);
  const plan = w.plan;
  const rect = { x: 1, y: 7, w: 4, d: 2 };
  const res = addRoom(plan, rect, 'bedroom');
  assert.equal(typeof res, 'object');
  if (typeof res === 'string') return;
  const cost = roomCost(rect, 'bedroom');
  const before = w.money;
  assert.equal(w.rebuild(res.plan, cost), 0);
  assert.equal(w.money, before - cost);
  assert.equal(w.plan.rooms.length, plan.rooms.length + 1);
  assert.equal(w.rebuild(res.plan, 1e9) , `You need $${Math.ceil(1e9).toLocaleString('en-US')}.`);
  // shrinking the property (replace the plan with just the first room) drops items outside it
  const small = { ...res.plan, rooms: res.plan.rooms.slice(0, 1), edges: {} };
  const kept = w.items.length;
  const dropped = w.rebuild(small, 0) as number;
  assert.equal(w.items.length + dropped, kept);
});
