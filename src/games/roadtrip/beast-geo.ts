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

// (WINTER and FLAGS are palette columns only: a breed's winter coat, and its pattern switches.)
export const R = { COAT: 0, BELLY: 1, POINTS: 2, MUZZLE: 3, HOOF: 4, EYE: 5, HORN: 6, FACE: 7, MANE: 8, TIP: 9, EARIN: 10, PATCH: 11, LEG: 12, NOSE: 13, UDDER: 14, WINTER: 15, FLAGS: 16 } as const;
export const NREG = 17;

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
  /**
   * Trunk cross-sections, rear to front: x, centre y, half height above the centre, half width;
   * and (optional) half height below it (a deep chest, a tucked flank), and squareness (2 an
   * ellipse, more a fuller, squarer barrel).
   */
  trunk: ([number, number, number, number] | [number, number, number, number, number] | [number, number, number, number, number, number])[];
  /** Bones under the hide: bumps on the trunk (x, y, z: mirrored when not 0; radius; height): hips, pins, withers, haunches. */
  bumps?: [number, number, number, number, number][];
  /** A cow's udder (its radius). */
  udder?: number;
  /** Where the trunk bends (hips behind, chest ahead). */
  spine: number;
  fore: LegSpec;
  hind: LegSpec;
  /** Neck: base (in the chest), length, rest angle up from forward, radii (depth, width) at the base and the top; a mane's height. */
  neck: { x: number; y: number; len: number; up: number; r0: [number, number]; r1: [number, number]; mane?: number; arch?: number; crest?: number; dew?: number };
  /** Head: length, rest angle (from forward; - is nose down), skull height and width, muzzle height and width. */
  /**
   * Head: length, rest angle (from forward; - is nose down), skull height and width, muzzle height and width.
   * `round`: a short rounded snout closing to a small nose (a rodent's), not a flat muzzle's end.
   * `eye`: the eyes' size (x the skull's height), how far along the head, how high on it, how far out (x its width).
   */
  head: { len: number; up: number; h: number; w: number; mh: number; mw: number; jaw?: number; sq?: number; poll?: number; round?: boolean; eye?: [number, number, number, number] };
  /** Ears: length, width, where along the head (0..1) and how high; up from the head, out to the side, back. */
  /**
   * Ears: length, width, where along the head (0..1) and how high; up from the head, out to the side, back.
   * `spoon`: long, broad and rounded at the end, with a pale lining inside (a rabbit's). `lay`: how far
   * back (radians) they're laid as it runs.
   */
  ear: { len: number; w: number; at: number; y: number; out: number; back: number; tip?: boolean; spoon?: boolean; lay?: number };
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
  // A white-tailed doe: slender, long-legged, big ears; a deep chest and a tucked flank; the
  // tail a broad flag, white beneath.
  deer: {
    name: 'deer',
    trunk: [
      [-0.56, 0.84, 0.05, 0.05],
      [-0.52, 0.84, 0.14, 0.1, 0.12],
      [-0.42, 0.83, 0.18, 0.135, 0.16],
      [-0.26, 0.81, 0.18, 0.14, 0.15],
      [-0.06, 0.8, 0.19, 0.15, 0.19],
      [0.14, 0.8, 0.21, 0.155, 0.24],
      [0.31, 0.82, 0.22, 0.14, 0.24],
      [0.43, 0.86, 0.19, 0.115, 0.19],
      [0.51, 0.89, 0.12, 0.08, 0.12],
      [0.55, 0.9, 0.04, 0.04],
    ],
    bumps: [
      [-0.4, 0.86, 0.1, 0.13, 0.022],
      [0.34, 0.85, 0.1, 0.1, 0.016],
      [0.4, 1.05, 0, 0.07, 0.015],
    ],
    spine: 0.02,
    fore: leg(0.36, 0.8, 0.1, [0.24, 0.3, 0.28], [[0.1, 0.06], [0.05, 0.036], [0.03, 0.026], [0.022, 0.02]], 0.026, 0, 1.6),
    hind: leg(-0.38, 0.84, 0.1, [0.3, 0.3, 0.3], [[0.14, 0.07], [0.065, 0.04], [0.032, 0.026], [0.022, 0.02]], 0.026, -0.08, 1.0),
    neck: { x: 0.38, y: 0.9, len: 0.46, up: 0.98, r0: [0.13, 0.085], r1: [0.065, 0.05], arch: 0.06 },
    head: { len: 0.32, up: -0.55, h: 0.088, w: 0.075, mh: 0.042, mw: 0.036, jaw: 0.25 },
    ear: { len: 0.19, w: 0.095, at: 0.12, y: 0.06, out: 0.85, back: 0.3, tip: true },
    tail: { x: -0.53, y: 0.95, len: 0.22, r: 0.055, hang: 1.3, flat: 0.5 },
    stride: [1.1, 1.6, 3.8],
    run: 'bound',
    gaits: [1.8, 4.2],
    shadow: [1.4, 0.55],
  },
  // A cow: a deep, square barrel on short legs, hip bones and pins standing out under the hide,
  // a dewlap under the short thick neck, a long broad head, an udder.
  cow: {
    name: 'cow',
    trunk: [
      [-0.96, 1.12, 0.08, 0.08, 0.08, 2.4],
      [-0.91, 1.13, 0.21, 0.19, 0.25, 2.6],
      [-0.78, 1.11, 0.26, 0.27, 0.33, 2.7],
      [-0.52, 1.07, 0.31, 0.33, 0.41, 2.6],
      [-0.16, 1.03, 0.36, 0.37, 0.47, 2.5],
      [0.2, 1.03, 0.37, 0.35, 0.47, 2.5],
      [0.48, 1.05, 0.35, 0.28, 0.45, 2.4],
      [0.66, 1.08, 0.28, 0.21, 0.35, 2.3],
      [0.77, 1.11, 0.17, 0.14, 0.2],
      [0.81, 1.13, 0.05, 0.05],
    ],
    bumps: [
      [-0.62, 1.36, 0.25, 0.1, 0.06],
      [-0.9, 1.33, 0.11, 0.07, 0.04],
      [-0.86, 1.37, 0, 0.09, 0.03],
      [0.48, 1.2, 0.27, 0.15, 0.03],
      [0.5, 1.4, 0, 0.12, 0.025],
    ],
    udder: 0.13,
    spine: -0.05,
    fore: leg(0.56, 1.0, 0.18, [0.3, 0.38, 0.33], [[0.2, 0.13], [0.1, 0.08], [0.07, 0.062], [0.058, 0.055]], 0.072, 0, 1.2),
    hind: leg(-0.68, 1.04, 0.18, [0.36, 0.36, 0.35], [[0.27, 0.13], [0.11, 0.075], [0.068, 0.058], [0.058, 0.055]], 0.072, -0.05, 0.8),
    neck: { x: 0.6, y: 1.14, len: 0.5, up: 0.14, r0: [0.3, 0.21], r1: [0.18, 0.13], dew: 0.14 },
    head: { len: 0.56, up: -1.0, h: 0.19, w: 0.17, mh: 0.13, mw: 0.13, jaw: 0.2, sq: 2.5 },
    ear: { len: 0.17, w: 0.09, at: 0.12, y: 0.04, out: 1.45, back: 0.25 },
    tail: { x: -0.92, y: 1.32, len: 0.85, r: 0.032, hang: 1.62, hair: true },
    stride: [1.6, 2.2, 3.2],
    run: 'gallop',
    gaits: [2.0, 4.2],
    shadow: [2.3, 0.9],
  },
  // A horse: long legs, a rounded rump and deep chest, a long arched neck with a crest and a mane,
  // a long head with a big jaw, a full hair tail.
  horse: {
    name: 'horse',
    trunk: [
      [-0.86, 1.26, 0.07, 0.07],
      [-0.8, 1.26, 0.24, 0.19, 0.22],
      [-0.66, 1.25, 0.31, 0.25, 0.3],
      [-0.4, 1.23, 0.3, 0.26, 0.31],
      [-0.1, 1.21, 0.29, 0.26, 0.35],
      [0.2, 1.23, 0.31, 0.25, 0.39],
      [0.46, 1.28, 0.31, 0.21, 0.39],
      [0.62, 1.34, 0.25, 0.165, 0.29],
      [0.71, 1.39, 0.13, 0.11, 0.14],
      [0.74, 1.41, 0.04, 0.04],
    ],
    bumps: [
      [0.46, 1.59, 0, 0.13, 0.05],
      [-0.52, 1.2, 0.23, 0.2, 0.04],
      [-0.5, 1.45, 0.2, 0.08, 0.025],
      [0.42, 1.27, 0.19, 0.16, 0.03],
    ],
    spine: -0.05,
    fore: leg(0.5, 1.22, 0.16, [0.34, 0.42, 0.42], [[0.18, 0.12], [0.09, 0.07], [0.055, 0.046], [0.045, 0.04]], 0.065, 0, 1.5),
    hind: leg(-0.62, 1.26, 0.16, [0.42, 0.42, 0.45], [[0.26, 0.12], [0.1, 0.068], [0.056, 0.046], [0.045, 0.04]], 0.065, -0.1, 1.0),
    neck: { x: 0.56, y: 1.42, len: 0.82, up: 0.95, r0: [0.28, 0.16], r1: [0.13, 0.09], mane: 0.09, arch: 0.16, crest: 1.25 },
    head: { len: 0.6, up: -1.05, h: 0.15, w: 0.12, mh: 0.095, mw: 0.08, jaw: 0.55 },
    ear: { len: 0.15, w: 0.05, at: 0.04, y: 0.07, out: 0.25, back: 0.15 },
    tail: { x: -0.84, y: 1.4, len: 1.0, r: 0.07, hang: 1.32, hair: 0.08 },
    stride: [1.9, 2.6, 3.4],
    run: 'gallop',
    gaits: [2.2, 4.6],
    shadow: [2.2, 0.8],
  },
  // A sheep: a big round cloud of fleece over the top of thin dark legs, a small dark face.
  sheep: {
    name: 'sheep',
    trunk: [
      [-0.58, 0.64, 0.06, 0.06],
      [-0.55, 0.64, 0.2, 0.19, 0.2],
      [-0.44, 0.62, 0.29, 0.27, 0.27],
      [-0.22, 0.61, 0.32, 0.3, 0.3],
      [0.02, 0.61, 0.33, 0.31, 0.3],
      [0.24, 0.63, 0.31, 0.29, 0.28],
      [0.38, 0.66, 0.25, 0.23, 0.22],
      [0.47, 0.69, 0.14, 0.14, 0.13],
      [0.51, 0.71, 0.04, 0.04],
    ],
    spine: -0.03,
    fore: leg(0.3, 0.55, 0.11, [0.16, 0.22, 0.19], [[0.08, 0.06], [0.03, 0.026], [0.02, 0.018], [0.017, 0.016]], 0.022, 0, 1.4),
    hind: leg(-0.34, 0.58, 0.11, [0.2, 0.2, 0.2], [[0.1, 0.07], [0.036, 0.028], [0.02, 0.018], [0.017, 0.016]], 0.022, -0.05, 0.9),
    neck: { x: 0.34, y: 0.74, len: 0.24, up: 0.7, r0: [0.22, 0.19], r1: [0.12, 0.1] },
    head: { len: 0.26, up: -0.9, h: 0.085, w: 0.07, mh: 0.05, mw: 0.045, jaw: 0.15, poll: 0.06 },
    ear: { len: 0.11, w: 0.045, at: 0.15, y: 0.02, out: 1.55, back: 0.3 },
    tail: { x: -0.58, y: 0.7, len: 0.14, r: 0.05, hang: 1.3 },
    wool: 0.05,
    stride: [0.9, 1.3, 2.0],
    run: 'bound',
    gaits: [1.4, 3.0],
    shadow: [1.3, 0.65],
  },
  // A lamb: a smaller fleece, longer legs for its size, a bigger head.
  lamb: {
    name: 'lamb',
    trunk: [
      [-0.37, 0.49, 0.05, 0.05],
      [-0.34, 0.49, 0.13, 0.12, 0.12],
      [-0.26, 0.48, 0.18, 0.16, 0.16],
      [-0.12, 0.47, 0.19, 0.17, 0.17],
      [0.04, 0.47, 0.19, 0.17, 0.17],
      [0.18, 0.49, 0.18, 0.16, 0.16],
      [0.27, 0.52, 0.13, 0.12, 0.12],
      [0.32, 0.54, 0.04, 0.04],
    ],
    spine: -0.02,
    fore: leg(0.2, 0.44, 0.07, [0.13, 0.18, 0.15], [[0.06, 0.045], [0.028, 0.024], [0.018, 0.016], [0.016, 0.015]], 0.019, 0, 1.4),
    hind: leg(-0.22, 0.46, 0.07, [0.16, 0.16, 0.16], [[0.075, 0.05], [0.03, 0.024], [0.018, 0.016], [0.016, 0.015]], 0.019, -0.05, 0.9),
    neck: { x: 0.22, y: 0.57, len: 0.18, up: 0.85, r0: [0.13, 0.11], r1: [0.08, 0.07] },
    head: { len: 0.2, up: -0.75, h: 0.075, w: 0.065, mh: 0.045, mw: 0.04, jaw: 0.1, poll: 0.035 },
    ear: { len: 0.09, w: 0.04, at: 0.15, y: 0.02, out: 1.5, back: 0.3 },
    tail: { x: -0.37, y: 0.55, len: 0.15, r: 0.035, hang: 1.2 },
    wool: 0.03,
    stride: [0.7, 1.0, 1.6],
    run: 'bound',
    gaits: [1.4, 3.0],
    shadow: [0.9, 0.45],
  },
  // A goat: lean, a straight back and a bony rump, horns curving back, a beard, a short upright tail.
  goat: {
    name: 'goat',
    trunk: [
      [-0.5, 0.66, 0.05, 0.05],
      [-0.47, 0.66, 0.12, 0.1, 0.12],
      [-0.38, 0.65, 0.17, 0.14, 0.16],
      [-0.2, 0.63, 0.19, 0.17, 0.2],
      [0.02, 0.62, 0.2, 0.18, 0.23],
      [0.22, 0.64, 0.19, 0.16, 0.23],
      [0.34, 0.67, 0.16, 0.13, 0.18],
      [0.41, 0.7, 0.09, 0.08, 0.1],
      [0.43, 0.71, 0.03, 0.03],
    ],
    bumps: [
      [-0.34, 0.8, 0.12, 0.06, 0.025],
      [0.27, 0.82, 0, 0.07, 0.02],
    ],
    spine: -0.03,
    fore: leg(0.28, 0.6, 0.09, [0.18, 0.24, 0.2], [[0.075, 0.05], [0.032, 0.027], [0.02, 0.018], [0.017, 0.016]], 0.021, 0, 1.4),
    hind: leg(-0.32, 0.62, 0.09, [0.22, 0.22, 0.21], [[0.1, 0.055], [0.037, 0.028], [0.02, 0.018], [0.017, 0.016]], 0.021, -0.06, 0.9),
    neck: { x: 0.32, y: 0.76, len: 0.3, up: 1.0, r0: [0.13, 0.09], r1: [0.07, 0.055], arch: 0.04 },
    head: { len: 0.27, up: -0.7, h: 0.08, w: 0.065, mh: 0.042, mw: 0.036, jaw: 0.2 },
    ear: { len: 0.12, w: 0.045, at: 0.15, y: 0.02, out: 1.35, back: 0.4 },
    tail: { x: -0.5, y: 0.74, len: 0.12, r: 0.025, hang: -0.6, flat: 0.5 },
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
    // (Crouched low: the haunches down by the ground, the long hind feet flat under them, short
    // forelegs; it stands up tall only when it sits up to look.)
    trunk: [
      [-0.15, 0.095, 0.04, 0.04],
      [-0.13, 0.1, 0.085, 0.078],
      [-0.07, 0.105, 0.1, 0.09],
      [0.02, 0.115, 0.095, 0.082],
      [0.085, 0.135, 0.08, 0.068],
      [0.125, 0.158, 0.062, 0.054],
      [0.15, 0.175, 0.03, 0.03],
    ],
    spine: -0.02,
    fore: leg(0.085, 0.1, 0.04, [0.04, 0.045, 0.035], [[0.028, 0.024], [0.013, 0.011], [0.01, 0.009], [0.009, 0.009]], 0.012, 0.15, 1.2, true),
    hind: leg(-0.085, 0.095, 0.058, [0.065, 0.06, 0.1], [[0.065, 0.05], [0.03, 0.02], [0.016, 0.014], [0.014, 0.014]], 0.016, -1.35, -0.4, true),
    // (Head, neck and shoulders one rounded form: the neck no thicker than the head it carries.)
    neck: { x: 0.1, y: 0.158, len: 0.05, up: 0.9, r0: [0.064, 0.056], r1: [0.048, 0.045] },
    head: { len: 0.115, up: -0.35, h: 0.054, w: 0.05, mh: 0.03, mw: 0.028, jaw: 0.3, round: true, eye: [0.22, 0.3, 0.35, 0.82] },
    // (Long broad spoons, held up and back; laid flat along the back as it runs.)
    ear: { len: 0.1, w: 0.042, at: 0.22, y: 0.015, out: 0.22, back: 0.6, spoon: true, lay: 1.2 },
    // (A round white puff.)
    tail: { x: -0.15, y: 0.135, len: 0.055, r: 0.03, hang: -0.4, tip: 1, bush: 1.3 },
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
      [-0.14, 0.17, 0.13, 0.135],
      [-0.02, 0.17, 0.135, 0.132],
      [0.12, 0.18, 0.115, 0.1],
      [0.2, 0.2, 0.075, 0.068],
      [0.23, 0.21, 0.03, 0.03],
    ],
    spine: -0.02,
    fore: leg(0.13, 0.14, 0.07, [0.05, 0.06, 0.04], [[0.04, 0.035], [0.022, 0.02], [0.018, 0.016], [0.017, 0.016]], 0.02, 0, 1.0, true),
    hind: leg(-0.14, 0.15, 0.07, [0.06, 0.06, 0.06], [[0.06, 0.05], [0.026, 0.022], [0.018, 0.016], [0.017, 0.016]], 0.02, -0.7, 0.5, true),
    neck: { x: 0.18, y: 0.24, len: 0.06, up: 0.6, r0: [0.095, 0.09], r1: [0.08, 0.075] },
    // (A broad flat-topped head, a short rounded snout, dark eyes set high; small round ears on
    // the sides of it.)
    head: { len: 0.145, up: -0.2, h: 0.072, w: 0.088, mh: 0.044, mw: 0.046, jaw: 0.2, sq: 2.5, round: true, eye: [0.22, 0.42, 0.42, 0.7] },
    ear: { len: 0.026, w: 0.042, at: 0.1, y: -0.016, out: 1.25, back: 0.5 },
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

