import { clamp, wrapAngle } from '../core/math';
import { mulberry32 } from '../core/random';
import type { Vehicle } from '../physics/vehicle';
import type { Track } from '../tracks/track';

export type SkillName = 'easy' | 'medium' | 'hard';

export interface BotSkill {
  /** Lateral acceleration (m/s^2) the bot is willing to corner at on fresh tyres at low speed. */
  cornering: number;
  /** Braking deceleration (m/s^2) the bot plans with. */
  braking: number;
  /** Extra cornering grip from downforce per (m/s)^2, as a fraction of `cornering`. */
  aero: number;
  /** Speed cap (m/s). */
  topSpeed: number;
  /** 0..1: how much slower than ideal the bot is on average due to imperfection. */
  sloppiness: number;
}

export const BOT_SKILLS: Record<SkillName, BotSkill> = {
  easy: { cornering: 17, braking: 20, aero: 0.00004, topSpeed: 80, sloppiness: 0.12 },
  medium: { cornering: 24, braking: 26, aero: 0.00006, topSpeed: 88, sloppiness: 0.06 },
  hard: { cornering: 27, braking: 30, aero: 0.00007, topSpeed: 95, sloppiness: 0.02 },
};

export interface Neighbour {
  /** Arc length position, lateral offset and ground speed of another car. */
  s: number;
  offset: number;
  speed: number;
  /** Heading difference is not needed: a car travelling backwards or spinning still counts as an obstacle. */
}

export type PitPhase = 'none' | 'entering' | 'servicing' | 'leaving';

export interface BotPlan {
  pitPhase: PitPhase;
  /** Arc length of the box this bot stops in. */
  boxS: number;
}

export interface BotOutput {
  throttle: number;
  brake: number;
  /** -1..1, positive = left. */
  steer: number;
}

/**
 * An AI driver that produces only pedals and steering, exactly like a human: it looks ahead along
 * the circuit, steers toward a lateral target (racing line, avoiding other cars, or the pit lane),
 * brakes for corner curvature using the *current* tyre condition, and never touches car state.
 */
/** Signed along-track distance from `a` to `b` (m), in [-L/2, L/2). */
function wrapGap(track: Track, a: number, b: number): number {
  let d = track.forwardDistance(a, b);
  if (d > track.length / 2) d -= track.length;
  return d;
}

export class BotDriver {
  private offsetTarget = 0;
  private readonly lineBias: number;
  private readonly pace: number;
  private noise = 0;
  private noiseT = 0;
  private readonly rnd: () => number;
  private stuckTime = 0;
  /** Set when the bot has been stuck or wrecked-off-track for a while and wants to be placed back on the track. */
  needsRecovery = false;

  constructor(
    private readonly track: Track,
    readonly skill: BotSkill,
    seed: number,
  ) {
    this.rnd = mulberry32(seed * 7919 + 13);
    this.lineBias = (this.rnd() - 0.5) * 3.2;
    // Each bot has a fixed small pace spread so a field does not move as one block.
    this.pace = 1 - skill.sloppiness * (0.4 + this.rnd());
  }

  /** Multiplier on pace (<1 = more cautious), e.g. during the first seconds of a race when the pack is bunched. */
  caution = 1;

