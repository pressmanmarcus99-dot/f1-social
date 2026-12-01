// "Earth B&B": rent out a spare property to (simulated) guests for money.
// Pure functions over a Wallet so they can be tested without a browser. A "night" lasts NIGHT_MS of real time.
import { furnitureDef } from './catalog';
import { floorArea } from './plan';
import { propertyType } from './catalog';
import type { Property, Wallet } from './save';

export const NIGHT_MS = 5 * 60_000;
/** Offline earnings stop after this long, so leaving the game open overnight is not required but cannot be abused either. */
export const MAX_CATCHUP_MS = 8 * 60 * 60_000;
export const MIN_RATE = 10;
export const MAX_RATE = 2000;

export interface Appeal {
  score: number;
  beds: number;
  parts: Array<{ label: string; points: number }>;
  /** What is stopping the property from being listed (empty if nothing). */
  missing: string[];
}

const count = (p: Property, kinds: string[]) => p.items.filter((i) => kinds.includes(i.kind)).length;

/** How attractive a property is to guests. Roughly 1 for a bare cabin up to 15+ for a fully furnished mansion. */
export function appeal(p: Property): Appeal {
  const parts: Appeal['parts'] = [];
  const add = (label: string, points: number) => {
    if (points > 0) parts.push({ label, points: Math.round(points * 10) / 10 });
  };
  const beds = count(p, ['bed']);
  const rooms = p.plan.rooms;
  add('Beds', Math.min(beds, 6) * 1.5);
  add('Bedrooms', Math.min(rooms.filter((r) => r.kind === 'bedroom').length, 5) * 0.8);
  add('Bathroom', count(p, ['toilet']) > 0 ? 1.5 : 0);
  add('Bath', count(p, ['bath']) > 0 ? 1 : 0);
  add('Kitchen', count(p, ['stove']) > 0 && count(p, ['fridge']) > 0 ? 1.5 : 0);
  const tv = Math.max(-1, ...p.items.map((i) => furnitureDef(i.kind)?.tv ?? -1));
  add('TV', tv >= 0 ? 0.6 + tv * 0.6 : 0);
  add('Games', Math.min(count(p, ['pingpong', 'pool']), 2) * 0.8);
  add('Space', Math.min(floorArea(p.plan) / 40, 3));
  add('Setting', propertyType(p.typeId).charm);
  const value = p.items.reduce((n, i) => n + (furnitureDef(i.kind)?.price ?? 0), 0);
  add('Furnishing', Math.min(value / 800, 4));
  const missing: string[] = [];
  if (beds < 1) missing.push('a bed');
  if (count(p, ['toilet']) < 1) missing.push('a toilet');
  if (rooms.length < 1) missing.push('a room');
  const score = Math.round(parts.reduce((n, x) => n + x.points, 0) * 10) / 10;
  return { score, beds, parts, missing };
}

/** A fair price per night for the property as it is furnished now. */
export function suggestedRate(p: Property): number {
  return Math.max(MIN_RATE, Math.round((20 + appeal(p).score * 14) / 5) * 5);
}

/** How much busier or quieter a price makes the place: 1 at the fair price, up to 1.5 when cheap, down to 0.1 when pricey. */
export function demand(p: Property, rate: number): number {
  const fair = suggestedRate(p);
  return Math.min(1.5, Math.max(0.1, 2 - rate / fair));
}

/** Mean minutes of real time between guests at a given appeal and demand. */
export function meanWaitMs(p: Property, rate: number): number {
  const a = Math.max(0.5, appeal(p).score);
  return (NIGHT_MS * 2.2) / (Math.min(2, 0.5 + a / 8) * demand(p, rate));
}

function hash(a: number, b: number, c: number): number {
  let h = (a * 374761393 + b * 668265263 + c * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

export function listProperty(w: Wallet, pid: number, rate: number, now = Date.now()): string | null {
  const p = w.data.props.find((q) => q.pid === pid);
  if (!p) return 'No such property.';
  if (pid === w.data.residence) return 'You live here. Rent out a different property.';
  const a = appeal(p);
  if (a.missing.length) return `Needs ${a.missing.join(' and ')} first.`;
  if (!Number.isFinite(rate) || rate < MIN_RATE || rate > MAX_RATE) return `Price must be between $${MIN_RATE} and $${MAX_RATE} a night.`;
  p.bnb.listed = true;
  p.bnb.rate = Math.round(rate);
  p.bnb.last = now;
  p.bnb.nextAt = 0;
  w.save();
  return null;
}

export function unlistProperty(w: Wallet, pid: number): void {
  const p = w.data.props.find((q) => q.pid === pid);
  if (!p) return;
  p.bnb.listed = false;
  p.bnb.guestUntil = 0;
  p.bnb.guestPays = 0;
  p.bnb.nextAt = 0;
  w.save();
}

/** Advance every listed property up to `now`. Returns the money newly earned (not yet collected). */
export function tickBnb(w: Wallet, now = Date.now()): number {
  let total = 0;
  for (const p of w.data.props) {
    const b = p.bnb;
    if (!b.listed || p.pid === w.data.residence) continue;
    let t = Math.max(b.last || now, now - MAX_CATCHUP_MS);
    let guard = 0;
    while (t < now && guard++ < 500) {
      if (b.guestUntil > 0) {
        if (b.guestUntil > now) {
          t = now;
          break;
        }
        t = b.guestUntil;
        b.earned += b.guestPays;
        total += b.guestPays;
        b.stays++;
        const fair = suggestedRate(p);
        const jitter = hash(p.pid, b.stays, 7) - 0.5;
        const stars = Math.min(5, Math.max(1, 2.5 + (fair / Math.max(1, b.rate)) * 2 + jitter));
        b.rating = b.stays <= 1 ? stars : Math.round((b.rating * 0.85 + stars * 0.15) * 100) / 100;
        b.guestUntil = 0;
        b.guestPays = 0;
      } else {
        // Decide once when the next guest arrives (exponentially distributed, from a hash so it is reproducible).
        if (!b.nextAt) {
          const u = Math.max(1e-6, hash(p.pid, b.stays, Math.floor(t / 1000)));
          b.nextAt = t + -Math.log(u) * meanWaitMs(p, b.rate);
        }
        if (b.nextAt > now) {
          t = now;
          break;
        }
        t = b.nextAt;
        b.nextAt = 0;
        const nights = 1 + Math.floor(hash(p.pid, b.stays, 3) * 3);
        b.guestUntil = t + nights * NIGHT_MS;
        b.guestPays = b.rate * nights;
      }
    }
    b.last = now;
  }
  if (total > 0) w.save();
  return total;
}

/** Move a property's earnings into your balance. Returns the amount. */
export function collectBnb(w: Wallet, pid?: number): number {
  let got = 0;
  for (const p of w.data.props) {
    if (pid !== undefined && p.pid !== pid) continue;
    got += p.bnb.earned;
    p.bnb.earned = 0;
  }
  if (got > 0) {
    w.data.money += got;
    w.data.stats.bnbEarned += got;
    w.save();
  }
  return got;
}
