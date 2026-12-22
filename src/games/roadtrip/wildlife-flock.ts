// Small birds feeding on the ground by the road: a little flock of sparrows (or starlings) out
// where the grass is short enough to see them, on the gravel shoulder, on a bare or stubble
// field beyond the fence, or sat along the fence's top rail. Each bird is busy on its own:
//
// - a sparrow hops, both feet together, a few little hops and a pause; pecks at the ground,
//   two or three quick pecks; looks round, its tail flicking;
// - a starling walks, quick steps with its head bobbing to them, and probes the ground;
// - the ones on the rail sit and look about, now and then drop down to the ground to feed.
//
// Everything has a flow. They came to feed here, and when the car comes near (sooner the faster
// it goes), or a truck comes by, or the child's hand reaches toward them, they're up, nearly
// together: a whirr off the ground, then the bounding flight of small birds (a few beats, wings
// shut, a few beats) up to the wire if there's one by the road, or away over the field to come
// down further off. Then the car leaves them behind and they are dropped.
import { RNG, clamp } from '../../engine/rng';
import type { WildGL } from './wildlife-gl';
import { rest, flying } from './bird-mesh';
import { Group, Wild, Creature, flat, onScreen, sideDir, surfaceY, TAU, wrapA } from './wildlife-lib';
import { WATER } from './route';
import type { FenceRun } from './route';

export type FlockKind = 'sparrow' | 'starling';
type Mode = 'feed' | 'rail' | 'drop' | 'fly' | 'land' | 'wire' | 'gone';

interface Bird {
  x: number;
  y: number;
  z: number;
  /** The ground (or rail) under it. */
  gy: number;
  h: number;
  mode: Mode;
  /** What it's doing now, and for how long. */
  act: 'pause' | 'hop' | 'walk' | 'peck' | 'look';
  t: number;
  dur: number;
  /** Hops (or steps) left in this run of them. */
  left: number;
  /** A hop: from, to. */
  fx: number;
  fz: number;
  tx: number;
  tz: number;
  /** In the air: velocity, and where it's going to settle. */
  vx: number;
  vy: number;
  vz: number;
  ax: number;
  ay: number;
  az: number;
  /** Delay before it goes (once startled). */
  delay: number;
  /** Wingbeat clock; the head's turn; the tail's flick. */
  beat: number;
  look: number;
  flick: number;
  size: number;
  rng: RNG;
  c: Creature;
  /** Hops made (testing). */
  hops: number;
}

const tmp: [number, number] = [0, 0];

/** Testing and placing: where the patch is, and whether some start on the fence rail. */
export interface FlockSpot {
  x: number;
  z: number;
  /** Road position (for leaving it behind) and offset, and the patch's radius. */
  s: number;
  d: number;
  r: number;
  /** A fence whose top rail (or wire) some of them sit along, if any. */
  rail?: FenceRun;
}

export class GroundFlock implements Group {
  readonly birds: Bird[] = [];
  private startled = false;
  /** Testing: nothing puts them up (to watch them feed). */
  calm = false;
  private cx: number;
  private cz: number;
  /** How near the car comes before they go (metres; more the faster it's going). */
  private shy: number;
  /** A wire to fly up to (road d and the run), if there's one here. */
  private wire: { d: number; y: (s: number) => number | null } | null = null;

