// On the moon: the town. Glass domes with gardens in them lie in a wide hollow below the road, joined by tubes with
// lit windows; a monorail runs along its edge and stops at the stations; and beyond the domes is the pad, where one
// small rocket sets off as the car goes by and another comes home. Nobody is to be seen: the windows are lit.
import * as THREE from 'three';
import { RNG, hash3, lerp, smoothstep, clamp } from '../../engine/rng';
import type { DecorCtx } from './decor';
import type { CarView } from './land';
import { Glow, HALO, Solid, type V3 } from './trip-geo';
import { KIND, moonMats } from './trip-moon-mat';
import { DOWN, SHADOW, type MoonPlan, type Place } from './trip-moon-plan';
import type { Part, Piece } from './trip-moon-piece';
import { BRASS, GOLD, IVORY, LAMP, WHITE, bead } from './trip-moon-way';
import { SPRING, flatShadow } from './trip-moon-plain';
import { skin, TAU } from './trip-shape';
import type { Dust } from './trip-moon-life';

const c = (h: number) => new THREE.Color(h);
const PANE = new THREE.Color(1, 0.7, 0.36), GLASS = c(0x9fd8f0), LAWN = c(0x5fae5c), LAWN2 = c(0x86c26a), POND = c(0x4ab4d8), PATH = c(0xe8d4a8), TRUNK = c(0x8a6248);
const CROWN = [c(0x4f9e58), c(0x7cbc58), c(0xf09ab0), c(0xf2b45c), c(0x58b090), c(0xe07c6c)];
const ROSE = c(0xd2604f), TEAL = c(0x3f8f94), SLATE = c(0x6a6880), STEEL = c(0xa9a6b8);

/** The rail along the road's edge: where across, how high; a lamp every so many metres. */
export const RAIL = { D: 4.2, Y: 0.98, STEP: 12 };
/** The monorail: how far from the road, how high over it, and where its stations are (0..1 of the place). */
export const MONO = { D: 25, Y: -1.4, STOPS: [0.13, 0.47, 0.74] };
/** The two pads. */
export const padsOf = (pl: Place) => {
  const at = (u: number, d: number) => ({ s: lerp(pl.s0, pl.s1, u), d });
  return [at(0.53, 74), at(0.715, 92)] as const;
};
interface Dome {
  s: number;
  d: number;
  r: number;
  seed: number;
}
const cache = new Map<number, Dome[]>();
/** Where the domes of a town stand, and how big. */
export function domesOf(plan: MoonPlan, pl: Place): Dome[] {
  let D = cache.get(pl.seed);
  if (D) return D;
  D = [];
  const r = new RNG(hash3(pl.seed, 61, 1)), len = pl.s1 - pl.s0, pads = padsOf(pl);
  // (A few set by hand, so there is always a great one where it is best seen; the rest find room.)
  const want: [number, number, number][] = [[0.2, 60, 27], [0.31, 46, 13], [0.42, 65, 31], [0.62, 53, 19], [0.81, 62, 29]];
  for (const [u, d, R] of want) D.push({ s: pl.s0 + len * u + r.range(-8, 8), d, r: R * r.range(0.92, 1.08), seed: hash3(pl.seed, D.length, 62) });
  for (let i = 0; i < 160 && D.length < 24; i++) {
    const s = pl.s0 + len * r.range(0.08, 0.95), d = i < 40 ? r.range(37, 60) : r.range(44, 172), R = i < 40 ? r.range(5, 8.5) : r.range(6, 14);
    if (D.some((q) => Math.hypot(q.s - s, q.d - d) < q.r + R + 6) || pads.some((q) => Math.hypot(q.s - s, q.d - d) < R + 24)) continue;
    D.push({ s, d, r: R, seed: hash3(pl.seed, D.length, 62) });
  }
  cache.set(pl.seed, D);
  if (cache.size > 12) cache.delete(cache.keys().next().value!);
  void plan;
  return D;
}

