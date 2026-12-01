import { clamp, expSmooth, lerp, smoothstep, wrapAngle, type Vec3 } from '../core/math';
import type { Track } from '../tracks/track';

export type CameraMode = 'chase' | 'cockpit' | 'hood' | 'tv';
export const CAMERA_ORDER: ReadonlyArray<CameraMode> = ['chase', 'cockpit', 'hood', 'tv'];

/** What the camera needs to know about the car. Ground plane x/y, z up. */
export interface CarPose {
  x: number;
  y: number;
  /** Ground height under the car. */
  z: number;
  heading: number;
  pitch: number;
  roll: number;
  speed: number;
  /** Road-wheel steering angle (rad), positive = left. */
  steer: number;
}

export interface CameraPose {
  position: Vec3;
  target: Vec3;
  /** Vertical field of view in degrees. */
  fov: number;
  /** Camera roll in radians (positive = clockwise as seen by the driver). */
  roll: number;
}

const TRANSITION_SECONDS = 0.6;
const TV_POLE_SPACING = 320;

const copy = (p: CameraPose): CameraPose => ({
  position: { ...p.position },
  target: { ...p.target },
  fov: p.fov,
  roll: p.roll,
});

function mixPose(a: CameraPose, b: CameraPose, t: number): CameraPose {
  const m = (u: Vec3, w: Vec3): Vec3 => ({ x: lerp(u.x, w.x, t), y: lerp(u.y, w.y, t), z: lerp(u.z, w.z, t) });
  return { position: m(a.position, b.position), target: m(a.target, b.target), fov: lerp(a.fov, b.fov, t), roll: lerp(a.roll, b.roll, t) };
}

/**
 * Pure-math camera controller (no rendering dependency). Four selectable
 * views with smooth movement, speed-sensitive FOV/shake, barrier-aware
 * placement and eased transitions between views.
 */
export class CameraRig {
  mode: CameraMode;
  private out: CameraPose | null = null;
  private from: CameraPose | null = null;
  private blend = 1;
  private time = 0;

  // chase state
  private chaseHeading = 0;
  private chasePos: Vec3 = { x: 0, y: 0, z: 0 };
  private chaseReady = false;
  // tv state
  private tvPole: Vec3 | null = null;
  private tvPoleS = -1;
  private tvTarget: Vec3 = { x: 0, y: 0, z: 0 };
  private tvReady = false;
  private hint = -1;

  constructor(private readonly track: Track | null = null, mode: CameraMode = 'chase') {
    this.mode = mode;
  }

  cycle(): CameraMode {
    const next = CAMERA_ORDER[(CAMERA_ORDER.indexOf(this.mode) + 1) % CAMERA_ORDER.length];
    this.setMode(next);
    return next;
  }

  setMode(mode: CameraMode): void {
    if (mode === this.mode) return;
    this.mode = mode;
    this.chaseReady = false;
    this.tvReady = false;
    if (this.out) {
      this.from = copy(this.out);
      this.blend = 0;
    }
  }

  update(dt: number, car: CarPose): CameraPose {
    this.time += dt;
    const desired = this.compute(dt, car);
    let result = desired;
    if (this.from && this.blend < 1) {
      this.blend = Math.min(1, this.blend + dt / TRANSITION_SECONDS);
      result = mixPose(this.from, desired, smoothstep(this.blend));
      if (this.blend >= 1) this.from = null;
    }
    this.out = copy(result);
    return result;
  }

  private compute(dt: number, car: CarPose): CameraPose {
    switch (this.mode) {
      case 'chase':
        return this.chase(dt, car);
      case 'cockpit':
        return this.firstPerson(car, 0.28, 0.82, 86, 1);
      case 'hood':
        return this.firstPerson(car, 1.7, 0.55, 76, 0);
      case 'tv':
        return this.track ? this.tv(dt, car) : this.chase(dt, car);
    }
  }

