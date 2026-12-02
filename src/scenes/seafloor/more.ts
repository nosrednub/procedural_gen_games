// More small stories for the shallow reef. Each is an ActivityDef with a full
// arc: it arrives (the director walks or swims it in, or builds its props
// piece by piece), does something readable, and settles calmly (`done`) or
// wraps up promptly when `ending`.
//
//   hermitswap   hermit crabs queue by size and swap shells in a chain
//   parrotfish   a parrotfish grazes a coral head, nibbles puff sand
//   cuttlefish   hovers, fins rippling, colour bands changing
//   lobster      walks out of its rock den, waves its antennae, goes home
//   nudibranch   tiny bright sea slugs creeping over a flat rock
//   dolphins     a pod passes overhead: only shadows and a few bubbles
//   manta        glides low in slow banked loops
//   snorkeler    a swimmer at the surface; dives to look, rises again
//   anchor       a boat's anchor and chain lower, settle, and are hauled up
//   cucumber     sea cucumbers and sea stars on a sand patch, leaving trails
//   morayfeed    a small fish teases a moray, who lunges (gently) and retreats
//   treasure     two divers with a metal detector find, inspect and bag a find
//
// Nothing is conjured: what a creature brings is a child of it (so it arrives
// and leaves with it); props are built by the director; anything that
// appears mid-story sinks, rises or is carried into view.
import * as THREE from 'three';
import { clamp, lerp, smoothstep } from '../../engine/rng';
import { Walker, makeFigure, canFly, bend } from '../../engine/actors';
import type { Activity, ActivityDef } from '../../engine/world';
import { box, critter, pivot, eyes, fish, Swim, Arrival, near, around, under, onRock, rockAt, prop, afterBuild, quietLeave } from './bits';
import { lam } from '../../engine/kit';
import { sea, Parts } from './fx';
import { keep, wet, wetOwn } from './water';

const TAU = Math.PI * 2;
/** Casts a shadow but draws nothing: for things passing high overhead. */
const GHOST = keep(new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }));
const BLOB = new THREE.IcosahedronGeometry(1, 1);
const dim = (c: number, k: number) => new THREE.Color(c).multiplyScalar(k).getHex();
/** Turn angle `a` a fraction `k` of the way to angle `b`. */
const turnTo = (a: number, b: number, k: number) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * k;
const _v = new THREE.Vector3();

/** A mesh that only casts a shadow. */
function ghost(p: Parts): THREE.Mesh {
  const m = new THREE.Mesh(p.build()!, GHOST);
  m.castShadow = true;
  m.frustumCulled = false;
  return m;
}

// ---- 1. Hermit crabs swap shells in a chain ----------------------------------------------------

const SHELL_COL = [0xe8d8c0, 0xd8a080, 0xf0c8c8, 0xc8b0a0, 0xe0c890];

/** A spiral shell sitting on its own pivot, `scale` in world units. */
function shellObj(col: number, scale: number): THREE.Group {
  const g = new THREE.Group();
  const band = dim(col, 0.75);
  const coil = pivot(g, 0, 0, 0);
  for (let i = 0; i < 5; i++) {
    const s = 0.7 * Math.pow(0.78, i);
    box(s, s * 0.8, s, i % 2 ? band : col, Math.sin(i * 1.3) * 0.08, i * 0.16, -i * 0.12, coil).rotation.y = i * 0.6;
  }
  coil.rotation.x = -0.25;
  g.scale.setScalar(scale);
  return g;
}

export const hermitswap: ActivityDef = {
  id: 'hermitswap',
  radius: 3,
  weight: 0.8,
  life: [90, 160],
  spawn(w, x, z, rng, home) {
    const dir = rng.range(0, TAU);
    const ux = Math.sin(dir);
    const uz = Math.cos(dir);
    const px = uz;
    const pz = -ux;
    const ws = [1.0, 1.3, 1.7, 2.3]; // world size of each shell; the last one is the empty prize
    const cs = [1.1, 1.25, 1.45]; // crab sizes
    const shells = ws.map((s) => shellObj(rng.pick(SHELL_COL), s));
    w.scene.add(shells[3]);
    w.cam.place(shells[3], x, z, 0);
    shells[3].rotation.y = rng.range(0, TAU);

    const crabs = cs.map((c, k) => {
      const f = critter();
      const red = rng.pick([0xc85040, 0xd88040, 0x9a5a8a]);
      const legs = pivot(f.body, 0, 0, 0.25);
      box(0.3, 0.16, 0.2, red, 0, 0.12, 0.05, legs);
      eyes(legs, 0.07, 0.3, 0.12, 0.06);
      for (const s of [-1, 1]) box(0.14, 0.12, 0.2, red, s * 0.14, 0.04, 0.2, legs);
      const belly = box(0.3, 0.26, 0.36, 0xe8b0a0, 0, 0.14, -0.22, f.body); // the soft part, when out of a shell
      f.legL = legs;
      f.legR = new THREE.Object3D();
      f.group.scale.setScalar(c);
      quietLeave(f);
      const p = around(w, rng, x, z, 2.4);
      const walker = new Walker(w, f, p.x, p.z, { speed: 0.55, stride: 0.14, prints: 0, home });
      return { f, legs, belly, walker, shell: k, size: c };
    });
    type Crab = (typeof crabs)[number];

    /** Put shell `s` on crab `c` (it rides on the body, so it arrives and leaves with the crab). */
    const wear = (c: Crab, s: number) => {
      const sh = shells[s];
      sh.removeFromParent();
      c.f.body.add(sh);
      sh.position.set(0, 0, -0.15);
      sh.rotation.set(0, 0, 0);
      sh.scale.setScalar(ws[s] / c.size);
      c.belly.visible = false;
      c.shell = s;
    };
    /** Step out of the shell: it stays on the sand where the crab stood. */
    const drop = (c: Crab) => {
      const sh = shells[c.shell];
      sh.removeFromParent();
      w.scene.add(sh);
      sh.scale.setScalar(ws[c.shell]);
      sh.rotation.set(0, Math.atan2(c.walker.hx, c.walker.hz), 0);
      w.cam.place(sh, c.walker.x - c.walker.hx * 0.2, c.walker.z - c.walker.hz * 0.2, 0);
      c.belly.visible = true;
    };
    crabs.forEach((c, k) => wear(c, k));

    const slotX = (k: number) => x + ux * (-0.5 + k * 0.9) + px * 2.2;
    const slotZ = (k: number) => z + uz * (-0.5 + k * 0.9) + pz * 2.2;
    let ph: 'gather' | 'wait' | 'approach' | 'inspect' | 'enter' | 'slide' | 'settle' | 'admire' | 'leave' = 'gather';
    let k = 2; // whose turn it is
    let timer = 0;
    let empty = 3; // which shell is empty
    let ex = x; // and where it lies
    let ez = z;
    let clock = 0;
    // Where a crab stands to meet the empty shell: first from the end of the row, then from its side.
    const meet = () => {
      const off = 0.5 * ws[empty] + 0.45;
      return empty === 3 ? { x: ex + ux * off, z: ez + uz * off } : { x: ex + px * off, z: ez + pz * off };
    };
    crabs.forEach((c, i) => c.walker.goTo(slotX(i), slotZ(i)));

    const self: Activity = {
      update(dt, t) {
        const d = dt * (self.ending ? 2.5 : 1);
        if (self.ending && (ph === 'gather' || ph === 'wait')) self.done = true;
        let moving = false;
        for (let i = 0; i < 3; i++) {
          const m = crabs[i].walker.update(d);
          if (i === k || ph === 'gather') moving = moving || m;
        }
        const c = crabs[k];
        timer -= d;
        clock += d;
        if (ph === 'gather') {
          if (!moving) {
            for (const q of crabs) q.walker.face(x, z);
            ph = 'wait';
            timer = 2.5;
            w.cue('gather', x, z);
          }
        } else if (ph === 'wait') {
          // Lined up by size, all eyes on the big shell.
          for (let i = 0; i < 3; i++) crabs[i].legs.rotation.x = Math.sin(t * 1.3 + i * 2) * 0.05;
          if (timer <= 0) {
            const m = meet();
            c.walker.goTo(m.x, m.z);
            ph = 'approach';
          }
        } else if (ph === 'approach') {
          if (!moving) {
            c.walker.face(ex, ez);
            ph = 'inspect';
            timer = rng.range(2.5, 3.5);
          }
        } else if (ph === 'inspect') {
          // A careful look: rock side to side, feel the opening.
          const k = Math.max(0, Math.min(1, timer / 0.6)); // the rocking eases off, it doesn't snap
          c.legs.rotation.x = Math.sin(t * 5) * 0.18 * k;
          c.f.body.rotation.y = Math.sin(t * 2.2) * 0.35 * k;
          if (timer <= 0) {
            c.f.body.rotation.y = 0;
            drop(c);
            c.walker.speed = 1.0;
            c.walker.goTo(ex, ez);
            ph = 'enter';
            w.sound('puff', c.walker.x, c.walker.z);
          }
        } else if (ph === 'enter') {
          if (!moving) {
            ph = 'slide';
            timer = 0.5;
          }
        } else if (ph === 'slide') {
          // The new shell tips onto the crab's back.
          const sh = shells[empty];
          sh.position.x += (c.walker.x - sh.position.x) * Math.min(1, d * 6);
          sh.position.z += (c.walker.z - sh.position.z) * Math.min(1, d * 6);
          if (timer <= 0) {
            const old = c.shell;
            wear(c, empty);
            c.walker.speed = 0.55;
            // The crab walks on a little, so the next one can reach the old shell.
            c.walker.goTo(x - px * 2.0 + ux * (-0.5 + k * 0.9), z - pz * 2.0 + uz * (-0.5 + k * 0.9));
            empty = old;
            ex = shells[old].position.x;
            ez = shells[old].position.z;
            sea(w).puffs.emit(c.walker.x, c.walker.z, 4, 0.4);
            ph = 'settle';
            timer = 1.6;
          }
        } else if (ph === 'settle') {
          c.f.body.rotation.z = Math.sin(clock * 7) * 0.05; // wriggle to fit
          if (timer <= 0) {
            c.f.body.rotation.z = 0;
            if (k > 0) {
              k--;
              const m = meet();
              crabs[k].walker.goTo(m.x, m.z);
              ph = 'approach';
            } else {
              ph = 'admire';
              timer = 3;
              w.cue('finish', x, z);
            }
          }
        } else if (ph === 'admire') {
          for (let i = 0; i < 3; i++) crabs[i].legs.rotation.x = Math.sin(t * 1.6 + i) * 0.05;
          if (timer <= 0) {
            ph = 'leave';
            timer = 40;
            crabs.forEach((q, i) => {
              q.walker.speed = 0.7;
              const a = dir + Math.PI * (0.55 + i * 0.45);
              q.walker.goTo(x + Math.sin(a) * 26, z + Math.cos(a) * 26);
            });
          }
        } else {
          // Each walks off in its new shell.
          if (timer <= 0 || crabs.every((q) => !w.cam.sees(q.walker.x, q.walker.z, 1))) self.done = true;
        }
      },
    };
    return self;
  },
};

