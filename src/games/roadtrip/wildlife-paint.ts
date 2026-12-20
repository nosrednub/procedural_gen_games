// The wild creatures' sprites, in one atlas: the birds are pixel-art templates
// (wildlife-pix.ts: perched, walking, a strip of wingbeats, and from below for a
// soaring hawk), the animals of the verges and fields are painted procedurally
// (deer, fox, rabbit, marmot, roadrunner, bats, butterflies), and a far
// murmuration's birds are hand-plotted specks. Each kind is drawn at about the
// size it shows on screen, so a texel is a screen pixel at the distance it's
// usually seen from: crisp little marks rather than smeared ones.
//
// Painting is in metres: the canvas transform puts the origin on the ground (or
// at the middle of the cell for things in the air), y up, `px` texels a metre.
// After drawing, each frame is snapped to hard pixels, rim-lit on its top edges
// and given a darker edge underneath, like the hand-made pixel art around it.
import { RNG } from '../../engine/rng';
import { Pix, Palette, plot, size, SMALL_PERCH, SMALL_FLY, SWALLOW_FLY, SPARROW, SWALLOW, STARLING, DOVE, CROW_GROUND, CROW_FLY, CROW, HERON_STAND, HERON_FLY, HERON, EGRET, DUCK_SWIM, DUCK_FLY, MALLARD, HEN, GOOSE_FLY, GOOSE, GULL_FLY, GULL, HAWK_PLAN, HAWK_FLY, HAWK, HAWK_PERCH, OWL_FLY, OWL } from './wildlife-pix';

type C = CanvasRenderingContext2D;
const TAU = Math.PI * 2;

/** Where a frame is in the atlas (uv, 0..1, bottom-left origin) and its size in the world. */
export interface Cell {
  u0: number;
  v0: number;
  uw: number;
  vh: number;
  /** Card size (metres). */
  w: number;
  h: number;
  /** Metres from the card's bottom edge to its anchor (feet on the ground or wire); h/2 when centred. */
  foot: number;
  /** Texels a metre (for keeping far birds readable). */
  px: number;
}

// ---- Drawing helpers ------------------------------------------------------------------

let PXN = 20;
const lw = (w: number) => Math.max(w, 0.9 / PXN);
function ell(c: C, x: number, y: number, rx: number, ry: number, rot = 0): void {
  c.beginPath();
  c.ellipse(x, y, Math.max(rx, 0.5 / PXN), Math.max(ry, 0.5 / PXN), rot, 0, TAU);
  c.fill();
}
function poly(c: C, p: number[]): void {
  c.beginPath();
  c.moveTo(p[0], p[1]);
  for (let i = 2; i < p.length; i += 2) c.lineTo(p[i], p[i + 1]);
  c.closePath();
  c.fill();
}
function seg(c: C, p: number[], w: number): void {
  c.lineWidth = lw(w);
  c.lineCap = 'round';
  c.lineJoin = 'round';
  c.beginPath();
  c.moveTo(p[0], p[1]);
  for (let i = 2; i < p.length; i += 2) c.lineTo(p[i], p[i + 1]);
  c.stroke();
}
function shade(hex: string, k: number): string {
  const n = parseInt(hex.slice(1), 16);
  const f = (v: number) => Math.max(0, Math.min(255, Math.round(v * k)));
  return `rgb(${f((n >> 16) & 255)},${f((n >> 8) & 255)},${f(n & 255)})`;
}

// ---- Bats ------------------------------------------------------------------------------

/** A bat: a scrap of membrane flickering. */
function bat(c: C, a: number): void {
  const col = '#3a2e2c';
  for (const s of [-1, 1]) {
    const ty = Math.sin(a) * 0.16;
    c.fillStyle = s < 0 ? shade(col, 0.8) : col;
    // Wing: wrist out, scalloped trailing edge.
    poly(c, [0.0, 0.02, s * 0.1, ty * 0.6 + 0.03, s * 0.2, ty, s * 0.16, ty * 0.7 - 0.03, s * 0.11, ty * 0.5 - 0.01, s * 0.06, ty * 0.3 - 0.03, 0, -0.03]);
  }
  c.fillStyle = '#4a3a34';
  ell(c, 0, 0, 0.03, 0.045);
  poly(c, [-0.02, 0.03, -0.015, 0.07, 0, 0.04, 0.015, 0.07, 0.02, 0.03]);
}

