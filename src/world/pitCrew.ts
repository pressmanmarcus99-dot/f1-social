import { MeshBuilder, type MeshData } from '../engine/mesh';

type RGB = [number, number, number];
const hex = (c: number): RGB => [((c >> 16) & 255) / 255, ((c >> 8) & 255) / 255, (c & 255) / 255];

/** A mechanic in team overalls, feet at z=0, facing +x, about 1.75 m tall. Arms reach forward. */
export function buildCrewMember(team: number): MeshData {
  const suit = hex(team);
  const dark = hex(0x1b1c22);
  const skin = hex(0xd9a68a);
  const helmet = hex(0xf2f2f4);
  const b = new MeshBuilder();
  b.box(0, 0.11, 0.42, 0.16, 0.17, 0.84, dark); // legs
  b.box(0, -0.11, 0.42, 0.16, 0.17, 0.84, dark);
  b.box(0, 0, 1.12, 0.26, 0.46, 0.6, suit); // torso
  b.box(0.03, 0, 1.3, 0.28, 0.48, 0.16, hex(0xf0f0f0)); // chest stripe
  b.box(0.3, 0.3, 1.2, 0.5, 0.11, 0.12, suit); // arms reaching forward
  b.box(0.3, -0.3, 1.2, 0.5, 0.11, 0.12, suit);
  b.box(0.58, 0.3, 1.2, 0.1, 0.1, 0.1, skin); // hands
  b.box(0.58, -0.3, 1.2, 0.1, 0.1, 0.1, skin);
  b.box(0, 0, 1.55, 0.24, 0.24, 0.26, helmet); // helmet
  b.box(0.1, 0, 1.55, 0.06, 0.2, 0.09, hex(0x222a36)); // visor
  return b.build();
}

/** Wheel gun / jack handle held up against the car: a bar with a base, origin on the ground. */
export function buildJack(): MeshData {
  const b = new MeshBuilder();
  b.box(0, 0, 0.04, 0.5, 0.3, 0.08, hex(0x3a3d44));
  b.box(0, 0, 0.3, 0.07, 0.07, 0.5, hex(0xd0d0d4));
  b.box(0, 0, 0.58, 0.28, 0.12, 0.05, hex(0xffb000));
  return b.build();
}

/** Lollipop sign held in front of the car (origin at the man's feet, sign in front at head height). */
export function buildLollipop(go: boolean): MeshData {
  const b = new MeshBuilder();
  b.box(0.3, 0, 1.1, 0.04, 0.04, 1.3, hex(0x888888));
  b.box(0.32, 0, 1.8, 0.04, 0.5, 0.5, go ? hex(0x1ec84a) : hex(0xe02020));
  return b.build();
}
