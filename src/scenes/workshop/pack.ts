// Packing and paperwork: presents get wrapped and carried to the tree, letters
// sorted, the List checked. These stations move things from place to place,
// which is what makes the room feel connected.
import * as THREE from 'three';
import { lam } from '../../engine/kit';
import { Walker, bend, arms, arc } from '../../engine/actors';
import type { Activity, ActivityDef } from '../../engine/world';
import {
  bayOf, spotOf, Crew, Beat, elf, hold, tool, into, present, bench, stool, reveal, benchAt, BENCH_H, walkTo, PAPERS, RIBBONS, WOODS, furniture,
} from './shop';

const CARD = 0xc8a070;


/** A stack of n presents (children shown bottom-up). */
function stack(n: number, rng: { pick<T>(a: readonly T[]): T; range(a: number, b: number): number }, s = 0.7): THREE.Group {
  const g = new THREE.Group();
  for (let i = 0; i < n; i++) {
    const c = new THREE.Group();
    present(into(c), s, s * 0.7, s, rng.pick(PAPERS), rng.pick(RIBBONS), 0, 0, 0, rng.range(-0.3, 0.3));
    c.position.y = i * s * 0.72;
    g.add(c);
  }
  return g;
}

// ---- Wrapping: box -> paper -> ribbon -> bow; full stacks go to the tree ------------

export const wrapping: ActivityDef = {
  id: 'wrapping',
  radius: 0.9, // works at one of the hall's benches (see benchAt)
  needs: ['bench'],
  at: benchAt,
  weight: 3,
  max: 2,
  spawn(w, x, z, rng, home) {
    let paper = rng.pick(PAPERS);
    furniture(w, x, z, (p) => {
      p(0.34, 0.34, 1.0, paper, -0.9, BENCH_H, 0); // paper roll
      p(0.24, 0.3, 0.24, rng.pick(RIBBONS), 0.9, BENCH_H, 0.3); // ribbon spool
      for (let i = 0; i < 3; i++) p(0.7, 0.6, 0.7, CARD, -0.9, i * 0.6, -1.7, i * 0.2); // flat-packed boxes behind
    });
    // The present being wrapped: [box, ribbon x, ribbon z, bow, bow].
    const gift = new THREE.Group();
    const q = into(gift);
    q(0.8, 0.6, 0.8, CARD, 0, 0, 0);
    const rib = rng.pick(RIBBONS);
    q(0.84, 0.62, 0.14, rib, 0, 0, 0), q(0.14, 0.62, 0.84, rib, 0, 0, 0);
    q(0.34, 0.16, 0.16, rib, -0.1, 0.6, 0, 0.6), q(0.34, 0.16, 0.16, rib, 0.1, 0.6, 0, -0.6);
    const card = lam(CARD);
    const box = gift.children[0] as THREE.Mesh;
    w.cam.place(gift, x, z, BENCH_H);
    w.scene.add(gift);
    const pile = stack(4, rng);
    w.cam.place(pile, x + 0.9, z + 1.3); // on the floor in front of the bench
    w.scene.add(pile);
    reveal(pile, 0);
    const crew = new Crew(w, x, z, 1.6);
    const me = crew.walker(new Walker(w, elf(rng), x, z - 0.95, { speed: 1.6, stride: 0.32, sfx: 'wood', home }));
    me.face(x, z + 5);
    const tree = spotOf(w, 'pile');
    let stage = 0;
    let clock = rng.range(0, 2);
    let stacked = 0;
    let trip: 'none' | 'out' | 'back' = 'none';
    const hands = stack(1, rng, 0.6);
    hands.position.set(0, 0.55, 0.45);
    hands.visible = false;
    me.fig.torso.add(hands);
    const show = () => {
      box.material = stage >= 1 ? lam(paper) : card;
      gift.children.forEach((c, i) => (c.visible = i === 0 || (i <= 2 ? stage >= 2 : stage >= 3)));
    };
    show();
    // The engine sets `ending` when it wants a wrap-up; stop at a calm moment.
    const self: Activity = {
      update(dt, t) {
        if (self.ending && (trip === 'none' && stage === 0)) return void (self.done = true);
        if (crew.attend(dt, t)) return;
        if (trip !== 'none') {
          // Carrying a full stack to the tree and coming back.
          arms(me.fig, -1.3);
          if (!walkTo(me, dt)) return;
          if (trip === 'out' && tree) {
            const g = tree.data as THREE.Group;
            tree.n = tree.n >= g.children.length ? 6 : tree.n + 1;
            reveal(g, tree.n);
            w.cue('finish', tree.x, tree.z);
            hands.visible = false;
            trip = 'back';
            me.goTo(x, z - 0.95); // (walkTo stops within 1.2; it snaps back below)
          } else {
            trip = 'none';
            me.x = x; // back at its place (steering may have stopped it a step short)
            me.z = z - 0.95;
            me.face(x, z + 5);
          }
          return;
        }
        clock += dt;
        // Folding and tying: both hands busy over the table.
        me.fig.armR.rotation.x = -1.2 + Math.sin(t * 4) * 0.3;
        me.fig.armL.rotation.x = -1.2 + Math.sin(t * 4 + 2) * 0.3;
        bend(me.fig, 0.3);
        if (clock < 2.6) return;
        clock = 0;
        if (stage < 3) {
          stage++;
          show();
          w.sound(stage === 1 ? 'swish' : 'tap', x, z);
          return;
        }
        // Done: onto the stack beside the table, and a fresh box.
        stacked++;
        reveal(pile, stacked);
        stage = 0;
        paper = rng.pick(PAPERS);
        show();
        if (stacked >= 4) {
          stacked = 0;
          reveal(pile, 0);
          if (tree) {
            hands.visible = true;
            trip = 'out';
            bend(me.fig, 0);
            me.goTo(tree.x, tree.z);
          }
        }
      },
    };
    return self;
  },
};

