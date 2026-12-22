// The birds as small 3D birds, in the same hand-made style as the ground animals (beast-*.ts):
// each shape (a songbird, a swallow, a crow, a goose, a gull, a hawk, an owl, a duck, a heron, a
// roadrunner, a bat) one lofted mesh, built once, drawn instanced (one draw call per shape).
//
// A bird is posed in the vertex shader from a few numbers of its own, so a murmuration of a
// hundred and fifty costs no more than its instances: the wings beat (flap at the shoulder, the
// outer wing lagging at the wrist), fold along the back when it sits, the head turns, pecks and
// stretches out on its neck (a heron's strike), the tail cocks, the legs swing as it walks and
// tuck back (or trail, a heron's) in flight. Where it is and which way it faces, pitches and
// banks is its instance matrix; its colours are a palette row (a drake and a duck share a shape).
// A heron folds its neck into an S to fly (or hunched at rest), its legs and toes trailing; a
// bird standing keeps its legs upright however its body leans. Each shape has a light mesh too,
// for birds only a few pixels long on screen (a far flock), drawn in a second instanced mesh.
//
// Model space as the animals: x forward, y up, z to the bird's right; the origin in the middle
// of the body. Feet `stand` metres below it (perching, the caller's point is the feet: see `y`).
import * as THREE from 'three';
import { Builder, Ring } from './beast-geo';
import { floraU } from './flora-mat';
import { beastU } from './beast-mesh';

// ---- Parts (the "bone" of each vertex) and regions -----------------------------------------------

const BODY = 0;
const HEAD = 1;
const WING_LI = 2;
const WING_LO = 3;
const WING_RI = 4;
const WING_RO = 5;
const TAIL = 6;
const LEG_L = 7;
const LEG_R = 8;
const NECK = 9;

const G = { BACK: 0, BELLY: 1, HEAD: 2, WING: 3, TIP: 4, TAIL: 5, BILL: 6, LEG: 7, EYE: 8, CHEST: 9, MARK: 10 } as const;
const NG = 11;

// ---- Shapes ---------------------------------------------------------------------------------------

interface BirdSpec {
  /** Its shape's name (set when built). */
  name?: string;
  /** Body length (without the tail), depth, width (metres). */
  L: number;
  D: number;
  W: number;
  head: number;
  /** Neck: length, angle up from forward, radius. */
  neck: [number, number, number];
  /** Bill: length, depth, droop (radians down); wide (a duck's). */
  bill: [number, number, number, number?];
  /** Tail: length, half width, forked (0..1), droop (radians, - cocked up). */
  tail: [number, number, number, number];
  /** Wing: half span, chord at the root, shape (0 round, 1 pointed, 2 broad and fingered, 3 a bat's membrane). */
  wing: [number, number, number];
  /** Leg: length, radius. */
  leg: [number, number];
  crest?: number;
  /** A white cheek (a goose's chinstrap) or a ring round the neck (a drake's): MARK on the head or neck. */
  cheek?: boolean;
  ring?: boolean;
  /** Its neck held drawn in at rest, out when stretched (a heron's S). */
  neckOut?: number;
  /** Dark flight feathers from this far out along the wing (a heron's): else only the tips. */
  hand?: number;
  /**
   * The neck folded into an S (a heron's in flight, hunched on the bank): the curve from the neck's
   * base as a cubic's three other points (x, y in neck lengths, from the base) and the head's turn (radians).
   */
  tuck?: [number, number, number, number, number, number, number];
}

const SHAPES: Record<string, BirdSpec> = {
  small: { L: 0.11, D: 0.068, W: 0.062, head: 0.027, neck: [0.01, 1.2, 0.02], bill: [0.013, 0.011, 0.1], tail: [0.06, 0.022, 0, 0.12], wing: [0.105, 0.055, 0], leg: [0.03, 0.003], cheek: true },
  swallow: { L: 0.1, D: 0.05, W: 0.05, head: 0.022, neck: [0.005, 1, 0.018], bill: [0.007, 0.007, 0], tail: [0.09, 0.02, 1, 0.04], wing: [0.16, 0.045, 1], leg: [0.012, 0.003] },
  crow: { L: 0.26, D: 0.13, W: 0.12, head: 0.055, neck: [0.02, 1.0, 0.045], bill: [0.06, 0.03, 0.2], tail: [0.16, 0.06, 0, 0.1], wing: [0.42, 0.16, 2], leg: [0.08, 0.008] },
  goose: { L: 0.55, D: 0.28, W: 0.26, head: 0.06, neck: [0.4, 1.25, 0.045], bill: [0.06, 0.032, 0.12], tail: [0.12, 0.08, 0, 0.05], wing: [0.8, 0.25, 2], leg: [0.16, 0.012], cheek: true },
  gull: { L: 0.32, D: 0.15, W: 0.14, head: 0.055, neck: [0.03, 1.0, 0.045], bill: [0.05, 0.02, 0.1], tail: [0.12, 0.07, 0, 0.05], wing: [0.62, 0.15, 1], leg: [0.12, 0.008] },
  hawk: { L: 0.32, D: 0.17, W: 0.16, head: 0.055, neck: [0.02, 1.0, 0.055], bill: [0.035, 0.03, 0.7], tail: [0.2, 0.09, 0, 0.05], wing: [0.6, 0.24, 2], leg: [0.12, 0.014] },
  owl: { L: 0.24, D: 0.2, W: 0.2, head: 0.1, neck: [0.01, 1.2, 0.08], bill: [0.025, 0.02, 0.9], tail: [0.12, 0.08, 0, 0.05], wing: [0.5, 0.22, 2], leg: [0.09, 0.016] },
  duck: { L: 0.38, D: 0.2, W: 0.22, head: 0.055, neck: [0.13, 1.3, 0.042], bill: [0.06, 0.018, 0.05, 1.6], tail: [0.08, 0.06, 0, -0.35], wing: [0.42, 0.15, 1], leg: [0.06, 0.01], ring: true },
  heron: { L: 0.46, D: 0.15, W: 0.13, head: 0.046, neck: [0.5, 1.15, 0.032], bill: [0.15, 0.024, 0.05], tail: [0.1, 0.06, 0, 0.2], wing: [0.88, 0.3, 2], leg: [0.55, 0.011], crest: 0.07, neckOut: 0.3, tuck: [0.26, -0.05, 0.22, -0.2, 0.06, 0.12, -0.05], hand: 0.5 },
  roadrunner: { L: 0.26, D: 0.12, W: 0.1, head: 0.05, neck: [0.08, 0.9, 0.035], bill: [0.055, 0.016, 0.12], tail: [0.3, 0.05, 0, -0.25], wing: [0.24, 0.1, 0], leg: [0.2, 0.008], crest: 0.045 },
  bat: { L: 0.07, D: 0.045, W: 0.045, head: 0.022, neck: [0.005, 1, 0.02], bill: [0.008, 0.012, 0], tail: [0.0, 0.0, 0, 0], wing: [0.15, 0.08, 3], leg: [0.01, 0.003] },
};

