// Testing stations: finished toys get tried out on the floor. These are the
// liveliest corners of the room: things scoot, spin, bounce and circle.
import * as THREE from 'three';
import { bend, arms } from '../../engine/actors';
import { Stock } from '../../engine/stock';
import type { Activity, ActivityDef } from '../../engine/world';
import {
  Batch, Crew, Beat, Hop, elf, into, toyGroup, turn, solid, stepTo, furniture, reveal, TOY_COLS,
} from './shop';

/** A wind-up car: body, cab, four wheels and a key on the back. */
function car(a: number, b: number): THREE.Group {
  const g = new THREE.Group();
  const p = into(g);
  p(0.5, 0.26, 0.9, a, 0, 0.12, 0);
  p(0.42, 0.24, 0.42, b, 0, 0.38, -0.08);
  for (const sx of [-0.27, 0.27]) for (const sz of [-0.28, 0.3]) p(0.12, 0.24, 0.24, 0x2a2a30, sx, 0, sz);
  p(0.06, 0.2, 0.2, 0xf2d04a, 0, 0.3, -0.52);
  return g;
}

// ---- Wind-up race: two elves send a toy back and forth across the floor ------------

export const windup: ActivityDef = {
  id: 'windup',
  packUp: true, // portable test gear: taken apart and put away before they leave
  radius: 3.6,
  weight: 1.4,
  spawn(w, x, z, rng) {
    const half = rng.range(2.4, 3.2);
    const crew = new Crew(w, x, z, 3.6);
    const ends = [-1, 1].map((s) => crew.add(elf(rng), x + s * (half + 0.6), z, -s * Math.PI / 2));
    const kind = rng.int(0, 2);
    const a = rng.pick(TOY_COLS);
    const b = rng.pick(TOY_COLS);
    const toy = kind === 0 ? car(a, b) : toyGroup(kind === 1 ? 'duck' : 'robot', a, b, 1);
    w.scene.add(toy);
    w.cam.place(toy, x - half, z);
    toy.rotation.y = kind === 0 ? Math.PI / 2 : 0;
    let from = -1;
    let u = 1;
    let wind = rng.range(0.5, 2);
    // The engine sets `ending` when it wants a wrap-up; stop at a calm moment.
    const self: Activity = {
      update(dt, t) {
        if (self.ending && (wind > 0)) return void (self.done = true);
        if (crew.attend(dt, t)) return;
        const catcher = ends[from < 0 ? 1 : 0];
        const sender = ends[from < 0 ? 0 : 1];
        if (wind > 0) {
          // Crouched, turning the key: a few small taps.
          wind -= dt;
          bend(sender, 0.5, 0.5);
          sender.armR.rotation.x = -1.2 + Math.sin(t * 14) * 0.3;
          if (Math.sin(t * 14) > 0.95) w.sound('tap', x, z);
          bend(catcher, 0.2, 0.3);
          if (wind <= 0) u = 0;
          return;
        }
        // Off it goes: quick at first, slowing as the spring runs down.
        u = Math.min(1, u + dt / 2.6);
        const e = 1 - (1 - u) * (1 - u);
        const tx = x + from * half * (1 - 2 * e);
        const wob = kind === 2 ? Math.sin(t * 12) * 0.08 : Math.sin(t * 20) * 0.03;
        w.cam.place(toy, tx, z + wob * 3);
        // The car is built along z, the duck and robot along x.
        toy.rotation.y = (kind === 0 ? Math.PI / 2 : 0) + (from < 0 ? 0 : Math.PI);
        toy.rotation.z = wob;
        bend(sender, 0, 0);
        arms(sender, 0, 0);
        catcher.armR.rotation.x = catcher.armL.rotation.x = -0.6;
        if (u >= 1) {
          from = -from;
          wind = rng.range(1.5, 3);
        }
      },
    };
    return self;
  },
};

// ---- Spinning tops: spin, wobble, topple, and again --------------------------------