// ---- Animals on the ground ---------------------------------------------------------------

interface Quad {
  len: number;
  top: number;
  belly: number;
  leg: number;
  neck: number;
  neckW: number;
  head: number;
  headH: number;
  ear: number;
  tail: number;
  coat: string;
  pale: string;
  dark: string;
  legs: string;
  rump?: string;
  tailTip?: string;
  /** Bushy tail held out behind (fox). */
  brush?: boolean;
  antlers?: boolean;
}
const QUADS: Record<string, Quad> = {
  doe: { len: 1.1, top: 1.0, belly: 0.6, leg: 0.045, neck: 0.36, neckW: 0.2, head: 0.24, headH: 0.13, ear: 0.15, tail: 0.1, coat: '#9a6a40', pale: '#d8c0a0', dark: '#5a3c26', legs: '#7a5232', rump: '#f0e8dc' },
  stag: { len: 1.2, top: 1.08, belly: 0.64, leg: 0.05, neck: 0.38, neckW: 0.24, head: 0.26, headH: 0.14, ear: 0.13, tail: 0.1, coat: '#8a5a36', pale: '#d0b490', dark: '#4a3020', legs: '#6a4428', rump: '#efe6d8', antlers: true },
  fox: { len: 0.62, top: 0.42, belly: 0.22, leg: 0.035, neck: 0.16, neckW: 0.11, head: 0.17, headH: 0.08, ear: 0.07, tail: 0.42, coat: '#c8642a', pale: '#f0e6d8', dark: '#3a2620', legs: '#2e2420', tailTip: '#f4efe6', brush: true },
};

interface QPose {
  /** Leg angles (radians, + forward): near front, far front, near hind, far hind; knees. */
  swing: number[];
  flex: number[];
  lift: number;
  pitch: number;
  /** -1 grazing, 0 level, 1 alert. */
  head: number;
  /** Tail raised 0..1 (a deer's white flag). */
  flag: number;
}
const qstand = (head = 0.4): QPose => ({ swing: [0.03, -0.03, -0.03, 0.04], flex: [0, 0, 0, 0], lift: 0, pitch: 0, head, flag: 0 });

