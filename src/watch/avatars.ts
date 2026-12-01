// Other people: avatar meshes (standing, sitting, lying), seats on furniture, and screen projection for name tags.
import { MeshBuilder, type MeshData } from '../engine/mesh';
import { CELL, furnitureDef } from './catalog';
import { footprint, type Placed } from './layout';

export type Pose = 'stand' | 'sit' | 'lie';
type RGB = [number, number, number];
const hex = (c: number): RGB => [((c >> 16) & 255) / 255, ((c >> 8) & 255) / 255, (c & 255) / 255];

export const AVATAR_COLORS = [0xe0902b, 0x3b82c4, 0xc4453b, 0x3ba35c, 0x8e5bc4, 0xd0b43a, 0x2fa8a8, 0xc45b9a, 0x6b7280, 0xe8e2d0];
export const avatarColor = (id: number): number => AVATAR_COLORS[Math.abs(id) % AVATAR_COLORS.length];
const SKIN = [0xd9a68a, 0xf0c9a8, 0xa86f4c, 0x7a4a30, 0xe6b894];
const HAIR = [0x2a1d14, 0x5a3a20, 0xc9a24a, 0x111111, 0x8a4a2a, 0xb0b0b0];

/** A person with feet at z=0, facing +x. Lying: head at -x, feet at +x, body resting on z=0 (put it on the bed surface). */
export function buildAvatar(color: number, pose: Pose, id = 0): MeshData {
  const top = hex(color);
  const jeans = hex(0x2c3446);
  const skin = hex(SKIN[Math.abs(id) % SKIN.length]);
  const hair = hex(HAIR[Math.abs(id * 7 + 3) % HAIR.length]);
  const shoe = hex(0x16171b);
  const b = new MeshBuilder();
  if (pose === 'stand') {
    b.box(0.02, 0.1, 0.4, 0.16, 0.15, 0.8, jeans);
    b.box(0.02, -0.1, 0.4, 0.16, 0.15, 0.8, jeans);
    b.box(0.06, 0.1, 0.04, 0.26, 0.15, 0.08, shoe);
    b.box(0.06, -0.1, 0.04, 0.26, 0.15, 0.08, shoe);
    b.box(0, 0, 1.12, 0.26, 0.44, 0.58, top);
    b.box(0, 0.3, 1.1, 0.12, 0.1, 0.55, top);
    b.box(0, -0.3, 1.1, 0.12, 0.1, 0.55, top);
    b.box(0, 0.3, 0.8, 0.1, 0.09, 0.1, skin);
    b.box(0, -0.3, 0.8, 0.1, 0.09, 0.1, skin);
    b.box(0, 0, 1.58, 0.22, 0.22, 0.24, skin);
    b.box(-0.02, 0, 1.68, 0.24, 0.24, 0.1, hair);
  } else if (pose === 'sit') {
    // Hips at 0.46 m; thighs forward, shins down.
    b.box(0.2, 0.1, 0.48, 0.42, 0.15, 0.14, jeans);
    b.box(0.2, -0.1, 0.48, 0.42, 0.15, 0.14, jeans);
    b.box(0.4, 0.1, 0.22, 0.14, 0.15, 0.44, jeans);
    b.box(0.4, -0.1, 0.22, 0.14, 0.15, 0.44, jeans);
    b.box(0.46, 0.1, 0.04, 0.26, 0.15, 0.08, shoe);
    b.box(0.46, -0.1, 0.04, 0.26, 0.15, 0.08, shoe);
    b.box(0, 0, 0.82, 0.26, 0.44, 0.58, top);
    b.box(0.1, 0.3, 0.7, 0.4, 0.1, 0.1, top);
    b.box(0.1, -0.3, 0.7, 0.4, 0.1, 0.1, top);
    b.box(0, 0, 1.28, 0.22, 0.22, 0.24, skin);
    b.box(-0.02, 0, 1.38, 0.24, 0.24, 0.1, hair);
    // lower the whole figure so the hips sit on the seat: the mesh is authored with the seat at z=0.46
  } else {
    // Lying on the back, head at -x.
    b.box(0.55, 0.1, 0.1, 0.8, 0.15, 0.16, jeans);
    b.box(0.55, -0.1, 0.1, 0.8, 0.15, 0.16, jeans);
    b.box(1.0, 0.1, 0.06, 0.2, 0.15, 0.1, shoe);
    b.box(1.0, -0.1, 0.06, 0.2, 0.15, 0.1, shoe);
    b.box(-0.1, 0, 0.14, 0.6, 0.44, 0.24, top);
    b.box(-0.1, 0.3, 0.12, 0.5, 0.1, 0.12, top);
    b.box(-0.1, -0.3, 0.12, 0.5, 0.1, 0.12, top);
    b.box(-0.55, 0, 0.14, 0.24, 0.22, 0.22, skin);
    b.box(-0.6, 0, 0.2, 0.12, 0.24, 0.1, hair);
  }
  return b.build();
}

