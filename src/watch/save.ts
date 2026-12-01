import { CELL, FURNITURE, PROPERTY_TYPES, furnitureDef, newPlan, propertyType, SELL_BACK, type FurnitureKind } from './catalog';
import { fitToPlan, type Placed } from './layout';
import { sanitizePlan, type Plan } from './plan';

/** Earth B&B listing state of a property (see bnb.ts). */
export interface BnbState {
  listed: boolean;
  /** Price per night. */
  rate: number;
  /** Money earned and not yet collected. */
  earned: number;
  /** Epoch ms of the last simulation step. */
  last: number;
  stays: number;
  /** Average guest rating 0..5 (0 = none yet). */
  rating: number;
  /** A stay in progress: epoch ms it ends, and its price. */
  guestUntil: number;
  guestPays: number;
  /** Epoch ms the next guest arrives (0 = not decided yet). */
  nextAt: number;
}

export interface Property {
  pid: number;
  typeId: string;
  name: string;
  plan: Plan;
  items: Placed[];
  /** Money put into building work (for the resale value). */
  spent: number;
  bnb: BnbState;
}

export interface SaveData {
  version: 2;
  money: number;
  props: Property[];
  /** Where you live (the home others visit, and where Home mode starts). */
  residence: number;
  /** The property you are in or editing right now. */
  here: number;
  /** Furniture owned but not placed (shared between all properties). */
  stash: Partial<Record<FurnitureKind, number>>;
  nextId: number;
  nextPid: number;
  mood: number;
  stats: { raceWins: number; raceEarnings: number; betWon: number; betLost: number; vendorEarned: number; shifts: number; bnbEarned: number };
}

export const START_MONEY = 500;
const KEY = 'f1game.watch.save.v2';
const KEY_V1 = 'f1game.watch.save.v1';

export interface StorageLike {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
}

export function newBnb(): BnbState {
  return { listed: false, rate: 0, earned: 0, last: 0, stays: 0, rating: 0, guestUntil: 0, guestPays: 0, nextAt: 0 };
}

export function makeProperty(pid: number, typeId: string): Property {
  const t = propertyType(typeId);
  return { pid, typeId: t.id, name: t.name, plan: newPlan(t.id), items: [], spent: 0, bnb: newBnb() };
}

export function newSave(): SaveData {
  return {
    version: 2,
    money: START_MONEY,
    props: [makeProperty(1, 'studio')],
    residence: 1,
    here: 1,
    stash: { bed: 1, sofa: 1 },
    nextId: 1,
    nextPid: 2,
    mood: 50,
    stats: { raceWins: 0, raceEarnings: 0, betWon: 0, betLost: 0, vendorEarned: 0, shifts: 0, bnbEarned: 0 },
  };
}

function saneItems(items: unknown, plan: Plan): Placed[] {
  if (!Array.isArray(items)) return [];
  const clean = (items as Placed[]).filter((i) => i && furnitureDef(i.kind) && Number.isInteger(i.x) && Number.isInteger(i.y) && [0, 1, 2, 3].includes(i.rot) && Number.isInteger(i.id));
  return fitToPlan(plan, clean).kept;
}

function saneBnb(b: Partial<BnbState> | undefined): BnbState {
  const base = newBnb();
  if (!b) return base;
  const n = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : d);
  return { listed: !!b.listed, rate: n(b.rate, 0), earned: Math.floor(n(b.earned, 0)), last: n(b.last, 0), stays: Math.floor(n(b.stays, 0)), rating: Math.min(5, n(b.rating, 0)), guestUntil: n(b.guestUntil, 0), guestPays: n(b.guestPays, 0), nextAt: n(b.nextAt, 0) };
}

function sane(d: unknown): SaveData | null {
  if (!d || typeof d !== 'object') return null;
  const s = d as SaveData;
  if (s.version !== 2 || !Number.isFinite(s.money) || !Array.isArray(s.props) || s.props.length === 0) return null;
  const base = newSave();
  const props: Property[] = [];
  for (const p of s.props) {
    const plan = sanitizePlan(p?.plan);
    if (!plan || !Number.isInteger(p.pid)) continue;
    props.push({ pid: p.pid, typeId: propertyType(p.typeId).id, name: typeof p.name === 'string' ? p.name.slice(0, 30) : 'Home', plan, items: saneItems(p.items, plan), spent: Math.max(0, Math.floor(Number(p.spent) || 0)), bnb: saneBnb(p.bnb) });
  }
  if (!props.length) return null;
  const has = (pid: number) => props.some((p) => p.pid === pid);
  return {
    ...base,
    ...s,
    money: Math.max(0, Math.floor(s.money)),
    props,
    residence: has(s.residence) ? s.residence : props[0].pid,
    here: has(s.here) ? s.here : has(s.residence) ? s.residence : props[0].pid,
    stash: { ...(s.stash ?? {}) },
    nextPid: Math.max(s.nextPid || 0, Math.max(...props.map((p) => p.pid)) + 1),
    stats: { ...base.stats, ...(s.stats ?? {}) },
  };
}

