// Flows: every moving thing in a scene has a SOURCE and an OUTCOME. A Stock is
// a counted pile you can see (a hopper of toys, a sack, a log basket, presents
// under the tree): things are taken from it and put on it, and its look follows
// its count. Haulers (`haul()`) keep the flows going: they come in through a
// door carrying a load when a stock runs low, carry things off when one fills
// up, or move things from one stock to another. Nothing appears from nowhere,
// nothing vanishes: a stock that is full makes its feeder WAIT, never discard.
import * as THREE from 'three';
import { Walker, Figure, bend, arms } from './actors';
import type { Activity, ActivityDef, Sfx, World } from './world';
import type { RNG } from './rng';

/** Moves something along a little arc from a to b: lifted, carried, set down. Never conjured. */
export class Hop {
  u = -1;
  readonly a = new THREE.Vector3();
  readonly b = new THREE.Vector3();
  constructor(public obj: THREE.Object3D, public dur = 0.8, public h = 0.7) {}
  get busy(): boolean {
    return this.u >= 0;
  }
  start(a: THREE.Vector3Like, b: THREE.Vector3Like, dur = this.dur): void {
    this.a.copy(a);
    this.b.copy(b);
    this.dur = dur;
    this.u = 0;
    this.obj.visible = true;
    this.obj.position.copy(this.a);
  }
  /** Advance; true on the frame it lands. */
  update(dt: number): boolean {
    if (this.u < 0) return false;
    this.u = Math.min(1, this.u + dt / this.dur);
    const e = this.u * this.u * (3 - 2 * this.u);
    this.obj.position.lerpVectors(this.a, this.b, e);
    this.obj.position.y += Math.sin(this.u * Math.PI) * this.h;
    if (this.u < 1) return false;
    this.u = -1;
    return true;
  }
}

/** Show the first n children of a group (a pile you can count: pieces appear one by one). */
export function reveal(g: THREE.Object3D, n: number): void {
  g.children.forEach((ch, i) => (ch.visible = i < n));
}

export interface StockOpts {
  /** Kind of stock: haulers and stations look stocks up by it ('hopper', 'presents'). */
  name: string;
  /** Where the pile is (items hop to and from here unless `slot` says better). */
  x: number;
  z: number;
  y?: number;
  /** Where someone stands to use it (clear of its obstacle). Default: in front (+z). */
  stand?: { x: number; z: number };
  n?: number;
  cap: number;
  /** At or below this it wants restocking (default 0). */
  low?: number;
  /** At or above this it wants hauling away (default cap). */
  high?: number;
  /** Make the pile look like n items (usually reveal() of pre-built meshes). */
  show?(n: number, s: Stock): void;
  /** World position of item i (0 = bottom), for hops. */
  slot?(i: number, out: THREE.Vector3): THREE.Vector3;
  /** A station's own stock: ignored once the station ends (haulers stop serving it). */
  owner?: Activity;
}

/**
 * A counted, visible pile. `take()` and `put()` refuse rather than cheat: a put
 * on a full stock returns false and the caller must wait holding its item.
 */
export class Stock {
  readonly name: string;
  readonly x: number;
  readonly z: number;
  readonly y: number;
  readonly stand: { x: number; z: number };
  n: number;
  cap: number;
  low: number;
  high: number;
  owner?: Activity;
  /** Closed stocks (a station packing up) take no part in flows. */
  closed = false;
  private readonly showFn?: (n: number, s: Stock) => void;
  private readonly slotFn?: (i: number, out: THREE.Vector3) => THREE.Vector3;
  /** Haulers on their way: + items coming in, - items promised out. */
  private readonly claims = new Map<Activity, number>();

  constructor(o: StockOpts) {
    this.name = o.name;
    this.x = o.x;
    this.z = o.z;
    this.y = o.y ?? 0;
    this.stand = o.stand ?? { x: o.x, z: o.z + 1.4 };
    this.n = o.n ?? 0;
    this.cap = o.cap;
    this.low = o.low ?? 0;
    this.high = o.high ?? o.cap;
    this.owner = o.owner;
    this.showFn = o.show;
    this.slotFn = o.slot;
    this.show();
  }

  get live(): boolean {
    const a = this.owner;
    return !this.closed && !(a && (a.retired || a.ending || a.arriving));
  }
  get full(): boolean {
    return this.n >= this.cap;
  }
  get empty(): boolean {
    return this.n <= 0;
  }
  private claimed(sign: 1 | -1): number {
    let s = 0;
    for (const [a, k] of this.claims) if (!a.retired && Math.sign(k) === sign) s += Math.abs(k);
    return s;
  }
  /** Items haulers are bringing. */
  get incoming(): number {
    return this.claimed(1);
  }
  /** Items haulers have promised to take. */
  get outgoing(): number {
    return this.claimed(-1);
  }
  /** Room left once everything on its way has arrived. */
  get room(): number {
    return this.cap - this.n - this.incoming;
  }
  /** Items left once everything promised has gone. */
  get avail(): number {
    return this.n - this.outgoing;
  }
  /** Running low: someone should bring more. */
  get wantsMore(): boolean {
    return this.n + this.incoming <= this.low && this.room > 0;
  }
  /** Filling up: someone should carry some away. */
  get wantsHaul(): boolean {
    return this.avail >= this.high && this.avail > 0;
  }
  /** Reserve k items coming (+) or going (-) for a hauler; 0 clears. */
  claim(who: Activity, k: number): void {
    if (k) this.claims.set(who, k);
    else this.claims.delete(who);
  }

