// Making stations: things take shape on the bench. Each keeps a little state
// machine (work beats -> a piece appears -> finished -> carried off -> again)
// so that progress is visible from across the room, and pauses whenever Santa
// or Mrs. Claus visits.
//
// Everything has a source and an outcome: each toy takes its material from a
// counted stock at the bench (planks, blanks, bolts: a hauler brings more in
// through the door when it runs low) and a finished toy is lifted (a Hop) onto
// a counted output stock (a row, a rack, a crate). When that is full the maker
// WAITS holding the finished toy until a hauler has carried a load out through
// the door. Nothing is conjured, nothing is discarded.
// Tool sounds ('tap', 'wood') come on a steady beat: the workshop groove picks
// them up as part of the music.
import * as THREE from 'three';
import { lam } from '../../engine/kit';
import { bend, arms } from '../../engine/actors';
import { Stock, haul, DOOR } from '../../engine/stock';
import type { HaulOpts } from '../../engine/stock';
import type { Activity, ActivityDef, World } from '../../engine/world';
import {
  bayOf, Crew, Beat, Hop, ShowOff, elf, hold, tool, toyGroup, reveal, bench, stool, crate, into, solid, toy, WOODS, TOY_COLS, TOY_KINDS, GREY, ToyKind, furniture, benchFor, blow, BENCH_H, RIBBONS, Put,
} from './shop';
import { lookUp, pieces as heap, toyCrate } from './flow';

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
function shelfRow(w: World, kind: () => ToyKind, colours: () => [number, number], x: number, y: number, z: number, n: number, dx = 0.9, cols = n, dz = 0.3): THREE.Group {
  const row = new THREE.Group();
  for (let i = 0; i < n; i++) {
    const [a, b] = colours();
    const g = toyGroup(kind(), a, b, 1);
    g.position.set((i % cols) * dx, 0, Math.floor(i / cols) * dz);
    row.add(g);
  }
  w.cam.place(row, x, z, y);
  w.scene.add(row);
  reveal(row, 0);
  return row;
}

/** World position of a row's i-th slot. */
const slotOf = (row: THREE.Object3D, i: number) => row.children[Math.min(i, row.children.length - 1)].position.clone().multiplyScalar(row.scale.x).add(row.position);

/** Curly wood shavings and a little sawdust heap (pale, around a cut). */
function shavings(p: Put, rng: { range(a: number, b: number): number }, x: number, z: number, n: number, r: number): void {
  for (let i = 0; i < n; i++) p(0.16, 0.05, 0.08, i % 3 ? 0xe8cf98 : 0xd8b880, x + rng.range(-r, r), 0, z + rng.range(-r * 0.6, r * 0.6), rng.range(0, 3));
  p(0.6, 0.06, 0.4, 0xe8d4a4, x, 0, z), p(0.36, 0.06, 0.26, 0xf0dcae, x, 0.06, z);
}

