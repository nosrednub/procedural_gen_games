// Painted buildings and things in the fields, in a three-quarter view (the front
// face square on, the right side receding), lit from the upper left like the
// plants. Every wall has its own texture: clapboard, barn planks, fieldstone,
// brick, adobe, logs, concrete; roofs are shingle, slate, tile, tin or thatch,
// and their pixels are marked as facing up so snow can settle on them.
//
// A second canvas (the glow mask) holds the windows' night light: red is how
// bright, green a per-window number, so each instance lights its own windows.
import { RNG } from '../../engine/rng';
import { SNOWY } from './flora-paint';

export const PCELL = 128;
export const PCOLS = 8;
export const PROWS = 4;

type RGB = [number, number, number];
const hx = (h: string): RGB => {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const mul = (c: RGB, k: number): RGB => [Math.min(255, c[0] * k), Math.min(255, c[1] * k), Math.min(255, c[2] * k)];
const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const hash = (x: number, y: number, k = 0) => {
  let h = (x * 374761393 + y * 668265263 + k * 2246822519) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => v / 16 - 0.47);

/** A face's texture: colour at pixel (x, y) with face coordinates (u across, v up). */
type Tex = (x: number, y: number, u: number, v: number) => RGB;
type Pt = [number, number];

/** The names of the sprites, in atlas order. */
export const POI = [
  'farmhouse', 'barn', 'silo', 'mill', 'sails', 'tower', 'blades', 'watertower',
  'church', 'lighthouse', 'cottage', 'pagoda', 'teahouse', 'adobe', 'elevator', 'bale',
  'stack', 'scarecrow', 'tractorA', 'tractorB', 'windpump', 'wheel', 'cabin', 'chalet',
  'villa', 'dust', 'shed', 'chapel', 'boathouse',
] as const;
export type PoiName = (typeof POI)[number];
export const POI_INDEX = Object.fromEntries(POI.map((n, i) => [n, i])) as Record<PoiName, number>;
/** How many metres the whole cell spans, per sprite. */
export const POI_SIZE: Record<PoiName, number> = {
  farmhouse: 17, barn: 21, silo: 24, mill: 20, sails: 22, tower: 92, blades: 82, watertower: 30,
  church: 28, lighthouse: 28, cottage: 14, pagoda: 24, teahouse: 15, adobe: 14, elevator: 38, bale: 2.6,
  stack: 3.4, scarecrow: 3, tractorA: 5.2, tractorB: 5.2, windpump: 14, wheel: 4.6, cabin: 12, chalet: 17,
  villa: 19, dust: 4, shed: 9, chapel: 18, boathouse: 11,
};

class Px {
  constructor(private img: ImageData, private mask: ImageData, private ox: number, private oy: number) {}
  set(x: number, y: number, c: RGB, snowy = false): void {
    x = Math.round(x);
    y = Math.round(y);
    if (x < 1 || y < 1 || x >= PCELL - 1 || y >= PCELL) return;
    const o = ((this.oy + y) * this.img.width + this.ox + x) * 4;
    const d = this.img.data;
    d[o] = c[0];
    d[o + 1] = c[1];
    d[o + 2] = c[2];
    d[o + 3] = snowy ? SNOWY : 255;
  }
  /** Night light at a pixel: brightness, and which window it belongs to (0..1). */
  glow(x: number, y: number, v: number, id: number): void {
    x = Math.round(x);
    y = Math.round(y);
    if (x < 0 || y < 0 || x >= PCELL || y >= PCELL) return;
    const o = ((this.oy + y) * this.mask.width + this.ox + x) * 4;
    const d = this.mask.data;
    d[o] = Math.max(d[o], v * 255);
    d[o + 1] = id * 255;
    d[o + 2] = 0;
    d[o + 3] = 255;
  }
  /** Fill a convex polygon. */
  poly(pts: Pt[], tex: Tex, snowy = false, uv?: (x: number, y: number) => [number, number]): void {
    let y0 = 1e9, y1 = -1e9;
    for (const [, y] of pts) (y0 = Math.min(y0, y)), (y1 = Math.max(y1, y));
    for (let y = Math.floor(y0); y <= Math.ceil(y1); y++) {
      let xa = 1e9, xb = -1e9;
      const yc = y + 0.5;
      for (let i = 0; i < pts.length; i++) {
        const [ax, ay] = pts[i];
        const [bx, by] = pts[(i + 1) % pts.length];
        if ((ay <= yc && by > yc) || (by <= yc && ay > yc)) {
          const x = ax + ((yc - ay) / (by - ay)) * (bx - ax);
          xa = Math.min(xa, x);
          xb = Math.max(xb, x);
        }
      }
      if (xa > xb) continue;
      for (let x = Math.round(xa); x < Math.round(xb); x++) {
        const [u, v] = uv ? uv(x, y) : [x, -y];
        this.set(x, y, tex(x, y, u, v), snowy);
      }
    }
  }
  rect(x: number, y: number, w: number, h: number, tex: Tex | RGB, snowy = false): void {
    for (let j = Math.round(y); j < Math.round(y + h); j++)
      for (let i = Math.round(x); i < Math.round(x + w); i++) this.set(i, j, Array.isArray(tex) ? (tex as RGB) : (tex as Tex)(i, j, i - x, y + h - j), snowy);
  }
  line(x0: number, y0: number, x1: number, y1: number, c: RGB | ((t: number) => RGB), w = 1, snowy = false): void {
    const n = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) * 1.5));
    for (let k = 0; k <= n; k++) {
      const t = k / n;
      const x = x0 + (x1 - x0) * t;
      const y = y0 + (y1 - y0) * t;
      const col = typeof c === 'function' ? c(t) : c;
      for (let a = 0; a < w; a++) for (let b = 0; b < w; b++) this.set(x + a - (w >> 1), y + b - (w >> 1), col, snowy);
    }
  }
  disc(cx: number, cy: number, r: number, tex: Tex, sy = 1, snowy = false): void {
    for (let y = Math.floor(cy - r * sy); y <= cy + r * sy; y++)
      for (let x = Math.floor(cx - r); x <= cx + r; x++) {
        const dx = (x + 0.5 - cx) / r;
        const dy = (y + 0.5 - cy) / (r * sy);
        if (dx * dx + dy * dy <= 1) this.set(x, y, tex(x, y, dx, dy), snowy && dy < -0.2);
      }
  }
}

// ---- Textures ------------------------------------------------------------------------------

