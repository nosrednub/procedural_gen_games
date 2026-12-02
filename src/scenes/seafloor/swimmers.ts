// Things that swim above the sand: a school of fish (boids), a turtle, a
// stingray, a pufferfish, jellyfish and, rarely, a diver with a camera. Their
// shadows on the sand matter as much as they do: everything here casts one.
import * as THREE from 'three';
import { smoothstep, clamp } from '../../engine/rng';
import { makeFigure, canFly } from '../../engine/actors';
import type { Activity, ActivityDef } from '../../engine/world';
import { box, pivot, eyes, Swim, Arrival, around, restSpot } from './bits';
import { sea, Parts } from './fx';
import { wetVcol } from './water';

// ---- A school of fish: boids ---------------------------------------------------------------
// Each fish follows three local rules (Craig Reynolds, 1986): steer away from
// neighbours that are too close (separation), match their heading
// (alignment), and drift towards their centre (cohesion). Add a slow pull
// towards a wandering goal and the whole school flows like one animal.
// All fish are one InstancedMesh: one draw call however many there are.

const SCHOOLS: { body: number; tail: number; stripe?: number }[] = [
  { body: 0x3a6ad8, tail: 0xf0d040 }, // blue tang
  { body: 0xf0d040, tail: 0xf0d040, stripe: 0x3a3a3a }, // yellow, dark stripe
  { body: 0xc8d0d8, tail: 0x8898a8 }, // silversides
  { body: 0x50c0a0, tail: 0x3a9a80 }, // green chromis
  { body: 0xe87a5a, tail: 0xf0a070 }, // anthias
  { body: 0x7a8ad8, tail: 0xd8d8f0, stripe: 0xe8e8f0 }, // banded
];

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler(0, 0, 0, 'YXZ');
const _p = new THREE.Vector3();
const _s = new THREE.Vector3(1, 1, 1);

