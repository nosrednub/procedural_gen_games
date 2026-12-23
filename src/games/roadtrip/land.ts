// The land: square tiles of ground fixed in the world, streamed in around the car.
// Near tiles are detailed (and carry props: trees, animals...), far tiles are
// coarse and reach the horizon. Both read the same `route.terrain`, so they agree;
// far tiles aren't drawn where near tiles are (so a coarse mesa edge never pokes
// through the fine ground), and sit a touch behind in depth besides.
//
// Colour comes from the landscapes around (each with its own palette), from a
// patchwork of fields fixed in the world, from the slope (earth and rock on steep
// ground, red-rock strata in the canyons) and from the altitude (snow on the peaks,
// above a snow line that comes down in winter and with snow cover).
import * as THREE from 'three';
import { tile as perfTile, tileStep as perfStep, lap as perfLap } from './perf';
import { RNG, hash3, clamp, lerp, smoothstep } from '../../engine/rng';
import './fog';
import { freeGeometry } from './free';
import { paintedGround } from './ground-shade';
import { makeWater } from './water';
import { env } from './env';
import { floraU } from './flora-mat';
import { Route, Biome, BIOMES, BIOME_INDEX, WATER, ROAD, TerrainSample } from './route';
import { geologyAlong, GEO_SLOT } from './rocks';

export const NEAR_TILE = 64;
export const FAR_TILE = 512;
const NEAR_RES = 2;
const FAR_RES = 16;
/** Radii (metres from the car) within which tiles are kept. */
export const NEAR_R = 340;
export const FAR_R = 3200;
/**
 * From the back seat the view runs from a little left of straight ahead round to the right: the far
 * tiles more than this (m) behind the car are never seen, so they're let go (FAR_R is kept all round
 * only while `Land.wide`, the view from outside the car).
 */
export const FAR_BEHIND = 800;
/** ...and those already built are kept until they're this much further behind (m)... */
const FAR_SLACK = 400;
/** ...along every way the car has headed in this long (s): a winding road's swings don't let tiles go and build them again. */
const FAR_MEMORY = 45;
/** Far tiles whose nearest point is within this (m) are built before the first frame too. */
const SETTLE_FAR = 900;

/**
 * The ground's height at world (x, z) as the tiles draw it (not the terrain's own smooth height):
 * across the near tiles' 2 m triangles, or, `far`, the coarse 16 m ones (sunk beside the roads as
 * they are). For standing something on the drawn ground so its feet neither float nor sink.
 */
export function drawnGround(route: Route, x: number, z: number, far = false): number {
  const res = far ? FAR_RES : NEAR_RES;
  const i = Math.floor(x / res);
  const j = Math.floor(z / res);
  const fx = x / res - i;
  const fz = z / res - j;
  const h = (ii: number, jj: number) => {
    const X = ii * res;
    const Z = jj * res;
    const g = route.ground(X, Z);
    if (!far) return g;
    const T = route.terrain(X, Z);
    return T.fillCore ? T.fill : Math.min(g, T.low - 2 + Math.max(0, T.dist - 46) * 0.6);
  };
  // (Each cell is cut along the diagonal that changes height least, as groundMesh lays its two triangles.)
  const h00 = h(i, j);
  const h10 = h(i + 1, j);
  const h01 = h(i, j + 1);
  const h11 = h(i + 1, j + 1);
  if (Math.abs(h00 - h11) <= Math.abs(h10 - h01)) {
    if (fx >= fz) return h00 + (h10 - h00) * fx + (h11 - h10) * fz;
    return h00 + (h01 - h00) * fz + (h11 - h01) * fx;
  }
  if (fx + fz <= 1) return h00 + (h10 - h00) * fx + (h01 - h00) * fz;
  return h11 + (h01 - h11) * (1 - fx) + (h10 - h11) * (1 - fz);
}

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
  /** Ask to be called once, just before the tile is first shown, with the time (s; LONG_AGO if it was built out of sight, before the drive or a jump). */
  shown(fn: (at: number) => void): void;
}
export const LONG_AGO = -1e6;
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
/** A decorator may be a generator, yielding between pieces of its work (see `job`). */
export type TileDecorator = (c: TileCtx) => void | Generator<void, void>;

/**
 * The terrain's own layer over the painted ground (ground-shade.ts): snow lying above
 * the snow line (lower in winter and as snow cover builds), and water standing in the
 * paddy terraces (flooded in spring, under the rice in summer). Far tiles also step
 * aside inside the near tiles' ring.
 *
 * Vertex attributes (for ground-shade.ts too): `aSnowW` 0..1 how well the ground
 * holds snow (0 on cliffs and water), `aWet` 0..1 standing water in terraces and marsh.
 * Altitude is position.y (tiles are in world coordinates).
 */
