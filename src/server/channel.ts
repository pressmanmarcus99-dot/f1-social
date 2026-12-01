import { Race, type Racer } from '../game/race';
import { circuitById } from '../tracks/circuits';
import { Track } from '../tracks/track';
import { ActionDirector } from '../watch/director';
import { applyCars, encodeCars, makeMirror, PHASE, setPhase, type CarWire, type PhaseCode } from '../watch/feed';
import { Commentary, type CommentaryLine } from '../watch/commentary';
import { Book, type Bet, type Runner } from '../watch/odds';
import { WatchSession, type WalletLike } from '../watch/session';

const trackCache = new Map<string, Track>();
export function trackFor(id: string): Track {
  let t = trackCache.get(id);
  if (!t) {
    t = new Track(circuitById(id));
    trackCache.set(id, t);
  }
  return t;
}

export interface ChannelMeta {
  id: string;
  title: string;
  kind: 'bot' | 'live';
  circuit: string;
  circuitName: string;
  laps: number;
  rn: number;
  names: string[];
  /** Indices of cars driven by real people. */
  humans: number[];
}

export interface SettleResult {
  ch: string;
  rn: number;
  winner: string;
  bets: Array<{ runner: string; stake: number; odds: number; result: 'won' | 'lost' | 'void'; payout: number }>;
  /** Money to credit: winnings plus refunded stakes. */
  credit: number;
}

/** A race everybody can watch: either a server-run bot race or a race played by real people and fed in from their client. */
export abstract class Channel {
  abstract readonly kind: 'bot' | 'live';
  abstract readonly race: Race;
  abstract readonly book: Book;
  abstract readonly commentary: Commentary;
  abstract readonly director: ActionDirector;
  abstract readonly phase: PhaseCode;
  abstract readonly rn: number;
  abstract readonly gridLeft: number;
  abstract readonly humans: number[];
  readonly bets = new Map<number, Bet[]>();
  /** Called when a race ends (or is cancelled) for each player who had bets. */
  onSettle: (playerId: number, r: SettleResult) => void = () => {};
  /** Called when a new race starts on this channel (so clients refresh the meta). */
  onNewRace: () => void = () => {};
  /** Called with each new commentary line. */
  onLine: (line: CommentaryLine) => void = () => {};
  protected settledRn = -1;

  constructor(
    readonly id: string,
    public title: string,
  ) {}

  abstract step(dt: number): void;

  meta(): ChannelMeta {
    return {
      id: this.id,
      title: this.title,
      kind: this.kind,
      circuit: this.race.track.def.id,
      circuitName: this.race.track.def.name,
      laps: this.race.config.laps,
      rn: this.rn,
      names: this.race.racers.map((r) => r.name),
      humans: this.humans,
    };
  }

  snapshot() {
    const open = this.book.open ? 1 : 0;
    return {
      type: 'snap' as const,
      ch: this.id,
      rn: this.rn,
      ph: this.phase,
      rt: Math.round(this.race.raceTime * 100) / 100,
      gl: Math.round(this.gridLeft * 10) / 10,
      open,
      o: this.race.racers.map((r) => this.book.oddsFor(r.id)),
      cars: encodeCars(this.race),
    };
  }

  placeBet(playerId: number, runnerId: number, stake: number, balance: number): Bet | string {
    const r = this.book.place(runnerId, stake, balance);
    if (typeof r === 'string') return r;
    const list = this.bets.get(playerId) ?? [];
    list.push(r);
    this.bets.set(playerId, list);
    return r;
  }

  protected runners(): Runner[] {
    return this.race.racers.map((r) => ({ id: r.id, name: r.name, dist: r.dist, finished: r.finished, retired: r.retired, finishTime: r.finishTime }));
  }

  get raceDistance(): number {
    return this.race.config.laps * this.race.track.length;
  }

  /** Pay out (or refund) every player's bets once the race is decided. Safe to call repeatedly. */
  protected settleAll(winner: Racer | null): void {
    if (this.settledRn === this.rn) return;
    this.settledRn = this.rn;
    for (const [pid, list] of this.bets) {
      const out: SettleResult['bets'] = [];
      let credit = 0;
      for (const b of list) {
        if (winner && b.runnerId === winner.id) {
          const payout = Math.floor(b.stake * b.odds);
          out.push({ runner: b.runnerName, stake: b.stake, odds: b.odds, result: 'won', payout });
          credit += payout;
        } else if (winner) out.push({ runner: b.runnerName, stake: b.stake, odds: b.odds, result: 'lost', payout: 0 });
        else {
          out.push({ runner: b.runnerName, stake: b.stake, odds: b.odds, result: 'void', payout: b.stake });
          credit += b.stake;
        }
      }
      this.onSettle(pid, { ch: this.id, rn: this.rn, winner: winner?.name ?? '', bets: out, credit });
    }
  }
}

