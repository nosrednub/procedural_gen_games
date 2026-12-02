// Static village pieces besides houses: lamp posts, the big tree, the North
// Pole, market stalls, the stable, and the small clutter of a lived-in place
// (fences, parked sleds, crates, snowmen, benches). All of it goes into the
// chunk's Builder, so a hundred little boxes still cost one draw call.
import * as THREE from 'three';
import { RNG, Noise2D } from '../../engine/rng';
import { coniferGeometry } from '../../engine/flora';
import type { Chunk } from '../../engine/chunks';
import type { Place } from '../../engine/world';
import type { Builder, Palette } from './props';
import { addTree, SNOW } from './houses';

const IRON = 0x2a2a3a;
const WOODS = [0x7a5232, 0x6a4428, 0x8a6a40, 0x5a3a24];

/** A lamp post; its light comes from the shared pool when near the view. */
export function lantern(c: Chunk, b: Builder, P: Palette, x: number, z: number, lit: boolean, style = 0) {
  // Every post is listed (places.lamps) for the lamplighter's round at dusk.
  const list = (c.world.places.lamps ??= { x, z, rx: 0.3, rz: 0.3, pts: [] } as Place & { pts: { x: number; z: number }[] }) as Place & { pts: { x: number; z: number }[] };
  list.pts.push({ x, z });
  b.frame(x, z);
  b.box(0.3, 0.3, 0.3, IRON, 0, 0, 0).box(0.14, 2.6, 0.14, IRON, 0, 0, 0);
  if (style === 1) {
    // A hook post with the lantern hanging from an arm.
    b.box(0.7, 0.1, 0.1, IRON, 0.3, 2.6, 0).glow(0.3, 0.36, 0.3, P.lantern, 0.55, 2.1, 0).box(0.36, 0.08, 0.36, SNOW, 0.55, 2.46, 0);
  } else {
    b.box(0.46, 0.08, 0.46, IRON, 0, 2.6, 0).glow(0.34, 0.4, 0.34, P.lantern, 0, 2.68, 0);
    b.box(0.5, 0.1, 0.5, IRON, 0, 3.08, 0).box(0.46, 0.12, 0.46, SNOW, 0, 3.18, 0);
  }
  if (style === 2) b.box(0.6, 0.6, 0.1, 0x2f6a3e, 0, 1.8, 0.1).box(0.2, 0.14, 0.06, 0xd8343a, 0, 1.7, 0.18); // a wreath on the post
  b.frame();
  if (lit) c.lamp(x, 2.9, z + 0.4, 10, 13);
  c.world.block(x, z, 0.3);
}

/** The big tree on a square: a tall fir hung with bulbs, a gold star on top, presents round its foot. */
export function bigTree(c: Chunk, b: Builder, P: Palette, x: number, z: number, h: number) {
  const r = c.rng;
  const { geometry, baseRadius } = coniferGeometry(r.fork(), h);
  b.geo(geometry, undefined, new THREE.Matrix4().setPosition(x, 0, z));
  const mono = r.chance(0.35) ? r.int(0, 4) : -1;
  for (let i = 0; i < h * 4.5; i++) {
    const f = r.range(0.05, 0.9);
    const rad = baseRadius * (1 - f) * 0.86 + 0.2;
    const a = r.range(-0.4, Math.PI + 0.4); // mostly the side facing us
    b.glow(0.2, 0.2, 0.2, P.bulbs[(mono >= 0 ? mono : r.int(0, 4)) * 3 + r.int(0, 2)], x + Math.cos(a) * rad, 1.2 + f * (h - 1.6), z + Math.sin(a) * rad);
  }
  b.frame(x, z, Math.PI / 4).glow(0.5, 0.5, 0.5, P.gold, 0, h + 0.1, 0).frame(x, z).glow(0.24, 0.24, 0.24, P.gold, 0, h + 0.6, 0).frame();
  for (let i = 0; i < 7; i++) {
    const a = r.range(0.2, Math.PI - 0.2);
    const s = r.range(0.45, 0.75);
    b.frame(x + Math.cos(a) * (baseRadius + 0.4), z + Math.sin(a) * (baseRadius + 0.4), r.range(-0.4, 0.4));
    b.box(s, s * 0.8, s, r.pick([0xd8343a, 0x2f8a4a, 0x3a6ac8, 0xe8c040, 0x9a4ac0]), 0, 0, 0).box(s + 0.03, s * 0.8 + 0.02, 0.1, 0xffd24a, 0, 0, 0);
  }
  b.frame();
  c.lamp(x, 3.5, z + 3, 9, 16);
  c.world.block(x, z, baseRadius + 0.7);
  return baseRadius;
}

