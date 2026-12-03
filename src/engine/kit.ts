// Shared building blocks for every scene: camera, materials, lighting, particles.
// Scenes should reach for these first and only add what is truly their own.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RNG, lerp, smoothstep } from './rng';

/** Screen pixels per world unit. A person is ~2.4 units tall (about 19 px). */
export const PPU = 8;
export const DEG = Math.PI / 180;

// ---- Camera -----------------------------------------------------------------

/**
 * Orthographic camera tilted down by `elevation` degrees. It also knows how to
 * snap positions to whole screen pixels, which stops small sprites shimmering.
 */
export class PixelCamera {
  readonly camera = new THREE.OrthographicCamera(-40, 40, 22, -22, 1, 400);
  readonly sin: number;
  readonly cos: number;
  /** Half the visible ground, in world units (x across, z up the screen). */
  hx = 30;
  hz = 20;
  /** Zoom: screen pixels per world unit. Whole numbers keep pixels square. */
  ppu = PPU;
  /** Where the camera looks (the centre of the view). Move it to pan. */
  readonly target = new THREE.Vector3();
  private low = [640, 360];

  constructor(elevation = 58, target?: THREE.Vector3) {
    const el = elevation * DEG;
    this.sin = Math.sin(el);
    this.cos = Math.cos(el);
    if (target) this.target.copy(target);
    this.lookAt(this.target.x, this.target.z);
  }

  resize(lowW: number, lowH: number): void {
    this.low = [lowW, lowH];
    if (this.bounds && this.ppu < this.minPpu) this.ppu = this.minPpu;
    const hw = lowW / this.ppu / 2;
    const hh = lowH / this.ppu / 2;
    Object.assign(this.camera, { left: -hw, right: hw, top: hh, bottom: -hh });
    this.camera.updateProjectionMatrix();
    this.hx = hw;
    this.hz = hh / this.sin;
  }

  /**
   * A single-room scene sets this: the view stays inside the rectangle (world
   * x/z) and can't zoom out past it, so the room always fills the screen.
   */
  bounds: { x0: number; z0: number; x1: number; z1: number } | null = null;

  /** The farthest zoom allowed: with bounds, the room just fills the screen. */
  get minPpu(): number {
    const b = this.bounds;
    if (!b) return 0;
    return Math.max(this.low[0] / (b.x1 - b.x0), this.low[1] / ((b.z1 - b.z0) * this.sin));
  }

  setZoom(ppu: number): void {
    ppu = Math.max(ppu, this.minPpu);
    this.ppu = ppu;
    this.resize(this.low[0], this.low[1]);
    this.lookAt(this.target.x, this.target.z);
  }

  /**
   * Centre the view on (x, z). The camera is snapped to the same pixel lattice
   * as everything else, so the scene glides a whole pixel at a time instead of
   * shimmering while panning.
   */
  lookAt(x: number, z: number): void {
    const b = this.bounds;
    if (b) {
      // Keep the whole view inside the room; centre it where the room is smaller.
      const fit = (v: number, lo: number, hi: number, half: number) => (hi - lo <= half * 2 ? (lo + hi) / 2 : Math.min(hi - half, Math.max(lo + half, v)));
      x = fit(x, b.x0, b.x1, this.hx);
      z = fit(z, b.z0, b.z1, this.hz);
    }
    this.target.set(x, 0, z);
    const sx = Math.round(x * this.ppu) / this.ppu;
    const sz = Math.round(z * this.ppu * this.sin) / (this.ppu * this.sin);
    this.camera.position.set(sx, this.sin * 150, sz + this.cos * 150);
    this.camera.lookAt(sx, 0, sz);
  }

  /** Is the point within the view, plus a margin in world units? */
  sees(x: number, z: number, margin = 0): boolean {
    return Math.abs(x - this.target.x) < this.hx + margin && Math.abs(z - this.target.z) < this.hz + margin;
  }

  /** Put `obj` at x, y, z with its screen position rounded to whole pixels. */
  place(obj: THREE.Object3D, x: number, z: number, y = 0): void {
    const p = this.ppu;
    obj.position.set(Math.round(x * p) / p, Math.round(y * p * this.cos) / (p * this.cos), Math.round(z * p * this.sin) / (p * this.sin));
  }
}

// ---- Materials and meshes -----------------------------------------------------
// Materials and box geometries are cached: hundreds of boxes share a handful.

