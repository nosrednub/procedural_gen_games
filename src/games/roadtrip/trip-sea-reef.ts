// Under the sea: the beach, the coral gardens, the kelp forest, the lip of the drop and the deep valley of the
// jellyfish: everything that grows, what lives in it, and the old rope along the road that the hand can follow.
import * as THREE from 'three';
import type { RNG } from '../../engine/rng';
import { Glow, Solid, type V3 } from './trip-geo';
import { anemone, brain, clam, fan, grass, hex, horn, kelp, knob, pipes, rock, skin, star, table, tube } from './trip-sea-grow';
import { KIND } from './trip-sea-mat';
import type { Part, Piece, Shoal } from './trip-sea-piece';
import { SHORE, bay, type PlaceKind, type SeaPlan } from './trip-sea-plan';

/** Coral's colours, each with its own neighbours: warm ones to stand out against the water, a few cool. */
const PINK = hex(0xf0708c), ORANGE = hex(0xf58a3c), GOLD = hex(0xf2bd4a), PLUM = hex(0xa866c4), CREAM = hex(0xf0d8b0), RED = hex(0xd8483c), LIME = hex(0xb4cc54), TEAL = hex(0x3fb8a4), LILAC = hex(0xc49ae0);
const REEF = [PINK, ORANGE, GOLD, PLUM, CREAM, RED, LIME, TEAL, LILAC];
const STONE = hex(0xa08c80), MOSS = hex(0x7f9a68), SLATE = hex(0x6c7480), WOOD = hex(0x8a6a48);
const WEED = hex(0x5f9a4c), KELP = hex(0x6c7a24), KELP2 = hex(0xd8b43c);

/** The rope along the road: how far out, how high, and a post how often. */
export const ROPE = { D: 4.2, Y: 1.2, STEP: 9 };
export const ropeY = (s: number): number => {
  const f = s / ROPE.STEP - Math.floor(s / ROPE.STEP);
  return ROPE.Y - 0.28 * 4 * f * (1 - f);
};
/** Whether there is rope at s: from the dunes down into the water, and in runs here and there after. */
export function roped(plan: SeaPlan, s: number): boolean {
  if (s < 30) return false;
  const p = plan.placeAt(s);
  if (p.kind === 'beach') return s < SHORE + 130;
  if (p.kind === 'city' || p.kind === 'kelp') return false;
  const u = (s - p.s0) / (p.s1 - p.s0);
  return p.kind === 'coral' ? (u > 0.3 && u < 0.46) || (u > 0.66 && u < 0.86) : p.kind === 'edge' ? u > 0.12 && u < 0.9 : u > 0.18 && u < 0.45;
}

/** Colours for one shoal. */
const COATS: [number, number, number, number][] = [
  // body, second, look, length
  [0xffc93c, 0x2f6fd0, 0, 0.3],
  [0xf27a2c, 0xfff6e8, 1, 0.34],
  [0x3f7fe0, 0xffd24a, 2, 0.32],
  [0xffe08a, 0x33323c, 1, 0.42],
  [0xe85a8c, 0xffd8a0, 0, 0.26],
  [0xb8d4dc, 0x3f6c8c, 0, 0.36],
  [0x8a5cc8, 0xffcf4a, 2, 0.3],
];
/** A shoal at home round a point: it goes out over the reef, round and back. */
export function shoal(p: Piece, rng: RNG, s: number, d: number, y: number, n: number, o: Partial<Shoal> & { coat?: number } = {}): void {
  const [a, b, look, size] = COATS[o.coat ?? Math.floor(rng.next() * COATS.length)];
  p.shoals.push({ home: p.on(s, d, y), along: rng.range(9, 18), across: rng.range(3, 7), up: rng.range(0.5, 2), yaw: p.yaw(s) + rng.range(-0.4, 0.4), n, size, room: size * 1.5, speed: rng.range(0.1, 0.17) * (rng.chance(0.5) ? 1 : -1), phase: rng.range(0, 6), c: hex(a), c2: hex(b), look, ...o });
}
/** Bubbles from a crack in the ground, up to the surface. */
export function vent(p: Piece, at: V3, s: number, n: number, size: number): void {
  p.vents.push({ at, n, size, deep: Math.max(1, p.top(s) + p.route.roadY(Math.max(0, s)) - at[1]) });
}
/** Shafts of sun from the surface down onto the ground, leaning as the light does. */
export function rays(p: Piece, rng: RNG, s: number, d: number, k = 1): void {
  const b = p.on(s, d), top = p.top(s) + p.route.roadY(Math.max(0, s));
  const h = p.yaw(s), L = (top - b[1]) * 0.42;
  const a: V3 = [b[0] + (Math.cos(h) * 0.3 - Math.sin(h) * 0.7) * L, top - 0.2, b[2] + (Math.sin(h) * 0.3 + Math.cos(h) * 0.7) * L];
  p.glow.shaft(a, b, rng.range(0.6, 1.3), rng.range(1.8, 3.2), hex(0xbfeedd), 0.24 * k);
}

