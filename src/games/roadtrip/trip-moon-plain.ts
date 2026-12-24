// On the moon: the open ground, and the old landing place. Boulders with their long shadows; wheel tracks going off
// over the hills, and the small rover that made them; the cable strung from post to post beside the road, with its
// glass lamps; stones that float over springs of light. And where somebody once came down: a lander in gold foil,
// a dish that turns to look after the car, a flag with nothing on it but stars.
import * as THREE from 'three';
import { RNG, hash3, lerp, smoothstep } from '../../engine/rng';
import { HALO, SPARK, Glow, Solid, type V3 } from './trip-geo';
import { KIND } from './trip-moon-mat';
import { DOWN, SHADOW, type Place } from './trip-moon-plan';
import { CAR, type Part, type Piece } from './trip-moon-piece';
import { crag, rock, skin, TAU } from './trip-shape';
import { BRASS, GOLD, IVORY, LAMP, WHITE } from './trip-moon-way';
import type { Pose } from './trip-piece';

const c = (h: number) => new THREE.Color(h);
const STONE = c(0xa49cac), PALE = c(0xc8c2c4), TRACK = c(0x8d8596), RED = c(0xc25a44), TEAL = c(0x4a8f92), DARK = c(0x3a3648), SEAT = c(0xd8a24a);
export const FOIL = c(0xe0a23c), FOIL2 = c(0xc87c34), SILVER = c(0xc4c4d0);
export const SPRING = new THREE.Color(0.3, 0.8, 1);
/** The colours the glass lamps come on in. */
const BUDS = [new THREE.Color(1, 0.66, 0.28), new THREE.Color(1, 0.42, 0.4), new THREE.Color(0.36, 0.85, 0.95), new THREE.Color(0.98, 0.82, 0.5)];

/** The cable beside the road: where across it, how high at the posts, a post every so many metres, and how it hangs between. */
export const CABLE = { D: 4.15, Y: 1.16, STEP: 9 };
export const cableY = (s: number): number => {
  const u = s / CABLE.STEP - Math.floor(s / CABLE.STEP);
  return CABLE.Y - 0.72 * u * (1 - u);
};

export const cable: Part = function* (p) {
  const { plan, solid } = p, T = CABLE.STEP;
  const has = (s: number) => plan.along(s) === 'cable';
  for (let k = Math.ceil(p.s0 / T); k * T < p.s1; k++) {
    const s = k * T;
    if (!has(s)) continue;
    const q = p.at(s, CABLE.D, CABLE.Y), f = p.on(s, CABLE.D + 0.05, -0.1);
    solid.bar(f, [q[0], q[1] + 0.05, q[2]], 0.045, IVORY, 6, 0.032);
    solid.lathe(f[0], f[1] + 0.1, f[2], [[0.16, 0], [0.12, 0.1], [0.05, 0.14]], 7, RED);
    // A bead of warm light on top, always on.
    solid.lathe(q[0], q[1] + 0.16, q[2], [[0.03, -0.08], [0.07, 0], [0.03, 0.08]], 7, LAMP, 1);
    p.glow.dot(q[0], q[1] + 0.16, q[2], 0.42, LAMP, 0.42, HALO);
    p.lamps.push({ x: q[0], y: q[1] + 0.2, z: q[2], c: GOLD.clone().multiplyScalar(0.5), r: 3 });
    p.cast(s, CABLE.D + 0.05, CABLE.Y + 0.2, () => 0.05, 0, 3);
    if (!has(s + T)) continue;
    let last = q;
    for (let i = 1; i <= 8; i++) {
      const v = s + (i / 8) * T, w = p.at(v, CABLE.D, i === 8 ? CABLE.Y : cableY(v));
      solid.bar(last, w, 0.024, i % 2 ? RED : WHITE, 5);
      last = w;
    }
    // The glass lamps hanging from it.
    for (const u of [0.3, 0.7]) {
      const v = s + u * T, w = p.at(v, CABLE.D, cableY(v) - 0.13);
      solid.bar([w[0], w[1] + 0.14, w[2]], [w[0], w[1] + 0.06, w[2]], 0.02, BRASS, 4);
      p.buds.push({ at: w, size: 0.085, c: BUDS[(k * 2 + (u > 0.5 ? 1 : 0)) % 4], s: v, lit: false });
      p.thing('lamp', v, w, p.buds.length - 1);
    }
    // On the far side small moths have found the lamps.
    if (plan.part(s).kind === 'far') {
      const r = p.rng(k);
      for (let i = 0; i < 2 + (k % 2); i++) p.moths.push({ at: [q[0], q[1] + 0.25, q[2]], size: r.range(0.1, 0.17), phase: r.next(), round: r.range(0.25, 0.6), speed: r.range(1.5, 2.8) * (r.next() < 0.5 ? -1 : 1), c: r.next() < 0.7 ? new THREE.Color(0.7, 1, 0.78) : new THREE.Color(1, 0.86, 0.6) });
    }
  }
};

