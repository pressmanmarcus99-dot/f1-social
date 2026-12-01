import type { Mat4, V3 } from './mat4';

export type { V3 };
export type RGB = readonly [number, number, number];

/** Interleaved vertex data: position(3) normal(3) colour(3). */
export interface MeshData {
  vertices: Float32Array;
  indices: Uint32Array;
}

export const hex = (h: number): RGB => [((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255];

export const mixRGB = (a: RGB, b: RGB, t: number): RGB => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

export const scaleRGB = (a: RGB, k: number): RGB => [a[0] * k, a[1] * k, a[2] * k];

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]);
  return l < 1e-12 ? [0, 0, 1] : [a[0] / l, a[1] / l, a[2] / l];
};
const avg = (pts: readonly V3[]): V3 => {
  let x = 0;
  let y = 0;
  let z = 0;
  for (const p of pts) {
    x += p[0];
    y += p[1];
    z += p[2];
  }
  return [x / pts.length, y / pts.length, z / pts.length];
};

const HEXA_FACES: ReadonlyArray<readonly [number, number, number, number]> = [
  [0, 1, 2, 3],
  [4, 5, 6, 7],
  [0, 1, 5, 4],
  [1, 2, 6, 5],
  [2, 3, 7, 6],
  [3, 0, 4, 7],
];

/**
 * Accumulates triangles with per-vertex colour. All primitive helpers apply the
 * current transform (rigid transforms only). Faces are oriented using hints, so
 * a mis-ordered quad can never produce inside-out lighting.
 */
export class MeshBuilder {
  private verts: number[] = [];
  private idx: number[] = [];
  private count = 0;
  private xf: Mat4 | null = null;

  get vertexCount(): number {
    return this.count;
  }

  setTransform(m: Mat4 | null): this {
    this.xf = m;
    return this;
  }

