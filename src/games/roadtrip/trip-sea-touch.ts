// Under the sea: what the hand meets. The lines it can follow (the old rope from post to post, the city's stone
// rail), the things in reach (kelp to trail through, bubbles to pop, anemones that draw in, the turtle, who
// turns away), and the bubbles that stream from the fingers as long as they are out in the water.
import * as THREE from 'three';
import type { DecorCtx } from './decor';
import type { CarView } from './land';
import type { Track } from './track';
import { REF_W, REF_H } from './paint';
import { env } from './env';
import { inWindow } from './sight';
import { TripHand } from './trip-hand';
import { moment, rideName, rideWord } from './moments';
import { SEA_U } from './trip-sea-mat';
import type { Stream } from './trip-sea-life';
import type { Piece, Thing } from './trip-sea-piece';
import { SEA, type SeaPlan } from './trip-sea-plan';
import { ROPE, roped, ropeY } from './trip-sea-reef';
import { RAIL, railed } from './trip-sea-ruins';
import type { Guests } from './trip-sea-whale';

const LABEL = { kelp: 'kelp', anemone: 'anemone', bubble: 'bubbles', turtle: 'turtle' } as const;
export type Touched = keyof typeof LABEL;

export class SeaTouch extends TripHand {
  private quiet = 0;
  private touched = new Set<Thing>();
  private aimY: number | null = null;
  private spill = 0;
  private puff = 0;
  private v = new THREE.Vector3();
  private e = new THREE.Vector3();
  private shyAt = -1e9;
  /** Called when a thing is touched (its sound). */
  onTouch: (k: Touched, pan: number, n: number) => void = () => {};
  /** Things touched so far, by kind (for the tests). */
  readonly count: Record<Touched, number> = { kelp: 0, anemone: 0, bubble: 0, turtle: 0 };
  /** Where the fingertips are in the scene (m; the car at 0), or null while the hand is in. */
  finger: THREE.Vector3 | null = null;
  constructor(c: DecorCtx, private plan: SeaPlan, private near: (s: number) => Piece[], private guests: Guests, private stream: Stream) {
    super(c);
  }
  aim(): number | null {
    return this.aimY;
  }

  update(dt: number, t: number, car: CarView, under: number): void {
    if (this.look(dt)) {
      rideWord.lamps = 'old rope';
      rideWord.bridge = 'stone rail';
      rideName.lamps = 'Rope runner';
      rideName.bridge = 'Rail glider';
      rideName.bridges = 'Follow the stone rails';
      this.finger = null;
      if (this.tip) {
        const cam = this.c.car.camera;
        cam.getWorldPosition(this.e);
        this.v.set((this.tip[0] / REF_W) * 2 - 1, 1 - (this.tip[1] / REF_H) * 2, 0.5).unproject(cam).sub(this.e).normalize();
        this.finger = this.v.multiplyScalar(0.95).add(this.e);
      }
    }
    // Soft things give way to the hand. (They are a little further off than the fingers seem: it is along the line of sight that counts.)
    const f = this.finger, h = SEA_U.uHand.value;
    if (f && under > 0.5) h.set(f.x, f.y, f.z, 1.3);
    else h.set(0, -99, 0, 0);
    if (under > 0.6) this.breathe(dt, t, car);
    this.reach(dt, t, car, under);
  }

  /** Bubbles: from the fingers, more the faster they go through the water; and behind the car, from its pipe. */
  private breathe(dt: number, t: number, car: CarView): void {
    const o = this.c.world.position, fx = Math.cos(car.h), fz = Math.sin(car.h);
    const deep = SEA - this.c.route.roadY(car.s);
    if (this.finger && env.window < 0.3) {
      this.spill += dt * Math.min(16, 2 + car.speed * 1.1);
      const f = this.finger;
      for (; this.spill > 1; this.spill--) {
        const k = (Math.random() - 0.5) * 0.12, big = Math.random() ** 3;
        // (Let go with most of the car's speed: they hang by the hand a moment, then fall behind.)
        this.stream.go(t, f.x - o.x + fx * k + (Math.random() - 0.5) * 0.05, f.y - o.y + (Math.random() - 0.6) * 0.1, f.z - o.z + fz * k, 0.008 + 0.02 * big, deep, fx * car.speed * 0.98, 0.1, fz * car.speed * 0.98);
      }
    }
    this.puff += dt * (1 + car.speed * 0.6);
    for (; this.puff > 1; this.puff--) {
      const b = -2.1, r = 0.55;
      this.stream.go(t, fx * b - fz * r - o.x, 0.3 - o.y, fz * b + fx * r - o.z, 0.04 + 0.08 * Math.random() ** 2, deep, fx * car.speed * 0.6, 0, fz * car.speed * 0.5);
    }
  }