function quad(c: C, q: Quad, p: QPose): void {
  const B = q.belly + p.lift;
  const T = q.top + p.lift;
  const midY = (T + B) / 2;
  const hipX = -q.len * 0.36;
  const shX = q.len * 0.34;
  const legLen = (hy: number) => hy;
  const leg = (i: number, far: boolean) => {
    const front = i < 2;
    const hx = front ? shX : hipX;
    const hy = B + (T - B) * 0.25 + (front ? 1 : -1) * p.pitch * q.len * 0.36;
    const L = legLen(hy);
    const sw = p.swing[i];
    const kx = hx + Math.sin(sw) * L * 0.5;
    const ky = hy - Math.cos(sw) * L * 0.5;
    const bend = p.flex[i] * (front ? -1 : 1);
    const fx = kx + Math.sin(sw + bend) * L * 0.52;
    const fy = Math.max(0, ky - Math.cos(sw + bend) * L * 0.52);
    c.strokeStyle = far ? shade(q.legs, 0.7) : q.legs;
    seg(c, [hx, hy + 0.05, kx, ky, fx, fy], q.leg * (front ? 1 : 1.25));
    c.fillStyle = q.dark;
    ell(c, fx + 0.01, fy + 0.015, q.leg * 0.7, q.leg * 0.55);
  };
  leg(1, true);
  leg(3, true);
  // Tail.
  if (q.brush) {
    c.fillStyle = q.coat;
    const tx = hipX - q.len * 0.12 - q.tail;
    const ty = midY - 0.06 + p.flag * 0.1;
    poly(c, [hipX, midY + 0.04, tx + q.tail * 0.4, ty + 0.06, tx, ty, tx + q.tail * 0.3, ty - 0.06, hipX, midY - 0.05]);
    c.fillStyle = q.tailTip ?? q.pale;
    ell(c, tx + 0.03, ty, 0.05, 0.035);
  } else {
    c.fillStyle = p.flag > 0.5 ? q.rump ?? q.pale : q.dark;
    const up = p.flag;
    poly(c, [hipX - q.len * 0.1, T - 0.04, hipX - q.len * 0.16 - 0.03 * up, T - 0.04 + 0.1 * up - 0.1 * (1 - up), hipX - q.len * 0.08, T - 0.1]);
  }
  // Body.
  c.fillStyle = q.coat;
  ell(c, 0, midY, q.len * 0.5, (T - B) * 0.5, p.pitch);
  c.fillStyle = q.pale;
  ell(c, q.len * 0.02, B + (T - B) * 0.18, q.len * 0.36, (T - B) * 0.2, p.pitch);
  if (q.rump) {
    c.fillStyle = q.rump;
    ell(c, -q.len * 0.44, midY + 0.02, q.len * 0.07, (T - B) * 0.32, p.pitch);
  }
  // Neck and head.
  const na = 0.35 + p.head * 0.75; // radians up from horizontal
  const nx = shX + 0.02;
  const ny = T - (T - B) * 0.25 + p.pitch * q.len * 0.3;
  const hx = nx + Math.cos(na) * q.neck;
  const hy = p.head < 0 ? q.headH * 0.6 : ny + Math.sin(na) * q.neck;
  c.strokeStyle = q.coat;
  seg(c, [nx - 0.03, ny - 0.04, hx, hy], q.neckW);
  c.fillStyle = q.coat;
  const ha = p.head < 0 ? -1.2 : -0.35 - p.head * 0.15;
  ell(c, hx + Math.cos(ha) * q.head * 0.4, hy + Math.sin(ha) * q.head * 0.4, q.head * 0.5, q.headH * 0.5, ha);
  c.fillStyle = q.dark;
  ell(c, hx + Math.cos(ha) * q.head * 0.85, hy + Math.sin(ha) * q.head * 0.85, q.headH * 0.22, q.headH * 0.22);
  // Ears (and antlers).
  c.fillStyle = q.coat;
  const ex = hx - 0.02;
  const ey = hy + q.headH * 0.3;
  const ea = 1.9 - p.head * 0.35;
  poly(c, [ex, ey, ex + Math.cos(ea) * q.ear - 0.02, ey + Math.sin(ea) * q.ear, ex + 0.04, ey]);
  if (q.brush) {
    c.fillStyle = q.dark;
    poly(c, [ex + Math.cos(ea) * q.ear * 0.6, ey + Math.sin(ea) * q.ear * 0.6, ex + Math.cos(ea) * q.ear - 0.02, ey + Math.sin(ea) * q.ear, ex + 0.03, ey + q.ear * 0.5]);
    c.fillStyle = q.pale;
    ell(c, hx + 0.02, hy - q.headH * 0.3, q.head * 0.25, q.headH * 0.25, ha);
  }
  if (q.antlers) {
    c.strokeStyle = '#d8c8a8';
    const ax = hx + 0.01;
    const ay = hy + q.headH * 0.45;
    seg(c, [ax, ay, ax - 0.1, ay + 0.2, ax - 0.06, ay + 0.38], 0.03);
    seg(c, [ax - 0.08, ay + 0.16, ax + 0.06, ay + 0.28], 0.025);
    seg(c, [ax - 0.06, ay + 0.3, ax + 0.03, ay + 0.42], 0.022);
  }
  leg(0, false);
  leg(2, false);
}