  private tp(p: V3): V3 {
    const m = this.xf;
    if (!m) return p;
    return [
      m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12],
      m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13],
      m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14],
    ];
  }

  private tn(n: V3): V3 {
    const m = this.xf;
    if (!m) return n;
    return norm([
      m[0] * n[0] + m[4] * n[1] + m[8] * n[2],
      m[1] * n[0] + m[5] * n[1] + m[9] * n[2],
      m[2] * n[0] + m[6] * n[1] + m[10] * n[2],
    ]);
  }

  vertex(p: V3, n: V3, c: RGB): number {
    const q = this.tp(p);
    const w = this.tn(n);
    this.verts.push(q[0], q[1], q[2], w[0], w[1], w[2], c[0], c[1], c[2]);
    return this.count++;
  }

  tri(a: number, b: number, c: number): this {
    this.idx.push(a, b, c);
    return this;
  }

  /** Flat-shaded quad (p0..p3 in order around the face). `hint` picks the outward side. */
  quad(p0: V3, p1: V3, p2: V3, p3: V3, color: RGB, hint?: V3): this {
    let n = cross(sub(p2, p0), sub(p3, p1));
    const len = Math.hypot(n[0], n[1], n[2]);
    if (len < 1e-14) return this;
    n = [n[0] / len, n[1] / len, n[2] / len];
    let a = p0;
    let b = p1;
    let c = p2;
    let d = p3;
    if (hint && dot(n, hint) < 0) {
      n = [-n[0], -n[1], -n[2]];
      b = p3;
      d = p1; // reverse winding
    }
    const i0 = this.vertex(a, n, color);
    const i1 = this.vertex(b, n, color);
    const i2 = this.vertex(c, n, color);
    const i3 = this.vertex(d, n, color);
    this.tri(i0, i1, i2).tri(i0, i2, i3);
    return this;
  }

  /** Convex six-faced solid. Corners 0-3 form one loop, 4-7 the matching loop. */
  hexa(c: readonly V3[], color: RGB): this {
    const cen = avg(c);
    for (const f of HEXA_FACES) {
      const q = [c[f[0]], c[f[1]], c[f[2]], c[f[3]]] as const;
      const fc = avg(q);
      this.quad(q[0], q[1], q[2], q[3], color, sub(fc, cen));
    }
    return this;
  }

  box(cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, color: RGB): this {
    const x = sx / 2;
    const y = sy / 2;
    const z = sz / 2;
    return this.hexa(
      [
        [cx - x, cy - y, cz - z],
        [cx + x, cy - y, cz - z],
        [cx + x, cy + y, cz - z],
        [cx - x, cy + y, cz - z],
        [cx - x, cy - y, cz + z],
        [cx + x, cy - y, cz + z],
        [cx + x, cy + y, cz + z],
        [cx - x, cy + y, cz + z],
      ],
      color,
    );
  }

  /** Square-section bar between two points. */
  beam(a: V3, b: V3, thickness: number, color: RGB): this {
    const d = norm(sub(b, a));
    const ref: V3 = Math.abs(d[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
    const u = norm(cross(d, ref));
    const v = cross(d, u);
    const h = thickness / 2;
    const ring = (p: V3): V3[] =>
      [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ].map(([su, sv]) => [p[0] + u[0] * su * h + v[0] * sv * h, p[1] + u[1] * su * h + v[1] * sv * h, p[2] + u[2] * su * h + v[2] * sv * h] as V3);
    return this.hexa([...ring(a), ...ring(b)], color);
  }

  /** Cylinder with its axis along y (side wall only, smooth normals). */
  cylinderY(center: V3, radius: number, halfWidth: number, seg: number, color: RGB): this {
    const base = this.count;
    for (let k = 0; k <= seg; k++) {
      const th = (k / seg) * Math.PI * 2;
      const cx = Math.cos(th);
      const sz = Math.sin(th);
      const n: V3 = [cx, 0, sz];
      this.vertex([center[0] + radius * cx, center[1] - halfWidth, center[2] + radius * sz], n, color);
      this.vertex([center[0] + radius * cx, center[1] + halfWidth, center[2] + radius * sz], n, color);
    }
    for (let k = 0; k < seg; k++) {
      const a = base + k * 2;
      const c = a + 1;
      const b = a + 2;
      const d = a + 3;
      this.tri(a, c, b).tri(b, c, d);
    }
    return this;
  }

  /** Flat annulus/disc in the plane y = `y`, facing +y (facing=1) or -y (facing=-1). Angles in the x-z plane. */
  discY(center: V3, r0: number, r1: number, y: number, facing: 1 | -1, seg: number, color: RGB, a0 = 0, a1 = Math.PI * 2): this {
    const p = (th: number, r: number): V3 => [center[0] + r * Math.cos(th), center[1] + y, center[2] + r * Math.sin(th)];
    for (let k = 0; k < seg; k++) {
      const t0 = a0 + ((a1 - a0) * k) / seg;
      const t1 = a0 + ((a1 - a0) * (k + 1)) / seg;
      this.quad(p(t0, r0), p(t1, r0), p(t1, r1), p(t0, r1), color, [0, facing, 0]);
    }
    return this;
  }

  /** Vertical cylinder (axis z) with smooth normals. */
  cylinderZ(cx: number, cy: number, z0: number, radius: number, height: number, seg: number, color: RGB): this {
    const base = this.count;
    for (let k = 0; k <= seg; k++) {
      const th = (k / seg) * Math.PI * 2;
      const c = Math.cos(th);
      const s = Math.sin(th);
      this.vertex([cx + radius * c, cy + radius * s, z0], [c, s, 0], color);
      this.vertex([cx + radius * c, cy + radius * s, z0 + height], [c, s, 0], color);
    }
    for (let k = 0; k < seg; k++) {
      const a = base + k * 2;
      const c = a + 1;
      const b = a + 2;
      const d = a + 3;
      this.tri(a, b, c).tri(b, d, c);
    }
    return this;
  }

  cone(cx: number, cy: number, z0: number, radius: number, height: number, seg: number, color: RGB): this {
    for (let k = 0; k < seg; k++) {
      const t0 = (k / seg) * Math.PI * 2;
      const t1 = ((k + 1) / seg) * Math.PI * 2;
      const tm = (t0 + t1) / 2;
      const ny = radius / height;
      const a = this.vertex([cx + radius * Math.cos(t0), cy + radius * Math.sin(t0), z0], norm([Math.cos(t0), Math.sin(t0), ny]), color);
      const b = this.vertex([cx + radius * Math.cos(t1), cy + radius * Math.sin(t1), z0], norm([Math.cos(t1), Math.sin(t1), ny]), color);
      const t = this.vertex([cx, cy, z0 + height], norm([Math.cos(tm), Math.sin(tm), ny]), color);
      this.tri(a, b, t);
    }
    return this;
  }

  ellipsoid(c: V3, rx: number, ry: number, rz: number, segU: number, segV: number, colorAt: (nz: number) => RGB): this {
    const base = this.count;
    for (let v = 0; v <= segV; v++) {
      const phi = (Math.PI * v) / segV;
      for (let u = 0; u <= segU; u++) {
        const th = (2 * Math.PI * u) / segU;
        const nx = Math.sin(phi) * Math.cos(th);
        const ny = Math.sin(phi) * Math.sin(th);
        const nz = Math.cos(phi);
        this.vertex([c[0] + rx * nx, c[1] + ry * ny, c[2] + rz * nz], norm([nx / rx, ny / ry, nz / rz]), colorAt(nz));
      }
    }
    for (let v = 0; v < segV; v++) {
      for (let u = 0; u < segU; u++) {
        const a = base + v * (segU + 1) + u;
        const b = a + 1;
        const c2 = a + segU + 1;
        const d = c2 + 1;
        this.tri(a, c2, b).tri(b, c2, d);
      }
    }
    return this;
  }

  build(): MeshData {
    return { vertices: new Float32Array(this.verts), indices: new Uint32Array(this.idx) };
  }
}
