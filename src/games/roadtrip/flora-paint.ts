// Painted plants for the drive: every tree, bush and tuft is painted here, pixel
// by pixel, into atlases (one cell per species, one row per season).
//
// Trees are built from little spheres in a depth buffer: limbs and twigs are
// cylinders, the crown is clumps made of many small leaf clusters, so branches
// pass in front of some leaves and behind others. Each pixel is then lit from
// the upper left, dithered into a colour ramp (shadows lean blue, lights lean
// warm) and given a dark edge on its shadow side, like a pixel painting.
//
// A pixel's alpha says whether snow can sit on it: 255 is an ordinary pixel,
// SNOWY (still opaque to the cut-out) faces up, and the shader whitens those
// with env.snowCover.
import { RNG } from '../../engine/rng';

/** Design space of a cell (every painter draws in 0..128); the cell is painted K times finer. */
const DESIGN = 128;
const K = 2;
export const CELL = DESIGN * K;
/** Species columns in the flora atlas (two bands of 16 below each other, 4 season rows each). */
export const FCOLS = 16;
export const SNOWY = 190;

type RGB = [number, number, number];

// ---- Colour ramps ---------------------------------------------------------------------

function hexRGB(h: string): RGB {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function rgb2hsl([r, g, b]: RGB): RGB {
  r /= 255;
  g /= 255;
  b /= 255;
  const mx = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  const l = (mx + mn) / 2;
  if (mx === mn) return [0, 0, l];
  const d = mx - mn;
  const s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
  let h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}
function hsl2rgb([h, s, l]: RGB): RGB {
  h = (((h % 360) + 360) % 360) / 360;
  const f = (p: number, q: number, t: number) => {
    t = (t + 1) % 1;
    return t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p;
  };
  if (s === 0) return [l * 255, l * 255, l * 255];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return [f(p, q, h + 1 / 3) * 255, f(p, q, h) * 255, f(p, q, h - 1 / 3) * 255];
}
/** Hue moved a fraction of the way toward a target hue, the short way round. */
function hueToward(h: number, to: number, k: number): number {
  let d = ((to - h + 540) % 360) - 180;
  return h + d * k;
}
/**
 * A ramp of n tones around a base colour: darker tones lean toward blue-violet
 * and lose a little saturation; lighter ones lean warm (yellow) like sunlight.
 */
export function ramp(hex: string, n = 6, spread = 1): RGB[] {
  const [h, s, l] = rgb2hsl(hexRGB(hex));
  const out: RGB[] = [];
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1) - 0.5; // -0.5 .. 0.5
    const hh = t < 0 ? hueToward(h, 235, -t * 0.42 * spread) : hueToward(h, 52, t * 0.36 * spread);
    const ll = Math.min(0.94, Math.max(0.04, l + t * 0.62 * spread * (t < 0 ? 0.9 : 1)));
    const ss = Math.min(1, Math.max(0, s * (t < 0 ? 1 - t * 0.2 : 1 - t * 0.35)));
    out.push(hsl2rgb([hh, ss, ll]));
  }
  return out;
}

// ---- A cell being painted: a small depth-buffered canvas --------------------------------

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => v / 16 - 0.47);
const hash = (x: number, y: number, k = 0) => {
  let h = (x * 374761393 + y * 668265263 + k * 2246822519) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

/** A colour part-way along a ramp (0 darkest .. 1 lightest), interpolated. */
function rampAt(R: RGB[], t: number): RGB {
  const f = Math.max(0, Math.min(0.9999, t)) * (R.length - 1);
  const i = Math.floor(f);
  const u = f - i;
  const a = R[i];
  const b = R[Math.min(R.length - 1, i + 1)];
  return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u];
}

/** Material ids for the shading pass. */
const BARK = 1;
const LEAF = 2;
const PAINT = 3; // pre-coloured pixels (flowers, fruit, marks): colour stored directly
/** The normal atlas's alpha on bark and rock (no light through them); 255 on leaves. */
export const NRM_BARK = 176;

class Buf {
  readonly n: number;
  readonly H: Float32Array;
  readonly NX: Float32Array;
  readonly NY: Float32Array;
  readonly NZ: Float32Array;
  readonly M: Uint8Array;
  /** Which ramp (index into the ramps passed to shade). */
  readonly R: Uint8Array;
  /** Ambient occlusion 0..1 (1 = open). */
  readonly O: Float32Array;
  readonly C: Uint8ClampedArray; // direct colours for PAINT
  constructor(readonly w: number, readonly h: number) {
    this.n = w * h;
    this.H = new Float32Array(this.n).fill(-1e9);
    this.NX = new Float32Array(this.n);
    this.NY = new Float32Array(this.n);
    this.NZ = new Float32Array(this.n);
    this.M = new Uint8Array(this.n);
    this.R = new Uint8Array(this.n);
    this.O = new Float32Array(this.n);
    this.C = new Uint8ClampedArray(this.n * 3);
  }
  put(i: number, z: number, nx: number, ny: number, nz: number, m: number, r: number, o: number): void {
    if (z <= this.H[i]) return;
    this.H[i] = z;
    this.NX[i] = nx;
    this.NY[i] = ny;
    this.NZ[i] = nz;
    this.M[i] = m;
    this.R[i] = r;
    this.O[i] = o;
  }

  /** A sphere (squashed by sy) of radius r at (x, y), front at depth z. Edge roughened by `rough`. Design units. */
  ball(x: number, y: number, r: number, z: number, m: number, ramp: number, occ: number, opt: { sy?: number; rough?: number; bn?: [number, number, number]; seed?: number } = {}): void {
    x *= K;
    y *= K;
    r *= K;
    z *= K;
    const sy = opt.sy ?? 1;
    const rough = opt.rough ?? 0;
    const x0 = Math.max(0, Math.floor(x - r - 1));
    const x1 = Math.min(this.w - 1, Math.ceil(x + r + 1));
    const y0 = Math.max(0, Math.floor(y - r * sy - 1));
    const y1 = Math.min(this.h - 1, Math.ceil(y + r * sy + 1));
    const seed = opt.seed ?? 0;
    for (let py = y0; py <= y1; py++)
      for (let px = x0; px <= x1; px++) {
        const dx = (px + 0.5 - x) / r;
        const dy = (py + 0.5 - y) / (r * sy);
        let q = dx * dx + dy * dy;
        if (rough) q += (hash(px, py, seed) - 0.5) * rough;
        if (q >= 1) continue;
        const dz = Math.sqrt(1 - Math.min(1, dx * dx + dy * dy));
        let nx = dx, ny = dy, nz = dz;
        if (opt.bn) {
          // Blend with the clump's own normal so small leaf clusters shade as part of the whole crown.
          nx = nx * 0.45 + opt.bn[0] * 0.75;
          ny = ny * 0.45 + opt.bn[1] * 0.75;
          nz = nz * 0.45 + opt.bn[2] * 0.75;
          const l = Math.hypot(nx, ny, nz) || 1;
          nx /= l;
          ny /= l;
          nz /= l;
        }
        this.put(py * this.w + px, z + dz * r, nx, ny, nz, m, ramp, occ);
      }
  }

  /** A cylinder from (x0, y0) to (x1, y1), radius w0 tapering to w1, depth z. */
  limb(x0: number, y0: number, x1: number, y1: number, w0: number, w1: number, z: number, m: number, ramp: number, occ = 1): void {
    x0 *= K;
    y0 *= K;
    x1 *= K;
    y1 *= K;
    w0 *= K;
    w1 *= K;
    z *= K;
    const bx0 = Math.max(0, Math.floor(Math.min(x0, x1) - Math.max(w0, w1) - 1));
    const bx1 = Math.min(this.w - 1, Math.ceil(Math.max(x0, x1) + Math.max(w0, w1) + 1));
    const by0 = Math.max(0, Math.floor(Math.min(y0, y1) - Math.max(w0, w1) - 1));
    const by1 = Math.min(this.h - 1, Math.ceil(Math.max(y0, y1) + Math.max(w0, w1) + 1));
    const ex = x1 - x0;
    const ey = y1 - y0;
    const L2 = ex * ex + ey * ey || 1;
    for (let py = by0; py <= by1; py++)
      for (let px = bx0; px <= bx1; px++) {
        const cx = px + 0.5 - x0;
        const cy = py + 0.5 - y0;
        const t = Math.max(0, Math.min(1, (cx * ex + cy * ey) / L2));
        const dx = cx - ex * t;
        const dy = cy - ey * t;
        const w = Math.max(0.6, w0 + (w1 - w0) * t);
        const d = Math.hypot(dx, dy);
        if (d >= w) continue;
        const u = d / w;
        const nz = Math.sqrt(1 - u * u);
        this.put(py * this.w + px, z + nz * w, (dx / (d || 1)) * u, (dy / (d || 1)) * u, nz, m, ramp, occ);
      }
  }

  /** One pre-coloured pixel (or a small square) in front at depth z. */
  dot(x: number, y: number, rgb: RGB, z: number, size = 1): void {
    x *= K;
    y *= K;
    z *= K;
    for (let a = 0; a < size; a++)
      for (let b = 0; b < size; b++) {
        const px = Math.floor(x) + a;
        const py = Math.floor(y) + b;
        if (px < 0 || py < 0 || px >= this.w || py >= this.h) continue;
        const i = py * this.w + px;
        if (z <= this.H[i]) continue;
        this.put(i, z, 0, -0.3, 0.95, PAINT, 0, 1);
        this.C[i * 3] = rgb[0];
        this.C[i * 3 + 1] = rgb[1];
        this.C[i * 3 + 2] = rgb[2];
      }
  }

  /**
   * Light every pixel from the upper left and dither into the ramps. `ramps[r]` is
   * the ramp for ramp id r. Writes RGBA into `out` at (ox, oy) of an image `ow` wide.
   */
  shade(ramps: RGB[][], out: Uint8ClampedArray, ow: number, ox: number, oy: number, opt: { light?: [number, number, number]; contrast?: number; noise?: number; nrm?: Uint8ClampedArray } = {}): void {
    const [lx0, ly0, lz0] = opt.light ?? [-0.55, -0.62, 0.56];
    const ll = Math.hypot(lx0, ly0, lz0);
    const lx = lx0 / ll, ly = ly0 / ll, lz = lz0 / ll;
    const contrast = opt.contrast ?? 1;
    const noise = opt.noise ?? 0.5;
    const W = this.w;
    for (let py = 0; py < this.h; py++)
      for (let px = 0; px < W; px++) {
        const i = py * W + px;
        const m = this.M[i];
        if (!m) continue;
        const o = ((oy + py) * ow + ox + px) * 4;
        let rgb: RGB;
        const nrm = opt.nrm;
        if (nrm) {
          // The relit look: the shader lights each pixel from its painted normal, so write
          // albedo (no light, no dither, no outline) here and the normal and occlusion beside it.
          nrm[o] = Math.round((this.NX[i] * 0.5 + 0.5) * 255);
          nrm[o + 1] = Math.round((-this.NY[i] * 0.5 + 0.5) * 255);
          nrm[o + 2] = Math.round(Math.max(0, Math.min(1, this.O[i])) * 255);
          // Alpha: does light pass through? Leaves, blossom and fruit yes; bark and rock no
          // (kept high, as the canvas stores it premultiplied: a low alpha would crush the normal).
          nrm[o + 3] = m === BARK ? NRM_BARK : 255;
        }
        if (m === PAINT) rgb = [this.C[i * 3], this.C[i * 3 + 1], this.C[i * 3 + 2]];
        else if (nrm) {
          const R = ramps[this.R[i]] ?? ramps[0];
          // Albedo: a little above the ramp's middle, varied per pixel (and per leaf cluster
          // through the occlusion) so the crown reads as many leaves, not one colour.
          const t = 0.56 + (hash(px, py, 7) - 0.5) * noise * 0.32 + (this.O[i] - 0.6) * 0.12;
          rgb = rampAt(R, t);
        } else {
          const R = ramps[this.R[i]] ?? ramps[0];
          const n = R.length;
          const diff = Math.max(0, this.NX[i] * lx + this.NY[i] * ly + this.NZ[i] * lz);
          let v = (0.18 + 0.82 * diff) * (0.55 + 0.45 * this.O[i]);
          v = 0.5 + (v - 0.5) * contrast;
          // Selective outline: a darker pixel where the shape ends on its shadow side.
          const right = px + 1 < W ? this.M[i + 1] : 0;
          const below = py + 1 < this.h ? this.M[i + W] : 0;
          const edge = !right || !below;
          let k = v * (n - 0.01) + BAYER[(py & 3) * 4 + (px & 3)] * 0.9 + (hash(px, py, 7) - 0.5) * noise;
          if (edge && m === LEAF) k -= 1.1;
          rgb = R[Math.max(0, Math.min(n - 1, Math.floor(k)))];
        }
        out[o] = rgb[0];
        out[o + 1] = rgb[1];
        out[o + 2] = rgb[2];
        // Faces turned up can hold snow.
        const above = py > 0 ? this.M[i - W] : 0;
        out[o + 3] = this.NY[i] < -0.32 || !above ? SNOWY : 255;
      }
  }
}

