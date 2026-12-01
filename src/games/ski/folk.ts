// Life on the hill: people and animals from the winter scenes, given something
// to do on a ski slope. Each type knows how to build its group (once, into a
// pool) and how to move and animate it each frame. Bumping into most of them
// is a wobble, not a crash: they're people, not trees.
import * as THREE from 'three';
import { RNG } from '../../engine/rng';
import { box, PixelCamera } from '../../engine/kit';
import { stride, arms, bend, Figure, COATS } from '../../engine/actors';
import { makeFigure, makeDog, makeSled, makeDeer, gallop, Deer, makeSnowman, SNOW_HEX } from './props';
import type { Item } from './slope';

export interface FolkType {
  name: string;
  /** Collision half-sizes. */
  rx: number;
  rz: number;
  make(rng: RNG): THREE.Group;
  /** Starting motion, chosen per placement. */
  start(it: Item, rng: RNG): void;
  update(it: Item, dt: number, t: number): void;
}

const figs = (g: THREE.Object3D) => g.userData.figs as Figure[];
const deers = (g: THREE.Object3D) => g.userData.deer as Deer[];
/** Walk cycle on every figure in the group. */
const walkAll = (g: THREE.Object3D, phase: number, amp = 0.6) => figs(g).forEach((f, i) => stride(f, Math.sin(phase + i * 1.3) * amp));
/** Face the direction of motion. */
const face = (it: Item) => {
  if (it.obj && (it.vx || it.vz)) it.obj.rotation.y = Math.atan2(it.vx, it.vz);
};
const move = (it: Item, dt: number) => {
  it.x += it.vx * dt;
  it.z += it.vz * dt;
};

const person = (rng: RNG, g: THREE.Group, o = {}, x = 0, z = 0): Figure => {
  const f = makeFigure(rng, o);
  f.group.position.set(x, 0, z);
  g.add(f.group);
  return f;
};