  take(k = 1): boolean {
    if (this.n < k) return false;
    this.n -= k;
    this.show();
    return true;
  }
  put(k = 1): boolean {
    if (this.n + k > this.cap) return false;
    this.n += k;
    this.show();
    return true;
  }
  show(): void {
    this.showFn?.(this.n, this);
  }
  /** World position of item i (default: the stock's own position). */
  slot(i: number, out: THREE.Vector3): THREE.Vector3 {
    return this.slotFn ? this.slotFn(i, out) : out.set(this.x, this.y, this.z);
  }
}

/** Where a hauler's load comes from or goes: a stock kind, or DOOR (in from / out through an entrance). */
export const DOOR = 'door';

export interface HaulOpts {
  id: string;
  /** A stock name, or DOOR: the hauler walks in through an entrance already carrying the load. */
  from: string;
  /** A stock name, or DOOR: the hauler leaves through an entrance carrying the load. */
  to: string;
  /** How many items one trip moves [min, max]. */
  batch?: [number, number];
  /** Who carries (the scene's figure maker; tag it with canLeave so it can walk off). */
  who(rng: RNG): Figure;
  /**
   * The load as the hands hold it: an object added to the figure's torso (place
   * it there yourself; default 0, 0.55, 0.45) and show(n) for n items held.
   */
  load(rng: RNG, fig: Figure): { obj: THREE.Object3D; show(n: number): void };
  /** A token that hops between the hands and the stock, one per item (optional). */
  item?(rng: RNG): THREE.Object3D;
  /**
   * Container swap (a full sack for an empty one): the hauler arrives holding
   * this (an empty container), takes EVERYTHING at once and leaves it in place
   * (the stock's own look at 0 is the fresh container).
   */
  swap?(rng: RNG, fig: Figure): THREE.Object3D;
  /** Per-frame hook (e.g. look up as Santa passes): return true to pause the work. */
  pause?(w: World, k: Walker): (dt: number, t: number) => boolean;
  weight?: number;
  max?: number;
  speed?: number;
  stride?: number;
  sfx?: Sfx;
  /** Seconds per item picked up or put down. */
  pace?: number;
}

const nearest = (list: Stock[], x: number, z: number) => {
  let best: Stock | null = null;
  let d = Infinity;
  for (const s of list) {
    const e = (s.stand.x - x) ** 2 + (s.stand.z - z) ** 2;
    if (e < d) (d = e), (best = s);
  }
  return best;
};
const V = new THREE.Vector3();

/**
 * An ActivityDef for a hauler. It only exists when there is work: `at()` finds a
 * stock that wants restocking (from DOOR or another stock), one that wants
 * hauling (to DOOR or another stock), and returns where to stand. The Director
 * then walks the hauler in (through an entrance, carrying the load if it comes
 * from DOOR) and out again (carrying what it took, if it goes to DOOR).
 */
