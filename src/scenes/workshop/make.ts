// Making stations: things take shape on the bench. Each keeps a little state
// machine (work beats -> a piece appears -> finished -> carried off -> again)
// so that progress is visible from across the room, and pauses whenever Santa
// or Mrs. Claus visits.
//
// Nothing is conjured: a finished toy is lifted (a Hop) to the row on the floor
// or into a crate; fresh material is fetched from a supply that is already
// there. Rows and crates fill up and stay full (things go in, never vanish out).
// Tool sounds ('tap', 'wood') come on a steady beat: the workshop groove picks
// them up as part of the music.
import * as THREE from 'three';
import { lam } from '../../engine/kit';
import { bend, arms } from '../../engine/actors';
import type { Activity, ActivityDef, World } from '../../engine/world';
import {
  bayOf, Crew, Beat, Hop, elf, hold, tool, toyGroup, reveal, bench, stool, crate, into, WOODS, TOY_COLS, GREY, ToyKind, furniture, benchAt, BENCH_H, RIBBONS, Put,
} from './shop';

const RAW = [0xd8b07a, 0xc89a62]; // fresh-cut wood, before paint
const WOODEN: ToyKind[] = ['horse', 'train', 'boat', 'duck', 'blocks', 'plane', 'soldier', 'xylo'];
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** A toy that can be shown piece by piece (each box a child). */
function pieces(w: World, kind: ToyKind, a: number, b: number, x: number, y: number, z: number, s = 1.2): THREE.Group {
  const g = toyGroup(kind, a, b, s, true);
  w.cam.place(g, x, z, y);
  w.scene.add(g);
  reveal(g, 0);
  return g;
}

/** A row of finished toys beside a station: shown one more each time one is set down. */
function shelfRow(w: World, kind: () => ToyKind, colours: () => [number, number], x: number, y: number, z: number, n: number, dx = 0.9): THREE.Group {
  const row = new THREE.Group();
  for (let i = 0; i < n; i++) {
    const [a, b] = colours();
    const g = toyGroup(kind(), a, b, 1);
    g.position.set(i * dx, 0, 0);
    row.add(g);
  }
  w.cam.place(row, x, z, y);
  w.scene.add(row);
  reveal(row, 0);
  return row;
}

/** World position of a row's i-th slot. */
const slotOf = (row: THREE.Object3D, i: number) => row.children[Math.min(i, row.children.length - 1)].position.clone().add(row.position);

/** Curly wood shavings and a little sawdust heap (pale, around a cut). */
function shavings(p: Put, rng: { range(a: number, b: number): number }, x: number, z: number, n: number, r: number): void {
  for (let i = 0; i < n; i++) p(0.16, 0.05, 0.08, i % 3 ? 0xe8cf98 : 0xd8b880, x + rng.range(-r, r), 0, z + rng.range(-r * 0.6, r * 0.6), rng.range(0, 3));
  p(0.6, 0.06, 0.4, 0xe8d4a4, x, 0, z), p(0.36, 0.06, 0.26, 0xf0dcae, x, 0.06, z);
}

// ---- Carpentry: a sawyer cuts, a joiner assembles a wooden toy ---------------------

