// Interaction: click (or tap) a character and it reacts, in its own way.
//
//   picking    a click that wasn't a drag casts a ray from the camera against
//              the boxes of visible tagged characters (anything with
//              `userData.leave`), padded so tiny figures are easy to hit.
//   reactions  1-3 s gestures chosen from the character's personality: wave,
//              cheer, hop, bow, shrug, a snack from the pocket... never the
//              same twice in a row; repeated clicks escalate gently.
//   idles      now and then a character standing still does a tiny thing of
//              its own: glances round, yawns, waves at someone walking past.
//   icons      optional little pixel icons (heart, note, !, ?, zZ...) overhead; off by default.
//
// Everything is an overlay: after the scene's update the pose is saved and
// the reaction is applied on top; before the next update the saved pose is
// put back. So the activity underneath never knows, keeps running, and the
// pose is restored exactly when the reaction ends.
//
// Scenes can add their own: `registerReaction({...})` for a kind (set
// `userData.kind` on the creature), or `userData.reactions = [...]` on one
// object. See skill/SKILL.md ("Interaction and personality").
import * as THREE from 'three';
import { RNG, hash3 } from './rng';
import { box, lam } from './kit';
import type { PixelCamera } from './kit';
import type { World, Sfx, Activity } from './world';
import { Kind, Personality, Trait, personalityOf, weightOf, has, kindOf } from './personality';

// ---- Types ------------------------------------------------------------------------

/** The limbs a character may have (all optional: creatures vary). */
export interface Rig {
  group: THREE.Object3D;
  torso?: THREE.Object3D;
  armL?: THREE.Object3D;
  armR?: THREE.Object3D;
  legL?: THREE.Object3D;
  legR?: THREE.Object3D;
  head?: THREE.Object3D;
  neck?: THREE.Object3D;
  tail?: THREE.Object3D;
  body?: THREE.Object3D;
}

export type IconName = 'heart' | 'note' | 'bang' | 'question' | 'zz' | 'sparkle' | 'sweat' | 'anger' | 'crumb' | 'dots' | 'bubble';

/** What a reaction's pose function gets each frame. Change the rig's transforms freely: they are restored afterwards. */
export interface ReactCtx {
  obj: THREE.Object3D;
  rig: Rig;
  kind: Kind;
  p: Personality;
  /** Seconds since the start, its duration, progress 0..1 and an ease-in/ease-out envelope 0..1. */
  t: number;
  dur: number;
  u: number;
  k: number;
  dt: number;
  /** 1 for a click; smaller for a quiet idle expression. */
  amp: number;
  idle: boolean;
  /** Clicks on this character in a row (1, 2, 3...). */
  clicks: number;
  /** The character was walking when it started (don't turn it or step it aside). */
  moving: boolean;
  /** The arms are free (at rest, holding nothing): arm gestures are safe. */
  free: boolean;
  /** Yaw (in the parent's frame) that faces the viewer. */
  faceYaw: number;
  /** Eight numbers the reaction may use (set them in start()). */
  data: Float32Array;
  rng: RNG;
  world: World | null;
  view: PixelCamera | null;
  /** True on the one frame the reaction passes `sec` seconds. */
  at(sec: number): boolean;
  sound(s: Sfx): void;
  icon(name: IconName): void;
  /** In start(): also save and restore this object's transform (a fin, a nose, a lid). */
  track(o: THREE.Object3D): void;
}

export interface ReactionDef {
  id: string;
  /** Which kinds may do it ('*' = any). */
  kinds: readonly Kind[] | '*';
  /** Base odds (default 1) and extra odds per trait (primary counts fully, secondary half). */
  weight?: number;
  traits?: Partial<Record<Trait, number>>;
  /** Seconds [min, max]. */
  dur: [number, number];
  /** Needs free arms. */
  arms?: boolean;
  /** Needs the character to be standing still (it turns or steps). */
  still?: boolean;
  /** A bigger reaction, favoured on repeated clicks. */
  big?: boolean;
  /** Also usable as a quiet idle expression at this amplitude (0..1). */
  idle?: number;
  /** Icon shown shortly after it starts (a function can choose by personality). */
  icon?: IconName | ((p: Personality, c: ReactCtx) => IconName | null);
  /** Return false to decline (e.g. nowhere to step aside to). */
  start?(c: ReactCtx): boolean | void;
  pose(c: ReactCtx): void;
  end?(c: ReactCtx): void;
}

// ---- Small helpers (no allocations) -------------------------------------------------

const TAU = Math.PI * 2;
const sm = (v: number) => (v <= 0 ? 0 : v >= 1 ? 1 : v * v * (3 - 2 * v));
const bump = (u: number, a: number, b: number) => sm((u - a) / Math.max(1e-3, b - a));
/** Ease in over `a` seconds, out over `b`. */
const envelope = (t: number, dur: number, a = 0.25, b = 0.35) => sm(t / a) * sm((dur - t) / b);
type Ax = 'x' | 'y' | 'z';
/** Blend a rotation toward a value. */
function rot(o: THREE.Object3D | undefined, ax: Ax, v: number, w: number): void {
  if (o) o.rotation[ax] += (v - o.rotation[ax]) * w;
}
/** Turn toward a yaw the short way round. */
function turn(o: THREE.Object3D, yaw: number, w: number): void {
  const d = Math.atan2(Math.sin(yaw - o.rotation.y), Math.cos(yaw - o.rotation.y));
  o.rotation.y += d * w;
}
function face(c: ReactCtx, w = 0.9): void {
  if (!c.moving && !c.idle) turn(c.obj, c.faceYaw, c.k * w);
}
/** A squash and stretch of the whole body (1 = none). */
function squash(o: THREE.Object3D, s: number): void {
  o.scale.y *= s;
  const side = 1 + (1 - s) * 0.5;
  o.scale.x *= side;
  o.scale.z *= side;
}
/** Height offset in world units for a hop of `h` (scaled to the character). */
function lift(c: ReactCtx, h: number): void {
  c.obj.position.y += h * c.obj.scale.y;
}

// ---- The reactions ------------------------------------------------------------------

const PEOPLE: readonly Kind[] = ['person', 'child', 'elf', 'santa', 'mrs'];

