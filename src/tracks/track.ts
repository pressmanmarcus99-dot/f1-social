import { clamp, lerp, wrapAngle } from '../core/math';

export type ControlPoint = readonly [x: number, y: number, height: number];

export interface TrackDef {
  id: string;
  name: string;
  /** Closed loop of centerline control points (metres): x, y on the ground plane, plus height. */
  controlPoints: ReadonlyArray<ControlPoint>;
  /** Asphalt width (m). */
  width: number;
  /** Curb strip width on each side (m). */
  curbWidth: number;
  /** Runoff width beyond the curbs, out to the barriers (m). */
  runoff: number;
  /** True for layouts that are placeholders rather than real-world circuits. */
  placeholder?: boolean;
  /** Pit lane length before / after the start line (m). Needs a straight there. Default 150 / 150. */
  pitBefore?: number;
  pitAfter?: number;
  /** One-line description for the lobby. */
  blurb?: string;
}

export interface PitLane {
  /** Arc length where the pit lane starts (before the line, wraps) and its total length. */
  startS: number;
  length: number;
  /** Lateral offsets (m, left of centreline) of the lane's inner and outer edges. */
  inner: number;
  outer: number;
  /** Offset of the through ("fast") lane and of the work lane where cars stop. */
  fastOffset: number;
  boxOffset: number;
  /** Arc length of each pit box (stopping spot). */
  boxes: number[];
  /** Pit-lane speed limit (m/s). */
  speedLimit: number;
}

export type SurfaceType = 'asphalt' | 'curb' | 'grass' | 'gravel';

export interface TrackSurface {
  type: SurfaceType;
  /** Tire grip multiplier. */
  grip: number;
  /** Rolling resistance multiplier. */
  rolling: number;
}

export interface TrackQuery {
  /** Index of the nearest centerline sample. */
  index: number;
  /** Distance along the centerline from the start line (m), in [0, length). */
  s: number;
  /** Signed lateral offset from the centerline (m). Positive = left of travel direction. */
  offset: number;
  /** Closest centerline point. */
  x: number;
  y: number;
  height: number;
  /** Track direction at that point (rad). */
  heading: number;
  /** Signed curvature (1/m), positive = turning left. */
  curvature: number;
}

type V3 = [number, number, number];

function catmullRom(p0: V3, p1: V3, p2: V3, p3: V3, t: number): V3 {
  // Centripetal Catmull-Rom (Barry-Goldman). Avoids overshoot and cusps on uneven spacing.
  const d = (a: V3, b: V3) => Math.max(1e-4, Math.pow(Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), 0.5));
  const t0 = 0;
  const t1 = t0 + d(p0, p1);
  const t2 = t1 + d(p1, p2);
  const t3 = t2 + d(p2, p3);
  const tt = lerp(t1, t2, t);
  const mix = (a: V3, b: V3, ta: number, tb: number): V3 => {
    const w = (tt - ta) / (tb - ta);
    return [lerp(a[0], b[0], w), lerp(a[1], b[1], w), lerp(a[2], b[2], w)];
  };
  const a1 = mix(p0, p1, t0, t1);
  const a2 = mix(p1, p2, t1, t2);
  const a3 = mix(p2, p3, t2, t3);
  const b1 = mix(a1, a2, t0, t2);
  const b2 = mix(a2, a3, t1, t3);
  return mix(b1, b2, t1, t2);
}

const DENSE_PER_SEGMENT = 80;
const SAMPLE_SPACING = 2; // target metres between centerline samples
const SEARCH_WINDOW = 40; // samples searched either side of a hint

/**
 * A closed circuit described by a smooth centerline. Provides nearest-point
 * queries (arc-length progress and signed lateral offset), surface lookup and
 * barrier geometry. Progress `s` is measured along the actual centerline, so
 * it cannot be gained by cutting across the infield.
 */
export class Track {
  readonly length: number;
  readonly count: number;
  readonly spacing: number;
  readonly halfWidth: number;
  /** Lateral distance from the centerline to the barriers. */
  readonly wallOffset: number;

  readonly pit: PitLane;

