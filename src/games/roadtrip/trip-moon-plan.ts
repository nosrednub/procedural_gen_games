// On the moon: how the road runs and what shape the ground is round it. Everything here is worked out from the seed
// and the road position alone, so the same seed is always the same moon.
//
// It begins on a mountain at dusk, goes on up a slender ramp through the clouds and over the top among the stars,
// and comes down on the moon. From there it runs from place to place without a seam. Places bend gently to the
// right, so what they hold lies in the child's window, and the road turns back toward the end of each.
import { RNG, hash3, clamp, lerp, smoothstep, makeNoise2D } from '../../engine/rng';
import { Places, through, type PlaceOf } from './trip-plan';
import type { RoadLayer, RoadPlan } from './trips';

export type PlaceKind = 'up' | 'plain' | 'landing' | 'town' | 'canyon' | 'far';
export type Place = PlaceOf<PlaceKind>;

/** Where the ramp leaves the mountain's top, where it goes into the cloud and comes out over it, its highest point, and where it is down on the moon. */
export const RAMP = 172;
export const CLOUD = { from: 292, out: 366 };
export const TOP = 610;
export const DOWN = 930;
const UP = 1010;
/** The road's height on the way: a mountain road, then the ramp up, over and down. */
const RISE: [number, number][] = [[0, 0], [70, 4], [RAMP, 21], [CLOUD.from, 49], [CLOUD.out, 68], [500, 92], [TOP, 101], [680, 99], [800, 86], [880, 78.6], [DOWN, 77], [UP, 77]];
/** The top of the clouds, and the moon's own level (world y). */
export const DECK = 57;
export const MOON = 77;

/** The road and its shoulders: nothing may stand between these (d), up to CLEAR.y over it. */
export const CLEAR = { left: -6.6, right: 3.9, y: 5 };

/** The sun: over the child's far shoulder and low, so that shadows run long across the window. Radians from the way the whole trip goes (+ to the right), and up. */
export const SUN = { az: -1.42, el: 0.27 };
export const SHADOW = 1 / Math.tan(SUN.el);

/** The ground across the road, d from the road's edge out, heights over the road (m). */
interface Shape {
  /** The left: a bank near the road, and hills behind it. */
  bank: number;
  hill: number;
  /** The right: how far it falls and from where over how many metres; then how far it rises again, from where. */
  dip: number;
  at: number;
  run: number;
  rise: number;
  from: number;
  /** How lumpy it is, how many craters (0..1), and how high the canyon's walls are. */
  rough: number;
  pits: number;
  wall: number;
  /** How much the road itself rises and falls (m). */
  swell: number;
}
const SHAPES: Record<PlaceKind, Shape> = {
  up: { bank: 0.6, hill: 3, dip: 0, at: 6, run: 30, rise: 5, from: 120, rough: 0.7, pits: 0.5, wall: 0, swell: 0 },
  plain: { bank: 0.8, hill: 9, dip: 1.6, at: 8, run: 46, rise: 13, from: 100, rough: 1, pits: 1, wall: 0, swell: 0.75 },
  landing: { bank: 0.9, hill: 11, dip: 1.4, at: 6, run: 30, rise: 15, from: 95, rough: 0.6, pits: 0.55, wall: 0, swell: 0.4 },
  town: { bank: 1.2, hill: 12, dip: 9, at: 10, run: 46, rise: 20, from: 205, rough: 0.35, pits: 0.12, wall: 0, swell: 0.25 },
  canyon: { bank: 0, hill: 6, dip: 0, at: 8, run: 20, rise: 0, from: 100, rough: 0.7, pits: 0, wall: 1, swell: 0.35 },
  far: { bank: 1, hill: 14, dip: 5, at: 9, run: 60, rise: 9, from: 130, rough: 1, pits: 0.8, wall: 0, swell: 0.7 },
};
const KEYS = Object.keys(SHAPES.plain) as (keyof Shape)[];
const LEN: Record<Exclude<PlaceKind, 'up'>, [number, number]> = { plain: [980, 1100], landing: [600, 680], town: [1080, 1180], canyon: [720, 800], far: [980, 1080] };
/** Over how many metres (each side of the line) one place becomes the next. */
const EASE = 120;
/** One place in the ground for a crater, perhaps, every so many metres each way. */
const CELL = 46;

/** A crater: where (road coordinates), how wide, how deep. */
export interface Pit {
  s: number;
  d: number;
  r: number;
  deep: number;
}

