// TV camera direction: a random-cut director (no back-to-back repeats, varied angles) and a smoothing camera rig.
// Pure TypeScript so it can be tested without a browser.

export type ShotKind = 'trackside' | 'headon' | 'side' | 'chase' | 'heli' | 'onboard' | 'nose' | 'kerb' | 'gantry' | 'pit' | 'telemetry';

export const SHOT_NAMES: Record<ShotKind, string> = {
  trackside: 'TRACKSIDE',
  headon: 'HEAD-ON',
  side: 'SIDE-ON PAN',
  chase: 'CHASE CAM',
  heli: 'HELICOPTER',
  onboard: 'ONBOARD',
  nose: 'NOSE CAM',
  kerb: 'KERB CAM',
  gantry: 'GANTRY',
  pit: 'PIT LANE',
  telemetry: 'DATA ONBOARD',
};

/** Shots the random director chooses between, with how often each is wanted. */
export const FREE_SHOTS: ReadonlyArray<{ kind: ShotKind; weight: number; min: number; max: number; fixed: boolean }> = [
  { kind: 'trackside', weight: 3, min: 6, max: 9, fixed: true },
  { kind: 'headon', weight: 2, min: 4, max: 6, fixed: true },
  { kind: 'side', weight: 2, min: 5, max: 7, fixed: true },
  { kind: 'chase', weight: 2, min: 6, max: 9, fixed: false },
  { kind: 'heli', weight: 1.2, min: 7, max: 10, fixed: false },
  { kind: 'nose', weight: 1.2, min: 4, max: 6, fixed: false },
  { kind: 'kerb', weight: 1.6, min: 4, max: 6, fixed: true },
  { kind: 'gantry', weight: 1.6, min: 5, max: 7, fixed: true },
];

/** `free` = the director cuts between shots at random; anything else forces that one shot. */
export type DirectorMode = 'free' | ShotKind;

export interface Shot {
  kind: ShotKind;
  /** Track position of a fixed camera. */
  camS: number;
  /** -1 / +1: which side of the track a fixed camera stands on. */
  side: number;
  /** Seconds the shot lasts (Infinity when forced). */
  dur: number;
  born: number;
  /** Helicopter azimuth at the start (it drifts round the car). */
  az: number;
  fixed: boolean;
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface DirectorInput {
  mode: DirectorMode;
  /** The car being filmed. */
  focus: number;
  s: number;
  len: number;
}

export class TvDirector {
  shot: Shot | null = null;
  /** True for the update in which the shot changed (the rig snaps instead of gliding). */
  cut = false;
  private t = 0;
  private lastFocus = -1;
  private recent: ShotKind[] = [];
  private readonly rng: () => number;

  constructor(seed = Date.now()) {
    this.rng = mulberry32(seed);
  }

  /** Forget the current shot (a new channel, a new race). */
  reset(): void {
    this.shot = null;
    this.lastFocus = -1;
  }

  update(dt: number, inp: DirectorInput): Shot {
    this.t += dt;
    this.cut = false;
    let need = !this.shot;
    const sh = this.shot;
    if (sh) {
      if (inp.mode !== 'free') need = sh.kind !== inp.mode;
      else {
        if (!FREE_SHOTS.some((f) => f.kind === sh.kind)) need = true; // leaving a forced shot
        else if (this.t - sh.born > sh.dur) need = true;
        else if (inp.focus !== this.lastFocus && this.t - sh.born > 1.5) need = true; // a different car: new angle
        else if (sh.fixed) {
          // The subject has driven past a fixed camera: cut.
          const ahead = (sh.camS - inp.s + inp.len * 2) % inp.len;
          if (ahead > inp.len * 0.5 || ahead < 2) need = true;
        }
      }
    }
    this.lastFocus = inp.focus;
    if (need) this.shot = this.makeShot(inp);
    return this.shot!;
  }

