import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tireForce } from '../src/physics/tire';
import { FORMULA_CAR } from '../src/vehicles/formulaCar';

const tire = FORMULA_CAR.tireRear;
const FZ = 4000;

test('no vertical load means no force', () => {
  const f = tireForce(tire, 0, 0.1, 0.1);
  assert.equal(f.fx, 0);
  assert.equal(f.fy, 0);
});

test('forces oppose slip', () => {
  assert.ok(tireForce(tire, FZ, 0.05, 0).fx > 0, 'positive slip ratio drives forward');
  assert.ok(tireForce(tire, FZ, -0.05, 0).fx < 0, 'negative slip ratio brakes');
  assert.ok(tireForce(tire, FZ, 0, 0.05).fy < 0, 'positive slip angle pushes back toward negative y');
  assert.ok(tireForce(tire, FZ, 0, -0.05).fy > 0);
});

test('grip falls off progressively past the peak, never suddenly to zero', () => {
  const peak = Math.abs(tireForce(tire, FZ, 0, tire.peakSlipAngle).fy);
  const double = Math.abs(tireForce(tire, FZ, 0, 2 * tire.peakSlipAngle).fy);
  const huge = Math.abs(tireForce(tire, FZ, 0, 10 * tire.peakSlipAngle).fy);
  assert.ok(double < peak, 'force drops after the peak');
  assert.ok(double > 0.85 * peak, 'but only gradually');
  assert.ok(huge > 0.7 * peak, 'a fully sliding tire still has substantial grip');
  const below = Math.abs(tireForce(tire, FZ, 0, 0.5 * tire.peakSlipAngle).fy);
  assert.ok(below < peak, 'force still rising toward the peak');
});

test('combined slip: wheelspin reduces lateral force (friction ellipse)', () => {
  const pure = Math.abs(tireForce(tire, FZ, 0, tire.peakSlipAngle).fy);
  const combined = Math.abs(tireForce(tire, FZ, 0.3, tire.peakSlipAngle).fy);
  assert.ok(combined < 0.5 * pure);
});

test('load sensitivity: friction coefficient drops as load rises', () => {
  const lo = tireForce(tire, 2000, 0, tire.peakSlipAngle).fy / 2000;
  const hi = tireForce(tire, 8000, 0, tire.peakSlipAngle).fy / 8000;
  assert.ok(Math.abs(hi) < Math.abs(lo));
  // ...but absolute force still increases with load.
  assert.ok(Math.abs(hi * 8000) > Math.abs(lo * 2000));
});

test('grip scale (surface/wetness) scales force', () => {
  const dry = tireForce(tire, FZ, 0, tire.peakSlipAngle, 1).fy;
  const wet = tireForce(tire, FZ, 0, tire.peakSlipAngle, 0.5).fy;
  assert.ok(Math.abs(wet / dry - 0.5) < 1e-9);
});
