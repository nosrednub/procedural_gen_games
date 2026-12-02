// More stations, so every room is a different mix. Each has one chunky hero
// object that changes as the work goes on, big readable motions with a beat
// between steps, and a whole arc (it begins, makes visible progress, finishes).
//   bench:  snow globes, tuning a xylophone, writing gift tags (parts and presents come in by
//           haulers; finished things go to a crate, the tree or out the door)
//   floor:  a dolls' tea party, a puppet show, kite testing, a bicycle built
//           and test-ridden, a choir by the tree, an elf napping in the sacks
//   walker: the quality inspector with a huge magnifying glass
import * as THREE from 'three';
import { Walker, bend, arms, stride } from '../../engine/actors';
import type { Activity, ActivityDef, World } from '../../engine/world';
import type { RNG } from '../../engine/rng';
import { Stock, haul, DOOR } from '../../engine/stock';
import {
  bayOf, spotOf, Crew, Hop, ShowOff, elf, hold, tool, reveal, stool, crate, into, solid, toy, toyGroup, present, furniture,
  benchFor, blow, walkTo, BENCH_H, WOODS, TOY_COLS, PAPERS, RIBBONS, Put,
} from './shop';
import { lookUp, pieces } from './flow';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const beatOf = (t: number, dt: number, every: number) => Math.floor(t / every) !== Math.floor((t - dt) / every);

/** Boxes as separate children (shown one by one as they are put together). */
function parts(w: World, x: number, y: number, z: number, draw: (p: Put) => void, s = 1): THREE.Group {
  const g = new THREE.Group();
  const p = into(g);
  draw((a, b, c, col, px, py, pz, r) => p(a * s, b * s, c * s, col, px * s, py * s, pz * s, r));
  w.cam.place(g, x, z, y);
  w.scene.add(g);
  reveal(g, 0);
  return g;
}

/** A crate in both arms with up to n items in it (shown as they are loaded). */
function carried(rng: RNG, n: number, item: (p: Put, x: number, y: number, z: number, i: number) => void) {
  const g = new THREE.Group();
  g.add(solid((p) => crate(p, 0, 0, rng.pick(WOODS), 0.8)));
  const items = pieces(n, (p, i) => item(p, -0.25 + (i % 3) * 0.25, 0.12 + Math.floor(i / 3) * 0.2, (Math.floor(i / 3) % 2) * 0.1 - 0.05, i));
  g.add(items);
  g.position.set(0, 0.35, 0.55);
  return { obj: g as THREE.Object3D, show: (k: number) => reveal(items, k) };
}

// ---- Snow globes: base, a little scene, the glass dome; shaken; held up; boxed --------
// Kits of parts (a tree and a house) wait on the tray, brought in through the door; a finished
// globe goes into the crate, and a hauler carries the full crate out.

export const snowGlobe: ActivityDef = {
  id: 'snowGlobe',
  radius: 0.9,
  needs: ['bench'],
  at: benchFor('toy'),
  weight: 2,
  max: 2,
  spawn(w, x, z, rng) {
    furniture(w, x, z, (p, cut) => {
      // Jars of "snow", the tray the kits lie on, a crate for finished globes.
      for (let i = 0; i < 3; i++) p(0.3, 0.4, 0.3, 0xe8f4fc, -1.0 + i * 0.36, BENCH_H, 0.35), p(0.32, 0.06, 0.32, 0xc8343a, -1.0 + i * 0.36, BENCH_H + 0.4, 0.35);
      p(0.7, 0.06, 0.45, 0x6a4a34, 0.95, BENCH_H, 0.3);
      cut();
      crate(p, 0.9, 1.3, rng.pick(WOODS), 1);
    });
    // The kits on the tray (a little tree and a house each): taken one per globe.
    const kits = pieces(4, (p, i) => {
      p(0.14, 0.24, 0.14, 0x2f7a4a, 0.8 + i * 0.16, 0.06, 0.22);
      p(0.14, 0.12, 0.14, rng.pick(TOY_COLS), 0.8 + i * 0.16, 0.06, 0.42);
    });
    w.cam.place(kits, x, z, BENCH_H);
    w.scene.add(kits);
    const kitStock = w.addStock(new Stock({
      name: 'globeParts', x: x + 1.1, z: z + 0.3, y: BENCH_H, n: 3, cap: 4, low: 1,
      stand: { x: x + 1.1, z: z + 1.7 },
      show: (n) => reveal(kits, n),
    }));
    const crew = new Crew(w, x, z, 1.6);
    const f = crew.add(elf(rng), x, z - 1.0, 0);
    const col = rng.pick([0xc8343a, 0x2f6a44, 0x2c3f78, 0x8a5a34]);
    // The globe, built bottom-up: base, snowy ground, a tree, a house, its roof, the dome.
    const globe = parts(w, x, BENCH_H, z, (p) => {
      p(0.7, 0.2, 0.7, col, 0, 0, 0);
      p(0.6, 0.06, 0.6, 0xf8f8ff, 0, 0.2, 0);
      p(0.16, 0.34, 0.16, 0x2f7a4a, -0.14, 0.26, 0);
      p(0.2, 0.16, 0.18, rng.pick(TOY_COLS), 0.14, 0.26, 0.04);
      p(0.24, 0.08, 0.22, 0xa8302c, 0.14, 0.42, 0.04);
      p(0.64, 0.6, 0.64, 0xcfe8f6, 0, 0.2, 0);
    }, 1.9);
    const dome = globe.children[5] as THREE.Mesh;
    dome.material = new THREE.MeshLambertMaterial({ color: 0xcfe8f6, transparent: true, opacity: 0.45 });
    const bench0 = globe.position.clone();
    // Snowflakes inside the dome, swirling when it's shaken.
    const flakes = solid((p) => {
      for (let i = 0; i < 7; i++) p(0.08, 0.08, 0.08, 0xffffff, Math.sin(i * 2.4) * 0.35, 0.5 + (i % 3) * 0.25, Math.cos(i * 2.4) * 0.3);
    });
    globe.add(flakes);
    flakes.visible = false;
    // Finished globes standing in the crate (counted by its stock).
    const box = new THREE.Group();
    for (let i = 0; i < 4; i++) {
      const g = solid((p) => toy(p, 'globe', rng.pick(TOY_COLS), col, 0, 0, 0, 0.8));
      g.position.set(i * 0.25 - 0.37, 0, 0);
      box.add(g);
    }
    w.cam.place(box, x + 0.9, z + 1.3, 0.3);
    w.scene.add(box);
    const crateStock = w.addStock(new Stock({
      name: 'boxedGlobes', x: x + 0.9, z: z + 1.3, y: 0.3, n: 0, cap: 4, high: 3,
      show: (n) => reveal(box, n),
    }));
    const show = new ShowOff(f, globe, 1.6);
    const dest = V(x + 0.9, 0.55, z + 1.3);
    let step = 0; // pieces placed
    let clock = rng.range(0, 1);
    let shake = 0;
    let kit = false; // a kit of parts taken for the globe being built
    let pending = false; // finished, held over the crate, waiting for room in it
    const self: Activity = {
      update(dt, t) {
        if (self.ending && step === 0 && !show.busy && !pending) {
          if (kit) kitStock.put();
          return void (self.done = true);
        }
        if (crew.attend(dt, t)) return;
        if (show.busy) return void show.update(dt, t);
        bend(f, 0.3);
        if (pending) {
          // The crate is full: wait with the globe held up until the hauler has made room.
          arms(f, -1.6);
          if (!crateStock.put()) return;
          pending = false;
          kit = false;
          globe.position.copy(bench0);
          flakes.visible = false;
          reveal(globe, (step = 0));
          globe.add(flakes);
          w.sound('wood', x, z);
          return;
        }
        if (shake > 0) {
          // Shake it! Both hands on the globe, the snow swirls.
          shake -= dt;
          arms(f, -1.4 + Math.sin(t * 14) * 0.3);
          globe.rotation.z = Math.sin(t * 14) * 0.15;
          flakes.visible = true;
          flakes.rotation.y += dt * 4;
          flakes.position.y = Math.sin(t * 9) * 0.1;
          if (beatOf(shake, -dt, 0.5)) w.sound('tap', x, z);
          if (shake <= 0) {
            globe.rotation.z = 0;
            w.cue('finish', x, z);
            show.start(globe, dest, () => (pending = true));
          }
          return;
        }
        // A kit of parts from the tray before the next globe is begun.
        if (step === 0 && !kit) {
          if (!kitStock.take()) {
            arms(f, -0.3);
            if (!w.entrances.length) self.done = true; // nobody will bring more
            return;
          }
          kit = true;
          clock = 0;
        }
        // Placing the pieces: reach, set it down (a tap), a pause to look.
        clock += dt;
        const u = Math.min(1, clock / 1.4);
        arms(f, -0.7 - Math.sin(u * Math.PI) * 0.9, -0.8 - Math.sin(u * Math.PI) * 0.6);
        if (clock < 1.4) return;
        clock = 0;
        reveal(globe, ++step);
        globe.add(flakes);
        w.sound('tap', x, z);
        if (step >= 6) shake = 2.2;
      },
    };
    kitStock.owner = self;
    crateStock.owner = self;
    return self;
  },
};