// ---- Carpentry: a sawyer cuts boards, a joiner builds a big wooden toy -------------
// Hero: the toy on the joiner's bench, growing a piece per hammer blow. When
// it's done the joiner holds it up overhead, then sets it in the row on the floor.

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
      p(2.6, 0.14, 0.6, RAW[0], -1.0, 0.92, 0);
      p(0.04, 0.15, 0.6, 0x8a2a2a, -0.8, 0.92, 0); // the pencil line of the cut
      cut();
      bench(p, 2.0, 1.0, 0.8, wood, 1.4, -0.1);
      p(0.4, 0.14, 0.16, 0x9a6a3e, 0.6, 0.8, -0.4), p(0.06, 0.04, 0.4, 0xb8bcc4, 2.2, 0.8, -0.4, 0.4);
      p(0.18, 0.2, 0.18, 0xf0ece0, 2.2, 0.8, 0.25), p(0.1, 0.04, 0.1, 0xd8c890, 2.2, 1.0, 0.25);
      cut();
      crate(p, 2.9, 1.2, wood, 0.9);
      cut();
      shavings(p, rng, -1.0, 0.3, 14, 1.1);
      shavings(p, rng, 1.4, 0.7, 8, 0.7);
    });
    bayOf(w).dust.push({ x: x - 0.6, z: z + 0.2, r: 2.6 });
    const crew = new Crew(w, x, z, 3);
    const sawyer = crew.add(elf(rng), x - 1.0, z - 0.85, 0);
    hold(sawyer.armR, tool('saw'));
    const joiner = crew.add(elf(rng), x + 1.4, z - 1.05, 0);
    hold(joiner.armR, tool('hammer'));
    const kind = rng.pick(WOODEN);
    const work = pieces(w, kind, RAW[0], RAW[1], x + 1.3, BENCH_H, z - 0.05, 1.9);
    const bench0 = work.position.clone();
    const done = shelfRow(w, () => kind, () => [RAW[0], RAW[1]], x + 0.1, 0, z + 1.3, 3, 0.9);
    const inCrate = shelfRow(w, () => kind, () => [RAW[0], RAW[1]], x + 2.65, 0.3, z + 1.05, 2, 0.4);
    inCrate.scale.setScalar(0.7);
    // The boards behind the sawyer: a counted stack (a hauler brings more when it runs low).
    const pile = heap(4, (p, i) => p(2.2, 0.1, 0.4, i % 2 ? RAW[0] : RAW[1], 0, i * 0.1, (i % 2) * 0.05));
    w.cam.place(pile, x - 1.0, z - 1.4);
    w.scene.add(pile);
    const planks = w.addStock(new Stock({
      name: 'planks', x: x - 1.0, z: z - 1.4, n: 3, cap: 4, low: 1, stand: { x: x - 1.0, z: z - 2.6 },
      show: (n) => reveal(pile, n),
      slot: (i, out) => out.set(x - 1.0, 0.1 + i * 0.1, z - 1.4),
    }));
    // Finished toys: the row on the floor, then the crate; a hauler carries them out when it fills.
    const shelved = w.addStock(new Stock({
      name: 'woodToys', x: x + 1.5, z: z + 1.3, n: rng.int(0, 2), cap: 5, high: 4, stand: { x: x + 1.4, z: z + 2.7 },
      show: (n) => (reveal(done, Math.min(n, 3)), reveal(inCrate, Math.max(0, n - 3))),
      slot: (i, out) => out.copy(i < 3 ? slotOf(done, i) : slotOf(inCrate, i - 3)),
    }));
    const blank = solid((p) => p(1.6, 0.1, 0.4, RAW[0], 0, 0, 0));
    blank.visible = false;
    w.scene.add(blank);
    const fetch = new Hop(blank, 0.9, 0.8);
    const tmp = new THREE.Vector3();
    let have = false; // a board taken for the toy being built
    const show = new ShowOff(joiner, work);
    let saw = rng.range(0, 6);
    let ham = rng.range(0, 1);
    let shown = 0;
    let rest = 0;
    const stroke = new Beat(Math.PI);
    const self: Activity = {
      update(dt, t) {
        if (self.ending && shown === 0 && !have && !fetch.busy && !show.busy) return void (self.done = true);
        if (crew.attend(dt, t)) return;
        // Sawing: the whole arm drives the saw back and forth, the body rocks with it.
        saw += dt * 3.0;
        sawyer.armR.rotation.x = -1.1 + Math.sin(saw) * 0.75;
        sawyer.armL.rotation.x = -0.6;
        bend(sawyer, 0.35 + Math.sin(saw) * 0.1);
        if (stroke.hit(saw)) w.sound('wood', x - 1, z);
        if (show.busy) return void show.update(dt, t);
        if (fetch.busy) {
          arms(joiner, -1.2, -1.2);
          if (fetch.update(dt)) (blank.visible = false), (have = true), (rest = 0.4), w.sound('wood', x, z);
          return;
        }
        if (rest > 0) {
          rest -= dt;
          arms(joiner, -0.4, -0.6);
          return;
        }
        if (!have) {
          // A board from the stack behind (none left: wait for the hauler).
          arms(joiner, -0.4, -0.6);
          if (planks.take()) fetch.start(planks.slot(planks.n, tmp), bench0, 0.9);
          return;
        }
        if (shown >= work.children.length) {
          // Finished: held up, then onto the shelf; if that is full, wait holding it.
          if (shelved.full) return void arms(joiner, -1.0, -1.1);
          w.cue('finish', x, z);
          show.start(work, shelved.slot(shelved.n, tmp), () => {
            w.sound('wood', x, z);
            shelved.put(1);
            work.position.copy(bench0);
            reveal(work, (shown = 0));
            have = false;
            rest = 1.2;
          });
          return;
        }
        // The joiner: a full overhead swing, down fast; a piece goes on with each blow.
        const was = ham;
        ham += dt / 1.3;
        joiner.armR.rotation.x = blow(ham % 1);
        joiner.armL.rotation.x = -1.0;
        bend(joiner, 0.2);
        if (Math.floor(ham) !== Math.floor(was)) {
          w.sound('tap', x + 1.3, z);
          reveal(work, ++shown);
          rest = 0.35; // a beat between blows
        }
      },
    };
    planks.owner = shelved.owner = self;
    return self;
  },
};