/** Dithered shade of a colour: k is light (0.5 dark .. 1.2 bright). */
const lit = (c: RGB, k: number, x: number, y: number, grain = 0.06): RGB => mul(c, k + BAYER[(y & 3) * 4 + (x & 3)] * 0.05 + (hash(x, y, 3) - 0.5) * grain);
const clapboard = (c: RGB, k: number): Tex => (x, y, _u, v) => lit(c, k * ((Math.floor(v) % 3 === 0) ? 0.8 : (Math.floor(v) % 3 === 1 ? 1.06 : 1)), x, y);
const planks = (c: RGB, k: number): Tex => (x, y, u) => lit(c, k * (Math.floor(u) % 4 === 0 ? 0.72 : 1) * (0.94 + hash(Math.floor(u / 4), 1) * 0.12), x, y, 0.1);
const stone = (c: RGB, k: number, size = 4): Tex => (x, y, u, v) => {
  const row = Math.floor(v / size);
  const cu = Math.floor((u + row * 2.7) / (size * 1.6));
  const fu = (u + row * 2.7) / (size * 1.6) - cu;
  const fv = v / size - row;
  const t = 0.8 + hash(cu, row, 5) * 0.38;
  const mortar = fu < 0.14 || fv < 0.2 ? 0.66 : 1;
  return lit(mix(c, [c[0] * 0.9, c[1] * 0.95, c[2] * 1.05], hash(cu, row, 9)), k * t * mortar, x, y, 0.08);
};
const brick = (c: RGB, k: number): Tex => (x, y, u, v) => {
  const row = Math.floor(v / 2);
  const mortar = Math.floor(v) % 2 === 0 || Math.floor(u + (row % 2) * 2) % 4 === 0 ? 0.7 : 1;
  return lit(c, k * mortar * (0.9 + hash(Math.floor((u + (row % 2) * 2) / 4), row) * 0.2), x, y);
};
const stucco = (c: RGB, k: number): Tex => (x, y, u, v) => lit(c, k * (0.94 + hash(Math.floor(u / 3), Math.floor(v / 3), 2) * 0.1), x, y, 0.08);
const logs = (c: RGB, k: number): Tex => (x, y, _u, v) => {
  const f = (v % 3) / 3;
  return lit(c, k * (f < 0.34 ? 0.7 : f < 0.67 ? 1.08 : 0.95), x, y, 0.1);
};
const shingles = (c: RGB, k: number): Tex => (x, y, u, v) => {
  const row = Math.floor(v / 2);
  const edge = Math.floor(v) % 2 === 0 ? 0.78 : 1;
  const tab = Math.floor((u + (row % 2) * 1.5) / 3);
  return lit(c, k * edge * (0.9 + hash(tab, row, 4) * 0.2), x, y);
};
const tiles = (c: RGB, k: number): Tex => (x, y, u, v) => {
  // Barrel tiles: rows of half-rounds.
  const r = Math.floor(u) % 3;
  return lit(c, k * (r === 0 ? 0.74 : r === 1 ? 1.1 : 0.96) * (Math.floor(v) % 4 === 0 ? 0.85 : 1), x, y);
};
const tin = (c: RGB, k: number): Tex => (x, y, u) => lit(c, k * (Math.floor(u) % 2 === 0 ? 0.9 : 1.06), x, y, 0.05);
const flat = (c: RGB, k: number): Tex => (x, y) => lit(c, k, x, y);

// ---- Building parts ---------------------------------------------------------------------------

/** Oblique depth: a step back along the side moves right and up. */
const KX = 0.5;
const KY = 0.32;

interface Box {
  x: number; // left of front face
  yb: number; // ground line at the front
  W: number;
  D: number;
  H: number;
  front: (k: number) => Tex;
  side: (k: number) => Tex;
}

/** Walls of a box: the shaded side first, then the lit front. */
function walls(p: Px, b: Box): void {
  const { x, yb, W, D, H } = b;
  const sideTex = b.side(0.68);
  p.poly([[x + W, yb], [x + W + D * KX, yb - D * KY], [x + W + D * KX, yb - D * KY - H], [x + W, yb - H]], (px, py, u, v) => {
    // Darker toward the ground (bounce light lost in the grass).
    const t = sideTex(px, py, u, v);
    return mul(t, 0.85 + 0.15 * Math.min(1, v / 6));
  }, false, (px, py) => {
    const d = (px - (x + W)) / KX;
    return [d, yb - d * KY - py];
  });
  const frontTex = b.front(1);
  p.rect(x, yb - H, W, H, (px, py, u, v) => mul(frontTex(px, py, u, v), 0.88 + 0.12 * Math.min(1, v / 5)));
}

/** A gable roof with its ridge along the front; the right gable end shows on the side. */
function roofAlong(p: Px, b: Box, rise: number, tex: (k: number) => Tex, over = 2, gable?: (k: number) => Tex): void {
  const { x, yb, W, D, H } = b;
  const e = yb - H;
  const mx = (D / 2) * KX;
  const my = (D / 2) * KY;
  // Gable triangle on the side wall.
  const gt = (gable ?? b.side)(0.66);
  p.poly([[x + W, e], [x + W + D * KX, e - D * KY], [x + W + mx, e - my - rise]], gt, false, (px, py) => {
    const d = (px - (x + W)) / KX;
    return [d, e - d * KY - py];
  });
  // The front slope, lit; the back slope's edge peeks over the ridge.
  const rt = tex(1.05);
  const pts: Pt[] = [[x - over, e + 1], [x + W + over, e + 1], [x + W + mx + over, e - my - rise], [x + mx - over, e - my - rise]];
  p.poly(pts, (px, py, u, v) => mul(rt(px, py, u, v), 0.86 + 0.2 * (1 - v / (rise + my + 1))), true, (px, py) => [px - x - ((e + 1 - py) / (rise + my + 1)) * mx, e + 1 - py]);
  // Dark eave line and a lit ridge.
  p.line(x - over, e + 1, x + W + over, e + 1, mul(tex(0.5)(0, 0, 0, 0), 1));
  p.line(x + mx - over, e - my - rise, x + W + mx + over, e - my - rise, mul(tex(1.3)(0, 0, 0, 1), 1), 1, true);
}