// ---- Trees ------------------------------------------------------------------------------

export type Season = 0 | 1 | 2 | 3;
/** What the leaves look like in each season: ramp hexes (one per clump tone), or null for bare. */
interface Look {
  leaves: (string[] | null)[]; // per season, a few base colours chosen per clump
  blossom?: (string[] | null)[]; // per season: blossom colours over the leaves
  fruit?: (string[] | null)[];
  /** Per season, the fraction of leaf clusters kept (autumn thins). */
  keep?: number[];
  bark: string;
}

const GREEN_SPRING = ['#7fa83a', '#8fb440', '#729c36'];
const GREEN_SUMMER = ['#4d7028', '#567a2c', '#46682a'];
const AUTUMN_OAK = ['#a8642a', '#b8862e', '#8c5a2a'];
const AUTUMN_MAPLE = ['#c8402a', '#d8682a', '#b83428', '#e0942e'];
const AUTUMN_GOLD = ['#d8a82e', '#c8922a', '#e0b844'];
const AUTUMN_ELM = ['#c8a032', '#b48a2e', '#a8782a'];

interface Shape {
  /** Where the crown sits and how it's made. */
  build(b: Buf, rng: RNG, season: Season, look: Look, keep: number): void;
}

/** A recursive branching structure toward target points; returns the twig ends. */
function branches(b: Buf, rng: RNG, x: number, y: number, ang: number, len: number, w: number, depth: number, z: number, spread: number, up: number, out: [number, number][]): void {
  const x1 = x + Math.cos(ang) * len;
  const y1 = y + Math.sin(ang) * len;
  b.limb(x, y, x1, y1, w, Math.max(0.5, w * 0.68), z + rng.range(-2, 2), BARK, 0, 0.8 + depth * 0.05);
  if (depth <= 0 || w < 0.6) {
    out.push([x1, y1]);
    // A fan of fine twigs, which is what a bare tree's outline is made of.
    for (let k = 0; k < 3; k++) {
      const a = ang + rng.range(-0.7, 0.7) + (-Math.PI / 2 - ang) * 0.25;
      const l = len * rng.range(0.5, 0.9);
      b.limb(x1, y1, x1 + Math.cos(a) * l, y1 + Math.sin(a) * l, 0.55, 0.5, z + rng.range(-2, 2), BARK, 0, 1);
    }
    return;
  }
  const kids = depth > 2 ? 2 + (rng.chance(0.4) ? 1 : 0) : 2;
  for (let k = 0; k < kids; k++) {
    const a = ang + (k - (kids - 1) / 2) * spread * rng.range(0.7, 1.3) + (-Math.PI / 2 - ang) * up;
    branches(b, rng, x1, y1, a, len * rng.range(0.62, 0.82), w * 0.7, depth - 1, z + rng.range(-3, 3), spread, up, out);
  }
}

/**
 * A leafy crown: clumps (big spheres) dressed in many small leaf clusters on their
 * surface, so it reads as foliage. Each clump gets one of the season's colours.
 */
function crown(b: Buf, rng: RNG, clumps: { x: number; y: number; r: number; z: number }[], season: Season, look: Look, keep: number, opt: { leafR?: [number, number]; sy?: number; density?: number; droop?: number } = {}): void {
  const cols = look.leaves[season];
  if (!cols) return;
  const [lr0, lr1] = opt.leafR ?? [1.8, 3.4];
  const density = opt.density ?? 1;
  const sy = opt.sy ?? 0.85;
  // Crown bounds, for occlusion (lower and inner = darker).
  let top = 1e9, bot = -1e9;
  for (const c of clumps) (top = Math.min(top, c.y - c.r)), (bot = Math.max(bot, c.y + c.r));
  const blossom = look.blossom?.[season];
  const fruit = look.fruit?.[season];
  clumps.forEach((c, ci) => {
    const tone = ci % cols.length;
    const count = Math.round(((c.r * c.r) / 4.2) * density * LEAF_N) + 2;
    for (let k = 0; k < count; k++) {
      // A point on the front half of the clump, biased toward its surface.
      const a = rng.next() * Math.PI * 2;
      const rr = Math.sqrt(rng.next()) * c.r * 0.95;
      const lx = c.x + Math.cos(a) * rr;
      const ly = c.y + Math.sin(a) * rr * sy;
      const dx = (lx - c.x) / c.r;
      const dy = (ly - c.y) / (c.r * sy);
      const dz = Math.sqrt(Math.max(0, 1 - dx * dx - dy * dy));
      // Thinned in autumn: the same clusters every time (hash), so autumn reads as leaves falling.
      if (hash(Math.round(lx * 7), Math.round(ly * 7), ci) > keep) continue;
      const occ = 0.35 + 0.65 * (1 - (ly - top) / Math.max(1, bot - top)) * 0.6 + dz * 0.25 + (c.z / 40) * 0.2;
      const r = rng.range(lr0, lr1) * LEAF_R;
      b.ball(lx, ly + (opt.droop ?? 0) * dx * dx, r, c.z + dz * c.r * 0.6, LEAF, 1 + tone, Math.min(1, occ), { sy: 0.8, rough: 0.5, bn: [dx * 0.9, dy * 0.9, dz], seed: k });
      if (blossom && rng.chance(0.62)) {
        const bc = hexRGB(blossom[k % blossom.length]);
        const lit = dy < 0.2 && dx < 0.4;
        const col: RGB = lit ? [Math.min(255, bc[0] + 30), Math.min(255, bc[1] + 30), Math.min(255, bc[2] + 30)] : dz < 0.4 ? [bc[0] * 0.78, bc[1] * 0.72, bc[2] * 0.8] : bc;
        b.dot(lx + rng.range(-1, 1), ly + rng.range(-1, 1), col, c.z + dz * c.r * 0.6 + r + 0.5, rng.chance(0.35) ? 2 : 1);
      }
      if (fruit && rng.chance(0.06)) b.dot(lx, ly, hexRGB(fruit[k % fruit.length]), c.z + dz * c.r * 0.6 + r + 0.6, 2);
    }
  });
}

/** Leaf clusters are drawn smaller than the design asks (finer foliage at K), and more of them. */
const LEAF_R = 0.7;
const LEAF_N = 1 / (LEAF_R * LEAF_R) * 0.95;

/** Ramps for a tree: bark first, then the season's leaf colours. */
function rampsFor(look: Look, season: Season): RGB[][] {
  const out: RGB[][] = [ramp(look.bark, 5, 0.9)];
  for (const c of look.leaves[season] ?? []) out.push(ramp(c, 6, 1));
  return out;
}

const DECID = (autumn: string[], spring = GREEN_SPRING, summer = GREEN_SUMMER): (string[] | null)[] => [spring, summer, autumn, null];
const KEEP_DECID = [0.9, 1, 0.72, 0];

/** A broadleaf tree: trunk, limbs to clump centres, clumps dressed in leaves. */
function broadleaf(p: { trunkH: number; crownW: number; crownH: number; clumps: number; spread: number; up: number; trunkW: number; lean?: number; vase?: boolean; leafR?: [number, number]; multi?: number }): Shape {
  return {
    build(b, rng, season, look, keep) {
      const cx = 64 + (p.lean ?? 0);
      const base = 126;
      const crownY = base - p.trunkH - p.crownH / 2;
      const ends: [number, number][] = [];
      const trunks = p.multi ?? 1;
      for (let t = 0; t < trunks; t++) {
        const tx = cx + (t - (trunks - 1) / 2) * 4;
        const lean = (t - (trunks - 1) / 2) * 0.12 + rng.range(-0.05, 0.05);
        const ang = -Math.PI / 2 + lean;
        b.limb(tx, base, tx + Math.cos(ang) * p.trunkH, base + Math.sin(ang) * p.trunkH, p.trunkW, p.trunkW * 0.75, 10, BARK, 0, 0.9);
        // Root flare.
        b.limb(tx - p.trunkW * 1.6, base, tx, base - 6, 1.2, p.trunkW * 0.6, 9, BARK, 0, 0.7);
        b.limb(tx + p.trunkW * 1.6, base, tx, base - 6, 1.2, p.trunkW * 0.6, 9, BARK, 0, 0.6);
        const topX = tx + Math.cos(ang) * p.trunkH;
        const topY = base + Math.sin(ang) * p.trunkH;
        const limbs = p.vase ? 4 : 3;
        for (let k = 0; k < limbs; k++) {
          const a = -Math.PI / 2 + (k - (limbs - 1) / 2) * p.spread + rng.range(-0.15, 0.15);
          branches(b, rng, topX, topY, a, p.crownH * (p.vase ? 0.34 : 0.26), p.trunkW * 0.72, 4, 12, p.spread * 0.55, p.up, ends);
        }
      }
      // Clumps around the crown's outline and filling it.
      const clumps: { x: number; y: number; r: number; z: number }[] = [];
      for (let k = 0; k < p.clumps; k++) {
        const a = rng.next() * Math.PI * 2;
        const rr = Math.sqrt(rng.next());
        const x = cx + Math.cos(a) * rr * p.crownW * 0.42;
        let y = crownY + Math.sin(a) * rr * p.crownH * 0.4;
        if (p.vase) y -= (1 - Math.abs(Math.cos(a))) * 0; // vase: wider at top
        const r = rng.range(0.22, 0.34) * Math.min(p.crownW, p.crownH) * (1 - rr * 0.3);
        clumps.push({ x, y, r, z: 14 + rng.range(0, 16) });
      }
      // Clumps at twig ends too, so the crown follows its branches.
      for (const [x, y] of ends) if (rng.chance(0.5)) clumps.push({ x, y, r: rng.range(5, 9), z: 18 + rng.range(0, 10) });
      clumps.sort((u, v) => u.z - v.z);
      crown(b, rng, clumps, season, look, keep, { leafR: p.leafR });
    },
  };
}

interface Species {
  name: string;
  look: Look;
  shape: Shape;
  /** Height of the billboard (the whole cell), metres. */
  size: [number, number];
  /** Evergreen: the winter row keeps its needles. */
  evergreen?: boolean;
}

