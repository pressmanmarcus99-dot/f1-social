import { mat4Multiply, mat4RotationZ, mat4Translation, type Mat4 } from '../engine/mat4';
import { MeshBuilder, hex, type MeshData, type RGB } from '../engine/mesh';
import type { Track } from '../tracks/track';
import { CELL, furnitureDef, type FurnitureKind } from './catalog';
import { FLOORS, RC, WALL_H, WALL_T, allEdges, edgeKind, spawnPoint, type Plan } from './plan';
import { footprint, type Placed } from './layout';

// ===================================================================== LIVE: the grandstand
// The walkable stand is the circuit's own main-straight grandstand (see world/circuitMesh.ts: tiers 8 × 2.4 m deep, 1 m high,
// starting 1 m from its local origin). Local frame: x' along the stand, y' away from the track, z up from the ground.

export const STAND_S = 120;
export const STAND_TIERS = 8;
export const STAND_DEPTH = 2.4;
export const STAND_RISE = 1.0;
export const STAND_HALF_LENGTH = 47.5;
const TOP_Y = 1 + STAND_TIERS * STAND_DEPTH; // 20.2: back edge of the top tier
export const PROMENADE_Y1 = 33;
export const PROMENADE_Z = STAND_TIERS * STAND_RISE;

export interface LiveFrame {
  /** Local → world: 2D rotation + translation, and the ground height at the stand's origin. */
  ox: number;
  oy: number;
  heading: number;
  baseZ: number;
}

export function liveFrame(track: Track): LiveFrame {
  const base = track.pointAt(STAND_S, -(track.wallOffset + 8));
  return { ox: base.x, oy: base.y, heading: base.heading + Math.PI, baseZ: base.height - 1.0 };
}

export function liveToWorld(f: LiveFrame, x: number, y: number): { x: number; y: number } {
  const c = Math.cos(f.heading);
  const s = Math.sin(f.heading);
  return { x: f.ox + x * c - y * s, y: f.oy + x * s + y * c };
}

export function liveMatrix(f: LiveFrame): Mat4 {
  return mat4Multiply(mat4Translation(f.ox, f.oy, f.baseZ), mat4RotationZ(f.heading));
}

/** Floor height (above the stand's ground) at a local point. Tier steps, then the flat promenade behind. */
export function liveFloor(x: number, y: number): number {
  void x;
  if (y < 1) return 0;
  if (y >= TOP_Y) return PROMENADE_Z;
  return (Math.floor((y - 1) / STAND_DEPTH) + 1) * STAND_RISE;
}

export interface Poi {
  id: string;
  kind: 'food' | 'vendor' | 'bet';
  label: string;
  x: number;
  y: number;
  color: number;
}

const STALL_Y = 29.2;
export const LIVE_POIS: ReadonlyArray<Poi> = [
  { id: 'burger', kind: 'food', label: 'Burger stall', x: -36, y: STALL_Y, color: 0xd9481f },
  { id: 'snacks', kind: 'food', label: 'Snack bar', x: -20, y: STALL_Y, color: 0x2a8f4f },
  { id: 'vendor', kind: 'vendor', label: 'Staff counter: work a shift', x: 20, y: STALL_Y, color: 0x2a5fb0 },
  { id: 'bet', kind: 'bet', label: 'Betting booth', x: 36, y: STALL_Y, color: 0x8a2ab0 },
];
export const POI_REACH = 3.4;

export interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}
export const LIVE_BLOCKERS: ReadonlyArray<Rect> = [
  ...LIVE_POIS.map((p) => ({ x0: p.x - 2.5, x1: p.x + 2.5, y0: p.y - 0.8, y1: PROMENADE_Y1 })),
];
export const LIVE_BOUNDS: Rect = { x0: -STAND_HALF_LENGTH + 0.8, x1: STAND_HALF_LENGTH - 0.8, y0: 1.4, y1: PROMENADE_Y1 - 0.6 };
export const LIVE_SPAWN = { x: 0, y: 25, yaw: -Math.PI / 2 };

