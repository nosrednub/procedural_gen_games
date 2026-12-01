// Reference activities for the winter scene. Each is a small, self-contained
// vignette: build meshes at spawn, animate them in update. Copy this shape.
import * as THREE from 'three';
import { RNG } from '../../engine/rng';
import { box, lam } from '../../engine/kit';
import { makeFigure, makeDog, Walker, stride, arms, Figure, COATS, SKINS } from '../../engine/actors';
import type { ActivityDef, World } from '../../engine/world';

/** A sled with a small child wrapped up on it. */
export function makeSled(rng: RNG, rider = true): THREE.Group {
  const g = new THREE.Group();
  box(0.08, 0.12, 1.6, 0x5a3a2c, -0.32, 0, 0, g);
  box(0.08, 0.12, 1.6, 0x5a3a2c, 0.32, 0, 0, g);
  box(0.74, 0.08, 1.35, 0xb5523a, 0, 0.16, 0, g);
  if (rider) {
    box(0.5, 0.5, 0.5, rng.pick(COATS), 0, 0.24, -0.15, g);
    box(0.38, 0.36, 0.38, rng.pick(SKINS), 0, 0.74, -0.15, g);
    box(0.44, 0.18, 0.44, rng.pick(COATS), 0, 1.1, -0.15, g);
  }
  return g;
}

/** Someone out for a walk: wanders, pauses to look around, walks on. */
export const stroller: ActivityDef = {
  id: 'stroller',
  radius: 0.5,
  max: 3,
  weight: 2,
  spawn(w, x, z, rng) {
    const kid = rng.chance(0.25);
    const walker = new Walker(w, makeFigure(rng, { scale: kid ? 0.72 : 1 }), x, z, {
      speed: rng.range(1.4, 2.4) * (kid ? 1.2 : 1),
      stride: kid ? 0.42 : 0.6,
      sfx: 'snow',
    });
    let pause = rng.range(0, 3);
    return {
      update(dt) {
        if (pause > 0) {
          pause -= dt;
          if (pause <= 0) walker.wander(rng);
          return;
        }
        if (!walker.update(dt)) pause = rng.range(2, 7);
      },
    };
  },
};

/** A person walking a dog that runs ahead, sniffs, and races back. */
export const dogWalk: ActivityDef = {
  id: 'dog-walk',
  radius: 0.5,
  weight: 1.5,
  spawn(w, x, z, rng) {
    const owner = new Walker(w, makeFigure(rng), x, z, { speed: rng.range(1.5, 2), sfx: 'snow' });
    const dog = new Walker(w, makeDog(rng), x + 1, z, { speed: 4.2, stride: 0.42, sfx: 'paw', prints: 0.55 });
    let pause = 1;
    let sniff = 0;
    return {
      update(dt) {
        if (pause > 0) {
          pause -= dt;
          if (pause <= 0) owner.wander(rng);
        } else if (!owner.update(dt)) pause = rng.range(2, 5);
        // The dog picks points near its owner; sometimes it stops to sniff.
        if (sniff > 0) {
          sniff -= dt;
          return;
        }
        if (!dog.update(dt)) {
          if (rng.chance(0.4)) sniff = rng.range(0.6, 2.5);
          const a = rng.range(0, Math.PI * 2);
          const r = rng.range(1.5, 5);
          const tx = owner.x + Math.cos(a) * r;
          const tz = owner.z + Math.sin(a) * r;
          if (w.isFree(tx, tz, 0.5)) dog.goTo(tx, tz);
        }
      },
    };
  },
};

/** A parent pulling a child on a sled; the runners carve two lines. */
export const sledPull: ActivityDef = {
  id: 'sled-pull',
  radius: 0.5,
  spawn(w, x, z, rng) {
    const puller = new Walker(w, makeFigure(rng), x, z, { speed: rng.range(1.3, 1.7), sfx: 'snow' });
    const sled = makeSled(rng);
    const rope = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]), new THREE.LineBasicMaterial({ color: 0x3a2c2c }));
    rope.frustumCulled = false;
    w.scene.add(sled, rope);
    let sx = x;
    let sz = z - 2.4;
    let pause = 0;
    return {
      update(dt) {
        if (pause > 0) {
          pause -= dt;
          if (pause <= 0) puller.wander(rng);
        } else if (!puller.update(dt)) pause = rng.range(1, 4);
        let dx = puller.x - sx;
        let dz = puller.z - sz;
        const d = Math.hypot(dx, dz) || 1;
        dx /= d;
        dz /= d;
        if (d > 2.4) {
          // The sled only moves when the rope is taut.
          sx = puller.x - dx * 2.4;
          sz = puller.z - dz * 2.4;
          w.stamp(sx + dz * 0.32, sz - dx * 0.32, 0.8);
          w.stamp(sx - dz * 0.32, sz + dx * 0.32, 0.8);
        }
        w.cam.place(sled, sx, sz);
        sled.rotation.y = Math.atan2(dx, dz);
        const p = rope.geometry.getAttribute('position') as THREE.BufferAttribute;
        p.setXYZ(0, puller.fig.group.position.x, 1.05, puller.fig.group.position.z);
        p.setXYZ(1, sled.position.x + dx * 0.7, 0.25, sled.position.z + dz * 0.7);
        p.needsUpdate = true;
      },
    };
  },
};

