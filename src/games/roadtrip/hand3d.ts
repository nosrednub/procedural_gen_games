// The child's arm in 3D: a skinned mesh in the car (hand3d-mesh.ts), lit by the
// scene's own sun and sky (hand3d-mat.ts), posed every frame by a jointed rig.
//
// The rig is held the way a child holds an arm out of a car window (ref/roadtrip/5.webp):
// - the right shoulder fixed by the seat, sliding a few centimetres toward the hand
//   (the child leaning) only when the hand reaches far;
// - the elbow found in closed form by two-bone IK with a fixed pole: it always hangs
//   below the shoulder-to-wrist line, down and a little back toward the child's side.
//   No search, so it can't choose "up", and it moves only as smoothly as the wrist does;
// - joint limits: the elbow bent between 15° and 110°, the upper arm never more than 30°
//   above horizontal. A target past them is clamped (the hand goes to the nearest
//   reachable spot); the pose never breaks;
// - the hand follows the forearm through its own clamped wrist: flexion −20°..+35°
//   (resting a little extended, firm), side bend ±15°, the forearm's roll from palm
//   down to palm up within its range, all smoothed, never flopping;
// - fingers held together with a soft curve, the thumb a little apart.
// HandMotion (hand-motion.ts) decides the joint channels (the poses the game asks for
// through springs, the hand riding the wind, the idle gestures); this maps them onto
// bones within those limits.
//
// Where the hand goes: main.ts gives a point on screen for the fingertips (reference
// coordinates). The tip is put on the eye's ray through that point, as far out as the
// window allows and the arm reaches: past the window plane into the airstream when
// the glass is down, a hand's breadth inside it when the glass is coming up.
//
// Out there the hand is a small wing: lift from its angle of attack and the car's
// speed, drag pushing it back, gusts and turbulence, through a stiff spring (the
// child's arm): the whole hand lifts and gives a little, the wrist barely.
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

/** Where the fingertips rest in the game (reference coordinates): the hand just out of the window, a little below the horizon, the arm low along the door (ref/roadtrip/5.webp). */
export const REST_TIP: Pt = [705, 388];
/** The hand's pitch at rest (radians, fingers up). */
export const REST_LIFT = 0;
/** Kept for callers: the pitch is passed through as is. */
export const handAngle = (lift: number) => lift;

/** The side window's plane (car z), where inside becomes outside: the cabin's own (cabin-geom.ts). */
export const WIN_Z = WINDOW_Z;
/** The render layer the arm lives on (the world pass leaves it out). */
export const HAND_LAYER = 7;
/**
 * The right shoulder (car coordinates): the child sat turned toward the window, the right shoulder
 * by the door (about a shoulder's half-width outboard of the eye, car.ts EYE), the head leaning
 * forward and down over it to look out, so the shoulder is below the eye and a little behind it.
 * The glass is wound down to a lip just above the door (cabin-side.ts GLASS_TOP), so the arm lies
 * low along the door top, the elbow resting on it and the forearm running forward out of the
 * window: seen from the eye it comes in from the bottom right and rises gently to the hand, the
 * forearm at about 27-30° on screen, as in ref/roadtrip/5.webp.
 */
const SHOULDER = new THREE.Vector3(EYE.x - 0.08, EYE.y - 0.16, EYE.z + 0.19);
const DEG = Math.PI / 180;
/** The elbow's bend (0 straight): never locked straight, never folded tight. */
const FLEX_MIN = 15 * DEG;
const FLEX_MAX = 110 * DEG;
/** Shoulder to wrist at those bends (law of cosines). */
const span = (flex: number) => Math.sqrt(UPPER * UPPER + FORE * FORE + 2 * UPPER * FORE * Math.cos(flex));
const D_MAX = span(FLEX_MIN);
const D_MIN = span(FLEX_MAX);
/** How far above the glass's top edge the arm's middle line crosses it (m): the arm resting on the edge. */
const GLASS_CLEAR = 0.024;
/** The elbow's bend out in the air, when the arm can choose: long, a little bent. */
const COMFY = 34 * DEG;
/** How far past the window plane (m) the arm may carry the hand out along the eye's ray: not far, so the forearm runs forward along the door rather than straight out. */
const OUT_MAX = 0.14;
/** Seen from outside the car, how much further out along the ray (m) the hand may go, the arm held longer (COMFY_OUT): out in the air. */
const OUT_FAR = 0.3;
const COMFY_OUT = 16 * DEG;
/** ...and the hand carried this much further out from the door (m, car z), off the eye's ray. */
const PUSH_OUT = 0.16;
/** How far out over the lowered glass (m, past the plane) the elbow may rest, when it is clear above the lip. */
const ELBOW_OUT = 0.06;
/** The upper arm at most this far above horizontal. */
const RISE_MAX = 30 * DEG;
/** How far the shoulder leans toward the hand when it reaches past the arm (m): the child leaning over. */
const LEAN = 0.08;
/**
 * The elbow's pole: where it points, about the shoulder-to-wrist line. Out toward the door, back and
 * down: the elbow rests on the door top below the line, never winged up (the arm out of the window
 * lies along the door, as a child's does).
 */
