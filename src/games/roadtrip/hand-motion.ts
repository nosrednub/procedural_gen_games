// How the child's hand moves: the joint angles for each moment, painted by hand2d.ts.
//
// Three layers, added together:
// - the flat hand riding the wind (the wrist following the line, the fingers fluttering
//   in the airflow): what the hand always did, and still does with no intent;
// - the pose the game asks for (point, pinch, fist, open, palm up, wave, grip), reached
//   through springs, so every joint swings in with a little follow-through and
//   overshoot, the fingertips lagging the knuckles;
// - idle gestures, now and then, when the hand is free: a wave rippling through the
//   fingers, drumming, clenching slowly, spreading, a gust catching the hand, the wrist
//   flexing, a little wave, the palm turned up to catch rain. They fade away under an
//   active intent.
// Plus the window: when it goes up, the arm draws back inside, the fingers loosening.
import type { HandIntent, HandPose } from './hand-intent';
import { env } from './env';

// ---- Channels: one number per joint ----
/** Wrist pitch (radians, fingers up), added to the line's. */
export const PITCH = 0;
/** Turn of the forearm: 0 back of the hand up (as in the picture) .. 1 palm up. */
export const ROLL = 1;
/** A swing of the wrist after the hand is placed (waving): the fingertips leave their spot. */
export const YAW = 2;
/** The thumb: swing about its base, then its three joints. */
export const TFAN = 3;
export const TH = 4;
/** Fan of each finger (index .. little) about its knuckle. */
export const FAN = 7;
/** Flex of each finger's three joints: FLEX + finger * 3 + joint (positive curls the tip down, toward the palm). */
export const FLEX = 11;
/** How far the thumb reaches for the index tip (0..1). */
export const PINCH = 23;
/** How strongly the knuckles stand out (a clenched fist). */
export const KNUCKLE = 24;
/** An offset of the whole hand after it is placed (reference units): gusts push it back. */
export const OX = 25;
export const OY = 26;
/** How far the thumb folds across the curled fingers (0..1), as in a fist or pointing. */
export const TUCK = 27;
export const N = 28;

export const POSES: readonly HandPose[] = ['flat', 'point', 'pinch', 'fist', 'open', 'palmUp', 'wave', 'grip'];
export const poseIndex = (p: HandPose) => POSES.indexOf(p);

/** Idle gestures, by name (for testing: `__hand.idle(name)`). */
export type IdleKind = 'ripple' | 'drum' | 'clench' | 'spread' | 'gust' | 'flex' | 'wave' | 'catch';
const IDLE_LEN: Record<IdleKind, number> = { ripple: 3.6, drum: 3.4, clench: 4.6, spread: 2.8, gust: 4.2, flex: 3.2, wave: 2.8, catch: 6.5 };
/** Idles that leave the index finger and the wrist alone, so they can play while the player steers. */
const SOFT: IdleKind[] = ['ripple', 'drum'];