/** The dark hollow a thing stands in: worn sand round its foot. */
function foot(p: Piece, s: number, d: number, r: number, c: THREE.Color): void {
  const b = p.solid.count, n = 9;
  const v = (q: V3) => p.solid.vert(q[0], q[1], q[2], 0, 1, 0, c, 0, 0, 0, 0, KIND.SAND);
  v(p.on(s, d, 0.07));
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2, q = r * (0.9 + 0.25 * Math.sin(i * 2.4 + s));
    v(p.on(s + Math.cos(a) * q, d + Math.sin(a) * q, 0.06));
  }
  for (let i = 0; i < n; i++) p.solid.tri(b, b + 1 + i, b + 1 + ((i + 1) % n));
}
const SHADE = hex(0x8f8470);

/** A head of reef: a hump of old coral, grown all over with living ones. */
function bommie(p: Piece, rng: RNG, s: number, d: number, r: number, h: number, rich: number): void {
  const g = p.solid, at = p.on(s, d, -0.3);
  foot(p, s, d, r * 1.25, SHADE);
  const tint = STONE.clone().lerp(REEF[Math.floor(rng.next() * REEF.length)], 0.3);
  const on = rock(g, at, r, h, rng, tint, tint.clone().lerp(CREAM, 0.25), KIND.CORAL, 0.26);
  // Knobs all over it in drifts of one colour, so no rock is bare; then the ones with a shape of their own.
  const drift = [0, 1, 2].map(() => REEF[Math.floor(rng.next() * REEF.length)]);
  const m = Math.round((rich < 0.6 ? 20 : 44) * Math.min(2, r / 2));
  for (let i = 0; i < m; i++) {
    const a = i * 2.39996, e = 0.25 + 1.15 * Math.sqrt((i + 0.5) / m), z = rng.range(0.24, 0.6) * (0.5 + r * 0.34);
    const c = drift[Math.floor(plan01(p, at[0] + Math.cos(a) * e * r, at[2] + Math.sin(a) * e * r) * 3)];
    const q = on(e, a);
    knob(g, [q[0], q[1] - z * 0.35, q[2]], z, z * rng.range(0.6, 1.1), c, c.clone().lerp(CREAM, 0.35));
  }
  const n = Math.round(rich < 0.6 ? 3 : rich * (4 + r * 3));
  const a0 = rng.range(0, 6);
  for (let i = 0; i < n; i++) {
    // (More on the side that faces the road.)
    const a = a0 + i * 2.4, e = Math.pow(rng.next(), 0.7) * 1.25;
    const q = on(e, a);
    (q as [number, number, number])[1] -= 0.12;
    const c = REEF[Math.floor(rng.next() * REEF.length)], k = rng.next(), z = rng.range(0.55, 1) * Math.min(1.5, 0.45 + r * 0.24);
    if (k < 0.2) brain(g, q, z * 0.62, rng, c);
    else if (k < 0.36) table(g, q, z * 1.05, z * 0.75, rng, c);
    else if (k < 0.54) horn(g, q, z * 1.25, rng, c, 1);
    else if (k < 0.72) fan(g, q, z * 1.5, p.yaw(s) + rng.range(-0.5, 0.5), rng, c);
    else if (k < 0.88) pipes(g, q, z * 1.1, rng, c);
    else anemone(g, q, z * 0.6, rng, c);
  }
}

