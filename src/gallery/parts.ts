// Scenery pieces for the dioramas: ground painting (snow, paths, plaza, plank
// floors), small conifers, interiors (a back wall with a window), a hearth, a
// workbench, a little tree with presents, snow forts, a mailbox. Static pieces
// go through the village Builder (merged into one mesh per chunk).
import * as THREE from 'three';
import { RNG, Noise2D } from '../engine/rng';
import { coniferGeometry } from '../engine/flora';
import { box, mesh, boxGeo } from '../engine/kit';
import type { Chunk } from '../engine/chunks';
import { Builder, Palette, makePalette, setPalette } from '../scenes/village/props';
import { makeBay, Shop, Bay, BENCH_H, PAPERS, RIBBONS, present } from '../scenes/workshop/shop';
import { setupHands } from '../scenes/workshop/fixtures';
import { C } from './diorama';

export const SNOW = 0xeef2ff;

// ---- Ground ---------------------------------------------------------------------------------

/** Fresh snow over the whole chunk, with drifts and sparkles. */
export function snowGround(c: Chunk, noise: Noise2D): void {
  c.ground.fillNoise(noise, c.rng.fork(), [236, 240, 252], { speck: 0.0012, scale: 60, amp: 0.1 });
}

/** A trodden path: a soft band of bluer snow along points (world units). */
export function path(c: Chunk, pts: { x: number; z: number }[], width: number, color = 'rgba(196,206,232,0.55)'): void {
  const g = c.ground;
  const x = g.ctx;
  x.save();
  x.strokeStyle = color;
  x.lineCap = x.lineJoin = 'round';
  x.lineWidth = width * g.tpu;
  x.beginPath();
  pts.forEach((p, i) => (i ? x.lineTo(g.tx(p.x), g.ty(p.z)) : x.moveTo(g.tx(p.x), g.ty(p.z))));
  x.stroke();
  x.restore();
}

/** A round cobbled plaza (swept clean, a ring of snow at its edge). */
export function plaza(c: Chunk, cx: number, cz: number, r: number): void {
  const g = c.ground;
  const x = g.ctx;
  const rng = c.rng.fork();
  x.save();
  x.beginPath();
  x.ellipse(g.tx(cx), g.ty(cz), r * g.tpu, r * g.tpu, 0, 0, Math.PI * 2);
  x.fillStyle = '#b4aeb4';
  x.fill();
  x.clip();
  for (let i = 0; i < r * r * 9; i++) {
    const a = rng.range(0, Math.PI * 2);
    const d = Math.sqrt(rng.next()) * r;
    const v = rng.int(150, 196);
    x.fillStyle = `rgb(${v},${v - 6},${v + 4})`;
    x.fillRect(g.tx(cx + Math.cos(a) * d) - 1, g.ty(cz + Math.sin(a) * d) - 1, rng.int(2, 3), 2);
  }
  x.restore();
  x.beginPath();
  x.ellipse(g.tx(cx), g.ty(cz), r * g.tpu, r * g.tpu, 0, 0, Math.PI * 2);
  x.strokeStyle = 'rgba(244,247,255,0.95)';
  x.lineWidth = 4;
  x.stroke();
}

