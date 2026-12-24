// Under the sea: what grows. Everything here is one sheet bent into a shape (`skin`): a dome, a tube, a fan, a
// blade. A corner carries how it is painted and how far the water moves it (trip-sea-mat.ts KIND).
import * as THREE from 'three';
import type { RNG } from '../../engine/rng';
import type { Solid, V3 } from './trip-geo';
import { KIND } from './trip-sea-mat';

export const hex = (h: number) => new THREE.Color(h);
const TAU = Math.PI * 2;
type Tag = (u: number, v: number) => [number, number];

/**
 * A sheet of `nu` by `nv` squares: `f(u, v)` puts each corner (0..1 both ways). `kind` says what it is, `tag` its
 * two numbers. `round`: its v edges meet (a tube, a dome).
 */
export function skin(g: Solid, nu: number, nv: number, f: (u: number, v: number) => V3, col: (u: number, v: number) => THREE.Color, kind: number, tag: Tag = () => [0, 0], round = true, em = 0): void {
  const W = nv + 1;
  const P: V3[] = [];
  for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) P.push(f(i / nu, round && j === nv ? 0 : j / nv));
  const base = g.count;
  for (let i = 0; i <= nu; i++)
    for (let j = 0; j <= nv; j++) {
      const a = P[Math.max(0, i - 1) * W + j], b = P[Math.min(nu, i + 1) * W + j];
      const j0 = j > 0 ? j - 1 : round ? nv - 1 : 0, j1 = j < nv ? j + 1 : round ? 1 : nv;
      const c = P[i * W + j0], d = P[i * W + j1];
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - c[0], vy = d[1] - c[1], vz = d[2] - c[2];
      let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      if (Math.abs(nx) + Math.abs(ny) + Math.abs(nz) < 1e-9) (nx = 0), (ny = 1), (nz = 0);
      const p = P[i * W + j];
      const t = tag(i / nu, j / nv);
      g.vert(p[0], p[1], p[2], nx, ny, nz, col(i / nu, j / nv), em, t[0], t[1], 0, kind);
    }
  for (let i = 0; i < nu; i++)
    for (let j = 0; j < nv; j++) {
      const k = base + i * W + j;
      g.tri(k, k + W, k + W + 1);
      g.tri(k, k + W + 1, k + 1);
    }
}
/** A closed shape's outside must turn its face outward for the light: a tube along points, `r(t)` thick. */
export function tube(g: Solid, pts: readonly V3[], r: (t: number) => number, sides: number, col: (t: number) => THREE.Color, kind: number, tag: Tag = () => [0, 0], em = 0): void {
  const n = pts.length - 1;
  skin(g, n, sides, (u, v) => {
    const i = Math.round(u * n);
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n, i + 1)], p = pts[i];
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], L = Math.hypot(dx, dy, dz) || 1;
    // Two ways across it.
    const flat = Math.hypot(dx, dz) / L;
    let px = 1, pz = 0;
    if (flat > 0.2) (px = -dz / (flat * L)), (pz = dx / (flat * L));
    const qx = (dy * pz) / L, qy = (dz * px - dx * pz) / L, qz = (-dy * px) / L;
    const c = Math.cos(v * TAU) * r(u), s = Math.sin(v * TAU) * r(u);
    return [p[0] + px * c + qx * s, p[1] + qy * s, p[2] + pz * c + qz * s];
  }, (u) => col(u), kind, tag, true, em);
}
const wobble = (rng: RNG, k: number) => {
  const a = rng.range(0, 9), b = rng.range(0, 9), c = rng.range(0, 9);
  return (x: number, y: number, z: number) => 1 + k * (Math.sin(x * 2.3 + a) * Math.cos(z * 2.9 + b) * 0.6 + Math.sin(y * 3.7 + c + x * 1.7) * 0.4);
};

