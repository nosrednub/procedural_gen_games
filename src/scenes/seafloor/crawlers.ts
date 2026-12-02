// Creatures of the sand and rocks: crabs, a hermit crab, starfish, a flatfish
// among sand dollars, an octopus, and eels. Each is an ActivityDef: build at
// spawn from its own seeded rng, animate in update. Walker (engine/actors.ts)
// does the steering for anything that walks; its "legs" are whatever pivots
// we hand it.
import * as THREE from 'three';
import { RNG, lerp, smoothstep } from '../../engine/rng';
import { Walker, canFly } from '../../engine/actors';
import type { Activity, ActivityDef, World } from '../../engine/world';
import { box, critter, pivot, eyes, near, around, onRock, freeRock, rockAt, prop, propParts, afterBuild, quietLeave } from './bits';
import { sea } from './fx';
import { wetOwn } from './water';

// ---- Crab: scuttles sideways, stops to pick at the sand -----------------------------------

const CRAB = [0xc8483a, 0xd8703a, 0xc8a070, 0x8a4a7a, 0xb85a4a, 0x5a7a8a];

function makeCrab(rng: RNG, size: number) {
  const f = critter();
  const col = rng.pick(CRAB);
  const dark = new THREE.Color(col).multiplyScalar(0.7).getHex();
  // The body turns a quarter so that walking "forward" is sideways for the crab.
  f.body.rotation.y = Math.PI / 2;
  box(0.8, 0.28, 0.56, col, 0, 0.18, 0, f.body);
  box(0.6, 0.08, 0.4, dark, 0, 0.46, -0.02, f.body);
  eyes(f.body, 0.14, 0.5, 0.26, 0.08);
  for (const [s, leg] of [[-1, f.legL], [1, f.legR]] as const) {
    leg.position.set(0.3 * s, 0.26, 0);
    for (let i = 0; i < 3; i++) box(0.36, 0.08, 0.08, dark, 0.16 * s, -0.22, -0.18 + i * 0.16, leg);
  }
  // Claws: a pivot at each front corner, an arm and a fat pincer.
  for (const [s, arm] of [[-1, f.armL], [1, f.armR]] as const) {
    arm.position.set(0.24 * s, 0.24, 0.26);
    box(0.1, 0.1, 0.26, col, 0, -0.05, 0.12, arm);
    box(0.2, 0.16, 0.2, col, 0, -0.1, 0.3, arm);
  }
  f.group.scale.setScalar(size);
  return quietLeave(f);
}

export const crab: ActivityDef = {
  id: 'crab',
  radius: 0.6,
  max: 3,
  weight: 2.6,
  spawn(w, x, z, rng) {
    const fig = makeCrab(rng, rng.range(1.2, 1.7));
    const walker = new Walker(w, fig, x, z, { speed: rng.range(1.2, 2.2), stride: 0.22, prints: 0.45 });
    let pick = rng.range(1, 4);
    const self: Activity = {
      update(dt, t) {
        if (self.ending && pick > 0) self.done = true; // stops while picking: a calm moment
        if (pick > 0) {
          // Picking: claws take turns dipping to the sand and up to the mouth.
          pick -= dt;
          fig.armL.rotation.x = Math.max(0, Math.sin(t * 3.1)) * 0.9;
          fig.armR.rotation.x = Math.max(0, Math.sin(t * 3.1 + Math.PI)) * 0.9;
          if (pick <= 0) {
            const p = around(w, rng, walker.x, walker.z, rng.range(3, 9));
            walker.goTo(p.x, p.z);
          }
          return;
        }
        if (!walker.update(dt)) pick = rng.range(2, 8);
        fig.armL.rotation.x = fig.armR.rotation.x = -0.2;
      },
    };
    return self;
  },
};

// ---- Hermit crab: drags a borrowed shell in short, deliberate spurts ------------------------

