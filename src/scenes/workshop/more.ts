// More stations, so every room is a different mix. Each has one chunky hero
// object that changes as the work goes on, big readable motions with a beat
// between steps, and a whole arc (it begins, makes visible progress, finishes).
//   bench:  snow globes, tuning a xylophone, writing gift tags
//   floor:  a dolls' tea party, a puppet show, kite testing, a bicycle built
//           and test-ridden, a choir by the tree, an elf napping in the sacks
//   walker: the quality inspector with a huge magnifying glass
import * as THREE from 'three';
import { Walker, bend, arms, stride } from '../../engine/actors';
import type { Activity, ActivityDef, World } from '../../engine/world';
import {
  bayOf, spotOf, Crew, Hop, ShowOff, elf, hold, tool, reveal, stool, crate, into, solid, toy, toyGroup, present, furniture,
  benchFor, blow, walkTo, BENCH_H, WOODS, TOY_COLS, PAPERS, RIBBONS, Put,
} from './shop';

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

// ---- Snow globes: base, a little scene, the glass dome; shaken; held up; boxed --------

export const snowGlobe: ActivityDef = {
  id: 'snowGlobe',
  radius: 0.9,
  needs: ['bench'],
  at: benchFor('toy'),
  weight: 2,
  max: 2,
  spawn(w, x, z, rng) {
    furniture(w, x, z, (p, cut) => {
      // Jars of "snow", little trees and houses waiting in a tray, a crate for finished globes.
      for (let i = 0; i < 3; i++) p(0.3, 0.4, 0.3, 0xe8f4fc, -1.0 + i * 0.36, BENCH_H, 0.35), p(0.32, 0.06, 0.32, 0xc8343a, -1.0 + i * 0.36, BENCH_H + 0.4, 0.35);
      p(0.7, 0.06, 0.45, 0x6a4a34, 0.95, BENCH_H, 0.3);
      for (let i = 0; i < 3; i++) p(0.14, 0.24, 0.14, 0x2f7a4a, 0.8 + i * 0.16, BENCH_H + 0.06, 0.22), p(0.14, 0.12, 0.14, rng.pick(TOY_COLS), 0.8 + i * 0.16, BENCH_H + 0.06, 0.42);
      cut();
      crate(p, 0.9, 1.3, rng.pick(WOODS), 1);
    });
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
    const box = new THREE.Group();
    for (let i = 0; i < 3; i++) {
      const g = solid((p) => toy(p, 'globe', rng.pick(TOY_COLS), col, 0, 0, 0, 0.8));
      g.position.set(i * 0.25 - 0.25, 0, 0);
      box.add(g);
    }
    w.cam.place(box, x + 0.9, z + 1.3, 0.3);
    w.scene.add(box);
    reveal(box, 0);
    const show = new ShowOff(f, globe, 1.6);
    let step = 0; // pieces placed
    let clock = rng.range(0, 1);
    let shake = 0;
    let boxed = 0;
    const self: Activity = {
      update(dt, t) {
        if (self.ending && step === 0 && !show.busy) return void (self.done = true);
        if (crew.attend(dt, t)) return;
        if (show.busy) return void show.update(dt, t);
        bend(f, 0.3);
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
            show.start(globe, V(x + 0.9, 0.2, z + 1.3), () => {
              boxed = Math.min(3, boxed + 1);
              reveal(box, boxed);
              globe.position.copy(bench0);
              flakes.visible = false;
              reveal(globe, (step = 0));
              globe.add(flakes);
              w.sound('wood', x, z);
            });
          }
          return;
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
    return self;
  },
};

// ---- Tuning a xylophone: grey bars, struck and filed until each sings in colour ------

export const xylophone: ActivityDef = {
  id: 'xylophone',
  radius: 0.9,
  needs: ['bench'],
  at: benchFor('toy'),
  weight: 1.5,
  spawn(w, x, z, rng) {
    const COLS = [0xd8433a, 0xf08a2a, 0xf2c23a, 0x3fa05a, 0x2f8fd0, 0x8a5ac8];
    furniture(w, x, z, (p) => {
      // The frame, a tuning fork and a file.
      p(2.6, 0.12, 0.16, 0x7a4a2c, 0, BENCH_H, -0.45), p(2.6, 0.12, 0.16, 0x7a4a2c, 0, BENCH_H, 0.45);
      p(0.06, 0.06, 0.4, 0xd8dce4, 1.35, BENCH_H, 0.35, 0.3), p(0.4, 0.05, 0.08, 0x8a8a94, -1.4, BENCH_H, 0.4, -0.3);
    });
    // Each bar exists grey (out of tune) and coloured (tuned); one bar is one child pair.
    const bars: { grey: THREE.Mesh; tuned: THREE.Mesh }[] = [];
    for (let i = 0; i < 6; i++) {
      const d = 1.2 - i * 0.1;
      const bx = x - 1.0 + i * 0.4;
      const mk = (c: number) => {
        const m = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.12, d), new THREE.MeshLambertMaterial({ color: c }));
        m.castShadow = true;
        w.cam.place(m, bx, z, BENCH_H + 0.18);
        w.scene.add(m);
        return m;
      };
      bars.push({ grey: mk(0xa8a49c), tuned: mk(COLS[i]) });
      bars[i].tuned.visible = false;
    }
    const crew = new Crew(w, x, z, 1.6);
    const f = crew.add(elf(rng), x, z - 1.0, 0);
    hold(f.armR, tool('mallet'));
    let tuned = 0;
    let i = 0; // bar being struck
    let clock = 0;
    let mode: 'strike' | 'file' | 'play' | 'bow' = 'strike';
    let dip = 0;
    const self: Activity = {
      update(dt, t) {
        if (self.ending && mode !== 'file') return void (self.done = true);
        if (crew.attend(dt, t)) return;
        clock += dt;
        if (dip > 0 && (dip -= dt) <= 0) bars.forEach((b) => (b.tuned.position.y = b.grey.position.y = BENCH_H + 0.18));
        bend(f, 0.3);
        const bar = bars[Math.min(i, 5)];
        f.group.rotation.y = Math.atan2(bar.grey.position.x - f.group.position.x, 1.4) * 0.8;
        if (mode === 'strike' || mode === 'play') {
          // Mallet up, then down on the bar: it dips, a note.
          const every = mode === 'play' ? 0.45 : 0.9;
          f.armR.rotation.x = -0.8 - Math.max(0, Math.sin((clock / every) * Math.PI)) * 1.3;
          if (clock < every) return;
          clock = 0;
          w.sound('tap', x, z);
          (bar.tuned.visible ? bar.tuned : bar.grey).position.y = BENCH_H + 0.1; // the bar dips as it's struck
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
        // A little bow after playing the scale, then the bars go back to grey for the next one.
        arms(f, 0.2);
        bend(f, 0.6 * Math.sin(Math.min(1, clock / 1.6) * Math.PI));
        if (clock > 1.6) {
          clock = 0;
          mode = 'strike';
          tuned = 0;
          bars.forEach((b) => ((b.grey.visible = true), (b.tuned.visible = false)));
        }
      },
    };
    return self;
  },
};

