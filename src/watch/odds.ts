/** Win probabilities, decimal odds and the betting book for a watched race. */

export interface Runner {
  id: number;
  name: string;
  /** Distance driven (m, negative on the grid). */
  dist: number;
  finished: boolean;
  retired: boolean;
  finishTime: number;
}

export const HOUSE_MARGIN = 0.1;
export const MIN_STAKE = 5;
const REF_SPEED = 55; // m/s, to turn a distance gap into seconds

/**
 * Chance of each runner winning. A runner's deficit to the leader (in seconds) is weighed against how much can still
 * change: with a long way to go anything can happen, near the flag a lead is almost decisive. Once somebody has
 * finished the winner is certain.
 */
export function winProbabilities(runners: ReadonlyArray<Runner>, raceDistance: number): Map<number, number> {
  const out = new Map<number, number>();
  const winner = runners.filter((r) => r.finished).sort((a, b) => a.finishTime - b.finishTime)[0];
  if (winner) {
    for (const r of runners) out.set(r.id, r === winner ? 1 : 0);
    return out;
  }
  const alive = runners.filter((r) => !r.retired);
  if (alive.length === 0) {
    for (const r of runners) out.set(r.id, 0);
    return out;
  }
  const lead = Math.max(...alive.map((r) => r.dist));
  const remaining = Math.max(0, Math.min(1, (raceDistance - lead) / raceDistance));
  const sigma = 12 * Math.pow(remaining, 0.75) + 0.8;
  let sum = 0;
  const w = new Map<number, number>();
  for (const r of runners) {
    const v = r.retired ? 0 : Math.exp(-((lead - r.dist) / REF_SPEED) / sigma);
    w.set(r.id, v);
    sum += v;
  }
  for (const r of runners) out.set(r.id, (w.get(r.id) ?? 0) / sum);
  return out;
}

/** Decimal odds (payout multiplier including the stake) from a probability, with the house margin taken off. */
export function oddsFromProbability(p: number): number {
  if (p <= 0) return 0; // no longer bettable
  const o = (1 - HOUSE_MARGIN) / p;
  return Math.round(Math.min(150, Math.max(1.01, o)) * 100) / 100;
}

export interface Bet {
  id: number;
  runnerId: number;
  runnerName: string;
  stake: number;
  /** Odds locked in when the bet was placed. */
  odds: number;
  result?: 'won' | 'lost';
  payout?: number;
}

export class Book {
  open = true;
  bets: Bet[] = [];
  private nextId = 1;
  private probs = new Map<number, number>();
  odds = new Map<number, number>();

  constructor(readonly runnerNames: ReadonlyMap<number, string>) {}

  /** Recompute every runner's odds from the current running order. */
  update(runners: ReadonlyArray<Runner>, raceDistance: number): void {
    this.probs = winProbabilities(runners, raceDistance);
    for (const [id, p] of this.probs) this.odds.set(id, oddsFromProbability(p));
  }

  oddsFor(id: number): number {
    return this.odds.get(id) ?? 0;
  }

  /** Place a bet at the current odds. Returns the bet, or an error string. */
  place(runnerId: number, stake: number, balance: number): Bet | string {
    if (!this.open) return 'Betting is closed';
    if (!Number.isFinite(stake) || stake < MIN_STAKE) return `Minimum bet is $${MIN_STAKE}`;
    if (stake > balance) return 'Not enough money';
    const odds = this.oddsFor(runnerId);
    if (odds <= 0) return 'That driver is out of the betting';
    const bet: Bet = { id: this.nextId++, runnerId, runnerName: this.runnerNames.get(runnerId) ?? '?', stake: Math.floor(stake), odds };
    this.bets.push(bet);
    return bet;
  }

  /** Close the book and pay out. Returns total payout (stakes of losing bets are already gone). */
  settle(winnerId: number): number {
    this.open = false;
    let total = 0;
    for (const b of this.bets) {
      if (b.result) continue;
      if (b.runnerId === winnerId) {
        b.result = 'won';
        b.payout = Math.floor(b.stake * b.odds);
        total += b.payout;
      } else {
        b.result = 'lost';
        b.payout = 0;
      }
    }
    return total;
  }
}

/** Prize money for finishing a normal race. Retired cars get nothing; a bigger field pays more. */
export function prizeFor(position: number, fieldSize: number, retired = false): number {
  if (retired || position < 1 || fieldSize < 2) return 0;
  const table = [500, 300, 200, 120, 80, 50, 35, 25];
  const base = table[position - 1] ?? 15;
  const fieldFactor = Math.min(1.5, 0.5 + fieldSize * 0.1);
  return Math.round((base * fieldFactor) / 5) * 5;
}
