// Buildings for the village. A building is a few dozen boxes and extruded
// roofs poured into the chunk's Builder, so it costs nothing to draw.
//
// Variety comes from many independent choices multiplied together: footprint
// (plain, L or T with a front wing), storeys, wall style and half-timbering,
// roof type (gable either way, cross-gable, hipped, gambrel, mansard), turret,
// bay window, balcony, dormer, door, windows, shutters, chimneys, porch,
// wreath, icicles and lights. Shops add a shopfront (shops.ts); the big civic
// buildings are in specials.ts.
import * as THREE from 'three';
import { RNG, Noise2D } from '../../engine/rng';
import { bareTreeGeometry, coniferGeometry, rockGeometry } from '../../engine/flora';
import type { Builder, Palette } from './props';
import { shopfront, SHOP_KINDS, type ShopKind } from './shops';

export const SNOW = 0xeef2ff;
export const ICE = 0xcfe4f4;
export const DARK_WIN = 0x2c3048;
export const DOORS = [0xc0302e, 0x2f7a4a, 0x2a5a9a, 0xe0a830, 0x7a3a8a, 0x2a8a8a, 0x8a4a2a, 0xd86a3a];

export interface LampSite {
  x: number;
  y: number;
  z: number;
  power: number;
  reach: number;
}

export type Style = 'timber' | 'ginger' | 'stone' | 'painted' | 'log' | 'brick';
const STYLES: Record<Style, { walls: number[]; trim: number[]; roof: number[] }> = {
  timber: { walls: [0xeee2c8, 0xf2e8d0, 0xe8d8b0, 0xf0e0d0, 0xe8e0e8], trim: [0x4a3226, 0x5a3a2a, 0x3a2a2a], roof: [0xa83a32, 0x3a6a4a, 0x5a3a2e, 0x4a4e66] },
  ginger: { walls: [0xa8622e, 0xb87238, 0x9a5426], trim: [0xf8f4ee], roof: [0xd85a6a, 0x8a4a2a, 0x4a8a5a, 0xf0e8e0] },
  stone: { walls: [0x9a9aa6, 0x8a8a94, 0xa8a49a, 0xb0a898], trim: [0x6a5a50, 0x5a4a40, 0xe8e4dc], roof: [0x3e4458, 0x4a3a3a, 0x2e4a44, 0x5a4a6a] },
  painted: { walls: [0xa8d8c0, 0xf0b8c0, 0xa8c8f0, 0xf4dc8a, 0xc8b0e0, 0xe86a5a, 0x6aa0c8, 0xf0a868], trim: [0xf8f8f4], roof: [0x3a5a8a, 0xa83a32, 0x3a6a4a, 0x6a4a7a, 0x8a5a3a] },
  log: { walls: [0x8a5a36, 0x7a4e30, 0x9a6a40], trim: [0x5a3a22, 0x4a2e1c], roof: [0x3a6a4a, 0x8a3030, 0x4a4e66] },
  brick: { walls: [0xa84a3a, 0x9a3e34, 0xb8603e, 0x8a4a4a], trim: [0xf0ece4, 0x3a2a2a], roof: [0x3e4458, 0x2e4a44, 0x5a3a2e] },
};

export type Kind = 'cottage' | 'santa' | 'workshop' | ShopKind;
export const SHOPS = SHOP_KINDS;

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
  kind: Kind;
  door: Door;
  chimneys: THREE.Vector3[];
  lamp: LampSite | null;
  /** Where string lights would go, when the house was left bare for an elf to decorate. */
  eave: THREE.Vector3[] | null;
  /** Wall height and width (for garlands strung between neighbours). */
  H: number;
  w: number;
}

export interface HouseOpts {
  kind?: Kind;
  /** Footprint, when the caller planned the row (see houseSize). */
  w?: number;
  d?: number;
  /** Leave the string lights off (an elf will hang them). */
  bare?: boolean;
  /** A neighbourhood's own palette: which styles, roof colours and wall tints it uses. */
  palette?: Palette2;
  /** Storeys to choose from (a neighbourhood of low cottages, or tall town houses). */
  storeys?: number[];
}

export interface Palette2 {
  styles: Style[];
  roofs: number[];
  walls: number[];
}

/** Width and depth for a kind of building, so a row can be planned before building. */
export function houseSize(rng: RNG, kind: Kind): { w: number; d: number } {
  if (kind === 'santa') return { w: rng.range(8, 9.5), d: rng.range(5.5, 6.5) };
  if (kind === 'workshop' || kind === 'repair' || kind === 'feed') return { w: rng.range(7.5, 9.5), d: rng.range(5, 6) };
  if (kind !== 'cottage') return { w: rng.range(4.6, 6), d: rng.range(3.8, 4.6) };
  return { w: rng.range(3.4, 6.4), d: rng.range(3.2, 4.8) };
}