const pine = (): Shape => ({
  build(b, rng, season, look) {
    // A tall, slightly crooked trunk, bare below; a few flat clumps of needles near the top.
    const base = 126;
    let x = 64, y = base;
    const H = 104;
    const pts: [number, number][] = [];
    for (let k = 0; k < 6; k++) {
      const nx = x + rng.range(-2.5, 2.5);
      const ny = y - H / 6;
      b.limb(x, y, nx, ny, 3.2 - k * 0.4, 3 - k * 0.42, 12, BARK, 0, 0.9);
      pts.push([nx, ny]);
      (x = nx), (y = ny);
    }
    const clumps: { x: number; y: number; r: number; z: number }[] = [];
    for (let k = 0; k < 12; k++) {
      const [px, py] = pts[2 + Math.floor(rng.next() * 4)];
      const side = rng.chance(0.5) ? -1 : 1;
      const len = rng.range(6, 18) * (1 - (base - py) / 140);
      const ex = px + side * len;
      const ey = py + rng.range(-6, 2);
      b.limb(px, py, ex, ey, 1.2, 0.6, 14, BARK, 0, 0.8);
      clumps.push({ x: ex, y: ey - 2, r: rng.range(9, 14), z: 16 + rng.range(0, 10) });
      if (rng.chance(0.5)) clumps.push({ x: (px + ex) / 2, y: (py + ey) / 2 - 3, r: rng.range(7, 10), z: 14 + rng.range(0, 8) });
    }
    clumps.push({ x, y: y + 4, r: 12, z: 22 });
    crown(b, rng, clumps, season, look, 1, { leafR: [1.4, 2.6], sy: 0.55, density: 1.6 });
  },
});

const fir = (narrow = 1): Shape => ({
  build(b, rng, season, look) {
    // Drooping skirts of needles in tiers, widest at the bottom, a spire on top.
    const base = 124;
    b.limb(64, 127, 64, 14, 2.4, 0.8, 8, BARK, 0, 0.7);
    const tiers = 13;
    const clumps: { x: number; y: number; r: number; z: number }[] = [];
    for (let t = 0; t < tiers; t++) {
      const u = t / (tiers - 1); // 0 top .. 1 bottom
      const y = 12 + u * (base - 24);
      const w = (4 + u * 40) * narrow;
      const n = 2 + Math.round(u * 5);
      for (let k = 0; k < n; k++) {
        const f = n === 1 ? 0 : k / (n - 1) - 0.5;
        clumps.push({ x: 64 + f * w * 1.6 + rng.range(-2, 2), y: y + Math.abs(f) * 8 + rng.range(-1.5, 1.5), r: 4 + u * 6.5, z: 10 + (1 - Math.abs(f)) * 16 });
      }
    }
    crown(b, rng, clumps, season, look, 1, { leafR: [1.2, 2.4], sy: 0.5, density: 1.4, droop: 5 });
  },
});

/**
 * A larch: a conifer that turns gold in autumn and stands bare in winter. A straight trunk,
 * thin level branches in whorls (they show when the needles are gone), soft tufts along them.
 */
const larch = (): Shape => ({
  build(b, rng, season, look, keep) {
    const base = 126;
    b.limb(64, 127, 64 + rng.range(-1.5, 1.5), 10, 2.6, 0.6, 8, BARK, 0, 0.8);
    const clumps: { x: number; y: number; r: number; z: number }[] = [];
    const tiers = 11;
    for (let t = 0; t < tiers; t++) {
      const u = t / (tiers - 1); // 0 top .. 1 bottom
      const y = 16 + u * (base - 40);
      const len = 5 + u * 34;
      for (const side of [-1, 1]) {
        const ang = side < 0 ? Math.PI + rng.range(-0.25, 0.1) : rng.range(-0.1, 0.25);
        const ex = 64 + Math.cos(ang) * len;
        const ey = y + Math.sin(ang) * len * 0.3 + u * 6;
        b.limb(64, y, ex, ey, 0.9 + u * 0.5, 0.5, 10 + rng.range(0, 3), BARK, 0, 0.85);
        const n = 1 + Math.round(u * 3);
        for (let k = 0; k < n; k++) {
          const f = (k + 0.7) / (n + 0.2);
          clumps.push({ x: 64 + (ex - 64) * f + rng.range(-2, 2), y: y + (ey - y) * f - 1.5 + rng.range(-1.5, 1.5), r: 3.5 + u * 4.5, z: 12 + (1 - f) * 12 + rng.range(0, 4) });
        }
      }
    }
    clumps.push({ x: 64, y: 14, r: 4, z: 22 });
    crown(b, rng, clumps, season, look, keep, { leafR: [1.1, 2.0], sy: 0.6, density: 1.2, droop: 3 });
  },
});

const cypress = (): Shape => ({
  build(b, rng, season, look) {
    b.limb(64, 127, 64, 110, 2, 1.6, 6, BARK, 0, 0.6);
    const clumps: { x: number; y: number; r: number; z: number }[] = [];
    for (let k = 0; k < 44; k++) {
      const u = rng.next();
      const y = 6 + u * 108;
      const w = Math.sin(Math.min(1, u * 1.15) * Math.PI * 0.62 + 0.18) * 17;
      clumps.push({ x: 64 + rng.range(-1, 1) * w * 0.65, y, r: rng.range(6, 9) * (0.5 + w / 26), z: 12 + rng.range(0, 10) });
    }
    clumps.sort((a, c) => a.z - c.z);
    crown(b, rng, clumps, season, look, 1, { leafR: [1.3, 2.4], sy: 0.9, density: 1.8 });
  },
});

const poplar = (): Shape => ({
  build(b, rng, season, look, keep) {
    b.limb(64, 127, 64, 30, 2.6, 1.2, 8, BARK, 0, 0.8);
    const ends: [number, number][] = [];
    for (let k = 0; k < 9; k++) branches(b, rng, 64, 110 - k * 9, -Math.PI / 2 + rng.range(-0.35, 0.35), 14, 1, 2, 12, 0.25, 0.4, ends);
    const clumps: { x: number; y: number; r: number; z: number }[] = [];
    for (let k = 0; k < 34; k++) {
      const u = rng.next();
      const y = 8 + u * 100;
      const w = Math.sin(Math.min(1, u * 1.1) * Math.PI * 0.75 + 0.1) * 20;
      clumps.push({ x: 64 + rng.range(-1, 1) * w * 0.6, y, r: rng.range(7, 11) * (0.55 + w / 30), z: 12 + rng.range(0, 12) });
    }
    clumps.sort((a, c) => a.z - c.z);
    crown(b, rng, clumps, season, look, keep, { density: 1.5 });
  },
});

const willow = (): Shape => ({
  build(b, rng, season, look, keep) {
    b.limb(64, 127, 60, 80, 4.5, 3.4, 10, BARK, 0, 0.8);
    const ends: [number, number][] = [];
    for (let k = 0; k < 4; k++) branches(b, rng, 60, 80, -Math.PI / 2 + (k - 1.5) * 0.55, 20, 2.4, 3, 12, 0.45, 0.1, ends);
    const cols = look.leaves[season];
    // The crown dome, then long curtains of leaves hanging from it.
    const clumps: { x: number; y: number; r: number; z: number }[] = [];
    for (let k = 0; k < 14; k++) clumps.push({ x: 62 + rng.range(-34, 34), y: 40 + rng.range(-16, 10), r: rng.range(9, 13), z: 12 + rng.range(0, 12) });
    crown(b, rng, clumps, season, look, keep, { leafR: [1.4, 2.4], density: 0.8 });
    if (!cols) {
      // Bare winter willow: fine weeping twigs still hang down.
      for (let k = 0; k < 60; k++) {
        const x = 62 + rng.range(-46, 46) * Math.sqrt(rng.next());
        const y0 = 32 + Math.abs(x - 62) * 0.35 + rng.range(-6, 4);
        b.limb(x, y0, x + rng.range(-2, 2), y0 + rng.range(30, 70), 0.55, 0.55, 20, BARK, 0, 0.9);
      }
      return;
    }
    for (let k = 0; k < 170; k++) {
      const x = 62 + rng.range(-50, 50) * Math.sqrt(rng.next());
      if (hash(Math.round(x * 3), k, 9) > keep) continue;
      const y0 = 30 + Math.abs(x - 62) * 0.4 + rng.range(-6, 6);
      const len = rng.range(30, 78) * (1 - Math.abs(x - 62) / 90);
      const sway = rng.range(-3, 3);
      const tone = 1 + (k % cols.length);
      for (let j = 0; j < len; j += 2.2) {
        const u = j / len;
        b.ball(x + sway * u * u, y0 + j, rng.range(1, 1.7), 22 + (1 - Math.abs(x - 62) / 50) * 10 - u * 2, LEAF, tone, 0.85 - u * 0.4, { bn: [(x - 62) / 60, 0.1, 0.8], rough: 0.3, seed: k });
      }
    }
  },
});

const birch = (): Shape => ({
  build(b, rng, season, look, keep) {
    // Two or three slender white trunks with dark marks; a light, open crown.
    const ends: [number, number][] = [];
    const n = rng.int(1, 3);
    for (let t = 0; t < n; t++) {
      const x0 = 64 + (t - (n - 1) / 2) * 5;
      const lean = (t - (n - 1) / 2) * 0.1;
      const x1 = x0 + Math.sin(lean) * 90;
      b.limb(x0, 127, x1, 34, 2.4, 1.1, 10 + t, BARK, 0, 1);
      // Black marks on the white bark.
      for (let k = 0; k < 14; k++) {
        const u = rng.next();
        const mx = x0 + (x1 - x0) * u;
        const my = 127 + (34 - 127) * u;
        b.dot(mx + rng.range(-1.5, 0.5), my, [36, 34, 36], 13 + t + 2.4, 1);
        if (rng.chance(0.5)) b.dot(mx + rng.range(-1, 1), my + 1, [60, 56, 58], 13 + t + 2.4, 1);
      }
      for (let k = 0; k < 6; k++) branches(b, rng, x1 + (x0 - x1) * (k / 8), 34 + (k * 50) / 6, -Math.PI / 2 + rng.range(-0.9, 0.9), 16, 0.9, 2, 12, 0.5, 0.2, ends);
    }
    const clumps: { x: number; y: number; r: number; z: number }[] = [];
    for (let k = 0; k < 24; k++) clumps.push({ x: 64 + rng.range(-26, 26), y: 48 + rng.range(-34, 28), r: rng.range(8, 12), z: 10 + rng.range(0, 16) });
    clumps.sort((a, c) => a.z - c.z);
    crown(b, rng, clumps, season, look, keep, { leafR: [1.2, 2.2], density: 1.1 });
  },
});

const olive = (): Shape => ({
  build(b, rng, season, look) {
    // A gnarled, twisting double trunk and a loose, silvery crown.
    let x = 60, y = 127;
    for (let k = 0; k < 4; k++) {
      const nx = x + rng.range(-5, 6);
      const ny = y - 11;
      b.limb(x, y, nx, ny, 5 - k * 0.6, 4.4 - k * 0.6, 10, BARK, 0, 0.8);
      b.limb(x + 4, y, nx + 6, ny, 3, 2.6, 8, BARK, 0, 0.6);
      (x = nx), (y = ny);
    }
    const ends: [number, number][] = [];
    for (let k = 0; k < 4; k++) branches(b, rng, x, y, -Math.PI / 2 + (k - 1.5) * 0.6, 14, 2, 3, 12, 0.6, 0.1, ends);
    const clumps: { x: number; y: number; r: number; z: number }[] = [];
    for (let k = 0; k < 20; k++) clumps.push({ x: 64 + rng.range(-40, 40), y: 50 + rng.range(-22, 14), r: rng.range(9, 13), z: 10 + rng.range(0, 16) });
    clumps.sort((a, c) => a.z - c.z);
    crown(b, rng, clumps, season, look, 1, { leafR: [1.1, 2], density: 1.05 });
  },
});

