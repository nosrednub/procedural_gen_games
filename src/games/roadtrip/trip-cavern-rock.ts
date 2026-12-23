// Under the mountain: the rock itself. The skin of every hall and passage (walls, roof, the ledge the road
// runs on, the drop beside it and the floor below), and what grows on it: stalactites, stalagmites and the
// great columns, as big as towers.
import * as THREE from 'three';
import { RNG, hash3, clamp, lerp, smoothstep } from '../../engine/rng';
import type { Solid } from './trip-geo';
import { STEEP, shafts, type CavernPlan, type PlaceKind } from './trip-cavern-plan';
import { PIECE, type Part, type Piece } from './trip-cavern-piece';

const col = (h: number) => new THREE.Color(h);
/** The rock's colours, place by place: the walls low down, the roof, the ground. */
const ROCK: Record<PlaceKind | 'bore', [THREE.Color, THREE.Color, THREE.Color]> = {
  bore: [col(0x8d7a6c), col(0x6e6468), col(0x7d7068)],
  down: [col(0x9a8068), col(0x7a6a62), col(0x85735f)],
  hall: [col(0x6f8a9c), col(0x5a6690), col(0x7c8a90)],
  city: [col(0x8a7f8c), col(0x5f6088), col(0x8a8288)],
  crystal: [col(0x7a6c98), col(0x5c5488), col(0x7d7596)],
  lake: [col(0x54708c), col(0x44587e), col(0x6a7e90)],
  garden: [col(0x5f8a80), col(0x486a78), col(0x5c7a58)],
};

/** Ring positions between a and b: every 4 m, every metre where a hall opens out of a passage. */
function* ringsFrom(plan: CavernPlan, a: number, b: number): Generator<number> {
  for (let s = Math.floor(a); s <= b; s++) {
    const p = plan.placeAt(Math.max(0, s));
    const mouth = p.kind !== 'down' && (Math.abs(s - p.a - 9) < 11 || Math.abs(s - p.b + 9) < 11);
    if (s % 4 === 0 || mouth) yield s;
  }
}

/** Points round the wall and roof, and across the ground. */
const NW = 44;

const A = new THREE.Color();
const B = new THREE.Color();