// ---- The poses (absolute joint angles; PITCH is a bias on the line's pitch) ----
type Table = Partial<{ pitch: number; roll: number; tfan: number; th: number[]; fan: number[]; flex: number[][]; pinch: number; tuck: number; knuckle: number }>;
const TABLE: Record<HandPose, Table> = {
  flat: {},
  // Index out straight, the others curled tight into the palm, the thumb folded over them.
  point: { roll: 0.1, tfan: 0.12, th: [0.12, 0.3, 0.25], tuck: 0.15, fan: [-0.05, 0.05, 0.08, 0.12], flex: [[-0.06, -0.02, 0], [1.45, 1.7, 1.15], [1.5, 1.7, 1.15], [1.55, 1.65, 1.1]], knuckle: 0.6 },
  // Thumb and index tips meeting; the other fingers loosely curled behind.
  pinch: { roll: 0.14, pitch: 0.06, tfan: -0.1, th: [0, 0.2, 0.2], fan: [0.04, 0.1, 0.18, 0.28], flex: [[0.5, 0.7, 0.45], [0.3, 0.45, 0.3], [0.4, 0.5, 0.32], [0.5, 0.55, 0.35]], pinch: 1, knuckle: 0.3 },
  // Clenched: every finger rolled into the palm, the thumb across the front.
  fist: { roll: 0.06, pitch: 0.06, tfan: 0.2, th: [0.1, 0.4, 0.35], tuck: 1, fan: [0.04, 0.04, 0.06, 0.08], flex: [[1.55, 1.85, 1.3], [1.6, 1.85, 1.3], [1.6, 1.85, 1.3], [1.6, 1.8, 1.25]], knuckle: 1 },
  // Fingers spread wide and straight, the thumb out.
  open: { pitch: 0.08, tfan: -0.32, th: [-0.12, -0.08, -0.04], fan: [-0.48, -0.17, 0.14, 0.44], flex: [[-0.12, -0.08, -0.05], [-0.1, -0.08, -0.05], [-0.08, -0.06, -0.04], [-0.06, -0.05, -0.03]] },
  // Turned over, palm to the sky, the fingers softly cupped.
  palmUp: { roll: 1, pitch: -0.4, tfan: 0.32, th: [0, 0.05, 0.05], fan: [-0.08, -0.02, 0.04, 0.1], flex: [[-0.16, -0.1, -0.04], [-0.14, -0.08, -0.03], [-0.12, -0.06, -0.02], [-0.1, -0.05, 0]] },
  // Raised, a little turned to show the palm, fingers apart (the swing is added on top).
  wave: { roll: 0.12, pitch: 0.3, tfan: 0.15, th: [-0.05, 0, 0], fan: [-0.18, -0.05, 0.08, 0.2], flex: [[-0.05, -0.03, 0], [-0.05, -0.03, 0], [-0.04, -0.02, 0], [-0.03, -0.02, 0]] },
  // Curled as if round a rail: a hook, the thumb opposite.
  grip: { tfan: 0.15, th: [0.3, 0.6, 0.45], tuck: 1, fan: [0, 0.02, 0.04, 0.06], flex: [[0.85, 1.15, 0.8], [0.9, 1.15, 0.8], [0.95, 1.15, 0.8], [1.0, 1.1, 0.75]], knuckle: 0.5 },
};
function tableTo(p: HandPose, out: Float32Array): Float32Array {
  const T = TABLE[p];
  out.fill(0);
  out[PITCH] = T.pitch ?? 0;
  out[ROLL] = T.roll ?? 0;
  out[TFAN] = T.tfan ?? 0;
  for (let i = 0; i < 3; i++) out[TH + i] = T.th?.[i] ?? 0;
  for (let k = 0; k < 4; k++) {
    out[FAN + k] = T.fan?.[k] ?? 0;
    for (let i = 0; i < 3; i++) out[FLEX + k * 3 + i] = T.flex?.[k][i] ?? 0;
  }
  out[PINCH] = T.pinch ?? 0;
  out[TUCK] = T.tuck ?? 0;
  out[KNUCKLE] = T.knuckle ?? 0;
  return out;
}
const POSE_T: Float32Array[] = POSES.map((p) => tableTo(p, new Float32Array(N)));

// ---- Springs: stiffness and damping per channel (distal joints softer, so they trail and overshoot) ----
const K = new Float32Array(N);
const Z = new Float32Array(N);
K[PITCH] = 60; Z[PITCH] = 0.6;
K[ROLL] = 110; Z[ROLL] = 1; // (critically damped: palm down to palm up in about 0.4 s, eased, no overshoot)
K[YAW] = 60; Z[YAW] = 0.6;
K[TFAN] = 70; Z[TFAN] = 0.55;
for (let i = 0; i < 3; i++) (K[TH + i] = [80, 70, 60][i]), (Z[TH + i] = [0.58, 0.5, 0.45][i]);
for (let k = 0; k < 4; k++) {
  K[FAN + k] = 75; Z[FAN + k] = 0.55;
  for (let i = 0; i < 3; i++) (K[FLEX + k * 3 + i] = [110, 85, 62][i] - k * 6), (Z[FLEX + k * 3 + i] = [0.56, 0.48, 0.42][i]);
}
K[PINCH] = 55; Z[PINCH] = 0.85;
K[KNUCKLE] = 50; Z[KNUCKLE] = 0.9;
K[TUCK] = 55; Z[TUCK] = 0.85;
K[OX] = 40; Z[OX] = 0.7;
K[OY] = 40; Z[OY] = 0.7;

