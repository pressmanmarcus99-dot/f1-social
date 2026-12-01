/** Unfiltered control values from one input device. Steering: +1 = full left. */
export interface RawControls {
  throttle: number;
  brake: number;
  steer: number;
  shiftUp: boolean;
  shiftDown: boolean;
  cameraSwitch: boolean;
}

/** Controls handed to the simulation after device smoothing. */
export interface DriveInput {
  throttle: number;
  brake: number;
  steer: number;
  shiftUp: boolean;
  shiftDown: boolean;
  cameraSwitch: boolean;
}

/** Structural subset of the browser Gamepad interface, so the code can be tested and used outside a browser. */
export interface GamepadLike {
  readonly axes: ReadonlyArray<number>;
  readonly buttons: ReadonlyArray<{ readonly pressed: boolean; readonly value: number }>;
  readonly connected?: boolean;
}

export const NEUTRAL: RawControls = {
  throttle: 0,
  brake: 0,
  steer: 0,
  shiftUp: false,
  shiftDown: false,
  cameraSwitch: false,
};
