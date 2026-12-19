// The child's arm and hand, painted each frame as in the reference (ref/roadtrip/5.webp):
// the forearm rising from the bottom right, the hand reaching forward into the
// wind (left on screen), a little up, palm down so we see the back of it, the
// fingers relaxed and slightly apart with their tips curling down, the thumb
// hanging below, toward us.
//
// It is a jointed figure: forearm, palm, three segments for each finger and the
// thumb, all traced from the reference in its own coordinates (1344 × 756). Zero
// joint angles give the reference pose; animation turns the joints a little.
// Painted in flat, hard-edged tones (cel-shaded like the reference): a dark
// contour, a shadow tone, a lit plane, a rim of light and a few accents, drawn back
// to front so each finger outlines itself over the one behind.
import type { Pt } from './paint';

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
  /** The player is moving the hand: no idle gestures. */
  steer?: boolean;
}

// Day skin, re-keyed from the reference's tones (refs 1–4 for the daylight hue).
const SKIN = {
  line: '#5e2a1f',
  deep: '#a95a42',
  shade: '#c9775a',
  mid: '#df946e',
  lit: '#f3b285',
  high: '#fbcda0',
  rim: '#ffe3bf',
  crease: '#b5664c',
  nail: '#f4c4ab',
  nailHi: '#fde6d6',
  web: '#8e4a38',
};
const MOON = { rim: '#cfe0ff', high: '#e9c2a8' };

type Part = { path: Path2D; c: Pt[]; w: number[] };

export class Hand2D {
  private cv = document.createElement('canvas');
  private ctx: CanvasRenderingContext2D;
  /** Where on the overlay the last hand was drawn (pixels). */
  box = { x: 0, y: 0, w: 0, h: 0 };
  /** The bands of overlay pixels painted last frame. */
  private rects: [number, number, number, number][] = [];
  /** Where the contact fingertip really landed last frame (reference units), for checks. */
  tipAt: Pt = [0, 0];
  /** Milliseconds the last draw took. */
  ms = 0;

  // Animation state.
  private last = -1;
  private pitch = 0;
  private pv = 0;
  private tight = 0;
  private curl = 0;
  private spread = 0.1;
  private calm = 0;
  private gesture: { kind: 'spread' | 'wave'; t0: number; len: number } | null = null;
  private nextGesture = 9;

  /** Start an idle gesture now (for testing). */
  poke(kind: 'spread' | 'wave'): void {
    this.gesture = { kind, t0: this.last, len: 2.6 };
  }

  constructor() {
    this.ctx = this.cv.getContext('2d', { willReadFrequently: true })!;
  }