export const hermit: ActivityDef = {
  id: 'hermit',
  radius: 0.6,
  spawn(w, x, z, rng) {
    const f = critter();
    const shell = rng.pick([0xe8d8c0, 0xd8a080, 0xc8b0a0, 0xf0c8c8, 0x9a8a7a]);
    const band = new THREE.Color(shell).multiplyScalar(0.75).getHex();
    // A spiral shell: shrinking, rising, turning boxes.
    const coil = pivot(f.body, 0, 0, -0.15);
    for (let i = 0; i < 5; i++) {
      const s = 0.7 * Math.pow(0.78, i);
      const b = box(s, s * 0.8, s, i % 2 ? band : shell, Math.sin(i * 1.3) * 0.08, i * 0.16, -i * 0.12, coil);
      b.rotation.y = i * 0.6;
    }
    coil.rotation.x = -0.25;
    const legs = pivot(f.body, 0, 0, 0.25);
    const red = rng.pick([0xc85040, 0xd88040, 0x9a5a8a]);
    box(0.3, 0.16, 0.2, red, 0, 0.12, 0.05, legs);
    eyes(legs, 0.07, 0.3, 0.12, 0.06);
    for (const s of [-1, 1]) box(0.14, 0.12, 0.2, red, s * 0.14, 0.04, 0.2, legs);
    f.legL = legs;
    f.legR = new THREE.Object3D();
    f.group.scale.setScalar(rng.range(1.3, 1.7));
    quietLeave(f);
    const walker = new Walker(w, f, x, z, { speed: rng.range(0.45, 0.65), stride: 0.14, prints: 0 });
    let rest = rng.range(2, 6);
    let hide = 0;
    let lastX = x;
    let lastZ = z;
    const self: Activity = {
      update(dt) {
        if (self.ending && (rest > 0 || hide > 0)) self.done = true;
        // A drag mark behind the shell, one pixel at a time.
        if (Math.hypot(walker.x - lastX, walker.z - lastZ) > 0.12) {
          lastX = walker.x;
          lastZ = walker.z;
          w.stamp(walker.x - walker.hx * 0.3, walker.z - walker.hz * 0.3, 0.5);
        }
        if (hide > 0) {
          // Withdrawn: legs pulled in, then slowly back out.
          hide -= dt;
          legs.scale.setScalar(hide > 0.5 ? 0.2 : 1);
          return;
        }
        if (rest > 0) {
          rest -= dt;
          if (rest <= 0) {
            if (rng.chance(0.2)) hide = rng.range(3, 6);
            const p = around(w, rng, walker.x, walker.z, rng.range(1.5, 4));
            walker.goTo(p.x, p.z);
          }
          return;
        }
        if (!walker.update(dt)) rest = rng.range(3, 9);
        legs.rotation.x = 0;
      },
    };
    return self;
  },
};

// ---- Starfish: creeps almost too slowly to see; a brittle star is quicker and wavier ------

export const starfish: ActivityDef = {
  id: 'starfish',
  radius: 0.8,
  max: 2,
  weight: 1.5,
  spawn(w, x, z, rng) {
    const brittle = rng.chance(0.3);
    const col = rng.pick(brittle ? [0x5a4a5a, 0x8a6a7a, 0x6a5a4a] : [0xe0702a, 0xc83a3a, 0x8a4ab8, 0x3a6ac8, 0xd8a050, 0xe06090]);
    const f = critter();
    const spots = new THREE.Color(col).lerp(new THREE.Color(0xffffff), 0.35).getHex();
    box(0.36, 0.12, 0.36, col, 0, 0, 0, f.body).rotation.y = 0.6;
    const arms: THREE.Group[] = [];
    for (let i = 0; i < 5; i++) {
      const a = pivot(f.body, 0, 0.04, 0);
      a.rotation.y = (i / 5) * Math.PI * 2;
      const len = brittle ? 1.0 : 0.6;
      const seg = pivot(a, 0, 0, 0.12);
      box(brittle ? 0.06 : 0.18, 0.08, len, col, 0, -0.04, len / 2, seg);
      if (!brittle) box(0.06, 0.04, 0.06, spots, 0, 0.04, len * 0.55, seg);
      arms.push(seg);
    }
    f.group.scale.setScalar(rng.range(1.2, 1.7));
    quietLeave(f);
    const walker = new Walker(w, f, x, z, { speed: brittle ? 0.45 : rng.range(0.14, 0.22), stride: 1, prints: brittle ? 0 : 0.2 });
    const ph = rng.range(0, 6);
    let rest = rng.range(0, 10);
    const self: Activity = {
      update(dt, t) {
        if (self.ending && rest > 0) self.done = true;
        // Arms curl and flex: a slow wave around the five.
        const k = brittle ? 0.5 : 0.12;
        for (let i = 0; i < 5; i++) arms[i].rotation.y = Math.sin(t * (brittle ? 1.4 : 0.3) + i * 1.3 + ph) * k;
        f.body.rotation.y += dt * (brittle ? 0.1 : 0.02);
        if (rest > 0) {
          rest -= dt;
          if (rest <= 0) {
            const p = around(w, rng, walker.x, walker.z, brittle ? 6 : 2);
            walker.goTo(p.x, p.z);
          }
          return;
        }
        if (!walker.update(dt)) rest = rng.range(5, 20);
        walker.fig.group.rotation.y = 0; // a starfish has no front; only the body turns
      },
    };
    return self;
  },
};

