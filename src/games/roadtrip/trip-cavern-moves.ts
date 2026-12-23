// Under the mountain: what moves by itself, each going from somewhere to somewhere. The city's hill lifts climb
// from the quay to the top terrace and stop at the stations between; a cable car carries over the water from the
// road's side to the city; boats with a lantern at the bow cross from jetty to jetty; a lift goes down from a
// lookout in the great cavern to its landing on the lake; and bats leave a cave high in a column, fly out in a
// long ribbon over the hall, and go home.
import * as THREE from 'three';
import { RNG, hash3, lerp, smoothstep } from '../../engine/rng';
import { Glow, HALO, SPARK, Solid, type V3 } from './trip-geo';
import type { Place } from './trip-cavern-plan';
import type { Part, Piece } from './trip-cavern-piece';
import { cityAt, DEEP, liftBays, QUAY_Y, RISE } from './trip-cavern-city';
import { columnsIn } from './trip-cavern-rock';
import { GOLD, WARM, lantern } from './trip-cavern-road';
import { WINDOW } from './trip-cavern-house';
import { girth, perch } from './trip-cavern-wonders';

const IRON = new THREE.Color(0x4a4650);
const STONE = new THREE.Color(0x8d8084);
const PLANK = new THREE.Color(0x86613f);
const RED = new THREE.Color(0xa8483a);
const TEAL = new THREE.Color(0x3f7f86);
const PANE = new THREE.Color(0.42, 0.21, 0.055);
const T = new THREE.Color();
const BOARD = new THREE.Color(0x8a7260);
const DARK = new THREE.Color(0x0d0f1c);

/** Something that goes about: drawn from its own small meshes, placed each frame by `at` (piece coordinates). */
export interface Mover {
  id: string;
  solid: Solid;
  glow: Glow;
  /** Seen again in the water. */
  mirror: boolean;
  at(t: number, out: { x: number; y: number; z: number; yaw: number }): void;
}
/** There and back between stops 0..n: `go` seconds from one to the next, `rest` at each. Gives where it is, 0..n. */
export function shuttle(t: number, n: number, go: number, rest: number): number {
  const leg = go + rest;
  const u = (((t % (2 * n * leg)) + 2 * n * leg) % (2 * n * leg)) / leg;
  const k = Math.floor(u);
  const f = smoothstep(0, 1, Math.min(1, ((u - k) * leg) / go));
  return k < n ? k + f : 2 * n - (k + f);
}

/** A cabin for a lift or a cable car: walls, a row of lit windows all round, a roof with an edge. Its floor is at 0. */
function cabin(solid: Solid, glow: Glow, w: number, h: number, l: number, c: THREE.Color): void {
  solid.box(0, 0, 0, w, h * 0.42, l, 0, c);
  solid.box(0, h * 0.42, 0, w * 0.96, h * 0.4, l * 0.96, 0, PANE, PANE, 1, 0.8);
  solid.box(0, h * 0.64, 0, w * 1.01, h * 0.05, l * 1.01, 0, c);
  for (const a of [-1, 1]) for (const b of [-1, 0, 1]) {
    solid.box((a * w) / 2, h * 0.4, (b * l) / 2, 0.16, h * 0.44, 0.16, 0, c);
    solid.box((b * w) / 2, h * 0.4, (a * l) / 2, 0.16, h * 0.44, 0.16, 0, c);
  }
  solid.box(0, h * 0.82, 0, w * 1.1, h * 0.12, l * 1.1, 0, c, c, 0.8);
  glow.dot(0, h * 0.6, 0, w * 1.5, GOLD, 0.45);
}