  constructor(
    private w: Wild,
    readonly kind: FlockKind,
    private spot: FlockSpot,
    n: number,
    private rng: RNG,
  ) {
    const R = w.c.route;
    this.cx = spot.x;
    this.cz = spot.z;
    // (Some by the road are used to the traffic and sit tight till it's nearly by; out in a field
    // they mind a car on the road only when it comes close.)
    this.shy = spot.d > 6 ? rng.range(9, 13) : rng.chance(0.3) ? rng.range(4, 7) : rng.range(10, 16);
    for (const run of R.poles)
      if (run.d > 0 && run.s0 < spot.s - 10 && run.s1 > spot.s + 40) {
        this.wire = { d: run.d, y: (s) => R.wireY(run, s) };
        break;
      }
    const sd = sideDir(w, spot.s);
    for (let i = 0; i < n; i++) {
      // A few up on the rail (in a row along it), the rest on the ground.
      const onRail = !!spot.rail && rng.chance(spot.d - spot.rail.d < 4 ? 0.5 : 0.3);
      let x: number;
      let z: number;
      let y: number;
      const rs = spot.s + rng.range(-spot.r, spot.r);
      const ry = spot.rail ? R.fenceY(spot.rail, rs) : null;
      if (onRail && spot.rail && ry !== null) {
        const p = R.worldOf(rs, spot.rail.d);
        x = p.x;
        z = p.z;
        y = ry + 0.01;
      } else {
        const a = rng.next() * TAU;
        const rr = Math.sqrt(rng.next()) * spot.r;
        x = spot.x + Math.cos(a) * rr;
        z = spot.z + Math.sin(a) * rr;
        y = surfaceY(w, x, z);
      }
      const b: Bird = {
        x,
        y,
        z,
        gy: y,
        h: onRail && ry !== null ? Math.atan2(sd.fz, sd.fx) + (rng.chance(0.5) ? Math.PI : 0) : rng.next() * TAU,
        mode: onRail && ry !== null ? 'rail' : 'feed',
        act: 'pause',
        t: 0,
        dur: rng.range(0.1, 1.2),
        left: 0,
        fx: x,
        fz: z,
        tx: x,
        tz: z,
        vx: 0,
        vy: 0,
        vz: 0,
        ax: 0,
        ay: 0,
        az: 0,
        delay: 0,
        beat: rng.next(),
        look: 0,
        flick: 0,
        size: rng.range(0.92, 1.08) * (kind === 'starling' ? 1 : 1),
        rng: rng.fork(),
        c: { kind, x, y, z, state: onRail && ry !== null ? 'perched' : 'feeding', size: 0.3 },
        hops: 0,
      };
      this.birds.push(b);
    }
  }

  /** Up and away, nearly together (nearest the trouble first). */
  private startle(fromX: number, fromZ: number): void {
    if (this.startled) return;
    this.startled = true;
    const R = this.w.c.route;
    const sd = sideDir(this.w, this.spot.s);
    // Where they go: up to the wire a little further along, or out over the field.
    const toWire = !!this.wire && this.rng.chance(0.7);
    const along = this.rng.range(6, 22);
    let k = 0;
    for (const b of this.birds) {
      if (b.mode === 'fly' || b.mode === 'land' || b.mode === 'wire' || b.mode === 'gone') continue;
      b.delay = Math.hypot(b.x - fromX, b.z - fromZ) * 0.015 + b.rng.range(0, 0.35);
      const s = this.spot.s + along + k * b.rng.range(0.3, 0.8);
      k++;
      if (toWire && this.wire) {
        const y = this.wire.y(s);
        if (y !== null) {
          const p = R.worldOf(s, this.wire.d);
          b.ax = p.x;
          b.az = p.z;
          b.ay = y;
          continue;
        }
      }
      // Out over the field and down again further off (if it's land there).
      const far = this.rng.range(22, 40) + b.rng.range(-3, 3);
      b.ax = b.x + sd.rx * far + sd.fx * (along + b.rng.range(-3, 3));
      b.az = b.z + sd.rz * far + sd.fz * (along + b.rng.range(-3, 3));
      const g = R.ground(b.ax, b.az);
      b.ay = g > WATER + 0.2 ? g : NaN;
      // (Over water: on and away, never to land.)
      if (b.ay !== b.ay) {
        b.ax = b.x + (b.ax - b.x) * 8;
        b.az = b.z + (b.az - b.z) * 8;
      }
    }
  }