const lamCache = new Map<number, THREE.MeshLambertMaterial>();
/** Flat-shaded matte material for a colour (shared; never mutate it). */
export function lam(color: number): THREE.MeshLambertMaterial {
  let m = lamCache.get(color);
  if (!m) {
    lamCache.set(color, (m = new THREE.MeshLambertMaterial({ color, flatShading: true })));
    shared.add(m);
  }
  return m;
}
/** For geometry painted with per-vertex colours (see flora.ts). */
export const vcol = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });

const boxCache = new Map<string, THREE.BoxGeometry>();
const shared = new WeakSet<object>([vcol]);
/** Sizes round to 1/32 unit (invisible at pixel scale) so random sizes still share geometry. */
export function boxGeo(w: number, h: number, d: number): THREE.BoxGeometry {
  const q = (v: number) => Math.round(v * 32) / 32;
  const k = `${q(w)},${q(h)},${q(d)}`;
  let g = boxCache.get(k);
  if (!g) {
    boxCache.set(k, (g = new THREE.BoxGeometry(q(w), q(h), q(d))));
    shared.add(g);
  }
  return g;
}

/**
 * Static batching: merge every plain mesh under `root` (except those inside
 * `skip`) into one mesh per material. Hundreds of trees and boxes become a
 * handful of draw calls. Only for things that never move again.
 */
export function batchStatic(root: THREE.Object3D, skip: THREE.Object3D[] = []): void {
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const buckets = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const done: THREE.Mesh[] = [];
  const walk = (o: THREE.Object3D) => {
    if (skip.includes(o)) return;
    const m = o as THREE.Mesh;
    if (m.isMesh && !Array.isArray(m.material) && !(m as THREE.InstancedMesh).isInstancedMesh && m.castShadow && !m.userData.dynamic) {
      const g = (m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone()).applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld));
      for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'color') g.deleteAttribute(k);
      const list = buckets.get(m.material) ?? [];
      list.push(g);
      buckets.set(m.material, list);
      done.push(m);
    }
    o.children.slice().forEach(walk);
  };
  walk(root);
  for (const m of done) {
    m.removeFromParent();
    if (!shared.has(m.geometry)) m.geometry.dispose();
  }
  for (const [mat, list] of buckets) {
    // Geometries can only merge if they carry the same attributes.
    const groups = new Map<string, THREE.BufferGeometry[]>();
    for (const g of list) {
      const key = Object.keys(g.attributes).sort().join();
      groups.set(key, [...(groups.get(key) ?? []), g]);
    }
    for (const gs of groups.values()) {
      const merged = mergeGeometries(gs);
      gs.forEach((g) => g.dispose());
      if (merged) root.add(mesh(merged, mat));
    }
  }
}

/** Free the GPU memory of everything under `root`, except cached shared assets. */
export function disposeTree(root: THREE.Object3D): void {
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.geometry && !shared.has(m.geometry)) m.geometry.dispose();
    const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
    for (const mat of mats) {
      if (shared.has(mat)) continue;
      (mat as THREE.MeshBasicMaterial).map?.dispose();
      mat.dispose();
    }
  });
}

