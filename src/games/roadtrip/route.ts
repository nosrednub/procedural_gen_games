// The route: the endless road, decided by distance alone, so a seed always drives
// the same way. Planned a little ahead of the car as it goes; it never ends.
//
// The road is a curve on the ground, measured by `s` (metres driven). Its pieces
// are long straights, long gentle bends, and now and then a crossroads where the
// car stops (a stop light or a stop sign) and either drives on or turns a corner.
// Over mountain passes it winds, and climbs the steepest slopes in a stack of
// hairpins. The road wanders but keeps an overall direction, so (hairpins aside)
// it never comes back near itself and the land around it can be fixed in the world.
//
// The road has a height too (`roadY`): flat in the marshes and by lakes, rolling
// gently over farmland, climbing at up to about 7% over a pass. The land meets it:
// cut into hillsides with banks, filled across dips.
//
// Things beside the road are placed in road coordinates (s, d): d is the distance
// to the right of the car's lane centre (the passenger side, the window the child
// looks out of); negative d is the oncoming lane and beyond. `worldOf` turns them
// into world (x, z). The land itself is a function of world position (`ground`).
//
// The landscapes come in regions (terrain-regions.ts): the American West, the Alps,
// southern China... Each landscape's land has its own shape (terrain-relief.ts).
//
// The lines a hand can follow (power lines, fences, bridges, the tree line) are
// Guides: a height along the road at a fixed d. The same Guide draws the wire,
// steers the autopilot hand and scores the player, so they can never disagree.
import { RNG, Noise2D, makeNoise2D, hash3, lerp, smoothstep, clamp } from '../../engine/rng';
import { Journey, LOW, REGIONS } from './terrain-regions';
import { Relief, ReliefCtx } from './terrain-relief';

/**
 * Landscapes the road passes through, from around the world. The terrain agent owns how each
 * one is generated (route.ts, land.ts); scenery, weather and traffic read the name.
 */
export type Biome =
  | 'farm' | 'pasture' | 'meadow' | 'prairie' // open farmland and grassland
  | 'forest' | 'pine' | 'birch' // woods: mixed broadleaf, conifer, birch
  | 'lake' | 'wetland' | 'coast' // water
  | 'desert' | 'canyon' // dry: sagebrush flats and mesas, red-rock canyon
  | 'mountain' // a mountain pass: climbing, switchbacks, snow up high
  | 'vineyard' | 'paddy' | 'bamboo'; // Europe's vine hills, Asia's rice terraces and bamboo
/** Every landscape, in a fixed order (index = a landscape's number in weight arrays). */
export const BIOMES: readonly Biome[] = ['farm', 'pasture', 'meadow', 'prairie', 'forest', 'pine', 'birch', 'lake', 'wetland', 'coast', 'desert', 'canyon', 'mountain', 'vineyard', 'paddy', 'bamboo'];
export const BIOME_INDEX = Object.fromEntries(BIOMES.map((b, i) => [b, i])) as Record<Biome, number>;
export type FenceKind = 'rail' | 'wire' | 'stone';
/** Landscapes with a tree line along the road. */
export const WOODED: ReadonlySet<Biome> = new Set<Biome>(['forest', 'pine', 'birch', 'bamboo']);

export type GuideKind = 'wire' | 'bridge' | 'fence' | 'trees' | 'clouds';

/** Lane layout across the road (d, metres). The car's lane is centred on d = 0. */
export const ROAD = { near: 2.6, far: -5.4, centre: -1.8, shoulder: 4.2, verge: 7 };
/** The white edge line on the passenger side (the lane is 3.6 m; a paved shoulder beyond it). */
export const EDGE = 1.8;
/** Height of the water in rivers, lakes and the sea (the road is at 0 wherever there is water). */
export const WATER = -5;
/** Road samples every STEP metres. */
const STEP = 2;
/** Metres over which one landscape becomes the next. */
export const BLEND = 300;
/** The steepest the road climbs (rise per metre). */
export const MAX_GRADE = 0.07;

export interface Stretch {
  i: number;
  biome: Biome;
  s0: number;
  s1: number;
  /** How hilly the land beyond the verge is, metres. */
  hills: number;
  /** The part of the world this stretch belongs to (terrain-regions.ts), e.g. 'Alps'. */
  region: string;
  /** The road's height through the middle of the stretch (the summit, over a pass). */
  level: number;
  /** A coast with cliffs (the road up on the clifftop) rather than beaches. */
  cliff: boolean;
}

/** One piece of road: constant curvature k (1/radius; positive turns right). */
interface Piece {
  s0: number;
  len: number;
  k: number;
  x0: number;
  z0: number;
  h0: number;
}

export type StopKind = 'light' | 'sign';
/** A crossroads: the car stops at `s` (the stop line), then goes on or turns. */
export interface Junction {
  /** The stop line. */
  s: number;
  /** The centre of the crossing. */
  x: number;
  z: number;
  /** Heading of the road coming in. */
  h: number;
  kind: StopKind;
  /** -1 turn left, 0 straight on, 1 turn right. */
  turn: -1 | 0 | 1;
  /** Seeded phase of the light's cycle (seconds). */
  phase: number;
  /** A small town has grown round this crossroads (houses along main street, a stop light): see sights-plan.ts. */
  town?: boolean;
}

/** Testing: ?town makes every crossroads in open country a town with a stop light. */
const TOWN_ALL = typeof location !== 'undefined' && new URLSearchParams(location.search).has('town');
/** Landscapes a small town grows in. */
const TOWNISH: ReadonlySet<Biome> = new Set<Biome>(['farm', 'prairie', 'pasture', 'meadow']);
/** Main street: from this far before the stop line to this far after (no field fences along it). */
export const MAIN_STREET: [number, number] = [-320, 290];

/** A run of power poles beside the road. */
export interface PoleRun {
  s0: number;
  s1: number;
  /** Distance from the lane centre to the line (the road-side wire). */
  d: number;
  spacing: number;
  /** Height of the crossarm above the ground. */
  height: number;
  /** How far the wire droops at mid-span. */
  sag: number;
  /** Pole positions along the road (s), first to last. */
  poles: number[];
}

export interface FenceRun {
  s0: number;
  s1: number;
  d: number;
  kind: FenceKind;
  /** Post spacing. */
  post: number;
  /** Height of the top rail or wire above the ground. */
  top: number;
}

/** A river crossing: the land dips into a valley and the road crosses on a truss bridge. */
/** How big a river crossing is: a creek (one short span), a river, or a wide river (many spans). */
export type CrossingSize = 'creek' | 'river' | 'wide';
export interface Crossing {
  size: CrossingSize;
  /** Where the river crosses the road. */
  s: number;
  /** The deck, from s0 to s1, in spans of `span`. */
  s0: number;
  s1: number;
  span: number;
  /** Half-width of the water. */
  water: number;
  /** Lateral position of the passenger-side truss, and its top chord's lowest and highest. */
  d: number;
  low: number;
  high: number;
  /** World position and heading of the road at the river, for the valley. */
  x: number;
  z: number;
  h: number;
}

