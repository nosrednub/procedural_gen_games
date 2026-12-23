// Under the mountain: what people have built along the road. The passages' timber frames with a lantern on
// each and a rope to hold along the wall; in the halls the rail at the ledge's edge, and lantern posts with a
// cable hung between them, just out of the child's window.
import * as THREE from 'three';
import { clamp, smoothstep } from '../../engine/rng';
import type { Solid, Glow, V3 } from './trip-geo';
import { HALO, POOL } from './trip-geo';
import { bridgeAt, type CavernPlan, type Place } from './trip-cavern-plan';
import type { Part, Piece, RoadLamp } from './trip-cavern-piece';

export const GOLD = new THREE.Color(1.0, 0.56, 0.17);
export const WARM = new THREE.Color(1.0, 0.7, 0.32);
const WOOD = new THREE.Color(0x7a5636);
const WOOD2 = new THREE.Color(0x5f4430);
const IRON = new THREE.Color(0x3c3a40);
const BRASS = new THREE.Color(0xa87c3a);
const ROPE = new THREE.Color(0xb59468);
const FLAME = new THREE.Color(1.0, 0.66, 0.24);
void POOL;

/** Metres between the frames in a passage, and between the lantern posts in a hall. */
const FRAME = 12;
export const POST = 20;
/** The lantern posts' distance out, and how high the cable hangs from them. */
const POST_D = 4.85;
const CABLE_Y = 3.05;
const SAG = 1.15;
/** The rope along a passage's wall, and the rail along a ledge: how far out and how high. */
const ROPE_D = 4.62;
const ROPE_Y = 1.62;
const RAIL_D = 4.9;
const RAIL_Y = 0.98;

/** Is s in a passage (bored rock both sides)? */
const bored = (plan: CavernPlan, s: number) => {
  const p = plan.placeAt(s);
  return p.kind === 'down' || (p.kind !== 'hall' && s > p.b - 1) || s < p.a;
};

/**
 * What runs along the ledge at s: 'cable' (lantern posts and their cable), 'rail', or nothing, so the view
 * is now framed and now open. It changes every few posts, the same for everyone who asks.
 */
export function edge(plan: CavernPlan, p: Place, s: number): 'cable' | 'rail' | '' {
  if (p.kind === 'down' || s < p.a + 24 || s > p.b - 22) return '';
  if (p.kind === 'city' && Math.abs(s - bridgeAt(p)) < 7) return ''; // (the bridge's own way out)
  const u = plan.noise(Math.floor((s - p.a) / (POST * 7)) * 1.37 + (p.seed % 97), 400.5);
  if (p.kind === 'crystal') return '';
  if (p.kind === 'garden') return u > 0.62 ? 'cable' : '';
  if (p.kind === 'hall') return u > 0.56 ? 'cable' : u > 0.3 ? 'rail' : '';
  if (p.kind === 'lake') return u > 0.6 ? 'cable' : u > 0.42 ? 'rail' : '';
  return u > 0.42 ? 'cable' : 'rail';
}

/** The cable's height over the road between posts at whole multiples of POST. */
export const cableY = (s: number) => {
  const f = s / POST - Math.floor(s / POST);
  return CABLE_Y - SAG * 4 * f * (1 - f);
};

/** A lantern hanging from (x, y, z): a little roof, a glowing glass between bars, a base. Its top is at y. */
export function lantern(solid: Solid, glow: Glow, x: number, y: number, z: number, k = 1, yaw = 0, halo = 1): void {
  solid.box(x, y - 0.07 * k, z, 0.07 * k, 0.09 * k, 0.07 * k, yaw, IRON);
  solid.box(x, y - 0.17 * k, z, 0.3 * k, 0.11 * k, 0.3 * k, yaw, IRON, IRON, 0.35);
  solid.box(x, y - 0.46 * k, z, 0.21 * k, 0.29 * k, 0.21 * k, yaw, FLAME, FLAME, 1.15, 1);
  solid.box(x, y - 0.52 * k, z, 0.27 * k, 0.06 * k, 0.27 * k, yaw, BRASS);
  if (halo > 0) glow.dot(x, y - 0.32 * k, z, 1.25 * k, GOLD, 0.5 * halo, HALO, (x * 0.37 + z * 0.71) % 1, 1.1, 0, 0.12);
}

