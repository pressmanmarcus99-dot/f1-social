import { BotDriver, BOT_SKILLS, type BotPlan, type Neighbour } from '../ai/botDriver';
import { clamp, wrapAngle } from '../core/math';
import { resolveCarCollision } from '../physics/carCollision';
import { resolveTrackWalls } from '../physics/collision';
import { applyImpact } from '../physics/damage';
import { surfaceForVehicle } from '../physics/surface';
import { Vehicle, type VehicleSnapshot } from '../physics/vehicle';
import type { Track } from '../tracks/track';
import { FORMULA_CAR } from '../vehicles/formulaCar';
import { BOT_LIVERIES, PLAYER_LIVERY, type Livery } from '../world/carModel';
import { applyMods, type RaceConfig, type SessionRules } from './config';
import type { CarNetState } from '../net/protocol';
import { inPitBox, limitedSpeed, serviceTime } from './pit';

export interface RenderState extends VehicleSnapshot {
  z: number;
}

export interface PlayerInput {
  throttle: number;
  brake: number;
  steer: number;
  shiftUp: boolean;
  shiftDown: boolean;
  boost: boolean;
}

/** Multiplayer setup: every player has a fixed index (= grid slot) and a name; `localIndex` is this client's car. */
export interface NetSetup {
  localIndex: number;
  names: string[];
  /** Bots on top of the players. They are simulated by the host's client and appear as puppets on the others. */
  bots?: number;
  /** True on the one client that simulates the bots. */
  isHost?: boolean;
  /** Player index of the host (whose client simulates the bots). */
  hostIndex?: number;
}

const PIT_CODES = ['none', 'entering', 'servicing', 'leaving'] as const;

/** Latest state received for a remote car, extrapolated between messages. */
interface PuppetTarget extends CarNetState {
  age: number;
}

export type RaceState = 'countdown' | 'practice' | 'racing' | 'finished';

const BOT_NAMES = ['Rossi', 'Keller', 'Tanaka', 'Duval', 'Novak', 'Silva', 'Haddad', 'Berg', 'Moreau', 'Okafor', 'Lindqvist'];
export const COUNTDOWN_SECONDS = 4;

export class Racer {
  readonly vehicle = new Vehicle(FORMULA_CAR);
  bot: BotDriver | null = null;
  prev!: RenderState;
  curr!: RenderState;
  // Progress.
  s = 0;
  offset = 0;
  dist = 0;
  lastS = 0;
  lapsDone = 0;
  lapStart = 0;
  lastLap = 0;
  bestLap = 0;
  finished = false;
  finishTime = 0;
  retired = false;
  // Pit stop.
  plan: BotPlan = { pitPhase: 'none', boxS: 0 };
  pitTimer = 0;
  pitTotal = 0;
  pitStops = 0;
  /** True after a stop until the car has left the box (so it is not serviced twice in a row). */
  pitLatch = false;
  /** The pit-lane speed limiter is holding this car back (for the HUD). */
  limiter = false;
  // Nitro (player only).
  boost = 1;
  controls = { throttle: 0, brake: 0, steer: 0 };
  basePower = 1;
  /** Lap-time record of the latest completed lap (for HUD flashes). */
  lapFlash = 0;
  /** Multiplayer: a car driven by another player's client. Its pose is dead-reckoned from network messages. */
  remote = false;
  puppet: PuppetTarget | null = null;

  constructor(
    readonly id: number,
    readonly name: string,
    readonly isPlayer: boolean,
    readonly livery: Livery,
    readonly gridIndex: number,
  ) {}

  get speed(): number {
    return this.vehicle.speed;
  }
  get wearAvg(): number {
    const w = this.vehicle.tireWear;
    return (w[0] + w[1] + w[2] + w[3]) / 4;
  }
}

export interface RaceEvents {
  onImpact?: (r: Racer, speed: number, kind: 'wall' | 'car') => void;
  onLap?: (r: Racer, lapTime: number) => void;
  onPit?: (r: Racer, what: 'start' | 'done') => void;
  onFinish?: (r: Racer, place: number) => void;
}