/** A stack of hairpins up a steep slope: the road between s0 and s1. */
export interface Switchbacks {
  s0: number;
  s1: number;
  /** The hairpins' radius. */
  radius: number;
}

export interface Guide {
  kind: GuideKind;
  s0: number;
  s1: number;
  /** The line's distance beside the road. */
  d: number;
  /** Height of the line at s (world y), or null where there is none. */
  y(s: number): number | null;
}

/** Rank of a guide kind: lower is preferred when several are in view. */
export const RANK: Record<GuideKind, number> = { bridge: 0, wire: 1, fence: 2, trees: 3, clouds: 4 };

const HILLS: Record<Biome, [number, number]> = {
  farm: [3, 7], pasture: [5, 11], meadow: [8, 16], prairie: [1, 4],
  forest: [6, 14], pine: [10, 22], birch: [5, 12],
  lake: [3, 8], wetland: [1, 3], coast: [6, 14],
  desert: [2, 6], canyon: [4, 10], mountain: [24, 40],
  vineyard: [10, 20], paddy: [6, 16], bamboo: [10, 22],
};
/** The road's height through each landscape: [lowest, highest, chance it runs at the water line]. */
const LEVEL: Record<Biome, [number, number, number]> = {
  farm: [0, 30, 0.5], pasture: [0, 50, 0.3], meadow: [10, 70, 0.2], prairie: [0, 25, 0.5],
  forest: [0, 50, 0.4], pine: [40, 130, 0], birch: [10, 70, 0.2],
  lake: [0, 0, 1], wetland: [0, 0, 1], coast: [0, 0, 1],
  desert: [0, 50, 0.4], canyon: [0, 30, 0.5], mountain: [0, 0, 0],
  vineyard: [20, 80, 0.1], paddy: [0, 0, 1], bamboo: [10, 60, 0.2],
};
/** How much the road rises and falls over the land (metres). */
const ROLL: Record<Biome, number> = {
  farm: 4, pasture: 6, meadow: 7, prairie: 1.5, forest: 6, pine: 8, birch: 6, lake: 2, wetland: 0, coast: 5,
  desert: 3, canyon: 3, mountain: 0, vineyard: 8, paddy: 0, bamboo: 6,
};
/** Chance of a river crossing in a stretch (only where the road runs at the water line). */
const RIVER: Record<Biome, number> = {
  farm: 0.8, pasture: 0.8, meadow: 0.8, prairie: 0.6, forest: 0.95, pine: 0.85, birch: 0.85, lake: 0.95, wetland: 0.8, coast: 0.6,
  desert: 0.1, canyon: 0.6, mountain: 0, vineyard: 0.7, paddy: 0.85, bamboo: 0.75,
};
/** Ordinary ramps between levels (rise per metre), and the climb over a pass. */
const RAMP = 0.045;
const CLIMB = 0.065;
/** How much further than asked the road is planned (see ensure). */
const PLAN_PAD = 4000;

export interface RoadPoint {
  x: number;
  z: number;
  /** Heading: forward is (cos h, sin h) in (x, z); right is (-sin h, cos h). */
  h: number;
}

/** Everything about the land at one point (route.terrain). Shared: copy what you keep. */
export interface TerrainSample {
  /** Ground height (world y). */
  h: number;
  /** Height of the nearest road (or side road). */
  bed: number;
  /** The lowest road within 48 m (or bed). */
  low: number;
  /** The regional land level (smooth, fixed in the world). */
  base: number;
  /** Nearest road: distance from the paved edge, signed distance across, and position along. */
  dist: number;
  d: number;
  s: number;
  /** How much of each landscape (by BIOME_INDEX), summing to 1. */
  w: Float32Array;
  /** 0..1 standing water in terraces and marsh (not lakes or the sea, which the water sheet shows). */
  wet: number;
}

export class Route {
  readonly noise: Noise2D;
  readonly stretches: Stretch[] = [];
  readonly junctions: Junction[] = [];
  readonly poles: PoleRun[] = [];
  readonly fences: FenceRun[] = [];
  readonly crossings: Crossing[] = [];
  readonly switchbacks: Switchbacks[] = [];
  /** The overall direction the road keeps to. */
  readonly mean: number;
  private pieces: Piece[] = [];
  private X: number[] = [];
  private Z: number[] = [];
  private H: number[] = [];
  /** Road height at each sample (filled a stretch at a time, once the stretch is laid). */
  private Y: number[] = [];
  /** Road samples by cell, for "where is the nearest road": fine near the road, coarser further out. */
  private tiers = TIERS.map((t) => ({ ...t, cells: new Map<number, number[]>() }));
  /** Side roads at junctions (straight arms), by the same cells. */
  private arms: { x: number; z: number; h: number; len: number; y: number }[] = [];
  private armCells = new Map<number, number[]>();
  /** Control points for the regional land: every so often along the road, its height and landscape. */
  private CX: number[] = [];
  private CZ: number[] = [];
  private CY: number[] = [];
  private CA: number[] = [];
  private CB: number[] = [];
  private CW: number[] = [];
  private ctrlCells = new Map<number, number[]>();
  /** Every fourth control point in big cells: the landscapes far from any road blend over these, so they never jump where the nearest road changes. */
  private wideCells = new Map<number, number[]>();
  private planned = 0;
  private rng: RNG;
  private journey: Journey;
  private relief: Relief;

  constructor(readonly seed: number) {
    this.rng = new RNG(hash3(seed, 77, 1));
    this.noise = makeNoise2D(new RNG(hash3(seed, 5, 9)));
    this.relief = new Relief(this.noise);
    this.mean = this.rng.range(0, Math.PI * 2);
    this.pieces.push({ s0: 0, len: 0, k: 0, x0: 0, z0: 0, h0: this.mean });
    // ?biome=desert starts the drive in that landscape; ?region=alps in that part of the world.
    let start: Biome | null = null;
    let region: string | null = null;
    if (typeof location !== 'undefined') {
      const p = new URLSearchParams(location.search);
      const b = p.get('biome');
      if (b && (BIOMES as readonly string[]).includes(b)) start = b as Biome;
      region = p.get('region');
    }
    this.journey = new Journey(new RNG(hash3(seed, 77, 2)), start, region);
    this.addStretch();
  }

  /**
   * Plan the road at least as far as s, and a good way beyond: winding roads and
   * hairpins can bring road far ahead (in s) back within sight of the land being
   * built, and land is built once, so the road must be planned before the land near it.
   */
  ensure(s: number): void {
    if (this.planned >= s) return;
    while (this.planned < s + PLAN_PAD) this.addStretch();
  }

  // ---- The curve -----------------------------------------------------------------

  private get end(): RoadPoint {
    const p = this.pieces[this.pieces.length - 1];
    return { ...this.pieceAt(p, p.len) };
  }

  private pieceAt(p: Piece, u: number): RoadPoint {
    const h = p.h0 + p.k * u;
    if (Math.abs(p.k) < 1e-7) return { x: p.x0 + Math.cos(p.h0) * u, z: p.z0 + Math.sin(p.h0) * u, h };
    return { x: p.x0 + (Math.sin(h) - Math.sin(p.h0)) / p.k, z: p.z0 + (Math.cos(p.h0) - Math.cos(h)) / p.k, h };
  }