/** The North Pole: a candy-striped post, the stripes painted as a spiral into its vertex colours. */
export function marker(b: Builder, P: Palette, x: number, z: number) {
  const g = new THREE.CylinderGeometry(0.28, 0.32, 5, 10, 24).toNonIndexed();
  const pos = g.getAttribute('position');
  const col = new Float32Array(pos.count * 3);
  const red = new THREE.Color(0xd8303a);
  const white = new THREE.Color(0xf6f2ee);
  for (let i = 0; i < pos.count; i += 3) {
    const cy = (pos.getY(i) + pos.getY(i + 1) + pos.getY(i + 2)) / 3;
    const a = Math.atan2(pos.getZ(i) + pos.getZ(i + 1) + pos.getZ(i + 2), pos.getX(i) + pos.getX(i + 1) + pos.getX(i + 2));
    const c = (((cy * 1.4 + a / (Math.PI * 2)) % 1) + 1) % 1 < 0.5 ? red : white;
    for (let k = 0; k < 3; k++) col.set([c.r, c.g, c.b], (i + k) * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  b.geo(g.translate(0, 2.5, 0), undefined, new THREE.Matrix4().setPosition(x, 0, z));
  b.frame(x, z).glow(0.6, 0.6, 0.6, P.gold, 0, 5, 0);
  b.box(1.4, 0.4, 0.08, 0x7a4a2a, 0.55, 3.6, 0.32, 0, 0.12).box(1.2, 0.36, 0.08, 0x6a3a22, -0.45, 3.0, 0.32, 0, -0.1);
  b.box(1.4, 0.6, 1.4, SNOW, 0, 0, 0).frame();
}

export type StallKind = 'gifts' | 'bakery' | 'toys' | 'cocoa' | 'baubles';
/** A stall as a place: x, z is where shoppers stand; the seller stands at (x, sz). */
export type StallPlace = Place & { sz: number; kind: StallKind };

/** A market stall facing +z: counter, striped canopy and valance, goods, a string of bulbs. */
export function stall(c: Chunk, b: Builder, P: Palette, x: number, z: number, k: number): void {
  const r = c.rng;
  const wood = r.pick(WOODS);
  const [c1, c2] = r.pick([[0xd8303a, 0xf6f2ee], [0x2f7a4a, 0xf6f2ee], [0x2a5a9a, 0xf0d040], [0xe07aa0, 0xf6f2ee], [0x7a3a8a, 0xf0d040]]);
  const kind = r.pick<StallKind>(['gifts', 'bakery', 'toys', 'cocoa', 'baubles']);
  b.frame(x, z);
  b.box(2.0, 0.9, 0.8, wood, 0, 0, 0).box(2.1, 0.08, 0.9, 0x8a6a40, 0, 0.9, 0);
  for (const px of [-0.95, 0.95]) for (const pz of [-0.38, 0.38]) b.box(0.1, 2.2, 0.1, wood, px, 0, pz);
  const n = 6;
  for (let i = 0; i < n; i++) {
    const px = -1.15 + (i + 0.5) * (2.3 / n);
    b.box(2.3 / n, 0.1, 1.3, i % 2 ? c1 : c2, px, 2.2, -0.05).box(2.3 / n, 0.3, 0.06, i % 2 ? c2 : c1, px, 1.95, 0.62);
  }
  b.box(2.2, 0.08, 1.0, SNOW, 0, 2.3, -0.15);
  for (let i = 0; i < 6; i++) b.glow(0.14, 0.14, 0.14, P.bulbs[(i % 5) * 3 + (k % 3)], -1.0 + i * 0.4, 1.85, 0.66);
  // A few samples at the back of the counter (the same draws as a full row, so a seed's look is unchanged).
  // What is sold, and restocked, is the market activity's own pile in front: see play.ts.
  for (let i = 0; i < 8; i++) {
    const gx = -0.85 + i * 0.24;
    const gz = r.range(-0.2, 0.2) * 0.4 - 0.25;
    const show = i % 2 === 0 && !(kind === 'cocoa' && gx < -0.4);
    if (kind === 'gifts') {
      const h = r.range(0.15, 0.3);
      const col = r.pick([0xd8343a, 0x2f8a4a, 0x3a6ac8, 0xe8c040]);
      if (show) b.box(0.2, h, 0.2, col, gx, 0.98, gz);
    } else if (kind === 'bakery') {
      const col = r.pick([0xd89a50, 0xc8803a, 0xe8c080]);
      if (show) b.box(0.22, 0.12, 0.16, col, gx, 0.98, gz);
    } else if (kind === 'toys') {
      const h = r.range(0.2, 0.36);
      const col = r.pick([0xc0302e, 0x2a5a9a, 0xe0b040, 0x9a6a3a, 0x40b0b0]);
      if (show) b.box(0.16, h, 0.16, col, gx, 0.98, gz);
    } else if (kind === 'cocoa') {
      const col = r.pick([0xf6f2ee, 0xd8303a, 0x2f7a4a]);
      if (show) b.box(0.12, 0.16, 0.12, col, gx, 0.98, gz);
    } else {
      const k = r.int(0, 4);
      if (show) b.glow(0.16, 0.16, 0.16, P.bulbs[k * 3 + 2], gx, 0.98, gz);
    }
  }
  if (kind === 'cocoa') b.box(0.4, 0.4, 0.4, 0x5a5a62, -0.7, 0.98, -0.25).glow(0.3, 0.06, 0.3, P.ember, -0.7, 1.38, -0.25);
  b.frame();
  c.world.block(x, z, 1.1, 0.5);
  c.world.places[`stall${k}`] = { x, z: z + 1.15, rx: 0.6, rz: 0.4, sz: z - 0.95, kind } as StallPlace;
}

/** Paddock with a shed beside it and a trough inside. Reindeer activities live here. */
export function stable(c: Chunk, b: Builder, P: Palette, x: number, z: number, side: number) {
  const r = c.rng;
  const hw = r.range(4.2, 5.4);
  const hd = r.range(2.8, 3.4);
  const wood = r.pick([0x6a4428, 0x7a5232, 0x5a3a24]);
  const gate = r.range(-hw * 0.5, hw * 0.5);
  const post = (px: number, pz: number) => b.box(0.18, 1.3, 0.18, wood, px, 0, pz).box(0.24, 0.1, 0.24, SNOW, px, 1.3, pz);
  for (const s of [-1, 1]) {
    for (let px = -hw; px <= hw + 0.01; px += hw / Math.round(hw / 1.3)) {
      if (s > 0 && Math.abs(px - gate) < 0.9) continue;
      post(x + px, z + s * hd);
    }
    for (let pz = -hd + hd / 3; pz < hd - 0.1; pz += (hd * 2) / 3) post(x + s * hw, z + pz);
    b.box(0.08, 0.1, hd * 2, wood, x + s * hw, 0.55, z).box(0.08, 0.1, hd * 2, wood, x + s * hw, 1.0, z);
  }
  b.box(hw * 2, 0.1, 0.08, wood, x, 0.55, z - hd).box(hw * 2, 0.1, 0.08, wood, x, 1.0, z - hd);
  for (const [a, e] of [[-hw, gate - 0.9], [gate + 0.9, hw]]) {
    b.box(e - a, 0.1, 0.08, wood, x + (a + e) / 2, 0.55, z + hd).box(e - a, 0.1, 0.08, wood, x + (a + e) / 2, 1.0, z + hd);
  }
  // The shed beside the paddock: open front, hay inside, a lantern by the opening.
  const sw = r.range(4.4, 5.2);
  const sx = x + side * (hw + sw / 2 + 0.6);
  const sz = z - hd + 1.6;
  const barn = r.pick([0x8a2e2a, 0x7a4a2e, 0x6a3a3a]);
  b.frame(sx, sz);
  b.box(sw, 2.6, 3.2, barn, 0, 0, 0).box(sw - 1.4, 2.0, 0.1, 0x2a1e1e, 0, 0, 1.6);
  b.box(1.0, 0.6, 0.6, 0xd8b860, -sw / 2 + 1.4, 0, 1.4).box(1.0, 0.6, 0.6, 0xc8a850, -sw / 2 + 1.5, 0.6, 1.3);
  b.box(0.12, 2.6, 0.1, 0xf4f0e8, -sw / 2 + 0.06, 0, 1.62).box(0.12, 2.6, 0.1, 0xf4f0e8, sw / 2 - 0.06, 0, 1.62);
  const roof = new THREE.Shape();
  roof.moveTo(-2.2, 0);
  roof.lineTo(2.2, 0);
  roof.lineTo(0, 1.8);
  roof.closePath();
  b.geo(new THREE.ExtrudeGeometry(roof, { depth: sw + 0.6, bevelEnabled: false }).translate(0, 2.6, -(sw + 0.6) / 2).rotateY(Math.PI / 2), [barn, SNOW]);
  b.box(0.08, 0.1, 0.4, IRON, sw / 2 - 0.9, 2.0, 1.7).glow(0.26, 0.32, 0.26, P.lantern, sw / 2 - 0.9, 1.65, 1.9);
  b.frame(x + r.range(-hw * 0.6, hw * 0.6), z - hd + 1.0);
  b.box(1.8, 0.5, 0.6, 0x5a3a24, 0, 0, 0).box(1.6, 0.1, 0.4, 0xd8b860, 0, 0.42, 0);
  b.frame();
  c.lamp(sx + sw / 2 - 0.9, 1.8, sz + 2.4, 10, 12);
  c.world.block(sx, sz, sw / 2 + 0.3, 1.5);
  // The paddock is one obstacle (others walk round it); reindeer use it as home.
  const pad = c.world.block(x, z, hw + 0.2, hd + 0.2);
  const inside = (px: number, pz: number) => Math.abs(px - x) < hw - 0.6 && Math.abs(pz - z) < hd - 0.6;
  c.world.places.paddock = Object.assign(pad, { inside }) as Place;
  c.world.places.gate = { x: x + gate, z: z + hd + 1.2, rx: 0.6, rz: 0.6 };
  c.world.places.trough = { x, z: z - hd + 1.6, rx: 0.8, rz: 0.4 };
  return { w: hw * 2 + sw + 0.6 };
}

/** A strand of greenery with bulbs, sagging between two points (strung between houses). */
export function strand(b: Builder, P: Palette, ax: number, ay: number, az: number, bx: number, by: number, bz: number, sag: number, k: number) {
  const n = Math.max(4, Math.round(Math.hypot(bx - ax, bz - az) / 0.3));
  b.frame();
  for (let i = 0; i <= n; i++) {
    const u = i / n;
    const x = ax + (bx - ax) * u;
    const y = ay + (by - ay) * u - Math.sin(u * Math.PI) * sag;
    const z = az + (bz - az) * u;
    if (i % 3 === 1) b.glow(0.17, 0.17, 0.17, P.bulbs[((i + k) % 5) * 3 + (k % 3)], x, y - 0.12, z);
    else b.box(0.2, 0.2, 0.2, i % 2 ? 0x2f6a3e : 0x3a7a4a, x, y - 0.1, z);
  }
}

/** A picket fence along x, with snow along the rails. */
export function fence(b: Builder, x0: number, x1: number, z: number, color: number) {
  b.frame();
  for (let x = x0; x <= x1; x += 0.4) b.box(0.12, 0.85, 0.06, color, x, 0, z).box(0.14, 0.06, 0.1, SNOW, x, 0.85, z);
  b.box(x1 - x0, 0.08, 0.05, color, (x0 + x1) / 2, 0.25, z - 0.05).box(x1 - x0, 0.08, 0.05, color, (x0 + x1) / 2, 0.6, z - 0.05);
}

/**
 * One piece of yard clutter at (x, z): a parked sled, a snow-heaped cart, a
 * crate stack, a snowman, a bench, a woodpile or a small tree. Returns its
 * clearance (0 for nothing solid).
 */
export function yardProp(b: Builder, r: RNG, noise: Noise2D, x: number, z: number): number {
  const kind = r.pick(['sled', 'cart', 'crates', 'snowman', 'bench', 'wood', 'tree', 'tree', 'bush']);
  b.frame(x, z, r.range(-0.4, 0.4));
  if (kind === 'sled') {
    const col = r.pick([0xb5523a, 0x2a5a9a, 0x2f7a4a, 0xc0302e]);
    b.box(0.08, 0.12, 1.6, 0x5a3a2c, -0.32, 0, 0).box(0.08, 0.12, 1.6, 0x5a3a2c, 0.32, 0, 0).box(0.74, 0.08, 1.35, col, 0, 0.16, 0);
    if (r.chance(0.5)) b.box(0.6, 0.08, 1.1, SNOW, 0, 0.24, 0);
    return 0.8;
  }
  if (kind === 'cart') {
    const col = r.pick(WOODS);
    b.box(1.2, 0.5, 1.6, col, 0, 0.3, 0).box(1.1, 0.35, 1.5, SNOW, 0, 0.8, 0).box(0.8, 0.2, 1.0, SNOW, 0, 1.15, 0);
    for (const sx of [-0.65, 0.65]) for (const sz of [-0.5, 0.5]) b.box(0.1, 0.5, 0.5, 0x2a2026, sx, 0, sz);
    return 1.1;
  }
  if (kind === 'crates') {
    for (let i = 0; i < r.int(2, 4); i++) {
      const s = r.range(0.5, 0.75);
      const y = i > 1 ? 0.6 : 0;
      b.box(s, s * 0.85, s, r.chance(0.7) ? r.pick(WOODS) : r.pick([0xd8343a, 0x3a6ac8, 0xe8c040]), (i % 2) * 0.7 - 0.35, y, r.range(-0.2, 0.2));
      b.box(s * 0.9, 0.08, s * 0.9, SNOW, (i % 2) * 0.7 - 0.35, y + s * 0.85, 0);
    }
    return 0.9;
  }
  if (kind === 'snowman') {
    b.box(1.0, 0.85, 1.0, SNOW, 0, 0, 0).box(0.74, 0.65, 0.74, SNOW, 0, 0.8, 0).box(0.5, 0.48, 0.5, SNOW, 0, 1.42, 0);
    b.box(0.08, 0.08, 0.3, 0xe87a2a, 0, 1.62, 0.36).box(0.8, 0.14, 0.8, r.pick([0xd8343a, 0x2f7a4a, 0x2a5a9a]), 0, 1.38, 0);
    if (r.chance(0.6)) b.box(0.5, 0.08, 0.5, IRON, 0, 1.9, 0).box(0.34, 0.34, 0.34, IRON, 0, 1.96, 0);
    return 0.7;
  }
  if (kind === 'bench') {
    const wood = r.pick(WOODS);
    b.box(2.0, 0.14, 0.6, wood, 0, 0.5, 0).box(2.0, 0.5, 0.1, wood, 0, 0.65, -0.3).box(0.12, 0.5, 0.5, wood, -0.85, 0, 0).box(0.12, 0.5, 0.5, wood, 0.85, 0, 0);
    b.box(1.9, 0.08, 0.45, SNOW, 0, 0.64, 0.04);
    return 1.1;
  }
  if (kind === 'wood') {
    for (let i = 0; i < 3; i++) b.box(1.4, 0.24, 0.5, 0x6a4428, 0, i * 0.24, 0);
    b.box(1.42, 0.08, 0.52, SNOW, 0, 0.72, 0);
    return 0.8;
  }
  b.frame();
  return addTree(b, r, noise, x, z, kind === 'bush' ? 1 : 0.6);
}
