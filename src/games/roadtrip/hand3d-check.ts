// Testing aids for the child's arm (hand3d.ts), loaded only when asked for (window.__hand.stress,
// .coverage, .sweep, .shot). They step the rig itself, synchronously, with the last input the game
// gave it, and read the joints off the final bones (what the skin is drawn with), not the solver's
// own numbers: so a limit that holds in the solve but breaks on the way to the bones shows up.
import * as THREE from 'three';
import type { Hand3D, Hand3DInput } from './hand3d';
import { HAND_LAYER, WIN_Z } from './hand3d';
import { B_UPPER, B_FA, B_HAND, B_FINGER, B_THUMB, FINGERS, FORE, THUMB, UPPER } from './hand3d-mesh';
import { POSES } from './hand-motion';
import type { HandPose } from './hand-intent';
import { LAYOUT } from './interior';
import { CHILD } from './child-body';

type Pt = [number, number];
const DEG = 180 / Math.PI;
const REF_W = 1344;
const REF_H = 756;

/** The rig's insides, as the aids need them (hand3d.ts keeps them private). */
interface Rig {
  bones: THREE.Bone[];
  S: THREE.Vector3;
  E: THREE.Vector3;
  W: THREE.Vector3;
  T: THREE.Vector3;
  handQ: THREE.Quaternion;
  twC: number;
  camC: THREE.PerspectiveCamera | null;
  lastIn: Hand3DInput | null;
  rend: THREE.WebGLRenderer | null;
  mat: THREE.ShaderMaterial;
  root: THREE.Group;
  body3d: { root: THREE.Object3D };
  lower: { mesh: THREE.Object3D };
  ms: number;
  glassPen(): number;
  anchorLocal(): THREE.Vector3;
  update(o: Hand3DInput): void;
  clearance(): number;
}
const rigOf = (h: Hand3D) => h as unknown as Rig;
interface Dbg {
  tip(p: Pt | null): void;
  raw(on: boolean): void;
  force(i: { pose: HandPose; strength?: number } | null): void;
  roll(k: number | null): void;
  env(o: Record<string, number> | null): void;
  release(): void;
}
const dbg = () => (window as unknown as { __hand: Dbg }).__hand;

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const basis = (b: THREE.Bone) => {
  const x = new THREE.Vector3(), y = new THREE.Vector3(), z = new THREE.Vector3();
  b.matrix.extractBasis(x, y, z);
  return [x.normalize(), y.normalize(), z.normalize()];
};
const cl = (v: number) => Math.max(-1, Math.min(1, v));

export interface JointRead {
  /** The elbow's bend measured in the upper arm bone's own frame (degrees, + toward its y): the hinge as the skin sees it. */
  elbow: number;
  /** The forearm out of the upper arm's hinge plane (degrees). */
  hingeOff: number;
  /** The forearm bone's roll off the upper arm's about the hinge (degrees: 0 matched, 180 turned over). */
  elbowRoll: number;
  /** The elbow's bend from the bone directions alone (degrees, unsigned). */
  bend: number;
  /** The elbow's bend as seen on screen (degrees, signed: unreliable, the shoulder is beside the eye). */
  screen: number;
  /** Which side of the shoulder-to-wrist line the elbow is seen on from the eye (signed volume, normalised: its sign is the side). */
  eyeSide: number;
  /** Which way the point of the elbow faces (unit, car space): out from the shoulder-to-wrist line. */
  point: THREE.Vector3;
  /** The wrist, from the hand bone in the forearm's twisted frame (degrees): extension (+), side bend, and the roll left over. */
  ext: number;
  dev: number;
  wristRoll: number;
  /** The fingers' joints (radians of flexion, + curling), and how far off their hinge (radians). */
  fingers: number[][];
  fingerOff: number;
}

/** Every joint, read from the bones as drawn. */
export function readJoints(h: Hand3D): JointRead {
  const R = rigOf(h);
  const B = R.bones;
  const [ux, uy, uz] = basis(B[B_UPPER]);
  const [fx, , fz] = basis(B[B_FA]);
  const elbow = Math.atan2(fx.dot(uy), fx.dot(ux)) * DEG;
  const hingeOff = Math.asin(cl(fx.dot(uz))) * DEG;
  const elbowRoll = Math.acos(cl(fz.dot(uz))) * DEG;
  const bend = ux.angleTo(fx) * DEG;
  let screen = 0;
  const cam = R.camC;
  if (cam) {
    const p = (v: THREE.Vector3) => v.clone().project(cam);
    const s = p(R.S), e = p(R.E), w = p(R.W);
    const u = [e.x - s.x, e.y - s.y], f = [w.x - e.x, w.y - e.y];
    screen = Math.atan2(u[0] * f[1] - u[1] * f[0], u[0] * f[0] + u[1] * f[1]) * DEG;
  }
  // Which side of the shoulder-to-wrist line the elbow is seen on from the eye (+1 / -1): the bend's
  // direction as the child sees it. (A flip with the arm well bent reads as the elbow bending backwards.)
  let eyeSide = 0;
  if (cam) {
    const e = cam.position;
    const s3 = R.S.clone().sub(e), w3 = R.W.clone().sub(e), e3 = R.E.clone().sub(e);
    const v = e3.dot(s3.clone().cross(w3)) / (s3.length() * w3.length() * e3.length());
    eyeSide = v;
  }
  const n = new THREE.Vector3().subVectors(R.W, R.S).normalize();
  const point = new THREE.Vector3().subVectors(R.E, R.S);
  point.addScaledVector(n, -point.dot(n)).normalize();
  // The wrist: the last forearm bone turned by the skin's twist (hand3d-mat.ts: y' = c y + s z).
  const [ax, ay, az] = basis(B[B_FA + 3]);
  const c = Math.cos(R.twC), s = Math.sin(R.twC);
  const Y = ay.clone().multiplyScalar(c).addScaledVector(az, s);
  const Z = az.clone().multiplyScalar(c).addScaledVector(ay, -s);
  const [hx, hy] = basis(B[B_HAND]);
  const ext = Math.atan2(hx.dot(Y), Math.hypot(hx.dot(ax), hx.dot(Z))) * DEG;
  const dev = Math.atan2(hx.dot(Z), hx.dot(ax)) * DEG;
  const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(ax, Y, Z));
  q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -dev / DEG)).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), ext / DEG));
  const yExp = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
  const wristRoll = Math.atan2(new THREE.Vector3().crossVectors(yExp, hy).dot(hx), yExp.dot(hy)) * DEG;
  const hb = basis(B[B_HAND]);
  const fingers: number[][] = [];
  let fingerOff = 0;
  const chain = (first: number) => {
    const out: number[] = [];
    let P = hb;
    for (let j = 0; j < 3; j++) {
      const [x] = basis(B[first + j]);
      const v = [x.dot(P[0]), x.dot(P[1]), x.dot(P[2])];
      if (j === 0) out.push(Math.asin(cl(-v[1])));
      else {
        out.push(Math.atan2(-v[1], v[0]));
        fingerOff = Math.max(fingerOff, Math.abs(Math.asin(cl(v[2]))));
      }
      P = basis(B[first + j]);
    }
    return out;
  };
  for (let k = 0; k < 4; k++) fingers.push(chain(B_FINGER + k * 3));
  const th = chain(B_THUMB);
  fingers.push([NaN, th[1], th[2]]);
  return { elbow, hingeOff, elbowRoll, bend, screen, eyeSide, point, ext, dev, wristRoll, fingers, fingerOff };
}