function dome(p: Piece, q: Dome): void {
  const { solid, glass, glow } = p, b = p.on(q.s, q.d), R = q.r, r = new RNG(q.seed);
  const y = b[1] + 0.9, big = R > 12;
  const at = (a: number, k: number, h: number): V3 => [b[0] + Math.cos(a) * R * k, y + h, b[2] + Math.sin(a) * R * k];
  // The ring it stands on: white, with a row of lit windows.
  const n = Math.max(14, Math.round(R * 1.5)), H = 1.5 + R * 0.045;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU, e = ((i + 1) / n) * TAU, o = (u: number, h: number, k = 1.03): V3 => at(lerp(a, e, u), k, h);
    solid.quad(o(1, -3), o(0, -3), o(0, H), o(1, H), i % 6 === 0 ? ROSE : WHITE);
    solid.quad(o(1, H), o(0, H), o(0, H, 0.97), o(1, H, 0.97), IVORY, 0, true);
    if (i % 6) solid.quad(o(0.8, H * 0.32, 1.036), o(0.2, H * 0.32, 1.036), o(0.2, H * 0.74, 1.036), o(0.8, H * 0.74, 1.036), PANE, 0.92, true);
  }
  // The glass, its ribs, a lantern on top.
  const nv = Math.max(16, Math.round(R)), g0 = glass.count;
  skin(glass, 8, nv, (u, v) => {
    const e = (1 - u) * Math.PI * 0.5;
    return [b[0] + Math.cos(v * TAU) * Math.cos(e) * R, y + H + Math.sin(e) * R * 0.82, b[2] + Math.sin(v * TAU) * Math.cos(e) * R];
  }, () => GLASS, 0, () => [0, 0], true, 1);
  void g0;
  const ribs = big ? 10 : 6;
  for (let i = 0; i < ribs; i++) {
    const a = (i / ribs) * TAU;
    let last: V3 | null = null;
    for (let k = 0; k <= 7; k++) {
      const e = (k / 7) * Math.PI * 0.5, w = at(a, Math.cos(e) * 1.004, H + Math.sin(e) * R * 0.823);
      if (last) solid.bar(last, w, 0.05 + R * 0.004, WHITE, 4);
      last = w;
    }
  }
  if (big) for (let i = 0; i < n; i++) {
    const e = 0.62, w = (k: number) => at((k / n) * TAU, Math.cos(e) * 1.004, H + Math.sin(e) * R * 0.823);
    solid.bar(w(i), w(i + 1), 0.11, WHITE, 4);
  }
  const t = at(0, 0, H + R * 0.82);
  solid.lathe(t[0], t[1], t[2], [[0.5 + R * 0.03, -0.1], [0.4 + R * 0.02, 0.5], [0.1, 0.9]], 8, BRASS);
  solid.lathe(t[0], t[1] + 1.05, t[2], [[0.05, -0.2], [0.24, 0], [0.05, 0.2]], 7, LAMP, 1);
  glow.dot(t[0], t[1] + 1, t[2], 2.6, LAMP, 0.45);
  // The garden: lawn, a pond, a path round, trees in blossom, a house or two. (Lit from inside: it is day in there.)
  // It lies on a mound, so all of it is seen from the road.
  const f0 = H * 0.6, top = R * 0.26;
  const rise = (k: number) => top * (1 - smoothstep(0.12, 0.92, k));
  const D = (a: number, k: number, h = 0): V3 => at(a, k, f0 + rise(k) + h);
  const m0 = 7, bands = [LAWN2, LAWN2, LAWN, PATH, LAWN, LAWN2, LAWN];
  for (let i = 0; i < m0; i++) for (let j = 0; j < n; j++) {
    const a = (j / n) * TAU, e = ((j + 1) / n) * TAU, k0 = (i / m0) * 0.985, k1 = ((i + 1) / m0) * 0.985;
    // (At the middle the four corners are three.)
    if (i) solid.quad(D(e, k0), D(a, k0), D(a, k1), D(e, k1), bands[i], 0.34, true);
    else solid.quad(D(a, 0), D(a, k1), D(e, k1), D(e, k1), bands[0], 0.34, true);
  }
  if (R > 8) {
    // A pond on the near side, and a stream down to it.
    const pa = p.yaw(q.s) - Math.PI / 2 + r.range(-0.7, 0.7), pw: V3[] = [];
    for (let i = 0; i < 14; i++) {
      const g = (i / 14) * TAU;
      pw.push(D(pa + (Math.cos(g) * 0.2) / 0.62, 0.62 + Math.sin(g) * 0.13, 0.25));
    }
    const c0 = D(pa, 0.62, 0.3);
    for (let i = 0; i < 14; i++) solid.quad(c0, pw[i], pw[(i + 1) % 14], pw[(i + 1) % 14], POND, 0.7, true);
    for (let i = 0; i < 4; i++) solid.quad(D(pa - 0.05, 0.16 + i * 0.09, 0.2), D(pa + 0.05, 0.16 + i * 0.09, 0.2), D(pa + 0.05, 0.26 + i * 0.09, 0.2), D(pa - 0.05, 0.26 + i * 0.09, 0.2), POND, 0.75, true);
  }
  const tree = (a: number, k: number, h: number) => {
    const o = D(a, k), col = CROWN[Math.floor(r.next() * CROWN.length)], w = h * r.range(0.28, 0.4);
    solid.bar(o, [o[0], o[1] + h * 0.5, o[2]], 0.05 * h, TRUNK, 5, 0.03 * h);
    solid.lathe(o[0], o[1] + h * 0.38, o[2], [[w * 0.35, 0], [w, h * 0.2], [w * 0.85, h * 0.42], [w * 0.1, h * 0.62]], 8, col, 0.34);
  };
  const roof = (k: number) => H + R * 0.82 * Math.sqrt(1 - k * k) - f0 - rise(k) - 0.8;
  const trees = Math.round(big ? 14 + R * 0.6 : 4 + R * 0.5);
  for (let i = 0; i < trees; i++) {
    const k = r.next() < 0.6 ? r.range(0.7, 0.9) : r.range(0.08, 0.5);
    tree(r.range(0, TAU), k, Math.max(0.8, Math.min(roof(k) * 0.85, r.range(0.14, 0.32) * R * (big ? 1 : 1.3))));
  }
  if (big) for (let i = 0; i < 4 + R / 8; i++) {
    const k = i === 0 ? 0 : r.range(0.2, 0.62), a = r.range(0, TAU), o = D(a, k, -0.4), h = Math.min(roof(k) * 0.6, r.range(0.12, 0.2) * R + (i === 0 ? 3 : 0)), w = r.range(0.1, 0.14) * R + 0.6, yaw = r.range(0, 3), col = [WHITE, ROSE, TEAL, BRASS][i % 4];
    solid.box(o[0], o[1], o[2], w, h, w * 0.9, yaw, col, IVORY);
    for (const y0 of h > 4 ? [0.22, 0.58] : [0.35]) {
      solid.box(o[0], o[1] + h * y0, o[2], w * 1.02, Math.min(1.1, h * 0.22), w * 0.4, yaw, PANE, PANE, 1, 0.9);
      solid.box(o[0], o[1] + h * y0, o[2], w * 0.4, Math.min(1.1, h * 0.22), w * 0.92, yaw, PANE, PANE, 1, 0.9);
    }
    solid.lathe(o[0], o[1] + h, o[2], [[w * 0.62, 0], [w * 0.4, w * 0.3], [0.05, w * 0.42]], 9, [ROSE, TEAL, BRASS, ROSE][i % 4], 0.12);
  }
  const m: V3 = [b[0], y + H + R * 0.42, b[2]];
  p.lamps.push({ x: m[0], y: m[1], z: m[2], c: new THREE.Color(1, 0.86, 0.6).multiplyScalar(1.1), r: R * 1.5 });
  // (Kept within the glass: past it, on a black sky, a wide halo is rings.)
  glow.dot(m[0], y + H + R * 0.3, m[2], R * 0.62, new THREE.Color(1, 0.8, 0.5), 0.14, HALO);
  p.cast(q.s, q.d, H + R * 0.7, (u) => R * Math.sqrt(Math.max(0, 1 - u * u)), 0, 10);
}
/** A half-round passage from one dome to the next, a line of windows along it. */
function tubeWay(p: Piece, a: Dome, b: Dome): void {
  const { solid } = p, L = Math.hypot(b.s - a.s, b.d - a.d), n = Math.max(2, Math.round((L - a.r - b.r) / 4));
  const pt = (k: number): V3 => {
    const u = (a.r * 0.98 + (L - (a.r + b.r) * 0.98) * (k / n)) / L, A = p.on(a.s, a.d), B = p.on(b.s, b.d);
    const s = lerp(a.s, b.s, u), d = lerp(a.d, b.d, u), g = p.on(s, d);
    return [lerp(A[0], B[0], u), Math.max(g[1] - 0.4, lerp(A[1], B[1], u) - 0.3), lerp(A[2], B[2], u)];
  };
  for (let i = 0; i < n; i++) {
    const A = pt(i), B = pt(i + 1), l = Math.hypot(B[0] - A[0], B[2] - A[2]) || 1, nx = -(B[2] - A[2]) / l, nz = (B[0] - A[0]) / l;
    const P = (q: V3, e: number, k = 1): V3 => [q[0] + nx * Math.cos(e) * 1.5 * k, q[1] + Math.sin(e) * 1.9 * k, q[2] + nz * Math.cos(e) * 1.5 * k];
    for (let k = 0; k < 6; k++) {
      const e = (k / 6) * Math.PI, f = ((k + 1) / 6) * Math.PI;
      solid.quad(P(A, e), P(B, e), P(B, f), P(A, f), k === 2 || k === 3 ? IVORY : WHITE);
    }
    for (const e of [0.42, Math.PI - 0.42]) {
      const mx = (q: number): V3 => [lerp(A[0], B[0], q), lerp(A[1], B[1], q), lerp(A[2], B[2], q)];
      solid.quad(P(mx(0.2), e - 0.16, 1.03), P(mx(0.8), e - 0.16, 1.03), P(mx(0.8), e + 0.2, 1.03), P(mx(0.2), e + 0.2, 1.03), PANE, 0.95, true);
    }
  }
}

