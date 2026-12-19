// The land: square tiles of ground fixed in the world, streamed in around the car.
// Near tiles are detailed (and carry props: trees, animals...), far tiles are
// coarse and reach the horizon. Both read the same `route.ground`, so they agree;
// far tiles sit a touch behind in depth so near ones win where they overlap.
//
// Colour comes from the landscape at the nearest stretch of road and from a
// patchwork of fields fixed in the world.
import * as THREE from 'three';
import { RNG, hash3, clamp, lerp, smoothstep } from '../../engine/rng';
import { freeGeometry } from './free';
import { Route, Biome, WATER, ROAD } from './route';

export const NEAR_TILE = 64;
export const FAR_TILE = 512;
const NEAR_RES = 2;
const FAR_RES = 32;
/** Radii (metres from the car) within which tiles are kept. */
export const NEAR_R = 340;
export const FAR_R = 3200;

/** What a decorator gets to dress a near tile with. */
export interface TileCtx {
  route: Route;
  /** Tile's corner in world coordinates and its size. */
  x0: number;
  z0: number;
  size: number;
  /** Add things here, in world coordinates. */
  group: THREE.Group;
  rng: RNG;
  /** Ask to be called every frame while the tile exists (animals, birds...). */
  tick(fn: Tick): void;
}
export type Tick = (dt: number, t: number, car: CarView) => void;
/** Where the car is, for anything that reacts to it. */
export interface CarView {
  x: number;
  z: number;
  s: number;
  h: number;
  speed: number;
  night: number;
}
export type TileDecorator = (c: TileCtx) => void;

const GROUND_MAT = paintedGround(new THREE.MeshLambertMaterial({ vertexColors: true }));
const FAR_MAT = paintedGround(new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 6 }));

/**
 * The ground's painted look: texture fixed in the world (tufts, worn patches,
 * long bands of warm light across the fields), strong up close and fading with
 * distance so far fields stay calm.
 */
function paintedGround(m: THREE.MeshLambertMaterial): THREE.MeshLambertMaterial {
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWorld;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWorld = position;');
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vWorld;
        float gh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float gn(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(gh(i), gh(i + vec2(1, 0)), f.x), mix(gh(i + vec2(0, 1)), gh(i + vec2(1, 1)), f.x), f.y);
        }`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        {
          float dd = length(vViewPosition);
          float near = 1.0 - smoothstep(18.0, 220.0, dd);
          vec2 p = vWorld.xz;
          float n1 = gn(p * 1.4), n2 = gn(p * 4.3 + 7.0), n3 = gn(p * 0.09 + 3.0);
          float band = gn(p * vec2(0.035, 0.012) + 11.0);
          diffuseColor.rgb *= 0.88 + n3 * 0.24 + (n1 - 0.5) * 0.3 * near + (n2 - 0.5) * 0.22 * near;
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.24, 1.13, 0.8), smoothstep(0.52, 0.72, band) * 0.65);
        }`,
      );
  };
  return m;
}

interface Tile {
  key: string;
  group: THREE.Group;
  ticks: Tick[];
}

export class Land {
  readonly root = new THREE.Group();
  private near = new Map<string, Tile>();
  private far = new Map<string, Tile>();
  private queue: { far: boolean; ix: number; iz: number; key: string; d: number }[] = [];
  readonly water: THREE.Mesh;
  private decorators: TileDecorator[] = [];