/** Deer and fox gaits: a walk (k 0..1), a bound (pronk: all four tucked, then stretched). */
function qwalk(k: number, head = 0.4): QPose {
  const p = qstand(head);
  const off = [0.25, 0.75, 0, 0.5];
  for (let i = 0; i < 4; i++) {
    const ph = (k + off[i]) % 1;
    p.swing[i] = Math.sin(ph * TAU) * 0.38;
    p.flex[i] = Math.max(0, Math.cos(ph * TAU)) * 0.7;
  }
  return p;
}
function qbound(k: number): QPose {
  const p = qstand(0.6);
  p.flag = 1;
  const ph = k * TAU;
  const stretch = Math.cos(ph);
  p.swing = [0.7 * stretch + 0.1, 0.6 * stretch + 0.15, -0.7 * stretch - 0.1, -0.6 * stretch - 0.05];
  p.flex = [Math.max(0, -stretch) * 1.4, Math.max(0, -stretch) * 1.3, Math.max(0, -stretch) * 1.2, Math.max(0, -stretch) * 1.1];
  p.lift = Math.max(0, Math.sin(ph)) * 0.32 + 0.04;
  p.pitch = Math.sin(ph) * -0.18;
  return p;
}

function rabbit(c: C, pose: 'sit' | 'alert' | 'nibble' | 'hop1' | 'hop2' | 'hop3'): void {
  const fur = '#8a7258';
  const pale = '#c8b498';
  if (pose === 'hop1' || pose === 'hop2' || pose === 'hop3') {
    const lift = pose === 'hop2' ? 0.1 : pose === 'hop1' ? 0.04 : 0.02;
    const st = pose === 'hop2' ? 1.25 : pose === 'hop1' ? 1.0 : 0.85;
    c.strokeStyle = shade(fur, 0.8);
    seg(c, [-0.08, 0.08 + lift, -0.16 * st, 0.01 + lift * 0.3], 0.04);
    c.fillStyle = fur;
    ell(c, 0, 0.11 + lift, 0.15 * st, 0.08 + (1.25 - st) * 0.06, 0.1);
    c.fillStyle = '#f2eee6';
    ell(c, -0.15 * st, 0.14 + lift, 0.035, 0.035);
    c.fillStyle = fur;
    ell(c, 0.14 * st, 0.17 + lift, 0.055, 0.045);
    ell(c, 0.1 * st, 0.24 + lift, 0.02, 0.07, 0.9);
    c.strokeStyle = fur;
    seg(c, [0.1, 0.08 + lift, 0.16 * st, lift * 0.5], 0.03);
    c.fillStyle = '#2a2220';
    ell(c, 0.16 * st, 0.18 + lift, 0.01, 0.01);
    return;
  }
  const up = pose === 'alert' ? 0.06 : 0;
  c.fillStyle = fur;
  ell(c, -0.03, 0.1 + up * 0.5, 0.13, 0.1 + up * 0.5);
  c.fillStyle = pale;
  ell(c, 0.03, 0.06, 0.07, 0.05);
  c.fillStyle = '#f2eee6';
  ell(c, -0.15, 0.09, 0.035, 0.035);
  const hx = pose === 'nibble' ? 0.12 : 0.09;
  const hy = pose === 'nibble' ? 0.07 : 0.2 + up;
  c.fillStyle = fur;
  ell(c, hx, hy, 0.055, 0.048);
  // Ears: up when alert, laid back when nibbling.
  const ea = pose === 'alert' ? 1.65 : pose === 'nibble' ? 2.7 : 2.1;
  ell(c, hx - 0.01 + Math.cos(ea) * 0.06, hy + Math.sin(ea) * 0.06, 0.018, 0.065, ea - Math.PI / 2);
  c.fillStyle = shade(fur, 0.75);
  ell(c, hx - 0.03 + Math.cos(ea) * 0.055, hy + Math.sin(ea) * 0.05, 0.016, 0.06, ea - Math.PI / 2);
  c.fillStyle = '#2a2220';
  ell(c, hx + 0.02, hy + 0.01, 0.01, 0.01);
}

