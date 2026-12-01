import type { TireParams } from '../physics/tire';

export interface PowertrainParams {
  idleRpm: number;
  redlineRpm: number;
  /** [rpm, engine torque Nm] at full throttle. */
  torqueCurve: ReadonlyArray<readonly [number, number]>;
  /** Engine braking torque (Nm) at redline with throttle fully closed. */
  engineBrakeTorque: number;
  /** Overall engine-to-wheel ratios (gearbox x final drive) for gears 1..N. */
  gearRatios: ReadonlyArray<number>;
  reverseRatio: number;
  /** Fraction of engine torque available in reverse (keeps wheelspin and top reverse speed sensible). */
  reverseTorqueScale: number;
  /** Reverse torque is cut above this driven-wheel speed (rad/s). */
  reverseMaxWheelSpeed: number;
  drivetrainEfficiency: number;
  /** Simplified clutch: engine rpm held up to this value at full throttle while launching in 1st/reverse. */
  launchRpm: number;
  /** Torque-cut duration during a gear change (s). */
  shiftTime: number;
  /** Auto mode shifts up above this rpm and down below `downshiftRpm`. */
  upshiftRpm: number;
  downshiftRpm: number;
}

export interface VehicleParams {
  id: string;
  name: string;
  mass: number;
  yawInertia: number;
  wheelbase: number;
  /** Fraction of static weight on the front axle (0.44 = rear-biased). */
  frontWeightFraction: number;
  trackFront: number;
  trackRear: number;
  cgHeight: number;
  wheelRadius: number;
  wheelInertia: number;
  bodyLength: number;
  bodyWidth: number;
  tireFront: TireParams;
  tireRear: TireParams;
  aero: {
    /** Cd * A (m^2). */
    dragArea: number;
    /** Cl * A (m^2) for downforce. */
    liftArea: number;
    /** Fraction of downforce acting on the front axle. */
    frontShare: number;
  };
  rollingResistance: number;
  brakes: { maxTorqueFront: number; maxTorqueRear: number };
  steering: {
    /** Maximum road-wheel angle (rad) at low speed. */
    maxLock: number;
    /** Lateral grip (in g) the tyres can produce at low speed; used to size the available lock. */
    gripBase: number;
    /** Extra lateral grip (g) per (m/s)^2 from downforce. */
    gripAero: number;
    /** Lock is sized to this multiple of the kinematic angle for the available grip (>1 lets the car reach the limit and slide). */
    overshoot: number;
    /** Maximum road-wheel angular rate (rad/s). */
    rate: number;
  };
  /** Rear locking-differential coupling (Nm per rad/s of wheel speed difference). */
  diffCoupling: number;
  /** Share of lateral load transfer carried by the front axle (roll stiffness distribution). */
  rollStiffnessFront: number;
  /** Visual body roll (rad per m/s^2 of lateral acceleration). */
  rollGradient: number;
  /** Visual body pitch (rad per m/s^2 of longitudinal acceleration). */
  pitchGradient: number;
  /** Effective per-wheel suspension rate (N/m), for suspension travel display. */
  springRate: number;
  powertrain: PowertrainParams;
  /** How tyre grip changes with speed and use. */
  tireModel: {
    /** Fraction of grip lost at `speedRef` (m/s); loss grows with speed^1.5. */
    speedLoss: number;
    speedRef: number;
    /** Seconds of gentle driving to wear a tyre completely out. */
    wearLife: number;
    /** Fraction of grip lost when a tyre is completely worn. */
    wearMaxLoss: number;
    /** Extra wear rate while a tyre is past its grip peak (sliding). */
    slideWear: number;
  };
}