/** The index finger's pad where it is nearest the glass (car space), from its last bone (as hand3d.ts padContact). */
function padOf(h: Hand3D): THREE.Vector3 {
  const R = rigOf(h);
  const b = R.bones[B_FINGER + 2].matrix;
  const p0 = new THREE.Vector3().setFromMatrixPosition(b);
  const x = new THREE.Vector3().setFromMatrixColumn(b, 0).normalize();
  const p1 = p0.clone().addScaledVector(x, FINGERS[0].len[2] - FINGERS[0].r[3] * 0.85);
  return p0.z + FINGERS[0].r[2] > p1.z + FINGERS[0].r[3] ? p0.setZ(p0.z + FINGERS[0].r[2]) : p1.setZ(p1.z + FINGERS[0].r[3]);
}

/** Step the rig one frame with the game's last input, changed by `o`. */
function step(h: Hand3D, t: number, o: Partial<Hand3DInput> = {}) {
  const R = rigOf(h);
  if (!R.lastIn) throw new Error('the arm has not been updated yet');
  const base = R.lastIn;
  R.update({ ...base, ...o, t });
  R.lastIn = base;
}

/** The fingertip (the pose's anchor) where it really is (car space). */
function anchorAt(h: Hand3D) {
  const R = rigOf(h);
  return R.anchorLocal().applyQuaternion(R.handQ).add(R.W);
}

const LIMITS = {
  finger: [[-0.35, 1.6], [-0.05, 1.75], [-0.12, 1.35]],
  thumb: [[-0.1, 1.2], [-0.2, 1.3]],
};

/**
 * Drive the arm through `n` frames of random targets, speeds, poses, palm turns, window states
 * (window up included: the drawing posture, fists high on the glass), frame times, the outside
 * view, the hand tilted into the air and the palm turned to the wind, and report the worst of every
 * joint as drawn (degrees); how often the elbow is seen crossing the arm from the eye (eyeFlips); with
 * the window down, how often the arm goes into the door or the frame (penDown, over 6 mm; penDownBig,
 * over 15 mm) and the elbow points forward and in (fwdIn); the rig's time (ms, p99, over1: frames over
 * 1 ms) and its work per frame (trial placements, solves, swivel costs).
 */
/** How far the elbow is swung in toward the child's middle from straight down, about the shoulder-to-wrist line (degrees; 0 when outward). */
export function inboard(R: Rig): number {
  const n = new THREE.Vector3().subVectors(R.W, R.S).normalize();
  const d = new THREE.Vector3(0, -1, 0);
  d.addScaledVector(n, -d.dot(n)).normalize();
  const p = new THREE.Vector3().subVectors(R.E, R.S);
  p.addScaledVector(n, -p.dot(n)).normalize();
  const side = p.clone().addScaledVector(d, -p.dot(d));
  return side.z < 0 ? Math.acos(Math.max(-1, Math.min(1, p.dot(d)))) * DEG : 0;
}

