// On the moon, built 80 m of road at a time (trip-stream.ts). A piece gathers what stands in it into one mesh
// (trip-geo.ts Solid), the shadows lying on the ground into another, glass into a third and what shines into a
// fourth; what floats, falls or can be touched is listed here for the files that move it.
import * as THREE from 'three';
import type { Route } from './route';
import { RoadPiece, PIECE } from './trip-piece';
import { Solid, type Lamp, type V3 } from './trip-geo';
import { DOWN, SHADOW, SUN, type MoonPlan, type Place } from './trip-moon-plan';

export { PIECE };

/** Something in reach that answers the hand (trip-moon-touch.ts). World coordinates. */
export interface Thing {
  kind: 'lamp' | 'stone' | 'crystal' | 'dust' | 'flag' | 'moth';
  s: number;
  x: number;
  y: number;
  z: number;
  n: number;
}
/** A stone that floats over its spring (trip-moon-life.ts). Piece coordinates. */
export interface Float {
  at: V3;
  size: number;
  phase: number;
  c: THREE.Color;
}
/** A glass lamp on the cable: dark until it is touched (or `lit` from the start). */
export interface Bud {
  at: V3;
  size: number;
  c: THREE.Color;
  s: number;
  lit: boolean;
}
/** A small moth going round a lamp: how far out, how fast (radians a second, signed). */
export interface Moth {
  at: V3;
  size: number;
  phase: number;
  round: number;
  speed: number;
  c: THREE.Color;
}
/** Where the car is, for what turns to look after it (set every frame). */
export const CAR = { s: 0, x: 0, z: 0 };

export class Piece extends RoadPiece {
  readonly things: Thing[] = [];
  readonly floats: Float[] = [];
  readonly buds: Bud[] = [];
  readonly moths: Moth[] = [];
  /** Their draws, once built (trip-moon-life.ts): a hand changes them. */
  stones: THREE.Mesh | null = null;
  lampsOn: THREE.Mesh | null = null;
  halos: THREE.Mesh | null = null;
  /** Lamps, whose light is baked into what stands round them. */
  readonly lamps: Lamp[] = [];
  /** Shadows lying on the ground, and glass. */
  readonly shade = new Solid();
  readonly glass = new Solid();
  /** The way the shadows fall, in the world (unit x, z). */
  readonly sx: number;
  readonly sz: number;
  constructor(i: number, readonly plan: MoonPlan, route: Route) {
    super(i, plan.seed, route);
    const a = plan.sunAz;
    this.sx = -Math.cos(a);
    this.sz = -Math.sin(a);
  }
  place(s: number): Place {
    return this.plan.placeAt(s);
  }
  /** A point on the moon's ground, `y` over it. */
  on(s: number, d: number, y = 0): V3 {
    return this.at(s, d, this.plan.over(Math.max(0, s), d) + y);
  }
  /** The road's own frame at s: along it and across it (unit x, z). */
  frame(s: number): { fx: number; fz: number; rx: number; rz: number } {
    const h = this.yaw(s);
    return { fx: Math.cos(h), fz: Math.sin(h), rx: -Math.sin(h), rz: Math.cos(h) };
  }
  thing(kind: Thing['kind'], s: number, p: V3, n = 0): void {
    this.things.push({ kind, s, x: p[0] + this.ox, y: p[1], z: p[2] + this.oz, n });
  }
  /**
   * The shadow of something standing at (s, d), its foot `up` over the ground: `w(t)` its half-width at the height
   * t (0..1) of its `h` metres. It lies over whatever the ground does, as long as a low sun makes it.
   */
  cast(s: number, d: number, h: number, w: (t: number) => number, up = 0, n = 6): void {
    if (s < DOWN) return;
    const g = this.shade, f = this.frame(s);
    // Down the shadow in road coordinates: near enough straight for as far as it goes.
    const ds = this.sx * f.fx + this.sz * f.fz, dd = this.sx * f.rx + this.sz * f.rz;
    const base = g.count;
    let last = 0, was = 0, last2: V3[] = [];
    for (let i = 0; i <= n; i++) {
      const t = i / n, r = w(t);
      // Where the light past height t of it comes down: a few steps toward the ground there.
      let L = (up + t * h) * SHADOW;
      const y0 = this.plan.over(s, d);
      for (let k = 0; k < 3; k++) L = Math.max(0, (y0 + up + t * h - this.plan.over(Math.max(0, s + ds * L), d + dd * L)) * SHADOW * 0.6 + L * 0.4);
      L = Math.max(L, last);
      last = L;
      const now: V3[] = [], low: number[] = [];
      for (const e of [-1, 1]) {
        const q = s + ds * L - dd * e * r, a = d + dd * L + ds * e * r;
        now.push(this.at(q, a, this.plan.over(Math.max(0, q), a) + 0.05));
        // (The ground halfway back along this edge of it.)
        const M = (L + was) / 2, m = Math.max(0, s + ds * M - dd * e * r);
        low.push(this.at(m, d + dd * M + ds * e * r, this.plan.over(m, d + dd * M + ds * e * r))[1]);
      }
      // It ends where it comes to a wall or a sharp edge: a flat strip can't follow that, and would stand in the air.
      const air = (k: number) => (last2[k][1] + now[k][1]) / 2 - low[k] > 0.5 + 0.03 * (L - was) || Math.abs(last2[k][1] - now[k][1]) > 0.6 + 0.8 * (L - was);
      if (i && (air(0) || air(1) || Math.abs(now[0][1] - now[1][1]) > 0.6 + 1.6 * r)) return;
      was = L;
      last2 = now;
      for (const p of now) g.vert(p[0], p[1], p[2], 0, 1, 0, BLACK);
      if (i) {
        const v = base + i * 2;
        g.tri(v - 2, v - 1, v + 1);
        g.tri(v - 2, v + 1, v);
      }
    }
  }
}
const BLACK = new THREE.Color(0);
export const lowSun = SUN;
/** One of the parts a piece is filled with; it may stop for breath anywhere (`yield`). */
export type Part = (p: Piece) => Generator<void, void, void>;
