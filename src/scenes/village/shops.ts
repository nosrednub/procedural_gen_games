// Shopfronts. Each kind of shop must be recognisable from above at a few
// pixels: its awning (colour and pattern), its hanging sign (a tiny symbol on
// a board), what stands in its glowing window, and what stands outside.
import * as THREE from 'three';
import { RNG } from '../../engine/rng';
import type { Builder, Palette } from './props';

const SNOW = 0xeef2ff;
const IRON = 0x2a2a3a;

export const SHOP_KINDS = ['toys', 'bakery', 'sweets', 'post', 'hats', 'candles', 'books', 'cocoa', 'feed', 'repair'] as const;
export type ShopKind = (typeof SHOP_KINDS)[number];

/** Measurements of the building the shopfront goes on (its own frame, front face at fz). */
export interface Front {
  w: number;
  H: number;
  fz: number;
  /** Door centre and size; the window takes the wall on the `sgn` side of it. */
  dx: number;
  dw: number;
  dh: number;
  sgn: number;
  trim: number;
  sh: number;
}

type Awning = { cols: number[]; style: 'stripe' | 'scallop' | 'flat' };
const AWNINGS: Record<ShopKind, Awning[]> = {
  toys: [{ cols: [0x2a5a9a, 0xf0d040], style: 'stripe' }, { cols: [0xc0302e], style: 'scallop' }],
  bakery: [{ cols: [0xd8303a, 0xf6f2ee], style: 'stripe' }, { cols: [0xc8803a], style: 'scallop' }],
  sweets: [{ cols: [0xe8508a, 0xf6f2ee], style: 'stripe' }, { cols: [0xd8303a, 0xf6f2ee], style: 'stripe' }],
  post: [{ cols: [0x2a4a8a], style: 'flat' }],
  hats: [{ cols: [0x5a2a6a, 0xe8d8a0], style: 'stripe' }, { cols: [0x2f5a3e], style: 'scallop' }],
  candles: [{ cols: [0x8a2a2a], style: 'scallop' }, { cols: [0x6a4a2a, 0xf0d890], style: 'stripe' }],
  books: [{ cols: [0x2f5a3e], style: 'flat' }, { cols: [0x4a3a6a], style: 'scallop' }],
  cocoa: [{ cols: [0x6a3a22, 0xf0e8d8], style: 'stripe' }, { cols: [0x2a8a8a, 0xf6f2ee], style: 'stripe' }],
  feed: [{ cols: [0x6a4a2a], style: 'flat' }],
  repair: [{ cols: [0x5a5a62], style: 'flat' }],
};

/** A barrel: an eight-sided cylinder with two dark hoops and a snow lid. */
export function barrel(b: Builder, x: number, z: number) {
  b.geo(new THREE.CylinderGeometry(0.32, 0.32, 0.8, 8).translate(x, 0.4, z), 0x8a5a32);
  b.box(0.66, 0.06, 0.66, 0x3a2a2a, x, 0.15, z).box(0.66, 0.06, 0.66, 0x3a2a2a, x, 0.6, z).box(0.5, 0.06, 0.5, SNOW, x, 0.8, z);
}