const plan01 = (p: Piece, x: number, z: number) => Math.min(0.999, Math.max(0, (p.plan.noise(x / 2.2 + 400, z / 2.2) - 0.2) / 0.6));
function posts(p: Piece): void {
  const { plan, solid } = p;
  for (let k = Math.ceil(p.s0 / ROPE.STEP); k * ROPE.STEP < p.s1; k++) {
    const s = k * ROPE.STEP;
    if (!roped(plan, s)) continue;
    const rng = p.rng(4000 + k);
    const wet = s > SHORE + 6;
    const lean = rng.range(-0.1, 0.1), top = p.at(s, ROPE.D, ROPE.Y + 0.16);
    const c = wet ? WOOD.clone().lerp(MOSS, 0.4) : WOOD;
    solid.bar(p.at(s + lean, ROPE.D + 0.05, -0.6), top, 0.085, c, 7, 0.07);
    if (wet && rng.chance(0.6)) {
      const q = p.at(s, ROPE.D - 0.03, rng.range(0.1, 0.5));
      rng.chance(0.5) ? grass(solid, q, 0.4, 5, 0.08, rng, WEED) : rock(solid, q, 0.16, 0.14, rng, REEF[k % REEF.length], CREAM, KIND.CORAL, 0.2);
    }
    if (!roped(plan, s + ROPE.STEP)) continue;
    const n = 8;
    let prev: V3 = p.at(s, ROPE.D, ROPE.Y);
    for (let i = 1; i <= n; i++) {
      const q = s + (i / n) * ROPE.STEP, e = p.at(q, ROPE.D, i === n ? ROPE.Y : ropeY(q));
      solid.bar(prev, e, 0.032, ROPE_C, 5);
      // Net floats: glass balls that hold it up in the water.
      if (wet && (i === 3 || i === 6)) {
        const f = p.at(q, ROPE.D, ropeY(q) + 0.12);
        skin(solid, 4, 8, (u, v) => {
          const a = u * Math.PI, b = v * Math.PI * 2;
          return [f[0] + Math.sin(a) * Math.cos(b) * 0.12, f[1] + Math.cos(a) * 0.12, f[2] + Math.sin(a) * Math.sin(b) * 0.12];
        }, () => (k % 2 ? hex(0x4fc0a8) : hex(0xf0843c)), KIND.CORAL, () => [2, 0]);
      }
      prev = e;
    }
  }
}
const ROPE_C = hex(0xd8bc88);

// ---- The beach ----
function palm(p: Piece, rng: RNG, s: number, d: number, h: number): void {
  const g = p.solid, b = p.on(s, d, -0.2), a = rng.range(0, 6), L = h * rng.range(0.15, 0.4);
  const at = (u: number): V3 => [b[0] + Math.cos(a) * L * u * u, b[1] + h * u, b[2] + Math.sin(a) * L * u * u];
  const bark = hex(0xb09468), dark = hex(0x8a7048);
  tube(g, Array.from({ length: 9 }, (_, i) => at(i / 8)), (u) => 0.24 - 0.1 * u, 7, (u) => (Math.round(u * 8) % 2 ? bark : dark), KIND.ROCK);
  const t = at(1), n = 11;
  for (let i = 0; i < n; i++) {
    const q = (i / n) * Math.PI * 2 + rng.range(-0.2, 0.2), len = rng.range(2.6, 3.6), up = rng.range(0.1, 0.9), ph = rng.range(0, 6), gr = hex(i % 3 ? 0x5f9c3c : 0x8ab84c);
    skin(g, 5, 2, (u, v) => {
      const o = u * len, w = Math.sin(Math.PI * Math.min(1, u * 0.9 + 0.08)) * 0.42 * (v - 0.5) * 2;
      return [t[0] + Math.cos(q) * o - Math.sin(q) * w, t[1] + up * o * 0.7 - o * o * 0.2 - Math.abs(w) * 0.5, t[2] + Math.sin(q) * o + Math.cos(q) * w];
    }, (u, v) => (v === 0.5 ? gr.clone().multiplyScalar(1.25) : gr), KIND.SWAY, (u) => [u * u * 0.35, ph], false);
  }
  for (let i = 0; i < 4; i++) rock(g, [t[0] + Math.cos(i * 1.6) * 0.2, t[1] - 0.25, t[2] + Math.sin(i * 1.6) * 0.2], 0.15, 0.17, rng, dark, bark);
}
/** A lighthouse out on the point: the last thing on land, and seen again from under the water's edge. */
function lighthouse(p: Piece, s: number, d: number): void {
  const g = p.solid, b = p.on(s, d, -1), rng = p.rng(5);
  rock(g, b, 9, 5, rng, hex(0x8c8478), hex(0xb8ac94));
  rock(g, [b[0] + 7, b[1], b[2] + 5], 5, 3, rng, hex(0x8c8478), hex(0xb8ac94));
  const y = b[1] + 4.2, R = hex(0xd8503c), W = hex(0xf6f0e2);
  for (let i = 0; i < 6; i++) g.lathe(b[0], y + i * 2.6, b[2], [[2.1 - i * 0.17, 0], [2.1 - (i + 1) * 0.17, 2.6]], 14, i % 2 ? R : W);
  g.lathe(b[0], y + 15.6, b[2], [[1.7, 0], [1.7, 0.25], [0.9, 0.25], [0.9, 1.7], [1.35, 1.7], [0.05, 2.9]], 12, (t) => (t < 0.35 ? hex(0x3c4450) : t < 0.7 ? hex(0xfff0b0) : R));
}
function boat(p: Piece, rng: RNG, s: number, d: number, c: THREE.Color, sail: boolean): void {
  // (It rides at the surface: seen from the beach as a boat, from below as a hull.)
  const y0 = p.top(s) + p.route.roadY(s);
  const at = p.at(s, d, 0), ph = rng.range(0, 6), L = sail ? 4.4 : 2.6, h = p.yaw(s) + rng.range(-0.7, 0.7);
  const g = new Solid(), G = new Glow();
  skin(g, 8, 6, (u, v) => {
    const x = (u - 0.5) * 2, w = Math.sqrt(Math.max(0, 1 - Math.pow(Math.abs(x), 2.6))) * L * 0.2, a = v * Math.PI;
    return [x * L * 0.5, 0.42 + 0.14 * x * x - Math.sin(a) * L * 0.17 * Math.sqrt(Math.max(0, 1 - x * x * 0.8)), Math.cos(a) * w];
  }, (_, v) => (v > 0.2 && v < 0.8 ? c : hex(0xf4ecd8)), KIND.ROCK, () => [0, 0], false);
  if (sail) {
    g.bar([0.3, 0.2, 0], [0.3, 6, 0], 0.05, WOOD, 5);
    g.face3([0.2, 0.9, 0], [-2, 0.95, 0.25], [0.25, 5.8, 0], hex(0xfff6e4));
    g.face3([0.4, 0.9, 0], [2, 0.8, -0.2], [0.35, 5, 0], c);
    g.box(0.3, -1.4, 0, 0.7, 1, 0.08, 0, WOOD);
  }
  p.movers.push({ id: 'boat', solid: g, glow: G, mirror: false, at: (t, o) => ((o.x = at[0]), (o.y = y0 + 0.08 * Math.sin(t * 0.9 + ph)), (o.z = at[2]), (o.yaw = h + 0.05 * Math.sin(t * 0.3 + ph)), (o.roll = 0.07 * Math.sin(t * 0.8 + ph)), (o.pitch = 0.03 * Math.sin(t * 0.63 + ph))) });
}