/** Warm plank floor over the whole chunk, with a rug. */
export function floor(c: Chunk, rug?: { x: number; z: number; w: number; d: number; round?: boolean; col: string; edge: string }): void {
  const g = c.ground;
  const x = g.ctx;
  const rng = c.rng.fork();
  const woods = ['#8a5c38', '#94653e', '#7e5232', '#9a6c44', '#86583a'];
  const plank = 0.9 * g.tpu;
  for (let y = 0; y < g.th; y += plank) {
    let px = -rng.range(0, 40);
    while (px < g.tw) {
      const len = rng.range(30, 70);
      x.fillStyle = rng.pick(woods);
      x.fillRect(px, y, len, plank - 1);
      x.fillStyle = 'rgba(40,22,12,0.5)';
      x.fillRect(px + len - 1, y, 1, plank - 1);
      px += len;
    }
    x.fillStyle = 'rgba(40,22,12,0.55)';
    x.fillRect(0, y + plank - 1, g.tw, 1);
  }
  if (rug) {
    x.save();
    x.beginPath();
    const rx = g.tx(rug.x);
    const ry = g.ty(rug.z);
    if (rug.round) x.ellipse(rx, ry, (rug.w / 2) * g.tpu, (rug.d / 2) * g.tpu, 0, 0, Math.PI * 2);
    else x.rect(rx - (rug.w / 2) * g.tpu, ry - (rug.d / 2) * g.tpu, rug.w * g.tpu, rug.d * g.tpu);
    x.fillStyle = rug.col;
    x.fill();
    x.lineWidth = 5;
    x.strokeStyle = rug.edge;
    x.stroke();
    x.clip();
    x.strokeStyle = 'rgba(255,240,210,0.25)';
    x.lineWidth = 2;
    for (let k = 1; k < 4; k++) {
      if ((rug.d / 2) * g.tpu - k * 7 < 2) break;
      x.beginPath();
      if (rug.round) x.ellipse(rx, ry, (rug.w / 2) * g.tpu - k * 7, (rug.d / 2) * g.tpu - k * 7, 0, 0, Math.PI * 2);
      else x.rect(rx - (rug.w / 2) * g.tpu + k * 7, ry - (rug.d / 2) * g.tpu + k * 7, rug.w * g.tpu - k * 14, rug.d * g.tpu - k * 14);
      x.stroke();
    }
    x.restore();
  }
}

// ---- Village helpers ----------------------------------------------------------------------------

/** The village kit for a chunk: its glow palette (activities find it via the World) and a Builder. */
export function village(c: Chunk): { b: Builder; P: Palette } {
  const P = makePalette(c.glows);
  setPalette(c.world, P);
  return { b: new Builder(), P };
}

/** A snowy conifer into the builder; returns its base radius. */
export function fir(b: Builder, rng: RNG, x: number, z: number, h: number): number {
  const { geometry, baseRadius } = coniferGeometry(rng.fork(), h);
  b.geo(geometry, undefined, new THREE.Matrix4().makeRotationY(rng.range(0, 6.28)).setPosition(x, 0, z));
  return baseRadius;
}

/** A few conifers along the back and sides of the stage, keeping out of the middle. */
export function border(c: Chunk, b: Builder, rng: RNG, n: number, keep: { x: number; z: number; r: number }[] = []): void {
  const spots: { x: number; z: number }[] = [];
  for (let i = 0; i < n * 8 && spots.length < n; i++) {
    const side = rng.int(0, 2);
    const x = side === 0 ? rng.range(C - 13, C + 13) : side === 1 ? rng.range(C - 13, C - 8.5) : rng.range(C + 8.5, C + 13);
    const z = side === 0 ? rng.range(C - 11, C - 6.5) : rng.range(C - 9, C + 9);
    if (spots.some((p) => Math.hypot(p.x - x, p.z - z) < 2.6) || keep.some((k) => Math.hypot(k.x - x, k.z - z) < k.r)) continue;
    spots.push({ x, z });
  }
  for (const p of spots) {
    const r = fir(b, rng, p.x, p.z, rng.range(3.2, 6.5));
    c.world.block(p.x, p.z, r * 0.6);
  }
}

/** A simple lamp post with a glowing lantern, lit from the pool. */
export function post(c: Chunk, b: Builder, P: Palette, x: number, z: number): void {
  b.frame(x, z).box(0.3, 0.3, 0.3, 0x2a2a3a).box(0.16, 3.0, 0.16, 0x2a2a3a);
  b.box(0.5, 0.08, 0.5, 0x2a2a3a, 0, 3.0, 0).glow(0.38, 0.44, 0.38, P.lantern, 0, 3.08, 0);
  b.box(0.54, 0.1, 0.54, 0x2a2a3a, 0, 3.52, 0).box(0.5, 0.12, 0.5, SNOW, 0, 3.62, 0).frame();
  c.lamp(x, 3.2, z + 0.5, 12, 12);
  c.world.block(x, z, 0.35);
}

// ---- Interiors ----------------------------------------------------------------------------------

/**
 * The back wall of a room at z = wz (its inside face), across the whole view:
 * timber planks, a skirting board, a frosted window glowing at night, a garland.
 */