  draw(out: CanvasRenderingContext2D, kx: number, ky: number, tip: Pt, opts: HandOpts): void {
    const t0 = performance.now();
    const W = out.canvas.width;
    const H = out.canvas.height;
    if (this.cv.width !== W || this.cv.height !== H) {
      this.cv.width = W;
      this.cv.height = H;
    }
    const pose = this.animate(opts);
    const L = norm(opts.light ?? [0.38, -0.92]);

    // ---- Pose: joint angles → points (reference units) ----
    // The wrist, placed so the fingertip lands on `tip`; the hand turns with the forearm a little.
    // The elbow (off the picture) follows the hand partway, as a real arm would: the forearm's angle changes only a little.
    const elbowAt = (w: Pt): Pt => (opts.still ? ELBOW_REF : [ELBOW[0] + (w[0] - REST_WRIST[0]) * 0.55, ELBOW[1] + (w[1] - REST_WRIST[1]) * 0.6]);
    let wrist: Pt = [W0[0] + tip[0] - TIP0[0], W0[1] + tip[1] - TIP0[1]];
    let parts!: ReturnType<typeof build>;
    for (let it = 0; it < 3; it++) {
      const elbow = elbowAt(wrist);
      const armA = Math.atan2(elbow[1] - wrist[1], elbow[0] - wrist[0]);
      const rot = pose.pitch + clamp((armA - ARM_ANGLE0) * 0.4, -0.3, 0.3);
      parts = build(wrist, rot, pose);
      // Move the whole figure so the fingertip is exactly where it should be.
      const e = parts.tip;
      wrist = [wrist[0] + tip[0] - e[0], wrist[1] + tip[1] - e[1]];
    }
    // An idle wave swings from the wrist (the fingertips leave their spot; it only happens off a line).
    parts = build(wrist, parts.rot + pose.wave, pose);
    this.tipAt = parts.tip;
    // The forearm: from the wrist toward the elbow.
    const elbow = elbowAt(wrist);
    const u = norm([elbow[0] - wrist[0], elbow[1] - wrist[1]]);
    const arm = forearm(wrist, u);

    // ---- Paint (scratch canvas, overlay pixels) ----
    const c = this.ctx;
    const b = this.box;
    c.setTransform(1, 0, 0, 1, 0, 0);
    if (b.w) c.clearRect(b.x, b.y, b.w, b.h);
    // Only the rows the figure covers, and in each band of rows only its span: the arm is a
    // diagonal band, so this skips most of the box (the pixel finish reads these back).
    const rects = (this.rects = spans(parts.all, arm, kx, ky, W, H));
    let bx = W;
    let by = H;
    let bx1 = 0;
    for (const r of rects) (bx = Math.min(bx, r[0])), (by = Math.min(by, r[1])), (bx1 = Math.max(bx1, r[0] + r[2]));
    this.box = { x: bx, y: by, w: Math.max(0, bx1 - bx), h: H - by };
    c.setTransform(kx, 0, 0, ky, 0, 0);
    c.lineJoin = 'round';
    c.lineCap = 'round';
    const lw = 2.3;
    const night = clamp(opts.night, 0, 1);
    const rim = mix(SKIN.rim, MOON.rim, clamp((night - 0.3) / 0.5, 0, 1));

    // 1. The outline of the palm and forearm, then the forearm painted.
    c.strokeStyle = SKIN.line;
    c.lineWidth = lw * 2;
    c.stroke(parts.palm);
    c.stroke(arm.path);
    paintForearm(c, arm, L, rim);

    // 2. The fingers, back to front, each outlined over the one behind and casting a soft shadow on it.
    const sh: Pt = [-L[0] * 3.5, -L[1] * 3.5];
    for (let k = parts.fingers.length - 1; k >= 0; k--) {
      const f = parts.fingers[k];
      if (k < parts.fingers.length - 1) castShadow(c, f.path, sh);
      c.strokeStyle = SKIN.line;
      c.lineWidth = lw * 2;
      c.stroke(f.path);
      paintFinger(c, f, L, rim, k);
    }
    c.strokeStyle = SKIN.line;
    c.lineWidth = lw * 2;
    c.stroke(parts.thumb.path);
    paintFinger(c, parts.thumb, L, rim, -1);

    // 3. The back of the hand over the fingers' roots: one shape with the forearm, no line between.
    paintPalm(c, parts, L, rim);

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

  /** Joint angles for this moment: the wrist following the line, the fingers in the wind, the odd idle gesture. */
  private animate(o: HandOpts): Pose {
    if (o.still) return { pitch: 0, wave: 0, flex: [0, 0, 0, 0].map(() => [0, 0, 0]), fan: [0, 0, 0, 0], thumb: [0, 0, 0] };
    const dt = this.last < 0 ? 1 / 60 : clamp(o.t - this.last, 0, 0.1);
    this.last = o.t;
    const t = o.t;
    const speed = clamp(o.speed, 0, 1.4);
    // Riding a line: fingers together and straighter; resting: looser, a little curled.
    this.tight += (clamp(o.onLine, 0, 1) - this.tight) * Math.min(1, dt * 2.5);
    const tight = this.tight;
    // Resting is the reference pose itself; riding a line straightens the fingers and draws them together.
    this.curl += (0.02 - tight * 0.1 - this.curl) * Math.min(1, dt * 2);
    this.spread += (0.1 - tight * 0.5 - this.spread) * Math.min(1, dt * 2);
    // The wrist: springs toward the wanted pitch, banking into the rise and fall (lead from the vertical speed).
    const want = o.pitch + clamp(o.vy * 0.22, -0.2, 0.2);
    this.pv += ((want - this.pitch) * 60 - this.pv * 11) * dt;
    this.pitch += this.pv * dt;
    // Idle gestures now and then when not on a line.
    this.calm = tight < 0.3 && !o.steer ? this.calm + dt : 0;
    if (o.steer) this.gesture = null;
    if (!this.gesture && this.calm > this.nextGesture) {
      this.gesture = { kind: Math.sin(t * 12.9898) > 0 ? 'spread' : 'wave', t0: t, len: 2.6 };
      this.calm = 0;
      this.nextGesture = 7 + ((t * 7.31) % 9);
    }
    let gSpread = 0;
    let gWave = 0;
    if (this.gesture) {
      const g = this.gesture;
      const p = (t - g.t0) / g.len;
      if (p >= 1 || tight > 0.6) this.gesture = null;
      else {
        const env = Math.sin(Math.PI * p) ** 2;
        if (g.kind === 'spread') gSpread = env * 2.2;
        else gWave = env * Math.sin((t - g.t0) * 5.2) * 0.24;
      }
    }
    // The fingers ripple in the airflow: more at speed, less when held together on a line.
    const amp = (0.012 + 0.05 * speed) * (1 - tight * 0.55);
    const flex: number[][] = [];
    const fan: number[] = [];
    for (let k = 0; k < 4; k++) {
      const ph = k * 1.7;
      const flut = Math.sin(t * (13 + k * 2.3) + ph) * 0.6 + Math.sin(t * (7.1 + k * 1.3) + ph * 2.1) * 0.4;
      const ripple = Math.sin(t * 2.2 - k * 0.6) * 0.5 + 0.5; // a slow wave running across the fingers
      const c = this.curl * (0.7 + k * 0.12) + (ripple - 0.5) * 0.08 * (1 - tight) - gSpread * 0.12;
      flex.push([c * 0.35 + flut * amp * 0.6, c * 0.75 + flut * amp, c * 0.55 + flut * amp * 1.2]);
      fan.push((this.spread + gSpread) * [-0.09, -0.02, 0.05, 0.11][k] + flut * amp * 0.3);
    }
    const thumbFlut = Math.sin(t * 9.3 + 0.7) * amp * 0.6;
    return {
      pitch: this.pitch,
      wave: gWave,
      flex,
      fan,
      thumb: [-0.06 * (1 - tight) - gSpread * 0.12 + thumbFlut, 0.08 * (1 - tight) + thumbFlut, 0.05 + thumbFlut],
    };
  }
}

type Pose = { pitch: number; wave: number; flex: number[][]; fan: number[]; thumb: number[] };

/** The figure for a wrist position and hand rotation. */
function build(wrist: Pt, rot: number, pose: Pose) {
  const cr = Math.cos(rot);
  const sr = Math.sin(rot);
  // Reference point → screen: about the wrist, by `rot` (positive turns the fingers up).
  const place = (p: readonly number[]): Pt => {
    const x = p[0] - W0[0];
    const y = p[1] - W0[1];
    return [wrist[0] + x * cr - y * sr, wrist[1] + x * sr + y * cr];
  };
  const all: Pt[] = [];
  const chain = (src: { j: Pt[]; w: number[] }, fan: number, flex: number[]): Part => {
    // Forward kinematics in reference space: each joint bends the rest of the finger down (tips down = negative turn).
    const pts: Pt[] = [src.j[0]];
    let ang = fan;
    for (let i = 1; i < src.j.length; i++) {
      ang -= flex[i - 1];
      const dx = src.j[i][0] - src.j[i - 1][0];
      const dy = src.j[i][1] - src.j[i - 1][1];
      // Bending away from us shortens a segment a little (seen end-on).
      const fs = 1 - 0.3 * (1 - Math.cos(Math.max(0, -ang + fan)));
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      const p = pts[i - 1];
      pts.push([p[0] + (dx * ca - dy * sa) * fs, p[1] + (dx * sa + dy * ca) * fs]);
    }
    const c = pts.map(place);
    const path = capsule(c, src.w);
    all.push(...c);
    return { path, c, w: src.w };
  };
  const fingers = FINGERS.map((f, k) => chain(f, pose.fan[k], pose.flex[k]));
  const thumb = chain(THUMB, 0, pose.thumb);
  const palmPts = PALM.map(place);
  all.push(...palmPts);
  const tip = fingers[0].c[3];
  return {
    rot,
    tip,
    all,
    fingers,
    thumb,
    palm: smooth(palmPts),
    palmPts,
    lit: smooth(PALM_LIT.map(place)),
    place,
  };
}
type Built = ReturnType<typeof build>;

/** A finger's outline: both sides of its joints, a rounded tip; the root reaches back under the palm. */
function capsule(c: Pt[], w: number[]): Path2D {
  const n = c.length;
  const left: Pt[] = [];
  const right: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const a = c[Math.max(0, i - 1)];
    const b = c[Math.min(n - 1, i + 1)];
    const d = norm([b[0] - a[0], b[1] - a[1]]);
    // A little fuller at the knuckles.
    const hw = w[i] / 2;
    left.push([c[i][0] - d[1] * hw, c[i][1] + d[0] * hw]);
    right.push([c[i][0] + d[1] * hw, c[i][1] - d[0] * hw]);
  }
  const d = norm([c[n - 1][0] - c[n - 2][0], c[n - 1][1] - c[n - 2][1]]);
  const r = w[n - 1] / 2;
  const tip = c[n - 1];
  const cap: Pt[] = [
    [tip[0] + d[0] * r * 0.55 - d[1] * r * 0.85, tip[1] + d[1] * r * 0.55 + d[0] * r * 0.85],
    [tip[0] + d[0] * r * 0.95, tip[1] + d[1] * r * 0.95],
    [tip[0] + d[0] * r * 0.55 + d[1] * r * 0.85, tip[1] + d[1] * r * 0.55 - d[0] * r * 0.85],
  ];
  const d0 = norm([c[1][0] - c[0][0], c[1][1] - c[0][1]]);
  const back: Pt = [c[0][0] - d0[0] * w[0] * 0.6, c[0][1] - d0[1] * w[0] * 0.6];
  return smooth([back, ...left.slice(0, n - 1), cap[0], cap[1], cap[2], ...right.slice(0, n - 1).reverse()]);
}