/** A triangle prism (roof): base half-span s, height h, length len, centred, ridge along z. */
export function prism(s: number, h: number, len: number, y0 = 0): THREE.BufferGeometry {
  const tri = new THREE.Shape();
  tri.moveTo(-s, y0);
  tri.lineTo(s, y0);
  tri.lineTo(0, y0 + h);
  tri.closePath();
  return new THREE.ExtrudeGeometry(tri, { depth: len, bevelEnabled: false }).translate(0, 0, -len / 2);
}

/** Extrude a closed outline (x, y pairs) along z, centred. */
export function extrude(pts: number[][], len: number): THREE.BufferGeometry {
  const sh = new THREE.Shape();
  pts.forEach(([x, y], i) => (i ? sh.lineTo(x, y) : sh.moveTo(x, y)));
  sh.closePath();
  return new THREE.ExtrudeGeometry(sh, { depth: len, bevelEnabled: false }).translate(0, 0, -len / 2);
}

/** A four-sided pyramid or frustum fitted to a w x d rectangle (hipped and mansard roofs, spires). */
export function pyramid(w: number, d: number, h: number, top = 0): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(top, 1, h, 4, 1, false).rotateY(Math.PI / 4);
  return g.scale((w / 2) * Math.SQRT2, 1, (d / 2) * Math.SQRT2).translate(0, h / 2, 0);
}

export type RoofType = 'side' | 'front' | 'cross' | 'hip' | 'gambrel' | 'mansard';

/** What a roof reports back: its height over a local point, and where its lights would hang. */
interface RoofInfo {
  at(lx: number, lz: number): number;
  lights: [number, number, number][];
  apex: number;
}

/**
 * A roof over a w x d block whose walls are H tall, centred at (ox, oz) in
 * the building's frame. Snow covers a seeded fraction of each slope.
 */