export function backWall(c: Chunk, b: Builder, P: Palette, wz: number, opts: { window?: number; garland?: boolean } = {}): void {
  const rng = c.rng;
  const wood = rng.pick([0x7a4e30, 0x6e4a32, 0x845838]);
  const H = 6;
  for (let x = 1; x < 35; x += 1.2) b.box(1.18, H, 0.8, rng.chance(0.5) ? wood : shade(wood, 0.92), x + 0.6, 0, wz - 0.4);
  b.box(34, 0.4, 0.12, shade(wood, 0.6), C, 0, wz + 0.06);
  b.box(34, 0.3, 1.0, shade(wood, 0.7), C, H, wz - 0.4);
  if (opts.window !== undefined) {
    const wx = opts.window;
    b.frame(wx, wz + 0.05);
    b.box(2.8, 2.4, 0.1, 0x4a2e1e, 0, 2.0, 0).glow(2.4, 2.0, 0.12, P.win[2], 0, 2.2, 0);
    b.box(0.12, 2.0, 0.16, 0x4a2e1e, 0, 2.2, 0).box(2.4, 0.12, 0.16, 0x4a2e1e, 0, 3.1, 0);
    b.box(3.0, 0.16, 0.5, 0x5a3a24, 0, 1.9, 0.2).box(2.6, 0.14, 0.3, SNOW, 0, 4.2, 0.08); // sill, snow on the frame
    b.frame();
  }
  if (opts.garland) {
    for (let x = C - 9; x <= C + 9; x += 0.45) {
      const y = 4.9 - Math.abs(Math.sin(((x - C) / 6) * Math.PI)) * 0.5;
      const k = Math.round((x - C) / 0.45);
      if (k % 4 === 0) b.glow(0.16, 0.16, 0.16, P.bulbs[((k / 4 + 20) % 5) * 3 + (k & 1)], x, y - 0.15, wz + 0.25);
      else b.box(0.36, 0.3, 0.3, k % 2 ? 0x2f6a3e : 0x3a7a4a, x, y - 0.2, wz + 0.2);
    }
  }
  c.world.block(C, wz - 0.6, 20, 0.9);
}

export function shade(hex: number, k: number): number {
  return new THREE.Color(hex).multiplyScalar(k).getHex();
}

/** The workshop's shared state for a room chunk (Santa/Mrs. Claus tracking, stations, benches). */
export function workshop(c: Chunk, wallZ: number): Bay {
  const shop = new Shop(c.world.shared);
  const bay = makeBay(c, shop, wallZ);
  setupHands(bay);
  return bay;
}

/** A workbench with `slots` work places along x, centred at (cx, z); stations come and work at them. */
export function workbench(c: Chunk, b: Builder, bay: Bay, cx: number, z: number, slots: number): void {
  const SLOT = 3.2; // like the workshop's: a station's 0.9 circle fits between the legs
  const len = slots * SLOT;
  const wood = c.rng.pick([0x9a6a3e, 0x8a5a34, 0xa87a48]);
  b.box(len, 0.14, 1.1, wood, cx, BENCH_H - 0.14, z).box(len - 0.2, 0.08, 0.9, shade(wood, 0.75), cx, 0.2, z);
  for (let j = 0; j <= slots; j++) {
    const jx = cx - len / 2 + Math.min(len - 0.1, Math.max(0.1, j * SLOT));
    b.box(0.14, BENCH_H - 0.14, 0.14, 0x4a2e1e, jx, 0, z - 0.45).box(0.14, BENCH_H - 0.14, 0.14, 0x4a2e1e, jx, 0, z + 0.45);
    c.world.block(jx, z, 0.5, 0.7);
    if (j < slots) {
      const sx = cx - len / 2 + (j + 0.5) * SLOT;
      bay.benches.push({ x: sx, z });
      bay.spot('bench', sx, z);
    }
  }
}

/**
 * A little decorated fir with a pile of presents at its foot (the wrapping
 * elves add to it: places.pile, like the workshop's tree).
 */