  constructor(private route: Route, private seed: number) {
    // One sheet of water at the water line, following the car: it shows wherever the land dips under it.
    this.water = new THREE.Mesh(new THREE.PlaneGeometry(FAR_R * 2.2, FAR_R * 2.2).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0x4a7a9a }));
    this.water.position.y = WATER;
    this.water.receiveShadow = true;
    this.root.add(this.water);
  }

  decorate(fn: TileDecorator): void {
    this.decorators.push(fn);
  }

  /** Dress the far tiles (the horizon) too: only big, sparse things. */
  decorateFar(fn: TileDecorator): void {
    this.farDecorators.push(fn);
  }
  private farDecorators: TileDecorator[] = [];

  /** Keep tiles around world (x, z); build a few per call, nearest (and ahead) first. */
  update(dt: number, t: number, car: CarView, budgetMs = 6): void {
    this.water.position.x = car.x;
    this.water.position.z = car.z;
    const want = (far: boolean) => {
      const S = far ? FAR_TILE : NEAR_TILE;
      const R = far ? FAR_R : NEAR_R;
      const map = far ? this.far : this.near;
      const keep = new Set<string>();
      const cx = Math.floor(car.x / S);
      const cz = Math.floor(car.z / S);
      const n = Math.ceil(R / S);
      for (let a = -n; a <= n; a++)
        for (let b = -n; b <= n; b++) {
          const ix = cx + a;
          const iz = cz + b;
          const mx = (ix + 0.5) * S - car.x;
          const mz = (iz + 0.5) * S - car.z;
          const d = Math.hypot(mx, mz);
          if (d > R + S * 0.71) continue;
          const key = `${ix},${iz}`;
          keep.add(key);
          if (!map.has(key) && !this.queue.some((q) => q.far === far && q.key === key)) {
            // Ahead of the car (and the side the child looks at) first.
            const fx = Math.cos(car.h);
            const fz = Math.sin(car.h);
            const ahead = (mx * fx + mz * fz) / (d || 1);
            this.queue.push({ far, ix, iz, key, d: d * (1.3 - ahead * 0.5) * (far ? 4 : 1) });
          }
        }
      for (const [key, tile] of map)
        if (!keep.has(key)) {
          tile.group.removeFromParent();
          freeGeometry(tile.group);
          map.delete(key);
        }
      this.queue = this.queue.filter((q) => q.far !== far || keep.has(q.key));
    };
    want(false);
    want(true);
    this.queue.sort((a, b) => a.d - b.d);
    const t0 = performance.now();
    while (this.queue.length && performance.now() - t0 < budgetMs) {
      const q = this.queue.shift()!;
      q.far ? this.buildFar(q.ix, q.iz, q.key) : this.buildNear(q.ix, q.iz, q.key);
    }
    for (const tile of this.near.values()) for (const f of tile.ticks) f(dt, t, car);
  }

  /** Is everything near the car built? (for the opening frame) */
  get settled(): boolean {
    return !this.queue.some((q) => !q.far);
  }

  private buildNear(ix: number, iz: number, key: string): void {
    const S = NEAR_TILE;
    const group = new THREE.Group();
    const tile: Tile = { key, group, ticks: [] };
    group.add(this.groundMesh(ix * S, iz * S, S, NEAR_RES, GROUND_MAT));
    const ctx: TileCtx = { route: this.route, x0: ix * S, z0: iz * S, size: S, group, rng: new RNG(hash3(this.seed, ix * 7919 + 17, iz)), tick: (f) => tile.ticks.push(f) };
    for (const d of this.decorators) d(ctx);
    this.near.set(key, tile);
    this.root.add(group);
  }

  private buildFar(ix: number, iz: number, key: string): void {
    const S = FAR_TILE;
    const group = new THREE.Group();
    const m = this.groundMesh(ix * S, iz * S, S, FAR_RES, FAR_MAT, true);
    m.castShadow = false;
    group.add(m);
    const tile: Tile = { key, group, ticks: [] };
    const ctx: TileCtx = { route: this.route, x0: ix * S, z0: iz * S, size: S, group, rng: new RNG(hash3(this.seed, ix * 104729 + 5, iz * 3 + 1)), tick: (f) => tile.ticks.push(f) };
    for (const d of this.farDecorators) d(ctx);
    this.far.set(key, tile);
    this.root.add(group);
  }

  private groundMesh(x0: number, z0: number, size: number, res: number, mat: THREE.Material, far = false): THREE.Mesh {
    const n = Math.round(size / res);
    const pos: number[] = [];
    const col: number[] = [];
    const H: number[] = [];
    const C: THREE.Color[] = [];
    for (let j = 0; j <= n; j++)
      for (let i = 0; i <= n; i++) {
        const x = x0 + i * res;
        const z = z0 + j * res;
        let h = this.route.ground(x, z);
        if (far) {
          // Coarse land would ride over the road between its corners: sink it along any road,
          // so the road (drawn on top) never vanishes into a hillside in the distance.
          const d = this.route.near(x, z).dist;
          h = lerp(Math.min(h, -1.4), h, smoothstep(10, 70, d));
        }
        H.push(h);
        C.push(this.colour(x, z, res));
      }
    // A smooth grid: per-vertex colour and normals, so fields blend softly into each other.
    for (let k = 0; k < H.length; k++) {
      pos.push(x0 + (k % (n + 1)) * res, H[k], z0 + Math.floor(k / (n + 1)) * res);
      col.push(C[k].r, C[k].g, C[k].b);
    }
    const idx: number[] = [];
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const a = j * (n + 1) + i;
        const b = a + 1;
        const c = a + n + 1;
        const d = c + 1;
        idx.push(a, c, b, b, c, d);
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, mat);
    m.receiveShadow = true;
    m.castShadow = false;
    return m;
  }

  // ---- Colour ---------------------------------------------------------------------

  private c = new THREE.Color();
  /** Ground colour at world (x, z), as a new Color. */
  colour(x: number, z: number, res: number): THREE.Color {
    const r = this.route;
    const q = r.near(x, z);
    const s = q.dist < Infinity ? Math.max(0, q.s) : -1;
    const dist = q.dist;
    const { a, b, w } = s >= 0 ? r.biomeAt(s) : { a: 'meadow' as Biome, b: 'meadow' as Biome, w: 0 };
    const out = this.biomeColour(a, x, z, dist).clone();
    if (w > 0) out.lerp(this.biomeColour(b, x, z, dist), w);
    const n = r.noise;
    // Grass verge right by the road.
    if (dist < 4) out.lerp(VERGE, 1 - smoothstep(2, 4, dist));
    // Steep ground shows earth; very high ground fades to the blue of distance.
    const h = r.ground(x, z);
    const slope = Math.abs(r.ground(x + 2, z) - h) + Math.abs(r.ground(x, z + 2) - h);
    if (slope > 1.2) out.lerp(EARTH, clamp((slope - 1.2) * 0.5, 0, 0.6));
    // Lake and river banks are sandy just above the water.
    if (h < WATER + 1.4) out.lerp(SAND, smoothstep(WATER + 1.4, WATER + 0.3, h));
    // A little speckle so big fields aren't flat colour (only up close).
    if (res <= 2) out.multiplyScalar(0.94 + n(x * 0.7, z * 0.7) * 0.12);
    return out;
  }

  private biomeColour(b: Biome, x: number, z: number, dist: number): THREE.Color {
    const n = this.route.noise;
    const c = this.c;
    const field = this.field(x, z);
    switch (b) {
      case 'farm': {
        if (dist < 7) return c.copy(GRASS);
        const crop = CROPS[field.kind % CROPS.length];
        c.copy(crop);
        // Rows across the field.
        if (field.rows && Math.sin(field.u * 1.6) > 0.3) c.multiplyScalar(0.86);
        return c;
      }
      case 'pasture':
        return c.copy(GRASS).lerp(GRASS_DARK, n(x * 0.03, z * 0.03) * 0.8).lerp(GRASS_SUN, field.kind % 3 === 0 ? 0.3 : 0);
      case 'meadow':
        return c.copy(MEADOW).lerp(GRASS_SUN, n(x * 0.02, z * 0.02) * 0.5).lerp(MEADOW_DEEP, smoothstep(0.55, 0.8, n(x * 0.008, z * 0.008)));
      case 'forest':
        return c.copy(FOREST_FLOOR).lerp(GRASS_DARK, n(x * 0.05, z * 0.05) * 0.6);
      case 'lake':
        return c.copy(GRASS).lerp(MEADOW, 0.4).lerp(GRASS_DARK, n(x * 0.04, z * 0.04) * 0.5);
      case 'desert':
        return c.copy(DESERT).lerp(DESERT_RED, smoothstep(0.45, 0.75, n(x * 0.006, z * 0.006))).lerp(SCRUB, n(x * 0.09, z * 0.09) > 0.7 ? 0.5 : 0);
    }
  }

  /**
   * The patchwork of fields: a jittered grid of plots fixed in the world, each
   * with a crop and a row direction.
   */
  field(x: number, z: number): { kind: number; u: number; rows: boolean } {
    const S = 90;
    const ix = Math.floor(x / S + (this.route.noise(z * 0.01, 5) - 0.5) * 0.6);
    const iz = Math.floor(z / S + (this.route.noise(x * 0.01, 6) - 0.5) * 0.6);
    const hsh = hash3(this.seed, ix, iz);
    const ang = (hsh % 4) * (Math.PI / 4);
    const u = x * Math.cos(ang) + z * Math.sin(ang);
    return { kind: hsh >>> 3, u, rows: (hsh & 4) === 0 };
  }

  /** The land's colour plainly, for props that want to match it (hay bales, tree bases). */
  sample(x: number, z: number): THREE.Color {
    return this.colour(x, z, 2);
  }

  /** Lerp helper re-exported for decorators. */
  static lerp = lerp;
}

const hex = (h: number) => new THREE.Color(h);
const GRASS = hex(0xa89e5e);
const GRASS_DARK = hex(0x8a8648);
const GRASS_SUN = hex(0xc4b874);
const VERGE = hex(0x949050);
const MEADOW = hex(0x9aa45a);
const MEADOW_DEEP = hex(0x7e8a48);
const FOREST_FLOOR = hex(0x4e6230);
const EARTH = hex(0x8a6a4a);
const SAND = hex(0xcfc08e);
const DESERT = hex(0xd6ae7c);
const DESERT_RED = hex(0xc0805a);
const SCRUB = hex(0x9a9060);
const CROPS = [hex(0xc8b05a), hex(0x96a04a), hex(0x8e6e4c), hex(0xb0a05a), hex(0xc4ae6c), hex(0x84944a), hex(0xaab25a)];
export { ROAD };