// ---- 2. A parrotfish grazing a coral head ------------------------------------------------------

const CORAL = [0xd8507a, 0xe08a4a, 0xb85ac8, 0x5ac8b8, 0xe0c050];
const PARROT = [
  { body: 0x2ab0a0, fin: 0xe06aa0, stripe: 0xe8d040 },
  { body: 0x4a6ad8, fin: 0x40d0a0, stripe: 0xf0f0f0 },
  { body: 0xd86a9a, fin: 0x40b0d0, stripe: 0xf0e060 },
  { body: 0x50c850, fin: 0xe08040, stripe: 0xe8f0a0 },
];

export const parrotfish: ActivityDef = {
  id: 'parrotfish',
  radius: 2.5,
  weight: 0.9,
  at: (w, rng) => near(w, rng, 'reef', 2.5) ?? w.spot(2.5, rng),
  spawn(w, x, z, rng) {
    // The coral head it grazes: a knobbly cluster, built by the director.
    const head = new THREE.Group();
    const branches: { m: THREE.Mesh; h: number; k: number }[] = [];
    w.scene.add(head);
    w.cam.place(head, x, z, 0);
    const cc = rng.pick(CORAL);
    box(1.9, 0.35, 1.7, dim(cc, 0.55), 0, 0, 0, head);
    for (let i = 0; i < 9; i++) {
      const a = rng.range(0, TAU);
      const r = rng.range(0, 0.8);
      const h = rng.range(0.5, 1.3) * (1 - r * 0.5);
      const m = box(rng.range(0.35, 0.7), h, rng.range(0.35, 0.7), i % 3 ? cc : dim(cc, 1.25), Math.cos(a) * r, 0.2, Math.sin(a) * r, head);
      m.rotation.y = rng.range(0, 3);
      branches.push({ m, h, k: 1 });
    }

    const look = rng.pick(PARROT);
    const { g, tail } = fish({ len: 1.5, h: 0.55, w: 0.32, color: look.body, fin: look.fin, stripes: [-0.2, 0.12], stripe: look.stripe });
    box(0.2, 0.16, 0.12, dim(look.body, 1.35), 0, -0.3, 1.0, g); // the beak
    const flaps = [-1, 1].map((s) => {
      const p = pivot(g, s * 0.17, -0.3, 0.2);
      box(0.34, 0.04, 0.22, look.fin, s * 0.17, 0, 0, p);
      return p;
    });
    g.scale.setScalar(rng.range(1.0, 1.3));
    const sw = new Swim(w, g, x + rng.range(-2, 2), 0.8, z + rng.range(-2, 2), 0.6, 0.9);
    canFly(g, { speed: 2.5 });
    const arrive = new Arrival();
    const s = sea(w);
    let state: 'go' | 'eat' = 'go';
    let nibbles = 0;
    let ph = 0;
    const spot = () => {
      const a = rng.range(0, TAU);
      const r = rng.range(1.1, 1.5);
      sw.goTo(x + Math.cos(a) * r, rng.range(0.5, 0.9), z + Math.sin(a) * r);
    };
    spot();
    const self: Activity = {
      update(dt, t) {
        if (self.ending) self.done = true; // it just swims off
        tail.rotation.y = Math.sin(t * (state === 'eat' ? 2.5 : 5)) * 0.3;
        flaps[0].rotation.z = Math.sin(t * 6) * 0.5;
        flaps[1].rotation.z = -Math.sin(t * 6) * 0.5;
        if (arrive.check(w, sw.x, sw.z)) w.cue('arrive', sw.x, sw.z);
        if (state === 'go') {
          if (!sw.update(dt)) {
            state = 'eat';
            nibbles = rng.int(4, 8);
            ph = 0;
          }
          g.rotation.x = sw.pitch * 0.5;
          return;
        }
        // Face the coral and nibble: nose down, a bite, a small puff.
        sw.yaw = turnTo(sw.yaw, Math.atan2(x - sw.x, z - sw.z), Math.min(1, dt * 1.5));
        sw.place();
        g.position.y += Math.sin(t * 1.1) * 0.03;
        const before = ph;
        ph += dt * 4.5;
        g.rotation.x = 0.1 + 0.3 * Math.max(0, Math.sin(ph));
        if (Math.floor(ph / TAU) !== Math.floor(before / TAU)) {
          const hx = sw.x + Math.sin(sw.yaw) * 0.95;
          const hz = sw.z + Math.cos(sw.yaw) * 0.95;
          s.puffs.emit(hx, hz, 3, 0.5, 0.5);
          if (rng.chance(0.5)) w.sound('puff', hx, hz);
          // The bite takes a little off the branch nearest its mouth.
          let bm = branches[0];
          let bd = 1e9;
          for (const b of branches) {
            const d = (head.position.x + b.m.position.x - hx) ** 2 + (head.position.z + b.m.position.z - hz) ** 2;
            if (d < bd) (bd = d), (bm = b);
          }
          bm.k = Math.max(0.5, bm.k - 0.08);
          bm.m.scale.y = bm.k;
          bm.m.position.y = 0.2 + (bm.h * bm.k) / 2;
          if (--nibbles <= 0) {
            state = 'go';
            spot();
          }
        }
      },
    };
    return self;
  },
};

// ---- 3. A cuttlefish: hovers, fins rippling, bands of colour that change -------------------------

const BANDS: number[][] = [
  [0xc8b090, 0xb89c78, 0xd0b898, 0xa88c6c], // camouflage: sandy
  [0x3a2a24, 0xe8d8c0, 0x3a2a24, 0xe8d8c0], // zebra
  [0xb04a7a, 0xe08a6a, 0xb04a7a, 0xe8a070], // blush
  [0x3a6a8a, 0x8ac0c8, 0x3a6a8a, 0x8ac0c8], // reef blue
  [0x4a7a3a, 0x7a9a4a, 0x5a8a3a, 0x8aa458], // weedy green
];

// Patterns by what is underneath: it matches its surroundings, with the odd show-off pattern over reef.
const BY_GROUND: Record<string, number[]> = { sand: [0, 0, 0, 1], weed: [4, 4, 1], reef: [2, 3, 1, 2] };
const FLASH = [0xf4f0e4, 0x2a2420, 0xf4f0e4, 0x2a2420]; // a startled flash

