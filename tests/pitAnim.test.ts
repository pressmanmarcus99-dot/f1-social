import { test } from 'node:test';
import assert from 'node:assert/strict';
import { limitedSpeed, pitAnimation, PIT_LIMITER_DECEL } from '../src/game/pit';

test('limiter: below the limit nothing changes; above it speed falls at the limiter deceleration but never under the limit', () => {
  assert.equal(limitedSpeed(10, 22, 0.01), 10);
  assert.ok(Math.abs(limitedSpeed(60, 22, 0.01) - (60 - PIT_LIMITER_DECEL * 0.01)) < 1e-9);
  assert.equal(limitedSpeed(22.2, 22.2, 0.01), 22.2);
  assert.equal(limitedSpeed(22.3, 22.2, 0.01), 22.2);
});

test('pit animation: crew arrives, car lifts, wheels come off and go back on, car drops, sign turns green, crew leaves', () => {
  const total = 2.4;
  const a0 = pitAnimation(0, total);
  assert.equal(a0.lift, 0);
  assert.equal(a0.crew, 0);
  assert.ok(a0.wheelOn.every(Boolean));
  assert.equal(a0.go, false);
  const mid = pitAnimation(1.0, total);
  assert.ok(mid.crew === 1 && mid.lift === 1, 'crew at the car, car on the jacks');
  assert.ok(mid.wheelOn.every((w) => !w), 'wheels are off mid-stop');
  assert.equal(mid.go, false);
  const early = pitAnimation(0.5, total);
  assert.ok(early.oldCarry >= 0 && early.oldCarry <= 1, 'old wheel being carried away');
  const late = pitAnimation(1.6, total);
  assert.ok(late.newCarry >= 0, 'new wheel being carried in');
  const end = pitAnimation(total - 0.05, total);
  assert.equal(end.go, true);
  assert.ok(end.wheelOn.every(Boolean), 'fresh wheels fitted');
  assert.ok(end.lift < 1 && end.crew < 1, 'car dropping, crew stepping back');
  const done = pitAnimation(total, total);
  assert.ok(done.crew === 0 && done.lift === 0);
});

test('long repairs: wheels are back on early, the car stays raised until the work is done', () => {
  const a = pitAnimation(5, 12);
  assert.ok(a.wheelOn.every(Boolean) && a.lift === 1 && a.crew === 1 && !a.go);
  assert.equal(pitAnimation(11.8, 12).go, true);
});