export const school: ActivityDef = {
  id: 'school',
  radius: 1,
  weight: 2,
  // Schools hang over a reef when there is one.
  at: (w, rng) => (w.places.reef ? { x: w.places.reef.x, z: w.places.reef.z } : w.spot(1, rng)),
  spawn(w, x, z, rng) {
    const look = rng.pick(SCHOOLS);
    const size = rng.range(1.1, 1.6);
    const p = new Parts();
    p.box(0.16, 0.2, 0.5, look.body, 0, -0.1, 0);
    p.box(0.12, 0.14, 0.14, look.body, 0, -0.07, 0.3);
    p.box(0.04, 0.24, 0.2, look.tail, 0, -0.12, -0.32);
    if (look.stripe) p.box(0.17, 0.21, 0.08, look.stripe, 0, -0.105, 0.05);
    const geo = p.build()!;
    const mesh = new THREE.InstancedMesh(geo, wetVcol(0), 60);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    // The mesh sits at home and fish matrices are relative to it, so if the
    // crowd manager sends the school away it swims off from the right place.
    mesh.position.set(x, 0, z);
    w.scene.add(mesh);
    canFly(mesh, { speed: 2.5 });
    const s = sea(w);
    const n = s.takeFish(rng.int(18, 45), () => !!mesh.parent?.parent?.parent);
    mesh.count = n;
    const P = new Float32Array(n * 3);
    const V = new Float32Array(n * 3);
    const tint = new THREE.Color();
    for (let i = 0; i < n; i++) {
      // Start scattered, so the school visibly gathers.
      P.set([x + rng.range(-8, 8), rng.range(1.5, 5), z + rng.range(-8, 8)], i * 3);
      V.set([rng.range(-1, 1), 0, rng.range(-1, 1)], i * 3);
      mesh.setColorAt(i, tint.setScalar(rng.range(0.85, 1.1)));
    }
    const speed = rng.range(2, 3.2);
    const ph = rng.range(0, 6);
    const R = rng.range(6, 11);
    const yMid = rng.range(2.6, 4.2);
    let scare = 0;
    let gathered = false;
    let nextScare = rng.range(30, 80);
    const self: Activity = {
      update(dt, t) {
        if (self.ending) self.done = true; // the school simply swims off
        if (!w.cam.sees(x, z, R + 15)) return; // nobody watching: save the work
        // The goal wanders on a slow Lissajous loop around home.
        const gx = x + Math.sin(t * 0.07 + ph) * R;
        const gz = z + Math.sin(t * 0.11 + ph * 2) * R * 0.7;
        const gy = yMid + Math.sin(t * 0.2) * 0.8;
        nextScare -= dt;
        if (nextScare <= 0) {
          scare = 2.5; // something startles them: they burst apart
          nextScare = rng.range(40, 90);
          gathered = false;
          w.sound('swish', x, z);
        }
        scare = Math.max(0, scare - dt);
        const sep = scare > 0 ? 4 : 1;
        let spread = 0;
        let cx = 0;
        let cz = 0;
        for (let i = 0; i < n; i++) {
          const a = i * 3;
          let sx = 0, sy = 0, sz = 0, ax = 0, az = 0, mx = 0, my = 0, mz = 0, k = 0;
          for (let j = 0; j < n; j++) {
            if (j === i) continue;
            const b = j * 3;
            const dx = P[b] - P[a];
            const dy = P[b + 1] - P[a + 1];
            const dz = P[b + 2] - P[a + 2];
            const d2 = dx * dx + dy * dy + dz * dz;
            if (d2 > 6) continue;
            k++;
            ax += V[b];
            az += V[b + 2];
            mx += dx;
            my += dy;
            mz += dz;
            if (d2 < 0.36) {
              sx -= dx / (d2 + 0.05);
              sy -= dy / (d2 + 0.05);
              sz -= dz / (d2 + 0.05);
            }
          }
          let fx = (gx - P[a]) * 0.08 + sx * 0.25 * sep;
          let fy = (gy - P[a + 1]) * 0.3 + sy * 0.1;
          let fz = (gz - P[a + 2]) * 0.08 + sz * 0.25 * sep;
          if (k) {
            fx += (ax / k - V[a]) * 0.9 + (mx / k) * 0.4;
            fz += (az / k - V[a + 2]) * 0.9 + (mz / k) * 0.4;
            fy += (my / k) * 0.2;
          }
          V[a] += fx * dt * 2;
          V[a + 1] += fy * dt * 2;
          V[a + 2] += fz * dt * 2;
          // Clamp to cruising speed (faster while scared), and keep it level-ish.
          const top = speed * (scare > 0 ? 1.8 : 1);
          const v = Math.hypot(V[a], V[a + 1], V[a + 2]);
          if (v > top) {
            V[a] *= top / v;
            V[a + 1] *= top / v;
            V[a + 2] *= top / v;
          }
          V[a + 1] *= 0.95;
          P[a] += V[a] * dt;
          P[a + 1] = clamp(P[a + 1] + V[a + 1] * dt, 1.2, 6);
          P[a + 2] += V[a + 2] * dt;
          cx += P[a];
          cz += P[a + 2];
          // Snap to the pixel lattice like everything else, then face along velocity.
          w.cam.place(DUMMY, P[a], P[a + 2], P[a + 1]);
          _e.set(-Math.atan2(V[a + 1], Math.hypot(V[a], V[a + 2])) * 0.6, Math.atan2(V[a], V[a + 2]) + Math.sin(t * 9 + i) * 0.12, 0);
          mesh.setMatrixAt(i, _m.compose(_p.set(DUMMY.position.x - x, DUMMY.position.y, DUMMY.position.z - z), _q.setFromEuler(_e), _s.setScalar(size)));
        }
        mesh.instanceMatrix.needsUpdate = true;
        if (n) {
          cx /= n;
          cz /= n;
          for (let i = 0; i < n; i += 3) spread += Math.hypot(P[i * 3] - cx, P[i * 3 + 2] - cz);
          spread /= Math.ceil(n / 3);
          if (!gathered && spread < 2.2) {
            gathered = true;
            w.cue('gather', cx, cz);
          }
        }
        w.moved(n * speed * dt * 0.01);
      },
    };
    return self;
  },
};
const DUMMY = new THREE.Object3D();

// ---- Turtle: a slow loop through the area, sometimes a rest on the sand ---------------------