// ---- A flatfish buried among sand dollars: lifts off, glides, settles in a puff -------------

export const flatfish: ActivityDef = {
  id: 'flatfish',
  radius: 3,
  spawn(w, x, z, rng) {
    const ground = w.ground!;
    // Sand dollars: a few half-buried discs, one at a time, and faint painted ones.
    propParts(w, (p) => {
      const sx = x + rng.range(-2.5, 2.5);
      const sz = z + rng.range(-2.5, 2.5);
      p.add(DISC, 0xe8dcc0, sx, -0.02, sz, rng.range(-0.2, 0.2), rng.range(0, 3), rng.range(-0.2, 0.2), 0.32, 0.07, 0.32);
      for (let k = 0; k < 5; k++) {
        const a = (k / 5) * Math.PI * 2;
        p.add(DISC, 0xb8a890, sx + Math.cos(a) * 0.12, 0.04, sz + Math.sin(a) * 0.12, 0, 0, 0, 0.04, 0.03, 0.04);
      }
    }, 0, rng.int(4, 9));
    const specks = Array.from({ length: 6 }, () => ({ x: x + rng.range(-3, 3), z: z + rng.range(-3, 3) }));
    const paint = afterBuild(w, () => {
      const c = ground.ctx;
      c.fillStyle = 'rgba(240,232,210,0.5)';
      for (const k of specks) c.fillRect(Math.round(ground.tx(k.x)), Math.round(ground.ty(k.z)), 2, 2);
    });
    // The flounder: a flat mottled oval with both eyes on top.
    const g = new THREE.Group();
    const sand = rng.pick([0xb8a07a, 0xa89070, 0x9a8a6a]);
    const body = pivot(g);
    box(0.9, 0.12, 1.3, sand, 0, 0, 0, body);
    box(1.2, 0.06, 0.9, sand, 0, 0, -0.05, body);
    for (let i = 0; i < 5; i++) box(0.14, 0.02, 0.14, new THREE.Color(sand).multiplyScalar(rng.range(0.6, 1.25)).getHex(), rng.range(-0.4, 0.4), 0.12, rng.range(-0.5, 0.4), body);
    const tail = pivot(body, 0, 0.03, -0.65);
    box(0.5, 0.05, 0.4, sand, 0, 0, -0.2, tail);
    eyes(body, 0.1, 0.12, 0.45, 0.08);
    g.scale.setScalar(rng.range(1.2, 1.6));
    w.scene.add(g);
    canFly(g, { speed: 1.4 }); // it glides off over the sand when the spot is done with
    let moves = 0;
    let fx = x;
    let fz = z;
    let from = { x, z };
    let to = { x, z };
    let u = 1;
    let wait = rng.range(5, 20);
    const s = sea(w);
    const self: Activity = {
      update(dt, t) {
        paint();
        if (self.ending && wait > 0) self.done = true; // it swims off
        if (wait > 0) {
          wait -= dt;
          w.cam.place(g, fx, fz, 0.0);
          if (wait <= 0) {
            from = { x: fx, z: fz };
            to = around(w, rng, x, z, 3.5);
            u = 0;
            g.rotation.y = Math.atan2(to.x - fx, to.z - fz);
            s.puffs.emit(fx, fz, 6, 0.8);
            w.sound('puff', fx, fz);
          }
          return;
        }
        u = Math.min(1, u + dt / 4);
        fx = lerp(from.x, to.x, smoothstep(0, 1, u));
        fz = lerp(from.z, to.z, smoothstep(0, 1, u));
        const lift = Math.sin(u * Math.PI) * 0.5;
        body.rotation.z = Math.sin(t * 6) * 0.08;
        tail.rotation.x = Math.sin(t * 6) * 0.4;
        w.cam.place(g, fx, fz, lift);
        if (u >= 1) {
          // Settle: a puff of sand, a fish-shaped dent, and stillness.
          s.puffs.emit(fx, fz, 10, 1.1);
          w.sound('puff', fx, fz);
          w.stamp(fx, fz, 0.6, 5);
          wait = rng.range(15, 40);
          body.rotation.z = 0;
          if (++moves >= 4) self.done = true; // enough shuffling: it glides off
        }
      },
    };
    return self;
  },
};

