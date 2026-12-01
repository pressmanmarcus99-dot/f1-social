import { mat4Multiply, mat4RotationY, mat4Translation, type Mat4 } from '../engine/mat4';
import { MeshBuilder, hex, type MeshData, type RGB, type V3 } from '../engine/mesh';
import type { VehicleParams } from '../vehicles/types';

/** Original livery (not based on any real team). */
export interface Livery {
  body: number;
  bodyDark: number;
  accent: number;
}
export const PLAYER_LIVERY: Livery = { body: 0x1c3fa0, bodyDark: 0x14296b, accent: 0xffb000 };
/** Original fictional team colours for the bots. */
export const BOT_LIVERIES: ReadonlyArray<Livery> = [
  { body: 0xc8202a, bodyDark: 0x7a1218, accent: 0xf5f5f5 },
  { body: 0x1f9d55, bodyDark: 0x116033, accent: 0xf2e94e },
  { body: 0xe8e8ea, bodyDark: 0x9a9aa2, accent: 0x222831 },
  { body: 0xf08a1c, bodyDark: 0x9a560e, accent: 0x1c3fa0 },
  { body: 0x7b3fc4, bodyDark: 0x4a2380, accent: 0x4de0d0 },
  { body: 0x20b8c8, bodyDark: 0x107080, accent: 0xff4f8b },
  { body: 0x2a2a30, bodyDark: 0x141418, accent: 0xd01818 },
  { body: 0xe85a9b, bodyDark: 0x9a2d62, accent: 0x1c1c22 },
  { body: 0x9fd030, bodyDark: 0x5f8010, accent: 0x20203a },
  { body: 0x6a7080, bodyDark: 0x3a3f4a, accent: 0xffb000 },
  { body: 0xb08a2a, bodyDark: 0x6a5214, accent: 0xf5f5f5 },
];
let BODY = hex(PLAYER_LIVERY.body);
let BODY_DARK = hex(PLAYER_LIVERY.bodyDark);
let ACCENT = hex(PLAYER_LIVERY.accent);
const CARBON = hex(0x15171c);
const SILVER = hex(0xa8adb5);
const WHITE = hex(0xf0f0f0);
const RED = hex(0xd01818);
const TIRE = hex(0x0d0d0f);
const SIDEWALL = hex(0x18181b);
const RIM = hex(0x8c9099);
const SOFT_MARK = hex(0xe03030);

export interface CarMeshData {
  body: MeshData;
  frontWheel: MeshData;
  rearWheel: MeshData;
  steeringWheel: MeshData;
  shadow: MeshData;
  /** Wheel centre positions in car space (x forward, y left, z up; origin = centre of mass on the ground). */
  wheelPositions: [V3, V3, V3, V3];
  /** Steering wheel mounting transform in car space. */
  steeringMount: Mat4;
}

/** Tapered solid from rear (x0) to front (x1); widths are half-widths, z values are bottom/top at rear and front. */
function loft(b: MeshBuilder, x0: number, x1: number, w0: number, w1: number, zb0: number, zb1: number, zt0: number, zt1: number, c: RGB): void {
  b.hexa(
    [
      [x0, -w0, zb0],
      [x1, -w1, zb1],
      [x1, w1, zb1],
      [x0, w0, zb0],
      [x0, -w0, zt0],
      [x1, -w1, zt1],
      [x1, w1, zt1],
      [x0, w0, zt0],
    ],
    c,
  );
}

function sidepod(b: MeshBuilder, side: 1 | -1, c: RGB): void {
  const y = (v: number): number => v * side;
  b.hexa(
    [
      [-1.55, y(0.2), 0.12],
      [0.75, y(0.27), 0.12],
      [0.75, y(0.76), 0.12],
      [-1.55, y(0.46), 0.12],
      [-1.55, y(0.2), 0.4],
      [0.75, y(0.27), 0.62],
      [0.75, y(0.76), 0.6],
      [-1.55, y(0.46), 0.34],
    ],
    c,
  );
  b.box(0.76, y(0.52), 0.37, 0.05, 0.36, 0.26, CARBON); // inlet
  b.box(0.3, y(0.5), 0.63, 1.0, 0.04, 0.03, ACCENT); // accent stripe
}