/** Extra geometry in the stand's frame: the promenade behind the top tier, stalls, signs, railings. */
export function buildLiveExtras(): MeshData {
  const b = new MeshBuilder();
  const len = STAND_HALF_LENGTH * 2;
  const z0 = PROMENADE_Z;
  // Promenade floor and back wall.
  b.box(0, (TOP_Y + PROMENADE_Y1) / 2, z0 / 2, len, PROMENADE_Y1 - TOP_Y, z0, hex(0x9a9ca2));
  b.box(0, PROMENADE_Y1 + 0.2, z0 + 1.6, len, 0.4, 3.2, hex(0x6c7078));
  for (let x = -STAND_HALF_LENGTH + 2; x < STAND_HALF_LENGTH; x += 4) b.box(x, TOP_Y + 1.5, z0 + 0.5, 0.3, 0.3, 1.0, hex(0xc8cad0)); // top-tier handrail posts
  b.box(0, TOP_Y + 1.5, z0 + 1.0, len, 0.12, 0.1, hex(0xc8cad0));
  // Front railing at the bottom, so nobody walks onto the track.
  b.box(0, 0.7, 0.55, len, 0.15, 1.1, hex(0x3d4148));
  // Side walls of the promenade.
  for (const sx of [-1, 1]) b.box(sx * (STAND_HALF_LENGTH + 0.2), (TOP_Y + PROMENADE_Y1) / 2, z0 + 1, 0.4, PROMENADE_Y1 - TOP_Y, 2, hex(0x6c7078));
  // Stalls.
  for (const p of LIVE_POIS) {
    const c = hex(p.color);
    const shade: RGB = [c[0] * 0.7, c[1] * 0.7, c[2] * 0.7];
    b.box(p.x, p.y + 0.6, z0 + 1.05, 4.8, 0.7, 2.1, hex(0xe9e6df)); // counter body
    b.box(p.x, p.y + 0.25, z0 + 1.1, 5, 0.25, 0.1, hex(0x4a4d55)); // counter top
    b.box(p.x, p.y + 2.1, z0 + 1.5, 4.8, 2.2, 3.0, hex(0xdcd9d2)); // back room
    b.box(p.x, p.y + 0.2, z0 + 3.1, 5.2, 2.2, 0.15, c); // awning
    for (let i = -2; i <= 2; i++) if (i % 2 === 0) b.box(p.x + i * 1.0, p.y + 0.2, z0 + 3.12, 0.5, 2.2, 0.16, hex(0xf2f2f2));
    b.box(p.x, p.y - 0.8, z0 + 3.5, 4.6, 0.2, 0.7, shade); // sign
    b.box(p.x - 2.35, p.y + 0.3, z0 + 1.55, 0.12, 0.12, 3.1, hex(0x4a4d55)); // awning posts
    b.box(p.x + 2.35, p.y + 0.3, z0 + 1.55, 0.12, 0.12, 3.1, hex(0x4a4d55));
    if (p.kind === 'bet') {
      b.box(p.x, p.y + 1.0, z0 + 2.4, 3.6, 0.1, 1.0, hex(0x15181c)); // odds board
      for (let i = 0; i < 4; i++) b.box(p.x - 1.35 + i * 0.9, p.y + 0.94, z0 + 2.4, 0.6, 0.05, 0.1, i % 2 ? hex(0x38d35a) : hex(0xffb000));
    }
  }
  // Benches on the promenade.
  for (const x of [-8, 8]) {
    b.box(x, 24, z0 + 0.45, 3, 0.6, 0.12, hex(0x7a5a3a));
    b.box(x, 23.75, z0 + 0.8, 3, 0.1, 0.6, hex(0x7a5a3a));
  }
  return b.build();
}

// ===================================================================== HOME interior
export interface HomeMeshes {
  shell: MeshData;
  ceiling: MeshData;
}

const OUTSIDE_WALL = 0x8f897c;

/**
 * Floors, walls (with doors, openings and windows), garden and ceilings of a property, from its floor plan.
 * Coordinates: x/y in metres from the plot's corner, z up.
 */
