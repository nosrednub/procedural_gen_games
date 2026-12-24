// Under the sea: what people built, long ago. The sunken city stands in terraces down the slope beyond the
// child's window, its palace and towers seen from far off; a balustrade runs along the road; fish go in and out
// of the windows. Later on, an old ship lies on her side with her lanterns still alight and an octopus at home.
import * as THREE from 'three';
import type { RNG } from '../../engine/rng';
import { smoothstep } from '../../engine/rng';
import type { V3 } from './trip-geo';
import { brain, fan, grass, hex, horn, knob, rock, skin, tube } from './trip-sea-grow';
import { KIND } from './trip-sea-mat';
import { rays, shoal, vent } from './trip-sea-reef';
import type { Part, Piece } from './trip-sea-piece';
import type { Place, SeaPlan } from './trip-sea-plan';

const MARBLE = hex(0xe6dcc4), PALE = hex(0xf4ecd8), WORN = hex(0xb8b4a0), ROOF = hex(0xc87a58), GREEN = hex(0x5fa894), DARK = hex(0x1c3a4c), GILT = hex(0xe8b84a), WEED = hex(0x5f9a4c), MOSS = hex(0x7f9a68);
const TAU = Math.PI * 2;

/** The balustrade along the road through the city: how far out, how high its rail is. */
export const RAIL = { D: 4.3, Y: 1.08, STEP: 8 };
export function railed(plan: SeaPlan, s: number): boolean {
  const p = plan.placeAt(s);
  if (p.kind !== 'city' || s < p.s0 + 130 || s > p.s1 - 110) return false;
  // (Whole runs of it, with gaps where it has fallen.)
  const k = Math.floor((s - p.s0) / RAIL.STEP);
  return k % 17 !== 9 && k % 17 !== 10;
}

