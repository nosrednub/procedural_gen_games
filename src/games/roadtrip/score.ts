// Play mode: a calm scoring game tied to the scenery. Each frame the things near
// the hand (a power line, a fence, a bridge, a river, an animal) become targets,
// each with the gestures that suit it. In ride mode the game picks the gesture
// for the hand and the trip still earns points (lighter ones: trip points); in
// play mode the player does (keys), and points come from riding the line, more
// for the right gesture at the right moment. No DOM in here: main.ts shows it.
// The touches themselves (a plucked wire, a fence post ticking past) are felt in
// feedback.ts, which adds its small bonuses through `bonus`.
import * as THREE from 'three';
import type { Hit } from './track';
import type { HandIntent, HandPose } from './hand-intent';
import { animalsNear, animalsLook } from './animals';
import { canSee, waterBelow } from './sight';
import { REF_W, REF_H } from './paint';
import { rideName, rideWord } from './moments';
import type { GameEvent } from './progress';
import { clamp } from '../../engine/rng';

/** Keys that make the hand do something in play mode. Space pinches, or grips a bridge. */
const KEYS: Record<string, HandPose | 'space'> = { ' ': 'space', z: 'point', x: 'palmUp', c: 'fist', v: 'wave', b: 'open' };

interface Target {
  id: string;
  name: string;
  /** Pose -> how well it suits (0..1+). */
  poses: Partial<Record<HandPose, number>>;
  aim: [number, number];
  /** Distance from the fingertips, reference pixels. */
  err: number;
  /** How near counts. */
  reach: number;
  /** Discrete targets pay once per id; others pay by the second. */
  once: number;
  /** The pose the game picks in ride mode. */
  auto: HandPose;
  /** An animal's world x, z (for its look up). */
  at?: [number, number];
}

export interface PlayIn {
  dt: number;
  t: number;
  /** Player steers and scores. */
  play: boolean;
  /** Ride along: the trip scores too, at RIDE_K of the rate. */
  ride?: boolean;
  /** Ride mode with the hand on its own: the game picks the gesture. */
  auto: boolean;
  /** Window up (weather): nothing scores. */
  shut: boolean;
  hits: Hit[];
  following: Hit | null;
  tip: [number, number];
  camera: THREE.Camera;
  carX: number;
  carZ: number;
  roadY: number;
  s: number;
  water: number;
  night: number;
}

export interface PlayOut {
  /** Passed to hand2d.draw as `intent`. */
  intent: HandIntent | undefined;
  /** A short, quiet hint for the HUD ('' for none). */
  prompt: string;
}

const NAME: Record<string, string> = { wire: 'power line', bridge: 'bridge', fence: 'fence', trees: 'tree tops', clouds: 'clouds', train: 'train roof', lamps: 'tunnel lamps' };
/** The word shown under the points: what earned them. */
const LABEL: Record<string, string> = { 'power line': 'wire', bridge: 'bridge rail', fence: 'fence', 'tree tops': 'treetops', clouds: 'clouds', water: 'water', 'tunnel lamps': 'tunnel lamps' };
const labelOf = (tg: Target) => (tg.id.startsWith('post:') ? 'fence post' : tg.name === 'train roof' ? rideWord.train : tg.name === 'power line' ? rideWord.wire : tg.name === 'tunnel lamps' ? rideWord.lamps : tg.name === 'bridge' ? rideWord.bridge : LABEL[tg.name] ?? tg.name);
const W = new THREE.Vector3();
const WAVES: Record<string, HandPose> = { cow: 'wave', sheep: 'wave', lamb: 'wave', horse: 'point', goat: 'point' };
const P = new THREE.Vector3();
/** Ride-along points, against play's (Play rewards the player's own skill: more, and a bigger multiplier). */
const RIDE_K = 0.3;
/** The streak multiplier's ceiling: riding along, and playing. */
const MULT_RIDE = 2;
const MULT_PLAY = 4;
/** Streak names for what feedback.ts doesn't name itself (it names the lines). */
const COMBO: Partial<Record<string, string>> = { water: 'River skimmer', animal: 'Friendly waves' };
type Act = 'wire' | 'fence' | 'post' | 'bridge' | 'train' | 'lamps' | 'water' | 'animal' | 'other';
const OBJ: { id: Act; title: string; goal: number; unit?: string }[] = [
  { id: 'wire', title: 'Tracing the wires', goal: 500, unit: 'm' },
  { id: 'post', title: 'Pluck fence posts', goal: 10 },
  { id: 'animal', title: 'Wave at the animals', goal: 5 },
  { id: 'bridge', title: 'Cross bridges', goal: 3 },
  { id: 'water', title: 'Skim the water', goal: 300, unit: 'm' },
];
function actOf(tg: Target): Act {
  if (tg.id.startsWith('post:')) return 'post';
  if (tg.id.startsWith('a:')) return 'animal';
  if (tg.id === 'water') return 'water';
  const n = tg.name;
  return n === 'power line' ? 'wire' : n === 'fence' ? 'fence' : n === 'bridge' ? 'bridge' : n === 'train roof' ? 'train' : n === 'tunnel lamps' ? 'lamps' : 'other';
}