export function roof(b: Builder, rng: RNG, type: RoofType, ox: number, oz: number, w: number, d: number, H: number, pitch: number, colour: number, gable: number): RoofInfo {
  const ov = rng.range(0.3, 0.55);
  const snowF = rng.chance(0.3) ? 1.04 : rng.range(0.5, 0.9);
  const lights: [number, number, number][] = [];
  const eaveRow = (y: number, z: number, x0: number, x1: number) => {
    for (let lx = x0 + 0.25; lx < x1 - 0.1; lx += 0.5) lights.push([lx, y, z]);
  };
  // Everything below is in the building's own frame (the caller set it with b.frame).
  if (type === 'side' || type === 'front' || type === 'cross') {
    // Gable: a prism in roof colour, a thin band below it along the eaves, snow on top.
    const along = type === 'front' ? 'z' : 'x';
    const span = (along === 'x' ? d : w) / 2 + ov;
    const len = (along === 'x' ? w : d) + ov * 2;
    const rh = span * pitch;
    const turn = (g: THREE.BufferGeometry) => (along === 'x' ? g.rotateY(Math.PI / 2) : g).translate(ox, H + 0.05, oz);
    const e = 0.22;
    b.geo(turn(extrude([[-span - e, -0.18 - (e * rh) / span], [span + e, -0.18 - (e * rh) / span], [0, rh - 0.18]], len - 0.1)), colour);
    b.geo(turn(prism(span, rh, len)), [along === 'z' ? gable : colour, colour]);
    const f = snowF;
    b.geo(turn(extrude([[-f * span, rh * (1 - f) + 0.1], [f * span, rh * (1 - f) + 0.1], [0, rh + 0.12]], len + (along === 'z' ? -0.04 : 0.06))), SNOW);
    if (along === 'x') {
      eaveRow(H - 0.28, oz + span + 0.08, ox - len / 2, ox + len / 2);
      for (let lx = -len / 2 + 0.2; rng.chance(0.6) && lx < len / 2; lx += rng.range(0.25, 0.5)) {
        const l = rng.range(0.12, 0.5);
        b.box(0.08, l, 0.08, ICE, ox + lx, H - 0.36 - (e * rh) / span - l, oz + span + 0.12);
      }
    } else {
      const n = Math.round(Math.hypot(span, rh) / 0.45);
      for (let i = 0; i <= n * 2; i++) {
        const k = i / n - 1;
        lights.push([ox + k * span * 0.97, H - 0.16 + rh * (1 - Math.abs(k)), oz + len / 2 + 0.06]);
      }
    }
    return {
      at: (lx, lz) => H + 0.05 + rh * Math.max(0, 1 - Math.abs(along === 'x' ? lz - oz : lx - ox) / span),
      lights,
      apex: H + rh,
    };
  }
  if (type === 'hip') {
    // Hipped: a pyramid stretched over the rectangle; snow on its upper part.
    const rh = Math.min(w, d) * 0.5 * pitch + 0.4;
    b.geo(pyramid(w + ov * 2, d + ov * 2, rh).translate(ox, H, oz), colour);
    const f = Math.min(1, snowF);
    b.geo(pyramid((w + ov * 2) * f, (d + ov * 2) * f, rh * f).translate(ox, H + rh * (1 - f) + 0.08, oz), SNOW);
    eaveRow(H - 0.12, oz + d / 2 + ov + 0.05, ox - w / 2 - ov, ox + w / 2 + ov);
    return { at: () => H + rh * 0.5, lights, apex: H + rh };
  }
  if (type === 'gambrel') {
    // Gambrel (barn): steep lower slopes, shallow upper ones; the outline is extruded along x.
    const s = d / 2 + ov;
    const h1 = s * 0.9 * pitch;
    const h2 = s * 0.45;
    const outline = [[-s, 0], [s, 0], [s * 0.62, h1], [0, h1 + h2], [-s * 0.62, h1]];
    const g = extrude(outline, w + ov * 2).rotateY(Math.PI / 2).translate(ox, H + 0.05, oz);
    b.geo(g, [gable, colour]);
    b.geo(extrude([[-s * 0.66, h1 + 0.06], [s * 0.66, h1 + 0.06], [0, h1 + h2 + 0.12]], w + ov * 2 + 0.06).rotateY(Math.PI / 2).translate(ox, H + 0.05, oz), SNOW);
    eaveRow(H - 0.1, oz + s + 0.06, ox - w / 2 - ov, ox + w / 2 + ov);
    return { at: (_lx, lz) => H + h1 * Math.max(0, 1 - Math.abs(lz - oz) / s) + h2, lights, apex: H + h1 + h2 };
  }
  // Mansard: a steep frustum with dormers, a low flat top heaped with snow.
  const hm = rng.range(1.3, 1.7);
  b.geo(pyramid(w + ov, d + ov, hm, 0.66).translate(ox, H, oz), colour);
  b.box((w + ov) * 0.66, 0.1, (d + ov) * 0.66, SNOW, ox, H + hm, oz);
  const nd = Math.max(1, Math.round(w / 2.2));
  for (let i = 0; i < nd; i++) {
    const lx = ox - w / 2 + (i + 0.5) * (w / nd);
    b.box(0.7, 0.8, 0.6, gable, lx, H + 0.35, oz + (d + ov) * 0.41).box(0.8, 0.1, 0.7, SNOW, lx, H + 1.15, oz + (d + ov) * 0.41);
    lights.push([lx, H + 1.0, oz + (d + ov) * 0.41 + 0.35]);
  }
  eaveRow(H - 0.1, oz + (d + ov) / 2 + 0.05, ox - w / 2, ox + w / 2);
  return { at: () => H + hm, lights, apex: H + hm };
}

/** Everything one building decides, so wings and shops can share it. */
export interface Look {
  style: Style;
  wall: number;
  trim: number;
  roofC: number;
  timber: 'grid' | 'cross' | 'diag' | 'none';
  win: { w: number; h: number; arch: boolean; shutters: number; boxes: boolean };
}

function look(rng: RNG, kind: Kind, pal?: Palette2): Look {
  const style: Style = kind === 'santa' ? 'painted' : kind === 'workshop' || kind === 'repair' || kind === 'feed' ? rng.pick<Style>(['timber', 'log', 'brick']) : pal ? rng.pick(pal.styles) : rng.pick<Style>(['timber', 'ginger', 'stone', 'painted', 'log', 'brick', 'painted', 'timber']);
  const S = STYLES[style];
  // A neighbourhood tints its painted, timbered and brick walls from its own few colours.
  const tinted = pal && (style === 'painted' || style === 'timber') && pal.walls.length;
  const l: Look = {
    style,
    wall: tinted ? rng.pick(pal!.walls) : rng.pick(S.walls),
    trim: rng.pick(S.trim),
    roofC: pal ? rng.pick(pal.roofs) : rng.pick(S.roof),
    timber: style === 'timber' ? rng.pick(['grid', 'cross', 'diag'] as const) : 'none',
    win: { w: rng.pick([0.6, 0.7, 0.8, 1.0, 1.2]), h: rng.pick([0.7, 0.8, 1.0, 1.1]), arch: rng.chance(0.25), shutters: rng.chance(0.35) ? rng.pick(DOORS) : 0, boxes: rng.chance(0.3) },
  };
  if (kind === 'santa') [l.wall, l.trim, l.roofC] = rng.chance(0.5) ? [0xc83a34, 0xf8f4ee, 0x7a2a2a] : [0xf2e6d0, 0xc0302e, 0xa02a2a];
  return l;
}

