/** Everything that can be bought in Watch mode: homes, furniture, TVs, food. All names are original/fictional. */

import { addRoom, edgeKey, WALL_COLORS, type FloorStyle, type Plan, type RoomKind } from './plan';

/** Furniture sits on a 0.5 m grid: a furniture cell is 0.5 m × 0.5 m. (Walls use the 1 m grid in plan.ts.) */
export const CELL = 0.5;

export interface RoomTemplate {
  x: number;
  y: number;
  w: number;
  d: number;
  kind: RoomKind;
  floor?: FloorStyle;
  wall?: number;
}
/** A property for sale: land plus a starting building. Rooms are added in order so each one touches the last (and gets a door). */
export interface PropertyType {
  id: string;
  name: string;
  price: number;
  blurb: string;
  plotW: number;
  plotD: number;
  rooms: ReadonlyArray<RoomTemplate>;
  /** Base nightly appeal for the Earth B&B (see bnb.ts). */
  charm: number;
}

export const PROPERTY_TYPES: ReadonlyArray<PropertyType> = [
  { id: 'studio', name: 'Studio apartment', price: 0, blurb: 'One 6 × 5 m room on a small plot. Your starter place.', plotW: 10, plotD: 9, charm: 1, rooms: [{ x: 2, y: 2, w: 6, d: 5, kind: 'living' }] },
  {
    id: 'cabin',
    name: 'Cabin on open land',
    price: 2500,
    blurb: 'A tiny 4 × 4 m cabin on a big 16 × 14 m plot. Build it up room by room.',
    plotW: 16,
    plotD: 14,
    charm: 1.2,
    rooms: [{ x: 6, y: 5, w: 4, d: 4, kind: 'living', floor: 'wood', wall: 0xb9c9b0 }],
  },
  {
    id: 'flat',
    name: 'City flat',
    price: 4000,
    blurb: 'Lounge, bedroom, bathroom and kitchen in 11 × 8 m.',
    plotW: 14,
    plotD: 10,
    charm: 2,
    rooms: [
      { x: 1, y: 1, w: 6, d: 6, kind: 'living', floor: 'wood' },
      { x: 7, y: 1, w: 4, d: 4, kind: 'bedroom', floor: 'carpet', wall: 0xc3d3e0 },
      { x: 7, y: 5, w: 2, d: 2, kind: 'bathroom', floor: 'tile', wall: 0xece8e1 },
      { x: 9, y: 5, w: 2, d: 2, kind: 'kitchen', floor: 'tile', wall: 0xece8e1 },
    ],
  },
  {
    id: 'loft',
    name: 'Warehouse loft',
    price: 15000,
    blurb: 'A huge open-plan floor with a bedroom and bathroom behind a wall.',
    plotW: 20,
    plotD: 13,
    charm: 3,
    rooms: [
      { x: 1, y: 1, w: 13, d: 9, kind: 'living', floor: 'concrete', wall: 0xb7b9bd },
      { x: 14, y: 1, w: 4, d: 5, kind: 'bedroom', floor: 'wood' },
      { x: 14, y: 6, w: 4, d: 4, kind: 'bathroom', floor: 'tile', wall: 0xece8e1 },
    ],
  },
  {
    id: 'house',
    name: 'Family house',
    price: 48000,
    blurb: 'Seven rooms on a 26 × 18 m plot, with a games room.',
    plotW: 26,
    plotD: 18,
    charm: 5,
    rooms: [
      { x: 1, y: 1, w: 9, d: 7, kind: 'living', floor: 'wood' },
      { x: 10, y: 1, w: 6, d: 7, kind: 'kitchen', floor: 'tile', wall: 0xece8e1 },
      { x: 16, y: 1, w: 5, d: 5, kind: 'office', floor: 'carpet', wall: 0xc3d3e0 },
      { x: 1, y: 8, w: 7, d: 7, kind: 'bedroom', floor: 'carpet', wall: 0xe3c4c0 },
      { x: 8, y: 8, w: 6, d: 7, kind: 'bedroom', floor: 'carpet', wall: 0xc3d3e0 },
      { x: 14, y: 8, w: 3, d: 4, kind: 'bathroom', floor: 'tile', wall: 0xece8e1 },
      { x: 14, y: 12, w: 6, d: 3, kind: 'games', floor: 'concrete', wall: 0x5c6068 },
    ],
  },
  {
    id: 'mansion',
    name: 'Hilltop mansion',
    price: 150000,
    blurb: 'Nine rooms including a cinema, on a 36 × 26 m estate.',
    plotW: 36,
    plotD: 26,
    charm: 9,
    rooms: [
      { x: 1, y: 1, w: 12, d: 9, kind: 'living', floor: 'marble', wall: 0xece8e1 },
      { x: 13, y: 1, w: 8, d: 9, kind: 'kitchen', floor: 'tile', wall: 0xece8e1 },
      { x: 21, y: 1, w: 9, d: 9, kind: 'cinema', floor: 'carpet', wall: 0x5c6068 },
      { x: 1, y: 10, w: 29, d: 2, kind: 'hall', floor: 'marble', wall: 0xece8e1 },
      { x: 1, y: 12, w: 8, d: 8, kind: 'bedroom', floor: 'carpet', wall: 0xe3c4c0 },
      { x: 9, y: 12, w: 8, d: 8, kind: 'bedroom', floor: 'carpet', wall: 0xc3d3e0 },
      { x: 17, y: 12, w: 4, d: 4, kind: 'bathroom', floor: 'marble', wall: 0xece8e1 },
      { x: 21, y: 12, w: 9, d: 8, kind: 'games', floor: 'concrete', wall: 0x5c6068 },
      { x: 17, y: 16, w: 4, d: 4, kind: 'office', floor: 'wood', wall: 0xb9c9b0 },
    ],
  },
];