// ---- Tinkering: a bright toy gets hammered together, held up, then into the crate ----

export const tinker: ActivityDef = {
  id: 'tinker',
  radius: 0.9, // works at one of the hall's benches (see benchAt)
  needs: ['bench'],
  at: benchFor('wood'),
  weight: 2.5,
  max: 2,
  spawn(w, x, z, rng) {
    const wood = rng.pick(WOODS);
    const parts = [rng.pick(TOY_COLS), rng.pick(TOY_COLS)];
    furniture(w, x, z, (p, cut) => {
      p(0.3, 0.3, 0.3, 0x5a5a66, -0.95, 0.8, -0.2), p(0.08, 0.08, 0.4, 0x8a8a94, -0.95, 1.0, -0.2); // vise
      p(0.6, 0.06, 0.4, 0x6a4a34, 0.95, 0.8, -0.3);
      for (let i = 0; i < 5; i++) p(0.12, 0.08, 0.12, parts[i % 2], 0.75 + (i % 3) * 0.18, 0.86, -0.38 + Math.floor(i / 3) * 0.16);
      cut();
      crate(p, 0.9, 1.3, wood, 1); // in front of the bench, for finished toys
    });
    const crew = new Crew(w, x, z, 1.6);
    const f = crew.add(elf(rng), x, z - 1.0, 0);
    hold(f.armR, tool('hammer'));
    const kinds: ToyKind[] = ['train', 'drum', 'robot', 'jack', 'boat', 'plane', 'xylo'];
    const kind = rng.pick(kinds);
    const [a, b] = [rng.pick(TOY_COLS), rng.pick(TOY_COLS)];
    const work = pieces(w, kind, a, b, x, BENCH_H, z, 1.7);
    const bench0 = work.position.clone();
    const box = shelfRow(w, () => kind, () => [rng.pick(TOY_COLS), rng.pick(TOY_COLS)], x + 0.55, 0.3, z + 1.3, 4, 0.25);
    // Blanks (cut wood to build from) in a stack on the floor; finished toys in the box.
    const pile = heap(4, (p, i) => p(0.8, 0.12, 0.5, RAW[i % 2], 0, i * 0.13, 0));
    w.cam.place(pile, x - 0.9, z + 1.3);
    w.scene.add(pile);
    const blanks = w.addStock(new Stock({
      name: 'blanks', x: x - 0.9, z: z + 1.3, n: 3, cap: 4, low: 1, stand: { x: x - 0.9, z: z + 2.5 },
      show: (n) => reveal(pile, n),
      slot: (i, out) => out.set(x - 0.9, 0.12 + i * 0.13, z + 1.3),
    }));
    const boxed = w.addStock(new Stock({
      name: 'tinkered', x: x + 0.9, z: z + 1.3, n: rng.int(0, 1), cap: 4, high: 3, stand: { x: x + 0.9, z: z + 2.5 },
      show: (n) => reveal(box, n),
      slot: (i, out) => out.copy(slotOf(box, i)).setY(0.3 + 0.1),
    }));
    const blank = solid((p) => p(0.8, 0.12, 0.5, RAW[0], 0, 0, 0));
    blank.visible = false;
    w.scene.add(blank);
    const fetch = new Hop(blank, 0.9, 0.9);
    const tmp = new THREE.Vector3();
    let have = false;
    const show = new ShowOff(f, work);
    let ham = rng.range(0, 1);
    let shown = 0;
    let rest = 0;
    const self: Activity = {
      update(dt, t) {
        if (self.ending && !show.busy && !fetch.busy && !have && shown === 0) return void (self.done = true);
        if (crew.attend(dt, t)) return;
        if (show.busy) return void show.update(dt, t);
        if (fetch.busy) {
          arms(f, -1.2, -1.2);
          if (fetch.update(dt)) (blank.visible = false), (have = true), (rest = 0.4), w.sound('wood', x, z);
          return;
        }
        if (rest > 0) return void ((rest -= dt), arms(f, -0.5, -0.7));
        if (!have) {
          // A blank from the stack in front (none left: wait for the hauler).
          arms(f, -0.5, -0.7);
          if (blanks.take()) fetch.start(blanks.slot(blanks.n, tmp), bench0, 0.9);
          return;
        }
        if (shown >= work.children.length) {
          // Finished: held up, then into the box; if the box is full, wait holding it.
          if (boxed.full) return void arms(f, -1.0, -1.1);
          w.cue('finish', x, z);
          show.start(work, boxed.slot(boxed.n, tmp), () => {
            boxed.put(1);
            work.position.copy(bench0);
            reveal(work, (shown = 0));
            have = false;
            w.sound('wood', x, z);
            rest = 1;
          });
          return;
        }
        const was = ham;
        ham += dt / 1.2;
        f.armR.rotation.x = blow(ham % 1);
        f.armL.rotation.x = -0.9;
        bend(f, 0.2);
        if (Math.floor(ham) === Math.floor(was)) return;
        w.sound('tap', x, z);
        reveal(work, ++shown);
        rest = 0.3;
      },
    };
    blanks.owner = boxed.owner = self;
    return self;
  },
};

