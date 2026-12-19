// Driving: how fast the car goes along the route. It cruises, eases off for bends,
// slows to a crawl round corners, and stops at crossroads: always at a stop sign
// (a moment, then on), and at a traffic light while it's red.
import { clamp } from '../../engine/rng';
import { Route, Junction } from './route';

/** Cruising speed, m/s (about 60 km/h: a calm country road). */
export const CRUISE = 17;
const DECEL = 1.5;
const ACCEL = 1.1;
/** Sideways acceleration the driver allows in a bend, m/s². */
const LATERAL = 1.4;
/** A light's cycle, seconds: green, then amber, then red. */
const GREEN = 20;
const AMBER = 3;
const CYCLE = 44;

export type Light = 'green' | 'amber' | 'red';
/** The light the car sees at a junction at time t (the cross road's is the opposite). */
export function lightState(j: Junction, t: number): Light {
  const c = (((t + j.phase) % CYCLE) + CYCLE) % CYCLE;
  return c < GREEN ? 'green' : c < GREEN + AMBER ? 'amber' : 'red';
}

export class Drive {
  s: number;
  v = 0;
  /** Seconds stopped at the current junction. */
  waited = 0;
  /** > 0 while braking (for the car's lean and the swinging mirror tree). */
  brake = 0;
  private cleared = -1;
  /** The junction being waited at, if any (and whether the car must stop there). */
  holding: Junction | null = null;

  constructor(private route: Route, start: number) {
    this.s = start;
    this.v = CRUISE;
  }

  update(dt: number, t: number): void {
    const r = this.route;
    let want = CRUISE;
    // Bends ahead: never faster than the tightest curve within braking distance allows.
    const look = (this.v * this.v) / (2 * DECEL) + 30;
    for (let a = 0; a <= look; a += 4) {
      const k = Math.abs(r.curve(this.s + a));
      if (k < 1e-5) continue;
      const vmax = Math.max(2.8, Math.sqrt(LATERAL / k));
      want = Math.min(want, Math.sqrt(vmax * vmax + 2 * DECEL * a));
    }
    // Crossroads: stop at the line for a sign; for a light, if it's not green when it matters.
    const j = r.junctionAfter(this.s - 1);
    if (j && j.s !== this.cleared && j.s - this.s < 160) {
      const to = j.s - 1.5 - this.s;
      const light = j.kind === 'light' ? lightState(j, t) : 'red';
      let stop = true;
      if (j.kind === 'light') {
        // Green: drive through. Amber too close to stop: drive through. Otherwise stop.
        if (light === 'green' && this.waited === 0) stop = false;
        if (light === 'amber' && to < (this.v * this.v) / (2 * 3)) stop = false;
      }
      if (this.waited > 0) {
        // Waiting: a sign needs a moment and a look both ways; a light needs green.
        if ((j.kind === 'sign' && this.waited > 3.2) || (j.kind === 'light' && light === 'green' && this.waited > 1.4)) {
          this.cleared = j.s;
          this.waited = 0;
          stop = false;
        }
      }
      if (stop) {
        want = Math.min(want, Math.sqrt(2 * DECEL * Math.max(0, to)));
        this.holding = j;
        if (to < 0.6 && this.v < 0.4) this.waited += dt;
      } else this.holding = null;
      if (this.s > j.s + 2) this.cleared = j.s;
    } else this.holding = null;
    // Ease toward the speed wanted.
    const dv = want - this.v;
    this.brake = clamp(-dv / 4, 0, 1);
    this.v = clamp(this.v + clamp(dv, -DECEL * 1.6 * dt, ACCEL * dt), 0, CRUISE * 1.1);
    if (want < 0.05 && this.v < 0.3) this.v = Math.max(0, this.v - dt);
    this.s += this.v * dt;
  }
}