function marmot(c: C, pose: 'sit' | 'four' | 'run1' | 'run2'): void {
  const fur = '#8a6a40';
  const pale = '#c8a878';
  if (pose === 'sit') {
    c.fillStyle = fur;
    ell(c, 0, 0.2, 0.11, 0.2);
    c.fillStyle = pale;
    ell(c, 0.04, 0.2, 0.06, 0.14);
    c.fillStyle = fur;
    ell(c, 0.03, 0.42, 0.07, 0.065);
    c.fillStyle = '#3a2a1a';
    ell(c, 0.09, 0.41, 0.022, 0.02);
    c.strokeStyle = fur;
    seg(c, [0.06, 0.3, 0.1, 0.26], 0.03);
    c.fillStyle = shade(fur, 0.7);
    poly(c, [-0.1, 0.06, -0.2, 0.02, -0.2, 0.06, -0.1, 0.1]);
    return;
  }
  const lift = pose === 'run1' ? 0.03 : 0;
  const st = pose === 'run2' ? 1.12 : 1;
  c.fillStyle = shade(fur, 0.7);
  poly(c, [-0.18 * st, 0.12 + lift, -0.3 * st, 0.1 + lift, -0.3 * st, 0.14 + lift, -0.18 * st, 0.16 + lift]);
  c.strokeStyle = shade(fur, 0.8);
  const sw = pose === 'run1' ? 0.06 : pose === 'run2' ? -0.06 : 0;
  seg(c, [0.12, 0.06 + lift, 0.13 + sw, 0], 0.035);
  seg(c, [-0.12, 0.06 + lift, -0.13 - sw, 0], 0.04);
  c.fillStyle = fur;
  ell(c, 0, 0.12 + lift, 0.2 * st, 0.1);
  c.fillStyle = pale;
  ell(c, 0.02, 0.07 + lift, 0.14, 0.04);
  c.fillStyle = fur;
  ell(c, 0.2 * st, 0.15 + lift, 0.07, 0.06);
  c.fillStyle = '#3a2a1a';
  ell(c, 0.26 * st, 0.14 + lift, 0.02, 0.02);
}

function roadrunner(c: C, pose: 'stand' | 'run1' | 'run2' | 'run3' | 'run4'): void {
  const body = '#7a6248';
  const streak = '#e8dcc4';
  const run = pose !== 'stand';
  const k = run ? +pose.slice(3) - 1 : 0;
  const tilt = run ? 0.0 : 0.25;
  const cy = 0.22;
  // Legs.
  c.strokeStyle = '#5a6a7a';
  if (run) {
    const a = (k / 4) * TAU;
    seg(c, [0.0, cy - 0.04, Math.sin(a) * 0.12, Math.max(0, -Math.cos(a) * 0.06)], 0.025);
    seg(c, [0.0, cy - 0.04, -Math.sin(a) * 0.12, Math.max(0, Math.cos(a) * 0.06)], 0.025);
  } else {
    seg(c, [0.02, cy - 0.04, 0.04, 0], 0.02);
    seg(c, [-0.04, cy - 0.04, -0.05, 0], 0.02);
  }
  // Tail: long, cocked up when it stops, held out when running.
  c.fillStyle = shade(body, 0.75);
  const ta = run ? 0.15 : 0.9;
  poly(c, [-0.08, cy + 0.04, -0.08 - Math.cos(ta) * 0.3, cy + Math.sin(ta) * 0.3 + 0.02, -0.08 - Math.cos(ta) * 0.3, cy + Math.sin(ta) * 0.3 - 0.04, -0.06, cy - 0.03]);
  c.fillStyle = body;
  ell(c, 0, cy, 0.13, 0.065, tilt);
  c.fillStyle = streak;
  ell(c, 0.03, cy - 0.03, 0.08, 0.03, tilt);
  // Neck and head with the crest; the long bill.
  const hx = run ? 0.17 : 0.13;
  const hy = run ? cy + 0.07 : cy + 0.14;
  c.strokeStyle = body;
  seg(c, [0.08, cy + 0.03, hx, hy], 0.05);
  c.fillStyle = body;
  ell(c, hx, hy, 0.04, 0.035);
  poly(c, [hx - 0.02, hy + 0.03, hx - 0.06, hy + 0.08, hx + 0.01, hy + 0.035]);
  c.fillStyle = '#2a2420';
  poly(c, [hx + 0.03, hy + 0.01, hx + 0.12, hy - 0.01, hx + 0.03, hy - 0.015]);
  c.fillStyle = '#d0e0f0';
  ell(c, hx + 0.005, hy + 0.005, 0.012, 0.01);
}