/** The forearm: tapering toward the wrist (it is close to us), the knob of the wrist bone on its upper edge. */
function forearm(wrist: Pt, u: Pt) {
  // `n` points to the upper (lit) edge.
  const n: Pt = [u[1], -u[0]];
  const at = (s: number, off: number): Pt => [wrist[0] + u[0] * s + n[0] * off, wrist[1] + u[1] * s + n[1] * off];
  const upper: Pt[] = [];
  const lower: Pt[] = [];
  for (const s of [-14, 0, 14, 26, 40, 60, 100, 160, 240, 340, 460, 620, 800, 1000]) {
    const knob = 4 * Math.exp(-(((s - 28) / 14) ** 2));
    const sw = clamp(s, 0, 300); // it widens toward us, then stays an arm's width
    upper.push(at(s, 31 + 0.085 * sw + knob));
    lower.push(at(s, -(39 + 0.15 * sw - 2.5 * Math.exp(-(((s - 40) / 20) ** 2)))));
  }
  const path = smooth([...upper, ...lower.reverse()]);
  return { path, upper, lower: lower.reverse(), n, u, wrist, hull: [upper[0], lower[0], upper[upper.length - 1], lower[lower.length - 1]] };
}

function paintForearm(c: CanvasRenderingContext2D, arm: ReturnType<typeof forearm>, L: Pt, rim: string): void {
  const { upper, lower } = arm;
  const litUp = arm.n[0] * L[0] + arm.n[1] * L[1] >= 0;
  const band = (a: number, b: number, wob = 0) => {
    const pts: Pt[] = [];
    for (let i = 0; i < upper.length; i++) pts.push(lerp(upper[i], lower[i], a + wob * Math.sin(i * 1.3)));
    for (let i = lower.length - 1; i >= 0; i--) pts.push(lerp(upper[i], lower[i], b));
    return smooth(pts);
  };
  c.save();
  c.clip(arm.path);
  // Three tones as in the reference: the lit top, the turning middle, the underside in shadow.
  c.fillStyle = SKIN.shade;
  c.fill(arm.path);
  c.fillStyle = SKIN.lit;
  c.fill(litUp ? band(-0.2, 0.44, 0.02) : band(0.56, 1.2, 0.02));
  c.fillStyle = SKIN.deep;
  c.fill(litUp ? band(0.74, 1.2, 0.012) : band(-0.2, 0.26, 0.012));
  // A little light bounced back into the very edge of the shadow.
  c.strokeStyle = SKIN.shade;
  c.lineWidth = 3;
  c.beginPath();
  lower.forEach((p, i) => (i ? c.lineTo(...offset(p, arm.n, 3)) : c.moveTo(...offset(p, arm.n, 3))));
  c.stroke();
  // Rim light along the lit edge, and a soft highlight down the top of the arm.
  c.strokeStyle = rim;
  c.lineWidth = 2.4;
  c.beginPath();
  upper.forEach((p, i) => (i ? c.lineTo(...offset(p, arm.n, -3)) : c.moveTo(...offset(p, arm.n, -3))));
  c.stroke();
  c.fillStyle = SKIN.high;
  c.globalAlpha = 0.55;
  c.fill(litUp ? band(0.1, 0.17, 0.008) : band(0.83, 0.9, 0.008));
  c.globalAlpha = 1;
  c.restore();
}