// ---- Gift tags: one stack of presents gets a tag each and moves to the other stack -------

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
    const N = 5;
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
    reveal(done, 0);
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
    let left = N;
    let clock = 0;
    let stage = 0; // 0 lift one off, 1 write its tag, 2 set it on the other stack
    const self: Activity = {
      update(dt, t) {
        if (self.ending && stage === 0 && !hop.busy) return void (self.done = true);
        if (crew.attend(dt, t)) return;
        bend(f, 0.25, 0.7);
        clock += dt;
        if (stage === 0) {
          if (left === 0) {
            // All tagged: the finished stack gets a proud look, then they go back (a new batch).
            arms(f, -2.6);
            if (clock > 2) (clock = 0), (left = N), reveal(todo, N), reveal(done, 0), w.cue('finish', x, z);
            return;
          }
          arms(f, -1.4);
          if (clock < 0.6) return;
          reveal(todo, --left);
          hop.start(todo.position.clone().add(V(0, left * 0.52, 0)), V(x, BENCH_H, z), 0.7);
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
          const k = N - left - 1;
          hop.start(moving.position, done.position.clone().add(V(0, k * 0.52, 0)), 0.9);
          return;
        }
        tag.position.copy(moving.position).add(V(0.2, 0.52, 0.42));
        arms(f, -1.3);
        if (!hop.update(dt)) return;
        tag.visible = moving.visible = false;
        reveal(done, N - left);
        w.sound('wood', x, z);
        stage = 0;
        clock = 0;
      },
    };
    return self;
  },
};

