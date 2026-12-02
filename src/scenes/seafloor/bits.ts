// Small building blocks the creatures share: a swimmer that steers in 3D, a
// "just came into view" detector, a few body parts, and a way to put static
// props into the chunk's merged scenery.
import * as THREE from 'three';
import { RNG } from '../../engine/rng';
import { box } from '../../engine/kit';
import type { World, Place, Activity, ActivityDef } from '../../engine/world';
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

/**
 * A prop an activity brings (its rock, anemones, grass patch). It lives in the
 * world's live group, so the director owns it: hidden until the creatures have
 * arrived, then built piece by piece like any other prop. Never added to the
 * chunk's static (merged) group, which would make it pop in on screen.
 */
export function prop(w: World, geo: THREE.BufferGeometry, x: number, y: number, z: number, ry = 0, sway = 0): THREE.Mesh {
  const m = new THREE.Mesh(geo, wetVcol(sway));
  m.position.set(x, y, z);
  m.rotation.y = ry;
  m.castShadow = !sway;
  m.receiveShadow = true;
  if (sway) m.frustumCulled = false;
  w.scene.add(m);
  return m;
}

/**
 * Build parts and drop them in as props. With `n` > 1, `fill(p, i)` is called
 * once per piece and each becomes its own mesh, so the director raises them one
 * after another (a patch of grass grows in, an anemone at a time).
 */
export function propParts(w: World, fill: (p: Parts, i: number) => void, sway = 0, n = 1): void {
  for (let i = 0; i < n; i++) {
    const p = new Parts();
    fill(p, i);
    const g = p.build();
    if (g) prop(w, g, 0, 0, 0, 0, sway);
  }
}

/**
 * Run `paint` (ground decals: a crevice, sand dollars, a crust) once, on the
 * activity's first update: that is after its creatures have arrived and its
 * props are built, so the marks don't appear on their own beforehand.
 */
export function afterBuild(w: World, paint: () => void): () => void {
  let done = false;
  return () => {
    if (done) return;
    done = true;
    paint();
    w.ground?.freeze();
  };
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

/** What lies under a spot: coral reef, a seagrass meadow, kelp or plain sand (the chunk's own landmarks). */
export function under(w: World, x: number, z: number): 'reef' | 'weed' | 'sand' {
  const p = w.places;
  const inside = (q: { x: number; z: number; rx: number; rz: number } | undefined) => !!q && ((x - q.x) / (q.rx * 1.1)) ** 2 + ((z - q.z) / (q.rz * 1.1)) ** 2 < 1;
  if (inside(p.reef)) return 'reef';
  if (inside(p.meadow) || inside(p.kelp)) return 'weed';
  return 'sand';
}


// ---- Permanent rocks: built with the chunk (seabed.ts), picked by activities ------------------

/** A rock the chunk grew: `den*` (a boulder to hide in), `vrock*` (a small one for a vent), `slab*` (flat top). */
export interface RockPlace extends Place {
  ry?: number;
  user?: Activity;
}

/** A rock of this kind that no live activity is using, or null. */
export function freeRock(w: World, rng: RNG, kind: string): RockPlace | null {
  const free: RockPlace[] = [];
  for (const k in w.places) {
    if (!k.startsWith(kind)) continue;
    const p = w.places[k] as RockPlace;
    if (!p.user || p.user.retired) free.push(p);
  }
  return free.length ? rng.pick(free) : null;
}

/** Make an activity live on one of the chunk's existing rocks instead of building its own. */
export function onRock(def: ActivityDef, kind: string): ActivityDef {
  return {
    ...def,
    needs: [...(def.needs ?? []), kind + '0'],
    at: (w, rng) => freeRock(w, rng, kind),
    spawn(w, x, z, rng, home) {
      const a = def.spawn(w, x, z, rng, home);
      claimRock(w, x, z, a);
      return a;
    },
  };
}

/** The chunk's rock at (x, z), if there is one. */
export function rockAt(w: World, x: number, z: number): RockPlace | null {
  for (const k in w.places) {
    if (!/^(den|vrock|slab)\d/.test(k)) continue;
    const p = w.places[k] as RockPlace;
    if (Math.abs(p.x - x) < 0.01 && Math.abs(p.z - z) < 0.01) return p;
  }
  return null;
}

/** Mark the rock at (x, z), if there is one, as used by `a`. */
export function claimRock(w: World, x: number, z: number, a: Activity): RockPlace | null {
  const p = rockAt(w, x, z);
  if (p) p.user = a;
  return p;
}

/**
 * Where a turtle can rest: in the chunk's seagrass meadow, else against a rock
 * ledge; null when there is neither (it keeps cruising). Rest is never on bare sand.
 */
export function restSpot(w: World, rng: RNG): { x: number; z: number } | null {
  const m = w.places.meadow;
  if (m) {
    const a = rng.range(0, Math.PI * 2);
    const d = Math.sqrt(rng.next()) * 0.6;
    return { x: m.x + Math.cos(a) * m.rx * d, z: m.z + Math.sin(a) * m.rz * d };
  }
  for (const k in w.places) {
    if (!k.startsWith('den') && !k.startsWith('slab')) continue;
    const p = w.places[k];
    const a = rng.range(0, Math.PI * 2);
    return { x: p.x + Math.cos(a) * (p.rx + 0.9), z: p.z + Math.sin(a) * (p.rz + 0.9) };
  }
  return null;
}