export const tops: ActivityDef = {
  id: 'tops',
  packUp: true, // portable test gear: taken apart and put away before they leave
  radius: 2,
  weight: 1.1,
  spawn(w, x, z, rng) {
    const crew = new Crew(w, x, z, 2);
    const f = crew.add(elf(rng), x - 0.9, z - 0.3, 1.2);
    bend(f, 0.4, 0.8);
    const top = new THREE.Group();
    const p = into(top);
    const a = rng.pick(TOY_COLS);
    const b = rng.pick(TOY_COLS);
    // A top is two stacked squares turned 45 degrees: from above it reads as a star.
    p(0.06, 0.2, 0.06, 0x3a3434, 0, 0, 0);
    p(0.6, 0.22, 0.6, a, 0, 0.16, 0);
    p(0.6, 0.22, 0.6, b, 0, 0.16, 0, Math.PI / 4);
    p(0.3, 0.2, 0.3, a, 0, 0.38, 0);
    p(0.08, 0.2, 0.08, 0x8a5a34, 0, 0.58, 0);
    const pivot = new THREE.Group();
    pivot.add(top);
    w.cam.place(pivot, x + 0.4, z);
    w.scene.add(pivot);
    let spin = 0;
    let fall = 0;
    let wait = rng.range(1.5, 2.5);
    pivot.rotation.z = 1.35; // it starts lying on the floor, waiting to be stood up
    let ang = 0;
    const self: Activity = {
      update(dt, t) {
        if (self.ending && (wait > 0)) return void (self.done = true);
        if (crew.attend(dt, t)) return;
        if (wait > 0) {
          // It lies where it fell; the elf reaches over, stands it up and sets it spinning with a flick of the wrist.
          wait -= dt;
          f.armR.rotation.x = -1.0 - Math.max(0, Math.sin(wait * 6)) * 0.5;
          const up = Math.min(1, Math.max(0, 1 - wait / 0.6));
          pivot.rotation.set(0, 0, 1.35 * (1 - up));
          w.cam.place(pivot, x + 0.4, z, Math.sin(up * Math.PI) * 0.35);
          if (wait <= 0) {
            pivot.rotation.set(0, 0, 0);
            spin = rng.range(14, 20);
            fall = 0;
            w.sound('tap', x, z);
          }
          return;
        }
        arms(f, -0.3, -0.5);
        bend(f, 0.4, 0.8);
        if (spin > 0) {
          spin = Math.max(0, spin - dt * rng.range(1.2, 1.6));
          ang += spin * dt;
          top.rotation.y = ang;
          // Precession: as it slows, the lean grows and circles round.
          const lean = Math.min(0.5, 2.2 / (spin + 2)) - 0.1;
          pivot.rotation.set(Math.cos(t * 3) * Math.max(0, lean), 0, Math.sin(t * 3) * Math.max(0, lean));
          return;
        }
        fall += dt * 2;
        pivot.rotation.z = Math.min(1.35, fall * fall);
        if (fall > 2.5) {
          wait = rng.range(1, 2.5);
          w.sound('wood', x, z);
        }
      },
    };
    return self;
  },
};

// ---- Bouncy balls: bouncing on the spot, or tossed between two elves -------------

