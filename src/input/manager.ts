import { clamp } from '../core/math';
import { GamepadSource } from './gamepad';
import { KeyboardSource } from './keyboard';
import type { DriveInput, GamepadLike, RawControls } from './types';
import { WheelSource } from './wheel';

/**
 * Rates (units per second) at which a digital key moves an analog control.
 * This is input-device conditioning only (a keyboard cannot press "half"),
 * not a driving assist: it never reacts to what the car is doing.
 */
export interface KeyboardSmoothing {
  throttleRise: number;
  throttleFall: number;
  brakeRise: number;
  brakeFall: number;
  steerRise: number;
  steerFall: number;
}

export const DEFAULT_SMOOTHING: KeyboardSmoothing = {
  throttleRise: 5,
  throttleFall: 10,
  brakeRise: 4,
  brakeFall: 10,
  steerRise: 3.5,
  steerFall: 6,
};

export class InputManager {
  readonly keyboard = new KeyboardSource();
  readonly gamepad = new GamepadSource();
  readonly wheel = new WheelSource();
  smoothing: KeyboardSmoothing = { ...DEFAULT_SMOOTHING };
  /** Which gamepad index (if any) is treated as a steering wheel instead of a pad. */
  wheelIndex: number | null = null;

  private throttle = 0;
  private brake = 0;
  private steer = 0;

  /**
   * Call once per rendered frame. `pads` is e.g. navigator.getGamepads().
   * Analog devices override the keyboard when they are actively driving.
   */
  update(dt: number, pads: ReadonlyArray<GamepadLike | null> = []): DriveInput {
    const k = this.keyboard.poll();
    const s = this.smoothing;

    this.throttle = approach(this.throttle, k.throttle, s.throttleRise, s.throttleFall, dt);
    this.brake = approach(this.brake, k.brake, s.brakeRise, s.brakeFall, dt);
    // Steering: reversing direction moves faster than building lock from centre.
    const reversing = Math.sign(k.steer) !== 0 && Math.sign(k.steer) === -Math.sign(this.steer);
    const rise = reversing ? s.steerRise * 1.8 : s.steerRise;
    this.steer = approach(this.steer, k.steer, rise, s.steerFall, dt, true);

    let out: DriveInput = {
      throttle: this.throttle,
      brake: this.brake,
      steer: this.steer,
      shiftUp: k.shiftUp,
      shiftDown: k.shiftDown,
      cameraSwitch: k.cameraSwitch,
    };

    for (let i = 0; i < pads.length; i++) {
      const pad = pads[i];
      if (!pad) continue;
      const analog: RawControls | null = i === this.wheelIndex ? this.wheel.poll(pad) : this.gamepad.poll(pad);
      if (!analog) continue;
      const active = analog.throttle > 0.02 || analog.brake > 0.02 || Math.abs(analog.steer) > 0.02;
      out = {
        throttle: active ? Math.max(analog.throttle, 0) : out.throttle,
        brake: active ? analog.brake : out.brake,
        steer: Math.abs(analog.steer) > 0.02 ? analog.steer : out.steer,
        shiftUp: out.shiftUp || analog.shiftUp,
        shiftDown: out.shiftDown || analog.shiftDown,
        cameraSwitch: out.cameraSwitch || analog.cameraSwitch,
      };
      // Throttle/brake: take the larger so a pad trigger and a held key do not fight each other.
      out.throttle = Math.max(out.throttle, analog.throttle);
      out.brake = Math.max(out.brake, analog.brake);
    }
    return out;
  }
}

function approach(cur: number, target: number, rise: number, fall: number, dt: number, signed = false): number {
  // Moving away from zero uses `rise`; moving toward zero uses `fall`.
  const towardZero = signed ? Math.abs(target) < Math.abs(cur) : target < cur;
  const rate = (towardZero ? fall : rise) * dt;
  const next = cur + clamp(target - cur, -rate, rate);
  return signed ? clamp(next, -1, 1) : clamp(next, 0, 1);
}
