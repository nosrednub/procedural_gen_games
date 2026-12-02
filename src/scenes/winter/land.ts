// The winter land as FUNCTIONS OF WORLD POSITION, so neighbouring chunks
// always agree: forest density (clearings, woodland edge, deep forest), large
// frozen lakes, frozen creeks, and packed-snow trails. Each chunk asks these
// what crosses it and paints its own share of the ground.
//
// Surface kinds on the ground canvas (they pick the track style, and the wind
// reshade only repaints kind 0, so every painted feature gets its own kind):
//   0 snow, 1 ice, 2 trail, 4 creek bank / lake shore, 5 painted vignette ground.
import { RNG, Noise2D, fbm, smoothstep, clamp } from '../../engine/rng';
import type { Chunk } from '../../engine/chunks';
import type { Place } from '../../engine/world';

export const ICE = 1;
export const TRAIL = 2;
export const BANK = 4;
export const PAINTED = 5;

const TRAIL_EW = 120; // z spacing of the east-west trails
const TRAIL_NS = 170; // x spacing of the north-south trails
const CREEK_SP = 210; // x spacing of creeks (they run roughly north-south)
const TRAIL_HALF = 0.9;

type P = { x: number; z: number };

/** A point on a trail or creek inside this chunk, with its direction. */
export interface PathPt extends P {
  dx: number;
  dz: number;
  /** Creek half width (0 for trails). */
  h: number;
}

/** Extra data hung on a place (places are plain objects; activities read these). */
export type PlaceX<T> = Place & T;
export const placeOf = <T>(p: Place) => p as PlaceX<T>;

export class Land {
  private fa: number;
  private fb: number;
  private lakeT: number;
  private pondT: number;
  private grandT: number;
  private offEW: number;
  private offNS: number;
  private offC: number;

  /** 0 open .. 1 wooded (the viewer's "trees" slider; 0.5 is the default balance). */
  constructor(readonly noise: Noise2D, rng: RNG, readonly flora = 0.5) {
    // Calibrate on this seed's own noise so every seed gets the same shares:
    // ~70% clearing, ~17% woodland edge, ~12% forest, ~3% lake.
    const f: number[] = [];
    const l: number[] = [];
    const m: number[] = [];
    const gr: number[] = [];
    const s = new RNG(0x51ed);
    for (let i = 0; i < 2500; i++) {
      const x = s.range(-4000, 4000);
      const z = s.range(-4000, 4000);
      f.push(this.forestRaw(x, z));
      l.push(this.lakeRaw(x, z));
      m.push(this.pondRaw(x, z));
    }
    // The grandest lakes are rare, so the calibration needs more samples.
    for (let i = 0; i < 9000; i++) gr.push(this.grandRaw(s.range(-9000, 9000), s.range(-9000, 9000)));
    f.sort((a, b) => a - b);
    l.sort((a, b) => a - b);
    m.sort((a, b) => a - b);
    gr.sort((a, b) => a - b);
    const q = (a: number[], p: number) => a[Math.floor(a.length * p)];
    const lean = rng.range(-0.03, 0.03); // a little more or less forest per seed
    // The share of open clearing follows the trees slider: ~82% at 0, ~62% by
    // default, ~42% at 1 (the deep-forest share grows with it).
    const open = 0.82 - 0.4 * flora;
    this.fa = q(f, open + lean);
    this.fb = q(f, Math.min(0.985, 0.965 - 0.12 * (flora - 0.5) + lean * 0.2));
    // Water at three scales (all world-space, so chunk seams never show): lakes
    // (~2%, 100-300 units across), now and then a vast lake (~1.2%, a few hundred
    // across), and mid ponds (~2%, 10-40 units across). Small ponds and puddles
    // come per chunk (sites.ts).
    this.lakeT = q(l, 0.968);
    this.pondT = q(m, 0.98);
    this.grandT = q(gr, 0.988);
    this.offEW = rng.range(0, TRAIL_EW);
    this.offNS = rng.range(0, TRAIL_NS);
    this.offC = rng.range(0, CREEK_SP);
    // The opening view sits where four chunks meet; one of them is promised a pond or a cabin.
    this.openCx = rng.chance(0.5) ? 0 : -1;
    this.openCz = rng.chance(0.5) ? 0 : -1;
    this.openKind = rng.chance(0.55) ? 'pond' : 'cabin';
  }