/** Small growth on the sand right by the road, all along the bottom of the sea: the nearest thing the window shows. */
export const verge: Part = function* (p) {
  const { plan, solid } = p;
  const rng = p.rng(900);
  for (let i = 0; i < 95; i++) {
    const s = rng.range(p.s0, p.s1), d = rng.range(4.75, 8.5), kind = plan.placeAt(s).kind;
    if (s < SHORE + 70 || plan.noise(s / 6 + 30, d / 3) < 0.45) continue;
    const at = p.on(s, d, 0), k = rng.next(), z = rng.range(0.1, 0.26);
    const c = REEF[Math.floor(plan01(p, s, d) * 8.9)];
    if (k < 0.4) grass(solid, at, rng.range(0.25, 0.65), 6, 0.3, rng, kind === 'jelly' ? hex(0x7a6cc0) : i % 3 ? WEED : hex(0x8ab05c));
    else if (k < 0.75) knob(solid, at, z, z * rng.range(0.7, 2), kind === 'coral' || kind === 'edge' ? c : c.clone().lerp(STONE, 0.55), CREAM);
    else if (k < 0.95) rock(solid, p.on(s, d, -0.03), z * 1.2, z, rng, STONE, CREAM);
    else star(solid, p.on(s, d, 0.05), z, rng, c);
  }
};
export const beach: Part = function* (p) {
  const { plan, solid } = p;
  posts(p);
  yield;
  if (p.s0 >= 440) return;
  const rng = p.rng(100);
  const dry = (s: number, d: number) => s + bay(d) < SHORE - 8;
  for (let i = 0; i < 46; i++) {
    const s = rng.range(p.s0, p.s1), left = rng.chance(0.55), d = left ? -rng.range(7.5, 46) : rng.range(6, 70);
    if (!dry(s, d)) continue;
    const z = rng.range(0.5, 1);
    if (left || rng.chance(0.35)) grass(solid, p.on(s, d), z, 7, 0.4, rng, hex(0xb4b464), 0.22);
    else if (rng.chance(0.5)) star(solid, p.on(s, d, 0.05), rng.range(0.12, 0.2), rng, ORANGE);
    else rock(solid, p.on(s, d, -0.05), rng.range(0.1, 0.45), rng.range(0.1, 0.35), rng, hex(0xb0a48c), CREAM);
  }
  yield;
  if (p.i < 3) for (let i = 0; i < 4; i++) {
    const s = rng.range(p.s0, p.s1), d = i < 3 ? -rng.range(10, 34) : rng.range(26, 60);
    if (dry(s, d)) palm(p, rng, s, d, rng.range(6, 9));
    yield;
  }
  if (p.i === 1) lighthouse(p, 150, 122);
  yield;
  if (p.i === 3) boat(p, rng, 300, 13, hex(0x3f8fb8), false), boat(p, rng, 316, 64, hex(0xd8503c), true);
  if (p.i === 4) boat(p, rng, 372, 34, hex(0xe8b03c), true), boat(p, rng, 385, 120, hex(0x4f9c8c), true);
  yield;
  // Under water, before the reef: sea grass, shells, the first fish.
  for (let i = 0; i < 90; i++) {
    const s = rng.range(p.s0, p.s1), d = rng.chance(0.3) ? -rng.range(7, 40) : rng.range(4.8, 46) ;
    if (s + bay(d) < SHORE + 26) continue;
    const patch = plan.noise(s / 13 + 40, d / 11);
    if (patch > 0.52) grass(solid, p.on(s, d), rng.range(0.5, 1.1), 9, 0.7, rng, i % 3 ? WEED : hex(0x86b45c));
    else if (i % 5 === 0) star(solid, p.on(s, d, 0.06), rng.range(0.15, 0.3), rng, i % 2 ? ORANGE : PINK);
    else if (i % 5 === 1) rock(solid, p.on(s, d, -0.1), rng.range(0.2, 0.9), rng.range(0.2, 0.7), rng, STONE, CREAM);
    if (i % 24 === 23) yield;
  }
  if (p.s0 >= 240) for (let i = 0; i < 2; i++) shoal(p, rng, rng.range(p.s0, p.s1), rng.range(9, 20), rng.range(1.2, 2.4), 34, { coat: i ? 5 : 0 });
  if (p.s0 >= 240) for (let i = 0; i < 3; i++) rays(p, rng, rng.range(p.s0, p.s1), rng.range(8, 34));
};