/** A jetty: planks on posts from (s, d0) out to (s, d1), a lamp at its end. */
function jetty(p: Piece, s: number, d0: number, d1: number, y: number): void {
  const { solid, glow } = p;
  const n = Math.max(2, Math.round(Math.abs(d1 - d0) / 1.1));
  const yaw = p.yaw(s);
  for (let i = 0; i < n; i++) {
    const q = p.at(s, lerp(d0, d1, (i + 0.5) / n), y - 0.12);
    solid.box(q[0], q[1], q[2], 1.9, 0.12, 0.96, yaw, PLANK);
    if (i % 3 === 0) for (const e of [-0.85, 0.85]) solid.bar(p.at(s + e, lerp(d0, d1, (i + 0.5) / n), y - 2.6), p.at(s + e, lerp(d0, d1, (i + 0.5) / n), y + 0.5), 0.1, PLANK, 5);
  }
  const f = p.at(s + 0.85, lerp(d0, d1, 1 - 0.5 / n), y);
  solid.bar(f, [f[0], f[1] + 2.3, f[2]], 0.05, IRON, 5);
  lantern(solid, glow, f[0], f[1] + 2.4, f[2], 1.4, yaw);
}

function* cityMoves(p: Piece, pl: Place): Generator<void, void, void> {
  const { plan, solid } = p;
  const r = p.rng(301);
  const inside = (s: number) => s >= p.s0 && s < p.s1;
  const wy = pl.water - pl.level;
  const base = wy + QUAY_Y;
  // ---- The hill lifts ----
  for (const [i, bay] of liftBays(plan, pl).entries()) {
    if (!inside(bay)) continue;
    const s = bay + 4;
    const c = cityAt(plan, pl, bay + 1);
    const top = c.n - 1;
    const d = (k: number) => c.d + k * DEEP - DEEP * 0.05;
    const y = (k: number) => base + k * RISE + 1.4;
    // Two rails on stone piers, a platform with a lamp at every other terrace.
    for (const e of [-1.1, 1.1]) solid.bar(p.at(s + e, d(-0.2), y(-0.2)), p.at(s + e, d(top + 0.15), y(top + 0.15)), 0.16, IRON, 4);
    for (let k = 0; k < top * 4; k++) solid.bar(p.at(s - 1.5, d(k / 4), y(k / 4) - 0.1), p.at(s + 1.5, d(k / 4), y(k / 4) - 0.1), 0.12, PLANK, 4);
    for (let k = 0; k <= top; k++) {
      const q = p.at(s, d(k), base + k * RISE);
      solid.box(q[0], q[1], q[2], 3, 1.25, 1.1, p.yaw(s), STONE);
      if (k % 2 && k !== top) continue;
      const a = p.at(s + 2.9, d(k), base + k * RISE);
      solid.box(a[0], a[1], a[2], 2.2, 1.4, 3, p.yaw(s), STONE);
      solid.bar([a[0], a[1] + 1.4, a[2]], [a[0], a[1] + 4.2, a[2]], 0.08, IRON, 4);
      p.glow.dot(a[0], a[1] + 4.4, a[2], 0.4, WINDOW, 1, SPARK);
      p.glow.dot(a[0], a[1] + 4.4, a[2], 3, GOLD, 0.5);
    }
    const S = new Solid(), G = new Glow();
    cabin(S, G, 2.6, 3.1, 3.2, i ? TEAL : RED);
    const stops = Math.max(1, Math.round(top / 2));
    const off = p.rng(300 + i).range(0, 60);
    p.movers.push({
      id: 'lift', solid: S, glow: G, mirror: true,
      at(t, o) {
        const k = (shuttle(t + off, stops, 6.5, 4) / stops) * top;
        const q = p.at(s, d(k), y(k) + 0.2);
        (o.x = q[0]), (o.y = q[1]), (o.z = q[2]), (o.yaw = p.yaw(s));
      },
    });
  }
  yield;
  // ---- The cable car, from the road's side over the water ----
  const cs = Math.floor((pl.a + (pl.b - pl.a) * 0.52) / 20) * 20 + 10;
  if (inside(cs)) {
    const c = cityAt(plan, pl, cs + 24);
    const k = Math.min(4, Math.max(1, c.n - 3));
    const A = { s: cs, d: 17, y: 6.6 }, B = { s: cs + 24, d: c.d + k * DEEP - 5.5, y: base + k * RISE + 9 };
    // The near station: a stage on posts standing in the water, a mast, a little roof.
    const yaw = p.yaw(cs);
    for (const [a, b] of [[-2.2, -2.4], [2.2, -2.4], [-2.2, 2.4], [2.2, 2.4]]) solid.bar(p.at(cs + a, A.d + b, wy - 1), p.at(cs + a, A.d + b, 0.1), 0.2, PLANK, 6);
    // (Boards, laid across; and the gangway in to the road's edge, stopping where the ledge does.)
    for (let i = 0; i < 9; i++) {
      const q = p.at(cs, A.d - 2.6 + i * 0.65, r.range(0, 0.04));
      solid.box(q[0], q[1], q[2], 5.2 + r.range(0, 0.4), 0.16, 0.6, yaw + r.range(-0.01, 0.01), T.copy(BOARD).multiplyScalar(r.range(0.6, 0.95)).clone());
    }
    for (let d = 5.7; d < A.d - 2.9; d += 0.5) {
      const q = p.at(cs, d, r.range(-0.04, 0));
      solid.box(q[0], q[1], q[2], 1.6 + r.range(0, 0.2), 0.12, 0.44, yaw, T.copy(BOARD).multiplyScalar(r.range(0.6, 0.95)).clone());
    }
    for (const e of [-0.85, 0.85]) for (const [a, b] of [[5.7, 9.8], [9.8, 14]]) {
      solid.bar(p.at(cs + e, b, wy - 1), p.at(cs + e, b, 1), 0.07, PLANK, 5);
      solid.bar(p.at(cs + e, a, 0.95), p.at(cs + e, b, 0.95), 0.05, PLANK, 5);
    }
    for (const [at, y0] of [[A, 0.2], [B, B.y - 9]] as const) {
      for (const e of [-1.9, 1.9]) solid.bar(p.at(at.s + e, at.d, y0), p.at(at.s, at.d, at.y + 0.5), 0.16, IRON, 5);
      const q = p.at(at.s, at.d, at.y + 0.5);
      solid.lathe(q[0], q[1], q[2], [[1.9, 0], [1.5, 0.35], [0.1, 1.5]], 6, RED);
      const l = p.at(at.s + 2, at.d - 1, y0 + 2.6);
      solid.bar(p.at(at.s + 2, at.d - 1, y0), l, 0.05, IRON, 4);
      lantern(solid, p.glow, l[0], l[1], l[2], 1.5, yaw);
    }
    const line = (f: number) => {
      const y = lerp(A.y, B.y, f) - 7 * 4 * f * (1 - f) * 0.5;
      return [lerp(A.s, B.s, f), lerp(A.d, B.d, f), y] as const;
    };
    let prev = p.at(...line(0));
    for (let i = 1; i <= 20; i++) {
      const q = p.at(...line(i / 20));
      solid.bar(prev, q, 0.045, IRON, 4);
      prev = q;
    }
    const S = new Solid(), G = new Glow();
    cabin(S, G, 2.9, 2.6, 2, RED);
    // (It hangs from the cable by an arm.)
    S.bar([0, 2.4, 0], [0, 4.6, 0], 0.09, IRON, 5);
    const L = Math.hypot(B.d - A.d, B.s - A.s);
    p.movers.push({
      id: 'cable car', solid: S, glow: G, mirror: true,
      at(t, o) {
        const f = lerp(0.025, 0.975, shuttle(t, 1, L / 4.2, 9));
        const q = p.at(...line(f));
        (o.x = q[0]), (o.y = q[1] - 4.6), (o.z = q[2]), (o.yaw = yaw);
      },
    });
  }
  yield;
  // ---- The boats, from jetty to jetty ----
  const js = [0.36, 0.72].map((u) => Math.round(pl.a + (pl.b - pl.a) * u));
  const quay = (s: number) => cityAt(plan, pl, s).d - DEEP - 0.5;
  for (const s of js) if (inside(s)) jetty(p, s, quay(s) + 1, quay(s) - 7, wy + 0.75);
  if (inside(js[0]))
    for (const [i, off] of [0, 0.5].entries()) {
      const S = new Solid(), G = new Glow();
      boat(S, G);
      const s0 = js[0] + (i ? 3.4 : -3.4), s1 = js[1] + (i ? 3.4 : -3.4);
      const d0 = quay(js[0]) - 4, d1 = quay(js[1]) - 4;
      const bow = i ? 30 : 14;
      const go = (s1 - s0) / 3.4;
      const pt = (f: number): V3 => p.at(lerp(s0, s1, f), lerp(d0, d1, f) - bow * Math.sin(f * Math.PI), wy + 0.02);
      p.movers.push({
        id: 'boat', solid: S, glow: G, mirror: true,
        at(t, o) {
          const T = t + off * 2 * (go + 12);
          const f = shuttle(T, 1, go, 12);
          const back = shuttle(T + 0.5, 1, go, 12) < shuttle(T - 0.5, 1, go, 12);
          const q = pt(f), a = pt(Math.max(0, f - 0.01)), b = pt(Math.min(1, f + 0.01));
          (o.x = q[0]), (o.y = q[1] + 0.04 * Math.sin(t * 1.3 + i)), (o.z = q[2]);
          // (Round at the jetties, slowly.)
          o.yaw = Math.atan2(b[2] - a[2], b[0] - a[0]) + (back ? Math.PI : 0);
        },
      });
    }
}