export const turtle: ActivityDef = {
  id: 'turtle',
  radius: 1,
  weight: 1.2,
  spawn(w, x, z, rng) {
    const g = new THREE.Group();
    const shell = rng.pick([0x6a5a2a, 0x5a6a3a, 0x7a5a3a]);
    const plate = new THREE.Color(shell).multiplyScalar(1.35).getHex();
    const skin = rng.pick([0x8a9a6a, 0x9a8a6a, 0x7a8a7a]);
    box(1.3, 0.3, 1.7, shell, 0, -0.1, 0, g);
    box(1.0, 0.22, 1.3, plate, 0, 0.18, 0, g);
    box(0.5, 0.06, 0.5, shell, 0, 0.4, 0.1, g);
    box(0.4, 0.3, 0.5, skin, 0, -0.05, 1.0, g); // head
    eyes(g, 0.2, 0.1, 1.15, 0.07);
    const flip: THREE.Group[] = [];
    for (const [s, zf, len] of [[-1, 0.5, 1.0], [1, 0.5, 1.0], [-1, -0.6, 0.5], [1, -0.6, 0.5]] as const) {
      const f = pivot(g, s * 0.6, 0, zf);
      box(len, 0.07, len * 0.4, skin, s * len * 0.5, -0.03, -len * 0.15, f);
      flip.push(f);
    }
    box(0.2, 0.1, 0.4, skin, 0, -0.05, -1.0, g); // tail
    g.scale.setScalar(rng.range(1.3, 1.6));
    const sw = new Swim(w, g, x, 3, z, rng.range(0.9, 1.3), 0.5);
    canFly(g, { speed: 1.2 });
    sea(w).watch(g, 'big');
    const arrive = new Arrival();
    let rest = 0;
    let lastRest = 0;
    let bed: { x: number; z: number } | null = null;
    const R = rng.range(10, 18);
    const next = () => {
      const p = around(w, rng, x, z, R);
      sw.goTo(p.x, rng.range(2.2, 4.2), p.z);
    };
    next();
    const self: Activity = {
      update(dt, t) {
        if (self.ending) {
          if (rest > 0) rest = Math.min(rest, 2);
          else self.done = true;
        }
        if (rest > 0) {
          rest -= dt;
          // Resting: on the sand, flippers still, head nodding at the seagrass.
          flip.forEach((f, i) => (f.rotation.z = (i % 2 ? -1 : 1) * 0.15));
          g.rotation.x = Math.sin(t * 0.6) * 0.03;
          if (rest <= 0) next();
          return;
        }
        // Front flippers beat together, slow and strong; back ones steer.
        const beat = Math.sin(t * 1.6);
        flip[0].rotation.z = 0.2 + beat * 0.6;
        flip[1].rotation.z = -0.2 - beat * 0.6;
        flip[2].rotation.z = 0.2 + Math.sin(t * 1.6 + 1) * 0.2;
        flip[3].rotation.z = -0.2 - Math.sin(t * 1.6 + 1) * 0.2;
        const moving = sw.update(dt);
        g.position.y += Math.sin(t * 1.6) * 0.04; // a rise on each stroke
        g.rotation.x = sw.pitch;
        if (arrive.check(w, sw.x, sw.z)) w.cue('arrive', sw.x, sw.z);
        if (!moving) {
          if (sw.ty < 1 && t - lastRest > 0) {
            rest = rng.range(15, 35);
            lastRest = t;
            sea(w).puffs.emit(sw.x, sw.z, 8, 1.2);
            w.sound('puff', sw.x, sw.z);
          } else if (rng.chance(0.25) && (bed = restSpot(w, rng))) {
            sw.goTo(bed.x, 0.35, bed.z); // dive down to rest in the seagrass (or against a rock), never on bare sand
          } else next();
        }
      },
    };
    return self;
  },
};

// ---- Stingray: glides low, settles into the sand in a puff, rests, lifts off -----------------