  private openCx: number;
  private openCz: number;
  private openKind: 'pond' | 'cabin';

  /** Is this the chunk that holds the opening view's landmark? */
  opening(c: Chunk): 'pond' | 'cabin' | null {
    return c.cx === this.openCx && c.cz === this.openCz ? this.openKind : null;
  }

  /** A spot in the opening chunk close to the middle of the first view. */
  openingSpot(c: Chunk, r: RNG, ok: (x: number, z: number) => boolean): P | null {
    const sx = c.cx === 0 ? 1 : -1;
    const sz = c.cz === 0 ? 1 : -1;
    for (let i = 0; i < 40; i++) {
      const x = sx * r.range(6, 15 + i * 0.3);
      const z = sz * r.range(5, 12 + i * 0.3);
      if (ok(x, z)) return { x, z };
    }
    return null;
  }

  private forestRaw(x: number, z: number): number {
    return fbm(this.noise, x / 140 + 300.5, z / 140 + 41.2, 3);
  }
  private lakeRaw(x: number, z: number): number {
    return fbm(this.noise, x / 300 - 120.3, z / 300 + 77.7, 3);
  }
  private pondRaw(x: number, z: number): number {
    return this.tier(x / 80 - 77.2, z / 80 + 140.9, 0);
  }
  private grandRaw(x: number, z: number): number {
    return this.tier(x / 650 + 410.7, z / 650 - 88.3, 0);
  }
  /** Three-octave fbm (as `fbm`) that gives up early (returning -1) when even the best case stays under `floor`. */
  private tier(x: number, y: number, floor: number): number {
    const n = this.noise;
    const a = n(x, y) * 0.5;
    if (floor > 0 && (a + 0.375) / 0.875 < floor) return -1;
    const x2 = x * 2 + 17.3;
    const y2 = y * 2 + 9.1;
    const b = a + n(x2, y2) * 0.25;
    if (floor > 0 && (b + 0.125) / 0.875 < floor) return -1;
    return (b + n(x2 * 2 + 17.3, y2 * 2 + 9.1) * 0.125) / 0.875;
  }
  /** 0 at the opening view, 1 well away from it: keeps the first shot open and calm. */
  private away(x: number, z: number): number {
    return smoothstep(24, 90, Math.hypot(x, z));
  }

  /** Forest density 0..1: 0 = open clearing, ~0.3 = woodland edge, > 0.7 deep forest. */
  density(x: number, z: number): number {
    return smoothstep(this.fa, this.fb, this.forestRaw(x, z)) * (0.12 + 0.88 * this.away(x, z));
  }

  /** Lake depth: < 0 on land, 0 at the shoreline, ~1 far out on the ice. */
  lake(x: number, z: number): number {
    const away = this.away(x, z);
    const a = (this.lakeRaw(x, z) - 0.1 * (1 - away) - this.lakeT) / 0.04;
    const b = this.grandDepth(x, z, away);
    const c = this.pondDepth(x, z, away);
    return a > b ? (a > c ? a : c) : b > c ? b : c;
  }
  /** Depth of the vast lakes alone (-9 well away from one). Their shores wander in bays and points. */
  grandDepth(x: number, z: number, away = this.away(x, z)): number {
    const raw = this.tier(x / 650 + 410.7, z / 650 - 88.3, this.grandT - 0.06);
    if (raw < 0) return -9;
    const wob = (this.noise(x / 34 + 7.7, z / 34 - 5.1) - 0.5) * 0.9 + (this.noise(x / 11 - 3, z / 11 + 9) - 0.5) * 0.25;
    return (raw - 0.22 * (1 - away) - this.grandT) / 0.025 + wob;
  }
  /** Depth of the mid ponds alone. */
  pondDepth(x: number, z: number, away = this.away(x, z)): number {
    const raw = this.tier(x / 80 - 77.2, z / 80 + 140.9, this.pondT - 0.04);
    if (raw < 0) return -9;
    return (raw - 0.1 * (1 - away) - this.pondT) / 0.045;
  }
  /**
   * >= 0 on a snowy island out on a lake, 0 at the beach, larger inland; -1 if
   * not an island. `v` is `lake(x, z)`. Small islets in any lake, and now and
   * then a big wooded island well out in a vast one.
   */
  islandAt(v: number, x: number, z: number): number {
    if (v < 0.7) return -1;
    const s = this.noise(x / 13 + 3.3, z / 13 - 9.1) - 0.875;
    if (s > 0) return s;
    if (v > 2.5) {
      const b = this.noise(x / 38 + 51.1, z / 38 - 27.3) - 0.82;
      if (b > 0) return b * 0.6;
    }
    return -1;
  }
  island(x: number, z: number): boolean {
    return this.islandAt(this.lake(x, z), x, z) > 0;
  }
  /** On the ice of a lake (not on an island). */
  onIce(x: number, z: number, grow = 0): boolean {
    const v = this.lake(x, z);
    return v > -grow && this.islandAt(v, x, z) <= 0;
  }

