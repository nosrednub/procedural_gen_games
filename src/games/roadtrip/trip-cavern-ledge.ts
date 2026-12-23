// Under the mountain: what lies along the ledge beside the road in the great cavern and the city: boulders,
// stumps of dripstone, cushions of moss with small ferns, a few crystals where the rock has cracked. It is
// what goes past closest, so there is always something between the hand and the drop.
import * as THREE from 'three';
import type { Part } from './trip-cavern-piece';
import { fern, lump } from './trip-cavern-garden';
import { cluster } from './trip-cavern-crystal';
import { boulder, rockOf, spike } from './trip-cavern-rock';
import { edge } from './trip-cavern-road';
import { bridgeAt } from './trip-cavern-plan';

const MOSS = [0x4c7050, 0x43685a, 0x5f7a4a].map((h) => new THREE.Color(h));
const BLUE = new THREE.Color(0x6fd0e8);

export const ledge: Part = {
  *build(p) {
    const { plan, solid, glow, s0, s1 } = p;
    const pl = p.place((s0 + s1) / 2);
    if (pl.kind === 'down') return;
    const r = p.rng(91);
    const hall = pl.kind === 'hall';
    const rk = rockOf(pl.kind)[0];
    const c = new THREE.Color();
    if (hall || pl.kind === 'city') {
      for (let i = 0; i < (hall ? 70 : 26); i++) {
        const s = r.range(s0, s1), u = r.next(), v = r.next();
        if (plan.open(pl, s) < 0.98 || (pl.kind === 'city' && Math.abs(s - bridgeAt(pl)) < 6)) continue;
        const x = p.section(s);
        const rail = edge(plan, pl, s) !== '';
        const left = i % 5 === 4;
        // (Right on the lip, or against the wall across the road.)
        const d = left ? Math.min(-8, x.dl + 1 + u * 2.4) : x.er - 0.1 + u * 0.55 + (rail ? 0.25 : 0);
        const q = p.at(s, d, 0);
        if (v < 0.42) lump(solid, r, q[0], q[1], q[2], 0.2 + v * 0.5, 0.1 + v * 0.35, r.pick(MOSS));
        else if (v < 0.58) fern(solid, r, q[0], q[1], q[2], 0.4 + u * 0.35, r.pick(MOSS));
        else if (v < 0.86) boulder(solid, r, q[0], q[1], q[2], 0.22 + (v - 0.58) * 1.7, 0.22 + (v - 0.58) * 1.9, c.copy(rk).multiplyScalar(r.range(0.8, 1.1)));
        else if (v < 0.95 || !hall) spike(solid, r, q[0], q[1] - 0.1, q[2], 0.16, 0.5 + u * 0.5, rk);
        else {
          const big = 0.7 + u * 0.7;
          cluster(solid, r, q[0], q[1], q[2], big, 5, BLUE);
          glow.dot(q[0], q[1] + big * 0.5, q[2], big * 1.2, BLUE, 0.25);
          if (!left) {
            p.things.push({ kind: 'crystal', s, x: q[0] + p.ox, y: q[1] + big * 0.75, z: q[2] + p.oz, n: 1 });
            p.pass.push({ s, w: 1.8, c: BLUE.clone().multiplyScalar(0.4) });
          }
        }
        if (i % 12 === 11) yield;
      }
    }
    // Loose stones along the edge, everywhere the ground is bare.
    if (pl.kind !== 'garden' && pl.kind !== 'lake')
      for (let i = 0; i < 70; i++) {
        const s = r.range(s0, s1);
        if (plan.open(pl, s) < 0.98) continue;
        const x = p.section(s);
        const w = Math.pow(r.next(), 0.6);
        const d = i % 6 === 5 ? -7.4 - w * 1.5 : 4.45 + w * (x.er - 4.4);
        const q = p.at(s, d, 0);
        const k = r.range(0.04, 0.13);
        boulder(solid, r, q[0], q[1], q[2], k, k * r.range(0.6, 1), c.copy(rk).multiplyScalar(r.range(0.8, 1.25)));
      }
  },
};