  /** A new shot: never the same kind as the one before (or the one before that, when there is enough choice). */
  private makeShot(inp: DirectorInput): Shot {
    this.cut = true;
    const r = this.rng;
    let kind: ShotKind;
    let spec: (typeof FREE_SHOTS)[number] | undefined;
    if (inp.mode !== 'free') {
      kind = inp.mode;
      spec = FREE_SHOTS.find((f) => f.kind === kind);
    } else {
      const last = this.recent[this.recent.length - 1];
      const before = this.recent[this.recent.length - 2];
      let pool = FREE_SHOTS.filter((f) => f.kind !== last && f.kind !== before);
      if (pool.length < 3) pool = FREE_SHOTS.filter((f) => f.kind !== last);
      const total = pool.reduce((n, f) => n + f.weight, 0);
      let x = r() * total;
      spec = pool[pool.length - 1];
      for (const f of pool) {
        x -= f.weight;
        if (x <= 0) {
          spec = f;
          break;
        }
      }
      kind = spec.kind;
    }
    this.recent.push(kind);
    if (this.recent.length > 4) this.recent.shift();
    const fixed = kind === 'trackside' || kind === 'headon' || kind === 'kerb' || kind === 'gantry' || kind === 'side' || kind === 'pit';
    const ahead = kind === 'side' ? 14 + r() * 26 : kind === 'kerb' ? 30 + r() * 30 : kind === 'gantry' ? 40 + r() * 40 : 55 + r() * 55;
    return {
      kind,
      camS: (inp.s + ahead) % inp.len,
      side: r() < 0.5 ? -1 : 1,
      dur: inp.mode === 'free' && spec ? spec.min + r() * (spec.max - spec.min) : Infinity,
      born: this.t,
      az: r() * Math.PI * 2,
      fixed,
    };
  }
}

// ---------------------------------------------------------------------------------------------- geometry
export interface CarPose {
  x: number;
  y: number;
  z: number;
  heading: number;
  s: number;
}
export interface TrackLike {
  length: number;
  wallOffset: number;
  pit: { startS: number; length: number; outer: number };
  pointAt(s: number, offset?: number): { x: number; y: number; height: number; heading: number };
}
export interface ShotView {
  eye: [number, number, number];
  target: [number, number, number];
  fov: number;
  near: number;
  /** Smoothing rates (1/s) for the eye and the aim point; 0 = follow exactly. */
  kEye: number;
  kTarget: number;
}

/** Where the camera stands and what it looks at for a shot, given the (interpolated) pose of the car. `time` drives drifting shots. */
export function shotView(shot: Shot, car: CarPose, track: TrackLike, time: number): ShotView {
  const { x, y, z, heading } = car;
  const cx = Math.cos(heading);
  const cy = Math.sin(heading);
  const look: [number, number, number] = [x, y, z + 0.6];
  const off = track.wallOffset - 3;
  switch (shot.kind) {
    case 'onboard':
      return { eye: [x + cx * 0.2, y + cy * 0.2, z + 1.05], target: [x + cx * 30, y + cy * 30, z + 0.9], fov: 80, near: 0.1, kEye: 0, kTarget: 0 };
    case 'nose':
      return { eye: [x + cx * 1.5, y + cy * 1.5, z + 0.32], target: [x + cx * 40, y + cy * 40, z + 0.8], fov: 74, near: 0.1, kEye: 0, kTarget: 0 };
    case 'heli': {
      const az = shot.az + time * 0.12;
      return { eye: [x + Math.cos(az) * 38, y + Math.sin(az) * 38, z + 50], target: look, fov: 48, near: 0.5, kEye: 3.2, kTarget: 0 };
    }
    case 'chase':
      return { eye: [x - cx * 9, y - cy * 9, z + 2.8], target: [x + cx * 4, y + cy * 4, z + 0.8], fov: 55, near: 0.3, kEye: 5, kTarget: 0 };
    case 'telemetry':
      return { eye: [x - cx * 7, y - cy * 7, z + 2.6], target: look, fov: 45, near: 0.3, kEye: 6, kTarget: 0 };
    case 'pit': {
      const p = track.pointAt(track.pit.startS + track.pit.length * 0.5, track.pit.outer + 4);
      return { eye: [p.x, p.y, p.height + 4], target: look, fov: 40, near: 0.3, kEye: 0, kTarget: 6 };
    }
    case 'headon': {
      const p = track.pointAt(shot.camS, shot.side * (off - 1));
      return { eye: [p.x, p.y, p.height + 0.9], target: look, fov: 34, near: 0.3, kEye: 0, kTarget: 0 };
    }
    case 'kerb': {
      const p = track.pointAt(shot.camS, shot.side * (track.wallOffset - 7));
      return { eye: [p.x, p.y, p.height + 0.3], target: look, fov: 58, near: 0.2, kEye: 0, kTarget: 0 };
    }
    case 'gantry': {
      const p = track.pointAt(shot.camS, 0);
      return { eye: [p.x, p.y, p.height + 9], target: look, fov: 40, near: 0.4, kEye: 0, kTarget: 0 };
    }
    case 'side': {
      const p = track.pointAt(shot.camS, shot.side * (off - 6));
      return { eye: [p.x, p.y, p.height + 1.7], target: look, fov: 32, near: 0.3, kEye: 0, kTarget: 0 };
    }
    default: {
      const p = track.pointAt(shot.camS, shot.side * off);
      return { eye: [p.x, p.y, p.height + 2.6], target: look, fov: 36, near: 0.3, kEye: 0, kTarget: 0 };
    }
  }
}

/** A camera that glides towards where it should be, and snaps on a cut. */
export class CameraRig {
  eye: [number, number, number] = [0, 0, 5];
  target: [number, number, number] = [0, 10, 5];
  fov = 45;
  near = 0.3;
  private ready = false;

  /** The next step will jump straight to the new shot. */
  cut(): void {
    this.ready = false;
  }

  step(v: ShotView, dt: number): void {
    this.near = v.near;
    if (!this.ready) {
      this.eye = [...v.eye];
      this.target = [...v.target];
      this.fov = v.fov;
      this.ready = true;
      return;
    }
    const ke = v.kEye > 0 ? 1 - Math.exp(-v.kEye * dt) : 1;
    const kt = v.kTarget > 0 ? 1 - Math.exp(-v.kTarget * dt) : 1;
    for (let i = 0; i < 3; i++) {
      this.eye[i] += (v.eye[i] - this.eye[i]) * ke;
      this.target[i] += (v.target[i] - this.target[i]) * kt;
    }
    this.fov += (v.fov - this.fov) * (1 - Math.exp(-4 * dt));
  }
}
