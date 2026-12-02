// Life around the stations: sweeping, the fire, a cocoa break, fetching from
// the high shelf, the conveyor belt, and Santa doing his rounds.
import * as THREE from 'three';
import { lam, box } from '../../engine/kit';
import { Walker, makeSanta, makeDog, canLeave, stride, bend, arms } from '../../engine/actors';
import type { Activity, ActivityDef, World } from '../../engine/world';
import { Stock } from '../../engine/stock';
import {
  bayOf, spotOf, Crew, Beat, Hop, BeltInfo, elf, hold, tool, into, toyGroup, stool, reveal, walkTo, extras, WOODS, TOY_COLS, TOY_KINDS, furniture,
} from './shop';


/** A free spot near a landmark, else anywhere in the bay. */
function nearSpot(w: World, kind: string, dx: number, dz: number, r: number, rng: { range(a: number, b: number): number; next(): number }) {
  const s = spotOf(w, kind);
  if (s) {
    for (let i = 0; i < 12; i++) {
      const x = s.x + dx * (i % 2 ? -1 : 1) + rng.range(-1, 1);
      const z = s.z + dz + rng.range(-0.5, 1.5);
      if (w.isFree(x, z, r)) return { x, z };
    }
  }
  return null;
}

// ---- Sweeper: sweeps the sawdust into a heap, scoops it into a dustpan, tips it in the bin ----
// The bin is a counted Stock ('dust', built by bay.ts); when it fills, an elf carries it out of the door (flow.ts).