/** A gable roof with its ridge running back from the front: a gable on the front, the slope on the side. */
function roofBack(p: Px, b: Box, rise: number, tex: (k: number) => Tex, over = 2, gambrel = false): void {
  const { x, yb, W, D, H } = b;
  const e = yb - H;
  const cx = x + W / 2;
  // Front gable (wall material), with an eave line.
  const ft = b.front(0.98);
  const apex: Pt = [cx, e - rise];
  const front: Pt[] = gambrel ? [[x, e], [x + W, e], [x + W - W * 0.12, e - rise * 0.62], apex, [x + W * 0.12, e - rise * 0.62]] : [[x, e], [x + W, e], apex];
  p.poly(front, (px, py, u, v) => ft(px, py, u, v + (yb - e)), false, (px, py) => [px - x, yb - py]);
  // The right slope going back.
  const rt = tex(0.88);
  const dx = D * KX;
  const dy = D * KY;
  if (gambrel) {
    const kx = x + W - W * 0.12;
    const ky = e - rise * 0.62;
    p.poly([[x + W + over, e + 1], [x + W + over + dx, e + 1 - dy], [kx + dx + over * 0.5, ky - dy], [kx + over * 0.5, ky]], (px, py, u, v) => rt(px, py, u, v), true, (px, py) => [(px - x - W) / KX, py]);
    p.poly([[kx + over * 0.5, ky], [kx + dx + over * 0.5, ky - dy], [cx + dx, e - rise - dy], apex], (px, py, u, v) => mul(rt(px, py, u, v), 1.12), true, (px, py) => [(px - x - W) / KX, py]);
  } else p.poly([[x + W + over, e + 1], [x + W + over + dx, e + 1 - dy], [cx + dx, e - rise - dy], apex], (px, py, u, v) => mul(rt(px, py, u, v), 0.92 + 0.18 * ((e - py) / rise)), true, (px, py) => [(px - x - W) / KX, py]);
  // Bargeboard along the front gable.
  const trim: RGB = [236, 232, 220];
  if (gambrel) {
    p.line(x - 1, e + 1, x + W * 0.12, e - rise * 0.62, trim);
    p.line(x + W * 0.12, e - rise * 0.62, cx, e - rise, trim);
    p.line(cx, e - rise, x + W - W * 0.12, e - rise * 0.62, trim);
    p.line(x + W - W * 0.12, e - rise * 0.62, x + W + 1, e + 1, trim);
  }
}

/** A window: frame, panes catching the sky by day, a warm light by night. */
let winId = 0;
function window_(p: Px, x: number, y: number, w: number, h: number, opt: { frame?: RGB; side?: boolean; shutters?: RGB; arch?: boolean; glowK?: number } = {}): void {
  const frame = opt.frame ?? [234, 230, 218];
  const k = opt.side ? 0.7 : 1;
  const id = (winId = (winId * 0.618 + 0.37) % 1);
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      if (opt.arch && j === 0 && (i === 0 || i === w - 1)) continue;
      const edge = i === 0 || j === 0 || i === w - 1 || j === h - 1;
      const mull = (i === Math.floor(w / 2) || j === Math.floor(h / 2)) && w > 3 && h > 3;
      const yy = opt.side ? y - i * KY * (1 / KX) * KX : y;
      if (edge || mull) p.set(x + i, yy + j, mul(frame, k));
      else {
        // Glass: dark, with the sky's light caught in the top corner.
        const sky = j < h * 0.4 && i < w * 0.6 ? 1 : 0;
        p.set(x + i, yy + j, sky ? mul([118, 140, 158], k) : mul([40, 46, 58], k));
        p.glow(x + i, yy + j, (opt.glowK ?? 1) * (0.75 + 0.25 * (j / h)), id);
      }
    }
  if (opt.shutters) {
    p.rect(x - 2, y, 2, h, mul(opt.shutters, k));
    p.rect(x + w, y, 2, h, mul(opt.shutters, k * 0.85));
  }
}

function door(p: Px, x: number, y: number, w: number, h: number, c: RGB): void {
  p.rect(x, y, w, h, (px, py, u) => lit(c, u < 1 ? 1.1 : 0.9, px, py));
  p.set(x + w - 2, y + h / 2, [210, 190, 120]);
}

/** A soft dark shadow pool on the ground under a building. */
function shade(p: Px, x0: number, x1: number, yb: number, depth: number, col: RGB = [52, 58, 38]): void {
  for (let x = x0; x <= x1; x++) for (let j = 0; j < 2; j++) if (hash(x, j, 8) > 0.2) p.set(x + depth * KX * (j / 2), yb - j, col);
}

// ---- The sprites ------------------------------------------------------------------------------

const C = {
  white: hx('#e8e4d8'),
  cream: hx('#e6d8b4'),
  red: hx('#a8392c'),
  barnRed: hx('#9a3428'),
  shingle: hx('#5a5654'),
  slate: hx('#4e5560'),
  tileRed: hx('#b0583a'),
  tinRoof: hx('#8a8e90'),
  rust: hx('#9a5a36'),
  stoneGrey: hx('#9a968c'),
  stoneWarm: hx('#b0a088'),
  adobe: hx('#c08a5e'),
  ochre: hx('#d2a468'),
  log: hx('#8a5e3a'),
  wood: hx('#7a5a3e'),
  concrete: hx('#c4beb2'),
  green: hx('#3e5e3a'),
  dark: hx('#2e2a28'),
  thatch: hx('#b89a5a'),
};

type Painter = (p: Px, rng: RNG) => void;

const farmhouse: Painter = (p) => {
  // A two-storey white clapboard farmhouse, a porch across the front, a red-brick chimney.
  const b: Box = { x: 22, yb: 118, W: 56, D: 34, H: 34, front: (k) => clapboard(C.white, k), side: (k) => clapboard(C.white, k) };
  shade(p, 18, 100, 119, 34);
  walls(p, b);
  // Chimney behind the ridge.
  p.rect(30, 58, 6, 22, (x, y, u, v) => brick(C.red, 0.95)(x, y, u, v));
  roofAlong(p, b, 15, (k) => shingles(C.shingle, k), 3);
  p.rect(29, 56, 8, 2, mul(C.dark, 1.2), true);
  // Windows upstairs and down, on the front and the side.
  for (const wx of [27, 41, 55, 67]) window_(p, wx, 90, 6, 9, { shutters: [52, 70, 54] });
  for (const wx of [27, 63]) window_(p, wx, 104, 7, 10, { shutters: [52, 70, 54] });
  window_(p, 84, 96, 5, 8, { side: true });
  door(p, 44, 104, 8, 14, [120, 70, 50]);
  // The porch: a shallow roof on posts across the front.
  p.poly([[18, 98], [82, 98], [84, 94], [20, 94]], (x, y, u, v) => shingles(C.shingle, 1.0)(x, y, u, v), true);
  p.line(18, 98, 82, 98, [70, 66, 64]);
  for (const px2 of [20, 34, 50, 66, 80]) p.rect(px2, 99, 2, 19, (x, y, u) => lit(C.white, u < 1 ? 1.05 : 0.8, x, y));
  p.rect(20, 112, 62, 1, mul(C.white, 0.9));
  for (let x = 21; x < 82; x += 3) p.rect(x, 113, 1, 5, mul(C.white, 0.85));
  p.rect(18, 117, 66, 2, mul(C.wood, 0.8));
};

