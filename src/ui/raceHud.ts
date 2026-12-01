export interface TowerRow {
  pos: number;
  name: string;
  /** Gap text (leader: lap count or "LEADER"). */
  gap: string;
  color: string;
  me: boolean;
  flag?: string;
}

export interface LapInfo {
  lap: number;
  laps: number;
  position: number;
  total: number;
  lapTime: number;
  best: number;
  last: number;
  pitStops: number;
}

export interface ChampRow {
  pos: number;
  name: string;
  points: number;
  last: number;
  wins: number;
  me: boolean;
}

export interface ResultRow {
  pos: number;
  name: string;
  time: string;
  best: string;
  color: string;
  me: boolean;
  note: string;
}

export function formatTime(t: number): string {
  if (!(t > 0)) return '--:--.-';
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, '0')}`;
}

/** Race overlays: timing tower, lap/position strip and the results table. DOM only. */
export class RaceHud {
  private readonly tower: HTMLElement;
  private readonly strip: HTMLElement;
  private readonly results: HTMLElement;
  private readonly spectate: HTMLElement;
  private lastTower = '';
  private lastStrip = '';
  onResultsClose: () => void = () => {};

  constructor(doc: Document) {
    const el = (id: string): HTMLElement => {
      const e = doc.getElementById(id);
      if (!e) throw new Error(`Missing #${id} element in index.html`);
      return e;
    };
    this.tower = el('tower');
    this.strip = el('lapstrip');
    this.results = el('results');
    this.spectate = el('spectate');
  }

  setVisible(v: boolean): void {
    this.tower.style.display = v ? '' : 'none';
    this.strip.style.display = v ? '' : 'none';
    if (!v) {
      this.results.classList.add('hidden');
      this.spectate.style.display = 'none';
    }
  }

  setSpectate(text: string | null): void {
    this.spectate.style.display = text ? 'block' : 'none';
    if (text !== null && this.spectate.textContent !== text) this.spectate.textContent = text;
  }

  updateTower(rows: TowerRow[]): void {
    const key = JSON.stringify(rows);
    if (key === this.lastTower) return;
    this.lastTower = key;
    this.tower.replaceChildren();
    for (const r of rows) {
      const row = this.tower.ownerDocument.createElement('div');
      row.className = 'trow' + (r.me ? ' me' : '');
      const dot = this.tower.ownerDocument.createElement('i');
      dot.style.background = r.color;
      const text = this.tower.ownerDocument.createElement('span');
      text.textContent = `${r.pos}  ${r.name}${r.flag ? ' ' + r.flag : ''}`;
      const gap = this.tower.ownerDocument.createElement('em');
      gap.textContent = r.gap;
      row.append(dot, text, gap);
      this.tower.appendChild(row);
    }
  }

  updateStrip(i: LapInfo | null): void {
    const text = i
      ? (i.laps > 0 ? `LAP ${i.lap}/${i.laps}  ·  P${i.position}/${i.total}` : `PRACTICE  ·  LAP ${i.lap}`) +
        `\n${formatTime(i.lapTime)}  ·  LAST ${formatTime(i.last)}  ·  BEST ${formatTime(i.best)}` +
        (i.pitStops ? `  ·  PIT ${i.pitStops}` : '')
      : '';
    if (text === this.lastStrip) return;
    this.lastStrip = text;
    this.strip.textContent = text;
  }

  showResults(title: string, rows: ResultRow[], extra?: { title: string; rows: ChampRow[]; button: string; disabled?: boolean }): void {
    const doc = this.results.ownerDocument;
    this.results.replaceChildren();
    const box = doc.createElement('div');
    box.className = 'box';
    const h = doc.createElement('h2');
    h.textContent = title;
    box.appendChild(h);
    const table = doc.createElement('table');
    const head = doc.createElement('tr');
    for (const t of ['Pos', 'Driver', 'Time', 'Best lap', '']) {
      const th = doc.createElement('th');
      th.textContent = t;
      head.appendChild(th);
    }
    table.appendChild(head);
    for (const r of rows) {
      const tr = doc.createElement('tr');
      if (r.me) tr.className = 'me';
      const cells = [String(r.pos), r.name, r.time, r.best, r.note];
      cells.forEach((c, i) => {
        const td = doc.createElement('td');
        if (i === 1) {
          const dot = doc.createElement('i');
          dot.style.background = r.color;
          td.appendChild(dot);
        }
        td.appendChild(doc.createTextNode(c));
        tr.appendChild(td);
      });
      table.appendChild(tr);
    }
    box.appendChild(table);
    if (extra) {
      const h3 = doc.createElement('h2');
      h3.textContent = extra.title;
      h3.className = 'champ';
      box.appendChild(h3);
      const ct = doc.createElement('table');
      ct.id = 'champ-table';
      const hr = doc.createElement('tr');
      for (const t of ['Pos', 'Driver', 'Points', 'Race', 'Wins']) {
        const th = doc.createElement('th');
        th.textContent = t;
        hr.appendChild(th);
      }
      ct.appendChild(hr);
      for (const r of extra.rows) {
        const tr = doc.createElement('tr');
        if (r.me) tr.className = 'me';
        [String(r.pos), r.name, String(r.points), r.last > 0 ? `+${r.last}` : '', String(r.wins)].forEach((c) => {
          const td = doc.createElement('td');
          td.textContent = c;
          tr.appendChild(td);
        });
        ct.appendChild(tr);
      }
      box.appendChild(ct);
    }
    const b = doc.createElement('button');
    b.id = 'results-close';
    b.textContent = extra?.button ?? 'BACK TO LOBBY';
    b.disabled = !!extra?.disabled;
    b.addEventListener('click', () => this.onResultsClose());
    box.appendChild(b);
    this.results.appendChild(box);
    this.results.classList.remove('hidden');
  }

  hideResults(): void {
    this.results.classList.add('hidden');
  }

  get resultsVisible(): boolean {
    return !this.results.classList.contains('hidden');
  }
}
