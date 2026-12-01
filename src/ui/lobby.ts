import { DEFAULT_CONFIG, MODS, type Difficulty, type GameMode, type RaceConfig } from '../game/config';

/** Flipped on once the AI drivers exist. */
const BOTS_READY = true;

export interface CircuitOption {
  id: string;
  name: string;
  blurb: string;
}

/** What the lobby shows when the player is in a multiplayer room. */
export interface LobbyNet {
  code: string;
  you: number;
  host: number;
  players: { index: number; name: string }[];
  /** A race is in progress in the room (the host cannot start another until everybody is back). */
  running: boolean;
}

/** Pre-race lobby overlay. Pure DOM: reports the chosen RaceConfig through `onStart`. */
export class Lobby {
  private readonly root: HTMLElement;
  private config: RaceConfig;
  private circuits: CircuitOption[] = [];
  onStart: (c: RaceConfig) => void = () => {};
  onPreview: (c: RaceConfig) => void = () => {};
  onWatch: () => void = () => {};
  // Multiplayer hooks (wired by Game).
  onCreateRoom: (name: string) => void = () => {};
  onJoinRoom: (code: string, name: string) => void = () => {};
  onLeaveRoom: () => void = () => {};
  /** The host changed a setting: send it to the room. */
  onConfigChange: (c: RaceConfig) => void = () => {};
  private net: LobbyNet | null = null;
  private netMessage = '';
  private joinCode = '';

  constructor(private readonly doc: Document, initial: Partial<RaceConfig> = {}) {
    const root = doc.getElementById('lobby');
    if (!root) throw new Error('Missing #lobby element in index.html');
    this.root = root;
    this.config = { ...DEFAULT_CONFIG, ...initial, mods: [...(initial.mods ?? [])] };
  }

  get current(): RaceConfig {
    return { ...this.config, mods: [...this.config.mods] };
  }

  get isGuest(): boolean {
    return !!this.net && this.net.you !== this.net.host;
  }

  /** Enter (or update, or leave with null) the multiplayer room view. */
  setNet(net: LobbyNet | null, message = ''): void {
    this.net = net;
    this.netMessage = message;
    if (this.visible) this.render();
  }

  /** Adopt the room's settings (the server is the single source of truth). The local driver name is kept. */
  applyRemote(c: Partial<RaceConfig>): void {
    const mine = this.config;
    const next = { ...mine, ...c, name: mine.name, bots: c.bots ?? 0, rounds: c.rounds ?? 0, mods: [...(c.mods ?? mine.mods)] };
    const same = JSON.stringify([next.mode, next.circuit, next.laps, next.rounds, next.bots, next.difficulty, [...next.mods].sort()]) === JSON.stringify([mine.mode, mine.circuit, mine.laps, mine.rounds, mine.bots, mine.difficulty, [...mine.mods].sort()]);
    this.config = next;
    if (!same && this.visible) this.render();
  }

  private changed(): void {
    if (this.net && !this.isGuest) this.onConfigChange(this.current);
  }

  setCircuits(list: CircuitOption[]): void {
    this.circuits = list;
    if (!list.some((c) => c.id === this.config.circuit)) this.config.circuit = list[0]?.id ?? this.config.circuit;
    this.render();
  }

  get visible(): boolean {
    return !this.root.classList.contains('hidden');
  }

  show(): void {
    this.root.classList.remove('hidden');
    this.render();
  }

  hide(): void {
    this.root.classList.add('hidden');
  }

