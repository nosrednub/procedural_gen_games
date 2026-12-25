// The route: the endless road, decided by distance alone, so a seed always drives
// the same way. Planned a little ahead of the car as it goes; it never ends.
//
// The road is a curve on the ground, measured by `s` (metres driven). Its pieces
// are straights and bends, laid in a character chosen with the landscape (see RoadKind), and now and then a crossroads where the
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
import type { RoadPlan } from './trips';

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

/** (A train's roofs going by and a tunnel's row of wall lamps are lines of their own, with their own names and combos.) */
export type GuideKind = 'wire' | 'bridge' | 'fence' | 'trees' | 'clouds' | 'train' | 'lamps';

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
  /** The road's main character through this landscape (it varies within it: see Route.characters). */
  road: RoadKind;
  /** On a special trip (trips.ts): which of its places this is. (`biome` is then only a stand-in.) */
  place?: string;
}

/**
 * How the road is laid, a stretch at a time, chosen with the landscape: dead straight over
 * prairie and desert (rising and dipping over crests), lazy sweepers through farmland,
 * S-curves along rivers and lakeshores, winding through woods, swinging round headlands
 * on the coast, and over a pass the mountain road with its hairpins.
 */
export type RoadKind = 'straight' | 'sweep' | 'esses' | 'winding' | 'headland' | 'pass';
export interface RoadCharacter {
  s0: number;
  s1: number;
  kind: RoadKind;
}
/** How often each landscape lays its road each way (one is the main one; others come and go). */
const CHARACTER: Record<Biome, Partial<Record<RoadKind, number>>> = {
  farm: { sweep: 0.45, straight: 0.35, esses: 0.2 },
  pasture: { sweep: 0.4, esses: 0.3, winding: 0.2, straight: 0.1 },
  meadow: { sweep: 0.35, winding: 0.35, esses: 0.3 },
  prairie: { straight: 0.65, sweep: 0.25, esses: 0.1 },
  forest: { winding: 0.6, esses: 0.2, sweep: 0.2 },
  pine: { winding: 0.55, sweep: 0.25, esses: 0.2 },
  birch: { winding: 0.5, esses: 0.3, sweep: 0.2 },
  bamboo: { winding: 0.6, esses: 0.3, sweep: 0.1 },
  lake: { esses: 0.55, sweep: 0.3, straight: 0.15 },
  wetland: { straight: 0.4, esses: 0.4, sweep: 0.2 },
  coast: { headland: 0.55, esses: 0.25, sweep: 0.2 },
  desert: { straight: 0.6, sweep: 0.2, esses: 0.2 },
  canyon: { esses: 0.5, winding: 0.25, straight: 0.25 },
  mountain: { pass: 1 },
  vineyard: { winding: 0.45, esses: 0.35, sweep: 0.2 },
  paddy: { straight: 0.35, esses: 0.35, sweep: 0.3 },
};
/**
 * The bends of each character: radius range, how far (radians) the road swings either side of the
 * way it is heading, whether bends alternate (S-curves), and the straights between bends.
 * (The car keeps cruising down to about 200 m radius; tighter, it slows a little: see drive.ts.)
 */
const SHAPE: Record<Exclude<RoadKind, 'straight' | 'pass'>, { R: [number, number]; lim: number; alt: number; gap: number; gaps: [number, number] }> = {
  sweep: { R: [450, 1100], lim: 0.5, alt: 0.3, gap: 0.45, gaps: [150, 600] },
  esses: { R: [190, 360], lim: 0.42, alt: 1, gap: 0.3, gaps: [20, 110] },
  winding: { R: [125, 240], lim: 0.6, alt: 0.75, gap: 0.4, gaps: [30, 160] },
  headland: { R: [160, 300], lim: 0.85, alt: 1, gap: 0.5, gaps: [60, 220] },
};
/** Landscapes whose long straights rise and fall over crests (the road ahead dips out of sight). */
const CRESTS: Partial<Record<Biome, [number, number]>> = { prairie: [5, 9], desert: [4, 8], farm: [3, 5.5], pasture: [3.5, 6], canyon: [3, 5] };
/** The road's slow drift on the map: how often it changes where it's heading, how often it swings back the other way, by how much, and the most (radians). */
const AIM = { chance: 0.65, flip: 0.2, swing: [0.35, 0.8] as [number, number], max: 1.2 };
/** Easing into and out of a bend (metres each side; the curvature steps up and down in between). */
const EASE = 45;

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

/** "See more of" (the tablet's trip page, ui-pages.ts): ?town makes every crossroads in open country a town with a stop light. */
const TOWN_ALL = typeof location !== 'undefined' && new URLSearchParams(location.search).has('town');
/** ...?train gives every landscape that can have one a railway; ?tunnel puts a tunnel on every pass and ridge that can have one. */
const RAIL_ALL = typeof location !== 'undefined' && new URLSearchParams(location.search).has('train');
const TUNNEL_ALL = typeof location !== 'undefined' && new URLSearchParams(location.search).has('tunnel');
/** Landscapes a railway runs through, and how often. */
const RAILISH: Partial<Record<Biome, number>> = { farm: 0.7, prairie: 0.6, pasture: 0.5, meadow: 0.45, desert: 0.5, coast: 0.45, canyon: 0.4 };
/** Landscapes a tunnel can bore through a ridge in, and how often one is looked for. */
const TUNNELISH: Partial<Record<Biome, number>> = { mountain: 0.9, canyon: 0.35, pine: 0.35, forest: 0.25, birch: 0.2, bamboo: 0.3, vineyard: 0.2, meadow: 0.12 };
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
export const RANK: Record<GuideKind, number> = { bridge: 0, train: 0, wire: 1, lamps: 1, fence: 2, trees: 3, clouds: 4 };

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
  /** Over a tunnel: the ridge's height with the bore filled in (NaN elsewhere), and whether this is well inside the span. */
  fill: number;
  fillCore: boolean;
}