export interface Ring {
  p: V3;
  /** The ring's "up" axis (its height is along it): the side with no belly. */
  up: V3;
  /** Half height (above the centre: `top` if set), half width; half height below the centre (default rh). */
  rh: number;
  rw: number;
  bot?: number;
  /** Squareness: 2 an ellipse, more a squarer section. */
  sq?: number;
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

interface LoftOpts {
  /** Rings added between each pair (a smooth spline through them): 0 none. */
  sub?: number;
  caps?: boolean;
  /** How far out to push a point (metres): bones under the hide. */
  bump?: (p: V3) => number;
  /** A vertex's bones, overriding the ring's (the hide over a haunch goes with the leg). */
  skin?: (p: V3, b0: number, b1: number, w: number) => [number, number, number];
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
/** A fleece: big soft lumps with smaller curls on them (-1..1). */
const fleece = (p: V3) => (noise3(p.x * 7, p.y * 7, p.z * 7) - 0.5) * 1.5 + (noise3(p.x * 19 + 5, p.y * 19, p.z * 19) - 0.5) * 0.7;

/** Catmull-Rom between b and c (a and d the neighbours), t 0..1. */
const cr = (a: number, b: number, c: number, d: number, t: number) => {
  const t2 = t * t;
  return 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t2 * t);
};

/** The rings with `sub` more between each pair, on a smooth spline (bones blended, regions kept in bands). */
function subdivide(rings: Ring[], sub: number): Ring[] {
  if (sub <= 0 || rings.length < 2) return rings;
  const n = rings.length;
  const out: Ring[] = [];
  const at = (i: number) => rings[Math.max(0, Math.min(n - 1, i))];
  for (let i = 0; i < n - 1; i++) {
    out.push(rings[i]);
    const a = at(i - 1);
    const b = rings[i];
    const c = rings[i + 1];
    const d = at(i + 2);
    for (let k = 1; k <= sub; k++) {
      const t = k / (sub + 1);
      const sc = (f: (r: Ring) => number) => {
        const lo = Math.min(f(b), f(c));
        const hi = Math.max(f(b), f(c));
        return Math.max(lo * 0.9, Math.min(hi * 1.1, cr(f(a), f(b), f(c), f(d), t)));
      };
      const p = v3(cr(a.p.x, b.p.x, c.p.x, d.p.x, t), cr(a.p.y, b.p.y, c.p.y, d.p.y, t), cr(a.p.z, b.p.z, c.p.z, d.p.z, t));
      // Bones: blend the two rings' weights, keep the two strongest.
      const wts = new Map<number, number>();
      const addW = (r: Ring, k2: number) => {
        wts.set(r.b0, (wts.get(r.b0) ?? 0) + (1 - r.w) * k2);
        wts.set(r.b1, (wts.get(r.b1) ?? 0) + r.w * k2);
      };
      addW(b, 1 - t);
      addW(c, t);
      const top = [...wts.entries()].sort((x, y) => y[1] - x[1]);
      const [B0, W0] = top[0];
      const [B1, W1] = top[1] ?? [B0, 0];
      // (Two rings on one and the same bone carry their weight as a place along the part (a bird's
      // neck: how far up it a ring is): it runs on smoothly between them, not back to 0.)
      const one = b.b0 === b.b1 && c.b0 === c.b1 && b.b0 === c.b0;
      out.push({
        p,
        up: b.up.clone().lerp(c.up, t).normalize(),
        rh: sc((r) => r.rh),
        rw: sc((r) => r.rw),
        bot: sc((r) => r.bot ?? r.rh),
        sq: (b.sq ?? 2) + ((c.sq ?? 2) - (b.sq ?? 2)) * t,
        b0: B0,
        b1: B1,
        w: one ? b.w + (c.w - b.w) * t : W1 / Math.max(1e-6, W0 + W1),
        reg: b.reg,
        belly: (b.belly ?? 0) + ((c.belly ?? 0) - (b.belly ?? 0)) * t,
        lump: (b.lump ?? 0) + ((c.lump ?? 0) - (b.lump ?? 0)) * t,
      });
    }
  }
  out.push(rings[n - 1]);
  return out;
}

/** Lofted tubes into one mesh: a vertex is a place, two bones and a weight, a region and how pale beneath (also the birds', bird-mesh.ts). */
export class Builder {
  /** 0 the full mesh; 1 a light one for far away (half the sides round each tube, no rings between). */
  constructor(readonly lod = 0) {}
  pos: number[] = [];
  bone: number[] = [];
  wt: number[] = [];
  reg: number[] = [];
  idx: number[] = [];

