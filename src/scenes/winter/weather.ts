// Living weather for Winter Clearing.
//
// - Weather: a slow, seeded chain of states (clear, flurries, steady snow,
//   heavy snow, a blizzard spell, the sparkle after a storm). Each seed has its
//   own climate (calm or stormy). Every number the scene uses (snow amount,
//   flake mix, fall speed, wind, haze) eases toward the current state over tens
//   of seconds, so nothing switches abruptly.
// - Gust fronts: bands of strong wind that sweep across the world from upwind
//   (wind always blows toward +x). They are WORLD-SPACE functions of (x, z, t),
//   so every chunk agrees: where a front has passed, the snow is scoured into
//   wind-packed patches that slowly fill in again.
// - Painter: the one paint function every chunk's ground uses (fresh snow,
//   scoured patches, sparkle, snow drifting over ponds and lake ice). Its inputs
//   are latched once per repaint round, so neighbouring chunks never disagree
//   by more than one small step.
// - Mounds: small 3D drifts per chunk (one InstancedMesh) that grow in the lee
//   of trees, rocks and cabins and in open hollows, and blow away as a puff of
//   spindrift when a front catches them.
// - Puffs and Streaks: small fixed particle pools for blown snow.
import * as THREE from 'three';
import { RNG, Noise2D, fbm, smoothstep, clamp, lerp, hash3 } from '../../engine/rng';
import { lam } from '../../engine/kit';
import type { Chunk } from '../../engine/chunks';
import { Land, ICE } from './land';

// =====================================================================================
// Weather states
// =====================================================================================

export type WxName = 'clear' | 'flurries' | 'steady' | 'heavy' | 'blizzard' | 'sparkle';

export interface WxMix {
  /** 0..1 how much snow is falling. */
  snow: number;
  /** 0..1 share of big (2 px) flakes. */
  big: number;
  /** Fall speed multiplier. */
  fall: number;
  /** 0..1 steady wind. */
  wind: number;
  /** 0..1 how often and how hard gust fronts come. */
  gusts: number;
  /** 0..1 whitish haze over everything. */
  haze: number;
  /** 0..1 the bright, glittering calm after a storm. */
  sparkle: number;
}

const STATES: Record<WxName, WxMix> = {
  clear: { snow: 0, big: 0.3, fall: 1, wind: 0.08, gusts: 0.3, haze: 0, sparkle: 0.15 },
  flurries: { snow: 0.16, big: 0.55, fall: 0.62, wind: 0.12, gusts: 0.32, haze: 0, sparkle: 0 },
  steady: { snow: 0.5, big: 0.3, fall: 0.9, wind: 0.2, gusts: 0.42, haze: 0.06, sparkle: 0 },
  heavy: { snow: 0.86, big: 0.62, fall: 0.78, wind: 0.26, gusts: 0.48, haze: 0.09, sparkle: 0 },
  blizzard: { snow: 1, big: 0.12, fall: 1.8, wind: 0.88, gusts: 1, haze: 0.18, sparkle: 0 },
  sparkle: { snow: 0.02, big: 0.2, fall: 0.6, wind: 0.04, gusts: 0.22, haze: 0, sparkle: 1 },
};

/** Where each state can go next: [state, weight on a calm seed, weight on a stormy seed]. */
const NEXT: Record<WxName, [WxName, number, number][]> = {
  clear: [['flurries', 3, 1.5], ['steady', 0.8, 2.2], ['clear', 1.2, 0.2]],
  flurries: [['clear', 2, 0.4], ['steady', 1.6, 2], ['heavy', 0.15, 1.2]],
  steady: [['flurries', 2, 0.8], ['heavy', 0.9, 2.4], ['clear', 0.7, 0.2]],
  heavy: [['steady', 2, 0.8], ['blizzard', 0.25, 2.6], ['sparkle', 1, 0.8]],
  blizzard: [['heavy', 1, 1.6], ['sparkle', 2, 1.4]],
  sparkle: [['clear', 2, 1], ['flurries', 1.4, 1.6]],
};

/** How long each state lasts (seconds, before the climate stretches stormy spells). */
const DUR: Record<WxName, [number, number]> = {
  clear: [50, 130],
  flurries: [40, 100],
  steady: [50, 120],
  heavy: [45, 100],
  blizzard: [35, 75],
  sparkle: [40, 90],
};

/** One gust front. Its line sweeps toward +x at speed v, wavy along z. */
interface Gust {
  on: boolean;
  t0: number;
  x0: number;
  v: number;
  /** Strength 0..1. */
  s: number;
  /** How long the wind keeps blowing after the front passes (s). */
  dur: number;
  /** Noise offset for this front's wobble and patches. */
  ph: number;
  /** 0 = only wind; > 0 = leaves scoured patches of this strength. */
  scour: number;
  /** Time constant (s) for scoured snow to fill in again. */
  refill: number;
  /** How far the front travels before it dies out. */
  len: number;
}

