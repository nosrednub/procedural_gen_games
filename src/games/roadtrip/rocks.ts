// Rock, by where you are: the geology of each part of the world.
//
// The canyons and the desert of the American West are red sandstone in ledges and
// hoodoos, cross-bedded and streaked with desert varnish; New England and Scandinavia
// are grey granite, rounded and split, spotted with lichen; the Pacific Northwest is
// dark basalt in columns; the Alps, the Mediterranean, the Midwest and southern China
// stand on pale limestone in stacked, pitted slabs; the Tibetan plateau on slate in
// thin tilted plates. Moss grows on the rocks in wet country, lichen in clean cool air,
// varnish darkens them in the desert (a frame value: the climate where the car is).
//
// Each rock type is a handful of meshes grown once (tree-geo's prototypes, three of
// each, drawn instanced by tree-pool), all sharing one shader (tree-mat's ROCK) with
// its own colour, bedding and pitting. The cliffs and road cuts take the same rock
// (land.ts aGeo, ground-shade.ts).
import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Biome, Route } from './route';

export type Geo = 'granite' | 'sandstone' | 'basalt' | 'limestone' | 'slate';
/** The rock species (flora names) of each geology; hoodoos are sandstone too. */
export const ROCK_NAMES = ['sandstone', 'hoodoo', 'granite', 'basalt', 'limestone', 'slate'] as const;
export type RockName = (typeof ROCK_NAMES)[number];

// ---- Where each rock is ----------------------------------------------------------------------

/** Each region's rock, with exceptions by landscape. Unknown regions: by landscape alone. */
const REGION_GEO: Record<string, { all: Geo } & Partial<Record<Biome, Geo>>> = {
  'American West': { all: 'granite', prairie: 'sandstone', desert: 'sandstone', canyon: 'sandstone' },
  Southwest: { all: 'sandstone', mountain: 'basalt', pine: 'basalt' },
  Midwest: { all: 'limestone', wetland: 'granite', lake: 'granite' },
  'New England': { all: 'granite' },
  'Pacific Northwest': { all: 'basalt' },
  Alps: { all: 'limestone' },
  Mediterranean: { all: 'limestone' },
  'Wine country': { all: 'limestone', forest: 'slate' },
  Scandinavia: { all: 'granite' },
  'Southern China': { all: 'limestone' },
  'Tibetan plateau': { all: 'slate', desert: 'sandstone', paddy: 'limestone', bamboo: 'limestone' },
};

/** The rock of a landscape in a region. */
export function geoOf(region: string, biome: Biome): Geo {
  const r = REGION_GEO[region];
  if (r) return r[biome] ?? r.all;
  return biome === 'canyon' || biome === 'desert' ? 'sandstone' : 'granite';
}

/**
 * Index of a geology in the ground's aGeo weights (granite is what's left). The ground stores
 * the sandstone slot as 1 - weight, so a mesh without aGeo (WebGL's default 0, 0, 0, 1) is granite.
 */
export const GEO_SLOT: Record<Geo, number> = { basalt: 0, limestone: 1, slate: 2, sandstone: 3, granite: -1 };

/** Is stone walling field edges (dry-stone walls) the custom here? */
export function walledFields(region: string, biome: Biome): boolean {
  if (!(biome === 'pasture' || biome === 'meadow' || biome === 'farm' || biome === 'vineyard')) return false;
  return region === 'New England' || region === 'Scandinavia' || region === 'Alps' || region === 'Mediterranean' || region === 'Wine country';
}

