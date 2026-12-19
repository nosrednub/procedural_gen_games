// What every bridge style builds with: the frame (x along the road from the
// middle of the bridge, y up, deck top at 0, z across with the passenger side
// positive), the meshes by material, which strip owns which piece, and the
// parts they all share (abutments, piers, railings).
//
// A style is a function `(b: B) => BridgeGuide`: it builds its pieces and says
// where the child's hand line runs on it (the same members it drew).
import * as THREE from 'three';
import { RNG } from '../../engine/rng';
import { ROAD, WATER, Crossing, Route } from './route';
import { Geo } from './crossings-geo';
import { K, W } from './crossings-paint';

export const Z = new THREE.Vector3(0, 0, 1);
export const X = new THREE.Vector3(1, 0, 0);
export const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** The edges of the paved deck: road, shoulder, and a kerb either side. */
export const DECK = { z0: ROAD.far - 1.0, z1: ROAD.shoulder + 0.3 };

/** The line the hand follows on a bridge: local x -> height, at a fixed z (null where there is none). */
export interface BridgeGuide {
  z: number;
  y(x: number): number | null;
  /** A change of line with x (the stays' zig-zag): extent to search, defaults to the whole bridge. */
  from?: number;
  to?: number;
}

export interface Style {
  name: string;
  /** Speed limit over the bridge, m/s. */
  limit: number;
  /** A warning sign before it. */
  warn?: boolean;
  build(b: B): BridgeGuide;
}

export class B {
  readonly main = new Geo(); // steel that casts shadows
  readonly fine = new Geo(); // thin steel: railings, plates
  readonly conc = new Geo();
  readonly stone = new Geo();
  readonly wood = new Geo();
  readonly dark = new Geo();
  readonly rail = new Geo(); // galvanised guard rails
  readonly half: number;
  readonly length: number;
  readonly zR: number;
  readonly zL: number;
  readonly nSpans: number;
  private memo = new Map<number, number>();

  constructor(
    readonly r: Route,
    readonly c: Crossing,
    readonly rng: RNG,
    readonly far: boolean,
    private s0: number,
    private s1: number,
  ) {
    this.length = c.s1 - c.s0;
    this.half = this.length / 2;
    this.zR = c.d;
    this.zL = 2 * ROAD.centre - c.d;
    this.nSpans = Math.max(1, Math.round(this.length / c.span));
  }

  /** The strip being built holds road position s. */
  own(s: number): boolean {
    return s >= this.s0 && s < this.s1;
  }
  /** Local x of a road position, and back. */
  x(s: number): number {
    return s - this.c.s;
  }
  sOf(x: number): number {
    return this.c.s + x;
  }
  ownX(x: number): boolean {
    return this.own(this.c.s + x);
  }

  /** Span k's start and end (x). */
  spanX(m: number): number {
    return -this.half + (m * this.length) / this.nSpans;
  }

  /**
   * Call fn for each slice of about `pitch` metres along the bridge (the slices
   * tile it exactly) that this strip owns. `n` is the slice count.
   */
  slices(pitch: number, fn: (xa: number, xb: number, k: number, n: number) => void, from = -this.half, to = this.half): void {
    const n = Math.max(1, Math.round((to - from) / pitch));
    for (let k = 0; k < n; k++) {
      const xa = from + ((to - from) * k) / n;
      const xb = from + ((to - from) * (k + 1)) / n;
      if (this.ownX(xa)) fn(xa, xb, k, n);
    }
  }

  /** Call fn at each span joint (piers, and the two ends) this strip owns. */
  joints(fn: (x: number, m: number, end: boolean) => void): void {
    for (let m = 0; m <= this.nSpans; m++) {
      const x = this.spanX(m);
      if (this.ownX(x)) fn(x, m, m === 0 || m === this.nSpans);
    }
  }

  /** Lowest ground under the bridge's width at x (cached). */
  bottom(x: number): number {
    const k = Math.round(x * 2);
    let y = this.memo.get(k);
    if (y === undefined) {
      y = Infinity;
      for (let d = this.zL - 1; d <= this.zR + 1 + 1e-6; d += 2.5) y = Math.min(y, this.r.groundAt(this.c.s + x, d));
      y = Math.max(WATER - 4, y - 1.5);
      this.memo.set(k, y);
    }
    return y;
  }

  // ---- Shared parts ---------------------------------------------------------------------

  /** A concrete deck slab of thickness t, with the kerb on top. */
  slab(xa: number, xb: number, t = 0.3, z0 = DECK.z0, z1 = DECK.z1): void {
    this.conc.box(xa, xb, -t, 0, z0, z1);
  }

