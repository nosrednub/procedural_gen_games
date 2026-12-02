// The procedural mountain. It is cut into chunks CHUNK metres long; only the
// few chunks near the camera exist at any moment. Each chunk is generated from
// its own random stream, seeded by (seed, chunk number), so it always comes out
// the same no matter when or how fast you arrive: restart a seed and you ski the
// same mountain.
//
// Three layers decide what a chunk holds:
//  - its SECTION type (every 4 chunks): powder field, forest, moguls, rock
//    garden, slalom, jumps, frozen pond, terrain park, hill village;
//  - an optional SET PIECE across the slope that forces you to steer or jump:
//    tree walls and rock bands with one gap, crevasses and rivers with one
//    bridge, big ramps, a lodge to jump over, a ski-jump tower;
//  - a rare SECRET (rainbow powder, the yeti's cave, a balloon, a reindeer herd...).
// A meandering "lane" is always kept passable, so there is always a way down,
// but after the first few hundred metres it swings wide and narrows: skiing
// straight down stops being safe.
import * as THREE from 'three';
import { RNG, Noise2D, lerp, smoothstep } from '../../engine/rng';
import type { PixelCamera } from '../../engine/kit';
import { lam } from '../../engine/kit';
import { SnowField, SnowTile, Patch, CHUNK, FIELD_W, ICE, POWDER, RAINBOW, CREVASSE, WATER } from './snowfield';
import {
  Shapes, Variant, variantMesh, makeFlag, makeRamp, makeRail, makePylon, makeLodge, makeSnowman, makeFort, makePicnic,
  makeCave, makeBalloon, makeCollectible, makeWaver, makeGlowTree, PYLON_GAP, RAMPS, RAILS, SNOW_HEX, restoreProp, stepParts, breakUp, snapshot,
  LIFT_BOTTOM, LIFT_TOP, LIFT_BELOW_TOP,
} from './props';
import { FOLK, HERD, SKATERS, COCOA, Ctx } from './folk';
import { configurePylon, updatePylon } from './lift';
import { box } from '../../engine/kit';
import { arms, stride } from '../../engine/actors';
import type { Figure } from '../../engine/actors';

export type Kind =
  | 'pine' | 'bare' | 'rock' | 'mound' | 'flag' | 'gate' | 'ramp' | 'rail' | 'pylon' | 'lodge' | 'hut' | 'wall'
  | 'gap' | 'bridge' | 'folk' | 'snowman' | 'picnic' | 'fort' | 'cone' | 'balloon' | 'cave' | 'waver' | 'glowtree' | 'mark';
/** Kinds you tumble over (unless you're in the air above them). */
export const SOLID: Record<Kind, boolean> = {
  pine: true, bare: true, rock: true, pylon: true, lodge: true, hut: true, wall: true, glowtree: true, gap: true,
  mound: false, flag: false, gate: false, ramp: false, rail: false, bridge: false, folk: false, snowman: false,
  picnic: false, fort: false, cone: false, balloon: false, cave: false, waver: false, mark: false,
};

export interface Item {
  kind: Kind;
  /** Variant within the kind (ramp size, rail type, folk type, secret...). */
  sub: number;
  x: number;
  z: number;
  /** Collision ellipse (or box, for ramps, rails and gaps) half-sizes. */
  rx: number;
  rz: number;
  /** Height: a jump higher than this clears it. */
  h: number;
  obj: THREE.Object3D | null;
  /** Pool it came from. */
  key: string;
  /** Already bumped / passed / launched from (so it only counts once). */
  hit: boolean;
  /** Animation timer or phase. */
  wob: number;
  /** Motion, and a home point for things that circle or wait. */
  vx: number;
  vz: number;
  bx: number;
  bz: number;
  /** Section number (slalom gates count per section). */
  sec: number;
  /** Life state (0 normal, 1 fleeing, 2 gone, 3 buried) and two scratch numbers. */
  st: number;
  a: number;
  b: number;
}

export type Biome = 'start' | 'powder' | 'forest' | 'moguls' | 'rocks' | 'slalom' | 'jumps' | 'pond' | 'park' | 'village';
type Piece = 'treewall' | 'rockband' | 'gully' | 'river' | 'bigramp' | 'cornice' | 'roof' | 'tower' | 'rails';
type Secret = 'rainbow' | 'cave' | 'waterfall' | 'balloon' | 'fort' | 'herd' | 'waver' | 'snowflake';

/** Odds of each section type at distance d (metres). Harder types fade in. */
const BIOMES: [Biome, (d: number) => number][] = [
  ['powder', (d) => Math.max(0.8, 2.5 - d / 1500)],
  ['forest', () => 2],
  ['slalom', () => 1.3],
  ['jumps', () => 1.2],
  ['park', (d) => (d > 300 ? 1.3 : 0.4)],
  ['village', () => 1],
  ['moguls', (d) => (d > 250 ? 1.4 : 0)],
  ['pond', (d) => (d > 350 ? 1.1 : 0.3)],
  ['rocks', (d) => (d > 450 ? 1.5 : 0.2)],
];
const PIECES: [Piece, (d: number) => number][] = [
  ['treewall', () => 3],
  ['rockband', () => 2],
  ['rails', () => 1],
  ['bigramp', () => 1.2],
  ['cornice', () => 0.8],
  ['gully', (d) => (d > 700 ? 1.6 : 0)],
  ['river', (d) => (d > 1000 ? 1.1 : 0)],
  ['roof', (d) => (d > 900 ? 0.8 : 0)],
  ['tower', (d) => (d > 1600 ? 0.6 : 0)],
];
const BIG_JUMPS: Piece[] = ['roof', 'tower', 'bigramp'];
/** Chunks per section. */
export const SECTION = 4;
/** Chunks per chairlift zone. */
const LIFT_ZONE = 12;
/** Where the lane stops being a free ride. */
export const EASY_M = 400;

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

/** How busy the slope is at distance d: sparse at first, ramping up for kilometres. */
export const density = (d: number) => lerp(0.5, 2.1, smoothstep(150, 6000, d));

