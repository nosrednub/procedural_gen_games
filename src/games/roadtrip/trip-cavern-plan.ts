// Under the mountain: how the road runs and what shape the rock is round it. Everything here is worked
// out from the seed and the road position alone, so the same seed is always the same cavern.
//
// The road goes from place to place: a hall (its walls, floor, roof and water given by a cross-section at
// each s), then a passage bored through the rock to the next. Halls bend gently to the right, so the whole
// of the hall lies in the child's window; the passages bend back to the left.
import { RNG, hash3, clamp, lerp, smoothstep, makeNoise2D } from '../../engine/rng';
import type { RoadLayer, RoadPlan } from './trips';

export type PlaceKind = 'down' | 'hall' | 'city' | 'crystal' | 'lake' | 'garden';

/**
 * The rock's cross-section: distances across from the road (metres, + on the child's side), heights
 * over the road. The ground is level from `el` to `er` (the ledge the road runs on) and falls to the
 * floor either side of it; the walls stand at `dl` and `dr`.
 */
export interface Section {
  dl: number;
  el: number;
  er: number;
  dr: number;
  /** The floor's height left and right of the ledge. */
  fl: number;
  fr: number;
  roof: number;
}
const KEYS = ['dl', 'el', 'er', 'dr', 'fl', 'fr', 'roof'] as const;

export interface Place {
  i: number;
  kind: PlaceKind;
  seed: number;
  /** The whole stretch, and the hall in it (the rest is the passage on to the next place). */
  s0: number;
  s1: number;
  a: number;
  b: number;
  /** The road's height through the hall. */
  level: number;
  /** The water's height (world y), or NaN where there is none. */
  water: number;
}

/** The passages' bore. */
export const BORED: Section = { dl: -7.9, el: -7.2, er: 4.8, dr: 5.5, fl: 0, fr: 0, roof: 6.4 };
/** The road and its shoulders: nothing may stand between these (d), up to CLEAR_Y over it. */
export const CLEAR = { left: -6.9, right: 4.35, y: 5 };

const HALLS: Record<Exclude<PlaceKind, 'down'>, { len: [number, number]; bend: [number, number]; mouth: number; sec: Section }> = {
  hall: { len: [1050, 1250], bend: [900, 1150], mouth: 16, sec: { dl: -13, el: -8, er: 4.9, dr: 330, fl: 0, fr: -80, roof: 150 } },
  city: { len: [1000, 1150], bend: [780, 950], mouth: 18, sec: { dl: -15, el: -8, er: 5.6, dr: 205, fl: 0, fr: -9, roof: 125 } },
  crystal: { len: [640, 800], bend: [500, 800], mouth: 14, sec: { dl: -12, el: -8.2, er: 5.4, dr: 46, fl: 0, fr: -2.5, roof: 27 } },
  lake: { len: [850, 1050], bend: [1100, 1600], mouth: 16, sec: { dl: -150, el: -7.4, er: 4.75, dr: 270, fl: -5, fr: -5, roof: 36 } },
  garden: { len: [750, 900], bend: [700, 1000], mouth: 16, sec: { dl: -24, el: -8, er: 5.2, dr: 120, fl: 1.2, fr: -4, roof: 58 } },
};
/** How far the road stands over the water, in the places that have it. */
const WATER_UNDER: Partial<Record<PlaceKind, number>> = { city: 7.5, lake: 1.5, hall: 78 };
/** How long the way down is: the great cavern opens about half a minute in. */
const DOWN = 500;

export class CavernPlan implements RoadPlan {
  readonly places: Place[] = [];
  readonly noise: ReturnType<typeof makeNoise2D>;
  private rng: RNG;
  private queue: PlaceKind[] = ['down', 'hall', 'city', 'crystal', 'lake', 'garden'];

  constructor(readonly seed: number) {
    this.rng = new RNG(hash3(seed, 901, 1));
    this.noise = makeNoise2D(new RNG(hash3(seed, 901, 2)));
  }

  /** The places in the order they come: the first time round as a story, then shuffled (the great cavern always leads to the city). */
  private next(): PlaceKind {
    if (!this.queue.length) {
      const r = this.rng;
      const last = this.places[this.places.length - 1]?.kind;
      const rest: PlaceKind[][] = [['crystal'], ['lake'], ['garden'], ['hall', 'city']];
      while (rest.length) {
        // (Never the same place twice running.)
        const from = rest.filter((g) => this.queue.length || g[0] !== last);
        const g = from[Math.floor(r.next() * from.length) % from.length] ?? rest[0];
        rest.splice(rest.indexOf(g), 1);
        this.queue.push(...g);
      }
    }
    return this.queue.shift()!;
  }