export const balls: ActivityDef = {
  id: 'balls',
  packUp: true, // portable test gear: taken apart and put away before they leave
  radius: 2.6,
  weight: 1,
  spawn(w, x, z, rng) {
    const crew = new Crew(w, x, z, 2.6);
    const pair = rng.chance(0.55);
    const elves = pair ? [crew.add(elf(rng), x - 1.6, z, Math.PI / 2), crew.add(elf(rng), x + 1.6, z, -Math.PI / 2)] : [crew.add(elf(rng), x, z - 0.4, 0)];
    const ball = toyGroup('ball', rng.pick(TOY_COLS), rng.pick(TOY_COLS), 0.75);
    w.scene.add(ball);
    let u = rng.range(0, 1);
    let dir = 1;
    const bounce = new Beat(1);
    const self: Activity = {
      update(dt, t) {
        if (self.ending && (pair ? u <= 0 || u >= 1 : Math.abs(Math.sin(u * Math.PI)) < 0.08)) {
          // Set the ball down on the floor before going (never leave it in mid-air).
          const fx = pair ? x + (u >= 1 ? 1.0 : -1.0) : x;
          w.cam.place(ball, fx, z + 0.5, 0);
          elves.forEach((f) => arms(f, 0));
          return void (self.done = true);
        }
        if (crew.attend(dt, t)) return;
        if (pair) {
          // A lob: a parabola from one pair of hands to the other.
          u += (dt / 1.6) * dir;
          if (self.ending) u = Math.min(1, Math.max(0, u));
          if (!self.ending && (u > 1 || u < 0)) {
            dir = -dir;
            u = Math.min(1, Math.max(0, u));
            w.sound('puff', x, z);
          }
          const bx = x - 1.2 + 2.4 * u;
          w.cam.place(ball, bx, z, 0.65 + Math.sin(u * Math.PI) * 2.2);
          elves.forEach((f, i) => {
            const near = i === 0 ? 1 - u : u;
            arms(f, -1.2 - near * 0.8);
          });
          return;
        }
        // Dribbling: |sin| makes the bounce, the hand pats on the way down.
        u += dt * 1.4;
        const h = Math.abs(Math.sin(u * Math.PI));
        w.cam.place(ball, x, z + 0.4, h * 1.0);
        elves[0].armR.rotation.x = -0.7 - h * 0.4;
        if (bounce.hit(u)) w.sound('puff', x, z);
      },
    };
    return self;
  },
};

// ---- Toy train: an elf carries the track pieces out of the box and lays a loop of
// them, sets the train on it, watches it go a few laps and run down, then takes the
// train and every piece up again, carries them back and packs them in the box. -------

const SEGS = 12;
const CARRY = 3; // pieces carried at a time
const SPEED = 2.4; // the train elf's brisk little steps

