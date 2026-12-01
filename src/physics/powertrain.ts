import { clamp, interpTable } from '../core/math';
import type { PowertrainParams } from '../vehicles/types';

export type TransmissionMode = 'auto' | 'manual';

/**
 * Engine + gearbox. Gear -1 is reverse, 1..N forward. There is no neutral in
 * this simplified model. Automatic mode only chooses gears; it never alters
 * throttle, braking or steering (no hidden driving assists).
 */
export class Powertrain {
  gear = 1;
  rpm: number;
  mode: TransmissionMode = 'auto';
  private shiftTimer = 0;
  private sinceShift = 1;

  constructor(readonly params: PowertrainParams) {
    this.rpm = params.idleRpm;
  }

  get gearCount(): number {
    return this.params.gearRatios.length;
  }

  private ratioFor(gear: number): number {
    return gear > 0 ? this.params.gearRatios[gear - 1] : -this.params.reverseRatio;
  }

  engageReverse(): void {
    this.gear = -1;
  }

  engageForward(): void {
    if (this.gear < 1) this.gear = 1;
  }

  reset(): void {
    this.gear = 1;
    this.rpm = this.params.idleRpm;
    this.shiftTimer = 0;
    this.sinceShift = 1;
  }

  /**
   * Advance one step. `wheelSpeed` is the mean driven-wheel angular speed (rad/s, signed).
   * `groundWheelSpeed` is the wheel speed the car's actual ground speed corresponds to (rad/s); automatic
   * gear selection uses it so wheelspin on a loose surface cannot trigger upshifts.
   * Returns total torque at the driven wheels (Nm, signed).
   */
  update(dt: number, wheelSpeed: number, throttle: number, shiftUp: boolean, shiftDown: boolean, groundWheelSpeed = wheelSpeed): number {
    const p = this.params;
    this.sinceShift += dt;
    if (this.shiftTimer > 0) this.shiftTimer -= dt;

    const wheelRpmFor = (g: number) => (Math.abs(wheelSpeed) * Math.abs(this.ratioFor(g)) * 30) / Math.PI;

    if (this.gear > 0) {
      if (this.mode === 'auto') {
        if (this.sinceShift > 0.25) {
          const groundRpmFor = (g: number) => (Math.abs(groundWheelSpeed) * Math.abs(this.ratioFor(g)) * 30) / Math.PI;
          if (this.gear < this.gearCount && groundRpmFor(this.gear) > p.upshiftRpm) {
            this.changeGear(this.gear + 1);
          } else if (
            this.gear > 1 &&
            groundRpmFor(this.gear) < p.downshiftRpm &&
            groundRpmFor(this.gear - 1) < p.redlineRpm * 0.96
          ) {
            this.changeGear(this.gear - 1);
          }
        }
      } else if (this.sinceShift > 0.1) {
        if (shiftUp && this.gear < this.gearCount) {
          this.changeGear(this.gear + 1);
        } else if (shiftDown && this.gear > 1 && wheelRpmFor(this.gear - 1) < p.redlineRpm * 1.02) {
          // Engine protection: refuse a downshift that would over-rev the engine.
          this.changeGear(this.gear - 1);
        }
      }
    }

    const ratio = this.ratioFor(this.gear);
    const wheelRpm = wheelRpmFor(this.gear);
    let rpm = Math.max(p.idleRpm, wheelRpm);
    if (Math.abs(this.gear) === 1) {
      // Simplified clutch slip during launch.
      rpm = Math.max(rpm, p.idleRpm + throttle * (p.launchRpm - p.idleRpm));
    }
    this.rpm = clamp(rpm, p.idleRpm, p.redlineRpm * 1.05);

    const speedFade = clamp(Math.abs(wheelSpeed) / 10, 0, 1);
    const engineBrake = (1 - throttle) * p.engineBrakeTorque * (this.rpm / p.redlineRpm) * speedFade;
    let engineTorque = throttle * interpTable(p.torqueCurve, this.rpm) - engineBrake;

    if (this.gear < 0) {
      engineTorque *= p.reverseTorqueScale;
      if (Math.abs(wheelSpeed) > p.reverseMaxWheelSpeed) engineTorque = Math.min(engineTorque, 0);
    }
    if (this.rpm >= p.redlineRpm) engineTorque = Math.min(engineTorque, 0); // rev limiter
    if (this.shiftTimer > 0) engineTorque = Math.min(engineTorque, 0); // torque cut

    return engineTorque * ratio * p.drivetrainEfficiency;
  }

  private changeGear(g: number): void {
    this.gear = g;
    this.shiftTimer = this.params.shiftTime;
    this.sinceShift = 0;
  }
}
