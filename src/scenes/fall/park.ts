// What the park's layout tells its characters: where the path runs, where the
// benches, ponds and trees are.
//
// Two levels. `Park` is the whole endless park and holds things that are
// FUNCTIONS of world position: the gravel paths (lanes that meander forever
// along x) and the weather. (Hills need nothing here: the engine's terrain
// bends every vertex in the shaders, so everything is placed at y = 0.) Any chunk can ask "where
// does the path cross me?" without knowing about other chunks, and
// neighbouring chunks always agree, so the path joins up seamlessly.
// `Plot` is one chunk's share: its benches, ponds, trees. Plots hang off the
// chunk's World in a WeakMap, so they are freed with the chunk.
import * as THREE from 'three';
import { RNG, Noise2D, fbm } from '../../engine/rng';
import type { World, Place, Activity, Obstacle } from '../../engine/world';
import type { Walker, Figure } from '../../engine/actors';
import type { Lake } from './water';

/** Distance between parallel path lanes (z). */
export const LANE = 64;
export const PATH_W = 3.2;

export interface Seat {
  x: number;
  z: number;
  /** Facing angle (rotation.y) of someone sitting there. */
  rot: number;
  /** Who's sitting there. The seat is free again once they're done or sent away. */
  by: Act | null;
}
export interface TreeSpot {
  x: number;
  z: number;
  h: number;
  /** Crown radius, roughly. */
  r: number;
  colors: readonly number[];
}
type P = { x: number; z: number };

/** The leaves in the air (weather.ts): activities fling and rake them. */
export interface LeafFlow {
  /** Throw n leaves up from a point; they tumble down and land as pixels. */
  fling(x: number, y: number, z: number, n: number, power: number, colors: readonly number[]): void;
  /** Take the leaves off a small patch of lawn (into a rake's pile). */
  clear(x: number, z: number, r: number): void;
}

/**
 * An activity that has a beginning, middle and end. The engine sets `ending`
 * when it wants the activity to wrap up; the activity sets `done` once it has
 * reached a natural stopping point (everyone standing, nothing in mid-air),
 * and the engine then walks its people away.
 */
export type Act = Activity & { ending?: boolean; done?: boolean };

export class Park {
  /** Is it drizzling today? */
  rain = false;
  /** The lake field (water.ts), made by the first chunk built. */
  water: Lake | null = null;
  /** The leaves in the air; set by the scene. */
  leaves: LeafFlow | null = null;
  /** Everyone on foot, as of last frame (double-buffered, rebuilt every frame). */
  people: P[] = [];
  private next: P[] = [];

  constructor(readonly noise: Noise2D, readonly off: number) {}

  /** Centre line of lane k at x: a slow fractal wobble, different per lane. */
  laneZ(k: number, x: number): number {
    return this.off + k * LANE + (fbm(this.noise, x / 46 + 50, k * 7.3 + 3, 3) - 0.5) * 34;
  }
  /** Slope dz/dx of lane k (walking direction, bench angles). */
  laneSlope(k: number, x: number): number {
    return this.laneZ(k, x + 0.5) - this.laneZ(k, x - 0.5);
  }
  nearestLane(z: number): number {
    return Math.round((z - this.off) / LANE);
  }
  /** Distance to the nearest lane's centre line (vertical gap, corrected for slope). */
  laneDist(x: number, z: number): number {
    const k = this.nearestLane(z);
    const s = this.laneSlope(k, x);
    return Math.abs(z - this.laneZ(k, x)) / Math.sqrt(1 + s * s);
  }
  /** Walkers call this every frame so others can give way to them. */
  note(p: P): void {
    this.next.push(p);
  }
  /** Once per frame: last frame's list becomes the one everyone reads. */
  flip(): void {
    const t = this.people;
    this.people = this.next;
    this.next = t;
    this.next.length = 0;
  }
}

export class Plot {
  readonly trees: TreeSpot[] = [];
  readonly seats: Seat[] = [];
  readonly tables: Seat[] = [];
  readonly ponds: Place[] = [];
  /** Short side paths from a lane to a landmark: [x0, z0, x1, z1]. */
  readonly spurs: number[][] = [];
  /** The swing set's obstacle, so kids walking up to it may step inside. */
  swingBlock: Obstacle | null = null;
  /** Swing seats hanging from this chunk's swing set (play.ts builds them). */
  readonly swingSeats: { pivot: THREE.Object3D; busy: boolean }[] = [];
  /** Lane points inside this chunk, where path walkers can start. */
  readonly lanes: { k: number; x: number }[] = [];

  constructor(readonly park: Park) {}

  /** Distance from (x, z) to the nearest path (lane or spur). */
  pathDist(x: number, z: number): number {
    let d = this.park.laneDist(x, z);
    for (const [x0, z0, x1, z1] of this.spurs) {
      const dx = x1 - x0;
      const dz = z1 - z0;
      const u = Math.max(0, Math.min(1, ((x - x0) * dx + (z - z0) * dz) / (dx * dx + dz * dz)));
      d = Math.min(d, Math.hypot(x - x0 - dx * u, z - z0 - dz * u));
    }
    return d;
  }
  onPath(x: number, z: number): boolean {
    return this.pathDist(x, z) < PATH_W / 2;
  }
  inPond(x: number, z: number, grow = 1): boolean {
    if (this.park.water?.near(x, z, 0.8 * grow)) return true;
    for (const p of this.ponds) {
      const dx = (x - p.x) / (p.rx * grow);
      const dz = (z - p.z) / (p.rz * grow);
      if (dx * dx + dz * dz < 1) return true;
    }
    return false;
  }
  nearestTree(x: number, z: number, maxD = 30): TreeSpot | null {
    let best: TreeSpot | null = null;
    let bd = maxD;
    for (const t of this.trees) {
      const d = Math.hypot(t.x - x, t.z - z);
      if (d < bd) {
        bd = d;
        best = t;
      }
    }
    return best;
  }
  freeSeat(list: Seat[], rng: RNG): Seat | null {
    const open = list.filter((s) => !s.by || s.by.done || s.by.retired);
    return open.length ? open[rng.int(0, open.length - 1)] : null;
  }
}