/** Weighted pick from a table of [thing, weight(d)]. */
function weighted<T>(rng: RNG, table: [T, (d: number) => number][], d: number): T {
  let r = rng.next() * table.reduce((a, [, w]) => a + w(d), 0);
  return (table.find(([, w]) => (r -= w(d)) < 0) ?? table[0])[0];
}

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

/** Glowing materials the props need (owned by main's Glows, so they brighten at night). */
export interface Mats {
  lamp: THREE.Material;
  window: THREE.Material;
  lights: THREE.Material[];
  gold: THREE.Material;
  cone: THREE.Material;
}

export class Slope {
  readonly live: Chunk[] = [];
  /** Slalom gates placed per section, so a perfect run can be recognised. */
  readonly gatesInSection = new Map<number, number>();
  /** Set by the game when a perfect slalom earns the hidden glade. */
  pendingGlade = false;
  private spareTiles: SnowTile[];
  private spareItems: Item[] = [];
  private pools = new Map<string, Pool>();
  private patches: Patch[] = [];
  private liftX = NaN;
  /** Landing corridors of ramps already placed (chunks are built in order, top to bottom). */
  private zones: { x: number; z0: number; z1: number }[] = [];
  private lanePhase: [number, number];

  constructor(
    private scene: THREE.Scene,
    private seed: number,
    private noise: Noise2D,
    private shapes: Shapes,
    private field: SnowField,
    private cam: PixelCamera,
    mats: Mats,
  ) {
    this.spareTiles = [...field.tiles];
    const rng = new RNG(seed ^ 0x9001);
    this.lanePhase = [rng.range(0, 6.28), rng.range(0, 6.28)];
    const pool = (key: string, make: () => THREE.Object3D, cap: number, warm = 0) => this.pools.set(key, new Pool(scene, make, cap, warm));
    pool('pine', variantMesh, 1400, 600);
    pool('bare', variantMesh, 300, 80);
    pool('rock', variantMesh, 600, 150);
    pool('mound', variantMesh, 300, 80);
    pool('flag', makeFlag, 120, 40);
    RAMPS.forEach((_, i) => pool(`ramp${i}`, () => makeRamp(i), [10, 6, 3, 3, 4, 2][i], 1));
    RAILS.forEach((_, i) => pool(`rail${i}`, () => makeRail(i), 14, 2));
    pool('pylon', () => makePylon(mats.lamp), 24, 8);
    pool('lodge', () => makeLodge(mats.window), 6, 2);
    pool('hut', () => makeLodge(mats.window, true), 4, 1);
    pool('bridge', () => {
      const g = new THREE.Group();
      for (let x = -3.6; x <= 3.6; x += 0.6) box(0.5, 0.18, 4.2, 0x8a6a4a, x, 0, 0, g);
      for (const x of [-3.9, 3.9]) box(0.12, 0.9, 4.2, 0x6a4a35, x, 0, 0, g);
      box(7.6, 0.06, 4.0, SNOW_HEX, 0, 0.18, 0, g);
      return g;
    }, 6, 1);
    FOLK.forEach((f, i) =>
      pool(`folk${i}`, () => {
        const g = f.make(rng.fork());
        snapshot(g);
        return g;
      }, i === HERD ? 2 : 8, 1),
    );
    pool('snowman', () => makeSnowman(rng.fork()), 10, 2);
    pool('picnic', () => makePicnic(rng.fork()), 4, 1);
    pool('fort', makeFort, 3, 1);
    pool('cone', () => makeCollectible(mats.cone, mats.gold, false), 80, 20);
    pool('gold', () => makeCollectible(mats.cone, mats.gold, true), 3, 1);
    pool('balloon', () => makeBalloon(rng.fork()), 2, 1);
    pool('cave', () => makeCave(noise, rng.fork()), 2, 1);
    pool('waver', () => makeWaver(noise, rng.fork()), 2, 1);
    pool('glowtree', () => makeGlowTree(shapes, rng.fork(), mats.lights), 40, 10);
  }

  /**
   * Centre of the always-passable lane at z: two slow sine waves with seeded
   * phases. Sines are smooth and their steepness is bounded (amplitude x
   * frequency), so the lane never swings faster than a skier can follow; and a
   * sine spends most of its time near its peaks, so the lane is usually off to
   * one side and a straight-down line runs into trouble.
   */
  lane(z: number): number {
    const f = smoothstep(EASY_M - 150, 3000, z);
    const [p1, p2] = this.lanePhase;
    const v = 0.62 * Math.sin((z / 260) * Math.PI * 2 + p1) + 0.38 * Math.sin((z / 150) * Math.PI * 2 + p2);
    return v * lerp(11, 22, f) * smoothstep(0, 160, z);
  }

  /** Half-width of the lane: generous at the top, narrowing as you go. */
  laneHalf(z: number): number {
    return z < EASY_M ? lerp(9, 6, smoothstep(0, EASY_M, z)) : lerp(6, 3.6, smoothstep(EASY_M, 6000, z));
  }

  /** Section type for chunk k. Never the same twice in a row (if it can help it). */
  biomeOf(k: number): Biome {
    const s = Math.floor(k / SECTION);
    if (s <= 0) return 'start';
    const pick = (s: number, nth: number): Biome => {
      const rng = new RNG(hash(this.seed, s, 101));
      let b: Biome = 'powder';
      for (let i = 0; i <= nth; i++) b = weighted(rng, BIOMES, s * SECTION * CHUNK);
      return b;
    };
    const b = pick(s, 0);
    return s > 1 && b === pick(s - 1, 0) ? pick(s, 1) : b;
  }

  /** The set piece across chunk k, if any. A pure function of (seed, k), so neighbours can ask. */
  pieceOf(k: number, check = true): Piece | null {
    const d = k * CHUNK;
    if (d < EASY_M) return null;
    const rng = new RNG(hash(this.seed, k, 7));
    if (!rng.chance(lerp(0.55, 0.85, smoothstep(EASY_M, 5000, d)))) return null;
    const p = weighted(rng, PIECES, d);
    // Never two big jumps in a row: the landing zone needs to be clear.
    if (check && BIG_JUMPS.includes(p) && [this.pieceOf(k - 1, false), this.pieceOf(k - 2, false)].some((q) => q && BIG_JUMPS.includes(q))) return 'treewall';
    return p;
  }