/** Each bird there is: its shape, its palette row, its size against the shape. */
const LOOKS: Record<string, { shape: string; scale: number; pal: Partial<Record<keyof typeof G, string>> }> = {
  sparrow: { shape: 'small', scale: 1, pal: { BACK: '#7a5c42', BELLY: '#d8cdb8', HEAD: '#8a6a50', WING: '#6a4a2e', TIP: '#4a3424', TAIL: '#5a4430', BILL: '#3a2e26', LEG: '#8a7060', CHEST: '#cbbba0', MARK: '#d8cdb8' } },
  swallow: { shape: 'swallow', scale: 1, pal: { BACK: '#22305a', BELLY: '#ece2d0', HEAD: '#22305a', WING: '#1a2442', TIP: '#111830', TAIL: '#18213e', BILL: '#111111', LEG: '#222222', CHEST: '#b04a2c', MARK: '#b04a2c' } },
  starling: { shape: 'small', scale: 1.25, pal: { BACK: '#2c2a36', BELLY: '#3e3a48', HEAD: '#2e2c3a', WING: '#26242e', TIP: '#1a1820', TAIL: '#22202a', BILL: '#e0b840', LEG: '#b0705a', CHEST: '#433e4c', MARK: '#2e2c3a' } },
  dove: { shape: 'small', scale: 1.75, pal: { BACK: '#a29aa2', BELLY: '#c8b0b0', HEAD: '#a29aa2', WING: '#9a908e', TIP: '#5a5456', TAIL: '#7a7270', BILL: '#3a3434', LEG: '#c07070', CHEST: '#d2bcb4', MARK: '#a29aa2' } },
  crow: { shape: 'crow', scale: 1, pal: { BACK: '#24242c', BELLY: '#2a2a32', HEAD: '#22222a', WING: '#1e1e26', TIP: '#141418', TAIL: '#1c1c22', BILL: '#18181c', LEG: '#1a1a1e', CHEST: '#26262e', MARK: '#22222a' } },
  goose: { shape: 'goose', scale: 1, pal: { BACK: '#6e604e', BELLY: '#d8d0c2', HEAD: '#1a1818', WING: '#5e5244', TIP: '#2e2824', TAIL: '#2a2624', BILL: '#1a1818', LEG: '#2a2624', CHEST: '#b8ac98', MARK: '#f0ece4' } },
  gull: { shape: 'gull', scale: 1, pal: { BACK: '#eef0f2', BELLY: '#ffffff', HEAD: '#f6f6f8', WING: '#a6aebb', TIP: '#1e1e22', TAIL: '#e4e6ea', BILL: '#e8c040', LEG: '#d8b890', CHEST: '#ffffff', MARK: '#f6f6f8' } },
  hawk: { shape: 'hawk', scale: 1, pal: { BACK: '#6a4a32', BELLY: '#e2d2b6', HEAD: '#6a4a32', WING: '#5c402c', TIP: '#2a2018', TAIL: '#a8582e', BILL: '#2a2422', LEG: '#d8b040', CHEST: '#d8c4a4', MARK: '#4a3426' } },
  owl: { shape: 'owl', scale: 1, pal: { BACK: '#c8a878', BELLY: '#f0e8dc', HEAD: '#d0b088', WING: '#bc9a6c', TIP: '#8a6a48', TAIL: '#a88a60', BILL: '#d8c8b0', LEG: '#f0e8dc', CHEST: '#f8f4ec', MARK: '#f8f4ec' } },
  mallard: { shape: 'duck', scale: 1, pal: { BACK: '#8e8c86', BELLY: '#c8c6c0', HEAD: '#24603a', WING: '#6a6862', TIP: '#3a3a3a', TAIL: '#1a1a1e', BILL: '#e0c040', LEG: '#e08a30', CHEST: '#7a4a32', MARK: '#f4f4f0' } },
  hen: { shape: 'duck', scale: 0.95, pal: { BACK: '#8a6a48', BELLY: '#b89a74', HEAD: '#8a6c4c', WING: '#6a5038', TIP: '#3e3024', TAIL: '#5a4430', BILL: '#c87a30', LEG: '#e08a30', CHEST: '#9a7a58', MARK: '#8a6c4c' } },
  heron: { shape: 'heron', scale: 1, pal: { BACK: '#8a929c', BELLY: '#d4d8dc', HEAD: '#e8e8ec', WING: '#8c949e', TIP: '#2a2e34', TAIL: '#5a6068', BILL: '#d8b850', LEG: '#8a7a5a', CHEST: '#d4d8dc', MARK: '#1e2024' } },
  egret: { shape: 'heron', scale: 0.82, pal: { BACK: '#f6f6f2', BELLY: '#fafaf8', HEAD: '#f8f8f4', WING: '#f0eee8', TIP: '#e4e2dc', TAIL: '#eeece6', BILL: '#e8c030', LEG: '#2a2a2a', CHEST: '#fafaf8', MARK: '#f8f8f4' } },
  roadrunner: { shape: 'roadrunner', scale: 1, pal: { BACK: '#6a5a40', BELLY: '#d8ccb0', HEAD: '#5a4a36', WING: '#5a4a34', TIP: '#3a3024', TAIL: '#3a3024', BILL: '#2a2420', LEG: '#7a8090', CHEST: '#c8b898', MARK: '#2a2420' } },
  bat: { shape: 'bat', scale: 1, pal: { BACK: '#3a2e28', BELLY: '#4a3c32', HEAD: '#3a2e28', WING: '#2a2220', TIP: '#221c1a', TAIL: '#2a2220', BILL: '#2a2220', LEG: '#2a2220', CHEST: '#4a3c32', MARK: '#2a2220' } },
};
const LOOK_ROW: Record<string, number> = Object.fromEntries(Object.keys(LOOKS).map((k, i) => [k, i]));
/** Every bird there is. */
export const BIRD_LOOKS = Object.keys(LOOKS);

