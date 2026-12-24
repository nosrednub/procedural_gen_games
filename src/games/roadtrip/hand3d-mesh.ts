// The child's arm as one smooth skinned surface, sculpted once at load.
//
// The shape is a signed distance field (round cones for the finger bones, a domed
// slab and pads for the palm, a lofted oval forearm, the upper arm in a T-shirt
// sleeve), blended where flesh joins flesh, then meshed with surface nets on a
// 1.2 mm grid (a coarse pass first, exact values only near the surface) and given
// normals from the field's gradient, smoothed for the flat painted tones (hand3d-ink.ts). Each vertex also gets skin weights
// (by which part of the body it belongs to and where along that part's bones),
// baked ambient occlusion, and a few masks the paint uses: nails, joints, the palm's
// side, cloth. The triangles come in two groups: the arm, and a thinned shell of it that
// the ink outline is drawn from.
//
// Bind space: the wrist joint at the origin, the hand along +x, the back of the hand
// +y, the little finger's side +z (a right hand, palm down: the thumb is at -z), the
// forearm and upper arm straight back along -x. The fingers are spread in the bind
// pose (more than any pose spreads them) so no finger is meshed fused to the next.
import * as THREE from 'three';
import { CHILD } from './child-body';
import { smoothNormals, thinShell } from './hand3d-ink';

type V3 = [number, number, number];

// ---- The skeleton (metres; an 8-year-old's, child-body.ts) ----
export const UPPER = CHILD.upperArm;
/** The forearm, elbow to wrist: the hand (wrist to fingertip, 0.136) a little over three quarters of it, as a child's is (child-body.ts). */
export const FORE = CHILD.forearm;
/** The arm's girth (child-body.ts): the forearm's and upper arm's cross-sections are scaled by it. */
const GIRTH = CHILD.armGirth;
export const ELBOW_X = -FORE;
export const SHOULDER_X = -FORE - UPPER;
/** Where the T-shirt's sleeve ends: a little over half way down the upper arm. */
export const SLEEVE_HEM = SHOULDER_X + UPPER * 0.57;
/** Where a long sleeve ends: its cuff, just short of the wrist (which bends at 0, the hand's skin from -0.012). */
export const CUFF_X = -0.021;
/** How far either side of the elbow (m) a long sleeve goes round the bend with it (hand3d-mat.ts turns it there). */
export const CLOTH_BEND = 0.036;
export interface FingerDef {
  /** The knuckle (MCP joint). */
  mcp: V3;
  /** Lengths of the three bones, knuckle to tip. */
  len: [number, number, number];
  /** Radius at the knuckle, the middle joint, the last joint, the tip. */
  r: [number, number, number, number];
  /** Spread in the bind pose (radians, + toward the little finger). */
  bindFan: number;
}
// (The knuckles sit at about 45% of the hand's length, so the middle finger from its knuckle is a little longer than
// the back of the hand; the skin between the fingers comes a good way past them (dSlab). Set further out, where the
// fingers part, they left a long palm with stubs on it.)
export const FINGERS: FingerDef[] = [
  { mcp: [0.0588, 0.0, -0.0232], len: [0.0338, 0.0197, 0.0148], r: [0.0082, 0.0074, 0.0066, 0.0057], bindFan: -0.4 },
  { mcp: [0.0612, 0.0006, -0.0075], len: [0.0367, 0.0232, 0.0157], r: [0.0084, 0.0076, 0.0068, 0.0058], bindFan: -0.13 },
  { mcp: [0.0588, 0.0, 0.0083], len: [0.0338, 0.0222, 0.0152], r: [0.008, 0.0072, 0.0064, 0.0055], bindFan: 0.13 },
  { mcp: [0.0532, -0.0014, 0.023], len: [0.0278, 0.0163, 0.0133], r: [0.0071, 0.0064, 0.0058, 0.005], bindFan: 0.4 },
];
/** The thumb: its base (CMC joint) in the heel of the hand, its three bones, its bind direction and nail side. */
export const THUMB = {
  cmc: [0.013, -0.0068, -0.0165] as V3,
  len: [0.0315, 0.0245, 0.0205] as [number, number, number],
  r: [0.0106, 0.0094, 0.0083, 0.0069],
  // (Out beside the palm and hardly below it, the nail turned up and out: it bends in toward the index finger and
  // down, as a thumb does. Set well below the palm, it hung under the flat hand.)
  dir: new THREE.Vector3(0.68, -0.15, -0.71).normalize(),
  nail: new THREE.Vector3(0.18, 0.62, -0.76),
};

// Bone indices.
export const B_UPPER = 0;
/**
 * Four forearm bones from the elbow to the wrist. They all hold the elbow hinge's frame; the
 * forearm's twist is applied per point in the skin shader (hand3d-mat.ts), exactly, not in steps.
 */
export const B_FA = 1;
export const FA_X = [ELBOW_X, ELBOW_X * (2 / 3), ELBOW_X / 3, 0];
export const B_HAND = 5;
/** Where the skin between the fingers ends, out from the wrist (m): the crease at a finger's root is there, past its knuckle. */
const WEB = 0.0672;
/** The palm's far edge, curved back toward the little finger (m less than WEB at z). */
const webBack = (z: number) => (z > 0 ? 9.5 : 3.5) * z * z;
/** Finger k, bone j (0 proximal .. 2 distal). */
export const B_FINGER = 6;
export const B_THUMB = 18;
export const NBONES = 21;

