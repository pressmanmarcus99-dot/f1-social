export interface WalkInput {
  /** -1..1 (back..forward), strafe -1..1 (left..right), turn -1..1 (turn left..right) in radians-per-second units of TURN_RATE. */
  forward: number;
  strafe: number;
  turn: number;
  run?: boolean;
}

export const WALK_SPEED = 2.4;
export const RUN_SPEED = 4.2;
export const TURN_RATE = 2.2;

/** A person on foot: position and facing in a flat (x, y) world, with sliding collision against a caller-provided test. */
export class Walker {
  /** Smoothed height of the floor under the walker (for stairs), set by the caller. */
  z = 0;
  /** Distance walked, for the bobbing animation. */
  stride = 0;
  moving = false;

  constructor(
    public x = 0,
    public y = 0,
    public yaw = 0,
  ) {}

  /** `blocked(x, y)` says whether a person cannot stand at that point. */
  step(dt: number, inp: WalkInput, blocked: (x: number, y: number) => boolean): void {
    this.yaw += inp.turn * TURN_RATE * dt;
    const f = Math.max(-1, Math.min(1, inp.forward));
    const s = Math.max(-1, Math.min(1, inp.strafe));
    const len = Math.hypot(f, s);
    this.moving = len > 0.01;
    if (!this.moving) return;
    const speed = (inp.run ? RUN_SPEED : WALK_SPEED) * (len > 1 ? 1 / len : 1);
    // Forward is along yaw; strafe +1 is to the right of the facing direction.
    const dx = (Math.cos(this.yaw) * f + Math.sin(this.yaw) * s) * speed * dt;
    const dy = (Math.sin(this.yaw) * f - Math.cos(this.yaw) * s) * speed * dt;
    const nx = this.x + dx;
    const ny = this.y + dy;
    let moved = 0;
    if (!blocked(nx, this.y)) {
      this.x = nx;
      moved += Math.abs(dx);
    }
    if (!blocked(this.x, ny)) {
      this.y = ny;
      moved += Math.abs(dy);
    }
    this.stride += moved;
  }
}
