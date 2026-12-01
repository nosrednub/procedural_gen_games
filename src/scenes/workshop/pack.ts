// Packing and paperwork: presents get wrapped and carried to the tree, letters
// sorted, the List checked. These stations move things from place to place,
// which is what makes the room feel connected. Nothing is conjured: boxes come
// off the flat-pack stack, letters out of the mail sack, loads off the racks.
import * as THREE from 'three';
import { lam } from '../../engine/kit';
import { Walker, Figure, bend, arms, arc, makeMrsClaus, canLeave } from '../../engine/actors';
import type { Activity, ActivityDef, Obstacle, World } from '../../engine/world';
import type { RNG } from '../../engine/rng';
import {
  bayOf, spotOf, Crew, Beat, Hop, elf, hold, tool, into, present, bench, stool, reveal, benchAt, benchFor, stepTo, BENCH_H, walkTo, PAPERS, RIBBONS, WOODS, furniture, solid, Visitor,
} from './shop';

const CARD = 0xc8a070;
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** A stack of n presents (children shown bottom-up), each one merged mesh. */
function stack(n: number, rng: { pick<T>(a: readonly T[]): T; range(a: number, b: number): number }, s = 0.7): THREE.Group {
  const g = new THREE.Group();
  for (let i = 0; i < n; i++) {
    const c = solid((p) => present(p, s, s * 0.7, s, rng.pick(PAPERS), rng.pick(RIBBONS), 0, 0, 0, rng.range(-0.3, 0.3)));
    c.position.y = i * s * 0.72;
    g.add(c);
  }
  return g;
}

// ---- Wrapping: box -> paper -> ribbon -> bow; full stacks go to the tree ------------

