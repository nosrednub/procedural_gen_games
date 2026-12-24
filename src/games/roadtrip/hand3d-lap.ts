// The child's other arm: the one that isn't out of the window. The same rig as that one (arm-rig.ts) on the other side,
// with another job: it lies in the lap. The hand is on a thigh, over a knee, on the seat's edge; it moves from one to
// another now and then, by the mood, and has small habits there (a scratch, a drum of the fingers); it takes hold of the
// seat when the car brakes or swings or the child leans far out, and now and then points at something great.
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
import { B_THUMB, FINGERS, FORE, THUMB, UPPER } from './hand3d-mesh';
import { skinMaterial } from './hand3d-mat';
import { FLEX, N, TFAN, TH, TUCK } from './hand-motion';
import { BODY_NOW } from './head';

/** Where the hand lies: on its own thigh, over the knee, across on the other thigh, hanging on to the seat's edge, propped on the seat by the hip, rolled over in the lap (asleep), pointing at something. */
export type LapPlace = 'thigh' | 'knee' | 'across' | 'edge' | 'prop' | 'slack' | 'point';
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
  /** The player is steering it. */
  busy: boolean;
  /** 0..1 the window up and the other hand drawing on it. */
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
/** The near thigh as steep as this (`up`), the knees are drawn up. */
const KNEES_UP = 0.2;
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
  /** Why it is where it is, when that isn't its own idea: hanging on as the car tugs, the body leaning far out, drawing on the glass, something great. */
  private why: Why = null;
  private speed = 0;
  private slow = 0;
  private hold = 0;
  private far = 0;
  private leaning = false;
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
  /** How far back from the seat's edge it holds on (m). */
  private back = 0;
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
  /** Where it set off from, and that visit's own du, da, dy. */
  private from: LapPlace = 'thigh';
  /** It set off before it had got there. */
  private midway = false;
  private was3 = [0, 0, 0];
  private balked = false;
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
  private lifts = new Float64Array(4);
  // ---- The palm: the skin's own points that would touch first (the hand's frame), and how far it is let down on them ----
  private pads: Float64Array;
  /** Off the surface by this much more than the palm's own depth (m): down until something touches. */
  private bed = 0;
  /** 0..1 the thumb lifted out of the way of what is under it. */
  private thumb = 0;
  // Scratch.
  private balls = new Float64Array(5 * 48);
  private clear = new Float64Array(48);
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
    for (const k in shared) if (k !== 'uTwist' && k !== 'uFlap' && k !== 'uSide' && k !== 'uLap' && k !== 'uTun' && k !== 'uRide') mat.uniforms[k] = shared[k];
    mat.uniforms.uTun = body.mat.uniforms.uTun;
    mat.uniforms.uLap.value = 1;
    super(geometry, mat, -1);
    this.seed = ((Math.abs(seed) * 48271 + 11) % 2147483646) + 1;
    this.poleV.set(-0.45, -0.62, 0.64).normalize();
    this.mesh.visible = false;
    this.pads = padsOf(geometry);
  }

  /** Another sleeve: the same hand, its pads found again. */
  wear(geometry: THREE.BufferGeometry): void {
    this.mesh.geometry = geometry;
    this.pads = padsOf(geometry);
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
    // (The wrist held to what a wrist does before the fingers feel for what is under them, not only as it is drawn: they must feel from where they will be.)
    const a = this.vA.subVectors(this.W, this.E).normalize();
    this.wristGuard(a, this.elbowBack(a, this.pYe));
    this.fingers(dt);
    this.pose(this.ch, dt);
    this.look();
  }

  // ---- What it does ----
  private mind(dt: number): void {
    this.body.legSpot(1, 0.2, 0, this.spot);
    this.up = this.spot[7];
    const o = this.o;
    const M = BODY_NOW;
    // How hard the car slows (m/s², over a few tenths of a second) or swings: a real tug takes hold of the seat, and
    // lets go a moment after it is over.
    if (dt > 1e-5) this.slow += (clamp((this.speed - o.speed) / dt, -9, 9) - this.slow) * Math.min(1, dt * 7);
    this.speed = o.speed;
    const held = this.hold > 0 ? 0.85 : 1;
    const tug = this.slow > 2.2 * held || Math.abs(o.swing) > 1.3 * held;
    this.hold = tug ? 2.2 : Math.max(0, this.hold - dt);
    // (The body leaning far after the other hand: for a while, not a reach that comes and goes.)
    this.far = clamp(this.far + (o.lean > 0.146 ? dt : this.far > 0 ? -dt * 0.5 : dt), -7, 4);
    if (this.far > 1.6) this.leaning = true;
    else if (this.far < 0.05) this.leaning = false;
    this.dwell -= dt;
    this.greatIn -= dt;
    if (this.moveT < 0) this.still += dt;
    else this.still = 0;
    const why: Why = this.hold > 0 ? 'tug' : this.leaning ? 'lean' : o.glass > 0.7 ? 'glass' : null;
    if (this.force) {
      if (this.force !== this.place) this.go(this.force);
    } else if (this.why === 'great') {
      // (Pointing: a second or two, then the hand goes back where it lay.)
      if (this.dwell <= 0) this.settle();
    } else if (why !== this.why && (why === 'tug' || this.moveT < 0)) {
      this.why = why;
      // (Already holding on: it only holds.)
      const on = this.place === 'edge' || this.place === 'prop';
      if (why === 'tug') {
        if (!on) this.go('edge', 0.7);
      } else if (why === 'lean') {
        if (!on) this.go(this.dice() < 0.5 ? 'prop' : 'edge');
      }
      // (Drawing on the glass: the other hand steadies the child. The door itself is past its reach, the other shoulder in between.)
      else if (why === 'glass') this.go(this.up > KNEES_UP ? 'edge' : 'knee');
      // (Over: it stays where it is a while.)
      else this.dwell = 3 + this.dice() * 8;
    } else if (o.event && this.greatIn <= 0 && !why && !o.other && !o.busy && M.sleepy < 0.3) {
      // Something great: now and then the hand comes up and points. (Not every time: it would be a tic.)
      this.greatIn = 45 + this.dice() * 80;
      if (this.dice() < 0.75) {
        this.why = 'great';
        this.go('point', 0.85);
        this.dwell = 2 + this.dice() * 0.8;
      }
    } else if (this.moveT < 0 && ((this.place === 'across' && o.lean > 0.112) || ((this.place === 'across' || this.place === 'knee' || this.place === 'thigh') && this.up > KNEES_UP + 0.04))) {
      // (The child leans over, or draws the knees up: the hand comes out from under the chest before it is down on it.)
      this.settle();
    } else if (this.place === 'across' && this.crowded > 1.5) {
      // (The chest is coming down over the arm that lies, or is on its way to lie, across the lap: it goes elsewhere at once, before the two meet.)
      this.settle();
    } else if (this.moveT < 0 && this.strain > 0.35 && why !== 'tug') {
      // (It can't lie here as the body is now, too far off or something in the way: somewhere nearer, for a while.)
      this.settle();
      this.leaning = false;
      this.far = -7;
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
    w[2] = this.place === 'point' || this.up > KNEES_UP - 0.05 || this.o.lean > 0.095 || this.o.glass > 0.3 ? 0 : 2.4 + 1.5 * bo + 1.2 * sl; // across (the chest is over it when the child leans; and down from pointing, the other arm is in the way)
    w[3] = 0.6 + 1.4 * bo + 2 * ex - 0.5 * sl; // edge
    w[4] = 0.8 + 1.4 * bo - 0.7 * sl; // prop
    w[5] = 0.15 + 9 * sl; // slack
    // (Knees drawn up, there is little room between them and the belly: beside them on the seat, or lying loose on its edge on the thigh.)
    if (this.up > KNEES_UP) (w[0] = 0), (w[1] = 0), (w[5] = this.o.lean > 0.12 ? 0 : w[5]), (w[3] += 1.5), (w[4] += 1.5);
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
    else if (p !== 'slack') this.start(x < 0.82 ? 'drum' : 'tap');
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
    this.from = this.place;
    this.midway = this.moveT >= 0;
    this.was3[0] = this.du; this.was3[1] = this.da; this.was3[2] = this.dy;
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
        // (The heel of the hand up a little, the fingers down over the kneecap.)
        B.legSpot(1, K1 - 0.045 + du * 0.3, -0.02 + da * 0.7, s);
        yaw += 0.3;
        dip = 0.2;
        off = 0.006;
        break;
      case 'across':
        this.thighSpot(0, 0.265 + du * 0.6, -0.5 + da * 0.6, 0.05);
        yaw += 0.75;
        this.wrap = 0.8;
        break;
      case 'edge':
        // (Over the round of it; further back along the cushion when the body has taken the shoulder too far off.)
        this.put(s, SEAT_X - SEAT_R + SEAT_R * 0.34 - this.back, SEAT_Y - SEAT_R * 0.06 * Math.max(0, 1 - this.back * 30), 0.268, 0.34 * Math.max(0, 1 - this.back * 30), 0.94, 0, 1, 0, 0.05);
        yaw *= 0.3;
        // (Back from the edge the cushion is flat, and the wrist would have to bend back too far: up on the fingers.)
        dip = 0.45 * smooth(0, 0.035, this.back);
        break;
      case 'prop':
        // (On its fingers and the front of the palm, the heel off the cushion: a wrist doesn't bend back far enough to lie flat under the shoulder.)
        this.put(s, -0.57 + du * 0.6, SEAT_Y, 0.235, 0, 1, 0, 1, 0, -0.3);
        yaw *= 0.5;
        dip = 0.42;
        off = 0.014;
        break;
      case 'slack':
        // (Asleep: the hand has rolled over onto its little finger's edge, half open.)
        this.thighSpot(1, 0.2 + du * 0.5, 0.1 + da * 0.5, 0.1);
        yaw += 0.45;
        roll = 1.25;
        this.wrap = 0;
        break;
      case 'point': {
        const S = this.S;
        this.put(s, S.x + 0.375, S.y + 0.055, -S.z + 0.125, -0.24, 0.94, -0.1, 0.9, 0.24, 0.36);
        yaw = 0;
        this.wrap = 0;
        break;
      }
      default:
        this.thighSpot(1, 0.215 + du, -0.12 + da, 0.1);
        yaw += 0.3;
    }
    const hk = this.habitK;
    let slide = 0;
    if (this.habit === 'scratch') {
      // The heel of the hand comes up, the fingertips stay down and go to and fro.
      off += 0.02 * hk;
      dip += 0.3 * hk;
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
    // (The forearm as it would lie with the elbow hanging easily, a little out from the side, or, over the knee, raised in front of it: from the one it has, the two chase each other.)
    {
      const far = this.place === 'knee' ? 0.55 : 0;
      const a = this.vA.set(s[0] - this.S.x + 0.02 - 0.17 * far, s[1] - this.S.y + 0.17 - 0.1 * far, -s[2] - this.S.z - 0.09 - 0.05 * far);
      a.addScaledVector(n, -a.dot(n));
      if (a.lengthSq() > 1e-5) {
        const z = this.vZ.crossVectors(n, x);
        const aside = Math.atan2(-a.dot(z), a.dot(x));
        const most = 7 * DEG;
        x.applyAxisAngle(n, clamp(aside - clamp(aside, -most, most), -1, 1));
      }
    }
    // How far the hand's middle is off the surface: the palm's depth, or half the hand's breadth on its edge.
    off += this.bed + PALM_Y * Math.cos(roll) + EDGE_Y * Math.sin(roll);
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
  /** A spot on a thigh, u along it from the hip: with the knee drawn up its near end is folded in against the belly, so up to `most` (m) further along. */
  private thighSpot(leg: 0 | 1, u: number, a: number, most: number): void {
    const s = this.spot;
    this.body.legSpot(leg, u, a, s);
    const up = most * smooth(0.12, 0.5, s[7]);
    if (up > 0) this.body.legSpot(leg, u + up, a, s);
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
      if (this.place === 'edge') {
        // (How far back along the seat the arm reaches it: found now, or the place would slide off under the hand as it goes.)
        this.back = 0;
        for (let i = 0; i < 8; i++) {
          this.aim();
          this.back = clamp(this.back + this.vA.subVectors(this.wantW, this.S).length() - FAR + 0.006, 0, 0.12);
        }
        this.aim();
      }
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
      this.moveT = 0;
      const open = this.over(Math.min(0.05, 0.018 + far * 0.16)) && (this.place !== 'across' || this.room() < 1);
      if (!open && !this.force && !this.balked && this.place !== 'thigh') {
        // (No clear way there, the chest or the other arm being over it: it stays, or lies on the thigh, which is always open.)
        // (Nor can it stay where it had not got to.)
        if (this.from === 'point' || this.midway) this.go(this.up > KNEES_UP ? 'edge' : 'thigh');
        else {
          this.place = this.from;
          this.du = this.was3[0]; this.da = this.was3[1]; this.dy = this.was3[2];
          this.dwell = 1.5 + this.dice() * 3;
        }
        this.why = null;
        this.moveT = this.moveT === 0 ? -1 : this.moveT;
        this.aim();
        this.balked = true;
        this.carry(dt);
        this.balked = false;
        return;
      }
      this.moveLen *= 1 + 2 * this.lift;
    }
    // (Asked again all the way there, the body moving meanwhile; lying there, the elbow itself knows.)
    this.crowded = this.place !== 'across' ? 0 : this.moveT >= 0 ? this.room() : this.price;
    W.copy(this.wantW);
    Q.copy(this.wantQ);
    if (this.moveT >= 0) {
      this.moveT += dt;
      const T = this.moveLen;
      const t = this.moveT;
      if (t >= T) this.moveT = -1;
      else {
        this.along(t, T, W);
        const w = this.vA;
        w.x = this.left(3, t, T); w.y = this.left(4, t, T); w.z = this.left(5, t, T);
        const a = w.length();
        if (a > 1e-6) Q.premultiply(this.qa.setFromAxisAngle(w.multiplyScalar(1 / a), a));
      }
    }
    // (Never further than the arm is long, nor folded tighter than it folds.)
    const d = this.vA.subVectors(W, this.S);
    const l = d.length();
    this.short = l > FAR ? l - FAR : 0;
    if (this.place === 'edge' && this.moveT < 0) this.back = clamp(this.back + (l - FAR + 0.006) * Math.min(1, dt * 8), 0, 0.12);
    if (l > FAR || l < NEAR) W.copy(this.S).addScaledVector(d, clamp(l, NEAR, FAR) / (l || 1));
    if (this.started && dt > 1e-5) {
      this.velW.subVectors(W, this.lastW).multiplyScalar(1 / dt);
      this.turnOf(this.qa.copy(this.lastQ).invert().premultiply(Q), this.velQ).multiplyScalar(1 / dt);
    }
    this.lastW.copy(W);
    this.lastQ.copy(Q);
  }
  /** The wrist's way at time t of T, added to where it is going (W): what is left of where it was, and up off the one place and down onto the other. */
  private along(t: number, T: number, W: THREE.Vector3): void {
    // (Down first out of the last place's reach, or up first: going up, the height leads and the rest follows; coming
    // down, the height goes last. So a hand on the seat comes up beside the thigh and over it, not through it.)
    const up = this.r0[1] < 0;
    const T1 = T * 0.72;
    const late = t - (T - T1);
    const ty = up ? t : late;
    const tx = up ? late : t;
    W.x += tx < 0 ? this.r0[0] : tx >= T1 ? 0 : this.left(0, tx, T1);
    W.z += tx < 0 ? this.r0[2] : tx >= T1 ? 0 : this.left(2, tx, T1);
    W.y += ty < 0 ? this.r0[1] : ty >= T1 ? 0 : this.left(1, ty, T1);
    const u = t / T;
    W.y += 16 * u * u * (1 - u) * (1 - u) * this.lift;
  }
  /** How high the hand must go over what is between (at least `least`): the way tried out, a little higher each time, until it is clear. False if there is no clear way. */
  private over(least: number): boolean {
    const P = this.balls;
    const T = this.moveLen;
    // (The legs as they are now: they move little in the time.)
    let best = -9;
    let bestLift = least;
    // (No higher than this: up under the chin it would meet the other arm.)
    for (this.lift = least; this.lift < 0.13; this.lift += 0.02) {
      let n = 0;
      for (let i = 1; i < 8; i++) {
        const t = (i / 8) * T;
        const w = this.vX.copy(this.wantW);
        this.along(t, T, w);
        // (The middle of the hand, the fingers, the thumb and the little finger, near enough: turned part of the way.)
        const q = this.qa.copy(this.lastQ).slerp(this.wantQ, smooth(0, 1, i / 8));
        for (let k = 0; k < 5; k++) {
          const p = (k < 3 ? this.vY.set(k * 0.045, 0, 0) : k === 3 ? this.vY.set(0.05, -0.008, -0.062) : this.vY.set(0.1, -0.004, 0.044)).applyQuaternion(q).add(w);
          const b = n++ * 5;
          P[b] = p.x;
          P[b + 1] = p.y;
          P[b + 2] = -p.z;
          P[b + 3] = k >= 3 || i === 1 || i === 7 ? 0.006 : 0.024;
          P[b + 4] = 1;
        }
      }
      this.gapsAll(n);
      let low = 9;
      for (let i = 0; i < n; i++) low = Math.min(low, this.clear[i]);
      if (low > 0) return true;
      if (low > best) (best = low), (bestLift = this.lift);
    }
    this.lift = bestLift;
    return best > -0.012;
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
    for (let i = 0; i < TRIES; i++) this.trial(i, ((i / (TRIES - 1)) * 2 - 1) * SWEEP);
    if (this.started && (this.moveT < this.moveLen * 0.12 || this.moveT > this.moveLen * 0.4)) {
      // (Where it lies, or arriving, the elbow only eases downhill from where it is: over a hump to a better place on the
      // far side it would swing out and take the hand with it. It may do that once the hand is up off the place.)
      best = clamp(Math.round((this.swivel / SWEEP + 1) * 0.5 * (TRIES - 1)), 0, TRIES - 1);
      for (;;) {
        const l = best > 0 ? c[best - 1] : 1e9;
        const r = best < TRIES - 1 ? c[best + 1] : 1e9;
        if (l < c[best] && l <= r) best--;
        else if (r < c[best]) best++;
        else break;
      }
      cost = c[best];
      // (Unless it is hopeless where it is, the body having moved: then over the hump, quickly.)
      if (cost > 12) {
        let k = 0;
        for (let i = 1; i < TRIES; i++) if (c[i] < c[k]) k = i;
        if (c[k] < cost * 0.3) best = k;
      }
      cost = c[best];
    } else for (let i = 0; i < TRIES; i++) if (c[i] < cost) (cost = c[i]), (best = i);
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
    this.swivel = this.started ? this.swivel + (to - this.swivel) * (1 - Math.exp(-dt * 10)) : to;
    this.elbowAt(this.swivel, this.E);
    this.started = true;
  }
  /**
   * What it would cost the elbow to have the hand lie where it is going (wantW, wantQ), at the best: about 1 and there is no
   * place left for the arm that is clear of everything. (Before the hand and the elbow of this frame are worked out: it uses their numbers.)
   */
  private room(): number {
    const W = this.W.copy(this.wantW);
    this.handQ.copy(this.wantQ);
    const n = this.vN.subVectors(W, this.S);
    const d = clamp(n.length(), NEAR, FAR);
    n.normalize();
    W.copy(this.S).addScaledVector(n, d);
    const ca = clamp((UPPER * UPPER + d * d - FORE * FORE) / (2 * UPPER * d), -1, 1);
    this.frame(this.S, n, ca, Math.sqrt(1 - ca * ca));
    let least = 1e9;
    for (let i = 0; i < TRIES; i++) {
      this.trial(i, ((i / (TRIES - 1)) * 2 - 1) * SWEEP);
      if (this.costs[i] < least) least = this.costs[i];
    }
    return least;
  }
  /** The same for the place it lies at or is going to, this frame (0 where the chest never comes over it). */
  private crowded = 0;
  /** What this frame's elbow costs, and how far the wrist is short of where it should be (m). */
  price = 0;
  /** How steeply the near thigh goes up to the knee (0 flat, 1 straight up). */
  private up = 0;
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
      P[b + 4] = 1;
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
    c += phi * phi * 0.3 + (this.started ? dp * dp * 0.05 : 0);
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
        // (As it would lie: a finger lifted off to drum is asked about where it will land.)
        th += fan[1 + j] + (j === 0 ? this.lifts[k] : 0);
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
      const goM = clamp(((all - 0.0008) / 0.07) * (all < 0 ? 1.1 : 0.6), -15 * dt, 5 * dt);
      const goP = clamp(((mid - 0.0008) / 0.045) * (mid < 0 ? 0.9 : 0.6), -15 * dt, 5 * dt);
      const m = c[k * 2] + goM;
      const p = c[k * 2 + 1] + goP;
      // (Past what the place asks for, it eases back to it.)
      c[k * 2] = m > mostM ? Math.max(mostM, c[k * 2] - 4 * dt) : Math.max(-0.2, m);
      c[k * 2 + 1] = p > mostP ? Math.max(mostP, c[k * 2 + 1] - 4 * dt) : Math.max(0, p);
    }
    this.palm(dt, on);
    this.tuck += ((point ? 1 : 0) - this.tuck) * (1 - Math.exp(-dt * 7));
    this.drumming();
  }
  /** The palm let down on what is under it, the thumb held clear (after the fingers' own gaps, in `clear`; the hand's axes in vX, vY, vZ). */
  private palm(dt: number, on: number): void {
    const P = this.balls;
    const c = this.curl;
    const G = this.clear;
    const X = this.vX;
    const Y = this.vY;
    const Z = this.vZ;
    const W = this.W;
    const pads = this.pads;
    const n = pads.length / 3;
    for (let j = 0; j < n + 3; j++) {
      const b = j * 5;
      P[b + 3] = 0;
      P[b + 4] = 1;
      if (j < n) {
        const px = pads[j * 3], py = pads[j * 3 + 1], pz = pads[j * 3 + 2];
        P[b] = W.x + X.x * px + Y.x * py + Z.x * pz;
        P[b + 1] = W.y + X.y * px + Y.y * py + Z.y * pz;
        P[b + 2] = -(W.z + X.z * px + Y.z * py + Z.z * pz);
      } else {
        // (The thumb's two joints and the ball of its tip, as last drawn, moved along with the hand.)
        const e = this.bones[B_THUMB + Math.min(2, j - n + 1)].matrix.elements;
        const l = j - n === 2 ? THUMB.len[2] * 0.7 : 0;
        P[b] = e[12] + e[0] * l + W.x - this.drawnW.x;
        P[b + 1] = e[13] + e[1] * l + W.y - this.drawnW.y;
        P[b + 2] = -(e[14] + e[2] * l + W.z - this.drawnW.z);
        P[b + 3] = THUMB.r[j - n + 1] + 0.0012;
      }
    }
    let low = 9;
    for (let k = 0; k < 4; k++) if (c[k * 2] < -0.13) for (let j = 0; j < 6; j++) low = Math.min(low, G[k * 6 + j]);
    this.gapsAll(n + 3);
    for (let j = 0; j < n; j++) low = Math.min(low, G[j]);
    const th = this.drawnOnce ? Math.min(G[n], G[n + 1], G[n + 2]) : 0;
    // (Something has come down on the hand, or it can't be got clear of what it is on: it won't stay long, mind.)
    if (this.moveT < 0 && low < -0.006) this.strain += 3 * dt;
    this.thumb = clamp(this.thumb + clamp(-(th - 0.001) * 14, -1.5 * dt, 8 * dt), 0, 1);
    if (this.thumb >= 1) low = Math.min(low, th);
    if (on > 0.4 && this.place !== 'point') this.bed = clamp(this.bed + clamp((0.0006 - low) * 0.5, -0.12 * dt, 0.4 * dt), -0.012, 0.035);
    this.drawnW.copy(W);
    this.drawnOnce = true;
  }
  /** Drumming, tapping: a finger lifts off and comes down again (only ever off: it lands where it lay). And the pose's channels, filled in. */
  private drumming(): void {
    const c = this.curl;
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
      this.lifts[k] = up;
      ch[FLEX + k * 3] = c[k * 2] - REST_M[k] - up;
      ch[FLEX + k * 3 + 1] = c[k * 2 + 1] - REST_P[k];
    }
    ch[TFAN] = -0.75 * this.thumb;
    ch[TH] = -0.35 * this.thumb;
    ch[TH + 1] = 0.12 * (1 - 1.6 * this.thumb);
    ch[TH + 2] = 0.1 * (1 - 2 * this.thumb);
    ch[TUCK] = this.tuck;
  }
  private tuck = 0;
  private drawnW = V();
  private drawnOnce = false;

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

