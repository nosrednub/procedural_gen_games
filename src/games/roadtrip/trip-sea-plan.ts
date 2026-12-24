// Under the sea: how the road runs and what shape the sea bed is round it. Everything here is worked out from
// the seed and the road position alone, so the same seed is always the same sea.
//
// It begins on a beach and runs straight down into the water; then it goes on along the sea bed from place to
// place, deeper here and shallower there, without a seam: each place's shape of ground eases into the next.
// Places bend gently to the right, so what they hold lies in the child's window, and the road turns back
// toward the end of each.
import { RNG, hash3, clamp, lerp, smoothstep, makeNoise2D } from '../../engine/rng';
import type { RoadLayer, RoadPlan } from './trips';

export type PlaceKind = 'beach' | 'coral' | 'kelp' | 'city' | 'wreck' | 'edge' | 'jelly';

export interface Place {
  i: number;
  kind: PlaceKind;
  seed: number;
  s0: number;
  s1: number;
}

/** The sea's surface, world y (the trip starts on the beach at 0). */
export const SEA = -2.4;
/** Where the road meets the water's edge, and where the child's window is right under. */
export const SHORE = 200;
export const UNDER = 254;
/** The road and its shoulders: nothing may stand between these (d), up to CLEAR_Y over it. */
export const CLEAR = { left: -6.6, right: 3.9, y: 5 };

/** The ground across the road: d from the road's edge out, heights over the road (m). */
interface Shape {
  /** How deep the road lies under the surface. */
  deep: number;
  /** The left: a bank near the road, and hills behind it. */
  bank: number;
  hill: number;
  /** The right: how far it falls and over how many metres; then how far it rises again, from where. */
  dip: number;
  run: number;
  rise: number;
  from: number;
  /** How lumpy it is. */
  rough: number;
}
const KEYS = ['deep', 'bank', 'hill', 'dip', 'run', 'rise', 'from', 'rough'] as const;
const SHAPES: Record<PlaceKind, Shape> = {
  beach: { deep: 9, bank: 1.2, hill: 5, dip: 0, run: 30, rise: 0, from: 90, rough: 0.3 },
  coral: { deep: 10, bank: 2.4, hill: 8, dip: 2.2, run: 16, rise: 9, from: 62, rough: 1.7 },
  kelp: { deep: 15, bank: 1.2, hill: 6, dip: 1.2, run: 14, rise: 6, from: 60, rough: 1.3 },
  city: { deep: 20, bank: 1, hill: 7, dip: 8, run: 46, rise: 10, from: 190, rough: 0.8 },
  wreck: { deep: 17, bank: 1.6, hill: 8, dip: 3.4, run: 26, rise: 7, from: 95, rough: 1.4 },
  edge: { deep: 16, bank: 3.4, hill: 18, dip: 96, run: 20, rise: 0, from: 200, rough: 0.6 },
  jelly: { deep: 27, bank: 1.8, hill: 9, dip: 5, run: 34, rise: 5, from: 110, rough: 1.5 },
};
const LEN: Record<Exclude<PlaceKind, 'beach'>, [number, number]> = { coral: [880, 980], kelp: [680, 780], city: [980, 1080], wreck: [640, 720], edge: [900, 1000], jelly: [700, 820] };
/** Over how many metres (each side of the line) one place becomes the next. */
const EASE = 130;
const BEACH = 430;
/**
 * The road's height down the beach: steep into the water as far as the window's sill, then all but level while
 * the surface climbs the glass (the window is not a metre tall: any steeper and it would be over in a moment).
 */
const DOWN: [number, number][] = [[0, 0], [96, 0], [SHORE, SEA - 0.02], [217, SEA - 0.86], [UNDER, SEA - 1.8], [UNDER + 40, SEA - 4], [BEACH, SEA - 9]];

/** A smooth line through rising (or falling) points: no bump, no overshoot. */
function through(P: [number, number][], x: number): number {
  if (x <= P[0][0]) return P[0][1];
  const n = P.length - 1;
  if (x >= P[n][0]) return P[n][1];
  let i = 0;
  while (x > P[i + 1][0]) i++;
  const m = (k: number) => {
    if (k <= 0 || k >= n) return 0;
    const a = (P[k][1] - P[k - 1][1]) / (P[k][0] - P[k - 1][0]), b = (P[k + 1][1] - P[k][1]) / (P[k + 1][0] - P[k][0]);
    return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
  };
  const h = P[i + 1][0] - P[i][0], t = (x - P[i][0]) / h;
  const t2 = t * t, t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * P[i][1] + (t3 - 2 * t2 + t) * h * m(i) + (3 * t2 - 2 * t3) * P[i + 1][1] + (t3 - t2) * h * m(i + 1);
}

/** How far up the beach the water's edge is at d across, against the road: a wide bay, curving in from the right. */
export const bay = (d: number): number => (d > 0 ? 34 * smoothstep(6, 120, d) : 10 * smoothstep(6, 70, -d));

export class SeaPlan implements RoadPlan {
  readonly places: Place[] = [];
  readonly noise: ReturnType<typeof makeNoise2D>;
  private rng: RNG;
  private queue: PlaceKind[] = ['beach', 'coral', 'kelp', 'city', 'wreck', 'edge', 'jelly'];