function butterfly(c: C, k: number, col: string, edge: string): void {
  // Seen from the side and a little above: the wings clap up and open flat.
  const open = [1, 0.55, 0.1][k];
  for (const s of [-1, 1]) {
    c.fillStyle = s < 0 ? shade(col, 0.75) : col;
    const a = Math.PI / 2 - open * 1.3;
    const fx = Math.cos(a) * 0.08 * s;
    const fy = Math.sin(a) * 0.08;
    poly(c, [0, 0, fx * 0.4 + 0.02 * s, fy + 0.01, fx + 0.01 * s, fy * 0.8, fx * 0.9, fy * 0.3, fx * 0.5, -0.02, 0, -0.02]);
    c.fillStyle = edge;
    ell(c, fx * 0.85, fy * 0.75, 0.012, 0.012);
  }
  c.fillStyle = '#2a2420';
  ell(c, 0, -0.005, 0.01, 0.03);
}

/** Specks: a far flock's birds, plotted by hand, wings up, half, level, down. */
const SPECKS = [
  ['x...x', '.x.x.', '..x..'],
  ['.....', 'xx.xx', '..x..'],
  ['.....', 'xxxxx', '.....'],
  ['..x..', '.x.x.', 'x...x'],
];

// ---- The atlas -----------------------------------------------------------------------------

/** One frame: its size in texels, the anchor (texels up from the bottom), and how to draw it. */
interface Frame {
  w: number;
  h: number;
  foot: number;
  draw(c: C): void;
}
interface Row {
  name: string;
  /** Texels a metre. */
  px: number;
  frames: Frame[];
  /** Light the top edges, darken the lower ones (0 none .. 1 full). */
  shade: number;
}

/** A procedurally painted frame (metres, y up, origin on the ground or in the middle). */
const painted = (cw: number, ch: number, px: number, foot: number, f: (c: C) => void): Frame => ({
  w: cw,
  h: ch,
  foot: foot >= 0 ? foot : ch / 2,
  draw(c) {
    PXN = px;
    c.setTransform(px, 0, 0, -px, cw / 2, foot >= 0 ? ch - foot : ch / 2);
    f(c);
    c.setTransform(1, 0, 0, 1, 0, 0);
  },
});
/** A pixel template; perched ones stand on their bottom row (feet a texel into the wire). */
const tpl = (pix: Pix, pal: Palette, perched: boolean): Frame => {
  const [w, h] = size(pix);
  return { w, h, foot: perched ? 1 : h / 2, draw: (c) => plot(c, pix, pal, 0, 0) };
};

/** Frame columns for the kinds of birds that both perch and fly. */
export const PF = { sit: 0, fluff: 1, look: 2, preen: 3, fly: 4, glide: 8 } as const;
/** Ground birds (crow, heron, egret): stand, peck/hunch, walk, walk; then flight. */
export const GF = { stand: 0, peck: 1, walk: 2, fly: 4, glide: 8 } as const;
/** Ducks: swim, swim (bob), dabble; then flight. */
export const DF = { swim: 0, bob: 1, dabble: 2, fly: 3, glide: 7 } as const;
/** Deer and fox: stand (head up), graze, alert, walk x4, bound x4. */
export const QF = { stand: 0, graze: 1, alert: 2, walk: 3, bound: 7 } as const;
/** Rabbit: sit, alert, nibble, hop x3. Marmot: sit, four, run x2. Roadrunner: stand, run x4. */
export const RF = { sit: 0, alert: 1, nibble: 2, hop: 3 } as const;
/** Wing angles for a bat's beat: up, half up, down, half down. */
export const FLAP = [1.05, 0.35, -0.8, -0.2];