export function propertyType(id: string): PropertyType {
  return PROPERTY_TYPES.find((p) => p.id === id) ?? PROPERTY_TYPES[0];
}

/** The starting floor plan of a property type. */
export function newPlan(typeId: string): Plan {
  const t = propertyType(typeId);
  let plan: Plan = { plotW: t.plotW, plotD: t.plotD, rooms: [], edges: {}, nextRoom: 1 };
  for (const r of t.rooms) {
    const res = addRoom(plan, r, r.kind, r.floor ?? 'wood', r.wall ?? WALL_COLORS[0].color);
    if (typeof res === 'string') throw new Error(`bad template ${typeId}: ${res}`);
    plan = res.plan;
  }
  // Windows on every outside wall of the bigger properties' street side, and a front door on the first room.
  const first = plan.rooms[0];
  plan.edges[edgeKey('h', first.x + Math.floor(first.w / 2), first.y + first.d)] = 'door';
  for (let i = 1; i < first.w - 1; i += 2) if (i !== Math.floor(first.w / 2)) plan.edges[edgeKey('h', first.x + i, first.y)] = 'window';
  return plan;
}

export type FurnitureKind = 'bed' | 'sofa' | 'armchair' | 'table' | 'chair' | 'shelf' | 'plant' | 'lamp' | 'rug' | 'desk' | 'fridge' | 'tv_tube' | 'tv_hd' | 'tv_4k' | 'toilet' | 'bath' | 'sink' | 'stove' | 'wardrobe' | 'pingpong' | 'pool';

export interface FurnitureDef {
  kind: FurnitureKind;
  name: string;
  /** Footprint in cells at rotation 0 (w along x, d along y). */
  w: number;
  d: number;
  /** Height in metres (for the 3D view). */
  h: number;
  price: number;
  color: number;
  /** Floor coverings can be walked on and placed under other furniture. */
  floor?: boolean;
  /** TV tier (0..2) for TV kinds. */
  tv?: number;
}

export const FURNITURE: ReadonlyArray<FurnitureDef> = [
  { kind: 'bed', name: 'Bed', w: 4, d: 6, h: 0.6, price: 350, color: 0x4466aa },
  { kind: 'sofa', name: 'Sofa', w: 6, d: 3, h: 0.85, price: 500, color: 0x8a3b3b },
  { kind: 'armchair', name: 'Armchair', w: 3, d: 3, h: 0.85, price: 220, color: 0x3b6a8a },
  { kind: 'table', name: 'Coffee table', w: 4, d: 2, h: 0.45, price: 120, color: 0x7a5a3a },
  { kind: 'desk', name: 'Desk', w: 4, d: 2, h: 0.75, price: 180, color: 0x9a7a52 },
  { kind: 'chair', name: 'Chair', w: 1, d: 1, h: 0.9, price: 60, color: 0x333840 },
  { kind: 'shelf', name: 'Bookshelf', w: 4, d: 1, h: 1.9, price: 160, color: 0x6b4a2c },
  { kind: 'fridge', name: 'Fridge', w: 2, d: 2, h: 1.8, price: 300, color: 0xcfd4d8 },
  { kind: 'plant', name: 'Potted plant', w: 1, d: 1, h: 1.2, price: 35, color: 0x2f8a3c },
  { kind: 'lamp', name: 'Floor lamp', w: 1, d: 1, h: 1.7, price: 70, color: 0xf2d98a },
  { kind: 'rug', name: 'Rug', w: 6, d: 4, h: 0.02, price: 90, color: 0xb04a4a, floor: true },
  { kind: 'toilet', name: 'Toilet', w: 1, d: 1, h: 0.45, price: 90, color: 0xf0f2f4 },
  { kind: 'bath', name: 'Bathtub', w: 4, d: 2, h: 0.6, price: 400, color: 0xe6eaee },
  { kind: 'sink', name: 'Sink', w: 2, d: 1, h: 0.9, price: 110, color: 0xdfe4e8 },
  { kind: 'stove', name: 'Kitchen stove', w: 2, d: 2, h: 0.9, price: 320, color: 0x6a6f75 },
  { kind: 'wardrobe', name: 'Wardrobe', w: 3, d: 1, h: 2.0, price: 240, color: 0x8a6a48 },
  { kind: 'pingpong', name: 'Ping pong table', w: 6, d: 3, h: 0.76, price: 900, color: 0x1f6b45 },
  { kind: 'pool', name: 'Pool table', w: 8, d: 4, h: 0.85, price: 1600, color: 0x2a6a3a },
  { kind: 'tv_tube', name: 'Tube TV 20"', w: 2, d: 2, h: 0.75, price: 120, color: 0x555a60, tv: 0 },
  { kind: 'tv_hd', name: 'HD Flatscreen 43"', w: 4, d: 1, h: 0.85, price: 650, color: 0x1a1c20, tv: 1 },
  { kind: 'tv_4k', name: '4K Wall OLED 77"', w: 6, d: 1, h: 1.1, price: 2800, color: 0x0e0f12, tv: 2 },
];

