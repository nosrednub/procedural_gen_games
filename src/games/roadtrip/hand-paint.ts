// The painting of the child's hand (hand2d.ts builds the shapes): flat, hard-edged
// tones as in the reference (ref/roadtrip/5.webp): a dark contour, a shadow tone, a lit
// plane, a rim of light and a few accents. Two sides: the back of the hand (nails,
// knuckles, tendons) and, turned over, the palm (lighter, pinker skin, creases, pads).
import type { Pt } from './paint';

export interface Skin {
  line: string;
  deep: string;
  shade: string;
  mid: string;
  lit: string;
  high: string;
  rim: string;
  crease: string;
  nail: string;
  nailHi: string;
  web: string;
}
/** The back of the hand and the top of the forearm, re-keyed from the reference's tones. */
export const SKIN: Skin = {
  line: '#5e2a1f',
  deep: '#a95a42',
  shade: '#c9775a',
  mid: '#df946e',
  lit: '#f3b285',
  high: '#fbcda0',
  rim: '#ffe3bf',
  crease: '#b5664c',
  nail: '#f4c4ab',
  nailHi: '#fde6d6',
  web: '#8e4a38',
};
/** The palm and the underside of the fingers and forearm: lighter, pinker, less tanned. */
export const PALM: Skin = {
  line: '#64291f',
  deep: '#b8624d',
  shade: '#d8876b',
  mid: '#eca587',
  lit: '#f9c2a3',
  high: '#ffdcc4',
  rim: '#fff0e2',
  crease: '#b9604f',
  nail: '#f4c4ab',
  nailHi: '#fde6d6',
  web: '#94493a',
};
export const MOON = { rim: '#cfe0ff', high: '#e9c2a8' };

const cache = new Map<number, Skin>();
/** The skin `t` of the way from the back's tones to the palm's (cached in steps). */
export function skinAt(t: number): Skin {
  const q = Math.round(clamp(t, 0, 1) * 24);
  let s = cache.get(q);
  if (!s) {
    const k = q / 24;
    s = {} as Skin;
    for (const key of Object.keys(SKIN) as (keyof Skin)[]) s[key] = mix(SKIN[key], PALM[key], k);
    cache.set(q, s);
  }
  return s;
}

export type Part = { path: Path2D; c: Pt[]; w: number[]; bend: number };

/** A finger's outline: both sides of its joints, a rounded tip; the root reaches back under the palm. */
export function capsule(c: Pt[], w: number[]): Path2D {
  const n = c.length;
  const left: Pt[] = [];
  const right: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const a = c[Math.max(0, i - 1)];
    const b = c[Math.min(n - 1, i + 1)];
    const d = norm([b[0] - a[0], b[1] - a[1]]);
    const hw = w[i] / 2;
    left.push([c[i][0] - d[1] * hw, c[i][1] + d[0] * hw]);
    right.push([c[i][0] + d[1] * hw, c[i][1] - d[0] * hw]);
  }
  const d = norm([c[n - 1][0] - c[n - 2][0], c[n - 1][1] - c[n - 2][1]]);
  const r = w[n - 1] / 2;
  const tip = c[n - 1];
  const cap: Pt[] = [
    [tip[0] + d[0] * r * 0.55 - d[1] * r * 0.85, tip[1] + d[1] * r * 0.55 + d[0] * r * 0.85],
    [tip[0] + d[0] * r * 0.95, tip[1] + d[1] * r * 0.95],
    [tip[0] + d[0] * r * 0.55 + d[1] * r * 0.85, tip[1] + d[1] * r * 0.55 - d[0] * r * 0.85],
  ];
  const d0 = norm([c[1][0] - c[0][0], c[1][1] - c[0][1]]);
  const back: Pt = [c[0][0] - d0[0] * w[0] * 0.6, c[0][1] - d0[1] * w[0] * 0.6];
  return smooth([back, ...left.slice(0, n - 1), cap[0], cap[1], cap[2], ...right.slice(0, n - 1).reverse()]);
}

