// Mrs. Claus (and Santa with her). There is only one of each in the whole hall
// (Shop.present); she walks in like everyone else, and every one of her
// activities has a whole arc: it begins, does its thing, and finishes calmly.
//   cookies: loads a tray at the kitchen, takes it round the benches (each
//            crew pauses and one elf takes a cookie), brings the tray back;
//   knit:    knits by the fire in the rocking chair (it rocks; the scarf grows);
//   bake:    bakes in her kitchen corner: oven, cooling rack, cocoa pot;
//   list:    checks the Big List with Santa;
//   stroll:  walks round the hall with Santa, arm in arm.
// (She also helps with the wrapping: see mrsWrap in pack.ts.)
import * as THREE from 'three';
import { Walker, bend, arms, makeSanta, canLeave } from '../../engine/actors';
import type { Activity, ActivityDef, World } from '../../engine/world';
import {
  bayOf, spotOf, Crew, Hop, hold, tool, reveal, walkTo, stepTo, solid, mrsClaus, Visitor, Rocker, Kitchen,
} from './shop';

const COOKIE = 0xc8904a;

/** A tray: wood with two mugs of cocoa and six cookies (children 1..6 of `cookies`). */
function tray(): { g: THREE.Group; cookies: THREE.Group } {
  const g = solid((p) => {
    p(0.9, 0.06, 0.6, 0xa87a48, 0, 0, 0);
    p(0.94, 0.08, 0.06, 0x7a5a34, 0, 0.06, -0.3), p(0.94, 0.08, 0.06, 0x7a5a34, 0, 0.06, 0.3);
    for (const x of [-0.28, 0.28]) p(0.18, 0.2, 0.18, 0xf4f0e6, x, 0.06, -0.12), p(0.14, 0.03, 0.14, 0x5a3424, x, 0.24, -0.12);
  });
  const cookies = new THREE.Group();
  for (let i = 0; i < 6; i++) {
    const c = solid((p) => {
      p(0.16, 0.05, 0.16, COOKIE, 0, 0, 0);
      p(0.05, 0.02, 0.05, 0x5a3424, 0.03, 0.05, 0.02);
    });
    c.position.set(-0.24 + (i % 3) * 0.24, 0.06, 0.04 + Math.floor(i / 3) * 0.16);
    cookies.add(c);
  }
  g.add(cookies);
  return { g, cookies };
}

/** Report a walker's position to the hall so elves look up as it passes. */
const report = (v: Visitor, k: { x: number; z: number }, w: World, self: Activity) => {
  v.x = k.x;
  v.z = k.z;
  v.t = w.shared.t;
  v.act = self;
};

const notHere = (w: World, ...who: Visitor['who'][]) => who.some((h) => bayOf(w).shop.present(h));

// ---- Cookies and cocoa round the benches --------------------------------------------

