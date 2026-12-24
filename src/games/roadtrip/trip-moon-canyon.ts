// On the moon: the crystal canyon, a narrow cleft the sun hardly reaches. Crystals taller than houses stand on its
// ledges and lean from its walls, and small ones crowd to the road's very edge, where a hand can ring them: the
// one that is touched answers, and a wave of light runs from it up and down the canyon (trip-moon-mat.ts).
import * as THREE from 'three';
import type { RNG } from '../../engine/rng';
import { HALO, SPARK, type V3 } from './trip-geo';
import { KIND } from './trip-moon-mat';
import type { Part, Piece } from './trip-moon-piece';
import { crag, TAU } from './trip-shape';

const c = (h: number) => new THREE.Color(h);
/** Aqua, rose, gold, violet, mint. */
export const GEMS = [c(0x2cb8dc), c(0xec6496), c(0xf2a838), c(0x8460ec), c(0x44d8a0)];
const ROCKS = c(0x8f86a8), ROCKP = c(0xb2a8c4);
const A = new THREE.Color(), WHITE = c(0xffffff);

/** One crystal: six flat sides and a point, standing at `at`, leaning by (lx, lz) over its height. */
export function gem(p: Piece, s: number, at: V3, r: number, h: number, lx: number, lz: number, col: THREE.Color, ph: number, turn: number): void {
  const g = p.solid, n = 6, neck = 0.8;
  const P = (i: number, t: number): V3 => {
    const a = (i / n) * TAU + turn, k = t >= 1 ? 0 : t > 0.5 ? 0.9 : 1.0, q = r * k * (i % 2 ? 0.86 : 1.05);
    return [at[0] + Math.cos(a) * q + lx * t * h, at[1] + t * h, at[2] + Math.sin(a) * q + lz * t * h];
  };
  const face = (a: V3, b: V3, d: V3, e: V3 | null, t0: number, t1: number, i: number) => {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    const nx = -(uy * vz - uz * vy), ny = -(uz * vx - ux * vz), nz = -(ux * vy - uy * vx), k = g.count;
    // (Each side its own tone, brighter toward the tip.)
    const tone = 0.72 + 0.34 * ((i * 5) % 6) / 6;
    for (const [q, t] of [[a, t0], [b, t0], [d, t1], [e, t1]] as [V3 | null, number][]) {
      if (!q) continue;
      A.copy(col).multiplyScalar(tone).lerp(WHITE, 0.32 * t * t);
      g.vert(q[0], q[1], q[2], nx, ny, nz, A, 0.4 + 0.45 * t, s, ph, 0, KIND.CRYSTAL);
    }
    g.tri(k, k + 1, k + 2);
    if (e) g.tri(k, k + 2, k + 3);
  };
  for (let i = 0; i < n; i++) {
    const j = i + 1;
    face(P(i, -0.05), P(j, -0.05), P(j, neck), P(i, neck), 0, neck, i);
    face(P(i, neck), P(j, neck), P(i, 1), null, neck, 1, i + 2);
    // A bright edge down each corner, drawn as ink is.
    if (h > 0.8) g.bar(P(i, 0), P(i, neck), r * 0.028, A.copy(col).lerp(WHITE, 0.72), 3, r * 0.022, 0.8);
  }
}
/** A cluster round one tall one. */
function cluster(p: Piece, s: number, d: number, y: number, h: number, n: number, col: THREE.Color, r: RNG, inward: number): void {
  const f = p.frame(s), b = p.at(s, d, y);
  for (let i = 0; i < n; i++) {
    const a = r.range(0, TAU), k = i === 0 ? 0 : r.range(0.3, 1), H = i === 0 ? h : h * r.range(0.25, 0.7), R = H * r.range(0.085, 0.13);
    let ux = Math.cos(a) * k, uz = Math.sin(a) * k;
    // (By the road, one that would lean out over it leans the other way.)
    const over = ux * f.rx + uz * f.rz;
    if (d > 0 && d + over * (h * 0.2 + H * 0.4) - inward * H - R < 4) (ux -= 2 * over * f.rx), (uz -= 2 * over * f.rz);
    const x = ux * h * 0.2, z = uz * h * 0.2;
    // They lean apart, and all of them a little toward the light over the road.
    const lx = ux * 0.4 - f.rx * inward, lz = uz * 0.4 - f.rz * inward;
    gem(p, s, [b[0] + x, b[1] - H * 0.06, b[2] + z], R, H, lx, lz, col, r.next(), a);
  }
  p.glow.dot(b[0] - f.rx * inward * h * 0.5, b[1] + h * 0.45, b[2] - f.rz * inward * h * 0.5, h * 0.7 + 0.3, col, h > 3 ? 0.13 : 0.2, HALO, r.next(), 0.5, 0, 0.3);
  p.lamps.push({ x: b[0], y: b[1] + h * 0.5, z: b[2], c: col.clone().multiplyScalar(h > 4 ? 0.95 : 0.75), r: 3 + h * 1.35 });
}

