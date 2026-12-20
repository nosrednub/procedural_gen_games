// The shape of each landscape: how the land rises (or falls) away from the road.
// Heights are metres relative to the land's base (the road's height, fading to the
// regional level further out). The road bed, the banks and the water (lakes, the
// sea, river valleys, marsh pools) are laid over this in route.ground().
//
// Near the road (`dist`, metres from the paved edge, and `d`, signed: positive on
// the passenger side) shapes can follow the road; further out they are fixed in the
// world, so where two stretches' land meets far from the road there is no seam.
import type { Noise2D } from '../../engine/rng';
import { smoothstep, clamp } from '../../engine/rng';
import type { Biome, Stretch } from './route';

export interface ReliefCtx {
  x: number;
  z: number;
  /** Metres from the paved road. */
  dist: number;
  /** Signed distance across the road (positive: passenger side). */
  d: number;
  /** Road position of the nearest road. */
  s: number;
  /** The stretch at s. */
  st: Stretch;
  /** Height of the base here (absolute), for shapes that aim at the water line. */
  base: number;
  /** Hairpins nearby (0..1): shapes that follow the road's sides stand down. */
  bends: number;
}

const ridged = (v: number) => {
  const r = 1 - Math.abs(2 * v - 1);
  return r * r;
};

export class Relief {
  /** After `of('paddy', ...)`: 1 on a terrace's flat (where water stands), 0 on the walls between. */
  tread = 0;

  constructor(private n: Noise2D) {}

  /** Gentle rolling land: the old hills, `amp` metres. */
  roll(x: number, z: number, amp: number, f = 0.004): number {
    const n = this.n;
    return (n(x * f, z * f + 50) - 0.45) * amp * 1.6 + (n(x * 0.02, z * 0.02) - 0.5) * 1.4;
  }

  /** Big ridged ranges: 0..1, sharp crests and long spurs. */
  range(x: number, z: number): number {
    const n = this.n;
    return ridged(n(x * 0.0008, z * 0.0008 + 410)) * 0.6 + ridged(n(x * 0.0019 + 3, z * 0.0019 + 420)) * 0.28 + ridged(n(x * 0.0047, z * 0.0047 + 430)) * 0.12;
  }

  /** Flat-topped mesas and lone buttes (Monument Valley), metres. */
  mesas(x: number, z: number): number {
    const n = this.n;
    const m = n(x * 0.0014, z * 0.0014 + 300) + (n(x * 0.02, z * 0.02 + 5) - 0.5) * 0.025;
    const H = 55 + n(x * 0.0004, z * 0.0004 + 310) * 70;
    const plateau = H * smoothstep(0.6, 0.618, m) + 6 * smoothstep(0.66, 0.7, m);
    const talus = H * 0.42 * smoothstep(0.47, 0.6, m) ** 2;
    const b = n(x * 0.0042, z * 0.0042 + 900) + (n(x * 0.04, z * 0.04 + 6) - 0.5) * 0.02;
    const Hb = 45 + n(x * 0.003, z * 0.003 + 920) * 80;
    const butte = Hb * smoothstep(0.8, 0.812, b);
    const apron = Hb * 0.3 * smoothstep(0.68, 0.8, b) ** 2;
    return Math.max(plateau, talus, butte, apron);
  }

  /** Karst towers (Guilin): steep green cones standing out of flat land, metres. */
  karst(x: number, z: number): number {
    const n = this.n;
    const k = n(x * 0.0052, z * 0.0052 + 700) * 0.75 + n(x * 0.013, z * 0.013 + 710) * 0.25;
    return smoothstep(0.52, 0.9, k) ** 1.6 * (120 + n(x * 0.001, z * 0.001 + 720) * 120);
  }

  /** Terraces: the land in level steps of `step` metres, with short steep walls. */
  terrace(h: number, step: number): number {
    const t = h / step;
    const f = t - Math.floor(t);
    return (Math.floor(t) + smoothstep(0.8, 1, f)) * step;
  }

  /** How far the canyon wall stands from the road on one side (metres). */
  canyonWall(s: number, side: number, x: number, z: number): number {
    const n = this.n;
    // (At most ~190 m out with the ledges, inside the tightest canyon bend, so walls never meet a bend's far side.)
    return 34 + n(s * 0.0032, 40 + side * 20) ** 1.4 * 118 + (n(x * 0.035, z * 0.035 + 44) - 0.5) * 16;
  }