// ---- Carrier: an elf ferries a stack of boxes between places in the bay ------------

export const carrier: ActivityDef = {
  id: 'carrier',
  radius: 0.6,
  weight: 1.4,
  max: 2,
  spawn(w, x, z, rng) {
    const walker = new Walker(w, elf(rng), x, z, { speed: rng.range(1.4, 1.9), stride: 0.32, sfx: 'wood' });
    const crew = new Crew(w, x, z, 0); // radius 0: not a station Santa visits
    crew.walker(walker);
    const load = stack(rng.int(2, 4), rng, 0.55);
    load.position.set(0, 0.5, 0.45);
    walker.fig.torso.add(load);
    let holding = rng.chance(0.5);
    let pause = rng.range(0, 2);
    const next = () => {
      // Somewhere useful: in front of another station, or the tree, or a shelf.
      const b = bayOf(w);
      const pl = (['pile', 'shelf', 'board'] as const).map((k) => spotOf(w, k)).filter((s) => s) as { x: number; z: number }[];
      const st = b.stations.map((s) => ({ x: s.x, z: s.z + s.r + 0.8 }));
      const all = [...pl, ...st];
      const p = all.length ? rng.pick(all) : w.spot(1, rng);
      if (p) walker.goTo(p.x, p.z);
    };
    next();
    const self: Activity = {
      update(dt, t) {
        if (self.ending && (!holding)) return void (self.done = true);
        crew.x = walker.x; // Santa is looked for around the walker, wherever it is
        crew.z = walker.z;
        if (crew.attend(dt, t)) return;
        load.visible = holding;
        if (pause > 0) {
          pause -= dt;
          bend(walker.fig, 0.4 * Math.sin(Math.min(1, pause) * Math.PI), 0.4 * Math.sin(Math.min(1, pause) * Math.PI));
          if (pause <= 0) next();
          return;
        }
        arms(walker.fig, holding ? -1.3 : 0, holding ? -1.3 : 0);
        if (walkTo(walker, dt)) {
          holding = !holding;
          pause = rng.range(1.2, 3);
          w.sound('wood', walker.x, walker.z);
        }
      },
    };
    return self;
  },
};