  private addPiece(len: number, k: number): void {
    const e = this.end;
    const s0 = this.planned;
    const p: Piece = { s0, len, k, x0: e.x, z0: e.z, h0: e.h };
    this.pieces.push(p);
    // Samples (and the nearest-road cells) every STEP metres.
    for (let i = this.X.length; i * STEP <= s0 + len; i++) {
      const q = this.pieceAt(p, i * STEP - s0);
      this.X.push(q.x);
      this.Z.push(q.z);
      this.H.push(q.h);
      for (const t of this.tiers) {
        if (i % t.every) continue;
        const k = key(Math.floor(q.x / t.cell), Math.floor(q.z / t.cell));
        const list = t.cells.get(k);
        if (list) list.push(i);
        else t.cells.set(k, [i]);
      }
    }
    this.planned = s0 + len;
  }

  /** The road at s: position and heading. */
  at(s: number): RoadPoint {
    this.ensure(s + 10);
    const i = Math.max(0, Math.floor(s / STEP));
    const f = s / STEP - i;
    const h0 = this.H[i];
    let dh = this.H[i + 1] - h0;
    dh = Math.atan2(Math.sin(dh), Math.cos(dh));
    return { x: lerp(this.X[i], this.X[i + 1], f), z: lerp(this.Z[i], this.Z[i + 1], f), h: h0 + dh * f };
  }

  /**
   * Height of the road at s (world y). Everything placed on the road uses this;
   * the world is shifted down by it so the car stays at the origin.
   */
  roadY(s: number): number {
    this.ensure(s + 10);
    return this.yAt(s);
  }

  /** roadY without planning (the samples must exist). */
  private yAt(s: number): number {
    const Y = this.Y;
    if (s <= 0) return Y[0] ?? 0;
    const i = Math.floor(s / STEP);
    if (i + 1 >= Y.length) return Y[Y.length - 1] ?? 0;
    return lerp(Y[i], Y[i + 1], s / STEP - i);
  }

  /** The road's grade at s (rise per metre; positive climbing). */
  grade(s: number): number {
    return (this.roadY(s + 4) - this.roadY(s - 4)) / 8;
  }

  /** Curvature at s (1/m, positive = bending right). */
  curve(s: number): number {
    for (let k = this.pieces.length - 1; k > 0; k--) {
      const p = this.pieces[k];
      if (s >= p.s0) return p.k;
    }
    return 0;
  }

  /** World (x, z) of road coordinates (s, d). */
  worldOf(s: number, d: number, out: { x: number; z: number } = { x: 0, z: 0 }): { x: number; z: number } {
    const p = this.at(s);
    out.x = p.x - Math.sin(p.h) * d;
    out.z = p.z + Math.cos(p.h) * d;
    return out;
  }

  /**
   * The nearest road to world (x, z): road coordinates (s, d) and the distance to
   * the paved road (or to a side road at a junction). Exact near the road, rougher
   * further out. Also the road's height there (`y`) and, close by, a smooth blend
   * of all the road heights around (`idw`), so the land between the legs of a
   * hairpin slopes from one to the other.
   */
  near(x: number, z: number): Near {
    const out = NEAR;
    out.dist = Infinity;
    out.arm = Infinity;
    out.idw = NaN;
    out.low = Infinity;
    out.y = 0;
    for (const t of this.tiers) {
      let best = Infinity;
      let bi = -1;
      const fine = t.every === 1;
      let sw = 0;
      let sy = 0;
      const cx = Math.floor(x / t.cell);
      const cz = Math.floor(z / t.cell);
      for (let a = -2; a <= 2; a++)
        for (let b = -2; b <= 2; b++) {
          const list = t.cells.get(key(cx + a, cz + b));
          if (!list) continue;
          for (const i of list) {
            const dx = x - this.X[i];
            const dz = z - this.Z[i];
            const q = dx * dx + dz * dz;
            if (q < best) (best = q), (bi = i);
            if (fine && i < this.Y.length) {
              const w = 1 / ((q + 1) * (q + 1));
              sw += w;
              sy += w * this.Y[i];
              if (q < 48 * 48 && this.Y[i] < out.low) out.low = this.Y[i];
            }
          }
        }
      if (bi < 0 || best > (t.cell * 2) ** 2) continue; // nothing this tier can vouch for: look wider
      if (!fine) {
        // A coarse tier finds the right stretch of road; the nearest point on it comes from the fine
        // samples around (a coarse sample's own heading is no guide round a bend or a hairpin).
        const k = t.every;
        const step = k > 64 ? 4 : 1;
        const last = this.X.length - 1;
        for (let i = Math.max(0, bi - k); i <= Math.min(last, bi + k); i += step) {
          const dx = x - this.X[i];
          const dz = z - this.Z[i];
          const q = dx * dx + dz * dz;
          if (q < best) (best = q), (bi = i);
        }
      }
      const h = this.H[bi];
      const dx = x - this.X[bi];
      const dz = z - this.Z[bi];
      out.s = bi * STEP + dx * Math.cos(h) + dz * Math.sin(h);
      out.d = -dx * Math.sin(h) + dz * Math.cos(h);
      out.dist = out.d > ROAD.near ? out.d - ROAD.near : out.d < ROAD.far ? ROAD.far - out.d : 0;
      out.y = this.yAt(Math.max(0, out.s));
      if (fine && sw > 0) out.idw = sy / sw;
      {
        // Side roads at junctions (searched whatever the tier, so the land doesn't jump where tiers change).
        const ax = Math.floor(x / CELL);
        const az = Math.floor(z / CELL);
        for (let a = -2; a <= 2; a++)
          for (let b = -2; b <= 2; b++) {
            const list = this.armCells.get(key(ax + a, az + b));
            if (!list) continue;
            for (const j of list) {
              const r = this.arms[j];
              const ex = x - r.x;
              const ez = z - r.z;
              const along = ex * Math.cos(r.h) + ez * Math.sin(r.h);
              if (along < -4 || along > r.len) continue;
              const raw = Math.max(0, Math.abs(-ex * Math.sin(r.h) + ez * Math.cos(r.h)) - 3.6);
              // Side roads are only searched within ~64 m: their distance climbs to infinity by then, so the land never jumps.
              if (raw >= 60) continue;
              const dd = raw / (1 - (raw / 60) ** 4);
              if (dd < out.arm) out.arm = dd;
              if (dd < out.dist) (out.y = r.y), (out.idw = r.y);
            }
          }
      }
      out.dist = Math.min(out.dist, out.arm);
      return out;
    }
    return out;
  }

  // ---- Stretches: one landscape for a few minutes ------------------------------------

