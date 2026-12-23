// One arm of the child: the jointed rig both arms are made of. An arm is the same thing whichever side it is on and
// whatever it is doing: the skinned mesh and its ink line (hand3d-mesh.ts, hand3d-mat.ts), two bones and a hinge with
// the elbow somewhere on its circle, the forearm's twist, the wrist, the fingers and the thumb, and the limits of each.
// What an arm does with itself is its job, a class built on this one: the arm out of the window (hand3d.ts), the arm in
// the lap (arm-lap.ts).
//
// The rig is always worked out as a right arm. A left one is worked out in the car seen in a mirror (z turned about),
// and its root turns it back: so every joint's sign, every limit and every pose is the same number on either side, one
// mesh does for both, and the renderer, seeing a mirrored matrix, turns the triangles' winding itself.
import * as THREE from 'three';
import { bindFrames, FINGERS, THUMB, UPPER, FORE, NBONES, B_UPPER, B_FA, B_HAND, B_FINGER, B_THUMB } from './hand3d-mesh';
import { inkMaterial } from './hand3d-mat';
import { FAN, FLEX, PINCH, TFAN, TH, TUCK } from './hand-motion';
import { basisInto } from './body3d';

export const DEG = Math.PI / 180;
/** The elbow's bend (0 straight): never locked straight, never folded tight. */
export const FLEX_MIN = 15 * DEG;
export const FLEX_MAX = 110 * DEG;
/** Shoulder to wrist at those bends (law of cosines). */
export const span = (flex: number) => Math.sqrt(UPPER * UPPER + FORE * FORE + 2 * UPPER * FORE * Math.cos(flex));
/**
 * The forearm's own twist, from the elbow's hinge (0: the back of the hand away from the point of the
 * elbow, fully pronated) to the wrist: a child's pronation and supination, about 180° in all. The
 * hand's roll is held inside it; what the forearm can't give, the shoulder's roll (the swivel) does.
 */
export const TW_MIN = -8 * DEG;
export const TW_MAX = 178 * DEG;
/** The wrist's own range, as drawn whatever asks it (wristGuard): a child's, past the rig's comfortable one above. */
export const WG_FLEX = -60 * DEG;
export const WG_EXT = 55 * DEG;
export const WG_DEV = 25 * DEG;

/** Natural spread of the fingers when held together. */
const REST_FAN = [-0.07, -0.02, 0.03, 0.09];
/** Resting curl per finger (MCP, PIP, DIP): nearly straight, a soft curve, a touch more toward the little finger. */
const REST_FLEX = [
  [0.04, 0.1, 0.06],
  [0.06, 0.13, 0.08],
  [0.09, 0.17, 0.1],
  [0.13, 0.22, 0.13],
];
const ONE = new THREE.Vector3(1, 1, 1);
/** The thumb's angles (thumbAngles): their limits. */
const THUMB_LO = [-0.75, -0.1, -0.35, -0.1, -0.2];
const THUMB_HI = [1.1, 1.5, 0.9, 1.1, 1.3];
/** How much it turns about its own length as it swings under the palm (a thumb's saddle joint turns its pad to face the fingers): a share of that swing. */
const THUMB_ROLL = 0.9;
/** About where its angles are folded over a fist, and meeting the index finger: the solve starts from there, and is held toward it. */
const FOLD_FROM = [-0.1, 0.75, 0.1, 0.7, 0.9];
const PINCH_FROM = [0.15, 1.0, 0.1, 0.25, 0.25];
/** How firmly its solve holds it to where it starts, and how much its steps are damped (m² a radian²). */
const THUMB_HOLD = 1e-5;
const THUMB_DAMP = 1.5e-5;
/** The most a joint of the thumb turns as drawn (radians a second). */
const THUMB_RATE = 13;
/** How far the thumb presses into the fingers it rests on (m): flesh gives. */
const PRESS = 0.0012;
export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
export const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
export const V = () => new THREE.Vector3();
/** 1 the right arm, -1 the left. */
export type Side = 1 | -1;

