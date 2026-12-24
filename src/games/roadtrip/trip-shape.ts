// Shapes a special trip's things are made of (trip-geo.ts Solid gathers them): one sheet bent into a dome, a tube, a
// blade (`skin`), a tube along a line of points, a boulder. What a corner is, how it is painted and how it moves is
// the trip's own material's business: `kind` and `tag` are handed through to it.
import * as THREE from 'three';
import type { RNG } from '../../engine/rng';
import type { Solid, V3 } from './trip-geo';

export const hex = (h: number) => new THREE.Color(h);
export const TAU = Math.PI * 2;
export type Tag = (u: number, v: number) => [number, number];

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
/** A shape's own unevenness: how much further out than round it is in a direction (about 1, by `k`). */
export const wobble = (rng: RNG, k: number) => {
  const a = rng.range(0, 9), b = rng.range(0, 9), c = rng.range(0, 9);
  return (x: number, y: number, z: number) => 1 + k * (Math.sin(x * 2.3 + a) * Math.cos(z * 2.9 + b) * 0.6 + Math.sin(y * 3.7 + c + x * 1.7) * 0.4);
};

/** (What a boulder is in every trip's material: `KIND.ROCK`.) */
const ROCK = 1;
/** A boulder, or a hump of rock: `r` wide, `h` high, sunk a little in the ground. Gives back where on it a point is (`e` down from the top, `a` round it, radians). */
export function rock(g: Solid, at: V3, r: number, h: number, rng: RNG, c: THREE.Color, top = c, kind: number = ROCK, k = 0.24, x = 0): (e: number, a: number) => V3 {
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

const ICO = new THREE.IcosahedronGeometry(1, 1).attributes.position as THREE.BufferAttribute;
/** A broken rock: `r` wide, `h` high about its middle, all flat faces, a few of them sheared right off. */
export function crag(g: Solid, at: V3, r: number, h: number, rng: RNG, c: THREE.Color, top = c, kind: number = ROCK): void {
  const cuts = Array.from({ length: 5 }, () => {
    const a = rng.range(0, TAU), y = rng.range(-0.1, 0.9), q = Math.sqrt(1 - y * y);
    return [Math.cos(a) * q, y, Math.sin(a) * q, rng.range(0.55, 0.85)] as const;
  });
  const w = wobble(rng, 0.22), sq = rng.range(0.75, 1.15), p = new THREE.Vector3();
  const on = (i: number): [number, number, number] => {
    p.fromBufferAttribute(ICO, i).normalize();
    p.multiplyScalar(w(p.x, p.y, p.z));
    for (const [x, y, z, d] of cuts) {
      const o = p.x * x + p.y * y + p.z * z - d;
      if (o > 0) (p.x -= x * o), (p.y -= y * o), (p.z -= z * o);
    }
    return [at[0] + p.x * r, at[1] + p.y * h, at[2] + p.z * r * sq];
  };
  for (let i = 0; i < ICO.count; i += 3) {
    const a = on(i), b = on(i + 1), d = on(i + 2);
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    if (Math.max(a[1], b[1], d[1]) < at[1] - h * 0.6) continue;
    const k = g.count, l = Math.hypot(nx, ny, nz) || 1;
    for (const q of [a, b, d]) g.vert(q[0], q[1], q[2], nx, ny, nz, ny / l > 0.55 ? top : c, 0, 0, 0, 0, kind);
    g.tri(k, k + 1, k + 2);
  }
}