  private addStretch(): void {
    const i = this.stretches.length;
    const { biome, region } = this.journey.take();
    const next = this.journey.peek().biome;
    const r = new RNG(hash3(this.seed, i, 3));
    const s0 = this.planned;
    const mountain = biome === 'mountain';
    // A landscape lasts a minute or two at cruising speed (a pass a few minutes), so the view keeps changing.
    const len = mountain ? r.range(3800, 5000) : i === 0 ? r.range(1200, 1600) : r.range(1300, 2300);
    const yin = this.Y.length ? this.Y[this.Y.length - 1] : 0;
    const cliff = biome === 'coast' && r.chance(0.5);
    const st: Stretch = { i, biome, s0, s1: s0 + len, hills: r.range(...HILLS[biome]), region, level: 0, cliff };
    this.stretches.push(st);

    // ---- The road's height: up (or down) to this landscape's level, then on to the next's.
    const exit = mountain ? (LOW.has(next) ? 0 : r.range(30, 80)) : 0;
    const keys: [number, number][] = [];
    const ramps: [number, number][] = [];
    let flat: [number, number] = [s0, s0 + len];
    let rivers = r.chance(RIVER[biome]) ? 1 : 0;
    if (mountain) {
      // Over the pass: climb to the summit half way, then down the other side.
      const top = s0 + len * 0.5;
      const summit = Math.min(yin + r.range(240, 360), yin + CLIMB * (top - 80 - s0 - 150), 460);
      const out = Math.max(exit, summit - CLIMB * (s0 + len - 220 - top - 80));
      keys.push([s0, yin], [s0 + 150, yin], [top - 80, summit], [top + 80, summit], [s0 + len - 220, out], [s0 + len, out]);
      ramps.push([s0, s0 + len]);
      flat = [0, 0];
      st.level = summit;
      rivers = 0;
    } else {
      const [lo, hi, zero] = LEVEL[biome];
      let L = rivers || r.chance(zero) ? 0 : r.range(lo, hi);
      if (cliff) (L = r.range(18, 34)), (rivers = 0);
      // Into the mountains the road starts climbing early; down to the water line before a lake or marsh.
      const out = LOW.has(next) ? 0 : next === 'mountain' ? Math.max(L, Math.min(160, yin + RAMP * len * 0.7)) : L;
      const reach = RAMP * len * 0.4;
      L = clamp(L, yin - reach, yin + reach);
      L = clamp(L, out - reach, out + reach);
      const a = s0 + 120;
      const b = a + Math.abs(L - yin) / RAMP;
      const e1 = s0 + len - 150;
      const e0 = e1 - Math.abs(L - out) / RAMP;
      keys.push([s0, yin], [a, yin], [b, L], [e0, L], [e1, out], [s0 + len, out]);
      if (b > a + 1) ramps.push([a, b]);
      if (e1 > e0 + 1) ramps.push([e0, e1]);
      flat = [b + 250, e0 - 250];
      st.level = L;
      if (L !== 0) rivers = 0;
    }

    // ---- Lay the road: straights and long bends, maybe a crossroads, maybe a river,
    // over a pass winding bends and hairpins.
    const crossings: Crossing[] = [];
    const quiet: [number, number][] = []; // stretches of road with no poles or fences (corners, junction mouths, hairpins)
    const zones: [number, number][] = []; // where the road must keep level (junctions, bridges)
    const room = flat[1] - flat[0];
    let junctionAt = Infinity;
    let riverAt = Infinity;
    let townAt = NaN;
    if (!mountain && room > 300) {
      if (i > 0 && r.chance(0.85)) junctionAt = flat[0] + 100 + room * r.range(0, 0.4);
      if (rivers && room > 560) riverAt = flat[0] + room * r.range(0.55, 0.8) - 300;
      if (Math.abs(riverAt - junctionAt) < 700) {
        if (r.chance(0.2)) riverAt = Infinity;
        else junctionAt = Infinity;
      }
    }
    const stacks = mountain ? [s0 + len * r.range(0.14, 0.24), ...(r.chance(0.6) ? [s0 + len * r.range(0.62, 0.7)] : [])] : [];
    const made = { junction: false, river: false, stack: 0 };
    const armsHere: number[] = [];
    while (this.planned < st.s1) {
      const here = this.planned;
      const e = this.end;
      if (!made.junction && here > junctionAt - 400) {
        // Straight up to the stop line, through the crossing, then on (or round the corner).
        made.junction = true;
        this.addPiece(Math.max(80, junctionAt - here), 0);
        const stopS = this.planned;
        const off = this.wander(e.h);
        let turn: -1 | 0 | 1 = r.pick([-1, 0, 1, 1, -1] as const);
        // Keep to the overall direction: never turn further away from it.
        if (turn !== 0 && Math.abs(off + turn * (Math.PI / 2)) > 1.45) turn = 0;
        const centre = this.pieceAt(this.pieces[this.pieces.length - 1], this.pieces[this.pieces.length - 1].len);
        const h = centre.h;
        const cx = centre.x + Math.cos(h) * 9 - Math.sin(h) * ROAD.centre;
        const cz = centre.z + Math.sin(h) * 9 + Math.cos(h) * ROAD.centre;
        const jn: Junction = { s: stopS, x: cx, z: cz, h, kind: r.chance(0.6) ? 'light' : 'sign', turn, phase: r.range(0, 60) };
        // Now and then a small town round a crossroads with a light (its own dice, so no other road changes).
        const tr = new RNG(hash3(this.seed, i, 5113));
        if (TOWN_ALL ? !WOODED.has(biome) && biome !== 'canyon' : TOWNISH.has(biome) && jn.kind === 'light' && tr.chance(0.45)) {
          jn.town = true;
          jn.kind = 'light';
          // Main street runs straight through.
          jn.turn = turn = 0;
          townAt = stopS;
        }
        this.junctions.push(jn);
        // The side roads: the arms the car doesn't take.
        const armsH = [h + Math.PI / 2, h - Math.PI / 2, h].filter((a, k) => !(turn === 1 && k === 0) && !(turn === -1 && k === 1) && !(turn === 0 && k === 2));
        for (const a of armsH) armsHere.push(this.addArm(cx + Math.cos(a) * 7, cz + Math.sin(a) * 7, a, r.range(350, 600)));
        if (turn === 0) this.addPiece(30, 0);
        else {
          // Right turns hug the corner; left turns swing wide across the far lane.
          const R = turn === 1 ? 7.2 : 14.4;
          this.addPiece(4, 0);
          this.addPiece((Math.PI / 2) * R, turn / R);
          this.addPiece(6, 0);
        }
        quiet.push([stopS - 60, this.planned + 60]);
        zones.push([stopS - 200, this.planned + 200]);
        continue;
      }
      if (!made.river && here > riverAt - 300) {
        made.river = true;
        const size: Crossing['size'] = r.pick(['creek', 'creek', 'river', 'river', 'wide'] as const);
        const spans = size === 'creek' ? 1 : size === 'river' ? r.int(2, 4) : r.int(5, 9);
        const span = size === 'creek' ? r.range(14, 22) : r.range(32, 46);
        const lead = r.range(120, 200);
        this.addPiece(lead + spans * span + 80, 0);
        const s0b = here + lead;
        const s1b = s0b + spans * span;
        const mid = this.at((s0b + s1b) / 2);
        const c: Crossing = { size, s: (s0b + s1b) / 2, s0: s0b, s1: s1b, span, water: ((s1b - s0b) / 2) * r.range(0.45, 0.7), d: 4.2, low: 1.9, high: r.range(3.2, 3.7), x: mid.x, z: mid.z, h: mid.h };
        crossings.push(c);
        this.crossings.push(c);
        quiet.push([s0b - 30, s1b + 30]);
        zones.push([s0b - 260, s1b + 260]);
        continue;
      }
      if (made.stack < stacks.length && here > stacks[made.stack] - 150) {
        // Hairpins: the road zig-zags up the slope, each bend a little further on.
        made.stack++;
        const n = r.int(3, 6);
        const leg = r.range(80, 140);
        const R = r.range(19, 23);
        const Rt = 40;
        const first: 1 | -1 = r.chance(0.5) ? 1 : -1;
        const a = this.planned;
        this.addPiece((Math.PI / 2) * Rt, first / Rt);
        let side: number = first;
        for (let k = 0; k < n; k++) {
          this.addPiece(leg * r.range(0.85, 1.15), 0);
          this.addPiece(Math.PI * R, -side / R);
          side = -side;
        }
        this.addPiece(leg, 0);
        this.addPiece((Math.PI / 2) * Rt, -side / Rt);
        this.switchbacks.push({ s0: a, s1: this.planned, radius: R });
        quiet.push([a - 60, this.planned + 60]);
        continue;
      }
      // An ordinary piece: a straight, or a bend that leans back toward the overall direction.
      // Over a pass the bends are tighter and come one after another.
      const nextEvent = Math.min(junctionAt - 400, riverAt - 300, made.stack < stacks.length ? stacks[made.stack] - 150 : Infinity) - here;
      const cap = Math.max(60, nextEvent + 40);
      if (r.chance(mountain ? 0.3 : biome === 'canyon' ? 0.35 : 0.5)) this.addPiece(Math.min(mountain ? r.range(80, 300) : r.range(250, 900), cap), 0);
      else {
        const R = mountain ? r.range(110, 320) : biome === 'canyon' ? r.range(220, 600) : r.range(320, 900);
        let ang = mountain ? r.range(0.4, 1.1) : r.range(0.2, 0.75);
        const off = this.wander(e.h);
        const lim = mountain ? 0.7 : 0.5;
        const dir = Math.abs(off) > lim ? -Math.sign(off) : r.chance(0.5) ? 1 : -1;
        ang = Math.min(ang, cap / R);
        if (ang * R < 20) this.addPiece(Math.max(20, Math.min(cap, 60)), 0);
        else this.addPiece(R * ang, dir / R);
      }
    }
    st.s1 = this.planned;
    const isQuiet = (s: number, pad = 0) => quiet.some(([a, b]) => s > a - pad && s < b + pad);

    this.profile(st, keys, ramps, zones);
    for (const j of armsHere) {
      const arm = this.arms[j];
      arm.y = this.yAt(this.junctions[this.junctions.length - 1].s);
    }

    // Power lines: most landscapes have them, in runs with gaps; forests rarely.
    const poleChance: Record<Biome, number> = { farm: 0.95, pasture: 0.8, meadow: 0.6, prairie: 0.95, forest: 0.3, pine: 0.35, birch: 0.4, lake: 0.55, wetland: 0.7, coast: 0.6, desert: 0.95, canyon: 0.6, mountain: 0.45, vineyard: 0.7, paddy: 0.85, bamboo: 0.5 };
    let s = s0 + (i === 0 ? 20 : r.range(0, 200));
    while (s < st.s1 - 300) {
      const runLen = r.range(800, 2000);
      if (r.chance(poleChance[biome])) {
        const run: PoleRun = { s0: s, s1: Math.min(s + runLen, st.s1 + 300), d: r.range(24, 28), spacing: r.range(88, 104), height: r.range(7.6, 8.2), sag: r.range(2.8, 3.4), poles: [] };
        for (let p = run.s0; p <= run.s1; p += run.spacing * r.range(0.95, 1.05)) {
          if (!isQuiet(p, 20)) run.poles.push(p);
          else if (run.poles.length >= 3) break;
          else run.poles.length = 0;
        }
        if (run.poles.length >= 3) {
          run.s0 = run.poles[0];
          run.s1 = run.poles[run.poles.length - 1];
          this.poles.push(run);
        }
      }
      s += runLen + r.range(150, 600);
    }

    // Fences: pasture always, farms and meadows often; broken at bridges and junctions.
    const fenceChance: Record<Biome, number> = { farm: 0.6, pasture: 1, meadow: 0.7, prairie: 0.7, forest: 0.1, pine: 0.1, birch: 0.15, lake: 0.25, wetland: 0.2, coast: 0.4, desert: 0.5, canyon: 0.3, mountain: 0.3, vineyard: 0.5, paddy: 0.1, bamboo: 0.1 };
    const kinds: Record<Biome, FenceKind[]> = { farm: ['wire', 'rail'], pasture: ['rail', 'rail', 'wire'], meadow: ['stone', 'rail', 'wire'], prairie: ['wire'], forest: ['rail'], pine: ['rail'], birch: ['rail'], lake: ['rail'], wetland: ['wire'], coast: ['stone', 'rail'], desert: ['wire'], canyon: ['wire'], mountain: ['stone', 'rail'], vineyard: ['stone', 'wire'], paddy: ['wire'], bamboo: ['rail'] };
    s = s0 + r.range(30, 200);
    while (s < st.s1 - 200) {
      const runLen = r.range(500, 1400);
      if (r.chance(fenceChance[biome])) {
        const kind = r.pick(kinds[biome]);
        const d = r.range(8.5, 10.5);
        const top = kind === 'stone' ? r.range(1, 1.25) : r.range(1.15, 1.4);
        const post = kind === 'wire' ? r.range(4.5, 6) : kind === 'rail' ? 3 : 1;
        let a = s;
        for (let p = s; p <= Math.min(s + runLen, st.s1); p += 5) {
          const q = isQuiet(p, 10) || (p > townAt + MAIN_STREET[0] - 20 && p < townAt + MAIN_STREET[1] + 20);
          if (q || p + 5 > Math.min(s + runLen, st.s1)) {
            if (p - a > 120) this.fences.push({ s0: a, s1: p, d, kind, post, top });
            a = p + 5;
          }
        }
      }
      s += runLen + r.range(150, 500);
    }
  }