/** How much of a kind of place there is over a piece (0: skip it). */
const has = (p: Piece, k: PlaceKind) => Math.max(p.plan.amount(p.s0, k), p.plan.amount((p.s0 + p.s1) / 2, k), p.plan.amount(p.s1, k));

// ---- The coral gardens ----
export const coral: Part = function* (p) {
  const { plan, solid } = p;
  if (has(p, 'coral') <= 0) return;
  const rng = p.rng(200);
  const here = (s: number) => rng.next() < plan.amount(s, 'coral') * 1.6;
  // The reef proper: great heads of it, from the middle distance back to where the water hides them.
  for (let i = 0; i < 19; i++) {
    const s = rng.range(p.s0, p.s1), far = i > 9, left = i % 5 === 4;
    const d = left ? -rng.range(12, 46) : far ? rng.range(34, 88) : rng.range(13, 34);
    if (!here(s)) continue;
    const r = far ? rng.range(3.4, 6.5) : rng.range(1.6, 3.6);
    bommie(p, rng, s, d, r, Math.min(p.top(s) - 3, r * rng.range(0.8, 1.35)), far ? 0.45 : 1);
    if (rng.chance(far ? 0.3 : 0.65)) shoal(p, rng, s, d, r + 1, far ? 40 : 30 + Math.floor(rng.next() * 34), { across: r + 3 });
    yield;
  }
  // By the road: low gardens the window looks straight into.
  for (let i = 0; i < 34; i++) {
    const s = p.s0 + ((i + rng.next()) / 34) * 80, d = rng.range(5, 11) * (i % 7 === 6 ? -1.5 : 1);
    if (!here(s)) continue;
    const k = rng.next(), c = REEF[Math.floor(rng.next() * REEF.length)], z = rng.range(0.6, 1.15), at = p.on(s, d, -0.05);
    if (d > 0 && d < 8 && k < 0.34) {
      // An anemone on its own rock, as high as the hand.
      const r = rng.range(0.5, 0.7), h = 0.95 - (at[1] - p.at(s, 0, 0)[1]);
      foot(p, s, d, r * 1.5, SHADE);
      rock(solid, at, r, h, rng, STONE, CREAM, KIND.CORAL, 0.2);
      const q: V3 = [at[0], at[1] + h * 0.97, at[2]];
      anemone(solid, q, 0.42, rng, i % 2 ? PINK : i % 3 ? LILAC : LIME);
      p.thing('anemone', s, [q[0], q[1] + 0.35, q[2]], i);
      horn(solid, [at[0] + r, at[1], at[2] + r * 0.5], 0.7, rng, c, 1);
    } else {
      foot(p, s, d, z, SHADE);
      if (k < 0.45) brain(solid, at, z * 0.8, rng, c);
      else if (k < 0.58) table(solid, at, z * 1.2, z, rng, c);
      else if (k < 0.76) horn(solid, at, z * 1.3, rng, c);
      else if (k < 0.88) fan(solid, at, z * 1.6, p.yaw(s) + rng.range(-0.4, 0.4), rng, c), pipes(solid, [at[0] + 0.5, at[1], at[2]], z, rng, REEF[(i + 3) % 9]);
      else if (k < 0.94) pipes(solid, at, z * 1.2, rng, c);
      else clam(solid, at, z * 0.55, rng.range(0, 6), CREAM, TEAL), vent(p, p.on(s, d, 0.4), s, 9, 0.035);
    }
    if (i % 6 === 5) yield;
  }
  for (let i = 0; i < 150; i++) {
    // (Drifts of small coral over the sand, thick in some places, none in others.)
    const s = rng.range(p.s0, p.s1), d = rng.chance(0.25) ? -rng.range(7, 30) : 4.7 + 22 * Math.pow(rng.next(), 1.6);
    if (!here(s) || plan.noise(s / 8 + 70, d / 7) < 0.46) continue;
    const c = REEF[Math.floor(plan01(p, s / 2, d / 2) * 8.9)], z = rng.range(0.12, 0.34);
    knob(solid, p.on(s, d, 0), z, z * rng.range(0.8, 1.8), c, c.clone().lerp(CREAM, 0.35));
  }
  for (let i = 0; i < 70; i++) {
    const s = rng.range(p.s0, p.s1), d = rng.chance(0.25) ? -rng.range(7, 30) : rng.range(4.6, 30);
    if (!here(s)) continue;
    if (i % 4 === 0) rock(solid, p.on(s, d, -0.06), rng.range(0.12, 0.4), rng.range(0.1, 0.3), rng, REEF[i % 9].clone().lerp(CREAM, 0.4), CREAM, KIND.CORAL, 0.2);
    else if (i % 9 === 1) star(solid, p.on(s, d, 0.06), rng.range(0.14, 0.26), rng, i % 2 ? RED : GOLD);
    else if (plan.noise(s / 9, d / 8) > 0.5) grass(solid, p.on(s, d), rng.range(0.35, 0.8), 7, 0.5, rng, WEED);
  }
  yield;
  for (let i = 0; i < 5; i++) {
    const s = rng.range(p.s0, p.s1);
    if (here(s)) shoal(p, rng, s, rng.range(6.5, 14), rng.range(1.2, 3), 26 + Math.floor(rng.next() * 30), { along: rng.range(8, 15) });
  }
  // A great silver school high over the reef.
  if (p.i % 2 === 0 && here(p.s0 + 40)) shoal(p, rng, p.s0 + 40, 30, 6.5, 130, { coat: 5, along: 26, across: 14, up: 1.5, speed: 0.09, room: 0.75, size: 0.5 });
  for (let i = 0; i < 4; i++) rays(p, rng, rng.range(p.s0, p.s1), rng.range(7, 44));
  bubbles(p, rng, 'coral', 3);
};