/** Bind frames of every bone: a joint position and an orientation (x along the bone, y its back, z = x × y). */
export function bindFrames(): THREE.Matrix4[] {
  const m: THREE.Matrix4[] = [];
  const frame = (p: V3 | THREE.Vector3, x: THREE.Vector3, yHint: THREE.Vector3) => {
    const X = x.clone().normalize();
    const Y = yHint.clone().addScaledVector(X, -yHint.dot(X)).normalize();
    const Z = new THREE.Vector3().crossVectors(X, Y);
    const M = new THREE.Matrix4().makeBasis(X, Y, Z);
    const P = Array.isArray(p) ? new THREE.Vector3(...p) : p;
    M.setPosition(P);
    return M;
  };
  const X = new THREE.Vector3(1, 0, 0);
  const Y = new THREE.Vector3(0, 1, 0);
  m[B_UPPER] = frame([SHOULDER_X, 0, 0], X, Y);
  for (let i = 0; i < 4; i++) m[B_FA + i] = frame([FA_X[i], 0, 0], X, Y);
  m[B_HAND] = frame([0, 0, 0], X, Y);
  FINGERS.forEach((f, k) => {
    const d = new THREE.Vector3(Math.cos(f.bindFan), 0, Math.sin(f.bindFan));
    let p = new THREE.Vector3(...f.mcp);
    for (let j = 0; j < 3; j++) {
      m[B_FINGER + k * 3 + j] = frame(p.clone(), d, Y);
      p = p.clone().addScaledVector(d, f.len[j]);
    }
  });
  let p = new THREE.Vector3(...THUMB.cmc);
  for (let j = 0; j < 3; j++) {
    m[B_THUMB + j] = frame(p.clone(), THUMB.dir, THUMB.nail);
    p = p.clone().addScaledVector(THUMB.dir, THUMB.len[j]);
  }
  return m;
}

// ---- Distance field ----
const smin = (a: number, b: number, k: number) => {
  if (k <= 0) return Math.min(a, b);
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};
const smax = (a: number, b: number, k: number) => -smin(-a, -b, k);

/** A round cone from a (radius r1) to b (radius r2). */
interface Cone {
  ax: number; ay: number; az: number;
  bx: number; by: number; bz: number;
  r1: number; r2: number;
  // derived
  ux: number; uy: number; uz: number; l: number;
  lo: V3; hi: V3;
}
function cone(a: V3 | THREE.Vector3, b: V3 | THREE.Vector3, r1: number, r2: number): Cone {
  const A = Array.isArray(a) ? a : [a.x, a.y, a.z];
  const Bv = Array.isArray(b) ? b : [b.x, b.y, b.z];
  const dx = Bv[0] - A[0], dy = Bv[1] - A[1], dz = Bv[2] - A[2];
  const l = Math.hypot(dx, dy, dz);
  const R = Math.max(r1, r2);
  return {
    ax: A[0], ay: A[1], az: A[2], bx: Bv[0], by: Bv[1], bz: Bv[2], r1, r2,
    ux: dx / l, uy: dy / l, uz: dz / l, l,
    lo: [Math.min(A[0], Bv[0]) - R, Math.min(A[1], Bv[1]) - R, Math.min(A[2], Bv[2]) - R],
    hi: [Math.max(A[0], Bv[0]) + R, Math.max(A[1], Bv[1]) + R, Math.max(A[2], Bv[2]) + R],
  };
}
/** Exact round-cone distance (iq's sdRoundCone). */
function dCone(c: Cone, px: number, py: number, pz: number): number {
  const bax = c.bx - c.ax, bay = c.by - c.ay, baz = c.bz - c.az;
  const l2 = c.l * c.l;
  const rr = c.r1 - c.r2;
  const a2 = l2 - rr * rr;
  const il2 = 1 / l2;
  const pax = px - c.ax, pay = py - c.ay, paz = pz - c.az;
  const y = pax * bax + pay * bay + paz * baz;
  const z = y - l2;
  const qx = pax * l2 - bax * y, qy = pay * l2 - bay * y, qz = paz * l2 - baz * y;
  const x2 = qx * qx + qy * qy + qz * qz;
  const y2 = y * y * l2;
  const z2 = z * z * l2;
  const k = Math.sign(rr) * rr * rr * x2;
  if (Math.sign(z) * a2 * z2 > k) return Math.sqrt(x2 + z2) * il2 - c.r2;
  if (Math.sign(y) * a2 * y2 < k) return Math.sqrt(x2 + y2) * il2 - c.r1;
  return (Math.sqrt(x2 * a2 * il2) + y * rr) * il2 - c.r1;
}
/** Lower bound of the distance to a box (0 inside). */
function boxLB(lo: V3, hi: V3, x: number, y: number, z: number): number {
  const dx = Math.max(lo[0] - x, 0, x - hi[0]);
  const dy = Math.max(lo[1] - y, 0, y - hi[1]);
  const dz = Math.max(lo[2] - z, 0, z - hi[2]);
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}
/** An ellipsoid (approximate distance, iq). */
function dEll(px: number, py: number, pz: number, c: V3, r: V3): number {
  const x = px - c[0], y = py - c[1], z = pz - c[2];
  const k0 = Math.hypot(x / r[0], y / r[1], z / r[2]);
  const k1 = Math.hypot(x / (r[0] * r[0]), y / (r[1] * r[1]), z / (r[2] * r[2]));
  return k1 > 1e-9 ? (k0 * (k0 - 1)) / k1 : -Math.min(r[0], r[1], r[2]);
}