/**
 * A railway beside the road (train.ts draws it and runs its trains): it comes in from far off
 * (or across the road at a level crossing), runs alongside on the child's side at D metres for a
 * while, and leaves the same ways. The line is laid in the world every RAIL_STEP metres.
 */
export interface Railway {
  /** Road positions it runs alongside (the parallel part). */
  sa: number;
  sb: number;
  /** Where it can be seen from the road: from the first to the last road position it is near. */
  s0: number;
  s1: number;
  /** Its distance beside the road, alongside. */
  D: number;
  /** The line: world x, z, the formation's height y (the rail heads are RAIL_TOP above), heading. */
  X: Float32Array;
  Y: Float32Array;
  Z: Float32Array;
  H: Float32Array;
  /** Level crossings: the road position, the rail sample index there and the angle between them. */
  crossings: { s: number; i: number; ang: number }[];
  /** The samples where it comes alongside and leaves. */
  ia: number;
  ib: number;
  seed: number;
}
/** Metres between railway samples, and the rail heads' height above the formation. */
export const RAIL_STEP = 2;
export const RAIL_TOP = 0.5;

/**
 * A road tunnel through a ridge (tunnel.ts builds its portals, lining and lamps). The ground keeps
 * a slot open over the bore (so nothing of the hill pokes into it) and tunnel.ts lays a lid on it.
 */
export interface Tunnel {
  s0: number;
  s1: number;
  /** The ridge's height over the road, metres. */
  cover: number;
  style: 'stone' | 'concrete';
  lamp: 'sodium' | 'white';
  year: number;
  seed: number;
}
/** The bore across the road: its centre (d), half-width and crown height; the slot kept open; the portal's half-width. */
export const BORE = { dc: -1.4, half: 6, crown: 6, wall: 2.9, slot: 7.6, face: 10.8 };

export class Route {
  readonly noise: Noise2D;
  readonly stretches: Stretch[] = [];
  readonly junctions: Junction[] = [];
  readonly poles: PoleRun[] = [];
  readonly fences: FenceRun[] = [];
  readonly crossings: Crossing[] = [];
  readonly switchbacks: Switchbacks[] = [];
  readonly railways: Railway[] = [];
  readonly tunnels: Tunnel[] = [];
  /** How the road is laid, piece by piece of the journey (in order of s). */
  readonly characters: RoadCharacter[] = [];
  /** Where the road is heading now, against its overall direction (radians): it drifts now and then, so the trip wanders on the map. */
  private aim = 0;
  private aimDir = 1;
  /** Railway samples by 32 m cell (railway index * 1e6 + sample), and the 256 m cells any rail passes. */
  private railCells = new Map<number, number[]>();
  private railBig = new Set<number>();
  /** The overall direction the road keeps to. */
  readonly mean: number;
  private pieces: Piece[] = [];
  private X: number[] = [];
  private Z: number[] = [];
  private H: number[] = [];
  /** Road height at each sample (filled a stretch at a time, once the stretch is laid). */
  private Y: number[] = [];
  /** The land's swell across the road at each sample (long straights over crests), for the land either side. */
  private SW: number[] = [];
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
  private busy = false;
  private pendingRail: Railway | null = null;
  private rng: RNG;
  private journey: Journey;
  private relief: Relief;

  /** `plan`: a special trip lays the road and the ground itself (trips.ts). */
  constructor(readonly seed: number, readonly plan: RoadPlan | null = null) {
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
    // (Not while a railway or tunnel is being fitted to the stretch just laid: its far ends reach past the road's end.)
    if (this.planned >= s || this.busy) return;
    while (this.planned < s + PLAN_PAD) this.addStretch();
  }

