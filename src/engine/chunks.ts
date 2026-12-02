// Endless worlds: the ground is cut into square chunks. A chunk is generated
// the first time it comes near the view, from its own seed (the scene seed
// mixed with the chunk's coordinates), and thrown away again once it is far
// off. Because every chunk's content depends only on (seed, cx, cz), panning
// away and back regenerates exactly the same place.
import * as THREE from 'three';
import { RNG, Noise2D, hash3 } from './rng';
import { PixelCamera, Glows, Lamps, LampSpot, disposeTree, batchStatic } from './kit';
import { Ground } from './ground';
import { World, Shared, Activity, ActivityDef, populate } from './world';
import { Director } from './director';

/** Everything a scene's chunk builder gets to fill one chunk. */
export interface Chunk {
  /** Chunk grid coordinates and its world rectangle. */
  cx: number;
  cz: number;
  x0: number;
  z0: number;
  size: number;
  /** Centre in world units. */
  x: number;
  z: number;
  /** This chunk's own random stream. */
  rng: RNG;
  /**
   * Add the chunk's STATIC scenery here (trees, buildings, rocks). After the
   * builder returns, its meshes are merged into one per material for speed, so
   * never move them later. It is removed and freed on unload.
   */
  group: THREE.Group;
  /**
   * World for this chunk. Its scene is a separate `live` group for things that
   * move (activities add there), and its spots stay inside the chunk.
   */
  world: World;
  ground: Ground;
  glows: Glows;
  /** Register a lamp spot (lit from the shared pool when near the view). */
  lamp(x: number, y: number, z: number, power: number, reach: number, color?: number, always?: boolean, flicker?: number): LampSpot;
  /** Activities and per-frame jobs that run while the chunk is loaded. */
  acts: Activity[];
  /**
   * Add activities from the scene's pool. With no count, the director picks
   * one that matches the viewer's "people" setting. Call it last in build().
   */
  populate(count?: number): void;
}

export interface ChunksOpts {
  parent: THREE.Scene;
  cam: PixelCamera;
  shared: Shared;
  seed: number;
  noise: Noise2D;
  lamps: Lamps;
  /** Chunk edge in world units (default 48). */
  size?: number;
  /** Ground texels per unit (default 8). */
  tpu?: number;
  /** Only build chunks overlapping this world rectangle (a single-room scene). */
  only?: { x0: number; z0: number; x1: number; z1: number };
  /** The scene's activities: the director spawns from these as people come and go. */
  pool?: ActivityDef[];
  /** Fill one chunk: paint its ground (then call ground.freeze()), add things, then c.populate(). */
  build(c: Chunk): void;
}

export class Chunks {
  readonly size: number;
  private live = new Map<string, Chunk & { lamps: LampSpot[] }>();
  private first = true;

  readonly director: Director;

  constructor(private o: ChunksOpts) {
    this.size = o.size ?? 48;
    const self = this;
    this.director = new Director(o.cam, o.shared, new RNG(hash3(o.seed, 77, 77)), {
      *acts() {
        for (const c of self.live.values()) yield* c.acts;
      },
      groups: () => [...self.live.values()].map((c) => c.world.scene),
      worldAt: (x, z) => {
        const c = self.at(x, z);
        return c && { world: c.world, acts: c.acts };
      },
    }, o.pool ?? null);
  }

  get count(): number {
    return this.live.size;
  }

  /** The loaded chunk containing (x, z), if any. */
  at(x: number, z: number): Chunk | undefined {
    return this.live.get(`${Math.floor(x / this.size)},${Math.floor(z / this.size)}`);
  }

  forEach(fn: (c: Chunk) => void): void {
    this.live.forEach(fn);
  }