export const sweeper: ActivityDef = {
  id: 'sweeper',
  radius: 0.6,
  weight: 1,
  at(w, rng) {
    const d = bayOf(w).dust[0];
    return d ? { x: d.x + rng.range(-1, 1), z: d.z + d.r + 1 } : w.spot(1, rng);
  },
  spawn(w, x, z, rng) {
    const k = new Walker(w, elf(rng, true), x, z, { speed: 0.7, stride: 0.3, sfx: 'wood', prints: 0.8 });
    const crew = new Crew(w, x, z, 0);
    crew.walker(k);
    const broom = hold(k.fig.armR, tool('broom'), -0.5, 0.1);
    broom.rotation.x = 0.5;
    // The heap it makes where it stands (sized by scale, never shown or hidden).
    const mound = new THREE.Group();
    box(0.9, 0.12, 0.8, 0xcfae6a, 0, 0, 0, mound);
    box(0.6, 0.12, 0.5, 0xdcbc78, 0, 0.12, 0, mound);
    box(0.3, 0.1, 0.3, 0xe6c985, 0, 0.24, 0, mound);
    mound.scale.setScalar(0.001);
    w.scene.add(mound);
    w.cam.place(mound, x, z, 0);
    // The dustpan in its left hand, and what it holds.
    const pan = new THREE.Group();
    box(0.6, 0.08, 0.5, 0x8a9098, 0, 0, 0, pan);
    const fill = box(0.46, 0.1, 0.38, 0xcfae6a, 0, 0.08, 0, pan);
    hold(k.fig.armL, pan, -0.75, 0.35);
    pan.visible = false;
    let st: 'sweep' | 'scoop' | 'carry' | 'tip' | 'back' = 'sweep';
    let pause = 1;
    let a = rng.range(0, 6);
    let heap = 0; // target size of the heap, 0..1
    let shown = 0;
    let home = false; // pulling the dust in to the heap
    let loads = rng.int(2, 3); // sweeps per heap
    let clock = 0;
    let waited = 0;
    let bin: Stock | null = null;
    const swish = new Beat(Math.PI);
    const self: Activity = {
      update(dt, t) {
        if (self.done) return; // wrapped up (the director walks it off on its next pass)
        crew.x = k.x;
        crew.z = k.z;
        if (crew.attend(dt, t)) return;
        shown += (heap - shown) * Math.min(1, dt * 3);
        mound.scale.setScalar(Math.max(0.001, shown));
        if (st === 'sweep') {
          // The engine asks to wrap up: pull in what is out, scoop the heap, then go.
          if (self.ending) {
            if (heap < 0.05 && pause > 0) return void (self.done = true);
            if (heap >= 0.05 && pause > 0 && !home) (home = true), (pause = 0), (loads = 0), k.goTo(x, z);
          }
          // The broom swings side to side whether walking or standing still.
          const s = Math.sin(t * 2.2);
          k.fig.armR.rotation.x = -0.5;
          k.fig.armR.rotation.z = s * 0.5;
          k.fig.armL.rotation.x = -0.7;
          bend(k.fig, 0.25);
          if (swish.hit(t * 2.2)) {
            w.sound('swish', k.x, k.z);
            const bx = k.x + k.hx * 0.9 + k.hz * s * 0.5;
            const bz = k.z + k.hz * 0.9 - k.hx * s * 0.5;
            w.stamp(bx, bz, 0.9, 2); // swept: the sawdust parts
          }
          if (pause > 0) {
            pause -= dt;
            if (pause <= 0) {
              if (home) k.goTo(x, z);
              else {
                // Out to a patch of sawdust round the heap, then sweep it back in.
                a += rng.range(0.6, 1.4);
                const r = rng.range(1.5, 3.5);
                const tx = x + Math.cos(a) * r;
                const tz = z + Math.sin(a) * r * 0.7;
                if (w.isFree(tx, tz, 0.4)) k.goTo(tx, tz);
                else pause = 0.2;
              }
            }
            return;
          }
          if (!k.update(dt)) {
            stride(k.fig, 0);
            if (home) {
              home = false;
              heap = Math.min(1, heap + 0.4);
              if (--loads <= 0) (st = 'scoop'), (clock = 0);
              else pause = rng.range(0.6, 1.4);
            } else {
              home = true;
              pause = rng.range(0.3, 0.8);
            }
          } else stride(k.fig, Math.sin(t * 6) * 0.25);
          return;
        }
        k.fig.armR.rotation.set(-0.3, 0, 0);
        if (st === 'scoop') {
          // Crouch with the pan flat on the floor; the heap goes into it.
          clock += dt;
          pan.visible = true;
          fill.visible = false;
          k.face(x, z);
          bend(k.fig, 0.5, 0.5 * Math.sin(Math.min(1, clock / 1.8) * Math.PI));
          k.fig.armL.rotation.x = -1.1;
          heap = Math.max(0, heap - dt / 1.8);
          if (clock > 1.8) {
            heap = shown = 0;
            fill.visible = true;
            bin = w.stocksOf('dust')[0] ?? null;
            bend(k.fig, 0);
            if (bin) (st = 'carry'), k.goTo(bin.stand.x, bin.stand.z);
            else (st = 'sweep'), (pause = 1), (pan.visible = false); // (every room has a bin)
          }
        } else if (st === 'carry') {
          arms(k.fig, -1.2, -0.3);
          stride(k.fig, k.arrived ? 0 : Math.sin(t * 6) * 0.25);
          if (walkTo(k, dt, 0.9)) (st = 'tip'), (clock = 0), stride(k.fig, 0);
        } else if (st === 'tip') {
          // Tip the pan into the bin; if it is full, wait holding it until it is emptied.
          const b = bin!;
          k.face(b.x, b.z);
          if (b.n >= b.cap) {
            clock = 0;
            waited += dt;
            if (self.ending || waited > 90) self.done = true; // it goes off carrying the pan
            return;
          }
          clock += dt;
          bend(k.fig, 0.35 * Math.sin(Math.min(1, clock / 1.2) * Math.PI), 0.2);
          k.fig.armL.rotation.x = -1.2 - Math.min(1, clock / 1.2) * 0.9;
          if (clock > 1.2) {
            b.put(1);
            w.sound('puff', b.x, b.z);
            fill.visible = false;
            bend(k.fig, 0);
            if (self.ending) return void (self.done = true);
            (st = 'back'), k.goTo(x, z);
          }
        } else {
          // Back to the bench with the empty pan.
          pan.visible = false;
          arms(k.fig, 0);
          stride(k.fig, k.arrived ? 0 : Math.sin(t * 6) * 0.25);
          if (walkTo(k, dt, 0.9)) (st = 'sweep'), (pause = rng.range(1, 2)), (loads = rng.int(2, 3)), stride(k.fig, 0);
        }
      },
    };
    return self;
  },
};

// ---- Fire tending: fetch a log, feed the fire (it flares), sit and warm up ----------

