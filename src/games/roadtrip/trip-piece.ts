// One length of a special trip's road and what stands along it (trip-stream.ts builds them one after another).
// This is what every trip's pieces have in common: where the piece is, and road coordinates (metres along the
// road, across it, and over it) turned into the piece's own.
import { RNG, hash3 } from '../../engine/rng';
import type { Route } from './route';
import { Solid, Glow, type V3 } from './trip-geo';

export const PIECE = 80;

export interface Pose {
  x: number;
  y: number;
  z: number;
  /** Which way its own x points, about the vertical; nose up; and over to its side (radians). */
  yaw: number;
  pitch?: number;
  roll?: number;
}
/** Something that goes about: drawn from its own small meshes, placed each frame by `at` (piece coordinates). */
export interface Mover {
  id: string;
  solid: Solid;
  glow: Glow;
  /** Seen again in still water. */
  mirror: boolean;
  at(t: number, out: Pose): void;
}

export class RoadPiece {
  readonly s0: number;
  readonly s1: number;
  readonly solid = new Solid();
  readonly glow = new Glow();
  /** Things that go about. */
  readonly movers: Mover[] = [];
  /** The piece's own origin in the world (whole 64 m steps, so a drawn grain runs on from piece to piece). */
  readonly ox: number;
  readonly oz: number;
  constructor(readonly i: number, private seed: number, readonly route: Route) {
    this.s0 = i * PIECE;
    this.s1 = this.s0 + PIECE;
    const m = route.at(this.s0 + PIECE / 2);
    this.ox = Math.round(m.x / 64) * 64;
    this.oz = Math.round(m.z / 64) * 64;
  }
  rng(salt: number): RNG {
    return new RNG(hash3(this.seed, this.i, salt));
  }
  private w = { x: 0, z: 0 };
  /** Road coordinates to the piece's own: s along, d across, y over the road. */
  at(s: number, d: number, y: number): V3 {
    const w = this.route.worldOf(Math.max(0, s), d, this.w);
    return [w.x - this.ox, this.route.roadY(Math.max(0, s)) + y, w.z - this.oz];
  }
  /** The road's heading at s: a thing turned by it stands along the road. */
  yaw(s: number): number {
    return this.route.at(Math.max(0, s)).h;
  }
}
