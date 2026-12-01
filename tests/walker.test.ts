import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Walker, WALK_SPEED, RUN_SPEED } from '../src/watch/walker';
import { LIVE_BLOCKERS, LIVE_BOUNDS, LIVE_POIS, LIVE_SPAWN, liveFloor, liveFrame, liveToWorld, STAND_RISE, PROMENADE_Z, POI_REACH, tvPose, buildHomeShell, buildFurniture, buildLiveExtras, homeSpawn } from '../src/watch/scenes';
import { blockedAt } from '../src/watch/layout';
import { PROPERTY_TYPES, newPlan, FURNITURE } from '../src/watch/catalog';
import { Track } from '../src/tracks/track';
import { circuitById, CIRCUITS } from '../src/tracks/circuits';

const open = () => false;

test('walker moves at walking and running speed, forward is along the facing direction, strafe is to the right', () => {
  const w = new Walker(0, 0, 0);
  w.step(1, { forward: 1, strafe: 0, turn: 0 }, open);
  assert.ok(Math.abs(w.x - WALK_SPEED) < 1e-9 && Math.abs(w.y) < 1e-9);
  const r = new Walker(0, 0, 0);
  r.step(1, { forward: 1, strafe: 0, turn: 0, run: true }, open);
  assert.ok(Math.abs(r.x - RUN_SPEED) < 1e-9);
  const s = new Walker(0, 0, 0); // facing +x: right is -y
  s.step(1, { forward: 0, strafe: 1, turn: 0 }, open);
  assert.ok(s.y < 0 && Math.abs(s.x) < 1e-9);
  const d = new Walker(0, 0, 0);
  d.step(1, { forward: 1, strafe: 1, turn: 0 }, open);
  assert.ok(Math.abs(Math.hypot(d.x, d.y) - WALK_SPEED) < 1e-9, 'diagonals are not faster');
  const t = new Walker(0, 0, 0);
  t.step(1, { forward: 0, strafe: 0, turn: 1 }, open);
  assert.ok(t.yaw > 0 && !t.moving);
});

test('walker slides along walls and cannot enter blocked space', () => {
  const wall = (x: number) => x > 5;
  const w = new Walker(4.9, 0, Math.PI / 4);
  for (let i = 0; i < 100; i++) w.step(0.05, { forward: 1, strafe: 0, turn: 0 }, (x) => wall(x));
  assert.ok(w.x <= 5 && w.y > 2, `slid along the wall: ${w.x.toFixed(2)}, ${w.y.toFixed(2)}`);
});

test('live stand: floor rises tier by tier to the promenade, spawn and every stall are reachable, stalls block, bounds hold', () => {
  assert.equal(liveFloor(0, 0.5), 0);
  assert.equal(liveFloor(0, 1.5), STAND_RISE);
  assert.ok(liveFloor(0, 10) > liveFloor(0, 5));
  assert.equal(liveFloor(0, 25), PROMENADE_Z);
  assert.ok(LIVE_SPAWN.x >= LIVE_BOUNDS.x0 && LIVE_SPAWN.y >= LIVE_BOUNDS.y0 && LIVE_SPAWN.y <= LIVE_BOUNDS.y1);
  const free = (x: number, y: number) => !(x < LIVE_BOUNDS.x0 || x > LIVE_BOUNDS.x1 || y < LIVE_BOUNDS.y0 || y > LIVE_BOUNDS.y1 || LIVE_BLOCKERS.some((r) => x > r.x0 - 0.3 && x < r.x1 + 0.3 && y > r.y0 - 0.3 && y < r.y1 + 0.3));
  for (const p of LIVE_POIS) {
    // Stand in front of the counter, within reach.
    assert.ok(free(p.x, p.y - 1.8), `${p.id}: spot in front of the counter is free`);
    assert.ok(Math.hypot(0, 1.8) < POI_REACH);
    assert.ok(!free(p.x, p.y + 0.5), `${p.id}: counter blocks`);
  }
  // Walk from the spawn to each stall with the walker and the same collision test.
  for (const p of LIVE_POIS) {
    const w = new Walker(LIVE_SPAWN.x, LIVE_SPAWN.y, LIVE_SPAWN.yaw);
    for (let i = 0; i < 2000; i++) {
      const dx = p.x - w.x;
      const dy = p.y - 1.8 - w.y;
      if (Math.hypot(dx, dy) < 0.4) break;
      const want = Math.atan2(dy, dx);
      let da = want - w.yaw;
      while (da > Math.PI) da -= 2 * Math.PI;
      while (da < -Math.PI) da += 2 * Math.PI;
      w.step(0.05, { forward: Math.abs(da) < 0.4 ? 1 : 0, strafe: 0, turn: Math.sign(da) * Math.min(1, Math.abs(da)) }, (x, y) => !free(x, y));
    }
    assert.ok(Math.hypot(p.x - w.x, p.y - w.y) < POI_REACH, `reached ${p.id}`);
  }
});

test('live stand sits beside the track on the side away from the pit lane, facing it', () => {
  for (const c of CIRCUITS) {
    const track = new Track(circuitById(c.id));
    const f = liveFrame(track);
    const stand = liveToWorld(f, 0, 10);
    const rail = liveToWorld(f, 0, 0);
    const q = track.query(stand.x, stand.y);
    const qr = track.query(rail.x, rail.y);
    assert.ok(q.offset < 0 && Math.abs(q.offset) > track.halfWidth, `${c.id}: stand on the right of the track (offset ${q.offset.toFixed(1)})`);
    assert.ok(Math.abs(qr.offset) < Math.abs(q.offset), `${c.id}: front of the stand is nearer the track than the middle`);
    assert.ok(track.pit.boxOffset > 0, 'pit lane is on the left');
  }
});

test('home: spawn is inside every home; furniture meshes and shells build; TV pose faces into the room', () => {
  for (const t of PROPERTY_TYPES) {
    const id = t.id;
    const h = newPlan(id);
    const sp = homeSpawn(h);
    assert.ok(!blockedAt(h, [], sp.x, sp.y), `${id}: spawn is free`);
    const m = buildHomeShell(h);
    assert.ok(m.shell.indices.length > 100 && m.ceiling.indices.length > 0);
  }
  const items = [
    { id: 1, kind: 'tv_hd' as const, x: 2, y: 0, rot: 0 as const },
    { id: 2, kind: 'sofa' as const, x: 2, y: 6, rot: 2 as const },
    { id: 3, kind: 'bed' as const, x: 8, y: 2, rot: 1 as const },
  ];
  const mesh = buildFurniture(items);
  assert.ok(mesh.indices.length > 100);
  for (let i = 0; i < mesh.vertices.length; i++) assert.ok(Number.isFinite(mesh.vertices[i]));
  const pose = tvPose(items[0]);
  assert.ok(pose.faceY > 0.99 && Math.abs(pose.faceX) < 1e-9, 'TV on the north-most row faces +y (into the room)');
  assert.ok(buildLiveExtras().indices.length > 200);
  // every catalog piece (including bathroom, kitchen, games) builds a finite mesh
  const all = FURNITURE.map((f, i) => ({ id: i + 1, kind: f.kind, x: i * 8, y: 0, rot: 0 as const }));
  const big = buildFurniture(all);
  assert.ok(big.indices.length > 500);
  for (let i = 0; i < big.vertices.length; i++) assert.ok(Number.isFinite(big.vertices[i]));
});
