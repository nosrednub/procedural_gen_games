// Shared building blocks for every scene: camera, materials, lighting, particles.
// Scenes should reach for these first and only add what is truly their own.
import * as THREE from 'three';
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

  constructor(elevation = 58, readonly target = new THREE.Vector3()) {
    const el = elevation * DEG;
    this.sin = Math.sin(el);
    this.cos = Math.cos(el);
    this.camera.position.set(target.x, target.y + this.sin * 150, target.z + this.cos * 150);
    this.camera.lookAt(target);
  }

  resize(lowW: number, lowH: number): void {
    const hw = lowW / PPU / 2;
    const hh = lowH / PPU / 2;
    Object.assign(this.camera, { left: -hw, right: hw, top: hh, bottom: -hh });
    this.camera.updateProjectionMatrix();
    this.hx = hw;
    this.hz = hh / this.sin;
  }

  /** Put `obj` at x, y, z with its screen position rounded to whole pixels. */
  place(obj: THREE.Object3D, x: number, z: number, y = 0): void {
    obj.position.set(
      Math.round(x * PPU) / PPU,
      Math.round(y * PPU * this.cos) / (PPU * this.cos),
      Math.round(z * PPU * this.sin) / (PPU * this.sin),
    );
  }
}

// ---- Materials and meshes -----------------------------------------------------
// Materials and box geometries are cached: hundreds of boxes share a handful.

const lamCache = new Map<number, THREE.MeshLambertMaterial>();
/** Flat-shaded matte material for a colour (shared; never mutate it). */
export function lam(color: number): THREE.MeshLambertMaterial {
  let m = lamCache.get(color);
  if (!m) lamCache.set(color, (m = new THREE.MeshLambertMaterial({ color, flatShading: true })));
  return m;
}
/** For geometry painted with per-vertex colours (see flora.ts). */
export const vcol = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });

const boxCache = new Map<string, THREE.BoxGeometry>();
export function boxGeo(w: number, h: number, d: number): THREE.BoxGeometry {
  const k = `${w},${h},${d}`;
  let g = boxCache.get(k);
  if (!g) boxCache.set(k, (g = new THREE.BoxGeometry(w, h, d)));
  return g;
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

/**
 * Warm point lights that fade in after dusk. Keep the count fixed per scene
 * (adding lights later forces every material to recompile) and small (< 8).
 */
export class Lamps {
  private list: THREE.PointLight[] = [];
  constructor(private scene: THREE.Scene) {}

  add(x: number, y: number, z: number, power: number, reach: number, color = 0xffb060, always = false): THREE.PointLight {
    const l = new THREE.PointLight(color, always ? power : 0, reach, 1.7);
    l.position.set(x, y, z);
    l.userData = { power, always };
    this.list.push(l);
    this.scene.add(l);
    return l;
  }

  update(night: number, flicker = 0, t = 0): void {
    for (const l of this.list) {
      const k = l.userData.always ? 1 : smoothstep(0.1, 0.8, night);
      const f = flicker ? 1 + flicker * Math.sin(t * 11 + l.id) * Math.sin(t * 7.3 + l.id * 2) : 1;
      l.intensity = l.userData.power * k * f;
    }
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

/** Snow, leaves, petals, bubbles: points that fall (or rise), drift and wrap around the view. */
export class Drift {
  readonly points: THREE.Points;
  private pos: Float32Array;
  private vel: Float32Array;
  private base: Float32Array;
  private col: Float32Array;
  private bright = 1;

  constructor(scene: THREE.Scene, private rng: RNG, private o: DriftOpts) {
    const n = o.count;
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

  update(dt: number, t: number, windX: number, cam: PixelCamera): void {
    const { pos, vel, o, rng } = this;
    const bx = cam.hx + 10;
    const rise = o.fall[0] < 0;
    for (let i = 0; i < o.count; i++) {
      const j = i * 3;
      pos[j] += (windX * (0.7 + (i % 5) * 0.12) + Math.sin(t * 1.3 + vel[i * 2 + 1]) * o.sway) * dt;
      pos[j + 1] -= vel[i * 2] * dt;
      const out = rise ? pos[j + 1] > o.yMax : pos[j + 1] < 0;
      if (out) {
        pos[j] = rng.range(-bx, bx);
        pos[j + 1] = rise ? 0 : o.yMax;
        pos[j + 2] = rng.range(-cam.hz - 5, cam.hz + 20);
      } else if (pos[j] > bx) pos[j] -= bx * 2;
      else if (pos[j] < -bx) pos[j] += bx * 2;
    }
    this.points.geometry.attributes.position.needsUpdate = true;
  }
}