/** The simulation of one session: all cars, AI, collisions, laps, pit stops and the race state machine. No rendering. */
export class Race {
  readonly racers: Racer[] = [];
  readonly player: Racer;
  readonly rules: SessionRules;
  state: RaceState;
  countdown = COUNTDOWN_SECONDS;
  raceTime = 0;
  finishCount = 0;
  events: RaceEvents = {};
  impacts = 0;
  lastImpactSpeed = 0;
  /** Multiplayer: the race is frozen (cars on the grid) until every client has confirmed the same settings. */
  waiting = false;

  constructor(
    readonly track: Track,
    readonly config: RaceConfig,
    readonly net?: NetSetup,
  ) {
    const bots = net ? 0 : Math.min(11, Math.max(0, Math.round(config.bots)));
    const nPlayers = net ? net.names.length : 1;
    const total = net ? nPlayers + Math.min(6, Math.max(0, net.bots ?? 0)) : bots + 1;
    const playerGrid = net ? net.localIndex : Math.min(bots, 4);
    this.waiting = !!net;
    let rules: SessionRules | null = null;
    let botNo = 0;
    for (let k = 0; k < total; k++) {
      const isPlayer = k === playerGrid;
      const isBot = !isPlayer && (!net || k >= nPlayers);
      const name = net && k < nPlayers ? net.names[k] : net ? BOT_NAMES[botNo % BOT_NAMES.length] : isPlayer ? (BOT_NAMES.includes(config.name) ? `${config.name} (you)` : config.name) : BOT_NAMES[botNo % BOT_NAMES.length];
      const livery = isPlayer ? PLAYER_LIVERY : BOT_LIVERIES[(net ? (isBot ? botNo + nPlayers : k) : botNo) % BOT_LIVERIES.length];
      const r = new Racer(k, name, isPlayer, livery, k);
      if (net && !isPlayer && !(isBot && net.isHost)) r.remote = true;
      if (isBot && (!net || net.isHost)) {
        r.bot = new BotDriver(track, BOT_SKILLS[config.difficulty], 100 + botNo);
        r.vehicle.allowReverse = false;
      }
      if (isBot) botNo++;
      const m = applyMods(r.vehicle, config);
      if (!rules) rules = m;
      r.basePower = r.vehicle.powerScale;
      r.plan.boxS = track.pit.boxes[k % track.pit.boxes.length];
      this.racers.push(r);
      this.placeOnGrid(r);
    }
    this.rules = rules!;
    this.player = this.racers[playerGrid];
    this.state = config.laps > 0 ? 'countdown' : 'practice';
    if (this.state === 'practice') this.countdown = 0;
  }

  /** Put a racer on its grid slot (two columns, 8 m rows behind the line), at rest. */
  placeOnGrid(r: Racer): void {
    const row = Math.floor(r.gridIndex / 2);
    const s = this.track.length - 12 - 8 * row;
    const p = this.track.pointAt(s, r.gridIndex % 2 === 0 ? -3 : 3);
    r.vehicle.reset(p.x, p.y, p.heading, 0);
    r.dist = -(12 + 8 * row);
    r.s = s;
    r.lastS = s;
    r.lapsDone = 0;
    r.lapStart = 0;
    r.finished = false;
    r.retired = false;
    r.plan.pitPhase = 'none';
    this.snapshot(r);
    r.prev = r.curr;
  }

  /** Put a racer back on the centreline at its current position along the lap, at rest. */
  recover(r: Racer): void {
    const q = this.track.query(r.vehicle.x, r.vehicle.y, r.vehicle.trackHint);
    const p = this.track.pointAt(q.s, 0);
    r.vehicle.reset(p.x, p.y, p.heading, 0);
    this.snapshot(r);
    r.prev = r.curr;
  }

  private snapshot(r: Racer): void {
    const v = r.vehicle;
    const q = this.track.query(v.x, v.y, v.trackHint);
    r.curr = { ...v.snapshot(), z: q.height };
  }