export const carpentry: ActivityDef = {
  id: 'carpentry',
  radius: 3,
  weight: 1.5,
  spawn(w, x, z, rng) {
    const wood = rng.pick(WOODS);
    furniture(w, x, z, (p, cut) => {
      // Sawhorses with a plank, a joiner's bench to the right, a stack of boards behind.
      for (const dx of [-1.6, -0.4]) p(0.12, 0.8, 0.7, 0x5a3a24, dx, 0, 0), p(0.16, 0.12, 0.8, 0x5a3a24, dx, 0.8, 0);
      cut();
      p(2.6, 0.14, 0.5, RAW[0], -1.0, 0.92, 0);
      p(0.04, 0.15, 0.5, 0x8a6a4a, -0.8, 0.92, 0); // the pencil line of the cut
      cut();
      bench(p, 1.8, 0.9, 0.8, wood, 1.4, -0.1);
      // Tools on the bench: a mallet, a chisel, a square, a pot of glue.
      p(0.4, 0.14, 0.16, 0x9a6a3e, 0.8, 0.8, -0.3), p(0.08, 0.06, 0.3, 0x7a4a2c, 0.8, 0.84, -0.08);
      p(0.06, 0.04, 0.4, 0xb8bcc4, 2.0, 0.8, -0.3, 0.4);
      p(0.4, 0.03, 0.06, 0xb8bcc4, 1.9, 0.8, 0.15), p(0.06, 0.03, 0.3, 0xb8bcc4, 1.73, 0.8, 0.05);
      p(0.18, 0.2, 0.18, 0xf0ece0, 2.1, 0.8, 0.1), p(0.1, 0.04, 0.1, 0xd8c890, 2.1, 1.0, 0.1);
      cut();
      // Boards to cut from (the supply), and a crate for finished toys.
      for (let i = 0; i < 4; i++) p(2.2, 0.1, 0.4, i % 2 ? RAW[0] : RAW[1], -1.0, i * 0.1, -1.4 + (i % 2) * 0.05);
      cut();
      crate(p, 2.6, 1.0, wood, 0.9);
      cut();
      // Shavings and sawdust heaps under the saw and the bench.
      shavings(p, rng, -1.0, 0.3, 12, 1.0);
      shavings(p, rng, 1.4, 0.6, 6, 0.6);
    });
    bayOf(w).dust.push({ x: x - 0.6, z: z + 0.2, r: 2.6 });
    const crew = new Crew(w, x, z, 3);
    const sawyer = crew.add(elf(rng), x - 1.0, z - 0.8, 0);
    hold(sawyer.armR, tool('saw'));
    const joiner = crew.add(elf(rng), x + 1.4, z - 0.95, 0);
    hold(joiner.armR, tool('hammer'));
    const kind = rng.pick(WOODEN);
    const work = pieces(w, kind, RAW[0], RAW[1], x + 1.2, BENCH_H, z - 0.1);
    const bench0 = work.position.clone();
    const done = shelfRow(w, () => kind, () => [RAW[0], RAW[1]], x + 0.2, 0, z + 0.9, 3, 0.75);
    const hop = new Hop(work, 1.0, 0.8);
    let phase = rng.range(0, 6);
    let made = 0;
    let shown = 0;
    let knock = 0;
    let strokes = 0;
    const stroke = new Beat(Math.PI);
    const self: Activity = {
      update(dt, t) {
        if (self.ending && shown === 0 && !hop.busy) return void (self.done = true);
        if (crew.attend(dt, t)) return;
        if (hop.busy) {
          // The joiner carries the finished toy over: to the row, or into the crate once the row is full.
          joiner.armR.rotation.x = joiner.armL.rotation.x = -1.2;
          if (hop.update(dt)) {
            w.sound('wood', x, z);
            if (made < 3) reveal(done, ++made);
            // The next one starts from fresh boards on the bench.
            work.position.copy(bench0);
            reveal(work, (shown = 0));
          }
          return;
        }
        phase += dt * 2.6;
        // Sawing: the arm pushes and pulls along the cut, the body rocks with it.
        sawyer.armR.rotation.x = -1.0 + Math.sin(phase) * 0.45;
        sawyer.armL.rotation.x = -0.7;
        bend(sawyer, 0.3 + Math.sin(phase) * 0.06);
        knock = Math.max(0, knock - dt * 4);
        joiner.armR.rotation.x = -0.8 - knock * 1.2;
        joiner.armL.rotation.x = -0.9;
        // A saw stroke each half turn ('wood'), and the joiner knocks on every second one.
        if (stroke.hit(phase)) {
          w.sound('wood', x - 1, z);
          if (++strokes % 2 === 0) {
            knock = 1;
            w.sound('tap', x + 1.2, z);
            reveal(work, ++shown);
            if (shown >= work.children.length) {
              w.cue('finish', x, z);
              const to = made < 3 ? slotOf(done, made) : V(x + 2.6, 0.3, z + 1.0);
              hop.start(work.position, to, 1.0);
            }
          }
        }
      },
    };
    return self;
  },
};

// ---- Tinkering: a bright toy gets hammered together, then hops into a crate ---------