/** Read a version-1 save (one home, a flat list of furniture) and turn it into properties. */
function migrateV1(raw: string): SaveData | null {
  try {
    const o = JSON.parse(raw) as { money?: number; homeId?: string; homes?: string[]; items?: Placed[]; stash?: SaveData['stash']; nextId?: number; mood?: number; stats?: Partial<SaveData['stats']> };
    if (!Number.isFinite(o.money)) return null;
    const save = newSave();
    save.money = Math.max(0, Math.floor(o.money!));
    save.stash = { ...(o.stash ?? {}) };
    save.nextId = o.nextId ?? 1;
    save.mood = o.mood ?? 50;
    save.stats = { ...save.stats, ...(o.stats ?? {}) };
    const known = (id: unknown) => (typeof id === 'string' && PROPERTY_TYPES.some((t) => t.id === id) ? id : 'studio');
    const current = known(o.homeId);
    const owned = new Set([...(o.homes ?? ['studio']).map(known), current]);
    save.props = [];
    let pid = 1;
    for (const id of PROPERTY_TYPES.map((t) => t.id)) {
      if (!owned.has(id)) continue;
      const p = makeProperty(pid++, id);
      if (id === current) {
        // old furniture coordinates were in the old room's corner; they are kept (clipped to what fits)
        p.items = saneItems(o.items, p.plan);
        const dropped = (o.items ?? []).filter((i) => !p.items.some((k) => k.id === i.id));
        for (const d of dropped) if (furnitureDef(d.kind)) save.stash[d.kind] = (save.stash[d.kind] ?? 0) + 1;
        save.residence = save.here = p.pid;
      }
      save.props.push(p);
    }
    if (!save.props.length) return null;
    save.nextPid = pid;
    return save;
  } catch {
    return null;
  }
}

/** The player's wallet, properties and furniture. Persists to localStorage (any failure just means no saving). */
export class Wallet {
  data: SaveData;

  constructor(private readonly storage: StorageLike | null = defaultStorage()) {
    let loaded: SaveData | null = null;
    try {
      const raw = storage?.getItem(KEY);
      if (raw) loaded = sane(JSON.parse(raw));
      else {
        const old = storage?.getItem(KEY_V1);
        if (old) loaded = migrateV1(old);
      }
    } catch {
      /* unreadable save: start fresh */
    }
    this.data = loaded ?? newSave();
  }

  save(): void {
    try {
      this.storage?.setItem(KEY, JSON.stringify(this.data));
    } catch {
      /* storage full or blocked */
    }
  }

  get money(): number {
    return this.data.money;
  }

  /** The property you are in right now. */
  get here(): Property {
    return this.data.props.find((p) => p.pid === this.data.here) ?? this.data.props[0];
  }
  get residence(): Property {
    return this.data.props.find((p) => p.pid === this.data.residence) ?? this.data.props[0];
  }
  get plan(): Plan {
    return this.here.plan;
  }
  get items(): Placed[] {
    return this.here.items;
  }

  canAfford(n: number): boolean {
    return this.data.money >= n;
  }

  /** Add (or take, with a negative number) money. Returns false and changes nothing if it would go below zero. */
  add(n: number): boolean {
    const m = Math.round((this.data.money + n) * 100) / 100;
    if (m < 0) return false;
    this.data.money = m;
    this.save();
    return true;
  }

  // ---------------------------------------------------------------- furniture
  buyFurniture(kind: FurnitureKind): boolean {
    const def = furnitureDef(kind);
    if (!def || !this.canAfford(def.price)) return false;
    this.data.money -= def.price;
    this.data.stash[kind] = (this.data.stash[kind] ?? 0) + 1;
    this.save();
    return true;
  }