const MAX_GUSTS = 12;
const MAX_SCOUR = 5;

export class Weather {
  name: WxName;
  /** 0..1 calm to stormy: this seed's climate. */
  readonly stormy: number;
  /** Scales the weather clock (dev aid for watching changes quickly). */
  speed = 1;
  /** The weather clock (seconds). */
  t = 0;
  readonly mix: WxMix;
  /** 0..1 how deep the lying snow is (rises while it snows). */
  depth: number;
  /** 0..1 how fresh the snow is (soft and bright after snowfall). */
  fresh: number;
  /** Strongest front's wind at the view centre right now (0..1). */
  gustHere = 0;
  /** Patch strength of the front found by the last gustAt() (for mounds). */
  lastPatch = 0;
  readonly gusts: Gust[] = [];
  private timer: number;
  private nextGust: number;
  private rng: RNG;
  private forced: WxName | null = null;

  constructor(seed: number, private noise: Noise2D) {
    const r = (this.rng = new RNG(hash3(seed, 0x3a7e, 0x91)));
    // Climate: most seeds sit somewhere in the middle; a few are very calm or very stormy.
    this.stormy = clamp(r.next() * 0.7 + r.next() * 0.45 - 0.1, 0, 1);
    const st = this.stormy;
    const start: WxName = r.next() < 0.5 - st * 0.3 ? r.pick<WxName>(['clear', 'flurries', 'sparkle', 'clear']) : r.pick<WxName>(st > 0.6 ? ['steady', 'heavy', 'heavy', 'blizzard'] : ['flurries', 'steady', 'steady', 'heavy']);
    this.name = start;
    this.mix = { ...STATES[start] };
    this.timer = this.duration(start) * r.range(0.4, 1);
    this.depth = clamp(0.25 + st * 0.4 + r.range(-0.1, 0.25) + (start === 'heavy' || start === 'blizzard' ? 0.15 : 0), 0.1, 0.95);
    this.fresh = this.mix.snow > 0.1 ? 0.7 : r.range(0, 0.4);
    this.nextGust = r.range(4, 14);
    for (let i = 0; i < MAX_GUSTS; i++) this.gusts.push({ on: false, t0: 0, x0: 0, v: 1, s: 0, dur: 1, ph: 0, scour: 0, refill: 1, len: 1 });
  }

  private duration(n: WxName): number {
    const [a, b] = DUR[n];
    const stretch = n === 'blizzard' || n === 'heavy' ? 0.7 + this.stormy * 0.6 : n === 'clear' ? 1.3 - this.stormy * 0.5 : 1;
    return this.rng.range(a, b) * stretch;
  }

  /** Dev aid: jump into a state (it still eases in). */
  force(n: WxName | null): void {
    this.forced = n;
    if (n) (this.name = n), (this.timer = this.duration(n));
  }

