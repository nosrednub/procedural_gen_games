// The animals' sprites, painted procedurally: each breed side-on, facing right,
// in a strip of frames (walk, canter, stand, graze, lie), with coat patterns,
// shading from the sky above, hair texture, a dark outline and a light rim on
// the top edges, like hand-made pixel art. One atlas for every animal.
//
// Painting is in metres: the canvas transform puts the origin on the ground
// under the middle of the body, y up, PX pixels to the metre.
import { RNG } from '../../engine/rng';

export const CW = 128;
export const CH = 96;
export const PX = 36;
/** The ground line, pixels up from the bottom of a cell. */
export const FOOT = 5;
export const COLS = 13;
/** Frame columns. */
export const F = { walk: 0, canter: 4, stand: 8, graze: 9, graze2: 10, lie: 11, sleep: 12 } as const;

export type Species = 'cow' | 'sheep' | 'lamb' | 'horse' | 'goat';
export const BREEDS = ['holstein', 'jersey', 'hereford', 'sheep', 'lamb', 'bay', 'chestnut', 'grey', 'goat', 'pied', 'trough'] as const;
export type Breed = (typeof BREEDS)[number];
export const ROWS = BREEDS.length;
export const SPECIES: Record<Exclude<Breed, 'trough'>, Species> = { holstein: 'cow', jersey: 'cow', hereford: 'cow', sheep: 'sheep', lamb: 'lamb', bay: 'horse', chestnut: 'horse', grey: 'horse', goat: 'goat', pied: 'goat' };

interface Body {
  len: number;
  top: number;
  belly: number;
  sag: number;
  legW: number;
  neckLen: number;
  neckW: number;
  headLen: number;
  headH: number;
  taper: number;
  /** Neck and head angles with the head up (radians; up from horizontal). */
  neckUp: number;
  headUp: number;
}
const BODY: Record<Species, Body> = {
  cow: { len: 1.95, top: 1.38, belly: 0.7, sag: 0.1, legW: 0.15, neckLen: 0.42, neckW: 0.64, headLen: 0.5, headH: 0.34, taper: 0.84, neckUp: 0.08, headUp: -1.05 },
  horse: { len: 1.7, top: 1.55, belly: 0.95, sag: 0.04, legW: 0.12, neckLen: 0.78, neckW: 0.42, headLen: 0.6, headH: 0.25, taper: 0.62, neckUp: 0.95, headUp: -1.15 },
  sheep: { len: 1.1, top: 0.86, belly: 0.4, sag: 0.02, legW: 0.065, neckLen: 0.3, neckW: 0.34, headLen: 0.3, headH: 0.18, taper: 0.7, neckUp: 0.55, headUp: -0.7 },
  lamb: { len: 0.95, top: 0.8, belly: 0.4, sag: 0.0, legW: 0.07, neckLen: 0.26, neckW: 0.3, headLen: 0.27, headH: 0.19, taper: 0.75, neckUp: 0.7, headUp: -0.6 },
  goat: { len: 1.05, top: 0.82, belly: 0.45, sag: 0.03, legW: 0.06, neckLen: 0.36, neckW: 0.24, headLen: 0.32, headH: 0.15, taper: 0.6, neckUp: 0.95, headUp: -0.9 },
};

interface Coat {
  base: string;
  hair: string;
  legs?: string;
  mane?: string;
  muzzle: string;
  hoof: string;
  head?: string;
}
const COAT: Record<Exclude<Breed, 'trough'>, Coat> = {
  holstein: { base: '#ece6d8', hair: '#fff8ea', muzzle: '#d9a89a', hoof: '#3a3230' },
  jersey: { base: '#a8703e', hair: '#c88e56', legs: '#6e4426', muzzle: '#2e2420', hoof: '#2a2220' },
  hereford: { base: '#8c3c20', hair: '#ae5a34', muzzle: '#e6cfc0', hoof: '#3a3028', head: '#f0e8dc' },
  sheep: { base: '#e2d8c0', hair: '#f6eedc', legs: '#2e2826', muzzle: '#2e2826', hoof: '#1e1a18', head: '#2e2826' },
  lamb: { base: '#eee6d2', hair: '#fffaf0', legs: '#3a3230', muzzle: '#3a3230', hoof: '#2a2422', head: '#3e3432' },
  bay: { base: '#7a4226', hair: '#9a5a36', legs: '#2a1e1a', mane: '#1e1614', muzzle: '#3a2a24', hoof: '#2a2420' },
  chestnut: { base: '#a2562a', hair: '#c47038', mane: '#8a4220', muzzle: '#5a3424', hoof: '#4a3a30' },
  grey: { base: '#b8b6ae', hair: '#e2e0d8', legs: '#6e6c68', mane: '#e8e6de', muzzle: '#4a4644', hoof: '#3a3634' },
  goat: { base: '#e8e2d4', hair: '#fffaf0', muzzle: '#c8a898', hoof: '#4a4038' },
  pied: { base: '#e6dccb', hair: '#fff6e6', muzzle: '#5a4a40', hoof: '#3a3028' },
};