/** A window with frame, mullions, snowy sill; maybe arched, shuttered, with a flower box. */
export function windowAt(b: Builder, rng: RNG, P: Palette, L: Look, cx: number, cy: number, lz: number, lw = L.win.w, lh = L.win.h): void {
  const lit = rng.chance(0.85);
  if (lit) b.glow(lw, lh, 0.08, rng.pick(P.win), cx, cy, lz + 0.02);
  else b.box(lw, lh, 0.08, DARK_WIN, cx, cy, lz + 0.02);
  if (L.win.arch) (lit ? b.glow(lw * 0.6, 0.18, 0.08, P.win[0], cx, cy + lh, lz + 0.02) : b.box(lw * 0.6, 0.18, 0.08, DARK_WIN, cx, cy + lh, lz + 0.02)).box(lw + 0.14, 0.08, 0.06, L.trim, cx, cy + lh + 0.18, lz + 0.06);
  b.box(0.07, lh, 0.06, L.trim, cx, cy, lz + 0.07).box(lw, 0.07, 0.06, L.trim, cx, cy + lh / 2 - 0.035, lz + 0.07);
  b.box(lw + 0.24, 0.1, 0.22, L.trim, cx, cy - 0.1, lz + 0.08).box(lw + 0.2, 0.08, 0.2, SNOW, cx, cy, lz + 0.1);
  if (L.win.shutters) for (const s of [-1, 1]) b.box(lw * 0.45, lh, 0.06, L.win.shutters, cx + s * (lw * 0.72 + 0.02), cy, lz + 0.05);
  if (L.win.boxes) b.box(lw, 0.22, 0.24, 0x6a4428, cx, cy - 0.34, lz + 0.14).box(lw - 0.05, 0.1, 0.22, SNOW, cx, cy - 0.12, lz + 0.14);
}

/** Wall block with its style painted onto the front face (and timbering per storey). */
function block(b: Builder, rng: RNG, L: Look, ox: number, oz: number, w: number, d: number, H: number, storeys: number) {
  const fz = oz + d / 2;
  b.box(w + 0.16, 0.3, d + 0.16, L.style === 'stone' ? 0x6a6a74 : 0x7a7a86, ox, 0, oz);
  b.box(w, H, d, L.wall, ox, 0.05, oz);
  const sh = H / storeys;
  if (L.style === 'timber') {
    for (const sx of [-1, 1]) b.box(0.2, H, 0.08, L.trim, ox + sx * (w / 2 - 0.1), 0.05, fz);
    for (let k = 1; k <= storeys; k++) b.box(w, 0.16, 0.08, L.trim, ox, k * sh - 0.1, fz);
    // Half-timbering in the upper storeys (or the one storey): posts, crosses or diagonals.
    for (let k = storeys > 1 ? 1 : 0; k < storeys; k++) {
      const y0 = k * sh + 0.05;
      const n = Math.max(2, Math.round(w / 1.4));
      for (let i = 1; i < n; i++) {
        const px = ox - w / 2 + (i * w) / n;
        if (L.timber === 'grid') b.box(0.12, sh - 0.15, 0.06, L.trim, px, y0, fz + 0.01);
        else if (L.timber === 'cross' && i % 2) for (const a of [-0.7, 0.7]) b.box(0.1, sh * 0.95, 0.06, L.trim, px, y0, fz + 0.01, 0, a);
        else if (L.timber === 'diag') b.box(0.1, sh * 0.95, 0.06, L.trim, px, y0, fz + 0.01, 0, i % 2 ? 0.5 : -0.5);
      }
    }
  } else if (L.style === 'ginger') {
    for (let xi = ox - w / 2 + 0.15; xi < ox + w / 2; xi += 0.32) b.box(0.26, rng.chance(0.5) ? 0.22 : 0.14, 0.08, 0xf8f4ee, xi, H - 0.2, fz);
    for (const sx of [-1, 1]) b.box(0.14, H, 0.1, 0xf8f4ee, ox + sx * (w / 2 - 0.05), 0.05, fz);
    for (let i = 0, n = rng.int(3, 7); i < n; i++) b.box(0.2, 0.2, 0.1, rng.pick([0xe83a4a, 0x4ac06a, 0xf0c040, 0x5a8ae8, 0xe87ad0]), ox + rng.range(-w / 2 + 0.3, w / 2 - 0.3), rng.range(0.4, H - 0.6), fz + 0.02);
  } else if (L.style === 'stone') {
    for (let i = 0, n = Math.round(w * H * 0.8); i < n; i++) b.box(rng.range(0.3, 0.6), rng.range(0.18, 0.3), 0.06, rng.chance(0.5) ? 0x7a7a86 : 0xb8b4b0, ox + rng.range(-w / 2 + 0.3, w / 2 - 0.3), rng.range(0.4, H - 0.4), fz);
    for (const sx of [-1, 1]) for (let y = 0.3; y < H - 0.3; y += 0.6) b.box(0.4, 0.3, 0.08, 0xc8c4bc, ox + sx * (w / 2 - 0.2), y, fz);
  } else if (L.style === 'painted') {
    for (const sx of [-1, 1]) b.box(0.18, H, 0.08, L.trim, ox + sx * (w / 2 - 0.09), 0.05, fz);
    for (let k = 0; k < storeys; k++) b.box(w, 0.16, 0.08, L.trim, ox, 0.3 + k * sh, fz);
  } else if (L.style === 'brick') {
    for (let y = 0.5; y < H; y += 0.5) b.box(w, 0.05, 0.05, 0x7a3a30, ox, y, fz);
    for (const sx of [-1, 1]) b.box(0.22, H, 0.08, L.trim === 0x3a2a2a ? 0x7a3a30 : L.trim, ox + sx * (w / 2 - 0.11), 0.05, fz);
  } else {
    for (let y = 0.45; y < H; y += 0.36) b.box(w, 0.06, 0.06, 0x5a3820, ox, y, fz);
    for (const sx of [-1, 1]) for (let y = 0.3; y < H; y += 0.36) b.box(0.22, 0.24, 0.22, 0x6a4428, ox + sx * (w / 2 + 0.05), y, fz - 0.05);
  }
}