/** A rowing boat with a high bow and a lantern on it (its bow toward +x). */
function boat(S: Solid, G: Glow): void {
  const ribs: [number, number, number, number][] = [[-2.3, 0.35, 0.05, 0.75], [-1.2, 0.72, -0.2, 0.5], [0.3, 0.8, -0.25, 0.48], [1.7, 0.5, -0.1, 0.62], [2.7, 0.06, 0.4, 1.25]];
  for (let i = 0; i + 1 < ribs.length; i++) {
    const [x, w, b, h] = ribs[i], [x1, w1, b1, h1] = ribs[i + 1];
    for (const e of [-1, 1]) {
      S.quad([x, b, e * w * 0.5], [x1, b1, e * w1 * 0.5], [x1, h1, e * w1], [x, h, e * w], PLANK);
    }
    S.quad([x, b + 0.18, -w * 0.6], [x1, b1 + 0.18, -w1 * 0.6], [x1, b1 + 0.18, w1 * 0.6], [x, b + 0.18, w * 0.6], IRON);
  }
  S.box(-0.6, 0.36, 0, 0.35, 0.08, 1.4, 0, PLANK);
  S.box(0.9, 0.36, 0, 0.35, 0.08, 1.2, 0, PLANK);
  // Its cargo under a cloth.
  S.lathe(-1.4, 0.1, 0, [[0.55, 0], [0.5, 0.5], [0.05, 0.8]], 7, TEAL);
  S.bar([2.45, 1, 0], [2.6, 2.3, 0], 0.05, IRON, 4);
  lantern(S, G, 2.75, 2.35, 0, 1.6, 0);
  G.dot(2.7, 1.8, 0, 3.4, WARM, 0.3, HALO);
}