  lay(r: RoadLayer): void {
    const kind = this.next();
    const rng = new RNG(hash3(this.seed, r.i, 903));
    const { s0, y0 } = r;
    const seed = hash3(this.seed, r.i, 904);
    let s = s0;
    const go = (len: number, k: number) => (r.piece(len, k), (s += len));
    if (kind === 'down') {
      // Down from the gate: a long easy bend each way, and straight for the last of it, so the end is seen coming.
      go(130, 0);
      go(150, 1 / 420);
      go(140, -1 / 420);
      go(DOWN - 420, 0);
      const y = -DOWN * 0.042;
      this.places.push({ i: r.i, kind, seed, s0, s1: s, a: s, b: s, level: y, water: NaN });
      r.done(kind, 'sweep', (q) => lerp(0, y, smoothstep(40, DOWN - 60, q - s0)));
      return;
    }
    const H = HALLS[kind];
    const a = s0;
    const len = rng.range(...H.len);
    const R = rng.range(...H.bend);
    // Into the hall straight, then round it.
    go(len * 0.16, 0);
    go(len * 0.34, 1 / R);
    go(len * 0.12, 1 / (R * 2.2));
    go(len * 0.28, 1 / R);
    go(len * 0.1, 0);
    const b = s;
    // The passage on: back to the way the trip goes. From the great cavern it is only a tall gap in the rock, the city's lights beyond.
    const gap = kind === 'hall';
    const pass = gap ? 90 : rng.range(210, 290);
    const turn = gap ? 0 : clamp(-r.heading() * 0.92, -pass / 235, pass / 235);
    if (gap) go(pass, 0);
    else {
      go(pass * 0.12, 0);
      go(pass * 0.76, turn / (pass * 0.76));
      go(pass * 0.12, 0);
    }
    const level = y0;
    // (Never deeper or higher than a stone's throw from where it began: up where it has gone low.)
    const dir = level < -55 ? 1 : level > -18 ? -1 : rng.chance(0.5) ? 1 : -1;
    const out = gap ? level : level + dir * pass * rng.range(0.02, 0.04);
    const wu = WATER_UNDER[kind];
    this.places.push({ i: r.i, kind, seed, s0, s1: s, a, b, level, water: wu === undefined ? NaN : level - wu });
    r.done(kind, 'sweep', (q) => lerp(level, out, smoothstep(b + 10, b + pass - 10, q)));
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

  /** 0 in a passage, 1 well inside a hall: it opens within a few metres, like a door in a cliff. */
  open(p: Place, s: number): number {
    if (p.kind === 'down') return 0;
    const m = HALLS[p.kind].mouth;
    return smoothstep(0, m, Math.min(s - p.a, p.b - s));
  }

  /** The cross-section of the rock at s. */
  section(s: number, out: Section = { ...BORED }): Section {
    const p = this.placeAt(s);
    const n = this.noise;
    // The gap between the great cavern and the city: tall and narrow.
    const gap = p.kind === 'hall' && s > p.b;
    const base = gap ? GAP : BORED;
    // (The passages are bored but not machined: they swell and pinch a little.)
    const w = (n(s * 0.035, 3.3) - 0.5) * 1.6;
    Object.assign(out, base);
    out.dl -= Math.max(0, w);
    out.roof += w * 0.7 + 0.4;
    out.dr += Math.max(0, -w) * 0.8;
    const o = this.open(p, s);
    if (o <= 0 || p.kind === 'down') return out;
    const H = HALLS[p.kind].sec;
    // Along the hall the far wall swings in and out, the roof lifts and falls, the ledge widens here and there.
    const v1 = n(s / 190 + p.seed % 91, 11.5) - 0.5;
    const v2 = n(s / 130 + p.seed % 57, 31.5) - 0.5;
    const v3 = n(s / 45 + p.seed % 31, 51.5);
    for (const k of KEYS) {
      let h = H[k];
      if (k === 'dr') h *= 1 + v1 * 0.55;
      else if (k === 'roof') h *= 1 + v2 * 0.4;
      else if (k === 'dl' && p.kind !== 'lake') h -= v3 * 4;
      else if (k === 'er' && p.kind === 'hall') h += smoothstep(0.62, 0.8, v3) * 5;
      out[k] = lerp(out[k], h, o);
    }
    return out;
  }

  private sec: Section = { ...BORED };
  /** The ground's height over the road, d across from it. */
  rel(c: Section, d: number): number {
    if (d >= c.el && d <= c.er) return 0;
    const right = d > c.er;
    const f = right ? c.fr : c.fl;
    const x = right ? d - c.er : c.el - d;
    if (Math.abs(f) < 0.05) return f;
    // A cliff where it is deep, a bank where it is shallow.
    const run = Math.max(1.2, Math.abs(f) * (Math.abs(f) > 12 ? STEEP : 0.9));
    return f * smoothstep(0, run, x);
  }

  ground(s: number, d: number, y: number): number {
    return y + this.rel(this.section(s, this.sec), d);
  }
}
/** How far a high cliff leans out per metre down: nearly sheer, so the drop is seen from the road. */
export const STEEP = 0.07;
/** The gap in the rock between the great cavern and the city. */
const GAP: Section = { dl: -10.5, el: -7.6, er: 5.2, dr: 17, fl: 0.4, fr: -5, roof: 34 };

/** The city's places along its hall: where its stone bridge leaves the road. */
export const bridgeAt = (p: Place) => p.a + (p.b - p.a) * 0.3;
/** The places whose water is still enough, and near enough, to show everything again upside down. */
export const mirrored = (k: PlaceKind) => k === 'city' || k === 'lake';

export interface Shaft { s: number; d: number; r: number; lean: number }
/** The holes in the roof of a place (all of them; the ones in [s0, s1) are asked for by whoever builds there). */
export function shafts(plan: CavernPlan, p: Place): Shaft[] {
  if (p.kind !== 'hall' && p.kind !== 'garden') return [];
  const r = new RNG(hash3(p.seed, 5, 51));
  const out: Shaft[] = [];
  const hall = p.kind === 'hall';
  for (let s = p.a + (hall ? 170 : 130); s < p.b - 90; s += r.range(150, 240)) {
    const x = plan.section(s);
    out.push({ s, d: hall ? r.range(70, Math.min(190, x.dr * 0.7)) : r.range(24, 60), r: hall ? r.range(7, 13) : r.range(3, 5), lean: r.range(-26, 26) });
  }
  return out;
}