  private chase(dt: number, car: CarPose): CameraPose {
    if (!this.chaseReady) {
      this.chaseHeading = car.heading;
      this.chasePos = { x: car.x, y: car.y, z: car.z + 3 };
      this.chaseReady = true;
    }
    // Heading is followed with a lag so the camera swings out in corners.
    this.chaseHeading += wrapAngle(car.heading - this.chaseHeading) * (1 - Math.exp(-5 * dt));
    const dist = 7.5 + car.speed * 0.025;
    const height = 2.6 + car.speed * 0.006;
    const want: Vec3 = {
      x: car.x - Math.cos(this.chaseHeading) * dist,
      y: car.y - Math.sin(this.chaseHeading) * dist,
      z: car.z + height,
    };
    this.chasePos = {
      x: expSmooth(this.chasePos.x, want.x, 12, dt),
      y: expSmooth(this.chasePos.y, want.y, 12, dt),
      z: expSmooth(this.chasePos.z, want.z, 8, dt),
    };

    const pos = { ...this.chasePos };
    if (this.track) this.keepInsideBarriers(pos);

    // Mild vibration at very high speed.
    const shake = Math.max(0, car.speed - 60) * 0.0004;
    pos.x += Math.sin(this.time * 37) * shake;
    pos.z += Math.sin(this.time * 53) * shake;

    return {
      position: pos,
      target: {
        x: car.x + Math.cos(car.heading) * 5,
        y: car.y + Math.sin(car.heading) * 5,
        z: car.z + 0.9,
      },
      fov: 62 + Math.min(car.speed, 95) * 0.14,
      roll: 0,
    };
  }

  /** Cockpit and nose cameras share the same maths with different mounting points. */
  private firstPerson(car: CarPose, forward: number, up: number, baseFov: number, headLean: number): CameraPose {
    const c = Math.cos(car.heading);
    const s = Math.sin(car.heading);
    const lean = -car.steer * 0.6 * headLean; // driver's head leans slightly into the turn
    const position: Vec3 = {
      x: car.x + c * forward - s * lean * 0.1,
      y: car.y + s * forward + c * lean * 0.1,
      z: car.z + up - car.pitch * forward,
    };
    const look = car.heading + car.steer * 0.25 * headLean;
    return {
      position,
      target: {
        x: position.x + Math.cos(look) * 25,
        y: position.y + Math.sin(look) * 25,
        z: position.z - car.pitch * 8,
      },
      fov: baseFov + Math.min(car.speed, 95) * 0.06,
      roll: car.roll * 0.5,
    };
  }

  private tv(dt: number, car: CarPose): CameraPose {
    const track = this.track!;
    const q = track.query(car.x, car.y, this.hint);
    this.hint = q.index;

    // Choose the first trackside camera at least 40 m ahead of the car.
    const want = Math.ceil((q.s + 40) / TV_POLE_SPACING) * TV_POLE_SPACING;
    const poleS = want % track.length;
    if (!this.tvPole || poleS !== this.tvPoleS) {
      const side = Math.floor(want / TV_POLE_SPACING) % 2 === 0 ? 1 : -1;
      const p = track.pointAt(poleS, side * (track.wallOffset + 4));
      this.tvPole = { x: p.x, y: p.y, z: p.height + 6 };
      this.tvPoleS = poleS;
    }
    const pole = this.tvPole;
    if (!this.tvReady) {
      this.tvTarget = { x: car.x, y: car.y, z: car.z };
      this.tvReady = true;
    }
    this.tvTarget = {
      x: expSmooth(this.tvTarget.x, car.x, 9, dt),
      y: expSmooth(this.tvTarget.y, car.y, 9, dt),
      z: expSmooth(this.tvTarget.z, car.z + 0.6, 9, dt),
    };
    const dist = Math.hypot(car.x - pole.x, car.y - pole.y);
    // Zoom so the car keeps roughly the same size in frame.
    const fov = clamp((2 * Math.atan(14 / Math.max(dist, 5)) * 180) / Math.PI, 12, 60);
    return { position: { ...pole }, target: { ...this.tvTarget }, fov, roll: 0 };
  }

  /** Pull the camera back inside the barriers and above the ground. */
  private keepInsideBarriers(pos: Vec3): void {
    const track = this.track!;
    const q = track.query(pos.x, pos.y, this.hint);
    this.hint = q.index;
    const limit = track.wallOffset - 1;
    const clamped = clamp(q.offset, -limit, limit);
    if (clamped !== q.offset) {
      const delta = clamped - q.offset;
      pos.x += -Math.sin(q.heading) * delta;
      pos.y += Math.cos(q.heading) * delta;
    }
    pos.z = Math.max(pos.z, q.height + 0.6);
  }
}