  /** Advance; returns the weather-clock dt (dt x speed). `camX`, `hx`: where the view is. */
  update(dt: number, camX: number, camZ: number, hx: number): number {
    const d = dt * this.speed;
    this.t += d;
    const r = this.rng;
    // ---- The state chain --------------------------------------------------------
    this.timer -= d;
    if (this.timer <= 0) {
      if (this.forced) this.timer = this.duration(this.forced);
      else {
        const opts = NEXT[this.name];
        let sum = 0;
        for (const o of opts) sum += lerp(o[1], o[2], this.stormy);
        let k = r.next() * sum;
        let pick = opts[0][0];
        for (const o of opts) if ((k -= lerp(o[1], o[2], this.stormy)) < 0) {
          pick = o[0];
          break;
        }
        this.name = pick;
        this.timer = this.duration(pick);
      }
    }
    // ---- Ease every number toward the state -----------------------------------------
    const tgt = STATES[this.name];
    const m = this.mix;
    const slow = 1 - Math.exp(-d / 22);
    const mid = 1 - Math.exp(-d / 14);
    m.snow += (tgt.snow - m.snow) * slow;
    m.big += (tgt.big - m.big) * slow;
    m.fall += (tgt.fall - m.fall) * slow;
    m.wind += (tgt.wind - m.wind) * mid;
    m.gusts += (tgt.gusts - m.gusts) * mid;
    m.haze += (tgt.haze - m.haze) * slow;
    m.sparkle += (tgt.sparkle - m.sparkle) * (1 - Math.exp(-d / 30));
    // ---- Lying snow ----------------------------------------------------------------
    // It builds while it snows and settles very slowly in clear spells.
    this.depth = clamp(this.depth + (m.snow * 0.0042 - (m.snow < 0.08 ? 0.0003 : 0)) * d, 0.05, 1);
    const want = m.snow > 0.1 ? 1 : 0;
    this.fresh += (want - this.fresh) * (1 - Math.exp(-d / (want > this.fresh ? 50 : 220)));

    // ---- Gust fronts ----------------------------------------------------------------
    this.nextGust -= d;
    if (this.nextGust <= 0) {
      this.nextGust = r.range(0.6, 1.4) * lerp(80, 11, m.gusts);
      const g = this.gusts.find((q) => !q.on);
      if (g) {
        // Now and then a strong gust comes even in calm weather.
        const s = clamp(m.gusts * r.range(0.5, 1.05) + (r.chance(0.3) ? r.range(0.25, 0.5) : 0), 0.15, 1);
        let scouring = 0;
        for (const q of this.gusts) if (q.on && q.scour > 0) scouring++;
        g.on = true;
        g.t0 = this.t;
        g.x0 = camX - hx - 14;
        g.v = r.range(5, 8.5) * (0.85 + m.wind * 0.6);
        g.s = s;
        g.dur = r.range(3, 7) * (0.8 + m.wind);
        g.ph = r.range(0, 200);
        g.scour = s > 0.4 && scouring < MAX_SCOUR ? clamp(s * r.range(0.7, 1.1), 0, 1) : 0;
        g.refill = lerp(240, 55, m.snow) * r.range(0.8, 1.2);
        g.len = 2 * hx + 70;
      }
    }
    // Retire fronts once they are spent everywhere they passed.
    for (const g of this.gusts) {
      if (!g.on) continue;
      const farTau = this.t - g.t0 - g.len / g.v;
      if (farTau > 8 * g.dur && (g.scour === 0 || farTau > 4 * g.refill)) g.on = false;
    }
    this.rowZ = NaN;
    this.gustHere = this.gustAt(camX, camZ);
    return d;
  }

  // ---- World-space fields -------------------------------------------------------------
  // A front's line is wavy along z; cache the wobble per row (painting goes row by row).
  private rowZ = NaN;
  private wob = new Float64Array(MAX_GUSTS);
  private row(z: number): void {
    if (z === this.rowZ) return;
    this.rowZ = z;
    for (let i = 0; i < MAX_GUSTS; i++) {
      const g = this.gusts[i];
      if (g.on) this.wob[i] = 10 * (this.noise(z / 45 + g.ph, g.ph * 0.37) - 0.5);
    }
  }

  /** Seconds since front i passed (x, z) at weather time t, or -1 if not yet / outside its run. Also sets `taper`. */
  private taper = 0;
  private tau(i: number, x: number, t: number): number {
    const g = this.gusts[i];
    const rel = x - g.x0 + this.wob[i];
    if (rel < 0 || rel > g.len) return -1;
    this.taper = smoothstep(0, 12, rel) * smoothstep(g.len, g.len - 12, rel);
    return t - g.t0 - rel / g.v;
  }

  private patch(g: Gust, x: number, z: number): number {
    return smoothstep(0.42, 0.7, this.noise(x / 11 + g.ph * 3.1, z / 7.5 - g.ph * 1.7));
  }

  /** Where front g's line is now, at row z (world x). */
  frontX(i: number, z: number): number {
    this.row(z);
    const g = this.gusts[i];
    return g.x0 + g.v * (this.t - g.t0) - this.wob[i];
  }

  /** 0..1 gust-front wind at a point now (strongest front). Sets `lastPatch`. */
  gustAt(x: number, z: number): number {
    this.row(z);
    let best = 0;
    this.lastPatch = 0;
    for (let i = 0; i < MAX_GUSTS; i++) {
      const g = this.gusts[i];
      if (!g.on) continue;
      const tau = this.tau(i, x, this.t);
      if (tau < 0) continue;
      const b = g.s * this.taper * (tau < 0.8 ? tau / 0.8 : Math.exp(-(tau - 0.8) / g.dur));
      if (b > best) {
        best = b;
        this.lastPatch = g.scour > 0 ? this.patch(g, x, z) : 0;
      }
    }
    return best;
  }

  /** 0..1 how scoured the snow is at a point at weather time t (fronts that have passed). */
  scourAt(x: number, z: number, t: number): number {
    this.row(z);
    let s = 0;
    for (let i = 0; i < MAX_GUSTS; i++) {
      const g = this.gusts[i];
      if (!g.on || g.scour === 0) continue;
      const tau = this.tau(i, x, t);
      if (tau <= 0) continue;
      s += g.scour * this.taper * this.patch(g, x, z) * Math.min(1, tau / 2) * Math.exp(-tau / g.refill);
    }
    return s > 1 ? 1 : s;
  }

