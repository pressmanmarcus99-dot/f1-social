import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Track } from '../src/tracks/track';
import { PROTOTYPE_CIRCUIT } from '../src/tracks/circuits/prototype';
import { resolveTrackWalls } from '../src/physics/collision';
import { surfaceForVehicle } from '../src/physics/surface';
import { clamp, wrapAngle } from '../src/core/math';
import { DT, controls, newCar } from './helpers';

const track = new Track(PROTOTYPE_CIRCUIT);

/**
 * A simple external test driver (NOT part of the game): looks ahead along the
 * centreline, steers toward it and brakes for upcoming curvature. It only
 * produces pedal/steering inputs, exactly like a human, so it shows the
 * physics + track + surfaces + walls work together over a whole lap.
 */
function driveLap(corneringAccel: number) {
  const p0 = track.pointAt(0, 0);
  const v = newCar(0);
  v.reset(p0.x, p0.y, p0.heading, 0);
  let s = 0;
  let travelled = 0;
  let wallHits = 0;
  let maxOff = 0;
  let t = 0;
  let lastS = 0;
  while (t < 200 && travelled < track.length) {
    const q = track.query(v.x, v.y, v.trackHint);
    const look = 12 + v.speed * 0.45;
    const tp = track.pointAt(q.s + look, 0);
    const desired = Math.atan2(tp.y - v.y, tp.x - v.x);
    const err = wrapAngle(desired - v.heading);
    // Desired road-wheel angle (rad), expressed as a fraction of the lock available at this speed.
    const steer = (0.51 * err - 0.08 * v.yawRate) / v.steeringLimit(v.speed);
    // Speed target from the tightest curvature over the braking horizon.
    let target = 85;
    for (let d = 0; d < 160; d += 10) {
      const k = Math.abs(track.query(track.pointAt(q.s + d).x, track.pointAt(q.s + d).y, q.index).curvature);
      const vCorner = Math.sqrt(corneringAccel / Math.max(k, 1e-4));
      target = Math.min(target, vCorner + d * 0.12 * 2);
    }
    // Like a human driver: no full throttle while the tires are busy cornering (no traction control in the car).
    const throttleCap = v.speed < 60 ? clamp(1 - (Math.abs(v.gLat) - 0.4) / 1.4, 0.1, 1) : 1;
    const throttle = v.speed < target ? Math.min(throttleCap, clamp((target - v.speed) / 4, 0, 1)) : 0;
    const brake = v.speed > target + 1 ? clamp((v.speed - target) / 10, 0, 0.6) : 0;
    v.step(controls({ steer: clamp(steer, -1, 1), throttle, brake }), DT, surfaceForVehicle(v, track));
    const imp = resolveTrackWalls(v, track);
    if (imp && imp.impactSpeed > 0.5) wallHits++;
    const q2 = track.query(v.x, v.y, v.trackHint);
    maxOff = Math.max(maxOff, Math.abs(q2.offset));
    travelled += track.forwardDistance(lastS, q2.s) < 50 ? track.forwardDistance(lastS, q2.s) : 0;
    lastS = q2.s;
    s = q2.s;
    t += DT;
  }
  return { time: t, travelled, wallHits, maxOff, s };
}

test('a scripted driver can complete a full lap of the prototype circuit with the car physics', () => {
  const r = driveLap(22);
  console.log(
    `lap: ${r.time.toFixed(1)} s, distance ${r.travelled.toFixed(0)} / ${track.length.toFixed(0)} m, ` +
      `wall hits ${r.wallHits}, max offset ${r.maxOff.toFixed(1)} m (track half-width ${track.halfWidth} m)`,
  );
  assert.ok(r.travelled >= track.length - 1, 'completed the lap');
  assert.ok(r.wallHits === 0, `wall hits: ${r.wallHits}`);
  assert.ok(r.maxOff < track.halfWidth + 2, 'stayed essentially on the asphalt');
  assert.ok(r.time > 40 && r.time < 120, `lap time ${r.time.toFixed(1)} s`);
});