/** Columns of bubbles by the road, for the hand to go through, and further off. */
function bubbles(p: Piece, rng: RNG, k: PlaceKind, n: number): void {
  for (let i = 0; i < n; i++) {
    const s = rng.range(p.s0, p.s1), near = i % 2 === 0, d = near ? rng.range(4.4, 5.2) : rng.range(12, 40);
    if (p.plan.amount(s, k) < 0.6) continue;
    const at = p.on(s, d, 0.05);
    rock(p.solid, p.on(s, d + 0.3, -0.15), 0.4, 0.35, rng, STONE, CREAM);
    vent(p, at, s, near ? 34 : 26, near ? 0.07 : 0.11);
    if (near) p.thing('bubble', s, [at[0], p.at(s, 0, 1.15)[1], at[2]], i);
  }
}

// ---- The kelp forest ----
export const forest: Part = function* (p) {
  const { plan, solid } = p;
  if (has(p, 'kelp') <= 0) return;
  const rng = p.rng(300);
  for (let i = 0; i < 170; i++) {
    const s = rng.range(p.s0, p.s1), near = i < 20;
    const d = near ? rng.range(4.9, 7.6) : i % 4 === 0 ? -rng.range(7.5, 40) : 7 + Math.pow(rng.next(), 1.4) * 62;
    // (In groves, with glades of light between them.)
    const grove = plan.noise(s / 24 + 11, d / 20 + 7);
    if (rng.next() > plan.amount(s, 'kelp') * 1.5 || (!near && grove < 0.43)) continue;
    const at = p.on(s, d, -0.1), h = (p.top(s) - (at[1] - p.at(s, 0, 0)[1])) * rng.range(0.62, 1.04);
    const c = KELP.clone().lerp(WEED, rng.next() * 0.35);
    kelp(solid, at, h, rng, c, KELP2, near ? 0.99 : Math.abs(d) > 34 ? 0.42 : 0.72);
    if (i % 3 === 0) rock(solid, p.on(s, d, -0.15), rng.range(0.4, 0.9), rng.range(0.3, 0.7), rng, STONE, MOSS);
    if (near) p.thing('kelp', s, [at[0], p.at(s, 0, 1.3)[1], at[2]], i);
    if (i % 10 === 9) yield;
  }
  for (let i = 0; i < 40; i++) {
    const s = rng.range(p.s0, p.s1), d = rng.chance(0.25) ? -rng.range(7, 30) : rng.range(4.8, 34);
    if (rng.next() > plan.amount(s, 'kelp')) continue;
    if (i % 4 === 0) rock(solid, p.on(s, d, -0.2), rng.range(0.5, 2.1), rng.range(0.4, 1.6), rng, SLATE, MOSS);
    else if (i % 7 === 1) star(solid, p.on(s, d, 0.06), 0.25, rng, i % 2 ? PLUM : ORANGE);
    else grass(solid, p.on(s, d), rng.range(0.6, 1.3), 9, 0.6, rng, i % 2 ? WEED : hex(0x9a4c48));
  }
  yield;
  if (rng.next() < plan.amount(p.s0 + 40, 'kelp')) {
    for (let i = 0; i < 3; i++) shoal(p, rng, rng.range(p.s0, p.s1), rng.range(8, 26), rng.range(1.5, 6), 44, { coat: [1, 5, 0][i], across: rng.range(3, 6) });
    for (let i = 0; i < 6; i++) rays(p, rng, rng.range(p.s0, p.s1), rng.range(6, 40) * (i % 5 ? 1 : -1), 1.7);
  }
  bubbles(p, rng, 'kelp', 2);
};

