// Small reef moments that stay in one place: clownfish in their anemone,
// seahorses in a seagrass patch, a cleaning station, a bubbling vent, and
// (rarely) a treasure chest that sighs open.
import * as THREE from 'three';
import { RNG, smoothstep } from '../../engine/rng';
import { canFly } from '../../engine/actors';
import type { Activity, ActivityDef } from '../../engine/world';
import { box, pivot, eyes, fish, near, prop, propParts, afterBuild, Swim } from './bits';
import { sea } from './fx';
import { anemone, reefRock } from './seabed';

// ---- Clownfish weaving in and out of their anemone ---------------------------------------

export const clownfish: ActivityDef = {
  id: 'clownfish',
  radius: 2,
  weight: 1.2,
  at: (w, rng) => near(w, rng, 'reef', 2, 0.9) ?? w.spot(2, rng),
  spawn(w, x, z, rng) {
    const big = rng.range(1.4, 2);
    const hue = rng.pick([0xc070d0, 0x70d0a0, 0xe0a070, 0xd8d070, 0xe07070]);
    // The anemone goes in the swaying scenery: tentacles bend with the current.
    const ax = [[x, z, big], [x + 0.5, z - 0.4, big * 0.8]];
    propParts(w, (p, i) => anemone(p, rng, ax[i][0], 0, ax[i][1], hue, ax[i][2]), 1, 2);
    w.block(x, z, 1.2);
    const kind = rng.pick(['clown', 'clown', 'maroon', 'damsel']);
    const look =
      kind === 'clown' ? { color: 0xf07a20, stripes: [0.3, 0, -0.3], stripe: 0xffffff, fin: 0x2a1a1a }
      : kind === 'maroon' ? { color: 0x9a2a2a, stripes: [0.25, -0.2], stripe: 0xf0e0c0, fin: 0x6a1a1a }
      : { color: 0x3a5ad0, stripes: [], fin: 0xf0d040 };
    const fishes = Array.from({ length: rng.int(2, 3) }, (_, i) => {
      const { g, tail } = fish({ len: 0.42 - i * 0.06, h: 0.24, w: 0.12, ...look });
      g.scale.setScalar(2.3);
      w.scene.add(g);
      canFly(g, { speed: 2.5 });
      return { g, tail, u: rng.range(0, 6), r: rng.range(0.6, 1.3), sp: rng.range(0.5, 0.8) * (rng.chance(0.5) ? 1 : -1) };
    });
    let clock = 0;
    const self: Activity = {
      update(dt, t) {
        if (self.ending) self.done = true;
        clock += dt;
        for (const f of fishes) {
          // A figure-of-eight that dips into the tentacles: two sines at 1:2.
          // The phase is integrated, so after the fish have swum in they carry on from where they are.
          f.u += dt * f.sp;
          const u = f.u;
          const px = x + Math.sin(u) * f.r * 1.4;
          const pz = z + Math.sin(u * 2) * f.r * 0.6;
          const py = 0.55 + Math.sin(u * 2 + 1) * 0.3 + (Math.sin(clock * 0.13 + f.u * 0.1) > 0.7 ? -0.3 : 0);
          w.cam.place(f.g, px, pz, py);
          const dx = Math.cos(u) * f.sp;
          const dz = Math.cos(u * 2) * 2 * f.sp * 0.43;
          f.g.rotation.y = Math.atan2(dx, dz);
          f.tail.rotation.y = Math.sin(t * 10 + f.r * 9) * 0.5;
        }
      },
    };
    return self;
  },
};

// ---- Seahorses bobbing among seagrass ------------------------------------------------------

function makeSeahorse(rng: RNG): THREE.Group {
  const col = rng.pick([0xe8b040, 0xe07040, 0xd88aa0, 0x8a6a4a, 0xd8d0a0]);
  const g = new THREE.Group();
  // An S-curve of boxes: snout, head, chest, belly, then a curled tail.
  box(0.08, 0.08, 0.22, col, 0, 0.98, 0.16, g); // snout
  box(0.16, 0.18, 0.18, col, 0, 0.9, 0, g); // head
  box(0.08, 0.1, 0.08, col, 0, 1.06, -0.04, g); // coronet
  box(0.2, 0.3, 0.22, col, 0, 0.6, 0.04, g); // chest
  box(0.18, 0.24, 0.2, col, 0, 0.38, 0.0, g); // belly
  box(0.12, 0.18, 0.12, col, 0, 0.22, -0.08, g);
  box(0.08, 0.1, 0.16, col, 0, 0.1, -0.02, g); // the tail curling forward
  box(0.06, 0.06, 0.08, col, 0, 0.12, 0.08, g);
  box(0.03, 0.16, 0.12, new THREE.Color(col).multiplyScalar(1.2).getHex(), 0, 0.5, -0.12, g); // dorsal fin
  eyes(g, 0.09, 0.92, 0.04, 0.05);
  return g;
}

