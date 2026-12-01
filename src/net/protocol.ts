import { effectiveMods, type RaceConfig } from '../game/config';

/** Must equal NET_VERSION in scripts/rooms.mjs (checked by tests/net.test.ts). */
export const NET_VERSION = 1;

export interface NetPlayer {
  index: number;
  name: string;
}

/** The race settings that the server broadcasts to everybody in a room (a subset of RaceConfig). */
export interface RoomConfig {
  name: string;
  mode: RaceConfig['mode'];
  circuit: string;
  laps: number;
  rounds: number;
  bots: number;
  difficulty: RaceConfig['difficulty'];
  mods: string[];
}

export interface RoomMsg {
  type: 'room';
  code: string;
  you: number;
  host: number;
  players: NetPlayer[];
  config: RoomConfig;
  running: boolean;
}

/** One car's state as sent ~30 times a second. Short keys keep the messages small. */
export interface CarNetState {
  ret?: number; // 1 = retired (bots)
  x: number;
  y: number;
  h: number; // heading
  vx: number; // body-frame velocity
  vy: number;
  yr: number; // yaw rate
  st: number; // steering angle
  pi: number; // pitch
  ro: number; // roll
  d: number; // body damage 0..1
  dist: number;
  laps: number;
  fin: number; // finish time, or -1
  best: number;
  last: number;
  pit: number; // 0 none, 1 entering, 2 servicing, 3 leaving
  stops: number;
}

export type ServerMsg =
  | RoomMsg
  | { type: 'start'; config: RoomConfig; players: NetPlayer[] }
  | { type: 'ready' }
  | { type: 'abort'; message: string }
  | { type: 'error'; message: string }
  | { type: 'peerLeft'; index: number }
  | { type: 'seriesEnd' }
  | ({ type: 'state'; from: number; bot?: number } & CarNetState);

/**
 * A fingerprint of what this client actually applied (mods as scales on the car, session rules, circuit, laps).
 * Every client sends it; the server only lets the race begin when all fingerprints are identical.
 */
export function appliedHash(config: RaceConfig, applied: { grip: number; power: number; downforce: number; wear: number; damage: number; collisions: boolean; nitro: boolean }): string {
  return JSON.stringify([config.circuit, config.laps, config.bots, config.difficulty, [...effectiveMods(config)].sort(), applied.grip, applied.power, applied.downforce, applied.wear, applied.damage, applied.collisions, applied.nitro]);
}