// ---- A dolls' tea party: the elf pours for each doll, then sits down to a cup itself ----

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
    // Cups at each place: the tea (dark top) appears as it's poured.
    const cups = seats.slice(0, 3).map((a) => {
      const g = new THREE.Group();
      into(g)(0.22, 0.18, 0.22, 0xf8f4ea, 0, 0, 0);
      const tea = solid((p) => p(0.18, 0.03, 0.18, 0x8a4a24, 0, 0.17, 0));
      g.add(tea);
      tea.visible = false;
      w.cam.place(g, x + Math.cos(a) * 0.55, z + Math.sin(a) * 0.55, 0.63);
      w.scene.add(g);
      return tea;
    });
    const crew = new Crew(w, x, z, 2.4);
    const home = { x: x + Math.cos(seats[3]) * 1.15, z: z + Math.sin(seats[3]) * 1.15 };
    const f = crew.add(elf(rng), home.x, home.z, Math.atan2(x - home.x, z - home.z));
    const pot = hold(f.armR, solid((p) => {
      p(0.5, 0.42, 0.5, rng.pick([0xc8343a, 0x2f6a44, 0xf4f0e6, 0x2f8fd0]), 0, -0.2, 0.3);
      p(0.1, 0.1, 0.3, 0xf2c23a, 0, 0, 0.62);
    }), -0.8, 0.1);
    const pos = { ...home };
    let i = 0;
    let clock = 0;
    let state: 'pour' | 'walk' | 'sit' = 'walk';
    const at = (k: number) => ({ x: x + Math.cos(seats[k] + 0.45) * 1.05, z: z + Math.sin(seats[k] + 0.45) * 1.05 });
    const self: Activity = {
      update(dt, t) {
        if (self.ending && state !== 'pour') return void ((f.group.position.y = 0), (self.done = true));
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
          // Lean in, tip the pot right over the cup; the cup fills.
          bend(f, 0.35);
          f.armR.rotation.x = -1.5;
          pot.rotation.x = Math.sin(Math.min(1, clock / 1.6) * Math.PI) * 0.9;
          if (clock > 0.9 && !cups[i].visible) (cups[i].visible = true), w.sound('bubble', x, z);
          if (clock < 1.8) return;
          pot.rotation.x = 0;
          i++;
          state = 'walk';
          clock = 0;
          return;
        }
        // Everyone served: sit down and sip politely, little finger out.
        w.cam.place(f.group, home.x, home.z, 0.35);
        f.group.rotation.y = Math.atan2(x - home.x, z - home.z);
        bend(f, 0, 1);
        pot.visible = clock < 0.5;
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

// ---- Kite testing: run in a circle, up it goes, round it flies, reeled in -------------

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
    w.scene.add(k);
    // The string: a few dots from the hand up to the kite.
    const string = [0, 1, 2, 3, 4].map(() => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.06), new THREE.MeshLambertMaterial({ color: 0xf4f0e6 }));
      w.scene.add(m);
      return m;
    });
    const crew = new Crew(w, x, z, 0);
    const f = crew.add(elf(rng), x + 2, z, Math.PI);
    const R = 1.7;
    let u = 0;
    let lift = 0; // 0 on the ground .. 1 flying high
    let reel = false;
    const hand = new THREE.Vector3();
    const self: Activity = {
      update(dt, t) {
        if (self.ending) reel = true;
        if (reel && lift <= 0.01) {
          // Reeled in and picked up.
          k.visible = false;
          string.forEach((m) => (m.visible = false));
          return void (self.done = true);
        }
        if (crew.attend(dt, t)) return;
        // Running round in a circle, string hand high; the kite climbs and trails behind.
        u += dt * (reel ? 0.3 : 0.55);
        lift = reel ? Math.max(0, lift - dt * 0.25) : Math.min(1, lift + dt * 0.12);
        const ex = x + Math.cos(u) * R;
        const ez = z + Math.sin(u) * R;
        w.cam.place(f.group, ex, ez);
        f.group.rotation.y = Math.atan2(-Math.sin(u), Math.cos(u)) + Math.PI;
        stride(f, Math.sin(t * 10) * (reel ? 0.3 : 0.7));
        arms(f, -0.3, -2.6);
        const ka = u - 1.1;
        const kx = x + Math.cos(ka) * (R + 0.6) * (0.4 + lift * 0.6);
        const kz = z + Math.sin(ka) * (R + 0.6) * (0.4 + lift * 0.6) - lift * 1.2;
        const ky = 0.1 + lift * 4.2 + Math.sin(t * 2.3) * 0.3 * lift;
        k.position.set(kx, ky, kz);
        k.rotation.set(-0.9 * lift, -ka, Math.sin(t * 3) * 0.3 * lift);
        hand.set(ex, 1.8, ez);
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
    const crew = new Crew(w, x, z, 2.8);
    const f = crew.add(elf(rng), x, z - 0.9, 0);
    hold(f.armR, tool('hammer'));
    const fan = crew.add(elf(rng), x + 2.2, z + 1.4, -2.4);
    let built = 0;
    let ham = 0;
    let rest = 0;
    let ride = -1; // -1 building; 0.. riding (laps)
    let a = 0;
    const self: Activity = {
      update(dt, t) {
        if (self.ending && (ride < 0 ? built === 0 : ride > 1e3)) return void (self.done = true);
        if (crew.attend(dt, t)) return;
        if (ride < 0) {
          // Building: a blow per part, a beat between.
          if (rest > 0) return void ((rest -= dt), arms(f, -0.5));
          bend(f, 0.45, 0.4);
          const was = ham;
          ham += dt / 1.1;
          f.armR.rotation.x = blow(ham % 1) * 0.8;
          if (Math.floor(ham) === Math.floor(was)) return;
          w.sound('tap', x, z);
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
    // Notes floating up from the choir: little black quavers that rise and fade.
    const notes = [0, 1, 2].map(() => {
      const g = solid((p) => {
        p(0.16, 0.14, 0.06, 0x2a2420, 0, 0, 0);
        p(0.05, 0.4, 0.05, 0x2a2420, 0.07, 0.1, 0);
        p(0.16, 0.06, 0.05, 0x2a2420, 0.14, 0.45, 0);
      });
      w.scene.add(g);
      return g;
    });
    let verse = 0;
    let clock = rng.range(0, 2);
    const self: Activity = {
      update(dt, t) {
        const singing = clock < 10;
        if (self.ending && !singing) {
          notes.forEach((m) => (m.visible = false));
          return void (self.done = true);
        }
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
        notes.forEach((m, i) => {
          const u = (t * 0.4 + i / 3) % 1;
          m.visible = singing;
          w.cam.place(m, x + (i - 1) * 1.2 + Math.sin(u * 6) * 0.2, z - 0.2, 1.9 + u * 1.8);
          m.scale.setScalar(1.2 - u * 0.7);
        });
        if (singing && beatOf(t, dt, 1.1)) w.sound('chime', x, z);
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
    let state: 'settle' | 'sleep' | 'wake' = 'settle';
    let clock = 0;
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
          zs.forEach((g, i) => {
            const u = (t * 0.25 + i / 3) % 1;
            g.visible = true;
            w.cam.place(g, x + 0.3 + u * 0.6 + i * 0.1, z - 0.3, 1.6 + u * 2.0 + i * 0.3);
            g.scale.setScalar((0.5 + i * 0.25) * (1 - u * 0.5));
          });
          if (beatOf(t, dt, 3.2)) w.sound('puff', x, z);
          return;
        }
        // Wakes: sits up, a big stretch with arms high, and hops down.
        zs.forEach((g) => (g.visible = false));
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

export const MORE: ActivityDef[] = [snowGlobe, xylophone, giftTags, teaParty, puppetShow, kite, bicycle, choir, nap, inspector];