function paintFinger(c: CanvasRenderingContext2D, f: Part, L: Pt, rim: string, k: number): void {
  const pts = f.c;
  const n = pts.length;
  const dirs = pts.map((_, i) => norm(sub(pts[Math.min(n - 1, i + 1)], pts[Math.max(0, i - 1)])));
  // Normal toward the top of the finger (screen-up side).
  const up = dirs.map((d) => (d[0] > 0 ? ([d[1], -d[0]] as Pt) : ([-d[1], d[0]] as Pt)));
  const facing = up[1][0] * L[0] + up[1][1] * L[1];
  const s = facing >= 0 ? 1 : -1;
  c.save();
  c.clip(f.path);
  c.fillStyle = k < 0 ? SKIN.shade : SKIN.mid;
  c.fill(f.path);
  // The lit side (cel band), then the shadow under the finger.
  const strip = (frac: number, width: number, colour: string, alpha = 1) => {
    c.strokeStyle = colour;
    c.globalAlpha = alpha;
    for (let i = 0; i < n - 1; i++) {
      const w = (f.w[i] + f.w[i + 1]) / 2;
      c.lineWidth = w * width;
      c.beginPath();
      c.moveTo(...offset(pts[i], up[i], s * f.w[i] * frac));
      c.lineTo(...offset(pts[i + 1], up[i + 1], s * f.w[i + 1] * frac));
      c.stroke();
    }
    c.globalAlpha = 1;
  };
  strip(0.28, 0.5, k < 0 ? SKIN.mid : SKIN.lit);
  strip(-0.48, 0.34, k < 0 ? SKIN.deep : SKIN.shade);
  strip(0.4, 0.09, k < 0 ? SKIN.lit : SKIN.high, 0.75);
  // Rim light just inside the top edge.
  strip(0.5, 0.07, rim, 0.9);
  // Knuckle creases across the back of the middle and last joints.
  c.strokeStyle = SKIN.crease;
  c.lineWidth = 1.1;
  for (const i of [1, 2]) {
    const p = pts[i];
    const hw = f.w[i] * 0.22;
    c.beginPath();
    c.moveTo(...offset(offset(p, dirs[i], -1.5), up[i], s * hw));
    c.quadraticCurveTo(...offset(p, up[i], s * hw * 0.2), ...offset(offset(p, dirs[i], -1.5), up[i], -s * hw * 0.6));
    c.stroke();
  }
  // The nail, seen from above, near the tip on the top side.
  const tip = pts[n - 1];
  const d = dirs[n - 1];
  const nw = f.w[n - 1] * (k < 0 ? 0.62 : 0.5);
  const nl = f.w[n - 1] * (k < 0 ? 0.75 : 0.6);
  const ctr = offset(offset(tip, d, -nl * 0.15), up[n - 1], s * f.w[n - 1] * (k < 0 ? 0.02 : 0.12));
  c.save();
  c.translate(...ctr);
  c.rotate(Math.atan2(d[1], d[0]));
  c.fillStyle = SKIN.nail;
  roundRect(c, -nl / 2, -nw / 2, nl, nw, nw * 0.45);
  c.fill();
  c.strokeStyle = SKIN.crease;
  c.lineWidth = 0.9;
  c.stroke();
  c.fillStyle = SKIN.nailHi;
  roundRect(c, -nl * 0.1, -nw * 0.38 * s, nl * 0.45, nw * 0.22, nw * 0.1);
  c.fill();
  c.restore();
  c.restore();
}