  /** A rare secret in chunk k (also pure). */
  secretOf(k: number): Secret | null {
    const d = k * CHUNK;
    if (d < 600) return null;
    const rng = new RNG(hash(this.seed, k, 9));
    if (!rng.chance(0.035)) return null;
    const list: Secret[] = ['rainbow', 'balloon', 'fort', 'herd', 'waver', 'snowflake', 'fort', 'rainbow'];
    if (d > 1500) list.push('cave', 'cave');
    if (d > 2000) list.push('waterfall', 'waterfall');
    return rng.pick(list);
  }

  /** Where a big jump launched in chunk k lands: a corridor kept clear of solid things. */
  private landing(k: number): { x: number; z0: number; z1: number } | null {
    const p = this.pieceOf(k);
    if (!p || !BIG_JUMPS.includes(p)) return null;
    const zr = k * CHUNK + 8;
    return { x: this.lane(zr), z0: zr - 4, z1: zr + (p === 'tower' ? 90 : p === 'roof' ? 70 : 45) };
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
    this.gatesInSection.clear();
    this.pendingGlade = false;
    this.zones.length = 0;
  }

  private release(c: Chunk): void {
    for (const it of c.items) {
      if (it.obj) this.pools.get(it.key)?.put(it.obj);
      it.obj = null;
      this.spareItems.push(it);
    }
    c.items.length = 0;
    c.tile.mesh.visible = false;
    c.tile.z0 = -1e9; // so surface lookups never find a spare tile
    this.spareTiles.push(c.tile);
  }

  /** The picnicker jumps up and runs from `fromX` (the food stays where it was until someone takes it). */
  startle(it: Item, fromX: number): void {
    if (it.kind !== 'picnic' || it.sub !== 0) return;
    it.sub = 1;
    it.vx = it.x >= fromX ? 1 : -1;
    it.wob = 0;
  }

  /** A snowman or fort breaks into its pieces and leaves a mound. */
  smash(it: Item, fromX: number, fromZ: number, power: number): void {
    const o = it.obj;
    if (!o || !o.userData.parts) return;
    it.sub = 1;
    (o.userData.head as THREE.Object3D | undefined) && ((o.userData.head as THREE.Object3D).visible = true);
    // Fly away from the point of impact (positions are local to the prop).
    breakUp(o, fromX - it.x, fromZ - it.z, power);
  }

  /** Per-frame life: people and animals move, flags wobble, chairs ride, pieces roll. */
  update(dt: number, t: number, ctx: Ctx): void {
    const { cam } = this;
    for (const c of this.live) {
      for (const it of c.items) {
        const o = it.obj;
        if (!o) continue;
        switch (it.kind) {
          case 'flag':
            if (it.wob > 0) {
              it.wob = Math.max(0, it.wob - dt);
              o.rotation.z = Math.sin(it.wob * 14) * it.wob * 0.5;
            }
            break;
          case 'pylon':
            updatePylon(o, t);
            break;
          case 'cone': {
            const s = o.userData.spin as THREE.Object3D;
            if (it.st >= 5) {
              this.hangingCone(it, o, dt, t, ctx);
              break;
            }
            if (it.key === 'cone') (o.userData.hang as THREE.Object3D).visible = false;
            if (it.hit) {
              // Flies to the skier's pack, then is gone.
              if (it.wob > 0) {
                it.wob -= dt;
                const u = 1 - Math.max(0, it.wob) / 0.4;
                const e = u * u;
                cam.place(o, it.x + (ctx.px - it.x) * e, it.z + (ctx.pz - it.z) * e, Math.sin(u * Math.PI) * 1.2 + e * (1.3 + ctx.py));
                o.scale.setScalar(1 - 0.6 * e);
                if (it.wob <= 0) o.visible = false;
              }
            } else if (it.sub === 1) s.rotation.y = t * 1.5 + it.bx; // the snowflake glints
            else s.scale.setScalar(1 + Math.sin(t * 3 + it.bx) * 0.06);
            break;
          }
          case 'snowman':
          case 'fort':
            stepParts(o, dt);
            break;
          case 'waver': {
            // Waves only as you pass.
            const f = o.userData.fig as Figure;
            const near = Math.abs(ctx.pz - it.z) < 22 && ctx.pz > it.z - 18;
            arms(f, 0, near ? -2.6 + Math.sin(t * 6) * 0.4 : -0.1);
            f.group.rotation.y = Math.atan2(ctx.px - it.x, ctx.pz - it.z);
            break;
          }
          case 'picnic': {
            const f = o.userData.fig as Figure;
            if (it.sub === 0) {
              arms(f, -1.2 + Math.sin(t * 2 + it.bx) * 0.3);
              break;
            }
            // Scrambles away from whatever frightened them, until off screen.
            if (f.group.visible) {
              f.group.position.x += it.vx * 4.6 * dt;
              f.group.position.z += 0.8 * dt;
              f.group.rotation.y = it.vx > 0 ? Math.PI / 2 : -Math.PI / 2;
              stride(f, Math.sin(t * 11) * 0.8);
              if (!cam.sees(it.x + f.group.position.x, it.z + f.group.position.z, 3)) f.group.visible = false;
            }
            break;
          }
          case 'balloon':
            this.balloon(it, dt, t, ctx);
            break;
          case 'folk':
            if (!this.flee(it, dt, t, ctx)) FOLK[it.sub].update(it, dt, t, ctx);
            cam.place(o, it.x, it.z);
            break;
        }
      }
    }
    this.rehome();
  }

