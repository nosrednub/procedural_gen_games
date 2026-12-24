// Things the child holds out of the car's window, each played with by the wind (held-pinwheel.ts and the others). Its
// own chunk, fetched when one is chosen (hold.ts): with an empty hand none of this is there.
//
// Everything comes from somewhere and goes back there. The things stand in the door's pocket, by the child's knee. To
// take one the arm comes in at the window, goes down to the pocket, and brings it up and out; to put it away, the same
// the other way; to change, both in one visit, for whatever is wanted by the time the hand is down there. As the window
// goes up the thing comes in with the hand and is put away, and it is fetched again when the window is down.
//
// The hand is closed round the thing's stick, thumb up (hand-motion.ts `hold`), and the stick never moves in it but to
// turn about itself, as one rolled between the fingers does. What the hand does as the game asks (points, turns over, waves, tilts into the air),
// it does holding the thing.
//
// The wind is worked out where the thing is: the car's speed, the weather's wind and its gusts, a lorry's bow wave, a
// tunnel, a bridge, the shelter of the car; the sea's current under the sea, and on the moon none. The things are
// stepped 120 times a second whatever the picture's pace, the hand's way between two pictures shared out over the steps.
import * as THREE from 'three';
import { env } from './env';
import type { AirNow } from './hand-air';
import type { HandIntent } from './hand-intent';
import { KNUCKLE, N, PITCH, POSES, ROLL, TABLE_OF, TFAN, TUCK, YAW } from './hand-motion';
import { HAND_LAYER, WIN_Z, type Grip, type Hand3D, type Hand3DInput } from './hand3d';
import { heldUniforms, type Uniforms } from './held-mat';
import { Pinwheel } from './held-pinwheel';
import { Bubbles } from './held-bubbles';
import { Ribbon } from './held-ribbon';
import { HeldSound, type Hum, type Snap } from './held-sound';
import type { Pt } from './paint';
import type { Rig } from './soundscape-synth';

const { clamp, smoothstep } = THREE.MathUtils;
const V = () => new THREE.Vector3();

/** What a thing knows of the world each step. */
export interface World {
  /** The thing's own place in the car (its x the way it faces, y up the stick from the hand), and those ways. */
  mount: THREE.Matrix4;
  ax: THREE.Vector3;
  up: THREE.Vector3;
  side: THREE.Vector3;
  /** A point of the thing's own, in the car (one vector, filled in again). */
  point(x: number, y: number, z: number): THREE.Vector3;
  /** The air at a point in the car, as the car and the hand holding the thing go through it (m/s). */
  airAt(p: THREE.Vector3, out: THREE.Vector3): THREE.Vector3;
  /** ...and as only the car does. (`out` another vector than `p`.) */
  windAt(p: THREE.Vector3, out: THREE.Vector3): THREE.Vector3;
  /** How the hand holding the thing goes (m/s). */
  vel: THREE.Vector3;
  /** How thick it is: 1 air, 0 none, more for water. And how much things weigh (1: as on earth). */
  thick: number;
  weight: number;
  /** Where the window's glass is (the car's z): past it is all of the wind. */
  plane: number;
  /** 0..1 how wet the thing is. */
  wet: number;
  /** Counts up as the hand jerks the thing about (radians), and by one at each post it ticks against. */
  flick: number;
  tick: number;
  /** What it last ticked against: tap (a wire), wood, stone, snow (posts), leaf, puff (cloud). */
  touch: string;
  /** 0..1 wound up round its stick (what winds), to be put away. */
  stow: number;
  /**
   * A point of something loose, kept out of the arm, the door, the roof and the glass: from one side of the window to the
   * other it goes only by the opening. Called along a chain from the hand on (`first`: its first point).
   */
  keepOut(p: THREE.Vector3, first: boolean): void;
  /** Something `r` big at x, y, gone from z0 to z, has come up against the car: its door, glass, frame or roof. */
  blocks(x: number, y: number, z0: number, z: number, r: number): boolean;
  /** Seconds, by the steps. */
  t: number;
  /** The car's speed (m/s). */
  speed: number;
  /** In the hand (not in the pocket). */
  held: boolean;
  /** A short sound, `k` how loud (0..1). */
  snap(what: Snap, k?: number): void;
}

