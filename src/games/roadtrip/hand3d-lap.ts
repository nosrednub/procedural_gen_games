// The child's other arm: the one that isn't out of the window. The same rig as that one (arm-rig.ts) on the other side,
// with another job: it lies in the lap. The hand is on a thigh, over a knee, on the seat's edge; it moves from one to
// another now and then, by the mood, and has small habits there (a scratch, a drum of the fingers); it takes hold of the
// seat when the car brakes or swings, and comes up to the door when the child leans on it.
//
// The hand is laid on what is really there: the leg as it is posed this frame (body3d.ts legSpot), the seat, the door. A
// place gives a spot, the way out of the surface and the way the fingers lie; the wrist follows from those, and the
// elbow goes where its circle leaves it clear of the body, the legs, the seat, the door and the other arm (body3d.ts
// gaps). The fingers close joint by joint until each touches. Going from place to place, what is left of the old pose
// fades out along a smooth curve while the new place goes on moving with the body, the hand lifted between them: so it
// always leaves from somewhere, arrives exactly, and moves with the leg it lies on.
//
// It has its own dice (the other arm's motion must not depend on this one), but the one mood (head.ts BODY_NOW), and it
// starts nothing while the other hand is up to something.
import * as THREE from 'three';
import { ArmRig, clamp, DEG, FLEX_MIN, smooth, span, V, WG_DEV, WG_EXT, WG_FLEX } from './arm-rig';
import { basisInto, type Body3D } from './body3d';
import { ARMREST, WINDOW_Z } from './cabin-geom';
import { CHILD } from './child-body';
import { FORE, UPPER, FINGERS } from './hand3d-mesh';
import { skinMaterial } from './hand3d-mat';
import { FLEX, N, TH, TUCK } from './hand-motion';
import { BODY_NOW } from './head';

/** Where the hand lies: on its own thigh, over the knee, across on the other thigh, hanging on to the seat's edge, propped on the seat by the hip, palm up in the lap (asleep), on the door's armrest, pointing at something. */
export type LapPlace = 'thigh' | 'knee' | 'across' | 'edge' | 'prop' | 'slack' | 'door' | 'point';
type Why = 'tug' | 'lean' | 'glass' | 'great' | null;
/** The places it chooses between by itself. */
const PLACES: readonly LapPlace[] = ['thigh', 'knee', 'across', 'edge', 'prop', 'slack'];
/** What it does there. */
export type LapHabit = 'scratch' | 'drum' | 'rub' | 'tap';

export interface LapInput {
  t: number;
  /** The car's speed (m/s), and how hard it swings sideways (m/s²). */
  speed: number;
  swing: number;
  /** Something great came by just now. */
  event: boolean;
  /** The music's beat, counted (a whole number on each), or below 0 with none playing. */
  beat: number;
  /** The other hand is busy: a fidget of its own, coming down to the door or going up again. */
  other: boolean;
  /** 0..1 the child leaning on the door, drawing on the glass. */
  glass: number;
  /** How far the other arm has the torso leaning (m). */
  lean: number;
  /** The other arm (car space): shoulder, elbow, wrist, fingertips. */
  arm: Float64Array;
  view: THREE.PerspectiveCamera | null;
}

/** The seat (cabin-lower.ts): its cushion's front, its top, how round its edge is. */
const SEAT_X = -0.43;
const SEAT_Y = 0.615;
const SEAT_R = 0.07;
/** The door's inner face and its armrest (cabin-geom.ts). */
const DOOR_Z = WINDOW_Z - 0.012;
const REST_Z = WINDOW_Z - ARMREST.out;
/** Along the hand from the wrist to the middle of the palm, and how far under the hand's middle the palm's skin is, or beside it its edge (m). */
const PALM_X = 0.045;
const PALM_Y = 0.0185;
const EDGE_Y = 0.036;
/** The arm's thickness (radius, m) where it is asked how clear it is: share along the bone, radius. The first few are the upper arm's. */
const ALONG = [0.42, 0.7, 1, 0.3, 0.6, 0.9];
const THICK = [0.041, 0.039, 0.031, 0.03, 0.028, 0.024];
const UPPER_N = 3;
/** Elbow swivels tried each frame (radians from the pole). */
const TRIES = 17;
const SWEEP = 1.9;
/** The most and the least the shoulder and the wrist are apart (m). */
const FAR = span(FLEX_MIN);
const NEAR = span(128 * DEG);

const K1 = CHILD.thigh;

