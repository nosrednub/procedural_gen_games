// Shared helpers for the seafloor: a per-world "sea" with bubbles, sand puffs,
// glowing materials and the terrain height; and `Parts`, which merges many
// small coloured pieces into one mesh (one draw call per reef, not hundreds).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { World } from '../../engine/world';
import type { Chunk } from '../../engine/chunks';

// ---- Particle pools -----------------------------------------------------------------
// A fixed-size ring of points. Emitting reuses the oldest slot, so nothing is
// allocated after creation however busy the scene gets.

class Pool {
  readonly points: THREE.Points;
  protected pos: Float32Array;
  protected vel: Float32Array;
  protected col: Float32Array;
  protected life: Float32Array;
  private next = 0;

  constructor(scene: THREE.Scene, readonly n: number, size: number, transparent: boolean) {
    this.pos = new Float32Array(n * 3).fill(-999);
    this.vel = new Float32Array(n * 3);
    this.col = new Float32Array(n * 4);
    this.life = new Float32Array(n);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 4));
    const mat = new THREE.PointsMaterial({ size, sizeAttenuation: false, vertexColors: true, transparent, depthWrite: !transparent });
    this.points = new THREE.Points(g, mat);
    this.points.frustumCulled = false;
    scene.add(this.points);
  }

  protected slot(): number {
    const i = this.next;
    this.next = (this.next + 1) % this.n;
    return i;
  }

  protected flush(): void {
    this.points.geometry.attributes.position.needsUpdate = true;
    this.points.geometry.attributes.color.needsUpdate = true;
  }
}

/** Bubbles: rise, wobble, grow a little brighter, pop near the surface of the view. */
export class Bubbles extends Pool {
  constructor(scene: THREE.Scene) {
    super(scene, 160, 2, false);
  }

  emit(x: number, y: number, z: number, rise = 2.2): void {
    const i = this.slot();
    this.pos.set([x, y, z], i * 3);
    this.vel.set([Math.sin(i * 7.1) * 0.25, rise * (0.8 + (i % 5) * 0.1), i * 1.7], i * 3);
    this.life[i] = 1;
  }

  update(dt: number, t: number, night: number, cur: THREE.Vector2): void {
    const { pos, vel, col, life } = this;
    const b = 0.95 - night * 0.55;
    for (let i = 0; i < this.n; i++) {
      const j = i * 3;
      if (life[i] <= 0) {
        col[i * 4 + 3] = 0;
        pos[j + 1] = -999;
        continue;
      }
      life[i] -= dt / 7;
      pos[j] += (vel[j] + Math.sin(t * 5 + vel[j + 2]) * 0.4 + cur.x * 2) * dt;
      pos[j + 1] += vel[j + 1] * dt;
      pos[j + 2] += cur.y * 2 * dt;
      col[i * 4] = b * 0.85;
      col[i * 4 + 1] = col[i * 4 + 2] = b;
      col[i * 4 + 3] = 1;
    }
    this.flush();
  }
}

/** Sand puffs: a little cloud kicked up when something settles or digs. */
export class Puffs extends Pool {
  constructor(scene: THREE.Scene) {
    super(scene, 120, 2, true);
  }

  emit(x: number, z: number, count: number, spread = 1, y = 0.1): void {
    for (let k = 0; k < count; k++) {
      const i = this.slot();
      const a = (i * 2.399) % 6.283; // golden angle: an even ring without randomness
      const s = spread * (0.6 + (i % 4) * 0.2);
      this.pos.set([x, y, z], i * 3);
      this.vel.set([Math.cos(a) * s, 0.3 + (i % 3) * 0.15, Math.sin(a) * s], i * 3);
      this.life[i] = 1;
    }
  }

  update(dt: number, sand: THREE.Color): void {
    const { pos, vel, col, life } = this;
    for (let i = 0; i < this.n; i++) {
      const j = i * 3;
      if (life[i] <= 0) {
        col[i * 4 + 3] = 0;
        continue;
      }
      life[i] -= dt / 3;
      const drag = Math.exp(-dt * 1.5);
      vel[j] *= drag;
      vel[j + 1] *= drag;
      vel[j + 2] *= drag;
      pos[j] += vel[j] * dt;
      pos[j + 1] += vel[j + 1] * dt;
      pos[j + 2] += vel[j + 2] * dt;
      col[i * 4] = sand.r;
      col[i * 4 + 1] = sand.g;
      col[i * 4 + 2] = sand.b;
      col[i * 4 + 3] = life[i] * 0.6;
    }
    this.flush();
  }
}

// ---- The sea: services every chunk shares ------------------------------------------------

/**
 * Scene-wide things that activities in any chunk reach through `sea(w)`:
 * bubble and sand-puff pools, the terrain height, the current, and the chunk a
 * world belongs to (for its glows and lamp spots).
 */
