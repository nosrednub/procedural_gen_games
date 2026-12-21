// The butterflies' sprites, in one small atlas (everything else that lives out there is 3D: the
// animals in beast-*.ts, the birds in bird-mesh.ts). At their size a butterfly reads best as a
// few crisp painted marks: wings clapping up and opening flat, seen from the side and above.
// Also the frame names the creatures' brains use for what each is doing (PF, GF, DF, QF, RF).
//
// Painting is in metres: the canvas transform puts the origin in the middle of the cell, y up,
// `px` texels a metre. After drawing, each frame is snapped to hard pixels, like the hand-made
// pixel art around it.
import { RNG } from '../../engine/rng';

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
function shade(hex: string, k: number): string {
  const n = parseInt(hex.slice(1), 16);
  const f = (v: number) => Math.max(0, Math.min(255, Math.round(v * k)));
  return `rgb(${f((n >> 16) & 255)},${f((n >> 8) & 255)},${f(n & 255)})`;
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

const ROWS: Row[] = [];
const WINGS: [string, string, string][] = [
  ['white', '#f4f0e6', '#3a3430'],
  ['monarch', '#e0802a', '#1e1a18'],
  ['brimstone', '#ecd850', '#b8a030'],
  ['blue', '#7aa0e0', '#2a3a6a'],
];
for (const [n, col, edge] of WINGS) ROWS.push({ name: 'bfly-' + n, px: 40, shade: 0, frames: [0, 1, 2].map((k) => painted(9, 8, 40, -1, (c) => butterfly(c, k, col, edge))) });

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
