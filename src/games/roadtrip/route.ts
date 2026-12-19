// The route: the endless road, decided by distance alone, so a seed always drives
// the same way. Planned a little ahead of the car as it goes; it never ends.
//
// The road is a curve on the ground, measured by `s` (metres driven). Its pieces
// are long straights, long gentle bends, and now and then a crossroads where the
// car stops (a stop light or a stop sign) and either drives on or turns a corner.
// The road wanders but keeps an overall direction, so it never comes back near
// itself and the land around it can be fixed in the world.
//
// Things beside the road are placed in road coordinates (s, d): d is the distance
// to the right of the car's lane centre (the passenger side, the window the child
// looks out of); negative d is the oncoming lane and beyond. `worldOf` turns them
// into world (x, z). The land itself is a function of world position (`ground`),
// flattened into a road bed near any road.
//
// The lines a hand can follow (power lines, fences, bridges, the tree line) are
// Guides: a height along the road at a fixed d. The same Guide draws the wire,
// steers the autopilot hand and scores the player, so they can never disagree.
import { RNG, Noise2D, makeNoise2D, hash3, lerp, smoothstep, clamp } from '../../engine/rng';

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
export type FenceKind = 'rail' | 'wire' | 'stone';
export type GuideKind = 'wire' | 'bridge' | 'fence' | 'trees' | 'clouds';

/** Lane layout across the road (d, metres). The car's lane is centred on d = 0. */
export const ROAD = { near: 2.6, far: -5.4, centre: -1.8, shoulder: 4.2, verge: 7 };
/** The white edge line on the passenger side (the lane is 3.6 m; a paved shoulder beyond it). */
export const EDGE = 1.8;
/** Height of the water in rivers and lakes. */
export const WATER = -5;
/** Road samples every STEP metres. */
const STEP = 2;
/** Metres over which one landscape becomes the next. */
export const BLEND = 300;

export interface Stretch {
  i: number;
  biome: Biome;
  s0: number;
  s1: number;
  /** How hilly the land beyond the verge is, metres. */
  hills: number;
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
}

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

const NEXT: Record<Biome, Biome[]> = {
  farm: ['pasture', 'meadow', 'forest', 'lake', 'desert', 'prairie', 'vineyard'],
  pasture: ['farm', 'meadow', 'forest', 'lake', 'mountain', 'birch'],
  meadow: ['pasture', 'forest', 'farm', 'lake', 'mountain', 'vineyard'],
  prairie: ['farm', 'desert', 'pasture', 'wetland'],
  forest: ['lake', 'pasture', 'meadow', 'pine', 'mountain', 'birch'],
  pine: ['mountain', 'lake', 'forest', 'birch'],
  birch: ['pine', 'lake', 'meadow', 'forest'],
  lake: ['forest', 'meadow', 'pasture', 'pine', 'wetland'],
  wetland: ['lake', 'farm', 'paddy', 'forest'],
  coast: ['meadow', 'pine', 'farm', 'wetland'],
  desert: ['canyon', 'prairie', 'desert', 'mountain'],
  canyon: ['desert', 'mountain', 'prairie'],
  mountain: ['pine', 'forest', 'meadow', 'canyon'],
  vineyard: ['farm', 'meadow', 'forest', 'coast'],
  paddy: ['bamboo', 'wetland', 'farm', 'mountain'],
  bamboo: ['paddy', 'forest', 'mountain'],
};
const HILLS: Record<Biome, [number, number]> = {
  farm: [3, 7], pasture: [5, 11], meadow: [8, 16], prairie: [1, 4],
  forest: [6, 14], pine: [10, 22], birch: [5, 12],
  lake: [3, 8], wetland: [1, 3], coast: [6, 14],
  desert: [2, 6], canyon: [4, 10], mountain: [24, 40],
  vineyard: [10, 20], paddy: [6, 16], bamboo: [10, 22],
};