/** Long low hothouses in rows on the slope under the road: glass over beds of green, and lamps along the lane between. */
function hothouses(p: Piece): void {
  const { solid, glass, glow, plan } = p, r = p.rng(73);
  for (let s = p.s0 + 9; s < p.s1; s += 26) {
    if (plan.along(s) !== 'rail' || plan.along(s + 18) !== 'rail') continue;
    const d = 15.5 + r.range(-1, 1), L = r.range(13, 18), R = 2.6, y = plan.rel(s + L / 2, d) + 0.7;
    const q = (x: number, a: number, k = 1): V3 => p.at(s + x, d + Math.cos(a) * R * k, y + Math.sin(a) * R * 0.95 * k);
    const base = (x0: number, x1: number, z0: number, z1: number, h: number, col: THREE.Color, em: number) => solid.quad(p.at(s + x0, d + z1, y + h), p.at(s + x1, d + z1, y + h), p.at(s + x1, d + z0, y + h), p.at(s + x0, d + z0, y + h), col, em);
    for (const z of [-R, R]) solid.quad(p.at(s, d + z, y - 3), p.at(s + L, d + z, y - 3), p.at(s + L, d + z, y), p.at(s, d + z, y), WHITE);
    for (const x of [0, L]) solid.quad(p.at(s + x, d - R, y - 3), p.at(s + x, d + R, y - 3), p.at(s + x, d + R, y), p.at(s + x, d - R, y), IVORY);
    base(0, L, -R, R, -0.05, TRUNK, 0.2);
    for (let k = 0; k < 3; k++) base(0.6, L - 0.6, -2.1 + k * 1.5, -1 + k * 1.5, 0.12, [LAWN2, LAWN, LAWN2][k], 0.4);
    for (let i = 0; i < L * 1.5; i++) {
      const g = p.at(s + 1 + (i / (L * 1.5)) * (L - 2), d - 1.55 + (i % 3) * 1.5, y + 0.1), h = r.range(0.5, 1.15);
      solid.lathe(g[0], g[1], g[2], [[0.12, 0], [0.42, h * 0.4], [0.3, h * 0.8], [0.03, h]], 6, CROWN[(i + Math.floor(s)) % CROWN.length], 0.4);
    }
    skin(glass, Math.round(L / 3), 10, (u, v) => q(u * L, v * Math.PI), () => GLASS, 0, () => [0, 0], false, 0.8);
    for (let x = 0; x <= L + 0.1; x += L / 5) for (let i = 0; i < 8; i++) solid.bar(q(x, (i / 8) * Math.PI), q(x, ((i + 1) / 8) * Math.PI), 0.06, WHITE, 4);
    const m = p.at(s + L / 2, d, y + 1.4);
    p.lamps.push({ x: m[0], y: m[1], z: m[2], c: new THREE.Color(1, 0.8, 0.5), r: 9 });
    glow.dot(m[0], m[1], m[2], 5, LAMP, 0.16);
    p.cast(s + L / 2, d, R + 0.6, () => L / 2, 0, 3);
    // A lamp on the lane beside it.
    const b = p.on(s + L + 3.5, d - 1);
    solid.bar(b, [b[0], b[1] + 2.6, b[2]], 0.07, SLATE, 5);
    solid.lathe(b[0], b[1] + 2.8, b[2], [[0.08, -0.22], [0.24, 0], [0.08, 0.22]], 7, LAMP, 1);
    glow.dot(b[0], b[1] + 2.8, b[2], 1.7, LAMP, 0.5);
    glow.pool(b[0], b[1] + 0.12, b[2], 3, 3, 0, GOLD, 0.35);
  }
}