// ---- Tuning a xylophone: bars from the rack laid on the frame, struck and filed until each sings ---
// Bars come from a rack (restocked through the door); the finished xylophone goes into a crate
// that is carried out when it fills, and a new one is begun from fresh bars.

export const xylophone: ActivityDef = {
  id: 'xylophone',
  radius: 0.9,
  needs: ['bench'],
  at: benchFor('toy'),
  weight: 1.5,
  spawn(w, x, z, rng) {
    const COLS = [0xd8433a, 0xf08a2a, 0xf2c23a, 0x3fa05a, 0x2f8fd0, 0x8a5ac8];
    const GREY = 0xa8a49c;
    furniture(w, x, z, (p, cut) => {
      // The frame, a tuning fork and a file, the rack base for the bars, a crate for finished ones.
      p(2.6, 0.12, 0.16, 0x7a4a2c, 0, BENCH_H, -0.45), p(2.6, 0.12, 0.16, 0x7a4a2c, 0, BENCH_H, 0.45);
      p(0.06, 0.06, 0.4, 0xd8dce4, 1.35, BENCH_H, 0.35, 0.3), p(0.4, 0.05, 0.08, 0x8a8a94, 1.3, BENCH_H, -0.3, -0.3);
      p(0.5, 0.06, 0.64, 0x6a4a34, -1.4, BENCH_H, 0.1);
      cut();
      crate(p, 1.0, 1.4, rng.pick(WOODS), 1);
    });
    // The rack: twelve plain bars standing in it, counted by its stock.
    const rack = pieces(12, (p, i) => p(0.1, 0.42, 0.1, GREY, -0.12 + (i % 3) * 0.12, 0.06, -0.14 + Math.floor(i / 3) * 0.14));
    w.cam.place(rack, x - 1.4, z + 0.1, BENCH_H);
    w.scene.add(rack);
    const rackStock = w.addStock(new Stock({
      name: 'xyloBars', x: x - 1.4, z: z + 0.1, y: BENCH_H + 0.45, n: 8, cap: 12, low: 5,
      stand: { x: x - 1.4, z: z + 1.5 },
      show: (n) => reveal(rack, n),
    }));
    // Finished xylophones lying in the crate.
    const done = pieces(3, (p, i) => {
      for (let b = 0; b < 4; b++) p(0.1, 0.06, 0.34 - b * 0.04, COLS[(i + b) % 6], -0.12 + b * 0.08, 0.1 * 0 + 0.1, 0);
    });
    done.children.forEach((c, i) => c.position.set((i - 1) * 0.32, 0, 0));
    w.cam.place(done, x + 1.0, z + 1.4, 0.2);
    w.scene.add(done);
    const crateStock = w.addStock(new Stock({
      name: 'xylos', x: x + 1.0, z: z + 1.4, y: 0.4, n: 0, cap: 3, high: 2,
      show: (n) => reveal(done, n),
    }));
    // The instrument: six bars lying across the frame, each grey (out of tune) and coloured (tuned).
    const inst = new THREE.Group();
    w.cam.place(inst, x, z, BENCH_H + 0.18);
    w.scene.add(inst);
    const bars: { grey: THREE.Mesh; tuned: THREE.Mesh }[] = [];
    for (let i = 0; i < 6; i++) {
      const d = 1.2 - i * 0.1;
      const bx = -1.0 + i * 0.4;
      const mk = (c: number) => {
        const m = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.12, d), new THREE.MeshLambertMaterial({ color: c }));
        m.castShadow = true;
        m.position.set(bx, 0, 0);
        m.visible = false;
        inst.add(m);
        return m;
      };
      bars.push({ grey: mk(GREY), tuned: mk(COLS[i]) });
    }
    // One plain bar carried from the rack to its place on the frame.
    const carry = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.12, 0.9), new THREE.MeshLambertMaterial({ color: GREY }));
    carry.visible = false;
    w.scene.add(carry);
    const hopBar = new Hop(carry, 0.6, 0.5);
    const hopInst = new Hop(inst, 1.0, 0.8);
    const home = inst.position.clone();
    const dropAt = V(x + 1.0, 0.9, z + 1.4);
    const crew = new Crew(w, x, z, 1.6);
    const f = crew.add(elf(rng), x, z - 1.0, 0);
    hold(f.armR, tool('mallet'));
    let tuned = 0;
    let laid = 0; // bars laid on the frame
    let i = 0; // bar being struck
    let clock = 0;
    let mode: 'lay' | 'strike' | 'file' | 'play' | 'bow' | 'send' | 'drop' = 'lay';
    let dip = 0;
    const self: Activity = {
      update(dt, t) {
        if (self.ending && mode === 'lay' && laid === 0 && !hopBar.busy) return void (self.done = true);
        if (crew.attend(dt, t)) return;
        clock += dt;
        if (dip > 0 && (dip -= dt) <= 0) bars.forEach((b) => (b.tuned.position.y = b.grey.position.y = 0));
        bend(f, 0.3);
        const bar = bars[Math.min(i, 5)];
        if (mode === 'lay') {
          // Take a bar off the rack, set it on the frame.
          f.group.rotation.y = 0;
          if (hopBar.busy) {
            arms(f, -1.2);
            if (!hopBar.update(dt)) return;
            carry.visible = false;
            bars[laid - 1].grey.visible = true;
            w.sound('tap', x, z);
            if (laid >= 6) (mode = 'strike'), (i = 0), (tuned = 0);
            clock = 0;
            return;
          }
          if (clock < 0.5) return void arms(f, -0.5);
          if (!rackStock.take()) {
            arms(f, -0.3);
            if (!w.entrances.length) self.done = true; // nobody will bring more bars
            clock = 0.5;
            return;
          }
          laid++;
          clock = 0;
          hopBar.start(rackStock.slot(rackStock.n, V(0, 0, 0)).setY(BENCH_H + 0.5), V(x + bars[laid - 1].grey.position.x, BENCH_H + 0.3, z), 0.6);
          return;
        }
        if (mode === 'send') {
          // Done and played: the whole instrument is lifted off and carried to the crate.
          arms(f, -1.3);
          if (hopInst.busy) {
            if (hopInst.update(dt)) (mode = 'drop'), (clock = 0);
            return;
          }
          hopInst.start(inst.position, dropAt, 1.0);
          return;
        }
        if (mode === 'drop') {
          // Into the crate if there is room; otherwise wait holding it over the crate.
          arms(f, -1.0);
          if (!crateStock.put()) return;
          w.sound('wood', x, z);
          inst.position.copy(home);
          bars.forEach((b) => ((b.grey.visible = false), (b.tuned.visible = false)));
          laid = 0;
          tuned = 0;
          i = 0;
          mode = 'lay';
          clock = 0;
          return;
        }
        f.group.rotation.y = Math.atan2(bar.grey.position.x + x - f.group.position.x, 1.4) * 0.8;
        if (mode === 'strike' || mode === 'play') {
          // Mallet up, then down on the bar: it dips, a note.
          const every = mode === 'play' ? 0.45 : 0.9;
          f.armR.rotation.x = -0.8 - Math.max(0, Math.sin((clock / every) * Math.PI)) * 1.3;
          if (clock < every) return;
          clock = 0;
          w.sound('tap', x, z);
          (bar.tuned.visible ? bar.tuned : bar.grey).position.y = -0.08; // the bar dips as it's struck
          dip = 0.15;
          if (mode === 'play') {
            if (++i >= 6) (mode = 'bow'), (i = 0);
          } else mode = 'file';
          return;
        }
        if (mode === 'file') {
          // Filing the bar to pitch: long strokes along it.
          f.armL.rotation.x = -1.3 + Math.sin(clock * 7) * 0.35;
          f.armR.rotation.x = -0.6;
          if (beatOf(clock, dt, 0.45)) w.sound('wood', x, z);
          if (clock < 2.2) return;
          clock = 0;
          f.armL.rotation.x = -0.6;
          bar.grey.visible = false;
          bar.tuned.visible = true; // in tune: it shows its colour
          tuned++;
          i++;
          if (tuned >= 6) (mode = 'play'), (i = 0), w.cue('finish', x, z);
          else mode = 'strike';
          return;
        }
        // A little bow after playing the scale, then the finished xylophone is sent off.
        arms(f, 0.2);
        bend(f, 0.6 * Math.sin(Math.min(1, clock / 1.6) * Math.PI));
        if (clock > 1.6) {
          clock = 0;
          mode = 'send';
        }
      },
    };
    rackStock.owner = self;
    crateStock.owner = self;
    return self;
  },
};