export interface Thing {
  /** What is stiff: it goes where the hand has it. */
  readonly mesh: THREE.Object3D;
  /** What is not (a ribbon, bubbles, a thread): its points are the car's own. */
  readonly loose?: THREE.Object3D;
  /** What is loose is not in the car yet (past `z`); and have it in at once. */
  outPast?(z: number): boolean;
  bringIn?(z: number): void;
  /** It is wound up before it is put away. */
  readonly winds?: boolean;
  /** What belongs to it and stays in the pocket (the bubbles' pot). */
  readonly stays?: THREE.Object3D;
  /** How it stands there, if not as it is held. */
  readonly stands?: THREE.Matrix4;
  /** It has to be dipped again there; and it is. */
  readonly dry?: boolean;
  dip?(W: World): void;
  /** Some of it is still in the air, and goes on by itself when the rest is put away; and none is, at once. */
  readonly left?: boolean;
  fly?(h: number, W: World): void;
  clear?(): void;
  /** The farthest points of what is stiff (its own frame). */
  readonly bounds: readonly THREE.Vector3[];
  /** Put down, or just taken up: at rest. */
  reset(W: World): void;
  step(h: number, W: World): void;
  draw(W: World, held?: boolean): void;
  /** The noise it makes now. */
  readonly hum: Hum;
  readonly state: object;
  dispose(): void;
}

/** The step (s), and the most of them worked out for one picture: past that the time is let go. */
const STEP = 1 / 120;
const MOST = 16;

/** Where the stick goes through the closed hand (the hand's own frame, m), and how it lies: aslant across the fingers, out of the fist past the index finger and on toward the fingertips' side, as a hammer lies in a hand. */
const GRIP_AT = new THREE.Vector3(0.056, -0.025, 0);
const SLANT = 0.45;
/** The thing's frame in the hand's: y up the stick, x out of the palm's side (into the wind, the thumb up). */
export const HAND_TO_STICK = (() => {
  const y = new THREE.Vector3(SLANT, 0, -1).normalize();
  const x = new THREE.Vector3(0, -1, 0);
  return new THREE.Matrix4().makeBasis(x, y, new THREE.Vector3().crossVectors(x, y)).setPosition(GRIP_AT);
})();
/** Turned in the fingers so that it faces the wind, and a little outward: the child, behind it, sees it nearly round. */
const FACE = -1.07;

type Kind = 'pinwheel' | 'ribbon' | 'bubbles';
const ORDER: Kind[] = ['pinwheel', 'ribbon', 'bubbles'];
/** How far along the pocket each stands (m, the car's x): the pot where the child can see it. */
const PLACE: Record<Kind, number> = { pinwheel: -0.2, ribbon: -0.37, bubbles: -0.08 };
/** The door's pocket (cabin-lower.ts): where each thing stands in it, leaning in under the armrest; and the wrist that takes it. */
const POCKET = (k: Kind) => {
  const m = new THREE.Matrix4().makeRotationX(-0.34);
  m.multiply(new THREE.Matrix4().makeRotationY(Math.PI / 2));
  return m.setPosition(PLACE[k], 0.43, WIN_Z - 0.065);
};
const WRIST = (k: Kind | '', out: THREE.Vector3) => out.set(Math.min(-0.1, PLACE[k || 'pinwheel']), 0.75, WIN_Z - 0.15);
/** The spot in the picture the hand goes in and out by: low in the middle of the opening, so nothing it holds meets the frame. */
const BY: Pt = [800, 372];

/** The colours, by the seed: bright papers that sit with the clothes and the cabin. */
const SETS = [
  [0xe2574c, 0xf4d35e, 0xfaf3e3],
  [0x3f8fb5, 0xf6c453, 0xfdf6e6],
  [0xef8354, 0x4fb0a5, 0xfcefdc],
  [0xd9548a, 0x5fb7d4, 0xfff4e4],
  [0x6b9a4b, 0xf08a5d, 0xfaf1dc],
];

/** Seen from outside the car (outside-view.ts): the child leaves the thing standing in the window, its stick over the edge of the glass, and the glass comes up only so far (0..1). */
export const GAP = 0.72;
const CLIP = (() => {
  const y = new THREE.Vector3(-0.1, 0.75, 0.52).normalize();
  const x = new THREE.Vector3(0.8, 0.35, -0.45);
  x.addScaledVector(y, -x.dot(y)).normalize();
  return new THREE.Matrix4().makeBasis(x, y, new THREE.Vector3().crossVectors(x, y)).setPosition(-0.74, 1.425, 0.925);
})();
/** What Held needs of the outside view. */
interface Outside {
  active: boolean;
  pull: number;
  stop: number;
  body: { window: { z: number } };
}

const HOLD = POSES.indexOf('hold');
const CLOSED = TABLE_OF('hold');

type Phase = 'rest' | 'in' | 'down' | 'swap' | 'up' | 'out';

