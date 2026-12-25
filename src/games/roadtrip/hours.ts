// The hour of the day the sky shows. As it comes, the day goes round by the ride's own clock from the late afternoon;
// the player may hold an hour, or have the days go by faster or slower (choices.ts `time`, `cycle`). From one to
// another the sun goes round in a moment, the short way: nothing jumps. Untouched, it is the plain sum it always was.
import { START } from './sky';
import { choices } from './choices';

/** Seconds of a day as it comes, and how long the sun takes to another hour. */
const DAY = 1800;
const TURN = 1.5;

export class Hours {
  /** The clock's own hour: `base` at `from` seconds of the ride, `len` seconds a day. */
  private base = START;
  private from = 0;
  private len = choices.num('cycle') ?? DAY;
  private held = choices.num('time');
  private turn = 0;
  private was = 0;
  private shown = START;

  private own(t: number): number {
    return (this.base + (t - this.from) / this.len) % 1;
  }
  /** It is on its way from one hour to another. */
  get turning(): boolean {
    return this.turn > 0;
  }
  /** The choices were changed, `t` seconds into the ride. */
  changed(t: number): void {
    const len = choices.num('cycle') || DAY;
    if (len !== this.len) {
      // (Another length of day goes on from the hour it is.)
      this.base = this.own(t);
      this.from = t;
      this.len = len;
    }
    const held = choices.num('time');
    if (held === this.held) return;
    this.held = held;
    this.was = this.shown;
    this.turn = TURN;
  }
  /** `dt` seconds on, whether the ride waits or not. */
  tick(dt: number): void {
    this.turn = Math.max(0, this.turn - dt);
  }
  at(t: number): number {
    let p = this.held ?? this.own(t);
    if (this.turn > 0) {
      const u = 1 - this.turn / TURN;
      const d = ((p - this.was + 1.5) % 1) - 0.5;
      p = (this.was + d * u * u * (3 - 2 * u) + 1) % 1;
    }
    return (this.shown = p);
  }
}
