import type { Race, Racer } from '../game/race';

/** Picks the car the TV director shows: the leader, or a close battle among the front runners, held for a few seconds at a time. */
export class ActionDirector {
  current: Racer | null = null;
  private hold = 0;

  update(race: Race, dt: number): Racer {
    this.hold -= dt;
    const st = race.standings().filter((r) => !r.retired);
    const lead = st[0] ?? race.player;
    const pitting = st.find((r) => r.plan.pitPhase === 'servicing');
    const stale = !this.current || this.current.retired || (this.current.finished && !lead.finished && this.current !== lead);
    if (this.hold <= 0 || stale) {
      this.hold = 6;
      let pick: Racer = lead;
      let best = 1.2; // seconds: only a real battle is worth a cut
      for (let i = 0; i < Math.min(st.length - 1, 6); i++) {
        const gap = race.gapAhead(st[i + 1], st[i]);
        if (gap < best && !st[i].finished) {
          best = gap;
          pick = st[i + 1];
        }
      }
      if (pitting && pitting.plan.pitPhase === 'servicing' && race.raceTime > 8 && pick === lead && pitting !== lead) pick = pitting;
      this.current = pick;
    }
    return this.current ?? lead;
  }
}