export class Play {
  score = 0;
  streak = 0;
  mult = 1;
  /** Latest decisions, readable for testing. */
  targets: Target[] = [];
  pose: HandPose = 'flat';
  /** The gesture worth making now, for the key prompt (null for none). */
  hint: { id: string; key: string; label: string } | null = null;
  /** Objectives and combos go out here (to progress.emit). */
  onEvent: (e: GameEvent) => void = () => {};
  private obj: (typeof OBJ)[number] | null = null;
  private objValue = 0;
  private objSent = 0;
  private objWait = 0;
  private objN = 0;
  private objLast = -1;
  private lastS = -1;
  private beats = 0;
  private lastAct: Act = 'wire';
  private bridgeIds = new Map<string, number>();
  /** Points earned, where (reference px, at the thing that earned them), a word for it, and the line's id if it's a line. */
  onAward: (pts: number, x: number, y: number, label: string, id?: string) => void = () => {};
  /** What the pending points were earned on, and when last. */
  private pendSrc: { id: string; label: string; aim: [number, number]; t: number } | null = null;
  /** Visible water below the hand (world), looked for now and then. */
  private waterAt: THREE.Vector3 | null = null;
  private waterT = 0;
  private keys = new Set<string>();
  private spaceDown = false;
  private engaged = new Map<string, number>();
  private done = new Map<string, number>();
  private pend = 0;
  private pendT = 0;
  private lastAim: [number, number] = [0, 0];

  reset(): void {
    this.score = this.streak = 0;
    this.mult = 1;
    this.pend = this.pendT = 0;
    this.engaged.clear();
    this.done.clear();
    this.obj = null;
    this.objValue = this.objN = this.beats = 0;
    this.objWait = 1;
    this.bridgeIds.clear();
  }

  /** Feed key events; returns true if the key is one of ours. */
  key(k: string, down: boolean): boolean {
    if (!(k in KEYS)) return false;
    if (down) this.keys.add(k);
    else this.keys.delete(k);
    return true;
  }
  /** A gesture key is held (riding along, the player's own gesture, not the autopilot's). */
  get holding(): boolean {
    return this.keys.size > 0;
  }
  clearKeys(): void {
    this.keys.clear();
  }
  /**
   * Gestures by themselves (touch screens: set while a finger steers the hand). With no key held,
   * the hand makes the gesture that suits what it's on: the one the prompt would ask for.
   */
  autoGesture = false;
  /** The gesture the player's own hand is making on camera (cam-input.ts): counts as its key does. A fist on a rail grips it. */
  camPose: HandPose | 'space' | null = null;

  private held(near: Target | undefined): HandPose | null {
    const c = this.camPose;
    if (c && !this.keys.size) return near?.poses.grip && (c === 'space' || c === 'fist') ? 'grip' : c === 'space' ? 'pinch' : c;
    // The most recently pressed is last in a Set's order.
    let pose: HandPose | null = null;
    for (const k of this.keys) {
      const p = KEYS[k];
      pose = p === 'space' ? (near && near.poses.grip ? 'grip' : 'pinch') : p;
    }
    return pose;
  }