// ---- Gift tags: presents come in, each gets a tag, and goes on to the tree --------------
// Untagged presents are brought through the door onto the left stack; each is tagged and set on the
// right stack; elves carry tagged ones to the pile under the tree (or out the door if there is none).

export const giftTags: ActivityDef = {
  id: 'giftTags',
  radius: 0.9,
  needs: ['bench'],
  at: benchFor('wrap'),
  weight: 1.8,
  max: 2,
  spawn(w, x, z, rng) {
    furniture(w, x, z, (p, cut) => {
      stool(p, 0, -1.0, rng.pick(WOODS));
      cut();
      p(0.5, 0.06, 0.4, 0xf4f0e6, 0, BENCH_H, 0.25); // a pad of tags
      p(0.16, 0.2, 0.16, 0x2a2430, 0.4, BENCH_H, 0.3); // ink
    });
    const N = 6;
    const mk = (sx: number) => {
      const g = new THREE.Group();
      for (let i = 0; i < N; i++) {
        const c = solid((p) => present(p, 0.75, 0.5, 0.75, rng.pick(PAPERS), rng.pick(RIBBONS), 0, 0, 0, rng.range(-0.2, 0.2)));
        c.position.y = i * 0.52;
        g.add(c);
      }
      w.cam.place(g, sx, z, BENCH_H);
      w.scene.add(g);
      return g;
    };
    const todo = mk(x - 1.05);
    const done = mk(x + 1.05);
    const stackAt = (sx: number, k: number, out: THREE.Vector3) => out.set(sx, BENCH_H + k * 0.52, z);
    const untagged = w.addStock(new Stock({
      name: 'untagged', x: x - 1.05, z, y: BENCH_H, n: 4, cap: N, low: 1,
      show: (n) => reveal(todo, n),
      slot: (i, out) => stackAt(x - 1.05, i, out),
    }));
    const tagged = w.addStock(new Stock({
      name: 'tagged', x: x + 1.05, z, y: BENCH_H, n: 0, cap: N, high: 4,
      show: (n) => reveal(done, n),
      slot: (i, out) => stackAt(x + 1.05, i, out),
    }));
    // The tag that goes on: a little white card on a string.
    const tag = solid((p) => p(0.3, 0.04, 0.22, 0xf8f4ea, 0, 0, 0));
    tag.visible = false;
    w.scene.add(tag);
    const moving = solid((p) => present(p, 0.75, 0.5, 0.75, rng.pick(PAPERS), rng.pick(RIBBONS), 0, 0, 0));
    moving.visible = false;
    w.scene.add(moving);
    const hop = new Hop(moving, 1.0, 0.8);
    const crew = new Crew(w, x, z, 1.6);
    const f = crew.add(elf(rng), x, z - 1.0, 0, 0.18);
    bend(f, 0.25, 0.7);
    hold(f.armR, tool('quill'));
    const P = new THREE.Vector3();
    const benchSpot = V(x, BENCH_H, z);
    let clock = 0;
    let stage = 0; // 0 lift one off the left stack, 1 write its tag, 2 set it on the right stack
    const self: Activity = {
      update(dt, t) {
        if (self.ending && stage === 0 && !hop.busy) return void (self.done = true);
        if (crew.attend(dt, t)) return;
        bend(f, 0.25, 0.7);
        clock += dt;
        if (stage === 0) {
          if (untagged.empty) {
            // Nothing left to tag: wait for the next lot to be brought in.
            arms(f, -0.4);
            if (!w.entrances.length) self.done = true;
            clock = 0;
            return;
          }
          arms(f, -1.4);
          if (clock < 0.6) return;
          untagged.take();
          hop.start(untagged.slot(untagged.n, P), benchSpot, 0.7);
          stage = 1;
          clock = 0;
          return;
        }
        if (stage === 1) {
          if (hop.busy) return void hop.update(dt);
          // Writing: little loops of the quill, a tap now and then.
          f.armR.rotation.x = -1.3 + Math.sin(t * 9) * 0.15;
          f.armR.rotation.z = Math.sin(t * 4) * 0.25;
          if (beatOf(clock, dt, 0.6)) w.sound('tap', x, z);
          if (clock < 2.2) return;
          f.armR.rotation.z = 0;
          tag.visible = true;
          w.cam.place(tag, x + 0.2, z + 0.42, BENCH_H + 0.52);
          stage = 2;
          clock = 0;
          hop.start(moving.position, tagged.slot(tagged.n, P), 0.9);
          return;
        }
        tag.position.copy(moving.position).add(P.set(0.2, 0.52, 0.42));
        arms(f, -1.3);
        if (hop.busy && !hop.update(dt)) return;
        // Landed on the right stack: it is put there if there is room, else it waits, held above it.
        if (!tagged.put()) return;
        tag.visible = moving.visible = false;
        w.sound('wood', x, z);
        stage = 0;
        clock = 0;
      },
    };
    untagged.owner = self;
    tagged.owner = self;
    return self;
  },
};