export class Held implements Grip, World {
  // What the arm reads (hand3d.ts Grip).
  inside = false;
  readonly by = BY;
  reach = 0;
  readonly at = WRIST('', new THREE.Vector3());
  private readonly to = new THREE.Vector3();
  twist = 0;
  // What the things read.
  readonly mount = new THREE.Matrix4();
  readonly ax = V();
  readonly up = V();
  readonly side = V();
  thick = 1;
  weight = 1;
  private water = 0;
  wet = 0;
  flick = 0;
  tick = 0;
  touch = '';
  t = 0;
  speed = 0;
  stow = 0;
  held = false;

  /** What is chosen, and what is in the hand ('' nothing). */
  want: Kind | '' = '';
  have: Kind | '' = '';
  phase: Phase = 'rest';
  private phaseT = 0;
  /** On its way to the pocket and back only to be dipped, and how long it has been wanting to. */
  private dipping = false;
  private dryT = 0;
  /** Behind the title card, or the window shut in one go: things change hands at once. */
  atOnce = false;
  private sound: HeldSound;
  private things = new Map<Kind, Thing>();
  private shared: Uniforms;
  private colours: number[];
  /** 0..1 out of the pocket and into the hand. */
  private inHand = 0;
  /** What the hand does with it: how far it leans over (the forearm's roll), edge on, waves. */
  private lean = 0;
  private edge = 0;
  private wave = 0;
  private asked: HandIntent | undefined;
  private air: AirNow | undefined;
  private wind = 0;
  private lag = 0;
  private pos = V();
  private pos0 = V();
  readonly vel = V();
  private q = new THREE.Quaternion();
  private q0 = new THREE.Quaternion();
  private seen = false;
  /** The car as it is drawn has its window a little further out than the cabin the arm is posed in (hand3d.ts viewFrom): where the arm's own space sits in the car, as last posed and as drawn, and the window's plane there. */
  private base = V();
  private off = V();
  plane = WIN_Z;
  private view: Outside | null = null;
  /** 0..1 stood in the window, seen from outside. */
  clip = 0;
  private waited = 0;

  constructor(
    private arm: Hand3D,
    seed: number,
    /** Where sounds go (none before the player's first click, nor with ?silent). */
    rig: () => Rig | null,
  ) {
    this.sound = new HeldSound(rig);
    this.shared = heldUniforms(arm.mat.uniforms);
    this.wx = arm.mat.uniforms.uWinX.value;
    this.wy = arm.mat.uniforms.uWinY.value;
    this.colours = SETS[Math.abs(seed) % SETS.length];
  }

