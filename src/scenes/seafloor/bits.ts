// Small building blocks the creatures share: a swimmer that steers in 3D, a
// "just came into view" detector, a few body parts, and a way to put static
// props into the chunk's merged scenery.
import * as THREE from 'three';
import { RNG } from '../../engine/rng';
import { box } from '../../engine/kit';
import type { World } from '../../engine/world';
import type { Figure } from '../../engine/actors';
import { Parts, sea } from './fx';
import { wetVcol } from './water';

export { box };

/**
 * Something that swims: it turns towards its target at a limited rate and
 * moves forward along its heading, so paths come out as soft curves. The
 * object's local +z is its nose.
 */
export class Swim {
  yaw = 0;
  tx: number;
  ty: number;
  tz: number;
  pitch = 0;

  constructor(readonly w: World, readonly obj: THREE.Object3D, public x: number, public y: number, public z: number, public speed = 1, public turn = 1) {
    this.tx = x;
    this.ty = y;
    this.tz = z;
    w.scene.add(obj);
    this.place();
  }

  goTo(x: number, y: number, z: number): void {
    this.tx = x;
    this.ty = y;
    this.tz = z;
  }

  get dist(): number {
    return Math.hypot(this.tx - this.x, this.tz - this.z);
  }

  /** Move one frame. Returns false once arrived. */
  update(dt: number): boolean {
    const d = this.dist;
    if (d < 0.4) {
      this.place();
      return false;
    }
    let want = Math.atan2(this.tx - this.x, this.tz - this.z) - this.yaw;
    want = Math.atan2(Math.sin(want), Math.cos(want)); // shortest way round
    this.yaw += Math.max(-1, Math.min(1, want)) * this.turn * dt;
    // Slow down when close or when facing the wrong way: no skidding.
    const v = this.speed * Math.min(1, d / 1.5 + 0.2) * (0.35 + 0.65 * Math.max(0, Math.cos(want)));
    this.x += Math.sin(this.yaw) * v * dt;
    this.z += Math.cos(this.yaw) * v * dt;
    const dy = (this.ty - this.y) * Math.min(1, dt * 0.8);
    this.y += dy;
    this.pitch = Math.max(-0.4, Math.min(0.4, -dy / Math.max(dt, 1e-3) / Math.max(v, 0.3)));
    this.w.moved(v * dt * 0.5);
    this.place();
    return true;
  }

  place(): void {
    this.w.cam.place(this.obj, this.x, this.z, this.y);
    this.obj.rotation.y = this.yaw;
  }
}

/** Fires once each time a creature swims into view (for 'arrive' cues). */
export class Arrival {
  private seen = true; // whatever is on screen at the start doesn't count

  check(w: World, x: number, z: number): boolean {
    const now = w.cam.sees(x, z, -2);
    const fire = now && !this.seen;
    this.seen = now;
    return fire;
  }
}

/** A Figure for creatures that aren't people: dummy limbs Walker can swing. */
export function critter(group = new THREE.Group()): Figure & { body: THREE.Group } {
  const body = new THREE.Group();
  group.add(body);
  const d = () => {
    const o = new THREE.Object3D();
    body.add(o);
    return o;
  };
  return { group, body, legL: d(), legR: d(), armL: d(), armR: d(), torso: body, handY: 0.3 };
}

/**
 * Let the crowd manager walk this creature quietly off screen when the view
 * gets busy. (Like the engine's `canLeave`, but with no footstep sound: crabs
 * don't crunch.)
 */
export function quietLeave<T extends Figure>(f: T): T {
  f.group.userData.leave = { fig: f };
  return f;
}

/** A pivot at (x, y, z) under `parent`, for limbs, fins, lids and jaws. */
export function pivot(parent: THREE.Object3D, x = 0, y = 0, z = 0): THREE.Group {
  const p = new THREE.Group();
  p.position.set(x, y, z);
  parent.add(p);
  return p;
}

/** Two dark eye pixels either side of a head. */
export function eyes(parent: THREE.Object3D, x: number, y: number, z: number, s = 0.07): void {
  box(s, s, s, 0x101418, -x, y, z, parent).castShadow = false;
  box(s, s, s, 0x101418, x, y, z, parent).castShadow = false;
}

/**
 * A simple fish facing +z: a body, a tail fin on a pivot (wag its rotation.y),
 * an optional stripe pattern and eyes. Returns the group and the tail.
 */
export function fish(o: { len: number; h: number; w: number; color: number; fin?: number; stripes?: number[]; stripe?: number }): { g: THREE.Group; tail: THREE.Group } {
  const g = new THREE.Group();
  const { len, h, w, color } = o;
  box(w, h, len, color, 0, -h / 2, 0, g);
  box(w * 0.7, h * 0.7, len * 0.2, color, 0, -h * 0.35, len * 0.55, g); // the head tapers
  for (const s of o.stripes ?? []) box(w + 0.02, h + 0.02, len * 0.1, o.stripe ?? 0xffffff, 0, -h / 2 - 0.01, s * len, g).castShadow = false;
  box(0.03, h * 0.5, len * 0.4, o.fin ?? color, 0, h * 0.4, -len * 0.05, g); // dorsal fin
  const tail = pivot(g, 0, 0, -len / 2);
  box(0.04, h * 1.1, len * 0.35, o.fin ?? color, 0, -h * 0.55, -len * 0.17, tail);
  eyes(g, w / 2, h * 0.05, len * 0.42, Math.max(0.05, h * 0.18));
  return { g, tail };
}

/** Put a merged static prop into the chunk's scenery (it gets batched with the rest). */
export function prop(w: World, geo: THREE.BufferGeometry, x: number, y: number, z: number, ry = 0, sway = 0): THREE.Mesh {
  const m = new THREE.Mesh(geo, wetVcol(sway));
  m.position.set(x, y, z);
  m.rotation.y = ry;
  m.castShadow = !sway;
  m.receiveShadow = true;
  if (sway) m.frustumCulled = false;
  sea(w).chunk(w).group.add(m);
  return m;
}

/** Build a few parts and drop them in as a prop. */
export function propParts(w: World, fill: (p: Parts) => void, sway = 0): THREE.Mesh | null {
  const p = new Parts();
  fill(p);
  const g = p.build();
  return g ? prop(w, g, 0, 0, 0, 0, sway) : null;
}

/** A spot near a named place (just outside its edge), free of obstacles. */
export function near(w: World, rng: RNG, name: string, r: number, out = 1.2): { x: number; z: number } | null {
  const p = w.places[name];
  if (!p) return null;
  for (let i = 0; i < 30; i++) {
    const a = rng.range(0, Math.PI * 2);
    const x = p.x + Math.cos(a) * (p.rx * out + r);
    const z = p.z + Math.sin(a) * (p.rz * out + r);
    const A = w.area;
    if (A && (x < A.x0 + r || x > A.x1 - r || z < A.z0 + r || z > A.z1 - r)) continue;
    if (w.isFree(x, z, r)) return { x, z };
  }
  return null;
}

/** A point roughly `r` from (x, z) but kept inside the chunk. */
export function around(w: World, rng: RNG, x: number, z: number, r: number): { x: number; z: number } {
  const a = rng.range(0, Math.PI * 2);
  const A = w.area;
  let px = x + Math.cos(a) * r * rng.range(0.4, 1);
  let pz = z + Math.sin(a) * r * rng.range(0.4, 1);
  if (A) {
    px = Math.min(A.x1 - 2, Math.max(A.x0 + 2, px));
    pz = Math.min(A.z1 - 2, Math.max(A.z0 + 2, pz));
  }
  return { x: px, z: pz };
}