export const fireTend: ActivityDef = {
  id: 'fire',
  radius: 0.8,
  weight: 2,
  needs: ['hearth', 'logs'],
  at: (w, rng) => nearSpot(w, 'hearth', 4.5, 0.5, 1, rng),
  spawn(w, x, z, rng, home) {
    const hearth = spotOf(w, 'hearth')!;
    const logs = spotOf(w, 'logs')!;
    furniture(w, x, z, (p) => stool(p, 0, 0, rng.pick(WOODS)));
    const k = new Walker(w, elf(rng), x, z + 0.6, { speed: 1.3, stride: 0.3, sfx: 'wood', home });
    const crew = new Crew(w, x, z, 1);
    crew.walker(k);
    const log = new THREE.Group();
    into(log)(0.9, 0.3, 0.3, 0x5a3624, 0, 0, 0);
    log.position.set(0, 0.45, 0.4);
    log.visible = false;
    k.fig.torso.add(log);
    let state = 0; // 0 warming, 1 to logs, 2 picking, 3 to fire, 4 feeding, 5 back
    let clock = rng.range(3, 10);
    const self: Activity = {
      update(dt, t) {
        if (self.ending && (state === 0)) return void (self.done = true);
        if (crew.attend(dt, t)) return;
        clock -= dt;
        switch (state) {
          case 0:
            // Sitting on the stool, hands held out to the fire.
            k.face(hearth.x, hearth.z - 2);
            k.place(0.2);
            bend(k.fig, 0.1, 0.8);
            arms(k.fig, -1.4 + Math.sin(t * 1.3) * 0.1);
            if (clock < 0) (state = 1), bend(k.fig, 0), k.goTo(logs.x, logs.z);
            break;
          case 1:
          case 3:
          case 5:
            arms(k.fig, log.visible ? -1.2 : 0);
            if (walkTo(k, dt, 0.9)) (state = state === 5 ? 0 : state + 1), (clock = state === 0 ? rng.range(14, 26) : 1.6);
            break;
          case 2:
          case 4:
            // Crouch to pick up or to lay the log on the fire.
            bend(k.fig, 0.5, 0.6 * Math.sin(Math.max(0, clock / 1.6) * Math.PI));
            arms(k.fig, -1.0);
            if (clock < 0.8 && state === 2) log.visible = true;
            if (clock < 0.8 && state === 4 && log.visible) {
              log.visible = false;
              hearth.n = 1;
              w.sound('puff', hearth.x, hearth.z);
            }
            if (clock < 0) {
              bend(k.fig, 0);
              state++;
              k.goTo(state === 3 ? hearth.x + rng.range(-0.8, 0.8) : x, state === 3 ? hearth.z : z + 0.6);
            }
            break;
        }
      },
    };
    return self;
  },
};

// ---- Cocoa break: a few elves on stools round a little table, sipping -----------------

export const cocoa: ActivityDef = {
  id: 'cocoa',
  radius: 1.8,
  weight: 1.2,
  at: (w, rng) => nearSpot(w, 'hearth', 6, 2, 1.8, rng) ?? w.spot(1.8, rng),
  spawn(w, x, z, rng) {
    const n = rng.int(2, 3);
    const seats = [0, 1, 2].map((i) => (i / 3) * Math.PI * 2 + Math.PI / 2 + 0.4).slice(0, n);
    const pot = rng.pick([0xc8343a, 0x2f6a44, 0xf4f0e6, 0x2c3f78]);
    furniture(w, x, z, (p) => {
      p(1.0, 0.6, 1.0, rng.pick(WOODS), 0, 0, 0);
      p(1.3, 0.1, 1.3, rng.pick(WOODS), 0, 0.6, 0);
      p(0.4, 0.4, 0.4, pot, 0, 0.7, 0); // the cocoa pot
      p(0.14, 0.14, 0.24, pot, 0.26, 0.9, 0);
      p(0.5, 0.06, 0.5, 0xf4f0e6, -0.3, 0.7, 0.3); // a plate of biscuits
      for (let i = 0; i < 4; i++) p(0.14, 0.06, 0.14, 0xc8904a, -0.4 + (i % 2) * 0.2, 0.76, 0.2 + Math.floor(i / 2) * 0.2);
      for (const a of seats) stool(p, Math.cos(a) * 1.25, Math.sin(a) * 1.25, rng.pick(WOODS), 0.4);
    });
    const crew = new Crew(w, x, z, 1.8);
    const elves = seats.map((a) => {
      const f = crew.add(elf(rng, false), x + Math.cos(a) * 1.25, z + Math.sin(a) * 1.25, Math.atan2(-Math.cos(a), -Math.sin(a)), 0.12);
      bend(f, 0.05, 0.85);
      const mug = new THREE.Group();
      const q = into(mug);
      q(0.3, 0.34, 0.3, rng.pick([0xf4f0e6, 0xc8343a, 0x2f6a44, 0xe8c040]), 0, 0, 0);
      q(0.24, 0.04, 0.24, 0x5a3424, 0, 0.32, 0);
      hold(f.armR, mug, -0.85, 0.15);
      return { f, ph: rng.range(0, 10), rate: rng.range(0.25, 0.45) };
    });
    // Steam from the pot: three puffs rising and shrinking, over and over.
    const steam = [0, 1, 2].map(() => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 0.2), lam(0xe8e4e0));
      w.scene.add(m);
      return m;
    });
    const self: Activity = {
      update(dt, t) {
        if (self.ending && (true)) return void (self.done = true);
        steam.forEach((m, i) => {
          const u = (t * 0.4 + i / 3) % 1;
          w.cam.place(m, x + Math.sin(u * 6 + i) * 0.15, z, 1.2 + u * 1.6);
          m.scale.setScalar(1.2 - u);
        });
        if (crew.attend(dt, t)) return;
        for (const e of elves) {
          // Sip: lift the mug to the face, hold, lower; chat-nods in between.
          const s = Math.max(0, Math.sin(t * e.rate * Math.PI * 2 + e.ph));
          bend(e.f, 0, 0.85); // (re)sit: walking in resets the pose
          e.f.armR.rotation.x = -0.9 - s * s * 1.6;
          e.f.armL.rotation.x = -0.3;
          e.f.torso.rotation.x = 0.05 + Math.max(0, Math.sin(t * 0.9 + e.ph)) * 0.08 - s * 0.1;
        }
      },
    };
    return self;
  },
};

