import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Track } from '../src/tracks/track';
import { PROTOTYPE_CIRCUIT } from '../src/tracks/circuits/prototype';
import { wrapAngle } from '../src/core/math';

const track = new Track(PROTOTYPE_CIRCUIT);

test('circuit has a plausible length and is a closed loop', () => {
  assert.ok(track.length > 2500 && track.length < 6500, `length ${track.length.toFixed(0)} m`);
  const first = track.pointAt(0);
  const last = track.pointAt(track.length - 0.001);
  assert.ok(Math.hypot(first.x - last.x, first.y - last.y) < 1);
});

test('no sharp kinks: minimum corner radius is realistic', () => {
  let minR = Infinity;
  for (let i = 0; i < track.count; i++) minR = Math.min(minR, 1 / Math.max(1e-9, Math.abs(track.curvatures[i])));
  assert.ok(minR > 15, `tightest corner radius ${minR.toFixed(1)} m`);
});

test('the circuit never overlaps itself (non-adjacent parts keep their distance)', () => {
  const need = 2 * (track.halfWidth + PROTOTYPE_CIRCUIT.curbWidth) + 10;
  let minSep = Infinity;
  const skip = Math.round(250 / track.spacing); // ignore samples within 250 m along the track
  for (let i = 0; i < track.count; i += 2) {
    for (let j = i + skip; j < track.count; j += 2) {
      const alongGap = Math.min(j - i, track.count - (j - i));
      if (alongGap < skip) continue;
      minSep = Math.min(minSep, Math.hypot(track.xs[i] - track.xs[j], track.ys[i] - track.ys[j]));
    }
  }
  assert.ok(minSep > need, `closest approach ${minSep.toFixed(1)} m (need > ${need})`);
});

test('layout is not a simple rectangle: it has left and right corners and elevation change', () => {
  let left = 0;
  let right = 0;
  for (let i = 0; i < track.count; i++) {
    if (track.curvatures[i] > 1 / 300) left++;
    if (track.curvatures[i] < -1 / 300) right++;
  }
  assert.ok(left > 50 && right > 20, `left ${left} right ${right}`);
  const hMax = Math.max(...track.hs);
  const hMin = Math.min(...track.hs);
  assert.ok(hMax - hMin > 8);
});

test('query returns progress and signed offset (left positive)', () => {
  const p = track.pointAt(500, 3);
  const q = track.query(p.x, p.y);
  assert.ok(Math.abs(q.s - 500) < 0.5, `s ${q.s}`);
  assert.ok(Math.abs(q.offset - 3) < 0.05, `offset ${q.offset}`);
  const r = track.pointAt(500, -4);
  assert.ok(Math.abs(track.query(r.x, r.y).offset + 4) < 0.05);
});

test('hinted query matches the global query and wraps across the start line', () => {
  for (const s of [10, 800, 1500, 2500, track.length - 5, 3]) {
    const p = track.pointAt(s, 2);
    const g = track.query(p.x, p.y);
    const h = track.query(p.x, p.y, g.index);
    assert.ok(Math.abs(g.s - h.s) < 0.01);
    assert.ok(Math.abs(g.offset - h.offset) < 0.01);
  }
  const before = track.query(track.pointAt(track.length - 2).x, track.pointAt(track.length - 2).y);
  const after = track.query(track.pointAt(2).x, track.pointAt(2).y, before.index);
  assert.ok(track.forwardDistance(before.s, after.s) < 6, 'progress is continuous across the line');
});

test('progress cannot be gained by cutting across the infield (windowed search follows the track)', () => {
  // Walk the centreline, then jump to a spatially distant but track-distant point:
  // a hinted query must stay local rather than teleporting along the lap.
  const q0 = track.query(track.pointAt(0).x, track.pointAt(0).y);
  const far = track.pointAt(track.length / 2);
  const q1 = track.query(far.x, far.y, q0.index);
  assert.ok(track.forwardDistance(q0.s, q1.s) < 200 || track.forwardDistance(q1.s, q0.s) < 200);
});

test('heading matches direction of travel', () => {
  const a = track.pointAt(100);
  const b = track.pointAt(110);
  const dir = Math.atan2(b.y - a.y, b.x - a.x);
  assert.ok(Math.abs(wrapAngle(a.heading - dir)) < 0.05);
});

test('surfaces: asphalt, curb, grass, gravel by lateral offset', () => {
  assert.equal(track.surfaceAt(0).type, 'asphalt');
  assert.equal(track.surfaceAt(track.halfWidth + 0.5).type, 'curb');
  assert.equal(track.surfaceAt(track.halfWidth + PROTOTYPE_CIRCUIT.curbWidth + 2).type, 'grass');
  assert.equal(track.surfaceAt(track.wallOffset - 1).type, 'gravel');
  assert.ok(track.surfaceAt(0).grip > track.surfaceAt(track.halfWidth + 5).grip);
});
