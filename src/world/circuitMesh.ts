import { clamp, lerp, smoothstep } from '../core/math';
import { mulberry32, valueNoise2 } from '../core/random';
import { mat4Multiply, mat4RotationZ, mat4Translation } from '../engine/mat4';
import { MeshBuilder, hex, mixRGB, scaleRGB, type MeshData, type RGB, type V3 } from '../engine/mesh';
import type { Track } from '../tracks/track';

export interface CircuitMeshes {
  terrain: MeshData;
  /** Asphalt and runoff bands. */
  surface: MeshData;
  /** Painted lines, curbs, start line (drawn with a depth offset). */
  decals: MeshData;
  walls: MeshData;
  scenery: MeshData;
}

const UP: V3 = [0, 0, 1];

const ASPHALT = hex(0x3a3a3f);
const GRASS_NEAR = hex(0x3f7a2a);
const GRAVEL = hex(0xb9a67a);
const CURB_RED = hex(0xd22a22);
const CURB_WHITE = hex(0xf2f2f2);
const LINE_WHITE = hex(0xf5f5f5);

/** How far below the road the surrounding terrain sits (hidden behind the barriers). */
const TERRAIN_DROP = 1.0;
const WALL_HEIGHT = 1.1;

export function buildCircuit(track: Track): CircuitMeshes {
  const n = track.count;
  const wall = track.wallOffset;
  const rnd = mulberry32(2024);

  /** Point at sample i, lateral offset o (left +), height offset dz. Wraps around the lap. */
  const P = (i: number, o: number, dz = 0): V3 => {
    const j = ((i % n) + n) % n;
    const h = track.headings[j];
    return [track.xs[j] - Math.sin(h) * o, track.ys[j] + Math.cos(h) * o, track.hs[j] + dz];
  };
  const inwardHint = (i: number, side: number): V3 => {
    const h = track.headings[((i % n) + n) % n];
    return [side * Math.sin(h), -side * Math.cos(h), 0];
  };
  const curv = (i: number) => Math.abs(track.curvatures[((i % n) + n) % n]);

  const ribbon = (b: MeshBuilder, o0: number, o1: number, dz: number, color: (i: number) => RGB): void => {
    for (let i = 0; i < n; i++) b.quad(P(i, o0, dz), P(i + 1, o0, dz), P(i + 1, o1, dz), P(i, o1, dz), color(i), UP);
  };

  // ------------------------------------------------------------- surface
  const surface = new MeshBuilder();
  const hw = track.halfWidth;
  const curb = track.def.curbWidth;
  const grassEnd = hw + curb + track.def.runoff * 0.5;
  const asphaltShade = (i: number): RGB => {
    const v = 0.93 + 0.09 * valueNoise2(i * 0.12, 3.1, 5) + (Math.floor(i / 40) % 2) * 0.025;
    return scaleRGB(ASPHALT, v);
  };
  ribbon(surface, -hw, hw, 0, asphaltShade);
  for (const side of [1, -1]) {
    ribbon(surface, side > 0 ? hw : -(hw + curb), side > 0 ? hw + curb : -hw, 0, () => ASPHALT);
    const o0 = side * (hw + curb);
    const o1 = side * grassEnd;
    const o2 = side * wall;
    const grass = (i: number): RGB => scaleRGB(GRASS_NEAR, 0.92 + 0.14 * valueNoise2(i * 0.2, side * 7.7, 9));
    const gravel = (i: number): RGB => scaleRGB(GRAVEL, 0.94 + 0.1 * valueNoise2(i * 0.3, side * 3.3, 4));
    if (side > 0) {
      ribbon(surface, o0, o1, 0, grass);
      ribbon(surface, o1, o2, 0, gravel);
    } else {
      ribbon(surface, o1, o0, 0, grass);
      ribbon(surface, o2, o1, 0, gravel);
    }
  }

  // ------------------------------------------------------------- decals
  const decals = new MeshBuilder();
  // Rubbered-in racing line.
  ribbon(decals, -2.4, 2.4, 0.01, (i) => scaleRGB(ASPHALT, 0.8 + 0.06 * valueNoise2(i * 0.15, 8.8, 2)));
  // White edge lines.
  ribbon(decals, hw - 0.4, hw - 0.12, 0.012, () => LINE_WHITE);
  ribbon(decals, -(hw - 0.12), -(hw - 0.4), 0.012, () => LINE_WHITE);
  // Curbs in corners, alternating red/white.
  for (let i = 0; i < n; i++) {
    const cornering = curv(i) > 1 / 450 || curv(i + 3) > 1 / 450 || curv(i - 3) > 1 / 450;
    if (!cornering) continue;
    const c = Math.floor(i / 2) % 2 === 0 ? CURB_RED : CURB_WHITE;
    decals.quad(P(i, hw, 0.03), P(i + 1, hw, 0.03), P(i + 1, hw + curb, 0.03), P(i, hw + curb, 0.03), c, UP);
    decals.quad(P(i, -hw - curb, 0.03), P(i + 1, -hw - curb, 0.03), P(i + 1, -hw, 0.03), P(i, -hw, 0.03), c, UP);
  }
  // Start/finish chequered line (samples 0-1) and grid slots behind it.
  for (let r = 0; r < 2; r++) {
    for (let k = 0; k < 14; k++) {
      const c = (k + r) % 2 === 0 ? hex(0x111111) : hex(0xf5f5f5);
      decals.quad(P(r, -hw + k, 0.02), P(r + 1, -hw + k, 0.02), P(r + 1, -hw + k + 1, 0.02), P(r, -hw + k + 1, 0.02), c, UP);
    }
  }
  const Q = (s: number, o: number): V3 => {
    const p = track.pointAt(s, o);
    return [p.x, p.y, p.height + 0.02];
  };
  for (let slot = 1; slot <= 10; slot++) {
    const s = track.length - 8 * slot;
    for (const o of [-3, 3]) {
      decals.quad(Q(s, o - 1.2), Q(s + 0.4, o - 1.2), Q(s + 0.4, o + 1.2), Q(s, o + 1.2), LINE_WHITE, UP); // front bar
      decals.quad(Q(s, o - 1.2), Q(s + 1.2, o - 1.2), Q(s + 1.2, o - 1.05), Q(s, o - 1.05), LINE_WHITE, UP); // side ticks
      decals.quad(Q(s, o + 1.05), Q(s + 1.2, o + 1.05), Q(s + 1.2, o + 1.2), Q(s, o + 1.2), LINE_WHITE, UP);
    }
  }

  // Pit lane: asphalt strip beside the start straight, work-lane boxes and a lane-edge line.
  {
    const pit = track.pit;
    const i0 = Math.floor(pit.startS / track.spacing);
    const cnt = Math.ceil(pit.length / track.spacing);
    const PIT_ASPHALT = hex(0x46464d);
    for (let k = 0; k < cnt; k++) {
      const i = i0 + k;
      decals.quad(P(i, pit.inner, 0.014), P(i + 1, pit.inner, 0.014), P(i + 1, pit.outer, 0.014), P(i, pit.outer, 0.014), PIT_ASPHALT, UP);
      // Solid white line between the track and the pit lane, dashed line between fast and work lanes.
      decals.quad(P(i, pit.inner + 0.15, 0.02), P(i + 1, pit.inner + 0.15, 0.02), P(i + 1, pit.inner + 0.4, 0.02), P(i, pit.inner + 0.4, 0.02), LINE_WHITE, UP);
      if (k % 4 < 2) {
        const mid = (pit.fastOffset + pit.boxOffset) / 2;
        decals.quad(P(i, mid - 0.1, 0.02), P(i + 1, mid - 0.1, 0.02), P(i + 1, mid + 0.1, 0.02), P(i, mid + 0.1, 0.02), hex(0xf0c020), UP);
      }
    }
    const R = (s0: number, o: number): V3 => {
      const q = track.pointAt(s0, o);
      return [q.x, q.y, q.height + 0.03];
    };
    for (const bs of pit.boxes) {
      const o0 = pit.boxOffset - 1.3;
      const o1 = pit.boxOffset + 1.3;
      const a = bs - 3.2;
      const b2 = bs + 3.2;
      const line = hex(0xf0c020);
      decals.quad(R(a, o0), R(b2, o0), R(b2, o0 + 0.12), R(a, o0 + 0.12), line, UP);
      decals.quad(R(a, o1 - 0.12), R(b2, o1 - 0.12), R(b2, o1), R(a, o1), line, UP);
      decals.quad(R(a, o0), R(a + 0.12, o0), R(a + 0.12, o1), R(a, o1), line, UP);
      decals.quad(R(b2 - 0.12, o0), R(b2, o0), R(b2, o1), R(b2 - 0.12, o1), line, UP);
    }
  }

  // --------------------------------------------------------------- walls
  const walls = new MeshBuilder();
  const concrete = hex(0xc9c9cc);
  const metal = hex(0xb8bcc4);
  const earth = hex(0x4b4a3a);
  for (const side of [1, -1]) {
    const o = side * wall;
    const oo = side * (wall + 0.45);
    for (let i = 0; i < n; i++) {
      const block = Math.floor(i / 5) % 2 === 0 ? CURB_RED : concrete;
      const hint = inwardHint(i, side);
      const out: V3 = [-hint[0], -hint[1], 0];
      walls.quad(P(i, o, 0), P(i + 1, o, 0), P(i + 1, o, WALL_HEIGHT * 0.5), P(i, o, WALL_HEIGHT * 0.5), block, hint);
      walls.quad(P(i, o, WALL_HEIGHT * 0.5), P(i + 1, o, WALL_HEIGHT * 0.5), P(i + 1, o, WALL_HEIGHT), P(i, o, WALL_HEIGHT), metal, hint);
      walls.quad(P(i, o, WALL_HEIGHT), P(i + 1, o, WALL_HEIGHT), P(i + 1, oo, WALL_HEIGHT), P(i, oo, WALL_HEIGHT), concrete, UP);
      walls.quad(P(i, oo, WALL_HEIGHT), P(i + 1, oo, WALL_HEIGHT), P(i + 1, oo, -3.5), P(i, oo, -3.5), earth, out);
    }
  }

  // ------------------------------------------------------------- terrain
  const heightAt = terrainSampler(track);
  const terrain = buildTerrain(track, heightAt);

  // ------------------------------------------------------------- scenery
  const scenery = new MeshBuilder();
  // Pit garages behind the work lane (only where there is room before the barrier).
  const garageRoom = wall - track.pit.outer - 1.2;
  if (garageRoom > 2.5) {
    const depth = Math.min(4, garageRoom);
    const g0 = track.pit.outer + 0.8;
    const roof = hex(0x30343c);
    const wallC = hex(0xdadde2);
    for (const bs of track.pit.boxes) {
      const a = bs - 4.2;
      const b2 = bs + 4.2;
      const q = (s0: number, o: number, dz: number): V3 => {
        const p = track.pointAt(s0, o);
        return [p.x, p.y, p.height + dz];
      };
      const h = track.pointAt(bs).heading;
      const toLeft: V3 = [-Math.sin(h), Math.cos(h), 0];
      const toTrack: V3 = [-toLeft[0], -toLeft[1], 0];
      scenery.quad(q(a, g0, 0), q(b2, g0, 0), q(b2, g0, 3.4), q(a, g0, 3.4), wallC, toTrack);
      scenery.quad(q(a, g0, 3.4), q(b2, g0, 3.4), q(b2, g0 + depth, 3.4), q(a, g0 + depth, 3.4), roof, UP);
      scenery.quad(q(a, g0 + depth, 0), q(b2, g0 + depth, 0), q(b2, g0 + depth, 3.4), q(a, g0 + depth, 3.4), wallC, toLeft);
      scenery.quad(q(a + 0.8, g0 - 0.02, 0.05), q(b2 - 0.8, g0 - 0.02, 0.05), q(b2 - 0.8, g0 - 0.02, 2.6), q(a + 0.8, g0 - 0.02, 2.6), hex(0x1a1c22), toTrack);
    }
  }


  // Start/finish gantry spanning the track beyond the barriers.
  {
    const span = wall + 1.8;
    const gantryColor = hex(0x2b2f36);
    scenery.box(...gp(P(0, span, -TERRAIN_DROP + 4.2)), 1.0, 1.0, 9.4, gantryColor);
    scenery.box(...gp(P(0, -span, -TERRAIN_DROP + 4.2)), 1.0, 1.0, 9.4, gantryColor);
    const mid = P(0, 0, 8.6);
    const h0 = track.headings[0];
    scenery.setTransform(mat4Multiply(mat4Translation(mid[0], mid[1], mid[2]), mat4RotationZ(h0)));
    scenery.box(0, 0, 0, 1.6, span * 2, 1.2, gantryColor);
    scenery.box(-0.85, 0, 0, 0.1, 15, 1.0, hex(0xffb000));
    scenery.box(0.85, 0, 0, 0.1, 15, 1.0, hex(0x1c3fa0));
    for (let k = -3; k <= 3; k++) scenery.box(0.9, k * 2.2, -0.9, 0.2, 0.5, 0.3, k % 2 === 0 ? hex(0xd22a22) : hex(0x20c040));
    scenery.setTransform(null);
  }

  // Grandstands on the main straight (both sides) and one on the far side of the track.
  const stand = (s: number, side: number, length: number): void => {
    const base = track.pointAt(s, side * (wall + 8));
    const g = P(Math.round(s / track.spacing), side * (wall + 8));
    scenery.setTransform(mat4Multiply(mat4Translation(g[0], g[1], base.height - TERRAIN_DROP), mat4RotationZ(base.heading + (side > 0 ? 0 : Math.PI))));
    const tiers = 8;
    const depth = 2.4;
    const rise = 1.0;
    const palette = [hex(0xd22a22), hex(0x1c3fa0), hex(0xf2c200), hex(0xf2f2f2)];
    for (let t = 0; t < tiers; t++) {
      const yc = 1 + t * depth + depth / 2;
      scenery.box(0, yc, ((t + 1) * rise) / 2, length, depth, (t + 1) * rise, hex(0x8d8f94));
      for (let sec = 0; sec < 10; sec++) {
        const sx = -length / 2 + (sec + 0.5) * (length / 10);
        scenery.box(sx, yc + 0.2, (t + 1) * rise + 0.07, length / 10 - 0.5, depth - 0.6, 0.14, palette[(sec + t) % palette.length]);
      }
      const fans = Math.floor(length * 0.7);
      for (let f = 0; f < fans; f++) {
        const fx = (rnd() - 0.5) * (length - 2);
        const fc = mixRGB(hex(0x2a2f3a), hex(0xffffff), rnd());
        const shirt: RGB = rnd() < 0.5 ? fc : palette[Math.floor(rnd() * 4)];
        scenery.box(fx, yc + 0.3, (t + 1) * rise + 0.55, 0.45, 0.4, 0.8, shirt);
        scenery.box(fx, yc + 0.3, (t + 1) * rise + 1.07, 0.26, 0.26, 0.26, hex(0xe0b090));
      }
    }
    const top = tiers * rise;
    scenery.box(0, 1 + (tiers * depth) / 2 + 1, top + 5, length + 2, tiers * depth + 4, 0.35, hex(0xe8eaee));
    for (const px of [-length / 2, 0, length / 2]) scenery.box(px, 1 + tiers * depth + 1.5, (top + 5) / 2, 0.4, 0.4, top + 5, hex(0x55595f));
    scenery.setTransform(null);
  };
  stand(120, 1, 95);
  stand(120, -1, 95);
  stand(Math.max(300, track.length * 0.62), 1, 60);

  // Advertising hoardings along straights.
  const adColors = [hex(0xff7a00), hex(0x00a6a6), hex(0xc2185b), hex(0xffd400), hex(0x3f51b5)];
  for (let i = 10, k = 0; i < n; i += 26, k++) {
    if (curv(i) > 1 / 500) continue;
    const side = k % 2 === 0 ? 1 : -1;
    const g = P(i, side * (wall + 1.3));
    scenery.setTransform(mat4Multiply(mat4Translation(g[0], g[1], g[2] - TERRAIN_DROP), mat4RotationZ(track.headings[i])));
    scenery.box(0, 0, 1.0, 9, 0.3, 2.0, adColors[k % adColors.length]);
    scenery.box(0, -side * 0.18, 1.0, 9, 0.06, 0.5, hex(0xffffff));
    scenery.box(-3.5, 0, 0.5, 0.25, 0.25, 1.0, hex(0x44484f));
    scenery.box(3.5, 0, 0.5, 0.25, 0.25, 1.0, hex(0x44484f));
    scenery.setTransform(null);
  }

  // Trees scattered outside the corridor.
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < n; i++) {
    minX = Math.min(minX, track.xs[i]);
    maxX = Math.max(maxX, track.xs[i]);
    minY = Math.min(minY, track.ys[i]);
    maxY = Math.max(maxY, track.ys[i]);
  }
  let trees = 0;
  for (let attempt = 0; attempt < 6000 && trees < 900; attempt++) {
    const x = lerp(minX - 700, maxX + 700, rnd());
    const y = lerp(minY - 700, maxY + 700, rnd());
    const s = heightAt(x, y);
    if (s.distance < wall + 14) continue;
    const forest = valueNoise2(x * 0.004, y * 0.004, 12);
    if (s.distance < 120 && forest < 0.35 && rnd() < 0.6) continue;
    const k = 0.7 + rnd() * 0.9;
    const tone = 0.8 + rnd() * 0.4;
    scenery.cylinderZ(x, y, s.height - 0.3, 0.28 * k, 3.2 * k, 6, hex(0x5a3d22));
    scenery.cone(x, y, s.height + 2.0 * k, 2.6 * k, 6.5 * k, 8, scaleRGB(hex(0x1f5a28), tone));
    scenery.cone(x, y, s.height + 5.2 * k, 1.9 * k, 5.2 * k, 8, scaleRGB(hex(0x266d30), tone));
    trees++;
  }

  return {
    terrain,
    surface: surface.build(),
    decals: decals.build(),
    walls: walls.build(),
    scenery: scenery.build(),
  };
}