const barn: Painter = (p) => {
  // A big red gambrel barn, white trim, the hayloft door, a tin roof.
  const b: Box = { x: 16, yb: 120, W: 54, D: 52, H: 30, front: (k) => planks(C.barnRed, k), side: (k) => planks(C.barnRed, k) };
  shade(p, 12, 110, 121, 52);
  walls(p, b);
  roofBack(p, b, 30, (k) => tin(C.tinRoof, k), 2, true);
  // Big doors with the white X, and the loft door above.
  const dx = 31, dy = 98, dw = 24, dh = 22;
  p.rect(dx, dy, dw, dh, (x, y, u) => planks(C.barnRed, 0.92)(x, y, u, 0));
  const trim: RGB = [236, 232, 220];
  p.line(dx, dy, dx + dw, dy + dh - 1, trim);
  p.line(dx + dw, dy, dx, dy + dh - 1, trim);
  p.line(dx + dw / 2, dy, dx + dw / 2, dy + dh, trim);
  for (const [a, bb, c2, d] of [[dx, dy, dx + dw, dy], [dx, dy, dx, dy + dh], [dx + dw, dy, dx + dw, dy + dh]] as const) p.line(a, bb, c2, d, trim);
  p.rect(37, 74, 12, 12, mul(C.dark, 1.4));
  p.line(37, 74, 49, 74, trim);
  p.line(37, 74, 37, 86, trim);
  p.line(49, 74, 49, 86, trim);
  window_(p, 37, 76, 12, 8, { frame: trim, glowK: 0.5 });
  // Side windows.
  for (let k = 0; k < 3; k++) window_(p, 76 + k * 9, 104 - k * 3, 4, 5, { side: true, frame: trim, glowK: 0.4 });
  // A cupola on the ridge.
  p.rect(58, 44, 6, 6, (x, y, u, v) => planks(C.white, 0.95)(x, y, u, v));
  p.poly([[57, 44], [65, 44], [61, 39]], (x, y, u, v) => tin(C.tinRoof, 1)(x, y, u, v), true);
};

const silo: Painter = (p) => {
  // Two silos: a tall concrete stave silo with a dome, and a shorter blue one.
  const cyl = (cx: number, top: number, w: number, col: RGB, rings: boolean, domeCol: RGB) => {
    for (let x = cx - w; x <= cx + w; x++) {
      const u = (x - cx) / w;
      const k = 0.62 + 0.5 * Math.max(0, -u * 0.55 + Math.sqrt(1 - u * u) * 0.75);
      for (let y = top; y < 122; y++) p.set(x, y, lit(col, k * (rings && y % 5 === 0 ? 0.82 : 1), x, y));
    }
    p.disc(cx, top, w, (x, y, dx, dy) => lit(domeCol, 0.7 + 0.5 * Math.max(0, -dx * 0.6 - dy * 0.6), x, y), 0.6, true);
  };
  cyl(78, 26, 13, C.concrete, true, [170, 176, 180]);
  cyl(48, 52, 11, hx('#4a6a8e'), true, [190, 194, 196]);
  // The chute running down.
  p.line(66, 30, 66, 120, [120, 110, 100]);
  shade(p, 34, 96, 122, 10);
};

const mill: Painter = (p) => {
  // A Dutch tower mill: tapering brick tower, a stage, a thatched cap (sails are a separate card).
  for (let y = 40; y < 124; y++) {
    const w = 10 + ((y - 40) / 84) * 10;
    for (let x = 64 - w; x <= 64 + w; x++) {
      const u = (x - 64) / w;
      const k = 0.62 + 0.5 * Math.max(0, -u * 0.55 + Math.sqrt(Math.max(0, 1 - u * u)) * 0.75);
      p.set(x, y, lit(y < 80 ? C.thatch : C.stoneWarm, k * (y >= 80 && y % 3 === 0 ? 0.85 : 1), x, y, 0.1));
    }
  }
  // Cap.
  p.disc(64, 40, 12, (x, y, dx, dy) => lit(C.thatch, 0.7 + 0.5 * Math.max(0, -dx * 0.5 - dy * 0.7), x, y), 0.8, true);
  // The stage (gallery) round the middle.
  p.rect(46, 80, 36, 2, mul(C.wood, 0.9));
  for (let x = 47; x < 82; x += 4) p.rect(x, 82, 1, 4, mul(C.wood, 0.7));
  window_(p, 61, 56, 5, 7, { glowK: 0.8 });
  door(p, 60, 108, 8, 16, hx('#3e5e3a'));
  window_(p, 70, 92, 4, 6);
  p.disc(64, 34, 3, () => mul(C.dark, 1.2));
};

const sails: Painter = (p) => {
  // Four lattice sails around the hub (spun by the shader).
  const frame: RGB = [96, 72, 52];
  const cloth: RGB = [226, 216, 196];
  for (let a = 0; a < 4; a++) {
    const ang = (a * Math.PI) / 2 + 0.3;
    const ex = Math.cos(ang), ey = Math.sin(ang);
    const nx = -ey, ny = ex;
    p.line(64, 64, 64 + ex * 62, 64 + ey * 62, frame, 2);
    for (let t = 10; t < 60; t += 1) {
      for (let s = 2; s < 13; s++) {
        const x = 64 + ex * t + nx * s;
        const y = 64 + ey * t + ny * s;
        const lattice = t % 6 === 0 || s % 4 === 0;
        p.set(x, y, lattice ? frame : lit(cloth, 0.9 + (s / 13) * 0.2, Math.round(x), Math.round(y)));
      }
    }
  }
  p.disc(64, 64, 4, () => mul(C.dark, 1.3));
};

const tower: Painter = (p) => {
  // A wind turbine's tower and nacelle (the blades are a separate card); 92 m cell.
  for (let y = 18; y < 126; y++) {
    const w = 1.6 + ((y - 18) / 108) * 1.6;
    for (let x = Math.floor(64 - w); x <= 64 + w; x++) p.set(x, y, lit([228, 230, 232], x < 64 ? 1.02 : 0.8, x, y, 0.02));
  }
  p.rect(60, 14, 11, 5, (x, y, u, v) => lit([232, 234, 236], v > 2 ? 1 : 0.84, x, y, 0.02));
  p.set(70, 13, [220, 60, 50]);
  p.glow(70, 13, 1, 0.99);
};

const blades: Painter = (p) => {
  for (let a = 0; a < 3; a++) {
    const ang = (a * Math.PI * 2) / 3 - Math.PI / 2;
    const ex = Math.cos(ang), ey = Math.sin(ang);
    for (let t = 2; t < 62; t++) {
      const w = t < 14 ? 2.2 : 2.2 - (t - 14) / 34;
      for (let s = -w; s <= w; s += 0.5) p.set(64 + ex * t - ey * s, 64 + ey * t + ex * s, lit([236, 238, 240], s < 0 ? 1.05 : 0.82, 0, 0, 0.01));
    }
  }
  p.disc(64, 64, 2.5, () => [214, 216, 218]);
};