  /** Choose what to hold ('' nothing). */
  choose(k: string): void {
    this.want = ORDER.includes(k as Kind) ? (k as Kind) : '';
    if (this.want) this.thing(this.want);
    if (this.want || this.have) this.arm.grip = this;
  }
  /** A ride begins: what is chosen is in the hand already (or nothing is, and nothing of this runs). */
  now(): void {
    const need = env.windowWant > 0.5 || env.window > 0.02 ? '' : this.want;
    if (this.have !== need) this.swap(need, 1);
    this.phase = 'rest';
    this.reach = this.clip = this.stow = 0;
    this.inside = this.arm.motion.comeIn = env.windowWait = this.dipping = false;
    // (What was still in the air is gone, and is not drawn any more: with an empty hand nothing here runs to take it away.)
    for (const [k, th] of this.things) {
      th.clear?.();
      if (th.loose && k !== this.have) th.loose.visible = false;
    }
    if (!this.want) this.arm.grip = null;
  }
  private thing(k: Kind): Thing {
    let th = this.things.get(k);
    if (!th) {
      th = new KINDS[k](this.shared, this.colours);
      this.things.set(k, th);
      const m = th.mesh;
      m.matrixAutoUpdate = false;
      m.traverse((o) => {
        o.layers.set(HAND_LAYER);
        o.frustumCulled = false;
      });
      if (th.loose) {
        th.loose.matrixAutoUpdate = false;
        th.loose.layers.set(HAND_LAYER);
        th.loose.frustumCulled = false;
        this.arm.root.add(th.loose);
      }
      this.arm.root.add(m);
      if (th.stays) {
        th.stays.matrixAutoUpdate = false;
        th.stays.matrix.copy(POCKET(k));
        th.stays.layers.set(HAND_LAYER);
        this.arm.root.add(th.stays);
      }
      this.putBy(k);
    }
    return th;
  }
  private stood(k: Kind): THREE.Matrix4 {
    const m = POCKET(k), s = this.things.get(k)!.stands;
    return s ? m.multiply(s) : m;
  }
  /** Stood in its place in the pocket. */
  private putBy(k: Kind): void {
    const th = this.things.get(k)!;
    this.held = false;
    const s = this.stow;
    this.stow = 1;
    this.setMount(this.stood(k));
    th.reset(this);
    th.draw(this, false);
    this.place(th, true);
    this.stow = s;
    this.seen = false;
  }
  /** Its mesh where it is. (In the pocket it is not drawn but when the child looks down there.) */
  private place(th: Thing, stowed: boolean): void {
    const m = th.mesh;
    const o = stowed ? NONE : this.off;
    m.matrix.copy(this.mount);
    // (Out there it is a small thing on a big car: drawn half as large again, or it would hardly be seen.)
    if (!stowed && this.clip > 0 && !th.loose) m.matrix.multiply(this.mt.makeScale(1 + 0.6 * this.clip, 1 + 0.6 * this.clip, 1 + 0.6 * this.clip));
    m.matrix.elements[12] -= o.x;
    m.matrix.elements[13] -= o.y;
    m.matrix.elements[14] -= o.z;
    m.matrixWorldNeedsUpdate = true;
    if (th.loose) {
      th.loose.matrix.makeTranslation(-o.x, -o.y, -o.z);
      th.loose.matrixWorldNeedsUpdate = true;
      th.loose.visible = !stowed || !!th.left;
    }
    if (m.userData.stowed !== stowed) m.traverse((o) => (o.frustumCulled = stowed));
    m.userData.stowed = stowed;
  }
  /** Where it is seen from. */
  from(view: Outside): void {
    this.view = view.active ? view : null;
    view.stop = this.clip > 0.02 ? GAP : 1;
  }
  /** As the frame is drawn: the arm is where it will be drawn (hand3d.ts viewFrom). From outside the thing stays to be seen when the arm no longer is. */
  drawn(view: Outside): void {
    if (!this.have) return;
    const th = this.things.get(this.have)!;
    const alone = this.clip > 0 && view.pull > 0.5;
    this.off.lerpVectors(this.base, this.arm.root.position, this.clip);
    if (this.clip > 0) this.place(th, false);
    for (const o of [th.mesh, th.loose]) {
      if (!o || o.userData.alone === alone) continue;
      o.traverse((c) => (alone ? c.layers.enable(0) : c.layers.set(HAND_LAYER)));
      o.userData.alone = alone;
    }
  }
  snap(what: Snap, k = 1): void {
    this.sound.snap(what, k * (1 - 0.8 * env.window));
  }
  /** What the fingertips feel on the lines going by (feedback.ts), the thing they hold feels too: a post, a wire, leaves. */
  touched(what: string): void {
    if (!this.have || this.inside || what === 'swish') return;
    this.tick++;
    this.touch = what;
  }
  private setMount(m: THREE.Matrix4): void {
    this.mount.copy(m);
    m.extractBasis(this.ax, this.up, this.side);
  }

