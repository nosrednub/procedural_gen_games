// Buildings and trees for the village. A house is a few dozen boxes and two
// extruded roofs poured into the region's Builder, so it costs nothing to draw.
// Variety comes from many small independent choices (footprint, roof, style,
// windows, door, chimneys, porch, lights, extras): their product rarely repeats.
import * as THREE from 'three';
import { RNG, Noise2D } from '../../engine/rng';
import { bareTreeGeometry, coniferGeometry, rockGeometry } from '../../engine/flora';
import type { Builder, Palette } from './props';

export interface LampSite {
  x: number;
  y: number;
  z: number;
  power: number;
  reach: number;
}

export const SNOW = 0xeef2ff;
const ICE = 0xcfe4f4;

type Style = 'timber' | 'ginger' | 'stone' | 'painted' | 'log';
const STYLES: Record<Style, { walls: number[]; trim: number[]; roof: number[] }> = {
  timber: { walls: [0xeee2c8, 0xf2e8d0, 0xe8d8b0, 0xf0e0d0], trim: [0x4a3226, 0x5a3a2a, 0x3a2a2a], roof: [0xa83a32, 0x3a6a4a, 0x5a3a2e, 0x4a4e66] },
  ginger: { walls: [0xa8622e, 0xb87238, 0x9a5426], trim: [0xf8f4ee], roof: [0xd85a6a, 0x8a4a2a, 0x4a8a5a] },
  stone: { walls: [0x9a9aa6, 0x8a8a94, 0xa8a49a, 0xb0a898], trim: [0x6a5a50, 0x5a4a40], roof: [0x3e4458, 0x4a3a3a, 0x2e4a44] },
  painted: { walls: [0xa8d8c0, 0xf0b8c0, 0xa8c8f0, 0xf4dc8a, 0xc8b0e0, 0xe86a5a, 0x6aa0c8], trim: [0xf8f8f4], roof: [0x3a5a8a, 0xa83a32, 0x3a6a4a, 0x6a4a7a] },
  log: { walls: [0x8a5a36, 0x7a4e30, 0x9a6a40], trim: [0x5a3a22, 0x4a2e1c], roof: [0x3a6a4a, 0x8a3030, 0x4a4e66] },
};
const DOORS = [0xc0302e, 0x2f7a4a, 0x2a5a9a, 0xe0a830, 0x7a3a8a, 0x2a8a8a, 0x8a4a2a, 0xd86a3a];
const DARK_WIN = 0x2c3048;

export interface Door {
  /** The threshold, and the step out in front of it (dx, dz) where walkers stop. */
  x: number;
  z: number;
  dx: number;
  dz: number;
}

export interface House {
  x: number;
  z: number;
  rx: number;
  rz: number;
  door: Door;
  chimneys: THREE.Vector3[];
  lamp: LampSite | null;
  /** Wall height and width (for garlands strung between neighbours). */
  H: number;
  w: number;
  /** Where string lights would go, when the house was left bare for an elf to decorate. */
  eave: THREE.Vector3[] | null;
}

export type Kind = 'cottage' | 'santa' | 'workshop' | 'bakery' | 'post';

export interface HouseOpts {
  kind?: Kind;
  /** Footprint, when the caller planned the row (see houseSize). */
  w?: number;
  d?: number;
  /** Leave the string lights off (an elf will hang them). */
  bare?: boolean;
}

/** A triangle prism (roof): base half-span s, height h, length len, centred, ridge along z. */
function prism(s: number, h: number, len: number, y0 = 0): THREE.BufferGeometry {
  const tri = new THREE.Shape();
  tri.moveTo(-s, y0);
  tri.lineTo(s, y0);
  tri.lineTo(0, y0 + h);
  tri.closePath();
  return new THREE.ExtrudeGeometry(tri, { depth: len, bevelEnabled: false }).translate(0, 0, -len / 2);
}

/** Width and depth for a kind of building, so a row can be planned before building. */
export function houseSize(rng: RNG, kind: Kind): { w: number; d: number } {
  if (kind === 'santa') return { w: rng.range(8, 9.5), d: rng.range(5.5, 6.5) };
  if (kind === 'workshop') return { w: rng.range(8.5, 10.5), d: rng.range(5, 6) };
  if (kind !== 'cottage') return { w: rng.range(5.2, 6.4), d: rng.range(3.6, 4.4) };
  return { w: rng.range(3.4, 6), d: rng.range(3.2, 4.6) };
}

