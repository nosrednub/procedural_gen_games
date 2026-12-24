// On the moon: the ground. First the mountain the road leaves from and the bank of cloud it goes up through; then
// the moon's own, one skin from the hills behind the road to those beyond whatever stands by the child's window.
// The sun is so low that the ground's own shadows are half its shape: each corner knows by how much the sunlight
// passes over it (or under), and the material draws the edge where that is nothing (trip-moon-mat.ts).
import * as THREE from 'three';
import { RNG, hash3, clamp, lerp, smoothstep } from '../../engine/rng';
import { rock, skin, wobble } from './trip-shape';
import type { V3 } from './trip-geo';
import { KIND } from './trip-moon-mat';
import type { Part, Piece } from './trip-moon-piece';
import { DECK, DOWN, MOON, SUN, type PlaceKind } from './trip-moon-plan';

const c = (h: number) => new THREE.Color(h);
/** The dust of each place, and what the ground is where it is steep. */
export const DUST: Record<PlaceKind, [THREE.Color, THREE.Color]> = {
  up: [c(0xc4bcb8), c(0x9a94a4)],
  plain: [c(0xc6beb8), c(0x9c96a6)],
  landing: [c(0xcfc0ac), c(0xa4968e)],
  town: [c(0xbfbcc6), c(0x9290a8)],
  canyon: [c(0xa9a2bc), c(0x8c80aa)],
  far: [c(0xa8aac8), c(0x8486b0)],
};
/** Across, from far left to far right: close together near the road. */
const D = [-270, -205, -160, -124, -96, -74, -57, -44, -34, -26.5, -20.5, -16, -12.6, -10, -8.2, -6.9, -6.1, -5.3, -1.4, 2.6, 3.6, 4.4, 4.9, 5.4, 6, 6.9, 8.2, 10.2, 12.6, 15.5, 19, 23, 27.5, 33, 39, 46, 54, 64, 76, 91, 110, 134, 164, 205, 270];
const N = D.length;
const EDGE_L = 17, MID = 18, EDGE_R = 19;
const STEP = 80 / 28;
const A = new THREE.Color();
const B = new THREE.Color();
const C = new THREE.Color();

interface Sheet {
  /** Metres between rows along the road, and where the columns are. */
  step: number;
  D: readonly number[];
  y(s: number, d: number, j: number): number;
  corner(s: number, d: number, x: number, y: number, z: number, nx: number, ny: number, nz: number, steep: number): void;
  hole?(j: number): boolean;
}
/** One sheet of ground over a piece, its corners' slopes worked out from their neighbours'. */
function* sheet(p: Piece, o: Sheet): Generator<void, void, void> {
  const { solid } = p, n = o.D.length;
  const rings = Math.round((p.s1 - p.s0) / o.step) + 3;
  const pos = new Float32Array(rings * n * 3);
  for (let i = 0; i < rings; i++) {
    const s = p.s0 + (i - 1) * o.step;
    for (let j = 0; j < n; j++) {
      const v = p.at(s, o.D[j], o.y(Math.max(0, s), o.D[j], j));
      pos.set(v, (i * n + j) * 3);
    }
    if (i % 6 === 5) yield;
  }
  const base = solid.count;
  const P = (i: number, j: number, k: number) => pos[(i * n + j) * 3 + k];
  for (let i = 1; i < rings - 1; i++) {
    const s = p.s0 + (i - 1) * o.step;
    for (let j = 0; j < n; j++) {
      const j0 = Math.max(0, j - 1), j1 = Math.min(n - 1, j + 1);
      const ax = P(i + 1, j, 0) - P(i - 1, j, 0), ay = P(i + 1, j, 1) - P(i - 1, j, 1), az = P(i + 1, j, 2) - P(i - 1, j, 2);
      const bx = P(i, j1, 0) - P(i, j0, 0), by = P(i, j1, 1) - P(i, j0, 1), bz = P(i, j1, 2) - P(i, j0, 2);
      const nx = -(ay * bz - az * by), ny = -(az * bx - ax * bz), nz = -(ax * by - ay * bx);
      o.corner(s, o.D[j], P(i, j, 0), P(i, j, 1), P(i, j, 2), nx, ny, nz, 1 - ny / (Math.hypot(nx, ny, nz) || 1));
    }
    if (i % 5 === 4) yield;
  }
  for (let i = 0; i + 1 < rings - 2; i++)
    for (let j = 0; j + 1 < n; j++) {
      if (o.hole?.(j)) continue;
      const v = base + i * n + j;
      solid.tri(v, v + n, v + n + 1);
      solid.tri(v, v + n + 1, v + 1);
    }
}