export const boulders: Part = function* (p) {
  if (p.s1 < DOWN - 160) return;
  const { plan, solid } = p, rng = p.rng(51);
  for (let i = 0; i < 46; i++) {
    const s = rng.range(p.s0, p.s1), right = rng.next() < 0.72, k = rng.next();
    const { kind } = plan.part(s);
    if (s < DOWN - 160 || kind === 'canyon' || (kind === 'town' && rng.next() < 0.85)) continue;
    const d = right ? 6.2 + 92 * k ** 1.9 : -9.5 - 60 * k ** 1.5;
    const near = Math.abs(d + 1) < 14;
    // (By the left of the road nothing is tall enough to lay its shadow over the lane.)
    const r = Math.min(near ? 0.75 : 4.2, (right ? 0.25 : 0.2) + 2.6 * rng.next() ** 3 + (Math.abs(d) > 40 ? 1.6 * rng.next() : 0));
    if (s < DOWN && Math.abs(d) < 9) continue;
    const h = r * rng.range(0.6, 1.05);
    crag(solid, p.on(s, d, h * 0.3), r, h, rng, STONE, PALE);
    p.cast(s, d, h * 1.15, (t) => r * 0.92 * Math.sqrt(Math.max(0, 1 - t * t * 0.96)), 0, 5);
    if (i % 12 === 11) yield;
  }
};

export const stones: Part = function* (p) {
  const { plan, solid, glow } = p, rng = p.rng(53);
  for (let s = Math.ceil(p.s0 / 5.5) * 5.5; s < p.s1; s += 5.5) {
    if (plan.along(s) !== 'stones') continue;
    // A spring: a little ring of pebbles, light welling up in it, a stone afloat over it.
    const v = s + rng.range(-1.2, 1.2), d = rng.range(4.5, 5.3), g = p.on(v, d), y = rng.range(0.95, 1.4);
    solid.lathe(g[0], g[1] - 0.02, g[2], [[0.3, 0], [0.2, 0.05], [0.02, 0.06]], 9, SPRING, 0.95);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU + rng.range(-0.3, 0.3);
      rock(solid, [g[0] + Math.cos(a) * 0.38, g[1] + 0.03, g[2] + Math.sin(a) * 0.38], rng.range(0.07, 0.13), 0.09, rng, STONE, PALE, 0, 0.2);
    }
    glow.shaft([g[0], g[1] + y, g[2]], [g[0], g[1], g[2]], 0.05, 0.26, SPRING, 0.35);
    glow.pool(g[0], g[1] + 0.06, g[2], 0.95, 0.95, 0, SPRING, 0.4);
    p.lamps.push({ x: g[0], y: g[1] + 0.3, z: g[2], c: SPRING.clone().multiplyScalar(0.6), r: 2.2 });
    const n = 1 + Math.floor(rng.next() * 2.4);
    for (let i = 0; i < n; i++) {
      const at: V3 = [g[0] + rng.range(-0.25, 0.25) * i, g[1] + y + i * 0.3, g[2] + rng.range(-0.25, 0.25) * i];
      p.floats.push({ at, size: rng.range(0.1, 0.17) * (i ? 0.7 : 1), phase: rng.next(), c: i % 2 ? PALE : c(0xb8a8c0) });
      p.thing('stone', v, at, p.floats.length - 1);
    }
  }
};