export function stress(h: Hand3D, n: number, seed: number, o: { tilt?: boolean } = {}) {
  const R = rigOf(h);
  const D = dbg();
  const r = rng(seed);
  let t = (R.lastIn?.t ?? 0) + 1000;
  const w = {
    elbowMin: 1e9, elbowMax: -1e9, hingeOff: 0, elbowRoll: 0, bendMin: 1e9, bendMax: -1e9,
    extMin: 1e9, extMax: -1e9, devMax: 0, wristRoll: 0, fingerOff: 0, fingerBelow: 0, fingerAbove: 0,
    pointUp: -1e9, pointFlip: 0, elbowJump: 0, ms: 0, msMax: 0, frames: n, eyeFlips: 0, eyeNeg: 0, penMax: 0, penFrames: 0, fwdIn: 0, fwd: 0, penDown: 0, penDownBig: 0, penDownSecs: 0, downSecs: 0, downFrames: 0,
  };
  let seg = 0;
  let to: Pt = [700, 380];
  let at: Pt = [700, 380];
  let speed = 10;
  let win = 0;
  let outK = 0;
  let dtK = 1 / 60;
  let raw = false;
  let tilt = 0;
  let palm = 0;
  let prevPoint: THREE.Vector3 | null = null;
  let lastSide = 0;
  /** Each frame's rig time (ms), for the 99th percentile; and where each view-side flip happened. */
  const times: number[] = [];
  /** Where the elbow pointed forward and in (window down): the spot, the pose, the palm's roll, the bend. */
  const fwdAt: (number | string)[][] = [];
  /** Where the arm was over 15 mm into the door or the frame (window down): frame, spot, pose, roll, tilt, palm, mm, step time. */
  const penAt: (number | string)[][] = [];
  const work = { place: 0, solve: 0, cost: 0, maxSolve: 0 };
  const slow = { ms: 0, frame: -1, place: 0, solve: 0, cost: 0 };
  const flips: { frame: number; win: number; glass: number; at: Pt; pose: string; roll: number | null; bend: number; side: number }[] = [];
  const prevE = new THREE.Vector3();
  let worst = { elbow: 1e9, frame: -1, win: 0, at: [0, 0] as Pt };
  let wrist = { dev: 0, ext: 0, frame: -1, win: 0, pose: '', roll: null as number | null, glass: 0 };
  let pose = '';
  let roll: number | null = null;
  for (let i = 0; i < n; i++) {
    if (--seg <= 0) {
      seg = 10 + Math.floor(r() * 110);
      to = r() < 0.8 ? [520 + r() * 760, r() * 720] : [r() * REF_W, r() * REF_H];
      speed = r() < 0.15 ? 200 : 2 + r() * 30;
      if (r() < 0.15) win = [0, 0, 1, 1, 0.5, 0.2, 0.8][Math.floor(r() * 7)];
      D.env({ window: win });
      raw = r() < 0.5;
      D.raw(raw);
      pose = r() < 0.15 ? 'game' : r() < 0.2 ? 'fist' : POSES[Math.floor(r() * POSES.length)];
      D.force(pose === 'game' ? null : { pose: pose as HandPose, strength: 0.5 + r() * 0.5 });
      roll = r() < 0.6 ? null : r() < 0.5 ? Math.round(r()) : r();
      D.roll(roll);
      outK = win < 0.3 && r() < 0.08 ? 1 : 0;
      // (The hand tilted into the air, either way, or the palm turned to the wind, now and then.)
      tilt = r() < 0.35 ? r() * 2 - 1 : 0;
      palm = r() < 0.12 ? 1 : 0;
      // (`tilt: false`: the hand left level, as the stress was before the player could tilt it.)
      if (o.tilt === false) tilt = palm = 0;
      dtK = [1 / 60, 1 / 60, 1 / 60, 1 / 30, 1 / 144, 1 / 20, 0.1][Math.floor(r() * 7)];
    }
    const dx = to[0] - at[0], dy = to[1] - at[1];
    const d = Math.hypot(dx, dy);
    const k = Math.min(1, (speed * dtK * 60) / Math.max(1e-6, d));
    at = [at[0] + dx * k, at[1] + dy * k];
    D.tip(at);
    t += dtK;
    step(h, t, { outsideK: outK, speed: 25 * r(), tilt, palm });
    w.ms += R.ms;
    w.msMax = Math.max(w.msMax, R.ms);
    times.push(R.ms);
    const wk = (h as unknown as { work: { place: number; solve: number; cost: number } }).work;
    if (wk) {
      work.place += wk.place;
      work.solve += wk.solve;
      work.cost += wk.cost;
      work.maxSolve = Math.max(work.maxSolve, wk.solve);
      if (R.ms > slow.ms) Object.assign(slow, { ms: R.ms, frame: i, ...wk });
    }
    // (How far the arm, as drawn, goes into the door or through the frame: it may rest on the lip by a few mm.)
    const pen = R.clearance();
    w.penMax = Math.max(w.penMax, pen * 1000);
    if (pen > 0.006) w.penFrames++;
    const j = readJoints(h);
    // (The window down, the hand where the game would let it go, seen from the back seat: the arm out of
    // the door and the frame, and the point of the elbow never forward and in across the child.)
    const glass = (h as unknown as { glassG: number }).glassG;
    if (win === 0 && glass === 0 && !raw && outK === 0) {
      w.downFrames++;
      w.downSecs += dtK;
      if (pen > 0.006) w.penDown++;
      if (pen > 0.015) {
        w.penDownBig++;
        w.penDownSecs += dtK;
        if (penAt.length < 400) penAt.push([i, Math.round(at[0]), Math.round(at[1]), pose, roll === null ? -1 : +roll.toFixed(1), +tilt.toFixed(1), palm, Math.round(pen * 1000), +(1 / dtK).toFixed(0)]);
      }
      if (j.bend > 30 && j.point.x > 0.3 && j.point.z < -0.1) {
        w.fwdIn++;
        if (fwdAt.length < 400) fwdAt.push([Math.round(at[0]), Math.round(at[1]), pose, roll === null ? -1 : +roll.toFixed(1), Math.round(j.bend)]);
      }
    }
    // (Any window, any pose: the elbow never swung in toward the child's middle past 35° from straight down, the forearm folded back across the chest.)
    if (!raw && outK === 0 && j.bend > 30 && inboard(R) > 35) w.fwd++;
    if (j.elbow < worst.elbow) worst = { elbow: +j.elbow.toFixed(1), frame: i, win, at: [Math.round(at[0]), Math.round(at[1])] };
    const wb = Math.max(Math.abs(j.dev) - 15, j.ext - 35, -20 - j.ext);
    if (wb > Math.max(Math.abs(wrist.dev) - 15, wrist.ext - 35, -20 - wrist.ext)) wrist = { dev: +j.dev.toFixed(1), ext: +j.ext.toFixed(1), frame: i, win, pose, roll, glass: +(h as unknown as { glassG: number }).glassG.toFixed(2) };
    w.elbowMin = Math.min(w.elbowMin, j.elbow);
    w.elbowMax = Math.max(w.elbowMax, j.elbow);
    w.hingeOff = Math.max(w.hingeOff, Math.abs(j.hingeOff));
    w.elbowRoll = Math.max(w.elbowRoll, j.elbowRoll);
    w.bendMin = Math.min(w.bendMin, j.bend);
    w.bendMax = Math.max(w.bendMax, j.bend);
    w.extMin = Math.min(w.extMin, j.ext);
    w.extMax = Math.max(w.extMax, j.ext);
    w.devMax = Math.max(w.devMax, Math.abs(j.dev));
    w.wristRoll = Math.max(w.wristRoll, Math.abs(j.wristRoll));
    w.fingerOff = Math.max(w.fingerOff, j.fingerOff * DEG);
    j.fingers.forEach((f, k) => {
      const lim = k < 4 ? LIMITS.finger : [[0, 0], ...LIMITS.thumb];
      for (let q = k < 4 ? 0 : 1; q < 3; q++) {
        w.fingerBelow = Math.max(w.fingerBelow, (lim[q][0] - f[q]) * DEG);
        w.fingerAbove = Math.max(w.fingerAbove, (f[q] - lim[q][1]) * DEG);
      }
    });
    w.pointUp = Math.max(w.pointUp, j.point.y);
    // (Seen from the eye: the elbow crossing to the other side of the line while bent 30° or more.)
    if (j.bend > 30 && Math.abs(j.eyeSide) > 0.02) {
      if (lastSide !== 0 && Math.sign(j.eyeSide) !== lastSide) {
        w.eyeFlips++;
        if (flips.length < 60) flips.push({ frame: i, win, glass: +(h as unknown as { glassG: number }).glassG.toFixed(2), at: [Math.round(at[0]), Math.round(at[1])], pose, roll, bend: +j.bend.toFixed(0), side: +j.eyeSide.toFixed(3) });
      }
      lastSide = Math.sign(j.eyeSide);
      if (j.eyeSide < 0) w.eyeNeg++;
    }
    if (prevPoint) w.pointFlip = Math.max(w.pointFlip, prevPoint.angleTo(j.point) * DEG);
    if (i > 0) w.elbowJump = Math.max(w.elbowJump, R.E.distanceTo(prevE) * 1000);
    prevE.copy(R.E);
    prevPoint = j.point.clone();
  }
  D.release();
  D.env(null);
  const rd = (v: number) => +v.toFixed(2);
  times.sort((a, b) => a - b);
  const p99 = rd(times[Math.min(times.length - 1, Math.floor(times.length * 0.99))] ?? 0);
  const over1 = times.filter((x) => x > 1).length;
  const perFrame = { place: rd(work.place / n), solve: rd(work.solve / n), cost: rd(work.cost / n), maxSolve: work.maxSolve };
  return { ...Object.fromEntries(Object.entries(w).map(([k, v]) => [k, rd(k === 'ms' ? v / n : v)])), p99, over1, perFrame, slow, worst, wrist, flips, fwdAt, penAt };
}

