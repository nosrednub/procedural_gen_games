// Under the sea, built 80 m of road at a time (trip-stream.ts). A piece gathers what stands in it into one mesh
// (trip-geo.ts Solid) and what shines into another; what swims, rises or can be touched is listed here for the
// files that move it.
import type * as THREE from 'three';
import type { Route } from './route';
import { RoadPiece } from './trip-piece';
import type { Lamp, V3 } from './trip-geo';
import { SEA as SEA_Y, type Place, type SeaPlan } from './trip-sea-plan';

export { PIECE } from './trip-piece';

/** Something in reach that answers the hand (trip-sea-touch.ts). World coordinates. */
export interface Thing {
  kind: 'kelp' | 'anemone' | 'bubble' | 'coral' | 'grass';
  s: number;
  x: number;
  y: number;
  z: number;
  n: number;
}
/** A shoal (trip-sea-life.ts): where it lives, how far it goes, how many, what they look like. Piece coordinates. */
export interface Shoal {
  home: V3;
  /** How far out it goes along the road and across it (m), and how high over its home. */
  along: number;
  across: number;
  up: number;
  yaw: number;
  n: number;
  size: number;
  /** How far apart they keep (m), how fast they go round (radians a second), where in the round they are now. */
  room: number;
  speed: number;
  phase: number;
  c: THREE.Color;
  c2: THREE.Color;
  /** 0 slim and silver, 1 tall with stripes, 2 round with a mask. */
  look: number;
}
/** Bubbles going up from one spot: how many are on their way at once, how big (m), how wide they stray. */
export interface Vent {
  at: V3;
  n: number;
  size: number;
  /** How far under the surface it is. */
  deep: number;
}

export class Piece extends RoadPiece {
  readonly things: Thing[] = [];
  readonly shoals: Shoal[] = [];
  readonly vents: Vent[] = [];
  /** Jellyfish: where each rises from and to, its size and colour, how late it is. */
  readonly jellies: { at: V3; up: number; size: number; c: THREE.Color; phase: number }[] = [];
  /** Lamps, whose light is baked into what stands round them. */
  readonly lamps: Lamp[] = [];
  constructor(i: number, readonly plan: SeaPlan, route: Route) {
    super(i, plan.seed, route);
  }
  place(s: number): Place {
    return this.plan.placeAt(s);
  }
  /** A point on the ground, `y` over it. */
  on(s: number, d: number, y = 0): V3 {
    return this.at(s, d, this.plan.rel(Math.max(0, s), d) + y);
  }
  /** The surface's height over the road at s. */
  top(s: number): number {
    return SEA_Y - this.route.roadY(Math.max(0, s));
  }
  thing(kind: Thing['kind'], s: number, p: V3, n = 0): void {
    this.things.push({ kind, s, x: p[0] + this.ox, y: p[1], z: p[2] + this.oz, n });
  }
}
/** One of the parts a piece is filled with; it may stop for breath anywhere (`yield`). */
export type Part = (p: Piece) => Generator<void, void, void>;
