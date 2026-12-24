// What the cars that aren't the family wagon are made with (car-round.ts, car-camper.ts; fetched with
// them): smooth surfaces for wings, lamps and hubs outside, and inside the dyes that turn the wagon's
// painted tones into another cloth, metal or wood, step for step, so the light on them stays as painted.
import { PGeo, SK } from './traffic-geo';
import { Painter, type Pt } from './paint';
import { bands, line, poly, oval, onFaceOval } from './cabin-kit';
import { onDoor } from './cabin-geom';

export const CHROME = 0xd0d4d8;
export const CREAM = 0xe9e1cb;

type V = [number, number, number];
const sub = (a: number[], b: number[]) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (u: number[], v: number[]) => [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** A smooth surface f(u, v), u and v from 0 to 1, facing away from `from(u, v)` (a point inside it). */
export function surf(g: PGeo, nu: number, nv: number, f: (u: number, v: number) => V, from: (u: number, v: number) => V, color: number, kind: number): void {
  const N = (u: number, v: number): number[] => {
    const e = 0.004;
    const n = cross(sub(f(Math.min(1, u + e), v), f(Math.max(0, u - e), v)), sub(f(u, Math.min(1, v + e)), f(u, Math.max(0, v - e))));
    const out = sub(f(u, v), from(u, v));
    const l = Math.hypot(n[0], n[1], n[2]);
    // (At a pole the surface has no direction of its own: straight out.)
    if (l < 1e-9) return out.map((x) => x / (Math.hypot(out[0], out[1], out[2]) || 1));
    const s = dot(n, out) < 0 ? -1 / l : 1 / l;
    return n.map((x) => x * s);
  };
  for (let i = 0; i < nu; i++)
    for (let j = 0; j < nv; j++) {
      const at = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]].map(([a, b]) => [a / nu, b / nv]);
      const p = at.map(([u, v]) => f(u, v));
      const n = at.map(([u, v]) => N(u, v));
      const flat = cross(sub(p[2], p[0]), sub(p[3], p[1]));
      const flip = dot(flat, n[0]) + dot(flat, n[2]) < 0;
      g.quadN(flip ? [p[0], p[3], p[2], p[1]] : p, flip ? [n[0], n[3], n[2], n[1]] : n, color, kind);
    }
}

/** A dome of radius r standing h out from `c` along an axis (0 x, 2 z), toward `dir`: a lamp's lens, a hub cap. */
export function dome(g: PGeo, c: V, axis: 0 | 2, dir: 1 | -1, r: number, h: number, color: number, kind: number, n = 14, ry = r): void {
  surf(
    g, n, 4,
    (u, v) => {
      const a = u * Math.PI * 2;
      const b = (v * Math.PI) / 2;
      const [p, q, o] = [Math.cos(a) * r * Math.sin(b), Math.sin(a) * ry * Math.sin(b), dir * h * Math.cos(b)];
      return axis === 0 ? [c[0] + o, c[1] + q, c[2] + p] : [c[0] + p, c[1] + q, c[2] + o];
    },
    () => (axis === 0 ? [c[0] - dir * r, c[1], c[2]] : [c[0], c[1], c[2] - dir * r]),
    color, kind,
  );
}

/** A round rod along points. */
export function rod(g: PGeo, pts: V[], r: number, color: number, kind: number, sides = 6): void {
  for (let i = 0; i + 1 < pts.length; i++) {
    const [a, b] = [pts[i], pts[i + 1]];
    const t = sub(b, a);
    const up = Math.abs(t[1]) > 0.9 * Math.hypot(t[0], t[1], t[2]) ? [1, 0, 0] : [0, 1, 0];
    const u = cross(t, up);
    const v = cross(t, u);
    const nu = u.map((x) => x / Math.hypot(u[0], u[1], u[2]));
    const nv = v.map((x) => x / Math.hypot(v[0], v[1], v[2]));
    surf(
      g, sides, 1,
      (k, l) => {
        const w = k * Math.PI * 2;
        return [0, 1, 2].map((d) => a[d] + t[d] * l + (nu[d] * Math.cos(w) + nv[d] * Math.sin(w)) * r) as V;
      },
      (_, l) => [0, 1, 2].map((d) => a[d] + t[d] * l) as V,
      color, kind,
    );
  }
}

// ---- Inside ----

