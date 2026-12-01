// Testing stations: finished toys get tried out on the floor. These are the
// liveliest corners of the room: things scoot, spin, bounce and circle.
import * as THREE from 'three';
import { bend, arms } from '../../engine/actors';
import type { Activity, ActivityDef } from '../../engine/world';
import {
  Batch, Crew, Beat, elf, into, toyGroup, turn, TOY_COLS,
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
    let wait = rng.range(0.5, 2);
    let ang = 0;
    const self: Activity = {
      update(dt, t) {
        if (self.ending && (wait > 0)) return void (self.done = true);
        if (crew.attend(dt, t)) return;
        if (wait > 0) {
          // Pick it up and set it spinning with a flick of the wrist.
          wait -= dt;
          f.armR.rotation.x = -1.0 - Math.max(0, Math.sin(wait * 6)) * 0.5;
          pivot.rotation.set(0, 0, 0);
          if (wait <= 0) {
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
        if (self.ending && (pair ? u < 0.04 || u > 0.96 : true)) return void (self.done = true);
        if (crew.attend(dt, t)) return;
        if (pair) {
          // A lob: a parabola from one pair of hands to the other.
          u += (dt / 1.6) * dir;
          if (u > 1 || u < 0) {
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

// ---- Toy train: a little loop of track; the train goes round and round -------------

export const train: ActivityDef = {
  id: 'train',
  radius: 3.8,
  weight: 1.3,
  spawn(w, x, z, rng) {
    const rx = rng.range(2.4, 3.2);
    const rz = rng.range(1.5, 2.0);
    const b = new Batch();
    const p = b.put; // drawn around the station's centre, placed below
    // Sleepers around an oval, two rails as rows of short pieces, a little station.
    for (let i = 0; i < 40; i++) {
      const a = (i / 40) * Math.PI * 2;
      const tx = Math.cos(a) * rx;
      const tz = Math.sin(a) * rz;
      // One angle lines up both: a sleeper's length with the normal, a rail's with the tangent.
      const r = Math.atan2(-Math.sin(a) * rx, Math.cos(a) * rz);
      const nl = Math.hypot(Math.cos(a) * rz, Math.sin(a) * rx);
      const nx = (Math.cos(a) * rz) / nl;
      const nz = (Math.sin(a) * rx) / nl;
      p(0.7, 0.06, 0.16, 0x6a4a34, tx, 0, tz, r);
      for (const k of [-0.25, 0.25]) p(0.08, 0.08, 0.5, 0xa8a8b0, tx + nx * k, 0.06, tz + nz * k, r);
    }
    p(1.0, 0.5, 0.6, rng.pick([0xc8343a, 0x2f6a44, 0xe8c040]), 0, 0, -rz - 0.8);
    p(1.2, 0.12, 0.8, 0x5a3a24, 0, 0.5, -rz - 0.8);
    p(0.7, 0.9, 0.5, rng.pick(TOY_COLS), -rx * 0.3, 0, 0.1); // a toy tree in the middle
    b.build(w.scene)?.position.set(x, 0, z); // owned: the engine grows it in from its centre
    const cars: THREE.Group[] = [];
    const n = rng.int(2, 4);
    for (let i = 0; i < n; i++) {
      const g = i === 0 ? toyGroup('train', rng.pick(TOY_COLS), rng.pick(TOY_COLS), 0.9) : new THREE.Group();
      if (i > 0) {
        const q = into(g);
        const c = rng.pick(TOY_COLS);
        q(0.7, 0.12, 0.36, 0x2a2a30, 0, 0.08, 0);
        q(0.62, 0.34, 0.34, c, 0, 0.2, 0);
        if (rng.chance(0.5)) q(0.3, 0.2, 0.2, rng.pick(TOY_COLS), 0, 0.54, 0);
      }
      w.scene.add(g);
      cars.push(g);
    }
    const crew = new Crew(w, x, z, 3.8);
    const f = crew.add(elf(rng), x + rx + 1.0, z + rz * 0.6, -2.2);
    bend(f, 0.3, 0.9);
    let u = rng.range(0, 6);
    const dir = rng.chance(0.5) ? 1 : -1;
    let lastLap = 0;
    const self: Activity = {
      update(dt, t) {
        if (self.ending && (true)) return void (self.done = true);
        if (crew.attend(dt, t)) return;
        u += dt * 0.55 * dir;
        bend(f, 0.3, 0.9);
        cars.forEach((g, i) => {
          const a = u - i * 0.36 * dir;
          const px = Math.cos(a) * rx;
          const pz = Math.sin(a) * rz;
          w.cam.place(g, x + px, z + pz);
          // Face along the track: the derivative of the ellipse.
          g.rotation.y = Math.atan2(-Math.cos(a) * rz * dir, -Math.sin(a) * rx * dir);
        });
        // The watching elf's head follows the engine round.
        f.group.rotation.y += turn(f.group.rotation.y, Math.atan2(cars[0].position.x - f.group.position.x, cars[0].position.z - f.group.position.z)) * Math.min(1, dt * 2);
        const lap = Math.floor((u * dir) / (Math.PI * 2) + 0.25);
        if (lap !== lastLap) {
          lastLap = lap;
          w.sound('chime', x, z); // a little bell as it passes the station
        }
      },
    };
    return self;
  },
};

// ---- Rocking horse: one rides, one watches with a clipboard -------------------------

export const rocking: ActivityDef = {
  id: 'rocking',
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
    const self: Activity = {
      update(dt, t) {
        if (self.ending && (Math.abs(Math.sin(phase)) < 0.15)) return void (self.done = true);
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
    let u = rng.range(0, 4);
    const step = new Beat(0.25);
    const self: Activity = {
      update(dt, t) {
        if (self.ending && (true)) return void (self.done = true);
        if (crew.attend(dt, t)) return;
        // Round a square: straight legs, a crisp 90 degree turn at each corner.
        u = (u + dt * 0.35) % 4;
        const leg = Math.floor(u);
        const k = u - leg;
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
