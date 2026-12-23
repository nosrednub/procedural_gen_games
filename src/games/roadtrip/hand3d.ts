// The child's arm in 3D: a skinned mesh in the car (hand3d-mesh.ts), lit by the
// scene's own sun and sky (hand3d-mat.ts), posed every frame by a jointed rig.
//
// The rig is held the way a child holds an arm out of a car window (ref/roadtrip/5.webp):
// - the body as part of the reach: past a comfortable arm's length the torso leans (forward,
//   back, toward or away from the door, within what a belted child does: leanBody, OUT and IN),
//   eased, the head going with it only in part; with the window down only as far as keeps the
//   shoulder out of the picture. The shoulder also slides a few centimetres toward a far hand;
// - the elbow found in closed form by two-bone IK with a fixed pole, swivelled only as
//   the palm turns or the door demands (the side kept, never flipping), and always held
//   below the shoulder-to-wrist line: a hard limit, so it can't choose "up"; and seen from the eye
//   below that line too (allowedRange), so from the back seat the elbow never crosses to the far side
//   of the arm, which reads as the elbow bending the wrong way;
// - never a broken frame: whatever the solve asks, the elbow moves at most 16.5 mm a
//   frame (the guard), and the target is kept inside the window (REACH);
// - joint limits: the elbow bent between 15° and 110° (140° drawing on the glass), about one
//   hinge shared by the upper arm's and the forearm's bones, the upper arm never more than 60°
//   above horizontal. A target past them is clamped (the hand goes to the nearest
//   reachable spot); the pose never breaks;
// - the wrist held within a child's range on the final pose (wristGuard), the forearm's
//   twist always the hand's as drawn. (hand3d-check.ts: stress tests of all of it.);
// - the hand follows the forearm through its own clamped wrist: flexion −20°..+35°
//   (resting a little extended, firm), side bend ±15°, the forearm's roll from palm
//   down to palm up within its range, all smoothed, never flopping;
// - fingers held together with a soft curve, the thumb a little apart.
// HandMotion (hand-motion.ts) decides the joint channels (the poses the game asks for
// through springs, the hand riding the wind, the idle gestures); this maps them onto
// bones within those limits.
//
// Where the hand goes: main.ts gives a point on screen for the fingertips (reference
// coordinates), kept inside the clean reach (clampTip), followed at a hand's pace. The
// tip is put on the eye's ray through that point, as far out as the
// window allows and the arm reaches: past the window plane into the airstream when
// the glass is down, a hand's breadth inside it when the glass is coming up.
//
// Out there the hand is a small wing (aero): lift from its angle of attack, which the player sets
// (tilt: the leading edge up and it climbs, down and it dives; Ride along surfs by itself), and drag
// that grows with the speed squared and with how square the palm is to the air (palm: turned to the
// wind it is shoved back hard); gusts, a passing vehicle's bow wave, a tunnel's churn and a bridge's
// crosswind (hand-air.ts). All of it through a soft spring, the child's arm: the hand rises, dives and
// is pushed back, the elbow and shoulder giving with it; nothing at a standstill. The fingers flutter
// and spread in strong air and the sleeve ripples (airK).
import * as THREE from 'three';
import type { HandIntent } from './hand-intent';
import { HandMotion, type MotionIn, type IdleKind, PITCH, ROLL, YAW, TFAN, TH, FAN, FLEX, PINCH, OX, OY, TUCK, POSES } from './hand-motion';
import { buildArmGeometry, bindFrames, FINGERS, THUMB, UPPER, FORE, foreSize, NBONES, B_UPPER, B_FA, B_HAND, B_FINGER, B_THUMB } from './hand3d-mesh';
import { inkMaterial, skinMaterial } from './hand3d-mat';
import { LAYOUT } from './interior';
import { GLASS_TOP } from './cabin-side';
import { WINDOW_Z } from './cabin-geom';
import { EYE } from './car';
import { env } from './env';
import { CRUISE } from './drive';
import { Body3D, basisInto, hypot2, type BodyInput } from './body3d';
import { CabinLower } from './cabin-lower';
import { loadBakedArm, compareGeometry } from './arm-bake';
import { CHILD } from './child-body';
import type { AirNow } from './hand-air';
import { HEAD, BODY_NOW } from './head';
import { posture } from './hand-posture';
import { Rest, type RestKind } from './hand-rest';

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
const SHOULDER = new THREE.Vector3(...CHILD.shoulderFromEye).add(EYE);
const DEG = Math.PI / 180;
/** The elbow's bend (0 straight): never locked straight, never folded tight. */
const FLEX_MIN = 15 * DEG;
const FLEX_MAX = 110 * DEG;
/** Shoulder to wrist at those bends (law of cosines). */
const span = (flex: number) => Math.sqrt(UPPER * UPPER + FORE * FORE + 2 * UPPER * FORE * Math.cos(flex));
const D_MAX = span(FLEX_MIN);
const D_MIN = span(FLEX_MAX);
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
/** The door's inner face, in from the glass's plane (m), and its outer skin, out from it. */
const DOOR_IN = 0.04;
const DOOR_OUT = 0.03;
/** The glass's channel (in from the plane, m), and how far below the glass's lip the door's cap is inboard of it. */
const GLASS_IN = 0.012;
const CAP_DROP = 0.015;
/** The door's slabs along z (the door's inner face, the glass's channel, the door's skin), worked out once. */
const Z_DOOR_IN = WIN_Z - DOOR_IN;
const Z_GLASS_IN = WIN_Z - GLASS_IN;
const Z_DOOR_OUT = WIN_Z + DOOR_OUT;
/** How far the arm may press into the glass's lip (m): flesh on the rubber. */
const LIP_GIVE = 0.006;
/** The arm's thickness for clearing the car (m): across, and up and down where it differs. */
const R_UP = 0.042 * CHILD.armGirth;
/** (The sleeve's underside, up and down: it gives where the upper arm lies on the door's top.) */
const R_UP_V = 0.034 * CHILD.armGirth;
const R_ELBOW = 0.034 * CHILD.armGirth;
const R_FORE = 0.03 * CHILD.armGirth;
const R_FORE_V = 0.025 * CHILD.armGirth;
const R_HAND = 0.03;
const R_HAND_V = 0.012;
/** The hand, for clearing the car: a flat hand's length along the palm from the wrist (hand frame, m). */
const HAND_PROXY = new THREE.Vector3(0.13, 0, 0);
/** How quickly the hand turns to follow the forearm and the wrist asked of it (1/s). */
const HAND_TURN = 18;
/** How far the arm may settle into the door's top or the frame, resting there (m: a sleeve and a forearm give), before the hand is drawn in for it. */
const REST_IN = 0.005;
/** How quickly a hand that would be in the door or the frame is drawn back in (m/s). */
const DRAW_IN = 0.45;
/** The most the elbow moves in a frame at 60 fps (m): a quick arm, never a jump. */
const ELBOW_STEP = 0.0165;
/** The most the spot the arm is solved for moves in a frame at 60 fps (reference pixels): a little quicker than the arrows move the hand. */
const AIM_SLEW = 12;
/** While the player's own hand leads it (camera control), the arm keeps up with a real one: the spot moves up to this many times as far a frame, and the wrist and hand turn this many times as fast. */
const LIVE_AIM = 3;
const LIVE_TURN = 2.6;
/** How far ahead of the hand (seconds) the body leans, riding along by itself: about what the body's own spring lags. */
const BODY_LEAD = 0.22;
/** How fast the elbow swivels round the shoulder-to-wrist line at most (radians a second). */
const PHI_RATE = 12;
/** How firmly it swings to where it should be (1/s: critically damped). */
const PHI_W = 18;
/** The elbow at least this far below the shoulder-to-wrist line (m). */
const BELOW_MIN = 0.008;
/** ...and seen from the eye below that line by at least this (the side's measure, hand3d-check.ts eyeSide). */
const SEEN_MIN = 0.03;
/** The most the elbow may swing in toward the child's middle from straight down (radians). */
const IN_MAX = 30 * DEG;
/** How far the air may carry the hand (m): back along the car, and up or down. */
const AIR_BACK = 0.16;
const AIR_UP = 0.13;
/** The wrist's pitch for a full tilt (radians), and for the palm turned square to the wind. */
const TILT_PITCH = 0.42;
const PALM_PITCH = 1.3;
/** The upper arm at most this far above horizontal. */
const RISE_MAX = 60 * DEG;
/** How far the shoulder leans toward the hand when it reaches past the arm (m): the child leaning over. */
const LEAN = 0.04;
/**
 * The elbow's pole: where it points, about the shoulder-to-wrist line. Out toward the door, back and
 * down: the elbow rests on the door top below the line, never winged up (the arm out of the window
 * lies along the door, as a child's does).
 */
const POLE = new THREE.Vector3(-0.45, -0.25, 0.85).normalize();
/**
 * The window up, drawing on the glass beside the seat (eased in with the glass, glassK): the arm
 * folds as an arm does to touch a pane right by the shoulder. The elbow bends further (a child's
 * elbow goes to about 145°), the upper arm may rise more (to the top of the glass), the elbow hangs
 * down by the side, a little in from the shoulder (the pole), with the forearm rising from it to the
 * glass, and the pointing fingertip goes onto the glass itself (touch: its pad's depth in from the
 * plane) instead of a hand's breadth short of it, the hand bent at the wrist to point along the
 * line from low by the side (pivot, from the shoulder) to the fingertip, tipped toward the glass.
 * First of all the child leans, so the arm needn't do it all: the spot asked for on the glass is kept
 * between `near` and `far` (m) from the shoulder by moving the shoulder (the torso leaning forward or
 * back along the seat, toward or away from the door, a little up or down), within bodyMin..bodyMax
 * (car x, y, z), followed by a critically damped spring of rate bodyW, slower than the arm (Hand3D
 * body / lean); the body does the leaning then (lean: the arm's own reach-lean, none). The head rides
 * the torso (head.ts), so the shoulder stays where it is under the eye and the whole lean is taken;
 * (hideShoulder, off: for a view that doesn't move, the lean only as far as keeps the shoulder out of
 * the picture, leaning forward it would come into view below the glass). With the window down none of this applies: the limits above are used exactly as
 * they are and the shoulder is where it always was.
 */
const IN = { flex: 140 * DEG, rise: 65 * DEG, lean: 0, hideShoulder: false, touch: 0.0015, pole: new THREE.Vector3(0.1, -1, -0.25).normalize(), pivot: new THREE.Vector3(0.06, -0.22, -0.05), toward: 0.6, near: 0.36, far: 0.42, bodyMin: new THREE.Vector3(-0.06, -0.14, -0.15), stoop: 0.25, bodyMax: new THREE.Vector3(0.3, 0.1, 0.06), bodyW: 5 };
/**
 * The window down, the body reaches too (Hand3D leanBody): the shoulder kept between `near` and
 * `far` (m) from where the fingertip is asked for, out past the glass, by the torso leaning forward
 * or back along the seat, toward or away from the door, within bodyMin..bodyMax (car x, y, z: the lap
 * belt holds the hips, so the shoulders go forward a good way, back hardly at all). The head hardly
 * follows with the window down (head.ts maxDown): the lean is the shoulder's and the chest's.
 */
const OUT = { near: 0.33, far: 0.42, stoop: 0.7, bodyMin: new THREE.Vector3(-0.05, -0.14, -0.12), bodyMax: new THREE.Vector3(0.24, 0.04, 0.08), bodyW: 8 };
/** How much of the torso's lean the head takes (head.ts moves the eye by it), and the most it takes (m). */
const SWING_FREE = false;
/** With the window down, the most the head goes with a long forward lean (m: eyeReachOf). */
const REACH_EYE = 0.05;
/** How much of the torso's lean eases off as the child looks right down at the feet (sitting back: head.ts lookBack, body3d.ts). */
const SIT_BACK = 1;
const EYE_K = 0.55;
const EYE_LEAN = 0.12;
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
/** ...and let go, the hand hanging over the door (hand-rest.ts). */
const W_HANG = -42 * DEG;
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
/** The wrist's own range, as drawn whatever asks it (wristGuard): a child's, past the rig's comfortable one above. */
const WG_FLEX = -60 * DEG;
const WG_EXT = 55 * DEG;
const WG_DEV = 25 * DEG;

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
/** How the fingers hang when the hand lets go (radians, knuckle to tip): softly curled, more toward the little finger. */
const REST_CURL = [
  [0.22, 0.34, 0.2],
  [0.3, 0.42, 0.24],
  [0.36, 0.48, 0.28],
  [0.4, 0.5, 0.3],
];
/** Where along the door the wrist can rest (car x, m). */
const X_REST = [-0.332, -0.242];
/** How far a resting forearm presses into the door's top (m, negative: skin and rubber give). */
const REST_GIVE = -0.002;
/** Where the pads meet in a pinch, from the index finger's tip (m, the hand's frame). */
const PINCH_AT = [-0.0005, 0.0025, 0.0005];
const ONE = new THREE.Vector3(1, 1, 1);
const POINT = POSES.indexOf('point');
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
/** The shoulder-ball's test points (offsets, in 0.05 m, across the view): flat pairs, so the test makes no arrays. */
const SEEN_OFFS = [0, 0, 0, 1, 1, 0, -1, 0, 0.7, 0.7, -0.7, 0.7];
/** The air's limit on how far it carries the hand: eased into it, never a jump. */
const knee = (x: number, lim: number) => (Math.abs(x) <= lim * 0.6 ? x : Math.sign(x) * (lim - lim * 0.4 * Math.exp(-(Math.abs(x) - lim * 0.6) / (lim * 0.4))));
/** How much of the wind's push the arm is tried with, in turn, where it might go through the frame or the door. */
const FIT_TRIES = [1, 0.5, 0];
const PUSH_TRIES = [1, 0.65, 0.35, 0];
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
/** The depth along the eye's ray (m) the shoulder can hold the wrist at, nearest `want`: disc and qu from the quadratic that update solves. */
function reachAlong(want: number, disc: number, qu: number): number {
  const dMin = 0.2;
  if (disc < 0) return Math.max(dMin, -qu); // nowhere on the ray: as near as it gets
  const s = Math.sqrt(disc);
  return clamp(want, Math.max(dMin, -qu - s), Math.max(dMin, -qu + s));
}
/** A value eased toward `to` over a frame of rdt seconds, faster up (rate `up`) than down. */
function easeTo(v: number, to: number, up: number, down: number, rdt: number): number {
  return v + (to - v) * Math.min(1, rdt * (to > v ? up : down));
}

/**
 * Where the fingertips can be asked to go (reference coordinates): anywhere in the window, about
 * 12 px in from its frame. The arm gets there with the body's help (Hand3D leanBody): the child
 * leans forward for the front of the window, back and in from the door for the back of it. (These
 * were once the spots the arm alone reached cleanly, swept on the rig: a small patch of the window.
 * Where the arm still falls short, main.ts holds the hand where it got to: Hand3D `stretched`.)
 * - REACH_OPEN: the window down: the opening above the lowered glass's lip;
 * - REACH_SHUT: the window up, the child drawing on the glass: the whole pane and the quarter light
 *   behind the post (convex: the post between them is in it; a finger there touches the post).
 */
export const REACH_OPEN: Pt[] = [[562, 84], [578, 47], [607, 24], [640, 12], [1078, 12], [1154, 654], [614, 474]];
export const REACH_SHUT: Pt[] = [[562, 84], [578, 47], [607, 24], [640, 12], [1150, 12], [1332, 192], [1332, 722], [612, 490]];
/** The nearest point of a convex polygon (either winding) to p: p itself when inside. */
function nearestIn(p: Pt, poly: readonly Pt[]): Pt {
  const n = poly.length;
  let area = 0;
  for (let i = 0; i < n; i++) {
    const a = poly[i], b = poly[(i + 1) % n];
    area += a[0] * b[1] - b[0] * a[1];
  }
  const sg = Math.sign(area);
  let inside = true;
  for (let i = 0; i < n && inside; i++) {
    const a = poly[i], b = poly[(i + 1) % n];
    if (sg * ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) < 0) inside = false;
  }
  if (inside) return [p[0], p[1]];
  let best: Pt = [poly[0][0], poly[0][1]];
  let bd = Infinity;
  for (let i = 0; i < n; i++) {
    const a = poly[i], b = poly[(i + 1) % n];
    const ex = b[0] - a[0], ey = b[1] - a[1];
    const t = clamp(((p[0] - a[0]) * ex + (p[1] - a[1]) * ey) / (ex * ex + ey * ey || 1), 0, 1);
    const x = a[0] + ex * t, y = a[1] + ey * t;
    const d = (x - p[0]) ** 2 + (y - p[1]) ** 2;
    if (d < bd) (bd = d), (best = [x, y]);
  }
  return best;
}
/**
 * The nearest spot to p in the window as it is: within REACH_OPEN with the window down, as far into
 * REACH_SHUT as the window is up or the hand kept in (`shut`, `glass`, 0..1). Moves smoothly with p
 * and the window (each step is the nearest point of a convex region). (`up`, the palm turned up, no
 * longer narrows it: kept for callers.)
 */
