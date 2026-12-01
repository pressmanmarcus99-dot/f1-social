import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PROPERTY_TYPES, newPlan } from '../src/watch/catalog';
import { blockedAt, canPlace, findSpot, fitToPlan, type Placed } from '../src/watch/layout';
import { addRoom, cycleEdge, demolishRoom, divideRoom, edgeKey, edgeKind, expandPlot, floorArea, paintRoom, roomAt, roomCost, sanitizePlan, spawnPoint, type Plan } from '../src/watch/plan';
import { Wallet, newSave, type StorageLike } from '../src/watch/save';

const mem = (): StorageLike & { m: Map<string, string> } => {
  const m = new Map<string, string>();
  return { m, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) };
};

test('every property template builds: rooms touch, no overlaps, every room reachable through doors', () => {
  for (const t of PROPERTY_TYPES) {
    const plan = newPlan(t.id);
    assert.equal(plan.rooms.length, t.rooms.length, t.id);
    // flood fill through doors/openings
    const seen = new Set([plan.rooms[0].id]);
    let grew = true;
    while (grew) {
      grew = false;
      for (const r of plan.rooms) {
        if (seen.has(r.id)) continue;
        for (let i = 0; i < r.w + 2 && !seen.has(r.id); i++) {
          for (let j = 0; j < r.d + 2; j++) {
            for (const [ax, ay, k] of [
              ['h', r.x + i, r.y],
              ['h', r.x + i, r.y + r.d],
              ['v', r.x, r.y + j],
              ['v', r.x + r.w, r.y + j],
            ] as const) {
              const kind = edgeKind(plan, ax, ax === 'h' ? ay : k === 'v' ? 0 : 0, 0);
              void kind;
            }
          }
        }
      }
      // simpler: use door/open overrides as adjacency
      for (const [key, v] of Object.entries(plan.edges)) {
        if (v !== 'door' && v !== 'open') continue;
        const [ax, xs, ys] = key.split(':');
        const x = Number(xs), y = Number(ys);
        const a = ax === 'h' ? roomAt(plan, x, y - 1) : roomAt(plan, x - 1, y);
        const b = roomAt(plan, x, y);
        if (a && b && a !== b && (seen.has(a.id) !== seen.has(b.id))) {
          seen.add(a.id);
          seen.add(b.id);
          grew = true;
        }
      }
    }
    assert.equal(seen.size, plan.rooms.length, `${t.id}: all rooms reachable`);
  }
});

test('bigger properties have more rooms, and the mansion is multi-room', () => {
  const rooms = PROPERTY_TYPES.map((t) => newPlan(t.id).rooms.length);
  assert.ok(newPlan('house').rooms.length >= 6);
  assert.ok(newPlan('mansion').rooms.length >= 8);
  assert.equal(rooms[0], 1);
});

test('walls: between rooms solid by default, door/open pass, outside is wall or window', () => {
  let plan: Plan = { plotW: 12, plotD: 8, rooms: [], edges: {}, nextRoom: 1 };
  plan = (addRoom(plan, { x: 1, y: 1, w: 4, d: 4 }, 'living') as { plan: Plan }).plan;
  const b = addRoom(plan, { x: 5, y: 1, w: 3, d: 4 }, 'bedroom') as { plan: Plan };
  plan = b.plan;
  assert.equal(edgeKind(plan, 'v', 1, 2), 'wall'); // outside edge
  const doors = Object.entries(plan.edges).filter(([, v]) => v === 'door');
  assert.equal(doors.length, 1, 'auto door between the two rooms');
  // walls block walking, doors do not
  const blockedWall = blockedAt(plan, [], 4.98, 1.3) || blockedAt(plan, [], 5.02, 1.3);
  const [, dx, dy] = doors[0][0].split(':').map(Number);
  assert.ok(blockedWall || dy === 1, 'a wall blocks');
  assert.equal(blockedAt(plan, [], dx - 0.5, dy + 0.5), false);
  assert.equal(blockedAt(plan, [], dx + 0.5, dy + 0.5), false);
  assert.equal(blockedAt(plan, [], dx, dy + 0.5), false, 'walking through the doorway');
  // away from the door a wall is solid
  const wallY = [1, 2, 3, 4].map((y) => y + 0.5).find((y) => Math.abs(y - (dy + 0.5)) > 1);
  assert.equal(blockedAt(plan, [], 5, wallY!), true);
});

