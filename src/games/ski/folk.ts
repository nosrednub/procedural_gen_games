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

/** What the world knows each frame (one preallocated object, filled by main). */
export interface Ctx {
  px: number;
  py: number;
  pz: number;
  speed: number;
  air: boolean;
  /** Time (game seconds) of the player's latest jump. */
  launchT: number;
  avZ: number;
  avSpeed: number;
  /** The avalanche is running (not the title screen). */
  avOn: boolean;
  cam: PixelCamera;
}

export interface FolkType {
  name: string;
  /** Collision half-sizes. */
  rx: number;
  rz: number;
  make(rng: RNG): THREE.Group;
  /** Starting motion, chosen per placement. */
  start(it: Item, rng: RNG): void;
  update(it: Item, dt: number, t: number, ctx: Ctx): void;
}

const figs = (g: THREE.Object3D) => g.userData.figs as Figure[];
const deers = (g: THREE.Object3D) => g.userData.deer as Deer[];
/** Walk cycle on every figure in the group. */
const walkAll = (g: THREE.Object3D, phase: number, amp = 0.6) => figs(g).forEach((f, i) => stride(f, Math.sin(phase + i * 1.3) * amp));
/** Face the direction of motion. */
const face = (it: Item) => {
  if (it.obj && (it.vx || it.vz)) it.obj.rotation.y = Math.atan2(it.vx, it.vz);
};
/**
 * Crossers come out of the tree line on one side and go back into it on the
 * other: once they are past the trees and off screen they are done (never hidden in view).
 */
