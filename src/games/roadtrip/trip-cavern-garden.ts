// Under the mountain: the glowing garden. Mushrooms from a hand's height to a tree's, their caps lit from
// inside, ferns and moss under them, long threads with beads of light hanging from the roof, and fireflies.
// The small ones by the road puff out their spores when the hand comes by.
import * as THREE from 'three';
import { lerp } from '../../engine/rng';
import type { RNG } from '../../engine/rng';
import { HALO, SPARK, type Solid, type V3 } from './trip-geo';
import type { CavernPlan, Place } from './trip-cavern-plan';
import type { Part, RoadLamp } from './trip-cavern-piece';
import { roofAt } from './trip-cavern-rock';

const CAPS = [0x4fd8c0, 0xf08a5a, 0x9a7cf0, 0xe8c860, 0x5fb8f0].map((h) => new THREE.Color(h));
const STEM = new THREE.Color(0xd8d0c0);
const GILL = new THREE.Color(0xffe2a8);
const FERN = [0x74c48a, 0x5cb8a0, 0x98d070].map((h) => new THREE.Color(h));
const MOSS = [0x5f9a50, 0x4f8a60, 0x7fa850].map((h) => new THREE.Color(h));
const FLY = new THREE.Color(0xe8ff9a);
const BEAD = [0x8fffe0, 0xbfe8ff].map((h) => new THREE.Color(h));
const STEP = 5.5;

/** A mushroom `h` tall with a cap `w` across, spots on it, its underside glowing. */
export function mushroom(solid: Solid, r: RNG, x: number, y: number, z: number, h: number, w: number, c: THREE.Color, em: number): void {
  const R = w / 2;
  const lx = r.range(-0.12, 0.12) * h, lz = r.range(-0.12, 0.12) * h;
  const st = Math.min(R * 0.3, h * 0.13);
  const big = h > 3;
  solid.lathe(x, y, z, [[st * 1.5, -0.1], [st, h * 0.16], [st * 0.8, h * 0.6], [st * 0.95, h * 0.9]], big ? 9 : 6, STEM, 0.06, undefined, lx, lz);
  const cx = x + lx * 0.95, cz = z + lz * 0.95;
  const tall = R * r.range(0.62, 1.05);
  const N = big ? 14 : 9;
  // Under the cap: gills, lit. Then the cap, darker at the rim.
  solid.lathe(cx, y + h * 0.86, cz, [[st, 0], [R * 0.96, -0.02 * h]], N, GILL, 0.75);
  const dark = c.clone().multiplyScalar(0.55);
  solid.lathe(cx, y + h * 0.86, cz, [[R * 0.96, -0.02 * h], [R, tall * 0.12], [R * 0.86, tall * 0.5], [R * 0.52, tall * 0.84], [R * 0.04, tall]], N, (t) => C.copy(dark).lerp(c, t).clone(), em);
  // Pale spots: little discs lying on the cap.
  const m = big ? 9 : 4;
  for (let i = 0; i < m; i++) {
    const t = r.range(0, 6.28), k = r.range(0.25, 0.8);
    const rr = R * k, yy = y + h * 0.86 + tall * Math.pow(1 - k * k * 0.98, 0.62) + 0.01;
    const s = R * r.range(0.07, 0.14);
    const ct = Math.cos(t), sn = Math.sin(t);
    const P = (a: number, b: number): V3 => [cx + ct * (rr + a) - sn * b, yy - a * k * 1.1, cz + sn * (rr + a) + ct * b];
    solid.quad(P(-s, -s), P(s, -s), P(s, s), P(-s, s), SPOT, 0.5, true);
  }
}
const SPOT = new THREE.Color(0xfff2d0);
const C = new THREE.Color();