  // ---- Trails ---------------------------------------------------------------------
  trailZ(k: number, x: number): number {
    return this.offEW + k * TRAIL_EW + (fbm(this.noise, x / 70 + 90.7, k * 5.13 + 11.9, 3) - 0.5) * 50;
  }
  trailX(k: number, z: number): number {
    return this.offNS + k * TRAIL_NS + (fbm(this.noise, z / 70 - 40.3, k * 6.71 + 31.1, 3) - 0.5) * 50;
  }
  /** North-south trails only run in stretches (0..1 how present). */
  nsOn(k: number, z: number): number {
    return smoothstep(0.46, 0.52, fbm(this.noise, z / 110 + k * 13.7, 500.5 + k * 2.3, 2));
  }
  /** Distance to the nearest trail centre line. */
  trailDist(x: number, z: number): number {
    const k = Math.round((z - this.offEW) / TRAIL_EW);
    let d = 1e9;
    for (const j of [k - 1, k, k + 1]) {
      const s = this.trailZ(j, x + 0.5) - this.trailZ(j, x - 0.5);
      d = Math.min(d, Math.abs(z - this.trailZ(j, x)) / Math.sqrt(1 + s * s));
    }
    const m = Math.round((x - this.offNS) / TRAIL_NS);
    for (const j of [m - 1, m, m + 1]) {
      if (this.nsOn(j, z) < 0.5) continue;
      const s = this.trailX(j, z + 0.5) - this.trailX(j, z - 0.5);
      d = Math.min(d, Math.abs(x - this.trailX(j, z)) / Math.sqrt(1 + s * s));
    }
    return d;
  }

  // ---- Creeks ---------------------------------------------------------------------
  creekX(k: number, z: number): number {
    return this.offC + k * CREEK_SP + (fbm(this.noise, z / 50 + k * 9.1, 222.2, 3) - 0.5) * 64;
  }
  /** Creek half width at z (0 where it runs under the snow). */
  creekHalf(k: number, z: number): number {
    const gate = smoothstep(0.44, 0.52, fbm(this.noise, z / 170 + k * 7.7, 900.1 + k * 3.1, 2));
    return gate * (0.8 + 0.8 * this.noise(z / 22, k * 3.3 + 7));
  }
  /** Distance to the nearest creek's ice edge (negative inside), and its half width. */
  creekDist(x: number, z: number): number {
    const k = Math.round((x - this.offC) / CREEK_SP);
    let d = 1e9;
    for (const j of [k - 1, k, k + 1]) {
      const h = this.creekHalf(j, z);
      if (h < 0.05) continue;
      const s = this.creekX(j, z + 0.5) - this.creekX(j, z - 0.5);
      d = Math.min(d, Math.abs(x - this.creekX(j, z)) / Math.sqrt(1 + s * s) - h);
    }
    return d;
  }

  /** Is this a fine spot for something solid (tree, cabin, vignette) of radius r? */
  dry(x: number, z: number, r: number): boolean {
    return this.lake(x, z) < -0.25 - r * 0.03 && this.creekDist(x, z) > r + 1.2 && this.trailDist(x, z) > r + TRAIL_HALF + 0.4;
  }

  // ---- Painting ---------------------------------------------------------------------

  /**
   * Paint everything world-space that crosses chunk `c` (lake ice and shore,
   * creek, trails) and register places for it. Call after fillNoise, before
   * the chunk's own ponds and vignettes.
   */
  paint(c: Chunk): Site {
    const site: Site = { lake: 0, creek: [], trails: [], crossings: [], forks: [] };
    this.paintLake(c, site);
    this.paintCreeks(c, site);
    this.paintTrails(c, site);
    return site;
  }