function column(p: Piece, at: V3, r: number, h: number, broken: boolean, c = MARBLE): void {
  const g = p.solid;
  g.lathe(at[0], at[1], at[2], [[r * 1.5, 0], [r * 1.5, r * 0.5], [r * 1.05, r * 0.7], [r, h * 0.4], [r * 0.84, broken ? h : h - r * 0.8]], 9, c, 0, (i, a) => (i === 4 && broken ? 1 : 1 + 0.03 * Math.cos(a * 9)));
  if (broken) {
    g.vert(at[0], at[1] + h, at[2], 0, 1, 0, WORN, 0, 0, 0, 0, KIND.ROCK);
    const b = g.count - 1;
    for (let k = 0; k < 9; k++) g.tri(b, b - 9 + ((k + 1) % 9), b - 9 + k);
    knob(g, [at[0] + r * 0.4, at[1] + h, at[2]], r * 0.5, r * 0.6, hex(0xf0708c), hex(0xf4b8b0));
  } else g.box(at[0], at[1] + h - r * 0.8, at[2], r * 2.7, r * 0.8, r * 2.7, 0, PALE);
}
/** A dark window or door on a wall: `at` its foot's middle, its flat side along `yaw`. */
function hole(p: Piece, x: number, y: number, z: number, w: number, h: number, yaw: number, out: number): void {
  const c = Math.cos(yaw), s = Math.sin(yaw), ox = -s * out, oz = c * out;
  const q = (a: number, b: number): V3 => [x + c * a + ox, y + b, z + s * a + oz];
  const g = p.solid, b = g.count, n = 7;
  const v = (P: V3) => g.vert(P[0], P[1], P[2], ox, 0, oz, DARK, 0, 2, 0, 0, KIND.CORAL);
  v(q(0, h * 0.5)), v(q(-w / 2, 0)), v(q(w / 2, 0));
  for (let i = 0; i <= n; i++) v(q(Math.cos((i / n) * Math.PI) * w * 0.5, h - w * 0.5 + Math.sin((i / n) * Math.PI) * w * 0.5));
  for (let i = 1; i < n + 3; i++) g.tri(b, b + i, b + (i === n + 2 ? 1 : i + 1));
}
interface Made {
  /** A window a shoal can live in. */
  window: V3;
}
/** A house: walls, a door and windows toward the road, sometimes a porch of columns, a roof (or none left). */
function house(p: Piece, rng: RNG, s: number, d: number, w: number, h: number, l: number, sink: number): Made {
  const g = p.solid, yaw = p.yaw(s), at = p.on(s, d, -sink), H = h + sink;
  const c = [MARBLE, PALE, hex(0xe0c8a8), hex(0xd4d8c8)][Math.floor(rng.next() * 4)];
  const open = rng.chance(0.3);
  g.box(at[0], at[1], at[2], w, H, l, yaw, c, open ? DARK : c);
  g.box(at[0], at[1] + H, at[2], w + 0.5, 0.35, l + 0.5, yaw, PALE, open ? DARK : PALE);
  // The side to the road is the one at -d: across is (-sin, cos).
  const nx = Math.sin(yaw), nz = -Math.cos(yaw), cx = Math.cos(yaw), cz = Math.sin(yaw);
  const face = (a: number, y: number): V3 => [at[0] + nx * (l / 2) + cx * a, at[1] + sink + y, at[2] + nz * (l / 2) + cz * a];
  const n = Math.max(2, Math.round(w / 2.6)), floors = Math.max(1, Math.floor(h / 3.4));
  for (let f = 0; f < floors; f++) for (let i = 0; i < n; i++) {
    const q = face(((i + 0.5) / n - 0.5) * w * 0.9, 0.7 + f * 3.4);
    hole(p, q[0], q[1] - (f === 0 && i === (n >> 1) ? 0.7 : 0), q[2], 1.05, f === 0 && i === (n >> 1) ? 2.5 : 1.7, yaw + Math.PI, 0.05);
  }
  if (rng.chance(0.55) && !open) {
    // A pitched roof of tiles, or a small dome.
    const y = at[1] + H + 0.35;
    if (rng.chance(0.6)) {
      const R = (a: number, b: number, up: number): V3 => [at[0] + cx * a * (w / 2 + 0.4) - nx * b * (l / 2 + 0.4), y + up, at[2] + cz * a * (w / 2 + 0.4) - nz * b * (l / 2 + 0.4)];
      const t = l * 0.3, e = [R(-1, -1, 0), R(1, -1, 0), R(1, 0, t), R(-1, 0, t), R(-1, 1, 0), R(1, 1, 0)];
      const red = ROOF.clone().lerp(GREEN, rng.next() * 0.5);
      g.quad(e[1], e[0], e[3], e[2], red), g.quad(e[4], e[5], e[2], e[3], red);
      g.face3(e[0], e[4], e[3], PALE), g.face3(e[5], e[1], e[2], PALE);
    } else dome(p, [at[0], y, at[2]], Math.min(w, l) * 0.42, rng.chance(0.5) ? GREEN : ROOF);
  }
  if (rng.chance(0.5)) for (let i = 0; i < 4; i++) {
    const a = ((i + 0.5) / 4 - 0.5) * w * 0.96, q = face(a, -0.4);
    column(p, [q[0] + nx * 1.7, q[1], q[2] + nz * 1.7], 0.3, Math.min(4.4, h * 0.9) * (rng.chance(0.3) ? rng.range(0.4, 0.8) : 1), rng.chance(0.35));
  }
  // What has settled on it.
  for (let i = 0; i < 5; i++) knob(g, [at[0] + rng.range(-w, w) * 0.45, at[1] + H + 0.3, at[2] + rng.range(-l, l) * 0.35], rng.range(0.2, 0.5), rng.range(0.2, 0.6), i % 2 ? hex(0xc49ae0) : hex(0xf58a3c), PALE);
  return { window: face(((0.5 + (n > 2 ? 1 : 0)) / n - 0.5) * w * 0.9, 1.6 + (floors - 1) * 3.4) };
}
function dome(p: Piece, at: V3, r: number, c: THREE.Color): void {
  const lit = c.clone().lerp(PALE, 0.25);
  p.solid.lathe(at[0], at[1], at[2], [[r * 1.04, 0], [r, r * 0.3], [r * 0.9, r * 0.6], [r * 0.66, r * 0.9], [r * 0.34, r * 1.1], [r * 0.08, r * 1.18], [r * 0.06, r * 1.5], [0.01, r * 1.55]], 14, (t) => (t > 0.8 ? GILT : t > 0.5 ? lit : c));
}
function tower(p: Piece, rng: RNG, s: number, d: number, r: number, h: number, cap: number): V3 {
  const g = p.solid, at = p.on(s, d, -1.5), yaw = p.yaw(s), H = h + 1.5;
  g.lathe(at[0], at[1], at[2], [[r * 1.25, 0], [r * 1.2, 2.2], [r, 2.6], [r * 0.9, H * 0.6], [r * 0.86, H - 1], [r * 1.16, H - 0.7], [r * 1.16, H]], 12, (t) => (t > 0.75 ? PALE : MARBLE));
  for (let k = 0; k < Math.floor(h / 4); k++) for (const a of [-0.6, 0.35]) {
    const b = yaw - Math.PI / 2 + a, q = r * 0.96;
    hole(p, at[0] + Math.cos(b) * q, at[1] + 3.4 + k * 3.7, at[2] + Math.sin(b) * q, 0.8, 1.9, b + Math.PI / 2 + Math.PI, 0.06);
  }
  const top: V3 = [at[0], at[1] + H, at[2]];
  if (cap > 0.3) {
    for (let i = 0; i < 6; i++) g.bar([top[0] + Math.cos((i / 6) * TAU) * r * 0.85, top[1], top[2] + Math.sin((i / 6) * TAU) * r * 0.85], [top[0] + Math.cos((i / 6) * TAU) * r * 0.85, top[1] + r * 1.2, top[2] + Math.sin((i / 6) * TAU) * r * 0.85], 0.16, PALE, 6);
    dome(p, [top[0], top[1] + r * 1.2, top[2]], r * 1.05, rng.chance(0.5) ? GREEN : ROOF);
  }
  return [at[0] + Math.sin(yaw) * r, at[1] + 5, at[2] - Math.cos(yaw) * r];
}
/** An arch over the road: two piers and a span well over the car. */
function arch(p: Piece, rng: RNG, s: number): void {
  const g = p.solid, yaw = p.yaw(s), l = -8.6, r = 6, H = 6.4;
  for (const d of [l, r]) {
    const q = p.on(s, d, -1);
    g.box(q[0], q[1], q[2], 2.2, H + 1, 1.7, yaw, MARBLE);
    g.box(q[0], q[1] + H + 1, q[2], 2.6, 0.45, 2.1, yaw, PALE);
    grass(g, p.on(s + 1.4, d, 0), 0.9, 7, 0.4, rng, WEED);
  }
  // The span: blocks set round a half circle.
  const n = 13, R = (r - l) / 2, m = (r + l) / 2;
  const P = (a: number, q: number, o: number) => p.at(s + o, m - Math.cos(a) * q, H + 0.45 + Math.sin(a) * q * 0.62);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI, b = ((i + 1) / n) * Math.PI, c = i % 2 ? MARBLE : PALE, r0 = R - 0.7, r1 = R + (i === (n >> 1) ? 1.3 : 0.85);
    g.quad(P(b, r0, -0.9), P(a, r0, -0.9), P(a, r1, -0.9), P(b, r1, -0.9), c), g.quad(P(a, r0, 0.9), P(b, r0, 0.9), P(b, r1, 0.9), P(a, r1, 0.9), c);
    g.quad(P(a, r0, -0.9), P(b, r0, -0.9), P(b, r0, 0.9), P(a, r0, 0.9), c), g.quad(P(b, r1, -0.9), P(a, r1, -0.9), P(a, r1, 0.9), P(b, r1, 0.9), c);
  }
  for (let i = 0; i < 9; i++) {
    const a = rng.range(0.2, 2.9), q = P(a, R + 0.9, rng.range(-0.7, 0.7));
    i % 3 ? knob(g, q, 0.3, 0.4, i % 2 ? hex(0xf0708c) : hex(0xf2bd4a), PALE) : fan(g, q, 1.1, yaw + 1.5, rng, hex(0xa866c4));
  }
}
/** A fish carved in stone, leaping from its block: the city's sign. */
function statue(p: Piece, rng: RNG, s: number, d: number): void {
  const g = p.solid, at = p.on(s, d, -0.4), yaw = p.yaw(s), cx = Math.cos(yaw), cz = Math.sin(yaw);
  g.box(at[0], at[1], at[2], 2.2, 1.7, 1.8, yaw, MARBLE, PALE, 0.86);
  const pts: V3[] = [];
  for (let i = 0; i <= 9; i++) {
    const a = -0.5 + (i / 9) * 2.5;
    pts.push([at[0] + cx * (Math.sin(a) * 1.7 - 0.9), at[1] + 1.9 + (1 - Math.cos(a)) * 1.25, at[2] + cz * (Math.sin(a) * 1.7 - 0.9)]);
  }
  tube(g, pts, (t) => 0.1 + 0.46 * Math.sin(Math.PI * Math.pow(t, 0.8) * 0.94), 8, () => PALE, KIND.CORAL, () => [2, 0]);
  const t = pts[0];
  fan(g, [t[0], t[1] - 0.1, t[2]], 0.9, yaw, rng, MARBLE);
  g.face3([pts[5][0], pts[5][1] + 0.4, pts[5][2]], [pts[4][0], pts[4][1] + 1.1, pts[4][2]], [pts[3][0], pts[3][1] + 0.35, pts[3][2]], PALE);
  grass(g, p.on(s, d - 1.4), 0.8, 9, 0.8, rng, WEED);
}
/** The palace, far down on its terraces: what is seen first, and longest. */
function palace(p: Piece, rng: RNG, s: number, d: number): void {
  const g = p.solid, yaw = p.yaw(s), at = p.on(s, d, -2);
  let y = at[1];
  for (const [w, h, l] of [[46, 4.2, 34], [36, 3, 26], [27, 2.4, 20]] as const) g.box(at[0], y, at[2], w, h, l, yaw, WORN, PALE), (y += h);
  const cx = Math.cos(yaw), cz = Math.sin(yaw), nx = Math.sin(yaw), nz = -Math.cos(yaw);
  const q = (a: number, b: number): V3 => [at[0] + cx * a + nx * b, y, at[2] + cz * a + nz * b];
  for (let i = 0; i < 8; i++) column(p, q((i - 3.5) * 3, 8.4), 0.55, 6.6, false);
  const m = q(0, 0);
  g.box(m[0], y, m[2], 22, 6.6, 13, yaw, MARBLE);
  for (let i = 0; i < 7; i++) {
    const h = q((i - 3) * 3, 6.55);
    hole(p, h[0], y + 0.2, h[2], 1.5, 4.4, yaw + Math.PI, 0.05);
  }
  g.box(m[0], y + 6.6, m[2], 26, 1, 19, yaw, PALE);
  dome(p, [m[0], y + 7.6, m[2]], 6.2, GREEN);
  for (const e of [-1, 1]) {
    const t = q(e * 17, 4);
    g.lathe(t[0], y - 5, t[2], [[2.4, 0], [2, 4], [1.8, 15], [2.4, 15.3], [2.4, 16.4]], 12, (k) => (k > 0.6 ? PALE : MARBLE));
    dome(p, [t[0], y + 11.4, t[2]], 2.1, GILT);
  }
  for (const [a, b] of [[-19, 14], [19, 14], [0, 16]]) rays(p, rng, s + a, d - b, 1.5);
}