  /** Is any scouring front alive (painting can skip the field when not)? */
  get scouring(): boolean {
    for (const g of this.gusts) if (g.on && g.scour > 0) return true;
    return false;
  }
}

// =====================================================================================
// Ice under drifting snow (per chunk)
// =====================================================================================

/** Ice texels of one chunk: their original paint, kind and distance to the shore. */
export interface IceMap {
  /** Texel bounding box of the ice. */
  x0: number;
  y0: number;
  w: number;
  h: number;
  rgb: Uint8Array;
  /** 0 not ice, 1 lake ice, 2 small water (pond, puddle, creek, falls pool), 3 always clear. */
  cls: Uint8Array;
  /** Texels to the nearest shore (capped at 255). */
  dist: Uint8Array;
}

/** Read the chunk's ice after layout (call before the first repaint). */
export function iceMap(c: Chunk, land: Land): IceMap | null {
  const g = c.ground;
  const { tw, th, surface } = g;
  let x0 = tw, y0 = th, x1 = -1, y1 = -1;
  for (let y = 0; y < th; y++)
    for (let x = 0; x < tw; x++)
      if (surface[y * tw + x] === ICE) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
  if (x1 < 0) return null;
  // One texel of shore round the ice (unless it runs off the chunk).
  x0 = Math.max(0, x0 - 1);
  y0 = Math.max(0, y0 - 1);
  x1 = Math.min(tw - 1, x1 + 1);
  y1 = Math.min(th - 1, y1 + 1);
  const w = x1 - x0 + 1;
  const h = y1 - y0 + 1;
  const px = g.ctx.getImageData(x0, y0, w, h).data;
  const rgb = new Uint8Array(w * h * 3);
  const cls = new Uint8Array(w * h);
  const rink = c.world.places.rink;
  // Lake or small water: the lake field is smooth, sample it on a coarse grid.
  const lakeAt = new Map<number, number>();
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const j = i * 4;
      rgb[i * 3] = px[j];
      rgb[i * 3 + 1] = px[j + 1];
      rgb[i * 3 + 2] = px[j + 2];
      if (surface[(y + y0) * tw + x + x0] !== ICE) continue;
      const wx = g.wx(x + x0);
      const wz = g.wz(y + y0);
      const key = ((y >> 2) << 12) | (x >> 2);
      let lk = lakeAt.get(key);
      if (lk === undefined) lakeAt.set(key, (lk = land.lake(wx, wz)));
      let k = lk > -0.15 ? 1 : 2;
      if (px[j] < 100) k = 3; // fishing holes stay open
      if (rink && ((wx - rink.x) / (rink.rx * 1.15)) ** 2 + ((wz - rink.z) / (rink.rz * 1.15)) ** 2 < 1) k = 3; // the rink is kept swept
      cls[i] = k;
    }
  // Distance to the shore (two-pass chamfer). The chunk's own edge is not a shore.
  const D = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) D[i] = cls[i] ? 1e4 : 0;
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? 1e4 : D[y * w + x]);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (!D[i]) continue;
      D[i] = Math.min(D[i], at(x - 1, y) + 1, at(x, y - 1) + 1, at(x - 1, y - 1) + 1.41, at(x + 1, y - 1) + 1.41);
    }
  for (let y = h - 1; y >= 0; y--)
    for (let x = w - 1; x >= 0; x--) {
      const i = y * w + x;
      if (!D[i]) continue;
      D[i] = Math.min(D[i], at(x + 1, y) + 1, at(x, y + 1) + 1, at(x + 1, y + 1) + 1.41, at(x - 1, y + 1) + 1.41);
    }
  const dist = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) dist[i] = Math.min(255, Math.round(D[i]));
  return { x0, y0, w, h, rgb, cls, dist };
}

// =====================================================================================
// The one paint function
// =====================================================================================

type Ellipse = { x: number; z: number; rx: number; rz: number };

export class Painter {
  /** Latched once per repaint round. */
  shift = 0;
  private depth = 0.5;
  private fresh = 0;
  private sparkle = 0;
  private tP = 0;
  private scouring = false;
  private readonly out: [number, number, number] = [0, 0, 0];
  /** Ponds kept swept right now (set per chunk before it is repainted). */
  clear: Ellipse[] = [];

  constructor(private noise: Noise2D, private wx: Weather) {}

