import type { Race, Racer } from '../game/race';

export interface CommentaryLine {
  id: number;
  /** Race time (s) when the line was spoken. */
  t: number;
  who: string;
  role: 'lead' | 'color' | 'pit';
  text: string;
  kind: string;
}

interface Pending {
  kind: string;
  priority: number;
  role: 'lead' | 'color' | 'pit';
  text: string;
  expires: number;
}

/** Original, fictional commentators. */
export const COMMENTATORS = {
  lead: 'Dan Voss',
  color: 'Maya Ortega',
  pit: 'Theo Park',
} as const;

const PHRASES = {
  start: ['And the lights go out, we are racing!', 'Lights out and away we go!', 'Here we go, the race is on!'],
  grid: ['The cars are lined up on the grid and the tension is building.', 'Everybody is on the grid, just moments from the start.'],
  lead: ['{a} takes the lead!', '{a} is through into the lead, what a move!', 'New race leader: {a}.'],
  pass: ['{a} gets past {b} for P{p}.', '{a} dives past {b} and takes P{p}!', 'That is a lovely overtake by {a} on {b}, up to P{p}.', '{b} has to give way to {a}, P{p} now.'],
  crash: ['{a} is in the wall, that looks painful!', 'Big impact for {a}!', 'Oh no, {a} has hit something hard.', '{a} has lost control, there is damage there.'],
  out: ['{a} is out of the race.', 'That is the end of the road for {a}.'],
  pitIn: ['{a} comes into the pits.', '{a} is in for tyres.', 'Pit stop for {a}.'],
  pitOut: ['{a} is back out after the stop.', 'Quick work from the crew, {a} rejoins.'],
  battle: ['{a} is right on the gearbox of {b}, just {g} seconds in it.', 'Great battle between {a} and {b}, only {g} apart.'],
  lap: ['Lap {n} of {laps} for the leader, {a}.', 'The leader {a} starts lap {n}.'],
  last: ['Final lap! {a} leads from {b}.', 'Last lap and {a} has the lead over {b}.'],
  finish: ['{a} wins it! What a race!', 'Chequered flag for {a}, a popular winner.', '{a} takes the victory!'],
  tyres: ['The tyres are starting to go on {a}, that could be costly.', '{a} is struggling with worn tyres.'],
  gap: ['{a} has pulled out a gap of {g} seconds over {b}.', '{a} is running away with it, {g} seconds clear.'],
} as const;

/** Turns what happens in a race into spoken lines for 1 to 3 commentators. Polls the race state, so it needs no hooks. */
export class Commentary {
  lines: CommentaryLine[] = [];
  private pending: Pending[] = [];
  private lastSpoken = -99;
  private nextId = 1;
  private prevOrder: number[] = [];
  private prevLaps = new Map<number, number>();
  private prevPit = new Map<number, string>();
  private prevBody = new Map<number, number>();
  private prevRetired = new Set<number>();
  private told = new Set<string>();
  private acc = 0;
  private state: number;
  private battleCool = 0;
  private clock = 0;

  /** `tier`: 0 = one commentator, 1 = two, 2 = three (adds a pit-lane reporter). */
  constructor(readonly tier: number, seed = 7) {
    this.state = seed >>> 0 || 1;
  }

  private rnd(): number {
    let x = this.state;
    x ^= x << 13;
    x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5;
    x >>>= 0;
    this.state = x;
    return x / 4294967296;
  }

  get minGap(): number {
    return this.tier >= 2 ? 2.2 : this.tier === 1 ? 3.2 : 4.5;
  }