// ---- Painting: a tray of grey toys turns colourful, one by one -----------------------

export const painting: ActivityDef = {
  id: 'painting',
  radius: 0.9, // works at one of the hall's benches (see benchAt)
  needs: ['bench'],
  at: benchFor('paint'),
  weight: 3,
  max: 2,
  spawn(w, x, z, rng) {
    const n = 3;
    const pots = [rng.pick(TOY_COLS), rng.pick(TOY_COLS), rng.pick(TOY_COLS)];
    const kind = rng.pick<ToyKind>(['horse', 'duck', 'doll', 'robot', 'boat', 'drum', 'bear', 'soldier', 'plane']);
    furniture(w, x, z, (p, cut) => {
      pots.forEach((c, i) => {
        // Big paint pots with drips running down their sides.
        const px = -0.7 + i * 0.5;
        p(0.42, 0.4, 0.42, 0xe8e8e0, px, 0.8, 0.45);
        p(0.36, 0.05, 0.36, c, px, 1.2, 0.45);
        p(0.08, 0.2, 0.02, c, px - 0.08, 1.0, 0.67), p(0.08, 0.1, 0.02, c, px + 0.1, 1.1, 0.67);
      });
      cut();
      crate(p, -1.0, 1.25, rng.pick(WOODS), 0.85);
      cut();
      crate(p, 1.0, 1.25, rng.pick(WOODS), 0.85);
      cut();
      for (let i = 0; i < 9; i++) p(rng.range(0.12, 0.3), 0.02, rng.range(0.12, 0.24), rng.pick(pots), rng.range(-1.4, 1.4), 0, rng.range(0.5, 1.6));
    });
    const crew = new Crew(w, x, z, 1.6);
    const painters = [crew.add(elf(rng), x - 0.4, z - 1.0, 0)];
    if (rng.chance(0.5)) painters.push(crew.add(elf(rng), x + 0.8, z - 1.0, 0));
    painters.forEach((f, i) => hold(f.armR, tool('brush', pots[i])));
    // Each toy exists twice, bare and painted; painting swaps which one shows.
    const bare: THREE.Group[] = [];
    const done: THREE.Group[] = [];
    const spots: THREE.Vector3[] = [];
    for (let i = 0; i < n; i++) {
      const tx = x - 1.05 + i * 1.05;
      for (const [list, a, b] of [[bare, GREY, 0xa8a49c], [done, rng.pick(pots), rng.pick(TOY_COLS)]] as const) {
        const g = toyGroup(kind, a, b, 1.35);
        w.cam.place(g, tx, z - 0.1, BENCH_H);
        w.scene.add(g);
        list.push(g);
      }
      spots.push(bare[i].position.clone());
    }
    // The crate of bare toys (a counted stock, restocked by a hauler) and the drying crate
    // (also counted: a hauler carries painted toys out when it fills, the painter waits if it is full).
    const bareRow = shelfRow(w, () => kind, () => [GREY, 0xa8a49c], x - 1.3, 0.2, z + 1.1, 6, 0.2, 3, 0.25);
    const dry = shelfRow(w, () => kind, () => [rng.pick(pots), rng.pick(TOY_COLS)], x + 0.55, 0.3, z + 1.1, 6, 0.2, 3, 0.25);
    const greys = w.addStock(new Stock({
      name: 'greyToys', x: x - 1.0, z: z + 1.25, n: 3, cap: 6, low: 2, stand: { x: x - 1.0, z: z + 2.5 },
      show: (n) => reveal(bareRow, n),
      slot: (i, out) => out.copy(slotOf(bareRow, i)),
    }));
    const dried = w.addStock(new Stock({
      name: 'dryRack', x: x + 1.0, z: z + 1.25, n: 0, cap: 6, high: 3, stand: { x: x + 1.0, z: z + 2.5 },
      show: (n) => reveal(dry, n),
      slot: (i, out) => out.copy(slotOf(dry, i)),
    }));
    const tmp = new THREE.Vector3();
    let cur = 0;
    let rest = 0;
    let swap = -1; // the tray change: 0..2 painted toys out, 3..5 bare toys in
    let coat = 0; // 0..1 progress on the current toy (three long strokes)
    const hop = new Hop(done[0], 0.9, 0.9);
    const set = (k: number) => bare.forEach((g, i) => ((g.visible = i >= k), (done[i].visible = i < k)));
    set(0);
    let phase = rng.range(0, 6);
    const stroke = new Beat(Math.PI * 2);
    const self: Activity = {
      update(dt, t) {
        if (self.ending && swap < 0 && (rest > 0 || cur === 0)) return void (self.done = true);
        if (crew.attend(dt, t)) return;
        if (swap >= 0) {
          // Changing the tray: each painted toy into the drying crate, a grey one up onto the bench.
          painters[0].armR.rotation.x = painters[0].armL.rotation.x = -1.3;
          bend(painters[0], 0.4);
          if (!hop.busy) {
            const i = swap % 3;
            if (swap < 3) {
              // A full rack: wait with the painted toy in hand (it stays on the bench) until it is hauled off.
              if (dried.full) return void arms(painters[0], -1.0, -1.0);
              (hop.obj = done[i]), hop.start(spots[i], dried.slot(dried.n, tmp), 0.9);
            } else {
              // The crate of bare toys is empty: wait for the hauler to bring more.
              if (!greys.take()) return void arms(painters[0], -0.6, -0.6);
              (hop.obj = bare[i]), hop.start(greys.slot(greys.n, tmp), spots[i], 0.9);
            }
          }
          if (hop.update(dt)) {
            w.sound('wood', x, z);
            if (swap < 3) (done[swap].visible = false), dried.put(1);
            done[swap % 3].position.copy(spots[swap % 3]);
            if (++swap >= 6) (swap = -1), (cur = 0), set(0);
          }
          return;
        }
        if (rest > 0) {
          // A finished tray: the painter steps back and admires it, then it goes to dry.
          rest -= dt;
          painters.forEach((f) => (arms(f, -0.3, rest > 3 ? -2.6 : 0), (f.group.rotation.y = 0)));
          if (rest <= 0) swap = 0;
          return;
        }
        // Long brush sweeps across the toy, a little pause at the end of each.
        phase += dt * 2.0;
        const sweep = Math.sin(phase);
        painters.forEach((f, i) => {
          f.armR.rotation.x = -1.25 + Math.cos(phase + i) * 0.35;
          f.armR.rotation.z = sweep * 0.75;
          f.armL.rotation.x = -0.8;
          bend(f, 0.4);
          f.group.rotation.y = Math.atan2(done[Math.min(cur, n - 1)].position.x - f.group.position.x, 1.3) * 0.7;
        });
        if (stroke.hit(phase)) {
          w.sound('tap', x, z); // the brush dipped and knocked on the pot's rim
          coat += 1 / 3;
          if (coat >= 0.99) {
            coat = 0;
            set(++cur);
            w.sound('swish', x, z);
            if (cur >= n) (rest = 6), w.cue('finish', x, z);
          }
        }
      },
    };
    greys.owner = dried.owner = self;
    return self;
  },
};

