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
import { env } from './env';
import { CRUISE } from './drive';

type Pt = [number, number];
const REF_W = 1344;
const REF_H = 756;

/** Where the fingertips rest in the game (reference coordinates): the hand just out of the window. */
export const REST_TIP: Pt = [800, 375];
/** The hand's pitch at rest (radians, fingers up). */
export const REST_LIFT = 0;
/** Kept for callers: the pitch is passed through as is. */
export const handAngle = (lift: number) => lift;

/** The side window's plane (car z), where inside becomes outside. */
export const WIN_Z = 0.6;
/** The render layer the arm lives on (the world pass leaves it out). */
export const HAND_LAYER = 7;
/** The right shoulder, seated (car coordinates). */
const SHOULDER = new THREE.Vector3(-0.78, 0.975, 0.47);
/** The most the child leans toward the hand (metres). */
const LEAN = 0.26;
const REACH = (UPPER + FORE) * 0.985;
/** Steps between the wanted depth and just inside the glass. */
const LEVELS = 5;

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
  /** 0..1 how far the view has stepped outside the car (outside-view.ts): the arm goes right out into the air. */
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
  private lastTip = new THREE.Vector3(-0.47, 1.13, 0.68);
  private heldTip = V();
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
    this.camInv.copy(cam.matrix).invert();
    this.camP.copy(cam.projectionMatrix);
    this.eyeC.copy(cam.position);
    const dt = this.lastT < 0 ? 1 / 60 : clamp(o.t - this.lastT, 0, 0.1);
    this.lastT = o.t;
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

    // ---- Where the fingertips go: on the eye's ray, as far out as allowed ----
    const r = this.ray(cam, o.tip[0], o.tip[1]);
    const glassMoving = E.window > 0.004;
    const ok = glassMoving || wd > 0.3 ? 0 : clamp(o.outsideK ?? 0, 0, 1);
    // Out past the glass by a hand's length when it's down; well inside when it's coming up.
    const outT = (0.075 + 0.02 * Math.sin(o.t * 0.11)) * (1 - wd) - 0.085 * wd;
    // Down by the sill the hand stays just inside (out there the forearm would have to go through the
    // door to rise to it); higher up it goes out into the air.
    const zCap = WIN_Z - 0.045 + 0.25 * smooth(440, 360, o.tip[1]);
    let zT = Math.min(WIN_Z + outT, zCap);
    if (glassMoving) zT = Math.min(zT, WIN_Z - 0.065);
    const dWant = (zT - r.o.z) / Math.max(0.05, r.u.z);
    // Hand direction: fingers forward, a touch outward, pitched with the line, the pose and the air.
    const pitch = clamp(D[PITCH] + this.th + 0.05, -1.0, 0.9);
    const yaw = 0.06 - 0.12 * wd;
    const f = V().set(Math.cos(pitch) * Math.cos(yaw), Math.sin(pitch), Math.cos(pitch) * Math.sin(yaw));
    this.fDir.copy(f);
    this.tau = clamp(D[ROLL], -0.05, 1.05) * Math.PI + this.bank;
    // The anchor (fingertip, pinch, knuckle...) in the hand's frame, from the base pose.
    const anchor = this.anchorLocal();
    // Depth: the wanted one, or less if the arm can't reach (the tip stays put on screen).
    const tip = this.T;
    const wrist = this.W;
    const aw = V();
    const feasible = (d: number) => {
      tip.copy(r.o).addScaledVector(r.u, d);
      aw.copy(anchor).applyQuaternion(this.handQ);
      wrist.copy(tip).sub(aw);
      // In reach, not above the child's head, not in front of the eyes.
      return wrist.distanceTo(SHOULDER) <= REACH + LEAN && wrist.y < 1.29 && wrist.distanceTo(r.o) > 0.21;
    };
    // Never nearer the eye than a bent arm holds it, nor far inside the car when the window is open.
    const dMin = Math.max(0.33 + 0.04 * smooth(440, 360, o.tip[1]), (WIN_Z - 0.3 - r.o.z) / Math.max(0.05, r.u.z));
    // Coming in for the glass wins over everything: in, whatever the arm has to do.
    const comingIn = glassMoving || wd > 0.3;
    // With the window open, as far along the ray as a comfortably extended arm puts it (about 88% of
    // its reach, the elbow softly bent): the arm then runs from the shoulder, low and to the right
    // below the picture, up to the hand, never folded up beside the child's face. Not more than a
    // forearm's length out of the window.
    let dArm = dWant;
    if (!comingIn) {
      dArm = -1;
      // (Leaning in only for the high ones: low down, the child sits back and the shoulder stays put.)
      const leanAllow = LEAN * 0.75 * clamp((390 - o.tip[1]) / 170, 0, 1);
      for (let di = 1.1; di >= 0.25; di -= 0.015) {
        tip.copy(r.o).addScaledVector(r.u, di);
        aw.copy(anchor).applyQuaternion(this.handQ);
        wrist.copy(tip).sub(aw);
        if (wrist.distanceTo(SHOULDER) <= (UPPER + FORE) * 0.88 + leanAllow && tip.z <= zCap) {
          dArm = di;
          break;
        }
      }
      if (dArm < 0) dArm = dWant;
    }
    let d = comingIn ? dWant : Math.max(dArm, dMin);
    let held = false;
    if (!feasible(d)) {
      // Too far that way: come in along the ray as far as allowed; if no depth will do,
      // the hand stays where it last was and main.ts holds it there (it never leaves the arm).
      let found = -1;
      // Further out first (when the window is open: the hand beside the child's head goes out
      // past the glass rather than up to the face), then in toward the eye.
      const outMax = glassMoving || wd > 0.5 ? 0 : 0.22;
      for (let i = 1; i <= 8 && found < 0 && outMax > 0; i++) {
        const di = d + (outMax * i) / 8 / Math.max(0.3, r.u.z);
        if (feasible(di)) found = di;
      }
      for (let i = 1; i <= 16 && found < 0; i++) {
        const di = d + ((dMin - d) * i) / 16;
        if (feasible(di)) found = di;
      }
      if (found > 0) d = found;
      else if (!comingIn) held = true;
      if (comingIn) d = Math.min(d, dWant);
    }
    // The wind's push and the motion's own offsets (gusts, in the old picture's pixels).
    // (Riding a line or steered, the fingertips stay on their spot: the air shows in the pitch,
    // the bank and the fingers instead.)
    const hold = 1 - 0.85 * Math.max(clamp(o.onLine, 0, 1), o.steer ? 0.6 : 0);
    const push = V().set((this.ox - D[OX] * 0.0009) * hold, (this.oy - D[OY] * 0.0009) * hold, 0);
    if (held) this.heldTip.copy(this.lastTip);
    const solve = (depth: number) => {
      for (let it = 0; it < 5; it++) {
        if (held) tip.copy(this.heldTip).add(push);
        else tip.copy(r.o).addScaledVector(r.u, depth).add(push);
        // Seen from outside: the classic arm out of the car window, the hand surfing the slipstream.
        if (ok > 0) tip.lerp(this.outTip.set(-0.34, this.sillY(-0.34) + 0.11, WIN_Z + 0.34).add(push), ok);
        aw.copy(anchor).applyQuaternion(this.handQ);
        wrist.copy(tip).sub(aw);
        this.solveArm(wd, E.window);
        this.orientHand(f, D[YAW]);
      }
    };
    // How far out along the ray: the wanted depth, unless the arm can't get out to it through the
    // window opening (the hand out by the post behind, say), in which case a step nearer the glass,
    // down to just inside it (the whole arm in the car). The step is kept until a step further out
    // is clear with room to spare (tested on a copy of the rig: the arm drawn never sees the trials),
    // and the depth eases to it, so nothing ever jumps or flips from one frame to the next.
    const dIn = Math.min(d, Math.max(0.2, (WIN_Z - 0.06 - r.o.z) / Math.max(0.05, r.u.z)));
    const mayIn = !held && ok < 0.5 && !comingIn;
    const at = (lv: number) => dIn + (d - dIn) * (1 - lv / LEVELS);
    if (!mayIn) this.level = 0;
    else {
      const trial = (lv: number) => {
        this.save();
        solve(at(lv));
        const p = this.pen;
        this.restore();
        return p;
      };
      while (this.level < LEVELS && trial(this.level) > 0.004) this.level++;
      if (this.level > 0 && (this.probe -= dt) <= 0) {
        this.probe = 0.25;
        if (trial(this.level - 1) < 0.0015) this.level--;
      }
    }
    const want = at(this.level);
    if (this.depth < 0) this.depth = want;
    // (In quickly when the frame is in the way, back out gently.)
    this.depth += (want - this.depth) * Math.min(1, dt * (want < this.depth ? 18 : 5));
    if (glassMoving) this.depth = Math.min(this.depth, d);
    solve(this.depth);
    this.held = held;
    if (held) this.stretched = true;
    else this.lastTip.copy(tip).sub(push), (this.hasLast = true);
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
    U.uGlow.value = o.glow;
    U.uTab.value = o.tab;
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

  /** Shoulder (leaning if it must), elbow by two-bone IK, the wrist kept within reach. */
  private solveArm(wd: number, glass: number): void {
    const S = this.S.copy(SHOULDER);
    const W = this.W;
    const toW = V().subVectors(W, S);
    let dist = toW.length();
    const lean = clamp(dist - REACH, 0, LEAN);
    if (lean > 0) {
      // Leaning toward the hand (kneeling up on the seat for the high ones): forward, out, a little up.
      toW.normalize();
      toW.y = Math.min(toW.y, 0.35);
      S.addScaledVector(toW, lean);
      dist = W.distanceTo(S);
    }
    const n = V().subVectors(W, S).normalize();
    this.stretched = dist > (UPPER + FORE) * 0.999;
    dist = clamp(dist, Math.abs(UPPER - FORE) + 0.02, (UPPER + FORE) * 0.999);
    W.copy(S).addScaledVector(n, dist);
    // The elbow: of the circle of elbows the arm allows, the one that reads as the child's arm
    // from the child's eyes: low in the bottom right of the picture, below the hand (the forearm
    // rises to it), never through the door, and not jumping from frame to frame.
    const ref = Math.abs(n.y) > 0.95 ? V().set(1, 0, 0) : V().set(0, 1, 0);
    const pd = ref.addScaledVector(n, -ref.dot(n)).normalize().negate();
    const qd = V().crossVectors(n, pd);
    const ca = clamp((UPPER * UPPER + dist * dist - FORE * FORE) / (2 * UPPER * dist), -1, 1);
    const sa = Math.sqrt(1 - ca * ca);
    const C = V().copy(S).addScaledVector(n, UPPER * ca);
    const cand = V();
    const sc = V();
    const prev = this.hasE ? this.prevE : null;
    const at = (th: number) => cand.copy(C).addScaledVector(pd, UPPER * sa * Math.cos(th)).addScaledVector(qd, UPPER * sa * Math.sin(th));
    let pen = 0;
    const cost = (th: number) => {
      at(th);
      // Through the door: past the window plane and below the sill.
      pen = Math.max(0, Math.min(cand.z - (WIN_Z - 0.035), this.sillY(cand.x) + 0.03 - cand.y));
      // ...and wherever the upper arm or the forearm crosses the window plane, through the opening.
      pen += this.through(S, cand) + this.through(cand, W);
      // Where it lands on screen: toward the bottom-right corner (or past it).
      sc.copy(cand).applyMatrix4(this.camInv).applyMatrix4(this.camP);
      const behind = sc.z > 1 || sc.z < -1 ? 1 : 0;
      const screen = Math.max(0, 1.1 - sc.x) * 0.5 + Math.max(0, sc.y + 1.05) * 0.9 + behind * 0.3;
      const above = Math.max(0, cand.y - (W.y - 0.04)) * 30;
      // Not in the child's face: the elbow and the middle of the forearm keep away from the eye.
      const eye = this.eyeC;
      const mid = this.midC.copy(cand).add(W).multiplyScalar(0.5);
      const face = Math.max(0, 0.28 - cand.distanceTo(eye)) * 40 + Math.max(0, 0.26 - mid.distanceTo(eye)) * 40;
      // The forearm roughly along the hand (the wrist then bends only a little, as a child's does).
      const fa = this.faC.subVectors(W, cand).normalize();
      const bend = Math.acos(clamp(fa.dot(this.fDir), -1, 1));
      const wristCost = Math.max(0, bend - 0.6) * 1.2;
      // And no jumping: the elbow stays near where it was.
      const jump = prev ? cand.distanceTo(prev) * 10 : 0;
      return screen + above + jump + face + wristCost + pen * 300;
    };
    // The best of a ring of elbows, then refined between its neighbours (a parabola through the
    // three), so the elbow moves smoothly instead of stepping from one sample to the next.
    // Near the last elbow first (the arm moves on from where it was, it doesn't leap to another
    // solution); the whole ring only at the start, or when nothing near is clear of the frame.
    const N = 48;
    const step = (Math.PI * 2) / N;
    let th0 = 0;
    if (prev) {
      const rel = V().subVectors(prev, C);
      th0 = Math.atan2(rel.dot(qd), rel.dot(pd));
    }
    let bt = 0;
    let best = 1e9;
    let bestPen = 1e9;
    const scan = (from: number, to: number, base: number) => {
      for (let i = from; i <= to; i++) {
        const th = base + i * step;
        const c = cost(th);
        if (c < best) (best = c), (bt = th), (bestPen = pen);
      }
    };
    if (prev) scan(-10, 10, th0);
    if (!prev || bestPen > 0.004) scan(0, N - 1, 0);
    const c0 = cost(bt - step);
    const c2 = cost(bt + step);
    const den = c0 - 2 * best + c2;
    const off = den > 1e-9 ? clamp((0.5 * (c0 - c2)) / den, -0.5, 0.5) : 0;
    cost(bt + off * step);
    this.E.copy(cand);
    this.pen = pen;
    // The hand itself (wrist to fingertips) through the opening too.
    this.pen += this.through(W, this.T);
    this.prevE.copy(this.E);
    this.hasE = true;
    void wd;
    void glass;
  }

  private prevTh = 0;
  private faC = V();
  /** The hand's wanted direction this frame (for the elbow's choice). */
  private fDir = new THREE.Vector3(1, 0, 0);

  /** How far (m) the chosen arm passes outside the window opening where it crosses the window's plane: 0 when clear. */
  private pen = 0;
  /** Seconds the hand stays inside the glass, for want of a way out through the opening. */
  private hasLast = false;
  /** How many steps in from the wanted depth (0..LEVELS) the hand is, for want of a way out through the opening. */
  private level = 0;
  private probe = 0;
  /** The rig's state, kept while a trial solve runs. */
  private saved = { T: V(), W: V(), E: V(), S: V(), q: new THREE.Quaternion(), prevE: V(), hasE: false, pen: 0, stretched: false, th: 0 };
  private save(): void {
    const k = this.saved;
    k.T.copy(this.T), k.W.copy(this.W), k.E.copy(this.E), k.S.copy(this.S), k.q.copy(this.handQ), k.prevE.copy(this.prevE);
    k.hasE = this.hasE;
    k.pen = this.pen;
    k.stretched = this.stretched;
    k.th = this.prevTh;
  }
  private restore(): void {
    const k = this.saved;
    this.T.copy(k.T), this.W.copy(k.W), this.E.copy(k.E), this.S.copy(k.S), this.handQ.copy(k.q), this.prevE.copy(k.prevE);
    this.hasE = k.hasE;
    this.pen = k.pen;
    this.stretched = k.stretched;
    this.prevTh = k.th;
  }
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

  private eyeC = V();
  private midC = V();
  private prevE = V();
  private hasE = false;
  private camInv = new THREE.Matrix4();
  private camP = new THREE.Matrix4();

  private fa3 = new THREE.Matrix4();
  private qd = new THREE.Quaternion();
  private qe = new THREE.Quaternion();
  /** The forearm's twist at the wrist, then the wrist's own flex and deviation toward `f` (clamped). */
  private orientHand(f: THREE.Vector3, yawCh: number): void {
    // eslint-disable-next-line no-param-reassign
    const a = V().subVectors(this.W, this.E).normalize();
    const Y = V().set(0, 1, 0).addScaledVector(a, -a.y);
    if (Y.lengthSq() < 1e-6) Y.set(-1, 0, 0);
    Y.normalize().applyAxisAngle(a, this.tau);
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
    // (Eased toward the new turn: the placement and the turn settle together instead of see-sawing.)
    this.qNew.copy(qa).multiply(this.qd).multiply(this.qe);
    this.handQ.slerp(this.qNew, 0.6);
  }
  private qNew = new THREE.Quaternion();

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
    const Y0 = V().set(0, 1, 0).addScaledVector(a, -a.y);
    if (Y0.lengthSq() < 1e-6) Y0.set(-1, 0, 0);
    Y0.normalize();
    // The upper arm: along itself, its back matching the forearm's at the elbow.
    const ua = V().subVectors(E, S).normalize();
    const uy = Y0.clone().addScaledVector(ua, -Y0.dot(ua));
    if (uy.lengthSq() < 1e-6) uy.set(0, 1, 0);
    uy.normalize();
    set(B_UPPER, S, this.q.setFromRotationMatrix(this.m4.makeBasis(ua, uy, V().crossVectors(ua, uy))));
    // The forearm in four bones, each carrying a share of the twist.
    for (let i = 0; i < 4; i++) {
      const Y = Y0.clone().applyAxisAngle(a, (this.tau * i) / 3);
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
  private outTip = V();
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
