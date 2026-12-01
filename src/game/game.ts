import { EngineAudio } from '../audio/engineAudio';
import { CameraRig, type CameraMode, type CarPose } from '../cameras/cameraRig';
import { FixedTimestepLoop } from '../core/loop';
import { clamp, lerp } from '../core/math';
import {
  mat4Identity,
  mat4LookAt,
  mat4Multiply,
  mat4Perspective,
  mat4RotationX,
  mat4RotationY,
  mat4RotationZ,
  mat4Translation,
  type Mat4,
} from '../engine/mat4';
import { Renderer, type GpuMesh } from '../engine/renderer';
import { InputManager } from '../input/manager';
import type { GamepadLike } from '../input/types';
import { lerpSnapshot, type Vehicle } from '../physics/vehicle';
import { Track } from '../tracks/track';
import { CIRCUITS, circuitById } from '../tracks/circuits';
import type { Hud } from '../ui/hud';
import type { Lobby } from '../ui/lobby';
import { RaceHud, formatTime, type ResultRow, type TowerRow } from '../ui/raceHud';
import { Series } from './series';
import { DEFAULT_CONFIG, type RaceConfig, type SessionRules } from './config';
import { Race, type NetSetup, type RenderState, type Racer } from './race';
import { NetClient } from '../net/client';
import { appliedHash, type NetPlayer, type RoomConfig, type ServerMsg } from '../net/protocol';
import { FORMULA_CAR } from '../vehicles/formulaCar';
import { buildCarModel, type CarMeshData } from '../world/carModel';
import { buildCircuit } from '../world/circuitMesh';
import { buildClouds, buildMountains, buildSkyDome } from '../world/sky';
import { buildCrewMember, buildJack, buildLollipop } from '../world/pitCrew';
import { pitAnimation } from './pit';
import { WatchMode } from '../watch/watchMode';
import { WorldClient } from '../net/worldClient';
import { encodeCars } from '../watch/feed';
import { prizeFor } from '../watch/odds';

import { NET_VERSION as NET_VERSION_VALUE } from '../net/protocol';

const SIM_DT = 1 / 120;
const FAR = 4800;

interface LoadedCircuit {
  track: Track;
  terrain: GpuMesh;
  surface: GpuMesh;
  decals: GpuMesh;
  walls: GpuMesh;
  scenery: GpuMesh;
}

export interface GameTelemetry {
  speedKmh: number;
  gear: number;
  rpm: number;
  x: number;
  y: number;
  heading: number;
  yawRate: number;
  gLat: number;
  gLong: number;
  throttle: number;
  brake: number;
  steer: number;
  trackS: number;
  offset: number;
  surface: string;
  camera: CameraMode;
  manual: boolean;
  impacts: number;
  durability: number;
  tireWear: number;
  inLobby: boolean;
  lap: number;
  position: number;
  racers: number;
  raceState: string;
  pitPhase: string;
  lastImpactSpeed: number;
  simTime: number;
  frames: number;
  fps: number;
  drawCalls: number;
}

/** Wires the race simulation (physics, bots, track, cameras) to the WebGL renderer, HUD and audio. */
export class Game {
  readonly renderer: Renderer;
  readonly input = new InputManager();
  cameras!: CameraRig;
  readonly audio = new EngineAudio();
  private readonly loop = new FixedTimestepLoop(SIM_DT);
  private readonly raceHud: RaceHud;

  private readonly sky: { sky: GpuMesh; mountains: GpuMesh; clouds: GpuMesh };
  private readonly circuitCache = new Map<string, LoadedCircuit>();
  private circuit!: LoadedCircuit;
  private readonly carModel: CarMeshData;
  private readonly wheelMeshes: { front: GpuMesh; rear: GpuMesh; steering: GpuMesh; shadow: GpuMesh };
  private readonly bodyMeshes = new Map<string, GpuMesh>();
  private readonly crewMeshes = new Map<number, GpuMesh>();
  private readonly pitProps: { jack: GpuMesh; stop: GpuMesh; go: GpuMesh };