/** Steps toward the sun, for the shadows (m). */
const MARCH = [1.4, 2.8, 4.6, 7, 10, 13.5, 18, 24, 31, 40, 52, 66, 84];
export const ground: Part = function* (p) {
  if (p.s1 <= 600) return;
  const { plan, solid } = p, n = plan.noise;
  const tan = Math.tan(SUN.el), R = p.route;
  const Y = (s: number, d: number) => (s < DOWN ? MOON : R.roadY(s)) + plan.rel(Math.max(DOWN - 400, s), d);
  yield* sheet(p, {
    step: STEP,
    D,
    y: (s, d, j) => (s > DOWN && j === MID ? -0.14 : plan.over(s, d) + (j === EDGE_L || j === EDGE_R ? (s > DOWN ? 0.03 : 0) : 0.045) - (j === 0 || j === N - 1 ? 24 : 0)),
    hole: (j) => p.s0 >= DOWN && (j === EDGE_L || j === MID),
    corner(s, d, x, y, z, nx, ny, nz, steep) {
      // How far under the sunlight's lowest way in (m, less than 0: over it).
      const f = p.frame(s), ds = -(p.sx * f.fx + p.sz * f.fz), dd = -(p.sx * f.rx + p.sz * f.rz);
      let m = 9;
      const y0 = Y(s, d) + 0.03;
      for (const L of MARCH) m = Math.min(m, y0 + L * tan - Y(Math.max(0, s + ds * L), d + dd * L));
      const q = plan.mix(Math.max(0, s), 90);
      const wild = clamp(smoothstep(0.12, 0.3, steep) + smoothstep(0.52, 0.58, n(s / 27 + 80, d / 21)) * smoothstep(5, 9, Math.abs(d + 1)) * 0.6, 0, 1);
      A.copy(DUST[q.a.kind][0]).lerp(B.copy(DUST[q.b.kind][0]), q.k);
      B.copy(DUST[q.a.kind][1]).lerp(C.copy(DUST[q.b.kind][1]), q.k);
      A.lerp(B, wild).multiplyScalar(lerp(0.92, 1.05, n(s / 13 + 300, d / 11)));
      solid.vert(x, y, z, nx, ny, nz, A, 0, m || 1e-3, 0, 0, steep > 0.42 ? KIND.ROCK : KIND.DUST);
    },
  });
};

// ---- The mountain at dusk ----
const HD = [-270, -170, -110, -74, -50, -35, -26, -19, -14, -10.5, -8, -6.5, -5.4, -1.4, 2.7, 3.7, 4.6, 6, 8, 10.6, 14, 18.5, 24.5, 33, 45, 62, 86, 120, 180, 270];
const GRASS = c(0x9a8f62), STONE = c(0xa88a8a), MOSS = c(0x6f7a58), PINE = c(0x3f5a54), PINE2 = c(0x587258), BARK = c(0x5c4648);
export const mountain: Part = function* (p) {
  if (p.s0 >= 400) return;
  const { plan, solid } = p, n = plan.noise;
  yield* sheet(p, {
    step: 4,
    D: HD,
    y: (s, d, j) => (j === 13 && s < 166 ? -0.14 : plan.hill(s, d) + (j > 11 && j < 15 ? 0.02 : 0.05)),
    corner(s, d, x, y, z, nx, ny, nz, steep) {
      A.copy(n(s / 19, d / 15 + 40) > 0.5 ? GRASS : MOSS).lerp(STONE, smoothstep(0.1, 0.24, steep));
      solid.vert(x, y, z, nx, ny, nz, A, 0, 0, 0, 0, KIND.EARTH);
    },
  });
  // Mountain pines, in stands, and stones among them.
  const rng = p.rng(33);
  for (let i = 0; i < 90; i++) {
    const s = rng.range(p.s0, p.s1), right = rng.next() < 0.6, d = right ? 7.5 + 60 * rng.next() ** 1.6 : -10 - 60 * rng.next() ** 1.4;
    if (s > 232 || n(s / 22 + 3, d / 18 + 60) < 0.5) continue;
    const q = p.at(s, d, plan.hill(s, d) - 0.2), H = rng.range(2.4, 5.5) * (right && d < 14 ? 0.55 : 1);
    if (rng.next() < 0.2) {
      rock(solid, q, rng.range(0.4, 1.2), rng.range(0.4, 0.9), rng, STONE, STONE, KIND.EARTH);
      continue;
    }
    solid.bar(q, [q[0], q[1] + H * 0.4, q[2]], 0.05 * H, BARK, 5);
    for (let k = 0; k < 4; k++) solid.lathe(q[0], q[1] + H * (0.2 + k * 0.19), q[2], [[H * 0.24 * (1 - k * 0.2), 0], [H * 0.12 * (1 - k * 0.2), H * 0.14], [0.01, H * 0.29]], 7, k % 2 ? PINE2 : PINE);
  }
};

