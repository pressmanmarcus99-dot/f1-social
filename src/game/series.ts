/** Points for finishing positions 1..10 (the usual F1 scale). */
export const POINTS = [25, 18, 15, 12, 10, 8, 6, 4, 2, 1];

export interface ClassifiedCar {
  name: string;
  isPlayer: boolean;
  finished: boolean;
  retired: boolean;
  bestLap: number;
}

export interface ChampionshipRow {
  name: string;
  isPlayer: boolean;
  points: number;
  wins: number;
  podiums: number;
  races: number;
  lastPoints: number;
}

export type SeriesPhase = 'practice' | 'race' | 'done';

/** A championship of several races, each preceded by a free practice session on the same circuit. */
export class Series {
  index = 0;
  phase: SeriesPhase = 'practice';
  private readonly rows = new Map<string, ChampionshipRow>();
  private recordedFor = -1;

  constructor(readonly circuits: ReadonlyArray<string>) {
    if (circuits.length === 0) throw new Error('A series needs at least one round');
  }

  get rounds(): number {
    return this.circuits.length;
  }
  get circuit(): string {
    return this.circuits[Math.min(this.index, this.circuits.length - 1)];
  }
  get isLast(): boolean {
    return this.index >= this.circuits.length - 1;
  }

  startRace(): void {
    if (this.phase === 'practice') this.phase = 'race';
  }

  /**
   * Add the result of the current race. `order` is the classification, best first.
   * Retired cars score nothing. Calling it twice for one round is ignored.
   */
  recordRace(order: ReadonlyArray<ClassifiedCar>): void {
    if (this.recordedFor === this.index) return;
    this.recordedFor = this.index;
    order.forEach((c, i) => {
      let row = this.rows.get(c.name);
      if (!row) {
        row = { name: c.name, isPlayer: c.isPlayer, points: 0, wins: 0, podiums: 0, races: 0, lastPoints: 0 };
        this.rows.set(c.name, row);
      }
      const pts = !c.retired ? (POINTS[i] ?? 0) : 0; // cars still running when results are opened are classified by position
      row.points += pts;
      row.lastPoints = pts;
      row.races++;
      if (c.finished && i === 0) row.wins++;
      if (c.finished && i < 3) row.podiums++;
    });
  }

  /** Move on after a race: next round's practice, or finish the series. */
  advance(): void {
    if (this.isLast) {
      this.phase = 'done';
      return;
    }
    this.index++;
    this.phase = 'practice';
  }

  standings(): ChampionshipRow[] {
    return [...this.rows.values()].sort((a, b) => b.points - a.points || b.wins - a.wins || b.podiums - a.podiums || a.name.localeCompare(b.name));
  }
}
