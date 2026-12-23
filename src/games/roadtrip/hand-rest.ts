// The child's arm at rest on the door. Riding along with nothing out there to reach for, a child stops holding
// the arm up: the shoulder comes down first, the forearm settles on the door's top, and the hand arrives last,
// either hanging relaxed over the outside of the glass's lip or lying along the top of the door. After a while it
// lifts again by itself; and at once, the shoulder leading, for a line, a sight, a key or the window's button.
//
// This decides when, for how long, where along the door and how the hand lies; hand3d.ts puts the arm there and
// lets it down until the forearm's skin touches. Only the arm as drawn rests: where the hand is asked to be
// (main.ts) goes on as before, so nothing the ride catches is missed.
import { BODY_NOW } from './head';

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

/** hang: the hand over the outside of the lip; top: the hand along the door's top (where it taps and walks its fingers); chin: like hang, longer and very still, as with the chin on the arm. */
export type RestKind = 'hang' | 'top' | 'chin';

export interface RestIn {
  t: number;
  dt: number;
  /** Nothing to reach for: riding along by itself, no line, no sight, nothing within touch. */
  free: boolean;
  /** Something the arm must be up for now (steered, on camera, a pose asked, the window moving, seen from outside). */
  busy: boolean;
  /** 0..1 how cold and wet it is out there: the arm rests less, and on the door's top rather than out over it. */
  harsh: number;
}

/** Springs (1/s, critically damped): letting the arm down slowly, lifting it quickly. The body leads, the hand trails;
 * lifting, the shoulder stays up until the elbow is back in over the door. */
const DOWN = { body: 3.4, arm: 2.7, hand: 3.2 };
const UP = { body: 8, arm: 10.5, hand: 12 };

export class Rest {
  /** 0..1 how far the shoulder, the arm and the hand have settled (eased, each after the one before). */
  body = 0;
  arm = 0;
  hand = 0;
  private will = 0;
  private bodyV = 0;
  private armV = 0;
  private handV = 0;
  /** It is resting, or on its way down. */
  on = false;
  kind: RestKind = 'hang';
  /** Where the wrist lies along the door (car x, m), and out from the glass's plane (m). */
  x = -0.2;
  z = 0.035;
  /** The hand's bend at the wrist (radians, fingers up), turn (0 palm down .. 1 up) and lean aside (radians). */
  pitch = -0.5;
  roll = 0;
  yaw = 0;
  /** How curled the fingers lie (about 0.5 to 1.4), and how far apart (radians). */
  curl = 1;
  fan = 0;
  /** Seconds it has rested this time (settled), and the times so far (for testing). */
  since = 0;
  count = 0;
  private free = 0;
  private wait = 2;
  private len = 10;
  private again = 0;
  private seed: number;
  private slide = 0;
  private x0 = -0.2;
  /** Held on (true) or off (false) whatever is going on, for testing: `__hand.rest(...)`. */
  force: RestKind | false | null = null;

  constructor(seed: number) {
    this.seed = (seed * 48271 + 11) % 2147483647 || 1;
  }
  private rand(): number {
    this.seed = (this.seed * 16807) % 2147483647;
    return this.seed / 2147483647;
  }
  private span(a: number, b: number): number {
    return a + (b - a) * this.rand();
  }

  /** A new rest: where and how, never quite the last one again. */
  private begin(harsh: number): void {
    const still = Math.max(BODY_NOW.bored, BODY_NOW.sleepy) * (1 - BODY_NOW.excite);
    const last = this.kind;
    const r = this.rand();
    let kind: RestKind = r < 0.12 + 0.25 * still ? 'chin' : r < 0.45 - 0.25 * harsh ? 'hang' : 'top';
    if (kind === last && this.rand() < 0.5) kind = kind === 'top' ? 'hang' : 'top';
    this.set(this.force || kind);
    this.len = this.kind === 'chin' ? this.span(9, 20) : this.span(5, 14) * (1 + 0.8 * still) * (1 - 0.4 * harsh);
    this.on = true;
    this.since = 0;
    this.count++;
  }
  private set(kind: RestKind): void {
    this.kind = kind;
    if (kind === 'top') {
      this.x0 = this.span(-0.32, -0.255);
      this.z = this.span(-0.012, 0.0);
      this.pitch = 0;
      this.roll = this.span(0, 0.05);
      this.yaw = this.span(-0.1, 0.02);
      this.curl = this.span(0.6, 1.1);
      this.fan = this.span(-0.01, 0.03);
    } else {
      this.x0 = this.span(-0.32, -0.26);
      this.z = this.span(0.038, 0.048);
      this.pitch = this.span(-0.5, -0.16);
      this.roll = this.span(-0.02, 0.1);
      this.yaw = this.span(-0.08, 0.12);
      this.curl = this.span(0.8, 1.35);
      this.fan = this.span(0, 0.035);
    }
    this.slide = this.span(-0.012, 0.012);
    this.x = this.x0;
  }

  update(o: RestIn): void {
    const { dt } = o;
    const still = Math.max(BODY_NOW.bored, BODY_NOW.sleepy);
    if (this.force !== null) {
      if (this.force === false) this.on = false;
      else if (!this.on || this.kind !== this.force) this.begin(o.harsh);
    } else if (o.busy || !o.free) {
      // (Up for whatever it is; the arm was up, so it waits a moment again before it comes down.)
      if (this.on) this.wait = this.span(1.6, 4) * (1 - 0.4 * still);
      this.on = false;
      this.free = 0;
      this.again = 0;
    } else {
      this.free += dt;
      if (this.on) {
        if (this.arm > 0.9) this.since += dt;
        if (this.since > this.len) {
          this.on = false;
          this.again = this.free + this.span(6, 15) * (1 - 0.35 * still) * (1 + o.harsh);
        }
      } else if (this.free > this.wait && this.free > this.again) this.begin(o.harsh);
    }
    // (Lying there it is not quite where it was: the arm slips a little along the door, and settles.)
    if (this.on) this.x = this.x0 + this.slide * Math.min(1, this.since / 8);
    const n = Math.max(1, Math.ceil(dt / (1 / 120)));
    const h = dt / n;
    const w = this.on ? DOWN : UP;
    for (let i = 0; i < n; i++) {
      // (Letting go of the door, or giving in to it, takes a moment itself: nothing sets off with a jolt.)
      const to = (this.will = this.on ? Math.min(1, this.will + h / 0.5) : Math.max(0, this.will - h / 0.16));
      this.bodyV += (w.body * w.body * (to - this.body) - 2 * w.body * this.bodyV) * h;
      this.body += this.bodyV * h;
      // (Down: each follows the one before it. Up: the shoulder and the arm together, quick, for a line that's here now.)
      const ta = this.on ? this.body : to;
      this.armV += (w.arm * w.arm * (ta - this.arm) - 2 * w.arm * this.armV) * h;
      this.arm += this.armV * h;
      const th = this.on ? this.arm : to;
      this.handV += (w.hand * w.hand * (th - this.hand) - 2 * w.hand * this.handV) * h;
      this.hand += this.handV * h;
    }
    if (!this.on && this.arm < 1e-3 && this.hand < 1e-3 && this.body < 1e-3) this.body = this.arm = this.hand = this.bodyV = this.armV = this.handV = 0;
    this.body = clamp(this.body, 0, 1);
    this.arm = clamp(this.arm, 0, 1);
    this.hand = clamp(this.hand, 0, 1);
  }
}