  /** Cars ordered by race position. */
  standings(): Racer[] {
    return [...this.racers].sort((a, b) => {
      if (a.finished !== b.finished) return a.finished ? -1 : 1;
      if (a.finished && b.finished) return a.finishTime - b.finishTime;
      if (a.retired !== b.retired) return a.retired ? 1 : -1;
      return b.dist - a.dist;
    });
  }

  /** True once every car has finished or retired. */
  get allDone(): boolean {
    return this.racers.every((r) => r.finished || r.retired);
  }

  positionOf(r: Racer): number {
    return this.standings().indexOf(r) + 1;
  }

  /** Approximate time gap (s) from `r` to the car ahead, from the distance between them and r's speed. */
  gapAhead(r: Racer, ahead: Racer): number {
    return Math.max(0, (ahead.dist - r.dist) / Math.max(25, r.speed));
  }

  // ------------------------------------------------------------------ multiplayer
  /** The local car's state for the other players. */
  netState(): CarNetState {
    return this.netStateOf(this.player);
  }

  /** State of any locally simulated car (the player, or on the host a bot). */
  netStateOf(r: Racer): CarNetState {
    const v = r.vehicle;
    return {
      ret: r.retired ? 1 : 0,
      x: v.x,
      y: v.y,
      h: v.heading,
      vx: v.vx,
      vy: v.vy,
      yr: v.yawRate,
      st: v.steerAngle,
      pi: v.pitch,
      ro: v.roll,
      d: v.damage.body,
      dist: r.dist,
      laps: r.lapsDone,
      fin: r.finished ? r.finishTime : -1,
      best: r.bestLap,
      last: r.lastLap,
      pit: Math.max(0, PIT_CODES.indexOf(r.plan.pitPhase as (typeof PIT_CODES)[number])),
      stops: r.pitStops,
    };
  }

  /** Receive another player's car state. Ignored for unknown indices and for the local car. */
  applyNetState(index: number, m: CarNetState): void {
    const r = this.racers[index];
    if (!r || !r.remote || r.retired) return;
    if (![m.x, m.y, m.h, m.vx, m.vy, m.yr, m.dist].every(Number.isFinite)) return;
    const first = !r.puppet;
    r.puppet = { ...m, age: 0 };
    if (first) {
      r.vehicle.reset(m.x, m.y, m.h, 0);
      this.snapshot(r);
      r.prev = r.curr;
    }
    r.dist = m.dist;
    r.lapsDone = m.laps;
    r.bestLap = m.best;
    r.lastLap = m.last;
    r.pitStops = m.stops;
    r.plan.pitPhase = PIT_CODES[clamp(Math.round(m.pit), 0, 3)];
    r.vehicle.damage.body = clamp(m.d, 0, 1);
    if (m.ret) r.retired = true; // a bot the host retired (wrecked)
    if (m.fin >= 0 && !r.finished) {
      r.finished = true;
      r.finishTime = m.fin;
      this.finishCount++;
      this.events.onFinish?.(r, this.finishCount);
    }
  }

  /** A player left (or went back to the lobby): their car stops counting and stays where it is. */
  peerLeft(index: number): void {
    const r = this.racers[index];
    if (!r || !r.remote) return;
    if (!r.finished) r.retired = true;
    r.vehicle.vx = 0;
    r.vehicle.vy = 0;
    // The bots were simulated by that player's client: without it they stop.
    if (this.net && index === this.net.hostIndex) for (const o of this.racers) if (o.remote && o.gridIndex >= this.net.names.length && !o.finished) o.retired = true;
  }

