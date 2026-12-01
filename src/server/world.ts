import { CIRCUITS, circuitById } from '../tracks/circuits';
import { CAR_FIELDS } from '../watch/feed';
import type { CommentaryLine } from '../watch/commentary';
import { BotChannel, LiveChannel, type Channel, type ChannelMeta, type SettleResult } from './channel';
import { Social, type AccountStorage } from './social';

export type Send = (id: number, msg: Record<string, unknown>) => void;

export interface Player {
  id: number;
  name: string;
  subs: Set<string>;
}

export type BroadcastCam = 'main' | 'onboard' | 'heli' | 'pit';

/** What the BROADCAST channel is showing right now: which race, which camera, which car. */
export interface BroadcastState {
  ch: string;
  cam: BroadcastCam;
  focus: number;
}

const SNAP_EVERY = 2; // ticks between snapshots (tick = 1/30 s → 15 Hz)
const MAX_LIVE = 8;

/**
 * The shared world: several race channels running at once (server-simulated bot races plus races streamed in by players),
 * betting on them, commentary, and the auto-director channel. Transport-agnostic: give it a `send` and call `message`/`tick`.
 */
export class World {
  readonly players = new Map<number, Player>();
  readonly channels = new Map<string, Channel>();
  broadcast: BroadcastState | null = null;
  private tickNo = 0;
  private bcClock = 0;
  private bcHold = 0;
  private clock = 0;
  readonly social: Social;

  constructor(
    protected readonly send: Send,
    opts: { botChannels?: number; storage?: AccountStorage } = {},
  ) {
    this.social = new Social(send, opts.storage);
    const n = opts.botChannels ?? 3;
    const ids = CIRCUITS.map((c) => c.id);
    for (let i = 0; i < n; i++) {
      // Different circuits and start offsets so the channels are never in the same phase.
      const rot = [...ids.slice(i % ids.length), ...ids.slice(0, i % ids.length)];
      const ch = new BotChannel(`w${i + 1}`, `WORLD FEED ${i + 1}`, rot, { gridSeconds: 25 + i * 17 });
      this.addChannel(ch);
      // Pre-run so channels are mid-programme, not all on the grid at server start.
      const warm = [0, 38, 95][i % 3];
      for (let t = 0; t < warm; t++) ch.step(1);
    }
  }

  private addChannel(ch: Channel): void {
    this.channels.set(ch.id, ch);
    ch.onSettle = (pid, r) => this.send(pid, { type: 'settled', ...r });
    ch.onNewRace = () => this.broadcastMeta(ch);
    ch.onLine = (line) => this.sendLine(ch, line);
  }

  channelList(): ChannelMeta[] {
    return [...this.channels.values()].map((c) => c.meta());
  }

  private everyone(msg: Record<string, unknown>): void {
    for (const p of this.players.values()) this.send(p.id, msg);
  }

  private broadcastMeta(ch: Channel): void {
    this.everyone({ type: 'meta', channel: ch.meta() });
  }

  private sendLine(ch: Channel, line: CommentaryLine): void {
    for (const p of this.players.values()) if (p.subs.has(ch.id) || (p.subs.has('bc') && this.broadcast?.ch === ch.id)) this.send(p.id, { type: 'line', ch: ch.id, line });
  }

  // ---------------------------------------------------------------- connection lifecycle
  connect(id: number): void {
    this.players.set(id, { id, name: `Guest ${id}`, subs: new Set() });
    this.social.connect(id, `Guest ${id}`);
    // No identity yet: the person's number and address are assigned when their `hello` (with their client id) arrives.
    this.send(id, { type: 'welcome', you: id, name: `Guest ${id}`, phone: '', address: '', inbox: [], channels: this.channelList(), broadcast: this.broadcast });
  }

  private welcome(p: Player, cid: unknown): void {
    const who = this.social.hello(p.id, p.name, cid);
    p.name = who.name;
    this.send(p.id, { type: 'welcome', you: p.id, name: p.name, phone: who.phone, address: who.address, inbox: who.inbox, channels: this.channelList(), broadcast: this.broadcast });
  }

  disconnect(id: number): void {
    this.social.disconnect(id);
    this.players.delete(id);
    const live = this.channels.get(`live:${id}`);
    if (live instanceof LiveChannel) live.close();
  }