function inPoly(poly: readonly Pt[], x: number, y: number) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}
function polyDist(poly: readonly Pt[], x: number, y: number) {
  let d = 1e9;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const ex = b[0] - a[0], ey = b[1] - a[1];
    const t = Math.max(0, Math.min(1, ((x - a[0]) * ex + (y - a[1]) * ey) / (ex * ex + ey * ey || 1)));
    d = Math.min(d, Math.hypot(a[0] + ex * t - x, a[1] + ey * t - y));
  }
  return d;
}

/** The eye's ray through a point of the picture (car space), from the rig's camera. */
function rayThrough(cam: THREE.PerspectiveCamera, p: Pt) {
  cam.updateMatrix();
  const u = new THREE.Vector3((p[0] / REF_W) * 2 - 1, 1 - (p[1] / REF_H) * 2, 0.5).applyMatrix4(cam.projectionMatrixInverse).applyMatrix4(cam.matrix).sub(cam.position).normalize();
  return { o: cam.position.clone(), u };
}

/**
 * How much of the window the fingertip reaches: a grid (every `step` px, 12 px in from the frame)
 * over the opening above the lowered glass (window down: the fingertip out past the glass's plane,
 * on the eye's ray through the spot, within `tol` m of it) and over the glass (window up: the
 * fingertip on the glass at the spot, within `tol`), the arm clear of the frame, the door and the
 * glass in both. The car standing (no wind on the hand). `raw`: the target not first clamped to the
 * rig's own idea of its reach (default true).
 */
export function coverage(h: Hand3D, o: { step?: number; tol?: number; raw?: boolean; only?: number; strict?: boolean } = {}) {
  const R = rigOf(h);
  const D = dbg();
  const stepPx = o.step ?? 24;
  const tol = o.tol ?? 0.01;
  const cam = R.camC!;
  const [g0, g1] = LAYOUT.glass;
  const lipY = (x: number) => g0[1] + ((x - g0[0]) * (g1[1] - g0[1])) / (g1[0] - g0[0]);
  let t = (R.lastIn?.t ?? 0) + 2000;
  const out: Record<string, unknown> = {};
  let ms = 0;
  let frames = 0;
  for (const win of o.only !== undefined ? [o.only] : [0, 1]) {
    D.env({ window: win });
    D.force({ pose: win ? 'point' : 'flat', strength: 1 });
    D.raw(o.raw ?? true);
    const pts: Pt[] = [];
    for (let y = 8, row = 0; y < 756; y += stepPx, row++) {
      const line: Pt[] = [];
      for (let x = 500; x < 1344; x += stepPx) {
        const inRear = inPoly(LAYOUT.rear, x, y) && polyDist(LAYOUT.rear, x, y) >= 12;
        const inQ = inPoly(LAYOUT.quarter, x, y) && polyDist(LAYOUT.quarter, x, y) >= 12;
        if (win === 0 ? inRear && y < lipY(x) - 12 : inRear || inQ) line.push([x, y]);
      }
      if (row & 1) line.reverse();
      pts.push(...line);
    }
    // (The window down, the head goes where head.ts takes it for the body's lean, settled: the eye the
    // spot is aimed and seen from.)
    const view = cam.clone();
    const reach = (h as unknown as { reachEye: THREE.Vector3 }).reachEye;
    const at = () => {
      view.position.copy(cam.position);
      if (win === 0 && reach) view.position.add(reach);
      view.updateMatrix();
      return view;
    };
    D.tip(pts[0]);
    for (let i = 0; i < 120; i++) step(h, (t += 1 / 60), { speed: 0, outsideK: 0, tilt: 0, palm: 0, view: at() });
    let ok = 0, okQ = 0, nQ = 0, seen = 0;
    const miss: [number, number, number][] = [];
    for (const p of pts) {
      D.tip(p);
      // (Until the hand and the body have both come to rest: ten still frames running, at most 4 s.)
      const last = new THREE.Vector3(1e9, 0, 0);
      const lastB = new THREE.Vector3();
      let still = 0;
      for (let i = 0; i < 240 && still < 10; i++) {
        step(h, (t += 1 / 60), { speed: 0, outsideK: 0, tilt: 0, palm: 0, view: at() });
        ms += R.ms;
        frames++;
        const a = anchorAt(h);
        const b = (h as unknown as { body: THREE.Vector3 }).body ?? new THREE.Vector3();
        still = a.distanceTo(last) < 0.0002 && b.distanceTo(lastB) < 0.0002 ? still + 1 : 0;
        last.copy(a);
        lastB.copy(b);
      }
      // (Less the wind's and the gestures' small push: where the arm itself put the fingertip.)
      const a = anchorAt(h).sub((h as unknown as { pushAt?: THREE.Vector3 }).pushAt ?? new THREE.Vector3());
      const r = rayThrough(cam, p);
      // (Seen from the eye where the head is: its ray through the spot, the rest eye's way.)
      if (win === 0) r.o.copy(at().position);
      let err: number;
      if (win === 0) {
        const v = a.clone().sub(r.o);
        err = v.clone().addScaledVector(r.u, -v.dot(r.u)).length();
        // (Seen there at all, the hand on the eye's ray, in the car or out: for the record.)
        if (err <= tol && R.clearance() <= 0.006) seen++;
        // (At the opening: out past the glass's plane, or at most 3 cm short of it. Low over the lip,
        // where out there the arm would go through the door, the hand may hover or rest over the door's
        // top instead, the forearm on it: up to 6 cm in. `strict`: 3 cm everywhere, as before.)
        const low = !o.strict && p[1] > lipY(p[0]) - 70;
        const short = low ? 0.06 : 0.03;
        if (a.z < WIN_Z - short) err = Math.max(err, WIN_Z - short - a.z);
      } else {
        // (On the glass: the fingertip on the eye's ray through the spot, and the pad touching the glass.)
        const v = a.clone().sub(r.o);
        err = v.clone().addScaledVector(r.u, -v.dot(r.u)).length();
        const pad = padOf(h);
        err = Math.max(err, WIN_Z - 0.006 - pad.z);
      }
      const clear = R.clearance() <= 0.006 && (win === 0 || R.glassPen() <= 0.003);
      const q = inPoly(LAYOUT.quarter, p[0], p[1]) && !inPoly(LAYOUT.rear, p[0], p[1]);
      if (q) nQ++;
      if (err <= tol && clear) q ? okQ++ : ok++;
      else miss.push([p[0], p[1], clear ? +(err * 100).toFixed(1) : -1]);
    }
    out[win ? 'up' : 'down'] = { points: pts.length, seenOnRay: win ? undefined : +(seen / pts.length).toFixed(3), frac: +((ok + okQ) / pts.length).toFixed(3), pane: +(ok / (pts.length - nQ)).toFixed(3), quarter: nQ ? +(okQ / nQ).toFixed(3) : null, miss };
  }
  out.ms = +(ms / Math.max(1, frames)).toFixed(3);
  D.release();
  D.env(null);
  return out;
}