  /**
   * Fill in the road's height over a newly laid stretch: through the key heights,
   * rolling gently where it is level (never at junctions or bridges), smoothed into
   * long vertical curves and kept under the steepest grade.
   */
  private profile(st: Stretch, keys: [number, number][], ramps: [number, number][], zones: [number, number][]): void {
    const i0 = this.Y.length;
    const i1 = this.X.length - 1;
    const n = i1 - i0 + 1;
    if (n <= 0) return;
    const r = new RNG(hash3(this.seed, st.i, 31));
    const amp = ROLL[st.biome] * r.range(0.6, 1.2);
    const l1 = r.range(900, 1400);
    const l2 = r.range(500, 800);
    const p1 = r.range(0, 7);
    const p2 = r.range(0, 7);
    const end = keys[keys.length - 1][0];
    const outside = (s: number, [a, b]: [number, number]) => (s < a ? a - s : s > b ? s - b : 0);
    const raw = new Float64Array(n);
    for (let k = 0; k < n; k++) {
      const s = (i0 + k) * STEP;
      // Key heights, straight between.
      let y = keys[keys.length - 1][1];
      for (let j = 0; j + 1 < keys.length; j++) {
        const [a, ya] = keys[j];
        const [b, yb] = keys[j + 1];
        if (s <= b) {
          y = s <= a ? ya : lerp(ya, yb, (s - a) / Math.max(1e-6, b - a));
          break;
        }
      }
      // Rolling, faded out near the ends, on ramps and at junctions and bridges.
      let m = smoothstep(st.s0 + 150, st.s0 + 400, s) * (1 - smoothstep(end - 400, end - 150, s));
      for (const z of ramps) m *= smoothstep(0, 220, outside(s, z));
      for (const z of zones) m *= smoothstep(0, 220, outside(s, z));
      const roll = amp * (Math.sin((s / l1) * Math.PI * 2 + p1) * 0.6 + Math.sin((s / l2) * Math.PI * 2 + p2) * 0.4 + 0.4);
      raw[k] = Math.max(0, y + roll * m);
    }
    // Long vertical curves: a box filter, twice (it never steepens a grade).
    const box = (src: Float64Array, w: number) => {
      const out = new Float64Array(n);
      let acc = 0;
      const at = (k: number) => src[clamp(k, 0, n - 1)];
      for (let k = -w; k <= w; k++) acc += at(k);
      for (let k = 0; k < n; k++) {
        out[k] = acc / (2 * w + 1);
        acc += at(k + w + 1) - at(k - w);
      }
      return out;
    };
    const smooth = box(box(raw, 25), 25);
    // Bridges and junctions exactly level.
    for (let k = 0; k < n; k++) {
      const s = (i0 + k) * STEP;
      for (const z of zones) if (s > z[0] + 60 && s < z[1] - 60) smooth[k] = raw[k];
    }
    // And never steeper than the steepest grade (a safety net: the keys already keep to it).
    let prev = i0 > 0 ? this.Y[i0 - 1] : smooth[0];
    for (let k = 0; k < n; k++) {
      const v = clamp(smooth[k], prev - MAX_GRADE * STEP, prev + MAX_GRADE * STEP);
      this.Y.push(v);
      prev = v;
    }
    // Control points for the land around: the road's height and landscape every 80 m.
    for (let i = i0; i <= i1; i++) {
      if (i % 40) continue;
      const s = i * STEP;
      const { a, b, w } = this.biomeAt(s);
      const j = this.CX.length;
      this.CX.push(this.X[i]);
      this.CZ.push(this.Z[i]);
      this.CY.push(this.Y[i]);
      this.CA.push(BIOME_INDEX[a]);
      this.CB.push(BIOME_INDEX[b]);
      this.CW.push(w);
      const k = key(Math.floor(this.X[i] / CTRL), Math.floor(this.Z[i] / CTRL));
      const list = this.ctrlCells.get(k);
      if (list) list.push(j);
      else this.ctrlCells.set(k, [j]);
      if (j % 4 === 0) {
        const kw = key(Math.floor(this.X[i] / WIDE), Math.floor(this.Z[i] / WIDE));
        const lw = this.wideCells.get(kw);
        if (lw) lw.push(j);
        else this.wideCells.set(kw, [j]);
      }
    }
  }