const DISC = new THREE.CylinderGeometry(1, 1, 1, 8);

// ---- Octopus: hides in a crevice, creeps out, changes colour, slips back ------------------

export const octopus: ActivityDef = {
  id: 'octopus',
  radius: 3,
  weight: 0.9,
  spawn(w, x, z, rng) {
    // Its rock, with a dark crevice painted under the overhang.
    const rockC = new THREE.Color().setHSL(rng.range(0.05, 0.1), 0.15, 0.32);
    // Its rock is already there: the chunk grew it (bits.ts onRock).
    const den = { x: x + 1.2, z: z + 1.3 };
    const crevice = afterBuild(w, () => {
      const c = w.ground!.ctx;
      c.fillStyle = 'rgba(30,26,30,0.7)';
      c.beginPath();
      c.ellipse(w.ground!.tx(den.x), w.ground!.ty(den.z), 6, 4, 0.6, 0, Math.PI * 2);
      c.fill();
    });
    w.block(x, z, 1.8);

    // One material of its own, so its colour can change without touching others.
    const skin = wetOwn(0xc04a3a);
    const g = new THREE.Group();
    const mantle = pivot(g, 0, 0.35, -0.2);
    const head = new THREE.Mesh(BLOB, skin);
    head.scale.set(0.42, 0.38, 0.55);
    head.castShadow = true;
    mantle.add(head);
    eyes(g, 0.2, 0.42, 0.18, 0.09);
    // Eight arms, each two segments: the outer one curls more.
    const arms: { a: THREE.Group; b: THREE.Group; ph: number }[] = [];
    for (let i = 0; i < 8; i++) {
      const a = pivot(g, 0, 0.15, 0.1);
      a.rotation.y = (i / 8) * Math.PI * 2 + 0.2;
      const m1 = new THREE.Mesh(ARM, skin);
      m1.castShadow = true;
      a.add(m1);
      const b = pivot(a, 0, 0, 0.55);
      const m2 = new THREE.Mesh(ARM, skin);
      m2.scale.set(0.7, 0.7, 0.8);
      b.add(m2);
      arms.push({ a, b, ph: rng.range(0, 6) });
    }
    w.scene.add(g);
    const sand = new THREE.Color(0xc0b090);
    const show = [new THREE.Color(0xc8402a), new THREE.Color(0xd87a3a), new THREE.Color(0x9a3a6a), new THREE.Color(0xe8d0b0)];
    const want = rockC.clone();
    let ox = den.x;
    let oz = den.z;
    let tx = ox;
    let tz = oz;
    let state: 'hide' | 'out' | 'pause' | 'home' = 'hide';
    let timer = rng.range(5, 20);
    let reach = 0; // 0 = squeezed into the crevice, 1 = fully out
    const self: Activity = {
      update(dt, t) {
        crevice();
        if (self.ending) {
          // Wrap up: head home and squeeze back into the crevice.
          if (state === 'out' || state === 'pause') {
            state = 'home';
            tx = den.x;
            tz = den.z;
          }
          if (state === 'hide') {
            timer = 1;
            if (reach < 0.05) self.done = true;
          }
        }
        timer -= dt;
        if (state === 'hide') {
          reach = Math.max(0, reach - dt * 0.4);
          want.copy(rockC);
          if (timer <= 0) {
            state = 'out';
            const p = around(w, rng, den.x, den.z, 4);
            tx = p.x;
            tz = p.z;
          }
        } else if (state === 'out' || state === 'home') {
          reach = Math.min(1, reach + dt * 0.4);
          const dx = tx - ox;
          const dz = tz - oz;
          const d = Math.hypot(dx, dz);
          if (reach > 0.8 && d > 0.2) {
            const v = Math.min(d, dt * 0.5);
            ox += (dx / d) * v;
            oz += (dz / d) * v;
            w.moved(v);
            g.rotation.y = lerp(g.rotation.y, Math.atan2(dx, dz), dt * 2);
            if (rng.chance(dt * 3)) w.stamp(ox, oz, 0.3);
            want.copy(sand); // on open sand it matches the sand
          } else if (d <= 0.2) {
            if (state === 'home') {
              state = 'hide';
              timer = rng.range(20, 50);
            } else {
              state = 'pause';
              timer = rng.range(6, 14);
              want.copy(rng.pick(show));
            }
          }
        } else if (timer <= 0) {
          if (rng.chance(0.5)) {
            state = 'out';
            const p = around(w, rng, den.x, den.z, 4);
            tx = p.x;
            tz = p.z;
          } else {
            state = 'home';
            tx = den.x;
            tz = den.z;
          }
        } else if (rng.chance(dt * 0.25)) {
          want.copy(rng.pick(show)); // a ripple of colour while it sits
        }
        skin.color.lerp(want, Math.min(1, dt * 0.8));
        // Arms: a slow curling wave; tucked in tight when hidden.
        for (let i = 0; i < 8; i++) {
          const k = arms[i];
          k.a.rotation.x = -0.15 + Math.sin(t * 1.2 + k.ph) * 0.2 * reach;
          k.b.rotation.x = 0.4 + Math.sin(t * 1.5 + k.ph + 1) * 0.5;
          k.a.scale.setScalar(0.4 + reach * 0.6);
        }
        mantle.rotation.x = -0.3 + Math.sin(t * 0.8) * 0.15;
        g.scale.setScalar(0.6 + reach * 0.4);
        w.cam.place(g, ox, oz, -0.25 * (1 - reach));
      },
    };
    return self;
  },
};

