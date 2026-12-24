// What grows and stands in the land, through the seasons.
//
// Every landscape has its own plants (flora tables below): oaks and maples and
// hedgerows in farmland, birch woods, pine and fir forests, willows and cattails
// by water, cypress and olive among the vines, Joshua trees or saguaros with
// sage and yucca in the desert, bamboo and cherry by the rice paddies. Grass
// tufts crowd the verge and thin out across the fields; wildflowers in the
// meadows. All painted (flora-paint.ts), one atlas row per season; the shader
// picks the season (flora-mat.ts), so tiles are built once and still change
// with the year: blossom, deep summer green, autumn colour, bare winter
// branches and snow.
//
// This module also owns the ground's painted look (ground-shade.ts), the water
// (water.ts), the farms and buildings in the fields (scenery-poi.ts) and the
// leaves that fall in autumn (scenery-leaves.ts): their frame updates run here.
import * as THREE from 'three';
import { RNG, hash3, smoothstep, clamp } from '../../engine/rng';
import type { DecorCtx, Decor } from './decor';
import { NEAR_TILE, LONG_AGO, type TileCtx } from './land';
import type { StripCtx } from './strips';
import { WATER, Biome, Route, ROAD } from './route';
import { env } from './env';
import { floraAtlases, grassAtlas, flowerAtlas, CELL, FCOLS, FLORA, FLORA_SIZE, FLORA_BANDS, GRASS_KINDS, FLOWER_KINDS, isTreeCell, floraName, ROCK_CELLS, EXTRAS } from './flora-paint';
import { geologyAlong, walledFields, climateOf, Geo } from './rocks';
import { floraMaterial, tuftMaterial, smoothTexture, floraU } from './flora-mat';
import { groundU } from './ground-shade';
import { updateWater } from './water';
import { pointsOfInterest } from './scenery-poi';
import { fallingLeaves, Crown } from './scenery-leaves';
import { bladeClumps, BLADE_FADE, BLADE_FAR, Clump } from './grass-blades';
import { GRASS_FAMILY } from './grass-colors';
import { TreePool, Tree3, getFloraCamera, laneOf, LOD_FAR, LOD_SHRUB } from './tree-pool';
import { TreeCards, useCards, CARD0, CARD_COLS, CARD_ROWS, CARD_PX } from './tree-cards';
import { sights, HedgeSpot } from './sights';
import { plansFor } from './sights-plan';
import { warmTrainKit } from './train';
import { warmTunnelKit } from './tunnel';

// ---- What grows where ----------------------------------------------------------------------

type W = [string, number][];
interface Flora {
  trees: W;
  shrubs: W;
  /** Chance per sample (about one sample per square metre) of a tree / a shrub, in the open. */
  treeP: number;
  shrubP: number;
  /** Grass kinds (flora-paint GRASS) and their weights. */
  grass: [number, number][];
  /** Wildflowers among the grass. */
  flowers: number;
  /** Trees gather in woods and copses (1) or stand anywhere (0). */
  groves: number;
  /** Hedgerows and tree lines along field edges. */
  hedges: number;
  /** Fraction of grass samples kept away from the verge (0 bare ground .. 1 lush). */
  lush: number;
  /**
   * What lies on the ground: rock ('boulder' stands for this region's rock, rocks.ts), fallen logs,
   * stumps, driftwood, tumbleweeds, stone lanterns; and its chance per sample.
   */
  litter?: W;
  litterP?: number;
}

const F: Record<Biome, Flora> = {
  farm: { trees: [['oak', 3], ['elm', 2], ['maple', 2], ['poplar', 1.5]], shrubs: [['bush', 2], ['blossom', 1]], treeP: 0.0012, shrubP: 0.0015, grass: [[0, 1], [3, 1], [4, 2], [5, 1]], flowers: 0.03, groves: 0.7, hedges: 1, lush: 0.6, litter: [['stump', 1], ['boulder', 1]], litterP: 0.0003 },
  pasture: { trees: [['oak', 4], ['maple', 2], ['elm', 1.5], ['birch', 1], ['willow', 0.5]], shrubs: [['bush', 3], ['blossom', 1.5], ['gorse', 0.5]], treeP: 0.0018, shrubP: 0.0025, grass: [[0, 3], [1, 3], [3, 2], [2, 1]], flowers: 0.05, groves: 0.75, hedges: 1, lush: 1, litter: [['boulder', 3], ['stump', 1]], litterP: 0.0007 },
  meadow: { trees: [['oak', 2], ['maple', 2], ['birch', 2], ['cherry', 1], ['apple', 0.7]], shrubs: [['blossom', 2], ['bush', 2], ['gorse', 1]], treeP: 0.002, shrubP: 0.003, grass: [[0, 3], [1, 2], [2, 3], [5, 1]], flowers: 0.16, groves: 0.7, hedges: 0.6, lush: 1.2, litter: [['boulder', 3], ['stump', 1], ['log', 0.5]], litterP: 0.0007 },
  prairie: { trees: [['poplar', 2], ['elm', 1]], shrubs: [['bush', 1], ['miscanthus', 1.5], ['sage', 0.6]], treeP: 0.0003, shrubP: 0.0014, grass: [[4, 4], [5, 2], [2, 1]], flowers: 0.1, groves: 0.9, hedges: 0.15, lush: 1.1, litter: [['tumbleweed', 3], ['boulder', 1.5]], litterP: 0.0012 },
  forest: { trees: [['oak', 3], ['maple', 3.5], ['birch', 1], ['aspen', 1], ['fir', 1.5], ['elm', 1]], shrubs: [['fern', 4], ['bush', 2], ['blossom', 0.5]], treeP: 0.03, shrubP: 0.02, grass: [[7, 1], [0, 2], [3, 1]], flowers: 0.02, groves: 0.25, hedges: 0, lush: 0.6, litter: [['log', 3], ['stump', 2.5], ['boulder', 2]], litterP: 0.006 },
  pine: { trees: [['pine', 5], ['fir', 4], ['larch', 1.5], ['aspen', 0.6], ['birch', 0.4]], shrubs: [['fern', 3], ['juniper', 2]], treeP: 0.03, shrubP: 0.012, grass: [[3, 2], [7, 1], [4, 1]], flowers: 0.01, groves: 0.2, hedges: 0, lush: 0.5, litter: [['log', 3], ['stump', 3], ['boulder', 3]], litterP: 0.0065 },
  birch: { trees: [['birch', 6], ['aspen', 2], ['fir', 1.5], ['pine', 1], ['maple', 0.7]], shrubs: [['fern', 3], ['bush', 1]], treeP: 0.025, shrubP: 0.012, grass: [[0, 2], [3, 1], [2, 1]], flowers: 0.04, groves: 0.3, hedges: 0, lush: 0.8, litter: [['birchlog', 3], ['stump', 2], ['boulder', 2]], litterP: 0.0055 },
  lake: { trees: [['willow', 2], ['birch', 2], ['pine', 2], ['maple', 1.5], ['fir', 1.5], ['aspen', 1]], shrubs: [['bush', 1], ['miscanthus', 1], ['fern', 0.6]], treeP: 0.004, shrubP: 0.004, grass: [[0, 2], [7, 1], [1, 1]], flowers: 0.06, groves: 0.6, hedges: 0, lush: 1, litter: [['boulder', 3], ['driftwood', 1], ['stump', 1], ['log', 0.6]], litterP: 0.0016 },
  wetland: { trees: [['willow', 4], ['poplar', 1.5], ['birch', 1], ['snag', 1.6]], shrubs: [['cattail', 5], ['miscanthus', 2], ['bush', 1]], treeP: 0.002, shrubP: 0.012, grass: [[7, 4], [0, 1]], flowers: 0.05, groves: 0.6, hedges: 0, lush: 1.2, litter: [['log', 2], ['stump', 2], ['boulder', 0.5]], litterP: 0.0018 },
  coast: { trees: [['pine', 4], ['cypress', 1.5]], shrubs: [['gorse', 2], ['miscanthus', 2], ['juniper', 1]], treeP: 0.0015, shrubP: 0.004, grass: [[6, 1], [4, 2], [0, 1]], flowers: 0.05, groves: 0.7, hedges: 0.2, lush: 0.8, litter: [['boulder', 3], ['driftwood', 2]], litterP: 0.0024 },
  desert: { trees: [['joshua', 3]], shrubs: [['sage', 6], ['yucca', 2], ['pear', 2], ['ocotillo', 1.5]], treeP: 0.0012, shrubP: 0.012, grass: [[6, 1]], flowers: 0.012, groves: 0.2, hedges: 0, lush: 0.15, litter: [['boulder', 3], ['tumbleweed', 2]], litterP: 0.003 },
  canyon: { trees: [['joshua', 0.5]], shrubs: [['juniper', 3], ['sage', 3], ['pear', 1], ['yucca', 1], ['ocotillo', 0.6]], treeP: 0.0002, shrubP: 0.007, grass: [[6, 1], [4, 1]], flowers: 0.008, groves: 0.3, hedges: 0, lush: 0.2, litter: [['boulder', 5], ['tumbleweed', 1]], litterP: 0.0042 },
  mountain: { trees: [['fir', 4], ['larch', 2.5], ['pine', 2.5], ['aspen', 2], ['birch', 0.6]], shrubs: [['juniper', 2], ['fern', 1]], treeP: 0.012, shrubP: 0.007, grass: [[3, 2], [0, 1], [4, 1]], flowers: 0.06, groves: 0.55, hedges: 0, lush: 0.6, litter: [['boulder', 5], ['log', 1], ['stump', 1]], litterP: 0.0045 },
  vineyard: { trees: [['cypress', 4], ['olive', 4], ['oak', 1]], shrubs: [['lavender', 2], ['bush', 1]], treeP: 0.001, shrubP: 0.002, grass: [[4, 1], [0, 1], [3, 1]], flowers: 0.05, groves: 0.5, hedges: 0, lush: 0.6, litter: [['boulder', 2], ['stump', 0.5]], litterP: 0.0006 },
  paddy: { trees: [['cherry', 2], ['willow', 2], ['bamboo', 2]], shrubs: [['miscanthus', 2], ['tea', 2], ['cattail', 2]], treeP: 0.0015, shrubP: 0.004, grass: [[7, 3], [0, 1]], flowers: 0.03, groves: 0.7, hedges: 0, lush: 1, litter: [['boulder', 2], ['lantern', 1]], litterP: 0.0005 },
  bamboo: { trees: [['bamboo', 8], ['cherry', 1], ['pine', 1]], shrubs: [['fern', 2], ['tea', 2]], treeP: 0.02, shrubP: 0.008, grass: [[7, 1], [0, 2]], flowers: 0.02, groves: 0.4, hedges: 0, lush: 0.7, litter: [['boulder', 3], ['stump', 1.5], ['lantern', 1]], litterP: 0.0018 },
};
const MEADOW = F.meadow;