  /** One stretch of a special trip's road, laid by the trip: its curve, then its height, and its place's name. */
  private layPlanned(plan: RoadPlan): void {
    const s0 = this.planned;
    const y0 = this.Y.length ? this.Y[this.Y.length - 1] : 0;
    plan.lay({
      i: this.stretches.length,
      s0,
      y0,
      heading: () => this.end.h - this.mean,
      piece: (len, k) => this.addPiece(len, k),
      done: (place, road, y) => {
        for (let k = this.Y.length; k < this.X.length; k++) this.Y.push(y(k * STEP)), this.SW.push(0);
        this.stretches.push({ i: this.stretches.length, biome: 'mountain', s0, s1: this.planned, hills: 0, region: '', level: y0, cliff: false, road, place });
        this.markCharacter(s0, road);
      },
    });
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

  /** The land's swell at road position s (see profile). */
  private swellAt(s: number): number {
    const W = this.SW;
    const i = Math.floor(s / STEP);
    if (i < 0 || i + 1 >= W.length) return 0;
    return lerp(W[i], W[i + 1], s / STEP - i);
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
    // (The last piece starting at or before s; the first is a zero-length start.)
    const P = this.pieces;
    let lo = 0;
    let hi = P.length - 1;
    while (lo < hi) {
      const m = (lo + hi + 1) >> 1;
      if (P[m].s0 <= s) lo = m;
      else hi = m - 1;
    }
    return lo > 0 ? P[lo].k : 0;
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
    if (this.plan) return this.layPlanned(this.plan);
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
    const st: Stretch = { i, biome, s0, s1: s0 + len, hills: r.range(...HILLS[biome]), region, level: 0, cliff, road: 'pass' };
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
    // ---- The road's character: chosen with the landscape (its own dice, so nothing else moves).
    const cr = new RNG(hash3(this.seed, i, 7001));
    // A railway is coming alongside (the same dice planRailway rolls): keep to gentle bends it can follow.
    const railish = RAILISH[biome];
    const railed = railish !== undefined && (RAIL_ALL || (i > 0 && new RNG(hash3(this.seed, i, 6007)).chance(railish)));
    // (A river to cross: the road often follows it in S-curves down to the bridge and away again.)
    const choices = Object.entries(CHARACTER[biome])
      .filter(([k]) => !railed || k === 'straight' || k === 'sweep')
      .map(([k, w]): [RoadKind, number] => [k as RoadKind, k === 'esses' && riverAt < Infinity ? w + 0.5 : w]);
    const pickKind = (not?: RoadKind): RoadKind => {
      const opts = choices.filter(([k]) => k !== not);
      if (!opts.length) return choices[0]?.[0] ?? 'sweep';
      let u = cr.range(0, opts.reduce((t, [, w]) => t + w, 0));
      for (const [k, w] of opts) if ((u -= w) <= 0) return k;
      return opts[opts.length - 1][0];
    };
    // A dead-straight road often runs on into the next landscape that has them (prairie into desert).
    const before = this.characters[this.characters.length - 1]?.kind;
    const main = !choices.length ? 'sweep' : before === 'straight' && (CHARACTER[biome].straight ?? 0) >= 0.35 && cr.chance(0.6) ? 'straight' : pickKind();
    st.road = main;
    // Now and then the way the road is heading drifts (not over a pass, nor where it runs dead straight), so the
    // trip wanders on the map. It tends to keep swinging the same way for a while (long arcs, not a zig-zag), and
    // never more than about 70° off, so over a long drive the road still goes on and never comes back near itself.
    if (!mountain && main !== 'straight' && i > 0 && cr.chance(AIM.chance)) {
      if (cr.chance(AIM.flip)) this.aimDir = -this.aimDir;
      let swing = this.aimDir * cr.range(...AIM.swing);
      if (Math.abs(this.aim + swing) > AIM.max) (this.aimDir = -this.aimDir), (swing = -swing);
      this.aim = clamp(this.aim + swing, -AIM.max, AIM.max);
    }
    const seg = { kind: main, until: s0, side: cr.chance(0.5) ? 1 : -1, bent: false };
    const segLen = (k: RoadKind) => (k === 'straight' ? cr.range(1500, 3500) : k === 'pass' ? Infinity : cr.range(600, 1500));
    seg.until = s0 + segLen(main);
    this.markCharacter(s0, main);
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
        // (Against the overall direction, so a drift and a corner never point it back.)
        if (turn !== 0 && Math.abs(off + this.aim + turn * (Math.PI / 2)) > 1.45) turn = 0;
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
        // Round a corner the road goes on the new way for a while (it drifts back later), so the map shows the turn.
        if (turn !== 0) this.aim = clamp(this.aim + turn * (Math.PI / 2) * 0.7, -AIM.max, AIM.max);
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
      // An ordinary piece, in the road's character here: a straight, or a bend.
      // (Only events still to come: once a crossroads or bridge is behind, the road is free to run on.)
      const nextEvent = Math.min(made.junction ? Infinity : junctionAt - 400, made.river ? Infinity : riverAt - 300, made.stack < stacks.length ? stacks[made.stack] - 150 : Infinity) - here;
      // (Not far past the landscape's end: the next one lays its own road.)
      const cap = Math.max(60, Math.min(nextEvent + 40, st.s1 - here + 60));
      if (here >= seg.until) {
        // Now and then the character changes within a landscape; mostly it keeps to its main one.
        const k = cr.chance(0.6) ? main : pickKind(seg.kind);
        seg.until = here + segLen(k);
        if (k !== seg.kind) (seg.kind = k), this.markCharacter(here, k);
      }
      const off = this.wander(e.h);
      if (seg.kind === 'pass') {
        // Over a pass the bends are tighter and come one after another.
        if (r.chance(0.3)) this.addPiece(Math.min(r.range(80, 300), cap), 0);
        else {
          const R = r.range(110, 320);
          let ang = r.range(0.4, 1.1);
          const dir = Math.abs(off) > 0.7 ? -Math.sign(off) : r.chance(0.5) ? 1 : -1;
          ang = Math.min(ang, cap / R);
          if (ang * R < 20) this.addPiece(Math.max(20, Math.min(cap, 60)), 0);
          else this.bend(R, ang, dir);
        }
        continue;
      }
      if (seg.kind === 'straight') {
        // Dead straight for a long way; if it has drifted off the way it's heading, one long, easy bend round first.
        if (Math.abs(off) > 0.12) {
          const R = cr.range(1000, 2000);
          const ang = Math.min(Math.abs(off) * cr.range(0.85, 1), cap / R);
          if (ang * R < 40) this.addPiece(Math.min(cap, 200), 0);
          else this.bend(R, ang, -Math.sign(off));
        } else if (cr.chance(0.15)) {
          // A slight kink (a survey line's correction): reads as straight from the car, shows on the map.
          const R = cr.range(2500, 5000);
          const ang = Math.min(cr.range(0.04, 0.12), cap / R);
          if (ang * R < 40) this.addPiece(Math.min(cap, 200), 0);
          else this.bend(R, ang, Math.abs(off) > 0.05 ? -Math.sign(off) : cr.chance(0.5) ? 1 : -1);
        } else this.addPiece(Math.min(cr.range(900, 2600), cap), 0);
        seg.bent = false;
        continue;
      }
      const sh = SHAPE[seg.kind];
      if (seg.bent && cr.chance(sh.gap)) {
        this.addPiece(Math.min(cr.range(...sh.gaps), cap), 0);
        seg.bent = false;
        continue;
      }
      // A bend from where the road points now to a point the other side of the way it's heading (S-curves
      // alternate; sweepers go either way), never swinging further off than the character allows.
      let side = cr.chance(sh.alt) ? -seg.side : cr.chance(0.5) ? 1 : -1;
      if (Math.abs(off) > sh.lim) side = -Math.sign(off);
      const target = side * sh.lim * cr.range(0.45, 1);
      const R = cr.range(...sh.R);
      const ang = Math.min(Math.abs(target - off), cap / R);
      seg.side = side;
      seg.bent = true;
      if (ang < 0.08 || ang * R < 25) this.addPiece(Math.min(cap, cr.range(...sh.gaps) + 20), 0);
      else this.bend(R, ang, Math.sign(target - off));
    }
    st.s1 = this.planned;
    // A railway alongside, now and then (its own dice: no road changes for it). Its level crossings keep the road level.
    this.busy = true;
    const rail = this.planRailway(st, zones, quiet);
    this.busy = false;
    const isQuiet = (s: number, pad = 0) => quiet.some(([a, b]) => s > a - pad && s < b + pad);

    this.profile(st, keys, ramps, zones);
    for (const j of armsHere) {
      const arm = this.arms[j];
      arm.y = this.yAt(this.junctions[this.junctions.length - 1].s);
    }
    // The railway's heights (from the land as it is without it), then the land takes its bed in.
    this.busy = true;
    // (A railway is laid once the next stretch's road is: the land round its far ends depends on that road too.)
    if (this.pendingRail) this.layRailway(this.pendingRail);
    this.pendingRail = rail;
    // Tunnels where the road meets a ridge (no poles or fences through them).
    this.planTunnels(st, quiet, rail);
    this.busy = false;

    // Power lines: most landscapes have them, in runs with gaps; forests rarely.
    const poleChance: Record<Biome, number> = { farm: 0.95, pasture: 0.8, meadow: 0.6, prairie: 0.95, forest: 0.3, pine: 0.35, birch: 0.4, lake: 0.55, wetland: 0.7, coast: 0.6, desert: 0.95, canyon: 0.6, mountain: 0.45, vineyard: 0.7, paddy: 0.85, bamboo: 0.5 };
    let s = s0 + (i === 0 ? 20 : r.range(0, 200));
    while (s < st.s1 - 300) {
      const runLen = r.range(800, 2000);
      if (r.chance(poleChance[biome])) {
        const run: PoleRun = { s0: s, s1: Math.min(s + runLen, st.s1 + 300), d: r.range(24, 28), spacing: r.range(88, 104), height: r.range(7.6, 8.2), sag: r.range(2.8, 3.4), poles: [] };
        for (let p = run.s0; p <= run.s1; p += run.spacing * r.range(0.95, 1.05)) {
          // (Not along a railway: its telegraph line is the line to follow there.)
          if (!isQuiet(p, 20) && !(rail && p > rail.s0 - 120 && p < rail.s1 + 120)) run.poles.push(p);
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
    // Long straights over open country rise and fall over crests, so the road ahead dips out of sight and comes back.
    const cresty = CRESTS[st.biome];
    const cq = new RNG(hash3(this.seed, st.i, 7003));
    const crestA = cresty ? cq.range(...cresty) : 0;
    const crestL = cq.range(560, 900);
    const crestP = cq.range(0, 7);
    const straights = this.characters.filter((c) => c.kind === 'straight' && c.s1 > st.s0 && c.s0 < st.s1);
    const crestW = (s: number) => {
      let w = 0;
      for (const c of straights) w = Math.max(w, smoothstep(c.s0, c.s0 + 250, s) * (1 - smoothstep(Math.min(c.s1, st.s1 + 400) - 250, Math.min(c.s1, st.s1 + 400), s)));
      return w;
    };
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
      // (The land swells with it, ridges across the road: the swell is the crest less its mean, which the regional land already has.)
      const cw = crestA * crestW(s) * m;
      const swell = cw ? -0.5 * cw * Math.cos((s / crestL) * Math.PI * 2 + crestP) : 0;
      this.SW.push(swell);
      raw[k] = Math.max(0, y + roll * m + 0.5 * cw + swell);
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

  // ---- Railways ----------------------------------------------------------------------

  /** Is the road from a to b clear for a railway beside it: no crossroads, no river, no hairpins, gentle bends only? */
  private railFree(a: number, b: number, kmax = 1 / 420): boolean {
    if (this.junctions.some((j) => j.s > a - 120 && j.s < b + 120)) return false;
    if (this.crossings.some((c) => c.s1 > a - 400 && c.s0 < b + 400)) return false;
    if (this.switchbacks.some((z) => z.s1 > a - 300 && z.s0 < b + 300)) return false;
    for (let s = Math.max(0, a); s <= Math.min(b, this.planned - 2); s += 10) if (Math.abs(this.curve(s)) > kmax) return false;
    return true;
  }

  /**
   * One end of a railway: from the parallel line at road position s, going on along the road (dir 1)
   * or back the way it came (dir -1), it bends away into the country, or toward the road and across
   * it at a level crossing and away on the far side. World x, z pairs every 2 m from the end of the
   * parallel line, and the crossing if it makes one.
   */
  private railTail(s: number, D: number, dir: 1 | -1, cross: boolean): { pts: number[]; at: { x: number; z: number; s: number; ang: number } | null } | null {
    const p = this.worldOf(s, D);
    let h = this.at(s).h + (dir < 0 ? Math.PI : 0);
    // (Going on, the road is on the rail's left, so turning away is turning right; going back, the other way.)
    const away = dir > 0 ? 1 : -1;
    const turn = cross ? -away : away;
    const theta = cross ? 0.7 : 0.5;
    const R = cross ? Math.max(130, (D - 6) / (1 - Math.cos(theta))) : 340;
    const pts = [p.x, p.z];
    let x = p.x;
    let z = p.z;
    for (let a = 0; a < theta * R; a += 2) {
      h += (turn * 2) / R;
      x += Math.cos(h) * 2;
      z += Math.sin(h) * 2;
      pts.push(x, z);
    }
    let at: { x: number; z: number; s: number; ang: number } | null = null;
    let prev = Infinity;
    for (let u = 0; u < 1300; u += 2) {
      x += Math.cos(h) * 2;
      z += Math.sin(h) * 2;
      pts.push(x, z);
      if (cross && !at && u < 160) {
        const n = this.near(x, z);
        if (n.d < ROAD.centre && prev >= ROAD.centre) at = { x, z, s: n.s, ang: theta };
        prev = n.d;
      }
      // Going back, the road there is laid: the line must keep well clear of it (but for its crossing).
      if (dir < 0 && u > 240 && u % 20 === 0 && this.near(x, z).dist < 60) return null;
    }
    if (cross && !at) return null;
    return { pts, at };
  }

  /** Lay out a railway along stretch st, perhaps (its own dice). Its crossings level the road (zones) and clear it (quiet). */
  private planRailway(st: Stretch, zones: [number, number][], quiet: [number, number][]): Railway | null {
    const chance = RAILISH[st.biome];
    if (chance === undefined) return null;
    const rng = new RNG(hash3(this.seed, st.i, 6007));
    if (!(RAIL_ALL || (st.i > 0 && rng.chance(chance)))) return null;
    const coast = st.biome === 'coast';
    // (By the sea it keeps between the road and the shore, and comes and goes across the road.)
    const D = coast ? rng.range(17, 21) : rng.range(30, 46);
    const cross0 = coast || rng.chance(0.3);
    const cross1 = coast || rng.chance(RAIL_ALL ? 0.75 : 0.35);
    const lead = (c: boolean) => 80 + (c ? 240 : 0);
    for (let k = 0; k < 40; k++) {
      // (Shorter runs alongside fit between the farm country's crossroads.)
      const P = rng.range(k < 20 ? 450 : 350, 1000);
      const slack = st.s1 - st.s0 - P - lead(cross0) - lead(cross1);
      if (slack < 0) continue;
      const sa = Math.max(st.s0 + lead(cross0), 260) + rng.range(0, slack);
      const sb = sa + P;
      if (sb > st.s1 - lead(cross1)) continue;
      if (!this.railFree(sa - 200, sb + 200)) continue;
      const a = this.railTail(sa, D, -1, cross0);
      const b = this.railTail(sb, D, 1, cross1);
      if (!a || !b) continue;
      const cr = [a.at, b.at].filter((c): c is NonNullable<typeof c> => !!c);
      if (cr.some((c) => c.s < st.s0 + 60 || c.s > st.s1 - 60 || !this.railFree(c.s - 150, c.s + 150, 1 / 700))) continue;
      // The line: the far end of the first tail in to the parallel, along it, out along the second.
      const raw: number[] = [];
      for (let q = a.pts.length - 2; q >= 2; q -= 2) raw.push(a.pts[q], a.pts[q + 1]);
      for (let s = sa; s < sb; s += 2) {
        const w = this.worldOf(s, D);
        raw.push(w.x, w.z);
      }
      raw.push(...b.pts);
      // Even samples, RAIL_STEP apart.
      const X: number[] = [];
      const Z: number[] = [];
      let carry = 0;
      X.push(raw[0]);
      Z.push(raw[1]);
      for (let q = 2; q < raw.length; q += 2) {
        const x0 = raw[q - 2], z0 = raw[q - 1], x1 = raw[q], z1 = raw[q + 1];
        const L = Math.hypot(x1 - x0, z1 - z0);
        let u = RAIL_STEP - carry;
        while (u <= L) {
          X.push(x0 + ((x1 - x0) * u) / L);
          Z.push(z0 + ((z1 - z0) * u) / L);
          u += RAIL_STEP;
        }
        carry = L - (u - RAIL_STEP);
      }
      const n = X.length;
      const H = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        const j = Math.min(n - 1, i + 1), q = Math.max(0, i - 1);
        H[i] = Math.atan2(Z[j] - Z[q], X[j] - X[q]);
      }
      const nearest = (x: number, z: number) => {
        let bi = 0, bd = Infinity;
        for (let i = 0; i < n; i++) {
          const d2 = (X[i] - x) ** 2 + (Z[i] - z) ** 2;
          if (d2 < bd) (bd = d2), (bi = i);
        }
        return bi;
      };
      const crossings = cr.map((c) => ({ s: c.s, i: nearest(c.x, c.z), ang: c.ang }));
      const wa = this.worldOf(sa, D);
      const wb = this.worldOf(sb, D);
      for (const c of crossings) {
        zones.push([c.s - 220, c.s + 220]);
        quiet.push([c.s - 70, c.s + 70]);
      }
      const ends = [sa - 700, sb + 700, ...crossings.map((c) => c.s - 250), ...crossings.map((c) => c.s + 250)];
      return {
        sa,
        sb,
        s0: Math.max(0, Math.min(...ends)),
        s1: Math.max(...ends),
        D,
        X: Float32Array.from(X),
        Z: Float32Array.from(Z),
        Y: new Float32Array(n),
        H,
        crossings,
        ia: nearest(wa.x, wa.z),
        ib: nearest(wb.x, wb.z),
        seed: hash3(this.seed, st.i, 6008),
      };
    }
    return null;
  }

  /** The railway's heights: the land smoothed into long easy grades, level with the road at a crossing; then the land takes its bed. */
  private layRailway(r: Railway): void {
    let n = r.X.length;
    let raw = new Float64Array(n);
    const land = new Float64Array(n);
    // (The land every 8 m, as it is before the railway; straight between. It keeps near the road's level:
    // a railway doesn't climb onto a mesa, and where the land goes far from its level the line ends.)
    let prevI = 0;
    for (let i = 0; i < n; i += 4) {
      const T = this.terrain(r.X[i], r.Z[i]);
      land[i] = T.h;
      const q = this.near(r.X[i], r.Z[i]);
      const ref = q.y;
      // (Beside the road it runs on a low bank, a little above the road, so a train shows over the grass.)
      const bank = 1 - smoothstep(90, 240, q.dist);
      raw[i] = clamp(Math.max(T.h, WATER + 1.4), lerp(ref - 12, ref + 0.9, bank), lerp(ref + 10, ref + 2.6, bank));
      for (let q = prevI + 1; q < i; q++) raw[q] = lerp(raw[prevI], raw[i], (q - prevI) / (i - prevI));
      prevI = i;
    }
    for (let q = prevI + 1; q < n; q++) raw[q] = raw[prevI];
    for (let i = 0; i < n; i++) if (i % 4) land[i] = land[i - (i % 4)];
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
    const y = box(box(raw, 20), 20);
    // Easy grades (about as steep as the road's own climbs, at most).
    const g = 0.048 * RAIL_STEP;
    for (let i = 1; i < n; i++) y[i] = clamp(y[i], y[i - 1] - g, y[i - 1] + g);
    for (let i = n - 2; i >= 0; i--) y[i] = clamp(y[i], y[i + 1] - g, y[i + 1] + g);
    // Level with the road at a crossing (the rail heads in the road's surface), easing into it.
    for (const c of r.crossings) {
      const pin = this.yAt(c.s) - RAIL_TOP;
      for (let i = 0; i < n; i++) {
        const k = 1 - smoothstep(8, 70, Math.abs(i - c.i));
        if (k > 0) y[i] = lerp(y[i], pin, k);
      }
    }
    // Where the land is far above or below the line (a deep cutting, a tall bank), far out, the line ends.
    let a = 0;
    let b = n - 1;
    // (Never within 500 m of where it comes alongside: a line ending there would be seen.)
    for (let i = r.ia - 250; i >= 0; i--) if (Math.abs(land[i] - y[i]) > 9 && !r.crossings.some((c) => Math.abs(c.i - i) < 60)) {
      a = i + 6;
      break;
    }
    for (let i = r.ib + 250; i < n; i++) if (Math.abs(land[i] - y[i]) > 9 && !r.crossings.some((c) => Math.abs(c.i - i) < 60)) {
      b = i - 6;
      break;
    }
    if (a > 0 || b < n - 1) {
      r.X = r.X.slice(a, b + 1);
      r.Z = r.Z.slice(a, b + 1);
      r.H = r.H.slice(a, b + 1);
      r.Y = new Float32Array(b - a + 1);
      r.ia -= a;
      r.ib -= a;
      for (const c of r.crossings) c.i -= a;
      raw = Float64Array.from(y.subarray(a, b + 1));
      n = b - a + 1;
    } else raw = y;
    for (let i = 0; i < n; i++) r.Y[i] = raw[i];
    const idx = this.railways.length;
    this.railways.push(r);
    for (let i = 0; i < n; i++) {
      const k = key(Math.floor(r.X[i] / 32), Math.floor(r.Z[i] / 32));
      const list = this.railCells.get(k);
      if (list) list.push(idx * 1e6 + i);
      else this.railCells.set(k, [idx * 1e6 + i]);
      const bx = Math.floor(r.X[i] / 256), bz = Math.floor(r.Z[i] / 256);
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) this.railBig.add(key(bx + a, bz + b));
    }
    this.memo.clear();
  }

  /** The nearest railway sample to world (x, z) within about 30 m: its distance, its formation height, the railway and the sample (r = Infinity if none). Shared. */
  railNear(x: number, z: number): { r: number; y: number; rail: number; i: number } {
    const o = RNEAR;
    o.r = Infinity;
    if (!this.railBig.has(key(Math.floor(x / 256), Math.floor(z / 256)))) return o;
    const cx = Math.floor(x / 32), cz = Math.floor(z / 32);
    let best = Infinity;
    let bv = -1;
    for (let a = -1; a <= 1; a++)
      for (let b = -1; b <= 1; b++) {
        const list = this.railCells.get(key(cx + a, cz + b));
        if (!list) continue;
        for (const v of list) {
          const R = this.railways[Math.floor(v / 1e6)];
          const i = v % 1e6;
          const d2 = (R.X[i] - x) ** 2 + (R.Z[i] - z) ** 2;
          if (d2 < best) (best = d2), (bv = v);
        }
      }
    if (bv < 0) return o;
    o.rail = Math.floor(bv / 1e6);
    o.i = bv % 1e6;
    o.r = Math.sqrt(best);
    o.y = this.railways[o.rail].Y[o.i];
    return o;
  }

  // ---- Tunnels -----------------------------------------------------------------------

  /** Where the road meets a ridge on this stretch, bore a tunnel through it (or, over a pass, through a spur). */
  private planTunnels(st: Stretch, quiet: [number, number][], rail: Railway | null): void {
    const chance = TUNNELISH[st.biome];
    if (chance === undefined) return;
    const rng = new RNG(hash3(this.seed, st.i, 6011));
    if (!(TUNNEL_ALL || rng.chance(chance))) return;
    const mountain = st.biome === 'mountain';
    const ok = (s: number) =>
      !quiet.some(([a, b]) => s > a - 140 && s < b + 140) &&
      Math.abs(this.curve(s)) < 1 / 170 &&
      this.amount(s, st.biome) > 0.9 &&
      !(rail && s > rail.s0 - 200 && s < rail.s1 + 200) &&
      !this.crossingAt(s, 300) &&
      this.bendsAt(s) < 0.01;
    const step = 16;
    const S: number[] = [];
    const lo: number[] = [];
    const hi: number[] = [];
    for (let s = st.s0 + 320; s < st.s1 - 320; s += step) {
      if (!ok(s)) {
        S.push(s), lo.push(-1e9), hi.push(-1e9);
        continue;
      }
      const y = this.yAt(s);
      const L = this.worldOf(s, -46);
      const R = this.worldOf(s, 44);
      const gl = this.terrain(L.x, L.z).h - y;
      const gr = this.terrain(R.x, R.z).h - y;
      S.push(s), lo.push(Math.min(gl, gr)), hi.push(Math.max(gl, gr));
    }
    const made: Tunnel[] = [];
    const add = (s0: number, s1: number, cover: number) => {
      if (made.some((t) => s1 > t.s0 - 900 && s0 < t.s1 + 900)) return;
      const t: Tunnel = { s0, s1, cover: clamp(cover, 10, 28), style: rng.chance(mountain ? 0.6 : 0.4) ? 'stone' : 'concrete', lamp: rng.chance(0.6) ? 'sodium' : 'white', year: rng.int(1912, 1979), seed: hash3(this.seed, Math.floor(s0), 6012) };
      made.push(t);
      this.tunnels.push(t);
      quiet.push([s0 - 60, s1 + 60]);
    };
    // Natural: both sides of the road well above it for a way (the road in a notch through a ridge).
    const runs: { a: number; b: number; ex: number }[] = [];
    let a = -1;
    let sum = 0;
    for (let k = 0; k <= S.length; k++) {
      const good = k < S.length && lo[k] > 13;
      if (good) {
        if (a < 0) (a = k), (sum = 0);
        sum += lo[k];
      } else if (a >= 0) {
        const len = (k - a) * step;
        if (len >= 80) runs.push({ a: S[a], b: S[a] + Math.min(600, len), ex: sum / (k - a) });
        a = -1;
      }
    }
    runs.sort((p, q) => (q.b - q.a) * q.ex - (p.b - p.a) * p.ex);
    for (const r of runs.slice(0, mountain ? 2 : 1)) add(r.a, r.b, r.ex * 0.8);
    // Over a pass (or with ?tunnel), a spur coming down the hillside the road would otherwise wind round.
    if (!made.length && (mountain || TUNNEL_ALL)) {
      const len = rng.range(TUNNEL_ALL ? 130 : 90, TUNNEL_ALL ? 320 : 260);
      const n = Math.ceil(len / step);
      let best = -1;
      let bv = 10;
      for (let k = 0; k + n < S.length; k++) {
        let m = Infinity;
        for (let q = k; q <= k + n; q++) m = Math.min(m, hi[q]);
        if (m > bv) (bv = m), (best = k);
      }
      if (best >= 0) add(S[best], S[best] + len, 12);
    }
    if (made.length) this.memo.clear();
  }

  /** The tunnel at road position s (with `pad` metres either side), if any. */
  tunnelAt(s: number, pad = 0): Tunnel | null {
    for (const t of this.tunnels) if (s > t.s0 - pad && s < t.s1 + pad) return t;
    return null;
  }

  /** How far heading h has wandered from where the road is heading now (radians, signed). */
  private wander(h: number): number {
    const d = h - this.mean - this.aim;
    return Math.atan2(Math.sin(d), Math.cos(d));
  }

  /**
   * A bend of radius R turning through ang (dir 1 right, -1 left), eased in and out: the curvature
   * steps up over the first EASE metres and down over the last, so the wheel turns in gradually.
   */
  private bend(R: number, ang: number, dir: number): void {
    const k = dir / R;
    const le = Math.min(EASE, 0.35 * ang * R);
    const n = 3;
    if (le < 6) return this.addPiece(R * ang, k);
    // (Each easing turns through k·le/2, so the middle turns through the rest.)
    for (let j = 1; j <= n; j++) this.addPiece(le / n, (k * j) / (n + 1));
    this.addPiece(R * ang - le, k);
    for (let j = n; j >= 1; j--) this.addPiece(le / n, (k * j) / (n + 1));
  }

  private markCharacter(s: number, kind: RoadKind): void {
    const last = this.characters[this.characters.length - 1];
    if (last) {
      if (last.kind === kind) return;
      last.s1 = s;
    }
    this.characters.push({ s0: s, s1: Infinity, kind });
  }

  /** How the road is laid at s (straight, sweepers, S-curves, winding, round headlands, over a pass). */
  characterAt(s: number): RoadKind {
    const c = this.characters;
    let lo = 0;
    let hi = c.length - 1;
    while (lo < hi) {
      const m = (lo + hi + 1) >> 1;
      if (c[m].s0 <= s) lo = m;
      else hi = m - 1;
    }
    return c[lo]?.kind ?? 'sweep';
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
    if (this.plan) {
      const h = this.plan.ground(s, d, q.y);
      return Object.assign(T, { h, bed: q.y, low: q.y, base: h, dist, d, s, wet: 0, fill: NaN, fillCore: false });
    }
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
    // Over crests the land either side rises and falls with the road (not a causeway over a flat plain).
    if (known && dist < 500) {
      const sw = this.swellAt(s);
      if (sw !== 0) h += sw * smoothstep(10, 55, dist) * (1 - smoothstep(250, 500, dist));
    }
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
    // Tunnels: a ridge over the road (from the portal's face, wider round it), with the bore kept open.
    T.fill = NaN;
    T.fillCore = false;
    if (known && this.tunnels.length) {
      for (const tn of this.tunnels) {
        if (s < tn.s0 - 150 || s > tn.s1 + 150) continue;
        const a = Math.abs(d - BORE.dc);
        const lat = 1 - smoothstep(48, 110, a);
        if (lat <= 0) break;
        // Beside the portal the hillside comes forward round it; over the bore it rises just behind the face.
        const out = Math.max(0, a - BORE.face);
        // (A ramp long enough for the 2 m ground grid to follow smoothly: no teeth along the wing walls.)
        const len = 3 + out * 1.15;
        const e0 = tn.s0 + 3.5 - out * 1.1;
        const e1 = tn.s1 - 3.5 + out * 1.1;
        const w = smoothstep(e0 - len, e0, s) * (1 - smoothstep(e1, e1 + len, s)) * lat;
        if (w <= 0) break;
        const top = bed + tn.cover + (n(x * 0.03, z * 0.03 + 5) - 0.5) * 4 + Math.min(a, 48) * 0.12;
        const ridge = lerp(h, Math.max(h, top), w);
        T.fill = ridge;
        T.fillCore = s > tn.s0 + 10 && s < tn.s1 - 10;
        h = lerp(h, ridge, smoothstep(BORE.slot, BORE.slot + 2, a));
        break;
      }
    }
    // A railway's bed: the land levelled under the ballast, in long low banks and cuttings.
    if (this.railways.length) {
      const rb = this.railNear(x, z);
      if (rb.r < 12) h = lerp(h, rb.y - 0.06, (1 - smoothstep(3.4, 12, rb.r)) * smoothstep(3, 7, dist));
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
    if (this.plan) return out; // (a trip gives its own lines)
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
const SAMPLE: TerrainSample = { h: 0, bed: 0, low: 0, base: 0, dist: 0, d: 0, s: 0, w: new Float32Array(BIOMES.length), wet: 0, fill: NaN, fillCore: false };
const REG = { cov: 0 };
const RNEAR = { r: Infinity, y: 0, rail: -1, i: -1 };
const RCTX: ReliefCtx = { x: 0, z: 0, dist: 0, d: 0, s: 0, st: null as unknown as Stretch, base: 0, bends: 0 };
// (A small integer, 15 bits a side, so the maps' lookups never box a number: thousands of lookups a frame
// otherwise make tens of megabytes of garbage a second. The cells wrap every 32768 of them, over 1000 km
// even for the smallest; a far cell sharing a key only adds samples the distance checks then pass over.)
const key = (cx: number, cz: number) => ((cx & 0x7fff) << 15) | (cz & 0x7fff);
const cell = (x: number, z: number) => key(Math.floor(x / CELL), Math.floor(z / CELL));
const tmp = { x: 0, z: 0 };