// ---- The lip of the drop: colour along the very edge, then nothing but blue ----
export const lip: Part = function* (p) {
  const { plan, solid } = p;
  if (has(p, 'edge') <= 0) return;
  const rng = p.rng(400);
  for (let i = 0; i < 44; i++) {
    const s = p.s0 + ((i + rng.next()) / 44) * 80;
    if (rng.next() > plan.amount(s, 'edge') * 1.4) continue;
    const c = REEF[Math.floor(rng.next() * REEF.length)], z = rng.range(0.45, 0.95), d = i % 4 === 3 ? -rng.range(8, 26) : rng.range(5.3, 9.5), at = p.on(s, d, -0.12), k = rng.next();
    if (d < 0) bommie(p, rng, s, d, z * 2.4, z * 2.6, 0.7);
    else if (k < 0.3) fan(solid, at, z * 1.35, p.yaw(s) + rng.range(-0.6, 0.6), rng, rng.chance(0.5) ? PINK : PLUM);
    else if (k < 0.5) horn(solid, at, z, rng, c, 1);
    else if (k < 0.66) brain(solid, at, z * 0.7, rng, c);
    else if (k < 0.8) pipes(solid, at, z, rng, c);
    else if (k < 0.9) anemone(solid, p.on(s, 5.2, 0), 0.4, rng, c);
    else table(solid, at, z, z * 0.7, rng, c);
    if (i % 8 === 7) yield;
  }
  yield;
  // Far out: stacks of rock standing up from the deep, blue on blue.
  if (p.i % 3 === 0 && plan.amount(p.s0 + 40, 'edge') > 0.8) {
    const s = p.s0 + 40, d = rng.range(105, 150);
    const at = p.at(s, d, -34);
    rock(solid, at, rng.range(13, 22), 34 + rng.range(-8, 7), rng, SLATE, hex(0x8c90a0), KIND.ROCK, 0.3);
    shoal(p, rng, s, 40, 0, 120, { home: p.at(s, d - 26, 0), coat: 5, along: 22, across: 12, up: 5, size: 0.8, room: 1.2, speed: 0.08 });
  }
  if (plan.amount(p.s0 + 40, 'edge') > 0.7) {
    // A wall of silver fish turning over the drop.
    if (p.i % 2) shoal(p, rng, p.s0 + 40, 26, 0, 190, { home: p.at(p.s0 + 40, 27, -1.5), coat: 5, along: 17, across: 9, up: 4, size: 0.46, room: 0.6, speed: 0.13 });
    shoal(p, rng, p.s0 + 20, 8, 1.4, 40, { home: p.at(p.s0 + 20, 9.5, 0.9), across: 2.5 });
    for (let i = 0; i < 3; i++) {
      const s = rng.range(p.s0, p.s1), b = p.at(s, rng.range(14, 50), -22), a = p.at(s + 9, 60, 0);
      p.glow.shaft([b[0] + (a[0] - b[0]) * 0.3, p.top(s) + p.route.roadY(s) - 0.2, b[2] + (a[2] - b[2]) * 0.3], b, 1, 4.5, hex(0xa8dcf4), 0.13);
    }
  }
  bubbles(p, rng, 'edge', 1);
};

