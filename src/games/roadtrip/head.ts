// The child's head: where the view is from. The child is a whole body in the seat, not an arm on a
// fixed camera: the head rides the torso when it leans to reach (hand3d.ts `body`), turns a little
// toward where the hand is going, breathes, settles in the seat now and then, and shows the mood:
// excited (something happened out there, a streak going) it bobs and leans in to the glass; bored
// (nothing for a long while) it slumps back and looks about; sleepy at night it droops and keeps still.
//
// Only the view moves (car.view); car.camera stays the rest eye the painted cabin was drawn for, and
// everything measured on the picture (the hand's target, the reach, the doodles on the glass, the
// lines the hand rides) stays in its frame. compose.ts keeps the painting on the car's surfaces
// for the moved eye (view-warp.ts): a turn of the head is exact everywhere, a lean is exact on the
// side window, door and pillars and a near match on the front seat and dash.
//
// With the window down the arm out in the air rides lines far away: a head that moves sideways
// would slide the hand along them (about 1 px per mm). So the window-down head mostly turns and
// breathes; it moves by more with the window up, where the hand is on the glass, and with the window
// down only when the child leans far forward for the window's front corner (hand3d.ts reachEye, at
// most maxReach, eased by the head's spring); the arm then aims from where the head has gone, so the
// hand stays on its line as seen.
import * as THREE from 'three';
import { REST_TIP } from './hand3d';
import { paintedAt, restRay } from './view-warp';
import { PAD } from './paint';

const DEG = Math.PI / 180;
/** How far inside the wide painting's top and side edges the picture must stay (reference px: negative is inside). */
const GUARD_TOP = -6;
const GUARD_SIDE = -6;
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/**
 * The knobs (window.__head.tune):
 * - follow: how much of the torso's lean the eye takes (car x, y, z), the window up: forward, up and
 *   toward the glass; followBack: back, down and away from it (less: the eye moving away from the
 *   door would show past the painting's edges, and the shoulder only goes further out of view);
 * - downFollow: ...of the shoulder's own reach-lean with the window down (small: see above);
 * - maxUp / maxDown: the most the eye moves from rest (m), window up and down (beyond them the
 *   painted front seat and dash would drift off the car's lines: view-warp.ts);
 * - gazeUp / gazeDown: how far the head turns toward the hand (fraction of the hand's angle off its rest spot);
 * - breathe: the chest's rise (m) and the head's nod with it (radians);
 * - settle: how far a shift in the seat moves the head (m) and turns it (radians);
 * - excite / bored / sleepy: how strong each mood shows (0..1 scale);
 * - w: the head's spring rate (per second).
 */
export const HEAD = {
  follow: new THREE.Vector3(0.92, 0.9, 0.9),
  followBack: new THREE.Vector3(0.15, 0.4, 0.1),
  downFollow: 0.05,
  maxUp: 0.24,
  maxDown: 0.006,
  /** With the window down, the most the head goes with the body leaning far forward for the front corner (m; hand3d.ts reachEye). */
  maxReach: 0.05,
  gazeUp: 0.12,
  gazeDown: 0.07,
  breathe: 0.0025,
  nod: 0.15 * DEG,
  settle: 0.012,
  settleTurn: 1.5 * DEG,
  excite: 1,
  bored: 1,
  sleepy: 1,
  w: 6,
  on: true,
  /** The glance down at the lap (head.ts look): how far (degrees down, and left, + toward the legs). */
  lookDown: 42,
  lookDeep: 72,
  lookLeft: 5,
  /** ...and how often (seconds between, calm / bored / excited / sleepy; 0 never): rarely, a surprise, not a habit (L asks for one). */
  lookEvery: [420, 150, 180, 240] as [number, number, number, number],
};

/**
 * The body as the head feels it, for the legs and the torso (body3d.ts): the moods as felt, the
 * excited bounce's and the bored swing's phases (radians: the legs kick on them, the head jolts with
 * each kick), and 0..1 how far the head is bent to look down at them.
 */
export const BODY_NOW = { excite: 0, bored: 0, sleepy: 0, bounceP: 0, swingP: 0, look: 0, t: 0, offset: new THREE.Vector3(), lookBack: new THREE.Vector3() };