interface Pose {
  /** Swing of each leg (radians, + forward) and knee flex: near front, far front, near hind, far hind. */
  swing: number[];
  flex: number[];
  lift: number;
  pitch: number;
  /** Graze: the muzzle goes to the grass. */
  graze: boolean;
  lie: boolean;
  sleep: boolean;
  tail: number;
  chew: number;
}

const stand = (): Pose => ({ swing: [0.02, -0.04, -0.02, 0.05], flex: [0, 0, 0, 0], lift: 0, pitch: 0, graze: false, lie: false, sleep: false, tail: 0, chew: 0 });

/** A lateral walk: near hind, near front, far hind, far front, a quarter apart. */
function walk(k: number): Pose {
  const p = stand();
  const off = [0.25, 0.75, 0, 0.5];
  for (let i = 0; i < 4; i++) {
    const ph = (k / 4 + off[i]) % 1;
    const swingPh = ph >= 0.6;
    p.swing[i] = swingPh ? -0.32 + 0.64 * ((ph - 0.6) / 0.4) : 0.32 - 0.64 * (ph / 0.6);
    p.flex[i] = swingPh ? Math.sin((Math.PI * (ph - 0.6)) / 0.4) * 0.9 : 0;
  }
  p.tail = Math.sin((k / 4) * Math.PI * 2) * 0.12;
  return p;
}

/** A canter: the hinds push off together, the fronts reach; one moment off the ground. */
function canter(k: number): Pose {
  const p = stand();
  const off = [0.55, 0.45, 0.1, 0.0];
  for (let i = 0; i < 4; i++) {
    const ph = (k / 4 + off[i]) % 1;
    p.swing[i] = Math.cos(ph * Math.PI * 2) * 0.55;
    p.flex[i] = Math.max(0, Math.sin(ph * Math.PI * 2)) * 1.3;
  }
  p.pitch = Math.sin((k / 4) * Math.PI * 2) * 0.07;
  p.lift = k === 2 ? 0.08 : k === 1 ? 0.04 : 0;
  p.tail = 0.5;
  return p;
}

function poseFor(col: number): Pose {
  if (col < 4) return walk(col);
  if (col < 8) return canter(col - 4);
  const p = stand();
  if (col === F.graze || col === F.graze2) {
    p.graze = true;
    p.swing = [0.12, -0.05, -0.04, 0.06];
    p.tail = col === F.graze2 ? 0.45 : -0.05;
    p.chew = col === F.graze2 ? 1 : 0;
  }
  if (col === F.lie || col === F.sleep) {
    p.lie = true;
    p.sleep = col === F.sleep;
  }
  return p;
}

// ---- Painting ------------------------------------------------------------------------

type Ctx = CanvasRenderingContext2D;
const dir = (a: number): [number, number] => [Math.cos(a), Math.sin(a)];

function circle(c: Ctx, x: number, y: number, r: number): void {
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
  c.fill();
}

/** An irregular patch, as on a holstein's coat. */
function blob(c: Ctx, x: number, y: number, r: number, rng: RNG): void {
  const n = 11;
  c.beginPath();
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2;
    const rr = r * rng.range(0.55, 1.15);
    const px = x + Math.cos(a) * rr * 1.25;
    const py = y + Math.sin(a) * rr * 0.85;
    if (k) c.lineTo(px, py);
    else c.moveTo(px, py);
  }
  c.fill();
}