  /** Freeze the inputs for a whole round, so every chunk is painted alike. */
  latch(shift: number): void {
    const w = this.wx;
    this.shift = shift;
    this.depth = w.depth;
    this.fresh = w.fresh;
    this.sparkle = w.mix.sparkle;
    this.tP = w.t;
    this.scouring = w.scouring;
  }

  /** Snow colour at world point (x, z); writes and returns the shared tuple. */
  snow(x: number, z: number, tpu: number): [number, number, number] {
    const { noise, out } = this;
    const gx = x * tpu;
    const gy = z * tpu;
    const h = ((Math.imul(gx | 0, 73856093) ^ Math.imul(gy | 0, 19349663)) >>> 0) / 4294967296;
    if (h < 0.0012 + this.sparkle * 0.0045) {
      out[0] = out[1] = out[2] = 255;
      return out;
    }
    // Fresh snow is brighter and smoother; old snow shows its drift pattern.
    const soft = 1 - 0.55 * this.fresh;
    const n = fbm(noise, (gx - this.shift) / 120, gy / 120, 2);
    const m = noise(gx / 7, gy / 7);
    const s = 0.88 + (0.12 * n + (m - 0.5) * 0.035 + (h - 0.5) * 0.02) * soft + 0.035 * this.fresh + 0.02 * this.sparkle;
    let r = 236 * s;
    let g = 240 * s;
    let b = 252 * Math.min(1, s + 0.05);
    if (this.scouring) {
      // Wind-packed snow: a cooler, polished sheen with ripples along the wind.
      const sc = this.wx.scourAt(x, z, this.tP);
      if (sc > 0.01) {
        const ripple = 0.5 + 0.5 * Math.sin(gy * 0.9 + noise(gx / 20, gy / 14) * 9);
        const k = sc * (0.5 + 0.5 * ripple);
        r += (214 - r) * k * 0.55;
        g += (226 - g) * k * 0.55;
        b += (250 - b) * k * 0.45;
      }
    }
    out[0] = r;
    out[1] = g;
    out[2] = b;
    return out;
  }

  /** Ice texel (index i in the chunk's IceMap): its own paint, under however much snow lies on it. */
  ice(m: IceMap, i: number, x: number, z: number, tpu: number): [number, number, number] | null {
    const k0 = m.cls[i];
    if (!k0) return null;
    const j = i * 3;
    const ir = m.rgb[j];
    const ig = m.rgb[j + 1];
    const ib = m.rgb[j + 2];
    let k = 0;
    if (k0 !== 3 && !this.cleared(x, z)) {
      const gx = x * tpu;
      const gy = z * tpu;
      const sc = this.scouring ? this.wx.scourAt(x, z, this.tP) : 0;
      if (k0 === 2) {
        // Small water: snow creeps in from the shore; gusts sweep it clean again.
        const depth = clamp(this.depth - 1.4 * sc, 0, 1);
        const thr = depth * 72 * (0.6 + 0.8 * this.noise(gx / 26 + 7.1, gy / 26 - 3.3));
        k = clamp((thr - m.dist[i]) / 9, 0, 1);
        k = Math.max(k, depth * 0.22 * this.noise(gx / 9, gy / 6)); // a light dusting
      } else {
        // Lake ice: long streaks of snow that drift with the wind.
        const sv = this.noise((gx - this.shift) / 90 + 17, gy / 12) * 0.7 + this.noise(gx / 28, gy / 5) * 0.3;
        const thr = 1 - 0.42 * this.depth * (1 - sc);
        k = smoothstep(thr, thr + 0.08, sv) * 0.9;
      }
    }
    if (k <= 0.004) {
      this.out[0] = ir;
      this.out[1] = ig;
      this.out[2] = ib;
      return this.out;
    }
    const s = this.snow(x, z, tpu);
    // Thin snow on ice keeps a faint blue cast.
    this.out[0] = ir + (s[0] * 0.97 - ir) * k;
    this.out[1] = ig + (s[1] * 0.98 - ig) * k;
    this.out[2] = ib + (s[2] - ib) * k;
    return this.out;
  }

  private cleared(x: number, z: number): boolean {
    for (const e of this.clear) if (((x - e.x) / e.rx) ** 2 + ((z - e.z) / e.rz) ** 2 < 1) return true;
    return false;
  }
}

// =====================================================================================
// Blown snow: puffs (points) and streaks (short lines)
// =====================================================================================

export class Puffs {
  readonly points: THREE.Points;
  private pos: Float32Array;
  private col: Float32Array;
  private vel: Float32Array;
  private age: Float32Array;
  private life: Float32Array;
  private next = 0;
  private live = 0;