  // ---- The arm's side of it ----
  plan(o: Hand3DInput, asked: HandIntent | undefined, dt: number): HandIntent | undefined {
    const arm = this.arm;
    const E = arm.motion.envOverride ? { ...env, ...arm.motion.envOverride } : env;
    this.air = o.air;
    this.wind = E.wind;
    this.speed = o.speed;
    this.asked = asked;
    const shut = E.windowWant > 0.5 || E.window > 0.02;
    const need = shut ? '' : this.want;
    const go = (p: Phase) => ((this.phase = p), (this.phaseT = 0));
    this.phaseT += dt;
    // (The glass there all at once, with the thing still out: it is away already. Only a page opened so, or a test, does that.)
    if (this.atOnce || (this.have && E.window > 0.3 && this.out())) {
      if (this.have !== need) this.swap(need, 1);
      go('rest');
      this.reach = this.stow = 0;
    }
    switch (this.phase) {
      case 'rest':
      case 'out':
        if (this.have !== need) (this.dipping = false), go('in');
        else if (this.dries(dt)) (this.dipping = true), go('in');
        else if (this.phase === 'out' && arm.motion.withdraw < 0.12) go('rest');
        break;
      case 'in':
        if (this.have === need && !this.dipping) go('out');
        else if (arm.motion.withdraw > 0.78 && !this.out()) go('down');
        break;
      case 'down':
        this.at.lerp(WRIST(this.have || need, this.to), 1 - Math.exp(-dt * 9));
        this.reach = Math.min(1, this.reach + dt / 0.5);
        if (this.reach >= 1 && (arm.W.distanceTo(this.at) < 0.045 || this.phaseT > 1.1) && (this.stow > 0.97 || !this.winds)) go('swap');
        break;
      case 'swap':
        // Let go of the one, then close on the other.
        this.at.lerp(WRIST(need || this.have, this.to), 1 - Math.exp(-dt * 9));
        if (this.dipping) {
          // (Down into the pot, and out again with soap on it.)
          this.inHand = Math.max(0, this.inHand - dt / 0.6);
          if (this.have !== need) this.dipping = false;
          else if (this.inHand <= 0) (this.dipping = false), this.things.get(this.have as Kind)!.dip?.(this);
        } else if (this.have !== need) {
          this.inHand = Math.max(0, this.inHand - dt / (this.turns ? 0.5 : 0.18));
          if (!this.have || this.inHand <= 0) this.swap(need, 0);
        } else {
          this.inHand = Math.min(1, this.inHand + dt / (this.turns ? 0.55 : 0.22));
          if (this.inHand >= 1 || !this.have) go('up');
        }
        break;
      case 'up':
        this.reach = Math.max(0, this.reach - dt / 0.42);
        if (this.have !== need) go('down');
        else if (this.reach <= 0) go('out');
    }
    this.inside = this.phase === 'in' || this.phase === 'down' || this.phase === 'swap' || this.phase === 'up';
    arm.motion.comeIn = this.inside;
    // (Wound in on its way to be put away; let out again once it is in the hand.)
    const wind = this.inside && this.have !== need ? 1 : this.phase === 'rest' || (this.phase === 'out' && arm.motion.withdraw < 0.35) ? 0 : this.stow;
    this.stow += clamp(wind - this.stow, -dt / 0.9, dt / 0.9);
    // The glass waits for it (a little while; it never has to for long).
    const wait = !!this.have && this.out();
    this.waited = wait && shut ? this.waited + dt : 0;
    env.windowWait = wait && this.waited < 3;
    // What the hand is doing, holding it.
    const p = asked?.pose;
    const s = clamp(asked?.strength ?? 1, 0, 1);
    const tilt = clamp(o.tilt ?? 0, -1, 1);
    const near = arm.motion.withdraw > 0.25 ? 1 : 0;
    const to = p === 'point' ? -0.27 * s : p === 'palmUp' ? 0.42 * s : -0.13 * tilt;
    this.lean += ((near ? -0.12 : to) - this.lean) * (1 - Math.exp(-dt * 7));
    this.edge += (clamp(o.palm ?? 0, 0, 1) - this.edge) * (1 - Math.exp(-dt * 8));
    this.wave += ((p === 'wave' ? s : 0) - this.wave) * (1 - Math.exp(-dt * 5));
    this.twist = this.have ? 0.62 * this.edge : 0;
    // (The fingers loosen as it is turned over in them.)
    if (this.turns && this.phase === 'swap' && this.inHand < 0.95) return undefined;
    if (this.have || (this.phase === 'swap' && need)) return HOLDING;
    return this.phase === 'rest' || this.phase === 'out' ? asked : undefined;
  }
  /** It has to be dipped again: once the hand has nothing else to do, or it has waited long enough. */
  private dries(dt: number): boolean {
    const th = this.have ? this.things.get(this.have)! : null;
    this.dryT = th?.dry ? this.dryT + dt : 0;
    return !!th?.dry && !this.view && (this.dryT > 6 || (this.dryT > 0.8 && this.vel.length() < 0.12));
  }
  private get turns(): boolean {
    return !!this.have && !!this.things.get(this.have)!.stands;
  }
  private get winds(): boolean {
    return !!this.have && !!this.things.get(this.have)!.winds;
  }
  /** Any of it out past the glass. */
  private out(): boolean {
    if (!this.have) return false;
    const e = this.mount.elements;
    const th = this.things.get(this.have)!;
    if (th.outPast?.(this.plane - 0.012)) return true;
    for (const p of th.bounds) if (e[2] * p.x + e[6] * p.y + e[10] * p.z + e[14] > this.plane - 0.012) return true;
    return false;
  }
  private swap(to: Kind | '', inHand: number): void {
    if (this.have) this.putBy(this.have);
    this.sound.update(null, 0);
    this.have = to;
    this.inHand = to ? inHand : 0;
    this.stow = 1 - inHand;
    this.seen = false;
    if (to) this.thing(to);
  }