const palm = (): Shape => ({
  build(b, rng, season, look) {
    // A curving ringed trunk and a burst of drooping fronds.
    const bend = rng.range(-14, 14);
    let px = 64, py = 127;
    for (let k = 1; k <= 12; k++) {
      const u = k / 12;
      const x = 64 + bend * u * u;
      const y = 127 - u * 96;
      b.limb(px, py, x, y, 3.2 - u, 3 - u, 10, BARK, 0, k % 2 ? 0.75 : 1);
      (px = x), (py = y);
    }
    const cols = look.leaves[season] ?? look.leaves[1]!;
    for (let f = 0; f < 11; f++) {
      const a = -Math.PI / 2 + (f / 10 - 0.5) * 3.4 + rng.range(-0.1, 0.1);
      const len = rng.range(26, 38);
      let fx = px, fy = py;
      const tone = 1 + (f % cols.length);
      for (let j = 1; j <= 14; j++) {
        const u = j / 14;
        const x = px + Math.cos(a) * len * u;
        const y = py + Math.sin(a) * len * u + u * u * 22;
        b.limb(fx, fy, x, y, 0.8, 0.6, 20 + Math.cos(a + Math.PI / 2) * 6, LEAF, tone, 0.9);
        // Leaflets hanging from the rib.
        for (const s of [-1, 1]) b.limb(x, y, x + s * 2 + Math.cos(a) * 2, y + 4 + u * 3, 0.6, 0.5, 19, LEAF, tone, 0.6 + 0.3 * (s < 0 ? 1 : 0));
        (fx = x), (fy = y);
      }
    }
  },
});

const joshua = (): Shape => ({
  build(b, rng) {
    // Shaggy trunk, arms forking upward, spiky dark-green clumps at the tips.
    const ends: [number, number][] = [];
    b.limb(64, 127, 64, 88, 4, 3.4, 10, BARK, 0, 0.8);
    for (let k = 0; k < 3; k++) branches(b, rng, 64, 88, -Math.PI / 2 + (k - 1) * 0.9, 16, 2.6, 2, 12, 0.9, 0.45, ends);
    for (const [x, y] of ends) {
      for (let s = 0; s < 22; s++) {
        const a = (s / 22) * Math.PI * 2;
        const l = rng.range(4, 8) * (Math.sin(a) > 0.3 ? 0.5 : 1);
        b.limb(x, y, x + Math.cos(a) * l, y + Math.sin(a) * l - 2, 0.9, 0.5, 20 + Math.cos(a) * 2, LEAF, 1 + (s % 2), 0.9);
      }
    }
  },
});

const saguaro = (): Shape => ({
  build(b, rng, season) {
    const arm = (x0: number, y0: number, dir: number, h: number) => {
      b.limb(x0, y0, x0 + dir * 10, y0 - 2, 4, 4, 9, LEAF, 1, 0.8);
      b.limb(x0 + dir * 10, y0 - 2, x0 + dir * 11, y0 - h, 4, 3.6, 9, LEAF, 1, 0.9);
    };
    b.limb(64, 127, 64, 14, 6.5, 5.8, 10, LEAF, 1, 1);
    arm(64, rng.range(66, 80), -1, rng.range(26, 40));
    if (rng.chance(0.8)) arm(64, rng.range(60, 90), 1, rng.range(20, 36));
    // White blossoms on the crown in spring.
    if (season === 0) for (let k = 0; k < 6; k++) b.dot(60 + k * 1.6, 12 + Math.abs(k - 2.5), [244, 238, 214], 30, 2);
  },
});

const joshuaLook: Look = { leaves: [['#5a7a3a', '#4e6a34'], ['#56743a', '#4a6432'], ['#5c7038', '#4e6232'], ['#4e6634', '#445a30']], bark: '#6a5a46', blossom: [['#efe8c8', '#e4dcb4'], null, null, null] };
const saguaroLook: Look = { leaves: [['#5e8a48'], ['#5a8446'], ['#5e8044'], ['#567a44']], bark: '#5e8a48' };

const bamboo = (): Shape => ({
  build(b, rng, season, look) {
    const cols = look.leaves[season] ?? look.leaves[1]!;
    for (let k = 0; k < 15; k++) {
      const x0 = 64 + rng.range(-16, 16);
      const lean = (x0 - 64) / 60 + rng.range(-0.12, 0.12);
      const h = rng.range(88, 122);
      const x1 = x0 + Math.sin(lean) * h;
      const y1 = 127 - Math.cos(lean) * h;
      const z = 6 + rng.range(0, 20);
      b.limb(x0, 127, x1, y1, 1.5, 1, z, BARK, 0, 0.9);
      // Nodes.
      for (let j = 1; j < 7; j++) {
        const u = j / 7;
        b.dot(x0 + (x1 - x0) * u - 1, 127 + (y1 - 127) * u, [80, 96, 46], z + 1.8, 1);
      }
      // Sprays of narrow leaves on the upper half, hanging to the sides.
      for (let j = 0; j < 9; j++) {
        const u = rng.range(0.45, 1);
        const sx = x0 + (x1 - x0) * u;
        const sy = 127 + (y1 - 127) * u;
        const dir = rng.chance(0.5) ? -1 : 1;
        for (let l = 0; l < 4; l++) {
          const a = dir * rng.range(0.2, 1.1);
          b.limb(sx, sy, sx + dir * Math.cos(a * 0.6) * 8, sy + Math.sin(Math.abs(a)) * 5 + 1, 1.1, 0.5, z + 3, LEAF, 1 + ((j + l) % cols.length), 0.8);
        }
      }
    }
  },
});

/** The tree species, in atlas order. */
export const TREES = ['oak', 'maple', 'elm', 'poplar', 'willow', 'birch', 'pine', 'fir', 'cypress', 'olive', 'palm', 'joshua', 'saguaro', 'bamboo', 'apple', 'cherry'] as const;
export type Tree = (typeof TREES)[number];

const SPECIES: Species[] = [
  { name: 'oak', size: [11, 17], look: { leaves: DECID(AUTUMN_OAK), bark: '#5a4a3a', keep: KEEP_DECID }, shape: broadleaf({ trunkH: 34, crownW: 116, crownH: 80, clumps: 22, spread: 0.9, up: 0.15, trunkW: 5 }) },
  { name: 'maple', size: [10, 15], look: { leaves: DECID(AUTUMN_MAPLE), bark: '#584a40', keep: KEEP_DECID }, shape: broadleaf({ trunkH: 28, crownW: 98, crownH: 90, clumps: 24, spread: 0.6, up: 0.3, trunkW: 4 }) },
  { name: 'elm', size: [14, 20], look: { leaves: DECID(AUTUMN_ELM), bark: '#544a42', keep: KEEP_DECID }, shape: broadleaf({ trunkH: 44, crownW: 112, crownH: 70, clumps: 20, spread: 0.75, up: 0.25, trunkW: 4, vase: true }) },
  { name: 'poplar', size: [15, 22], look: { leaves: DECID(AUTUMN_GOLD, ['#8ab040', '#94ba48'], ['#4e7428', '#5a802e']), bark: '#6a6258', keep: KEEP_DECID }, shape: poplar() },
  { name: 'willow', size: [9, 13], look: { leaves: DECID(['#c0aa3e', '#a8a03a'], ['#7e9e44', '#88a64c'], ['#6a8a38', '#76943e']), bark: '#5a5044', keep: [0.95, 1, 0.8, 0] }, shape: willow() },
  { name: 'birch', size: [11, 16], look: { leaves: DECID(['#e0b838', '#d4a42e', '#e8c84c'], ['#98be4a', '#a4c656'], ['#5e8430', '#6a8e38']), bark: '#e4e0d6', keep: KEEP_DECID }, shape: birch() },
  { name: 'pine', size: [15, 24], evergreen: true, look: { leaves: [['#3e5e34', '#466838'], ['#34502e', '#3c5a32'], ['#344c2e', '#3a5430'], ['#2e4430', '#344a32']], bark: '#8a5a3a' }, shape: pine() },
  { name: 'fir', size: [11, 22], evergreen: true, look: { leaves: [['#365a3a', '#3e643e'], ['#2c4a34', '#325238'], ['#2c4632', '#304e36'], ['#283e32', '#2c4434']], bark: '#4e4034' }, shape: fir() },
  { name: 'cypress', size: [10, 16], evergreen: true, look: { leaves: [['#3e5a30', '#465f34'], ['#34502c', '#3a562e'], ['#34502c', '#3a542e'], ['#30482c', '#344c2e']], bark: '#5a4a3a' }, shape: cypress() },
  { name: 'olive', size: [5, 7], evergreen: true, look: { leaves: [['#8a9a6a', '#7a8c62'], ['#86966a', '#76885e'], ['#82926a', '#728460'], ['#7a8a66', '#6c7e5e']], bark: '#6a6050' }, shape: olive() },
  { name: 'palm', size: [9, 14], evergreen: true, look: { leaves: [['#5c8a3a', '#6a963e'], ['#4e7a32', '#5c8838'], ['#5a7e36', '#6a8a3a'], ['#52743a', '#5e7e3c']], bark: '#8a7458' }, shape: palm() },
  { name: 'joshua', size: [5, 9], evergreen: true, look: joshuaLook, shape: joshua() },
  { name: 'saguaro', size: [5, 11], evergreen: true, look: saguaroLook, shape: saguaro() },
  { name: 'bamboo', size: [8, 13], evergreen: true, look: { leaves: [['#7aa63e', '#8ab248'], ['#5e8c34', '#6c983a'], ['#7a9a3a', '#8c9a3e'], ['#6a8a3a', '#7a8c40']], bark: '#7a9a42' }, shape: bamboo() },
  {
    name: 'apple',
    size: [5, 7],
    look: { leaves: DECID(['#b0902e', '#a87a2c', '#c0a040']), bark: '#5a4a3e', keep: KEEP_DECID, blossom: [['#f8eef0', '#f4d4dc', '#fff8f4'], null, null, null], fruit: [null, ['#c8402c', '#d85a30'], ['#c83a28', '#e0a030'], null] },
    shape: broadleaf({ trunkH: 26, crownW: 120, crownH: 66, clumps: 20, spread: 1.1, up: 0.05, trunkW: 4, leafR: [1.6, 2.8] }),
  },
  {
    name: 'cherry',
    size: [6, 9],
    look: { leaves: DECID(['#c8502e', '#d8782e', '#b84030'], ['#8ab048', '#94b44c']), bark: '#4e3c3a', keep: KEEP_DECID, blossom: [['#f6c4d4', '#f8d8e4', '#eeaac4', '#fff0f4'], null, null, null] },
    shape: broadleaf({ trunkH: 30, crownW: 104, crownH: 72, clumps: 22, spread: 1.0, up: 0.1, trunkW: 4, leafR: [1.6, 2.8], multi: 2 }),
  },
];

/**
 * More trees (atlas band 3, flora index 32 on): the mountains' autumn colour. Aspens turn
 * gold and orange in whole groves; larches are the conifers that turn gold, then go bare.
 */
export const TREES_MORE = ['aspen', 'larch'] as const;
const MORE_SPECIES: Species[] = [
  {
    name: 'aspen',
    size: [10, 15],
    look: { leaves: DECID(['#f2c230', '#e8a42a', '#f6d84a', '#e48a26'], ['#9cc24c', '#a8ca58'], ['#5a8a34', '#66963a']), bark: '#dcdccc', keep: [0.9, 1, 0.8, 0] },
    shape: birch(),
  },
  {
    name: 'larch',
    size: [13, 21],
    look: { leaves: [['#8cbc4c', '#9ac656'], ['#5e8a3a', '#6a9440'], ['#e0aa30', '#d4922a', '#ecc044'], null], bark: '#6a4c38', keep: [0.95, 1, 0.85, 0] },
    shape: larch(),
  },
];

// ---- Shrubs and small plants (atlas band 2) ---------------------------------------------

export const SHRUBS = ['bush', 'blossom', 'hedge', 'sage', 'yucca', 'cattail', 'miscanthus', 'vine', 'fern', 'tea', 'lavender', 'pear', 'boulder', 'juniper', 'gorse', 'sunflower'] as const;
export type Shrub = (typeof SHRUBS)[number];

