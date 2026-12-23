// Under the mountain: the crystal galleries. Clusters of tall six-sided crystals grow out of the ground, the
// walls and the roof, lit from within; each colours the rock round it, and, as it goes by the window, the
// cabin and the arm. The ones beside the road are near enough to ring under the fingers.
import * as THREE from 'three';
import { lerp } from '../../engine/rng';
import type { RNG } from '../../engine/rng';
import { HALO, SPARK, type Solid, type V3 } from './trip-geo';
import type { CavernPlan, Place } from './trip-cavern-plan';
import type { Part, RoadLamp } from './trip-cavern-piece';
import { roofAt } from './trip-cavern-rock';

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
const FACETS = [0.5, 0.82, 1.1, 0.7, 0.42, 0.95];
const C = new THREE.Color();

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
      out.push({ s, d: 24, y: 5, c: h, r: 22 }, { s: s + 9, d: 14, y: 18, c: HUES[(HUES.indexOf(h) + 1) % 5], r: 20 }, { s, d: -10, y: 5, c: h, r: 12 });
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
    for (let i = 0; i < 13; i++) {
      const s = r.range(s0, s1);
      const x = { ...p.section(s) };
      if (plan.open(pl, s) < 0.98) continue;
      const c = HUES[(Math.floor(plan.noise(s * 0.012, 9.5 + (pl.seed % 13)) * 4.99) + (r.chance(0.25) ? 1 : 0)) % 5];
      const hang = i >= 8;
      const d = hang ? r.range(-6, x.dr * 0.8) : r.range(11, x.dr * 0.92);
      const big = hang ? r.range(3, 7) : lerp(3, 12, Math.pow(r.next(), 1.8));
      const q = p.at(s, d, hang ? roofAt(x, d) + 1 : plan.rel(x, d) - 0.3);
      if (hang && roofAt(x, d) - big < 7) continue;
      cluster(solid, r, q[0], q[1], q[2], big, 9, c, hang ? -1 : 1);
      glow.dot(q[0], q[1] + big * (hang ? -0.5 : 0.45), q[2], big * 1.5, c, 0.2, HALO, r.next(), 0.4, 0, 0.3);
      if (i % 3 === 0) yield;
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