function wrapStation(w: World, x: number, z: number, rng: RNG, home: Obstacle, mrs: boolean): Activity {
  let paper = rng.pick(PAPERS);
  const papers = [paper, rng.pick(PAPERS), rng.pick(PAPERS), rng.pick(PAPERS)];
  furniture(w, x, z, (p, cut) => {
    p(0.34, 0.34, 1.0, paper, -0.9, BENCH_H, 0), p(0.36, 0.04, 0.3, 0xf4f0e6, -0.9, BENCH_H + 0.3, 0.2); // paper roll, its end unrolled
    p(0.24, 0.3, 0.24, rng.pick(RIBBONS), 0.9, BENCH_H, 0.3); // ribbon spool
    p(0.24, 0.3, 0.24, rng.pick(RIBBONS), 1.15, BENCH_H, 0.15);
    p(0.3, 0.03, 0.06, 0x8a8a94, 0.6, BENCH_H, -0.3, 0.4), p(0.3, 0.03, 0.06, 0x8a8a94, 0.6, BENCH_H, -0.3, -0.4); // scissors
    p(0.16, 0.12, 0.16, 0xd8c890, 0.95, BENCH_H, -0.25); // tape
    cut();
    for (let i = 0; i < 3; i++) p(0.7, 0.6, 0.7, CARD, -0.9, i * 0.6, -1.7, i * 0.2); // flat-packed boxes behind
    cut();
    // A rack of standing paper rolls.
    p(1.2, 0.1, 0.5, 0x5a3a24, 1.0, 0, -1.7), p(1.2, 0.08, 0.08, 0x5a3a24, 1.0, 1.1, -1.9);
    papers.forEach((c, i) => p(0.18, 1.2, 0.18, c, 0.6 + i * 0.27, 0.1, -1.75));
    cut();
    // Ribbon offcuts and paper scraps on the floor.
    for (let i = 0; i < 5; i++) p(0.26, 0.02, 0.08, rng.pick([...RIBBONS, ...PAPERS]), rng.range(-1.2, 1.4), 0, rng.range(0.5, 1.4), rng.range(0, 3));
  });
  // The present being wrapped: [box, ribbon x, ribbon z, bow, bow].
  const gift = new THREE.Group();
  const q = into(gift);
  q(1.1, 0.8, 1.1, CARD, 0, 0, 0);
  const rib = rng.pick(RIBBONS);
  q(1.14, 0.82, 0.2, rib, 0, 0, 0), q(0.2, 0.82, 1.14, rib, 0, 0, 0);
  q(0.46, 0.22, 0.22, rib, -0.14, 0.8, 0, 0.6), q(0.46, 0.22, 0.22, rib, 0.14, 0.8, 0, -0.6);
  const card = lam(CARD);
  const box = gift.children[0] as THREE.Mesh;
  w.cam.place(gift, x, z, BENCH_H);
  w.scene.add(gift);
  const bench0 = gift.position.clone();
  const pile = stack(6, rng, 0.8); // a tall stack grows beside the bench
  w.cam.place(pile, x + 0.9, z + 1.3); // on the floor in front of the bench
  w.scene.add(pile);
  reveal(pile, 0);
  const crew = new Crew(w, x, z, 1.6);
  const fig: Figure = mrs ? canLeave(makeMrsClaus(rng, { detail: true }), 'wood') : elf(rng);
  const me = crew.walker(new Walker(w, fig, x, z - 0.95, { speed: mrs ? 1.2 : 1.6, stride: mrs ? 0.45 : 0.32, sfx: 'wood', home }));
  me.face(x, z + 5);
  let visitor: Visitor | null = null;
  const tree = spotOf(w, 'pile');
  let stage = 0;
  let clock = rng.range(0, 2);
  let stacked = 0;
  let trip: 'none' | 'fetch' | 'out' | 'back' = 'none';
  let move: 'none' | 'toPile' | 'fresh' = 'none';
  const hop = new Hop(gift, 0.9, 0.7);
  const hands = stack(1, rng, 0.6);
  hands.position.set(0, 0.55, 0.45);
  hands.visible = false;
  me.fig.torso.add(hands);
  const show = () => {
    box.material = stage >= 1 ? lam(paper) : card;
    gift.children.forEach((c, i) => (c.visible = i === 0 || (i <= 2 ? stage >= 2 : stage >= 3)));
  };
  show();
  const self: Activity = {
    update(dt, t) {
      if (visitor) (visitor.x = me.x), (visitor.z = me.z), (visitor.t = w.shared.t);
      if (self.ending && trip === 'none' && move === 'none' && stage === 0) return void (self.done = true);
      if (crew.attend(dt, t)) return;
      if (move !== 'none') {
        // A finished present is set on the stack; a fresh box comes off the flat-packs.
        arms(me.fig, -1.2);
        if (!hop.update(dt)) return;
        w.sound('wood', x, z);
        if (move === 'toPile') {
          reveal(pile, ++stacked);
          stage = 0;
          paper = rng.pick(PAPERS);
          show();
          if (stacked >= 6) {
            gift.position.copy(bench0);
            gift.visible = false; // no fresh box until the stack has gone
            move = 'none';
            if (tree) {
              // Step round to the stack, pick it up, and carry it to the tree.
              trip = 'fetch';
              bend(me.fig, 0);
              me.goTo(pile.position.x, pile.position.z - 0.7);
            } else self.done = true; // no tree in this bay: a finished stack, a job done
            return;
          }
          move = 'fresh';
          hop.start(V(x - 0.9, 1.8, z - 1.7), bench0, 1.0);
        } else move = 'none';
        return;
      }
      if (trip !== 'none') {
        // Carrying a full stack to the tree and coming back.
        if (trip !== 'fetch' || hands.visible) arms(me.fig, -1.3);
        else arms(me.fig, 0);
        if (!walkTo(me, dt, trip === 'fetch' ? 0.6 : 1.2)) return;
        if (trip === 'fetch') {
          // Bend, lift the stack, off to the tree.
          reveal(pile, (stacked = 0));
          hands.visible = true;
          w.sound('wood', me.x, me.z);
          trip = 'out';
          if (tree) me.goTo(tree.x, tree.z);
          return;
        }
        if (trip === 'out' && tree) {
          const g = tree.data as THREE.Group;
          tree.n = Math.min(g.children.length, tree.n + 1); // the pile grows; a full pile stays full
          reveal(g, tree.n);
          w.cue('finish', tree.x, tree.z);
          hands.visible = false;
          trip = 'back';
          me.goTo(x, z - 0.95);
        } else {
          trip = 'none';
          me.x = x; // back at its place (steering may have stopped it a step short)
          me.z = z - 0.95;
          me.face(x, z + 5);
          // And a fresh box from the flat-packs to start again.
          move = 'fresh';
          hop.start(V(x - 0.9, 1.8, z - 1.7), bench0, 1.0);
        }
        return;
      }
      clock += dt;
      // Folding and tying: both hands busy over the table, a soft beat of taps.
      me.fig.armR.rotation.x = -1.2 + Math.sin(t * 4) * 0.3;
      me.fig.armL.rotation.x = -1.2 + Math.sin(t * 4 + 2) * 0.3;
      bend(me.fig, 0.3);
      if (Math.floor(clock / 1.3) !== Math.floor((clock - dt) / 1.3) && clock < 2.6) w.sound('tap', x, z);
      if (clock < 2.6) return;
      clock = 0;
      if (stage < 3) {
        stage++;
        show();
        w.sound(stage === 1 ? 'swish' : 'tap', x, z);
        return;
      }
      // Done: onto the stack beside the table.
      move = 'toPile';
      const slot = pile.children[stacked];
      hop.start(gift.position, slot.position.clone().add(pile.position), 0.9);
    },
  };
  if (mrs) visitor = bayOf(w).shop.enlist({ x, z, t: w.shared.t, who: 'mrs', act: self });
  if (visitor) crew.own.push(visitor);
  return self;
}

