import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Track } from '../src/tracks/track';
import { CIRCUITS } from '../src/tracks/circuits';

for (const def of CIRCUITS) {
  test(`circuit "${def.id}" is closed, smooth, wide enough to turn in and never overlaps itself`, () => {
    const t = new Track(def);
    assert.ok(t.length > 1800 && t.length < 6500, `length ${t.length.toFixed(0)} m`);
    // Closed loop, continuous heading.
    const a = t.pointAt(0);
    const b = t.pointAt(t.length - 0.01);
    assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < 0.1);
    // Tightest radius.
    let kmax = 0;
    for (let i = 0; i < t.count; i++) kmax = Math.max(kmax, Math.abs(t.curvatures[i]));
    assert.ok(1 / kmax > 24, `min radius ${(1 / kmax).toFixed(0)} m`);
    // Parts of the circuit far apart along the lap must be far apart in space (barriers must not meet).
    const need = 2 * t.wallOffset + 4;
    let worst = Infinity;
    for (let i = 0; i < t.count; i += 3) {
      for (let j = i + 1; j < t.count; j += 3) {
        const arc = Math.min((j - i) * t.spacing, t.length - (j - i) * t.spacing);
        if (arc < 160) continue;
        worst = Math.min(worst, Math.hypot(t.xs[i] - t.xs[j], t.ys[i] - t.ys[j]));
      }
    }
    assert.ok(worst > need, `closest approach ${worst.toFixed(0)} m, need > ${need.toFixed(0)} m`);
    // Straight start/finish (pit lane + grid need it).
    let kStart = 0;
    for (let s = t.length - t.def.pitBefore!; s < t.length + t.def.pitAfter!; s += 4) {
      const q = t.query(t.pointAt(s).x, t.pointAt(s).y);
      kStart = Math.max(kStart, Math.abs(q.curvature));
    }
    assert.ok(1 / kStart > 400, `start straight curvature radius ${(1 / kStart).toFixed(0)} m`);
    assert.ok(t.pit.outer + 1 < t.wallOffset, 'pit lane fits inside the barriers');
  });
}
