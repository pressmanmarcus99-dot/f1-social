import type { TrackDef } from '../track';

/**
 * PLACEHOLDER circuit for Milestone 1. Original layout (not a real venue):
 * a long start/finish straight, a fast sweeping section, a technical
 * S-complex, a long bend and a tightening final corner, with ~12 m of
 * elevation change. Real circuits (Monaco, Silverstone, ...) come later and
 * will need real reference data.
 */
export const PROTOTYPE_CIRCUIT: TrackDef = {
  id: 'prototype',
  name: 'Prototype Circuit',
  placeholder: true,
  width: 14,
  curbWidth: 1.5,
  runoff: 14,
  pitBefore: 140,
  pitAfter: 150,
  controlPoints: [
    [0, 0, 0],
    [350, 0, 0],
    [700, -20, 2],
    [900, 80, 5],
    [1000, 200, 8],
    [980, 350, 10],
    [850, 430, 11],
    [700, 380, 12],
    [600, 500, 11],
    [450, 600, 9],
    [250, 620, 7],
    [80, 560, 5],
    [-60, 450, 3],
    [-190, 390, 2.5],
    [-285, 280, 2],
    [-315, 150, 1.5],
    [-300, 50, 1],
    [-255, 12, 0.5],
    [-190, 0, 0],
    [-100, 0, 0],
  ],
};