/**
 * The arm moving from `from` to `to` (reference px) at `speed` px a frame (the arrows move about 9),
 * after holding at `from` for `hold` frames: every frame's elbow, as drawn.
 */
export function sweep(h: Hand3D, from: Pt, to: Pt, o: { speed?: number; window?: number; hold?: number; raw?: boolean; pose?: string } = {}) {
  const R = rigOf(h);
  const D = dbg();
  D.env({ window: o.window ?? 0 });
  D.raw(o.raw ?? false);
  D.force({ pose: (o.pose ?? 'flat') as HandPose, strength: 1 });
  let t = (R.lastIn?.t ?? 0) + 3000;
  const log: (number | string)[][] = [];
  const go = (p: Pt, n: number, tag: string) => {
    D.tip(p);
    for (let i = 0; i < n; i++) {
      step(h, (t += 1 / 60));
      const j = readJoints(h);
      log.push([tag, +j.elbow.toFixed(1), +j.bend.toFixed(1), +(j.eyeSide * 100).toFixed(1), +j.elbowRoll.toFixed(0), j.point.toArray().map((v) => +v.toFixed(2)).join(','), +j.ext.toFixed(0), +j.wristRoll.toFixed(0), +(h as unknown as { guardK: number }).guardK.toFixed(2), +((h as unknown as { phiS: number }).phiS * DEG).toFixed(0)]);
    }
  };
  go(from, o.hold ?? 90, 'hold');
  const sp = o.speed ?? 9;
  const n = Math.ceil(Math.hypot(to[0] - from[0], to[1] - from[1]) / sp);
  for (let i = 1; i <= n; i++) go([from[0] + ((to[0] - from[0]) * i) / n, from[1] + ((to[1] - from[1]) * i) / n], 1, 'move');
  go(to, 60, 'end');
  D.release();
  D.env(null);
  return { cols: ['phase', 'elbow', 'bend', 'eyeSide%', 'elbowRoll', 'point', 'ext', 'wristRoll'], log };
}

/** Pose the arm (window, pose, palm, target) and let it settle. */
export function settle(h: Hand3D, o: { pose?: string; tip?: Pt; window?: number; roll?: number; frames?: number; raw?: boolean }) {
  const R = rigOf(h);
  const D = dbg();
  D.env({ window: o.window ?? 0 });
  D.force({ pose: (o.pose ?? 'flat') as HandPose, strength: 1 });
  D.roll(o.roll ?? null);
  D.raw(o.raw ?? false);
  if (o.tip) D.tip(o.tip);
  let t = (R.lastIn?.t ?? 0) + 4000;
  for (let i = 0; i < (o.frames ?? 150); i++) step(h, (t += 1 / 60), { speed: 0 });
}

