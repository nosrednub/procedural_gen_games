// The procedural mountain. It is cut into chunks CHUNK metres long; only the
// few chunks near the camera exist at any moment. Each chunk is generated from
// its own random stream, seeded by (seed, chunk number), so it always comes out
// the same no matter when or how fast you arrive: restart a seed and you ski the
// same mountain. Chunks group into sections, and each section has a type
// (powder field, forest run, moguls...) picked from a table whose odds shift
// with distance. Through all of it runs a meandering "lane" that is always
// kept free of anything you could crash into, so there is always a way down.
import * as THREE from 'three';
import { RNG, Noise2D, lerp, smoothstep } from '../../engine/rng';
import type { PixelCamera } from '../../engine/kit';
import { SnowField, SnowTile, Patch, CHUNK, FIELD_W, ICE, POWDER } from './snowfield';
import { Shapes, Variant, variantMesh, makeFlag, makeRamp, makePylon, makeLodge, PYLON_GAP, RAMP } from './props';
import { lam } from '../../engine/kit';

export type Kind = 'pine' | 'bare' | 'rock' | 'mound' | 'flag' | 'ramp' | 'pylon' | 'lodge' | 'gate';
/** Kinds you tumble over (unless you're in the air above them). */
export const SOLID: Record<Kind, boolean> = { pine: true, bare: true, rock: true, pylon: true, lodge: true, mound: false, flag: false, ramp: false, gate: false };

export interface Item {
  kind: Kind;
  x: number;
  z: number;
  /** Collision ellipse half-sizes. */
  rx: number;
  rz: number;
  /** Height: a jump higher than this clears it. */
  h: number;
  obj: THREE.Object3D | null;
  /** Already bumped / passed / launched from (so it only counts once). */
  hit: boolean;
  /** Animation: a knocked flag's wobble, or a phase. */
  wob: number;
}

export type Biome = 'start' | 'powder' | 'forest' | 'moguls' | 'rocks' | 'slalom' | 'jumps' | 'pond';

/** Odds of each section type at distance d (metres). Harder types fade in. */
const BIOMES: [Biome, (d: number) => number][] = [
  ['powder', (d) => Math.max(1, 3 - d / 1200)],
  ['forest', () => 2],
  ['slalom', () => 1.2],
  ['jumps', () => 1.1],
  ['moguls', (d) => (d > 250 ? 1.4 : 0)],
  ['pond', (d) => (d > 350 ? 1.1 : 0.3)],
  ['rocks', (d) => (d > 450 ? 1.5 : 0.2)],
];
/** Chunks per section. */
const SECTION = 4;
/** Chunks per chairlift zone. */
const LIFT_ZONE = 12;

/** Mix integers into one well-scrambled 32-bit seed (a tiny hash function). */
export function hash(a: number, b: number, c = 0): number {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x632be5ab, 0xc2b2ae35) ^ Math.imul(c + 0x27d4eb2f, 0x165667b1);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  h = Math.imul(h, 0x297a2d39);
  h ^= h >>> 15;
  return h >>> 0;
}

/** How busy the slope is at distance d: sparse at first, ramping up slowly. */
export const density = (d: number) => lerp(0.4, 1.2, smoothstep(80, 4200, d));

/** A stack of hidden objects handed out and taken back, so nothing is built mid-run. */
class Pool {
  private free: THREE.Object3D[] = [];
  private made = 0;
  constructor(private scene: THREE.Scene, private make: () => THREE.Object3D, private cap: number, warm: number) {
    for (let i = 0; i < warm; i++) this.free.push(this.create());
  }
  private create(): THREE.Object3D {
    const o = this.make();
    o.visible = false;
    this.scene.add(o);
    this.made++;
    return o;
  }
  /** null when the pool is at its cap: the caller then skips the item entirely. */
  get(): THREE.Object3D | null {
    if (this.free.length) return this.free.pop()!;
    return this.made < this.cap ? this.create() : null;
  }
  put(o: THREE.Object3D): void {
    o.visible = false;
    this.free.push(o);
  }
}

