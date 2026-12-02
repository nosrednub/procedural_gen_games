// The workshop's flows: haulers that keep the counted stocks moving. They
// only come when there is work (a hopper running low, a sack full, a big pile
// of presents under the tree, the log basket nearly empty), walk in through
// the door, and walk out through it carrying whatever leaves the room.
import * as THREE from 'three';
import { haul, DOOR, reveal } from '../../engine/stock';
import type { Walker, Figure } from '../../engine/actors';
import type { World, Activity, ActivityDef } from '../../engine/world';
import type { RNG } from '../../engine/rng';
import { Crew, elf, solid, toy, present, crate, TOY_KINDS, TOY_COLS, PAPERS, RIBBONS, WOODS } from './shop';

/** Elves pause and look up when Santa passes, haulers too. */
export const lookUp = (w: World, k: Walker) => {
  const crew = new Crew(w, k.x, k.z, 0);
  crew.walker(k);
  return (dt: number, t: number) => {
    crew.x = k.x;
    crew.z = k.z;
    return crew.attend(dt, t);
  };
};

/** A group of n pieces (each one merged mesh), shown bottom-up with reveal(). */
export function pieces(n: number, draw: (p: Parameters<Parameters<typeof solid>[0]>[0], i: number) => void): THREE.Group {
  const g = new THREE.Group();
  for (let i = 0; i < n; i++) g.add(solid((p) => draw(p, i)));
  return g;
}

/** A crate of toys in both arms: the crate, then up to 6 toys in it. */
export function toyCrate(rng: RNG): { obj: THREE.Object3D; show(n: number): void } {
  const g = new THREE.Group();
  g.add(solid((p) => crate(p, 0, 0, rng.pick(WOODS), 0.8)));
  const toys = pieces(6, (p, i) => toy(p, rng.pick(TOY_KINDS), rng.pick(TOY_COLS), rng.pick(TOY_COLS), -0.22 + (i % 3) * 0.22, 0.12 + Math.floor(i / 3) * 0.2, (i % 2) * 0.16 - 0.08, 0.5));
  g.add(toys);
  g.position.set(0, 0.35, 0.55);
  return { obj: g, show: (n) => reveal(toys, n) };
}

/** Into the hopper at the head of the long belt: a crate of new toys from the toy store. */
export const toysIn = haul({
  id: 'toysIn', from: DOOR, to: 'toyFeed', batch: [4, 6], pace: 0.55,
  who: (rng) => elf(rng, true),
  load: (rng) => toyCrate(rng),
  pause: lookUp,
});

/** A full sack at the belt's end: tied off, swapped for an empty one, carried out. */
export const sackOut = haul({
  id: 'sackOut', from: 'toySack', to: DOOR, pace: 1.6,
  who: (rng) => elf(rng),
  // The full sack goes over the shoulder.
  load: (rng, f: Figure) => {
    void f;
    const g = solid((p) => {
      const col = rng.pick([0xb89a6a, 0xa8865a, 0xc8a878]);
      p(0.9, 0.8, 0.8, col, 0, 0, 0), p(0.5, 0.3, 0.45, col, 0, 0.8, 0), p(0.2, 0.12, 0.2, 0xc8343a, 0, 1.05, 0);
    });
    g.position.set(0.25, 0.75, -0.25);
    g.rotation.z = -0.3;
    return { obj: g, show: (n) => void (g.visible = n > 0) };
  },
  // A fresh sack, folded flat under the arm.
  swap: (rng) => {
    const g = solid((p) => p(0.7, 0.14, 0.5, rng.pick([0xb89a6a, 0xa8865a, 0xc8a878]), 0, 0, 0));
    g.position.set(0, 0.45, 0.42);
    return g;
  },
  pause: lookUp,
});

/** The pile under the tree grows big: an elf loads up and takes them out to the sleigh. */
export const presentsOut = haul({
  id: 'presentsOut', from: 'presents', to: DOOR, batch: [3, 5], pace: 0.8,
  who: (rng) => elf(rng),
  load: (rng) => {
    const g = pieces(5, (p, i) => present(p, 0.5, 0.36, 0.5, rng.pick(PAPERS), rng.pick(RIBBONS), 0, i * 0.37, 0, (i % 2) * 0.3));
    g.position.set(0, 0.4, 0.5);
    return { obj: g, show: (n) => reveal(g, n) };
  },
  item: (rng) => solid((p) => present(p, 0.55, 0.4, 0.55, rng.pick(PAPERS), rng.pick(RIBBONS), 0, 0, 0)),
  pause: lookUp,
});

/** The log basket by the fire runs low: an armful of split logs from the woodpile outside. */
export const logsIn = haul({
  id: 'logsIn', from: DOOR, to: 'logs', batch: [3, 4], pace: 0.6,
  who: (rng) => elf(rng),
  load: () => {
    const g = pieces(4, (p, i) => p(0.26, 0.26, 0.9, i % 2 ? 0x6a4228 : 0x5a3624, -0.15 + (i % 2) * 0.3, Math.floor(i / 2) * 0.26, 0));
    g.position.set(0, 0.4, 0.5);
    g.rotation.y = Math.PI / 2;
    return { obj: g, show: (n) => reveal(g, n) };
  },
  pause: lookUp,
});

/** The dust bin by the door fills up with the sweeper's sawdust: an elf carries a bucketful out. */
export const dustOut = haul({
  id: 'dustOut', from: 'dust', to: DOOR, batch: [3, 4], pace: 0.7,
  who: (rng) => elf(rng),
  load: () => {
    const g = new THREE.Group();
    g.add(solid((p) => p(0.8, 0.7, 0.8, 0x4a5560, 0, 0, 0)));
    const top = solid((p) => p(0.66, 0.2, 0.66, 0xcfae6a, 0, 0.7, 0));
    g.add(top);
    g.position.set(0, 0.35, 0.55);
    return { obj: g, show: (n) => void (top.visible = n > 0) };
  },
  pause: lookUp,
});

// ---- The door: one in, one out ----------------------------------------------------------
// Everyone passes the door one at a time, so haulers must not pile up in a
// queue there. At most one carrier is bringing something in and one taking
// something out at any moment (a hauler counts until it is well clear of it).
const busy = new WeakMap<World, { dir: 'in' | 'out'; a: Activity }[]>();
function atDoor(def: ActivityDef, dir: 'in' | 'out'): ActivityDef {
  const taken = (w: World) => {
    const l = busy.get(w);
    if (!l) return false;
    let any = false;
    for (let i = l.length - 1; i >= 0; i--) {
      const a = l[i].a;
      if (a.retired && w.t - (a.retiredAt ?? 0) > 12) l.splice(i, 1);
      else if (l[i].dir === dir) any = true;
    }
    return any;
  };
  return {
    ...def,
    at: (w, rng) => (taken(w) ? null : def.at!(w, rng)),
    spawn(w, x, z, rng, home) {
      const a = def.spawn(w, x, z, rng, home);
      let l = busy.get(w);
      if (!l) busy.set(w, (l = []));
      l.push({ dir, a });
      return a;
    },
  };
}

export const FLOW: ActivityDef[] = [atDoor(toysIn, 'in'), atDoor(logsIn, 'in'), atDoor(sackOut, 'out'), atDoor(presentsOut, 'out'), atDoor(dustOut, 'out')];