// The forearm's cross-section (half width across, half thickness) from the elbow (t 0) to past the wrist (t 1).
const FA0 = ELBOW_X - 0.004;
const FA1 = 0.016;
const PROF: [number, number, number][] = [
  // t, half width (z), half thickness (y)
  [0.0, 0.0265, 0.025],
  [0.22, 0.0305, 0.027],
  [0.5, 0.029, 0.024],
  [0.78, 0.0245, 0.0185],
  [0.92, 0.0228, 0.0152],
  [1.0, 0.0215, 0.0118],
];
/** Slimmer by the arm's girth toward the elbow; the wrist, where the hand joins, as sculpted. */
function girthAt(t: number): number {
  return GIRTH + (1 - GIRTH) * Math.min(1, Math.max(0, (t - 0.6) / 0.4));
}
function prof(t: number): [number, number] {
  t = Math.min(1, Math.max(0, t));
  let i = 0;
  while (i < PROF.length - 2 && t > PROF[i + 1][0]) i++;
  const a = PROF[i], b = PROF[i + 1];
  // (A smooth curve through the rows, its slope at each the average of the two sides': an eased step from
  // row to row stood still at every one, and the forearm came out in soft lumps.)
  const h = b[0] - a[0];
  const f = (t - a[0]) / h;
  const f2 = f * f, f3 = f2 * f;
  const at = (c: 1 | 2) => {
    const slope = (j: number) => {
      const p = PROF[Math.max(0, j - 1)], q = PROF[Math.min(PROF.length - 1, j + 1)];
      return (q[c] - p[c]) / (q[0] - p[0]);
    };
    return (2 * f3 - 3 * f2 + 1) * a[c] + (f3 - 2 * f2 + f) * h * slope(i) + (3 * f2 - 2 * f3) * b[c] + (f3 - f2) * h * slope(i + 1);
  };
  return [at(1), at(2)];
}
/** The forearm's half width (across, w 0) or half thickness (w 1) a share s of the way from the elbow to the wrist (m), as sculpted. */
const FORE_SIZE: number[][] = Array.from({ length: 21 }, (_, i) => {
  const t = (ELBOW_X * (1 - i / 20) - FA0) / (FA1 - FA0);
  return prof(t).map((v) => v * girthAt(t));
});
export function foreSize(s: number, w: 0 | 1): number {
  const f = Math.min(19.999, Math.max(0, s * 20));
  const i = Math.floor(f);
  return FORE_SIZE[i][w] + (FORE_SIZE[i + 1][w] - FORE_SIZE[i][w]) * (f - i);
}
/** (`over`: this much bigger all round, m: a sleeve over it.) */
function dForearm(px: number, py: number, pz: number, over = 0): number {
  const t = (px - FA0) / (FA1 - FA0);
  const [A0, B0] = prof(t);
  const gk = girthAt(t);
  const A = A0 * gk + over, Bt = B0 * gk + over;
  // A slight flattening of the back (the radius and ulna side by side), offset a touch toward the palm.
  const yc = -0.0015 * Math.min(1, Math.max(0, t));
  const y = py - yc, z = pz;
  const k0 = Math.hypot(y / Bt, z / A);
  const k1 = Math.hypot(y / (Bt * Bt), z / (A * A));
  const de = k1 > 1e-9 ? (k0 * (k0 - 1)) / k1 : -Math.min(A, Bt);
  return smax(smax(de, px - FA1, 0.01), FA0 - 0.02 - px, 0.01);
}

// Regions: which part of the body a point belongs to (for skinning and masks).
export const R_ARM = 0, R_PALM = 1, R_THUMB = 2, R_FINGER = 3, R_SLEEVE = 7;

interface Field {
  /** A long sleeve, down to the wrist (else the T-shirt's). */
  long: boolean;
  longUp: Cone;
  upper: Cone;
  sleeve: Cone;
  sleeveIn: Cone;
  mc: Cone[];
  knuckle: { c: V3; r: number }[];
  fingers: Cone[][];
  thumb: Cone[];
  thenar: { c: V3; r: V3 };
  hypo: { c: V3; r: V3 };
  palmLo: V3;
  palmHi: V3;
  handLo: V3;
  handHi: V3;
}

