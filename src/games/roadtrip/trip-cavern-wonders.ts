// Under the mountain: the great cavern's own sights. Daylight falling through holes in the roof with motes
// drifting in it; water that comes out of the rock high up and falls all the way to the lake below (one fall
// close enough to the road to wet a hand); and small lookouts built round some of the columns, lamps lit,
// with rope bridges slung from one to the next.
import * as THREE from 'three';
import { RNG, hash3, lerp } from '../../engine/rng';
import { HALO, SPARK, type V3 } from './trip-geo';
import { shafts, type CavernPlan, type Place } from './trip-cavern-plan';
import { PIECE, type Part, type Piece, type RoadLamp } from './trip-cavern-piece';
import { columnsIn, roofAt, rockOf, spike, type Column } from './trip-cavern-rock';
import { GOLD, lantern } from './trip-cavern-road';
import { house, WINDOW } from './trip-cavern-house';

const DAY = new THREE.Color(0.62, 0.9, 0.95);
const DAYLIT = new THREE.Color(0.92, 1, 0.96);
const MIST = new THREE.Color(0.35, 0.6, 0.68);
const PLANK = new THREE.Color(0x86613f);
const ROPE = new THREE.Color(0x6d5a48);

export interface Fall { s: number; d: number; wide: number; near: boolean }
/** The waterfalls of a place: big ones across the hall, and one beside the road. */
export function falls(plan: CavernPlan, p: Place): Fall[] {
  const r = new RNG(hash3(p.seed, 6, 61));
  const out: Fall[] = [];
  if (p.kind === 'hall') {
    for (let s = p.a + r.range(120, 200); s < p.b - 120; s += r.range(210, 330)) out.push({ s, d: plan.section(s).dr * r.range(0.66, 0.82), wide: r.range(12, 24), near: false });
    out.push({ s: p.a + (p.b - p.a) * r.range(0.3, 0.36), d: 7.2, wide: 9, near: true });
    out.push({ s: p.a + (p.b - p.a) * r.range(0.72, 0.8), d: 7.6, wide: 6, near: true });
  } else if (p.kind === 'lake') {
    out.push({ s: p.a + (p.b - p.a) * r.range(0.4, 0.55), d: r.range(48, 70), wide: 12, near: false });
  } else if (p.kind === 'city') {
    out.push({ s: p.b - 130, d: plan.section(p.b - 130).dr * 0.62, wide: 15, near: false });
  }
  return out;
}
/** Which columns have a lookout, and how high over the road its floor is. */
export const perch = (c: Column): number | null => {
  const r = new RNG(c.seed ^ 0x51);
  return r.chance(0.72) && c.d < 210 ? lerp(Math.max(c.foot + 24, -34), Math.min(26, c.top - 40), r.next()) : null;
};
/** How thick a column is at a height over the road. */
export const girth = (c: Column, y: number) => c.r * (0.42 + 0.95 * Math.pow(Math.abs((y - c.foot) / (c.top - c.foot) - 0.52) * 2, 2.6)) * 1.12;

