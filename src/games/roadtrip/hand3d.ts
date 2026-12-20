// The child's arm in 3D: a skinned mesh in the car (hand3d-mesh.ts), lit by the
// scene's own sun and sky (hand3d-mat.ts), posed every frame by a jointed rig.
//
// The rig: the right shoulder fixed by the child's seat (leaning toward the window a
// little when it must), the elbow found by two-bone IK (it rests on the sill when the
// hand is out, hangs by the side when the arm is in), the forearm's twist shared out
// along four bones (so the palm can turn up without the wrist wrapping), the wrist's
// flex and deviation within a child's range, three joints a finger, the thumb's base
// and two joints. HandMotion (hand-motion.ts) still decides the joint channels (the
// poses the game asks for through springs, the flat hand riding the wind, the idle
// gestures); this maps them onto bones, within anatomical limits.
//
// Where the hand goes: main.ts gives a point on screen for the fingertips (reference
// coordinates). The tip is put on the eye's ray through that point, as far out as the
// window allows and the arm reaches: past the window plane into the airstream when
// the glass is down, a hand's breadth inside it when the glass is coming up.
//
// Out there the hand is a small wing: lift from its angle of attack and the car's
// speed, drag pushing it back, gusts and turbulence, all through a spring (the child's
// arm), so it bobs and floats; at a stop the air goes slack.
import * as THREE from 'three';
import type { HandIntent } from './hand-intent';
import { HandMotion, type IdleKind, PITCH, ROLL, YAW, TFAN, TH, FAN, FLEX, PINCH, OX, OY, TUCK, POSES } from './hand-motion';
import { buildArmGeometry, bindFrames, FINGERS, THUMB, UPPER, FORE, NBONES, B_UPPER, B_FA, B_HAND, B_FINGER, B_THUMB } from './hand3d-mesh';
import { skinMaterial } from './hand3d-mat';
import { LAYOUT } from './interior';
import { GLASS_TOP } from './cabin-side';
import { WINDOW_Z } from './cabin-geom';
import { EYE } from './car';
import { env } from './env';
import { CRUISE } from './drive';

type Pt = [number, number];
const REF_W = 1344;
const REF_H = 756;

/** Where the fingertips rest in the game (reference coordinates): the hand just out of the window. */
export const REST_TIP: Pt = [770, 375];
/** The hand's pitch at rest (radians, fingers up). */
export const REST_LIFT = 0;
/** Kept for callers: the pitch is passed through as is. */
export const handAngle = (lift: number) => lift;

/** The side window's plane (car z), where inside becomes outside: the cabin's own (cabin-geom.ts). */
export const WIN_Z = WINDOW_Z;
/** The render layer the arm lives on (the world pass leaves it out). */
export const HAND_LAYER = 7;
/**
 * The right shoulder (car coordinates): the child leaning forward and over toward the window, the
 * head out ahead of the shoulders, so the shoulder is below the eye (car.ts EYE), a little behind
 * it and a little outboard, a forearm's length in from the door.
 */
const SHOULDER = new THREE.Vector3(EYE.x - 0.06, EYE.y - 0.17, EYE.z + 0.1);
/** How straight the arm is held at most when it can choose (of its full length): the elbow always a little bent. */
const EXT = 0.96;
/** How far the shoulder itself comes forward after a far reach (the shoulder blade sliding round the ribs; metres). */
const PROTRACT = 0.06;
/** The longest the arm ever gets (the elbow still bent about 11°): never straight, never past it. */
const EXT_MAX = 0.995;
/**
 * The forearm's turn, palm to elbow: from turned palm-up (supinated, the point of the elbow on the
 * back-of-the-hand side) through to palm-down (pronated, the elbow on the palm's side), as a right
 * arm turns, in radians about the forearm. Outside this the elbow would bend the wrong way.
 */
const PRO_MIN = 0.12;
const PRO_MAX = 2.7;
/**
 * How far the hand rolls thumb-up of its own accord (radians) when the elbow can only hang where
 * it should with the forearm turned further than it goes: a resting hand isn't held dead flat.
 */
const GIVE = 0.55;
/** Where the elbow would hang, left to itself (about the shoulder-to-wrist line, from up): straight down. */
const ELBOW_HANG = Math.PI;

const SLEEVE = [0x4a7ab0, 0xd86a5a, 0xe8d06a, 0x6aa07a, 0xe8e4dc, 0x8a6ab0];
/** Natural spread of the fingers when held together, and their resting curl (MCP, PIP, DIP). */
const REST_FAN = [-0.085, -0.025, 0.035, 0.115];
/** Resting curl per finger (MCP, PIP, DIP): each a little more curled than the one before, as a relaxed hand is. */
const REST_FLEX = [
  [0.05, 0.12, 0.08],
  [0.09, 0.18, 0.11],
  [0.13, 0.24, 0.15],
  [0.18, 0.3, 0.19],
];
const ONE = new THREE.Vector3(1, 1, 1);
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const V = () => new THREE.Vector3();

export interface Hand3DInput {
  /** Seconds (the simulation's clock). */
  t: number;
  /** Where the fingertips should be (reference coordinates). */
  tip: Pt;
  /** Wanted pitch from the line ridden (radians, fingers up). */
  lift: number;
  /** Car speed (m/s). */
  speed: number;
  /** The hand's vertical speed on screen (normalised heights a second). */
  vy: number;
  /** 0..1 how closely the hand rides a line. */
  onLine: number;
  /** The player is steering. */
  steer: boolean;
  /** Ride mode's autopilot is driving (only poses that read well from behind the hand). */
  auto: boolean;
  intent?: HandIntent;
  night: number;
  /** The dash's glow and the tablet's (0..1), as the cabin uses them. */
  glow: number;
  tab: number;
  sun: THREE.DirectionalLight;
  ambient: THREE.Light;
  camera: THREE.PerspectiveCamera;
  /** 0..1 how far the view has stepped outside the car (outside-view.ts). Unused: seen from outside, the arm is the same rig. */
  outsideK?: number;
}