/** A capsule from (x0, y0) radius r0 to (x1, y1) radius r1. */
function capsule(c: Ctx, x0: number, y0: number, r0: number, x1: number, y1: number, r1: number): void {
  const a = Math.atan2(y1 - y0, x1 - x0) + Math.PI / 2;
  c.beginPath();
  c.moveTo(x0 + Math.cos(a) * r0, y0 + Math.sin(a) * r0);
  c.lineTo(x1 + Math.cos(a) * r1, y1 + Math.sin(a) * r1);
  c.lineTo(x1 - Math.cos(a) * r1, y1 - Math.sin(a) * r1);
  c.lineTo(x0 - Math.cos(a) * r0, y0 - Math.sin(a) * r0);
  c.fill();
  circle(c, x0, y0, r0);
  circle(c, x1, y1, r1);
}

/** Leg from its top, down: upper and lower segments, then the hoof. Returns the hoof point. */
function leg(c: Ctx, x: number, y: number, len: number, swing: number, flex: number, w: number, hind: boolean, col: string, lower: string, hoof: string): void {
  const up = len * (hind ? 0.5 : 0.48);
  const lo = len - up;
  const a1 = swing + (hind ? -0.28 : 0);
  const kx = x + Math.sin(a1) * up;
  const ky = y - Math.cos(a1) * up;
  const a2 = swing + (hind ? 0.18 : 0.02) - flex;
  const hx = kx + Math.sin(a2) * lo;
  const hy = ky - Math.cos(a2) * lo;
  c.fillStyle = col;
  capsule(c, x, y, w * (hind ? 1.25 : 1.0), kx, ky, w * 0.55);
  c.fillStyle = lower;
  capsule(c, kx, ky, w * 0.52, hx, hy + w * 0.3, w * 0.42);
  c.fillStyle = hoof;
  capsule(c, hx - w * 0.05, hy + w * 0.2, w * 0.45, hx + w * 0.15, hy + w * 0.08, w * 0.45);
}

