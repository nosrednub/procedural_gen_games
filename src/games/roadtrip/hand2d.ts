// The child's arm and hand, painted each frame as in the reference (ref/roadtrip/5.webp):
// the forearm rising from the bottom right, the hand reaching forward into the
// wind (left on screen), a little up, palm down so we see the back of it, the
// fingers relaxed and slightly apart with their tips curling down, the thumb
// hanging below, toward us.
//
// It is a jointed figure: forearm, palm, three segments for each finger and the
// thumb, all traced from the reference in its own coordinates (1344 × 756). Zero
// joint angles give the reference pose; hand-motion.ts turns the joints (the poses
// the game asks for, through springs; the idle gestures; the window), and
// hand-paint.ts paints it. The forearm can turn over (pronation): the hand's shape is
// mirrored across the forearm's axis through a side view, the thumb rising over the
// top, until the palm faces the sky and is painted as a palm.
//
// Where the hand is placed: one point of it (the anchor) lands on `tip`. Which point
// depends on the pose (blended as the pose blends, so nothing jumps):
//   flat, grip, open, point, wave: the index fingertip;
//   pinch: where the thumb and index tips meet;
//   fist: the index knuckle (the front of the fist);
//   palmUp: the middle of the fingers' reach on the forearm's axis (it doesn't move as the hand turns).
import type { Pt } from './paint';
import type { HandIntent } from './hand-intent';
import { HandMotion, type IdleKind, PITCH, ROLL, YAW, TFAN, TH, FAN, FLEX, PINCH, KNUCKLE, TUCK, OX, OY, POSES, poseIndex } from './hand-motion';
import { SKIN, MOON, skinAt, capsule, forearm, paintForearm, paintFinger, paintBack, paintPalm, castShadow, spans, smooth, mix, clamp, norm, type Part } from './hand-paint';
import { env } from './env';

// ---- The reference pose (5.webp coordinates) ----

/** The wrist's centre: the hand turns about it. */
const W0: Pt = [733, 540];
/** Fingers, front (index, lowest on screen) to back (little finger): knuckle, middle joint, last joint, tip; widths at each. */
const FINGERS: { j: Pt[]; w: number[] }[] = [
  { j: [[628, 455], [593, 436], [566, 425], [542, 421]], w: [24, 21.5, 19, 16] },
  { j: [[646, 445], [607, 424], [580, 415], [558, 413]], w: [22, 20, 18, 15.5] },
  { j: [[667, 440], [638, 426], [616, 419], [598, 419]], w: [20, 18, 16.5, 14] },
  { j: [[694, 447], [676, 439], [662, 435], [650, 436]], w: [17, 15, 13.5, 12] },
];
/** The thumb: its base in the palm, knuckle, joint, tip (it is nearest us, so broad). */
const THUMB = { j: [[654, 542], [612, 516], [577, 500], [542, 492]] as Pt[], w: [44, 38, 31, 22] };
/** How far each thumb joint stands out of the hand's plane (it rises over the top as the hand turns on its side). */
const THUMB_Z = [8, 16, 22, 26];
/** The back of the hand, from the little finger's knuckle round by the wrist to the web of the thumb and up the knuckles. */
const PALM: Pt[] = [
  [692, 438], [708, 452], [726, 474], [745, 500], [764, 524], [770, 550], [748, 570], [705, 571], [675, 566],
  [652, 557], [636, 541], [626, 523], [621, 507], [615, 493], [613, 479], [617, 465], [629, 450], [647, 440], [668, 434],
];
/** The lit plane across the back of the hand (the terminator runs from the index knuckle down to the wrist). */
const PALM_LIT: Pt[] = [[640, 438], [700, 436], [740, 490], [772, 530], [770, 560], [742, 552], [700, 515], [664, 478], [644, 458]];
/** The fingertip that touches the line. */
const TIP0: Pt = FINGERS[0].j[3];
/** The forearm: from the wrist toward the elbow, below and right, off the picture. */
const ARM0: Pt = [0.793, 0.609];
const ARM_LEN = 680;
/** The forearm's axis through the wrist, toward the fingers (the hand turns over about it), and across it. */
const AX: Pt = [-ARM0[0], -ARM0[1]];
const PX: Pt = [ARM0[1], -ARM0[0]];
/** On the axis, as far out as the index tip: the palm-up anchor. */
const AXIS_TIP: Pt = (() => {
  const a = (TIP0[0] - W0[0]) * AX[0] + (TIP0[1] - W0[1]) * AX[1];
  return [W0[0] + AX[0] * a, W0[1] + AX[1] * a];
})();