// ---- A dolls' tea party: the elf pours for each doll, sets the pot on the table and sits to a cup ----

export const teaParty: ActivityDef = {
  id: 'teaParty',
  radius: 2.4,
  weight: 1.3,
  packUp: true,
  spawn(w, x, z, rng) {
    const cloth = rng.pick([0xf4f0e6, 0xe8a8b0, 0xb8d8e8]);
    const seats = [Math.PI * 0.75, Math.PI * 1.25, Math.PI * 1.75, Math.PI * 0.25];
    furniture(w, x, z, (p, cut) => {
      p(0.9, 0.55, 0.9, rng.pick(WOODS), 0, 0, 0);
      p(1.5, 0.08, 1.5, cloth, 0, 0.55, 0); // the tablecloth
      p(1.56, 0.2, 0.06, cloth, 0, 0.4, 0.75), p(1.56, 0.2, 0.06, cloth, 0, 0.4, -0.75);
      p(0.24, 0.06, 0.24, 0xf4f0e6, 0, 0.63, 0), p(0.18, 0.08, 0.18, 0xc8904a, 0, 0.69, 0); // cake stand
      cut();
      for (const a of seats.slice(0, 3)) stool(p, Math.cos(a) * 1.15, Math.sin(a) * 1.15, rng.pick(WOODS), 0.35);
      cut();
      for (const a of seats.slice(0, 3)) toy(p, rng.chance(0.6) ? 'doll' : 'bear', rng.pick(TOY_COLS), rng.pick(TOY_COLS), Math.cos(a) * 1.15, 0.35, Math.sin(a) * 1.15, 1.4);
    });
    // Cups at each place: the tea (dark top) rises as it's poured from the pot.
    const cupAt = seats.slice(0, 3).map((a) => ({ x: x + Math.cos(a) * 0.55, z: z + Math.sin(a) * 0.55 }));
    const cups = cupAt.map((c) => {
      const g = new THREE.Group();
      into(g)(0.22, 0.18, 0.22, 0xf8f4ea, 0, 0, 0);
      const tea = solid((p) => p(0.18, 0.03, 0.18, 0x8a4a24, 0, 0.17, 0));
      g.add(tea);
      tea.visible = false;
      w.cam.place(g, c.x, c.z, 0.63);
      w.scene.add(g);
      return tea;
    });
    // The thin stream of tea from the spout to the cup while pouring.
    const stream = solid((p) => p(0.05, 0.4, 0.05, 0x8a4a24, 0, 0, 0));
    stream.visible = false;
    w.scene.add(stream);
    const crew = new Crew(w, x, z, 2.4);
    const home = { x: x + Math.cos(seats[3]) * 1.15, z: z + Math.sin(seats[3]) * 1.15 };
    const f = crew.add(elf(rng), home.x, home.z, Math.atan2(x - home.x, z - home.z));
    const pot = hold(f.armR, solid((p) => {
      p(0.5, 0.42, 0.5, rng.pick([0xc8343a, 0x2f6a44, 0xf4f0e6, 0x2f8fd0]), 0, -0.2, 0.3);
      p(0.1, 0.1, 0.3, 0xf2c23a, 0, 0, 0.62);
    }), -0.8, 0.1);
    const hopPot = new Hop(pot, 0.9, 0.5);
    const P = new THREE.Vector3();
    const tableSpot = V(x + 0.45, 0.83, z - 0.4); // the pot's base on the cloth beside the cake stand
    const pos = { ...home };
    let i = 0;
    let clock = 0;
    let state: 'pour' | 'walk' | 'sit' | 'tidy' = 'walk';
    let potDown = false;
    const at = (k: number) => ({ x: x + Math.cos(seats[k] + 0.45) * 1.05, z: z + Math.sin(seats[k] + 0.45) * 1.05 });
    const self: Activity = {
      update(dt, t) {
        if (self.ending) {
          // Mid-pour it finishes the cup; walking, it leaves with the pot in hand; seated with the pot
          // on the table, it picks the pot up again first.
          if (state === 'walk' || (state === 'sit' && !potDown)) return void ((f.group.position.y = 0), (self.done = true));
          if (state === 'sit' && !hopPot.busy) (state = 'tidy'), (clock = 0), f.armR.getWorldPosition(P), hopPot.start(pot.position, P, 0.8);
        }
        if (crew.attend(dt, t)) return;
        clock += dt;
        if (state === 'walk') {
          const p = i < 3 ? at(i) : home;
          bend(f, 0);
          arms(f, -0.3, -1.0);
          const d = Math.hypot(p.x - pos.x, p.z - pos.z);
          if (d > 0.05) {
            const s = Math.min(d, dt * 1.2);
            pos.x += ((p.x - pos.x) / d) * s;
            pos.z += ((p.z - pos.z) / d) * s;
            w.cam.place(f.group, pos.x, pos.z);
            f.group.rotation.y = Math.atan2(p.x - pos.x, p.z - pos.z);
            stride(f, Math.sin(t * 9) * 0.5);
            return;
          }
          stride(f, 0);
          f.group.rotation.y = Math.atan2(x - pos.x, z - pos.z);
          state = i < 3 ? 'pour' : 'sit';
          clock = 0;
          return;
        }
        if (state === 'pour') {
          // Lean in, tip the pot right over the cup; a stream runs from the spout and the cup fills.
          bend(f, 0.35);
          f.armR.rotation.x = -1.5;
          pot.rotation.x = Math.sin(Math.min(1, clock / 1.6) * Math.PI) * 0.9;
          const c = cupAt[i];
          const pouring = clock > 0.8 && clock < 1.4;
          stream.visible = pouring;
          if (pouring) {
            w.cam.place(stream, c.x, c.z, 0.82);
            if (!cups[i].visible) (cups[i].visible = true), w.sound('bubble', x, z);
          }
          if (cups[i].visible) cups[i].scale.y = Math.min(1, (clock - 0.8) * 2.5);
          if (clock < 1.8) return;
          stream.visible = false;
          pot.rotation.x = 0;
          i++;
          state = 'walk';
          clock = 0;
          return;
        }
        if (state === 'tidy') {
          // The pot flies back to the hand, then it is carried off.
          arms(f, -0.6);
          if (hopPot.busy) {
            if (hopPot.update(dt)) {
              pot.removeFromParent();
              pot.scale.setScalar(1);
              hold(f.armR, pot, -0.8, 0.1);
              potDown = false;
              clock = 0;
            }
            return;
          }
          if (clock > 0.8) (f.group.position.y = 0), (self.done = true);
          return;
        }
        // Everyone served: the pot is set down on the table, then sit and sip politely, little finger out.
        w.cam.place(f.group, home.x, home.z, 0.35);
        f.group.rotation.y = Math.atan2(x - home.x, z - home.z);
        bend(f, 0, 1);
        if (!potDown) {
          potDown = true;
          pot.getWorldPosition(P);
          pot.removeFromParent();
          w.scene.add(pot);
          pot.rotation.set(0, 0, 0);
          pot.scale.setScalar(f.group.scale.x);
          hopPot.start(P, tableSpot, 0.9);
        }
        if (hopPot.busy && hopPot.update(dt)) w.sound('wood', x, z);
        const s = Math.max(0, Math.sin(t * 1.3));
        f.armL.rotation.x = -0.9 - s * s * 1.5;
        f.armR.rotation.x = -0.4;
        if (beatOf(t, dt, 4.8)) w.sound('chime', x, z);
      },
    };
    return self;
  },
};

