// Under the mountain: the dark lake. The road goes over on a low causeway; the roof is pricked all over with
// glow-worms, a second starry sky, and every one of them shows again in the still water. Pale fish with no
// eyes go round slowly just under the surface, and small rafts carry a lamp each, moored out in the dark.
import * as THREE from 'three';
import { lerp } from '../../engine/rng';
import { HALO, SPARK, FISH } from './trip-geo';
import type { Part, RoadLamp } from './trip-cavern-piece';
import { roofAt, rockOf, spike } from './trip-cavern-rock';
import { GOLD, WARM, lantern } from './trip-cavern-road';

const WORM = [0x9ff4ff, 0x7fe0ff, 0xa8ffe4].map((h) => new THREE.Color(h));
const PALE = new THREE.Color(0xcfe8ea);
const STONE = new THREE.Color(0x8c92a0);
const RAFT = new THREE.Color(0x76583e);
const DEEP = new THREE.Color(0x35c0c8);
/** Metres between the moored rafts. */
const RAFTS = 95;

export const lake: Part = {
  lamps(plan, s0, s1, out: RoadLamp[]) {
    const p = plan.placeAt((s0 + s1) / 2);
    if (p.kind !== 'lake') return;
    for (let s = Math.ceil(s0 / RAFTS) * RAFTS; s < s1; s += RAFTS) out.push({ s, d: 30, y: 1.5, c: GOLD, r: 9 });
    for (let s = Math.ceil(s0 / 40) * 40; s < s1; s += 40) out.push({ s, d: 60, y: 40, c: DEEP, r: 60 }, { s: s + 20, d: -50, y: 40, c: DEEP, r: 60 });
  },
  *build(p) {
    const { plan, solid, glow, s0, s1 } = p;
    const pl = p.place((s0 + s1) / 2);
    if (pl.kind !== 'lake') return;
    const r = p.rng(71);
    const wy = pl.water - pl.level;
    // ---- The glow-worms: in drifts, thick here and thin there ----
    for (let i = 0; i < 900; i++) {
      const s = r.range(s0, s1);
      const far = i % 3 === 0;
      const d = far ? r.range(110, 250) : lerp(-110, 170, r.next());
      if (plan.open(pl, s) < 0.98 || plan.noise(s / 26 + 9, d / 26) < 0.36 + r.next() * 0.3) continue;
      const q = p.at(s, d, roofAt(p.section(s), d) - (far ? 26 * Math.pow(r.next(), 1.4) : r.range(2, 7)));
      glow.dot(q[0], q[1], q[2], r.range(0.09, 0.2), WORM[r.int(0, 2)], r.range(0.6, 1), SPARK, r.next(), r.range(0.2, 0.7), 0, 0.55);
      if (i % 9 === 0) glow.dot(q[0], q[1], q[2], r.range(1.2, 2.4), WORM[1], 0.16, HALO);
    }
    yield;
    // ---- The causeway's edge: big squared stones, a gap here and there ----
    for (let s = s0; s < s1; s += 3.2) {
      if (plan.open(pl, s) < 0.98) continue;
      const yaw = p.yaw(s);
      for (const d of [4.95, -7.5]) {
        if (r.chance(0.12)) continue;
        const q = p.at(s + r.range(-0.2, 0.2), d + r.range(-0.06, 0.06), -0.78);
        solid.box(q[0], q[1], q[2], r.range(2.5, 3), 0.7 + r.range(0.12, 0.3), 0.8, yaw + r.range(-0.03, 0.03), STONE, STONE, 0.94);
      }
    }
    // ---- Fish, and the glow of things deep down ----
    for (let i = 0; i < 13; i++) {
      const s = r.range(s0, s1), d = r.chance(0.8) ? r.range(11, 26) : -r.range(12, 30);
      if (plan.open(pl, s) < 0.98) continue;
      const q = p.at(s, d, wy + 0.02);
      const R = r.range(3, 7);
      const v = r.range(0.5, 1) / R * (r.chance(0.5) ? 1 : -1);
      const m = r.int(1, 4);
      for (let k = 0; k < m; k++) glow.dot(q[0], q[1], q[2], r.range(0.7, 1.4), PALE, r.range(0.22, 0.42), FISH, r.next() * 0.2 + k * 0.07, v, R + k * 1.3, 0);
    }
    for (let i = 0; i < 12; i++) {
      const s = r.range(s0, s1), d = r.chance(0.75) ? r.range(8, 70) : -r.range(10, 60);
      if (plan.open(pl, s) < 0.98) continue;
      const q = p.at(s, d, wy + 0.01);
      const R = r.range(1.2, 4);
      glow.pool(q[0], q[1], q[2], R, R * r.range(0.6, 1), r.range(0, 3), DEEP, r.range(0.08, 0.2));
    }
    yield;
    // ---- Rafts at their moorings, a lamp on each ----
    for (let s = Math.ceil(s0 / RAFTS) * RAFTS; s < s1; s += RAFTS) {
      if (plan.open(pl, s) < 0.98 || s > pl.b - 40 || s < pl.a + 40) continue;
      const d = 24 + plan.noise(s, 3) * 16;
      const q = p.at(s, d, wy - 0.1);
      const yaw = r.range(0, 3);
      for (let k = -2; k <= 2; k++) solid.bar([q[0] + Math.cos(yaw) * 1.8 - Math.sin(yaw) * k * 0.42, q[1] + 0.2, q[2] + Math.sin(yaw) * 1.8 + Math.cos(yaw) * k * 0.42], [q[0] - Math.cos(yaw) * 1.8 - Math.sin(yaw) * k * 0.42, q[1] + 0.2, q[2] - Math.sin(yaw) * 1.8 + Math.cos(yaw) * k * 0.42], 0.22, RAFT, 6);
      solid.bar(q, [q[0], q[1] + 2.6, q[2]], 0.06, RAFT, 5);
      solid.bar([q[0], q[1] + 2.6, q[2]], [q[0] + 0.5, q[1] + 2.5, q[2]], 0.04, RAFT, 4);
      lantern(solid, glow, q[0] + 0.5, q[1] + 2.5, q[2], 1.6, yaw);
      glow.dot(q[0], q[1] + 1.6, q[2], 4.5, WARM, 0.22);
    }
    // Teeth of rock standing out of the water.
    for (let i = 0; i < 5; i++) {
      const s = r.range(s0, s1), d = r.chance(0.7) ? r.range(12, 90) : -r.range(14, 60);
      if (plan.open(pl, s) < 0.98) continue;
      const q = p.at(s, d, wy - 0.6);
      const h = r.range(1.4, 5);
      spike(solid, r, q[0], q[1], q[2], h * 0.34, h, rockOf('lake')[0]);
      spike(solid, r, q[0] + h * 0.35, q[1], q[2] + h * 0.2, h * 0.22, h * 0.55, rockOf('lake')[0]);
    }
  },
};