export function buildHouse(b: Builder, rng: RNG, P: Palette, x: number, z: number, rot: number, o: HouseOpts = {}): House {
  const kind = o.kind ?? 'cottage';
  const big = kind === 'santa' || kind === 'workshop';
  const style: Style = kind === 'santa' ? 'painted' : kind === 'workshop' ? rng.pick<Style>(['timber', 'log']) : rng.pick<Style>(['timber', 'ginger', 'stone', 'painted', 'log', 'painted', 'timber']);
  const S = STYLES[style];
  let wall = rng.pick(S.walls);
  let trim = rng.pick(S.trim);
  let roofC = rng.pick(S.roof);
  if (kind === 'santa') [wall, trim, roofC] = rng.chance(0.5) ? [0xc83a34, 0xf8f4ee, 0x7a2a2a] : [0xf2e6d0, 0xc0302e, 0xa02a2a];
  if (kind === 'workshop') roofC = rng.pick([0x8a2e2a, 0x2f5a3e]);
  const shop = kind === 'bakery' || kind === 'post';
  const size = o.w && o.d ? { w: o.w, d: o.d } : houseSize(rng, kind);
  const w = size.w;
  const d = size.d;
  const H = kind === 'santa' ? rng.range(4.4, 4.9) : kind === 'workshop' ? rng.range(3.4, 3.9) : shop ? rng.range(2.8, 3.3) : rng.range(2.2, 3.3);
  const roof: 'side' | 'front' = kind === 'workshop' ? 'front' : kind === 'santa' ? 'side' : rng.chance(0.55) ? 'side' : 'front';
  const ov = rng.range(0.3, 0.6);
  const pitch = big ? rng.range(0.85, 1.1) : rng.range(0.95, 1.75);
  b.frame(x, z, rot);
  const fz = d / 2; // front face

  // ---- Walls and their style -------------------------------------------------------
  b.box(w + 0.16, 0.3, d + 0.16, style === 'stone' ? 0x6a6a74 : 0x7a7a86, 0, 0, 0); // footing
  b.box(w, H, d, wall, 0, 0.05, 0);
  if (style === 'timber') {
    for (const sx of [-1, 1]) b.box(0.2, H, 0.08, trim, sx * (w / 2 - 0.1), 0.05, fz);
    b.box(w, 0.16, 0.08, trim, 0, H * 0.52, fz);
    for (let i = 0, n = rng.int(1, 3); i < n; i++) b.box(0.12, H * 0.5, 0.06, trim, rng.range(-w / 2 + 0.4, w / 2 - 0.4), H * 0.5, fz + 0.01, 0, rng.pick([-0.6, 0.6, 0]));
  } else if (style === 'ginger') {
    // Icing: scallops under the eave, piped corners, gumdrops along the base.
    for (let xi = -w / 2 + 0.15; xi < w / 2; xi += 0.32) b.box(0.26, rng.chance(0.5) ? 0.22 : 0.14, 0.08, 0xf8f4ee, xi, H - 0.2, fz);
    for (const sx of [-1, 1]) b.box(0.14, H, 0.1, 0xf8f4ee, sx * (w / 2 - 0.05), 0.05, fz);
    for (let i = 0, n = rng.int(3, 7); i < n; i++) b.box(0.2, 0.2, 0.1, rng.pick([0xe83a4a, 0x4ac06a, 0xf0c040, 0x5a8ae8, 0xe87ad0]), rng.range(-w / 2 + 0.3, w / 2 - 0.3), rng.range(0.4, H - 0.6), fz + 0.02);
  } else if (style === 'stone') {
    for (let i = 0, n = Math.round(w * 2.4); i < n; i++) b.box(rng.range(0.3, 0.6), rng.range(0.18, 0.3), 0.06, rng.chance(0.5) ? 0x7a7a86 : 0xb8b4b0, rng.range(-w / 2 + 0.3, w / 2 - 0.3), rng.range(0.4, H - 0.4), fz);
    for (const sx of [-1, 1]) for (let y = 0.3; y < H - 0.3; y += 0.6) b.box(0.4, 0.3, 0.08, 0xc8c4bc, sx * (w / 2 - 0.2), y, fz);
  } else if (style === 'painted') {
    for (const sx of [-1, 1]) b.box(0.18, H, 0.08, trim, sx * (w / 2 - 0.09), 0.05, fz);
    b.box(w, 0.2, 0.08, trim, 0, 0.3, fz);
  } else {
    for (let y = 0.45; y < H; y += 0.36) b.box(w, 0.06, 0.06, 0x5a3820, 0, y, fz);
    for (const sx of [-1, 1]) for (let y = 0.3; y < H; y += 0.36) b.box(0.22, 0.24, 0.22, 0x6a4428, sx * (w / 2 + 0.05), y, fz - 0.05);
  }
  if (kind === 'santa') b.box(w, 0.22, 0.1, trim, 0, H * 0.5, fz);

  // ---- Door, step, wreath, porch ----------------------------------------------------
  const doorC = kind === 'santa' ? 0x2f6a3e : rng.pick(DOORS);
  const dw = big ? (kind === 'workshop' ? 2.6 : 1.3) : rng.range(0.8, 1.1);
  const dh = big ? (kind === 'workshop' ? 2.6 : 2.0) : rng.range(1.45, 1.8);
  const sgn = rng.pick([-1, 1]);
  const dx = shop ? -sgn * (w / 2 - dw / 2 - 0.45) : big || rng.chance(0.6) ? 0 : sgn * (w / 2 - dw / 2 - 0.5) * rng.range(0.4, 0.9);
  b.box(dw + 0.24, dh + 0.12, 0.08, trim, dx, 0.3, fz + 0.01);
  if (kind === 'workshop') {
    for (const s of [-1, 1]) b.box(dw / 2 - 0.08, dh, 0.1, doorC, dx + (s * dw) / 4, 0.3, fz + 0.04);
    for (const s of [-1, 1]) b.box(0.08, dh * 0.9, 0.06, 0xf8f4ee, dx + (s * dw) / 4, 0.35, fz + 0.1, 0, s * 0.5);
  } else b.box(dw, dh, 0.1, doorC, dx, 0.3, fz + 0.04);
  b.glow(0.08, 0.08, 0.06, P.gold, dx + dw * 0.32, 0.3 + dh * 0.45, fz + 0.1);
  if (rng.chance(0.3)) b.glow(dw * 0.4, 0.22, 0.06, P.win[0], dx, 0.3 + dh * 0.72, fz + 0.1);
  b.box(dw + 0.7, 0.18, 0.55, 0x8a8a96, dx, 0, fz + 0.3);
  if (kind === 'santa' || rng.chance(0.45)) {
    // A wreath: four green bars around an empty middle, a red bow below.
    const wy = 0.3 + dh * 0.62;
    const r = 0.24;
    b.box(r * 2, 0.12, 0.08, 0x2f6a3e, dx, wy + r - 0.06, fz + 0.12).box(r * 2, 0.12, 0.08, 0x2f6a3e, dx, wy - r - 0.06, fz + 0.12);
    b.box(0.12, r * 2, 0.08, 0x2f6a3e, dx - r + 0.06, wy - r, fz + 0.12).box(0.12, r * 2, 0.08, 0x2f6a3e, dx + r - 0.06, wy - r, fz + 0.12);
    b.box(0.18, 0.12, 0.06, 0xd8343a, dx, wy - r - 0.12, fz + 0.16);
  }
  let lamp: LampSite | null = null;
  const toWorld = (lx: number, lz: number) => ({ x: x + lx * Math.cos(rot) + lz * Math.sin(rot), z: z - lx * Math.sin(rot) + lz * Math.cos(rot) });
  if (kind === 'santa' || (!big && rng.chance(0.35))) {
    const pw = dw + 1.2;
    const py = 0.3 + dh + 0.2;
    for (const s of [-1, 1]) b.box(0.14, py, 0.14, trim, dx + (s * pw) / 2, 0, fz + 1.05);
    b.box(pw + 0.4, 0.16, 1.1, roofC, dx, py, fz + 0.5).box(pw + 0.3, 0.1, 0.55, SNOW, dx, py + 0.16, fz + 0.3);
    b.glow(0.26, 0.3, 0.26, P.lantern, dx, py - 0.36, fz + 0.75);
    const p = toWorld(dx, fz + 0.8);
    lamp = { x: p.x, y: py - 0.4, z: p.z, power: 9, reach: 10 };
  } else if (rng.chance(0.5)) {
    const lx = dx + (dw / 2 + 0.35) * rng.pick([-1, 1]);
    b.box(0.06, 0.06, 0.3, 0x2a2a3a, lx, 0.3 + dh * 0.85, fz + 0.15);
    b.glow(0.22, 0.28, 0.22, P.lantern, lx, 0.3 + dh * 0.85 - 0.3, fz + 0.25);
  }

  // ---- Windows -------------------------------------------------------------------------
  const ww = big ? 1.1 : rng.pick([0.7, 0.8, 1.0, 1.2]);
  const wh = big ? 1.1 : rng.pick([0.7, 0.8, 1.0]);
  const shutters = rng.chance(0.35) ? rng.pick(DOORS) : 0;
  const boxes = rng.chance(0.3);
  const window = (cx: number, cy: number, lw = ww, lh = wh, lz = fz) => {
    const lit = rng.chance(0.85);
    if (lit) b.glow(lw, lh, 0.08, rng.pick(P.win), cx, cy, lz + 0.02);
    else b.box(lw, lh, 0.08, DARK_WIN, cx, cy, lz + 0.02);
    b.box(0.07, lh, 0.06, trim, cx, cy, lz + 0.07).box(lw, 0.07, 0.06, trim, cx, cy + lh / 2 - 0.035, lz + 0.07);
    b.box(lw + 0.24, 0.1, 0.22, trim, cx, cy - 0.1, lz + 0.08).box(lw + 0.2, 0.08, 0.2, SNOW, cx, cy, lz + 0.1);
    if (shutters) for (const s of [-1, 1]) b.box(lw * 0.45, lh, 0.06, shutters, cx + s * (lw * 0.72 + 0.02), cy, lz + 0.05);
    if (boxes) b.box(lw, 0.22, 0.24, 0x6a4428, cx, cy - 0.34, lz + 0.14).box(lw - 0.05, 0.1, 0.22, SNOW, cx, cy - 0.12, lz + 0.14);
  };
  const rows = kind === 'santa' ? [1.1, H * 0.5 + 0.55] : shop ? [] : [Math.min(1.0, H - wh - 0.5)];
  if (shop) {
    // A shop front: one wide window (the bakery's glows orange from the oven),
    // a striped awning over it and a hanging sign by the door.
    const sw = w - dw - 1.5;
    const sx = dx + sgn * (dw / 2 + 0.45 + sw / 2);
    b.glow(sw, 1.1, 0.08, kind === 'bakery' ? P.ember : P.win[2], sx, 0.7, fz + 0.02);
    b.box(sw + 0.2, 0.12, 0.25, trim, sx, 0.58, fz + 0.1).box(0.08, 1.1, 0.06, trim, sx, 0.7, fz + 0.07);
    const awn = kind === 'bakery' ? [0xd8303a, 0xf6f2ee] : [0x2a5a9a, 0xf6f2ee];
    const n = Math.max(3, Math.round(sw / 0.4));
    for (let i = 0; i < n; i++) b.box(sw / n, 0.1, 0.8, awn[i % 2], sx - sw / 2 + (i + 0.5) * (sw / n), 2.0, fz + 0.35, 0, 0).box(sw / n, 0.24, 0.06, awn[i % 2], sx - sw / 2 + (i + 0.5) * (sw / n), 1.82, fz + 0.75);
    const hx = dx - sgn * (dw / 2 + 0.05);
    b.box(0.06, 0.06, 0.6, 0x2a2a3a, hx, 2.0, fz + 0.3);
    if (kind === 'bakery') {
      b.box(0.7, 0.5, 0.06, 0x5a3422, hx, 1.45, fz + 0.55).box(0.5, 0.2, 0.08, 0xd89a50, hx, 1.6, fz + 0.6).box(0.3, 0.1, 0.08, 0xc8803a, hx, 1.78, fz + 0.6);
    } else {
      b.box(0.7, 0.5, 0.06, 0x2a5a9a, hx, 1.45, fz + 0.55).box(0.44, 0.28, 0.08, 0xf8f4ea, hx, 1.56, fz + 0.6).box(0.1, 0.1, 0.06, 0xd8303a, hx, 1.65, fz + 0.66);
      const px = sx + sgn * (sw / 2 + 0.2);
      b.box(0.14, 0.8, 0.14, 0x2a2a3a, px, 0, fz + 0.9).box(0.55, 0.6, 0.45, 0xc0302e, px, 0.8, fz + 0.9).box(0.6, 0.1, 0.5, SNOW, px, 1.4, fz + 0.9);
    }
  }
  for (const wy of rows) {
    const gap = shutters ? ww * 1.6 : ww * 1.15;
    for (const s of [-1, 1]) {
      // From beside the door outward, while there is wall left.
      for (let cx = dx + s * (dw / 2 + 0.35 + gap / 2); Math.abs(cx) + gap / 2 < w / 2 - 0.15; cx += s * (gap + 0.5)) {
        if (wy > 1.5 || Math.abs(cx - dx) > dw / 2 + 0.2) window(cx, wy);
        if (!big) break;
      }
    }
    if (wy > 1.5) window(dx, wy); // upstairs over the door
  }

  // ---- Roof: a snowy prism over a slightly larger, lower prism in roof colour -------
  // The lower one only shows as a band along the eaves and gable edges.
  const span = (roof === 'side' ? d : w) / 2 + ov;
  const len = (roof === 'side' ? w : d) + ov * 2;
  const rh = span * pitch;
  const turn = (g: THREE.BufferGeometry) => (roof === 'side' ? g.rotateY(Math.PI / 2) : g);
  const e = 0.22;
  const trimTri = new THREE.Shape();
  trimTri.moveTo(-span - e, -0.18 - (e * rh) / span);
  trimTri.lineTo(span + e, -0.18 - (e * rh) / span);
  trimTri.lineTo(0, rh - 0.18);
  trimTri.closePath();
  const tg = new THREE.ExtrudeGeometry(trimTri, { depth: len - 0.1, bevelEnabled: false }).translate(0, H + 0.05, -(len - 0.1) / 2);
  b.geo(turn(tg), roofC);
  b.geo(turn(prism(span, rh, len).translate(0, H + 0.05, 0)), [roof === 'front' ? wall : roofC, roofC]);
  // Snow lies over the upper part of the slopes (sometimes all of it): a
  // thinner prism a touch above the roof, cut off at a seeded fraction f.
  const f = rng.chance(0.3) ? 1.04 : rng.range(0.55, 0.9);
  const sl = roof === 'front' ? -0.04 : 0.06; // a front gable keeps its painted triangle
  const snowTri = new THREE.Shape();
  snowTri.moveTo(-f * span, rh * (1 - f) + 0.1);
  snowTri.lineTo(f * span, rh * (1 - f) + 0.1);
  snowTri.lineTo(0, rh + 0.12);
  snowTri.closePath();
  b.geo(turn(new THREE.ExtrudeGeometry(snowTri, { depth: len + sl, bevelEnabled: false }).translate(0, H + 0.05, -(len + sl) / 2)), SNOW);
  const roofY = (lx: number, lz: number) => H + 0.05 + rh * (1 - Math.abs(roof === 'side' ? lz : lx) / span);

  // Gable front: a window up in the triangle (round-ish, or a pair).
  if (roof === 'front') {
    const gz = len / 2;
    if (kind === 'workshop') {
      b.glow(1.1, 1.1, 0.08, P.win[2], 0, H + rh * 0.28, gz + 0.02);
      b.box(1.1, 0.08, 0.06, trim, 0, H + rh * 0.28 + 0.5, gz + 0.06).box(0.08, 1.1, 0.06, trim, 0, H + rh * 0.28, gz + 0.06);
      // A sign board over the doors with a few gold "letters".
      b.box(3.4, 0.6, 0.1, 0x5a3422, 0, 0.3 + dh + 0.25, fz + 0.06);
      for (let i = 0; i < 5; i++) b.glow(0.32, 0.3, 0.06, P.gold, -1.2 + i * 0.6, 0.3 + dh + 0.4, fz + 0.12);
    } else if (rh > 1.4) window(0, H + rh * 0.22, 0.6, 0.6, gz);
  } else if (!big && w > 4.8 && rng.chance(0.4)) {
    // A dormer: a small box with its own little gable, sitting on the front slope.
    const lz = span * 0.35;
    const y0 = roofY(0, lz) - 0.6;
    b.frame(x, z, rot);
    b.box(1.3, 1.3, 1.4, wall, 0, y0, lz - 0.2);
    window(0, y0 + 0.45, 0.6, 0.6, lz + 0.5);
    b.geo(prism(0.85, 0.8, 1.7).translate(0, y0 + 1.3, lz - 0.2), [wall, SNOW]);
  }

  // ---- Chimneys (smoke rises from their tops) ----------------------------------------
  const chimneys: THREE.Vector3[] = [];
  const nc = kind === 'bakery' ? 1 : kind === 'cottage' || kind === 'post' ? (rng.chance(0.75) ? 1 : rng.chance(0.3) ? 2 : 0) : 2;
  const brick = style === 'stone' ? 0x7a7a86 : rng.pick([0x8a3a30, 0x7a4a3a, 0x9a8a80]);
  for (let i = 0; i < nc; i++) {
    const lx = nc === 2 ? (i ? 1 : -1) * w * rng.range(0.25, 0.36) : rng.range(-w / 3, w / 3);
    const lz = roof === 'side' ? -span * rng.range(0.15, 0.45) : rng.range(-d / 4, d / 4);
    const top = roofY(lx, lz) + rng.range(0.7, 1.4);
    const cw = rng.range(0.6, 0.9);
    b.box(cw, top - H, cw, brick, lx, H, lz).box(cw + 0.16, 0.18, cw + 0.16, 0x5a4a48, lx, top - 0.18, lz).box(cw + 0.1, 0.14, cw + 0.1, SNOW, lx, top, lz);
    const p = toWorld(lx, lz);
    chimneys.push(new THREE.Vector3(p.x, top + 0.3, p.z));
  }

  // ---- String lights, icicles and little extras ------------------------------------------
  const pts: [number, number, number][] = [];
  if (roof === 'side') {
    for (let lx = -len / 2 + 0.25; lx < len / 2 - 0.1; lx += 0.5) pts.push([lx, H - 0.28, span + 0.08]);
  } else {
    const gz = len / 2 + 0.06;
    const n = Math.round(Math.hypot(span, rh) / 0.45);
    for (let i = 0; i <= n * 2; i++) {
      const f = i / n - 1; // -1..1 along the two rake edges
      pts.push([f * span * 0.97, H - 0.16 + rh * (1 - Math.abs(f)), gz]);
    }
  }
  let eave: THREE.Vector3[] | null = null;
  const m = new THREE.Matrix4().makeRotationY(rot).setPosition(x, 0, z);
  if (o.bare) eave = pts.map(([a, y, c]) => new THREE.Vector3(a, y, c).applyMatrix4(m));
  else if (kind === 'santa' || rng.chance(0.8)) {
    const mono = rng.chance(0.3) ? rng.int(0, 4) : -1; // some houses use one colour only
    pts.forEach(([a, y, c], i) => b.glow(0.17, 0.17, 0.17, P.bulbs[(mono >= 0 ? mono : i % 5) * 3 + ((i * 7) % 3)], a, y, c));
  }
  if (roof === 'side' && rng.chance(0.6)) {
    for (let lx = -len / 2 + 0.2; lx < len / 2; lx += rng.range(0.25, 0.5)) {
      const l = rng.range(0.12, 0.5);
      b.box(0.08, l, 0.08, ICE, lx, H - 0.36 - (e * rh) / span - l, span + 0.12);
    }
  }
  // Snow heaped against the walls.
  for (let i = 0, n = rng.int(1, 3); i < n; i++) {
    const sx = rng.pick([-1, 1]) * rng.range(w * 0.2, w * 0.5);
    if (Math.abs(sx - dx) > dw) b.box(rng.range(0.8, 1.6), rng.range(0.25, 0.5), 0.6, SNOW, sx, 0, fz + 0.3);
  }
  if (kind === 'workshop') {
    // Crates and presents stacked outside the doors, waiting to go.
    for (let i = 0, n = rng.int(3, 6); i < n; i++) {
      const s = rng.range(0.5, 0.8);
      const cx = rng.pick([-1, 1]) * rng.range(dw / 2 + 0.6, w / 2 - 0.4);
      const col = rng.chance(0.5) ? 0x8a6a40 : rng.pick([0xd8343a, 0x2f8a4a, 0x3a6ac8, 0xe8c040]);
      b.box(s, s * 0.8, s, col, cx, 0, fz + rng.range(0.5, 1.2), rng.range(-0.3, 0.3));
      if (rng.chance(0.5)) b.box(s * 0.7, s * 0.6, s * 0.7, rng.pick([0xd8343a, 0xf0f0f4, 0x9a4ac0]), cx, s * 0.8, fz + 0.8, rng.range(-0.5, 0.5));
    }
  }
  if (!big && !shop && rng.chance(0.3)) {
    // A stack of firewood or a pair of candy canes by the door.
    const sx = dx + rng.pick([-1, 1]) * (dw / 2 + 0.6);
    if (rng.chance(0.5)) for (let i = 0; i < 3; i++) b.box(0.9, 0.22, 0.4, 0x6a4428, sx, i * 0.22, fz + 0.35).box(0.92, 0.06, 0.42, SNOW, sx, 0.66, fz + 0.35);
    else for (let y = 0; y < 1.1; y += 0.2) b.box(0.12, 0.2, 0.12, (y / 0.2) % 2 < 1 ? 0xe83a3a : 0xf8f4ee, sx, y, fz + 0.4);
  }

  const doorP = toWorld(dx, fz + 0.1);
  const step = 1.1;
  b.frame();
  return {
    x,
    z,
    rx: w / 2 + 0.2,
    rz: d / 2 - 0.2,
    door: { x: doorP.x, z: doorP.z, dx: Math.sin(rot) * step, dz: Math.cos(rot) * step },
    chimneys,
    lamp,
    eave,
    H,
    w,
  };
}