// --------------------------------------------------------------------------------------------- seats
export interface Seat {
  id: string;
  /** Place frame coordinates (metres) of the sitter's hips / the lying body's middle. */
  x: number;
  y: number;
  /** Height of the feet (sit) or the surface (lie). */
  z: number;
  /** Direction the person faces (sit) or their feet point (lie), radians. */
  yaw: number;
  pose: 'sit' | 'lie';
  label: string;
}

const rot2 = (lx: number, ly: number, t: number): [number, number] => [lx * Math.cos(t) - ly * Math.sin(t), lx * Math.sin(t) + ly * Math.cos(t)];

/** Every spot in a home where someone can sit or lie down. Furniture faces: sofa/armchair/chair seats look along local -y, beds run along y (head at -y). */
export function seatsFor(items: ReadonlyArray<Placed>): Seat[] {
  const out: Seat[] = [];
  for (const it of items) {
    const def = furnitureDef(it.kind);
    if (!def) continue;
    const fp = footprint(it.kind, it.rot);
    const cx = (it.x + fp.w / 2) * CELL;
    const cy = (it.y + fp.d / 2) * CELL;
    const t = (it.rot * Math.PI) / 2;
    const w = def.w * CELL;
    const d = def.d * CELL;
    const add = (lx: number, ly: number, pose: 'sit' | 'lie', yaw: number, z: number, label: string, n: number) => {
      const [dx, dy] = rot2(lx, ly, t);
      out.push({ id: `${it.id}:${n}`, x: cx + dx, y: cy + dy, z, yaw, pose, label });
    };
    const seatYaw = -Math.PI / 2 + t;
    if (it.kind === 'sofa') {
      const n = Math.max(1, Math.round(w / 0.9));
      for (let i = 0; i < n; i++) add(((i + 0.5) / n - 0.5) * (w - 0.5), -0.05, 'sit', seatYaw, 0, 'sofa', i);
    } else if (it.kind === 'armchair') add(0, -0.05, 'sit', seatYaw, 0, 'armchair', 0);
    else if (it.kind === 'chair') add(0, 0, 'sit', seatYaw, 0, 'chair', 0);
    else if (it.kind === 'bed') {
      const lieYaw = Math.PI / 2 + t;
      add(-0.42, 0, 'lie', lieYaw, def.h + 0.06, 'bed', 0);
      add(0.42, 0, 'lie', lieYaw, def.h + 0.06, 'bed', 1);
      add(0, d / 2 + 0.22, 'sit', lieYaw, 0, 'bed edge', 2);
    }
  }
  return out;
}

/** The free seat nearest to a point, within `reach` metres. `taken` are spots occupied by other people. */
export function nearestSeat(seats: ReadonlyArray<Seat>, x: number, y: number, taken: ReadonlyArray<{ x: number; y: number }>, reach = 1.6): Seat | null {
  let best: Seat | null = null;
  let bd = reach;
  for (const s of seats) {
    if (taken.some((p) => Math.hypot(p.x - s.x, p.y - s.y) < 0.45)) continue;
    const d = Math.hypot(s.x - x, s.y - y);
    if (d < bd) {
      bd = d;
      best = s;
    }
  }
  return best;
}

// --------------------------------------------------------------------------------------------- projection
/** Project a world point with a column-major view and projection matrix to pixel coordinates; null when behind the camera. */
export function projectPoint(view: ArrayLike<number>, proj: ArrayLike<number>, p: [number, number, number], w: number, h: number): { x: number; y: number; depth: number } | null {
  const t = (m: ArrayLike<number>, v: [number, number, number, number]): [number, number, number, number] => [
    m[0] * v[0] + m[4] * v[1] + m[8] * v[2] + m[12] * v[3],
    m[1] * v[0] + m[5] * v[1] + m[9] * v[2] + m[13] * v[3],
    m[2] * v[0] + m[6] * v[1] + m[10] * v[2] + m[14] * v[3],
    m[3] * v[0] + m[7] * v[1] + m[11] * v[2] + m[15] * v[3],
  ];
  const e = t(view, [p[0], p[1], p[2], 1]);
  const c = t(proj, e);
  if (c[3] <= 0.01) return null;
  const nx = c[0] / c[3];
  const ny = c[1] / c[3];
  if (Math.abs(nx) > 1.2 || Math.abs(ny) > 1.2) return null;
  return { x: (nx * 0.5 + 0.5) * w, y: (0.5 - ny * 0.5) * h, depth: c[3] };
}