// ---- Ladder: up to the top shelf for a toy, down, into the basket ---------------------

const STEPS = [1.2, 4, 1.6, 3.5, 1.4, 1.0, 1.4]; // seconds for each part of the fetch

export const ladder: ActivityDef = {
  id: 'ladder',
  radius: 1.4,
  weight: 2,
  needs: ['shelf'],
  at(w, rng) {
    const s = spotOf(w, 'shelf')!;
    return { x: s.x + rng.pick([-2.5, -1, 1, 2.5]), z: s.z + 0.9 };
  },
  spawn(w, x, z, rng) {
    const s = spotOf(w, 'shelf')!;
    const top = s.n;
    const lz = s.z - 0.7; // the ladder stands against the shelf front
    furniture(w, x, z, (p) => {
      p(0.12, top + 0.6, 0.12, 0x8a5a34, -0.4, 0, lz - z), p(0.12, top + 0.6, 0.12, 0x8a5a34, 0.4, 0, lz - z);
      for (let y = 0.4; y < top + 0.4; y += 0.5) p(0.8, 0.08, 0.1, 0x9a6a3e, 0, y, lz - z);
      p(0.9, 0.5, 0.7, 0x9a7a4a, 1.6, 0, 0.3); // the basket
    });
    const basket = new THREE.Group();
    for (let i = 0; i < 4; i++) {
      const g = toyGroup(rng.pick(TOY_KINDS), rng.pick(TOY_COLS), rng.pick(TOY_COLS), 0.6);
      g.position.set((i % 2) * 0.3 - 0.15, 0.4, Math.floor(i / 2) * 0.25 - 0.12);
      basket.add(g);
    }
    w.cam.place(basket, x + 1.6, z + 0.3);
    w.scene.add(basket);
    reveal(basket, 0);
    const crew = new Crew(w, x, z, 1.4);
    const f = crew.add(elf(rng), x, z, Math.PI);
    const held = toyGroup(rng.pick(TOY_KINDS), rng.pick(TOY_COLS), rng.pick(TOY_COLS), 1.3);
    hold(f.armR, held, -0.8, 0.2);
    held.visible = false;
    let state = 0; // 0 step in, 1 climb, 2 reach, 3 down, 4 to basket, 5 drop, 6 back
    let u = 0;
    let wait = rng.range(1, 4);
    let filled = 0;
    const climbTo = top - 1.2;
    const pos = (px: number, pz: number, py = 0) => w.cam.place(f.group, px, pz, py);
    const self: Activity = {
      update(dt, t) {
        if (self.ending && (wait > 0)) return void (self.done = true);
        if (crew.attend(dt, t)) return;
        if (wait > 0) return void (wait -= dt);
        u = Math.min(1, u + dt / STEPS[state]);
        const ph = u * 12;
        if (state === 0 || state === 6) {
          const k = state === 0 ? u : 1 - u;
          pos(x, z + (lz + 0.45 - z) * k);
          stride(f, Math.sin(ph) * 0.5);
        } else if (state === 1 || state === 3) {
          // Climbing: rungs every 0.5, hands and feet alternating.
          const k = state === 1 ? u : 1 - u;
          pos(x, lz + 0.45, k * climbTo);
          f.group.rotation.y = Math.PI;
          stride(f, Math.sin(ph * 1.5) * 0.4);
          arms(f, -2.2 + Math.sin(ph * 1.5) * 0.4, -2.2 - Math.sin(ph * 1.5) * 0.4);
        } else if (state === 2) {
          arms(f, -2.0, -2.8 + Math.sin(u * Math.PI) * 0.4);
          if (u > 0.6) held.visible = true;
        } else if (state === 4) {
          // Step over to the basket.
          pos(x + 1.0 * u, z + 0.2);
          f.group.rotation.y = Math.PI / 2;
          stride(f, Math.sin(ph) * 0.5);
          arms(f, -0.2, -1.2);
        } else if (state === 5) {
          bend(f, 0.4 * Math.sin(u * Math.PI));
          if (u > 0.5 && held.visible) {
            held.visible = false;
            filled = Math.min(4, filled + 1); // a full basket stays full
            reveal(basket, filled);
            w.sound('wood', x, z);
            if (filled === 4) w.cue('finish', x, z);
          }
        } else {
          pos(x + 1.0 * (1 - u), z + 0.2 * (1 - u));
          f.group.rotation.y = -Math.PI / 2;
          stride(f, Math.sin(ph) * 0.5);
        }
        if (u >= 1) {
          u = 0;
          if (state === 6) (state = 0), (wait = rng.range(3, 8)), stride(f, 0), arms(f, 0);
          else state++;
          if (state === 6) f.group.rotation.y = -Math.PI / 2;
        }
      },
    };
    return self;
  },
};

