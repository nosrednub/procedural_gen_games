// Driving: how fast the car goes along the route. It cruises, eases off for bends,
// slows to a crawl round corners, and slows or stops only for something the child
// can see: a stop sign or a red light (and the cross traffic or oncoming cars it
// waits for), a herd crossing, road works, a slow tractor or car ahead, a narrow
// old bridge, weather on the glass. Each reason is a Limit; the slowest wins, and
// `why` says which, so a drive can be audited (see stopLog).
//
// Anything else that wants the car slower for a while (a moment out of the window
// worth watching, snow on the road, a town's stop light) asks through one door:
// `limitSpeed(name, v, secs)`. Each name is one more Limit in the same min(),
// eased in and out so the car never lurches; asking again under the same name
// refreshes it. A jump along the road (a new landscape) clears them all.
import { clamp } from '../../engine/rng';
import { Route, Junction } from './route';
import { carCurve, carPace } from './lane';
import { env } from './env';
import { Limit, hooks, stopSpeed, stopLog } from './traffic-lib';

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

/** Named slow-downs asked for from outside: the speed, how long it has been on and how long it has left (seconds). */
const named = new Map<string, { v: number; age: number; left: number; ramp: number }>();

/**
 * Hold the car to at most `v` m/s for `secs` seconds, under `name` (e.g. 'moment', 'snow',
 * 'stop light'). Eased in over `ramp` seconds, and back out over `ramp` seconds after (by default
 * as gently as the drop allows). Calling again with the same name refreshes it (the new speed, and at least `secs` more); call every frame to hold it for as
 * long as something lasts.
 */
export function limitSpeed(name: string, v: number, secs: number, ramp?: number): void {
  // By default a gentle easing off (no brake lights, no lurch): the bigger the drop, the longer the
  // ramp. (Something that must stop in time, a red light, passes its own ramp.)
  ramp ??= Math.max(1.6, (CRUISE - clamp(v, 0, CRUISE)) * 0.85);
  const cur = named.get(name);
  if (cur) {
    cur.v = v;
    cur.left = Math.max(cur.left, secs + ramp);
    cur.ramp = ramp;
  } else named.set(name, { v, age: 0, left: secs + ramp, ramp });
}

/** The named slow-downs in force now, eased (for the min below, and for testing). */
export function namedLimits(out: Limit[] = []): Limit[] {
  for (const [why, n] of named) {
    const e = smooth(Math.min(n.age, n.left) / Math.max(0.05, n.ramp));
    out.push({ v: CRUISE - (CRUISE - Math.min(n.v, CRUISE)) * e, why });
  }
  return out;
}
const smooth = (x: number) => {
  const c = clamp(x, 0, 1);
  return c * c * (3 - 2 * c);
};

export type Light = 'green' | 'amber' | 'red';
/** The light the car sees at a junction at time t. */
export function lightState(j: Junction, t: number): Light {
  const c = (((t + j.phase) % CYCLE) + CYCLE) % CYCLE;
  return c < GREEN ? 'green' : c < GREEN + AMBER ? 'amber' : 'red';
}
/** The cross road's light: green only while ours is red (with a second of red for both either side). */
export function crossLight(j: Junction, t: number): Light {
  const c = (((t + j.phase) % CYCLE) + CYCLE) % CYCLE;
  return c < GREEN + AMBER + 1 ? 'red' : c < CYCLE - 4 ? 'green' : c < CYCLE - 1 ? 'amber' : 'red';
}

export class Drive {
  s: number;
  v = 0;
  /** Seconds stopped at the current junction. */
  waited = 0;
  /** > 0 while braking (for the car's lean and the swinging mirror tree). */
  brake = 0;
  /** What is holding the car back right now ('cruise' when nothing is). */
  why = 'cruise';
  private cleared = -1;
  /** The junction being waited at, if any (and whether the car must stop there). */
  holding: Junction | null = null;
  private lims: Limit[] = [];
  private stopped = -1;
  private stopWhy = '';
  private stopS = 0;
  private lastS = NaN;

  constructor(private route: Route, start: number) {
    this.s = start;
    this.v = CRUISE;
  }