function buildField(long: boolean): Field {
  const fingers = FINGERS.map((f) => {
    const d = [Math.cos(f.bindFan), 0, Math.sin(f.bindFan)];
    const pts: V3[] = [f.mcp];
    for (let j = 0; j < 3; j++) {
      const p = pts[j];
      pts.push([p[0] + d[0] * f.len[j], p[1] + d[1] * f.len[j], p[2] + d[2] * f.len[j]]);
    }
    // The tip is rounded by the last cone's end; pull it in by its radius so the length is the finger's.
    const tip = pts[3];
    pts[3] = [tip[0] - d[0] * f.r[3] * 0.85, tip[1], tip[2] - d[2] * f.r[3] * 0.85];
    // The pad of the last bone sits a little toward the palm.
    return [0, 1, 2].map((j) => {
      const a = pts[j];
      const b = pts[j + 1];
      const drop = j === 2 ? -0.0006 : 0;
      return cone(a, [b[0], b[1] + drop, b[2]], f.r[j], f.r[j + 1]);
    });
  });
  const tp: THREE.Vector3[] = [new THREE.Vector3(...THUMB.cmc)];
  for (let j = 0; j < 3; j++) tp.push(tp[j].clone().addScaledVector(THUMB.dir, THUMB.len[j]));
  tp[3].addScaledVector(THUMB.dir, -THUMB.r[3] * 0.85);
  const thumb = [0, 1, 2].map((j) => cone(tp[j], tp[j + 1], THUMB.r[j], THUMB.r[j + 1]));
  const mc = FINGERS.map((f) => cone([0.01, 0.0015, f.mcp[2] * 0.55], [f.mcp[0] - 0.004, f.mcp[1] + 0.001, f.mcp[2]], 0.0074, f.r[0] * 0.92));
  return {
    long,
    // (The same as the T-shirt's at the shoulder, where the body's own mesh joins it; narrowing to the elbow.)
    longUp: cone([SHOULDER_X, 0.002, 0.0], [ELBOW_X, 0.0005, 0.0], 0.042 * GIRTH, 0.0375 * GIRTH),
    upper: cone([SHOULDER_X + 0.02, 0.0, 0.0], [ELBOW_X, 0.0, 0.0], 0.033 * GIRTH, 0.0265 * GIRTH),
    sleeve: cone([SHOULDER_X + 0.0, 0.002, 0.0], [SLEEVE_HEM - 0.003, 0.002, 0.0], 0.042 * GIRTH, 0.0405 * GIRTH),
    sleeveIn: cone([SHOULDER_X - 0.03, 0.002, 0.0], [SLEEVE_HEM + 0.007, 0.002, 0.0], 0.0395 * GIRTH, 0.0385 * GIRTH),
    mc,
    // The heads of the hand's bones: low bumps on the flat hand, standing out as the fingers curl
    // away from under them (they move with the hand, the fingers' skin rolls off them).
    knuckle: FINGERS.map((f) => ({ c: [f.mcp[0] - 0.0012, f.mcp[1] + 0.0012, f.mcp[2]] as V3, r: f.r[0] * 1.06 })),
    fingers,
    thumb,
    thenar: { c: [0.027, -0.0115, -0.0145], r: [0.021, 0.0105, 0.0125] },
    hypo: { c: [0.031, -0.0085, 0.019], r: [0.025, 0.0085, 0.0095] },
    palmLo: [-0.02, -0.03, -0.045],
    palmHi: [0.085, 0.02, 0.04],
    handLo: [-0.03, -0.06, -0.09],
    handHi: [0.16, 0.03, 0.08],
  };
}

/** The palm's slab: a rounded box, narrower at the wrist, its back domed across. */
function dSlab(px: number, py: number, pz: number): number {
  px += webBack(pz);
  const cx = WEB / 2 + 0.002, hx = WEB / 2 - 0.002;
  const u = Math.min(1, Math.max(0, (px - 0.004) / 0.056));
  const hz = 0.0218 + 0.0092 * u;
  const hy = 0.0082 - 0.0012 * u;
  const yy = py + 0.0024 * (pz / 0.028) * (pz / 0.028) + 0.0003;
  const r = 0.0055;
  const qx = Math.abs(px - cx) - hx + r;
  const qy = Math.abs(yy) - hy + r;
  const qz = Math.abs(pz) - hz + r;
  const ox = Math.max(qx, 0), oy = Math.max(qy, 0), oz = Math.max(qz, 0);
  return Math.hypot(ox, oy, oz) + Math.min(Math.max(qx, qy, qz), 0) - r;
}

/**
 * A long sleeve: over the upper arm and the elbow and down the forearm, loose at the elbow, close at the cuff.
 * (Solid, as the T-shirt's is: the arm inside it has no surface of its own, so no skin can come through it.)
 */
function dLongSleeve(F: Field, x: number, y: number, z: number): number {
  const u = Math.min(1, Math.max(0, (x - ELBOW_X) / (CUFF_X - ELBOW_X)));
  const loose = 0.0088 - 0.0052 * u * u * (3 - 2 * u);
  return smax(smin(dCone(F.longUp, x, y, z), dForearm(x, y, z, loose), 0.014), x - CUFF_X, 0.0035);
}