// ---- Testing aids: window.__hand ----
const dbg: { intent?: HandIntent | null } = {};
let current: Hand3D | null = null;
if (typeof window !== 'undefined') {
  (window as unknown as { __hand: unknown }).__hand = {
    /** Force an intent (null forces none); `release()` hands control back to the game. */
    force(i: HandIntent | null) {
      dbg.intent = i;
    },
    release() {
      delete dbg.intent;
    },
    /** Override the weather the hand sees, e.g. `{ window: 1 }`; null to stop. */
    env(o: Partial<typeof env> | null) {
      if (current) current.motion.envOverride = o;
    },
    /** Start an idle gesture: ripple, drum, clench, spread, gust, flex, wave, catch. */
    idle(k: IdleKind) {
      current?.motion.start(k);
    },
    state() {
      const h = current;
      if (!h) return null;
      const m = h.motion;
      return {
        ms: +h.ms.toFixed(2),
        buildMs: Math.round(h.buildMs),
        tipAt: h.tipAt.map(Math.round),
        outside: +h.outside.toFixed(2),
        idle: m.idleKind,
        withdraw: +m.withdraw.toFixed(2),
        roll: +m.draw[ROLL].toFixed(2),
        wind: h.wind.map((v) => +v.toFixed(3)),
        joints: h.joints(),
        w: Object.fromEntries(POSES.map((p, i) => [p, +m.w[i].toFixed(2)])),
      };
    },
    get hand() {
      return current;
    },
  };
}

export class Hand3D {
  /** In car space: add it to the car's body (which the camera rides in). */
  readonly root = new THREE.Group();
  readonly motion = new HandMotion();
  readonly mesh: THREE.SkinnedMesh;
  readonly mat: THREE.ShaderMaterial;
  /** Where the fingertips (the pose's anchor) really are on screen (reference coordinates). */
  tipAt: Pt = [REST_TIP[0], REST_TIP[1]];
  /** 0 the hand in the car .. 1 out in the air. */
  outside = 0;
  /** Where the fingertips are held, the wind's push aside (short of the target when out of reach). */
  reachAt: Pt = [REST_TIP[0], REST_TIP[1]];
  /** The arm is at full stretch: the hand can't go further that way. */
  stretched = false;
  /** No depth on the eye's ray would do: the hand is holding its last place. */
  held = false;
  /** Milliseconds the last update took, and the one-off build. */
  ms = 0;
  buildMs = 0;
  /** The wind's push: back, up (m), pitch (rad). */
  wind = [0, 0, 0];

  private bones: THREE.Bone[] = [];
  /** Window opening on its plane: rear and front edges (x = a + b y), top y, sill (y = c + d x). */
  private win = { ra: 0, rb: 0, fa: 0, fb: 0, top: 1.5, sc: 1.0, sd: 0 };
  private winReady = false;
  // Rig state.
  private S = V();
  private E = V();
  private W = V();
  private T = V();
  private handQ = new THREE.Quaternion();
  private tau = 0;
  private lastT = -1;
  // Wind state.
  private ox = 0;
  private oy = 0;
  private vx = 0;
  private vyw = 0;
  private th = 0;
  private thv = 0;
  private bank = 0;
  private bankV = 0;
  private outK = 0;
  private stiff = 1;
  private lightT = -1;
  private glowS = 0;
  private tabS = 0;
  private depth = -1;
  // Scratch.
  private m4 = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private q2 = new THREE.Quaternion();
  private thumbRot: THREE.Quaternion;

  constructor(seed: number) {
    current = this;
    const t0 = performance.now();
    const { geometry } = buildArmGeometry();
    this.buildMs = performance.now() - t0;
    this.mat = skinMaterial();
    (this.mat.uniforms.uCloth.value as THREE.Color).setHex(SLEEVE[Math.abs(seed) % SLEEVE.length]);
    this.mat.uniforms.uWinZ.value = WIN_Z;
    const frames = bindFrames();
    for (let i = 0; i < NBONES; i++) {
      const b = new THREE.Bone();
      b.matrixAutoUpdate = false;
      this.bones.push(b);
      this.root.add(b);
    }
    const inverses = frames.map((m) => m.clone().invert());
    this.mesh = new THREE.SkinnedMesh(geometry, this.mat);
    this.mesh.frustumCulled = false;
    this.root.add(this.mesh);
    this.mesh.bind(new THREE.Skeleton(this.bones, inverses), new THREE.Matrix4());
    this.root.traverse((o) => o.layers.set(HAND_LAYER));
    this.thumbRot = new THREE.Quaternion().setFromRotationMatrix(frames[B_THUMB]);
    this.S.copy(SHOULDER);
    this.handQ.identity();
  }

  /** Start an idle gesture now (for testing). */
  poke(kind: 'spread' | 'wave' | IdleKind): void {
    this.motion.start(kind);
  }

  /** Measure the painted window on the window plane (the eye's rays through its corners). */
  private measure(cam: THREE.PerspectiveCamera): void {
    cam.updateMatrix();
    const at = (p: readonly number[]) => {
      const r = this.ray(cam, p[0], p[1]);
      const t = (WIN_Z - r.o.z) / r.u.z;
      return r.o.clone().addScaledVector(r.u, t);
    };
    const line = (a: THREE.Vector3, b: THREE.Vector3) => {
      const bb = (b.x - a.x) / (b.y - a.y);
      return [a.x - bb * a.y, bb];
    };
    const D = (LAYOUT as unknown as { divider: Pt[] }).divider;
    const [ra, rb] = line(at(D[0]), at(D[3]));
    const [fa, fb] = line(at([548, 80]), at([616, 500]));
    const s0 = at(GLASS_TOP[0]);
    const s1 = at(GLASS_TOP[1]);
    const sd = (s1.y - s0.y) / (s1.x - s0.x);
    const top = at([860, 0]).y + 0.05;
    this.win = { ra, rb, fa, fb, top, sc: s0.y - sd * s0.x, sd };
    this.mat.uniforms.uWinX.value.set(ra, rb, fa, fb);
    this.mat.uniforms.uWinY.value.set(top, 0, s0.y - sd * s0.x, sd);
    this.winReady = true;
  }

  private rayO = V();
  private rayU = V();
  /** The eye's ray through a point of the picture (reference coordinates), in car space. */
  private ray(cam: THREE.PerspectiveCamera, x: number, y: number) {
    const u = this.rayU.set((x / REF_W) * 2 - 1, 1 - (y / REF_H) * 2, 0.5).applyMatrix4(cam.projectionMatrixInverse);
    u.applyMatrix4(cam.matrix).sub(cam.position).normalize();
    this.rayO.copy(cam.position);
    return { o: this.rayO, u };
  }
  /** Car space → reference coordinates. */
  private toScreen(p: THREE.Vector3, cam: THREE.PerspectiveCamera): Pt {
    const v = p.clone().applyMatrix4(this.m4.copy(cam.matrix).invert()).applyMatrix4(cam.projectionMatrix);
    return [((v.x + 1) / 2) * REF_W, ((1 - v.y) / 2) * REF_H];
  }
  private sillY(x: number): number {
    return this.win.sc + this.win.sd * x;
  }