/** A mound of leaves sitting on the ground: a low crown with no trunk. */
const mound = (w: number, h: number, clumps: number, leafR: [number, number] = [1.6, 3], twigs = 8): Shape => ({
  build(b, rng, season, look, keep) {
    const ends: [number, number][] = [];
    for (let k = 0; k < twigs; k++) branches(b, rng, 64 + rng.range(-w * 0.25, w * 0.25), 127, -Math.PI / 2 + rng.range(-0.8, 0.8), h * 0.32, 1.4, 2, 10, 0.6, 0.2, ends);
    const cs: { x: number; y: number; r: number; z: number }[] = [];
    for (let k = 0; k < clumps; k++) {
      const u = rng.range(-1, 1);
      const top = 127 - h * Math.sqrt(1 - u * u * 0.85);
      cs.push({ x: 64 + u * w * 0.45, y: rng.range(top + 6, 122), r: rng.range(0.18, 0.3) * Math.min(w, h * 1.6), z: 10 + rng.range(0, 14) });
    }
    cs.sort((a, c) => a.z - c.z);
    crown(b, rng, cs, season, look, keep, { leafR });
  },
});

const sage = (): Shape => ({
  build(b, rng, season, look) {
    const cols = look.leaves[season]!;
    // Twiggy, grey-green and open: a dome of tiny clusters on fine woody stems.
    const ends: [number, number][] = [];
    for (let k = 0; k < 10; k++) branches(b, rng, 64 + rng.range(-10, 10), 127, -Math.PI / 2 + rng.range(-1, 1), 16, 1.1, 2, 10, 0.7, 0.25, ends);
    for (const [x, y] of ends) for (let j = 0; j < 4; j++) b.ball(x + rng.range(-5, 5), y + rng.range(-3, 6), rng.range(1.5, 2.6), 16 + rng.range(0, 6), LEAF, 1 + (j % cols.length), 0.8, { rough: 0.6, seed: j });
    if (season === 2) for (const [x, y] of ends) if (rng.chance(0.5)) b.dot(x, y - 2, [214, 190, 80], 26, 2); // rabbitbrush gold
  },
});

const yucca = (): Shape => ({
  build(b, rng, season, look) {
    const cols = look.leaves[season]!;
    // A rosette of stiff sword leaves, and a tall stalk of creamy bells in late spring and summer.
    for (let k = 0; k < 34; k++) {
      const a = -Math.PI / 2 + rng.range(-1.35, 1.35);
      const l = rng.range(30, 52) * (1 - Math.abs(a + Math.PI / 2) * 0.25);
      b.limb(64, 124, 64 + Math.cos(a) * l, 124 + Math.sin(a) * l, 2, 0.6, 10 + Math.cos(a + Math.PI / 2) * 8 + rng.range(0, 4), LEAF, 1 + (k % cols.length), 0.9);
    }
    if (season <= 1) {
      b.limb(64, 100, 65, 14, 1.4, 1, 26, BARK, 0, 1);
      for (let k = 0; k < 20; k++) b.ball(65 + rng.range(-5, 5) * (1 - k / 26), 16 + k * 2.4, rng.range(1.6, 2.6), 28, LEAF, 3, 1, { rough: 0.3 });
    }
  },
});
const yuccaLook: Look = { leaves: [['#6a8a4a', '#7a9450', '#f0e8c8'], ['#64844a', '#72904e', '#f4ecd0'], ['#6a8248', '#788c4c', '#c8b890'], ['#62784a', '#6e844c', '#b8a888']], bark: '#7a6a4a' };

const cattail = (): Shape => ({
  build(b, rng, season, look) {
    const cols = look.leaves[season]!;
    for (let k = 0; k < 40; k++) {
      const x0 = 64 + rng.range(-26, 26);
      const h = rng.range(40, 110);
      const lean = rng.range(-0.25, 0.25) + (x0 - 64) / 120;
      const x1 = x0 + Math.sin(lean) * h;
      const y1 = 127 - Math.cos(lean) * h;
      b.limb(x0, 127, x1, y1, 1.1, 0.5, 6 + rng.range(0, 14), LEAF, 1 + (k % cols.length), 0.5 + 0.5 * (h / 110));
      // Brown cattail heads on some stems (all year, fluffing apart in winter).
      if (k % 4 === 0) {
        const hx = x1, hy = y1 + 10;
        b.limb(hx, hy, hx + Math.sin(lean) * 9, hy - 9, 2, 1.9, 24, BARK, 0, 1);
        if (season === 3) b.dot(hx + 2, hy - 6, [226, 216, 196], 28, 2);
      }
    }
  },
});

const miscanthus = (): Shape => ({
  build(b, rng, season, look) {
    const cols = look.leaves[season]!;
    // A fountain of arching blades with feathery plumes (late summer, autumn, winter).
    for (let k = 0; k < 46; k++) {
      const side = rng.range(-1, 1);
      const h = rng.range(50, 96);
      let px = 64 + side * 6, py = 127;
      for (let j = 1; j <= 8; j++) {
        const u = j / 8;
        const x = 64 + side * 6 + side * u * u * 46;
        const y = 127 - h * Math.sin(u * 1.4) / Math.sin(1.4);
        b.limb(px, py, x, y, 1, 0.6, 8 + (1 - Math.abs(side)) * 10, LEAF, 1 + (k % 2), 0.4 + u * 0.6);
        (px = x), (py = y);
      }
    }
    if (season >= 1) {
      const plume: RGB = season === 1 ? [214, 176, 150] : season === 2 ? [232, 214, 178] : [216, 206, 186];
      for (let k = 0; k < 12; k++) {
        const x = 64 + rng.range(-14, 14);
        const y = rng.range(14, 30);
        b.limb(x, y + 30, x + rng.range(-3, 3), y, 0.6, 0.5, 26, BARK, 0, 1);
        for (let j = 0; j < 8; j++) b.dot(x + rng.range(-3, 3), y + rng.range(0, 12), plume, 28, 1);
      }
    }
    void cols;
  },
});

const vine = (): Shape => ({
  build(b, rng, season, look, keep) {
    // A short length of vineyard row: two posts, the wires, gnarled trunks, foliage along the top wire.
    for (const x of [4, 124]) b.limb(x, 127, x, 56, 1.6, 1.4, 6, BARK, 0, 0.8);
    for (const y of [60, 84]) b.limb(4, y, 124, y + 1, 0.55, 0.55, 30, PAINT, 0, 1);
    for (let x = 4; x <= 124; x++) {
      b.dot(x, 60 + Math.round(((x - 64) / 60) ** 2), [70, 70, 74], 40, 1);
      b.dot(x, 84, [70, 70, 74], 40, 1);
    }
    for (const x0 of [24, 64, 104]) {
      b.limb(x0, 127, x0 + rng.range(-3, 3), 86, 2.4, 1.8, 14, BARK, 0, 0.8);
      b.limb(x0, 86, x0 - 20, 84, 1.3, 0.9, 14, BARK, 0, 0.9);
      b.limb(x0, 86, x0 + 20, 84, 1.3, 0.9, 14, BARK, 0, 0.9);
      // Canes up from the arms in the growing season.
      if (look.leaves[season]) for (let k = 0; k < 5; k++) b.limb(x0 - 16 + k * 8, 84, x0 - 16 + k * 8 + rng.range(-4, 4), 50, 0.6, 0.5, 15, BARK, 0, 0.9);
    }
    const cs: { x: number; y: number; r: number; z: number }[] = [];
    for (let k = 0; k < 22; k++) cs.push({ x: rng.range(8, 120), y: rng.range(56, 82), r: rng.range(7, 11), z: 16 + rng.range(0, 10) });
    crown(b, rng, cs, season, look, keep, { leafR: [1.8, 3.2], density: season === 0 ? 0.45 : 1 });
    // Grapes in late summer and autumn.
    if (season === 1 || season === 2)
      for (let k = 0; k < 14; k++) {
        const gx = rng.range(10, 118);
        const gy = rng.range(80, 90);
        const col: RGB = season === 1 ? [108, 62, 108] : [84, 40, 82];
        for (let j = 0; j < 6; j++) b.dot(gx + (j % 2) * 2 - 1 + rng.range(-0.5, 0.5), gy + j * 1.4, [col[0] + j * 6, col[1] + j * 4, col[2] + j * 6], 40, 2);
      }
  },
});

const fern = (): Shape => ({
  build(b, rng, season, look) {
    const cols = look.leaves[season]!;
    for (let f = 0; f < 11; f++) {
      const a = -Math.PI / 2 + (f / 10 - 0.5) * 2.6;
      const len = rng.range(48, 70) * (season === 3 ? 0.6 : 1);
      let px = 64, py = 126;
      for (let j = 1; j <= 12; j++) {
        const u = j / 12;
        const x = 64 + Math.cos(a) * len * u;
        const y = 126 + Math.sin(a) * len * u + u * u * (season === 3 ? 30 : 18);
        b.limb(px, py, x, y, 0.7, 0.6, 12 + f % 3, LEAF, 1 + (f % cols.length), 0.8);
        const pl = 7 * (1 - u * 0.8);
        for (const s of [-1, 1]) b.limb(x, y, x + Math.cos(a + s * 1.2) * pl, y + Math.sin(a + s * 1.2) * pl + 1, 0.8, 0.5, 11 + f % 3, LEAF, 1 + (f % cols.length), 0.5 + u * 0.5);
        (px = x), (py = y);
      }
    }
  },
});

const lavender = (): Shape => ({
  build(b, rng, season, look) {
    const cols = look.leaves[season]!;
    // A grey-green cushion with purple spikes in summer.
    const cs: { x: number; y: number; r: number; z: number }[] = [];
    for (let k = 0; k < 14; k++) cs.push({ x: 64 + rng.range(-40, 40), y: rng.range(96, 116), r: rng.range(11, 16), z: 10 + rng.range(0, 8) });
    crown(b, rng, cs, season, look, 1, { leafR: [1.2, 2.2] });
    const spikes = season === 1 ? 90 : season === 0 ? 24 : 0;
    for (let k = 0; k < spikes; k++) {
      const x = 64 + rng.range(-44, 44);
      const y = rng.range(52, 76) + Math.abs(x - 64) * 0.4;
      b.limb(x, y + 30, x + rng.range(-3, 3), y, 0.55, 0.5, 24, LEAF, 1, 0.9);
      const pur: RGB = season === 1 ? [126 + rng.range(-10, 20), 96, 176] : [120, 130, 110];
      for (let j = 0; j < 8; j++) b.dot(x + rng.range(-1, 1), y + j, [pur[0] + j * 6, pur[1] + j * 4, pur[2] - j * 4], 26, 1);
    }
    void cols;
  },
});

const pear = (): Shape => ({
  build(b, rng, season) {
    // Prickly pear: paddles on paddles, yellow flowers in spring, red fruit in summer.
    const pads: [number, number, number][] = [[64, 108, 0]];
    for (let k = 0; k < 9; k++) {
      const [px, py] = pads[Math.floor(rng.next() * pads.length)];
      pads.push([px + rng.range(-14, 14), py - rng.range(10, 16), k + 1]);
    }
    for (const [x, y, k] of pads) {
      b.ball(x, y, 10, 10 + k * 1.5, LEAF, 1, 0.9, { sy: 1.25 });
      for (let j = 0; j < 4; j++) b.dot(x + rng.range(-6, 6), y + rng.range(-9, 9), [214, 210, 170], 10 + k * 1.5 + 9.5, 1);
      if (y < 100 && rng.chance(0.6)) {
        const col: RGB | null = season === 0 ? [240, 208, 64] : season === 1 ? [176, 40, 72] : null;
        if (col) b.dot(x + rng.range(-5, 5), y - 12, col, 40, 3);
      }
    }
  },
});

const boulder = (): Shape => ({
  build(b, rng) {
    // Two or three rocks with a lichen speckle.
    const n = rng.int(1, 3);
    for (let k = 0; k < n; k++) {
      const x = 64 + (k - (n - 1) / 2) * 30 + rng.range(-6, 6);
      const r = rng.range(16, 30) * (k === 0 ? 1.3 : 0.9);
      for (let j = 0; j < 6; j++) b.ball(x + rng.range(-r * 0.4, r * 0.4), 127 - r * 0.55 + rng.range(-r * 0.2, r * 0.2), r * rng.range(0.55, 0.8), 10 + j, BARK, 0, 0.9, { sy: 0.75, rough: 0.12, seed: j });
      for (let j = 0; j < 30; j++) b.dot(x + rng.range(-r * 0.7, r * 0.7), 127 - r * rng.range(0.2, 1.0), rng.chance(0.5) ? [150, 160, 110] : [190, 180, 150], 60, 1);
    }
  },
});

