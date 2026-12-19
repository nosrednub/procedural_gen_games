// Brushes for the painted car interior, in the reference pictures' pixel style:
// forms built from a few hard tone steps with dithered seams between them, dark
// outlines where parts meet, thin rim lights where an edge catches the window
// light, and specks of texture. Shapes are in reference coordinates (1344 × 756),
// drawn through a Painter onto a canvas of any size; dither is in canvas pixels,
// so it stays one pixel fine at any scale.
import { Painter, Pt } from './paint';

const patterns = new Map<string, CanvasPattern>();

/** A screen-aligned dither of one colour: density 0.25, 0.5 or 0.75. */
function dither(c: CanvasRenderingContext2D, color: string, density: number): CanvasPattern {
  const key = `${color}|${density}`;
  let p = patterns.get(key);
  if (p) return p;
  const cv = document.createElement('canvas');
  cv.width = cv.height = 2;
  const g = cv.getContext('2d')!;
  g.fillStyle = color;
  // 2×2 ordered cells: 1, 2 or 3 of the 4 pixels set.
  const cells: Pt[] = [[0, 0], [1, 1], [1, 0], [0, 1]];
  const n = density <= 0.3 ? 1 : density <= 0.6 ? 2 : 3;
  for (let i = 0; i < n; i++) g.fillRect(cells[i][0], cells[i][1], 1, 1);
  p = c.createPattern(cv, 'repeat')!;
  patterns.set(key, p);
  return p;
}

/**
 * Fill a shape with hard bands of colour along an axis (from x0,y0 to x1,y1),
 * with a dithered seam where one band meets the next: the painted-pixel way of
 * shading a form. `at` gives where each band starts (0..1), defaulting to even steps.
 */
export function bands(P: Painter, shape: Path2D, x0: number, y0: number, x1: number, y1: number, colors: string[], at?: number[], seam = 3): void {
  const c = P.ctx;
  const ax = P.X(x0);
  const ay = P.Y(y0);
  const dx = P.X(x1) - ax;
  const dy = P.Y(y1) - ay;
  const L = Math.hypot(dx, dy) || 1;
  const cs = dx / L;
  const sn = dy / L;
  const n = colors.length;
  const starts = at ?? colors.map((_, i) => i / n);
  const BIG = 6000;
  const w = Math.max(1, seam * P.kx);
  c.save();
  c.clip(shape);
  const band = (t0: number, t1: number, style: string | CanvasPattern) => {
    c.setTransform(cs, sn, -sn, cs, ax, ay);
    c.beginPath();
    c.rect(t0, -BIG, t1 - t0, 2 * BIG);
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.fillStyle = style;
    c.fill();
  };
  for (let i = 0; i < n; i++) {
    const t0 = i === 0 ? -BIG : starts[i] * L;
    const t1 = i === n - 1 ? BIG : starts[i + 1] * L;
    band(t0, t1, colors[i]);
  }
  // Seams: the next band's colour dithered back into this one, then this one's forward.
  for (let i = 1; i < n; i++) {
    const s = starts[i] * L;
    band(s - w, s, dither(c, colors[i], 0.5));
    band(s - 2 * w, s - w, dither(c, colors[i], 0.25));
    band(s, s + w, dither(c, colors[i - 1], 0.25));
  }
  c.restore();
}

/** Bands in rings around a point (an ellipse rx × ry): rounded forms, lit at the centre. */
export function rings(P: Painter, shape: Path2D, cx: number, cy: number, rx: number, ry: number, colors: string[], at?: number[], seam = 3): void {
  const c = P.ctx;
  const n = colors.length;
  const starts = at ?? colors.map((_, i) => i / n);
  const w = seam * P.kx;
  const X = P.X(cx);
  const Y = P.Y(cy);
  const RX = rx * P.kx;
  const RY = ry * P.ky;
  c.save();
  c.clip(shape);
  c.fillStyle = colors[n - 1];
  c.fillRect(0, 0, P.canvas.width, P.canvas.height);
  const ell = (k: number) => {
    const p = new Path2D();
    p.ellipse(X, Y, Math.max(0.5, RX * k), Math.max(0.5, RY * k), 0, 0, Math.PI * 2);
    return p;
  };
  for (let i = n - 2; i >= 0; i--) {
    const k = starts[i + 1];
    // A dithered ring just outside the band's edge, then the band itself.
    const outer = ell(k + w / RX);
    c.fillStyle = dither(c, colors[i], 0.25);
    c.fill(outer);
    c.fillStyle = colors[i];
    c.fill(ell(k));
    c.fillStyle = dither(c, colors[i + 1], 0.25);
    const inner = new Path2D();
    inner.addPath(ell(k));
    inner.addPath(ell(Math.max(0.01, k - w / RX)));
    c.fill(inner, 'evenodd');
  }
  c.restore();
}