export class MoonPlan extends Places<PlaceKind> implements RoadPlan {
  readonly noise: ReturnType<typeof makeNoise2D>;
  /** The way the whole trip goes (the route's own mean heading, radians). Set before anything is built. */
  mean = 0;
  private rng: RNG;
  private queue: PlaceKind[] = ['up', 'plain', 'landing', 'town', 'canyon', 'far'];
  private pits = new Map<number, Pit | null>();

  constructor(readonly seed: number) {
    super(EASE);
    this.rng = new RNG(hash3(seed, 1911, 1));
    this.noise = makeNoise2D(new RNG(hash3(seed, 1911, 2)));
  }

  /** The places in the order they come: the first time round as a story, then shuffled (never the way up again, never one twice running). */
  private next(): PlaceKind {
    if (!this.queue.length) {
      const last = this.places[this.places.length - 1]?.kind;
      const rest: PlaceKind[] = ['plain', 'landing', 'town', 'canyon', 'far'];
      while (rest.length) {
        const from = rest.filter((k) => this.queue.length || k !== last);
        const k = from[Math.floor(this.rng.next() * from.length) % from.length];
        rest.splice(rest.indexOf(k), 1);
        this.queue.push(k);
      }
    }
    return this.queue.shift()!;
  }

  lay(r: RoadLayer): void {
    const kind = this.next();
    const rng = new RNG(hash3(this.seed, r.i, 1913));
    const { s0, y0 } = r;
    let s = s0;
    const go = (len: number, k: number) => (r.piece(len, k), (s += len));
    const push = () => this.places.push({ i: r.i, kind, seed: hash3(this.seed, r.i, 1914), s0, s1: s });
    if (kind === 'up') {
      // (It sweeps round to the right, so that the ramp and its lamps are seen climbing ahead; then back.)
      go(150, 0);
      go(380, 1 / 760);
      go(110, 0);
      go(300, -1 / 640);
      go(UP - 940, 0);
      push();
      r.done(kind, 'sweep', (q) => through(RISE, q));
      return;
    }
    const len = rng.range(...LEN[kind]);
    const R = rng.range(900, 1300) * (kind === 'town' ? 1.15 : 1);
    if (kind === 'canyon') {
      // A cleft winds: this way and that, so there is always a corner ahead.
      const n = 6, w = 1 / rng.range(330, 420), a = len * 0.06;
      go(a, 0);
      for (let i = 0; i < n; i++) go((len - 2 * a) / n, (i % 2 ? -1 : 1) * w);
      go(a, 0);
    } else {
      go(len * 0.1, 0);
      go(len * 0.26, 1 / R);
      go(len * 0.1, 1 / (R * 2.5));
      go(len * 0.24, 1 / R);
      const back = clamp(-r.heading() * 0.95, (-len * 0.24) / 260, (len * 0.24) / 260);
      go(len * 0.03, 0);
      go(len * 0.24, back / (len * 0.24));
      go(len * 0.03, 0);
    }
    push();
    // The road goes over the ground's long swells: the car floats a little over each.
    const A = SHAPES[kind].swell, f = rng.range(0, 6), n = Math.max(1, Math.round(len / 84));
    const y = clamp(y0 + rng.range(-3, 3), MOON - 6, MOON + 6);
    r.done(kind, 'sweep', (q) => {
      const u = (q - s0) / len, e = smoothstep(0, 0.12, u) * smoothstep(1, 0.88, u);
      return lerp(y0, y, smoothstep(0, 1, u)) + A * e * (Math.sin(u * n * Math.PI * 2 + f) + 0.35 * Math.sin(u * n * 0.62 * Math.PI * 2 + f * 2));
    });
  }

  private sh: Shape = { ...SHAPES.plain };
  private shAt = NaN;
  shape(s: number): Shape {
    if (s === this.shAt) return this.sh;
    this.shAt = s;
    const m = this.mix(s);
    const A = SHAPES[m.a.kind], B = SHAPES[m.b.kind];
    for (const k of KEYS) this.sh[k] = lerp(A[k], B[k], m.k);
    return this.sh;
  }