export const cuttlefish: ActivityDef = {
  id: 'cuttlefish',
  radius: 1.5,
  weight: 0.8,
  spawn(w, x, z, rng) {
    const g = new THREE.Group();
    let mode = rng.int(0, BANDS.length - 1);
    const cur = BANDS[mode].map((c) => new THREE.Color(c));
    const tgt = BANDS[mode].map((c) => new THREE.Color(c));
    const mats = cur.map((c) => wetOwn(c.getHex()));
    // Four mantle bands, each with a material of its own so its colour can change.
    const widths = [0.62, 0.7, 0.62, 0.44];
    for (let i = 0; i < 4; i++) box(widths[i], 0.3, 0.27, mats[i], 0, -0.25, -0.05 - i * 0.26, g);
    box(0.5, 0.26, 0.34, dim(0xc8b090, 0.9), 0, -0.22, 0.3, g); // head
    eyes(g, 0.27, 0.03, 0.3, 0.09);
    const armsP: THREE.Group[] = [];
    for (let i = 0; i < 8; i++) {
      const p = pivot(g, -0.2 + (i % 4) * 0.13, -0.16 - (i > 3 ? 0.07 : 0), 0.46);
      box(0.05, 0.05, 0.4, 0xb89c88, 0, 0, 0, p);
      armsP.push(p);
    }
    // Skirt fins down each side: small paddles whose ripple travels along the body.
    const fins: THREE.Group[] = [];
    for (const s of [-1, 1]) {
      for (let i = 0; i < 7; i++) {
        const p = pivot(g, s * 0.37, -0.1, 0.0 - i * 0.14);
        box(0.18, 0.03, 0.14, 0xd8cdb8, s * 0.09, 0, 0, p).castShadow = false;
        fins.push(p);
      }
    }
    g.scale.setScalar(rng.range(1.2, 1.5));
    const sw = new Swim(w, g, x, 1.3, z, 0.45, 0.6);
    canFly(g, { speed: 1.5 });
    const arrive = new Arrival();
    let hover = rng.range(2, 5);
    let recolor = rng.range(4, 9);
    let alarm = 0;
    let flashed = false;
    let look = 0;
    const s = sea(w);
    const next = () => {
      const p = around(w, rng, x, z, 8);
      sw.goTo(p.x, rng.range(0.9, 1.7), p.z);
    };
    next();
    const self: Activity = {
      update(dt, t) {
        if (self.ending) self.done = true;
        // Something big close by: a sudden flash, and it slips away from it.
        look -= dt;
        alarm -= dt;
        if (look <= 0) {
          look = 0.3;
          const big = alarm <= -6 ? s.nearest(sw.x, sw.z, 4.5, 'big diver moray') : null;
          if (big) {
            alarm = 1.6;
            flashed = true;
            FLASH.forEach((c, i) => tgt[i].set(c));
            const dx = sw.x - big.position.x;
            const dz = sw.z - big.position.z;
            const d = Math.max(0.1, Math.hypot(dx, dz));
            sw.goTo(sw.x + (dx / d) * 5, sw.y, sw.z + (dz / d) * 5);
            hover = 0;
            w.sound('puff', sw.x, sw.z);
          }
        }
        recolor -= dt;
        if (alarm <= 0 && flashed) (flashed = false), (recolor = 0); // calm again: back to matching the ground
        if (alarm > 0) recolor = Math.max(recolor, 0.1);
        else if (recolor <= 0) {
          // Settle into whatever suits the ground it is over now.
          recolor = rng.range(8, 14);
          const pool = BY_GROUND[under(w, sw.x, sw.z)];
          mode = pool[rng.int(0, pool.length - 1)];
          BANDS[mode].forEach((c, i) => tgt[i].set(c));
        }
        // Colour flows to the new pattern, with a slow ripple running down the bands.
        for (let i = 0; i < 4; i++) {
          cur[i].lerp(tgt[i], Math.min(1, dt * (alarm > 0 ? 6 : 0.7)));
          mats[i].color.copy(cur[i]).multiplyScalar(0.92 + 0.12 * Math.sin(t * 2.2 - i * 1.1));
        }
        const moving = hover <= 0;
        const f = moving ? 6 : 4;
        for (let i = 0; i < fins.length; i++) {
          const side = i < 7 ? -1 : 1;
          fins[i].rotation.z = side * Math.sin(t * f - (i % 7) * 0.8) * (moving ? 0.45 : 0.35);
        }
        for (let i = 0; i < 8; i++) armsP[i].rotation.x = 0.1 + Math.sin(t * 1.5 + i) * 0.12;
        if (arrive.check(w, sw.x, sw.z)) w.cue('arrive', sw.x, sw.z);
        if (hover > 0) {
          hover -= dt;
          g.position.y = sw.y + Math.sin(t * 1.4) * 0.08;
          if (hover <= 0) next();
          return;
        }
        if (!sw.update(dt)) hover = rng.range(5, 10);
        g.rotation.x = sw.pitch * 0.5;
      },
    };
    return self;
  },
};

// ---- 4. A lobster walks out of its rock den, waves its antennae, and goes home -------------------

export const lobster: ActivityDef = {
  id: 'lobster',
  radius: 3,
  weight: 0.7,
  at: (w, rng) => near(w, rng, 'reef', 3) ?? w.spot(3, rng),
  spawn(w, x, z, rng, home) {
    const yaw = rng.range(0, TAU);
    const dx = Math.sin(yaw);
    const dz = Math.cos(yaw);
    const door = { x: x + dx * 2.0, z: z + dz * 2.0 };
    const doorway = afterBuild(w, () => {
      const c = w.ground!.ctx;
      c.fillStyle = 'rgba(30,26,30,0.7)';
      c.beginPath();
      c.ellipse(w.ground!.tx(door.x - dx * 0.5), w.ground!.ty(door.z - dz * 0.5), 6, 4, -yaw, 0, TAU);
      c.fill();
    });

    const col = rng.pick([0xb8503a, 0x8a5a3a, 0x4a6a8a, 0xa8603a]);
    const dark = dim(col, 0.65);
    const f = critter();
    box(0.55, 0.4, 0.8, col, 0, 0.12, 0.15, f.body); // carapace
    box(0.4, 0.1, 0.5, dark, 0, 0.5, 0.15, f.body);
    for (let i = 0; i < 4; i++) box(0.46 - i * 0.04, 0.28, 0.26, i % 2 ? dark : col, 0, 0.12, -0.35 - i * 0.24, f.body); // tail segments
    box(0.5, 0.06, 0.26, dark, 0, 0.1, -1.38, f.body); // tail fan
    eyes(f.body, 0.17, 0.45, 0.5, 0.08);
    for (const [s, leg] of [[-1, f.legL], [1, f.legR]] as const) {
      leg.position.set(0.3 * s, 0.3, 0.1);
      for (let i = 0; i < 3; i++) box(0.05, 0.34, 0.07, dark, 0.06 * s, -0.3, -0.1 + i * 0.22, leg);
    }
    // Two long antennae, each on its own pivot so they can wave.
    const ant = [-1, 1].map((s) => {
      const p = pivot(f.body, s * 0.15, 0.42, 0.6);
      box(0.04, 0.04, 2.2, dark, 0, 0, 0, p);
      box(0.03, 0.03, 0.9, col, s * 0.1, 0, 0.15, p);
      return p;
    });
    f.group.scale.setScalar(rng.range(1.3, 1.6));
    quietLeave(f);
    const walker = new Walker(w, f, door.x, door.z, { speed: 0.8, stride: 0.3, prints: 0, home });
    walker.face(door.x + dx, door.z + dz);
    let state: 'wave' | 'home' | 'in' | 'out' | 'walk' = 'wave';
    let timer = rng.range(6, 10);
    let trips = rng.int(1, 2);
    const self: Activity = {
      update(dt, t) {
        doorway();
        if (self.ending && (state === 'wave' || state === 'walk')) {
          state = 'home';
          walker.goTo(x, z);
        }
        if (state === 'in') {
          if (self.ending) self.done = true; // home: out of sight, nothing left to move
          timer -= dt;
          if (timer <= 0) {
            walker.x = x;
            walker.z = z;
            walker.hx = dx;
            walker.hz = dz;
            walker.place();
            f.group.visible = true;
            walker.goTo(door.x + dx * rng.range(0, 1.2), door.z + dz * rng.range(0, 1.2));
            state = 'out';
          }
          return;
        }
        const moving = walker.update(dt);
        for (let i = 0; i < 2; i++) {
          const s = i ? 1 : -1;
          const busy = state === 'wave';
          ant[i].rotation.y = s * (busy ? 0.55 : 0.25) + Math.sin(t * (busy ? 2.2 : 1.1) + i * 1.7) * (busy ? 0.4 : 0.12);
          ant[i].rotation.x = -0.2 + Math.sin(t * (busy ? 1.6 : 0.9) + i) * (busy ? 0.2 : 0.08);
        }
        if (state === 'wave') {
          // Standing in the doorway, feeling the water.
          timer -= dt;
          if (timer <= 0) {
            if (--trips >= 0) {
              state = 'walk';
              const p = around(w, rng, door.x + dx * 0.5, door.z + dz * 0.5, 2);
              walker.goTo(p.x, p.z);
            } else {
              state = 'home';
              walker.goTo(x, z);
            }
          }
        } else if (state === 'walk' || state === 'out') {
          if (!moving) {
            state = 'wave';
            timer = rng.range(6, 10);
          }
        } else if (state === 'home') {
          // Into the rock: hidden behind its bulk, then out of sight.
          if (Math.hypot(walker.x - x, walker.z - z) < 0.9) {
            f.group.visible = false;
            state = 'in';
            timer = rng.range(8, 16);
          }
        }
      },
    };
    return self;
  },
};

// ---- 5. Nudibranchs: tiny bright sea slugs creeping over a flat rock -----------------------------

const SLUG = [
  [0xf08a2a, 0xffffff], // orange, white
  [0x3a6ae8, 0xf0d040], // blue, yellow
  [0xd84a9a, 0xf8e0f0], // pink
  [0x7a3ac8, 0xf0a8e8], // purple
  [0xf0f0e8, 0xe8a030], // white, orange gills
];