function hallMoves(p: Piece, pl: Place): void {
  const { plan, solid, glow } = p;
  const wy = pl.water - pl.level;
  for (const c of columnsIn(plan, p.i)) {
    const r = new RNG(hash3(c.seed, 5, 5));
    const y = perch(c);
    if (y !== null && y - wy > 24) {
      // ---- A lift down from the lookout, on the side toward the road ----
      const d = c.d - girth(c, y) - 6.4;
      for (const e of [-1.3, 1.3]) solid.bar(p.at(c.s + e, d, wy - 1), p.at(c.s + e, d, y + 4.4), 0.12, IRON, 4);
      const n = Math.round((y - wy) / 6);
      for (let i = 0; i < n; i++) solid.bar(p.at(c.s - 1.3, d, wy + i * 6), p.at(c.s + 1.3, d, wy + i * 6 + (i % 2 ? 6 : 0)), 0.06, IRON, 3);
      solid.bar(p.at(c.s - 1.8, d, y + 4.4), p.at(c.s + 1.8, d, y + 4.4), 0.2, PLANK, 4);
      const f = p.at(c.s, d, wy + 0.6);
      solid.box(f[0], f[1], f[2], 6, 0.5, 6, p.yaw(c.s), PLANK);
      glow.dot(f[0], f[1] + 2, f[2], 6, GOLD, 0.4);
      const S = new Solid(), G = new Glow();
      cabin(S, G, 2.3, 3, 2.3, TEAL);
      const off = r.range(0, 50);
      p.movers.push({
        id: 'lookout lift', solid: S, glow: G, mirror: false,
        at(t, o) {
          const q = p.at(c.s, d, lerp(wy + 1.1, y, shuttle(t + off, 1, (y - wy) / 3.4, 8)));
          (o.x = q[0]), (o.y = q[1]), (o.z = q[2]), (o.yaw = p.yaw(c.s));
        },
      });
    }
    // ---- The bats' cave, high in the column, toward the road ----
    if (c.d < 230 && r.chance(0.8)) {
      const by = Math.min(c.top - 26, Math.max(34, (y ?? 0) + 30));
      const g = girth(c, by) * 1.04;
      const q = p.at(c.s, c.d - g, by), m = p.at(c.s, c.d - g + 1.5, by);
      const yaw = p.yaw(c.s);
      const cx = Math.cos(yaw), sx = Math.sin(yaw);
      const N = 9;
      const mid = solid.vert(m[0], m[1], m[2], sx, 0, -cx, DARK, 1);
      const rim = Array.from({ length: N }, (_, i) => {
        const a = (i / N) * 6.283, e = 1 + 0.18 * Math.sin(i * 2.4);
        return solid.vert(q[0] + Math.cos(a) * 2.6 * e * cx, q[1] + Math.sin(a) * 1.9 * e, q[2] + Math.cos(a) * 2.6 * e * sx, sx, 0, -cx, DARK, 1);
      });
      for (let i = 0; i < N; i++) solid.tri(mid, rim[i], rim[(i + 1) % N]);
      p.bats.push({ home: m, out: [sx, 0, -cx], reach: Math.min(c.d - 24, r.range(60, 95)), seed: r.range(0, 60) });
    }
  }
}

