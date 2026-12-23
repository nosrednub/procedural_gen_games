// Under the mountain: the lamplit city. It climbs the far wall of its hall in terraces from the quay to the
// roof, hundreds of windows lit, and stands again upside down in the dark water at its foot. A few houses are
// cut into the rock on the road's own side, a stone bridge goes over from the road, and lanterns hang on
// cables across the water. (The lift, the cable car and the boats are trip-cavern-moves.ts.)
import * as THREE from 'three';
import { RNG, hash3, clamp, lerp, smoothstep } from '../../engine/rng';
import { HALO, SPARK, type V3 } from './trip-geo';
import { bridgeAt, type CavernPlan, type Place } from './trip-cavern-plan';
import type { Part, RoadLamp } from './trip-cavern-piece';
import { house, WINDOW } from './trip-cavern-house';
import { GOLD, WARM, lantern } from './trip-cavern-road';

const STONE = new THREE.Color(0x9a8a84);
const STONE2 = new THREE.Color(0x7c7078);
const PAVE = new THREE.Color(0x8c8078);
const SMOKE = new THREE.Color(0.5, 0.42, 0.5);

/** The terraces: how far out the first stands, how deep and how high each is. */
export const QUAY = 72;
export const DEEP = 11.5;
export const RISE = 7.2;
export const LEVELS = 11;
/** The quay's height over the water. */
export const QUAY_Y = 1.6;

/** How many terraces the city has at s (none past its ends), and how far out it stands there. */
export function cityAt(plan: CavernPlan, p: Place, s: number): { n: number; d: number } {
  const u = (s - p.a) / (p.b - p.a);
  const env = smoothstep(0.1, 0.34, u) * (1 - smoothstep(0.8, 0.97, u));
  const n = plan.noise;
  // (In steps of eight metres, so a terrace's end is a corner and not a slope.)
  const q = Math.floor(s / 8);
  const k = env * (0.62 + 0.62 * n(q * 0.21 + 3, p.seed % 71)) * LEVELS;
  return { n: Math.round(clamp(k, 0, LEVELS)), d: QUAY + (n(q * 0.11 + 40, 8) - 0.5) * 16 + (1 - env) * 26 };
}
/** The two bays (eight metres each) kept clear for the hill lifts: where the city climbs highest. */
export function liftBays(plan: CavernPlan, p: Place): number[] {
  return [[0.38, 0.5], [0.58, 0.72]].map(([a, b]) => {
    let best = 0, n = -1;
    for (let k = Math.ceil((p.a + (p.b - p.a) * a) / 8); k * 8 < p.a + (p.b - p.a) * b; k++) {
      const c = cityAt(plan, p, k * 8 + 1).n;
      if (c > n) (n = c), (best = k * 8);
    }
    return best;
  });
}
/** The bays of the near side with a house cut in the rock. */
const nearHouse = (plan: CavernPlan, p: Place, k: number) => {
  const u = (k * 11 - p.a) / (p.b - p.a);
  return u > 0.16 && u < 0.86 && plan.noise(k * 0.9, 77.7) > 0.42;
};