const terrainU = {
  uSnowLine: floraU.uSnowLine,
  uFlood: { value: 0.5 },
  uCar: { value: new THREE.Vector2() },
  /** The far ground steps aside this near the car (m): inside the near tiles' plants' own reach (floraU.uRing). */
  uHole: { value: NEAR_R - 24 },
};
function terrainLayer(m: THREE.MeshLambertMaterial, far: boolean): THREE.MeshLambertMaterial {
  const painted = m.onBeforeCompile;
  const key = m.customProgramCacheKey.bind(m);
  m.onBeforeCompile = (sh, r) => {
    painted.call(m, sh, r);
    Object.assign(sh.uniforms, terrainU);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aSnowW;\nattribute float aWet;\nvarying vec3 vTW;\nvarying float vSnowW;\nvarying float vWetT;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTW = position;\nvSnowW = aSnowW;\nvWetT = aWet;');
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vTW;
        varying float vSnowW;
        varying float vWetT;
        uniform float uSnowLine, uFlood, uHole;
        uniform vec2 uCar;
        float tlH(vec2 p) { p = mod(p, 4096.0); p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
        float tlN(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(tlH(i), tlH(i + vec2(1, 0)), f.x), mix(tlH(i + vec2(0, 1)), tlH(i + vec2(1, 1)), f.x), f.y);
        }`,
      )
      .replace(
        '#include <clipping_planes_fragment>',
        far ? '#include <clipping_planes_fragment>\nif (length(vTW.xz - uCar) < uHole) discard;' : '#include <clipping_planes_fragment>',
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        {
          vec2 tp = mod(vTW.xz, 4096.0);
          // Water standing in the terraces, catching the sky.
          float wet = vWetT * uFlood;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.58, 0.68, 0.7) + (tlN(tp * 0.3) - 0.5) * 0.06, wet * 0.85);
          // Snow above the snow line: ragged, deeper on the flats, thin on the steeper ground.
          float line = uSnowLine + (tlN(tp * 0.004) - 0.5) * 140.0 + (tlN(tp * 0.03) - 0.5) * 40.0;
          // (The small-scale breakup fades out where a pixel spans metres, so far snow doesn't speckle.)
          vec2 tfw = fwidth(vTW.xz);
          float tpx = max(tfw.x, tfw.y);
          float tfine = 1.0 - smoothstep(0.5, 2.5, tpx);
          float lie = smoothstep(line - 30.0, line + 50.0, vTW.y) * smoothstep(0.1, 0.5, vSnowW + (tlN(tp * 0.2) - 0.5) * 0.3 * tfine);
          vec3 snowC = vec3(0.9, 0.93, 0.98) * (0.94 + (tlN(tp * 0.9) - 0.5) * 0.1 * tfine);
          diffuseColor.rgb = mix(diffuseColor.rgb, snowC, clamp(lie, 0.0, 1.0));
        }`,
      );
  };
  m.customProgramCacheKey = () => 'terrain-' + (far ? 'far-' : 'near-') + key();
  return m;
}

/** The near ground's material (tunnel.ts lays a lid of the same ground over a bore). */
export const GROUND_MAT = terrainLayer(paintedGround(new THREE.MeshLambertMaterial({ vertexColors: true })), false);
const FAR_MAT = terrainLayer(paintedGround(new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 6 })), true);

/** The snow line through the year (metres): high in summer, low in winter. */
const SNOW_LINE = [480, 700, 560, 300];

/** `seen`: metres of road until it comes into view (0: it is in view now; Infinity: not in the next stretch). */
type Queued = { far: boolean; ix: number; iz: number; key: string; d: number; dn: number; seen: number };
/** How far along the road ahead (m) is looked for tiles about to come into view, and in what steps. */
const LOOK_ON = 480;
const LOOK_STEP = 60;
/** The window's view, right of straight ahead (radians), with room for the head turning and the road's bends between steps. */
const VIEW_L = -0.55;
const VIEW_R = 1.9;
/** Where the near tiles' plants give way to the far ones when all is built (floraU.uRing), and the nearest it may come in. */
const RING = floraU.uRing.value;
const RING_LEAST = 70;
/** A tile being built: its group (not in the scene until it's done) and the steps left. */
type Job = { q: Queued; group: THREE.Group; it: Iterator<void, Tile>; ms: number };
/**
 * A tile let go half built: its geometry freed, and whatever its decorators handed elsewhere told so
 * (the 3D tree pool listens for this on the group it was given: tree-pool.ts).
 */
function dropBuilt(group: THREE.Group): void {
  freeGeometry(group);
  (group as unknown as THREE.Object3D<THREE.Object3DEventMap & { dropped: object }>).dispatchEvent({ type: 'dropped' });
}
interface Tile {
  key: string;
  group: THREE.Group;
  ticks: Tick[];
  shown: ((at: number) => void)[];
  /** Round everything on it (the ground, with room above for trees and buildings and a margin). */
  box: THREE.Box3;
}
/** Room around a tile's ground for what stands on it (m): up, and out to every side (a margin for the view moving). */
const BOX_UP = 45;
const BOX_OUT = 12;
/** A tile's box from its ground mesh. */
function tileBox(m: THREE.Mesh): THREE.Box3 {
  const g = m.geometry;
  g.computeBoundingBox();
  const b = g.boundingBox!.clone();
  b.min.x -= BOX_OUT;
  b.min.z -= BOX_OUT;
  b.max.x += BOX_OUT;
  b.max.z += BOX_OUT;
  b.min.y -= BOX_OUT;
  b.max.y += BOX_UP;
  return b;
}

function copySample(o: TerrainSample, T: TerrainSample): void {
  o.h = T.h;
  o.bed = T.bed;
  o.low = T.low;
  o.base = T.base;
  o.dist = T.dist;
  o.d = T.d;
  o.s = T.s;
  o.w.set(T.w);
  o.wet = T.wet;
  o.fill = T.fill;
  o.fillCore = T.fillCore;
}