/** A fern: fronds arching out from one root, each a tapering strip with a dark midrib. */
export function fern(solid: Solid, r: RNG, x: number, y: number, z: number, size: number, c: THREE.Color): void {
  const n = r.int(6, 9);
  for (let i = 0; i < n; i++) {
    const t = (i / n) * Math.PI * 2 + r.range(-0.3, 0.3);
    const L = size * r.range(0.75, 1.1);
    const ct = Math.cos(t), st = Math.sin(t);
    let prev: [V3, V3] | null = null;
    for (let k = 0; k <= 5; k++) {
      const f = k / 5;
      const o = L * Math.sin(f * 1.5) * 0.85, up = L * (0.95 * f - 0.72 * f * f * f);
      const w = size * 0.13 * (k === 5 ? 0.1 : Math.sin(0.5 + f * 2.5)) * (k % 2 ? 1.25 : 0.8);
      const a: V3 = [x + ct * o - st * w, y + up, z + st * o + ct * w], b: V3 = [x + ct * o + st * w, y + up, z + st * o - ct * w];
      if (prev) solid.quad(a, b, prev[1], prev[0], C.copy(c).multiplyScalar(0.7 + 0.5 * f), 0.05, true);
      prev = [a, b];
    }
  }
}

/** A cushion of moss, or a boulder: a low lump. */
export function lump(solid: Solid, r: RNG, x: number, y: number, z: number, rad: number, h: number, c: THREE.Color): void {
  const ph = r.range(0, 6);
  solid.lathe(x, y - h * 0.25, z, [[rad, 0], [rad * 0.98, h * 0.45], [rad * 0.72, h * 0.9], [rad * 0.3, h * 1.18], [0.02, h * 1.25]], 9, c, 0, (i, a) => 1 + 0.16 * Math.sin(a * 2 + ph + i) + 0.1 * Math.sin(a * 5 + ph));
}

interface Shroom { s: number; d: number; h: number; hue: number }
/** The mushrooms beside the road, by the plan alone. */
export function nearShrooms(plan: CavernPlan, p: Place, s0: number, s1: number): Shroom[] {
  const out: Shroom[] = [];
  if (p.kind !== 'garden') return out;
  for (let k = Math.ceil(s0 / STEP); k * STEP < s1; k++) {
    const u = plan.noise(k * 1.31, p.seed % 77);
    const s = k * STEP + (plan.noise(k * 2.7, 6) - 0.5) * 3;
    if (u < 0.36 || s < p.a + 20 || s > p.b - 20) continue;
    out.push({ s, d: 5.35 + plan.noise(k * 1.9, 15) * 1.5, h: 0.9 + u * 1.1, hue: Math.floor(plan.noise(k * 0.23, 33 + (p.seed % 17)) * 4.99) });
  }
  return out;
}