function* skin(p: Piece): Generator<void, void, void> {
  const { plan, solid } = p;
  const n = plan.noise;
  // One ring before and one after, for the slopes at the ends.
  let first = p.s0 - 4, last = p.s1 + 4;
  for (const s of ringsFrom(plan, p.s0 - 4, p.s0 - 1)) first = s;
  for (const s of ringsFrom(plan, p.s1 + 1, p.s1 + 4)) { last = s; break; }
  const rings = [...new Set([first, ...ringsFrom(plan, p.s0, p.s1), last])];
  const NG = 26;
  const NT = NW + 1 + NG;
  const pos = new Float32Array(rings.length * NT * 3);
  const cols = new Float32Array(rings.length * NT * 3);
  /** Under still water there is no floor: the reflection shows instead (NaN height marks it). */
  const hide = new Uint8Array(rings.length * NT);
  let k = 0;
  for (let ri = 0; ri < rings.length; ri++) {
    const s = rings[ri];
    const sq = Math.max(0, s);
    const pl = plan.placeAt(sq);
    const c = { ...p.section(sq) };
    const open = plan.open(pl, sq);
    const gap = pl.kind === 'hall' && sq > pl.b;
    const wet = !Number.isNaN(pl.water) && open > 0;
    const road = p.route.roadY(sq);
    const wy = pl.water - road;
    const [w0, r0, g0] = ROCK[pl.kind === 'down' ? 'down' : gap ? 'city' : 'bore'];
    const [w1, r1, g1] = ROCK[pl.kind];
    const dc = (c.dl + c.dr) / 2;
    const half = (c.dr - c.dl) / 2;
    const size = Math.min(half, c.roof);
    const big = clamp((size - 8) / 40, 0, 1);
    const ex = lerp(0.62, 0.5, big);
    const ey = lerp(0.62, 0.78, big);
    // (Rings close together on the wall beside the road; in the lake both walls are far.)
    const warp = lerp(1, pl.kind === 'lake' ? 1 : 1.9, big * (pl.kind === 'lake' ? open : 1));
    const bR = wet && c.fr < wy ? wy - 1.2 : c.fr;
    const bL = wet && c.fl < wy ? wy - 1.2 : c.fl;
    const holes = open > 0.9 ? shafts(plan, pl) : [];
    const push = (d: number, y: number, r: number, g: number, b: number, h = 0) => {
      const q = p.at(s, d, y);
      pos[k * 3] = q[0];
      pos[k * 3 + 1] = q[1];
      pos[k * 3 + 2] = q[2];
      cols[k * 3] = r;
      cols[k * 3 + 1] = g;
      cols[k * 3 + 2] = b;
      hide[k] = h;
      k++;
    };
    // ---- Wall and roof, from the right foot up over to the left ----
    for (let j = 0; j <= NW; j++) {
      const u = 1 - Math.pow(1 - j / NW, warp);
      const th = u * Math.PI;
      const cs = Math.cos(th), sn = Math.sin(th);
      let d = dc + Math.sign(cs) * Math.pow(Math.abs(cs), ex) * half;
      const up = Math.pow(Math.max(0, sn), ey);
      const foot = lerp(bR, bL, u);
      let y = foot + (c.roof - foot) * up;
      // Broken rock: big buttresses and hollows, then ledges, then lumps. Never in over the road.
      const room = Math.max(0, Math.hypot(d + 1.5, y - 1) - 6.5);
      const arc = u * (half * 2 + c.roof);
      const amp = Math.min(size * 0.16, room * 0.4);
      const n1 = n(s / 46 + 7.7, arc / 38) - 0.5;
      const n2 = n(s / 17 + 1.7, arc / 13 + 40) - 0.5;
      const n3 = n(s / 6.3, arc / 5.2 + 90) - 0.5;
      const rib = Math.abs(n(s / 24 + 60, arc / 90 + 5) - 0.5) * 2; // (buttresses run up the wall)
      // (Smooth round a hole where the daylight comes in.)
      let calm = 1;
      if (up > 0.5) for (const h of holes) calm = Math.min(calm, smoothstep(h.r * 1.2, h.r * 3.2, Math.hypot(h.s - s, h.d - d)));
      let q = calm * amp * (n1 * 1.5 + n2 * 0.6 + n3 * 0.22 + (0.35 - rib) * 0.9 * big);
      if (room < 4) q = Math.min(q, room * 0.35) - n3 * 0.5 * (1 - big * 0.5);
      // (In is toward the middle.)
      const ix = -Math.sign(cs) * Math.pow(Math.abs(cs), 0.6), iy = -up;
      const il = Math.hypot(ix, iy) || 1;
      const keep = j === 0 || j === NW ? 0 : 1;
      d += (ix / il) * q * keep;
      y += (iy / il) * q * keep * 0.8;
      // The colour: wall to roof, with paler and darker veins.
      A.copy(w0).lerp(w1, open);
      B.copy(r0).lerp(r1, open);
      A.lerp(B, smoothstep(0.25, 0.85, up));
      const v = 0.82 + 0.36 * n(s / 30 + 200, arc / 22);
      push(d, y, A.r * v, A.g * v, A.b * v);
    }
    // ---- The ground, from the left wall across the road and down to the right wall ----
    A.copy(g0).lerp(g1, open);
    const gp = (d: number, y: number, h = 0) => {
      const v = 0.86 + 0.28 * n(s / 9 + 300, d / 5);
      push(d, y, A.r * v, A.g * v, A.b * v, h);
    };
    // (Left of the road: level, or down a bank to the water.)
    const under = (y: number) => (wet && y < wy - 1.3 ? 1 : 0);
    for (let j = 0; j < 7; j++) {
      const t = 1 - j / 6;
      const d = c.el - (c.el - c.dl) * t * t;
      const f = plan.rel(c, d);
      const b = (n(s / 5 + 30, d / 3) - 0.4) * 0.5 * smoothstep(0.3, 3, c.el - d);
      gp(d, Math.max(f, wet ? wy - 1.4 : -1e9) + b, under(f));
    }
    gp(-5.42, 0);
    gp(-1.4, -0.08);
    gp(2.62, 0);
    // The lip of the ledge, a little ragged.
    const lip = (n(s / 3.7, 77) - 0.5) * 0.7 * open;
    gp(c.er - 0.2 + lip * 0.4, 0.02);
    const drop = -c.fr;
    if (drop < 0.3) {
      // A passage: straight across to the wall's foot.
      for (let j = 0; j < NG - 11; j++) gp(lerp(c.er, c.dr, j / (NG - 12)), 0.02);
    } else {
      const steep = drop > 12;
      const run = Math.max(1.2, drop * (steep ? STEEP : 0.9));
      const nd = 8;
      const foot = wet ? Math.max(c.fr, wy - 1.4) : c.fr;
      const cut = wet ? clamp((0.05 - foot) / drop + 0.02, 0.05, 1) : 1;
      for (let j = 1; j <= nd; j++) {
        // Down the cliff: outcrops and ledges on the way.
        const t = (j / nd) * cut;
        const y = -drop * t;
        const x = run * (steep ? Math.pow(t, 0.8) : t) + (n(s / 8 + 11, y / 7 + 3) - 0.5) * Math.min(9, drop * 0.16) * smoothstep(0, 0.25, t) * 1.2 + lip;
        gp(c.er + x, y + (steep ? 0 : (n(s / 4, j * 1.3) - 0.5) * 0.35));
      }
      const x0 = c.er + run;
      for (let j = 0; j < NG - 11 - nd; j++) {
        const t = (j + 1) / (NG - 11 - nd);
        const d = lerp(x0, c.dr, t);
        gp(d, foot + (n(s / 21 + 5, d / 19) - 0.35) * Math.min(6, drop * 0.09) * (1 - t * 0.5) * (wet ? 0 : 1), wet ? 1 : 0);
      }
    }
  }
  yield;
  // ---- Slopes and faces ----
  const NRM = new Float32Array(rings.length * NT * 3);
  const get = (i: number, j: number, o: number) => pos[(i * NT + j) * 3 + o];
  const seg = [[0, NW + 1], [NW + 1, NT]];
  for (let i = 1; i < rings.length - 1; i++)
    for (const [a, b] of seg)
      for (let j = a; j < b; j++) {
        const j0 = Math.max(a, j - 1), j1 = Math.min(b - 1, j + 1);
        const ax = get(i + 1, j, 0) - get(i - 1, j, 0), ay = get(i + 1, j, 1) - get(i - 1, j, 1), az = get(i + 1, j, 2) - get(i - 1, j, 2);
        const bx = get(i, j1, 0) - get(i, j0, 0), by = get(i, j1, 1) - get(i, j0, 1), bz = get(i, j1, 2) - get(i, j0, 2);
        const o = (i * NT + j) * 3;
        // (Into the hall: the wall's points run right to left, the ground's left to right.)
        const f = a ? -1 : -1;
        NRM[o] = f * (ay * bz - az * by);
        NRM[o + 1] = f * (az * bx - ax * bz);
        NRM[o + 2] = f * (ax * by - ay * bx);
      }
  yield;
  const base = solid.count;
  for (let i = 1; i < rings.length - 1; i++)
    for (let j = 0; j < NT; j++) {
      const o = (i * NT + j) * 3;
      let ny = NRM[o + 1];
      // (The ground faces up whatever the arithmetic says of a sliver.)
      const f = j > NW && ny < 0 ? -1 : 1;
      ny *= f;
      A.setRGB(cols[o], cols[o + 1], cols[o + 2]);
      solid.vert(pos[o], pos[o + 1], pos[o + 2], NRM[o] * f, ny, NRM[o + 2] * f, A);
    }
  for (let i = 0; i + 1 < rings.length - 2; i++)
    for (const [a, b] of seg)
      for (let j = a; j + 1 < b; j++) {
        const q = (i + 1) * NT + j;
        if (hide[q] + hide[q + 1] + hide[q + NT] + hide[q + NT + 1] > 1) continue;
        const v = base + i * NT + j;
        solid.tri(v, v + NT, v + NT + 1);
        solid.tri(v, v + NT + 1, v + 1);
      }
}