/** The hanging sign's little picture, drawn in boxes at (x, y, z) facing us. */
function symbol(b: Builder, P: Palette, kind: ShopKind, x: number, y: number, z: number) {
  switch (kind) {
    case 'toys': return void b.box(0.18, 0.24, 0.06, 0xc0302e, x, y - 0.05, z).box(0.14, 0.14, 0.06, 0xf0c8a0, x, y + 0.19, z).box(0.16, 0.12, 0.06, 0x1a1a22, x, y + 0.31, z);
    case 'bakery': return void b.box(0.42, 0.16, 0.06, 0xd89a50, x, y, z).box(0.3, 0.08, 0.06, 0xc8803a, x, y + 0.16, z);
    case 'sweets': for (let i = 0; i < 4; i++) b.box(0.08, 0.1, 0.06, i % 2 ? 0xf6f2ee : 0xd8303a, x, y - 0.1 + i * 0.1, z); return void b.box(0.2, 0.08, 0.06, 0xd8303a, x + 0.06, y + 0.3, z);
    case 'post': return void b.box(0.4, 0.26, 0.06, 0xf8f4ea, x, y, z).box(0.1, 0.1, 0.06, 0xd8303a, x, y + 0.08, z + 0.02);
    case 'hats': return void b.box(0.42, 0.06, 0.06, 0x1a1a22, x, y, z).box(0.24, 0.26, 0.06, 0x1a1a22, x, y + 0.06, z).box(0.26, 0.05, 0.06, 0xc0302e, x, y + 0.08, z + 0.01);
    case 'candles': return void b.box(0.12, 0.3, 0.06, 0xf6f2ee, x, y - 0.1, z).glow(0.08, 0.1, 0.06, P.lantern, x, y + 0.22, z);
    case 'books': return void b.box(0.2, 0.26, 0.06, 0xc0302e, x - 0.11, y, z, 0, 0.2).box(0.2, 0.26, 0.06, 0x2a5a9a, x + 0.11, y, z, 0, -0.2);
    case 'cocoa': return void b.box(0.26, 0.26, 0.06, 0xf6f2ee, x, y - 0.05, z).box(0.08, 0.14, 0.06, 0xf6f2ee, x + 0.17, y + 0.02, z).box(0.2, 0.06, 0.06, 0x5a3422, x, y + 0.18, z + 0.01);
    case 'feed': return void b.box(0.4, 0.26, 0.06, 0xd8b860, x, y, z).box(0.42, 0.04, 0.06, 0x8a6a30, x, y + 0.1, z + 0.01);
    case 'repair': return void b.box(0.44, 0.06, 0.06, 0xe0b040, x, y, z).box(0.06, 0.22, 0.06, 0xe0b040, x + 0.2, y, z);
  }
}

/** What stands in the shop window: small boxes in front of the glow, along its sill. */
function display(b: Builder, rng: RNG, P: Palette, kind: ShopKind, sx: number, sw: number, y: number, z: number) {
  const n = Math.max(3, Math.floor(sw / 0.3));
  for (let i = 0; i < n; i++) {
    const x = sx - sw / 2 + (i + 0.5) * (sw / n);
    switch (kind) {
      case 'toys': {
        const c = rng.pick([0xc0302e, 0x2a5a9a, 0xe0b040, 0x40b0b0, 0x9a6a3a]);
        if (i % 3 === 1) b.box(0.2, 0.22, 0.12, 0x9a6a3a, x, y, z).box(0.16, 0.16, 0.12, 0x9a6a3a, x, y + 0.22, z); // a teddy
        else b.box(0.18, rng.range(0.15, 0.4), 0.12, c, x, y, z);
        break;
      }
      case 'bakery':
        if (i % 2) b.box(0.14, 0.2, 0.1, 0x8a4a22, x, y, z).box(0.24, 0.06, 0.1, 0x8a4a22, x, y + 0.12, z); // gingerbread folk
        else b.box(0.24, 0.12, 0.12, rng.pick([0xd89a50, 0xc8803a, 0xe8c080]), x, y, z).box(0.18, 0.1, 0.1, 0xf6f2ee, x, y + 0.12, z);
        break;
      case 'sweets': // glass jars of sweets
        b.box(0.18, 0.28, 0.14, 0xdfeef4, x, y, z).box(0.14, 0.16, 0.15, rng.pick([0xe8508a, 0xf0c040, 0x5ad07a, 0xd8303a, 0x8a5ad8]), x, y + 0.02, z).box(0.2, 0.05, 0.16, 0xc0302e, x, y + 0.28, z);
        break;
      case 'hats': // hats on little stands
        b.box(0.04, 0.3, 0.04, IRON, x, y, z);
        if (i % 2) b.box(0.24, 0.05, 0.14, 0x1a1a22, x, y + 0.3, z).box(0.16, 0.16, 0.12, rng.pick([0x1a1a22, 0x5a2a6a]), x, y + 0.35, z);
        else b.box(0.2, 0.14, 0.14, rng.pick([0x2f7a4a, 0xc0302e]), x, y + 0.3, z).box(0.1, 0.12, 0.1, 0xffd24a, x, y + 0.44, z);
        break;
      case 'candles': {
        const h = rng.range(0.15, 0.4);
        b.box(0.08, h, 0.08, rng.pick([0xf6f2ee, 0xd8303a, 0xf0e0a0]), x, y, z).glow(0.06, 0.08, 0.06, P.lantern, x, y + h, z);
        break;
      }
      case 'books':
        for (let k = 0; k < 3; k++) b.box(0.07, rng.range(0.22, 0.34), 0.14, rng.pick([0xc0302e, 0x2a5a9a, 0x2f7a4a, 0xe0b040, 0x6a3a8a, 0xf0e8d8]), x - 0.08 + k * 0.08, y, z);
        break;
      case 'cocoa':
        if (i % 2) b.box(0.12, 0.14, 0.1, rng.pick([0xf6f2ee, 0xd8303a]), x, y, z);
        break;
      default:
        break;
    }
  }
}