  private make(cx: number, cz: number): void {
    const { o, size } = this;
    const x0 = cx * size;
    const z0 = cz * size;
    const group = new THREE.Group();
    const live = new THREE.Group();
    group.add(live);
    o.parent.add(group);
    const rng = new RNG(hash3(o.seed, cx, cz));
    const ground = new Ground(group, size, size, o.tpu ?? 8, x0 + size / 2, z0 + size / 2);
    const area = { x0, z0, x1: x0 + size, z1: z0 + size };
    const world = new World(live, o.cam, rng, o.noise, ground, { x: 1e9, z: 1e9 }, o.shared, area);
    const lamps: LampSpot[] = [];
    world.nearby = () => {
      const out: World[] = [];
      for (let dx = -1; dx <= 1; dx++)
        for (let dz = -1; dz <= 1; dz++) {
          const n = (dx || dz) && this.live.get(`${cx + dx},${cz + dz}`);
          if (n) out.push(n.world);
        }
      return out;
    };
    const c = {
      cx, cz, x0, z0, size, x: x0 + size / 2, z: z0 + size / 2,
      rng, group, world, ground, glows: new Glows(), acts: [] as Activity[], lamps,
      lamp: (x: number, y: number, z: number, p: number, r: number, col?: number, always?: boolean, fl?: number) => {
        const s = o.lamps.add(x, y, z, p, r, col, always, fl);
        lamps.push(s);
        return s;
      },
      populate: (n?: number) => {
        if (!o.pool) return;
        c.acts.push(...populate(world, o.pool, n ?? this.director.perChunk(size, rng), rng.fork()));
      },
    };
    o.build(c);
    batchStatic(group, [live, ground.mesh]);
    this.live.set(`${cx},${cz}`, c);
  }

  private allowed(cx: number, cz: number): boolean {
    const r = this.o.only;
    const S = this.size;
    return !r || (cx * S < r.x1 && (cx + 1) * S > r.x0 && cz * S < r.z1 && (cz + 1) * S > r.z0);
  }

  private drop(key: string): void {
    const c = this.live.get(key)!;
    c.lamps.forEach((s) => this.o.lamps.remove(s));
    c.group.removeFromParent();
    disposeTree(c.group);
    this.live.delete(key);
  }

  /** Stream chunks around the view, then run every loaded chunk. */
  update(dt: number, t: number): void {
    const { cam } = this.o;
    const S = this.size;
    const tx = cam.target.x;
    const tz = cam.target.z;
    // Load a ring of chunks around the view so new ground is ready before it shows.
    const need = (m: number) => ({
      a: Math.floor((tx - cam.hx - m) / S),
      b: Math.floor((tx + cam.hx + m) / S),
      c: Math.floor((tz - cam.hz - m) / S),
      d: Math.floor((tz + cam.hz + m) / S),
    });
    const n = need(S * 0.4);
    const missing: [number, number, number][] = [];
    for (let cz = n.c; cz <= n.d; cz++)
      for (let cx = n.a; cx <= n.b; cx++)
        if (!this.live.has(`${cx},${cz}`) && this.allowed(cx, cz)) missing.push([cx, cz, ((cx + 0.5) * S - tx) ** 2 + ((cz + 0.5) * S - tz) ** 2]);
    missing.sort((p, q) => p[2] - q[2]);
    // At most one new chunk per frame (nearest first) to avoid hitches; all at once on the first frame.
    for (const [cx, cz] of this.first ? missing : missing.slice(0, 1)) this.make(cx, cz);

    // Unload with a wider margin than loading (hysteresis), so chunks at the
    // edge don't flicker in and out while panning back and forth.
    const keep = need(S * 1.5);
    for (const [key, c] of this.live)
      if (c.cx < keep.a || c.cx > keep.b || c.cz < keep.c || c.cz > keep.d) this.drop(key);

    // Off-screen chunks cost nothing: hidden chunks are skipped by both the
    // main and the shadow render, and their characters pause where they are
    // (remembered, unrendered) until the view comes back.
    const near = (c: Chunk, m: number) =>
      c.x0 < tx + cam.hx + m && c.x0 + S > tx - cam.hx - m && c.z0 < tz + cam.hz + m && c.z0 + S > tz - cam.hz - m;
    const night = this.o.shared.night;
    this.live.forEach((c) => {
      c.group.visible = near(c, 14); // a margin for long shadows reaching into view
      c.ground.update(dt);
      if (!near(c, 6)) return;
      c.glows.update(night, t);
      const kids = c.world.scene.children;
      for (const a of c.acts) {
        if (a.retired || a.arriving) continue;
        // Anything an activity adds while running (a customer, a thrown ball) is its own.
        const n = kids.length;
        a.update(dt, t);
        if (kids.length > n && a.owned) a.owned.push(...kids.slice(n));
      }
    });
    this.director.update(dt, t);
    this.first = false;
  }
}