/** A boulder: broken flat faces, each its own tone and inked at its edges, sunk a little into the ground. */
export function boulder(solid: Solid, r: RNG, x: number, y: number, z: number, rad: number, h: number, c: THREE.Color): void {
  const n = rad < 0.2 ? 4 : r.int(5, 7);
  const turn = r.range(0, 6.28);
  const lx = r.range(-0.25, 0.25) * rad, lz = r.range(-0.25, 0.25) * rad;
  const ring = (q: number, up: number, k: number) => Array.from({ length: n }, (_, i): [number, number, number] => {
    const a = turn + ((i + r.range(-0.22, 0.22)) / n) * Math.PI * 2;
    const e = rad * q * r.range(0.82, 1.14);
    return [x + Math.cos(a) * e + lx * k, y + h * up * (k ? r.range(0.86, 1.1) : 1), z + Math.sin(a) * e + lz * k];
  });
  const A0 = ring(1, -0.15, 0), A1 = ring(0.96, 0.55, 0.5), A2 = ring(0.55, 1, 1);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    A.copy(c).multiplyScalar(r.range(0.78, 1.12));
    solid.quad(A0[j], A0[i], A1[i], A1[j], A);
    A.copy(c).multiplyScalar(r.range(0.95, 1.3));
    if (rad > 0.2) solid.quad(A1[j], A1[i], A2[i], A2[j], A);
  }
  const T = rad > 0.2 ? A2 : A1;
  const m = T.reduce((p, q) => [p[0] + q[0] / n, p[1] + q[1] / n, p[2] + q[2] / n], [0, 0, 0]) as [number, number, number];
  A.copy(c).multiplyScalar(1.3);
  for (let i = 0; i < n; i++) solid.face3(T[(i + 1) % n], T[i], m, A);
}