let palTex: THREE.DataTexture | null = null;
function palette(): THREE.DataTexture {
  if (palTex) return palTex;
  const rows = Object.values(LOOKS);
  const data = new Float32Array(NG * rows.length * 4);
  const c = new THREE.Color();
  rows.forEach((l, row) => {
    for (const [name, col] of Object.entries(G) as [keyof typeof G, number][]) {
      c.set(name === 'EYE' ? '#0c0a0a' : (l.pal[name] ?? l.pal.BACK ?? '#808080'));
      data.set([c.r, c.g, c.b, 1], (row * NG + col) * 4);
    }
  });
  palTex = new THREE.DataTexture(data, NG, rows.length, THREE.RGBAFormat, THREE.FloatType);
  palTex.needsUpdate = true;
  return palTex;
}

// ---- Building a shape ----------------------------------------------------------------------------

const v3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const X = v3(1, 0, 0);
const Y = v3(0, 1, 0);

/** Where each shape's joints are (for the shader). */
interface Joints {
  shoulder: THREE.Vector3;
  elbow: number;
  /** How far out from the middle a folded wing lies, and how much shorter it is than spread. */
  foldZ: number;
  foldK: number;
  neckBase: THREE.Vector3;
  neckExt: THREE.Vector3;
  tail: THREE.Vector3;
  hip: THREE.Vector3;
  /** The feet below the body's middle. */
  stand: number;
  /** Length nose to tail (for keeping far birds legible). */
  length: number;
  /** The neck's axis as built (base x, y; angle up; length), and its S when tucked (the cubic's points, metres from the base; the head's turn). */
  neckAx: THREE.Vector4;
  tuck1: THREE.Vector4;
  tuck2: THREE.Vector4;
  /** Leg length. */
  leg: number;
}

type WingKind = 'round' | 'pointed' | 'fingered' | 'owl' | 'bat';
/** Each shape's wing outline: rounded (small birds), pointed (gulls, swallows, ducks, geese), fingered (herons, hawks, crows), broad and round (owls), a bat's. */
const WING_KIND: Record<string, WingKind> = { small: 'round', swallow: 'pointed', crow: 'fingered', goose: 'pointed', gull: 'pointed', hawk: 'fingered', owl: 'owl', duck: 'pointed', heron: 'fingered', roadrunner: 'round', bat: 'bat' };
const FINGERS: Record<string, number> = { crow: 5, hawk: 5, heron: 5 };

/**
 * A wing's outline: its chord at t (0 the shoulder .. 1 the tip, of the half span), where its
 * leading edge is (model x), and how far out the sheet goes before the fingered primaries take over.
 */
function wingOutline(sp: BirdSpec, kind = WING_KIND[sp.name ?? ''] ?? 'round', fingers = FINGERS[sp.name ?? ''] ?? 0) {
  const [, chord] = sp.wing;
  // (A slight scallop of feather ends along the trailing edge.)
  const scallop = (t: number) => 1 - 0.035 * (0.5 + 0.5 * Math.cos(t * Math.PI * 2 * 9)) * Math.min(1, t * 6);
  const end = kind === 'fingered' ? 0.76 : 1;
  let chordAt: (t: number) => number;
  if (kind === 'pointed') chordAt = (t) => chord * ((1 - t) ** 0.8 * 0.92 + 0.06) * scallop(t);
  else if (kind === 'fingered') chordAt = (t) => chord * (1 - 0.32 * (t / end)) * scallop(t);
  else if (kind === 'owl') chordAt = (t) => chord * (1 - 0.12 * t) * Math.sqrt(Math.max(0.04, 1 - Math.max(0, (t - 0.62) / 0.38) ** 2)) * scallop(t);
  else if (kind === 'bat') chordAt = (t) => chord * (1 - 0.3 * t) * Math.sqrt(Math.max(0.05, 1 - t * t * 0.7)) * (1 - 0.18 * Math.abs(Math.sin(t * Math.PI * 3)));
  else chordAt = (t) => chord * (1 - 0.35 * t) * Math.sqrt(Math.max(0.04, 1 - Math.max(0, (t - 0.5) / 0.5) ** 2)) * scallop(t);
  // The leading edge bows forward to the wrist, then sweeps back to the tip (far back for a pointed wing).
  const le = (t: number) => chord * 0.35 - (kind === 'pointed' ? t * t * chord * 1.0 : t * chord * 0.22) + Math.sin(Math.PI * Math.min(1, t * 1.6)) * chord * 0.14 + sp.L * 0.12;
  return { chord: chordAt, le, end, fingers: kind === 'fingered' ? fingers : 0, bat: kind === 'bat' };
}

/** Testing: a bird shape's wing chord near the root and near the tip (metres), and its primaries. */
export function wingChords(shape: string): { root: number; tip: number; fingers: number } {
  const sp = { ...SHAPES[shape], name: shape };
  const o = wingOutline(sp);
  return { root: o.chord(0.1), tip: o.chord(o.end * 0.97), fingers: o.fingers };
}