const REACTIONS: ReactionDef[] = [
  // People ------------------------------------------------------------------------------
  {
    id: 'wave', kinds: PEOPLE, arms: true, weight: 1.5, idle: 0.5, dur: [1.6, 2.2],
    traits: { cheerful: 3, polite: 2, playful: 1, curious: 0.5 },
    icon: (p) => (has(p, 'cheerful') ? 'note' : 'heart'),
    start: (c) => void (c.idle || c.sound('chime')),
    pose(c) {
      face(c);
      rot(c.rig.armR, 'z', 2.6 + Math.sin(c.t * 10) * 0.35, c.k * c.amp);
      rot(c.rig.armR, 'x', -0.25, c.k);
    },
  },
  {
    id: 'cheer', kinds: PEOPLE, arms: true, big: true, dur: [1.6, 2],
    traits: { cheerful: 2.5, playful: 2, proud: 1 },
    icon: 'sparkle',
    pose(c) {
      face(c);
      const up = 2.75 + Math.sin(c.t * 9) * 0.15;
      rot(c.rig.armL, 'z', -up, c.k);
      rot(c.rig.armR, 'z', up, c.k);
      lift(c, Math.abs(Math.sin(c.t * 6)) * 0.22 * c.k);
      if (c.at(0.5) || c.at(1.0)) c.sound('puff');
    },
  },
  {
    id: 'hop', kinds: [...PEOPLE, 'thing'], dur: [1.0, 1.2], idle: 0.35,
    traits: { playful: 3, cheerful: 1.5, clumsy: 0.5 },
    icon: (p) => (has(p, 'playful') ? 'note' : 'bang'),
    pose(c) {
      const u = c.u;
      if (u < 0.2) squash(c.obj, 1 - 0.15 * bump(u, 0, 0.2) * c.amp);
      else if (u < 0.65) {
        const v = (u - 0.2) / 0.45;
        lift(c, Math.sin(Math.PI * v) * 0.7 * c.amp);
        squash(c.obj, 1 + 0.08 * Math.sin(Math.PI * v) * c.amp);
      } else if (u < 0.85) squash(c.obj, 1 - 0.12 * Math.sin((Math.PI * (u - 0.65)) / 0.2) * c.amp);
      if (c.at(c.dur * 0.65)) c.sound('puff');
    },
  },
  {
    id: 'spin', kinds: PEOPLE, still: true, big: true, dur: [1.3, 1.5],
    traits: { playful: 2.5, proud: 1, cheerful: 1 },
    icon: 'sparkle',
    start: (c) => void c.sound('swish'),
    pose(c) {
      c.obj.rotation.y += TAU * bump(c.u, 0.1, 0.85) * (c.data[0] = c.data[0] || (c.rng.chance(0.5) ? 1 : -1));
      lift(c, Math.sin(Math.PI * bump(c.u, 0.1, 0.85)) * 0.12);
    },
  },
  {
    id: 'bow', kinds: PEOPLE, still: true, dur: [1.6, 2],
    traits: { polite: 4, proud: 0.5, shy: 0.5 },
    icon: (p) => (has(p, 'polite') ? 'heart' : 'sparkle'),
    pose(c) {
      face(c);
      const b = bump(c.u, 0.2, 0.45) * (1 - bump(c.u, 0.65, 0.9));
      rot(c.rig.torso, 'x', 0.7, b);
      rot(c.rig.armL, 'x', -0.3, b);
      rot(c.rig.armR, 'x', -0.3, b);
    },
  },
  {
    id: 'nod', kinds: PEOPLE, dur: [1.0, 1.3], idle: 0.6,
    traits: { polite: 2, cheerful: 1, shy: 1 },
    icon: (p) => (has(p, 'shy') ? null : 'heart'),
    pose(c) {
      face(c, 0.8);
      rot(c.rig.torso, 'x', Math.max(0, Math.sin(c.t * 9)) * 0.25 * c.amp, c.k);
    },
  },
  {
    id: 'shrug', kinds: PEOPLE, arms: true, dur: [1.3, 1.6],
    traits: { curious: 1, grumpy: 1.5, sleepy: 1, polite: 0.5, clumsy: 1 },
    icon: 'question',
    pose(c) {
      face(c, 0.7);
      const b = c.k * bump(c.u, 0.1, 0.3);
      rot(c.rig.armL, 'x', -0.6, b);
      rot(c.rig.armR, 'x', -0.6, b);
      rot(c.rig.armL, 'z', -0.7, b);
      rot(c.rig.armR, 'z', 0.7, b);
      rot(c.rig.torso, 'z', 0.12, b);
      lift(c, 0.05 * b);
    },
  },
  {
    id: 'headshake', kinds: PEOPLE, dur: [1.1, 1.4], idle: 0.5,
    traits: { grumpy: 2.5, shy: 1, proud: 1 },
    icon: (p) => (has(p, 'grumpy') ? 'anger' : 'dots'),
    pose(c) {
      face(c, 0.6);
      c.rig.torso && (c.rig.torso.rotation.y += Math.sin(c.t * 14) * 0.28 * c.k * c.amp);
    },
  },
  {
    id: 'fold', kinds: PEOPLE, arms: true, dur: [2, 2.4],
    traits: { grumpy: 4, proud: 2 },
    icon: (p) => (has(p, 'grumpy') ? 'anger' : 'dots'),
    pose(c) {
      // Arms crossed, turned a little away, tapping a foot.
      if (!c.moving) turn(c.obj, c.faceYaw + (c.data[0] = c.data[0] || (c.rng.chance(0.5) ? 0.6 : -0.6)), c.k * 0.8);
      rot(c.rig.armL, 'x', -1.4, c.k);
      rot(c.rig.armR, 'x', -1.4, c.k);
      rot(c.rig.armL, 'z', 0.55, c.k);
      rot(c.rig.armR, 'z', -0.55, c.k);
      rot(c.rig.legR, 'x', -Math.max(0, Math.sin(c.t * 9)) * 0.25, c.k);
      if (c.at(0.8) || c.at(1.5)) c.sound('tap');
    },
  },
  {
    id: 'hide', kinds: PEOPLE, arms: true, dur: [1.6, 2],
    traits: { shy: 5, polite: 0.5 },
    icon: (p) => (has(p, 'cheerful') ? 'heart' : 'sweat'),
    pose(c) {
      face(c, 0.6);
      rot(c.rig.armL, 'x', -2.5, c.k);
      rot(c.rig.armR, 'x', -2.5, c.k);
      rot(c.rig.armL, 'z', 0.35, c.k);
      rot(c.rig.armR, 'z', -0.35, c.k);
      rot(c.rig.torso, 'x', 0.18, c.k);
    },
  },
  {
    id: 'sit', kinds: PEOPLE, still: true, arms: true, dur: [2.2, 2.6],
    traits: { sleepy: 3, shy: 1, hungry: 1, polite: 0.5 },
    icon: (p) => (has(p, 'sleepy') ? 'zz' : 'dots'),
    pose(c) {
      const b = c.k;
      const r = c.rig;
      if (r.torso) r.torso.position.y -= 0.3 * b;
      rot(r.legL, 'x', -0.9, b);
      rot(r.legR, 'x', -0.9, b);
      rot(r.armL, 'x', -0.5, b);
      rot(r.armR, 'x', -0.5, b);
      if (c.at(0.3)) c.sound('puff');
    },
  },
  {
    id: 'yawn', kinds: PEOPLE, arms: true, dur: [2.2, 2.6], idle: 0.45,
    traits: { sleepy: 5, grumpy: 0.5, polite: 0.3 },
    icon: 'zz',
    pose(c) {
      const b = c.k * c.amp;
      rot(c.rig.armL, 'z', -2.9, b);
      rot(c.rig.armR, 'z', 2.9, b);
      rot(c.rig.torso, 'x', -0.2, b);
      squash(c.obj, 1 + 0.04 * b);
    },
  },
  {
    id: 'snack', kinds: PEOPLE, arms: true, dur: [2.4, 2.8], idle: 0.8,
    traits: { hungry: 6, cheerful: 0.3 },
    icon: 'crumb',
    // The snack itself is attached by the Interact (see `snack`); here the arm.
    pose(c) {
      const u = c.u;
      const r = c.rig;
      // Down to the pocket, up to the mouth, nibble, then put it away.
      const pocket = bump(u, 0, 0.12) * (1 - bump(u, 0.12, 0.25));
      const mouth = bump(u, 0.15, 0.32) * (1 - bump(u, 0.78, 0.95));
      rot(r.armR, 'x', 0.35, pocket);
      rot(r.armR, 'x', -2.05 + Math.sin(c.t * 16) * 0.12 * (u > 0.35 && u < 0.75 ? 1 : 0), mouth);
      rot(r.armR, 'z', -0.4, mouth);
      rot(r.torso, 'x', 0.06 * Math.sin(c.t * 16) * mouth, 1);
    },
  },
  {
    id: 'look', kinds: PEOPLE, dur: [2, 2.4], idle: 0.6,
    traits: { curious: 4, shy: 0.5 },
    icon: (p, c) => (c.idle ? null : 'question'),
    pose(c) {
      const r = c.rig;
      if (r.torso) r.torso.rotation.y += Math.sin(c.t * 2.6) * 0.6 * c.k * c.amp;
      rot(r.torso, 'x', -0.15 * c.amp, c.k);
    },
  },
  {
    id: 'jig', kinds: PEOPLE, arms: true, big: true, dur: [2, 2.4],
    traits: { playful: 3, cheerful: 2 },
    icon: 'note',
    pose(c) {
      face(c, 0.5);
      const s = Math.sin(c.t * 14);
      const r = c.rig;
      rot(r.legL, 'x', s * 0.5, c.k);
      rot(r.legR, 'x', -s * 0.5, c.k);
      rot(r.armL, 'z', -1.1 - s * 0.4, c.k);
      rot(r.armR, 'z', 1.1 - s * 0.4, c.k);
      lift(c, Math.abs(s) * 0.12 * c.k);
      c.obj.rotation.y += Math.sin(c.t * 7) * 0.3 * c.k;
      if (c.at(0.5) || c.at(1.0) || c.at(1.5)) c.sound('tap');
    },
  },
  {
    id: 'trip', kinds: PEOPLE, dur: [1.5, 1.7], weight: 0.3, // mostly the clumsy ones
    traits: { clumsy: 6 },
    icon: 'sweat',
    pose(c) {
      const u = c.u;
      const r = c.rig;
      const fall = bump(u, 0.05, 0.22) * (1 - bump(u, 0.45, 0.8));
      rot(r.torso, 'x', 0.75, fall);
      rot(r.armL, 'z', -1.4 - Math.sin(c.t * 20) * 0.4, fall);
      rot(r.armR, 'z', 1.4 + Math.sin(c.t * 20) * 0.4, fall);
      rot(r.legR, 'x', -0.7, fall);
      c.obj.rotation.z += Math.sin(c.t * 11) * 0.12 * fall;
      if (c.at(c.dur * 0.22)) c.sound('puff');
    },
  },
  {
    id: 'point', kinds: PEOPLE, arms: true, still: true, dur: [1.6, 2],
    traits: { curious: 2, proud: 1, cheerful: 0.5 },
    icon: 'bang',
    start(c) {
      c.data[0] = c.faceYaw + c.rng.range(0.8, 1.6) * (c.rng.chance(0.5) ? 1 : -1);
    },
    pose(c) {
      turn(c.obj, c.data[0], c.k * 0.8);
      rot(c.rig.armR, 'x', -1.6, c.k * bump(c.u, 0.15, 0.3));
    },
  },
  {
    id: 'salute', kinds: PEOPLE, arms: true, dur: [1.4, 1.7],
    traits: { proud: 4, polite: 1 },
    icon: 'sparkle',
    start: (c) => void c.sound('tap'),
    pose(c) {
      face(c);
      rot(c.rig.armR, 'x', -2.5, c.k);
      rot(c.rig.armR, 'z', -0.55, c.k);
      rot(c.rig.torso, 'x', -0.08, c.k);
    },
  },
  {
    id: 'aside', kinds: PEOPLE, still: true, dur: [3, 3.6],
    traits: { shy: 2, polite: 2.5, grumpy: 0.5 },
    icon: (p) => (has(p, 'shy') ? 'sweat' : 'dots'),
    // data: [dx, dz, phase] in the parent's frame. Declines if anything is in the way.
    start: (c) => stepAside(c, c.clicks >= 3 ? 2.4 : 1.4),
    pose(c) {
      const u = c.u;
      const out = bump(u, 0, 0.28);
      const back = bump(u, 0.72, 1);
      const m = out * (1 - back);
      const walking = (u < 0.3 || u > 0.7) && u < 0.98;
      c.obj.position.x += c.data[0] * m;
      c.obj.position.z += c.data[1] * m;
      const yaw = Math.atan2(c.data[0], c.data[1]);
      if (walking) {
        turn(c.obj, u < 0.5 ? yaw : yaw + Math.PI, 1);
        const s = Math.sin(c.t * 11) * 0.6;
        rot(c.rig.legL, 'x', s, 1);
        rot(c.rig.legR, 'x', -s, 1);
        rot(c.rig.armL, 'x', -s, 1);
        rot(c.rig.armR, 'x', s, 1);
      } else turn(c.obj, c.faceYaw, 0.85);
      if (c.at(0.15) || c.at(c.dur * 0.8)) c.sound(stepSfx(c.obj));
    },
  },

  // Dogs --------------------------------------------------------------------------------
  {
    id: 'bounce', kinds: ['dog'], dur: [1.4, 1.8], big: true,
    traits: { playful: 4, cheerful: 2 },
    icon: 'heart',
    pose(c) {
      lift(c, Math.abs(Math.sin(c.t * 8)) * 0.3 * c.k);
      wag(c, 1);
      if (c.at(0.4) || c.at(0.8) || c.at(1.2)) c.sound('paw');
    },
  },
  {
    id: 'dogsit', kinds: ['dog'], still: true, dur: [1.8, 2.4], idle: 0.6,
    traits: { polite: 3, sleepy: 2, hungry: 2.5 },
    icon: (p, c) => (c.idle ? null : has(p, 'hungry') ? 'question' : 'heart'),
    pose(c) {
      const b = c.k * c.amp;
      rot(c.rig.torso, 'x', -0.4, b);
      if (c.rig.torso) c.rig.torso.position.y -= 0.12 * b;
      rot(c.rig.legR, 'x', -1.1, b);
      wag(c, 0.6 * c.amp);
      if (c.at(0.3) && !c.idle) c.sound('puff');
    },
  },
  {
    id: 'roll', kinds: ['dog'], still: true, big: true, dur: [1.4, 1.6],
    traits: { playful: 2, clumsy: 3 },
    icon: 'sparkle',
    pose(c) {
      const v = bump(c.u, 0.15, 0.8);
      c.obj.rotation.z += TAU * v;
      lift(c, Math.sin(Math.PI * v) * 0.3);
      if (c.at(c.dur * 0.8)) c.sound('puff');
    },
  },
  {
    id: 'wag', kinds: ['dog'], dur: [1.4, 1.8], idle: 0.7,
    traits: { cheerful: 4, shy: 1, polite: 1 },
    icon: (p, c) => (c.idle ? null : 'heart'),
    pose(c) {
      wag(c, c.amp);
      if (c.rig.torso) c.rig.torso.rotation.y += Math.sin(c.t * 16) * 0.1 * c.k * c.amp;
    },
  },
  {
    id: 'sniff', kinds: ['dog'], dur: [1.6, 2], idle: 0.6,
    traits: { curious: 3.5, hungry: 2.5 },
    icon: (p, c) => (c.idle ? null : has(p, 'hungry') ? 'crumb' : 'question'),
    pose(c) {
      rot(c.rig.torso, 'x', 0.25 * c.amp, c.k);
      if (c.rig.torso) c.rig.torso.rotation.y += Math.sin(c.t * 4) * 0.2 * c.k * c.amp;
    },
  },

  // Deer, reindeer, horses, foxes (anything with a head and a tail) -----------------------
  {
    id: 'alert', kinds: ['beast'], dur: [1.6, 2.2], idle: 0.5,
    traits: { shy: 3, curious: 3, proud: 2 },
    icon: (p, c) => (c.idle ? null : has(p, 'shy') ? 'bang' : 'question'),
    start: (c) => void findNose(c),
    pose(c) {
      const h = c.rig.head ?? c.rig.neck;
      rot(h, 'x', -0.35, c.k * c.amp);
      // Ears and tail flick twice.
      const flick = (c.u > 0.3 && c.u < 0.36) || (c.u > 0.55 && c.u < 0.6) ? 1 : 0;
      if (h) h.rotation.z += Math.sin(c.t * 40) * 0.08 * flick;
      if (c.rig.tail) c.rig.tail.rotation.x -= 0.5 * flick;
      glow(c);
    },
  },
  {
    id: 'startle', kinds: ['beast'], still: true, dur: [1.4, 1.8],
    traits: { shy: 4, grumpy: 1 },
    icon: 'bang',
    start: (c) => void findNose(c),
    pose(c) {
      // A little skip back, head up, then settle.
      const ry = c.obj.rotation.y;
      const back = bump(c.u, 0, 0.25) * (1 - bump(c.u, 0.55, 1)) * 0.5;
      c.obj.position.x -= Math.sin(ry) * back;
      c.obj.position.z -= Math.cos(ry) * back;
      lift(c, Math.sin(Math.PI * bump(c.u, 0, 0.25)) * 0.25);
      rot(c.rig.head ?? c.rig.neck, 'x', -0.4, c.k);
      glow(c);
      if (c.at(c.dur * 0.25)) c.sound('paw');
    },
  },
  {
    id: 'graze', kinds: ['beast'], dur: [2, 2.4], idle: 0.6,
    traits: { hungry: 4, sleepy: 2, cheerful: 1 },
    icon: (p, c) => (c.idle ? null : 'heart'),
    start: (c) => void findNose(c),
    pose(c) {
      rot(c.rig.head ?? c.rig.neck, 'x', 0.9 * c.amp, c.k);
      if (c.rig.tail) c.rig.tail.rotation.x += Math.sin(c.t * 12) * 0.2 * c.k;
      glow(c);
    },
  },

  // Birds -----------------------------------------------------------------------------------
  {
    id: 'flutter', kinds: ['bird'], dur: [1.2, 1.5], weight: 2, big: true,
    traits: { shy: 2, cheerful: 1, playful: 1 },
    icon: (p) => (has(p, 'shy') ? 'bang' : 'note'),
    start: (c) => void c.sound('swish'),
    pose(c) {
      const v = bump(c.u, 0, 0.35) * (1 - bump(c.u, 0.45, 1));
      lift(c, v * (c.clicks >= 3 ? 1.6 : 0.9));
      c.obj.rotation.z += Math.sin(c.t * 30) * 0.25 * v;
    },
  },
  {
    id: 'peck', kinds: ['bird'], dur: [1.0, 1.3],
    traits: { curious: 3, hungry: 3, playful: 1 },
    icon: (p) => (has(p, 'hungry') ? 'crumb' : 'question'),
    pose(c) {
      c.obj.rotation.z += Math.sin(c.t * 5) * 0.3 * c.k;
      lift(c, Math.abs(Math.sin(c.t * 9)) * 0.12 * c.k);
    },
  },

  // Fish and other swimmers ------------------------------------------------------------------
  {
    id: 'dart', kinds: ['fish'], dur: [1.6, 2], weight: 2,
    traits: { shy: 3, playful: 1 },
    icon: 'bang',
    start: (c) => void c.sound('bubble'),
    pose(c) {
      // Shoot forward, then drift slowly back to where it was.
      const m = bump(c.u, 0, 0.15) * (1 - bump(c.u, 0.3, 1)) * (c.clicks >= 3 ? 2.2 : 1.4);
      const yaw = c.obj.rotation.y - ((c.obj.userData.leave?.yaw as number | undefined) ?? 0);
      c.obj.position.x += Math.sin(yaw) * m;
      c.obj.position.z += Math.cos(yaw) * m;
      c.obj.rotation.y += Math.sin(c.t * 25) * 0.15 * (1 - bump(c.u, 0, 0.3));
    },
  },
  {
    id: 'wiggle', kinds: ['fish'], dur: [1.2, 1.5],
    traits: { playful: 3, cheerful: 2, curious: 1 },
    icon: (p) => (has(p, 'cheerful') ? 'heart' : 'bubble'),
    start: (c) => void c.sound('bubble'),
    pose(c) {
      c.obj.rotation.y += Math.sin(c.t * 16) * 0.3 * c.k;
      lift(c, Math.sin(c.t * 4) * 0.15 * c.k);
    },
  },
  {
    id: 'bob', kinds: ['fish'], dur: [1.4, 1.8],
    traits: { curious: 3, sleepy: 2, hungry: 1 },
    icon: (p) => (has(p, 'curious') ? 'question' : 'bubble'),
    pose(c) {
      lift(c, Math.sin(Math.PI * c.u) * 0.4);
    },
  },

  // Crabs, turtles, snails ----------------------------------------------------------------
  {
    id: 'claws', kinds: ['crawler'], dur: [1.4, 1.8],
    traits: { grumpy: 3, proud: 2, curious: 1 },
    icon: (p) => (has(p, 'grumpy') ? 'anger' : 'bang'),
    pose(c) {
      const r = c.rig;
      rot(r.armL, 'z', -0.9, c.k);
      rot(r.armR, 'z', 0.9, c.k);
      rot(r.armL, 'x', -0.6 + Math.sin(c.t * 10) * 0.2, c.k);
      rot(r.armR, 'x', -0.6 - Math.sin(c.t * 10) * 0.2, c.k);
      lift(c, 0.06 * c.k);
    },
  },
  {
    id: 'hunker', kinds: ['crawler'], dur: [1.8, 2.2],
    traits: { shy: 4, sleepy: 2 },
    icon: (p) => (has(p, 'sleepy') ? 'zz' : 'sweat'),
    pose(c) {
      squash(c.obj, 1 - 0.25 * c.k);
    },
  },
  {
    id: 'scuttle', kinds: ['crawler'], still: true, dur: [1.4, 1.6],
    traits: { curious: 2, playful: 3 },
    icon: 'bang',
    start: (c) => void c.sound('bubble'),
    pose(c) {
      const ry = c.obj.rotation.y;
      const m = Math.sin(Math.PI * c.u) * 0.6;
      c.obj.position.x += Math.cos(ry) * m;
      c.obj.position.z -= Math.sin(ry) * m;
    },
  },

  // Anything (vehicles, groups, creatures we don't know) -------------------------------------
  {
    id: 'boing', kinds: '*', dur: [1.0, 1.2], weight: 0.3,
    icon: (p) => (has(p, 'cheerful') ? 'sparkle' : 'bang'),
    pose(c) {
      const v = Math.sin(Math.PI * c.u);
      lift(c, Math.abs(Math.sin(c.t * 9)) * 0.1 * v);
      squash(c.obj, 1 - 0.08 * Math.sin(c.t * 18) * v);
    },
  },
];