function paintPalm(c: CanvasRenderingContext2D, b: Built, L: Pt, rim: string): void {
  const place = b.place;
  c.save();
  c.clip(b.palm);
  c.fillStyle = SKIN.mid;
  c.fill(b.palm);
  // The thumb side turns away from the light.
  c.fillStyle = SKIN.shade;
  c.fill(smooth([[600, 470], [640, 486], [690, 540], [720, 580], [600, 600]].map(place)));
  // The lit plane, a brighter crown on it, and the soft step between them.
  c.fillStyle = SKIN.lit;
  c.fill(b.lit);
  c.fillStyle = SKIN.high;
  c.fill(smooth([[676, 446], [702, 446], [736, 494], [756, 526], [736, 520], [704, 486], [680, 458]].map(place)));
  // Tendons fanning from the wrist to the knuckles: faint light ridges.
  c.strokeStyle = SKIN.high;
  c.lineWidth = 3;
  c.globalAlpha = 0.35;
  for (const [x, y] of [[652, 447], [672, 442], [694, 446]] as Pt[]) {
    const a = place([x + 9, y + 6]);
    const m = place([x + 22, y + 20]);
    const e = place([x + 34 - (x - 670) * 0.3, y + 42]);
    c.beginPath();
    c.moveTo(...a);
    c.quadraticCurveTo(...m, ...e);
    c.stroke();
  }
  c.globalAlpha = 1;
  // Knuckles: a little highlight on each, a crease beside it.
  for (const [x, y, r] of [[630, 453, 6], [649, 443, 6], [670, 438, 5.5], [694, 443, 5]] as [number, number, number][]) {
    const p = place([x + 4, y + 1]);
    c.fillStyle = SKIN.high;
    c.globalAlpha = 0.55;
    c.beginPath();
    c.ellipse(p[0] + L[0] * 1.5, p[1] + L[1] * 1.5, r * 0.75, r * 0.45, b.rot + 0.5, 0, Math.PI * 2);
    c.fill();
    c.globalAlpha = 1;
  }
  // The web of the thumb in shadow, and its crease.
  c.fillStyle = SKIN.shade;
  c.fill(smooth([[606, 470], [626, 470], [632, 500], [646, 528], [622, 520]].map(place)));
  c.strokeStyle = SKIN.crease;
  c.lineWidth = 1.4;
  c.beginPath();
  c.moveTo(...place([630, 506]));
  c.quadraticCurveTo(...place([646, 524]), ...place([662, 548]));
  c.stroke();
  // Rim light along the little-finger edge of the hand.
  c.strokeStyle = rim;
  c.lineWidth = 2.4;
  c.beginPath();
  c.moveTo(...place([694, 443]));
  for (const p of [[710, 456], [728, 478], [748, 504], [768, 530]] as Pt[]) c.lineTo(...place(p));
  c.stroke();
  c.restore();
}