  private pick(kind: keyof typeof PHRASES, vars: Record<string, string | number>): string {
    const list = PHRASES[kind];
    let s: string = list[Math.floor(this.rnd() * list.length)];
    for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v));
    return s;
  }

  /** The commentator who says a line of this role at this tier. */
  who(role: 'lead' | 'color' | 'pit'): string {
    if (this.tier <= 0) return COMMENTATORS.lead;
    if (role === 'pit' && this.tier >= 2) return COMMENTATORS.pit;
    if (role === 'color') return COMMENTATORS.color;
    return COMMENTATORS.lead;
  }

  private queue(kind: string, priority: number, role: 'lead' | 'color' | 'pit', text: string, ttl = 6): void {
    if (this.pending.some((p) => p.kind === kind && p.text === text)) return;
    this.pending.push({ kind, priority, role, text, expires: this.clock + ttl });
  }

  /** Call every frame with the race and elapsed time. Returns the lines spoken during this call. */
  update(race: Race, dt: number): CommentaryLine[] {
    this.clock += dt;
    this.acc += dt;
    const spoken: CommentaryLine[] = [];
    if (this.acc >= 0.2) {
      this.acc = 0;
      this.observe(race);
    }
    this.pending = this.pending.filter((p) => p.expires > this.clock);
    if (this.pending.length && this.clock - this.lastSpoken >= this.minGap) {
      this.pending.sort((a, b) => b.priority - a.priority);
      const p = this.pending.shift()!;
      const line: CommentaryLine = { id: this.nextId++, t: race.raceTime, who: this.who(p.role), role: p.role, text: p.text, kind: p.kind };
      this.lines.push(line);
      if (this.lines.length > 60) this.lines.shift();
      this.lastSpoken = this.clock;
      this.pending = this.pending.filter((q) => q.priority >= 5); // drop stale chatter, keep important news
      spoken.push(line);
    }
    return spoken;
  }

  private nm(r: Racer): string {
    return r.name;
  }

  private observe(race: Race): void {
    const st = race.standings();
    const order = st.map((r) => r.id);
    const laps = race.config.laps;
    const byId = new Map(st.map((r) => [r.id, r] as const));

    if (race.waiting || race.state === 'countdown') {
      if (!this.told.has('grid')) {
        this.told.add('grid');
        this.queue('grid', 6, 'lead', this.pick('grid', {}), 30);
      }
      this.prevOrder = order;
      return;
    }
    if (race.state === 'racing' && !this.told.has('start')) {
      this.told.add('start');
      this.queue('start', 10, 'lead', this.pick('start', {}), 8);
      this.prevOrder = order;
    }

    // Overtakes and lead changes (only while racing, ignoring the first seconds of the grid shuffle).
    if (this.prevOrder.length && race.raceTime > 3) {
      for (let i = 0; i < Math.min(6, order.length); i++) {
        const id = order[i];
        const was = this.prevOrder.indexOf(id);
        if (was > i) {
          const a = byId.get(id)!;
          const b = byId.get(this.prevOrder[i]);
          if (!b || a.retired || a.finished) continue;
          if (i === 0) this.queue('lead', 8, 'lead', this.pick('lead', { a: this.nm(a) }));
          else this.queue('pass', 6, 'lead', this.pick('pass', { a: this.nm(a), b: this.nm(b), p: i + 1 }));
        }
      }
    }
    this.prevOrder = order;

    for (const r of st) {
      // Crashes: a sudden jump in body damage.
      const body = r.vehicle.damage.body;
      const pb = this.prevBody.get(r.id) ?? 0;
      if (body - pb > 0.06 && !r.retired) this.queue('crash', 9, 'color', this.pick('crash', { a: this.nm(r) }));
      this.prevBody.set(r.id, body);
      if (r.retired && !this.prevRetired.has(r.id)) {
        this.prevRetired.add(r.id);
        this.queue('out', 7, 'lead', this.pick('out', { a: this.nm(r) }));
      }
      // Pit stops.
      const ph = r.plan.pitPhase;
      const pp = this.prevPit.get(r.id) ?? 'none';
      if (ph === 'servicing' && pp !== 'servicing') this.queue('pit', 5, 'pit', this.pick('pitIn', { a: this.nm(r) }));
      if (pp === 'servicing' && ph !== 'servicing') this.queue('pit', 4, 'pit', this.pick('pitOut', { a: this.nm(r) }));
      this.prevPit.set(r.id, ph);
    }

    const lead = st[0];
    const second = st[1];
    if (lead && !lead.retired && !lead.finished) {
      const pl = this.prevLaps.get(lead.id) ?? 0;
      if (lead.lapsDone > pl && laps > 0) {
        if (lead.lapsDone === laps - 1 && second) this.queue('last', 8, 'lead', this.pick('last', { a: this.nm(lead), b: this.nm(second) }), 9);
        else if (lead.lapsDone > 0) this.queue('lap', 3, 'lead', this.pick('lap', { n: lead.lapsDone + 1, laps, a: this.nm(lead) }));
      }
      this.prevLaps.set(lead.id, lead.lapsDone);
    }
    // Colour commentary: tyres, gaps and battles, no more than every 12 s of race time.
    this.battleCool -= 0.2;
    if (this.battleCool <= 0 && race.raceTime > 10) {
      for (let i = 0; i < Math.min(st.length - 1, 6); i++) {
        const gap = race.gapAhead(st[i + 1], st[i]);
        if (gap < 0.6 && !st[i].retired && !st[i + 1].retired && !st[i].finished) {
          this.queue('battle', 4, 'color', this.pick('battle', { a: this.nm(st[i + 1]), b: this.nm(st[i]), g: gap.toFixed(1) }));
          this.battleCool = 12;
          break;
        }
      }
      const worn = st.find((r) => !r.retired && !r.finished && r.wearAvg > 0.6);
      if (worn && this.battleCool <= 0) {
        this.queue('tyres', 3, 'color', this.pick('tyres', { a: this.nm(worn) }));
        this.battleCool = 12;
      }
      if (second && lead && !lead.finished && this.battleCool <= 0 && race.gapAhead(second, lead) > 6) {
        this.queue('gap', 3, 'color', this.pick('gap', { a: this.nm(lead), b: this.nm(second), g: race.gapAhead(second, lead).toFixed(0) }));
        this.battleCool = 14;
      }
    }
    // Chequered flag.
    const winner = st.find((r) => r.finished);
    if (winner && !this.told.has('finish')) {
      this.told.add('finish');
      this.pending = [];
      this.queue('finish', 10, 'lead', this.pick('finish', { a: this.nm(winner) }), 12);
    }
  }
}