  /** How far heading h has wandered from the road's overall direction (radians, signed). */
  private wander(h: number): number {
    const d = h - this.mean;
    return Math.atan2(Math.sin(d), Math.cos(d));
  }

  private addArm(x: number, z: number, h: number, len: number): number {
    const j = this.arms.length;
    this.arms.push({ x, z, h, len, y: 0 });
    for (let u = 0; u <= len; u += CELL / 2) {
      const k = cell(x + Math.cos(h) * u, z + Math.sin(h) * u);
      const list = this.armCells.get(k);
      if (!list) this.armCells.set(k, [j]);
      else if (!list.includes(j)) list.push(j);
    }
    return j;
  }

  /** Side roads, for drawing (y: the side road's height, level with the junction). */
  get sideRoads(): readonly { x: number; z: number; h: number; len: number; y: number }[] {
    return this.arms;
  }

  stretchAt(s: number): Stretch {
    this.ensure(s);
    const S = this.stretches;
    for (let k = S.length - 1; k >= 0; k--) if (s >= S[k].s0) return S[k];
    return S[0];
  }

  /** The landscape at s, with its neighbour where two meet: `w` is how much of `b`. */
  biomeAt(s: number): { a: Biome; b: Biome; w: number } {
    const st = this.stretchAt(s);
    const next = this.stretches[st.i + 1];
    if (next && s > st.s1 - BLEND) return { a: st.biome, b: next.biome, w: smoothstep(st.s1 - BLEND, st.s1, s) };
    // The next stretch isn't laid yet, but the journey knows what it will be.
    if (!next && s > st.s1 - BLEND) return { a: st.biome, b: this.journey.peek().biome, w: smoothstep(st.s1 - BLEND, st.s1, s) };
    return { a: st.biome, b: st.biome, w: 0 };
  }

  /** 0..1: how much of a biome there is at s. */
  /** How wooded the road is at s (forest, pine, birch, bamboo), and which of those leads: these have a tree line the hand can ride. */
  woods(s: number): { amount: number; biome: Biome } {
    const { a, b, w } = this.biomeAt(s);
    const wa = WOODED.has(a) ? 1 - w : 0;
    const wb = WOODED.has(b) ? w : 0;
    return { amount: wa + wb, biome: wb > wa ? b : a };
  }

  amount(s: number, biome: Biome): number {
    const { a, b, w } = this.biomeAt(s);
    return (a === biome ? 1 - w : 0) + (b === biome ? w : 0);
  }

  /** The region (part of the world) at s, e.g. 'Alps'. All the names: REGIONS. */
  regionAt(s: number): string {
    return this.stretchAt(s).region;
  }
  static readonly regions = REGIONS.map((r) => r.name);

  hillsAt(s: number): number {
    const st = this.stretchAt(s);
    const next = this.stretches[st.i + 1];
    return next ? lerp(st.hills, next.hills, smoothstep(st.s1 - BLEND, st.s1, s)) : st.hills;
  }

  crossingAt(s: number, pad = 0): Crossing | null {
    for (const c of this.crossings) if (s > c.s0 - pad && s < c.s1 + pad) return c;
    return null;
  }

  /** The next junction at or after s. */
  junctionAfter(s: number): Junction | null {
    this.ensure(s + 800);
    for (const j of this.junctions) if (j.s >= s) return j;
    return null;
  }

  /** 0..1: how close s is to a stack of hairpins (1 within one). */
  bendsAt(s: number): number {
    let v = 0;
    for (const z of this.switchbacks) {
      if (z.s0 > s + 400) break;
      const o = s < z.s0 ? z.s0 - s : s > z.s1 ? s - z.s1 : 0;
      v = Math.max(v, 1 - smoothstep(0, 300, o));
    }
    return v;
  }