/** The player's own hand, seen by the camera (cam-input.ts): its joints in these channels, and how much they count (0..1, eased). */
export interface LiveHand {
  ch: Float32Array;
  k: number;
}

export interface MotionIn {
  t: number;
  speed: number;
  vy: number;
  onLine: number;
  pitch: number;
  steer?: boolean;
  still?: boolean;
  intent?: HandIntent;
  live?: LiveHand;
}

/** A small deterministic generator for idle timing. */
function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}
/** How far each finger fans out as the hand spreads (flat hand). */
const SPREAD_FAN = [-0.09, -0.02, 0.05, 0.11];
/** The weight asked of pose i when the intent is pose pi at strength str: the flat hand takes what the intent leaves. */
const poseWeight = (i: number, pi: number, str: number) => (i === 0 ? (pi === 0 ? 1 : 1 - str) : i === pi ? str : 0);
const smooth01 = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
/** Rise, hold, fall over 0..1 (the share of the time spent rising and falling). */
const envelope = (p: number, edge = 0.25) => smooth01(p / edge) * smooth01((1 - p) / edge);

export class HandMotion {
  /** The pose the hand is placed by (its anchor lands on the target): flat + intent. */
  readonly base = new Float32Array(N);
  /** What is drawn: the base, idles and swings on top. */
  readonly draw = new Float32Array(N);
  /** Smoothed weight of each pose (for blending the anchor point). */
  readonly w = new Float32Array(POSES.length);
  /** 0 the hand out of the window .. 1 drawn back inside. */
  withdraw = 0;
  private withdrawV = 0;
  private wantIn = false;
  /** Overrides of the shared weather, for testing. */
  envOverride: Partial<typeof env> | null = null;

  // Flat layer (as before).
  private last = -1;
  private pitch = 0;
  private pv = 0;
  private tight = 0;
  private curl = 0;
  private spread = 0.1;
  // Intent layer.
  private s = new Float32Array(N);
  private sv = new Float32Array(N);
  private goal = new Float32Array(N);
  private slow = new Float32Array(N);
  private wv = new Float32Array(POSES.length);
  private idleScale = 1;
  // Idle layer.
  private calm = 0;
  private idxW = 1;
  private unsteered = 1;
  private softGain = 1;
  private idle: { kind: IdleKind; t0: number; len: number; seed: number; fade: number } | null = null;
  private nextIdle = 5;
  private rand = rng(7);
  private gust = 0;
  /** Seconds the pose has been driven by a strong intent. */
  activeIntent = 0;

  /** Start an idle gesture now (for testing, and the old `poke`). */
  start(kind: IdleKind, t = this.last): void {
    this.idle = { kind, t0: t, len: IDLE_LEN[kind], seed: this.rand() * 100, fade: -1 };
  }
  get idleKind(): IdleKind | null {
    return this.idle?.kind ?? null;
  }

