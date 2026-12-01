import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  mat4LookAt,
  mat4Multiply,
  mat4Perspective,
  mat4RotationX,
  mat4RotationY,
  mat4RotationZ,
  mat4Translation,
  mat4TransformPoint,
} from '../src/engine/mat4';
import { MeshBuilder, type MeshData } from '../src/engine/mesh';
import { Track } from '../src/tracks/track';
import { PROTOTYPE_CIRCUIT } from '../src/tracks/circuits/prototype';
import { buildCircuit, terrainSampler } from '../src/world/circuitMesh';
import { buildCarModel } from '../src/world/carModel';
import { buildClouds, buildMountains, buildSkyDome } from '../src/world/sky';
import { FORMULA_CAR } from '../src/vehicles/formulaCar';

const near = (a: number, b: number, eps = 1e-5) => Math.abs(a - b) < eps;

test('rotations follow the documented conventions (z up, right-handed)', () => {
  const rz = mat4TransformPoint(mat4RotationZ(Math.PI / 2), [1, 0, 0]);
  assert.ok(near(rz[0], 0) && near(rz[1], 1), 'Rz(+90°) turns +x into +y (counter-clockwise seen from above)');
  const ry = mat4TransformPoint(mat4RotationY(0.5), [1, 0, 0]);
  assert.ok(ry[2] < 0, 'positive Ry tips +x downward (nose dive)');
  const rx = mat4TransformPoint(mat4RotationX(0.5), [0, 1, 0]);
  assert.ok(rx[2] > 0, 'positive Rx lifts +y (left side up, right side down)');
});

test('matrix multiply applies the right-hand matrix first', () => {
  const m = mat4Multiply(mat4Translation(10, 0, 0), mat4RotationZ(Math.PI / 2));
  const p = mat4TransformPoint(m, [1, 0, 0]);
  assert.ok(near(p[0], 10) && near(p[1], 1), `${p}`);
});

test('lookAt puts the eye at the origin looking down -z, with world +z up on screen', () => {
  const v = mat4LookAt([5, 5, 2], [15, 5, 2], [0, 0, 1]);
  const eye = mat4TransformPoint(v, [5, 5, 2]);
  assert.ok(near(eye[0], 0) && near(eye[1], 0) && near(eye[2], 0));
  const ahead = mat4TransformPoint(v, [15, 5, 2]);
  assert.ok(near(ahead[2], -10), 'forward is -z in view space');
  const above = mat4TransformPoint(v, [15, 5, 3]);
  assert.ok(above[1] > 0, 'world up is screen up');
  const left = mat4TransformPoint(v, [15, 6, 2]);
  assert.ok(left[0] < 0, 'world +y (left of travel when facing +x) is screen left');
});

test('perspective projection maps near/far planes to -1/+1 and keeps centre on axis', () => {
  const p = mat4Perspective(Math.PI / 2, 2, 1, 100);
  const nearPt = mat4TransformPoint(p, [0, 0, -1]);
  const farPt = mat4TransformPoint(p, [0, 0, -100]);
  assert.ok(near(nearPt[2] / nearPt[3], -1) && near(farPt[2] / farPt[3], 1, 1e-4));
  const edge = mat4TransformPoint(p, [2, 0, -1]); // half-width at distance 1 for 90° vertical fov, aspect 2
  assert.ok(near(edge[0] / edge[3], 1));
});

const trianglesOf = (m: MeshData) => m.indices.length / 3;
function meshIsSane(m: MeshData): string | null {
  if (m.vertices.length % 9 !== 0) return 'vertex stride';
  const count = m.vertices.length / 9;
  for (let i = 0; i < m.indices.length; i++) if (m.indices[i] >= count) return `index ${i} out of range`;
  for (let i = 0; i < m.vertices.length; i++) if (!Number.isFinite(m.vertices[i])) return `non-finite value at ${i}`;
  for (let i = 0; i < count; i++) {
    const n = Math.hypot(m.vertices[i * 9 + 3], m.vertices[i * 9 + 4], m.vertices[i * 9 + 5]);
    if (Math.abs(n - 1) > 1e-3) return `non-unit normal at vertex ${i}`;
  }
  return null;
}