export interface Chunk {
  k: number;
  z0: number;
  tile: SnowTile;
  items: Item[];
  biome: Biome;
}

export class Slope {
  readonly live: Chunk[] = [];
  private spareTiles: SnowTile[];
  private spareItems: Item[] = [];
  private pools: Partial<Record<Kind, Pool>>;
  private patches: Patch[] = [];
  private liftX = NaN;

  constructor(
    scene: THREE.Scene,
    private seed: number,
    private noise: Noise2D,
    private shapes: Shapes,
    private field: SnowField,
    private cam: PixelCamera,
    lampMat: THREE.Material,
    windowMat: THREE.Material,
  ) {
    this.spareTiles = [...field.tiles];
    this.pools = {
      pine: new Pool(scene, variantMesh, 900, 500),
      bare: new Pool(scene, variantMesh, 250, 80),
      rock: new Pool(scene, variantMesh, 300, 80),
      mound: new Pool(scene, variantMesh, 300, 80),
      flag: new Pool(scene, makeFlag, 120, 40),
      ramp: new Pool(scene, makeRamp, 24, 6),
      pylon: new Pool(scene, () => makePylon(lampMat), 24, 8),
      lodge: new Pool(scene, () => makeLodge(windowMat), 3, 2),
    };
  }

  /** Centre of the always-clear lane at z: two layers of smooth noise make it meander. */
  lane(z: number): number {
    const n = this.noise(z / 150, 7.7) * 0.7 + this.noise(z / 55, 3.1) * 0.3;
    return (n * 2 - 1) * 16 * smoothstep(0, 160, z);
  }

  /** Half-width of the lane: generous at the top, narrowing as you go. */
  laneHalf(z: number): number {
    return lerp(9, 4.6, smoothstep(200, 5000, z));
  }

  /** Section type for chunk k. Never the same twice in a row (if it can help it). */
  biomeOf(k: number): Biome {
    const s = Math.floor(k / SECTION);
    if (s <= 0) return 'start';
    const pick = (s: number, nth: number): Biome => {
      const rng = new RNG(hash(this.seed, s, 101));
      const d = s * SECTION * CHUNK;
      let b: Biome = 'powder';
      for (let i = 0; i <= nth; i++) {
        let r = rng.next() * BIOMES.reduce((a, [, w]) => a + w(d), 0);
        b = (BIOMES.find(([, w]) => (r -= w(d)) < 0) ?? BIOMES[0])[0];
      }
      return b;
    };
    const b = pick(s, 0);
    return s > 1 && b === pick(s - 1, 0) ? pick(s, 1) : b;
  }

  /** Make sure chunks cover [zTop, zBottom]; recycle the ones that left. */
  ensure(zTop: number, zBottom: number, hx: number): void {
    const k0 = Math.floor(zTop / CHUNK);
    const k1 = Math.floor(zBottom / CHUNK);
    for (let i = this.live.length - 1; i >= 0; i--) {
      const c = this.live[i];
      if (c.k < k0 || c.k > k1) {
        this.release(c);
        this.live.splice(i, 1);
      }
    }
    for (let k = k0; k <= k1; k++) {
      let have = false;
      for (const c of this.live) if (c.k === k) have = true;
      if (have || !this.spareTiles.length) continue;
      this.live.push(this.build(k, this.spareTiles.pop()!, hx));
    }
  }

  reset(): void {
    for (const c of this.live) this.release(c);
    this.live.length = 0;
  }

  private release(c: Chunk): void {
    for (const it of c.items) {
      if (it.obj) this.pools[it.kind]?.put(it.obj);
      it.obj = null;
      this.spareItems.push(it);
    }
    c.items.length = 0;
    c.tile.mesh.visible = false;
    c.tile.z0 = -1e9; // so surface lookups never find a spare tile
    this.spareTiles.push(c.tile);
  }