export function clampTip(p: Pt, shut = 0, _up = 0, glass = 0): Pt {
  const a = nearestIn(p, REACH_OPEN);
  const k = clamp(Math.max(shut, glass), 0, 1);
  if (k <= 0) return a;
  const b = nearestIn(p, REACH_SHUT);
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
}
/** Whether p is inside REACH_SHUT by at least `inset` (reference px): for planning drawings on the glass. */
export function inShutReach(p: readonly number[], inset = 0): boolean {
  const poly = REACH_SHUT;
  const n = poly.length;
  let area = 0;
  for (let i = 0; i < n; i++) area += poly[i][0] * poly[(i + 1) % n][1] - poly[(i + 1) % n][0] * poly[i][1];
  const sg = Math.sign(area);
  for (let i = 0; i < n; i++) {
    const a = poly[i], b = poly[(i + 1) % n];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    if ((sg * ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]))) / len < inset) return false;
  }
  return true;
}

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
  /** The eye as it is now, the head moved (head.ts, car.view): the light's view direction. The rig is solved through `camera`, the rest eye. */
  view?: THREE.PerspectiveCamera;
  /** 0..1 how far the view has stepped outside the car (outside-view.ts): the same rig, reaching further out. */
  outsideK?: number;
  /** The hand tilted into the air: −1 its leading edge right down (it dives) .. 1 right up (it climbs): the player's (Q / E, a finger's speed) or Ride along's own surfing. */
  tilt?: number;
  /** 0..1 the palm turned square to the wind (F): it catches the air and is shoved back. */
  palm?: number;
  /** The air round the car beyond its speed and the weather (hand-air.ts): a vehicle's bow wave, a tunnel, a bridge. */
  air?: AirNow;
  /** Nothing to reach for (riding along by itself: no line, no sight, nothing within touch): the arm may come down to rest on the door (hand-rest.ts). */
  free?: boolean;
  /** The player's own hand on camera (cam-input.ts), laid over the hand's motion. */
  live?: MotionIn['live'];
}

