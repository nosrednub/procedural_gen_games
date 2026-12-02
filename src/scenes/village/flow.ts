// Flows for the village: things are made from stock and carried, never conjured.
//  - Pile: a counted stack of REAL objects (presents on a sleigh, loaves on a counter,
//    bales of hay). Taking one gives you the object itself to carry; putting one down
//    lays that same object on the stack. The count is a Stock (engine/stock.ts).
//  - Resident: someone who lives behind a door. When something is left on the step they
//    come out, pick it up and take it indoors.
//  - Courier: fetches an item from a Pile, carries it to a doorstep, sets it down for a
//    Resident to take in, and goes back.
//  - post(w): the village post office's pile of letters, fed by the `mail` rounds and
//    emptied by the `mail-sort` bench.
import * as THREE from 'three';
import { Stock } from '../../engine/stock';
import { Walker, arms, bend } from '../../engine/actors';
import type { Activity, Obstacle, World } from '../../engine/world';
import type { RNG } from '../../engine/rng';
import { elfWalker, hold, holdPose, slide } from './props';
import type { DoorPlace } from './region';

const V = new THREE.Vector3();

/** Set a carried (or stacked) object down: into `parent`, at its own scale, where it lies. */
export function lay(obj: THREE.Object3D, parent: THREE.Object3D, x: number, y: number, z: number, ry = 0): void {
  parent.add(obj);
  obj.scale.setScalar(1);
  obj.rotation.set(0, ry, 0);
  obj.position.set(x, y, z);
  obj.visible = true;
}

/** A point `k` steps out from a door (k = 1 is the step where walkers stop). */
export const stepOf = (d: DoorPlace, k = 1) => ({ x: d.x + d.dx * k, z: d.z + d.dz * k });

export interface PileOpts {
  name: string;
  /** Where item i (0 = bottom) lies, in the parent's frame. */
  slot(i: number, out: THREE.Vector3): THREE.Vector3;
  cap: number;
  low?: number;
  /** Add the stack to this object (default: the scene, in world coordinates). */
  parent?: THREE.Object3D;
  /** Register with the world so haulers and stations can find it by name. */
  register?: boolean;
  x?: number;
  z?: number;
}

const PILES = new WeakMap<Stock, Pile>();
/** The Pile that a (registered) Stock counts, so a hauler can lay things on it. */
export const pileOf = (s: Stock): Pile | undefined => PILES.get(s);

/** A counted stack of real objects: `take()` hands you the top one, `put()` lays one on top. */
export class Pile {
  readonly group = new THREE.Group();
  readonly stock: Stock;
  private readonly slotFn: PileOpts['slot'];
  constructor(w: World, o: PileOpts, items: THREE.Object3D[]) {
    this.slotFn = o.slot;
    this.stock = new Stock({ name: o.name, x: o.x ?? 0, z: o.z ?? 0, cap: o.cap, low: o.low, n: items.length });
    items.forEach((it, i) => {
      it.position.copy(o.slot(i, V));
      this.group.add(it);
    });
    (o.parent ?? w.scene).add(this.group);
    PILES.set(this.stock, this);
    if (o.register) {
      // Forget the piles of stations that have packed up.
      for (let i = w.stocks.length - 1; i >= 0; i--) if (w.stocks[i].owner?.retired) w.stocks.splice(i, 1);
      w.addStock(this.stock);
    }
  }
  get n(): number {
    return this.stock.n;
  }
  /** The top item, still lying where it is. */
  peek(): THREE.Object3D | null {
    return this.group.children[this.group.children.length - 1] ?? null;
  }
  take(): THREE.Object3D | null {
    const top = this.peek();
    if (!top || !this.stock.take(1)) return null;
    this.group.remove(top);
    return top;
  }
  put(obj: THREE.Object3D, ry = 0): boolean {
    if (!this.stock.put(1)) return false;
    const p = this.slotFn(this.stock.n - 1, V);
    lay(obj, this.group, p.x, p.y, p.z, ry);
    return true;
  }
}