export const nudibranch: ActivityDef = {
  id: 'nudibranch',
  radius: 2,
  weight: 0.8,
  life: [70, 170],
  spawn(w, x, z, rng) {
    // The flat-topped rock (top at y = 0.65) is the chunk's own (seabed.ts); the slugs
    // arrive over the sand, climb on, graze, and climb down and crawl off at the end.
    const rock = rockAt(w, x, z);
    const ry = rock?.ry ?? 0;
    const cs = Math.cos(ry);
    const sn = Math.sin(ry);
    const bed = new THREE.Group(); // the algae patches, set on the rock
    w.scene.add(bed);
    w.cam.place(bed, x, z, 0);
    bed.rotation.y = ry;
    // Algae patches on the rock: the slugs graze them, and a grazed patch shrinks and pales.
    const FRESH = [0x5a8a4a, 0x8a9a5a, 0xa05a6a];
    const PALE = [0x9ab088, 0xb0b890, 0xb89098];
    const patches = Array.from({ length: 5 }, () => {
      const k = rng.int(0, 2);
      const px = rng.range(-0.8, 0.8);
      const pz = rng.range(-0.6, 0.6);
      const m = box(rng.range(0.3, 0.6), 0.03, rng.range(0.3, 0.6), FRESH[k], px, 0.65, pz, bed);
      m.castShadow = false;
      return { m, k, x: px, z: pz, food: 1, pale: false };
    });
    // Heights along the way: sand, the rock's foot, its flat top.
    const hAt = (lx: number, lz: number) => (Math.abs(lx) < 1.1 && Math.abs(lz) < 0.9 ? 0.7 : Math.abs(lx) < 1.4 && Math.abs(lz) < 1.15 ? 0.5 : 0.03);

    const slugs = Array.from({ length: rng.int(3, 5) }, (_, i) => {
      const [a, b] = SLUG[(i + rng.int(0, SLUG.length - 1)) % SLUG.length];
      const g = new THREE.Group();
      box(0.16, 0.08, 0.5, a, 0, 0, 0, g);
      box(0.22, 0.03, 0.56, b, 0, 0, 0, g).castShadow = false;
      const gills = pivot(g, 0, 0.08, -0.2);
      for (let j = 0; j < 3; j++) box(0.04, 0.16, 0.04, b, (j - 1) * 0.06, 0, 0, gills);
      const rh = pivot(g, 0, 0.08, 0.24);
      for (const s of [-1, 1]) box(0.03, 0.13, 0.03, b, s * 0.05, 0, 0, rh);
      g.scale.setScalar(rng.range(1.3, 1.9));
      // Each starts on the sand at the foot of the rock, on one side or the other.
      const side = rng.chance(0.5) ? 1 : -1;
      const px = side * rng.range(1.9, 2.4);
      const pz = rng.range(-0.8, 0.8);
      const wx = x + px * cs + pz * sn;
      const wz = z - px * sn + pz * cs;
      w.scene.add(g);
      w.cam.place(g, wx, wz, 0.03);
      g.rotation.y = side > 0 ? -Math.PI / 2 + ry : Math.PI / 2 + ry; // facing the rock
      canFly(g, { speed: 1.1 }); // arrive over the sand, and crawl off the way they came
      return { g, gills, rh, x: px, z: pz, y: 0.03, yaw: side > 0 ? -Math.PI / 2 : Math.PI / 2, side, mode: 'in' as 'in' | 'on' | 'out' | 'gone', target: null as (typeof patches)[number] | null, graze: 0, sp: rng.range(0.12, 0.2), k: rng.range(0, 6), meals: 0 };
    });
    const pick = (s: (typeof slugs)[number]) => {
      // The richest patch nobody else is heading for.
      let best: (typeof patches)[number] | null = null;
      for (const p of patches) {
        if (p.food < 0.3 || slugs.some((o) => o !== s && o.target === p)) continue;
        if (!best || p.food > best.food) best = p;
      }
      return best;
    };
    const crawl = (s: (typeof slugs)[number], tx: number, tz: number, sp: number, dt: number) => {
      let want = Math.atan2(tx - s.x, tz - s.z) - s.yaw;
      want = Math.atan2(Math.sin(want), Math.cos(want));
      s.yaw += want * Math.min(1, dt * 1.5);
      s.x += Math.sin(s.yaw) * sp * dt;
      s.z += Math.cos(s.yaw) * sp * dt;
    };
    const self: Activity = {
      update(dt, t) {
        if (self.done) return;
        let off = 0;
        for (const s of slugs) {
          if (s.mode === 'in') {
            // Up onto the rock.
            if (self.ending) s.mode = 'out';
            else {
              crawl(s, Math.max(-0.8, Math.min(0.8, s.x)), Math.max(-0.6, Math.min(0.6, s.z)), s.sp * 1.8, dt);
              s.rh.rotation.x = Math.sin(t * 0.9 + s.k * 2) * 0.2;
              if (Math.abs(s.x) < 0.95 && Math.abs(s.z) < 0.75) s.mode = 'on';
            }
          } else if (s.mode === 'on') {
            if (s.graze > 0) {
              // Grazing: the head sweeps and the patch shrinks and pales.
              s.graze -= dt;
              const p = s.target!;
              p.food = Math.max(0, p.food - dt * 0.07);
              p.m.scale.set(0.35 + 0.65 * p.food, 1, 0.35 + 0.65 * p.food);
              if (p.food < 0.55 && !p.pale) (p.pale = true), (p.m.material = lam(PALE[p.k]));
              s.rh.rotation.x = 0.35 + Math.sin(t * 3 + s.k) * 0.25;
              if (s.graze <= 0) (s.target = null), s.meals++;
            } else {
              if (!s.target && s.meals < 3 && !self.ending) s.target = pick(s);
              if (s.target) {
                const d = Math.hypot(s.target.x - s.x, s.target.z - s.z);
                if (d < 0.12) s.graze = rng.range(8, 16);
                else {
                  crawl(s, s.target.x, s.target.z, s.sp, dt);
                  s.rh.rotation.x = Math.sin(t * 0.9 + s.k * 2) * 0.2;
                }
              } else s.mode = 'out'; // nothing left worth eating (or time to wrap up): climb down
            }
          } else if (s.mode === 'out') {
            // Off the rock, down onto the sand, and a little way along.
            const sd = s.x < 0 ? -1 : 1;
            crawl(s, sd * 2.6, Math.max(-0.9, Math.min(0.9, s.z)), s.sp * 1.8, dt);
            s.rh.rotation.x = Math.sin(t * 0.9 + s.k * 2) * 0.2;
            if (Math.abs(s.x) > 1.75 && s.y < 0.1) s.mode = 'gone';
          } else off++;
          s.y += (hAt(s.x, s.z) - s.y) * Math.min(1, dt * 5);
          w.cam.place(s.g, x + s.x * cs + s.z * sn, z - s.x * sn + s.z * cs, s.y);
          s.g.rotation.y = s.yaw + ry;
          s.gills.rotation.z = Math.sin(t * 1.3 + s.k) * 0.25;
        }
        // Everyone is back on the sand: the director sends them crawling off.
        if (off === slugs.length) self.done = true;
      },
    };
    return self;
  },
};

// ---- 6. A dolphin pod passing overhead: only shadows, and a few bubbles ---------------------------

export const dolphins: ActivityDef = {
  id: 'dolphins',
  radius: 1,
  weight: 0.6,
  life: [40, 90],
  spawn(w, x, z, rng) {
    const pod = new THREE.Group();
    const n = rng.int(3, 5);
    const H = 24;
    const members = Array.from({ length: n }, (_, i) => {
      const g = new THREE.Group();
      const p = new Parts();
      p.add(BLOB, 0, 0, 0, 0, 0, 0, 0, 0.42, 0.34, 1.35);
      p.add(BLOB, 0, 0, 0, 1.5, 0, 0, 0, 0.12, 0.14, 0.5);
      for (const s of [-1, 1]) p.add(BLOB, 0, s * 0.45, -0.05, 0.5, 0, s * 0.5, 0, 0.45, 0.06, 0.2);
      g.add(ghost(p));
      const tail = pivot(g, 0, 0, -1.3);
      const f = new Parts();
      f.add(BLOB, 0, 0, 0, -0.2, 0, 0, 0, 0.85, 0.08, 0.3);
      tail.add(ghost(f));
      const ox = (i - (n - 1) / 2) * 2.0;
      g.position.set(ox, 0, -Math.abs(ox) * 0.6 + rng.range(-0.4, 0.4));
      pod.add(g);
      return { g, tail, ph: rng.range(0, TAU) };
    });
    w.scene.add(pod);
    w.cam.place(pod, x, z, H);
    canFly(pod, { speed: 3.5 }); // the director slides the pod in from the edge of the view
    // Keep heading across the view once it has arrived.
    const hd = Math.atan2(w.cam.target.x - x, w.cam.target.z - z) + rng.range(-0.3, 0.3);
    pod.rotation.y = hd;
    const vx = Math.sin(hd);
    const vz = Math.cos(hd);
    const speed = rng.range(2.4, 3.2);
    let px = x;
    let pz = z;
    let seen = false;
    let burst = rng.range(0.5, 2);
    const arrive = new Arrival();
    const s = sea(w);
    const self: Activity = {
      update(dt, t) {
        px += vx * speed * dt;
        pz += vz * speed * dt;
        w.cam.place(pod, px, pz, H);
        for (const m of members) {
          m.g.position.y = Math.sin(t * 1.1 + m.ph) * 1.2; // rising and dipping as they swim
          m.g.rotation.y = Math.sin(t * 1.6 + m.ph) * 0.08;
          m.tail.rotation.y = Math.sin(t * 3.2 + m.ph) * 0.3;
        }
        if (arrive.check(w, px, pz)) w.cue('arrive', px, pz);
        // A few bubbles drift up from the sand where they pass.
        burst -= dt;
        if (burst <= 0) {
          burst = rng.range(1.2, 2.8);
          const m = members[rng.int(0, n - 1)];
          _v.set(m.g.position.x, 0, m.g.position.z).applyAxisAngle(UP, hd);
          for (let i = rng.int(1, 3); i > 0; i--) s.bubbles.emit(px + _v.x + rng.range(-0.5, 0.5), 0.3, pz + _v.z + rng.range(-0.5, 0.5), rng.range(1.2, 2));
          w.sound('bubble', px, pz);
        }
        if (w.cam.sees(px, pz, 0)) seen = true;
        if (self.ending || (seen && !w.cam.sees(px, pz, 6))) self.done = true;
      },
    };
    return self;
  },
};
const UP = new THREE.Vector3(0, 1, 0);