export const ray: ActivityDef = {
  id: 'ray',
  radius: 1,
  weight: 1.3,
  spawn(w, x, z, rng) {
    const kind = rng.pick(['sting', 'sting', 'spotted', 'eagle']);
    const top = kind === 'eagle' ? 0x2a2e3a : kind === 'spotted' ? 0xa08a5a : rng.pick([0x8a7a62, 0x7a6a5a, 0x9a8a6a]);
    const dot = kind === 'eagle' ? 0xe8e8f0 : kind === 'spotted' ? 0x4a8ad8 : 0x6a5a48;
    const g = new THREE.Group();
    const W = rng.range(1.6, 2.4) * (kind === 'eagle' ? 1.3 : 1);
    box(0.9, 0.22, 1.6, top, 0, -0.11, 0, g);
    box(0.5, 0.16, 0.4, top, 0, -0.08, 0.85, g);
    eyes(g, 0.16, 0.1, 0.55, 0.07);
    // Wings: three nested segments per side; a travelling sine down the chain
    // makes the ripple that rays swim with.
    const wings: THREE.Group[][] = [];
    for (const s of [-1, 1]) {
      const chain: THREE.Group[] = [];
      let parent: THREE.Object3D = g;
      for (let i = 0; i < 3; i++) {
        const seg = pivot(parent, i ? s * W * 0.22 : s * 0.45, 0, 0);
        const d = 1.4 - i * 0.4;
        box(W * 0.22, 0.1, d, top, (s * W * 0.22) / 2, -0.05, -i * 0.1, seg);
        if (i === 1) box(0.12, 0.02, 0.12, dot, (s * W * 0.22) / 2, 0.05, 0.1, seg).castShadow = false;
        chain.push(seg);
        parent = seg;
      }
      wings.push(chain);
    }
    box(0.08, 0.06, 2.4, top, 0, -0.03, -2.0, g); // the long tail
    const sw = new Swim(w, g, x, 1.4, z, rng.range(1.4, 2), 0.6);
    canFly(g, { speed: 1.6 });
    sea(w).watch(g, 'big');
    const arrive = new Arrival();
    const s = sea(w);
    let state: 'glide' | 'down' | 'rest' = 'glide';
    let timer = rng.range(10, 25);
    let rx = 0;
    let rz = 0;
    const next = () => {
      const p = around(w, rng, x, z, 14);
      sw.goTo(p.x, kind === 'eagle' ? rng.range(2.5, 4) : rng.range(0.9, 1.8), p.z);
    };
    next();
    const self: Activity = {
      update(dt, t) {
        if (self.ending) {
          if (state === 'rest') timer = Math.min(timer, 1);
          else self.done = true;
        }
        const amp = state === 'rest' ? 0.04 : state === 'down' ? 0.5 : 0.28;
        for (let k = 0; k < 2; k++) {
          for (let i = 0; i < 3; i++) wings[k][i].rotation.z = (k ? -1 : 1) * Math.sin(t * 2.2 - i * 0.9) * amp;
        }
        if (state === 'rest') {
          timer -= dt;
          // Keep the dent pressed while resting; it heals after we leave.
          if (rng.chance(dt)) w.stamp(rx, rz, 0.55, 8);
          if (timer <= 0) {
            state = 'glide';
            timer = rng.range(15, 40);
            s.puffs.emit(rx, rz, 12, 1.4);
            w.sound('puff', rx, rz);
            next();
          }
          return;
        }
        if (arrive.check(w, sw.x, sw.z)) w.cue('arrive', sw.x, sw.z);
        timer -= dt;
        if (state === 'glide' && timer <= 0 && kind !== 'eagle') {
          // Pick a patch of sand and glide down onto it.
          state = 'down';
          const p = around(w, rng, sw.x, sw.z, 4);
          sw.goTo(p.x, 0.1, p.z);
        }
        const moving = sw.update(dt);
        g.rotation.x = sw.pitch * 0.5;
        if (!moving) {
          if (state === 'down') {
            state = 'rest';
            timer = rng.range(15, 45);
            rx = sw.x;
            rz = sw.z;
            s.puffs.emit(rx, rz, 14, 1.6);
            w.sound('puff', rx, rz);
            w.stamp(rx, rz, 0.55, 8);
          } else next();
        }
      },
    };
    return self;
  },
};

// ---- Pufferfish: potters about, and now and then slowly puffs up --------------------------