function buildShape(sp: BirdSpec, lod = 0): { geo: THREE.BufferGeometry; j: Joints } {
  const g = new Builder(lod);
  const { L, D, W } = sp;
  const ring = (p: THREE.Vector3, up: THREE.Vector3, rh: number, rw: number, part: number, w: number, reg: number, belly = 0, bot?: number): Ring => ({ p, up, rh, rw, bot, b0: part, b1: part, w, reg, belly });

  // The body: an egg, fuller at the breast, the back flatter than the belly.
  const prof: [number, number][] = [
    [0, 0.2],
    [0.1, 0.62],
    [0.3, 0.92],
    [0.55, 1.0],
    [0.78, 0.9],
    [0.93, 0.6],
    [1, 0.22],
  ];
  const body: Ring[] = prof.map(([t, k]) => ring(v3(-L / 2 + t * L, (t - 0.5) * D * 0.15, 0), Y, (D / 2) * k * 0.92, (W / 2) * k, BODY, 0, t > 0.6 ? G.CHEST : G.BACK, 1, (D / 2) * k * 1.05));
  g.loft(body, 14, { sub: 1 });

  // The neck and head.
  const [nl, nup, nr] = sp.neck;
  const nb = v3(L * 0.36, D * 0.18, 0);
  const nd = v3(Math.cos(nup), Math.sin(nup), 0);
  const nupv = v3(-Math.sin(nup), Math.cos(nup), 0);
  const hc = nb.clone().addScaledVector(nd, nl + sp.head * 0.55);
  if (nl > 0.03) {
    const nk: Ring[] = [];
    for (const t of [-0.25, 0, 0.25, 0.5, 0.75, 1]) {
      const r = nr * (t < 0 ? 1.6 : 1 + (1 - t) * 0.35);
      nk.push(ring(nb.clone().addScaledVector(nd, nl * t), nupv, r, r * 0.9, t < 0 ? BODY : NECK, Math.max(0, t), sp.ring && Math.abs(t - 0.2) < 0.13 ? G.MARK : t < 0 ? G.CHEST : G.HEAD, 0.3));
    }
    g.loft(nk, 9, { sub: 1 });
  }
  // The head: a ball, a little long; a white cheek; a crest.
  {
    const r = sp.head;
    const rings: Ring[] = [];
    const n = 6;
    for (let i = 0; i <= n; i++) {
      const a = -Math.PI / 2 + (i / n) * Math.PI;
      const k = Math.max(0.06, Math.cos(a));
      rings.push(ring(hc.clone().add(v3(Math.sin(a) * r * 1.12, 0, 0)), Y, r * k, r * k * 0.92, HEAD, 1, sp.cheek && i >= 2 && i <= 4 ? G.HEAD : G.HEAD, 0.5, r * k * (sp.cheek ? 1.05 : 1)));
    }
    g.loft(rings, 10);
    if (sp.cheek) {
      // (A pale patch low on each side of the head.)
      for (const sd of [-1, 1]) g.ball(hc.clone().add(v3(-r * 0.05, -r * 0.3, sd * r * 0.62)), r * 0.42, r * 0.32, r * 0.28, HEAD, G.MARK, 6);
    }
    if (sp.crest) {
      const c = sp.crest;
      g.loft(
        [0, 0.5, 1].map((t) => ring(hc.clone().add(v3(-r * 0.6 - c * t * 0.9, r * 0.55 + c * t * 0.25, 0)), X, r * 0.3 * (1 - t * 0.8), r * 0.12 * (1 - t * 0.6), HEAD, 1, G.MARK)),
        5,
      );
    }
    // Eyes.
    for (const sd of [-1, 1]) g.ball(hc.clone().add(v3(r * 0.35, r * 0.22, sd * r * 0.8)), r * 0.2, r * 0.2, r * 0.14, HEAD, G.EYE, 6);
    // The bill.
    const [bl, bd, bdroop, bwide] = sp.bill;
    if (bl > 0) {
      const bdir = v3(Math.cos(-bdroop), Math.sin(-bdroop), 0);
      const b0 = hc.clone().add(v3(r * 0.85, -r * 0.1, 0));
      const wide = bwide ?? 1;
      g.loft(
        [0, 0.4, 0.8, 1].map((t, k) => ring(b0.clone().addScaledVector(bdir, bl * t), Y, (bd / 2) * [1, 0.75, 0.45, 0.15][k], (bd / 2) * wide * [1, 0.8, 0.6, 0.3][k], HEAD, 1, G.BILL)),
        6,
      );
    }
  }

  // The tail: flat, fanned a little, or a fork of two streamers.
  const [tl, tw, fork, droop] = sp.tail;
  const tr = v3(-L * 0.42, D * 0.05, 0);
  if (tl > 0) {
    const td = v3(-Math.cos(droop), -Math.sin(droop), 0);
    if (fork > 0) {
      for (const sd of [-1, 1])
        g.loft(
          [0, 0.4, 1].map((t, k) => ring(tr.clone().addScaledVector(td, tl * t).add(v3(0, 0, sd * tw * t * 0.9)), Y, 0.004, tw * [0.8, 0.45, 0.12][k], TAIL, 0, G.TAIL)),
          5,
        );
    } else
      g.loft(
        [0, 0.3, 0.7, 1].map((t, k) => ring(tr.clone().addScaledVector(td, tl * t), Y, Math.max(0.004, D * 0.06 * (1 - t)), tw * [0.45, 0.8, 1, 0.9][k], TAIL, 0, G.TAIL, 0.3)),
        8,
      );
  }

  // The wings, spread (the shader folds them): out from the shoulder along z, the chord along x.
  // Each a thin cambered sheet (thick and rounded at the leading edge, thickest at the wrist,
  // thin to the trailing edge, a little scalloped along it), its outline the species' own:
  // rounded, pointed, broad and round (an owl's), or the broad hand ending in separate
  // fingered primaries (a heron's, a hawk's, a crow's). (A bat's: a membrane.)
  const [span, chord] = sp.wing;
  const sh = v3(L * 0.12, D * 0.22, W * 0.3);
  const ol = wingOutline(sp);
  const hand = sp.hand ?? 0.72;
  const NS = g.lod ? 8 : 16;
  const NK = g.lod ? 3 : 5;
  for (const sd of [-1, 1]) {
    const base: number[] = [];
    for (let i = 0; i <= NS; i++) {
      // (Closer together toward the tip, where the outline turns.)
      const t = ol.end * (1 - (1 - i / NS) ** 1.35);
      const c = Math.max(0.004, ol.chord(t));
      const le = ol.le(t);
      const part = sd < 0 ? (t > 0.5 ? WING_LO : WING_LI) : t > 0.5 ? WING_RO : WING_RI;
      const reg = t > hand ? G.TIP : G.WING;
      const thick = chord * 0.075 * (1 - t * 0.6) * (1 + 0.6 * Math.exp(-(((t - 0.42) / 0.13) ** 2))) * (ol.bat ? 0.35 : 1);
      const camber = c * (ol.bat ? 0.05 : 0.07);
      base.push(g.pos.length / 3);
      // Round the section: the top surface front to back, then the underside back to front.
      for (let k = 0; k < NK * 2; k++) {
        const top = k < NK;
        const u = top ? k / (NK - 1) : 1 - (k - NK) / (NK - 1);
        const uu = top ? u : Math.min(1, Math.max(0, u));
        const arch = camber * 4 * uu * (1 - uu);
        const th = thick * Math.sqrt(Math.max(0, uu)) * (1 - uu) * 2.2;
        const y = sh.y + arch + (top ? th : -th * 0.45) - 0.0005 * (top ? 0 : 1);
        const x = le - c * (top ? u : u) + (top ? 0 : 0);
        g.vert(v3(x, y, sd * span * t + sh.z * sd), part, part, t, reg, top ? 0 : 0.6);
      }
    }
    const m = NK * 2;
    for (let i = 0; i < NS; i++)
      for (let k = 0; k < m; k++) {
        const a0 = base[i] + k;
        const a1 = base[i] + ((k + 1) % m);
        const b0 = base[i + 1] + k;
        const b1 = base[i + 1] + ((k + 1) % m);
        if (sd > 0) g.idx.push(b1, b0, a0, a1, b1, a0);
        else g.idx.push(a0, b0, b1, a0, b1, a1);
      }
    // The fingered primaries: separate feathers fanned out from the hand, slots between them.
    if (ol.fingers) {
      const n = ol.fingers;
      const t0 = ol.end;
      const c0 = ol.chord(t0);
      const le0 = ol.le(t0);
      for (let f = 0; f < n; f++) {
        const k = n > 1 ? f / (n - 1) : 0;
        // (The leading one longest, pointing out; the rest shorter, swept back.)
        const ang = -0.08 - k * 0.42;
        const len = span * (1 - ol.end) * (1.05 - 0.4 * k);
        const root = v3(le0 - c0 * (0.08 + k * 0.84), sh.y + chord * 0.01, sd * (span * t0 + sh.z));
        const dir = v3(Math.sin(ang), -0.04, sd * Math.cos(ang));
        const wd = (c0 / n) * 0.9;
        const part = sd < 0 ? WING_LO : WING_RO;
        g.loft(
          [0, 0.55, 1].map((q, r) => ring(root.clone().addScaledVector(dir, len * q), Y, Math.max(0.002, chord * 0.012 * (1 - q * 0.6)), wd * [0.5, 0.46, 0.22][r], part, 1, G.TIP, 0)),
          4,
          { caps: false },
        );
      }
    }
  }

  // Legs and feet.
  const [ll, lr] = sp.leg;
  const hip = v3(L * 0.02, -D * 0.25, W * 0.18);
  const stand = D * 0.25 + ll;
  if (ll > 0.015) {
    for (const sd of [-1, 1]) {
      const part = sd < 0 ? LEG_L : LEG_R;
      const h = hip.clone().setZ(sd * hip.z);
      g.loft(
        [0, 0.45, 0.5, 1].map((t, k) => ring(h.clone().add(v3(0, -ll * t, 0)), X, lr * [2.4, 1.1, 1.3, 1][k], lr * [2.2, 1.1, 1.3, 1][k], part, t, k === 0 ? G.BELLY : G.LEG)),
        5,
      );
      // Toes forward.
      const f = h.clone().add(v3(0, -ll, 0));
      // (Weight 2 marks the toes, for the shader to fold them back in flight.)
      g.loft([0, 1].map((t) => ring(f.clone().add(v3(t * ll * 0.35 + 0.002, 0, 0)), Y, lr * 0.7, lr * (1.4 - t), part, 2, G.LEG)), 4);
    }
  }
  const geo = g.geometry();
  geo.userData.shared = true;
  const neckExt = v3(Math.cos(0.5), Math.sin(0.5), 0).multiplyScalar(sp.neckOut ?? 0);
  const tk = sp.tuck ?? [0, 0, 0, 0, 0, 0, 0];
  return {
    geo,
    j: {
      shoulder: sh,
      elbow: span * 0.5,
      foldZ: W * 0.42,
      foldK: Math.min(0.75, (L * 0.68) / span),
      neckBase: nb.clone().addScaledVector(nd, -nl * 0.1),
      neckExt,
      tail: tr,
      hip,
      stand,
      length: L + tl * 0.6 + sp.bill[0],
      neckAx: new THREE.Vector4(nb.x, nb.y, nup, nl),
      tuck1: new THREE.Vector4(tk[0] * nl, tk[1] * nl, tk[2] * nl, tk[3] * nl),
      tuck2: new THREE.Vector4(tk[4] * nl, tk[5] * nl, tk[6], 0),
      leg: ll,
    },
  };
}