  vert(p: V3, b0: number, b1: number, w: number, reg: number, belly: number): number {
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
  loft(rings0: Ring[], seg = 10, o: LoftOpts = {}): void {
    const rings = subdivide(rings0, this.lod ? 0 : (o.sub ?? 0));
    if (this.lod) seg = Math.max(4, Math.round(seg * 0.55));
    const caps = o.caps ?? true;
    const n = rings.length;
    const base: number[] = [];
    const t = v3();
    const side = v3();
    const up = v3();
    const p = v3();
    const nr = v3();
    for (let i = 0; i < n; i++) {
      const r = rings[i];
      const a = rings[Math.max(0, i - 1)].p;
      const b = rings[Math.min(n - 1, i + 1)].p;
      t.subVectors(b, a).normalize();
      side.crossVectors(t, r.up).normalize();
      up.crossVectors(side, t).normalize();
      base.push(this.pos.length / 3);
      const e = 2 / (r.sq ?? 2);
      for (let k = 0; k < seg; k++) {
        const th = (k / seg) * Math.PI * 2;
        const c0 = Math.cos(th);
        const s0 = Math.sin(th);
        const c = Math.sign(c0) * Math.abs(c0) ** e;
        const s = Math.sign(s0) * Math.abs(s0) ** e;
        let rh = c >= 0 ? r.rh : (r.bot ?? r.rh);
        let rw = r.rw;
        // (The outward direction, for lumps and bumps.)
        nr.copy(up).multiplyScalar(c0 / Math.max(1e-4, rh)).addScaledVector(side, s0 / Math.max(1e-4, rw)).normalize();
        p.copy(r.p).addScaledVector(up, c * rh).addScaledVector(side, s * rw);
        if (r.lump) {
          const l = 1 + (fleece(p) * r.lump) / Math.max(rh, rw);
          rh *= l;
          rw *= l;
          p.copy(r.p).addScaledVector(up, c * rh).addScaledVector(side, s * rw);
        }
        if (o.bump) p.addScaledVector(nr, o.bump(p));
        const belly = Math.min(1, (r.belly ?? 0) * Math.min(1, Math.max(0, -c * 2.4 - 1.0)));
        const [b0, b1, w] = o.skin ? o.skin(p, r.b0, r.b1, r.w) : [r.b0, r.b1, r.w];
        this.vert(p, b0, b1, w, r.reg, belly);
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

  /** A ball (an udder, an eye), its region, on one bone. */
  ball(c: V3, rx: number, ry: number, rz: number, bone: number, reg: number, seg = 8): void {
    const rings: Ring[] = [];
    const n = 5;
    for (let i = 0; i <= n; i++) {
      const a = -Math.PI / 2 + (i / n) * Math.PI;
      const k = Math.max(0.05, Math.cos(a));
      rings.push({ p: c.clone().add(v3(0, Math.sin(a) * ry, 0)), up: v3(1, 0, 0), rh: rx * k, rw: rz * k, b0: bone, b1: bone, w: 0, reg });
    }
    this.loft(rings, seg);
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
  for (const T of sp.trunk) belly = Math.min(belly, T[1] - (T[4] ?? T[2]));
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
  g.loft(rings, 6, { sub: 1 });
}

/**
 * Where a leg goes into the body there'd be a crease: two surfaces meeting at an angle, lit
 * differently. The top rings of each leg take the normal of the body's hide nearest them, fading
 * down the leg, so the light runs on across the join.
 */
function smoothJoins(geo: THREE.BufferGeometry, t0: number, t1: number, legAt: number[], seg: number): void {
  const P = geo.attributes.position.array as Float32Array;
  const N = geo.attributes.normal.array as Float32Array;
  // (Ring 0 is inside the body, ring 1 where the leg comes out of it, ring 2 below.)
  const K = [1, 0.85, 0.45];
  for (const start of legAt) {
    for (let r = 0; r < K.length; r++)
      for (let k = 0; k < seg; k++) {
        const i = start + r * seg + k;
        let best = 1e9;
        let bi = -1;
        for (let j = t0; j < t1; j++) {
          const d = (P[i * 3] - P[j * 3]) ** 2 + (P[i * 3 + 1] - P[j * 3 + 1]) ** 2 + (P[i * 3 + 2] - P[j * 3 + 2]) ** 2;
          if (d < best) {
            best = d;
            bi = j;
          }
        }
        if (bi < 0) continue;
        const w = K[r];
        const nx = N[i * 3] * (1 - w) + N[bi * 3] * w;
        const ny = N[i * 3 + 1] * (1 - w) + N[bi * 3 + 1] * w;
        const nz = N[i * 3 + 2] * (1 - w) + N[bi * 3 + 2] * w;
        const l = Math.hypot(nx, ny, nz) || 1;
        N[i * 3] = nx / l;
        N[i * 3 + 1] = ny / l;
        N[i * 3 + 2] = nz / l;
      }
  }
  geo.attributes.normal.needsUpdate = true;
}

/** Build a species' mesh (rest pose): `lod` 1 a light one for far away. */
export function buildBeast(sp: BeastSpec, lod = 0): THREE.BufferGeometry {
  const g = new Builder(lod);
  const rest = restOf(sp);
  const X = v3(1, 0, 0);
  const Y = v3(0, 1, 0);
  const wool = sp.wool ?? 0;

  // ---- Trunk: hips behind the spine, chest ahead, blended between; bones under the hide; the
  // hide over the haunches and shoulders moving a little with the legs. ----
  const T = sp.trunk;
  const span = T[T.length - 1][0] - T[0][0];
  const rings: Ring[] = T.map((r) => {
    const [x, y, h, w] = r;
    return { p: v3(x, y, 0), up: Y, rh: h, rw: w, bot: r[4] ?? h, sq: r[5] ?? 2, b0: HIPS, b1: CHEST, w: smooth(sp.spine - span * 0.14, sp.spine + span * 0.14, x), reg: R.COAT, belly: 1, lump: wool };
  });
  const bumps = sp.bumps ?? [];
  const bump = (p: V3) => {
    let o = 0;
    for (const [x, y, z, r, h] of bumps) {
      const dz = z === 0 ? p.z : Math.abs(p.z) - z;
      const d2 = (p.x - x) ** 2 + (p.y - y) ** 2 + dz * dz;
      o += h * Math.exp(-d2 / (r * r));
    }
    return o;
  };
  const legSkin = (p: V3, b0: number, b1: number, w: number): [number, number, number] => {
    const torso = w > 0.5 ? b1 : b0;
    let best = 0;
    let bone = -1;
    for (let i = 0; i < 4; i++) {
      const L = i < 2 ? sp.fore : sp.hind;
      const sd = i % 2 === 0 ? -1 : 1;
      if (p.z * sd < L.z * 0.3) continue;
      const r0 = L.r[0][0];
      const dx = (p.x - L.x) / (r0 * 1.5);
      const dy = (p.y - (L.y - r0 * 0.5)) / (r0 * 1.7);
      const k = Math.exp(-(dx * dx + dy * dy)) * (p.y < L.y + r0 * 0.3 ? 1 : 0.4);
      if (k > best) {
        best = k;
        bone = LEG + i * 3;
      }
    }
    if (best < 0.06) return [b0, b1, w];
    return [torso, bone, Math.min(0.5, best * 0.55)];
  };
  const trunk0 = g.pos.length / 3;
  g.loft(rings, 16, { sub: 1, bump, skin: legSkin });
  const trunk1 = g.pos.length / 3;
  /** Where each leg's tube starts (its vertices), for smoothing its join into the body below. */
  const legAt: number[] = [];
  // The udder, between the hind legs.
  if (sp.udder) {
    const u = sp.udder;
    const hx = sp.hind.x + 0.2;
    const c = v3(hx, trunkY(sp, hx) - (T[3][4] ?? T[3][2]) * 0.9 - u * 0.2, 0);
    g.ball(c, u * 1.1, u, u * 1.05, HIPS, R.UDDER, 10);
    for (const [dx, dz] of [
      [-1, -1],
      [-1, 1],
      [1, -1],
      [1, 1],
    ])
      g.loft(
        [0, 1].map((t) => ({ p: c.clone().add(v3(dx * u * 0.45, -u * 0.75 - t * u * 0.45, dz * u * 0.45)), up: X, rh: u * 0.14 * (1 - t * 0.3), rw: u * 0.14 * (1 - t * 0.3), b0: HIPS, b1: HIPS, w: 0, reg: R.UDDER })),
        5,
      );
  }

  // ---- Neck: from inside the chest to the head, along a curve (a horse's arched crest), deeper
  // at the base (a cow's dewlap). ----
  const nk = sp.neck;
  const nax = v3(Math.cos(nk.up), Math.sin(nk.up), 0);
  const nup = v3(-Math.sin(nk.up), Math.cos(nk.up), 0);
  const arch = (nk.arch ?? 0) * nk.len;
  const neckAt = (t: number, out: V3) => {
    out.copy(rest.neck).addScaledVector(nax, nk.len * t);
    if (t > 0 && t < 1) out.addScaledVector(nup, arch * 4 * t * (1 - t));
    return out;
  };
  const neckRings: Ring[] = [];
  for (const t of [-0.35, -0.12, 0.15, 0.35, 0.55, 0.75, 0.92, 1.05, 1.14]) {
    const u = Math.max(0, Math.min(1, t));
    const rh = nk.r0[0] + (nk.r1[0] - nk.r0[0]) * u;
    const rw = nk.r0[1] + (nk.r1[1] - nk.r0[1]) * u;
    const b0 = t < 0.3 ? CHEST : NECK;
    const b1 = t < 0.3 ? NECK : HEAD;
    const w = t < 0.3 ? smooth(-0.3, 0.3, t) : smooth(0.8, 1.1, t);
    const crest = 1 + ((nk.crest ?? 1) - 1) * Math.sin(Math.PI * Math.min(1, Math.max(0, t * 1.4)));
    const dew = (nk.dew ?? 0) * Math.max(0, 1 - Math.abs(t - 0.25) / 0.45);
    neckRings.push({ p: neckAt(t, v3()), up: nup, rh: rh * crest, rw, bot: rh + dew, b0, b1, w, reg: R.COAT, belly: 1, lump: wool * 0.7 });
  }
  g.loft(neckRings, 12, { sub: 1 });
  if (nk.mane) {
    // A mane along the crest, from the poll to the withers.
    const mr: Ring[] = [];
    for (const t of [-0.12, 0.1, 0.3, 0.5, 0.7, 0.9, 1.06]) {
      const u = Math.max(0, Math.min(1, t));
      const rh = nk.r0[0] + (nk.r1[0] - nk.r0[0]) * u;
      const crest = 1 + ((nk.crest ?? 1) - 1) * Math.sin(Math.PI * Math.min(1, Math.max(0, t * 1.4)));
      mr.push({ p: neckAt(t, v3()).addScaledVector(nup, rh * crest * 0.9 + nk.mane * 0.3), up: nup, rh: nk.mane * (t < 0 ? 0.4 : t > 1 ? 0.6 : 1), rw: 0.026, b0: t < 0.3 ? CHEST : NECK, b1: t < 0.3 ? NECK : HEAD, w: t < 0.3 ? smooth(-0.3, 0.3, t) : smooth(0.8, 1.1, t), reg: R.MANE });
    }
    g.loft(mr, 6, { sub: 1 });
  }

  // ---- Head: skull to muzzle, a jaw behind. ----
  const hd = sp.head;
  const hax = rest.headAx;
  const hup = rest.headUp;
  const headRings: Ring[] = [];
  const prof: [number, number, number, number][] = [
    // t, height, width, region
    [-0.14, 0.5, 0.55, R.FACE],
    [-0.02, 0.88, 0.9, R.FACE],
    [0.14, 1.0, 1.0, R.FACE],
    [0.34, 0.92, 0.88, R.FACE],
    [0.56, 0.0, 0.0, R.FACE],
    [0.78, -1, -1, R.MUZZLE],
    [0.93, -0.96, -0.94, R.MUZZLE],
    [1.0, -0.72, -0.72, R.NOSE],
  ];
  if (hd.round)
    prof.splice(
      0,
      prof.length,
      [-0.14, 0.5, 0.55, R.FACE],
      [-0.02, 0.9, 0.92, R.FACE],
      [0.16, 1.0, 1.0, R.FACE],
      [0.38, 0.9, 0.92, R.FACE],
      [0.58, 0.0, 0.0, R.FACE],
      [0.74, -1, -1, R.MUZZLE],
      [0.87, -0.92, -0.92, R.MUZZLE],
      [0.95, -0.66, -0.68, R.MUZZLE],
      [1.0, -0.26, -0.3, R.NOSE],
    );
  const jaw = hd.jaw ?? 0;
  for (const [t, a, b, reg] of prof) {
    // Positive: fraction of the skull; 0: halfway to the muzzle; negative: fraction of the muzzle.
    const rh = a > 0 ? hd.h * a : a === 0 ? (hd.h + hd.mh) / 2 : hd.mh * -a;
    const rw = b > 0 ? hd.w * b : b === 0 ? (hd.w + hd.mw) / 2 : hd.mw * -b;
    // (The face line: the muzzle lies a little below the skull's middle.)
    const drop = -smooth(0.2, 0.9, t) * (hd.h - hd.mh) * 0.55;
    const jw = jaw * hd.h * Math.max(0, 1 - Math.abs(t - 0.12) / 0.4);
    headRings.push({ p: rest.head.clone().addScaledVector(hax, hd.len * t).addScaledVector(hup, drop - jw * 0.3), up: hup, rh: rh + jw * 0.3, rw: rw * (1 + jw * 0.6), bot: rh + jw, sq: hd.sq ?? 2, b0: HEAD, b1: HEAD, w: 0, reg, belly: 0.6 });
  }
  g.loft(headRings, 12, { sub: 1 });
  // A woolly cap (a sheep's poll), a cow's poll.
  if (hd.poll) {
    const c = rest.head.clone().addScaledVector(hax, hd.len * 0.02).addScaledVector(hup, hd.h * 0.55);
    g.ball(c, hd.w * 0.95 + hd.poll * 0.3, hd.h * 0.45 + hd.poll, hd.w * 0.95 + hd.poll * 0.3, HEAD, wool ? R.COAT : R.FACE, 10);
  }
  // Eyes.
  for (const sd of [-1, 1]) {
    const [ek, ea, eu, es] = hd.eye ?? [0.16, 0.24, 0.3, 0.86];
    const c = rest.head.clone().addScaledVector(hax, hd.len * ea).addScaledVector(hup, hd.h * eu).add(v3(0, 0, sd * hd.w * es));
    const er = Math.max(0.008, hd.h * ek);
    g.loft(
      [-0.8, -0.3, 0.3, 0.8].map((t) => ({ p: c.clone().add(v3(0, 0, sd * er * t)), up: hax, rh: er * Math.sqrt(1 - t * t) * 1.1, rw: er * Math.sqrt(1 - t * t), b0: HEAD, b1: HEAD, w: 0, reg: R.EYE })),
      6,
    );
  }
  // Ears: a leaf, cupped, its face to the side and forward.
  const ea = sp.ear;
  [-1, 1].forEach((sd, i) => {
    const base = rest.ear[i];
    const side = v3(0, 0, sd);
    const d = hup.clone().multiplyScalar(Math.cos(ea.out)).addScaledVector(side, Math.sin(ea.out));
    d.multiplyScalar(Math.cos(ea.back)).addScaledVector(hax, -Math.sin(ea.back)).normalize();
    const bone = i === 0 ? EAR_L : EAR_R;
    // (Which way the ear's hollow faces: forward; a rabbit's spoons half out to the side, so
    // from the side you see their breadth, not their edge.)
    const face = ea.spoon ? hax.clone().multiplyScalar(0.62).addScaledVector(side, 0.78).normalize() : hax;
    const er: Ring[] = [0, 0.15, 0.4, 0.65, 0.85, 1].map((t, k) => ({
      p: base.clone().addScaledVector(d, ea.len * t),
      up: face,
      // (The broad face of the ear forward, its edge to the front: cupped toward what it hears.)
      rh: ea.w * (ea.spoon ? [0.2, 0.12, 0.1, 0.09, 0.08, 0.04] : [0.24, 0.14, 0.11, 0.09, 0.07, 0.03])[k],
      rw: ea.w * (ea.spoon ? [0.26, 0.42, 0.5, 0.5, 0.4, 0.12] : [0.32, 0.48, 0.52, 0.44, 0.26, 0.04])[k],
      b0: HEAD,
      b1: bone,
      w: t < 0.1 ? 0.3 : 1,
      reg: ea.tip && t > 0.7 ? R.POINTS : t > 0.1 && t < 0.9 ? R.COAT : R.COAT,
    }));
    g.loft(er, 8, { sub: 1 });
    // A spoon of an ear has a pale, pinkish lining on its inner (front) face.
    if (ea.spoon)
      g.loft(
        [0.12, 0.4, 0.65, 0.88].map((t, k) => ({
          p: base.clone().addScaledVector(d, ea.len * t).addScaledVector(face, ea.w * [0.07, 0.07, 0.065, 0.05][k]),
          up: face,
          rh: ea.w * 0.035,
          rw: ea.w * [0.26, 0.36, 0.34, 0.2][k],
          b0: HEAD,
          b1: bone,
          w: 1,
          reg: R.EARIN,
        })),
        6,
        { sub: 1 },
      );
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
    tr.push({ p: v3(tl.x, tl.y, 0).addScaledVector(tdir, tl.len * t), up: tup, rh: r * (tl.flat ? tl.flat : 1), rw: r, b0: t < 0.5 ? HIPS : TAIL1, b1: t < 0.5 ? TAIL1 : TAIL2, w: t < 0.5 ? smooth(-0.1, 0.25, t) : smooth(0.4, 0.7, t), reg, belly: tl.flat ? 1.6 : 0.5, lump: wool * 0.5 });
  }
  g.loft(tr, tl.bush ? 12 : 9, { sub: 1 });

  // ---- Legs: straight down in the rest pose; the top buried in the body (the haunch and shoulder
  // are the trunk's); a muscled forearm and gaskin, knobbly knees and hocks, a fetlock, a hoof. ----
  for (let i = 0; i < 4; i++) {
    const L = i < 2 ? sp.fore : sp.hind;
    const fore = i < 2;
    const [a, b, c, d] = rest.legs[i];
    const torso = fore ? CHEST : HIPS;
    const u = LEG + i * 3;
    const lr: Ring[] = [];
    const add = (p: V3, r: [number, number], b0: number, b1: number, w: number, reg: number) => lr.push({ p, up: X, rh: r[0], rw: r[1], b0, b1, w, reg, belly: 0, lump: wool && reg === R.COAT ? wool * 0.5 : 0 });
    const lerp2 = (p: [number, number], q: [number, number], t: number): [number, number] => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
    const k2 = (p: [number, number], k: number, kw = k): [number, number] => [p[0] * k, p[1] * kw];
    const top = L.r[0];
    const r1 = L.r[1];
    const r2 = L.r[2];
    const r3 = L.r[3];
    // (A fleece comes down over the top of a sheep's legs; the top of any leg is the body's coat,
    // so there's no line of colour where it joins.)
    const upper = wool ? R.COAT : R.LEG;
    const joinReg = R.COAT;
    // (Inward a little at the top, so the leg's top stays inside the body.)
    const inz = v3(0, 0, -Math.sign(a.z) * L.z * 0.25);
    // (A foreleg's top sits back under the shoulder, not out in front of the chest.)
    const fb = fore ? 0.7 : 1;
    const back = v3(fore ? -top[0] * 0.25 : 0, 0, 0);
    // (Narrow across, so the top of the leg stays inside the body's side and comes out underneath:
    // no corner of it shows through the flank.)
    add(a.clone().add(v3(0, top[0] * 0.8, 0)).add(inz).add(back), k2(top, 0.6 * fb, 0.45), torso, u, 0.1, joinReg);
    add(a.clone().add(inz.clone().multiplyScalar(0.5)).add(back), k2(top, fb, 0.62), torso, u, 0.6, joinReg);
    add(a.clone().lerp(b, 0.55), lerp2(top, r1, 0.5), u, u, 0, upper);
    add(b.clone(), r1, u, u + 1, 0.5, wool ? (L.paw ? R.LEG : R.LEG) : R.LEG);
    // The forearm or gaskin: muscle at the top, tapering to the joint.
    add(b.clone().lerp(c, 0.3), k2(r1, 1.06), u + 1, u + 1, 0, L.paw ? R.POINTS : R.LEG);
    add(b.clone().lerp(c, 0.78), lerp2(r1, r2, 0.72), u + 1, u + 1, 0, L.paw ? R.POINTS : R.LEG);
    // The knee (or hock, its point behind).
    const kn = c.clone().add(v3(fore ? 0 : -r2[0] * 0.3, L.len[1] * 0.03, 0));
    add(kn, k2(r2, fore ? 1.18 : 1.3, 1.1), u + 1, u + 2, 0.5, R.POINTS);
    add(c.clone().lerp(d, 0.18), k2(r2, 0.92), u + 2, u + 2, 0, R.POINTS);
    // The cannon, the fetlock, the pastern, the hoof (or a paw).
    add(c.clone().lerp(d, 0.5), r3, u + 2, u + 2, 0, R.POINTS);
    const fdir = d.clone().sub(c).normalize();
    if (L.paw) {
      add(c.clone().lerp(d, 0.78), k2(r3, 1.05), u + 2, u + 2, 0, R.POINTS);
      add(d.clone().addScaledVector(fdir, -L.hoof * 0.7).add(v3(L.hoof * 0.25, 0, 0)), [L.hoof * 1.0, L.hoof * 0.9], u + 2, u + 2, 0, R.POINTS);
      add(d.clone().add(v3(L.hoof * 0.6, 0, 0)), [L.hoof * 0.95, L.hoof * 0.88], u + 2, u + 2, 0, R.POINTS);
    } else {
      add(c.clone().lerp(d, 0.7), k2(r3, 1.28, 1.15), u + 2, u + 2, 0, R.POINTS);
      add(c.clone().lerp(d, 0.8).add(v3(L.hoof * 0.12, 0, 0)), k2(r3, 0.98), u + 2, u + 2, 0, R.POINTS);
      add(d.clone().addScaledVector(fdir, -L.hoof * 0.95).add(v3(L.hoof * 0.18, 0, 0)), [L.hoof * 0.82, L.hoof * 0.76], u + 2, u + 2, 0, R.HOOF);
      add(d.clone().add(v3(L.hoof * 0.22, 0, 0)), [L.hoof * 1.08, L.hoof * 0.94], u + 2, u + 2, 0, R.HOOF);
    }
    legAt.push(g.pos.length / 3);
    g.loft(lr, 8);
  }
  const geo = g.geometry();
  smoothJoins(geo, trunk0, trunk1, legAt, g.lod ? Math.max(4, Math.round(8 * 0.55)) : 8);
  geo.userData.shared = true;
  return geo;
}
