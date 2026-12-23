// Under the mountain, built 80 m of road at a time. A Piece is one such length: it knows the road and the
// rock's cross-section there, and gathers what stands in it into two meshes (trip-geo.ts). The parts that
// fill it (the rock, the lamps and rails, the city, the crystals...) each get it in two rounds: first
// `lamps`, so every piece can be lit by the lamps of its neighbours too, then `build`.
import * as THREE from 'three';
import { RNG, hash3 } from '../../engine/rng';
import type { Route } from './route';
import type { Mover } from './trip-cavern-moves';
import { Solid, Glow, type Lamp, type V3 } from './trip-geo';
import { CavernPlan, BORED, type Place, type Section } from './trip-cavern-plan';

export const PIECE = 80;

/** A lamp by road coordinates, before any piece places it: s, d, height over the road. */
export interface RoadLamp {
  s: number;
  d: number;
  y: number;
  c: THREE.Color;
  r: number;
}
/** Something in reach that answers the hand (trip-cavern-touch.ts). World coordinates. */
export interface Thing {
  kind: 'crystal' | 'mushroom' | 'fall';
  s: number;
  x: number;
  y: number;
  z: number;
  /** A crystal's note, a mushroom's size. */
  n: number;
}

export class Piece {
  readonly s0: number;
  readonly s1: number;
  readonly solid = new Solid();
  readonly glow = new Glow();
  /** Ribbons of falling water: position and (across, down, height, seed) for each corner. */
  readonly fall = { pos: [] as number[], tag: [] as number[], idx: [] as number[] };
  readonly things: Thing[] = [];
  /** Things that shine on the cabin as they go by the window: where, over how many metres, colour times strength. */
  readonly pass: { s: number; w: number; c: THREE.Color }[] = [];
  /** Things that go about (trip-cavern-moves.ts). */
  readonly movers: Mover[] = [];
  /** Bats: the cave they live in, which way they fly out and how far. */
  readonly bats: { home: V3; out: V3; reach: number; seed: number }[] = [];
  /** The piece's own origin in the world (whole 64 m steps, so the rock's grain runs on from piece to piece). */
  readonly ox: number;
  readonly oz: number;
  constructor(readonly i: number, readonly plan: CavernPlan, readonly route: Route) {
    this.s0 = i * PIECE;
    this.s1 = this.s0 + PIECE;
    const m = route.at(this.s0 + PIECE / 2);
    this.ox = Math.round(m.x / 64) * 64;
    this.oz = Math.round(m.z / 64) * 64;
  }
  rng(salt: number): RNG {
    return new RNG(hash3(this.plan.seed, this.i, salt));
  }
  place(s: number): Place {
    return this.plan.placeAt(s);
  }
  private sec: Section = { ...BORED };
  /** The cross-section at s (shared: copy what you keep). */
  section(s: number): Section {
    return this.plan.section(s, this.sec);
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
  lamp(l: RoadLamp): Lamp {
    const p = this.at(l.s, l.d, l.y);
    return { x: p[0], y: p[1], z: p[2], c: l.c, r: l.r };
  }
  /** A ribbon of falling water from the lip (road coordinates) down to `foot` over the road, drawing in as it falls. */
  addFall(s: number, d: number, top: number, foot: number, wide: number, seed: number, out = 2, along = true): void {
    const F = this.fall;
    const n = 10;
    const yaw = this.yaw(s);
    const ax = along ? Math.cos(yaw) : -Math.sin(yaw), az = along ? Math.sin(yaw) : Math.cos(yaw);
    const px = along ? Math.sin(yaw) : -Math.cos(yaw), pz = along ? -Math.cos(yaw) : -Math.sin(yaw);
    const c = this.at(s, d, 0);
    const H = top - foot;
    const base = F.pos.length / 3;
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const y = c[1] + top - H * t;
      const w = wide * (0.5 - 0.12 * t);
      // (Out from the lip in an arc, then straight down.)
      const o = out * Math.sqrt(t);
      for (const u of [-1, -0.33, 0.33, 1]) {
        const bow = (1 - u * u) * wide * 0.12;
        F.pos.push(c[0] + ax * u * w + px * (o + bow), y, c[2] + az * u * w + pz * (o + bow));
        F.tag.push(u, H * t, H, seed);
      }
    }
    for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) {
      const a = base + i * 4 + k;
      F.idx.push(a, a + 1, a + 5, a, a + 5, a + 4);
    }
  }
}

/** One of the parts a piece is filled with. */
export interface Part {
  /** The lamps this part hangs along [s0, s1): from the seed and the road alone, so any piece may ask. */
  lamps?(plan: CavernPlan, s0: number, s1: number, out: RoadLamp[]): void;
  /** What it builds there; it may stop for breath anywhere (`yield`). */
  build(p: Piece): Generator<void, void, void>;
}
