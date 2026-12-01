import { BotDriver, BOT_SKILLS, type SkillName, type BotPlan } from '../src/ai/botDriver';
import { resolveTrackWalls } from '../src/physics/collision';
import { applyImpact } from '../src/physics/damage';
import { surfaceForVehicle } from '../src/physics/surface';
import { Track, type TrackDef } from '../src/tracks/track';
import { DT, newCar } from './helpers';

/** Run one bot alone for `laps` laps, with wall damage; returns stats. */
export function botLaps(def: TrackDef, skill: SkillName, laps: number, opts: { wear?: number; maxTime?: number } = {}) {
  const track = new Track(def);
  const v = newCar(0);
  v.wearScale = opts.wear ?? 1;
  v.allowReverse = false;
  const p0 = track.pointAt(track.length - 12, 0);
  v.reset(p0.x, p0.y, p0.heading, 0);
  const bot = new BotDriver(track, BOT_SKILLS[skill], 1);
  const plan: BotPlan = { pitPhase: 'none', boxS: 0 };
  let dist = -12;
  let lastS = track.length - 12;
  let t = 0;
  let wallHits = 0;
  let maxOff = 0;
  const lapTimes: number[] = [];
  let lapStart = 0;
  let recoveries = 0;
  while (t < (opts.maxTime ?? 900) && lapTimes.length < laps) {
    const out = bot.update(v, [], plan, DT);
    v.step({ ...out, shiftUp: false, shiftDown: false }, DT, surfaceForVehicle(v, track));
    const imp = resolveTrackWalls(v, track);
    if (imp && imp.impactSpeed > 1) {
      wallHits++;
      applyImpact(v.damage, imp.impactSpeed, imp.impactAngle, imp.corner);
    }
    if (bot.needsRecovery) {
      bot.needsRecovery = false;
      recoveries++;
      const q = track.query(v.x, v.y, v.trackHint);
      const p = track.pointAt(q.s, 0);
      v.reset(p.x, p.y, p.heading, 0);
    }
    const q = track.query(v.x, v.y, v.trackHint);
    maxOff = Math.max(maxOff, Math.abs(q.offset));
    let d = q.s - lastS;
    if (d > track.length / 2) d -= track.length;
    if (d < -track.length / 2) d += track.length;
    dist += d;
    lastS = q.s;
    t += DT;
    if (dist >= (lapTimes.length + 1) * track.length) {
      lapTimes.push(t - lapStart);
      lapStart = t;
    }
  }
  return { track, lapTimes, wallHits, maxOff, recoveries, time: t, v };
}