export const wrapping: ActivityDef = {
  id: 'wrapping',
  radius: 0.9, // works at one of the hall's benches (see benchAt)
  needs: ['bench'],
  at: benchFor('wrap'),
  weight: 3,
  max: 2,
  packUp: true, // the loose things (paper, ribbon, the stack) are tidied away
  spawn: (w, x, z, rng, home) => wrapStation(w, x, z, rng, home, false),
};

/** Mrs. Claus helps with the wrapping (there is only one of her). */
export const mrsWrap: ActivityDef = {
  id: 'mrsWrap',
  radius: 0.9,
  needs: ['bench'],
  weight: 1.2,
  packUp: true,
  life: [80, 160],
  at: (w, rng) => (bayOf(w).shop.present('mrs') ? null : benchAt(w, rng, 'wrap')),
  spawn: (w, x, z, rng, home) => wrapStation(w, x, z, rng, home, true),
};

// ---- Carrier: an elf takes a load off a rack and carries it to where it's needed -----

export const carrier: ActivityDef = {
  id: 'carrier',
  radius: 0.6,
  weight: 1.4,
  max: 2,
  // Only where there are racks and stacks to take loads from.
  at: (w, rng) => (bayOf(w).stores.length >= 2 ? w.spot(1, rng) : null),
  spawn(w, x, z, rng) {
    const walker = new Walker(w, elf(rng), x, z, { speed: rng.range(1.4, 1.9), stride: 0.32, sfx: 'wood' });
    const crew = new Crew(w, x, z, 0); // radius 0: not a station Santa visits
    crew.walker(walker);
    const load = stack(rng.int(2, 4), rng, 0.55);
    load.position.set(0, 0.5, 0.45);
    walker.fig.torso.add(load);
    let holding = rng.chance(0.5);
    let pause = rng.range(0, 2);
    let swapped = false;
    const b = bayOf(w);
    const next = () => {
      // Empty-handed: to a rack or stack to take a load. Loaded: to the tree, the
      // shelf, or another rack to restock it (it is put away, never dropped).
      const pl = (['pile', 'shelf'] as const).map((k) => spotOf(w, k)).filter((s) => s) as { x: number; z: number }[];
      const list = holding ? [...pl, ...pl, ...b.stores] : b.stores;
      if (list.length) {
        const p = rng.pick(list);
        walker.goTo(p.x, p.z);
      }
    };
    next();
    const self: Activity = {
      update(dt, t) {
        if (self.ending && !holding && pause <= 0) return void (self.done = true);
        crew.x = walker.x; // Santa is looked for around the walker, wherever it is
        crew.z = walker.z;
        if (crew.attend(dt, t)) return;
        load.visible = holding;
        if (pause > 0) {
          // Bend down: the load is lifted off the rack, or set down, at the bottom of the bend.
          pause -= dt;
          const k = Math.sin(Math.min(1, pause / 1.2) * Math.PI);
          bend(walker.fig, 0.4 * k, 0.4 * k);
          arms(walker.fig, -1.0 - k * 0.3);
          if (!swapped && pause < 0.6) {
            swapped = true;
            holding = !holding;
            load.visible = holding;
            w.sound('wood', walker.x, walker.z);
            if (!holding) {
              const tree = spotOf(w, 'pile');
              if (tree && Math.hypot(tree.x - walker.x, tree.z - walker.z) < 2.5) {
                const g = tree.data as THREE.Group;
                tree.n = Math.min(g.children.length, tree.n + 1);
                reveal(g, tree.n);
              }
            }
          }
          if (pause <= 0) next();
          return;
        }
        arms(walker.fig, holding ? -1.3 : 0, holding ? -1.3 : 0);
        if (walkTo(walker, dt)) {
          pause = 1.2;
          swapped = false;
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
  at: benchFor('mail'),
  weight: 2,
  max: 2,
  spawn(w, x, z, rng) {
    const env = [0xf4f0e6, 0xe8e0c8, 0xd8e4f0, 0xf0d8d8];
    furniture(w, x, z, (p, cut) => {
      stool(p, 0, -0.95, rng.pick(WOODS));
      cut();
      // The mail sack behind, letters spilling from its mouth.
      p(1.0, 0.9, 0.8, 0xa8865a, -1.1, 0, -1.8), p(0.6, 0.3, 0.5, 0xa8865a, -1.1, 0.9, -1.8);
      for (let i = 0; i < 4; i++) p(0.5, 0.06, 0.34, rng.pick(env), -1.1 + rng.range(-0.3, 0.3), 1.1 + i * 0.04, -1.7 + rng.range(-0.1, 0.2), rng.range(-0.6, 0.6));
      for (let i = 0; i < 3; i++) p(0.5, 0.04, 0.34, rng.pick(env), -0.5 + rng.range(-0.3, 0.3), 0, -1.4 + rng.range(-0.2, 0.2), rng.range(-0.8, 0.8));
      cut();
      for (let i = 0; i < 3; i++) p(0.7, 0.4, 0.6, 0x9a7a4a, -0.8 + i * 0.8, 0, 1.25), p(0.74, 0.05, 0.64, 0x7a5a34, -0.8 + i * 0.8, 0.4, 1.25); // baskets in front
      cut();
      // On the bench: a stamp and pad, a magnifying glass, a candle stub.
      p(0.3, 0.06, 0.2, 0x2c3f78, 0.8, BENCH_H, 0.2), p(0.1, 0.2, 0.1, 0x7a4a2c, 0.95, BENCH_H, -0.1);
      p(0.22, 0.04, 0.22, 0xc8ccd4, -1.0, BENCH_H, 0.25), p(0.06, 0.04, 0.24, 0x7a4a2c, -1.0, BENCH_H, 0.45);
    });
    // The heap on the table and what each basket holds, as visible-count stacks.
    const mk = (n: number, bx: number, by: number, bz: number) => {
      const g = new THREE.Group();
      const q = into(g);
      for (let i = 0; i < n; i++) q(0.72, 0.09, 0.5, rng.pick(env), rng.range(-0.1, 0.1), i * 0.1, rng.range(-0.08, 0.08), rng.range(-0.4, 0.4));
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
    const seat = { x, z: z - 0.95 };
    const f = crew.add(elf(rng), seat.x, seat.z, 0, 0.12);
    bend(f, 0.25, 0.7);
    const bundle = solid((q) => {
      for (let i = 0; i < 4; i++) q(0.5, 0.06, 0.34, rng.pick(env), 0, i * 0.07, 0, i * 0.3);
    });
    bundle.position.set(0, 0.55, 0.45);
    bundle.visible = false;
    f.torso.add(bundle);
    let left = 12;
    const fill = [0, 0, 0];
    let u = -1;
    let pick = rng.range(0.5, 1.5);
    let to = 0;
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const out = new THREE.Vector3();
    // Refill: 0 none, 1 to the sack, 2 taking letters out, 3 back, 4 sitting down.
    let refill = 0;
    let clock = 0;
    const pos = { ...seat };
    const self: Activity = {
      update(dt, t) {
        if (self.ending && u < 0 && refill === 0) return void (self.done = true);
        if (crew.attend(dt, t)) return;
        if (refill > 0) {
          if (refill === 1 || refill === 3) {
            bend(f, 0);
            arms(f, bundle.visible ? -1.3 : 0);
            const tx = refill === 1 ? x - 0.6 : seat.x;
            const tz = refill === 1 ? z - 1.35 : seat.z;
            if (stepTo(w, f, pos, tx, tz, dt, 1.2)) (refill++, (clock = 0));
          } else if (refill === 2) {
            clock += dt;
            f.group.rotation.y = Math.atan2(-0.5, -0.45);
            bend(f, 0.5 * Math.sin(Math.min(1, clock / 1.4) * Math.PI));
            arms(f, -1.2);
            if (clock > 0.7) bundle.visible = true;
            if (clock > 1.4) refill = 3;
          } else {
            // Sit back down and put the new letters on the table.
            w.cam.place(f.group, seat.x, seat.z, 0.12);
            f.group.rotation.y = 0;
            bend(f, 0.25, 0.7);
            bundle.visible = false;
            left = 12;
            reveal(heap, left);
            w.sound('puff', x, z);
            refill = 0;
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
            fill[to] = Math.min(4, fill[to] + 1); // a full basket stays full
            reveal(bins[to], fill[to]);
            w.sound('tap', x, z);
          }
          return;
        }
        pick -= dt;
        bend(f, 0.25, 0.7);
        f.armR.rotation.x = -1.0 + Math.sin(t * 3) * 0.15;
        f.armL.rotation.x = -1.1;
        if (pick > 0) return;
        if (left <= 0) {
          // The heap is done: fetch more from the mail sack.
          w.cue('finish', x, z);
          refill = 1;
          pos.x = seat.x;
          pos.z = seat.z;
          return;
        }
        // Read it (a pause), then toss it to one of the baskets.
        pick = 1.2;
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
    furniture(w, x, z, (p, cut) => {
      // A tall writing desk with a candle, an ink pot and a pile of books.
      const wood = rng.pick(WOODS);
      bench(p, 1.6, 0.9, 0.95, wood, 0, -0.8);
      p(1.6, 0.6, 0.12, wood, 0, 0.95, -1.2);
      p(0.16, 0.2, 0.16, 0x2a2430, 0.55, 0.95, -0.6), p(0.04, 0.3, 0.04, 0xf4f4f0, 0.6, 1.1, -0.6);
      p(0.2, 0.06, 0.2, 0xc8a040, 0.65, 0.95, -1.0), p(0.12, 0.3, 0.12, 0xf4f0e6, 0.65, 1.0, -1.0); // candlestick
      for (let i = 0; i < 3; i++) p(0.6, 0.18, 0.44, rng.pick([0xa8302c, 0x2f6a44, 0x2c3f78, 0x6a4a3a]), -0.5, 0.95 + i * 0.18, -0.9, i * 0.3);
      cut();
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
    const crew = new Crew(w, x, z, 3);
    const writer = crew.add(elf(rng), x, z - 1.7, 0, 0.18);
    bend(writer, 0.3, 0.6);
    hold(writer.armR, tool('quill'));
    const reader = rng.chance(0.6) ? crew.add(elf(rng), x + 0.9, z + 1, -Math.PI / 2) : null;
    let len = rng.range(0.2, 2);
    let back = false;
    const tick = new Beat(1);
    const dip = new Beat(1);
    const self: Activity = {
      update(dt, t) {
        if (self.ending && len <= 0.3) return void (self.done = true);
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
          // The quill dips in the ink now and then (a tap), a tick on the list (the softest bell).
          if (dip.hit(t / 1.6)) w.sound('tap', x, z);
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

export const PACK: ActivityDef[] = [wrapping, mrsWrap, carrier, letters, listCheck];