  update(o: MotionIn): void {
    const base = this.base;
    const out = this.draw;
    if (o.still) {
      base.fill(0);
      out.fill(0);
      this.w.fill(0);
      this.w[0] = 1;
      return;
    }
    const dt = this.last < 0 ? 1 / 60 : Math.min(0.1, Math.max(0, o.t - this.last));
    this.last = o.t;
    const t = o.t;
    const E = this.envOverride ? { ...env, ...this.envOverride } : env;
    const speed = Math.min(1.4, Math.max(0, o.speed));

    // ---- The flat hand, as it always was ----
    this.tight += (Math.min(1, Math.max(0, o.onLine)) - this.tight) * Math.min(1, dt * 2.5);
    const tight = this.tight;
    this.curl += (0.02 - tight * 0.1 - this.curl) * Math.min(1, dt * 2);
    this.spread += (0.1 - tight * 0.5 - this.spread) * Math.min(1, dt * 2);
    const want = o.pitch + Math.max(-0.2, Math.min(0.2, o.vy * 0.22));
    this.pv += ((want - this.pitch) * 60 - this.pv * 11) * dt;
    this.pitch += this.pv * dt;
    const slow = this.slow;
    slow.fill(0);
    for (let k = 0; k < 4; k++) {
      const c = this.curl * (0.7 + k * 0.12);
      slow[FLEX + k * 3] = c * 0.35;
      slow[FLEX + k * 3 + 1] = c * 0.75;
      slow[FLEX + k * 3 + 2] = c * 0.55;
      slow[FAN + k] = this.spread * SPREAD_FAN[k];
    }
    slow[TFAN] = 0;
    slow[TH] = -0.06 * (1 - tight);
    slow[TH + 1] = 0.08 * (1 - tight);
    slow[TH + 2] = 0.05;

    // ---- The intent: target weights, and springs toward the blended pose ----
    // (Followed on camera, the player's own fingers make the pose, laid over all this at the end: the
    // game's version of it stands back, so the hand stays where it is put as the fingers close. Not
    // pointing with the window up: then the arm brings the fingertip to the glass, hand3d.ts.)
    const intent = o.intent;
    const lk = o.live ? Math.min(1, Math.max(0, o.live.k)) : 0;
    const str = intent ? Math.min(1, Math.max(0, intent.strength ?? 1)) * (intent.pose === 'point' && E.window > 0.5 ? 1 : 1 - lk) : 0;
    const pi = intent ? Math.max(0, poseIndex(intent.pose)) : 0;
    /** How strongly a pose other than the flat hand is asked for (a flat intent leaves the hand free for idles). */
    const strP = pi > 0 ? str : 0;
    this.activeIntent = strP > 0.3 ? this.activeIntent + dt : 0;
    const goal = this.goal;
    goal.fill(0);
    for (let i = 1; i < POSES.length; i++) {
      const wi = poseWeight(i, pi, str);
      if (wi <= 0) continue;
      const T = POSE_T[i];
      for (let c = 0; c < N; c++) goal[c] += wi * (c === PITCH || c === YAW || c === OX || c === OY || c === PINCH || c === TUCK || c === KNUCKLE || c === ROLL ? T[c] : T[c] - slow[c]);
    }
    // The window going up: the arm comes in, the fingers loosen and curl a little.
    // Come in as soon as the window is wanted up (before the glass moves), so the rising
    // edge never crosses the arm; go back out once it is wanted down and mostly open.
    const win = E.window;
    const wantUp = (E as { windowWant?: number }).windowWant ?? (win > 0.3 ? 1 : 0);
    if (wantUp > 0.5 || win > 0.3) this.wantIn = true;
    else if (win < 0.2) this.wantIn = false;
    // Springs, in small steps so a long frame can't make them ring.
    const steps = Math.max(1, Math.ceil(dt / (1 / 120)));
    const h = dt / steps;
    for (let n = 0; n < steps; n++) {
      for (let c = 0; c < N; c++) {
        const k = K[c];
        const a = k * (goal[c] - this.s[c]) - 2 * Z[c] * Math.sqrt(k) * this.sv[c];
        this.sv[c] += a * h;
        this.s[c] += this.sv[c] * h;
      }
      for (let i = 0; i < POSES.length; i++) {
        const a = 34 * (poseWeight(i, pi, str) - this.w[i]) - 2 * 0.95 * Math.sqrt(34) * this.wv[i];
        this.wv[i] += a * h;
        this.w[i] += this.wv[i] * h;
      }
      // (Quick enough that the arm is in well before the glass, which starts 2.5 s after the first drops.)
      const wa = 10 * ((this.wantIn ? 1 : 0) - this.withdraw) - 2 * 1.0 * Math.sqrt(10) * this.withdrawV;
      this.withdrawV += wa * h;
      this.withdraw += this.withdrawV * h;
    }
    this.withdraw = Math.min(1.02, Math.max(-0.02, this.withdraw));
    const wIntent = 1 - Math.max(0, Math.min(1, this.w[0]));
    this.idleScale += (1 - strP - this.idleScale) * Math.min(1, dt * 3);
    const quiet = Math.max(0, this.idleScale) * (1 - Math.min(1, Math.max(0, this.withdraw)));

    // ---- Base: flat (with its flutter, damped as a pose takes over) + the sprung pose ----
    // (Small: the fingers are held together and firm in the air; only their tips quiver.)
    const amp = (0.006 + 0.016 * speed) * (1 - tight * 0.55) * (1 - 0.7 * wIntent);
    base[PITCH] = this.pitch + this.s[PITCH];
    for (let c = 1; c < N; c++) base[c] = slow[c] + this.s[c];
    for (let k = 0; k < 4; k++) {
      const ph = k * 1.7;
      const flut = Math.sin(t * (13 + k * 2.3) + ph) * 0.6 + Math.sin(t * (7.1 + k * 1.3) + ph * 2.1) * 0.4;
      const ripple = Math.sin(t * 2.2 - k * 0.6) * 0.5 + 0.5;
      const r = (ripple - 0.5) * 0.08 * (1 - tight) * (1 - wIntent);
      base[FLEX + k * 3] += r * 0.35 * (0.7 + k * 0.12) + flut * amp * 0.6;
      base[FLEX + k * 3 + 1] += r * 0.75 + flut * amp;
      base[FLEX + k * 3 + 2] += r * 0.55 + flut * amp * 1.2;
      base[FAN + k] += flut * amp * 0.3;
    }
    const thumbFlut = Math.sin(t * 9.3 + 0.7) * amp * 0.6;
    base[TH] += thumbFlut;
    base[TH + 1] += thumbFlut;
    base[TH + 2] += thumbFlut;
    // Never frozen: a tiny, slow, constant stir in every joint (in the base, so the anchor stays put).
    for (let k = 0; k < 4; k++) {
      const m = Math.sin(t * (0.71 + k * 0.13) + k * 2.1) * 0.6 + Math.sin(t * (1.37 + k * 0.29) + k) * 0.4;
      base[FLEX + k * 3 + 1] += m * 0.022;
      base[FLEX + k * 3 + 2] += m * 0.016;
      base[FAN + k] += Math.sin(t * (0.53 + k * 0.11) + k * 1.3) * 0.012;
    }
    base[TFAN] += Math.sin(t * 0.61 + 0.4) * 0.025;
    base[PITCH] += Math.sin(t * 0.43) * 0.008 + Math.sin(t * 1.13 + 1) * 0.005;

    // ---- Draw = base + live swings + idles ----
    out.set(base);
    // A wave intent: the wrist swings side to side, the fingers flutter behind it.
    const ww = this.w[poseIndex('wave')];
    if (ww > 0.01) {
      const sw = Math.sin(t * 8.4);
      out[YAW] += ww * sw * 0.3;
      for (let k = 0; k < 4; k++) {
        const lag = Math.sin(t * 8.4 - 0.9 - k * 0.35);
        out[FLEX + k * 3 + 1] += ww * lag * 0.16;
        out[FLEX + k * 3 + 2] += ww * lag * 0.2;
        out[FAN + k] += ww * Math.sin(t * 8.4 - 0.6) * 0.04 * (k - 1.5);
      }
    }
    // A pointing finger has a little life: a tiny bob as if tracking.
    const wp = this.w[poseIndex('point')];
    if (wp > 0.01) out[FLEX] += wp * Math.sin(t * 2.7) * 0.03;
    // Gusts against the hand: always a little, more at speed; the hand is lifted and pushed back.
    this.gust += (((Math.sin(t * 0.37) + Math.sin(t * 0.91 + 2) * 0.6) * 0.5 + 0.2) * E.wind - this.gust) * Math.min(1, dt * 0.8);
    // (Never while riding a line or steering: then the fingertip stays exactly where it is put.)
    this.unsteered += ((o.steer ? 0 : 1) - this.unsteered) * Math.min(1, dt * 3);
    const loose = (1 - tight) * this.unsteered * (1 - wIntent);
    out[PITCH] += this.gust * 0.05 * speed * loose;
    out[OX] += this.gust * 8 * speed * loose;
    out[OY] -= this.gust * 5 * speed * loose;
    // Withdraw: fingers loosen and curl as the arm comes in.
    const wd = Math.min(1, Math.max(0, this.withdraw));
    if (wd > 0) {
      // (Not a pointing index finger: drawing on the glass it stays out straight, its tip on the glass
      // where the arm puts it, hand3d.ts; curled, it hung a few centimetres short of the line it drew.)
      for (let k = 0; k < 4; k++) {
        const c = wd * (k === 0 ? 1 - Math.min(1, Math.max(0, wp)) : 1);
        out[FLEX + k * 3] += c * 0.35;
        out[FLEX + k * 3 + 1] += c * 0.5;
        out[FLEX + k * 3 + 2] += c * 0.35;
      }
      out[PITCH] -= wd * 0.08;
    }

    // ---- Idles ----
    // Riding a line or steered by the player, only gestures that leave the index fingertip and the
    // wrist where they are (ripples and drumming in the other fingers); free, any of them.
    const soft = !!o.steer || tight >= 0.3;
    this.idxW += ((soft ? 0 : 1) - this.idxW) * Math.min(1, dt * 4);
    this.softGain += ((soft ? 0.6 : 1) - this.softGain) * Math.min(1, dt * 4);
    const free = strP < 0.3 && wd < 0.05;
    this.calm = free ? this.calm + dt : 0;
    const g0 = this.idle;
    // A gesture that no longer fits fades out quickly rather than snapping off.
    if (g0 && g0.fade < 0 && (!free || (soft && !SOFT.includes(g0.kind)) || (g0.kind === 'catch' && E.window > 0.3))) g0.fade = t;
    if (!this.idle && this.calm > this.nextIdle * (soft ? 0.7 : 1)) {
      this.start(this.pick(E, speed, soft), t);
      this.calm = 0;
      this.nextIdle = 4.5 + this.rand() * 8;
    }
    if (this.idle) {
      const g = this.idle;
      const p = (t - g.t0) / g.len;
      const fade = g.fade < 0 ? 1 : 1 - smooth01((t - g.fade) / 0.35);
      if (p >= 1 || fade <= 0) this.idle = null;
      else this.applyIdle(g.kind, t - g.t0, p, quiet * fade * this.softGain, speed, out);
    }

    // ---- The player's own hand, on camera, over the lot ----
    // (Only what is drawn: the hand is still placed by the base pose, so it doesn't slide as a finger bends.)
    if (lk > 0) for (let c = 0; c < N; c++) out[c] += (o.live!.ch[c] - out[c]) * lk;
  }