// ---- Trees and other scatter -------------------------------------------------------------

/** Paint a geometry one flat colour into its vertex colours (bare trees have none). */
function tint(g: THREE.BufferGeometry, hex: number): THREE.BufferGeometry {
  g = g.index ? g.toNonIndexed() : g;
  const c = new THREE.Color(hex);
  const n = g.getAttribute('position').count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

/**
 * One tree (or bush, or rock) into the Builder. Species differ in shape, so a
 * forest edge is a mix of silhouettes. Returns its trunk clearance.
 */
export function addTree(b: Builder, rng: RNG, noise: Noise2D, x: number, z: number, big = 1): number {
  const kind = rng.pick(['fir', 'fir', 'fir', 'spruce', 'spruce', 'pine', 'birch', 'bush', 'rock']);
  const m = new THREE.Matrix4().makeRotationY(rng.range(0, 6.28)).setPosition(x, 0, z);
  if (kind === 'fir' || kind === 'spruce' || kind === 'pine') {
    const h = (kind === 'pine' ? rng.range(3, 4.5) : kind === 'spruce' ? rng.range(6, 10) : rng.range(3.8, 7.5)) * big;
    const { geometry, baseRadius } = coniferGeometry(rng, h);
    const sx = kind === 'spruce' ? 0.62 : kind === 'pine' ? 1.3 : 1;
    geometry.scale(sx, 1, sx);
    b.geo(geometry, undefined, m);
    return baseRadius * sx * 0.75;
  }
  if (kind === 'birch') {
    b.geo(tint(bareTreeGeometry(rng, rng.range(5, 8)), rng.pick([0xd8d4cc, 0x6a5058])), undefined, m);
    return 0.6;
  }
  const r = kind === 'bush' ? rng.range(0.8, 1.8) : rng.range(0.6, 1.3);
  b.geo(rockGeometry(rng, noise, r, kind === 'bush'), undefined, m);
  return kind === 'bush' ? 0 : r;
}