  private el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] {
    const e = this.doc.createElement(tag);
    if (cls) e.className = cls;
    if (text) e.textContent = text;
    return e;
  }

  private render(): void {
    const c = this.config;
    const root = this.root;
    root.replaceChildren();
    const panel = this.el('div', 'panel');
    panel.appendChild(this.el('h1', '', 'F1 RACING'));
    panel.appendChild(this.el('div', 'sub', 'Lobby'));

    // Name.
    const nameRow = this.el('div', 'row');
    nameRow.appendChild(this.el('label', '', 'Driver name'));
    const name = this.el('input');
    name.id = 'lobby-name';
    name.maxLength = 14;
    name.value = c.name;
    name.addEventListener('input', () => (c.name = name.value.trim() || 'Driver'));
    name.addEventListener('keydown', (e) => e.stopPropagation());
    nameRow.appendChild(name);
    panel.appendChild(nameRow);

    const net = this.net;
    const locked = this.isGuest;
    panel.appendChild(this.multiplayerPanel(name));

    // Mode.
    panel.appendChild(this.segment('Mode', 'lobby-mode', [['realistic', 'Realistic'], ['crazy', 'Crazy']], c.mode, (v) => {
      c.mode = v as GameMode;
      this.render();
      this.changed();
    }));
    panel.appendChild(
      this.el(
        'div',
        'hint',
        c.mode === 'realistic'
          ? 'Realistic: stock car, wear and damage on. Mods optional.'
          : 'Crazy: turbo power, mega downforce, super grip and nitro (hold Shift) are switched on.',
      ),
    );

    // Circuit.
    if (this.circuits.length) {
      const grid = this.el('div', 'cards');
      grid.id = 'lobby-circuits';
      for (const ci of this.circuits) {
        const card = this.el('button', 'card' + (ci.id === c.circuit ? ' on' : ''));
        card.dataset.id = ci.id;
        card.appendChild(this.el('b', '', ci.name));
        card.appendChild(this.el('span', '', ci.blurb));
        card.addEventListener('click', () => {
          c.circuit = ci.id;
          this.render();
          this.onPreview(this.current);
          this.changed();
        });
        grid.appendChild(card);
      }
      panel.appendChild(this.el('label', 'lbl', 'Circuit'));
      panel.appendChild(grid);
    }

    // Race setup.
    panel.appendChild(
      this.slider('Series', 'lobby-rounds', 0, 8, c.rounds, (v) => (v === 0 ? 'Single session' : `${v} races`), (v) => {
        c.rounds = v === 1 ? 2 : v;
        this.render();
        this.changed();
      }),
    );
    if (c.rounds > 0) {
      panel.appendChild(
        this.el('div', 'hint', 'Championship: free practice, then a race, on each circuit in turn (starting with the one selected). Points as in F1. Laps below = race length.'),
      );
    }
    panel.appendChild(
      this.slider(
        c.rounds > 0 ? 'Race laps' : 'Laps',
        'lobby-laps',
        c.rounds > 0 || net ? 1 : 0,
        20,
        c.rounds > 0 || net ? Math.max(1, c.laps) : c.laps,
        (v) => (v === 0 ? 'Free practice' : `${v} laps`),
        (v) => (c.laps = v),
      ),
    );
    panel.appendChild(this.slider('Bots', 'lobby-bots', 0, net ? 6 : 11, c.bots, (v) => (v === 0 ? 'None' : `${v} bots`), (v) => (c.bots = v)));
    if (!net && !BOTS_READY) {
      const bi = this.root.querySelector<HTMLInputElement>('#lobby-bots') ?? panel.querySelector<HTMLInputElement>('#lobby-bots');
      if (bi) {
        bi.disabled = true;
        bi.parentElement?.querySelector('span')!.replaceChildren('coming next');
      }
    }
    {
      panel.appendChild(
        this.segment('Bot skill', 'lobby-diff', [['easy', 'Easy'], ['medium', 'Medium'], ['hard', 'Hard']], c.difficulty, (v) => {
          c.difficulty = v as Difficulty;
          this.render();
          this.changed();
        }),
      );
    }
    if (net) {
      panel.appendChild(this.el('div', 'hint', locked ? 'The host controls the settings and mods. Everybody races with exactly the same ones.' : 'You are the host: your settings and mods apply to every player in the room.'));
    }

    // Mods.
    panel.appendChild(this.el('label', 'lbl', 'Mods'));
    const mods = this.el('div', 'mods');
    mods.id = 'lobby-mods';
    for (const m of MODS) {
      const row = this.el('label', 'mod');
      const cb = this.el('input');
      cb.type = 'checkbox';
      cb.dataset.id = m.id;
      cb.checked = c.mods.includes(m.id);
      cb.addEventListener('change', () => {
        c.mods = c.mods.filter((x) => x !== m.id && !(cb.checked && m.conflicts?.includes(x)));
        if (cb.checked) c.mods.push(m.id);
        this.render();
        this.changed();
      });
      row.appendChild(cb);
      const t = this.el('span');
      t.appendChild(this.el('b', '', m.name));
      t.appendChild(this.el('small', '', ' ' + m.description));
      row.appendChild(t);
      mods.appendChild(row);
    }
    panel.appendChild(mods);

    const label = net ? (locked ? 'WAITING FOR HOST…' : net.running ? 'RACE IN PROGRESS…' : c.rounds > 0 ? 'START SERIES' : 'START RACE') : c.rounds > 0 ? 'START SERIES' : c.laps === 0 ? 'START PRACTICE' : 'START RACE';
    const start = this.el('button', 'start', label);
    start.id = 'lobby-start';
    if (net && (locked || net.running)) start.disabled = true;
    start.addEventListener('click', () => this.onStart(this.current));
    panel.appendChild(start);
    if (!net) {
      const watch = this.el('button', '', 'WATCH RACES · bet, earn, relax');
      watch.id = 'lobby-watch';
      watch.addEventListener('click', () => this.onWatch());
      panel.appendChild(watch);
    }
    panel.appendChild(this.el('div', 'hint', 'W/S throttle & brake · A/D steer · C camera · Esc back to lobby · H help'));
    root.appendChild(panel);
    if (locked) {
      for (const sel of ['#lobby-mode button', '#lobby-circuits button', '#lobby-mods input', '#lobby-laps', '#lobby-rounds', '#lobby-bots', '#lobby-diff button']) {
        for (const e of panel.querySelectorAll<HTMLButtonElement | HTMLInputElement>(sel)) e.disabled = true;
      }
    }
  }

  private multiplayerPanel(nameInput: HTMLInputElement): HTMLElement {
    const box = this.el('div', 'mp');
    box.id = 'lobby-mp';
    const net = this.net;
    if (!net) {
      box.appendChild(this.el('label', 'lbl', 'Multiplayer'));
      const row = this.el('div', 'mprow');
      const create = this.el('button', '', 'Create room');
      create.id = 'mp-create';
      create.addEventListener('click', () => this.onCreateRoom(this.config.name));
      const code = this.el('input');
      code.id = 'mp-code';
      code.placeholder = 'CODE';
      code.maxLength = 5;
      code.value = this.joinCode;
      code.autocomplete = 'off';
      code.addEventListener('input', () => {
        code.value = code.value.toUpperCase();
        this.joinCode = code.value;
      });
      code.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if (e.key === 'Enter') join.click();
      });
      const join = this.el('button', '', 'Join');
      join.id = 'mp-join';
      join.addEventListener('click', () => this.onJoinRoom(this.joinCode.trim(), this.config.name));
      row.append(create, code, join);
      box.appendChild(row);
      void nameInput;
    } else {
      const head = this.el('div', 'mphead');
      head.appendChild(this.el('span', '', 'ROOM'));
      const code = this.el('b', 'code', net.code);
      code.id = 'mp-room';
      head.appendChild(code);
      const leave = this.el('button', '', 'Leave');
      leave.id = 'mp-leave';
      leave.addEventListener('click', () => this.onLeaveRoom());
      head.appendChild(leave);
      box.appendChild(head);
      const list = this.el('div', 'mplist');
      list.id = 'mp-players';
      for (const p of net.players) {
        const tags = [p.index === net.host ? 'host' : '', p.index === net.you ? 'you' : ''].filter(Boolean).join(', ');
        list.appendChild(this.el('div', '', p.name + (tags ? `  (${tags})` : '')));
      }
      box.appendChild(list);
      box.appendChild(this.el('div', 'hint', 'Share the code. Others can join until the race starts.'));
    }
    if (this.netMessage) {
      const m = this.el('div', 'mperr', this.netMessage);
      m.id = 'mp-msg';
      box.appendChild(m);
    }
    return box;
  }

  private segment(label: string, id: string, options: [string, string][], value: string, onPick: (v: string) => void): HTMLElement {
    const row = this.el('div', 'row');
    row.appendChild(this.el('label', '', label));
    const seg = this.el('div', 'seg');
    seg.id = id;
    for (const [v, text] of options) {
      const b = this.el('button', v === value ? 'on' : '', text);
      b.dataset.value = v;
      b.addEventListener('click', () => onPick(v));
      seg.appendChild(b);
    }
    row.appendChild(seg);
    return row;
  }

  private slider(label: string, id: string, min: number, max: number, value: number, fmt: (v: number) => string, set: (v: number) => void): HTMLElement {
    const row = this.el('div', 'row');
    row.appendChild(this.el('label', '', label));
    const wrap = this.el('div', 'slider');
    const input = this.el('input');
    input.type = 'range';
    input.id = id;
    input.min = String(min);
    input.max = String(max);
    input.value = String(value);
    const out = this.el('span', '', fmt(value));
    input.addEventListener('input', () => {
      const v = Number(input.value);
      set(v);
      out.textContent = fmt(v);
      const start = this.doc.getElementById('lobby-start');
      if (start && id === 'lobby-laps' && this.config.rounds === 0) start.textContent = v === 0 ? 'START PRACTICE' : 'START RACE';
    });
    input.addEventListener('keydown', (e) => e.stopPropagation());
    input.addEventListener('change', () => this.changed());
    wrap.append(input, out);
    row.appendChild(wrap);
    return row;
  }
}