/** A cushion of moss, or a knob of worn rock: a low lump. */
export function lump(solid: Solid, r: RNG, x: number, y: number, z: number, rad: number, h: number, c: THREE.Color): void {
  const ph = r.range(0, 6);
  solid.lathe(x, y - h * 0.25, z, [[rad, 0], [rad * 0.98, h * 0.45], [rad * 0.72, h * 0.9], [rad * 0.3, h * 1.18], [0.02, h * 1.25]], 9, c, 0, (i, a) => 1 + 0.16 * Math.sin(a * 2 + ph + i) + 0.1 * Math.sin(a * 5 + ph));
}

/** A spike of dripstone: rings swelling and pinching from the root to the tip. `h` < 0 hangs down. */
export function spike(solid: Solid, r: RNG, x: number, y: number, z: number, rad: number, h: number, c: THREE.Color, sides = 7): void {
  const n = Math.abs(h) > 14 ? 7 : 5;
  const prof: [number, number][] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    prof.push([rad * (Math.pow(1 - t, 1.35) * (0.86 + 0.28 * r.next()) + 0.015) * (i === 0 ? 1.35 : 1), h * t]);
  }
  const ph = r.range(0, 6);
  const tip = c.clone().multiplyScalar(1.3);
  solid.lathe(x, y, z, prof, sides, (t) => A.copy(c).lerp(tip, t).clone(), 0, (i, a) => 1 + 0.12 * Math.sin(a * 3 + ph) + 0.06 * Math.sin(a * 5 + i), r.range(-0.03, 0.03) * Math.abs(h), r.range(-0.03, 0.03) * Math.abs(h));
}

/** A column from floor to roof, flared at both ends and fluted, with skirts of dripstone on the way up. */
export function column(solid: Solid, r: RNG, x: number, y0: number, z: number, y1: number, rad: number, c: THREE.Color, sides = 12): void {
  const H = y1 - y0;
  const n = 15;
  const prof: [number, number][] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const waist = 0.42 + 0.95 * Math.pow(Math.abs(t - 0.52) * 2, 2.6);
    const skirt = i % 3 === 1 && i > 1 && i < n - 1 ? 1.3 : 1;
    prof.push([rad * waist * skirt * r.range(0.9, 1.1), H * t]);
  }
  const ph = r.range(0, 6);
  const pale = c.clone().multiplyScalar(1.22);
  solid.lathe(x, y0, z, prof, sides, (t) => A.copy(c).lerp(pale, 1 - Math.abs(t - 0.5) * 2).clone(), 0, (i, a) => 1 + 0.1 * Math.sin(a * 5 + ph + i * 0.35) + 0.07 * Math.sin(a * 3 + i * 0.7));
}

/** How thick each place grows with dripstone: hanging per piece, standing per piece, great columns per piece. */
const GROWTH: Record<PlaceKind, [number, number, number]> = {
  down: [0, 0, 0],
  hall: [26, 16, 0.9],
  city: [16, 0, 0.35],
  crystal: [16, 10, 0.5],
  lake: [30, 7, 0.5],
  garden: [16, 10, 0.55],
};

/** The great columns standing in piece i, worked out from the plan alone (the lookouts on them, their bridges and lamps ask too). */
export interface Column {
  s: number;
  d: number;
  /** Its foot and head over the road, its girth, how pale it is. */
  foot: number;
  top: number;
  r: number;
  pale: number;
  seed: number;
}
export function columnsIn(plan: CavernPlan, i: number): Column[] {
  if (i < 0) return [];
  const s0 = i * PIECE;
  const pl = plan.placeAt(s0 + PIECE / 2);
  const r = new RNG(hash3(plan.seed, i, 733));
  const out: Column[] = [];
  const m = Math.floor(GROWTH[pl.kind][2] + r.next());
  for (let k = 0; k < m; k++) {
    const s = s0 + r.next() * PIECE;
    const u = r.next(), v = r.next(), g = r.range(0.055, 0.085), pale = r.range(0.95, 1.15);
    if (s > pl.b - 60 || s < pl.a + 60) continue;
    // (Not in front of the city.)
    if (pl.kind === 'city' && s > pl.a + 190 && s < pl.b - 170) continue;
    const x = plan.section(s);
    const d = pl.kind === 'lake' ? (u < 0.6 ? lerp(34, 170, v) : -lerp(30, 90, v)) : pl.kind === 'city' ? lerp(44, 60, v) : lerp(x.er + Math.max(pl.kind === 'garden' ? 27 : 12, Math.abs(x.fr) * 0.45), x.dr * 0.72, Math.pow(v, 1.5));
    const foot = Number.isNaN(pl.water) ? x.fr - 1 : pl.water - pl.level - 1;
    out.push({ s, d, foot, top: roofAt(x, d) + 4, r: (x.roof - x.fr) * g, pale, seed: hash3(plan.seed, i, 740 + k) });
  }
  return out;
}

