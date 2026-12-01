import { clamp } from '../core/math';
import type { GamepadLike, RawControls } from './types';

export interface GamepadConfig {
  /** Stick dead zone (0..1). */
  deadzone: number;
  /** Steering sensitivity multiplier. */
  sensitivity: number;
  /** Response curve exponent. 1 = linear, >1 = finer control near centre. */
  exponent: number;
  steerAxis: number;
  throttleButton: number;
  brakeButton: number;
  upshiftButton: number;
  downshiftButton: number;
  cameraButton: number;
}

/** Standard-mapping layout (Xbox/PlayStation style pads). */
export const DEFAULT_GAMEPAD_CONFIG: GamepadConfig = {
  deadzone: 0.08,
  sensitivity: 1,
  exponent: 1.4,
  steerAxis: 0,
  throttleButton: 7,
  brakeButton: 6,
  upshiftButton: 5,
  downshiftButton: 4,
  cameraButton: 3,
};

/** Analog gamepad: stick steering, analog triggers, edge-detected buttons. */
export class GamepadSource {
  private prev = { up: false, down: false, cam: false };
  constructor(public config: GamepadConfig = { ...DEFAULT_GAMEPAD_CONFIG }) {}

  poll(pad: GamepadLike | null | undefined): RawControls | null {
    if (!pad || pad.connected === false) return null;
    const c = this.config;
    const axis = pad.axes[c.steerAxis] ?? 0;
    const mag = Math.abs(axis);
    const rescaled = mag < c.deadzone ? 0 : (mag - c.deadzone) / (1 - c.deadzone);
    const shaped = Math.pow(rescaled, c.exponent) * c.sensitivity;
    // Gamepad axis: left is negative; our steering: left is positive.
    const steer = clamp(-Math.sign(axis) * shaped, -1, 1) + 0; // + 0 turns -0 into 0

    const btn = (i: number) => pad.buttons[i];
    const up = btn(c.upshiftButton)?.pressed === true;
    const down = btn(c.downshiftButton)?.pressed === true;
    const cam = btn(c.cameraButton)?.pressed === true;
    const raw: RawControls = {
      throttle: clamp(btn(c.throttleButton)?.value ?? 0, 0, 1),
      brake: clamp(btn(c.brakeButton)?.value ?? 0, 0, 1),
      steer,
      shiftUp: up && !this.prev.up,
      shiftDown: down && !this.prev.down,
      cameraSwitch: cam && !this.prev.cam,
    };
    this.prev = { up, down, cam };
    return raw;
  }
}
