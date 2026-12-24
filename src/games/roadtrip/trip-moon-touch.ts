// On the moon: what the hand meets. The lines it can follow (the ramp's rail, the cable from post to post, the
// town's rail, the soft bank of dust), the things in reach (glass lamps that come on at a touch and light their
// neighbours, stones that float off, crystals that ring), and the dust that streams from fingers and wheels.
import * as THREE from 'three';
import type { DecorCtx } from './decor';
import type { CarView } from './land';
import type { Track } from './track';
import { REF_W, REF_H } from './paint';
import { env } from './env';
import { inWindow } from './sight';
import { TripHand } from './trip-hand';
import { moment, rideName, rideWord } from './moments';
import { MOON_U } from './trip-moon-mat';
import { NEVER, type Dust } from './trip-moon-life';
import type { Piece, Thing } from './trip-moon-piece';
import { DOWN, type MoonPlan } from './trip-moon-plan';
import { RAIL as RAMP_RAIL } from './trip-moon-way';
import { CABLE, cableY } from './trip-moon-plain';
import { RAIL } from './trip-moon-town';

const LABEL = { lamp: 'cable lamp', stone: 'floating stone', crystal: 'crystal' } as const;
export type Touched = keyof typeof LABEL;
/** The dust bank: where the fingers go through it. */
const BANK = { D: 4.95, Y: 0.93 };

export class MoonTouch extends TripHand {
  private quiet = 0;
  private touched = new Set<Thing>();
  private aimY: number | null = null;
  private v = new THREE.Vector3();
  private e = new THREE.Vector3();
  private ring = 0;
  private spill = 0;
  private wheel = 0;
  /** Called when a thing is touched (its sound). */
  onTouch: (k: Touched, pan: number, n: number) => void = () => {};
  /** Called as the cable's lamps come on, one after another. */
  onLight: (delay: number, n: number) => void = () => {};
  /** Things touched so far, by kind, and lamps lit (for the tests). */
  readonly count: Record<Touched, number> & { lit: number } = { lamp: 0, stone: 0, crystal: 0, lit: 0 };
  /** Where the fingertips are in the scene (m; the car at 0), or null while the hand is in. */
  finger: THREE.Vector3 | null = null;
  constructor(c: DecorCtx, private plan: MoonPlan, private near: (s: number) => Piece[], private pieces: () => Iterable<Piece>, private dust: Dust) {
    super(c);
  }
  aim(): number | null {
    return this.aimY;
  }

  update(dt: number, t: number, car: CarView, space: number, lift: number): void {
    if (this.look(dt)) {
      const { kind } = this.plan.part(car.s);
      const ramp = car.s < DOWN + 30;
      rideWord.lamps = 'lamp cable';
      rideWord.bridge = ramp ? 'ramp rail' : kind === 'town' ? 'town rail' : 'bank of dust';
      rideName.lamps = 'Lamp lighter';
      rideName.bridge = ramp ? 'Up the ramp' : 'Moon glider';
      rideName.bridges = 'Follow the rails and dust banks';
      this.finger = null;
      if (this.tip) {
        const cam = this.c.car.camera;
        cam.getWorldPosition(this.e);
        this.v.set((this.tip[0] / REF_W) * 2 - 1, 1 - (this.tip[1] / REF_H) * 2, 0.5).unproject(cam).sub(this.e).normalize();
        this.finger = this.v.multiplyScalar(0.95).add(this.e);
      }
    }
    for (const r of MOON_U.uRing.value) r.y += dt;
    if (space > 0.9 && car.s > DOWN) this.throwUp(dt, t, car, lift);
    this.reach(dt, t, car);
  }

  /** Dust from under the wheels, in clean arcs that come straight down; and from the fingers in the soft bank. */
  private throwUp(dt: number, t: number, car: CarView, lift: number): void {
    const o = this.c.world.position, fx = Math.cos(car.h), fz = Math.sin(car.h), R = this.c.route;
    const floor = R.roadY(car.s);
    // (More as it comes down off a crest; none while it is in the air.)
    this.wheel += dt * Math.min(26, car.speed * 2) * (lift > 0.04 ? 0 : 1);
    for (; this.wheel > 1; this.wheel--) {
      const side = Math.random() < 0.75 ? 1 : -1, back = Math.random() < 0.7 ? -1.35 : 1.35;
      const x = fx * back - fz * side * 0.85 + (Math.random() - 0.5) * 0.2, z = fz * back + fx * side * 0.85 + (Math.random() - 0.5) * 0.2;
      const v = car.speed * (0.12 + 0.3 * Math.random()), out = side * (0.5 + 1.3 * Math.random());
      this.dust.go(t, x - o.x, floor + 0.05, z - o.z, fx * v - fz * out, 0.5 + 1.5 * Math.random(), fz * v + fx * out, floor + 0.01, 0.01 + 0.026 * Math.random() ** 3, 0.8 + 0.3 * Math.random());
    }
    const f = this.finger, b = f && this.following.startsWith('moon:dust') ? this.plan.bank(car.s + 3) : 0;
    if (f && b > 0.4) {
      this.spill += dt * Math.min(250, car.speed * 21);
      for (; this.spill > 1; this.spill--) {
        // A fan of it off the fingertips, up and out, and down again behind.
        const v = car.speed * (0.45 + 0.4 * Math.random()), out = 0.5 * Math.random() - 0.25, k = 1.12 + 0.3 * Math.random();
        this.dust.go(t, f.x * k - o.x + (Math.random() - 0.5) * 0.2, f.y - o.y + (Math.random() - 0.5) * 0.08, f.z * k - o.z + (Math.random() - 0.5) * 0.2, fx * v - fz * out, 0.3 + 1.6 * Math.random() ** 1.5, fz * v + fx * out, floor + 0.35, 0.005 + 0.016 * Math.random() ** 4, 0.6 + 0.5 * Math.random());
      }
    }
  }