export const train: ActivityDef = {
  id: 'train',
  radius: 3.8,
  weight: 1.3,
  packUp: true,
  spawn(w, x, z, rng) {
    const rx = rng.range(2.4, 3.0);
    const rz = rng.range(1.5, 1.9);
    // The toy box the track and train come out of (brought in when they arrive),
    // a little station and a toy tree.
    const boxAt = { x: rx + 1.0, z: -rz - 0.6 };
    furniture(w, x, z, (p, cut) => {
      p(1.2, 0.5, 0.8, rng.pick([0xa8302c, 0x2f6a44, 0x2c3f78]), boxAt.x, 0, boxAt.z);
      p(1.24, 0.08, 0.84, 0xe8c040, boxAt.x, 0.5, boxAt.z);
      p(1.2, 0.6, 0.08, rng.pick([0xa8302c, 0x2f6a44, 0x2c3f78]), boxAt.x, 0.5, boxAt.z - 0.44, 0); // the open lid
      cut();
      p(1.0, 0.5, 0.6, rng.pick([0xc8343a, 0x2f6a44, 0xe8c040]), 0, 0, -rz - 0.8);
      p(1.2, 0.12, 0.8, 0x5a3a24, 0, 0.5, -rz - 0.8);
      p(0.2, 0.2, 0.06, 0xf4f0e6, 0, 0.62, -rz - 0.38); // the station clock
      cut();
      p(0.7, 0.9, 0.5, rng.pick(TOY_COLS), -rx * 0.3, 0, 0.1); // a toy tree in the middle
      p(0.4, 0.4, 0.3, 0x2f7a4a, -rx * 0.3, 0.9, 0.1);
    });
    // The track: SEGS pieces (3 sleepers and their rails each), each its own
    // mesh so it can be laid and taken up one at a time. A piece not yet laid is in the
    // box (a counted Stock) or in the elf's arms: it shows on the ground only once laid.
    const segs: THREE.Mesh[] = [];
    const ring: { x: number; z: number; a: number }[] = [];
    for (let k = 0; k < SEGS; k++) {
      const b = new Batch();
      for (let j = 0; j < 3; j++) {
        const a = ((k * 3 + j + 0.5) / (SEGS * 3)) * Math.PI * 2;
        const tx = Math.cos(a) * rx;
        const tz = Math.sin(a) * rz;
        // One angle lines up both: a sleeper's length with the normal, a rail's with the tangent.
        const r = Math.atan2(-Math.sin(a) * rx, Math.cos(a) * rz);
        const nl = Math.hypot(Math.cos(a) * rz, Math.sin(a) * rx);
        const nx = (Math.cos(a) * rz) / nl;
        const nz = (Math.sin(a) * rx) / nl;
        b.put(0.7, 0.06, 0.16, 0x6a4a34, tx, 0, tz, r);
        for (const q of [-0.25, 0.25]) b.put(0.08, 0.08, 0.5, 0xa8a8b0, tx + nx * q, 0.06, tz + nz * q, r);
      }
      const m = b.build(w.scene)!;
      m.position.set(x, 0, z);
      m.visible = false;
      segs.push(m);
      const am = ((k + 0.5) / SEGS) * Math.PI * 2;
      ring.push({ x: x + Math.cos(am) * (rx + 0.9), z: z + Math.sin(am) * (rz + 0.9), a: am });
    }
    const cars: THREE.Group[] = [];
    const n = rng.int(2, 4);
    for (let i = 0; i < n; i++) {
      const g = i === 0 ? toyGroup('train', rng.pick(TOY_COLS), rng.pick(TOY_COLS), 0.9) : solid((q) => {
        const c = rng.pick(TOY_COLS);
        q(0.7, 0.12, 0.36, 0x2a2a30, 0, 0.08, 0);
        q(0.62, 0.34, 0.34, c, 0, 0.2, 0);
        q(0.16, 0.16, 0.4, 0x2a2a30, -0.2, 0, 0), q(0.16, 0.16, 0.4, 0x2a2a30, 0.2, 0, 0);
        if (rng.chance(0.5)) q(0.3, 0.2, 0.2, rng.pick(TOY_COLS), 0, 0.54, 0);
      });
      g.visible = false;
      w.scene.add(g);
      cars.push(g);
    }
    const crew = new Crew(w, x, z, 3.8);
    const home = { x: x + rx + 1.0, z: z + rz * 0.6 };
    const f = crew.add(elf(rng), home.x, home.z, -2.2);
    const pos = { ...home };
    const boxW = { x: x + boxAt.x - 0.9, z: z + boxAt.z + 0.3 };
    const hop = new Hop(cars[0], 0.8, 0.6);
    // The pieces in the box: a counted stock (the pile in the box shows a few of them).
    const heap = Array.from({ length: 4 }, () => solid((p) => (p(0.9, 0.07, 0.5, 0x6a4a34, 0, 0, 0), p(0.08, 0.08, 0.5, 0xa8a8b0, -0.25, 0.07, 0), p(0.08, 0.08, 0.5, 0xa8a8b0, 0.25, 0.07, 0))));
    const pile = new THREE.Group();
    heap.forEach((g, k) => ((g.position.y = k * 0.09), pile.add(g)));
    w.cam.place(pile, x + boxAt.x, z + boxAt.z, 0.1);
    w.scene.add(pile);
    const box = w.addStock(new Stock({
      name: 'track', x: x + boxAt.x, z: z + boxAt.z, y: 0.5, n: SEGS, cap: SEGS,
      stand: { x: x + boxAt.x - 0.9, z: z + boxAt.z + 0.3 },
      show: (n) => reveal(pile, Math.ceil(n / 3)),
    }));
    // The pieces in her arms.
    const armful = new THREE.Group();
    for (let k = 0; k < CARRY; k++) {
      const g = solid((p) => (p(0.9, 0.07, 0.5, 0x6a4a34, 0, 0, 0), p(0.08, 0.08, 0.5, 0xa8a8b0, -0.25, 0.07, 0), p(0.08, 0.08, 0.5, 0xa8a8b0, 0.25, 0.07, 0)));
      g.position.y = k * 0.1;
      armful.add(g);
    }
    armful.position.set(0, 0.45, 0.5);
    f.torso.add(armful);
    let held = 0;
    reveal(armful, 0);
    const dir = rng.chance(0.5) ? 1 : -1;
    // Lay from the piece nearest the box, round the loop.
    const start = ring.reduce((bi, r, i) => (Math.hypot(r.x - boxW.x, r.z - boxW.z) < Math.hypot(ring[bi].x - boxW.x, ring[bi].z - boxW.z) ? i : bi), 0);
    const order = segs.map((_, i) => (start + i * dir + SEGS * 4) % SEGS);
    let phase: 'lay' | 'cars' | 'run' | 'unload' | 'lift' | 'home' = 'lay';
    let i = 0;
    let crouch = 0;
    let u = ring[order[0]].a + Math.PI * 0.2 * dir;
    let u0 = u; // where the train started: it runs `laps` times round from here
    let laps = 2;
    let lastLap = 0;
    const carAt = (k: number) => {
      const a = u - k * 0.36 * dir;
      return { a, x: x + Math.cos(a) * rx, z: z + Math.sin(a) * rz };
    };
    const placeCar = (g: THREE.Object3D, k: number) => {
      const c = carAt(k);
      w.cam.place(g, c.x, c.z);
      g.rotation.y = Math.atan2(-Math.cos(c.a) * rz * dir, -Math.sin(c.a) * rx * dir);
    };
    const kneel = (dt: number, k: number): boolean => {
      // A short crouch with a tap: setting a piece down or picking it up.
      crouch += dt;
      bend(f, 0.5, 0.7 * Math.sin(Math.min(1, crouch / 0.35) * Math.PI));
      arms(f, -1.0 - Math.sin(Math.min(1, crouch / 0.35) * Math.PI) * 0.4);
      if (crouch < 0.35) return false;
      crouch = 0;
      bend(f, 0);
      void k;
      return true;
    };
    // To the box: true once she stands there (facing it).
    const atBox = (dt: number): boolean => {
      if (!stepTo(w, f, pos, boxW.x, boxW.z, dt, SPEED)) return false;
      f.group.rotation.y = Math.atan2(x + boxAt.x - pos.x, z + boxAt.z - pos.z);
      return true;
    };
    const self: Activity = {
      update(dt, t) {
        if (self.ending && phase === 'run') (phase = 'unload'), (i = cars.length - 1);
        // Told to wrap up with only some of the cars out: take back the ones on the rails.
        if (self.ending && phase === 'cars' && !hop.busy) (phase = i > 0 ? 'unload' : 'lift'), (i = i > 0 ? i - 1 : SEGS - 1);
        // The story ends here: everything is back in the box and she goes.
        if (phase === 'home' && stepTo(w, f, pos, home.x, home.z, dt, SPEED)) return void (self.done = true);
        if (crew.attend(dt, t)) return;
        switch (phase) {
          case 'lay': {
            // Out of the box with up to three pieces, round the loop laying them one by one.
            if (held === 0) {
              if (!atBox(dt)) return;
              arms(f, -1.0);
              if (!kneel(dt, i)) return;
              const n = Math.min(CARRY, SEGS - i);
              if (!box.take(n)) return;
              held = n;
              reveal(armful, held);
              w.sound('wood', x, z);
              return;
            }
            // Walk to the next piece's place, kneel, lay it (tap).
            const r = ring[order[i]];
            arms(f, -1.2);
            if (!stepTo(w, f, pos, r.x, r.z, dt, SPEED)) return;
            f.group.rotation.y = Math.atan2(x - pos.x, z - pos.z);
            if (!kneel(dt, i)) return;
            segs[order[i]].visible = true;
            reveal(armful, --held);
            w.sound('tap', r.x, r.z);
            if (++i >= SEGS) (phase = 'cars'), (i = 0);
            return;
          }
          case 'cars': {
            // From the toy box onto the rails, engine first.
            if (hop.busy) {
              if (hop.update(dt)) {
                placeCar(cars[i], i);
                w.sound('wood', x, z);
                if (++i >= cars.length) (phase = 'run'), (u0 = u), (laps = rng.int(2, 3));
              }
              return;
            }
            if (!stepTo(w, f, pos, boxW.x, boxW.z, dt, SPEED)) return;
            f.group.rotation.y = Math.atan2(x - pos.x, z - pos.z);
            arms(f, -1.2);
            const c = carAt(i);
            hop.obj = cars[i];
            hop.start(new THREE.Vector3(x + boxAt.x, 0.5, z + boxAt.z), new THREE.Vector3(c.x, 0, c.z), 1.0);
            return;
          }
          case 'run': {
            if (Math.hypot(pos.x - home.x, pos.z - home.z) > 0.05) return void stepTo(w, f, pos, home.x, home.z, dt, SPEED);
            // A few laps, easing to a stop as the spring runs down.
            const togo = laps * Math.PI * 2 - Math.abs(u - u0);
            if (togo <= 0) return void ((phase = 'unload'), (i = cars.length - 1));
            u += dt * 0.55 * dir * Math.min(1, 0.2 + togo / 1.5);
            bend(f, 0.3, 0.9);
            arms(f, -0.4);
            cars.forEach((g, k) => placeCar(g, k));
            // The watching elf's head follows the engine round.
            f.group.rotation.y += turn(f.group.rotation.y, Math.atan2(cars[0].position.x - f.group.position.x, cars[0].position.z - f.group.position.z)) * Math.min(1, dt * 2);
            // The wheels click over the joints (a gentle beat), a bell each lap.
            const joint = Math.floor((u * dir * SEGS) / (Math.PI * 2));
            if (joint !== lastLap) {
              lastLap = joint;
              w.sound(joint % SEGS === 0 ? 'chime' : 'tap', x, z);
            }
            return;
          }
          case 'unload': {
            // Cars back into the box, last first.
            if (hop.busy) {
              if (hop.update(dt)) {
                cars[i].visible = false;
                w.sound('wood', x, z);
                if (--i < 0) (phase = 'lift'), (i = SEGS - 1), (held = 0);
              }
              return;
            }
            bend(f, 0);
            const c = cars[i].position;
            if (!stepTo(w, f, pos, c.x + 0.6, c.z + 0.6, dt, SPEED)) return;
            hop.obj = cars[i];
            hop.start(cars[i].position, new THREE.Vector3(x + boxAt.x, 0.5, z + boxAt.z), 0.8);
            return;
          }
          case 'lift': {
            // Round the loop again, taking up each piece (the last laid comes up first), three
            // at a time, and carrying them back to the box.
            if (held >= CARRY || (i < 0 && held > 0)) {
              arms(f, -1.2);
              if (!atBox(dt)) return;
              if (!kneel(dt, i)) return;
              box.put(1);
              reveal(armful, --held);
              w.sound('wood', x, z);
              return;
            }
            if (i < 0) return void (phase = 'home');
            const r = ring[order[i]];
            arms(f, held > 0 ? -1.2 : 0);
            if (!stepTo(w, f, pos, r.x, r.z, dt, SPEED)) return;
            f.group.rotation.y = Math.atan2(x - pos.x, z - pos.z);
            if (!kneel(dt, i)) return;
            segs[order[i]].visible = false;
            reveal(armful, ++held);
            w.sound('tap', r.x, r.z);
            i--;
            return;
          }
        }
      },
    };
    box.owner = self;
    return self;
  },
};

