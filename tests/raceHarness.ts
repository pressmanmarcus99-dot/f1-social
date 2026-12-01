import { BotDriver, BOT_SKILLS } from '../src/ai/botDriver';
import type { PlayerInput, Race } from '../src/game/race';

export const DT = 1 / 120;
export const IDLE: PlayerInput = { throttle: 0, brake: 0, steer: 0, shiftUp: false, shiftDown: false, boost: false };

/** Drives the human's car with a bot brain, so whole races can be simulated headless. */
export function autoPlayer(race: Race, skill: 'easy' | 'medium' | 'hard' = 'hard') {
  const brain = new BotDriver(race.track, BOT_SKILLS[skill], 4242);
  brain.caution = 0.88;
  return (dt: number): PlayerInput => {
    const p = race.player;
    const others = race.racers.filter((r) => r !== p).map((r) => ({ s: r.s, offset: r.offset, speed: r.speed }));
    const out = brain.update(p.vehicle, others, p.plan, dt);
    if (brain.needsRecovery) {
      brain.needsRecovery = false;
      race.recover(p);
    }
    return { ...out, shiftUp: false, shiftDown: false, boost: false };
  };
}

export function runRace(race: Race, maxSeconds: number, input?: (dt: number) => PlayerInput, until?: () => boolean): number {
  let t = 0;
  const drive = input ?? autoPlayer(race);
  while (t < maxSeconds && !(until?.() ?? race.racers.every((r) => r.finished || r.retired || (r.isPlayer && r.vehicle.wrecked)))) {
    race.step(DT, drive(DT));
    t += DT;
  }
  return t;
}