  update(dt: number, w: Wild): boolean {
    const R = w.c.route;
    const car = w.car;
    // Left well behind: done.
    if (this.spot.s < car.s - 40) return false;
    if (!this.startled && !this.calm) {
      // The car coming (they go sooner the faster it comes), or a big vehicle going by.
      const d = flat(w, this.cx, this.cz);
      if (car.speed > 2 && d < this.shy + car.speed * (this.spot.d > 6 ? 0.15 : this.shy < 8 ? 0.3 : 0.9)) this.startle(car.x, car.z);
      else {
        const road = (window as unknown as { __rtTraffic?: { road?: { s: number; d: number; len: number }[] } }).__rtTraffic?.road;
        if (road)
          for (const v of road) {
            const big = v.len > 7;
            if (Math.abs(v.s - this.spot.s) < (big ? 22 : 10) && Math.abs(v.d - this.spot.d) < (big ? 14 : 8)) {
              const p = R.worldOf(v.s, v.d);
              this.startle(p.x, p.z);
              break;
            }
          }
      }
      // The hand reaching toward them.
      if (!this.startled && w.tip) {
        const b = this.birds[0];
        const p = b && onScreen(w, b.x, b.y + 0.1, b.z, tmp);
        if (p && Math.abs(p[0] - w.tip[0]) < 70 && Math.abs(p[1] - w.tip[1]) < 70) this.startle(b.x, b.z);
      }
    }
    let live = 0;
    for (const b of this.birds) {
      if (b.mode === 'gone') continue;
      live++;
      if (b.delay > 0 && (b.delay -= dt) <= 0) this.takeOff(b);
      if (b.mode === 'feed') this.feed(b, dt);
      else if (b.mode === 'rail') this.rail(b, dt);
      else if (b.mode === 'drop') this.drop(b, dt);
      else if (b.mode === 'fly' || b.mode === 'land') this.fly(b, dt, w);
      else if (b.mode === 'wire') {
        // Settled on the wire: looks about now and then.
        if ((b.t += dt) > b.dur) {
          b.t = 0;
          b.dur = b.rng.range(0.6, 3);
          b.look = b.rng.chance(0.5) ? b.rng.range(-0.9, 0.9) : 0;
        }
      }
      b.flick = Math.max(0, b.flick - dt * 4);
      b.c.x = b.x;
      b.c.y = b.y;
      b.c.z = b.z;
      b.c.state = b.mode === 'feed' ? 'feeding' : b.mode === 'rail' || b.mode === 'wire' ? 'perched' : 'flying';
    }
    return live > 0;
  }

  private takeOff(b: Bird): void {
    b.mode = 'fly';
    // A jump into the air: up and toward where it's going.
    const dx = b.ax - b.x;
    const dz = b.az - b.z;
    const d = Math.hypot(dx, dz) || 1;
    const sp = b.rng.range(5, 7);
    b.vx = (dx / d) * sp * 0.6;
    b.vz = (dz / d) * sp * 0.6;
    b.vy = b.rng.range(2.6, 3.4);
    b.h = Math.atan2(dz, dx);
    b.t = 0;
  }

  /** On the ground: hop (or walk), peck, look round, pause; within its patch. */
  private feed(b: Bird, dt: number): void {
    const r = b.rng;
    b.t += dt;
    const R = this.w.c.route;
    if (b.act === 'hop' || b.act === 'walk') {
      const u = clamp(b.t / b.dur, 0, 1);
      b.x = b.fx + (b.tx - b.fx) * u;
      b.z = b.fz + (b.tz - b.fz) * u;
      // A hop: a little arc off the ground; a step: flat (the legs do the work).
      b.y = b.gy + (b.act === 'hop' ? Math.sin(Math.PI * u) * 0.035 * b.size : 0);
    }
    if (b.t < b.dur) return;
    // The next thing to do.
    if (b.act === 'hop' || b.act === 'walk') {
      b.gy = surfaceY(this.w, b.x, b.z);
      b.y = b.gy;
      if (b.act === 'hop') {
        b.hops++;
        b.flick = 1;
      }
    }
    b.t = 0;
    if (b.left > 0) {
      b.left--;
      this.move(b);
      return;
    }
    const x = r.next();
    if (x < 0.36) {
      // A run of hops (a sparrow) or steps (a starling), a little turned each time.
      b.left = this.kind === 'sparrow' ? r.int(0, 2) : r.int(2, 7);
      this.move(b);
    } else if (x < 0.72) {
      b.act = 'peck';
      b.dur = r.range(0.35, 0.9);
    } else if (x < 0.86) {
      b.act = 'look';
      b.look = r.range(-1, 1);
      b.dur = r.range(0.3, 1);
      b.flick = 1;
    } else {
      b.act = 'pause';
      b.look = 0;
      b.dur = r.range(0.3, 1.2);
    }
  }