/** Warm or cool versions of a landscape (palms on a warm coast, saguaros in the Sonoran desert). */
function variant(r: Route, s: number, b: Biome): Flora {
  const f = F[b] ?? MEADOW;
  const st = r.stretchAt(s);
  const warm = hash3(r.seed, st.i, 404) % 2 === 0;
  // Plants of their own part of the world: palms only on the Mediterranean shore, saguaros only in the
  // Sonoran Southwest, no Joshua trees or cacti on the Tibetan plateau.
  if (b === 'coast') return st.region === 'Mediterranean' && warm ? { ...f, trees: [['palm', 3], ['olive', 1.5], ['cypress', 2]], shrubs: [['lavender', 1], ['pear', 0.6], ['miscanthus', 2], ['gorse', 1]] } : f;
  if (b === 'desert' && st.region === 'Tibetan plateau') return { ...f, trees: [['juniper', 1]], shrubs: [['sage', 6], ['miscanthus', 1], ['juniper', 1]], treeP: 0.0002 };
  if (b === 'desert' && st.region === 'Southwest') return { ...f, trees: [['saguaro', 3], ['joshua', 0.6]], shrubs: [['pear', 3], ['sage', 4], ['yucca', 1], ['ocotillo', 2]] };
  return f;
}

function pickW(rng: RNG, w: W): number {
  let tot = 0;
  for (const [, v] of w) tot += v;
  let x = rng.next() * tot;
  for (const [n, v] of w) if ((x -= v) <= 0) return FLORA[n];
  return FLORA[w[0][0]];
}
/** pickW with the random number given (0..1). */
function pickWAt(u: number, w: W): number {
  let tot = 0;
  for (const [, v] of w) tot += v;
  let x = u * tot;
  for (const [n, v] of w) if ((x -= v) <= 0) return FLORA[n];
  return FLORA[w[w.length - 1][0]];
}
function pickN(rng: RNG, w: [number, number][]): number {
  let tot = 0;
  for (const [, v] of w) tot += v;
  let x = rng.next() * tot;
  for (const [n, v] of w) if ((x -= v) <= 0) return n;
  return w[0][0];
}

/** Trees that drop leaves in autumn (for the falling leaves). */
const DECIDUOUS = new Set(['oak', 'maple', 'elm', 'poplar', 'willow', 'birch', 'apple', 'cherry', 'aspen', 'larch'].map((n) => FLORA[n]));
/** The colour a tree's falling leaves are (scenery-leaves: 0 red, 1 orange, 2 gold, 3 brown). */
const LEAF_COL = new Map<number, number>([
  ['maple', 0],
  ['cherry', 0],
  ['oak', 3],
  ['apple', 1],
  ['elm', 2],
  ['poplar', 2],
  ['willow', 2],
  ['birch', 2],
  ['aspen', 1],
  ['larch', 2],
].map(([n, k]) => [FLORA[n as string], k as number]));
/** How far (metres from the road) near tiles plant trees; far tiles plant beyond. */
const SPLIT = 150;
/** Near tiles' plants at least this tall (m) are planted by the far tiles too, so they are there from afar (smaller ones are a few pixels where the near tiles begin). */
const TALL = 2.4;

// ---- Geometry ----------------------------------------------------------------------------