const ROWS: Row[] = [];
const fly4 = (L: Pix[], pal: Palette) => L.map((p) => tpl(p, pal, false));
for (const [name, pal] of [['sparrow', SPARROW], ['swallow', SWALLOW], ['starling', STARLING], ['dove', DOVE]] as const)
  ROWS.push({ name, px: 18, shade: 0.6, frames: [...SMALL_PERCH.map((p) => tpl(p, pal, true)), ...fly4(name === 'swallow' ? SWALLOW_FLY : SMALL_FLY, pal)] });
ROWS.push({ name: 'crow', px: 24, shade: 0.5, frames: [...CROW_GROUND.map((p) => tpl(p, CROW, true)), ...fly4(CROW_FLY, CROW)] });
for (const [name, pal] of [['heron', HERON], ['egret', EGRET]] as const) ROWS.push({ name, px: 11, shade: 0.7, frames: [...HERON_STAND.map((p) => tpl(p, pal, true)), ...fly4(HERON_FLY, pal)] });
for (const [name, pal] of [['mallard', MALLARD], ['hen', HEN]] as const) ROWS.push({ name, px: 22, shade: 0.6, frames: [...DUCK_SWIM.map((p) => tpl(p, pal, true)), ...fly4(DUCK_FLY, pal)] });
ROWS.push({ name: 'goose', px: 15, shade: 0.6, frames: fly4(GOOSE_FLY, GOOSE) });
ROWS.push({ name: 'gull', px: 22, shade: 0.5, frames: fly4(GULL_FLY, GULL) });
ROWS.push({ name: 'hawk', px: 13, shade: 0.5, frames: [...fly4(HAWK_PLAN, HAWK), ...fly4(HAWK_FLY, HAWK)] });
// Sitting on a fence post (its own row: finer texels than the bird far up in the sky).
ROWS.push({ name: 'hawk-perch', px: 24, shade: 0.5, frames: HAWK_PERCH.map((p) => tpl(p, HAWK, true)) });
ROWS.push({ name: 'owl', px: 18, shade: 0.5, frames: fly4(OWL_FLY, OWL) });
ROWS.push({ name: 'bat', px: 20, shade: 0, frames: FLAP.map((a) => painted(12, 9, 20, -1, (c) => bat(c, a))) });
for (const name of ['doe', 'stag', 'fox'] as const) {
  const q = QUADS[name];
  const fox = name === 'fox';
  const px = fox ? 18 : 15;
  const cw = fox ? 26 : 28;
  const ch = fox ? 16 : name === 'stag' ? 32 : 26;
  const P = (f: (c: C) => void) => painted(cw, ch, px, 1, f);
  ROWS.push({
    name,
    px,
    shade: 1,
    frames: [
      P((c) => quad(c, q, qstand(0.4))),
      P((c) => quad(c, q, qstand(-1))),
      P((c) => quad(c, q, { ...qstand(1), flag: fox ? 0 : 0.6 })),
      ...[0, 0.25, 0.5, 0.75].map((k) => P((c) => quad(c, q, qwalk(k, fox ? 0.1 : 0.35)))),
      ...[0, 0.25, 0.5, 0.75].map((k) => P((c) => quad(c, q, fox ? { ...qwalk(k * 2, 0.1), lift: 0.03 } : qbound(k)))),
    ],
  });
}
ROWS.push({ name: 'rabbit', px: 26, shade: 0.6, frames: (['sit', 'alert', 'nibble', 'hop1', 'hop2', 'hop3'] as const).map((p) => painted(14, 12, 26, 1, (c) => rabbit(c, p))) });
ROWS.push({ name: 'marmot', px: 22, shade: 0.6, frames: (['sit', 'four', 'run1', 'run2'] as const).map((p) => painted(16, 14, 22, 1, (c) => marmot(c, p))) });
ROWS.push({ name: 'roadrunner', px: 26, shade: 0.6, frames: (['stand', 'run1', 'run2', 'run3', 'run4'] as const).map((p) => painted(20, 14, 26, 1, (c) => roadrunner(c, p))) });
const WINGS: [string, string, string][] = [
  ['white', '#f4f0e6', '#3a3430'],
  ['monarch', '#e0802a', '#1e1a18'],
  ['brimstone', '#ecd850', '#b8a030'],
  ['blue', '#7aa0e0', '#2a3a6a'],
];
for (const [n, col, edge] of WINGS) ROWS.push({ name: 'bfly-' + n, px: 40, shade: 0, frames: [0, 1, 2].map((k) => painted(9, 8, 40, -1, (c) => butterfly(c, k, col, edge))) });
ROWS.push({ name: 'speck', px: 6, shade: 0, frames: SPECKS.map((p) => tpl(p, { x: '#26222a' }, false)) });