export class LapArm extends ArmRig {
  place: LapPlace = 'thigh';
  habit: LapHabit | null = null;
  /** Hold a place or a habit (testing); null hands it back. */
  force: LapPlace | null = null;
  /** Whether any of it is in the picture this frame. */
  seen = false;
  private was = -1;
  private seed: number;
  private ch = new Float32Array(N);
  // ---- What it is up to ----
  /** Why it is where it is, when that isn't its own idea: hanging on as the car tugs, the body leaning far out, leaning on the door, something great. */
  private why: Why = null;
  private speed = 0;
  private slow = 0;
  private hold = 0;
  private since = 0;
  private still = 0;
  private dwell = 6;
  private greatIn = 8;
  private next = 5;
  /** Seconds it has been badly placed (the elbow with nowhere clear to go, or the arm too short). */
  private strain = 0;
  private left0: LapPlace | null = null;
  private odds = new Float64Array(6);
  private habitT = 0;
  private habitLen = 0;
  private habitA = 0;
  /** 0..1 how much of the habit shows (in and out). */
  private habitK = 0;
  /** This visit's own: along the leg (m), round it, the fingers' turn (radians). */
  private du = 0;
  private da = 0;
  private dy = 0;
  /** This frame's input. */
  private o!: LapInput;
  // ---- The place asked for, this frame (car space): the spot, out of the surface, along the fingers ----
  private spot = new Float64Array(9);
  private wantW = V();
  private wantQ = new THREE.Quaternion();
  /** How much the fingers close on what is under them (0..1). */
  private wrap = 1;
  // ---- Going from one place to another: what is left of the old pose, and how fast it was changing ----
  private moveT = -1;
  private moveLen = 1;
  private lift = 0;
  private r0 = new Float64Array(6);
  private v0 = new Float64Array(6);
  private lastW = V();
  private lastQ = new THREE.Quaternion();
  private velW = V();
  private velQ = V();
  private swivel = 0;
  private started = false;
  // ---- The fingers: each one's knuckle and middle joint, as they close ----
  private curl = new Float64Array(8);
  // Scratch.
  private balls = new Float64Array(5 * 24);
  private clear = new Float64Array(24);
  private vX = V();
  private vY = V();
  private vZ = V();
  private vA = V();
  private vN = V();
  private qa = new THREE.Quaternion();
  private mm = new THREE.Matrix4();

  constructor(geometry: THREE.BufferGeometry, shared: Record<string, THREE.IUniform>, private body: Body3D, seed: number) {
    // (The other arm's light, colours and window, by reference: only what is this arm's own is its own.)
    const mat = skinMaterial();
    for (const k in shared) if (k !== 'uTwist' && k !== 'uFlap' && k !== 'uSide' && k !== 'uLap' && k !== 'uTun') mat.uniforms[k] = shared[k];
    mat.uniforms.uTun = body.mat.uniforms.uTun;
    mat.uniforms.uLap.value = 1;
    super(geometry, mat, -1);
    this.seed = ((Math.abs(seed) * 48271 + 11) % 2147483646) + 1;
    this.poleV.set(-0.45, -0.62, 0.64).normalize();
    this.mesh.visible = false;
  }

  private dice(): number {
    this.seed = (this.seed * 16807) % 2147483647;
    return this.seed / 2147483647;
  }

  update(o: LapInput): void {
    this.o = o;
    const dt = this.was < 0 ? 1 / 60 : clamp(o.t - this.was, 0, 0.1);
    this.was = o.t;
    this.body.leftShoulder(this.S);
    this.S.z = -this.S.z;
    this.mind(dt);
    this.aim();
    this.carry(dt);
    this.elbow(dt);
    this.fingers(dt);
    this.pose(this.ch, dt);
    this.look();
  }