/** A mesh that casts and receives shadows, optionally added to a parent. */
export function mesh(
  geo: THREE.BufferGeometry,
  mat: THREE.Material | THREE.Material[] | number,
  x = 0,
  y = 0,
  z = 0,
  parent?: THREE.Object3D,
): THREE.Mesh {
  const m = new THREE.Mesh(geo, typeof mat === 'number' ? lam(mat) : mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  parent?.add(m);
  return m;
}

/** A box whose base sits at y (not its centre): easier for stacking things. */
export function box(
  w: number,
  h: number,
  d: number,
  mat: THREE.Material | number,
  x = 0,
  y = 0,
  z = 0,
  parent?: THREE.Object3D,
): THREE.Mesh {
  return mesh(boxGeo(w, h, d), mat, x, y + h / 2, z, parent);
}

// ---- Things that glow at night ---------------------------------------------------

/** Unlit materials whose brightness rises at night; optional blinking. */
export class Glows {
  private list: { mat: THREE.MeshBasicMaterial; color: THREE.Color; day: number; blink?: [number, number] }[] = [];

  /** `day` is the brightness by day (0..1); `blink` is [speed, phase]. */
  add(hex: number, day = 0.5, blink?: [number, number]): THREE.MeshBasicMaterial {
    const mat = new THREE.MeshBasicMaterial({ color: hex });
    this.list.push({ mat, color: new THREE.Color(hex), day, blink });
    return mat;
  }

  update(night: number, t: number): void {
    for (const g of this.list) {
      let v = lerp(g.day, 1, night);
      if (g.blink) v *= Math.sin(t * g.blink[0] + g.blink[1]) > -0.3 ? 1 : 0.3;
      g.mat.color.copy(g.color).multiplyScalar(v);
    }
  }
}

export interface LampSpot {
  x: number;
  y: number;
  z: number;
  power: number;
  reach: number;
  color: number;
  always: boolean;
  /** 0..1 how much this lamp flickers (fire). */
  flicker: number;
}

/**
 * Warm point lights that fade in after dusk. Any number of lamp spots can be
 * registered, but only a fixed pool of real lights exists (adding lights would
 * force every material to recompile); each frame the pool moves to the spots
 * nearest the middle of the view.
 */
export class Lamps {
  private spots: LampSpot[] = [];
  private pool: THREE.PointLight[] = [];

  constructor(scene: THREE.Scene, size = 6) {
    for (let i = 0; i < size; i++) {
      const l = new THREE.PointLight(0xffb060, 0, 10, 1.7);
      this.pool.push(l);
      scene.add(l);
    }
  }

  add(x: number, y: number, z: number, power: number, reach: number, color = 0xffb060, always = false, flicker = 0): LampSpot {
    const s = { x, y, z, power, reach, color, always, flicker };
    this.spots.push(s);
    return s;
  }

  remove(s: LampSpot): void {
    const i = this.spots.indexOf(s);
    if (i >= 0) this.spots.splice(i, 1);
  }

  /** `near`: the camera target, so the nearest lamps get the real lights. */
  update(night: number, t = 0, near?: THREE.Vector3): void {
    const nx = near?.x ?? 0;
    const nz = near?.z ?? 0;
    const d = (s: LampSpot) => (s.x - nx) ** 2 + (s.z - nz) ** 2;
    const list = this.spots.length > this.pool.length ? [...this.spots].sort((a, b) => d(a) - d(b)) : this.spots;
    const dark = smoothstep(0.1, 0.8, night);
    this.pool.forEach((l, i) => {
      const s = list[i];
      if (!s) return void (l.intensity = 0);
      l.position.set(s.x, s.y, s.z);
      l.distance = s.reach;
      l.color.setHex(s.color);
      const f = s.flicker ? 1 + s.flicker * Math.sin(t * 11 + i) * Math.sin(t * 7.3 + i * 2) : 1;
      l.intensity = s.power * (s.always ? 1 : dark) * f;
    });
  }
}

// ---- Light over a day ---------------------------------------------------------

type V3 = [number, number, number];
/**
 * A moment in the day: when (0..1), light elevation and azimuth in degrees, the
 * colour the light gives flat ground (linear RGB), the ambient colour that fills
 * shadows, and how much of night it is. Where `sun` is black the light can jump
 * position unseen (sun to moon).
 */
export interface LightKey {
  t: number;
  el: number;
  az: number;
  sun: V3;
  amb: V3;
  night: number;
}
export const OFF: V3 = [0, 0, 0];

/** A sun (or moon) with hard shadows plus ambient fill, driven through keys. */
export class DayCycle {
  readonly ambient = new THREE.AmbientLight(0xffffff, 1);
  readonly sun = new THREE.DirectionalLight(0xffffff, 1);
  night = 0;
  private dir = new THREE.Vector3();

  /** `extent`: half-size of the shadow box; keep it just big enough for the world. */
  constructor(scene: THREE.Scene, private keys: LightKey[], extent = 100, mapSize = 4096) {
    const s = this.sun;
    s.castShadow = true;
    s.shadow.mapSize.set(mapSize, mapSize);
    Object.assign(s.shadow.camera, { left: -extent, right: extent, top: extent, bottom: -extent, near: 1, far: 420 });
    s.shadow.bias = -0.0006;
    s.shadow.normalBias = 0.04;
    scene.add(this.ambient, s, s.target);
  }

  private basis = new THREE.Matrix4();
  private inv = new THREE.Matrix4();
  private snap = new THREE.Vector3();

  /**
   * Keep the shadow box centred on what the camera sees. The centre is snapped
   * to whole shadow-map texels (in the light's own frame), otherwise hard
   * shadow edges crawl while panning.
   */
  follow(target: THREE.Vector3, half?: number): void {
    const s = this.sun;
    const cam = s.shadow.camera as THREE.OrthographicCamera;
    // Fit the shadow box to the view (passed as `half`, in world units) so
    // nothing off screen is drawn into the shadow map.
    if (half && Math.abs(cam.right - half) > 0.5) {
      Object.assign(cam, { left: -half, right: half, top: half, bottom: -half });
      cam.updateProjectionMatrix();
    }
    const texel = (cam.right - cam.left) / s.shadow.mapSize.x;
    this.basis.lookAt(this.dir, new THREE.Vector3(), new THREE.Vector3(0, 1, 0));
    this.inv.copy(this.basis).invert();
    const p = this.snap.copy(target).applyMatrix4(this.inv);
    p.x = Math.round(p.x / texel) * texel;
    p.y = Math.round(p.y / texel) * texel;
    p.applyMatrix4(this.basis);
    s.target.position.copy(p);
    s.position.copy(this.dir).multiplyScalar(160).add(p);
  }

  /** p: 0..1 through the cycle. */
  apply(p: number): void {
    const K = this.keys;
    let i = 0;
    while (i < K.length - 2 && p >= K[i + 1].t) i++;
    const a = K[i];
    const b = K[i + 1];
    const f = smoothstep(a.t, b.t, p);
    const el = lerp(a.el, b.el, f) * DEG;
    const az = lerp(a.az, b.az, f) * DEG;
    this.dir.set(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az));
    this.sun.position.copy(this.dir).multiplyScalar(160);
    // Lambert divides by pi and flat ground only catches sin(elevation) of the
    // light, so scale up to land on the colour the key asks for.
    const k = Math.PI / Math.max(Math.sin(el), 0.35);
    const mix = (u: V3, v: V3, j: number) => lerp(u[j], v[j], f);
    this.sun.color.setRGB(mix(a.sun, b.sun, 0) * k, mix(a.sun, b.sun, 1) * k, mix(a.sun, b.sun, 2) * k);
    this.ambient.color.setRGB(mix(a.amb, b.amb, 0) * Math.PI, mix(a.amb, b.amb, 1) * Math.PI, mix(a.amb, b.amb, 2) * Math.PI);
    this.night = lerp(a.night, b.night, f);
  }
}