export class ArmRig {
  /** In car space: add it to the car's body (which the camera rides in). (A left arm's own space is the car's in a mirror.) */
  readonly root = new THREE.Group();
  readonly mesh: THREE.SkinnedMesh<THREE.BufferGeometry, THREE.Material[]>;
  protected bones: THREE.Bone[] = [];
  // The joints (the arm's own space): shoulder, elbow, wrist, and how the hand is turned.
  protected S = V();
  protected E = V();
  protected W = V();
  protected handQ = new THREE.Quaternion();
  /** The forearm's twist as drawn (radians). */
  protected twC = 0;
  /** Where the elbow points, about the shoulder-to-wrist line, at swivel 0. */
  protected poleV = new THREE.Vector3(0, -1, 0);
  // The elbow's circle (frame): its middle, the pole across the line, and its normal.
  protected cC = V();
  protected pC = V();
  protected sideC = V();
  protected thumbRot: THREE.Quaternion;
  protected m4 = new THREE.Matrix4();
  protected q = new THREE.Quaternion();
  protected qd = new THREE.Quaternion();
  protected qe = new THREE.Quaternion();

  constructor(geometry: THREE.BufferGeometry, readonly mat: THREE.ShaderMaterial, readonly side: Side) {
    mat.uniforms.uSide.value = side;
    this.root.scale.z = side;
    const frames = bindFrames();
    for (let i = 0; i < NBONES; i++) {
      const b = new THREE.Bone();
      b.matrixAutoUpdate = false;
      this.bones.push(b);
      this.root.add(b);
    }
    const inverses = frames.map((m) => m.clone().invert());
    this.mesh = new THREE.SkinnedMesh(geometry, [mat, inkMaterial(mat)]);
    this.mesh.frustumCulled = false;
    this.root.add(this.mesh);
    this.mesh.bind(new THREE.Skeleton(this.bones, inverses), new THREE.Matrix4());
    this.thumbRot = new THREE.Quaternion().setFromRotationMatrix(frames[B_THUMB]);
  }

  /** The elbow's circle for a shoulder S, a unit direction n to the wrist and the elbow's angle there (cos, sin). */
  protected frame(S: THREE.Vector3, n: THREE.Vector3, ca: number, sa: number): void {
    // (The pole across the line, its normal and the circle's middle, with the vector arithmetic written out: the
    // engine's calls with computed numbers make garbage, and this is asked for on every trial.)
    const P = this.poleV;
    const pole = this.pC;
    const nd = -(n.x * P.x + n.y * P.y + n.z * P.z);
    pole.x = P.x;
    pole.y = P.y;
    pole.z = P.z;
    pole.x += n.x * nd;
    pole.y += n.y * nd;
    pole.z += n.z * nd;
    const pl = Math.sqrt(pole.x * pole.x + pole.y * pole.y + pole.z * pole.z) || 1;
    const pinv = 1 / pl;
    pole.x *= pinv;
    pole.y *= pinv;
    pole.z *= pinv;
    this.sideC.crossVectors(n, pole);
    const cu = UPPER * ca;
    const C = this.cC;
    C.x = S.x;
    C.y = S.y;
    C.z = S.z;
    C.x += n.x * cu;
    C.y += n.y * cu;
    C.z += n.z * cu;
    this.rrC = UPPER * sa;
  }
  protected rrC = 0;

  /** The elbow on its circle at swivel φ (radians from the pole). */
  protected elbowAt(phi: number, out: THREE.Vector3): THREE.Vector3 {
    const rr = this.rrC;
    const c = rr * Math.cos(phi);
    const sn = rr * Math.sin(phi);
    const C = this.cC, P = this.pC, D = this.sideC;
    // (copy, then two addScaledVector, with their arithmetic written out: this is the busiest call of the solve)
    out.x = C.x + P.x * c;
    out.y = C.y + P.y * c;
    out.z = C.z + P.z * c;
    out.x += D.x * sn;
    out.y += D.y * sn;
    out.z += D.z * sn;
    return out;
  }