  update(o: Hand3DInput): void {
    const t0 = performance.now();
    const cam = o.camera;
    if (!this.winReady) this.measure(cam);
    cam.updateMatrix();
    this.eyeC.copy(cam.position);
    const dt = this.lastT < 0 ? 1 / 60 : clamp(o.t - this.lastT, 0, 0.1);
    this.lastT = o.t;
    this.dtC = dt;
    const E = this.motion.envOverride ? { ...env, ...this.motion.envOverride } : env;
    // ---- What the hand does ----
    let intent = 'intent' in dbg ? (dbg.intent ?? undefined) : o.intent;
    if (intent && o.auto) intent = this.rideSafe(intent);
    const share = clamp(o.speed / CRUISE, 0, 1.4);
    this.motion.update({ t: o.t, speed: share * (0.25 + 0.75 * this.outK), vy: o.vy, onLine: o.onLine, pitch: o.lift, steer: o.steer, intent });
    const M = this.motion;
    const D = M.draw;
    const wd = clamp(M.withdraw, 0, 1);

    // ---- The wind on the hand (a small wing on a springy arm) ----
    this.aero(dt, o, E, share);

    // ---- Where the fingertips go: on the eye's ray, as far out as the arm and the window allow ----
    const r = this.ray(cam, o.tip[0], o.tip[1]);
    // How much the hand is kept in: the glass up (or on its way), or drawing back for it.
    const inK = Math.max(smooth(0, 0.03, E.window), wd);
    // Out past the glass by a hand's breadth when it's down; a hand's breadth inside it when it's up.
    const outT = 0.08 + 0.015 * Math.sin(o.t * 0.11);
    const zOut = WIN_Z + outT + (-0.075 - outT) * inK;
    const zIn = WIN_Z - 0.075;
    const uz = Math.max(0.05, r.u.z);
    // Hand direction: fingers forward, a touch outward, pitched with the line, the pose and the air.
    const pitch = clamp(D[PITCH] + this.th + 0.05, -1.0, 0.9);
    const yaw = 0.06 - 0.12 * wd;
    const f = V().set(Math.cos(pitch) * Math.cos(yaw), Math.sin(pitch), Math.cos(pitch) * Math.sin(yaw));
    this.fDir.copy(f);
    this.tau = clamp(D[ROLL], -0.05, 1.05) * Math.PI + this.bank;
    // The anchor (fingertip, pinch, knuckle...) in the hand's frame, from the base pose.
    const anchor = this.anchorLocal();
    // (The hand as it wants to be turned, for where the wrist goes: the wrist's limits, once the
    // forearm is known, turn it a little from this.)
    const aw = V().copy(anchor).applyQuaternion(this.handWanted());
    // The depths along the ray at which the shoulder can hold the wrist with the elbow comfortably
    // bent: |o + d u - aw - S| <= EXT (U + F), a closed interval [lo, hi] (or none).
    const q = V().copy(r.o).sub(aw).sub(SHOULDER);
    const qu = q.dot(r.u);
    const rho = EXT * (UPPER + FORE) + PROTRACT;
    const disc = qu * qu - q.lengthSq() + rho * rho;
    const dMin = 0.2;
    const reach = (want: number) => {
      if (disc < 0) return Math.max(dMin, -qu); // nowhere on the ray: as near as it gets
      const s = Math.sqrt(disc);
      return clamp(want, Math.max(dMin, -qu - s), Math.max(dMin, -qu + s));
    };
    const dOut = reach((zOut - r.o.z) / uz);
    const dIn = reach((zIn - r.o.z) / uz);
    // Out of the window only through the opening: where the arm out there would cross the frame or
    // the door, it stays in. (Tried on the rig's own parts without keeping them: the arm drawn never
    // sees the trial; and blended by how far through it would be, so nothing flips.)
    this.qFrame.copy(this.handQ);
    let want = dOut;
    if (dOut > dIn + 1e-4) {
      // (The trial turns the hand too: put it back after, or the trial leaks into the frame drawn and
      // the two see-saw from frame to frame.)
      this.qTrial.copy(this.handQ);
      this.yaTrial.copy(this.ya);
      this.trial = true;
      this.place(r, dOut, anchor, f);
      this.trial = false;
      const pen = this.pen;
      this.handQ.copy(this.qTrial);
      this.ya.copy(this.yaTrial);
      want = dOut + (dIn - dOut) * smooth(0, 0.035, pen);
    }
    if (this.depth < 0) this.depth = want;
    // (Eased: in or out along the ray over a fraction of a second, never in one frame.)
    this.depth += (want - this.depth) * Math.min(1, dt * 4);
    // The wind's push and the motion's own offsets (gusts, in the old picture's pixels).
    // (Riding a line or steered, the fingertips stay on their spot: the air shows in the pitch,
    // the bank and the fingers instead.)
    const hold = 1 - 0.85 * Math.max(clamp(o.onLine, 0, 1), o.steer ? 0.6 : 0);
    // (The motion's offsets are in the picture's pixels: as far in metres as a pixel is at this depth.)
    const px = this.depth / 565;
    const push = V().set((this.ox - D[OX] * px) * hold, (this.oy - D[OY] * px) * hold, 0);
    this.place(r, this.depth, anchor, f, push, D[YAW], true);
    this.held = false;
    // ---- Pose every bone ----
    this.pose(D);
    // Out in the air: how far past the window plane the hand is (the palm's middle).
    const palmMid = V().set(0.05, 0, 0).applyQuaternion(this.handQ).add(this.W);
    this.outK = smooth(WIN_Z - 0.01, WIN_Z + 0.07, palmMid.z);
    this.outside = this.outK;
    // Where the anchor really landed.
    this.tipAt = this.toScreen(aw.copy(anchor).applyQuaternion(this.handQ).add(this.W), cam);
    // ...and where it would be without the wind: if that is short of the target, the arm can't reach it.
    this.reachAt = this.toScreen(aw.sub(push), cam);

    // ---- Light ----
    const U = this.mat.uniforms;
    const body = this.root.parent;
    const inv = body ? body.getWorldQuaternion(this.q).invert() : this.q.identity();
    U.uSunDir.value.copy(o.sun.position).sub(o.sun.target.position).normalize().applyQuaternion(inv);
    U.uSunCol.value.copy(o.sun.color).multiplyScalar(o.sun.intensity);
    U.uAmb.value.copy(o.ambient.color).multiplyScalar(o.ambient.intensity);
    U.uEye.value.copy(cam.position);
    U.uNight.value = o.night;
    // The dash and the tablet light the hand as a screen wakes, over a moment, not in one frame (the
    // tablet wakes at once on news: an animal seen, a trip point; at night that stepped the whole hand).
    const now = performance.now();
    const rdt = this.lightT < 0 ? 1 : clamp((now - this.lightT) / 1000, 0, 0.25);
    this.lightT = now;
    const ease = (v: number, to: number, up: number, down: number) => v + (to - v) * Math.min(1, rdt * (to > v ? up : down));
    this.glowS = ease(this.glowS, o.glow, 2, 2);
    this.tabS = ease(this.tabS, o.tab, 1.6, 3);
    U.uGlow.value = this.glowS;
    U.uTab.value = this.tabS;
    this.ms = performance.now() - t0;
  }