/**
 * Testing: a shape's folded neck, sampled along its S (metres from the neck's base: x forward, y up):
 * how far below the base it hangs, how far forward it reaches, and where its end (the head's) is.
 */
export function neckFold(shape: string): { drop: number; reach: number; end: [number, number] } {
  const j = shapeOf(shape).j;
  const [p1x, p1y, p2x, p2y] = j.tuck1.toArray();
  const [p3x, p3y] = [j.tuck2.x, j.tuck2.y];
  let drop = 0;
  let reach = 0;
  for (let i = 0; i <= 40; i++) {
    const u = i / 40;
    const v = 1 - u;
    const x = 3 * v * v * u * p1x + 3 * v * u * u * p2x + u * u * u * p3x;
    const y = 3 * v * v * u * p1y + 3 * v * u * u * p2y + u * u * u * p3y;
    drop = Math.min(drop, y);
    reach = Math.max(reach, x);
  }
  return { drop, reach, end: [p3x, p3y] };
}

const shapes = new Map<string, { geo: THREE.BufferGeometry; j: Joints }>();
/** A shape's mesh, built once: `lod` 1 the light one for far away. */
function shapeOf(name: string, lod = 0) {
  const key = lod ? name + ':far' : name;
  let s = shapes.get(key);
  if (!s) shapes.set(key, (s = buildShape({ ...SHAPES[name], name }, lod)));
  return s;
}