export const tinker: ActivityDef = {
  id: 'tinker',
  radius: 0.9, // works at one of the hall's benches (see benchAt)
  needs: ['bench'],
  at: benchAt,
  weight: 2.5,
  max: 2,
  spawn(w, x, z, rng) {
    const wood = rng.pick(WOODS);
    const parts = [rng.pick(TOY_COLS), rng.pick(TOY_COLS)];
    furniture(w, x, z, (p, cut) => {
      p(0.3, 0.3, 0.3, 0x5a5a66, -0.75, 0.8, -0.2), p(0.08, 0.08, 0.4, 0x8a8a94, -0.75, 1.0, -0.2); // vise
      p(0.2, 0.06, 0.5, 0x8a8a94, 0.7, 0.8, 0.2); // spanner
      p(0.06, 0.06, 0.34, 0xd84a3a, 0.9, 0.8, -0.1), p(0.04, 0.04, 0.2, 0xb8bcc4, 0.9, 0.8, 0.16); // screwdriver
      // A tray of parts: wheels, pegs and springs in the toy's colours.
      p(0.6, 0.06, 0.4, 0x6a4a34, 0.65, 0.8, -0.3);
      for (let i = 0; i < 5; i++) p(0.1, 0.08, 0.1, parts[i % 2], 0.45 + (i % 3) * 0.18, 0.86, -0.38 + Math.floor(i / 3) * 0.16);
      cut();
      crate(p, 0.9, 1.3, wood, 1); // in front of the bench, for finished toys
    });
    const crew = new Crew(w, x, z, 1.6);
    const f = crew.add(elf(rng), x, z - 0.95, 0);
    hold(f.armR, tool('hammer'));
    const kinds: ToyKind[] = ['train', 'drum', 'robot', 'jack', 'boat', 'plane', 'xylo'];
    const kind = rng.pick(kinds);
    const col = (): [number, number] => [rng.pick(TOY_COLS), rng.pick(TOY_COLS)];
    const [a, b] = col();
    const work = pieces(w, kind, a, b, x, BENCH_H, z);
    const bench0 = work.position.clone();
    const box = shelfRow(w, () => kind, col, x + 0.65, 0.3, z + 1.3, 3, 0.25);
    const hop = new Hop(work, 1.0, 1.2);
    let phase = rng.range(0, 5);
    let shown = 0;
    let inBox = 0;
    let taps = 0;
    const tap = new Beat(Math.PI * 2);
    const self: Activity = {
      update(dt, t) {
        if (self.ending && !hop.busy && shown === 0) return void (self.done = true);
        if (crew.attend(dt, t)) return;
        if (hop.busy) {
          // The finished toy is lifted from the bench into the crate (it stays in there).
          if (hop.update(dt)) {
            inBox = Math.min(3, inBox + 1);
            reveal(box, inBox);
            work.position.copy(bench0);
            reveal(work, (shown = 0));
            w.sound('wood', x, z);
          }
          return;
        }
        phase += dt * 2.4;
        const up = Math.max(0, Math.sin(phase));
        f.armR.rotation.x = -0.9 - up * 1.1;
        f.armL.rotation.x = -0.8;
        bend(f, 0.25);
        if (tap.hit(phase + Math.PI)) {
          // A tap on every stroke; a new part goes on with every second one.
          w.sound('tap', x, z);
          if (++taps % 2 === 0) reveal(work, ++shown);
          if (shown >= work.children.length) {
            w.cue('finish', x, z);
            hop.start(work.position, V(x + 0.9, 0.2, z + 1.3));
          }
        }
      },
    };
    return self;
  },
};

// ---- Painting: a tray of bare toys becomes colourful, one by one --------------------