const blocks = (plan: SeaPlan, s: number) => {
  const p = plan.placeAt(s);
  return p.kind === 'city' ? smoothstep(60, 170, s - p.s0) * smoothstep(40, 130, p.s1 - s) : 0;
};
export const city: Part = function* (p) {
  const { plan, solid } = p;
  const pl = plan.placeAt((p.s0 + p.s1) / 2);
  if (pl.kind !== 'city' && plan.placeAt(p.s0).kind !== 'city' && plan.placeAt(p.s1).kind !== 'city') return;
  const rng = p.rng(600);
  const mid = palaceAt(pl);
  for (const [k, d0] of [19, 34, 52, 74, 100, 132].entries()) {
    const step = [30, 22, 26, 26, 40, 40][k];
    for (let i = Math.ceil(p.s0 / step); i * step < p.s1; i++) {
      const r = p.rng(700 + k * 50 + (i % 40));
      const s = i * step + r.range(-3, 3), d = d0 + r.range(-3, 3);
      // (The first row is low and gappy: it is what lies beyond that the child is to see.)
      if (r.next() > blocks(plan, s) * (k ? 1 : 0.62)) continue;
      if (pl.kind === 'city' && Math.abs(s - mid) < 34 && d0 > 60) continue;
      const roof = p.top(s) - plan.rel(s, d) - 3;
      let w: V3 | null = null;
      if (r.chance(0.2) || (k > 3 && r.chance(0.35))) w = tower(p, r, s, d, r.range(1.7, 2.6) * (1 + k * 0.09), Math.min(roof, r.range(9, 17) + k), r.next());
      else if (k < 4 || r.chance(0.7)) w = house(p, r, s, d, r.range(8, 13), Math.min(roof, k ? r.range(3.8, 7.6) + (k > 2 ? 2.5 : 0) : r.range(2.6, 3.7)), r.range(6.5, 10), 1.4).window;
      // In at one window, round the house and home.
      if (w && k < 4 && r.chance(0.6)) p.shoals.push({ home: w, along: r.range(5, 9), across: r.range(2, 4), up: r.range(1, 3), yaw: p.yaw(s), n: 22, size: 0.36, room: 0.5, speed: 0.16, phase: r.range(0, 6), c: hex(k % 2 ? 0xffc93c : 0xf27a2c), c2: hex(k % 2 ? 0x2f6fd0 : 0xfff6e8), look: k % 2 ? 0 : 1 });
      yield;
    }
  }
  // Along the road: the balustrade, broken columns, the carved fish, weed between the flags.
  for (let k = Math.ceil(p.s0 / RAIL.STEP); k * RAIL.STEP < p.s1; k++) {
    const s = k * RAIL.STEP;
    if (!railed(plan, s)) continue;
    const yaw = p.yaw(s), a = p.at(s, RAIL.D, -0.4);
    solid.box(a[0], a[1], a[2], 0.42, RAIL.Y + 0.55, 0.42, yaw, MARBLE, PALE);
    if (k % 3 === 0) solid.lathe(a[0], a[1] + RAIL.Y + 0.55, a[2], [[0.12, 0], [0.24, 0.14], [0.22, 0.32], [0.02, 0.44]], 8, PALE);
    if (!railed(plan, s + RAIL.STEP)) continue;
    const b = p.at(s + RAIL.STEP / 2, RAIL.D, RAIL.Y - 0.09), L = RAIL.STEP - 0.1;
    solid.box(b[0], b[1], b[2], L, 0.15, 0.36, p.yaw(s + RAIL.STEP / 2), PALE);
    solid.box(b[0], b[1] - RAIL.Y - 0.05, b[2], L, 0.22, 0.36, p.yaw(s + RAIL.STEP / 2), MARBLE);
    for (let i = 1; i < 9; i++) {
      const q = p.at(s + (i / 9) * RAIL.STEP, RAIL.D, 0.12);
      if ((k * 7 + i) % 13) solid.lathe(q[0], q[1], q[2], [[0.07, 0], [0.12, 0.3], [0.05, 0.55], [0.08, RAIL.Y - 0.2]], 6, MARBLE);
    }
    if (k % 4 === 1) grass(solid, p.on(s + 3, RAIL.D + 0.5), 0.8, 8, 0.4, rng, WEED);
  }
  yield;
  for (let i = 0; i < 13; i++) {
    const s = p.s0 + ((i + rng.next()) / 13) * 80, left = i % 3 === 0, d = left ? -rng.range(8.4, 22) : rng.range(6.4, 10.5);
    if (rng.next() > blocks(plan, s)) continue;
    const broken = rng.chance(0.6);
    if (i === 7 && p.i % 2) statue(p, rng, s, 8);
    else if (rng.chance(0.75)) column(p, p.on(s, d, -0.3), 0.42, broken ? rng.range(1, 3.4) : 5.4, broken);
    else {
      // One that fell.
      const a = p.on(s, d, 0.3), b = p.on(s + rng.range(2, 3.6), d + rng.range(-1, 1.4), 0.32);
      solid.bar(a, b, 0.42, MARBLE, 9, 0.38);
    }
    if (i % 2) brain(solid, p.on(s + 2, d + (left ? -2 : 2), -0.1), rng.range(0.4, 0.9), rng, hex(0xa866c4));
    else horn(solid, p.on(s + 2, d + (left ? -2 : 1.6), -0.1), 0.9, rng, hex(0xf58a3c), 1);
  }
  for (let i = 0; i < 24; i++) {
    const s = rng.range(p.s0, p.s1), d = rng.chance(0.3) ? -rng.range(7.4, 34) : rng.range(6, 40);
    if (plan.amount(s, 'city') < 0.5) continue;
    i % 3 ? grass(solid, p.on(s, d), rng.range(0.5, 1.2), 8, 0.6, rng, WEED) : rock(solid, p.on(s, d, -0.2), rng.range(0.3, 1.1), rng.range(0.3, 0.9), rng, WORN, MOSS);
  }
  yield;
  if (pl.kind !== 'city') return;
  for (const s of [pl.s0 + 120, pl.s1 - 96]) if (s >= p.s0 && s < p.s1) arch(p, rng, s);
  if (mid >= p.s0 && mid < p.s1) palace(p, rng, mid, 112);
  yield;
  for (let i = 0; i < 2; i++) rays(p, rng, rng.range(p.s0, p.s1), rng.range(10, 60), 1.3);
  if (blocks(plan, p.s0 + 40) > 0.8) {
    vent(p, p.on(p.s0 + 22, 5.3, 0.1), p.s0 + 22, 30, 0.07);
    const q = p.at(p.s0 + 22, 5.3, 1.15);
    p.thing('bubble', p.s0 + 22, q, 0);
    if (p.i % 2) shoal(p, rng, p.s0 + 40, 40, 9, 120, { coat: 5, along: 28, across: 14, up: 3, speed: 0.08, room: 0.8, size: 0.55 });
    shoal(p, rng, p.s0 + 60, 8, 1.6, 30);
  }
};
export const palaceAt = (p: Place): number => p.s0 + (p.s1 - p.s0) * 0.52;