// ---- The jelly lights: a deep valley at dusk ----
export const deep: Part = function* (p) {
  const { plan, solid, glow } = p;
  if (has(p, 'jelly') <= 0) return;
  const rng = p.rng(500);
  const GLOWS = [hex(0xff8ad0), hex(0x7fd8ff), hex(0xb49aff), hex(0xffc48a), hex(0x8affd8)];
  for (let i = 0; i < 46; i++) {
    const s = rng.range(p.s0, p.s1);
    if (rng.next() > plan.amount(s, 'jelly') * 1.2) continue;
    const near = i < 9, d = near ? rng.range(6.5, 13) : i % 6 === 5 ? -rng.range(9, 40) : rng.range(14, 95), size = near ? rng.range(0.35, 0.7) : rng.range(0.7, 2.6);
    const y = near ? rng.range(1.2, 3.2) : rng.range(2.5, 17);
    p.jellies.push({ at: p.on(s, d, y + Math.max(0, d > 0 ? 3 : 0)), up: near ? 0.5 : 2, size, c: GLOWS[i % 5], phase: rng.range(0, 60) });
  }
  yield;
  for (let i = 0; i < 40; i++) {
    const s = rng.range(p.s0, p.s1), d = rng.chance(0.25) ? -rng.range(7.5, 34) : rng.range(5.4, 40);
    if (rng.next() > plan.amount(s, 'jelly')) continue;
    const at = p.on(s, d, -0.1), c = GLOWS[i % 5];
    if (i % 5 === 0) rock(solid, p.on(s, d, -0.4), rng.range(0.8, 3), rng.range(0.7, 3), rng, SLATE, hex(0x8a84a8));
    else if (i % 5 < 3) {
      // Sea pens: a glowing plume on a stalk.
      const h = rng.range(0.6, 1.3), ph = rng.range(0, 6), yaw = rng.range(0, 3);
      skin(solid, 5, 2, (u, v) => {
        const w = Math.sin(Math.PI * Math.min(1, u * 0.95)) * 0.2 * h * (v - 0.5) * 2;
        return [at[0] + Math.cos(yaw) * w, at[1] + u * h, at[2] + Math.sin(yaw) * w];
      }, () => c, KIND.SWAY, (u) => [u * u * h * 0.25, ph], false, 0.75);
      glow.dot(at[0], at[1] + h * 0.6, at[2], h * 1.2, c, 0.28, 0, ph, 0.4, 0.05, 0.1);
    } else pipes(solid, at, rng.range(0.5, 1), rng, PLUM);
    if (i % 12 === 11) yield;
  }
  for (let i = 0; i < 26; i++) {
    const s = rng.range(p.s0, p.s1), q = p.on(s, rng.range(6, 50), rng.range(0.5, 9));
    if (rng.next() < plan.amount(s, 'jelly')) glow.dot(q[0], q[1], q[2], rng.range(0.05, 0.1), GLOWS[i % 5], 0.9, 1, rng.range(0, 6), 0.5, 1.2, 0.5);
  }
};