function paintFrame(c: Ctx, breed: Exclude<Breed, 'trough'>, col: number, seed: number): void {
  const sp = SPECIES[breed];
  const b = BODY[sp];
  const coat = COAT[breed];
  const p = poseFor(col);
  const rng = new RNG(seed);
  const L = b.len / 2;
  // Lying: the body comes down to the grass.
  const lift = p.lie ? 0.14 - b.belly : p.lift;
  const T = b.top + lift;
  const B = b.belly + lift;
  const legLen = b.belly + 0.1;
  const legTop = b.belly + 0.1 + p.lift;
  const dark = shade(coat.base, 0.62);
  const legCol = coat.legs ?? coat.base;
  const farLeg = shade(legCol, 0.7);
  const wool = sp === 'sheep' || sp === 'lamb';
  const fx = L * 0.6;
  const hx = -L * 0.66;

  // Far legs first, then the tail, the body, the near legs, the neck and head.
  if (!p.lie) {
    leg(c, fx - 0.06, legTop, legLen, p.swing[1], p.flex[1], b.legW * 0.95, false, wool ? farLeg : shade(coat.base, 0.7), farLeg, shade(coat.hoof, 0.8));
    leg(c, hx - 0.06, legTop, legLen, p.swing[3], p.flex[3], b.legW * 0.95, true, wool ? farLeg : shade(coat.base, 0.7), farLeg, shade(coat.hoof, 0.8));
  }
  c.save();
  c.translate(0, (T + B) / 2);
  c.rotate(p.pitch);
  c.translate(0, -(T + B) / 2);
  tail(c, sp, coat, -L, T - 0.1, B, p);
  // The barrel.
  c.fillStyle = coat.base;
  if (wool) {
    for (let k = 0; k < 26; k++) {
      const u = rng.range(-1, 1);
      const v = rng.range(-1, 1);
      if (u * u + v * v > 1) continue;
      circle(c, u * L * 0.92, (T + B) / 2 + v * (T - B) * 0.42, rng.range(0.1, 0.16) * (sp === 'lamb' ? 0.8 : 1));
    }
    c.beginPath();
    c.ellipse(0, (T + B) / 2, L * 0.98, (T - B) / 2, 0, 0, Math.PI * 2);
    c.fill();
  } else {
    c.beginPath();
    c.moveTo(-L, T - 0.08);
    c.bezierCurveTo(-L * 0.5, T + 0.03, L * 0.3, T - 0.07, L * 0.78, T);
    c.bezierCurveTo(L * 1.02, T + 0.02, L * 1.12, (T + B) / 2 + 0.12, L * 1.04, (T + B) / 2);
    c.bezierCurveTo(L * 1.0, B + 0.04, L * 0.85, B - 0.03, L * 0.5, B);
    c.bezierCurveTo(L * 0.1, B - b.sag, -L * 0.4, B - b.sag * 0.6, -L * 0.62, B + 0.04);
    c.bezierCurveTo(-L * 0.85, B + 0.06, -L * 1.06, B + (T - B) * 0.3, -L * 1.05, (T + B) / 2 + 0.04);
    c.bezierCurveTo(-L * 1.07, T - 0.14, -L * 1.03, T - 0.05, -L, T - 0.08);
    c.fill();
    // Hip bones on cows and goats; a round rump on horses.
    if (sp === 'cow' || sp === 'goat') circle(c, -L * 0.72, T - 0.04, b.legW * 0.7);
    if (sp === 'horse') circle(c, -L * 0.7, T - 0.16, 0.24);
    // Udder.
    if (sp === 'cow' && breed !== 'hereford' && !p.lie) {
      c.fillStyle = '#e0b0a0';
      c.beginPath();
      c.ellipse(-L * 0.4, B - 0.03, 0.17, 0.11, 0, 0, Math.PI * 2);
      c.fill();
    }
  }
  c.restore();

  // Near legs (or folded under when lying).
  const lower = coat.legs ?? coat.base;
  if (!p.lie) {
    leg(c, fx, legTop, legLen, p.swing[0], p.flex[0], b.legW, false, wool ? lower : coat.base, lower, coat.hoof);
    leg(c, hx, legTop, legLen, p.swing[2], p.flex[2], b.legW, true, wool ? lower : coat.base, lower, coat.hoof);
  } else {
    // Front leg folded forward under the chest, the hind's hock tucked at the back.
    c.fillStyle = wool ? lower : coat.base;
    capsule(c, fx - 0.1, B + 0.06, b.legW * 0.8, fx + 0.18, 0.07, b.legW * 0.55);
    c.fillStyle = lower;
    capsule(c, fx + 0.18, 0.07, b.legW * 0.5, fx + 0.36, 0.05, b.legW * 0.42);
    c.fillStyle = coat.hoof;
    circle(c, fx + 0.38, 0.05, b.legW * 0.42);
    c.fillStyle = wool ? lower : coat.base;
    capsule(c, hx + 0.05, B + 0.12, b.legW * 1.3, hx + 0.32, 0.06, b.legW * 0.55);
    c.fillStyle = coat.hoof;
    circle(c, hx + 0.42, 0.05, b.legW * 0.42);
  }

  // Neck and head.
  const nbx = L * 0.78;
  const nby = (T + B) / 2 + (T - B) * (sp === 'cow' ? 0.06 : 0.18);
  let na = b.neckUp;
  let ha = b.headUp;
  if (p.graze) {
    // Reach the muzzle to the grass.
    ha = -1.45;
    const need = 0.06 + b.headLen * Math.sin(1.45) - b.headH * 0.2;
    na = -Math.asin(Math.min(1, Math.max(-1, (nby - need) / b.neckLen)));
  } else if (p.lie) {
    na = p.sleep ? -0.2 : b.neckUp * 0.8;
    ha = p.sleep ? -1.0 : b.headUp;
  }
  const [ncx, ncy] = dir(na);
  const ex = nbx + ncx * b.neckLen;
  const ey = nby + ncy * b.neckLen;
  c.fillStyle = sp === 'sheep' || sp === 'lamb' ? coat.base : coat.base;
  capsule(c, nbx - 0.08, nby, b.neckW / 2, ex, ey, b.neckW * 0.3);
  if (sp === 'cow') {
    // The dewlap hanging under the neck.
    capsule(c, L * 0.92, B + 0.12, 0.12, ex - ncx * 0.12, ey - b.neckW * 0.28, 0.06);
  }
  if (coat.mane) {
    // The mane along the top of the neck, a forelock at the poll.
    c.fillStyle = coat.mane;
    const px = -ncy;
    const py = ncx;
    for (let k = 0; k <= 10; k++) {
      const u = k / 10;
      const w = b.neckW / 2 - (b.neckW / 2 - b.neckW * 0.3) * u;
      const mx = nbx - 0.08 + (ex - nbx + 0.08) * u + px * (w - 0.01);
      const my = nby + (ey - nby) * u + py * (w - 0.01);
      capsule(c, mx + px * 0.025, my + py * 0.025, 0.04, mx - px * 0.05 - 0.02, my - py * 0.05 - 0.03, 0.028);
    }
  }
  const [hcx, hcy] = dir(ha);
  const mx = ex + hcx * b.headLen;
  const my = ey + hcy * b.headLen;
  c.fillStyle = coat.head ?? coat.base;
  capsule(c, ex, ey, b.headH / 2, mx, my, (b.headH / 2) * b.taper);
  // Hereford and holstein faces: the white blaze, or the black head.
  if (breed === 'holstein') {
    c.fillStyle = '#1e1c1c';
    capsule(c, ex, ey, b.headH / 2, ex + hcx * b.headLen * 0.75, ey + hcy * b.headLen * 0.75, (b.headH / 2) * 0.8);
    c.fillStyle = coat.base;
    capsule(c, ex + hcx * 0.12 + 0.02, ey + hcy * 0.12, 0.035, mx - hcx * 0.06, my - hcy * 0.06, 0.05);
  }
  if (breed === 'chestnut') {
    c.fillStyle = '#f2eadc';
    capsule(c, ex + hcx * 0.1 - hcy * 0.07, ey + hcy * 0.1 + hcx * 0.07, 0.025, mx - hcx * 0.08 - hcy * 0.06, my - hcy * 0.08 + hcx * 0.06, 0.03);
  }
  // Muzzle.
  c.fillStyle = coat.muzzle;
  circle(c, mx + hcx * 0.01, my + hcy * 0.01, (b.headH / 2) * b.taper * 1.02);
  if (p.chew) {
    c.fillStyle = shade(coat.muzzle, 0.7);
    circle(c, mx - hcx * 0.03 + 0.01, my - 0.03, (b.headH / 2) * b.taper * 0.5);
  }
  // Ears, horns, eye.
  const perpX = -hcy;
  const perpY = hcx;
  const pollX = ex - hcx * 0.02 + perpX * b.headH * 0.4;
  const pollY = ey - hcy * 0.02 + perpY * b.headH * 0.4;
  c.fillStyle = shade(coat.head ?? coat.base, 0.85);
  if (breed === 'holstein') c.fillStyle = '#1e1c1c';
  if (sp === 'horse') {
    capsule(c, pollX, pollY, 0.04, pollX - 0.03 + perpX * 0.14, pollY + perpY * 0.14, 0.015);
    if (coat.mane) {
      c.fillStyle = coat.mane;
      capsule(c, pollX + hcx * 0.06, pollY + hcy * 0.06, 0.04, pollX + hcx * 0.16 - perpX * 0.02, pollY + hcy * 0.16 - perpY * 0.02, 0.02);
    }
  } else if (sp === 'goat') {
    capsule(c, pollX, pollY, 0.03, pollX - 0.1, pollY - 0.04, 0.025);
    c.fillStyle = '#8a7a64';
    capsule(c, pollX + 0.02, pollY + 0.02, 0.025, pollX - 0.07, pollY + 0.12, 0.012);
    // Beard.
    c.fillStyle = shade(coat.base, 0.8);
    capsule(c, mx - hcx * 0.08, my - 0.03, 0.025, mx - hcx * 0.1 - 0.02, my - 0.12, 0.012);
  } else {
    // Cows and sheep: ears straight out to the side and back.
    const er = sp === 'cow' ? 0.06 : 0.04;
    capsule(c, pollX - 0.02, pollY - 0.02, er * 0.6, pollX - 0.12 * (sp === 'cow' ? 1.3 : 1), pollY + 0.02, er);
    if (sp === 'cow' && breed === 'hereford') {
      c.fillStyle = '#d8ccb4';
      capsule(c, pollX + 0.01, pollY + 0.03, 0.022, pollX + 0.07, pollY + 0.09, 0.014);
    }
  }
  if (!p.sleep) {
    c.fillStyle = '#141010';
    const eyX = ex + hcx * b.headLen * 0.3 + perpX * b.headH * 0.16;
    const eyY = ey + hcy * b.headLen * 0.3 + perpY * b.headH * 0.16;
    c.fillRect(eyX - 0.5 / PX, eyY - 0.5 / PX, 1.6 / PX, 1.6 / PX);
  }

  // Coats atop what's painted: patches, then light from the sky, then hair.
  c.save();
  c.globalCompositeOperation = 'source-atop';
  const pr = new RNG(seed ^ 0x5bd1e995);
  if (breed === 'holstein') {
    c.fillStyle = '#1e1c1c';
    for (let k = 0; k < 6; k++) blob(c, pr.range(-L * 1.05, L * 0.9), pr.range(B + 0.05, T + 0.05), pr.range(0.18, 0.32), pr);
    // The neck dark too, more often than not.
    capsule(c, nbx - 0.05, nby + 0.05, b.neckW * 0.4, ex, ey, b.neckW * 0.26);
  }
  if (breed === 'pied') {
    c.fillStyle = '#6a4a32';
    for (let k = 0; k < 4; k++) blob(c, pr.range(-L, L), pr.range(B, T), pr.range(0.12, 0.22), pr);
    capsule(c, nbx, nby, b.neckW * 0.4, ex, ey, b.neckW * 0.3);
  }
  if (breed === 'hereford') {
    // White along the crest, the brisket and the belly; white socks.
    c.fillStyle = '#efe6d6';
    capsule(c, ex - ncx * 0.1, ey - ncy * 0.1 + 0.08, 0.05, ex, ey + 0.1, 0.05);
    capsule(c, L * 0.8, B + 0.06, 0.08, L * 0.2, B - 0.04, 0.05);
    c.fillRect(-L * 1.2, 0, L * 2.4, 0.22);
  }
  if (breed === 'grey') {
    c.fillStyle = 'rgba(240, 238, 232, 0.55)';
    for (let k = 0; k < 40; k++) circle(c, pr.range(-L, L), pr.range(B, T), pr.range(0.03, 0.06));
    c.fillStyle = 'rgba(90, 88, 84, 0.35)';
    for (let k = 0; k < 30; k++) circle(c, pr.range(-L, L), pr.range(B, T), pr.range(0.02, 0.035));
  }
  if (breed === 'chestnut') {
    // One white sock on the near hind.
    c.fillStyle = '#efe6d6';
    c.fillRect(hx - 0.3, 0, 0.6, 0.2);
  }
  if (breed === 'bay') {
    // Black points: the lower legs.
    c.fillStyle = coat.legs!;
    c.fillRect(-L * 1.4, 0, L * 2.8, legLen * 0.42);
  }
  // Form: muscles catching the light at the shoulder and the hindquarter, creases behind them,
  // the barrel rounding away into shadow underneath.
  if (!wool) {
    const mid = (T + B) / 2;
    const hl = (x: number, y: number, rx: number, ry: number, a: number) => {
      const rg = c.createRadialGradient(x, y, 0, x, y, Math.max(rx, ry));
      rg.addColorStop(0, `rgba(255, 238, 205, ${a})`);
      rg.addColorStop(1, 'rgba(255, 238, 205, 0)');
      c.fillStyle = rg;
      c.beginPath();
      c.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
      c.fill();
    };
    hl(L * 0.55, mid + 0.06, 0.32, 0.3, 0.3);
    hl(-L * 0.62, T - 0.22, 0.36, 0.3, 0.32);
    hl(0, T - 0.08, L * 0.8, 0.14, 0.18);
    c.strokeStyle = withAlpha(dark, 0.22);
    c.lineWidth = 1.5 / PX;
    c.beginPath();
    c.moveTo(L * 0.3, T - 0.12);
    c.quadraticCurveTo(L * 0.22, mid, L * 0.32, B + 0.06);
    c.moveTo(-L * 0.32, T - 0.18);
    c.quadraticCurveTo(-L * 0.42, mid - 0.05, -L * 0.3, B + 0.08);
    c.stroke();
    const bg = c.createLinearGradient(0, mid, 0, B - 0.05);
    bg.addColorStop(0, 'rgba(40, 24, 30, 0)');
    bg.addColorStop(1, 'rgba(40, 24, 30, 0.38)');
    c.fillStyle = bg;
    c.fillRect(-L * 1.2, B - 0.1, L * 2.4, mid - B + 0.1);
  } else {
    // Wool: lumpy light on top, grey in the folds underneath.
    const wg = c.createLinearGradient(0, T, 0, B);
    wg.addColorStop(0, 'rgba(255, 250, 235, 0.35)');
    wg.addColorStop(1, 'rgba(70, 60, 60, 0.35)');
    c.fillStyle = wg;
    c.fillRect(-L * 1.2, B - 0.05, L * 2.4, T - B + 0.1);
  }
  // The sky's light from above; dark under the belly and on the legs.
  const g = c.createLinearGradient(0, T + 0.1, 0, 0);
  g.addColorStop(0, 'rgba(255, 244, 220, 0.4)');
  g.addColorStop(0.3, 'rgba(255, 244, 220, 0.0)');
  g.addColorStop(0.62, 'rgba(30, 20, 40, 0.0)');
  g.addColorStop(0.75, 'rgba(30, 20, 40, 0.32)');
  g.addColorStop(1, 'rgba(30, 20, 40, 0.42)');
  c.fillStyle = g;
  c.fillRect(-2, -0.2, 4, 3);
  // Hair: short strokes lying back along the body; little curls on wool.
  for (let k = 0; k < (wool ? 140 : 110); k++) {
    const x = pr.range(-L * 1.1, L * 1.3);
    const y = pr.range(0.05, T + 0.2);
    c.strokeStyle = pr.chance(0.5) ? withAlpha(coat.hair, 0.5) : withAlpha(dark, 0.4);
    c.lineWidth = 1 / PX;
    c.beginPath();
    if (wool) {
      c.arc(x, y, 1.2 / PX, 0, Math.PI * 1.3);
    } else {
      c.moveTo(x, y);
      c.lineTo(x - 0.06, y - 0.02);
    }
    c.stroke();
  }
  c.restore();
}

