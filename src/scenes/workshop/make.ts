// Making stations: things take shape on the bench. Each keeps a little state
// machine (work beats -> a piece appears -> finished -> starts over) so that
// progress is visible from across the room, and pauses whenever Santa visits.
//
// The pattern for every station: static furniture into a Batch (merged into
// the bay), moving things into w.scene (the bay's live group), elves in a Crew.
import * as THREE from 'three';
import { lam } from '../../engine/kit';
import { bend, arms } from '../../engine/actors';
import type { Activity, ActivityDef, World } from '../../engine/world';
import {
  bayOf, Crew, Beat, elf, hold, tool, toyGroup, reveal, bench, stool, crate, into, WOODS, TOY_COLS, GREY, ToyKind, furniture, benchAt, BENCH_H,
} from './shop';

const RAW = [0xd8b07a, 0xc89a62]; // fresh-cut wood, before paint
const WOODEN: ToyKind[] = ['horse', 'train', 'boat', 'duck', 'blocks'];


/** A toy that can be shown piece by piece (each box a child). */
function pieces(w: World, kind: ToyKind, a: number, b: number, x: number, y: number, z: number, s = 1.2): THREE.Group {
  const g = toyGroup(kind, a, b, s);
  w.cam.place(g, x, z, y);
  w.scene.add(g);
  reveal(g, 0);
  return g;
}

/** A row of finished toys beside a station: shown one more each time one is done. */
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

// ---- Carpentry: a sawyer cuts, a joiner assembles a wooden toy ---------------------

