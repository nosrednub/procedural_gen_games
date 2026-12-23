// Under the mountain: the crystal galleries. Clusters of tall six-sided crystals grow out of the ground, the
// walls and the roof, lit from within; each colours the rock round it, and, as it goes by the window, the
// cabin and the arm. The ones beside the road are near enough to ring under the fingers.
import * as THREE from 'three';
import { lerp } from '../../engine/rng';
import type { RNG } from '../../engine/rng';
import { HALO, SPARK, type Solid, type V3 } from './trip-geo';
import type { CavernPlan, Place } from './trip-cavern-plan';
import type { Part, RoadLamp } from './trip-cavern-piece';
import { boulder, roofAt, rockOf, spike, wallAt } from './trip-cavern-rock';

const HUES = [0x5fe0e8, 0x8f7cf0, 0xe07ad8, 0x6fa8ff, 0x7af0c0].map((h) => new THREE.Color(h));
/** Metres between the clusters by the road. */
const STEP = 9;

/** One crystal: from `a`, along the unit `v`, `len` long and `r` thick, its six sides and its point each their own tone. */
export function crystal(solid: Solid, a: V3, v: V3, len: number, r: number, c: THREE.Color, em: number, turn: number): void {
  const [vx, vy, vz] = v;
  let px = -vz, pz = vx;
  const l = Math.hypot(px, pz);
  if (l < 0.1) (px = 1), (pz = 0);
  else (px /= l), (pz /= l);
  const qx = vy * pz, qy = vz * px - vx * pz, qz = -vy * px;
  const ring = (at: number, k: number) => Array.from({ length: 6 }, (_, i): V3 => {
    const t = turn + (i / 6) * Math.PI * 2;
    const c0 = Math.cos(t) * r * k, s0 = Math.sin(t) * r * k;
    return [a[0] + vx * at + px * c0 + qx * s0, a[1] + vy * at + qy * s0, a[2] + vz * at + pz * c0 + qz * s0];
  });
  const foot = ring(0, 0.8), neck = ring(len * 0.78, 1);
  const tip: V3 = [a[0] + vx * len, a[1] + vy * len, a[2] + vz * len];
  for (let i = 0; i < 6; i++) {
    const j = (i + 1) % 6;
    const k = FACETS[i];
    C.copy(c).multiplyScalar(k);
    solid.quad(foot[i], foot[j], neck[j], neck[i], C, em);
    // (The point's faces: a quad with two corners a hair apart, so they get their ink line too.)
    const e: V3 = [lerp(tip[0], neck[j][0], 0.04), lerp(tip[1], neck[j][1], 0.04), lerp(tip[2], neck[j][2], 0.04)];
    C.copy(c).multiplyScalar(k * 1.35);
    solid.quad(neck[i], neck[j], e, tip, C, em);
  }
}
const FACETS = [0.38, 0.75, 1.0, 0.6, 0.3, 0.88];
const C = new THREE.Color();
const RK = rockOf('crystal')[0].clone().multiplyScalar(0.9);

/** A cluster: one tall crystal and smaller ones leaning out round it. `up` 1 stands, -1 hangs. */
export function cluster(solid: Solid, r: RNG, x: number, y: number, z: number, big: number, n: number, c: THREE.Color, up = 1): void {
  for (let i = 0; i < n; i++) {
    const t = (i / Math.max(1, n - 1)) * Math.PI * 2 + r.range(-0.4, 0.4);
    const out = i === 0 ? r.range(0, 0.15) : r.range(0.3, 0.95);
    const len = big * (i === 0 ? 1 : r.range(0.35, 0.75));
    const vx = Math.cos(t) * out, vz = Math.sin(t) * out;
    const l = Math.hypot(vx, 1, vz);
    const k = i === 0 ? 0 : big * 0.1;
    crystal(solid, [x + Math.cos(t) * k, y - 0.3 * up, z + Math.sin(t) * k], [vx / l, up / l, vz / l], len, len * r.range(0.085, 0.13), c, r.range(0.55, 0.85), r.range(0, 1));
  }
}