export class Land {
  readonly root = new THREE.Group();
  private near = new Map<string, Tile>();
  private far = new Map<string, Tile>();
  /** Tiles to build: `d` orders them; `dn` is how near the tile's nearest point is to the car (m). */
  private queue: Queued[] = [];
  /**
   * The tile being built: building goes a row of ground or one decorator at a time (a generator), so a
   * frame never waits on a whole tile (tens of ms on a phone): it builds within its budget and stops.
   */
  private job: Job | null = null;
  readonly water: THREE.Mesh;
  private decorators: TileDecorator[] = [];
  /** Keep the far tiles all round (the view from outside the car), not only those ahead and beside. */
  wide = false;
  private heads: number[] = [];
  private headT = -1e9;
  private lastX = 0;
  private lastZ = 0;

  constructor(private route: Route, private seed: number) {
    // One sheet of water at the water line, following the car: it shows wherever the land dips under it.
    this.water = new THREE.Mesh(new THREE.PlaneGeometry(FAR_R * 2.2, FAR_R * 2.2, 64, 64).rotateX(-Math.PI / 2), makeWater());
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
  /** (`budgetMs`: how long it may build this frame; main.ts gives the frame governor's figure, quality.ts.) */
  update(dt: number, t: number, car: CarView, budgetMs = 6): void {
    this.water.position.x = car.x;
    this.water.position.z = car.z;
    // The year and the snow: the line comes down in winter, and all the way as snow covers the land.
    const sn = ((env.season % 4) + 4) % 4;
    const k = Math.floor(sn);
    const line = lerp(SNOW_LINE[k], SNOW_LINE[(k + 1) % 4], sn - k);
    terrainU.uSnowLine.value = lerp(line, -60, clamp(env.snowCover, 0, 1) ** 0.7);
    // Paddies flooded in spring, the rice up through summer, drained in autumn, a sheet of ice-grey in winter.
    const flood = [0.95, 0.45, 0.08, 0.55];
    terrainU.uFlood.value = lerp(flood[k], flood[(k + 1) % 4], sn - k);
    terrainU.uCar.value.set(car.x, car.z);
    const fx = Math.cos(car.h);
    const fz = Math.sin(car.h);
    // The ways the car has headed lately (one a second), for keeping far tiles behind.
    // (A jump along the road, a new landscape: what was behind back there doesn't count.)
    if (Math.hypot(car.x - this.lastX, car.z - this.lastZ) > 200) this.heads.length = 0;
    this.lastX = car.x;
    this.lastZ = car.z;
    if (t - this.headT >= 1 || t < this.headT || !this.heads.length) {
      this.headT = t;
      this.heads.push(car.h);
      if (this.heads.length > FAR_MEMORY) this.heads.shift();
    }
    const behind = (mx: number, mz: number) => {
      let a = mx * fx + mz * fz;
      for (const h of this.heads) a = Math.max(a, mx * Math.cos(h) + mz * Math.sin(h));
      return a;
    };
    const want = (far: boolean) => {
      const S = far ? FAR_TILE : NEAR_TILE;
      const R = far ? FAR_R : NEAR_R;
      const map = far ? this.far : this.near;
      const keep = new Set<string>();
      // (Behind the car, from the back seat: no new far tile wholly more than FAR_BEHIND back, and one
      // already built kept until it's FAR_SLACK further behind every way the car has lately headed.)
      const back = far && !this.wide ? FAR_BEHIND + S * 0.71 : Infinity;
      const cx = Math.floor(car.x / S);
      const cz = Math.floor(car.z / S);
      const order = (q: Queued) => {
        const mx = (q.ix + 0.5) * S - car.x;
        const mz = (q.iz + 0.5) * S - car.z;
        const d = Math.hypot(mx, mz);
        // Ahead of the car (and the side the child looks at) first.
        const ahead = (mx * fx + mz * fz) / (d || 1);
        // Far tiles by their nearest point (they carry the roadside beyond the near tiles' reach),
        // after the near tiles close by. What the window won't look out on for a while comes last.
        q.dn = Math.max(0, d - S * 0.71);
        q.seen = this.wide ? 0 : this.seenIn(q.ix * S, q.iz * S, S, car.s);
        q.d = (far ? 80 + q.dn * (1.3 - ahead * 0.5) * 4 : d * (1.3 - ahead * 0.5)) + (q.seen < Infinity ? q.seen * 0.5 : 3000);
      };
      for (const q of this.queue) if (q.far === far) order(q);
      const n = Math.ceil(R / S);
      for (let a = -n; a <= n; a++)
        for (let b = -n; b <= n; b++) {
          const ix = cx + a;
          const iz = cz + b;
          const mx = (ix + 0.5) * S - car.x;
          const mz = (iz + 0.5) * S - car.z;
          const d = Math.hypot(mx, mz);
          if (d > R + S * 0.71) continue;
          const along = mx * fx + mz * fz;
          const key = `${ix},${iz}`;
          if (along < -back && (!map.has(key) || behind(mx, mz) < -back - FAR_SLACK)) continue;
          keep.add(key);
          if (!map.has(key) && !(this.job && this.job.q.far === far && this.job.q.key === key) && !this.queue.some((q) => q.far === far && q.key === key)) {
            const q: Queued = { far, ix, iz, key, d: 0, dn: 0, seen: 0 };
            order(q);
            this.queue.push(q);
          }
        }
      for (const [key, tile] of map)
        if (!keep.has(key)) {
          tile.group.removeFromParent();
          freeGeometry(tile.group);
          map.delete(key);
        }
      this.queue = this.queue.filter((q) => q.far !== far || keep.has(q.key));
      // (A tile half built that's no longer wanted is dropped; its pieces were never added.)
      if (this.job && this.job.q.far === far) {
        if (!keep.has(this.job.q.key)) {
          dropBuilt(this.job.group);
          this.job = null;
        } else order(this.job.q);
      }
    };
    // (Which tiles are wanted changes only as the car moves on some metres: worked out again then, or
    // every half second, or straight away after a jump; not every frame.)
    const moved = Math.hypot(car.x - this.wantX, car.z - this.wantZ);
    if (moved > 6 || t - this.wantT > 0.5 || t < this.wantT || this.wide !== this.wantWide || !this.near.size) {
      this.wantX = car.x;
      this.wantZ = car.z;
      this.wantT = t;
      this.wantWide = this.wide;
      want(false);
      want(true);
      this.queue.sort((a, b) => a.d - b.d);
    }
    // (Stepping outside, the tiles behind are wanted again: built a little faster while they're due.)
    if (this.wide && this.queue.length) budgetMs = Math.max(budgetMs, 10);
    const t0 = performance.now();
    // (A tile wanted nearer than the one being built, a near one say, goes first: the other waits, half built.)
    if (this.job && this.queue.length && this.queue[0].d < this.job.q.d - 30) {
      this.queue.push(this.job.q);
      this.queue.sort((a, b) => a.d - b.d);
      this.paused.push(this.job);
      this.job = null;
    }
    while (performance.now() - t0 < budgetMs) {
      if (!this.job) {
        const q = this.queue.shift();
        if (!q) break;
        const held = this.paused.findIndex((j) => j.q.far === q.far && j.q.key === q.key);
        if (held >= 0) this.job = this.paused.splice(held, 1)[0];
        else {
          const group = new THREE.Group();
          this.job = { q, group, it: q.far ? this.buildFar(q.ix, q.iz, q.key, group) : this.buildNear(q.ix, q.iz, q.key, group), ms: 0 };
        }
      }
      const j = this.job;
      const b0 = performance.now();
      const r = j.it.next();
      const took = performance.now() - b0;
      j.ms += took;
      perfStep(took);
      if (r.done) {
        const tile = r.value;
        (j.q.far ? this.far : this.near).set(j.q.key, tile);
        for (const f of tile.shown) f(dt > 0 ? t : LONG_AGO);
        this.root.add(tile.group);
        perfTile(j.ms);
        this.job = null;
      }
    }
    // (Paused tiles no longer queued were let go.)
    if (this.paused.length)
      this.paused = this.paused.filter((p) => {
        const still = this.queue.some((q) => q.far === p.q.far && q.key === p.q.key);
        if (!still) dropBuilt(p.group);
        return still;
      });
    this.holdRing(dt, car);
    perfLap('tiles', t0);
    for (const tile of this.near.values()) for (const f of tile.ticks) f(dt, t, car);
  }

  /** Road (m) until the square with its corner at (x, z) comes into the window's view, by where the road goes: 0 now, Infinity not within LOOK_ON. */
  private seenIn(x: number, z: number, S: number, s: number): number {
    for (let a = 0; a <= LOOK_ON; a += LOOK_STEP) {
      const p = this.route.at(s + a);
      const mx = x + S / 2 - p.x;
      const mz = z + S / 2 - p.z;
      const d = Math.hypot(mx, mz);
      if (d < S * 1.5) return a;
      let turn = Math.atan2(mz, mx) - p.h;
      turn -= Math.round(turn / (Math.PI * 2)) * Math.PI * 2;
      // (Half the square's width as seen from there.)
      const half = Math.asin(Math.min(1, (S * 0.71) / d));
      if (turn > VIEW_L - half && turn < VIEW_R + half) return a;
    }
    return Infinity;
  }

  /**
   * Nothing goes missing where a near tile isn't built yet (a slow device, or a jump in the work): the far
   * ground and the far copies of what grows by the road stay until it is there, however near that is.
   */
  private holdRing(dt: number, car: CarView): void {
    let ready = RING;
    const by = (q: Queued) => {
      if (q.far || q.seen > 0) return;
      const x = clamp(car.x, q.ix * NEAR_TILE, (q.ix + 1) * NEAR_TILE);
      const z = clamp(car.z, q.iz * NEAR_TILE, (q.iz + 1) * NEAR_TILE);
      ready = Math.min(ready, Math.hypot(x - car.x, z - car.z) - 2);
    };
    for (const q of this.queue) by(q);
    if (this.job) by(this.job.q);
    const u = floraU.uRing;
    const to = Math.max(RING_LEAST, ready);
    // (In at once; out again no faster than the eye forgives.)
    u.value = to < u.value || dt <= 0 ? to : Math.min(to, u.value + dt * 40);
    terrainU.uHole.value = u.value - 2;
  }

  /**
   * Hide the tiles out of view (`proj`: the camera's projection, as drawn; `camWorld`: its place), so the
   * renderer doesn't walk through everything on them to find nothing to draw. (Nothing on a tile casts a
   * sun shadow, so one out of view takes nothing from the picture.)
   */
  cull(proj: THREE.Matrix4, camWorld: THREE.Matrix4): void {
    const m = this.cullM.copy(camWorld).invert().premultiply(proj).multiply(this.root.matrixWorld);
    this.frustum.setFromProjectionMatrix(m);
    for (const t of this.near.values()) t.group.visible = this.frustum.intersectsBox(t.box);
    for (const t of this.far.values()) t.group.visible = this.frustum.intersectsBox(t.box);
  }
  private cullM = new THREE.Matrix4();
  private frustum = new THREE.Frustum();

  /**
   * Is everything near the car built? (for the opening frame, and a jump to a new landscape):
   * the near tiles, and the far tiles within SETTLE_FAR (their roadside trees are the ones
   * just beyond the near tiles).
   */
  /** Tiles built now, near and far (testing). */
  get counts(): { near: number; far: number; queued: number } {
    return { near: this.near.size, far: this.far.size, queued: this.queue.length + (this.job ? 1 : 0) };
  }

  get settled(): boolean {
    const due = (q: Queued) => !q.far || q.dn < SETTLE_FAR;
    return !(this.job && due(this.job.q)) && !this.queue.some(due);
  }
  /** Near tiles still to build (the car would otherwise reach bare ground: the governor gives the land more time). */
  get behind(): number {
    let n = this.job && !this.job.q.far && this.job.q.seen < Infinity ? 1 : 0;
    for (const q of this.queue) if (!q.far && q.seen < Infinity) n++;
    return n;
  }
  private paused: Job[] = [];
  private wantX = NaN;
  private wantZ = NaN;
  private wantT = -1e9;
  private wantWide = false;

  /** The random numbers a near tile is dressed from (scenery.ts plants the same things on the far tile over it). */
  tileSeed(ix: number, iz: number): number {
    return hash3(this.seed, ix * 7919 + 17, iz);
  }

  /** A near tile, a step at a time (see `job`): the ground a few rows at a time, then each decorator. */
  private *buildNear(ix: number, iz: number, key: string, group: THREE.Group): Generator<void, Tile> {
    const S = NEAR_TILE;
    const ground = yield* this.groundMesh(ix * S, iz * S, S, NEAR_RES, GROUND_MAT);
    const tile: Tile = { key, group, ticks: [], shown: [], box: tileBox(ground) };
    group.add(ground);
    const ctx: TileCtx = { route: this.route, x0: ix * S, z0: iz * S, size: S, group, rng: new RNG(this.tileSeed(ix, iz)), tick: (f) => tile.ticks.push(f), shown: (f) => tile.shown.push(f) };
    for (const d of this.decorators) {
      yield;
      const more = d(ctx);
      if (more) yield* more;
    }
    return tile;
  }

  private *buildFar(ix: number, iz: number, key: string, group: THREE.Group): Generator<void, Tile> {
    const S = FAR_TILE;
    const m = yield* this.groundMesh(ix * S, iz * S, S, FAR_RES, FAR_MAT, true);
    m.castShadow = false;
    group.add(m);
    const tile: Tile = { key, group, ticks: [], shown: [], box: tileBox(m) };
    const ctx: TileCtx = { route: this.route, x0: ix * S, z0: iz * S, size: S, group, rng: new RNG(hash3(this.seed, ix * 104729 + 5, iz * 3 + 1)), tick: (f) => tile.ticks.push(f), shown: (f) => tile.shown.push(f) };
    for (const d of this.farDecorators) {
      yield;
      const more = d(ctx);
      if (more) yield* more;
    }
    return tile;
  }

  /** The ground's mesh, yielding every few rows (see `job`). */
  private *groundMesh(x0: number, z0: number, size: number, res: number, mat: THREE.Material, far = false): Generator<void, THREE.Mesh> {
    const n = Math.round(size / res);
    // Heights on the grid with a border of one, so slopes and normals match across tiles.
    const W = n + 3;
    const H = new Float32Array(W * W);
    // (Each vertex's whole sample is kept from this pass, so the vertices below don't sample the land again.)
    const keep = this.samples(n + 1);
    for (let j = 0; j < W; j++) {
      if (j % 3 === 2) yield;
      for (let i = 0; i < W; i++) {
        const x = x0 + (i - 1) * res;
        const z = z0 + (j - 1) * res;
        const T = this.route.terrain(x, z);
        H[j * W + i] = T.h;
        if (i >= 1 && j >= 1 && i <= n + 1 && j <= n + 1) copySample(keep[(j - 1) * (n + 1) + (i - 1)], T);
      }
    }
    const N = (n + 1) * (n + 1);
    const pos = new Float32Array(N * 3);
    const nor = new Float32Array(N * 3);
    const col = new Float32Array(N * 3);
    const snow = new Float32Array(N);
    const wet = new Float32Array(N);
    const red = new Float32Array(N);
    const rock = new Float32Array(N);
    // The country's rock (rocks.ts): sandstone, basalt, limestone, slate (granite is what's left).
    const geoW = new Float32Array(N * 4);
    let v = 0;
    for (let j = 0; j <= n; j++) {
      if (j % 8 === 7) yield;
      for (let i = 0; i <= n; i++, v++) {
        const x = x0 + i * res;
        const z = z0 + j * res;
        const c = (j + 1) * W + (i + 1);
        let h = H[c];
        const gx = (H[c + 1] - H[c - 1]) / (2 * res);
        const gz = (H[c + W] - H[c - W]) / (2 * res);
        const T = keep[v];
        if (far) {
          // Coarse land would ride over the road between its corners: sink it along any road,
          // so the road (drawn on top) never vanishes into a hillside in the distance.
          // Every vertex within a cell's diagonal of a road sits below it, so no coarse triangle can
          // span the road above it (even through a cutting or between the legs of a hairpin).
          // (But over a tunnel the ridge stands whole: the road is under it, not in a notch.)
          if (T.fillCore) h = T.fill;
          else h = Math.min(h, T.low - 2 + Math.max(0, T.dist - 46) * 0.6);
        }
        const slope = Math.hypot(gx, gz);
        const k = 1 / Math.hypot(gx, 1, gz);
        pos[v * 3] = x;
        pos[v * 3 + 1] = h;
        pos[v * 3 + 2] = z;
        nor[v * 3] = -gx * k;
        nor[v * 3 + 1] = k;
        nor[v * 3 + 2] = -gz * k;
        const cc = this.colourOf(T, x, z, h, slope, res);
        col[v * 3] = cc.r;
        col[v * 3 + 1] = cc.g;
        col[v * 3 + 2] = cc.b;
        snow[v] = (1 - smoothstep(0.55, 1.1, slope)) * (h > WATER + 0.3 ? 1 : 0) * (1 - T.wet);
        wet[v] = T.wet;
        red[v] = Math.min(1, T.w[BIOME_INDEX.canyon] + T.w[BIOME_INDEX.desert] * 0.8);
        // Canyon walls and their ledges are rock all the way up (the ledges' treads too, so the rock
        // doesn't stop in a saw-tooth where the tread meets the wall on the 2 m grid).
        rock[v] = T.w[BIOME_INDEX.canyon] * smoothstep(T.bed + 3, T.bed + 10, h);
        const gw = this.geoWeights(T.s);
        geoW.set(gw, v * 4);
        geoW[v * 4 + 3] = 1 - gw[3];
      }
    }
    this.pools.push(keep);
    const idx: number[] = [];
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const a = j * (n + 1) + i;
        const b = a + 1;
        const c = a + n + 1;
        const d = c + 1;
        // Split each square along the diagonal that changes height least: a cliff that crosses the
        // grid at a slant then steps along it cleanly instead of in saw-teeth.
        if (Math.abs(pos[a * 3 + 1] - pos[d * 3 + 1]) <= Math.abs(pos[b * 3 + 1] - pos[c * 3 + 1])) idx.push(a, c, d, a, d, b);
        else idx.push(a, c, b, b, c, d);
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('aSnowW', new THREE.BufferAttribute(snow, 1));
    g.setAttribute('aWet', new THREE.BufferAttribute(wet, 1));
    g.setAttribute('aRed', new THREE.BufferAttribute(red, 1));
    g.setAttribute('aRock', new THREE.BufferAttribute(rock, 1));
    g.setAttribute('aGeo', new THREE.BufferAttribute(geoW, 4));
    g.setIndex(idx);
    const m = new THREE.Mesh(g, mat);
    m.receiveShadow = true;
    m.castShadow = false;
    return m;
  }

  /** Samples kept for a tile's vertices (n × n of them): a set per tile being built, handed back when it's done (`give`), reused tile after tile. */
  private samples(n: number): TerrainSample[] {
    const a = this.pools.pop() ?? [];
    while (a.length < n * n) a.push({ h: 0, bed: 0, low: 0, base: 0, dist: 0, d: 0, s: 0, w: new Float32Array(BIOMES.length), wet: 0, fill: NaN, fillCore: false });
    return a;
  }
  private pools: TerrainSample[][] = [];

  // ---- Colour ---------------------------------------------------------------------

  private c = new THREE.Color();
  private acc = new THREE.Color();
  /** Ground colour at world (x, z), as a new Color. */
  colour(x: number, z: number, res: number): THREE.Color {
    const h = this.route.ground(x, z);
    const e = 1.5;
    const gx = (this.route.ground(x + e, z) - this.route.ground(x - e, z)) / (2 * e);
    const gz = (this.route.ground(x, z + e) - this.route.ground(x, z - e)) / (2 * e);
    const T2 = this.route.terrain(x, z);
    return this.colourOf(T2, x, z, h, Math.hypot(gx, gz), res).clone();
  }

  /** Colour from a terrain sample (shared result: copy it to keep it). */
  private colourOf(T: TerrainSample, x: number, z: number, h: number, slope: number, res: number): THREE.Color {
    const n = this.route.noise;
    const dist = T.dist;
    const out = this.acc.setRGB(0, 0, 0);
    for (let k = 0; k < BIOMES.length; k++) {
      const w = T.w[k];
      if (w < 0.003) continue;
      const c = this.biomeColour(BIOMES[k], x, z, dist, h, slope, T);
      out.r += c.r * w;
      out.g += c.g * w;
      out.b += c.b * w;
    }
    const W = T.w;
    // Grass verge right by the road.
    if (dist < 4) out.lerp(VERGE, 1 - smoothstep(2, 4, dist));
    // Steep ground shows earth, steeper still bare rock (red rock in the canyons and among the mesas).
    const red = W[BIOME_INDEX.canyon] + W[BIOME_INDEX.desert] * 0.8;
    const steep = smoothstep(0.45, 1.0, slope);
    if (steep > 0) {
      const rock = this.rock(h, x, z, red, T.s);
      out.lerp(EARTH, steep * 0.5 * (1 - red));
      out.lerp(rock, smoothstep(0.7, 1.4, slope) * 0.9);
    }
    // Cuts into the hillside right by the road: fresh rock and gravel.
    if (dist > 3 && dist < 26 && slope > 0.5) out.lerp(this.rock(h, x, z, red, T.s), smoothstep(0.5, 1.0, slope) * 0.4 * (1 - smoothstep(14, 26, dist)));
    // High ground: alpine grass gives way to scree.
    const alpine = smoothstep(260, 520, h + (n(x * 0.01, z * 0.01) - 0.5) * 60);
    if (alpine > 0) out.lerp(SCREE, alpine * 0.7);
    // Lake, river and sea banks are sandy just above the water (beaches wider by the sea).
    const beach = W[BIOME_INDEX.coast] * (this.route.stretchAt(T.s).cliff ? 0.3 : 1);
    const sandTop = WATER + 1.4 + beach * 2.6;
    if (h < sandTop) out.lerp(SAND, smoothstep(sandTop, WATER + 0.3, h) * (beach > 0.3 ? 1 : 0.9));
    // A little speckle so big fields aren't flat colour (only up close).
    if (res <= 2) out.multiplyScalar(0.94 + n(x * 0.7, z * 0.7) * 0.12);
    return out;
  }

  private geoAt: ((s: number) => { a: string; b: string; w: number }) | null = null;
  private gw = new Float32Array(4);
  /** The country's rock at road position s, as weights (basalt, limestone, slate, sandstone: GEO_SLOT); granite is the rest. Shared result. */
  geoWeights(s: number): Float32Array {
    this.geoAt ??= geologyAlong(this.route);
    const g = this.geoAt(Math.max(0, s));
    const w = this.gw.fill(0);
    const ia = GEO_SLOT[g.a as keyof typeof GEO_SLOT];
    const ib = GEO_SLOT[g.b as keyof typeof GEO_SLOT];
    if (ia >= 0) w[ia] += 1 - g.w;
    if (ib >= 0) w[ib] += g.w;
    return w;
  }

  /** Bare rock at height h: the country's rock (granite, basalt, limestone, slate), or red sandstone strata where `red`. */
  private rock(h: number, x: number, z: number, red: number, s = -1): THREE.Color {
    const n = this.route.noise;
    const c = this.c.copy(GRANITE).lerp(GRANITE_DARK, n(x * 0.05, z * 0.05 + 70) * 0.7);
    if (s >= 0) {
      const w = this.geoWeights(s);
      if (w[0] > 0.01) c.lerp(BASALT, w[0]);
      if (w[1] > 0.01) c.lerp(TMP.copy(LIMESTONE).lerp(LIMESTONE_DARK, n(x * 0.04, z * 0.04 + 71) * 0.6), w[1]);
      if (w[2] > 0.01) c.lerp(SLATE, w[2]);
      red = Math.max(red, w[3]);
    }
    if (red > 0.05) {
      const y = h + (n(x * 0.01, z * 0.01 + 71) - 0.5) * 6;
      const band = Math.floor(y / 5.5);
      const f = y / 5.5 - band;
      const a = STRATA[((band % STRATA.length) + STRATA.length) % STRATA.length];
      const b = STRATA[(((band + 1) % STRATA.length) + STRATA.length) % STRATA.length];
      TMP.copy(a).lerp(b, smoothstep(0.75, 1, f));
      c.lerp(TMP, clamp(red, 0, 1));
    }
    return c;
  }

  private biomeColour(b: Biome, x: number, z: number, dist: number, h: number, slope: number, T: TerrainSample): THREE.Color {
    const n = this.route.noise;
    const c = this.c;
    switch (b) {
      case 'farm': {
        if (dist < 7) return c.copy(GRASS);
        const field = this.field(x, z);
        const crop = CROPS[field.kind % CROPS.length];
        c.copy(crop);
        // Rows across the field.
        if (field.rows && Math.sin(field.u * 1.6) > 0.3) c.multiplyScalar(0.86);
        return c;
      }
      case 'pasture': {
        const field = this.field(x, z);
        return c.copy(GRASS).lerp(GRASS_DARK, n(x * 0.03, z * 0.03) * 0.8).lerp(GRASS_SUN, field.kind % 3 === 0 ? 0.3 : 0);
      }
      case 'meadow':
        return c.copy(MEADOW).lerp(GRASS_SUN, n(x * 0.02, z * 0.02) * 0.5).lerp(MEADOW_DEEP, smoothstep(0.55, 0.8, n(x * 0.008, z * 0.008)));
      case 'prairie':
        // Tall tawny grass to the horizon, in long wind-combed swathes.
        return c.copy(PRAIRIE).lerp(PRAIRIE_GOLD, smoothstep(0.4, 0.7, n(x * 0.006, z * 0.012 + 3))).lerp(PRAIRIE_GREEN, n(x * 0.03, z * 0.03 + 4) * 0.35);
      case 'forest':
        return c.copy(FOREST_FLOOR).lerp(GRASS_DARK, n(x * 0.05, z * 0.05) * 0.6);
      case 'pine':
        return c.copy(PINE_FLOOR).lerp(PINE_DARK, n(x * 0.04, z * 0.04 + 12) * 0.7).lerp(NEEDLES, smoothstep(0.6, 0.8, n(x * 0.02, z * 0.02 + 13)) * 0.5);
      case 'birch':
        return c.copy(BIRCH_GRASS).lerp(BIRCH_LIGHT, n(x * 0.03, z * 0.03 + 14) * 0.6).lerp(LITTER, smoothstep(0.6, 0.85, n(x * 0.05, z * 0.05 + 15)) * 0.5);
      case 'lake':
        return c.copy(GRASS).lerp(MEADOW, 0.4).lerp(GRASS_DARK, n(x * 0.04, z * 0.04) * 0.5);
      case 'wetland':
        // Olive marsh grass, tan reed beds, dark mud at the pools' edges.
        return c.copy(MARSH).lerp(REEDS, smoothstep(0.45, 0.7, n(x * 0.03, z * 0.03 + 16))).lerp(MUD, smoothstep(WATER + 0.9, WATER + 0.2, h) * 0.7);
      case 'coast':
        return c.copy(DUNE_GRASS).lerp(GRASS_SUN, n(x * 0.02, z * 0.02 + 17) * 0.4).lerp(SAND, T.d > 0 ? smoothstep(WATER + 5, WATER + 2, h) * 0.6 : 0);
      case 'desert':
        // Pale sand and sage flats, rusty where the red rock shows through, scrub dotted over it.
        return c.copy(DESERT).lerp(DESERT_PALE, smoothstep(0.4, 0.7, n(x * 0.004, z * 0.004 + 24)) * 0.6).lerp(DESERT_RED, smoothstep(0.55, 0.8, n(x * 0.006, z * 0.006)) * 0.6).lerp(SAGE, smoothstep(0.5, 0.75, n(x * 0.03, z * 0.03 + 25)) * 0.35).lerp(SCRUB, n(x * 0.09, z * 0.09) > 0.7 ? 0.5 : 0);
      case 'canyon':
        // Sand and slickrock on the floor; the walls are painted as rock by slope.
        return c.copy(CANYON_FLOOR).lerp(DESERT_RED, n(x * 0.01, z * 0.01 + 18) * 0.3).lerp(SAGE, smoothstep(0.5, 0.75, n(x * 0.03, z * 0.03 + 26)) * 0.3).lerp(SCRUB, n(x * 0.08, z * 0.08 + 19) > 0.72 ? 0.45 : 0).lerp(this.rock(h, x, z, 1), smoothstep(T.bed + 6, T.bed + 30, h) * 0.85);
      case 'mountain':
        return c.copy(ALPINE).lerp(ALPINE_DEEP, n(x * 0.02, z * 0.02 + 20) * 0.6).lerp(SCREE, smoothstep(0.62, 0.8, n(x * 0.012, z * 0.012 + 21)) * 0.5);
      case 'vineyard': {
        // Parcels of vines in rows down the slope, grass between, a few bare-soil plots.
        const field = this.field(x, z);
        if (dist < 7 || field.kind % 5 === 0) return c.copy(VINE_GRASS).lerp(GRASS_SUN, n(x * 0.03, z * 0.03) * 0.4);
        c.copy(VINE_SOIL).lerp(VINE_ROW, Math.sin(field.u * 0.9) > 0 ? 0.75 : 0.15);
        return c;
      }
      case 'paddy':
        // Bright rice, the bunds between terraces darker.
        return c.copy(RICE).lerp(RICE_DEEP, n(x * 0.04, z * 0.04 + 22) * 0.5).lerp(BUND, T.wet > 0.5 || dist < 24 ? 0 : 0.5);
      case 'bamboo':
        return c.copy(BAMBOO).lerp(BAMBOO_LIGHT, n(x * 0.03, z * 0.03 + 23) * 0.5);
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
const TMP = new THREE.Color();
const GRASS = hex(0xa89e5e);
const GRASS_DARK = hex(0x8a8648);
const GRASS_SUN = hex(0xc4b874);
const VERGE = hex(0x949050);
const MEADOW = hex(0x9aa45a);
const MEADOW_DEEP = hex(0x7e8a48);
const FOREST_FLOOR = hex(0x4e6230);
const EARTH = hex(0x8a6a4a);
const SAND = hex(0xd4c494);
const DESERT = hex(0xd6ae7c);
const DESERT_RED = hex(0xc0805a);
const SCRUB = hex(0x9a9060);
const DESERT_PALE = hex(0xdcc49c);
const SAGE = hex(0xa4a27e);
const PRAIRIE = hex(0xb8a462);
const PRAIRIE_GOLD = hex(0xccb26a);
const PRAIRIE_GREEN = hex(0x9a9a58);
const PINE_FLOOR = hex(0x56653a);
const PINE_DARK = hex(0x445230);
const NEEDLES = hex(0x7a6844);
const BIRCH_GRASS = hex(0x8e9c52);
const BIRCH_LIGHT = hex(0xa8ac62);
const LITTER = hex(0xb09a58);
const MARSH = hex(0x7e8a4a);
const REEDS = hex(0xa89e64);
const MUD = hex(0x5e5840);
const DUNE_GRASS = hex(0x9ea064);
const CANYON_FLOOR = hex(0xc8a078);
const ALPINE = hex(0x7e8e4e);
const ALPINE_DEEP = hex(0x627440);
const SCREE = hex(0x8e8a80);
const GRANITE = hex(0x8a8682);
const GRANITE_DARK = hex(0x6a6662);
const BASALT = hex(0x3c3a3a);
const LIMESTONE = hex(0xc4bca6);
const LIMESTONE_DARK = hex(0x9a9484);
const SLATE = hex(0x545a62);
const VINE_SOIL = hex(0xa8845a);
const VINE_ROW = hex(0x6e8236);
const VINE_GRASS = hex(0x9aa058);
const RICE = hex(0x92b24e);
const RICE_DEEP = hex(0x74983e);
const BUND = hex(0x8a7a50);
const BAMBOO = hex(0x56803e);
const BAMBOO_LIGHT = hex(0x76964a);
/** Sandstone strata, bottom to top, repeating: reds, oranges and a pale cream band. */
const STRATA = [hex(0xb05a3a), hex(0xc8744a), hex(0xd89a68), hex(0x9a4a32), hex(0xe0c49a), hex(0xbc6a44), hex(0xa85236)];
const CROPS = [hex(0xc8b05a), hex(0x96a04a), hex(0x8e6e4c), hex(0xb0a05a), hex(0xc4ae6c), hex(0x84944a), hex(0xaab25a)];
export { ROAD };
