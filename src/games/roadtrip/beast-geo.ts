// The ground animals as real 3D: each species one lofted mesh (trunk, neck, head, ears,
// tail, four legs, and antlers, horns, a mane or a beard), smooth-skinned to a small
// skeleton of twenty bones that beast-pose.ts moves every frame (gait, look, graze, lie)
// and beast-mesh.ts draws, instanced, one draw call per species.
//
// Model space: x forward, y up, z to the animal's right; the origin on the ground under
// the middle of the body. Built in a rest pose (legs straight down); metres at scale 1.
//
// Every vertex carries two bones and a weight (smooth joints), a region (coat, belly,
// points, muzzle, hoof, eye, horn...: the colour comes from the breed's palette in the
// shader) and how much it is underside (the pale belly and throat, a deer's white tail).
import * as THREE from 'three';

// ---- Bones ------------------------------------------------------------------------------

export const HIPS = 0;
export const CHEST = 1;
export const NECK = 2;
export const HEAD = 3;
export const EAR_L = 4;
export const EAR_R = 5;
export const TAIL1 = 6;
export const TAIL2 = 7;
/** Leg bones: LEG + leg * 3 + segment (0 upper, 1 lower, 2 foot); legs 0 fore left, 1 fore right, 2 hind left, 3 hind right. */
export const LEG = 8;
export const NBONES = 20;

// ---- Regions (palette columns, beast-mesh.ts) --------------------------------------------

export const R = { COAT: 0, BELLY: 1, POINTS: 2, MUZZLE: 3, HOOF: 4, EYE: 5, HORN: 6, FACE: 7, MANE: 8, TIP: 9, EARIN: 10, PATCH: 11, LEG: 12, NOSE: 13 } as const;
export const NREG = 14;

// ---- Species ----------------------------------------------------------------------------

export interface LegSpec {
  /** The joint at the top (shoulder or hip), in the body. */
  x: number;
  y: number;
  z: number;
  /** Upper, lower and foot (cannon and hoof) lengths. */
  len: [number, number, number];
  /** Radii (front-to-back, side-to-side) at the top, the first joint, the second joint and the fetlock. */
  r: [number, number][];
  /** Hoof (or paw) radius, and whether it's a paw (soft, the colour of the points). */
  hoof: number;
  paw?: boolean;
  /** The foot's angle standing (0 down; + the hoof behind the joint, - ahead: a rabbit's long hind foot lies flat forward). */
  foot: number;
  /** How far the foot folds back in a stride (radians). */
  fold: number;
}

export interface BeastSpec {
  name: string;
  /** Trunk cross-sections, rear to front: x, centre y, half height, half width. */
  trunk: [number, number, number, number][];
  /** Where the trunk bends (hips behind, chest ahead). */
  spine: number;
  fore: LegSpec;
  hind: LegSpec;
  /** Neck: base (in the chest), length, rest angle up from forward, radii (depth, width) at the base and the top; a mane's height. */
  neck: { x: number; y: number; len: number; up: number; r0: [number, number]; r1: [number, number]; mane?: number };
  /** Head: length, rest angle (from forward; - is nose down), skull height and width, muzzle height and width. */
  head: { len: number; up: number; h: number; w: number; mh: number; mw: number };
  /** Ears: length, width, where along the head (0..1) and how high; up from the head, out to the side, back. */
  ear: { len: number; w: number; at: number; y: number; out: number; back: number; tip?: boolean };
  /** Tail: root, length, radius; hanging angle (from straight back, down); bushy (fox), flat (deer), white tip. */
  tail: { x: number; y: number; len: number; r: number; hang: number; bush?: number; flat?: number; tip?: number; hair?: boolean | number };
  antlers?: number;
  horns?: 'goat' | 'cow' | 'ram';
  beard?: boolean;
  /** Fleece: lumps on the trunk and neck (metres). */
  wool?: number;
  /** Strides (metres per cycle at scale 1): walk, trot, run; and the run gait. */
  stride: [number, number, number];
  run: 'bound' | 'gallop' | 'hop';
  /** Speeds (m/s) where the walk becomes a trot, and the trot a run. */
  gaits: [number, number];
  /** Footprint for the soft shadow (length, width). */
  shadow: [number, number];
}

const leg = (x: number, y: number, z: number, len: [number, number, number], r: [number, number][], hoof: number, foot = 0, fold = 1.2, paw = false): LegSpec => ({ x, y, z, len, r, hoof, foot, fold, paw });