  // ---- The land ------------------------------------------------------------------

  /** Ground height at world (x, z). Depends only on (x, z) and the planned road. */
  ground(x: number, z: number): number {
    return this.terrain(x, z).h;
  }

  /**
   * The land at world (x, z). The road bed is exactly the road; past the verge the
   * land rises (or falls) to each landscape's own shape, from the road's height near
   * it to a regional level further out (so a road high on a pass has hillsides cut
   * above it and slopes falling below). Then the water: lakes and the sea on the
   * passenger side, river valleys at each bridge.
   */
  terrain(x: number, z: number): TerrainSample {
    const T = SAMPLE;
    const n = this.noise;
    const q = this.near(x, z);
    const known = q.dist < Infinity;
    const s = known ? Math.max(0, q.s) : 0;
    const dist = known ? q.dist : 8000;
    const d = known ? q.d : 8000;
    const E = this.regional(x, z, T.w);
    // Near the road the landscape is exactly the road's; further out, the regional mix.
    // (Only close in: further out the nearest road can jump between stretches, and the land must not.)
    const exact = REG.cov > 0 ? 1 - smoothstep(20, 120, dist) : 1;
    if (exact > 0) {
      const { a, b, w } = this.biomeAt(s);
      for (let k = 0; k < T.w.length; k++) T.w[k] *= 1 - exact;
      T.w[BIOME_INDEX[a]] += exact * (1 - w);
      T.w[BIOME_INDEX[b]] += exact * w;
    }
    const bed = known ? q.y : E;
    const idw = q.idw === q.idw ? q.idw : bed;
    const base = lerp(idw, E, smoothstep(10, 55, dist));
    const st = this.stretchAt(s);
    const ctx = RCTX;
    ctx.x = x;
    ctx.z = z;
    ctx.dist = dist;
    ctx.d = d;
    ctx.s = s;
    ctx.st = st;
    ctx.base = base;
    ctx.bends = this.bendsAt(s);
    let relief = 0;
    this.relief.tread = 0;
    for (let k = 0; k < T.w.length; k++) if (T.w[k] > 0.003) relief += T.w[k] * this.relief.of(BIOMES[k], ctx);
    const tread = this.relief.tread;
    const away = smoothstep(ROAD.verge - ROAD.near, ROAD.verge + 40, dist);
    let h = base + relief * away + (n(x * 0.05, z * 0.05 + 9) - 0.5) * 0.5 * smoothstep(1, 5, dist);
    // Hills never sink below the water by chance: only rivers, lakes, the sea and marsh pools go that low.
    const marsh = T.w[BIOME_INDEX.wetland];
    h = Math.max(h, WATER + 1.5 - marsh * 2.6);
    // The road bed: exactly the road under the pavement, a shallow ditch beside it.
    h = lerp(bed - 0.1, h, smoothstep(0.6, ROAD.verge - ROAD.near, dist));
    h -= 0.55 * Math.exp(-(((dist - 2.6) / 1.1) ** 2));
    // The lake, on the passenger side: a wide water with a far shore.
    if (known && d > 0) {
      const shore = this.shoreAt(s);
      if (shore < Infinity) h = lerp(h, WATER - 4, smoothstep(shore - 16, shore + 26, d) * (1 - smoothstep(shore + 380, shore + 520, d)));
      // The sea: beaches, or cliffs falling straight in.
      const sea = T.w[BIOME_INDEX.coast];
      if (sea > 0.01) {
        // Clifftops close by the road (so the sea shows below them), beaches further off.
        const shore = (st.cliff ? 36 + n(s * 0.004, 90) * 40 : 46 + n(s * 0.0028, 90) * 120) + (n(x * 0.02, z * 0.02 + 91) - 0.5) * (st.cliff ? 14 : 24);
        if (st.cliff) h -= smoothstep(8, shore, d) * 7 * sea;
        const f = st.cliff ? smoothstep(shore, shore + 9, d) : smoothstep(shore - 30, shore + 70, d);
        h = lerp(h, WATER - 8 - smoothstep(shore, shore + 600, d) * 10, f * smoothstep(0.15, 0.7, sea));
      }
    }
    // River valleys.
    for (const c of this.crossings) {
      if (known && Math.abs(c.s - s) > 4000) continue;
      const dx = x - c.x;
      const dz = z - c.z;
      const along = Math.abs(dx * Math.cos(c.h) + dz * Math.sin(c.h)); // across the river
      const up = Math.abs(-dx * Math.sin(c.h) + dz * Math.cos(c.h)); // along the river
      if (up > 1400) continue;
      const half = (c.s1 - c.s0) / 2;
      if (along < half + 70) {
        // Flat floor, steep banks near the water. At the road it meets the bridge ends exactly.
        const edge = half + 60 * smoothstep(4, 30, known ? Math.abs(q.d) : 99);
        const v = 1 - smoothstep(c.water * 0.75, edge, along);
        const floor = along < c.water ? WATER - 2.5 : WATER + 1.2;
        h = lerp(h, floor, v);
      }
    }
    // Standing water in the paddies' terraces and the marsh.
    const pad = T.w[BIOME_INDEX.paddy];
    T.wet = pad > 0.05 ? smoothstep(0.3, 0.8, pad) * tread * smoothstep(24, 34, dist) * smoothstep(1, 4, dist - 22) : 0;
    if (marsh > 0.05) T.wet = Math.max(T.wet, marsh * smoothstep(WATER + 1.2, WATER + 0.5, h));
    T.h = h;
    T.bed = bed;
    T.low = Math.min(bed, q.low);
    T.base = E;
    T.dist = dist;
    T.d = d;
    T.s = s;
    return T;
  }