  /** In ride mode, only poses that read naturally from behind the hand. */
  private rideSafe(i: HandIntent): HandIntent | undefined {
    const s = i.strength ?? 1;
    switch (i.pose) {
      case 'flat':
      case 'open':
        return i;
      case 'point':
        return { ...i, strength: s * 0.6 };
      case 'wave':
        return { ...i, strength: s * 0.75 };
      case 'palmUp':
        // Only out in the air, the hand low (turning the palm up on a raised arm looks strained).
        return this.outK > 0.6 && this.W.y < 1.16 ? i : { pose: 'flat', aim: i.aim, strength: s };
      default:
        // pinch, fist, grip: a flat hand reads better from back here.
        return { pose: 'flat', aim: i.aim, strength: s };
    }
  }

  private aero(dt: number, o: Hand3DInput, E: typeof env, share: number): void {
    const t = o.t;
    const v = Math.max(0, o.speed);
    const wind = clamp(E.wind, 0, 1);
    const k = this.outK;
    // Gusts: a few incommensurate swells, rougher at speed and in wind.
    const rough = (1.3 + 3.0 * wind) * (0.35 + 0.65 * Math.min(1, share));
    const gv = (0.6 * Math.sin(t * 1.74) + 0.35 * Math.sin(t * 4.91 + 1.3) + 0.2 * Math.sin(t * 8.3 + 2.1) + 0.12 * Math.sin(t * 13.7 + 0.4)) * rough;
    const gh = (Math.sin(t * 0.61) + 0.5 * Math.sin(t * 2.3 + 1)) * (0.6 + 2 * wind);
    const ve = Math.max(0, v + gh * Math.min(1, v / 3));
    const q = 0.6 * ve * ve;
    const alpha = this.th + 0.12 + Math.atan2(gv, Math.max(ve, 2.5));
    const cl = Math.sin(2 * alpha) * (1 - 0.7 * smooth(0.35, 0.6, Math.abs(alpha)));
    const cd = 0.12 + 1.1 * Math.sin(alpha) ** 2;
    const A = 0.011;
    const lift = q * A * cl * k;
    const drag = q * A * cd * k;
    // Holding still (steering, or riding a line) stiffens the arm, but it still drifts.
    const want = 1 + (o.steer ? 0.7 : 0) + clamp(o.onLine, 0, 1) * 1.2;
    this.stiff += (want - this.stiff) * Math.min(1, dt * 3);
    const m = 0.35;
    const ky = 24 * this.stiff;
    const kx = 32 * this.stiff;
    const zeta = 0.26;
    const steps = Math.max(1, Math.ceil(dt * 240));
    const h = dt / steps;
    const I = 0.006;
    const kt = 0.45 * this.stiff;
    const kb = 0.8;
    for (let i = 0; i < steps; i++) {
      this.vyw += ((lift - ky * this.oy - 2 * zeta * Math.sqrt(ky * m) * this.vyw) / m) * h;
      this.oy += this.vyw * h;
      this.vx += ((-drag - kx * this.ox - 2 * zeta * Math.sqrt(kx * m) * this.vx) / m) * h;
      this.ox += this.vx * h;
      // The wrist's pitch: lift ahead of the wrist raises it (the "dolphin"), the child's wrist holds it.
      const torque = lift * 0.045 - kt * this.th - 2 * 0.3 * Math.sqrt(kt * I) * this.thv;
      this.thv += (torque / I) * h;
      this.th += this.thv * h;
      const bt = gv * 0.004 * k * Math.min(1, v / 6) - kb * this.bank - 2 * 0.3 * Math.sqrt(kb * 0.004) * this.bankV;
      this.bankV += (bt / 0.004) * h;
      this.bank += this.bankV * h;
    }
    this.th = clamp(this.th, -0.45, 0.55);
    this.bank = clamp(this.bank, -0.25, 0.25);
    this.wind = [this.ox, this.oy, this.th];
  }

  /**
   * Put the fingertips at depth `d` along the eye's ray `r` (plus the wind's push), and the arm
   * after them: the wrist behind the anchor, the elbow, the hand turned toward `f`. A few rounds,
   * as the hand's turn moves the wrist. Sets `pen` (how far the arm goes through the frame or door).
   */
  private place(r: { o: THREE.Vector3; u: THREE.Vector3 }, d: number, anchor: THREE.Vector3, f: THREE.Vector3, push?: THREE.Vector3, yawCh = 0, keep = false): void {
    const tip = this.T;
    tip.copy(r.o).addScaledVector(r.u, d);
    if (push) tip.add(push);
    const aw = this.anchorC;
    // The wrist behind the hand as it wants to be turned; the elbow; the hand as the wrist can turn it
    // from that forearm; the wrist again behind that hand, and the elbow for it. (Two passes, no
    // loop: nothing here feeds back into the next frame but the elbow's own easing, so the arm
    // can't set itself rocking.)
    aw.copy(anchor).applyQuaternion(this.handWanted());
    this.W.copy(tip).sub(aw);
    this.solveArm();
    this.orientHand(f, yawCh);
    aw.copy(anchor).applyQuaternion(this.handQ);
    this.W.copy(tip).sub(aw);
    this.solveArm(keep);
    this.orientHand(f, yawCh, keep);
    // (That turned the hand again a little: the wrist once more behind it, the elbow turned as it is,
    // so the fingertips land exactly where they were put.)
    aw.copy(anchor).applyQuaternion(this.handQ);
    this.W.copy(tip).sub(aw);
    this.solveArm(false, keep);
    // How far the arm goes through the window frame or the door, if it does.
    const E = this.E;
    this.pen = this.through(this.S, E) + this.through(E, this.W) + this.through(this.W, tip);
    // (The elbow itself out past the glass below the sill: through the door.)
    this.pen += Math.max(0, Math.min(E.z - (WIN_Z - 0.035), this.sillY(E.x) + 0.03 - E.y));
    // (...or only out with the elbow winged up above the shoulder: then the hand stays in.)
    this.pen += Math.max(0, E.y - this.S.y - 0.12);
  }
  private anchorC = V();

