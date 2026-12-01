import { clamp, expSmooth, wrapAngle } from '../core/math';
import { Powertrain } from './powertrain';
import { tireForce } from './tire';
import { newDamage, resetDamage, durability, type DamageState } from './damage';
import type { VehicleParams } from '../vehicles/types';

const G = 9.81;
const AIR_DENSITY = 1.2;
/** Minimum speed used as the slip-velocity denominator; keeps low-speed slip well behaved. */
const V_MIN = 5;

export interface VehicleControls {
  /** 0..1 */
  throttle: number;
  /** 0..1 */
  brake: number;
  /** -1..1, positive = steer left */
  steer: number;
  shiftUp: boolean;
  shiftDown: boolean;
}

export interface SurfaceState {
  /** Per-wheel grip multiplier: FL, FR, RL, RR. */
  grip: [number, number, number, number];
  /** Rolling-resistance multiplier. */
  rolling: number;
}

export const DRY_ASPHALT: SurfaceState = { grip: [1, 1, 1, 1], rolling: 1 };

function tire0(p: VehicleParams, front: boolean) {
  return front ? p.tireFront : p.tireRear;
}

export interface VehicleSnapshot {
  x: number;
  y: number;
  heading: number;
  pitch: number;
  roll: number;
  steer: number;
  wheelAngle: [number, number, number, number];
  suspension: [number, number, number, number];
}

export function lerpSnapshot(a: VehicleSnapshot, b: VehicleSnapshot, t: number): VehicleSnapshot {
  const l = (p: number, q: number) => p + (q - p) * t;
  return {
    x: l(a.x, b.x),
    y: l(a.y, b.y),
    heading: a.heading + wrapAngle(b.heading - a.heading) * t,
    pitch: l(a.pitch, b.pitch),
    roll: l(a.roll, b.roll),
    steer: l(a.steer, b.steer),
    wheelAngle: a.wheelAngle.map((v, i) => l(v, b.wheelAngle[i])) as VehicleSnapshot['wheelAngle'],
    suspension: a.suspension.map((v, i) => l(v, b.suspension[i])) as VehicleSnapshot['suspension'],
  };
}

/**
 * Planar four-wheel vehicle model. Body axes: x forward, y left, yaw positive
 * counter-clockwise (left). Wheel order everywhere: 0 FL, 1 FR, 2 RL, 3 RR.
 *
 * Each tire gets its own vertical load (static weight + aero downforce +
 * longitudinal and lateral load transfer), slip ratio and slip angle, and
 * produces its own force from the combined-slip tire model. Wheel spin is
 * integrated implicitly so wheelspin and lockups are stable at a fixed step.
 */
export class Vehicle {
  // World state (ground plane x/y, heading in radians).
  x = 0;
  y = 0;
  heading = 0;
  // Body-frame velocity and yaw rate.
  vx = 0;
  vy = 0;
  yawRate = 0;

  readonly wheelOmega: [number, number, number, number] = [0, 0, 0, 0];
  readonly wheelAngle: [number, number, number, number] = [0, 0, 0, 0];
  readonly fz: [number, number, number, number] = [0, 0, 0, 0];
  readonly slipRatio: [number, number, number, number] = [0, 0, 0, 0];
  readonly slipAngle: [number, number, number, number] = [0, 0, 0, 0];
  readonly suspension: [number, number, number, number] = [0, 0, 0, 0];

  steerAngle = 0;
  pitch = 0;
  roll = 0;
  /** Smoothed body-frame inertial accelerations (m/s^2). */
  axF = 0;
  ayF = 0;

  /** Tyre wear per wheel: 0 fresh .. 1 completely worn. */
  readonly tireWear: [number, number, number, number] = [0, 0, 0, 0];
  readonly damage: DamageState = newDamage();
  /** Parking brake: used by the grid lock and the pit crew. Ignores pedals and never selects reverse. */
  hold = false;
  /** AI cars never select reverse (they are placed back on the track instead). */
  allowReverse = true;
  /** Gameplay modifiers (lobby mods). */
  wearScale = 1;
  gripScale = 1;
  powerScale = 1;
  downforceScale = 1;

  readonly powertrain: Powertrain;
  /** Track sample hint for fast nearest-point queries. */
  trackHint = -1;
  /** Steps per call to `step`; the effective integration step is dt / substeps. */
  substeps = 4;

  constructor(readonly params: VehicleParams) {
    this.powertrain = new Powertrain(params.powertrain);
    this.reset(0, 0, 0, 0);
  }