/** Render the arm's root (or anything) with `cam` into a PNG data URL, lit plainly, over a mid grey. */
export function picture(h: Hand3D, cam: THREE.Camera, W: number, H: number, o: { body?: boolean; lower?: boolean; extra?: THREE.Object3D } = {}) {
  const R = rigOf(h);
  const ren = R.rend;
  if (!ren) throw new Error('no renderer yet');
  cam.layers.set(HAND_LAYER);
  const U = R.mat.uniforms;
  const keep: Record<string, unknown> = {};
  const names = ['uWinZ', 'uAll', 'uFade', 'uEye', 'uSunDir', 'uSunCol', 'uAmb', 'uDim', 'uNight', 'uGlow', 'uTab'];
  for (const k of names) {
    const val = U[k].value as { clone?: () => unknown };
    keep[k] = val && typeof val.clone === 'function' ? val.clone() : val;
  }
  U.uWinZ.value = -100;
  U.uAll.value = 0;
  U.uFade.value = 1;
  U.uDim.value = 1;
  U.uNight.value = 0;
  U.uGlow.value = 0;
  U.uTab.value = 0;
  (U.uEye.value as THREE.Vector3).copy(cam.position);
  (U.uSunDir.value as THREE.Vector3).set(-0.5, 0.8, 0.3).applyQuaternion(cam.quaternion).normalize();
  (U.uSunCol.value as THREE.Color).setRGB(2.6, 2.45, 2.25);
  (U.uAmb.value as THREE.Color).setRGB(0.55, 0.6, 0.7);
  const bodyVis = R.body3d.root.visible, lowVis = R.lower.mesh.visible;
  R.body3d.root.visible = !!o.body;
  R.lower.mesh.visible = !!o.lower;
  if (o.extra) {
    o.extra.traverse((x) => x.layers.set(HAND_LAYER));
    R.root.add(o.extra);
  }
  // (Two layers, as in the game's pass: the arm goes in the first here, the body and the lower cabin in the second.)
  const rt = new THREE.WebGLRenderTarget(W, H, { type: THREE.FloatType, depthBuffer: true, count: 2 });
  const prevRT = ren.getRenderTarget();
  const prevClear = ren.getClearColor(new THREE.Color());
  const prevAlpha = ren.getClearAlpha();
  ren.setRenderTarget(rt);
  ren.setClearColor(0x000000, 0);
  ren.clear();
  R.root.updateMatrixWorld(true);
  const pos = R.root.position.clone();
  // (The camera was placed in car space: carried with the car's body into the world, as the arm is.)
  const camKeep = cam.matrix.clone();
  if (R.root.parent) {
    cam.updateMatrix();
    cam.matrix.premultiply(R.root.parent.matrixWorld);
    cam.matrix.decompose(cam.position, cam.quaternion, cam.scale);
    cam.updateMatrixWorld(true);
  }
  ren.render(R.root, cam);
  camKeep.decompose(cam.position, cam.quaternion, cam.scale);
  cam.updateMatrixWorld(true);
  const buf = new Float32Array(W * H * 4);
  ren.readRenderTargetPixels(rt, 0, 0, W, H, buf);
  const under = new Float32Array(W * H * 4);
  ren.readRenderTargetPixels(rt, 0, 0, W, H, under, undefined, 1);
  for (let i = 0; i < buf.length; i++) buf[i] += under[i];
  ren.setRenderTarget(prevRT);
  ren.setClearColor(prevClear, prevAlpha);
  rt.dispose();
  R.root.position.copy(pos);
  if (o.extra) R.root.remove(o.extra);
  for (const k of names) {
    const cur = U[k].value as { copy?: (v: unknown) => void };
    if (cur && typeof cur.copy === 'function') cur.copy(keep[k]);
    else U[k].value = keep[k];
  }
  R.body3d.root.visible = bodyVis;
  R.lower.mesh.visible = lowVis;
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const ctx = cv.getContext('2d')!;
  const img = ctx.createImageData(W, H);
  const g = (x: number) => 255 * (x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const s = ((H - 1 - y) * W + x) * 4, d = (y * W + x) * 4;
      const a = Math.min(1, buf[s + 3]);
      for (let k = 0; k < 3; k++) img.data[d + k] = Math.max(0, Math.min(255, g(Math.min(1, Math.max(0, buf[s + k]) + 0.18 * (1 - a)))));
      img.data[d + 3] = 255;
    }
  ctx.putImageData(img, 0, 0);
  return cv.toDataURL('image/png');
}

/**
 * A close-up picture of the hand (or the arm): `view` back (the back of the hand), side (from the
 * thumb), little (from the little finger), palm, front (from the fingertips), knuckles (from above
 * the knuckles, ahead), arm (the whole arm from above), armside (from inside the car), eye (from the
 * child's eye). Returns a PNG data URL.
 */
export function shot(h: Hand3D, o: { pose?: string; view?: string; w?: number; h?: number; tip?: Pt; window?: number; roll?: number; frames?: number; raw?: boolean } = {}) {
  const R = rigOf(h);
  settle(h, o);
  const W = o.w ?? 900, H = o.h ?? 700;
  const v = o.view ?? 'back';
  const wide = v === 'arm' || v === 'armside' || v === 'eye';
  const cam = new THREE.PerspectiveCamera(wide ? 50 : 26, W / H, 0.005, 10);
  const q = R.handQ;
  const c = new THREE.Vector3(0.055, 0, 0).applyQuaternion(q).add(R.W);
  const L = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).applyQuaternion(q);
  if (v === 'back') cam.position.copy(c).add(L(0, 0.32, 0)), cam.up.copy(L(1, 0, 0));
  else if (v === 'side') cam.position.copy(c).add(L(0, 0.03, -0.32)), cam.up.copy(L(0, 1, 0));
  else if (v === 'little') cam.position.copy(c).add(L(0, 0.03, 0.32)), cam.up.copy(L(0, 1, 0));
  else if (v === 'palm') cam.position.copy(c).add(L(0, -0.32, 0)), cam.up.copy(L(1, 0, 0));
  else if (v === 'front') cam.position.copy(c).add(L(0.32, 0.08, 0)), cam.up.copy(L(0, 1, 0));
  else if (v === 'knuckles') cam.position.copy(c).add(L(0.2, 0.22, -0.1)), cam.up.copy(L(0, 1, 0));
  else {
    const m = new THREE.Vector3().addVectors(R.S, R.W).multiplyScalar(0.5);
    c.copy(m);
    if (v === 'arm') cam.position.copy(m).add(new THREE.Vector3(0, 0.75, -0.25)), cam.up.set(1, 0, 0);
    else if (v === 'armside') cam.position.copy(m).add(new THREE.Vector3(0.1, 0.15, -0.8)), cam.up.set(0, 1, 0);
    else cam.position.copy(R.camC!.position), cam.up.set(0, 1, 0);
  }
  cam.lookAt(c);
  cam.updateMatrixWorld();
  const url = picture(h, cam, W, H, { body: wide });
  dbg().release();
  dbg().env(null);
  return url;
}

/**
 * The whole child as one figure, from outside the car: `side` (from the right, through the door) or
 * `top` (from above), orthographic, 1 px = 1 mm at the default size. The skin as drawn (arm, torso,
 * legs) and over it the skeleton as lines (hips, knees, ankles, the spine to the shoulders, the
 * shoulder, elbow, wrist and fingertip), the eye, the camera's frustum out to 0.6 m, the window's
 * plane, and a 10 cm bar. Returns a PNG data URL.
 */