  private paintLake(c: Chunk, site: Site): void {
    const g = c.ground;
    // A coarse look first: most chunks have no lake anywhere near.
    let max = -9;
    for (let z = c.z0; z <= c.z0 + c.size; z += 4) for (let x = c.x0; x <= c.x0 + c.size; x += 4) max = Math.max(max, this.lake(x, z));
    if (max < -0.6) return;
    const img = g.ctx.getImageData(0, 0, g.tw, g.th);
    const d = img.data;
    const n = this.noise;
    let ice = 0;
    // The lake field is smooth: sample it every 2 texels and interpolate (4x fewer noise calls).
    const gw = (g.tw >> 1) + 1;
    const gh = (g.th >> 1) + 1;
    const grid = new Float32Array(gw * gh);
    for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) grid[j * gw + i] = this.lake(g.wx(i * 2), g.wz(j * 2));
    for (let py = 0; py < g.th; py++) {
      const z = g.wz(py);
      const j0 = py >> 1;
      const fy = (py & 1) * 0.5;
      for (let px = 0; px < g.tw; px++) {
        const x = g.wx(px);
        const i0 = px >> 1;
        const fx = (px & 1) * 0.5;
        const a0 = grid[j0 * gw + i0];
        const a1 = grid[j0 * gw + Math.min(gw - 1, i0 + 1)];
        const b0 = grid[Math.min(gh - 1, j0 + 1) * gw + i0];
        const b1 = grid[Math.min(gh - 1, j0 + 1) * gw + Math.min(gw - 1, i0 + 1)];
        const v = (a0 + (a1 - a0) * fx) * (1 - fy) + (b0 + (b1 - b0) * fx) * fy;
        if (v < -0.45) continue;
        const i = py * g.tw + px;
        const j = i * 4;
        if (v < 0) {
          // The shore: a bright snowy rim with a soft blue shadow just behind it.
          // Only the rim is kept (kind BANK); behind it the ordinary snow carries on,
          // so a wide lake does not wear a pale ribbon the wind-blown snow lacks.
          if (v > -0.12) {
            g.surface[i] = BANK;
            d.set([246, 249, 255], j);
          }
          continue;
        }
        const iv = v > 0.7 ? this.islandAt(v, x, z) : -1;
        if (iv > 0) {
          g.surface[i] = BANK;
          const rim = iv < 0.01;
          d.set(rim ? [246, 249, 255] : [d[j], d[j + 1], d[j + 2]], j);
          continue;
        }
        ice++;
        g.surface[i] = ICE;
        // Ice: paler near the shore, deeper blue far out; wind-polished streaks
        // and patches of drifted snow lying on it.
        const deep = clamp(v / 1.6, 0, 1);
        const streak = n(x / 26 + 40, z / 4 + 11);
        const drift = n(x / 16 - 70, z / 4 + 30) * 0.7 + n(x / 5 + 13, z / 5) * 0.3;
        let r = 186 - 40 * deep;
        let gg = 208 - 32 * deep;
        let b = 232 - 18 * deep;
        if (streak > 0.68) (r += 14), (gg += 12), (b += 8);
        if (drift > 0.7) {
          const k = smoothstep(0.7, 0.85, drift) * 0.75;
          r += (232 - r) * k;
          gg += (238 - gg) * k;
          b += (252 - b) * k;
        }
        if (v < 0.08) (r = 214), (gg = 228), (b = 244); // the first ice is milky
        d[j] = r;
        d[j + 1] = gg;
        d[j + 2] = b;
      }
    }
    g.ctx.putImageData(img, 0, 0);
    site.lake = ice / (g.tw * g.th);
    if (!ice) return;
    // Cracks and pressure ridges, drawn only where the ice is.
    const r = c.rng.fork();
    const cx = g.ctx;
    for (let i = 0; i < 9; i++) {
      let x = c.x0 + r.next() * c.size;
      let z = c.z0 + r.next() * c.size;
      if (this.lake(x, z) < 0.3) continue;
      const ridge = i < 2;
      let a = r.range(0, 6.28);
      const steps = r.int(6, ridge ? 22 : 12);
      for (let s = 0; s < steps; s++) {
        const nx = x + Math.cos(a) * r.range(0.8, 1.6);
        const nz = z + Math.sin(a) * r.range(0.6, 1.2);
        if (this.lake(nx, nz) < 0.15 || this.island(nx, nz)) break;
        cx.lineWidth = 1;
        if (ridge) {
          cx.strokeStyle = 'rgba(120,150,196,0.7)';
          cx.beginPath();
          cx.moveTo(g.tx(x), g.ty(z) + 1.5);
          cx.lineTo(g.tx(nx), g.ty(nz) + 1.5);
          cx.stroke();
          cx.strokeStyle = 'rgba(250,252,255,0.95)';
          cx.lineWidth = 2;
        } else cx.strokeStyle = 'rgba(80,110,160,0.45)';
        cx.beginPath();
        cx.moveTo(g.tx(x), g.ty(z));
        cx.lineTo(g.tx(nx), g.ty(nz));
        cx.stroke();
        if (!ridge && r.chance(0.25)) a += r.range(-1.2, 1.2);
        else a += r.range(-0.4, 0.4);
        x = nx;
        z = nz;
      }
    }
  }

  private paintCreeks(c: Chunk, site: Site): void {
    const g = c.ground;
    const cx = g.ctx;
    const k0 = Math.floor((c.x0 - 60 - this.offC) / CREEK_SP);
    const k1 = Math.ceil((c.x0 + c.size + 60 - this.offC) / CREEK_SP);
    for (let k = k0; k <= k1; k++) {
      const pts: PathPt[] = [];
      for (let z = c.z0 - 3; z <= c.z0 + c.size + 3; z += 0.6) {
        const x = this.creekX(k, z);
        const h = this.lake(x, z) > -0.2 ? 0 : this.creekHalf(k, z);
        const nx = this.creekX(k, z + 0.6);
        const l = Math.hypot(nx - x, 0.6);
        pts.push({ x, z, h, dx: (nx - x) / l, dz: 0.6 / l });
      }
      if (!pts.some((p) => p.h > 0.05 && p.x > c.x0 - 4 && p.x < c.x0 + c.size + 4)) continue;
      const band = (extra: number, style: string, scale = 1) => {
        cx.strokeStyle = style;
        cx.lineCap = 'round';
        for (let i = 1; i < pts.length; i++) {
          const a = pts[i - 1];
          const b = pts[i];
          const h = Math.min(a.h, b.h);
          if (h < 0.05) continue;
          cx.lineWidth = (h * scale + extra) * 2 * g.tpu;
          cx.beginPath();
          cx.moveTo(g.tx(a.x), g.ty(a.z));
          cx.lineTo(g.tx(b.x), g.ty(b.z));
          cx.stroke();
        }
      };
      // Bank shadow, a bright snowy lip, then the ice with a paler middle.
      band(1.0, 'rgb(204,212,240)');
      band(0.35, 'rgb(246,249,255)');
      band(0, 'rgb(150,184,218)');
      band(0, 'rgb(176,204,232)', 0.55);
      band(0, 'rgba(226,238,250,0.8)', 0.12);
      // Surfaces: the bank keeps its paint (kind BANK), the ice takes skate scratches.
      const poly = (w: (h: number) => number) => {
        const out: P[] = [];
        for (const p of pts) out.push({ x: p.x - p.dz * w(p.h), z: p.z + p.dx * w(p.h) });
        for (let i = pts.length - 1; i >= 0; i--) {
          const p = pts[i];
          out.push({ x: p.x + p.dz * w(p.h), z: p.z - p.dx * w(p.h) });
        }
        return out;
      };
      g.markSurface(BANK, poly((h) => (h > 0.05 ? h + 1.1 : 0)));
      g.markSurface(ICE, poly((h) => (h > 0.05 ? h : 0)));
      // The longest unbroken stretch of good ice well inside the chunk (for activities).
      let run: PathPt[] = [];
      for (const p of pts) {
        if (p.h > 0.5 && p.x > c.x0 + 5 && p.x < c.x0 + c.size - 5 && p.z > c.z0 + 5 && p.z < c.z0 + c.size - 5) run.push(p);
        else run = [];
        if (run.length > site.creek.length) site.creek = run.slice();
      }
      // Where a trail crosses the creek there is a footbridge: look for the
      // trail's side changing between consecutive creek points.
      const j0 = Math.floor((c.z0 - 40 - this.offEW) / TRAIL_EW);
      for (let j = j0; j <= j0 + 2; j++) {
        for (let i = 1; i < pts.length; i++) {
          const a = pts[i - 1];
          const b = pts[i];
          const fa = a.z - this.trailZ(j, a.x);
          const fb = b.z - this.trailZ(j, b.x);
          if (fa * fb > 0) continue;
          const u = fa / (fa - fb || 1);
          const x = a.x + (b.x - a.x) * u;
          const z = a.z + (b.z - a.z) * u;
          const h = Math.max(a.h, b.h);
          if (h < 0.4 || this.lake(x, z) > -0.5) continue;
          if (x < c.x0 + 4 || x > c.x0 + c.size - 4 || z < c.z0 + 4 || z > c.z0 + c.size - 4) continue;
          const s = this.trailZ(j, x + 0.5) - this.trailZ(j, x - 0.5);
          const l = Math.sqrt(1 + s * s);
          site.crossings.push({ x, z, h, dx: 1 / l, dz: s / l });
        }
      }
    }
  }

  private paintTrails(c: Chunk, site: Site): void {
    const g = c.ground;
    const runs: PathPt[][] = [];
    // East-west trails.
    const j0 = Math.floor((c.z0 - 40 - this.offEW) / TRAIL_EW);
    for (let j = j0; j <= j0 + 2; j++) {
      const pts: PathPt[] = [];
      for (let x = c.x0 - 2; x <= c.x0 + c.size + 2; x += 1) {
        const z = this.trailZ(j, x);
        const nz = this.trailZ(j, x + 1);
        const l = Math.hypot(1, nz - z);
        pts.push({ x, z, h: this.lake(x, z) > -0.3 || this.creekDist(x, z) < 0.1 ? 0 : 1, dx: 1 / l, dz: (nz - z) / l });
      }
      if (pts.some((p) => p.z > c.z0 - 3 && p.z < c.z0 + c.size + 3)) runs.push(pts);
    }
    // North-south trails (only where they run).
    const m0 = Math.floor((c.x0 - 40 - this.offNS) / TRAIL_NS);
    for (let m = m0; m <= m0 + 2; m++) {
      const pts: PathPt[] = [];
      for (let z = c.z0 - 2; z <= c.z0 + c.size + 2; z += 1) {
        const x = this.trailX(m, z);
        const nx = this.trailX(m, z + 1);
        const l = Math.hypot(1, nx - x);
        pts.push({ x, z, h: this.lake(x, z) > -0.3 || this.creekDist(x, z) < 0.1 ? 0 : this.nsOn(m, z), dx: (nx - x) / l, dz: 1 / l });
      }
      if (pts.some((p) => p.h > 0.5 && p.x > c.x0 - 3 && p.x < c.x0 + c.size + 3)) runs.push(pts);
      // Forks: where this trail meets an east-west one, a signpost.
      for (let j = j0; j <= j0 + 2; j++) {
        let x = this.trailX(m, c.z);
        let z = this.trailZ(j, x);
        for (let it = 0; it < 6; it++) (x = this.trailX(m, z)), (z = this.trailZ(j, x));
        if (this.nsOn(m, z) < 0.7 || this.lake(x, z) > -0.5 || this.creekDist(x, z) < 4) continue;
        if (x > c.x0 + 6 && x < c.x0 + c.size - 6 && z > c.z0 + 6 && z < c.z0 + c.size - 6) site.forks.push({ x, z, h: 0, dx: 1, dz: 0 });
      }
    }
    const cx = g.ctx;
    const stroke = (pts: PathPt[], w: number, style: string, off = 0) => {
      cx.strokeStyle = style;
      cx.lineCap = 'round';
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1];
        const b = pts[i];
        const h = Math.min(a.h, b.h);
        if (h < 0.1) continue;
        cx.lineWidth = Math.max(1, w * h * 2 * g.tpu);
        cx.beginPath();
        cx.moveTo(g.tx(a.x - a.dz * off), g.ty(a.z + a.dx * off));
        cx.lineTo(g.tx(b.x - b.dz * off), g.ty(b.z + b.dx * off));
        cx.stroke();
      }
    };
    const r = c.rng.fork();
    for (const pts of runs) {
      // Packed snow: a soft shoulder, the trodden band, two old sled lines and scattered prints.
      stroke(pts, TRAIL_HALF + 0.3, 'rgba(222,228,248,0.7)');
      stroke(pts, TRAIL_HALF, 'rgb(214,221,244)');
      cx.lineCap = 'butt';
      stroke(pts, 0.03, 'rgba(184,194,228,0.8)', 0.35);
      stroke(pts, 0.03, 'rgba(184,194,228,0.8)', -0.35);
      cx.fillStyle = 'rgba(190,200,232,0.9)';
      for (const p of pts) {
        if (p.h < 0.5) continue;
        for (let k = 0; k < 2; k++) if (r.chance(0.5)) cx.fillRect(Math.round(g.tx(p.x + r.range(-0.6, 0.6))), Math.round(g.ty(p.z + r.range(-0.6, 0.6))), 1, 1);
      }
      const out: P[] = [];
      const w = TRAIL_HALF + 0.35;
      for (const p of pts) out.push({ x: p.x - p.dz * w * p.h, z: p.z + p.dx * w * p.h });
      for (let i = pts.length - 1; i >= 0; i--) out.push({ x: pts[i].x + pts[i].dz * w * pts[i].h, z: pts[i].z - pts[i].dx * w * pts[i].h });
      g.markSurface(TRAIL, out);
      const inner = pts.filter((p) => p.h > 0.6 && p.x > c.x0 + 3 && p.x < c.x0 + c.size - 3 && p.z > c.z0 + 3 && p.z < c.z0 + c.size - 3);
      if (inner.length > site.trails.length) site.trails = inner;
    }
  }
}