  constructor(scene: THREE.Object3D, private n = 700) {
    this.pos = new Float32Array(n * 3);
    this.col = new Float32Array(n * 4);
    this.vel = new Float32Array(n * 3);
    this.age = new Float32Array(n).fill(1);
    this.life = new Float32Array(n).fill(1);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(this.col, 4));
    this.points = new THREE.Points(geo, new THREE.PointsMaterial({ size: 2, sizeAttenuation: false, vertexColors: true, transparent: true, depthWrite: false }));
    this.points.frustumCulled = false;
    scene.add(this.points);
  }

  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number): void {
    const i = this.next;
    this.next = (i + 1) % this.n;
    this.pos[i * 3] = x;
    this.pos[i * 3 + 1] = y;
    this.pos[i * 3 + 2] = z;
    this.vel[i * 3] = vx;
    this.vel[i * 3 + 1] = vy;
    this.vel[i * 3 + 2] = vz;
    this.age[i] = 0;
    this.life[i] = life;
    this.live = this.n;
  }

  update(dt: number, bright: number, wind: number): void {
    if (!this.live) return;
    const { pos, col, vel, age, life } = this;
    let any = 0;
    for (let i = 0; i < this.n; i++) {
      if (age[i] >= 1) {
        col[i * 4 + 3] = 0;
        continue;
      }
      any++;
      age[i] = Math.min(1, age[i] + dt / life[i]);
      const j = i * 3;
      // Puffs are carried downwind, rise a little, then sink as they thin out.
      vel[j] += (wind * 1.1 - vel[j]) * dt * 0.8;
      vel[j + 1] -= dt * 0.5;
      pos[j] += vel[j] * dt;
      pos[j + 1] = Math.max(0.02, pos[j + 1] + vel[j + 1] * dt);
      pos[j + 2] += vel[j + 2] * dt;
      const a = age[i];
      col[i * 4] = col[i * 4 + 1] = 0.96 * bright;
      col[i * 4 + 2] = bright;
      col[i * 4 + 3] = (a < 0.15 ? a / 0.15 : 1 - (a - 0.15) / 0.85) * 0.85;
    }
    if (!any) this.live = 0;
    this.points.geometry.attributes.position.needsUpdate = true;
    this.points.geometry.attributes.color.needsUpdate = true;
  }
}

export class Streaks {
  readonly lines: THREE.LineSegments;
  private pos: Float32Array;
  private col: Float32Array;
  private head: Float32Array;
  private vel: Float32Array;
  private age: Float32Array;
  private life: Float32Array;
  private next = 0;

  constructor(scene: THREE.Object3D, private n = 260) {
    this.pos = new Float32Array(n * 6);
    this.col = new Float32Array(n * 8);
    this.head = new Float32Array(n * 3);
    this.vel = new Float32Array(n * 2);
    this.age = new Float32Array(n).fill(1);
    this.life = new Float32Array(n).fill(1);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(this.col, 4));
    this.lines = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false }));
    this.lines.frustumCulled = false;
    scene.add(this.lines);
  }

  emit(x: number, y: number, z: number, vx: number, vz: number, life: number): void {
    const i = this.next;
    this.next = (i + 1) % this.n;
    this.head[i * 3] = x;
    this.head[i * 3 + 1] = y;
    this.head[i * 3 + 2] = z;
    this.vel[i * 2] = vx;
    this.vel[i * 2 + 1] = vz;
    this.age[i] = 0;
    this.life[i] = life;
  }

  update(dt: number, bright: number): void {
    const { pos, col, head, vel, age, life } = this;
    for (let i = 0; i < this.n; i++) {
      const c = i * 8;
      if (age[i] >= 1) {
        col[c + 3] = col[c + 7] = 0;
        continue;
      }
      age[i] = Math.min(1, age[i] + dt / life[i]);
      const h = i * 3;
      head[h] += vel[i * 2] * dt;
      head[h + 2] += vel[i * 2 + 1] * dt;
      // Skimming along: a little hop now and then.
      head[h + 1] = Math.max(0.03, head[h + 1] + Math.sin(age[i] * 9 + i) * dt * 0.4);
      const p = i * 6;
      pos[p] = head[h];
      pos[p + 1] = head[h + 1];
      pos[p + 2] = head[h + 2];
      pos[p + 3] = head[h] - vel[i * 2] * 0.075;
      pos[p + 4] = head[h + 1];
      pos[p + 5] = head[h + 2] - vel[i * 2 + 1] * 0.075;
      const a = age[i];
      const al = (a < 0.2 ? a / 0.2 : 1 - (a - 0.2) / 0.8) * 0.8;
      col[c] = col[c + 4] = 0.95 * bright;
      col[c + 1] = col[c + 5] = 0.96 * bright;
      col[c + 2] = col[c + 6] = bright;
      col[c + 3] = al;
      col[c + 7] = al * 0.25;
    }
    this.lines.geometry.attributes.position.needsUpdate = true;
    this.lines.geometry.attributes.color.needsUpdate = true;
  }
}