/** Idle-only: a small wave at someone walking past (target set in data[0..1]). */
const GREET: ReactionDef = {
  id: 'greet', kinds: PEOPLE, arms: true, dur: [1.4, 1.8], idle: 0.55,
  traits: { cheerful: 3, polite: 3 },
  icon: (p) => (p.sociability > 0.7 ? 'heart' : null),
  pose(c) {
    turn(c.obj, Math.atan2(c.data[0], c.data[1]), c.k * 0.35);
    rot(c.rig.armR, 'z', 1.5 + Math.sin(c.t * 10) * 0.3, c.k * c.amp);
  },
};

/** Idle-only: tapping a foot. */
const TAP: ReactionDef = {
  id: 'tapfoot', kinds: PEOPLE, dur: [1.6, 2], idle: 1,
  traits: { grumpy: 3, playful: 1, proud: 1 },
  pose(c) {
    rot(c.rig.legR, 'x', -Math.max(0, Math.sin(c.t * 9)) * 0.22, c.k);
    if (c.at(0.35) || c.at(1.05)) c.sound('tap');
  },
};

const IDLE_ONLY = [GREET, TAP];

/** Safe for anyone not standing upright (seated, lying, riding): small whole-body answers. */
const LOW = new Set(['hop', 'nod', 'look', 'headshake', 'boing', 'wag', 'alert', 'bob', 'wiggle', 'peck', 'hunker']);