/** Along the terrace, just over the rail: a seedling here and there under a bell of glass, with a lamp of its own. */
function bells(p: Piece): void {
  const { solid, glass, glow, plan } = p, r = p.rng(74);
  for (let s = Math.ceil(p.s0 / 4.6) * 4.6; s < p.s1; s += 4.6) {
    if (plan.along(s - 2) !== 'rail' || plan.along(s + 2) !== 'rail' || r.next() < 0.12) continue;
    const v = s + r.range(-0.7, 0.7), d = r.range(5.4, 7.2), g = p.on(v, d), R = r.range(0.42, 0.72), H = r.range(0.22, 0.55);
    solid.lathe(g[0], g[1] - 0.3, g[2], [[R * 1.12, 0], [R * 1.12, 0.3 + H], [R * 1.2, 0.3 + H], [R * 1.2, 0.38 + H], [0.02, 0.38 + H]], 12, (t) => (t > 0.4 && t < 0.9 ? [ROSE, TEAL, BRASS][Math.floor(s) % 3] : WHITE));
    const y = g[1] + H + 0.08;
    solid.lathe(g[0], y, g[2], [[R * 0.95, 0], [R * 0.7, 0.07], [0.02, 0.1]], 10, TRUNK, 0.2);
    skin(glass, 6, 14, (u, k) => {
      const e = u * Math.PI * 0.5;
      return [g[0] + Math.cos(k * TAU) * Math.sin(e) * R, y + Math.cos(e) * R * 1.7, g[2] + Math.sin(k * TAU) * Math.sin(e) * R];
    }, () => GLASS, 0, () => [0, 0], true, 0.9);
    // What grows in it: a small tree, a clump of reeds, or a flower with a face as big as a plate.
    const kind = Math.floor(r.next() * 3), col = CROWN[Math.floor(r.next() * CROWN.length)], h = R * 1.35;
    if (kind === 0) {
      solid.bar([g[0], y, g[2]], [g[0], y + h * 0.5, g[2]], 0.035, TRUNK, 5);
      solid.lathe(g[0], y + h * 0.35, g[2], [[0.06, 0], [R * 0.6, h * 0.22], [R * 0.5, h * 0.45], [0.03, h * 0.62]], 8, col, 0.35);
    } else if (kind === 1) {
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * TAU, k = R * 0.55;
        solid.bar([g[0] + Math.cos(a) * 0.1, y, g[2] + Math.sin(a) * 0.1], [g[0] + Math.cos(a) * k, y + h * (0.55 + 0.35 * ((i * 4) % 3) / 2), g[2] + Math.sin(a) * k], 0.035, i % 2 ? LAWN : LAWN2, 4, 0.006, 0.35);
      }
    } else {
      solid.bar([g[0], y, g[2]], [g[0], y + h * 0.7, g[2]], 0.025, LAWN, 5);
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * TAU, c0: V3 = [g[0], y + h * 0.72, g[2]], q = (e: number, k: number): V3 => [g[0] + Math.cos(a + e) * R * k, y + h * (0.72 + k * 0.3), g[2] + Math.sin(a + e) * R * k];
        solid.quad(c0, q(-0.32, 0.4), q(0, 0.72), q(0.32, 0.4), col, 0.45, true);
      }
      solid.lathe(g[0], y + h * 0.72, g[2], [[0.09, 0], [0.09, 0.05], [0.01, 0.09]], 7, BRASS, 0.5);
    }
    glow.dot(g[0], y + h * 0.5, g[2], R * 1.7, LAMP, 0.2);
    p.lamps.push({ x: g[0], y: y + h * 0.6, z: g[2], c: new THREE.Color(1, 0.8, 0.5).multiplyScalar(0.8), r: 2.6 });
    p.cast(v, d, H + R * 1.6, (t) => R * (t < 0.4 ? 1.15 : Math.sqrt(Math.max(0, 1 - t * t * 0.95))), 0, 7);
  }
}