// ---- Letter sorting: a heap of letters goes into three baskets ----------------------

export const letters: ActivityDef = {
  id: 'letters',
  radius: 0.9, // works at one of the hall's benches (see benchAt)
  needs: ['bench'],
  at: benchAt,
  weight: 2,
  max: 2,
  spawn(w, x, z, rng) {
    const env = [0xf4f0e6, 0xe8e0c8, 0xd8e4f0, 0xf0d8d8];
    furniture(w, x, z, (p) => {
      stool(p, 0, -0.95, rng.pick(WOODS));
      p(1.0, 0.9, 0.8, 0xa8865a, -1.1, 0, -1.8); // the mail sack, behind
      p(0.6, 0.3, 0.5, 0xa8865a, -1.1, 0.9, -1.8);
      for (let i = 0; i < 3; i++) p(0.7, 0.4, 0.6, 0x9a7a4a, -0.8 + i * 0.8, 0, 1.25); // baskets in front
    });
    // The heap on the table and what each basket holds, as visible-count stacks.
    const mk = (n: number, bx: number, by: number, bz: number) => {
      const g = new THREE.Group();
      const q = into(g);
      for (let i = 0; i < n; i++) q(0.5, 0.06, 0.34, rng.pick(env), rng.range(-0.08, 0.08), i * 0.07, rng.range(-0.06, 0.06), rng.range(-0.4, 0.4));
      w.cam.place(g, bx, bz, by);
      w.scene.add(g);
      return g;
    };
    const heap = mk(12, x - 0.3, BENCH_H, z);
    const bins = [0, 1, 2].map((i) => mk(4, x - 0.8 + i * 0.8, 0.12, z + 1.25));
    bins.forEach((b) => reveal(b, 0));
    const fly = mk(1, x, 0, z);
    fly.visible = false;
    const crew = new Crew(w, x, z, 1.6);
    const f = crew.add(elf(rng), x, z - 0.95, 0, 0.12);
    bend(f, 0.25, 0.7);
    let left = 12;
    const fill = [0, 0, 0];
    let u = -1;
    let pick = rng.range(0.5, 1.5);
    let to = 0;
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const out = new THREE.Vector3();
    let refill = 0;
    const self: Activity = {
      update(dt, t) {
        if (self.ending && (u < 0)) return void (self.done = true);
        if (crew.attend(dt, t)) return;
        if (refill > 0) {
          refill -= dt;
          if (refill <= 0) {
            left = 12;
            reveal(heap, left);
            fill.fill(0);
            bins.forEach((g) => reveal(g, 0));
            w.sound('puff', x, z);
          }
          return;
        }
        if (u >= 0) {
          // A letter flies in a little arc into its basket.
          u = Math.min(1, u + dt * 1.6);
          arc(a, b, 0.7, u, out);
          fly.position.copy(out);
          f.armR.rotation.x = -1.5 + u * 0.6;
          if (u >= 1) {
            u = -1;
            fly.visible = false;
            reveal(bins[to], Math.min(4, ++fill[to]));
          }
          return;
        }
        pick -= dt;
        bend(f, 0.25, 0.7);
        f.armR.rotation.x = -1.0 + Math.sin(t * 3) * 0.15;
        f.armL.rotation.x = -1.1;
        if (pick > 0) return;
        if (left <= 0) {
          refill = 4;
          w.cue('finish', x, z);
          return;
        }
        // Read it (a pause), then toss it to one of the baskets.
        pick = rng.range(0.8, 1.8);
        reveal(heap, --left);
        to = rng.int(0, 2);
        a.set(x - 0.3, 1.0, z);
        b.set(bins[to].position.x, 0.4, bins[to].position.z);
        fly.visible = true;
        u = 0;
      },
    };
    return self;
  },
};