export interface HeadInput {
  t: number;
  /** The torso's lean (car space, m; hand3d.ts `body`) and the shoulder's whole offset (`lean`). */
  body: THREE.Vector3;
  /** With the window down, where the head goes for a long lean forward (car space, m; hand3d.ts reachEye). */
  reach?: THREE.Vector3;
  lean: THREE.Vector3;
  /** 0..1 the window up and the arm drawing on it (hand3d.ts glassG). */
  glass: number;
  /** Where the hand is going (reference coordinates). */
  tip: readonly number[];
  /** Something happened out there just now (a moment, points). */
  event: boolean;
  /** The player is steering the hand (busy: not bored). */
  busy: boolean;
  /** A streak going (Play's multiplier above 1). */
  streak: boolean;
  /** 0..1 night. */
  night: number;
  /** The view is outside the car (nothing to do). */
  outside: boolean;
}

/** How far (m) the eye goes with the torso's lean v (more forward than back), the window up by g. */
const follows = (v: number, a: number, b: number, g: number) => v * (v > 0 ? a : b) * g;
/** How long (seconds, least and most) the head holds each fidget and each look about, calm or bored. */
const EVERY_BORED: [number, number] = [4, 10];
const EVERY_CALM: [number, number] = [9, 24];
const GAZE_YAW_BORED: [number, number] = [2.5, 6];
const GAZE_YAW_CALM: [number, number] = [5, 14];
const GAZE_PITCH_BORED: [number, number] = [3, 7];
const GAZE_PITCH_CALM: [number, number] = [6, 16];
/** A slow random walk: a new target every few seconds, eased to. */
class Drift {
  v = 0;
  private to = 0;
  private next = 0;
  constructor(private seed: number) {}
  update(t: number, dt: number, amp: number, every: [number, number], rate: number): number {
    if (t >= this.next) {
      this.seed = (this.seed * 16807) % 2147483647;
      const r = this.seed / 2147483647;
      this.seed = (this.seed * 16807) % 2147483647;
      const r2 = this.seed / 2147483647;
      this.to = (r * 2 - 1) * amp;
      this.next = t + every[0] + r2 * (every[1] - every[0]);
    }
    this.v += (this.to - this.v) * Math.min(1, dt * rate);
    return this.v;
  }
}

export class Head {
  /** The eye's offset from rest (car space, m) and its turn (radians: yaw left +, pitch up +, roll). */
  readonly offset = new THREE.Vector3();
  yaw = 0;
  pitch = 0;
  roll = 0;
  /** 0..1 the moods as felt now (eased). */
  excite = 0;
  bored = 0;
  sleepy = 0;
  private lastT = -1;
  private vel = new THREE.Vector3();
  private want = new THREE.Vector3();
  private reachC = new THREE.Vector3();
  private turnV = [0, 0, 0];
  private quiet = 0;
  private bounceP = 0;
  private swingP = 0;
  /** The glance down at the lap: when the next one comes, until when this one is held, 0..1 eased. */
  private lookNext = 120; // (none in the first couple of minutes)
  private lookUntil = -1;
  private lookK = 0;
  private lookV = 0;
  private lookSeed = 1;
  /** This glance's depth (degrees): most are a look at the legs; now and then the chin goes right down to the chest (the belt across it). */
  private lookDepth = HEAD.lookDown;
  /** A glance asked for by hand (testing): not cut short by the player steering. */
  private lookForced = -1;
  private dx: Drift;
  private dy: Drift;
  private dz: Drift;
  private dyaw: Drift;
  private dpitch: Drift;
  private gyaw: Drift;
  private gpitch: Drift;
  private q = new THREE.Quaternion();
  private e = new THREE.Euler(0, 0, 0, 'YXZ');