/** Where the fingertip rests in the game: the reference pose moved to sit in this car's window. */
export const REST_TIP: Pt = [660, 392];
/** The hand's pitch at rest (radians, fingers up): what `draw` takes as `pitch`. */
export const REST_LIFT = 0;
/** Kept for callers: the pitch is passed through as is. */
export const handAngle = (lift: number) => lift;

/** The elbow in the game: down the reference forearm from where the wrist rests. */
const REST_WRIST: Pt = [W0[0] + REST_TIP[0] - TIP0[0], W0[1] + REST_TIP[1] - TIP0[1]];
const ELBOW: Pt = [REST_WRIST[0] + ARM0[0] * ARM_LEN, REST_WRIST[1] + ARM0[1] * ARM_LEN];
const ELBOW_REF: Pt = [W0[0] + ARM0[0] * ARM_LEN, W0[1] + ARM0[1] * ARM_LEN];
const ARM_ANGLE0 = Math.atan2(ARM0[1], ARM0[0]);
/** How far the arm slides back in when the window goes up (reference units, along the forearm). */
const WITHDRAW = 640;

export interface HandOpts {
  /** Seconds (the simulation's clock). */
  t: number;
  /** Car speed as a share of cruising speed (0 stopped, 1 cruising). */
  speed: number;
  /** The hand's vertical speed (normalised screen heights a second, up positive). */
  vy: number;
  /** How closely the hand rides a line (0 none .. 1 on it). */
  onLine: number;
  /** Wanted pitch (radians, fingers up), from the slope of the line. */
  pitch: number;
  /** 0 day .. 1 night. */
  night: number;
  /** Direction toward the light on screen (defaults to above, a little from the window side). */
  light?: Pt;
  /** Draw the reference pose exactly (no motion): for checking against the picture. */
  still?: boolean;
  /** The player is moving the hand: only gestures that leave the index fingertip alone. */
  steer?: boolean;
  /** What the game wants the hand to do (absent: the flat hand riding the wind, as always). */
  intent?: HandIntent;
}

// ---- Testing aids: window.__hand ----
const dbg: { intent?: HandIntent | null } = {};
let current: Hand2D | null = null;
if (typeof window !== 'undefined') {
  (window as unknown as { __hand: unknown }).__hand = {
    /** Force an intent (null forces none); `release()` hands control back to the game. */
    force(i: HandIntent | null) {
      dbg.intent = i;
    },
    release() {
      delete dbg.intent;
    },
    /** Override the weather the hand sees, e.g. `{ window: 1 }` or `{ rain: 0.3 }`; null to stop. */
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
      return { ms: h.ms, tipAt: h.tipAt, idle: m.idleKind, withdraw: m.withdraw, roll: m.draw[ROLL], aim: h.aimRot, w: Object.fromEntries(POSES.map((p, i) => [p, +m.w[i].toFixed(2)])) };
    },
  };
}

export class Hand2D {
  private cv = document.createElement('canvas');
  private ctx: CanvasRenderingContext2D;
  /** Where on the overlay the last hand was drawn (pixels). */
  box = { x: 0, y: 0, w: 0, h: 0 };
  /** Where the anchor (see the top of the file) really landed last frame (reference units). */
  tipAt: Pt = [0, 0];
  /** Milliseconds the last draw took. */
  ms = 0;
  /** The joints over time. */
  readonly motion = new HandMotion();
  /** The wrist's turn toward an aimed-at point (radians). */
  aimRot = 0;
  private aimV = 0;
  private lastT = -1;
  private layers = { palm: false, thumb: false, front: [false, false, false, false] };

  /** Start an idle gesture now (for testing). */
  poke(kind: 'spread' | 'wave' | IdleKind): void {
    this.motion.start(kind);
  }
  /** 0 the hand out in the wind .. 1 drawn back inside (the window is up). */
  get withdrawn(): number {
    return clamp(this.motion.withdraw, 0, 1);
  }