  // ---- What it does ----
  private mind(dt: number): void {
    const o = this.o;
    const M = BODY_NOW;
    // How hard the car slows (m/s², over a few tenths of a second) or swings: a real tug takes hold of the seat, and
    // lets go a moment after it is over.
    if (dt > 1e-5) this.slow += (clamp((this.speed - o.speed) / dt, -9, 9) - this.slow) * Math.min(1, dt * 7);
    this.speed = o.speed;
    const tug = this.slow > 1.7 || Math.abs(o.swing) > 1.15;
    this.hold = tug ? 1.3 : Math.max(0, this.hold - dt);
    this.since += dt;
    this.dwell -= dt;
    this.greatIn -= dt;
    if (this.moveT < 0) this.still += dt;
    else this.still = 0;
    const why: Why = this.hold > 0 ? 'tug' : o.lean > 0.135 ? 'lean' : o.glass > 0.7 ? 'glass' : null;
    if (this.force) {
      if (this.force !== this.place) this.go(this.force);
    } else if (this.why === 'great') {
      // (Pointing: a second or two, then the hand goes back where it lay.)
      if (this.dwell <= 0) this.settle();
    } else if (why !== this.why && (why === 'tug' || this.moveT < 0)) {
      this.why = why;
      if (why === 'tug') this.go('edge', 0.7), (this.dwell = 9);
      else if (why === 'lean') this.go(this.dice() < 0.5 ? 'prop' : 'edge'), (this.dwell = 60);
      else if (why === 'glass') this.go('door'), (this.dwell = 60);
      else this.dwell = Math.min(this.dwell, 0.4 + this.dice() * 1.6);
    } else if (o.event && this.greatIn <= 0 && !why && !o.other && M.sleepy < 0.3) {
      // Something great: now and then the hand comes up and points. (Not every time: it would be a tic.)
      this.greatIn = 25 + this.dice() * 40;
      if (this.dice() < 0.7) {
        this.why = 'great';
        this.go('point', 0.85);
        this.dwell = 2 + this.dice() * 0.8;
      }
    } else if (this.moveT < 0 && this.strain > 0.35) {
      // (It can't lie here as the body is now, too far off or something in the way: somewhere nearer.)
      this.settle();
    } else if (this.dwell <= 0 && this.moveT < 0 && !why && !this.habit) {
      if (o.other) this.dwell = 0.6;
      else this.settle();
    }
    this.fidget(dt, !!why || this.why === 'great');
  }

  /** Lie down somewhere else, by the mood, for a while. */
  private settle(): void {
    const M = BODY_NOW;
    const ex = M.excite;
    const bo = M.bored * (1 - ex);
    const sl = M.sleepy * (1 - ex);
    const w = this.odds;
    w[0] = 5 + 2 * bo - 3 * sl; // thigh
    w[1] = 2.6 + 2.2 * bo + 3 * ex - 2.2 * sl; // knee
    w[2] = 2.4 + 1.5 * bo + 1.2 * sl; // across
    w[3] = 0.6 + 1.4 * bo + 2 * ex - 0.5 * sl; // edge
    w[4] = 0.8 + 1.4 * bo - 0.7 * sl; // prop
    w[5] = 0.15 + 9 * sl; // slack
    let sum = 0;
    for (let i = 0; i < 6; i++) {
      // (Not the same place again, nor one it has just had to leave.)
      if (PLACES[i] === this.place || PLACES[i] === this.left0) w[i] = 0;
      sum += w[i];
    }
    let x = this.dice() * sum;
    let k = 0;
    while (k < 5 && (x -= w[k]) > 0) k++;
    this.left0 = this.strain > 0.35 ? this.place : null;
    this.why = null;
    this.go(PLACES[k], 1 + 0.5 * sl - 0.2 * ex);
    this.dwell = (9 + this.dice() * 16) * (1 - 0.35 * bo - 0.5 * ex + 1.6 * sl);
  }

  // ---- Small habits, where it lies ----
  private fidget(dt: number, busy: boolean): void {
    const o = this.o;
    if (this.habit) {
      this.habitT += dt;
      // (Something calls the hand away: the habit fades out quickly.)
      if (busy || this.moveT >= 0 || (this.force && this.habitT < 0)) this.habitLen = Math.min(this.habitLen, this.habitT + 0.25);
      const left = this.habitLen - this.habitT;
      this.habitK = smooth(0, 0.35, this.habitT) * smooth(0, 0.35, left);
      if (left <= 0) (this.habit = null), (this.habitK = 0), (this.next = (4 + this.dice() * 11) * (1 - 0.45 * BODY_NOW.bored - 0.3 * BODY_NOW.excite + 3 * BODY_NOW.sleepy));
      return;
    }
    if (busy || this.still < 0.8 || o.other || this.force) return;
    this.next -= dt;
    if (this.next > 0) return;
    const p = this.place;
    const x = this.dice();
    const skin = p === 'thigh' || p === 'knee' || p === 'across';
    // (To music, the fingers drum or tap; bored, they do without.)
    const beat = o.beat >= 0 ? 0.25 : 0;
    if (skin && x < 0.4 - beat) this.start('scratch');
    else if (skin && x < 0.55 - beat) this.start('rub');
    else if (p !== 'slack' && p !== 'door') this.start(x < 0.82 ? 'drum' : 'tap');
    else this.next = 6;
  }
  /** Begin a habit now. */
  start(h: LapHabit): void {
    this.habit = h;
    this.habitT = 0;
    this.habitK = 0;
    this.habitA = this.dice();
    this.habitLen = (h === 'scratch' ? 1.5 : h === 'rub' ? 2.4 : 2.6) + this.dice() * (h === 'scratch' ? 1.2 : 2.6);
  }

