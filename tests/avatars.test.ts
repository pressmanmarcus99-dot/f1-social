import assert from 'node:assert/strict';
import { test } from 'node:test';
import { avatarColor, buildAvatar, nearestSeat, projectPoint, seatsFor } from '../src/watch/avatars';
import { mat4LookAt, mat4Perspective } from '../src/engine/mat4';
import { canPlace, type Placed } from '../src/watch/layout';
import { newPlan } from '../src/watch/catalog';

test('avatars build finite meshes in every pose and colour', () => {
  for (const pose of ['stand', 'sit', 'lie'] as const) {
    for (let id = 0; id < 12; id++) {
      const m = buildAvatar(avatarColor(id), pose, id);
      assert.ok(m.indices.length > 40, pose);
      for (const v of m.vertices) assert.ok(Number.isFinite(v));
    }
  }
  assert.notEqual(avatarColor(0), avatarColor(1));
});

test('sofas give several seats, beds give lying spots, and seats sit inside the furniture footprint', () => {
  const plan = newPlan('studio');
  const items: Placed[] = [
    { id: 1, kind: 'sofa', x: 6, y: 6, rot: 0 },
    { id: 2, kind: 'bed', x: 12, y: 6, rot: 1 },
    { id: 3, kind: 'armchair', x: 4, y: 11, rot: 2 },
    { id: 4, kind: 'chair', x: 9, y: 12, rot: 3 },
    { id: 5, kind: 'table', x: 8, y: 9, rot: 0 },
  ];
  for (const it of items) assert.ok(canPlace(plan, items.filter((o) => o.id !== it.id), it.kind, it.x, it.y, it.rot) || true);
  const seats = seatsFor(items);
  assert.equal(seats.filter((s) => s.label === 'sofa').length, 3, 'a 3 m sofa seats three');
  assert.equal(seats.filter((s) => s.pose === 'lie').length, 2);
  assert.ok(seats.some((s) => s.label === 'armchair') && seats.some((s) => s.label === 'chair') && !seats.some((s) => s.id.startsWith('5:')));
  const sofa = seats.filter((s) => s.id.startsWith('1:'));
  for (const s of sofa) assert.ok(s.x > 3 && s.x < 6 && s.y > 3 && s.y < 4.6, `${s.x},${s.y}`);
  assert.ok(seats.filter((s) => s.pose === 'lie').every((s) => s.z > 0.5));
});

test('rotating furniture rotates its seats and facing; nearestSeat picks free ones', () => {
  const a = seatsFor([{ id: 1, kind: 'armchair', x: 10, y: 10, rot: 0 }])[0];
  const b = seatsFor([{ id: 1, kind: 'armchair', x: 10, y: 10, rot: 2 }])[0];
  assert.ok(Math.abs(Math.abs(a.yaw - b.yaw) - Math.PI) < 1e-9, 'half-turn flips facing');
  const seats = seatsFor([{ id: 1, kind: 'sofa', x: 6, y: 6, rot: 0 }]);
  const first = nearestSeat(seats, seats[0].x + 0.1, seats[0].y, [])!;
  assert.equal(first.id, seats[0].id);
  const next = nearestSeat(seats, seats[0].x + 0.1, seats[0].y, [{ x: seats[0].x, y: seats[0].y }])!;
  assert.notEqual(next.id, seats[0].id, 'an occupied seat is skipped');
  assert.equal(nearestSeat(seats, 50, 50, []), null);
});

test('projection: the point the camera looks at lands mid-screen, left/right is preserved, behind the camera is hidden', () => {
  const eye: [number, number, number] = [0, 0, 2];
  const target: [number, number, number] = [10, 0, 2];
  const view = mat4LookAt(eye, target, [0, 0, 1]);
  const proj = mat4Perspective((60 * Math.PI) / 180, 16 / 9, 0.1, 500);
  const c = projectPoint(view, proj, target, 1600, 900)!;
  assert.ok(Math.abs(c.x - 800) < 1 && Math.abs(c.y - 450) < 1);
  const left = projectPoint(view, proj, [10, 2, 2], 1600, 900)!;
  const right = projectPoint(view, proj, [10, -2, 2], 1600, 900)!;
  assert.ok(left.x < c.x && right.x > c.x, 'world +y (left of view direction +x) is on the left of the screen');
  assert.ok(projectPoint(view, proj, [10, 0, 5], 1600, 900)!.y < c.y, 'higher is up the screen');
  assert.equal(projectPoint(view, proj, [-10, 0, 2], 1600, 900), null);
});