  /** Move a remote car towards its latest reported pose, extrapolating with its reported velocity. */
  private stepRemote(r: Racer, dt: number): void {
    const v = r.vehicle;
    const t = r.puppet;
    if (!t || r.retired) {
      if (r.retired) {
        v.vx = 0;
        v.vy = 0;
        v.yawRate = 0;
      }
      return;
    }
    t.age = Math.min(t.age + dt, 0.3);
    const c = Math.cos(t.h);
    const s = Math.sin(t.h);
    const px = t.x + (t.vx * c - t.vy * s) * t.age;
    const py = t.y + (t.vx * s + t.vy * c) * t.age;
    const ph = t.h + t.yr * t.age;
    if (Math.hypot(px - v.x, py - v.y) > 15) {
      v.x = px;
      v.y = py;
      v.heading = ph;
    } else {
      // Dead-reckon with the reported velocity (no lag on a moving target), then ease out the remaining error.
      v.x += (t.vx * c - t.vy * s) * dt;
      v.y += (t.vx * s + t.vy * c) * dt;
      v.heading += t.yr * dt;
      const k = 1 - Math.exp(-dt * 14);
      v.x += (px - v.x) * k;
      v.y += (py - v.y) * k;
      v.heading += wrapAngle(ph - v.heading) * k;
    }
    v.vx = t.vx;
    v.vy = t.vy;
    v.yawRate = t.yr;
    v.steerAngle = t.st;
    v.pitch = t.pi;
    v.roll = t.ro;
    const w = t.vx / v.params.wheelRadius;
    for (let i = 0; i < 4; i++) v.wheelAngle[i] += w * dt;
    const q = this.track.query(v.x, v.y, v.trackHint);
    r.s = q.s;
    r.offset = q.offset;
  }

  step(dt: number, input: PlayerInput): void {
    if (this.waiting) return;
    const locked = this.state === 'countdown';
    if (locked) {
      this.countdown -= dt;
      if (this.countdown <= 0) {
        this.state = 'racing';
        this.raceTime = 0;
      }
    }
    for (const r of this.racers) r.prev = r.curr;
    for (const r of this.racers) {
      if (r.remote) this.stepRemote(r, dt);
      else this.stepRacer(r, dt, input, locked);
    }
    if (this.rules.collisions) {
      for (let i = 0; i < this.racers.length; i++) {
        for (let j = i + 1; j < this.racers.length; j++) {
          const a = this.racers[i];
          const b = this.racers[j];
          if (a.remote && b.remote) continue; // those two players resolve their own contact
          // A remote car is a puppet: it takes part in the contact so the local car gets the right impulse,
          // but is put back afterwards (its owner's client applies the same contact to the real car).
          const pup = a.remote ? a : b.remote ? b : null;
          const keep = pup ? { x: pup.vehicle.x, y: pup.vehicle.y, h: pup.vehicle.heading, vx: pup.vehicle.vx, vy: pup.vehicle.vy, yr: pup.vehicle.yawRate } : null;
          const imp = resolveCarCollision(a.vehicle, b.vehicle);
          if (pup && keep) {
            const pv = pup.vehicle;
            pv.x = keep.x;
            pv.y = keep.y;
            pv.heading = keep.h;
            pv.vx = keep.vx;
            pv.vy = keep.vy;
            pv.yawRate = keep.yr;
          }
          if (imp && imp.impactSpeed > 1) {
            if (!a.remote) applyImpact(a.vehicle.damage, imp.impactSpeed, imp.impactAngle, imp.cornerA, this.rules.damageScale);
            if (!b.remote) applyImpact(b.vehicle.damage, imp.impactSpeed, imp.impactAngle, imp.cornerB, this.rules.damageScale);
            if (a.isPlayer || b.isPlayer) {
              this.impacts++;
              this.lastImpactSpeed = imp.impactSpeed;
            }
            this.events.onImpact?.(a.isPlayer ? a : b, imp.impactSpeed, 'car');
          }
        }
      }
    }
    for (const r of this.racers) this.snapshot(r);
    if (this.state === 'racing' || this.state === 'finished') this.raceTime += dt;
    else if (this.state === 'practice') this.raceTime += dt;
  }

  private neighbours(r: Racer): Neighbour[] {
    const out: Neighbour[] = [];
    for (const o of this.racers) {
      if (o === r) continue;
      out.push({ s: o.s, offset: o.offset, speed: o.speed });
    }
    return out;
  }