export function furnitureDef(kind: string): FurnitureDef | undefined {
  return FURNITURE.find((f) => f.kind === kind);
}

export const SELL_BACK = 0.6;

// -------------------------------------------------------------------- TVs and channels
export type CameraKind = 'main' | 'onboard' | 'heli' | 'pit' | 'timing' | 'telemetry';

export interface Channel {
  id: string;
  name: string;
  camera: CameraKind;
}

export interface TvTier {
  tier: number;
  name: string;
  /** Render resolution multiplier while watching. */
  scale: number;
  /** Low-res CRT look: pixelated, scanlines, washed colours. */
  crt: boolean;
  channels: ReadonlyArray<Channel>;
  /** How many commentators call the race. */
  commentators: number;
  /** Graphics package: 'basic' = lap bug and top 3; 'hd' = full timing tower; 'full' = tower, speed/gear, battle tags, lap chart. */
  graphics: 'basic' | 'hd' | 'full';
}

const CH_MAIN: Channel = { id: 'main', name: 'WORLD FEED', camera: 'main' };
const CH_ONBOARD: Channel = { id: 'onboard', name: 'ONBOARD', camera: 'onboard' };
const CH_TIMING: Channel = { id: 'timing', name: 'TIMING WALL', camera: 'timing' };
const CH_PIT: Channel = { id: 'pit', name: 'PIT LANE', camera: 'pit' };
const CH_HELI: Channel = { id: 'heli', name: 'HELI CAM', camera: 'heli' };
const CH_TELE: Channel = { id: 'telemetry', name: 'DATA ONBOARD', camera: 'telemetry' };

export const TV_TIERS: ReadonlyArray<TvTier> = [
  { tier: 0, name: 'Tube TV', scale: 0.3, crt: true, channels: [CH_MAIN, CH_ONBOARD], commentators: 1, graphics: 'basic' },
  { tier: 1, name: 'HD Flatscreen', scale: 0.7, crt: false, channels: [CH_MAIN, CH_ONBOARD, CH_TIMING, CH_PIT], commentators: 2, graphics: 'hd' },
  { tier: 2, name: '4K Wall OLED', scale: 1, crt: false, channels: [CH_MAIN, CH_ONBOARD, CH_TIMING, CH_PIT, CH_HELI, CH_TELE], commentators: 3, graphics: 'full' },
];

export function tvTier(tier: number): TvTier {
  return TV_TIERS[Math.max(0, Math.min(TV_TIERS.length - 1, tier))];
}

// -------------------------------------------------------------------- food
export interface FoodDef {
  id: string;
  name: string;
  price: number;
  /** Mood boost (0..100 scale). */
  mood: number;
}

export const FOODS: ReadonlyArray<FoodDef> = [
  { id: 'burger', name: 'Pit Burger', price: 9, mood: 18 },
  { id: 'fries', name: 'Hot Fries', price: 5, mood: 10 },
  { id: 'drink', name: 'Cold Drink', price: 4, mood: 8 },
  { id: 'popcorn', name: 'Popcorn', price: 6, mood: 9 },
  { id: 'hotdog', name: 'Grid Dog', price: 8, mood: 15 },
];