  /** Off to another place: what is left of this pose is carried along and fades (carry). */
  private go(to: LapPlace, quick = 1): void {
    this.place = to;
    this.strain = 0;
    // (Never quite the same spot twice.)
    this.du = (this.dice() - 0.5) * 0.05;
    this.da = (this.dice() - 0.5) * 0.24;
    this.dy = (this.dice() - 0.5) * 0.3;
    this.moveT = -2;
    this.moveLen = quick;
  }

  // ---- Where the hand should be: wantW, wantQ (the arm's own space) ----
  private aim(): void {
    const s = this.spot;
    const B = this.body;
    const { du, da, dy } = this;
    let yaw = dy;
    /** The hand turned over from palm down (0) to its little finger's edge (a quarter turn) and on (radians), and dipped at the fingers. */
    let roll = 0;
    let dip = 0;
    let off = 0;
    this.wrap = 1;
    switch (this.place) {
      case 'knee':
        B.legSpot(1, K1 - 0.055 + du * 0.4, -0.1 + da, s);
        yaw += 0.12;
        break;
      case 'across':
        B.legSpot(0, 0.265 + du * 0.6, -0.5 + da * 0.6, s);
        yaw += 0.75;
        this.wrap = 0.8;
        break;
      case 'edge':
        this.put(s, SEAT_X - SEAT_R + SEAT_R * 0.42, SEAT_Y - SEAT_R * (1 - 0.907), 0.262, 0.42, 0.907, 0, 1, 0, 0.05);
        yaw *= 0.3;
        break;
      case 'prop':
        this.put(s, -0.6 + du, SEAT_Y, 0.25, 0, 1, 0, 1, 0, -0.25);
        yaw *= 0.5;
        this.wrap = 0.5;
        break;
      case 'slack':
        // (Asleep: the hand has rolled over onto its little finger's edge, half open.)
        B.legSpot(1, 0.2 + du * 0.5, 0.1 + da * 0.5, s);
        yaw += 0.45;
        roll = 1.25;
        this.wrap = 0;
        break;
      case 'door':
        this.put(s, -0.46, ARMREST.top, REST_Z + 0.035, 0, 1, 0, 0.8, 0, 0.6);
        yaw = 0;
        break;
      case 'point': {
        const S = this.S;
        this.put(s, S.x + 0.33, S.y + 0.02, -S.z + 0.1, -0.28, 0.92, -0.2, 0.9, 0.3, 0.3);
        yaw = 0;
        this.wrap = 0;
        break;
      }
      default:
        B.legSpot(1, 0.215 + du, -0.12 + da, s);
        yaw += 0.3;
    }
    const hk = this.habitK;
    let slide = 0;
    if (this.habit === 'scratch') {
      // The heel of the hand comes up, the fingertips stay down and go to and fro.
      off += 0.02 * hk;
      dip = 0.3 * hk;
      slide = 0.009 * hk * Math.sin(this.habitT * (24 + 6 * this.habitA));
    } else if (this.habit === 'rub') {
      off += 0.002 * hk;
      slide = 0.022 * hk * Math.sin(this.habitT * 4.4);
    }
    // (Into the arm's own space: the car's in a mirror.)
    const n = this.vY.set(s[3], s[4], -s[5]);
    const x = this.vX.set(s[6], s[7], -s[8]);
    x.addScaledVector(n, -x.dot(n)).normalize();
    // The fingers' way: the place's, turned toward the forearm's own as far as the wrist doesn't bend aside (on the skin, about the way out of it).
    x.applyAxisAngle(n, yaw);
    // (The forearm as it would lie with the elbow hanging easily, a little out from the side: from the one it has, the two chase each other.)
    {
      const a = this.vA.set(s[0] - this.S.x + 0.02, s[1] - this.S.y + 0.17, -s[2] - this.S.z - 0.09);
      a.addScaledVector(n, -a.dot(n));
      if (a.lengthSq() > 1e-5) {
        const z = this.vZ.crossVectors(n, x);
        const aside = Math.atan2(-a.dot(z), a.dot(x));
        const most = 14 * DEG;
        x.applyAxisAngle(n, clamp(aside - clamp(aside, -most, most), -1, 1));
      }
    }
    // How far the hand's middle is off the surface: the palm's depth, or half the hand's breadth on its edge.
    off += PALM_Y * Math.cos(roll) + EDGE_Y * Math.sin(roll);
    const W = this.wantW.set(s[0], s[1], -s[2]).addScaledVector(n, off).addScaledVector(x, slide);
    if (dip) {
      // (Dipped about the knuckles, so the fingers stay where they were.)
      const c = Math.cos(dip);
      const d = Math.sin(dip);
      const X = x.x, Y = x.y, Z = x.z;
      x.multiplyScalar(c).addScaledVector(n, -d);
      n.multiplyScalar(c);
      n.x += X * d; n.y += Y * d; n.z += Z * d;
    }
    W.addScaledVector(x, -PALM_X);
    if (roll) n.applyAxisAngle(x, roll);
    this.wantQ.setFromRotationMatrix(basisInto(this.mm, x, n, this.vZ.crossVectors(x, n)));
  }
  private put(s: Float64Array, px: number, py: number, pz: number, nx: number, ny: number, nz: number, dx: number, dy: number, dz: number): void {
    const l = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz);
    s[0] = px; s[1] = py; s[2] = pz;
    s[3] = nx * l; s[4] = ny * l; s[5] = nz * l;
    s[6] = dx; s[7] = dy; s[8] = dz;
  }

  /** The hand as it is this frame: the place's, and what is left of the last one's. */
  private carry(dt: number): void {
    const W = this.W;
    const Q = this.handQ;
    if (!this.started) {
      W.copy(this.wantW);
      Q.copy(this.wantQ);
      this.moveT = -1;
      this.lastW.copy(W);
      this.lastQ.copy(Q);
    } else if (this.moveT === -2) {
      // Setting off: how the hand is now against the new place, and how it is moving.
      const r = this.r0;
      const d = this.vA.subVectors(this.lastW, this.wantW);
      r[0] = d.x; r[1] = d.y; r[2] = d.z;
      this.turnOf(this.qa.copy(this.wantQ).invert().premultiply(this.lastQ), d);
      r[3] = d.x; r[4] = d.y; r[5] = d.z;
      const v = this.v0;
      v[0] = this.velW.x; v[1] = this.velW.y; v[2] = this.velW.z;
      v[3] = this.velQ.x; v[4] = this.velQ.y; v[5] = this.velQ.z;
      const far = Math.sqrt(r[0] * r[0] + r[1] * r[1] + r[2] * r[2]);
      const turn = Math.sqrt(r[3] * r[3] + r[4] * r[4] + r[5] * r[5]);
      this.moveLen *= clamp(0.42 + far * 1.7 + turn * 0.12, 0.45, 1.25);
      this.lift = Math.min(0.065, 0.02 + far * 0.2);
      this.moveT = 0;
    }
    W.copy(this.wantW);
    Q.copy(this.wantQ);
    if (this.moveT >= 0) {
      this.moveT += dt;
      const T = this.moveLen;
      const t = this.moveT;
      if (t >= T) this.moveT = -1;
      else {
        const u = t / T;
        const w = this.vA;
        w.x = this.left(0, t, T); w.y = this.left(1, t, T); w.z = this.left(2, t, T);
        W.add(w);
        // (Up off the one and down onto the other.)
        const hump = 16 * u * u * (1 - u) * (1 - u) * this.lift;
        W.y += hump;
        w.x = this.left(3, t, T); w.y = this.left(4, t, T); w.z = this.left(5, t, T);
        const a = w.length();
        if (a > 1e-6) Q.premultiply(this.qa.setFromAxisAngle(w.multiplyScalar(1 / a), a));
      }
    }
    // (Never further than the arm is long, nor folded tighter than it folds.)
    const d = this.vA.subVectors(W, this.S);
    const l = d.length();
    this.short = l > FAR ? l - FAR : 0;
    if (l > FAR || l < NEAR) W.copy(this.S).addScaledVector(d, clamp(l, NEAR, FAR) / (l || 1));
    if (this.started && dt > 1e-5) {
      this.velW.subVectors(W, this.lastW).multiplyScalar(1 / dt);
      this.turnOf(this.qa.copy(this.lastQ).invert().premultiply(Q), this.velQ).multiplyScalar(1 / dt);
    }
    this.lastW.copy(W);
    this.lastQ.copy(Q);
  }
  /** What is left of residual i at time t of T: from where and how fast it was, to nothing, at rest. */
  private left(i: number, t: number, T: number): number {
    const x = this.r0[i];
    const v = this.v0[i] * T;
    const u = t / T;
    const u3 = u * u * u;
    return x + v * u - (10 * x + 6 * v) * u3 + (15 * x + 8 * v) * u3 * u - (6 * x + 3 * v) * u3 * u * u;
  }
  /** A turn as an axis times its angle. */
  private turnOf(q: THREE.Quaternion, out: THREE.Vector3): THREE.Vector3 {
    const s = q.w < 0 ? -1 : 1;
    const l = Math.sqrt(q.x * q.x + q.y * q.y + q.z * q.z);
    const a = 2 * Math.atan2(l, s * q.w);
    return out.set(q.x, q.y, q.z).multiplyScalar(l > 1e-9 ? (s * a) / l : 0);
  }

  // ---- The elbow: where on its circle it is clear of everything, the forearm's twist and the wrist within what they do ----
  private elbow(dt: number): void {
    const S = this.S;
    const W = this.W;
    const n = this.vN.subVectors(W, S);
    const d = n.length();
    n.multiplyScalar(1 / d);
    const ca = clamp((UPPER * UPPER + d * d - FORE * FORE) / (2 * UPPER * d), -1, 1);
    this.frame(S, n, ca, Math.sqrt(1 - ca * ca));
    let best = 0;
    let cost = 1e9;
    const c = this.costs;
    for (let i = 0; i < TRIES; i++) {
      const phi = ((i / (TRIES - 1)) * 2 - 1) * SWEEP;
      this.trial(i, phi);
      if (c[i] < cost) (cost = c[i]), (best = i);
    }
    // (Between the tries: the bottom of the curve through the best and its neighbours.)
    let at = best;
    if (best > 0 && best < TRIES - 1) {
      const a = c[best - 1];
      const b = c[best + 1];
      const k = a + b - 2 * cost;
      if (k > 1e-9) at += clamp((a - b) / (2 * k), -0.5, 0.5);
    }
    // (Nowhere clear, or stretched right out: after a moment it goes elsewhere, mind.)
    if (this.moveT < 0) this.strain = cost > 1.5 || this.short > 0.012 ? this.strain + dt : Math.max(0, this.strain - dt);
    this.price = cost;
    const to = ((at / (TRIES - 1)) * 2 - 1) * SWEEP;
    this.swivel = this.started ? this.swivel + (to - this.swivel) * (1 - Math.exp(-dt * 14)) : to;
    this.elbowAt(this.swivel, this.E);
    this.started = true;
  }
  /** What this frame's elbow costs, and how far the wrist is short of where it should be (m). */
  price = 0;
  short = 0;
  private costs = new Float64Array(TRIES);
  /** What it costs to have the elbow at swivel phi (into costs[i]). */
  private trial(i: number, phi: number): void {
    const S = this.S;
    const W = this.W;
    const E = this.elbowAt(phi, this.vX);
    const P = this.balls;
    const m = ALONG.length;
    for (let k = 0; k < m; k++) {
      const up = k < UPPER_N;
      const A = up ? S : E;
      const B = up ? E : W;
      const f = ALONG[k];
      const b = k * 5;
      P[b] = A.x + (B.x - A.x) * f;
      P[b + 1] = A.y + (B.y - A.y) * f;
      P[b + 2] = -(A.z + (B.z - A.z) * f);
      P[b + 3] = THICK[k];
      P[b + 4] = k === 0 ? 0 : 1;
    }
    this.gapsAll(m);
    let c = 0;
    for (let k = 0; k < m; k++) {
      const g = 0.008 - this.clear[k];
      if (g > 0) c += (g * g) / 1e-4;
    }
    // The hand against this forearm, as arm-rig.ts wristGuard reads it.
    const a = this.vA.subVectors(W, E).normalize();
    const Ye = this.vY.subVectors(E, S);
    Ye.addScaledVector(a, -Ye.dot(a)).normalize().negate();
    const hz = this.wgZ.set(0, 0, 1).applyQuaternion(this.handQ);
    const hx = this.wgX.set(1, 0, 0).applyQuaternion(this.handQ);
    const Y = this.wgY.crossVectors(hz, a).normalize();
    const wt = this.wgT.crossVectors(Ye, Y);
    let tw = Math.atan2(wt.dot(a), Ye.dot(Y));
    if (tw < -Math.PI / 2) tw += 2 * Math.PI;
    const dev = Math.asin(clamp(-hz.dot(a), -1, 1));
    const ext = Math.asin(clamp(hx.dot(Y), -1, 1));
    const out = (x: number) => (x > 0 ? x * x * 40 : 0);
    c += out(5 * DEG - tw) + out(tw - 165 * DEG) + out(Math.abs(dev) - (WG_DEV - 3 * DEG)) + out(ext - (WG_EXT - 6 * DEG)) + out(WG_FLEX + 6 * DEG - ext);
    // (Hanging, given nothing else; and near where it was.)
    const dp = phi - this.swivel;
    c += phi * phi * 0.12 + (this.started ? dp * dp * 0.05 : 0);
    this.costs[i] = c;
  }

  /** How clear the first n balls are of the body, the seat, the door and the other arm: into `clear`. */
  private gapsAll(n: number): void {
    const P = this.balls;
    const G = this.clear;
    this.body.gaps(P, n, G);
    const F = this.o.arm;
    for (let i = 0; i < n; i++) {
      const b = i * 5;
      const x = P[b];
      const y = P[b + 1];
      const z = P[b + 2];
      const r = P[b + 3];
      let g = G[i];
      // The seat's cushion: its top and its front, the edge between them round.
      {
        const qx = x - (SEAT_X - SEAT_R);
        const qy = y - (SEAT_Y - SEAT_R);
        const ox = qx > 0 ? qx : 0;
        const oy = qy > 0 ? qy : 0;
        const d = (qx > 0 && qy > 0 ? Math.sqrt(ox * ox + oy * oy) : qx > qy ? qx : qy) - SEAT_R - r;
        if (d < g) g = d;
      }
      // The door, and its armrest standing in from it.
      {
        const d = DOOR_Z - z - r;
        if (d < g) g = d;
        const qx = x > ARMREST.front ? x - ARMREST.front : ARMREST.back - x;
        const qy = y > ARMREST.top - ARMREST.thick / 2 ? y - ARMREST.top : ARMREST.top - ARMREST.thick - y;
        const qz = REST_Z - z;
        const m = qx > qy ? (qx > qz ? qx : qz) : qy > qz ? qy : qz;
        if (m - r < g) g = m - r;
      }
      // The other arm, as three tapered rods.
      for (let k = 0; k < 3; k++) {
        const a = k * 3;
        const dx = F[a + 3] - F[a];
        const dy = F[a + 4] - F[a + 1];
        const dz = F[a + 5] - F[a + 2];
        let t = ((x - F[a]) * dx + (y - F[a + 1]) * dy + (z - F[a + 2]) * dz) / (dx * dx + dy * dy + dz * dz + 1e-9);
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const ex = x - F[a] - dx * t;
        const ey = y - F[a + 1] - dy * t;
        const ez = z - F[a + 2] - dz * t;
        const d = Math.sqrt(ex * ex + ey * ey + ez * ez) - (k === 0 ? 0.04 : 0.031) - r;
        if (d < g) g = d;
      }
      G[i] = g;
    }
  }

  // ---- The fingers: each joint closes until what is past it touches ----
  private fingers(dt: number): void {
    const P = this.balls;
    const c = this.curl;
    const Q = this.handQ;
    const X = this.vX.set(1, 0, 0).applyQuaternion(Q);
    const Y = this.vY.set(0, 1, 0).applyQuaternion(Q);
    const Z = this.vZ.set(0, 0, 1).applyQuaternion(Q);
    const W = this.W;
    let i = 0;
    for (let k = 0; k < 4; k++) {
      const F = FINGERS[k];
      const fan = this.fAng;
      this.fingerAngles(this.ch, k);
      const cf = Math.cos(fan[0]);
      const sf = Math.sin(fan[0]);
      let x = F.mcp[0];
      let y = F.mcp[1];
      let z = F.mcp[2];
      let th = 0;
      for (let j = 0; j < 3; j++) {
        th += fan[1 + j];
        const l = F.len[j];
        const ct = Math.cos(th) * l;
        const st = Math.sin(th) * l;
        for (let h = 0; h < 2; h++) {
          const s = h === 0 ? 0.55 : j === 2 ? 0.75 : 1;
          const px = x + ct * cf * s;
          const py = y - st * s;
          const pz = z + ct * sf * s;
          const b = i++ * 5;
          P[b] = W.x + X.x * px + Y.x * py + Z.x * pz;
          P[b + 1] = W.y + X.y * px + Y.y * py + Z.y * pz;
          P[b + 2] = -(W.z + X.z * px + Y.z * py + Z.z * pz);
          P[b + 3] = F.r[j] + (F.r[j + 1] - F.r[j]) * s;
          P[b + 4] = 1;
        }
        x += ct * cf;
        y -= st;
        z += ct * sf;
      }
    }
    this.gapsAll(24);
    const G = this.clear;
    // (On its way the hand is loose, the fingers a little curled; settled, they close on what is there.)
    const on = this.moveT < 0 ? 1 : smooth(0.55, 1, this.moveT / this.moveLen);
    const wrap = this.wrap * on;
    const point = this.place === 'point' && on > 0.2;
    for (let k = 0; k < 4; k++) {
      const b = k * 6;
      const mid = Math.min(G[b + 2], G[b + 3], G[b + 4], G[b + 5]);
      const all = Math.min(G[b], G[b + 1], mid);
      if (point) {
        // (One finger out, the others in, the thumb over them.)
        const e = 1 - Math.exp(-dt * 9);
        c[k * 2] += ((k ? 1.5 : 0) - c[k * 2]) * e;
        c[k * 2 + 1] += ((k ? 1.65 : 0.06) - c[k * 2 + 1]) * e;
        continue;
      }
      const hangM = 0.26 + 0.05 * k;
      const hangP = 0.42 + 0.06 * k;
      const mostM = hangM + (1.15 - hangM) * wrap;
      const mostP = hangP + (1.2 - hangP) * wrap;
      // (A joint turned by x moves what is past it by about its reach times x.)
      const goM = clamp(((all - 0.0008) / 0.07) * 0.6, -9 * dt, 5 * dt);
      const goP = clamp(((mid - 0.0008) / 0.045) * 0.6, -9 * dt, 5 * dt);
      const m = c[k * 2] + goM;
      const p = c[k * 2 + 1] + goP;
      // (Past what the place asks for, it eases back to it.)
      c[k * 2] = m > mostM ? Math.max(mostM, c[k * 2] - 4 * dt) : Math.max(-0.3, m);
      c[k * 2 + 1] = p > mostP ? Math.max(mostP, c[k * 2 + 1] - 4 * dt) : Math.max(0, p);
    }
    this.tuck += ((point ? 1 : 0) - this.tuck) * (1 - Math.exp(-dt * 7));
    // ---- Drumming, tapping: a finger lifts off and comes down again (only ever off: it lands where it lay) ----
    const hk = this.habitK;
    const drum = this.habit === 'drum';
    const tap = this.habit === 'tap';
    let beat = 0;
    // (On the music's beat; else at the child's own pace.)
    if (drum || tap) beat = this.o.beat >= 0 ? this.o.beat : this.habitT * (1.7 + 0.7 * this.habitA);
    const ch = this.ch;
    ch.fill(0);
    for (let k = 0; k < 4; k++) {
      let up = 0;
      if (drum) {
        // The little finger first, the index last, landing on the beat.
        const f = beat + k * 0.13;
        up = lifted(f - Math.floor(f), 0.42);
      } else if (tap && k < 2) up = 1.15 * lifted(beat - Math.floor(beat), 0.5);
      up *= hk * 0.42;
      ch[FLEX + k * 3] = c[k * 2] - REST_M[k] - up;
      ch[FLEX + k * 3 + 1] = c[k * 2 + 1] - REST_P[k];
    }
    ch[TH + 1] = 0.12;
    ch[TH + 2] = 0.1;
    ch[TUCK] = this.tuck;
  }
  private tuck = 0;

  // ---- In the picture? ----
  private look(): void {
    const v = this.o.view;
    let seen = !v;
    if (v) {
      v.updateMatrix();
      this.mm.copy(v.matrix).invert();
      // (The elbow, the wrist, the fingertips, the middle of the upper arm: each as big as the arm there and a little more.)
      const tip = this.vA.set(0.12, -0.02, 0).applyQuaternion(this.handQ).add(this.W);
      for (let i = 0; i < 5 && !seen; i++) {
        const p = this.vX;
        if (i === 0) p.copy(this.E);
        else if (i === 1) p.copy(this.W);
        else if (i === 2) p.copy(tip);
        else if (i === 3) p.copy(this.S).lerp(this.E, 0.5);
        else p.copy(this.E).lerp(this.W, 0.5);
        p.z = -p.z;
        p.applyMatrix4(this.mm);
        const near = -p.z;
        if (near < -0.05) continue;
        const w = Math.max(near, 0.03);
        const e = v.projectionMatrix.elements;
        const x = Math.abs(p.x * e[0] - e[8] * near) / w;
        const y = Math.abs(p.y * e[5] - e[9] * near) / w;
        const r = (0.055 * e[5]) / w;
        if (x < 1 + r && y < 1 + r) seen = true;
      }
    }
    this.seen = seen;
    this.mesh.visible = seen;
    this.body.withArm = seen;
  }
}

/** A finger's lift through one beat (0..1): up over the last `w` of it, down on the beat. */
function lifted(f: number, w: number): number {
  const u = (f - (1 - w)) / w;
  return u <= 0 ? 0 : Math.sin(Math.PI * Math.min(1, u ** 1.4));
}
/** The fingers' own rest at the knuckle and the middle joint (arm-rig.ts REST_FLEX): the closing is worked out in whole angles. */
const REST_M = [0.04, 0.06, 0.09, 0.13];
const REST_P = [0.1, 0.13, 0.17, 0.22];