export const painting: ActivityDef = {
  id: 'painting',
  radius: 0.9, // works at one of the hall's benches (see benchAt)
  needs: ['bench'],
  at: benchAt,
  weight: 3,
  max: 2,
  spawn(w, x, z, rng) {
    const n = 3;
    const pots = [rng.pick(TOY_COLS), rng.pick(TOY_COLS), rng.pick(TOY_COLS)];
    const kind = rng.pick<ToyKind>(['horse', 'duck', 'doll', 'robot', 'boat', 'drum', 'bear', 'soldier', 'plane']);
    furniture(w, x, z, (p, cut) => {
      pots.forEach((c, i) => {
        // Paint pots with drips running down their sides and a brush in one.
        const px = -0.6 + i * 0.4;
        p(0.3, 0.3, 0.3, 0xd8d8d0, px, 0.8, 0.4);
        p(0.24, 0.04, 0.24, c, px, 1.1, 0.4);
        p(0.06, 0.16, 0.02, c, px - 0.06, 0.96, 0.56), p(0.06, 0.08, 0.02, c, px + 0.08, 1.02, 0.56);
        if (i === 1) p(0.05, 0.4, 0.05, 0xe8d0a0, px + 0.05, 1.1, 0.4);
      });
      p(0.5, 0.04, 0.36, 0xf0ece0, 0.95, 0.8, 0.35); // a palette
      for (let i = 0; i < 3; i++) p(0.1, 0.03, 0.1, pots[i], 0.82 + i * 0.13, 0.84, 0.32);
      cut();
      // Two crates on the floor in front: bare toys to paint (left), painted ones to dry (right).
      crate(p, -1.0, 1.2, rng.pick(WOODS), 0.85);
      for (let i = 0; i < 3; i++) p(0.4, 0.3, 0.4, GREY, -1.15 + i * 0.15, 0.2, 1.2 + (i % 2) * 0.1);
      cut();
      crate(p, 1.0, 1.2, rng.pick(WOODS), 0.85);
      cut();
      // Paint drips and splashes on the floor.
      for (let i = 0; i < 7; i++) p(rng.range(0.1, 0.24), 0.02, rng.range(0.1, 0.2), rng.pick(pots), rng.range(-1.4, 1.4), 0, rng.range(0.5, 1.5));
    });
    const crew = new Crew(w, x, z, 1.6);
    const painters = [crew.add(elf(rng), x - 0.5, z - 1.0, 0)];
    if (rng.chance(0.5)) painters.push(crew.add(elf(rng), x + 0.7, z - 1.0, 0));
    painters.forEach((f, i) => hold(f.armR, tool('brush', pots[i])));
    // Each toy exists twice, bare and painted; painting swaps which one shows.
    const bare: THREE.Group[] = [];
    const done: THREE.Group[] = [];
    const spots: THREE.Vector3[] = [];
    for (let i = 0; i < n; i++) {
      const tx = x - 0.95 + i * 0.95;
      for (const [list, a, b] of [[bare, GREY, 0xa8a49c], [done, rng.pick(pots), rng.pick(TOY_COLS)]] as const) {
        const g = toyGroup(kind, a, b, 1.1);
        w.cam.place(g, tx, z - 0.15, BENCH_H);
        w.scene.add(g);
        list.push(g);
      }
      spots.push(bare[i].position.clone());
    }
    const dry = shelfRow(w, () => kind, () => [rng.pick(pots), rng.pick(TOY_COLS)], x + 0.75, 0.3, z + 1.2, 3, 0.2);
    let cur = 0;
    let dabs = 0;
    let rest = 0;
    let swap = -1; // the tray change: 0..2 painted toys out, 3..5 bare toys in
    let dried = 0;
    const hop = new Hop(done[0], 0.9, 0.9);
    const set = (k: number) => bare.forEach((g, i) => ((g.visible = i >= k), (done[i].visible = i < k)));
    set(0);
    let phase = rng.range(0, 6);
    const dab = new Beat(Math.PI * 2);
    const self: Activity = {
      update(dt, t) {
        if (self.ending && swap < 0 && (rest > 0 || cur === 0)) return void (self.done = true);
        if (crew.attend(dt, t)) return;
        if (swap >= 0) {
          // Changing the tray: each painted toy is lifted into the drying crate,
          // then a bare one comes up from the other crate onto the bench.
          painters[0].armR.rotation.x = painters[0].armL.rotation.x = -1.3;
          bend(painters[0], 0.4);
          if (!hop.busy) {
            const i = swap % 3;
            if (swap < 3) {
              hop.obj = done[i];
              hop.start(spots[i], V(x + 1.0, 0.2, z + 1.2), 0.9);
            } else {
              hop.obj = bare[i];
              hop.start(V(x - 1.0, 0.3, z + 1.2), spots[i], 0.9);
            }
          }
          if (hop.update(dt)) {
            w.sound('wood', x, z);
            if (swap < 3) (done[swap].visible = false), reveal(dry, (dried = Math.min(3, dried + 1)));
            done[swap % 3].position.copy(spots[swap % 3]);
            if (++swap >= 6) (swap = -1), (cur = 0), set(0);
          }
          return;
        }
        if (rest > 0) {
          // A finished tray dries a while, then goes off to the drying crate.
          rest -= dt;
          painters.forEach((f) => arms(f, 0, 0));
          if (rest <= 0) swap = 0;
          return;
        }
        phase += dt * 2.6;
        painters.forEach((f, i) => {
          f.armR.rotation.x = -1.1 + Math.sin(phase + i * 1.3) * 0.25;
          f.armR.rotation.z = Math.sin(phase * 0.5 + i) * 0.15;
          f.armL.rotation.x = -0.7;
          bend(f, 0.35);
          // Lean toward the toy being painted.
          f.group.rotation.y = Math.atan2(done[Math.min(cur, n - 1)].position.x - f.group.position.x, 1.2) * 0.6;
        });
        if (dab.hit(phase)) {
          w.sound('tap', x, z); // the brush knocked on the pot's rim
          if (++dabs >= 3) {
            dabs = 0;
            set(++cur);
            if (cur >= n) {
              rest = 7;
              w.cue('finish', x, z);
            }
          }
        }
      },
    };
    return self;
  },
};

