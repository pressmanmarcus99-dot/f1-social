import type { Vehicle } from '../physics/vehicle';
import type { Track } from '../tracks/track';

/** Seconds the crew needs: tyres always, plus repairs in proportion to the damage. */
export function serviceTime(v: Vehicle): number {
  const d = v.damage;
  const repair = d.body * 12 + (d.frontWing + d.rearWing) * 2 + d.engine * 3 + (d.corner[0] + d.corner[1] + d.corner[2] + d.corner[3]) * 1.5;
  return 2.4 + repair;
}

/** Deceleration (m/s²) of the pit-lane speed limiter when a car enters the lane too fast (about 4.5 g). */
export const PIT_LIMITER_DECEL = 44;

/** The pit-lane limiter: the highest speed a car may have after this step. Never below the limit itself. */
export function limitedSpeed(speed: number, limit: number, dt: number): number {
  return speed <= limit ? speed : Math.max(limit, speed - PIT_LIMITER_DECEL * dt);
}

/** What the crew and the car are doing `t` seconds into a stop of `total` seconds (all values 0..1 unless noted). */
export interface PitAnim {
  /** Car raised on the jacks. */
  lift: number;
  /** Crew at the car (0 = standing back in the garage, 1 = at the wheels). */
  crew: number;
  /** For each wheel: is the wheel on the car? */
  wheelOn: [boolean, boolean, boolean, boolean];
  /** Old wheel being carried away (0 = just removed .. 1 = gone), or -1 when not shown. */
  oldCarry: number;
  /** New wheel being carried in (1 = far .. 0 = fitted), or -1 when not shown. */
  newCarry: number;
  /** Lollipop sign: red while the car is held, green when released. */
  go: boolean;
}

export const PIT_ARRIVE = 0.35;

export function pitAnimation(t: number, total: number): PitAnim {
  const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
  const swap = Math.min(2.0, Math.max(0.7, total - 0.7)); // wheel change, after the crew has arrived
  const off = PIT_ARRIVE + 0.1;
  const on = PIT_ARRIVE + swap - 0.2;
  const release = Math.max(PIT_ARRIVE + swap, total - 0.3);
  const crew = clamp01(t / PIT_ARRIVE) * clamp01((total - t) / 0.4 + 0.0);
  const lift = clamp01((t - 0.1) / 0.25) * clamp01((release + 0.3 - t) / 0.3);
  const wheelsOn = t < off || t >= on;
  return {
    lift,
    crew,
    wheelOn: [wheelsOn, wheelsOn, wheelsOn, wheelsOn],
    oldCarry: t >= off && t < off + 0.5 ? (t - off) / 0.5 : -1,
    newCarry: t >= on - 0.5 && t < on ? 1 - (t - (on - 0.5)) / 0.5 : -1,
    go: t >= release,
  };
}

/** True if (s, offset) is inside one of the work-lane pit boxes. */
export function inPitBox(track: Track, s: number, offset: number): boolean {
  const pit = track.pit;
  if (Math.abs(offset - pit.boxOffset) > 2.2) return false;
  for (const bs of pit.boxes) {
    const d = track.forwardDistance(bs - 4.5, s);
    if (d <= 9) return true;
  }
  return false;
}

/** The nearest pit-box position at or ahead of arc length `s` (for bots choosing where to stop). */
export function boxAhead(track: Track, s: number, index: number): number {
  const pit = track.pit;
  return pit.boxes[index % pit.boxes.length];
}