export const SPECS: Record<string, BeastSpec> = {
  // A white-tailed doe: slender, long-legged, big ears; the tail a broad flag, white beneath.
  deer: {
    name: 'deer',
    trunk: [
      [-0.56, 0.82, 0.05, 0.05],
      [-0.52, 0.82, 0.14, 0.11],
      [-0.42, 0.8, 0.19, 0.145],
      [-0.26, 0.78, 0.2, 0.155],
      [-0.06, 0.77, 0.205, 0.165],
      [0.14, 0.77, 0.235, 0.165],
      [0.31, 0.79, 0.24, 0.15],
      [0.43, 0.83, 0.2, 0.125],
      [0.51, 0.86, 0.12, 0.09],
      [0.55, 0.88, 0.04, 0.04],
    ],
    spine: 0.02,
    fore: leg(0.36, 0.8, 0.1, [0.24, 0.3, 0.28], [[0.11, 0.07], [0.055, 0.04], [0.032, 0.028], [0.026, 0.024]], 0.03, 0, 1.6),
    hind: leg(-0.38, 0.84, 0.1, [0.3, 0.3, 0.3], [[0.15, 0.085], [0.07, 0.045], [0.035, 0.03], [0.026, 0.024]], 0.03, -0.08, 1.0),
    neck: { x: 0.38, y: 0.88, len: 0.46, up: 0.95, r0: [0.15, 0.1], r1: [0.075, 0.06] },
    head: { len: 0.3, up: -0.55, h: 0.1, w: 0.085, mh: 0.05, mw: 0.042 },
    ear: { len: 0.15, w: 0.075, at: 0.12, y: 0.07, out: 0.8, back: 0.35, tip: true },
    tail: { x: -0.53, y: 0.94, len: 0.24, r: 0.06, hang: 1.3, flat: 0.5 },
    stride: [1.1, 1.6, 3.8],
    run: 'bound',
    gaits: [1.8, 4.2],
    shadow: [1.4, 0.55],
  },
  // A cow: a deep barrel on short legs, a short thick neck, a long head.
  cow: {
    name: 'cow',
    trunk: [
      [-0.95, 1.08, 0.08, 0.08],
      [-0.9, 1.08, 0.24, 0.2],
      [-0.76, 1.06, 0.33, 0.27],
      [-0.5, 1.02, 0.38, 0.32],
      [-0.15, 0.99, 0.41, 0.35],
      [0.2, 1.0, 0.42, 0.33],
      [0.48, 1.03, 0.39, 0.29],
      [0.66, 1.06, 0.3, 0.23],
      [0.76, 1.09, 0.17, 0.15],
      [0.8, 1.11, 0.05, 0.05],
    ],
    spine: -0.05,
    fore: leg(0.56, 1.0, 0.18, [0.3, 0.38, 0.33], [[0.22, 0.15], [0.11, 0.09], [0.075, 0.068], [0.066, 0.06]], 0.075, 0, 1.2),
    hind: leg(-0.68, 1.04, 0.18, [0.36, 0.36, 0.35], [[0.3, 0.17], [0.12, 0.085], [0.075, 0.065], [0.066, 0.06]], 0.075, -0.05, 0.8),
    neck: { x: 0.6, y: 1.12, len: 0.42, up: 0.3, r0: [0.32, 0.22], r1: [0.2, 0.15] },
    head: { len: 0.52, up: -0.95, h: 0.19, w: 0.17, mh: 0.13, mw: 0.12 },
    ear: { len: 0.17, w: 0.09, at: 0.12, y: 0.05, out: 1.45, back: 0.25 },
    tail: { x: -0.91, y: 1.3, len: 0.85, r: 0.035, hang: 1.62, hair: true },
    stride: [1.6, 2.2, 3.2],
    run: 'gallop',
    gaits: [2.0, 4.2],
    shadow: [2.3, 0.9],
  },
  // A horse: long legs, a long arched neck with a mane, a long head, a long hair tail.
  horse: {
    name: 'horse',
    trunk: [
      [-0.86, 1.22, 0.07, 0.07],
      [-0.8, 1.23, 0.24, 0.2],
      [-0.66, 1.22, 0.31, 0.25],
      [-0.4, 1.2, 0.32, 0.27],
      [-0.1, 1.18, 0.33, 0.27],
      [0.2, 1.2, 0.35, 0.26],
      [0.46, 1.24, 0.33, 0.22],
      [0.62, 1.3, 0.25, 0.17],
      [0.71, 1.35, 0.13, 0.11],
      [0.74, 1.37, 0.04, 0.04],
    ],
    spine: -0.05,
    fore: leg(0.5, 1.22, 0.16, [0.34, 0.42, 0.42], [[0.19, 0.13], [0.095, 0.075], [0.06, 0.052], [0.055, 0.05]], 0.07, 0, 1.5),
    hind: leg(-0.62, 1.26, 0.16, [0.42, 0.42, 0.45], [[0.27, 0.15], [0.105, 0.075], [0.06, 0.052], [0.055, 0.05]], 0.07, -0.1, 1.0),
    neck: { x: 0.56, y: 1.4, len: 0.8, up: 0.95, r0: [0.3, 0.17], r1: [0.14, 0.1], mane: 0.08 },
    head: { len: 0.6, up: -1.0, h: 0.16, w: 0.13, mh: 0.1, mw: 0.085 },
    ear: { len: 0.14, w: 0.05, at: 0.05, y: 0.08, out: 0.25, back: 0.15 },
    tail: { x: -0.83, y: 1.38, len: 0.95, r: 0.06, hang: 1.35, hair: 0.1 },
    stride: [1.9, 2.6, 3.4],
    run: 'gallop',
    gaits: [2.2, 4.6],
    shadow: [2.2, 0.8],
  },
  // A sheep: a round fleece on thin dark legs, a small dark face.
  sheep: {
    name: 'sheep',
    trunk: [
      [-0.55, 0.62, 0.06, 0.06],
      [-0.52, 0.62, 0.17, 0.16],
      [-0.42, 0.6, 0.25, 0.23],
      [-0.22, 0.59, 0.28, 0.26],
      [0.02, 0.59, 0.29, 0.27],
      [0.24, 0.61, 0.28, 0.25],
      [0.38, 0.64, 0.22, 0.2],
      [0.46, 0.67, 0.12, 0.12],
      [0.49, 0.69, 0.04, 0.04],
    ],
    spine: -0.03,
    fore: leg(0.3, 0.55, 0.11, [0.16, 0.22, 0.19], [[0.08, 0.06], [0.035, 0.03], [0.022, 0.02], [0.02, 0.018]], 0.025, 0, 1.4),
    hind: leg(-0.34, 0.58, 0.11, [0.2, 0.2, 0.2], [[0.1, 0.07], [0.04, 0.03], [0.022, 0.02], [0.02, 0.018]], 0.025, -0.05, 0.9),
    neck: { x: 0.34, y: 0.72, len: 0.24, up: 0.7, r0: [0.2, 0.17], r1: [0.12, 0.1] },
    head: { len: 0.27, up: -0.9, h: 0.09, w: 0.075, mh: 0.055, mw: 0.05 },
    ear: { len: 0.11, w: 0.045, at: 0.15, y: 0.02, out: 1.55, back: 0.3 },
    tail: { x: -0.56, y: 0.7, len: 0.14, r: 0.045, hang: 1.3 },
    wool: 0.035,
    stride: [0.9, 1.3, 2.0],
    run: 'bound',
    gaits: [1.4, 3.0],
    shadow: [1.3, 0.65],
  },
  // A lamb: a smaller fleece, longer legs for its size, a bigger head.
  lamb: {
    name: 'lamb',
    trunk: [
      [-0.36, 0.48, 0.05, 0.05],
      [-0.33, 0.48, 0.12, 0.11],
      [-0.26, 0.47, 0.16, 0.14],
      [-0.12, 0.46, 0.17, 0.15],
      [0.04, 0.46, 0.17, 0.15],
      [0.18, 0.48, 0.16, 0.14],
      [0.27, 0.51, 0.12, 0.11],
      [0.32, 0.53, 0.04, 0.04],
    ],
    spine: -0.02,
    fore: leg(0.2, 0.44, 0.07, [0.13, 0.18, 0.15], [[0.06, 0.045], [0.03, 0.025], [0.02, 0.018], [0.018, 0.016]], 0.02, 0, 1.4),
    hind: leg(-0.22, 0.46, 0.07, [0.16, 0.16, 0.16], [[0.075, 0.05], [0.032, 0.025], [0.02, 0.018], [0.018, 0.016]], 0.02, -0.05, 0.9),
    neck: { x: 0.22, y: 0.56, len: 0.18, up: 0.85, r0: [0.12, 0.1], r1: [0.08, 0.07] },
    head: { len: 0.2, up: -0.75, h: 0.075, w: 0.065, mh: 0.045, mw: 0.04 },
    ear: { len: 0.09, w: 0.04, at: 0.15, y: 0.02, out: 1.5, back: 0.3 },
    tail: { x: -0.36, y: 0.54, len: 0.14, r: 0.03, hang: 1.2 },
    wool: 0.02,
    stride: [0.7, 1.0, 1.6],
    run: 'bound',
    gaits: [1.4, 3.0],
    shadow: [0.9, 0.45],
  },
  // A goat: lean, a straight back, horns curving back, a beard, a short upright tail.
  goat: {
    name: 'goat',
    trunk: [
      [-0.5, 0.64, 0.05, 0.05],
      [-0.47, 0.64, 0.13, 0.11],
      [-0.38, 0.63, 0.18, 0.15],
      [-0.2, 0.61, 0.2, 0.17],
      [0.02, 0.6, 0.21, 0.18],
      [0.22, 0.62, 0.2, 0.16],
      [0.34, 0.65, 0.16, 0.13],
      [0.41, 0.68, 0.09, 0.08],
      [0.43, 0.69, 0.03, 0.03],
    ],
    spine: -0.03,
    fore: leg(0.28, 0.6, 0.09, [0.18, 0.24, 0.2], [[0.08, 0.055], [0.035, 0.03], [0.022, 0.02], [0.02, 0.018]], 0.024, 0, 1.4),
    hind: leg(-0.32, 0.62, 0.09, [0.22, 0.22, 0.21], [[0.11, 0.065], [0.04, 0.03], [0.022, 0.02], [0.02, 0.018]], 0.024, -0.06, 0.9),
    neck: { x: 0.32, y: 0.74, len: 0.3, up: 1.0, r0: [0.14, 0.1], r1: [0.075, 0.06] },
    head: { len: 0.27, up: -0.7, h: 0.085, w: 0.07, mh: 0.045, mw: 0.04 },
    ear: { len: 0.12, w: 0.045, at: 0.15, y: 0.02, out: 1.35, back: 0.4 },
    tail: { x: -0.5, y: 0.72, len: 0.12, r: 0.025, hang: -0.6, flat: 0.5 },
    horns: 'goat',
    beard: true,
    stride: [0.9, 1.3, 2.0],
    run: 'bound',
    gaits: [1.4, 3.2],
    shadow: [1.2, 0.5],
  },
  // A red fox: low and long, a narrow pointed muzzle, big ears, black socks, a full brush with a white tip.
  fox: {
    name: 'fox',
    trunk: [
      [-0.32, 0.36, 0.04, 0.04],
      [-0.29, 0.36, 0.08, 0.07],
      [-0.2, 0.35, 0.1, 0.085],
      [-0.04, 0.35, 0.105, 0.09],
      [0.12, 0.36, 0.115, 0.09],
      [0.24, 0.38, 0.11, 0.08],
      [0.31, 0.4, 0.07, 0.06],
      [0.34, 0.41, 0.03, 0.03],
    ],
    spine: -0.01,
    fore: leg(0.22, 0.35, 0.06, [0.12, 0.13, 0.11], [[0.06, 0.04], [0.025, 0.02], [0.018, 0.016], [0.016, 0.015]], 0.022, 0, 1.5, true),
    hind: leg(-0.22, 0.37, 0.06, [0.14, 0.14, 0.12], [[0.08, 0.05], [0.03, 0.022], [0.018, 0.016], [0.016, 0.015]], 0.022, -0.15, 1.0, true),
    neck: { x: 0.26, y: 0.43, len: 0.15, up: 0.75, r0: [0.1, 0.075], r1: [0.07, 0.055] },
    head: { len: 0.2, up: -0.2, h: 0.07, w: 0.075, mh: 0.025, mw: 0.022 },
    ear: { len: 0.085, w: 0.05, at: 0.12, y: 0.045, out: 0.45, back: 0.15, tip: true },
    tail: { x: -0.31, y: 0.4, len: 0.42, r: 0.05, hang: 0.55, bush: 1, tip: 0.18 },
    stride: [0.75, 1.15, 1.8],
    run: 'gallop',
    gaits: [1.4, 4.0],
    shadow: [0.9, 0.35],
  },
  // A cottontail: an egg of a body, long hind feet lying flat, long ears, a white puff of a tail.
  rabbit: {
    name: 'rabbit',
    trunk: [
      [-0.15, 0.13, 0.04, 0.04],
      [-0.13, 0.135, 0.085, 0.075],
      [-0.07, 0.14, 0.105, 0.09],
      [0.02, 0.15, 0.1, 0.085],
      [0.09, 0.17, 0.08, 0.07],
      [0.13, 0.19, 0.04, 0.04],
    ],
    spine: -0.02,
    fore: leg(0.08, 0.13, 0.04, [0.05, 0.06, 0.05], [[0.03, 0.025], [0.014, 0.012], [0.011, 0.01], [0.01, 0.01]], 0.013, 0.1, 1.2, true),
    hind: leg(-0.09, 0.13, 0.055, [0.07, 0.07, 0.1], [[0.06, 0.045], [0.03, 0.02], [0.016, 0.014], [0.014, 0.014]], 0.016, -1.3, -0.4, true),
    neck: { x: 0.1, y: 0.2, len: 0.05, up: 1.0, r0: [0.065, 0.06], r1: [0.055, 0.05] },
    head: { len: 0.11, up: -0.35, h: 0.05, w: 0.048, mh: 0.028, mw: 0.026 },
    ear: { len: 0.1, w: 0.03, at: 0.25, y: 0.03, out: 0.2, back: 0.45 },
    tail: { x: -0.15, y: 0.17, len: 0.05, r: 0.028, hang: -0.3, tip: 1 },
    stride: [0.5, 0.8, 1.4],
    run: 'hop',
    gaits: [0.01, 0.02],
    shadow: [0.36, 0.2],
  },
  // A marmot: a heavy low body, short legs, a small round head with tiny ears.
  marmot: {
    name: 'marmot',
    trunk: [
      [-0.26, 0.17, 0.04, 0.04],
      [-0.23, 0.17, 0.1, 0.09],
      [-0.14, 0.17, 0.13, 0.12],
      [0.0, 0.17, 0.135, 0.125],
      [0.12, 0.18, 0.12, 0.11],
      [0.2, 0.2, 0.08, 0.075],
      [0.23, 0.21, 0.03, 0.03],
    ],
    spine: -0.02,
    fore: leg(0.13, 0.14, 0.07, [0.05, 0.06, 0.04], [[0.04, 0.035], [0.022, 0.02], [0.018, 0.016], [0.017, 0.016]], 0.02, 0, 1.0, true),
    hind: leg(-0.14, 0.15, 0.07, [0.06, 0.06, 0.06], [[0.06, 0.05], [0.026, 0.022], [0.018, 0.016], [0.017, 0.016]], 0.02, -0.7, 0.5, true),
    neck: { x: 0.18, y: 0.24, len: 0.06, up: 0.6, r0: [0.09, 0.085], r1: [0.075, 0.07] },
    head: { len: 0.12, up: -0.2, h: 0.06, w: 0.06, mh: 0.035, mw: 0.035 },
    ear: { len: 0.025, w: 0.025, at: 0.2, y: 0.04, out: 1.2, back: 0.3 },
    tail: { x: -0.25, y: 0.2, len: 0.16, r: 0.03, hang: 0.4, bush: 0.4 },
    stride: [0.4, 0.6, 0.9],
    run: 'gallop',
    gaits: [0.8, 2.0],
    shadow: [0.6, 0.3],
  },
};
SPECS.stag = {
  ...SPECS.deer,
  name: 'stag',
  neck: { ...SPECS.deer.neck, r0: [0.14, 0.105], r1: [0.085, 0.068] },
  antlers: 1,
};

