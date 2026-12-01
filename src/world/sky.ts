import { clamp } from '../core/math';
import { mulberry32, valueNoise2 } from '../core/random';
import { MeshBuilder, mixRGB, type MeshData, type RGB, type V3 } from '../engine/mesh';

export const HORIZON: RGB = [0.74, 0.85, 0.95];
const ZENITH: RGB = [0.16, 0.38, 0.8];

/** Sky dome (centred on the camera) with a sun disc. Unlit, drawn first. */
export function buildSkyDome(sunDir: V3): MeshData {
  const b = new MeshBuilder();
  const R = 4000;
  b.ellipsoid([0, 0, 0], R, R, R, 32, 20, (nz) => {
    if (nz <= 0) return HORIZON;
    return mixRGB(HORIZON, ZENITH, Math.pow(clamp(nz, 0, 1), 0.5));
  });
  // Sun: bright disc plus a larger soft halo, built facing the origin.
  const s = sunDir;
  const up: V3 = Math.abs(s[2]) > 0.95 ? [1, 0, 0] : [0, 0, 1];
  const ux = [s[1] * up[2] - s[2] * up[1], s[2] * up[0] - s[0] * up[2], s[0] * up[1] - s[1] * up[0]];
  const ul = Math.hypot(ux[0], ux[1], ux[2]);
  const ex: V3 = [ux[0] / ul, ux[1] / ul, ux[2] / ul];
  const ey: V3 = [s[1] * ex[2] - s[2] * ex[1], s[2] * ex[0] - s[0] * ex[2], s[0] * ex[1] - s[1] * ex[0]];
  const disc = (dist: number, radius: number, color: RGB, seg = 24) => {
    const c: V3 = [s[0] * dist, s[1] * dist, s[2] * dist];
    for (let k = 0; k < seg; k++) {
      const a0 = (k / seg) * Math.PI * 2;
      const a1 = ((k + 1) / seg) * Math.PI * 2;
      const p = (a: number): V3 => [
        c[0] + (ex[0] * Math.cos(a) + ey[0] * Math.sin(a)) * radius,
        c[1] + (ex[1] * Math.cos(a) + ey[1] * Math.sin(a)) * radius,
        c[2] + (ex[2] * Math.cos(a) + ey[2] * Math.sin(a)) * radius,
      ];
      const i0 = b.vertex(c, [0, 0, 1], color);
      const i1 = b.vertex(p(a0), [0, 0, 1], color);
      const i2 = b.vertex(p(a1), [0, 0, 1], color);
      b.tri(i0, i1, i2).tri(i0, i2, i1);
    }
  };
  disc(3800, 520, mixRGB(HORIZON, [1, 0.95, 0.8], 0.35));
  disc(3790, 170, [1, 0.98, 0.9]);
  return b.build();
}

/** Two layers of distant mountains around the camera (unlit, colours baked toward the horizon). */
export function buildMountains(): MeshData {
  const b = new MeshBuilder();
  const layers: Array<{ radius: number; height: number; color: RGB; seed: number }> = [
    { radius: 3300, height: 520, color: [0.58, 0.68, 0.8], seed: 3 },
    { radius: 2700, height: 330, color: [0.46, 0.58, 0.66], seed: 11 },
  ];
  const seg = 120;
  for (const L of layers) {
    for (let k = 0; k < seg; k++) {
      const a0 = (k / seg) * Math.PI * 2;
      const a1 = ((k + 1) / seg) * Math.PI * 2;
      const h = (a: number) => 40 + L.height * Math.pow(valueNoise2(Math.cos(a) * 3 + 20, Math.sin(a) * 3 + 20, L.seed), 1.4);
      const base: RGB = mixRGB(HORIZON, L.color, 0.15);
      const p = (a: number, z: number): V3 => [Math.cos(a) * L.radius, Math.sin(a) * L.radius, z];
      const i0 = b.vertex(p(a0, -80), [0, 0, 1], base);
      const i1 = b.vertex(p(a1, -80), [0, 0, 1], base);
      const i2 = b.vertex(p(a1, h(a1)), [0, 0, 1], L.color);
      const i3 = b.vertex(p(a0, h(a0)), [0, 0, 1], L.color);
      b.tri(i0, i1, i2).tri(i0, i2, i3);
    }
  }
  return b.build();
}

/** A handful of flat-bottomed clouds at fixed world positions. */
export function buildClouds(): MeshData {
  const b = new MeshBuilder();
  const rnd = mulberry32(77);
  for (let i = 0; i < 22; i++) {
    const ang = rnd() * Math.PI * 2;
    const dist = 400 + rnd() * 2600;
    const cx = 450 + Math.cos(ang) * dist;
    const cy = 300 + Math.sin(ang) * dist;
    const cz = 650 + rnd() * 450;
    const puffs = 3 + Math.floor(rnd() * 3);
    for (let p = 0; p < puffs; p++) {
      const rx = 150 + rnd() * 220;
      b.ellipsoid(
        [cx + (p - puffs / 2) * rx * 0.9, cy + (rnd() - 0.5) * 120, cz + rnd() * 30],
        rx,
        90 + rnd() * 80,
        45 + rnd() * 35,
        12,
        6,
        (nz) => mixRGB([0.8, 0.85, 0.92], [1, 1, 1], clamp(nz * 0.5 + 0.5, 0, 1)),
      );
    }
  }
  return b.build();
}