export function figure(h: Hand3D, view: 'side' | 'top', o: { w?: number; h?: number; window?: number; tip?: Pt; pose?: string } = {}) {
  const R = rigOf(h) as Rig & { lean: THREE.Vector3; body: THREE.Vector3; body3d: { root: THREE.Object3D; update(o: unknown): void; mats: THREE.Matrix4[] } };
  if (o.tip || o.window !== undefined || o.pose) settle(h, { window: o.window, tip: o.tip, pose: o.pose });
  const cam0 = R.camC!;
  const rest = R.S.clone().sub(R.lean);
  R.body3d.update({ t: R.lastIn!.t, lean: R.lean, shoulder: rest, body: R.body, view: null });
  const W = o.w ?? 1100, H = o.h ?? 900;
  const g = new THREE.Group();
  const line = (pts: THREE.Vector3[], color: number) => g.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color, depthTest: false })));
  const dot = (p: THREE.Vector3, color: number, r = 0.008) => {
    const m = new THREE.Mesh(new THREE.SphereGeometry(r, 10, 8), new THREE.MeshBasicMaterial({ color, depthTest: false }));
    m.position.copy(p);
    g.add(m);
  };
  const P = (m: THREE.Matrix4) => new THREE.Vector3().setFromMatrixPosition(m);
  const M = R.body3d.mats;
  for (const leg of [0, 3]) {
    const hip = P(M[leg]), knee = P(M[leg + 1]), ankle = P(M[leg + 2]);
    line([hip, knee, ankle], 0x2050ff);
    [hip, knee, ankle].forEach((p) => dot(p, 0x2050ff));
  }
  const pel = P(M[6]);
  const top = rest.clone().add(R.lean).add(new THREE.Vector3(...CHILD.chestFromShoulder));
  const leftSh = top.clone().multiplyScalar(2).sub(R.S);
  line([pel, top], 0x2050ff);
  line([leftSh, R.S], 0x2050ff);
  line([R.S, R.E, R.W, anchorAt(h)], 0xff2020);
  [R.S, R.E, R.W].forEach((p) => dot(p, 0xff2020));
  dot(anchorAt(h), 0xffffff, 0.006);
  // The eye and its frustum (the rest camera, as the rig aims through it).
  cam0.updateMatrix();
  const eye = cam0.position.clone();
  dot(eye, 0x00c000, 0.012);
  const corner = (x: number, y: number) => new THREE.Vector3(x, y, 0.5).applyMatrix4(cam0.projectionMatrixInverse).applyMatrix4(cam0.matrix).sub(eye).normalize().multiplyScalar(0.6).add(eye);
  const cs = [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)];
  for (const c of cs) line([eye, c], 0x00c000);
  line([...cs, cs[0]], 0x00c000);
  // The window's plane, and a 10 cm bar.
  if (view === 'top') line([new THREE.Vector3(-1.2, 1.3, WIN_Z), new THREE.Vector3(0.2, 1.3, WIN_Z)], 0xffff00);
  else line([new THREE.Vector3(-1.2, 0.86, WIN_Z), new THREE.Vector3(0.2, 0.86, WIN_Z)], 0xffff00);
  const bar = view === 'top' ? [new THREE.Vector3(-1.05, 1.3, 0.25), new THREE.Vector3(-0.95, 1.3, 0.25)] : [new THREE.Vector3(-1.05, 0.45, 1), new THREE.Vector3(-0.95, 0.45, 1)];
  line(bar, 0xffffff);
  const cx = -0.5, cy = 0.9;
  const hw = W / 2000, hh = H / 2000;
  const cam = new THREE.OrthographicCamera(-hw, hw, hh, -hh, 0.01, 10);
  if (view === 'side') cam.position.set(cx, cy, 3), cam.up.set(0, 1, 0), cam.lookAt(cx, cy, 0);
  else cam.position.set(cx, 4, 0.55), cam.up.set(0, 0, -1), cam.lookAt(cx, 0, 0.55);
  cam.updateMatrixWorld();
  const url = picture(h, cam, W, H, { body: true, extra: g });
  g.traverse((x) => {
    const m = x as THREE.Mesh;
    if (m.geometry) m.geometry.dispose();
  });
  dbg().release();
  dbg().env(null);
  return url;
}

/**
 * Where a line drawn on the fogged glass lands against the finger drawing it, at `spots` (reference
 * px): the window up, the finger pointing, settled, the head leaning with the body as head.ts has it
 * (follow 0.92, 0.9, 0.9 of hand3d's `body`). Both as seen in the moved view, in reference px: the
 * index finger's pad where it is nearest the glass, and the mark (the fog's picture is the rest eye's;
 * the warp shows its spot m where the rest eye's ray through m meets the glass). `old`: the mark as
 * placed before (the moved eye's ray through the pose's anchor onto the glass).
 */
export function penCheck(h: Hand3D, spots: Pt[]) {
  const R = rigOf(h) as Rig & { penAt: Pt; body: THREE.Vector3; padContact(o: THREE.Vector3): THREE.Vector3 };
  const D = dbg();
  const cam = R.camC!;
  const view = cam.clone();
  D.env({ window: 1 });
  D.force({ pose: 'point', strength: 1 });
  D.raw(false);
  let t = (R.lastIn?.t ?? 0) + 6000;
  const toRef = (p: THREE.Vector3, c: THREE.PerspectiveCamera): Pt => {
    c.updateMatrixWorld();
    const v = p.clone().applyMatrix4(c.matrixWorldInverse).applyMatrix4(c.projectionMatrix);
    return [((v.x + 1) / 2) * REF_W, ((1 - v.y) / 2) * REF_H];
  };
  const onGlass = (m: Pt) => {
    const r = rayThrough(cam, m);
    return r.o.clone().addScaledVector(r.u, (WIN_Z - r.o.z) / r.u.z);
  };
  const out: Record<string, unknown>[] = [];
  for (const p of spots) {
    D.tip(p);
    for (let i = 0; i < 240; i++) {
      view.position.copy(cam.position).add(R.body.clone().multiply(new THREE.Vector3(0.92, 0.9, 0.9)));
      view.updateMatrix();
      step(h, (t += 1 / 60), { speed: 0, view });
    }
    const pad = padOf(h);
    const seen = toRef(pad, view);
    const mark = toRef(onGlass(R.penAt), view);
    // The old way: from the moved eye through the anchor onto the glass, then the rest eye's picture of that.
    const a = anchorAt(h);
    const e = view.position;
    const g = a.clone().sub(e).multiplyScalar((WIN_Z - e.z) / (a.z - e.z)).add(e);
    const oldMark = toRef(g, view);
    const px = (u: Pt, v: Pt) => +Math.hypot(u[0] - v[0], u[1] - v[1]).toFixed(1);
    out.push({ spot: p, err: px(seen, mark), oldErr: px(seen, oldMark), gapMm: +((WIN_Z - pad.z) * 1000).toFixed(1), eye: R.body.toArray().map((v) => +v.toFixed(3)) });
  }
  D.release();
  D.env(null);
  return out;
}

/**
 * The arm settled at one spot (as `settle`), read back in the car's axes (x forward, y up, z out
 * through the door): shoulder, elbow, wrist, where the point of the elbow faces (off the
 * shoulder-to-wrist line), and the bend (degrees).
 */