// ---- 7. A manta ray gliding low in slow loops -------------------------------------------------------

export const manta: ActivityDef = {
  id: 'manta',
  radius: 1,
  weight: 0.7,
  spawn(w, x, z, rng) {
    const g = new THREE.Group();
    g.rotation.order = 'YXZ';
    const top = rng.pick([0x1e222e, 0x2a2e3a, 0x2a323e]);
    const W = rng.range(3, 4);
    box(1.1, 0.24, 1.5, top, 0, -0.12, 0, g);
    box(0.3, 0.02, 0.5, 0xe8eaf0, 0.28, 0.0, 0.25, g).castShadow = false; // pale shoulder patches
    box(0.3, 0.02, 0.5, 0xe8eaf0, -0.28, 0.0, 0.25, g).castShadow = false;
    for (const s of [-1, 1]) box(0.14, 0.1, 0.5, top, s * 0.3, -0.1, 0.95, g); // cephalic fins
    eyes(g, 0.5, -0.02, 0.6, 0.08);
    box(0.06, 0.05, 1.5, top, 0, -0.05, -1.4, g); // tail
    const wings: THREE.Group[][] = [];
    for (const s of [-1, 1]) {
      const chain: THREE.Group[] = [];
      let parent: THREE.Object3D = g;
      for (let i = 0; i < 3; i++) {
        const seg = pivot(parent, i ? s * W * 0.2 : s * 0.5, 0, 0);
        box(W * 0.2, 0.1, 1.2 - i * 0.3, top, (s * W * 0.2) / 2, -0.05, -i * 0.1, seg);
        chain.push(seg);
        parent = seg;
      }
      wings.push(chain);
    }
    const sw = new Swim(w, g, x, 1.4, z, 1.3, 0.35);
    canFly(g, { speed: 1.8 });
    sea(w).watch(g, 'big');
    const arrive = new Arrival();
    // A cruise through: it glides across the view on a wandering heading, then carries on out of sight.
    const heading = rng.range(0, TAU);
    const weave = rng.range(0.15, 0.3) * (rng.chance(0.5) ? 1 : -1);
    let travelled = 0;
    let lastYaw = 0;
    const self: Activity = {
      update(dt, t) {
        if (self.ending) self.done = true; // it glides away as it is
        const ahead = heading + Math.sin(t * 0.08) * weave * 2;
        sw.goTo(sw.x + Math.sin(ahead) * 20, 1.2 + 0.6 * Math.sin(t * 0.12), sw.z + Math.cos(ahead) * 20);
        travelled += sw.speed * dt;
        // Once it has crossed the view (or drifted off it), it is done: the director sends it on.
        if (travelled > 30 && !w.cam.sees(sw.x, sw.z, 2)) self.done = true;
        const slow = 0.55 + 0.3 * Math.sin(t * 0.7);
        for (let k = 0; k < 2; k++) for (let i = 0; i < 3; i++) wings[k][i].rotation.z = (k ? -1 : 1) * Math.sin(t * 1.3 - i * 0.8) * 0.35 * slow;
        const yaw0 = sw.yaw;
        sw.update(dt);
        const rate = Math.atan2(Math.sin(sw.yaw - yaw0), Math.cos(sw.yaw - yaw0)) / Math.max(dt, 1e-3);
        lastYaw = lerp(lastYaw, rate, Math.min(1, dt * 2));
        g.rotation.z = clamp(-lastYaw * 1.2, -0.45, 0.45); // bank into the turn
        g.rotation.x = sw.pitch * 0.5;
        if (arrive.check(w, sw.x, sw.z)) w.cue('arrive', sw.x, sw.z);
      },
    };
    return self;
  },
};

// ---- 8. A snorkeler at the surface: dives to look, comes back up --------------------------------------

export const snorkeler: ActivityDef = {
  id: 'snorkeler',
  radius: 1.5,
  weight: 0.4,
  spawn(w, x, z, rng) {
    const vest = rng.pick([0xe8742a, 0xe0c030, 0xd84a5a]);
    const suit = rng.pick([0x1a3a4a, 0x2a2a3a, 0x3a2a4a]);
    const fig = makeFigure(rng, { coat: suit, legs: suit, hatStyle: 'hood', scarf: vest });
    const g = new THREE.Group();
    g.rotation.order = 'YXZ';
    const lie = pivot(g, 0, 0, -1.2);
    lie.rotation.x = Math.PI / 2; // face down
    lie.add(fig.group);
    fig.group.userData.leave = undefined; // the whole swimmer is what swims away
    box(0.8, 0.5, 0.6, vest, 0, 0.35, 0, fig.torso); // life vest
    box(0.5, 0.18, 0.08, 0x9ad8f0, 0, 1.2, 0.26, fig.torso).castShadow = false; // mask
    box(0.07, 0.07, 0.9, 0xf0a020, 0.28, 1.25, -0.6, fig.torso); // snorkel, pointing up
    for (const leg of [fig.legL, fig.legR]) box(0.34, 0.9, 0.08, 0xe8d040, 0, -1.65, 0.05, leg); // long fins
    // A big, soft shadow: wider and longer than the swimmer.
    const sh = new Parts();
    sh.add(BLOB, 0, 0, 0, -0.1, 0, 0, 0, 1.2, 0.3, 1.9);
    g.add(ghost(sh));
    const H = 9;
    const sw = new Swim(w, g, x, H, z, 0.9, 0.5);
    canFly(g, { speed: 1.5 });
    const arrive = new Arrival();
    const s = sea(w);
    let state: 'cruise' | 'dive' | 'look' | 'rise' = 'cruise';
    let timer = rng.range(8, 16);
    let breath = 0;
    let pitch = 0;
    const next = () => {
      const p = around(w, rng, x, z, 10);
      sw.goTo(p.x, H, p.z);
    };
    next();
    const self: Activity = {
      update(dt, t) {
        if (self.ending) {
          if (state === 'cruise') self.done = true;
          else if (state !== 'rise') {
            state = 'rise';
            sw.goTo(sw.x, H, sw.z);
          }
        }
        // Flutter kick: fast at the surface, slower when diving.
        const k = Math.sin(t * (state === 'cruise' ? 3.4 : 2.2)) * 0.5;
        fig.legL.rotation.x = k;
        fig.legR.rotation.x = -k;
        fig.armL.rotation.x = fig.armR.rotation.x = -0.1;
        if (arrive.check(w, sw.x, sw.z)) w.cue('arrive', sw.x, sw.z);
        let want = 0;
        if (state === 'cruise') {
          timer -= dt;
          if (!sw.update(dt)) next();
          g.position.y += Math.sin(t * 1.4) * 0.08;
          if (timer <= 0 && !self.ending) {
            state = 'dive';
            const p = around(w, rng, sw.x, sw.z, 3);
            sw.goTo(p.x, 2.2, p.z);
          }
        } else if (state === 'dive') {
          want = 0.7;
          const moving = sw.update(dt);
          if (!moving) {
            sw.y += (sw.ty - sw.y) * Math.min(1, dt * 0.8);
            sw.place();
          }
          if (!moving && Math.abs(sw.y - sw.ty) < 0.3) {
            state = 'look';
            timer = rng.range(5, 8);
          }
        } else if (state === 'look') {
          // Hanging in the water, head down, looking about; a slow stream of bubbles.
          want = 0.5;
          timer -= dt;
          sw.yaw += Math.sin(t * 0.6) * dt * 0.4;
          sw.place();
          g.position.y += Math.sin(t * 0.8) * 0.08;
          breath -= dt;
          if (breath <= 0) {
            breath = rng.range(0.8, 1.5);
            s.bubbles.emit(sw.x + Math.sin(sw.yaw) * 0.5, sw.y + 0.1, sw.z + Math.cos(sw.yaw) * 0.5, 2);
            w.sound('bubble', sw.x, sw.z);
          }
          if (timer <= 0) {
            state = 'rise';
            const p = around(w, rng, sw.x, sw.z, 3);
            sw.goTo(p.x, H, p.z);
          }
        } else {
          want = -0.45;
          const moving = sw.update(dt);
          if (!moving || Math.abs(sw.y - H) > 0.5) {
            sw.y += (H - sw.y) * Math.min(1, dt * 0.7);
            sw.place();
          }
          if (Math.abs(sw.y - H) < 0.5) {
            state = 'cruise';
            timer = rng.range(18, 34);
            next();
            if (self.ending) self.done = true;
          }
        }
        pitch = lerp(pitch, want, Math.min(1, dt * 1.2));
        g.rotation.x = pitch;
      },
    };
    return self;
  },
};