const POLE = new THREE.Vector3(-0.45, -0.25, 0.85).normalize();
/** Where a hand asked too close to the shoulder is held instead: ahead and toward the window. */
const AHEAD = new THREE.Vector3(0.75, 0.15, 0.6).normalize();
/**
 * How far the elbow swivels off the pole as the palm turns right up (radians): the shoulder rolls
 * the whole arm outward, the elbow dropping and tucking in under the line, so the forearm needn't
 * turn past what a forearm can.
 */
const SWIVEL = 0.85;
/** The wrist: flexion (palm-ward, −) and extension (+), and the side bend either way (radians). */
const W_FLEX = -20 * DEG;
const W_EXT = 35 * DEG;
const W_DEV = 15 * DEG;
/** The wrist at rest: a little extended (the hand tilted up into the wind), firm. */
const W_REST = 8 * DEG;
/** The forearm's roll from palm down (0, fully pronated) to palm up (π, supinated): its range. */
const ROLL_MIN = -0.1;
const ROLL_MAX = 2.9;
/**
 * The forearm's own twist, from the elbow's hinge (0: the back of the hand away from the point of the
 * elbow, fully pronated) to the wrist: a child's pronation and supination, about 180° in all. The
 * hand's roll is held inside it; what the forearm can't give, the shoulder's roll (the swivel) does.
 */
const TW_MIN = -8 * DEG;
const TW_MAX = 178 * DEG;

const SLEEVE = [0x4a7ab0, 0xd86a5a, 0xe8d06a, 0x6aa07a, 0xe8e4dc, 0x8a6ab0];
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
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
/** Clamp with a soft knee: linear in the middle, easing into the limits (so a joint slows before it stops). */
const soft = (v: number, a: number, b: number, k = 0.25) => {
  const m = (b - a) * k;
  if (v > b - m) return b - m * Math.exp(-(v - (b - m)) / m);
  if (v < a + m) return a + m * Math.exp(-(a + m - v) / m);
  return v;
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
  /** 0..1 how far the view has stepped outside the car (outside-view.ts): the same rig, reaching further out. */
  outsideK?: number;
}