// =====================================================================================
// Drift mounds (per chunk)
// =====================================================================================

/** A low, lumpy dome (radius 1, height 1), made once and cloned per chunk. */
let moundTemplate: THREE.BufferGeometry | null = null;
function moundGeometry(): THREE.BufferGeometry {
  if (!moundTemplate) {
    const g = new THREE.SphereGeometry(1, 9, 4, 0, Math.PI * 2, 0, Math.PI / 2);
    const p = g.attributes.position;
    const r = new RNG(0x6d0d);
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i);
      const k = y > 0.99 ? 1 : 1 + r.range(-0.12, 0.12);
      // A drift's tail is longer downwind (+x) and its face steeper upwind.
      const x = p.getX(i);
      p.setXYZ(i, x * k * (x > 0 ? 1.25 : 0.85), Math.pow(Math.max(0, y), 1.3) * (y > 0.99 ? 1 : 1 + r.range(-0.1, 0.1)), p.getZ(i) * k);
    }
    g.translate(0, -0.04, 0);
    g.computeVertexNormals();
    moundTemplate = g;
  }
  return moundTemplate.clone();
}

const MOUND = 0xf2f5ff;
const CAP = 8;

interface Slot {
  cand: number;
  x: number;
  z: number;
  r: number;
  hmax: number;
  h: number;
  /** 0 growing, 1 blowing away, 2 gone (waiting to start elsewhere). */
  state: number;
  floor: number;
  wait: number;
  shelter: number;
  emit: number;
  shown: number;
}

const M4 = new THREE.Matrix4();
const Q0 = new THREE.Quaternion();
const V0 = new THREE.Vector3();
const S0 = new THREE.Vector3();

export class Mounds {
  readonly mesh: THREE.InstancedMesh;
  private cands: { x: number; z: number; shelter: number; r: number; used: boolean }[] = [];
  private slots: Slot[] = [];
  private rng: RNG;

  constructor(c: Chunk, land: Land, wx: Weather, seed: number) {
    const r = (this.rng = new RNG(hash3(seed ^ 0x6d0d, c.cx, c.cz)));
    const w = c.world;
    const places = Object.values(w.places);
    const ok = (x: number, z: number) => {
      if (x < c.x0 + 1.5 || x > c.x0 + c.size - 1.5 || z < c.z0 + 1.5 || z > c.z0 + c.size - 1.5) return false;
      if (!land.dry(x, z, 0.8) || !w.isFree(x, z, 0.15)) return false;
      for (const p of places) if (((x - p.x) / (p.rx + 2.2)) ** 2 + ((z - p.z) / (p.rz + 2.2)) ** 2 < 1) return false;
      return !this.cands.some((q) => (q.x - x) ** 2 + (q.z - z) ** 2 < 9);
    };
    // Sheltered spots: just downwind (+x) of trees, rocks, fences and cabins.
    for (const o of w.obstacles) {
      if (this.cands.length >= 14) break;
      if (o.rx > 9 || r.next() > 0.45) continue;
      const x = o.x + o.rx + 0.5 + r.range(0, 0.7);
      const z = o.z + r.range(-0.35, 0.35) * o.rz;
      if (ok(x, z)) this.cands.push({ x, z, shelter: 1, r: clamp(o.rz * 0.9, 0.7, 1.5), used: false });
    }
    // Open hollows where the noise gathers snow.
    for (let i = 0; i < 40 && this.cands.length < 22; i++) {
      const x = c.x0 + r.range(2, c.size - 2);
      const z = c.z0 + r.range(2, c.size - 2);
      if (land.noise(x / 9 + 51.3, z / 9 - 17.9) < 0.66 || land.density(x, z) > 0.45) continue;
      if (ok(x, z)) this.cands.push({ x, z, shelter: 0.35, r: r.range(0.8, 1.5), used: false });
    }
    const n = Math.min(this.cands.length, 3 + r.int(0, CAP - 3));
    for (let i = 0; i < n; i++) {
      const k = r.int(0, this.cands.length - 1);
      let ci = -1;
      for (let j = 0; j < this.cands.length && ci < 0; j++) if (!this.cands[(k + j) % this.cands.length].used) ci = (k + j) % this.cands.length;
      if (ci < 0) break;
      const s = this.place({ cand: -1, x: 0, z: 0, r: 1, hmax: 0.4, h: 0, state: 0, floor: 0, wait: 0, shelter: 1, emit: 0, shown: -1 }, ci);
      // Born at a height that matches how much snow has lain so far (no pop on reload).
      s.h = clamp(wx.depth * 1.4 - r.next() * 0.7, 0, 1);
      this.slots.push(s);
    }
    this.mesh = new THREE.InstancedMesh(moundGeometry(), lam(MOUND), CAP);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false; // instances move; the chunk's visibility culls it
    M4.makeScale(0, 0, 0);
    for (let i = 0; i < CAP; i++) this.mesh.setMatrixAt(i, M4);
    c.group.add(this.mesh);
    this.write(true);
  }