const rgb = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
const css = (c: number[]) => `#${c.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('')}`;
export const hexOf = (c: number) => `#${c.toString(16).padStart(6, '0')}`;
export type Dye = (c: string) => string;
/**
 * Another material, by lightness: the painting's tones from l0 (dark) to l1 (lit) become `stops`, evenly
 * spread. What is darker than `ink` stays (outlines, rubber, what is inside things).
 */
export function dye(stops: string[], l0 = 0.2, l1 = 0.68, ink = 0.17): Dye {
  const S = stops.map(rgb);
  const seen = new Map<string, string>();
  return (c) => {
    let to = seen.get(c);
    if (to) return to;
    const [r, g, b] = rgb(c);
    const l = (0.3 * r + 0.59 * g + 0.11 * b) / 255;
    if (l < ink) to = c;
    else {
      const t = Math.max(0, Math.min(1, (l - l0) / (l1 - l0))) * (S.length - 1);
      const i = Math.min(S.length - 2, Math.floor(t));
      to = css(S[i].map((v, k) => v + (S[i + 1][k] - v) * (t - i)));
    }
    seen.set(c, to);
    return to;
  };
}
/** A colour toward black (k < 1) or white (k > 1). */
export const shade = (c: string, k: number) => css(rgb(c).map((v) => (k <= 1 ? v * k : v + (255 - v) * (k - 1))));
/** The car's own paint, on metal inside it. */
const paints = new Map<string, Dye>();
export function painted(paint: number, l0 = 0.12, l1 = 0.6): Dye {
  const key = `${paint}|${l0}|${l1}`;
  let d = paints.get(key);
  const p = hexOf(paint);
  if (!d) paints.set(key, (d = dye([shade(p, 0.5), shade(p, 0.78), p, shade(p, 1.28), shade(p, 1.6)], l0, l1, 0.095)));
  return d;
}
/** The same for a number (cabin-lower.ts). */
export const dyeNum = (d: Dye, c: number) => parseInt(d(hexOf(c)).slice(1), 16);

/** The window's winder on the rear door: a plate, its crank forward and down, and the knob to hold (where the wagon has its speaker). */
export function winder(P: Painter, knob: string[]): void {
  const f = (u: number, v: number, i = 0): Pt => onDoor(-0.29 + u, 0.872 + v, i);
  const disc = (u: number, v: number, r: number, i: number) => poly(P, onFaceOval((a, b) => f(a, b, i), u, v, r, r * 0.95, 22));
  P.fill(poly(P, onFaceOval((a, b) => f(a, b), 0.004, -0.008, 0.044, 0.04, 22)), 'rgba(20,12,8,0.4)');
  const plate = disc(0, 0, 0.038, 0.004);
  bands(P, plate, ...f(0, 0.036), ...f(0, -0.036), ['#f4f2ec', '#c9c6bf', '#8c8983', '#b5b2ab'], [0, 0.3, 0.62, 0.86], 1);
  P.stroke(plate, '#1a1512', 1.6);
  const e: Pt = [0.088, -0.036];
  const n = [e[1], -e[0]].map((v) => v / Math.hypot(...e));
  const at = (t: number, w: number): Pt => f(e[0] * t + n[0] * w, e[1] * t + n[1] * w, 0.022);
  const arm = poly(P, [at(-0.1, 0.012), at(1.05, 0.007), at(1.05, -0.007), at(-0.1, -0.012)]);
  bands(P, arm, ...at(0.5, -0.012), ...at(0.5, 0.012), ['#fbf9f4', '#c9c6bf', '#77746f'], [0, 0.35, 0.7], 1);
  P.stroke(arm, '#1a1512', 1.5);
  const cap = disc(0, 0, 0.014, 0.026);
  P.fill(cap, '#dedbd4');
  P.stroke(cap, '#1a1512', 1.3);
  const [x, y] = f(e[0], e[1], 0.045);
  const s = Math.abs(f(0.016, 0)[0] - f(-0.016, 0)[0]) / 2;
  const k = oval(P, x, y, s * 1.15, s * 1.15);
  bands(P, k, x + s, y - s, x - s, y + s, knob, [0, 0.35, 0.72], 1);
  P.stroke(k, '#1a1512', 1.7);
  line(P, [[x + s * 0.2, y - s * 0.6], [x + s * 0.55, y - s * 0.25]], '#ffffff', 1.8, 0.8);
}