/** A boulder, or a hump of coral rock: `r` wide, `h` high, sunk a little in the ground. Gives back where on it a point is (`e` down from the top, `a` round it, radians). */
export function rock(g: Solid, at: V3, r: number, h: number, rng: RNG, c: THREE.Color, top = c, kind: number = KIND.ROCK, k = 0.24, x = 0): (e: number, a: number) => V3 {
  const w = wobble(rng, k), sq = rng.range(0.75, 1.2), n = r > 2.5 ? 12 : 9;
  const t = new THREE.Color();
  const on = (a: number, b: number): V3 => {
    const X = Math.sin(a) * Math.cos(b), Y = Math.cos(a), Z = Math.sin(a) * Math.sin(b);
    const q = w(X, Y, Z);
    return [at[0] + X * r * q, at[1] + Y * h * q, at[2] + Z * r * sq * q];
  };
  skin(g, r > 2.5 ? 7 : 5, n, (u, v) => on((0.02 + 0.98 * u) * 1.75, v * TAU), (u) => t.copy(top).lerp(c, Math.min(1, u * 1.7)), kind, () => [x, 0]);
  return on;
}
/** A knob of young coral, for covering a lot of rock with little: six-sided, a bright top. */
export function knob(g: Solid, at: V3, r: number, h: number, c: THREE.Color, top: THREE.Color): void {
  const b = g.count, a0 = at[0] * 7 + at[2] * 3;
  for (let i = 0; i < 2; i++) for (let k = 0; k < 6; k++) {
    const a = a0 + (k / 6) * TAU, q = i ? r * 0.8 : r * (0.75 + 0.2 * (k % 2));
    g.vert(at[0] + Math.cos(a) * q, at[1] + (i ? h * 0.7 : -h * 0.3), at[2] + Math.sin(a) * q, Math.cos(a), i ? 0.8 : 0, Math.sin(a), i ? top : c, 0, 0, 0, 0, KIND.CORAL);
  }
  g.vert(at[0], at[1] + h, at[2], 0, 1, 0, top, 0, 0, 0, 0, KIND.CORAL);
  for (let k = 0; k < 6; k++) {
    const n = (k + 1) % 6;
    g.tri(b + k, b + 6 + k, b + 6 + n), g.tri(b + k, b + 6 + n, b + n), g.tri(b + 6 + k, b + 12, b + 6 + n);
  }
}
/** A brain coral: a smooth dome with winding grooves. */
export const brain = (g: Solid, at: V3, r: number, rng: RNG, c: THREE.Color): unknown => rock(g, at, r, r * 0.82, rng, c, c.clone().multiplyScalar(1.18), KIND.CORAL, 0.07, 1);
/** A table coral: a stalk and a wide flat top, a little tilted. */
export function table(g: Solid, at: V3, r: number, h: number, rng: RNG, c: THREE.Color): void {
  const tilt = rng.range(-0.12, 0.12), w = wobble(rng, 0.16);
  const pale = c.clone().lerp(hex(0xfff4d8), 0.45);
  const prof: [number, number][] = [[0.22, -0.1], [0.14, 0.45], [0.3, 0.75], [0.98, 0.93], [1, 1], [0.6, 0.97], [0.02, 0.94]];
  skin(g, 6, 12, (u, v) => {
    const [a, y] = prof[Math.round(u * 6)];
    const x = Math.cos(v * TAU), z = Math.sin(v * TAU), q = a * r * (a > 0.4 ? w(x, 0, z) : 1);
    return [at[0] + x * q, at[1] + y * h + x * q * tilt, at[2] + z * q];
  }, (u) => (u > 0.45 && u < 0.72 ? pale : c), KIND.CORAL);
}
/** Staghorn: branches forking up and out, pale at the tips. */
export function horn(g: Solid, at: V3, h: number, rng: RNG, c: THREE.Color, forks = 2): void {
  const tip = c.clone().lerp(hex(0xfffaf0), 0.6), t = new THREE.Color();
  const grow = (p: V3, a: number, lean: number, len: number, r: number, left: number) => {
    const m: V3 = [p[0] + Math.cos(a) * Math.sin(lean) * len * 0.55, p[1] + Math.cos(lean) * len * 0.45, p[2] + Math.sin(a) * Math.sin(lean) * len * 0.55];
    const e: V3 = [p[0] + Math.cos(a) * Math.sin(lean) * len * 0.85, p[1] + Math.cos(lean) * len * 0.45 + len * 0.5, p[2] + Math.sin(a) * Math.sin(lean) * len * 0.85];
    tube(g, [p, m, e], (u) => r * (1 - 0.45 * u), 4, (u) => t.copy(c).lerp(tip, left ? 0 : u * u), KIND.CORAL, () => [2, 0]);
    if (left) for (let i = 0; i < 2; i++) grow(i ? m : e, a + rng.range(-1.1, 1.1) + (i ? 2 : 0), lean * rng.range(0.5, 1), len * rng.range(0.6, 0.8), r * 0.62, left - 1);
  };
  const n = 5 + Math.floor(rng.next() * 3);
  for (let i = 0; i < n; i++) grow(at, (i / n) * TAU + rng.range(-0.3, 0.3), rng.range(0.25, 0.95), h * rng.range(0.4, 0.6), h * 0.06, forks - 1);
}
/** A sea fan: a flat lace standing across the drift. `yaw`: which way its flat side runs. */
export function fan(g: Solid, at: V3, h: number, yaw: number, rng: RNG, c: THREE.Color): void {
  const ph = rng.range(0, 6), w = wobble(rng, 0.13), cx = Math.cos(yaw), cz = Math.sin(yaw), bow = rng.range(-0.25, 0.25);
  const dark = c.clone().multiplyScalar(0.62), t = new THREE.Color();
  skin(g, 5, 10, (u, v) => {
    const a = (v - 0.5) * 2.7, q = u * h * w(a, u, 0);
    const x = Math.sin(a) * q * 0.82, y = Math.cos(a) * q * 0.75 + u * h * 0.3;
    return [at[0] + x * cx - cz * bow * u * u * h, at[1] + y, at[2] + x * cz + cx * bow * u * u * h];
  }, (u) => t.copy(dark).lerp(c, u), KIND.FAN, (u) => [u * u * h * 0.16, ph], false);
  tube(g, [[at[0], at[1] - 0.1, at[2]], [at[0], at[1] + h * 0.25, at[2]]], () => h * 0.03, 4, () => dark, KIND.CORAL, () => [2, 0]);
}
/** Tube sponges: a cluster of open pipes. */
export function pipes(g: Solid, at: V3, h: number, rng: RNG, c: THREE.Color): void {
  const n = 3 + Math.floor(rng.next() * 4), inside = c.clone().multiplyScalar(0.3);
  for (let i = 0; i < n; i++) {
    const a = rng.range(0, TAU), o = h * rng.range(0.08, 0.3), H = h * rng.range(0.55, 1), r = h * rng.range(0.09, 0.14);
    const x = at[0] + Math.cos(a) * o, z = at[2] + Math.sin(a) * o, lx = Math.cos(a) * H * 0.16, lz = Math.sin(a) * H * 0.16;
    const pts: V3[] = [[x, at[1] - 0.1, z], [x + lx * 0.5, at[1] + H * 0.5, z + lz * 0.5], [x + lx, at[1] + H, z + lz], [x + lx, at[1] + H * 1.0, z + lz], [x + lx, at[1] + H * 0.8, z + lz]];
    tube(g, pts, (t) => (t < 0.4 ? r * 0.85 : t < 0.6 ? r * 1.15 : r * 0.72), 7, (t) => (t > 0.7 ? inside : c), KIND.CORAL);
  }
}
/** An anemone: a stub with a crown of soft fingers, which draws in when it is touched. */
export function anemone(g: Solid, at: V3, r: number, rng: RNG, c: THREE.Color): void {
  const tip = c.clone().lerp(hex(0xffffff), 0.55), t = new THREE.Color(), n = 15;
  rock(g, at, r * 0.5, r * 0.4, rng, c.clone().multiplyScalar(0.6), c, KIND.CORAL, 0.05, 2);
  for (let i = 0; i < n; i++) {
    const a = i * 2.39996, q = Math.sqrt((i + 0.5) / n), ph = rng.range(0, 6), H = r * rng.range(0.85, 1.15);
    const x = Math.cos(a) * q, z = Math.sin(a) * q;
    const p = (u: number): V3 => [at[0] + x * r * (0.42 + 0.62 * u), at[1] + r * 0.3 + H * (u - 0.32 * u * u * q), at[2] + z * r * (0.42 + 0.62 * u)];
    tube(g, [p(0), p(0.5), p(1)], (u) => r * (0.085 - 0.02 * u), 4, (u) => t.copy(c).lerp(tip, u * u), KIND.SOFT, (u) => [u * r * 0.35, ph]);
  }
}
/** A tuft of sea grass (or dune grass): blades from one spot. */
export function grass(g: Solid, at: V3, h: number, n: number, spread: number, rng: RNG, c: THREE.Color, k = 0.3): void {
  const dark = c.clone().multiplyScalar(0.55);
  for (let i = 0; i < n; i++) {
    const a = rng.range(0, TAU), o = spread * Math.sqrt(rng.next()), H = h * rng.range(0.6, 1.1), ph = rng.range(0, 1.4), w = 0.02 + h * 0.028;
    const x = at[0] + Math.cos(a) * o, z = at[2] + Math.sin(a) * o, cx = Math.cos(a + 1.2) * w, cz = Math.sin(a + 1.2) * w, l = H * 0.22;
    const b = g.count;
    for (let j = 0; j < 3; j++) {
      const u = j / 2, q = 1 - u * 0.85;
      for (const e of [-1, 1]) g.vert(x + cx * e * q + Math.cos(a) * l * u * u, at[1] - 0.05 + H * u, z + cz * e * q + Math.sin(a) * l * u * u, -cz, 0.5, cx, j ? c : dark, 0, u * u * H * k, ph + o, 0, KIND.SWAY);
    }
    for (let j = 0; j < 2; j++) g.tri(b + j * 2, b + j * 2 + 1, b + j * 2 + 3), g.tri(b + j * 2, b + j * 2 + 3, b + j * 2 + 2);
  }
}
/** A stem of kelp: a rope of a stalk rising `h` metres, long leaves hanging out from it on both sides, each with its float. */
export function kelp(g: Solid, at: V3, h: number, rng: RNG, c: THREE.Color, light: THREE.Color, leaf = 1): void {
  const ph = rng.range(0, 6), n = Math.max(4, Math.round(h / 1.7)), lean = rng.range(0, TAU), L = h * 0.07;
  const p = (u: number): V3 => [at[0] + Math.cos(lean) * L * u * u + Math.sin(u * 7 + ph) * 0.13, at[1] - 0.1 + h * u, at[2] + Math.sin(lean) * L * u * u + Math.cos(u * 6 + ph) * 0.13];
  const give = (u: number) => 0.16 * h * Math.pow(u, 1.5);
  const t = new THREE.Color();
  tube(g, Array.from({ length: n + 1 }, (_, i) => p(i / n)), () => 0.045, 3, (u) => t.copy(c).lerp(light, u * 0.5), KIND.SWAY, (u) => [give(u), ph]);
  const m = Math.round((h / 0.5) * leaf);
  for (let i = 1; i <= m; i++) {
    const u = (i + rng.range(-0.3, 0.3)) / (m + 0.4);
    const q = p(Math.min(1, u)), a = i * 2.4 + ph, len = rng.range(1.2, 2.1) * (0.7 + 0.5 * Math.sin(u * 3)) * (leaf < 0.5 ? 1.4 : leaf > 0.9 ? 0.8 : 1), w = len * 0.13;
    const dx = Math.cos(a), dz = Math.sin(a), k = give(u), col = t.copy(c).lerp(light, 0.25 + 0.75 * rng.next() * u).clone();
    const b = g.count;
    const S = [[0, 0.25, 0], [0.3, 1, 0.1], [0.68, 0.85, 0.02], [1, 0.05, -0.2]];
    for (const [o, wide, up] of S) for (const e of [-1, 1]) g.vert(q[0] + dx * o * len - dz * w * wide * e, q[1] + up * len + e * 0.03 * wide, q[2] + dz * o * len + dx * w * wide * e, dx * 0.3, 1, dz * 0.3, o > 0.5 ? light.clone().lerp(col, 0.5) : col, 0, k + o * 0.16, ph, 0, KIND.SWAY);
    for (let j = 0; j < 3; j++) g.tri(b + j * 2, b + j * 2 + 1, b + j * 2 + 3), g.tri(b + j * 2, b + j * 2 + 3, b + j * 2 + 2);
  }
}
/** A starfish lying on something. */
export function star(g: Solid, at: V3, r: number, rng: RNG, c: THREE.Color): void {
  const a0 = rng.range(0, 6), b = g.count;
  g.vert(at[0], at[1] + r * 0.22, at[2], 0, 1, 0, c.clone().multiplyScalar(1.2), 0, 2, 0, 0, KIND.CORAL);
  for (let i = 0; i < 10; i++) {
    const a = a0 + (i / 10) * TAU, q = i % 2 ? r * 0.36 : r;
    g.vert(at[0] + Math.cos(a) * q, at[1] + 0.02, at[2] + Math.sin(a) * q, Math.cos(a) * 0.5, 1, Math.sin(a) * 0.5, c, 0, 2, 0, 0, KIND.CORAL);
  }
  for (let i = 0; i < 10; i++) g.tri(b, b + 1 + i, b + 1 + ((i + 1) % 10));
}
/** A clam with its shell ajar and a coloured lip. */
export function clam(g: Solid, at: V3, r: number, yaw: number, c: THREE.Color, lip: THREE.Color): void {
  const cx = Math.cos(yaw), cz = Math.sin(yaw);
  for (const side of [-1, 1])
    skin(g, 4, 8, (u, v) => {
      const a = v * Math.PI, w = 1 + 0.12 * Math.cos(v * 34), q = Math.sin((u * Math.PI) / 2);
      const x = Math.cos(a) * r * q * w, y = Math.sin(a) * r * 0.72 * q * w, z = side * r * (0.5 * (1 - u * u) + 0.13 * u * u * Math.sin(a) + 0.03);
      return [at[0] + x * cx - z * cz, at[1] + y - r * 0.12, at[2] + x * cz + z * cx];
    }, (u) => (u > 0.9 ? lip : c), KIND.ROCK, () => [0, 0], false);
}