  /** A cone on a pine's branch: it sways, and drops when the skier is near (st 5 hanging, 6 falling; a = height, b = fall speed). */
  private hangingCone(it: Item, o: THREE.Object3D, dt: number, t: number, ctx: Ctx): void {
    const hang = o.userData.hang as THREE.Object3D;
    if (it.st === 5) {
      hang.visible = true;
      o.rotation.z = Math.sin(t * 1.7 + it.bx) * 0.1;
      o.rotation.x = Math.sin(t * 1.3 + it.bx * 2) * 0.08;
      if (it.z - ctx.pz < 22 && it.z - ctx.pz > -6) (it.st = 6), (it.b = 0);
    } else {
      // Shaken loose: it falls, bounces once, and lies where it will be picked up.
      it.b += 16 * dt;
      it.a -= it.b * dt;
      if (it.a <= 0) {
        it.a = 0;
        if (it.b > 3) it.b *= -0.3;
        else {
          it.st = 0;
          it.hit = false;
          hang.visible = false;
          o.rotation.set(0, 0, 0);
        }
      }
      if (it.st === 6) hang.visible = it.a > 0.5;
    }
    this.cam.place(o, it.x, it.z, it.a);
  }

  /** Standing folk run from an avalanche front, tumble as it reaches them and are buried. Returns true if handled. */
  private flee(it: Item, dt: number, t: number, ctx: Ctx): boolean {
    if (it.st === 3) return true;
    const o = it.obj!;
    const fl = o.userData.figs as Figure[];
    if (!fl.length) return false;
    if (it.st === 0) {
      if (!ctx.avOn || !(it.sub === 5 || it.sub === 6 || it.sub === COCOA)) return false;
      const d = it.z - ctx.avZ;
      if (d > 22 || d < 0) return false;
      it.st = 1;
      it.a = it.x >= ctx.px ? 1 : -1;
      o.rotation.y = 0;
    }
    if (it.st !== 1) return false;
    let d = 0;
    fl.forEach((f, i) => {
      const g = f.group;
      g.position.x += it.a * 4.6 * dt;
      g.position.z += 6.2 * dt;
      d = it.z + g.position.z - ctx.avZ;
      const fall = Math.min(1, Math.max(0, (0.8 - d) / 1.2));
      g.rotation.y = Math.atan2(it.a * 4.6, 6.2);
      g.rotation.z = fall * 1.45;
      if (fall > 0) arms(f, -2.6, -2.2);
      else stride(f, Math.sin(t * 14 + i * 1.7) * 0.9);
    });
    if (d < -2.4) {
      it.st = 3;
      for (const f of fl) f.group.visible = false;
    }
    return true;
  }

  /** Moving things belong to the chunk they are in, so they live and are released with it. */
  private rehome(): void {
    for (const c of this.live) {
      for (let i = c.items.length - 1; i >= 0; i--) {
        const it = c.items[i];
        if (it.kind !== 'folk' && it.kind !== 'balloon') continue;
        if (it.z >= c.z0 && it.z < c.z0 + CHUNK) continue;
        c.items.splice(i, 1);
        const d = this.live.find((q) => it.z >= q.z0 && it.z < q.z0 + CHUNK);
        if (d) d.items.push(it);
        else {
          // Left the loaded mountain altogether (off screen): hand it back.
          if (it.obj) this.pools.get(it.key)?.put(it.obj);
          it.obj = null;
          this.spareItems.push(it);
        }
      }
    }
  }

  /** Pad, inflate, lift off, drift, come down (st 0 pad, 1 inflating, 2 flying, 3 landing, 4 landed). */
  private balloon(it: Item, dt: number, t: number, ctx: Ctx): void {
    const o = it.obj!;
    const body = o.userData.body as THREE.Object3D;
    const env = o.userData.env as THREE.Object3D;
    const GROUND = -7.1;
    let lift = 0;
    let fill = 1;
    switch (it.st) {
      case 0:
        lift = GROUND;
        fill = 0.25;
        if (ctx.pz > it.z - 42 && ctx.pz < it.z + 12) {
          it.st = 1;
          it.a = 0;
        }
        break;
      case 1: {
        it.a += dt;
        // Inflates for three seconds, then rises off the pad.
        fill = 0.25 + 0.75 * Math.min(1, it.a / 3);
        lift = GROUND + 7.1 * smoothstep(3, 6, it.a);
        if (it.a > 3) it.vz = 5 * smoothstep(3.5, 6, it.a);
        if (it.a >= 6) {
          it.st = 2;
          it.b = 0;
        }
        break;
      }
      case 2:
        it.b += dt;
        if (it.b > 22 && !it.hit) it.st = 3;
        break;
      case 3:
        // Coming down: slows, sinks to the snow, settles.
        it.vz = Math.max(0, it.vz - 1.3 * dt);
        lift = Math.max(GROUND, (body.position.y || 0) - 1.7 * dt);
        if (lift <= GROUND) {
          it.st = 4;
          it.a = 0;
          it.vz = 0;
        }
        break;
      default:
        it.a += dt;
        lift = GROUND;
        fill = 1 - 0.75 * Math.min(1, it.a / 3);
    }
    if (it.st === 2) lift = 0;
    it.z += it.vz * dt;
    if (it.st !== 0 && it.st !== 4) it.x += Math.sin(t * 0.3 + it.bx) * dt;
    this.cam.place(o, it.x, it.z);
    body.position.y = lift;
    // The envelope grows from the basket upward.
    env.scale.set(fill, fill, fill);
    env.position.y = 8.55 + 3.45 * fill;
    void ctx;
  }

  // ---- Generation ----------------------------------------------------------------