// ---- 9. A boat's anchor lowers from above, settles in a puff, and is hauled up -----------------------

export const anchor: ActivityDef = {
  id: 'anchor',
  radius: 2,
  weight: 0.5,
  life: [60, 130],
  spawn(w, x, z, rng) {
    const yaw = rng.range(0, TAU);
    const dx = Math.sin(yaw);
    const dz = Math.cos(yaw);
    const L = rng.range(7, 10);
    const H = 22;
    const ZB = L * 0.45; // where the anchor hangs from the hull
    const boat = new THREE.Group();
    // A small wooden boat on the surface, seen from above: hull, keel, rim, thwarts, a cleat at the
    // bow the chain hangs from. (Its shadow falls on the sand as before.)
    const BW = L * 0.3;
    const wood = rng.pick([0xa07850, 0x906c4c, 0xb08458]);
    box(BW, 0.5, L, wood, 0, -0.25, 0, boat);
    box(BW * 0.55, 0.5, L * 0.12, wood, 0, -0.25, L * 0.56, boat); // the bow narrows
    box(BW * 0.3, 0.5, L * 0.1, wood, 0, -0.25, L * 0.64, boat);
    box(0.16, 0.16, L * 1.1, dim(wood, 0.45), 0, -0.45, 0, boat); // the keel under it
    box(BW - 0.5, 0.06, L - 0.6, dim(wood, 1.25), 0, 0.25, 0, boat); // the floor inside
    for (const s of [-1, 1]) box(0.2, 0.16, L, dim(wood, 0.62), s * (BW / 2 - 0.1), 0.25, 0, boat); // gunwales
    for (const tz of [-0.25, 0.05, 0.3]) box(BW - 0.3, 0.1, 0.35, dim(wood, 0.8), 0, 0.3, tz * L, boat); // thwarts
    box(0.3, 0.2, 0.3, 0x3a3a3a, 0, 0.3, ZB, boat); // the bow cleat: the chain's top
    // The anchor hangs from the bow with its chain, and arrives with the boat.
    const iron = rng.pick([0x5a626c, 0x6a5a4a, 0x4a525c]);
    const a = new THREE.Group();
    box(0.16, 1.5, 0.16, iron, 0, 0.1, 0, a);
    box(0.9, 0.1, 0.1, 0x6a5038, 0, 1.45, 0, a);
    box(0.3, 0.06, 0.06, iron, 0, 1.68, 0, a);
    for (const s of [-1, 1]) {
      const arm = pivot(a, 0, 0.12, 0);
      arm.rotation.z = s * 0.7;
      box(0.7, 0.12, 0.16, iron, s * 0.35, 0, 0, arm);
      box(0.22, 0.22, 0.1, iron, s * 0.72, 0, 0, arm);
    }
    boat.add(a);
    const SP = 0.55;
    const N = Math.ceil(H / SP) + 3;
    const links = new THREE.InstancedMesh(new THREE.BoxGeometry(0.16, 0.42, 0.1), wet(0x8a9098), N);
    links.castShadow = true;
    links.frustumCulled = false;
    boat.add(links);
    const D = new THREE.Object3D();
    const top = -1.6;
    const ground = -H + 0.05;
    let ay = top;
    const hang = () => {
      a.position.set(0, ay, ZB);
      for (let i = 0; i < N; i++) {
        const y = ay + 1.7 + i * SP;
        D.position.set(0, y, ZB);
        D.rotation.set(0, (i % 2) * (Math.PI / 2), 0);
        // the chain thins as it climbs into the haze toward the hull
        const k = y < -0.3 ? 0.3 + 0.7 * smoothstep(0.3, 7, -y) : 0.0001;
        D.scale.set(k, 1, k);
        D.updateMatrix();
        links.setMatrixAt(i, D.matrix);
      }
      links.instanceMatrix.needsUpdate = true;
    };
    hang();
    const bx = x - dx * ZB;
    const bz = z - dz * ZB;
    w.scene.add(boat);
    w.cam.place(boat, bx, bz, H);
    boat.rotation.y = yaw;
    canFly(boat, { speed: 3.5 });

    const s = sea(w);
    let state: 'hold' | 'lower' | 'down' | 'rest' | 'haul' = 'hold';
    let timer = rng.range(3, 5);
    let u = 0;
    let cued = false;
    let rattle = 0;
    let tilt = 0;
    const lowerTime = rng.range(10, 13);
    const self: Activity = {
      update(dt, t) {
        if (!cued) {
          cued = true;
          w.cue('arrive', x, z);
        }
        // The boat rocks a little; the sand under the anchor is what matters.
        boat.rotation.z = Math.sin(t * 0.5) * 0.02;
        timer -= dt;
        if (self.ending && (state === 'hold' || state === 'lower' || state === 'rest' || state === 'down')) {
          if (state === 'hold') self.done = true;
          else state = 'haul';
        }
        if (state === 'hold') {
          if (timer <= 0) {
            state = 'lower';
            u = 0;
          }
        } else if (state === 'lower') {
          u = Math.min(1, u + dt / lowerTime);
          ay = lerp(top, ground, smoothstep(0, 1, u) * 0.7 + u * 0.3);
          rattle -= dt;
          if (rattle <= 0) {
            rattle = 2.2;
            w.sound('swish', x, z);
          }
          a.rotation.z = Math.sin(t * 1.3) * 0.1 * (1 - u);
          hang();
          if (u >= 1) {
            state = 'down';
            timer = 1.4;
            s.puffs.emit(x, z, 14, 1.5);
            w.sound('puff', x, z);
            w.stamp(x, z, 0.55, 6);
            s.bubbles.emit(x, 0.3, z, 1.6);
          }
        } else if (state === 'down') {
          tilt = Math.min(1, tilt + dt * 1.2); // it topples onto its side
          a.rotation.z = smoothstep(0, 1, tilt) * 0.7;
          if (timer <= 0) {
            state = 'rest';
            timer = rng.range(20, 35);
          }
        } else if (state === 'rest') {
          if (rng.chance(dt * 0.3)) w.stamp(x, z, 0.5, 6);
          if (timer <= 0) {
            state = 'haul';
            s.puffs.emit(x, z, 8, 1.1);
            w.sound('puff', x, z);
          }
        } else {
          tilt = Math.max(0, tilt - dt * 0.9);
          a.rotation.z = tilt > 0 ? smoothstep(0, 1, tilt) * 0.7 : Math.sin(t * 1.3) * 0.08;
          if (tilt <= 0) ay = Math.min(top, ay + (dt * (top - ground)) / (lowerTime * 1.3));
          rattle -= dt;
          if (rattle <= 0 && tilt <= 0) {
            rattle = 2.2;
            w.sound('swish', x, z);
          }
          hang();
          if (ay >= top && tilt <= 0) self.done = true; // anchor home at the bow; the boat sails off
        }
      },
    };
    return self;
  },
};

// ---- 10. Sea cucumbers and sea stars on a patch of sand ---------------------------------------------------