function wheel(hw: number): MeshData {
  const b = new MeshBuilder();
  const R = 0.33;
  b.cylinderY([0, 0, 0], R, hw, 28, TIRE);
  for (const s of [1, -1] as const) {
    b.discY([0, 0, 0], 0.205, R, s * hw, s, 28, SIDEWALL);
    b.discY([0, 0, 0], 0.0, 0.205, s * (hw - 0.012), s, 20, RIM);
    b.discY([0, 0, 0], 0.255, 0.285, s * (hw + 0.002), s, 8, SOFT_MARK, 0, 1.3); // tyre compound mark (shows the wheel spinning)
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2;
      b.beam([0.03 * Math.cos(a), s * (hw - 0.006), 0.03 * Math.sin(a)], [0.19 * Math.cos(a), s * (hw - 0.006), 0.19 * Math.sin(a)], 0.035, CARBON);
    }
    b.discY([0, 0, 0], 0, 0.05, s * (hw - 0.002), s, 10, ACCENT);
  }
  return b.build();
}

function steeringWheel(): MeshData {
  const b = new MeshBuilder();
  const r = 0.13;
  const seg = 14;
  for (let k = 0; k < seg; k++) {
    const a0 = (k / seg) * Math.PI * 2;
    const a1 = ((k + 1) / seg) * Math.PI * 2;
    b.beam([0, r * Math.cos(a0), r * Math.sin(a0)], [0, r * Math.cos(a1), r * Math.sin(a1)], 0.03, CARBON);
  }
  b.box(0, 0, 0, 0.05, 0.2, 0.1, CARBON);
  b.box(-0.03, 0, 0.02, 0.02, 0.15, 0.06, hex(0x1d2a40)); // display
  b.box(-0.045, 0, 0.02, 0.01, 0.1, 0.035, hex(0x38d0ff));
  b.box(0, -0.15, 0, 0.06, 0.05, 0.12, hex(0x222226)); // grips
  b.box(0, 0.15, 0, 0.06, 0.05, 0.12, hex(0x222226));
  for (let k = 0; k < 5; k++) b.box(-0.04, (k - 2) * 0.03, 0.075, 0.015, 0.02, 0.015, k < 2 ? hex(0x30d050) : k < 4 ? hex(0xf0c020) : RED);
  return b.build();
}