// ---- The old wreck ----
const OAK = hex(0x7a5638), OAK2 = hex(0x9a7048), TAR = hex(0x3c3028), CANVAS = hex(0xd8ccb0), IRON = hex(0x4c5458), FLAME = hex(0xffc46a);
export const wreckAt = (p: Place): number => p.s0 + (p.s1 - p.s0) * 0.5;
export const wreck: Part = function* (p) {
  const { plan, solid, glow } = p;
  const pl = plan.placeAt((p.s0 + p.s1) / 2);
  const rng = p.rng(800);
  if (Math.max(plan.amount(p.s0, 'wreck'), plan.amount(p.s1, 'wreck'), plan.amount(p.s0 + 40, 'wreck')) <= 0) return;
  for (let i = 0; i < 44; i++) {
    const s = rng.range(p.s0, p.s1), d = rng.chance(0.3) ? -rng.range(8.2, 40) : rng.range(6.9, 60), z = rng.next();
    if (rng.next() > plan.amount(s, 'wreck')) continue;
    if (Math.abs(s - wreckAt(pl)) < 34 && d > 5 && d < 28) continue;
    if (i % 4 === 0) rock(solid, p.on(s, d, -0.4), 0.7 + z * 2.4, 0.6 + z * 2.2, rng, hex(0x6c7480), MOSS);
    else if (i % 4 === 1) grass(solid, p.on(s, d), 0.6 + z * 0.7, 9, 0.7, rng, WEED);
    else if (i % 4 === 2) fan(solid, p.on(s, d, -0.1), 0.8 + z, p.yaw(s) + rng.range(-0.6, 0.6), rng, i % 3 ? hex(0xa866c4) : hex(0xd8483c));
    else {
      // Barrels and chests that spilled.
      const at = p.on(s, d, 0.28), a = rng.range(0, 6);
      if (z < 0.6) solid.bar(at, [at[0] + Math.cos(a) * 1.1, at[1] + 0.05, at[2] + Math.sin(a) * 1.1], 0.4, OAK2, 9, 0.4);
      else solid.box(at[0], at[1] - 0.3, at[2], 1.1, 0.7, 0.7, a, OAK, GILT);
    }
    if (i % 12 === 11) yield;
  }
  for (let i = 0; i < 2; i++) if (plan.amount(p.s0 + 40, 'wreck') > 0.6) shoal(p, rng, rng.range(p.s0, p.s1), rng.range(8, 24), rng.range(1.4, 5), 40), rays(p, rng, rng.range(p.s0, p.s1), rng.range(8, 40), 1.2);
  const S = wreckAt(pl);
  if (pl.kind !== 'wreck' || S < p.s0 || S >= p.s1) return;
  yield;
  // ---- The ship: 44 m of her, lying along the road, heeled over toward it ----
  const L = 44, D = 18.5, heel = 0.3, yaw = p.yaw(S) + 0.12, o = p.on(S, D, -0.8), cy = Math.cos(yaw), sy = Math.sin(yaw), ch = Math.cos(heel), sh = Math.sin(heel);
  /** Ship's own (forward, up from the keel, to starboard, away from the road) to the piece's. */
  const W = (x: number, y: number, z: number): V3 => {
    const Y = y * ch + z * sh, Z = z * ch - y * sh;
    return [o[0] + cy * x - sy * Z, o[1] + Y + x * 0.045, o[2] + sy * x + cy * Z];
  };
  const beam = (u: number) => 5.1 * Math.pow(Math.sin(Math.PI * Math.min(1, 0.1 + u * 0.93)), 0.55) * (1 - smoothstep(0.86, 1, u) * 0.75);
  const deck = (u: number) => 6.4 + 3.4 * Math.pow(Math.abs(u - 0.5) * 2, 2.6) + (u < 0.24 ? 1.8 : 0);
  for (const side of [-1, 1])
    skin(solid, 22, 9, (u, v) => {
      const b = beam(u), h = deck(u), a = v * Math.PI * 0.5;
      return W((u - 0.5) * L + (u > 0.9 ? (v - 0.3) * 3.4 * (u - 0.9) * 10 : 0), h * (1 - Math.cos(a) * 0.999), side * (0.25 + (b - 0.25) * Math.sin(a) * (1 - 0.1 * Math.max(0, v - 0.7))));
    }, (u, v) => (v > 0.94 ? GILT : v > 0.72 ? OAK2 : Math.floor(v * 9) % 2 ? OAK : TAR.clone().lerp(OAK, 0.6)), KIND.ROCK, () => [0, 0], false);
  yield;
  // Ribs where her planks have gone, a rail, the deck, the stern's windows alight.
  for (let i = 1; i < 21; i++) {
    const u = i / 21, x = (u - 0.5) * L, b = beam(u), h = deck(u);
    solid.bar(W(x, h * 0.45, -b * 0.92), W(x, h + 0.9, -b * 0.98), 0.12, TAR, 5);
    if (i < 20) solid.bar(W(x, h + 0.9, -b * 0.98), W(((i + 1) / 21 - 0.5) * L, deck((i + 1) / 21) + 0.9, -beam((i + 1) / 21) * 0.98), 0.1, OAK2, 5);
    if (i > 5) solid.quad(W(x, h - 0.6, -b * 0.9), W(x + 1.9, h - 0.6, -b * 0.9), W(x + 1.9, h - 0.6, b * 0.9), W(x, h - 0.6, b * 0.9), i % 2 ? OAK2 : OAK);
    if (i > 5 && i < 18 && i % 2) {
      // A gun port, its lid hanging; some of them somebody's front door.
      const q = W(x, h * 0.55, -b * 0.955), t = W(x + 0.9, h * 0.55, -b * 0.955), a = W(x + 0.9, h * 0.55 + 0.85, -b * 0.985), c = W(x, h * 0.55 + 0.85, -b * 0.985);
      solid.quad(q, t, a, c, DARK);
      if (i === 9 || i === 13) p.shoals.push({ home: [q[0] - W(0, 0, 0.3)[0] + W(0, 0, 0)[0], q[1] + 0.3, q[2]], along: 7, across: 3, up: 1.6, yaw, n: 20, size: 0.32, room: 0.45, speed: 0.17, phase: i, c: hex(0xffc93c), c2: hex(0x2f6fd0), look: 2 });
    }
  }
  solid.quad(W(-L / 2 + 0.6, 4.6, -3), W(-L / 2 + 0.6, 4.6, 3), W(-L / 2 - 0.5, 10.6, 3.6), W(-L / 2 - 0.5, 10.6, -3.6), OAK2);
  for (let i = 0; i < 5; i++) {
    const z = (i - 2) * 1.25;
    solid.quad(W(-L / 2 - 0.12, 6.9, z - 0.42), W(-L / 2 - 0.12, 6.9, z + 0.42), W(-L / 2 - 0.42, 8.4, z + 0.42), W(-L / 2 - 0.42, 8.4, z - 0.42), FLAME, 0.8);
  }
  // Masts: one whole, one broken, one gone overboard; what is left of the sails stirs.
  const mast = (x: number, h: number, r: number) => (solid.bar(W(x, 5, 0), W(x, h, 0), r, OAK, 8, r * 0.6), W(x, h, 0));
  mast(-7, 21, 0.38);
  mast(8, 12.5, 0.4);
  solid.bar(W(9, 13, 0), W(17, 1.2, -8.2), 0.34, OAK, 7, 0.2);
  solid.bar(W(L / 2 - 1, 8.6, 0), W(L / 2 + 9, 12.8, 0), 0.26, OAK, 6, 0.12);
  for (const [y, w, h] of [[17.6, 5.2, 4.6], [11.6, 6.4, 5]] as const) {
    solid.bar(W(-7, y, -w), W(-7, y, w), 0.15, OAK, 5);
    const g0 = rng.range(0, 6);
    skin(solid, 7, 12, (u, v) => {
      const rag = 1 - 0.45 * Math.abs(Math.sin(v * 9 + g0)) * (v > 0.45 ? 1 : 0.5), b = Math.sin(u * 2.6) * 0.9;
      return W(-7 - b, y - 0.1 - u * h * rag, (v - 0.5) * 2 * w * 0.94);
    }, (u, v) => (Math.round(v * 12) % 3 ? CANVAS : CANVAS.clone().multiplyScalar(0.88)), KIND.SWAY, (u) => [u * u * 0.8, g0], false);
  }
  // Rigging, and lanterns still burning.
  for (const z of [-4.4, 4.4]) for (const x of [-11, -9, -5, -3]) solid.bar(W(x, 6.6, z), W(-7, 18, z * 0.06), 0.04, TAR, 4);
  for (const [x, y, z] of [[-L / 2 - 1, 11.2, -2.8], [-L / 2 - 1, 11.2, 2.8], [-7, 9.4, -1.2], [8.4, 10.4, -1.2], [L / 2 + 5, 10.2, 0], [1, 7.4, -5.1], [15, 8.2, -4.4]]) {
    const q = W(x, y, z);
    solid.box(q[0], q[1] - 0.6, q[2], 0.5, 0.7, 0.5, yaw, FLAME, FLAME, 1.1, 1);
    solid.box(q[0], q[1] + 0.1, q[2], 0.66, 0.16, 0.66, yaw, IRON, IRON, 0.4);
    glow.dot(q[0], q[1] - 0.25, q[2], 3.4, FLAME, 0.5, 0, x, 1, 0, 0.12);
    p.lamps.push({ x: q[0], y: q[1] - 0.3, z: q[2], c: hex(0xffb45a), r: 9 });
  }
  yield;
  for (let i = 0; i < 34; i++) {
    const u = rng.range(0.08, 0.92), q = W((u - 0.5) * L, deck(u) * rng.range(0.35, 1), -beam(u) * 0.95);
    knob(solid, q, rng.range(0.15, 0.45), rng.range(0.2, 0.5), hex([0xf0708c, 0xf58a3c, 0xa866c4, 0x3fb8a4][i % 4]), PALE);
  }
  for (const [x, z] of [[-14, -5], [3, -4.8], [13, -4.2]]) vent(p, W(x, 6, z), S, 16, 0.08);
  octopus(p, W(2.5, 7.4, -4.9), yaw);
  // Her anchor, by the road, and its chain back up to her bow.
  const a = p.on(S + 27, 6.4, 0);
  solid.bar([a[0], a[1] - 0.2, a[2]], [a[0] + 0.5, a[1] + 2.5, a[2] + 0.2], 0.13, IRON, 7);
  for (const e of [-1, 1]) {
    let q: V3 = [a[0], a[1] + 0.1, a[2]];
    for (let i = 1; i <= 5; i++) {
      const t = i / 5, n: V3 = [a[0] + cy * e * t * 1.15, a[1] + 0.1 + t * t * 0.95, a[2] + sy * e * t * 1.15];
      solid.bar(q, n, 0.14 - t * 0.03, IRON, 6), (q = n);
    }
  }
  const top: V3 = [a[0] + 0.5, a[1] + 2.4, a[2] + 0.2], bow = W(L / 2 - 1.5, 7.6, -1.4);
  let q = top;
  for (let i = 1; i <= 16; i++) {
    const t = i / 16, n: V3 = [top[0] + (bow[0] - top[0]) * t, top[1] + (bow[1] - top[1]) * t - Math.sin(Math.PI * t) * 1.6, top[2] + (bow[2] - top[2]) * t];
    solid.bar(q, n, i % 2 ? 0.09 : 0.05, IRON, 4), (q = n);
  }
};
/** The octopus on the rail: arms that curl and feel about, a head that breathes. */
function octopus(p: Piece, at: V3, yaw: number): void {
  const g = p.solid, c = hex(0xe2603c), pale = hex(0xf8c4a0), rng = p.rng(808), t = new THREE.Color();
  const nx = Math.sin(yaw), nz = -Math.cos(yaw);
  skin(g, 7, 10, (u, v) => {
    const a = u * Math.PI, r = Math.sin(a) * (0.75 + 0.35 * Math.cos(a));
    return [at[0] + Math.cos(v * TAU) * r * 0.95, at[1] + 0.9 + Math.cos(a) * 1.05, at[2] + Math.sin(v * TAU) * r * 0.95];
  }, (u) => (u < 0.5 ? c : t.copy(c).lerp(pale, 0.3)), KIND.SOFT, (u) => [(1 - u) * 0.16, 1]);
  for (const e of [-1, 1]) {
    const x = at[0] + nx * 0.62 + Math.cos(yaw) * e * 0.36, z = at[2] + nz * 0.62 + Math.sin(yaw) * e * 0.36;
    knob(g, [x, at[1] + 0.62, z], 0.2, 0.2, pale, hex(0xffffff)), knob(g, [x + nx * 0.12, at[1] + 0.66, z + nz * 0.12], 0.1, 0.14, hex(0x141420), hex(0x141420));
  }
  for (let i = 0; i < 8; i++) {
    const a = yaw + (i / 8) * TAU + 0.2, L = rng.range(2, 3), ph = rng.range(0, 6), curl = rng.range(-1.6, 1.6);
    const pts: V3[] = [];
    let x = at[0], y = at[1] + 0.2, z = at[2], h = a;
    // (Those toward the road hang down her side; the rest lie on the deck.)
    const out = Math.cos(a) * nx + Math.sin(a) * nz;
    for (let k = 0; k <= 8; k++) {
      pts.push([x, y, z]);
      const l = L / 8;
      x += Math.cos(h) * l, z += Math.sin(h) * l, (y += (out > 0.2 ? -0.16 : -0.02) + (k > 5 ? 0.12 : 0)), (h += curl * 0.18 * k * 0.3);
    }
    tube(g, pts, (u) => 0.24 * (1 - 0.84 * u) + 0.015, 6, (u) => t.copy(c).lerp(pale, u * 0.35), KIND.SOFT, (u) => [u * u * 0.4, ph]);
  }
}