  message(id: number, m: Record<string, unknown>): void {
    const p = this.players.get(id);
    if (!p || typeof m.type !== 'string') return;
    switch (m.type) {
      case 'hello': {
        if (typeof m.name === 'string') p.name = cleanName(m.name) || p.name;
        this.welcome(p, m.cid);
        break;
      }
      case 'sub':
        if (typeof m.ch === 'string' && (m.ch === 'bc' || this.channels.has(m.ch))) {
          p.subs.add(m.ch);
          const ch = this.channels.get(m.ch === 'bc' ? (this.broadcast?.ch ?? '') : m.ch);
          if (ch) this.send(id, ch.snapshot());
          if (m.ch === 'bc') this.send(id, { type: 'bc', ...this.broadcast });
        }
        break;
      case 'unsub':
        if (typeof m.ch === 'string') p.subs.delete(m.ch);
        break;
      case 'bet':
        this.bet(p, m);
        break;
      case 'feedStart':
        this.feedStart(p, m);
        break;
      case 'feed': {
        const ch = this.channels.get(`live:${id}`);
        if (ch instanceof LiveChannel && Array.isArray(m.cars) && typeof m.ph === 'number' && typeof m.rt === 'number') {
          const cars = (m.cars as unknown[]).slice(0, 12).filter((c): c is number[] => Array.isArray(c) && c.length === CAR_FIELDS.length && c.every((n) => typeof n === 'number'));
          if (cars.length > 0) ch.feed(m.ph, m.rt, cars);
        }
        break;
      }
      case 'place':
        this.social.setPlace(id, m.place);
        break;
      case 'pos':
        this.social.setPos(id, m);
        break;
      case 'home':
        this.social.publishHome(id, m.home);
        break;
      case 'visit':
        this.social.visit(id, m.address);
        break;
      case 'dir':
        this.social.directory(id);
        break;
      case 'text':
        this.social.text(id, m);
        break;
      case 'tv':
        this.social.tvMessage(id, m);
        break;
      case 'feedEnd': {
        const ch = this.channels.get(`live:${id}`);
        if (ch instanceof LiveChannel) ch.close();
        break;
      }
    }
  }

  private bet(p: Player, m: Record<string, unknown>): void {
    const ch = typeof m.ch === 'string' ? this.channels.get(m.ch) : undefined;
    if (!ch) return this.send(p.id, { type: 'betErr', ch: m.ch, error: 'No such channel' });
    if (typeof m.runner !== 'number' || typeof m.stake !== 'number' || typeof m.balance !== 'number') return this.send(p.id, { type: 'betErr', ch: ch.id, error: 'Bad bet' });
    const r = ch.placeBet(p.id, m.runner, Math.floor(m.stake), m.balance);
    if (typeof r === 'string') this.send(p.id, { type: 'betErr', ch: ch.id, error: r });
    else this.send(p.id, { type: 'betOk', ch: ch.id, rn: ch.rn, bet: r });
  }

  private feedStart(p: Player, m: Record<string, unknown>): void {
    const names = Array.isArray(m.names) ? (m.names as unknown[]).slice(0, 12).filter((n): n is string => typeof n === 'string').map(cleanName) : [];
    const laps = typeof m.laps === 'number' ? Math.max(1, Math.min(50, Math.floor(m.laps))) : 3;
    if (names.length < 1 || typeof m.circuit !== 'string' || !CIRCUITS.some((c) => c.id === m.circuit)) return;
    const humans = Array.isArray(m.humans) ? (m.humans as unknown[]).filter((n): n is number => typeof n === 'number') : [];
    const id = `live:${p.id}`;
    const old = this.channels.get(id);
    if (old instanceof LiveChannel) {
      old.close();
      this.channels.delete(id);
      this.everyone({ type: 'gone', ch: id });
    }
    if ([...this.channels.values()].filter((c) => c.kind === 'live').length >= MAX_LIVE) return;
    const title = `LIVE · ${p.name} · ${circuitById(m.circuit).name}`;
    const ch = new LiveChannel(id, title, { circuit: m.circuit, laps, names, humans });
    this.addChannel(ch);
    this.broadcastMeta(ch);
  }

  // ---------------------------------------------------------------- simulation
  tick(dt: number): void {
    this.clock += dt;
    this.tickNo++;
    this.social.tick(dt);
    for (const ch of this.channels.values()) ch.step(dt);
    // Drop closed live channels one tick after their settle messages went out.
    for (const [id, ch] of this.channels) {
      if (ch instanceof LiveChannel && ch.closed) {
        this.channels.delete(id);
        this.everyone({ type: 'gone', ch: id });
        if (this.broadcast?.ch === id) this.broadcast = null;
      }
    }
    this.bcClock += dt;
    if (this.bcClock >= 1) {
      this.bcClock = 0;
      this.directBroadcast();
    }
    if (this.tickNo % SNAP_EVERY === 0) this.sendSnaps();
  }