// ---- Testing aids: window.__hand ----
const dbg: { intent?: HandIntent | null; tip?: Pt | null; roll?: number } = {};
let current: Hand3D | null = null;
if (typeof window !== 'undefined') {
  (window as unknown as { __hand: unknown }).__hand = {
    /** Force an intent (null forces none); `release()` hands control back to the game. */
    force(i: HandIntent | null) {
      dbg.intent = i;
    },
    release() {
      delete dbg.intent;
      delete dbg.tip;
      delete dbg.roll;
    },
    /** Force the forearm's roll asked (0 palm down .. 1 palm up), or null to hand it back. */
    roll(k: number | null) {
      if (k === null) delete dbg.roll;
      else dbg.roll = k;
    },
    /** Force where the fingertips are asked to go (reference coordinates), or null to hand it back. */
    tip(p: Pt | null) {
      if (p) dbg.tip = p;
      else delete dbg.tip;
    },
    /** Override the weather the hand sees, e.g. `{ window: 1 }`; null to stop. */
    env(o: Partial<typeof env> | null) {
      if (current) current.motion.envOverride = o;
    },
    /** Start an idle gesture: ripple, drum, clench, spread, gust, flex, wave, catch. */
    idle(k: IdleKind) {
      current?.motion.start(k);
    },
    /** Move the shoulder (offsets from the eye, m), for tuning. */
    shoulder(x: number, y: number, z: number, pole?: [number, number, number]) {
      SHOULDER.set(EYE.x + x, EYE.y + y, EYE.z + z);
      if (pole) POLE.set(...pole).normalize();
    },
    /** The rig's measures (degrees, metres): for checking the limits hold. */
    rig() {
      return current?.measures() ?? null;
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
        rig: h.measures(),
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
  /** The arm is at a limit (full stretch, or as high as it goes): the hand can't go further that way. */
  stretched = false;
  /** Kept for callers: the hand always has a place now. */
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
  /** The forearm's roll asked (radians from palm down), before its limits. */
  private tau = 0;
  private lastT = -1;
  // The wrist, as drawn (smoothed): extension, side bend, the forearm's roll; and their rates.
  private wExt = W_REST;
  private wDev = 0;
  private wRoll = 0;
  private wExtV = 0;
  private wDevV = 0;
  private wRollV = 0;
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
  /** 0..1 eased: the outside view's longer reach (update). */
  private reachOut = 0;
  /** How much of the outside view's push out from the door is taken (eased; update). */
  private pushK = 0;
  private stiff = 1;
  private lightT = -1;
  private glowS = 0;
  private tabS = 0;
  private depth = -1;
  private depthV = 0;
  private dtC = 1 / 60;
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
    this.camC = cam;
    if (!this.winReady) this.measure(cam);
    cam.updateMatrix();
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

    // ---- The wind on the hand (a small wing on a firm arm) ----
    this.aero(dt, o, E, share);
    // ---- The wrist: its own model, from the channels, within its limits, smoothed ----
    this.wrist(D, dt);

    // ---- Where the fingertips go: on the eye's ray, as far out as the arm and the window allow ----
    const at = dbg.tip ?? o.tip;
    const r = this.ray(cam, at[0], at[1]);
    // Seen from outside the car (eased with the view), the arm reaches on out along the same ray and
    // then a little further out from the door (PUSH_OUT, below): the forearm over the door's top and
    // the hand out in the wind, not just past the glass's plane. (From the back seat that would read
    // as the arm thrust straight out of the window; from out here, as a child's arm out in the air.)
    const ok = clamp(o.outsideK ?? 0, 0, 1);
    this.reachOut += (ok - this.reachOut) * Math.min(1, dt * 4);
    const ro = this.reachOut * this.reachOut * (3 - 2 * this.reachOut);
    // How much the hand is kept in: the glass up (or on its way), or drawing back for it.
    const inK = Math.max(smooth(0, 0.03, E.window), wd);
    // Out past the glass by a hand's breadth when it's down; a hand's breadth inside it when it's up.
    const outT = 0.08 + 0.015 * Math.sin(o.t * 0.11);
    const zOut = WIN_Z + outT + OUT_FAR * 0.5 * ro + (-0.075 - outT - OUT_FAR * 0.5 * ro) * inK;
    const zIn = WIN_Z - 0.075;
    const uz = Math.max(0.05, r.u.z);
    // The anchor (fingertip, pinch, knuckle...) in the hand's frame, from the base pose.
    const anchor = this.anchorLocal();
    // (The hand as last drawn, for where the wrist goes: the solve below turns it with the forearm.)
    const aw = V().copy(anchor).applyQuaternion(this.handQ);
    // The depths along the ray at which the shoulder (leaning at most LEAN) can hold the wrist:
    // |o + d u - aw - S| <= D_MAX + LEAN, a closed interval [lo, hi] (or none).
    const q = V().copy(r.o).sub(aw).sub(SHOULDER);
    const qu = q.dot(r.u);
    const rho = D_MAX + LEAN * 0.8;
    const disc = qu * qu - q.lengthSq() + rho * rho;
    const dMin = 0.2;
    const reach = (want: number) => {
      if (disc < 0) return Math.max(dMin, -qu); // nowhere on the ray: as near as it gets
      const s = Math.sqrt(disc);
      return clamp(want, Math.max(dMin, -qu - s), Math.max(dMin, -qu + s));
    };
    // Out in the air the arm is held long, nearly straight (as a child holds it out into the wind):
    // the hand as far out along the ray as the arm comfortably goes, a little bent at the elbow,
    // but not out past a forearm's length beyond the glass. (Found on the rig itself, trial
    // placements by bisection: the hand's turn and the glass's edge both move the wrist.)
    const dZ = reach((zOut - r.o.z) / uz);
    let dLong = 0;
    if (inK < 0.99) {
      this.qKeep.copy(this.handQ);
      const rc = span(COMFY + (COMFY_OUT - COMFY) * ro);
      let lo = dZ;
      let hi = Math.max(dZ, (WIN_Z + OUT_MAX + OUT_FAR * ro - r.o.z) / uz);
      this.place(r, hi, anchor, null, false);
      if (this.W.distanceTo(this.S) < rc) lo = hi;
      else
        for (let i = 0; i < 7; i++) {
          const mid = (lo + hi) / 2;
          this.place(r, mid, anchor, null, false);
          if (this.W.distanceTo(this.S) < rc) lo = mid;
          else hi = mid;
        }
      dLong = lo;
      this.handQ.copy(this.qKeep);
    }
    const dOut = Math.max(dZ, dZ + (dLong - dZ) * (1 - inK));
    const dIn = reach((zIn - r.o.z) / uz);
    // Out of the window only through the opening: where the arm out there would cross the frame or
    // the door, it stays in. (Tried without keeping anything: the rig is put back after; blended by
    // how far through it would be, so nothing flips.)
    let want = dOut;
    if (dOut > dIn + 1e-4) {
      this.qKeep.copy(this.handQ);
      this.place(r, dOut, anchor, null, false);
      this.handQ.copy(this.qKeep);
      want = dOut + (dIn - dOut) * smooth(0, 0.035, this.pen);
    }
    if (this.depth < 0) this.depth = want;
    // (Sprung, critically damped: in or out along the ray over a fraction of a second, setting off
    // gently, so the elbow, which moves fastest when the arm is nearly straight, never jumps.)
    {
      const n = Math.max(1, Math.ceil(dt / (1 / 240)));
      const h = dt / n;
      for (let i = 0; i < n; i++) {
        this.depthV += (36 * (want - this.depth) - 12 * this.depthV) * h;
        this.depth += this.depthV * h;
      }
    }
    // The wind's push and the motion's own offsets (gusts, in the old picture's pixels).
    // (Riding a line or steered, the fingertips stay on their spot: the air shows in the wrist
    // and the fingers instead.)
    const hold = 1 - 0.85 * Math.max(clamp(o.onLine, 0, 1), o.steer ? 0.6 : 0);
    // (The motion's offsets are in the picture's pixels: as far in metres as a pixel is at this depth.)
    const px = this.depth / 565;
    const push = V().set((this.ox - D[OX] * px) * hold, (this.oy - D[OY] * px) * hold, 0);
    // (Seen from outside, carried out from the door only as far as the arm still clears the window's
    // opening and the door: where the push would take it through, less, or none; eased, so it never jumps.)
    const pz = PUSH_OUT * ro * (1 - inK);
    let pf = 0;
    if (pz > 1e-4) {
      this.qKeep.copy(this.handQ);
      for (const f of [1, 0.65, 0.35, 0]) {
        pf = f;
        push.z = pz * f;
        this.place(r, this.depth, anchor, push, false);
        if (this.pen < 0.004) break;
      }
      this.handQ.copy(this.qKeep);
    }
    this.pushK += (pf - this.pushK) * Math.min(1, dt * 6);
    push.z = pz * this.pushK;
    this.place(r, this.depth, anchor, push, true);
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
    // (Seen from outside, the hand is off the back seat's ray on purpose: no holding it back for that.)
    if (ro > 1e-3) {
      this.reachAt = [at[0], at[1]];
      this.tipAt = [at[0], at[1]];
    }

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
  private camC: THREE.PerspectiveCamera | null = null;
  private qKeep = new THREE.Quaternion();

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
    const zeta = 0.5;
    const steps = Math.max(1, Math.ceil(dt * 240));
    const h = dt / steps;
    const I = 0.006;
    const kt = 0.9 * this.stiff;
    const kb = 0.8;
    for (let i = 0; i < steps; i++) {
      this.vyw += ((lift - ky * this.oy - 2 * zeta * Math.sqrt(ky * m) * this.vyw) / m) * h;
      this.oy += this.vyw * h;
      this.vx += ((-drag - kx * this.ox - 2 * zeta * Math.sqrt(kx * m) * this.vx) / m) * h;
      this.ox += this.vx * h;
      // The wrist's pitch: lift ahead of the wrist raises it a little; the child's wrist holds it firm.
      const torque = lift * 0.03 - kt * this.th - 2 * 0.95 * Math.sqrt(kt * I) * this.thv;
      this.thv += (torque / I) * h;
      this.th += this.thv * h;
      const bt = gv * 0.002 * k * Math.min(1, v / 6) - kb * this.bank - 2 * 0.8 * Math.sqrt(kb * 0.004) * this.bankV;
      this.bankV += (bt / 0.004) * h;
      this.bank += this.bankV * h;
    }
    this.th = clamp(this.th, -0.1, 0.18);
    this.bank = clamp(this.bank, -0.1, 0.1);
    this.wind = [this.ox, this.oy, this.th];
  }

  /**
   * The wrist and the forearm's roll, as their own small model: targets from the channels (the
   * pose's roll, the line's and the pose's pitch, a wave's swing, the wind's small lift), each
   * eased into its range with a soft knee, then followed by a critically damped spring (firm: it
   * arrives without wobbling). Nothing here hangs or sags.
   */
  private wrist(D: Float32Array, dt: number): void {
    this.tau = clamp(dbg.roll ?? D[ROLL], -0.05, 1.05) * Math.PI + this.bank;
    const roll = soft(this.tau, ROLL_MIN, ROLL_MAX, 0.12);
    // "Fingers up" is extension with the palm down, flexion with it turned up.
    const pitch = D[PITCH] + this.th;
    const ext = soft(W_REST + pitch * Math.cos(clamp(roll, 0, Math.PI)), W_FLEX, W_EXT);
    const dev = soft(D[YAW] * 0.9, -W_DEV, W_DEV, 0.3);
    const n = Math.max(1, Math.ceil(dt / (1 / 240)));
    const h = dt / n;
    for (let i = 0; i < n; i++) {
      // ω 18 for the wrist (quick, firm), 16 for the forearm's roll (a turn of the whole forearm).
      this.wExtV += (324 * (ext - this.wExt) - 36 * this.wExtV) * h;
      this.wExt += this.wExtV * h;
      this.wDevV += (324 * (dev - this.wDev) - 36 * this.wDevV) * h;
      this.wDev += this.wDevV * h;
      this.wRollV += (256 * (roll - this.wRoll) - 32 * this.wRollV) * h;
      this.wRoll += this.wRollV * h;
    }
    this.wExt = clamp(this.wExt, W_FLEX, W_EXT);
    this.wDev = clamp(this.wDev, -W_DEV, W_DEV);
    this.wRoll = clamp(this.wRoll, ROLL_MIN, ROLL_MAX);
  }

  /**
   * Put the fingertips at depth `d` along the eye's ray `r` (plus the wind's push), and the arm
   * after them: the wrist behind the anchor, the elbow, the hand on the forearm. A few rounds, as
   * the forearm's direction turns the hand and so moves the wrist (each round shrinks the miss to
   * about a half; warm-started from the last frame, it's well under a millimetre). Sets `pen`
   * (how far the arm goes through the frame or door).
   */
  private place(r: { o: THREE.Vector3; u: THREE.Vector3 }, d: number, anchor: THREE.Vector3, push: THREE.Vector3 | null, keep: boolean): void {
    const tip = this.T;
    tip.copy(r.o).addScaledVector(r.u, d);
    if (push) tip.add(push);
    const aw = this.anchorC;
    const N = 4;
    for (let i = 0; i < N; i++) {
      aw.copy(anchor).applyQuaternion(this.handQ);
      this.W.copy(tip).sub(aw);
      this.solveArm(keep && i === N - 1);
      this.orientHand();
    }
    // How far the arm goes through the window frame or the door, if it does.
    const E = this.E;
    const got = aw.copy(anchor).applyQuaternion(this.handQ).add(this.W);
    this.pen = this.through(this.S, E) + this.through(E, this.W) + this.through(this.W, got);
    // (The elbow itself out past the glass below the sill: through the door.)
    this.pen += Math.max(0, Math.min(E.z - (WIN_Z - 0.035), this.sillY(E.x) + 0.03 - E.y));
  }
  private anchorC = V();

  /**
   * The arm from the shoulder to the wrist: two bones and a hinge, in closed form.
   * - Reaching past the arm, the child leans: the shoulder slides a few centimetres toward the hand.
   * - The wrist is kept between the elbow's limits (bent 15°..110°).
   * - The elbow lies toward the pole (down, a little back, a touch in) about the shoulder-to-wrist
   *   line, swivelled only a little as the palm turns: always below that line.
   * - The upper arm rises at most RISE_MAX: past that, the wrist comes down about the shoulder.
   * Where a limit moves the wrist, `stretched` says so (main.ts then holds the hand back).
   */
  private solveArm(keep: boolean): void {
    const S = this.S.copy(SHOULDER);
    const W = this.W;
    const n = this.nC.subVectors(W, S);
    let dist = n.length();
    // (The lean follows the reach over a moment: the body moves slower than the arm.)
    const leanTo = LEAN * smooth(D_MAX * 0.85, D_MAX + LEAN, dist);
    if (keep) this.leanS += (leanTo - this.leanS) * Math.min(1, this.dtC * 7);
    const lean = this.leanS;
    if (lean > 1e-6) {
      // (Toward the hand along the seat, and up a little for a high reach: sitting up and over.)
      const h = this.upC.set(n.x, Math.max(0, n.y) * 0.5, n.z).normalize();
      S.addScaledVector(h, lean);
      n.subVectors(W, S);
      dist = n.length();
    }
    n.divideScalar(Math.max(1e-6, dist));
    const raw = dist;
    // Too close to the shoulder to bend that far: the hand is held out ahead instead (forward and
    // toward the window), the nearer it was asked the more so; never flipping about the shoulder.
    if (dist < D_MIN) n.lerp(AHEAD, 1 - dist / D_MIN).normalize();
    // (Easing into full stretch, not stopping at it: nearly straight, the elbow swings far for each
    // millimetre the wrist moves, so the last few centimetres of reach come slower.)
    dist = soft(dist, D_MIN - 0.04, D_MAX, 0.09);
    dist = clamp(dist, D_MIN, D_MAX);
    // (Held short of where it was asked by more than a few millimetres: at a limit.)
    let limited = raw - dist > 0.004 || raw < D_MIN - 0.004;
    const ca = clamp((UPPER * UPPER + dist * dist - FORE * FORE) / (2 * UPPER * dist), -1, 1);
    const sa = Math.sqrt(1 - ca * ca);
    // The swivel: turning the palm up tucks the elbow in toward the child's side a little.
    // (Only once the palm is well past level: a small roll, a wave's, the forearm gives on its own.)
    const sw = SWIVEL * smooth(0.15, 0.95, this.wRoll / Math.PI);
    const E = this.E;
    const elbow = () => {
      W.copy(S).addScaledVector(n, dist);
      const pole = this.pC.copy(POLE).addScaledVector(n, -n.dot(POLE)).normalize();
      const side = this.sideC.crossVectors(n, pole);
      const C = this.cC.copy(S).addScaledVector(n, UPPER * ca);
      const rr = UPPER * sa;
      let phi = sw;
      // The elbow stays in the car, off the door's trim, unless it can rest out over the lowered
      // glass's lip (its circle's centre clear above the lip), and never further out than the wrist
      // (no elbow out of the window with the hand back in the car): where the pole would put it
      // further out, it swivels in just as far as it must.
      const over = WIN_Z - 0.04 + (0.1 + ELBOW_OUT) * smooth(-0.03, 0.03, C.y - this.sillY(C.x) - GLASS_CLEAR);
      const zMax = Math.max(WIN_Z - 0.04, Math.min(over, W.z - 0.01));
      if (C.z + rr * (Math.cos(phi) * pole.z + Math.sin(phi) * side.z) > zMax) {
        // A cos φ + B sin φ = k: the solution nearest the swivel asked.
        const A = rr * pole.z;
        const B = rr * side.z;
        const k = zMax - C.z;
        const R = Math.hypot(A, B);
        if (R > 1e-6) {
          const base = Math.atan2(B, A);
          const off = Math.acos(clamp(k / R, -1, 1));
          const p1 = base + off;
          const p2 = base - off;
          const w = (x: number) => Math.abs(Math.atan2(Math.sin(x - sw), Math.cos(x - sw)));
          phi = w(p1) < w(p2) ? p1 : p2;
          phi = sw + clamp(Math.atan2(Math.sin(phi - sw), Math.cos(phi - sw)), -1.2, 1.2);
        }
      }
      // (Never further round than the door alone ever asked: the elbow stays below the line.)
      phi = clamp(phi, -1.2, 1.42);
      // (As drawn, the swivel turns at most so fast: the elbow glides round rather than jumping when
      // the door starts or stops holding it in.)
      if (keep) phi = this.phiS + clamp(phi - this.phiS, -5 * this.dtC, 5 * this.dtC);
      this.phiC = phi;
      E.copy(C).addScaledVector(pole, rr * Math.cos(phi)).addScaledVector(side, rr * Math.sin(phi));
      return Math.asin(clamp((E.y - S.y) / UPPER, -1, 1));
    };
    const tilt = (de: number) => {
      const e = Math.asin(clamp(n.y, -1, 1)) + de;
      const hl = Math.hypot(n.x, n.z) || 1e-6;
      n.set((n.x / hl) * Math.cos(e), Math.sin(e), (n.z / hl) * Math.cos(e));
    };
    for (let it = 0; it < 8; it++) {
      const rise = elbow();
      if (rise <= RISE_MAX + 1e-4) break;
      // Too high: the wrist comes down about the shoulder (its distance kept) by as much.
      tilt(-(rise - RISE_MAX) * 1.05);
      limited = true;
    }
    elbow();
    if (keep) {
      this.phiS = this.phiC;
      this.stretched = limited;
    }
  }
  /** The shoulder's lean toward the hand (m), as drawn (eased). */
  private leanS = 0;
  private nC = V();
  private cC = V();
  private yeC = V();
  /** The palm-down back's angle off the elbow's (about the forearm), and the forearm's twist as drawn (radians). */
  private offC = 0;
  private twC = 0;
  /** The elbow's swivel as last solved, and as drawn (radians off the pole). */
  private phiC = 0;
  private phiS = 0;
  private upC = V();
  private pC = V();
  private sideC = V();

  /**
   * The hand on the forearm. Palm down is the back of the hand facing away from the point of the
   * elbow (the forearm pronated); the forearm rolls from there by the wrist model's roll; then the
   * wrist's side bend and its extension, as the wrist model has them.
   */
  private orientHand(): void {
    const a = this.aC.subVectors(this.W, this.E).normalize();
    const Yn = this.palmDown(a, this.ynC);
    // The forearm's twist this roll asks (from the elbow's hinge), held inside the forearm's range
    // with a soft knee: past it the hand turns no further (the swivel has already taken what it can).
    const Ye = this.elbowBack(a, this.yeC);
    this.offC = Math.atan2(this.zbC.crossVectors(Ye, Yn).dot(a), Ye.dot(Yn));
    this.twC = soft(this.offC + this.wRoll, TW_MIN, TW_MAX, 0.12);
    const roll = this.twC - this.offC;
    const Zn = this.znC.crossVectors(a, Yn);
    const Y = this.ybC.copy(Yn).multiplyScalar(Math.cos(roll)).addScaledVector(Zn, Math.sin(roll));
    this.fa3.makeBasis(a, Y, this.zbC.crossVectors(a, Y));
    this.q2.setFromRotationMatrix(this.fa3);
    // H = forearm · Ry(-dev) · Rz(ext)
    this.qd.setFromAxisAngle(this.Yax, -this.wDev);
    this.qe.setFromAxisAngle(this.Zax, this.wExt);
    this.handQ.copy(this.q2).multiply(this.qd).multiply(this.qe);
  }
  /**
   * Across forearm `a`: the back of a palm-down hand. Facing the sky (world up across the forearm),
   * as a hand held flat in the wind is; where the forearm is near upright and "up across it" means
   * little, away from the point of the elbow instead (the forearm pronated).
   */
  private palmDown(a: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
    const el = this.elbowBack(a, this.pdC);
    const w = 1 - smooth(0.7, 0.92, Math.abs(a.y));
    out.set(0, 1, 0).addScaledVector(a, -a.y);
    if (out.lengthSq() < 1e-8) return out.copy(el);
    out.normalize().multiplyScalar(w).addScaledVector(el, 1 - w);
    out.addScaledVector(a, -out.dot(a));
    return out.lengthSq() < 1e-10 ? out.copy(el) : out.normalize();
  }
  /** Across forearm `a`: away from the point of the elbow (the back of a pronated hand). */
  private elbowBack(a: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
    out.subVectors(this.E, this.S);
    out.addScaledVector(a, -out.dot(a));
    if (out.lengthSq() < 1e-10) out.set(0, -1, 0).addScaledVector(a, a.y);
    return out.normalize().negate();
  }
  private pdC = V();
  private aC = V();
  private ynC = V();
  private znC = V();
  private ybC = V();
  private zbC = V();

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
    return Math.max(0, xr + m - x) + Math.max(0, x - (xf - m)) + Math.max(0, this.sillY(x) + GLASS_CLEAR - 0.004 - y);
  }

  private fa3 = new THREE.Matrix4();
  private qd = new THREE.Quaternion();
  private qe = new THREE.Quaternion();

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
    // At the elbow the forearm is fixed to the hinge (its back away from the point of the elbow, as in
    // the bind pose); toward the wrist it twists to the back of the hand as turned. The bones all hold
    // the hinge's frame; the skin shader turns each point by its share of the twist (exact, so the
    // skin never thins or ripples). (orientHand measured the twist: the palm-down back's angle off
    // the elbow's, within a quarter turn, plus the roll, held in the forearm's range.)
    const Ye = this.elbowBack(a, V());
    this.mat.uniforms.uTwist.value = this.twC;
    // The upper arm: along itself, its back matching the forearm's at the elbow.
    const ua = V().subVectors(E, S).normalize();
    const uy = Ye.clone().addScaledVector(ua, -Ye.dot(ua));
    if (uy.lengthSq() < 1e-6) uy.set(0, 1, 0);
    uy.normalize();
    set(B_UPPER, S, this.q.setFromRotationMatrix(this.m4.makeBasis(ua, uy, V().crossVectors(ua, uy))));
    // The forearm's four bones, all in the hinge's frame (the twist is the shader's).
    this.q.setFromRotationMatrix(this.m4.makeBasis(a, Ye, V().crossVectors(a, Ye)));
    for (let i = 0; i < 4; i++) set(B_FA + i, E.clone().addScaledVector(a, (FORE * i) / 3), this.q);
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

  /**
   * The rig's measures, for checking its limits hold (degrees and metres):
   * - flex: the elbow's bend (0 straight); rise: the upper arm above horizontal;
   * - below: the elbow's height over the shoulder-to-wrist line (≤ 0: below it), and the same
   *   along the camera's up (on screen);
   * - ext, dev, roll: the wrist and the forearm's roll as drawn;
   * - bend: the angle between the forearm and the hand's palm line; foreScreen: the forearm's slope on
   *   screen (degrees above horizontal, as drawn toward the hand).
   */
  measures() {
    const S = this.S, E = this.E, W = this.W;
    const u = V().subVectors(E, S);
    const f = V().subVectors(W, E);
    const flex = u.angleTo(f) / DEG;
    const rise = Math.asin(clamp(u.y / u.length(), -1, 1)) / DEG;
    const n = V().subVectors(W, S).normalize();
    const off = V().subVectors(E, S).addScaledVector(n, -u.dot(n));
    const cam = this.camC;
    const camUp = cam ? V().set(0, 1, 0).applyQuaternion(cam.quaternion) : V().set(0, 1, 0);
    const hx = V().set(1, 0, 0).applyQuaternion(this.handQ);
    const bend = hx.angleTo(f) / DEG;
    let foreScreen = 0;
    if (cam) {
      const p0 = this.toScreen(V().copy(E).lerp(W, 0.55), cam);
      const p1 = this.toScreen(W, cam);
      foreScreen = Math.atan2(p0[1] - p1[1], p0[0] - p1[0]) / DEG;
    }
    const r = (v: number, k = 1) => +v.toFixed(k);
    return {
      flex: r(flex),
      rise: r(rise),
      below: r(off.y, 4),
      belowScreen: r(off.dot(camUp), 4),
      ext: r(this.wExt / DEG),
      dev: r(this.wDev / DEG),
      roll: r(this.wRoll / DEG),
      twist: r(this.twC / DEG),
      swivel: r(this.phiS / DEG),
      bend: r(bend),
      foreScreen: r(foreScreen),
      lean: r(V().subVectors(S, SHOULDER).length(), 3),
      elbow: E.toArray().map((v) => r(v, 4)),
      limited: this.stretched,
    };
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
    // (The cabin's arm rests on the painted glass's edge; out here the glass is down in the door and
    // the arm rests on the door's top, a little higher than the glass plane's sill: lifted to it.)
    this.root.position.set(0, win.sill - this.sillY(xm) + 0.045, win.z - WIN_Z);
    U.uAll.value = 1;
    this.root.updateMatrixWorld(true);
    cam.getWorldPosition(this.eyeW);
    U.uEye.value.copy(this.root.worldToLocal(this.eyeW));
  }

  private hideTo = 0;
  private fade = 1;
  private fadeAt = -1;
  /**
   * Hide the arm (1, or true) or show it (0, or false), fading over about a quarter second: e.g.
   * while the view is outside the car with the window closed.
   */
  setHidden(k: number | boolean): void {
    this.hideTo = clamp(+k, 0, 1);
  }

  /** Draw the arm into the bound target (the hand pass), with the world's camera. */
  render(renderer: THREE.WebGLRenderer, camera: THREE.Camera): void {
    const now = performance.now();
    const fdt = this.fadeAt < 0 ? 1 : clamp((now - this.fadeAt) / 1000, 0, 0.25);
    this.fadeAt = now;
    this.fade += (1 - this.hideTo - this.fade) * Math.min(1, fdt * 12);
    if (Math.abs(1 - this.hideTo - this.fade) < 0.002) this.fade = 1 - this.hideTo;
    this.mat.uniforms.uFade.value = this.fade;
    if (this.fade <= 0) return;
    const keep = camera.layers.mask;
    camera.layers.set(HAND_LAYER);
    this.root.updateMatrixWorld(true);
    renderer.render(this.root, camera);
    camera.layers.mask = keep;
  }
}