function* dripstone(p: Piece): Generator<void, void, void> {
  const { plan, solid } = p;
  const mid = (p.s0 + p.s1) / 2;
  const pl = p.place(mid);
  const [hang, stand, cols] = GROWTH[pl.kind];
  if (!hang) return;
  const r = p.rng(21);
  const [w, rf] = ROCK[pl.kind];
  const c = new THREE.Color();
  for (let k = 0; k < hang + stand; k++) {
    const s = p.s0 + r.next() * (p.s1 - p.s0);
    const u = r.next(), v = r.next(), e = r.next();
    if (plan.open(pl, s) < 0.98 || s > pl.b - 24 || s < pl.a + 24) continue;
    const x = p.section(s);
    const down = k < hang;
    // Across: anywhere but over (or near) the road. (On the ground, only where there is ground.)
    const lo = pl.kind === 'lake' ? x.dl * 0.8 : 11;
    let d = lerp(lo, x.dr * 0.92, down ? u : Math.pow(u, 1.4));
    if (pl.kind === 'lake' && Math.abs(d) < 14) d = d < 0 ? -14 - u * 8 : 12 + u * 8;
    if (down) {
      const top = roofAt(x, d) + 4;
      const len = (x.roof - Math.max(x.fr, -10)) * (0.1 + 0.34 * v * v) * (e < 0.12 ? 1.5 : 1);
      const rad = len * r.range(0.07, 0.13);
      const q = p.at(s, d, top);
      spike(solid, r, q[0], q[1], q[2], rad, -len, c.copy(rf).multiplyScalar(r.range(0.85, 1.15)), len > 20 ? 9 : 7);
    } else {
      if (d < 20 && pl.kind === 'hall') d += 16;
      const g = plan.rel(x, d);
      const wet = !Number.isNaN(pl.water);
      const h = (x.roof - x.fr) * (0.05 + 0.16 * v * v);
      const q = p.at(s, d, wet ? Math.max(g, pl.water - p.route.roadY(s) - 1) : g - 0.5);
      spike(solid, r, q[0], q[1], q[2], h * r.range(0.2, 0.32), h, c.copy(w).multiplyScalar(r.range(0.85, 1.1)));
    }
  }
  yield;
  // The great columns: some close enough to tower over the car.
  void cols;
  for (const m of columnsIn(plan, p.i)) {
    const q = p.at(m.s, m.d, 0);
    column(solid, new RNG(m.seed), q[0], q[1] + m.foot, q[2], q[1] + m.top, m.r, c.copy(w).lerp(rf, 0.35).multiplyScalar(m.pale), 14);
  }
}

/** The roof's height over the road, d across (the skin's own curve, without its lumps). */
export function roofAt(x: { dl: number; dr: number; fr: number; roof: number }, d: number): number {
  const t = clamp((d - (x.dl + x.dr) / 2) / ((x.dr - x.dl) / 2), -1, 1);
  return x.fr + (x.roof - x.fr) * Math.pow(Math.sqrt(Math.max(0, 1 - t ** 4)), 0.78);
}
/** How far across the right wall stands at a height over the road (roofAt the other way round). */
export function wallAt(x: { dl: number; dr: number; fr: number; roof: number }, y: number): number {
  const u = clamp((y - x.fr) / (x.roof - x.fr), 0, 0.995);
  return (x.dl + x.dr) / 2 + ((x.dr - x.dl) / 2) * Math.pow(1 - Math.pow(u, 2 / 0.78), 0.25);
}
/** A place's rock colours: wall, roof, ground. */
export const rockOf = (k: PlaceKind) => ROCK[k];

export const rock: Part = {
  *build(p) {
    yield* skin(p);
    yield;
    yield* dripstone(p);
  },
};