/** The clusters by the road: where they are, how tall, their colour. Worked out from the plan alone. */
export interface Growth { s: number; d: number; big: number; hue: number }
export function nearCrystals(plan: CavernPlan, p: Place, s0: number, s1: number): Growth[] {
  const out: Growth[] = [];
  if (p.kind !== 'crystal') return out;
  for (let k = Math.ceil(s0 / STEP); k * STEP < s1; k++) {
    const u = plan.noise(k * 1.7, p.seed % 83);
    if (u < 0.34 || k * STEP < p.a + 22 || k * STEP > p.b - 22) continue;
    // (Colours drift along the gallery rather than being thrown about.)
    const hue = Math.floor(plan.noise(k * 0.11, 9.5 + (p.seed % 13)) * 4.99);
    out.push({ s: k * STEP + (plan.noise(k * 3.1, 2) - 0.5) * 5, d: 5.6 + plan.noise(k * 2.3, 5) * 1.6, big: 1.5 + u * 1.7, hue });
  }
  return out;
}

export const crystals: Part = {
  lamps(plan, s0, s1, out: RoadLamp[]) {
    const p = plan.placeAt((s0 + s1) / 2);
    for (const g of nearCrystals(plan, p, s0, s1)) out.push({ s: g.s, d: g.d - 0.8, y: g.big * 0.6, c: HUES[g.hue], r: 7.5 });
    if (p.kind !== 'crystal') return;
    for (let s = Math.ceil(s0 / 20) * 20; s < s1; s += 20) {
      const h = HUES[Math.floor(plan.noise(s * 0.012, 9.5 + (p.seed % 13)) * 4.99)];
      out.push({ s, d: 24, y: 5, c: h, r: 22 }, { s: s + 9, d: 14, y: 18, c: HUES[(HUES.indexOf(h) + 1) % 5], r: 20 }, { s, d: -10, y: 5, c: h, r: 12 }, { s: s + 10, d: plan.section(s + 10).dr - 9, y: 9, c: h, r: 21 });
    }
  },
  *build(p) {
    const { plan, solid, glow, s0, s1 } = p;
    const pl = p.place((s0 + s1) / 2);
    if (pl.kind !== 'crystal') return;
    const r = p.rng(41);
    for (const g of nearCrystals(plan, pl, s0, s1)) {
      const q = p.at(g.s, g.d, plan.rel(p.section(g.s), g.d));
      const c = HUES[g.hue];
      cluster(solid, r, q[0], q[1], q[2], g.big, 7, c);
      glow.dot(q[0], q[1] + g.big * 0.5, q[2], g.big * 1.3, c, 0.26, HALO, r.next(), 0.5, 0, 0.25);
      p.things.push({ kind: 'crystal', s: g.s, x: q[0] + p.ox, y: q[1] + g.big * 0.72, z: q[2] + p.oz, n: g.hue });
      p.pass.push({ s: g.s, w: 3.2, c: C.copy(c).multiplyScalar(0.85).clone() });
    }
    yield;
    // Across the gallery: groves of them, some taller than a house, and hanging from the roof.
    for (let i = 0; i < 30; i++) {
      const s = r.range(s0, s1);
      const x = { ...p.section(s) };
      if (plan.open(pl, s) < 0.98) continue;
      const c = HUES[(Math.floor(plan.noise(s * 0.012, 9.5 + (pl.seed % 13)) * 4.99) + (r.chance(0.25) ? 1 : 0)) % 5];
      const hang = i >= 20;
      const d = hang ? r.range(-6, x.dr * 0.8) : r.range(11, x.dr * 0.92);
      const big = hang ? r.range(3, 7) : lerp(1.8, 13, Math.pow(r.next(), 2.1));
      const q: [number, number, number] = [...p.at(s, d, hang ? roofAt(x, d) + 1 : plan.rel(x, d) - 0.3)];
      if (hang && roofAt(x, d) - big < 7) continue;
      if (hang) {
        const k = p.at(s, d, roofAt(x, d) + 5);
        spike(solid, r, k[0], k[1], k[2], big * 0.75, -(big * 0.9 + 6), RK, 8);
        q[1] -= big * 0.35;
      }
      cluster(solid, r, q[0], q[1], q[2], big, 9, c, hang ? -1 : 1);
      if (big > 3.5) glow.dot(q[0], q[1] + big * (hang ? -0.5 : 0.45), q[2], big * 1.1, c, 0.2, HALO, r.next(), 0.4, 0, 0.3);
      if (!hang) glow.pool(q[0], q[1] + 0.4, q[2], big * 1.1, big * 1.1, 0, c, 0.22);
      if (i % 3 === 0) yield;
    }
    yield;
    // Growing straight out of the far wall, high and low, so the gallery glitters all the way up.
    for (let i = 0; i < 16; i++) {
      const s = r.range(s0, s1);
      if (plan.open(pl, s) < 0.98) continue;
      const x = { ...p.section(s) };
      const up = Math.pow(r.next(), 0.8);
      const y = lerp(x.fr + 1, x.roof * 0.72, up);
      // (Out of a knob of rock standing from the wall, so they are held.)
      const wd = wallAt(x, y);
      const q = p.at(s, wd - 2.4, y), to = p.at(s + r.range(-6, 6), 10, y + r.range(-3, 9));
      const v: V3 = [to[0] - q[0], to[1] - q[1], to[2] - q[2]];
      const l = Math.hypot(...v);
      const c = HUES[(Math.floor(plan.noise(s * 0.012, 9.5 + (pl.seed % 13)) * 4.99) + (r.chance(0.3) ? 1 : 0)) % 5];
      const n = r.int(4, 7), L = r.range(2.5, 6.5);
      const k0 = p.at(s, wd - 0.6, y - 2.6);
      boulder(solid, r, k0[0], k0[1], k0[2], 3.8, 4.6, RK);
      for (let k = 0; k < n; k++) {
        const w: V3 = [v[0] / l + r.range(-0.5, 0.5), v[1] / l + r.range(-0.5, 0.6), v[2] / l + r.range(-0.5, 0.5)];
        const m = Math.hypot(...w);
        crystal(solid, [q[0] + r.range(-1, 1), q[1] + r.range(-1, 1), q[2] + r.range(-1, 1)], [w[0] / m, w[1] / m, w[2] / m], L * r.range(0.5, 1), L * r.range(0.06, 0.1), c, r.range(0.5, 0.8), r.next());
      }
      glow.dot(q[0] + v[0] / l * 2, q[1], q[2] + v[2] / l * 2, L * 1.1, c, 0.2);
    }
    // Seams of little ones along the ledge, from rock to rock.
    for (let s = s0; s < s1; s += 0.9) {
      if (plan.noise(s / 9, 61) < 0.5 || plan.open(pl, s) < 0.98) continue;
      const q = p.at(s + r.range(-0.3, 0.3), 5.3 + r.range(-0.25, 0.7), -0.05);
      const v: V3 = [r.range(-0.5, 0.5), 1, r.range(-0.5, 0.5)];
      const m = Math.hypot(...v);
      crystal(solid, q, [v[0] / m, 1 / m, v[2] / m], r.range(0.14, 0.42), r.range(0.02, 0.045), HUES[Math.floor(plan.noise(s / STEP * 0.11, 9.5 + (pl.seed % 13)) * 4.99)], 0.6, 0);
    }
    // On the wall side, low.
    for (let i = 0; i < 6; i++) {
      const s = r.range(s0, s1);
      if (plan.open(pl, s) < 0.98) continue;
      const x = p.section(s);
      const q = p.at(s, Math.min(-8.6, x.dl + 1.6), 0);
      cluster(solid, r, q[0], q[1], q[2], r.range(1.4, 3), 6, HUES[Math.floor(plan.noise(s * 0.012, 9.5 + (pl.seed % 13)) * 4.99)]);
    }
    // Dust in the air, catching their light.
    for (let i = 0; i < 40; i++) {
      const s = r.range(s0, s1);
      if (plan.open(pl, s) < 0.98) continue;
      const q = p.at(s, r.range(5, 34), r.range(0.4, 12));
      glow.dot(q[0], q[1], q[2], r.range(0.02, 0.06), HUES[r.int(0, 4)], 0.8, SPARK, r.next(), r.range(0.15, 0.4), r.range(0.4, 1.6), 0.8);
    }
  },
};