  /**
   * Across forearm `a`: the back of a palm-down hand. Facing the sky (world up across the forearm),
   * as a hand held flat in the wind is; where the forearm is near upright and "up across it" means
   * little, away from the point of the elbow instead (the forearm pronated).
   */
  protected palmDown(a: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
    const el = this.elbowBack(a, this.pdC);
    // (smooth(0.7, 0.92, |a.y|), and the vector arithmetic, written out: this is asked for hundreds of times a frame.)
    const ay = a.y < 0 ? -a.y : a.y;
    let t = (ay - 0.7) / (0.92 - 0.7);
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const w = 1 - t * t * (3 - 2 * t);
    out.x = 0;
    out.y = 1;
    out.z = 0;
    const na = -a.y;
    out.x += a.x * na;
    out.y += a.y * na;
    out.z += a.z * na;
    if (out.x * out.x + out.y * out.y + out.z * out.z < 1e-8) return out.copy(el);
    let l = Math.sqrt(out.x * out.x + out.y * out.y + out.z * out.z) || 1;
    let inv = 1 / l;
    out.x *= inv;
    out.y *= inv;
    out.z *= inv;
    out.x *= w;
    out.y *= w;
    out.z *= w;
    const w1 = 1 - w;
    out.x += el.x * w1;
    out.y += el.y * w1;
    out.z += el.z * w1;
    const nd = -(out.x * a.x + out.y * a.y + out.z * a.z);
    out.x += a.x * nd;
    out.y += a.y * nd;
    out.z += a.z * nd;
    const ls = out.x * out.x + out.y * out.y + out.z * out.z;
    if (ls < 1e-10) return out.copy(el);
    l = Math.sqrt(ls) || 1;
    inv = 1 / l;
    out.x *= inv;
    out.y *= inv;
    out.z *= inv;
    return out;
  }
  /** Across forearm `a`: away from the point of the elbow (the back of a pronated hand). */
  protected elbowBack(a: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
    out.subVectors(this.E, this.S);
    const nd = -(out.x * a.x + out.y * a.y + out.z * a.z);
    out.x += a.x * nd;
    out.y += a.y * nd;
    out.z += a.z * nd;
    if (out.x * out.x + out.y * out.y + out.z * out.z < 1e-10) out.set(0, -1, 0).addScaledVector(a, a.y);
    const l = Math.sqrt(out.x * out.x + out.y * out.y + out.z * out.z) || 1;
    const inv = 1 / l;
    out.x *= inv;
    out.y *= inv;
    out.z *= inv;
    out.x = -out.x;
    out.y = -out.y;
    out.z = -out.z;
    return out;
  }
  protected pdC = V();