export function buildHouse(b: Builder, rng: RNG, P: Palette, x: number, z: number, rot: number, o: HouseOpts = {}): House {
  const kind = o.kind ?? 'cottage';
  const shop = (SHOP_KINDS as readonly string[]).includes(kind);
  const big = kind === 'santa' || kind === 'workshop' || kind === 'repair' || kind === 'feed';
  const L = look(rng, kind, o.palette);
  const size = o.w && o.d ? { w: o.w, d: o.d } : houseSize(rng, kind);
  const { w, d } = size;
  // Storeys: cottages one or two (sometimes three), shops at least two over the shopfront.
  const storeys = kind === 'santa' ? 2 : big ? 1 : shop ? rng.pick([2, 2, 3]) : rng.pick(o.storeys ?? [1, 1, 2, 2, 3]);
  const sh = big && kind !== 'santa' ? rng.range(3.4, 3.9) : rng.range(1.5, 1.75);
  const H = storeys * sh + (shop ? 0.95 : 0);
  // Footprint: a plain block, or an L or T with a wing stepping forward toward us.
  const wingT = !big && !shop && w > 4.4 && rng.chance(0.35) ? rng.pick(['L', 'T'] as const) : null;
  const roofType: RoofType =
    kind === 'workshop' ? 'front' : kind === 'repair' || kind === 'feed' ? 'gambrel' : kind === 'santa' ? rng.pick(['side', 'cross'] as const) : shop ? rng.pick(['side', 'front', 'hip', 'mansard'] as const) : rng.pick(['side', 'side', 'front', 'front', 'cross', 'hip', 'gambrel', 'mansard'] as const);
  const pitch = big ? rng.range(0.85, 1.1) : rng.range(0.9, 1.7);
  b.frame(x, z, rot);
  const fz = d / 2;
  block(b, rng, L, 0, 0, w, d, H, storeys);
  const rf = roof(b, rng, roofType === 'cross' ? 'side' : roofType, 0, 0, w, d, H, pitch, L.roofC, L.wall);
  b.frame(x, z, rot);
  let frontZ = fz;
  let dx = 0;
  const dw = kind === 'workshop' || kind === 'repair' || kind === 'feed' ? 2.6 : kind === 'santa' ? 1.3 : rng.range(0.8, 1.1);
  const dh = big && kind !== 'santa' ? 2.6 : kind === 'santa' ? 2.0 : rng.range(1.45, 1.75);

  // ---- A front wing (L or T) or cross gable: a block stepping forward with its own front gable ----
  let wing: { x: number; w: number; front: number } | null = null;
  if (wingT || roofType === 'cross') {
    const ww = roofType === 'cross' && !wingT ? Math.min(w * 0.45, 3.2) : w * rng.range(0.38, 0.5);
    const wx = wingT === 'L' ? rng.pick([-1, 1]) * (w / 2 - ww / 2) : 0;
    const p = rng.range(0.9, 2.0);
    const wd = p + 1.2;
    const wH = Math.min(H, Math.max(sh, H - (rng.chance(0.5) ? sh : 0)));
    block(b, rng, L, wx, fz + p - wd / 2, ww, wd, wH, Math.max(1, Math.round(wH / sh)));
    roof(b, rng, 'front', wx, fz + p - wd / 2, ww, wd + 0.2, wH, rng.range(1.0, 1.5), L.roofC, L.wall);
    b.frame(x, z, rot);
    wing = { x: wx, w: ww, front: fz + p };
    if (rng.chance(0.5)) windowAt(b, rng, P, L, wx, wH + 0.25, fz + p - 0.05 + 0.35, 0.5, 0.5); // up in the wing's gable
  }

  // ---- Door, step, wreath -------------------------------------------------------------
  const sgn = rng.pick([-1, 1]);
  if (shop) dx = -sgn * (w / 2 - dw / 2 - 0.45);
  else if (wing && wingT === 'L') dx = rng.chance(0.5) ? wing.x : -Math.sign(wing.x || 1) * Math.min(w / 4, 1.2);
  else if (!big && rng.chance(0.4)) dx = sgn * (w / 2 - dw / 2 - 0.5) * rng.range(0.4, 0.9);
  if (wing && Math.abs(dx - wing.x) < wing.w / 2 + 0.1) frontZ = wing.front;
  if (wing && wingT === 'T') (dx = 0), (frontZ = wing.front);
  const doorC = kind === 'santa' ? 0x2f6a3e : rng.pick(DOORS);
  b.box(dw + 0.24, dh + 0.12, 0.08, L.trim, dx, 0.3, frontZ + 0.01);
  if (big && kind !== 'santa') {
    for (const s of [-1, 1]) b.box(dw / 2 - 0.08, dh, 0.1, doorC, dx + (s * dw) / 4, 0.3, frontZ + 0.04);
    for (const s of [-1, 1]) b.box(0.08, dh * 0.9, 0.06, 0xf8f4ee, dx + (s * dw) / 4, 0.35, frontZ + 0.1, 0, s * 0.5);
  } else if (rng.chance(0.3) && !shop) {
    // A round-topped door: the panel plus a narrower top piece.
    b.box(dw, dh - 0.2, 0.1, doorC, dx, 0.3, frontZ + 0.04).box(dw * 0.6, 0.2, 0.1, doorC, dx, 0.1 + dh, frontZ + 0.04);
  } else b.box(dw, dh, 0.1, doorC, dx, 0.3, frontZ + 0.04);
  b.glow(0.08, 0.08, 0.06, P.gold, dx + dw * 0.32, 0.3 + dh * 0.45, frontZ + 0.1);
  if (!big && rng.chance(0.3)) b.glow(dw * 0.4, 0.22, 0.06, P.win[0], dx, 0.3 + dh * 0.72, frontZ + 0.1);
  b.box(dw + 0.7, 0.18, 0.55, 0x8a8a96, dx, 0, frontZ + 0.3);
  if (kind === 'santa' || rng.chance(0.45)) {
    const wy = 0.3 + dh * 0.62;
    const r = 0.24;
    b.box(r * 2, 0.12, 0.08, 0x2f6a3e, dx, wy + r - 0.06, frontZ + 0.12).box(r * 2, 0.12, 0.08, 0x2f6a3e, dx, wy - r - 0.06, frontZ + 0.12);
    b.box(0.12, r * 2, 0.08, 0x2f6a3e, dx - r + 0.06, wy - r, frontZ + 0.12).box(0.12, r * 2, 0.08, 0x2f6a3e, dx + r - 0.06, wy - r, frontZ + 0.12);
    b.box(0.18, 0.12, 0.06, 0xd8343a, dx, wy - r - 0.12, frontZ + 0.16);
  }
  const toWorld = (lx: number, lz: number) => ({ x: x + lx * Math.cos(rot) + lz * Math.sin(rot), z: z - lx * Math.sin(rot) + lz * Math.cos(rot) });
  let lamp: LampSite | null = null;
  if (kind === 'santa' || (!big && !shop && rng.chance(0.3))) {
    const pw = dw + 1.2;
    const py = 0.3 + dh + 0.2;
    for (const s of [-1, 1]) b.box(0.14, py, 0.14, L.trim, dx + (s * pw) / 2, 0, frontZ + 1.05);
    b.box(pw + 0.4, 0.16, 1.1, L.roofC, dx, py, frontZ + 0.5).box(pw + 0.3, 0.1, 0.55, SNOW, dx, py + 0.16, frontZ + 0.3);
    b.glow(0.26, 0.3, 0.26, P.lantern, dx, py - 0.36, frontZ + 0.75);
    const p = toWorld(dx, frontZ + 0.8);
    lamp = { x: p.x, y: py - 0.4, z: p.z, power: 9, reach: 10 };
  } else if (rng.chance(0.5)) {
    const lx = dx + (dw / 2 + 0.35) * rng.pick([-1, 1]);
    b.box(0.06, 0.06, 0.3, 0x2a2a3a, lx, 0.3 + dh * 0.85, frontZ + 0.15).glow(0.22, 0.28, 0.22, P.lantern, lx, 0.3 + dh * 0.85 - 0.3, frontZ + 0.25);
  }

  // ---- Shopfront, or windows storey by storey ----------------------------------------------
  const free = (cx: number, half: number) => Math.abs(cx - dx) > dw / 2 + half + 0.15 && (!wing || Math.abs(cx - wing.x) > wing.w / 2 + half + 0.1) && Math.abs(cx) + half < w / 2 - 0.2;
  if (shop) shopfront(b, rng, P, kind as ShopKind, { w, H, fz, dx, dw, dh, sgn, trim: L.trim, sh });
  const bay = !shop && !big && rng.chance(0.25);
  const balcony = storeys > 1 && rng.chance(0.3);
  for (let k = shop ? 1 : 0; k < storeys; k++) {
    const y = (shop ? 0.95 : 0) + k * sh + (k === 0 ? 0.75 : 0.45);
    const step = L.win.w + (L.win.shutters ? 1.2 : 0.8);
    for (let cx = -w / 2 + step / 2 + 0.2; cx < w / 2 - step / 2; cx += step) {
      if (k > 0 && balcony && Math.abs(cx - dx) < step / 2) continue;
      if (k === 0 ? !free(cx, L.win.w / 2) : wing && Math.abs(cx - wing.x) < wing.w / 2 + L.win.w / 2) continue;
      if (k === 0 && bay && Math.abs(cx - (dx + sgn * 2)) < step / 2 && free(cx, 0.8)) {
        // A bay window: a glazed box standing out from the wall, a little roof over it.
        b.box(1.5, 1.3, 0.55, L.wall, cx, 0.3, fz + 0.27).glow(1.2, 0.9, 0.06, P.win[1], cx, 0.6, fz + 0.56);
        b.box(1.7, 0.12, 0.75, L.roofC, cx, 1.6, fz + 0.3).box(1.6, 0.08, 0.6, SNOW, cx, 1.72, fz + 0.28);
        continue;
      }
      windowAt(b, rng, P, L, cx, y, fz);
    }
    if (k > 0 && balcony) {
      // A balcony over the door: slab, railing, a glazed door behind.
      const by = (shop ? 0.6 : 0) + k * sh;
      b.glow(0.8, 1.1, 0.06, P.win[0], dx, by + 0.1, fz + 0.02);
      b.box(1.8, 0.12, 0.7, L.trim, dx, by, fz + 0.35).box(1.7, 0.08, 0.6, SNOW, dx, by + 0.12, fz + 0.35);
      for (let i = 0; i < 6; i++) b.box(0.05, 0.45, 0.05, L.trim, dx - 0.8 + i * 0.32, by + 0.12, fz + 0.66);
      b.box(1.8, 0.06, 0.06, L.trim, dx, by + 0.57, fz + 0.66);
    }
  }
  if (roofType === 'front' && rf.apex - H > 1.4) windowAt(b, rng, P, L, 0, H + (rf.apex - H) * 0.22, d / 2 + 0.35, 0.6, 0.6);

  // ---- A turret on a front corner: round tower, pointed cap, a lit window --------------------
  if (!big && !shop && storeys > 1 && rng.chance(0.2)) {
    const tx = rng.pick([-1, 1]) * (w / 2 - 0.2);
    const th = H + rng.range(0.8, 1.6);
    b.geo(new THREE.CylinderGeometry(0.85, 0.85, th, 8).translate(tx, th / 2, fz - 0.4), L.wall);
    b.glow(0.4, 0.6, 0.06, P.win[2], tx, th - 1.1, fz + 0.47);
    b.geo(new THREE.ConeGeometry(1.1, 2.2, 8).translate(tx, th + 1.1, fz - 0.4), L.roofC).geo(new THREE.ConeGeometry(0.55, 1.1, 8).translate(tx, th + 1.66, fz - 0.4), SNOW);
  }

  // ---- Chimneys (smoke rises from their tops) ----------------------------------------
  const chimneys: THREE.Vector3[] = [];
  const nc = kind === 'bakery' || kind === 'cocoa' ? 2 : big ? 2 : rng.chance(0.75) ? 1 : rng.chance(0.3) ? 2 : 0;
  const brick = L.style === 'stone' ? 0x7a7a86 : rng.pick([0x8a3a30, 0x7a4a3a, 0x9a8a80]);
  for (let i = 0; i < nc; i++) {
    const lx = nc === 2 ? (i ? 1 : -1) * w * rng.range(0.22, 0.34) : rng.range(-w / 3, w / 3);
    const lz = -d * rng.range(0.05, 0.25);
    const top = rf.at(lx, lz) + rng.range(0.7, 1.3);
    const cw = rng.range(0.6, 0.9);
    b.box(cw, top - H, cw, brick, lx, H, lz).box(cw + 0.16, 0.18, cw + 0.16, 0x5a4a48, lx, top - 0.18, lz).box(cw + 0.1, 0.14, cw + 0.1, SNOW, lx, top, lz);
    const p = toWorld(lx, lz);
    chimneys.push(new THREE.Vector3(p.x, top + 0.3, p.z));
  }

  // ---- String lights, snow heaps and little extras -----------------------------------------
  let eave: THREE.Vector3[] | null = null;
  const m = new THREE.Matrix4().makeRotationY(rot).setPosition(x, 0, z);
  if (o.bare) eave = rf.lights.map(([a, y, c]) => new THREE.Vector3(a, y, c).applyMatrix4(m));
  else if (kind === 'santa' || rng.chance(0.75)) {
    const mono = rng.chance(0.3) ? rng.int(0, 4) : -1;
    rf.lights.forEach(([a, y, c], i) => b.glow(0.17, 0.17, 0.17, P.bulbs[(mono >= 0 ? mono : i % 5) * 3 + ((i * 7) % 3)], a, y, c));
  }
  for (let i = 0, n = rng.int(1, 3); i < n; i++) {
    const sx = rng.pick([-1, 1]) * rng.range(w * 0.2, w * 0.5);
    if (Math.abs(sx - dx) > dw && (!wing || Math.abs(sx - wing.x) > wing.w / 2)) b.box(rng.range(0.8, 1.6), rng.range(0.25, 0.5), 0.6, SNOW, sx, 0, fz + 0.3);
  }
  if (kind === 'workshop') {
    for (let i = 0, n = rng.int(3, 6); i < n; i++) {
      const s = rng.range(0.5, 0.8);
      const cx = rng.pick([-1, 1]) * rng.range(dw / 2 + 0.6, w / 2 - 0.4);
      b.box(s, s * 0.8, s, rng.chance(0.5) ? 0x8a6a40 : rng.pick([0xd8343a, 0x2f8a4a, 0x3a6ac8, 0xe8c040]), cx, 0, fz + rng.range(0.5, 1.2), rng.range(-0.3, 0.3));
    }
    b.box(3.4, 0.6, 0.1, 0x5a3422, 0, 0.3 + dh + 0.25, fz + 0.06);
    for (let i = 0; i < 5; i++) b.glow(0.32, 0.3, 0.06, P.gold, -1.2 + i * 0.6, 0.3 + dh + 0.4, fz + 0.12);
  }
  if (!big && !shop && rng.chance(0.3)) {
    const sx = dx + rng.pick([-1, 1]) * (dw / 2 + 0.6);
    if (rng.chance(0.5)) for (let i = 0; i < 3; i++) b.box(0.9, 0.22, 0.4, 0x6a4428, sx, i * 0.22, frontZ + 0.35).box(0.92, 0.06, 0.42, SNOW, sx, 0.66, frontZ + 0.35);
    else for (let y = 0; y < 1.1; y += 0.2) b.box(0.12, 0.2, 0.12, (y / 0.2) % 2 < 1 ? 0xe83a3a : 0xf8f4ee, sx, y, frontZ + 0.4);
  }

  const doorP = toWorld(dx, frontZ + 0.1);
  const stepD = 1.1;
  b.frame();
  return {
    x,
    z,
    rx: w / 2 + 0.2,
    rz: d / 2 - 0.2 + (wing ? (wing.front - fz) / 2 : 0),
    kind,
    door: { x: doorP.x, z: doorP.z, dx: Math.sin(rot) * stepD, dz: Math.cos(rot) * stepD },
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
 * grove is a mix of silhouettes. Returns its trunk clearance.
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
