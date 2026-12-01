// The chaser: a rolling wall of snow. A white mass covers everything uphill
// of its front; along the front, snow chunks tumble and bounce; a powder cloud
// billows ahead of it. It moves at a steady pace that rises with distance, so
// it only gains on you when you slow down, plough through powder or tumble.
import * as THREE from 'three';
import { RNG, Noise2D, smoothstep, lerp } from '../../engine/rng';
import { cruise } from './skier';
import { mesh, lam, vcol, PixelCamera } from '../../engine/kit';
import { rockGeometry } from '../../engine/flora';
import { SNOW_HEX } from './props';

/** The furthest it ever falls behind (just past the top of the screen), growing a little as it speeds up. */
export const maxGap = (d: number) => lerp(34, 46, smoothstep(0, 3000, d));

interface Lump {
  m: THREE.Mesh;
  x: number;
  r: number;
  ph: number;
  spin: number;
}

/** Seconds the cornice cracks and groans before it lets go. */
const CRACK = 0.9;

export class Avalanche {
  z = -40;
  speed = 0;
  /** Seconds since the run started: the cornice cracks, then lets go. */
  trig = 0;
  /** Distance still to be gained from a lurch (drained over about half a second). */
  private surge = 0;
  private front: Lump[] = [];
  private back: Lump[] = [];
  private body: THREE.Mesh;
  private group = new THREE.Group();
  // Powder cloud: particles born at the front that rise, surge ahead and fade.
  private n = 420;
  private pos = new Float32Array(this.n * 3);
  private vel = new Float32Array(this.n * 3);
  private col = new Float32Array(this.n * 4);
  private life = new Float32Array(this.n);
  private maxLife = new Float32Array(this.n);
  private cloud: THREE.BufferGeometry;

  constructor(scene: THREE.Scene, private rng: RNG, private noise: Noise2D) {
    const geos = [1.2, 1.5, 1.8, 2.2].map((r) => rockGeometry(rng.fork(), noise, r, true));
    const lump = (x: number, big: boolean): Lump => {
      const g = rng.pick(geos);
      const m = mesh(g, vcol, 0, 0, 0, this.group);
      const s = big ? rng.range(1.3, 1.9) : rng.range(0.8, 1.2);
      m.scale.setScalar(s);
      return { m, x, r: s, ph: rng.range(0, 6.28), spin: rng.range(2, 4.5) };
    };
    for (let x = -80; x <= 80; x += 3.2) this.front.push(lump(x + rng.range(-0.8, 0.8), false));
    for (let x = -80; x <= 80; x += 4.5) this.back.push(lump(x + rng.range(-1, 1), true));
    // The settled mass behind the front: one big white block reaching far uphill.
    this.body = mesh(new THREE.BoxGeometry(200, 2.4, 140), lam(SNOW_HEX), 0, 1.2, 0, this.group);
    scene.add(this.group);

    this.cloud = new THREE.BufferGeometry();
    this.cloud.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    this.cloud.setAttribute('color', new THREE.BufferAttribute(this.col, 4));
    const pts = new THREE.Points(this.cloud, new THREE.PointsMaterial({ size: 4, sizeAttenuation: false, vertexColors: true, transparent: true, depthWrite: false }));
    pts.frustumCulled = false;
    this.group.add(pts);
  }

  reset(z: number): void {
    this.z = z;
    this.speed = 0;
    this.trig = 0;
    this.surge = 0;
    this.life.fill(0);
  }

  /**
   * Its pace at distance d, as a share of your cruising speed: half at first,
   * creeping up to three quarters by ~5.5 km, so slow stretches and tumbles cost more and more.
   */
  pace(d: number): number {
    return cruise(d) * lerp(0.47, 0.74, smoothstep(0, 5500, d));
  }

  /** A tumble shakes snow loose: the avalanche lurches closer (further, the further down you are). */
  lurch(d: number): void {
    this.surge += 3 + Math.min(6, d / 1000);
  }