  lay(D: Float32Array): void {
    const k = clamp(this.arm.motion.w[HOLD], 0, 1);
    if (k <= 0) return;
    // The fingers stay closed on it, whatever else would move them: the air, the window, a hand on camera.
    for (let c = TFAN; c < N; c++) if (c <= KNUCKLE || c === TUCK) D[c] += (CLOSED[c] - D[c]) * k;
    const t = this.t;
    const w = this.wave;
    // (Waved, the stick's top goes round in a ring: the forearm rolls and the wrist swings a quarter of a turn apart.)
    const roll = CLOSED[ROLL] + this.lean + 0.17 * w * Math.sin(t * 7.2);
    const live = clamp(D[ROLL] - CLOSED[ROLL], -0.5, 0.5);
    D[ROLL] += (roll + (this.arm.lastIn?.live ? 0.6 * live * clamp(this.arm.lastIn.live.k, 0, 1) : 0) - D[ROLL]) * k;
    D[YAW] += (0.1 + 0.27 * w * Math.cos(t * 7.2) - D[YAW]) * k;
    D[PITCH] *= 1 - 0.5 * k;
  }

  private m = new THREE.Matrix4();
  private mt = new THREE.Matrix4();
  private one = new THREE.Vector3(1, 1, 1);
  private p1 = V();
  private q1 = new THREE.Quaternion();
  private s1 = V();
  private dq = new THREE.Quaternion();
  carry(dt: number): void {
    const arm = this.arm;
    if (!this.have) {
      this.linger(dt);
      if (!this.want && this.phase === 'rest' && arm.motion.w[HOLD] < 0.004 && !this.flying) {
        arm.grip = null;
        this.sound.update(null, 0);
        env.windowWait = false;
      }
      return;
    }
    this.linger(dt);
    const th = this.things.get(this.have)!;
    // Where the hand has it, turned in the fingers; on its way from the pocket, between the two.
    this.m.compose(arm.W, arm.handQ, this.one).multiply(HAND_TO_STICK).multiply(this.mt.makeRotationY(FACE - 0.75 * this.edge));
    this.m.decompose(this.p1, this.q1, this.s1);
    if (this.inHand < 1) {
      const k = smoothstep(this.inHand, 0, 1);
      this.stood(this.have).decompose(this.pos0, this.q0, this.s1);
      // (What stands there the other way up is turned over in the fingers first, and then goes down.)
      const over = !!th.stands;
      this.p1.lerpVectors(this.pos0, this.p1, over ? smoothstep(this.inHand, 0, 0.55) : k);
      this.q1.slerpQuaternions(this.q0, this.dq.copy(this.q1), over ? smoothstep(this.inHand, 0.45, 1) : k);
    }
    // (Seen from outside: left standing in the window as the arm goes in, taken again as it comes out.)
    const v = this.view;
    const to = v && !this.inside ? smoothstep(v.pull, 0.1, 0.6) : 0;
    this.clip = v ? this.clip + clamp(to - this.clip, -dt * 4, dt * 4) : 0;
    this.base.copy(this.arm.root.position);
    this.off.copy(this.base);
    this.plane = v ? v.body.window.z : WIN_Z;
    this.p1.add(this.base);
    if (this.clip > 0) {
      const k = smoothstep(this.clip, 0, 1);
      CLIP.decompose(this.pos0, this.q0, this.s1);
      this.p1.lerp(this.pos0, k);
      this.q1.slerp(this.q0, k);
    }
    if (!this.seen) {
      this.pos.copy(this.p1);
      this.q.copy(this.q1);
      this.vel.set(0, 0, 0);
      this.lag = 0;
      this.held = true;
      this.setMount(this.m.compose(this.p1, this.q1, this.one));
      th.reset(this);
      this.seen = true;
    }
    this.weather(dt);
    // (The glass there already, however that came about: nothing is left through it.)
    if (!v && env.window > 0.3) th.bringIn?.(this.plane - 0.02);
    // The steps, the hand's way since the last picture shared out over them.
    this.lag += dt;
    let n = Math.floor(this.lag / STEP + 1e-6);
    this.lag = n > MOST ? 0 : Math.max(0, this.lag - n * STEP);
    n = Math.min(n, MOST);
    if (n > 0) {
      this.pos0.copy(this.pos);
      this.q0.copy(this.q);
      const v = this.s1.subVectors(this.p1, this.pos0).divideScalar(n * STEP);
      const jerk = (2 * Math.acos(Math.min(1, Math.abs(this.q0.dot(this.q1))))) / (n * STEP);
      for (let i = 1; i <= n; i++) {
        this.t += STEP;
        this.vel.copy(v);
        this.flick += Math.max(0, jerk - 0.9) * STEP;
        this.pos.lerpVectors(this.pos0, this.p1, i / n);
        this.q.slerpQuaternions(this.q0, this.q1, i / n);
        this.setMount(this.m.compose(this.pos, this.q, this.one));
        th.step(STEP, this);
      }
    }
    // (Drawn just where the hand is now.)
    this.setMount(this.m.compose(this.p1, this.q1, this.one));
    th.draw(this);
    this.place(th, false);
    this.sound.update(th.hum, (1 - 0.8 * env.window) * (this.out() ? 1 : 0.3));
  }