const watertower: Painter = (p) => {
  // A round tank on four legs with cross-bracing, the town's name long faded.
  const legs: [number, number][] = [[44, 122], [56, 124], [72, 124], [84, 122]];
  for (const [lx, ly] of legs) p.line(lx, ly, 64 + (lx - 64) * 0.55, 54, [110, 118, 124], 2);
  for (let y = 70; y < 120; y += 16) {
    p.line(46, y, 82, y + 10, [120, 126, 132]);
    p.line(82, y, 46, y + 10, [120, 126, 132]);
  }
  for (let x = 40; x <= 88; x++) {
    const u = (x - 64) / 24;
    const k = 0.62 + 0.5 * Math.max(0, -u * 0.55 + Math.sqrt(Math.max(0, 1 - u * u)) * 0.75);
    for (let y = 26; y < 54; y++) p.set(x, y, lit([176, 186, 190], k * (y === 40 ? 0.85 : 1), x, y, 0.04));
  }
  p.poly([[38, 27], [90, 27], [64, 12]], (x, y, u) => lit([150, 160, 166], u < 26 ? 1.05 : 0.8, x, y), true);
  p.rect(40, 54, 49, 2, [110, 118, 124]);
  p.rect(36, 52, 56, 1, [130, 136, 140]);
};

const church: Painter = (p) => {
  // A white clapboard church, the steeple at the front, tall arched windows.
  const b: Box = { x: 40, yb: 122, W: 34, D: 50, H: 30, front: (k) => clapboard(C.white, k), side: (k) => clapboard(C.white, k) };
  shade(p, 36, 104, 123, 50);
  walls(p, b);
  roofBack(p, b, 18, (k) => shingles(C.slate, k), 2);
  for (let k = 0; k < 4; k++) window_(p, 79 + k * 6, 100 - k * 2, 3, 12, { side: true, arch: true, frame: [230, 226, 214] });
  door(p, 52, 106, 10, 16, [110, 60, 44]);
  // The steeple: a square tower, a belfry, the spire.
  p.rect(50, 50, 14, 44, (x, y, u, v) => clapboard(C.white, u < 9 ? 1 : 0.75)(x, y, u, v));
  p.rect(52, 56, 10, 8, mul(C.dark, 1.2));
  for (let x = 53; x < 62; x += 3) p.rect(x, 56, 1, 8, mul(C.white, 0.8));
  p.poly([[49, 50], [65, 50], [57, 12]], (x, y) => lit(C.slate, x < 57 ? 1.1 : 0.75, x, y), true);
  p.line(57, 4, 57, 12, [190, 170, 110]);
  p.line(54, 7, 60, 7, [190, 170, 110]);
  window_(p, 54, 70, 6, 10, { arch: true });
};

const lighthouse: Painter = (p) => {
  // A tapering white tower with red bands, the gallery and the lantern (lit at night).
  for (let y = 26; y < 124; y++) {
    const w = 7 + ((y - 26) / 98) * 7;
    const band = Math.floor((y - 26) / 16) % 2 === 1;
    for (let x = Math.floor(64 - w); x <= 64 + w; x++) {
      const u = (x - 64) / w;
      const k = 0.62 + 0.5 * Math.max(0, -u * 0.55 + Math.sqrt(Math.max(0, 1 - u * u)) * 0.75);
      p.set(x, y, lit(band ? hx('#b03a30') : C.white, k, x, y, 0.03));
    }
  }
  p.rect(54, 24, 21, 2, [50, 50, 54]);
  for (let x = 55; x < 74; x += 3) p.rect(x, 18, 1, 6, [50, 50, 54]);
  // The lantern room.
  for (let y = 12; y < 24; y++)
    for (let x = 58; x < 71; x++) {
      const glass = (x - 58) % 4 !== 0;
      p.set(x, y, glass ? [200, 200, 160] : [40, 40, 44]);
      if (glass) p.glow(x, y, 1, 0.995);
    }
  p.poly([[56, 12], [73, 12], [64, 4]], (x, y) => lit([60, 64, 70], x < 64 ? 1.2 : 0.8, x, y), true);
  window_(p, 62, 60, 3, 5);
  window_(p, 62, 90, 3, 5);
  door(p, 60, 112, 7, 12, [60, 60, 64]);
  // The keeper's cottage at the foot.
  const b: Box = { x: 72, yb: 124, W: 22, D: 16, H: 11, front: (k) => stucco(C.white, k), side: (k) => stucco(C.white, k) };
  walls(p, b);
  roofAlong(p, b, 7, (k) => shingles(hx('#a83c30'), k), 1);
  window_(p, 77, 114, 4, 5);
};

const cottage: Painter = (p) => {
  // A European fieldstone cottage, a slate roof, chimneys at both ends, a red door.
  const b: Box = { x: 18, yb: 116, W: 62, D: 32, H: 24, front: (k) => stone(C.stoneGrey, k), side: (k) => stone(C.stoneGrey, k) };
  shade(p, 14, 100, 117, 32);
  walls(p, b);
  p.rect(20, 66, 7, 26, (x, y, u, v) => stone(C.stoneGrey, 0.95, 3)(x, y, u, v));
  p.rect(76, 60, 7, 30, (x, y, u, v) => stone(C.stoneGrey, 0.75, 3)(x, y, u, v));
  roofAlong(p, b, 18, (k) => shingles(C.slate, k), 3);
  for (const wx of [24, 62]) window_(p, wx, 100, 8, 8, { frame: [236, 232, 220] });
  window_(p, 42, 100, 6, 8, { frame: [236, 232, 220] });
  door(p, 52, 100, 8, 16, hx('#a03028'));
  // Climbing roses by the door.
  for (let k = 0; k < 30; k++) p.set(50 + hash(k, 1) * 4 - 2, 96 + hash(k, 2) * 20, hash(k, 3) > 0.6 ? [200, 60, 80] : [60, 90, 44]);
};

const pagoda: Painter = (p) => {
  // Three tiers, upturned eaves, red posts, a finial.
  const tiers = [
    { y: 120, w: 44, h: 18 },
    { y: 92, w: 34, h: 15 },
    { y: 68, w: 26, h: 13 },
  ];
  shade(p, 14, 110, 121, 20);
  for (const t of tiers) {
    const x0 = 64 - t.w / 2;
    p.rect(x0, t.y - t.h, t.w, t.h, (x, y, u) => lit(u < 2 || u > t.w - 3 || Math.floor(u) % 8 === 0 ? hx('#a8302a') : hx('#e2d6bc'), x < 64 ? 1 : 0.84, x, y));
    window_(p, 62, t.y - t.h + 4, 4, 6, { frame: hx('#a8302a') });
    // Eaves: a sweeping roof with turned-up corners.
    const ey = t.y - t.h;
    const ew = t.w / 2 + 10;
    const roof: Pt[] = [[64 - ew - 3, ey - 4], [64 - ew + 2, ey + 1], [64 + ew - 2, ey + 1], [64 + ew + 3, ey - 4], [64 + t.w / 2 - 2, ey - 9], [64 - t.w / 2 + 2, ey - 9]];
    p.poly(roof, (x, y, u, v) => tiles(hx('#3e4e4a'), x < 64 ? 1.1 : 0.85)(x, y, u, v), true);
    p.line(64 - ew - 3, ey - 4, 64 + ew + 3, ey - 4, hx('#2a3432'));
  }
  p.line(64, 40, 64, 20, [180, 150, 80], 2);
  for (let k = 0; k < 4; k++) p.disc(64, 36 - k * 4, 2, () => [190, 160, 90]);
};