// ---- Drifting particles ---------------------------------------------------------

export interface DriftOpts {
  count: number;
  /** Point size in screen pixels (1 or 2 suit pixel art). */
  size: number;
  colors: number[];
  /** Height band particles live in. */
  yMax: number;
  /** Vertical speed range; negative values rise (bubbles). */
  fall: [number, number];
  /** Side-to-side wobble amplitude. */
  sway: number;
}

/** How many times `count` a Drift can grow to, and the box (bx * bz) that `count` is for. */
const DRIFT_ROOM = 8;
const DRIFT_REF = (30 + 10) * (20 + 20); // PixelCamera's default half-view plus the margins update() adds

/** Snow, leaves, petals, bubbles: points that fall (or rise), drift and wrap around the view. */
export class Drift {
  readonly points: THREE.Points;
  private pos: Float32Array;
  private vel: Float32Array;
  private base: Float32Array;
  private col: Float32Array;
  private bright = 1;
  private lastBx = 0;
  private lastBz = 0;

  /** Particles in use: `count` for a one-screen view, more for a wider one (see update). */
  private n: number;

  constructor(scene: THREE.Scene, private rng: RNG, private o: DriftOpts) {
    this.n = o.count;
    // Room for a view several screens wide (all monitors as one view) at the same density.
    const n = o.count * DRIFT_ROOM;
    this.pos = new Float32Array(n * 3);
    this.vel = new Float32Array(n * 2);
    this.base = new Float32Array(n * 3);
    this.col = new Float32Array(n * 3);
    const c = new THREE.Color();
    for (let i = 0; i < n; i++) {
      this.pos.set([rng.range(-70, 70), rng.range(0, o.yMax), rng.range(-40, 50)], i * 3);
      this.vel.set([rng.range(o.fall[0], o.fall[1]), rng.range(0, 6.28)], i * 2);
      c.set(rng.pick(o.colors));
      this.base.set([c.r, c.g, c.b], i * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    this.points = new THREE.Points(g, new THREE.PointsMaterial({ size: o.size, sizeAttenuation: false, vertexColors: true }));
    this.points.frustumCulled = false;
    g.setDrawRange(0, this.n);
    this.setBrightness(1);
    scene.add(this.points);
  }

  /** Dim the particles at night (they are unlit). */
  setBrightness(b: number): void {
    if (Math.abs(b - this.bright) < 0.01 && b !== 1) return;
    this.bright = b;
    for (let i = 0; i < this.col.length; i++) this.col[i] = this.base[i] * b;
    this.points.geometry.attributes.color.needsUpdate = true;
  }

  /** `windZ` is optional drift up/down the screen. Particles live around the camera target. */
  update(dt: number, t: number, windX: number, cam: PixelCamera, windZ = 0): void {
    const { pos, vel, o, rng } = this;
    const cx = cam.target.x;
    const cz = cam.target.z;
    const bx = cam.hx + 10;
    const bz = cam.hz + 20;
    const scatter = bx < this.lastBx - 1e-3 || bz < this.lastBz - 1e-3;
    // When the box grows (zooming out), the particles are all still in the old,
    // smaller box. Move a share of them, the new area's fraction, to random
    // spots in the whole box so the density stays even instead of bunched in the middle.
    // They go only into the newly uncovered margin, so inside and outside match.
    const ox = this.lastBx;
    const oz = this.lastBz;
    const grow = ox > 0 && bx * bz > ox * oz + 1e-3 ? 1 - (ox * oz) / (bx * bz) : 0;
    this.lastBx = bx;
    this.lastBz = bz;
    // `count` is the density for a one-screen view (the camera's default box);
    // a wider view (zoomed out, or spanning several monitors) gets more particles,
    // placed across the box, so it doesn't thin out.
    const want = Math.round(o.count * Math.min(DRIFT_ROOM, Math.max(1, (bx * bz) / DRIFT_REF)));
    if (want > this.n) {
      for (let i = this.n; i < want; i++) {
        pos[i * 3] = cx + rng.range(-bx, bx);
        pos[i * 3 + 1] = rng.range(0, o.yMax);
        pos[i * 3 + 2] = cz + rng.range(-bz, bz);
      }
    }
    if (want !== this.n) this.points.geometry.setDrawRange(0, (this.n = want));
    const n = this.n;
    if (grow > 0) {
      for (let i = 0; i < n; i++) {
        if (rng.next() >= grow) continue;
        let x = 0;
        let z = 0;
        for (let k = 0; k < 8; k++) {
          x = rng.range(-bx, bx);
          z = rng.range(-bz, bz);
          if (Math.abs(x) > ox || Math.abs(z) > oz) break;
        }
        pos[i * 3] = cx + x;
        pos[i * 3 + 2] = cz + z;
      }
    }
    const rise = o.fall[0] < 0;
    for (let i = 0; i < n; i++) {
      const j = i * 3;
      const k = 0.7 + (i % 5) * 0.12;
      pos[j] += (windX * k + Math.sin(t * 1.3 + vel[i * 2 + 1]) * o.sway) * dt;
      pos[j + 2] += windZ * k * dt;
      pos[j + 1] -= vel[i * 2] * dt;
      const out = rise ? pos[j + 1] > o.yMax : pos[j + 1] < 0;
      if (out) {
        pos[j] = cx + rng.range(-bx, bx);
        pos[j + 1] = rise ? 0 : o.yMax;
        pos[j + 2] = cz + rng.range(-bz + 15, bz);
      } else {
        // Wrap around the view so panning never runs out of particles. A small
        // step past the edge (wind, panning) wraps to the far side. When the box
        // has just shrunk (zooming in) or the view jumped, a particle left outside
        // is scattered across the whole box instead: wrapping would pack every
        // such particle into one thin strip along the far edge.
        const ox = pos[j] - cx;
        const oz = pos[j + 2] - cz;
        if (ox > bx) pos[j] = !scatter && ox - bx < 3 ? pos[j] - bx * 2 : cx + rng.range(-bx, bx);
        else if (ox < -bx) pos[j] = !scatter && -bx - ox < 3 ? pos[j] + bx * 2 : cx + rng.range(-bx, bx);
        if (oz > bz) pos[j + 2] = !scatter && oz - bz < 3 ? pos[j + 2] - bz * 2 : cz + rng.range(-bz, bz);
        else if (oz < -bz) pos[j + 2] = !scatter && -bz - oz < 3 ? pos[j + 2] + bz * 2 : cz + rng.range(-bz, bz);
      }
    }
    this.points.geometry.attributes.position.needsUpdate = true;
  }
}
