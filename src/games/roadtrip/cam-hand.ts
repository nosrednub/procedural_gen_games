// From the tracker's 21 points to the child's hand: which hand to follow, where it is in a comfortable
// box in the camera's view, how it is turned, and every finger's joints, in the game's own channels.
// Plain sums on numbers: no camera, no page (cam-track.ts feeds it, the tests too).
//
// The points come from the camera's own picture (x right, y down in the picture, z away from the
// camera). The player faces the camera, so their own right is the picture's left: turned into the
// player's frame (right, up, back toward them), which is what the child's hand is moved in, "mirrored"
// comes out by itself. A left hand is reflected into a right one, as the child's is.
import { N, PITCH, ROLL, YAW, TFAN, TH, FAN, FLEX, PINCH, KNUCKLE, TUCK } from './hand-motion';
import type { HandReading } from './cam-input';
import type { HandPose } from './hand-intent';
import { side } from './side';

export interface Pt3 {
  x: number;
  y: number;
  z: number;
}
/** What the tracker answers for one picture (MediaPipe's HandLandmarkerResult, the parts used). */
export interface TrackResult {
  landmarks: Pt3[][];
  worldLandmarks?: Pt3[][];
  handedness?: { categoryName: string; score: number }[][];
}

/** What there is to tune, in one place. (Angles in radians.) */
export const TUNE = {
  /** The comfortable box: half its width and height, in palm lengths (wrist to middle knuckle, about 9 cm). */
  boxW: 1.6,
  boxH: 1.35,
  /** Where in the picture (mirrored) a raised hand is taken to be to begin with. */
  home: [0.6, 0.55] as [number, number],
  /** How fast the box comes along when the hand goes past its edge (a second). */
  boxPull: 4,
  /** The forearm's turn: from this (palm to the camera, a little slack) to this (palm to yourself) is the child's 0..1. */
  roll: [0.3, 2.75] as [number, number],
  /** How much of the hand's tilt up and down, and side to side, the child's wrist takes. */
  pitch: 0.75,
  yaw: 0.9,
  /** A tilt past this from the hand's usual way of being held brings the usual along. */
  leash: 0.65,
  /** Finger joints: [what the tracker reads for a straight finger, for a closed fist] → the child's channel for [0, closed].
   * (Measured on renders of the game's own hand in known poses, shown to the real tracker.) */
  knuckle: { read: [0.12, 1.3], give: 1.55 },
  middle: { read: [0.22, 1.5], give: 1.65 },
  last: { read: [0.2, 1.05], give: 1.25 },
  /** Each finger's fan as read for a hand held flat, fingers together. */
  fan0: [-0.07, -0.05, 0.04, 0.11],
  /** The thumb's angle out from the index finger, held loosely by it. */
  thumb0: 0.35,
  /** Thumb tip to index tip, in palm lengths: together, and apart; and the same for a hand with all its fingers half
   * closed, where the thumb lies near the index finger anyway and only a touch is a pinch. (Measured as above.) */
  pinch: [0.34, 0.62] as [number, number],
  pinchHalf: [0.14, 0.3] as [number, number],
  /** The tracker's word for a right hand in the camera's own, unmirrored picture (checked on a render of one). */
  right: 'Right',
  /** A hand seen this close (picture widths) to where the followed one should be is that hand. */
  match: 0.3,
  /** How fast a trembling value is followed (1/s), and how fast its speed is (Steady). */
  calm: 7,
  speed: 20,
  /** Unseen this long (ms) the hand is gone, and another may be followed. */
  gone: 300,
};

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
type V = [number, number, number];
const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a: V) => Math.sqrt(dot(a, a));
const unit = (a: V): V => {
  const l = len(a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
/** `v` turned the shortest way that takes unit `a` to unit `b`. */
function arc(a: V, b: V, v: V): V {
  const w = cross(a, b);
  const c = dot(a, b);
  const k = dot(w, v) / Math.max(1e-3, 1 + c);
  const wv = cross(w, v);
  return [v[0] * c + wv[0] + w[0] * k, v[1] * c + wv[1] + w[1] * k, v[2] * c + wv[2] + w[2] * k];
}
/** Toward the camera, for the player. */
const AHEAD: V = [0, 0, -1];

/**
 * Steady when the value only trembles, at once when it really moves: how much of a change is taken goes by its
 * size, not by a speed worked out over several pictures (which is late to every start and stop).
 */
class Steady {
  x = 0;
  /** Its speed (a second). */
  v = 0;
  private t = -1;
  /** A change under `still` is mostly tremble; one over `moved` is all the hand's. */
  constructor(private still: number, private moved: number) {}
  reset(): void {
    this.t = -1;
    this.v = 0;
  }
  next(x: number, t: number): number {
    if (this.t < 0 || t - this.t > 1000) {
      this.x = x;
      this.v = 0;
      this.t = t;
      return x;
    }
    const dt = Math.max(1, t - this.t) / 1000;
    this.t = t;
    const by = x - this.x;
    const calm = 1 - Math.exp(-dt * TUNE.calm);
    const d = by * (calm + (1 - calm) * smooth(this.still, this.moved, Math.abs(by)));
    this.x += d;
    this.v += (d / dt - this.v) * (1 - Math.exp(-dt * TUNE.speed));
    return this.x;
  }
}

/** One hand's shape and turn, unfiltered. */
export interface Shape {
  ch: Float32Array;
  /** Where the fingers point (the player's right, up, back; a left hand reflected). */
  f: V;
  /** The forearm's turn (0 palm to the camera or down .. π palm to the player or up). */
  theta: number;
  /** How bent the middle joints read (their sum): below 0, it's the other hand. */
  bend: number;
  curl: number[];
  spread: number;
}

/** Reads one hand's joints. `left`: it is a left hand. `flat`: thumb to index in the picture, in palm lengths (lines up less than it seems in depth). */
export function readShape(world: Pt3[], left: boolean, flat: number): Shape {
  const s = left ? 1 : -1;
  const p = world.map((q): V => [q.x * s, -q.y, q.z]);
  const w0 = p[0];
  const mid: V = [0, 1, 2].map((i) => (p[5][i] + p[9][i] + p[13][i] + p[17][i]) / 4 - w0[i]) as V;
  // The hand's own frame, as the rig's: x along the fingers, y out of the back of the hand, z to the little finger.
  const x = unit(mid);
  const across = sub(p[17], p[5]);
  const z = unit(sub(across, x.map((v) => v * dot(across, x)) as V));
  const y = cross(z, x);
  const own = (v: V): V => [dot(v, x), dot(v, y), dot(v, z)];
  const palm = len(sub(p[9], w0)) || 1;
  const ch = new Float32Array(N);
  const curl: number[] = [];
  let bend = 0;
  const give = (o: { read: number[]; give: number }, a: number) => ((a - o.read[0]) / (o.read[1] - o.read[0])) * o.give;
  for (let k = 0; k < 4; k++) {
    const i = 5 + k * 4;
    const a = own(sub(p[i + 1], p[i]));
    const b = own(sub(p[i + 2], p[i + 1]));
    const c = own(sub(p[i + 3], p[i + 2]));
    const turn = (u: V, v: V) => Math.atan2(-cross(u, v)[2], dot(u, v));
    const m = Math.atan2(-a[1], a[0]);
    // (Bent far, a finger's fan can't be told: it eases to rest.)
    const fan = Math.atan2(a[2], Math.max(1e-6, Math.hypot(a[0], a[1]))) - TUNE.fan0[k];
    const mp = turn(a, b);
    // (The last joint is the tracker's shakiest, and follows the middle one anyway: half of each.)
    const dp = 0.5 * turn(b, c) + 0.3 * mp;
    bend += mp + dp;
    ch[FAN + k] = clamp(fan, -0.45, 0.45) * clamp(Math.cos(m), 0, 1);
    ch[FLEX + k * 3] = clamp(give(TUNE.knuckle, m < -2 ? m + 2 * Math.PI : m), -0.3, 1.55);
    ch[FLEX + k * 3 + 1] = clamp(give(TUNE.middle, mp), -0.12, 1.65);
    // (No finger bends its last joint with the middle one straight, whatever the tracker says.)
    ch[FLEX + k * 3 + 2] = clamp(give(TUNE.last, dp), -0.1, Math.min(1.25, 0.2 + 0.8 * Math.max(0, ch[FLEX + k * 3 + 1])));
    curl.push(clamp((Math.max(0, ch[FLEX + k * 3]) + Math.max(0, ch[FLEX + k * 3 + 1])) / 3.2, 0, 1));
  }
  // The thumb: how far out from the index finger, and its two bends.
  const t1 = own(sub(p[2], p[1]));
  const t2 = own(sub(p[3], p[2]));
  const t3 = own(sub(p[4], p[3]));
  const out = own(sub(p[4], p[1]));
  const off = Math.atan2(-out[2], Math.max(1e-6, out[0]));
  const bent = (u: V, v: V) => Math.acos(clamp(dot(unit(u), unit(v)), -1, 1));
  const fist = smooth(0.35, 0.7, (curl[1] + curl[2] + curl[3]) / 3);
  ch[TFAN] = clamp((TUNE.thumb0 - off) * 0.65, -0.4, 0.35);
  ch[TH] = 0;
  ch[TH + 1] = clamp(bent(t1, t2) - 0.3, -0.1, 0.9);
  ch[TH + 2] = clamp(bent(t2, t3) - 0.25, -0.15, 1);
  // Folded over the curled fingers, as in a fist (its tip near the middle finger's bone).
  const lap: V = [0, 1, 2].map((i) => (p[10][i] + p[11][i]) / 2) as V;
  ch[TUCK] = fist * (1 - smooth(0.55, 0.95, len(sub(p[4], lap)) / palm));
  // Thumb and index tips together. (Whichever of the picture and the 3D points says they're further
  // apart is believed. In a fist they're close too, but that's no pinch.)
  const gap = Math.max(flat, (len(sub(p[4], p[8])) / palm) * 0.9);
  const loose = smooth(0.18, 0.42, len(sub(p[4], p[12])) / palm - (curl[1] + curl[2]) / 2);
  const near = (i: 0 | 1) => TUNE.pinchHalf[i] + (TUNE.pinch[i] - TUNE.pinchHalf[i]) * loose;
  ch[PINCH] = (1 - smooth(near(0), near(1), gap)) * (1 - smooth(0.62, 0.8, curl[0]));
  // (The child's fingers are shorter than the tracker's idea of a hand: the index finger bends at least
  // as far as it must for the thumb to reach it, as in the game's own pinch.)
  [0.5, 0.7, 0.45].forEach((least, j) => (ch[FLEX + j] += Math.max(0, least - ch[FLEX + j]) * smooth(0.5, 1, ch[PINCH])));
  ch[KNUCKLE] = fist * smooth(0.35, 0.7, curl[0]);
  // The forearm's turn: the palm's side against where it faces with the forearm turned right in,
  // for a hand pointing this way (down for one pointing ahead or across, at the camera for one held up).
  const n: V = [-y[0], -y[1], -y[2]];
  const r0: V = [0, -(1 - x[1] * x[1]), -x[1]];
  const n0 = unit(sub(r0, x.map((v) => v * dot(r0, x)) as V));
  const theta = Math.atan2(dot(cross(n0, n), x), dot(n0, n));
  return { ch, f: x, theta, bend, curl, spread: ch[FAN + 3] - ch[FAN] };
}

interface Found {
  pts: Pt3[];
  world: Pt3[];
  px: number;
  py: number;
  size: number;
  label: number;
  score: number;
}

/** Follows one hand from picture to picture and reads it. */
export class HandReader {
  /** The followed hand: its palm's place in the picture (mirrored; widths), speed, palm length and when last seen. */
  private px = 0;
  private py = 0;
  private vx = 0;
  private vy = 0;
  private size = 0;
  private t = -1e9;
  private born = 0;
  /** The last picture's time, and the usual time between two. */
  private lastT = -1e9;
  private every = 33;
  /** Left (above 0) or right hand: votes, from the tracker's word and from which way the fingers bend. */
  private side = 0;
  private cx = NaN;
  private cy = NaN;
  private f0: V = [0, 1, 0];
  private fx = new Steady(0.002, 0.012);
  private fy = new Steady(0.002, 0.012);
  // (The wrist and forearm are read from the whole hand, so they shake less than a finger's joints.)
  private joints = Array.from({ length: N }, (_, i) => (i < TFAN ? new Steady(0.03, 0.12) : new Steady(0.13, 0.42)));
  private pose: HandPose | 'space' | null = null;
  private next: HandPose | 'space' | null = null;
  private nextT = 0;
  private swings: number[] = [];
  private swingAt = 0;
  private swingDir = 0;

  reset(): void {
    this.t = -1e9;
    this.cx = this.cy = NaN;
  }

  /** The tracker's answer for the picture taken at t (ms); `ar`: the picture's height over its width. */
  read(res: TrackResult, t: number, ar: number): HandReading | null {
    const found: Found[] = [];
    res.landmarks.forEach((pts, i) => {
      const world = res.worldLandmarks?.[i];
      if (!world || pts.length < 21) return;
      const at = [0, 5, 9, 13, 17];
      const px = 1 - at.reduce((s, j) => s + pts[j].x, 0) / 5;
      const py = (at.reduce((s, j) => s + pts[j].y, 0) / 5) * ar;
      const d = (a: number, b: number) => Math.hypot(pts[a].x - pts[b].x, (pts[a].y - pts[b].y) * ar);
      // (Pointing at the camera the palm is seen end on: its width then says how near it is.)
      const size = Math.max(0.02, d(0, 9), d(5, 17) * 1.15);
      if (found.some((f) => Math.hypot(f.px - px, f.py - py) < Math.max(f.size, size) * 0.5)) return; // the same hand twice
      const h = res.handedness?.[i]?.[0];
      found.push({ pts, world, px, py, size, label: h ? (h.categoryName === TUNE.right ? -1 : 1) : 0, score: h?.score ?? 0.6 });
    });
    const since = t - this.t;
    // (A slow computer looks at only a few pictures a second: then a gap is longer.)
    this.every += (clamp(t - this.lastT, 0, 1000) - this.every) * 0.2;
    this.lastT = t;
    const using = since < Math.max(TUNE.gone, this.every * 2.5);
    let hand: Found | undefined;
    if (using) {
      // The one in use, by where it was heading (never by the Left/Right label, which flips in a blur).
      const dt = Math.min(0.12, since / 1000);
      const far = (f: Found) => Math.hypot(this.px + this.vx * dt - f.px, this.py + this.vy * dt - f.py);
      hand = found.sort((a, b) => far(a) - far(b))[0];
      if (hand && far(hand) > TUNE.match) hand = undefined;
    } else hand = found.sort((a, b) => b.size - b.py * 0.15 - (a.size - a.py * 0.15))[0]; // the nearest, the one held up
    if (!hand) return null;
    if (!using) this.take(hand, t);
    return this.follow(hand, t, ar);
  }

  /** A hand comes into view: start on it. */
  private take(h: Found, t: number): void {
    this.born = t;
    this.side = h.label * 3;
    this.vx = this.vy = 0;
    this.size = h.size;
    this.fx.reset();
    this.fy.reset();
    for (const j of this.joints) j.reset();
    this.pose = this.next = null;
    this.swings = [];
    // The box is put about where the hand came up, so it starts well inside it.
    const w = this.halfW();
    const hh = this.halfH();
    if (Number.isNaN(this.cx)) (this.cx = side.x(TUNE.home[0], 1)), (this.cy = NaN);
    this.cx = h.px - clamp(h.px - this.cx, -w * 0.6, w * 0.6);
    this.cy = Number.isNaN(this.cy) ? h.py : h.py - clamp(h.py - this.cy, -hh * 0.6, hh * 0.6);
  }
  private halfW = () => clamp(this.size * TUNE.boxW, 0.1, 0.3);
  private halfH = () => clamp(this.size * TUNE.boxH, 0.08, 0.26);

  private follow(h: Found, t: number, ar: number): HandReading {
    const dt = clamp((t - this.t) / 1000, 0.004, 0.25);
    const fresh = this.born === t;
    this.t = t;
    // (The size: quickly nearer, slowly further, so turning the hand doesn't stretch the box.)
    this.size += (h.size - this.size) * Math.min(1, dt * (h.size > this.size ? 1.2 : 0.4));
    const px = this.fx.next(h.px, t);
    const py = this.fy.next(h.py, t);
    this.vx = this.fx.v;
    this.vy = this.fy.v;
    this.px = h.px;
    this.py = h.py;
    // ---- The box: comes along, gently, when the hand goes past its edge ----
    const w = this.halfW();
    const hh = this.halfH();
    const past = (d: number, half: number) => (Math.abs(d) > half ? d - Math.sign(d) * half : 0);
    const pull = Math.min(1, dt * TUNE.boxPull);
    this.cx += past(px - this.cx, w) * pull;
    this.cy += past(py - this.cy, hh) * pull;
    // ---- The hand ----
    const flat = Math.hypot(h.pts[4].x - h.pts[8].x, (h.pts[4].y - h.pts[8].y) * ar) / Math.max(h.size, 1e-6);
    this.side = clamp(this.side + h.label * h.score * dt * 6, -4, 4);
    let s = readShape(h.world, this.side > 0, flat);
    // (Fingers only bend toward the palm: bent the other way, it is the other hand, whatever the label says.)
    const wrong = smooth(0.6, 2, -s.bend);
    if (wrong > 0) {
      const was = this.side > 0;
      this.side = clamp(this.side + (was ? -1 : 1) * wrong * (fresh ? 9 : dt * 40), -4, 4);
      if (this.side > 0 !== was) s = readShape(h.world, this.side > 0, flat);
    }
    // ---- How it is held: turned, tilted, swung ----
    let th = s.theta;
    // (Past a half turn it is still turned out, not in: no forearm turns in much past the palm down.)
    if (th < -1.9) th += 2 * Math.PI;
    if (fresh) this.f0 = s.f;
    const f0 = this.f0;
    const up = arc(AHEAD, f0, [0, 1, 0]);
    const side = arc(AHEAD, f0, [1, 0, 0]);
    const along = dot(s.f, f0);
    const tilt = Math.atan2(dot(s.f, up), along);
    const swing = Math.atan2(dot(s.f, side), along);
    // The usual way it's held: learnt over the first second, then hardly moving, but never left far behind.
    const age = (t - this.born) / 1000;
    const off = Math.acos(clamp(along, -1, 1));
    const rate = age < 1 ? 5 * (1 - age) + 0.04 : 0.04;
    const k = Math.max(Math.min(1, dt * rate), off > TUNE.leash ? 1 - TUNE.leash / off : 0);
    this.f0 = unit([0, 1, 2].map((i) => f0[i] + (s.f[i] - f0[i]) * k) as V);
    const ch = s.ch;
    ch[ROLL] = clamp((th - TUNE.roll[0]) / (TUNE.roll[1] - TUNE.roll[0]), 0, 1);
    ch[PITCH] = clamp(tilt * TUNE.pitch, -0.55, 0.55);
    // (The side bend is the hand's own: with the forearm turned over, the player's right is its other side.)
    const c = Math.cos(clamp(th, 0, Math.PI));
    ch[YAW] = clamp((swing * c - tilt * Math.sin(clamp(th, 0, Math.PI))) * TUNE.yaw, -0.4, 0.4);
    const out = new Float32Array(N);
    for (let i = 0; i < N; i++) out[i] = this.joints[i].next(ch[i], t);
    this.wave(swing, s, t);
    this.gesture(out, s, t);
    // Half out of the picture, the tracker makes the rest up.
    let edge = 0;
    for (const i of [0, 5, 8, 12, 17, 20]) if (h.pts[i].x < 0.01 || h.pts[i].x > 0.99 || h.pts[i].y < 0.01 || h.pts[i].y > 0.99) edge++;
    return {
      t,
      u: 0.5 + (px - this.cx) / (2 * w),
      v: 0.5 + (py - this.cy) / (2 * hh),
      du: this.vx / (2 * w),
      dv: this.vy / (2 * hh),
      ch: out,
      pose: this.pose,
      confidence: clamp(h.score * (1 - edge / 8), 0, 1),
    };
  }

  /** The hand swung side to side, open: three turns in a second and a half make a wave. */
  private wave(swing: number, s: Shape, t: number): void {
    // (The swing is the hand's own, the same for a left hand; the way it goes across is turned over with the seat.)
    const d = swing + side.x(this.px, 1) / Math.max(0.05, this.size * 4);
    if (this.swingDir === 0 || s.curl[1] > 0.45) {
      this.swingAt = d;
      this.swingDir = 1;
    }
    const by = (d - this.swingAt) * this.swingDir;
    if (by > 0) this.swingAt = d;
    else if (by < -0.18) {
      this.swingDir = -this.swingDir;
      this.swingAt = d;
      this.swings.push(t);
    }
    while (this.swings.length && t - this.swings[0] > 1500) this.swings.shift();
  }

  /** The gesture made, if any: a little further to make one than to keep it, and held for a moment before it counts. */
  private gesture(ch: Float32Array, s: Shape, t: number): void {
    const is = (p: HandPose | 'space') => this.pose === p;
    const [i, m, r, l] = s.curl;
    const least = Math.min(m, r, l);
    let g: HandPose | 'space' | null = null;
    if (Math.min(i, least) > (is('fist') ? 0.42 : 0.55)) g = 'fist';
    else if (i < (is('point') ? 0.4 : 0.28) && least > (is('point') ? 0.35 : 0.48)) g = 'point';
    else if (ch[PINCH] > (is('space') ? 0.55 : 0.8)) g = 'space';
    else if (this.swings.length >= (is('wave') ? 1 : 3)) g = 'wave';
    else if (ch[ROLL] > (is('palmUp') ? 0.6 : 0.75)) g = 'palmUp';
    else if (Math.max(i, m, r, l) < 0.2 && s.spread > (is('open') ? 0.25 : 0.4)) g = 'open';
    if (g !== this.next) (this.next = g), (this.nextT = t);
    if (g !== this.pose && t - this.nextT >= 50) this.pose = g;
  }
}