function rail(p: Piece): void {
  const { plan, solid, glow } = p, S = 4;
  for (let s = Math.ceil(p.s0 / S) * S; s < p.s1; s += S) {
    if (plan.along(s) !== 'rail') continue;
    const D = RAIL.D, q = (v: number, d: number, y: number) => p.at(v, d, y);
    const post = q(s, D, -0.1);
    solid.bar(post, q(s, D, RAIL.Y - 0.04), 0.05, WHITE, 6, 0.04);
    if (plan.along(s + S) === 'rail') {
      solid.bar(q(s, D, RAIL.Y), q(s + S, D, RAIL.Y), 0.045, TEAL, 7);
      solid.bar(q(s, D, RAIL.Y * 0.55), q(s + S, D, RAIL.Y * 0.55), 0.02, WHITE, 4);
    }
    p.cast(s, D, RAIL.Y, () => 0.05, 0, 2);
    if (Math.round(s) % RAIL.STEP === 0) {
      bead(p, q(s, D, RAIL.Y + 0.22), 0.1, LAMP, 5, 0.6);
      const l = q(s, 3.2, 0.07);
      glow.pool(l[0], l[1], l[2], 1.2, 1.2, 0, GOLD, 0.18);
    }
  }
}
function mono(p: Piece, pl: Place): void {
  const { solid, glow } = p, S = 5, a = pl.s0 + 26, b = pl.s1 - 26;
  const y = (s: number) => monoY(p.plan, s);
  for (let s = Math.max(Math.ceil(p.s0 / S) * S, a); s < Math.min(p.s1, b); s += S) {
    const A = p.at(s, MONO.D, y(s)), B = p.at(s + S, MONO.D, y(s + S)), f = p.frame(s);
    const q = (v: V3, w: number, h: number): V3 => [v[0] + f.rx * w, v[1] + h, v[2] + f.rz * w];
    solid.quad(q(A, -0.45, 0), q(B, -0.45, 0), q(B, -0.45, -0.8), q(A, -0.45, -0.8), WHITE);
    solid.quad(q(A, 0.45, -0.8), q(B, 0.45, -0.8), q(B, 0.45, 0), q(A, 0.45, 0), WHITE);
    solid.quad(q(A, 0.45, 0), q(B, 0.45, 0), q(B, -0.45, 0), q(A, -0.45, 0), ROSE);
    solid.quad(q(A, -0.45, -0.8), q(B, -0.45, -0.8), q(B, 0.45, -0.8), q(A, 0.45, -0.8), IVORY);
    if (Math.round(s) % 20 === 0) {
      const g = p.on(s, MONO.D, -0.5);
      solid.bar(g, q(A, 0, -0.8), 0.5, IVORY, 8, 0.32);
      p.cast(s, MONO.D, A[1] - g[1] - 0.5, () => 0.4, 0, 3);
    }
  }
  // The beam's own long shadow, one line down the slope.
  for (const [i, u] of MONO.STOPS.entries()) {
    const s = lerp(pl.s0, pl.s1, u);
    if (s < p.s0 || s >= p.s1) continue;
    // A station: a platform on legs, a curved roof, a warm light along it, a tube down to the town.
    const yaw = p.yaw(s), f = p.frame(s), o = p.at(s, MONO.D + 3.2, y(s) - 0.35);
    const q = (x: number, h: number, z: number): V3 => [o[0] + f.fx * x + f.rx * z, o[1] + h, o[2] + f.fz * x + f.rz * z];
    solid.box(...q(0, -0.4, 0), 24, 0.45, 4.4, yaw, IVORY, WHITE);
    for (const x of [-9, 0, 9]) {
      const g = p.on(s + x, MONO.D + 3.6, -0.5);
      solid.bar(g, q(x, -0.4, 0.4), 0.45, WHITE, 8, 0.4);
      solid.bar(q(x, 0, 1.9), q(x, 3.4, 1.9), 0.1, WHITE, 5);
      glow.dot(...q(x, 3, 0.4), 1.6, LAMP, 0.4);
    }
    const n = 7, R = (k: number): [number, number] => [3.5 + 0.9 * Math.sin((k / n) * Math.PI), 2.6 - 5.2 * (k / n)];
    for (let k = 0; k < n; k++) for (let j = 0; j < 4; j++) {
      const [h0, z0] = R(k), [h1, z1] = R(k + 1), x = -12 + j * 6;
      solid.quad(q(x, h0, z0), q(x + 6, h0, z0), q(x + 6, h1, z1), q(x, h1, z1), i % 2 ? TEAL : ROSE);
    }
    solid.box(...q(0, 3.2, 0.4), 21, 0.12, 0.3, yaw, PANE, PANE, 1, 1);
    solid.box(...q(3, 0, 1.5), 8, 1.9, 0.5, yaw, WHITE, IVORY);
    solid.box(...q(3, 0.7, 1.22), 7, 0.8, 0.1, yaw, PANE, PANE, 1, 0.9);
    for (const x of [-8, -4.5]) solid.box(...q(x, 0, 0.9), 2, 0.45, 0.55, yaw, BRASS);
    p.lamps.push({ x: o[0], y: o[1] + 3, z: o[2], c: GOLD.clone().multiplyScalar(1.1), r: 15 });
    p.cast(s, MONO.D + 3, o[1] - p.on(s, MONO.D + 3)[1] + 3.5, () => 11, 0, 8);
  }
}
const monoY = (plan: MoonPlan, s: number) => {
  void plan, s;
  return MONO.Y;
};
function pad(p: Piece, s: number, d: number, i: number): void {
  const { solid, glow } = p, b = p.on(s, d), n = 24;
  solid.lathe(b[0], b[1] - 2, b[2], [[13, 0], [12.6, 3], [12.2, 3]], n, WHITE);
  const k0 = solid.vert(b[0], b[1] + 1.02, b[2], 0, 1, 0, STEEL);
  for (let k = 0; k <= n; k++) solid.vert(b[0] + Math.cos((k / n) * TAU) * 12.3, b[1] + 1.02, b[2] + Math.sin((k / n) * TAU) * 12.3, 0, 1, 0, STEEL);
  for (let k = 1; k <= n; k++) solid.tri(k0, k0 + k, k0 + k + 1);
  for (let k = 0; k < n; k++) {
    const a = (k / n) * TAU, e = ((k + 0.62) / n) * TAU, q = (A: number, R: number): V3 => [b[0] + Math.cos(A) * R, b[1] + 1.06, b[2] + Math.sin(A) * R];
    solid.quad(q(a, 8.6), q(e, 8.6), q(e, 9.6), q(a, 9.6), i ? TEAL : ROSE, 0, true);
    if (k % 3 === 0) {
      const l = q(a, 12), col = i ? SPRING : LAMP;
      solid.lathe(l[0], l[1] + 0.15, l[2], [[0.08, -0.15], [0.2, 0], [0.08, 0.18]], 6, col, 1);
      glow.dot(l[0], l[1] + 0.2, l[2], 1.2, col, 0.55, HALO, k / n, 0.9, 0, 0.6);
    }
  }
  // The tower beside it: a lattice with arms, a red lamp on top.
  const yaw = p.yaw(s), T: V3 = [b[0] + Math.cos(yaw) * 15.5, b[1], b[2] + Math.sin(yaw) * 15.5];
  const H = 24;
  for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) solid.bar([T[0] + x * 1.2, T[1] - 1, T[2] + z * 1.2], [T[0] + x * 0.8, T[1] + H, T[2] + z * 0.8], 0.13, ROSE, 5);
  for (let h = 0; h < H; h += 3) {
    const w = lerp(1.2, 0.8, h / H), e = lerp(1.2, 0.8, (h + 3) / H);
    for (const z of [-1, 1]) {
      solid.bar([T[0] - w, T[1] + h, T[2] + z * w], [T[0] + e, T[1] + h + 3, T[2] + z * e], 0.07, WHITE, 4);
      solid.bar([T[0] + z * w, T[1] + h, T[2] - w], [T[0] + z * e, T[1] + h + 3, T[2] + e], 0.07, WHITE, 4);
    }
  }
  for (const h of [8, 16]) solid.bar([T[0], T[1] + h, T[2]], [T[0] - Math.cos(yaw) * 9.5, T[1] + h, T[2] - Math.sin(yaw) * 9.5], 0.22, IVORY, 5);
  solid.lathe(T[0], T[1] + H + 0.4, T[2], [[0.1, -0.4], [0.35, 0], [0.1, 0.4]], 7, new THREE.Color(1, 0.35, 0.28), 1);
  glow.dot(T[0], T[1] + H + 0.4, T[2], 3, new THREE.Color(1, 0.35, 0.28), 0.7, HALO, i * 0.5, 1.2, 0, 0.9);
  p.cast(s + 15.5, d, H, () => 0.9, 0, 8);
}