/** Bands of rows (overlay pixels) and the span the figure covers in each: the hand's box, and the forearm's two edges. */
function spans(hand: Pt[], arm: ReturnType<typeof forearm>, kx: number, ky: number, W: number, H: number): [number, number, number, number][] {
  const M = 14; // margin for outlines and shadows (reference units)
  let hx0 = 1e9;
  let hy0 = 1e9;
  let hx1 = -1e9;
  let hy1 = -1e9;
  for (const p of hand) (hx0 = Math.min(hx0, p[0])), (hy0 = Math.min(hy0, p[1])), (hx1 = Math.max(hx1, p[0])), (hy1 = Math.max(hy1, p[1]));
  hx0 -= 30;
  hy0 -= 30;
  hx1 += 30;
  hy1 += 30;
  const segs: [Pt, Pt][] = [];
  for (const e of [arm.upper, arm.lower]) for (let i = 1; i < e.length; i++) segs.push([e[i - 1], e[i]]);
  const top = Math.min(hy0, ...arm.upper.map((p) => p[1]), ...arm.lower.map((p) => p[1]));
  const out: [number, number, number, number][] = [];
  const band = Math.max(8, Math.round(32 * ky));
  for (let y = clamp(Math.floor(top * ky), 0, H); y < H; y += band) {
    const ya = y / ky - M;
    const yb = (y + band) / ky + M;
    let lo = 1e9;
    let hi = -1e9;
    if (yb >= hy0 && ya <= hy1) (lo = hx0), (hi = hx1);
    for (const [a, b] of segs) {
      const y0 = Math.min(a[1], b[1]);
      const y1 = Math.max(a[1], b[1]);
      if (y1 < ya || y0 > yb) continue;
      const xAt = (yy: number) => (b[1] === a[1] ? a[0] : a[0] + ((b[0] - a[0]) * (yy - a[1])) / (b[1] - a[1]));
      const xa = xAt(clamp(ya, y0, y1));
      const xb = xAt(clamp(yb, y0, y1));
      (lo = Math.min(lo, xa, xb)), (hi = Math.max(hi, xa, xb));
    }
    if (hi < lo) continue;
    const x0 = clamp(Math.floor((lo - M) * kx), 0, W);
    const x1 = clamp(Math.ceil((hi + M) * kx), 0, W);
    const h = Math.min(band, H - y);
    if (x1 > x0 && h > 0) out.push([x0, y, x1 - x0, h]);
  }
  return out;
}