const teahouse: Painter = (p) => {
  // A low timber tea house with paper screens and a curved, dark tile roof.
  const b: Box = { x: 22, yb: 116, W: 58, D: 30, H: 18, front: (k) => (x, y, u, v) => lit(Math.floor(u) % 10 < 1 ? hx('#5a3e2a') : hx('#e6dcc4'), k * (Math.floor(v) % 6 === 0 ? 0.85 : 1), x, y), side: (k) => planks(hx('#7a5a3e'), k) };
  shade(p, 18, 100, 117, 30);
  walls(p, b);
  for (let k = 0; k < 5; k++) window_(p, 25 + k * 11, 102, 8, 10, { frame: hx('#5a3e2a'), glowK: 0.9 });
  roofAlong(p, b, 16, (k) => tiles(hx('#3a4446'), k), 7);
  p.rect(18, 116, 70, 2, mul(C.wood, 0.7));
};

const adobe: Painter = (p) => {
  // Flat-roofed adobe with rounded parapets, projecting vigas, a blue door.
  const b: Box = { x: 22, yb: 116, W: 56, D: 32, H: 24, front: (k) => stucco(C.adobe, k), side: (k) => stucco(C.adobe, k) };
  shade(p, 18, 100, 117, 32, [120, 96, 70]);
  walls(p, b);
  // The roof top seen from above, then the parapet.
  p.poly([[22, 92], [78, 92], [78 + 32 * KX, 92 - 32 * KY], [22 + 32 * KX, 92 - 32 * KY]], (x, y) => lit(C.adobe, 0.92, x, y), true);
  for (let x = 24; x < 78; x += 8) p.rect(x, 96, 3, 2, mul(C.log, 0.8));
  door(p, 46, 100, 9, 16, hx('#3a6ea0'));
  for (const wx of [28, 64]) window_(p, wx, 100, 7, 7, { frame: hx('#3a6ea0') });
  // A string of red chiles by the door.
  for (let k = 0; k < 7; k++) p.set(58, 98 + k * 1.5, [180, 40, 30]);
};

const elevator: Painter = (p) => {
  // A prairie grain elevator: a tall wooden head house, a shed alongside, the name board.
  const b: Box = { x: 42, yb: 124, W: 26, D: 24, H: 80, front: (k) => planks(hx('#8a6a4a'), k), side: (k) => planks(hx('#8a6a4a'), k) };
  walls(p, b);
  roofBack(p, b, 14, (k) => tin(C.tinRoof, k), 1);
  p.rect(46, 52, 18, 6, [230, 226, 210]);
  for (let x = 48; x < 62; x += 3) p.rect(x, 54, 2, 2, [90, 50, 40]);
  // The cupola atop.
  const c: Box = { x: 48, yb: 30, W: 14, D: 12, H: 10, front: (k) => planks(hx('#8a6a4a'), k), side: (k) => planks(hx('#8a6a4a'), k) };
  walls(p, c);
  roofBack(p, c, 6, (k) => tin(C.tinRoof, k), 1);
  // The annex shed.
  const s: Box = { x: 20, yb: 124, W: 22, D: 20, H: 26, front: (k) => tin(hx('#9a9a94'), k), side: (k) => tin(hx('#9a9a94'), k) };
  walls(p, s);
  roofBack(p, s, 8, (k) => tin(C.tinRoof, k), 1);
  window_(p, 52, 84, 4, 5, { glowK: 0.5 });
};

const bale: Painter = (p) => {
  // A round hay bale seen on its round face, lit from the left, wrapped in twine.
  p.disc(50, 88, 36, (x, y, dx, dy) => {
    const r = Math.hypot(dx, dy);
    const spiral = Math.sin(r * 24 + Math.atan2(dy, dx) * 0.5);
    const k = 0.76 + 0.34 * Math.max(0, -dx * 0.6 - dy * 0.55 + 0.4) + spiral * 0.06;
    return lit([212, 178, 104], k, x, y, 0.14);
  }, 1);
  // Its rolled side, receding right.
  for (let x = 86; x < 108; x++) {
    const top = 52 - (x - 86) * 0.32 + (1 - Math.sqrt(Math.max(0, 1 - ((x - 86) / 22) ** 2))) * 0;
    for (let y = Math.ceil(top + Math.abs(x - 97) * 0.15); y < 124 - (x - 86) * 0.3; y++) p.set(x, y, lit([184, 150, 84], 0.8 + (x < 90 ? 0.1 : 0), x, y, 0.16));
  }
  p.disc(50, 88, 36, (x, y, dx, dy) => {
    const r = Math.hypot(dx, dy);
    const spiral = Math.sin(r * 24 + Math.atan2(dy, dx) * 0.5);
    return lit([212, 178, 104], 0.76 + 0.34 * Math.max(0, -dx * 0.6 - dy * 0.55 + 0.4) + spiral * 0.06, x, y, 0.14);
  }, 1);
  for (let y = 60; y < 118; y += 18) p.line(86, y, 106, y - 6, [140, 120, 80]);
};

const stack: Painter = (p) => {
  // Small square bales, stacked.
  const box = (x: number, y: number) => {
    p.rect(x, y, 40, 22, (px, py, u, v) => lit([214, 186, 112], (Math.floor(u) % 3 === 0 ? 0.92 : 1) * (v > 18 ? 1.08 : 1), px, py, 0.14));
    p.poly([[x + 40, y], [x + 52, y - 6], [x + 52, y + 16], [x + 40, y + 22]], (px, py) => lit([180, 150, 84], 0.82, px, py, 0.14));
    p.poly([[x, y], [x + 40, y], [x + 52, y - 6], [x + 12, y - 6]], (px, py) => lit([226, 200, 130], 1.05, px, py, 0.14), true);
    p.line(x + 12, y, x + 12, y + 22, [150, 120, 70]);
    p.line(x + 28, y, x + 28, y + 22, [150, 120, 70]);
  };
  box(10, 100);
  box(54, 100);
  box(32, 76);
};