  get speed(): number {
    return Math.hypot(this.vx, this.vy);
  }
  get speedKmh(): number {
    return this.speed * 3.6;
  }
  get rpm(): number {
    return this.powertrain.rpm;
  }
  get gear(): number {
    return this.powertrain.gear;
  }
  /** Remaining durability 0..1. */
  get durability(): number {
    return durability(this.damage);
  }
  get wrecked(): boolean {
    return this.damage.body >= 1;
  }
  /** Grip multiplier from speed alone (tyres lose grip the faster they go). */
  speedGrip(speed: number): number {
    const m = this.params.tireModel;
    return 1 - m.speedLoss * Math.min(speed / m.speedRef, 1.5) ** 1.5;
  }
  /** Grip multiplier from wear and corner damage for wheel i. */
  conditionGrip(i: number): number {
    const m = this.params.tireModel;
    return (1 - m.wearMaxLoss * this.tireWear[i] ** 1.3) * (1 - 0.4 * this.damage.corner[i]);
  }
  repair(): void {
    resetDamage(this.damage);
    this.tireWear.fill(0);
  }
  get gLong(): number {
    return this.axF / G;
  }
  get gLat(): number {
    return this.ayF / G;
  }

  reset(x: number, y: number, heading: number, speed: number): void {
    this.x = x;
    this.y = y;
    this.heading = heading;
    this.vx = speed;
    this.vy = 0;
    this.yawRate = 0;
    this.steerAngle = 0;
    this.pitch = 0;
    this.roll = 0;
    this.axF = 0;
    this.ayF = 0;
    this.trackHint = -1;
    const w = speed / this.params.wheelRadius;
    for (let i = 0; i < 4; i++) {
      this.wheelOmega[i] = w;
      this.wheelAngle[i] = 0;
      this.slipRatio[i] = 0;
      this.slipAngle[i] = 0;
      this.suspension[i] = 0;
    }
    this.powertrain.reset();
    // Pick a sensible starting gear for a rolling start.
    const pt = this.powertrain;
    while (pt.gear < pt.gearCount) {
      // rpm the engine would turn in the next gear up at this wheel speed
      const rpmNext = (w * pt.params.gearRatios[pt.gear] * 30) / Math.PI;
      if (rpmNext < pt.params.downshiftRpm + 500) break;
      pt.gear++;
    }
    this.updateStaticLoads();
  }

  /** World position of wheel `i`'s contact patch. */
  wheelWorldPosition(i: number): { x: number; y: number } {
    const p = this.params;
    const a = p.wheelbase * (1 - p.frontWeightFraction);
    const b = p.wheelbase - a;
    const front = i < 2;
    const px = front ? a : -b;
    const py = (i % 2 === 0 ? 1 : -1) * ((front ? p.trackFront : p.trackRear) / 2);
    const c = Math.cos(this.heading);
    const s = Math.sin(this.heading);
    return { x: this.x + px * c - py * s, y: this.y + px * s + py * c };
  }

  snapshot(): VehicleSnapshot {
    return {
      x: this.x,
      y: this.y,
      heading: this.heading,
      pitch: this.pitch,
      roll: this.roll,
      steer: this.steerAngle,
      wheelAngle: [...this.wheelAngle],
      suspension: [...this.suspension],
    };
  }

  private updateStaticLoads(): void {
    const p = this.params;
    const front = (p.mass * G * p.frontWeightFraction) / 2;
    const rear = (p.mass * G * (1 - p.frontWeightFraction)) / 2;
    this.fz[0] = this.fz[1] = front;
    this.fz[2] = this.fz[3] = rear;
  }

  /**
   * Maximum road-wheel steering angle (rad) at the current speed: the angle that would
   * demand roughly the lateral grip the tyres (plus downforce) can supply, with a little
   * overshoot so the limit can still be exceeded. This only maps the steering input range
   * (like a real car's smaller lock at speed); it never reacts to slip or corrects the car.
   */
  steeringLimit(speed: number): number {
    const s = this.params.steering;
    const v2 = Math.max(speed * speed, 1);
    const gripAccel = (s.gripBase + s.gripAero * v2) * G;
    return Math.min(s.maxLock, (s.overshoot * gripAccel * this.params.wheelbase) / v2);
  }