  /**
   * The arm from the shoulder to the wrist: two bones and a hinge. The wrist is kept within the arm's
   * length (never straight); the elbow is on the circle the two bones allow, at the turn the forearm
   * can make: of the elbows a right arm can have with the hand turned as it is (the forearm turns
   * PRO_MIN..PRO_MAX from palm-up), the one nearest hanging down and a little out. That is the
   * whole rule, a closed form of the hand's turn and the wrist's place: it can't bend backwards,
   * and it can't jump.
   */
  private solveArm(keep = false, fixed = false): void {
    const S = this.S.copy(SHOULDER);
    const W = this.W;
    const n = this.nC.subVectors(W, S);
    let dist = n.length();
    n.divideScalar(Math.max(1e-6, dist));
    // Reaching far, the shoulder blade slides the shoulder a few centimetres after the hand.
    // (Forward and out, not up: the shoulder slides round the ribs; it doesn't lift.)
    const pro = PROTRACT * smooth(0.8, 1.0 + PROTRACT / (UPPER + FORE), dist / (UPPER + FORE));
    if (pro > 0) {
      S.addScaledVector(this.upC.set(n.x, 0, n.z).normalize(), pro);
      n.subVectors(W, S);
      dist = n.length();
      n.divideScalar(Math.max(1e-6, dist));
    }
    if (keep) this.stretched = dist > (UPPER + FORE) * (EXT + 0.02);
    dist = clamp(dist, Math.abs(UPPER - FORE) + 0.06, (UPPER + FORE) * EXT_MAX);
    W.copy(S).addScaledVector(n, dist);
    // About the shoulder-to-wrist line: 0 up, +π/2 to n × up, π down.
    const up = this.upC.set(0, 1, 0).addScaledVector(n, -n.y);
    if (up.lengthSq() < 1e-6) up.set(-1, 0, 0);
    up.normalize();
    const side = this.sideC.crossVectors(n, up);
    const ca = clamp((UPPER * UPPER + dist * dist - FORE * FORE) / (2 * UPPER * dist), -1, 1);
    const rr = UPPER * Math.sqrt(1 - ca * ca);
    const C = this.cC.copy(S).addScaledVector(n, UPPER * ca);
    const E = this.E;
    const at = (th: number) => E.copy(C).addScaledVector(up, rr * Math.cos(th)).addScaledVector(side, rr * Math.sin(th));
    const wrap = (a: number) => a - Math.PI * 2 * Math.floor((a + Math.PI) / (Math.PI * 2));
    // The forearm's turn an elbow asks, exactly as the rig will draw it: about the forearm, from the
    // back of the hand (backAcross) to the point of the elbow (away from the shoulder across the forearm).
    const fa = this.faC;
    const Y = this.yC;
    const o = this.oC;
    const PRO_MID = (PRO_MIN + PRO_MAX) / 2;
    const pron = () => {
      fa.subVectors(W, E).normalize();
      this.backAcross(fa, Y, this.tau);
      o.subVectors(E, S);
      o.addScaledVector(fa, -o.dot(fa)).normalize();
      const p = Math.atan2(this.xC.crossVectors(Y, o).dot(fa), Y.dot(o));
      return PRO_MID + wrap(p - PRO_MID);
    };
    // Of the elbows a right arm can have with the hand turned as it is (the forearm turned
    // PRO_MIN..PRO_MAX: anything else bends it the wrong way), the one nearest hanging straight down,
    // kept off the door (not below the sill where it's at the glass, the arm out only through the
    // opening), out of the child's face, and not winged up above the shoulder to clear the door
    // (the hand comes in instead).
    let wrong = 0;
    let give = 0;
    const cost = (th: number) => {
      at(th);
      const p = pron();
      // (Past the forearm's turn the hand may roll thumb-up a little to make it up, at a cost.)
      give = clamp(p - PRO_MAX, 0, GIVE);
      wrong = Math.max(0, PRO_MIN - p) + Math.max(0, p - PRO_MAX - GIVE);
      const d = wrap(th - ELBOW_HANG);
      // (Against the door's trim is fine; into it, below the glass, is not.)
      const atDoor = smooth(WIN_Z - 0.06, WIN_Z - 0.02, E.z);
      const door = atDoor * Math.max(0, this.sillY(E.x) + 0.04 - E.y) + this.through(S, E) + this.through(E, W);
      const face = Math.max(0, 0.17 - E.distanceTo(this.eyeC));
      const wing = Math.max(0, E.y - S.y - 0.08);
      // (And the forearm pointing roughly the hand's way: past about 60° the wrist can't follow.)
      const bend = Math.max(0, Math.acos(clamp(fa.dot(this.fDir), -1, 1)) - 1.05);
      // (And near where it was: where two elbows would do about as well, it stays with the one it has
      // rather than see-sawing between them.)
      const stay = this.thS === null || this.trial ? 0 : wrap(th - this.thS);
      return d * d + 2 * stay * stay + 4 * give * give + 6 * bend * bend + 3000 * (door * door + face * face + wing * wing) + (wrong > 0 ? 1e3 + 1e4 * wrong : 0);
    };
    if (fixed && this.thS !== null) {
      // (Only the wrist moved, a little: the same turn of the elbow about the new line.)
      at(this.thS);
      return;
    }
    const N = 48;
    const step = (Math.PI * 2) / N;
    let th = 0;
    let best = Infinity;
    for (let i = 0; i < N; i++) {
      const c = cost(i * step);
      if (c < best) (best = c), (th = i * step);
    }
    // Refined between the neighbours (a parabola through three), so it glides rather than steps.
    const c0 = cost(th - step);
    const c2 = cost(th + step);
    const den = c0 - 2 * best + c2;
    if (den > 1e-9) th += clamp((0.5 * (c0 - c2)) / den, -0.5, 0.5) * step;
    if (keep) {
      // The drawn arm turns its elbow at most so fast, but never into a wrong bend.
      if (this.thS === null) this.thS = th;
      // If the hand's turn has moved the allowed elbows out from under it (turning palm-up, say), the
      // elbow is first carried just as far as it must to stay right (the nearest allowed turn), so it
      // goes round exactly as fast as the hand does and never bends wrong on the way.
      let ths = this.thS;
      cost(ths);
      for (let k = 1; k <= 160 && wrong > 0; k++) {
        const dk = k * 0.01;
        cost(ths + dk);
        if (wrong <= 0) {
          ths += dk;
          break;
        }
        cost(ths - dk);
        if (wrong <= 0) ths -= dk;
      }
      // Then on toward where it would rather be, at most so fast, and only through allowed turns (it
      // stops at the edge rather than stepping over and being pushed back: no dither).
      // (Within a hair of it, it stays put: no shimmer about the spot.)
      const off = wrap(th - ths);
      const go = Math.abs(off) < 0.012 ? 0 : clamp(off, -4 * this.dtC, 4 * this.dtC);
      const steps = Math.max(1, Math.ceil(Math.abs(go) / 0.01));
      let k = 1;
      for (; k <= steps; k++) {
        cost(ths + (go * k) / steps);
        if (wrong > 0) break;
      }
      ths += (go * (k - 1)) / steps;
      this.thS = ths;
      th = this.thS;
    }
    cost(th);
    if (keep) this.give += (give - this.give) * Math.min(1, this.dtC * 8);
    // (As drawn: the hand rolled by its give.)
    this.elbowTurn = pron() - this.give;
  }
  /** How far the hand is rolled thumb-up beyond `tau` to let the elbow hang (radians, 0..GIVE). */
  private give = 0;
  private faC = V();
  private yC = V();
  private oC = V();
  private xC = V();
  private cC = V();
  private eyeC = V();
  private thS: number | null = null;
  /** A trial placement is running (the elbow isn't held to where the drawn one is). */
  private trial = false;
  private dtC = 1 / 60;
  private nC = V();
  private upC = V();
  private sideC = V();
  /** The forearm's turn the drawn elbow asks (radians, PRO_MIN..PRO_MAX: palm-up 0 .. palm-down π). */
  elbowTurn = 0;

