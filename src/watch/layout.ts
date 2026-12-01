import { CELL, furnitureDef, type FurnitureKind } from './catalog';
import { edgeKind, RC, roomAt, solidSegments, wallBlocked, type Plan } from './plan';

export interface Placed {
  id: number;
  kind: FurnitureKind;
  /** Top-left furniture cell (0.5 m) of the footprint. */
  x: number;
  y: number;
  /** Quarter turns clockwise. */
  rot: 0 | 1 | 2 | 3;
}

/** Footprint in furniture cells after rotation. */
export function footprint(kind: FurnitureKind, rot: number): { w: number; d: number } {
  const f = furnitureDef(kind)!;
  return rot % 2 === 0 ? { w: f.w, d: f.d } : { w: f.d, d: f.w };
}

function overlaps(a: { x: number; y: number; w: number; d: number }, b: { x: number; y: number; w: number; d: number }): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.d && b.y < a.y + a.d;
}

const PER = RC / CELL; // furniture cells per room cell (2)

/** Is every furniture cell of this rectangle on a room floor, with no solid wall running through it? */
export function fitsInPlan(plan: Plan, x: number, y: number, w: number, d: number): boolean {
  for (let j = 0; j < d; j++) for (let i = 0; i < w; i++) if (!roomAt(plan, Math.floor((x + i) / PER), Math.floor((y + j) / PER))) return false;
  // Walls on room-cell lines that pass through the footprint.
  for (let gx = Math.floor(x / PER) + 1; gx * PER < x + w; gx++) {
    for (let rj = Math.floor(y / PER); rj * PER < y + d; rj++) {
      const k = edgeKind(plan, 'v', gx, rj);
      if (k === 'wall' || k === 'window' || k === 'door') return false;
    }
  }
  for (let gy = Math.floor(y / PER) + 1; gy * PER < y + d; gy++) {
    for (let ri = Math.floor(x / PER); ri * PER < x + w; ri++) {
      const k = edgeKind(plan, 'h', ri, gy);
      if (k === 'wall' || k === 'window' || k === 'door') return false;
    }
  }
  return true;
}

/** Can this item stand here? It must be on the floor, clear of walls and not overlap other furniture (rugs only conflict with rugs). */
export function canPlace(plan: Plan, items: ReadonlyArray<Placed>, kind: FurnitureKind, x: number, y: number, rot: number, ignoreId = -1): boolean {
  const def = furnitureDef(kind);
  if (!def || !Number.isInteger(x) || !Number.isInteger(y) || !Number.isInteger(rot)) return false;
  const fp = footprint(kind, rot);
  if (!fitsInPlan(plan, x, y, fp.w, fp.d)) return false;
  const rect = { x, y, ...fp };
  for (const o of items) {
    if (o.id === ignoreId) continue;
    const od = furnitureDef(o.kind)!;
    if (!!od.floor !== !!def.floor) continue; // a rug and a sofa may overlap
    if (overlaps(rect, { x: o.x, y: o.y, ...footprint(o.kind, o.rot) })) return false;
  }
  return true;
}

/** First free spot for an item (scanning the plan), or null if there is no room. */
export function findSpot(plan: Plan, items: ReadonlyArray<Placed>, kind: FurnitureKind): { x: number; y: number; rot: 0 | 1 } | null {
  for (const rot of [0, 1] as const) {
    for (let y = 0; y < plan.plotD * PER; y++) for (let x = 0; x < plan.plotW * PER; x++) if (canPlace(plan, items, kind, x, y, rot)) return { x, y, rot };
  }
  return null;
}

/** Keep the items that still fit the plan (after walls or rooms changed); the rest are returned as dropped. */
export function fitToPlan(plan: Plan, items: ReadonlyArray<Placed>): { kept: Placed[]; dropped: Placed[] } {
  const kept: Placed[] = [];
  const dropped: Placed[] = [];
  for (const it of items) {
    if (canPlace(plan, kept, it.kind, it.x, it.y, it.rot)) kept.push(it);
    else dropped.push(it);
  }
  return { kept, dropped };
}

const segCache = new WeakMap<Plan, Array<[number, number, number, number]>>();
function segments(plan: Plan) {
  let s = segCache.get(plan);
  if (!s) {
    s = solidSegments(plan);
    segCache.set(plan, s);
  }
  return s;
}

/** True if a person-sized disc at (px, py) metres collides with furniture or walls, or leaves the floor. Rugs are walkable. */
export function blockedAt(plan: Plan, items: ReadonlyArray<Placed>, px: number, py: number, radius = 0.28): boolean {
  if (wallBlocked(plan, segments(plan), px, py, radius)) return true;
  for (const o of items) {
    const def = furnitureDef(o.kind)!;
    if (def.floor) continue;
    const fp = footprint(o.kind, o.rot);
    const x0 = o.x * CELL;
    const y0 = o.y * CELL;
    const cx = Math.max(x0, Math.min(px, x0 + fp.w * CELL));
    const cy = Math.max(y0, Math.min(py, y0 + fp.d * CELL));
    if ((px - cx) ** 2 + (py - cy) ** 2 < radius * radius) return true;
  }
  return false;
}