export const cookies: ActivityDef = {
  id: 'mrsCookies',
  radius: 0.8,
  weight: 1.6,
  life: [60, 120],
  at(w, rng) {
    if (notHere(w, 'mrs') || !bayOf(w).stations.length) return null;
    const k = spotOf(w, 'kitchen');
    return k ? { x: k.x + rng.range(-1, 1), z: k.z + 0.6 } : w.spot(1, rng);
  },
  spawn(w, x, z, rng) {
    const kit = spotOf(w, 'kitchen');
    const fig = mrsClaus(rng);
    const k = new Walker(w, fig, x, z, { speed: 1.0, stride: 0.45, sfx: 'wood' });
    const t = tray();
    t.g.position.set(0, 0.5, 0.55);
    fig.torso.add(t.g);
    // From the kitchen she loads the tray off the cooling rack; otherwise she arrives with it full.
    let left = kit ? 0 : 6;
    reveal(t.cookies, left);
    const v = bayOf(w).shop.enlist({ x, z, t: w.shared.t, who: 'mrs', tray: { take: () => (left > 0 ? (reveal(t.cookies, --left), true) : false) } });
    let state: 'load' | 'go' | 'stay' | 'back' | 'set' = kit ? 'load' : 'go';
    let clock = 0;
    let visits = 0;
    const seen = new Set<{ x: number; z: number }>();
    const go = () => {
      const list = bayOf(w).stations.filter((s) => !seen.has(s));
      if (!list.length || visits >= 3 || left === 0) {
        state = kit ? 'back' : 'set';
        if (kit) k.goTo(kit.x, kit.z + 0.6);
        return;
      }
      // The nearest bench she hasn't been to yet.
      const st = list.reduce((a, b) => (Math.hypot(b.x - k.x, b.z - k.z) < Math.hypot(a.x - k.x, a.z - k.z) ? b : a));
      seen.add(st);
      k.goTo(st.x + rng.range(-0.6, 0.6), st.z + st.r + 0.9);
      state = 'go';
    };
    const self: Activity = {
      update(dt) {
        if (self.done) return;
        report(v, k, w, self);
        if (self.ending && (state === 'go' || state === 'stay')) {
          state = kit ? 'back' : 'set';
          if (kit) k.goTo(kit.x, kit.z + 0.6);
        }
        clock += dt;
        switch (state) {
          case 'load': {
            // Cookies from the cooling rack onto the tray, one at a time.
            k.face(kit!.x, kit!.z - 2);
            bend(fig, 0.3);
            arms(fig, -1.2, -1.2 + Math.sin(clock * 5) * 0.3);
            if (clock < 0.6) return;
            clock = 0;
            const rack = kit!;
            if (left < 6 && rack.n > 0) {
              reveal((rack.data as Kitchen).rack, --rack.n);
              reveal(t.cookies, ++left);
              w.sound('tap', k.x, k.z);
            } else (bend(fig, 0), left > 0 ? go() : (state = 'set'));
            return;
          }
          case 'go':
            arms(fig, -1.2);
            if (walkTo(k, dt, 0.9)) (state = 'stay'), (clock = 0), visits++, w.cue('gather', k.x, k.z);
            return;
          case 'stay':
            // Holding the tray out; the crew here pauses and helps itself (Crew.attend).
            arms(fig, -1.4 + Math.sin(clock * 1.5) * 0.08);
            fig.torso.rotation.x = Math.max(0, Math.sin(clock * 1.2)) * 0.1;
            if (clock > 7) (fig.torso.rotation.x = 0), go();
            return;
          case 'back':
            arms(fig, -1.2);
            if (walkTo(k, dt, 0.9)) (state = 'set'), (clock = 0);
            return;
          case 'set':
            // The tray goes down on the counter (or she keeps it, out on the floor), and that's that.
            k.face(k.x, k.z - 2);
            bend(fig, 0.4 * Math.sin(Math.min(1, clock / 1.2) * Math.PI));
            if (clock > 0.6 && kit) t.g.visible = false;
            if (clock > 1.2) (bend(fig, 0), arms(fig, kit ? 0 : -1.2), (self.done = true));
            return;
        }
      },
    };
    return self;
  },
};

// ---- Knitting by the fire in the rocking chair ----------------------------------------