  private pick(E: typeof env, speed: number, steer: boolean): IdleKind {
    const raining = (E.rain > 0.04 || E.snow > 0.04) && E.window < 0.2;
    const all: [IdleKind, number][] = [
      ['ripple', 3],
      ['drum', 2],
      ['clench', 2],
      ['spread', 2],
      ['gust', 1 + 2 * speed],
      ['flex', 1.6],
      ['wave', 1.2],
      ['catch', raining ? 7 : 0],
    ];
    const list = steer ? all.filter(([k]) => SOFT.includes(k)) : all;
    let total = 0;
    for (const [, w] of list) total += w;
    let r = this.rand() * total;
    for (const [k, w] of list) if ((r -= w) <= 0) return k;
    return 'ripple';
  }

  /** Add one idle gesture's offsets onto `out`. */
  private applyIdle(kind: IdleKind, s: number, p: number, gain: number, speed: number, out: Float32Array): void {
    const e = envelope(p, 0.22) * gain;
    if (e <= 0) return;
    // The index finger joins in only when the hand is free (it eases out while steering or riding a line).
    const fw = (k: number) => (k === 0 ? this.idxW : 1);
    switch (kind) {
      case 'ripple': {
        // A wave running across the fingers, little to index, the tips trailing.
        for (let k = 0; k < 4; k++) {
          const ph = s * 5.2 - (3 - k) * 0.85;
          const ek = e * fw(k);
          out[FLEX + k * 3] += ek * Math.sin(ph) * 0.22;
          out[FLEX + k * 3 + 1] += ek * Math.sin(ph - 0.5) * 0.32;
          out[FLEX + k * 3 + 2] += ek * Math.sin(ph - 1.0) * 0.28;
          out[FAN + k] += ek * Math.sin(ph - 0.3) * 0.03;
        }
        out[PITCH] += e * this.idxW * Math.sin(s * 5.2 - 2) * 0.03;
        break;
      }
      case 'drum': {
        // Fingers tapping in turn, little to index, on an imaginary sill.
        for (let k = 0; k < 4; k++) {
          const q = (s / 0.62 + (3 - k) * 0.16) % 1;
          const lift = Math.sin(Math.PI * Math.min(1, q / 0.42)) ** 2;
          const hit = q > 0.42 && q < 0.6 ? Math.sin(Math.PI * (q - 0.42) / 0.18) : 0;
          const ek = e * fw(k);
          out[FLEX + k * 3] += ek * (-0.42 * lift + 0.16 * hit);
          out[FLEX + k * 3 + 1] += ek * (-0.12 * lift + 0.12 * hit);
          out[FLEX + k * 3 + 2] += ek * 0.06 * hit;
        }
        break;
      }
      case 'clench': {
        // Slowly closing into a fist, holding, opening again: the little finger first.
        const F = POSE_T[poseIndex('fist')];
        for (let k = 0; k < 4; k++) {
          const lag = (3 - k) * 0.05;
          const a = smooth01((p - lag) / 0.3) * smooth01((1 - p) / 0.3) * gain;
          for (let i = 0; i < 3; i++) out[FLEX + k * 3 + i] += a * F[FLEX + k * 3 + i] * 0.95;
          out[FAN + k] += a * (F[FAN + k] - out[FAN + k] * 0.5);
        }
        const a = smooth01((p - 0.12) / 0.3) * smooth01((1 - p) / 0.3) * gain;
        out[TFAN] += a * F[TFAN];
        for (let i = 0; i < 3; i++) out[TH + i] += a * F[TH + i];
        out[KNUCKLE] += a;
        out[TUCK] += a;
        out[PITCH] += a * 0.05;
        break;
      }
      case 'spread': {
        // Fingers fanned wide and straight, then relaxing back.
        const O = POSE_T[poseIndex('open')];
        for (let k = 0; k < 4; k++) {
          out[FAN + k] += e * O[FAN + k] * 1.1;
          for (let i = 0; i < 3; i++) out[FLEX + k * 3 + i] += e * (O[FLEX + k * 3 + i] - 0.05);
        }
        out[TFAN] += e * O[TFAN];
        out[PITCH] += e * 0.04;
        break;
      }
      case 'gust': {
        // A gust catches the hand: lifted and pushed back, buffeted harder at speed.
        const g = e * (0.75 + 0.25 * Math.sin(s * 1.7));
        const buf = (Math.sin(s * 23) * 0.6 + Math.sin(s * 37 + 1) * 0.4) * (0.3 + speed) * e;
        out[PITCH] += g * 0.2 + buf * 0.035;
        out[OX] += g * 34 + buf * 3;
        out[OY] += -g * 26 + buf * 4;
        for (let k = 0; k < 4; k++) {
          out[FLEX + k * 3 + 1] += (-g * 0.12 + buf * 0.05 * (k + 1) * 0.5) * fw(k);
          out[FLEX + k * 3 + 2] += (-g * 0.1 + buf * 0.06) * fw(k);
          out[FAN + k] += g * [-0.06, -0.02, 0.03, 0.07][k];
        }
        break;
      }
      case 'flex': {
        // The wrist bends up, then down, slowly, the fingers trailing.
        const a = Math.sin(s * 2.1) * e;
        out[PITCH] += a * 0.28;
        for (let k = 0; k < 4; k++) out[FLEX + k * 3 + 1] += -Math.sin(s * 2.1 - 0.6) * e * 0.12;
        break;
      }
      case 'wave': {
        // A little wave from the wrist.
        out[YAW] += e * Math.sin(s * 5.6) * 0.26;
        out[PITCH] += e * 0.12;
        out[ROLL] += e * 0.2;
        for (let k = 0; k < 4; k++) out[FLEX + k * 3 + 2] += e * Math.sin(s * 5.6 - 1 - k * 0.3) * 0.12;
        break;
      }
      case 'catch': {
        // Turned over to catch the rain (or snow): palm up, cupped, the fingers twitching at the drops.
        const P = POSE_T[poseIndex('palmUp')];
        const a = envelope(p, 0.18) * gain;
        out[ROLL] += a * P[ROLL];
        out[PITCH] += a * -0.4;
        out[TFAN] += a * P[TFAN];
        for (let k = 0; k < 4; k++) {
          const tw = Math.max(0, Math.sin(s * 3.1 + k * 2.3)) ** 8 * 0.12;
          for (let i = 0; i < 3; i++) out[FLEX + k * 3 + i] += a * (P[FLEX + k * 3 + i] + tw);
        }
        break;
      }
    }
  }
}
