import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveCarCollision } from '../src/physics/carCollision';
import { newCar } from './helpers';

const worldV = (v: ReturnType<typeof newCar>) => [v.vx * Math.cos(v.heading) - v.vy * Math.sin(v.heading), v.vx * Math.sin(v.heading) + v.vy * Math.cos(v.heading)];

test('cars far apart do not interact; touching cars report a contact', () => {
  const a = newCar(0);
  const b = newCar(0);
  b.x = 20;
  assert.equal(resolveCarCollision(a, b), null);
  b.x = 5.2; // 5.5 m long cars: overlapping by 0.3 m
  assert.ok(resolveCarCollision(a, b));
});

test('rear-end shunt: the faster car slows, the slower one speeds up, momentum is conserved, they separate', () => {
  const a = newCar(0);
  const b = newCar(0);
  a.reset(0, 0, 0, 60);
  b.reset(5.2, 0, 0, 30);
  const p0 = 60 + 30;
  const imp = resolveCarCollision(a, b)!;
  assert.ok(imp.impactSpeed > 25 && imp.impactSpeed < 31, `closing speed ${imp.impactSpeed}`);
  assert.ok(Math.abs(a.vx + b.vx - p0) < 0.5, `momentum ${a.vx + b.vx} vs ${p0}`);
  assert.ok(a.vx < 60 && b.vx > 30);
  assert.ok(b.vx >= a.vx - 1e-6, 'no longer closing');
  assert.ok(b.x - a.x >= 5.5 - 1e-6 || Math.abs(b.x - a.x - 5.5) < 0.05, 'pushed apart');
  assert.ok(imp.cornerA < 2 && imp.cornerB >= 2, 'front of A hits rear of B');
});

test('head-on hit nearly stops two equal cars', () => {
  const a = newCar(0);
  const b = newCar(0);
  a.reset(0, 0, 0, 40);
  b.reset(5.2, 0, Math.PI, 40);
  const imp = resolveCarCollision(a, b)!;
  assert.ok(imp.impactSpeed > 70, `closing ${imp.impactSpeed}`);
  assert.ok(Math.abs(worldV(a)[0]) < 15 && Math.abs(worldV(b)[0]) < 15, `speeds ${worldV(a)[0]} ${worldV(b)[0]}`);
});

test('an off-centre hit makes the cars rotate; side-swipe along the cars barely changes speed', () => {
  const a = newCar(0);
  const b = newCar(0);
  a.reset(0, 0, 0, 50);
  b.reset(5.3, 0.9, 0, 20);
  resolveCarCollision(a, b);
  assert.ok(Math.abs(a.yawRate) > 0.05 || Math.abs(b.yawRate) > 0.05, 'off-centre contact spins a car');

  const c = newCar(0);
  const d = newCar(0);
  c.reset(0, 0, 0, 50);
  d.reset(0, 1.9, 0, 50);
  const imp = resolveCarCollision(c, d);
  assert.ok(imp === null || imp.impactSpeed < 1, 'side by side at equal speed is not an impact');
  assert.ok(Math.abs(c.vx - 50) < 0.5);
});

test('collision is symmetric: swapping the cars gives the mirrored result', () => {
  const a = newCar(0);
  const b = newCar(0);
  a.reset(0, 0, 0, 40);
  b.reset(5.2, 0.4, 0.1, 10);
  const a2 = newCar(0);
  const b2 = newCar(0);
  a2.reset(0, 0, 0, 40);
  b2.reset(5.2, 0.4, 0.1, 10);
  resolveCarCollision(a, b);
  resolveCarCollision(b2, a2);
  assert.ok(Math.abs(a.vx - a2.vx) < 1e-6 && Math.abs(b.vx - b2.vx) < 1e-6);
});
