// A small painter for detailed pixel illustrations: shapes in a fixed design
// space (the reference picture is 1344 × 756), drawn onto a canvas of any size,
// with the textures that make it read as painted pixel art: grain, fabric dots,
// soft shading bands, crisp highlight and outline strokes.
import { RNG } from '../../engine/rng';
import type { Inside } from './cars';

export const REF_W = 1344;
export const REF_H = 756;
export type Pt = [number, number];
/**
 * The painting's overscan (reference px): how far the wide painting (compose.ts) reaches past the
 * picture's left and right edges and above its top, so a moved head (head.ts) has painted cabin to
 * look at there. Below the picture the lower cabin is built in 3D instead (cabin-lower.ts): looking
 * down, the picture would need more than a flat painting can hold.
 */
export const PAD = { x: 320, top: 240 };
/** A painter's placement on a wide canvas: canvas px per reference px, and the picture's offset in it (whole canvas px). */
export interface PadPlace {
  k: number;
  left: number;
  top: number;
}

export class Painter {
  readonly ctx: CanvasRenderingContext2D;
  readonly kx: number;
  readonly ky: number;
  private grainCanvas: HTMLCanvasElement;
  private dotCanvas: HTMLCanvasElement;

  /** Where the picture's origin is on the canvas (canvas px): 0 unless painting the wide overscan. */
  readonly ox: number;
  readonly oy: number;