  /** The hand's wanted direction this frame (for the elbow's choice). */
  private fDir = new THREE.Vector3(1, 0, 0);

  /** How far (m) the arm passes outside the window opening where it crosses the window's plane: 0 when clear. */
  private pen = 0;
  /**
   * Where segment a-b crosses the window plane, how far that point is outside the opening
   * (the painted window measured onto the plane: the divider post behind, the B-pillar in front,
   * the glass's top edge below, the frame above), with a margin for the arm's thickness. 0: clear
   * (or no crossing).
   */
  private through(a: THREE.Vector3, b: THREE.Vector3): number {
    if ((a.z - WIN_Z) * (b.z - WIN_Z) >= 0) return 0;
    const t = (WIN_Z - a.z) / (b.z - a.z);
    const x = a.x + (b.x - a.x) * t;
    const y = a.y + (b.y - a.y) * t;
    const w = this.win;
    const m = 0.035;
    const xr = w.ra + w.rb * y;
    const xf = w.fa + w.fb * y;
    // (The frame's top is above the picture: nothing reachable crosses it.)
    return Math.max(0, xr + m - x) + Math.max(0, x - (xf - m)) + Math.max(0, this.sillY(x) + 0.026 - y);
  }


  private fa3 = new THREE.Matrix4();
  private qd = new THREE.Quaternion();
  private qe = new THREE.Quaternion();
  /**
   * The back of the hand across the forearm (the forearm's own "up" at the wrist). The hand is turned
   * first about the way it points (`fDir`, near level): up across it, turned by `tau` (0 palm down,
   * π palm up); that, seen across the forearm, is where the back of the hand faces at the wrist (the
   * wrist's bend keeps it in that plane). This holds however steeply the forearm rises, where "up
   * across the forearm" would spin round.
   */
  private backAcross(a: THREE.Vector3, out: THREE.Vector3, tau = this.tau + this.give): THREE.Vector3 {
    const f = this.fDir;
    const D = this.dhC.set(0, 1, 0).addScaledVector(f, -f.y).normalize();
    // (The side first, from the unturned back: turning in place would shrink it with the cosine.)
    const side = this.dhX.crossVectors(f, D);
    D.multiplyScalar(Math.cos(tau)).addScaledVector(side, Math.sin(tau));
    // Seen across the forearm two ways, summed: the back of the hand itself (exact when the wrist only
    // tilts sideways), and the hand's side turned a quarter round the forearm (exact when the wrist
    // only bends up or down). Each fades just where the other holds, so the forearm's turn never spins
    // round when the wrist is bent far (a thumb-up hand on an arm out to the side, say).
    out.copy(D).addScaledVector(a, -a.dot(D));
    const Zh = this.dhZ.crossVectors(f, D);
    Zh.addScaledVector(a, -a.dot(Zh));
    out.add(this.dhX.crossVectors(Zh, a));
    if (out.lengthSq() < 1e-6) out.copy(this.ya.lengthSq() > 0.5 ? this.ya : this.dhC.set(0, 1, 0));
    return out.normalize();
  }
  /** The hand turned as it wants to be, before the wrist's limits: along `fDir`, its back up across it turned by `tau`. */
  private handWanted(): THREE.Quaternion {
    const f = this.fDir;
    const tau = this.tau + this.give;
    const D = this.hwY.set(0, 1, 0).addScaledVector(f, -f.y).normalize();
    const side = this.dhX.crossVectors(f, D);
    D.multiplyScalar(Math.cos(tau)).addScaledVector(side, Math.sin(tau));
    this.m4.makeBasis(f, D, this.hwZ.crossVectors(f, D));
    return this.qWant.setFromRotationMatrix(this.m4);
  }
  private hwY = V();
  private hwZ = V();
  private qWant = new THREE.Quaternion();
  private dhC = V();
  private qTrial = new THREE.Quaternion();
  private qFrame = new THREE.Quaternion();
  private qNew = new THREE.Quaternion();
  private yaTrial = V();
  private dhX = V();
  private dhZ = V();
  /** The back of the hand across the forearm, as last turned. */
  private ya = V();