// ---- The rover ----
/** A small rover two and a half metres long, nose along +x, its wheels at 0. */
export function roverBody(g: Solid, w: Glow): void {
  g.box(0, 0.62, 0, 2, 0.42, 1.15, 0, FOIL, SILVER);
  g.box(-0.55, 1.04, 0, 0.75, 0.34, 0.9, 0, WHITE, TEAL);
  // A tilted panel, a mast with a two-eyed head.
  g.quad([-1.25, 1.62, -0.75], [0.1, 1.42, -0.75], [0.1, 1.42, 0.75], [-1.25, 1.62, 0.75], c(0x35507c));
  g.bar([-0.6, 1.3, 0], [-0.6, 1.55, 0], 0.04, SILVER, 5);
  g.bar([0.72, 1, 0.2], [0.72, 1.85, 0.2], 0.045, IVORY, 6);
  g.box(0.76, 1.85, 0.2, 0.28, 0.24, 0.62, 0, WHITE);
  for (const e of [0.03, 0.37]) {
    g.lathe(0.93, 1.97, e, [[0.02, -0.075], [0.08, 0], [0.02, 0.075]], 7, c(0x9fd8ff), 0.9);
  }
  // Its arm, folded, a basket for what it finds, a lamp.
  g.bar([0.95, 0.85, -0.25], [1.4, 1.12, -0.25], 0.04, IVORY, 5);
  g.bar([1.4, 1.12, -0.25], [1.62, 0.62, -0.25], 0.035, IVORY, 5);
  rock(g, [0.35, 1.1, -0.25], 0.17, 0.14, new RNG(3), c(0x7fd0d8), c(0xb8f0f0), KIND.PLAIN, 0.2);
  g.bar([-1, 1, 0.45], [-1, 2.1, 0.45], 0.015, SILVER, 4);
  g.lathe(-1, 2.14, 0.45, [[0.02, -0.05], [0.055, 0], [0.02, 0.05]], 6, new THREE.Color(1, 0.35, 0.25), 1);
  w.dot(-1, 2.14, 0.45, 0.5, new THREE.Color(1, 0.35, 0.25), 0.6, HALO, 0, 1.4, 0, 0.9);
  w.dot(1.05, 0.95, 0, 0.7, LAMP, 0.5, HALO);
  for (const x of [-0.85, 0, 0.85]) for (const e of [-1, 1]) {
    const n = 11;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU, b = ((i + 1) / n) * TAU, r = 0.36;
      const P = (q: number, z: number): V3 => [x + Math.cos(q) * r, 0.36 + Math.sin(q) * r, e * (0.72 + z)];
      g.quad(P(a, 0), P(b, 0), P(b, 0.24), P(a, 0.24), i % 2 ? DARK : c(0x5a5468), 0, true);
      g.quad([x, 0.36, e * 0.96], P(a, 0.24), P(b, 0.24), P(b, 0.24), SILVER, 0, true);
    }
    g.bar([x, 0.36, e * 0.72], [x * 0.7, 0.75, e * 0.45], 0.04, IVORY, 4);
  }
}
/** Its shadow: a flat shape laid the way the light goes (it is turned to that, not with the thing). */
export function flatShadow(g: Solid, h: number, half: (t: number) => number, n = 6): void {
  for (let i = 0; i <= n; i++) {
    const t = i / n, L = t * h * SHADOW, r = half(t);
    for (const e of [-1, 1]) g.vert(L - 0.3, 0, e * r, 0, 1, 0, DARK);
    if (i) {
      const v = i * 2;
      g.tri(v - 2, v - 1, v + 1);
      g.tri(v - 2, v + 1, v);
    }
  }
}
/** Something that goes along a line of points on the ground (piece coordinates) as `way(t)` says (metres along it). */
export function goer(p: Piece, id: string, path: V3[], way: (t: number) => { at: number; back: boolean }, body: (g: Solid, w: Glow) => void, tall: number, half: (t: number) => number): void {
  const L = [0];
  for (let i = 1; i < path.length; i++) L.push(L[i - 1] + Math.hypot(path[i][0] - path[i - 1][0], path[i][2] - path[i - 1][2]));
  const solid = new Solid(), glow = new Glow(), dark = new Solid();
  body(solid, glow);
  flatShadow(dark, tall, half);
  const on = (q: number, o: Pose) => {
    const m = Math.max(0, Math.min(L[L.length - 1] - 1e-3, q));
    let i = 0;
    while (i < L.length - 2 && L[i + 1] < m) i++;
    const u = (m - L[i]) / (L[i + 1] - L[i] || 1), a = path[i], b = path[i + 1];
    o.x = lerp(a[0], b[0], u);
    o.y = lerp(a[1], b[1], u);
    o.z = lerp(a[2], b[2], u);
  };
  const e: Pose = { x: 0, y: 0, z: 0, yaw: 0 };
  p.movers.push({
    id, solid, glow, mirror: false,
    at: (t, o) => {
      const { at, back } = way(t), k = back ? -1 : 1;
      on(at + 1.2 * k, e);
      on(at - 1.2 * k, o);
      o.yaw = Math.atan2(e.z - o.z, e.x - o.x);
      o.pitch = Math.atan2(e.y - o.y, Math.hypot(e.x - o.x, e.z - o.z));
      (o.x = (o.x + e.x) / 2), (o.y = (o.y + e.y) / 2), (o.z = (o.z + e.z) / 2);
    },
  });
  p.movers.push({ id: `shade ${id}`, solid: dark, glow: new Glow(), mirror: false, at: (t, o) => (on(way(t).at, o), (o.y += 0.14), (o.yaw = Math.atan2(p.sz, p.sx))) });
}
/** Two lines of wheel marks along a path given in road coordinates; the same path back as points on the ground. */
export function* tracks(p: Piece, P: [number, number][], clip = true): Generator<void, V3[], void> {
  const { solid, plan } = p, out: V3[] = [];
  const pts: [number, number][] = [];
  for (let i = 0; i + 1 < P.length; i++) {
    const L = Math.hypot(P[i + 1][0] - P[i][0], P[i + 1][1] - P[i][1]), n = Math.max(1, Math.round(L / 1.6));
    for (let k = 0; k < n; k++) pts.push([lerp(P[i][0], P[i + 1][0], k / n), lerp(P[i][1], P[i + 1][1], k / n)]);
  }
  pts.push(P[P.length - 1]);
  for (const [s, d] of pts) out.push(p.on(s, d, 0.02));
  for (let i = 0; i + 1 < pts.length; i++) {
    const [s, d] = pts[i], [s1, d1] = pts[i + 1];
    if (clip && (s < p.s0 || s >= p.s1)) continue;
    const l = Math.hypot(s1 - s, d1 - d) || 1, nx = -(d1 - d) / l, ny = (s1 - s) / l;
    for (const e of [-0.84, 0.84]) for (let k = 0; k < 2; k++) {
      const u0 = k / 2, u1 = u0 + 0.36, w = 0.13;
      const q = (u: number, b: number) => {
        const S = lerp(s, s1, u) + nx * (e + b), D = lerp(d, d1, u) + ny * (e + b);
        return p.at(S, D, plan.over(S, D) + 0.075);
      };
      solid.quad(q(u0, -w), q(u0, w), q(u1, w), q(u1, -w), TRACK, 0, true);
    }
    if (i % 30 === 29) yield;
  }
  return out;
}
const wind = (a: [number, number], b: [number, number], n: number, sway: number, f: number): [number, number][] =>
  Array.from({ length: n + 1 }, (_, i) => {
    const u = i / n, l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, k = sway * Math.sin(u * Math.PI * 2.4 + f) * Math.sin(u * Math.PI);
    return [lerp(a[0], b[0], u) - ((b[1] - a[1]) / l) * k, lerp(a[1], b[1], u) + ((b[0] - a[0]) / l) * k];
  });