export function buildHomeShell(plan: Plan): HomeMeshes {
  const b = new MeshBuilder();
  const T = WALL_T;
  // Garden around the building.
  b.box(plan.plotW / 2, plan.plotD / 2, -0.12, plan.plotW + 24, plan.plotD + 24, 0.1, hex(0x5d8f45));
  b.box(plan.plotW / 2, plan.plotD / 2, -0.065, plan.plotW, plan.plotD, 0.02, hex(0x6a9a50));
  // Floors, room by room.
  for (const r of plan.rooms) {
    const f = FLOORS[r.floor];
    const base = hex(f.color);
    const alt = hex(f.alt);
    for (let j = 0; j < r.d; j++) {
      for (let i = 0; i < r.w; i++) {
        const cx = (r.x + i + 0.5) * RC;
        const cy = (r.y + j + 0.5) * RC;
        if (r.floor === 'wood') {
          b.box(cx, cy - 0.25, -0.025, RC, 0.5 * RC - 0.01, 0.05, base);
          b.box(cx, cy + 0.25, -0.025, RC, 0.5 * RC - 0.01, 0.05, alt);
        } else if (r.floor === 'carpet') b.box(cx, cy, -0.025, RC, RC, 0.05, base);
        else b.box(cx, cy, -0.025, RC, RC, 0.05, (i + j) % 2 ? base : alt);
      }
    }
  }
  const posts = new Set<string>();
  const post = (x: number, y: number) => {
    const k = `${x}:${y}`;
    if (posts.has(k)) return;
    posts.add(k);
    // Straight runs of wall need no post (it would sit flush with the wall faces and flicker).
    const has = (axis: 'h' | 'v', ex: number, ey: number) => edgeKind(plan, axis, ex, ey) !== 'none';
    const l = has('h', x - 1, y), r = has('h', x, y), u = has('v', x, y - 1), d = has('v', x, y);
    if ((l && r && !u && !d) || (u && d && !l && !r)) return;
    b.box(x * RC, y * RC, WALL_H / 2, T, T, WALL_H, hex(0xe9e5dc));
  };
  for (const e of allEdges(plan)) {
    const horiz = e.axis === 'h';
    const along = (u: number, v: number) => (horiz ? [e.x * RC + u, e.y * RC + v] : [e.x * RC + v, e.y * RC + u]);
    // a box on the wall line: u along the wall (0..RC), v across (offset from the line), lengths
    const piece = (u0: number, u1: number, z0: number, z1: number, v: number, thick: number, col: RGB) => {
      if (u1 <= u0 || z1 <= z0) return;
      const [cx, cy] = along((u0 + u1) / 2, v);
      if (horiz) b.box(cx, cy, (z0 + z1) / 2, u1 - u0, thick, z1 - z0, col);
      else b.box(cx, cy, (z0 + z1) / 2, thick, u1 - u0, z1 - z0, col);
    };
    const colA = hex(e.a ? e.a.wall : OUTSIDE_WALL); // north / west side
    const colB = hex(e.b ? e.b.wall : OUTSIDE_WALL); // south / east side
    const sides = (u0: number, u1: number, z0: number, z1: number) => {
      piece(u0, u1, z0, z1, -T / 4, T / 2, colA);
      piece(u0, u1, z0, z1, T / 4, T / 2, colB);
    };
    post(horiz ? e.x : e.x, horiz ? e.y : e.y);
    post(horiz ? e.x + 1 : e.x, horiz ? e.y : e.y + 1);
    if (e.kind === 'wall') sides(0, RC, 0, WALL_H);
    else if (e.kind === 'window') {
      sides(0, RC, 0, 0.9);
      sides(0, RC, 2.1, WALL_H);
      sides(0, 0.1, 0.9, 2.1);
      sides(RC - 0.1, RC, 0.9, 2.1);
      piece(0.1, RC - 0.1, 0.9, 2.1, 0, 0.03, hex(0x9fd0f0));
      piece(0.1, RC - 0.1, 0.88, 0.94, 0, T + 0.04, hex(0xf2f0ea)); // sill
    } else if (e.kind === 'door') {
      sides(0, 0.05, 0, 2.1);
      sides(RC - 0.05, RC, 0, 2.1);
      sides(0, RC, 2.1, WALL_H);
      const exterior = !e.a || !e.b;
      if (exterior) piece(0.05, RC - 0.05, 0, 2.1, 0, 0.06, hex(0x6b4a2c)); // closed front door
      else {
        piece(0.0, 0.05, 0, 2.1, -T, 0.05, hex(0xe9e5dc));
        piece(RC - 0.05, RC, 0, 2.1, -T, 0.05, hex(0xe9e5dc));
      }
    } else if (e.kind === 'open') {
      // a short nib on each side so the knocked-through wall still reads as an opening
      sides(0, 0.08, 0, WALL_H);
      sides(RC - 0.08, RC, 0, WALL_H);
      sides(0, RC, 2.35, WALL_H);
    }
  }
  const c = new MeshBuilder();
  for (const r of plan.rooms) c.box((r.x + r.w / 2) * RC, (r.y + r.d / 2) * RC, WALL_H + 0.05, r.w * RC + T, r.d * RC + T, 0.1, hex(0xf4f2ee));
  return { shell: b.build(), ceiling: c.build() };
}