  constructor(readonly canvas: HTMLCanvasElement, seed = 1, place?: PadPlace) {
    this.ctx = canvas.getContext('2d', { willReadFrequently: false })!;
    this.kx = place ? place.k : canvas.width / REF_W;
    this.ky = place ? place.k : canvas.height / REF_H;
    this.ox = place ? place.left : 0;
    this.oy = place ? place.top : 0;
    // Grain: per-pixel noise, used as an overlay to give flat areas a hand-made texture.
    const rng = new RNG(seed);
    this.grainCanvas = document.createElement('canvas');
    this.grainCanvas.width = 128;
    this.grainCanvas.height = 128;
    const g = this.grainCanvas.getContext('2d')!;
    const img = g.createImageData(128, 128);
    for (let i = 0; i < img.data.length; i += 4) {
      const v = 128 + (rng.next() - 0.5) * 255;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
      img.data[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    // Fabric: a fine dotted weave like car seat cloth.
    this.dotCanvas = document.createElement('canvas');
    this.dotCanvas.width = 4;
    this.dotCanvas.height = 4;
    const d = this.dotCanvas.getContext('2d')!;
    d.fillStyle = 'rgba(255,255,255,0.5)';
    d.fillRect(0, 0, 1, 1);
    d.fillRect(2, 2, 1, 1);
    d.fillStyle = 'rgba(0,0,0,0.55)';
    d.fillRect(1, 0, 1, 1);
    d.fillRect(3, 2, 1, 1);
    d.fillRect(0, 3, 1, 1);
    d.fillRect(2, 1, 1, 1);
  }

  /** The canvas's extent in reference coordinates (left, top, right, bottom): the picture, or more with an overscan. */
  bounds(): [number, number, number, number] {
    return [-this.ox / this.kx, -this.oy / this.ky, (this.canvas.width - this.ox) / this.kx, (this.canvas.height - this.oy) / this.ky];
  }

  /** The car's own colours and parts (cars.ts); null paints the wagon's, as drawn. */
  inside: Inside | null = null;
  paint = 0;
  private now = '';
  /** Paint a part of the cabin: a car of its own gives it other colours, or paints it itself. */
  part(name: string, draw: () => void): void {
    const was = this.now;
    const as = (n: string, f: () => void) => ((this.now = n), f());
    const own = this.inside?.own[name];
    // (What a car paints itself is in its own colours already.)
    if (own) as('', () => own(this, () => (as(name, draw), (this.now = ''))));
    else as(name, draw);
    this.now = was;
  }
  /** A colour as this car has it, in the part now being painted. */
  tone = (c: string): string => (this.inside && this.now && c[0] === '#' ? this.inside.tone(this.now, c, this.paint) : c);

  X = (x: number) => x * this.kx + this.ox;
  Y = (y: number) => y * this.ky + this.oy;

  /** Trace a path through points; a point with a third value curves through it (quadratic, value = control index offset). */
  path(pts: Pt[], close = true): Path2D {
    const p = new Path2D();
    pts.forEach(([x, y], i) => (i ? p.lineTo(this.X(x), this.Y(y)) : p.moveTo(this.X(x), this.Y(y))));
    if (close) p.closePath();
    return p;
  }

  /** A smooth closed shape through points (Catmull-Rom). */
  blob(pts: Pt[], close = true, tension = 0.5): Path2D {
    const p = new Path2D();
    const P = pts.map(([x, y]) => [this.X(x), this.Y(y)] as Pt);
    const n = P.length;
    const get = (i: number) => (close ? P[(i + n) % n] : P[Math.max(0, Math.min(n - 1, i))]);
    p.moveTo(P[0][0], P[0][1]);
    const last = close ? n : n - 1;
    for (let i = 0; i < last; i++) {
      const p0 = get(i - 1);
      const p1 = get(i);
      const p2 = get(i + 1);
      const p3 = get(i + 2);
      const t = tension / 3;
      p.bezierCurveTo(p1[0] + (p2[0] - p0[0]) * t, p1[1] + (p2[1] - p0[1]) * t, p2[0] - (p3[0] - p1[0]) * t, p2[1] - (p3[1] - p1[1]) * t, p2[0], p2[1]);
    }
    if (close) p.closePath();
    return p;
  }

  lin(x0: number, y0: number, x1: number, y1: number, stops: [number, string][]): CanvasGradient {
    const g = this.ctx.createLinearGradient(this.X(x0), this.Y(y0), this.X(x1), this.Y(y1));
    for (const [o, c] of stops) g.addColorStop(o, c);
    return g;
  }

  rad(x: number, y: number, r: number, stops: [number, string][]): CanvasGradient {
    const g = this.ctx.createRadialGradient(this.X(x), this.Y(y), 0, this.X(x), this.Y(y), r * this.kx);
    for (const [o, c] of stops) g.addColorStop(o, c);
    return g;
  }

  fill(p: Path2D, style: string | CanvasGradient | CanvasPattern, alpha = 1): void {
    const c = this.ctx;
    c.save();
    c.globalAlpha = alpha;
    c.fillStyle = typeof style === 'string' ? this.tone(style) : style;
    c.fill(p);
    c.restore();
  }

  stroke(p: Path2D, style: string, width = 1, alpha = 1): void {
    const c = this.ctx;
    c.save();
    c.globalAlpha = alpha;
    c.strokeStyle = this.tone(style);
    c.lineWidth = Math.max(1, width * this.kx);
    c.lineJoin = 'round';
    c.lineCap = 'round';
    c.stroke(p);
    c.restore();
  }

  /** Paint texture inside a shape: grain (overlay noise) and optionally the fabric weave. */
  texture(p: Path2D, grain = 0.12, fabric = 0): void {
    const c = this.ctx;
    c.save();
    c.clip(p);
    if (grain > 0) {
      c.globalCompositeOperation = 'overlay';
      c.globalAlpha = grain;
      c.fillStyle = c.createPattern(this.grainCanvas, 'repeat')!;
      c.fillRect(0, 0, this.canvas.width, this.canvas.height);
    }
    if (fabric > 0) {
      c.globalCompositeOperation = 'soft-light';
      c.globalAlpha = fabric;
      c.fillStyle = c.createPattern(this.dotCanvas, 'repeat')!;
      c.fillRect(0, 0, this.canvas.width, this.canvas.height);
    }
    c.restore();
  }

  /** Inside a shape, shade toward a colour along a direction (soft band light/shadow). */
  shade(p: Path2D, x0: number, y0: number, x1: number, y1: number, color: string, from = 0, to = 0.6): void {
    const c = this.ctx;
    c.save();
    c.clip(p);
    c.fillStyle = this.lin(x0, y0, x1, y1, [
      [0, hexA(color, from)],
      [1, hexA(color, to)],
    ]);
    c.fillRect(0, 0, this.canvas.width, this.canvas.height);
    c.restore();
  }

  /** Cut a shape out (transparent), e.g. the windows. */
  cut(p: Path2D): void {
    const c = this.ctx;
    c.save();
    c.globalCompositeOperation = 'destination-out';
    c.fillStyle = '#000';
    c.fill(p);
    c.restore();
  }

  /**
   * Snap the picture to crisp pixels: alpha becomes 0 or 1 (no soft window edges)
   * and colours step to a limited set per channel, the pixel-art finish.
   */
  crisp(levels = 40): void {
    const c = this.ctx;
    const img = c.getImageData(0, 0, this.canvas.width, this.canvas.height);
    const d = img.data;
    const q = 255 / levels;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] < 8) {
        d[i + 3] = 0;
        continue;
      }
      const glass = d[i + 3] < 240; // partly see-through (window glass): keep its alpha, stepped
      for (let k = 0; k < 3; k++) d[i + k] = Math.round(Math.round(d[i + k] / q) * q);
      d[i + 3] = glass ? Math.round(d[i + 3] / 32) * 32 : 255;
    }
    c.putImageData(img, 0, 0);
  }
}

/** '#rrggbb' with an alpha, as rgba(). */
export function hexA(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}