const sunflower = (): Shape => ({
  build(b, rng, season) {
    // A few tall stalks: green buds in spring, gold faces in summer, heavy brown heads in autumn, bare stalks in winter.
    for (let k = 0; k < 5; k++) {
      const x = 22 + k * 21 + rng.range(-5, 5);
      const h = season === 0 ? rng.range(30, 50) : rng.range(80, 106);
      const z = 10 + rng.range(0, 10);
      const stalk: number = season === 3 ? 0 : 3;
      b.limb(x, 127, x + rng.range(-3, 3), 127 - h, 1.4, 1.1, z, season === 3 ? BARK : LEAF, stalk === 0 ? 0 : 1, 0.9);
      if (season !== 3) for (let j = 0; j < 4; j++) {
        const ly = 127 - h * (0.25 + j * 0.17);
        const s = j % 2 ? 1 : -1;
        b.ball(x + s * 6, ly, 5, z + 2, LEAF, 1, 0.8, { sy: 0.6 });
      }
      const hy = 127 - h;
      if (season === 1) {
        for (let a = 0; a < 16; a++) {
          const ang = (a / 16) * Math.PI * 2;
          b.dot(x + Math.cos(ang) * 7, hy + Math.sin(ang) * 6, [238, 190 + (a % 3) * 12, 40], z + 6, 2);
        }
        b.ball(x, hy, 4.5, z + 4, BARK, 0, 1, { sy: 0.9 });
      } else if (season === 2) {
        b.ball(x + 3, hy + 4, 5.5, z + 4, BARK, 0, 0.8, { sy: 1 });
      } else if (season === 0) b.ball(x, hy, 2.5, z + 4, LEAF, 2, 1);
    }
  },
});

const SHRUB_SPECIES: Species[] = [
  { name: 'bush', size: [2, 3.6], look: { leaves: DECID(['#a8582e', '#c0782e', '#8a6a2e']), bark: '#4e4236', keep: [0.95, 1, 0.75, 0] }, shape: mound(112, 70, 12) },
  { name: 'blossom', size: [2.4, 4], look: { leaves: DECID(['#a84a30', '#b8702e']), bark: '#4e4236', keep: [1, 1, 0.75, 0], blossom: [['#fbf6ec', '#f2e8f0', '#ffffff'], ['#e8e0f0', '#d4c4e8'], null, null], fruit: [null, null, ['#b82828', '#a82030'], null] }, shape: mound(110, 82, 13) },
  { name: 'hedge', size: [4, 6], look: { leaves: DECID(['#9a6a2e', '#a8782e', '#7c6a34'], ['#78a040', '#6c9a3a'], ['#46682a', '#4e722e', '#40602a']), bark: '#4a3e32', keep: [1, 1, 0.82, 0], blossom: [['#f6f2e4', '#fff8f0'], null, null, null], fruit: [null, null, ['#9a1e28', '#3a2e5a'], null] }, shape: mound(126, 54, 22, [1.6, 2.8], 14) },
  { name: 'sage', size: [1.2, 2], evergreen: true, look: { leaves: [['#8a9a7a', '#9aa686'], ['#8a967a', '#a0a888'], ['#8c927a', '#9a9e86'], ['#7e8674', '#8c927e']], bark: '#6a5e4c' }, shape: sage() },
  { name: 'yucca', size: [1.6, 3], evergreen: true, look: yuccaLook, shape: yucca() },
  { name: 'cattail', size: [1.6, 2.4], evergreen: true, look: { leaves: [['#6a9a3a', '#7aa444'], ['#5a8434', '#6a903a'], ['#a8944c', '#b8a45a'], ['#a89a72', '#988a66']], bark: '#5e3e26' }, shape: cattail() },
  { name: 'miscanthus', size: [1.6, 2.6], evergreen: true, look: { leaves: [['#7aa040', '#86aa48'], ['#5e8a36', '#6a9440'], ['#b89a52', '#c4a85e'], ['#b4a684', '#a89a7a']], bark: '#8a7a5a' }, shape: miscanthus() },
  { name: 'vine', size: [3, 3.6], look: { leaves: DECID(['#c8a032', '#b8542e', '#d8b440'], ['#86b048', '#96ba50'], ['#4e7a2e', '#5a8434', '#466e2a']), bark: '#5a4636', keep: [0.9, 1, 0.8, 0] }, shape: vine() },
  { name: 'fern', size: [0.9, 1.5], evergreen: true, look: { leaves: [['#7eb048', '#8cbc50'], ['#5a8a34', '#689838'], ['#b0783a', '#c0903e'], ['#8a6a44', '#7a5e3e']], bark: '#4a4030' }, shape: fern() },
  { name: 'tea', size: [1.4, 2], evergreen: true, look: { leaves: [['#6a9c3a', '#78a842', '#5a8a34'], ['#3e6a2e', '#467432', '#36602a'], ['#406a30', '#486e32'], ['#3a5e2e', '#40642e']], bark: '#4a4030' }, shape: mound(124, 46, 18, [1.4, 2.4], 6) },
  { name: 'lavender', size: [0.9, 1.3], evergreen: true, look: { leaves: [['#8a9a76', '#9aa684'], ['#8c9a7c', '#9aa888'], ['#828e76', '#909a80'], ['#78846e', '#86907a']], bark: '#5a5040' }, shape: lavender() },
  { name: 'pear', size: [1.2, 2], evergreen: true, look: { leaves: [['#6a9248'], ['#628a44'], ['#6a8644'], ['#5e7c44']], bark: '#6a6a4a' }, shape: pear() },
  { name: 'boulder', size: [1.6, 4], evergreen: true, look: { leaves: [null, null, null, null], bark: '#8a8478' }, shape: boulder() },
  { name: 'juniper', size: [2, 4], evergreen: true, look: { leaves: [['#4a6a44', '#527248'], ['#425e3e', '#4a6844'], ['#425c3e', '#4a6442'], ['#3e563c', '#465e40']], bark: '#6a4e3a' }, shape: fir(0.8) },
  { name: 'gorse', size: [1.2, 2], evergreen: true, look: { leaves: [['#4e6a34', '#567238'], ['#4a6432', '#526c36'], ['#4e6234', '#566a38'], ['#465a32', '#4e6236']], bark: '#5a4a36', blossom: [['#f0c830', '#f8d848', '#e8b828'], ['#a86aa8', '#b87ab4'], null, null] }, shape: mound(110, 60, 12, [1.3, 2.3]) },
  { name: 'sunflower', size: [2, 2.6], look: { leaves: [['#6a9a38', '#78a640'], ['#4e7e2e', '#5a8a34'], ['#7a7a3a', '#6a6a34'], null], bark: '#5a4a32' }, shape: sunflower() },
];

// ---- Rock by region, and litter (atlas band 3, after the more trees) ---------------------------

/**
 * Painted rocks, one per geology (rocks.ts), drawn to the 3D stones' proportions so the hand-over
 * doesn't jump: ramp 0 is the rock, ramp 1 its second colour (cream beds, grey slabs).
 */
const rockPaint = (kind: 'sandstone' | 'hoodoo' | 'granite' | 'basalt' | 'limestone' | 'slate'): Shape => ({
  build(b, rng) {
    const dark: RGB = [40, 30, 24];
    if (kind === 'sandstone') {
      // A ledge of beds, each stepped back, wide and low.
      const beds = 4;
      for (let k = 0; k < beds; k++) {
        const w = 56 - k * 6;
        const y = 124 - k * 11;
        for (let j = 0; j < 7; j++) b.ball(64 + (j - 3) * w * 0.27 + rng.range(-3, 3), y, rng.range(9, 12), 10 + k * 2 + (3 - Math.abs(j - 3)) * 2, BARK, k % 2 ? 1 : 0, 0.9, { sy: 0.55, rough: 0.12, seed: k * 9 + j });
      }
      for (let j = 0; j < 40; j++) b.dot(64 + rng.range(-50, 50), rng.range(86, 124), dark, 70, 1);
    } else if (kind === 'hoodoo') {
      // A tall waisted column of soft red beds (a pale one or two, thin) under a thick slab of cap rock.
      const pale = [rng.range(60, 80), rng.range(92, 110)];
      for (let y = 126; y > 30; y -= 4) {
        const u = (126 - y) / 96;
        const r = (13 - u * 5) * (1 + 0.12 * Math.sin(y * 0.21) + 0.05 * Math.sin(y * 0.7)) * (u > 0.85 ? 0.8 : 1);
        const band = pale.some((p) => Math.abs(y - p) < 3) ? 1 : 0;
        b.ball(64 + u * 2, y, r, 12, BARK, band, band ? 0.8 : 0.85, { sy: 0.5, rough: 0.1, seed: y });
      }
      // The cap: a slab, flat on top and below, wider than the neck and thicker than a plate.
      for (const [yy, w] of [[26, 17], [19, 15]] as const) for (let j = -2; j <= 2; j++) b.ball(66 + (j * w) / 2.5, yy, 7.5, 16, BARK, 0, 0.72, { sy: 0.6, rough: 0.2, seed: 3 + j + yy });
    } else if (kind === 'granite') {
      // Rounded grey blocks, one split down a joint.
      const n = rng.int(1, 2);
      for (let k = 0; k < n; k++) {
        const x = 64 + (k - (n - 1) / 2) * 34;
        const r = k === 0 ? 34 : 24;
        for (let j = 0; j < 5; j++) b.ball(x + rng.range(-r * 0.3, r * 0.3), 127 - r * 0.62 + rng.range(-r * 0.12, r * 0.12), r * rng.range(0.62, 0.8), 10 + j, BARK, 0, 0.9, { sy: 0.78, rough: 0.08, seed: j + k * 7 });
      }
      for (let y = 70; y < 126; y++) b.dot(64 + Math.sin(y * 0.3) * 1.5, y, [70, 68, 64], 80, 1);
      for (let j = 0; j < 40; j++) b.dot(64 + rng.range(-40, 40), rng.range(66, 124), rng.chance(0.6) ? [168, 176, 140] : [196, 150, 70], 75, 1);
    } else if (kind === 'basalt') {
      // Columns side by side, their tops broken at different heights; blocks at the foot.
      for (let k = 0; k < 7; k++) {
        const x = 30 + k * 11 + rng.range(-1, 1);
        const top = 127 - (50 + (3 - Math.abs(k - 3)) * 14) * rng.range(0.8, 1.05);
        b.limb(x, 127, x, top, 5.6, 5.6, 10 + (3 - Math.abs(k - 3)) * 3, BARK, 0, 0.85);
      }
      for (let k = 0; k < 4; k++) b.ball(20 + rng.range(0, 88), 122, rng.range(5, 8), 30, BARK, 1, 0.8, { sy: 0.7, rough: 0.3, seed: k });
    } else if (kind === 'limestone') {
      // Pale slabs stacked and stepped, pitted.
      let w = 54;
      for (let k = 0; k < 3; k++) {
        const y = 122 - k * 15;
        for (let j = 0; j < 5; j++) b.ball(64 + (j - 2) * w * 0.38 + k * 3, y, w * 0.34, 10 + k * 3 + (2 - Math.abs(j - 2)) * 2, BARK, k === 1 ? 1 : 0, 0.92, { sy: 0.32, rough: 0.06, seed: j + k * 5 });
        w *= 0.78;
      }
      for (let j = 0; j < 50; j++) b.dot(64 + rng.range(-46, 46), rng.range(84, 126), [110, 104, 92], 70, 1);
    } else {
      // Slate: thin plates leaning together.
      for (let k = 0; k < 7; k++) {
        const x = 34 + k * 9;
        const h = rng.range(48, 70) * (1 - Math.abs(k - 3) * 0.08);
        b.limb(x, 127, x + h * 0.42, 127 - h * 0.85, 3.2, 2.6, 10 + k * 2, BARK, k % 2, 0.85);
      }
    }
  },
});