export const knit: ActivityDef = {
  id: 'mrsKnit',
  radius: 0.8,
  weight: 1.5,
  needs: ['rocker'],
  life: [70, 150],
  at(w) {
    if (notHere(w, 'mrs')) return null;
    const r = spotOf(w, 'rocker')!.data as Rocker;
    return { x: r.x, z: r.z };
  },
  spawn(w, x, z, rng) {
    const r = spotOf(w, 'rocker')!.data as Rocker;
    const fig = mrsClaus(rng);
    w.scene.add(fig.group);
    const crew = new Crew(w, x, z, 0);
    const v = bayOf(w).shop.enlist({ x, z, t: w.shared.t, who: 'mrs' });
    crew.own.push(v);
    // Needles in both hands, the scarf hanging from them, growing row by row.
    const yarn = [0xc8343a, 0x2f6a44, 0xe8dcc0, 0x5a8ac8, 0xd8a0b8][rng.int(0, 4)];
    for (const arm of [fig.armL, fig.armR]) hold(arm, tool('needle'), -0.75, 0.12).rotation.x = -0.6;
    const scarf = new THREE.Group();
    const strip = solid((p) => {
      p(0.5, 1, 0.06, yarn, 0, -1, 0);
      for (let y = -0.9; y < 0; y += 0.3) p(0.52, 0.08, 0.07, 0xf4f0e8, 0, y, 0); // stripes
    });
    scarf.add(strip);
    scarf.position.set(0, 0.55, 0.62);
    fig.torso.add(scarf);
    let len = rng.range(0.15, 0.3);
    let clicks = 0;
    const up = new Hop(fig.group, 0.7, 0.3);
    const self: Activity = {
      update(dt, t) {
        if (self.done) return; // (the director picks it up on its next tick)
        v.x = x;
        v.z = z;
        v.t = w.shared.t;
        v.act = self;
        if (up.busy) {
          // Getting up: she steps down beside the chair (it settles by itself) and goes.
          r.rock = 0;
          bend(fig, 0, Math.max(0, 1 - up.u * 1.5));
          if (up.update(dt)) {
            fig.group.rotation.set(0, r.face, 0);
            bend(fig, 0);
            arms(fig, 0);
            self.done = true;
          }
          return;
        }
        if (self.ending && Math.sin(t * 6) > 0.9) {
          fig.group.rotation.set(0, r.face, 0);
          return void up.start(fig.group.position, new THREE.Vector3(r.x + 0.9, 0, r.z + 0.7), 0.7);
        }
        // Sitting in the rocking chair: she and the chair rock together.
        r.rock = 1;
        w.cam.place(fig.group, r.x, r.z, 0.32);
        fig.group.rotation.set(r.chair.rotation.x, r.face, 0);
        bend(fig, 0.05, 1);
        const c = Math.sin(t * 6);
        arms(fig, -1.25 + c * 0.08, -1.25 - c * 0.08);
        fig.torso.rotation.x = 0.08 + Math.sin(t * 0.5) * 0.03;
        // Click, click: needles on a steady beat; the scarf grows a little at a time.
        if (Math.floor(t * 6 / Math.PI) !== Math.floor((t - dt) * 6 / Math.PI)) {
          w.sound('tap', x, z);
          if (++clicks % 4 === 0) len = Math.min(1.6, len + 0.02);
        }
        strip.scale.y = len;
      },
    };
    return self;
  },
};

// ---- Baking in the kitchen corner ------------------------------------------------------

