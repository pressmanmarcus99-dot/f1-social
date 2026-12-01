export interface HudState {
  speedKmh: number;
  gear: number;
  rpm: number;
  redline: number;
  manual: boolean;
  camera: string;
  offTrack: boolean;
  muted: boolean;
  /** Tyre wear 0..1 per wheel (FL, FR, RL, RR) and durability 0..1. */
  tireWear?: ArrayLike<number>;
  durability?: number;
  boost?: number | null;
  mode?: string;
  message?: string;
}

/** Minimal driving HUD (speed, gear, rev bar). DOM only; the game never reads from it. */
export class Hud {
  private readonly speed: HTMLElement;
  private readonly gear: HTMLElement;
  private readonly rpmFill: HTMLElement;
  private readonly mode: HTMLElement;
  private readonly cam: HTMLElement;
  private readonly warn: HTMLElement;
  private readonly help: HTMLElement;
  private readonly banner: HTMLElement;
  private last = '';
  private readonly tyres: HTMLElement[];
  private readonly durFill: HTMLElement;
  private readonly boostWrap: HTMLElement;
  private readonly boostFill: HTMLElement;
  private readonly message: HTMLElement;
  private readonly container: HTMLElement;

  constructor(doc: Document) {
    const el = (id: string): HTMLElement => {
      const e = doc.getElementById(id);
      if (!e) throw new Error(`Missing #${id} element in index.html`);
      return e;
    };
    this.speed = el('hud-speed');
    this.gear = el('hud-gear');
    this.rpmFill = el('hud-rpm-fill');
    this.mode = el('hud-mode');
    this.cam = el('hud-cam');
    this.warn = el('hud-warn');
    this.help = el('help');
    this.banner = el('banner');
    this.tyres = ['fl', 'fr', 'rl', 'rr'].map((k) => el(`hud-tyre-${k}`));
    this.durFill = el('hud-dur-fill');
    this.boostWrap = el('hud-boost');
    this.boostFill = el('hud-boost-fill');
    this.message = el('hud-message');
    this.container = el('hud');
  }

  setVisible(v: boolean): void {
    this.container.style.display = v ? '' : 'none';
    this.help.style.display = v ? '' : 'none';
  }

  update(s: HudState): void {
    const speed = Math.round(s.speedKmh);
    const gear = s.gear < 0 ? 'R' : String(s.gear);
    const rpmPct = Math.round(Math.min(1, s.rpm / s.redline) * 100);
    const wear = s.tireWear ? Array.from(s.tireWear, (w) => Math.round(w * 50)) : [0, 0, 0, 0];
    const dur = Math.round((s.durability ?? 1) * 50);
    const boost = s.boost == null ? -1 : Math.round(s.boost * 50);
    const key = `${speed}|${gear}|${rpmPct}|${s.manual}|${s.camera}|${s.offTrack}|${s.muted}|${wear}|${dur}|${boost}|${s.mode}|${s.message}`;
    if (key === this.last) return;
    this.last = key;
    this.speed.textContent = String(speed);
    this.gear.textContent = gear;
    this.rpmFill.style.width = `${rpmPct}%`;
    this.rpmFill.classList.toggle('hot', rpmPct >= 94);
    this.mode.textContent = s.manual ? 'MANUAL' : 'AUTO';
    this.cam.textContent = s.camera.toUpperCase() + (s.muted ? '  ·  MUTED' : '');
    this.warn.style.visibility = s.offTrack ? 'visible' : 'hidden';
    wear.forEach((w, i) => {
      const life = 1 - w / 50;
      const t = this.tyres[i];
      t.style.setProperty('--life', `${Math.round(life * 100)}%`);
      t.style.setProperty('--col', life > 0.6 ? '#35d07f' : life > 0.3 ? '#f0c020' : '#ff3b30');
      t.title = `Tyre ${Math.round(life * 100)}%`;
    });
    const d = dur / 50;
    this.durFill.style.width = `${Math.round(d * 100)}%`;
    this.durFill.style.background = d > 0.6 ? '#35d07f' : d > 0.3 ? '#f0c020' : '#ff3b30';
    this.boostWrap.style.display = boost < 0 ? 'none' : 'block';
    this.boostFill.style.width = `${Math.max(0, boost) * 2}%`;
    this.message.textContent = s.message ?? '';
  }

  toggleHelp(): void {
    this.help.classList.toggle('hidden');
  }

  showError(message: string): void {
    this.banner.textContent = message;
    this.banner.style.display = 'block';
  }
}
