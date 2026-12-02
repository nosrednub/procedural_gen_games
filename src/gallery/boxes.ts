// The twelve dioramas. Each is a Spec: its stage (scenery built once into its
// one chunk), its time of day, how many people it wants, and the activities
// the director brings in. Activities come from the scenes' own pools (winter,
// village, workshop); each box provides the places they need.
import { Chunk } from '../engine/chunks';
import { Builder, Palette, Smoke } from '../scenes/village/props';
import { buildHouse, House } from '../scenes/village/houses';
import { lantern, bigTree, stable, stall, fence } from '../scenes/village/landmarks';
import { graze, feed, brush, calfWalk } from '../scenes/village/animals';
import { mailSort, treeDecorate } from '../scenes/village/play';
import { lamplighter, treeLighting } from '../scenes/village/town';
import { stroller, dogWalk, sledPull, skating } from '../scenes/winter/core';
import { PLAY } from '../scenes/winter/play';
import { carolers, cocoaStand, couple, mailCarrier } from '../scenes/winter/life';
import { hockey } from '../scenes/winter/more';
import { paintPond } from '../scenes/winter/land';
import { Batch } from '../scenes/workshop/shop';
import { fireside } from '../scenes/workshop/fixtures';
import { shelfUnit } from '../scenes/workshop/bay';
import { wrapping, mrsWrap } from '../scenes/workshop/pack';
import { knit } from '../scenes/workshop/mrs';
import { fireTend, dog, cocoa } from '../scenes/workshop/life';
import { train, tops, balls, march } from '../scenes/workshop/test';
import { C, Spec, Kit, Diorama, pin, byId, tune } from './diorama';
import { snowGround, path, plaza, floor, village, border, post, backWall, workshop, workbench, presentTree, hearth, fort, mailbox, fir } from './parts';
import { letterDrop, postie, mailStock } from './acts';

const play = (id: string) => byId(PLAY, id);

/** A house of the village kind at (x, z) facing us; registers its door (winter and village style), lamp and chimneys. */
function house(k: Kit, b: Builder, P: Palette, x: number, z: number, kind: 'cottage' | 'post', smoke?: Smoke): House {
  const { c } = k;
  const h = buildHouse(b, c.rng, P, x, z, 0, { kind });
  c.world.block(h.x, h.z, h.rx, h.rz);
  const door = { ...h.door, rx: 0.6, rz: 0.6 };
  c.world.places.door0 = door;
  c.world.places.door = { x: h.door.x, z: h.door.z + 0.9, rx: 0.6, rz: 0.6 };
  if (kind === 'post') c.world.places.post = door;
  if (h.lamp) c.lamp(h.lamp.x, h.lamp.y, h.lamp.z, h.lamp.power, h.lamp.reach);
  if (smoke) for (const ch of h.chimneys) smoke.add(ch);
  path(c, [{ x: h.door.x, z: h.door.z + 0.4 }, { x: h.door.x + 0.6, z: C + 3 }, { x: h.door.x - 0.4, z: C + 12 }], 1.3);
  return h;
}

/** Chimney smoke for a diorama (one Points object; updated in frame()). */
function smokeFor(c: Chunk): Smoke {
  return new Smoke(c.group, c.rng.fork(), 2, 14);
}