/** Where the player appears when entering a property (just inside the front door), and which way they look. */
export function homeSpawn(plan: Plan): { x: number; y: number; yaw: number } {
  return spawnPoint(plan);
}

/** One furniture piece in its own frame: centred on (0,0), floor at z=0, front facing +y (rotation 0). */
function addFurniture(b: MeshBuilder, kind: FurnitureKind, w: number, d: number, on: boolean): void {
  const def = furnitureDef(kind)!;
  const c = hex(def.color);
  const dark = (k: number): RGB => [c[0] * k, c[1] * k, c[2] * k];
  switch (kind) {
    case 'bed':
      b.box(0, 0, 0.2, w, d, 0.4, hex(0x5a4028));
      b.box(0, 0.1, 0.5, w - 0.1, d - 0.3, 0.25, hex(0xf0efe9));
      b.box(0, 0.1, 0.62, w - 0.1, d * 0.62, 0.06, c);
      b.box(0, -d / 2 + 0.3, 0.68, w * 0.8, 0.3, 0.14, hex(0xffffff));
      b.box(0, -d / 2 + 0.05, 0.7, w, 0.1, 0.8, hex(0x5a4028));
      break;
    case 'sofa':
    case 'armchair':
      b.box(0, 0, 0.2, w, d, 0.4, dark(0.7));
      b.box(0, 0.1, 0.5, w - 0.2, d - 0.3, 0.22, c);
      b.box(0, d / 2 - 0.12, 0.62, w, 0.24, 0.85 - 0.2, dark(0.85));
      b.box(-w / 2 + 0.1, 0, 0.45, 0.2, d, 0.5, dark(0.85));
      b.box(w / 2 - 0.1, 0, 0.45, 0.2, d, 0.5, dark(0.85));
      break;
    case 'table':
    case 'desk':
      b.box(0, 0, def.h - 0.03, w, d, 0.06, c);
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) b.box(sx * (w / 2 - 0.06), sy * (d / 2 - 0.06), (def.h - 0.06) / 2, 0.06, 0.06, def.h - 0.06, dark(0.6));
      if (kind === 'desk') b.box(0, d / 2 - 0.2, def.h + 0.2, w * 0.45, 0.04, 0.3, hex(0x1a1c20)); // monitor
      break;
    case 'chair':
      b.box(0, 0, 0.45, w * 0.9, d * 0.9, 0.06, c);
      b.box(0, d * 0.42, 0.75, w * 0.9, 0.05, 0.55, c);
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) b.box(sx * 0.18, sy * 0.18, 0.22, 0.04, 0.04, 0.44, dark(0.6));
      break;
    case 'shelf':
      b.box(0, 0, def.h / 2, w, d, def.h, c);
      for (let i = 0; i < 5; i++) b.box(0, -0.02, 0.3 + i * 0.4, w - 0.08, d, 0.04, dark(1.3 > 1 ? 1 : 1));
      for (let i = 0; i < 4; i++) for (let k = 0; k < 8; k++) b.box(-w / 2 + 0.12 + k * ((w - 0.2) / 8), -d / 2 + 0.05, 0.5 + i * 0.4, 0.07, 0.15, 0.28, k % 3 === 0 ? hex(0xb03030) : k % 3 === 1 ? hex(0x3060a0) : hex(0xe0c050));
      break;
    case 'fridge':
      b.box(0, 0, def.h / 2, w, d, def.h, c);
      b.box(0, -d / 2 - 0.01, 1.35, w * 0.9, 0.02, 0.02, hex(0x555a60));
      b.box(w / 2 - 0.12, -d / 2 - 0.03, 1.2, 0.04, 0.04, 0.5, hex(0x555a60));
      break;
    case 'plant':
      b.cylinderZ(0, 0, 0, 0.2, 0.4, 10, hex(0x9a5a38));
      b.cone(0, 0, 0.4, 0.34, 0.8, 8, c);
      break;
    case 'lamp':
      b.cylinderZ(0, 0, 0, 0.15, 0.04, 10, hex(0x333840));
      b.cylinderZ(0, 0, 0, 0.025, 1.45, 6, hex(0x333840));
      b.cone(0, 0, 1.4, 0.26, 0.3, 10, c);
      break;
    case 'rug':
      b.box(0, 0, 0.01, w, d, 0.02, c);
      b.box(0, 0, 0.022, w - 0.3, d - 0.3, 0.012, dark(0.7));
      break;
    case 'toilet':
      b.cylinderZ(0, -0.04, 0, 0.17, 0.4, 10, c);
      b.box(0, d * 0.32, 0.5, 0.36, 0.16, 0.42, c);
      b.box(0, -0.04, 0.42, 0.34, 0.34, 0.03, dark(0.9));
      break;
    case 'bath':
      b.box(0, 0, 0.3, w, d, 0.6, c);
      b.box(0, 0, 0.58, w - 0.14, d - 0.14, 0.04, hex(0xbfe3f2));
      b.box(-w / 2 + 0.08, 0, 0.75, 0.04, 0.06, 0.2, hex(0xb8bcc2));
      break;
    case 'sink':
      b.box(0, 0, 0.4, w, d, 0.8, dark(0.85));
      b.box(0, 0, 0.83, w, d, 0.06, hex(0xf0f2f4));
      b.box(0, 0, 0.87, w * 0.5, d * 0.6, 0.03, hex(0xcfd6dc));
      b.box(0, d / 2 - 0.08, 1.0, 0.04, 0.04, 0.2, hex(0xb8bcc2));
      break;
    case 'stove':
      b.box(0, 0, 0.45, w, d, 0.9, c);
      b.box(0, 0, 0.91, w - 0.04, d - 0.04, 0.03, hex(0x15181c));
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) b.cylinderZ(sx * w * 0.22, sy * d * 0.22, 0.92, 0.1, 0.02, 10, hex(0x444a52));
      b.box(0, -d / 2 - 0.01, 0.45, w * 0.8, 0.02, 0.4, hex(0x222529));
      break;
    case 'wardrobe':
      b.box(0, 0, def.h / 2, w, d, def.h, c);
      for (let i = 1; i < 3; i++) b.box(-w / 2 + (w * i) / 3, -d / 2 - 0.005, def.h / 2, 0.02, 0.01, def.h - 0.1, dark(0.6));
      for (const i of [1, 2]) b.box(-w / 2 + (w * (i - 0.12)) / 2 * 0.99 * (i === 1 ? 1.1 : 1.4), -d / 2 - 0.02, 1.0, 0.03, 0.03, 0.2, hex(0xd4d0c4));
      break;
    case 'pingpong':
      b.box(0, 0, 0.74, w, d, 0.04, c);
      b.box(0, 0, 0.765, w - 0.06, 0.02, 0.008, hex(0xffffff));
      b.box(0, 0, 0.765, 0.02, d - 0.06, 0.008, hex(0xffffff));
      b.box(0, 0, 0.84, 0.02, d + 0.12, 0.15, hex(0xf2f2f2));
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) b.box(sx * (w / 2 - 0.12), sy * (d / 2 - 0.1), 0.36, 0.06, 0.06, 0.72, hex(0x2a2d33));
      break;
    case 'pool':
      b.box(0, 0, 0.7, w, d, 0.2, hex(0x5a3a22));
      b.box(0, 0, 0.82, w - 0.2, d - 0.2, 0.04, c);
      for (const sx of [-1, 0, 1]) for (const sy of [-1, 1]) b.cylinderZ(sx * (w / 2 - 0.1), sy * (d / 2 - 0.1), 0.83, 0.07, 0.02, 8, hex(0x0a0a0a));
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) b.box(sx * (w / 2 - 0.12), sy * (d / 2 - 0.12), 0.35, 0.12, 0.12, 0.7, hex(0x3a2614));
      break;
    case 'tv_tube':
      b.box(0, 0, 0.2, w * 0.9, d * 0.9, 0.4, hex(0x6b4a2c)); // stand
      b.box(0, 0, 0.58, w * 0.9, d * 0.9, 0.38, c);
      b.box(0, d * 0.46, 0.58, w * 0.7, 0.03, 0.28, on ? hex(0x6fa8d8) : hex(0x15181c));
      break;
    case 'tv_hd':
      b.box(0, 0, 0.2, w * 0.7, d * 1.5, 0.4, hex(0x3a3d44)); // low unit
      b.box(0, 0, 0.62, w, 0.08, 0.44, c);
      b.box(0, d * 0.46, 0.62, w * 0.94, 0.02, 0.4, on ? hex(0x7ab8e8) : hex(0x0a0b0d));
      break;
    case 'tv_4k':
      b.box(0, 0, 0.3, w * 0.9, d * 2, 0.6, hex(0x2b2e34)); // media console
      b.box(0, 0, 1.0, w, 0.07, 0.64, c);
      b.box(0, d * 0.46, 1.0, w * 0.97, 0.02, 0.6, on ? hex(0x8ac8f8) : hex(0x050506));
      break;
  }
}