  update(i: PlayIn): PlayOut {
    const { dt, t } = i;
    this.targets = i.shut ? [] : this.find(i);
    const near = this.targets.filter((x) => x.err < x.reach).sort((a, b) => a.err / a.reach - b.err / b.reach)[0];
    const auto = this.autoGesture && near ? this.best(near) : 'flat';
    const held = this.held(near);
    const pressed = i.play ? held ?? (auto !== 'flat' ? auto : null) : null;
    let pose: HandPose = 'flat';
    let aim: [number, number] | undefined;
    let strength = 0.6;
    let prompt = '';
    this.hint = null;
    if (i.shut) {
      this.pose = 'flat';
      this.decay(dt);
      return { intent: undefined, prompt: 'the window is up' };
    }
    if (i.play) {
      pose = pressed ?? 'flat';
      if (pressed) (strength = 1), near && (aim = near.aim);
      if (near && !pressed) {
        const want = this.best(near);
        if (want !== 'flat') this.hint = { id: near.name, key: this.keyFor(want), label: `${this.verb(want)} the ${near.name}` };
        if (want !== 'flat') prompt = `${near.name}: ${this.keyFor(want)} to ${this.verb(want)}`;
        else prompt = near.name;
      }
    } else if (i.ride && held) {
      // Riding along, the gesture keys work too: the hand does what's held, wherever it is.
      pose = held;
      strength = 1;
      if (near) aim = near.aim;
    } else if (i.auto && near) {
      pose = near.auto;
      // A fence is ridden, and plucked now and then.
      if (near.name === 'fence' && Math.floor(t / 4) % 3 === 2) pose = 'pinch';
      aim = near.aim;
      strength = 0.8;
    }
    this.pose = pose;
    this.k = i.play ? 1 : i.ride ? RIDE_K : 0;
    if (this.k > 0) this.award(i, pose, near);
    else this.decay(dt);
    return { intent: { pose, aim, strength }, prompt };
  }

  private best(tg: Target): HandPose {
    let b: HandPose = 'flat';
    let v = -1;
    for (const [p, m] of Object.entries(tg.poses) as [HandPose, number][]) {
      if (m > v + (p === 'flat' ? 0.3 : 0)) (b = p), (v = m);
    }
    return tg.once ? tg.auto : b === 'flat' && tg.auto !== 'flat' ? tg.auto : b;
  }
  private keyFor(p: HandPose): string {
    return { grip: 'space', pinch: 'space', point: 'Z', palmUp: 'X', fist: 'C', wave: 'V', open: 'B', flat: '', hold: '' }[p];
  }
  private verb(p: HandPose): string {
    return { grip: 'grip', pinch: 'pluck', point: 'point', palmUp: 'turn over', fist: 'fist', wave: 'wave', open: 'spread', flat: 'ride', hold: '' }[p];
  }

  /** Rate of scoring now: 1 in play, RIDE_K riding along, 0 otherwise. */
  private k = 0;
  /** A small bonus for a touch (feedback.ts): a post ticked past, birds flushed. Returns the points given (the caller shows them, where it happened). */
  bonus(pts: number): number {
    if (this.k <= 0) return 0;
    const p = pts * this.mult * this.k;
    this.score += p;
    this.streak += 0.1;
    return p;
  }