  /** The wrist's flex and deviation toward `f` (clamped to a child's range), from the forearm turned as the hand is. */
  private orientHand(f: THREE.Vector3, yawCh: number, ease = false): void {
    const a = V().subVectors(this.W, this.E).normalize();
    const Y = this.backAcross(a, V());
    this.ya.copy(Y);
    const Z = V().crossVectors(a, Y);
    // The hand carries on the forearm's rise about halfway (a reaching hand, not a drooping one).
    const fp = Math.asin(clamp(f.y, -1, 1));
    const ap = Math.asin(clamp(a.y, -1, 1));
    const p2 = fp + clamp(ap - fp, -0.6, 0.6) * 0.4;
    const hl = Math.hypot(f.x, f.z) || 1;
    f = V().set((f.x / hl) * Math.cos(p2), Math.sin(p2), (f.z / hl) * Math.cos(p2));
    const fx = f.dot(a);
    const fy = f.dot(Y);
    const fz = f.dot(Z);
    const ext = clamp(Math.atan2(fy, fx), -1.1, 1.0);
    const dev = clamp(Math.atan2(fz, Math.hypot(fx, fy)) + yawCh * 0.9, -0.38, 0.5);
    this.fa3.makeBasis(a, Y, Z);
    const qa = this.q2.setFromRotationMatrix(this.fa3);
    // H = forearm · Ry(-dev) · Rz(ext)
    this.qd.setFromAxisAngle(this.Yax, -dev);
    this.qe.setFromAxisAngle(this.Zax, ext);
    this.qNew.copy(qa).multiply(this.qd).multiply(this.qe);
    // (The hand drawn turns to it quickly but not in one frame: where the wrist reaches its limit the
    // turn it can make may swing, and that should read as a quick turn, not a jump.)
    if (ease) this.handQ.copy(this.qFrame).slerp(this.qNew, Math.min(1, this.dtC * 22));
    else this.handQ.copy(this.qNew);
  }

  private fingerAngles(ch: Float32Array, k: number): [number, number, number, number] {
    const fan = clamp(REST_FAN[k] + ch[FAN + k], -0.5, 0.5);
    const R = REST_FLEX[k];
    const m = clamp(R[0] + ch[FLEX + k * 3], -0.35, 1.6);
    const p = clamp(R[1] + ch[FLEX + k * 3 + 1], -0.05, 1.75);
    // The last joint follows the middle one (they share a tendon).
    const d0 = R[2] + ch[FLEX + k * 3 + 2];
    const dd = clamp(d0 * 0.6 + p * 0.7 * 0.4, -0.12, 1.35);
    return [fan, m, p, dd];
  }
  /** The thumb: swung forward along the index (about the hand's up axis), turned under the palm
   * (opposition, about the hand's long axis), then flexed at its base, knuckle and tip. */
  private thumbAngles(ch: Float32Array): [number, number, number, number, number] {
    const pinch = clamp(ch[PINCH], 0, 1);
    const tuck = clamp(ch[TUCK], 0, 1);
    let a = [0.32 + ch[TFAN] * 0.6, 0.02 + ch[TFAN] * 0.5, 0.06 + ch[TH], 0.12 + ch[TH + 1], 0.1 + ch[TH + 2]];
    // Pinching, the thumb's tip finds the index finger's pad; in a fist it folds across the curled fingers.
    const pull = Math.max(pinch, tuck);
    if (pull > 0.01) {
      const idx = this.fingerChain(ch, 0, null);
      const pad = V().set(idx.x - 0.002, idx.y - 0.0075, idx.z + 0.002);
      const fold = V().set(0.066, -0.026, -0.006);
      const target = fold.lerp(pad, pinch / (pinch + tuck));
      const solved = this.reachThumb(a, target);
      a = a.map((v, i) => v + (solved[i] - v) * pull);
    }
    return [clamp(a[0], -0.2, 1.0), clamp(a[1], -0.1, 1.4), clamp(a[2], -0.2, 0.9), clamp(a[3], -0.1, 1.2), clamp(a[4], -0.2, 1.3)];
  }

  /** A few steps of descent on the thumb's angles so its tip reaches `target` (hand frame). */
  private reachThumb(a0: number[], target: THREE.Vector3): number[] {
    const a = a0.slice();
    const lo = [-0.2, -0.1, -0.2, -0.1, -0.2];
    const hi = [1.0, 1.4, 0.9, 1.2, 1.3];
    const err = (x: number[]) => this.thumbTip(x).distanceToSquared(target);
    let e = err(a);
    for (let it = 0; it < 12; it++) {
      for (let i = 0; i < 5; i++) {
        for (const step of [0.12, -0.12, 0.04, -0.04]) {
          const v = a[i];
          a[i] = clamp(v + step, lo[i], hi[i]);
          const e2 = err(a);
          if (e2 < e) e = e2;
          else a[i] = v;
        }
      }
    }
    return a;
  }
  private thumbTip(a: number[]): THREE.Vector3 {
    const q = this.qX.setFromAxisAngle(this.Xax, -a[1]).clone().multiply(this.qY.setFromAxisAngle(this.Yax, -a[0])).multiply(this.thumbRot).multiply(this.qZ.setFromAxisAngle(this.Zax, -a[2]));
    const p = new THREE.Vector3(...THUMB.cmc);
    for (let j = 0; j < 3; j++) {
      if (j > 0) q.multiply(this.qZ.setFromAxisAngle(this.Zax, -a[2 + j]));
      p.add(V().set(THUMB.len[j], 0, 0).applyQuaternion(q));
    }
    return p;
  }

  private qY = new THREE.Quaternion();
  private qZ = new THREE.Quaternion();
  private Yax = new THREE.Vector3(0, 1, 0);
  private Zax = new THREE.Vector3(0, 0, 1);
  /** Finger k's bones in the hand's frame for a set of channels; returns the tip. */
  private fingerChain(ch: Float32Array, k: number, out: THREE.Matrix4[] | null): THREE.Vector3 {
    const F = FINGERS[k];
    const [fan, a0, a1, a2] = this.fingerAngles(ch, k);
    const q = new THREE.Quaternion().setFromAxisAngle(this.Yax, -fan);
    const p = new THREE.Vector3(...F.mcp);
    const flex = [a0, a1, a2];
    for (let j = 0; j < 3; j++) {
      q.multiply(this.qZ.setFromAxisAngle(this.Zax, -flex[j]));
      if (out) out[j].compose(p, q, ONE);
      p.add(V().set(F.len[j], 0, 0).applyQuaternion(q));
    }
    return p;
  }
  private Xax = new THREE.Vector3(1, 0, 0);
  private qX = new THREE.Quaternion();
  private thumbChain(ch: Float32Array, out: THREE.Matrix4[] | null): THREE.Vector3 {
    const [fwd, opp, f0, f1, f2] = this.thumbAngles(ch);
    const q = this.qX.setFromAxisAngle(this.Xax, -opp).clone().multiply(this.qY.setFromAxisAngle(this.Yax, -fwd)).multiply(this.thumbRot).multiply(this.qZ.setFromAxisAngle(this.Zax, -f0));
    const p = new THREE.Vector3(...THUMB.cmc);
    const fl = [0, f1, f2];
    for (let j = 0; j < 3; j++) {
      if (j > 0) q.multiply(this.qZ.setFromAxisAngle(this.Zax, -fl[j]));
      if (out) out[j].compose(p, q, ONE);
      p.add(V().set(THUMB.len[j], 0, 0).applyQuaternion(q));
    }
    return p;
  }