// ---- Sewing: a teddy bear is stitched together, then sits with the others ----------

export const sewing: ActivityDef = {
  id: 'sewing',
  radius: 0.9, // works at one of the hall's benches (see benchAt)
  needs: ['bench'],
  at: benchAt,
  weight: 2.5,
  max: 2,
  spawn(w, x, z, rng) {
    const fur = rng.pick([0xa8763a, 0xc89a5a, 0x8a5a34, 0xe8d8c0, 0xd8a0b0, 0x6a4a3a]);
    const furs = () => [rng.pick([0xa8763a, 0xc89a5a, 0x8a5a34, 0xe8d8c0, 0xd8a0b0]), 0x3a2a24] as [number, number];
    const kind: ToyKind = rng.chance(0.7) ? 'bear' : 'doll';
    furniture(w, x, z, (p, cut) => {
      stool(p, -0.3, -0.95, rng.pick(WOODS));
      cut();
      // A basket of yarn, fabric bolts and spools in front of the bench.
      p(0.8, 0.4, 0.6, 0x9a7a4a, -0.6, 0, 1.2), p(0.84, 0.06, 0.64, 0x7a5a34, -0.6, 0.4, 1.2);
      for (let i = 0; i < 3; i++) p(0.25, 0.25, 0.25, rng.pick(TOY_COLS), -0.82 + i * 0.22, 0.4, 1.2);
      cut();
      for (let i = 0; i < 3; i++) p(0.95, 0.3, 0.3, rng.pick([0xc8343a, 0x2f6a44, 0xe8dcc0, 0x2c3f78, 0xd8a0b0, 0xc89a2c]), 0.7, i * 0.3, 1.1 + (i % 2) * 0.1, 0.1); // fabric bolts
      cut();
      // On the bench: spools of thread, a pin cushion, scissors, a tape measure.
      for (let i = 0; i < 3; i++) p(0.14, 0.2, 0.14, rng.pick(RIBBONS), 0.5 + i * 0.18, BENCH_H, 0.35), p(0.18, 0.03, 0.18, 0xd8b07a, 0.5 + i * 0.18, BENCH_H + 0.2, 0.35);
      p(0.22, 0.14, 0.22, 0xc8343a, -0.9, BENCH_H, 0.3), p(0.04, 0.08, 0.04, 0xd8dce4, -0.86, BENCH_H + 0.14, 0.3);
      p(0.3, 0.03, 0.06, 0x8a8a94, 1.1, BENCH_H, -0.2, 0.3), p(0.3, 0.03, 0.06, 0x8a8a94, 1.1, BENCH_H, -0.2, -0.3);
      p(0.2, 0.08, 0.2, 0xf2d04a, -1.1, BENCH_H, -0.25);
    });
    const crew = new Crew(w, x, z, 1.6);
    const f = crew.add(elf(rng), x - 0.3, z - 0.95, 0, 0.15);
    bend(f, 0.2, 0.7);
    hold(f.armR, tool('needle'));
    const bear = pieces(w, kind, fur, 0x3a2a24, x - 0.3, BENCH_H, z, 1.4);
    const bench0 = bear.position.clone();
    const row = shelfRow(w, () => kind, furs, x + 0.55, BENCH_H, z + 0.1, 3, 0.45); // finished ones sit along the bench
    const hop = new Hop(bear, 0.8, 0.5);
    let phase = rng.range(0, 6);
    let shown = 0;
    let sat = 0;
    let rest = 0;
    let stitches = 0;
    const st = new Beat(Math.PI * 2);
    const self: Activity = {
      update(dt, t) {
        if (self.ending && !hop.busy && (shown === 0 || rest > 0)) return void (self.done = true);
        if (crew.attend(dt, t)) return;
        if (hop.update(dt)) {
          // Sat down with the others (or, once the bench is full, into the basket below).
          if (sat < 3) reveal(row, ++sat);
          bear.position.copy(bench0);
          reveal(bear, (shown = 0));
          w.sound('wood', x, z);
        }
        if (hop.busy) return;
        if (rest > 0) {
          rest -= dt;
          arms(f, -0.4);
          if (rest <= 0) hop.start(bear.position, sat < 3 ? slotOf(row, sat) : V(x - 0.6, 0.4, z + 1.2));
          return;
        }
        bend(f, 0.2, 0.7);
        // Small up-and-down stitches: the needle hand pulls the thread up high.
        phase += dt * 3;
        f.armR.rotation.x = -1.0 - Math.max(0, Math.sin(phase)) * 0.9;
        f.armL.rotation.x = -0.9;
        if (st.hit(phase)) {
          w.sound('tap', x, z);
          if (++stitches % 2 === 0) {
            reveal(bear, ++shown);
            if (shown >= bear.children.length) {
              rest = 3;
              w.cue('finish', x, z);
            }
          }
        }
      },
    };
    return self;
  },
};