  /** Put an owned item from the stash into the current property. The caller has already validated the position. */
  place(kind: FurnitureKind, x: number, y: number, rot: 0 | 1 | 2 | 3): Placed | null {
    const n = this.data.stash[kind] ?? 0;
    if (n <= 0) return null;
    this.data.stash[kind] = n - 1;
    const p: Placed = { id: this.data.nextId++, kind, x, y, rot };
    this.items.push(p);
    this.save();
    return p;
  }

  /** Take a placed item back into the stash. */
  store(id: number): boolean {
    const items = this.items;
    const i = items.findIndex((p) => p.id === id);
    if (i < 0) return false;
    const [p] = items.splice(i, 1);
    this.data.stash[p.kind] = (this.data.stash[p.kind] ?? 0) + 1;
    this.save();
    return true;
  }

  /** Sell a placed item for a share of its price. */
  sell(id: number): number {
    const items = this.items;
    const i = items.findIndex((p) => p.id === id);
    if (i < 0) return 0;
    const [p] = items.splice(i, 1);
    const refund = Math.floor((furnitureDef(p.kind)?.price ?? 0) * SELL_BACK);
    this.data.money += refund;
    this.save();
    return refund;
  }

  // ---------------------------------------------------------------- properties
  /** Buy a property (you can own many). Returns its id, or null if you cannot afford it. */
  buyProperty(typeId: string): number | null {
    const t = PROPERTY_TYPES.find((x) => x.id === typeId);
    if (!t || !this.canAfford(t.price)) return null;
    this.data.money -= t.price;
    const p = makeProperty(this.data.nextPid++, t.id);
    this.data.props.push(p);
    this.save();
    return p.pid;
  }

  /** Go to (edit / walk around) one of your properties. */
  goTo(pid: number): boolean {
    if (!this.data.props.some((p) => p.pid === pid)) return false;
    this.data.here = pid;
    this.save();
    return true;
  }

  /** Make a property your residence (the home others visit). */
  moveIn(pid: number): boolean {
    const p = this.data.props.find((q) => q.pid === pid);
    if (!p) return false;
    this.data.residence = pid;
    this.data.here = pid;
    p.bnb.listed = false; // you cannot rent out the place you live in
    this.save();
    return true;
  }

  /** What selling a property would pay: 60 % of what you put into it (price plus building work). */
  resaleValue(pid: number): number {
    const p = this.data.props.find((q) => q.pid === pid);
    if (!p) return 0;
    const itemValue = p.items.reduce((n, i) => n + Math.floor((furnitureDef(i.kind)?.price ?? 0) * SELL_BACK), 0);
    return Math.floor((propertyType(p.typeId).price + p.spent) * SELL_BACK) + itemValue;
  }

  sellProperty(pid: number): number {
    if (this.data.props.length <= 1 || pid === this.data.residence) return 0;
    const i = this.data.props.findIndex((q) => q.pid === pid);
    if (i < 0) return 0;
    const value = this.resaleValue(pid);
    this.data.props.splice(i, 1);
    if (this.data.here === pid) this.data.here = this.data.residence;
    this.data.money += value;
    this.save();
    return value;
  }

  /**
   * Apply a building change to the current property for `cost` (or `refund`). Furniture that no longer fits goes to the stash.
   * Returns the number of items moved to the stash, or a message if you cannot afford it.
   */
  rebuild(plan: Plan, cost: number, refund = 0): number | string {
    if (cost > this.data.money) return `You need $${Math.ceil(cost).toLocaleString('en-US')}.`;
    const p = this.here;
    this.data.money += refund - cost;
    p.spent += Math.max(0, cost - refund);
    p.plan = plan;
    const { kept, dropped } = fitToPlan(plan, p.items);
    p.items = kept;
    for (const d of dropped) this.data.stash[d.kind] = (this.data.stash[d.kind] ?? 0) + 1;
    this.save();
    return dropped.length;
  }

  /** The best TV placed in the property you are in: its tier, or -1 if there is none. */
  get tvTier(): number {
    return tvTierOf(this.items);
  }

  eat(mood: number): void {
    this.data.mood = Math.min(100, this.data.mood + mood);
    this.save();
  }
}

export function tvTierOf(items: ReadonlyArray<{ kind: string }>): number {
  let best = -1;
  for (const p of items) {
    const t = furnitureDef(p.kind)?.tv;
    if (t !== undefined && t > best) best = t;
  }
  return best;
}

function defaultStorage(): StorageLike | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

export { CELL, FURNITURE };