export class Sea {
  readonly bubbles: Bubbles;
  readonly puffs: Puffs;
  /** Terrain height (gentle dunes). Creatures follow it. */
  height: (x: number, z: number) => number = () => 0;
  /** Current direction * strength, for drifting things. */
  readonly current = new THREE.Vector2();
  /** Lit sand colour for puffs (follows the day). */
  readonly sand = new THREE.Color(0.6, 0.62, 0.52);
  /** Fish alive in schools, to keep the total under budget. */
  fish: { n: number; alive(): boolean }[] = [];
  private chunks = new WeakMap<World, Chunk>();
  /** Creatures others take notice of (puffers puff, cuttlefish flash, divers photograph). */
  readonly watched: { obj: THREE.Object3D; kind: string }[] = [];

  /** Let others notice this creature. `kind`: 'big' (turtle, ray, manta, grouper), 'diver', 'moray'. */
  watch(obj: THREE.Object3D, kind: string): void {
    if (this.watched.length > 80) this.watched.shift();
    this.watched.push({ obj, kind });
  }

  /** The nearest watched creature of one of `kinds` (a space-separated list) within `r` of (x, z), apart from `except`. */
  nearest(x: number, z: number, r: number, kinds: string, except?: THREE.Object3D): THREE.Object3D | null {
    let best: THREE.Object3D | null = null;
    let bd = r * r;
    for (let i = 0; i < this.watched.length; i++) {
      const o = this.watched[i];
      if (o.obj === except || !o.obj.visible || !o.obj.parent || !kinds.includes(o.kind)) continue;
      const d = (o.obj.position.x - x) ** 2 + (o.obj.position.z - z) ** 2;
      if (d < bd) (bd = d), (best = o.obj);
    }
    return best;
  }

  constructor(scene: THREE.Scene) {
    this.bubbles = new Bubbles(scene);
    this.puffs = new Puffs(scene);
  }

  register(c: Chunk): void {
    this.chunks.set(c.world, c);
  }

  /** The chunk a world belongs to: its glows (`c.glows.add`) and lamp spots (`c.lamp`). */
  chunk(w: World): Chunk {
    return this.chunks.get(w)!;
  }

  /** Ask for up to `want` fish; returns how many may be made (total stays <= 150). */
  takeFish(want: number, alive: () => boolean): number {
    this.fish = this.fish.filter((f) => f.alive());
    const used = this.fish.reduce((s, f) => s + f.n, 0);
    const n = Math.max(0, Math.min(want, 150 - used));
    if (n) this.fish.push({ n, alive });
    return n;
  }

  update(dt: number, t: number, night: number): void {
    this.bubbles.update(dt, t, night, this.current);
    this.puffs.update(dt, this.sand);
  }
}

// Every chunk's World shares one `Shared`, so it makes a good key.
const seas = new WeakMap<object, Sea>();
/** Make the scene's Sea (call once, with the main scene's world). */
export function initSea(w: World): Sea {
  const s = new Sea(w.scene as THREE.Scene);
  seas.set(w.shared, s);
  return s;
}
/** The Sea any world (main or chunk) belongs to. */
export function sea(w: World): Sea {
  return seas.get(w.shared)!;
}

// ---- Parts: build many pieces, draw them as one ------------------------------------------

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _s = new THREE.Vector3();
const _p = new THREE.Vector3();

/**
 * Collects small geometries, each with its own flat colour and transform, then
 * merges them into a single BufferGeometry with vertex colours. Coral, kelp and
 * creature bodies are built this way.
 */
export class Parts {
  private list: THREE.BufferGeometry[] = [];
  private c = new THREE.Color();

  get size(): number {
    return this.list.length;
  }

  /** Add `g` (not consumed) coloured `color`, transformed by matrix `m`. */
  addM(g: THREE.BufferGeometry, color: number | THREE.Color | null, m: THREE.Matrix4): this {
    const p = (g.index ? g.toNonIndexed() : g.clone()).applyMatrix4(m);
    p.deleteAttribute('uv');
    this.list.push(p);
    if (color === null) return this; // keep the geometry's own vertex colours
    this.c.set(color);
    const n = p.getAttribute('position').count;
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) col.set([this.c.r, this.c.g, this.c.b], i * 3);
    p.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return this;
  }

  /** Add with position, rotation (x, y, z radians) and scale. */
  add(g: THREE.BufferGeometry, color: number | THREE.Color | null, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx): this {
    _q.setFromEuler(_e.set(rx, ry, rz));
    return this.addM(g, color, _m.compose(_p.set(x, y, z), _q, _s.set(sx, sy, sz)));
  }

  /** A box whose base sits at y. */
  box(w: number, h: number, d: number, color: number | THREE.Color, x: number, y: number, z: number, ry = 0): this {
    return this.add(UNIT_BOX, color, x, y + h / 2, z, 0, ry, 0, w, h, d);
  }

  /** Merge everything added so far (null if nothing was). */
  build(): THREE.BufferGeometry | null {
    if (!this.list.length) return null;
    const g = mergeGeometries(this.list);
    this.list.forEach((p) => p.dispose());
    this.list = [];
    return g;
  }
}

export const UNIT_BOX = new THREE.BoxGeometry(1, 1, 1);