  private stepRacer(r: Racer, dt: number, input: PlayerInput, locked: boolean): void {
    const v = r.vehicle;
    const track = this.track;
    const q0 = track.query(v.x, v.y, v.trackHint);
    r.s = q0.s;
    r.offset = q0.offset;

    this.updatePit(r, dt);

    let throttle = 0;
    let brake = 0;
    let steer = 0;
    let shiftUp = false;
    let shiftDown = false;
    v.hold = locked || r.plan.pitPhase === 'servicing' || r.retired;
    if (locked) {
      brake = 1;
    } else if (r.isPlayer && r.finished) {
      // After taking the flag an autopilot cruises the player's car round so the race can be watched.
      r.bot ??= new BotDriver(track, BOT_SKILLS.medium, 777);
      r.vehicle.allowReverse = false;
      const out = r.bot.update(v, this.neighbours(r), { pitPhase: 'none', boxS: 0 }, dt);
      throttle = out.throttle * 0.5;
      brake = v.speed > 45 ? Math.max(out.brake, 0.3) : out.brake;
      steer = out.steer;
    } else if (r.isPlayer) {
      ({ throttle, brake, steer, shiftUp, shiftDown } = input);
    } else if (r.retired || r.finished) {
      // Retired cars stop; cars that have taken the flag cruise round slowly.
      if (r.retired) brake = 1;
      else {
        const out = r.bot!.update(v, this.neighbours(r), { pitPhase: 'none', boxS: 0 }, dt);
        ({ throttle, brake, steer } = out);
        throttle *= 0.5;
        if (v.speed > 45) brake = Math.max(brake, 0.3);
      }
    } else {
      const bot = r.bot!;
      // The bunched-up pack is careful through the first corners.
      bot.caution = this.state === 'racing' ? 0.82 + 0.18 * clamp(this.raceTime / 35, 0, 1) : 0.82;
      const out = bot.update(v, this.neighbours(r), r.plan, dt);
      ({ throttle, brake, steer } = out);
      if (bot.needsRecovery) {
        bot.needsRecovery = false;
        this.recover(r);
      }
    }
    if (r.plan.pitPhase === 'servicing') {
      throttle = 0;
      brake = 1;
    }
    r.controls = { throttle, brake, steer };

    // Nitro (player only, when the mod is on).
    if (r.isPlayer && this.rules.nitro && input.boost && r.boost > 0.01 && !v.wrecked && !locked) {
      v.powerScale = r.basePower * 1.8;
      r.boost = Math.max(0, r.boost - dt / 6);
    } else {
      v.powerScale = r.basePower;
      r.boost = Math.min(1, r.boost + dt / 20);
    }

    // Pit-lane speed limit: strictly enforced for every car. Throttle is cut above the limit and the speed is
    // capped after the physics step (a car arriving too fast is slowed at about 4.5 g, never allowed to keep speed).
    const limit = track.pit.speedLimit;
    r.limiter = track.onPitLane(r.s, r.offset) && !r.retired;
    if (r.limiter && v.speed > limit * 0.97) {
      throttle = 0;
      brake = Math.max(brake, clamp((v.speed - limit * 0.97) / 4, 0.2, 1));
    }

    v.step({ throttle, brake, steer, shiftUp, shiftDown }, dt, surfaceForVehicle(v, track));

    if (r.limiter) {
      const sp = Math.hypot(v.vx, v.vy);
      const cap = limitedSpeed(sp, limit, dt);
      if (sp > cap && sp > 0) {
        v.vx *= cap / sp;
        v.vy *= cap / sp;
      }
    }

    const imp = resolveTrackWalls(v, track);
    if (imp && imp.impactSpeed > 1) {
      applyImpact(v.damage, imp.impactSpeed, imp.impactAngle, imp.corner, this.rules.damageScale);
      if (r.isPlayer) {
        this.impacts++;
        this.lastImpactSpeed = imp.impactSpeed;
      }
      this.events.onImpact?.(r, imp.impactSpeed, 'wall');
    }
    if (![v.x, v.y, v.vx, v.vy, v.yawRate, v.heading].every(Number.isFinite)) {
      console.error('Vehicle state became non-finite; recovering car.');
      v.reset(track.pointAt(r.lastS, 0).x, track.pointAt(r.lastS, 0).y, track.pointAt(r.lastS, 0).heading, 0);
    }
    if (v.wrecked && !r.isPlayer) r.retired = true;

    // ---- progress and laps ----
    const q = track.query(v.x, v.y, v.trackHint);
    let d = q.s - r.lastS;
    if (d > track.length / 2) d -= track.length;
    if (d < -track.length / 2) d += track.length;
    r.dist += d;
    r.lastS = q.s;
    const laps = Math.floor(Math.max(0, r.dist) / track.length);
    if (laps > r.lapsDone && !locked) {
      r.lapsDone = laps;
      const lapTime = this.raceTime - r.lapStart;
      r.lastLap = lapTime;
      if (r.bestLap === 0 || lapTime < r.bestLap) r.bestLap = lapTime;
      r.lapStart = this.raceTime;
      this.events.onLap?.(r, lapTime);
      if (this.config.laps > 0 && r.lapsDone >= this.config.laps && !r.finished) {
        r.finished = true;
        r.finishTime = this.raceTime;
        this.finishCount++;
        this.events.onFinish?.(r, this.finishCount);
        if (r.isPlayer) this.state = 'finished';
      }
    }
  }