const scarecrow: Painter = (p) => {
  // A scarecrow: a post and crossbar, an old coat, a straw hat, straw at the cuffs.
  p.rect(62, 40, 4, 86, (x, y) => lit(C.wood, x < 64 ? 1 : 0.8, x, y));
  p.rect(30, 56, 68, 3, (x, y) => lit(C.wood, 0.9, x, y));
  p.poly([[44, 56], [84, 56], [80, 96], [48, 96]], (x, y, u) => lit(hx('#4e5a6e'), u < 18 ? 1.0 : 0.78, x, y, 0.12));
  p.poly([[30, 56], [46, 56], [46, 64], [30, 64]], (x, y) => lit(hx('#4e5a6e'), 0.95, x, y, 0.12));
  p.poly([[82, 56], [98, 56], [98, 64], [82, 64]], (x, y) => lit(hx('#4e5a6e'), 0.8, x, y, 0.12));
  for (let k = 0; k < 14; k++) {
    p.line(28, 58 + k % 6, 22 + (k % 5), 60 + k, [214, 186, 100]);
    p.line(100, 58 + k % 6, 106 - (k % 5), 60 + k, [196, 168, 90]);
  }
  p.disc(64, 44, 10, (x, y, dx) => lit([206, 186, 140], dx < 0 ? 1.05 : 0.85, x, y, 0.1));
  p.rect(58, 42, 3, 3, [40, 36, 30]);
  p.rect(67, 42, 3, 3, [40, 36, 30]);
  p.poly([[44, 36], [84, 36], [74, 30], [54, 30]], (x, y) => lit([200, 170, 96], 1, x, y, 0.14), true);
  p.rect(54, 22, 20, 9, (x, y) => lit([200, 170, 96], x < 64 ? 1.05 : 0.86, x, y, 0.14), true);
  p.rect(54, 29, 20, 2, [150, 60, 50]);
};

const tractor = (frame: number): Painter => (p) => {
  // A red farm tractor in profile, facing right: big rear wheel, small front wheel, the exhaust stack.
  const body = hx('#b8382a');
  const wheel = (cx: number, cy: number, r: number) => {
    p.disc(cx, cy, r, (x, y, dx, dy) => {
      const rr = Math.hypot(dx, dy);
      if (rr > 0.72) {
        // Tyre tread: lugs that move with the frame.
        const a = Math.atan2(dy, dx) + frame * 0.4;
        return lit([44, 42, 40], Math.sin(a * 10) > 0 ? 1.1 : 0.8, x, y, 0.05);
      }
      return lit([200, 170, 60], rr < 0.2 ? 0.7 : 1 - dy * 0.2, x, y);
    });
  };
  p.rect(40, 60, 52, 22, (x, y, u, v) => lit(body, v > 16 ? 1.12 : 0.95, x, y, 0.05));
  p.poly([[92, 64], [112, 68], [112, 84], [92, 84]], (x, y, u, v) => lit(body, v > 10 ? 1.05 : 0.88, x, y, 0.05));
  for (let x = 96; x < 112; x += 3) p.rect(x, 70, 1, 10, mul(body, 0.6));
  // Cab with glass.
  p.rect(36, 26, 3, 36, [40, 40, 44]);
  p.rect(66, 26, 3, 36, [40, 40, 44]);
  p.rect(34, 24, 38, 4, mul(body, 1.05), true);
  p.rect(39, 30, 27, 26, [120, 150, 170]);
  p.rect(48, 40, 8, 14, [70, 60, 56]);
  p.rect(98, 40, 3, 26, [50, 50, 52]);
  p.rect(97, 38 - frame, 5, 2, [80, 80, 80]);
  wheel(46, 94, 28);
  wheel(104, 106, 16);
};

const windpump: Painter = (p) => {
  // A farm windpump: a steel lattice tower, the tail vane (the wheel is its own card).
  const legs: [number, number][] = [[46, 126], [82, 126]];
  for (const [lx, ly] of legs) p.line(lx, ly, 64 + (lx - 64) * 0.15, 22, [110, 112, 116], 1);
  for (let y = 30; y < 124; y += 12) {
    const w0 = 3 + (y - 22) * 0.17;
    const w1 = 3 + (y + 12 - 22) * 0.17;
    p.line(64 - w0, y, 64 + w1, y + 12, [120, 124, 128]);
    p.line(64 + w0, y, 64 - w1, y + 12, [120, 124, 128]);
    p.line(64 - w0, y, 64 + w0, y, [120, 124, 128]);
  }
  p.rect(60, 18, 9, 4, [100, 100, 104]);
  p.poly([[68, 20], [96, 14], [96, 24], [68, 22]], (x, y) => lit([206, 208, 210], 0.95, x, y));
  // The water tank at the foot.
  p.rect(84, 108, 34, 16, (x, y, u, v) => lit([150, 156, 160], v > 13 ? 1.1 : 0.9, x, y, 0.04));
};

const wheel: Painter = (p) => {
  for (let k = 0; k < 18; k++) {
    const a = (k / 18) * Math.PI * 2;
    const ex = Math.cos(a), ey = Math.sin(a);
    for (let t = 14; t < 60; t++) {
      for (let s = -3; s <= 3; s++) p.set(64 + ex * t - ey * s * (t / 60), 64 + ey * t + ex * s * (t / 60), lit([214, 216, 218], s < 0 ? 1.05 : 0.8, 0, 0, 0.02));
    }
  }
  for (let a = 0; a < 360; a += 2) {
    const r = (a * Math.PI) / 180;
    p.set(64 + Math.cos(r) * 60, 64 + Math.sin(r) * 60, [120, 120, 124]);
    p.set(64 + Math.cos(r) * 14, 64 + Math.sin(r) * 14, [120, 120, 124]);
  }
  p.disc(64, 64, 6, () => [90, 90, 94]);
};

const cabin: Painter = (p) => {
  // A log cabin in the woods: notched corners, a stone chimney, a little porch.
  const b: Box = { x: 22, yb: 118, W: 54, D: 32, H: 22, front: (k) => logs(C.log, k), side: (k) => logs(C.log, k) };
  shade(p, 18, 96, 119, 32);
  walls(p, b);
  p.rect(84, 60, 8, 40, (x, y, u, v) => stone(C.stoneGrey, 0.75, 3)(x, y, u, v));
  roofAlong(p, b, 16, (k) => shingles(hx('#4a4038'), k), 3);
  for (let y = 96; y < 118; y += 3) {
    p.rect(19, y, 4, 2, mul(C.log, 1.1));
    p.rect(75, y, 4, 2, mul(C.log, 0.8));
  }
  window_(p, 30, 100, 8, 8, { frame: hx('#5a4030') });
  window_(p, 60, 100, 8, 8, { frame: hx('#5a4030') });
  door(p, 45, 100, 9, 18, hx('#5a3e2a'));
};