export function specs(): Spec[] {
  let smoke1: Smoke | null = null;
  let smoke5: Smoke | null = null;
  let smoke11: Smoke | null = null;
  const puff = (s: Smoke | null) => (dt: number, _t: number, d: Diorama) => s?.update(dt, d.wind, d.shared.night);

  return [
    // 1 ---- Building a snowman in a front garden -------------------------------------------
    {
      title: 'The Snowman',
      core: { x0: C - 8, z0: C - 11.5, x1: C + 8, z1: C + 6 },
      time: 0.86,
      linger: 30,
      people: 3,
      pool: () => [pin(play('snowman'), 0, 1.8, { weight: 5 }), tune(play('snow-angels'), { weight: 1 }), play('catch-flakes'), dogWalk, stroller],
      build(k) {
        const { c, noise, rng } = k;
        snowGround(c, noise);
        const { b, P } = village(c);
        smoke1 = smokeFor(c);
        house(k, b, P, C + rng.range(-2, 2), C - 7, 'cottage', smoke1);
        fence(b, C - 13, C - 1.4, C + 6.6, 0x8a5a3a);
        fence(b, C + 1.4, C + 13, C + 6.6, 0x8a5a3a);
        b.frame(C - 1.4, C + 6.6).box(0.24, 1.2, 0.24, 0x6a4428).frame(C + 1.4, C + 6.6).box(0.24, 1.2, 0.24, 0x6a4428).frame();
        post(c, b, P, C - 2.4, C + 5.6);
        border(c, b, rng, 6, [{ x: C, z: C - 6, r: 6 }, { x: C, z: C + 2, r: 6 }]);
        b.build(c.group);
      },
      frame: (dt, t, d) => puff(smoke1)(dt, t, d),
    },

    // 2 ---- Skating on a small round pond ---------------------------------------------------
    {
      title: 'The Pond',
      time: 0.04,
      people: 3,
      pool: () => [tune(skating, { weight: 5 }), hockey, play('ice-shuffle'), stroller],
      build(k) {
        const { c, noise, rng } = k;
        snowGround(c, noise);
        c.ground.styles[1] = { add: [60, 46, 30], decay: 0.007 }; // skate marks on the ice
        const pond = { x: C, z: C + 0.8, rx: 6.4, rz: 3.6 };
        paintPond(c, pond.x, pond.z, pond.rx, pond.rz, rng.fork());
        c.world.places.pond = pond;
        c.world.block(pond.x, pond.z, pond.rx * 1.12, pond.rz * 1.2);
        const { b, P } = village(c);
        // A bench to lace skates on, and a lantern for the evening.
        b.frame(C - 4, C - 4.6).box(2.0, 0.14, 0.6, 0x7a5232, 0, 0.5, 0).box(2.0, 0.5, 0.1, 0x7a5232, 0, 0.65, -0.3);
        b.box(0.12, 0.5, 0.5, 0x5a3a24, -0.85, 0, 0).box(0.12, 0.5, 0.5, 0x5a3a24, 0.85, 0, 0).box(1.9, 0.08, 0.45, 0xeef2ff, 0, 0.64, 0.04).frame();
        c.world.block(C - 4, C - 4.6, 1.1, 0.4);
        post(c, b, P, C + 5, C - 4.4);
        border(c, b, rng, 8, [{ x: C, z: C + 1, r: 8 }]);
        b.build(c.group);
      },
    },

    // 3 ---- Elves wrapping presents at a table ------------------------------------------------
    {
      title: 'Wrapping Presents',
      indoor: true,
      time: 0.12,
      people: 3,
      tidy: 'pieces',
      pool: () => [tune(wrapping, { weight: 4 }), mrsWrap, tune(dog, { weight: 0.6 }), tune(cocoa, { weight: 0.6 })],
      build(k) {
        const { c } = k;
        floor(c, { x: C, z: C + 2, w: 10, d: 5, col: '#7a2a2a', edge: '#c8a050' });
        const { b, P } = village(c);
        const bay = workshop(c, C - 6);
        backWall(c, b, P, C - 6, { window: C - 4.5, garland: true });
        workbench(c, b, bay, C - 1, C - 1.4, 2);
        presentTree(c, b, bay, C + 6.2, C - 4, 4.6);
        b.build(c.group);
      },
    },

    // 4 ---- Reindeer at the stable: grazing, feeding, brushing --------------------------------
    {
      title: 'The Reindeer',
      time: 0.15,
      people: 4,
      core: { x0: C - 9, z0: C - 9, x1: C + 9, z1: C + 6 },
      pool: () => [graze, feed, tune(brush, { weight: 2 }), calfWalk],
      build(k) {
        const { c, noise, rng } = k;
        snowGround(c, noise);
        const { b, P } = village(c);
        stable(c, b, P, C - 3.2, C - 3, 1);
        path(c, [{ x: C - 3, z: C + 1 }, { x: C - 1, z: C + 5 }, { x: C + 1, z: C + 12 }], 1.6);
        border(c, b, rng, 5, [{ x: C, z: C - 3, r: 9 }, { x: C, z: C + 4, r: 6 }]);
        b.build(c.group);
      },
    },

    // 5 ---- A cottage at night: carolers with lanterns -----------------------------------------
    {
      title: 'Carols at Night',
      core: { x0: C - 8, z0: C - 11.5, x1: C + 8, z1: C + 6 },
      time: 0.42,
      people: 4,
      pool: () => [pin(carolers, 0, 2.2, { weight: 5 }), stroller, dogWalk],
      build(k) {
        const { c, noise, rng } = k;
        snowGround(c, noise);
        const { b, P } = village(c);
        smoke5 = smokeFor(c);
        house(k, b, P, C + rng.range(-1.5, 1.5), C - 6.8, 'cottage', smoke5);
        post(c, b, P, C + 5.4, C - 2.6);
        border(c, b, rng, 7, [{ x: C, z: C - 6, r: 6 }, { x: C, z: C + 2, r: 6.5 }]);
        b.build(c.group);
      },
      frame: (dt, t, d) => puff(smoke5)(dt, t, d),
    },

    // 6 ---- A little sledding hill ----------------------------------------------------------
    {
      title: 'The Sledding Hill',
      time: 0.8,
      linger: 22,
      people: 3,
      pool: () => [pin(play('sled-hill'), 0, 0.6, { weight: 5 }), sledPull, stroller],
      build(k) {
        const { c, noise, rng } = k;
        snowGround(c, noise);
        const { b } = village(c);
        border(c, b, rng, 9, [{ x: C, z: C + 1, r: 8.5 }]);
        b.build(c.group);
      },
    },

    // 7 ---- A cocoa stand under a lamp post --------------------------------------------------
    {
      title: 'Hot Cocoa',
      time: 0.21,
      people: 4,
      tidy: 'pieces',
      pool: () => [pin(cocoaStand, -1, -0.4, { weight: 5, life: [140, 240] }), couple, stroller, dogWalk],
      build(k) {
        const { c, noise, rng } = k;
        snowGround(c, noise);
        path(c, [{ x: C - 14, z: C + 3.5 }, { x: C, z: C + 3 }, { x: C + 14, z: C + 4 }], 2.6);
        const { b, P } = village(c);
        post(c, b, P, C + 2.1, C - 1.9);
        border(c, b, rng, 7, [{ x: C, z: C + 1, r: 7.5 }]);
        b.build(c.group);
      },
    },

    // 8 ---- Fireside: Mrs. Claus knitting, the cat asleep, stockings on the mantel ------------
    {
      title: 'By the Fire',
      indoor: true,
      time: 0.62,
      people: 3,
      tidy: 'pieces',
      pool: () => [tune(knit, { weight: 5, life: [120, 220] }), fireTend, tune(dog, { weight: 0.8 }), tune(cocoa, { weight: 0.8 })],
      build(k) {
        const { c, rng } = k;
        floor(c, { x: C, z: C + 0.6, w: 9, d: 5, round: true, col: '#2f5a3e', edge: '#c8a050' });
        const { b, P } = village(c);
        const bay = workshop(c, C - 6);
        backWall(c, b, P, C - 6, { window: C + 6.5, garland: false });
        hearth(c, b, bay, C, C - 6);
        const batch = new Batch();
        fireside(bay, batch.put, rng, C, C - 6 + 3.8);
        batch.build(c.group);
        // A little fir in a pot by the window.
        b.box(0.8, 0.6, 0.8, 0x8a3a2a, C + 6.5, 0, C - 4.2);
        fir(b, rng, C + 6.5, C - 4.2, 2.6);
        c.world.block(C + 6.5, C - 4.2, 0.9);
        // A reading lamp on a little table beside the chair: warm light for the long evening.
        b.frame(C - 6.2, C - 2.6).box(0.9, 0.7, 0.9, 0x6a4228).box(0.12, 0.7, 0.12, 0x3a2a1e, 0, 0.7, 0);
        b.glow(0.6, 0.45, 0.6, P.lantern, 0, 1.35, 0).frame();
        c.world.block(C - 6.2, C - 2.6, 0.6);
        c.lamp(C - 6.2, 1.9, C - 2.2, 12, 13, 0xffc27a, true);
        b.build(c.group);
      },
    },

    // 9 ---- A snowball fight between two little forts ------------------------------------------
    {
      title: 'Snowball Fight',
      time: 0.7,
      linger: 15,
      people: 4,
      pool: () => [pin(play('snowball-fight'), 0, 0.6, { weight: 5 }), stroller, dogWalk],
      build(k) {
        const { c, noise, rng } = k;
        snowGround(c, noise);
        const { b } = village(c);
        fort(c, b, C - 5.6, C + 0.6, 1);
        fort(c, b, C + 5.6, C + 0.6, -1);
        border(c, b, rng, 8, [{ x: C, z: C + 0.5, r: 9 }]);
        b.build(c.group);
      },
    },

    // 10 ---- Decorating the tree in a tiny town square -----------------------------------------
    {
      title: 'The Town Tree',
      time: 0.2,
      linger: 150, // the baubles stay up a good while
      people: 4,
      tidy: 'pieces',
      pool: () => [tune(treeDecorate, { weight: 4 }), tune(treeLighting, { weight: 1.2 }), tune(lamplighter, { weight: 1.5 }), stroller],
      build(k) {
        const { c, noise, rng } = k;
        snowGround(c, noise);
        plaza(c, C, C - 0.5, 7.5);
        const { b, P } = village(c);
        const tr = bigTree(c, b, P, C, C - 3, rng.range(8.5, 9.5));
        c.world.places.tree = { x: C, z: C - 3, rx: tr + 0.7, rz: tr + 0.7 };
        c.world.places.square = { x: C, z: C - 0.5, rx: 7.5, rz: 7.5 };
        lantern(c, b, P, C - 6.4, C + 3, true, 1);
        lantern(c, b, P, C + 6.4, C + 3, true, 2);
        lantern(c, b, P, C - 5.5, C - 5.5, false, 0);
        lantern(c, b, P, C + 5.5, C - 5.5, false, 0);
        stall(c, b, P, C - 9.8, C - 4, 0);
        border(c, b, rng, 5, [{ x: C, z: C - 1, r: 10 }]);
        b.build(c.group);
      },
    },

    // 11 ---- The post office corner: letters into the mailbox, mail sorted outside --------------
    {
      title: 'The Post Office',
      core: { x0: C - 8, z0: C - 11.5, x1: C + 8, z1: C + 6 },
      time: 0.95,
      people: 3,
      tidy: 'pieces',
      pool: () => [tune(mailSort, { weight: 3, packUp: true }), letterDrop({ x: C + 5.2, z: C + 2.4 }), postie({ x: C + 5.2, z: C + 2.4 }), tune(mailCarrier, { weight: 1 }), stroller],
      build(k) {
        const { c, noise, rng } = k;
        snowGround(c, noise);
        const { b, P } = village(c);
        smoke11 = smokeFor(c);
        house(k, b, P, C - 1.5, C - 6.5, 'post', smoke11);
        const stand = mailbox(c, b, C + 5.2, C + 1.45);
        mailStock(c, C + 5.2, C + 1.45, stand, rng.int(0, 2));
        post(c, b, P, C + 3.6, C - 3.2);
        border(c, b, rng, 5, [{ x: C, z: C - 5, r: 7 }, { x: C, z: C + 2, r: 7 }]);
        b.build(c.group);
      },
      frame: (dt, t, d) => puff(smoke11)(dt, t, d),
    },

    // 12 ---- A toy train set up and run round a little track ------------------------------------
    {
      title: 'The Toy Train',
      indoor: true,
      time: 0.34,
      people: 3,
      tidy: 'pieces',
      pool: () => [pin(train, 0, 1.6, { weight: 5 }), tops, balls, march],
      build(k) {
        const { c, rng } = k;
        floor(c, { x: C, z: C + 1.6, w: 11, d: 6.5, round: true, col: '#2c3f78', edge: '#e8d8a8' });
        const { b, P } = village(c);
        workshop(c, C - 6);
        backWall(c, b, P, C - 6, { window: C, garland: true });
        const batch = new Batch();
        for (const sx of [C - 6, C + 6]) shelfUnit(batch.put, rng, sx, C - 6, 0, 3.4);
        batch.build(c.group);
        c.world.block(C - 6, C - 5, 2, 0.9);
        c.world.block(C + 6, C - 5, 2, 0.9);
        b.build(c.group);
      },
    },
  ] satisfies Spec[];
}