  /** Pit-stop state machine, shared by the player (stops anywhere in a box) and the bots (plan ahead). */
  private updatePit(r: Racer, dt: number): void {
    const v = r.vehicle;
    const track = this.track;
    const plan = r.plan;
    const inBox = inPitBox(track, r.s, r.offset);

    if (!r.isPlayer && !r.retired && !r.finished) {
      const remaining = this.config.laps > 0 ? this.config.laps - r.lapsDone : 99;
      if (plan.pitPhase === 'none' && this.state !== 'countdown') {
        const needs = r.wearAvg > 0.55 || v.durability < 0.5 || (v.damage.frontWing > 0.6 && remaining > 1);
        const toZone = track.forwardDistance(r.s, track.pit.startS);
        if (needs && remaining >= 2 && toZone < 320 && !track.inPitZone(r.s)) plan.pitPhase = 'entering';
      }
      if (plan.pitPhase === 'entering' && inBox && v.speed < 2.5 && Math.abs(track.forwardDistance(r.s, plan.boxS) - 4.5) < 5) {
        this.beginService(r);
      }
      // Missed the box (e.g. shunted off the lane): give up and rejoin.
      if (plan.pitPhase === 'entering' && !track.inPitZone(r.s) && track.forwardDistance(track.pit.startS + track.pit.length, r.s) < 200) {
        plan.pitPhase = 'none';
      }
    }
    if (!inBox || v.speed > 4) r.pitLatch = false;
    if (r.isPlayer && plan.pitPhase === 'none' && inBox && v.speed < 2.5 && !v.wrecked && !r.pitLatch) {
      this.beginService(r);
    }
    if (plan.pitPhase === 'servicing') {
      if (r.isPlayer && v.speed > 6) {
        plan.pitPhase = 'none'; // drove off during the stop
        r.pitTimer = 0;
      } else {
        r.pitTimer += dt;
        if (r.pitTimer >= r.pitTotal) {
          v.repair();
          r.pitStops++;
          r.pitLatch = true;
          plan.pitPhase = r.isPlayer ? 'none' : 'leaving';
          this.events.onPit?.(r, 'done');
        }
      }
    }
    if (plan.pitPhase === 'leaving' && !track.inPitZone(r.s)) plan.pitPhase = 'none';
  }

  private beginService(r: Racer): void {
    r.plan.pitPhase = 'servicing';
    r.pitTimer = 0;
    r.pitTotal = serviceTime(r.vehicle);
    this.events.onPit?.(r, 'start');
  }

  /** Remaining pit-stop time for HUD (0 if not stopped). */
  pitRemaining(r: Racer): number {
    return r.plan.pitPhase === 'servicing' ? Math.max(0, r.pitTotal - r.pitTimer) : 0;
  }

  /** Total track length progress fraction etc. helpers for HUD. */
  currentLap(r: Racer): number {
    return clamp(r.lapsDone + 1, 1, this.config.laps > 0 ? this.config.laps : 9999);
  }
}