  constructor(seed: number) {
    const s = (k: number) => (Math.abs(seed * 7919 + k * 104729) % 2147483646) + 1;
    this.dx = new Drift(s(1));
    this.dy = new Drift(s(2));
    this.dz = new Drift(s(3));
    this.dyaw = new Drift(s(4));
    this.dpitch = new Drift(s(5));
    this.gyaw = new Drift(s(6));
    this.gpitch = new Drift(s(7));
    if (typeof window !== 'undefined')
      (window as unknown as { __head: unknown }).__head = {
        head: this,
        tune(o: Partial<Record<keyof typeof HEAD, number | boolean | [number, number, number]>>) {
          for (const [k, v] of Object.entries(o)) {
            const cur = (HEAD as Record<string, unknown>)[k];
            if (cur instanceof THREE.Vector3 && Array.isArray(v)) cur.set(v[0], v[1], v[2]);
            else (HEAD as Record<string, unknown>)[k] = v;
          }
          return HEAD;
        },
        /** Force a mood for testing: excite/bored/sleepy 0..1, or null to hand back. */
        mood(m: { excite?: number; bored?: number; sleepy?: number } | null) {
          forced = m;
        },
        /** Look down at the lap now, for `secs` seconds (a glance, as the moods bring them). */
        look: (secs = 2.5, deg?: number) => this.glance(secs, deg),
        /** Hold the head at an offset (car space, m) and turn (degrees), for testing; null to let go. */
        hold(p: { offset?: [number, number, number]; yaw?: number; pitch?: number; roll?: number } | null) {
          holdPose = p;
        },
        state: () => ({
          offset: this.offset.toArray().map((v) => +v.toFixed(4)),
          yaw: +(this.yaw / DEG).toFixed(2),
          pitch: +(this.pitch / DEG).toFixed(2),
          roll: +(this.roll / DEG).toFixed(2),
          excite: +this.excite.toFixed(2),
          bored: +this.bored.toFixed(2),
          sleepy: +this.sleepy.toFixed(2),
          guard: +(this.guard / DEG).toFixed(2),
          look: +this.lookK.toFixed(2),
          allowed: +this.allowed.toFixed(3),
        }),
      };
  }

