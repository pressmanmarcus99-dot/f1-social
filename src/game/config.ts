import type { Vehicle } from '../physics/vehicle';

export type GameMode = 'realistic' | 'crazy';
export type Difficulty = 'easy' | 'medium' | 'hard';

export interface ModDef {
  id: string;
  name: string;
  description: string;
  /** Mods that cannot be combined with this one. */
  conflicts?: string[];
}

/** Gameplay modifiers selectable in the lobby. They only change numbers on the car/session, never add driving assists. */
export const MODS: ReadonlyArray<ModDef> = [
  { id: 'gripPlus', name: 'Super grip', description: 'Tyres +25% grip.', conflicts: ['wet'] },
  { id: 'wet', name: 'Slippery track', description: 'All grip -30% (wet-weather feel).', conflicts: ['gripPlus'] },
  { id: 'turbo', name: 'Turbo engine', description: '+35% engine power.' },
  { id: 'downforce', name: 'Mega downforce', description: 'Downforce x1.7: huge high-speed cornering, more drag-free grip.' },
  { id: 'fastWear', name: 'Fast tyre wear', description: 'Tyres wear 4x faster.', conflicts: ['noWear'] },
  { id: 'noWear', name: 'Endless tyres', description: 'Tyres never wear.', conflicts: ['fastWear'] },
  { id: 'fragile', name: 'Fragile car', description: 'Crash damage x3.', conflicts: ['noDamage'] },
  { id: 'noDamage', name: 'Unbreakable', description: 'No crash damage.', conflicts: ['fragile'] },
  { id: 'nitro', name: 'Nitro boost', description: 'Hold Shift for a big power boost (limited, recharges).' },
  { id: 'ghost', name: 'Ghost cars', description: 'Cars pass through each other (no car-to-car collisions).' },
];

export interface RaceConfig {
  name: string;
  mode: GameMode;
  circuit: string;
  /** 0 = free practice (no race, no countdown). In a series this is the race length (0 means 3). */
  laps: number;
  /** 0 = single session; N >= 2 = a championship of N races, each preceded by a practice. */
  rounds: number;
  bots: number;
  difficulty: Difficulty;
  mods: string[];
}

export const DEFAULT_CONFIG: RaceConfig = {
  name: 'Driver',
  mode: 'realistic',
  circuit: 'prototype',
  laps: 0,
  rounds: 0,
  bots: 0,
  difficulty: 'medium',
  mods: [],
};

/** Crazy mode is a preset bundle on top of the player's own mods. */
export function effectiveMods(c: RaceConfig): Set<string> {
  const m = new Set(c.mods);
  if (c.mode === 'crazy') for (const id of ['turbo', 'downforce', 'nitro', 'gripPlus']) m.add(id);
  return m;
}

export interface SessionRules {
  damageScale: number;
  collisions: boolean;
  nitro: boolean;
}

/** Apply the configured mods to a vehicle and return the session-wide rules. */
export function applyMods(v: Vehicle, c: RaceConfig): SessionRules {
  const m = effectiveMods(c);
  v.gripScale = 1 * (m.has('gripPlus') ? 1.25 : 1) * (m.has('wet') ? 0.7 : 1);
  v.powerScale = m.has('turbo') ? 1.35 : 1;
  v.downforceScale = m.has('downforce') ? 1.7 : 1;
  v.wearScale = m.has('noWear') ? 0 : m.has('fastWear') ? 4 : 1;
  return {
    damageScale: m.has('noDamage') ? 0 : m.has('fragile') ? 3 : c.mode === 'crazy' ? 0.6 : 1,
    collisions: !m.has('ghost'),
    nitro: m.has('nitro'),
  };
}