/** The forearm: tapering toward the wrist (it is close to us), the knob of the wrist bone on its upper edge. */
export function forearm(wrist: Pt, u: Pt, roll = 0) {
  // `n` points to the upper (lit) edge.
  const n: Pt = [u[1], -u[0]];
  const at = (s: number, off: number): Pt => [wrist[0] + u[0] * s + n[0] * off, wrist[1] + u[1] * s + n[1] * off];
  const upper: Pt[] = [];
  const lower: Pt[] = [];
  // Turned over, the wrist's bony knob rolls away and the wrist reads a little narrower.
  const knobK = 4 * (1 - clamp(roll * 1.6, 0, 1));
  for (const s of [-14, 0, 14, 26, 40, 60, 100, 160, 240, 340, 460, 620, 800, 1000]) {
    const knob = knobK * Math.exp(-(((s - 28) / 14) ** 2));
    const sw = clamp(s, 0, 300); // it widens toward us, then stays an arm's width
    upper.push(at(s, 31 + 0.085 * sw + knob));
    lower.push(at(s, -(39 + 0.15 * sw - 2.5 * Math.exp(-(((s - 40) / 20) ** 2)))));
  }
  const path = smooth([...upper, ...lower.reverse()]);
  return { path, upper, lower: lower.reverse(), n, u, wrist };
}
export type Arm = ReturnType<typeof forearm>;

/** The forearm in three tones; `under` (0..1) shows its paler underside as the arm turns over. */
export function paintForearm(c: CanvasRenderingContext2D, arm: Arm, L: Pt, rim: string, under: number): void {
  const { upper, lower } = arm;
  const S = skinAt(under * 0.55);
  const litUp = arm.n[0] * L[0] + arm.n[1] * L[1] >= 0;
  const band = (a: number, b: number, wob = 0) => {
    const pts: Pt[] = [];
    for (let i = 0; i < upper.length; i++) pts.push(lerp(upper[i], lower[i], a + wob * Math.sin(i * 1.3)));
    for (let i = lower.length - 1; i >= 0; i--) pts.push(lerp(upper[i], lower[i], b));
    return smooth(pts);
  };
  c.save();
  c.clip(arm.path);
  c.fillStyle = S.shade;
  c.fill(arm.path);
  c.fillStyle = S.lit;
  c.fill(litUp ? band(-0.2, 0.44, 0.02) : band(0.56, 1.2, 0.02));
  c.fillStyle = S.deep;
  c.fill(litUp ? band(0.74, 1.2, 0.012) : band(-0.2, 0.26, 0.012));
  // Turning over brings the pale inner forearm round into view along the top.
  if (under > 0.05) {
    c.fillStyle = PALM.lit;
    c.globalAlpha = clamp(under * 1.4, 0, 0.85);
    c.fill(band(-0.2, 0.18 + under * 0.22, 0.015));
    c.globalAlpha = 1;
  }
  c.strokeStyle = S.shade;
  c.lineWidth = 3;
  c.beginPath();
  lower.forEach((p, i) => (i ? c.lineTo(...offset(p, arm.n, 3)) : c.moveTo(...offset(p, arm.n, 3))));
  c.stroke();
  c.strokeStyle = rim;
  c.lineWidth = 2.4;
  c.beginPath();
  upper.forEach((p, i) => (i ? c.lineTo(...offset(p, arm.n, -3)) : c.moveTo(...offset(p, arm.n, -3))));
  c.stroke();
  c.fillStyle = S.high;
  c.globalAlpha = 0.55;
  c.fill(litUp ? band(0.1, 0.17, 0.008) : band(0.83, 0.9, 0.008));
  c.globalAlpha = 1;
  c.restore();
}

/**
 * One finger (k 0..3 index..little, -1 the thumb). `palm` paints its underside (pads,
 * joint creases, no nail); otherwise its back, the nail fading as the tip curls under.
 */