/** A dead tree in the marsh: a trunk with its top broken off and a few bare limbs. */
const snag = (): Shape => ({
  build(b, rng) {
    const top = rng.range(30, 46);
    b.limb(64, 127, 64 + rng.range(-3, 3), top, 4, 2.4, 10, BARK, 0, 0.9);
    const out: [number, number][] = [];
    for (let k = 0; k < 3; k++) {
      const y = rng.range(top + 4, 90);
      const s = k % 2 ? 1 : -1;
      branches(b, rng, 64, y, -Math.PI / 2 + s * rng.range(0.6, 1.1), rng.range(12, 20), 1.6, 1, 12, 0.5, 0.15, out);
    }
  },
});

/** An ocotillo: long whips fanning from the root; little leaves after rain, red flowers at the tips in spring. */
const ocotillo = (): Shape => ({
  build(b, rng, season, look) {
    const cols = look.leaves[season];
    for (let k = 0; k < 14; k++) {
      const a = -Math.PI / 2 + (k / 13 - 0.5) * 1.1 + rng.range(-0.08, 0.08);
      const len = rng.range(90, 118);
      const x1 = 64 + Math.cos(a) * len, y1 = 127 + Math.sin(a) * len;
      b.limb(64, 127, x1, y1, 1.3, 0.7, 10 + k, BARK, 0, 0.9);
      if (cols) for (let j = 0; j < 9; j++) {
        const t = 0.2 + j * 0.08;
        b.ball(64 + (x1 - 64) * t + rng.range(-2, 2), 127 + (y1 - 127) * t, 1.6, 12 + k, LEAF, 1, 0.9);
      }
      if (season === 0) b.dot(x1 - 1, y1, [214, 60, 40], 40, 3);
    }
  },
});

/** Seen only in 3D (they're small: past the hand-over they're too small to need a picture). */
const none = (): Shape => ({ build() {} });

const ROCKY = (bark: string, alt: string) => ({ leaves: [[alt], [alt], [alt], [alt]] as (string[] | null)[], bark });
export const EXTRAS = ['sandstone', 'hoodoo', 'granite', 'basalt', 'limestone', 'slate', 'snag', 'ocotillo', 'log', 'birchlog', 'stump', 'tumbleweed', 'driftwood', 'lantern'] as const;
const EXTRA_SPECIES: Species[] = [
  { name: 'sandstone', size: [1.0, 2.6], evergreen: true, look: ROCKY('#b0623c', '#d8b88e'), shape: rockPaint('sandstone') },
  { name: 'hoodoo', size: [3.5, 7], evergreen: true, look: ROCKY('#b86a44', '#dcbf96'), shape: rockPaint('hoodoo') },
  { name: 'granite', size: [1.2, 3.2], evergreen: true, look: ROCKY('#99948c', '#a49a90'), shape: rockPaint('granite') },
  { name: 'basalt', size: [1.4, 3.2], evergreen: true, look: ROCKY('#46454a', '#38383a'), shape: rockPaint('basalt') },
  { name: 'limestone', size: [0.9, 2.2], evergreen: true, look: ROCKY('#c6bea8', '#aca698'), shape: rockPaint('limestone') },
  { name: 'slate', size: [0.9, 2.0], evergreen: true, look: ROCKY('#5c636c', '#4e545c'), shape: rockPaint('slate') },
  { name: 'snag', size: [7, 13], look: { leaves: [null, null, null, null], bark: '#8a847c' }, shape: snag() },
  { name: 'ocotillo', size: [2.4, 4.2], look: { leaves: [['#6a9a3a'], ['#5e8a36'], null, null], bark: '#7a6a54', keep: [1, 0.7, 0, 0] }, shape: ocotillo() },
  { name: 'log', size: [0.55, 0.85], evergreen: true, look: { leaves: [null, null, null, null], bark: '#6a5a48' }, shape: none() },
  { name: 'birchlog', size: [0.45, 0.7], evergreen: true, look: { leaves: [null, null, null, null], bark: '#dcd8d0' }, shape: none() },
  { name: 'stump', size: [0.5, 0.85], evergreen: true, look: { leaves: [null, null, null, null], bark: '#6a5a48' }, shape: none() },
  { name: 'tumbleweed', size: [0.6, 1.0], evergreen: true, look: { leaves: [null, null, null, null], bark: '#c0a878' }, shape: none() },
  { name: 'driftwood', size: [0.4, 0.65], evergreen: true, look: { leaves: [null, null, null, null], bark: '#d8d0c2' }, shape: none() },
  { name: 'lantern', size: [1.4, 2.0], evergreen: true, look: { leaves: [null, null, null, null], bark: '#a09c94' }, shape: none() },
];

/** The look of a tree species (its leaf colours per season, blossom, autumn thinning), for the 3D trees. */
export function treeLook(name: string): { leaves: (string[] | null)[]; blossom?: (string[] | null)[]; keep?: number[]; evergreen: boolean } | null {
  const sp = ALL_SPECIES.find((x) => x.name === name);
  return sp ? { leaves: sp.look.leaves, blossom: sp.look.blossom, keep: sp.look.keep, evergreen: !!sp.evergreen } : null;
}

/** Every species in atlas order: trees, shrubs, more trees (16 to a band). */
const ALL_SPECIES = [...SPECIES, ...SHRUB_SPECIES, ...MORE_SPECIES, ...EXTRA_SPECIES];
/** Atlas bands (16 species each). */
export const FLORA_BANDS = Math.ceil(ALL_SPECIES.length / FCOLS);
/** Index of each species in the flora atlas (trees 0..15, shrubs 16..31, more trees 32 on). */
export const FLORA: Record<string, number> = Object.fromEntries([...TREES.map((n, i) => [n, i]), ...SHRUBS.map((n, i) => [n, 16 + i]), ...TREES_MORE.map((n, i) => [n, 32 + i]), ...EXTRAS.map((n, i) => [n, 32 + TREES_MORE.length + i])]);
/** Is this flora index a tree (not a shrub)? (A snag is a dead tree: it stands with the trees.) */
export const isTreeCell = (cell: number): boolean => cell < 16 || (cell >= 32 && cell < 32 + TREES_MORE.length) || cell === FLORA.snag;
/** Rocks (all geologies, rocks.ts), and the small things drawn only in 3D (no billboard beyond the hand-over). */
export const ROCK_CELLS: ReadonlySet<number> = new Set(['boulder', 'sandstone', 'hoodoo', 'granite', 'basalt', 'limestone', 'slate'].map((n) => FLORA[n]));
export const ONLY3D_CELLS: ReadonlySet<number> = new Set(['log', 'birchlog', 'stump', 'tumbleweed', 'driftwood', 'lantern'].map((n) => FLORA[n]));
/** The species name of a flora index. */
export const floraName = (cell: number): string => ALL_SPECIES[cell]?.name ?? '';
/** Billboard sizes (metres) per flora index, and which never lose their leaves. */
export const FLORA_SIZE: [number, number][] = ALL_SPECIES.map((s) => s.size);
export const EVERGREEN: boolean[] = ALL_SPECIES.map((s) => !!s.evergreen);

/**
 * Paint the flora atlases: 16 columns; rows 0..3 the trees in spring, summer,
 * autumn, winter; rows 4..7 the shrubs; rows 8..11 more trees. Each cell CELL × CELL. `colour` is the
 * albedo (alpha: cut-out, SNOWY where snow can sit); `normal` holds each pixel's
 * painted normal (r, g: x right, y up; z is the rest), its occlusion (b) and whether
 * light passes through it (a: 255 leaves, NRM_BARK bark and rock).
 */
/** The flora atlas's pixels (colour, and normals for the light), before they go into canvases. */
export interface FloraData {
  w: number;
  h: number;
  colour: Uint8ClampedArray<ArrayBuffer>;
  normal: Uint8ClampedArray<ArrayBuffer>;
}

/** Paint the flora atlas's pixels. Pure work on arrays, so it can run in a worker (flora-load.ts). */
export function floraAtlasData(seed: number): FloraData {
  const w = CELL * FCOLS;
  const h = CELL * 4 * FLORA_BANDS;
  const colour = new Uint8ClampedArray(w * h * 4);
  const normal = new Uint8ClampedArray(w * h * 4);
  // Empty pixels face the viewer, unoccluded (so mipmaps at the edges stay sensible).
  for (let i = 0; i < normal.length; i += 4) (normal[i] = 128), (normal[i + 1] = 128), (normal[i + 2] = 255), (normal[i + 3] = 255);
  ALL_SPECIES.forEach((sp, idx) => {
    const col = idx % FCOLS;
    const band = Math.floor(idx / FCOLS);
    for (let s = 0 as Season; s < 4; s = (s + 1) as Season) {
      const b = new Buf(CELL, CELL);
      // The same shape in every season: the same seed.
      const rng = new RNG(seed * 31 + idx * 977 + 5);
      const keep = sp.look.keep?.[s] ?? 1;
      sp.shape.build(b, rng, s, sp.look, keep);
      clipMargin(b);
      b.shade(rampsFor(sp.look, s), colour, w, col * CELL, (band * 4 + s) * CELL, { noise: 0.55, nrm: normal });
    }
  });
  return { w, h, colour, normal };
}

/** Pixels painted ahead of time (in a worker), by seed: floraAtlases takes them instead of painting. */
const painted = new Map<number, FloraData>();
export function primeFlora(seed: number, d: FloraData): void {
  painted.set(seed, d);
}

/** The flora atlas as canvases, and its colour pixels (alpha says where the plant is). */
export function floraAtlases(seed: number): { colour: HTMLCanvasElement; normal: HTMLCanvasElement; pixels: Uint8ClampedArray } {
  const d = painted.get(seed) ?? floraAtlasData(seed);
  painted.delete(seed);
  const mk = (data: Uint8ClampedArray<ArrayBuffer>) => {
    const cv = document.createElement('canvas');
    cv.width = d.w;
    cv.height = d.h;
    cv.getContext('2d')!.putImageData(new ImageData(data, d.w, d.h), 0, 0);
    return cv;
  };
  return { colour: mk(d.colour), normal: mk(d.normal), pixels: d.colour };
}

/** Keep a clear pixel border so mipmaps don't bleed between cells. */
function clipMargin(b: Buf): void {
  for (let y = 0; y < b.h; y++)
    for (let x = 0; x < b.w; x++) if (x < 1 || x >= b.w - 1 || y < 1) b.M[y * b.w + x] = 0;
}

// ---- Grass tufts ----------------------------------------------------------------------------

/**
 * Grass: 8 kinds × 4 seasons. Blades are drawn a pixel at a time, back to front,
 * from a dark root to a light tip, curving with their lean; some carry seed heads.
 *   0 fine meadow  1 meadow with clover  2 oat grass (seed heads)  3 short and dense
 *   4 prairie bluestem  5 foxtail  6 desert bunchgrass  7 sedge (wet ground)
 */