const chalet: Painter = (p) => {
  // An alpine chalet: stone ground floor, timber above, deep eaves, balconies with flower boxes.
  const b: Box = { x: 26, yb: 120, W: 48, D: 40, H: 32, front: (k) => (x, y, u, v) => (v < 12 ? stone(C.stoneWarm, k)(x, y, u, v) : planks(hx('#7a4e2e'), k)(x, y, u, v)), side: (k) => (x, y, u, v) => (v < 12 ? stone(C.stoneWarm, k)(x, y, u, v) : planks(hx('#7a4e2e'), k)(x, y, u, v)) };
  shade(p, 22, 100, 121, 40);
  walls(p, b);
  roofBack(p, b, 20, (k) => shingles(hx('#5a4a40'), k), 7);
  p.rect(26, 102, 48, 2, mul(C.wood, 0.8));
  for (let x = 27; x < 74; x += 3) p.rect(x, 98, 1, 4, mul(C.wood, 0.9));
  for (let x = 28; x < 72; x += 2) p.set(x, 97, hash(x, 4) > 0.5 ? [200, 50, 50] : [60, 110, 50]);
  for (const wx of [32, 46, 60]) window_(p, wx, 88, 6, 8, { shutters: hx('#3e5e3a') });
  window_(p, 36, 108, 6, 7);
  door(p, 54, 106, 8, 14, hx('#5a3e2a'));
  window_(p, 46, 72, 6, 6);
};

const villa: Painter = (p) => {
  // A Tuscan farmhouse: ochre stucco, terracotta tiles, green shutters, a little tower.
  const b: Box = { x: 16, yb: 118, W: 60, D: 34, H: 28, front: (k) => stucco(C.ochre, k), side: (k) => stucco(C.ochre, k) };
  shade(p, 12, 98, 119, 34, [90, 80, 50]);
  walls(p, b);
  roofAlong(p, b, 10, (k) => tiles(C.tileRed, k), 3);
  // The colombaia (dovecote tower).
  const t: Box = { x: 30, yb: 82, W: 18, D: 16, H: 22, front: (k) => stucco(C.ochre, k), side: (k) => stucco(C.ochre, k) };
  walls(p, t);
  roofAlong(p, t, 6, (k) => tiles(C.tileRed, k), 2);
  window_(p, 37, 66, 4, 6, { arch: true });
  for (const wx of [22, 36, 52, 64]) window_(p, wx, 92, 5, 8, { shutters: hx('#4a6a3e') });
  for (const wx of [22, 64]) window_(p, wx, 106, 5, 8, { shutters: hx('#4a6a3e') });
  door(p, 42, 104, 10, 14, hx('#6a4430'));
  window_(p, 82, 98, 4, 7, { side: true });
};

const dust: Painter = (p, rng) => {
  // A soft puff of dust (the tractor kicks it up).
  for (let k = 0; k < 18; k++) p.disc(64 + rng.range(-30, 30), 80 + rng.range(-20, 20), rng.range(10, 22), (x, y, dx, dy) => lit([196, 176, 140], 0.85 + 0.25 * Math.max(0, -dx - dy), x, y, 0.08));
};

const shed: Painter = (p) => {
  // A small weathered outbuilding with a tin lean-to roof.
  const b: Box = { x: 26, yb: 118, W: 50, D: 34, H: 34, front: (k) => planks(hx('#8e8070'), k), side: (k) => planks(hx('#8e8070'), k) };
  shade(p, 22, 100, 119, 34);
  walls(p, b);
  roofAlong(p, b, 10, (k) => tin(C.rust, k), 3);
  door(p, 40, 92, 18, 26, hx('#6a5e50'));
  window_(p, 64, 96, 6, 6, { glowK: 0.4 });
};

const chapel: Painter = (p) => {
  // A small stone chapel with a bell gable, as on a hill above a village.
  const b: Box = { x: 30, yb: 120, W: 36, D: 50, H: 26, front: (k) => stone(C.stoneWarm, k), side: (k) => stone(C.stoneWarm, k) };
  shade(p, 26, 100, 121, 50);
  walls(p, b);
  roofBack(p, b, 16, (k) => tiles(C.tileRed, k), 2);
  p.rect(43, 60, 10, 18, (x, y, u, v) => stone(C.stoneWarm, 1, 3)(x, y, u, v));
  p.poly([[42, 60], [54, 60], [48, 52]], (x, y) => lit(C.stoneWarm, 1, x, y), true);
  p.rect(46, 64, 4, 7, mul(C.dark, 1.2));
  p.disc(48, 68, 1.8, () => [170, 140, 70]);
  door(p, 43, 104, 10, 16, hx('#5a3e2a'));
  window_(p, 46, 86, 4, 8, { arch: true });
  for (let k = 0; k < 3; k++) window_(p, 72 + k * 9, 100 - k * 3, 3, 8, { side: true, arch: true });
};

const boathouse: Painter = (p) => {
  // A plank boathouse on the shore with its water door and a jetty.
  const b: Box = { x: 26, yb: 112, W: 48, D: 36, H: 26, front: (k) => planks(hx('#6e5a46'), k), side: (k) => planks(hx('#6e5a46'), k) };
  walls(p, b);
  roofBack(p, b, 16, (k) => tin(hx('#6a7a7e'), k), 2);
  p.rect(36, 92, 28, 20, mul(C.dark, 1.3));
  p.rect(10, 112, 92, 3, (x, y) => lit(C.wood, 1, x, y, 0.15));
  for (let x = 12; x < 102; x += 10) p.rect(x, 115, 2, 10, mul(C.wood, 0.6));
  window_(p, 46, 70, 6, 6);
};

const PAINTERS: Record<PoiName, Painter> = {
  farmhouse, barn, silo, mill, sails, tower, blades, watertower, church, lighthouse, cottage, pagoda, teahouse, adobe, elevator, bale,
  stack, scarecrow, tractorA: tractor(0), tractorB: tractor(1), windpump, wheel, cabin, chalet, villa, dust, shed, chapel, boathouse,
};

/** Paint every sprite: the colour atlas and its night-glow mask. */
export function poiAtlas(seed: number): { colour: HTMLCanvasElement; glow: HTMLCanvasElement } {
  const mk = () => {
    const cv = document.createElement('canvas');
    cv.width = PCELL * PCOLS;
    cv.height = PCELL * PROWS;
    return cv;
  };
  const colour = mk();
  const glow = mk();
  const cc = colour.getContext('2d')!;
  const gc = glow.getContext('2d')!;
  const img = cc.createImageData(colour.width, colour.height);
  const mask = gc.createImageData(glow.width, glow.height);
  POI.forEach((name, i) => {
    winId = (i * 0.137) % 1;
    const p = new Px(img, mask, (i % PCOLS) * PCELL, Math.floor(i / PCOLS) * PCELL);
    PAINTERS[name](p, new RNG(seed * 17 + i * 131));
  });
  cc.putImageData(img, 0, 0);
  gc.putImageData(mask, 0, 0);
  return { colour, glow };
}