/**
 * The ground-floor front of a shop: a wide glowing window with its display,
 * an awning, a sign on a bracket by the door, and the shop's own clutter outside.
 */
export function shopfront(b: Builder, rng: RNG, P: Palette, kind: ShopKind, f: Front): void {
  const { w, fz, dx, dw, sgn, trim } = f;
  const sw = w - dw - 1.4;
  const sx = dx + sgn * (dw / 2 + 0.45 + sw / 2);
  const barn = kind === 'feed' || kind === 'repair';
  const wy = barn ? 1.2 : 0.55;
  const wh = barn ? 0.9 : 1.45;
  const glow = kind === 'bakery' ? P.ember : kind === 'candles' ? P.lantern : rng.pick(P.win);
  // Window: glow, frame, mullions, sill; the display stands just in front of the glass.
  b.glow(sw, wh, 0.08, glow, sx, wy, fz + 0.02);
  b.box(sw + 0.2, 0.12, 0.28, trim, sx, wy - 0.12, fz + 0.1).box(sw + 0.2, 0.1, 0.08, trim, sx, wy + wh, fz + 0.06);
  for (let i = 1; i < Math.round(sw / 1.1); i++) b.box(0.07, wh, 0.06, trim, sx - sw / 2 + (i * sw) / Math.round(sw / 1.1), wy, fz + 0.07);
  if (!barn) display(b, rng, P, kind, sx, sw - 0.2, wy, fz + 0.14);
  // Awning over the window.
  const aw = rng.pick(AWNINGS[kind]);
  const ay = wy + wh + 0.28;
  const n = Math.max(3, Math.round(sw / 0.42));
  for (let i = 0; i < n; i++) {
    const px = sx - sw / 2 + (i + 0.5) * (sw / n);
    const c = aw.cols[i % aw.cols.length];
    b.box(sw / n + 0.01, 0.1, 1.25, c, px, ay, fz + 0.62, 0, 0);
    const v = aw.style === 'scallop' ? (i % 2 ? 0.2 : 0.38) : aw.style === 'flat' ? 0.14 : 0.32;
    b.box(sw / n + 0.01, v, 0.06, aw.style === 'stripe' ? aw.cols[(i + 1) % aw.cols.length] : c, px, ay - v + 0.05, fz + 1.23);
  }
  b.box(sw, 0.06, 0.4, SNOW, sx, ay + 0.1, fz + 0.25); // a little snow against the wall only, so the stripes show
  // Shop name board across the top of the front: a few gold "letters".
  const by = ay + 0.35;
  {
    // The shop's name board above the awning, a few gold "letters" on it.
    const bw = Math.min(w - 0.6, 3.4);
    b.box(bw, 0.42, 0.1, rng.pick([0x2a2a3a, 0x3a2a2a, 0x2a3a2a, 0x5a2a2a]), 0, by - 0.1, fz + 0.06);
    for (let i = 0, n = Math.floor(bw / 0.42) - 1; i < n; i++) b.glow(0.2, 0.2, 0.06, P.gold, -((n - 1) * 0.42) / 2 + i * 0.42, by, fz + 0.12);
  }
  // Hanging sign by the door: bracket, board, symbol.
  const hx = dx - sgn * (dw / 2 + 0.1);
  b.box(0.06, 0.06, 0.7, IRON, hx, 2.0, fz + 0.35);
  b.box(0.06, 0.12, 0.06, IRON, hx, 1.88, fz + 0.62);
  b.box(0.8, 0.7, 0.06, rng.pick([0x5a3422, 0x2a4a3a, 0x3a3a5a, 0x7a2a2a]), hx, 1.2, fz + 0.62).box(0.86, 0.06, 0.08, 0xe0b040, hx, 1.9, fz + 0.62);
  symbol(b, P, kind, hx, 1.45, fz + 0.67);
  // Outside: a little of each shop's world.
  const ox = sx + sgn * (sw / 2 - 0.2);
  switch (kind) {
    case 'toys':
      // A big toy soldier standing guard by the door.
      b.box(0.36, 0.7, 0.3, 0x1a1a22, hx - sgn * 0.0 + sgn * -0.6, 0, fz + 0.6).box(0.42, 0.6, 0.34, 0xc0302e, hx - sgn * 0.6, 0.7, fz + 0.6);
      b.box(0.3, 0.3, 0.3, 0xf0c8a0, hx - sgn * 0.6, 1.3, fz + 0.6).box(0.32, 0.42, 0.32, 0x1a1a22, hx - sgn * 0.6, 1.6, fz + 0.6);
      break;
    case 'bakery':
      b.box(1.2, 0.5, 0.5, 0x7a5232, ox, 0, fz + 1.1).box(1.1, 0.12, 0.4, 0xd89a50, ox, 0.5, fz + 1.1); // bread basket
      break;
    case 'sweets':
      // A giant lollipop and a candy cane by the door.
      b.box(0.08, 1.4, 0.08, 0xf6f2ee, hx, 0, fz + 1.0);
      b.geo(new THREE.CylinderGeometry(0.4, 0.4, 0.1, 10).rotateX(Math.PI / 2).translate(hx, 1.7, fz + 1.0), 0xe8508a);
      b.geo(new THREE.CylinderGeometry(0.22, 0.22, 0.12, 10).rotateX(Math.PI / 2).translate(hx, 1.7, fz + 1.01), 0xf6f2ee);
      for (let y = 0; y < 1.2; y += 0.2) b.box(0.14, 0.2, 0.14, (y / 0.2) % 2 < 1 ? 0xd8303a : 0xf6f2ee, ox, y, fz + 0.8);
      break;
    case 'post':
      for (let i = 0; i < 3; i++) b.box(0.5, 0.06, 0.04, IRON, sx - 0.8 + i * 0.8, 0.4, fz + 0.06); // mail slots
      b.box(0.14, 0.8, 0.14, IRON, ox, 0, fz + 1.0).box(0.55, 0.6, 0.45, 0xc0302e, ox, 0.8, fz + 1.0).box(0.6, 0.1, 0.5, SNOW, ox, 1.4, fz + 1.0);
      for (let i = 0; i < 3; i++) b.box(0.55, 0.6, 0.45, 0x8a6a40, ox - sgn * (0.7 + i * 0.6), 0, fz + 0.7, rng.range(-0.4, 0.4)).box(0.3, 0.12, 0.3, 0x8a6a40, ox - sgn * (0.7 + i * 0.6), 0.6, fz + 0.7);
      break;
    case 'hats':
      b.box(0.1, 1.2, 0.1, IRON, ox, 0, fz + 0.9).box(0.5, 0.06, 0.5, 0x1a1a22, ox, 1.2, fz + 0.9).box(0.3, 0.36, 0.3, 0x1a1a22, ox, 1.26, fz + 0.9);
      break;
    case 'candles':
      for (let i = 0; i < 2; i++) b.box(0.3, 0.5, 0.3, 0x6a4a2a, ox - sgn * i * 0.5, 0, fz + 0.6).glow(0.18, 0.18, 0.18, P.lantern, ox - sgn * i * 0.5, 0.5, fz + 0.6);
      break;
    case 'books':
      b.box(1.2, 0.6, 0.5, 0x6a4428, ox, 0.2, fz + 0.9);
      for (let i = 0; i < 5; i++) b.box(0.08, 0.26, 0.35, rng.pick([0xc0302e, 0x2a5a9a, 0x2f7a4a, 0xe0b040]), ox - 0.45 + i * 0.2, 0.8, fz + 0.9);
      for (const s of [-0.5, 0.5]) b.box(0.08, 0.2, 0.08, 0x2a2026, ox + s, 0, fz + 0.9);
      break;
    case 'cocoa':
      // Outdoor tables with mugs, chairs tucked in.
      for (let i = 0; i < 2; i++) {
        const tx = sx + (i - 0.5) * Math.min(1.8, sw * 0.6);
        b.box(0.12, 0.7, 0.12, IRON, tx, 0, fz + 1.5).box(0.8, 0.06, 0.8, 0x6a4428, tx, 0.7, fz + 1.5).box(0.12, 0.14, 0.12, 0xf6f2ee, tx + 0.15, 0.76, fz + 1.5);
        for (const s of [-1, 1]) b.box(0.36, 0.4, 0.36, 0x7a5232, tx + s * 0.6, 0, fz + 1.5).box(0.36, 0.4, 0.06, 0x7a5232, tx + s * 0.6, 0.4, fz + 1.5 - 0.15);
      }
      break;
    case 'feed':
      for (let i = 0; i < 3; i++) b.box(0.9, 0.5, 0.55, i === 2 ? 0xc8a850 : 0xd8b860, ox + (i === 2 ? -sgn * 0.45 : -sgn * i * 0.95), i === 2 ? 0.5 : 0, fz + 0.8);
      b.box(0.12, 1.0, 0.12, 0x5a3a24, hx - sgn * 1.6, 0, fz + 1.4).box(1.6, 0.1, 0.1, 0x5a3a24, hx - sgn * 0.8, 0.9, fz + 1.4).box(0.12, 1.0, 0.12, 0x5a3a24, hx, 0, fz + 1.4);
      break;
    case 'repair': {
      // A sleigh up on blocks, waiting for new runners.
      const rx = ox - sgn * 0.6;
      b.box(0.4, 0.4, 0.4, 0x6a4428, rx - 0.8, 0, fz + 1.4).box(0.4, 0.4, 0.4, 0x6a4428, rx + 0.8, 0, fz + 1.4);
      b.box(2.2, 0.5, 1.1, 0xb8282e, rx, 0.4, fz + 1.4).box(0.6, 0.6, 1.1, 0xb8282e, rx + 0.8, 0.9, fz + 1.4).box(2.22, 0.08, 1.12, 0xe0b040, rx, 0.9, fz + 1.4);
      for (let i = 0; i < 3; i++) b.box(0.06, 0.9, 0.06, 0x8a8a96, hx - sgn * (0.6 + i * 0.25), 0.6, fz + 0.12); // tools on the wall
      break;
    }
  }
  if (rng.chance(0.5) && !barn) barrel(b, ox - sgn * rng.range(0, 0.6), fz + rng.range(1.0, 1.5));
}