// ---- A puppet show: curtains open, the puppet dances, curtains close, applause ---------

export const puppetShow: ActivityDef = {
  id: 'puppetShow',
  radius: 2.6,
  weight: 1.3,
  packUp: true,
  spawn(w, x, z, rng) {
    const red = rng.pick([0xc8343a, 0x8a2a5a, 0x2f5fb0]);
    const paint = rng.pick([0xf2c23a, 0x3fa05a, 0xe8789a]);
    furniture(w, x, z, (p, cut) => {
      // A little stage: a box with a painted front, a proscenium frame, a star on top.
      p(2.4, 1.1, 0.8, paint, 0, 0, -0.6);
      p(2.4, 0.12, 0.84, 0xf4f0e6, 0, 1.1, -0.6);
      cut();
      p(0.2, 2.4, 0.2, 0x7a4a2c, -1.15, 0, -0.95), p(0.2, 2.4, 0.2, 0x7a4a2c, 1.15, 0, -0.95);
      p(2.5, 0.4, 0.24, red, 0, 2.3, -0.95);
      p(0.3, 0.3, 0.1, 0xf2d04a, 0, 2.7, -0.95);
      cut();
      for (const sx of [-0.7, 0.7]) p(0.6, 0.08, 0.6, rng.pick([0xa8302c, 0x2f6a44, 0x2c3f78]), sx, 0, 1.0); // cushions for the audience
    });
    // Two curtains, each hung from its post: opening squeezes them back to the posts.
    const curtains = [-1, 1].map((s) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.2, 0.1).translate(-s * 0.55, 0.6, 0), new THREE.MeshLambertMaterial({ color: red }));
      m.castShadow = true;
      w.cam.place(m, x + s * 1.1, z - 0.95, 1.2);
      w.scene.add(m);
      return m;
    });
    const puppet = toyGroup('puppet', rng.pick(TOY_COLS), rng.pick(TOY_COLS), 1.5);
    w.cam.place(puppet, x, z - 0.9, 1.2);
    w.scene.add(puppet);
    const crew = new Crew(w, x, z, 2.6);
    const player = crew.add(elf(rng), x, z - 1.6, 0); // behind the stage, arms up working the strings
    const fans = [-0.7, 0.7].map((sx) => crew.add(elf(rng), x + sx, z + 1.0, Math.PI, 0.05));
    let clock = rng.range(0, 3);
    let part: 'open' | 'show' | 'close' | 'clap' = 'open';
    let open = 0;
    const self: Activity = {
      update(dt, t) {
        if (self.ending && part === 'clap') return void (self.done = true);
        if (crew.attend(dt, t)) return;
        clock += dt;
        fans.forEach((f) => bend(f, 0.1, 1));
        arms(player, -2.8 + Math.sin(t * 3) * 0.2, -2.8 - Math.sin(t * 3) * 0.2);
        if (part === 'open') open = Math.min(1, open + dt * 0.8);
        if (part === 'close') open = Math.max(0, open - dt * 0.8);
        curtains.forEach((m) => (m.scale.x = 1 - open * 0.8));
        if (part === 'open' && open >= 1) (part = 'show'), (clock = 0);
        if (part === 'show') {
          // The puppet dances: hops, spins, bows; the audience leans in.
          puppet.position.y = 1.2 + Math.abs(Math.sin(t * 4)) * 0.35;
          puppet.rotation.y = Math.sin(t * 1.5) * 1.2;
          puppet.position.x = x + Math.sin(t * 0.9) * 0.5;
          fans.forEach((f) => (f.torso.rotation.x = 0.15 + Math.sin(t * 2) * 0.05));
          if (beatOf(clock, dt, 0.5)) w.sound('tap', x, z);
          if (clock > 12) (part = 'close'), (clock = 0);
        }
        if (part === 'close' && open <= 0) (part = 'clap'), (clock = 0), w.cue('finish', x, z);
        if (part === 'clap') {
          // Applause: hands together, apart, together.
          puppet.position.y = 1.2;
          fans.forEach((f) => (f.armL.rotation.x = f.armR.rotation.x = -1.5 + Math.sin(t * 14) * 0.3, (f.armL.rotation.z = -0.3), (f.armR.rotation.z = 0.3)));
          if (beatOf(clock, dt, 0.25)) w.sound('tap', x, z + 1);
          if (clock > 3) {
            fans.forEach((f) => (arms(f, 0), (f.armL.rotation.z = f.armR.rotation.z = 0)));
            part = 'open';
            clock = 0;
          }
        }
      },
    };
    return self;
  },
};

// ---- Kite testing: carried out, thrown up, run in a circle, round it flies, reeled in and carried off ----

export const kite: ActivityDef = {
  id: 'kite',
  radius: 2.6,
  weight: 1.2,
  packUp: true,
  spawn(w, x, z, rng) {
    const a = rng.pick(TOY_COLS);
    const b = rng.pick(TOY_COLS.filter((c) => c !== a));
    // A big diamond kite with a ribbon tail.
    const k = solid((p) => {
      p(1.2, 0.06, 1.2, a, 0, 0, 0, Math.PI / 4);
      p(0.8, 0.07, 0.8, b, 0, 0.01, 0, Math.PI / 4);
      p(0.06, 0.08, 1.7, 0x7a4a2c, 0, 0.02, 0);
      for (let i = 0; i < 4; i++) p(0.22, 0.06, 0.12, i % 2 ? 0xd8433a : 0xf2c23a, 0, 0, 1.0 + i * 0.3, 0.6);
    });
    // The string: a few dots from the hand up to the kite (only once the kite is let go).
    const string = [0, 1, 2, 3, 4].map(() => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.06), new THREE.MeshLambertMaterial({ color: 0xf4f0e6 }));
      m.visible = false;
      w.scene.add(m);
      return m;
    });
    const crew = new Crew(w, x, z, 0);
    const R = 1.7;
    const f = crew.add(elf(rng), x + R, z, Math.PI);
    // The kite starts under the elf's arm and ends there.
    const underArm = 0.5 / f.group.scale.x;
    const carryKite = () => {
      f.torso.add(k);
      k.position.set(0, 0.7, 0.5);
      k.rotation.set(-1.2, 0, 0);
      k.scale.setScalar(underArm);
    };
    carryKite();
    const hopK = new Hop(k, 0.9, 0.8);
    let u = 0;
    let lift = 0; // 0 on the ground .. 1 flying high
    let catchU = 0; // 0..1 while the reeled-in kite is brought to the hand
    let clock = 0;
    let state: 'hold' | 'launch' | 'fly' | 'reel' | 'catch' | 'leave' = 'hold';
    const hand = new THREE.Vector3();
    const P = new THREE.Vector3();
    const flyAt = (ka: number, out: THREE.Vector3, t: number) => {
      const r = (R + 0.6) * (0.4 + lift * 0.6);
      return out.set(x + Math.cos(ka) * r, 0.1 + lift * 4.2 + Math.sin(t * 2.3) * 0.3 * lift, z + Math.sin(ka) * r - lift * 1.2);
    };
    const self: Activity = {
      update(dt, t) {
        if (self.ending) {
          if (state === 'hold') return void (self.done = true); // never let go: carried off
          if (state === 'fly') state = 'reel';
        }
        if (crew.attend(dt, t)) return;
        clock += dt;
        if (state === 'hold' || state === 'launch') {
          // At the start spot: kite under the arm, then both arms up and it is let go, landing on the ground.
          w.cam.place(f.group, x + R, z);
          f.group.rotation.y = Math.PI;
          if (state === 'hold') {
            arms(f, clock < 1.2 ? -1.2 : -2.6);
            if (clock > 1.8) {
              k.getWorldPosition(P);
              f.torso.remove(k);
              w.scene.add(k);
              k.rotation.set(0, 0, 0);
              k.scale.setScalar(0.5);
              hopK.start(P, flyAt(u - 1.1, hand, t).setY(0.1), 0.9);
              state = 'launch';
            }
            return;
          }
          arms(f, -2.6);
          k.scale.setScalar(0.5 + 0.5 * Math.max(0, hopK.u));
          if (hopK.update(dt)) {
            k.scale.setScalar(1);
            string.forEach((m) => (m.visible = true));
            w.sound('swish', x, z);
            state = 'fly';
          }
          return;
        }
        if (state === 'leave') {
          // Kite under the arm again, a proud pause, and off with it.
          stride(f, 0);
          arms(f, -1.2);
          if (clock > 1.8) self.done = true;
          return;
        }
        // Running round in a circle, string hand high; the kite climbs and trails behind.
        const reeling = state !== 'fly';
        u += dt * (reeling ? 0.3 : 0.55);
        if (state === 'fly') lift = Math.min(1, lift + dt * 0.12);
        if (state === 'reel') {
          lift = Math.max(0, lift - dt * 0.25);
          if (lift <= 0.01) (lift = 0), (state = 'catch'), (catchU = 0);
        }
        const ex = x + Math.cos(u) * R;
        const ez = z + Math.sin(u) * R;
        w.cam.place(f.group, ex, ez);
        f.group.rotation.y = Math.atan2(-Math.sin(u), Math.cos(u)) + Math.PI;
        stride(f, Math.sin(t * 10) * (reeling ? 0.3 : 0.7));
        arms(f, -0.3, -2.6);
        const ka = u - 1.1;
        flyAt(ka, k.position, t);
        k.rotation.set(-0.9 * lift, -ka, Math.sin(t * 3) * 0.3 * lift);
        hand.set(ex, 1.8, ez);
        if (state === 'catch') {
          // The kite is drawn in to the hand and tucked under the arm.
          catchU = Math.min(1, catchU + dt * 0.8);
          const e = catchU * catchU * (3 - 2 * catchU);
          k.position.lerp(P.set(ex, 1.4, ez), e);
          k.scale.setScalar(1 - (1 - 0.5) * e);
          if (catchU >= 1) {
            string.forEach((m) => (m.visible = false)); // wound back onto the spool
            carryKite();
            stride(f, 0);
            state = 'leave';
            clock = 0;
            return;
          }
        }
        string.forEach((m, i) => m.position.lerpVectors(hand, k.position, (i + 1) / 6));
        if (beatOf(t, dt, 0.5)) w.sound('wood', ex, ez); // quick footsteps on the boards
        if (lift >= 1 && beatOf(t, dt, 6)) w.cue('finish', x, z);
      },
    };
    return self;
  },
};