export const garden: Part = {
  lamps(plan, s0, s1, out: RoadLamp[]) {
    const p = plan.placeAt((s0 + s1) / 2);
    for (const m of nearShrooms(plan, p, s0, s1)) out.push({ s: m.s, d: m.d, y: m.h * 0.75, c: CAPS[m.hue], r: 4.2 }, { s: m.s, d: m.d - 0.4, y: m.h * 0.7, c: GILL, r: 2.4 });
    if (p.kind !== 'garden') return;
    for (let s = Math.ceil(s0 / 16) * 16; s < s1; s += 16) {
      const h = CAPS[Math.floor(plan.noise(s * 0.03, 71) * 4.99)];
      out.push({ s, d: 22 + plan.noise(s, 4) * 30, y: 6, c: h, r: 22 }, { s: s + 8, d: -15, y: 4, c: h, r: 13 });
    }
  },
  *build(p) {
    const { plan, solid, glow, s0, s1 } = p;
    const pl = p.place((s0 + s1) / 2);
    if (pl.kind !== 'garden') return;
    const r = p.rng(81);
    const ok = (s: number) => plan.open(pl, s) > 0.98;
    for (const m of nearShrooms(plan, pl, s0, s1)) {
      const y = plan.rel(p.section(m.s), m.d);
      const q = p.at(m.s, m.d, y);
      const c = CAPS[m.hue];
      mushroom(solid, r, q[0], q[1], q[2], m.h, m.h * r.range(0.75, 1.05), c, 0.5);
      glow.dot(q[0], q[1] + m.h * 0.7, q[2], m.h * 0.9, c, 0.24, HALO, r.next(), 0.5, 0, 0.2);
      p.things.push({ kind: 'mushroom', s: m.s, x: q[0] + p.ox, y: q[1] + m.h * 1.05, z: q[2] + p.oz, n: m.h });
      p.pass.push({ s: m.s, w: 2.2, c: c.clone().multiplyScalar(0.55) });
      // A family of little ones at its foot.
      for (let i = r.int(1, 4); i > 0; i--) {
        const d = m.d + r.range(-0.5, 1.4), s = m.s + r.range(-1.3, 1.3);
        const a = p.at(s, Math.max(4.95, d), plan.rel(p.section(s), Math.max(4.95, d)));
        const h = r.range(0.25, 0.6);
        mushroom(solid, r, a[0], a[1], a[2], h, h * r.range(0.8, 1.1), c, 0.5);
      }
    }
    yield;
    // ---- The great ones, taller than the car, and taller than trees further in ----
    for (let i = 0; i < 17; i++) {
      const s = r.range(s0, s1);
      if (!ok(s)) continue;
      const x = { ...p.section(s) };
      const left = i < 3;
      const d = left ? lerp(-11, x.dl + 3, r.next()) : lerp(9.5, x.dr * 0.88, Math.pow(r.next(), 1.3));
      const h = left ? r.range(1.6, 4) : lerp(2.2, 24, Math.min(1, Math.pow(r.next(), 1.5) * (0.35 + d / 60)));
      const q = p.at(s, d, plan.rel(x, d) - 0.2);
      const w = h * r.range(0.55, 0.95);
      if (left && w / 2 > -d - 7.2) continue;
      const c = CAPS[(Math.floor(plan.noise(s * 0.03, 71) * 4.99) + (r.chance(0.3) ? 1 : 0)) % 5];
      mushroom(solid, r, q[0], q[1], q[2], h, Math.min(w, (d - 5.4) * 1.9 > 0 && !left ? (d - 5.4) * 1.9 : w), c, 0.42);
      glow.dot(q[0], q[1] + h * 0.84, q[2], w * 0.95, c, 0.22, HALO, r.next(), 0.35, 0, 0.25);
      if (i % 5 === 0) yield;
    }
    yield;
    // ---- Ferns and moss: thick by the road ----
    for (let i = 0; i < 120; i++) {
      const s = r.range(s0, s1);
      if (!ok(s)) continue;
      const d = i < 90 ? 4.75 + 5 * Math.pow(r.next(), 1.7) : i < 100 ? -r.range(8.2, 14) : r.range(9, 34);
      const q = p.at(s, d, plan.rel(p.section(s), d) - 0.04);
      if (i % 3 === 0) lump(solid, r, q[0], q[1], q[2], r.range(0.4, 0.9), r.range(0.25, 0.5), r.pick(MOSS));
      else fern(solid, r, q[0], q[1], q[2], d < 6.2 && d > 0 ? r.range(0.32, 0.7) : r.range(0.8, 1.7), r.pick(FERN));
      if (i % 12 === 11) yield;
    }
    // ---- Threads hanging from the roof, a bead of light at every hand's breadth ----
    for (let i = 0; i < 26; i++) {
      const s = r.range(s0, s1);
      if (!ok(s)) continue;
      const x = p.section(s);
      const d = r.range(8, x.dr * 0.75);
      const top = roofAt(x, d) + 1;
      const L = r.range(9, Math.max(12, top * 0.72));
      const a = p.at(s, d, top);
      solid.bar(a, [a[0], a[1] - L, a[2]], 0.035, FERN[1], 3);
      const c = BEAD[i % 2];
      const n = Math.floor(L / 1.7);
      for (let k = 1; k <= n; k++) glow.dot(a[0], a[1] - (L * k) / n, a[2], 0.05 + 0.05 * (k / n), c, 0.35 + 0.6 * (k / n), SPARK, r.next(), 0.6, 0, 0.5);
      glow.dot(a[0], a[1] - L, a[2], 0.9, c, 0.3);
    }
    // ---- Fireflies ----
    for (let i = 0; i < 60; i++) {
      const s = r.range(s0, s1);
      if (!ok(s)) continue;
      const near = i % 3 === 0;
      const d = near ? r.range(5.4, 9) : r.range(8, 50);
      const q = p.at(s, d, r.range(0.5, near ? 2.6 : 9));
      const ph = r.next(), sp = r.range(0.2, 0.6), amp = near ? 0.35 : r.range(0.6, 2.4);
      glow.dot(q[0], q[1], q[2], near ? 0.022 : 0.05, FLY, 1, SPARK, ph, sp, amp, 0.9);
      glow.dot(q[0], q[1], q[2], near ? 0.14 : 0.4, FLY, 0.4, HALO, ph, sp, amp, 0.9);
    }
  },
};