// ---- The cloud: a heap of it lying against the mountain's shoulder, the ramp going in underneath and out on top ----
const CLOUD_C = c(0xfaeae2), CLOUD_LOW = c(0xc0a0b8);
/** One rounded heap of cloud: a wide flat-bottomed dome of smaller ones. */
function heap(p: Piece, at: V3, r: number, h: number, rng: RNG): void {
  const n = Math.max(3, Math.round(4 + r / 5));
  for (let i = 0; i < n; i++) {
    const a = i === 0 ? 0 : rng.range(0, 6.283), k = i === 0 ? 0 : 0.45 + 0.5 * rng.next();
    const q = r * (i === 0 ? 0.72 : rng.range(0.3, 0.52)), H = h * (i === 0 ? 1 : rng.range(0.4, 0.8));
    const x = at[0] + Math.cos(a) * k * r, z = at[2] + Math.sin(a) * k * r;
    const w = wobble(rng, 0.13);
    skin(p.solid, 7, 14, (u, v) => {
      const e = u * Math.PI, b = v * Math.PI * 2, X = Math.sin(e) * Math.cos(b), Y = Math.cos(e), Z = Math.sin(e) * Math.sin(b), W = w(X, Y, Z);
      return [x + X * q * W, at[1] + (Y > 0 ? Y * H : Y * H * 0.22) * W, z + Z * q * W];
    }, (u) => A.copy(CLOUD_C).lerp(CLOUD_LOW, smoothstep(0.35, 0.62, u)), KIND.CLOUD, () => [1, 0]);
  }
}
export const cloud: Part = function* (p) {
  if (p.s1 <= 160 || p.s0 >= 640) return;
  const { plan } = p, n = plan.noise, rng = p.rng(31), R = p.route;
  const put = (s: number, d: number, y: number, r: number, h: number) => s >= p.s0 && s < p.s1 && heap(p, p.at(s, d, y - R.roadY(s)), r, h, rng);
  // The bank itself: heads crowding round the ramp where it goes through, lower and further apart outward.
  for (let i = 0; i < 9; i++)
    for (let j = -5; j <= 6; j++) {
      const q = new RNG(hash3(plan.seed, i * 37 + j, 41));
      const s = 300 + i * 27 + q.range(-10, 10) + (j % 2) * 13, d = j * 27 + q.range(-9, 9);
      const far = Math.hypot((s - 392) / 118, d / 135);
      if (far > 1.05 + (n(s / 30, d / 30) - 0.5) * 0.8) continue;
      const near = Math.abs(d + 1) < 24;
      const top = s < 372 && near ? 9 : near ? 4 : q.range(12, 24);
      put(s, d, DECK - (near ? 7 : 5), q.range(20, 31), top);
      if (rng.next() < 0.2) yield;
    }
  // A few by themselves, beside the ramp and below it.
  for (const [s, d, y, r, h] of [[196, 62, 14, 13, 6], [224, 118, 38, 22, 10], [250, 44, 22, 11, 5], [262, -58, 40, 17, 8], [176, 190, 30, 30, 13], [276, 88, 30, 19, 9], [560, 170, 40, 30, 14], [500, 230, 34, 34, 15]]) put(s, d, y, r, h);
};