export const town: Part = function* (p) {
  for (const pl of p.plan.places) {
    if (pl.kind !== 'town' || pl.s1 < p.s0 || pl.s0 > p.s1) continue;
    rail(p);
    mono(p, pl);
    yield;
    const D = domesOf(p.plan, pl);
    for (const [i, q] of D.entries()) {
      if (q.s < p.s0 || q.s >= p.s1) continue;
      dome(p, q);
      yield;
      // A passage to the nearest dome before it on the list.
      let best = -1, far = 62;
      for (let k = 0; k < i; k++) {
        const g = Math.hypot(D[k].s - q.s, D[k].d - q.d) - D[k].r - q.r;
        if (g < far) (far = g), (best = k);
      }
      if (best >= 0) tubeWay(p, q, D[best]);
      yield;
    }
    for (const [i, q] of padsOf(pl).entries()) if (q.s >= p.s0 && q.s < p.s1) pad(p, q.s, q.d, i);
    hothouses(p);
    bells(p);
    yield;
    // Huts and lamps along the lanes between.
    const r = p.rng(71);
    for (let i = 0; i < 16; i++) {
      const s = r.range(p.s0, p.s1), d = i < 3 ? -r.range(15, 34) : r.range(36, 180);
      if (s < DOWN + 60 || p.plan.part(s).kind !== 'town' || D.some((q) => Math.hypot(q.s - s, q.d - d) < q.r + 4) || padsOf(pl).some((q) => Math.hypot(q.s - s, q.d - d) < 20)) continue;
      const b = p.on(s, d);
      if (i % 3 === 0) {
        const w = r.range(3, 5), h = r.range(2.2, 3.6), yaw = r.range(0, 3);
        p.solid.box(b[0], b[1] - 0.4, b[2], w, h, w * 0.8, yaw, WHITE, [ROSE, TEAL, SLATE][i % 9 / 3]);
        p.solid.box(b[0], b[1] + h * 0.3, b[2], w * 1.01, h * 0.25, w * 0.5, yaw, PANE, PANE, 1, 0.9);
        p.solid.box(b[0], b[1] + h * 0.3, b[2], w * 0.6, h * 0.25, w * 0.81, yaw, PANE, PANE, 1, 0.9);
        p.cast(s, d, h, () => w * 0.5, 0, 3);
      } else {
        p.solid.bar(b, [b[0], b[1] + 3, b[2]], 0.08, SLATE, 5);
        p.solid.lathe(b[0], b[1] + 3.2, b[2], [[0.08, -0.25], [0.26, 0], [0.08, 0.25]], 7, LAMP, 1);
        p.glow.dot(b[0], b[1] + 3.2, b[2], 1.9, LAMP, 0.5);
        p.glow.pool(b[0], b[1] + 0.12, b[2], 3.4, 3.4, 0, GOLD, 0.35);
        p.cast(s, d, 3.3, () => 0.09, 0, 3);
      }
    }
  }
};

// ---- What goes about in it: the monorail and the two rockets ----
/** One car of the monorail, nine metres long, nose along +x. */
function carriage(g: Solid, w: Glow, end: number): void {
  const n = 12, sec = (x: number, k: number): V3[] => Array.from({ length: n }, (_, i) => {
    const a = (i / n) * TAU + TAU / 24;
    return [x, 1.15 + Math.sin(a) * 1.25 * k, Math.cos(a) * 1.2 * k] as V3;
  });
  const X = end > 0 ? [-4.2, 2.6, 3.9, 4.6] : end < 0 ? [-4.6, -3.9, -2.6, 4.2] : [-4.2, 4.2], K = end > 0 ? [1, 1, 0.72, 0.2] : end < 0 ? [0.2, 0.72, 1, 1] : [1, 1];
  for (let k = 0; k + 1 < X.length; k++) {
    const A = sec(X[k], K[k]), B = sec(X[k + 1], K[k + 1]);
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, side = i === 0 || i === 11 || i === 5 || i === 6, pane = side && Math.abs(X[k + 1] - X[k]) > 4;
      g.quad(A[i], B[i], B[j], A[j], pane ? WHITE : i > 0 && i < 5 ? ROSE : IVORY);
    }
  }
  for (const z of [-1, 1]) for (let i = 0; i < 5; i++) {
    const x = -3.4 + i * 1.5 + (end < 0 ? 0.8 : end > 0 ? -0.4 : 0.3);
    g.quad([x, 0.95, z * 1.22], [x + 1.05, 0.95, z * 1.22], [x + 1.05, 1.62, z * 1.17], [x, 1.62, z * 1.17], PANE, 0.95);
  }
  g.box(0, -0.35, 0, 7, 0.4, 1.3, 0, SLATE);
  w.dot(0, 1.3, -1.3, 3.2, LAMP, 0.2);
  if (end) w.dot(end * 4.7, 0.9, 0, 1.2, end > 0 ? new THREE.Color(1, 0.95, 0.8) : new THREE.Color(1, 0.3, 0.25), 0.8);
}
/** A small rocket twenty metres tall, standing on its three fins at 0. */
function rocket(g: Solid, w: Glow, trim: THREE.Color): void {
  const R: [number, number][] = [[1.3, 2.2], [2.1, 4.5], [2.55, 8.5], [2.3, 12.5], [1.5, 16], [0.6, 18.4], [0.05, 19.6]];
  g.lathe(0, 0, 0, R, 14, (t) => (t < 0.18 || t > 0.62 ? trim : WHITE));
  g.lathe(0, 0, 0, [[0.9, 1.3], [1.25, 2.3]], 12, SLATE);
  g.bar([0, 19.4, 0], [0, 21.4, 0], 0.07, BRASS, 5, 0.03);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * TAU + 0.5, X = Math.cos(a), Z = Math.sin(a), P = (r: number, h: number, e = 0): V3 => [X * r - Z * e, h, Z * r + X * e];
    for (const e of [-0.16, 0.16]) {
      g.quad(P(2, 7.4, e), P(4.3, 3.2, e), P(4.5, 0, e), P(3.7, 0, e), trim);
      g.quad(P(1.7, 3.4, e), P(2, 7.4, e), P(3.7, 0, e), P(3.4, 1.6, e), trim, 0, true);
    }
  }
  // Round windows on every side, lit.
  for (let i = 0; i < 6; i++) for (const h of [9.6, 12.4]) {
    const a = (i / 6) * TAU, r = h < 10 ? 2.52 : 2.33, k = 8;
    const P = (x: number, y: number, o: number): V3 => [Math.cos(a) * (r + o) - Math.sin(a) * x, h + y, Math.sin(a) * (r + o) + Math.cos(a) * x];
    for (let j = 0; j < k; j++) {
      const q = (m: number, s: number, o: number) => P(Math.cos((m / k) * TAU) * s, Math.sin((m / k) * TAU) * s, o);
      g.quad(P(0, 0, 0.09), q(j, 0.52, 0.06), q(j + 1, 0.52, 0.06), q(j + 1, 0.52, 0.06), PANE, 0.95, true);
    }
  }
  w.dot(0, 11, 0, 5, LAMP, 0.16);
}
function flame(g: Solid, w: Glow): void {
  g.lathe(0, 0, 0, [[0.9, 1.5], [1.3, -0.5], [0.8, -5], [0.05, -10]], 10, (t) => (t < 0.4 ? new THREE.Color(1, 0.92, 0.7) : new THREE.Color(1, 0.6, 0.24)), 1);
  w.dot(0, -1.5, 0, 11, new THREE.Color(1, 0.66, 0.34), 0.85);
  w.dot(0, -5, 0, 7, new THREE.Color(1, 0.5, 0.2), 0.6);
}