// ---- A bicycle: built piece by piece, then test-ridden round and round, then parked -----

export const bicycle: ActivityDef = {
  id: 'bicycle',
  radius: 2.8,
  weight: 1.1,
  packUp: true,
  spawn(w, x, z, rng) {
    const frameCol = rng.pick([0xc8343a, 0x2f8fd0, 0x3fa05a, 0xf2c23a]);
    const bike = new THREE.Group();
    const p = into(bike);
    // Along x: back wheel, front wheel, the frame, seat, handlebars, pedals, a bell.
    for (const wx of [-0.75, 0.75]) p(0.9, 0.9, 0.12, 0x2a2a30, wx, 0, 0), p(0.5, 0.5, 0.14, 0xd8dce4, wx, 0.2, 0);
    p(1.4, 0.14, 0.14, frameCol, 0, 0.75, 0), p(0.14, 0.7, 0.14, frameCol, -0.3, 0.45, 0);
    p(0.4, 0.12, 0.26, 0x2a2420, -0.3, 1.15, 0);
    p(0.14, 0.6, 0.14, frameCol, 0.7, 0.75, 0), p(0.12, 0.12, 0.7, 0xd8dce4, 0.7, 1.35, 0);
    p(0.3, 0.3, 0.3, 0x5a5a66, -0.05, 0.25, 0);
    p(0.14, 0.14, 0.14, 0xf2d04a, 0.72, 1.45, 0.25);
    const rig = new THREE.Group();
    rig.add(bike);
    w.cam.place(rig, x, z);
    w.scene.add(rig);
    reveal(bike, 0);
    furniture(w, x, z, (q) => {
      // A toolbox and spare parts on a mat.
      q(0.9, 0.4, 0.5, 0xc8343a, -1.9, 0, -1.2), q(0.9, 0.1, 0.5, 0x8a2a2a, -1.9, 0.4, -1.2);
      q(0.6, 0.04, 0.6, 0x2a2a30, -1.2, 0, -1.5);
    });
    // The spare parts on the mat: one is taken for each blow; the pile shrinks as the bike grows.
    const N = bike.children.length;
    const heap = pieces(N, (q, i) => q(0.34, 0.12, 0.2, i % 3 === 0 ? 0x2a2a30 : i % 3 === 1 ? frameCol : 0xd8dce4, ((i % 3) - 1) * 0.18, Math.floor(i / 3) * 0.13, ((i * 5) % 3 - 1) * 0.06));
    w.cam.place(heap, x - 1.2, z - 1.5, 0.04);
    w.scene.add(heap);
    const spares = w.addStock(new Stock({ name: 'bikeParts', x: x - 1.2, z: z - 1.5, y: 0.2, n: N, cap: N, show: (n) => reveal(heap, n) }));
    const crew = new Crew(w, x, z, 2.8);
    const f = crew.add(elf(rng), x, z - 0.9, 0);
    hold(f.armR, tool('hammer'));
    const fan = crew.add(elf(rng), x + 2.2, z + 1.4, -2.4);
    let built = 0;
    let inHand = false; // a part taken off the mat for the blow in progress
    let ham = 0;
    let rest = 0;
    let ride = -1; // -1 building; 0.. riding (laps)
    let a = 0;
    const self: Activity = {
      update(dt, t) {
        if (self.ending && (ride < 0 ? built === 0 : ride > 1e3)) {
          if (inHand) spares.put();
          return void (self.done = true);
        }
        if (crew.attend(dt, t)) return;
        if (ride < 0) {
          // Building: a blow per part, a beat between.
          if (rest > 0) return void ((rest -= dt), arms(f, -0.5));
          bend(f, 0.45, 0.4);
          if (!inHand) {
            if (!spares.take()) return void arms(f, -0.4);
            inHand = true;
          }
          const was = ham;
          ham += dt / 1.1;
          f.armR.rotation.x = blow(ham % 1) * 0.8;
          if (Math.floor(ham) === Math.floor(was)) return;
          w.sound('tap', x, z);
          inHand = false;
          reveal(bike, ++built);
          rest = 0.4;
          if (built >= bike.children.length) {
            ride = 0;
            a = 0;
            w.cue('finish', x, z);
            bend(f, 0);
          }
          return;
        }
        if (ride > 1e3) {
          // Parked; the rider steps off and both admire it.
          arms(f, -2.6), arms(fan, -2.6);
          if ((ride += dt) > 1e3 + 2.5) self.done = true;
          return;
        }
        // Riding round a circle: the rider sits on the saddle, knees pumping, the wheels go round.
        ride += dt;
        a += dt * 0.7;
        const R = 1.9;
        const bx = x + Math.cos(a) * R;
        const bz = z + Math.sin(a) * R * 0.7;
        const head = Math.atan2(-Math.sin(a) * R * 0.7, Math.cos(a) * R) + Math.PI;
        w.cam.place(rig, bx, bz);
        rig.rotation.y = head - Math.PI / 2;
        w.cam.place(f.group, bx, bz, 0.55);
        f.group.rotation.y = head;
        bend(f, 0.2, 0.6);
        f.legL.rotation.x = -0.8 + Math.sin(t * 8) * 0.6;
        f.legR.rotation.x = -0.8 - Math.sin(t * 8) * 0.6;
        arms(f, -1.3);
        fan.group.rotation.y = Math.atan2(bx - fan.group.position.x, bz - fan.group.position.z);
        fan.armR.rotation.x = -2.6 + Math.sin(t * 6) * 0.3; // waving
        if (beatOf(t, dt, 0.5)) w.sound('swish', bx, bz);
        if (a > Math.PI * 4) {
          // Two laps: stop where it was built, ring the bell, hop off.
          w.sound('chime', bx, bz);
          w.cam.place(rig, x, z);
          rig.rotation.y = 0;
          w.cam.place(f.group, x, z - 0.9);
          f.group.rotation.y = 0;
          bend(f, 0);
          ride = 1e3 + 0.001;
        }
      },
    };
    spares.owner = self;
    return self;
  },
};