function* shaftsAndFalls(p: Piece): Generator<void, void, void> {
  const { plan, glow, solid, s0, s1 } = p;
  const pl = p.place((s0 + s1) / 2);
  const r = p.rng(52);
  for (const h of shafts(plan, pl)) {
    if (h.s < s0 || h.s >= s1) continue;
    const x = { ...p.section(h.s) };
    const top = roofAt(x, h.d) - 1.5;
    const a = p.at(h.s, h.d, top), b = p.at(h.s + h.lean, h.d - 8, x.fr);
    // The hole itself: a ragged ring of rock round a patch of day.
    const n = 11;
    const ring: V3[] = [], out: V3[] = [];
    for (let i = 0; i < n; i++) {
      const t = (i / n) * Math.PI * 2;
      const q = h.r * r.range(0.72, 1.12);
      ring.push([a[0] + Math.cos(t) * q, a[1] - r.range(0, 2), a[2] + Math.sin(t) * q]);
      out.push([a[0] + Math.cos(t) * q * 1.7, a[1] + 9, a[2] + Math.sin(t) * q * 1.7]);
    }
    const mid = solid.vert(a[0], a[1] + 2, a[2], 0, -1, 0, DAYLIT, 1);
    const at = ring.map((q) => solid.vert(q[0], q[1] + 1, q[2], 0, -1, 0, DAYLIT, 1));
    for (let i = 0; i < n; i++) solid.tri(mid, at[i], at[(i + 1) % n]);
    const c = rockOf(pl.kind)[1];
    for (let i = 0; i < n; i++) solid.quad(ring[i], ring[(i + 1) % n], out[(i + 1) % n], out[i], c, 0, true);
    glow.shaft(a, b, h.r * 0.9, h.r * 2.3, DAY, pl.kind === 'hall' ? 0.34 : 0.26);
    glow.dot(a[0], a[1] - 3, a[2], h.r * 3.2, DAY, 0.4);
    glow.pool(b[0], b[1] + (pl.kind === 'hall' ? 3 : 0.6), b[2], h.r * 3, h.r * 2.6, 0, DAY, 0.4);
    // Motes drifting down through it.
    for (let i = 0; i < 46; i++) {
      const t = Math.pow(r.next(), 0.8);
      const w = lerp(h.r * 0.8, h.r * 2, t);
      glow.dot(lerp(a[0], b[0], t) + r.range(-w, w), lerp(a[1], b[1], t), lerp(a[2], b[2], t) + r.range(-w, w), r.range(0.1, 0.24), DAYLIT, r.range(0.3, 0.8), SPARK, r.next(), r.range(0.1, 0.3), r.range(2, 5), 0.6);
    }
  }
  yield;
  for (const f of falls(plan, pl)) {
    if (f.s < s0 || f.s >= s1) continue;
    const x = { ...p.section(f.s) };
    const road = p.route.roadY(f.s);
    const top = roofAt(x, f.d) + (f.near ? 0 : 6);
    const foot = Number.isNaN(pl.water) ? x.fr : pl.water - road;
    p.addFall(f.s, f.d, top, foot, f.wide, r.next(), f.near ? 1.2 : 5);
    // The lip it comes out over, and the rock behind it.
    const c = rockOf(pl.kind)[0].clone().multiplyScalar(0.8);
    for (let i = -2; i <= 2; i++) {
      const q = p.at(f.s + i * f.wide * 0.3, f.d + (f.near ? 2.5 : 6), top + 4);
      spike(solid, r, q[0], q[1], q[2], f.wide * 0.34, -(f.near ? 9 : 26) * r.range(0.7, 1.3), c);
    }
    // Spray where it lands (and for the near one, blown over the ledge).
    for (let i = 0; i < 9; i++) {
      const q = p.at(f.s + r.range(-0.7, 0.7) * f.wide, f.d - r.range(0, 0.5) * f.wide, foot + r.range(0, 5));
      glow.dot(q[0], q[1], q[2], f.wide * r.range(0.35, 0.8), MIST, 0.12, HALO, r.next(), 0.5, f.wide * 0.08, 0.4);
    }
    if (f.near) {
      for (let i = 0; i < 40; i++) {
        const q = p.at(f.s + r.range(-1, 1) * f.wide, r.range(4.8, 6.6), r.range(0, 4));
        glow.dot(q[0], q[1], q[2], r.range(0.012, 0.03), DAYLIT, 0.7, SPARK, r.next(), r.range(0.6, 1.6), r.range(0.3, 0.8), 0.5);
      }
      const q = p.at(f.s, 5.6, 1.5);
      p.things.push({ kind: 'fall', s: f.s, x: q[0] + p.ox, y: q[1], z: q[2] + p.oz, n: f.wide });
    }
  }
}