function tail(c: Ctx, sp: Species, coat: Coat, x: number, y: number, B: number, p: Pose): void {
  const sw = p.tail;
  if (sp === 'horse') {
    c.strokeStyle = coat.mane ?? coat.base;
    c.lineCap = 'round';
    for (let k = 0; k < 5; k++) {
      c.lineWidth = 0.07 - k * 0.008;
      c.beginPath();
      c.moveTo(x + 0.02, y);
      const out = 0.2 + sw * 0.3;
      c.quadraticCurveTo(x - out - k * 0.02, y - 0.1, x - 0.12 - out * 0.6 - k * 0.025 + sw * 0.1, y - 0.75 + k * 0.04 + sw * 0.35);
      c.stroke();
    }
    return;
  }
  if (sp === 'cow') {
    c.strokeStyle = coat.base;
    c.lineWidth = 0.045;
    c.lineCap = 'round';
    c.beginPath();
    c.moveTo(x + 0.02, y + 0.02);
    const tx = x - 0.08 - sw * 0.3;
    const ty = B - 0.3 + Math.abs(sw) * 0.25;
    c.quadraticCurveTo(x - 0.1, y - 0.2, tx, ty);
    c.stroke();
    c.fillStyle = coat.legs ?? shade(coat.base, 0.5);
    capsule(c, tx, ty + 0.04, 0.035, tx + 0.01, ty - 0.08, 0.04);
    return;
  }
  if (sp === 'goat') {
    c.fillStyle = coat.base;
    capsule(c, x, y, 0.035, x - 0.07, y + 0.12, 0.025);
    return;
  }
  c.fillStyle = coat.base;
  capsule(c, x + 0.04, y - 0.04, 0.07, x - 0.06, y - 0.16, 0.05);
}