// ---- Rocking horse: one rides, one watches with a clipboard -------------------------

export const rocking: ActivityDef = {
  id: 'rocking',
  packUp: true, // portable test gear: taken apart and put away before they leave
  radius: 2.6,
  weight: 1,
  spawn(w, x, z, rng) {
    const horse = new THREE.Group();
    const p = into(horse);
    const coat = rng.pick([0xf4f0e6, 0x8a5a34, 0x3a3434, 0xd8b07a, 0xb83a3a]);
    const mane = rng.pick([0x3a2a24, 0xf2d04a, 0xf4f4f0, 0xc8343a]);
    p(2.4, 0.16, 0.18, 0xa8302c, 0, 0, 0.45), p(2.4, 0.16, 0.18, 0xa8302c, 0, 0, -0.45);
    for (const sx of [-0.6, 0.6]) for (const sz of [-0.4, 0.4]) p(0.16, 0.6, 0.16, coat, sx, 0.15, sz);
    p(1.6, 0.6, 0.7, coat, 0, 0.7, 0);
    p(0.5, 0.9, 0.5, coat, 0.85, 1.0, 0);
    p(0.6, 0.35, 0.4, coat, 1.15, 1.6, 0);
    p(0.2, 0.7, 0.55, mane, 0.65, 1.2, 0);
    p(0.2, 0.5, 0.3, mane, -0.85, 0.8, 0);
    p(0.6, 0.08, 0.8, 0xc8343a, 0, 1.3, 0); // saddle
    const rock = new THREE.Group();
    rock.add(horse);
    rock.rotation.y = rng.chance(0.5) ? 0 : Math.PI;
    w.cam.place(rock, x, z);
    w.scene.add(rock);
    // The rider is its own top-level figure (not a child of the horse) so the
    // engine can walk it in and out; each frame it is set onto the saddle.
    const crew = new Crew(w, x, z, 2.6);
    const face = rock.rotation.y + Math.PI / 2;
    const rider = crew.add(elf(rng), x, z, face);
    const judge = crew.add(elf(rng), x + rng.pick([-1, 1]) * 1.6, z + 1.2, rng.pick([2.5, -2.5]));
    const board = new THREE.Group();
    into(board)(0.5, 0.06, 0.7, 0xf0e8d0, 0, 0, 0);
    board.position.set(0, -0.6, 0.35);
    judge.armL.add(board);
    let phase = rng.range(0, 6);
    const off = new Hop(rider.group, 0.7, 0.4);
    const self: Activity = {
      update(dt, t) {
        if (self.done) return;
        if (off.busy) {
          // Climbing down off the horse before they go (never left in the saddle).
          if (off.update(dt)) {
            rider.group.rotation.set(0, face, 0);
            bend(rider, 0);
            arms(rider, 0);
            horse.rotation.z = 0;
            horse.position.x = 0;
            self.done = true;
          }
          return;
        }
        if (self.ending && Math.abs(Math.sin(phase)) < 0.15) {
          off.start(rider.group.position, new THREE.Vector3(x + Math.sin(face + Math.PI / 2) * 0.2, 0, z + 0.9), 0.7);
          return;
        }
        if (crew.attend(dt, t)) return;
        phase += dt * 2.2;
        // Rock about the rockers' contact point: a tilt plus a little roll.
        horse.rotation.z = Math.sin(phase) * 0.22;
        horse.position.x = -Math.sin(phase) * 0.15;
        const fwd = rock.rotation.y === 0 ? 1 : -1;
        w.cam.place(rider.group, x - 0.1 * fwd - Math.sin(phase) * 0.15 * fwd, z, 0.75 + Math.abs(Math.sin(phase)) * 0.06);
        rider.group.rotation.set(0, face, 0);
        rider.group.rotateX(-Math.sin(phase) * 0.22); // lean with the rock
        bend(rider, 0.1, 1);
        arms(rider, -1.2);
        rider.torso.rotation.x = 0.1 + Math.sin(phase) * 0.1;
        judge.armL.rotation.x = -1.1;
        judge.armR.rotation.x = -1.0 + Math.max(0, Math.sin(t * 5)) * 0.25 * (Math.sin(t * 0.7) > 0 ? 1 : 0);
        judge.torso.rotation.x = Math.max(0, Math.sin(t * 1.3)) * 0.15; // a nod
      },
    };
    return self;
  },
};