// ---- The material ------------------------------------------------------------------------------

const VS = /* glsl */ `
  attribute vec2 aBone;
  attribute float aW;
  attribute vec2 aReg;
  attribute vec4 aP1;
  attribute vec4 aP2;
  attribute vec4 aP3;
  uniform vec4 uWing;
  uniform vec4 uNeck;
  uniform vec3 uNeckExt;
  uniform vec3 uTail;
  uniform vec3 uHip;
  uniform vec4 uNeckAx;
  uniform vec4 uTuck1;
  uniform vec4 uTuck2;
  // The tucked neck's curve (from its base) at u, and its direction.
  vec2 sBez(float u) { float v = 1.0 - u; return 3.0 * v * v * u * uTuck1.xy + 3.0 * v * u * u * uTuck1.zw + u * u * u * uTuck2.xy; }
  vec2 sBezD(float u) { float v = 1.0 - u; return 3.0 * v * v * uTuck1.xy + 6.0 * v * u * (uTuck1.zw - uTuck1.xy) + 3.0 * u * u * (uTuck2.xy - uTuck1.zw); }
  flat varying float vReg;
  flat varying float vRow;
  varying float vBelly;
  varying float vGlow;
  varying vec3 vRest;
  varying float vUpW;
  mat3 rX(float a) { float c = cos(a), s = sin(a); return mat3(1.0, 0.0, 0.0, 0.0, c, s, 0.0, -s, c); }
  mat3 rY(float a) { float c = cos(a), s = sin(a); return mat3(c, 0.0, -s, 0.0, 1.0, 0.0, s, 0.0, c); }
  mat3 rZ(float a) { float c = cos(a), s = sin(a); return mat3(c, s, 0.0, -s, c, 0.0, 0.0, 0.0, 1.0); }
  void turn(inout vec3 p, inout vec3 n, vec3 piv, mat3 R) { p = R * (p - piv) + piv; n = R * n; }
  // Pose one vertex: wings (flap, wrist bend, fold), head and neck, tail, legs.
  void birdPose(inout vec3 p, inout vec3 n) {
    int part = int(aBone.x + 0.5);
    float w = aW;
    if (part >= 2 && part <= 5) {
      float sd = part <= 3 ? -1.0 : 1.0;
      vec3 sh = vec3(uWing.x, uWing.y, sd * uWing.z);
      vec3 sp = p;
      vec3 sn = n;
      // Spread: the hand bends at the wrist, the whole wing beats at the shoulder.
      if (part == 3 || part == 5) turn(sp, sn, vec3(sh.x, sh.y, sd * uWing.w), rX(sd * aP1.z));
      turn(sp, sn, sh, rX(-sd * aP1.x));
      // Folded: the span laid back along the side, the chord upright, the wing against the body.
      // (Shorter and narrower than spread: the feathers overlap; the tips cross over the tail.)
      vec3 q = p - sh;
      q.z *= uNeck.z;
      mat3 F = mat3(0.0, 1.0, 0.0, 0.0, 0.0, -sd, -sd, 0.0, 0.0);
      vec3 fp = F * q * vec3(1.0, 0.4, 0.8) + vec3(sh.x, sh.y * 0.7 - 0.12 * abs(q.z), sd * uNeck.w);
      vec3 fn = F * n;
      float k = clamp(aP1.y, 0.0, 1.0);
      p = mix(sp, fp, k);
      n = normalize(mix(sn, fn, k));
    } else if (part == 1 || part == 9) {
      float k = part == 1 ? 1.0 : w;
      // Tucked: each ring of the neck moved onto the S (turned with it), the head carried on its end.
      float tk = aP3.z;
      if (tk > 0.0) {
        float u = clamp(k, 0.0, 1.0);
        vec2 a = uNeckAx.xy + vec2(cos(uNeckAx.z), sin(uNeckAx.z)) * uNeckAx.w * u;
        vec2 d = sBezD(max(u, 0.02));
        float ang = part == 1 ? uTuck2.z : atan(d.y, d.x) - uNeckAx.z;
        mat3 T = rZ(ang);
        // (Folded, the neck's rings slide into each other: drawn a little thinner, so the S stays slim.)
        vec3 q = vec3(uNeckAx.xy + sBez(u), 0.0) + T * (p - vec3(a, 0.0)) * (part == 1 ? 1.0 : 1.0 - 0.22 * smoothstep(0.0, 0.25, u));
        p = mix(p, q, tk);
        n = normalize(mix(n, T * n, tk));
      }
      p += uNeckExt * aP3.x * k;
      turn(p, n, vec3(uNeck.xy, 0.0), rY(-aP2.y * k) * rZ(-aP2.x * k));
    } else if (part == 6) {
      turn(p, n, uTail, rZ(-aP1.w));
    } else if (part == 7 || part == 8) {
      float sd = part == 7 ? 1.0 : -1.0;
      // Tucked back in flight, the toes trail too (folded down at the ankle first).
      if (w > 1.5) turn(p, n, vec3(uHip.x, uHip.y - uHip.z, 0.0), rZ(-1.5 * (1.0 - aP2.z)));
      // (Standing, the legs stay upright however the body leans: aP3.w undoes its pitch.)
      float a = mix(-1.45, aP2.w * sd - aP3.w, aP2.z);
      turn(p, n, vec3(uHip.x, uHip.y, 0.0), rZ(a));
    }
  }`;

const FS_PARS = /* glsl */ `
  uniform highp sampler2D uPal;
  uniform float uSnow;
  uniform float uNight;
  flat varying float vReg;
  flat varying float vRow;
  varying float vBelly;
  varying float vGlow;
  varying vec3 vRest;
  varying float vUpW;
  float bdH(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  vec3 bpal(int reg) { return texelFetch(uPal, ivec2(reg, int(vRow + 0.5)), 0).rgb; }`;