export const GRASS_KINDS = 8;
export const GCELL = 96;
export function grassAtlas(seed: number): HTMLCanvasElement {
  const S = GCELL;
  const cv = document.createElement('canvas');
  cv.width = S * GRASS_KINDS;
  cv.height = S * 4;
  const c = cv.getContext('2d')!;
  const img = c.createImageData(cv.width, cv.height);
  const D = img.data;
  // Base / tip colours per season, per kind family.
  const SEASON_LUSH = [
    ['#3c561e', '#68922e', '#a6c45a'],
    ['#344e1c', '#5a7e2a', '#a6b84c'],
    ['#4e4a22', '#9a8640', '#dcc07a'],
    ['#4a4636', '#8a8060', '#c8bc98'],
  ];
  const SEASON_DRY = [
    ['#44542a', '#7a9440', '#c0cc70'],
    ['#5a5228', '#a08c48', '#e0c880'],
    ['#5a4426', '#a8763c', '#dca868'],
    ['#544c3a', '#9a8a68', '#d0c4a0'],
  ];
  const SEASON_DESERT = [
    ['#4e5a3a', '#8a9a6a', '#c8d0a0'],
    ['#5a5a3c', '#a09a6a', '#d8d0a0'],
    ['#5e5438', '#a89468', '#dccca0'],
    ['#56503e', '#9a9078', '#cec4a8'],
  ];
  const SEASON_WET = [
    ['#2e4a1e', '#5a8a2e', '#9cc450'],
    ['#2a441c', '#4a7428', '#86a844'],
    ['#4a4626', '#8a7e3c', '#c4b066'],
    ['#4a4434', '#7e7458', '#b0a684'],
  ];
  const lerp3 = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const put = (x: number, y: number, rgb: RGB, a = 255) => {
    if (x < 1 || y < 1 || x >= cv.width || y >= cv.height) return;
    const o = (y * cv.width + x) * 4;
    D[o] = rgb[0];
    D[o + 1] = rgb[1];
    D[o + 2] = rgb[2];
    D[o + 3] = a;
  };
  for (let s = 0; s < 4; s++)
    for (let k = 0; k < GRASS_KINDS; k++) {
      const rng = new RNG(seed * 13 + k * 101 + 3); // same tuft shape every season
      const fam = k === 6 ? SEASON_DESERT : k === 4 || k === 5 ? SEASON_DRY : k === 7 ? SEASON_WET : SEASON_LUSH;
      const [r0, r1, r2] = fam[s].map(hexRGB);
      const ox = k * S;
      const oy = s * S;
      const blades = k === 3 ? 150 : k === 6 ? 70 : k === 7 ? 60 : 110;
      const hmax = k === 3 ? 0.5 : k === 2 || k === 4 ? 0.98 : k === 7 ? 0.9 : 0.8;
      // Winter: blades flattened and broken; autumn a touch lower.
      const flop = s === 3 ? 0.55 : s === 2 ? 0.85 : 1;
      const list: { x0: number; lean: number; h: number; w: number; tone: number; head: number }[] = [];
      for (let b = 0; b < blades; b++) {
        const spread = k === 6 ? 14 : k === 7 ? 22 : 30;
        const x0 = S / 2 + (rng.next() - 0.5) * 2 * spread * Math.sqrt(rng.next());
        const lean = (x0 - S / 2) / spread * 0.9 + rng.range(-0.5, 0.5) * (s === 3 ? 1.8 : 1);
        const h = rng.range(0.35, 1) * hmax * (S - 6) * flop;
        list.push({ x0, lean, h, w: k === 7 ? 2.4 : k === 4 ? 1.8 : rng.chance(0.3) ? 2 : 1.2, tone: rng.range(-0.15, 0.15), head: rng.next() });
      }
      // Back to front: shorter blades last, so the tuft's front is dense and dark at the root.
      list.sort((a, b) => b.h - a.h);
      for (const bl of list) {
        const steps = Math.ceil(bl.h);
        for (let j = 0; j < steps; j++) {
          const u = j / steps;
          const x = bl.x0 + bl.lean * u * u * bl.h * 0.55;
          const y = S - 2 - j;
          const t = Math.max(0, Math.min(1, u * 1.15 + bl.tone));
          let col = t < 0.5 ? lerp3(r0, r1, t * 2) : lerp3(r1, r2, (t - 0.5) * 2);
          // The side toward the light (left) is brighter.
          const w = Math.max(1, Math.round(bl.w * (1 - u * 0.7)));
          for (let q = 0; q < w; q++) {
            const lit = q === 0 && bl.lean < 0.2 ? 1.12 : q === w - 1 && w > 1 ? 0.84 : 1;
            put(ox + Math.round(x) + q, oy + y, [Math.min(255, col[0] * lit), Math.min(255, col[1] * lit), Math.min(255, col[2] * lit)], u > 0.6 ? SNOWY : 255);
          }
        }
        const tx = Math.round(bl.x0 + bl.lean * bl.h * 0.55);
        const ty = S - 2 - steps;
        // Seed heads: oat spikelets, foxtail brushes, bluestem's turkey-foot, sedge's dark spikes.
        if (k === 2 && bl.head < 0.35 && s !== 0) {
          const hc: RGB = s === 1 ? [214, 196, 128] : s === 2 ? [226, 196, 130] : [200, 186, 150];
          for (let q = 0; q < 6; q++) put(ox + tx + (q % 2 ? 1 : -1) * (1 + (q >> 1)), oy + ty + 2 + q * 2, hc, SNOWY);
        }
        if (k === 5 && bl.head < 0.4) {
          const hc: RGB = s === 0 ? [150, 180, 90] : s === 1 ? [196, 186, 110] : s === 2 ? [212, 180, 110] : [190, 176, 140];
          for (let q = 0; q < 7; q++) for (let p = -1; p <= 1; p++) if (rng.chance(0.75)) put(ox + tx + p + Math.round(bl.lean * q * 0.3), oy + ty + q, [hc[0] - q * 4, hc[1] - q * 4, hc[2] - q * 3], SNOWY);
        }
        if (k === 4 && bl.head < 0.25 && s >= 1) {
          const hc: RGB = s === 1 ? [140, 96, 110] : [170, 100, 60];
          for (let q = 0; q < 3; q++) for (let j = 0; j < 6; j++) put(ox + tx + (q - 1) * (j >> 1), oy + ty + j, hc, SNOWY);
        }
        if (k === 7 && bl.head < 0.15) for (let q = 0; q < 5; q++) put(ox + tx, oy + ty + q, [70, 60, 40], SNOWY);
      }
      // Clover and little leaves at the root of the meadow kinds; spring and summer flowers in a few.
      if (k === 1 && s < 3)
        for (let q = 0; q < 18; q++) {
          const x = ox + S / 2 + Math.round(rng.range(-26, 26));
          const y = oy + S - 3 - rng.int(0, 6);
          const g = lerp3(r1, r2, 0.3);
          put(x, y, g);
          put(x + 1, y, lerp3(g, r2, 0.4));
          put(x, y - 1, lerp3(g, r2, 0.6));
          if (s <= 1 && q % 5 === 0) {
            put(x, y - 3, [240, 236, 232], SNOWY);
            put(x + 1, y - 3, [226, 210, 220], SNOWY);
          }
        }
      if (k === 0 && s <= 1)
        for (let q = 0; q < 5; q++) {
          const x = ox + S / 2 + Math.round(rng.range(-24, 24));
          const y = oy + S - Math.round(rng.range(20, 50));
          const col: RGB = s === 0 ? [246, 214, 70] : [240, 240, 228];
          put(x, y, col, SNOWY);
          put(x + 1, y, col, SNOWY);
        }
    }
  c.putImageData(img, 0, 0);
  return cv;
}

// ---- Wildflowers --------------------------------------------------------------------------

/** 8 kinds of wildflower clump × 4 seasons (winter: dry seed heads). */
export const FLOWER_KINDS = 8;
export const FCELL = 48;
export function flowerAtlas(seed: number): HTMLCanvasElement {
  const S = FCELL;
  const cv = document.createElement('canvas');
  cv.width = S * FLOWER_KINDS;
  cv.height = S * 4;
  const c = cv.getContext('2d')!;
  const img = c.createImageData(cv.width, cv.height);
  const D = img.data;
  const put = (x: number, y: number, rgb: RGB, a = 255) => {
    if (x < 1 || y < 1 || x >= cv.width || y >= cv.height) return;
    const o = (y * cv.width + x) * 4;
    D[o] = rgb[0];
    D[o + 1] = rgb[1];
    D[o + 2] = rgb[2];
    D[o + 3] = a;
  };
  // Per season: colours of the 8 kinds (petal, centre). Spring: buttercup, daisy, bluebell, pink campion,
  // dandelion, cow parsley, violet, cherry-pink clover. Summer: poppy, cornflower, ox-eye, mallow, yarrow,
  // knapweed, St John's wort, chicory. Autumn: aster, goldenrod, ragwort, heather, ironweed, tansy, aster, seedheads.
  const P: [string, string][][] = [
    [['#f4d43a', '#c89a20'], ['#f6f4ec', '#f0c030'], ['#6a6ad0', '#4a4aa8'], ['#e87aa8', '#c04a80'], ['#f0c828', '#d8a018'], ['#f2f0e2', '#d8d6c4'], ['#8a5ac8', '#f0d040'], ['#e8a0c0', '#c87098']],
    [['#d83a2a', '#3a2020'], ['#4a78d8', '#2a48a0'], ['#f6f4ea', '#e8b828'], ['#d070b0', '#a04888'], ['#f0ece0', '#d8d0b8'], ['#a060b8', '#784890'], ['#f0c030', '#c89020'], ['#7a9ae8', '#5a78c8']],
    [['#9a78d0', '#f0c040'], ['#e0b828', '#b89020'], ['#e8c030', '#c09020'], ['#b06aa8', '#8a4a88'], ['#8a4aa0', '#6a3a80'], ['#d8b030', '#a88a20'], ['#b090e0', '#e8c040'], ['#a89068', '#806848']],
    [['#8a7458', '#6a5a44'], ['#a89474', '#7a6a54'], ['#7a6a52', '#5a4c3c'], ['#9a8a6a', '#6a5e4a'], ['#b0a080', '#8a7a60'], ['#8a7a5e', '#6a5c48'], ['#9a8462', '#7a6a50'], ['#a08a6a', '#806c54']],
  ];
  for (let s = 0; s < 4; s++)
    for (let k = 0; k < FLOWER_KINDS; k++) {
      const rng = new RNG(seed * 7 + k * 31 + 11);
      const ox = k * S;
      const oy = s * S;
      const [pet, mid] = P[s][k].map(hexRGB);
      const stem: RGB = s === 3 ? [110, 96, 70] : s === 2 ? [96, 110, 54] : [72, 112, 44];
      const n = 9 + rng.int(0, 6);
      for (let q = 0; q < n; q++) {
        const x0 = S / 2 + Math.round(rng.range(-16, 16));
        const h = Math.round(rng.range(12, 38));
        const lean = rng.range(-0.25, 0.25);
        for (let j = 0; j < h; j++) put(ox + Math.round(x0 + lean * j), oy + S - 2 - j, j % 7 === 3 ? [stem[0] + 30, stem[1] + 30, stem[2] + 10] : stem);
        const tx = ox + Math.round(x0 + lean * h);
        const ty = oy + S - 2 - h;
        const big = k === 0 || k === 2 ? 1 : k === 4 && s === 1 ? 2 : 1;
        if (s === 3) {
          // Dry heads.
          put(tx, ty, pet, SNOWY);
          put(tx, ty - 1, mid, SNOWY);
          continue;
        }
        if (k === 5 && s === 0) {
          // Cow parsley: a lacy umbel.
          for (let a = -3; a <= 3; a++) put(tx + a, ty - (3 - Math.abs(a)) * 0.5, pet, SNOWY);
          continue;
        }
        // Petals round a centre, lit on top.
        for (let a = -big; a <= big; a++)
          for (let b2 = -big; b2 <= big; b2++) {
            if (Math.abs(a) + Math.abs(b2) > big + 1) continue;
            const lit = b2 < 0 ? 1.12 : b2 > 0 ? 0.82 : 1;
            put(tx + a, ty + b2, [Math.min(255, pet[0] * lit), Math.min(255, pet[1] * lit), Math.min(255, pet[2] * lit)], b2 < 0 ? SNOWY : 255);
          }
        put(tx + 1, ty + 1, mid);
        if (big > 1) put(tx, ty, mid);
      }
    }
  c.putImageData(img, 0, 0);
  return cv;
}