/** Scattered single pixels of a colour inside a shape (fabric flecks, grain, dust). */
export function specks(P: Painter, shape: Path2D, color: string, density: number, seed: number, size = 1): void {
  const c = P.ctx;
  const b = boundsOf(P, shape);
  if (!b) return;
  c.save();
  c.clip(shape);
  c.fillStyle = color;
  let s = seed >>> 0 || 1;
  const rnd = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  const n = Math.floor(((b[2] - b[0]) * (b[3] - b[1]) * density) / (size * size));
  const px = Math.max(1, Math.round(size * P.kx));
  for (let i = 0; i < n; i++) c.fillRect(Math.floor(b[0] + rnd() * (b[2] - b[0])), Math.floor(b[1] + rnd() * (b[3] - b[1])), px, px);
  c.restore();
}

// Bounds of shapes we know the points of; Path2D has no bounds, so callers register them.
const known = new WeakMap<Path2D, [number, number, number, number]>();
function boundsOf(P: Painter, p: Path2D): [number, number, number, number] | undefined {
  return known.get(p) ?? [0, 0, P.canvas.width, P.canvas.height];
}

/** A path with its bounds remembered (so specks stay inside a small box). */
export function poly(P: Painter, pts: Pt[], smooth = false, tension = 0.5): Path2D {
  const p = smooth ? P.blob(pts, true, tension) : P.path(pts);
  const xs = pts.map((q) => P.X(q[0]));
  const ys = pts.map((q) => P.Y(q[1]));
  known.set(p, [Math.min(...xs) - 2, Math.min(...ys) - 2, Math.max(...xs) + 2, Math.max(...ys) + 2]);
  return p;
}

/** An open stroke through points, straight or smooth. */
export function line(P: Painter, pts: Pt[], color: string, width = 1, alpha = 1, smooth = false): void {
  P.stroke(smooth ? P.blob(pts, false) : P.path(pts, false), color, width, alpha);
}

/** A rounded rectangle (reference coordinates). */
export function rrect(P: Painter, x: number, y: number, w: number, h: number, r: number): Path2D {
  const p = new Path2D();
  p.roundRect(P.X(x), P.Y(y), w * P.kx, h * P.ky, r * P.kx);
  known.set(p, [P.X(x) - 2, P.Y(y) - 2, P.X(x + w) + 2, P.Y(y + h) + 2]);
  return p;
}

/** An ellipse (reference coordinates), optionally turned. */
export function oval(P: Painter, cx: number, cy: number, rx: number, ry: number, rot = 0): Path2D {
  const p = new Path2D();
  p.ellipse(P.X(cx), P.Y(cy), rx * P.kx, ry * P.ky, rot, 0, Math.PI * 2);
  const r = Math.max(rx, ry);
  known.set(p, [P.X(cx - r) - 2, P.Y(cy - r) - 2, P.X(cx + r) + 2, P.Y(cy + r) + 2]);
  return p;
}

/** Inside a shape, do some drawing (clipped). */
export function within(P: Painter, shape: Path2D, draw: () => void): void {
  P.ctx.save();
  P.ctx.clip(shape);
  draw();
  P.ctx.restore();
}

/** A point along a segment. */
export const lerpPt = (a: Pt, b: Pt, t: number): Pt => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

/** A line offset sideways from a polyline (positive = to the right of travel, y down). */
export function offset(pts: Pt[], d: number): Pt[] {
  return pts.map((p, i) => {
    const a = pts[Math.max(0, i - 1)];
    const b = pts[Math.min(pts.length - 1, i + 1)];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const L = Math.hypot(dx, dy) || 1;
    return [p[0] - (dy / L) * d, p[1] + (dx / L) * d] as Pt;
  });
}

/** A polyline smoothed through its points (Catmull-Rom), sampled densely: offset it without loops. */
export function smoothPts(pts: Pt[], per = 12): Pt[] {
  const out: Pt[] = [];
  const n = pts.length;
  const get = (i: number) => pts[Math.max(0, Math.min(n - 1, i))];
  for (let i = 0; i < n - 1; i++) {
    const p0 = get(i - 1);
    const p1 = get(i);
    const p2 = get(i + 1);
    const p3 = get(i + 2);
    for (let k = 0; k < per; k++) {
      const t = k / per;
      const t2 = t * t;
      const t3 = t2 * t;
      const f = (a: number, b: number, c: number, d: number) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]);
    }
  }
  out.push(pts[n - 1]);
  return out;
}