  /** The cornice at the top of the slope is shaking, about to let go. */
  get cracking(): boolean {
    return this.trig > 0 && this.trig < CRACK;
  }

  /** 0 when far, 1 when it's on top of you. */
  closeness(playerZ: number): number {
    return 1 - smoothstep(3, 34, playerZ - this.z);
  }

  /** `chase`: move (false on the title screen). Returns the gap to the player. */
  update(dt: number, t: number, playerZ: number, d: number, chase: boolean, cam: PixelCamera, viewX: number, shade: number): number {
    if (chase) {
      this.trig += dt;
      // Held by the cornice until it lets go, then a surge up to its pace (not a jump).
      this.speed = this.pace(d) * smoothstep(CRACK, CRACK + 0.5, this.trig);
      this.z += this.speed * dt;
      // A tumble shakes snow loose: the front surges forward over half a second.
      const take = this.surge * (1 - Math.exp(-dt * 6));
      this.surge -= take;
      this.z += take;
      // Far behind, it catches up smoothly rather than snapping.
      const over = playerZ - this.z - maxGap(d);
      if (over > 0 && this.trig > CRACK) this.z += over * Math.min(1, dt * 1.5);
    }
    const gap = playerZ - this.z;
    // Only animate when it could be on screen (things uphill of the top edge are hidden).
    const visible = gap < cam.hz * 1.6 + 6;
    this.group.visible = visible;
    if (!visible) return gap;

    const z = this.z;
    cam.place(this.body, 0, z - 72);
    for (let i = 0; i < this.front.length; i++) {
      const L = this.front[i];
      // The front edge bulges and recedes along its length (noise over x and time).
      const bulge = (this.noise(L.x * 0.08, t * 0.35) - 0.5) * 4;
      const bob = Math.abs(Math.sin(t * 3.2 + L.ph)) * 0.6;
      const shake = this.cracking ? Math.sin(t * 40 + L.ph * 3) * 0.12 : 0;
      cam.place(L.m, L.x + shake, z - 0.6 + bulge + Math.sin(t * 1.7 + L.ph) * 0.8, L.r * 0.5 + bob);
      L.m.rotation.x += dt * L.spin; // rolling forward, downhill
      L.m.rotation.z = Math.sin(t + L.ph) * 0.4;
    }
    for (const L of this.back) {
      const bob = Math.abs(Math.sin(t * 2.4 + L.ph)) * 0.8;
      cam.place(L.m, L.x, z - 4.5 + Math.sin(t * 1.1 + L.ph) * 1.2, 1.6 + bob);
      L.m.rotation.x += dt * L.spin * 0.6;
    }

    // Cloud particles: reborn at the front across the visible width.
    const { pos, vel, col, life, maxLife, rng } = this;
    const span = cam.hx + 8;
    for (let i = 0; i < this.n; i++) {
      const j = i * 3;
      if (life[i] <= 0) {
        maxLife[i] = life[i] = rng.range(1, 2.4);
        pos[j] = viewX + rng.range(-span, span);
        pos[j + 1] = rng.range(0.5, 3);
        pos[j + 2] = z + rng.range(-4, 0.5);
        vel[j] = rng.range(-1.5, 1.5);
        vel[j + 1] = rng.range(1.5, 4.5);
        vel[j + 2] = this.speed * rng.range(0.95, 1.3) + 1;
      }
      life[i] -= dt;
      pos[j] += vel[j] * dt;
      pos[j + 1] += vel[j + 1] * dt;
      pos[j + 2] += vel[j + 2] * dt;
      vel[j + 1] *= 1 - dt * 0.8;
      const a = Math.max(0, life[i] / maxLife[i]);
      const c = i * 4;
      col[c] = col[c + 1] = shade;
      col[c + 2] = shade * 1.03;
      col[c + 3] = a * a * 0.75;
    }
    this.cloud.attributes.position.needsUpdate = true;
    this.cloud.attributes.color.needsUpdate = true;
    return gap;
  }
}
