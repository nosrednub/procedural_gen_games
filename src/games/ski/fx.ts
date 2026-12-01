// Particles: falling snow and kicked-up powder.
import * as THREE from 'three';
import { RNG } from '../../engine/rng';
import type { PixelCamera } from '../../engine/kit';

/**
 * Snowfall for a moving camera. The engine's Drift wraps flakes around the
 * world origin, which suits a still scene; here the camera races downhill, so
 * flakes live in world space (and stream up the screen as you pass them) and
 * wrap around the *screen*: a flake that leaves the top edge reappears at the
 * bottom. Screen height of a point is (camZ - z) * sin + y * cos, so wrapping
 * by a fixed screen distance works whatever the flake's height.
 */
export class Snowfall {
  readonly points: THREE.Points;
  private pos: Float32Array;
  private fall: Float32Array;
  private mat: THREE.PointsMaterial;

  constructor(scene: THREE.Scene, private rng: RNG, private max: number, size: number) {
    this.pos = new Float32Array(max * 3);
    this.fall = new Float32Array(max);
    for (let i = 0; i < max; i++) {
      this.pos.set([rng.range(-60, 60), rng.range(0, 24), rng.range(-40, 40)], i * 3);
      this.fall[i] = rng.range(2, 4.2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    this.mat = new THREE.PointsMaterial({ size, sizeAttenuation: false, color: 0xffffff });
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false;
    scene.add(this.points);
  }

  /** `amount` 0..1 of the flakes are drawn (snow thickens at night). */
  update(dt: number, t: number, cam: PixelCamera, target: THREE.Vector3, wind: number, amount: number, bright: number): void {
    const { pos, rng } = this;
    const hh = cam.hz * cam.sin + 2; // half the screen height, in world units on screen
    const hw = cam.hx + 2;
    for (let i = 0; i < this.max; i++) {
      const j = i * 3;
      pos[j] += (wind + Math.sin(t * 1.3 + i) * 0.6) * dt;
      pos[j + 1] -= this.fall[i] * dt;
      if (pos[j + 1] < 0) {
        pos[j + 1] = 24;
        pos[j] = target.x + rng.range(-hw, hw);
        pos[j + 2] = target.z + rng.range(-cam.hz, cam.hz);
      }
      const dx = pos[j] - target.x;
      if (dx > hw) pos[j] -= hw * 2;
      else if (dx < -hw) pos[j] += hw * 2;
      const v = (target.z - pos[j + 2]) * cam.sin + pos[j + 1] * cam.cos;
      if (v > hh) pos[j + 2] += (2 * hh) / cam.sin;
      else if (v < -hh) pos[j + 2] -= (2 * hh) / cam.sin;
    }
    this.points.geometry.attributes.position.needsUpdate = true;
    this.points.geometry.setDrawRange(0, Math.round(this.max * amount));
    this.mat.color.setScalar(bright);
  }
}

/** Puffs of snow: a fixed pool of particles that fly, slow down and fade. */
export class Puffs {
  private n: number;
  private pos: Float32Array;
  private col: Float32Array;
  private vel: Float32Array;
  private life: Float32Array;
  private next = 0;
  private geo = new THREE.BufferGeometry();
  private shade = 1;

  constructor(scene: THREE.Scene, private rng: RNG, n = 220, size = 2) {
    this.n = n;
    this.pos = new Float32Array(n * 3);
    this.col = new Float32Array(n * 4);
    this.vel = new Float32Array(n * 3);
    this.life = new Float32Array(n);
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    this.geo.setAttribute('color', new THREE.BufferAttribute(this.col, 4));
    const pts = new THREE.Points(this.geo, new THREE.PointsMaterial({ size, sizeAttenuation: false, vertexColors: true, transparent: true, depthWrite: false }));
    pts.frustumCulled = false;
    scene.add(pts);
  }

  /** Throw `count` flecks from (x, y, z), spread `spread`, pushed by (vx, vz), rising `up`. */
  burst(x: number, y: number, z: number, count: number, spread: number, up: number, vx = 0, vz = 0): void {
    const { rng } = this;
    for (let k = 0; k < count; k++) {
      const i = this.next;
      this.next = (this.next + 1) % this.n; // oldest particle is reused first
      const j = i * 3;
      this.pos[j] = x + rng.range(-0.3, 0.3);
      this.pos[j + 1] = y + rng.range(0, 0.4);
      this.pos[j + 2] = z + rng.range(-0.3, 0.3);
      this.vel[j] = vx + rng.range(-spread, spread);
      this.vel[j + 1] = rng.range(up * 0.4, up);
      this.vel[j + 2] = vz + rng.range(-spread, spread);
      this.life[i] = rng.range(0.5, 1);
    }
  }

  /** `shade` dims the flecks at night (they're unlit). */
  update(dt: number, shade: number): void {
    this.shade = shade;
    const drag = Math.exp(-3 * dt);
    for (let i = 0; i < this.n; i++) {
      const j = i * 3;
      if (this.life[i] <= 0) {
        this.col[i * 4 + 3] = 0;
        continue;
      }
      this.life[i] -= dt * 1.1;
      this.vel[j] *= drag;
      this.vel[j + 2] *= drag;
      this.vel[j + 1] -= 7 * dt;
      this.pos[j] += this.vel[j] * dt;
      this.pos[j + 1] = Math.max(0.05, this.pos[j + 1] + this.vel[j + 1] * dt);
      this.pos[j + 2] += this.vel[j + 2] * dt;
      const c = i * 4;
      this.col[c] = this.col[c + 1] = this.shade;
      this.col[c + 2] = this.shade * 1.04;
      this.col[c + 3] = Math.max(0, this.life[i]) * 0.9;
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.color.needsUpdate = true;
  }

  clear(): void {
    this.life.fill(0);
  }
}