/** Scene-registered reactions. */
const custom: ReactionDef[] = [];

/**
 * Add a reaction for a kind (or several). Scenes call this at module load for
 * their own creatures: set `userData.kind = 'octopus'` on the creature, then
 * `registerReaction({ id: 'ink', kinds: ['octopus'], dur: [1.5, 2], pose(c) {...} })`.
 * Registering an id again replaces it.
 */
export function registerReaction(def: ReactionDef): void {
  const i = custom.findIndex((d) => d.id === def.id);
  if (i >= 0) custom[i] = def;
  else custom.push(def);
}

// Reaction helpers that need a little state -------------------------------------------------

function wag(c: ReactCtx, amp: number): void {
  const tail = c.rig.tail;
  if (tail) tail.rotation.y += Math.sin(c.t * 22) * 0.6 * c.k * amp;
}

const tmpBox = new THREE.Box3();
/** A reindeer's nose (an unlit glow) brightens: we grow it a little. */
function findNose(c: ReactCtx): void {
  c.data[7] = 0;
  const h = c.rig.head;
  if (!h) return;
  for (const o of h.children) {
    const m = o as THREE.Mesh;
    if (m.isMesh && (m.material as THREE.Material).type === 'MeshBasicMaterial') {
      c.track(m);
      c.data[7] = 1;
      noseOf.set(c.obj, m);
      return;
    }
  }
}
const noseOf = new WeakMap<THREE.Object3D, THREE.Object3D>();
function glow(c: ReactCtx): void {
  if (!c.data[7]) return;
  const n = noseOf.get(c.obj);
  if (n) n.scale.multiplyScalar(1 + (0.45 + Math.sin(c.t * 12) * 0.15) * c.k);
}

function stepSfx(o: THREE.Object3D): Sfx {
  return ((o.userData.leave?.sfx as Sfx | undefined) ?? 'snow');
}

/** Find a free spot 1-2 units to one side; decline if there is none. */
function stepAside(c: ReactCtx, dist: number): boolean {
  const w = c.world;
  const parent = c.obj.parent;
  if (!w || !parent || parent.userData.world !== w) return false; // only top-level walkers
  const x = c.obj.position.x;
  const z = c.obj.position.z;
  const d = dist * Math.max(0.6, c.obj.scale.x);
  const first = c.rng.chance(0.5) ? 1 : -1;
  for (const side of [first, -first]) {
    for (const dz of [0, 0.6, -0.6]) {
      const nx = x + side * d;
      const nz = z + dz;
      if (!clearOf(w, x, z, nx, nz) || crowded(c.obj, nx, nz)) continue;
      c.data[0] = nx - x;
      c.data[1] = nz - z;
      return true;
    }
  }
  return false;
}

/** Free of obstacles, ignoring the ones the character already stands in (its own activity). */
function clearOf(w: World, x: number, z: number, nx: number, nz: number): boolean {
  for (const o of w.obstacles) {
    const inside = ((x - o.x) / (o.rx + 0.2)) ** 2 + ((z - o.z) / (o.rz + 0.2)) ** 2 < 1;
    if (inside) continue;
    if (((nx - o.x) / (o.rx + 0.4)) ** 2 + ((nz - o.z) / (o.rz + 0.4)) ** 2 < 1) return false;
  }
  // Not out of view, either.
  return w.cam.sees(nx, nz, -1);
}

let crowdList: readonly Cand[] = [];
function crowded(self: THREE.Object3D, x: number, z: number): boolean {
  for (const k of crowdList) if (k.obj !== self && (k.px - x) ** 2 + (k.pz - z) ** 2 < 0.9) return true;
  return false;
}