export const BUTTERFLIES = WINGS.map((w) => 'bfly-' + w[0]);

/** Snap to hard pixels; light the top edges, darken the lower ones; a little grain. */
function finish(c: C, w: number, h: number, shadeIt: number, rng: RNG): void {
  const img = c.getImageData(0, 0, w, h);
  const d = img.data;
  const solid = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) solid[i] = d[i * 4 + 3] >= 110 ? 1 : 0;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (!solid[i]) {
        d[i * 4 + 3] = 0;
        continue;
      }
      d[i * 4 + 3] = 255;
      let k = 1 + (rng.next() - 0.5) * 0.08;
      if (shadeIt > 0) {
        const up = y > 0 && solid[i - w];
        const dn = y < h - 1 && solid[i + w];
        if (!up) k *= 1 + 0.22 * shadeIt;
        else if (!dn) k *= 1 - 0.38 * shadeIt;
      }
      for (let ch = 0; ch < 3; ch++) d[i * 4 + ch] = Math.min(255, d[i * 4 + ch] * k);
    }
  c.putImageData(img, 0, 0);
}

/** Paints every kind; returns the canvas and where each frame is. */
export function paintWildlife(): { canvas: HTMLCanvasElement; cells: Record<string, Cell[]> } {
  const W = 512;
  // Shelf-pack the frames, a row (species) at a time.
  let x = 0;
  let y = 0;
  let shelf = 0;
  const at: { r: Row; f: Frame; x: number; y: number }[] = [];
  for (const r of ROWS) {
    const rw = r.frames.reduce((a, f) => a + f.w + 1, 0);
    if (x + rw > W) {
      x = 0;
      y += shelf + 1;
      shelf = 0;
    }
    for (const f of r.frames) {
      at.push({ r, f, x, y });
      x += f.w + 1;
      shelf = Math.max(shelf, f.h);
    }
  }
  const H = 1 << Math.ceil(Math.log2(y + shelf + 1));
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const a = canvas.getContext('2d')!;
  const cell = document.createElement('canvas');
  const c = cell.getContext('2d', { willReadFrequently: true })!;
  const cells: Record<string, Cell[]> = {};
  const rng = new RNG(0x5eed);
  for (const { r, f, x: fx, y: fy } of at) {
    cell.width = f.w;
    cell.height = f.h;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, f.w, f.h);
    c.lineCap = 'round';
    f.draw(c);
    finish(c, f.w, f.h, r.shade, rng);
    a.drawImage(cell, fx, fy);
    (cells[r.name] ??= []).push({ u0: fx / W, v0: 1 - (fy + f.h) / H, uw: f.w / W, vh: f.h / H, w: f.w / r.px, h: f.h / r.px, foot: f.foot / r.px, px: r.px });
  }
  return { canvas, cells };
}