/** The weathering of rocks in a landscape and region: moss, lichen, desert varnish (0..1 each). */
export function climateOf(region: string, biome: Biome): [number, number, number] {
  const MOSS: Partial<Record<Biome, number>> = { forest: 0.65, pine: 0.7, birch: 0.55, wetland: 0.6, bamboo: 0.75, lake: 0.45, paddy: 0.45, pasture: 0.35, meadow: 0.3, mountain: 0.2, coast: 0.3, farm: 0.15, prairie: 0.05, vineyard: 0.08 };
  const LICHEN: Partial<Record<Biome, number>> = { mountain: 0.65, coast: 0.6, lake: 0.5, birch: 0.55, pine: 0.45, pasture: 0.5, meadow: 0.45, forest: 0.4, desert: 0.15, canyon: 0.1 };
  const VARNISH: Partial<Record<Biome, number>> = { desert: 0.8, canyon: 1, prairie: 0.2, mountain: 0.15 };
  let moss = MOSS[biome] ?? 0.2;
  let lichen = LICHEN[biome] ?? 0.3;
  let varnish = VARNISH[biome] ?? 0;
  if (region === 'Pacific Northwest') moss = Math.min(1, moss + 0.35);
  if (region === 'New England' || region === 'Scandinavia') lichen = Math.min(1, lichen + 0.3);
  if (region === 'Southwest' || region === 'American West') varnish = Math.min(1, varnish + 0.2);
  if (region === 'Southern China') moss = Math.min(1, moss + 0.2);
  if (region === 'Tibetan plateau') (moss *= 0.3), (lichen = Math.min(1, lichen + 0.25));
  if (region === 'Mediterranean') moss *= 0.4;
  return [moss, lichen, varnish];
}

/**
 * Rock along the road, looked up by 8 m of road: the geology of this stretch and of
 * the next one (where two landscapes meet), and how much of the next.
 */
export function geologyAlong(r: Route): (s: number) => { a: Geo; b: Geo; w: number; regA: string; regB: string; biA: Biome; biB: Biome } {
  const cache = new Map<number, { a: Geo; b: Geo; w: number; regA: string; regB: string; biA: Biome; biB: Biome }>();
  return (s: number) => {
    const k = Math.floor(s / 8);
    let e = cache.get(k);
    if (!e) {
      const sm = k * 8 + 4;
      const st = r.stretchAt(sm);
      const nx = r.stretches[st.i + 1];
      const ab = r.biomeAt(sm);
      const regB = nx?.region ?? st.region;
      e = { a: geoOf(st.region, ab.a), b: geoOf(regB, ab.b), w: ab.w, regA: st.region, regB, biA: ab.a, biB: ab.b };
      if (cache.size > 4096) cache.clear();
      cache.set(k, e);
    }
    return e;
  };
}

// ---- The look of each rock (tree-mat's ROCK shader) --------------------------------------------

export interface RockLook {
  /** Base colour (sRGB hex). */
  col: string;
  /** A second colour some beds take (sandstone's cream, limestone's grey), and how often (0..1). */
  alt: string;
  altK: number;
  /** Bedding: strength, beds per metre, and their dip (rise per metre along x and z). */
  band: [number, number, number, number];
  /** Pitting: depth, and pits per metre. */
  pit: [number, number];
  /** How much of the scan's own detail shows (0..1). */
  grain: number;
}

export const ROCK_LOOK: Record<string, RockLook> = {
  sandstone: { col: '#bc6640', alt: '#d6a678', altK: 0.2, band: [0.2, 3.4, 0.3, -0.12], pit: [0.15, 3], grain: 0.9 },
  hoodoo: { col: '#c4704a', alt: '#dcb48a', altK: 0.3, band: [0.25, 2.6, 0.02, 0.01], pit: [0.12, 3], grain: 0.9 },
  granite: { col: '#bab4ac', alt: '#c4b6a8', altK: 0.25, band: [0.04, 0.6, 0, 0], pit: [0.22, 24], grain: 1 },
  basalt: { col: '#5c5b60', alt: '#4a4a4e', altK: 0.3, band: [0.05, 1.5, 0, 0], pit: [0.15, 9], grain: 0.7 },
  limestone: { col: '#d6cdb6', alt: '#bdb7a8', altK: 0.4, band: [0.16, 3.2, 0.02, 0.03], pit: [0.42, 4.5], grain: 0.7 },
  slate: { col: '#626a74', alt: '#545a62', altK: 0.5, band: [0.28, 9, 0.6, 0.25], pit: [0.05, 5], grain: 0.6 },
  // The stone lanterns by the paddies and bamboo: worked granite.
  lantern: { col: '#a6a29a', alt: '#98948c', altK: 0.2, band: [0.02, 0.5, 0, 0], pit: [0.1, 7], grain: 0.8 },
};