test('box: 12 triangles, unit normals, every face normal points away from the centre', () => {
  const m = new MeshBuilder().box(1, 2, 3, 2, 4, 6, [1, 1, 1]).build();
  assert.equal(trianglesOf(m), 12);
  assert.equal(meshIsSane(m), null);
  for (let i = 0; i < m.vertices.length / 9; i++) {
    const o = i * 9;
    const dot = (m.vertices[o] - 1) * m.vertices[o + 3] + (m.vertices[o + 1] - 2) * m.vertices[o + 4] + (m.vertices[o + 2] - 3) * m.vertices[o + 5];
    assert.ok(dot > 0, `vertex ${i} normal points inward`);
  }
});

test('triangle winding agrees with the stored normals (so back-face culling shows the outside)', () => {
  const m = new MeshBuilder().box(0, 0, 0, 1, 2, 3, [1, 1, 1]).beam([0, 0, 0], [2, 1, 3], 0.2, [1, 0, 0]).build();
  for (let t = 0; t < m.indices.length; t += 3) {
    const [a, b, c] = [m.indices[t], m.indices[t + 1], m.indices[t + 2]];
    const P = (i: number) => [m.vertices[i * 9], m.vertices[i * 9 + 1], m.vertices[i * 9 + 2]];
    const [pa, pb, pc] = [P(a), P(b), P(c)];
    const e1 = [pb[0] - pa[0], pb[1] - pa[1], pb[2] - pa[2]];
    const e2 = [pc[0] - pa[0], pc[1] - pa[1], pc[2] - pa[2]];
    const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const stored = [m.vertices[a * 9 + 3], m.vertices[a * 9 + 4], m.vertices[a * 9 + 5]];
    assert.ok(n[0] * stored[0] + n[1] * stored[1] + n[2] * stored[2] > 0, `triangle ${t / 3} is wound against its normal`);
  }
});

test('quad hint flips a wrongly wound face; transforms move positions and rotate normals', () => {
  const b = new MeshBuilder();
  b.quad([0, 0, 0], [0, 1, 0], [1, 1, 0], [1, 0, 0], [1, 1, 1], [0, 0, 1]); // wound clockwise from above
  const m = b.build();
  assert.ok(m.vertices[5] > 0.99, 'normal flipped to +z');
  const t = new MeshBuilder().setTransform(mat4Multiply(mat4Translation(5, 0, 0), mat4RotationY(-Math.PI / 2)));
  t.quad([0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], [1, 1, 1], [0, 0, 1]);
  const tm = t.build();
  assert.ok(near(tm.vertices[3], 1, 1e-4) || near(tm.vertices[3], -1, 1e-4), 'normal rotated into x');
  assert.ok(tm.vertices[0] >= 4.99, 'position translated');
});

test('cylinders, cones, ellipsoids and discs produce sane geometry', () => {
  const b = new MeshBuilder();
  b.cylinderY([0, 0, 0], 0.3, 0.2, 16, [1, 1, 1]);
  b.discY([0, 0, 0], 0.1, 0.3, 0.2, 1, 16, [1, 1, 1]);
  b.cylinderZ(0, 0, 0, 0.5, 2, 8, [1, 1, 1]);
  b.cone(0, 0, 0, 1, 3, 8, [1, 1, 1]);
  b.ellipsoid([0, 0, 0], 1, 2, 3, 10, 6, () => [1, 1, 1]);
  assert.equal(meshIsSane(b.build()), null);
});

