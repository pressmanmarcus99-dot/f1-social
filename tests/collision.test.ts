import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Track } from '../src/tracks/track';
import { PROTOTYPE_CIRCUIT } from '../src/tracks/circuits/prototype';
import { resolveTrackWalls } from '../src/physics/collision';
import { surfaceForVehicle } from '../src/physics/surface';
import { DT, controls, newCar } from './helpers';

const track = new Track(PROTOTYPE_CIRCUIT);

/** Place a car on the track at arc length `s`, lateral `offset`, with a heading relative to the track. */
function place(s: number, offset: number, headingOffset: number, speed: number) {
  const p = track.pointAt(s, offset);
  const v = newCar(speed);
  v.reset(p.x, p.y, p.heading + headingOffset, speed);
  return v;
}

function simulate(v: ReturnType<typeof place>, seconds: number, c = controls()) {
  let maxImpact = 0;
  let maxOffset = 0;
  let hits = 0;
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    v.step(c, DT, surfaceForVehicle(v, track));
    const imp = resolveTrackWalls(v, track);
    if (imp && imp.impactSpeed > 0.01) {
      hits++;
      maxImpact = Math.max(maxImpact, imp.impactSpeed);
    }
    maxOffset = Math.max(maxOffset, Math.abs(track.query(v.x, v.y, v.trackHint).offset));
  }
  return { maxImpact, maxOffset, hits };
}

test('a car on the racing line is not touching a wall', () => {
  const v = place(300, 0, 0, 50);
  assert.equal(resolveTrackWalls(v, track), null);
});

test('car driving into the barrier is stopped inside the track limits and the impact is reported', () => {
  const v = place(300, 8, 0.5, 50); // heading ~29 degrees toward the left barrier on the straight
  const r = simulate(v, 6);
  assert.ok(r.hits > 0, 'wall was hit');
  assert.ok(r.maxImpact > 5, `impact speed ${r.maxImpact.toFixed(1)} m/s`);
  assert.ok(r.maxOffset < track.wallOffset + 1.5, `max offset ${r.maxOffset.toFixed(1)} vs wall ${track.wallOffset}`);
});

test('impact severity depends on speed and angle: a glancing scrape is far gentler than a head-on hit', () => {
  const glance = place(300, track.wallOffset - 3, 0.08, 40);
  const head = place(300, track.wallOffset - 3, 1.2, 40);
  const g = simulate(glance, 1);
  const h = simulate(head, 1);
  assert.ok(g.maxImpact < 0.4 * h.maxImpact, `glance ${g.maxImpact.toFixed(1)} vs head-on ${h.maxImpact.toFixed(1)}`);

  const slow = place(300, track.wallOffset - 3, 1.2, 15);
  const s = simulate(slow, 1);
  assert.ok(s.maxImpact < 0.5 * h.maxImpact, 'slower impact is weaker');
});

test('a glancing hit keeps most of the speed; a head-on hit sheds most of it', () => {
  const glance = place(300, track.wallOffset - 3, 0.08, 40);
  simulate(glance, 0.5);
  const head = place(300, track.wallOffset - 3, 1.2, 40);
  simulate(head, 0.5);
  assert.ok(glance.speed > 25, `glance speed ${glance.speed.toFixed(1)}`);
  assert.ok(head.speed < glance.speed);
});

test('an off-centre hit induces yaw (spin) from the contact location', () => {
  const v = place(300, track.wallOffset - 3, 0.6, 45);
  let maxYaw = 0;
  for (let i = 0; i < Math.round(1.5 / DT); i++) {
    v.step(controls(), DT, surfaceForVehicle(v, track));
    resolveTrackWalls(v, track);
    maxYaw = Math.max(maxYaw, Math.abs(v.yawRate));
  }
  assert.ok(maxYaw > 0.5, `max yaw rate ${maxYaw.toFixed(2)} rad/s`);
});

test('off-track surfaces reduce grip and slow the car', () => {
  const onTrack = place(300, 0, 0, 40);
  const onGrass = place(300, track.halfWidth + PROTOTYPE_CIRCUIT.curbWidth + 3, 0, 40);
  for (let i = 0; i < Math.round(2 / DT); i++) {
    onTrack.step(controls(), DT, surfaceForVehicle(onTrack, track));
    onGrass.step(controls(), DT, surfaceForVehicle(onGrass, track));
  }
  assert.ok(onGrass.vx < onTrack.vx - 3, `grass ${onGrass.vx.toFixed(1)} vs asphalt ${onTrack.vx.toFixed(1)}`);
});

test('off-track surfaces reduce cornering grip', () => {
  // Use the exact surface state the track supplies for each surface, on open ground (no walls).
  const grassSurface = track.surfaceAt(track.halfWidth + PROTOTYPE_CIRCUIT.curbWidth + 3);
  const lateral = (grip: number, rolling: number) => {
    const v = newCar(30);
    let g = 0;
    let n = 0;
    for (let i = 0; i < Math.round(2 / DT); i++) {
      v.step(controls({ steer: 1, throttle: 0.2 }), DT, { grip: [grip, grip, grip, grip], rolling });
      if (i > 120) {
        g += Math.abs(v.gLat);
        n++;
      }
    }
    return g / n;
  };
  const asphalt = lateral(1, 1);
  const grass = lateral(grassSurface.grip, grassSurface.rolling);
  assert.ok(grass < 0.7 * asphalt, `grass ${grass.toFixed(2)} g vs asphalt ${asphalt.toFixed(2)} g`);
});