export const cucumber: ActivityDef = {
  id: 'cucumber',
  radius: 3,
  weight: 0.9,
  life: [80, 200],
  spawn(w, x, z, rng, home) {
    // A paler patch of sand for them.
    const gr = w.ground!;
    const patchTilt = rng.range(0, 3);
    const patch = afterBuild(w, () => {
      const c = gr.ctx;
      c.fillStyle = 'rgba(236,224,190,0.22)';
      c.beginPath();
      c.ellipse(gr.tx(x), gr.ty(z), 22, 17, patchTilt, 0, TAU);
      c.fill();
    });

    type Crawler = { walker: Walker; rest: number; spread: number; update(dt: number, t: number): void };
    const crawlers: Crawler[] = [];
    const mark = (cr: Crawler, last: { x: number; z: number }, amt: number) => {
      if (Math.hypot(cr.walker.x - last.x, cr.walker.z - last.z) > 0.12) {
        last.x = cr.walker.x;
        last.z = cr.walker.z;
        w.stamp(cr.walker.x - cr.walker.hx * 0.4, cr.walker.z - cr.walker.hz * 0.4, amt);
      }
    };
    // Sea cucumbers: long, soft, lumpy; they ripple as they inch along and leave a faint trail.
    for (let n = rng.int(1, 2); n > 0; n--) {
      const f = critter();
      const col = rng.pick([0x5a4a32, 0x4a5a3a, 0x3a3a34, 0x8a6a4a]);
      const segs: THREE.Group[] = [];
      for (let i = 0; i < 5; i++) {
        const sg = pivot(f.body, 0, 0, -0.8 + i * 0.4);
        box(0.34, 0.28, 0.42, i % 2 ? dim(col, 0.9) : col, 0, 0, 0, sg);
        box(0.08, 0.08, 0.08, dim(col, 1.5), 0.08, 0.28, 0, sg).castShadow = false;
        segs.push(sg);
      }
      f.group.scale.setScalar(rng.range(1.1, 1.5));
      canFly(f.group, { speed: 0.9 }); // when the patch is done with, they inch off the way they came
      const p = around(w, rng, x, z, 2);
      const walker = new Walker(w, f, p.x, p.z, { speed: 0.07, stride: 1, prints: 0, home });
      const ph = rng.range(0, 6);
      const last = { x: p.x, z: p.z };
      const cr: Crawler = {
        walker,
        rest: rng.range(0, 6),
        spread: 2.4,
        update(dt, t) {
          for (let i = 0; i < 5; i++) segs[i].scale.y = 1 + 0.14 * Math.sin(t * 0.9 + i * 0.9 + ph);
          if (cr.rest > 0) {
            if ((cr.rest -= dt) <= 0) {
              const q = around(w, rng, x, z, cr.spread);
              walker.goTo(q.x, q.z);
            }
            return;
          }
          if (!walker.update(dt)) cr.rest = rng.range(6, 18);
          else mark(cr, last, 0.35);
        },
      };
      crawlers.push(cr);
    }
    // Sea stars: five soft arms, creeping almost too slowly to see.
    for (let n = rng.int(2, 3); n > 0; n--) {
      const f = critter();
      const col = rng.pick([0xe0702a, 0xc83a3a, 0x8a4ab8, 0xe06090, 0xd8a050]);
      box(0.36, 0.12, 0.36, col, 0, 0, 0, f.body).rotation.y = 0.6;
      const tips: THREE.Group[] = [];
      for (let i = 0; i < 5; i++) {
        const a = pivot(f.body, 0, 0.04, 0);
        a.rotation.y = (i / 5) * TAU;
        const sg = pivot(a, 0, 0, 0.12);
        box(0.18, 0.08, 0.6, col, 0, -0.04, 0.3, sg);
        box(0.06, 0.04, 0.06, dim(col, 1.4), 0, 0.04, 0.35, sg).castShadow = false;
        tips.push(sg);
      }
      f.group.scale.setScalar(rng.range(1.2, 1.7));
      canFly(f.group, { speed: 0.9 });
      const p = around(w, rng, x, z, 2.4);
      const walker = new Walker(w, f, p.x, p.z, { speed: rng.range(0.1, 0.18), stride: 1, prints: 0, home });
      const ph = rng.range(0, 6);
      const last = { x: p.x, z: p.z };
      const cr: Crawler = {
        walker,
        rest: rng.range(0, 8),
        spread: 2.4,
        update(dt, t) {
          for (let i = 0; i < 5; i++) tips[i].rotation.y = Math.sin(t * 0.3 + i * 1.3 + ph) * 0.12;
          f.body.rotation.y += dt * 0.02;
          if (cr.rest > 0) {
            if ((cr.rest -= dt) <= 0) {
              const q = around(w, rng, x, z, cr.spread);
              walker.goTo(q.x, q.z);
            }
            return;
          }
          if (!walker.update(dt)) cr.rest = rng.range(8, 24);
          else mark(cr, last, 0.2);
          f.group.rotation.y = 0; // a star has no front; only the body turns
        },
      };
      crawlers.push(cr);
    }
    const self: Activity = {
      update(dt, t) {
        patch();
        if (self.ending) self.done = true; // the director sends them off, slowly
        for (const cr of crawlers) cr.update(dt, t);
      },
    };
    return self;
  },
};

// ---- 11. A moray, a small fish, and a very gentle lunge -------------------------------------------------

export const morayfeed: ActivityDef = {
  id: 'morayfeed',
  radius: 3,
  weight: 0.6,
  life: [80, 160],
  spawn(w, x, z, rng) {
    const [col, spot] = rng.pick([[0x4a6a2a, 0x6a8a3a], [0x6a4a2a, 0xd8c890], [0x2a2a2a, 0xe8e0d0]]);
    const yaw = rng.range(0, TAU);
    const dx = Math.sin(yaw);
    const dz = Math.cos(yaw);
    const hole = { x: x + dx * 1.5, z: z + dz * 1.5 };
    const root = new THREE.Group();
    const segs: THREE.Group[] = [];
    let parent: THREE.Object3D = root;
    for (let i = 0; i < 6; i++) {
      const sg = pivot(parent, 0, 0, i ? 0.32 : 0);
      box(0.24, 0.26, 0.34, col, 0, -0.13, 0.16, sg);
      if (i % 2) box(0.1, 0.06, 0.1, spot, 0.07, 0.1, 0.16, sg).castShadow = false;
      segs.push(sg);
      parent = sg;
    }
    const jaw = pivot(segs[5], 0, -0.06, 0.28);
    box(0.2, 0.06, 0.24, col, 0, -0.06, 0.1, jaw);
    eyes(segs[5], 0.13, 0.08, 0.28, 0.07);
    w.scene.add(root);
    root.rotation.y = yaw;
    w.cam.place(root, hole.x - dx * 2.1, hole.z - dz * 2.1, 0.5);

    // The little fish that patrols in front of the den (it arrives by itself).
    const fc = rng.pick([0xf0d040, 0x3a6ad8, 0xe87a5a, 0x50c0a0]);
    const { g, tail } = fish({ len: 0.9, h: 0.35, w: 0.22, color: fc, stripes: [0.05], stripe: 0xffffff });
    g.scale.setScalar(1.3);
    const P = { x: hole.x + dx * 3.3, z: hole.z + dz * 3.3 }; // the middle of its patrol
    const M = { x: hole.x + dx * 2.3, z: hole.z + dz * 2.3 }; // the furthest the eel can reach
    const sw = new Swim(w, g, P.x + 1.7, 0.8, P.z, 0.9, 1.2);
    canFly(g, { speed: 2.5 });
    let fa = rng.range(0, TAU);
    const patrol = () => {
      fa += 1.1;
      sw.goTo(P.x + Math.cos(fa) * 1.7, rng.range(0.6, 1.0), P.z + Math.sin(fa) * 1.7);
    };
    patrol();

    const s = sea(w);
    let out = 0;
    let goal = 0;
    let rate = 0.45;
    let wait = rng.range(8, 14);
    let hold = 0;
    let boost = 0;
    let darted = false;
    let lunges = rng.int(2, 3);
    const self: Activity = {
      update(dt, t) {
        if (self.ending) {
          lunges = 0;
          wait = 99;
          if (goal === 0 && out < 0.03) self.done = true;
        }
        // The fish: loops in front of the den, and bolts when the eel comes out.
        boost -= dt;
        sw.speed = boost > 0 ? 3.2 : 0.9;
        sw.turn = boost > 0 ? 3.5 : 1.2;
        tail.rotation.y = Math.sin(t * (boost > 0 ? 14 : 5)) * 0.35;
        if (!sw.update(dt)) patrol();
        g.rotation.x = sw.pitch * 0.5;

        // The eel: waits, edges out on a lunge, holds a moment, slides back.
        wait -= dt;
        if (goal === 0 && wait <= 0 && lunges > 0 && Math.hypot(sw.x - M.x, sw.z - M.z) < 2.4) {
          goal = 1;
          rate = 2.2;
          darted = false;
          hold = 0;
          lunges--;
          w.sound('swish', hole.x, hole.z);
        }
        out += (goal - out) * Math.min(1, dt * rate);
        if (goal && out > 0.5 && !darted) {
          // The fish is gone before the eel gets there.
          darted = true;
          boost = 1.6;
          const vx = sw.x - M.x;
          const vz = sw.z - M.z;
          const l = Math.hypot(vx, vz) || 1;
          sw.goTo(sw.x + (vx / l) * 6, 0.9, sw.z + (vz / l) * 6);
          for (let i = 0; i < 3; i++) s.bubbles.emit(hole.x + dx * 2.2, 0.5, hole.z + dz * 2.2, 1.5 + i * 0.3);
          w.sound('bubble', hole.x, hole.z);
        }
        if (goal && darted && out > 0.9) {
          hold += dt;
          if (hold > 1.2) {
            goal = 0;
            rate = 0.45;
            wait = rng.range(9, 16);
          }
        }
        if (lunges <= 0 && goal === 0 && out < 0.03) self.done = true;
        const back = (1 - out) * 2.1;
        w.cam.place(root, hole.x - dx * back, hole.z - dz * back, 0.5);
        for (let i = 0; i < 6; i++) {
          segs[i].rotation.y = Math.sin(t * 0.9 + i * 0.7) * 0.18 * out;
          segs[i].rotation.x = i ? -0.06 : 0.2;
        }
        jaw.rotation.x = 0.1 + Math.max(0, Math.sin(t * 1.3)) * 0.2 + (goal ? 0.4 * out : 0);
      },
    };
    return self;
  },
};

