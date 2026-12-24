// On the moon: the ramp. A slender white road on tall stems, up from the mountain's top through the cloud, on by
// itself among the stars, and down to the moon. A rail runs along it for the hand, a small warm lamp on every post.
import * as THREE from 'three';
import { smoothstep } from '../../engine/rng';
import { HALO, type V3 } from './trip-geo';
import { MOON, RAMP, DOWN } from './trip-moon-plan';
import type { Part, Piece } from './trip-moon-piece';

export const WHITE = new THREE.Color(0xe6dcd2);
export const IVORY = new THREE.Color(0xcdbfb8);
export const GOLD = new THREE.Color(1, 0.62, 0.24);
export const BRASS = new THREE.Color(0xc89a4c);
export const LAMP = new THREE.Color(1, 0.72, 0.36);
const RED = new THREE.Color(0xb8583c);

/** The ramp's rail: where across the road, how high, a post every so many metres. */
export const RAIL = { D: 4.02, Y: 1.0, STEP: 8, from: RAMP - 14, to: DOWN + 6 };

/** A small lamp: a glowing bead with a cap, its light on what stands round it. */
export function bead(p: Piece, at: V3, r = 0.085, col = LAMP, reach = 4.5, halo = 0.55): void {
  p.solid.lathe(at[0], at[1], at[2], [[r * 0.4, -r], [r, -r * 0.4], [r, r * 0.4], [r * 0.4, r]], 7, col, 1);
  p.solid.lathe(at[0], at[1] + r * 0.9, at[2], [[r * 1.25, 0], [r * 0.3, r * 0.8]], 7, BRASS);
  p.glow.dot(at[0], at[1], at[2], halo, col, 0.5, HALO);
  p.lamps.push({ x: at[0], y: at[1], z: at[2], c: col.clone().multiplyScalar(0.9), r: reach });
}

export const ramp: Part = function* (p) {
  if (p.s1 <= RAIL.from || p.s0 >= RAIL.to) return;
  const { solid, glow } = p, R = p.route;
  const q = (s: number, d: number, y: number) => p.at(s, d, y);
  const a = Math.max(p.s0, RAIL.from), b = Math.min(p.s1, RAIL.to);
  // The road's deck: a thin edge, and a keel under it that thins to nothing at each side.
  const L = -6.1, Rr = 3.75, S = 5;
  for (let s = a; s < b - 0.01; s += S) {
    const e = Math.min(b, s + S);
    const up = smoothstep(RAMP - 6, RAMP + 20, s) * smoothstep(DOWN + 2, DOWN - 30, s);
    if (up < 0.02) continue;
    const y0 = -0.03, y1 = -0.42, k = -1.5 * up;
    for (const [d0, d1] of [[Rr, 1], [L, -1]]) {
      solid.quad(q(s, d0, y0), q(e, d0, y0), q(e, d0, y1), q(s, d0, y1), WHITE);
      const m = d0 - d1 * 2.6;
      const f = d1 > 0 ? [q(s, d0, y1), q(e, d0, y1), q(e, m, k), q(s, m, k)] : [q(s, m, k), q(e, m, k), q(e, d0, y1), q(s, d0, y1)];
      solid.quad(f[0], f[1], f[2], f[3], IVORY);
    }
    solid.quad(q(s, Rr - 2.6, k), q(e, Rr - 2.6, k), q(e, L + 2.6, k), q(s, L + 2.6, k), IVORY);
    // The curb, over the road's edges.
    for (const [c0, c1] of [[2.72, Rr], [L, -5.15]]) {
      solid.quad(q(s, c0, 0.06), q(s, c1, 0.06), q(e, c1, 0.06), q(e, c0, 0.06), WHITE);
      solid.quad(q(s, c1, 0.06), q(s, c1, y0), q(e, c1, y0), q(e, c1, 0.06), WHITE);
    }
  }
  yield;
  // Rails, both sides; the child's has a lamp on every post.
  for (let s = Math.ceil(a / RAIL.STEP) * RAIL.STEP; s < b; s += RAIL.STEP) {
    for (const [d, side] of [[RAIL.D, 1], [-6.35, -1]]) {
      const f = q(s, d - 0.35 * side, -0.05), t = q(s, d, RAIL.Y - 0.03);
      solid.bar(f, t, 0.035, WHITE, 5, 0.028);
      if (side > 0) bead(p, [t[0], t[1] + 0.2, t[2]]);
      else if ((s / RAIL.STEP) % 2 === 0) {
        solid.lathe(t[0], t[1] + 0.12, t[2], [[0.03, -0.09], [0.08, 0], [0.03, 0.09]], 6, LAMP, 1);
        glow.dot(t[0], t[1] + 0.12, t[2], 0.5, LAMP, 0.45, HALO);
      }
    }
    // (A pool of its light on the curb.)
    const l = q(s, 3.2, 0.08);
    glow.pool(l[0], l[1], l[2], 0.55, 1.5, p.yaw(s) + Math.PI / 2, GOLD, 0.16);
  }
  for (let s = a; s < b - 0.01; s += 4) {
    const e = Math.min(b, s + 4);
    solid.bar(q(s, RAIL.D, RAIL.Y), q(e, RAIL.D, RAIL.Y), 0.032, RED, 5);
    solid.bar(q(s, -6.35, RAIL.Y), q(e, -6.35, RAIL.Y), 0.03, RED, 4);
    solid.bar(q(s, RAIL.D - 0.17, RAIL.Y * 0.5), q(e, RAIL.D - 0.17, RAIL.Y * 0.5), 0.014, WHITE, 4);
  }
  yield;
  // The stems, as long as there is anything to stand on: the mountain and the cloud, and later the moon.
  for (let s = Math.ceil(a / 40) * 40; s < b; s += 40) {
    const y = R.roadY(s);
    const foot = s < 420 ? -95 : s > 800 ? MOON - y - 1 : 0;
    if (!foot || s < RAMP + 6 || y + foot > y - 1.8) continue;
    for (const d of [-3.9, 1.4]) solid.bar(q(s, d * 1.7 + 0.6, foot), q(s, d, -1.1), 0.75, WHITE, 9, 0.34);
    for (let h = -9; h > Math.max(foot, -60); h -= 14) solid.bar(q(s, -3.9 * (1 - h * 0.006), h), q(s, 1.4 * (1 - h * 0.012), h), 0.2, IVORY, 6);
  }
  // (One long rib from stem to stem, an arch.)
  for (let s = Math.ceil((a - 40) / 40) * 40; s < b; s += 40) {
    if (s < RAMP + 6 || s >= 400) continue;
    const n = 8;
    let last: V3 | null = null;
    for (let i = 0; i <= n; i++) {
      const u = i / n, v = s + u * 40;
      const w = q(v, -1.2, -1.6 - 7 * (2 * u - 1) ** 2);
      if (last && v > a && v - 5 < b) solid.bar(last, w, 0.22, IVORY, 6);
      last = w;
    }
  }
};
