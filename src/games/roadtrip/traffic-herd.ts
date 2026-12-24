// A herd crossing the road: the same 3D animals the fields have (beast-mesh.ts) walk
// from the pasture on the passenger side across both lanes to the far field, facing
// the way they go, hooves stepping on the tarmac. (No farmer: no people close to the car.)
// The car waits until the last one is off the road.
import * as THREE from 'three';
import { RNG } from '../../engine/rng';
import type { Route } from './route';
import { PGeo, SK } from './traffic-geo';
import { person } from './traffic-veh';
import { Beast } from './beast-pose';
import { SPECS } from './beast-geo';

/** How often a farmer walks behind the herd: never, as people this close to the car break the scene (the draw is kept so herds roll the same). */
const FARMER_CHANCE = 0;
import { BeastMesh, BREED_ROW, Species, FarmBreed } from './beast-mesh';

const herdEye = new THREE.Vector3();
const SPEED: Record<Species, number> = { cow: 1.15, horse: 1.5, sheep: 1.05, lamb: 1.2, goat: 1.2 };

interface Walker {
  breed: FarmBreed;
  sp: Species;
  scale: number;
  /** Position in road coordinates. */
  s: number;
  d: number;
  v: number;
  walked: number;
  delay: number;
  /** Lateral wobble phase. */
  ph: number;
  b: Beast;
  seed: number;
}

export class Herd {
  readonly group = new THREE.Group();
  private walkers: Walker[] = [];
  private meshes = new Map<string, BeastMesh>();
  private farmer: THREE.Mesh | null = null;
  private farmerS = 0;
  private farmerD = 0;
  private farmerDelay = 0;
  started = false;
  /** Every animal across (and the farmer): the road is free. */
  done = false;
  private t = 0;

  constructor(private route: Route, readonly s: number, biome: string, rng: RNG) {
    const kinds: [Species, FarmBreed[]][] =
      biome === 'meadow'
        ? [['sheep', ['sheep']], ['goat', ['goat', 'pied']]]
        : biome === 'mountain'
          ? [['goat', ['goat', 'pied']], ['sheep', ['sheep']]]
          : biome === 'prairie'
            ? [['horse', ['bay', 'chestnut', 'grey', 'palomino']], ['cow', ['hereford', 'holstein', 'angus']]]
            : [['cow', ['holstein', 'jersey', 'hereford']], ['cow', ['hereford', 'jersey', 'belted']], ['horse', ['bay', 'chestnut', 'grey', 'black']]];
    const [sp, breeds] = rng.pick(kinds);
    const n = sp === 'horse' ? rng.int(2, 4) : rng.int(4, 8);
    let delay = 0;
    for (let i = 0; i < n; i++) {
      const lamb = sp === 'sheep' && i > 0 && rng.chance(0.25);
      const asp: Species = lamb ? 'lamb' : sp;
      const seed = rng.next();
      const b = new Beast(SPECS[asp], seed);
      this.walkers.push({
        breed: lamb ? 'lamb' : rng.pick(breeds),
        sp: asp,
        scale: lamb ? rng.range(0.8, 0.95) : rng.range(0.9, 1.08),
        s: s + rng.range(-6, 7),
        d: 9 + rng.range(0, 3) - delay * 0.4,
        v: SPEED[asp] * rng.range(0.85, 1.1),
        walked: rng.range(0, 3),
        delay,
        ph: rng.range(0, 6),
        b,
        seed,
      });
      b.scale = this.walkers[this.walkers.length - 1].scale;
      delay += rng.range(0.2, 1.6);
    }
    const count = new Map<string, number>();
    for (const w of this.walkers) count.set(w.sp, (count.get(w.sp) ?? 0) + 1);
    for (const [k, n] of count) {
      const m = new BeastMesh(k, n);
      this.meshes.set(k, m);
      this.group.add(m.group);
    }
    // Where each stands to begin with (facing across the road).
    const w0 = { x: 0, z: 0 };
    for (const a of this.walkers) {
      route.worldOf(a.s, a.d, w0);
      a.b.place(w0.x, route.ground(w0.x, w0.z), w0.z, route.at(a.s).h - Math.PI / 2);
    }
    if (rng.chance(FARMER_CHANCE)) {
      const g = new PGeo();
      person(g, 0, 0, rng.pick([0x3a5a8a, 0x8a3a30, 0x4a6a40]), rng.pick([0xc8b070, 0x6a4a30]), 0);
      // a staff
      g.box(0.18, 0.2, 0, 1.5, 0.28, 0.3, 0x6a4a30, SK.plain);
      this.farmer = g.mesh(true);
      if (this.farmer) {
        this.group.add(this.farmer);
        this.farmerS = s + rng.range(-1, 3);
        this.farmerD = 12;
        this.farmerDelay = delay + 1.5;
      }
    }
  }