function paintTrough(c: Ctx): void {
  // A galvanised water trough on short legs, water catching the sky.
  c.fillStyle = '#6e6a62';
  c.fillRect(-0.85, 0, 0.08, 0.2);
  c.fillRect(0.77, 0, 0.08, 0.2);
  c.fillStyle = '#8e8c84';
  c.beginPath();
  c.moveTo(-0.9, 0.62);
  c.lineTo(0.9, 0.62);
  c.lineTo(0.8, 0.14);
  c.lineTo(-0.8, 0.14);
  c.fill();
  c.fillStyle = '#a8a69c';
  c.fillRect(-0.92, 0.58, 1.84, 0.06);
  c.fillStyle = '#6a7a80';
  for (let k = 0; k < 6; k++) c.fillRect(-0.8 + k * 0.32, 0.18, 0.02, 0.4);
  c.fillStyle = '#9cb4c0';
  c.fillRect(-0.86, 0.58, 1.72, 0.025);
  c.globalCompositeOperation = 'source-atop';
  c.fillStyle = 'rgba(120, 70, 40, 0.35)';
  const r = new RNG(9);
  for (let k = 0; k < 12; k++) circle(c, r.range(-0.8, 0.8), r.range(0.15, 0.3), r.range(0.03, 0.07));
  c.globalCompositeOperation = 'source-over';
}