// ---- Conveyor: toys ride a belt from one elf to another, into a sack ----------------

export const conveyor: ActivityDef = {
  id: 'conveyor',
  radius: 2,
  weight: 1.2,
  at(w, rng) {
    if (w.places.belt) return null; // this bay already has the long belt
    // A long thing needs room along x: check a row of points, then claim them.
    for (let i = 0; i < 30; i++) {
      const p = w.spot(2, rng);
      if (p && [-5, -2.5, 2.5, 5].every((dx) => w.isFree(p.x + dx, p.z, 1.6))) return p;
    }
    return null;
  },
  spawn(w, x, z, rng) {
    const L = 8;
    const ends = [-4.5, 4.5].map((dx) => w.block(x + dx, z, 2, 1.4)); // the ends reach past the home circle
    const frameCol = rng.pick([0x5a3a24, 0x3a4a5a, 0xa8302c, 0x2f6a44]);
    furniture(w, x, z, (p) => {
      for (const dx of [-L / 2, -L / 6, L / 6, L / 2]) p(0.16, 0.6, 0.9, frameCol, dx, 0, 0);
      p(L + 0.6, 0.14, 1.1, frameCol, 0, 0.6, 0);
      p(L, 0.04, 0.9, 0x3a3434, 0, 0.74, 0);
      p(0.4, 0.4, 1.1, frameCol, -L / 2 - 0.2, 0.55, 0), p(0.4, 0.4, 1.1, frameCol, L / 2 + 0.2, 0.55, 0); // end rollers
      p(1.0, 0.7, 0.8, rng.pick(WOODS), -L / 2 - 1.2, 0, -0.9); // crate of new toys
    });
    // Slats across the belt: a pool that slides along and wraps round.
    const slats: THREE.Mesh[] = [];
    for (let i = 0; i < 10; i++) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.03, 0.9), lam(0x5a5050));
      w.scene.add(m);
      slats.push(m);
    }
    const toys = [0, 1, 2, 3].map(() => {
      const g = toyGroup(rng.pick(TOY_KINDS), rng.pick(TOY_COLS), rng.pick(TOY_COLS), 0.9);
      g.visible = false;
      w.scene.add(g);
      return { g, u: -1, hop: new Hop(g, 0.9, 0.7) };
    });
    const crateTop = new THREE.Vector3(x - L / 2 - 1.2, 0.75, z - 0.9);
    const beltStart = new THREE.Vector3(x - L / 2 + 0.6, 0.76, z);
    const sack = new THREE.Mesh(new THREE.BoxGeometry(1.0, 1.0, 0.9).translate(0, 0.5, 0), lam(rng.pick([0xb83a32, 0xb89a6a])));
    sack.castShadow = true;
    w.cam.place(sack, x + L / 2 + 1.3, z + 0.8);
    w.scene.add(sack);
    // The crate of new toys and the sack are counted stocks: the loader takes toys from the crate
    // (a hauler brings more through the door), the sack fills and is swapped and carried out.
    const heap = new THREE.Group();
    const heapToys = [0, 1, 2, 3, 4, 5].map((i) => {
      const g = toyGroup(rng.pick(TOY_KINDS), rng.pick(TOY_COLS), rng.pick(TOY_COLS), 0.8);
      g.position.set(x - L / 2 - 1.2 - 0.3 + (i % 3) * 0.3, 0.75 + Math.floor(i / 3) * 0.3, z - 0.9 + (i % 2) * 0.3 - 0.15);
      heap.add(g);
      return g;
    });
    w.scene.add(heap);
    const SACK = 8;
    const crate = w.addStock(new Stock({
      name: 'toyFeed', x: crateTop.x, z: crateTop.z, y: 0.75, n: 4, cap: 6, low: 1,
      stand: { x: crateTop.x, z: z - 2.4 },
      slot: (i, out) => out.set(crateTop.x, 0.75 + Math.floor(i / 3) * 0.3, crateTop.z),
      show: (n) => reveal(heap, n),
    }));
    const sackStock = w.addStock(new Stock({
      name: 'toySack', x: x + L / 2 + 1.3, z: z + 0.8, y: 1.0, n: 2, cap: SACK,
      stand: { x: x + L / 2 + 1.3, z: z + 2.4 },
      show: (n) => sack.scale.set(0.8 + (n / SACK) * 0.2, 0.25 + (n / SACK) * 1.05, 0.8 + (n / SACK) * 0.2),
    }));
    const crew = new Crew(w, x, z, 2);
    const loader = crew.add(elf(rng), x - L / 2 + 0.6, z - 1.0, 0);
    const taker = crew.add(elf(rng), x + L / 2 - 0.4, z - 1.0, 0);
    let off = 0;
    let next = 1;
    let lift = 0;
    let grab = 0;
    const self: Activity = {
      update(dt, t) {
        if (self.ending && toys.every((q) => q.u < 0 && !q.hop.busy)) return void (self.done = true);
        if (crew.attend(dt, t)) return;
        // The belt runs only while something is riding it and can move on.
        const moving = toys.some((q) => q.hop.busy || (q.u >= 0 && (q.u < 1 || !sackStock.full)));
        if (moving) off = (off + dt * 0.6) % 0.8;
        slats.forEach((m, i) => w.cam.place(m, x - L / 2 + ((i * 0.8 + off) % L), z, 0.76));
        next -= dt;
        lift = Math.max(0, lift - dt * 2);
        grab = Math.max(0, grab - dt * 2);
        loader.armR.rotation.x = loader.armL.rotation.x = -0.6 - lift * 0.8;
        taker.armR.rotation.x = taker.armL.rotation.x = -0.6 - grab * 0.8;
        if (next <= 0 && !self.ending) {
          // The loader lifts a toy out of the crate onto the belt, if there is one and the start is clear.
          const free = toys.find((q) => q.u < 0 && !q.hop.busy);
          const clear = toys.every((q) => q.u < 0 || q.u > 0.14);
          if (free && clear && crate.avail > 0 && crate.take(1)) free.hop.start(crateTop, beltStart, 0.9), (lift = 1);
          next = rng.range(2.5, 4.5);
        }
        for (const q of toys) {
          if (q.hop.update(dt)) (q.u = 0), w.sound('wood', x - L / 2, z);
          if (q.u < 0) continue;
          // Toys never pass each other: they bunch up behind the one in front.
          let lim = 1;
          for (const o of toys) if (o !== q && o.u > q.u) lim = Math.min(lim, o.u - 0.12);
          q.u = Math.min(lim, q.u + (dt * 0.6) / L);
          w.cam.place(q.g, x - L / 2 + 0.6 + q.u * (L - 1.2), z, 0.76);
          if (q.u >= 1 && sackStock.put(1)) {
            // Lifted off the end and dropped in the sack, which fills up (a full sack holds the line).
            q.u = -1;
            q.g.visible = false;
            grab = 1;
            if (sackStock.full) w.cue('finish', x, z);
            w.sound('puff', x + L / 2, z);
          }
        }
      },
    };
    crate.owner = sackStock.owner = self;
    extras.set(self, ends);
    return self;
  },
};