  protected fa3 = new THREE.Matrix4();
  /** Finger k's angles, in fAng: fan, then the knuckle, middle and last joints. */
  protected fAng = new Float64Array(4);
  protected fingerAngles(ch: Float32Array, k: number): void {
    const out = this.fAng;
    out[0] = clamp(REST_FAN[k] + ch[FAN + k], -0.5, 0.5);
    const R = REST_FLEX[k];
    // (Pinching, the index finger comes the last of the way round to the thumb's pad as well as the thumb to it.)
    const pin = k === 0 ? clamp(ch[PINCH], 0, 1) : 0;
    const m = clamp(R[0] + ch[FLEX + k * 3] + 0.12 * pin, -0.35, 1.6);
    const p = clamp(R[1] + ch[FLEX + k * 3 + 1] + 0.5 * pin, -0.05, 1.75);
    // The last joint follows the middle one (they share a tendon).
    const d0 = R[2] + ch[FLEX + k * 3 + 2];
    const dd = clamp(d0 * 0.6 + p * 0.7 * 0.4, -0.12, 1.35) * (1 - 0.55 * pin);
    out[1] = m;
    out[2] = p;
    out[3] = dd;
  }
  /** The thumb's angles, in tAng: swung forward along the index (about the hand's up axis), turned under the palm
   * (opposition, about the hand's long axis), then flexed at its base, knuckle and tip. */
  protected tAng = new Float64Array(5);
  protected tWork = new Float64Array(5);
  protected tSolved = new Float64Array(5);
  protected tcM = [0, 1, 2].map(() => new THREE.Matrix4());
  /**
   * What the thumb is asked to reach: 0..2 where its pad (the middle of the ball of its tip) goes; 3..5 where its last
   * joint goes, 6 how much that counts; 7..9 which way its nail faces, 10 how much that counts.
   */
  protected tGoal = new Float64Array(11);
  protected tPinch = new Float64Array(11);
  protected tSeed = new Float64Array(5);
  protected thumbAngles(ch: Float32Array): void {
    const pinch = clamp(ch[PINCH], 0, 1);
    const tuck = clamp(ch[TUCK], 0, 1);
    const a = this.tWork;
    // Left alone it lies loosely beside the index finger, its nail turned up and out.
    a[0] = 0.41 + ch[TFAN] * 0.6;
    a[1] = 0.02 + ch[TFAN] * 0.5;
    a[2] = 0.02 + ch[TH];
    a[3] = 0.06 + ch[TH + 1];
    a[4] = 0.06 + ch[TH + 2];
    // Folded, it goes over the fingers that are curled (foldGoal: only as far as they are, so it waits beside the
    // hand while they close and is off them before they open); pinching, its pad finds the index finger's.
    const fold = tuck > 0.01 ? tuck * this.foldGoal(ch) : 0;
    const pull = Math.max(pinch, fold);
    if (pull > 0.01) {
      const g = this.tGoal;
      if (pinch > 0.01) {
        const p = this.tPinch;
        this.pinchGoal(ch, p);
        const k = pinch / (pinch + fold);
        for (let i = 0; i < 11; i++) g[i] = fold > 0 ? g[i] + (p[i] - g[i]) * k : p[i];
      }
      const k = pinch / (pinch + fold);
      const from = this.tSeed;
      for (let i = 0; i < 5; i++) from[i] = FOLD_FROM[i] + (PINCH_FROM[i] - FOLD_FROM[i]) * k;
      this.reachThumb(from, g);
      // (Its base swings under the hand first and its tip bends in last: round the fingers, not through them.)
      const s = this.tSolved;
      const early = pull * (2 - pull), late = pull * pull;
      for (let i = 0; i < 5; i++) a[i] += (s[i] - a[i]) * (i < 2 ? early : late);
    }
    const out = this.tAng;
    for (let i = 0; i < 5; i++) out[i] = clamp(a[i], THUMB_LO[i], THUMB_HI[i]);
  }
  /** On finger k as curled: the spot the folded thumb lies on, `rise` above its bone (m), in tOn (0..2), and the way its back faces there (3..5). */
  protected tOn = new Float64Array(6);
  protected onFinger(ch: Float32Array, k: number, rise: number): void {
    const M = this.tcM, f = FINGERS[k], o = this.tOn;
    this.fingerChain(ch, k, M);
    // (Curled right up, the middle bone lies across the front of the fist; hooked round a rail, the last bone does.)
    const w = smooth(2.0, 2.9, this.fAng[1] + this.fAng[2]);
    const a = M[1].elements, b = M[2].elements;
    const la = f.len[1] * 0.5, ha = (f.r[1] + f.r[2]) * 0.5 + rise;
    const lb = f.len[2] * 0.35, hb = (f.r[2] + f.r[3]) * 0.5 + rise;
    for (let i = 0; i < 3; i++) {
      const pa = a[12 + i] + a[i] * la + a[4 + i] * ha;
      const pb = b[12 + i] + b[i] * lb + b[4 + i] * hb;
      o[i] = pb + (pa - pb) * w;
      o[3 + i] = b[4 + i] + (a[4 + i] - b[4 + i]) * w;
    }
  }
  /**
   * Where the thumb folds to, in tGoal, and how far it may (0..1): across the backs of the curled fingers, its last
   * joint over the index finger, its pad on the middle finger (or on the middle finger alone while the index points).
   */
  protected foldGoal(ch: Float32Array): number {
    const g = this.tGoal;
    const o = this.tOn;
    this.onFinger(ch, 0, THUMB.r[2] + 0.004);
    const wi = smooth(1.6, 2.3, this.fAng[1] + this.fAng[2]);
    g[3] = o[0];
    g[4] = o[1];
    g[5] = o[2];
    this.onFinger(ch, 1, THUMB.r[3] - PRESS);
    const cm = this.fAng[1] + this.fAng[2] + this.fAng[3];
    for (let i = 0; i < 3; i++) {
      // (Both fingers there: its pad comes down between them, nearer the middle one.)
      g[i] = o[i] + (g[3 + i] - o[i]) * 0.2 * wi;
      g[7 + i] = o[3 + i];
    }
    // (The index straight, pointing: only the middle finger is there to fold over.)
    g[6] = 1.1 * wi;
    g[10] = 0.0015;
    return smooth(2.2, 3.1, cm);
  }
  /**
   * Where the thumb's pad goes to meet the index finger's: the two balls of the fingertips touching, the thumb coming
   * from behind and below, so each pad faces the other as nearly as a thumb can bring it.
   */
  protected pinchGoal(ch: Float32Array, g: Float64Array): void {
    const M = this.tcM;
    const f = FINGERS[0];
    this.fingerChain(ch, 0, M);
    const e = M[2].elements;
    const l = f.len[2] - f.r[3] * 0.85, h = f.r[3] + THUMB.r[3] - PRESS;
    const nx = -0.8 * e[4], ny = -0.8 * e[5] - 0.45, nz = -0.8 * e[6];
    const n = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz);
    g[0] = e[12] + e[0] * l + nx * n * h;
    g[1] = e[13] + e[1] * l + ny * n * h;
    g[2] = e[14] + e[2] * l + nz * n * h;
    g[7] = nx * n;
    g[8] = ny * n;
    g[9] = nz * n;
    g[6] = 0;
    g[10] = 0.005;
  }

  protected tJ = new Float64Array(45);
  protected tR = new Float64Array(9);
  protected tH = new Float64Array(25);
  protected tG = new Float64Array(5);
  protected tP = new Float64Array(12);
  protected tY = V();
  protected tZ = V();
  protected tT = V();
  /**
   * The thumb's five angles that bring it nearest the goal `g` (hand frame), in tSolved: a few damped least-squares
   * steps from `a0`, held toward it, so the answer moves smoothly as the fingers do.
   * (It was a search in fixed steps of angle: it stopped short, and jumped from one step to the next.)
   */
  protected reachThumb(a0: Float64Array, g: Float64Array): void {
    const a = this.tSolved;
    for (let i = 0; i < 5; i++) a[i] = a0[i];
    const J = this.tJ, R = this.tR, H = this.tH, G = this.tG, P = this.tP, Y = this.tY, Z = this.tZ;
    const q = this.ttQ, v = this.ttV;
    const L = THUMB.len;
    const wj = g[6], wn = g[10];
    for (let it = 0; it < 9; it++) {
      // The joints and the pad for these angles.
      q.setFromAxisAngle(this.Xax, -a[1]).multiply(this.qY.setFromAxisAngle(this.Yax, -a[0])).multiply(this.thumbRot);
      const ro = a[1] > 0 ? THUMB_ROLL : 0;
      const T = this.tT.set(1, 0, 0).applyQuaternion(q);
      q.multiply(this.qR.setFromAxisAngle(this.Xax, -ro * a[1]));
      Z.set(0, 0, 1).applyQuaternion(q);
      let px = THUMB.cmc[0], py = THUMB.cmc[1], pz = THUMB.cmc[2];
      for (let j = 0; j < 3; j++) {
        P[j * 3] = px;
        P[j * 3 + 1] = py;
        P[j * 3 + 2] = pz;
        q.multiply(this.qZ.setFromAxisAngle(this.Zax, -a[2 + j]));
        v.set(j < 2 ? L[j] : L[2] - THUMB.r[3] * 0.85, 0, 0).applyQuaternion(q);
        px += v.x;
        py += v.y;
        pz += v.z;
      }
      P[9] = px;
      P[10] = py;
      P[11] = pz;
      Y.set(0, 1, 0).applyQuaternion(q);
      R[0] = g[0] - px;
      R[1] = g[1] - py;
      R[2] = g[2] - pz;
      for (let i = 0; i < 3; i++) R[3 + i] = (g[3 + i] - P[6 + i]) * wj;
      R[6] = (g[7] - Y.x) * wn;
      R[7] = (g[8] - Y.y) * wn;
      R[8] = (g[9] - Y.z) * wn;
      // How each turns with each angle: about the hand's long axis, its up axis carried round by that, and the flexions' one hinge.
      const ca = Math.cos(a[1]), sa = Math.sin(a[1]);
      for (let c = 0; c < 5; c++) {
        const ux = c === 1 ? -1 - ro * T.x : c === 0 ? 0 : -Z.x;
        const uy = c === 1 ? -ro * T.y : c === 0 ? -ca : -Z.y;
        const uz = c === 1 ? -ro * T.z : c === 0 ? sa : -Z.z;
        const o = c < 3 ? 0 : (c - 2) * 3;
        const bx = P[o], by = P[o + 1], bz = P[o + 2];
        let dx = px - bx, dy = py - by, dz = pz - bz;
        J[c] = uy * dz - uz * dy;
        J[5 + c] = uz * dx - ux * dz;
        J[10 + c] = ux * dy - uy * dx;
        // (The last joint isn't moved by its own bend.)
        const k = c < 4 ? wj : 0;
        dx = P[6] - bx;
        dy = P[7] - by;
        dz = P[8] - bz;
        J[15 + c] = (uy * dz - uz * dy) * k;
        J[20 + c] = (uz * dx - ux * dz) * k;
        J[25 + c] = (ux * dy - uy * dx) * k;
        J[30 + c] = (uy * Y.z - uz * Y.y) * wn;
        J[35 + c] = (uz * Y.x - ux * Y.z) * wn;
        J[40 + c] = (ux * Y.y - uy * Y.x) * wn;
      }
      for (let i = 0; i < 5; i++) {
        let s = THUMB_HOLD * (a0[i] - a[i]);
        for (let r = 0; r < 9; r++) s += J[r * 5 + i] * R[r];
        G[i] = s;
        for (let k = 0; k <= i; k++) {
          let hh = i === k ? THUMB_HOLD + THUMB_DAMP : 0;
          for (let r = 0; r < 9; r++) hh += J[r * 5 + i] * J[r * 5 + k];
          H[i * 5 + k] = hh;
        }
      }
      // (Solved in place: H is symmetric and positive, so its square root in triangles, Cholesky.)
      for (let i = 0; i < 5; i++) {
        for (let k = 0; k <= i; k++) {
          let s = H[i * 5 + k];
          for (let m = 0; m < k; m++) s -= H[i * 5 + m] * H[k * 5 + m];
          H[i * 5 + k] = i === k ? Math.sqrt(s) : s / H[k * 5 + k];
        }
      }
      for (let i = 0; i < 5; i++) {
        let s = G[i];
        for (let k = 0; k < i; k++) s -= H[i * 5 + k] * G[k];
        G[i] = s / H[i * 5 + i];
      }
      for (let i = 4; i >= 0; i--) {
        let s = G[i];
        for (let k = i + 1; k < 5; k++) s -= H[k * 5 + i] * G[k];
        G[i] = s / H[i * 5 + i];
      }
      for (let i = 0; i < 5; i++) a[i] = clamp(a[i] + clamp(G[i], -0.6, 0.6), THUMB_LO[i], THUMB_HI[i]);
    }
  }
  protected ttQ = new THREE.Quaternion();
  protected ttV = V();

  protected qY = new THREE.Quaternion();
  protected qZ = new THREE.Quaternion();
  protected Yax = new THREE.Vector3(0, 1, 0);
  protected Zax = new THREE.Vector3(0, 0, 1);
  protected fcQ = new THREE.Quaternion();
  protected fcV = V();
  protected fcRes = V();
  /** Finger k's bones in the hand's frame for a set of channels; returns the tip (in `res`). */
  protected fingerChain(ch: Float32Array, k: number, out: THREE.Matrix4[] | null, res: THREE.Vector3 = this.fcRes): THREE.Vector3 {
    const F = FINGERS[k];
    this.fingerAngles(ch, k);
    const ang = this.fAng;
    const q = this.fcQ.setFromAxisAngle(this.Yax, -ang[0]);
    const p = res.set(F.mcp[0], F.mcp[1], F.mcp[2]);
    for (let j = 0; j < 3; j++) {
      q.multiply(this.qZ.setFromAxisAngle(this.Zax, -ang[1 + j]));
      if (out) out[j].compose(p, q, ONE);
      p.add(this.fcV.set(F.len[j], 0, 0).applyQuaternion(q));
    }
    return p;
  }
  protected Xax = new THREE.Vector3(1, 0, 0);
  protected qX = new THREE.Quaternion();
  protected qR = new THREE.Quaternion();
  protected tcQ = new THREE.Quaternion();
  protected tcV = V();
  protected tcRes = V();
  protected tWas = new Float64Array(5);
  protected tSeen = false;
  protected thumbChain(ch: Float32Array, out: THREE.Matrix4[], res: THREE.Vector3, dt: number): THREE.Vector3 {
    this.thumbAngles(ch);
    const ang = this.tAng;
    // (As drawn, no joint turns faster than a quick thumb can: fingers snapping open all at once can ask for it.)
    const was = this.tWas;
    const most = this.tSeen ? THUMB_RATE * dt : 9;
    this.tSeen = true;
    for (let i = 0; i < 5; i++) was[i] = ang[i] = was[i] + clamp(ang[i] - was[i], -most, most);
    const fwd = ang[0], opp = ang[1], f0 = ang[2];
    const q = this.tcQ.copy(this.qX.setFromAxisAngle(this.Xax, -opp)).multiply(this.qY.setFromAxisAngle(this.Yax, -fwd)).multiply(this.thumbRot).multiply(this.qR.setFromAxisAngle(this.Xax, -THUMB_ROLL * Math.max(0, opp))).multiply(this.qZ.setFromAxisAngle(this.Zax, -f0));
    const p = res.set(THUMB.cmc[0], THUMB.cmc[1], THUMB.cmc[2]);
    for (let j = 0; j < 3; j++) {
      if (j > 0) q.multiply(this.qZ.setFromAxisAngle(this.Zax, -ang[2 + j]));
      out[j].compose(p, q, ONE);
      p.add(this.tcV.set(THUMB.len[j], 0, 0).applyQuaternion(q));
    }
    return p;
  }


  /**
   * The hand as it is about to be drawn, read against the forearm (whatever turned it: the solve,
   * the guard's blend toward the last pose, the turn toward the glass): the forearm's twist, the
   * side bend and the bend up or down at the wrist. Each is held within a child's range (the twist
   * TW_MIN..TW_MAX, the side bend ±WG_DEV, flexion WG_FLEX..extension WG_EXT) and the hand rebuilt
   * from them, and the skin's twist is taken from the hand as drawn, so the two always agree.
   * (Before, the twist was the solve's and the hand was turned afterwards: they could part by half
   * a turn, and the wrist read as broken.)
   */
  protected wristGuard(a: THREE.Vector3, Ye: THREE.Vector3): void {
    const hz = this.wgZ.set(0, 0, 1).applyQuaternion(this.handQ);
    const hx = this.wgX.set(1, 0, 0).applyQuaternion(this.handQ);
    // The twisted forearm's back: across the forearm and across the hand's z (the side bend turns
    // the hand about it, the flexion leaves the hand's z where it is).
    const Y = this.wgY.crossVectors(hz, a);
    if (Y.lengthSq() < 1e-8) Y.copy(this.wgX.set(0, 1, 0).applyQuaternion(this.handQ)).addScaledVector(a, -this.wgX.dot(a));
    {
      const yl = Math.sqrt(Y.x * Y.x + Y.y * Y.y + Y.z * Y.z) || 1;
      const yinv = 1 / yl;
      Y.x *= yinv;
      Y.y *= yinv;
      Y.z *= yinv;
    }
    hx.set(1, 0, 0).applyQuaternion(this.handQ);
    const wt = this.wgT.crossVectors(Ye, Y);
    let tw = Math.atan2(wt.x * a.x + wt.y * a.y + wt.z * a.z, Ye.x * Y.x + Ye.y * Y.y + Ye.z * Y.z);
    // (Of the turns that give the same hand, the one nearest the twist last drawn.)
    tw = this.twC + Math.atan2(Math.sin(tw - this.twC), Math.cos(tw - this.twC));
    const twK = clamp(tw, TW_MIN - 4 * DEG, TW_MAX + 4 * DEG);
    const Yt = this.wgY.copy(Ye).applyAxisAngle(a, twK);
    const Zt = this.wgT.crossVectors(a, Yt);
    const dev = Math.atan2(-(hz.x * a.x + hz.y * a.y + hz.z * a.z), hz.x * Zt.x + hz.y * Zt.y + hz.z * Zt.z);
    let es = hx.x * Yt.x + hx.y * Yt.y + hx.z * Yt.z;
    es = es < -1 ? -1 : es > 1 ? 1 : es;
    const ext = Math.asin(es);
    const devK = clamp(dev, -WG_DEV, WG_DEV);
    const extK = clamp(ext, WG_FLEX, WG_EXT);
    this.twC = twK;
    if (twK === tw && devK === dev && extK === ext) return;
    basisInto(this.fa3, a, Yt, Zt);
    this.handQ.setFromRotationMatrix(this.fa3).multiply(this.qd.setFromAxisAngle(this.Yax, -devK)).multiply(this.qe.setFromAxisAngle(this.Zax, extK));
    this.wristHeld++;
  }
  /** Frames the wrist guard had to hold the hand (for testing). */
  wristHeld = 0;
  protected wgX = V();
  protected wgY = V();
  protected wgZ = V();
  protected wgT = V();

  protected tmpM = [0, 1, 2].map(() => new THREE.Matrix4());
  protected Hm = new THREE.Matrix4();
  protected pA = V();
  protected pYe = V();
  protected pUa = V();
  protected pHinge = V();
  protected pUy = V();
  protected pZ = V();
  protected pAt = V();
  protected pPos = V();
  protected pSc = V();
  protected pRot = new THREE.Quaternion();
  protected setBone(i: number, p: THREE.Vector3, q: THREE.Quaternion): void {
    this.bones[i].matrix.compose(p, q, ONE);
    this.bones[i].matrixWorldNeedsUpdate = true;
  }
  /** Every bone's matrix (car space) from the solved arm and the drawn channels. */
  protected pose(ch: Float32Array, dt: number): void {
    const S = this.S, E = this.E, W = this.W;
    const a = this.pA.subVectors(W, E).normalize();
    // At the elbow the forearm is fixed to the hinge (its back away from the point of the elbow, as in
    // the bind pose); toward the wrist it twists to the back of the hand as turned. The bones all hold
    // the hinge's frame; the skin shader turns each point by its share of the twist (exact, so the
    // skin never thins or ripples). (orientHand measured the twist: the palm-down back's angle off
    // the elbow's, within a quarter turn, plus the roll, held in the forearm's range.)
    const Ye = this.elbowBack(a, this.pYe);
    // ---- The wrist as drawn, held within what a wrist does (the last word, on the final pose) ----
    this.wristGuard(a, Ye);
    this.mat.uniforms.uTwist.value = this.twC;
    // The upper arm: along itself, sharing the forearm's hinge (the elbow bends about one axis, the
    // same in both bones, whatever the bend). (Its back was the forearm's back with the upper arm's
    // part taken out: past a right angle that turned over, and the upper arm rolled half a turn
    // against the forearm, wringing the skin at the elbow.)
    const ua = this.pUa.subVectors(E, S).normalize();
    const hinge = this.pHinge.crossVectors(a, Ye).normalize();
    const uy = this.pUy.crossVectors(hinge, ua).normalize();
    this.setBone(B_UPPER, S, this.q.setFromRotationMatrix(basisInto(this.m4, ua, uy, hinge)));
    // The forearm's four bones, all in the hinge's frame (the twist is the shader's).
    this.q.setFromRotationMatrix(basisInto(this.m4, a, Ye, this.pZ.crossVectors(a, Ye)));
    for (let i = 0; i < 4; i++) this.setBone(B_FA + i, this.pAt.copy(E).addScaledVector(a, (FORE * i) / 3), this.q);
    this.setBone(B_HAND, W, this.handQ);
    const Hm = this.Hm.compose(W, this.handQ, ONE);
    const tmp = this.tmpM;
    const pos = this.pPos;
    const rot = this.pRot;
    const sc = this.pSc;
    for (let k = 0; k < 4; k++) {
      this.fingerChain(ch, k, tmp);
      for (let j = 0; j < 3; j++) {
        tmp[j].premultiply(Hm).decompose(pos, rot, sc);
        this.setBone(B_FINGER + k * 3 + j, pos, rot);
      }
    }
    this.thumbChain(ch, tmp, this.tcRes, dt);
    for (let j = 0; j < 3; j++) {
      tmp[j].premultiply(Hm).decompose(pos, rot, sc);
      this.setBone(B_THUMB + j, pos, rot);
    }
  }
}