  private sendSnaps(): void {
    const cache = new Map<string, Record<string, unknown>>();
    const snap = (id: string) => {
      let s = cache.get(id);
      if (!s) {
        const ch = this.channels.get(id);
        if (!ch) return null;
        s = ch.snapshot();
        cache.set(id, s);
      }
      return s;
    };
    for (const p of this.players.values()) {
      const wanted = new Set<string>();
      for (const sub of p.subs) wanted.add(sub === 'bc' ? (this.broadcast?.ch ?? '') : sub);
      for (const id of wanted) {
        const s = snap(id);
        if (s) this.send(p.id, s);
      }
    }
  }

  // ---------------------------------------------------------------- the broadcast channel
  /** Score how worth watching a race is right now. Human drivers and close battles score high. */
  static interest(ch: Channel): number {
    const race = ch.race;
    const st = race.standings();
    let score = ch.phase === 1 ? 5 : ch.phase === 0 ? (ch.gridLeft < 8 ? 6 : 1) : 2;
    if (ch.humans.length) score += 60;
    if (ch.phase === 1) {
      const lead = st[0];
      if (lead && lead.lapsDone >= race.config.laps - 1) score += 10;
      let battle = 0;
      for (let i = 0; i < Math.min(st.length - 1, 6); i++) {
        if (st[i].finished || st[i].retired || st[i + 1].retired) continue;
        const gap = race.gapAhead(st[i + 1], st[i]);
        battle += Math.max(0, 1.5 - gap) * 6 * (1 - i * 0.12);
      }
      score += Math.min(25, battle);
      if (st.some((r) => r.plan.pitPhase === 'servicing')) score += 3;
    }
    return score;
  }

  /** Best camera for the action: pit cam for a stop, heli at the start, trackside for battles, otherwise a rotating mix. */
  static pickCamera(ch: Channel, clock: number): { cam: BroadcastCam; focus: number } {
    const race = ch.race;
    const st = race.standings().filter((r) => !r.retired);
    const lead = st[0] ?? race.racers[0];
    const pit = st.slice(0, 8).find((r) => r.plan.pitPhase === 'servicing');
    if (pit) return { cam: 'pit', focus: pit.id };
    if (ch.phase === 0 || race.raceTime < 18) return { cam: 'heli', focus: lead.id };
    let best = 1;
    let pick = lead;
    for (let i = 0; i < Math.min(st.length - 1, 6); i++) {
      if (st[i].finished) continue;
      const gap = race.gapAhead(st[i + 1], st[i]);
      if (gap < best) {
        best = gap;
        pick = st[i + 1];
      }
    }
    if (best < 0.8) return { cam: Math.floor(clock / 9) % 3 === 2 ? 'onboard' : 'main', focus: pick.id };
    const humans = ch.humans.map((i) => race.racers[i]).filter((r) => r && !r.retired);
    const focus = humans.length ? humans[Math.floor(clock / 14) % humans.length].id : lead.id;
    const cycle = ['main', 'main', 'heli', 'onboard'] as const;
    return { cam: cycle[Math.floor(clock / 8) % cycle.length], focus };
  }

  private directBroadcast(): void {
    this.bcHold -= 1;
    let best: Channel | null = null;
    let bestScore = -1;
    const cur = this.broadcast?.ch;
    let curScore = -1;
    for (const ch of this.channels.values()) {
      if (ch instanceof LiveChannel && ch.closed) continue;
      const base = World.interest(ch);
      if (ch.id === cur) curScore = base;
      const s = base + (ch.id === cur ? 8 : 0);
      if (s > bestScore) {
        bestScore = s;
        best = ch;
      }
    }
    if (!best) return;
    // Hold the same race for at least 10 s, unless something much more interesting (a person's race) turns up.
    const holding = !!cur && this.channels.has(cur) && this.bcHold > 0 && bestScore - curScore < 30;
    const target = holding ? this.channels.get(cur!)! : best;
    if (target.id !== cur) this.bcHold = 10;
    const cam = World.pickCamera(target, this.clock);
    const next: BroadcastState = { ch: target.id, cam: cam.cam, focus: cam.focus };
    const changed = !this.broadcast || this.broadcast.ch !== next.ch || this.broadcast.cam !== next.cam || this.broadcast.focus !== next.focus;
    this.broadcast = next;
    if (changed) for (const p of this.players.values()) if (p.subs.has('bc')) this.send(p.id, { type: 'bc', ...next });
  }

  /** Persist accounts (phone numbers, homes, texts). */
  save(): void {
    this.social.save();
  }
}

function cleanName(s: string): string {
  return s.replace(/[^\p{L}\p{N} _.'-]/gu, '').trim().slice(0, 20);
}

export type { SettleResult };