  /** What the air and the wet are, here and now. */
  private weather(dt: number): void {
    const a = this.air;
    // (The moon's trip moves as slowly as one under water, and says so with the same number: there is none there.)
    const none = clamp(a?.rise ?? 0, 0, 1);
    const water = (this.water = clamp(a?.water ?? 0, 0, 1) * (1 - none));
    this.thick = (1 - none) * (1 + 7 * water);
    this.weight = 1 - 0.84 * none - 0.8 * water;
    this.wet += (Math.max(water, clamp(env.rain * 1.6, 0, 1) * (1 - env.window)) - this.wet) * (1 - Math.exp(-dt * 0.5));
    this.shared.uWet.value = this.wet;
  }
  /** What is in the air still when its thing is put away: it goes on until it has ended. */
  private flying = false;
  private late = 0;
  private linger(dt: number): void {
    let any = false;
    for (const [k, th] of this.things) {
      if (k === this.have || !th.left) continue;
      if (!any) {
        any = true;
        this.late = Math.min(this.late + dt, MOST * STEP);
        if (!this.have) this.weather(dt);
      }
      let n = Math.floor(this.late / STEP + 1e-6);
      this.late -= n * STEP;
      for (; n > 0; n--) (this.have || (this.t += STEP)), th.fly!(STEP, this);
      th.draw(this, false);
      const l = th.loose!;
      const o = this.arm.root.position;
      l.matrix.makeTranslation(-o.x, -o.y, -o.z);
      l.matrixWorldNeedsUpdate = true;
      l.visible = !!th.left;
    }
    this.flying = any;
  }