// ---- Toy soldier march: a wind-up soldier marches a square, an elf follows it ------

const CORNERS = [[-1, -1], [1, -1], [1, 1], [-1, 1]];

export const march: ActivityDef = {
  id: 'march',
  packUp: true, // portable test gear: taken apart and put away before they leave
  radius: 2.4,
  weight: 0.8,
  spawn(w, x, z, rng) {
    const sol = new THREE.Group();
    const p = into(sol);
    const coat = rng.pick([0xc8343a, 0x2c3f78, 0x2f6a44]);
    const legL = new THREE.Group();
    const legR = new THREE.Group();
    into(legL)(0.14, 0.3, 0.14, 0x2a2a30, 0, -0.3, 0);
    into(legR)(0.14, 0.3, 0.14, 0x2a2a30, 0, -0.3, 0);
    legL.position.set(-0.1, 0.3, 0);
    legR.position.set(0.1, 0.3, 0);
    sol.add(legL, legR);
    p(0.4, 0.4, 0.3, coat, 0, 0.3, 0);
    p(0.3, 0.26, 0.28, 0xf0c8a0, 0, 0.7, 0);
    p(0.32, 0.4, 0.3, 0x2a2a30, 0, 0.96, 0); // tall hat
    p(0.06, 0.06, 0.06, 0xf2d04a, 0, 1.0, 0.16);
    sol.scale.setScalar(1.3);
    w.scene.add(sol);
    const crew = new Crew(w, x, z, 2.4);
    const f = crew.add(elf(rng), x, z + 1.8, Math.PI);
    bend(f, 0.35, 0.6);
    const side = rng.range(1.6, 2.2);
    let u = rng.range(0, 4); // distance marched, in sides of the square (never wrapped: it just keeps going on)
    let spring = rng.range(8, 14); // seconds of marching left in the spring
    let winding = 0; // the elf is winding the key
    const step = new Beat(0.25);
    const self: Activity = {
      update(dt, t) {
        // Wrap up only once it has run down (never snatch a marching soldier).
        if (self.ending && spring <= 0 && winding <= 0) return void (self.done = true);
        if (crew.attend(dt, t)) return;
        if (spring <= 0) {
          // Run down: it stands still; the elf steps up, crouches and winds the key, then lets it go.
          winding += dt;
          legL.rotation.x = legR.rotation.x = 0;
          bend(f, 0.5, 0.5);
          f.armR.rotation.x = -1.2 + Math.sin(t * 14) * 0.3;
          if (Math.sin(t * 14) > 0.95) w.sound('tap', x, z);
          if (winding > 2.2 && !self.ending) (spring = rng.range(8, 14)), (winding = 0);
          else if (self.ending && winding > 0.1) return void (self.done = true);
          return;
        }
        // Round a square: straight legs, a crisp 90 degree turn at each corner.
        spring -= dt;
        u += dt * 0.35 * Math.min(1, 0.15 + spring / 1.5);
        const leg = Math.floor(u) % 4;
        const k = u - Math.floor(u);
        const [ax, az] = CORNERS[leg];
        const [bx, bz] = CORNERS[(leg + 1) % 4];
        w.cam.place(sol, x + (ax + (bx - ax) * k) * side * 0.5, z - 0.4 + (az + (bz - az) * k) * side * 0.4);
        sol.rotation.y = Math.atan2(bx - ax, bz - az);
        legL.rotation.x = Math.sin(t * 9) * 0.5;
        legR.rotation.x = -Math.sin(t * 9) * 0.5;
        if (step.hit(t) && rng.chance(0.25)) w.sound('tap', x, z);
        f.group.rotation.y += turn(f.group.rotation.y, Math.atan2(sol.position.x - f.group.position.x, sol.position.z - f.group.position.z)) * Math.min(1, dt * 3);
        f.armR.rotation.x = -0.6 + Math.sin(t * 2) * 0.2;
        bend(f, 0.35, 0.6);
      },
    };
    return self;
  },
};

export const TEST: ActivityDef[] = [windup, tops, balls, train, rocking, march];