const BLOB = new THREE.IcosahedronGeometry(1, 1);
const ARM = new THREE.BoxGeometry(0.12, 0.08, 0.6).translate(0, 0, 0.3);

// ---- Eels: a moray in its rock, or a colony of garden eels swaying from the sand ----------

export const eels: ActivityDef = {
  id: 'eels',
  radius: 2.5,
  weight: 0.7,
  // A moray needs a den rock the chunk grew; with none free (or half the time) it is garden eels on open sand.
  at: (w, rng) => (rng.chance(0.5) ? freeRock(w, rng, 'den') : null) ?? w.spot(2.5, rng),
  spawn(w, x, z, rng) {
    const rk = rockAt(w, x, z);
    const a = rk ? moray(w, x, z, rng) : garden(w, x, z, rng);
    if (rk) rk.user = a;
    return a;
  },
};

function moray(w: World, x: number, z: number, rng: RNG) {
  const [col, spot] = rng.pick([[0x4a6a2a, 0x6a8a3a], [0x6a4a2a, 0xd8c890], [0x2a2a2a, 0xe8e0d0]]);
  const yaw = rng.range(0, Math.PI * 2);
  const hole = { x: x + Math.sin(yaw) * 1.5, z: z + Math.cos(yaw) * 1.5 };
  // A chain of segments: each pivot hangs off the previous one.
  const root = new THREE.Group();
  const segs: THREE.Group[] = [];
  let parent: THREE.Object3D = root;
  for (let i = 0; i < 6; i++) {
    const s = pivot(parent, 0, 0, i ? 0.32 : 0);
    box(0.24, 0.26, 0.34, col, 0, -0.13, 0.16, s);
    if (i % 2) box(0.1, 0.06, 0.1, spot, 0.07, 0.1, 0.16, s).castShadow = false;
    segs.push(s);
    parent = s;
  }
  const jaw = pivot(segs[5], 0, -0.06, 0.28);
  box(0.2, 0.06, 0.24, col, 0, -0.06, 0.1, jaw);
  eyes(segs[5], 0.13, 0.08, 0.28, 0.07);
  w.scene.add(root);
  sea(w).watch(root, 'moray');
  w.cam.place(root, hole.x, hole.z, 0.5);
  root.rotation.y = yaw;
  let out = 0;
  let goal = 0;
  let wait = rng.range(2, 8);
  const self: Activity = {
    update(dt: number, t: number) {
      if (self.ending) {
        goal = 0; // back into the rock
        wait = 99;
        if (out < 0.03) self.done = true;
      }
      wait -= dt;
      if (wait <= 0) {
        goal = goal ? 0 : rng.range(0.5, 1);
        wait = goal ? rng.range(8, 20) : rng.range(6, 18);
      }
      out += (goal - out) * Math.min(1, dt * 0.5);
      // The whole eel slides out of its hole along its own axis; the part still
      // inside is simply hidden by the rock.
      const back = (1 - out) * 2.1;
      w.cam.place(root, hole.x - Math.sin(yaw) * back, hole.z - Math.cos(yaw) * back, 0.5);
      for (let i = 0; i < 6; i++) {
        segs[i].rotation.y = Math.sin(t * 0.9 + i * 0.7) * 0.18 * out;
        segs[i].rotation.x = i ? -0.06 : 0.2;
      }
      jaw.rotation.x = 0.1 + Math.max(0, Math.sin(t * 1.3)) * 0.35; // morays breathe through open mouths
    },
  };
  return self;
}