  /** A glance down at the lap now, for `secs` seconds (the L key; testing): at the legs, or now and then right down to the chest. */
  glance(secs = 2.5, deg?: number): void {
    this.lookUntil = this.lookForced = this.lastT + secs;
    this.lookDepth = deg ?? (Math.random() < 0.3 ? HEAD.lookDeep : HEAD.lookDown);
  }
  update(o: HeadInput): void {
    const dt = this.lastT < 0 ? 1 / 60 : clamp(o.t - this.lastT, 0, 0.1);
    this.lastT = o.t;
    if (holdPose) {
      this.offset.set(...(holdPose.offset ?? [0, 0, 0]));
      this.yaw = (holdPose.yaw ?? 0) * DEG;
      this.pitch = (holdPose.pitch ?? 0) * DEG;
      this.roll = (holdPose.roll ?? 0) * DEG;
      return;
    }
    if (!HEAD.on || o.outside) {
      this.lookK = this.lookV = 0;
      BODY_NOW.look = 0;
      this.offset.set(0, 0, 0);
      this.vel.set(0, 0, 0);
      this.yaw = this.pitch = this.roll = 0;
      this.turnV = [0, 0, 0];
      return;
    }
    const t = o.t;
    const g = clamp(o.glass, 0, 1);
    // ---- Mood ----
    this.quiet = o.event || o.busy ? 0 : this.quiet + dt;
    const ex = forced?.excite ?? Math.max(o.event ? 1 : 0, o.streak ? 0.6 : 0);
    // (Excitement comes at once and fades over some seconds.)
    this.excite = ex > this.excite ? this.excite + (ex - this.excite) * Math.min(1, dt * 6) : this.excite + (ex - this.excite) * Math.min(1, dt * 0.25);
    const sl = forced?.sleepy ?? smooth(0.6, 0.95, o.night);
    this.sleepy += (sl - this.sleepy) * Math.min(1, dt * 0.3);
    const bo = forced?.bored ?? smooth(45, 90, this.quiet) * (1 - this.sleepy) * (o.streak ? 0 : 1);
    this.bored += (bo - this.bored) * Math.min(1, dt * 0.3);
    const ek = this.excite * HEAD.excite;
    const bk = this.bored * HEAD.bored * (1 - ek);
    const sk = this.sleepy * HEAD.sleepy * (1 - ek);

    // ---- Where the eye wants to be (car space) ----
    const w = this.want.set(0, 0, 0);
    // The torso's lean, the window up: the head goes with it. (With the window down only a long lean
    // forward moves it, below: reach.)
    w.x += follows(o.body.x, HEAD.follow.x, HEAD.followBack.x, g);
    w.y += follows(o.body.y, HEAD.follow.y, HEAD.followBack.y, g);
    w.z += follows(o.body.z, HEAD.follow.z, HEAD.followBack.z, g);
    // The shoulder's own reach-lean, the window down: a little of it.
    const own = (1 - g) * HEAD.downFollow;
    w.x += (o.lean.x - o.body.x) * own;
    w.z += (o.lean.z - o.body.z) * own;
    // Breathing: the chest rises, the head with it (slower when sleepy).
    const br = t * (2 * Math.PI) * (0.24 - 0.07 * sk);
    w.y += Math.sin(br) * HEAD.breathe * (1 + 0.6 * sk);
    // Shifting in the seat now and then (more often when bored, hardly when sleepy).
    const fid = 1 + 1.5 * bk - 0.7 * sk;
    const every = bk > 0.5 ? EVERY_BORED : EVERY_CALM;
    w.x += this.dx.update(t, dt, HEAD.settle * fid, every, 1.2);
    w.y += this.dy.update(t, dt, HEAD.settle * 0.4 * fid, every, 1.2);
    w.z += this.dz.update(t, dt, HEAD.settle * 0.6 * fid, every, 1.2);
    // Bored: slumped back and down a little in the seat. Sleepy: lower still, head against the side.
    // (Bored, the child sinks back into the seat: the head goes back and only a little down, so the legs
    // stay out of the picture; they are a surprise, seen only on a rare look down, L, not a constant sight.
    // Lower than about 12 mm and the lower cabin starts to show, cabin-lower.ts.)
    w.x -= 0.07 * bk + 0.02 * sk;
    w.y -= 0.006 * bk + 0.006 * sk;
    w.z += 0.012 * sk - 0.01 * bk;
    // Excited: up off the seat and in toward the glass, bouncing.
    this.bounceP += dt * (2 * Math.PI) * 2.6;
    const bounce = Math.max(0, Math.sin(this.bounceP)) ** 2;
    w.x += 0.012 * ek;
    w.z += 0.015 * ek;
    w.y += 0.006 * ek + bounce * 0.007 * ek;
    // The most the eye moves: far with the window up, a little with it down.
    const max = HEAD.maxDown + (HEAD.maxUp - HEAD.maxDown) * g;
    if (w.length() > max) w.setLength(max);
    // The window down, leaning far forward for the front corner: the head goes with the body that far
    // (the spring below eases it there and back: no sway).
    if (o.reach && g < 1) {
      const r = this.reachC.copy(o.reach);
      if (r.length() > HEAD.maxReach) r.setLength(HEAD.maxReach);
      w.addScaledVector(r, 1 - g);
    }
    // Looking down at the lap (below): the child sits back and the head comes back over the hips, the
    // chin down; for a look right down at the chest, further back into the seat. (Past the limit above:
    // looking down, the hand out of the window is out of the picture, so its lines can't slide.)
    {
      const deep = clamp((this.lookDepth - HEAD.lookDown) / Math.max(1, HEAD.lookDeep - HEAD.lookDown), 0, 1);
      // (Squared: the head stays put until the look is well down, the hand already out of the picture.)
      const lk2 = this.lookK * this.lookK;
      // (Right down at the chest the head comes forward again over it, the neck bent: the eye drops.)
      const bx = (0.05 - 0.04 * deep) * lk2;
      const by = (0.02 + 0.03 * deep) * lk2;
      w.x -= bx;
      w.y -= by;
      // (The head's own move: the neck bending, the chest staying where it is, body3d.ts.)
      BODY_NOW.lookBack.set(-bx, -by, 0);
    }
    // Followed by a critically damped spring (quicker than the torso, which it rides).
    {
      const k = HEAD.w;
      const n = Math.max(1, Math.ceil(dt / (1 / 240)));
      const h = dt / n;
      for (let i = 0; i < n; i++) {
        this.vel.x += ((w.x - this.offset.x) * k * k - 2 * k * this.vel.x) * h;
        this.vel.y += ((w.y - this.offset.y) * k * k - 2 * k * this.vel.y) * h;
        this.vel.z += ((w.z - this.offset.z) * k * k - 2 * k * this.vel.z) * h;
        this.offset.addScaledVector(this.vel, h);
      }
    }

    // ---- Where it looks: a little toward the hand, plus glances ----
    const gz = HEAD.gazeDown + (HEAD.gazeUp - HEAD.gazeDown) * g;
    const F = 564; // reference px per radian near the middle (100° across 1344)
    // (Turning right, back along the car, only a little: the painting ends past the window's back post.)
    let yw = -Math.atan((o.tip[0] - REST_TIP[0]) / F) * gz;
    if (yw < 0) yw *= 0.3;
    // (Looking down at a low hand only a little: the painting ends below the door.)
    let pt = -Math.atan((o.tip[1] - REST_TIP[1]) / F) * gz;
    if (pt < 0) pt *= 0.35;
    // Bored: looking about (ahead to the road, up, down at the seat), held a while each time.
    yw += this.gyaw.update(t, dt, (1.2 + 5 * bk) * DEG, bk > 0.5 ? GAZE_YAW_BORED : GAZE_YAW_CALM, 1.5);
    pt += this.gpitch.update(t, dt, (0.8 + 2.5 * bk) * DEG, bk > 0.5 ? GAZE_PITCH_BORED : GAZE_PITCH_CALM, 1.5);
    yw += this.dyaw.update(t, dt, HEAD.settleTurn * fid, every, 1.2);
    pt += this.dpitch.update(t, dt, HEAD.settleTurn * 0.5 * fid, every, 1.2);
    // Breathing nods it; sleepy droops it and tips it onto the side; excited lifts the chin.
    pt += Math.sin(br - 0.6) * HEAD.nod - 1.5 * DEG * sk - 1.2 * DEG * bk + 0.8 * DEG * ek;
    // (The bounce shows as a nod too: with the window down the head may hardly move, but it may tip.)
    pt += bounce * 0.55 * DEG * ek;
    // Bored, the legs swing and kick the seat in front: the body sways with them, slowly.
    this.swingP += dt * (2 * Math.PI) * 0.85;
    const sw = Math.sin(this.swingP);
    const rl = 1.2 * DEG * sk + sw * 0.35 * DEG * bk;
    yw += sw * 0.25 * DEG * bk;
    // (Each kick a small jolt up through the seat.)
    pt += Math.max(0, Math.sin(this.swingP * 2 + 0.4)) ** 6 * 0.3 * DEG * bk;
    // ---- Now and then a glance down at the lap: at the legs bouncing, swinging, curled up ----
    // (Not while the player is steering the hand; more often bored or excited; sleepy, a slow droop.)
    {
      const ev = HEAD.lookEvery;
      const rate = (ev[0] > 0 ? 1 / ev[0] : 0) * (1 - Math.max(bk, ek, sk)) + (ev[1] > 0 ? bk / ev[1] : 0) + (ev[2] > 0 ? ek / ev[2] : 0) + (ev[3] > 0 ? sk / ev[3] : 0);
      if (o.busy) this.lookNext = Math.max(this.lookNext, t + 4);
      else if (t >= this.lookNext) {
        this.lookSeed = (this.lookSeed * 16807 + 11) % 2147483647;
        const r = this.lookSeed / 2147483647;
        this.lookUntil = Math.max(this.lookUntil, t + 1.4 + 1.6 * r + 2.5 * sk);
        if (t >= this.lookForced) this.lookDepth = (r * 7.3) % 1 < 0.3 + 0.3 * sk ? HEAD.lookDeep : HEAD.lookDown;
        this.lookNext = t + (0.6 + 0.8 * r) / Math.max(1e-3, rate);
      }
      if (o.busy && this.lookUntil > t + 0.3 && t >= this.lookForced) this.lookUntil = t + 0.3;
      const want = t < this.lookUntil ? 1 : 0;
      // (A head going down quickly and coming back up a little slower; slower still when sleepy.)
      const kL = (want > this.lookK ? 7 : 4.5) * (1 - 0.5 * sk);
      this.lookV += ((want - this.lookK) * kL * kL - 2 * kL * this.lookV) * dt;
      this.lookK = clamp(this.lookK + this.lookV * dt, 0, 1.05);
      const lk = this.lookK;
      pt -= this.lookDepth * DEG * lk * (1 - 0.2 * sk);
      yw += HEAD.lookLeft * DEG * lk;
    }
    BODY_NOW.excite = ek;
    BODY_NOW.bored = bk;
    BODY_NOW.sleepy = sk;
    BODY_NOW.bounceP = this.bounceP;
    BODY_NOW.swingP = this.swingP;
    BODY_NOW.look = this.lookK;
    BODY_NOW.t = t;
    BODY_NOW.offset.copy(this.offset);
    // Sleepy and still: the glances fade.
    yw *= 1 - 0.7 * sk;
    {
      const k = HEAD.w * 0.8;
      const n = Math.max(1, Math.ceil(dt / (1 / 240)));
      const h = dt / n;
      const tv = this.turnV;
      for (let i = 0; i < n; i++) {
        tv[0] += ((yw - this.yaw) * k * k - 2 * k * tv[0]) * h;
        tv[1] += ((pt - this.pitch) * k * k - 2 * k * tv[1]) * h;
        tv[2] += ((rl - this.roll) * k * k - 2 * k * tv[2]) * h;
        this.yaw += tv[0] * h;
        this.pitch += tv[1] * h;
        this.roll += tv[2] * h;
      }
    }
  }