  step(controls: VehicleControls, dt: number, surface: SurfaceState = DRY_ASPHALT): void {
    const p = this.params;
    const pt = this.powertrain;

    // Pedal interpretation (reverse: the brake pedal becomes the reverse throttle).
    // Use total ground speed, not just forward velocity: a spinning/sliding car has vx ~ 0 while still moving fast.
    const stopped = Math.hypot(this.vx, this.vy) < 1.0;
    if (this.hold) {
      controls = { ...controls, throttle: 0, brake: 1 };
      if (pt.gear < 0) pt.engageForward();
    } else if (this.allowReverse && pt.gear >= 0 && stopped && controls.throttle < 0.05 && controls.brake > 0.05) pt.engageReverse();
    else if (!this.hold && pt.gear < 0 && ((controls.throttle > 0.05 && this.vx > -1.0) || this.vx > 2.0)) pt.engageForward();
    let throttle = clamp(controls.throttle, 0, 1);
    let brake = clamp(controls.brake, 0, 1);
    if (pt.gear < 0 && !this.hold) [throttle, brake] = [brake, throttle];

    // Steering: rate-limited road-wheel angle toward the (speed-limited) target.
    const pull = 0.03 * (this.damage.corner[1] - this.damage.corner[0]); // bent front suspension drags the car sideways
    const target = clamp(controls.steer, -1, 1) * this.steeringLimit(Math.abs(this.vx)) + pull;
    const maxDelta = p.steering.rate * dt;
    this.steerAngle += clamp(target - this.steerAngle, -maxDelta, maxDelta);

    const n = Math.max(1, this.substeps);
    const h = dt / n;
    let shiftUp = controls.shiftUp;
    let shiftDown = controls.shiftDown;
    for (let i = 0; i < n; i++) {
      this.substep(h, throttle, brake, shiftUp, shiftDown, surface);
      shiftUp = false; // shift requests are one-shot pulses
      shiftDown = false;
    }

    // Visual body attitude and suspension travel.
    const k = Math.min(1, 1 - Math.exp(-18 * dt));
    this.roll += (this.ayF * p.rollGradient - this.roll) * k;
    this.pitch += (-this.axF * p.pitchGradient - this.pitch) * k;
    const staticFront = (p.mass * G * p.frontWeightFraction) / 2;
    const staticRear = (p.mass * G * (1 - p.frontWeightFraction)) / 2;
    for (let i = 0; i < 4; i++) {
      const staticLoad = i < 2 ? staticFront : staticRear;
      const travel = (this.fz[i] - staticLoad) / p.springRate;
      this.suspension[i] += (travel - this.suspension[i]) * k;
    }
  }