export const bake: ActivityDef = {
  id: 'mrsBake',
  radius: 0.8,
  weight: 1.5,
  needs: ['kitchen'],
  life: [60, 120],
  at(w) {
    if (notHere(w, 'mrs')) return null;
    const k = spotOf(w, 'kitchen')!.data as Kitchen;
    return { x: k.stove.x, z: k.stove.z };
  },
  spawn(w, x, z, rng) {
    const spot = spotOf(w, 'kitchen')!;
    const kit = spot.data as Kitchen;
    const fig = mrsClaus(rng);
    w.scene.add(fig.group);
    w.cam.place(fig.group, x, z);
    fig.group.rotation.y = Math.PI;
    const v = bayOf(w).shop.enlist({ x, z, t: w.shared.t, who: 'mrs' });
    const pos = { x, z };
    // A baking sheet of cookies (fresh from the oven) and a wooden spoon for the cocoa.
    const sheet = solid((p) => {
      p(0.8, 0.04, 0.5, 0x8a8a94, 0, 0, 0);
      for (let i = 0; i < 6; i++) p(0.14, 0.05, 0.14, COOKIE, -0.26 + (i % 3) * 0.26, 0.04, -0.12 + Math.floor(i / 3) * 0.24);
    });
    sheet.position.set(0, 0.5, 0.5);
    sheet.visible = false;
    fig.torso.add(sheet);
    const spoon = hold(fig.armR, tool('brush', 0xa87a48));
    let step = 0; // 0 stir, 1 to oven, 2 open & take out, 3 to rack, 4 cookies onto the rack
    let clock = 0;
    let batches = 0;
    let moved = 0;
    const at = (p: { x: number; z: number }) => stepTo(w, fig, pos, p.x, p.z, dt0, 1.0);
    let dt0 = 0;
    const self: Activity = {
      update(dt, t) {
        if (self.done) return;
        dt0 = dt;
        v.x = pos.x, v.z = pos.z, v.t = w.shared.t, v.act = self;
        clock += dt;
        if (step === 0) {
          // Stirring the cocoa (the pot steams while she does).
          kit.steam = Math.min(1, kit.steam + dt * 0.5);
          fig.group.rotation.y = Math.PI;
          spoon.visible = true;
          arms(fig, -0.6, -1.1 + Math.sin(t * 4) * 0.25);
          fig.armR.rotation.z = Math.sin(t * 4 + 1) * 0.3;
          if (Math.floor(t * 4 / Math.PI) !== Math.floor((t - dt) * 4 / Math.PI)) w.sound('tap', x, z);
          if (self.ending && clock > 1) return void (fig.armR.rotation.z = 0, arms(fig, 0), (self.done = true));
          if (clock > 9) (step = 1), (clock = 0), (fig.armR.rotation.z = 0), (spoon.visible = false);
          return;
        }
        if (step === 1 || step === 3) {
          arms(fig, sheet.visible ? -1.2 : 0);
          if (at(step === 1 ? kit.oven : kit.cool)) (step++, (clock = 0), (fig.group.rotation.y = Math.PI));
          return;
        }
        if (step === 2) {
          // Open the oven (a glow spills out), lift the sheet out, close it.
          kit.open = Math.min(1, kit.open + dt * 3);
          bend(fig, 0.5 * Math.sin(Math.min(1, clock / 2) * Math.PI), 0.3 * Math.sin(Math.min(1, clock / 2) * Math.PI));
          arms(fig, -1.2);
          if (clock > 1) sheet.visible = true;
          if (clock > 2) (step = 3), (clock = 0), bend(fig, 0), w.sound('wood', pos.x, pos.z);
          return;
        }
        if (step === 5) {
          // Back to the stove and the cocoa.
          arms(fig, 0);
          if (at({ x, z })) (step = 0), (clock = 0);
          return;
        }
        // Cookies off the sheet onto the cooling rack, one by one (a full rack takes no more).
        arms(fig, -1.2, -1.2 + Math.sin(clock * 6) * 0.3);
        if (clock < 0.5) return;
        clock = 0;
        if (spot.n < kit.rack.children.length) reveal(kit.rack, ++spot.n);
        w.sound('tap', pos.x, pos.z);
        if (++moved < 6) return;
        // The empty sheet goes down on the counter.
        moved = 0;
        sheet.visible = false;
        batches++;
        w.cue('finish', pos.x, pos.z);
        if (batches >= 2 || self.ending) return void (self.done = true);
        step = 5;
      },
    };
    return self;
  },
};

// ---- Checking the Big List, together ---------------------------------------------------

export const bigList: ActivityDef = {
  id: 'bigList',
  radius: 1.6,
  weight: 1.1,
  needs: ['board'],
  life: [45, 90],
  at(w) {
    if (notHere(w, 'mrs', 'santa')) return null;
    const b = spotOf(w, 'board')!;
    return { x: b.x, z: b.z + 0.6 };
  },
  spawn(w, x, z, rng) {
    const b = spotOf(w, 'board')!;
    const crew = new Crew(w, x, z, 0);
    const santa = crew.add(canLeave(makeSanta(rng, { detail: true }), 'wood'), x - 0.8, z, Math.PI);
    const mrs = crew.add(mrsClaus(rng), x + 0.8, z + 0.1, Math.PI);
    const shop = bayOf(w).shop;
    const vs = shop.enlist({ x: x - 0.8, z, t: w.shared.t, who: 'santa' });
    const vm = shop.enlist({ x: x + 0.8, z, t: w.shared.t, who: 'mrs' });
    crew.own.push(vs, vm);
    hold(mrs.armR, tool('quill'));
    // Santa holds a little notebook.
    hold(santa.armL, solid((p) => p(0.4, 0.06, 0.5, 0x8a2a2a, 0, 0, 0)), -0.75, 0.2);
    let clock = rng.range(0, 3);
    const self: Activity = {
      update(dt, t) {
        if (self.done) return;
        vs.t = vm.t = w.shared.t;
        vs.act = vm.act = self;
        clock += dt;
        // Santa points at a name; she ticks it; they look at each other and nod.
        const beat = Math.floor(clock / 4) % 3;
        if (self.ending && beat === 2) {
          arms(santa, 0), arms(mrs, 0);
          return void (self.done = true);
        }
        santa.group.rotation.y = Math.PI + (beat === 2 ? 0.7 : 0);
        mrs.group.rotation.y = Math.PI - (beat === 2 ? 0.7 : 0);
        arms(santa, -1.1, beat === 0 ? -2.6 + Math.sin(t * 2) * 0.1 : -0.3);
        arms(mrs, -0.4, beat === 1 ? -2.4 + Math.sin(t * 8) * 0.12 : -1.0);
        santa.torso.rotation.x = beat === 2 ? Math.max(0, Math.sin(t * 3)) * 0.15 : -0.08;
        mrs.torso.rotation.x = beat === 2 ? Math.max(0, Math.sin(t * 3 + 1)) * 0.15 : -0.05;
        if (beat === 1 && Math.floor(clock * 2) !== Math.floor((clock - dt) * 2)) w.sound('tap', b.x, b.z);
        if (Math.floor(clock / 12) !== Math.floor((clock - dt) / 12)) w.sound('chime', b.x, b.z);
      },
    };
    return self;
  },
};