/** What the world-space land put into one chunk. */
export interface Site {
  /** Share of the chunk that is lake ice. */
  lake: number;
  /** Creek centre-line points well inside the chunk. */
  creek: PathPt[];
  /** The longest run of trail points inside the chunk. */
  trails: PathPt[];
  /** Trail-over-creek crossings (footbridges). */
  crossings: PathPt[];
  /** Trail forks (signposts). */
  forks: PathPt[];
}

// ---- Ponds and puddles (per chunk) --------------------------------------------------

/** Paint a frozen pond (any size) as a wobbly ellipse; returns its outline. */
export function paintPond(c: Chunk, x: number, z: number, rx: number, rz: number, r: RNG): P[] {
  const g = c.ground;
  const wob = [r.range(0, 6.28), r.range(0, 6.28), r.range(0, 6.28)];
  const k = (th: number) => 1 + 0.12 * Math.sin(2 * th + wob[0]) + 0.08 * Math.sin(3 * th + wob[1]) + 0.05 * Math.sin(5 * th + wob[2]);
  const pts = Array.from({ length: 48 }, (_, i) => {
    const th = (i / 48) * Math.PI * 2;
    return { x: x + Math.cos(th) * rx * k(th), z: z + Math.sin(th) * rz * k(th) };
  });
  const rim = pts.map((p) => ({ x: x + (p.x - x) * 1.08 + Math.sign(p.x - x) * 0.25, z: z + (p.z - z) * 1.08 + Math.sign(p.z - z) * 0.25 }));
  g.markSurface(BANK, rim);
  g.markSurface(ICE, pts);
  const cx = g.ctx;
  const px = g.tx(x);
  const py = g.ty(z);
  cx.save();
  g.outline(pts);
  const grad = cx.createRadialGradient(px, py, 2, px, py, Math.max(rx, 2) * 9.6);
  grad.addColorStop(0, rx < 3 ? '#c4daee' : '#b4cfe6');
  grad.addColorStop(1, rx < 3 ? '#a4c2de' : '#8fb0d2');
  cx.fillStyle = grad;
  cx.fill();
  cx.clip();
  cx.strokeStyle = 'rgba(255,255,255,0.28)';
  cx.lineWidth = 1;
  for (let i = 0; i < Math.round(rx * 3); i++) {
    const x0 = px + r.range(-1, 1) * rx * 8;
    const y0 = py + r.range(-1, 1) * rz * 8;
    const a = r.range(0, Math.PI);
    const len = r.range(4, Math.min(36, rx * 5));
    cx.beginPath();
    cx.moveTo(x0, y0);
    cx.lineTo(x0 + Math.cos(a) * len, y0 + Math.sin(a) * len * 0.6);
    cx.stroke();
  }
  cx.restore();
  g.outline(pts);
  cx.strokeStyle = 'rgba(246,249,255,0.9)';
  cx.lineWidth = 3;
  cx.stroke();
  return pts;
}
