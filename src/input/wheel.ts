import { clamp } from '../core/math';
import type { GamepadLike, RawControls } from './types';

/** Per-axis calibration. Raw browser axis values are in -1..1. */
export interface AxisCalibration {
  /** Raw value at one extreme (e.g. pedal released / wheel full left). */
  min: number;
  /** Raw value at the other extreme (e.g. pedal fully pressed / wheel full right). */
  max: number;
  invert: boolean;
  deadzone: number;
}

export interface WheelConfig {
  steerAxis: number;
  throttleAxis: number;
  brakeAxis: number;
  steer: AxisCalibration;
  throttle: AxisCalibration;
  brake: AxisCalibration;
  upshiftButton: number;
  downshiftButton: number;
  cameraButton: number;
}

/** Map a raw axis reading to 0..1 using its calibration. */
export function normalizeAxis(raw: number, cal: AxisCalibration): number {
  const span = cal.max - cal.min;
  if (Math.abs(span) < 1e-6) return 0;
  let v = clamp((raw - cal.min) / span, 0, 1) + 0; // + 0 turns -0 into 0
  if (cal.invert) v = 1 - v;
  return v < cal.deadzone ? 0 : (v - cal.deadzone) / (1 - cal.deadzone) + 0;
}

export const DEFAULT_WHEEL_CONFIG: WheelConfig = {
  steerAxis: 0,
  throttleAxis: 1,
  brakeAxis: 2,
  steer: { min: -1, max: 1, invert: false, deadzone: 0.0 },
  throttle: { min: 1, max: -1, invert: false, deadzone: 0.02 },
  brake: { min: 1, max: -1, invert: false, deadzone: 0.02 },
  upshiftButton: 4,
  downshiftButton: 5,
  cameraButton: 3,
};

/**
 * Steering wheel + pedals exposed through the browser Gamepad API as axes.
 * Axis numbers differ between wheel models, so the mapping and calibration
 * are configurable. NOTE: written to the Gamepad API's axis/button model but
 * not yet verified against real wheel hardware.
 */
export class WheelSource {
  private prev = { up: false, down: false, cam: false };
  constructor(public config: WheelConfig = structuredClone(DEFAULT_WHEEL_CONFIG)) {}

  /** Record the current raw readings as the end-points of an axis (for a calibration screen). */
  calibrate(pad: GamepadLike, axis: 'steer' | 'throttle' | 'brake', end: 'min' | 'max'): void {
    const index = axis === 'steer' ? this.config.steerAxis : axis === 'throttle' ? this.config.throttleAxis : this.config.brakeAxis;
    this.config[axis][end] = pad.axes[index] ?? 0;
  }

  poll(pad: GamepadLike | null | undefined): RawControls | null {
    if (!pad || pad.connected === false) return null;
    const c = this.config;
    const steer01 = normalizeAxis(pad.axes[c.steerAxis] ?? 0, { ...c.steer, deadzone: 0 });
    // Wheel centre is 0.5; left (min) should be steer = +1.
    const steer = clamp((0.5 - steer01) * 2, -1, 1) + 0;
    const btn = (i: number) => pad.buttons[i]?.pressed === true;
    const up = btn(c.upshiftButton);
    const down = btn(c.downshiftButton);
    const cam = btn(c.cameraButton);
    const raw: RawControls = {
      throttle: normalizeAxis(pad.axes[c.throttleAxis] ?? c.throttle.min, c.throttle),
      brake: normalizeAxis(pad.axes[c.brakeAxis] ?? c.brake.min, c.brake),
      steer,
      shiftUp: up && !this.prev.up,
      shiftDown: down && !this.prev.down,
      cameraSwitch: cam && !this.prev.cam,
    };
    this.prev = { up, down, cam };
    return raw;
  }
}