export const FOLK: FolkType[] = [
  {
    name: 'Snowshoer',
    rx: 0.5,
    rz: 0.5,
    make(rng) {
      const g = new THREE.Group();
      const f = person(rng, g);
      box(0.5, 0.05, 0.8, 0x5a3a2c, -0.18, 0, 0, f.legL).position.y = -0.8;
      box(0.5, 0.05, 0.8, 0x5a3a2c, 0.18, 0, 0, f.legR).position.y = -0.8;
      g.userData.figs = [f];
      return g;
    },
    start(it, rng) {
      it.vx = rng.chance(0.5) ? 1.2 : -1.2;
      it.vz = 0.4;
    },
    update(it, dt, t) {
      move(it, dt);
      face(it);
      walkAll(it.obj!, t * 5);
    },
  },
  {
    name: 'Cross-country skier',
    rx: 0.5,
    rz: 1,
    make(rng) {
      const g = new THREE.Group();
      const f = person(rng, g, { hatStyle: 'beanie' });
      for (const x of [-0.18, 0.18]) box(0.1, 0.05, 2.0, 0x3a6aa8, x, 0, 0.1, g);
      g.userData.figs = [f];
      return g;
    },
    start(it, rng) {
      it.vx = rng.chance(0.5) ? 2.6 : -2.6;
      it.vz = 1.2;
    },
    update(it, dt, t) {
      move(it, dt);
      face(it);
      const f = figs(it.obj!)[0];
      stride(f, Math.sin(t * 4) * 0.5);
      bend(f, 0.3, 0.15);
    },
  },
  {
    name: 'Sledders',
    rx: 0.6,
    rz: 1,
    make(rng) {
      const g = new THREE.Group();
      g.add(makeSled(rng));
      g.userData.figs = [];
      return g;
    },
    start(it, rng) {
      it.vx = rng.range(-0.6, 0.6);
      it.vz = rng.range(5, 7);
    },
    update(it, dt, t) {
      move(it, dt);
      face(it);
      it.obj!.rotation.z = Math.sin(t * 3 + it.bx) * 0.06;
    },
  },
  {
    name: 'Ski school',
    rx: 0.8,
    rz: 4.5,
    make(rng) {
      // An instructor and a little row of kids following in their tracks.
      const g = new THREE.Group();
      const list: Figure[] = [person(rng, g, { coat: 0xd8453c, hat: 0xd8453c }, 0, 3)];
      for (let i = 0; i < 4; i++) list.push(person(rng, g, { scale: 0.62, coat: rng.pick([0xffd24a, 0x7ad04a, 0x58a8ff, 0xff7ad0]) }, 0, 1.6 - i * 1.6));
      for (const f of list) for (const x of [-0.16, 0.16]) box(0.1, 0.05, 1.3, 0xf2f2f8, x, 0, 0.1, f.group);
      g.userData.figs = list;
      return g;
    },
    start(it) {
      it.vx = 0;
      it.vz = 4;
    },
    update(it, dt, t) {
      move(it, dt);
      // The whole line snakes: each child follows the one in front, a beat later.
      figs(it.obj!).forEach((f, i) => {
        f.group.position.x = Math.sin(t * 1.4 - i * 0.6) * 1.4;
        f.group.rotation.y = Math.cos(t * 1.4 - i * 0.6) * 0.5;
        bend(f, 0.25, 0.3);
        arms(f, -0.3);
      });
    },
  },
  {
    name: 'Ski patrol',
    rx: 0.6,
    rz: 2,
    make(rng) {
      const g = new THREE.Group();
      const f = person(rng, g, { coat: 0xc8302e, hat: 0xc8302e, scarf: 0xf2f2f8 }, 0, 1.2);
      box(0.6, 0.6, 0.06, 0xf2f2f8, 0, 1.3, -0.25, f.torso).position.y = 0.3; // white cross patch
      for (const x of [-0.18, 0.18]) box(0.12, 0.05, 1.8, 0x2f2f3a, x, 0, 1.3, g);
      const sled = makeSled(rng, false);
      sled.position.z = -1.3;
      g.add(sled);
      box(0.6, 0.2, 1.1, 0xc8302e, 0, 0.22, -1.3, g);
      g.userData.figs = [f];
      return g;
    },
    start(it, rng) {
      it.vx = rng.range(-0.5, 0.5);
      it.vz = 5;
    },
    update(it, dt) {
      move(it, dt);
      face(it);
      bend(figs(it.obj!)[0], 0.3, 0.25);
    },
  },
  {
    name: 'Photographer',
    rx: 0.6,
    rz: 0.6,
    make(rng) {
      const g = new THREE.Group();
      const f = person(rng, g, {}, 0, -0.5);
      for (const a of [0, 2.1, 4.2]) box(0.05, 1.2, 0.05, 0x2a2a2e, Math.cos(a) * 0.25, 0, 0.5 + Math.sin(a) * 0.25, g).rotation.z = Math.cos(a) * 0.2;
      box(0.3, 0.22, 0.4, 0x2a2a2e, 0, 1.15, 0.5, g);
      g.userData.figs = [f];
      return g;
    },
    start(it) {
      it.vx = it.vz = 0;
    },
    update(it, _dt, t) {
      // Turns to follow the action, sometimes waves.
      const f = figs(it.obj!)[0];
      arms(f, -1.4, Math.sin(t * 0.7 + it.bx) > 0.8 ? -2.8 : -1.4);
    },
  },
  {
    name: 'Snowman builder',
    rx: 1.2,
    rz: 0.8,
    make(rng) {
      const g = new THREE.Group();
      const f = person(rng, g, { scale: 0.75 }, -1.1, 0);
      f.group.rotation.y = Math.PI / 2;
      const s = makeSnowman(rng);
      s.scale.setScalar(0.65);
      g.add(s);
      g.userData.figs = [f];
      return g;
    },
    start(it) {
      it.vx = it.vz = 0;
    },
    update(it, _dt, t) {
      const f = figs(it.obj!)[0];
      arms(f, -1.2 + Math.sin(t * 5 + it.bx) * 0.4, -1.0 - Math.sin(t * 5 + it.bx) * 0.4);
    },
  },
  {
    name: 'Deer',
    rx: 1,
    rz: 0.5,
    make(rng) {
      const g = new THREE.Group();
      const d = makeDeer(rng, rng.chance(0.6));
      d.group.rotation.y = Math.PI / 2;
      g.add(d.group);
      g.userData.figs = [];
      g.userData.deer = [d];
      return g;
    },
    start(it, rng) {
      it.vx = rng.chance(0.5) ? 7 : -7;
      it.vz = 1;
    },
    update(it, dt, t) {
      move(it, dt);
      it.obj!.rotation.y = it.vx > 0 ? 0 : Math.PI;
      for (const d of deers(it.obj!)) {
        gallop(d, t * 12);
        d.group.position.y = Math.abs(Math.sin(t * 6)) * 0.3;
      }
    },
  },
  {
    name: 'Dog sled',
    rx: 3.6,
    rz: 0.7,
    make(rng) {
      // A sled with a musher, pulled across the slope by four dogs in pairs.
      const g = new THREE.Group();
      const dogs: Figure[] = [];
      for (let i = 0; i < 4; i++) {
        const d = makeDog(rng, rng.pick([0xe8e0d0, 0x2e2a2e, 0x8a8a90, 0xb0763f]));
        d.group.position.set(1.2 + Math.floor(i / 2) * 1.3, 0, (i % 2) * 0.7 - 0.35);
        d.group.rotation.y = Math.PI / 2;
        g.add(d.group);
        dogs.push(d);
      }
      const sled = makeSled(rng, false);
      sled.rotation.y = Math.PI / 2;
      sled.position.x = -1.2;
      g.add(sled);
      box(3.8, 0.04, 0.04, 0x3a2a20, 1.5, 0.45, 0, g);
      const f = person(rng, g, { coat: rng.pick(COATS) }, -1.9, 0);
      f.group.rotation.y = Math.PI / 2;
      g.userData.figs = [f];
      g.userData.dogs = dogs;
      return g;
    },
    start(it, rng) {
      it.vx = rng.chance(0.5) ? 6 : -6;
      it.vz = 0.8;
    },
    update(it, dt, t) {
      move(it, dt);
      it.obj!.rotation.y = it.vx > 0 ? 0 : Math.PI;
      (it.obj!.userData.dogs as Figure[]).forEach((d, i) => stride(d, Math.sin(t * 14 + i) * 0.8));
    },
  },
  {
    name: 'Skaters',
    rx: 0.6,
    rz: 0.6,
    make(rng) {
      const g = new THREE.Group();
      const a = person(rng, g);
      const b = person(rng, g, { scale: rng.chance(0.5) ? 0.72 : 1 });
      g.userData.figs = [a, b];
      return g;
    },
    start(it) {
      it.vx = it.vz = 0;
    },
    update(it, _dt, t) {
      // Two skaters on a loop around the pond's middle (bx, bz); the item follows the first.
      const [a, b] = figs(it.obj!);
      const u = t * 0.5 + it.bx;
      const rx = 4;
      const rz = 2.4;
      it.x = it.bx + Math.cos(u) * rx;
      it.z = it.bz + Math.sin(u) * rz;
      a.group.position.set(0, 0, 0);
      b.group.position.set(Math.cos(u - 0.5) * rx - Math.cos(u) * rx, 0, Math.sin(u - 0.5) * rz - Math.sin(u) * rz);
      for (const f of [a, b]) {
        f.group.rotation.y = Math.atan2(-Math.sin(u), Math.cos(u) * 0.6);
        stride(f, Math.sin(u * 6) * 0.45);
      }
    },
  },
  {
    name: 'Cocoa drinkers',
    rx: 1.2,
    rz: 0.6,
    make(rng) {
      const g = new THREE.Group();
      const a = person(rng, g, {}, -0.6, 0);
      const b = person(rng, g, {}, 0.6, 0);
      for (const f of [a, b]) box(0.16, 0.2, 0.16, 0xf2f2f8, 0, -0.85, 0.12, f.armR);
      g.userData.figs = [a, b];
      return g;
    },
    start(it) {
      it.vx = it.vz = 0;
    },
    update(it, _dt, t) {
      figs(it.obj!).forEach((f, i) => arms(f, -0.2, Math.sin(t * 0.8 + i * 2 + it.bx) > 0.6 ? -2.2 : -1.2));
    },
  },
  {
    name: 'Reindeer herd',
    rx: 4,
    rz: 3,
    make(rng) {
      const g = new THREE.Group();
      const list: Deer[] = [];
      for (let i = 0; i < 6; i++) {
        const d = makeDeer(rng, true);
        d.group.position.set(rng.range(-3, 3), 0, rng.range(-2.5, 2.5));
        d.group.scale.setScalar(0.9);
        g.add(d.group);
        list.push(d);
      }
      g.userData.figs = [];
      g.userData.deer = list;
      return g;
    },
    start(it) {
      it.vx = 0;
      it.vz = 0; // they wait until you come close (see Slope.update)
    },
    update(it, dt, t) {
      move(it, dt);
      deers(it.obj!).forEach((d, i) => {
        if (it.vz) gallop(d, t * 11 + i);
        d.group.position.y = it.vz ? Math.abs(Math.sin(t * 5.5 + i)) * 0.35 : 0;
      });
    },
  },
];

export const HERD = FOLK.length - 1;
export const SKATERS = 9;
export const COCOA = 10;
export { SNOW_HEX };
/** Re-place a folk group at its item position. */
export function placeFolk(cam: PixelCamera, it: Item): void {
  if (it.obj) cam.place(it.obj, it.x, it.z);
}