// ---- Sewing: a big teddy is stuffed and stitched together, held up, sat on the bench ----

export const sewing: ActivityDef = {
  id: 'sewing',
  radius: 0.9, // works at one of the hall's benches (see benchAt)
  needs: ['bench'],
  at: benchFor('sew'),
  weight: 2.5,
  max: 2,
  spawn(w, x, z, rng) {
    const fur = rng.pick([0xa8763a, 0xc89a5a, 0x8a5a34, 0xe8d8c0, 0xd8a0b0, 0x6a4a3a]);
    const kind: ToyKind = rng.chance(0.75) ? 'bear' : 'doll';
    furniture(w, x, z, (p, cut) => {
      stool(p, -0.3, -1.0, rng.pick(WOODS));
      cut();
      // A big basket of stuffing (white fluff) and fabric bolts in front.
      p(0.9, 0.45, 0.7, 0x9a7a4a, -0.7, 0, 1.25), p(0.94, 0.06, 0.74, 0x7a5a34, -0.7, 0.45, 1.25);
      for (let i = 0; i < 4; i++) p(0.3, 0.26, 0.3, 0xf8f8f4, -0.9 + (i % 2) * 0.32, 0.42 + Math.floor(i / 2) * 0.12, 1.2 + (i % 2) * 0.1);
      cut();
      cut();
      for (let i = 0; i < 3; i++) p(0.16, 0.24, 0.16, rng.pick(RIBBONS), 0.6 + i * 0.2, BENCH_H, 0.38), p(0.2, 0.03, 0.2, 0xd8b07a, 0.6 + i * 0.2, BENCH_H + 0.24, 0.38);
      p(0.26, 0.16, 0.26, 0xc8343a, -1.1, BENCH_H, 0.3);
    });
    const crew = new Crew(w, x, z, 1.6);
    const f = crew.add(elf(rng), x - 0.3, z - 1.0, 0, 0.15);
    bend(f, 0.2, 0.7);
    hold(f.armR, tool('needle', 0xd83a3a));
    const bear = pieces(w, kind, fur, 0x3a2a24, x - 0.2, BENCH_H, z, 2.1);
    const bench0 = bear.position.clone();
    const furs = [0xa8763a, 0xc89a5a, 0x8a5a34, 0xe8d8c0, 0xd8a0b0];
    const row = shelfRow(w, () => kind, () => [rng.pick(furs), 0x3a2a24], x + 0.7, BENCH_H, z + 0.15, 3, 0.45);
    const inBasket = shelfRow(w, () => kind, () => [rng.pick(furs), 0x3a2a24], x - 0.95, 0.5, z + 1.25, 2, 0.4);
    inBasket.scale.setScalar(0.7);
    // Bolts of cloth in a counted stack (a hauler brings more); finished toys on the bench, then in the basket.
    const cloth = Array.from({ length: 3 }, () => rng.pick([0xc8343a, 0x2f6a44, 0xe8dcc0, 0x2c3f78, 0xd8a0b0, 0xc89a2c]));
    const pile = heap(3, (p, i) => p(1.0, 0.32, 0.32, cloth[i], 0, i * 0.32, (i % 2) * 0.1));
    w.cam.place(pile, x + 0.75, z + 1.15);
    w.scene.add(pile);
    const bolts = w.addStock(new Stock({
      name: 'bolts', x: x + 0.75, z: z + 1.15, n: 2, cap: 3, low: 0, stand: { x: x + 0.8, z: z + 2.4 },
      show: (n) => reveal(pile, n),
      slot: (i, out) => out.set(x + 0.75, 0.32 * i + 0.16, z + 1.15),
    }));
    const shelved = w.addStock(new Stock({
      name: 'bears', x: x + 1.0, z: z + 0.15, n: rng.int(0, 2), cap: 5, high: 4, stand: { x: x + 1.0, z: z + 2.0 },
      show: (n) => (reveal(row, Math.min(n, 3)), reveal(inBasket, Math.max(0, n - 3))),
      slot: (i, out) => out.copy(i < 3 ? slotOf(row, i) : slotOf(inBasket, i - 3)),
    }));
    const swatch = solid((p) => p(1.0, 0.32, 0.32, cloth[0], 0, 0, 0));
    swatch.visible = false;
    w.scene.add(swatch);
    const fetch = new Hop(swatch, 0.9, 0.8);
    const tmp = new THREE.Vector3();
    let have = false;
    const show = new ShowOff(f, bear, 1.6);
    let phase = rng.range(0, 6);
    let shown = 0;
    let stitches = 0;
    let rest = 0;
    const st = new Beat(Math.PI * 2);
    const self: Activity = {
      update(dt, t) {
        if (self.ending && !show.busy && !fetch.busy && !have && shown === 0) return void (self.done = true);
        if (crew.attend(dt, t)) return;
        if (show.busy) return void show.update(dt, t);
        if (fetch.busy) {
          arms(f, -1.2, -1.2);
          if (fetch.update(dt)) (swatch.visible = false), (have = true), (rest = 0.4), w.sound('wood', x, z);
          return;
        }
        if (rest > 0) return void ((rest -= dt), arms(f, -0.5, -0.8));
        if (!have) {
          // Cloth from the bolts (none left: wait for the hauler).
          arms(f, -0.5, -0.8);
          if (bolts.take()) fetch.start(bolts.slot(bolts.n, tmp), bench0, 0.9);
          return;
        }
        if (shown >= bear.children.length) {
          // Finished: held up, then sat on the shelf; if that is full, wait holding it.
          if (shelved.full) return void arms(f, -1.0, -1.1);
          w.cue('finish', x, z);
          show.start(bear, shelved.slot(shelved.n, tmp), () => {
            shelved.put(1);
            bear.position.copy(bench0);
            reveal(bear, (shown = 0));
            have = false;
            w.sound('wood', x, z);
            rest = 1;
          });
          return;
        }
        bend(f, 0.25, 0.7);
        // Big stitches: the needle hand pulls the thread right up over the shoulder.
        phase += dt * 2.4;
        f.armR.rotation.x = -1.0 - Math.max(0, Math.sin(phase)) * 1.7;
        f.armL.rotation.x = -1.0;
        if (!st.hit(phase)) return;
        w.sound('tap', x, z);
        if (++stitches % 2) return;
        reveal(bear, ++shown); // another part stitched on (or stuffed)
        rest = 0.4;
      },
    };
    bolts.owner = shelved.owner = self;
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
    const basket = shelfRow(w, () => 'drum', () => [cols[1], cols[0]], x + 1.45, 0.3, z + 0.6, 4, 0.25);
    basket.scale.setScalar(0.6);
    // Empty spools wait on the peg (a counted stack a hauler tops up); full reels go in the basket
    // (counted too: a hauler carries them out when it fills, and the machine waits if it is full).
    const peg = heap(3, (p, i) => p(0.36, 0.14, 0.36, 0xd8b07a, 0, i * 0.16, 0));
    w.cam.place(peg, x - 1.7, z - 0.5, 0.1);
    w.scene.add(peg);
    const spares = w.addStock(new Stock({
      name: 'spools', x: x - 1.7, z: z - 0.5, n: 2, cap: 3, low: 0, stand: { x: x - 2.7, z: z - 0.5 },
      show: (n) => reveal(peg, n),
      slot: (i, out) => out.set(x - 1.7, 0.3 + i * 0.16, z - 0.5),
    }));
    const reels = w.addStock(new Stock({
      name: 'reels', x: x + 1.7, z: z + 0.6, n: 0, cap: 4, high: 3, stand: { x: x + 2.8, z: z + 0.7 },
      show: (n) => reveal(basket, n),
      slot: (i, out) => out.set(basket.position.x + basket.children[Math.min(i, 3)].position.x * 0.6, basket.position.y + 0.1, basket.position.z),
    }));
    const tmp = new THREE.Vector3();
    const crew = new Crew(w, x, z, 1.6);
    const f = crew.add(elf(rng), x - 1.6, z + 0.3, Math.PI / 2);
    const hop = new Hop(reel, 0.9, 0.8);
    let phase = rng.range(0, 6);
    let full = 0;
    let fresh = false; // the hop brings an empty spool from the peg
    let bare = false; // the machine has no spool on it: waiting for one from the peg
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
            // The full reel went into the basket; the machine is bare until a spool comes from the peg.
            reels.put(1);
            reel.visible = false;
            full = 0;
            bare = true;
          } else fresh = false;
          return;
        }
        if (bare) {
          arms(f, -0.4, -0.6);
          if (!spares.take()) return; // none left on the peg: wait for the hauler
          bare = false;
          fresh = true;
          reel.scale.set(1, 0.4, 0.4);
          reel.rotation.set(0, 0, 0);
          hop.start(spares.slot(spares.n, tmp), axle, 1.2);
          return;
        }
        // A full reel and a full basket: wait (the crank stops) until a hauler has carried reels out.
        if (full >= 1 && reels.full) return void arms(f, -0.4, -0.6);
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
            hop.start(axle, reels.slot(reels.n, tmp), 1.0);
          }
        }
      },
    };
    spares.owner = reels.owner = self;
    return self;
  },
};

