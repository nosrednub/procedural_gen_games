// Under the sea: the sea bed itself, from the hills behind the road to the far side of whatever lies beyond the
// child's window, in one skin. Sand drifts a little over the road's edges.
import * as THREE from 'three';
import { lerp, smoothstep, clamp } from '../../engine/rng';
import { KIND } from './trip-sea-mat';
import type { Part } from './trip-sea-piece';
import type { PlaceKind } from './trip-sea-plan';

const c = (h: number) => new THREE.Color(h);
/** The sand of each place, and what the ground is where it is steep or lumpy. */
const SAND: Record<PlaceKind, [THREE.Color, THREE.Color]> = {
  beach: [c(0xe8d8b4), c(0xd2b88c)],
  coral: [c(0xe0d2ba), c(0xa88c94)],
  kelp: [c(0xb4ac8c), c(0x6c8468)],
  city: [c(0xdccfae), c(0x9fa08c)],
  wreck: [c(0xcdbb92), c(0x7f8878)],
  edge: [c(0xe6d6ac), c(0x8a7f8c)],
  jelly: [c(0x9c96b0), c(0x6a6690)],
};
/** Across, from far left to far right: close together near the road. */
const D = [-190, -130, -92, -66, -48, -36, -27, -20, -15, -11.5, -9, -7.4, -6.4, -5.7, -5.15, -1.4, 2.42, 3, 3.7, 4.5, 5.6, 7, 9, 11.5, 14.5, 18, 22.5, 28, 35, 44, 55, 69, 86, 108, 136, 172, 215, 270];
const N = D.length;
const STEP = 4;
const A = new THREE.Color();
const B = new THREE.Color();

export const ground: Part = function* (p) {
  const { plan, solid } = p;
  const n = plan.noise;
  const rings = Math.round((p.s1 - p.s0) / STEP) + 3;
  const pos = new Float32Array(rings * N * 3);
  const hs = new Float32Array(rings * N);
  for (let i = 0; i < rings; i++) {
    const s = p.s0 + (i - 1) * STEP;
    const q = Math.max(0, s);
    // (A drop's edge is drawn close: the skin's points go where the lip is.)
    for (let j = 0; j < N; j++) {
      let d = D[j];
      let y: number;
      if (j === 14) (d += (n(s / 7, 21) - 0.5) * 1.1), (y = 0.045);
      else if (j === 16) (d += (n(s / 6, 33) - 0.5) * 0.8), (y = 0.045);
      else if (j === 15) y = -0.12;
      else y = plan.rel(q, d) + (j < 14 || j > 16 ? 0.05 + (Math.abs(d) < 12 ? (n(s / 3.1, d / 2.2) - 0.5) * 0.16 * smoothstep(3.4, 6, Math.abs(d)) : 0) : 0);
      const v = p.at(s, d, y);
      const k = (i * N + j) * 3;
      pos[k] = v[0];
      pos[k + 1] = v[1];
      pos[k + 2] = v[2];
      hs[i * N + j] = y;
    }
    if (i % 8 === 7) yield;
  }
  const base = solid.count;
  const P = (i: number, j: number, o: number) => pos[(i * N + j) * 3 + o];
  for (let i = 1; i < rings - 1; i++) {
    const s = p.s0 + (i - 1) * STEP;
    const m = plan.mix(s, 90);
    for (let j = 0; j < N; j++) {
      const j0 = Math.max(0, j - 1), j1 = Math.min(N - 1, j + 1);
      const ax = P(i + 1, j, 0) - P(i - 1, j, 0), ay = P(i + 1, j, 1) - P(i - 1, j, 1), az = P(i + 1, j, 2) - P(i - 1, j, 2);
      const bx = P(i, j1, 0) - P(i, j0, 0), by = P(i, j1, 1) - P(i, j0, 1), bz = P(i, j1, 2) - P(i, j0, 2);
      const nx = -(ay * bz - az * by), ny = -(az * bx - ax * bz), nz = -(ax * by - ay * bx);
      const l = Math.hypot(nx, ny, nz) || 1;
      const steep = 1 - ny / l;
      const d = D[j];
      const wild = clamp(smoothstep(0.1, 0.3, steep) + smoothstep(0.5, 0.56, n(s / 21 + 80, d / 17)) * smoothstep(5, 9, Math.abs(d + 1)) * 0.8, 0, 1);
      A.copy(SAND[m.a.kind][0]).lerp(B.copy(SAND[m.b.kind][0]), m.k);
      B.copy(SAND[m.a.kind][1]).lerp(C.copy(SAND[m.b.kind][1]), m.k);
      A.lerp(B, wild).multiplyScalar(lerp(0.9, 1.06, n(s / 11 + 300, d / 9)));
      solid.vert(P(i, j, 0), P(i, j, 1), P(i, j, 2), nx, ny, nz, A, 0, 0, 0, 0, steep > 0.42 ? KIND.ROCK : KIND.SAND);
    }
  }
  for (let i = 0; i + 1 < rings - 2; i++)
    for (let j = 0; j + 1 < N; j++) {
      // (Under the asphalt there is nothing to see.)
      if (j === 14 || j === 15) continue;
      const v = base + i * N + j;
      solid.tri(v, v + N, v + N + 1);
      solid.tri(v, v + N + 1, v + 1);
    }
};
const C = new THREE.Color();
