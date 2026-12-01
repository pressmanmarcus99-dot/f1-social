import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FixedTimestepLoop } from '../src/core/loop';
import { lerpSnapshot } from '../src/physics/vehicle';
import { DT, controls, newCar } from './helpers';

test('simulation advances in fixed steps regardless of frame rate', () => {
  const simulate = (fps: number) => {
    const loop = new FixedTimestepLoop(DT);
    const car = newCar(0);
    for (let i = 0; i < fps * 5; i++) loop.advance(1 / fps, (dt) => car.step(controls({ throttle: 1 }), dt));
    return { steps: Math.round(loop.simTime / DT), car };
  };
  const a = simulate(30);
  const b = simulate(60);
  const c = simulate(144);
  assert.ok(Math.abs(a.steps - 600) <= 1 && Math.abs(b.steps - 600) <= 1 && Math.abs(c.steps - 600) <= 1);
  // Same number of identical steps => identical physics, independent of render rate.
  const tol = 1.0;
  assert.ok(Math.abs(a.car.x - b.car.x) < tol && Math.abs(b.car.x - c.car.x) < tol, `${a.car.x} ${b.car.x} ${c.car.x}`);
});

test('interpolation alpha is in [0,1) and a huge frame time cannot cause a spiral of death', () => {
  const loop = new FixedTimestepLoop(DT, 0.25, 10);
  let steps = 0;
  const alpha = loop.advance(10, () => steps++);
  assert.ok(steps <= 10);
  assert.ok(alpha >= 0 && alpha < 1);
});

test('render interpolation blends between two sim states smoothly, including heading wrap', () => {
  const a = newCar(0).snapshot();
  const b = { ...a, x: 10, heading: -Math.PI + 0.1 };
  const start = { ...a, heading: Math.PI - 0.1 };
  const mid = lerpSnapshot(start, b, 0.5);
  assert.ok(Math.abs(mid.x - 5) < 1e-9);
  assert.ok(Math.abs(Math.abs(mid.heading) - Math.PI) < 1e-6, 'takes the short way across +-PI');
});