  /** One hop or step on: forward-ish, back toward the middle of the patch if it's strayed. */
  private move(b: Bird): void {
    const r = b.rng;
    const toC = Math.atan2(this.cz - b.z, this.cx - b.x);
    const off = Math.hypot(this.cz - b.z, this.cx - b.x) > this.spot.r;
    b.h = off ? toC + r.range(-0.5, 0.5) : wrapA(b.h + r.range(-0.7, 0.7));
    const hop = this.kind === 'sparrow';
    const len = (hop ? r.range(0.06, 0.13) : r.range(0.05, 0.08)) * b.size;
    b.fx = b.x;
    b.fz = b.z;
    b.tx = b.x + Math.cos(b.h) * len;
    b.tz = b.z + Math.sin(b.h) * len;
    b.act = hop ? 'hop' : 'walk';
    b.dur = hop ? r.range(0.11, 0.15) : r.range(0.12, 0.16);
    b.look = 0;
  }

  /** On the rail: sit, look about; now and then down to the ground to feed. */
  private rail(b: Bird, dt: number): void {
    if ((b.t += dt) < b.dur) return;
    b.t = 0;
    b.dur = b.rng.range(0.6, 3.5);
    b.look = b.rng.chance(0.6) ? b.rng.range(-1, 1) : 0;
    b.flick = b.rng.chance(0.3) ? 1 : 0;
    if (b.rng.chance(0.12)) {
      // Down to the ground (a flutter): somewhere in the patch.
      b.mode = 'drop';
      const a = b.rng.next() * TAU;
      const rr = Math.sqrt(b.rng.next()) * this.spot.r;
      b.fx = b.x;
      b.fz = b.z;
      b.ay = b.y;
      b.tx = this.cx + Math.cos(a) * rr;
      b.tz = this.cz + Math.sin(a) * rr;
      b.h = Math.atan2(b.tz - b.z, b.tx - b.x);
      b.dur = 0.6;
    }
  }

  /** Fluttering down off the rail to the ground. */
  private drop(b: Bird, dt: number): void {
    const u = clamp((b.t += dt) / b.dur, 0, 1);
    const g = surfaceY(this.w, b.tx, b.tz);
    b.x = b.fx + (b.tx - b.fx) * u;
    b.z = b.fz + (b.tz - b.fz) * u;
    b.y = b.ay + (g - b.ay) * (u * u) + Math.sin(Math.PI * u) * 0.15;
    b.beat += dt * 14;
    if (u >= 1) {
      b.mode = 'feed';
      b.gy = b.y = g;
      b.t = 0;
      b.act = 'pause';
      b.dur = 0.3;
    }
  }