  private place(s: Slot, ci: number): Slot {
    if (s.cand >= 0) this.cands[s.cand].used = false;
    const q = this.cands[ci];
    q.used = true;
    const r = this.rng;
    s.cand = ci;
    s.x = q.x;
    s.z = q.z;
    s.r = q.r * r.range(0.85, 1.15);
    s.hmax = s.r * r.range(0.28, 0.42) * (q.shelter > 0.5 ? 1 : 0.8);
    s.shelter = q.shelter;
    s.h = 0;
    s.state = 0;
    return s;
  }

  /** `dtW`: weather-clock seconds. Emits blown snow into `puffs` while visible. */
  update(dtW: number, wx: Weather, puffs: Puffs, windX: number, visible: boolean): void {
    const m = wx.mix;
    for (const s of this.slots) {
      if (s.state === 2) {
        s.wait -= dtW;
        if (s.wait <= 0) {
          // Start again somewhere downwind (or anywhere free if nothing is).
          let best = -1;
          let bestD = 1e9;
          for (let i = 0; i < this.cands.length; i++) {
            const q = this.cands[i];
            if (q.used) continue;
            const d = q.x > s.x ? q.x - s.x + Math.abs(q.z - s.z) * 0.5 : 200 + this.rng.next() * 50;
            if (d < bestD) (bestD = d), (best = i);
          }
          if (best >= 0) this.place(s, best);
          else s.state = 0;
        }
        continue;
      }
      const g = wx.gustAt(s.x, s.z);
      const patch = wx.lastPatch;
      if (s.state === 0) {
        // Snowfall feeds every mound; wind-carried snow feeds sheltered ones most.
        const feed = m.snow * 0.0045 + wx.depth * 0.006 * (m.wind * 0.5 + g) * (0.4 + s.shelter);
        s.h = Math.min(1, s.h + feed * dtW * (1 - s.h * 0.5));
        // A front strong enough (and on a scour patch, in the open) takes it.
        if (s.h > 0.08 && ((s.shelter < 0.5 && g > 0.42 && patch > 0.25) || (s.shelter >= 0.5 && g > 0.62))) {
          s.state = 1;
          s.floor = s.shelter < 0.5 ? 0 : s.h * 0.45;
        }
      } else {
        const dh = Math.min(s.h - s.floor, dtW * 0.2 * (0.6 + g));
        s.h -= dh;
        if (visible) {
          s.emit += dh * 260 * s.r * s.hmax;
          while (s.emit >= 1) {
            s.emit -= 1;
            const r = this.rng;
            const a = r.range(0, 6.28);
            const d = r.next() * s.r;
            puffs.emit(s.x + Math.cos(a) * d * 1.2, r.range(0.05, s.hmax * s.h + 0.15), s.z + Math.sin(a) * d * 0.8, windX * r.range(0.5, 1.1), r.range(0.3, 1.3), r.range(-0.4, 0.4), r.range(1.2, 2.8));
          }
        }
        if (s.h <= s.floor + 0.002) {
          if (s.floor > 0) s.state = 0;
          else (s.state = 2), (s.wait = this.rng.range(4, 18)), (s.h = 0);
        }
      }
    }
    if (visible) this.write(false);
  }

  private write(force: boolean): void {
    let changed = false;
    this.slots.forEach((s, i) => {
      const q = Math.round(s.h * 200);
      if (!force && q === s.shown) return;
      s.shown = q;
      changed = true;
      if (s.h < 0.01) M4.makeScale(0, 0, 0);
      else {
        const e = 0.5 + 0.5 * s.h;
        M4.compose(V0.set(s.x, 0, s.z), Q0, S0.set(s.r * 1.5 * e, s.hmax * s.h, s.r * e));
      }
      this.mesh.setMatrixAt(i, M4);
    });
    if (changed) this.mesh.instanceMatrix.needsUpdate = true;
  }
}

/** Dev aid: register the weather on the page so tests can force states and speed time. */
export function exposeWeather(wx: Weather): void {
  if (!import.meta.env.DEV) return;
  (globalThis as unknown as { __winterWx?: Weather }).__winterWx = wx;
}