// ---- Building -----------------------------------------------------------------------------

type V3 = THREE.Vector3;
const v3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

interface Ring {
  p: V3;
  /** The ring's "up" axis (its height is along it): the side with no belly. */
  up: V3;
  rh: number;
  rw: number;
  b0: number;
  b1: number;
  /** Weight of b1. */
  w: number;
  reg: number;
  /** 0..1 how much the underside goes pale. */
  belly?: number;
  /** A fleece's lumps (metres). */
  lump?: number;
}

/** Value noise in 3D (for the fleece's lumps). */
function hash(x: number, y: number, z: number): number {
  let h = (x * 374761393 + y * 668265263 + z * 1274126177) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function noise3(x: number, y: number, z: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fy = y - iy;
  const fz = z - iz;
  const s = (t: number) => t * t * (3 - 2 * t);
  const u = s(fx);
  const v = s(fy);
  const w = s(fz);
  const L = (a: number, b: number, t: number) => a + (b - a) * t;
  const c = (dx: number, dy: number, dz: number) => hash(ix + dx, iy + dy, iz + dz);
  return L(L(L(c(0, 0, 0), c(1, 0, 0), u), L(c(0, 1, 0), c(1, 1, 0), u), v), L(L(c(0, 0, 1), c(1, 0, 1), u), L(c(0, 1, 1), c(1, 1, 1), u), v), w);
}

class Builder {
  pos: number[] = [];
  bone: number[] = [];
  wt: number[] = [];
  reg: number[] = [];
  idx: number[] = [];

  private vert(p: V3, b0: number, b1: number, w: number, reg: number, belly: number): number {
    this.pos.push(p.x, p.y, p.z);
    this.bone.push(b0, b1);
    this.wt.push(w);
    this.reg.push(reg, belly);
    return this.pos.length / 3 - 1;
  }

  /**
   * A tube through rings (each perpendicular to the path, its height along `up`), capped at
   * both ends. Each band of quads takes the region of the ring it starts from (the shader
   * reads the region flat, from the band's first ring), so regions change in clean bands.
   */
  loft(rings: Ring[], seg = 10, caps = true): void {
    const n = rings.length;
    const base: number[] = [];
    const t = v3();
    const side = v3();
    const up = v3();
    const p = v3();
    for (let i = 0; i < n; i++) {
      const r = rings[i];
      const a = rings[Math.max(0, i - 1)].p;
      const b = rings[Math.min(n - 1, i + 1)].p;
      t.subVectors(b, a).normalize();
      side.crossVectors(t, r.up).normalize();
      up.crossVectors(side, t).normalize();
      base.push(this.pos.length / 3);
      for (let k = 0; k < seg; k++) {
        const th = (k / seg) * Math.PI * 2;
        const c = Math.cos(th);
        const s = Math.sin(th);
        let rh = r.rh;
        let rw = r.rw;
        if (r.lump) {
          p.copy(r.p).addScaledVector(up, c * rh).addScaledVector(side, s * rw);
          const l = 1 + ((noise3(p.x * 11, p.y * 11, p.z * 11) - 0.5) * 2 * r.lump) / Math.max(rh, rw);
          rh *= l;
          rw *= l;
        }
        p.copy(r.p).addScaledVector(up, c * rh).addScaledVector(side, s * rw);
        const belly = Math.min(1, (r.belly ?? 0) * Math.min(1, Math.max(0, -c * 2.4 - 1.0)));
        this.vert(p, r.b0, r.b1, r.w, r.reg, belly);
      }
    }
    for (let i = 0; i < n - 1; i++)
      for (let k = 0; k < seg; k++) {
        const a0 = base[i] + k;
        const a1 = base[i] + ((k + 1) % seg);
        const b0 = base[i + 1] + k;
        const b1 = base[i + 1] + ((k + 1) % seg);
        // (Outward-facing; the last vertex of each triangle is on ring i: its region is the band's.)
        this.idx.push(b1, b0, a0, a1, b1, a0);
      }
    if (!caps) return;
    for (const [i, dir] of [
      [0, -1],
      [n - 1, 1],
    ] as const) {
      const r = rings[i];
      const nb = rings[i - dir].p;
      t.subVectors(r.p, nb).normalize();
      p.copy(r.p).addScaledVector(t, Math.min(r.rh, r.rw) * 0.35);
      const pole = this.vert(p, r.b0, r.b1, r.w, r.reg, 0);
      for (let k = 0; k < seg; k++) {
        const a = base[i] + k;
        const b = base[i] + ((k + 1) % seg);
        if (dir < 0) this.idx.push(pole, b, a);
        else this.idx.push(b, pole, a);
      }
    }
  }

  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('aBone', new THREE.Float32BufferAttribute(this.bone, 2));
    g.setAttribute('aW', new THREE.Float32BufferAttribute(this.wt, 1));
    g.setAttribute('aReg', new THREE.Float32BufferAttribute(this.reg, 2));
    g.setIndex(this.idx);
    g.computeVertexNormals();
    return g;
  }
}