export function paintFinger(c: CanvasRenderingContext2D, f: Part, L: Pt, rim: string, k: number, S: Skin, palm: boolean): void {
  const pts = f.c;
  const n = pts.length;
  const dirs = pts.map((_, i) => norm(sub(pts[Math.min(n - 1, i + 1)], pts[Math.max(0, i - 1)])));
  // Normal toward the top of the finger (screen-up side).
  const up = dirs.map((d) => (d[0] > 0 ? ([d[1], -d[0]] as Pt) : ([-d[1], d[0]] as Pt)));
  const facing = up[1][0] * L[0] + up[1][1] * L[1];
  const s = facing >= 0 ? 1 : -1;
  const thumb = k < 0;
  c.save();
  c.clip(f.path);
  c.fillStyle = thumb && !palm ? S.shade : S.mid;
  c.fill(f.path);
  const strip = (frac: number, width: number, colour: string, alpha = 1, from = 0) => {
    c.strokeStyle = colour;
    c.globalAlpha = alpha;
    for (let i = from; i < n - 1; i++) {
      // A joint folded hard back: the band would cut across the finger, so leave it.
      if (up[i][0] * up[i + 1][0] + up[i][1] * up[i + 1][1] < 0.4) continue;
      const w = (f.w[i] + f.w[i + 1]) / 2;
      c.lineWidth = w * width;
      c.beginPath();
      c.moveTo(...offset(pts[i], up[i], s * f.w[i] * frac));
      c.lineTo(...offset(pts[i + 1], up[i + 1], s * f.w[i + 1] * frac));
      c.stroke();
    }
    c.globalAlpha = 1;
  };
  strip(0.28, 0.5, thumb && !palm ? S.mid : S.lit);
  strip(-0.48, 0.34, thumb && !palm ? S.deep : S.shade);
  strip(0.4, 0.09, thumb && !palm ? S.lit : S.high, 0.75);
  strip(0.5, 0.07, rim, 0.9);
  // A curled finger: the far segments turn away from the light.
  if (f.bend > 0.9) {
    c.strokeStyle = S.shade;
    c.globalAlpha = clamp((f.bend - 0.9) / 1.4, 0, 0.7);
    for (let i = 1; i < n - 1; i++) {
      c.lineWidth = f.w[i] * 0.9;
      c.beginPath();
      c.moveTo(...offset(pts[i], dirs[i], 2));
      c.lineTo(...pts[i + 1]);
      c.stroke();
    }
    c.globalAlpha = 1;
  }
  c.strokeStyle = S.crease;
  if (palm) {
    // The underside: double creases across each joint, a soft pad at each segment, the round fingertip pad.
    c.lineWidth = 1;
    for (const i of [1, 2]) {
      const p = pts[i];
      const hw = f.w[i] * 0.36;
      for (const o of [-2.2, 1.6]) {
        const q = offset(p, dirs[i], o);
        c.beginPath();
        c.moveTo(...offset(q, up[i], s * hw));
        c.quadraticCurveTo(...offset(offset(q, dirs[i], 1.2), up[i], 0), ...offset(q, up[i], -s * hw));
        c.stroke();
      }
    }
    c.fillStyle = S.high;
    c.globalAlpha = 0.6;
    for (let i = 0; i < n - 1; i++) {
      const m = lerp(pts[i], pts[i + 1], 0.5);
      const len = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
      c.beginPath();
      c.ellipse(...offset(m, up[i], s * f.w[i] * 0.12), len * 0.3, f.w[i] * 0.2, Math.atan2(dirs[i][1], dirs[i][0]), 0, Math.PI * 2);
      c.fill();
    }
    c.globalAlpha = 1;
  } else {
    // Knuckle creases across the back of the middle and last joints.
    c.lineWidth = 1.1;
    for (const i of [1, 2]) {
      const p = pts[i];
      const hw = f.w[i] * 0.22;
      c.beginPath();
      c.moveTo(...offset(offset(p, dirs[i], -1.5), up[i], s * hw));
      c.quadraticCurveTo(...offset(p, up[i], s * hw * 0.2), ...offset(offset(p, dirs[i], -1.5), up[i], -s * hw * 0.6));
      c.stroke();
    }
    // The nail, seen from above, near the tip on the top side: gone once the tip curls under.
    const nailA = clamp(1 - (f.bend - 1.4) / 0.7, 0, 1);
    if (nailA > 0.05) {
      const tip = pts[n - 1];
      const d = dirs[n - 1];
      const nw = f.w[n - 1] * (thumb ? 0.62 : 0.5);
      const nl = f.w[n - 1] * (thumb ? 0.75 : 0.6);
      const ctr = offset(offset(tip, d, -nl * 0.15), up[n - 1], s * f.w[n - 1] * (thumb ? 0.02 : 0.12));
      c.save();
      c.globalAlpha = nailA;
      c.translate(...ctr);
      c.rotate(Math.atan2(d[1], d[0]));
      c.fillStyle = S.nail;
      roundRect(c, -nl / 2, -nw / 2, nl, nw, nw * 0.45);
      c.fill();
      c.strokeStyle = S.crease;
      c.lineWidth = 0.9;
      c.stroke();
      c.fillStyle = S.nailHi;
      roundRect(c, -nl * 0.1, -nw * 0.38 * s, nl * 0.45, nw * 0.22, nw * 0.1);
      c.fill();
      c.restore();
    }
  }
  c.restore();
}