function timber(p: Piece, s: number): void {
  const { solid, glow } = p;
  const x = { ...p.section(s) };
  const l = -7.05, r = 4.72, top = x.roof - 0.75;
  const yaw = p.yaw(s);
  const post = (d: number, lean: number) => {
    const a = p.at(s, d, -0.1), b = p.at(s, d + lean, top);
    solid.bar(a, b, 0.17, WOOD, 6, 0.15);
    const f = p.at(s, d, -0.1);
    solid.box(f[0], f[1], f[2], 0.55, 0.3, 0.55, yaw, IRON);
  };
  post(l, 0.5);
  post(r, -0.45);
  const a = p.at(s, l - 0.2, top), b = p.at(s, r + 0.2, top);
  solid.bar(a, b, 0.19, WOOD2, 6);
  // The braces under the beam's ends.
  solid.bar(p.at(s, l + 0.45, top - 1.35), p.at(s, l + 1.75, top - 0.05), 0.1, WOOD, 5);
  solid.bar(p.at(s, r - 0.4, top - 1.35), p.at(s, r - 1.7, top - 0.05), 0.1, WOOD, 5);
}

export const road: Part = {
  lamps(plan, s0, s1, out: RoadLamp[]) {
    for (let k = Math.ceil(s0 / FRAME); k * FRAME < s1; k++) {
      const s = k * FRAME;
      if (!bored(plan, s)) continue;
      out.push({ s, d: 4.15, y: 2.35, c: GOLD, r: 9.5 });
      if (k % 2) out.push({ s, d: -6.3, y: 2.7, c: GOLD, r: 9 });
    }
    for (let k = Math.ceil(s0 / POST); k * POST < s1; k++) {
      const s = k * POST;
      const p = plan.placeAt(s);
      if (bored(plan, s)) continue;
      if (edge(plan, p, s) === 'cable' && edge(plan, p, s + POST) === 'cable') out.push({ s: s + POST / 2, d: POST_D, y: cableY(s + POST / 2) - 0.3, c: GOLD, r: 11 });
      if (edge(plan, p, s) === 'cable') out.push({ s, d: POST_D - 0.4, y: 2.9, c: GOLD, r: 12 });
      // (The wall side has its own, so the road is never without light.)
      if (s > p.a + 6 && s < p.b - 6 && p.kind !== 'lake' && p.kind !== 'garden' && k % 2 === 0) out.push({ s, d: plan.section(s).dl + 1.3, y: 3.1, c: GOLD, r: 15 });
    }
  },
  *build(p) {
    const { plan, solid, glow, s0, s1 } = p;
    // ---- The passages ----
    for (let k = Math.ceil(s0 / FRAME); k * FRAME < s1; k++) {
      const s = k * FRAME;
      if (!bored(plan, s)) continue;
      timber(p, s);
      const yaw = p.yaw(s);
      const a = p.at(s, 4.5, 2.95), h = p.at(s, 4.12, 2.9);
      solid.bar(a, h, 0.035, IRON, 4);
      lantern(solid, glow, h[0], h[1], h[2], 1.25, yaw);
      // (The road under it takes a pool of its light: the road has no lamps of its own.)
      const g = p.at(s, 1.2, 0.05);
      glow.pool(g[0], g[1], g[2], 4.6, 3.4, yaw, GOLD, 0.2);
      if (k % 2) {
        const b = p.at(s, -6.7, 3.2), c = p.at(s, -6.25, 3.15);
        solid.bar(b, c, 0.035, IRON, 4);
        lantern(solid, glow, c[0], c[1], c[2], 1.25, yaw);
      }
      // The rope along the wall, looped from frame to frame.
      if (bored(plan, s + FRAME)) {
        let prev: V3 = p.at(s, ROPE_D - 0.05, ROPE_Y);
        solid.bar(p.at(s, ROPE_D + 0.1, ROPE_Y), p.at(s, ROPE_D - 0.12, ROPE_Y + 0.02), 0.05, IRON, 5);
        for (let i = 1; i <= 6; i++) {
          const f = i / 6;
          const q = p.at(s + f * FRAME, ROPE_D - 0.05, ropeY(s + f * FRAME));
          solid.bar(prev, q, 0.032, ROPE, 5);
          prev = q;
        }
      }
    }
    yield;
    // ---- The halls ----
    for (let k = Math.ceil(s0 / POST); k * POST < s1; k++) {
      const s = k * POST;
      if (bored(plan, s)) continue;
      const pl = plan.placeAt(s);
      const yaw = p.yaw(s);
      const e = edge(plan, pl, s);
      if (e === 'cable') {
        const f = p.at(s, POST_D, -0.6), t = p.at(s, POST_D, CABLE_Y + 0.55);
        solid.box(f[0], f[1], f[2], 0.34, 0.95, 0.34, yaw, IRON, IRON, 0.7);
        solid.bar(f, t, 0.055, IRON, 6, 0.045);
        // A crook with the post's own lantern, over the road's edge.
        const c = p.at(s, POST_D - 0.42, CABLE_Y + 0.42);
        solid.bar(t, c, 0.035, IRON, 4);
        lantern(solid, glow, c[0], c[1] - 0.02, c[2], 1.35, yaw);
        const g = p.at(s, 2.2, 0.05);
        glow.pool(g[0], g[1], g[2], 5, 3.2, yaw, GOLD, 0.17);
        if (edge(plan, pl, s + POST) === 'cable') {
          let prev: V3 = p.at(s, POST_D, CABLE_Y);
          const n = 10;
          for (let i = 1; i <= n; i++) {
            const q = p.at(s + (i / n) * POST, POST_D, cableY(s + (i / n) * POST));
            solid.bar(prev, q, 0.022, IRON, 4);
            // Little lanterns along it.
            if (i === 3 || i === 5 || i === 7) lantern(solid, glow, q[0], q[1], q[2], 0.72, yaw + i, 0.8);
            prev = q;
          }
        }
      }
      if (e) {
        // The rail: iron stanchions and two bars.
        for (let i = 0; i < 5; i++) {
          const q = s + (i * POST) / 5;
          if (!edge(plan, pl, q) || q > pl.b - 24) break;
          const a = p.at(q, RAIL_D, -0.5), b = p.at(q, RAIL_D, RAIL_Y + 0.02);
          solid.bar(a, b, 0.035, IRON, 5);
          const n = q + POST / 5;
          if (!edge(plan, pl, n)) continue;
          solid.bar(p.at(q, RAIL_D, RAIL_Y), p.at(n, RAIL_D, RAIL_Y), 0.04, BRASS, 6);
          solid.bar(p.at(q, RAIL_D, RAIL_Y * 0.52), p.at(n, RAIL_D, RAIL_Y * 0.52), 0.022, IRON, 4);
        }
      }
      // Lanterns on the wall side.
      const x = p.section(s);
      if (s > pl.a + 6 && s < pl.b - 6 && pl.kind !== 'lake' && pl.kind !== 'garden' && k % 2 === 0) {
        const f = p.at(s, x.dl + 1.4, -0.1), t = p.at(s, x.dl + 1.4, 3.6), c = p.at(s, x.dl + 2.1, 3.5);
        solid.bar(f, t, 0.08, WOOD, 6);
        solid.bar(t, c, 0.04, IRON, 4);
        lantern(solid, glow, c[0], c[1], c[2], 1.5, yaw);
      }
    }
    yield;
  },
};

/** The rope's height over the road between a passage's frames. */
export function ropeY(s: number): number {
  const f = s / FRAME - Math.floor(s / FRAME);
  return ROPE_Y - 0.22 * 4 * f * (1 - f);
}
export const ROAD_LINES = { POST_D, ROPE_D, RAIL_D, RAIL_Y, FRAME };
export { bored };
void clamp;
void smoothstep;