  constructor() {
    this.ctx = this.cv.getContext('2d', { willReadFrequently: true })!;
    current = this;
  }

  draw(out: CanvasRenderingContext2D, kx: number, ky: number, tip: Pt, opts: HandOpts): void {
    const t0 = performance.now();
    const W = out.canvas.width;
    const H = out.canvas.height;
    if (this.cv.width !== W || this.cv.height !== H) {
      this.cv.width = W;
      this.cv.height = H;
    }
    const intent = 'intent' in dbg ? (dbg.intent ?? undefined) : opts.intent;
    const M = this.motion;
    M.update({ ...opts, intent });
    const B = M.base;
    const D = M.draw;
    const dt = this.lastT < 0 ? 1 / 60 : clamp(opts.t - this.lastT, 0, 0.1);
    this.lastT = opts.t;
    const L = norm(opts.light ?? [0.38, -0.92]);

    // ---- Place the hand: its anchor on `tip` ----
    // The elbow (off the picture) follows the hand partway, as a real arm would: the forearm's angle changes only a little.
    const elbowAt = (w: Pt): Pt => (opts.still ? ELBOW_REF : [ELBOW[0] + (w[0] - REST_WRIST[0]) * 0.55, ELBOW[1] + (w[1] - REST_WRIST[1]) * 0.6]);
    let wrist: Pt = [W0[0] + tip[0] - TIP0[0], W0[1] + tip[1] - TIP0[1]];
    let parts!: Built;
    let rot = 0;
    for (let it = 0; it < 3; it++) {
      const elbow = elbowAt(wrist);
      const armA = Math.atan2(elbow[1] - wrist[1], elbow[0] - wrist[0]);
      rot = clamp(B[PITCH] + clamp((armA - ARM_ANGLE0) * 0.4, -0.3, 0.3) + this.aimRot, -1, 1);
      parts = build(wrist, rot, B);
      const e = anchor(parts, M.w);
      wrist = [wrist[0] + tip[0] - e[0], wrist[1] + tip[1] - e[1]];
    }
    // Turn toward what the game points at (a cow, a wire): the error from this frame's figure, through a spring.
    this.aim(intent, wrist, parts, M.w, dt, opts.onLine, opts.still);

    // ---- The drawn figure: idles and swings on top, gusts and the window moving it ----
    const wd = clamp(M.withdraw, 0, 1);
    const ease = wd * wd * (3 - 2 * wd);
    const u0 = norm([elbowAt(wrist)[0] - wrist[0], elbowAt(wrist)[1] - wrist[1]]);
    const slide: Pt = [u0[0] * WITHDRAW * ease, u0[1] * WITHDRAW * ease + 40 * ease];
    const gust: Pt = [D[OX], D[OY]];
    const wristD: Pt = [wrist[0] + slide[0] + gust[0], wrist[1] + slide[1] + gust[1]];
    parts = build(wristD, rot + (D[PITCH] - B[PITCH]) + D[YAW], D);
    this.tipAt = anchor(parts, M.w);
    const e0 = elbowAt(wrist);
    const elbow: Pt = [e0[0] + slide[0] + gust[0] * 0.3, e0[1] + slide[1] + gust[1] * 0.3];
    const u = norm([elbow[0] - wristD[0], elbow[1] - wristD[1]]);
    const roll = clamp(D[ROLL], 0, 1);
    const arm = forearm(wristD, u, roll);

    // ---- Paint (scratch canvas, overlay pixels) ----
    const c = this.ctx;
    const b = this.box;
    c.setTransform(1, 0, 0, 1, 0, 0);
    if (b.w) c.clearRect(b.x, b.y, b.w, b.h);
    const rects = wd > 0.985 ? [] : spans(parts.all, arm, kx, ky, W, H);
    let bx = W;
    let by = H;
    let bx1 = 0;
    for (const r of rects) (bx = Math.min(bx, r[0])), (by = Math.min(by, r[1])), (bx1 = Math.max(bx1, r[0] + r[2]));
    this.box = { x: bx, y: by, w: Math.max(0, bx1 - bx), h: Math.max(0, H - by) };
    if (!rects.length) {
      this.box = { x: 0, y: 0, w: 0, h: 0 };
      this.ms = performance.now() - t0;
      return;
    }
    c.setTransform(kx, 0, 0, ky, 0, 0);
    c.lineJoin = 'round';
    c.lineCap = 'round';
    const lw = 2.3;
    const night = clamp(opts.night, 0, 1);
    const rim = mix(SKIN.rim, MOON.rim, clamp((night - 0.3) / 0.5, 0, 1));
    // Turned past its side, we see the palm: its skin, its painter, the fingers stacked the other way.
    // (Each switch of side or layer has a little hysteresis, so a pose held halfway never flickers.)
    const L8 = this.layers;
    L8.palm = L8.palm ? roll > 0.46 : roll > 0.54;
    const palmSide = L8.palm;
    const S = skinAt((roll - 0.42) / 0.16);
    // The hand's own thickness shows only near edge-on.
    const thick = 30 * Math.sin(Math.PI * roll) ** 4;

    // 1. The outline of the palm (thick when seen edge-on) and the forearm, then the forearm painted.
    c.strokeStyle = S.line;
    c.lineWidth = lw * 2 + thick;
    c.stroke(parts.palm);
    c.lineWidth = lw * 2;
    c.stroke(arm.path);
    paintForearm(c, arm, L, rim, roll);

    // 2. The fingers, far to near, each outlined over the one behind and casting a soft shadow on it.
    const sh: Pt = [-L[0] * 3.5, -L[1] * 3.5];
    const finger = (f: Part, k: number, shadow: boolean) => {
      if (shadow) castShadow(c, f.path, sh, S);
      c.strokeStyle = S.line;
      c.lineWidth = lw * 2;
      c.stroke(f.path);
      paintFinger(c, f, L, rim, k, S, palmSide);
    };
    // Curled tight (a fist, the fingers folded under a pointing index), the fingers and the folded
    // thumb come round in front of the hand's lower edge.
    for (let k = 0; k < 4; k++) L8.front[k] = L8.front[k] ? parts.fingers[k].bend > 2.25 : parts.fingers[k].bend > 2.5;
    L8.thumb = L8.thumb ? D[TUCK] > 0.45 : D[TUCK] > 0.62;
    const front = L8.front.map((f) => f && !palmSide);
    const thumbFront = !palmSide && (front[0] || L8.thumb);
    if (palmSide) {
      finger(parts.thumb, -1, false);
      for (let k = 0; k < 4; k++) finger(parts.fingers[k], k, k > 0);
    } else {
      for (let k = 3; k >= 0; k--) if (!front[k]) finger(parts.fingers[k], k, k < 3);
      if (!thumbFront) finger(parts.thumb, -1, true);
    }

    // 3. The palm or the back of the hand over the fingers' roots: one shape with the forearm, no line between.
    if (thick > 1) {
      c.strokeStyle = S.mid;
      c.lineWidth = thick;
      c.stroke(parts.palm);
    }
    if (palmSide) paintPalm(c, parts, rim, S, clamp(D[FLEX + 4] * 2, 0, 1));
    else paintBack(c, parts, L, rim, S, clamp(D[KNUCKLE], 0, 1));
    for (let k = 3; k >= 0; k--) if (front[k]) finger(parts.fingers[k], k, true);
    if (thumbFront) finger(parts.thumb, -1, true);

    // ---- Pixel finish: hard edges ----
    c.setTransform(1, 0, 0, 1, 0, 0);
    for (const [x, y, w, h] of rects) {
      const img = c.getImageData(x, y, w, h);
      const d = img.data;
      for (let i = 3; i < d.length; i += 4) d[i] = d[i] < 128 ? 0 : 255;
      c.putImageData(img, x, y);
    }
    const bb = this.box;
    if (bb.w > 0 && bb.h > 0) out.drawImage(this.cv, bb.x, bb.y, bb.w, bb.h, bb.x, bb.y, bb.w, bb.h);
    this.ms = performance.now() - t0;
  }