const FS_COLOR = /* glsl */ `
  {
    int reg = int(vReg + 0.5);
    vec3 col = bpal(reg);
    if (reg == ${G.BACK} || reg == ${G.CHEST} || reg == ${G.HEAD}) col = mix(col, bpal(${G.BELLY}), clamp(vBelly, 0.0, 1.0) * (reg == ${G.HEAD} ? 0.35 : 1.0));
    // Feathers: a little grain.
    if (reg != ${G.EYE} && reg != ${G.BILL}) col *= 0.94 + 0.1 * bdH(floor(vRest * 160.0));
    if (reg == ${G.EYE}) col += 0.04;
    // (A pale owl stays a pale shape in the dark.)
    totalEmissiveRadiance += col * vGlow * 0.35;
    col = mix(col, vec3(dot(col, vec3(0.3, 0.55, 0.15))), uNight * 0.55);
    diffuseColor.rgb = col;
  }`;

function birdMaterial(j: Joints): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ color: 0xffffff });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uPal = { value: palette() };
    sh.uniforms.uSnow = floraU.uSnow;
    sh.uniforms.uNight = beastU.uNight;
    sh.uniforms.uWing = { value: new THREE.Vector4(j.shoulder.x, j.shoulder.y, j.shoulder.z, j.elbow) };
    sh.uniforms.uNeck = { value: new THREE.Vector4(j.neckBase.x, j.neckBase.y, j.foldK, j.foldZ) };
    sh.uniforms.uNeckExt = { value: j.neckExt };
    sh.uniforms.uTail = { value: j.tail };
    sh.uniforms.uHip = { value: new THREE.Vector3(j.hip.x, j.hip.y, j.leg) };
    sh.uniforms.uNeckAx = { value: j.neckAx };
    sh.uniforms.uTuck1 = { value: j.tuck1 };
    sh.uniforms.uTuck2 = { value: j.tuck2 };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\n${VS}`)
      .replace(
        '#include <skinbase_vertex>',
        `vec3 bP = position;
        vec3 bN = normal;
        birdPose(bP, bN);
        objectNormal = bN;
        vReg = aReg.x;
        vBelly = aReg.y;
        vRow = floor(aP3.y);
        vGlow = fract(aP3.y) * 2.0;
        vRest = position;`,
      )
      .replace('#include <begin_vertex>', 'vec3 transformed = bP;')
      .replace('#include <defaultnormal_vertex>', '#include <defaultnormal_vertex>\nvUpW = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * objectNormal).y;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\n${FS_PARS}`).replace('#include <color_fragment>', `#include <color_fragment>\n${FS_COLOR}`);
  };
  m.customProgramCacheKey = () => 'bird-v2';
  return m;
}

// ---- Poses ----------------------------------------------------------------------------------------

/** What a bird is doing with itself (the shader's numbers). Reset with `rest()` or `flying()`; adjust; draw. */
export interface BirdPose {
  /** Wings: beat (radians at the shoulder, + up), folded (0 spread .. 1 on the back), the hand's bend at the wrist (+ down). */
  flap: number;
  fold: number;
  bend: number;
  /** Tail cocked up (radians). */
  tail: number;
  /** Head: down (a peck, + down), turned (+ to its right). */
  pitch: number;
  yaw: number;
  /** Legs down (1) or tucked back (0), and their swing (radians: the left forward). */
  legs: number;
  swing: number;
  /** A heron's neck stretched out (0..1), or folded into its S (`tuck`, 0..1). */
  neck: number;
  tuck: number;
}
const P: BirdPose = { flap: 0, fold: 1, bend: 0, tail: 0, pitch: 0, yaw: 0, legs: 1, swing: 0, neck: 0, tuck: 0 };
/** Sitting or standing: wings folded, legs down. */
export function rest(): BirdPose {
  Object.assign(P, { flap: 0, fold: 1, bend: 0, tail: 0, pitch: 0, yaw: 0, legs: 1, swing: 0, neck: 0, tuck: 0 });
  return P;
}
/**
 * Flying: a wingbeat at phase `ph` (cycles), `amp` radians each way; gliding (0..1) holds the
 * wings out, a little up. Legs tucked.
 */
export function flying(ph: number, amp = 0.9, glide = 0): BirdPose {
  const a = ph * Math.PI * 2;
  const beat = Math.sin(a) * amp;
  // (On the upstroke the hand lags and the wing draws in a little toward the body; it spreads again for the downstroke.)
  const up = Math.max(0, Math.cos(a)) * (1 - glide);
  Object.assign(P, { flap: beat * (1 - glide) + 0.1 * glide, fold: 0.1 * up, bend: (-Math.cos(a) * 0.45 - 0.05) * (1 - glide) + 0.06 * glide, tail: 0, pitch: 0, yaw: 0, legs: 0, swing: 0, neck: 0, tuck: 0 });
  return P;
}

// ---- The meshes ---------------------------------------------------------------------------------

const m4 = new THREE.Matrix4();
const eu = new THREE.Euler(0, 0, 0, 'YZX');
const qv = new THREE.Quaternion();
const pv = new THREE.Vector3();
const fv = new THREE.Vector3();
const sv = new THREE.Vector3();

