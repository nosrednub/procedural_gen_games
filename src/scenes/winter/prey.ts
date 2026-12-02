// A small creature (a vole) with a hole in the snow: the stimulus and the prey for the fox and the owl.
// It comes out of its hole, scurries about nearby, and either dashes back down it
// (escapes) or is picked up (`grab`) and carried off by whoever caught it. Never
// conjured and never vanishing in view: it only ever goes into its hole.
import * as THREE from 'three';
import { box } from '../../engine/kit';
import type { World } from '../../engine/world';
import type { RNG } from '../../engine/rng';

const TAU = Math.PI * 2;
const FUR = 0x7c6a58;

export class Vole {
  readonly g = new THREE.Group();
  readonly hole: THREE.Mesh;
  x: number;
  z: number;
  hx = 0;
  hz = 1;
  /** home: down the hole; up: out and foraging; bolt: dashing for the hole; held: in a mouth or talons. */
  state: 'home' | 'up' | 'bolt' | 'held' = 'home';
  private depth = 1; // 1 = fully in the hole, 0 = out
  private wait = 0;
  private tx: number;
  private tz: number;
  private moving = false;
  private ph = 0;
  private dist = 0;

  constructor(private readonly w: World, private readonly rng: RNG, readonly hx0: number, readonly hz0: number) {
    this.x = this.tx = hx0;
    this.z = this.tz = hz0;
    this.hole = box(0.4, 0.02, 0.4, 0x2c2832, hx0, 0.01, hz0, w.scene);
    this.hole.castShadow = false;
    box(0.12, 0.11, 0.24, FUR, 0, 0.03, 0, this.g);
    box(0.09, 0.09, 0.1, FUR, 0, 0.07, 0.15, this.g);
    box(0.04, 0.05, 0.03, 0xd8a8a0, -0.04, 0.15, 0.13, this.g);
    box(0.04, 0.05, 0.03, 0xd8a8a0, 0.04, 0.15, 0.13, this.g);
    box(0.03, 0.03, 0.2, 0xd8a8a0, 0, 0.06, -0.2, this.g);
    this.g.visible = false;
    w.scene.add(this.g);
    this.place();
  }

  get up(): boolean {
    return this.state === 'up';
  }
  get safe(): boolean {
    return this.state === 'home';
  }
  get held(): boolean {
    return this.state === 'held';
  }

  private place(): void {
    const y = -0.2 * this.depth + (this.moving ? Math.abs(Math.sin(this.ph)) * 0.05 : 0);
    this.w.cam.place(this.g, this.x, this.z, y);
    this.g.rotation.y = Math.atan2(this.hx, this.hz);
  }

  /** Climb out of the hole (call every frame until `up`). */
  emerge(dt: number): void {
    if (this.state !== 'home') return;
    this.g.visible = true;
    this.depth = Math.max(0, this.depth - dt / 0.5);
    this.place();
    if (this.depth <= 0) {
      this.state = 'up';
      this.wait = this.rng.range(0.3, 1);
    }
  }

  /** Scurry about within `r` of the hole, with pauses to look round and tiny prints. */
  forage(dt: number, r = 1.6): void {
    if (this.state !== 'up') return;
    this.step(dt, 1.3, () => {
      if ((this.wait -= dt) > 0) return;
      const a = this.rng.range(0, TAU);
      const d = this.rng.range(0.4, 0.9);
      let nx = this.x + Math.cos(a) * d;
      let nz = this.z + Math.sin(a) * d;
      if (Math.hypot(nx - this.hx0, nz - this.hz0) > r) {
        nx = this.hx0 + (nx - this.hx0) * 0.4;
        nz = this.hz0 + (nz - this.hz0) * 0.4;
      }
      this.tx = nx;
      this.tz = nz;
      this.moving = true;
      this.wait = this.rng.range(0.4, 1.4);
    });
  }

  /** Freeze where it is (caught unawares). */
  freeze(): void {
    this.moving = false;
    this.tx = this.x;
    this.tz = this.z;
    this.place();
  }

  /** Dash for the hole; true once it has gone down it. */
  bolt(dt: number): boolean {
    if (this.state === 'home') return true;
    if (this.state === 'held') return false;
    this.state = 'bolt';
    this.tx = this.hx0;
    this.tz = this.hz0;
    this.moving = true;
    const dx = this.tx - this.x;
    const dz = this.tz - this.z;
    const d = Math.hypot(dx, dz);
    if (d > 0.08) {
      this.hx = dx / d;
      this.hz = dz / d;
      const s = Math.min(d, 4.2 * dt);
      this.x += this.hx * s;
      this.z += this.hz * s;
      this.advance(s);
    } else {
      this.depth = Math.min(1, this.depth + dt / 0.22);
      if (this.depth >= 1) {
        this.state = 'home';
        this.g.visible = false;
        this.moving = false;
        this.wait = this.rng.range(4, 9);
      }
    }
    this.place();
    return this.state === 'home';
  }

  /** Picked up: it rides in the catcher's mouth or talons from now on. */
  grab(parent: THREE.Object3D, x: number, y: number, z: number, yaw = 0): void {
    this.state = 'held';
    this.moving = false;
    this.depth = 0;
    parent.add(this.g);
    this.g.visible = true;
    this.g.position.set(x, y, z);
    this.g.rotation.set(0, yaw, 0);
  }

  private advance(s: number): void {
    this.ph += s * 22;
    this.dist += s;
    if (this.dist > 0.28) {
      this.dist = 0;
      this.w.stamp(this.x, this.z, 0.3);
    }
  }

  private step(dt: number, speed: number, pick: () => void): void {
    if (!this.moving) pick();
    if (this.moving) {
      const dx = this.tx - this.x;
      const dz = this.tz - this.z;
      const d = Math.hypot(dx, dz);
      if (d < 0.04) this.moving = false;
      else {
        this.hx = dx / d;
        this.hz = dz / d;
        const s = Math.min(d, speed * dt);
        this.x += this.hx * s;
        this.z += this.hz * s;
        this.advance(s);
      }
    }
    this.place();
  }
}