// ---- Doll house: two elves build it floor by floor, paint it, and leave it to admire ---

export const dollhouse: ActivityDef = {
  id: 'dollhouse',
  radius: 3,
  weight: 1,
  spawn(w, x, z, rng) {
    const g = new THREE.Group();
    const p = into(g);
    const walls = rng.pick([0xf0d8b0, 0xe8a8b0, 0xb8d8e8, 0xf4f0e6, 0xd8e8b0]);
    const roof = rng.pick([0xa8302c, 0x2f6a44, 0x2c3f78, 0x6a4a3a]);
    const trim = rng.pick([0xf4f4f0, 0x5a3a24, 0xe8c040]);
    // Each child is one step of the build; `paint` is its final colour.
    const paint: number[] = [];
    const add = (w2: number, h: number, d: number, col: number, x2: number, y: number, z2: number, r = 0) => {
      p(w2, h, d, RAW[paint.length % 2], x2, y, z2, r);
      paint.push(col);
    };
    add(2.6, 0.2, 1.6, trim, 0, 0, 0);
    add(2.4, 1.1, 0.12, walls, 0, 0.2, -0.7);
    add(0.12, 1.1, 1.4, walls, -1.15, 0.2, 0), add(0.12, 1.1, 1.4, walls, 1.15, 0.2, 0);
    add(0.6, 0.6, 0.5, rng.pick(TOY_COLS), -0.5, 0.2, -0.3); // a tiny bed and a table inside
    add(0.4, 0.3, 0.4, rng.pick(TOY_COLS), 0.5, 0.2, -0.2);
    add(2.5, 0.12, 1.5, trim, 0, 1.3, 0);
    add(2.4, 1.0, 0.12, walls, 0, 1.42, -0.7);
    add(0.12, 1.0, 1.4, walls, -1.15, 1.42, 0), add(0.12, 1.0, 1.4, walls, 1.15, 1.42, 0);
    add(0.5, 0.4, 0.5, rng.pick(TOY_COLS), 0.5, 1.42, -0.3);
    add(0.5, 0.5, 0.06, 0xb8d8f0, -0.5, 1.6, -0.62); // a window at the back
    add(2.7, 0.3, 1.7, roof, 0, 2.42, 0), add(2.0, 0.3, 1.3, roof, 0, 2.72, 0), add(1.2, 0.3, 0.9, roof, 0, 3.02, 0);
    add(0.3, 0.6, 0.3, 0x8a3a2a, 0.7, 2.9, -0.3);
    w.cam.place(g, x, z - 0.2);
    w.scene.add(g);
    const parts = g.children as THREE.Mesh[];
    const rawMat = parts.map((m) => m.material);
    furniture(w, x, z, (q, cut) => {
      q(3.4, 0.04, 2.4, 0x6a4a34, 0, 0, -0.2); // a dust sheet underneath
      cut();
      // Planks waiting to go in, paint pots, offcuts.
      for (let i = 0; i < 3; i++) q(1.4, 0.08, 0.3, RAW[i % 2], -2.4, i * 0.08, 1.2, 0.2);
      for (let i = 0; i < 2; i++) q(0.3, 0.3, 0.3, 0xd8d8d0, 2.3 + i * 0.4, 0, 1.0), q(0.24, 0.04, 0.24, i ? roof : walls, 2.3 + i * 0.4, 0.3, 1.0);
      for (let i = 0; i < 5; i++) q(0.16, 0.04, 0.08, 0xe8cf98, rng.range(-2, 2), 0, rng.range(0.9, 1.4), rng.range(0, 3));
    });
    const crew = new Crew(w, x, z, 3);
    const a = crew.add(elf(rng), x - 1.9, z - 0.4, Math.PI / 2);
    const b = crew.add(elf(rng), x + 1.9, z - 0.2, -Math.PI / 2);
    hold(a.armR, tool('hammer'));
    hold(b.armR, tool('brush', walls));
    let built = 0;
    let painted = 0;
    let clock = rng.range(0, 2);
    let admire = 0;
    reveal(g, 0);
    const self: Activity = {
      update(dt, t) {
        // A half-built house is never abandoned: wrap up only before starting or once it is done.
        if (self.ending && (built === 0 || admire > 0)) return void (self.done = true);
        if (crew.attend(dt, t)) return;
        if (admire > 0) {
          // Step back and admire it; then the story is told: they leave it standing.
          admire -= dt;
          arms(a, 0, 0), arms(b, 0, -0.3);
          a.torso.rotation.x = b.torso.rotation.x = -0.1;
          if (admire <= 0) self.done = true;
          return;
        }
        clock += dt;
        const building = built < parts.length;
        const pace = building ? 1.8 : 1.2;
        const s = Math.sin((clock * Math.PI * 2) / pace * 2);
        a.armR.rotation.x = -1.2 - Math.max(0, s) * 0.9;
        b.armR.rotation.x = building ? -2.2 + s * 0.3 : -1.4 + s * 0.4;
        b.armL.rotation.x = -1.6;
        if (building && Math.abs(clock - pace / 2) < dt / 2 + 1e-4) w.sound('tap', x, z); // an off-beat knock
        if (clock < pace) return;
        clock = 0;
        if (building) {
          reveal(g, ++built);
          w.sound('wood', x, z);
        } else if (painted < parts.length) {
          // Never tint a shared lam() material: swap in the painted one instead.
          parts[painted].material = lam(paint[painted]);
          painted++;
          w.sound('tap', x, z);
        } else {
          admire = 10;
          w.cue('finish', x, z);
          void rawMat;
        }
      },
    };
    return self;
  },
};