// ---- Santa on his rounds: walks from station to station; elves look up ----------------

/** When Santa is next due, per hall. */
const visits = new WeakMap<object, number>();

export const santa: ActivityDef = {
  id: 'santa',
  radius: 0.8,
  weight: 0.7,
  // He also drops in on his own every few minutes (an urgent job: the director brings
  // him down the chimney as soon as it is time and he is not already here).
  urgent: true,
  // There is only one Santa: none if he is already anywhere nearby.
  at(w, rng) {
    const shop = bayOf(w).shop;
    if (shop.present('santa')) return null;
    let next = visits.get(shop);
    if (next === undefined) visits.set(shop, (next = w.t + rng.range(40, 120)));
    return w.t < next ? null : w.spot(1, rng);
  },
  spawn(w, x, z, rng) {
    const shop = bayOf(w).shop;
    visits.set(shop, w.t + rng.range(150, 260));
    const me = shop.enlist({ x, z, t: w.shared.t, who: 'santa' });
    const s = new Walker(w, canLeave(makeSanta(rng, { detail: true }), 'wood'), x, z, { speed: 1.05, stride: 0.6, sfx: 'wood' });
    let stay = rng.range(1, 3);
    let at: { x: number; z: number } | null = null;
    let first = true;
    const go = () => {
      const list = bayOf(w).stations;
      if (!list.length) return void s.goTo(x + rng.range(-4, 4), z + rng.range(-3, 3));
      // Stand just in front of the station, outside its circle (inside it a
      // Walker would be pushed out forever).
      const st = rng.pick(list);
      at = st;
      s.goTo(st.x + rng.range(-0.8, 0.8), st.z + st.r + 0.9);
    };
    const self: Activity = {
      update(dt, t) {
        me.act = self;
        if (self.ending && (stay > 0)) return void (self.done = true);
        me.x = s.x;
        me.z = s.z;
        me.t = w.shared.t;
        if (stay > 0) {
          stay -= dt;
          if (at) {
            // Looking the work over: a slow nod, then a thumbs-up.
            s.face(at.x, at.z);
            s.fig.torso.rotation.x = Math.max(0, Math.sin(t * 1.6)) * 0.18;
            arms(s.fig, 0, stay < 2 ? -2.4 : -0.2);
          }
          if (stay <= 0) {
            arms(s.fig, 0);
            s.fig.torso.rotation.x = 0;
            go();
          }
          return;
        }
        if (walkTo(s, dt, 0.8)) {
          stay = rng.range(6, 10);
          w.cue(first ? 'arrive' : 'gather', s.x, s.z);
          if (rng.chance(0.5)) w.sound('chime', s.x, s.z);
          first = false;
        }
      },
    };
    return self;
  },
};