// ---- Icons -----------------------------------------------------------------------------------

// Each icon is pixel art: one character per pixel (see COLORS), '.' empty.
// A one-pixel dark outline is added automatically so it reads on snow and shade.
const ICONS: Record<IconName, string[]> = {
  heart: ['.rr.rr.', 'rwrrrrr', 'rrrrrrr', '.rrrrr.', '..rrr..', '...r...'],
  note: ['..yyyyy', '..y...y', '..y...y', 'yyy.yyy', 'yyy.yyy'],
  bang: ['oo', 'oo', 'oo', 'oo', '..', 'oo'],
  question: ['.bbb.', 'b...b', '...b.', '..b..', '.....', '..b..'],
  zz: ['zzzz....', '..z.....', '.z..zzz.', 'zzzz..z.', '.....z..', '....zzz.'],
  sparkle: ['..y..', '..y..', 'yywyy', '..y..', '..y..'],
  sweat: ['.b.', '.b.', 'bbb', 'bwb', '.b.'],
  anger: ['.r.r.', 'rr.rr', '.....', 'rr.rr', '.r.r.'],
  crumb: ['c...c', '..c..', 'c..c.'],
  dots: ['g.g.g'],
  bubble: ['.ooo.', 'o..wo', 'o...o', '.ooo.'],
};
const COLORS: Record<string, number> = {
  r: 0xe8485a, w: 0xffffff, y: 0xf6cf3a, o: 0xf29a2e, b: 0x8cc8f4, z: 0xb8c8f4, c: 0xd09a52, g: 0xe8e4dc,
};
const OUTLINE = 0x231a24;
const iconGeos = new Map<IconName, THREE.BufferGeometry>();

/** One merged, vertex-coloured geometry per icon; 1 unit = 1 pixel; origin at the bottom centre. */
function iconGeo(name: IconName): THREE.BufferGeometry {
  let g = iconGeos.get(name);
  if (g) return g;
  const rows = ICONS[name];
  const h = rows.length;
  const w = Math.max(...rows.map((r) => r.length));
  const at = (x: number, y: number) => (y >= 0 && y < h && x >= 0 && x < w ? rows[y][x] ?? '.' : '.');
  const pos: number[] = [];
  const col: number[] = [];
  const c = new THREE.Color();
  const quad = (x: number, y: number, z: number, hex: number) => {
    // A unit square facing +z, from (x, y) to (x+1, y+1); y counts up from the bottom.
    const px = x - Math.floor(w / 2);
    const py = y;
    pos.push(px, py, z, px + 1, py, z, px + 1, py + 1, z, px, py, z, px + 1, py + 1, z, px, py + 1, z);
    c.set(hex);
    for (let i = 0; i < 6; i++) col.push(c.r, c.g, c.b);
  };
  for (let y = -1; y <= h; y++)
    for (let x = -1; x <= w; x++) {
      const ch = at(x, y);
      const yUp = h - 1 - y;
      if (ch !== '.') quad(x, yUp, 0, COLORS[ch] ?? 0xffffff);
      else {
        let edge = false;
        for (let dy = -1; dy <= 1 && !edge; dy++) for (let dx = -1; dx <= 1; dx++) if (at(x + dx, y + dy) !== '.') edge = true;
        if (edge) quad(x, yUp, -0.01, OUTLINE);
      }
    }
  g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  iconGeos.set(name, g);
  return g;
}

interface IconInst {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  obj: THREE.Object3D | null;
  h: number;
  t: number;
  life: number;
}

// ---- Candidates (what can be clicked) ----------------------------------------------------------

interface Cand {
  obj: THREE.Object3D;
  /** Stable id for the music's cast. */
  uid: number;
  /** Box relative to the object's world position. */
  min: THREE.Vector3;
  max: THREE.Vector3;
  /** World position at the last scan. */
  px: number;
  pz: number;
  py: number;
  /** Seconds standing still / with an unchanged pose; moving between scans. */
  still: number;
  quiet: number;
  moving: boolean;
  sig: number;
  first: boolean;
  scan: number;
  /** When it last did an idle (scene time). */
  lastIdle: number;
  /** Personality seed for creatures the engine didn't build: from where it was first seen. */
  fseed: number;
}

const v1 = new THREE.Vector3();
const v2 = new THREE.Vector3();
const ndc = new THREE.Vector2();
const ray = new THREE.Raycaster();
const hitBox = new THREE.Box3();
const qa = new THREE.Quaternion();
const eu = new THREE.Euler();

function visibleChain(o: THREE.Object3D): boolean {
  for (let p: THREE.Object3D | null = o; p; p = p.parent) if (!p.visible) return false;
  return true;
}

function isTagged(o: THREE.Object3D): boolean {
  return !!o.userData.leave && !o.userData.leaving;
}

export interface ScreenRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** The candidate whose padded box the screen point's ray passes through, nearest to the ray. */
function pickFrom(list: readonly Cand[], camera: THREE.Camera, rect: ScreenRect, sx: number, sy: number, pad: number): Cand | null {
  ndc.set(((sx - rect.left) / rect.width) * 2 - 1, -((sy - rect.top) / rect.height) * 2 + 1);
  camera.updateMatrixWorld();
  ray.setFromCamera(ndc, camera);
  let best: Cand | null = null;
  let bestD = Infinity;
  for (const k of list) {
    if (!k.obj.parent || !visibleChain(k.obj) || !isTagged(k.obj)) continue;
    k.obj.getWorldPosition(v1);
    hitBox.min.copy(k.min).add(v1).subScalar(pad);
    hitBox.max.copy(k.max).add(v1).addScalar(pad);
    if (!ray.ray.intersectBox(hitBox, v2)) continue;
    hitBox.getCenter(v2);
    // Prefer the box whose middle is nearest the ray; riders over their vehicle.
    let d = ray.ray.distanceSqToPoint(v2);
    const size = hitBox.max.x - hitBox.min.x + hitBox.max.y - hitBox.min.y;
    if (size > 6) d += 4;
    if (d < bestD) (bestD = d), (best = k);
  }
  return best;
}

function measure(k: Cand): void {
  k.obj.getWorldPosition(v1);
  tmpBox.setFromObject(k.obj);
  if (tmpBox.isEmpty()) tmpBox.min.copy(v1).subScalar(0.3), tmpBox.max.copy(v1).addScalar(0.3);
  k.min.copy(tmpBox.min).sub(v1);
  k.max.copy(tmpBox.max).sub(v1);
}

let nextUid = 1;
function newCand(o: THREE.Object3D): Cand {
  return { obj: o, uid: nextUid++, min: new THREE.Vector3(), max: new THREE.Vector3(), px: 0, pz: 0, py: 0, still: 0, quiet: 0, moving: false, sig: 0, first: true, scan: 0, lastIdle: -1e9, fseed: 0 };
}

/**
 * Pick a character at a screen point without an Interact (the gallery, tests):
 * scans the scene for visible tagged characters and returns the best hit.
 */
export function pickCharacter(scene: THREE.Object3D, camera: THREE.Camera, rect: ScreenRect, sx: number, sy: number, pad = 0.3): THREE.Object3D | null {
  const list: Cand[] = [];
  scene.traverseVisible((o) => {
    if (!isTagged(o)) return;
    const k = newCand(o);
    measure(k);
    list.push(k);
  });
  return pickFrom(list, camera, rect, sx, sy, pad)?.obj ?? null;
}

// ---- Running reactions ---------------------------------------------------------------------

const MAX_PARTS = 12;

class Rec {
  obj!: THREE.Object3D;
  def!: ReactionDef;
  cand: Cand | null = null;
  parts: THREE.Object3D[] = [];
  saved = new Float32Array(MAX_PARTS * 9);
  applied = false;
  t = 0;
  prevT = 0;
  dur = 1;
  idle = false;
  amp = 1;
  clicks = 1;
  moving = false;
  free = false;
  upright = true;
  faceYaw = 0;
  data = new Float32Array(8);
  rng = new RNG(1);
  rig: Rig = { group: new THREE.Group() };
  p!: Personality;
  kind: Kind = 'thing';
  world: World | null = null;
  snack: THREE.Mesh | null = null;
  iconShown = false;
  next: { clicks: number } | null = null;
  done = false;

  save(): void {
    const s = this.saved;
    for (let i = 0; i < this.parts.length; i++) {
      const o = this.parts[i];
      const j = i * 9;
      s[j] = o.position.x; s[j + 1] = o.position.y; s[j + 2] = o.position.z;
      s[j + 3] = o.rotation.x; s[j + 4] = o.rotation.y; s[j + 5] = o.rotation.z;
      s[j + 6] = o.scale.x; s[j + 7] = o.scale.y; s[j + 8] = o.scale.z;
    }
  }