  /** In the air: the bounding flight of small birds, to the wire or a field further off. */
  private fly(b: Bird, dt: number, w: Wild): void {
    b.t += dt;
    const dx = b.ax - b.x;
    const dz = b.az - b.z;
    const d = Math.hypot(dx, dz);
    const settle = b.ay === b.ay;
    // Steer toward where it's going: up a few metres on the way, down to it at the end.
    const sp = 6.5;
    const want = settle ? clamp(d * 1.2, 0.6, sp) : sp;
    const k = Math.min(1, dt * 2.5);
    b.vx += ((dx / Math.max(d, 1e-3)) * want - b.vx) * k;
    b.vz += ((dz / Math.max(d, 1e-3)) * want - b.vz) * k;
    const cruise = settle ? Math.max(b.ay, this.w.c.route.ground(b.x, b.z)) + Math.min(3.5, d * 0.25) : b.y + 0.4;
    b.vy += ((cruise - b.y) * 1.8 - b.vy) * Math.min(1, dt * 3);
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    b.z += b.vz * dt;
    b.h = Math.atan2(b.vz, b.vx);
    b.beat += dt * 11;
    if (settle && d < 0.25 && Math.abs(b.y - b.ay) < 0.2) {
      // Down: on the wire (sat facing along it), or on the ground to feed again.
      b.x = b.ax;
      b.z = b.az;
      b.y = b.gy = b.ay;
      b.vx = b.vy = b.vz = 0;
      b.t = 0;
      b.dur = b.rng.range(0.4, 2);
      if (this.wire && Math.abs(this.w.c.route.near(b.x, b.z).d - this.wire.d) < 0.5) {
        b.mode = 'wire';
        const sd = sideDir(w, this.spot.s);
        b.h = Math.atan2(sd.fz, sd.fx) + (b.rng.chance(0.5) ? Math.PI : 0);
      } else {
        b.mode = 'feed';
        b.act = 'pause';
        this.cx = b.x;
        this.cz = b.z;
      }
      return;
    }
    b.mode = settle && d < 3 ? 'land' : 'fly';
    if (!settle && flat(w, b.x, b.z) > 160) b.mode = 'gone';
  }

  draw(gl: WildGL, w: Wild): void {
    const B = gl.birds;
    for (const b of this.birds) {
      if (b.mode === 'gone') continue;
      if (b.mode === 'fly' || b.mode === 'land' || b.mode === 'drop') {
        // Bounding: a burst of beats, then the wings shut a moment (not when coming in to land).
        const cyc = (b.beat / 11) % 0.55;
        const shut = b.mode === 'fly' && b.t > 0.5 && cyc > 0.36;
        const p = flying(b.beat * 1.0, 1.0);
        if (shut) {
          p.flap = 0.05;
          p.fold = 0.9;
        }
        if (b.mode !== 'fly') {
          p.legs = 1;
          p.tail = 0.25;
        }
        const pitch = clamp(Math.atan2(b.vy, Math.hypot(b.vx, b.vz) + 0.1) * 0.7, -0.5, 0.7);
        B.add(this.kind, b.x, b.y, b.z, b.h, b.mode === 'land' ? 0.4 : pitch, 0, b.size, p, 0, 11);
        continue;
      }
      const p = rest();
      let pitch = this.kind === 'sparrow' ? 0.35 : 0.2;
      p.yaw = b.look;
      // The tail flicks up on landing from a hop, or as it looks round.
      p.tail = 0.35 * b.flick - 0.05;
      if (b.mode === 'feed') {
        if (b.act === 'peck') {
          // Quick pecks at the ground (a starling's: probing, longer).
          const n = this.kind === 'sparrow' ? 7 : 3.5;
          const k = Math.pow(Math.abs(Math.sin(b.t * n * Math.PI)), 0.6);
          p.pitch = 0.5 + 0.6 * k;
          pitch = -0.15 - 0.2 * k;
        } else if (b.act === 'walk') {
          // A starling's walk: the legs stepping, the head bobbing with each step.
          const u = b.t / b.dur;
          p.swing = Math.sin(u * Math.PI * 2 + (b.left % 2) * Math.PI) * 0.5;
          p.pitch = 0.25 + Math.sin(u * Math.PI * 2) * 0.18;
          pitch = 0.1;
        } else if (b.act === 'hop') {
          // Mid-hop: tilted up a touch, legs pushed down behind.
          const u = b.t / b.dur;
          pitch += Math.sin(Math.PI * u) * 0.15;
          p.swing = -0.25 * Math.sin(Math.PI * u);
          p.pitch = 0.1;
        } else if (b.act === 'pause') p.pitch = 0.15 + Math.sin(w.t * 3 + b.beat) * 0.05;
      } else pitch = 0.45;
      B.add(this.kind, b.x, b.y, b.z, b.h, pitch, 0, b.size, p, 0, 11);
    }
  }

  each(f: (c: Creature) => void): void {
    for (const b of this.birds) if (b.mode !== 'gone') f(b.c);
  }
}