/** Darken (or, over 1, lighten) a hex colour. */
function shade(hex: string, k: number): string {
  const n = parseInt(hex.slice(1), 16);
  const f = (v: number) => Math.max(0, Math.min(255, Math.round(v * k)));
  return `rgb(${f(n >> 16)}, ${f((n >> 8) & 255)}, ${f(n & 255)})`;
}
function withAlpha(c: string, a: number): string {
  if (c.startsWith('#')) {
    const n = parseInt(c.slice(1), 16);
    return `rgba(${n >> 16}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
  }
  return c.replace('rgb(', 'rgba(').replace(')', `, ${a})`);
}

/** The pixel-art finish: hard edges, a dark outline, a warm rim of light along the top edges. */
function finish(c: Ctx): void {
  const img = c.getImageData(0, 0, CW, CH);
  const d = img.data;
  const solid = new Uint8Array(CW * CH);
  for (let i = 0; i < CW * CH; i++) solid[i] = d[i * 4 + 3] > 110 ? 1 : 0;
  for (let y = 0; y < CH; y++)
    for (let x = 0; x < CW; x++) {
      const i = y * CW + x;
      if (!solid[i]) {
        d[i * 4 + 3] = 0;
        continue;
      }
      d[i * 4 + 3] = 255;
      const up = y > 0 && solid[i - CW];
      const dn = y < CH - 1 && solid[i + CW];
      const lf = x > 0 && solid[i - 1];
      const rt = x < CW - 1 && solid[i + 1];
      let k = 1;
      if (!up) k = 1.28;
      else if (!dn || !lf || !rt) k = 0.5;
      if (k !== 1) for (let ch = 0; ch < 3; ch++) d[i * 4 + ch] = Math.min(255, d[i * 4 + ch] * k + (k > 1 ? 8 : 0));
    }
  c.putImageData(img, 0, 0);
}

/** The atlas: a row per breed (and one for the trough), a column per frame. */
export function paintAnimals(): HTMLCanvasElement {
  const atlas = document.createElement('canvas');
  atlas.width = CW * COLS;
  atlas.height = CH * ROWS;
  const a = atlas.getContext('2d')!;
  const cell = document.createElement('canvas');
  cell.width = CW;
  cell.height = CH;
  const c = cell.getContext('2d', { willReadFrequently: true })!;
  BREEDS.forEach((breed, row) => {
    for (let col = 0; col < COLS; col++) {
      if (breed === 'trough' && col > 0) break;
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.clearRect(0, 0, CW, CH);
      c.setTransform(PX, 0, 0, -PX, CW / 2, CH - FOOT);
      c.lineCap = 'round';
      if (breed === 'trough') paintTrough(c);
      else paintFrame(c, breed, col, 1000 + row * 37);
      c.setTransform(1, 0, 0, 1, 0, 0);
      finish(c);
      a.drawImage(cell, col * CW, row * CH);
    }
  });
  return atlas;
}