  restore(): void {
    const s = this.saved;
    for (let i = 0; i < this.parts.length; i++) {
      const o = this.parts[i];
      const j = i * 9;
      o.position.set(s[j], s[j + 1], s[j + 2]);
      o.rotation.set(s[j + 3], s[j + 4], s[j + 5]);
      o.scale.set(s[j + 6], s[j + 7], s[j + 8]);
    }
  }

  track(o: THREE.Object3D | undefined): void {
    if (o && this.parts.length < MAX_PARTS && !this.parts.includes(o)) this.parts.push(o);
  }
}

export interface InteractOpts {
  scene: THREE.Object3D;
  camera: THREE.Camera;
  /** The scene's pixel camera (snapping, sizes, what's in view). */
  view?: PixelCamera | null;
  /** For sounds and music cues. */
  world?: World | null;
  seed: number;
  /** The scene's mood: an 'underwater' bed makes flyers (canFly) fish rather than birds. */
  mood?: { bed?: string };
  /** Show little icons (heart, !, ?) over reacting characters. Off by default:
   *  in an ambient scene the reaction itself is the answer, nothing floats over it. */
  icons?: boolean;
  /** Or say so directly. */
  underwater?: boolean;
  /** Quiet idle expressions when nobody clicks (default on). */
  idles?: boolean;
}

/**
 * Clicks, hover, reactions and idles for one scene. Call `before()` before the
 * scene's update and `after(dt, t)` after it, every frame.
 */
export class Interact {
  private cands: Cand[] = [];
  private info = new WeakMap<THREE.Object3D, Cand>();
  private recs: Rec[] = [];
  private free: Rec[] = [];
  private scanClock = 99;
  private scanNo = 0;
  private hoverAt = 0;
  private hoverHit = false;
  private time = 0;
  private icons: IconInst[] = [];
  private snacks: THREE.Mesh[] = [];
  private last = new WeakMap<THREE.Object3D, { id: string; clicks: number; at: number }>();
  private recent: { obj: THREE.Object3D | null; at: number }[] = [{ obj: null, at: -99 }, { obj: null, at: -99 }, { obj: null, at: -99 }];
  private lastGather = -99;
  private lastIdleStart = -99;
  private ctx: ReactCtx;
  private cur: Rec | null = null;
  private forced: string | null = null;
  private greetX = 0;
  private greetZ = 1;
  /** How many reactions ran (for tests). */
  readonly stats = { clicks: 0, reactions: 0, idles: 0 };

  private readonly underwater: boolean;

  constructor(readonly o: InteractOpts) {
    this.underwater = o.underwater ?? o.mood?.bed === 'underwater';
    const self = this;
    this.ctx = {
      obj: o.scene, rig: { group: o.scene }, kind: 'thing', p: null as unknown as Personality,
      t: 0, dur: 1, u: 0, k: 0, dt: 0, amp: 1, idle: false, clicks: 1, moving: false, free: false, faceYaw: 0,
      data: new Float32Array(8), rng: new RNG(1), world: o.world ?? null, view: o.view ?? null,
      at(sec: number) {
        const r = self.cur!;
        return r.prevT < sec && r.t >= sec;
      },
      sound(s: Sfx) {
        const r = self.cur;
        const w = self.o.world;
        if (!r || !w) return;
        r.obj.getWorldPosition(v1);
        w.sound(s, v1.x, v1.z);
      },
      icon(name: IconName) {
        const r = self.cur;
        if (r) self.showIcon(name, r.obj, r.cand);
      },
      track(obj: THREE.Object3D) {
        self.cur?.track(obj);
      },
    };
  }

  /** Is there a character under this screen point? Throttled to ~10 tests a second. */
  hover(sx: number, sy: number, rect: ScreenRect): boolean {
    const now = performance.now();
    if (now - this.hoverAt < 100) return this.hoverHit;
    this.hoverAt = now;
    this.hoverHit = !!pickFrom(this.cands, this.o.camera, rect, sx, sy, 0.3);
    return this.hoverHit;
  }

  /** A click (not a drag) at a screen point: the character there reacts. Returns true if one was hit. */
  click(sx: number, sy: number, rect: ScreenRect): boolean {
    this.scan(0);
    const k = pickFrom(this.cands, this.o.camera, rect, sx, sy, 0.3);
    if (!k) return false;
    this.stats.clicks++;
    this.react(k.obj);
    this.playMotif(k);
    return true;
  }

  /** Screen position of a character for the music: pan -1..1 and how near the view centre (0..1). */
  private placeOf(k: Cand): { pan: number; near: number } {
    const v = this.o.view;
    if (!v) return { pan: 0, near: 0.5 };
    const dx = (k.px - v.target.x) / v.hx;
    const dz = (k.pz - v.target.z) / v.hz;
    const zoom = Math.min(1, Math.max(0, Math.log2(v.ppu / 8) / 2 + 0.5));
    return { pan: Math.min(1, Math.max(-1, dx)), near: Math.max(0, 1 - 0.8 * Math.hypot(dx, dz)) * (0.7 + 0.3 * zoom) };
  }

  /** The music hook: a clicked character plays its motif once. */
  private playMotif(k: Cand): void {
    const w = this.o.world;
    if (!w?.shared.onMotif) return;
    const p = this.personality(k);
    w.shared.onMotif(p.seed, p.primary, p.kind, this.placeOf(k).pan);
  }

  /**
   * Who is on screen, for the music (the app asks about once a second): at most `max`, nearest the
   * middle of the view first. Each has a stable id, its personality seed, trait and kind.
   */
  cast(max = 8): { id: number; seed: number; trait: string; kind: string; pan: number; near: number }[] {
    const out: { id: number; seed: number; trait: string; kind: string; pan: number; near: number }[] = [];
    for (const k of this.cands) {
      if (!k.obj.parent || !isTagged(k.obj) || k.first) continue;
      const p = this.personality(k);
      out.push({ id: k.uid, seed: p.seed, trait: p.primary, kind: p.kind, ...this.placeOf(k) });
    }
    return out.sort((a, b) => b.near - a.near).slice(0, max);
  }

  /**
   * Make a character react as if clicked (also for scripts and tests). With
   * `id`, that reaction is played if the character can do it right now.
   */
  react(obj: THREE.Object3D, id?: string): void {
    this.forced = id ?? null;
    const k = this.info.get(obj) ?? this.adopt(obj);
    const prev = this.last.get(obj);
    const clicks = prev && this.time - prev.at < 7 ? prev.clicks + 1 : 1;
    this.last.set(obj, { id: prev?.id ?? '', clicks, at: this.time });
    this.noteRecent(obj);
    const running = this.recs.find((r) => r.obj === obj && !r.done);
    if (running) {
      // Mid-reaction: an idle gives way at once; a click reaction finishes first.
      if (running.idle) running.t = Math.max(running.t, running.dur - 0.3);
      running.next = { clicks };
      return;
    }
    this.begin(k, clicks, false);
    this.forced = null;
  }

  /** Put back the poses the overlay changed. Call before the scene's update. */
  before(): void {
    for (const r of this.recs)
      if (r.applied) {
        r.restore();
        r.applied = false;
      }
  }

  /** Apply the reactions on top of this frame's poses. Call after the scene's update. */
  after(dt: number, t: number): void {
    this.time = t;
    this.scan(dt);
    for (let i = this.recs.length - 1; i >= 0; i--) {
      const r = this.recs[i];
      r.prevT = r.t;
      r.t += dt;
      const gone = !this.attached(r.obj) || !!r.obj.userData.leaving;
      if (gone || r.t >= r.dur) {
        this.finish(r);
        this.recs.splice(i, 1);
        this.free.push(r);
        if (!gone && r.next && r.cand) this.begin(r.cand, r.next.clicks, false);
        continue;
      }
      r.save();
      this.run(r, dt);
      r.applied = true;
    }
    this.updateIcons(dt);
  }

  // ---- internals ----

  /** Still in this scene and visible (chunks get hidden and dropped). */
  private attached(o: THREE.Object3D): boolean {
    let p: THREE.Object3D = o;
    for (;;) {
      if (!p.visible) return false;
      if (!p.parent) return p === this.o.scene;
      p = p.parent;
    }
  }

  private adopt(obj: THREE.Object3D): Cand {
    const k = newCand(obj);
    measure(k);
    obj.getWorldPosition(v1);
    k.px = v1.x;
    k.pz = v1.z;
    k.py = v1.y;
    k.fseed = this.firstSeed(k);
    this.info.set(obj, k);
    return k;
  }