  /** Whether any animal (or the farmer) is on the road or about to step on it. */
  get blocking(): boolean {
    if (!this.started || this.done) return false;
    for (const w of this.walkers) if (w.d > -7 && w.d < 7) return true;
    if (this.farmer && this.farmerD > -7 && this.farmerD < 7) return true;
    return false;
  }

  /** From setting off until the last one is off the road: nobody drives through where they go. */
  get crossing(): boolean {
    if (!this.started || this.done) return false;
    for (const w of this.walkers) if (w.d > -7) return true;
    return !!this.farmer && this.farmerD > -7;
  }

  /** The animals are close to the road: still on their way. */
  get active(): boolean {
    return this.started && !this.done;
  }

  update(dt: number, car: { x: number; z: number }): void {
    this.t += dt;
    const R = this.route;
    const w = { x: 0, z: 0 };
    let across = 0;
    // The ground under a hoof: the road's surface on the road, the verge beyond.
    const ground = (x: number, z: number) => {
      const q = R.near(x, z);
      return Math.abs(q.d) < 4.4 ? R.roadY(q.s) + 0.03 : R.ground(x, z);
    };
    for (const m of this.meshes.values()) m.begin();
    for (const a of this.walkers) {
      if (this.started && this.t > a.delay) {
        // Walk across (the far lane and the verge beyond), drifting a little along the road.
        if (a.d > -12) {
          const step = a.v * dt;
          a.d -= step;
          a.walked += step;
          a.s += Math.sin(this.t * 0.7 + a.ph) * 0.05 * dt;
        }
      }
      if (a.d <= -12) across++;
      const h = R.at(a.s).h;
      R.worldOf(a.s, a.d, w);
      const b = a.b;
      b.x = w.x;
      b.z = w.z;
      b.y = a.d < 4.4 && a.d > -6 ? R.roadY(a.s) + 0.03 : R.ground(w.x, w.z);
      // Facing the way it's going (across the road: toward -d).
      b.heading = h - Math.PI / 2;
      // Waiting at the verge, they look at the car; across, they put their heads down to graze.
      const waiting = !this.started || this.t <= a.delay;
      b.look = waiting && Math.hypot(w.x - car.x, w.z - car.z) < 60 ? herdEye.set(car.x, b.y + 1.2, car.z) : null;
      b.graze = a.d <= -12 ? 1 : 0;
      b.update(dt, ground, 0.25);
      this.meshes.get(a.sp)?.add(b, BREED_ROW[a.breed] ?? 0, a.seed);
    }
    for (const m of this.meshes.values()) m.end();
    // The farmer comes last.
    if (this.farmer) {
      if (this.started && this.t > this.farmerDelay && this.farmerD > -12) this.farmerD -= 1.3 * dt;
      R.worldOf(this.farmerS, this.farmerD, w);
      const h = R.at(this.farmerS).h;
      this.farmer.position.set(w.x, R.roadY(this.farmerS) + 0.03, w.z);
      // Facing across the road.
      this.farmer.rotation.y = -(h - Math.PI / 2);
      this.farmer.visible = true;
    }
    this.done = across === this.walkers.length && (!this.farmer || this.farmerD <= -12);
  }

  dispose(): void {
    this.group.removeFromParent();
    this.farmer?.geometry.dispose();
    // (The animals' materials are kept: their program is shared with every other animal.)
    for (const m of this.meshes.values()) {
      m.mesh.dispose();
      m.shadow.dispose();
    }
  }
}