  update(v: Vehicle, others: ReadonlyArray<Neighbour>, plan: BotPlan, dt: number): BotOutput {
    const track = this.track;
    const q = track.query(v.x, v.y, v.trackHint);
    const speed = v.speed;

    // ---- slow random fluctuation (easy bots wobble more) ----
    this.noiseT -= dt;
    if (this.noiseT <= 0) {
      this.noiseT = 1.5 + this.rnd() * 2;
      this.noise = (this.rnd() - 0.5) * 2 * this.skill.sloppiness;
    }

    // ---- lateral target ----
    let desired = this.lineBias;
    const pit = track.pit;
    const inPitZone = track.inPitZone(q.s);
    const intoZone = track.forwardDistance(pit.startS, q.s); // distance since the zone started (large if before it)
    if (plan.pitPhase === 'entering' || plan.pitPhase === 'servicing' || (plan.pitPhase === 'leaving' && inPitZone)) {
      // Ramp from the racing line to the work lane over the first 40 m of the zone; ramp back out at the end.
      const ramp = (a: number) => clamp(a / 40, 0, 1);
      if (plan.pitPhase === 'leaving') {
        const toEnd = pit.length - intoZone;
        desired = pit.boxOffset * ramp(toEnd - 10) + this.lineBias * (1 - ramp(toEnd - 10));
      } else if (inPitZone) {
        const r = ramp(intoZone);
        desired = this.lineBias * (1 - r) + pit.boxOffset * r;
      }
    } else {
      // Overtake slower or stopped cars ahead on the same line, and never steer into a car alongside.
      const len = v.params.bodyLength;
      const lim = track.halfWidth - 1.3;
      const occupied = (off: number, s0: number): boolean =>
        others.some((c) => Math.abs(c.offset - off) < 2.4 && Math.abs(wrapGap(track, s0, c.s)) < len + 4);
      for (const o of others) {
        const gap = track.forwardDistance(q.s, o.s) - len;
        const closing = speed - o.speed;
        if (gap > -1 && gap < 32 && Math.abs(o.offset - q.offset) < 2.6 && (closing > 2 || o.speed < 8)) {
          const options = [o.offset + 3.4, o.offset - 3.4].filter((c) => Math.abs(c) <= lim && !occupied(c, q.s + gap));
          if (options.length) {
            options.sort((a, b) => Math.abs(a) - Math.abs(b));
            desired = options[0];
          }
          break;
        }
      }
      for (const o of others) {
        const along = wrapGap(track, q.s, o.s);
        if (Math.abs(along) < len + 1.5 && Math.abs(o.offset - desired) < 2.6) {
          const side = q.offset >= o.offset ? 1 : -1; // stay on the side we are already on
          desired = clamp(o.offset + side * 2.9, -lim, lim);
        }
      }
    }
    this.offsetTarget += (desired - this.offsetTarget) * Math.min(1, dt * 2.2);

    // ---- steering: look-ahead point on the (offset) racing line ----
    const look = 10 + speed * 0.42;
    const tp = track.pointAt(q.s + look, this.offsetTarget);
    const desiredHeading = Math.atan2(tp.y - v.y, tp.x - v.x);
    const err = wrapAngle(desiredHeading - v.heading);
    const steer = (0.6 * err - 0.1 * v.yawRate) / Math.max(0.02, v.steeringLimit(Math.abs(v.vx)));

    // ---- speed target from upcoming curvature and the tyres' present condition ----
    const cond = (v.conditionGrip(0) + v.conditionGrip(1) + v.conditionGrip(2) + v.conditionGrip(3)) / 4;
    const aBase = this.skill.cornering * cond * v.gripScale * this.pace * (1 + this.noise) * this.caution * this.caution;
    const cornerSpeed = (k: number): number => {
      const kk = Math.max(Math.abs(k), 1e-4);
      const denom = kk - aBase * this.skill.aero * v.downforceScale;
      return denom <= 1e-6 ? this.skill.topSpeed : Math.min(this.skill.topSpeed, Math.sqrt(aBase / denom));
    };
    let target = this.skill.topSpeed;
    const decel = this.skill.braking * cond * v.gripScale * 0.9 * this.caution;
    for (let d = 0; d < 200; d += 8) {
      const kq = track.curvatureAt(q.s + d);
      target = Math.min(target, Math.sqrt(cornerSpeed(kq) ** 2 + 2 * decel * d));
    }

    // Pit lane: speed limit inside the zone and a braking curve to the zone entrance / the box.
    if (plan.pitPhase === 'entering') {
      const toZone = track.forwardDistance(q.s, pit.startS);
      if (!inPitZone) target = Math.min(target, Math.sqrt(pit.speedLimit ** 2 + 2 * decel * 0.8 * toZone));
      else {
        target = Math.min(target, pit.speedLimit * 0.92);
        const toBox = track.forwardDistance(q.s, plan.boxS);
        if (toBox < 150) target = Math.min(target, Math.sqrt(2 * decel * 0.5 * Math.max(0, toBox - 0.6)) + 0.4);
      }
    } else if (plan.pitPhase === 'servicing') {
      target = 0;
    } else if (plan.pitPhase === 'leaving' && inPitZone) {
      target = Math.min(target, pit.speedLimit * 0.92);
    }

    // Off the asphalt: crawl back.
    const offAsphalt = Math.abs(q.offset) > track.halfWidth + track.def.curbWidth && !track.onPitLane(q.s, q.offset);
    if (offAsphalt) target = Math.min(target, 22);

    // Do not run into the back of a car in front.
    for (const o of others) {
      const gap = track.forwardDistance(q.s, o.s) - v.params.bodyLength;
      const lateral = Math.min(Math.abs(o.offset - this.offsetTarget), Math.abs(o.offset - q.offset));
      if (gap > -1 && gap < 70 && lateral < 2.3) {
        // Closing speed we can still shed before touching: sqrt(2 a gap).
        target = Math.min(target, o.speed + Math.sqrt(2 * decel * 0.55 * Math.max(0, gap - 1.5)) + 0.5);
      }
    }

    // ---- pedals ----
    let throttle = 0;
    let brake = 0;
    if (speed < target) {
      const lat = Math.abs(v.gLat);
      const cap = speed < 60 ? clamp(1 - (lat - 0.5) / 1.8, 0.15, 1) : 1;
      throttle = Math.min(cap, clamp((target - speed) / 4, 0, 1));
    } else if (speed > target + 0.5) {
      brake = clamp((speed - target) / 7, 0, 0.85);
    }
    if (plan.pitPhase === 'servicing') {
      throttle = 0;
      brake = 1;
    }

    // ---- stuck detection ----
    if (speed < 1.5 && plan.pitPhase !== 'servicing' && target > 5) this.stuckTime += dt;
    else this.stuckTime = 0;
    if (this.stuckTime > 3.5) {
      this.needsRecovery = true;
      this.stuckTime = 0;
    }

    return { throttle, brake, steer: clamp(steer, -1, 1) };
  }
}