export function haul(o: HaulOpts): ActivityDef {
  const fromDoor = o.from === DOOR;
  const toDoor = o.to === DOOR;
  const [b0, b1] = o.batch ?? [1, 1];
  const pace = o.pace ?? 0.7;
  return {
    id: o.id,
    radius: 0.6,
    weight: o.weight ?? 0.6,
    max: o.max ?? 1,
    urgent: true,
    life: [200, 300],
    at(w) {
      const doors = w.entrances.length > 0;
      if ((fromDoor || toDoor) && !doors) return null;
      const dst = toDoor ? [] : w.stocksOf(o.to).filter((s) => s.room > 0);
      if (fromDoor) return dst.find((s) => s.wantsMore)?.stand ?? null;
      const src = w.stocksOf(o.from).filter((s) => (o.swap ? s.avail >= s.high && s.avail > 0 : s.avail > 0));
      if (toDoor) return src.find((s) => s.wantsHaul)?.stand ?? null;
      if (!dst.length) return null;
      const want = dst.some((s) => s.wantsMore);
      return src.find((s) => want || s.wantsHaul)?.stand ?? null;
    },
    spawn(w, x, z, rng, home) {
      const fig = o.who(rng);
      const k = new Walker(w, fig, x, z, { speed: o.speed ?? 1.6, stride: o.stride ?? 0.32, sfx: o.sfx ?? 'wood', home });
      const S = fromDoor ? null : nearest(w.stocksOf(o.from), x, z);
      const pickT = () => (toDoor ? null : nearest(w.stocksOf(o.to).filter((s) => s !== S && s.room > 0), x, z));
      const T = S ? pickT() : nearest(w.stocksOf(o.to), x, z);
      const want = rng.int(b0, b1);
      const load = o.load(rng, fig);
      if (load.obj.position.lengthSq() === 0) load.obj.position.set(0, 0.55, 0.45);
      fig.torso.add(load.obj);
      const empty = o.swap?.(rng, fig) ?? null;
      if (empty) {
        if (empty.position.lengthSq() === 0) empty.position.set(0, 0.55, 0.45);
        fig.torso.add(empty);
      }
      const pause = o.pause?.(w, k);
      const token = o.item?.(rng) ?? null;
      if (token) (token.visible = false), w.scene.add(token);
      const hop = token ? new Hop(token, 0.5, 0.5) : null;
      let down = false; // the token is travelling hands -> stock
      let held = 0;
      let promised = 0; // still to take from S
      let state: 'take' | 'go' | 'put' | 'done' = S ? 'take' : 'put';
      let clock = 0;
      const self: Activity = { update };
      if (S) {
        promised = o.swap ? S.n : Math.min(want, S.avail);
        S.claim(self, -promised);
        T?.claim(self, promised);
      } else if (T) {
        held = Math.max(1, Math.min(want, T.room));
        T.claim(self, held);
      }
      load.show(held);
      fig.group.userData.carry = held > 0 || !!empty;
      if (fig.group.userData.carry) arms(fig, -1.2);
      const hands = () => load.obj.getWorldPosition(V);
      const carry = () => {
        const busy = held > 0 || !!empty?.visible;
        fig.group.userData.carry = busy; // the Director keeps the arms up while walking
        return busy;
      };
      const finish = () => {
        S?.claim(self, 0);
        T?.claim(self, 0);
        state = 'done';
        bend(fig, 0);
        arms(fig, carry() ? -1.2 : 0);
        self.done = true;
      };
      function update(dt: number, t: number): void {
        if (state === 'done') return;
        if (pause?.(dt, t)) return;
        clock += dt;
        if (hop?.busy) {
          if (!hop.update(dt)) return;
          token!.visible = false;
          if (down) {
            if (T!.put(1)) {
              held--;
              T!.claim(self, held);
            } else {
              held++; // no room after all: back into the hands, and wait
              load.show(held);
            }
            w.sound('wood', T!.x, T!.z);
          }
          clock = 0;
          return;
        }
        const bob = Math.sin(Math.min(1, clock / pace) * Math.PI);
        if (state === 'take' && S) {
          k.face(S.x, S.z);
          bend(fig, 0.45 * bob, 0.3 * bob);
          arms(fig, -1.0 - 0.3 * bob);
          if (clock < pace) return;
          clock = 0;
          if (o.swap) {
            // Tie it off and lift the whole thing; the empty one goes down in its place.
            const n = S.n;
            if (S.take(n)) held = n;
            if (empty) empty.visible = false;
            load.show(held);
            w.sound('puff', S.x, S.z);
            promised = 0;
          } else if (promised > 0 && S.take(1)) {
            promised--;
            held++;
            S.claim(self, -promised);
            load.show(held);
            w.sound('wood', S.x, S.z);
            if (hop) hop.start(S.slot(S.n, V), hands(), 0.45), (down = false);
          } else promised = 0;
          if (promised > 0 || hop?.busy) return;
          if (T && held > 0) {
            T.claim(self, held);
            state = 'go';
            bend(fig, 0);
            k.goTo(T.stand.x, T.stand.z);
          } else finish();
          return;
        }
        if (state === 'go' && T) {
          carry();
          arms(fig, -1.2);
          if (k.update(dt)) return;
          state = 'put';
          clock = 0;
          return;
        }
        if (state === 'put' && T) {
          k.face(T.x, T.z);
          if (held <= 0) return finish();
          if (T.n >= T.cap) {
            // Full: wait holding it (someone will come and haul some away).
            bend(fig, 0);
            arms(fig, -1.2);
            clock = 0;
            return;
          }
          bend(fig, 0.45 * bob, 0.3 * bob);
          arms(fig, -1.0 - 0.3 * bob);
          if (clock < pace) return;
          clock = 0;
          if (hop) {
            held--;
            load.show(held);
            down = true;
            hop.start(hands(), T.slot(T.n, V), 0.5);
          } else if (T.put(1)) {
            held--;
            T.claim(self, held);
            load.show(held);
            w.sound('wood', T.x, T.z);
          }
          return;
        }
        finish();
      }
      // A hauler that is told to wrap up before it picked anything up just goes.
      const tick = self.update;
      self.update = (dt, t) => {
        if (self.ending && state === 'take' && held === 0 && !hop?.busy) return finish();
        tick(dt, t);
      };
      return self;
    },
  };
}