export const moves: Part = {
  *build(p) {
    const pl = p.place((p.s0 + p.s1) / 2);
    if (pl.kind === 'city') yield* cityMoves(p, pl);
    else if (pl.kind === 'hall') hallMoves(p, pl);
  },
};

/** The bats of a piece, one mesh (trip-mat.ts BATS): each bat two wings, carried round its ribbon by the shader. */
export function batGeometry(p: Piece): THREE.BufferGeometry | null {
  if (!p.bats.length) return null;
  const pos: number[] = [], bat: number[] = [], way: number[] = [], idx: number[] = [];
  const r = p.rng(77);
  for (const b of p.bats)
    for (let i = 0; i < 46; i++) {
      const k = pos.length / 3;
      const late = r.next(), side = r.range(-1, 1);
      // Body, wing tips, wing roots: (along, out) and the wings' share of the flap.
      for (const [a, w] of [[0.32, 0], [-0.3, 0], [0.05, 1], [0.05, -1], [-0.34, 0.55], [-0.34, -0.55]]) {
        pos.push(b.home[0], b.home[1], b.home[2]);
        bat.push(a, w, late, side);
        way.push(b.out[0] * b.reach, b.out[2] * b.reach, b.seed, 0);
      }
      idx.push(k, k + 1, k + 2, k + 1, k + 4, k + 2, k, k + 3, k + 1, k + 1, k + 3, k + 5);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aBat', new THREE.Float32BufferAttribute(bat, 4));
  g.setAttribute('aWay', new THREE.Float32BufferAttribute(way, 4));
  g.setIndex(idx);
  return g;
}