// ---- Belt tenders: elves along the bay's long conveyor, checking toys as they pass ----

export const beltTend: ActivityDef = {
  id: 'belt',
  radius: 1,
  weight: 2.5,
  max: 2,
  needs: ['belt'],
  at(w, rng) {
    const b = spotOf(w, 'belt')!;
    const xs = (b.data as BeltInfo).spots;
    const k = rng.int(0, xs.length - 1);
    for (let i = 0; i < xs.length; i++) if (w.isFree(xs[(k + i) % xs.length], b.z, 1)) return { x: xs[(k + i) % xs.length], z: b.z };
    return null;
  },
  spawn(w, x, z, rng) {
    const crew = new Crew(w, x, z, 1.6);
    const elves = (rng.chance(0.5) ? [-0.8, 0.8] : [0]).map((dx) => crew.add(elf(rng), x + dx, z - 1.0, 0));
    const stamp = hold(elves[0].armR, tool('hammer'));
    stamp.visible = rng.chance(0.5); // some stamp a mark on each toy, some just check
    const ph = elves.map(() => rng.range(0, 6));
    const info = spotOf(w, 'belt')!.data as BeltInfo;
    const passed = elves.map(() => Infinity);
    const self: Activity = {
      update(dt, t) {
        if (self.ending) return void (self.done = true);
        if (crew.attend(dt, t)) return;
        elves.forEach((f, i) => {
          // Eyes follow the nearest real toy on the belt; when one passes right
          // in front, a check (or a stamp). With the belt stopped they wait.
          const ex = x + (elves.length > 1 ? (i ? 0.8 : -0.8) : 0);
          let near = Infinity;
          for (const tx of info.xs) if (Math.abs(tx - ex) < Math.abs(near - ex)) near = tx;
          const dx = near - ex;
          const look = Math.abs(dx) < 4 ? Math.max(-0.9, Math.min(0.9, dx * 0.35)) : Math.sin(t * 0.4 + ph[i]) * 0.2;
          f.group.rotation.y += (look - f.group.rotation.y) * Math.min(1, dt * 4);
          bend(f, info.running ? 0.3 : 0.15);
          const hit = Math.abs(dx) < 0.35 && info.running;
          f.armR.rotation.x = -1.1 - (hit ? (stamp.visible && i === 0 ? 0.9 : 0.3) : 0);
          f.armL.rotation.x = info.running ? -0.9 : -0.3;
          if (hit && passed[i] !== near) {
            passed[i] = near;
            if (stamp.visible && i === 0) w.sound('tap', x, z);
          }
          if (Math.abs(dx) > 1) passed[i] = Infinity;
        });
      },
    };
    return self;
  },
};