test('terrain hugs the road: 1 m below the centreline near the circuit', () => {
  const track = new Track(PROTOTYPE_CIRCUIT);
  const sample = terrainSampler(track);
  for (const s of [100, 900, 1800, 2700]) {
    const p = track.pointAt(s, 0);
    const t = sample(p.x, p.y);
    assert.ok(Math.abs(t.height - (p.height - 1)) < 0.2, `s=${s}: terrain ${t.height.toFixed(2)} vs road ${p.height.toFixed(2)}`);
    assert.ok(t.distance < 3);
  }
});

test('the generated circuit and sky meshes are complete and numerically sane', () => {
  const track = new Track(PROTOTYPE_CIRCUIT);
  const c = buildCircuit(track);
  for (const [name, m] of Object.entries(c)) {
    assert.ok(trianglesOf(m) > 100, `${name} has geometry`);
    assert.equal(meshIsSane(m), null, name);
  }
  // Road surface lies at track height; walls rise above it; both sides exist.
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (let i = 2; i < c.walls.vertices.length; i += 9) {
    minZ = Math.min(minZ, c.walls.vertices[i]);
    maxZ = Math.max(maxZ, c.walls.vertices[i]);
  }
  assert.ok(maxZ - minZ > 4, 'walls have height and skirts');
  for (const m of [buildSkyDome([0, 0, 1]), buildMountains(), buildClouds()]) assert.equal(meshIsSane(m), null);
});

test('3D car model matches the physics model (wheels, size, collision footprint)', () => {
  const p = FORMULA_CAR;
  const car = buildCarModel(p);
  const a = p.wheelbase * (1 - p.frontWeightFraction);
  const b = p.wheelbase - a;
  const [fl, fr, rl, rr] = car.wheelPositions;
  assert.ok(near(fl[0], a) && near(fr[0], a) && near(rl[0], -b) && near(rr[0], -b), 'axle positions');
  assert.ok(near(fl[1], p.trackFront / 2) && near(fr[1], -p.trackFront / 2) && near(rl[1], p.trackRear / 2) && near(rr[1], -p.trackRear / 2), 'track widths');
  assert.ok(near(fl[2], p.wheelRadius), 'wheel centre height equals the wheel radius');

  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (let i = 0; i < car.body.vertices.length; i += 9) {
    minX = Math.min(minX, car.body.vertices[i]);
    maxX = Math.max(maxX, car.body.vertices[i]);
    minZ = Math.min(minZ, car.body.vertices[i + 2]);
    maxZ = Math.max(maxZ, car.body.vertices[i + 2]);
  }
  // Wings may overhang the collision box slightly; the box is the rigid-body footprint, not the bodywork.
  assert.ok(maxX <= p.bodyLength / 2 + 0.15 && minX >= -p.bodyLength / 2 - 0.15, `body x extent ${minX.toFixed(2)}..${maxX.toFixed(2)} vs collision box ±${p.bodyLength / 2}`);
  assert.ok(maxX - minX > 4.8, 'a long formula car');
  assert.ok(minZ >= -0.01 && maxZ > 0.9 && maxZ < 1.3, `height ${minZ.toFixed(2)}..${maxZ.toFixed(2)}`);

  // Wheel mesh: radius equals the physical wheel radius, widths differ front/rear.
  const radius = (m: MeshData) => {
    let r = 0;
    for (let i = 0; i < m.vertices.length; i += 9) r = Math.max(r, Math.hypot(m.vertices[i], m.vertices[i + 2]));
    return r;
  };
  const width = (m: MeshData) => {
    let w = 0;
    for (let i = 1; i < m.vertices.length; i += 9) w = Math.max(w, Math.abs(m.vertices[i]));
    return w * 2;
  };
  assert.ok(near(radius(car.frontWheel), p.wheelRadius, 0.01) && near(radius(car.rearWheel), p.wheelRadius, 0.01));
  assert.ok(width(car.rearWheel) > width(car.frontWheel) + 0.05, 'rear tyres are wider');
  for (const m of [car.body, car.frontWheel, car.rearWheel, car.steeringWheel, car.shadow]) assert.equal(meshIsSane(m), null);
});