  /** The land of one landscape, relative to the base. */
  of(b: Biome, c: ReliefCtx): number {
    const { x, z, dist } = c;
    const n = this.n;
    switch (b) {
      case 'farm':
        return this.roll(x, z, 6);
      case 'pasture':
        return this.roll(x, z, 9);
      case 'meadow':
        return this.roll(x, z, 13);
      case 'prairie':
        // Flat to the horizon: a long low swell and nothing else.
        return (n(x * 0.0022, z * 0.0022 + 60) - 0.5) * 4 + (n(x * 0.03, z * 0.03) - 0.5) * 0.5;
      case 'forest':
        return this.roll(x, z, 11) + Math.max(0, n(x * 0.0015, z * 0.0015 + 130) - 0.5) * 120 * smoothstep(200, 900, dist);
      case 'birch':
        return this.roll(x, z, 9) + Math.max(0, n(x * 0.0018, z * 0.0018 + 140) - 0.5) * 90 * smoothstep(200, 900, dist);
      case 'pine':
        // Hilly forest, with ridges rising behind.
        return this.roll(x, z, 17, 0.005) + Math.max(0, this.range(x, z) - 0.25) * 420 * smoothstep(150, 1100, dist);
      case 'lake':
        return this.roll(x, z, 6) + Math.max(0, n(x * 0.0015, z * 0.0015 + 150) - 0.45) * 160 * smoothstep(400, 1400, dist);
      case 'wetland': {
        // Low marsh just above the water, broken by pools; the road runs on a raised bed.
        const marsh = -4.4 - c.base + (n(x * 0.05, z * 0.05 + 8) - 0.5) * 0.5;
        const pool = smoothstep(0.58, 0.66, n(x * 0.022, z * 0.022 + 160) * 0.7 + n(x * 0.08, z * 0.08 + 170) * 0.3) * smoothstep(14, 30, dist);
        return marsh - pool * 1.3;
      }
      case 'coast': {
        // Hills on the landward side; the sea itself is laid on in route.ground().
        const land = this.roll(x, z, 8);
        if (c.d >= 0) return land;
        return land + Math.max(0, n(x * 0.003, z * 0.003 + 180) - 0.3) * 70 * smoothstep(30, 300, dist);
      }
      case 'desert':
        return this.roll(x, z, 3) * 0.7 + this.mesas(x, z) * smoothstep(220, 600, dist);
      case 'canyon': {
        // Red-rock walls in ledges, opening and closing beside the road; a high plateau beyond.
        const H = 70 + n(x * 0.0015, z * 0.0015 + 400) * 90;
        const wd = this.canyonWall(c.s, c.d >= 0 ? 0 : 1, x, z) * (1 - c.bends) + 30 * c.bends;
        // Five ledges over ~34 m, each riser spread over a couple of grid cells (the land is on a 2 m
        // grid: a steeper riser only cuts saw-teeth), the treads of different depths along the wall;
        // a talus apron of fallen rock banked against the foot.
        const f = clamp((dist + 3 - wd) / 34, 0, 1);
        const t = clamp(f * 5 + (n(x * 0.013, z * 0.013 + 77) - 0.5) * 0.7, 0, 5);
        const ft = t - Math.floor(t);
        const rise = 0.3 + 0.25 * n(x * 0.021, z * 0.021 + 91);
        const ledges = (Math.floor(t) + smoothstep(1 - rise, 1, ft)) / 5;
        const wall = H * (f >= 1 ? 1 : ledges);
        const talus = H * 0.16 * smoothstep(wd - 22, wd + 4, dist) ** 2;
        return this.roll(x, z, 2) + Math.max(wall, talus) + this.mesas(x + 3000, z) * 0.7 * smoothstep(400, 900, dist);
      }
      case 'mountain': {
        // Steep slopes up from the road, big ranges behind with snow on the crests;
        // here and there the passenger side drops away into a valley.
        const A = 30 + 1450 * smoothstep(20, 1500, dist) ** 0.6;
        let h = A * (this.range(x, z) ** 1.35 * 0.9 + 0.1) + this.roll(x, z, 6, 0.01);
        // (Fixed in the world, not along the road: where the nearest road changes, between hairpin
        // legs or across a bend, the land must not jump.)
        const v = smoothstep(0.36, 0.5, n(x * 0.0011, z * 0.0011 + 77));
        h -= v * (A * 0.4 + 60) * smoothstep(3, 160, dist) ** 0.8 * (1 - smoothstep(450, 1100, dist));
        return h;
      }
      case 'vineyard':
        // Rolling slopes, rounder and higher than farmland.
        return this.roll(x, z, 22, 0.005) + (n(x * 0.0025, z * 0.0025 + 190) - 0.35) * 70 * smoothstep(40, 400, dist);
      case 'paddy': {
        // A flat valley floor, hillsides terraced in steps, karst towers beyond.
        const hill = Math.min(60, Math.max(0, dist - 22) * (0.14 + n(x * 0.008, z * 0.008 + 200) * 0.22));
        const swell = (n(x * 0.012, z * 0.012 + 210) - 0.5) * 6 * smoothstep(20, 60, dist);
        const raw = Math.max(0, hill + swell);
        const f = raw / 1.7 - Math.floor(raw / 1.7);
        this.tread = raw > 0.3 ? 1 - smoothstep(0.7, 0.8, f) : 0;
        return this.terrace(raw, 1.7) + this.karst(x, z) * smoothstep(300, 800, dist);
      }
      case 'bamboo': {
        // Steep rounded hills close in, karst towers behind.
        const hill = n(x * 0.009, z * 0.009 + 220) ** 1.5 * 60 * smoothstep(8, 80, dist);
        return hill + this.roll(x, z, 5) + this.karst(x + 1700, z) * smoothstep(200, 700, dist);
      }
    }
  }
}