interface Thing3 {
  meshes: THREE.Mesh[];
  p: THREE.Vector3;
}
export class Townfolk {
  private cars: Thing3[] = [];
  private ships: Thing3[] = [];
  private fires: Thing3[] = [];
  private darks: THREE.Mesh[] = [];
  /** Seconds since the car came into the town, and what the train and the ships are doing (for the sound, and the tests). */
  clock = 0;
  readonly now = { town: false, train: 0, trainAt: 0, stopped: false, up: 0, down: 0, landed: false, gone: false };
  /** Called when a ship lights its engine (0 the one that goes, 1 the one that comes), touches down, or the train pulls out. */
  on: (what: 'launch' | 'land' | 'touchdown' | 'train', x: number, z: number) => void = () => {};
  private in: Place | null = null;
  private last = -1e9;
  private m = new THREE.Matrix4();
  private e = new THREE.Euler(0, 0, 0, 'YZX');
  private q = new THREE.Quaternion();
  private one = new THREE.Vector3(1, 1, 1);
  private v = new THREE.Vector3();
  private w = { x: 0, z: 0 };
  constructor(private c: DecorCtx, private plan: MoonPlan, private dust: Dust) {
    const M = moonMats();
    const make = (body: (g: Solid, w: Glow) => void): Thing3 => {
      const g = new Solid(), w = new Glow();
      body(g, w);
      const meshes = [new THREE.Mesh(g.geometry(), M.solid), new THREE.Mesh(w.geometry(), M.glow)];
      meshes[1].renderOrder = 3;
      for (const m of meshes) (m.frustumCulled = false), (m.matrixAutoUpdate = false), (m.visible = false), c.world.add(m);
      return { meshes, p: new THREE.Vector3() };
    };
    for (const end of [1, 0, -1]) this.cars.push(make((g, w) => carriage(g, w, end)));
    this.ships.push(make((g, w) => rocket(g, w, ROSE)), make((g, w) => rocket(g, w, TEAL)));
    this.fires.push(make(flame), make(flame));
    for (let i = 0; i < 2; i++) {
      const g = new Solid();
      flatShadow(g, 19, (t) => (t < 0.2 ? 3.2 : 2.4 * Math.sqrt(1 - t * t * 0.95)), 10);
      const m = new THREE.Mesh(g.geometry(), M.shade);
      (m.frustumCulled = false), (m.matrixAutoUpdate = false), (m.visible = false), (m.renderOrder = 1.2);
      c.world.add(m);
      this.darks.push(m);
    }
  }
  private put(o: Thing3, yaw: number, roll = 0, k = 1): void {
    this.q.setFromEuler(this.e.set(0, -yaw, roll, 'YZX'));
    this.m.compose(o.p, this.q, this.one.setScalar(k));
    for (const m of o.meshes) m.matrix.copy(this.m), (m.matrixWorldNeedsUpdate = true), (m.visible = true);
  }
  private hide(o: Thing3): void {
    for (const m of o.meshes) m.visible = false;
  }
  /** Where the first car of the train is (road position) `T` seconds in, and how fast it goes. */
  private train(pl: Place, T: number): number {
    const S = MONO.STOPS.map((u) => lerp(pl.s0, pl.s1, u));
    // Waiting at the first station; to the second, wait; to the third, wait; and back.
    const legs = [[0, 1], [1, 2], [2, 1], [1, 0]], rest = 9;
    let t = T - 6;
    this.now.stopped = true;
    if (t < 0) return S[0];
    for (let guard = 0; guard < 400; guard++)
      for (const [a, b] of legs) {
        const L = Math.abs(S[b] - S[a]), go = L / 17 + 4;
        if (t < go) {
          this.now.stopped = false;
          return lerp(S[a], S[b], smoothstep(0, 1, t / go) * 0.5 + 0.5 * clamp(t / go, 0, 1));
        }
        t -= go;
        if (t < rest) return S[b];
        t -= rest;
      }
    return S[0];
  }
  private puff(t: number, x: number, y: number, z: number, n: number, k: number): void {
    // A ring of dust, blown flat out along the ground from under the engine.
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU, v = k * (0.5 + Math.random());
      this.dust.go(t, x + Math.cos(a) * 11.5, y + 0.2, z + Math.sin(a) * 11.5, Math.cos(a) * v, 1.5 + 4 * Math.random(), Math.sin(a) * v, y - 1.2, 0.25 + 0.3 * Math.random(), 0.95);
    }
  }
  update(dt: number, t: number, car: CarView): void {
    const { plan, now } = this, R = this.c.route;
    // The town the car is in, or the one just ahead or behind.
    let pl: Place | null = null;
    for (const s of [car.s, car.s + 420, car.s - 160]) {
      const q = s > DOWN ? plan.placeAt(s) : null;
      if (q?.kind === 'town') (pl = q), (s === car.s || !this.in) && 0;
      if (pl) break;
    }
    now.town = !!pl;
    if (!pl) {
      if (this.in) for (const o of [...this.cars, ...this.ships, ...this.fires]) this.hide(o);
      for (const m of this.darks) m.visible = false;
      this.in = null;
      this.last = car.s;
      return;
    }
    // (The town's day begins as the car comes in; put down in the middle of it, it is as if the car had driven there.)
    if (pl !== this.in || Math.abs(car.s - this.last) > 40) (this.clock = Math.max(0, car.s - pl.s0) / 12), (now.landed = this.clock > 78), (now.gone = false);
    else if (car.s > pl.s0) this.clock += dt;
    this.in = pl;
    this.last = car.s;
    const T = this.clock;
    // ---- The train ----
    const S = this.train(pl, T);
    if (Math.abs(S - now.trainAt) < 40 && !now.stopped && now.train !== 1) this.on('train', this.cars[0].p.x, this.cars[0].p.z);
    now.train = now.stopped ? 0 : 1;
    now.trainAt = S;
    this.cars.forEach((o, i) => {
      const s = S + (1 - i) * 8.9;
      R.worldOf(s, MONO.D, this.w);
      o.p.set(this.w.x, R.roadY(s) + MONO.Y + 0.42, this.w.z);
      this.put(o, R.at(s).h);
    });
    // ---- The ship that goes: engine lit, a breath, up slowly and then faster, away until it is a star ----
    const P = padsOf(pl);
    const base = (i: number) => {
      const q = P[i];
      R.worldOf(q.s, q.d, this.w);
      return this.v.set(this.w.x, R.roadY(q.s) + plan.rel(q.s, q.d) + 1.05, this.w.z);
    };
    // (It goes when it is best seen from the window.)
    const go = (P[0].s - pl.s0 - 120) / 12.2;
    {
      const o = this.ships[0], f = this.fires[0], b = base(0), u = T - go, lift = Math.max(0, u - 1.6);
      const h = 0.5 * 2.6 * lift * lift, over = 0.012 * h * h * 0.02;
      const a = R.at(pl.s0).h + 0.35;
      if (u > 0 && u - dt <= 0) this.on('launch', b.x, b.z);
      now.up = u > 0 && h < 2600 ? 1 : 0;
      now.gone = h >= 2600;
      const away = Math.min(1500, over);
      o.p.set(b.x + Math.cos(a) * away, b.y + h, b.z + Math.sin(a) * away);
      if (now.gone) this.hide(o), this.hide(f);
      else {
        this.put(o, 0);
        f.p.copy(o.p);
        // (Far off it is only its light, never too small to be seen.)
        if (u > 0) this.put(f, t * 9, 0, (u < 1.6 ? 0.25 + 0.4 * u : 1) * (0.94 + 0.12 * Math.sin(t * 41)) * Math.max(1, h / 420));
        else this.hide(f);
      }
      if (u > 0 && h < 40) this.puff(t, b.x, b.y, b.z, 3, 7);
      this.shadow(0, b, h < 60 ? 1 : 0, h);
    }
    // ---- The one that comes home: a star that grows, down on its light, and stands ----
    {
      const o = this.ships[1], f = this.fires[1], b = base(1), end = (P[1].s - pl.s0 - 60) / 12.2, u = end - T;
      const h = u > 0 ? 0.5 * 1.7 * u * u * (1 + u * 0.03) : 0;
      const a = R.at(pl.s0).h + 1.2, away = Math.min(900, h * h * 0.0002);
      if (u <= 0 && !now.landed) (now.landed = true), this.on('touchdown', b.x, b.z);
      if (u < 14 && u + dt >= 14) this.on('land', b.x, b.z);
      now.down = u > 0 && h < 2400 ? 1 : 0;
      o.p.set(b.x + Math.cos(a) * away, b.y + h, b.z + Math.sin(a) * away);
      if (h > 2400) this.hide(o), this.hide(f);
      else {
        this.put(o, 0.8);
        f.p.copy(o.p);
        if (u > 0.2) this.put(f, t * 9, 0, (0.7 + 0.1 * Math.sin(t * 37)) * Math.max(1, h / 420));
        else this.hide(f);
        if (u > 0.2 && h < 34) this.puff(t, b.x, b.y, b.z, 3, 6);
      }
      this.shadow(1, b, h < 60 ? 1 : 0, h);
    }
  }
  private shadow(i: number, b: THREE.Vector3, on: number, h: number): void {
    const m = this.darks[i], a = this.plan.sunAz;
    m.visible = on > 0;
    if (!on) return;
    // (As the ship goes up its shadow runs away over the ground.)
    this.q.setFromEuler(this.e.set(0, -(a + Math.PI), 0, 'YZX'));
    this.m.compose(new THREE.Vector3(b.x - Math.cos(a) * h * SHADOW, b.y + 0.12, b.z - Math.sin(a) * h * SHADOW), this.q, this.one.setScalar(1));
    m.matrix.copy(this.m);
    m.matrixWorldNeedsUpdate = true;
  }
}
export { KIND };