// ---- Testing aids: window.__hand ----
const dbg: { intent?: HandIntent | null; tip?: Pt | null; roll?: number; raw?: boolean } = {};
let current: Hand3D | null = null;
if (typeof window !== 'undefined') {
  (window as unknown as { __hand: unknown }).__hand = {
    /** Compare the baked arm with one sculpted now: [] when it is within the bake's tolerance (arm-bake.ts). */
    async checkBake() {
      const baked = await loadBakedArm();
      if (!baked) return ['no bake'];
      return compareGeometry(baked, buildArmGeometry().geometry).diffs;
    },
    /** The same comparison with the largest error of each attribute (positions in m, normals in degrees). */
    async bakeErrors() {
      const baked = await loadBakedArm();
      if (!baked) return null;
      return compareGeometry(baked, buildArmGeometry().geometry);
    },
    /** Force an intent (null forces none); `release()` hands control back to the game. */
    force(i: HandIntent | null) {
      dbg.intent = i;
    },
    release() {
      delete dbg.intent;
      delete dbg.tip;
      delete dbg.roll;
      delete dbg.raw;
      if (current) current.rest.force = null;
    },
    /** Rest the arm on the door this way ('hang', 'top', 'chin'), keep it up (false), or null to hand it back. */
    rest(k: RestKind | false | null) {
      if (current) current.rest.force = k;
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
    /** Let the forced tip go anywhere (true), not only where the arm reaches cleanly: for sweeping the reach. */
    raw(on: boolean) {
      dbg.raw = on;
    },
    /** The nearest spot the arm reaches cleanly (as the game clamps the hand's target), and the regions. */
    clampTip(p: Pt) {
      return current ? current.clampTip(p) : clampTip(p);
    },
    reach: { open: REACH_OPEN, shut: REACH_SHUT },
    /** Tune the window-up drawing posture (IN): flex, rise (degrees), lean, touch (m), pole. */
    inPose(o: { flex?: number; rise?: number; lean?: number; touch?: number; pole?: [number, number, number]; pivot?: [number, number, number]; toward?: number; near?: number; far?: number; bodyW?: number; stoop?: number; bodyMin?: [number, number, number]; bodyMax?: [number, number, number]; hideShoulder?: boolean }) {
      if (o.hideShoulder !== undefined) IN.hideShoulder = o.hideShoulder;
      if (o.flex !== undefined) IN.flex = o.flex * DEG;
      if (o.rise !== undefined) IN.rise = o.rise * DEG;
      if (o.lean !== undefined) IN.lean = o.lean;
      if (o.touch !== undefined) IN.touch = o.touch;
      if (o.pole) IN.pole.set(...o.pole).normalize();
      if (o.pivot) IN.pivot.set(...o.pivot);
      if (o.toward !== undefined) IN.toward = o.toward;
      if (o.near !== undefined) IN.near = o.near;
      if (o.far !== undefined) IN.far = o.far;
      if (o.bodyW !== undefined) IN.bodyW = o.bodyW;
      if (o.stoop !== undefined) IN.stoop = o.stoop;
      if (o.bodyMin) IN.bodyMin.set(...o.bodyMin);
      if (o.bodyMax) IN.bodyMax.set(...o.bodyMax);
      return { ...IN, flex: IN.flex / DEG, rise: IN.rise / DEG, pole: IN.pole.toArray() };
    },
    /** Tune the window-down body reach (OUT): near, far, stoop, and the turn toward the rear (rearFrom, rearTo, rearBack, rearIn). */
    outPose(o: Partial<Record<'near' | 'far' | 'stoop' | 'rearFrom' | 'rearTo' | 'rearBack' | 'rearIn', number>>) {
      Object.assign(OUT, o);
      return { ...OUT };
    },
    /** Override the weather the hand sees, e.g. `{ window: 1 }`; null to stop. */
    env(o: Partial<typeof env> | null) {
      if (current) current.motion.envOverride = o;
    },
    /** Start a fidget now (hand-motion.ts IDLE_LEN has their names: ripple, dolphin, walk, tap, stretch...). */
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
        baked: h.baked,
        bakeMs: Math.round(Hand3D.bakeMs),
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
    /** Testing aids (hand3d-check.ts): a randomized stress of the joints, the reach's coverage of the window, close-up pictures. */
    async stress(n = 4000, seed = 1, o: { tilt?: boolean } = {}) {
      return current && (await import('./hand3d-check')).stress(current, n, seed, o);
    },
    async coverage(o: { step?: number; tol?: number } = {}) {
      return current && (await import('./hand3d-check')).coverage(current, o);
    },
    async sweep(from: Pt, to: Pt, o: { speed?: number; window?: number; hold?: number } = {}) {
      return current && (await import('./hand3d-check')).sweep(current, from, to, o);
    },
    async figure(view: 'side' | 'top', o: { window?: number; tip?: Pt; pose?: string } = {}) {
      return current && (await import('./hand3d-check')).figure(current, view, o);
    },
    async penCheck(spots: Pt[]) {
      return current && (await import('./hand3d-check')).penCheck(current, spots);
    },
    async shot(o: { pose?: string; view?: string; w?: number; h?: number; tip?: Pt; window?: number; roll?: number } = {}) {
      return current && (await import('./hand3d-check')).shot(current, o);
    },
    /** How the thumb and the fingers meet, as drawn (hand3d-check.ts). */
    async grasp() {
      return current && (await import('./hand3d-check')).grasp(current);
    },
    async elbowAt(o: { pose?: string; tip?: Pt; window?: number; roll?: number; frames?: number; raw?: boolean }) {
      return current && (await import('./hand3d-check')).elbowAt(current, o);
    },
  };
}

export class Hand3D {
  /** In car space: add it to the car's body (which the camera rides in). */
  readonly root = new THREE.Group();
  /** The child's legs, torso and belt (body3d.ts), and the lower cabin below the painting (cabin-lower.ts). */
  readonly body3d: Body3D;
  readonly lower: CabinLower;
  readonly motion = new HandMotion();
  /** The arm let down to rest on the door (hand-rest.ts). */
  readonly rest: Rest;
  /** 0..1 how far down on the door it is. */
  get restK(): number {
    return this.rest.arm;
  }
  readonly mesh: THREE.SkinnedMesh<THREE.BufferGeometry, THREE.Material[]>;
  readonly mat: THREE.ShaderMaterial;
  /** Where the fingertips (the pose's anchor) really are on screen (reference coordinates). */
  tipAt: Pt = [REST_TIP[0], REST_TIP[1]];
  /** Where a stroke on the fogged glass goes (reference coordinates): the glass just behind the fingertip, as seen now. */
  penAt: Pt = [REST_TIP[0], REST_TIP[1]];
  private penC = V();
  /** 0 the hand in the car .. 1 out in the air. */
  outside = 0;
  /** Where the fingertips are held, the wind's push aside (short of the target when out of reach). */
  reachAt: Pt = [REST_TIP[0], REST_TIP[1]];
  /** The arm is at a limit (full stretch, or as high as it goes): the hand can't go further that way. */
  stretched = false;
  /** The wind's and the gestures' push on the fingertips this frame (car space, m): where they are, less this, is where the arm put them. */
  readonly pushAt = new THREE.Vector3();
  /** Kept for callers: the hand always has a place now. */
  held = false;
  /** Milliseconds the last update took, and the one-off build (sculpting the arm, or taking the baked one). */
  ms = 0;
  buildMs = 0;
  /** The arm came from the bake (Hand3D.preload), not sculpted here. */
  baked = false;
  /** Milliseconds the bake took to fetch and unpack (in Hand3D.preload; it runs alongside other work). */
  static bakeMs = 0;
  private static bakedGeo: THREE.BufferGeometry | null = null;

  /**
   * Fetch the arm's mesh baked at build time (arm-bake.ts). Await it before `new Hand3D` to skip
   * sculpting the arm there; without it, or if the bake is missing, the constructor sculpts it.
   */
  static async preload(): Promise<void> {
    const t0 = performance.now();
    const geo = await loadBakedArm();
    Hand3D.bakeMs = performance.now() - t0;
    if (geo) Hand3D.bakedGeo = geo;
  }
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
  /** Where the arm is solved for (reference coordinates): the target, followed at a hand's pace. */
  private aim: Pt = [-1e4, 0];
  /** 0..1 how far the hand is kept in the car (the window up or coming up): the reach is then REACH_SHUT's. */
  private shutK = 0;
  /** The nearest spot to p the arm reaches cleanly now (reference coordinates): main.ts keeps the hand's target there. */
  clampTip(p: Pt): Pt {
    return clampTip(p, this.shutK, this.upK, this.glassG);
  }
  /** 0..1 the window up and the arm in its drawing posture (IN): eased linearly as the glass goes up or down, and as used (smoothed). */
  private glassK = 0;
  glassG = 0;
  /** 0..1 the pointing finger on the glass itself (the window up): eased. */
  private touchK = 0;
  /** This frame's limits: the window-down ones, toward IN's as glassG (exactly the window-down ones at 0). */
  private dMin = D_MIN;
  private riseMax = RISE_MAX;
  private leanMax = LEAN;
  private poleV = POLE.clone();
  /** 0..1 how far the reach is REACH_UP's: at once as the palm turns up, slowly back (the tucked elbow comes out first). */
  private upK = 0;
  /** How much of the way to the solved pose the guard let the arm go this frame (1: all of it). */
  guardK = 1;
  private depthV = 0;
  private dtC = 1 / 60;
  // Scratch.
  private m4 = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private q2 = new THREE.Quaternion();
  private thumbRot: THREE.Quaternion;

  constructor(seed: number) {
    current = this;
    this.rest = new Rest(Math.abs(seed));
    const t0 = performance.now();
    // (The baked mesh is used once: another Hand3D sculpts its own.)
    const geometry = Hand3D.bakedGeo ?? buildArmGeometry().geometry;
    this.baked = Hand3D.bakedGeo !== null;
    Hand3D.bakedGeo = null;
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
    this.mesh = new THREE.SkinnedMesh(geometry, [this.mat, inkMaterial(this.mat)]);
    this.mesh.frustumCulled = false;
    this.root.add(this.mesh);
    this.mesh.bind(new THREE.Skeleton(this.bones, inverses), new THREE.Matrix4());
    // The rest of the child (the legs, the torso, the belt) and the lower cabin, drawn in the same pass.
    this.body3d = new Body3D(seed, this.mat.uniforms);
    this.lower = new CabinLower(this.mat.uniforms);
    this.root.add(this.body3d.root, this.lower.mesh);
    this.root.traverse((o) => o.layers.set(HAND_LAYER));
    this.thumbRot = new THREE.Quaternion().setFromRotationMatrix(frames[B_THUMB]);
    this.S.copy(SHOULDER);
    this.handQ.identity();
    this.bodyIn = { t: 0, lean: this.lean, shoulder: SHOULDER, body: this.body, view: null };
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
  private tsV = V();
  /** The eye's move from rest that the rig aims from (car space, m): the head's, with the window down (none as it comes up). */
  private eyeOff = V();
  /** The depth the arm was held long at last frame (m along the ray): where the next search starts. */
  private dLongPrev = -1;
  private eyeV = V();
  private eyeTo = V();
  private eyeD = V();
  private rayU = V();
  private rayR = { o: this.rayO, u: this.rayU };
  /** The eye's ray through a point of the picture (reference coordinates), in car space. */
  private ray(cam: THREE.PerspectiveCamera, x: number, y: number) {
    const u = this.rayU.set((x / REF_W) * 2 - 1, 1 - (y / REF_H) * 2, 0.5).applyMatrix4(cam.projectionMatrixInverse);
    u.applyMatrix4(cam.matrix).sub(cam.position).normalize();
    // (The window down, from the eye where the head has gone, looking the rest eye's way: the hand is
    // put where the far line it rides is seen from there, whatever the lean has moved the head.)
    this.rayO.copy(cam.position).add(this.eyeOff);
    return this.rayR;
  }
  /** Car space → reference coordinates (as seen from the moved eye with the window down, eyeOff). */
  private toScreen(p: THREE.Vector3, cam: THREE.PerspectiveCamera): Pt {
    const v = this.tsV.copy(p).sub(this.eyeOff).applyMatrix4(this.m4.copy(cam.matrix).invert()).applyMatrix4(cam.projectionMatrix);
    return [((v.x + 1) / 2) * REF_W, ((1 - v.y) / 2) * REF_H];
  }
  private sillY(x: number): number {
    return this.win.sc + this.win.sd * x;
  }

  /** The last input (the testing aids, hand3d-check.ts, step the rig with it). */
  lastIn: Hand3DInput | null = null;
  /** The renderer the arm was last drawn with (for the testing aids' close-ups). */
  rend: THREE.WebGLRenderer | null = null;

  /** This frame's work: trial placements, two-bone solves, swivel costs (for profiling: hand3d-check.ts stress). */
  readonly work = { place: 0, solve: 0, cost: 0 };
  /** What the hand's motion is told each frame (one object, filled in again: the motion keeps none of it). */
  private motionIn: MotionIn = { t: 0, speed: 0, vy: 0, onLine: 0, pitch: 0 };
  /** What the body is told each frame, likewise. */
  private bodyIn!: BodyInput;
  // Scratch for update.
  private uAw = V();
  private uQ = V();
  private uPush = V();
  private uPal = V();
  update(o: Hand3DInput): void {
    const t0 = performance.now();
    this.work.place = this.work.solve = this.work.cost = 0;
    this.lastIn = o;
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
    const mi = this.motionIn;
    mi.t = o.t;
    mi.speed = share * (0.25 + 0.75 * this.outK);
    mi.vy = o.vy;
    mi.onLine = o.onLine;
    mi.pitch = o.lift;
    mi.steer = o.steer;
    mi.intent = intent;
    mi.live = o.live;
    this.liveK = o.live ? clamp(o.live.k, 0, 1) : 0;
    mi.rest = this.rest.hand;
    mi.restKind = this.rest.kind;
    mi.restX = this.rest.x;
    mi.mood = BODY_NOW;
    this.motion.update(mi);
    const M = this.motion;
    const D = M.draw;
    const wd = clamp(M.withdraw, 0, 1);
    // ---- The window up: the arm's drawing posture, eased in as the glass closes (out as it opens) ----
    {
      const to = smooth(0.6, 0.95, E.window);
      const k = this.glassK;
      // (On the first frame, as it stands: the page may open with the window already up.)
      this.glassK = !this.gOK ? to : to > k ? Math.min(to, k + dt * 1.5) : Math.max(to, k - dt * 1.5);
      const g = (this.glassG = smooth(0, 1, this.glassK));
      if (g > 0) {
        this.dMin = D_MIN + (span(IN.flex) - D_MIN) * g;
        this.riseMax = RISE_MAX + (IN.rise - RISE_MAX) * g;
        this.leanMax = LEAN + (IN.lean - LEAN) * g;
        this.poleV.lerpVectors(POLE, IN.pole, g).normalize();
      } else {
        this.dMin = D_MIN;
        this.riseMax = RISE_MAX;
        this.leanMax = LEAN;
        this.poleV.copy(POLE);
      }
      // (Pointing at all firmly, ride mode's softer point too, the finger goes to the glass.)
      // (As the pole turns with the glass, the elbow stays where it is: its swivel, as drawn, measured
      // again about the new pole. It then swings round toward the new pole at the swivel's own pace.)
      if (g !== this.gPrevG && this.gOK) this.rePhi();
      this.gPrevG = g;
      const tt = g * smooth(0.2, 0.55, M.w[POINT]);
      this.touchK = tt > this.touchK ? Math.min(tt, this.touchK + dt * 3) : Math.max(tt, this.touchK - dt * 3);
    }

    // ---- The wind on the hand (a small wing on a soft arm) ----
    this.aero(dt, o, E, share);
    // In strong air the fingers spread a little and flutter, the little finger most (drawn only: the
    // pose's anchor, from the base channels, stays where it is).
    {
      const a = this.airK;
      if (a > 0.01) {
        for (let k = 0; k < 4; k++) {
          const f = Math.sin(o.t * (23 + k * 4.1) + k * 1.9) * 0.6 + Math.sin(o.t * (37 + k * 5.3) + k) * 0.4;
          D[FAN + k] += a * (0.05 * (k - 1.2) + 0.03 * f);
          D[FLEX + k * 3 + 1] += a * 0.05 * f * (0.6 + 0.2 * k);
          D[FLEX + k * 3 + 2] += a * 0.07 * f * (0.6 + 0.2 * k);
        }
        D[TFAN] -= a * 0.06;
      }
      // The sleeve ripples in the air coming in at the window (hand3d-mat.ts).
      this.mat.uniforms.uFlap.value = a;
      this.mat.uniforms.uTime.value = o.t;
    }
    this.restHand(o, dt, intent, E, wd, D);
    // ---- The wrist: its own model, from the channels, within its limits, smoothed ----
    this.wrist(D, dt);

    // ---- Where the fingertips go: on the eye's ray, as far out as the arm and the window allow ----
    // (Only where the arm reaches cleanly, whoever asks: main.ts stops the arrows there too.)
    const asked = dbg.tip ?? o.tip;
    const at = dbg.raw ? asked : this.clampTip(asked);
    // (Followed at most AIM_SLEW a frame: wherever the target jumps to, the arm is solved for a spot
    // near the one it has, so the guard below always has a whole pose close by to go to.)
    const aim = this.aim;
    if (aim[0] < -1e3) (aim[0] = at[0]), (aim[1] = at[1]);
    {
      const dx = at[0] - aim[0];
      const dy = at[1] - aim[1];
      const k = Math.min(1, (AIM_SLEW * (1 + (LIVE_AIM - 1) * this.liveK) * dt * 60) / Math.max(1e-6, hypot2(dx, dy)));
      aim[0] += dx * k;
      aim[1] += dy * k;
    }
    // (The eye's lean for the front corner, followed as head.ts follows it, by the same spring: only that
    // part of the head's move, not a glance down at the lap or a fidget in the seat.)
    {
      const w = HEAD.w;
      const n = Math.max(1, Math.ceil(dt / (1 / 240)));
      const h = dt / n;
      const to = this.eyeTo.copy(this.reachEye).multiplyScalar(HEAD.maxReach > 0 ? Math.min(1, HEAD.maxReach / Math.max(1e-6, this.reachEye.length())) : 0);
      for (let i = 0; i < n; i++) {
        this.eyeV.addScaledVector(this.eyeD.subVectors(to, this.eyeOff), w * w * h).addScaledVector(this.eyeV, -2 * w * h);
        this.eyeOff.addScaledVector(this.eyeV, h);
      }
    }
    const r = this.ray(cam, aim[0], aim[1]);
    // (A fidget that carries the whole hand, a dive or a stretch, is the shoulder's work too: it goes along.)
    const own = o.auto && !o.steer && !((o.live?.k ?? 0) > 0);
    const gx = own ? D[OX] * (1 - 0.85 * this.lineK) : 0;
    const gy = own ? D[OY] * (1 - 0.85 * this.lineK) : 0;
    // (The body leads: riding along by itself, the child leans for where the hand is on its way to, a moment ahead of it,
    // and the hand arrives last. Steered or on camera the body goes with the hand, as it did.)
    {
      const at0 = this.leadAt;
      const k = own && dt > 1e-4 ? Math.min(1, dt * 6) : 0;
      const vx = k > 0 && at0[0] > -1e3 ? clamp((at[0] + gx - at0[0]) / dt, -500, 500) : 0;
      const vy = k > 0 && at0[0] > -1e3 ? clamp((at[1] + gy - at0[1]) / dt, -500, 500) : 0;
      at0[0] = at[0] + gx;
      at0[1] = at[1] + gy;
      const ease = k > 0 ? k : Math.min(1, dt * 12);
      this.leadV[0] += (vx - this.leadV[0]) * ease;
      this.leadV[1] += (vy - this.leadV[1]) * ease;
    }
    posture(aim[0], aim[1], this.postureC);
    posture(aim[0] + gx + this.leadV[0] * BODY_LEAD, aim[1] + gy + this.leadV[1] * BODY_LEAD, this.leadC);
    // Seen from outside the car (eased with the view), the arm reaches on out along the same ray and
    // then a little further out from the door (PUSH_OUT, below): the forearm over the door's top and
    // the hand out in the wind, not just past the glass's plane. (From the back seat that would read
    // as the arm thrust straight out of the window; from out here, as a child's arm out in the air.)
    const ok = clamp(o.outsideK ?? 0, 0, 1);
    this.reachOut += (ok - this.reachOut) * Math.min(1, dt * 4);
    const ro = this.reachOut * this.reachOut * (3 - 2 * this.reachOut);
    // How much the hand is kept in: the glass up (or on its way), or drawing back for it.
    const inK = Math.max(smooth(0, 0.03, E.window), wd);
    this.shutK = inK;
    this.upK = Math.max(smooth(0.15, 0.95, this.wRoll / Math.PI), this.upK - dt * 1.2);
    // Out past the glass by a hand's breadth when it's down; a hand's breadth inside it when it's up.
    const outT = 0.08 + 0.015 * Math.sin(o.t * 0.11);
    // (Drawing on the glass, the window up: the fingertip on the glass itself, its pad touching.)
    const inD = 0.075 + (this.touchD() - 0.075) * this.touchK;
    const zOut = WIN_Z + outT + OUT_FAR * 0.5 * ro + (-inD - outT - OUT_FAR * 0.5 * ro) * inK;
    const zIn = WIN_Z - inD;
    const uz = Math.max(0.05, r.u.z);
    // ---- The body: the window up, the child leans toward a far spot on the glass, away from a near one ----
    this.leanBody(r, dt, zOut);
    // The anchor (fingertip, pinch, knuckle...) in the hand's frame, from the base pose.
    const anchor = this.anchorLocal();
    // (The hand as last drawn, for where the wrist goes: the solve below turns it with the forearm.)
    if (this.gOK) this.handQ.copy(this.qNext);
    else {
      // (The first frame: the hand settled on the arm before it's seen.)
      for (let i = 0; i < 12; i++) {
        this.place(r, (WIN_Z - r.o.z) / uz, anchor, null, false);
        this.turnHand(0.05);
        this.handQ.copy(this.qNext);
      }
    }
    const aw = this.uAw.copy(anchor).applyQuaternion(this.handQ);
    // The depths along the ray at which the shoulder (leaning at most LEAN) can hold the wrist:
    // |o + d u - aw - S| <= D_MAX + LEAN, a closed interval [lo, hi] (or none).
    const q = this.uQ.copy(r.o).sub(aw).sub(SHOULDER).sub(this.torso);
    const qu = q.dot(r.u);
    // (The window up, a little short of full stretch: the body leans the rest.)
    const rho = D_MAX + this.leanMax * 0.8 - 0.02 * this.glassG;
    const disc = qu * qu - q.lengthSq() + rho * rho;
    // Out in the air the arm is held long, nearly straight (as a child holds it out into the wind):
    // the hand as far out along the ray as the arm comfortably goes, a little bent at the elbow,
    // but not out past a forearm's length beyond the glass. (Found on the rig itself, trial
    // placements by bisection: the hand's turn and the glass's edge both move the wrist.)
    const dZ = reachAlong((zOut - r.o.z) / uz, disc, qu);
    let dLong = 0;
    if (inK < 0.99 && ro > 0) {
      this.qKeep.copy(this.handQ);
      const rc = span(COMFY + (COMFY_OUT - COMFY) * ro);
      let lo = dZ;
      let hi = Math.max(dZ, (WIN_Z + OUT_MAX + OUT_FAR * ro - r.o.z) / uz);
      this.place(r, hi, anchor, null, false);
      if (this.W.distanceTo(this.S) < rc) lo = hi;
      else {
        // (Warm-started from last frame's answer, which the hand seldom moves far from: bracketed
        // within 2 cm of it in two trials, then halved to 2 mm; from scratch only when it has moved.)
        let n = 0;
        const prev = this.dLongPrev;
        if (prev > lo && prev < hi) {
          n++;
          if (this.trial(r, prev, anchor, rc)) {
            lo = prev;
            const b = Math.min(hi, prev + 0.02);
            n++;
            if (this.trial(r, b, anchor, rc)) lo = b;
            else hi = b;
          } else {
            hi = prev;
            const a = Math.max(lo, prev - 0.02);
            n++;
            if (this.trial(r, a, anchor, rc)) lo = a;
            else hi = a;
          }
        }
        for (; n < 7 && hi - lo > 0.002; n++) {
          const mid = (lo + hi) / 2;
          this.place(r, mid, anchor, null, false);
          if (this.W.distanceTo(this.S) < rc) lo = mid;
          else hi = mid;
        }
      }
      dLong = lo;
      this.dLongPrev = lo;
      this.handQ.copy(this.qKeep);
    }
    const dPost = this.postureC[3];
    const dFar = ro > 0 ? dPost + (Math.max(dZ, dLong) - dPost) * ro : dPost;
    const dOut = dZ + (dFar - dZ) * (1 - inK);
    const dIn = reachAlong((zIn - r.o.z) / uz, disc, qu);
    // Out of the window only through the opening: where the arm out there would cross the frame or
    // the door, it stays in. (Tried without keeping anything: the rig is put back after; blended by
    // how far through it would be, so nothing flips.)
    let want = dOut;
    if (dOut > dIn + 1e-4) {
      this.qKeep.copy(this.handQ);
      this.place(r, dOut, anchor, this.pushL, false);
      // Where the arm out there would go through the frame or the door (a spot low over the glass's
      // lip, say), the hand comes back in along the ray only as far as it must: hovering over the lip
      // or resting there, the forearm on the door's top, not drawn right back into the car.
      let dSafe = dIn;
      const penOut = this.pen;
      if (penOut > REST_IN) {
        let lo = dIn;
        let hi = dOut;
        for (let i = 0; i < 5; i++) {
          const mid = (lo + hi) / 2;
          this.place(r, mid, anchor, this.pushL, false);
          if (this.pen > REST_IN - 0.001) hi = mid;
          else lo = mid;
        }
        dSafe = lo;
      }
      this.handQ.copy(this.qKeep);
      want = dOut + (dSafe - dOut) * smooth(REST_IN, REST_IN + 0.015, penOut);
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
    // (The window up, the glass is solid: the fingertip never past its pad's depth on it, however the
    // spring lags as the hand moves along it.)
    if (this.glassG > 0) {
      const cap = (WIN_Z - this.touchD() - r.o.z) / uz;
      if (this.depth > cap) (this.depth = cap), (this.depthV = Math.min(0, this.depthV));
    }
    // The wind's push and the motion's own offsets (gusts, in the old picture's pixels).
    // (Riding a line or steered, the fingertips stay on their spot: the air shows in the wrist
    // and the fingers instead.)
    // (Eased: a line that ends lets go of the hand over a moment, not in one frame.)
    const holdT = Math.max(clamp(o.onLine, 0, 1), o.steer ? 0.6 : 0);
    this.lineK += (holdT - this.lineK) * Math.min(1, dt * 7);
    const hold = 1 - 0.85 * this.lineK;
    // (Not the air's steady push back, nor the lift the player asks for with a tilt: those show, as an
    // arm out in the air at speed shows them, whatever the hand is doing.)
    const holdX = Math.max(hold, 0.75);
    // (Riding along, the hand surfing by itself: its rise and fall shows, gently, round its line.)
    const holdY = o.auto ? Math.max(hold, 0.5) : hold;
    // (The motion's offsets are in the picture's pixels: as far in metres as a pixel is at this depth.)
    const px = this.depth / 565;
    const push = this.uPush.set(this.airX * holdX - D[OX] * px * hold, this.airY * holdY - D[OY] * px * hold, 0);
    // (Seen from outside, carried out from the door only as far as the arm still clears the window's
    // opening and the door: where the push would take it through, less, or none; eased, so it never jumps.)
    // (The air carries the hand only as far as the arm still clears the window's frame and the door:
    // where all of it would take the arm through, half, or none; eased, quick to give way, slow back.)
    {
      const ax = this.airX * holdX;
      const ay = this.airY * holdY;
      let fit = 1;
      // (Clear last frame with all of it, and as drawn well clear of the frame now: no need to try.)
      if (Math.abs(ax) + Math.abs(ay) > 0.004 && !(this.airFit >= 1 && this.pen < 0.002)) {
        this.qKeep.copy(this.handQ);
        for (let fi = 0; fi < FIT_TRIES.length; fi++) {
          const f = FIT_TRIES[fi];
          fit = f;
          push.x += ax * (f - 1);
          push.y += ay * (f - 1);
          this.place(r, this.depth, anchor, push, false);
          push.x -= ax * (f - 1);
          push.y -= ay * (f - 1);
          if (this.pen < 0.004) break;
        }
        this.handQ.copy(this.qKeep);
      }
      this.airFit = fit < this.airFit ? Math.max(fit, this.airFit - dt * 8) : Math.min(fit, this.airFit + dt * 1.5);
      push.x -= ax * (1 - this.airFit);
      push.y -= ay * (1 - this.airFit);
    }
    const pz = PUSH_OUT * ro * (1 - inK);
    let pf = 0;
    if (pz > 1e-4) {
      this.qKeep.copy(this.handQ);
      for (let fi = 0; fi < PUSH_TRIES.length; fi++) {
        const f = PUSH_TRIES[fi];
        pf = f;
        push.z = pz * f;
        this.place(r, this.depth, anchor, push, false);
        if (this.pen < 0.004) break;
      }
      this.handQ.copy(this.qKeep);
    }
    this.pushK += (pf - this.pushK) * Math.min(1, dt * 6);
    push.z = pz * this.pushK;
    // (With the window down the hand never rests in the door or the frame, whatever got it there (the
    // spring still on its way in, a gesture's new grip, the air): where the pose as placed would go
    // through, back along the ray as far as it must, never past the hand's breadth in from the glass.)
    if (this.glassG < 0.5) {
      this.qKeep.copy(this.handQ);
      this.place(r, this.depth, anchor, push, false);
      if (this.pen > REST_IN && this.depth > dIn + 1e-3) {
        const deep = this.pen - REST_IN;
        let lo = dIn;
        let hi = this.depth;
        for (let i = 0; i < 5; i++) {
          const mid = (lo + hi) / 2;
          this.place(r, mid, anchor, push, false);
          if (this.pen > REST_IN) hi = mid;
          else lo = mid;
        }
        // (Drawn back at a pace, the quicker the deeper it is, not put there: put there, the elbow, far from
        // the hand, jumped each time.)
        this.depth = Math.max(lo, this.depth - DRAW_IN * Math.min(2, 0.4 + deep / 0.01) * dt);
        this.depthV = Math.min(0, this.depthV);
      }
      this.handQ.copy(this.qKeep);
    }
    this.pushL.copy(push);
    this.place(r, this.depth, anchor, push, true);
    // (The window up, nothing of the hand past the glass either, whatever the anchor: as a pointing
    // finger curls into a fist, say, the knuckles come forward. Back along the ray by as much.)
    if (this.glassG > 0) {
      const gp = this.glassPen();
      if (gp > 0) {
        this.depth -= gp / uz;
        this.depthV = Math.min(0, this.depthV);
        this.place(r, this.depth, anchor, push, true);
      }
    }
    // ---- Never a broken frame: the arm goes from the last pose toward this one only as far as stays whole ----
    this.guardK = this.guard(dt);
    this.turnHand(dt);
    this.lean.subVectors(this.S, SHOULDER);
    // ---- Pose every bone ----
    this.pose(D, dt);
    // Out in the air: how far past the window plane the hand is (the palm's middle).
    const palmMid = this.uPal.set(0.05, 0, 0).applyQuaternion(this.handQ).add(this.W);
    this.outK = smooth(WIN_Z - 0.01, WIN_Z + 0.07, palmMid.z);
    // (Resting over the lip, just inside the glass's plane, the hand is in the edge of the air coming
    // past the window: some of it, so tilted up it can rise out into it.)
    this.lipK = smooth(WIN_Z - 0.06, WIN_Z - 0.01, palmMid.z);
    this.outside = this.outK;
    // Where the anchor really landed.
    this.tipAt = this.toScreen(aw.copy(anchor).applyQuaternion(this.handQ).add(this.W), cam);
    // (The spot on the glass seen right behind the fingertip from the eye as it is now: where a stroke
    // goes. On the glass the same as tipAt; where the finger is short of it, the line still runs from
    // under the fingertip as the child sees it, wherever the head has moved.)
    // (The window up: where the index finger's pad is nearest the glass, as drawn. Touching, the
    // spot on the glass right under it (the fog's own picture is the rest eye's, and the view's warp
    // shows that spot where the glass is, wherever the head has moved: so the line sits under the
    // pad seen from anywhere). Short of the glass, the spot seen behind it from the eye as it is now.)
    this.penAt = [this.tipAt[0], this.tipAt[1]];
    {
      const pad = this.padContact(this.padC);
      const off = pad.z - aw.copy(anchor).applyQuaternion(this.handQ).add(this.W).z;
      this.padOff += (clamp(off, -0.005, 0.02) - this.padOff) * 0.5;
      if (this.glassG > 0) {
        const e = o.view?.position ?? cam.position;
        const dz = pad.z - e.z;
        if (pad.z >= WIN_Z - 0.008) this.penAt = this.toScreen(this.penC.set(pad.x, pad.y, WIN_Z), cam);
        else if (dz > 1e-3) this.penAt = this.toScreen(this.penC.copy(pad).sub(e).multiplyScalar((WIN_Z - e.z) / dz).add(e), cam);
      }
    }
    // ...and where it would be without the wind: if that is short of the target, the arm can't reach it.
    this.pushAt.copy(push);
    this.reachAt = this.toScreen(aw.sub(push), cam);
    // (Resting, the arm is where it wants to be: the hand asked for isn't held back to it.)
    if (this.rest.arm > 0) {
      this.reachAt = [at[0], at[1]];
      this.stretched = false;
    }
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
    U.uEye.value.copy((o.view ?? cam).position);
    U.uNight.value = o.night;
    // The dash and the tablet light the hand as a screen wakes, over a moment, not in one frame (the
    // tablet wakes at once on news: an animal seen, a trip point; at night that stepped the whole hand).
    const now = performance.now();
    const rdt = this.lightT < 0 ? 1 : clamp((now - this.lightT) / 1000, 0, 0.25);
    this.lightT = now;
    this.glowS = easeTo(this.glowS, o.glow, 2, 2, rdt);
    this.tabS = easeTo(this.tabS, o.tab, 1.6, 3, rdt);
    U.uGlow.value = this.glowS;
    U.uTab.value = this.tabS;
    const bi = this.bodyIn;
    bi.t = o.t;
    bi.view = o.view ?? null;
    this.body3d.update(bi);
    this.ms = performance.now() - t0;
  }
  /**
   * The body's lean (car space, m): where the torso has moved the shoulder, eased (0 with the window
   * down); and the shoulder's whole offset as drawn (that and the arm's own reach-lean), for a later
   * pass to move the view and a torso with.
   */
  readonly body = V();
  readonly lean = V();
  /** The torso's whole lean (car space, m): the shoulder moves by this; the head takes `body`, a part of it. */
  readonly torso = V();
  private bodyV = V();
  /** The posture for where the fingertips are asked for (hand-posture.ts): the shoulder's lean, and the depth along the ray (m). */
  private postureC = new Float64Array(4);
  /** The lean for where the hand is on its way to (leadV: how fast, px a second). */
  private leadC = new Float64Array(4);
  private leadV: Pt = [0, 0];
  private leadAt: Pt = [-1e4, 0];
  private bodyTo = V();
  private btC = V();
  private btW = V();
  private btV = V();
  /**
   * The lean that brings the shoulder within `near`..`far` of spot p: further, the shoulder goes
   * toward it by the difference; nearer, away from it. (Leaning forward is bending forward from the
   * hips: the shoulder goes down as it goes forward.) Within the body's limits, as belted.
   */
  private leanWant(p: THREE.Vector3, L: typeof IN | typeof OUT, out: THREE.Vector3): THREE.Vector3 {
    const v = p.sub(SHOULDER);
    const dist = Math.max(1e-6, v.length());
    out.copy(v).multiplyScalar((dist - clamp(dist, L.near, L.far)) / dist);
    out.y -= L.stoop * Math.max(0, out.x);
    return out.clamp(L.bodyMin, L.bodyMax);
  }
  private leanBody(r: { o: THREE.Vector3; u: THREE.Vector3 }, dt: number, zDown: number): void {
    const g = this.glassG;
    const to = this.bodyTo.set(0, 0, 0);
    const uz = Math.max(0.05, r.u.z);
    // The lean that brings the shoulder within `near`..`far` of spot p: further, the shoulder goes
    // toward it by the difference; nearer, away from it. (Leaning forward is bending forward from the
    // hips: the shoulder goes down as it goes forward.) Within the body's limits, as belted.
    // The window down: toward where the fingertip is asked for, out past the glass (the arm reaching
    // out of the window to the front of it, or back by the post; the view hardly moves, head.ts).
    if (g < 1) {
      const tp = this.btC.copy(r.o).addScaledVector(r.u, (zDown - r.o.z) / uz);
      // (From the back seat, the posture worked out for each part of the window: hand-posture.ts. Seen
      // from outside, the arm held further out, the lean the reach itself asks.)
      const ps = this.leadC;
      to.set(ps[0], ps[1], ps[2]);
      const ro = this.reachOut * this.reachOut * (3 - 2 * this.reachOut);
      if (ro > 0) to.lerp(this.leanWant(tp, OUT, this.btW), ro);
      // (The air pushing the hand back and lifting it: the shoulder gives a little with it.)
      to.x += this.airX * this.airFit * 0.3;
      to.y += this.airY * this.airFit * 0.15;
      // (Resting on the door, the shoulder comes down over the elbow, so the arm lies there bent at its ease.)
      if (this.rest.body > 0) to.lerp(this.restLean, this.rest.body);
      // (Only as far as keeps the shoulder out of the picture: the view doesn't follow the body with the
      // window down, and leaning forward the end of the sleeve would come into view.)
      if (this.camC && this.shoulderSeen(to, this.camC, 'down')) {
        let lo = 0;
        let hi = 1;
        const full = this.btV.copy(to);
        for (let i = 0; i < 8; i++) {
          const mid = (lo + hi) / 2;
          if (this.shoulderSeen(to.copy(full).multiplyScalar(mid), this.camC, 'down')) hi = mid;
          else lo = mid;
        }
        to.copy(full).multiplyScalar(lo);
      }
      to.multiplyScalar(1 - g);
    }
    if (g > 0) {
      // The window up: toward the spot on the glass. (Only as far as keeps the shoulder out of the
      // picture as the eye sees it, the head going with the body only in part: leaning far forward
      // for the front top corner, the end of the sleeve came into view with nothing of the child
      // around it.)
      const up = this.leanWant(this.btC.copy(r.o).addScaledVector(r.u, (WIN_Z - this.touchD() - r.o.z) / uz), IN, this.btW);
      if (this.camC && this.shoulderSeen(up, this.camC, true)) {
        let lo = 0;
        let hi = 1;
        const full = this.btV.copy(up);
        for (let i = 0; i < 8; i++) {
          const mid = (lo + hi) / 2;
          if (this.shoulderSeen(up.copy(full).multiplyScalar(mid), this.camC, true)) hi = mid;
          else lo = mid;
        }
        up.copy(full).multiplyScalar(lo);
      }
      to.addScaledVector(up, g);
      // (Only as far as keeps the shoulder out of the picture, the view not following yet.)
      if (IN.hideShoulder && this.camC && this.shoulderSeen(to, this.camC)) {
        let lo = 0;
        let hi = 1;
        const full = this.btC.copy(to);
        for (let i = 0; i < 8; i++) {
          const mid = (lo + hi) / 2;
          if (this.shoulderSeen(to.copy(full).multiplyScalar(mid), this.camC)) hi = mid;
          else lo = mid;
        }
        to.copy(full).multiplyScalar(lo);
      }
    }
    // (Looking down at the feet, the child sits back in the seat, as the head does (head.ts lookBack): the lean
    // eases off, so the shoulder the torso is drawn up to (body3d.ts) is under the head, not out ahead of the
    // eye. From the start of the look, so the shoulder is back by the time it is in the picture; none riding.)
    const sit = BODY_NOW.look;
    if (sit > 0) to.multiplyScalar(1 - Math.min(1, sit) * SIT_BACK);
    const w = OUT.bodyW + (IN.bodyW - OUT.bodyW) * g;
    const n = Math.max(1, Math.ceil(dt / (1 / 240)));
    const h = dt / n;
    for (let i = 0; i < n; i++) {
      this.bodyV.addScaledVector(this.btC.subVectors(to, this.torso), w * w * h).addScaledVector(this.bodyV, -2 * w * h);
      this.torso.addScaledVector(this.bodyV, h);
    }
    // (Back where it always was with the window down: exactly, so the open-window arm is untouched.)
    if (g <= 0 && this.torso.lengthSq() < 4e-6 && this.bodyV.lengthSq() < 1e-4) this.torso.set(0, 0, 0), this.bodyV.set(0, 0, 0);
    // (The head goes with the torso, but less: the neck bends back as the body leans, so the view
    // moves gently, a good deal less than the shoulder, and never more than EYE_LEAN.)
    this.body.copy(this.torso).multiplyScalar(EYE_K);
    if (this.body.length() > EYE_LEAN) this.body.setLength(EYE_LEAN);
    // (The window down, the head goes with the torso only for a long lean forward, the front corner:
    // head.ts eases the eye there and back.)
    this.eyeReachOf(this.torso, this.reachEye).multiplyScalar(1 - g);
  }
  /**
   * With the window down, where the head goes for the torso's lean `off` (car space, m): with it only
   * once it leans well forward (reaching for the window's front corner), half as far, at most REACH_EYE.
   * Leaning less, as riding the lines out in the middle of the window does, the head stays put, so the
   * hand doesn't slide along the far lines it rides.
   */
  private eyeReachOf(off: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
    out.copy(off).multiplyScalar(0.5 * smooth(0.06, 0.14, off.x));
    if (out.length() > REACH_EYE) out.setLength(REACH_EYE);
    return out;
  }
  /** The window down, the head's move for the torso's lean (eyeReachOf): head.ts takes it, eased. */
  readonly reachEye = V();
  /** Whether the shoulder, moved by `off` (car space), would be in the picture: its ball (the sleeve's end) anywhere on screen in front of the eye. */
  private shoulderSeen(off: THREE.Vector3, cam: THREE.PerspectiveCamera, eyeMoves: boolean | 'down' = false): boolean {
    const c = this.ssC.copy(SHOULDER).add(off);
    // (The eye going with the body as far as head.ts takes it, the window up: seen from there.)
    if (eyeMoves === true) {
      const e = this.ssE.copy(off).multiplyScalar(EYE_K);
      if (e.length() > EYE_LEAN) e.setLength(EYE_LEAN);
      c.sub(e);
    } else if (eyeMoves === 'down') c.sub(this.eyeReachOf(off, this.ssE));
    const inv = this.m4.copy(cam.matrix).invert();
    for (let k = 0; k < SEEN_OFFS.length; k += 2) {
      const p = this.ssP.set(SEEN_OFFS[k] * 0.05, SEEN_OFFS[k + 1] * 0.05, 0).applyQuaternion(cam.quaternion).add(c).applyMatrix4(inv);
      if (p.z > -0.02) continue;
      p.applyMatrix4(cam.projectionMatrix);
      if (Math.abs(p.x) <= 1 && Math.abs(p.y) <= 1) return true;
    }
    return false;
  }
  private ssC = V();
  private ssE = V();
  private ssP = V();
  private camC: THREE.PerspectiveCamera | null = null;
  private qKeep = new THREE.Quaternion();
  private qPrev = new THREE.Quaternion();

  /** In ride mode, only poses that read naturally from behind the hand. */
  private rideSafe(i: HandIntent): HandIntent | undefined {
    const s = i.strength ?? 1;
    switch (i.pose) {
      case 'flat':
      case 'open':
        return i;
      case 'point':
        return this.rideAs(i, i.pose, s * 0.6);
      case 'wave':
        return this.rideAs(i, i.pose, s * 0.75);
      case 'palmUp':
        // Only out in the air, the hand low (turning the palm up on a raised arm looks strained).
        return this.outK > 0.6 && this.W.y < 1.16 ? i : this.rideAs(i, 'flat', s);
      default:
        // pinch, fist, grip: a flat hand reads better from back here.
        return this.rideAs(i, 'flat', s);
    }
  }
  private rideI: HandIntent = { pose: 'flat' };
  /** The intent i as Ride along has it (a pose and a strength of its own), in one object filled in again. */
  private rideAs(i: HandIntent, pose: HandIntent['pose'], strength: number): HandIntent {
    const o = this.rideI;
    o.pose = pose;
    o.aim = i.aim;
    o.strength = strength;
    return o;
  }

  // ---- Resting on the door (hand-rest.ts) ----
  private restW = V();
  private restLean = V();
  /** How high the wrist lies over the glass's lip (m): let down or lifted until the forearm's skin just touches. */
  private restH = 0.024;
  /** The hand's pitch along the door's top (radians): until the fingertips just touch. */
  private restTip = -0.1;
  private restIn = { t: 0, dt: 0, free: false, busy: false, harsh: 0 };
  /**
   * Whether the arm rests, where it lies this frame (restW, the wrist; restLean, the torso's lean for it), and how the
   * hand lies, laid over the channels drawn. The height is found by touch: from the gap under the forearm as last drawn.
   */
  private restHand(o: Hand3DInput, dt: number, intent: HandIntent | undefined, E: typeof env, wd: number, D: Float32Array): void {
    const R = this.rest;
    const i = this.restIn;
    i.t = o.t;
    i.dt = dt;
    i.free = !!o.free;
    i.busy = o.steer || !o.auto || (o.live?.k ?? 0) > 0 || (!!intent && intent.pose !== 'flat' && (intent.strength ?? 1) > 0.15) || (o.outsideK ?? 0) > 0.01 || E.window > 0.02 || E.windowWant > 0.5 || wd > 0.02 || 'intent' in dbg || !!dbg.tip;
    // (Snow and rain on the hand, and the wind's cold in winter.)
    i.harsh = clamp(Math.max(E.rain, E.snow, 0.6 * E.snowCover), 0, 1);
    R.update(i);
    const k = R.arm;
    this.stay = 0.05 + 1.2 * smooth(0.97, 1, k);
    if (R.body <= 0 && R.hand <= 0) return;
    if (k > 0.6 && this.gOK) {
      // (A forearm at rest gives a little against the rubber.)
      const sink = REST_GIVE - this.foreGap();
      const give = sink * Math.min(1, dt * (sink > 0 ? 16 : 7));
      this.restH = clamp(this.restH + clamp(give, -0.12 * dt, 0.2 * dt), 0.004, 0.036);
      // (Not while the fingers are walking or tapping there: those lift from where the hand lies.)
      if (R.kind === 'top' && !this.motion.idleKind) this.restTip = clamp(this.restTip + clamp((0.0005 - this.tipGap()) * 9, -0.5, 0.5) * dt * 4 * R.hand, -0.5, 0.35);
    }
    // (Only along the stretch of door where the forearm still lies level on it, X_REST: past that the elbow goes in.)
    const x = soft(R.x + this.motion.along, X_REST[0], X_REST[1], 0.2);
    this.restW.set(x, this.sillY(x) + this.restH, WIN_Z + R.z);
    const chin = R.kind === 'chin' ? 1 : 0;
    // (Sat up beside the door, so the elbow comes level with the top of it.)
    this.restLean.set(clamp(x - SHOULDER.x - 0.285, -0.05, 0.13), 0.1, 0);
    const g = R.hand;
    if (g <= 0) return;
    // The hand let go: it nods with the road and swings a little in the air going by.
    const v = clamp(o.speed / CRUISE, 0, 1.3);
    const t = o.t;
    const nod = v * (0.022 * Math.sin(t * 2.1) + 0.014 * Math.sin(t * 5.3 + 1) + 0.008 * Math.sin(t * 11.7)) * (R.kind === 'top' ? 0.12 : 1) * (1 - 0.6 * chin);
    const swing = this.airK * (0.05 * Math.sin(t * 1.3 + 0.7) + 0.03 * Math.sin(t * 3.7)) * (R.kind === 'top' ? 0.15 : 1);
    D[PITCH] += ((R.kind === 'top' ? this.restTip : R.pitch) + nod - 0.75 * D[PITCH]) * g;
    D[ROLL] += R.roll * g;
    D[YAW] += (R.yaw + swing) * g;
    for (let f = 0; f < 4; f++) {
      const c = REST_CURL[f];
      const s = R.curl * (R.kind === 'top' ? 0.55 : 1) * (1 + 0.12 * Math.sin(t * 0.37 + f * 1.4));
      for (let j = 0; j < 3; j++) D[FLEX + f * 3 + j] += c[j] * s * g;
      D[FAN + f] += R.fan * (f - 1.5) * g;
    }
    D[TFAN] += 0.12 * g;
    D[TH + 1] += 0.18 * g * R.curl;
    D[TH + 2] += 0.16 * g * R.curl;
  }
  /** The gap (m) between the forearm's skin, as last drawn, and the door's top under it: the least along it (negative: pressed in). */
  foreGap(): number {
    const E = this.gE, W = this.gW;
    const a = this.fgA.subVectors(W, E).normalize();
    const Y0 = this.fgY.subVectors(this.gS, E);
    Y0.addScaledVector(a, -Y0.dot(a)).normalize();
    const Z0 = this.fgZ.crossVectors(a, Y0);
    let gap = 1;
    for (let i = 2; i <= 10; i++) {
      const s = i / 10;
      const z = E.z + (W.z - E.z) * s;
      const wide = foreSize(s, 0), thick = foreSize(s, 1);
      if (z + wide * 0.7 < Z_DOOR_IN) continue;
      // (The skin's twist there, as hand3d-mat.ts has it.)
      const u = clamp((s * FORE - 0.016) / (FORE - 0.016), 0, 1);
      const tw = this.twC * u * u * (1.6 - 0.6 * u);
      const yy = Y0.y * Math.cos(tw) + Z0.y * Math.sin(tw);
      const zy = Z0.y * Math.cos(tw) - Y0.y * Math.sin(tw);
      const low = E.y + (W.y - E.y) * s - Math.sqrt((thick * yy) ** 2 + (wide * zy) ** 2);
      const top = this.sillY(E.x + (W.x - E.x) * s) - (z + wide * 0.5 < Z_GLASS_IN ? CAP_DROP : 0);
      if (z - wide * 0.7 > Z_DOOR_OUT) continue;
      gap = Math.min(gap, low - top);
    }
    return gap;
  }
  private fgA = V();
  private fgY = V();
  private fgZ = V();
  /** The gap (m) between the lowest fingertip, as last drawn, and the top of the door. */
  tipGap(): number {
    let gap = 1;
    for (let f = 0; f < 4; f++) {
      const e = this.bones[B_FINGER + f * 3 + 2].matrix.elements;
      const F = FINGERS[f];
      const l = F.len[2] - F.r[3];
      gap = Math.min(gap, e[13] + e[1] * l - F.r[3] - this.sillY(e[12] + e[0] * l));
    }
    return gap;
  }

  /**
   * The air on the hand: a small wing on a soft spring (the child's arm, holding it out but letting the
   * air move it). The angle of attack is the wrist's tilt as the player sets it (Q / E, a finger's
   * speed; Ride along's own slow surf) or the palm turned to the wind, plus the gusts'. Lift is the
   * thin wing's, stalling past about 30°; drag grows as the palm comes square to the air. Both go with
   * the air's pressure (the speed squared, so nothing at a standstill) and how much of the hand is out.
   * (Not the hand's angle as drawn: an arm reaching up to the top of the window would then lift the
   * hand on its own.) A passing vehicle's bow wave shoves the hand back, then draws it in; a tunnel
   * takes the crosswind away and churns the air; a bridge's crosswind is stronger.
   */
  private aero(dt: number, o: Hand3DInput, E: typeof env, share: number): void {
    const t = o.t;
    const v = Math.max(0, o.speed);
    const air = o.air;
    const tun = clamp(air?.tunnel ?? 0, 0, 1);
    const wind = clamp(E.wind, 0, 1) * (1 + 0.8 * clamp(air?.bridge ?? 0, 0, 1)) * (1 - 0.7 * tun);
    const k = Math.max(this.outK, 0.6 * this.lipK);
    // The player's tilt and the palm, as the wrist turns them: quick, eased, never a snap.
    {
      const to = clamp(o.tilt ?? 0, -1, 1);
      const n = Math.max(1, Math.ceil(dt / (1 / 240)));
      const h = dt / n;
      for (let i = 0; i < n; i++) {
        this.tiltV += (100 * (to - this.tiltS) - 20 * this.tiltV) * h;
        this.tiltS += this.tiltV * h;
      }
      const pt = clamp(o.palm ?? 0, 0, 1);
      this.palmS += (pt - this.palmS) * Math.min(1, dt * (pt > this.palmS ? 6 : 4));
    }
    // Gusts: a few incommensurate swells, rougher at speed and in wind; a tunnel's churn quicker.
    const rough = (1.3 + 3.0 * wind + 2.2 * tun) * (0.35 + 0.65 * Math.min(1, share));
    const gv = (0.6 * Math.sin(t * 1.74) + 0.35 * Math.sin(t * 4.91 + 1.3) + 0.2 * Math.sin(t * 8.3 + 2.1) + 0.12 * Math.sin(t * 13.7 + 0.4) + tun * 0.35 * Math.sin(t * 21.3 + 0.9)) * rough;
    const gh = (Math.sin(t * 0.61) + 0.5 * Math.sin(t * 2.3 + 1)) * (0.6 + 2 * wind);
    const ve = Math.max(0, v + gh * Math.min(1, v / 3));
    const q = 0.6 * ve * ve;
    // The hand's angle into the air: the wrist's tilt as the player (or the ride) sets it, the line's
    // pitch, the wrist's own give, a little set into the air at rest; and the gusts'. How square the
    // palm is to the air goes with it (0 edge on, 1 the palm square to the wind).
    const tilt = TILT_PITCH * this.tiltS + PALM_PITCH * this.palmS;
    const alpha = tilt + 0.03 + 0.5 * this.th + Math.atan2(gv, Math.max(ve, 2.5));
    const square = Math.abs(Math.sin(clamp(alpha, -1.5, 1.5)));
    // (A thin wing: lift rising with the angle, falling off past the stall.)
    const cl = Math.sin(2 * alpha) * (1 - 0.75 * smooth(0.45, 0.85, Math.abs(alpha)));
    const cd = 0.1 + 1.15 * square * square;
    const A = 0.012;
    const lift = q * A * cl * k;
    // (How hard the air lifts the hand against what it does at the car's cruising speed held flat:
    // main.ts carries the hand up or down the window with it while the player tilts it.)
    // (At half the rate where the hand is held in by the frame or the lip: tilted, it still makes its
    // way back out into the air rather than sticking where it is.)
    this.climb = clamp((q * A * cl * Math.max(k, 0.5)) / (0.6 * CRUISE * CRUISE * A * 0.75), -1.5, 1.5);
    // (The bow wave of a passing vehicle: back along the car, and a jolt up or down with it.)
    const bw = (air?.buffet ?? 0) * k;
    const drag = q * A * cd * k + Math.max(0, bw);
    this.airK = clamp((q * A * (0.25 + cd)) / 2.4, 0, 1) * k;
    this.buffetK = clamp(Math.abs(bw) / 1.2, 0, 1);
    // The arm: soft (the child lets the air carry the hand), stiffer while holding still on a line or
    // steered, but never rigid; a little bounce in it, as a hand surfing the air has.
    const want = 1 + (o.steer ? 0.3 : 0) + clamp(o.onLine, 0, 1) * 0.6;
    this.stiff += (want - this.stiff) * Math.min(1, dt * 3);
    const m = 0.3;
    const ky = 9 * this.stiff;
    const kx = 12 * this.stiff;
    const zy = 0.45;
    const zx = 0.7;
    const steps = Math.max(1, Math.ceil(dt * 240));
    const h = dt / steps;
    const I = 0.006;
    const kt = 0.9 * this.stiff;
    const kb = 0.8;
    // (A bow wave's draw toward the car, and the churn in a tunnel: up and down.)
    const jolt = -0.6 * bw + tun * q * A * 0.12 * Math.sin(t * 17.1 + 0.3) * k;
    for (let i = 0; i < steps; i++) {
      this.vyw += ((lift + jolt - ky * this.oy - 2 * zy * Math.sqrt(ky * m) * this.vyw) / m) * h;
      this.oy += this.vyw * h;
      this.vx += ((-drag - kx * this.ox - 2 * zx * Math.sqrt(kx * m) * this.vx) / m) * h;
      this.ox += this.vx * h;
      // The wrist's pitch: lift ahead of the wrist raises it a little; the child's wrist holds it firm.
      const torque = lift * 0.03 - kt * this.th - 2 * 0.95 * Math.sqrt(kt * I) * this.thv;
      this.thv += (torque / I) * h;
      this.th += this.thv * h;
      const bt = (gv * 0.002 * Math.min(1, v / 6) + bw * 0.01) * k - kb * this.bank - 2 * 0.8 * Math.sqrt(kb * 0.004) * this.bankV;
      this.bankV += (bt / 0.004) * h;
      this.bank += this.bankV * h;
    }
    // (As far as an arm gives: eased into its limits, never a jump.)
    this.airX = this.ox < 0 ? knee(this.ox, AIR_BACK) : Math.min(this.ox, 0.02);
    this.airY = knee(this.oy, AIR_UP);
    this.th = clamp(this.th, -0.1, 0.18);
    this.bank = clamp(this.bank, -0.12, 0.12);
    this.wind = [this.airX, this.airY, this.th];
  }
  /** Where the air has carried the hand (m: along the car, up), within what the arm gives. */
  private lipK = 0;
  private airX = 0;
  private airY = 0;
  /** 0..1 how much of the air's push the arm takes (less where it would go through the frame or the door). */
  private airFit = 1;
  /** 0..1 how firmly the fingertips are held to a line (or to where they're steered), eased. */
  private lineK = 0;
  /** The player's tilt (−1..1) and the palm to the wind (0..1), as the wrist has turned them. */
  private tiltS = 0;
  private tiltV = 0;
  private palmS = 0;
  /** 0..1 how hard the air blows on the hand now (its pressure on what is out of the window): the sound, the sleeve, the fingers. */
  airK = 0;
  /** 0..1 a passing vehicle's bow wave on the hand now. */
  buffetK = 0;
  /** The air's lift on the hand (about −1..1; 1 a full tilt up at cruising speed): the player surfing it climbs or dives. */
  climb = 0;

  /**
   * The wrist and the forearm's roll, as their own small model: targets from the channels (the
   * pose's roll, the line's and the pose's pitch, a wave's swing, the wind's small lift), each
   * eased into its range with a soft knee, then followed by a critically damped spring (firm: it
   * arrives without wobbling). Nothing here hangs or sags.
   */
  /** 0..1 the player's own hand, on camera, leads this one. */
  private liveK = 0;
  private wrist(D: Float32Array, dt: number): void {
    this.tau = clamp(dbg.roll ?? D[ROLL], -0.05, 1.05) * Math.PI + this.bank;
    const roll = soft(this.tau, ROLL_MIN, ROLL_MAX, 0.12);
    // "Fingers up" is extension with the palm down, flexion with it turned up.
    // (The player's tilt and the palm turned to the wind are the wrist's: bent back hard for the palm,
    // as far as a child's wrist goes.)
    const down = this.rest.hand;
    const pitch = D[PITCH] + (this.th + TILT_PITCH * this.tiltS) * (1 - down) + PALM_PITCH * this.palmS;
    // (Lying on the door the wrist lets go: it hangs further than a hand held in the air is bent.)
    const wMin = W_FLEX + (W_HANG - W_FLEX) * down;
    const ext = soft(W_REST + pitch * Math.cos(clamp(roll, 0, Math.PI)), wMin, W_EXT + (WG_EXT - 3 * DEG - W_EXT) * this.palmS);
    const dev = soft(D[YAW] * 0.9, -W_DEV, W_DEV, 0.3);
    const n = Math.max(1, Math.ceil(dt / (1 / 240)));
    const h = dt / n;
    const quick = 1 + (LIVE_TURN - 1) * this.liveK;
    const w = 18 * quick;
    const r = 16 * quick;
    for (let i = 0; i < n; i++) {
      // ω 18 for the wrist (quick, firm), 16 for the forearm's roll (a turn of the whole forearm).
      this.wExtV += (w * w * (ext - this.wExt) - 2 * w * this.wExtV) * h;
      this.wExt += this.wExtV * h;
      this.wDevV += (w * w * (dev - this.wDev) - 2 * w * this.wDevV) * h;
      this.wDev += this.wDevV * h;
      this.wRollV += (r * r * (roll - this.wRoll) - 2 * r * this.wRollV) * h;
      this.wRoll += this.wRollV * h;
    }
    this.wExt = clamp(this.wExt, wMin, W_EXT + (WG_EXT - 3 * DEG - W_EXT) * this.palmS);
    this.wDev = clamp(this.wDev, -W_DEV, W_DEV);
    this.wRoll = clamp(this.wRoll, ROLL_MIN, ROLL_MAX);
    // The wrist's side bend and extension as turns of the hand, for orientHand to apply at each trial.
    this.qdW.setFromAxisAngle(this.Yax, -this.wDev);
    this.qeW.setFromAxisAngle(this.Zax, this.wExt);
  }
  private qdW = new THREE.Quaternion();
  private qeW = new THREE.Quaternion();

  /**
   * Put the fingertips at depth `d` along the eye's ray `r` (plus the wind's push), and the arm
   * after them: the wrist behind the anchor, the elbow. Sets `pen`
   * (how far the arm goes through the frame or door).
   */
  private place(r: { o: THREE.Vector3; u: THREE.Vector3 }, d: number, anchor: THREE.Vector3, push: THREE.Vector3 | null, keep: boolean): void {
    this.work.place++;
    const tip = this.T;
    tip.copy(r.o).addScaledVector(r.u, d);
    if (push) tip.add(push);
    const aw = this.anchorC;
    const g = this.glassG;
    this.turning = keep;
    // The hand is held as it is while the arm is placed: the wrist behind the fingertips, then the elbow. How
    // the hand should sit on the forearm that comes of it is for the next frame (turnHand): turned
    // together within a frame, the hand moves the wrist and the wrist moves the hand, and with the arm well bent
    // the two see-saw instead of settling.
    aw.copy(anchor).applyQuaternion(this.handQ);
    this.W.copy(tip).sub(aw);
    // (Coming down to rest on the door: the wrist goes from where it is held in the air to where it lies.)
    if (keep && this.rest.arm > 0) tip.copy(this.W.lerp(this.restW, this.rest.arm)).add(aw);
    this.solveArm(keep);
    // (The window up, the hand turned to the glass, which it must point at: eased in as it comes up.)
    if (g > 0) {
      this.qPrev.copy(this.handQ);
      this.orientHand();
      this.qTo.copy(this.handQ);
      this.handQ.copy(this.qPrev).slerp(this.qTo, smooth(0.2, 0.9, g));
    }
    // How far the arm goes through the window frame or the door, if it does.
    this.clearInto();
    this.pen = this.acc;
  }
  /**
   * The hand turns to sit on the forearm as drawn (orientHand: the roll and the wrist's bends asked of it), a
   * part of the way each frame, for the next one: the wrist trails the arm a little and settles, and the
   * fingertips stay where they were put.
   */
  private turnHand(dt: number): void {
    this.qPrev.copy(this.handQ);
    this.orientHand();
    // (Never `handQ.slerpQuaternions(x, handQ, k)`: three.js copies x over handQ first, and the hand never turns.)
    this.qTo.copy(this.handQ);
    this.qNext.copy(this.qPrev).slerp(this.qTo, 1 - Math.exp(-HAND_TURN * (1 + (LIVE_TURN - 1) * this.liveK) * dt));
    this.handQ.copy(this.qPrev);
  }
  private qTo = new THREE.Quaternion();
  private qNext = new THREE.Quaternion();
  /** A trial placement of the hand at depth d: whether the wrist stays within the arm's comfortable reach rc of the shoulder. */
  private trial(r: { o: THREE.Vector3; u: THREE.Vector3 }, d: number, anchor: THREE.Vector3, rc: number): boolean {
    this.place(r, d, anchor, null, false);
    return this.W.distanceTo(this.S) < rc;
  }
  /**
   * How deep (m) the arm, as posed, goes into the car where it can't: the deepest of
   * - where the upper arm, the forearm or the hand crosses the window's plane, outside the opening
   *   (the divider post behind, the B-pillar in front, the glass's lip below), each by its own
   *   thickness;
   * - any of it inside the door: outboard of the door's inner face (DOOR_IN in from the glass) and
   *   below the glass's lip, short of the door's outer skin.
   * 0: clear. (The arm resting on the lip may give a few millimetres: LIP_GIVE.)
   */
  clearance(): number {
    this.clearInto();
    return this.acc;
  }
  /**
   * The depths the clearance checks work out are taken as the deepest so far in `acc` (they are all 0 or more, so it
   * starts at 0): these checks run hundreds of times a frame, and a method that hands back a number each time
   * makes a little garbage each time.
   */
  private acc = 0;
  private clearInto(): void {
    const S = this.S, E = this.E, W = this.W;
    // (The hand as a flat hand's length along its palm, whatever it's doing: a fist or a pinch is shorter.)
    const tip = this.gTip.copy(HAND_PROXY).applyQuaternion(this.handQ).add(W);
    this.acc = 0;
    // (The window up there's no opening to go through: the glass is glassPen's.)
    if (this.glassG < 1) {
      this.throughAcc(S, E, R_UP, R_UP_V);
      this.throughAcc(E, W, R_FORE, R_FORE_V);
      this.throughAcc(W, tip, R_HAND, R_HAND_V);
    }
    this.inDoorAcc(S, E, R_UP, R_UP_V);
    this.inDoorAcc(E, W, R_FORE, R_FORE_V);
    this.inDoorAcc(W, tip, R_HAND, R_HAND_V);
  }
  /**
   * How deep segment a-b (radius r across, rv up and down) goes into the door (m), 0 if not: the
   * glass in its channel (from GLASS_IN inside the plane out to the door's skin, up to the lip) and
   * the door's padded cap inboard of it (from the door's inner face, CAP_DROP lower).
   */
  private inDoorAcc(a: THREE.Vector3, b: THREE.Vector3, r: number, rv: number): void {
    this.inBoxAcc(a, b, r, rv, Z_DOOR_IN, Z_GLASS_IN, CAP_DROP);
    this.inBoxAcc(a, b, r, rv, Z_GLASS_IN, Z_DOOR_OUT, 0);
  }
  /** How deep segment a-b goes into the slab z0..z1 below the lip less `drop` (m). */
  private inBoxAcc(a: THREE.Vector3, b: THREE.Vector3, r: number, rv: number, z0: number, z1: number, drop: number): void {
    // Along the segment (t 0..1) the depth past each of the three faces is linear in t, and the
    // depth into the slab is the least of them: its deepest is at an end or where two cross.
    // (All written out here, with no calls that hand back a number: this runs several hundred times a frame.)
    const w = this.win;
    const f0 = a.z + r - z0, g0 = b.z - a.z;
    const f1 = w.sc + w.sd * a.x - drop - LIP_GIVE - (a.y - rv), g1 = w.sd * (b.x - a.x) - (b.y - a.y);
    const f2 = z1 - (a.z - r), g2 = -(b.z - a.z);
    const ts = this.boxT;
    ts[0] = 0;
    ts[1] = 1;
    ts[2] = Math.abs(g0 - g1) < 1e-9 ? -1 : (f1 - f0) / (g0 - g1);
    ts[3] = Math.abs(g0 - g2) < 1e-9 ? -1 : (f2 - f0) / (g0 - g2);
    ts[4] = Math.abs(g1 - g2) < 1e-9 ? -1 : (f2 - f1) / (g1 - g2);
    let m = this.acc;
    for (let k = 0; k < 5; k++) {
      const t = ts[k];
      if (t < 0 || t > 1) continue;
      m = Math.max(m, Math.min(Math.min(f0 + g0 * t, f1 + g1 * t), f2 + g2 * t));
    }
    this.acc = m;
  }
  private boxT = new Float64Array(5);
  private anchorC = V();
  /** The air's push and the motion's offsets on the hand, as last placed. */
  private pushL = V();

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
    this.work.solve++;
    const S = this.S.copy(SHOULDER).add(this.torso);
    const W = this.W;
    const n = this.nC.subVectors(W, S);
    let dist = Math.sqrt(n.x * n.x + n.y * n.y + n.z * n.z);
    // (The lean follows the reach over a moment: the body moves slower than the arm.)
    // (The helpers' arithmetic written out here, as at the other busy places below: this runs dozens of
    // times a frame, and each call of a small helper with a computed number made a little garbage.)
    let sm = (dist - D_MAX * 0.85) / (D_MAX + this.leanMax - D_MAX * 0.85);
    sm = sm < 0 ? 0 : sm > 1 ? 1 : sm;
    const leanTo = this.leanMax * (sm * sm * (3 - 2 * sm));
    if (keep) this.leanS += (leanTo - this.leanS) * Math.min(1, this.dtC * 7);
    const lean = this.leanS;
    if (lean > 1e-6) {
      // (Toward the hand along the seat, and up a little for a high reach: sitting up and over.)
      const h = this.upC.set(n.x, Math.max(0, n.y) * 0.5, n.z).normalize();
      S.addScaledVector(h, lean);
      n.subVectors(W, S);
      dist = Math.sqrt(n.x * n.x + n.y * n.y + n.z * n.z);
    }
    n.divideScalar(Math.max(1e-6, dist));
    const raw = dist;
    // Too close to the shoulder to bend that far: the hand is held out ahead instead (forward and
    // toward the window), the nearer it was asked the more so; never flipping about the shoulder.
    const dMin = this.dMin;
    if (dist < dMin) n.lerp(AHEAD, 1 - dist / dMin).normalize();
    // (Easing into full stretch, not stopping at it: nearly straight, the elbow swings far for each
    // millimetre the wrist moves, so the last few centimetres of reach come slower.)
    {
      const lo = dMin - 0.04;
      const m = (D_MAX - lo) * 0.09;
      if (dist > D_MAX - m) dist = D_MAX - m * Math.exp(-(dist - (D_MAX - m)) / m);
      else if (dist < lo + m) dist = lo + m * Math.exp(-(lo + m - dist) / m);
      dist = dist < dMin ? dMin : dist > D_MAX ? D_MAX : dist;
    }
    // (Held short of where it was asked by more than a few millimetres: at a limit.)
    let limited = raw - dist > 0.004 || raw < dMin - 0.004;
    let ca = (UPPER * UPPER + dist * dist - FORE * FORE) / (2 * UPPER * dist);
    ca = ca < -1 ? -1 : ca > 1 ? 1 : ca;
    const sa = Math.sqrt(1 - ca * ca);
    // The swivel: turning the palm up tucks the elbow in toward the child's side a little.
    // (Only once the palm is well past level: a small roll, a wave's, the forearm gives on its own.)
    let sq = (this.wRoll / Math.PI - 0.15) / (0.95 - 0.15);
    sq = sq < 0 ? 0 : sq > 1 ? 1 : sq;
    const sw = SWIVEL * (sq * sq * (3 - 2 * sq));
    // (The elbow's search, below, reads these: it is a method of its own, not a closure made on every call.)
    this.svDist = dist;
    this.svCa = ca;
    this.svSa = sa;
    this.svSw = sw;
    let fresh = false;
    for (let it = 0; it < 8; it++) {
      this.elbowStep(keep);
      const rise = this.rise;
      fresh = true;
      if (rise <= this.riseMax + 1e-4) break;
      // Too high: the wrist comes down about the shoulder (its distance kept) by as much.
      this.tiltN(-(rise - this.riseMax) * 1.05);
      limited = true;
      fresh = false;
    }
    if (!fresh) this.elbowStep(keep);
    if (keep) {
      if (this.dtC > 1e-6) this.phiV = Math.atan2(Math.sin(this.phiC - this.phiS), Math.cos(this.phiC - this.phiS)) / this.dtC;
      this.phiS = this.phiC;
      this.stretched = limited;
    }
  }
  // The solve's state for the elbow's search (solveArm sets it, elbowStep and the methods under it read it).
  private svDist = 0;
  private svCa = 0;
  private svSa = 0;
  private svSw = 0;
  /** The elbow's circle cut by a limit (limitPhi): the swing's size and angle. */
  private lmR = 0;
  private lmBase = 0;
  /** Where the elbow may go in z: the limit the swivel search is scored against (costAt). */
  private csZL = 0;
  /** The elbow at the swivel the palm asks, unless that puts it where it can't be (limitPhi's `near`). */
  private nearPhi(x: number): number {
    return this.phiS + Math.atan2(Math.sin(x - this.phiS), Math.cos(x - this.phiS));
  }
  /**
   * Math.hypot(hx, hy) into hr (body3d.ts hypot2: the same numbers as Chrome's own): its own method that takes and gives its numbers in
   * fields, since the solve asks for it a few times for each of its trials, and a call with computed numbers
   * makes a little garbage each time.
   */
  private hx = 0;
  private hy = 0;
  private hr = 0;
  private hyp(): void {
    const x = this.hx;
    const y = this.hy;
    const ax = Math.abs(x);
    const ay = Math.abs(y);
    let max = 0;
    if (ax > max) max = ax;
    if (ay > max) max = ay;
    if (max === Infinity) this.hr = Infinity;
    else if (x !== x || y !== y) this.hr = NaN;
    else if (max === 0) this.hr = 0;
    else {
      let n = ax / max;
      let summand = n * n;
      const prelim = summand;
      const comp = prelim - 0 - summand;
      const sum = prelim;
      n = ay / max;
      summand = n * n - comp;
      this.hr = Math.sqrt(sum + summand) * max;
    }
  }
  /** The limit limitPhi cuts the elbow's circle at (z), and the swivel it comes to. */
  private lzMax = 0;
  private lphi = 0;
  private limitPhi(): void {
    const zMax = this.lzMax;
    const sw = this.svSw;
    const C = this.cC;
    const R = this.lmR;
    const base = this.lmBase;
    if (C.z + R * Math.cos(sw - base) <= zMax || R < 1e-6) {
      this.lphi = sw;
      return;
    }
    let oc = (zMax - C.z) / R;
    oc = oc < -1 ? -1 : oc > 1 ? 1 : oc;
    const off = Math.acos(oc);
    // (nearPhi, written out: the swivel x nearest where the elbow was, going round the circle)
    const ph = this.phiS;
    const x1p = base + off;
    const x2p = base - off;
    const p1 = ph + Math.atan2(Math.sin(x1p - ph), Math.cos(x1p - ph));
    const p2 = ph + Math.atan2(Math.sin(x2p - ph), Math.cos(x2p - ph));
    // (The one nearer the swivel asked; where the two are nearly as near, the one nearer where
    // it was, so it never flips side to side.)
    const d1 = Math.abs(Math.atan2(Math.sin(p1 - sw), Math.cos(p1 - sw)));
    const d2 = Math.abs(Math.atan2(Math.sin(p2 - sw), Math.cos(p2 - sw)));
    if (Math.abs(d1 - d2) > 0.4) {
      this.lphi = d1 < d2 ? p1 : p2;
      return;
    }
    // (Nearly as near: the one with the elbow further back, as an arm out of a window holds it,
    // the point of the elbow down and back, not swung forward and in across the child, which
    // seen from the eye is the elbow bending the wrong way. Which was chosen before only breaks a
    // near tie, so the choice doesn't depend on where the hand came from.)
    const x1 = this.elbowAt(p1, this.eaC).x;
    const x2 = this.elbowAt(p2, this.eaC).x;
    if (Math.abs(x1 - x2) > 0.01) {
      this.lphi = x1 < x2 ? p1 : p2;
      return;
    }
    this.lphi = Math.abs(p1 - this.phiS) <= Math.abs(p2 - this.phiS) ? p1 : p2;
  }
  /** How far the arm as it is goes into the door, through the frame, or (the window up, the elbow out past the door's inner face or the wrist past the glass) past the glass: in `acc`. */
  private intoAcc(): void {
    const S = this.S, E = this.E, W = this.W;
    this.acc = 0;
    this.inDoorAcc(S, E, R_UP, R_UP_V);
    this.inDoorAcc(E, W, R_FORE, R_FORE_V);
    this.throughAcc(S, E, R_UP, R_UP_V);
    this.throughAcc(E, W, R_FORE, R_FORE_V);
    if (this.glassG > 0) this.acc = Math.max(this.acc, Math.max(0, E.z + R_ELBOW - Z_DOOR_IN, W.z + R_FORE - WIN_Z));
  }
  /** What a swivel p costs, in the search over the whole range the elbow may take (elbowStep). */
  private cost = 0;
  /** How much the elbow would rather stay where it is: far more once it lies on the door, where a finger's walk shouldn't roll it over. */
  private stay = 0.05;
  private costAt(p: number): void {
    const E = this.E, W = this.W;
    const sw = this.svSw;
    this.work.cost++;
    this.elbowAt(p, E);
    const d = Math.atan2(Math.sin(p - sw), Math.cos(p - sw));
    // (The point of the elbow, out from the shoulder-to-wrist line: forward of it, or in toward
    // the child's middle, is the arm turned the wrong way round.)
    const rr = Math.max(1e-4, this.rrC);
    const fwd = (E.x - this.cC.x) / rr, inb = (this.cC.z - E.z) / rr;
    // (And the forearm's twist the hand needs with the elbow there, within what a forearm turns:
    // an elbow swung round so the palm-down hand would need the forearm turned past its range
    // gives a wrist bent and twisted out of true.)
    const fa = this.scA.subVectors(W, E).normalize();
    const ye = this.elbowBack(fa, this.scB);
    const yn = this.palmDown(fa, this.scC);
    const need = Math.atan2(this.scD.crossVectors(ye, yn).dot(fa), ye.dot(yn)) + this.wRoll;
    const past = Math.max(0, need - TW_MAX, TW_MIN - need);
    this.intoAcc();
    // (And a little for being away from where the elbow is: between two places as good, it stays.)
    const dn = Math.atan2(Math.sin(p - this.phiS), Math.cos(p - this.phiS));
    this.cost = 40 * (this.acc + Math.max(0, E.z - this.csZL)) + 0.02 * d * d + this.stay * dn * dn + 0.5 * Math.max(0, fwd) + 0.5 * Math.max(0, inb) + 2 * past;
  }
  /** The wrist comes down about the shoulder by `de` (radians), its distance kept. */
  private tiltN(de: number): void {
    const n = this.nC;
    const e = Math.asin(clamp(n.y, -1, 1)) + de;
    const hl = hypot2(n.x, n.z) || 1e-6;
    n.set((n.x / hl) * Math.cos(e), Math.sin(e), (n.z / hl) * Math.cos(e));
  }
  /** The elbow for the wrist the solve has asked of the arm (svDist along nC): returns how far above horizontal the upper arm rises. */
  private rise = 0;
  private elbowStep(keep: boolean): void {
    const S = this.S, E = this.E, W = this.W, n = this.nC;
    const dist = this.svDist;
    const sw = this.svSw;
    W.copy(S).addScaledVector(n, dist);
    this.frame(S, n, this.svCa, this.svSa);
    // The swivel the palm asks, unless that puts the elbow where it can't be: in the car it stays
    // off the door (in from its inner face), and it rests out over the lowered glass only when it's
    // clear above the lip (eased between the two by how clear), never further out than the hand
    // (no elbow out of the window with the hand back in the car). Where the swivel asked would
    // put it further out, the elbow's circle is cut at that limit, in closed form, and of the two
    // swivels there the one nearer where it was is kept (so it never flips side to side).
    const A = this.rrC * this.pC.z;
    const B = this.rrC * this.sideC.z;
    this.hx = A;
    this.hy = B;
    this.hyp();
    this.lmR = this.hr;
    this.lmBase = Math.atan2(B, A);
    const zIn = WIN_Z - DOOR_IN - R_UP;
    // (Out by the fingertips' place, not the wrist's: the wrist moves as the hand turns with the
    // elbow, and held to it the two chased each other in toward the door.)
    // (The window up, never out past the door's inner face: the glass is there.)
    let zOut = Math.max(zIn, Math.min(WIN_Z + ELBOW_OUT, this.T.z - 0.06));
    const gl = this.glassG;
    if (gl > 0) zOut += (zIn - zOut) * gl;
    this.lzMax = zOut;
    this.limitPhi();
    this.elbowAt(this.lphi, E);
    // (smooth(-0.02, 0.01, ...) and sillY, written out)
    let ov = (E.y - R_ELBOW - (this.win.sc + this.win.sd * E.x - LIP_GIVE) - -0.02) / (0.01 - -0.02);
    ov = ov < 0 ? 0 : ov > 1 ? 1 : ov;
    let over = ov * ov * (3 - 2 * ov);
    // (Resting, the elbow is let out over the door's top, and the search finds it lying there.)
    if (keep && this.rest.arm > over) over = this.rest.arm;
    const zL = zIn + (zOut - zIn) * over;
    this.csZL = zL;
    this.lzMax = zL;
    this.limitPhi();
    let phi = this.lphi;
    let swingTo: number | null = null;
    this.allowedRange(S, W);
    const lo = this.arLo, hi = this.arHi;
    const mid = (lo + hi) / 2;
    // Where the upper arm or the forearm would still lie in the door's top or cross the frame
    // there (the elbow in the car, the hand out over a low lip), the swivel that clears them
    // best within this moment's turn (and the line): the forearm lifted over the door.
    // For the pose drawn, the swivel it heads for is chosen over the whole range the elbow may
    // take (below the line), not near where it is: clear of the door and the frame first, then
    // near the swivel asked (the pole's, as the palm turns), then with the elbow back rather than
    // forward. So it is the same however the hand got there: before, coming from one side the
    // elbow settled out by the door, from the other swung forward and in across the child, which
    // from the eye looks like the elbow bending the wrong way.
    // (A trial placement searches the same way, only coarser: it must find the arm that will be drawn there.)
    if (gl < 0.5) {
      const N = keep ? 16 : 8;
      let best = Infinity;
      let bp = phi;
      for (let i = 0; i <= N; i++) {
        const p = lo + ((hi - lo) * i) / N;
        this.costAt(p);
        const c = this.cost;
        if (c < best) (best = c), (bp = p);
      }
      // (Then between those: left at the nearest, the elbow hopped from one to the next and back, a few
      // degrees every frame.)
      for (let st = (hi - lo) / (2 * N), i = 0; i < (keep ? 6 : 2); i++, st /= 2) {
        const at = bp;
        for (let sd = -1; sd <= 1; sd += 2) {
          const p = at + sd * st;
          if (p < lo || p > hi) continue;
          this.costAt(p);
          const c = this.cost;
          if (c < best) (best = c), (bp = p);
        }
      }
      // (clamp(wrapped angle, lo - mid, hi - mid) written out, as at the two places below: the helper is
      // a call with computed numbers, and these make garbage each time.)
      let cw = Math.atan2(Math.sin(phi - mid), Math.cos(phi - mid));
      const c0 = lo - mid, c1 = hi - mid;
      cw = cw < c0 ? c0 : cw > c1 ? c1 : cw;
      const pc = mid + cw;
      this.costAt(pc);
      if (this.cost <= best + 1e-6) bp = pc;
      phi = bp;
      swingTo = bp;
    }
    // (Turning at most so fast, every round: the elbow glides round, never jumps.)
    // (Only for the pose drawn: the trial placements, which decide how far out the hand can go,
    // see the swivel the arm would take there, not where it is on its way.)
    const turn = this.turning ? PHI_RATE * this.dtC : Math.PI;
    {
      let tw = Math.atan2(Math.sin(phi - this.phiS), Math.cos(phi - this.phiS));
      const nt = -turn;
      // (Sprung, as the rest of the arm is: it sets off and arrives gently, never stepping.)
      if (this.turning) tw = (this.phiV + (PHI_W * PHI_W * tw - 2 * PHI_W * this.phiV) * this.dtC) * this.dtC;
      tw = tw < nt ? nt : tw > turn ? turn : tw;
      phi = this.phiS + tw;
    }
    // ...and always below the shoulder-to-wrist line: a hard limit, last.
    {
      let rw = Math.atan2(Math.sin(phi - mid), Math.cos(phi - mid));
      const r0 = lo - mid, r1 = hi - mid;
      rw = rw < r0 ? r0 : rw > r1 ? r1 : rw;
      phi = mid + rw;
    }
    this.elbowAt(phi, E);
    this.intoAcc();
    let worst = this.acc;
    // (Swinging round to the right side from the wrong one, the elbow may brush the door on the way
    // for a moment: held to clearing it at every step, it was trapped where it was.)
    const swinging = SWING_FREE && swingTo !== null && Math.abs(Math.atan2(Math.sin(swingTo - this.phiS), Math.cos(swingTo - this.phiS))) > 0.35;
    // (Not with the window down: the search above has weighed the door already, and picking again here moved
    // the elbow all a frame's turn at once. Nor for a trial there, which searches the same way.)
    if (worst > 0 && !swinging && gl >= 0.5) {
      const at = Math.atan2(Math.sin(this.phiS - mid), Math.cos(this.phiS - mid));
      const a0 = Math.max(lo - mid, at - turn);
      const a1 = Math.min(hi - mid, at + turn);
      let best = phi;
      for (let i = 0; i <= 8 && a1 > a0; i++) {
        const p = mid + a0 + ((a1 - a0) * i) / 8;
        this.elbowAt(p, E);
        this.intoAcc();
        const v = this.acc + 1e-4 * Math.abs(p - phi);
        if (v < worst) (worst = v), (best = p);
      }
      phi = best;
      this.elbowAt(phi, E);
    }
    this.phiC = phi;
    let rs = (E.y - S.y) / UPPER;
    rs = rs < -1 ? -1 : rs > 1 ? 1 : rs;
    this.rise = Math.asin(rs);
  }
  // The last pose drawn (the guard's): shoulder, wrist, elbow, swivel, and how far into the car it was.
  private gS = V();
  private gW = V();
  private gE = V();
  private gPhi = 0;
  private gQ = new THREE.Quaternion();
  private gOK = false;
  private nS = V();
  private nW = V();
  private nQ = new THREE.Quaternion();
  private gTip = V();
  /**
   * Whatever the solve asked, the arm drawn this frame never jumps: the elbow moves at most
   * ELBOW_STEP a frame (at 60 fps; in proportion when frames are longer, down to 30 fps, so a phone
   * drawing 30 frames a second gets the same quick arm, not one at half speed) and the wrist
   * at most a little over twice that. Where the solve moved further (the window coming up, a
   * gesture's new grip, a swivel the door forced), the arm goes from the last pose toward it only
   * that far (shoulder, wrist, swivel and hand together, the elbow kept below the line), and the
   * rest of the way over the next frames. (Inside the reach main.ts keeps the hand to, it seldom
   * has to.) Sets `pen` as drawn. Returns how much of the way it went.
   */
  private guard(dt: number): number {
    const cap = clamp(ELBOW_STEP * dt * 60, 0.004, ELBOW_STEP * 2);
    const wcap = 2.2 * cap;
    let got = 1;
    if (this.gOK && !this.guardFine(cap, wcap)) {
      this.nS.copy(this.S);
      this.nW.copy(this.W);
      this.nQ.copy(this.handQ);
      const nPhi = this.phiS;
      let lo = 0;
      let hi = 1;
      for (let i = 0; i < 10; i++) {
        const mid = (lo + hi) / 2;
        this.blend(mid, nPhi);
        if (this.guardFine(cap, wcap)) lo = mid;
        else hi = mid;
      }
      this.blend(lo, nPhi);
      got = lo;
    }
    this.clearInto();
    this.pen = this.acc;
    this.gS.copy(this.S);
    this.gW.copy(this.W);
    this.gE.copy(this.E);
    this.gPhi = this.phiS;
    this.gQ.copy(this.handQ);
    this.gOK = true;
    return got;
  }
  /** Whether the elbow and the wrist are within a step of where they were last drawn. */
  private guardFine(cap: number, wcap: number): boolean {
    return this.E.distanceTo(this.gE) <= cap && this.W.distanceTo(this.gW) <= wcap;
  }
  /** The pose k of the way from the last one drawn to the one solved (swivel `nPhi`), the elbow kept below the line. */
  private blend(k: number, nPhi: number): void {
    const S = this.S.lerpVectors(this.gS, this.nS, k);
    const W = this.W.lerpVectors(this.gW, this.nW, k);
    const n = this.nC.subVectors(W, S);
    let dist = n.length();
    n.divideScalar(Math.max(1e-6, dist));
    dist = clamp(dist, this.dMin, D_MAX);
    W.copy(S).addScaledVector(n, dist);
    const ca = clamp((UPPER * UPPER + dist * dist - FORE * FORE) / (2 * UPPER * dist), -1, 1);
    this.frame(S, n, ca, Math.sqrt(1 - ca * ca));
    this.allowedRange(S, W);
    const lo = this.arLo, hi = this.arHi;
    const mid = (lo + hi) / 2;
    const d = this.gPhi + Math.atan2(Math.sin(nPhi - this.gPhi), Math.cos(nPhi - this.gPhi)) * k - mid;
    const phi = mid + clamp(Math.atan2(Math.sin(d), Math.cos(d)), lo - mid, hi - mid);
    this.elbowAt(phi, this.E);
    this.phiS = phi;
    // (The hand turns from where it was by as much: at k = 0 the arm is exactly as last drawn.)
    this.handQ.copy(this.gQ).slerp(this.nQ, k);
  }
  /** The elbow's circle for a shoulder S, a unit direction n to the wrist and the elbow's angle there (cos, sin). */
  private frame(S: THREE.Vector3, n: THREE.Vector3, ca: number, sa: number): void {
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
  private rrC = 0;
  private eaC = V();
  private scA = V();
  private scB = V();
  private scC = V();
  private scD = V();
  /** The swivel is turning at its own pace (the pose drawn), not taken at once (a trial placement). */
  private turning = false;
  /** The elbow on its circle at swivel φ (radians from the pole). */
  private elbowAt(phi: number, out: THREE.Vector3): THREE.Vector3 {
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
   * The swivels that keep the elbow at least BELOW_MIN below the shoulder-to-wrist line (or as far
   * below as a nearly straight arm allows): an arc about straight down. The elbow's height off the
   * line is rr (cos φ pole.y + sin φ side.y) = rr R cos(φ − β).
   */
  /**
   * The swivels the elbow may take: below the shoulder-to-wrist line (belowRange) and, of those, the
   * ones where the eye sees it below that line too (seenRange): from the child's eye the elbow never
   * crosses to the far side of the arm, which reads as the elbow bending the wrong way. (Where the two
   * don't meet, as a nearly straight arm's tiny circle may not, below the line alone.)
   */
  private allowedRange(S: THREE.Vector3, W: THREE.Vector3): void {
    this.belowRange();
    let lo = this.brLo, hi = this.brHi;
    // (Of those, the elbow swung in toward the child's middle by at most IN_MAX from straight down:
    // past that the forearm folds back up across the chest, the point of the elbow forward and in,
    // which is the arm bent the wrong way round. Outward, toward the door, as far as below the line
    // allows. Which way the swivel turns the elbow in: the side of the circle at straight down.)
    if (this.rrC > 1e-5) {
      const mid = (lo + hi) / 2;
      const h1 = (hi - lo) / 2;
      const dz = -Math.sin(mid) * this.pC.z + Math.cos(mid) * this.sideC.z;
      const lim = Math.min(h1, IN_MAX);
      if (dz < 0) hi = mid + lim;
      else lo = mid - lim;
    }
    this.arLo = lo;
    this.arHi = hi;
    // (And where the eye sees it below the line too, where the two meet.)
    if (!this.seenRange(S, W)) return;
    const mid = (lo + hi) / 2;
    const h1 = (hi - lo) / 2;
    const d = Math.atan2(Math.sin(this.srMid - mid), Math.cos(this.srMid - mid));
    const a = Math.max(-h1, d - this.srHalf);
    const b = Math.min(h1, d + this.srHalf);
    if (a > b) return;
    this.arLo = mid + a;
    this.arHi = mid + b;
  }
  /** The swivels allowedRange found: the least and the most (radians). */
  private arLo = 0;
  private arHi = 0;
  /** belowRange's, and seenRange's (the middle and the half-width). */
  private brLo = 0;
  private brHi = 0;
  private srMid = 0;
  private srHalf = 0;
  /**
   * The swivels (middle, half-width: srMid, srHalf) where the elbow is seen from the eye below the shoulder-to-wrist
   * line by a margin: the side of the plane through the eye, the shoulder and the wrist the elbow lies
   * on is a sinusoid in the swivel, Rv cos(φ − βv), wanted ≤ −m. False when it can't be told (the eye on
   * the line, or no eye yet).
   */
  private seenRange(S: THREE.Vector3, W: THREE.Vector3): boolean {
    const cam = this.camC;
    if (!cam || this.rrC < 1e-5) return false;
    const e = cam.position;
    const s3 = this.srA.subVectors(S, e);
    const w3 = this.srB.subVectors(W, e);
    const nv = this.srC.crossVectors(s3, w3);
    const nl = nv.length();
    if (nl < 1e-8) return false;
    nv.divideScalar(nl);
    const A = this.rrC * this.pC.dot(nv);
    const B = this.rrC * this.sideC.dot(nv);
    this.hx = A;
    this.hy = B;
    this.hyp();
    const Rv = this.hr;
    if (Rv < 1e-5) return false;
    // (The margin, as the side's measure has it (hand3d-check.ts eyeSide: normalised by the distances
    // from the eye), about the elbow's distance: a little past the line, or as far as a nearly
    // straight arm's small circle goes.)
    const m = Math.min(SEEN_MIN * this.cC.distanceTo(e), 0.5 * Rv);
    let cv = -m / Rv;
    cv = cv < -1 ? -1 : cv > 1 ? 1 : cv;
    const half = Math.PI - Math.acos(cv);
    const beta = Math.atan2(B, A);
    this.srMid = beta + Math.PI;
    this.srHalf = half;
    return true;
  }
  private srA = V();
  private srB = V();
  private srC = V();
  private belowRange(): void {
    const p = this.pC, s = this.sideC;
    this.hx = p.y;
    this.hy = s.y;
    this.hyp();
    const R = this.hr;
    const beta = Math.atan2(s.y, p.y);
    if (R < 1e-4 || this.rrC < 1e-5) {
      this.brLo = beta + Math.PI - 1.2;
      this.brHi = beta + Math.PI + 1.2;
      return;
    }
    const m = Math.min(BELOW_MIN, 0.5 * this.rrC * R);
    let cv = -m / (this.rrC * R);
    cv = cv < -1 ? -1 : cv > 1 ? 1 : cv;
    const half = Math.PI - Math.acos(cv);
    // (Expressed near the pole, φ = 0, so the swivel's numbers stay small.)
    let mid = beta + Math.PI;
    mid = Math.atan2(Math.sin(mid), Math.cos(mid));
    this.brLo = mid - half;
    this.brHi = mid + half;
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
  /** How fast the swivel is turning (radians/s). */
  private phiV = 0;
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
    // (The dot products, the soft knee and the turn about the forearm written out: this runs a hundred
    // times a frame, and each call with a computed number made a little garbage.)
    const zb = this.zbC.crossVectors(Ye, Yn);
    this.offC = Math.atan2(zb.x * a.x + zb.y * a.y + zb.z * a.z, Ye.x * Yn.x + Ye.y * Yn.y + Ye.z * Yn.z);
    {
      const v = this.offC + this.wRoll;
      const m = (TW_MAX - TW_MIN) * 0.12;
      this.twC = v > TW_MAX - m ? TW_MAX - m * Math.exp(-(v - (TW_MAX - m)) / m) : v < TW_MIN + m ? TW_MIN + m * Math.exp(-(TW_MIN + m - v) / m) : v;
    }
    const roll = this.twC - this.offC;
    const Zn = this.znC.crossVectors(a, Yn);
    const Y = this.ybC;
    {
      const c = Math.cos(roll);
      const sn = Math.sin(roll);
      Y.x = Yn.x * c;
      Y.y = Yn.y * c;
      Y.z = Yn.z * c;
      Y.x += Zn.x * sn;
      Y.y += Zn.y * sn;
      Y.z += Zn.z * sn;
    }
    basisInto(this.fa3, a, Y, this.zbC.crossVectors(a, Y));
    this.q2.setFromRotationMatrix(this.fa3);
    // H = forearm · Ry(-dev) · Rz(ext)  (the two turns are worked out once a frame, in wrist)
    this.handQ.copy(this.q2).multiply(this.qdW).multiply(this.qeW);
    // The window up: the hand bent at the wrist to point along the line from low by the child's side
    // (where the elbow hangs) to the fingertip, tipped toward the glass: the finger to the pane, not
    // wherever the forearm happens to point. (Set by where the fingertip goes, not by the arm, so
    // the wrist's place doesn't chase the forearm's turn.)
    const g = this.glassG;
    if (g > 0) {
      const d = this.hdC.subVectors(this.T, this.hpC.copy(SHOULDER).add(this.torso).add(IN.pivot)).normalize();
      d.z += IN.toward;
      d.normalize();
      const hx = this.hxC.set(1, 0, 0).applyQuaternion(this.handQ);
      const want = this.hwC.copy(hx).lerp(d, g).normalize();
      this.handQ.premultiply(this.qsC.setFromUnitVectors(hx, want));
    }
    // (Within the wrist's range here, inside the solve's rounds: the wrist's place then follows the
    // hand as it can be held, and the fingertip still goes where it was asked. pose() checks again.)
    const held = this.wristHeld;
    this.wristGuard(a, this.elbowBack(a, this.yeC));
    this.wristHeld = held;
  }
  private gPrevG = 0;
  /** The index finger's pad, where it is nearest the glass (car space, as drawn: from its last bone). */
  padContact(out: THREE.Vector3): THREE.Vector3 {
    const b = this.bones[B_FINGER + 2].matrix;
    const f = FINGERS[0];
    const p0 = this.pcA.setFromMatrixPosition(b);
    const x = this.pcX.setFromMatrixColumn(b, 0).normalize();
    const p1 = this.pcB.copy(p0).addScaledVector(x, f.len[2] - f.r[3] * 0.85);
    // (A round cone's highest point toward the glass is over one of its ends.)
    return p0.z + f.r[2] > p1.z + f.r[3] ? out.copy(p0).setZ(p0.z + f.r[2]) : out.copy(p1).setZ(p1.z + f.r[3]);
  }
  private pcA = V();
  private pcB = V();
  private pcX = V();
  private padC = V();
  /** How far the index finger's pad reaches past the pose's anchor toward the glass (m, car z; as last drawn). */
  private padOff = 0.011;
  /** How far in from the glass's plane (m) the anchor is held for the pad to touch it (IN.touch: the skin's gap). */
  private touchD(): number {
    return clamp(IN.touch + this.padOff, 0.002, 0.025);
  }
  /** The elbow's swivel as last drawn, measured about this frame's pole (the swivel drawn and the guard's). */
  private rePhi(): void {
    const n = this.nC.subVectors(this.gW, this.gS);
    const d = n.length();
    if (d < 1e-6) return;
    n.divideScalar(d);
    const P = this.poleV;
    const pole = this.pC.copy(P).addScaledVector(n, -n.dot(P)).normalize();
    const side = this.sideC.crossVectors(n, pole);
    const e = this.hdC.subVectors(this.gE, this.gS);
    e.addScaledVector(n, -e.dot(n));
    if (e.lengthSq() < 1e-10) return;
    this.phiS = this.gPhi = Math.atan2(e.dot(side), e.dot(pole));
  }
  private hdC = V();
  private hpC = V();
  private hxC = V();
  private hwC = V();
  private qsC = new THREE.Quaternion();
  /**
   * Across forearm `a`: the back of a palm-down hand. Facing the sky (world up across the forearm),
   * as a hand held flat in the wind is; where the forearm is near upright and "up across it" means
   * little, away from the point of the elbow instead (the forearm pronated).
   */
  private palmDown(a: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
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
  private elbowBack(a: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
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
  private pdC = V();
  private aC = V();
  private ynC = V();
  private znC = V();
  private ybC = V();
  private zbC = V();

  /** How far past the glass's plane (m) the elbow, the wrist, the knuckles or the fingertip go, each by its thickness (≤ 0: in front of it). */
  private gpK = V();
  glassPen(): number {
    const k = this.gpK.set(0.06, 0, 0).applyQuaternion(this.handQ).add(this.W);
    return Math.max(this.E.z + R_ELBOW, this.W.z + R_FORE, k.z + 0.012, this.T.z + this.padOff) - WIN_Z;
  }
  /** How far (m) the arm passes outside the window opening where it crosses the window's plane: 0 when clear. */
  private pen = 0;
  /**
   * Where segment a-b crosses the window plane, how far that point is outside the opening
   * (the painted window measured onto the plane: the divider post behind, the B-pillar in front,
   * the glass's top edge below, the frame above), with a margin for the arm's thickness. 0: clear
   * (or no crossing).
   */
  private throughAcc(a: THREE.Vector3, b: THREE.Vector3, r: number, rv: number): void {
    if ((a.z - WIN_Z) * (b.z - WIN_Z) >= 0) return;
    const t = (WIN_Z - a.z) / (b.z - a.z);
    const x = a.x + (b.x - a.x) * t;
    const y = a.y + (b.y - a.y) * t;
    const w = this.win;
    const xr = w.ra + w.rb * y;
    const xf = w.fa + w.fb * y;
    // (The frame's top is above the picture: nothing reachable crosses it.)
    let m = Math.max(this.acc, xr + r - x);
    m = Math.max(m, x - (xf - r));
    this.acc = Math.max(m, w.sc + w.sd * x - LIP_GIVE + rv - y);
  }

  private fa3 = new THREE.Matrix4();
  private qd = new THREE.Quaternion();
  private qe = new THREE.Quaternion();

  /** Finger k's angles, in fAng: fan, then the knuckle, middle and last joints. */
  private fAng = new Float64Array(4);
  private fingerAngles(ch: Float32Array, k: number): void {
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
  private tAng = new Float64Array(5);
  private tWork = new Float64Array(5);
  private tSolved = new Float64Array(5);
  private tcM = [0, 1, 2].map(() => new THREE.Matrix4());
  /**
   * What the thumb is asked to reach: 0..2 where its pad (the middle of the ball of its tip) goes; 3..5 where its last
   * joint goes, 6 how much that counts; 7..9 which way its nail faces, 10 how much that counts.
   */
  private tGoal = new Float64Array(11);
  private tPinch = new Float64Array(11);
  private tSeed = new Float64Array(5);
  private thumbAngles(ch: Float32Array): void {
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
  private tOn = new Float64Array(6);
  private onFinger(ch: Float32Array, k: number, rise: number): void {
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
  private foldGoal(ch: Float32Array): number {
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
  private pinchGoal(ch: Float32Array, g: Float64Array): void {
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

  private tJ = new Float64Array(45);
  private tR = new Float64Array(9);
  private tH = new Float64Array(25);
  private tG = new Float64Array(5);
  private tP = new Float64Array(12);
  private tY = V();
  private tZ = V();
  private tT = V();
  /**
   * The thumb's five angles that bring it nearest the goal `g` (hand frame), in tSolved: a few damped least-squares
   * steps from `a0`, held toward it, so the answer moves smoothly as the fingers do.
   * (It was a search in fixed steps of angle: it stopped short, and jumped from one step to the next.)
   */
  private reachThumb(a0: Float64Array, g: Float64Array): void {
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
  private ttQ = new THREE.Quaternion();
  private ttV = V();

  private qY = new THREE.Quaternion();
  private qZ = new THREE.Quaternion();
  private Yax = new THREE.Vector3(0, 1, 0);
  private Zax = new THREE.Vector3(0, 0, 1);
  private fcQ = new THREE.Quaternion();
  private fcV = V();
  private fcRes = V();
  /** Finger k's bones in the hand's frame for a set of channels; returns the tip (in `res`). */
  private fingerChain(ch: Float32Array, k: number, out: THREE.Matrix4[] | null, res: THREE.Vector3 = this.fcRes): THREE.Vector3 {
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
  private Xax = new THREE.Vector3(1, 0, 0);
  private qX = new THREE.Quaternion();
  private qR = new THREE.Quaternion();
  private tcQ = new THREE.Quaternion();
  private tcV = V();
  private tcRes = V();
  private tWas = new Float64Array(5);
  private tSeen = false;
  private thumbChain(ch: Float32Array, out: THREE.Matrix4[], res: THREE.Vector3, dt: number): THREE.Vector3 {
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

  private alIdx = V();
  private alOut = V();
  private alA = V();
  private alB = V();
  /**
   * The base pose's anchor in the hand's frame, blended as the poses blend (as the painted hand did).
   * (A pinch's is where the pads meet, from the index alone: the thumb is found by trial, and as the fingers open
   * its tip wanders by a centimetre a frame, which moved the whole hand.)
   */
  private anchorLocal(): THREE.Vector3 {
    const M = this.motion;
    const ch = M.base;
    const idx = this.fingerChain(ch, 0, null, this.alIdx);
    const out = this.alOut.set(0, 0, 0);
    let sum = 0;
    for (let i = 0; i < POSES.length; i++) {
      const w = Math.max(0, M.w[i]);
      if (w < 1e-4) continue;
      const p = POSES[i];
      const mcp = FINGERS[0].mcp;
      const a = p === 'pinch' ? this.alA.set(idx.x + PINCH_AT[0], idx.y + PINCH_AT[1], idx.z + PINCH_AT[2]) : p === 'fist' ? this.alA.set(mcp[0], mcp[1], mcp[2]).add(this.alB.set(0.008, 0, 0)) : idx;
      out.addScaledVector(a, w);
      sum += w;
    }
    return sum > 0 ? out.multiplyScalar(1 / sum) : idx;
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
  private wristGuard(a: THREE.Vector3, Ye: THREE.Vector3): void {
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
  private wgX = V();
  private wgY = V();
  private wgZ = V();
  private wgT = V();

  private tmpM = [0, 1, 2].map(() => new THREE.Matrix4());
  private Hm = new THREE.Matrix4();
  private pA = V();
  private pYe = V();
  private pUa = V();
  private pHinge = V();
  private pUy = V();
  private pZ = V();
  private pAt = V();
  private pPos = V();
  private pSc = V();
  private pRot = new THREE.Quaternion();
  private setBone(i: number, p: THREE.Vector3, q: THREE.Quaternion): void {
    this.bones[i].matrix.compose(p, q, ONE);
    this.bones[i].matrixWorldNeedsUpdate = true;
  }
  /** Every bone's matrix (car space) from the solved arm and the drawn channels. */
  private pose(ch: Float32Array, dt: number): void {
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
      glass: r(this.glassG, 2),
      touch: r(this.touchK, 2),
      /** How far (m) past the glass's plane the elbow, wrist, knuckles or fingertip reach (each by its thickness): ≤ 0 clear. */
      glassPen: r(this.glassPen(), 4),
      tipZ: r(this.T.z - WIN_Z, 4),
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
      fingers: [0, 1, 2, 3].map((k) => (this.fingerAngles(D, k), Array.from(this.fAng).map(r))),
      thumb: (this.thumbAngles(D), Array.from(this.tAng).map(r)),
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
    // (Seen from outside only the arm is drawn: the rest of the child and the lower cabin are the back seat's.)
    this.body3d.root.visible = !cam;
    this.lower.mesh.visible = !cam;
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
  render(renderer: THREE.WebGLRenderer, camera: THREE.Camera, warp?: THREE.Texture, tunnel?: THREE.Color): void {
    this.rend = renderer;
    const rt = renderer.getRenderTarget();
    this.lower.prepare(warp, rt ? rt.width : 1, rt ? rt.height : 1, 1);
    if (tunnel) (this.body3d.mat.uniforms.uTun.value as THREE.Color).copy(tunnel);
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

  /**
   * Under the title card: the arm's pass drawn once into the bound target with all of it shown (the
   * legs and the chest, which are hidden until the child looks down, and the lower cabin), so their
   * shaders are compiled for this pass now, not with a hitch on the first look down mid-ride.
   * (Compiled with the world's scene they'd be the wrong programs: that scene has the sun's shadows.)
   */
  warm(renderer: THREE.WebGLRenderer, camera: THREE.Camera): void {
    const shown: [THREE.Object3D, boolean][] = [];
    this.root.traverse((o) => {
      shown.push([o, o.visible]);
      o.visible = true;
    });
    const fade = this.mat.uniforms.uFade.value;
    this.mat.uniforms.uFade.value = 1;
    const keep = camera.layers.mask;
    camera.layers.set(HAND_LAYER);
    this.root.updateMatrixWorld(true);
    renderer.render(this.root, camera);
    camera.layers.mask = keep;
    this.mat.uniforms.uFade.value = fade;
    for (const [o, v] of shown) o.visible = v;
  }
}