// ---- Skating: each skater gets a path shape, speed and style ----------------------

type Path = (u: number) => { x: number; z: number };
const PATHS: Record<string, (rx: number, rz: number, ph: number) => Path> = {
  eight: (rx, rz) => (u) => ({ x: Math.sin(u) * rx, z: Math.sin(2 * u) * rz * 0.7 }),
  loop: (rx, rz) => (u) => ({ x: Math.cos(u) * rx, z: Math.sin(u) * rz }),
  // A rosette: a circle with a slower wobble in its radius makes petals.
  petals: (rx, rz, ph) => (u) => {
    const k = 0.7 + 0.3 * Math.cos(3 * u + ph);
    return { x: Math.cos(u) * rx * k, z: Math.sin(u) * rz * k };
  },
  // Slow wandering curve from two sines of unrelated speeds.
  drift: (rx, rz, ph) => (u) => ({ x: Math.sin(u * 0.73 + ph) * rx, z: Math.sin(u * 1.17) * rz }),
};

function skater(w: World, rng: RNG, fig: Figure, path: Path, speed: number, wobbly: boolean) {
  const pond = w.places.pond;
  w.scene.add(fig.group);
  let u = rng.range(0, 6.28);
  let spin = 0;
  let lastSwish = 0;
  return {
    update(dt: number, t: number) {
      // Every so often a confident skater stops for a slow spin.
      if (!wobbly && spin <= 0 && rng.chance(dt * 0.02)) spin = 2.5;
      if (spin > 0) {
        spin -= dt;
        fig.group.rotation.y += dt * 5 * Math.sin((spin / 2.5) * Math.PI);
        arms(fig, -1.4, -1.4);
        return;
      }
      u += dt * speed;
      const a = path(u);
      const b = path(u + 0.02);
      const x = pond.x + a.x;
      const z = pond.z + a.z;
      w.stamp(x, z, 0.9);
      w.cam.place(fig.group, x, z);
      fig.group.rotation.y = Math.atan2(b.x - a.x, b.z - a.z);
      const glide = Math.sin(u * 5) * 0.45;
      stride(fig, glide);
      if (wobbly) {
        // Beginner: arms held out wide, a gentle side-to-side wobble.
        fig.armL.rotation.z = 1.2 + Math.sin(t * 6) * 0.2;
        fig.armR.rotation.z = -1.2 + Math.sin(t * 6) * 0.2;
        fig.group.rotation.z = Math.sin(t * 3.1) * 0.08;
      }
      if (t - lastSwish > 1.1) {
        lastSwish = t;
        w.sound('swish', x);
      }
    },
  };
}

export const skating: ActivityDef = {
  id: 'skating',
  radius: 0.1,
  max: 2,
  weight: 4,
  needs: ['pond'],
  at: (w) => w.places.pond,
  spawn(w, _x, _z, rng) {
    const pond = w.places.pond;
    const kind = rng.pick(Object.keys(PATHS));
    const wobbly = rng.chance(0.3);
    const path = PATHS[kind](pond.rx * rng.range(0.45, 0.62), pond.rz * rng.range(0.4, 0.55), rng.range(0, 6));
    const speed = (wobbly ? 0.18 : rng.range(0.3, 0.5)) * (rng.chance(0.5) ? 1 : -1);
    const acts = [skater(w, rng, makeFigure(rng, { scale: wobbly ? 0.72 : 1 }), path, speed, wobbly)];
    // Sometimes a pair skates the same path, one just behind the other.
    if (!wobbly && rng.chance(0.35)) {
      const fig = makeFigure(rng);
      const behind: Path = (u) => path(u - 0.35 * Math.sign(speed));
      acts.push(skater(w, rng, fig, behind, speed, false));
    }
    return { update: (dt, t) => acts.forEach((a) => a.update(dt, t)) };
  },
};

export const CORE: ActivityDef[] = [stroller, dogWalk, sledPull, skating];

// Re-exported so activity files can import everything from one place.
export { box, lam, makeFigure, makeDog, Walker, stride, arms };