  /** Spring the wrist's turn toward `intent.aim` (or back to none). */
  private aim(intent: HandIntent | undefined, wrist: Pt, b: Built, w: Float32Array, dt: number, onLine: number, still?: boolean): void {
    let goal = 0;
    const at = intent?.aim;
    if (at && !still) {
      const str = clamp(intent!.strength ?? 1, 0, 1);
      const anc = anchor(b, w);
      // What points: the index finger when pointing, else the hand as a whole (wrist to anchor).
      const wp = clamp(w[poseIndex('point')], 0, 1);
      const f = b.fingers[0].c;
      const handDir = norm([anc[0] - wrist[0], anc[1] - wrist[1]]);
      const idxDir = norm([f[3][0] - f[0][0], f[3][1] - f[0][1]]);
      const dir = norm([handDir[0] + (idxDir[0] - handDir[0]) * wp, handDir[1] + (idxDir[1] - handDir[1]) * wp]);
      const from: Pt = [wrist[0] + (f[0][0] - wrist[0]) * wp, wrist[1] + (f[0][1] - wrist[1]) * wp];
      let d = Math.atan2(at[1] - from[1], at[0] - from[0]) - Math.atan2(dir[1], dir[0]);
      d = Math.atan2(Math.sin(d), Math.cos(d));
      // An aim right on the hand means nothing to turn to.
      const fade = clamp((Math.hypot(at[0] - anc[0], at[1] - anc[1]) - 30) / 120, 0, 1);
      // A flat hand riding a line follows the line, not the aim.
      const ride = 1 - clamp(onLine, 0, 1) * clamp(w[0], 0, 1);
      goal = clamp(this.aimRot + clamp(d, -0.5, 0.5), -0.5, 0.5) * fade * str * ride;
    }
    const steps = Math.max(1, Math.ceil(dt * 120));
    const h = dt / steps;
    for (let i = 0; i < steps; i++) {
      this.aimV += (30 * (goal - this.aimRot) - 2 * 0.7 * Math.sqrt(30) * this.aimV) * h;
      this.aimRot += this.aimV * h;
    }
  }
}