const NO_WALLET: WalletLike = { money: Infinity, add: () => true, save: () => {}, data: { stats: { betWon: 0, betLost: 0 } } };

/** A server-run, bots-only programme (the `WatchSession` loop: grid → race → results → next circuit). */
export class BotChannel extends Channel {
  readonly kind = 'bot' as const;
  private readonly session: WatchSession;
  private lineCount = 0;

  constructor(id: string, title: string, circuits: ReadonlyArray<string>, opts: { gridSeconds?: number; laps?: number; resultsSeconds?: number } = {}) {
    super(id, title);
    this.session = new WatchSession((cfg) => new Race(trackFor(cfg.circuit), cfg), NO_WALLET, { circuits, laps: opts.laps ?? 3, gridSeconds: opts.gridSeconds ?? 25, resultsSeconds: opts.resultsSeconds ?? 20, tvTier: 2 });
    this.session.onResult = (w) => this.settleAll(w);
    this.session.onNewRace = () => {
      this.bets.clear();
      this.lineCount = 0;
      if (this.session.raceNo > 1) this.onNewRace();
    };
  }
  get race() {
    return this.session.race;
  }
  get book() {
    return this.session.book;
  }
  get commentary() {
    return this.session.commentary;
  }
  get director() {
    return this.session.director;
  }
  get phase(): PhaseCode {
    return this.session.phase === 'grid' ? PHASE.grid : this.session.phase === 'racing' ? PHASE.racing : PHASE.results;
  }
  get rn() {
    return this.session.raceNo;
  }
  get gridLeft() {
    return this.session.gridRemaining;
  }
  get humans(): number[] {
    return [];
  }

  step(dt: number): void {
    this.session.step(dt);
    const lines = this.session.commentary.lines;
    while (this.lineCount < lines.length) this.onLine(lines[this.lineCount++]);
  }
}

export interface FeedStart {
  circuit: string;
  laps: number;
  names: string[];
  humans: number[];
}

/** A race played by real people: their client streams the cars; the server rebuilds the race to run odds, bets and commentary. */
export class LiveChannel extends Channel {
  readonly kind = 'live' as const;
  race: Race;
  book: Book;
  commentary: Commentary;
  readonly director = new ActionDirector();
  phase: PhaseCode = PHASE.grid;
  rn = 1;
  gridLeft = 0;
  humans: number[];
  /** Seconds since the last feed packet; the channel closes when the feed goes quiet. */
  silence = 0;
  closed = false;
  private oddsClock = 0;
  private lineCount = 0;
  private lastDt = 1 / 15;
  private lastFeedAt = 0;
  private clock = 0;

  constructor(id: string, title: string, start: FeedStart) {
    super(id, title);
    this.humans = start.humans.filter((i) => Number.isInteger(i) && i >= 0 && i < start.names.length);
    this.race = makeMirror(trackFor(start.circuit), start.circuit, start.laps, start.names);
    this.book = new Book(new Map(this.race.racers.map((r) => [r.id, r.name] as const)));
    this.commentary = new Commentary(2, 500);
  }

  feed(ph: number, rt: number, cars: CarWire[]): void {
    if (this.closed) return;
    const dt = Math.min(1, Math.max(0.02, this.clock - this.lastFeedAt)) || this.lastDt;
    this.lastFeedAt = this.clock;
    this.lastDt = dt;
    this.silence = 0;
    applyCars(this.race, cars, dt);
    const code = (ph === 0 || ph === 1 || ph === 2 ? ph : 1) as PhaseCode;
    if (this.phase !== PHASE.results) this.phase = code;
    setPhase(this.race, this.phase, rt);
  }

  step(dt: number): void {
    this.clock += dt;
    this.silence += dt;
    if (this.silence > 6) return this.close();
    this.commentary.update(this.race, dt);
    this.director.update(this.race, dt);
    const lines = this.commentary.lines;
    while (this.lineCount < lines.length) this.onLine(lines[this.lineCount++]);
    this.oddsClock += dt;
    if (this.oddsClock < 0.5) return;
    this.oddsClock = 0;
    if (this.phase !== PHASE.results) this.book.update(this.runners(), this.raceDistance);
    const lead = this.race.standings()[0];
    if (this.book.open && this.phase === PHASE.racing && lead && lead.lapsDone >= this.race.config.laps - 1) this.book.open = false;
    if (this.phase === PHASE.racing) {
      const w = this.race.standings().find((r) => r.finished);
      if (w) {
        this.book.settle(w.id);
        this.phase = PHASE.results;
        this.settleAll(w);
      } else if (this.race.allDone) {
        this.book.open = false;
        this.phase = PHASE.results;
        this.settleAll(null);
      }
    }
  }

  /** The player stopped feeding (left the race): bets that were not decided are refunded. */
  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.book.open = false;
    this.settleAll(this.phase === PHASE.results ? (this.race.standings().find((r) => r.finished) ?? null) : null);
  }
}
