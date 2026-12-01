import { DEFAULT_CONFIG } from '../game/config';
import { Race, type Racer } from '../game/race';
import type { Track } from '../tracks/track';

/**
 * Wire format of a race channel. One car = one number array (see CAR_FIELDS). The same codec is used by the server (to
 * broadcast its races and to rebuild races fed by human players) and by clients (to mirror a race they only watch).
 */
export const CAR_FIELDS = ['x', 'y', 'z', 'h', 'pitch', 'roll', 'steer', 'speed', 'dist', 'laps', 'flags', 'fin', 'best', 'last', 'stops', 'wear', 'dmg', 'pitT', 'pitTot', 's', 'off'] as const;
export type CarWire = number[];

export const PHASE = { grid: 0, racing: 1, results: 2 } as const;
export type PhaseCode = 0 | 1 | 2;

const PIT_CODES = ['none', 'entering', 'servicing', 'leaving'] as const;
const r2 = (n: number) => Math.round(n * 100) / 100;
const r3 = (n: number) => Math.round(n * 1000) / 1000;

export function encodeCars(race: Race): CarWire[] {
  return race.racers.map((r) => {
    const v = r.vehicle;
    const sn = r.curr;
    const flags = (r.finished ? 1 : 0) | (r.retired ? 2 : 0) | (r.limiter ? 4 : 0) | (Math.max(0, PIT_CODES.indexOf(r.plan.pitPhase as (typeof PIT_CODES)[number])) << 4);
    return [
      r2(sn.x), r2(sn.y), r2(sn.z), r3(sn.heading), r3(sn.pitch), r3(sn.roll), r3(sn.steer), r2(v.speed), r2(r.dist), r.lapsDone, flags,
      r3(r.finished ? r.finishTime : 0), r3(r.bestLap), r3(r.lastLap), r.pitStops, r3(r.wearAvg), r3(v.damage.body), r3(r.pitTimer), r3(r.pitTotal), r2(r.s), r2(r.offset),
    ];
  });
}

/** Apply a snapshot of cars to a mirror race (never stepped). `dt` is the time since the previous snapshot (for wheel spin). */
export function applyCars(race: Race, cars: ReadonlyArray<CarWire>, dt: number): void {
  for (let i = 0; i < race.racers.length && i < cars.length; i++) {
    const r = race.racers[i];
    const c = cars[i];
    if (c.length < CAR_FIELDS.length || !c.every(Number.isFinite)) continue;
    const first = !r.curr || !(r as Racer & { mirrored?: boolean }).mirrored;
    (r as Racer & { mirrored?: boolean }).mirrored = true;
    const prevWheel = r.curr?.wheelAngle ?? [0, 0, 0, 0];
    const spin = (c[7] / 0.33) * dt;
    const wa = prevWheel.map((a) => (a + spin) % (Math.PI * 2)) as [number, number, number, number];
    const next = { x: c[0], y: c[1], z: c[2], heading: c[3], pitch: c[4], roll: c[5], steer: c[6], wheelAngle: wa, suspension: [0, 0, 0, 0] as [number, number, number, number] };
    const v = r.vehicle;
    v.reset(c[0], c[1], c[3], c[7]);
    v.tireWear.fill(c[15]);
    v.damage.body = c[16];
    r.prev = first ? next : r.curr;
    r.curr = next;
    r.dist = c[8];
    r.lapsDone = c[9];
    const flags = c[10];
    r.finished = (flags & 1) !== 0;
    r.retired = (flags & 2) !== 0;
    r.limiter = (flags & 4) !== 0;
    r.plan.pitPhase = PIT_CODES[(flags >> 4) & 3];
    r.finishTime = c[11];
    r.bestLap = c[12];
    r.lastLap = c[13];
    r.pitStops = c[14];
    r.pitTimer = c[17];
    r.pitTotal = c[18];
    r.s = c[19];
    r.offset = c[20];
  }
}

export function setPhase(race: Race, ph: number, raceTime: number): void {
  race.raceTime = raceTime;
  race.waiting = ph === PHASE.grid;
  race.state = ph === PHASE.grid ? 'countdown' : ph === PHASE.racing ? 'racing' : 'finished';
}

/** A race object that only mirrors received snapshots: same type as a real race, so commentary, odds and rendering can use it. */
export function makeMirror(track: Track, circuit: string, laps: number, names: ReadonlyArray<string>): Race {
  const race = new Race(track, { ...DEFAULT_CONFIG, circuit, laps, bots: 0, rounds: 0, mods: [] }, { localIndex: 0, names: [...names], isHost: false });
  race.waiting = true;
  return race;
}