  /** Per-frame animation: knocked flags wobble back upright, chairlift chairs ride their cables. */
  update(dt: number, t: number): void {
    for (const c of this.live) {
      for (const it of c.items) {
        if (it.kind === 'flag' && it.wob > 0 && it.obj) {
          it.wob = Math.max(0, it.wob - dt);
          it.obj.rotation.z = Math.sin(it.wob * 14) * it.wob * 0.5;
        } else if (it.kind === 'pylon' && it.obj) {
          const chairs = it.obj.userData.chairs as THREE.Object3D[];
          for (let i = 0; i < 4; i++) {
            const up = i < 2;
            // Chairs travel up on the left cable and down on the right, evenly spaced.
            const u = (((t * 1.4 * (up ? 1 : -1)) / PYLON_GAP + (i % 2) * 0.5 + it.wob) % 1 + 1) % 1;
            chairs[i].position.z = -u * PYLON_GAP;
          }
        }
      }
    }
  }

  // ---- Generation ----------------------------------------------------------------

  private build(k: number, tile: SnowTile, hx: number): Chunk {
    const rng = new RNG(hash(this.seed, k, 1));
    const z0 = k * CHUNK;
    const z1 = z0 + CHUNK;
    const d = Math.max(0, z0);
    const dens = density(d);
    const biome = this.biomeOf(k);
    const c: Chunk = { k, z0, tile, items: [], biome };
    const { shapes } = this;
    const lane = (z: number) => this.lane(z);
    const half = this.laneHalf(z0 + CHUNK / 2);
    const ry = () => rng.range(z0 + 1, z1 - 1);
    this.patches.length = 0;

    // Try to put something at (x, z). Solid things stay out of the lane, the
    // lift corridor, and the space around anything already placed.
    const put = (kind: Kind, x: number, z: number, r: number, h: number, gap: number, inLane = false): Item | null => {
      if (z < z0 + 0.3 || z > z1 - 0.3 || Math.abs(x) > FIELD_W / 2 - 3) return null;
      if (SOLID[kind] && !inLane && Math.abs(x - lane(z)) < half + r) return null;
      if (kind !== 'pylon' && Math.abs(x - this.liftX) < 2.6) return null;
      for (const it of c.items) {
        if (it.kind === 'gate') continue; // gates are invisible lines, not things
        const m = Math.max(it.rx, it.rz) + r + gap;
        if ((it.x - x) ** 2 + (it.z - z) ** 2 < m * m) return null;
      }
      const obj = this.pools[kind]?.get() ?? null;
      if (kind !== 'gate' && !obj) return null; // pool exhausted: skip, never leave an invisible obstacle
      const it = this.spareItems.pop() ?? ({} as Item);
      Object.assign(it, { kind, x, z, rx: r, rz: r, h, obj, hit: false, wob: 0 });
      c.items.push(it);
      if (obj) {
        obj.visible = true;
        obj.rotation.set(0, 0, 0);
        obj.scale.setScalar(1);
        this.cam.place(obj, x, z);
      }
      return it;
    };
    // Natural shapes: pick a variant, scale and spin it.
    const nature = (kind: 'pine' | 'bare' | 'rock' | 'mound', list: Variant[], x: number, z: number, gap: number, inLane = false, shadow = true) => {
      const v = rng.pick(list);
      const s = rng.range(0.85, 1.15);
      const it = put(kind, x, z, v.r * s, v.h * s, gap, inLane);
      if (!it?.obj) return it;
      const m = it.obj as THREE.Mesh;
      m.geometry = v.geo;
      m.scale.setScalar(s);
      m.rotation.y = rng.range(0, Math.PI * 2);
      m.castShadow = shadow;
      return it;
    };
    const tree = (x: number, z: number, gap: number, shadow = true) =>
      rng.chance(0.82) ? nature('pine', shapes.pines, x, z, gap, false, shadow) : nature('bare', shapes.bares, x, z, gap, false, shadow);
    const scatter = (n: number, fn: (x: number, z: number) => unknown, xr = 34) => {
      for (let i = 0; i < Math.round(n); i++) fn(rng.range(-xr, xr), ry());
    };
    const patch = (kind: number, x: number, z: number, rx: number, rz: number) => {
      if (z - rz * 1.2 < z0 || z + rz * 1.2 > z1) return; // keep patches inside their own tile
      this.patches.push({ kind, x, z, rx, rz, w0: rng.range(0, 6.28), w1: rng.range(0, 6.28), w2: rng.range(0, 6.28) });
    };

    // 1. A chairlift runs down one side of some zones, a pylon every PYLON_GAP metres.
    this.liftX = NaN;
    const zone = Math.floor(k / LIFT_ZONE);
    const lr = new RNG(hash(this.seed, zone, 2));
    if (lr.chance(zone === 0 ? 1 : 0.6)) {
      this.liftX = (lr.chance(0.5) ? 1 : -1) * lr.range(25.5, 30);
      const zs = zone * LIFT_ZONE * CHUNK + 6;
      const ze = (zone + 1) * LIFT_ZONE * CHUNK - 6;
      for (let z = zs; z < ze; z += PYLON_GAP) {
        if (z < z0 || z >= z1) continue;
        const it = put('pylon', this.liftX, z, 0.45, 99, 0, true);
        if (it?.obj) {
          (it.obj.userData.cables as THREE.Object3D).visible = z > zs; // the top pylon has nothing above it
          it.wob = lr.next();
        }
      }
    }

    // 2. Now and then a lodge beside the run (and one at the very top).
    const sec = Math.floor(k / SECTION);
    const lodgeRng = new RNG(hash(this.seed, sec, 3));
    if (k === -1) {
      const it = put('lodge', -15, z0 + 23, 5.4, 99, 0, true); // just above the start, in view on the title screen
      if (it) it.rz = 3.8;
    } else if (sec > 1 && k % SECTION === 1 && lodgeRng.chance(0.22)) {
      const side = Number.isNaN(this.liftX) ? (lodgeRng.chance(0.5) ? 1 : -1) : -Math.sign(this.liftX);
      const it = put('lodge', side * lodgeRng.range(31, 33), z0 + 16, 5.4, 99, 0);
      if (it) it.rz = 3.8;
    }

    // 3. The section's own character.
    switch (biome) {
      case 'start':
        if (k >= 1) scatter(3, (x, z) => tree(x, z, 1.5));
        scatter(2, (x, z) => nature('mound', shapes.mounds, x, z, 1, true));
        break;
      case 'powder': {
        for (let i = 0; i < 3; i++) patch(POWDER, rng.range(-26, 26), z0 + 6 + i * 10 + rng.range(-2, 2), rng.range(5, 11), rng.range(2.6, 4.6));
        // Trees grow in little family clusters.
        for (let i = 0; i < Math.round(1 + dens * 2); i++) {
          const cx = rng.range(-32, 32);
          const cz = ry();
          for (let j = 0; j < rng.int(3, 6); j++) tree(cx + rng.range(-4, 4), cz + rng.range(-4, 4), 0.6);
        }
        scatter(3 * dens, (x, z) => nature('mound', shapes.mounds, x, z, 1.2, true));
        break;
      }
      case 'forest':
        scatter(30 * dens, (x, z) => tree(x, z, 0.7));
        scatter(3 * dens, (x, z) => nature('rock', shapes.rocks, x, z, 0.8));
        break;
      case 'moguls': {
        // A field of bumps: offset rows, like the bumps skiers carve on steep runs.
        for (let row = 0, z = z0 + 2; z < z1 - 1; z += 3.4, row++) {
          for (let x = -16 + (row % 2) * 1.9; x < 16; x += 3.8) {
            if (rng.chance(0.82)) nature('mound', shapes.mounds, lane(z) + x + rng.range(-0.5, 0.5), z + rng.range(-0.4, 0.4), 0.1, true);
          }
        }
        scatter(8 * dens, (x, z) => tree(x, z, 1));
        break;
      }
      case 'rocks':
        scatter(14 * dens, (x, z) => {
          // Small rocks may sit in the lane: you can jump them.
          const small = rng.chance(0.3);
          const list = small ? shapes.rocks.slice(0, 2) : shapes.rocks;
          return nature('rock', list, x, z, 0.9, small && rng.chance(0.5));
        });
        scatter(3, (x, z) => nature('mound', shapes.mounds, x, z, 1, true));
        scatter(5 * dens, (x, z) => tree(x, z, 1));
        break;
      case 'slalom': {
        // A gate every 8 m, alternating sides of the lane: ski between the poles.
        for (let z = Math.ceil(z0 / 8) * 8 + 4; z < z1 - 1; z += 8) {
          const n = Math.round(z / 8);
          const side = n % 2 ? 1 : -1;
          const gx = lane(z) + side * Math.min(4.5, half - 2);
          const color = n % 2 ? 0xd8453c : 0x3a6aa8;
          put('gate', gx, z, 1.7, 0, 0, true);
          for (const s of [-1, 1]) {
            const it = put('flag', gx + s * 1.7, z, 0.25, 1.9, 0, true);
            const pen = it?.obj?.userData.pennant as THREE.Mesh | undefined;
            if (pen) {
              pen.material = lam(color);
              pen.position.x = -s * 0.45;
            }
          }
        }
        scatter(8 * dens, (x, z) => tree(x, z, 1));
        break;
      }
      case 'jumps': {
        const zr = z0 + rng.range(4, 10);
        const ramp = (z: number) => {
          const it = put('ramp', lane(z) + rng.range(-2.5, 2.5), z, RAMP.w / 2, RAMP.h, 1, true);
          if (it) it.rz = RAMP.len / 2;
        };
        ramp(zr);
        if (dens > 0.6) ramp(zr + 16);
        scatter(4, (x, z) => nature('mound', shapes.mounds, x, z, 1.5, true));
        scatter(10 * dens, (x, z) => tree(x, z, 1));
        break;
      }
      case 'pond': {
        const zc = z0 + 16;
        const px = lane(zc) + rng.range(-5, 5);
        const rx = rng.range(7, 11);
        const rz = rng.range(4, 6.2);
        patch(ICE, px, zc, rx, rz);
        // Rocks and trees ring the pond, outside the lane.
        for (let i = 0; i < 10; i++) {
          const a = rng.range(0, Math.PI * 2);
          const x = px + Math.cos(a) * rx * 1.25;
          const z = zc + Math.sin(a) * rz * 1.3;
          if (rng.chance(0.5)) nature('rock', shapes.rocks, x, z, 0.5);
          else tree(x, z, 0.5);
        }
        scatter(6 * dens, (x, z) => tree(x, z, 1));
        break;
      }
    }
    // A few strays everywhere past the start: loose rocks and drifts.
    if (biome !== 'start') {
      scatter(2 * dens, (x, z) => nature('rock', shapes.rocks, x, z, 1));
      scatter(1.5, (x, z) => nature('mound', shapes.mounds, x, z, 1, true));
    }

    // 4. The forest walls along both sides of the run: a ragged dense edge, then
    // sparser trees out to the edge of the screen (those skip shadows to save time).
    const xMax = hx + 22;
    for (const side of [-1, 1]) {
      for (let z = z0 + rng.range(0, 1.5); z < z1; z += rng.range(2.2, 3.2)) {
        const edge = 35 + 5 * this.noise(z / 26, side * 5 + 20);
        for (let x = edge; x < edge + 6; x += rng.range(2.4, 3.4)) tree(side * (x + rng.range(-0.6, 0.6)), z + rng.range(-0.5, 0.5), 0.3);
        if (rng.chance(0.5)) for (let x = edge + 7; x < xMax; x += rng.range(4, 8)) if (rng.chance(0.6)) tree(side * x, z + rng.range(-1, 1), 0.3, false);
      }
    }

    // 5. Paint the snow tile for this chunk (powder, ice, groomed lane).
    const groomed = biome === 'slalom' || biome === 'start' || biome === 'jumps';
    this.field.paint(tile, z0, this.patches, groomed ? lane : null, half + 2, rng);
    return c;
  }
}