  /** The crater of one cell of the ground, or none. */
  pit(i: number, j: number): Pit | null {
    const key = i * 64 + j + 32;
    let q = this.pits.get(key);
    if (q !== undefined) return q;
    const r = new RNG(hash3(this.seed, i * 31 + 7, j * 17 + 1915));
    const s = (i + r.range(0.2, 0.8)) * CELL, R = 4 + 15 * Math.pow(r.next(), 1.7);
    let d = (j + r.range(0.2, 0.8)) * CELL;
    // (Never into the road, nor its rim onto it.)
    if (d > -1) d = Math.max(d, 6.2 + R * 1.45);
    else d = Math.min(d, -7.8 - R * 1.45);
    q = s > DOWN - 40 && r.next() < this.shape(s).pits ? { s, d, r: R, deep: R * r.range(0.2, 0.28) } : null;
    this.pits.set(key, q);
    if (this.pits.size > 4000) this.pits.clear();
    return q;
  }
  /** What the craters do to the ground at (s, d): a bowl, and a rim round it. */
  private bowls(s: number, d: number): number {
    let h = 0;
    const i0 = Math.floor(s / CELL), j0 = Math.floor(d / CELL);
    for (let i = i0 - 1; i <= i0 + 1; i++)
      for (let j = j0 - 1; j <= j0 + 1; j++) {
        const q = this.pit(i, j);
        if (!q) continue;
        const u = Math.hypot(s - q.s, d - q.d) / q.r;
        if (u > 1.7) continue;
        h += u < 1 ? q.deep * (0.32 - 1.32 * Math.pow(1 - u * u, 0.8)) : q.deep * 0.32 * Math.pow(1 - (u - 1) / 0.7, 2);
      }
    return h;
  }

  /** The moon's ground's height over the road, d across from it at s. */
  rel(s: number, d: number): number {
    if (d > -6 && d < 4.4) return 0;
    const n = this.noise;
    const right = d > 0;
    const x = right ? d - 4.4 : -6 - d;
    // Coming down: the plain lies level while the ramp is still over it.
    const c = this.shape(s);
    const swell = (n(s / 130 + 9, d / 95 + 3) - 0.5) * 2;
    let h = c.rough * smoothstep(0.5, 9, x) * ((n(s / 19 + 5, d / 17) - 0.45) * 1.3 + (n(s / 6 + 50, d / 6) - 0.5) * 0.3 * (1 - smoothstep(40, 90, x)));
    if (right) {
      h -= c.dip * smoothstep(c.at, c.at + c.run, x);
      h += c.rise * (1 + 0.7 * swell) * smoothstep(c.from, c.from + 90, x);
    } else h += c.bank * smoothstep(0, 13, x) + c.hill * (1 + 0.6 * swell) * smoothstep(14, 110, x);
    if (c.pits > 0.03) h += this.bowls(s, d) * smoothstep(0, 1.5, x);
    if (c.wall > 0.001) {
      // The canyon: two walls, in buttresses and ledges, the near one leaning back out of the window's way.
      const b = n(s / 17 + 200, right ? 3 : 8), e = n(s / 5.5 + 300, d / 9);
      const at = right ? 6.4 + 9 * b : 1.6 + 5 * b, H = (right ? 21 : 26) * (0.7 + 0.6 * n(s / 60 + 90, right ? 1 : 5));
      const u = Math.max(0, x - at - 1.5 * e);
      const step = (q: number) => Math.floor(q) + smoothstep(0.55, 1, q - Math.floor(q));
      h += Math.min(1, c.wall * 1.15) * H * 0.34 * Math.min(2.95, step(Math.min(2.95, u / 3.4) + 0.12 * e));
    }
    return h;
  }

  /** Which way the sun stands, in the world (radians). It never moves. */
  get sunAz(): number {
    return this.mean + SUN.az;
  }
  /** The road's height on the way up, and the moon's ground over the road at s: under the ramp it lies where the moon is. */
  over(s: number, d: number): number {
    return s < DOWN ? MOON - through(RISE, s) + this.rel(s, d) : this.rel(s, d);
  }

  /** The mountain the road starts on: over the road at s, d across; past its top it falls away under the ramp. */
  hill(s: number, d: number): number {
    if (s < RAMP - 6 && d > -6 && d < 4.4) return 0;
    const n = this.noise, right = d > 0;
    const x = right ? Math.max(0, d - 4.4) : Math.max(0, -6 - d);
    const over = Math.max(0, s - RAMP + 4);
    const lump = (n(s / 15 + 5, d / 13) - 0.5) * 3 * smoothstep(1, 12, x + over) + (n(s / 4.6, d / 4.4) - 0.5) * 0.5 * smoothstep(0.5, 4, x);
    const down = right ? 0.42 * Math.pow(x, 1.12) * smoothstep(0, 8, x) : -0.42 * Math.min(x, 26) + 0.55 * Math.max(0, x - 26);
    return lump - down - 0.62 * over - (over > 0 ? 1.4 : 0) * smoothstep(0, 3, over);
  }

  ground(s: number, d: number, y: number): number {
    return s < DOWN ? y : y + this.rel(s, d);
  }
}