  update(dt: number, t: number): void {
    const r = this.route;
    // Jumped along the road (a new landscape, testing): what was asked for back there no longer applies.
    if (!(Math.abs(this.s - this.lastS) < 40)) named.clear();
    for (const [k, n] of named) {
      n.age += dt;
      if ((n.left -= dt) <= 0) named.delete(k);
    }
    const lims = this.lims;
    lims.length = 0;
    lims.push({ v: CRUISE, why: 'cruise' });
    // Bends ahead: never faster than the tightest curve within braking distance allows.
    const look = (this.v * this.v) / (2 * DECEL) + 30;
    let bend = CRUISE;
    for (let a = 0; a <= look; a += 4) {
      const k = Math.abs(carCurve(r, this.s + a));
      if (k < 1e-5) continue;
      const vmax = Math.max(2.8, Math.sqrt(LATERAL / k));
      bend = Math.min(bend, Math.sqrt(vmax * vmax + 2 * DECEL * a));
    }
    lims.push({ v: bend, why: 'bend' });
    // Weather: slower in rain, snow and fog.
    if (env.caution > 0.02) lims.push({ v: CRUISE * (1 - 0.55 * env.caution), why: 'weather' });
    // Crossroads: stop at the line for a sign; for a light, if it's not green when it matters.
    const j = r.junctionAfter(this.s - 1);
    if (j && j.s !== this.cleared && j.s - this.s < 160) {
      const to = j.s - 1.5 - this.s;
      const light = j.kind === 'light' ? lightState(j, t) : 'red';
      let stop = true;
      let why: string = j.kind === 'light' ? 'red light' : 'stop sign';
      if (j.kind === 'light') {
        // Green: drive through. Amber too close to stop: drive through. Otherwise stop.
        if (light === 'green' && this.waited === 0) stop = false;
        if (light === 'amber' && to < (this.v * this.v) / (2 * 3)) stop = false;
      }
      if (this.waited > 0) {
        // Waiting: a sign needs a moment and a look both ways; a light needs green.
        if ((j.kind === 'sign' && this.waited > 2.4) || (j.kind === 'light' && light === 'green' && this.waited > 1.4)) stop = false;
      }
      // Cross traffic still in the way, or oncoming cars to yield to on a left turn: wait for them.
      if (!stop || to < 40) {
        const hold = hooks.hold?.(j, t) ?? null;
        if (hold && (to > -2 || this.waited > 0)) {
          stop = true;
          why = hold;
        }
      }
      if (!stop && this.waited > 0) {
        this.cleared = j.s;
        this.waited = 0;
      }
      if (stop) {
        lims.push({ v: stopSpeed(Math.max(0, to)), why });
        this.holding = j;
        if (to < 0.6 && this.v < 0.4) this.waited += dt;
      } else this.holding = null;
      if (this.s > j.s + 2) this.cleared = j.s;
    } else this.holding = null;
    hooks.limits?.(this.s, this.v, t, lims);
    namedLimits(lims);
    // The slowest limit wins.
    let want = lims[0].v;
    let why = lims[0].why;
    for (const l of lims) if (l.v < want) (want = l.v), (why = l.why);
    this.why = why;
    // Ease toward the speed wanted.
    const dv = want - this.v;
    this.brake = clamp(-dv / 4, 0, 1);
    this.v = clamp(this.v + clamp(dv, -DECEL * 1.6 * dt, ACCEL * dt), 0, CRUISE * 1.1);
    if (want < 0.05 && this.v < 0.3) this.v = Math.max(0, this.v - dt);
    this.s += this.v * dt * carPace(r, this.s);
    this.lastS = this.s;
    this.audit(t, why);
  }

  /** Log every stop (the car nearly still) with its cause. */
  private audit(t: number, why: string): void {
    if (this.v < 0.5) {
      if (this.stopped < 0) {
        this.stopped = t;
        this.stopWhy = why;
        this.stopS = this.s;
      } else if ((this.stopWhy === 'bend' || this.stopWhy === 'cruise') && why !== 'bend' && why !== 'cruise') this.stopWhy = why;
    } else if (this.stopped >= 0) {
      stopLog.push({ t: this.stopped, s: this.stopS, why: this.stopWhy, dur: t - this.stopped });
      if (stopLog.length > 200) stopLog.shift();
      this.stopped = -1;
    }
  }
}