/** The rest skeleton: where each bone's joint is (model space, rest pose). */
export interface Rest {
  spine: V3;
  neck: V3;
  head: V3;
  ear: [V3, V3];
  tail1: V3;
  tail2: V3;
  /** Per leg: top, first joint, second joint, the ground. */
  legs: [V3, V3, V3, V3][];
  /** Height of the belly under the spine (for lying down). */
  belly: number;
  /** The head's axis and its up (rest). */
  headAx: V3;
  headUp: V3;
}

export function restOf(sp: BeastSpec): Rest {
  const nk = sp.neck;
  const neck = v3(nk.x, nk.y, 0);
  const head = v3(nk.x + Math.cos(nk.up) * nk.len, nk.y + Math.sin(nk.up) * nk.len, 0);
  const headAx = v3(Math.cos(sp.head.up), Math.sin(sp.head.up), 0);
  const headUp = v3(-Math.sin(sp.head.up), Math.cos(sp.head.up), 0);
  const ear = [-1, 1].map((sd) => head.clone().addScaledVector(headAx, sp.head.len * sp.ear.at).addScaledVector(headUp, sp.head.h * 0.6 + sp.ear.y).add(v3(0, 0, sd * sp.head.w * 0.55))) as [V3, V3];
  const tl = sp.tail;
  const tdir = v3(-Math.cos(tl.hang), -Math.sin(tl.hang), 0);
  const legs = [0, 1, 2, 3].map((i) => {
    const L = i < 2 ? sp.fore : sp.hind;
    const z = (i % 2 === 0 ? -1 : 1) * L.z;
    const a = v3(L.x, L.y, z);
    const b = a.clone().add(v3(0, -L.len[0], 0));
    const c = b.clone().add(v3(0, -L.len[1], 0));
    const d = c.clone().add(v3(Math.sin(L.foot) * -L.len[2], -Math.cos(L.foot) * L.len[2], 0));
    return [a, b, c, d] as [V3, V3, V3, V3];
  });
  // The trunk's bottom under the spine.
  let belly = 1e9;
  for (const [, y, h] of sp.trunk) belly = Math.min(belly, y - h);
  return { spine: v3(sp.spine, trunkY(sp, sp.spine), 0), neck, head, ear, tail1: v3(tl.x, tl.y, 0), tail2: v3(tl.x, tl.y, 0).addScaledVector(tdir, tl.len * 0.5), legs, belly, headAx, headUp };
}