// ---- Ribbon machine: an elf turns a crank, spools spin, a reel fills up ------------

export const ribbons: ActivityDef = {
  id: 'ribbons',
  radius: 2.4,
  weight: 1,
  spawn(w, x, z, rng) {
    const cols = [rng.pick(TOY_COLS), rng.pick([0xc8343a, 0x2f8a4a, 0xf2d04a]), rng.pick(TOY_COLS)];
    furniture(w, x, z, (p, cut) => {
      // A tall frame holding three spools, and a basket for full reels.
      p(0.2, 1.8, 0.2, 0x5a3a24, -1.0, 0, 0), p(0.2, 1.8, 0.2, 0x5a3a24, 1.0, 0, 0);
      p(2.2, 0.16, 0.3, 0x5a3a24, 0, 1.8, 0);
      cut();
      p(2.2, 0.6, 0.8, rng.pick(WOODS), 0, 0, 0.1);
      for (let i = 0; i < 3; i++) p(0.12, 1.1, 0.06, cols[i], -0.6 + i * 0.6, 0.6, 0.42); // ribbons running down
      cut();
      p(0.9, 0.4, 0.9, 0x9a7a4a, 1.7, 0, 0.6), p(0.94, 0.06, 0.94, 0x7a5a34, 1.7, 0.4, 0.6);
      cut();
      // Empty spools waiting on a peg (the supply), and loose ribbon curls.
      p(0.1, 0.8, 0.1, 0x5a3a24, -1.7, 0, -0.5);
      for (let i = 0; i < 3; i++) p(0.36, 0.14, 0.36, 0xd8b07a, -1.7, 0.1 + i * 0.16, -0.5);
      for (let i = 0; i < 4; i++) p(0.3, 0.02, 0.08, cols[i % 3], rng.range(-1, 1.5), 0, rng.range(0.7, 1.3), rng.range(0, 3));
    });
    // Spools spin (as boxes turning about their axle, the spin reads as a flicker of corners).
    const spools: THREE.Mesh[] = [];
    for (let i = 0; i < 3; i++) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.5, 0.5), lam(cols[i]));
      m.castShadow = true;
      w.cam.place(m, x - 0.6 + i * 0.6, z + 0.1, 1.4);
      w.scene.add(m);
      spools.push(m);
    }
    const crank = new THREE.Group();
    into(crank)(0.1, 0.5, 0.1, 0x3a3434, 0, -0.25, 0);
    w.cam.place(crank, x - 1.15, z + 0.3, 1.0);
    w.scene.add(crank);
    const reel = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.6, 0.6), lam(cols[1]));
    reel.castShadow = true;
    const axle = new THREE.Vector3();
    w.cam.place(reel, x + 0.6, z + 0.45, 0.9);
    axle.copy(reel.position);
    w.scene.add(reel);
    const basket = shelfRow(w, () => 'drum', () => [cols[1], cols[0]], x + 1.45, 0.3, z + 0.6, 3, 0.25);
    basket.scale.setScalar(0.6);
    const crew = new Crew(w, x, z, 1.6);
    const f = crew.add(elf(rng), x - 1.6, z + 0.3, Math.PI / 2);
    const hop = new Hop(reel, 0.9, 0.8);
    let phase = rng.range(0, 6);
    let full = 0;
    let reels = 0;
    let fresh = false; // the hop brings an empty spool from the peg
    const turn = new Beat(Math.PI * 2);
    const self: Activity = {
      update(dt, t) {
        if (self.ending && !hop.busy) return void (self.done = true); // a half-full reel just stays on the machine
        if (crew.attend(dt, t)) return;
        if (hop.busy) {
          f.armR.rotation.x = f.armL.rotation.x = -1.3;
          if (!hop.update(dt)) return;
          w.sound('wood', x, z);
          if (!fresh) {
            // The full reel went into the basket; fetch an empty spool from the peg.
            reels = Math.min(3, reels + 1);
            reveal(basket, reels);
            full = 0;
            reel.scale.set(1, 0.4, 0.4);
            reel.rotation.set(0, 0, 0);
            fresh = true;
            hop.start(V(x - 1.7, 0.6, z - 0.5), axle, 1.2);
          } else fresh = false;
          return;
        }
        phase += dt * 2.2;
        crank.rotation.x = phase;
        // The hand follows the crank handle round and round.
        f.armR.rotation.x = -1.3 + Math.sin(phase) * 0.45;
        f.armL.rotation.x = -0.4;
        for (const s of spools) s.rotation.x = -phase * 1.6;
        full = Math.min(1, full + dt * 0.03);
        reel.scale.set(1, 0.4 + full * 0.8, 0.4 + full * 0.8);
        reel.rotation.x = phase * 0.8;
        if (turn.hit(phase)) {
          w.sound('wood', x, z); // the crank's click, once a turn
          if (full >= 1) {
            w.sound('chime', x, z);
            reel.rotation.set(0, 0, 0);
            hop.start(axle, basket.position.clone().add(new THREE.Vector3(0.25 * 0.6 * Math.min(2, reels), 0.1, 0)), 1.0);
          }
        }
      },
    };
    return self;
  },
};

export const MAKE: ActivityDef[] = [carpentry, tinker, painting, sewing, dollhouse, ribbons];