  /** An abutment at the bridge end: a block under the deck, wing walls back into the bank. */
  abutment(x: number, end: -1 | 1, mat: 'conc' | 'stone' = 'conc', z0 = DECK.z0 - 0.6, z1 = DECK.z1 + 0.6, depth = 4): void {
    const g = mat === 'stone' ? this.stone : this.conc;
    const bottom = Math.min(this.bottom(x), -2);
    const xa = x + end * depth;
    g.box(Math.min(x - end * 0.5, xa), Math.max(x - end * 0.5, xa), bottom, -0.02, z0, z1);
    if (this.far) return;
    for (const z of [z1, z0]) {
      const xw = x + end * 12;
      g.box(Math.min(xa, xw), Math.max(xa, xw), bottom + 1, -0.1, z - 0.25, z + 0.25);
    }
  }

  /** A pier: a wall with rounded noses up and down the river, and a cap. */
  pier(x: number, top = -0.85, z0 = DECK.z0 - 0.3, z1 = DECK.z1 + 0.3, w = 0.6, capW = 0.85): void {
    const bottom = this.bottom(x);
    this.conc.box(x - w, x + w, bottom, top, z0, z1);
    this.conc.prism(x, z0, w, bottom, top, 10);
    this.conc.prism(x, z1, w, bottom, top, 10);
    this.conc.box(x - capW, x + capW, top, top + 0.25, z0 - 0.8, z1 + 0.8);
  }

  /** A concrete parapet wall along a side from xa to xb at lateral z (thickness t), height h, with a coping. */
  parapet(xa: number, xb: number, z: number, t = 0.3, h = 0.9): void {
    this.conc.box(xa, xb, 0, h, z - t / 2, z + t / 2);
    this.conc.box(xa, xb, h, h + 0.1, z - t / 2 - 0.05, z + t / 2 + 0.05);
  }

  /** A post-and-pipe-rail bridge rail: posts every `sp`, a top rail and a lower one. */
  postRail(xa: number, xb: number, z: number, h = 1.05, sp = 2): void {
    if (this.far) {
      this.fine.beam(v3(xa, h, z), v3(xb, h, z), Z, 0.09, 0.09, K.plain, K.edge, xa);
      return;
    }
    this.main.beam(v3(xa, h, z), v3(xb, h, z), Z, 0.1, 0.1, K.plain, K.edge, xa);
    this.fine.beam(v3(xa, h * 0.52, z), v3(xb, h * 0.52, z), Z, 0.08, 0.08, K.plain, K.edge, xa);
    for (let p = Math.ceil(xa / sp) * sp; p < xb - 1e-6; p += sp) this.conc.box(p - 0.1, p + 0.1, 0, h - 0.04, z - 0.1, z + 0.1);
  }

  /** A lattice railing (like the pony truss's) on a kerb, from xa to xb. */
  lattice(xa: number, xb: number, z: number): void {
    this.conc.box(xa, xb, 0, 0.2, z - 0.15, z + 0.15);
    this.fine.beam(v3(xa, 0.2 + W.lattice / 2, z), v3(xb, 0.2 + W.lattice / 2, z), Z, W.lattice, 0.03, K.lattice, K.edge, xa);
    this.main.beam(v3(xa, 1.04, z), v3(xb, 1.04, z), Z, 0.08, 0.12, K.plain, K.edge, xa);
  }

  /** A W-beam guard rail on posts, as on the bridge in the photograph: face toward the road (side +1 passenger, -1 other). */
  wbeam(xa: number, xb: number, z: number, side: 1 | -1, h = 0.62): void {
    const zf = z - side * 0.06;
    this.rail.beam(v3(xa, h, zf), v3(xb, h, zf), Z, 0.3, 0.06, K.plain, K.edge, xa);
    // the rolled ridges: two thin lines along the face
    if (!this.far) {
      this.rail.beam(v3(xa, h + 0.07, zf - side * 0.035), v3(xb, h + 0.07, zf - side * 0.035), Z, 0.025, 0.02, K.edge, K.edge, xa);
      this.rail.beam(v3(xa, h - 0.07, zf - side * 0.035), v3(xb, h - 0.07, zf - side * 0.035), Z, 0.025, 0.02, K.edge, K.edge, xa);
      for (let p = Math.ceil(xa / 3.8) * 3.8; p < xb - 1e-6; p += 3.8) this.rail.beam(v3(p, 0, z), v3(p, h + 0.05, z), Z, 0.12, 0.1, K.plain, K.edge, 0);
    }
  }

  /** Built meshes, in the same order as `materials`. */
  groups(): { geo: Geo; shadows: boolean }[] {
    return [
      { geo: this.main, shadows: true },
      { geo: this.fine, shadows: false },
      { geo: this.conc, shadows: true },
      { geo: this.stone, shadows: true },
      { geo: this.wood, shadows: true },
      { geo: this.rail, shadows: false },
      { geo: this.dark, shadows: false },
    ];
  }
}