export function presentTree(c: Chunk, b: Builder, bay: Bay, x: number, z: number, h: number): void {
  const rng = c.rng;
  const r = fir(b, rng, x, z, h);
  const hues = [0xff4a3a, 0xffd23a, 0x4ad07a, 0x4aa8ff, 0xff7ad0];
  for (let k = 0; k < 16; k++) {
    const f = rng.range(0.1, 0.85);
    const rr = r * (1 - f) * 0.86 + 0.15;
    const a = rng.range(-0.3, Math.PI + 0.3);
    mesh(boxGeo(0.2, 0.2, 0.2), bay.glow(rng.pick(hues), 0.85, [rng.range(1, 3), rng.range(0, 6)]), x + Math.cos(a) * rr, 1 + f * (h - 1.4), z + Math.sin(a) * rr, c.group).castShadow = false;
  }
  mesh(boxGeo(0.45, 0.45, 0.16), bay.glow(0xfff0a0, 1), x, h + 0.15, z, c.group).rotation.z = Math.PI / 4;
  const pile = new THREE.Group();
  for (let k = 0; k < 10; k++) {
    const a = rng.range(0.1, Math.PI - 0.1);
    const d = rng.range(r * 0.7, r + 1.0);
    const s = rng.range(0.5, 0.8);
    const g = new THREE.Group();
    present((w2, h2, d2, col, x2, y2, z2, r2 = 0) => void (box(w2, h2, d2, col, x2, y2, z2, g).rotation.y = r2), s, s * rng.range(0.6, 1), s, rng.pick(PAPERS), rng.pick(RIBBONS), 0, 0, 0, rng.range(-0.4, 0.4));
    c.world.cam.place(g, x + Math.cos(a) * d, z + Math.sin(a) * d * 0.7);
    g.visible = k < 3;
    pile.add(g);
  }
  c.world.scene.add(pile);
  c.world.block(x, z, r + 0.4);
  const s = bay.spot('pile', x, z + r + 1.4);
  s.n = 3;
  s.data = pile;
  c.lamp(x, 3, z + 2, 6, 9, 0xffd0a0, true);
}

/**
 * A stone hearth against the back wall: fire (flickering flames that flare
 * when a log goes on), mantel with greenery and stockings, log basket.
 * Registers places.hearth (n = flare 0..1) and places.logs.
 */
export function hearth(c: Chunk, b: Builder, bay: Bay, cx: number, wz: number): void {
  const rng = c.rng;
  const STONE = [0x8a8480, 0x7a7470, 0x9a948c, 0x6e6a68];
  const z0 = wz;
  const bw = 4.6;
  const ow = 2.2;
  const oh = 2.0;
  const dep = 1.4;
  for (let y = 0, row = 0; y < 5.6; y += 0.5, row++)
    for (let x = cx - bw / 2 + (row % 2 ? 0.4 : 0); x < cx + bw / 2 - 0.05; x += 0.8) {
      const w2 = Math.min(0.8, cx + bw / 2 - x);
      if (y < oh && Math.abs(x + w2 / 2 - cx) < ow / 2) continue;
      b.box(w2 - 0.04, 0.46, dep + rng.range(-0.05, 0.05), rng.pick(STONE), x + w2 / 2, y, z0 + dep / 2);
    }
  b.box(ow, oh, 0.3, 0x241a18, cx, 0, z0 + 0.2); // soot-black back
  b.box(bw + 0.8, 0.24, dep + 0.5, 0x6a4228, cx, oh + 0.1, z0 + dep / 2 + 0.2); // mantel
  b.box(bw + 1.6, 0.12, 1.6, 0x8a8480, cx, 0, z0 + dep + 0.7); // hearth stone
  for (let x = cx - 2.4; x <= cx + 2.4; x += 0.45) b.box(0.45, 0.2, 0.36, Math.round(x * 2) % 2 ? 0x2f6a3a : 0x3a7a42, x, oh + 0.34, z0 + dep - 0.1);
  for (let x = cx - 2.2; x <= cx + 2.2; x += 0.9) b.box(0.12, 0.12, 0.12, 0xd8303a, x, oh + 0.54, z0 + dep - 0.05);
  const n = rng.int(3, 4);
  for (let k = 0; k < n; k++) {
    const sx = cx - (n - 1) * 0.6 + k * 1.2;
    const col = rng.pick([0xc8343a, 0x2f6a44, 0xf0ece0, 0x2c3f78]);
    b.box(0.4, 0.7, 0.18, col, sx, oh - 0.62, z0 + dep + 0.3).box(0.44, 0.2, 0.2, 0xf4f4f0, sx, oh - 0.12, z0 + dep + 0.3).box(0.3, 0.22, 0.36, col, sx + 0.12, oh - 0.66, z0 + dep + 0.42);
  }
  b.box(1.6, 0.28, 0.36, 0x4a2e1e, cx, 0.1, z0 + 0.7, 0.2).box(1.6, 0.28, 0.36, 0x5a3624, cx, 0.1, z0 + 1.0, -0.2);
  const flames: THREE.Mesh[] = [];
  const geo = new THREE.BoxGeometry(0.34, 0.9, 0.26).translate(0, 0.45, 0);
  const cols = [0xffd25a, 0xff9a2a, 0xe0521a, 0xffb040];
  for (let k = 0; k < 5; k++) {
    const m = mesh(geo, bay.glow(cols[k % 4], 1), cx - 0.7 + k * 0.35, 0.3, z0 + 0.75 + (k % 2) * 0.25, c.world.scene);
    m.castShadow = false;
    flames.push(m);
  }
  const lx = cx + bw / 2 + 1.0;
  b.box(1.0, 0.45, 0.8, 0x7a5a34, lx, 0, z0 + 0.9);
  for (let k = 0; k < 4; k++) b.box(0.26, 0.26, 0.9, 0x5a3624, lx - 0.3 + (k % 2) * 0.45, 0.45 + Math.floor(k / 2) * 0.25, z0 + 0.9);
  c.world.block(cx, z0 + dep / 2 + 0.3, bw / 2 + 0.4, dep / 2 + 0.6);
  c.world.block(lx, z0 + 0.9, 0.7);
  const spot = bay.spot('hearth', cx, z0 + dep + 2.4, 2);
  bay.spot('logs', lx, z0 + 2.2);
  const light = c.lamp(cx, 1.4, z0 + 2.6, 14, 16, 0xff9440, true, 0.22);
  c.acts.push({
    update(dt, t) {
      spot.n = Math.max(0, spot.n - dt * 0.06);
      light.power = 14 * (1 + spot.n * 0.5);
      for (let k = 0; k < flames.length; k++) {
        const f = flames[k];
        f.scale.y = (0.8 + 0.45 * Math.sin(t * 8.3 + k * 1.9) * Math.sin(t * 5.1 + k)) * (1 + spot.n * 0.7) * (k % 2 ? 1.1 : 0.8);
        f.scale.x = 0.9 + 0.2 * Math.sin(t * 6.7 + k * 2.3);
      }
    },
  });
}