  constructor(readonly seed: number) {
    this.rng = new RNG(hash3(seed, 911, 1));
    this.noise = makeNoise2D(new RNG(hash3(seed, 911, 2)));
  }

  /** The places in the order they come: the first time round as a story, then shuffled (never the beach again, never one twice running). */
  private next(): PlaceKind {
    if (!this.queue.length) {
      const last = this.places[this.places.length - 1]?.kind;
      const rest: PlaceKind[] = ['coral', 'kelp', 'city', 'wreck', 'edge', 'jelly'];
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
    const rng = new RNG(hash3(this.seed, r.i, 913));
    const { s0, y0 } = r;
    let s = s0;
    const go = (len: number, k: number) => (r.piece(len, k), (s += len));
    const push = () => this.places.push({ i: r.i, kind, seed: hash3(this.seed, r.i, 914), s0, s1: s });
    if (kind === 'beach') {
      go(BEACH, 0);
      push();
      r.done(kind, 'sweep', (q) => through(DOWN, q));
      return;
    }
    const len = rng.range(...LEN[kind]);
    const R = rng.range(850, 1250) * (kind === 'city' ? 1.2 : 1);
    go(len * 0.1, 0);
    go(len * 0.26, 1 / R);
    go(len * 0.1, 1 / (R * 2.5));
    go(len * 0.24, 1 / R);
    const back = clamp(-r.heading() * 0.95, (-len * 0.24) / 240, (len * 0.24) / 240);
    go(len * 0.03, 0);
    go(len * 0.24, back / (len * 0.24));
    go(len * 0.03, 0);
    push();
    const y = SEA - SHAPES[kind].deep;
    // (Down or up to its own depth over the first of it, gently.)
    r.done(kind, 'sweep', (q) => lerp(y0, y, smoothstep(s0, s0 + 300, q)));
  }

  /** The place at road position s (the road there must be planned). */
  placeAt(s: number): Place {
    const P = this.places;
    let lo = 0;
    let hi = P.length - 1;
    while (lo < hi) {
      const m = (lo + hi + 1) >> 1;
      if (P[m].s0 <= s) lo = m;
      else hi = m - 1;
    }
    return P[lo];
  }
  /** The places that share s: the one it is in, its nearer neighbour, and how much of that one there is (0..0.5). */
  mix(s: number, ease = EASE): { a: Place; b: Place; k: number } {
    const a = this.placeAt(s);
    const up = s > (a.s0 + a.s1) / 2;
    const b = this.places[a.i + (up ? 1 : -1)] ?? a;
    const d = up ? a.s1 - s : s - a.s0;
    // (The beach goes on as a beach right to its end: the road's own fall is all in it.)
    const e = a.kind === 'beach' || b.kind === 'beach' ? 60 : ease;
    return { a, b, k: 0.5 * (1 - smoothstep(0, e, d)) };
  }
  /** How much of a place there is at s (0..1). */
  amount(s: number, kind: PlaceKind, ease = EASE): number {
    const m = this.mix(s, ease);
    return (m.a.kind === kind ? 1 - m.k : 0) + (m.b.kind === kind ? m.k : 0);
  }

  private sh: Shape = { ...SHAPES.coral };
  shape(s: number): Shape {
    const m = this.mix(s);
    const A = SHAPES[m.a.kind], B = SHAPES[m.b.kind];
    for (const k of KEYS) this.sh[k] = lerp(A[k], B[k], m.k);
    return this.sh;
  }

  /** The ground's height over the road, d across from it at s. */
  rel(s: number, d: number): number {
    if (d > -6 && d < 4.4) return 0;
    const c = this.shape(s);
    const n = this.noise;
    const right = d > 0;
    const x = right ? d - 4.4 : -6 - d;
    const lump = c.rough * smoothstep(0.5, 9, x) * ((n(s / 17 + 5, d / 15) - 0.42) * 1.5 + (n(s / 5.2 + 50, d / 5) - 0.5) * 0.35 * (1 - smoothstep(40, 90, x)));
    const swell = (n(s / 120 + 9, d / 90 + 3) - 0.5) * 2;
    let h = lump;
    if (right) {
      const lip = c.dip > 30 ? (n(s / 23, 71) - 0.5) * 5 + 3.2 : 0;
      h -= c.dip * (c.dip > 30 ? smoothstep(lip, lip + c.run, x) : smoothstep(0, c.run, x));
      h += c.rise * (1 + 0.6 * swell) * smoothstep(c.from, c.from + 110, x);
    } else h += c.bank * smoothstep(0, 13, x) + c.hill * (1 + 0.5 * swell) * smoothstep(16, 90, x);
    // Down the beach the ground is the shore's own: it falls with the road, the water's edge a curving bay.
    const b = this.amount(s, 'beach');
    if (b > 0) {
      const at = (q: number) => through(DOWN, q);
      const dune = right ? 0 : 1.6 * smoothstep(4, 26, x) * (1 - smoothstep(150, 260, s));
      h += (at(s + bay(d)) - at(s) + dune) * b;
    }
    return h;
  }

  ground(s: number, d: number, y: number): number {
    return y + this.rel(s, d);
  }
}