export function elbowAt(h: Hand3D, o: { pose?: string; tip?: Pt; window?: number; roll?: number; frames?: number; raw?: boolean }) {
  const R = rigOf(h);
  settle(h, o);
  const j = readJoints(h);
  const r3 = (v: THREE.Vector3) => v.toArray().map((x) => +x.toFixed(3));
  const out = { S: r3(R.S), E: r3(R.E), W: r3(R.W), point: r3(j.point), bend: +j.bend.toFixed(1), pen: Math.round(R.clearance() * 1000), inboard: Math.round(inboard(R)), tipAt: h.tipAt.map(Math.round) };
  dbg().release();
  dbg().env(null);
  return out;
}

/**
 * The thumb and the fingers as drawn, measured in the hand's own frame (mm and unit vectors): the gap between the
 * thumb's skin and each finger's (negative: how far they go into each other; the thumb's last two bones, the only ones
 * that come to a finger), the pads of the thumb and the index finger, and which way the nail faces.
 */
export function grasp(h: Hand3D) {
  const bones = (h as unknown as { bones: THREE.Bone[] }).bones;
  const inv = bones[B_HAND].matrix.clone().invert();
  const at = (b: number, len: number, r: number[], j: number, end: number) => {
    const m = inv.clone().multiply(bones[b].matrix);
    const a = new THREE.Vector3().setFromMatrixPosition(m);
    const x = new THREE.Vector3().setFromMatrixColumn(m, 0);
    const y = new THREE.Vector3().setFromMatrixColumn(m, 1);
    return { a, b: a.clone().addScaledVector(x, len - end), y, r0: r[j], r1: r[j + 1] };
  };
  const finger = (k: number) => [0, 1, 2].map((j) => at(B_FINGER + k * 3 + j, FINGERS[k].len[j], FINGERS[k].r, j, j === 2 ? FINGERS[k].r[3] * 0.85 : 0));
  const thumb = [0, 1, 2].map((j) => at(B_THUMB + j, THUMB.len[j], THUMB.r, j, j === 2 ? THUMB.r[3] * 0.85 : 0));
  type C = (typeof thumb)[0];
  const gap = (p: C, q: C) => {
    let g = 1;
    for (let i = 0; i <= 12; i++)
      for (let k = 0; k <= 12; k++) {
        const u = p.a.clone().lerp(p.b, i / 12), v = q.a.clone().lerp(q.b, k / 12);
        g = Math.min(g, u.distanceTo(v) - (p.r0 + ((p.r1 - p.r0) * i) / 12) - (q.r0 + ((q.r1 - q.r0) * k) / 12));
      }
    return g;
  };
  const mm = (v: number) => +(v * 1000).toFixed(1);
  const pad = (c: C) => c.b.clone().addScaledVector(c.y, -c.r1);
  const f = [0, 1, 2, 3].map(finger);
  const vec = (v: THREE.Vector3, k = 1) => v.toArray().map((n) => +(n * k).toFixed(k === 1 ? 2 : 1));
  return {
    gaps: f.map((c) => mm(Math.min(...c.flatMap((q) => [gap(thumb[1], q), gap(thumb[2], q)])))),
    pads: mm(pad(thumb[2]).distanceTo(pad(f[0][2]))),
    facing: +thumb[2].y.dot(f[0][2].y).toFixed(2),
    /** The skin of the thumb's tip to the index finger's, and how squarely each pad faces the other (1: right at it). */
    touch: mm(thumb[2].b.distanceTo(f[0][2].b) - thumb[2].r1 - f[0][2].r1),
    square: [thumb[2], f[0][2]].map((c, i) => +(c.y.dot((i ? f[0][2] : thumb[2]).b.clone().sub((i ? thumb[2] : f[0][2]).b).normalize())).toFixed(2)),
    nail: vec(thumb[2].y),
    tip: vec(thumb[2].b, 1000),
    index: vec(f[0][2].b, 1000),
    middle: { mid: vec(f[1][1].a.clone().lerp(f[1][1].b, 0.5), 1000), back: vec(f[1][1].y) },
    angles: h.joints().thumb,
    /** Wrist to the middle fingertip, and the middle finger from its knuckle, held straight (mm). */
    length: mm(FINGERS[1].mcp[0] + FINGERS[1].len[0] + FINGERS[1].len[1] + FINGERS[1].len[2]),
    finger: mm(FINGERS[1].len[0] + FINGERS[1].len[1] + FINGERS[1].len[2]),
  };
}

/**
 * The other arm (hand3d-lap.ts) as drawn, against everything it might go into: how deep (m, 0 none) its skin is in the
 * child's own body, the seat, the door and the arm at the window, and where the deepest point is. Every `every`th vertex.
 * (The top of the arm comes out of the shoulder: its first `from` metres aren't asked about the torso.)
 */
export function lapDepth(h: Hand3D, every = 3, from = 0.1) {
  const L = h.left as unknown as { mesh: THREE.SkinnedMesh; root: THREE.Object3D; body: { gaps(P: Float64Array, n: number, out: Float64Array): void }; gapsAll(n: number): void; balls: Float64Array; clear: Float64Array; bones: THREE.Bone[] };
  const g = L.mesh.geometry;
  const pos = g.getAttribute('position');
  const n = Math.floor(pos.count / every);
  const keep = [L.balls, L.clear];
  L.balls = new Float64Array(n * 5);
  L.clear = new Float64Array(n);
  const v = new THREE.Vector3();
  const x0 = -UPPER - FORE + from;
  L.root.updateMatrixWorld(true);
  L.mesh.skeleton.update();
  for (let i = 0; i < n; i++) {
    L.mesh.getVertexPosition(i * every, v);
    v.toArray(L.balls as unknown as number[], i * 5);
    L.balls[i * 5 + 2] *= -1;
    L.balls[i * 5 + 3] = 0;
    L.balls[i * 5 + 4] = pos.getX(i * every) < x0 ? 0 : 1;
  }
  L.gapsAll(n);
  let worst = 0;
  let at = -1;
  for (let i = 0; i < n; i++) if (L.clear[i] < worst) (worst = L.clear[i]), (at = i);
  const res = { depth: +(-worst).toFixed(4), bind: at < 0 ? null : [pos.getX(at * every), pos.getY(at * every), pos.getZ(at * every)].map((q) => +q.toFixed(3)), car: at < 0 ? null : Array.from(L.balls.slice(at * 5, at * 5 + 3)).map((q) => +q.toFixed(3)) };
  [L.balls, L.clear] = keep;
  return res;
}