  private reach(dt: number, t: number, car: CarView, under: number): void {
    this.quiet -= dt;
    this.aimY = null;
    if (!this.tip) return;
    let best = Infinity;
    const o = this.c.world.position;
    for (const p of this.near(car.s))
      for (const q of p.things) {
        const ahead = q.s - car.s;
        if (ahead < -4 || ahead > 16) continue;
        const at = this.screen(q.x, q.y, q.z);
        if (!at || !inWindow(at[0], at[1])) continue;
        const dx = this.tip[0] - at[0], dy = at[1] - this.tip[1];
        if (dx > -30 && dx < 420 && dx < best) {
          best = dx;
          this.aimY = 1 - (Math.min(420, Math.max(210, at[1] - 6)) / REF_H) * 2;
        }
        // (Kelp and a column of bubbles stand the whole height of the window.)
        const tall = q.kind === 'kelp' || q.kind === 'bubble';
        if (Math.abs(dx) > (tall ? 60 : 64) || Math.abs(dy) > (tall ? 400 : 90) || this.touched.has(q)) continue;
        this.touched.add(q);
        this.hit(q.kind as Touched, at, q.n, q);
        if (q.kind === 'bubble' || q.kind === 'kelp') {
          const f = this.finger!, n = q.kind === 'bubble' ? 16 : 5;
          for (let i = 0; i < n; i++) this.stream.go(t, f.x - o.x + (Math.random() - 0.5) * 0.4, f.y - o.y + (Math.random() - 0.5) * 0.4, f.z - o.z + (Math.random() - 0.5) * 0.4, 0.012 + 0.03 * Math.random(), 8, Math.cos(car.h) * car.speed * 0.8, 0.4, Math.sin(car.h) * car.speed * 0.8);
        }
      }
    if (this.touched.size > 400) this.touched.clear();
    // The turtle comes right up to the hand; a finger on her and she is off.
    const g = under > 0.5 ? this.guests.at('turtle') : null;
    if (g && t - this.shyAt > 20) {
      const at = this.screen(g.x, g.y, g.z);
      if (at && inWindow(at[0], at[1])) {
        const d = Math.hypot(g.x + o.x, g.z + o.z);
        if (d < 9) this.aimY = 1 - (Math.min(420, Math.max(210, at[1])) / REF_H) * 2;
        if (d < 6.5 && Math.abs(at[0] - this.tip[0]) < 85 && Math.abs(at[1] - this.tip[1]) < 60) {
          this.shyAt = t;
          this.guests.shoo('turtle');
          this.quiet = 0;
          this.hit('turtle', at, 0, g);
        }
      }
    }
  }
  private hit(k: Touched, at: [number, number], n: number, w: { x: number; y: number; z: number }): void {
    this.count[k]++;
    this.onTouch(k, (at[0] / REF_W) * 2 - 1, n);
    // (Each one answers; only now and then is it said and counted.)
    if (this.quiet > 0) return void moment({ label: '', pts: 0, x: w.x, y: w.y, z: w.z });
    this.quiet = 4;
    moment({ label: LABEL[k], pts: k === 'turtle' ? 6 : 1.5, x: w.x, y: w.y, z: w.z, ease: k === 'turtle' ? 1.5 : 0 });
  }

  /** The lines near the car, in scene coordinates. */
  tracks(car: CarView): Track[] {
    const { plan } = this, s = car.s, out: Track[] = [];
    const run = (at: (q: number) => boolean, step: number, id: string, kind: 'lamps' | 'bridge', d: number, y: (q: number) => number) => {
      let a = Math.floor((s + 5) / step) * step;
      if (!at(a)) a += step;
      if (!at(a)) return;
      let b = a;
      while (a > s - 200 && at(a - step)) a -= step;
      while (b < s + 70 && at(b + step)) b += step;
      if (b > a) out.push(this.line(`sea:${id}:${a}`, kind, Math.max(a, s - 6), Math.min(b, s + 60), 1, d, y));
    };
    run((q) => roped(plan, q), ROPE.STEP, 'rope', 'lamps', ROPE.D, ropeY);
    run((q) => railed(plan, q), RAIL.STEP, 'rail', 'bridge', RAIL.D - 0.15, () => RAIL.Y + 0.05);
    return out;
  }
}