  private award(i: PlayIn, pose: HandPose, near: Target | undefined): void {
    const { dt, t } = i;
    const ds = this.lastS < 0 ? 0 : clamp(i.s - this.lastS, 0, 10);
    this.lastS = i.s;
    const prevMult = this.mult;
    let engaged = false;
    // Riding a line always scores; the right gesture scores more, a gesture that doesn't suit it no less.
    const rate = (tg: Target) => Math.max(tg.poses[pose] ?? 0, tg.once ? 0 : tg.poses.flat ?? 0);
    for (const tg of this.targets) {
      const m = rate(tg);
      if (m <= 0 || tg.err >= tg.reach) {
        this.engaged.delete(tg.id);
        continue;
      }
      const q = clamp(1 - tg.err / tg.reach, 0, 1);
      if (tg.once) {
        const held = (this.engaged.get(tg.id) ?? 0) + dt;
        this.engaged.set(tg.id, held);
        if (held >= 0.2 && !(this.done.get(tg.id) !== undefined && this.done.get(tg.id)! > t)) {
          this.done.set(tg.id, t + 30);
          this.give(Math.round(tg.once * m * (0.6 + 0.4 * q) * this.mult * this.k), tg, 2.5);
          engaged = true;
          this.credit(actOf(tg), 1, 0, dt);
        }
      } else if (pose !== 'flat' || q > 0.25) {
        engaged = true;
        // The closer the better; the best line gets the share, not every line at once.
        if (tg !== near && near && rate(near) > 0) continue;
        const pts = dt * 10 * m * q * q * this.mult * this.k;
        this.credit(actOf(tg), 0, ds, dt, tg.id);
        this.lastAct = actOf(tg);
        this.pend += pts;
        this.score += pts;
        this.pendSrc = { id: tg.id === 'water' ? '' : tg.id, label: labelOf(tg), aim: tg.aim, t };
        if (q > 0.5) this.streak += dt;
      }
    }
    if (!engaged) this.decay(dt);
    this.mult = this.multFor(this.streak);
    const name = COMBO[this.lastAct];
    if (this.mult > prevMult && name) this.onEvent({ kind: 'combo', name, n: this.beats });
    if (this.streak === 0) this.beats = 0;
    this.objective(dt);
    // What was earned goes up from the fingertips as a small "+N" every second or so
    // (the streak's name and count are feedback.ts's combo).
    this.pendT += dt;
    // (Riding along, less often: it's a screensaver as much as a game.)
    // They show where they were earned (on the line, where the fingers cross it), with its name;
    // if the hand has left it a while since, they're kept quietly rather than shown over nothing.
    if (this.pendT > (this.k < 1 ? 2.8 : 1.3) && this.pend >= 3) {
      const src = this.pendSrc;
      if (src && t - src.t < 0.6) {
        this.beats++;
        this.onAward(Math.round(this.pend), src.aim[0], src.aim[1], src.label, src.id || undefined);
      }
      this.pend = 0;
      this.pendT = 0;
    } else if (this.pendT > 4) this.pend = this.pendT = 0;
    // Forget done ids that have passed.
    if (this.done.size > 60) for (const [k, v] of this.done) if (v < t) this.done.delete(k);
  }

  /** Count progress toward the current objective. */
  private credit(a: Act, n: number, metres: number, dt: number, id = ''): void {
    if (a === 'post' || a === 'animal') this.lastAct = a;
    if (!this.obj || this.obj.id !== a) return;
    if (a === 'bridge') {
      const e = (this.bridgeIds.get(id) ?? 0) + dt;
      this.bridgeIds.set(id, e);
      if (e > 1.5 && e - dt <= 1.5) this.objValue += 1;
    } else this.objValue += n + metres;
  }
  private objective(dt: number): void {
    if (this.obj) {
      this.objSent -= dt;
      const done = this.objValue >= this.obj.goal;
      const v = Math.floor(this.objValue);
      if (done || (this.objSent <= 0 && v !== this.objLast)) {
        this.objSent = 0.4;
        this.objLast = v;
        this.onEvent({ kind: 'objective', id: `${this.obj.id}${this.objN}`, title: this.obj.id === 'bridge' ? rideName.bridges : this.obj.title, value: Math.min(this.obj.goal, Math.floor(this.objValue)), goal: this.obj.goal, unit: this.obj.unit, done });
      }
      if (done) {
        this.obj = null;
        this.objWait = 4;
      }
      return;
    }
    if ((this.objWait -= dt) > 0) return;
    // Choose from what's around, else the next in turn.
    const around = new Set(this.targets.map(actOf));
    const pool = OBJ.filter((o) => around.has(o.id) && o.id !== this.lastObj);
    if (!pool.length) return;
    this.obj = pool[this.objN % pool.length];
    this.lastObj = this.obj.id;
    this.objN++;
    this.objValue = 0;
    this.objLast = -1;
    this.objSent = 0;
    this.bridgeIds.clear();
  }
  private lastObj: Act | '' = '';
  private give(pts: number, tg: Target, streak: number): void {
    this.score += pts;
    this.beats++;
    this.lastAct = 'animal';
    this.streak += Math.min(streak, 1);
    const line = !tg.id.startsWith('a:');
    this.onAward(pts, tg.aim[0], tg.aim[1], labelOf(tg), line ? tg.id.replace(/^post:\d+:/, '') : undefined);
    // Animals waved at look up and turn their heads to the car.
    if (tg.at) animalsLook(tg.at[0], tg.at[1], 9);
  }
  private decay(dt: number): void {
    this.streak = Math.max(0, this.streak - dt * 1.5);
    this.mult = this.multFor(this.streak);
  }
  /** ×1 to ×4 in Play (a streak of 8 s a step), at most ×2 riding along. */
  private multFor(streak: number): number {
    return 1 + Math.min((this.k < 1 ? MULT_RIDE : MULT_PLAY) - 1, Math.floor(streak / 8));
  }

