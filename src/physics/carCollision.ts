import type { Vehicle } from './vehicle';

export interface CarImpact {
  /** Closing speed along the contact normal before the bounce (m/s). */
  impactSpeed: number;
  /** Angle between the relative velocity and the contact surface (0 scrape .. PI/2 head-on). */
  impactAngle: number;
  /** Which body corner (0 FL, 1 FR, 2 RL, 3 RR) of each car took the hit. */
  cornerA: number;
  cornerB: number;
}

const RESTITUTION = 0.15;
const FRICTION = 0.3;

interface Rect {
  x: number;
  y: number;
  c: number;
  s: number;
  hl: number;
  hw: number;
}

function rectOf(v: Vehicle): Rect {
  return { x: v.x, y: v.y, c: Math.cos(v.heading), s: Math.sin(v.heading), hl: v.params.bodyLength / 2, hw: v.params.bodyWidth / 2 };
}

function corners(r: Rect): Array<[number, number]> {
  const pts: Array<[number, number]> = [];
  for (const [lx, ly] of [[r.hl, r.hw], [r.hl, -r.hw], [-r.hl, r.hw], [-r.hl, -r.hw]] as const) {
    pts.push([r.x + lx * r.c - ly * r.s, r.y + lx * r.s + ly * r.c]);
  }
  return pts;
}

function cornerIndex(r: Rect, px: number, py: number): number {
  const dx = px - r.x;
  const dy = py - r.y;
  const lx = dx * r.c + dy * r.s;
  const ly = -dx * r.s + dy * r.c;
  return (lx >= 0 ? 0 : 2) + (ly >= 0 ? 0 : 1);
}

function worldVelocity(v: Vehicle): [number, number] {
  const c = Math.cos(v.heading);
  const s = Math.sin(v.heading);
  return [v.vx * c - v.vy * s, v.vx * s + v.vy * c];
}

function setWorldVelocity(v: Vehicle, wx: number, wy: number): void {
  const c = Math.cos(v.heading);
  const s = Math.sin(v.heading);
  v.vx = wx * c + wy * s;
  v.vy = -wx * s + wy * c;
}

/**
 * Rigid-body collision between two cars (oriented rectangles). Uses the separating-axis
 * test to find the contact normal and depth, pushes the cars apart and applies an
 * impulse at the contact point using each car's mass and yaw inertia, so a rear-end
 * shunt, a side-swipe and a head-on hit all behave differently. Returns null when the
 * cars do not overlap, or an impact record the caller uses for damage and sound.
 */