  private firstSeed(k: Cand): number {
    return hash3(this.o.seed, Math.round(k.px * 2) * 73856093 + Math.round(k.py * 4), Math.round(k.pz * 2) * 19349663);
  }

  private personality(k: Cand): Personality {
    // Creatures the engine didn't build get a seed from the scene seed and where they were first seen.
    return personalityOf(k.obj, this.underwater, k.fseed);
  }

  /** Every ~0.5 s: find visible characters, measure them, notice who is standing still, maybe start an idle. */
  private scan(dt: number): void {
    this.scanClock += dt;
    if (this.scanClock < 0.5) return;
    const step = Math.min(this.scanClock, 1);
    this.scanClock = 0;
    const no = ++this.scanNo;
    const list = this.cands;
    list.length = 0;
    const view = this.o.view;
    this.o.scene.traverseVisible((o) => {
      if (!isTagged(o)) return;
      o.getWorldPosition(v1);
      if (view && !view.sees(v1.x, v1.z, 3)) return;
      let k = this.info.get(o);
      if (!k) this.info.set(o, (k = newCand(o)));
      if (k.scan === no) return;
      k.scan = no;
      // Standing still? (Position over time, and whether its pose keeps changing.)
      const moved = k.first ? 0 : Math.hypot(v1.x - k.px, v1.z - k.pz);
      k.moving = moved > 0.08 * (step / 0.5);
      k.still = k.moving ? 0 : k.still + step;
      const sig = poseSig(o);
      k.quiet = Math.abs(sig - k.sig) > 0.04 ? 0 : k.quiet + step;
      k.sig = sig;
      k.px = v1.x;
      k.pz = v1.z;
      k.py = v1.y;
      if (k.first) k.fseed = this.firstSeed(k);
      k.first = false;
      // Measure only when not mid-reaction (a raised arm would grow the box).
      if (!this.recs.some((r) => r.obj === o)) measure(k);
      list.push(k);
    });
    crowdList = list;
    if (dt > 0 && this.o.idles !== false) this.maybeIdle();
  }

  private maybeIdle(): void {
    const t = this.time;
    if (t - this.lastIdleStart < 2.5) return;
    let idling = 0;
    for (const r of this.recs) if (r.idle) idling++;
    if (idling >= 2) return;
    for (const k of this.cands) {
      if (k.still < 1.5 || k.quiet < 1.5 || t - k.lastIdle < 20) continue;
      const o = k.obj;
      if (this.recs.some((r) => r.obj === o)) continue;
      const act = o.userData.act as Activity | undefined;
      if (act && (act.ending || act.retired || act.arriving || act.done)) continue;
      if (nested(o)) continue;
      const kind = kindOfCand(o, this.underwater);
      if (!(PEOPLE.includes(kind) || kind === 'dog' || kind === 'beast')) continue;
      const p = this.personality(k);
      // Rare: on average one every minute or so per character standing about.
      const rng = new RNG(hash3(p.seed, Math.floor(t * 2), 0x1d1e));
      if (!rng.chance(0.008 * (0.5 + p.energy))) continue;
      k.lastIdle = t;
      if (this.begin(k, 1, true)) {
        this.lastIdleStart = t;
        this.stats.idles++;
      }
      return;
    }
  }

  /** Choose and start a reaction. */
  private begin(k: Cand, clicks: number, idle: boolean): boolean {
    const obj = k.obj;
    const p = this.personality(k);
    const kind = p.kind;
    const r = this.free.pop() ?? new Rec();
    r.obj = obj;
    r.cand = k;
    r.p = p;
    r.kind = kind;
    r.idle = idle;
    r.clicks = clicks;
    r.t = r.prevT = 0;
    r.next = null;
    r.done = false;
    r.iconShown = false;
    r.snack = null;
    r.data.fill(0);
    r.parts.length = 0;
    r.world = worldOf(obj);
    const leave = obj.userData.leave as { fig?: Rig } | undefined;
    const fig = leave?.fig;
    const rig = r.rig;
    rig.group = obj;
    rig.torso = fig?.torso; rig.armL = fig?.armL; rig.armR = fig?.armR; rig.legL = fig?.legL; rig.legR = fig?.legR;
    rig.head = fig?.head; rig.neck = fig?.neck; rig.body = fig?.body;
    rig.tail = fig?.tail ?? (obj.userData.tail as THREE.Object3D | undefined);
    // Only a real limb (with a box in it) counts.
    const real = (o?: THREE.Object3D) => (o && o.children.length ? o : undefined);
    rig.armL = real(rig.armL); rig.armR = real(rig.armR); rig.legL = real(rig.legL); rig.legR = real(rig.legR);
    for (const part of [obj, rig.torso, rig.armL, rig.armR, rig.legL, rig.legR, rig.head, rig.neck, rig.tail, rig.body]) r.track(part);
    // Lying in the snow, seated, riding: only small whole-body answers (no turning, stepping or arm gestures).
    r.upright = Math.abs(obj.rotation.x) < 0.1 && Math.abs(obj.rotation.z) < 0.1 && !nested(obj);
    r.moving = k.moving || k.still < 0.5 || !r.upright;
    r.free = r.upright && !!rig.armL && !!rig.armR && armsFree(rig);
    // Yaw that faces the viewer, in the parent's frame (the camera looks down -z).
    r.faceYaw = 0;
    if (obj.parent) {
      obj.parent.getWorldQuaternion(qa);
      eu.setFromQuaternion(qa, 'YXZ');
      r.faceYaw = -eu.y;
    }
    const prev = this.last.get(obj);
    const seedN = hash3(p.seed, (this.stats.reactions + 1) * 2654435761, Math.floor(this.time * 10));
    r.rng = new RNG(seedN);
    this.cur = r;
    const ctx = this.fill(r, 0);
    const def = this.choose(r, ctx, prev?.id ?? '', obj);
    if (!def) {
      this.free.push(r);
      this.cur = null;
      return false;
    }
    r.def = def;
    if (!idle) {
      const lp = this.last.get(obj);
      if (lp) lp.id = def.id;
    }
    r.amp = idle ? def.idle ?? 0.5 : clicks >= 3 && def.big ? 1.15 : 1;
    const [a, b] = def.dur;
    r.dur = r.rng.range(a, b) * (idle ? 1.1 : 1);
    this.recs.push(r);
    if (!idle) this.stats.reactions++;
    // Hungry people take a snack from their pocket.
    if (def.id === 'snack' && rig.armR) this.giveSnack(r);
    this.cur = null;
    return true;
  }

  /** Weighted pick: personality, kind, what's possible right now, never the same twice running. */
  private choose(r: Rec, ctx: ReactCtx, lastId: string, obj: THREE.Object3D): ReactionDef | null {
    const own = (obj.userData.reactions as ReactionDef[] | undefined) ?? [];
    const pool: ReactionDef[] = [];
    const fits = (d: ReactionDef) => {
      if (d.kinds !== '*' && !d.kinds.includes(r.kind)) return false;
      if (d.arms && !r.free) return false;
      if (d.still && r.moving) return false;
      if (r.idle && d.idle === undefined) return false;
      if (!r.upright && d.kinds !== '*' && !own.includes(d) && !custom.includes(d) && !LOW.has(d.id)) return false;
      return true;
    };
    for (const d of own) if (fits(d)) pool.push(d);
    for (const d of custom) if (fits(d)) pool.push(d);
    for (const d of REACTIONS) if (fits(d)) pool.push(d);
    if (r.idle) for (const d of IDLE_ONLY) if (fits(d)) pool.push(d);
    const p = r.p;
    // Third click: something bigger, or (shy, polite, grumpy) step politely out of the way.
    const third = !r.idle && r.clicks === 3;
    const tired = !r.idle && r.clicks >= 4;
    const weights: number[] = [];
    let sum = 0;
    const forced = this.forced && pool.find((d) => d.id === this.forced);
    if (forced) {
      ctx.data.fill(0);
      if (!forced.start || forced.start(ctx) !== false) return forced;
    }
    for (const d of pool) {
      let w = (d.weight ?? 1) * 0.6; // the base matters less than the character's traits
      const specific = d.kinds !== '*' || own.includes(d) || custom.includes(d);
      if (!specific) w *= 0.15;
      if (own.includes(d)) w *= 3;
      for (const tr in d.traits ?? {}) w += (d.traits![tr as Trait] ?? 0) * weightOf(p, tr as Trait);
      if (d.id === lastId) w = 0;
      if (r.clicks === 2 && d.big) w *= 2;
      if (third) {
        const quiet = has(p, 'shy') || has(p, 'polite') || has(p, 'grumpy');
        if (quiet && d.id === 'aside') w *= 12;
        else if (d.big) w *= 6;
      }
      if (tired && !['headshake', 'nod', 'hunker', 'wag', 'alert', 'bob', 'peck', 'look', 'fold', 'yawn', 'boing'].includes(d.id)) w *= 0.15;
      if (r.idle && d.id === 'greet') w = this.passerby(r) ? w * 4 : 0;
      if (r.idle && d.id === 'snack') w *= 0.3; // rarely, when idle
      weights.push(w);
      sum += w;
    }
    // Try in weighted order until one agrees to start (step-aside may decline).
    for (let tries = 0; tries < 4 && sum > 0; tries++) {
      let x = r.rng.next() * sum;
      let i = 0;
      for (; i < pool.length; i++) if ((x -= weights[i]) < 0) break;
      const d = pool[Math.min(i, pool.length - 1)];
      ctx.data.fill(0);
      if (d === GREET) (ctx.data[0] = this.greetX), (ctx.data[1] = this.greetZ);
      if (!d.start || d.start(ctx) !== false) return d;
      sum -= weights[i];
      weights[i] = 0;
    }
    return null;
  }