export const puffer: ActivityDef = {
  id: 'puffer',
  radius: 1,
  weight: 1,
  spawn(w, x, z, rng) {
    const col = rng.pick([0xd8c070, 0xe8e0d0, 0xa89a6a]);
    const spotC = rng.pick([0x3a3a2a, 0x6a5a3a, 0x2a2a3a]);
    const g = new THREE.Group();
    const body = pivot(g, 0, 0, 0);
    const pp = new Parts();
    pp.add(BLOB, col, 0, 0, 0, 0, 0, 0, 0.42, 0.36, 0.55);
    pp.add(BLOB, 0xf0ece0, 0, -0.14, 0.05, 0, 0, 0, 0.34, 0.22, 0.45); // pale belly
    for (let i = 0; i < 8; i++) {
      const a = rng.range(0, Math.PI * 2);
      pp.add(BLOB, spotC, Math.cos(a) * 0.36, rng.range(0, 0.3), Math.sin(a) * 0.4, 0, 0, 0, 0.06);
    }
    const blob = new THREE.Mesh(pp.build()!, wetVcol(0));
    blob.castShadow = true;
    body.add(blob);
    const spines = pivot(body);
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const b = box(0.03, 0.18, 0.03, spotC, 0, 0.38, 0, pivot(spines, 0, 0, 0));
      b.parent!.rotation.set(Math.sin(a) * 1.2, 0, Math.cos(a) * 1.2);
    }
    eyes(body, 0.26, 0.12, 0.38, 0.08);
    const tail = pivot(g, 0, 0, -0.5);
    box(0.04, 0.3, 0.3, col, 0, -0.15, -0.15, tail);
    const fins = [pivot(g, -0.4, 0, 0.1), pivot(g, 0.4, 0, 0.1)];
    fins.forEach((f, i) => box(0.2, 0.04, 0.16, col, (i ? 1 : -1) * 0.1, 0, 0, f));
    const sw = new Swim(w, g, x, 1.4, z, 0.5, 1.2);
    canFly(g, { speed: 1.2 });
    let puff = 0; // 0 normal .. 1 fully puffed
    let phase: 'swim' | 'up' | 'hold' | 'down' = 'swim';
    let timer = rng.range(8, 20); // calm-down time before it can be startled again
    let look = 0;
    const s = sea(w);
    const next = () => {
      const p = around(w, rng, x, z, 4);
      sw.goTo(p.x, rng.range(0.8, 2.2), p.z);
    };
    next();
    const self: Activity = {
      update(dt, t) {
        if (self.ending) {
          if (phase === 'swim') self.done = true;
          else if (phase === 'hold') timer = Math.min(timer, 0.5);
        }
        timer -= dt;
        look -= dt;
        fins.forEach((f, i) => (f.rotation.y = Math.sin(t * 9 + i * 3) * 0.6));
        if (phase === 'swim') {
          tail.rotation.y = Math.sin(t * 4) * 0.4;
          if (!sw.update(dt)) next();
          // It puffs when something big (a ray, a turtle, a diver, a moray) comes close.
          if (look <= 0) {
            look = 0.3;
            if (timer <= 0 && s.nearest(sw.x, sw.z, 3.6, 'big diver moray', g)) {
              phase = 'up';
              w.sound('puff', sw.x, sw.z);
            }
          }
        } else if (phase === 'up') {
          puff = Math.min(1, puff + dt / 1.5);
          sw.y += dt * 0.1;
          if (puff >= 1) {
            phase = 'hold';
            timer = rng.range(5, 9);
          }
        } else if (phase === 'hold') {
          sw.y += Math.sin(t) * dt * 0.05;
          if (timer <= 0) phase = 'down';
        } else {
          puff = Math.max(0, puff - dt / 4);
          if (rng.chance(dt * 3)) s.bubbles.emit(sw.x, sw.y + 0.3, sw.z, 1.5);
          if (puff <= 0) {
            phase = 'swim';
            timer = rng.range(12, 30);
          }
        }
        // Puffing up: a near-sphere twice the size, spines standing out.
        const k = smoothstep(0, 1, puff);
        body.scale.set(1 + k * 0.9, 1 + k * 1.1, 1 + k * 0.5);
        spines.scale.setScalar(Math.max(0.001, k));
        sw.place();
        g.position.y += Math.sin(t * 1.5) * 0.04;
      },
    };
    return self;
  },
};
const BLOB = new THREE.IcosahedronGeometry(1, 1);

// ---- Jellyfish: pulsing bells that drift with the current and glow at night --------------