export const wonders: Part = {
  lamps(plan, s0, _s1, out: RoadLamp[]) {
    const i = Math.round(s0 / PIECE);
    const pl = plan.placeAt(s0 + PIECE / 2);
    if (pl.kind !== 'hall') return;
    for (const c of columnsIn(plan, i)) {
      const y = perch(c);
      if (y === null) continue;
      const g = girth(c, y) + 3;
      out.push({ s: c.s, d: c.d - g, y: y + 4, c: GOLD, r: 24 }, { s: c.s - g, d: c.d, y: y + 4, c: GOLD, r: 24 });
    }
    for (const h of shafts(plan, pl)) if (h.s >= s0 && h.s < s0 + PIECE) out.push({ s: h.s, d: h.d - 6, y: plan.section(h.s).fr + 22, c: DAY, r: 62 });
  },
  *build(p) {
    const { plan, solid, glow } = p;
    const pl = p.place((p.s0 + p.s1) / 2);
    yield* shaftsAndFalls(p);
    if (pl.kind !== 'hall') return;
    yield;
    const mine = columnsIn(plan, p.i);
    const all = [...mine, ...columnsIn(plan, p.i + 1)];
    for (const c of mine) {
      const y = perch(c);
      if (y === null) continue;
      const r = new RNG(c.seed ^ 0x77);
      const g = girth(c, y);
      const o = p.at(c.s, c.d, y);
      const R = g + 5.2;
      // The deck: planks in a ring, on struts sprung from the column.
      const n = 14;
      for (let i = 0; i < n; i++) {
        const t = (i / n) * Math.PI * 2, t1 = ((i + 1) / n) * Math.PI * 2;
        const e = (k: number, q: number, h: number): V3 => [o[0] + Math.cos(k) * q, o[1] + h, o[2] + Math.sin(k) * q];
        solid.quad(e(t, g * 0.8, 0), e(t1, g * 0.8, 0), e(t1, R, 0), e(t, R, 0), PLANK);
        solid.quad(e(t, R, -0.5), e(t1, R, -0.5), e(t1, R, 0), e(t, R, 0), PLANK);
        solid.bar(e(t, g * 0.95, -5.5), e(t, R - 0.6, -0.3), 0.22, PLANK, 4);
        solid.bar(e(t, R - 0.2, 0), e(t, R - 0.2, 1.3), 0.08, PLANK, 4);
        solid.bar(e(t, R - 0.2, 1.3), e(t1, R - 0.2, 1.3), 0.07, PLANK, 4);
        if (i % 3 === 0) {
          const l = e(t, R - 0.2, 2.9);
          solid.bar(e(t, R - 0.2, 0), l, 0.07, PLANK, 4);
          lantern(solid, glow, l[0], l[1], l[2], 2.2, t, 0);
          glow.dot(l[0], l[1] - 0.6, l[2], 3.4, GOLD, 0.5);
        }
      }
      // Small houses on it, their windows lit.
      const m = 4 + Math.floor(r.next() * 3);
      const from = r.next() * 6;
      for (let i = 0; i < m; i++) {
        const t = from + (i / m) * Math.PI * 2;
        const q = g + 1.6;
        house(solid, r, o[0] + Math.cos(t) * q, o[1], o[2] + Math.sin(t) * q, r.range(3, 4.4), r.range(3.4, 7), 3.2, t + Math.PI / 2, 2);
      }
      glow.dot(o[0], o[1] + 3, o[2], g + 9, GOLD, 0.22);
      // A rope bridge to the next lookout, if there is one near enough.
      const next = all.find((q) => q.s > c.s + 1 && perch(q) !== null && Math.hypot(q.s - c.s, q.d - c.d) < 150);
      if (next) {
        const y1 = perch(next)!;
        const g1 = girth(next, y1);
        const e = p.at(next.s, next.d, y1);
        const dx = e[0] - o[0], dz = e[2] - o[2];
        const L = Math.hypot(dx, dz);
        const ux = dx / L, uz = dz / L;
        const a: V3 = [o[0] + ux * R, o[1], o[2] + uz * R];
        const b: V3 = [e[0] - ux * (g1 + 5.2), e[1], e[2] - uz * (g1 + 5.2)];
        const k = Math.max(8, Math.round((L - R - g1) / 5));
        const sag = L * 0.09;
        const pt = (t: number, side: number, up: number): V3 => [lerp(a[0], b[0], t) - uz * side, lerp(a[1], b[1], t) - sag * 4 * t * (1 - t) + up, lerp(a[2], b[2], t) + ux * side];
        for (let i = 0; i < k; i++) {
          const t = i / k, t1 = (i + 1) / k;
          solid.quad(pt(t, -0.9, 0), pt(t1, -0.9, 0), pt(t1, 0.9, 0), pt(t, 0.9, 0), PLANK);
          for (const sd of [-0.95, 0.95]) {
            solid.bar(pt(t, sd, 1.3), pt(t1, sd, 1.3), 0.06, ROPE, 3);
            solid.bar(pt(t, sd, 0), pt(t, sd, 1.3), 0.05, ROPE, 3);
          }
          if (i % 2 === 1) {
            const l = pt(t, 0.95, 1.5);
            glow.dot(l[0], l[1], l[2], 0.34, WINDOW, 1, SPARK);
            glow.dot(l[0], l[1], l[2], 1.9, GOLD, 0.4);
          }
        }
      }
      yield;
    }
  },
};