/** There and back along `len` metres at `v` m/s, resting at each end. */
const errand = (len: number, v: number, rest: number, late: number) => (t: number) => {
  const go = len / v, T = 2 * (go + rest), u = (((t + late) % T) + T) % T;
  const e = (x: number) => len * smoothstep(0, 1, x / go) * 0.35 + 0.65 * len * Math.min(1, x / go);
  return u < go ? { at: e(u), back: false } : u < go + rest ? { at: len, back: false } : u < 2 * go + rest ? { at: len - e(u - go - rest), back: true } : { at: 0, back: true };
};

export const plain: Part = function* (p) {
  const { plan } = p;
  for (const pl of plan.places) {
    if (pl.kind !== 'plain' || pl.s1 < p.s0 - 200 || pl.s0 > p.s1 + 200) continue;
    const len = pl.s1 - pl.s0, r = new RNG(hash3(pl.seed, 5, 1));
    // Old tracks, away over the hills; and a rover on its own: from its shed to where the blue stones are, and back.
    for (const [u, to, d1] of [[0.12, 190, 190], [0.5, 150, 210], [0.86, -90, 200]]) yield* tracks(p, wind([pl.s0 + len * u, 7.5], [pl.s0 + len * u + to, d1], 20, 12, r.range(0, 6)));
    const at = pl.s0 + len * 0.3;
    if (at >= p.s0 && at < p.s1) {
      const way = wind([at, 24], [at + 64, 40], 24, 5, 1);
      const path = yield* tracks(p, way, false);
      shed(p, at - 5, 24);
      heapOf(p, at + 67, 41);
      let L = 0;
      for (let i = 1; i < path.length; i++) L += Math.hypot(path[i][0] - path[i - 1][0], path[i][2] - path[i - 1][2]);
      goer(p, 'rover', path, errand(L, 2.4, 5, 0), roverBody, 1.7, (t) => 0.62 - 0.45 * t);
    }
  }
};
/** The rover's shed: a half-round hut with a lit door and a lamp over it. */
export function shed(p: Piece, s: number, d: number): void {
  const { solid, glow } = p, b = p.on(s, d, -0.2), f = p.frame(s);
  const P = (x: number, a: number): V3 => [b[0] + f.fx * x + f.rx * Math.cos(a) * 2.3, b[1] + Math.sin(a) * 2.7, b[2] + f.fz * x + f.rz * Math.cos(a) * 2.3];
  const n = 9;
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) {
    const a = (i / n) * Math.PI, e = ((i + 1) / n) * Math.PI;
    solid.quad(P(-4 + k * 1.6, a), P(-4 + (k + 1) * 1.6, a), P(-4 + (k + 1) * 1.6, e), P(-4 + k * 1.6, e), k === 1 ? RED : WHITE);
  }
  for (const [x, col, em] of [[-4, IVORY, 0], [0.72, new THREE.Color(1, 0.7, 0.36), 0.85]] as const) for (let i = 1; i < n - 1; i++) solid.quad(P(x, 0), P(x, (i / n) * Math.PI), P(x, ((i + 1) / n) * Math.PI), P(x, Math.PI), col, em, true);
  const l = P(1, Math.PI / 2);
  solid.lathe(l[0], l[1] + 0.2, l[2], [[0.04, -0.12], [0.13, 0], [0.04, 0.12]], 7, LAMP, 1);
  glow.dot(l[0], l[1] + 0.2, l[2], 2, LAMP, 0.5);
  const q = p.on(s + 3, d, 0.12);
  glow.pool(q[0], q[1], q[2], 3.2, 2, p.yaw(s), GOLD, 0.3);
  p.lamps.push({ x: l[0], y: l[1], z: l[2], c: GOLD.clone(), r: 8 });
  p.cast(s - 1.5, d, 2.6, (t) => 2.6 * Math.sqrt(1 - t * t * 0.7));
}
/** Where it finds its blue stones. */
function heapOf(p: Piece, s: number, d: number): void {
  const r = p.rng(91);
  for (let i = 0; i < 9; i++) {
    const a = s + r.range(-1.8, 1.8), b = d + r.range(-1.8, 1.8), k = r.range(0.2, 0.6);
    rock(p.solid, p.on(a, b, k * 0.3), k, k * 1.1, r, c(0x5cb4c4), c(0xa8ecec), KIND.PLAIN, 0.25);
  }
  const q = p.on(s, d, 0.5);
  p.glow.dot(q[0], q[1], q[2], 3.4, SPRING, 0.35);
}