export const jellies: ActivityDef = {
  id: 'jellies',
  radius: 1,
  weight: 1.5,
  spawn(w, x, z, rng) {
    const c = sea(w).chunk(w);
    const hue = rng.pick([0x80e0ff, 0xff90d0, 0xb090ff, 0x90ffd0]);
    const n = rng.int(2, 4);
    const bellMat = c.glows.add(hue, 0.5);
    const coreMat = c.glows.add(0xffffff, 0.35);
    const armMat = c.glows.add(new THREE.Color(hue).multiplyScalar(0.7).getHex(), 0.35);
    const js: { g: THREE.Group; bell: THREE.Group; arms: THREE.Group[]; x: number; y: number; z: number; ph: number; sz: number; ty: number }[] = [];
    for (let i = 0; i < n; i++) {
      const g = new THREE.Group();
      const bell = pivot(g);
      const sz = rng.range(1.2, 1.9);
      const m = new THREE.Mesh(BELL, bellMat);
      bell.add(m);
      const core = new THREE.Mesh(BELL, coreMat);
      core.scale.setScalar(0.45);
      core.position.y = 0.05;
      bell.add(core);
      const arms: THREE.Group[] = [];
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2;
        const arm = pivot(g, Math.cos(a) * 0.3, 0, Math.sin(a) * 0.3);
        const len = rng.range(0.8, 1.6);
        const b = new THREE.Mesh(BOX, armMat);
        b.scale.set(0.05, len, 0.05);
        b.position.y = -len / 2;
        arm.add(b);
        arms.push(arm);
      }
      g.scale.setScalar(sz);
      g.traverse((o) => ((o as THREE.Mesh).castShadow = true));
      w.scene.add(g);
      canFly(g, { speed: 0.8 });
      js.push({ g, bell, arms, x: x + rng.range(-3, 3), y: rng.range(3, 7), z: z + rng.range(-3, 3), ph: rng.range(0, 6), sz, ty: 4 });
    }
    // One soft light rides with the first jelly (lit from the shared pool at night).
    const lamp = c.lamp(x, 3, z, 7, 10, hue);
    const cur = sea(w).current;
    const self: Activity = {
      update(dt, t) {
        if (self.ending) self.done = true;
        for (const j of js) {
          // A pulse: the bell squeezes quickly, then relaxes slowly; each squeeze lifts it.
          const u = ((t * 0.45 + j.ph) % 1 + 1) % 1;
          const sq = u < 0.25 ? Math.sin((u / 0.25) * Math.PI * 0.5) : 1 - smoothstep(0.25, 1, u);
          j.bell.scale.set(1 - sq * 0.22, 1 + sq * 0.1, 1 - sq * 0.22);
          // Each squeeze lifts it, between squeezes it sinks; they hold a slowly wandering depth instead of rising to the surface.
          j.ty = 4.2 + Math.sin(t * 0.03 + j.ph) * 1.6;
          j.y += ((u < 0.25 ? 0.9 : -0.3) + (j.ty - j.y) * 0.12 - 0.04) * dt;
          j.y = clamp(j.y, 2, 8);
          j.arms.forEach((a, k) => (a.rotation.x = Math.sin(t * 1.3 + k + j.ph) * 0.2 + sq * 0.3 * (k % 2 ? 1 : -1)));
          // Drift with the current, but a gentle tether keeps them near home.
          j.x += (cur.x * 0.6 + (x - j.x) * 0.02) * dt;
          j.z += (cur.y * 0.6 + (z - j.z) * 0.02) * dt;
          w.cam.place(j.g, j.x, j.z, j.y);
        }
        lamp.x = js[0].x;
        lamp.y = js[0].y;
        lamp.z = js[0].z;
      },
    };
    return self;
  },
};
const BELL = new THREE.SphereGeometry(0.5, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2);
const BOX = new THREE.BoxGeometry(1, 1, 1);

// ---- Diver: rare. Swims through, hovers to take a photo, breathes out bubbles ---------------