export const seahorses: ActivityDef = {
  id: 'seahorses',
  radius: 2.5,
  weight: 1,
  at: (w, rng) => near(w, rng, 'meadow', 2, 0.5) ?? w.spot(2.5, rng),
  spawn(w, x, z, rng) {
    // Their own little patch of tall seagrass to hold on to.
    const blades: { x: number; z: number }[] = [];
    propParts(w, (p) => {
      for (let i = 0; i < 10; i++) {
        const a = rng.range(0, 6.28);
        const d = Math.sqrt(rng.next()) * 2.2;
        const bx = x + Math.cos(a) * d;
        const bz = z + Math.sin(a) * d * 0.7;
        blades.push({ x: bx, z: bz });
        p.add(BLADE, new THREE.Color().setHSL(rng.range(0.22, 0.3), 0.45, rng.range(0.28, 0.38)), bx, -0.05, bz, rng.range(-0.2, 0.2), rng.range(0, 3), rng.range(-0.2, 0.2), 0.13, rng.range(1.2, 2.2), 0.05);
      }
    }, 0.6, 6); // six clumps, grown one after another
    const horses = Array.from({ length: rng.int(1, 3) }, () => {
      const g = makeSeahorse(rng);
      g.scale.setScalar(rng.range(1.8, 2.2));
      const b = rng.pick(blades);
      const sw = new Swim(w, g, b.x, 0.3, b.z, 0.15, 0.8);
      canFly(g, { speed: 1.0 });
      return { g, sw, ph: rng.range(0, 6), wait: rng.range(5, 30) };
    });
    const self: Activity = {
      update(dt, t) {
        if (self.ending) self.done = true;
        for (const h of horses) {
          h.wait -= dt;
          if (h.wait <= 0) {
            // Drift upright to another blade, slowly, fins a blur we can't see.
            const b = rng.pick(blades);
            h.sw.goTo(b.x, rng.range(0.2, 0.7), b.z);
            h.wait = rng.range(20, 50);
          }
          h.sw.update(dt);
          h.g.position.y += Math.sin(t * 0.9 + h.ph) * 0.12; // the bob
          h.g.rotation.z = Math.sin(t * 0.7 + h.ph) * 0.12;
          h.g.rotation.x = Math.sin(t * 0.5 + h.ph) * 0.08;
        }
      },
    };
    return self;
  },
};
const BLADE = new THREE.BoxGeometry(1, 1, 1, 1, 3, 1).translate(0, 0.5, 0);

// ---- A cleaning station: shrimp hop over a patient grouper -----------------------------------

