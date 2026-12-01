import { clamp } from '../core/math';

export interface TireParams {
  /** Peak friction coefficient at reference load on dry asphalt. */
  mu: number;
  /** Vertical load (N) at which `mu` applies. */
  refLoad: number;
  /** Fractional loss of mu per +100% of load above refLoad (load sensitivity). */
  loadSensitivity: number;
  /** Longitudinal slip ratio at which peak force occurs. */
  peakSlipRatio: number;
  /** Slip angle (rad) at which peak force occurs. */
  peakSlipAngle: number;
  /** Curve shape factor C (1..2). Higher = sharper peak and more falloff after it. */
  shape: number;
}

export interface TireForce {
  /** Force along the wheel's rolling direction (N). Positive drives the car forward. */
  fx: number;
  /** Force along the wheel's lateral axis (N). Opposes the sliding direction. */
  fy: number;
  /** Combined normalized slip. 1.0 = at the grip peak, >1 = sliding. */
  saturation: number;
}

const ZERO: TireForce = { fx: 0, fy: 0, saturation: 0 };

/**
 * Combined-slip tire model. Slip ratio and slip angle are normalized by their
 * peak values and combined into one slip magnitude `s`; total force follows
 * sin(C*atan(B*s)), peaking at s = 1 and then falling off progressively
 * (never to zero) so grip is lost gradually rather than suddenly. Force is
 * split between longitudinal and lateral in proportion to the slip components,
 * which gives a friction-ellipse: heavy wheelspin or braking reduces cornering
 * force and vice versa.
 */
export function tireForce(
  p: TireParams,
  fz: number,
  slipRatio: number,
  slipAngle: number,
  gripScale = 1,
): TireForce {
  if (fz <= 1) return ZERO;
  const loadFactor = Math.max(0.35, 1 - p.loadSensitivity * (fz / p.refLoad - 1));
  const mu = p.mu * clamp(gripScale, 0, 2) * loadFactor;
  const fmax = mu * fz;

  const sx = slipRatio / p.peakSlipRatio;
  const sy = slipAngle / p.peakSlipAngle;
  const s = Math.hypot(sx, sy);
  if (s < 1e-9) return ZERO;

  const B = Math.tan(Math.PI / (2 * p.shape));
  const f = Math.sin(p.shape * Math.atan(B * s));
  const k = (fmax * f) / s;
  return { fx: k * sx, fy: -k * sy, saturation: s };
}