/** Someone who lives behind a door: comes out for what was left on the step and takes it in. */
export class Resident {
  readonly wk: Walker;
  private st: 0 | 1 | 2 | 3 | 4 = 0; // idle, waiting to come out, coming out, bending, going back in
  private d!: DoorPlace;
  private parcel: THREE.Object3D | null = null;
  private el = 0;
  private delay = 0;
  constructor(readonly w: World, rng: RNG, home?: Obstacle) {
    this.wk = elfWalker(w, rng, 0, 0, { home });
    this.wk.fig.group.visible = false;
  }
  get busy(): boolean {
    return this.st !== 0;
  }
  /** Something was left on `d`'s step: come out for it after a moment. */
  fetch(d: DoorPlace, parcel: THREE.Object3D, delay = 1.6): void {
    this.d = d;
    this.parcel = parcel;
    this.delay = delay;
    this.el = 0;
    this.st = 1;
  }
  update(dt: number, t: number): void {
    if (!this.st) return;
    const { wk, d } = this;
    const fig = wk.fig;
    this.el += dt;
    if (this.st === 1) {
      if (this.el < this.delay) return;
      wk.x = d.x;
      wk.z = d.z;
      fig.group.visible = true;
      wk.face(d.x + d.dx, d.z + d.dz);
      this.w.sound('wood', d.x, d.z);
      this.st = 2;
    } else if (this.st === 2) {
      if (!slide(wk, d.x + d.dx * 0.4, d.z + d.dz * 0.4, dt, t)) return;
      wk.face(d.x + d.dx * 0.95, d.z + d.dz * 0.95);
      this.el = 0;
      this.st = 3;
    } else if (this.st === 3) {
      const k = Math.min(1, this.el / 1.1);
      const bob = Math.sin(k * Math.PI);
      bend(fig, 0.55 * bob, 0.3 * bob);
      arms(fig, -1.0 - 0.3 * bob);
      if (k < 1) return;
      bend(fig, 0);
      if (this.parcel) hold(fig, this.parcel, 0.2, 0.5);
      holdPose(fig);
      this.st = 4;
    } else {
      holdPose(fig);
      if (!slide(wk, d.x, d.z, dt, t)) return;
      // Through the door: what they carry goes indoors with them.
      this.parcel?.removeFromParent();
      this.parcel = null;
      fig.group.visible = false;
      arms(fig, 0);
      this.w.sound('wood', d.x, d.z);
      this.st = 0;
    }
  }
}

/** Lay something on a doorstep and tell a free resident to fetch it. */
export function leaveAt(w: World, d: DoorPlace, obj: THREE.Object3D, residents: Resident[], ry = 0): void {
  lay(obj, w.scene, d.x + d.dx * 0.95, 0, d.z + d.dz * 0.95, ry);
  w.sound('tap', d.x, d.z);
  residents.find((r) => !r.busy)?.fetch(d, obj);
}

export interface CourierOpts {
  /** Where to stand to take an item from the pile (and what to face). */
  loadSpot(): { x: number; z: number };
  loadAt(): { x: number; z: number };
  /** The load is already at hand (a tray carried): skip the walk to it. */
  inHand?: boolean;
}

/**
 * Takes an item from a Pile, carries it to a door, sets it on the step for a Resident
 * and walks back. Reports `busy` until the item has been taken in and the walker is home.
 */
