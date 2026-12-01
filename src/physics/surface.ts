import type { Track } from '../tracks/track';
import type { SurfaceState, Vehicle } from './vehicle';

/** Look up the surface under each wheel and build the per-wheel grip/rolling state for `Vehicle.step`. */
export function surfaceForVehicle(v: Vehicle, track: Track): SurfaceState {
  const grip: [number, number, number, number] = [1, 1, 1, 1];
  let rolling = 0;
  for (let i = 0; i < 4; i++) {
    const w = v.wheelWorldPosition(i);
    const q = track.query(w.x, w.y, v.trackHint);
    const surf = track.surfaceAt(q.offset, q.s);
    grip[i] = surf.grip;
    rolling += surf.rolling / 4;
  }
  const centre = track.query(v.x, v.y, v.trackHint);
  v.trackHint = centre.index;
  return { grip, rolling };
}