function garden(w: World, x: number, z: number, rng: RNG) {
  const n = rng.int(7, 14);
  const col = rng.pick([0xe8e0d0, 0xd8b850, 0xa8a090]);
  const spot = rng.pick([0x2a2a2a, 0xe08040, 0x6a6a6a]);
  const holes: { x: number; z: number }[] = [];
  const burrows = afterBuild(w, () => {
    const c = w.ground!.ctx;
    c.fillStyle = 'rgba(40,36,30,0.8)';
    for (const h of holes) c.fillRect(Math.round(w.ground!.tx(h.x)) - 1, Math.round(w.ground!.ty(h.z)) - 1, 3, 2);
  });
  const eel: { g: THREE.Group; s: THREE.Group[]; ph: number; out: number; lag: number }[] = [];
  for (let i = 0; i < n; i++) {
    const ex = x + rng.range(-2.2, 2.2);
    const ez = z + rng.range(-2.2, 2.2);
    holes.push({ x: ex, z: ez });
    const g = new THREE.Group();
    const s: THREE.Group[] = [];
    let parent: THREE.Object3D = g;
    for (let k = 0; k < 4; k++) {
      const p = pivot(parent, 0, k ? 0.3 : 0, 0);
      box(0.16, 0.32, 0.16, k === 3 ? spot : col, 0, 0, 0, p);
      s.push(p);
      parent = p;
    }
    eyes(s[3], 0.05, 0.22, 0.05, 0.05);
    w.scene.add(g);
    w.cam.place(g, ex, ez, 0);
    g.rotation.y = rng.range(0, 6);
    eel.push({ g, s, ph: rng.range(0, 6), out: 1, lag: rng.range(0, 3) });
  }
  let fright = rng.range(60, 120); // a long calm, unless something big swims close
  let calm = 0;
  let look = 0;
  const self: Activity = {
    update(dt: number, t: number) {
      burrows();
      look -= dt;
      if (look <= 0) {
        look = 0.4;
        if (calm > 6 && sea(w).nearest(x, z, 4, 'big diver moray')) fright = 0;
      }
      if (self.ending) {
        calm = 0; // everyone ducks into their burrows
        fright = 99;
        if (eel.every((e) => e.out < 0.05)) self.done = true;
      }
      fright -= dt;
      if (fright <= 0) {
        // Something startles them: everyone ducks, then they come back one by one.
        fright = rng.range(25, 60);
        calm = 0;
        w.sound('puff', x, z);
      }
      calm += dt;
      for (const e of eel) {
        const want = calm < 1 ? 0 : smoothstep(2 + e.lag * 2, 4 + e.lag * 2, calm);
        e.out += (want - e.out) * Math.min(1, dt * (want < e.out ? 6 : 0.8));
        e.g.scale.y = Math.max(0.01, e.out);
        // They lean into the current and sway, heads bent like question marks.
        for (let k = 1; k < 4; k++) {
          e.s[k].rotation.x = Math.sin(t * 0.9 + e.ph + k * 0.6) * 0.12 + (k === 3 ? 0.6 : 0.1);
        }
      }
    },
  };
  return self;
}

export const CRAWLERS: ActivityDef[] = [crab, hermit, starfish, flatfish, onRock(octopus, 'den'), eels];