const plots = new WeakMap<World, Plot>();
export const plotOf = (w: World): Plot => plots.get(w)!;
export const setPlot = (w: World, p: Plot) => plots.set(w, p);

/** A free spot in this chunk that is also off the path and out of the water. */
export function spotOff(w: World, r: number, rng: RNG, inset = 2): P | null {
  const plot = plotOf(w);
  for (let i = 0; i < 20; i++) {
    const p = w.spot(r, rng, inset);
    if (p && plot.pathDist(p.x, p.z) > PATH_W / 2 + r + 0.4 && !plot.inPond(p.x, p.z, 1.3)) return p;
  }
  return null;
}

/** Footsteps crunch on leaves and grit on gravel: switch a Walker's sound by surface. */
export function stepSound(w: World, walker: Walker): void {
  walker.o.sfx = plotOf(w).onPath(walker.x, walker.z) ? 'stone' : 'leaf';
}

/** Sit a figure down: thighs forward, hips at `seatY`. Returns the y to place the group at. */
export function sit(f: Figure, seatY: number): number {
  f.legL.rotation.x = f.legR.rotation.x = -Math.PI / 2;
  f.torso.rotation.x = 0;
  f.torso.position.y = 0.8;
  return seatY - 0.7 * f.group.scale.y;
}

// ---- Walking along the path ------------------------------------------------------

/**
 * Moves a figure (or any object, e.g. a bicycle) along a lane of the path,
 * keeping to its right so people pass each other, slowing when someone is
 * just ahead, and turning back once it has gone `range` past its start: off
 * screen, so you see people come and go.
 */
export class PathWalker {
  dir: number;
  /** Distance along the lane (its x); `x`, `z` are where the figure actually is. */
  u: number;
  x = 0;
  z = 0;
  hx = 1;
  hz = 0;
  /** Distance walked: drive leg swing, wheels, footsteps from it. */
  walked = 0;
  waiting = false;
  /** How many times it has turned back (it turns back off screen). */
  turns = 0;
  /** True while someone ahead is making us slow down (cyclists ring their bell). */
  slowed = false;
  private start: number;
  private steps = 0;
  private wait = 0;
  readonly obj: THREE.Object3D;
  private park: Park;

  constructor(
    readonly w: World,
    readonly fig: Figure | null,
    obj: THREE.Object3D | null,
    readonly lane: number,
    u: number,
    public speed: number,
    readonly o: { stride?: number; side?: number; range?: number; sfx?: boolean; dir?: number } = {},
  ) {
    this.u = this.start = u;
    this.dir = o.dir ?? (w.rng.chance(0.5) ? 1 : -1);
    this.obj = fig ? fig.group : obj!;
    this.park = plotOf(w).park;
    w.scene.add(this.obj);
    this.update(0);
  }

  update(dt: number): void {
    const park = this.park;
    park.note(this);
    this.waiting = this.wait > 0;
    if (this.wait > 0) {
      this.wait -= dt;
      if (this.fig) this.fig.legL.rotation.x = this.fig.legR.rotation.x = this.fig.armL.rotation.x = this.fig.armR.rotation.x = 0;
      return;
    }
    // Give way: someone a little ahead on our side slows us right down.
    let v = this.speed;
    this.slowed = false;
    for (const p of park.people) {
      if (p === this) continue;
      const ax = (p.x - this.x) * this.hx + (p.z - this.z) * this.hz;
      const side = (p.x - this.x) * -this.hz + (p.z - this.z) * this.hx;
      if (ax > 0.4 && ax < 2.6 && Math.abs(side) < 1) {
        v *= 0.25;
        this.slowed = true;
      }
    }
    const s = park.laneSlope(this.lane, this.u);
    const nl = Math.sqrt(1 + s * s);
    this.u += (this.dir * v * dt) / nl;
    if ((this.u - this.start) * this.dir > (this.o.range ?? 60)) {
      this.dir = -this.dir;
      this.turns++;
      this.start = this.u;
      this.wait = 2 + this.w.rng.next() * 6;
      this.o.range = 120;
    }
    this.hx = this.dir / nl;
    this.hz = (s * this.dir) / nl;
    // Keep right: (-hz, hx) points to the walker's right hand.
    const side = this.o.side ?? 0.75;
    this.x = this.u - this.hz * side;
    this.z = park.laneZ(this.lane, this.u) + this.hx * side;
    this.w.moved(v * dt);
    this.walked += v * dt;
    this.w.cam.place(this.obj, this.x, this.z);
    this.obj.rotation.y = Math.atan2(this.hx, this.hz);
    if (!this.fig) return;
    const phase = (this.walked / (this.o.stride ?? 0.6)) * Math.PI;
    const a = Math.sin(phase) * 0.7;
    this.fig.legL.rotation.x = a;
    this.fig.legR.rotation.x = -a;
    this.fig.armL.rotation.x = -a * 0.8;
    this.fig.armR.rotation.x = a * 0.8;
    const n = Math.floor(phase / Math.PI);
    if (n !== this.steps) {
      this.steps = n;
      if (this.o.sfx !== false) this.w.sound('stone', this.x, this.z);
    }
  }
}