/** Spread a V3 into box() position arguments. */
function gp(p: V3): [number, number, number] {
  return [p[0], p[1], p[2]];
}

export interface TerrainSample {
  height: number;
  /** Distance to the nearest centreline point (m). */
  distance: number;
}

/**
 * Terrain height: hugs the road (1 m below it) near the circuit so the track
 * ribbon always sits on top, then blends into rolling hills.
 */
export function terrainSampler(track: Track): (x: number, y: number) => TerrainSample {
  const wall = track.wallOffset;
  return (x, y) => {
    const q = track.query(x, y);
    const d = Math.hypot(x - q.x, y - q.y);
    const base = q.height - TERRAIN_DROP;
    const hills =
      6 +
      14 * valueNoise2(x * 0.0022, y * 0.0022, 1) +
      5 * valueNoise2(x * 0.007, y * 0.007, 2) +
      Math.max(0, d - 900) * 0.04;
    const w = smoothstep(clamp((d - (wall + 12)) / 240, 0, 1));
    return { height: lerp(base, hills, w), distance: d };
  };
}

function buildTerrain(track: Track, sample: (x: number, y: number) => TerrainSample): MeshData {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < track.count; i++) {
    minX = Math.min(minX, track.xs[i]);
    maxX = Math.max(maxX, track.xs[i]);
    minY = Math.min(minY, track.ys[i]);
    maxY = Math.max(maxY, track.ys[i]);
  }
  const margin = 2400;
  const cell = 32;
  const x0 = minX - margin;
  const y0 = minY - margin;
  const nx = Math.ceil((maxX - minX + 2 * margin) / cell) + 1;
  const ny = Math.ceil((maxY - minY + 2 * margin) / cell) + 1;
  const H = new Float32Array(nx * ny);
  const D = new Float32Array(nx * ny);
  for (let iy = 0; iy < ny; iy++) {
    for (let ix = 0; ix < nx; ix++) {
      const s = sample(x0 + ix * cell, y0 + iy * cell);
      H[iy * nx + ix] = s.height;
      D[iy * nx + ix] = s.distance;
    }
  }
  const b = new MeshBuilder();
  const mown = hex(0x4c8a30);
  const meadow = hex(0x5f9437);
  const forest = hex(0x2f6a2a);
  const dry = hex(0x8a8a3c);
  for (let iy = 0; iy < ny; iy++) {
    for (let ix = 0; ix < nx; ix++) {
      const k = iy * nx + ix;
      const hx = H[iy * nx + Math.min(nx - 1, ix + 1)] - H[iy * nx + Math.max(0, ix - 1)];
      const hy = H[Math.min(ny - 1, iy + 1) * nx + ix] - H[Math.max(0, iy - 1) * nx + ix];
      const gx = -hx / (2 * cell);
      const gy = -hy / (2 * cell);
      const inv = 1 / Math.hypot(gx, gy, 1);
      const nxv: V3 = [gx * inv, gy * inv, inv];
      const x = x0 + ix * cell;
      const y = y0 + iy * cell;
      const n1 = valueNoise2(x * 0.006, y * 0.006, 21);
      const n2 = valueNoise2(x * 0.03, y * 0.03, 22);
      let c = mixRGB(meadow, forest, smoothstep(clamp((n1 - 0.35) / 0.3, 0, 1)));
      c = mixRGB(c, dry, 0.35 * smoothstep(clamp((0.3 - n1) / 0.2, 0, 1)));
      c = mixRGB(mown, c, smoothstep(clamp((D[k] - 40) / 120, 0, 1)));
      c = scaleRGB(c, 0.9 + 0.2 * n2);
      b.vertex([x, y, H[k]], nxv, c);
    }
  }
  for (let iy = 0; iy < ny - 1; iy++) {
    for (let ix = 0; ix < nx - 1; ix++) {
      const a = iy * nx + ix;
      b.tri(a, a + 1, a + nx).tri(a + 1, a + nx + 1, a + nx);
    }
  }
  return b.build();
}