// ---- Growing the stones ------------------------------------------------------------------------

type Rand = () => number;
const range = (rnd: Rand, a: number, b: number) => a + (b - a) * rnd();

/** Smooth value noise in 3D (cheap; for shaping stones). */
function vnoise(x: number, y: number, z: number, seed: number): number {
  const h = (i: number, j: number, k: number) => {
    let n = (i * 374761393 + j * 668265263 + k * 1274126177 + seed * 974711) | 0;
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  };
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const f = (t: number) => t * t * (3 - 2 * t);
  const u = f(x - xi), v = f(y - yi), w = f(z - zi);
  const l = (a: number, b: number, t: number) => a + (b - a) * t;
  return l(
    l(l(h(xi, yi, zi), h(xi + 1, yi, zi), u), l(h(xi, yi + 1, zi), h(xi + 1, yi + 1, zi), u), v),
    l(l(h(xi, yi, zi + 1), h(xi + 1, yi, zi + 1), u), l(h(xi, yi + 1, zi + 1), h(xi + 1, yi + 1, zi + 1), u), v),
    w,
  );
}
function fbm(x: number, y: number, z: number, seed: number, oct = 3): number {
  let v = 0, a = 0.5, f = 1;
  for (let o = 0; o < oct; o++) (v += a * (vnoise(x * f, y * f, z * f, seed + o * 17) - 0.5)), (a *= 0.5), (f *= 2.07);
  return v;
}

/** A part: an indexed (smooth) or a faceted geometry with position and normal. */
interface Part {
  g: THREE.BufferGeometry;
  faceted: boolean;
}