  private build(k: number, tile: SnowTile, hx: number): Chunk {
    const rng = new RNG(hash(this.seed, k, 1));
    const z0 = k * CHUNK;
    const z1 = z0 + CHUNK;
    const d = Math.max(0, z0);
    const dens = density(d);
    const biome = this.biomeOf(k);
    const sec = Math.floor(k / SECTION);
    const c: Chunk = { k, z0, tile, items: [], biome };
    const { shapes } = this;
    const lane = (z: number) => this.lane(z);
    const half = this.laneHalf(z0 + CHUNK / 2);
    const ry = () => rng.range(z0 + 1, z1 - 1);
    this.patches.length = 0;
    // A z band reserved for this chunk's set piece, and landing corridors of
    // big jumps launched in this chunk or the two before.
    let band0 = NaN;
    let band1 = NaN;
    const lands = [this.landing(k), this.landing(k - 1), this.landing(k - 2), ...this.zones.filter((zn) => zn.z1 > z0)];
    this.zones = this.zones.filter((zn) => zn.z1 > z0);

    // Try to put something at (x, z). Solid things stay out of the lane, the
    // lift corridor, landing zones, the set-piece band and the space around
    // anything already placed. `force` skips those rules (the set piece itself).
    const put = (kind: Kind, key: string, x: number, z: number, r: number, h: number, gap: number, inLane = false, force = false): Item | null => {
      if (z < z0 + 0.3 || z > z1 - 0.3 || Math.abs(x) > FIELD_W / 2 - 3) return null;
      if (!force) {
        if (SOLID[kind] && !inLane && Math.abs(x - lane(z)) < half + r) return null;
        if (kind !== 'pylon' && Math.abs(x - this.liftX) < 2.6) return null;
        if (z > band0 - 2 && z < band1 + 2 && Math.abs(x) < 40) return null;
        if (SOLID[kind]) for (const L of lands) if (L && z > L.z0 && z < L.z1 && Math.abs(x - L.x) < 7 + r) return null;
        for (const it of c.items) {
          if (it.kind === 'gate' || it.kind === 'gap' || it.kind === 'mark') continue;
          const m = Math.max(it.rx, it.rz) + r + gap;
          if ((it.x - x) ** 2 + (it.z - z) ** 2 < m * m) return null;
        }
      }
      const obj = key ? this.pools.get(key)?.get() ?? null : null;
      if (key && !obj) return null; // pool exhausted: skip, never leave an invisible obstacle
      const it = this.spareItems.pop() ?? ({} as Item);
      Object.assign(it, { kind, sub: 0, x, z, rx: r, rz: r, h, obj, key, hit: false, wob: 0, vx: 0, vz: 0, bx: x, bz: z, sec, st: 0, a: 0, b: 0 });
      c.items.push(it);
      if (obj) {
        restoreProp(obj);
        obj.visible = true;
        obj.rotation.set(0, 0, 0);
        obj.scale.setScalar(1);
        this.cam.place(obj, x, z);
      }
      return it;
    };
    // Natural shapes: pick a variant, scale and spin it.
    const nature = (kind: 'pine' | 'bare' | 'rock' | 'mound', list: Variant[], x: number, z: number, gap: number, inLane = false, shadow = true, force = false) => {
      const v = rng.pick(list);
      const s = rng.range(0.85, 1.15);
      const it = put(kind, kind, x, z, v.r * s, v.h * s, gap, inLane, force);
      if (!it?.obj) return it;
      const m = it.obj as THREE.Mesh;
      m.geometry = v.geo;
      m.scale.setScalar(s);
      m.rotation.y = rng.range(0, Math.PI * 2);
      m.castShadow = shadow;
      return it;
    };
    const tree = (x: number, z: number, gap: number, shadow = true, force = false) =>
      rng.chance(0.82) ? nature('pine', shapes.pines, x, z, gap, false, shadow, force) : nature('bare', shapes.bares, x, z, gap, false, shadow, force);
    const scatter = (n: number, fn: (x: number, z: number) => unknown, xr = 34) => {
      for (let i = 0; i < Math.round(n); i++) fn(rng.range(-xr, xr), ry());
    };
    const patch = (kind: number, x: number, z: number, rx: number, rz: number, rect = false) => {
      if (!rect && (z - rz * 1.2 < z0 || z + rz * 1.2 > z1)) return; // keep patches inside their own tile
      this.patches.push({ kind, x, z, rx, rz, w0: rng.range(0, 6.28), w1: rng.range(0, 6.28), w2: rng.range(0, 6.28), rect });
    };
    const ramp = (sub: number, x: number, z: number, force = false) => {
      const r = RAMPS[sub];
      const it = put('ramp', `ramp${sub}`, x, z, r.w / 2, r.h, 1, true, force);
      if (it) {
        it.sub = sub;
        it.rz = r.len / 2;
        // Keep the landing clear of anything solid (later chunks honour it too).
        const zone = { x, z0: z - 2, z1: z + (sub === 0 ? 26 : 45) };
        this.zones.push(zone);
        lands.push(zone);
      }
      return it;
    };
    const rail = (sub: number, x: number, z: number, force = false) => {
      const it = put('rail', `rail${sub}`, x, z, 0.4, RAILS[sub].h, 1, true, force);
      if (it) {
        it.sub = sub;
        it.rz = RAILS[sub].len / 2;
      }
      return it;
    };
    const folk = (sub: number, x: number, z: number, force = false) => {
      const f = FOLK[sub];
      const it = put('folk', `folk${sub}`, x, z, f.rx, 2, 1, true, force);
      if (it) {
        it.sub = sub;
        it.rz = f.rz;
        it.bx = sub === SKATERS ? x : rng.range(0, 6.28);
        f.start(it, rng);
        if (it.obj) it.obj.rotation.y = 0;
      }
      return it;
    };
    const cones = (x: number, z: number, n: number, dx: number) => {
      for (let i = 0; i < n; i++) {
        const it = put('cone', 'cone', x + dx * i, z + i * 2.6, 0.7, 0, 0, true, true);
        if (it) it.bx = i;
      }
    };

    // 1. A chairlift runs down one side of some zones, a pylon every PYLON_GAP metres.
    this.liftX = NaN;
    const stations: { x: number; z: number }[] = []; // station clearings in this chunk: set pieces keep out of them
    const zone = Math.floor(k / LIFT_ZONE);
    const lr = new RNG(hash(this.seed, zone, 2));
    if (lr.chance(zone === 0 ? 1 : 0.6)) {
      this.liftX = (lr.chance(0.5) ? 1 : -1) * lr.range(31, 34);
      const zs = zone * LIFT_ZONE * CHUNK + 6;
      const ze = (zone + 1) * LIFT_ZONE * CHUNK - 6;
      const M = Math.ceil((ze - zs) / PYLON_GAP) - 1;
      const out = Math.sign(this.liftX);
      for (let i = 0, z = zs; z < ze; z += PYLON_GAP, i++) {
        if (z < z0 || z >= z1) continue;
        const it = put('pylon', 'pylon', this.liftX, z, 0.45, 99, 0, true, true);
        if (it?.obj) {
          const flags = (i === 0 ? LIFT_TOP : 0) | (i === M ? LIFT_BOTTOM : 0) | (i === 1 ? LIFT_BELOW_TOP : 0);
          (it.obj.userData.cables as THREE.Object3D).visible = i > 0; // the top station has no span above it
          configurePylon(it.obj, flags, M - i, M, zone, out);
          if (flags & (LIFT_TOP | LIFT_BOTTOM)) {
            // The station spans the wheel and its house on the outward side.
            // The exclusion circle (trees keep out of max(rx, rz) round it) covers the whole house,
            // so the station stands in a clearing, never among the trees.
            it.x = this.liftX + out * 4.0;
            stations.push({ x: it.x, z: z });
            it.rx = 6.2;
            it.rz = 2.8;
          }
        }
      }
    }

    // 2. A lodge at the very top, and now and then beside the run.
    const lodgeRng = new RNG(hash(this.seed, sec, 3));
    if (k === -1) {
      const it = put('lodge', 'lodge', -15, z0 + 23, 5.4, 6.8, 0, true, true);
      if (it) it.rz = 3.8;
    } else if (sec > 1 && k % SECTION === 1 && lodgeRng.chance(0.25)) {
      const side = Number.isNaN(this.liftX) ? (lodgeRng.chance(0.5) ? 1 : -1) : -Math.sign(this.liftX);
      const it = put('lodge', 'lodge', side * lodgeRng.range(30, 33), z0 + 16, 5.4, 6.8, 0);
      if (it) it.rz = 3.8;
    }

    // 3. The set piece: something across the slope you must steer through or jump.
    const piece = this.pieceOf(k);
    if (piece) {
      const zc = z0 + rng.range(12, 20);
      const zr = z0 + 8;
      const lx = lane(zc);
      const gapHalf = Math.max(3, half);
      // A row across the whole slope at depth z, leaving one gap where the lane is.
      const across = (z: number, step: number, fn: (x: number, z: number) => void) => {
        for (let x = -40 + rng.range(0, step); x <= 40; x += step) {
          const zz = z + rng.range(-0.6, 0.6);
          if (Math.abs(x - lane(zz)) <= gapHalf + 1.2) continue;
          // The station's clearing wins over the wall (its ellipse, plus a margin for a tree's crown).
          if (stations.some((st) => ((x - st.x) / 7.2) ** 2 + ((zz - st.z) / 4.2) ** 2 < 1)) continue;
          fn(x, zz);
        }
      };
      switch (piece) {
        case 'treewall':
          across(zc, 2.3, (x, z) => tree(x, z, 0, true, true));
          across(zc + 2.6, 2.3, (x, z) => rng.chance(0.6) && tree(x, z, 0, true, true));
          band0 = zc - 1;
          band1 = zc + 3;
          break;
        case 'rockband':
          across(zc, 2.6, (x, z) => nature('rock', shapes.rocks.slice(2), x, z, 0, false, true, true));
          band0 = zc - 1.5;
          band1 = zc + 1.5;
          break;
        case 'gully':
        case 'river': {
          // A band across the whole slope with one bridge where the lane crosses.
          const kind = piece === 'river' ? WATER : CREVASSE;
          const rz = piece === 'river' ? 2.2 : 1.6;
          const bw = Math.max(2.6, half);
          const L = (-60 + lx - bw) / 2;
          const R = (60 + lx + bw) / 2;
          patch(kind, L, zc, (lx - bw + 60) / 2, rz, true);
          patch(kind, R, zc, (60 - lx - bw) / 2, rz, true);
          const a = put('gap', '', L, zc, (lx - bw + 60) / 2, 0.1, 0, true, true);
          const b = put('gap', '', R, zc, (60 - lx - bw) / 2, 0.1, 0, true, true);
          if (a) a.rz = rz;
          if (b) b.rz = rz;
          if (piece === 'river') {
            const br = put('bridge', 'bridge', lx, zc, 0.1, 0, 0, true, true);
            if (br?.obj) br.obj.scale.set(bw / 3.8, 1, 1);
          } else patch(POWDER, lx, zc, bw * 0.9, rz * 1.3); // a snow bridge
          // A kicker off to one side for those who'd rather jump it.
          ramp(0, lx + (rng.chance(0.5) ? 1 : -1) * rng.range(9, 14), zc - 7, true);
          band0 = zc - rz - 1;
          band1 = zc + rz + 1;
          break;
        }
        case 'bigramp':
          ramp(1, lane(zr), zr, true);
          break;
        case 'cornice':
          ramp(4, lane(zr), zr, true);
          break;
        case 'roof': {
          // A big ramp straight at a lodge: fly over the roof (slow-motion at the top).
          const x = lane(zr);
          ramp(2, x, zr, true);
          const it = put('lodge', 'lodge', x, zr + RAMPS[2].len / 2 + 11, 5.4, 6.8, 0, true, true);
          if (it) {
            it.rz = 3.8;
            it.sub = 1; // a lodge you're meant to jump
          }
          break;
        }
        case 'tower':
          ramp(5, lane(zr), zr + 2, true);
          break;
        case 'rails':
          for (let i = 0; i < 3; i++) rail(rng.int(0, 3), lane(zr + i * 9) + rng.range(-1.5, 1.5), zr + i * 9, true);
          break;
      }
    }

    // 4. A rare secret.
    const secret = this.secretOf(k);
    if (secret) {
      const zs = z0 + 22;
      const x = lane(zs);
      switch (secret) {
        case 'rainbow':
          patch(RAINBOW, x, zs - 6, rng.range(6, 9), 3.2);
          break;
        case 'cave': {
          const it = put('cave', 'cave', x, zs - 6, 3, 99, 0, true, true);
          if (it) it.rz = 6;
          for (const s of [-1, 1]) {
            const w = put('wall', '', x + s * 4.4, zs - 6, 1.3, 6, 0, true, true);
            if (w) w.rz = 6;
          }
          break;
        }
        case 'waterfall':
          ramp(3, x, zs - 8, true);
          break;
        case 'balloon': {
          const it = put('balloon', 'balloon', x + rng.range(-3, 3), zs, 0.9, 99, 0, true, true);
          if (it) {
            it.vz = 0; // it waits on its pad until you come near
            it.bx = rng.range(0, 6);
          }
          break;
        }
        case 'fort':
          put('fort', 'fort', x, zs - 4, 2.2, 1.2, 0, true, true);
          break;
        case 'herd':
          folk(HERD, x + (rng.chance(0.5) ? 7 : -7), zs - 10, true);
          break;
        case 'waver': {
          const side = rng.chance(0.5) ? 1 : -1;
          put('waver', 'waver', side * (hx - 6), zs, 1.8, 99, 0, true, true);
          break;
        }
        case 'snowflake': {
          const it = put('cone', 'gold', x + rng.range(-2, 2), zs, 0.8, 0, 0, true, true);
          if (it) it.sub = 1;
          break;
        }
      }
    }
    if (this.pendingGlade && k > 2) {
      // The reward for a perfect slalom: a hidden glade of lit trees, with pine cones down the middle.
      this.pendingGlade = false;
      for (let i = 0; i < 18; i++) {
        const side = i % 2 ? 1 : -1;
        const z = z0 + 1 + (i >> 1) * 3.4;
        const it = put('glowtree', 'glowtree', lane(z) + side * (half + 2.5 + rng.range(0, 2)), z, 0.9, 7, 0, false, true);
        if (it?.obj) it.obj.rotation.y = rng.range(0, 6.28);
      }
      put('mark', '', lane(z0 + 16), z0 + 16, half + 1, 0, 0, true, true)!.sub = 1; // the glade's trigger
      cones(lane(z0 + 4), z0 + 4, 9, 0);
    }

    // 5. The section's own character, busier with distance.
    switch (biome) {
      case 'start':
        if (k >= 1) scatter(3, (x, z) => tree(x, z, 1.5));
        scatter(2, (x, z) => nature('mound', shapes.mounds, x, z, 1, true));
        if (k === 2) ramp(0, lane(z0 + 20) + 3, z0 + 20);
        if (k === 3) rail(0, lane(z0 + 12) - 2, z0 + 12);
        break;
      case 'powder':
        for (let i = 0; i < 3; i++) patch(POWDER, rng.range(-26, 26), z0 + 6 + i * 10 + rng.range(-2, 2), rng.range(5, 11), rng.range(2.6, 4.6));
        for (let i = 0; i < Math.round(1 + dens * 2.5); i++) {
          const cx = rng.range(-32, 32);
          const cz = ry();
          for (let j = 0; j < rng.int(3, 6); j++) tree(cx + rng.range(-4, 4), cz + rng.range(-4, 4), 0.6);
        }
        scatter(3 * dens, (x, z) => nature('mound', shapes.mounds, x, z, 1.2, true));
        break;
      case 'forest':
        scatter(30 * dens, (x, z) => tree(x, z, 0.7));
        scatter(3 * dens, (x, z) => nature('rock', shapes.rocks, x, z, 0.8));
        if (rng.chance(0.4)) rail(2, lane(z0 + 10) + rng.range(-2, 2), z0 + 10); // a fallen log across the path, ready to ride
        break;
      case 'moguls':
        for (let row = 0, z = z0 + 2; z < z1 - 1; z += 3.4, row++) {
          for (let x = -18 + (row % 2) * 1.9; x < 18; x += 3.8) {
            if (rng.chance(0.82)) nature('mound', shapes.mounds, lane(z) + x + rng.range(-0.5, 0.5), z + rng.range(-0.4, 0.4), 0.1, true);
          }
        }
        scatter(10 * dens, (x, z) => tree(x, z, 1));
        break;
      case 'rocks':
        scatter(16 * dens, (x, z) => {
          const small = rng.chance(0.3);
          const list = small ? shapes.rocks.slice(0, 2) : shapes.rocks;
          return nature('rock', list, x, z, 0.9, small && rng.chance(0.4));
        });
        scatter(3, (x, z) => nature('mound', shapes.mounds, x, z, 1, true));
        scatter(5 * dens, (x, z) => tree(x, z, 1));
        break;
      case 'slalom': {
        // A gate every 8 m, alternating sides of the lane: ski between the poles.
        for (let z = Math.ceil(z0 / 8) * 8 + 4; z < z1 - 1; z += 8) {
          const n = Math.round(z / 8);
          const side = n % 2 ? 1 : -1;
          const gx = lane(z) + side * Math.min(4.5, half - 1.5);
          const color = n % 2 ? 0xd8453c : 0x3a6aa8;
          if (!put('gate', '', gx, z, 1.7, 0, 0, true, true)) continue;
          this.gatesInSection.set(sec, (this.gatesInSection.get(sec) ?? 0) + 1);
          for (const s of [-1, 1]) {
            const it = put('flag', 'flag', gx + s * 1.7, z, 0.25, 2, 0, true, true);
            const pen = it?.obj?.userData.pennant as THREE.Mesh | undefined;
            if (pen) {
              pen.material = lam(color);
              pen.position.x = -s * 0.45;
            }
          }
        }
        scatter(10 * dens, (x, z) => tree(x, z, 1));
        break;
      }
      case 'jumps': {
        const zr = z0 + rng.range(4, 10);
        ramp(rng.chance(0.3 + dens * 0.2) ? 1 : 0, lane(zr) + rng.range(-1.5, 1.5), zr);
        ramp(0, lane(zr + 16) + rng.range(-2, 2), zr + 16);
        scatter(4, (x, z) => nature('mound', shapes.mounds, x, z, 1.5, true));
        scatter(12 * dens, (x, z) => tree(x, z, 1));
        break;
      }
      case 'park': {
        // A terrain park: benches, rails, logs and kickers lined up along the lane.
        for (let z = z0 + 3; z < z1 - 5; z += rng.range(7, 10)) {
          if (rng.chance(0.7)) rail(rng.int(0, 3), lane(z) + rng.range(-3, 3), z);
          else ramp(0, lane(z) + rng.range(-3, 3), z);
        }
        scatter(8 * dens, (x, z) => tree(x, z, 1));
        break;
      }
      case 'village': {
        // Hill life: a cocoa hut, snowmen, a picnic and people about.
        const side = rng.chance(0.5) ? 1 : -1;
        const hz = z0 + 14;
        const hut = put('hut', 'hut', lane(hz) + side * (half + 6), hz, 2.8, 4.6, 1);
        if (hut) {
          hut.rz = 2.2;
          folk(COCOA, hut.x, hz + 3.6, true);
        }
        for (let i = 0; i < 2; i++) {
          const z = ry();
          put('snowman', 'snowman', lane(z) + rng.range(-half - 4, half + 4), z, 0.7, 3, 1, true);
        }
        if (rng.chance(0.5)) {
          const z = ry();
          put('picnic', 'picnic', lane(z) - side * (half + rng.range(2, 6)), z, 1.4, 0.5, 1, true);
        }
        folk(rng.pick([0, 2, 5, 6]), lane(z0 + 6) - side * (half + 2), z0 + 6);
        scatter(6 * dens, (x, z) => tree(x, z, 1));
        break;
      }
      case 'pond': {
        const zc = z0 + 16;
        const px = lane(zc) + rng.range(-5, 5);
        const rx = rng.range(7, 11);
        const rz = rng.range(4, 6.2);
        patch(ICE, px, zc, rx, rz);
        if (rng.chance(0.6)) folk(SKATERS, px, zc, true);
        for (let i = 0; i < 10; i++) {
          const a = rng.range(0, Math.PI * 2);
          const x = px + Math.cos(a) * rx * 1.25;
          const z = zc + Math.sin(a) * rz * 1.3;
          if (rng.chance(0.5)) nature('rock', shapes.rocks, x, z, 0.5);
          else tree(x, z, 0.5);
        }
        scatter(8 * dens, (x, z) => tree(x, z, 1));
        break;
      }
    }

    // 6. People and animals out on the hill, more of them further down.
    if (biome !== 'start') {
      const n = Math.round(rng.range(0, 1.3) * lerp(0.6, 2.2, smoothstep(300, 5000, d)));
      for (let i = 0; i < n; i++) {
        const sub = rng.int(0, 8);
        const z = ry();
        // Deer and dog sleds come out of the tree line on one side and cross to the other; skiers and
        // snowshoers start off to one side of the lane; others wait near it.
        const name = FOLK[sub].name;
        const fromTrees = name === 'Deer' || name === 'Dog sled';
        const crossing = fromTrees || sub <= 1;
        const side = rng.chance(0.5) ? 1 : -1;
        const off = crossing ? rng.range(10, 18) : 0;
        const x = fromTrees ? side * Math.max(hx + 4, 40) : crossing ? lane(z) + side * off : lane(z) + rng.range(-half - 5, half + 5);
        const it = folk(sub, x, z, fromTrees);
        if (it && fromTrees) it.vx = -Math.abs(it.vx) * side; // across the slope, into the trees on the far side
        else if (it && crossing) it.vx = Math.abs(it.vx) * Math.sign(lane(z) - x); // head toward the lane
      }
      scatter(2 * dens, (x, z) => nature('rock', shapes.rocks, x, z, 1));
      scatter(1.5, (x, z) => nature('mound', shapes.mounds, x, z, 1, true));
      // A trail of pine cones to collect, sometimes along the lane, sometimes somewhere riskier.
      if (rng.chance(0.55)) {
        const z = z0 + rng.range(2, 14);
        cones(rng.chance(0.6) ? lane(z) : lane(z) + rng.range(-12, 12), z, rng.int(3, 6), rng.range(-0.6, 0.6));
      }
    }

    // 7. The forest walls along both sides of the run: a ragged dense edge, then
    // sparser trees out to the edge of the screen (those skip shadows to save time).
    const xMax = hx + 22;
    for (const side of [-1, 1]) {
      for (let z = z0 + rng.range(0, 1.5); z < z1; z += rng.range(2.2, 3.2)) {
        const edge = 37 + 5 * this.noise(z / 26, side * 5 + 20);
        for (let x = edge; x < edge + 6; x += rng.range(2.4, 3.4)) tree(side * (x + rng.range(-0.6, 0.6)), z + rng.range(-0.5, 0.5), 0.3);
        if (rng.chance(0.5)) for (let x = edge + 7; x < xMax; x += rng.range(4, 8)) if (rng.chance(0.6)) tree(side * x, z + rng.range(-1, 1), 0.3, false);
      }
    }

    // 7b. A cone that lies under a pine's spreading branches began on one: it hangs there until the
    // skier comes near. (Derived from what is already placed: no random draws.)
    for (const it of c.items) {
      if (it.kind !== 'cone' || it.key !== 'cone') continue;
      for (const p of c.items) {
        if (p.kind !== 'pine') continue;
        const d = Math.hypot(p.x - it.x, p.z - it.z);
        if (d < (p.rx / 0.42) * 1.5) {
          it.st = 5;
          it.hit = true; // not there to pick up yet
          it.a = 2.2 + (it.bx % 3) * 0.2;
          this.cam.place(it.obj!, it.x, it.z, it.a);
          break;
        }
      }
    }

    // 8. Paint the snow tile for this chunk (powder, ice, crevasses, rivers).
    this.field.paint(tile, z0, this.patches, rng);
    return c;
  }
}