class BirdMesh {
  readonly mesh: THREE.InstancedMesh;
  readonly j: Joints;
  private a1: Float32Array;
  private a2: Float32Array;
  private a3: Float32Array;
  private attrs: THREE.InstancedBufferAttribute[];
  n = 0;
  constructor(shape: string, readonly cap: number, lod = 0) {
    const s = shapeOf(shape, lod);
    this.j = s.j;
    const geo = new THREE.BufferGeometry();
    for (const k of Object.keys(s.geo.attributes)) geo.setAttribute(k, s.geo.attributes[k]);
    geo.setIndex(s.geo.index);
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 2);
    const mk = () => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4);
      a.setUsage(THREE.DynamicDrawUsage);
      return a;
    };
    this.attrs = [mk(), mk(), mk()];
    [this.a1, this.a2, this.a3] = this.attrs.map((a) => a.array as Float32Array);
    geo.setAttribute('aP1', this.attrs[0]);
    geo.setAttribute('aP2', this.attrs[1]);
    geo.setAttribute('aP3', this.attrs[2]);
    // (The far mesh shares the near one's material: the same program, the same joints.)
    this.mesh = new THREE.InstancedMesh(geo, lod ? birdMaterial(shapeOf(shape).j) : birdMaterial(s.j), cap);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.visible = false;
    this.mesh.name = 'birds:' + shape + (lod ? ':far' : '');
    this.mesh.userData.dynamic = true;
  }

  add(row: number, x: number, y: number, z: number, yaw: number, pitch: number, roll: number, scale: number, p: BirdPose, glow: number): void {
    if (this.n >= this.cap) return;
    const i = this.n++;
    eu.set(roll, -yaw, pitch, 'YZX');
    qv.setFromEuler(eu);
    // (y is the feet when it stands, the body's middle in the air: the legs coming down lift it.
    // Standing, the legs stay upright however the body is pitched (a hawk sat up on a post), so
    // the feet are below the hips; the body is placed so that they are where they're asked.)
    const legs = Math.min(1, p.legs);
    const j = this.j;
    fv.set(j.hip.x * scale, j.hip.y * scale, 0).applyQuaternion(qv);
    fv.y -= j.leg * scale;
    sv.set(0, -j.stand * scale, 0).applyQuaternion(qv);
    fv.lerp(sv, 1 - legs).multiplyScalar(legs);
    pv.set(x - fv.x, y - fv.y, z - fv.z);
    sv.set(scale, scale, scale);
    m4.compose(pv, qv, sv);
    this.mesh.setMatrixAt(i, m4);
    const o = i * 4;
    const A1 = this.a1;
    const A2 = this.a2;
    const A3 = this.a3;
    A1[o] = p.flap;
    A1[o + 1] = p.fold;
    A1[o + 2] = p.bend;
    A1[o + 3] = p.tail;
    A2[o] = p.pitch;
    A2[o + 1] = p.yaw;
    A2[o + 2] = p.legs;
    A2[o + 3] = p.swing;
    A3[o] = p.neck;
    // (The palette row, with the glow in its fraction.)
    A3[o + 1] = row + Math.min(0.99, Math.max(0, glow)) * 0.5;
    A3[o + 2] = p.tuck;
    A3[o + 3] = pitch;
  }

  end(): void {
    this.mesh.count = this.n;
    this.mesh.visible = this.n > 0;
    if (!this.n) return;
    this.mesh.instanceMatrix.needsUpdate = true;
    for (const a of this.attrs) a.needsUpdate = true;
  }
}

/** Screen pixels a metre at a metre's distance (as wildlife-gl.ts). */
const FOCAL = 564;

/** Drawn smaller than this on screen (pixels nose to tail), a bird is drawn with its light mesh. */
const FAR_PX = 16;

/** Every bird, two instanced meshes per shape (near, and a light one for far away): begin a frame, add each bird, end. */
export class Birds {
  readonly group = new THREE.Group();
  private meshes = new Map<string, [BirdMesh, BirdMesh]>();
  /** The eye (world), for keeping far birds legible. */
  readonly eye = new THREE.Vector3();

  constructor(caps: Record<string, number> = {}) {
    for (const shape of Object.keys(SHAPES)) {
      const cap = caps[shape] ?? (shape === 'small' ? 260 : 60);
      const pair: [BirdMesh, BirdMesh] = [new BirdMesh(shape, cap), new BirdMesh(shape, cap, 1)];
      this.meshes.set(shape, pair);
      this.group.add(pair[0].mesh, pair[1].mesh);
    }
  }

  begin(): void {
    for (const [a, b] of this.meshes.values()) a.n = b.n = 0;
  }

  /**
   * How much bigger a far bird must be drawn to stay at least `px` screen pixels long (a speck
   * still a speck, but there): 1 near.
   */
  keep(look: string, x: number, y: number, z: number, px = 7): number {
    const l = LOOKS[look];
    const len = shapeOf(l.shape).j.length * l.scale;
    const d = Math.hypot(x - this.eye.x, y - this.eye.y, z - this.eye.z);
    return Math.max(1, (px * d) / (FOCAL * len));
  }

  /**
   * A bird of a look (sparrow, crow, mallard, heron...) at (x, y, z) (its feet if its legs are
   * down, else the middle of it), heading `yaw` (world radians: along (cos, sin)), nose up
   * `pitch`, banked `roll` (+ right wing down), `size` against its usual size, posed `p`; a
   * floor under the light (`glow`: a pale owl at night); drawn at least `px` pixels long.
   */
  add(look: string, x: number, y: number, z: number, yaw: number, pitch: number, roll: number, size: number, p: BirdPose, glow = 0, px = 0, most = 3): void {
    const l = LOOKS[look];
    if (!l) return;
    // (Kept at least `px` pixels long, as the painted birds were, so small birds read from the
    // car; but never more than `most` times its size, so a far flock doesn't dwarf its wire.)
    const k = px > 0 ? Math.min(most, this.keep(look, x, y, z, px)) : 1;
    const pair = this.meshes.get(l.shape);
    if (!pair) return;
    const scale = size * l.scale * k;
    // Small on screen: the light mesh (the same pose, fewer sides).
    const d = Math.hypot(x - this.eye.x, y - this.eye.y, z - this.eye.z);
    const onScreen = (pair[0].j.length * scale * FOCAL) / Math.max(d, 0.1);
    pair[onScreen < FAR_PX ? 1 : 0].add(LOOK_ROW[look], x, y, z, yaw, pitch, roll, scale, p, glow);
  }

  end(): void {
    for (const [a, b] of this.meshes.values()) {
      a.end();
      b.end();
    }
  }

  /** How many birds of each mesh this frame (testing). */
  counts(): Record<string, number> {
    const out: Record<string, number> = {};
    for (const [a, b] of this.meshes.values()) {
      if (a.n) out[a.mesh.name] = a.n;
      if (b.n) out[b.mesh.name] = b.n;
    }
    return out;
  }
}