// ---- The choir: elves with songbooks by the tree, swaying, verse after verse ----------

export const choir: ActivityDef = {
  id: 'choir',
  radius: 2.4,
  weight: 1.2,
  needs: ['pile'],
  at(w, rng) {
    const s = spotOf(w, 'pile')!;
    for (let i = 0; i < 10; i++) {
      const p = { x: s.x + rng.range(-3, 3), z: s.z + rng.range(1.5, 3.5) };
      if (w.isFree(p.x, p.z, 2.4)) return p;
    }
    return null;
  },
  spawn(w, x, z, rng) {
    const crew = new Crew(w, x, z, 2.4);
    const n = rng.int(3, 4);
    const singers = Array.from({ length: n }, (_, i) => {
      const f = crew.add(elf(rng), x - (n - 1) * 0.55 + i * 1.1, z - 0.3 + (i % 2) * 0.3, 0);
      hold(f.armL, solid((p) => p(0.5, 0.08, 0.4, 0xc8343a, 0, 0, 0.1)), -0.7, 0.25);
      return f;
    });
    // Notes sung from a singer's mouth: each rises, shrinks away and is gone, then the next is sung.
    const notes = [0, 1, 2].map(() => {
      const g = solid((p) => {
        p(0.16, 0.14, 0.06, 0x2a2420, 0, 0, 0);
        p(0.05, 0.4, 0.05, 0x2a2420, 0.07, 0.1, 0);
        p(0.16, 0.06, 0.05, 0x2a2420, 0.14, 0.45, 0);
      });
      g.visible = false;
      w.scene.add(g);
      return g;
    });
    const nu = notes.map(() => -1); // 0..1 while a note rises, -1 when it is free to be sung
    const nx = notes.map(() => 0);
    let verse = 0;
    let clock = rng.range(0, 2);
    const self: Activity = {
      update(dt, t) {
        const singing = clock < 10;
        if (self.ending && !singing && nu.every((v) => v < 0)) return void (self.done = true);
        if (crew.attend(dt, t)) return;
        clock += dt;
        if (clock > 13) (clock = 0), verse++;
        singers.forEach((f, i) => {
          // Swaying together, books up; between verses they turn the page.
          f.group.rotation.z = singing ? Math.sin(t * 2.2) * 0.12 : 0;
          f.armL.rotation.x = -1.3;
          f.armR.rotation.x = singing ? -1.1 + Math.sin(t * 2.2 + i) * 0.15 : -1.5 + Math.sin(t * 6) * 0.3;
          f.torso.rotation.x = singing ? -0.12 : 0.1;
        });
        if (singing && beatOf(t, dt, 1.1)) {
          w.sound('chime', x, z);
          const free = nu.findIndex((v) => v < 0);
          if (free >= 0) (nu[free] = 0), (nx[free] = x - (n - 1) * 0.55 + rng.int(0, n - 1) * 1.1);
        }
        notes.forEach((m, i) => {
          if (nu[i] < 0) return;
          const u = (nu[i] += dt / 3.2);
          if (u >= 1) return void ((nu[i] = -1), (m.visible = false)); // shrunk to nothing: sung
          m.visible = true;
          w.cam.place(m, nx[i] + Math.sin(u * 6) * 0.2, z - 0.2, 1.9 + u * 1.8);
          m.scale.setScalar(1.2 * Math.min(1, u * 5) * (1 - u));
        });
        if (!singing && beatOf(clock, dt, 1)) w.sound('swish', x, z);
        void verse;
      },
    };
    return self;
  },
};

// ---- Forty winks: an elf asleep on a heap of sacks, "zZz" drifting up ---------------

export const nap: ActivityDef = {
  id: 'nap',
  radius: 1.4,
  weight: 0.9,
  life: [40, 90],
  spawn(w, x, z, rng) {
    furniture(w, x, z, (p) => {
      // A heap of soft sacks.
      for (let i = 0; i < 4; i++) p(1.1, 0.5, 0.9, rng.pick([0xb89a6a, 0xa8865a, 0xc8a878]), -0.4 + (i % 2) * 0.8, 0, -0.3 + Math.floor(i / 2) * 0.6, rng.range(-0.3, 0.3));
      p(1.2, 0.4, 0.9, 0xc8a878, 0, 0.5, 0);
    });
    const crew = new Crew(w, x, z, 1.4);
    const f = crew.add(elf(rng), x + 1.3, z + 0.6, -1.2);
    // The Zs: three white Zs of growing size that float up and fade, one after another.
    const zs = [0.6, 0.85, 1.1].map((s) => {
      const g = solid((p) => {
        p(0.4, 0.08, 0.06, 0xf8f8ff, 0, 0.36, 0);
        for (let i = 0; i < 3; i++) p(0.1, 0.1, 0.06, 0xf8f8ff, 0.12 - i * 0.12, 0.27 - i * 0.09, 0); // the diagonal, in steps
        p(0.4, 0.08, 0.06, 0xf8f8ff, 0, 0, 0);
      });
      g.scale.setScalar(s);
      g.visible = false;
      w.scene.add(g);
      return g;
    });
    const zu = zs.map(() => -1); // 0..1 while a Z drifts up, -1 when free to be breathed out
    let zClock = 0;
    let state: 'settle' | 'sleep' | 'wake' = 'settle';
    let clock = 0;
    const drift = (dt: number, speed: number) =>
      zs.forEach((g, i) => {
        if (zu[i] < 0) return;
        const u = (zu[i] += (dt / 4) * speed);
        if (u >= 1) return void ((zu[i] = -1), (g.visible = false)); // faded out
        g.visible = true;
        w.cam.place(g, x + 0.3 + u * 0.7 + Math.sin(u * 5) * 0.1, z - 0.3, 1.6 + u * 2.2);
        g.scale.setScalar((0.5 + i * 0.25) * Math.min(1, u * 5) * (1 - u * 0.9));
      });
    const self: Activity = {
      update(dt, t) {
        if (self.ending && state === 'sleep') (state = 'wake'), (clock = 0);
        clock += dt;
        if (state === 'settle') {
          // Climbs onto the heap and lies back.
          const u = Math.min(1, clock / 1.5);
          w.cam.place(f.group, x + 1.3 - u * 1.3, z + 0.6 - u * 0.6, u * 0.9);
          f.group.rotation.set(-u * 1.35, -1.2 + u * 1.2, 0);
          if (u >= 1) (state = 'sleep'), (clock = 0);
          return;
        }
        if (state === 'sleep') {
          // Breathing slowly; Zs drifting up.
          f.torso.scale.y = 1 + Math.sin(t * 1.6) * 0.04;
          arms(f, -0.2);
          if ((zClock -= dt) <= 0) {
            // A breath out: the next Z leaves the sleeper's mouth.
            zClock = 3.2;
            w.sound('puff', x, z);
            const free = zu.findIndex((v) => v < 0);
            if (free >= 0) zu[free] = 0;
          }
          drift(dt, 1);
          return;
        }
        // Wakes: sits up, a big stretch with arms high, and hops down; the last Zs fade away.
        drift(dt, 2.5);
        f.torso.scale.y = 1;
        const u = Math.min(1, clock / 1.2);
        f.group.rotation.set(-1.35 * (1 - u), 0, 0);
        arms(f, clock < 2.2 ? -2.9 : 0);
        if (clock > 2.4) {
          w.cam.place(f.group, x + 1.3, z + 0.6);
          f.group.rotation.set(0, 0, 0);
          self.done = true;
        }
      },
    };
    return self;
  },
};