  race!: Race;
  alpha = 0;
  private last = 0;
  private running = false;
  private paused = false;
  private frames = 0;
  private fpsAccum = 0;
  private fpsFrames = 0;
  fps = 0;
  private surfaceName = 'asphalt';
  private latest = { throttle: 0, brake: 0, steer: 0 };
  private resolutionScale: number;
  /** Extra render-scale multiplier (the Watch-mode TV renders at its own resolution). */
  extraScale = 1;
  watch!: WatchMode;
  world!: WorldClient;
  private feedAcc = 0;
  private feeding = false;
  private feedDone = 0;
  config: RaceConfig = { ...DEFAULT_CONFIG };
  inLobby = true;
  private boostHeld = false;
  private orbit = 0;
  private flash = '';
  private flashUntil = 0;
  private finishAt = -1;
  private hudTimer = 0;
  private specTarget: Racer | null = null;
  private specManual = false;
  series: Series | null = null;
  private seriesConfig: RaceConfig | null = null;
  /** Multiplayer room this client is in (null when playing offline). */
  netRoom: { client: NetClient; code: string; you: number; host: number; players: NetPlayer[]; running: boolean } | null = null;
  private netClient: NetClient | null = null;
  private netSendAcc = 0;
  /** Last message shown in the lobby's multiplayer box (errors, disconnects). */
  netNotice = '';
  private netRoomConfig: RoomConfig | null = null;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly hud: Hud,
    private readonly lobby: Lobby,
  ) {
    this.renderer = new Renderer(canvas);
    const params = new URLSearchParams(window.location.search);
    this.resolutionScale = clamp(Number(params.get('scale') ?? 1) || 1, 0.25, 2);
    const r = this.renderer;

    this.carModel = buildCarModel(FORMULA_CAR);
    this.sky = {
      sky: r.createMesh(buildSkyDome(r.env.sunDir)),
      mountains: r.createMesh(buildMountains()),
      clouds: r.createMesh(buildClouds()),
    };
    this.wheelMeshes = {
      front: r.createMesh(this.carModel.frontWheel),
      rear: r.createMesh(this.carModel.rearWheel),
      steering: r.createMesh(this.carModel.steeringWheel),
      shadow: r.createMesh(this.carModel.shadow),
    };
    this.pitProps = { jack: r.createMesh(buildJack()), stop: r.createMesh(buildLollipop(false)), go: r.createMesh(buildLollipop(true)) };
    this.world = new WorldClient((id) => this.ensureCircuit(id).track);
    this.watch = new WatchMode(this);
    this.watch.onExit = () => this.openLobby();
    this.lobby.onWatch = () => {
      this.lobby.hide();
      this.watch.open();
    };
    this.raceHud = new RaceHud(document);
    this.raceHud.onResultsClose = () => this.resultsClosed();

    this.input.keyboard.attach(window);
    this.attachExtraKeys();
    this.lobby.onStart = (c) => (this.netRoom ? this.netStart(c) : c.rounds > 0 ? this.startSeries(c) : this.startSession(c));
    this.lobby.onCreateRoom = (name) => void this.netConnect({ type: 'create', name });
    this.lobby.onJoinRoom = (code, name) => void this.netConnect({ type: 'join', code, name });
    this.lobby.onLeaveRoom = () => this.netLeave();
    this.lobby.onConfigChange = (c) => this.netClient?.send({ type: 'config', config: c });
    this.lobby.onPreview = (c) => this.previewCircuit(c);
    this.lobby.setCircuits(CIRCUITS.map((c) => ({ id: c.id, name: c.name, blurb: c.blurb ?? '' })));
    this.config = this.lobby.current;
    this.loadCircuit(this.config.circuit);
    this.openLobby();
    void this.world.connect(this.config.name);
    this.renderer.resize(this.resolutionScale);
    window.addEventListener('resize', () => this.renderer.resize(this.resolutionScale));
  }

  get track(): Track {
    return this.circuit.track;
  }
  get vehicle(): Vehicle {
    return this.race.player.vehicle;
  }
  get rules(): SessionRules {
    return this.race.rules;
  }

  /** True once the player has taken the flag: the camera follows the other cars until the race is over. */
  get spectating(): boolean {
    return !this.inLobby && this.race.state === 'finished';
  }

  /** The car the camera follows. */
  private get focus(): Racer {
    if (!this.spectating) return this.race.player;
    const st = this.race.standings();
    if (!this.specManual || !this.specTarget || !st.includes(this.specTarget)) {
      // Auto: follow the best-placed car that has not finished yet (the next one over the line), else the winner.
      const next = st.find((r) => !r.finished && !r.retired && !r.isPlayer);
      this.specTarget = next ?? st[0];
    }
    return this.specTarget;
  }

  private cycleSpectate(dir: number): void {
    const st = this.race.standings();
    const i = Math.max(0, st.indexOf(this.focus));
    this.specTarget = st[(i + dir + st.length) % st.length];
    this.specManual = true;
  }

  private showResultsNow(): void {
    if (this.raceHud.resultsVisible) return;
    this.finishAt = performance.now();
    this.updateRaceHud();
  }

  // ------------------------------------------------------------------ circuits
  /** Build (once) and return a circuit's track and meshes without making it the current circuit. */
  ensureCircuit(id: string): LoadedCircuit {
    let c = this.circuitCache.get(id);
    if (!c) {
      const def = circuitById(id);
      const track = new Track(def);
      const m = buildCircuit(track);
      const r = this.renderer;
      c = {
        track,
        terrain: r.createMesh(m.terrain),
        surface: r.createMesh(m.surface),
        decals: r.createMesh(m.decals),
        walls: r.createMesh(m.walls),
        scenery: r.createMesh(m.scenery),
      };
      this.circuitCache.set(id, c);
    }
    return c;
  }

  loadCircuit(id: string): void {
    const c = this.ensureCircuit(id);
    this.circuit = c;
    const mode = this.cameras?.mode ?? 'chase';
    this.cameras = new CameraRig(c.track, mode);
  }

  private bodyMeshFor(racer: Racer): GpuMesh {
    const key = racer.isPlayer ? 'player' : `${racer.livery.body}`;
    let m = this.bodyMeshes.get(key);
    if (!m) {
      m = this.renderer.createMesh(buildCarModel(FORMULA_CAR, racer.livery).body);
      this.bodyMeshes.set(key, m);
    }
    return m;
  }

  /** Lobby: show the chosen circuit with the player's car on the grid. */
  private previewCircuit(config: RaceConfig): void {
    this.loadCircuit(config.circuit);
    this.race = new Race(this.track, { ...config, bots: 0, laps: 0 });
    this.alpha = 1;
  }

  // ------------------------------------------------------------------ control
  /** Begin a session with the lobby's settings. */
  startSession(config: RaceConfig, inSeries = false, net?: NetSetup): void {
    if (!inSeries) {
      this.series = null;
      this.seriesConfig = null;
    }
    this.config = config;
    this.loadCircuit(config.circuit);
    this.race = new Race(this.track, config, net);
    const race = this.race;
    race.events.onImpact = (r, speed) => {
      if (r.isPlayer) this.audio.impact(speed);
    };
    race.events.onLap = (r, t) => {
      if (r.isPlayer) this.say(`LAP ${formatTime(t)}${r.bestLap === t ? '  BEST' : ''}`, 2.5);
    };
    race.events.onPit = (r, what) => {
      if (r.isPlayer && what === 'done') this.say('GO GO GO', 1.8);
    };
    race.events.onFinish = (r, place) => {
      if (r.isPlayer) {
        // Racing pays: prize money goes to the Watch-mode wallet (real races only, not practice).
        const prize = config.laps > 0 ? prizeFor(place, race.racers.length) : 0;
        if (prize > 0) {
          this.watch.wallet.add(prize);
          this.watch.wallet.data.stats.raceEarnings += prize;
          if (place === 1) this.watch.wallet.data.stats.raceWins++;
          this.watch.wallet.save();
        }
        this.say(`FINISH  P${place}${prize > 0 ? `  +$${prize}` : ''}`, 4);
      }
    };
    this.startFeed(config, net);
    this.finishAt = -1;
    this.specTarget = null;
    this.specManual = false;
    this.boostHeld = false;
    this.alpha = 1;
    this.inLobby = false;
    this.lobby.hide();
    this.raceHud.hideResults();
    this.hud.setVisible(true);
    this.raceHud.setVisible(true);
    this.loop.simTime = 0;
  }

  /** Real races are streamed to the shared world so other people can watch them live (stands, TV, betting). */
  private startFeed(config: RaceConfig, net?: NetSetup): void {
    this.endFeed();
    if (config.laps <= 0 || !this.world.live || (net && !net.isHost)) return;
    const race = this.race;
    this.world.setName(config.name);
    const humans = net ? net.names.map((_, i) => i) : [race.racers.indexOf(race.player)];
    this.world.feedStart(config.circuit, config.laps, race.racers.map((r) => r.name), humans);
    this.feeding = true;
    this.feedAcc = 0;
    this.feedDone = 0;
  }

  private endFeed(): void {
    if (!this.feeding) return;
    this.feeding = false;
    this.world.feedEnd();
  }

  private pumpFeed(dt: number): void {
    if (!this.feeding) return;
    const race = this.race;
    this.feedAcc += dt;
    if (this.feedAcc < 0.1) return;
    this.feedAcc = 0;
    const ph = race.waiting || race.state === 'countdown' ? 0 : race.allDone ? 2 : 1;
    this.world.feed(ph, race.raceTime, encodeCars(race));
    if (race.allDone && (this.feedDone += 0.1) > 4) this.endFeed();
  }

  // ------------------------------------------------------------------ series
  /** Begin a championship: practice on the first circuit, then a race, and so on. */
  startSeries(config: RaceConfig): void {
    const first = Math.max(0, CIRCUITS.findIndex((c) => c.id === config.circuit));
    const circuits = Array.from({ length: config.rounds }, (_, i) => CIRCUITS[(first + i) % CIRCUITS.length].id);
    this.series = new Series(circuits);
    this.seriesConfig = { ...config };
    this.startSeriesPractice();
  }

  private startSeriesPractice(): void {
    const s = this.series!;
    const cfg = this.seriesConfig!;
    this.startSession({ ...cfg, circuit: s.circuit, laps: 0, bots: 0, rounds: cfg.rounds }, true);
    this.say(`ROUND ${s.index + 1}/${s.rounds}  PRACTICE`, 3);
  }

  private startSeriesRace(): void {
    const s = this.series!;
    const cfg = this.seriesConfig!;
    s.startRace();
    this.startSession({ ...cfg, circuit: s.circuit, laps: cfg.laps > 0 ? cfg.laps : 3, rounds: cfg.rounds }, true);
  }

  private get seriesPractice(): boolean {
    return !!this.series && this.series.phase === 'practice' && !this.inLobby;
  }

  /** Called when the results screen's button is pressed. */
  private resultsClosed(): void {
    const s = this.series;
    if (!s) {
      this.openLobby();
      return;
    }
    if (this.netRoom) {
      // Online championship: the last results go back to the lobby; otherwise only the host moves everybody on.
      if (s.isLast) this.openLobby();
      else if (this.netHost) {
        s.advance();
        this.netClient?.send({ type: 'start', session: { circuit: s.circuit, laps: 0 } });
      }
      return;
    }
    s.advance();
    if (s.phase === 'done') {
      this.openLobby();
      return;
    }
    this.startSeriesPractice();
  }

  openLobby(): void {
    // Going back to the room lobby while a multiplayer race is on: tell the room (the others stop waiting for this car).
    if (this.netRoom && this.race?.net) this.netClient?.send({ type: 'lobby', end: !!this.series });
    this.endFeed();
    this.series = null;
    this.seriesConfig = null;
    this.inLobby = true;
    this.raceHud.hideResults();
    this.hud.setVisible(false);
    this.raceHud.setVisible(false);
    this.previewCircuit(this.lobby.current);
    this.pushLobbyNet();
    this.lobby.show();
  }

  // ------------------------------------------------------------------ multiplayer
  private pushLobbyNet(): void {
    const r = this.netRoom;
    this.lobby.setNet(r ? { code: r.code, you: r.you, host: r.host, players: r.players, running: r.running } : null, this.netNotice);
  }

  /** Connect to the relay and then create or join a room. */
  private async netConnect(first: { type: 'create' | 'join'; name: string; code?: string }): Promise<void> {
    this.netNotice = '';
    if (first.type === 'join' && !first.code) {
      this.netNotice = 'Enter a room code first';
      this.pushLobbyNet();
      return;
    }
    this.netClient?.close();
    const client = new NetClient();
    this.netClient = client;
    client.onMessage = (m) => this.netMessage(m);
    client.onClose = () => {
      if (this.netClient !== client) return;
      this.netClient = null;
      this.netRoom = null;
      this.netNotice = 'Disconnected from the game server';
      if (!this.inLobby && this.race.net) this.openLobby();
      else this.pushLobbyNet();
    };
    try {
      await client.connect();
    } catch (e) {
      this.netClient = null;
      this.netNotice = e instanceof Error ? e.message : 'Could not connect';
      this.pushLobbyNet();
      return;
    }
    client.send({ ...first, version: NET_VERSION_VALUE });
  }

  private netLeave(): void {
    this.netClient?.send({ type: 'leave' });
    const c = this.netClient;
    this.netClient = null;
    this.netRoom = null;
    this.netNotice = '';
    c?.close();
    this.pushLobbyNet();
  }

  /** Host: push the latest settings, then ask the server to start. */
  private netStart(c: RaceConfig): void {
    const r = this.netRoom;
    if (!r || r.you !== r.host || r.running) return;
    this.netClient?.send({ type: 'config', config: c });
    // A championship begins with a practice (laps 0) on the selected circuit.
    this.netClient?.send(c.rounds > 0 ? { type: 'start', session: { circuit: c.circuit, laps: 0 } } : { type: 'start' });
  }

  private get netHost(): boolean {
    return !!this.netRoom && this.netRoom.you === this.netRoom.host;
  }

  /** Championship, host only: leave practice and start the race for everybody. */
  private netNextRace(): void {
    const s = this.series;
    if (!s || !this.netHost) return;
    this.netClient?.send({ type: 'start', session: { circuit: s.circuit, laps: this.netRoomConfig?.laps || 3 } });
  }

  private netMessage(m: ServerMsg): void {
    switch (m.type) {
      case 'room': {
        this.netNotice = '';
        this.netRoom = { client: this.netClient!, code: m.code, you: m.you, host: m.host, players: m.players, running: m.running };
        this.netRoomConfig = m.config;
        this.lobby.applyRemote(m.config);
        if (this.inLobby) {
          this.previewCircuit(this.lobby.current);
          this.pushLobbyNet();
        }
        break;
      }
      case 'start':
        this.netBegin(m.config, m.players);
        break;
      case 'ready':
        if (this.race.net) {
          this.race.waiting = false;
          this.loop.simTime = 0;
        }
        break;
      case 'seriesEnd':
        this.series = null;
        this.seriesConfig = null;
        this.netNotice = 'A player left the championship';
        this.openLobby();
        break;
      case 'abort':
        this.netNotice = m.message;
        this.openLobby();
        break;
      case 'error':
        this.netNotice = m.message;
        if (this.inLobby) this.pushLobbyNet();
        break;
      case 'peerLeft':
        if (!this.inLobby && this.race.net) {
          this.say(`${this.race.racers[m.index]?.name ?? 'Player'} left`, 3);
          this.race.peerLeft(m.index);
        }
        break;
      case 'state':
        if (!this.inLobby && this.race.net) this.race.applyNetState(m.bot ?? m.from, m);
        break;
    }
  }

  /** The server started the race: build it with the room's settings and report what was actually applied. */
  private netBegin(rc: RoomConfig, players: NetPlayer[]): void {
    const r = this.netRoom;
    if (!r) return;
    const names: string[] = [];
    for (const p of players) names[p.index] = p.name;
    const config: RaceConfig = { ...rc, name: names[r.you] ?? 'Driver' };
    // Championship: every client tracks the same series from the sessions the host starts.
    if (rc.rounds > 0) {
      let s = this.series;
      if (!s) {
        const first = Math.max(0, CIRCUITS.findIndex((c) => c.id === rc.circuit));
        s = this.series = new Series(Array.from({ length: rc.rounds }, (_, i) => CIRCUITS[(first + i) % CIRCUITS.length].id));
      } else if (rc.laps > 0 && s.phase === 'practice') s.startRace();
      else if (rc.laps === 0 && s.phase === 'race') s.advance();
      this.seriesConfig = { ...config, laps: this.netRoomConfig?.laps || 3 };
    } else this.series = null;
    this.startSession(config, !!this.series, { localIndex: r.you, names, bots: rc.bots, isHost: r.you === r.host, hostIndex: r.host });
    if (this.series) this.say(this.series.phase === 'practice' ? `ROUND ${this.series.index + 1}/${this.series.rounds}  PRACTICE` : 'WAITING FOR PLAYERS…', 3);
    this.netSendAcc = 0;
    const v = this.race.player.vehicle;
    const rules = this.race.rules;
    this.netClient?.send({
      type: 'applied',
      hash: appliedHash(config, { grip: v.gripScale, power: v.powerScale, downforce: v.downforceScale, wear: v.wearScale, damage: rules.damageScale, collisions: rules.collisions, nitro: rules.nitro }),
    });
    this.say('WAITING FOR PLAYERS…', 5);
  }

  /** What the lobby/e2e tests can inspect about the room. */
  netInfo(): { code: string; you: number; host: number; players: string[]; running: boolean; waiting: boolean } | null {
    const r = this.netRoom;
    if (!r) return null;
    return { code: r.code, you: r.you, host: r.host, players: r.players.map((p) => p.name), running: r.running, waiting: !!this.race?.net && this.race.waiting };
  }

  private say(text: string, seconds: number): void {
    this.flash = text;
    this.flashUntil = performance.now() + seconds * 1000;
  }

  private attachExtraKeys(): void {
    window.addEventListener('keyup', (e) => {
      if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') this.boostHeld = false;
    });
    window.addEventListener('keydown', (e) => {
      this.audio.unlock();
      if (this.inLobby || this.watch.active) return;
      if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') this.boostHeld = true;
      if (e.repeat) return;
      switch (e.code) {
        case 'Escape':
          this.openLobby();
          break;
        case 'ArrowLeft':
        case 'ArrowRight':
        case 'Tab':
          if (this.spectating) {
            e.preventDefault();
            this.cycleSpectate(e.code === 'ArrowLeft' ? -1 : 1);
          }
          break;
        case 'Space':
          if (this.spectating) this.specManual = false;
          break;
        case 'Enter':
          if (this.spectating) this.showResultsNow();
          else if (this.seriesPractice) this.netRoom ? this.netNextRace() : this.startSeriesRace();
          break;
        case 'KeyR': {
          const p = this.race.player;
          if (this.race.state === 'countdown') break;
          if (p.vehicle.wrecked) p.vehicle.repair();
          if (e.shiftKey) this.race.placeOnGrid(p);
          else this.race.recover(p);
          break;
        }
        case 'KeyT':
          this.vehicle.powertrain.mode = this.vehicle.powertrain.mode === 'auto' ? 'manual' : 'auto';
          break;
        case 'KeyM':
          this.audio.setMuted(!this.audio.muted);
          break;
        case 'KeyH':
          this.hud.toggleHelp();
          break;
        case 'KeyP':
          this.paused = !this.paused;
          break;
        case 'Digit1':
          this.cameras.setMode('chase');
          break;
        case 'Digit2':
          this.cameras.setMode('cockpit');
          break;
        case 'Digit3':
          this.cameras.setMode('hood');
          break;
        case 'Digit4':
          this.cameras.setMode('tv');
          break;
      }
    });
    window.addEventListener('pointerdown', () => this.audio.unlock());
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    requestAnimationFrame(this.frame);
  }

  // ---------------------------------------------------------------- main loop
  private frame = (now: number): void => {
    if (!this.running) return;
    const dt = Math.min(0.1, Math.max(0, (now - this.last) / 1000));
    this.last = now;

    const pads = (navigator.getGamepads?.() ?? []) as ReadonlyArray<GamepadLike | null>;
    const input = this.input.update(dt, pads);
    if (input.cameraSwitch) this.cameras.cycle();
    this.latest = { throttle: input.throttle, brake: input.brake, steer: input.steer };

    if (this.watch.active) {
      this.watch.update(dt);
      this.watch.render(dt);
      this.hud.setVisible(false);
      this.raceHud.setVisible(false);
      this.frames++;
      requestAnimationFrame(this.frame);
      return;
    }
    if (!this.paused && !this.inLobby) {
      let first = true;
      this.alpha = this.loop.advance(dt, (step) => {
        this.simStep(step, first && input.shiftUp, first && input.shiftDown);
        first = false;
      });
    }

    this.render(dt);
    this.updateHudAndAudio(dt);

    this.frames++;
    this.fpsAccum += dt;
    this.fpsFrames++;
    if (this.fpsAccum >= 0.5) {
      this.fps = this.fpsFrames / this.fpsAccum;
      this.fpsAccum = 0;
      this.fpsFrames = 0;
    }
    requestAnimationFrame(this.frame);
  };

  private simStep(dt: number, shiftUp: boolean, shiftDown: boolean): void {
    if (this.race.net && !this.race.waiting) {
      this.netSendAcc += dt;
      if (this.netSendAcc >= 1 / 30) {
        this.netSendAcc = 0;
        this.netClient?.send({ type: 'state', ...this.race.netState() });
        // The host also simulates the bots and relays them as extra cars.
        if (this.netHost) for (const b of this.race.racers) if (!b.remote && !b.isPlayer) this.netClient?.send({ type: 'state', bot: b.id, ...this.race.netStateOf(b) });
      }
    }
    this.pumpFeed(dt);
    this.race.step(dt, {
      throttle: this.latest.throttle,
      brake: this.latest.brake,
      steer: this.latest.steer,
      shiftUp,
      shiftDown,
      boost: this.boostHeld,
    });
  }

  // ---------------------------------------------------------------- rendering
  private carMatrix(s: RenderState): Mat4 {
    const drop = (s.suspension[0] + s.suspension[1] + s.suspension[2] + s.suspension[3]) / 4;
    return mat4Multiply(
      mat4Multiply(mat4Translation(s.x, s.y, s.z - drop), mat4RotationZ(s.heading)),
      mat4Multiply(mat4RotationY(s.pitch), mat4RotationX(s.roll)),
    );
  }

  private drawRacer(racer: Racer, alpha: number): RenderState {
    const state: RenderState = { ...lerpSnapshot(racer.prev, racer.curr, alpha), z: lerp(racer.prev.z, racer.curr.z, alpha) };
    // Pit stop: the car is jacked up, wheels come off and go back on, and the crew works around it.
    const anim = racer.plan.pitPhase === 'servicing' ? pitAnimation(racer.pitTimer, racer.pitTotal) : null;
    if (anim) state.z += anim.lift * 0.12;
    const body = this.carMatrix(state);
    this.renderer.draw(this.bodyMeshFor(racer), body, { spec: 0.6 });
    if (anim) this.drawPitCrew(racer, state, anim, performance.now() / 1000);
    if (racer.isPlayer) {
      this.renderer.draw(this.wheelMeshes.steering, mat4Multiply(body, mat4Multiply(this.carModel.steeringMount, mat4RotationX(-state.steer * 4))), { spec: 0.2 });
    }
    const drop = (state.suspension[0] + state.suspension[1] + state.suspension[2] + state.suspension[3]) / 4;
    for (let i = 0; i < 4; i++) {
      if (anim && !anim.wheelOn[i]) continue;
      const pos = this.carModel.wheelPositions[i];
      let m = mat4Multiply(body, mat4Translation(pos[0], pos[1], pos[2] + drop));
      if (i < 2) m = mat4Multiply(m, mat4RotationZ(state.steer));
      m = mat4Multiply(m, mat4RotationY(state.wheelAngle[i] % (Math.PI * 2)));
      this.renderer.draw(i < 2 ? this.wheelMeshes.front : this.wheelMeshes.rear, m, { spec: 0.1 });
    }
    this.renderer.draw(this.wheelMeshes.shadow, mat4Multiply(mat4Translation(state.x, state.y, state.z + 0.04), mat4RotationZ(state.heading)), {
      alpha: 0.3,
      unlit: true,
      decal: true,
      doubleSided: true,
    });
    return state;
  }

  /** Crew members, jacks and carried wheels around a car being serviced. All placed in the car's own frame. */
  private drawPitCrew(racer: Racer, state: RenderState, a: ReturnType<typeof pitAnimation>, clock: number): void {
    if (a.crew <= 0) return;
    const r = this.renderer;
    let crew = this.crewMeshes.get(racer.livery.body);
    if (!crew) {
      crew = r.createMesh(buildCrewMember(racer.livery.body));
      this.crewMeshes.set(racer.livery.body, crew);
    }
    const base = mat4Multiply(mat4Translation(state.x, state.y, state.z - a.lift * 0.12), mat4RotationZ(state.heading));
    const at = (x: number, y: number, yaw: number, z = 0, extra?: Mat4): Mat4 => {
      let m = mat4Multiply(base, mat4Multiply(mat4Translation(x, y, z), mat4RotationZ(yaw)));
      if (extra) m = mat4Multiply(m, extra);
      return m;
    };
    const away = (1 - a.crew) * 6; // distance the crew still has to run (they come from the garage side, +y)
    const wp = this.carModel.wheelPositions;
    const work = a.crew >= 1 && !a.wheelOn[0] ? Math.sin(clock * 38) * 0.03 : 0; // wheel-gun shake
    for (let i = 0; i < 4; i++) {
      const side = wp[i][1] > 0 ? 1 : -1;
      const yaw = side > 0 ? -Math.PI / 2 : Math.PI / 2;
      const y = wp[i][1] + side * (1.05 + away) ;
      const x = wp[i][0] + work;
      r.draw(crew, at(x, y, yaw), { spec: 0.1 });
      // Wheel in the crew's hands: the old one carried away, the new one carried in.
      if (a.oldCarry >= 0) r.draw(i < 2 ? this.wheelMeshes.front : this.wheelMeshes.rear, at(x, wp[i][1] + side * (0.6 + a.oldCarry * 2.2), 0, 0.55 + 0.25 * (1 - a.oldCarry), mat4RotationX(Math.PI / 2)), { spec: 0.1 });
      if (a.newCarry >= 0) r.draw(i < 2 ? this.wheelMeshes.front : this.wheelMeshes.rear, at(x, wp[i][1] + side * (0.6 + a.newCarry * 2.2), 0, 0.55 + 0.25 * (1 - a.newCarry), mat4RotationX(Math.PI / 2)), { spec: 0.1 });
    }
    // Front and rear jack men and the lollipop man.
    const front = wp[0][0] + 1.6;
    const rear = wp[2][0] - 1.4;
    r.draw(crew, at(front + 1.1 + away, 0.5, Math.PI), { spec: 0.1 });
    r.draw(this.pitProps.jack, at(front + 0.2, 0, 0, -a.lift * 0.0));
    r.draw(crew, at(rear - 1.0 - away, -0.5, 0), { spec: 0.1 });
    r.draw(this.pitProps.jack, at(rear - 0.1, 0, 0));
    r.draw(crew, at(front + 3.2 + away, -1.2, Math.PI), { spec: 0.1 });
    r.draw(a.go ? this.pitProps.go : this.pitProps.stop, at(front + 3.2 + away, -1.2, Math.PI), { spec: 0.1, doubleSided: true });
  }

  private render(dt: number): void {
    const r = this.renderer;
    r.resize(this.resolutionScale);
    const player = this.focus;
    const state: RenderState = { ...lerpSnapshot(player.prev, player.curr, this.alpha), z: lerp(player.prev.z, player.curr.z, this.alpha) };
    const pose: CarPose = {
      x: state.x,
      y: state.y,
      z: state.z,
      heading: state.heading,
      pitch: state.pitch,
      roll: state.roll,
      speed: player.vehicle.speed,
      steer: state.steer,
    };
    let cam = this.cameras.update(dt, pose);
    if (this.inLobby) {
      this.orbit += dt * 0.25;
      const rad = 8.5;
      const ang = state.heading + 2.4 + Math.sin(this.orbit) * 0.9;
      cam = {
        position: { x: state.x + Math.cos(ang) * rad, y: state.y + Math.sin(ang) * rad, z: state.z + 2.6 },
        target: { x: state.x, y: state.y, z: state.z + 0.5 },
        roll: 0,
        fov: 40,
      } as typeof cam;
    }
    const mode = this.cameras.mode;
    const near = mode === 'cockpit' || mode === 'hood' ? 0.12 : 0.5;
    const eye = this.beginView([cam.position.x, cam.position.y, cam.position.z], [cam.target.x, cam.target.y, cam.target.z], cam.fov, near, cam.roll);
    this.drawWorld(eye);
  }

  /** Matrices of the last beginView, for projecting world points onto the screen (name tags). */
  lastView: { view: ArrayLike<number>; proj: ArrayLike<number> } | null = null;

  /** Set up the camera and clear the frame. Used by the race view and by Watch mode. Returns the eye position. */
  beginView(eye: [number, number, number], target: [number, number, number], fov: number, near: number, roll = 0): [number, number, number] {
    const r = this.renderer;
    r.resize(this.resolutionScale * this.extraScale);
    // View with camera roll applied to the up vector.
    const f = norm3(target[0] - eye[0], target[1] - eye[1], target[2] - eye[2]);
    const cr = Math.cos(roll);
    const sr = Math.sin(roll);
    const side: [number, number, number] = [f[1], -f[0], 0]; // f x z
    const up: [number, number, number] = [side[0] * sr, side[1] * sr, cr];
    const view = mat4LookAt(eye, target, up);
    const proj = mat4Perspective((fov * Math.PI) / 180, r.aspect, near, FAR);
    r.beginFrame(view, proj, eye);
    this.lastView = { view, proj };
    return eye;
  }

  /** Sky, the current circuit and every car of the current race. */
  drawWorld(eye: [number, number, number]): void {
    const r = this.renderer;
    const id = mat4Identity();
    const atCam = mat4Translation(eye[0], eye[1], eye[2]);
    r.draw(this.sky.sky, atCam, { background: true });
    r.draw(this.sky.mountains, mat4Translation(eye[0], eye[1], 0), { background: true });
    r.draw(this.sky.clouds, id, { unlit: true, doubleSided: true });

    const c = this.circuit;
    r.draw(c.terrain, id, { doubleSided: true });
    r.draw(c.surface, id, { doubleSided: true });
    r.draw(c.decals, id, { decal: true, doubleSided: true });
    r.draw(c.walls, id, { doubleSided: true });
    r.draw(c.scenery, id, { doubleSided: true });

    for (const racer of this.race.racers) this.drawRacer(racer, this.alpha);
  }

  private raceHudResultsOpen(): boolean {
    return this.raceHud.resultsVisible;
  }

  private raceMessage(): string {
    const race = this.race;
    const p = race.player;
    const v = p.vehicle;
    if (race.waiting) return 'WAITING FOR PLAYERS…';
    if (race.state === 'countdown') {
      const t = race.countdown;
      return t > 3 ? 'READY' : String(Math.ceil(t));
    }
    if (race.state === 'racing' && race.raceTime < 1.2 && race.config.laps > 0) return 'GO!';
    if (performance.now() < this.flashUntil) return this.flash;
    if (v.wrecked) return 'CAR WRECKED\nPress R to respawn and repair';
    const rem = race.pitRemaining(p);
    if (rem > 0) return `PIT STOP  ${rem.toFixed(1)}s`;
    const pit = race.track.pit;
    if (p.limiter) return `PIT LIMITER  ${Math.round(pit.speedLimit * 3.6)} km/h`;
    return '';
  }

  private gapText(race: Race, r: Racer, leader: Racer): string {
    if (r === leader) return r.finished ? 'FIN' : 'LEADER';
    if (r.retired) return 'OUT';
    if (r.finished) return `+${(r.finishTime - leader.finishTime).toFixed(1)}s`;
    const gapDist = leader.dist - r.dist;
    if (gapDist > race.track.length * 0.98) return `+${Math.round(gapDist / race.track.length)} LAP`;
    return `+${(gapDist / Math.max(25, r.speed)).toFixed(1)}s`;
  }

  private updateRaceHud(): void {
    const race = this.race;
    const st = race.standings();
    const leader = st[0];
    const rows: TowerRow[] = [];
    const show = Math.min(st.length, 8);
    for (let i = 0; i < st.length; i++) {
      const r = st[i];
      if (i < show || r.isPlayer) {
        rows.push({
          pos: i + 1,
          name: r.name,
          gap: this.gapText(race, r, leader),
          color: '#' + r.livery.body.toString(16).padStart(6, '0'),
          me: r.isPlayer,
          flag: r.plan.pitPhase !== 'none' && !r.isPlayer ? 'PIT' : '',
        });
      }
    }
    this.raceHud.updateTower(st.length > 1 ? rows : []);
    const p = race.player;
    this.raceHud.updateStrip({
      lap: race.currentLap(p),
      laps: race.config.laps,
      position: race.positionOf(p),
      total: st.length,
      lapTime: Math.max(0, race.raceTime - p.lapStart),
      best: p.bestLap,
      last: p.lastLap,
      pitStops: p.pitStops,
    });
    if (this.spectating && this.finishAt < 0 && race.allDone) this.finishAt = performance.now() + 2500;
    if (this.spectating) {
      const f = this.focus;
      this.raceHud.setSpectate(
        `SPECTATING  ·  ${f.name}  (P${race.positionOf(f)})${this.specManual ? '' : '  ·  auto'}\n←/→ switch car  ·  Space auto-follow  ·  1-4 camera  ·  Enter results`,
      );
    } else if (this.seriesPractice && this.series) {
      const sr = this.series;
      const cfg = this.seriesConfig!;
      this.raceHud.setSpectate(
        this.netRoom
          ? `PRACTICE  ·  ROUND ${sr.index + 1}/${sr.rounds}  ·  ${this.track.def.name}\n${this.netHost ? 'Press ENTER to start the race for everybody' : 'The host starts the race'}  (${cfg.laps} laps)`
          : `PRACTICE  ·  ROUND ${sr.index + 1}/${sr.rounds}  ·  ${this.track.def.name}\nPress ENTER to start the race  (${cfg.laps > 0 ? cfg.laps : 3} laps, ${cfg.bots} bots)`,
      );
    } else this.raceHud.setSpectate(null);
    if (this.finishAt > 0 && performance.now() > this.finishAt && !this.raceHud.resultsVisible) {
      const rows: ResultRow[] = st.map((r, i) => ({
        pos: i + 1,
        name: r.name,
        color: '#' + r.livery.body.toString(16).padStart(6, '0'),
        me: r.isPlayer,
        time: r.finished ? (i === 0 ? formatTime(r.finishTime) : `+${(r.finishTime - st[0].finishTime).toFixed(1)}s`) : r.retired ? 'DNF' : `${r.lapsDone}/${race.config.laps} laps`,
        best: formatTime(r.bestLap),
        note: r.pitStops ? `${r.pitStops} pit` : '',
      }));
      const sr = this.series;
      if (sr) {
        sr.recordRace(st.map((r) => ({ name: r.name, isPlayer: r.isPlayer, finished: r.finished, retired: r.retired, bestLap: r.bestLap })));
        const champ = sr.standings().map((c, i) => ({ pos: i + 1, name: c.name, points: c.points, last: c.lastPoints, wins: c.wins, me: c.isPlayer }));
        const final = sr.isLast;
        const next = CIRCUITS.find((c) => c.id === sr.circuits[sr.index + 1])?.name ?? '';
        this.raceHud.showResults(`ROUND ${sr.index + 1}/${sr.rounds}  ·  ${this.track.def.name}  ·  P${race.positionOf(p)} of ${st.length}`, rows, {
          title: final ? 'FINAL CHAMPIONSHIP STANDINGS' : 'CHAMPIONSHIP STANDINGS',
          rows: champ,
          button: final ? 'BACK TO LOBBY' : this.netRoom && !this.netHost ? 'WAITING FOR HOST…' : `NEXT: PRACTICE  ·  ROUND ${sr.index + 2}  ·  ${next}`,
          disabled: !final && !!this.netRoom && !this.netHost,
        });
      } else this.raceHud.showResults(`RACE RESULT  ·  P${race.positionOf(p)} of ${st.length}`, rows);
    }
  }

  private updateHudAndAudio(dt: number): void {
    const v = this.vehicle;
    const p = this.race.player;
    const mode = this.cameras.mode;
    if (!this.inLobby) this.hud.setVisible(!this.spectating && !this.raceHudResultsOpen());
    const q = this.track.query(v.x, v.y, v.trackHint);
    this.surfaceName = this.track.surfaceAt(q.offset, q.s).type;
    const off = this.surfaceName === 'grass' || this.surfaceName === 'gravel';
    this.hud.update({
      speedKmh: v.speedKmh,
      gear: v.gear,
      rpm: v.rpm,
      redline: v.params.powertrain.redlineRpm,
      manual: v.powertrain.mode === 'manual',
      camera: mode,
      offTrack: off,
      muted: this.audio.muted,
      tireWear: v.tireWear,
      durability: v.durability,
      boost: this.race.rules.nitro ? p.boost : null,
      mode: this.config.mode,
      message: this.raceMessage(),
    });
    this.hudTimer -= dt;
    if (this.hudTimer <= 0 && !this.inLobby) {
      this.hudTimer = 0.2;
      this.updateRaceHud();
    }
    let sat = 0;
    for (let i = 0; i < 4; i++) sat = Math.max(sat, Math.hypot(v.slipRatio[i] / 0.12, v.slipAngle[i] / 0.1));
    const fv = this.focus.vehicle;
    this.audio.update({
      rpm: fv.rpm,
      redline: fv.params.powertrain.redlineRpm,
      throttle: this.spectating ? 0.5 : this.latest.throttle,
      speed: fv.speed,
      squeal: clamp((sat - 1.1) / 1.5, 0, 1) * clamp(v.speed / 8, 0, 1),
      inside: mode === 'cockpit' || mode === 'hood',
      offTrack: off ? 1 : 0,
    });
  }

  // -------------------------------------------------------------------- debug
  telemetry(): GameTelemetry {
    const v = this.vehicle;
    const p = this.race.player;
    return {
      speedKmh: v.speedKmh,
      gear: v.gear,
      rpm: v.rpm,
      x: v.x,
      y: v.y,
      heading: v.heading,
      yawRate: v.yawRate,
      gLat: v.gLat,
      gLong: v.gLong,
      throttle: this.latest.throttle,
      brake: this.latest.brake,
      steer: this.latest.steer,
      trackS: p.s,
      offset: p.offset,
      surface: this.surfaceName,
      camera: this.cameras.mode,
      manual: v.powertrain.mode === 'manual',
      impacts: this.race.impacts,
      durability: v.durability,
      tireWear: v.tireWear.reduce((a, b) => a + b, 0) / 4,
      inLobby: this.inLobby,
      lap: p.lapsDone,
      position: this.race.positionOf(p),
      racers: this.race.racers.length,
      raceState: this.race.state,
      pitPhase: p.plan.pitPhase,
      lastImpactSpeed: this.race.lastImpactSpeed,
      simTime: this.loop.simTime,
      frames: this.frames,
      fps: this.fps,
      drawCalls: this.renderer.drawCalls,
    };
  }

  /** Re-render the current frame and sample the framebuffer (used by the browser tests). */
  pixelStats(): { width: number; height: number; unique: number; meanLuma: number; topMeanLuma: number; bottomMeanLuma: number } {
    this.render(0);
    const gl = this.renderer.gl;
    const w = this.canvas.width;
    const h = this.canvas.height;
    const px = new Uint8Array(w * h * 4);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
    const seen = new Set<number>();
    let sum = 0;
    let top = 0;
    let bottom = 0;
    let nTop = 0;
    let nBottom = 0;
    for (let y = 0; y < h; y += 4) {
      for (let x = 0; x < w; x += 4) {
        const i = (y * w + x) * 4;
        const r = px[i];
        const g = px[i + 1];
        const b = px[i + 2];
        seen.add(((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4));
        const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        sum += l;
        if (y > h * 0.7) {
          top += l; // readPixels origin is bottom-left, so large y = top of the image
          nTop++;
        } else if (y < h * 0.3) {
          bottom += l;
          nBottom++;
        }
      }
    }
    const n = Math.ceil(w / 4) * Math.ceil(h / 4);
    return { width: w, height: h, unique: seen.size, meanLuma: sum / n, topMeanLuma: top / Math.max(1, nTop), bottomMeanLuma: bottom / Math.max(1, nBottom) };
  }
}

function norm3(x: number, y: number, z: number): [number, number, number] {
  const l = Math.hypot(x, y, z) || 1;
  return [x / l, y / l, z / l];
}