/** A finger's shadow on what's already painted behind it. */
function castShadow(c: CanvasRenderingContext2D, p: Path2D, off: Pt): void {
  c.save();
  c.globalCompositeOperation = 'source-atop';
  c.translate(off[0], off[1]);
  c.fillStyle = SKIN.web;
  c.globalAlpha = 0.45;
  c.fill(p);
  c.restore();
}

// ---- Small geometry ----
function smooth(pts: Pt[]): Path2D {
  const p = new Path2D();
  const n = pts.length;
  const get = (i: number) => pts[(i + n) % n];
  p.moveTo(...pts[0]);
  for (let i = 0; i < n; i++) {
    const p0 = get(i - 1);
    const p1 = get(i);
    const p2 = get(i + 1);
    const p3 = get(i + 2);
    const k = 1 / 6;
    p.bezierCurveTo(p1[0] + (p2[0] - p0[0]) * k, p1[1] + (p2[1] - p0[1]) * k, p2[0] - (p3[0] - p1[0]) * k, p2[1] - (p3[1] - p1[1]) * k, p2[0], p2[1]);
  }
  p.closePath();
  return p;
}
function roundRect(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}
/** Blend two #rrggbb colours. */
function mix(a: string, b: string, t: number): string {
  const pa = parseInt(a.slice(1), 16);
  const pb = parseInt(b.slice(1), 16);
  let out = '#';
  for (const sh of [16, 8, 0]) {
    const v = Math.round(((pa >> sh) & 255) * (1 - t) + ((pb >> sh) & 255) * t);
    out += v.toString(16).padStart(2, '0');
  }
  return out;
}
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const sub = (a: Pt, b: Pt): Pt => [a[0] - b[0], a[1] - b[1]];
const lerp = (a: Pt, b: Pt, t: number): Pt => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const offset = (p: Pt, d: Pt, k: number): Pt => [p[0] + d[0] * k, p[1] + d[1] * k];
function norm(v: Pt): Pt {
  const l = Math.hypot(v[0], v[1]) || 1;
  return [v[0] / l, v[1] / l];
}