export function buildCarModel(p: VehicleParams, livery: Livery = PLAYER_LIVERY): CarMeshData {
  BODY = hex(livery.body);
  BODY_DARK = hex(livery.bodyDark);
  ACCENT = hex(livery.accent);
  const a = p.wheelbase * (1 - p.frontWeightFraction); // CG to front axle
  const bb = p.wheelbase - a; // CG to rear axle
  const R = p.wheelRadius;
  const b = new MeshBuilder();

  // Floor, diffuser, chassis, nose.
  loft(b, -2.2, 2.1, 0.62, 0.62, 0.05, 0.05, 0.1, 0.1, CARBON);
  loft(b, -2.6, -1.7, 0.55, 0.46, 0.16, 0.05, 0.22, 0.12, CARBON);
  loft(b, -0.9, 1.9, 0.3, 0.22, 0.1, 0.12, 0.55, 0.46, BODY);
  loft(b, 1.9, 2.74, 0.22, 0.07, 0.12, 0.1, 0.46, 0.27, BODY);
  loft(b, 2.5, 2.75, 0.07, 0.05, 0.1, 0.1, 0.27, 0.26, ACCENT); // nose tip
  sidepod(b, 1, BODY);
  sidepod(b, -1, BODY);
  // Engine cover, dorsal fin, airbox and driver.
  loft(b, -2.3, -0.2, 0.07, 0.24, 0.22, 0.3, 0.36, 0.66, BODY);
  loft(b, -2.3, -0.5, 0.015, 0.015, 0.4, 0.6, 0.55, 0.9, ACCENT);
  loft(b, -0.6, 0.15, 0.2, 0.2, 0.5, 0.55, 0.98, 0.94, BODY_DARK);
  b.box(0.16, 0, 0.78, 0.04, 0.2, 0.3, CARBON);
  b.ellipsoid([0.02, 0, 0.73], 0.15, 0.13, 0.14, 14, 9, (nz) => (nz > 0.15 ? WHITE : RED));
  b.box(0.16, 0, 0.74, 0.04, 0.22, 0.07, hex(0x0a0a0d)); // visor
  // Halo: thin front pillar, arms over the cockpit opening, rear legs mounted to the chassis sides
  // beside (never above) the driver's eye point so the cockpit camera keeps a clear view.
  b.beam([0.82, 0, 0.5], [0.74, 0, 0.92], 0.04, CARBON);
  for (const s of [1, -1]) {
    b.beam([0.74, s * 0.02, 0.92], [0.5, s * 0.34, 0.97], 0.028, CARBON);
    b.beam([0.5, s * 0.34, 0.97], [-0.2, s * 0.32, 0.5], 0.03, CARBON);
  }
  // Mirrors.
  for (const s of [1, -1]) {
    b.beam([0.85, s * 0.28, 0.55], [0.95, s * 0.42, 0.62], 0.025, CARBON);
    b.box(0.95, s * 0.46, 0.63, 0.12, 0.1, 0.07, BODY_DARK);
  }
  // Front wing.
  const fx = a + 0.6;
  b.box(fx, 0, 0.085, 0.34, 1.84, 0.03, CARBON);
  b.box(fx - 0.12, 0, 0.145, 0.26, 1.76, 0.025, ACCENT);
  b.box(fx - 0.2, 0, 0.2, 0.2, 1.5, 0.02, BODY);
  for (const s of [1, -1]) {
    b.box(fx - 0.05, s * 0.935, 0.14, 0.5, 0.03, 0.24, BODY_DARK);
    b.beam([2.55, s * 0.06, 0.2], [fx, s * 0.06, 0.1], 0.04, CARBON);
  }
  // Rear wing, beam wing, pylons, rear light.
  b.box(-2.62, 0, 1.02, 0.28, 1.04, 0.025, ACCENT);
  b.box(-2.5, 0, 0.94, 0.24, 1.04, 0.025, BODY);
  b.box(-2.58, 0, 0.44, 0.24, 0.9, 0.025, CARBON);
  for (const s of [1, -1]) b.box(-2.56, s * 0.54, 0.76, 0.5, 0.03, 0.62, BODY_DARK);
  b.beam([-2.1, 0, 0.4], [-2.52, 0, 0.94], 0.06, CARBON);
  b.box(-2.31, 0, 0.42, 0.03, 0.1, 0.06, RED);

  // Suspension arms.
  const hubs: V3[] = [
    [a, p.trackFront / 2, R],
    [a, -p.trackFront / 2, R],
    [-bb, p.trackRear / 2, R],
    [-bb, -p.trackRear / 2, R],
  ];
  hubs.forEach((h, i) => {
    const s = Math.sign(h[1]);
    const front = i < 2;
    const inner = front ? 1.8 : -1.2;
    const span = front ? 0.28 : 0.3;
    const hubOut = s * (Math.abs(h[1]) - (front ? 0.16 : 0.21));
    for (const dx of [-span, span]) {
      b.beam([inner + dx * 0.4, s * 0.22, 0.3], [h[0], hubOut, h[2] + 0.1], 0.03, SILVER);
      b.beam([inner + dx * 0.4, s * 0.25, 0.16], [h[0], hubOut, h[2] - 0.1], 0.03, SILVER);
    }
  });

  const mount = mat4Multiply(mat4Translation(0.98, 0, 0.62), mat4RotationY(0.42));

  const shadow = new MeshBuilder();
  const seg = 24;
  for (let k = 0; k < seg; k++) {
    const t0 = (k / seg) * Math.PI * 2;
    const t1 = ((k + 1) / seg) * Math.PI * 2;
    const c = shadow.vertex([0, 0, 0], [0, 0, 1], [0, 0, 0]);
    const e0 = shadow.vertex([Math.cos(t0) * 2.75, Math.sin(t0) * 1.15, 0], [0, 0, 1], [0, 0, 0]);
    const e1 = shadow.vertex([Math.cos(t1) * 2.75, Math.sin(t1) * 1.15, 0], [0, 0, 1], [0, 0, 0]);
    shadow.tri(c, e0, e1).tri(c, e1, e0);
  }

  return {
    body: b.build(),
    frontWheel: wheel(0.15),
    rearWheel: wheel(0.2),
    steeringWheel: steeringWheel(),
    shadow: shadow.build(),
    wheelPositions: hubs as [V3, V3, V3, V3],
    steeringMount: mount,
  };
}