// ---- The old landing place ----
function lander(p: Piece, s: number, d: number): void {
  const { solid, glow } = p, b = p.on(s, d), yaw = p.yaw(s) + 0.35;
  const cx = Math.cos(yaw), sx = Math.sin(yaw);
  const P = (x: number, y: number, z: number): V3 => [b[0] + x * cx - z * sx, b[1] + y, b[2] + x * sx + z * cx];
  const ring = (r: number, y: number, n = 8, o = 0.5): V3[] => Array.from({ length: n }, (_, i) => P(Math.cos(((i + o) / n) * TAU) * r, y, Math.sin(((i + o) / n) * TAU) * r));
  // The foil part: eight sides, each crumpled its own way (the material does that), and a lid.
  const lo = ring(2.35, 1.7), hi = ring(2.55, 3.55), top = ring(2.0, 3.75);
  const face = (A: V3[], B: V3[], i: number, col: THREE.Color, kind: number) => {
    const j = (i + 1) % A.length, q = [A[i], A[j], B[j], B[i]] as const, k = solid.count;
    const u = [q[1][0] - q[0][0], q[1][2] - q[0][2]];
    for (const v of q) solid.vert(v[0], v[1], v[2], -u[1], (B[0][1] - A[0][1]) * 0, u[0], col, 0, 0, 0, 0, kind);
    solid.tri(k, k + 1, k + 2);
    solid.tri(k, k + 2, k + 3);
  };
  const flip = (A: V3[]) => A.slice().reverse();
  for (let i = 0; i < 8; i++) {
    face(flip(lo), flip(hi), i, i % 2 ? FOIL : FOIL2, KIND.FOIL);
    face(flip(hi), flip(top), i, SILVER, KIND.PLAIN);
    solid.bar(hi[i], lo[i], 0.05, BRASS, 5);
    solid.bar(hi[i], hi[(i + 1) % 8], 0.06, BRASS, 5);
    solid.bar(lo[i], lo[(i + 1) % 8], 0.06, BRASS, 5);
  }
  solid.quad(P(-2, 3.75, -2), P(-2, 3.75, 2), P(2, 3.75, 2), P(2, 3.75, -2), SILVER, 0, true);
  // The cabin on it: ivory, with two round windows still lit, and what sticks out of it.
  solid.box(...P(0, 3.75, 0), 2.7, 2.1, 2.5, yaw, WHITE, IVORY, 0.82);
  solid.box(...P(1.35, 4, 0), 0.7, 1.35, 1.5, yaw, IVORY, WHITE, 0.8);
  solid.box(...P(-1.4, 4.05, 0.3), 0.7, 1, 1.2, yaw, SILVER, IVORY, 0.9);
  for (const z of [-0.62, 0.62]) {
    const w = P(1.72, 4.85, z), k = 9;
    for (let i = 0; i < k; i++) {
      const a = (i / k) * TAU, e = ((i + 1) / k) * TAU;
      solid.quad(w, P(1.7, 4.85 + Math.sin(a) * 0.24, z + Math.cos(a) * 0.24), P(1.7, 4.85 + Math.sin(e) * 0.24, z + Math.cos(e) * 0.24), P(1.7, 4.85 + Math.sin(e) * 0.24, z + Math.cos(e) * 0.24), new THREE.Color(1, 0.74, 0.4), 0.95, true);
    }
    glow.dot(w[0], w[1], w[2], 0.8, LAMP, 0.4);
  }
  // Windows on the side the road sees.
  solid.box(...P(0.1, 4.6, -1.22), 0.9, 0.62, 0.12, yaw, new THREE.Color(1, 0.72, 0.38), IVORY, 1, 0.9);
  solid.bar(P(-0.5, 5.8, 0), P(-0.5, 7.1, 0), 0.04, SILVER, 5);
  const m = P(-0.5, 7.15, 0);
  solid.lathe(m[0], m[1], m[2], [[0.03, -0.1], [0.1, 0], [0.03, 0.1]], 7, new THREE.Color(1, 0.4, 0.3), 1);
  glow.dot(m[0], m[1], m[2], 1.3, new THREE.Color(1, 0.4, 0.3), 0.8, HALO, 0, 1.1, 0, 0.95);
  // Its legs, a round foot on each, a ladder down one.
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU + TAU / 8, X = Math.cos(a), Z = Math.sin(a), f = P(X * 4.6, 0.12, Z * 4.6);
    solid.bar(P(X * 2.5, 3.4, Z * 2.5), f, 0.11, FOIL, 7);
    for (const e of [-0.4, 0.4]) solid.bar(P(Math.cos(a + e) * 2.3, 1.8, Math.sin(a + e) * 2.3), P(X * 3.7, 1.35, Z * 3.7), 0.06, FOIL2, 5);
    solid.lathe(f[0], f[1] - 0.15, f[2], [[0.5, 0], [0.62, 0.12], [0.1, 0.24]], 10, FOIL);
  }
  solid.lathe(...P(0, 0.75, 0), [[0.85, 0], [0.5, 0.7], [0.35, 1]], 10, DARK);
  p.cast(s, d, 5.9, (t) => (t < 0.28 ? 1.2 + t * 4 : t < 0.62 ? 2.5 : t < 0.96 ? 1.35 : 0.1), 0, 14);
  p.cast(s, d, 1, () => 4.2, 0, 2);
  p.lamps.push({ x: b[0], y: b[1] + 2.4, z: b[2], c: GOLD.clone().multiplyScalar(0.5), r: 8 });
}
/** A flag of no country: stars on plain blue cloth, held out by a rod, for there is no wind. */
function flag(p: Piece, s: number, d: number): void {
  const { solid } = p, b = p.on(s, d), yaw = p.yaw(s) + 0.12, cx = Math.cos(yaw), sx = Math.sin(yaw), H = 3.1;
  solid.bar(b, [b[0], b[1] + H + 0.1, b[2]], 0.035, SILVER, 6);
  solid.bar([b[0], b[1] + H, b[2]], [b[0] + cx * 1.9, b[1] + H, b[2] + sx * 1.9], 0.02, SILVER, 4);
  const at = (u: number, v: number, o = 0): V3 => {
    const r = 0.09 * Math.sin(u * 9 + v * 1.5) * (0.4 + 0.6 * v) + o;
    return [b[0] + cx * u * 1.85 - sx * r, b[1] + H - 0.02 - v * 1.15, b[2] + sx * u * 1.85 + cx * r];
  };
  skin(solid, 16, 4, (u, v) => at(u, v), () => c(0x3f5aa8), KIND.PLAIN, () => [0, 0], false);
  for (let i = 0; i < 7; i++) {
    const u = i === 0 ? 0.5 : 0.5 + 0.3 * Math.cos((i / 6) * TAU), v = i === 0 ? 0.5 : 0.5 + 0.3 * Math.sin((i / 6) * TAU), r = i === 0 ? 0.13 : 0.07;
    for (const o of [-0.02, 0.02]) for (let k = 0; k < 5; k++) {
      const a = (k / 5) * TAU - TAU / 4, w = 0.5;
      const q = (e: number, m: number) => at(u + (Math.cos(a + e) * r * m) / 1.85, v + (Math.sin(a + e) * r * m) / 1.15, o);
      solid.quad(at(u, v, o), q(-TAU / 10, w * 0.8), q(0, 1), q(TAU / 10, w * 0.8), c(0xffe9b0), 0.35, true);
    }
  }
  p.cast(s, d, H, (t) => (t < 0.62 ? 0.04 : 0.3), 0, 8);
}
/** The dish on its three legs, which turns to look after the car. */
function dish(p: Piece, s: number, d: number): void {
  const b = p.on(s, d), { solid } = p;
  for (let i = 0; i < 3; i++) solid.bar([b[0] + Math.cos((i / 3) * TAU) * 1.1, b[1], b[2] + Math.sin((i / 3) * TAU) * 1.1], [b[0], b[1] + 1.9, b[2]], 0.06, IVORY, 5);
  solid.lathe(b[0], b[1] + 1.8, b[2], [[0.16, 0], [0.2, 0.25], [0.08, 0.4]], 8, BRASS);
  const g = new Solid(), w = new Glow();
  skin(g, 6, 18, (u, v) => {
    const r = 1.75 * u;
    return [0.35 + 0.17 * r * r, Math.cos(v * TAU) * r, Math.sin(v * TAU) * r];
  }, (u) => (u > 0.9 ? RED : WHITE), KIND.PLAIN);
  for (let i = 0; i < 3; i++) g.bar([0.7, Math.cos((i / 3) * TAU) * 1.2, Math.sin((i / 3) * TAU) * 1.2], [1.65, 0, 0], 0.025, SILVER, 4);
  g.lathe(1.65, 0, 0, [[0.03, -0.1], [0.11, 0], [0.03, 0.1]], 7, new THREE.Color(0.5, 0.9, 1), 1);
  w.dot(1.65, 0, 0, 0.8, SPRING, 0.7, HALO, 0, 2.2, 0, 0.7);
  g.bar([0, 0, 0], [0.4, 0, 0], 0.1, BRASS, 6);
  p.movers.push({
    id: 'dish', solid: g, glow: w, mirror: false,
    at: (_t, o) => {
      o.x = b[0];
      o.y = b[1] + 2.3;
      o.z = b[2];
      o.yaw = Math.atan2(CAR.z - p.oz - b[2], CAR.x - p.ox - b[0]);
      o.pitch = 0.18;
    },
  });
  p.cast(s, d, 3.6, (t) => (t < 0.35 ? 0.25 : 1.5 * Math.sqrt(Math.max(0, 1 - ((t - 0.68) / 0.33) ** 2))), 0, 10);
}
/** Where everything of the old landing place stands (road coordinates). */
export const landingAt = (pl: Place) => {
  const s = lerp(pl.s0, pl.s1, 0.6);
  return { s, d: 25 };
};
export const landing: Part = function* (p) {
  for (const pl of p.plan.places) {
    if (pl.kind !== 'landing') continue;
    const L = landingAt(pl);
    if (L.s < p.s0 || L.s >= p.s1) continue;
    lander(p, L.s, L.d);
    yield;
    flag(p, L.s - 11, L.d - 8.5);
    dish(p, L.s + 15, L.d - 9);
    // The rover fetches stones and carries them to the lander, where a row of them has grown.
    const way = wind([L.s - 6, L.d - 7.5], [L.s - 46, L.d + 16], 20, 6, 2);
    const path = yield* tracks(p, way, false);
    yield* tracks(p, wind([L.s + 4, L.d - 6], [L.s + 60, L.d + 70], 20, 8, 1), false);
    let D = 0;
    for (let i = 1; i < path.length; i++) D += Math.hypot(path[i][0] - path[i - 1][0], path[i][2] - path[i - 1][2]);
    heapOf(p, L.s - 49, L.d + 17);
    const r = p.rng(93);
    for (let i = 0; i < 6; i++) {
      const k = r.range(0.24, 0.4);
      rock(p.solid, p.on(L.s - 4.6 + i * 0.85, L.d - 5.4, k * 0.4), k, k, r, c(0x5cb4c4), c(0xa8ecec), KIND.PLAIN, 0.25);
    }
    goer(p, 'rover', path, errand(D, 2.6, 4, 3), roverBody, 1.7, (t) => 0.62 - 0.45 * t);
    // What was left standing about: boxes, a mirror for the Earth's light, a stool of an instrument.
    for (const [a, b2, w, h, col] of [[3, -8, 1.1, 0.7, FOIL], [5.2, -8.8, 0.7, 0.5, SILVER], [-14, -4, 0.9, 0.6, SEAT]] as const) {
      const q = p.on(L.s + a, L.d + b2);
      p.solid.box(q[0], q[1], q[2], w, h, w * 0.7, p.yaw(L.s) + a, col, WHITE);
      p.cast(L.s + a, L.d + b2, h, () => w * 0.45, 0, 2);
      p.glow.dot(q[0], q[1] + h + 0.05, q[2], 0.3, SPRING, 0.7, SPARK, a, 1.3, 0, 0.8);
    }
  }
};
