import { Vehicle, type VehicleControls } from '../src/physics/vehicle';
import { FORMULA_CAR } from '../src/vehicles/formulaCar';

export const DT = 1 / 120;

export const controls = (c: Partial<VehicleControls> = {}): VehicleControls => ({
  throttle: 0,
  brake: 0,
  steer: 0,
  shiftUp: false,
  shiftDown: false,
  ...c,
});

export function newCar(speed = 0): Vehicle {
  const v = new Vehicle(FORMULA_CAR);
  v.reset(0, 0, 0, speed);
  return v;
}

/** Run `seconds` of simulation; `fn(t)` returns the controls for time t. Calls `probe` after each step. */
export function run(
  v: Vehicle,
  seconds: number,
  fn: (t: number) => VehicleControls,
  probe?: (t: number) => void,
): void {
  const steps = Math.round(seconds / DT);
  for (let i = 0; i < steps; i++) {
    const t = i * DT;
    v.step(fn(t), DT);
    probe?.(t);
  }
}