/** The trunk's centre height at x. */
function trunkY(sp: BeastSpec, x: number): number {
  const T = sp.trunk;
  for (let i = 0; i < T.length - 1; i++) {
    if (x <= T[i + 1][0]) {
      const u = (x - T[i][0]) / (T[i + 1][0] - T[i][0]);
      return T[i][1] + (T[i + 1][1] - T[i][1]) * Math.max(0, Math.min(1, u));
    }
  }
  return T[T.length - 1][1];
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** A thin tube along a polyline (antlers, horns), in the head's frame (ax forward, up, side). */
function prong(g: Builder, base: V3, ax: V3, up: V3, side: V3, pts: [number, number, number][], r0: number, r1: number, bone: number, sd: number, reg: number = R.HORN): void {
  const rings: Ring[] = pts.map(([a, u, s], i) => {
    const t = i / (pts.length - 1);
    return { p: base.clone().addScaledVector(ax, a).addScaledVector(up, u).addScaledVector(side, s * sd), up: ax.clone(), rh: r0 + (r1 - r0) * t, rw: r0 + (r1 - r0) * t, b0: bone, b1: bone, w: 0, reg };
  });
  g.loft(rings, 5);
}

/** Build a species' mesh (rest pose). */
export function buildBeast(sp: BeastSpec): THREE.BufferGeometry {
  const g = new Builder();
  const rest = restOf(sp);
  const X = v3(1, 0, 0);
  const Y = v3(0, 1, 0);
  const Z = v3(0, 0, 1);
  const wool = sp.wool ?? 0;

  // ---- Trunk: hips behind the spine, chest ahead, blended between. ----
  const T = sp.trunk;
  const span = T[T.length - 1][0] - T[0][0];
  const rings: Ring[] = [];
  for (let i = 0; i < T.length; i++) {
    const [x, y, h, w] = T[i];
    rings.push({ p: v3(x, y, 0), up: Y, rh: h, rw: w, b0: HIPS, b1: CHEST, w: smooth(sp.spine - span * 0.14, sp.spine + span * 0.14, x), reg: R.COAT, belly: 1, lump: wool });
    // Extra rings between the main ones (a smoother barrel).
    if (i < T.length - 1) {
      const [x2, y2, h2, w2] = T[i + 1];
      const xm = (x + x2) / 2;
      const bulge = i > 0 && i < T.length - 2 ? 1.02 : 1;
      rings.push({ p: v3(xm, (y + y2) / 2, 0), up: Y, rh: ((h + h2) / 2) * bulge, rw: ((w + w2) / 2) * bulge, b0: HIPS, b1: CHEST, w: smooth(sp.spine - span * 0.14, sp.spine + span * 0.14, xm), reg: R.COAT, belly: 1, lump: wool });
    }
  }
  g.loft(rings, 16);

  // ---- Neck: from inside the chest to the head. ----
  const nk = sp.neck;
  const nax = v3(Math.cos(nk.up), Math.sin(nk.up), 0);
  const nup = v3(-Math.sin(nk.up), Math.cos(nk.up), 0);
  const neckRings: Ring[] = [];
  for (const t of [-0.35, -0.12, 0.15, 0.45, 0.75, 1.0, 1.12]) {
    const u = Math.max(0, Math.min(1, t));
    const rh = nk.r0[0] + (nk.r1[0] - nk.r0[0]) * u;
    const rw = nk.r0[1] + (nk.r1[1] - nk.r0[1]) * u;
    const b0 = t < 0.3 ? CHEST : NECK;
    const b1 = t < 0.3 ? NECK : HEAD;
    const w = t < 0.3 ? smooth(-0.3, 0.3, t) : smooth(0.8, 1.1, t);
    neckRings.push({ p: rest.neck.clone().addScaledVector(nax, nk.len * t), up: nup, rh, rw, b0, b1, w, reg: R.COAT, belly: 1, lump: wool * 0.7 });
  }
  g.loft(neckRings, 12);
  if (nk.mane) {
    // A mane along the crest, from the poll to the withers.
    const mr: Ring[] = [];
    for (const t of [-0.1, 0.2, 0.5, 0.8, 1.05]) {
      const u = Math.max(0, Math.min(1, t));
      const rh = nk.r0[0] + (nk.r1[0] - nk.r0[0]) * u;
      mr.push({ p: rest.neck.clone().addScaledVector(nax, nk.len * t).addScaledVector(nup, rh * 0.86 + nk.mane * 0.35), up: nup, rh: nk.mane * (t < 0 ? 0.5 : 1), rw: 0.028, b0: t < 0.3 ? CHEST : NECK, b1: t < 0.3 ? NECK : HEAD, w: t < 0.3 ? smooth(-0.3, 0.3, t) : smooth(0.8, 1.1, t), reg: R.MANE });
    }
    g.loft(mr, 6);
  }

  // ---- Head: skull to muzzle. ----
  const hd = sp.head;
  const hax = rest.headAx;
  const hup = rest.headUp;
  const headRings: Ring[] = [];
  const prof: [number, number, number, number][] = [
    // t, height, width, region
    [-0.12, 0.55, 0.6, R.FACE],
    [0.0, 0.9, 0.92, R.FACE],
    [0.18, 1.0, 1.0, R.FACE],
    [0.38, 0.92, 0.88, R.FACE],
    [0.6, 0.0, 0.0, R.FACE],
    [0.8, -1, -1, R.MUZZLE],
    [0.94, -0.95, -0.92, R.MUZZLE],
    [1.0, -0.7, -0.7, R.NOSE],
  ];
  for (const [t, a, b, reg] of prof) {
    // Positive: fraction of the skull; 0: halfway to the muzzle; negative: fraction of the muzzle.
    const rh = a > 0 ? hd.h * a : a === 0 ? (hd.h + hd.mh) / 2 : hd.mh * -a;
    const rw = b > 0 ? hd.w * b : b === 0 ? (hd.w + hd.mw) / 2 : hd.mw * -b;
    // (The face line: the muzzle lies a little below the skull's middle.)
    const drop = -smooth(0.2, 0.9, t) * (hd.h - hd.mh) * 0.55;
    headRings.push({ p: rest.head.clone().addScaledVector(hax, hd.len * t).addScaledVector(hup, drop), up: hup, rh, rw, b0: HEAD, b1: HEAD, w: 0, reg, belly: 0.6 });
  }
  g.loft(headRings, 12);
  // Eyes.
  for (const sd of [-1, 1]) {
    const c = rest.head.clone().addScaledVector(hax, hd.len * 0.24).addScaledVector(hup, hd.h * 0.3).add(v3(0, 0, sd * hd.w * 0.86));
    const er = Math.max(0.008, hd.h * 0.16);
    g.loft(
      [-0.8, -0.3, 0.3, 0.8].map((t) => ({ p: c.clone().add(v3(0, 0, sd * er * t)), up: hax, rh: er * Math.sqrt(1 - t * t) * 1.1, rw: er * Math.sqrt(1 - t * t), b0: HEAD, b1: HEAD, w: 0, reg: R.EYE })),
      6,
    );
  }
  // Ears: a leaf, its face to the side and forward.
  const ea = sp.ear;
  [-1, 1].forEach((sd, i) => {
    const base = rest.ear[i];
    const side = v3(0, 0, sd);
    const d = hup.clone().multiplyScalar(Math.cos(ea.out)).addScaledVector(side, Math.sin(ea.out));
    d.multiplyScalar(Math.cos(ea.back)).addScaledVector(hax, -Math.sin(ea.back)).normalize();
    const bone = i === 0 ? EAR_L : EAR_R;
    const er: Ring[] = [0, 0.15, 0.45, 0.75, 1].map((t, k) => ({
      p: base.clone().addScaledVector(d, ea.len * t),
      up: hax,
      rh: ea.w * [0.35, 0.5, 0.5, 0.36, 0.06][k],
      rw: ea.w * [0.25, 0.14, 0.11, 0.09, 0.04][k],
      b0: HEAD,
      b1: bone,
      w: t < 0.1 ? 0.3 : 1,
      reg: ea.tip && t > 0.7 ? R.POINTS : R.COAT,
    }));
    g.loft(er, 6);
  });
  // Antlers.
  if (sp.antlers) {
    const s = sp.antlers;
    for (const sd of [-1, 1]) {
      const side = v3(0, 0, 1);
      const b = rest.head.clone().addScaledVector(hax, hd.len * 0.12).addScaledVector(hup, hd.h * 0.8).add(v3(0, 0, sd * hd.w * 0.35));
      const beam: [number, number, number][] = [
        [0, 0, 0],
        [-0.05, 0.1, 0.07],
        [-0.07, 0.2, 0.14],
        [-0.03, 0.3, 0.19],
        [0.05, 0.36, 0.2],
        [0.14, 0.38, 0.16],
      ].map(([a, u, z]) => [a * s, u * s, z * s]);
      prong(g, b, hax, hup, side, beam, 0.02 * s, 0.009 * s, HEAD, sd);
      const tine = (from: [number, number, number], to: [number, number, number]) => prong(g, b, hax, hup, side, [from, [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2, (from[2] + to[2]) / 2], to], 0.013 * s, 0.005 * s, HEAD, sd);
      tine([-0.045 * s, 0.08 * s, 0.06 * s], [0.04 * s, 0.13 * s, 0.07 * s]);
      tine([-0.06 * s, 0.22 * s, 0.15 * s], [-0.05 * s, 0.36 * s, 0.12 * s]);
      tine([0.0, 0.33 * s, 0.2 * s], [0.0, 0.48 * s, 0.17 * s]);
      tine([0.08 * s, 0.37 * s, 0.19 * s], [0.12 * s, 0.5 * s, 0.17 * s]);
    }
  }
  if (sp.horns) {
    for (const sd of [-1, 1]) {
      const side = v3(0, 0, 1);
      const b = rest.head.clone().addScaledVector(hax, hd.len * 0.1).addScaledVector(hup, hd.h * 0.75);
      if (sp.horns === 'goat')
        prong(g, b, hax, hup, side, [[0.02, 0, 0.03], [-0.02, 0.07, 0.04], [-0.08, 0.12, 0.055], [-0.15, 0.12, 0.07], [-0.2, 0.08, 0.08]], 0.02, 0.005, HEAD, sd);
      else prong(g, b, hax, hup, side, [[0.0, 0.0, 0.06], [0.0, 0.02, 0.13], [0.04, 0.06, 0.18], [0.08, 0.11, 0.19]], 0.028, 0.008, HEAD, sd);
    }
  }
  if (sp.beard) {
    const b = rest.head.clone().addScaledVector(hax, hd.len * 0.7).addScaledVector(hup, -hd.mh * 0.8);
    const dn = hup.clone().multiplyScalar(-1).addScaledVector(hax, -0.4).normalize();
    g.loft([0, 0.5, 1].map((t, k) => ({ p: b.clone().addScaledVector(dn, 0.08 * t), up: hax, rh: [0.018, 0.014, 0.004][k], rw: [0.014, 0.01, 0.003][k], b0: HEAD, b1: HEAD, w: 0, reg: R.MANE })), 5);
  }

  // ---- Tail ----
  const tl = sp.tail;
  const tdir = v3(-Math.cos(tl.hang), -Math.sin(tl.hang), 0);
  const tup = v3(-Math.sin(tl.hang), Math.cos(tl.hang), 0).multiplyScalar(Math.sign(Math.cos(tl.hang)) || 1);
  const tr: Ring[] = [];
  const steps = tl.hair ? [0, 0.15, 0.35, 0.55, 0.75, 0.9, 1] : [0, 0.2, 0.45, 0.7, 0.9, 1];
  for (const t of steps) {
    let r = tl.r;
    if (tl.bush) r *= 0.55 + tl.bush * Math.sin(Math.min(1, t * 1.05) * Math.PI) * 0.9 + (1 - tl.bush) * (1 - t) * 0.4;
    else if (tl.hair) r *= t < 0.45 ? 0.8 - t * 0.6 : 0.6 + (t - 0.45) * 2.2 * (1 - t) * 3;
    else r *= 1 - t * 0.55;
    const reg = tl.tip && t > 1 - tl.tip ? R.TIP : tl.hair && t > (tl.hair === true ? 0.62 : tl.hair) ? R.MANE : R.COAT;
    tr.push({ p: v3(tl.x, tl.y, 0).addScaledVector(tdir, tl.len * t), up: tup, rh: r * (tl.flat ? tl.flat : 1), rw: r, b0: t < 0.5 ? HIPS : TAIL1, b1: t < 0.5 ? TAIL1 : TAIL2, w: t < 0.5 ? smooth(-0.1, 0.25, t) : smooth(0.4, 0.7, t), reg, belly: tl.flat ? 1.6 : 0.5 });
  }
  g.loft(tr, tl.bush ? 10 : 7);

  // ---- Legs: straight down in the rest pose; the top blends into the body. ----
  for (let i = 0; i < 4; i++) {
    const L = i < 2 ? sp.fore : sp.hind;
    const [a, b, c, d] = rest.legs[i];
    const torso = i < 2 ? CHEST : HIPS;
    const u = LEG + i * 3;
    const lr: Ring[] = [];
    const add = (p: V3, r: [number, number], b0: number, b1: number, w: number, reg: number, up = X) => lr.push({ p, up, rh: r[0], rw: r[1], b0, b1, w, reg, belly: 0 });
    const lerp2 = (p: [number, number], q: [number, number], t: number): [number, number] => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
    const top = L.r[0];
    add(a.clone().add(v3(0, top[0] * 0.7, 0)), [top[0] * 0.75, top[1] * 0.9], torso, u, 0.25, R.LEG);
    add(a.clone(), top, torso, u, 0.75, R.LEG);
    add(a.clone().lerp(b, 0.5), lerp2(top, L.r[1], 0.55), u, u, 0, R.LEG);
    add(b.clone(), L.r[1], u, u + 1, 0.5, R.LEG);
    add(b.clone().lerp(c, 0.5), lerp2(L.r[1], L.r[2], 0.5), u + 1, u + 1, 0, L.paw ? R.POINTS : R.LEG);
    add(c.clone().add(v3(0, L.len[1] * 0.04, 0)), L.r[2], u + 1, u + 2, 0.5, R.POINTS);
    add(c.clone().lerp(d, 0.45), lerp2(L.r[2], L.r[3], 0.5), u + 2, u + 2, 0, R.POINTS);
    add(c.clone().lerp(d, 0.8), L.r[3], u + 2, u + 2, 0, L.paw ? R.POINTS : R.POINTS);
    const fdir = d.clone().sub(c).normalize();
    // The hoof (or paw), flaring to the ground.
    const hb = d.clone().addScaledVector(fdir, -L.hoof * 0.9);
    add(hb, [L.hoof * 0.9, L.hoof * 0.82], u + 2, u + 2, 0, L.paw ? R.POINTS : R.HOOF);
    add(d.clone().add(v3(L.paw ? L.hoof * 0.5 : L.hoof * 0.15, 0, 0)), [L.hoof * (L.paw ? 1.0 : 1.05), L.hoof * 0.92], u + 2, u + 2, 0, L.paw ? R.POINTS : R.HOOF);
    g.loft(lr, 8);
  }
  void Z;
  const geo = g.geometry();
  geo.userData.shared = true;
  return geo;
}