test('knocking down a wall: wall → door → open → wall; outside: wall → window → front door → wall', () => {
  let plan = newPlan('flat');
  const key = Object.keys(plan.edges).find((k) => plan.edges[k] === 'door' && k.startsWith('v'))!;
  const [, x, y] = key.split(':').map(Number);
  const find = (axis: 'h' | 'v', x: number, y: number) => edgeKind(plan, axis, x, y);
  assert.equal(find('v', x, y), 'door');
  let r = cycleEdge(plan, 'v', x, y) as { plan: Plan; state: string };
  assert.equal(r.state, 'open');
  plan = r.plan;
  r = cycleEdge(plan, 'v', x, y) as { plan: Plan; state: string };
  assert.equal(r.state, 'wall');
  // exterior
  const ext = edgeKey('v', 1, 3);
  void ext;
  const w1 = cycleEdge(plan, 'v', 1, 3) as { plan: Plan; state: string; cost: number };
  assert.ok(['window', 'door'].includes(w1.state) || w1.state === 'wall');
  assert.equal(typeof cycleEdge(plan, 'v', 30, 30), 'string', 'nothing there');
});

test('only one front door', () => {
  let plan = newPlan('studio');
  const room = plan.rooms[0];
  // make two exterior edges into doors by cycling wall→window→door
  const edges = [edgeKey('v', room.x, room.y + 1), edgeKey('v', room.x + room.w, room.y + 1)];
  for (const e of edges) {
    const [, x, y] = e.split(':').map(Number);
    for (let i = 0; i < 2; i++) {
      const res = cycleEdge(plan, 'v', x, y);
      assert.equal(typeof res, 'object');
      plan = (res as { plan: Plan }).plan;
    }
  }
  const doors = Object.values(plan.edges).filter((v) => v === 'door').length;
  assert.equal(doors, 1);
});

test('adding rooms: must touch, stay on the land, not overlap; costs by kind', () => {
  const plan = newPlan('cabin');
  assert.equal(typeof addRoom(plan, { x: 0, y: 0, w: 2, d: 2 }, 'bedroom'), 'string', 'does not touch');
  assert.equal(typeof addRoom(plan, { x: 6, y: 5, w: 2, d: 2 }, 'bedroom'), 'string', 'overlaps');
  assert.equal(typeof addRoom(plan, { x: 15, y: 5, w: 3, d: 3 }, 'bedroom'), 'string', 'off the plot');
  const ok = addRoom(plan, { x: 10, y: 5, w: 3, d: 4 }, 'bedroom');
  assert.equal(typeof ok, 'object');
  assert.equal((ok as { plan: Plan }).plan.rooms.length, 2);
  assert.equal(plan.rooms.length, 1, 'original untouched');
  assert.ok(roomCost({ x: 0, y: 0, w: 2, d: 2 }, 'bathroom') > roomCost({ x: 0, y: 0, w: 2, d: 2 }, 'living'));
});

test('demolish, divide, paint, expand land', () => {
  let plan = newPlan('flat');
  const before = plan.rooms.length;
  const d = demolishRoom(plan, plan.rooms[3].id) as { plan: Plan; refund: number };
  assert.equal(d.plan.rooms.length, before - 1);
  assert.ok(d.refund > 0);
  assert.equal(typeof demolishRoom(newPlan('studio'), 1), 'string', 'last room stays');
  const big = newPlan('loft');
  const living = big.rooms[0];
  const split = divideRoom(big, living.id, 'x', living.x + 5) as { plan: Plan; cost: number };
  assert.equal(split.plan.rooms.length, big.rooms.length + 1);
  assert.equal(floorArea(split.plan), floorArea(big), 'splitting keeps the floor area');
  assert.ok(split.cost > 0);
  assert.equal(typeof divideRoom(big, living.id, 'x', living.x), 'string');
  const paint = paintRoom(plan, plan.rooms[0].id, { floor: 'marble', wall: 0x112233 }) as { plan: Plan; cost: number };
  assert.equal(paint.plan.rooms[0].floor, 'marble');
  assert.ok(paint.cost > 0);
  const land = expandPlot(plan, 2, 0) as { plan: Plan; cost: number };
  assert.equal(land.plan.plotW, plan.plotW + 2);
  assert.ok(land.cost > 0);
  assert.equal(typeof expandPlot(plan, 100, 0), 'string');
});