export const carpentry: ActivityDef = {
  id: 'carpentry',
  radius: 3,
  weight: 1.5,
  spawn(w, x, z, rng) {
    const wood = rng.pick(WOODS);
    furniture(w, x, z, (p) => {
      // Sawhorse with a plank, a joiner's bench to the right, offcuts on the floor.
      for (const dx of [-1.6, -0.4]) p(0.12, 0.8, 0.7, 0x5a3a24, dx, 0, 0), p(0.16, 0.12, 0.8, 0x5a3a24, dx, 0.8, 0);
      p(2.6, 0.14, 0.5, RAW[0], -1.0, 0.92, 0);
      bench(p, 1.8, 0.9, 0.8, wood, 1.4, -0.1);
      p(0.5, 0.1, 0.2, RAW[1], -0.6, 0, 0.8, 0.5), p(0.4, 0.1, 0.2, RAW[0], 0.2, 0, 0.9, -0.3);
    });
    bayOf(w).dust.push({ x: x - 0.6, z: z + 0.2, r: 2.6 });
    const crew = new Crew(w, x, z, 3);
    const sawyer = crew.add(elf(rng), x - 1.0, z - 0.8, 0);
    hold(sawyer.armR, tool('saw'));
    const joiner = crew.add(elf(rng), x + 1.4, z - 0.95, 0);
    hold(joiner.armR, tool('hammer'));
    const kind = rng.pick(WOODEN);
    const work = pieces(w, kind, RAW[0], RAW[1], x + 1.2, 0.8, z - 0.1);
    const done = shelfRow(w, () => kind, () => [RAW[0], RAW[1]], x + 0.85, 0, z + 0.9, 3, 0.8);
    let phase = rng.range(0, 6);
    let made = 0;
    let shown = 0;
    let rest = 0;
    let knock = 0;
    const stroke = new Beat(Math.PI * 2);
    // The engine sets `ending` when it wants a wrap-up; stop at a calm moment.
    const self: Activity = {
      update(dt, t) {
        if (self.ending && (shown === 0 || rest > 0)) return void (self.done = true);
        if (crew.attend(dt, t)) return;
        phase += dt * 3.2;
        // Sawing: the arm pushes and pulls along the cut, the body rocks with it.
        sawyer.armR.rotation.x = -1.0 + Math.sin(phase) * 0.45;
        sawyer.armL.rotation.x = -0.7;
        bend(sawyer, 0.3 + Math.sin(phase) * 0.06);
        // The joiner hammers on each fourth stroke, and a new piece appears.
        knock = Math.max(0, knock - dt * 4);
        joiner.armR.rotation.x = -0.8 - knock * 1.2;
        joiner.armL.rotation.x = -0.9;
        if (rest > 0) {
          rest -= dt;
          if (rest <= 0) {
            // Off the bench and onto the floor row; the row clears after three.
            made = (made + 1) % 4;
            reveal(done, made);
            reveal(work, 0);
            shown = 0;
          }
          return;
        }
        if (stroke.hit(phase) && rng.chance(0.45)) {
          knock = 1;
          w.sound('tap', x, z);
          reveal(work, ++shown);
          if (shown >= work.children.length) {
            rest = 3;
            w.cue('finish', x, z);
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
    furniture(w, x, z, (p) => {
      p(0.3, 0.3, 0.3, 0x5a5a66, -0.75, 0.8, -0.2); // vise
      p(0.2, 0.1, 0.5, 0x8a8a94, 0.7, 0.8, 0.2); // spanner
      crate(p, 0.9, 1.3, wood, 1); // in front of the bench, for finished toys
    });
    const crew = new Crew(w, x, z, 1.6);
    const f = crew.add(elf(rng), x, z - 0.95, 0);
    hold(f.armR, tool('hammer'));
    const kinds: ToyKind[] = ['train', 'drum', 'robot', 'jack', 'boat'];
    const kind = rng.pick(kinds);
    const col = (): [number, number] => [rng.pick(TOY_COLS), rng.pick(TOY_COLS)];
    let [a, b] = col();
    let work = pieces(w, kind, a, b, x, 0.8, z);
    const box = shelfRow(w, () => kind, col, x + 0.65, 0.3, z + 1.3, 3, 0.25);
    let phase = rng.range(0, 5);
    let shown = 0;
    let inBox = 0;
    let hop = -1;
    const from = new THREE.Vector3();
    const tap = new Beat(Math.PI * 2);
    const self: Activity = {
      update(dt, t) {
        if (self.ending && (hop < 0 && shown === 0)) return void (self.done = true);
        if (crew.attend(dt, t)) return;
        if (hop >= 0) {
          // The finished toy hops from the bench into the crate.
          hop += dt * 1.2;
          const u = Math.min(1, hop);
          work.position.set(from.x + (x + 0.9 - from.x) * u, from.y + Math.sin(u * Math.PI) * 1.4 - u * 0.5, from.z + (z + 1.3 - from.z) * u);
          if (u >= 1) {
            hop = -1;
            work.removeFromParent();
            inBox = (inBox + 1) % 4;
            reveal(box, inBox);
            [a, b] = col();
            work = pieces(w, kind, a, b, x, 0.8, z);
            shown = 0;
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
          w.sound('tap', x, z);
          if (rng.chance(0.5)) reveal(work, ++shown);
          if (shown >= work.children.length) {
            hop = 0;
            from.copy(work.position);
            w.cue('finish', x, z);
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
    const width = 3.2;
    const pots = [rng.pick(TOY_COLS), rng.pick(TOY_COLS), rng.pick(TOY_COLS)];
    furniture(w, x, z, (p) => {
      pots.forEach((c, i) => {
        p(0.3, 0.3, 0.3, 0xd8d8d0, -0.6 + i * 0.4, 0.8, 0.4);
        p(0.24, 0.04, 0.24, c, -0.6 + i * 0.4, 1.1, 0.4);
      });
      // Paint drips on the floor.
      for (let i = 0; i < 5; i++) p(0.2, 0.02, 0.2, rng.pick(pots), rng.range(-width / 2, width / 2), 0, rng.range(0.6, 1.2));
    });
    const crew = new Crew(w, x, z, 1.6);
    const painters = [crew.add(elf(rng), x - 0.5, z - 1.0, 0)];
    if (rng.chance(0.5)) painters.push(crew.add(elf(rng), x + 0.7, z - 1.0, 0));
    painters.forEach((f, i) => hold(f.armR, tool('brush', pots[i])));
    // Each toy exists twice, bare and painted; painting swaps which one shows.
    const kind = rng.pick<ToyKind>(['horse', 'duck', 'doll', 'robot', 'boat', 'drum', 'bear']);
    const bare: THREE.Group[] = [];
    const done: THREE.Group[] = [];
    for (let i = 0; i < n; i++) {
      const tx = x - 0.95 + i * 0.95;
      for (const [list, a, b] of [[bare, GREY, 0xa8a49c], [done, rng.pick(pots), rng.pick(TOY_COLS)]] as const) {
        const g = toyGroup(kind, a, b, 1.1);
        w.cam.place(g, tx, z - 0.15, BENCH_H);
        w.scene.add(g);
        list.push(g);
      }
    }
    let cur = 0;
    let dabs = 0;
    let rest = 0;
    const set = (k: number) => bare.forEach((g, i) => ((g.visible = i >= k), (done[i].visible = i < k)));
    set(0);
    let phase = rng.range(0, 6);
    const dab = new Beat(Math.PI * 2);
    const self: Activity = {
      update(dt, t) {
        if (self.ending && (rest > 0 || cur === 0)) return void (self.done = true);
        if (crew.attend(dt, t)) return;
        if (rest > 0) {
          // A finished tray dries a while; then a fresh bare tray arrives.
          rest -= dt;
          if (rest <= 0) (cur = 0), set(0);
          painters.forEach((f) => arms(f, 0, 0));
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
        if (dab.hit(phase) && ++dabs >= 3) {
          dabs = 0;
          set(++cur);
          if (cur >= n) {
            rest = 9;
            w.cue('finish', x, z);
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
    furniture(w, x, z, (p) => {
      stool(p, -0.3, -0.95, rng.pick(WOODS));
      // A basket of yarn and fabric rolls in front of the bench.
      p(0.8, 0.4, 0.6, 0x9a7a4a, -0.6, 0, 1.2);
      for (let i = 0; i < 3; i++) p(0.25, 0.25, 0.25, rng.pick(TOY_COLS), -0.82 + i * 0.22, 0.4, 1.2);
    });
    const crew = new Crew(w, x, z, 1.6);
    const f = crew.add(elf(rng), x - 0.3, z - 0.95, 0, 0.15);
    bend(f, 0.2, 0.7);
    hold(f.armR, tool('needle'));
    const bear = pieces(w, 'bear', fur, 0x3a2a24, x - 0.3, BENCH_H, z, 1.4);
    const row = shelfRow(w, () => 'bear', furs, x + 0.55, BENCH_H, z + 0.1, 3, 0.45); // finished bears sit along the bench
    let phase = rng.range(0, 6);
    let shown = 0;
    let sat = 0;
    let rest = 0;
    const st = new Beat(Math.PI * 2);
    const self: Activity = {
      update(dt, t) {
        if (self.ending && (shown === 0 || rest > 0)) return void (self.done = true);
        if (crew.attend(dt, t)) return;
        if (rest > 0) {
          rest -= dt;
          if (rest <= 0) {
            sat = (sat + 1) % 4;
            reveal(row, sat);
            reveal(bear, (shown = 0));
          }
          return;
        }
        bend(f, 0.2, 0.7);
        // Small up-and-down stitches: the needle hand pulls the thread up high.
        phase += dt * 3;
        f.armR.rotation.x = -1.0 - Math.max(0, Math.sin(phase)) * 0.9;
        f.armL.rotation.x = -0.9;
        if (st.hit(phase) && rng.chance(0.4)) {
          reveal(bear, ++shown);
          if (shown >= bear.children.length) {
            rest = 4;
            w.cue('finish', x, z);
          }
        }
      },
    };
    return self;
  },
};

// ---- Doll house: two elves build it floor by floor, then paint it -----------------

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
    add(2.5, 0.12, 1.5, trim, 0, 1.3, 0);
    add(2.4, 1.0, 0.12, walls, 0, 1.42, -0.7);
    add(0.12, 1.0, 1.4, walls, -1.15, 1.42, 0), add(0.12, 1.0, 1.4, walls, 1.15, 1.42, 0);
    add(2.7, 0.3, 1.7, roof, 0, 2.42, 0), add(2.0, 0.3, 1.3, roof, 0, 2.72, 0), add(1.2, 0.3, 0.9, roof, 0, 3.02, 0);
    add(0.3, 0.6, 0.3, 0x8a3a2a, 0.7, 2.9, -0.3);
    add(0.6, 0.6, 0.5, rng.pick(TOY_COLS), -0.5, 0.2, -0.3); // a tiny bed and table inside
    add(0.5, 0.4, 0.5, rng.pick(TOY_COLS), 0.5, 1.42, -0.3);
    w.cam.place(g, x, z - 0.2);
    w.scene.add(g);
    const parts = g.children as THREE.Mesh[];
    const rawMat = parts.map((m) => m.material);
    furniture(w, x, z, (q) => q(3.4, 0.08, 2.4, 0x6a4a34, 0, 0, -0.2)); // a dust sheet underneath
    const crew = new Crew(w, x, z, 3);
    const a = crew.add(elf(rng), x - 1.9, z - 0.4, Math.PI / 2);
    const b = crew.add(elf(rng), x + 1.9, z - 0.2, -Math.PI / 2);
    hold(a.armR, tool('hammer'));
    hold(b.armR, tool('brush', walls));
    let built = 0;
    let painted = 0;
    let clock = rng.range(0, 2);
    let rest = 0;
    reveal(g, 0);
    const self: Activity = {
      update(dt, t) {
        if (self.ending && (rest > 0 || built === 0)) return void (self.done = true);
        if (crew.attend(dt, t)) return;
        if (rest > 0) {
          // Admire it a while, then it is wrapped away and a new one begins.
          rest -= dt;
          arms(a, 0, 0), arms(b, 0, 0);
          if (rest <= 0) {
            built = painted = 0;
            reveal(g, 0);
            parts.forEach((m, i) => (m.material = rawMat[i]));
          }
          return;
        }
        clock += dt;
        const building = built < parts.length;
        const pace = building ? 2.2 : 1.4;
        const s = Math.sin(clock * Math.PI * 2 / pace * 2);
        a.armR.rotation.x = -1.2 - Math.max(0, s) * 0.9;
        b.armR.rotation.x = building ? -2.2 + s * 0.3 : -1.4 + s * 0.4;
        b.armL.rotation.x = -1.6;
        if (clock < pace) return;
        clock = 0;
        if (building) {
          reveal(g, ++built);
          w.sound('tap', x, z);
        } else if (painted < parts.length) {
          // Never tint a shared lam() material: swap in the painted one instead.
          parts[painted].material = lam(paint[painted]);
          painted++;
        } else {
          rest = 14;
          w.cue('finish', x, z);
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
    furniture(w, x, z, (p) => {
      // A tall frame holding three spools, and a basket for full reels.
      p(0.2, 1.8, 0.2, 0x5a3a24, -1.0, 0, 0), p(0.2, 1.8, 0.2, 0x5a3a24, 1.0, 0, 0);
      p(2.2, 0.16, 0.3, 0x5a3a24, 0, 1.8, 0);
      p(2.2, 0.6, 0.8, rng.pick(WOODS), 0, 0, 0.1);
      for (let i = 0; i < 3; i++) p(0.12, 1.1, 0.06, cols[i], -0.6 + i * 0.6, 0.6, 0.42); // ribbons running down
      p(0.9, 0.4, 0.9, 0x9a7a4a, 1.7, 0, 0.6);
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
    w.cam.place(reel, x + 0.6, z + 0.45, 0.9);
    w.scene.add(reel);
    const basket = shelfRow(w, () => 'drum', () => [cols[1], cols[0]], x + 1.45, 0.3, z + 0.6, 3, 0.25);
    basket.scale.setScalar(0.6);
    const crew = new Crew(w, x, z, 1.6);
    const f = crew.add(elf(rng), x - 1.6, z + 0.3, Math.PI / 2);
    let phase = rng.range(0, 6);
    let full = 0;
    let reels = 0;
    const turn = new Beat(Math.PI * 2);
    const self: Activity = {
      update(dt, t) {
        if (self.ending && (full < 0.05)) return void (self.done = true);
        if (crew.attend(dt, t)) return;
        phase += dt * 2.2;
        crank.rotation.x = phase;
        // The hand follows the crank handle round and round.
        f.armR.rotation.x = -1.3 + Math.sin(phase) * 0.45;
        f.armL.rotation.x = -0.4;
        for (const s of spools) s.rotation.x = -phase * 1.6;
        full = Math.min(1, full + dt * 0.03);
        reel.scale.set(1, 0.4 + full * 0.8, 0.4 + full * 0.8);
        reel.rotation.x = phase * 0.8;
        if (turn.hit(phase) && full >= 1) {
          full = 0;
          reels = (reels + 1) % 4;
          reveal(basket, reels);
          w.sound('chime', x, z);
        }
      },
    };
    return self;
  },
};

export const MAKE: ActivityDef[] = [carpentry, tinker, painting, sewing, dollhouse, ribbons];