/** One finger's joints in reference space: knuckle first; each joint bends the rest of it (tips down = positive). */
function chain(src: { j: Pt[] }, fan: number, flex: ArrayLike<number>, off = 0): Pt[] {
  const pts: Pt[] = [src.j[0]];
  let ang = fan;
  for (let i = 1; i < src.j.length; i++) {
    ang -= flex[off + i - 1];
    const dx = src.j[i][0] - src.j[i - 1][0];
    const dy = src.j[i][1] - src.j[i - 1][1];
    // Bending away from us shortens a segment (seen end-on).
    const fs = 1 - 0.36 * (1 - Math.cos(Math.min(2.6, Math.max(0, -ang + fan))));
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);
    const p = pts[i - 1];
    pts.push([p[0] + (dx * ca - dy * sa) * fs, p[1] + (dx * sa + dy * ca) * fs]);
  }
  return pts;
}

/** The thumb's joint angles bent (cyclic coordinate descent) so its tip reaches `target`. */
function reach(fan: number, flex: number[], target: Pt): number[] {
  const f = flex.slice();
  for (let it = 0; it < 4; it++) {
    for (let i = 2; i >= 0; i--) {
      const p = chain(THUMB, fan, f);
      const pv = p[i];
      const e = p[3];
      let d = Math.atan2(target[1] - pv[1], target[0] - pv[0]) - Math.atan2(e[1] - pv[1], e[0] - pv[0]);
      d = Math.atan2(Math.sin(d), Math.cos(d));
      f[i] = clamp(f[i] - clamp(d, -0.6, 0.6), -1.2, 1.9);
    }
  }
  return f;
}