export const city: Part = {
  lamps(plan, s0, s1, out: RoadLamp[]) {
    const p = plan.placeAt((s0 + s1) / 2);
    if (p.kind !== 'city') return;
    const base = p.water + QUAY_Y - p.level;
    for (let s = Math.ceil(s0 / 13) * 13; s < s1; s += 13) {
      const c = cityAt(plan, p, s);
      for (let k = 0; k < c.n; k += 2) out.push({ s: s + (k % 4 ? 5 : 0), d: c.d + k * DEEP + 1, y: base + k * RISE + 5, c: k % 4 ? GOLD : WARM, r: 21 });
    }
    const b = bridgeAt(p);
    if (b >= s0 && b < s1) out.push({ s: b - 5, d: 9, y: 3.2, c: GOLD, r: 13 }, { s: b - 5, d: 22, y: 3.4, c: GOLD, r: 15 });
    for (let k = Math.ceil(s0 / 11); k * 11 < s1; k++) if (nearHouse(plan, p, k)) out.push({ s: k * 11, d: -7.4, y: 3, c: GOLD, r: 9 });
  },
  *build(p) {
    const { plan, solid, glow, s0, s1 } = p;
    const pl = p.place((s0 + s1) / 2);
    if (pl.kind !== 'city') return;
    const base = pl.water + QUAY_Y - pl.level;
    const r = p.rng(31);
    const lifts = liftBays(plan, pl);
    // ---- The terraces ----
    for (let s = s0; s < s1; s += 8) {
      const c = cityAt(plan, pl, s + 1);
      if (!c.n) continue;
      const before = cityAt(plan, pl, s - 7), after = cityAt(plan, pl, s + 9);
      for (let k = 0; k <= c.n; k++) {
        const d = c.d + (k - (k ? 0 : 1)) * DEEP - (k ? DEEP * 0.5 : 0);
        const y = base + k * RISE;
        const low = k ? y - RISE : pl.water - pl.level - 2;
        // Its face, its pavement, and its ends where the next is lower or stands further back.
        solid.quad(p.at(s + 8, d, low), p.at(s, d, low), p.at(s, d, y), p.at(s + 8, d, y), k % 2 ? STONE : STONE2);
        solid.quad(p.at(s, d, y), p.at(s + 8, d, y), p.at(s + 8, d + DEEP * 1.6, y), p.at(s, d + DEEP * 1.6, y), PAVE);
        for (const [q, e] of [[before, s], [after, s + 8]] as const) if (q.n < k || Math.abs(q.d - c.d) > 0.5) solid.quad(p.at(e, d, low), p.at(e, d + DEEP * 1.6, low), p.at(e, d + DEEP * 1.6, y), p.at(e, d, y), STONE2);
        // A parapet, with arches under it here and there: dark, or lit from inside.
        solid.quad(p.at(s + 8, d - 0.15, y - 0.1), p.at(s, d - 0.15, y - 0.1), p.at(s, d - 0.15, y + 0.9), p.at(s + 8, d - 0.15, y + 0.9), STONE);
        if (r.chance(0.5)) {
          const a = s + r.range(1.5, 6), h = r.range(2.4, 3.6);
          solid.quad(p.at(a + 1.1, d - 0.06, low + 0.4), p.at(a - 1.1, d - 0.06, low + 0.4), p.at(a - 1.1, d - 0.06, low + h), p.at(a + 1.1, d - 0.06, low + h), WINDOW, r.chance(0.6) ? 0.8 : 0.12);
        }
      }
      yield;
      // ---- The houses, a row to each terrace ----
      if (lifts.includes(s)) continue;
      const yaw = p.yaw(s + 4);
      for (let k = 0; k < c.n; k++) {
        const y = base + k * RISE;
        let a = s + r.range(0, 1);
        while (a < s + 7.4) {
          const w = r.range(3.2, 6.2);
          if (r.chance(0.12)) {
            a += w * 0.6;
            continue;
          }
          const h = r.range(3.2, 6.6) * (r.chance(0.12) ? 1.9 : 1);
          const q = p.at(a + w / 2, c.d + k * DEEP + r.range(-0.5, 1.8), y);
          const top = house(solid, r, q[0], q[1], q[2], w, h, 5, yaw);
          if (top && r.chance(0.5)) {
            // Smoke: a few soft puffs, each a little higher and wider, leaning with the hall's slow draught.
            for (let i = 0; i < 6; i++) glow.dot(top[0] + i * 0.7, top[1] + 0.8 + i * 1.7, top[2] + i * 0.35, 0.7 + i * 0.5, SMOKE, 0.13 * (1 - i / 7), HALO, (i * 0.13) % 1, 0.35, 0.5, 0.35);
          }
          a += w + r.range(0.1, 0.9);
        }
        // Street lamps along the parapet.
        if ((Math.floor(s / 8) + k) % 2 === 0) {
          const q = p.at(s + 4, c.d + k * DEEP - DEEP * 0.42, y);
          solid.bar(q, [q[0], q[1] + 2.6, q[2]], 0.07, STONE2, 4);
          glow.dot(q[0], q[1] + 2.8, q[2], 0.32, WINDOW, 1, SPARK);
          glow.dot(q[0], q[1] + 2.8, q[2], 2.6, GOLD, 0.42);
        }
        // Stairs from one terrace up to the next.
        if (k + 1 < c.n && r.chance(0.28)) {
          const d0 = c.d + (k + 1) * DEEP - DEEP * 0.5 - 0.7;
          for (let i = 0; i < 6; i++) {
            const f = i / 6;
            const q = p.at(s + 0.6 + f * 6.6, d0, y);
            solid.box(q[0], q[1], q[2], 1.12, (RISE * (i + 1)) / 6, 1.3, yaw, STONE);
          }
        }
      }
      yield;
      // A tower now and then, above the roofs.
      if (c.n > 4 && r.chance(0.2)) {
        const k = Math.floor(r.range(1, c.n - 2));
        const q = p.at(s + 4, c.d + k * DEEP + 4, base + k * RISE);
        const h = r.range(17, 26);
        solid.box(q[0], q[1], q[2], 4.6, h, 4.6, yaw, STONE, STONE, 0.86);
        const t: V3 = [q[0], q[1] + h, q[2]];
        solid.lathe(t[0], t[1], t[2], [[3, -0.4], [2.4, 0.8], [1.2, 4], [0.06, 9]], 8, r.pick(SPIRES));
        for (let i = 0; i < 5; i++) {
          const y = 3 + i * (h - 5) / 4.4;
          const e = 2.3 * (1 - (0.14 * y) / h) + 0.06;
          const u = Math.cos(yaw), v = Math.sin(yaw);
          const W = (a: number, up: number): V3 => [q[0] + a * u + e * v, q[1] + up, q[2] + a * v - e * u];
          solid.quad(W(0.45, y), W(-0.45, y), W(-0.45, y + 1.9), W(0.45, y + 1.9), WINDOW, 1);
        }
        glow.dot(t[0], t[1] - 2, t[2], 8, GOLD, 0.2);
      }
    }
    yield;
    // ---- Lanterns on cables, slung from the city over the water to the road's side ----
    for (let s = Math.ceil(s0 / 52) * 52; s < s1; s += 52) {
      const c = cityAt(plan, pl, s);
      if (c.n < 3) continue;
      const a = p.at(s, 5.2, 9.5), b = p.at(s + 18, c.d + 2 * DEEP, base + 3 * RISE);
      const m = p.at(s, 5.2, -0.4);
      solid.bar(m, a, 0.09, STONE2, 5, 0.06);
      let prev = a;
      const n = 22;
      for (let i = 1; i <= n; i++) {
        const f = i / n;
        const q: V3 = [lerp(a[0], b[0], f), lerp(a[1], b[1], f) - 9 * 4 * f * (1 - f) * 0.5, lerp(a[2], b[2], f)];
        solid.bar(prev, q, 0.03, STONE2, 3);
        if (i % 2 && i < n) {
          lantern(solid, glow, q[0], q[1], q[2], 1.5, i, 0);
          glow.dot(q[0], q[1] - 0.45, q[2], 1.9, GOLD, 0.5);
        }
        prev = q;
      }
    }
    // ---- Houses cut into the rock on the road's own side ----
    for (let k = Math.ceil(s0 / 11); k * 11 < s1; k++) {
      if (!nearHouse(plan, pl, k)) continue;
      const s = k * 11;
      const q = p.at(s, -11.1, 0);
      const rr = new RNG(hash3(plan.seed, k, 88));
      house(solid, rr, q[0], q[1], q[2], rr.range(5, 7.6), rr.range(4.4, 8.4), 5, p.yaw(s) + Math.PI, 2);
      const l = p.at(s + 2.2, -8.1, 3.1);
      solid.bar(p.at(s + 2.2, -8.7, 3.2), l, 0.04, STONE2, 4);
      lantern(solid, glow, l[0], l[1], l[2], 1.4, 0);
    }
    // ---- The bridge from the road to the city ----
    const bs = bridgeAt(pl);
    if (bs >= s0 && bs < s1) {
      yield;
      const c = cityAt(plan, pl, bs);
      const to = c.d - 2;
      const n = 5;
      const y0 = 0.12, wy = pl.water - pl.level;
      const span = (to - 5.4) / n;
      const deck = (d: number) => lerp(y0, base + 0.1, smoothstep(5.4, to, d)) + Math.sin(((d - 5.4) / (to - 5.4)) * Math.PI) * 2.6;
      for (let i = 0; i < n; i++) {
        const d0 = 5.4 + i * span, m = 8;
        for (let j = 0; j < m; j++) {
          const a = d0 + (j / m) * span, b = d0 + ((j + 1) / m) * span;
          const arch = (d: number) => {
            const u = ((d - d0) / span) * 2 - 1;
            return Math.min(deck(d) - 0.7, wy - 1 + (deck(d0 + span / 2) - 1.1 - wy + 1) * Math.sqrt(Math.max(0, 1 - Math.pow(Math.abs(u) / 0.9, 2.4))));
          };
          for (const e of [-1, 1]) {
            const q = bs + e * 2.2;
            solid.quad(p.at(q, a, arch(a)), p.at(q, b, arch(b)), p.at(q, b, deck(b) + 1), p.at(q, a, deck(a) + 1), STONE, 0, true);
          }
          solid.quad(p.at(bs - 2.2, a, deck(a)), p.at(bs + 2.2, a, deck(a)), p.at(bs + 2.2, b, deck(b)), p.at(bs - 2.2, b, deck(b)), PAVE);
          solid.quad(p.at(bs + 2.2, a, arch(a)), p.at(bs - 2.2, a, arch(a)), p.at(bs - 2.2, b, arch(b)), p.at(bs + 2.2, b, arch(b)), STONE2, 0, true);
          solid.quad(p.at(bs - 2.5, a, deck(a) + 1.02), p.at(bs - 2.1, a, deck(a) + 1.02), p.at(bs - 2.1, b, deck(b) + 1.02), p.at(bs - 2.5, b, deck(b) + 1.02), STONE);
          solid.quad(p.at(bs + 2.1, a, deck(a) + 1.02), p.at(bs + 2.5, a, deck(a) + 1.02), p.at(bs + 2.5, b, deck(b) + 1.02), p.at(bs + 2.1, b, deck(b) + 1.02), STONE);
        }
        for (const e of [-1, 1]) {
          const q = p.at(bs + e * 2.3, d0 + 0.3, deck(d0) + 1);
          solid.box(q[0], q[1] - 0.6, q[2], 0.5, 1.1, 0.5, p.yaw(bs), STONE);
          solid.bar(q, [q[0], q[1] + 2, q[2]], 0.05, STONE2, 5);
          lantern(solid, glow, q[0], q[1] + 2.4, q[2], 1.7, p.yaw(bs));
        }
      }
    }
  },
};
const SPIRES = [0x3f6a70, 0x5c5a88, 0x7c4a3c].map((h) => new THREE.Color(h));