export interface RoadPoint {
  x: number;
  z: number;
  /** Heading: forward is (cos h, sin h) in (x, z); right is (-sin h, cos h). */
  h: number;
}

export class Route {
  readonly noise: Noise2D;
  readonly stretches: Stretch[] = [];
  readonly junctions: Junction[] = [];
  readonly poles: PoleRun[] = [];
  readonly fences: FenceRun[] = [];
  readonly crossings: Crossing[] = [];
  /** The overall direction the road keeps to. */
  readonly mean: number;
  private pieces: Piece[] = [];
  private X: number[] = [];
  private Z: number[] = [];
  private H: number[] = [];
  /** Road samples by cell, for "where is the nearest road": fine near the road, coarser further out. */
  private tiers = TIERS.map((t) => ({ ...t, cells: new Map<number, number[]>() }));
  /** Side roads at junctions (straight arms), by the same cells. */
  private arms: { x: number; z: number; h: number; len: number }[] = [];
  private armCells = new Map<number, number[]>();
  private planned = 0;
  private rng: RNG;

  constructor(readonly seed: number) {
    this.rng = new RNG(hash3(seed, 77, 1));
    this.noise = makeNoise2D(new RNG(hash3(seed, 5, 9)));
    this.mean = this.rng.range(0, Math.PI * 2);
    this.pieces.push({ s0: 0, len: 0, k: 0, x0: 0, z0: 0, h0: this.mean });
    this.addStretch(this.rng.pick(['farm', 'pasture', 'meadow'] as Biome[]));
  }