  private find(i: PlayIn): Target[] {
    const out: Target[] = [];
    const [tx, ty] = i.tip;
    const refY = (ny: number) => ((1 - ny) / 2) * REF_H;
    // Lines under the fingertips' column.
    for (const h of i.hits) {
      const y = refY(h.y);
      const err = Math.abs(y - ty) * (i.following && h.id === i.following.id ? 0.85 : 1);
      const base = { id: h.id, name: NAME[h.kind], aim: [tx, y] as [number, number], err, reach: 34, once: 0 };
      if (h.kind === 'wire') out.push({ ...base, poses: { flat: 1 }, auto: 'flat' });
      else if (h.kind === 'bridge') out.push({ ...base, poses: { grip: 1.6, flat: 0.5 }, auto: 'grip' });
      else if (h.kind === 'train' || h.kind === 'lamps') out.push({ ...base, poses: { flat: 1 }, auto: 'flat' });
      else if (h.kind === 'fence') {
        out.push({ ...base, poses: { flat: 0.7 }, auto: 'flat' });
        // Each post, as it passes the fingertips, can be pinched.
        out.push({ ...base, id: `post:${Math.floor(i.s / 4)}:${h.id}`, poses: { pinch: 1 }, once: 5, reach: 30, auto: 'pinch' });
      } else if (h.kind === 'trees') out.push({ ...base, poses: { flat: 0.5, point: 0.5 }, auto: 'flat' });
      else out.push({ ...base, poses: { flat: 0.4, open: 0.5 }, auto: 'flat' });
    }
    // Water below: a river from a bridge, or a lake by the road; only where the child can see
    // open water down past the fingers (and the points show on it).
    const bridge = i.hits.some((h) => h.kind === 'bridge' && h.dist < 90);
    if ((this.waterT -= i.dt) <= 0) {
      this.waterT = 0.3;
      const found = i.water > 0.15 || bridge ? waterBelow(tx, ty, W) : null;
      this.waterAt = found ? (this.waterAt ?? new THREE.Vector3()).copy(found) : null;
    }
    if (this.waterAt) {
      P.set(this.waterAt.x - i.carX, this.waterAt.y - i.roadY, this.waterAt.z - i.carZ).project(i.camera);
      if (P.z < 1 && P.z > -1) out.push({ id: 'water', name: 'water', poses: { palmUp: 0.7, flat: bridge ? 0 : 0.15 }, aim: [((P.x + 1) / 2) * REF_W, refY(P.y)], err: 10, reach: 100, once: 0, auto: 'palmUp' });
    }
    // Animals in the fields.
    for (const a of animalsNear(i.carX, i.carZ, 90)) {
      P.set(a.x - i.carX, a.y + 0.9 - i.roadY, a.z - i.carZ).project(i.camera);
      if (P.z >= 1 || P.z <= -1) continue;
      const x = ((P.x + 1) / 2) * REF_W;
      const y = refY(P.y);
      const err = Math.hypot(x - tx, y - ty);
      if (err > 200) continue;
      // Only animals the child can see (not behind a hill, the pillar or the door).
      if (!canSee(a.x, a.y + 0.9, a.z)) continue;
      const w = WAVES[a.sp] ?? 'wave';
      out.push({ id: `a:${a.sp}:${Math.round(a.x)}:${Math.round(a.z)}`, name: a.sp, poses: { wave: w === 'wave' ? 1 : 0.7, point: w === 'point' ? 1 : 0.7 }, aim: [x, y], err, reach: 130, once: 12, auto: w, at: [a.x, a.z] });
    }
    return out;
  }
}