const out = { d: 0, region: 0, sub: 0 };
/** The field at a point; `out.region`/`out.sub` say which part is nearest (sub: finger index or bone). */
function field(F: Field, x: number, y: number, z: number, cut = 1e9): number {
  // ---- The arm ----
  let arm = 1e9;
  let region = R_ARM;
  let sub = 0;
  {
    // (No hard cut-offs here: every part is always in, so the surface never steps.)
    const fa = dForearm(x, y, z);
    const up = dCone(F.upper, x, y, z);
    arm = smin(fa, up, 0.012);
    // The sleeve: a loose solid tube with a rounded hem over the upper arm.
    const sl = F.long ? dLongSleeve(F, x, y, z) : smax(dCone(F.sleeve, x, y, z), x - SLEEVE_HEM, 0.004);
    if (sl < arm) (arm = sl), (region = R_SLEEVE);
  }
  if (boxLB(F.handLo, F.handHi, x, y, z) > Math.min(arm, cut) + 0.012) {
    out.region = region;
    out.sub = sub;
    return (out.d = arm);
  }
  // ---- The palm ----
  let palm = 1e9;
  let best = arm;
  if (boxLB(F.palmLo, F.palmHi, x, y, z) < 0.03) {
    palm = dSlab(x, y, z);
    for (let k = 0; k < 4; k++) {
      const c = F.mc[k];
      if (boxLB(c.lo, c.hi, x, y, z) < 0.012) palm = smin(palm, dCone(c, x, y, z), 0.007);
      const kn = F.knuckle[k];
      const dk = Math.hypot(x - kn.c[0], y - kn.c[1], z - kn.c[2]) - kn.r;
      if (dk < 0.012) palm = smin(palm, dk, 0.0055);
    }
    palm = smin(palm, dEll(x, y, z, F.thenar.c, F.thenar.r), 0.011);
    palm = smin(palm, dEll(x, y, z, F.hypo.c, F.hypo.r), 0.01);
    // (No dimples carved over the knuckles: on the flat hand they read as holes, and as the fingers
    // curled they stayed where the knuckles should stand out.)
    if (palm < best) (best = palm), (region = R_PALM);
  }
  let hand = region === R_SLEEVE ? Math.min(arm, palm) : smin(arm, palm, 0.014);
  // ---- The thumb ----
  let th = 1e9;
  for (let j = 0; j < 3; j++) {
    const c = F.thumb[j];
    if (boxLB(c.lo, c.hi, x, y, z) > 0.01) continue;
    const dj = dCone(c, x, y, z);
    th = smin(th, dj, 0.003);
  }
  if (th < best) (best = th), (region = R_THUMB), (sub = 0);
  hand = smin(hand, th, 0.009);
  // ---- The fingers: each blends into the hand, never into its neighbour ----
  let d = hand;
  for (let k = 0; k < 4; k++) {
    const cs = F.fingers[k];
    let f = 1e9;
    for (let j = 0; j < 3; j++) {
      const c = cs[j];
      if (boxLB(c.lo, c.hi, x, y, z) > 0.008) continue;
      f = smin(f, dCone(c, x, y, z), 0.0022);
    }
    if (f > 0.02) continue;
    if (f < best) (best = f), (region = R_FINGER), (sub = k);
    d = Math.min(d, smin(hand, f, 0.0055));
  }
  out.region = region;
  out.sub = sub;
  return (out.d = d);
}

// ---- Meshing ----
export interface ArmGeometry {
  geometry: THREE.BufferGeometry;
  /** Milliseconds it took. */
  ms: number;
}

const H = 0.0012;
/** The nail mask's value at the nail's rim. */
export const NAIL_EDGE = 0.4;