// ---- Checking the List: a scroll unrolls across the floor as names get ticked ------

export const listCheck: ActivityDef = {
  id: 'list',
  radius: 3,
  weight: 1.2,
  spawn(w, x, z, rng) {
    furniture(w, x, z, (p) => {
      // A tall writing desk with a candle, an ink pot and a pile of books.
      const wood = rng.pick(WOODS);
      bench(p, 1.6, 0.9, 0.95, wood, 0, -0.8);
      p(1.6, 0.6, 0.12, wood, 0, 0.95, -1.2);
      p(0.16, 0.2, 0.16, 0x2a2430, 0.55, 0.95, -0.6);
      for (let i = 0; i < 3; i++) p(0.6, 0.18, 0.44, rng.pick([0xa8302c, 0x2f6a44, 0x2c3f78, 0x6a4a3a]), -0.5, 0.95 + i * 0.18, -0.9, i * 0.3);
      stool(p, 0, -1.7, wood, 0.6);
    });
    const glow = bayOf(w).c.glows.add(0xffc860, 0.7); // its own: a swept station frees its materials
    const flame = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.2, 0.12), glow);
    w.cam.place(flame, x + 0.65, z - 1.0, 1.4);
    w.scene.add(flame);
    // The scroll: a thin sheet that grows from the desk toward us; its far end is a roll.
    const scroll = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.04, 1).translate(0, 0, 0.5), lam(0xefe2c0));
    scroll.receiveShadow = true;
    w.cam.place(scroll, x, z - 0.4, 0.02);
    w.scene.add(scroll);
    const roll = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.24, 0.24), lam(0xe2d0a4));
    roll.castShadow = true;
    w.scene.add(roll);
    // Ink lines on the scroll as a texture would be overkill: a few dark ticks ride along.
    const crew = new Crew(w, x, z, 3);
    const writer = crew.add(elf(rng), x, z - 1.7, 0, 0.18);
    bend(writer, 0.3, 0.6);
    hold(writer.armR, tool('quill'));
    const reader = rng.chance(0.6) ? crew.add(elf(rng), x + 0.9, z + 1, -Math.PI / 2) : null;
    let len = rng.range(0.2, 2);
    let back = false;
    const tick = new Beat(1);
    const self: Activity = {
      update(dt, t) {
        if (self.ending && (len <= 0.3)) return void (self.done = true);
        if (self.ending) back = true; // wrapping up: roll the scroll back in
        if (crew.attend(dt, t)) return;
        flame.scale.y = 1 + Math.sin(t * 9) * 0.2;
        bend(writer, 0.3, 0.6);
        if (back) {
          len = Math.max(0.2, len - dt * 0.8);
          if (len <= 0.2) back = false;
        } else {
          len += dt * 0.08;
          writer.armR.rotation.x = -1.2 + Math.sin(t * 6) * 0.12;
          writer.armR.rotation.z = Math.sin(t * 2.3) * 0.15;
          // A tick now and then: the softest bell.
          if (tick.hit(t / 7) && rng.chance(0.5)) w.sound('chime', x, z);
          if (len > 4.2) {
            back = true;
            w.cue('finish', x, z);
          }
        }
        scroll.scale.z = len;
        w.cam.place(roll, x, z - 0.4 + len, 0.12);
        if (reader) {
          // Follows the end of the scroll on hands and knees, reading.
          w.cam.place(reader.group, x + 0.9, z - 0.4 + len * 0.8);
          bend(reader, 0.6, 0.8);
          arms(reader, -0.9);
        }
      },
    };
    return self;
  },
};

export const PACK: ActivityDef[] = [wrapping, carrier, letters, listCheck];