export function resolveCarCollision(a: Vehicle, b: Vehicle): CarImpact | null {
  const dx0 = b.x - a.x;
  const dy0 = b.y - a.y;
  const reach = (a.params.bodyLength + b.params.bodyLength) / 2 + 0.5;
  if (dx0 * dx0 + dy0 * dy0 > reach * reach) return null;

  const ra = rectOf(a);
  const rb = rectOf(b);
  const axes: Array<[number, number, number]> = [
    [ra.c, ra.s, 0],
    [-ra.s, ra.c, 0],
    [rb.c, rb.s, 1],
    [-rb.s, rb.c, 1],
  ];
  const ca = corners(ra);
  const cb = corners(rb);
  let depth = Infinity;
  let nx = 0;
  let ny = 0;
  let owner = 0;
  for (const [ax, ay, o] of axes) {
    let minA = Infinity;
    let maxA = -Infinity;
    let minB = Infinity;
    let maxB = -Infinity;
    for (const [px, py] of ca) {
      const d = px * ax + py * ay;
      minA = Math.min(minA, d);
      maxA = Math.max(maxA, d);
    }
    for (const [px, py] of cb) {
      const d = px * ax + py * ay;
      minB = Math.min(minB, d);
      maxB = Math.max(maxB, d);
    }
    const overlap = Math.min(maxA, maxB) - Math.max(minA, minB);
    if (overlap <= 0) return null;
    if (overlap < depth) {
      depth = overlap;
      owner = o;
      // Normal points from A toward B.
      const sign = (b.x - a.x) * ax + (b.y - a.y) * ay >= 0 ? 1 : -1;
      nx = ax * sign;
      ny = ay * sign;
    }
  }

  // Contact point: the vertices of the incident car that have penetrated deepest (averaged, so a flat
  // face-to-face hit acts through the middle of the contact edge instead of one arbitrary corner).
  let px = 0;
  let py = 0;
  {
    const pts = owner === 0 ? cb : ca;
    const dir = owner === 0 ? -1 : 1; // deepest = smallest projection for B's vertices, largest for A's
    let best = -Infinity;
    for (const [qx, qy] of pts) best = Math.max(best, dir * (qx * nx + qy * ny));
    let n = 0;
    for (const [qx, qy] of pts) {
      if (dir * (qx * nx + qy * ny) >= best - 0.08) {
        px += qx;
        py += qy;
        n++;
      }
    }
    px /= n;
    py /= n;
  }

  const mA = a.params.mass;
  const mB = b.params.mass;
  const wA = mB / (mA + mB);
  a.x -= nx * depth * wA;
  a.y -= ny * depth * wA;
  b.x += nx * depth * (1 - wA);
  b.y += ny * depth * (1 - wA);

  const [vax, vay] = worldVelocity(a);
  const [vbx, vby] = worldVelocity(b);
  const rax = px - a.x;
  const ray = py - a.y;
  const rbx = px - b.x;
  const rby = py - b.y;
  const cvAx = vax - a.yawRate * ray;
  const cvAy = vay + a.yawRate * rax;
  const cvBx = vbx - b.yawRate * rby;
  const cvBy = vby + b.yawRate * rbx;
  const relx = cvBx - cvAx;
  const rely = cvBy - cvAy;
  const vn = relx * nx + rely * ny;
  const relSpeed = Math.hypot(relx, rely);
  const impact: CarImpact = {
    impactSpeed: Math.max(0, -vn),
    impactAngle: relSpeed > 1e-6 ? Math.asin(Math.min(1, Math.max(0, -vn) / relSpeed)) : 0,
    cornerA: cornerIndex(ra, px, py),
    cornerB: cornerIndex(rb, px, py),
  };
  if (vn >= 0) return impact; // already separating

  const IA = a.params.yawInertia;
  const IB = b.params.yawInertia;
  const crossA = rax * ny - ray * nx;
  const crossB = rbx * ny - rby * nx;
  const J = (-(1 + RESTITUTION) * vn) / (1 / mA + 1 / mB + (crossA * crossA) / IA + (crossB * crossB) / IB);
  let nvax = vax - (J * nx) / mA;
  let nvay = vay - (J * ny) / mA;
  let nvbx = vbx + (J * nx) / mB;
  let nvby = vby + (J * ny) / mB;
  let wa = a.yawRate - (J * crossA) / IA;
  let wb = b.yawRate + (J * crossB) / IB;

  // Friction along the contact surface.
  const tx = -ny;
  const ty = nx;
  const t1x = nvbx - wb * rby - (nvax - wa * ray);
  const t1y = nvby + wb * rbx - (nvay + wa * rax);
  const vt = t1x * tx + t1y * ty;
  const cA = rax * ty - ray * tx;
  const cB = rbx * ty - rby * tx;
  const effT = 1 / (1 / mA + 1 / mB + (cA * cA) / IA + (cB * cB) / IB);
  const Jt = -Math.sign(vt) * Math.min(FRICTION * J, Math.abs(vt) * effT);
  nvax -= (Jt * tx) / mA;
  nvay -= (Jt * ty) / mA;
  nvbx += (Jt * tx) / mB;
  nvby += (Jt * ty) / mB;
  wa -= (Jt * cA) / IA;
  wb += (Jt * cB) / IB;

  setWorldVelocity(a, nvax, nvay);
  setWorldVelocity(b, nvbx, nvby);
  a.yawRate = wa;
  b.yawRate = wb;
  return impact;
}