// ---- The quality inspector: a huge magnifying glass, a long look, a thumbs-up ----------

export const inspector: ActivityDef = {
  id: 'inspector',
  radius: 0.6,
  weight: 1.2,
  life: [50, 110],
  at: (w, rng) => (bayOf(w).stations.length >= 2 ? w.spot(1, rng) : null),
  spawn(w, x, z, rng) {
    const k = new Walker(w, elf(rng), x, z, { speed: 1.3, stride: 0.32, sfx: 'wood' });
    const crew = new Crew(w, x, z, 0);
    crew.walker(k);
    const glass = hold(k.fig.armR, tool('magnifier'));
    const pad = hold(k.fig.armL, solid((p) => p(0.5, 0.06, 0.66, 0xf4f0e6, 0, 0, 0)), -0.7, 0.25);
    let stay = 0;
    let at: { x: number; z: number; r: number } | null = null;
    const go = () => {
      const list = bayOf(w).stations;
      if (!list.length) return;
      at = rng.pick(list);
      k.goTo(at.x + rng.range(-0.6, 0.6), at.z + at.r + 0.9);
    };
    go();
    const self: Activity = {
      update(dt, t) {
        if (self.ending && stay <= 0) return void (self.done = true);
        crew.x = k.x;
        crew.z = k.z;
        if (crew.attend(dt, t)) return;
        if (stay > 0) {
          stay -= dt;
          if (at) k.face(at.x, at.z);
          if (stay > 2.5) {
            // Peering closely: leaning right in, the glass held out, moving slowly.
            bend(k.fig, 0.55);
            k.fig.armR.rotation.x = -1.5 + Math.sin(t * 1.5) * 0.15;
            k.fig.armR.rotation.z = Math.sin(t * 0.9) * 0.3;
            k.fig.armL.rotation.x = -0.9;
          } else {
            // A tick on the pad (tap) and a thumbs-up.
            bend(k.fig, 0);
            k.fig.armR.rotation.z = 0;
            k.fig.armR.rotation.x = stay > 1.2 ? -1.0 : -2.7;
            if (stay < 2.4 && stay + dt >= 2.4) w.sound('tap', k.x, k.z);
            if (stay < 1.2 && stay + dt >= 1.2) w.sound('chime', k.x, k.z);
          }
          if (stay <= 0) (arms(k.fig, 0), go());
          return;
        }
        arms(k.fig, -0.6, -0.9);
        if (walkTo(k, dt, 0.9)) stay = rng.range(5, 7);
        void glass;
        void pad;
      },
    };
    return self;
  },
};

// ---- Hauls: parts and presents come in through the door, finished things go out or to the tree ----

const kitLoad = (rng: RNG) =>
  carried(rng, 3, (p, x, y, z) => {
    p(0.12, 0.22, 0.12, 0x2f7a4a, x - 0.06, y, z);
    p(0.14, 0.1, 0.14, rng.pick(TOY_COLS), x + 0.08, y, z);
  });
const giftsLoad = (rng: RNG) => {
  const g = pieces(4, (p, i) => present(p, 0.5, 0.36, 0.5, rng.pick(PAPERS), rng.pick(RIBBONS), 0, i * 0.37, 0, (i % 2) * 0.3));
  g.position.set(0, 0.4, 0.5);
  return { obj: g as THREE.Object3D, show: (n: number) => reveal(g, n) };
};

/** Kits of snow-globe parts from the store. */
export const globeKitsIn = haul({
  id: 'globeKitsIn', from: DOOR, to: 'globeParts', batch: [2, 3], pace: 0.6,
  who: (rng) => elf(rng), load: kitLoad, pause: lookUp,
});
/** A crate of boxed snow globes, off to the sleigh. */
export const globesOut = haul({
  id: 'globesOut', from: 'boxedGlobes', to: DOOR, batch: [3, 4], pace: 0.7,
  who: (rng) => elf(rng),
  load: (rng) => carried(rng, 4, (p, x, y, z) => toy(p, 'globe', rng.pick(TOY_COLS), rng.pick(TOY_COLS), x, y, z, 0.4)),
  pause: lookUp,
});
/** Plain bars for the xylophone rack. */
export const xyloBarsIn = haul({
  id: 'xyloBarsIn', from: DOOR, to: 'xyloBars', batch: [4, 6], pace: 0.5,
  who: (rng) => elf(rng),
  load: (rng) => carried(rng, 6, (p, x, y, z) => p(0.1, 0.1, 0.5, 0xa8a49c, x, y, z)),
  pause: lookUp,
});
/** Finished xylophones, off to the sleigh. */
export const xylosOut = haul({
  id: 'xylosOut', from: 'xylos', to: DOOR, batch: [2, 3], pace: 0.8,
  who: (rng) => elf(rng),
  load: (rng) => carried(rng, 3, (p, x, y, z) => { for (let b = 0; b < 4; b++) p(0.05, 0.06, 0.3 - b * 0.04, rng.pick(TOY_COLS), x - 0.08 + b * 0.055, y, z); }),
  pause: lookUp,
});
/** Wrapped, untagged presents for the tag table. */
export const untaggedIn = haul({
  id: 'untaggedIn', from: DOOR, to: 'untagged', batch: [2, 4], pace: 0.6,
  who: (rng) => elf(rng), load: giftsLoad, pause: lookUp,
});
/** Tagged presents carried to the pile under the tree. */
export const taggedToTree = haul({
  id: 'taggedToTree', from: 'tagged', to: 'presents', batch: [3, 4], pace: 0.7,
  who: (rng) => elf(rng), load: giftsLoad, pause: lookUp,
});
const taggedToDoor = haul({
  id: 'taggedOut', from: 'tagged', to: DOOR, batch: [3, 4], pace: 0.7,
  who: (rng) => elf(rng), load: giftsLoad, pause: lookUp,
});
/** With no tree in the room, tagged presents go straight out of the door. */
export const taggedOut: ActivityDef = { ...taggedToDoor, at: (w, rng) => (w.stocksOf('presents').length ? null : taggedToDoor.at!(w, rng)) };

export const MORE: ActivityDef[] = [
  snowGlobe, xylophone, giftTags, teaParty, puppetShow, kite, bicycle, choir, nap, inspector,
  globeKitsIn, globesOut, xyloBarsIn, xylosOut, untaggedIn, taggedToTree, taggedOut,
];