/** A sphere-ish lump, welded so it shades smooth; `shape` moves each vertex (unit sphere point in, point out). */
function lump(detail: number, shape: (p: THREE.Vector3) => void): Part {
  let g: THREE.BufferGeometry = new THREE.IcosahedronGeometry(1, detail);
  g.deleteAttribute('normal');
  g.deleteAttribute('uv');
  g = mergeVertices(g);
  const pa = g.attributes.position as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  for (let i = 0; i < pa.count; i++) {
    v.fromBufferAttribute(pa, i);
    shape(v);
    pa.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return { g, faceted: false };
}

/** A faceted solid (columns, plates, worked stone): flat normals, from any geometry. */
function facets(src: THREE.BufferGeometry, shape?: (p: THREE.Vector3) => void): Part {
  const g = src.index ? src.toNonIndexed() : src;
  g.deleteAttribute('normal');
  g.deleteAttribute('uv');
  if (shape) {
    const pa = g.attributes.position as THREE.BufferAttribute;
    const v = new THREE.Vector3();
    // Move each corner once (corners shared by faces stay together).
    const done = new Map<string, THREE.Vector3>();
    for (let i = 0; i < pa.count; i++) {
      v.fromBufferAttribute(pa, i);
      const k = `${v.x.toFixed(4)},${v.y.toFixed(4)},${v.z.toFixed(4)}`;
      let o = done.get(k);
      if (!o) {
        o = v.clone();
        shape(o);
        done.set(k, o);
      }
      pa.setXYZ(i, o.x, o.y, o.z);
    }
  }
  g.computeVertexNormals();
  return { g, faceted: true };
}

/**
 * Merge the parts into one geometry with position, normal, uv (a box projection in metres,
 * for the rock scan) and aUp (the smooth up-ness the snow follows: faceted parts average
 * their corners' normals; smooth ones use their own).
 */
function finish(parts: Part[]): THREE.BufferGeometry {
  const pos: number[] = [];
  const nrm: number[] = [];
  const up: number[] = [];
  const idx: number[] = [];
  let base = 0;
  for (const { g, faceted } of parts) {
    const pa = g.attributes.position as THREE.BufferAttribute;
    const na = g.attributes.normal as THREE.BufferAttribute;
    let ups: Float32Array;
    if (faceted) {
      const sum = new Map<string, number[]>();
      const key = (i: number) => `${Math.round(pa.getX(i) * 1e3)},${Math.round(pa.getY(i) * 1e3)},${Math.round(pa.getZ(i) * 1e3)}`;
      for (let i = 0; i < pa.count; i++) {
        const k = key(i);
        const s = sum.get(k) ?? [0, 0, 0];
        s[0] += na.getX(i);
        s[1] += na.getY(i);
        s[2] += na.getZ(i);
        sum.set(k, s);
      }
      ups = new Float32Array(pa.count);
      for (let i = 0; i < pa.count; i++) {
        const s = sum.get(key(i))!;
        // Flat tops keep their own (snow sits on a column's top right to its edge).
        const l = Math.hypot(s[0], s[1], s[2]) || 1;
        ups[i] = na.getY(i) > 0.9 ? na.getY(i) : s[1] / l;
      }
    } else {
      ups = new Float32Array(pa.count);
      for (let i = 0; i < pa.count; i++) ups[i] = na.getY(i);
    }
    for (let i = 0; i < pa.count; i++) {
      pos.push(pa.getX(i), pa.getY(i), pa.getZ(i));
      nrm.push(na.getX(i), na.getY(i), na.getZ(i));
      up.push(ups[i]);
    }
    const ix = g.index ? Array.from(g.index.array) : [...Array(pa.count).keys()];
    for (const i of ix) idx.push(i + base);
    base += pa.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  const uv = new Float32Array((pos.length / 3) * 2);
  for (let i = 0; i < pos.length / 3; i++) {
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
    const nx = Math.abs(nrm[i * 3]), nz = Math.abs(nrm[i * 3 + 2]);
    // Side faces get u along the face, v up; tops a plan view.
    // (A stone is grown about a unit high and stood a couple of metres tall: the scan repeats every metre and a half or so.)
    if (Math.abs(nrm[i * 3 + 1]) > 0.8) (uv[i * 2] = x * 1.1), (uv[i * 2 + 1] = z * 1.1);
    else (uv[i * 2] = (nx > nz ? z : x) * 1.1), (uv[i * 2 + 1] = y * 1.1);
  }
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  out.setAttribute('aUp', new THREE.Float32BufferAttribute(up, 1));
  out.setIndex(idx);
  return out;
}

/** Granite: rounded boulders and tors, some split clean through, exfoliating in shells. */
function granite(rnd: Rand, lo: boolean): THREE.BufferGeometry {
  const parts: Part[] = [];
  const seed = Math.floor(rnd() * 1e6);
  const D = lo ? 2 : 3;
  const kind = rnd();
  const stone = (cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, cut?: number, k = 0) =>
    lump(D, (p) => {
      // Rounded, a little boxy (granite weathers along its joints into rounded blocks).
      const b = 1 + fbm(p.x * 1.1, p.y * 1.1, p.z * 1.1, seed + k) * 0.32;
      const sq = 0.82 + 0.18 * Math.max(Math.abs(p.x), Math.abs(p.y), Math.abs(p.z));
      p.multiplyScalar(b * sq);
      // Shells peeling off the top (exfoliation): faint steps.
      if (p.y > 0.25) p.y -= (p.y * 7 - Math.floor(p.y * 7)) * 0.025;
      if (p.y < -0.35) p.y = -0.35 + (p.y + 0.35) * 0.25;
      // A split: the half beyond the joint is cut flat on it.
      if (cut !== undefined && cut * p.x < 0.04) p.x = 0.04 * cut + p.x * 0.05;
      p.set(cx + p.x * sx, cy + (p.y + 0.35) * sy, cz + p.z * sz);
    });
  if (kind < 0.4) {
    // A boulder split in two along a joint, the halves a hand's width apart.
    const w = range(rnd, 0.9, 1.1);
    const gap = range(rnd, 0.05, 0.1);
    parts.push(stone(-gap, 0, 0, w, 0.82, 0.8, -1, 1));
    parts.push(stone(gap, 0, 0, w * range(rnd, 0.85, 1), 0.78, 0.78, 1, 2));
  } else if (kind < 0.7) {
    // A small tor: a block on a block.
    parts.push(stone(0, 0, 0, 1.05, 0.62, 0.85, undefined, 3));
    parts.push(stone(range(rnd, -0.2, 0.2), 0.62 * 0.95, range(rnd, -0.1, 0.1), 0.7, 0.45, 0.6, undefined, 4));
  } else {
    // A rounded boulder with one or two smaller beside it.
    parts.push(stone(0, 0, 0, 1, 0.85, 0.82, undefined, 5));
    const n = 1 + Math.floor(rnd() * 2);
    for (let k = 0; k < n; k++) {
      const a = rnd() * 6.28;
      const s = range(rnd, 0.3, 0.5);
      parts.push(stone(Math.cos(a) * 1.0, 0, Math.sin(a) * 0.8, s, s * 0.8, s, undefined, 6 + k));
    }
  }
  return finish(parts);
}

/** Sandstone: a rounded ledge of beds, each stepped back and undercut, wind-scoured. */
function sandstone(rnd: Rand, lo: boolean): THREE.BufferGeometry {
  const parts: Part[] = [];
  const seed = Math.floor(rnd() * 1e6);
  const beds = 3 + Math.floor(rnd() * 3);
  const W = range(rnd, 1.1, 1.35);
  const Dp = range(rnd, 0.75, 0.95);
  parts.push(
    lump(lo ? 3 : 4, (p) => {
      // A squarish dome (sandstone weathers to rounded blocks and benches).
      const k = Math.pow(Math.abs(p.x) ** 3 + Math.abs(p.y) ** 3 + Math.abs(p.z) ** 3, 1 / 3);
      p.multiplyScalar(1 / Math.max(0.6, k));
      let y = (p.y + 1) * 0.5; // 0..1
      if (y < 0.12) y = 0.12 * (y / 0.12) ** 0.5;
      // Beds: each one's top a little back from the one below, its lip undercut.
      const t = y * beds;
      const f = t - Math.floor(t);
      const step = 1 - 0.1 * Math.floor(t) / beds - 0.09 * Math.min(1, f * 4) * (1 - f);
      // Scoured by wind: big lobes and alcoves, finer pitting, a top worn into domes.
      const erode = 1 + fbm(p.x * 0.9, y * 1.2, p.z * 0.9, seed) * 0.5 + fbm(p.x * 3.2, y * 5, p.z * 3.2, seed + 3) * 0.14;
      const r = step * erode;
      const top = y > 0.7 ? (fbm(p.x * 1.4, 0, p.z * 1.4, seed + 9) * 0.35 - 0.05) * (y - 0.7) * 3 : 0;
      p.set(p.x * W * r, y * (1 + top), p.z * Dp * r);
    }),
  );
  // A block fallen off the ledge.
  if (rnd() < 0.7) {
    const s = range(rnd, 0.22, 0.35);
    const a = rnd() * 6.28;
    parts.push(lump(lo ? 1 : 2, (p) => {
      const k = Math.max(Math.abs(p.x), Math.abs(p.y), Math.abs(p.z));
      p.multiplyScalar(0.6 / k + 0.4);
      p.set(Math.cos(a) * W * 1.05 + p.x * s * 1.3, (p.y + 1) * s * 0.7, Math.sin(a) * Dp * 1.05 + p.z * s);
    }));
  }
  return finish(parts);
}

/**
 * A hoodoo: a column of soft beds, waisted where they wear away, narrowing to a neck under a
 * cap of harder rock: a thick, angular, broken slab overhanging the column (now and then a
 * smaller block left on top of it), not a smooth dome.
 */
function hoodoo(rnd: Rand, lo: boolean): THREE.BufferGeometry {
  const seed = Math.floor(rnd() * 1e6);
  const pts: THREE.Vector2[] = [];
  const N = lo ? 14 : 26;
  const R = range(rnd, 0.16, 0.21);
  const ph = rnd() * 6;
  const capY = range(rnd, 0.74, 0.8);
  for (let i = 0; i <= N; i++) {
    const y = (i / N) * capY;
    // Wider at the foot; soft beds wear into waists, harder ones stand out a little; a neck under the cap.
    const neck = 1 - 0.22 * smoothstepN(capY - 0.14, capY, y);
    let r = R * (1.45 - y * 0.6) * neck * (1 + 0.08 * Math.sin(y * 19 + ph) + 0.03 * Math.sin(y * 47 + ph * 2) + 0.05 * Math.sin(y * 8 + ph * 3));
    if (i === N) r = R * 0.7;
    pts.push(new THREE.Vector2(Math.max(0.001, r), y));
  }
  pts.unshift(new THREE.Vector2(0.001, 0));
  pts.push(new THREE.Vector2(0.001, capY + 0.005));
  let g: THREE.BufferGeometry = new THREE.LatheGeometry(pts, lo ? 8 : 12);
  g.deleteAttribute('normal');
  g.deleteAttribute('uv');
  g = mergeVertices(g);
  const pa = g.attributes.position as THREE.BufferAttribute;
  const lean = range(rnd, -0.05, 0.05);
  for (let i = 0; i < pa.count; i++) {
    const x = pa.getX(i), y = pa.getY(i), z = pa.getZ(i);
    const n = 1 + fbm(x * 5, y * 4, z * 5, seed) * 0.4 + fbm(x * 14, y * 12, z * 14, seed + 4) * 0.12;
    pa.setXYZ(i, x * n + lean * y, y, z * n);
  }
  g.computeVertexNormals();
  const parts: Part[] = [{ g, faceted: false }];
  // The cap rock: a slab with broken, faceted sides, a little tilted, overhanging the neck.
  const slab = (r0: number, h: number, y0: number, x0: number, z0: number, sides: number) => {
    const tx = range(rnd, -0.12, 0.12);
    const tz = range(rnd, -0.12, 0.12);
    const c = new THREE.CylinderGeometry(r0 * 0.92, r0, h, sides, 1);
    c.rotateY(rnd() * Math.PI);
    parts.push(
      facets(c, (p) => {
        const a = Math.atan2(p.z, p.x);
        const k = 1 + 0.16 * Math.sin(a * 3 + ph) + range(rnd, -0.08, 0.08);
        const top = p.y > 0;
        // (The top edge chipped back here and there; the underside a little ragged.)
        const yy = p.y + (top ? -range(rnd, 0, 0.35) * h * 0.5 : range(rnd, -0.15, 0.1) * h);
        p.set(x0 + p.x * k + lean * (y0 + h / 2), y0 + h / 2 + yy + p.x * tx + p.z * tz, z0 + p.z * k * range(rnd, 0.85, 1.1));
      }),
    );
  };
  const capH = range(rnd, 0.13, 0.19);
  slab(R * range(rnd, 1.45, 1.75), capH, capY - 0.01, range(rnd, -0.03, 0.03), range(rnd, -0.03, 0.03), lo ? 6 : 7);
  if (!lo && rnd() < 0.45) slab(R * range(rnd, 0.7, 0.95), capH * range(rnd, 0.5, 0.8), capY - 0.01 + capH * 0.85, range(rnd, -0.06, 0.06), range(rnd, -0.06, 0.06), 6);
  return finish(parts);
}
const smoothstepN = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Basalt: hexagonal columns packed together, their tops broken at different heights, talus at the foot. */
function basalt(rnd: Rand, lo: boolean): THREE.BufferGeometry {
  const parts: Part[] = [];
  const r = 0.16;
  const dx = r * Math.sqrt(3);
  const cells: [number, number][] = [];
  for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) cells.push([i * dx + (j & 1 ? dx / 2 : 0), j * r * 1.5]);
  const keep = cells.filter(([x, z]) => Math.hypot(x, z * 1.2) < range(rnd, 0.42, 0.62));
  for (const [x, z] of keep) {
    const c = 1 - Math.hypot(x, z) / 0.7;
    const h = Math.max(0.2, (0.35 + c * 0.7) * range(rnd, 0.55, 1.1));
    const tx = range(rnd, -0.25, 0.25), tz = range(rnd, -0.25, 0.25);
    const g = new THREE.CylinderGeometry(r * 0.9, r * 0.96, h, 6, 1, false);
    g.rotateY(Math.PI / 6);
    parts.push(facets(g, (p) => {
      // A broken top, tilted; a little out of true.
      if (p.y > 0) p.y += p.x * tx + p.z * tz;
      p.set(p.x + x, p.y + h / 2, p.z + z);
    }));
  }
  // Talus: angular blocks fallen at the foot.
  const n = lo ? 2 : 3 + Math.floor(rnd() * 3);
  for (let k = 0; k < n; k++) {
    const a = rnd() * 6.28;
    const d = range(rnd, 0.55, 0.8);
    const s = range(rnd, 0.1, 0.18);
    const g = new THREE.DodecahedronGeometry(1, 0);
    const sx = range(rnd, 0.7, 1.3), sy = range(rnd, 0.5, 0.9);
    parts.push(facets(g, (p) => p.set(Math.cos(a) * d + p.x * s * sx, s * sy * 0.8 + p.y * s * sy, Math.sin(a) * d + p.z * s)));
  }
  return finish(parts);
}

/** Limestone: slabs stacked and stepped, their edges rounded off, pitted by rain (karst). */
function limestone(rnd: Rand, lo: boolean): THREE.BufferGeometry {
  const parts: Part[] = [];
  const seed = Math.floor(rnd() * 1e6);
  const n = 2 + Math.floor(rnd() * 3);
  let y0 = 0;
  let w = range(rnd, 1.1, 1.3);
  let d = range(rnd, 0.75, 0.95);
  for (let k = 0; k < n; k++) {
    const t = range(rnd, 0.22, 0.34);
    const ox = range(rnd, -0.25, 0.25) * k, oz = range(rnd, -0.15, 0.15) * k;
    const yb = y0;
    parts.push(
      lump(lo ? 2 : 3, (p) => {
        // A rounded slab (a squashed superellipsoid).
        const q = Math.pow(Math.abs(p.x) ** 6 + Math.abs(p.y) ** 6 + Math.abs(p.z) ** 6, 1 / 6);
        p.multiplyScalar(1 / Math.max(0.5, q));
        // Solution pits and runnels on the top and the sides.
        const pit = Math.max(0, vnoise(p.x * 4.5, p.y * 4.5, p.z * 4.5, seed + k) - 0.62) * 0.5;
        const e = 1 + fbm(p.x * 1.3, p.y, p.z * 1.3, seed + k * 3) * 0.18 - pit;
        p.set(ox + p.x * w * e, yb + (p.y + 1) * 0.5 * t * (1 + (e - 1) * 0.5), oz + p.z * d * e);
      }),
    );
    y0 += t * 0.92;
    w *= range(rnd, 0.68, 0.86);
    d *= range(rnd, 0.72, 0.9);
  }
  return finish(parts);
}

/** Slate: thin plates split along the cleavage, leaning together, their edges ragged. */
function slate(rnd: Rand, lo: boolean): THREE.BufferGeometry {
  const parts: Part[] = [];
  const seed = Math.floor(rnd() * 1e6);
  const n = lo ? 4 : 5 + Math.floor(rnd() * 4);
  const dip = range(rnd, 0.45, 0.8);
  for (let k = 0; k < n; k++) {
    const L = range(rnd, 0.7, 1.15) * (1 - Math.abs(k - n / 2) / n * 0.6);
    const W = range(rnd, 0.45, 0.7);
    const T = range(rnd, 0.05, 0.09);
    const g = new THREE.BoxGeometry(W, L, T, 3, 4, 1);
    const off = (k - n / 2) * 0.11;
    const lean = dip + range(rnd, -0.08, 0.08);
    const yaw = range(rnd, -0.12, 0.12);
    const cl = Math.cos(lean), sl = Math.sin(lean);
    parts.push(facets(g, (p) => {
      // Ragged edges and a broken top.
      const top = p.y > 0 ? fbm(p.x * 4, k, 0, seed) * 0.4 : 0;
      p.y += top;
      p.x *= 1 + fbm(0, p.y * 3, k, seed + 5) * 0.3;
      // Stand it up on its foot, leaning along z.
      const y = p.y + L / 2;
      const z = p.z;
      let X = p.x, Y = y * cl - z * sl, Z = y * sl + z * cl;
      const cx = Math.cos(yaw), sx = Math.sin(yaw);
      [X, Z] = [X * cx - Z * sx, X * sx + Z * cx];
      p.set(X, Math.max(-0.05, Y), Z - L * sl * 0.5 + off);
    }));
  }
  return finish(parts);
}

/** A stone lantern (tōrō): a footing, a post, the light box, a wide roof, a jewel on top. */
function lantern(rnd: Rand, lo: boolean): THREE.BufferGeometry {
  const parts: Part[] = [];
  const S = lo ? 4 : 6;
  const add = (g: THREE.BufferGeometry, y: number) => parts.push(facets(g, (p) => p.set(p.x, p.y + y, p.z)));
  const hex = rnd() < 0.5;
  const sides = hex ? 6 : 4;
  add(new THREE.CylinderGeometry(0.34, 0.4, 0.14, sides, 1).rotateY(Math.PI / sides), 0.07);
  add(new THREE.CylinderGeometry(0.13, 0.16, 0.7, S + 2, 1), 0.14 + 0.35);
  add(new THREE.CylinderGeometry(0.26, 0.2, 0.08, sides, 1).rotateY(Math.PI / sides), 0.88);
  add(new THREE.BoxGeometry(0.34, 0.3, 0.34), 1.07);
  add(new THREE.CylinderGeometry(0.06, 0.48, 0.24, sides, 1).rotateY(Math.PI / sides), 1.34);
  parts.push(lump(1, (p) => p.set(p.x * 0.08, 1.5 + p.y * 0.1, p.z * 0.08)));
  return finish(parts);
}

const GROW: Record<string, (rnd: Rand, lo: boolean) => THREE.BufferGeometry> = { granite, sandstone, hoodoo, basalt, limestone, slate, lantern };

/** A rock prototype (and its far version): near detail and a coarser one. */
export function growRock(name: string, rnd: Rand): { hi: THREE.BufferGeometry; lo: THREE.BufferGeometry } {
  const f = GROW[name] ?? granite;
  // The far one is grown from the same numbers, so it is the same stone.
  const state: number[] = [];
  const rec: Rand = () => {
    const v = rnd();
    state.push(v);
    return v;
  };
  const hi = f(rec, false);
  let i = 0;
  const lo = f(() => (i < state.length ? state[i++] : rnd()), true);
  return { hi, lo };
}