  readonly xs: Float64Array;
  readonly ys: Float64Array;
  readonly hs: Float64Array;
  readonly headings: Float64Array;
  readonly curvatures: Float64Array;

  constructor(readonly def: TrackDef) {
    const pts = def.controlPoints.map((p) => [p[0], p[1], p[2]] as V3);
    const n = pts.length;
    if (n < 4) throw new Error('A track needs at least 4 control points');

    // Dense sampling of the closed spline.
    const dense: V3[] = [];
    for (let i = 0; i < n; i++) {
      const p0 = pts[(i - 1 + n) % n];
      const p1 = pts[i];
      const p2 = pts[(i + 1) % n];
      const p3 = pts[(i + 2) % n];
      for (let k = 0; k < DENSE_PER_SEGMENT; k++) dense.push(catmullRom(p0, p1, p2, p3, k / DENSE_PER_SEGMENT));
    }
    dense.push(dense[0]);

    // Horizontal arc length.
    const cum: number[] = [0];
    for (let i = 1; i < dense.length; i++) {
      cum.push(cum[i - 1] + Math.hypot(dense[i][0] - dense[i - 1][0], dense[i][1] - dense[i - 1][1]));
    }
    const total = cum[cum.length - 1];
    const count = Math.max(8, Math.round(total / SAMPLE_SPACING));
    const spacing = total / count;

    // Resample at uniform arc length.
    this.xs = new Float64Array(count);
    this.ys = new Float64Array(count);
    this.hs = new Float64Array(count);
    let j = 0;
    for (let i = 0; i < count; i++) {
      const target = i * spacing;
      while (j < cum.length - 2 && cum[j + 1] < target) j++;
      const f = (target - cum[j]) / Math.max(1e-9, cum[j + 1] - cum[j]);
      this.xs[i] = lerp(dense[j][0], dense[j + 1][0], f);
      this.ys[i] = lerp(dense[j][1], dense[j + 1][1], f);
      this.hs[i] = lerp(dense[j][2], dense[j + 1][2], f);
    }

    this.length = total;
    this.count = count;
    this.spacing = spacing;
    this.halfWidth = def.width / 2;
    this.wallOffset = this.halfWidth + def.curbWidth + def.runoff;

    const pitBefore = def.pitBefore ?? 150;
    const pitAfter = def.pitAfter ?? 150;
    const inner = this.halfWidth + def.curbWidth;
    const width = Math.min(6, def.runoff - 2);
    this.pit = {
      startS: total - pitBefore,
      length: pitBefore + pitAfter,
      inner,
      outer: inner + width,
      fastOffset: inner + width * 0.28,
      boxOffset: inner + width * 0.72,
      boxes: Array.from({ length: 12 }, (_, i) => ((-50 + i * 9) % total + total) % total),
      speedLimit: 80 / 3.6,
    };

    this.headings = new Float64Array(count);
    this.curvatures = new Float64Array(count);
    for (let i = 0; i < count; i++) {
      const a = (i - 1 + count) % count;
      const b = (i + 1) % count;
      this.headings[i] = Math.atan2(this.ys[b] - this.ys[a], this.xs[b] - this.xs[a]);
    }
    for (let i = 0; i < count; i++) {
      const a = (i - 1 + count) % count;
      const b = (i + 1) % count;
      this.curvatures[i] = wrapAngle(this.headings[b] - this.headings[a]) / (2 * spacing);
    }
  }

