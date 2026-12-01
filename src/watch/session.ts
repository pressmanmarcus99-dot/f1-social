import { DEFAULT_CONFIG, type RaceConfig } from '../game/config';
import type { Race, Racer } from '../game/race';
import { makeAutopilot } from './autopilot';
import { Commentary } from './commentary';
import { ActionDirector } from './director';
import { Book, type Bet, type Runner } from './odds';
/** What a session needs from a wallet. The server passes a stub: it does not hold anybody's money. */
export interface WalletLike {
  readonly money: number;
  add(n: number): boolean;
  save(): void;
  data: { stats: { betWon: number; betLost: number } };
}

export type WatchPhase = 'grid' | 'racing' | 'results';

export interface WatchOptions {
  circuits: ReadonlyArray<string>;
  laps?: number;
  /** Seconds the cars sit on the grid with betting open before the start. */
  gridSeconds?: number;
  /** Seconds the results stay up after the winner crosses the line before the next race is set up. */
  resultsSeconds?: number;
  tvTier?: number;
}

/**
 * An endless TV race programme: grid (betting open) → race (odds update, betting open until the final lap) →
 * results (bets settled) → next race on the next circuit. The cars are all computer-driven.
 */
export class WatchSession {
  race!: Race;
  book!: Book;
  phase: WatchPhase = 'grid';
  phaseTime = 0;
  raceNo = 0;
  commentary!: Commentary;
  readonly director = new ActionDirector();
  winner: Racer | null = null;
  /** Result of the last settled book, for the HUD. */
  lastSettled: { bets: Bet[]; payout: number; winner: string } | null = null;
  private autopilot!: (dt: number) => ReturnType<ReturnType<typeof makeAutopilot>>;
  private oddsClock = 0;
  readonly laps: number;
  readonly gridSeconds: number;
  readonly resultsSeconds: number;
  tvTier: number;
  private readonly circuits: ReadonlyArray<string>;
  onNewRace: (race: Race) => void = () => {};
  /** Called once per race when it ends: the winner, or null when everybody retired. */
  onResult: (winner: Racer | null) => void = () => {};

  constructor(
    private readonly makeRace: (config: RaceConfig) => Race,
    private readonly wallet: WalletLike,
    opts: WatchOptions,
  ) {
    this.circuits = opts.circuits;
    this.laps = opts.laps ?? 3;
    this.gridSeconds = opts.gridSeconds ?? 25;
    this.resultsSeconds = opts.resultsSeconds ?? 20;
    this.tvTier = opts.tvTier ?? 0;
    this.startRace();
  }

  get raceDistance(): number {
    return this.laps * this.race.track.length;
  }

  private runners(): Runner[] {
    return this.race.racers.map((r) => ({ id: r.id, name: r.name, dist: r.dist, finished: r.finished, retired: r.retired, finishTime: r.finishTime }));
  }

  startRace(): void {
    const circuit = this.circuits[this.raceNo % this.circuits.length];
    this.raceNo++;
    const config: RaceConfig = { ...DEFAULT_CONFIG, name: 'Rookie', circuit, laps: this.laps, bots: 11, difficulty: 'medium', rounds: 0, mods: [] };
    this.race = this.makeRace(config);
    this.race.waiting = true; // held on the grid until the betting window closes
    this.autopilot = makeAutopilot(this.race);
    this.phase = 'grid';
    this.phaseTime = 0;
    this.winner = null;
    this.book = new Book(new Map(this.race.racers.map((r) => [r.id, r.name] as const)));
    this.book.update(this.runners(), this.raceDistance);
    this.commentary = new Commentary(this.tvTier, 100 + this.raceNo);
    this.onNewRace(this.race);
  }

  /** Time left in the betting window on the grid (0 once the race has started). */
  get gridRemaining(): number {
    return this.phase === 'grid' ? Math.max(0, this.gridSeconds - this.phaseTime) : 0;
  }

  /** Place a bet from the wallet. Returns the bet or an error message. */
  bet(runnerId: number, stake: number): Bet | string {
    const r = this.book.place(runnerId, stake, this.wallet.money);
    if (typeof r === 'string') return r;
    this.wallet.add(-r.stake);
    return r;
  }

  setTvTier(tier: number): void {
    this.tvTier = tier;
  }

  /** Advance by `dt` seconds (any size; the race is stepped in 1/120 s slices). */
  step(dt: number): void {
    const SLICE = 1 / 120;
    let left = dt;
    while (left > 1e-9) {
      const h = Math.min(SLICE, left);
      left -= h;
      this.tick(h);
    }
    this.commentary.update(this.race, dt);
    this.director.update(this.race, dt);
  }

  private tick(h: number): void {
    this.phaseTime += h;
    if (this.phase === 'grid' && this.phaseTime >= this.gridSeconds) {
      this.race.waiting = false;
      this.phase = 'racing';
      this.phaseTime = 0;
    }
    this.race.step(h, this.autopilot(h));

    this.oddsClock += h;
    if (this.oddsClock >= 0.5) {
      this.oddsClock = 0;
      if (this.phase !== 'results') this.book.update(this.runners(), this.raceDistance);
      // Betting closes when the leader starts the final lap.
      const lead = this.race.standings()[0];
      if (this.book.open && this.phase === 'racing' && lead && lead.lapsDone >= this.laps - 1 && this.laps > 0) this.book.open = false;
    }

    if (this.phase === 'racing') {
      const w = this.race.standings().find((r) => r.finished);
      if (w) {
        this.winner = w;
        const payout = this.book.settle(w.id);
        if (payout > 0) this.wallet.add(payout);
        for (const b of this.book.bets) {
          if (b.result === 'won') this.wallet.data.stats.betWon += (b.payout ?? 0) - b.stake;
          else if (b.result === 'lost') this.wallet.data.stats.betLost += b.stake;
        }
        this.wallet.save();
        this.lastSettled = { bets: [...this.book.bets], payout, winner: w.name };
        this.phase = 'results';
        this.phaseTime = 0;
        this.onResult(w);
      } else if (this.race.allDone) {
        // Nobody finished (everybody retired): void the bets.
        for (const b of this.book.bets) if (!b.result) this.wallet.add(b.stake);
        this.book.open = false;
        this.phase = 'results';
        this.phaseTime = 0;
        this.onResult(null);
      }
    } else if (this.phase === 'results' && this.phaseTime >= this.resultsSeconds) {
      this.startRace();
    }
  }
}