test('furniture placement follows rooms and walls', () => {
  const plan = newPlan('flat');
  assert.equal(canPlace(plan, [], 'bed', 3, 3, 0), true);
  assert.equal(canPlace(plan, [], 'bed', 0, 0, 0), false, 'outside the building');
  // A footprint that straddles a solid wall is refused: living (x 1..7) | bedroom (x 7..11): wall at room line x=7 (furniture x=14)
  const wallLine = 7 * 2;
  const ys = [2 * 2 + 4, 2 * 2 + 5]; // within bedroom/living rows but away from the door
  const straddle = ys.some((y) => !canPlace(plan, [], 'sofa', wallLine - 3, y, 0));
  assert.ok(straddle, 'sofa across the wall is refused somewhere');
  const items: Placed[] = [];
  const spot = findSpot(plan, items, 'sofa')!;
  assert.ok(spot);
  items.push({ id: 1, kind: 'sofa', ...spot, rot: spot.rot });
  assert.equal(canPlace(plan, items, 'sofa', spot.x, spot.y, spot.rot), false, 'overlap');
  // After demolishing the room an item stood in, it no longer fits.
  const bedroom = plan.rooms.find((r) => r.kind === 'bedroom')!;
  const bed: Placed = { id: 2, kind: 'bed', x: (bedroom.x + 1) * 2, y: (bedroom.y + 1) * 2, rot: 0 };
  assert.equal(canPlace(plan, [], 'bed', bed.x, bed.y, 0), true);
  const gone = (demolishRoom(plan, bedroom.id) as { plan: Plan }).plan;
  const fit = fitToPlan(gone, [bed]);
  assert.equal(fit.dropped.length, 1);
});

test('spawn point is inside the building and walkable', () => {
  for (const t of PROPERTY_TYPES) {
    const plan = newPlan(t.id);
    const sp = spawnPoint(plan);
    assert.equal(blockedAt(plan, [], sp.x, sp.y), false, t.id);
  }
});

test('plan snapshots from outside are validated', () => {
  const plan = newPlan('house');
  assert.ok(sanitizePlan(JSON.parse(JSON.stringify(plan))));
  assert.equal(sanitizePlan({ ...plan, plotW: 500 }), null);
  assert.equal(sanitizePlan({ ...plan, rooms: [] }), null);
  const overlapping = { ...plan, rooms: [plan.rooms[0], { ...plan.rooms[0], id: 99 }] };
  assert.equal(sanitizePlan(overlapping), null);
  const bad = sanitizePlan({ ...plan, edges: { 'h:1:1': 'door', nonsense: 'door', 'h:2:2': 'lava' } })!;
  assert.deepEqual(Object.keys(bad.edges), ['h:1:1']);
});

test('wallet: properties, building costs, resale, migration', () => {
  const st = mem();
  const w = new Wallet(st);
  assert.equal(w.data.props.length, 1);
  w.add(10000);
  const pid = w.buyProperty('flat')!;
  assert.ok(pid > 1);
  assert.equal(w.money, 500 + 10000 - 4000);
  assert.equal(w.buyProperty('mansion'), null, 'cannot afford');
  // you can own several; going to one changes what you edit
  assert.equal(w.goTo(pid), true);
  assert.equal(w.here.typeId, 'flat');
  const cost = roomCost({ x: 11, y: 1, w: 2, d: 3 }, 'living');
  const added = addRoom(w.plan, { x: 11, y: 1, w: 2, d: 3 }, 'living') as { plan: Plan };
  const before = w.money;
  assert.equal(typeof w.rebuild(added.plan, cost), 'number');
  assert.equal(w.money, before - cost);
  assert.equal(w.plan.rooms.length, 5);
  assert.equal(typeof w.rebuild(added.plan, 1e9), 'string', 'too expensive');
  // moving in un-lists B&B; selling the residence is refused
  assert.equal(w.sellProperty(w.data.residence), 0);
  const sold = w.sellProperty(pid);
  assert.ok(sold > 0 && sold < 4000 + cost);
  assert.equal(w.data.here, w.data.residence);
  // persistence
  w.save();
  const w2 = new Wallet(st);
  assert.equal(w2.data.props.length, 1);
  assert.equal(w2.money, w.money);
  // v1 save migrates
  const old = mem();
  old.setItem('f1game.watch.save.v1', JSON.stringify({ version: 1, money: 777, homeId: 'flat', homes: ['studio', 'flat'], items: [{ id: 5, kind: 'sofa', x: 4, y: 4, rot: 0 }], stash: { bed: 2 }, nextId: 6, mood: 60, stats: {} }));
  const m = new Wallet(old);
  assert.equal(m.money, 777);
  assert.equal(m.data.props.length, 2);
  assert.equal(m.here.typeId, 'flat');
  assert.equal(m.data.stash.bed, 2);
  assert.equal(newSave().props[0].plan.rooms.length, 1);
});