/** All furniture of a home as one mesh in room coordinates (metres). Items face +y in the room at rotation 0. */
export function buildFurniture(items: ReadonlyArray<Placed>, tvOn = true): MeshData {
  const b = new MeshBuilder();
  for (const it of items) {
    const def = furnitureDef(it.kind);
    if (!def) continue;
    const fp = footprint(it.kind, it.rot);
    const cx = (it.x + fp.w / 2) * CELL;
    const cy = (it.y + fp.d / 2) * CELL;
    b.setTransform(mat4Multiply(mat4Translation(cx, cy, 0), mat4RotationZ((it.rot * Math.PI) / 2)));
    addFurniture(b, it.kind, def.w * CELL, def.d * CELL, tvOn);
  }
  b.setTransform(null);
  return b.build();
}

/** Position of a TV's screen centre (room metres) and the direction it faces, for interaction checks. */
export function tvPose(it: Placed): { x: number; y: number; faceX: number; faceY: number } {
  const fp = footprint(it.kind, it.rot);
  const cx = (it.x + fp.w / 2) * CELL;
  const cy = (it.y + fp.d / 2) * CELL;
  // Rotation 0 faces +y; each quarter turn rotates the facing direction by +90°.
  const a = Math.PI / 2 + (it.rot * Math.PI) / 2;
  return { x: cx, y: cy, faceX: Math.cos(a), faceY: Math.sin(a) };
}

/** The player's character: a person in a hoodie (reuses the crew shape in another colour; see pitCrew). */
export const PLAYER_COLOR = 0xe0902b;