/** Two crossed cards, base at y = 0. */
function tuftGeometry(): THREE.BufferGeometry {
  const a = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
  const b = a.clone().rotateY(Math.PI / 2);
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  let off = 0;
  for (const m of [a, b]) {
    pos.push(...m.attributes.position.array);
    uv.push(...m.attributes.uv.array);
    for (const i of Array.from(m.index!.array)) idx.push(i + off);
    off += m.attributes.position.count;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  // Lit like the ground under them, so tufts never go dark edge-on.
  g.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(off).fill(0).flatMap(() => [0, 1, 0]), 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

/** Road coordinates of a point, copied (route.near returns a shared object). */
interface NearC {
  s: number;
  d: number;
  dist: number;
}

/**
 * route.near over a tile, cheaply: exact on a coarse grid, interpolated between,
 * and exact again wherever the road (or a side road) is close or two roads meet.
 */
function nearSampler(r: Route, x0: number, z0: number, size: number, cells: number, exactWithin: number): (x: number, z: number) => NearC {
  const N = cells + 1;
  const step = size / cells;
  const S = new Float64Array(N * N);
  const D = new Float64Array(N * N);
  const exact = new Uint8Array(N * N);
  const fromD = (d: number) => (d > ROAD.near ? d - ROAD.near : d < ROAD.far ? ROAD.far - d : 0);
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      const k = j * N + i;
      const n = r.near(x0 + i * step, z0 + j * step);
      S[k] = n.s;
      D[k] = n.d;
      // A side road or no road at all: never interpolate next to this corner.
      exact[k] = n.dist === Infinity || Math.abs(n.dist - fromD(n.d)) > 0.5 || n.dist < exactWithin ? 1 : 0;
    }
  const out: NearC = { s: 0, d: 0, dist: 0 };
  return (x, z) => {
    const fi = Math.min(cells - 1e-6, Math.max(0, (x - x0) / step));
    const fj = Math.min(cells - 1e-6, Math.max(0, (z - z0) / step));
    const i = Math.floor(fi);
    const j = Math.floor(fj);
    const u = fi - i;
    const w = fj - j;
    const k00 = j * N + i, k10 = k00 + 1, k01 = k00 + N, k11 = k01 + 1;
    const sMin = Math.min(S[k00], S[k10], S[k01], S[k11]);
    const sMax = Math.max(S[k00], S[k10], S[k01], S[k11]);
    if (exact[k00] | exact[k10] | exact[k01] | exact[k11] || sMax - sMin > step * 2.5) {
      const n = r.near(x, z);
      out.s = n.s;
      out.d = n.d;
      out.dist = n.dist;
      return out;
    }
    const bl = (A: Float64Array) => (A[k00] * (1 - u) + A[k10] * u) * (1 - w) + (A[k01] * (1 - u) + A[k11] * u) * w;
    out.s = bl(S);
    out.d = bl(D);
    out.dist = fromD(out.d);
    return out;
  };
}

/** Heights read off the tile's own ground mesh (what's drawn), or null if it can't be found. */
function meshHeights(t: TileCtx): ((x: number, z: number) => number) | null {
  for (const o of t.group.children) {
    const m = o as THREE.Mesh;
    const pa = m.isMesh ? (m.geometry?.attributes?.position as THREE.BufferAttribute | undefined) : undefined;
    if (!pa) continue;
    const n = Math.round(Math.sqrt(pa.count)) - 1;
    if ((n + 1) * (n + 1) !== pa.count || n < 2) continue;
    const P = pa.array as Float32Array;
    // Check it's laid out as expected: first vertex at the tile's corner, last at the far corner.
    if (Math.abs(P[0] - t.x0) > 0.01 || Math.abs(P[2] - t.z0) > 0.01 || Math.abs(P[(pa.count - 1) * 3] - (t.x0 + t.size)) > 0.01) continue;
    const res = t.size / n;
    const h = (i: number, j: number) => P[(j * (n + 1) + i) * 3 + 1];
    return (x, z) => {
      const fi = Math.min(n - 1e-6, Math.max(0, (x - t.x0) / res));
      const fj = Math.min(n - 1e-6, Math.max(0, (z - t.z0) / res));
      const i = Math.floor(fi);
      const j = Math.floor(fj);
      return onCell(h(i, j), h(i + 1, j), h(i, j + 1), h(i + 1, j + 1), fi - i, fj - j);
    };
  }
  return null;
}

/** A per-vertex value of the tile's ground mesh at the nearest vertex (normal's y, standing water), or null. */
function meshValue(t: TileCtx, attr: string, item = 0): ((x: number, z: number) => number) | null {
  for (const o of t.group.children) {
    const m = o as THREE.Mesh;
    const g = m.isMesh ? m.geometry : undefined;
    const a = g?.attributes?.[attr] as THREE.BufferAttribute | undefined;
    const pa = g?.attributes?.position as THREE.BufferAttribute | undefined;
    if (!a || !pa) continue;
    const n = Math.round(Math.sqrt(pa.count)) - 1;
    if ((n + 1) * (n + 1) !== pa.count || Math.abs((pa.array as Float32Array)[0] - t.x0) > 0.01) continue;
    const A = a.array as Float32Array;
    const k = a.itemSize;
    const res = t.size / n;
    return (x, z) => {
      const i = Math.min(n, Math.max(0, Math.round((x - t.x0) / res)));
      const j = Math.min(n, Math.max(0, Math.round((z - t.z0) / res)));
      return A[(j * (n + 1) + i) * k + item];
    };
  }
  return null;
}

/** What the plants ask of the ground they may grow on. */
interface Soil {
  ground: At2;
  /** The ground's normal's upward part (1 flat). */
  up: At2 | null;
  wet: At2 | null;
  /** The whole of it is dry land well above the water (nothing need ask again for every tuft of grass). */
  dry: boolean;
}
type At2 = (x: number, z: number) => number;

/**
 * The near tile's ground without its mesh: the very heights, normals and wetness land.ts would give its
 * 2 m grid, worked out only where asked for. The far tiles plant with it, so what they show by the road
 * from afar is exactly what the near tile plants there later.
 */
class SoilAt implements Soil {
  private static N = 35;
  private h = new Float32Array(SoilAt.N * SoilAt.N);
  private w = new Float32Array(SoilAt.N * SoilAt.N);
  private x0 = 0;
  private z0 = 0;
  dry = false;
  constructor(private r: Route) {}
  /** Move to the near tile with its corner at (x0, z0). */
  at(x0: number, z0: number): this {
    this.x0 = x0;
    this.z0 = z0;
    this.h.fill(NaN);
    let low = Infinity;
    let wet = 0;
    for (let i = 0; i <= 32; i += 4)
      for (let j = 0; j <= 32; j += 4) {
        low = Math.min(low, this.hv(i, j));
        wet = Math.max(wet, this.wv(i, j));
      }
    this.dry = low > WATER + 5 && wet === 0;
    return this;
  }
  /** Height at grid corner (i, j), -1 .. 33 (one beyond the tile all round, for the slopes). */
  private hv(i: number, j: number): number {
    const k = (j + 1) * SoilAt.N + i + 1;
    let h = this.h[k];
    if (h !== h) {
      const T = this.r.terrain(this.x0 + i * 2, this.z0 + j * 2);
      h = this.h[k] = T.h;
      this.w[k] = T.wet;
    }
    return h;
  }
  private wv(i: number, j: number): number {
    this.hv(i, j);
    return this.w[(j + 1) * SoilAt.N + i + 1];
  }
  private near(v: number, o: number): number {
    return Math.min(32, Math.max(0, Math.round((v - o) / 2)));
  }
  ground = (x: number, z: number): number => {
    const fi = Math.min(32 - 1e-6, Math.max(0, (x - this.x0) / 2));
    const fj = Math.min(32 - 1e-6, Math.max(0, (z - this.z0) / 2));
    const i = Math.floor(fi);
    const j = Math.floor(fj);
    return onCell(this.hv(i, j), this.hv(i + 1, j), this.hv(i, j + 1), this.hv(i + 1, j + 1), fi - i, fj - j);
  };
  up = (x: number, z: number): number => {
    const i = this.near(x, this.x0);
    const j = this.near(z, this.z0);
    const gx = (this.hv(i + 1, j) - this.hv(i - 1, j)) / 4;
    const gz = (this.hv(i, j + 1) - this.hv(i, j - 1)) / 4;
    return Math.fround(1 / Math.sqrt(gx * gx + 1 + gz * gz));
  };
  wet = (x: number, z: number): number => this.wv(this.near(x, this.x0), this.near(z, this.z0));
}

/** Height within a ground cell, (u, w) across it: the same two triangles as the mesh (land.ts groundMesh: split along the diagonal that changes height least). */
function onCell(h00: number, h10: number, h01: number, h11: number, u: number, w: number): number {
  if (Math.abs(h00 - h11) <= Math.abs(h10 - h01)) {
    if (u >= w) return h00 + (h10 - h00) * u + (h11 - h10) * w;
    return h00 + (h01 - h00) * w + (h11 - h01) * u;
  }
  if (u + w <= 1) return h00 + (h10 - h00) * u + (h01 - h00) * w;
  return h11 + (h01 - h11) * (1 - u) + (h10 - h11) * (1 - w);
}

interface Plant {
  x: number;
  y: number;
  z: number;
  /** Billboard height (and width), metres. */
  h: number;
  cell: number;
  r: number;
  /** For tufts: width multiplier. */
  w?: number;
  /** 1: a tree drawn in 3D near the camera (its billboard only shows beyond the 3D range). */
  lod?: number;
  /** 1: a near tile's (shown inside floraU.uRing), 2: a far tile's roadside plant (shown beyond it). */
  ring?: number;
  /** Metres it is bedded into a slope (a boulder, so its downhill side doesn't float). */
  sink?: number;
  /** With a 3D self: its place along the road and how far out decides (tree-pool.ts laneOf). */
  s?: number;
  lane?: number;
  /** A far tile's plant by the road: how far the coarse land there lies below the true ground (m). */
  lift?: number;
}

/**
 * Where each tree's crown tops out in its cell (fraction of the card's height, the tallest season),
 * read from the painting itself, so trees can be sized to put their tops exactly on a line.
 * (From the painted pixels, not read back from the canvas: that is slow.)
 */
function crownTops(px: Uint8ClampedArray): number[] {
  const W = FCOLS * CELL;
  const out: number[] = [];
  for (let cell = 0; cell < FCOLS * FLORA_BANDS; cell++) {
    const col = cell % FCOLS;
    const band = Math.floor(cell / FCOLS);
    let top = CELL;
    for (let sn = 0; sn < 4; sn++) {
      const at = (band * 4 + sn) * CELL * W + col * CELL;
      for (let y = 0; y < top; y++) {
        let hit = false;
        for (let x = 0; x < CELL; x++) if (px[(at + y * W + x) * 4 + 3] >= 128) (hit = true), (x = CELL);
        if (hit) {
          top = y;
          break;
        }
      }
    }
    out.push(Math.max(0.3, 1 - top / CELL));
  }
  return out;
}

/** The band of the painted atlas (flora-paint.ts) that holds every plant still seen as a painting. */
const PAINTED = 1;

export default function scenery(c: DecorCtx): Decor {
  const seed = c.route.seed;
  const r = c.route;
  // (Only the band with the plants that have no 3D self is kept as pictures: the rest are seen on their models' own cards.)
  const { colour: floraCanvas, normal: floraNormals, pixels: floraPixels } = floraAtlases(seed, PAINTED);
  // (Read from the painted pixels, which aren't kept: crownTops.)
  const crownTop = crownTops(floraPixels);
  /** Billboards are sunk by 3% of their height (see billboards): a tree of height h tops out this far above its foot. */
  const topOf = (cell: number) => (crownTop[cell] ?? 0.95) - 0.03;
  const grassCanvas = grassAtlas(seed);
  const flowerCanvas = flowerAtlas(seed);
  const grassMat = tuftMaterial(smoothTexture(grassCanvas), GRASS_KINDS, 'grass');
  const flowerMat = tuftMaterial(smoothTexture(flowerCanvas), FLOWER_KINDS, 'flower');
  /** Time spent dressing tiles (ms), for checking the cost: near, far, strips. */
  const cost = { near: 0, far: 0, strip: 0, nearTiles: 0, farTiles: 0, prewarm: 0 };
  Object.assign(window, { __flora: { floraCanvas, grassCanvas, flowerCanvas, floraU, groundU, env, cost, get pool() { return pool; }, get cards() { return cards; } } });
  const timed = <T extends unknown[]>(k: 'near' | 'strip', fn: (...a: T) => void) => (...a: T) => {
    const t0 = performance.now();
    fn(...a);
    cost[k] += performance.now() - t0;
    if (k === 'near') cost.nearTiles++;
  };
  const tuft = tuftGeometry();
  const card = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const v = new THREE.Vector3();
  const sc = new THREE.Vector3();
  const crowns = new Map<string, { crowns: Crown[]; seen: number }>();
  /** The hedges each near tile planted (for the hand brushing them: sights.ts), kept while the tile is. */
  const hedgeTiles = new Map<string, { list: HedgeSpot[]; seen: number; x0: number; z0: number; size: number }>();
  const hedgesNear = (x: number, z: number, r: number): HedgeSpot[] => {
    const out: HedgeSpot[] = [];
    for (const [k, e2] of hedgeTiles) {
      if (frame - e2.seen > 3) {
        hedgeTiles.delete(k);
        continue;
      }
      if (x < e2.x0 - r || x > e2.x0 + e2.size + r || z < e2.z0 - r || z > e2.z0 + e2.size + r) continue;
      for (const hd of e2.list) if (Math.abs(hd.x - x) < r && Math.abs(hd.z - z) < r) out.push(hd);
    }
    return out;
  };
  // The roadside sights (sights.ts): trees and bushes are kept out of their yards and lots.
  const plans = plansFor(r);
  /** Crops the fingers can brush, by their painted cell. */
  const BRUSH = new Map<number, string>([[FLORA.vine, 'vine'], [FLORA.lavender, 'lavender'], [FLORA.tea, 'tea'], [FLORA.sunflower, 'sunflower'], [FLORA.apple, 'apple']]);
  /** A town's lawns are mown: no tall grass in the front yards. */
  const mown = (s: number, d: number) => (Math.abs(d) < 24 && plans.townAt(s, 5) !== null) || plans.trodden(s, d);
  let frame = 0;

  /** The camera the scene is drawn from: an outside view's if one is set (setFloraCamera), else the back seat's. */
  const floraCamera = () => getFloraCamera() ?? c.car.camera;
  /** Shrubs grown in 3D too (the rest stay painted billboards). */
  const SHRUB3D = new Map(['bush', 'blossom', 'hedge', 'tea', 'gorse', 'sage', 'juniper', 'boulder', ...EXTRAS.filter((n) => n !== 'snag')].map((n) => [FLORA[n], n]));
  /** The rock of the road's landscapes (rocks.ts), by 8 m of road. */
  const geology = geologyAlong(r);
  /** This region's rock for a 'boulder' (now and then a hoodoo among the sandstone of the canyons). */
  const rockCell = (geo: Geo, biome: Biome, u: number) => (geo === 'sandstone' && (biome === 'canyon' || biome === 'desert') && u < 0.16 ? FLORA.hoodoo : FLORA[geo]);
  /** Ocotillos grow only in the American deserts. */
  const american = (region: string) => region === 'American West' || region === 'Southwest';
  // Near trees are 3D (tree-pool.ts); their billboards only show beyond the 3D range.
  // (3D shrubs and rocks keep their own proportions, topping out at 0.92 of h; their billboards are scaled to match.)
  const SHRUB_TOP = 0.92;
  const pool = new TreePool((name) => (isTreeCell(FLORA[name]) ? topOf(FLORA[name]) : SHRUB_TOP));
  c.world.add(pool.group);
  // Further off each is a card with its own model's picture on it (tree-cards.ts).
  const cards = new TreeCards((name, v) => pool.proto(name, v), (name) => isTreeCell(FLORA[name]));
  useCards(cards);
  const floraMat = floraMaterial(smoothTexture(floraCanvas), smoothTexture(floraNormals, false), FCOLS, 1, CELL, { colour: cards.colour, facing: cards.facing, cols: CARD_COLS, rows: CARD_ROWS, first: CARD0, px: CARD_PX });
  /** The 3D model a cell's plant has, or undefined (a painting only). */
  const modelOf = (cell: number): string | undefined => (isTreeCell(cell) ? floraName(cell) : SHRUB3D.get(cell));
  /** Where a plant with a 3D self stands by the road, and so how it changes as the car comes (tree-pool.ts laneOf). */
  const beside = (p: Plant, kind: 1 | 2) => {
    const n = r.near(p.x, p.z);
    p.s = Math.max(0, n.s);
    p.lane = n.dist < Infinity ? laneOf(kind, n.dist) : 0;
  };
  const eyeAt = { x: 0, z: 0 };
  /**
   * How a model is turned: so that where it takes over from its card (that much road before it) the eye
   * sees the very side of it that is on the card.
   */
  const yawFor = (p: Plant, kind: 1 | 2, side: number) => {
    const far = kind === 2 ? LOD_SHRUB + (p.r - 0.5) * floraU.uLodJit.value * 0.5 : LOD_FAR + (p.r - 0.5) * floraU.uLodJit.value;
    r.worldOf(Math.max(0, p.s! - far), 0, eyeAt);
    return side - Math.atan2(eyeAt.z - p.z, eyeAt.x - p.x);
  };
  /** Hand a tile's (or strip's) trees to the 3D pool, marking their billboards as hand-overs. */
  const to3d = (owner: THREE.Object3D, list: Plant[]) => {
    const out: Tree3[] = [];
    for (const p of list) {
      const name = modelOf(p.cell);
      if (!name) continue;
      const kind = isTreeCell(p.cell) ? 1 : 2;
      p.lod = kind;
      beside(p, kind);
      const look = cards.look(name, p.r);
      out.push({ name, x: p.x, y: p.y - (p.sink ?? 0), z: p.z, h: p.h, yaw: yawFor(p, kind, look.side), r: p.r, kind, s: p.s!, lane: p.lane!, variant: look.variant });
    }
    pool.add(owner, out);
  };

  // Soft contact shadows under trees: a dark radial blot on the ground, so trunks stand in the land.
  const blotMat = (() => {
    const cv = document.createElement('canvas');
    cv.width = cv.height = 64;
    const g = cv.getContext('2d')!;
    const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(0,0,0,1)');
    gr.addColorStop(0.45, 'rgba(0,0,0,0.6)');
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, 64, 64);
    const tex = new THREE.CanvasTexture(cv);
    const m = new THREE.MeshBasicMaterial({ map: tex, color: 0x101808, transparent: true, opacity: 0.42, depthWrite: false, fog: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
    // Unfogged (fog would turn a dark blot pale): fade them out with distance instead.
    m.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying float vBlot;').replace('#include <project_vertex>', '#include <project_vertex>\nvBlot = 1.0 - smoothstep(35.0, 80.0, length(mvPosition.xyz));');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vBlot;').replace('#include <opaque_fragment>', 'diffuseColor.a *= vBlot;\n#include <opaque_fragment>');
    };
    m.customProgramCacheKey = () => 'tree-blot';
    return m;
  })();
  const blotGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const blots = (group: THREE.Group, list: Plant[]) => {
    const trees = list.filter((p) => isTreeCell(p.cell) && p.cell !== FLORA.saguaro);
    if (!trees.length) return;
    const im = new THREE.InstancedMesh(blotGeo.clone(), blotMat, trees.length);
    trees.forEach((p, i) => {
      const w = p.h * (p.cell === FLORA.poplar || p.cell === FLORA.cypress ? 0.32 : 0.6);
      m4.compose(v.set(p.x, p.y + 0.06, p.z), q.identity(), sc.set(w, 1, w));
      im.setMatrixAt(i, m4);
    });
    im.computeBoundingSphere();
    im.renderOrder = -1;
    im.receiveShadow = false;
    group.add(im);
  };

  /** One instanced mesh of billboards (trees, shrubs) for a tile; `t`: a far tile, whose plants fade in when it is shown. */
  const billboards = (group: THREE.Group, list: Plant[], t?: TileCtx) => {
    if (!list.length) return;
    const im = new THREE.InstancedMesh(card, floraMat, list.length);
    const cells = new Float32Array(list.length);
    const rnd = new Float32Array(list.length);
    const lod = new Float32Array(list.length);
    const hand = new Float32Array(list.length * 4);
    list.forEach((p, i) => {
      lod[i] = (p.lod ?? 0) + (p.ring ?? 0) * 4;
      const name = modelOf(p.cell);
      if (name) {
        // Its model's picture, standing exactly where the model does (tree-pool.ts).
        const L = cards.look(name, p.r);
        m4.compose(v.set(p.x, p.y - 0.05 - (p.sink ?? 0) + L.y0 * p.h, p.z), q.identity(), sc.set(p.h * L.w, p.h * (L.y1 - L.y0), 1));
        cells[i] = CARD0 + L.index;
      } else {
        // Sunk a little, so its foot meets the ground on a slope.
        m4.compose(v.set(p.x, p.y - p.h * 0.03 - (p.sink ?? 0), p.z), q.identity(), sc.set(p.h, p.h, 1));
        cells[i] = p.cell - PAINTED * FCOLS;
      }
      im.setMatrixAt(i, m4);
      rnd[i] = p.r;
      hand[i * 4] = p.s ?? 0;
      hand[i * 4 + 1] = p.lane ?? 0;
      hand[i * 4 + 2] = p.lift ?? 0;
      hand[i * 4 + 3] = LONG_AGO;
    });
    const own = card.clone();
    own.setAttribute('aCell', new THREE.InstancedBufferAttribute(cells, 1));
    own.setAttribute('aRnd', new THREE.InstancedBufferAttribute(rnd, 1));
    own.setAttribute('aLod', new THREE.InstancedBufferAttribute(lod, 1));
    own.setAttribute('aHand', new THREE.InstancedBufferAttribute(hand, 4));
    im.geometry = own;
    im.computeBoundingSphere();
    if (im.boundingSphere) im.boundingSphere.radius += 25;
    im.userData.dynamic = true;
    group.add(im);
    // (Before it is first drawn, so nothing is sent to the GPU twice.)
    t?.shown((at) => {
      for (let i = 3; i < hand.length; i += 4) hand[i] = at;
    });
  };

  /** One instanced mesh of crossed-card tufts. */
  const tufts = (group: THREE.Group, list: Plant[], mat: THREE.Material) => {
    if (!list.length) return;
    const im = new THREE.InstancedMesh(tuft, mat, list.length);
    const cells = new Float32Array(list.length);
    const rnd = new Float32Array(list.length);
    list.forEach((g, i) => {
      e.set(0, g.r * Math.PI * 7, 0);
      q.setFromEuler(e);
      m4.compose(v.set(g.x, g.y - 0.04, g.z), q, sc.set(g.h * (g.w ?? 1), g.h, g.h * (g.w ?? 1)));
      im.setMatrixAt(i, m4);
      cells[i] = g.cell;
      rnd[i] = g.r;
    });
    const own = tuft.clone();
    own.setAttribute('aCell', new THREE.InstancedBufferAttribute(cells, 1));
    own.setAttribute('aRnd', new THREE.InstancedBufferAttribute(rnd, 1));
    im.geometry = own;
    im.receiveShadow = true;
    im.castShadow = false;
    im.computeBoundingSphere();
    im.userData.dynamic = true;
    group.add(im);
  };

  const size = (cell: number, rng: RNG, k = 1) => {
    const [a, b] = FLORA_SIZE[cell];
    return (a + (b - a) * rng.next()) * k;
  };
  const noise = r.noise;
  /** Woods and copses: where trees gather (0..1). */
  const grove = (x: number, z: number, f: Flora) => {
    const g = smoothstep(0.42, 0.72, noise(x * 0.011 + 31, z * 0.011 - 7)) * 1.6 + smoothstep(0.6, 0.8, noise(x * 0.04, z * 0.04 + 77)) * 0.6;
    return 1 - f.groves + f.groves * g * 1.6;
  };
  /** Is (x, z) on the edge between two fields (where hedgerows grow)? */
  const edge = (x: number, z: number) => {
    const k = c.land.field(x, z).kind;
    return c.land.field(x + 2.2, z).kind !== k || c.land.field(x, z + 2.2).kind !== k;
  };
  /** ...right on it (a narrow band, for the line of a field wall). */
  const edgeNear = (x: number, z: number) => {
    const k = c.land.field(x, z).kind;
    return c.land.field(x + 1.1, z).kind !== k || c.land.field(x, z + 1.1).kind !== k;
  };
  /** Keep tall plants off the power line and out of the guide band of the forest tree line. */
  const clearOfLines = (s: number, d: number) => {
    for (const run of r.poles) if (s > run.s0 - 10 && s < run.s1 + 10 && Math.abs(d - run.d) < 4) return false;
    return true;
  };

  /** The landscapes along the road, looked up once per 8 m of road (a fresh cache per tile). */
  type BiomeAt = Map<number, Along>;
  type Along = { a: Biome; b: Biome; w: number; fa: Flora; fb: Flora; forest: number; mountain: number; eye: number; guide: number };
  const alongRoad = () => {
    const cache = new Map<number, Along>();
    return (s: number): Along => {
      const sk = Math.floor(s / 8);
      let bi = cache.get(sk);
      if (!bi) {
        const sm = sk * 8 + 4;
        const ab = r.biomeAt(sm);
        bi = { ...ab, fa: variant(r, sm, ab.a), fb: variant(r, sm, ab.b), forest: r.woods(sm).amount, mountain: r.amount(sm, 'mountain'), eye: r.roadY(sm) + 1.2, guide: r.treeY(sm) };
        cache.set(sk, bi);
      }
      return bi;
    };
  };

  /**
   * The trees within SPLIT of the road over a tile: in woods and copses, a few alone in the
   * fields, none by the verge. Each 5 m cell of the world grid has its own random numbers, so a
   * near tile and the far tile over it plant the same trees (the far one draws them beyond uRing).
   */
  const TG = 5;
  const roadsideTrees = (
    t: { x0: number; z0: number; size: number },
    near: (x: number, z: number) => NearC,
    ground: (x: number, z: number) => number,
    slopeAt: (x: number, z: number) => number,
    wet: (x: number, z: number) => boolean,
    along: (s: number) => Along,
    out: Plant[],
    crownsOut: Crown[] | null,
  ) => {
    const i0 = Math.ceil(t.x0 / TG), i1 = Math.ceil((t.x0 + t.size) / TG);
    const j0 = Math.ceil(t.z0 / TG), j1 = Math.ceil((t.z0 + t.size) / TG);
    for (let i = i0; i < i1; i++)
      for (let j = j0; j < j1; j++) {
        const cr = new RNG(hash3(seed, i * 7 + 13, j * 3 + 7));
        const cx = (i + 0.5) * TG, cz = (j + 0.5) * TG;
        const n0 = near(cx, cz);
        if (n0.dist > SPLIT + TG || n0.dist < 9 - TG) continue;
        const bi0 = along(Math.max(0, n0.s));
        // How many trees this cell may hold: the landscape's density over 25 m² (woods hold several).
        const lam = Math.max(bi0.fa.treeP, bi0.fb.treeP) * TG * TG * 2.6;
        const tries = Math.floor(lam) + (cr.next() < lam % 1 ? 1 : 0);
        for (let k = 0; k < tries; k++) {
          const x = i * TG + cr.next() * TG;
          const z = j * TG + cr.next() * TG;
          const u = cr.next(), pick = cr.next(), sp = cr.next(), sz = cr.next(), rr = cr.next(), wl = cr.next();
          const n = near(x, z);
          const dist = n.dist;
          if (dist >= SPLIT || dist < 9) continue;
          const s = Math.max(0, n.s);
          const nd = n.d;
          const bi = along(s);
          const pickB = pick < bi.w;
          const f = pickB ? bi.fb : bi.fa;
          const biome = pickB ? bi.b : bi.a;
          if (bi.forest > 0.6 && nd > 18 && nd < 30) continue;
          if (!plans.clear(s, nd, x, z)) continue;
          // (lam is an upper bound: thin to this spot's own density.)
          if (u * lam > f.treeP * TG * TG * grove(x, z, f) * (dist < 25 ? 0.6 : 1)) continue;
          if (!clearOfLines(s, nd)) continue;
          const y = ground(x, z);
          if (y < WATER + 0.5 || slopeAt(x, z) > 0.96 || wet(x, z)) continue;
          // Willows by the water.
          let cell = pickWAt(sp, f.trees);
          if (y < WATER + 2.5 && biome !== 'desert' && biome !== 'canyon' && wl < 0.6) cell = FLORA.willow;
          const [h0, h1] = FLORA_SIZE[cell];
          let h = h0 + (h1 - h0) * sz;
          // Mountain passes: on the view side, trees standing on the slope below the road whose tops
          // would rise into the view are mostly left out, so the valley and the range open up.
          if (bi.mountain > 0.3 && nd > 0 && y + h * topOf(cell) > bi.eye) {
            const keep = y < bi.eye - 3.2 ? 0.12 : slopeAt(x, z) > 0.59 ? 0.45 : 1;
            if (keep < 1 && (hash3(seed, Math.floor(x * 7), Math.floor(z * 7)) % 1000) / 1000 > keep * (1 - bi.mountain * 0.5)) continue;
          }
          // In a forest, the trees behind the tree line stay under it as seen from the car,
          // so the line the hand rides (route.treeY) is the forest's own skyline.
          if (bi.forest > 0.6 && nd > 30 && nd < 90) {
            const maxTop = bi.eye + (bi.guide - bi.eye) * (nd / r.treeD) * 0.94;
            h = Math.min(h, (maxTop - y) / topOf(cell));
            if (h < 4) continue;
          }
          out.push({ x, y, z, h, cell, r: rr });
          if (crownsOut && DECIDUOUS.has(cell) && dist < 70) crownsOut.push({ x, y: y + h * 0.6, z, r: h * 0.35, col: LEAF_COL.get(cell) });
        }
      }
  };

  /** What a near tile plants (the lists the far tiles have no use for are left out by them). */
  interface Beds {
    grass?: Plant[];
    flowers?: Plant[];
    plants: Plant[];
    /** Leave out what is lower than this (m), its random numbers drawn all the same: the plants after it depend on them. */
    least?: number;
    crowns?: Crown[];
    hedges?: HedgeSpot[];
  }
  /**
   * Everything that grows on a near tile's square of land, from its own random numbers. The far tiles run
   * it too, for the squares along the road, and get the very same plants (they keep the tall ones).
   */
  const plantSquare = (t: { x0: number; z0: number; size: number }, rng: RNG, near: (x: number, z: number) => NearC, soil: Soil, fl: BiomeAt, beds: Beds) => {
    const tries = 4200;
    const { grass, flowers, plants } = beds;
    const least = beds.least ?? 0;
    const tileCrowns = beds.crowns;
    const tileHedges = beds.hedges;
    const { ground, up: upN, wet: wetV } = soil;
    // Steep ground (cliffs, mesa walls) and standing water (flooded terraces, marsh) stay clear of plants.
    const steep = (x: number, z: number) => (upN ? upN(x, z) < 0.72 : false);
    // (A sheer face, where no stone could lodge: rocks there would hang in the air.)
    const sheer = (x: number, z: number) => (upN ? upN(x, z) < 0.5 : false);
    const flooded = (x: number, z: number) => (wetV ? wetV(x, z) > 0.35 : false);
    // (The rare work is in functions of its own: one long loop, with every branch a new one now and then, never
    // stayed compiled, and made garbage of every number in it.)
    /** A tuft of grass, with a flower now and then. */
    const tuft = (x: number, z: number, s: number, nd: number, dist: number, biome: Biome, f: Flora): void => {
      if (dist > 4 && mown(s, nd)) return;
      // (Not on a railway's ballast, nor in a tunnel's bore.)
      if (plans.bare(s, nd, x, z)) return;
      // Ploughed and cropped fields stay clear of tufts beyond the verge; stubble is dry.
      let dry = false;
      if (biome === 'farm' && dist > 8) {
        const crop = c.land.field(x, z).kind % 7;
        if (crop === 2 || (crop !== 0 && crop !== 4 && rng.chance(0.7))) return;
        dry = true;
      }
      // (Every random number is drawn whether or not the tuft is kept: the plants after it depend on it.)
      const y = grass || !soil.dry ? ground(x, z) : 0;
      if (!soil.dry && (y < WATER + 0.25 || flooded(x, z))) return;
      const k = dry ? (rng.chance(0.6) ? 4 : 5) : pickN(rng, f.grass);
      const big = dist < 8 ? rng.range(0.5, 0.95) : rng.range(0.4, 0.8);
      const tr = rng.next();
      grass?.push({ x, y, z, h: big * (k === 3 ? 0.8 : 1), cell: k, r: tr, w: 1.3 });
      if (dist > 3 && rng.chance(f.flowers * 2.2)) {
        const fx = x + rng.range(-0.4, 0.4);
        const fz = z + rng.range(-0.4, 0.4);
        const fh = rng.range(0.35, 0.6);
        const cell = rng.int(0, FLOWER_KINDS - 1);
        const fr = rng.next();
        flowers?.push({ x: fx, y, z: fz, h: fh, cell, r: fr });
      }
    };
    /** A shrub, a rock, a hedge, what lies on the ground; mostly nothing. */
    const low = (x: number, z: number, s: number, nd: number, dist: number, biome: Biome, f: Flora, pickB: boolean, bi: Along): void => {
      // Shrubs, bushes, rocks: from the verge out; hedgerows along field edges (dry-stone walls where that's the custom).
      const v2 = rng.next();
      const g = grove(x, z, f);
      const geo = geology(s);
      const region = pickB ? geo.regB : geo.regA;
      const walled = walledFields(region, biome);
      const hedge = !walled && f.hedges > 0 && dist > 11 && rng.chance(0.06 * f.hedges) && edge(x, z);
      const shrubCut = f.shrubP * g * (dist < 12 ? 0.5 : 1);
      if (walled && dist > 9 && rng.chance(0.16) && edgeNear(x, z)) {
        // A field wall: stones of the country piled along the edge.
        const y = ground(x, z);
        if (y < WATER + 0.3 || flooded(x, z) || !plans.clear(s, nd, x, z)) return;
        const cell = FLORA[pickB ? geo.b : geo.a];
        for (let k = 0; k < 2; k++) {
          const sx = x + rng.range(-0.35, 0.35), sz = z + rng.range(-0.35, 0.35);
          const h = rng.range(0.5, 0.85);
          const pr = rng.next();
          if (h >= least) plants.push({ x: sx, y: ground(sx, sz), z: sz, h, cell, r: pr, sink: 0.06 });
        }
        return;
      }
      if (hedge || v2 < shrubCut) {
        const y = ground(x, z);
        if (y < WATER + 0.3 || flooded(x, z)) return;
        let cell = hedge ? FLORA.hedge : pickW(rng, f.shrubs);
        if (cell === FLORA.boulder) cell = rockCell(pickB ? geo.b : geo.a, biome, rng.next());
        if (cell === FLORA.ocotillo && !american(region)) cell = FLORA.sage;
        if (steep(x, z) && !ROCK_CELLS.has(cell) && cell !== FLORA.juniper) return;
        if (ROCK_CELLS.has(cell) && sheer(x, z)) return;
        const h = size(cell, rng);
        if (!plans.clear(s, nd, x, z)) return;
        const pr = rng.next();
        if (h >= least) plants.push({ x, y, z, h, cell, r: pr });
        if (hedge) tileHedges?.push({ x, y, z, h, kind: 'hedge' });
        // A hedgerow has the odd tree standing in it.
        if (hedge && rng.chance(0.08) && clearOfLines(s, nd)) {
          const tc = pickW(rng, f.trees);
          const h = size(tc, rng);
          plants.push({ x, y, z, h, cell: tc, r: rng.next() });
          if (DECIDUOUS.has(tc)) tileCrowns?.push({ x, y: y + h * 0.6, z, r: h * 0.35, col: LEAF_COL.get(tc) });
        }
        return;
      }
      // What lies on the ground: the country's rock, fallen logs and stumps in the woods, driftwood
      // on the shore, tumbleweeds on the plains, a stone lantern by the paddies.
      if (f.litter && v2 < shrubCut + (f.litterP ?? 0) * (dist < 8 ? 0.35 : 1)) {
        const y = ground(x, z);
        if (y < WATER + 0.25 || flooded(x, z)) return;
        let cell = pickW(rng, f.litter);
        let rock = cell === FLORA.boulder;
        // Under the walls of a canyon or a mesa, what lies on the talus is mostly rock fallen from above.
        if (!rock && (biome === 'canyon' || biome === 'desert') && steep(x, z) && rng.chance(0.7)) (cell = FLORA.boulder), (rock = true);
        if (rock) cell = rockCell(pickB ? geo.b : geo.a, biome, rng.next());
        if (steep(x, z) && !rock) return;
        if (rock && sheer(x, z)) return;
        if (!plans.clear(s, nd, x, z)) return;
        // (Logs and lanterns keep off the very verge, where a tyre would find them.)
        if (!rock && cell !== FLORA.tumbleweed && dist < 6) return;
        let h = size(cell, rng);
        // Far out on the slopes rocks thin out and run smaller (a scatter of them reads as white balls under snow).
        if (rock && dist > 38 && bi.mountain > 0.3) {
          const keep = (steep(x, z) ? 0.18 : 0.4) * (1 - 0.6 * smoothstep(38, 150, dist));
          if ((hash3(seed, Math.floor(x * 3), Math.floor(z * 3)) % 1000) / 1000 > keep) return;
          h *= 1 - 0.35 * smoothstep(38, 120, dist);
        }
        // A rock on a slope sinks into it, so its downhill side doesn't float (it's about h/2 across).
        const up = upN ? upN(x, z) : 1;
        const sink = rock ? Math.min(0.35, (Math.sqrt(Math.max(0, 1 - up * up)) / Math.max(0.3, up)) * 0.4) * h + h * 0.04 : 0;
        const pr = rng.next();
        if (h >= least) plants.push({ x, y, z, h, cell, r: pr, sink });
        return;
      }
      // (Trees: roadsideTrees below, the same as the far tiles plant.)
    };
    for (let i = 0; i < tries; i++) {
      const x = t.x0 + rng.next() * t.size;
      const z = t.z0 + rng.next() * t.size;
      const n = near(x, z);
      const dist = n.dist;
      const nd = n.d;
      if (dist < 1.6) continue;
      const s = Math.max(0, n.s);
      const sk = Math.floor(s / 8);
      let bi = fl.get(sk);
      if (!bi) {
        const ab = r.biomeAt(sk * 8 + 4);
        bi = { ...ab, fa: variant(r, sk * 8 + 4, ab.a), fb: variant(r, sk * 8 + 4, ab.b), forest: r.woods(sk * 8 + 4).amount, mountain: r.amount(sk * 8 + 4, 'mountain'), eye: r.roadY(sk * 8 + 4) + 1.2, guide: r.treeY(sk * 8 + 4) };
        fl.set(sk, bi);
      }
      const pickB = rng.next() < bi.w;
      const biome = pickB ? bi.b : bi.a;
      const f = pickB ? bi.fb : bi.fa;
      const u = rng.next();
      // Tall and thick along the verge, thinning out across the fields.
      const pg = dist < 1.9 ? 0 : dist < 8 ? 0.75 : dist < 14 ? 0.25 * f.lush : dist < 60 ? 0.08 * f.lush : 0.025 * f.lush;
      if (u < pg) {
        tuft(x, z, s, nd, dist, biome, f);
        continue;
      }
      if (dist > SPLIT || dist < 4) continue;
      low(x, z, s, nd, dist, biome, f, pickB, bi);
    }
    // Reeds and cattails along lake and river shores.
    for (let i = 0; i < 260; i++) {
      const x = t.x0 + rng.next() * t.size;
      const z = t.z0 + rng.next() * t.size;
      const y = ground(x, z);
      if (y < WATER - 0.4 || y > WATER + 0.9) continue;
      const nr = near(x, z);
      if (nr.dist < 6 || !plans.clear(Math.max(0, nr.s), nr.d, x, z)) continue;
      // Rocks along the waterline (more on a rocky coast), half in the water.
      const geo = geology(Math.max(0, nr.s));
      const shore = geo.biA === 'coast' ? 0.4 : geo.biA === 'lake' || geo.biA === 'mountain' ? 0.18 : 0.06;
      if (rng.chance(shore)) {
        const cell = rockCell(geo.a, geo.biA, 1);
        const h = size(cell, rng, 0.8);
        const pr = rng.next();
        if (h >= least) plants.push({ x, y, z, h, cell, r: pr, sink: h * 0.12 });
        continue;
      }
      if (geo.biA === 'coast' && rng.chance(0.5)) {
        plants.push({ x, y, z, h: size(FLORA.driftwood, rng), cell: FLORA.driftwood, r: rng.next() });
        continue;
      }
      plants.push({ x, y, z, h: size(FLORA.cattail, rng), cell: rng.chance(0.7) ? FLORA.cattail : FLORA.miscanthus, r: rng.next() });
    }
    // Trees in woods and copses, a few alone in the fields: planted on a world grid, so the far
    // tiles (which carry the roadside beyond uRing) plant exactly the same ones.
    const slopeN = upN
      ? (x: number, z: number) => {
          const ny = Math.max(0.2, upN(x, z));
          return Math.sqrt(Math.max(0, 1 - ny * ny)) / ny;
        }
      : () => 0;
    roadsideTrees(t, near, ground, slopeN, flooded, alongRoad(), plants, tileCrowns ?? null);
    rows(t, plants, near, ground, steep, flooded);
  };

  // ---- Near tiles: grass, flowers, shrubs and trees up to SPLIT metres from the road ----
  c.land.decorate(timed('near', (t: TileCtx) => {
    const grass: Plant[] = [];
    const flowers: Plant[] = [];
    const plants: Plant[] = [];
    const tileCrowns: Crown[] = [];
    const tileHedges: HedgeSpot[] = [];
    const near = nearSampler(r, t.x0, t.z0, t.size, 16, 10);
    const ground = meshHeights(t) ?? ((x: number, z: number) => r.ground(x, z));
    const upN = meshValue(t, 'normal', 1);
    const wetV = meshValue(t, 'aWet');
    const steep = (x: number, z: number) => (upN ? upN(x, z) < 0.72 : false);
    const flooded = (x: number, z: number) => (wetV ? wetV(x, z) > 0.35 : false);
    // Biome lookups are the same for metres at a time: remember them by 8 m of road.
    const fl: BiomeAt = new Map();
    plantSquare(t, t.rng, near, { ground, up: upN, wet: wetV, dry: false }, fl, { grass, flowers, plants, crowns: tileCrowns, hedges: tileHedges });
    // Crop rows near the road can be brushed too (vine leaves, lavender, tea, a sunflower nodding, an apple falling).
    for (const p of plants) {
      const kind = BRUSH.get(p.cell);
      if (kind && near(p.x, p.z).dist < 32) tileHedges.push({ x: p.x, y: p.y, z: p.z, h: p.h, kind });
    }
    blades(t, near, ground, steep, flooded, fl);
    // Beyond floraU.uRing the far tiles' roadside plants take over from these.
    for (const p of plants) p.ring = 1;
    to3d(t.group, plants);
    blots(t.group, plants);
    billboards(t.group, plants);
    tufts(t.group, grass, grassMat);
    tufts(t.group, flowers, flowerMat);
    if (tileHedges.length) {
      const key = `${t.x0},${t.z0}`;
      hedgeTiles.set(key, { list: tileHedges, seen: frame, x0: t.x0, z0: t.z0, size: t.size });
      t.tick(() => {
        const e2 = hedgeTiles.get(key);
        if (e2) e2.seen = frame;
      });
    }
    if (tileCrowns.length) {
      const key = `${t.x0},${t.z0}`;
      crowns.set(key, { crowns: tileCrowns, seen: frame });
      t.tick(() => {
        const e2 = crowns.get(key);
        if (e2) e2.seen = frame;
      });
    }
  }));

  /** The blade clumps of a near tile: thick along the verge, thinning into the fields, gone by BLADE_FADE. */
  const blades = (t: TileCtx, near: (x: number, z: number) => NearC, ground: (x: number, z: number) => number, steep: At, flooded: At, fl: BiomeAt) => {
    const reach = BLADE_FADE[1] + 4;
    // Skip tiles wholly beyond the blades' reach (cheap test at the corners and centre).
    let any = false;
    for (const [u, w] of [[0.5, 0.5], [0, 0], [1, 0], [0, 1], [1, 1]]) if (near(t.x0 + u * t.size, t.z0 + w * t.size).dist < reach + 46) any = true;
    if (!any) return;
    const rng = new RNG(hash3(seed, t.x0 * 3 + 11, t.z0 + 5));
    const list: Clump[] = [];
    const farList: Clump[] = [];
    const G = 1.25;
    for (let gx = 0; gx < t.size; gx += G)
      for (let gz = 0; gz < t.size; gz += G) {
        const x = t.x0 + gx + rng.next() * G;
        const z = t.z0 + gz + rng.next() * G;
        const n = near(x, z);
        const dist = n.dist;
        if (dist < 1.9 || dist > reach) continue;
        // A town's lawns are mown short (and kept off its sidewalks and drives).
        const lawn = dist > 4 && mown(Math.max(0, n.s), n.d);
        if (plans.bare(Math.max(0, n.s), n.d, x, z)) continue;
        if (lawn && (rng.next() < 0.45 || (Math.abs(n.d) > 8.3 && Math.abs(n.d) < 10.5))) continue;
        const sk = Math.floor(Math.max(0, n.s) / 8);
        const bi = fl.get(sk);
        const pickB = bi ? rng.next() < bi.w : false;
        const biome = bi ? (pickB ? bi.b : bi.a) : 'meadow';
        const f = bi ? (pickB ? bi.fb : bi.fa) : MEADOW;
        const lush = Math.min(1.25, f.lush);
        const p = (dist < 10 ? 3 : dist < BLADE_FAR ? 2 : dist < 45 ? 1.1 : 0.75) * lush;
        let k = Math.floor(p) + (rng.next() < p % 1 ? 1 : 0);
        if (!k) continue;
        // Ploughed and cropped fields stay bare beyond the verge; stubble is short.
        let short = lawn ? 0.3 : 1;
        if (biome === 'farm' && dist > 8 && !lawn) {
          const crop = c.land.field(x, z).kind % 7;
          if (crop === 2 || (crop !== 0 && crop !== 4 && rng.chance(0.7))) continue;
          short = 0.55;
        }
        const y = ground(x, z);
        if (y < WATER + 0.25 || flooded(x, z) || steep(x, z)) continue;
        const fam = GRASS_FAMILY[biome] ?? 0;
        const far = smoothstep(8, 60, dist);
        const tall = (fam === 2 ? 0.7 : fam === 1 ? 1.35 : fam === 4 ? 1.4 : 1) * short * (dist < 6 ? 1.3 : 1);
        while (k-- > 0) {
          const ox = k ? rng.range(-0.62, 0.62) : 0;
          const oz = k ? rng.range(-0.62, 0.62) : 0;
          (dist < BLADE_FAR ? list : farList).push({ x: x + ox, y: y + (k ? ground(x + ox, z + oz) - y : 0), z: z + oz, yaw: rng.next() * 6.283, s: rng.range(0.8, 1.2) * (1 + far * 0.6), fam, h: tall * rng.range(0.7, 1.25), r: rng.next() });
        }
      }
    for (const im of [bladeClumps(t.group, list), bladeClumps(t.group, farList, true)]) {
      if (!im) continue;
      const cx = t.x0 + t.size / 2;
      const cz = t.z0 + t.size / 2;
      // Beyond the fade the clumps are all shrunk to nothing: don't draw them at all.
      t.tick((_dt, _t, car) => {
        im.visible = Math.hypot(cx - car.x, cz - car.z) < BLADE_FADE[1] + t.size * 0.75;
      });
    }
  };

  /**
   * Planted rows: vines in the vineyards, apple orchards and sunflowers on some
   * farm plots, tea on the hills by the paddies. Rows follow the plot's furrows.
   */
  type At = (x: number, z: number) => boolean;
  const rows = (t: { x0: number; z0: number; size: number }, out: Plant[], near: (x: number, z: number) => NearC, ground: (x: number, z: number) => number, steep: At, flooded: At) => {
    const cx = t.x0 + t.size / 2;
    const cz = t.z0 + t.size / 2;
    const n0 = r.near(cx, cz);
    if (n0.dist > SPLIT + 40 || n0.dist === Infinity) return;
    const s = Math.max(0, n0.s);
    const vine = r.amount(s, 'vineyard');
    const farm = r.amount(s, 'farm') + r.amount(s, 'meadow') * 0.5;
    const tea = r.amount(s, 'paddy') + r.amount(s, 'bamboo');
    if (vine < 0.5 && farm < 0.5 && tea < 0.5) return;
    const fc = c.land.field(cx, cz);
    // Which crop this plot grows (fixed per plot).
    const h = fc.kind % 11;
    let cell = -1;
    let along = 2.6;
    let across = 3.2;
    if (vine >= 0.5 && h < 8) (cell = h < 6 ? FLORA.vine : FLORA.lavender), (along = h < 6 ? 3.1 : 1.5), (across = h < 6 ? 2.8 : 2.6);
    else if (tea >= 0.5 && h < 4) (cell = FLORA.tea), (along = 1.7), (across = 2.4);
    else if (farm >= 0.5 && (h === 6 || h === 9)) (cell = FLORA.apple), (along = 7), (across = 7);
    else if (farm >= 0.5 && h === 3) (cell = FLORA.sunflower), (along = 1.9), (across = 2.2);
    if (cell < 0) return;
    // Row direction from the plot's furrows.
    const du = c.land.field(cx + 1, cz).u - fc.u;
    const dv = c.land.field(cx, cz + 1).u - fc.u;
    const ang = Math.atan2(dv, du) + Math.PI / 2;
    const ax = Math.cos(ang), az = Math.sin(ang);
    const rng = new RNG(hash3(seed, t.x0, t.z0 + 9));
    const half = t.size * 0.75;
    for (let a = -half; a <= half; a += across)
      for (let b = -half; b <= half; b += along) {
        const x = cx + ax * b - az * a + rng.range(-0.15, 0.15);
        const z = cz + az * b + ax * a + rng.range(-0.15, 0.15);
        if (x < t.x0 || x >= t.x0 + t.size || z < t.z0 || z >= t.z0 + t.size) continue;
        if (c.land.field(x, z).kind !== fc.kind) continue;
        const n = near(x, z);
        if (n.dist < 12 || n.dist > SPLIT + 60) continue;
        const y = ground(x, z);
        if (y < WATER + 0.5 || steep(x, z) || flooded(x, z)) continue;
        out.push({ x, y, z, h: size(cell, rng), cell, r: rng.next() * 0.3 + 0.35 });
      }
  };

  // ---- Far tiles: woods and copses out to the horizon, and the roadside beyond the near tiles ----
  const soilAt = new SoilAt(r);
  c.land.decorateFar(function* (t: TileCtx) {
    let t0 = performance.now();
    const rng = t.rng;
    const list: Plant[] = [];
    // (Exact road distances only right by the road: the verge and the line poles need them.)
    const near = nearSampler(r, t.x0, t.z0, t.size, 16, 14);
    // Stand the trees on the ground as drawn (the far mesh is coarse: the true height can be metres off),
    // and judge the slope by its normals (from the true heights).
    const drawn = meshHeights(t);
    const upN = meshValue(t, 'normal', 1);
    const ground = drawn ?? ((x: number, z: number) => r.ground(x, z));
    /** Slope (rise over run) at (x, z). */
    const slopeAt = upN
      ? (x: number, z: number) => {
          const ny = Math.max(0.2, upN(x, z));
          return Math.sqrt(Math.max(0, 1 - ny * ny)) / ny;
        }
      : (x: number, z: number) => Math.max(Math.abs(r.ground(x + 4, z) - r.ground(x - 4, z)), Math.abs(r.ground(x, z + 4) - r.ground(x, z - 4))) / 8;
    // Landscapes along the road, by 8 m of road (the same lookups as the near tiles).
    const along = alongRoad();
    // Woods and copses beyond SPLIT (sparse: far crowns swell into a canopy).
    const G = 14;
    for (let gx = 0; gx < t.size; gx += G)
      for (let gz = 0; gz < t.size; gz += G) {
        const x = t.x0 + gx + rng.next() * G;
        const z = t.z0 + gz + rng.next() * G;
        const n = near(x, z);
        if (n.dist < SPLIT) continue;
        const f = n.dist < Infinity ? along(Math.max(0, n.s)).fa : MEADOW;
        const p = Math.min(0.85, (f.treeP * 196 * 0.7 + 0.01) * grove(x, z, f) * (f.groves > 0.5 ? 1.4 : 1));
        if (rng.next() > p) continue;
        const y = ground(x, z);
        if (y < WATER + 0.6) continue;
        // No trees stuck on cliffs and rock faces; fewer on steep slopes.
        const sl = slopeAt(x, z);
        if (sl > 0.85 || (sl > 0.5 && rng.next() < (sl - 0.5) / 0.35)) continue;
        const cell = pickW(rng, f.trees);
        list.push({ x, y, z, h: size(cell, rng, 1.15), cell, r: rng.next() });
      }
    // The roadside: the very plants the near tiles plant there (the tall ones), shown only beyond the near
    // tiles' reach (floraU.uRing), so the trees, orchards and hedgerows by the road ahead are there from
    // afar instead of appearing when the near tiles are built, and nothing changes where they hand over.
    const S = NEAR_TILE;
    const fl: BiomeAt = new Map();
    for (let x0 = t.x0; x0 < t.x0 + t.size; x0 += S)
      for (let z0 = t.z0; z0 < t.z0 + t.size; z0 += S) {
        if (!(r.near(x0 + S / 2, z0 + S / 2).dist < SPLIT + 60 + S * 0.71)) continue;
        cost.far += performance.now() - t0;
        yield;
        t0 = performance.now();
        const side: Plant[] = [];
        const soil = soilAt.at(x0, z0);
        plantSquare({ x0, z0, size: S }, new RNG(c.land.tileSeed(x0 / S, z0 / S)), nearSampler(r, x0, z0, S, 16, 10), soil, fl, { plants: side, least: TALL });
        for (const p of side) {
          if (p.h < TALL) continue;
          const y = ground(p.x, p.z);
          p.lift = p.y - y;
          p.y = y;
          p.ring = 2;
          list.push(p);
        }
      }
    billboards(t.group, list, t);
    cost.far += performance.now() - t0;
    cost.farTiles++;
  });

  // ---- The tree line the hand can follow in a forest: trees at treeD, their tops on route.treeY ----
  c.strips.decorate(timed('strip', (sc2: StripCtx) => {
    const list: Plant[] = [];
    // (Its own random numbers: the strip far ahead and the detailed one that takes its place plant the same trees.)
    const rng = new RNG(hash3(seed, Math.round(sc2.s0), 24));
    for (let s = sc2.s0; s < sc2.s1; s += rng.range(4.5, 7)) {
      const wd = r.woods(s);
      if (wd.amount <= 0.6 || r.crossingAt(s, 40)) continue;
      if (!clearOfLines(s, r.treeD)) continue;
      const d = r.treeD + rng.range(-0.8, 0.8);
      const p = r.worldOf(s, d);
      if (!plans.clear(s, d, p.x, p.z)) continue;
      const y = r.groundAt(s, d);
      const f = F[wd.biome];
      const cell = pickW(rng, f.trees);
      // Size the tree so its crown's top (measured from the painting) is on the guide.
      const h = clamp((r.treeY(s) - y) / topOf(cell), 6, 30);
      list.push({ x: p.x, y, z: p.z, h, cell, r: rng.next() });
    }
    if (!sc2.far) {
      to3d(sc2.group, list);
      blots(sc2.group, list);
    }
    billboards(sc2.group, list);
  }));

  const poi = pointsOfInterest(c);
  const sightsMod = sights(c, hedgesNear);
  const leaves = fallingLeaves(c, () => {
    const all: Crown[] = [];
    for (const [k, e2] of crowns) {
      if (frame - e2.seen > 3) crowns.delete(k);
      else all.push(...e2.crowns);
    }
    return all;
  });

  const windAng = (hash3(seed, 9, 99) % 6283) / 1000;
  let rockS = 0;
  const sunDir = new THREE.Vector3();
  const camRight = new THREE.Vector3();
  let sun: THREE.DirectionalLight | null = null;
  let amb: THREE.AmbientLight | null = null;
  c.scene.traverse((o) => {
    if ((o as THREE.DirectionalLight).isDirectionalLight && !sun) sun = o as THREE.DirectionalLight;
    if ((o as THREE.AmbientLight).isAmbientLight && !amb) amb = o as THREE.AmbientLight;
  });

  return {
    tracks: (car) => sightsMod.tracks(car),
    reseat: () => sightsMod.reseat(),
    // The trains' and tunnels' own materials, compiled under the title card (warm.ts).
    warm: () => {
      // The rocks and litter of every region, grown now (their programs compile with the rest).
      const t0 = performance.now();
      pool.prewarm([...EXTRAS]);
      cost.prewarm = performance.now() - t0;
      const roots = [...warmTrainKit(), ...warmTunnelKit()];
      return { roots, done: () => roots.forEach((r) => r.removeFromParent()) };
    },
    update(dt, t, car) {
      frame++;
      const U = floraU;
      U.uTime.value = t;
      U.uSeason.value = ((env.season % 4) + 4) % 4;
      U.uSnow.value = env.snowCover;
      U.uWind.value = env.wind;
      U.uOrigin.value.set(car.x % 4096, car.z % 4096);
      // Light for billboards: the sky's fill plus most of the sun (keys are in Lambert units, so divide by pi).
      const L = U.uLight.value;
      const sl = sun as THREE.DirectionalLight | null;
      const al = amb as THREE.AmbientLight | null;
      if (sl && al) {
        sunDir.copy(sl.position).sub(sl.target.position).normalize();
        // For light through the leaves: the sun in view space, and its colour (fading as it sets).
        U.uSunV.value.copy(sunDir).transformDirection(floraCamera().matrixWorldInverse);
        U.uSunC.value.copy(sl.color).multiplyScalar(sl.intensity * smoothstep(-0.02, 0.12, sunDir.y));
        const k = Math.max(sunDir.y, 0.35) * 0.85;
        L.setRGB((al.color.r + sl.color.r * k) / Math.PI, (al.color.g + sl.color.g * k) / Math.PI, (al.color.b + sl.color.b * k) / Math.PI);
        // (Sprites keep their painted light from the upper left: mirroring them all when the sun
        // crosses the view would pop every one at once.)
        U.uFlip.value = 0;
        void camRight;
      } else L.setRGB(1 - car.night * 0.82, 0.96 - car.night * 0.8, 0.9 - car.night * 0.7);
      // The gusts roll on at the wind's speed; their direction is the drive's own (plane waves can't turn).
      U.uWindPhase.value = (U.uWindPhase.value + dt * (0.9 + env.wind * 1.5)) % 6283.1853;
      U.uWindDir.value.set(Math.cos(windAng), Math.sin(windAng));
      // The rocks weather as the country does (rocks.ts climateOf), eased over the landscapes' blend.
      {
        const gl = geology(Math.max(0, car.s));
        const ca = climateOf(gl.regA, gl.biA);
        const cb = climateOf(gl.regB, gl.biB);
        const k = Math.min(1, dt * 0.5);
        U.uRockMoss.value += (ca[0] + (cb[0] - ca[0]) * gl.w - U.uRockMoss.value) * k;
        U.uRockLichen.value += (ca[1] + (cb[1] - ca[1]) * gl.w - U.uRockLichen.value) * k;
        U.uRockVarnish.value += (ca[2] + (cb[2] - ca[2]) * gl.w - U.uRockVarnish.value) * k;
        // (At the start, and after a jump to the next landscape: no easing.)
        if (frame < 3 || Math.abs(car.s - rockS) > 150) (U.uRockMoss.value = ca[0] + (cb[0] - ca[0]) * gl.w), (U.uRockLichen.value = ca[1] + (cb[1] - ca[1]) * gl.w), (U.uRockVarnish.value = ca[2] + (cb[2] - ca[2]) * gl.w);
        rockS = car.s;
      }
      groundU.uTime.value = t;
      groundU.uSeason.value = U.uSeason.value;
      groundU.uSnow.value = env.snowCover;
      groundU.uWet.value = env.wet;
      updateWater(c, car, t, sl, al);
      poi.update(dt, t, car);
      sightsMod.update(dt, t, car);
      leaves.update(dt, t, car);
      pool.update(car, floraCamera(), dt);
    },
  };
}