  /** The base pose's anchor in the hand's frame, blended as the poses blend (as the painted hand did). */
  private anchorLocal(): THREE.Vector3 {
    const M = this.motion;
    const ch = M.base;
    const idx = this.fingerChain(ch, 0, null);
    const th = this.thumbChain(ch, null);
    const out = V();
    let sum = 0;
    for (let i = 0; i < POSES.length; i++) {
      const w = Math.max(0, M.w[i]);
      if (w < 1e-4) continue;
      const p = POSES[i];
      const a = p === 'pinch' ? idx.clone().add(th).multiplyScalar(0.5) : p === 'fist' ? new THREE.Vector3(...FINGERS[0].mcp).add(new THREE.Vector3(0.008, 0, 0)) : idx;
      out.addScaledVector(a, w);
      sum += w;
    }
    return sum > 0 ? out.multiplyScalar(1 / sum) : idx;
  }

  private tmpM = [0, 1, 2].map(() => new THREE.Matrix4());
  private Hm = new THREE.Matrix4();
  /** Every bone's matrix (car space) from the solved arm and the drawn channels. */
  private pose(ch: Float32Array): void {
    const set = (i: number, p: THREE.Vector3, q: THREE.Quaternion) => {
      this.bones[i].matrix.compose(p, q, ONE);
      this.bones[i].matrixWorldNeedsUpdate = true;
    };
    const S = this.S, E = this.E, W = this.W;
    const a = V().subVectors(W, E).normalize();
    // At the elbow the forearm is fixed to the hinge: its back is the point of the elbow (away from the
    // shoulder across the forearm), as in the bind pose (palm down); toward the wrist it turns, a share
    // a bone, to the back of the hand.
    const Ye = V().subVectors(E, S).addScaledVector(a, 0);
    Ye.addScaledVector(a, -Ye.dot(a));
    if (Ye.lengthSq() < 1e-8) Ye.copy(this.ya);
    Ye.normalize().negate();
    const Yw = this.backAcross(a, V());
    const tw = Math.atan2(V().crossVectors(Ye, Yw).dot(a), Ye.dot(Yw));
    // The upper arm: along itself, its back matching the forearm's at the elbow.
    const ua = V().subVectors(E, S).normalize();
    const uy = Ye.clone().addScaledVector(ua, -Ye.dot(ua));
    if (uy.lengthSq() < 1e-6) uy.set(0, 1, 0);
    uy.normalize();
    set(B_UPPER, S, this.q.setFromRotationMatrix(this.m4.makeBasis(ua, uy, V().crossVectors(ua, uy))));
    // The forearm in four bones, each carrying a share of the twist.
    for (let i = 0; i < 4; i++) {
      const Y = Ye.clone().applyAxisAngle(a, (tw * i) / 3);
      set(B_FA + i, E.clone().addScaledVector(a, (FORE * i) / 3), this.q.setFromRotationMatrix(this.m4.makeBasis(a, Y, V().crossVectors(a, Y))));
    }
    set(B_HAND, W, this.handQ);
    const Hm = this.Hm.compose(W, this.handQ, ONE);
    const tmp = this.tmpM;
    const pos = V();
    const rot = new THREE.Quaternion();
    const sc = V();
    for (let k = 0; k < 4; k++) {
      this.fingerChain(ch, k, tmp);
      for (let j = 0; j < 3; j++) {
        tmp[j].premultiply(Hm).decompose(pos, rot, sc);
        set(B_FINGER + k * 3 + j, pos, rot);
      }
    }
    this.thumbChain(ch, tmp);
    for (let j = 0; j < 3; j++) {
      tmp[j].premultiply(Hm).decompose(pos, rot, sc);
      set(B_THUMB + j, pos, rot);
    }
  }

  /** The joints as numbers (for testing). */
  joints() {
    const D = this.motion.draw;
    const r = (v: number) => +v.toFixed(3);
    return {
      shoulder: this.S.toArray().map(r),
      elbow: this.E.toArray().map(r),
      wrist: this.W.toArray().map(r),
      tip: this.T.toArray().map(r),
      twist: r(this.tau),
      fingers: [0, 1, 2, 3].map((k) => this.fingerAngles(D, k).map(r)),
      thumb: this.thumbAngles(D).map(r),
    };
  }

  private eyeW = V();
  /**
   * Seen from outside the car (outside-view.ts), or null for the back seat. Outside, the arm is
   * drawn in the world pass and moved onto the body's open window (`win`: its plane and sill), which
   * sits further out than the painted cabin's window this arm is posed in.
   */
  viewFrom(cam: THREE.Camera | null, win?: { z: number; sill: number; x0: number; x1: number }): void {
    const U = this.mat.uniforms;
    if (!cam || !win) {
      this.root.position.set(0, 0, 0);
      U.uAll.value = 0;
      return;
    }
    const xm = clamp(this.W.x, win.x0 + 0.2, win.x1 - 0.2);
    this.root.position.set(0, win.sill - this.sillY(xm), win.z - WIN_Z);
    U.uAll.value = 1;
    this.root.updateMatrixWorld(true);
    cam.getWorldPosition(this.eyeW);
    U.uEye.value.copy(this.root.worldToLocal(this.eyeW));
  }

  /** Draw the arm into the bound target (the hand pass), with the world's camera. */
  render(renderer: THREE.WebGLRenderer, camera: THREE.Camera): void {
    const keep = camera.layers.mask;
    camera.layers.set(HAND_LAYER);
    this.root.updateMatrixWorld(true);
    renderer.render(this.root, camera);
    camera.layers.mask = keep;
  }
}