// ---- A stroll round the hall, arm in arm ----------------------------------------------

export const stroll: ActivityDef = {
  id: 'stroll',
  radius: 1.2,
  weight: 0.9,
  life: [60, 120],
  at(w, rng) {
    if (notHere(w, 'mrs', 'santa') || bayOf(w).stations.length < 2) return null;
    return w.spot(1.5, rng);
  },
  spawn(w, x, z, rng) {
    const shop = bayOf(w).shop;
    const santa = new Walker(w, canLeave(makeSanta(rng, { detail: true }), 'wood'), x - 0.5, z, { speed: 0.9, stride: 0.6, sfx: 'wood' });
    const mrs = new Walker(w, mrsClaus(rng), x + 0.5, z, { speed: 1.1, stride: 0.45, sfx: 'wood' });
    const vs = shop.enlist({ x, z, t: w.shared.t, who: 'santa' });
    const vm = shop.enlist({ x, z, t: w.shared.t, who: 'mrs' });
    let stay = 1;
    let visits = 0;
    let at: { x: number; z: number } | null = null;
    const go = () => {
      const list = bayOf(w).stations;
      if (!list.length || visits >= 3) return false;
      at = rng.pick(list);
      santa.goTo(at.x - 0.5, at.z + 2.4 + rng.range(0, 0.6));
      return true;
    };
    const self: Activity = {
      update(dt, t) {
        if (self.done) return;
        report(vs, santa, w, self);
        report(vm, mrs, w, self);
        // She keeps to his right, a step apart; their near arms link.
        const sx = santa.x + santa.hz * 0.85;
        const sz = santa.z - santa.hx * 0.85;
        mrs.goTo(sx, sz);
        mrs.update(dt);
        if (mrs.arrived) mrs.face(mrs.x + santa.hx, mrs.z + santa.hz);
        santa.fig.armR.rotation.x = -0.35;
        mrs.fig.armL.rotation.x = -0.35;
        if (stay > 0) {
          stay -= dt;
          if (at) {
            // Looking the work over together: a nod from him, a smile from her.
            santa.face(at.x, at.z);
            mrs.face(at.x, at.z);
            santa.fig.torso.rotation.x = Math.max(0, Math.sin(t * 1.6)) * 0.15;
            mrs.fig.armR.rotation.x = stay < 2 ? -1.6 + Math.sin(t * 6) * 0.2 : 0;
          }
          if (stay <= 0) {
            santa.fig.torso.rotation.x = 0;
            mrs.fig.armR.rotation.x = 0;
            if (self.ending || !go()) return void (self.done = true);
          }
          return;
        }
        if (self.ending) return void (self.done = true);
        if (walkTo(santa, dt, 0.9)) {
          stay = rng.range(6, 9);
          visits++;
          w.cue('gather', santa.x, santa.z);
          if (rng.chance(0.5)) w.sound('chime', santa.x, santa.z);
        }
      },
    };
    return self;
  },
};

export const MRS: ActivityDef[] = [cookies, knit, bake, bigList, stroll];