/** The palm's lowest skin in each of a grid of patches from the wrist to the knuckles, and its two edges (x, y, z each, the hand's frame). */
function padsOf(g: THREE.BufferGeometry): Float64Array {
  const pos = g.getAttribute('position');
  const NX = 4;
  const NZ = 4;
  const best = new Int32Array(NX * (NZ + 2)).fill(-1);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    if (x < -0.012 || x >= 0.056 || Math.abs(z) > 0.036) continue;
    const cx = Math.floor(((x + 0.012) / 0.068) * NX);
    const low = cx * (NZ + 2) + Math.min(NZ - 1, Math.floor(((z + 0.036) / 0.072) * NZ));
    if (best[low] < 0 || pos.getY(i) < pos.getY(best[low])) best[low] = i;
    const lo = cx * (NZ + 2) + NZ;
    if (best[lo] < 0 || z > pos.getZ(best[lo])) best[lo] = i;
    if (best[lo + 1] < 0 || z < pos.getZ(best[lo + 1])) best[lo + 1] = i;
  }
  const out: number[] = [];
  for (const i of best) if (i >= 0) out.push(pos.getX(i), pos.getY(i), pos.getZ(i));
  return Float64Array.from(out);
}
/** A finger's lift through one beat (0..1): up over the last `w` of it, down on the beat. */
function lifted(f: number, w: number): number {
  const u = (f - (1 - w)) / w;
  return u <= 0 ? 0 : Math.sin(Math.PI * Math.min(1, u ** 1.4));
}
/** The fingers' own rest at the knuckle and the middle joint (arm-rig.ts REST_FLEX): the closing is worked out in whole angles. */
const REST_M = [0.04, 0.06, 0.09, 0.13];
const REST_P = [0.1, 0.13, 0.17, 0.22];