export const cleaning: ActivityDef = {
  id: 'cleaning',
  radius: 2.5,
  weight: 0.9,
  spawn(w, x, z, rng) {
    prop(w, reefRock(rng.fork(), w.noise, 1.4), x, -0.2, z, rng.range(0, 6));
    w.block(x, z, 1.4);
    const col = rng.pick([0x8a6a4a, 0x6a6a5a, 0xa05a3a, 0x5a4a6a]);
    const { g, tail } = fish({ len: 1.8, h: 0.7, w: 0.5, color: col, fin: new THREE.Color(col).multiplyScalar(0.7).getHex() });
    const jaw = pivot(g, 0, -0.2, 1.05);
    box(0.4, 0.12, 0.3, col, 0, -0.12, -0.1, jaw);
    for (let i = 0; i < 6; i++) box(0.08, 0.02, 0.08, new THREE.Color(col).multiplyScalar(1.4).getHex(), rng.range(-0.26, 0.26), 0.34, rng.range(-0.7, 0.6), g).castShadow = false;
    const yaw = rng.range(0, 6.28);
    const station = { x: x + Math.sin(yaw) * 2, z: z + Math.cos(yaw) * 2 };
    // "Away" is truly away: far enough along its heading to be off screen.
    const away = { x: x + Math.sin(yaw) * 12, z: z + Math.cos(yaw) * 12 };
    for (let d = 8; d < 90; d += 4) {
      away.x = x + Math.sin(yaw) * d;
      away.z = z + Math.cos(yaw) * d;
      if (!w.cam.sees(away.x, away.z, 6)) break;
    }
    let visits = 0;
    const sw = new Swim(w, g, away.x, 1.2, away.z, 0.8, 0.6);
    canFly(g, { speed: 1.5 });
    sea(w).watch(g, 'big');
    // Cleaner shrimp: red and white, long white feelers.
    const shrimp = Array.from({ length: rng.int(2, 3) }, () => {
      const s = new THREE.Group();
      s.scale.setScalar(2.2);
      box(0.1, 0.1, 0.36, 0xd83a3a, 0, 0, 0, s);
      box(0.11, 0.11, 0.06, 0xffffff, 0, 0, 0.05, s).castShadow = false;
      box(0.02, 0.02, 0.4, 0xffffff, 0.04, 0.08, 0.3, s).castShadow = false;
      box(0.02, 0.02, 0.4, 0xffffff, -0.04, 0.08, 0.3, s).castShadow = false;
      w.scene.add(s);
      return { s, from: new THREE.Vector3(x, 0.9, z), to: new THREE.Vector3(x, 0.9, z), u: 1, on: rng.range(-0.6, 0.6) };
    });
    let state: 'away' | 'in' | 'clean' | 'out' = 'in';
    let timer = 0;
    sw.goTo(station.x, 1.1, station.z);
    const tmp = new THREE.Vector3();
    const self: Activity = {
      update(dt, t) {
        if (self.ending) {
          if (state === 'clean') timer = Math.min(timer, 0.5);
          if (state === 'away') self.done = true;
        }
        tail.rotation.y = Math.sin(t * (state === 'clean' ? 1.5 : 4)) * 0.3;
        timer -= dt;
        if (state === 'in' || state === 'out') {
          if (!sw.update(dt)) {
            if (state === 'in') {
              state = 'clean';
              timer = rng.range(20, 40);
            } else {
              state = 'away';
              timer = rng.range(20, 50);
              // It has swum off for good once it's been enough times (or the station is closing).
              if (self.ending || ++visits >= 3) self.done = true;
            }
          }
        } else if (state === 'clean') {
          // Hold still, mouth open, while the shrimp work.
          jaw.rotation.x = 0.3 + Math.sin(t * 0.7) * 0.1;
          g.position.y = 1.1 + Math.sin(t * 0.5) * 0.05;
          if (timer <= 0) {
            state = 'out';
            jaw.rotation.x = 0;
            sw.goTo(away.x, 1.4, away.z);
          }
        } else if (timer <= 0) {
          state = 'in';
          sw.goTo(station.x, 1.1, station.z);
        }
        for (const s of shrimp) {
          s.u = Math.min(1, s.u + dt * 1.2);
          if (s.u >= 1 && rng.chance(dt * 0.7)) {
            // Hop: to a point on the fish when it's here, otherwise around the rock.
            s.from.copy(s.s.position);
            s.u = 0;
            if (state === 'clean') {
              tmp.set(rng.range(-0.25, 0.25), 0.36, rng.range(-0.8, 0.9)).applyAxisAngle(UP, sw.yaw);
              s.to.set(sw.x + tmp.x, 1.1 + tmp.y, sw.z + tmp.z);
            } else {
              const a = rng.range(0, 6.28);
              s.to.set(x + Math.cos(a) * 1.1, rng.range(0.6, 1.1), z + Math.sin(a) * 1.1);
            }
          }
          tmp.lerpVectors(s.from, s.to, smoothstep(0, 1, s.u));
          tmp.y += Math.sin(s.u * Math.PI) * 0.3;
          w.cam.place(s.s, tmp.x, tmp.z, tmp.y);
          s.s.rotation.y = sw.yaw + s.on + Math.sin(t * 3 + s.on) * 0.3;
        }
      },
    };
    return self;
  },
};
const UP = new THREE.Vector3(0, 1, 0);

// ---- A bubbling vent with tube worms ----------------------------------------------------------