  /**
   * Nearest centerline point to (px, py). With a `hint` (a previous result's
   * `index`) only a local window is searched, which is fast and also means a
   * car can never "jump" to a distant part of the circuit that happens to be
   * close in space.
   */
  query(px: number, py: number, hint = -1): TrackQuery {
    const n = this.count;
    let best = 0;
    let bestD = Infinity;
    const consider = (i: number) => {
      const dx = px - this.xs[i];
      const dy = py - this.ys[i];
      const d = dx * dx + dy * dy;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    };
    if (hint < 0 || hint >= n) {
      for (let i = 0; i < n; i++) consider(i);
    } else {
      for (let k = -SEARCH_WINDOW; k <= SEARCH_WINDOW; k++) consider((hint + k + n) % n);
    }

    // Refine by projecting onto the two adjacent segments.
    const seg = (i: number, j: number) => {
      const dx = this.xs[j] - this.xs[i];
      const dy = this.ys[j] - this.ys[i];
      const t = clamp(((px - this.xs[i]) * dx + (py - this.ys[i]) * dy) / (dx * dx + dy * dy), 0, 1);
      const cx = this.xs[i] + dx * t;
      const cy = this.ys[i] + dy * t;
      return { i, j, t, cx, cy, d: (px - cx) ** 2 + (py - cy) ** 2, heading: Math.atan2(dy, dx) };
    };
    const next = (best + 1) % n;
    const prev = (best - 1 + n) % n;
    const fwd = seg(best, next);
    const back = seg(prev, best);
    const r = back.d < fwd.d ? back : fwd;

    let s = r.i * this.spacing + r.t * this.spacing;
    if (s >= this.length) s -= this.length;
    const nx = -Math.sin(r.heading);
    const ny = Math.cos(r.heading);
    return {
      index: r.t > 0.5 ? r.j : r.i,
      s,
      offset: (px - r.cx) * nx + (py - r.cy) * ny,
      x: r.cx,
      y: r.cy,
      height: lerp(this.hs[r.i], this.hs[r.j], r.t),
      heading: r.heading,
      curvature: lerp(this.curvatures[r.i], this.curvatures[r.j], r.t),
    };
  }

  /** Point at arc length `s` (wraps) and lateral `offset` (positive left). */
  pointAt(s: number, offset = 0): { x: number; y: number; height: number; heading: number } {
    const n = this.count;
    const u = (((s % this.length) + this.length) % this.length) / this.spacing;
    const i = Math.floor(u) % n;
    const j = (i + 1) % n;
    const t = u - Math.floor(u);
    const x = lerp(this.xs[i], this.xs[j], t);
    const y = lerp(this.ys[i], this.ys[j], t);
    const heading = Math.atan2(this.ys[j] - this.ys[i], this.xs[j] - this.xs[i]);
    return {
      x: x - Math.sin(heading) * offset,
      y: y + Math.cos(heading) * offset,
      height: lerp(this.hs[i], this.hs[j], t),
      heading,
    };
  }

  /** Signed curvature (1/m) at arc length `s` (wraps), by direct lookup; unlike `query` it has no search window. */
  curvatureAt(s: number): number {
    const u = (((s % this.length) + this.length) % this.length) / this.spacing;
    const i = Math.floor(u) % this.count;
    const j = (i + 1) % this.count;
    return lerp(this.curvatures[i], this.curvatures[j], u - Math.floor(u));
  }

  /** Forward distance from `from` to `to` along the lap (m), in [0, length). */
  forwardDistance(from: number, to: number): number {
    return (((to - from) % this.length) + this.length) % this.length;
  }

  /** True if arc length `s` lies inside the pit-lane stretch. */
  inPitZone(s: number): boolean {
    return this.forwardDistance(this.pit.startS, s) <= this.pit.length;
  }

  /** True if a point at (s, offset) is on the pit lane road. */
  onPitLane(s: number, offset: number): boolean {
    return offset >= this.pit.inner - 0.01 && offset <= this.pit.outer && this.inPitZone(s);
  }

  surfaceAt(offset: number, s?: number): TrackSurface {
    if (s !== undefined && this.onPitLane(s, offset)) return { type: 'asphalt', grip: 1, rolling: 1 };
    const a = Math.abs(offset);
    if (a <= this.halfWidth) return { type: 'asphalt', grip: 1, rolling: 1 };
    if (a <= this.halfWidth + this.def.curbWidth) return { type: 'curb', grip: 0.95, rolling: 1.6 };
    if (a <= this.halfWidth + this.def.curbWidth + this.def.runoff * 0.5) {
      return { type: 'grass', grip: 0.55, rolling: 15 };
    }
    return { type: 'gravel', grip: 0.45, rolling: 20 };
  }
}
