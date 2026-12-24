// The ground of a special trip (trips.ts), streamed: the world is built PIECE metres of road at a time, a
// little a frame, the nearest first, well before it comes out of the haze, and let go behind the car. What a
// piece holds is the trip's own business (`make`); this file only knows when one is wanted, whether it is in
// the picture, and how to put what moves in it where it is now.
import * as THREE from 'three';
import type { CarView } from './land';
import type { Ground } from './trips';
import type { Mover, RoadPiece, Pose } from './trip-piece';
import { PIECE } from './trip-piece';

export interface Built<P extends RoadPiece> {
  piece: P;
  root: THREE.Group;
  sphere: THREE.Sphere;
  /** Its moving things: each one's meshes (and their twins in the water). */
  movers: { m: Mover; meshes: THREE.Mesh[] }[];
}
export interface StreamOpts {
  name: string;
  /** How far along the road the world is built: ahead, behind, and behind when it can be seen (from outside the car). */
  ahead: number;
  behind: number;
  behindWide: number;
}

export abstract class TripStream<P extends RoadPiece> implements Ground {
  readonly root = new THREE.Group();
  wide = false;
  /** How far off (m) anything can still be told from the haze: whole pieces beyond it aren't drawn. */
  reach = Infinity;
  private built = new Map<number, Built<P>>();
  private job: { i: number; g: Generator<void, Built<P>, void> } | null = null;
  private queued = 0;
  private frustum = new THREE.Frustum();
  private m = new THREE.Matrix4();
  private ball = new THREE.Sphere();
  constructor(private o: StreamOpts) {
    this.root.name = o.name;
  }
  /** Build piece i; it may stop for breath anywhere (`yield`). */
  protected abstract make(i: number): Generator<void, Built<P>, void>;
  /** Piece i has been let go: forget what was kept for it. */
  protected forget(_i: number): void {}
  /** The pieces standing now. */
  get pieces(): Iterable<P> {
    return this.each();
  }
  private *each(): Generator<P> {
    for (const b of this.built.values()) yield b.piece;
  }
  get counts() {
    return { near: this.built.size, far: 0, queued: this.queued };
  }
  get settled(): boolean {
    return this.queued === 0 && !this.job;
  }
  /** How many pieces close by are still to build. */
  behind = 0;

  update(_dt: number, _t: number, car: CarView, budgetMs = 6): void {
    const o = this.o;
    const a = Math.max(0, Math.floor((car.s - (this.wide ? o.behindWide : o.behind)) / PIECE));
    const b = Math.floor((car.s + o.ahead) / PIECE);
    const here = Math.floor(car.s / PIECE);
    for (const [i, q] of this.built)
      if (i > b + 1 || i < Math.min(a, here - 2) - (this.wide ? 1 : 0)) {
        q.root.removeFromParent();
        q.root.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
        this.built.delete(i);
        this.forget(i);
      }
    if (this.job && (this.job.i < a || this.job.i > b)) this.job = null;
    const t0 = performance.now();
    do {
      if (!this.job) {
        // The nearest one missing, ahead before behind.
        let next = -1;
        for (let i = here; i <= b && next < 0; i++) if (!this.built.has(i)) next = i;
        for (let i = here - 1; i >= a && (next < 0 || next > here + 3); i--) if (!this.built.has(i)) (next = i), (i = -1);
        if (next < 0) break;
        this.job = { i: next, g: this.make(next) };
      }
      const r = this.job.g.next();
      if (r.done) {
        this.built.set(this.job.i, r.value);
        this.root.add(r.value.root);
        this.job = null;
      }
    } while (performance.now() - t0 < budgetMs);
    this.queued = 0;
    this.behind = 0;
    for (let i = a; i <= b; i++) if (!this.built.has(i)) (this.queued++, i <= here + 4 && i >= here - 1 && this.behind++);
  }

  /** The pieces round s: the one it is in, and its neighbours. */
  round(s: number): P[] {
    const i = Math.floor(s / PIECE);
    if (i === this.roundI && this.roundN === this.built.size) return this.roundOf;
    this.roundI = i;
    this.roundN = this.built.size;
    this.roundOf = [];
    for (let k = i - 1; k <= i + 1; k++) {
      const b = this.built.get(k);
      if (b) this.roundOf.push(b.piece);
    }
    return this.roundOf;
  }
  private roundI = -9;
  private roundN = -1;
  private roundOf: P[] = [];

  /** Put everything that moves where it is at `t` (only what is in the picture). */
  move(t: number): void {
    const o = this.where;
    for (const q of this.built.values()) {
      if (!q.root.visible || !q.movers.length) continue;
      for (const v of q.movers) {
        o.pitch = o.roll = 0;
        v.m.at(t, o);
        this.mm.makeRotationY(-o.yaw).setPosition(o.x, o.y, o.z);
        if (o.pitch || o.roll) this.mm.multiply(this.tip.makeRotationFromEuler(this.eu.set(o.roll, 0, o.pitch)));
        for (const k of v.meshes) {
          k.matrix.copy(this.mm);
          k.matrixWorldNeedsUpdate = true;
        }
      }
    }
  }
  private where: Required<Pose> = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0 };
  private mm = new THREE.Matrix4();
  private tip = new THREE.Matrix4();
  private eu = new THREE.Euler();

  cull(proj: THREE.Matrix4, camWorld: THREE.Matrix4): void {
    this.frustum.setFromProjectionMatrix(this.m.copy(camWorld).invert().premultiply(proj));
    for (const q of this.built.values()) {
      this.ball.copy(q.sphere).applyMatrix4(q.root.matrixWorld);
      q.root.visible = this.ball.center.length() - this.ball.radius < this.reach && this.frustum.intersectsSphere(this.ball);
    }
  }
}

/** One small triangle of every material given, so all their shaders are compiled behind the title card (decor.ts Warm). */
export function warmOf(mats: THREE.Material[], attributes: readonly string[]): { roots: THREE.Object3D[]; done(): void } {
  const roots = mats.map((m) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3));
    for (const k of attributes) g.setAttribute(k, new THREE.Float32BufferAttribute(new Float32Array(12).fill(0.5), 4));
    return new THREE.Mesh(g, m);
  });
  return { roots, done: () => roots.forEach((r) => (r.removeFromParent(), r.geometry.dispose())) };
}