export const canyon: Part = function* (p) {
  const { plan, solid, glow } = p, r = p.rng(81);
  const amount = (s: number) => plan.amount(s, 'canyon', 90);
  if (amount(p.s0) < 0.02 && amount(p.s1) < 0.02) return;
  // Close by the road, on the child's side: knee-high to twice the car's height, every few metres, in runs of one colour.
  for (let s = Math.ceil(p.s0 / 3.4) * 3.4; s < p.s1; s += 3.4) {
    const k = amount(s);
    if (k < 0.45 || r.next() > 0.86) continue;
    const v = s + r.range(-0.9, 0.9), d = r.range(4.75, 5.7), h = (r.next() < 0.24 ? r.range(2.6, 4.4) : r.range(1.15, 2.1)) * Math.min(1, k * 1.2);
    const col = GEMS[Math.floor(Math.abs(plan.noise(v / 45 + 11, 77) * 9.7)) % GEMS.length], y = plan.rel(v, d);
    cluster(p, v, d, y, h, 3 + Math.floor(r.next() * 3), col, r, 0.04);
    p.thing('crystal', v, p.at(v, d - 0.1, y + Math.min(1.25, h * 0.8)), Math.floor(r.next() * 8));
  }
  yield;
  // The great ones, on the ledges and out of the walls, both sides.
  for (let i = 0; i < 17; i++) {
    const s = r.range(p.s0, p.s1), k = amount(s), left = r.next() < 0.34;
    if (k < 0.5) continue;
    const d = left ? -r.range(10.5, 21) : r.range(9.5, 23), h = r.range(4, 13) * (left ? 0.85 : 1);
    const col = GEMS[Math.floor(Math.abs(plan.noise(s / 45 + 11, 77) * 9.7 + r.range(-0.6, 0.9))) % GEMS.length];
    cluster(p, s, d, plan.rel(s, d) - 0.2, h, 4 + Math.floor(r.next() * 4), col, r, left ? -0.2 : 0.2);
    if (i % 5 === 4) yield;
  }
  // Broken rock at the walls' feet, and sparks that hang in the still air of the place, each over its crystal.
  for (let i = 0; i < 14; i++) {
    const s = r.range(p.s0, p.s1), left = r.next() < 0.4, d = left ? -r.range(8, 12) : r.range(7, 14);
    if (amount(s) < 0.4) continue;
    const k = r.range(0.3, 1.1);
    crag(solid, p.on(s, d, k * 0.2), k, k * 0.8, r, ROCKS, ROCKP);
  }
  for (let i = 0; i < 26; i++) {
    const s = r.range(p.s0, p.s1);
    if (amount(s) < 0.5) continue;
    const q = p.at(s, r.next() < 0.7 ? r.range(4.4, 12) : -r.range(7, 13), r.range(0.6, 6));
    glow.dot(q[0], q[1], q[2], 0.05, GEMS[Math.floor(r.next() * 5)], 0.8, SPARK, r.next(), r.range(0.15, 0.4), 0.3, 0.8);
  }
};