// ---- The workshop dog: trots from bench to bench, sits, wags, naps by the fire --------

export const dog: ActivityDef = {
  id: 'dog',
  radius: 0.6,
  weight: 0.9,
  life: [60, 140],
  spawn(w, x, z, rng) {
    const fur = rng.pick([0x8a5a3a, 0xd8c8b0, 0xb0763f, 0x2e2a2e, 0xe8e0d0]);
    const fig = makeDog(rng, fur);
    // Floppy ears, a nose, eyes, a red collar with a bell; and a tail that can wag.
    const ear = rng.pick([fur, 0x5a3a24, 0x2e2a2e]);
    for (const sx of [-0.2, 0.2]) box(0.1, 0.22, 0.14, ear, sx, 0.62, 0.5, fig.torso);
    box(0.12, 0.1, 0.08, 0x1e1a1c, 0, 0.62, 0.75, fig.torso);
    box(0.36, 0.08, 0.38, 0xc8343a, 0, 0.5, 0.48, fig.torso);
    box(0.08, 0.08, 0.08, 0xf2c23a, 0, 0.44, 0.68, fig.torso);
    const tail = new THREE.Group();
    tail.position.set(0, 0.6, -0.45);
    box(0.08, 0.08, 0.36, fur, 0, 0, -0.18, tail);
    tail.rotation.x = -0.5;
    fig.torso.add(tail);
    fig.torso.children[2].visible = false; // the stiff stub tail
    const k = new Walker(w, fig, x, z, { speed: 1.8, stride: 0.4, sfx: 'paw', prints: 0 });
    let sit = rng.range(1, 3);
    const next = () => {
      // Off to see someone: a station's front, or a warm spot by the fire.
      const b = bayOf(w);
      const h = spotOf(w, 'hearth');
      const list = b.stations.map((s) => ({ x: s.x + rng.range(-1, 1), z: s.z + s.r + 0.7 }));
      if (h && rng.chance(0.3)) list.push({ x: h.x + rng.range(-2, 2), z: h.z + 1.5 });
      const p = list.length ? rng.pick(list) : w.spot(1, rng);
      if (p) k.goTo(p.x, p.z);
    };
    next();
    const self: Activity = {
      update(dt, t) {
        if (self.ending && sit > 0) {
          fig.torso.rotation.x = 0;
          return void (self.done = true);
        }
        if (sit > 0) {
          // Sitting: back end down, head up, tail sweeping the floor.
          sit -= dt;
          fig.torso.rotation.x = -0.35;
          tail.rotation.y = Math.sin(t * 9) * 0.6;
          if (sit <= 0) (fig.torso.rotation.x = 0), next();
          return;
        }
        tail.rotation.y = Math.sin(t * 6) * 0.3;
        if (walkTo(k, dt, 1.0)) sit = rng.range(4, 10);
      },
    };
    return self;
  },
};

export const LIFE: ActivityDef[] = [sweeper, fireTend, cocoa, ladder, conveyor, santa, beltTend, dog];