// ---- Haulers: material in through the door, finished work out through it -----------------

type Load = ReturnType<HaulOpts['load']>;
type Make = Pick<HaulOpts, 'load' | 'item'>;

/** A stack of pieces carried in the arms (shown n at a time). */
const armful = (g: THREE.Group, ry = 0): Load => {
  g.position.set(0, 0.4, 0.5);
  g.rotation.y = ry;
  return { obj: g, show: (n) => reveal(g, n) };
};
/** A crate in the arms with up to n pieces standing in it. */
const crated = (rng: { pick<T>(a: readonly T[]): T }, n: number, draw: (p: Put, i: number) => void): Load => {
  const g = new THREE.Group();
  g.add(solid((p) => crate(p, 0, 0, rng.pick(WOODS), 0.8)));
  const items = heap(n, (p, i) => draw(p, i));
  g.add(items);
  g.position.set(0, 0.35, 0.55);
  return { obj: g, show: (k) => reveal(items, k) };
};
const toyTok = (kind: ToyKind[] = TOY_KINDS) => (rng: { pick<T>(a: readonly T[]): T }) =>
  solid((p) => toy(p, rng.pick(kind), rng.pick(TOY_COLS), rng.pick(TOY_COLS), 0, 0, 0, 0.6));
const slab = (len: number, d: number, col: number) => () => solid((p) => p(len, 0.1, d, col, 0, 0, 0));