export class Courier {
  private st: 'idle' | 'toLoad' | 'lift' | 'toDoor' | 'lay' | 'back' | 'return' = 'idle';
  private d!: DoorPlace;
  private item: THREE.Object3D | null = null;
  private el = 0;
  constructor(readonly w: World, readonly wk: Walker, readonly pile: Pile, private residents: Resident[], private o: CourierOpts) {}
  get busy(): boolean {
    return this.st !== 'idle' || this.residents.some((r) => r.busy);
  }
  /** The walker is out of the way of its own routine (not walking an errand). */
  get active(): boolean {
    return this.st !== 'idle';
  }
  start(d: DoorPlace): void {
    this.d = d;
    this.el = 0;
    if (this.o.inHand) {
      this.st = 'lift';
    } else {
      this.st = 'toLoad';
      const p = this.o.loadSpot();
      this.wk.goTo(p.x, p.z);
    }
  }
  update(dt: number, t: number): void {
    const { wk } = this;
    const fig = wk.fig;
    void t;
    if (this.st === 'idle') return;
    if (this.st === 'toLoad') {
      if (wk.update(dt)) return;
      this.st = 'lift';
      this.el = 0;
      return;
    }
    if (this.st === 'lift') {
      const a = this.o.loadAt();
      wk.face(a.x, a.z);
      this.el += dt;
      const k = Math.min(1, this.el / 0.9);
      bend(fig, 0.5 * Math.sin(k * Math.PI), 0.3 * Math.sin(k * Math.PI));
      arms(fig, -1.0 - 0.3 * Math.sin(k * Math.PI));
      if (k < 1) return;
      bend(fig, 0);
      this.item = this.pile.take();
      if (!this.item) return void (this.st = 'idle');
      hold(fig, this.item, 0.2, 0.5);
      fig.group.userData.carry = true;
      const s = stepOf(this.d, 1.8);
      wk.goTo(s.x, s.z);
      this.st = 'toDoor';
      return;
    }
    if (this.st === 'toDoor') {
      holdPose(fig);
      if (wk.update(dt)) return;
      const s = stepOf(this.d, 1.8);
      if (Math.hypot(wk.x - s.x, wk.z - s.z) > 2.6) {
        // Couldn't get to the door: take it back where it came from.
        const p = this.o.loadSpot();
        wk.goTo(p.x, p.z);
        this.st = 'return';
        return;
      }
      wk.face(this.d.x, this.d.z);
      this.el = 0;
      this.st = 'lay';
      return;
    }
    if (this.st === 'lay') {
      this.el += dt;
      const k = Math.min(1, this.el / 1.0);
      bend(fig, 0.45 * Math.sin(k * Math.PI), 0.3 * Math.sin(k * Math.PI));
      arms(fig, -1.1 - 0.4 * Math.sin(k * Math.PI));
      if (k < 1) return;
      bend(fig, 0);
      arms(fig, 0);
      fig.group.userData.carry = false;
      if (this.item) leaveAt(this.w, this.d, this.item, this.residents, this.item.rotation.y);
      this.item = null;
      const p = this.o.loadSpot();
      wk.goTo(p.x, p.z);
      this.st = 'back';
      return;
    }
    if (this.st === 'return') {
      holdPose(fig);
      if (wk.update(dt)) return;
      if (this.item) this.pile.put(this.item);
      this.item = null;
      fig.group.userData.carry = false;
      arms(fig, 0);
      this.st = 'idle';
      return;
    }
    // back
    if (!wk.update(dt)) this.st = 'idle';
  }
}

// ---- The post office pile ---------------------------------------------------------------

const posts = new WeakMap<World, Stock>();
/** Letters waiting at the post office to be sorted (fed by the post round, emptied by sorting). */
export function postPile(w: World): Stock {
  let s = posts.get(w);
  if (!s) {
    s = w.addStock(new Stock({ name: 'letters', x: 0, z: 0, cap: 24, n: 7 }));
    posts.set(w, s);
  }
  return s;
}

/** n different items of a list, drawn with the rng. */
export function pickSome<T>(rng: RNG, list: readonly T[], n: number): T[] {
  const rest = [...list];
  const out: T[] = [];
  while (out.length < n && rest.length) out.push(rest.splice(rng.int(0, rest.length - 1), 1)[0]);
  return out;
}

/** Re-export for activities that finish when nothing of theirs is still in motion. */
export const idle = (list: { busy: boolean }[]) => list.every((r) => !r.busy);
export type { Activity };