/** The figure for a wrist position, a hand rotation and the joints. */
function build(wrist: Pt, rot: number, P: Float32Array) {
  const cr = Math.cos(rot);
  const sr = Math.sin(rot);
  const roll = clamp(P[ROLL], -0.2, 1.1);
  const cR = Math.cos(Math.PI * roll);
  const sR = Math.sin(Math.PI * roll);
  // Reference point (with its height out of the hand's plane, z) → screen: turned over about the
  // forearm's axis, then about the wrist by `rot` (positive turns the fingers up), then moved to the wrist.
  const place = (p: readonly number[], z = 0): Pt => {
    const x = p[0] - W0[0];
    const y = p[1] - W0[1];
    const al = x * AX[0] + y * AX[1];
    const pe = (x * PX[0] + y * PX[1]) * cR + z * sR;
    const rx = AX[0] * al + PX[0] * pe;
    const ry = AX[1] * al + PX[1] * pe;
    return [wrist[0] + rx * cr - ry * sr, wrist[1] + rx * sr + ry * cr];
  };
  const all: Pt[] = [];
  const part = (ref: Pt[], w: number[], z?: number[]): Part => {
    const c = ref.map((p, i) => place(p, z ? z[i] : 0));
    all.push(...c);
    let bend = 0;
    return { path: capsule(c, w), c, w, bend };
  };
  const fingers: Part[] = [];
  const refs = FINGERS.map((f, k) => chain(f, P[FAN + k], P, FLEX + k * 3));
  for (let k = 0; k < 4; k++) {
    const f = part(refs[k], FINGERS[k].w);
    f.bend = P[FLEX + k * 3] + P[FLEX + k * 3 + 1] + P[FLEX + k * 3 + 2];
    fingers.push(f);
  }
  // The thumb: reaching for the index tip's pad when pinching, folded across the curled fingers in a fist.
  let th = [P[TH], P[TH + 1], P[TH + 2]];
  const pinch = clamp(P[PINCH], 0, 1);
  const tuck = clamp(P[TUCK], 0, 1);
  const pull = Math.max(pinch, tuck);
  if (pull > 0.01) {
    const idx = refs[0];
    const d = norm([idx[3][0] - idx[2][0], idx[3][1] - idx[2][1]]);
    const pad: Pt = [idx[3][0] - d[1] * 9 + d[0] * 2, idx[3][1] + Math.abs(d[0]) * 9];
    // Folded: the tip lies across the front of the curled index and middle fingers, low on the fist.
    const fold: Pt = [(refs[0][1][0] + refs[1][2][0]) / 2 - 2, (refs[0][1][1] + refs[1][2][1]) / 2 + 14];
    const k = pinch / (pinch + tuck);
    const r = reach(P[TFAN], th, [fold[0] + (pad[0] - fold[0]) * k, fold[1] + (pad[1] - fold[1]) * k]);
    th = th.map((v, i) => v + (r[i] - v) * pull);
  }
  // Folded across the fist the thumb turns its narrow side to us.
  const thumb = part(chain(THUMB, P[TFAN], th), tuck > 0 ? THUMB.w.map((v, i) => v * (1 - tuck * [0.3, 0.22, 0.12, 0][i])) : THUMB.w, THUMB_Z);
  thumb.bend = th[0] + th[1] + th[2];
  const palmPts = PALM.map((p) => place(p));
  all.push(...palmPts);
  return {
    rot,
    all,
    fingers,
    thumb,
    // Seen edge-on the outline folds back on itself: round it less, so its curves don't overshoot into spikes.
    palm: smooth(palmPts, (1 / 6) * clamp(Math.abs(cR) * 2.5, 0, 1)),
    lit: smooth(PALM_LIT.map((p) => place(p))),
    place,
    axisTip: place(AXIS_TIP),
  };
}
type Built = ReturnType<typeof build>;

/** The point that lands on the target: each pose's own, blended by how much of each pose there is. */
function anchor(b: Built, w: Float32Array): Pt {
  const idx = b.fingers[0].c[3];
  const th = b.thumb.c[3];
  let x = 0;
  let y = 0;
  let sum = 0;
  for (let i = 0; i < POSES.length; i++) {
    const wi = Math.max(0, w[i]);
    if (wi < 1e-4) continue;
    const p = POSES[i];
    const a: Pt = p === 'pinch' ? [(idx[0] + th[0]) / 2, (idx[1] + th[1]) / 2] : p === 'fist' ? b.fingers[0].c[0] : p === 'palmUp' ? b.axisTip : idx;
    x += a[0] * wi;
    y += a[1] * wi;
    sum += wi;
  }
  return sum > 0 ? [x / sum, y / sum] : idx;
}