const inFlow = (id: string, to: string, batch: [number, number], m: Make): ActivityDef =>
  haul({ id, from: DOOR, to, batch, pace: 0.6, who: (rng) => elf(rng), pause: lookUp, ...m });
const outFlow = (id: string, from: string, batch: [number, number], m: Make): ActivityDef =>
  haul({ id, from, to: DOOR, batch, pace: 0.7, who: (rng) => elf(rng), pause: lookUp, ...m });

/** Boards for the carpenter's stack. */
export const planksIn = inFlow('planksIn', 'planks', [2, 3], {
  load: () => armful(heap(3, (p, i) => p(1.8, 0.1, 0.36, RAW[i % 2], 0, i * 0.11, 0)), Math.PI / 2),
  item: slab(1.6, 0.4, RAW[0]),
});
/** Finished wooden toys out of the carpenter's shelf. */
export const woodToysOut = outFlow('woodToysOut', 'woodToys', [3, 4], { load: (rng) => toyCrate(rng), item: toyTok(WOODEN) });
/** Cut blanks to the tinker's stack. */
export const blanksIn = inFlow('blanksIn', 'blanks', [2, 3], {
  load: () => armful(heap(3, (p, i) => p(0.8, 0.12, 0.5, RAW[i % 2], 0, i * 0.13, 0))),
  item: slab(0.8, 0.5, RAW[1]),
});
/** Tinkered toys out of the box. */
export const tinkeredOut = outFlow('tinkeredOut', 'tinkered', [3, 3], { load: (rng) => toyCrate(rng), item: toyTok() });
/** A crate of bare toys for the painter. */
export const greyIn = inFlow('greyIn', 'greyToys', [3, 3], {
  load: (rng) => crated(rng, 3, (p, i) => toy(p, 'duck', GREY, 0xa8a49c, -0.25 + i * 0.25, 0.12, 0, 0.5)),
  item: (rng) => solid((p) => toy(p, rng.pick(['horse', 'duck', 'doll', 'robot', 'boat', 'drum']), GREY, 0xa8a49c, 0, 0, 0, 0.6)),
});
/** Painted toys out of the drying crate. */
export const dryOut = outFlow('dryOut', 'dryRack', [3, 3], { load: (rng) => toyCrate(rng), item: toyTok() });
/** Bolts of cloth for the sewing bench. */
export const clothIn = inFlow('clothIn', 'bolts', [1, 2], {
  load: () => armful(heap(2, (p, i) => p(0.9, 0.32, 0.32, [0xc8343a, 0x2f6a44, 0x2c3f78][i], 0, i * 0.33, 0)), Math.PI / 2),
  item: () => solid((p) => p(0.9, 0.32, 0.32, 0x2c3f78, 0, 0, 0)),
});
/** Finished bears and dolls out of the shelf. */
export const bearsOut = outFlow('bearsOut', 'bears', [3, 4], {
  load: (rng) => crated(rng, 4, (p, i) => toy(p, 'bear', rng.pick(TOY_COLS), 0x3a2a24, -0.22 + (i % 2) * 0.44, 0.12, -0.2 + Math.floor(i / 2) * 0.4, 0.5)),
  item: toyTok(['bear', 'doll']),
});
/** Empty spools for the ribbon machine's peg. */
export const spoolsIn = inFlow('spoolsIn', 'spools', [2, 2], {
  load: () => armful(heap(2, (p, i) => p(0.36, 0.14, 0.36, 0xd8b07a, 0, i * 0.16, 0))),
  item: () => solid((p) => p(0.36, 0.14, 0.36, 0xd8b07a, 0, 0, 0)),
});
/** Full reels of ribbon out of the basket. */
export const reelsOut = outFlow('reelsOut', 'reels', [3, 3], {
  load: (rng) => crated(rng, 3, (p, i) => p(0.36, 0.36, 0.36, rng.pick(RIBBONS), -0.28 + i * 0.28, 0.12, 0)),
  item: (rng) => solid((p) => p(0.3, 0.3, 0.3, rng.pick(RIBBONS), 0, 0, 0)),
});

export const MAKE: ActivityDef[] = [
  carpentry, tinker, painting, sewing, dollhouse, ribbons,
  planksIn, woodToysOut, blanksIn, tinkeredOut, greyIn, dryOut, clothIn, bearsOut, spoolsIn, reelsOut,
];