  /**
   * Put the moved eye on `view` (a camera in the car's body), from the rest camera. The painting ends
   * at the picture's top and bottom edges (nothing is painted below the door and the seat, or above
   * the window's frame): a head lower or tipped further down than that allows is tipped up just
   * enough to keep the edge out of the picture (`guard`, radians), as a child stooping to the glass
   * looks up at it, and the top likewise. Where no tip keeps both out (a head moving back or away from
   * the door, or turned well round: the picture then wants more than was painted), the head makes only
   * as much of its move as does (`allowed`). Leaning forward and toward the glass is always free.
   */
  apply(rest: THREE.PerspectiveCamera, view: THREE.PerspectiveCamera, x0 = 180, x1 = 1164): void {
    if (view.fov !== rest.fov || view.aspect !== rest.aspect || view.near !== rest.near || view.far !== rest.far) {
      view.fov = rest.fov;
      view.aspect = rest.aspect;
      view.near = rest.near;
      view.far = rest.far;
      view.updateProjectionMatrix();
    }
    this.placeView(rest, view, 1, 0);
    let g = 0;
    let k = 1;
    if (this.offset.lengthSq() > 1e-8 || Math.abs(this.pitch) + Math.abs(this.yaw) + Math.abs(this.roll) > 1e-5) {
      rest.updateMatrix();
      if (!this.covers(rest, view, x0, x1, -1)) {
        // The top edge or a side shows past the wide painting (below it the lower cabin is built, so
        // the bottom is always covered). Tipping the head down brings the top edge back (monotonic);
        // a side that shows at any tip is mended only by making less of the move (k).
        let t = this.tipFor(rest, view, x0, x1, 1);
        if (t === null) {
          let lo = 0;
          let hi = 1;
          for (let i = 0; i < 8; i++) {
            const m = (lo + hi) / 2;
            if (this.tipFor(rest, view, x0, x1, m) !== null) lo = m;
            else hi = m;
          }
          k = lo;
          t = this.tipFor(rest, view, x0, x1, k) ?? 0;
        }
        g = t;
      }
    }
    this.guard = g;
    this.allowed = k;
    this.placeView(rest, view, k, g);
  }
  /** The view as the head's move, scaled by `k` (1 all of it), tipped up by `up` more, puts it. */
  private placeView(rest: THREE.PerspectiveCamera, view: THREE.PerspectiveCamera, k: number, up: number): void {
    view.position.copy(rest.position).addScaledVector(this.offset, k);
    this.e.set(this.pitch * k + up, this.yaw * k, this.roll * k, 'YXZ');
    view.quaternion.copy(rest.quaternion).multiply(this.q.setFromEuler(this.e));
    view.updateMatrix();
  }
  /** How far the head is tipped (radians, down negative) to keep the painting's top edge out of the picture when it makes `kk` of its move; null where no tip does. */
  private tipFor(rest: THREE.PerspectiveCamera, view: THREE.PerspectiveCamera, x0: number, x1: number, kk: number): number | null {
    const TIP = 0.3;
    this.placeView(rest, view, kk, 0);
    if (this.covers(rest, view, x0, x1, -1)) return 0;
    this.placeView(rest, view, kk, -TIP);
    if (!this.covers(rest, view, x0, x1, -1)) return null;
    let lo = -TIP;
    let hi = 0;
    for (let i = 0; i < 10; i++) {
      const m = (lo + hi) / 2;
      this.placeView(rest, view, kk, m);
      if (this.covers(rest, view, x0, x1, -1)) lo = m;
      else hi = m;
    }
    return lo;
  }
  /** How much of the head's move the painting's edges let it make this frame (1: all of it). */
  allowed = 1;
  /** 0 when the picture's edge is within the painting; the tip (radians, down negative) applied to keep it so. */
  guard = 0;
  private gv = new THREE.Vector3();
  private gu = new THREE.Vector3();
  private m4 = new THREE.Matrix4();
  /** The painting's edges, placed in the car as the warp places them (view-warp.ts): bottom and top rows, left and right columns. */
  private rim: { key: string; bot: THREE.Vector3[]; top: THREE.Vector3[]; side: THREE.Vector3[] } | null = null;
  private rimOf(rest: THREE.PerspectiveCamera) {
    const key = `${rest.fov}:${rest.aspect}`;
    if (this.rim?.key === key) return this.rim;
    rest.updateProjectionMatrix();
    const inv = new THREE.Matrix4().copy(rest.projectionMatrix).invert();
    const at = (x: number, y: number) => paintedAt(rest.position, restRay(rest, inv, x, y, this.gu), new THREE.Vector3());
    const bot: THREE.Vector3[] = [];
    const top: THREE.Vector3[] = [];
    const side: THREE.Vector3[] = [];
    // (The wide painting's edges: the picture and the overscan past its sides and top, paint.ts PAD.
    // Below it the lower cabin is built (cabin-lower.ts), so the bottom is always covered.)
    const x0 = -PAD.x - GUARD_SIDE;
    const x1 = 1344 + PAD.x + GUARD_SIDE;
    const y0 = -PAD.top - GUARD_TOP;
    for (let i = 0; i <= 32; i++) top.push(at(x0 + ((x1 - x0) * i) / 32, y0));
    for (let i = 0; i <= 16; i++) {
      side.push(at(x0, y0 + ((756 - y0) * i) / 16));
      side.push(at(x1, y0 + ((756 - y0) * i) / 16));
    }
    return (this.rim = { key, bot, top, side });
  }
  /**
   * Whether the painting covers the picture's bottom (side 1) or top (-1) edge, and its sides, for the
   * view as set: its edge rows and columns, seen through the view, all outside the visible part.
   */
  private covers(rest: THREE.PerspectiveCamera, view: THREE.PerspectiveCamera, x0: number, x1: number, side: 1 | -1): boolean {
    const R = this.rimOf(rest);
    this.m4.copy(view.matrix).invert();
    if (side <= 0)
      for (let i = 0; i < R.top.length; i++) {
        if (!this.project(R.top[i], view)) continue;
        const qx = this.pqx, qy = this.pqy;
        if (qx < x0 || qx > x1) continue;
        if (side > 0 ? qy < 756 : qy > 0) return false;
      }
    for (let i = 0; i < R.side.length; i++) {
      if (!this.project(R.side[i], view)) continue;
      const qx = this.pqx, qy = this.pqy;
      if (qy < 0 || qy > 756) continue;
      if (qx > x0 && qx < x1) return false;
    }
    return true;
  }
  /** Where a point of the painting's edge is in the view (reference px, pqx and pqy); false when it is behind the eye. */
  private pqx = 0;
  private pqy = 0;
  private project(X: THREE.Vector3, view: THREE.PerspectiveCamera): boolean {
    const p = this.gv.copy(X).applyMatrix4(this.m4);
    if (p.z > -1e-3) return false;
    p.applyMatrix4(view.projectionMatrix);
    this.pqx = ((p.x + 1) / 2) * 1344;
    this.pqy = ((1 - p.y) / 2) * 756;
    return true;
  }
}

let holdPose: { offset?: [number, number, number]; yaw?: number; pitch?: number; roll?: number } | null = null;
let forced: { excite?: number; bored?: number; sleepy?: number } | null = null;
