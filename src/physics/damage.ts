import { clamp } from '../core/math';

/**
 * Durability model. All values run 0 (undamaged) .. 1 (destroyed).
 * The vehicle reads these to reduce grip, downforce and power, so crashes have
 * consequences on handling, not just on a health bar.
 */
export interface DamageState {
  /** Overall chassis durability loss. 1 = wrecked (car can no longer drive). */
  body: number;
  frontWing: number;
  rearWing: number;
  engine: number;
  /** Suspension/wheel corner damage: FL, FR, RL, RR. */
  corner: [number, number, number, number];
}

export function newDamage(): DamageState {
  return { body: 0, frontWing: 0, rearWing: 0, engine: 0, corner: [0, 0, 0, 0] };
}

export function resetDamage(d: DamageState): void {
  d.body = d.frontWing = d.rearWing = d.engine = 0;
  d.corner = [0, 0, 0, 0];
}

/** Impact speed (m/s, closing speed along the contact normal) that would destroy the car in one hit. */
export const LETHAL_IMPACT_SPEED = 40;

/** Durability remaining as a 0..1 fraction (what the HUD shows). */
export function durability(d: DamageState): number {
  return clamp(1 - d.body, 0, 1);
}

/**
 * Apply an impact to the damage state and return the durability lost.
 * Damage grows with impact energy (speed squared); glancing blows hurt less
 * than head-on ones. `corner` is 0..3 (FL, FR, RL, RR) as in the collision code.
 */
export function applyImpact(d: DamageState, impactSpeed: number, impactAngle: number, corner: number, scale = 1): number {
  if (impactSpeed < 1.5 || scale <= 0) return 0;
  const energy = (impactSpeed / LETHAL_IMPACT_SPEED) ** 2;
  const directness = 0.35 + 0.65 * Math.sin(clamp(impactAngle, 0, Math.PI / 2));
  const loss = energy * directness * scale;
  d.body = clamp(d.body + loss * 0.8, 0, 1);
  if (corner < 2) d.frontWing = clamp(d.frontWing + loss * 1.8, 0, 1);
  else d.rearWing = clamp(d.rearWing + loss * 1.8, 0, 1);
  d.corner[corner] = clamp(d.corner[corner] + loss * 1.2, 0, 1);
  // The neighbouring corner on the same axle takes a share.
  const mate = corner ^ 1;
  d.corner[mate] = clamp(d.corner[mate] + loss * 0.3, 0, 1);
  if (impactSpeed > 12) d.engine = clamp(d.engine + loss * 0.5, 0, 1);
  return loss;
}

/** Scraping along a wall or another car: slow, steady damage. */
export function applyScrape(d: DamageState, slideSpeed: number, dt: number, scale = 1): void {
  if (slideSpeed < 3 || scale <= 0) return;
  d.body = clamp(d.body + (slideSpeed / 80) * 0.02 * dt * scale, 0, 1);
}