export const vent: ActivityDef = {
  id: 'vent',
  radius: 1.5,
  weight: 0.6,
  spawn(w, x, z, rng) {
    prop(w, reefRock(rng.fork(), w.noise, 0.9), x, -0.35, z, rng.range(0, 6));
    // Tube worms: white tubes with red feathery tops that sway.
    propParts(w, (p) => {
      const a = rng.range(0, 6.28);
      const d = rng.range(0.9, 1.5);
      const h = rng.range(0.4, 0.9);
      p.add(TUBE, 0xe8e0d0, x + Math.cos(a) * d, 0, z + Math.sin(a) * d, 0, 0, 0, 0.08, h, 0.08);
      p.add(TUBE, rng.pick([0xd83a3a, 0xe86a3a]), x + Math.cos(a) * d, h, z + Math.sin(a) * d, 0, 0, 0, 0.14, 0.12, 0.14);
    }, 1, rng.int(4, 9)); // one worm at a time
    // A pale crust of minerals, laid once the vent is up.
    const crust = afterBuild(w, () => {
      const c = w.ground!.ctx;
      c.fillStyle = 'rgba(240,236,220,0.5)';
      c.beginPath();
      c.ellipse(w.ground!.tx(x), w.ground!.ty(z), 14, 10, 0, 0, Math.PI * 2);
      c.fill();
    });
    w.block(x, z, 1);
    const s = sea(w);
    let burst = rng.range(1, 5);
    let gap = 0;
    const self: Activity = {
      update(dt) {
        crust();
        if (self.ending && burst > 0) self.done = true; // between bursts
        burst -= dt;
        if (burst <= 0) {
          // A burst: a dozen bubbles over a second or two, then quiet.
          gap -= dt;
          if (gap <= 0) {
            gap = rng.range(0.06, 0.25);
            s.bubbles.emit(x + rng.range(-0.15, 0.15), 0.6, z + rng.range(-0.15, 0.15), rng.range(1.6, 2.6));
          }
          if (burst < -rng.range(1, 2.5)) {
            burst = rng.range(3, 9);
            w.sound('bubble', x, z);
          }
        }
      },
    };
    return self;
  },
};
const TUBE = new THREE.CylinderGeometry(1, 1, 1, 5).translate(0, 0.5, 0);

// ---- A treasure chest: rare. Its lid creaks open, out sighs a cloud of bubbles ----------------

export const chest: ActivityDef = {
  id: 'chest',
  radius: 1.5,
  weight: 0.3,
  spawn(w, x, z, rng) {
    const c = sea(w).chunk(w);
    const wood = rng.pick([0x6a4a2a, 0x5a3a2a, 0x7a5a3a]);
    const g = new THREE.Group();
    box(1.4, 0.7, 0.9, wood, 0, -0.25, 0, g);
    for (const bx of [-0.5, 0.5]) box(0.1, 0.72, 0.92, 0xb89040, bx, -0.25, 0, g);
    box(0.5, 0.1, 0.6, c.glows.add(0xffd060, 0.7), 0, 0.42, 0, g).castShadow = false; // the gold inside
    const lid = pivot(g, 0, 0.45, -0.45);
    box(1.42, 0.3, 0.92, wood, 0, 0, 0.46, lid);
    box(0.1, 0.32, 0.94, 0xb89040, -0.5, 0, 0.46, lid);
    box(0.1, 0.32, 0.94, 0xb89040, 0.5, 0, 0.46, lid);
    g.rotation.set(rng.range(-0.15, 0.15), rng.range(0, 6.28), rng.range(-0.15, 0.15));
    w.scene.add(g);
    w.cam.place(g, x, z, 0);
    w.block(x, z, 1);
    const s = sea(w);
    let open = 0;
    let goal = 0;
    let wait = rng.range(30, 60);
    let sighed = false;
    let look = 0;
    let opened = false;
    const self: Activity = {
      update(dt) {
        if (self.ending) {
          goal = 0; // close the lid, slowly
          wait = 99;
          if (open <= 0) self.done = true;
        }
        // It opens once: when a diver (or something big) comes close, otherwise after a long while;
        // it stays open a little, then the lid closes for good and the scene is over.
        look -= dt;
        if (!goal && !opened && look <= 0) {
          look = 0.5;
          if (s.nearest(x, z, 5, 'diver big moray')) wait = Math.min(wait, 2);
        }
        wait -= dt;
        if (wait <= 0 && !self.ending) {
          if (!goal && !opened) {
            goal = 1;
            opened = true;
            wait = rng.range(12, 20);
            sighed = false;
          } else if (goal) {
            goal = 0;
            wait = 99;
          }
        }
        if (opened && !goal && open <= 0) self.done = true;
        // Slow: about eight seconds to open.
        open += Math.sign(goal - open) * Math.min(Math.abs(goal - open), dt / 8);
        lid.rotation.x = -smoothstep(0, 1, open) * 1.6;
        if (open > 0.4 && goal && !sighed) {
          sighed = true;
          w.sound('bubble', x, z);
          if (rng.chance(0.5)) w.sound('chime', x, z);
        }
        if (sighed && goal && open < 1 && rng.chance(dt * 12)) s.bubbles.emit(x + rng.range(-0.4, 0.4), 0.6, z + rng.range(-0.3, 0.3), rng.range(1.5, 2.5));
      },
    };
    return self;
  },
};

export const REEF: ActivityDef[] = [clownfish, seahorses, cleaning, vent, chest];