export interface PalmShape {
  palm: Path2D;
  lit: Path2D;
  rot: number;
  place: (p: readonly number[], z?: number) => Pt;
}

/** The back of the hand: lit plane, tendons, knuckles (`knuckle` 0..1 raises them, as in a fist). */
export function paintBack(c: CanvasRenderingContext2D, b: PalmShape, L: Pt, rim: string, S: Skin, knuckle: number): void {
  const place = b.place;
  c.save();
  c.clip(b.palm);
  c.fillStyle = S.mid;
  c.fill(b.palm);
  c.fillStyle = S.shade;
  c.fill(smooth([[600, 470], [640, 486], [690, 540], [720, 580], [600, 600]].map((p) => place(p))));
  c.fillStyle = S.lit;
  c.fill(b.lit);
  c.fillStyle = S.high;
  c.fill(smooth([[676, 446], [702, 446], [736, 494], [756, 526], [736, 520], [704, 486], [680, 458]].map((p) => place(p))));
  // Tendons fanning from the wrist to the knuckles: faint light ridges, sharper in a fist.
  c.strokeStyle = S.high;
  c.lineWidth = 3;
  c.globalAlpha = 0.35 + 0.3 * knuckle;
  for (const [x, y] of [[652, 447], [672, 442], [694, 446]] as Pt[]) {
    const a = place([x + 9, y + 6]);
    const m = place([x + 22, y + 20]);
    const e = place([x + 34 - (x - 670) * 0.3, y + 42]);
    c.beginPath();
    c.moveTo(...a);
    c.quadraticCurveTo(...m, ...e);
    c.stroke();
  }
  c.globalAlpha = 1;
  // Knuckles: a highlight on each, and in a fist the hollows between them in shadow.
  const K: [number, number, number][] = [[630, 453, 6], [649, 443, 6], [670, 438, 5.5], [694, 443, 5]];
  if (knuckle > 0.05) {
    c.fillStyle = S.shade;
    c.globalAlpha = clamp(knuckle, 0, 1) * 0.8;
    for (let i = 0; i < K.length - 1; i++) {
      const p = place([(K[i][0] + K[i + 1][0]) / 2 + 3, (K[i][1] + K[i + 1][1]) / 2 + 3]);
      c.beginPath();
      c.ellipse(p[0], p[1], 3.2, 6, b.rot + 0.9, 0, Math.PI * 2);
      c.fill();
    }
    c.globalAlpha = 1;
  }
  for (const [x, y, r] of K) {
    const p = place([x + 4, y + 1]);
    const g = 1 + knuckle * 0.6;
    c.fillStyle = S.high;
    c.globalAlpha = 0.55 + 0.35 * knuckle;
    c.beginPath();
    c.ellipse(p[0] + L[0] * 1.5, p[1] + L[1] * 1.5, r * 0.75 * g, r * 0.45 * g, b.rot + 0.5, 0, Math.PI * 2);
    c.fill();
    if (knuckle > 0.3) {
      c.fillStyle = rim;
      c.globalAlpha = (knuckle - 0.3) * 0.9;
      c.beginPath();
      c.ellipse(p[0] + L[0] * 2.5, p[1] + L[1] * 2.5, r * 0.35, r * 0.2, b.rot + 0.5, 0, Math.PI * 2);
      c.fill();
    }
    c.globalAlpha = 1;
  }
  c.fillStyle = S.shade;
  c.fill(smooth([[606, 470], [626, 470], [632, 500], [646, 528], [622, 520]].map((p) => place(p))));
  c.strokeStyle = S.crease;
  c.lineWidth = 1.4;
  c.beginPath();
  c.moveTo(...place([630, 506]));
  c.quadraticCurveTo(...place([646, 524]), ...place([662, 548]));
  c.stroke();
  c.strokeStyle = rim;
  c.lineWidth = 2.4;
  c.beginPath();
  c.moveTo(...place([694, 443]));
  for (const p of [[710, 456], [728, 478], [748, 504], [768, 530]] as Pt[]) c.lineTo(...place(p));
  c.stroke();
  c.restore();
}