export const diver: ActivityDef = {
  id: 'diver',
  radius: 1,
  weight: 0.25,
  spawn(w, x, z, rng) {
    const suit = rng.pick([0x1a1e2a, 0x2a2a3a, 0x1a3a4a]);
    const trim = rng.pick([0xe0c030, 0xd84a3a, 0x3ab0d0, 0xe07ab0]);
    // A person (the engine's figure) lying flat: the figure stands up inside a
    // pivot that is tipped forward a quarter turn.
    const fig = makeFigure(rng, { coat: suit, legs: suit, hatStyle: 'hood', scarf: trim });
    const g = new THREE.Group();
    const lie = pivot(g, 0, 0, -1.2);
    lie.rotation.x = Math.PI / 2;
    lie.add(fig.group);
    fig.group.userData.leave = undefined; // the whole diver swims away instead
    box(0.5, 0.18, 0.08, 0x9ad8f0, 0, 1.2, 0.26, fig.torso).castShadow = false; // mask
    box(0.42, 0.85, 0.38, trim, 0, 0.1, -0.4, fig.torso); // tank
    for (const leg of [fig.legL, fig.legR]) box(0.34, 0.6, 0.08, trim, 0, -1.35, 0.05, leg); // fins
    box(0.3, 0.2, 0.2, 0x2a2a2a, 0, -0.85, 0.1, fig.armR); // the camera
    const flash = box(0.12, 0.12, 0.06, sea(w).chunk(w).glows.add(0xffffff, 1), 0, -0.82, 0.22, fig.armR);
    flash.visible = false;
    const sw = new Swim(w, g, x, 3.2, z, 1.1, 0.5);
    canFly(g, { speed: 1.8 });
    const arrive = new Arrival();
    const s = sea(w);
    s.watch(g, 'diver');
    let hover = 0;
    let shots = 0;
    let subject: THREE.Object3D | null = null;
    let breath = rng.range(0, 3);
    const next = () => {
      // Head for the nearest creature worth a picture; with none about, just swim on.
      subject = s.nearest(sw.x, sw.z, 20, 'big moray', g);
      if (subject) {
        const sx = subject.position.x - sw.x;
        const sz = subject.position.z - sw.z;
        const d = Math.max(0.1, Math.hypot(sx, sz));
        sw.goTo(subject.position.x - (sx / d) * 3.5, Math.max(1.8, Math.min(3.4, subject.position.y + 1.2)), subject.position.z - (sz / d) * 3.5);
      } else {
        const p = around(w, rng, x, z, 14);
        sw.goTo(p.x, rng.range(2.6, 3.6), p.z);
      }
    };
    next();
    const self: Activity = {
      update(dt, t) {
        if (self.ending) {
          hover = Math.min(hover, 0.5);
          if (hover <= 0) self.done = true;
        }
        // Breathe out every few seconds: a burst of bubbles from the regulator.
        breath -= dt;
        if (breath <= 0) {
          breath = rng.range(3, 5);
          for (let i = 0; i < 4; i++) s.bubbles.emit(sw.x + Math.sin(sw.yaw) * 0.3, sw.y + 0.4, sw.z + Math.cos(sw.yaw) * 0.3, 2 + i * 0.3);
          w.sound('bubble', sw.x, sw.z);
        }
        if (hover > 0) {
          hover -= dt;
          // Arms up holding the camera; a flash now and then; slow fin sculling.
          fig.armL.rotation.x = fig.armR.rotation.x = -2.6;
          fig.legL.rotation.x = Math.sin(t * 1.5) * 0.15;
          fig.legR.rotation.x = -fig.legL.rotation.x;
          flash.visible = shots > 0 && ((hover * 3) % 2.5) < 0.12;
          if (flash.visible && shots > 0 && rng.chance(dt * 4)) {
            shots--;
            if (rng.chance(0.4)) w.sound('chime', sw.x, sw.z);
          }
          g.position.y = sw.y + Math.sin(t * 0.8) * 0.1;
          if (subject && subject.visible) {
            // Keep the lens on the subject.
            let a = Math.atan2(subject.position.x - sw.x, subject.position.z - sw.z) - sw.yaw;
            a = Math.atan2(Math.sin(a), Math.cos(a));
            sw.yaw += a * Math.min(1, dt * 1.5);
            g.rotation.y = sw.yaw;
          }
          if (hover <= 0) next();
          return;
        }
        flash.visible = false;
        // Slow flutter kick, arms trailing along the body.
        const k = Math.sin(t * 3) * 0.45;
        fig.legL.rotation.x = k;
        fig.legR.rotation.x = -k;
        fig.armL.rotation.x = fig.armR.rotation.x = -0.1;
        if (arrive.check(w, sw.x, sw.z)) w.cue('arrive', sw.x, sw.z);
        if (!sw.update(dt)) {
          if (subject && subject.visible && Math.hypot(subject.position.x - sw.x, subject.position.z - sw.z) < 7) {
            hover = rng.range(6, 12);
            shots = rng.int(1, 3);
          } else next();
        }
        g.rotation.x = sw.pitch * 0.5;
      },
    };
    return self;
  },
};

export const SWIMMERS: ActivityDef[] = [school, turtle, ray, puffer, jellies, diver];