// ---- Outdoor props -----------------------------------------------------------------------------

/** A low curved snow fort facing `dir` (+1: opening toward +x). */
export function fort(c: Chunk, b: Builder, x: number, z: number, dir: number): void {
  const rng = c.rng;
  for (let i = 0; i < 7; i++) {
    const a = -1.1 + (i * 2.2) / 6;
    const px = x - dir * Math.cos(a) * 1.5;
    const pz = z + Math.sin(a) * 1.7;
    b.frame(px, pz, -a * dir);
    b.box(0.5, 0.48, 0.8, rng.chance(0.25) ? 0xe2e8f6 : SNOW, 0, 0, 0);
    if (i > 0 && i < 6) b.box(0.48, 0.42, 0.7, rng.chance(0.3) ? 0xe2e8f6 : SNOW, 0, 0.48, rng.range(-0.05, 0.05));
  }
  b.frame();
  c.world.block(x - dir * 1.2, z, 0.8, 1.9);
}

/** A red pillar mailbox with a slot and a snow cap; returns where you stand to post a letter. */
export function mailbox(c: Chunk, b: Builder, x: number, z: number): { x: number; z: number } {
  b.frame(x, z);
  b.box(0.7, 1.5, 0.7, 0xc0302e, 0, 0, 0).box(0.8, 0.12, 0.8, 0xa82a28, 0, 1.5, 0).box(0.5, 0.2, 0.5, 0xc0302e, 0, 1.62, 0);
  b.box(0.6, 0.1, 0.6, SNOW, 0, 1.82, 0).box(0.42, 0.06, 0.04, 0x1a1418, 0, 1.12, 0.36).box(0.3, 0.18, 0.03, 0xf0d040, 0, 0.7, 0.36);
  b.box(0.86, 0.12, 0.86, 0x7a2420, 0, 0, 0).frame();
  c.world.block(x, z, 0.5);
  return { x, z: z + 0.95 };
}