/** The palm, turned up to the sky: cupped, the mounds at the base of the thumb and the little finger, the creases. */
export function paintPalm(c: CanvasRenderingContext2D, b: PalmShape, rim: string, S: Skin, cup: number): void {
  const place = b.place;
  c.save();
  c.clip(b.palm);
  c.fillStyle = S.lit;
  c.fill(b.palm);
  // The hollow of the palm, a little shaded when cupped.
  c.fillStyle = S.mid;
  c.fill(smooth([[640, 462], [690, 452], [728, 490], [720, 530], [672, 532], [640, 500]].map((p) => place(p))));
  c.fillStyle = S.shade;
  c.globalAlpha = clamp(cup * 1.5, 0, 0.6);
  c.fill(smooth([[656, 474], [690, 466], [712, 494], [700, 518], [668, 512]].map((p) => place(p))));
  c.globalAlpha = 1;
  // The mound at the base of the thumb (thenar), rounded and catching the light.
  c.fillStyle = S.high;
  c.fill(smooth([[622, 500], [642, 500], [672, 530], [700, 560], [668, 566], [636, 540]].map((p) => place(p))));
  // The heel of the hand at the little-finger edge.
  c.fillStyle = S.high;
  c.globalAlpha = 0.7;
  c.fill(smooth([[716, 470], [744, 498], [764, 530], [748, 536], [726, 506]].map((p) => place(p))));
  c.globalAlpha = 1;
  // The creases: heart, head and life lines, soft.
  c.strokeStyle = S.crease;
  c.globalAlpha = 0.6;
  c.lineWidth = 1.3;
  const line = (pts: Pt[]) => {
    c.beginPath();
    c.moveTo(...place(pts[0]));
    for (let i = 1; i < pts.length - 1; i += 2) c.quadraticCurveTo(...place(pts[i]), ...place(pts[i + 1]));
    c.stroke();
  };
  line([[708, 456], [680, 466], [654, 462]]);
  line([[628, 482], [664, 492], [716, 498]]);
  line([[626, 488], [648, 524], [690, 556]]);
  c.lineWidth = 1;
  line([[672, 520], [700, 524], [724, 520]]);
  // The creases at the roots of the fingers.
  c.globalAlpha = 0.35;
  line([[636, 458], [660, 452], [690, 448]]);
  c.globalAlpha = 1;
  // A rim of light on the edge facing the sky.
  c.strokeStyle = rim;
  c.lineWidth = 2.2;
  c.beginPath();
  c.moveTo(...place([694, 443]));
  for (const p of [[710, 456], [728, 478], [748, 504], [768, 530]] as Pt[]) c.lineTo(...place(p));
  c.stroke();
  c.restore();
}

/** A finger's shadow on what's already painted behind it. */
export function castShadow(c: CanvasRenderingContext2D, p: Path2D, off: Pt, S: Skin): void {
  c.save();
  c.globalCompositeOperation = 'source-atop';
  c.translate(off[0], off[1]);
  c.fillStyle = S.web;
  c.globalAlpha = 0.45;
  c.fill(p);
  c.restore();
}