  private substep(
    h: number,
    throttle: number,
    brake: number,
    shiftUp: boolean,
    shiftDown: boolean,
    surface: SurfaceState,
  ): void {
    const p = this.params;
    const m = p.mass;
    const L = p.wheelbase;
    const a = L * (1 - p.frontWeightFraction); // CG to front axle
    const b = L - a; // CG to rear axle
    const R = p.wheelRadius;

    // ---- Vertical loads -------------------------------------------------
    const downforce = 0.5 * AIR_DENSITY * p.aero.liftArea * this.vx * this.vx * this.downforceScale;
    const dmg = this.damage;
    const dfFront = downforce * p.aero.frontShare * (1 - 0.7 * dmg.frontWing);
    const dfRear = downforce * (1 - p.aero.frontShare) * (1 - 0.7 * dmg.rearWing);
    const dLong = (m * this.axF * p.cgHeight) / L; // + moves load to the rear
    const frontAxle = m * G * p.frontWeightFraction + dfFront - dLong;
    const rearAxle = m * G * (1 - p.frontWeightFraction) + dfRear + dLong;
    const latTotal = m * this.ayF * p.cgHeight;
    const dLatF = (latTotal * p.rollStiffnessFront) / p.trackFront;
    const dLatR = (latTotal * (1 - p.rollStiffnessFront)) / p.trackRear;
    this.fz[0] = Math.max(0, frontAxle / 2 - dLatF);
    this.fz[1] = Math.max(0, frontAxle / 2 + dLatF);
    this.fz[2] = Math.max(0, rearAxle / 2 - dLatR);
    this.fz[3] = Math.max(0, rearAxle / 2 + dLatR);

    // ---- Drive and brake torques ---------------------------------------
    const drivenSpeed = (this.wheelOmega[2] + this.wheelOmega[3]) / 2;
    const powerFactor = this.powerScale * (1 - 0.5 * dmg.engine) * (this.wrecked ? 0 : 1);
    const driveTorque = this.powertrain.update(h, drivenSpeed, throttle, shiftUp, shiftDown, this.vx / R) * powerFactor;
    const diffDelta = p.diffCoupling * (this.wheelOmega[2] - this.wheelOmega[3]);
    const tDrive: [number, number, number, number] = [
      0,
      0,
      driveTorque / 2 - diffDelta,
      driveTorque / 2 + diffDelta,
    ];
    const tBrake: [number, number, number, number] = [
      brake * p.brakes.maxTorqueFront,
      brake * p.brakes.maxTorqueFront,
      brake * p.brakes.maxTorqueRear,
      brake * p.brakes.maxTorqueRear,
    ];

    // ---- Per-wheel tire forces -----------------------------------------
    const speedGrip = this.speedGrip(Math.hypot(this.vx, this.vy));
    let Fx = 0;
    let Fy = 0;
    let Mz = 0;
    const steer = this.steerAngle;
    const cs = Math.cos(steer);
    const sn = Math.sin(steer);

    for (let i = 0; i < 4; i++) {
      const front = i < 2;
      const px = front ? a : -b;
      const py = (i % 2 === 0 ? 1 : -1) * ((front ? p.trackFront : p.trackRear) / 2);
      const vxp = this.vx - this.yawRate * py;
      const vyp = this.vy + this.yawRate * px;
      const c = front ? cs : 1;
      const s = front ? sn : 0;
      const vxw = c * vxp + s * vyp;
      const vyw = -s * vxp + c * vyp;
      const vDen = Math.max(Math.abs(vxw), V_MIN);

      const alpha = Math.atan2(vyw, vDen);
      const kappa = (this.wheelOmega[i] * R - vxw) / vDen;
      this.slipAngle[i] = alpha;
      this.slipRatio[i] = kappa;
      // Tyre wear: slow with time, much faster when sliding or heavily loaded.
      {
        const tm = p.tireModel;
        const sat = Math.hypot(kappa / tire0(p, front).peakSlipRatio, alpha / tire0(p, front).peakSlipAngle);
        const slide = Math.max(0, sat - 0.9);
        const loadK = this.fz[i] / tire0(p, front).refLoad;
        const rate = (0.3 + 0.9 * Math.min(sat, 1) * loadK + tm.slideWear * Math.min(slide, 2)) / tm.wearLife;
        if (Math.hypot(this.vx, this.vy) > 2) {
          this.tireWear[i] = Math.min(1, this.tireWear[i] + rate * this.wearScale * h);
        }
      }

      const tire = front ? p.tireFront : p.tireRear;
      const grip = surface.grip[i] * speedGrip * this.conditionGrip(i) * this.gripScale;
      const f = tireForce(tire, this.fz[i], kappa, alpha, grip);
      const f2 = tireForce(tire, this.fz[i], kappa + 0.02, alpha, grip);
      const dFxdOmega = Math.max(0, (f2.fx - f.fx) / 0.02) * (R / vDen);

      Fx += c * f.fx - s * f.fy;
      const fyBody = s * f.fx + c * f.fy;
      Fy += fyBody;
      Mz += px * fyBody - py * (c * f.fx - s * f.fy);

      // Implicit wheel-spin update (tire reaction torque and brake are stiff).
      const om = this.wheelOmega[i];
      const th = Math.tanh(om);
      const tNet = tDrive[i] - R * f.fx - tBrake[i] * th;
      const kBrake = tBrake[i] * (1 - th * th);
      const dOm = ((h * tNet) / p.wheelInertia) / (1 + (h * (R * dFxdOmega + kBrake)) / p.wheelInertia);
      this.wheelOmega[i] = om + dOm;
      this.wheelAngle[i] += this.wheelOmega[i] * h;
    }

    // ---- Aero drag and rolling resistance ------------------------------
    const speed = Math.hypot(this.vx, this.vy);
    const dragK = 0.5 * AIR_DENSITY * p.aero.dragArea;
    Fx -= dragK * this.vx * speed;
    Fy -= dragK * this.vy * speed;
    Fx -= p.rollingResistance * m * G * surface.rolling * Math.tanh(this.vx / 0.5);

    // ---- Rigid-body integration (semi-implicit Euler) ------------------
    const axInertial = Fx / m;
    const ayInertial = Fy / m;
    this.vx += (axInertial + this.yawRate * this.vy) * h;
    this.vy += (ayInertial - this.yawRate * this.vx) * h;
    this.yawRate += (Mz / p.yawInertia) * h;

    const c = Math.cos(this.heading);
    const s = Math.sin(this.heading);
    this.x += (this.vx * c - this.vy * s) * h;
    this.y += (this.vx * s + this.vy * c) * h;
    this.heading = wrapAngle(this.heading + this.yawRate * h);

    this.axF = expSmooth(this.axF, axInertial, 25, h);
    this.ayF = expSmooth(this.ayF, ayInertial, 25, h);
  }
}