  /** Plan the road at least as far as s. */
  ensure(s: number): void {
    while (this.planned < s) this.addStretch(this.rng.pick(NEXT[this.stretches[this.stretches.length - 1].biome]));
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
   * Height of the road at s. Flat (0) today; the terrain work makes it climb over
   * mountain passes. Everything placed on the road uses this; the world is shifted
   * down by it so the car stays at the origin.
   */
  roadY(_s: number): number {
    return 0;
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
   * further out; `dist` is Infinity beyond about 2 km.
   */
  near(x: number, z: number): Near {
    const out = NEAR;
    out.dist = Infinity;
    out.arm = Infinity;
    for (const t of this.tiers) {
      let best = Infinity;
      let bi = -1;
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
          }
        }
      if (bi < 0 || best > (t.cell * 2) ** 2) continue; // nothing this tier can vouch for: look wider
      const h = this.H[bi];
      const dx = x - this.X[bi];
      const dz = z - this.Z[bi];
      out.s = bi * STEP + dx * Math.cos(h) + dz * Math.sin(h);
      out.d = -dx * Math.sin(h) + dz * Math.cos(h);
      out.dist = out.d > ROAD.near ? out.d - ROAD.near : out.d < ROAD.far ? ROAD.far - out.d : 0;
      if (t.every === 1) {
        // Side roads at junctions matter only up close.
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
              out.arm = Math.min(out.arm, Math.max(0, Math.abs(-ex * Math.sin(r.h) + ez * Math.cos(r.h)) - 3.6));
            }
          }
      }
      out.dist = Math.min(out.dist, out.arm);
      return out;
    }
    return out;
  }

  // ---- Stretches: one landscape for a few minutes ------------------------------------

  private addStretch(biome: Biome): void {
    const i = this.stretches.length;
    const r = new RNG(hash3(this.seed, i, 3));
    const s0 = this.planned;
    const len = i === 0 ? r.range(1500, 2000) : r.range(2000, 3600);
    const st: Stretch = { i, biome, s0, s1: s0 + len, hills: r.range(...HILLS[biome]) };
    this.stretches.push(st);

    // Lay the road: straights and long bends, maybe a crossroads, maybe a river.
    const crossings: Crossing[] = [];
    const quiet: [number, number][] = []; // stretches of road with no poles or fences (corners, junction mouths)
    const rivers = biome === 'desert' ? 0 : r.chance(biome === 'forest' || biome === 'lake' ? 0.8 : 0.45) ? 1 : 0;
    const junctionAt = i > 0 && r.chance(0.85) ? s0 + len * r.range(0.25, 0.75) : Infinity;
    const riverAt = rivers ? s0 + len * r.range(0.2, 0.8) : Infinity;
    let made = { junction: false, river: false };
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
        this.junctions.push({ s: stopS, x: cx, z: cz, h, kind: r.chance(0.6) ? 'light' : 'sign', turn, phase: r.range(0, 60) });
        // The side roads: the arms the car doesn't take.
        const armsH = [h + Math.PI / 2, h - Math.PI / 2, h].filter((a, k) => !(turn === 1 && k === 0) && !(turn === -1 && k === 1) && !(turn === 0 && k === 2));
        for (const a of armsH) this.addArm(cx + Math.cos(a) * 7, cz + Math.sin(a) * 7, a, r.range(350, 600));
        if (turn === 0) this.addPiece(30, 0);
        else {
          // Right turns hug the corner; left turns swing wide across the far lane.
          const R = turn === 1 ? 7.2 : 14.4;
          this.addPiece(4, 0);
          this.addPiece((Math.PI / 2) * R, turn / R);
          this.addPiece(6, 0);
        }
        quiet.push([stopS - 60, this.planned + 60]);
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
        continue;
      }
      // An ordinary piece: a straight, or a long bend that leans back toward the overall direction.
      if (r.chance(0.5)) this.addPiece(r.range(250, 900), 0);
      else {
        const R = r.range(320, 900);
        const ang = r.range(0.2, 0.75);
        const off = this.wander(e.h);
        const dir = Math.abs(off) > 0.5 ? -Math.sign(off) : r.chance(0.5) ? 1 : -1;
        this.addPiece(R * ang, dir / R);
      }
    }
    st.s1 = this.planned;
    const isQuiet = (s: number, pad = 0) => quiet.some(([a, b]) => s > a - pad && s < b + pad);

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
          const q = isQuiet(p, 10);
          if (q || p + 5 > Math.min(s + runLen, st.s1)) {
            if (p - a > 120) this.fences.push({ s0: a, s1: p, d, kind, post, top });
            a = p + 5;
          }
        }
      }
      s += runLen + r.range(150, 500);
    }
  }

  /** How far heading h has wandered from the road's overall direction (radians, signed). */
  private wander(h: number): number {
    const d = h - this.mean;
    return Math.atan2(Math.sin(d), Math.cos(d));
  }

  private addArm(x: number, z: number, h: number, len: number): void {
    const j = this.arms.length;
    this.arms.push({ x, z, h, len });
    for (let u = 0; u <= len; u += CELL / 2) {
      const k = cell(x + Math.cos(h) * u, z + Math.sin(h) * u);
      const list = this.armCells.get(k);
      if (!list) this.armCells.set(k, [j]);
      else if (!list.includes(j)) list.push(j);
    }
  }

  /** Side roads, for drawing. */
  get sideRoads(): readonly { x: number; z: number; h: number; len: number }[] {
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
    return { a: st.biome, b: st.biome, w: 0 };
  }

  /** 0..1: how much of a biome there is at s. */
  amount(s: number, biome: Biome): number {
    const { a, b, w } = this.biomeAt(s);
    return (a === biome ? 1 - w : 0) + (b === biome ? w : 0);
  }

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

  // ---- The land ------------------------------------------------------------------

  /**
   * Ground height at world (x, z). The road bed is flat (y = 0); past the verge
   * the land rolls, more with distance from the road, dips into a valley at each
   * river and under the lake. Depends only on (x, z) and the planned road.
   */
  ground(x: number, z: number): number {
    const n = this.noise;
    const q = this.near(x, z);
    const known = q.dist < Infinity;
    const s = known ? Math.max(0, q.s) : 0;
    // Each landscape's own hills near the road; far away, every landscape rolls alike.
    const hills = known ? lerp(this.hillsAt(s), 8, smoothstep(300, 1500, q.dist)) : 8;
    const away = smoothstep(ROAD.verge - ROAD.near, ROAD.verge + 40, q.dist);
    const roll = (n(x * 0.004, z * 0.004 + 50) - 0.45) * hills * 1.6 + (n(x * 0.02, z * 0.02) - 0.5) * 1.4;
    // Hills never sink below the water by chance: only rivers and lakes go that low.
    let h = Math.max(roll, WATER + 1.5) * away + (n(x * 0.05, z * 0.05 + 9) - 0.5) * 0.5 * smoothstep(1, 5, q.dist);
    // A shallow ditch along the road.
    h -= 0.55 * Math.exp(-(((q.dist - 2.6) / 1.1) ** 2));
    // Mountains far from the road (mesas in the desert).
    h += this.mountains(x, z, known ? s : -1) * smoothstep(250, 900, q.dist);
    // The lake, on the passenger side: a wide water with a far shore.
    if (known && q.d > 0) {
      const shore = this.shoreAt(s);
      if (shore < Infinity) h = lerp(h, WATER - 4, smoothstep(shore - 16, shore + 26, q.d) * (1 - smoothstep(shore + 380, shore + 520, q.d)));
    }
    // River valleys.
    for (const c of this.crossings) {
      const dx = x - c.x;
      const dz = z - c.z;
      const along = Math.abs(dx * Math.cos(c.h) + dz * Math.sin(c.h)); // across the river
      const up = Math.abs(-dx * Math.sin(c.h) + dz * Math.cos(c.h)); // along the river
      if (up > 1400) continue;
      const half = (c.s1 - c.s0) / 2;
      if (along < half + 70) {
        // Flat floor, steep banks near the water. At the road it meets the bridge ends exactly.
        const edge = half + 60 * smoothstep(4, 30, q.dist < Infinity ? Math.abs(q.d) : 99);
        const v = 1 - smoothstep(c.water * 0.75, edge, along);
        const floor = along < c.water ? WATER - 2.5 : WATER + 1.2;
        h = lerp(h, floor, v);
      }
    }
    return h;
  }

  /** Distant mountains: big soft ridges, or flat-topped mesas in the desert. */
  mountains(x: number, z: number, s: number): number {
    const n = this.noise;
    const desert = s < 0 ? 0 : this.amount(s, 'desert');
    const ridge = Math.max(0, n(x * 0.0009, z * 0.0009 + 200) - 0.35) * 160;
    const m = Math.max(0, n(x * 0.002, z * 0.002 + 300) - 0.52) * 400;
    const mesa = Math.min(m, 45 + n(x * 0.01, z * 0.01) * 10);
    return lerp(ridge, mesa > 30 ? mesa : m * 0.3, desert);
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
    out.push({ kind: 'trees', s0: a, s1: b, d: this.treeD, y: (s) => (this.amount(s, 'forest') > 0.6 && !this.crossingAt(s, 40) ? this.treeY(s) : null) });
    return out;
  }
}

const CELL = 32;
/** Nearest-road search tiers: cell size, and which samples (every n-th) each holds. */
const TIERS = [
  { cell: 32, every: 1 },
  { cell: 256, every: 16 },
  { cell: 1024, every: 64 },
];
export interface Near {
  s: number;
  d: number;
  dist: number;
  arm: number;
}
const NEAR: Near = { s: 0, d: 0, dist: Infinity, arm: Infinity };
const key = (cx: number, cz: number) => (cx + 32768) * 65536 + (cz + 32768);
const cell = (x: number, z: number) => key(Math.floor(x / CELL), Math.floor(z / CELL));
void cell;
const tmp = { x: 0, z: 0 };