  private reach(dt: number, t: number, car: CarView): void {
    this.quiet -= dt;
    this.aimY = null;
    if (!this.tip) return;
    let best = Infinity;
    const o = this.c.world.position;
    for (const p of this.near(car.s))
      for (const q of p.things) {
        const ahead = q.s - car.s;
        if (ahead < -4 || ahead > 16 || this.touched.has(q)) continue;
        const at = this.screen(q.x, q.y, q.z);
        if (!at || !inWindow(at[0], at[1])) continue;
        const dx = this.tip[0] - at[0], dy = at[1] - this.tip[1];
        if (dx > -30 && dx < 420 && dx < best && q.kind !== 'lamp') {
          best = dx;
          this.aimY = 1 - (Math.min(430, Math.max(210, at[1] - 4)) / REF_H) * 2;
        }
        // (A hand on the cable brushes its lamps; a tall crystal is met anywhere along it.)
        const on = q.kind === 'lamp' && this.following.startsWith('moon:cable');
        if (Math.abs(dx) > (q.kind === 'crystal' ? 60 : 66) || (!on && Math.abs(dy) > (q.kind === 'crystal' ? 150 : 95))) continue;
        this.touched.add(q);
        this.hit(q.kind as Touched, at, q);
        if (q.kind === 'crystal') this.chime(q);
        else if (q.kind === 'lamp') this.light(t, q);
        else if (q.kind === 'stone') {
          const g = p.stones!.geometry.getAttribute('iGo') as THREE.BufferAttribute;
          const fx = Math.cos(car.h), fz = Math.sin(car.h), v = car.speed * 0.72 + 0.6, out = 0.9 + Math.random();
          g.setXYZW(q.n, fx * v - fz * out, 0.45 + 0.35 * Math.random(), fz * v + fx * out, t);
          g.needsUpdate = true;
          for (let i = 0; i < 8; i++) this.dust.go(t, q.x, q.y, q.z, fx * v * 0.7 + (Math.random() - 0.5), Math.random(), fz * v * 0.7 + (Math.random() - 0.5), q.y - 1.3, 0.008 + 0.012 * Math.random());
        }
      }
    if (this.touched.size > 500) this.touched.clear();
    void o;
  }
  /** A crystal answers: a wave of light runs out from it along the canyon. */
  chime(q: { s: number }): void {
    MOON_U.uRing.value[this.ring].set(q.s, 0, 1);
    this.ring = (this.ring + 1) % 3;
  }
  /** A lamp on the cable comes on, and one after another those on either side of it. */
  private light(t: number, q: Thing): void {
    for (const p of this.pieces()) {
      if (!p.lampsOn || p.s1 < q.s - 60 || p.s0 > q.s + 110) continue;
      const g = p.lampsOn.geometry.getAttribute('iGo') as THREE.BufferAttribute;
      p.buds.forEach((b, i) => {
        const far = b.s - q.s, when = t + Math.abs(far) / 22;
        if (far < -60 || far > 110 || g.getW(i) <= when) return;
        if (g.getW(i) >= NEVER) (this.count.lit++, Math.abs(far) < 60 && this.onLight(when - t, i));
        g.setW(i, when);
        g.needsUpdate = true;
      });
    }
  }
  private hit(k: Touched, at: [number, number], w: Thing): void {
    this.count[k]++;
    this.onTouch(k, (at[0] / REF_W) * 2 - 1, w.n);
    // (Each one answers; only now and then is it said and counted.)
    if (this.quiet > 0 || env.window > 0.3) return void moment({ label: '', pts: 0, x: w.x, y: w.y, z: w.z });
    this.quiet = k === 'lamp' ? 9 : 4;
    moment({ label: LABEL[k], pts: 1.5, x: w.x, y: w.y, z: w.z, ease: 0 });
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
      if (b > a) out.push(this.line(`moon:${id}:${a}`, kind, Math.max(a, s - 6), Math.min(b, s + 60), 1, d, y));
    };
    if (s < DOWN + 20) run((q) => q >= RAMP_RAIL.from && q <= RAMP_RAIL.to, RAMP_RAIL.STEP, 'ramp', 'bridge', RAMP_RAIL.D - 0.1, () => RAMP_RAIL.Y + 0.05);
    if (s < DOWN - 60) return out;
    run((q) => plan.along(q) === 'cable', CABLE.STEP, 'cable', 'lamps', CABLE.D, cableY);
    run((q) => plan.along(q) === 'rail', 4, 'rail', 'bridge', RAIL.D - 0.1, () => RAIL.Y + 0.05);
    run((q) => plan.along(q) === 'dust' && plan.bank(q) > 0.95, 4, 'dust', 'bridge', BANK.D, () => BANK.Y);
    return out;
  }
}
