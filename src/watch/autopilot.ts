import { BotDriver, BOT_SKILLS } from '../ai/botDriver';
import type { PlayerInput, Race } from '../game/race';

/** Drives the "player" car of a watched race with a bot brain, so the race is bots only. */
export function makeAutopilot(race: Race, skill: 'easy' | 'medium' | 'hard' = 'medium'): (dt: number) => PlayerInput {
  const brain = new BotDriver(race.track, BOT_SKILLS[skill], 9091);
  return (dt) => {
    const p = race.player;
    const others = race.racers.filter((r) => r !== p).map((r) => ({ s: r.s, offset: r.offset, speed: r.speed }));
    brain.caution = race.state === 'racing' ? 0.82 + 0.18 * Math.min(1, race.raceTime / 35) : 0.82;
    const out = brain.update(p.vehicle, others, p.plan, dt);
    if (brain.needsRecovery) {
      brain.needsRecovery = false;
      race.recover(p);
    }
    return { throttle: out.throttle, brake: out.brake, steer: out.steer, shiftUp: false, shiftDown: false, boost: false };
  };
}