  // ---- The world as the things have it ----
  private pt = V();
  point(x: number, y: number, z: number): THREE.Vector3 {
    return this.pt.set(x, y, z).applyMatrix4(this.mount);
  }
  windAt(p: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
    const a = this.air;
    const t = this.t;
    if (this.thick <= 0) return out.set(0, 0, 0);
    const water = this.water;
    const tun = clamp(a?.tunnel ?? 0, 0, 1);
    const wind = this.wind * (1 + 0.8 * clamp(a?.bridge ?? 0, 0, 1)) * (1 - 0.7 * tun) * (1 - water);
    const v = Math.max(0, this.speed);
    const move = Math.min(1, v / 6);
    // Gusts (hand3d.ts aero's own swells), a tunnel's churn quicker; the sea's sway slow and wide.
    const rough = (0.5 + 2.6 * wind + 1.8 * tun) * (0.3 + 0.7 * move) * (1 - water);
    const g = 0.6 * Math.sin(t * 1.74 + p.x * 2) + 0.35 * Math.sin(t * 4.91 + 1.3 + p.x * 4) + 0.2 * Math.sin(t * 8.3 + 2.1) + tun * 0.4 * Math.sin(t * 21.3 + p.x * 7);
    const g2 = 0.6 * Math.sin(t * 1.27 + 2 + p.z * 3) + 0.4 * Math.sin(t * 3.7 + p.x * 3) + 0.25 * Math.sin(t * 9.7 + 0.6);
    // (In still air something always stirs, hardly.)
    const breeze = wind * (1.6 + 1.1 * Math.sin(t * 0.53) + 0.7 * Math.sin(t * 1.31 + 1));
    out.set(-v * (1 - 0.72 * water) - breeze * 0.55 - (a?.buffet ?? 0) * 6 * (1 - water) + g * rough * 0.7, g2 * rough * 0.8 + 0.25 * water * Math.sin(t * 1.1 + p.x * 2), breeze * 0.45 + (a?.buffet ?? 0) * 2 + g2 * rough * 0.5 + 0.2 * water * Math.sin(t * 0.8 + 1));
    // The car goes along with the air in it: out past the glass is all of the wind, inside next to none.
    return out.multiplyScalar(0.03 + 0.97 * smoothstep(p.z, this.plane - 0.09, this.plane + 0.015));
  }
  // The door is a slab up to the sill, the glass a plane above it with the opening in it (from outside the car, the body's own).
  private inIt = false;
  private wx: THREE.Vector4;
  private wy: THREE.Vector4;
  keepOut(p: THREE.Vector3, first: boolean): void {
    const v = this.view;
    const z = this.plane;
    if (first) this.inIt = this.mount.elements[14] + this.mount.elements[6] * 0.15 < z;
    // The forearm and the hand.
    const arm = this.arm;
    if (this.clip < 0.5) {
      const b = this.base;
      const ex = arm.E.x + b.x, ey = arm.E.y + b.y, ez = arm.E.z + b.z;
      let dx = arm.W.x + b.x - ex, dy = arm.W.y + b.y - ey, dz = arm.W.z + b.z - ez;
      const l2 = dx * dx + dy * dy + dz * dz;
      // (On past the wrist as far as the knuckles.)
      const k = clamp(((p.x - ex) * dx + (p.y - ey) * dy + (p.z - ez) * dz) / l2, 0, 1.3);
      dx = p.x - ex - k * dx;
      dy = p.y - ey - k * dy;
      dz = p.z - ez - k * dz;
      const d = Math.hypot(dx, dy, dz);
      const r = 0.05 - 0.006 * k;
      if (d < r && d > 1e-6) {
        const f = r / d - 1;
        p.x += dx * f;
        p.y += dy * f;
        p.z += dz * f;
      }
    }
    const sill = v ? 1.02 : this.wy.z + this.wy.w * p.x;
    if (p.y < sill + 0.008) {
      const a = z - 0.09, b = z + 0.045;
      if (p.z > a && p.z < b) {
        // (On the door's edge it slides off, the way it hangs.)
        if (sill - p.y < 0.03) (p.y = sill + 0.008), (p.z += this.inIt ? -0.004 : 0.004);
        else p.z = this.inIt ? a : b;
      }
      this.inIt = p.z < z;
      return;
    }
    const now = p.z < z;
    if (now !== this.inIt) {
      const x0 = v ? -1.52 : this.wx.x + this.wx.y * p.y;
      const x1 = v ? 0 : this.wx.z + this.wx.w * p.y;
      const open = env.window < 0.3 && p.x > x0 && p.x < x1 && p.y < (v ? 1.58 : this.wy.x);
      if (open) this.inIt = now;
      else p.z = this.inIt ? z - 0.012 : z + 0.012;
    }
    if (this.inIt && p.y > 1.42) p.y = 1.42;
  }
  blocks(x: number, y: number, z0: number, z: number, r: number): boolean {
    const v = this.view;
    const p = this.plane;
    if (z < p && (y > 1.44 - r || y < 0.5)) return true;
    const sill = v ? 1.02 : this.wy.z + this.wy.w * x;
    if (y < sill + r) return z > p - 0.09 - r && z < p + 0.045;
    if (z0 < p === z < p) return false;
    const x0 = v ? -1.52 : this.wx.x + this.wx.y * y;
    const x1 = v ? 0 : this.wx.z + this.wx.w * y;
    // (From outside the glass is up as far as the thing.)
    return env.window > 0.3 || x < x0 || x > x1 || y > (v ? 1.58 : this.wy.x) || (!!v && y < 1.02 + GAP * 0.56);
  }
  airAt(p: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
    return this.windAt(p, out).sub(this.vel);
  }

  /** Behind the title card, where time stands still: the hand as it will be, holding what is chosen. */
  settle(): void {
    const arm = this.arm as unknown as { lastT: number; lastIn: Hand3DInput | null; update(o: Hand3DInput): void; motion: { last: number } };
    const o = arm.lastIn;
    if (!o) return;
    for (let i = 0; i < 90; i++) {
      arm.lastT = arm.motion.last = o.t - 1 / 60;
      arm.update(o);
    }
  }
  /** Testing: what is where. */
  get state() {
    return { want: this.want, have: this.have, phase: this.phase, reach: this.reach, inHand: this.inHand, out: this.out(), mount: this.mount.toArray(), sound: { level: this.sound.level, heard: this.sound.heard }, bounds: this.have ? this.things.get(this.have)!.bounds.map((p) => p.clone().applyMatrix4(this.mount).toArray()) : [], thing: this.have ? this.things.get(this.have)!.state : null };
  }
}
const KINDS = { pinwheel: Pinwheel, ribbon: Ribbon, bubbles: Bubbles };
const NONE = V();
const HOLDING: HandIntent = { pose: 'hold', strength: 1 };