const leavesIntoTrees = (it: Item, ctx: Ctx): boolean => {
  if (it.st === 2) return true;
  if (Math.abs(it.x) > 40 && it.vx * it.x > 0 && !ctx.cam.sees(it.x, it.z, 8)) {
    it.st = 2;
    it.vx = it.vz = 0;
    it.rx = 0;
    if (it.obj) it.obj.visible = false;
    return true;
  }
  return false;
};
/** A cheap deterministic 0..1 from two numbers (so no rng draws are needed). */
const hash01 = (a: number, b: number): number => {
  const v = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453;
  return v - Math.floor(v);
};
interface Skate {
  ph: number; side: number; u: number; w: number; tw: number; rx: number; tr: number; rz: number; tz: number; lapU: number; lap: number; laps: number; dx: number; dz: number;
  /** Reversing: 0 = no, else 0..1 progress of the U-turn; its start heading, turn direction, speed, and the offset eased out afterwards. */
  rev: number; ry: number; rd: number; rs: number; ox: number; oz: number;
}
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
      // The flash: a white box that blinks on for a moment.
      const flash = box(0.34, 0.34, 0.1, 0xffffff, 0, 1.2, 0.78, g);
      flash.castShadow = false;
      flash.visible = false;
      g.userData.flash = flash;
      g.userData.figs = [f];
      return g;
    },
    start(it) {
      it.vx = it.vz = 0;
      it.a = 0;
      it.b = 0;
    },
    update(it, dt, t, ctx) {
      const o = it.obj!;
      const f = figs(o)[0];
      const flash = o.userData.flash as THREE.Object3D;
      const dx = ctx.px - it.x;
      const dz = ctx.pz - it.z;
      const near = dx * dx + dz * dz < 45 * 45 && ctx.pz < it.z + 30;
      if (near && it.st === 0) {
        // Turns the whole rig (and tripod) to follow the skier.
        let d = Math.atan2(dx, dz) - o.rotation.y;
        d = Math.atan2(Math.sin(d), Math.cos(d));
        o.rotation.y += d * Math.min(1, dt * 3);
      }
      // A jump nearby: a flash.
      if (near && ctx.launchT > it.a) {
        it.a = ctx.launchT;
        it.b = 0.14;
      }
      it.b = Math.max(0, it.b - dt);
      flash.visible = it.b > 0;
      if (it.st === 0) arms(f, -1.4, near ? -1.4 : -0.3 + Math.sin(t * 0.6 + it.bx) * 0.1);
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
      g.userData.snow = s;
      g.userData.figs = [f];
      return g;
    },
    start(it) {
      it.vx = it.vz = 0;
      it.wob = 0;
    },
    update(it, dt, t) {
      // Rolls and pats a ball on, three times (each pops into place), then steps back to admire it.
      if (it.st !== 0) return;
      it.wob += dt;
      const lt = it.wob;
      const STAGE = 2.6;
      const s = it.obj!.userData.snow as THREE.Object3D;
      const parts = s.userData.parts as THREE.Object3D[];
      const f = figs(it.obj!)[0];
      const k = Math.floor(lt / STAGE);
      for (let i = 0; i < 3; i++) {
        const p = parts[i];
        const u = Math.min(1, Math.max(0, (lt - (i + 1) * STAGE + 0.5) / 0.5));
        // Not touched by a smash: a smash gives the parts their own motion.
        if (!(s.userData.tumble > 0)) {
          p.visible = u > 0;
          p.scale.setScalar(0.4 + 0.6 * u);
        }
      }
      if (k < 3) {
        const patting = lt % STAGE < STAGE - 0.5;
        arms(f, -1.2 + (patting ? Math.sin(t * 7) * 0.4 : 0), -1.0 - (patting ? Math.sin(t * 7) * 0.4 : 0));
        f.group.position.x = -1.1;
      } else {
        // Done: steps back a pace, arms down, now and then a nod.
        const back = Math.min(1, (lt - 3 * STAGE) / 1.5);
        f.group.position.x = -1.1 - 0.7 * back;
        arms(f, -0.1 * back);
        bend(f, 0.12 * Math.max(0, Math.sin(t * 0.9 + it.bx)), 0);
      }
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
    update(it, dt, t, ctx) {
      if (leavesIntoTrees(it, ctx)) return;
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
    update(it, dt, t, ctx) {
      if (leavesIntoTrees(it, ctx)) return;
      move(it, dt);
      it.obj!.rotation.y = it.vx > 0 ? 0 : Math.PI;
      (it.obj!.userData.dogs as Figure[]).forEach((d, i) => stride(d, Math.sin(t * 14 + i) * 0.8));
    },
  },
  {
    // Two skaters come out of the tree line when the player is still far up the hill, glide over to the
    // pond, skate three to five laps that differ (size, speed, now and then the other way round), and
    // leave into the trees on the nearer side. Nothing is drawn from the rng: the laps come from a hash
    // of where the pond is.
    name: 'Skaters',
    rx: 0.6,
    rz: 0.6,
    make(rng) {
      const g = new THREE.Group();
      const a = person(rng, g);
      const b = person(rng, g, { scale: rng.chance(0.5) ? 0.72 : 1 });
      g.userData.figs = [a, b];
      g.userData.sk = { ph: 0, side: 1, u: 0, w: 0.5, tw: 0.5, rx: 4, tr: 4, rz: 2.4, tz: 2.4, lapU: 0, lap: 0, laps: 3, dx: 0, dz: 1, rev: 0, ry: 0, rd: 1, rs: 0, ox: 0, oz: 0 };
      return g;
    },
    start(it) {
      it.vx = it.vz = 0;
      const sk = it.obj!.userData.sk as Skate;
      const h = (k: number) => hash01(it.bx + k, it.bz);
      Object.assign(sk, { ph: 0, side: h(1) < 0.5 ? 1 : -1, u: 0, w: 0.55, tw: 0.55, rx: 4, tr: 4, rz: 2.4, tz: 2.4, lapU: 0, lap: 0, laps: 3 + Math.floor(h(2) * 3), dx: 0, dz: 1, rev: 0, ry: 0, rd: 1, rs: 0, ox: 0, oz: 0 });
      // Waiting among the trees, off screen, until the player is on the way.
      it.x = sk.side * 46;
      it.obj!.visible = false;
    },
    update(it, dt, t, ctx) {
      if (it.st === 2) return;
      const o = it.obj!;
      const sk = o.userData.sk as Skate;
      const [a, b] = figs(o);
      if (sk.ph === 0) {
        if (ctx.pz < it.z - 130) return;
        sk.ph = 1;
        o.visible = true;
        it.a = 0;
      }
      let dx = sk.dx;
      let dz = sk.dz;
      let w = 0; // skating speed, for the stride
      if (sk.ph === 1) {
        // Glide in from the trees to where the loop starts (at the pond's near end).
        const ex = it.bx + sk.side * sk.rx;
        const ez = it.bz;
        const d = Math.hypot(ex - it.x, ez - it.z);
        dx = (ex - it.x) / (d || 1);
        dz = (ez - it.z) / (d || 1);
        const sp = Math.min(4.2, 1.2 + d * 0.5);
        it.x += dx * sp * dt;
        it.z += dz * sp * dt;
        w = sp;
        if (d < 0.35) {
          sk.ph = 2;
          sk.u = sk.side > 0 ? 0 : Math.PI;
        }
      } else if (sk.ph === 2) {
        // Laps: size and speed change from one lap to the next, and ease into it. Now and then the skater turns round:
        // a short arc at pace (never slowing through zero), then the other way round.
        const k = Math.min(1, dt * 0.7);
        if (sk.rev > 0) {
          sk.rev = Math.min(1, sk.rev + dt / 1.5);
          const yaw = sk.ry + sk.rd * Math.PI * (sk.rev * sk.rev * (3 - 2 * sk.rev));
          dx = Math.sin(yaw);
          dz = Math.cos(yaw);
          it.x += dx * sk.rs * dt;
          it.z += dz * sk.rs * dt;
          w = sk.rs * 2.5;
          if (sk.rev >= 1) {
            // Back on the ring, the other way round; the gap closes gently.
            sk.rev = 0;
            sk.w = -sk.w;
            sk.tw = -sk.tw;
            sk.ox = it.x - (it.bx + Math.cos(sk.u) * sk.rx);
            sk.oz = it.z - (it.bz + Math.sin(sk.u) * sk.rz);
          }
        } else {
          sk.w += (sk.tw - sk.w) * k;
          sk.rx += (sk.tr - sk.rx) * k;
          sk.rz += (sk.tz - sk.rz) * k;
          sk.u += sk.w * dt;
          sk.lapU += Math.abs(sk.w) * dt;
          sk.ox *= Math.exp(-dt * 1.3);
          sk.oz *= Math.exp(-dt * 1.3);
          if (sk.lapU > Math.PI * 2) {
            sk.lapU = 0;
            sk.lap++;
            const h = (n: number) => hash01(it.bx + sk.lap * 3 + n, it.bz);
            sk.tw = Math.sign(sk.w) * (0.4 + h(0) * 0.45);
            sk.tr = 2.8 + h(1) * 1.6;
            sk.tz = 1.6 + h(2) * 1.0;
            if (h(3) < 0.3 && sk.lap < sk.laps) {
              // Turn round: keep going at the same pace along a short arc.
              sk.rev = 1e-4;
              sk.rd = h(4) < 0.5 ? 1 : -1;
              sk.ry = Math.atan2(sk.dx, sk.dz);
              sk.rs = Math.hypot(sk.rx * Math.sin(sk.u), sk.rz * Math.cos(sk.u)) * Math.abs(sk.w);
            }
          }
          const c = Math.cos(sk.u);
          const sn = Math.sin(sk.u);
          it.x = it.bx + c * sk.rx + sk.ox;
          it.z = it.bz + sn * sk.rz + sk.oz;
          dx = -sn * sk.rx * Math.sign(sk.w || 1);
          dz = c * sk.rz * Math.sign(sk.w || 1);
          const l = Math.hypot(dx, dz) || 1;
          dx /= l;
          dz /= l;
          w = Math.abs(sk.w) * 5;
        }
        if (sk.lap >= sk.laps) {
          sk.ph = 3;
          sk.side = it.x >= it.bx ? 1 : -1; // out on the nearer side
        }
      } else {
        // Done: skate across to the trees on that side, and into them.
        const ex = sk.side * 46;
        const d = Math.hypot(ex - it.x, it.bz - it.z);
        dx = (ex - it.x) / (d || 1);
        dz = (it.bz - it.z) / (d || 1);
        w = 3.4;
        it.x += dx * w * dt;
        it.z += dz * w * dt;
        if (Math.abs(it.x) > 40 && !ctx.cam.sees(it.x, it.z, 8)) {
          it.st = 2;
          it.rx = 0;
          o.visible = false;
          return;
        }
      }
      sk.dx = dx;
      sk.dz = dz;
      // Two in a line: the second a little behind the first, on the same track.
      const yaw = Math.atan2(dx, dz);
      a.group.position.set(0, 0, 0);
      b.group.position.set(-dx * 1.4, 0, -dz * 1.4);
      for (const f of [a, b]) {
        f.group.rotation.y = yaw;
        stride(f, Math.sin(t * 6 * Math.min(1, w * 0.3 + 0.2)) * 0.45);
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
      const cups: THREE.Object3D[] = [];
      for (const f of [a, b]) cups.push(box(0.16, 0.2, 0.16, 0xf2f2f8, 0, -0.85, 0.12, f.armR));
      g.userData.cups = cups;
      g.userData.figs = [a, b];
      return g;
    },
    start(it) {
      it.vx = it.vz = 0;
      it.wob = it.bx * 3; // where in the cycle: out, drinking, back in
    },
    update(it, dt, t) {
      // They come out of the hut door with a mug, drink for a while, and go back in; then again.
      if (it.st !== 0) return;
      it.wob += dt;
      const T = 26;
      const ph = it.wob % T;
      const fl = figs(it.obj!);
      const cups = it.obj!.userData.cups as THREE.Object3D[];
      const OUT = 2.8;
      const BACK = 17;
      fl.forEach((f, i) => {
        const hx = i ? 0.3 : -0.3; // the two stand at the door, side by side
        const sx = i ? 0.6 : -0.6;
        let k = 1; // 1 = at the drinking spot, 0 = in the doorway
        if (ph < OUT) k = ph / OUT;
        else if (ph >= BACK && ph < BACK + OUT) k = 1 - (ph - BACK) / OUT;
        else if (ph >= BACK + OUT) k = -1;
        const inside = k < 0;
        f.group.visible = !inside;
        f.group.position.x = hx + (sx - hx) * Math.max(0, k);
        f.group.position.z = -1.55 + 1.55 * Math.max(0, k);
        const walking = k > 0 && k < 1;
        f.group.rotation.y = walking && ph >= BACK ? Math.PI : 0;
        cups[i].visible = !inside;
        if (walking) {
          stride(f, Math.sin(t * 6 + i) * 0.5);
          arms(f, -0.2, -1.2);
        } else {
          stride(f, 0);
          arms(f, -0.2, Math.sin(t * 0.8 + i * 2 + it.bx) > 0.6 ? -2.2 : -1.2);
        }
      });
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
      it.vz = 0; // grazing until you come close
      it.wob = 0;
    },
    update(it, dt, t, ctx) {
      if (it.st === 2) return;
      const o = it.obj!;
      const dl = deers(o);
      if (it.wob === 0) {
        // Grazing: heads down, a flick of the tail. Something coming down the slope startles them.
        dl.forEach((d, i) => {
          d.group.rotation.z = 0;
          d.group.position.y = 0;
          for (const l of d.legs) l.rotation.x = 0;
          d.group.rotation.y = Math.sin(i * 2.3 + it.bx) * 0.8;
        });
        if (ctx.pz > it.z - 26 && ctx.pz < it.z + 20) it.wob = 0.001;
        return;
      }
      it.wob += dt;
      const r = it.wob;
      // Startle: they freeze and throw up their heads, hop, then bolt: a speed ramp, not a jolt.
      const k = Math.min(1, Math.max(0, (r - 0.7) / 1.1));
      const side = it.x >= 0 ? 1 : -1;
      const run = k * k * (3 - 2 * k);
      it.vz = run * Math.max(11, Math.min(22, ctx.speed * 0.9));
      it.vx = run * side * 7;
      move(it, dt);
      o.rotation.y = run > 0.05 ? Math.atan2(it.vx, it.vz) : 0;
      dl.forEach((d, i) => {
        d.group.rotation.y = 0;
        if (r < 0.7) {
          d.group.position.y = r > 0.15 && r < 0.45 ? Math.sin(((r - 0.15) / 0.3) * Math.PI) * (0.25 + 0.05 * (i % 3)) : 0;
          d.group.rotation.z = 0;
          for (const l of d.legs) l.rotation.x = 0;
        } else {
          gallop(d, t * 11 + i);
          d.group.position.y = run * Math.abs(Math.sin(t * 5.5 + i)) * 0.35;
        }
      });
      // Into the tree line, and gone once they are off screen among the trees.
      if (Math.abs(it.x) > 40 && !ctx.cam.sees(it.x, it.z, 8)) {
        it.st = 2;
        it.vx = it.vz = 0;
        it.rx = 0;
        o.visible = false;
      }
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
