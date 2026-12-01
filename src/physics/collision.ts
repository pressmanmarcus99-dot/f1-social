import type { Track } from '../tracks/track';
import type { Vehicle } from './vehicle';

export interface WallImpact {
  /** Closing speed of the impacting corner along the wall normal (m/s), before the bounce. */
  impactSpeed: number;
  /** Impact angle relative to the wall surface (rad). 0 = scraping, PI/2 = head-on. */
  impactAngle: number;
  /** Which body corner hit: 0 front-left, 1 front-right, 2 rear-left, 3 rear-right. */
  corner: number;
  penetration: number;
  /** Which side of the track the wall is on. */
  side: 'left' | 'right';
}

const RESTITUTION = 0.2;
const WALL_FRICTION = 0.35;

/**
 * Keep the car inside the barriers. The deepest-penetrating body corner is
 * pushed out and a rigid-body impulse is applied at that corner using the
 * car's mass and yaw inertia, so a glancing scrape slows the car a little
 * while a head-on hit stops it and kicks it into a spin. The caller can use
 * the returned impact data for damage, sparks and sound.
 *
 * Simplification: the body footprint is a rectangle centred on the centre of
 * mass, and barriers are treated as locally straight.
 */
export function resolveTrackWalls(v: Vehicle, track: Track): WallImpact | null {
  const p = v.params;
  const hl = p.bodyLength / 2;
  const hw = p.bodyWidth / 2;
  const cosH = Math.cos(v.heading);
  const sinH = Math.sin(v.heading);
  const limit = track.wallOffset;

  let worst: { corner: number; rx: number; ry: number; pen: number; nx: number; ny: number; side: 'left' | 'right' } | null = null;
  const corners: ReadonlyArray<readonly [number, number]> = [
    [hl, hw],
    [hl, -hw],
    [-hl, hw],
    [-hl, -hw],
  ];
  for (let i = 0; i < 4; i++) {
    const rx = corners[i][0] * cosH - corners[i][1] * sinH;
    const ry = corners[i][0] * sinH + corners[i][1] * cosH;
    const q = track.query(v.x + rx, v.y + ry, v.trackHint);
    const pen = Math.abs(q.offset) - limit;
    if (pen > 0 && (!worst || pen > worst.pen)) {
      const sign = q.offset > 0 ? 1 : -1;
      // Wall normal points back toward the track centre.
      const nx = Math.sin(q.heading) * sign;
      const ny = -Math.cos(q.heading) * sign;
      worst = { corner: i, rx, ry, pen, nx, ny, side: sign > 0 ? 'left' : 'right' };
    }
  }
  if (!worst) return null;

  const { rx, ry, nx, ny, pen } = worst;
  v.x += nx * pen;
  v.y += ny * pen;

  // World-frame velocity of the centre of mass.
  let vwx = v.vx * cosH - v.vy * sinH;
  let vwy = v.vx * sinH + v.vy * cosH;
  let w = v.yawRate;
  // Velocity of the contact corner.
  const cvx = vwx - w * ry;
  const cvy = vwy + w * rx;
  const vn = cvx * nx + cvy * ny;
  const speedAtCorner = Math.hypot(cvx, cvy);

  const impactSpeed = Math.max(0, -vn);
  const impact: WallImpact = {
    impactSpeed,
    impactAngle: speedAtCorner > 1e-6 ? Math.asin(Math.min(1, impactSpeed / speedAtCorner)) : 0,
    corner: worst.corner,
    penetration: pen,
    side: worst.side,
  };
  if (vn >= 0) return impact; // already separating

  const m = p.mass;
  const I = p.yawInertia;
  const crossN = rx * ny - ry * nx;
  const J = (-(1 + RESTITUTION) * vn) / (1 / m + (crossN * crossN) / I);
  vwx += (J * nx) / m;
  vwy += (J * ny) / m;
  w += (J * crossN) / I;

  // Tangential (scrape) friction impulse, limited by the normal impulse.
  const tx = -ny;
  const ty = nx;
  const cvx2 = vwx - w * ry;
  const cvy2 = vwy + w * rx;
  const vt = cvx2 * tx + cvy2 * ty;
  const crossT = rx * ty - ry * tx;
  const effMassT = 1 / (1 / m + (crossT * crossT) / I);
  const Jt = Math.sign(vt) * -Math.min(WALL_FRICTION * J, Math.abs(vt) * effMassT);
  vwx += (Jt * tx) / m;
  vwy += (Jt * ty) / m;
  w += (Jt * crossT) / I;

  v.vx = vwx * cosH + vwy * sinH;
  v.vy = -vwx * sinH + vwy * cosH;
  v.yawRate = w;
  return impact;
}