// ---- 12. Two divers with a metal detector: a find, a look, into the net bag -----------------------------

export const treasure: ActivityDef = {
  id: 'treasure',
  radius: 3.2,
  weight: 0.5,
  life: [80, 150],
  spawn(w, x, z, rng, home) {
    const mk = (suit: number, trim: number) => {
      const f = makeFigure(rng, { coat: suit, legs: suit, hatStyle: 'hood', scarf: trim });
      quietLeave(f);
      box(0.42, 0.7, 0.34, trim, 0, 0.15, -0.38, f.torso); // tank
      box(0.5, 0.18, 0.08, 0x9ad8f0, 0, 1.2, 0.26, f.torso).castShadow = false; // mask
      for (const leg of [f.legL, f.legR]) box(0.3, 0.06, 0.55, trim, 0, -0.8, 0.22, leg); // fins
      return f;
    };
    const suit = rng.pick([0x1a1e2a, 0x2a2a3a, 0x1a3a4a]);
    const [tA, tB] = [rng.pick([0xe0c030, 0xd84a3a, 0x3ab0d0]), rng.pick([0xe07ab0, 0x7ad84a, 0xe08a30])];
    const A = mk(suit, tA);
    const B = mk(suit, tB);
    // The detector: a shaft along the arm's line with a flat search coil at its end.
    box(0.05, 1.2, 0.05, 0x555a60, 0, -1.9, 0, A.armR);
    box(0.5, 0.06, 0.5, 0x3a4a5a, 0, -1.96, 0, A.armR);
    const lamp = box(0.08, 0.08, 0.08, 0xf0d040, 0.1, -1.99, 0, A.armR);
    lamp.castShadow = false;
    // B's net bag, hanging at the hip.
    const bag = pivot(B.torso, 0.52, 0.5, 0.05);
    box(0.3, 0.42, 0.28, 0xd8a050, 0, -0.42, 0, bag);
    box(0.32, 0.06, 0.3, 0xe8c080, 0, -0.04, 0, bag);

    // Something buried: a coin or a bottle, half in the sand where the detector will sing.
    const T = around(w, rng, x, z, 1.6);
    const item = new THREE.Group();
    if (rng.chance(0.55)) {
      box(0.34, 0.06, 0.34, 0xe0b830, 0, 0, 0, item).rotation.y = 0.7;
      box(0.12, 0.07, 0.12, 0xf8e070, 0, 0, 0, item).castShadow = false;
    } else {
      box(0.18, 0.42, 0.18, 0x3a8a5a, 0, 0, 0, item);
      box(0.08, 0.2, 0.08, 0x3a8a5a, 0, 0.42, 0, item);
      box(0.1, 0.04, 0.1, 0xc8a060, 0, 0.62, 0, item);
      item.rotation.z = 1.35; // lying on its side
    }
    w.scene.add(item);
    w.cam.place(item, T.x, T.z, -0.1);
    item.rotation.y = rng.range(0, TAU);
    // Where A stands to scan it, and the waypoints on the way (a lawnmower sweep, loosely).
    const w1 = around(w, rng, x, z, 2.4);
    const w2 = around(w, rng, x, z, 2.4);
    const ang = Math.atan2(T.x - w2.x, T.z - w2.z);
    const stop = { x: T.x - Math.sin(ang) * 1.6, z: T.z - Math.cos(ang) * 1.6 };
    const pa = around(w, rng, x, z, 2);
    const pb = around(w, rng, x, z, 2.5);
    const wa = new Walker(w, A, pa.x, pa.z, { speed: 0.8, stride: 0.5, prints: 0.5, home });
    const wb = new Walker(w, B, pb.x, pb.z, { speed: 0.95, stride: 0.5, prints: 0.5, home });
    const route = [w1, w2, stop];
    let r = 0;
    wa.goTo(route[0].x, route[0].z);
    let st: 'sweep' | 'beep' | 'step' | 'dig' | 'lift' | 'look' | 'bag' | 'rest' = 'sweep';
    let timer = 0;
    let u = 0;
    const s = sea(w);
    const hx = { x: 0, y: 1, z: 0 };
    let bagS = 1; // the bag swells when something goes in, over a moment
    const self: Activity = {
      update(dt, t) {
        timer -= dt;
        bag.scale.setScalar((bagS += (bag.userData.fill ? 1.18 - bagS : 0) * Math.min(1, dt * 1.5)));
        if (self.ending && (st === 'sweep' || st === 'rest')) self.done = true; // they simply stand and breathe
        const moving = wa.update(dt);
        // B trails A, always facing the same way, a few steps behind.
        wb.goTo(wa.x - wa.hx * 1.8, wa.z - wa.hz * 1.8);
        wb.update(dt);
        // The detector sweeps; the arm pose is set after the walk cycle has had its say.
        const sweeping = st === 'sweep' || st === 'beep';
        A.torso.rotation.y = sweeping ? Math.sin(t * 1.4) * 0.55 : 0;
        A.armR.rotation.x = sweeping ? -0.65 : st === 'look' ? -2.3 : st === 'bag' ? -0.9 : -0.2;
        A.armL.rotation.x = sweeping ? -0.1 : st === 'look' ? -2.0 : st === 'dig' ? -1.0 : A.armL.rotation.x;
        B.armR.rotation.x = -0.15;
        lamp.visible = st === 'beep' || Math.sin(t * 3) > 0.6;

        if (st === 'sweep') {
          if (!moving) {
            if (++r < route.length) wa.goTo(route[r].x, route[r].z);
            else {
              wa.face(T.x, T.z);
              st = 'beep';
              timer = 1.6;
              w.sound('chime', T.x, T.z);
              s.bubbles.emit(T.x, 0.3, T.z, 1.4);
            }
          }
        } else if (st === 'beep') {
          // The coil sings over the spot: a pause, a chime, a nod.
          if (timer <= 0) {
            wa.goTo(T.x - Math.sin(ang) * 0.6, T.z - Math.cos(ang) * 0.6);
            st = 'step';
          }
        } else if (st === 'step') {
          if (!moving) {
            wa.face(T.x, T.z);
            st = 'dig';
            timer = 4;
            w.stamp(T.x, T.z, 0.6, 5); // the sand is pushed aside
          }
        } else if (st === 'dig') {
          // Kneeling, scooping the sand away with one hand.
          bend(A, 0.8, 0.6);
          if (rng.chance(dt * 2.5)) s.puffs.emit(T.x, T.z, 3, 0.5, 0.2);
          w.cam.place(item, T.x, T.z, lerp(-0.1, 0.03, smoothstep(0.2, 1, 1 - timer / 4))); // uncovered as the sand goes
          A.armR.rotation.x = -0.9 + Math.sin(t * 4) * 0.4;
          if (timer <= 0) {
            bend(A, 0, 0);
            st = 'lift';
            u = 0;
            w.sound('puff', T.x, T.z);
            s.puffs.emit(T.x, T.z, 8, 0.8, 0.2);
            w.stamp(T.x, T.z, 0.8, 6); // the hole it leaves
            hx.x = wa.x + wa.hx * 0.55;
            hx.z = wa.z + wa.hz * 0.55;
          }
        } else if (st === 'lift') {
          // The find rises out of the sand into A's raised hand.
          u = Math.min(1, u + dt / 2.2);
          const e = smoothstep(0, 1, u);
          w.cam.place(item, lerp(T.x, hx.x, e), lerp(T.z, hx.z, e), lerp(-0.1, 1.45, e));
          item.rotation.y += dt * 0.8;
          A.armR.rotation.x = lerp(-0.2, -2.3, e);
          if (u >= 1) {
            st = 'look';
            timer = 4.5;
          }
        } else if (st === 'look') {
          // Turn it over, inspect it. B comes to look as well.
          w.cam.place(item, hx.x, hx.z, 1.45 + Math.sin(t * 1.2) * 0.04);
          item.rotation.y += dt * 1.2;
          A.armR.rotation.x = -2.3;
          if (timer <= 0) {
            st = 'bag';
            u = 0;
            w.cue('finish', T.x, T.z);
          }
        } else if (st === 'bag') {
          // Into the net bag at B's hip.
          u = Math.min(1, u + dt / 2.4);
          const e = smoothstep(0, 1, u);
          bag.getWorldPosition(_v);
          w.cam.place(item, lerp(hx.x, _v.x, e), lerp(hx.z, _v.z, e), lerp(1.45, _v.y - 0.3, e));
          item.rotation.y += dt;
          item.scale.setScalar(1 - 0.4 * e);
          if (u >= 1) {
            // Inside the bag now: it rides along with B, a small shape in the net.
            bag.attach(item);
            item.position.set(0, -0.3, 0);
            bag.userData.fill = true;
            w.sound('chime', wb.x, wb.z);
            st = 'rest';
            timer = 4;
          }
        } else if (st === 'rest') {
          if (timer <= 0) self.done = true;
        }
      },
    };
    return self;
  },
};

export const MORE: ActivityDef[] = [hermitswap, parrotfish, cuttlefish, onRock(lobster, 'den'), onRock(nudibranch, 'slab'), dolphins, manta, snorkeler, anchor, cucumber, onRock(morayfeed, 'den'), treasure];