/** The arm in its T-shirt, or in a long sleeve (`long`; every kind of one is this shape, hand3d-mat.ts makes the rest). */
export function buildArmGeometry(long = false): ArmGeometry {
  const t0 = performance.now();
  const F = buildField(long);
  const lo: V3 = [SHOULDER_X - 0.05, -0.056, -0.09];
  const hi: V3 = [0.152, 0.054, 0.062];
  const nx = Math.ceil((hi[0] - lo[0]) / H) + 1;
  const ny = Math.ceil((hi[1] - lo[1]) / H) + 1;
  const nz = Math.ceil((hi[2] - lo[2]) / H) + 1;
  // Three passes: every 4th point, every 2nd, then all; exact values only where the surface may be
  // (elsewhere the coarser grid's interpolation is enough: only the sign matters there).
  const level = (step: number, prev: Float32Array | null, band: number): [Float32Array, number, number, number] => {
    const mx = Math.ceil((nx - 1) / step) + 1, my = Math.ceil((ny - 1) / step) + 1, mz = Math.ceil((nz - 1) / step) + 1;
    const g = new Float32Array(mx * my * mz);
    const px = Math.ceil((mx - 1) / 2) + 1, py = Math.ceil((my - 1) / 2) + 1;
    for (let k = 0; k < mz; k++) {
      const k0 = k >> 1, fk = (k & 1) * 0.5;
      for (let j = 0; j < my; j++) {
        const j0 = j >> 1, fj = (j & 1) * 0.5;
        const z = lo[2] + k * step * H, y = lo[1] + j * step * H;
        for (let i = 0; i < mx; i++) {
          let v = 1e9;
          if (prev) {
            const i0 = i >> 1, fi = (i & 1) * 0.5;
            const b0 = i0 + px * (j0 + py * k0);
            const di = fi > 0 ? 1 : 0, dj = fj > 0 ? px : 0, dk = fk > 0 ? px * py : 0;
            const c000 = prev[b0], c100 = prev[b0 + di], c010 = prev[b0 + dj], c110 = prev[b0 + di + dj];
            const c001 = prev[b0 + dk], c101 = prev[b0 + di + dk], c011 = prev[b0 + dj + dk], c111 = prev[b0 + di + dj + dk];
            v = (1 - fk) * ((1 - fj) * ((1 - fi) * c000 + fi * c100) + fj * ((1 - fi) * c010 + fi * c110)) + fk * ((1 - fj) * ((1 - fi) * c001 + fi * c101) + fj * ((1 - fi) * c011 + fi * c111));
          }
          g[i + mx * (j + my * k)] = prev && Math.abs(v) > band ? v : field(F, lo[0] + i * step * H, y, z);
        }
      }
    }
    return [g, mx, my, mz];
  };
  const [g4] = level(4, null, 0);
  const [g2] = level(2, g4, 4 * H * 1.35);
  const [val] = level(1, g2, 2 * H * 1.15);
  // One vertex per cell the surface passes through.
  const cellV = new Int32Array((nx - 1) * (ny - 1) * (nz - 1)).fill(-1);
  const pos: number[] = [];
  const idx = (i: number, j: number, k: number) => i + nx * (j + ny * k);
  const cidx = (i: number, j: number, k: number) => i + (nx - 1) * (j + (ny - 1) * k);
  const corner = new Float32Array(8);
  const E: [number, number][] = [
    [0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7],
  ];
  for (let k = 0; k < nz - 1; k++)
    for (let j = 0; j < ny - 1; j++)
      for (let i = 0; i < nx - 1; i++) {
        let mask = 0;
        for (let c = 0; c < 8; c++) {
          const v = val[idx(i + (c & 1), j + ((c >> 1) & 1), k + ((c >> 2) & 1))];
          corner[c] = v;
          if (v < 0) mask |= 1 << c;
        }
        if (mask === 0 || mask === 255) continue;
        let sx = 0, sy = 0, sz = 0, n = 0;
        for (const [a, b] of E) {
          const va = corner[a], vb = corner[b];
          if (va < 0 === vb < 0) continue;
          const t = va / (va - vb);
          sx += (a & 1) + ((b & 1) - (a & 1)) * t;
          sy += ((a >> 1) & 1) + (((b >> 1) & 1) - ((a >> 1) & 1)) * t;
          sz += ((a >> 2) & 1) + (((b >> 2) & 1) - ((a >> 2) & 1)) * t;
          n++;
        }
        cellV[cidx(i, j, k)] = pos.length / 3;
        pos.push(lo[0] + (i + sx / n) * H, lo[1] + (j + sy / n) * H, lo[2] + (k + sz / n) * H);
      }
  // Quads across every edge with a sign change.
  const index: number[] = [];
  const quad = (a: number, b: number, c: number, d: number, flip: boolean) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (flip) index.push(a, c, b, a, d, c);
    else index.push(a, b, c, a, c, d);
  };
  for (let k = 1; k < nz - 1; k++)
    for (let j = 1; j < ny - 1; j++)
      for (let i = 1; i < nx - 1; i++) {
        const v0 = val[idx(i, j, k)];
        const in0 = v0 < 0;
        // +x edge
        if (i < nx - 1 && in0 !== val[idx(i + 1, j, k)] < 0)
          quad(cellV[cidx(i, j - 1, k - 1)], cellV[cidx(i, j, k - 1)], cellV[cidx(i, j, k)], cellV[cidx(i, j - 1, k)], !in0);
        if (j < ny - 1 && in0 !== val[idx(i, j + 1, k)] < 0)
          quad(cellV[cidx(i - 1, j, k - 1)], cellV[cidx(i - 1, j, k)], cellV[cidx(i, j, k)], cellV[cidx(i, j, k - 1)], !in0);
        if (k < nz - 1 && in0 !== val[idx(i, j, k + 1)] < 0)
          quad(cellV[cidx(i - 1, j - 1, k)], cellV[cidx(i, j - 1, k)], cellV[cidx(i, j, k)], cellV[cidx(i - 1, j, k)], !in0);
      }

  // ---- Per vertex: onto the surface, normal, region, weights, masks, occlusion ----
  const nv = pos.length / 3;
  const P = new Float32Array(pos);
  const N = new Float32Array(nv * 3);
  const SI = new Uint16Array(nv * 4);
  const SW = new Float32Array(nv * 4);
  const AO = new Float32Array(nv);
  const MAT = new Float32Array(nv * 2); // nail, cloth
  // For the ink and the tones: distance along the bone to the nearest finger joint (m, its crease), how far
  // round to its back (+1) or its pad side (-1) the point faces, the palm-side mask (paler), where along the nail.
  const SKIN = new Float32Array(nv * 4);
  /** Passes of smoothing the shading normals take (hand3d-ink.ts). */
  const soft = new Uint8Array(nv);
  /** 1 at the nail's middle to 0 well outside it, NAIL_EDGE at its rim: even steps outward, so the rim is a clean oval however the triangles fall. */
  const nailAt = (u: number, w: number) => Math.max(0, 1 - Math.hypot(u, w) * (1 - NAIL_EDGE));
  const e = 0.0004;
  const frames = bindFrames();
  const inv = frames.map((m) => m.clone().invert());
  const tmp = new THREE.Vector3();
  const tmpN = new THREE.Vector3();
  for (let v = 0; v < nv; v++) {
    let x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2];
    // Tetrahedral gradient.
    const g = (px: number, py: number, pz: number) => {
      const a = field(F, px + e, py - e, pz - e);
      const b = field(F, px - e, py - e, pz + e);
      const c = field(F, px - e, py + e, pz - e);
      const d = field(F, px + e, py + e, pz + e);
      tmpN.set(a - b - c + d, -a - b + c + d, -a + b - c + d);
      return tmpN;
    };
    // One Newton step onto the surface: p -= f * grad / |grad|^2 (the tetrahedral sum is 4e * grad).
    const d0 = field(F, x, y, z);
    let n = g(x, y, z);
    const gl2 = n.lengthSq() / (16 * e * e);
    if (gl2 > 1e-6) {
      const s = d0 / gl2 / (4 * e);
      x -= n.x * s;
      y -= n.y * s;
      z -= n.z * s;
    }
    n = g(x, y, z).normalize();
    P[v * 3] = x;
    P[v * 3 + 1] = y;
    P[v * 3 + 2] = z;
    N[v * 3] = n.x;
    N[v * 3 + 1] = n.y;
    N[v * 3 + 2] = n.z;
    const nx_ = n.x, ny_ = n.y, nz_ = n.z;
    field(F, x, y, z);
    const region = out.region;
    const sub = out.sub;
    // Occlusion: how much of the field closes in along the normal.
    let occ = 0;
    const H3 = [0.003, 0.007, 0.013];
    for (let s = 0; s < 3; s++) {
      const h = H3[s];
      const dd = field(F, x + nx_ * h, y + ny_ * h, z + nz_ * h);
      occ += Math.max(0, h - dd) / h / (s + 1.5);
    }
    AO[v] = Math.max(0.25, 1 - occ * 0.9);

    // ---- Skin weights ----
    const w = new Map<number, number>();
    const add = (b: number, a: number) => a > 1e-4 && w.set(b, (w.get(b) ?? 0) + a);
    const ss = (a: number, b: number, t: number) => {
      const u = Math.min(1, Math.max(0, (t - a) / (b - a)));
      return u * u * (3 - 2 * u);
    };
    /** Distance along a bone (in its bind frame) and across it. */
    const local = (b: number) => tmp.set(x, y, z).applyMatrix4(inv[b]);
    let nail = 0, cloth = 0, root = false;
    // (Off the fingers, as if well short of the first joint: no line where their skin begins.)
    let jd = -0.02, jside = 0, palmSide = 0, nailU = 0;
    if (region === R_ARM || region === R_SLEEVE) {
      if (x < ELBOW_X + 0.016) {
        const a = ss(ELBOW_X - 0.016, ELBOW_X + 0.016, x);
        add(B_UPPER, 1 - a);
        add(B_FA, a);
      } else {
        // Along the forearm (the twist itself is the shader's); the wrist hands over to the hand.
        const hw = ss(-0.008, 0.014, x);
        // (Starting where the elbow's blend ends, so the weights run on without a step.)
        let f = ((x - (ELBOW_X + 0.016)) / (FA_X[3] - (ELBOW_X + 0.016))) * 3;
        f = Math.min(3, Math.max(0, f));
        const i0 = Math.min(2, Math.floor(f));
        const fr = f - i0;
        add(B_FA + i0, (1 - fr) * (1 - hw));
        add(B_FA + i0 + 1, fr * (1 - hw));
        add(B_HAND, hw);
      }
      cloth = region === R_SLEEVE ? 1 : 0;
      // (The palm's paler skin runs out over the wrist, not to a line.)
      palmSide = ss(-0.15, -0.55, ny_) * ss(-0.05, 0.012, x);
    } else if (region === R_PALM) {
      const hw = ss(-0.012, 0.012, x);
      add(B_FA + 3, 1 - hw);
      // Near the knuckles, shared with the nearest fingers' first bones (softly across them).
      let tot = 0;
      const wz: number[] = [];
      for (let k = 0; k < 4; k++) {
        const q = Math.exp(-(((z - FINGERS[k].mcp[2]) / 0.0095) ** 2));
        wz.push(q);
        tot += q;
      }
      let used = 0;
      // (On the back, over the knuckle, the skin stays with the hand's bone, the knuckle's crest, and
      // hands over to the finger past it: so the knuckle stands proud as the finger bends, instead of
      // the crest being pulled down round the joint and the back of the hand caving.)
      const back = ss(0.2, 0.6, ny_) * ss(0.0, 0.004, y);
      for (let k = 0; k < 4; k++) {
        const s = local(B_FINGER + k * 3).x;
        const a = (ss(-0.008, 0.006, s) * (1 - back) + ss(0.002, 0.011, s) * back) * (wz[k] / tot) * hw;
        add(B_FINGER + k * 3, a);
        used += a;
      }
      // The heel of the thumb moves with the thumb a little.
      const tl = local(B_THUMB);
      const near = Math.max(0, 1 - Math.hypot(tl.y, tl.z) / 0.018) * ss(-0.006, 0.012, tl.x) * 0.55 * hw;
      add(B_THUMB, near);
      used += near;
      add(B_HAND, hw - used);
      palmSide = ss(-0.15, -0.55, ny_) * ss(-0.05, 0.012, x);
    } else if (region === R_THUMB) {
      const l = local(B_THUMB);
      const s = l.x;
      const j1 = THUMB.len[0], j2 = j1 + THUMB.len[1];
      const base = ss(-0.004, 0.012, s);
      const a1 = ss(j1 - 0.005, j1 + 0.004, s);
      const a2 = ss(j2 - 0.004, j2 + 0.0035, s);
      add(B_HAND, 1 - base);
      add(B_THUMB, base * (1 - a1));
      add(B_THUMB + 1, base * a1 * (1 - a2));
      add(B_THUMB + 2, base * a2);
      // The nail: on the thumb's back, over the last bone.
      const ld = tmp.set(x, y, z).applyMatrix4(inv[B_THUMB + 2]);
      const nl = THUMB.len[2];
      const u = (ld.x - nl * 0.58) / (nl * 0.42);
      const r = THUMB.r[3] * 0.98;
      const nb = new THREE.Vector3(nx_, ny_, nz_).transformDirection(inv[B_THUMB + 2]);
      if (nb.y > 0.25) nail = nailAt(u, ld.z / (r * 0.95));
      nailU = Math.min(1, Math.max(0, (u + 1) / 2));
      // The thumb's two joints: creases across the back, one deep line across the pad side.
      const jt = Math.abs(s - j1) < Math.abs(s - j2) ? j1 : j2;
      if (s > 0.01) (jd = s - jt), (jside = nb.y);
      palmSide = ss(-0.15, -0.55, nb.y);
    } else {
      // A finger.
      const k = sub;
      const f = FINGERS[k];
      const s = local(B_FINGER + k * 3).x;
      const j1 = f.len[0], j2 = j1 + f.len[1];
      root = s < 0.007;
      // (The back of the finger's root, over the knuckle, stays with the hand a little longer: see the palm's.)
      const kb = ss(0.2, 0.6, ny_) * ss(f.mcp[1], f.mcp[1] + 0.004, y);
      const base = ss(-0.007, 0.006, s) * (1 - kb) + ss(0.0, 0.009, s) * kb;
      const a1 = ss(j1 - 0.0032, j1 + 0.0032, s);
      const a2 = ss(j2 - 0.0028, j2 + 0.0028, s);
      add(B_HAND, 1 - base);
      add(B_FINGER + k * 3, base * (1 - a1));
      add(B_FINGER + k * 3 + 1, base * a1 * (1 - a2));
      add(B_FINGER + k * 3 + 2, base * a2);
      const ld = tmp.set(x, y, z).applyMatrix4(inv[B_FINGER + k * 3 + 2]);
      const nl = f.len[2];
      const nb = new THREE.Vector3(nx_, ny_, nz_).transformDirection(inv[B_FINGER + k * 3 + 2]);
      // The nail: an oval on the back of the last bone, out to the tip.
      const u = (ld.x - nl * 0.55) / (nl * 0.47);
      const r = f.r[3];
      if (nb.y > 0.2) nail = nailAt(u, ld.z / (r * 0.86));
      nailU = Math.min(1, Math.max(0, (u + 1) / 2));
      const ln = new THREE.Vector3(nx_, ny_, nz_).transformDirection(inv[B_FINGER + k * 3]);
      // The knuckle, the middle and the last joint: lines across the pad side, and across the back but for the knuckle.
      const j0 = WEB - webBack(f.mcp[2]) - f.mcp[0] + 0.0035;
      const jt = [j0, j1, j2].reduce((a, b) => (Math.abs(s - b) < Math.abs(s - a) ? b : a));
      if (s > j0 - 0.004) (jd = s - jt), (jside = jt === j0 ? Math.min(0, ln.y) : ln.y);
      palmSide = ss(-0.15, -0.55, ln.y);
    }
    // Keep the four strongest weights.
    const list = [...w.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);
    let sum = 0;
    for (const [, a] of list) sum += a;
    for (let i = 0; i < 4; i++) {
      SI[v * 4 + i] = list[i]?.[0] ?? 0;
      SW[v * 4 + i] = list[i] ? list[i][1] / sum : 0;
    }
    MAT[v * 2] = nail;
    MAT[v * 2 + 1] = cloth;
    // How much of the sculpt's lumps the shading may keep: the fingers a little, the hand and the arm hardly any.
    soft[v] = region === R_FINGER ? (root ? 80 : 7) : region === R_THUMB ? 12 : region === R_PALM ? 80 : 80;
    SKIN[v * 4] = Math.max(-0.02, Math.min(0.02, jd));
    SKIN[v * 4 + 1] = jside;
    SKIN[v * 4 + 2] = palmSide;
    SKIN[v * 4 + 3] = nailU;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(P, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(N, 3));
  geo.setAttribute('skinIndex', new THREE.BufferAttribute(SI, 4));
  geo.setAttribute('skinWeight', new THREE.BufferAttribute(SW, 4));
  geo.setAttribute('aAO', new THREE.BufferAttribute(AO, 1));
  geo.setAttribute('aMat', new THREE.BufferAttribute(MAT, 2));
  geo.setAttribute('aSkin', new THREE.BufferAttribute(SKIN, 4));
  // The ink outline's shell (hand3d-ink.ts): a second, far shorter list of triangles over the same vertices.
  const cloth = (v: number) => MAT[v * 2 + 1];
  const shell = thinShell(P, N, index, cloth, -0.02);
  smoothNormals(N, index, (v) => soft[v], cloth);
  const all = index.concat(shell);
  geo.addGroup(0, index.length, 0);
  geo.addGroup(index.length, shell.length, 1);
  geo.setIndex(nv > 65535 ? new THREE.Uint32BufferAttribute(all, 1) : new THREE.Uint16BufferAttribute(all, 1));
  return { geometry: geo, ms: performance.now() - t0 };
}
