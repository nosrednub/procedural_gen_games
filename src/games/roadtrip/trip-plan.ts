// What every trip whose road goes from place to place plans with (trip-*-plan.ts): which place a road position is in,
// how one eases into the next, and a smooth line through given heights.
import { smoothstep } from '../../engine/rng';

/** One place along the road. */
export interface PlaceOf<K extends string> {
  i: number;
  kind: K;
  seed: number;
  s0: number;
  s1: number;
}

export abstract class Places<K extends string> {
  readonly places: PlaceOf<K>[] = [];
  /** `ease`: over how many metres (each side of the line) one place becomes the next. */
  constructor(private ease: number) {}

  /** The place at road position s (the road there must be planned). */
  placeAt(s: number): PlaceOf<K> {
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
  /** Two places that want another way of easing into each other. */
  protected easeOf(_a: PlaceOf<K>, _b: PlaceOf<K>, ease: number): number {
    return ease;
  }
  /** The places that share s: the one it is in, its nearer neighbour, and how much of that one there is (0..0.5). */
  mix(s: number, ease = this.ease): { a: PlaceOf<K>; b: PlaceOf<K>; k: number } {
    const a = this.placeAt(s);
    const up = s > (a.s0 + a.s1) / 2;
    const b = this.places[a.i + (up ? 1 : -1)] ?? a;
    const d = up ? a.s1 - s : s - a.s0;
    return { a, b, k: 0.5 * (1 - smoothstep(0, this.easeOf(a, b, ease), d)) };
  }
  /** How much of a place there is at s (0..1). */
  amount(s: number, kind: K, ease = this.ease): number {
    const m = this.mix(s, ease);
    return (m.a.kind === kind ? 1 - m.k : 0) + (m.b.kind === kind ? m.k : 0);
  }
}

/** A smooth line through rising (or falling) points: no bump, no overshoot. */
export function through(P: readonly (readonly [number, number])[], x: number): number {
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