/** Bands of rows (overlay pixels) and the span the figure covers in each: the hand's box, and the forearm's two edges. */
export function spans(hand: Pt[], arm: Arm, kx: number, ky: number, W: number, H: number): [number, number, number, number][] {
  const M = 14;
  let hx0 = 1e9;
  let hy0 = 1e9;
  let hx1 = -1e9;
  let hy1 = -1e9;
  for (const p of hand) (hx0 = Math.min(hx0, p[0])), (hy0 = Math.min(hy0, p[1])), (hx1 = Math.max(hx1, p[0])), (hy1 = Math.max(hy1, p[1]));
  hx0 -= 34;
  hy0 -= 34;
  hx1 += 34;
  hy1 += 34;
  const segs: [Pt, Pt][] = [];
  for (const e of [arm.upper, arm.lower]) for (let i = 1; i < e.length; i++) segs.push([e[i - 1], e[i]]);
  let top = hy0;
  for (const p of arm.upper) top = Math.min(top, p[1]);
  for (const p of arm.lower) top = Math.min(top, p[1]);
  const out: [number, number, number, number][] = [];
  const band = Math.max(8, Math.round(32 * ky));
  for (let y = clamp(Math.floor(top * ky), 0, H); y < H; y += band) {
    const ya = y / ky - M;
    const yb = (y + band) / ky + M;
    let lo = 1e9;
    let hi = -1e9;
    if (yb >= hy0 && ya <= hy1) (lo = hx0), (hi = hx1);
    for (const [a, b] of segs) {
      const y0 = Math.min(a[1], b[1]);
      const y1 = Math.max(a[1], b[1]);
      if (y1 < ya || y0 > yb) continue;
      const xAt = (yy: number) => (b[1] === a[1] ? a[0] : a[0] + ((b[0] - a[0]) * (yy - a[1])) / (b[1] - a[1]));
      const xa = xAt(clamp(ya, y0, y1));
      const xb = xAt(clamp(yb, y0, y1));
      (lo = Math.min(lo, xa, xb)), (hi = Math.max(hi, xa, xb));
    }
    if (hi < lo) continue;
    const x0 = clamp(Math.floor((lo - M) * kx), 0, W);
    const x1 = clamp(Math.ceil((hi + M) * kx), 0, W);
    const h = Math.min(band, H - y);
    if (x1 > x0 && h > 0) out.push([x0, y, x1 - x0, h]);
  }
  return out;
}

// ---- Small geometry ----
export function smooth(pts: Pt[], k = 1 / 6): Path2D {
  const p = new Path2D();
  const n = pts.length;
  const get = (i: number) => pts[(i + n) % n];
  p.moveTo(...pts[0]);
  for (let i = 0; i < n; i++) {
    const p0 = get(i - 1);
    const p1 = get(i);
    const p2 = get(i + 1);
    const p3 = get(i + 2);
    p.bezierCurveTo(p1[0] + (p2[0] - p0[0]) * k, p1[1] + (p2[1] - p0[1]) * k, p2[0] - (p3[0] - p1[0]) * k, p2[1] - (p3[1] - p1[1]) * k, p2[0], p2[1]);
  }
  p.closePath();
  return p;
}
function roundRect(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}
/** Blend two #rrggbb colours. */
export function mix(a: string, b: string, t: number): string {
  const pa = parseInt(a.slice(1), 16);
  const pb = parseInt(b.slice(1), 16);
  let out = '#';
  for (const sh of [16, 8, 0]) {
    const v = Math.round(((pa >> sh) & 255) * (1 - t) + ((pb >> sh) & 255) * t);
    out += v.toString(16).padStart(2, '0');
  }
  return out;
}
export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
export const sub = (a: Pt, b: Pt): Pt => [a[0] - b[0], a[1] - b[1]];
export const lerp = (a: Pt, b: Pt, t: number): Pt => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
export const offset = (p: Pt, d: Pt, k: number): Pt => [p[0] + d[0] * k, p[1] + d[1] * k];
export function norm(v: Pt): Pt {
  const l = Math.hypot(v[0], v[1]) || 1;
  return [v[0] / l, v[1] / l];
}