  /**
   * The regional land level at (x, z): a smooth blend of the road's heights around
   * (within CTRL_R), fading to a gentle world-wide level where there's no road.
   * Fills `w` with the landscapes around, by the same blend.
   */
  private regional(x: number, z: number, w: Float32Array): number {
    w.fill(0);
    let sw = 0;
    let sy = 0;
    const cx = Math.floor(x / CTRL);
    const cz = Math.floor(z / CTRL);
    const R2 = CTRL_R * CTRL_R;
    for (let a = -2; a <= 2; a++)
      for (let b = -2; b <= 2; b++) {
        const list = this.ctrlCells.get(key(cx + a, cz + b));
        if (!list) continue;
        for (const j of list) {
          const dx = x - this.CX[j];
          const dz = z - this.CZ[j];
          const q = dx * dx + dz * dz;
          if (q >= R2) continue;
          const u = 1 - q / R2;
          const k = u * u * u;
          sw += k;
          sy += k * this.CY[j];
          w[this.CA[j]] += k * (1 - this.CW[j]);
          w[this.CB[j]] += k * this.CW[j];
        }
      }
    REG.cov = sw;
    if (sw > 0) for (let k = 0; k < w.length; k++) w[k] /= sw;
    // Far from every road: blend the landscapes of all the roads within a few kilometres, so where
    // two legs of the road are about as far away the land doesn't jump from one landscape to the
    // other (a mountain range ending in a kilometre-high wall). Fades into the close blend above.
    if (sw < 0.3) {
      const wc = WIDE_W.fill(0);
      let sc = 0;
      const wx = Math.floor(x / WIDE);
      const wz = Math.floor(z / WIDE);
      const RW2 = WIDE_R * WIDE_R;
      for (let a = -4; a <= 4; a++)
        for (let b = -4; b <= 4; b++) {
          const list = this.wideCells.get(key(wx + a, wz + b));
          if (!list) continue;
          for (const j of list) {
            const dx = x - this.CX[j];
            const dz = z - this.CZ[j];
            const q = dx * dx + dz * dz;
            if (q >= RW2) continue;
            const u = 1 - q / RW2;
            const k = u * u * u;
            sc += k;
            wc[this.CA[j]] += k * (1 - this.CW[j]);
            wc[this.CB[j]] += k * this.CW[j];
          }
        }
      if (sc > 0) {
        const t = sw > 0 ? smoothstep(0, 0.3, sw) : 0;
        for (let k = 0; k < w.length; k++) w[k] = lerp(wc[k] / sc, w[k], t);
        REG.cov = Math.max(sw, 1e-6);
      }
    }
    const far = 8 + (this.noise(x * 0.0003, z * 0.0003 + 800) - 0.5) * 30;
    return (sy + 0.25 * far) / (sw + 0.25);
  }

  /** Distant mountains (kept for anything that asked before): the ranges' height at (x, z). */
  mountains(x: number, z: number, _s: number): number {
    return this.relief.range(x, z) * 600;
  }

  /** Where the lake shore is (d), or Infinity when there's no lake at s. */
  shoreAt(s: number): number {
    const lake = this.amount(s, 'lake');
    return lake > 0.02 ? lerp(260, 34, smoothstep(0, 0.6, lake)) + (this.noise(s * 0.006, 3) - 0.5) * 40 : Infinity;
  }

  // ---- The lines the hand follows -------------------------------------------------

  /** Height of the road-side wire at s, or null outside the run. */
  wireY(run: PoleRun, s: number): number | null {
    const P = run.poles;
    if (s < P[0] || s > P[P.length - 1]) return null;
    let k = 0;
    while (k < P.length - 2 && s > P[k + 1]) k++;
    const a = P[k];
    const b = P[k + 1];
    const u = (s - a) / (b - a);
    const ya = this.groundAt(a, run.d) + run.height;
    const yb = this.groundAt(b, run.d) + run.height;
    // A catenary, close enough: a parabola between the two attachment points.
    return lerp(ya, yb, u) - run.sag * 4 * u * (1 - u) * ((b - a) / run.spacing) ** 2;
  }

  fenceY(f: FenceRun, s: number): number | null {
    if (s < f.s0 || s > f.s1) return null;
    const g = this.groundAt(s, f.d) + f.top;
    if (f.kind !== 'wire') return g;
    const u = ((s - f.s0) / f.post) % 1; // wire droops a little between posts
    return g - 0.08 * 4 * u * (1 - u);
  }

  /** The top chord of the bridge truss: a low polygonal arch over every span (a camelback). */
  bridgeY(c: Crossing, s: number): number | null {
    if (s < c.s0 || s > c.s1) return null;
    const u = ((s - c.s0) / c.span) % 1;
    const p = Math.min(4, Math.floor(u * 5));
    const h = (v: number) => c.low + (c.high - c.low) * Math.sin(Math.PI * clamp(v, 0, 1)) ** 0.8;
    return lerp(h(p / 5), h((p + 1) / 5), u * 5 - p);
  }

  /** The tree line in a forest: the tops of the trees nearest the road on the passenger side. */
  readonly treeD = 24;
  treeY(s: number): number {
    const n = this.noise;
    return this.groundAt(s, this.treeD) + 11 + (n(s * 0.03, 40) - 0.5) * 7 + (n(s * 0.11, 41) - 0.5) * 2.2;
  }

  /** Ground height at road coordinates. */
  groundAt(s: number, d: number): number {
    // Lines along the road ask for the same points over and over: remember them.
    const k = Math.round(s * 4) * 1000 + Math.round(d * 4);
    const hit = this.memo.get(k);
    if (hit !== undefined) return hit;
    const p = this.worldOf(s, d, tmp);
    const h = this.ground(p.x, p.z);
    if (this.memo.size > 60000) this.memo.clear();
    this.memo.set(k, h);
    return h;
  }
  private memo = new Map<number, number>();

  /** Every road-side guide that covers some of [a, b]. (The clouds are the sky's.) */
  guides(a: number, b: number): Guide[] {
    this.ensure(b + 100);
    const out: Guide[] = [];
    for (const run of this.poles) if (run.s1 > a && run.s0 < b) out.push({ kind: 'wire', s0: run.s0, s1: run.s1, d: run.d, y: (s) => this.wireY(run, s) });
    // Bridges give their own line (crossings.ts: each bridge style has its own shape).
    for (const f of this.fences) if (f.s1 > a && f.s0 < b) out.push({ kind: 'fence', s0: f.s0, s1: f.s1, d: f.d, y: (s) => this.fenceY(f, s) });
    out.push({ kind: 'trees', s0: a, s1: b, d: this.treeD, y: (s) => (this.woods(s).amount > 0.6 && !this.crossingAt(s, 40) ? this.treeY(s) : null) });
    return out;
  }
}

const CELL = 32;
/** Nearest-road search tiers: cell size, and which samples (every n-th) each holds. */
const TIERS = [
  { cell: 32, every: 1 },
  { cell: 256, every: 16 },
  { cell: 1024, every: 64 },
  { cell: 4096, every: 256 },
];
/** Control points for the regional land: cell size and reach. */
const CTRL = 300;
const CTRL_R = 600;
/** The far blend's cells and reach (metres). */
const WIDE = 1200;
const WIDE_R = 4800;
const WIDE_W = new Float32Array(64);
export interface Near {
  s: number;
  d: number;
  dist: number;
  arm: number;
  /** Height of the road (or side road) nearest. */
  y: number;
  /** Close to the road: the road heights around, blended by distance (NaN further out). */
  idw: number;
  /** The lowest road within 48 m (Infinity if none). */
  low: number;
}
const NEAR: Near = { s: 0, d: 0, dist: Infinity, arm: Infinity, y: 0, idw: NaN, low: Infinity };
const SAMPLE: TerrainSample = { h: 0, bed: 0, low: 0, base: 0, dist: 0, d: 0, s: 0, w: new Float32Array(BIOMES.length), wet: 0 };
const REG = { cov: 0 };
const RCTX: ReliefCtx = { x: 0, z: 0, dist: 0, d: 0, s: 0, st: null as unknown as Stretch, base: 0, bends: 0 };
const key = (cx: number, cz: number) => (cx + 32768) * 65536 + (cz + 32768);
const cell = (x: number, z: number) => key(Math.floor(x / CELL), Math.floor(z / CELL));
const tmp = { x: 0, z: 0 };