  /** Someone walking past within a few units? Store the direction to them in data. */
  private passerby(r: Rec): boolean {
    const k = r.cand!;
    for (const o of this.cands) {
      if (o === k || !o.moving) continue;
      const dx = o.px - k.px;
      const dz = o.pz - k.pz;
      if (dx * dx + dz * dz < 16) {
        this.greetX = dx;
        this.greetZ = dz;
        return true;
      }
    }
    return false;
  }

  private fill(r: Rec, dt: number): ReactCtx {
    const c = this.ctx;
    c.obj = r.obj;
    c.rig = r.rig;
    c.kind = r.kind;
    c.p = r.p;
    c.t = r.t;
    c.dur = r.dur;
    c.u = Math.min(1, r.t / r.dur);
    c.k = envelope(r.t, r.dur);
    c.dt = dt;
    c.amp = r.amp;
    c.idle = r.idle;
    c.clicks = r.clicks;
    c.moving = r.moving;
    c.free = r.free;
    c.faceYaw = r.faceYaw;
    c.data = r.data;
    c.rng = r.rng;
    c.world = r.world;
    return c;
  }

  private run(r: Rec, dt: number): void {
    this.cur = r;
    const c = this.fill(r, dt);
    if (!r.iconShown && r.t >= (r.idle ? 0.4 : 0.2)) {
      r.iconShown = true;
      const ic = r.def.icon;
      const name = typeof ic === 'function' ? ic(r.p, c) : ic;
      // Idles show their icon only sometimes, and the 4th+ click gets a calm "...".
      if (name && (!r.idle || r.rng.chance(0.4))) this.showIcon(!r.idle && r.clicks >= 5 ? 'dots' : name, r.obj, r.cand);
    }
    r.def.pose(c);
    if (r.snack) r.snack.visible = c.u > 0.12 && c.u < 0.86;
    // Keep anything we moved on the pixel lattice.
    const v = this.o.view;
    if (v && r.obj.parent?.userData.world) v.place(r.obj, r.obj.position.x, r.obj.position.z, r.obj.position.y);
    this.cur = null;
  }

  private finish(r: Rec): void {
    if (r.applied) {
      r.restore();
      r.applied = false;
    }
    r.done = true;
    if (r.def?.end) {
      this.cur = r;
      r.def.end(this.fill(r, 0));
      this.cur = null;
    }
    if (r.snack) {
      r.snack.removeFromParent();
      this.snacks.push(r.snack);
      r.snack = null;
    }
  }

  private giveSnack(r: Rec): void {
    const m = this.snacks.pop() ?? box(0.2, 0.09, 0.2, 0xc8964a);
    m.material = lam(r.rng.pick([0xc8964a, 0xd8483a, 0xe8c890, 0x8ac04a]));
    m.castShadow = false;
    m.position.set(0, -0.84, 0.14);
    m.rotation.set(0.4, 0, 0);
    m.visible = false;
    r.rig.armR!.add(m);
    r.snack = m;
  }

  private noteRecent(obj: THREE.Object3D): void {
    const t = this.time;
    const rec = this.recent;
    if (rec[0].obj === obj) return void (rec[0].at = t);
    rec.unshift(rec.pop()!);
    rec[0].obj = obj;
    rec[0].at = t;
    // Several different characters clicked in a row: a small musical gesture.
    if (rec.every((e) => e.obj && t - e.at < 10) && t - this.lastGather > 30) {
      this.lastGather = t;
      obj.getWorldPosition(v1);
      this.o.world?.cue('gather', v1.x, v1.z);
    }
  }

  private showIcon(name: IconName, obj: THREE.Object3D, k: Cand | null): void {
    if (!this.o.icons) return;
    let ic = this.icons.find((i) => i.obj === obj && i.t < i.life);
    if (!ic) ic = this.icons.find((i) => i.t >= i.life);
    if (!ic) {
      if (this.icons.length >= 12) return;
      const mat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthTest: false, depthWrite: false, fog: false });
      const mesh = new THREE.Mesh(iconGeo(name), mat);
      mesh.renderOrder = 999;
      mesh.frustumCulled = false;
      mesh.castShadow = mesh.receiveShadow = false;
      this.o.scene.add(mesh);
      ic = { mesh, mat, obj: null, h: 2, t: 0, life: 1 };
      this.icons.push(ic);
    }
    ic.mesh.geometry = iconGeo(name);
    ic.obj = obj;
    ic.h = (k ? k.max.y : 2) + 0.35;
    ic.t = 0;
    ic.life = 1.5;
    ic.mesh.visible = true;
  }

  private updateIcons(dt: number): void {
    const view = this.o.view;
    const cam = this.o.camera;
    const px = 1 / (view?.ppu ?? 8);
    for (const ic of this.icons) {
      if (!ic.mesh.visible) continue;
      ic.t += dt;
      if (ic.t >= ic.life || !ic.obj || !this.attached(ic.obj)) {
        ic.mesh.visible = false;
        ic.obj = null;
        continue;
      }
      // Pop in (a quick grow), rise a few pixels, fade out at the end.
      const pop = ic.t < 0.12 ? 0.6 + (ic.t / 0.12) * 0.4 : 1;
      ic.mesh.scale.setScalar(px * pop);
      ic.mat.opacity = 1 - sm((ic.t - (ic.life - 0.45)) / 0.45);
      ic.obj.getWorldPosition(v1);
      const rise = Math.round(Math.min(ic.t, 0.6) * 6) * px;
      const y = v1.y + ic.h + rise;
      if (view) view.place(ic.mesh, v1.x, v1.z, y);
      else ic.mesh.position.set(v1.x, y, v1.z);
      ic.mesh.quaternion.copy(cam.quaternion);
    }
  }
}

// ---- Small queries --------------------------------------------------------------------------

/** Sum of a few joint angles: if it changes, the character is mid-gesture. */
function poseSig(o: THREE.Object3D): number {
  const f = (o.userData.leave as { fig?: Rig } | undefined)?.fig;
  if (!f) return o.rotation.y;
  let s = 0;
  if (f.armL) s += Math.abs(f.armL.rotation.x) + Math.abs(f.armL.rotation.z);
  if (f.armR) s += Math.abs(f.armR.rotation.x) * 1.1 + Math.abs(f.armR.rotation.z);
  if (f.torso) s += Math.abs(f.torso.rotation.x) * 1.3 + f.torso.position.y;
  if (f.legL) s += Math.abs(f.legL.rotation.x) * 0.7;
  return s + o.rotation.y * 0.5;
}

/** Arms hanging free (near rest and holding nothing). */
function armsFree(r: Rig): boolean {
  for (const a of [r.armL, r.armR]) {
    if (!a) return false;
    if (Math.abs(a.rotation.x) > 0.35 || Math.abs(a.rotation.z) > 0.35) return false;
    if (a.children.length > 1) return false; // holding something
  }
  const g = r.group;
  return Math.abs(g.rotation.x) < 0.05 && Math.abs(g.rotation.z) < 0.05;
}

/** Riding in or on something else that is itself a character or vehicle. */
function nested(o: THREE.Object3D): boolean {
  for (let p = o.parent; p; p = p.parent) if (p.userData.leave) return true;
  return false;
}

function worldOf(o: THREE.Object3D): World | null {
  for (let p = o.parent; p; p = p.parent) if (p.userData.world) return p.userData.world as World;
  return null;
}

function kindOfCand(o: THREE.Object3D, underwater: boolean): Kind {
  return (o.userData.personality as Personality | undefined)?.kind ?? kindOf(o, underwater);
}
