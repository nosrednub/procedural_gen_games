// Autumn weather: real leaves. Every leaf you see in the air is one particle
// that either dropped from a crown or was lifted off the lawn by a gust; it
// tumbles downwind and, where it lands, it is painted into the ground as a
// pixel of its own colour. Where a gust lifts one, that pixel turns back to
// grass. So the leaf cover drifts one leaf at a time, smoothly, and the lawn
// slowly rearranges itself downwind of the trees.
//
// Also: drizzle on some seeds. Particles are Points (one draw call each),
// buffers allocated once and rewritten in place.
import * as THREE from 'three';
import { RNG, lerp } from '../../engine/rng';
import { Drift, PixelCamera } from '../../engine/kit';
import type { Ground } from '../../engine/ground';
import type { LeafFlow, TreeSpot } from './park';

type RGB = [number, number, number];
/** Where the ground under (x, z) lives, and what bare grass looks like there. */
export type GroundAt = (x: number, z: number) => { ground: Ground; grass: (x: number, z: number) => RGB } | null;

const HIDE = -60; // parked particles sit far below the ground, where nothing sees them
// Bare gravel and pond-bank mud, for where a leaf lifts off them (see layout.ts).
const GRAVEL: RGB = [187, 166, 128];
const MUD: RGB = [106, 86, 54];

/** A fixed pool of leaf particles of one size. */
class Pool {
  readonly pos: Float32Array;
  readonly vel: Float32Array;
  readonly base: Float32Array;
  readonly col: Float32Array;
  readonly ph: Float32Array;
  readonly free: number[] = [];
  readonly geo = new THREE.BufferGeometry();

  constructor(scene: THREE.Scene, readonly n: number, size: number) {
    this.pos = new Float32Array(n * 3);
    this.vel = new Float32Array(n * 3);
    this.base = new Float32Array(n * 3);
    this.col = new Float32Array(n * 3);
    this.ph = new Float32Array(n);
    for (let i = n - 1; i >= 0; i--) {
      this.pos[i * 3 + 1] = HIDE;
      this.free.push(i);
    }
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    this.geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    const p = new THREE.Points(this.geo, new THREE.PointsMaterial({ size, sizeAttenuation: false, vertexColors: true }));
    p.frustumCulled = false;
    scene.add(p);
  }
}

export class Leaves implements LeafFlow {
  private pools: Pool[];
  private c = new THREE.Color();
  private rgb: RGB = [0, 0, 0];
  private dropClock = 0;
  private liftClock = 0;
  /** A moving "gust front": lifts cluster around it so you see a gust sweep through. */
  private front = { x: 0, z: 0 };
  /** Trees near the view, refreshed every half second by the scene. */
  trees: TreeSpot[] = [];

  constructor(scene: THREE.Scene, private rng: RNG, private at: GroundAt, private cam: PixelCamera, private amount: number) {
    this.pools = [new Pool(scene, 420, 1), new Pool(scene, 110, 2)];
  }

  /** Launch one leaf. Returns false when the pool is full (the leaf just isn't born). */
  private spawn(x: number, y: number, z: number, vx: number, vy: number, vz: number, color: number | RGB): boolean {
    const p = this.pools[this.rng.chance(0.2) ? 1 : 0];
    const i = p.free.pop();
    if (i === undefined) return false;
    p.pos[i * 3] = x;
    p.pos[i * 3 + 1] = y;
    p.pos[i * 3 + 2] = z;
    p.vel[i * 3] = vx;
    p.vel[i * 3 + 1] = vy;
    p.vel[i * 3 + 2] = vz;
    p.ph[i] = this.rng.range(0, 6.28);
    if (typeof color === 'number') {
      this.c.set(color);
      p.base[i * 3] = this.c.r;
      p.base[i * 3 + 1] = this.c.g;
      p.base[i * 3 + 2] = this.c.b;
    } else {
      // A colour read off the canvas (sRGB 0..255): back to linear for the material.
      this.c.setRGB(color[0] / 255, color[1] / 255, color[2] / 255, THREE.SRGBColorSpace);
      p.base[i * 3] = this.c.r;
      p.base[i * 3 + 1] = this.c.g;
      p.base[i * 3 + 2] = this.c.b;
    }
    return true;
  }

  /** Paint one texel of the ground's clean paint (or bare grass, when rgb is null). */
  private paint(x: number, z: number, rgb: RGB | null): void {
    const a = this.at(x, z);
    if (!a) return;
    const g = a.ground;
    const px = Math.floor(g.tx(x));
    const py = Math.floor(g.ty(z));
    if (px < 0 || py < 0 || px >= g.tw || py >= g.th) return;
    // reshade over a single row, answering only for our one texel. Leaves
    // that land on the pond sink (nothing is painted); where a leaf lifts
    // off, the surface underneath shows again: lawn, gravel or mud.
    g.reshade(py, py + 1, (wx, wz, kind) => {
      if (Math.floor(g.tx(wx)) !== px || kind === 2) return null;
      if (rgb) return rgb;
      return kind === 0 ? a.grass(wx, wz) : kind === 1 ? GRAVEL : MUD;
    });
  }

  /** Is the texel at (x, z) a warm leaf? Returns its colour, or null. */
  private leafAt(x: number, z: number): RGB | null {
    const a = this.at(x, z);
    if (!a) return null;
    const g = a.ground;
    const px = Math.floor(g.tx(x));
    const py = Math.floor(g.ty(z));
    if (px < 0 || py < 0 || px >= g.tw || py >= g.th || g.surface[py * g.tw + px] === 2) return null;
    const d = g.ctx.getImageData(px, py, 1, 1).data;
    // Leaves are warm: clearly more red than green. Olive and straw grass aren't.
    if (d[0] < 110 || d[0] < d[1] * 1.25) return null;
    this.rgb[0] = d[0];
    this.rgb[1] = d[1];
    this.rgb[2] = d[2];
    return this.rgb;
  }

  /** Fling n leaves up from a point (a kid landing in a pile, a gust tearing at one). */
  fling(x: number, y: number, z: number, n: number, power: number, colors: readonly number[]): void {
    const r = this.rng;
    for (let i = 0; i < n; i++) {
      const a = r.range(0, 6.28);
      const s = r.range(0.4, 1.8) * power;
      this.spawn(x + Math.cos(a) * 0.3, y, z + Math.sin(a) * 0.3, Math.cos(a) * s, r.range(2, 4.5) * power, Math.sin(a) * s * 0.8, r.pick(colors));
    }
  }

  /** Rake: lift the leaves off a small patch of lawn (they've gone into the pile). */
  clear(x: number, z: number, rad: number): void {
    const a = this.at(x, z);
    if (!a) return;
    const g = a.ground;
    const cx = g.tx(x);
    const cy = g.ty(z);
    const r = rad * g.tpu;
    for (let py = Math.floor(cy - r); py <= cy + r; py++) {
      if (py < 0 || py >= g.th) continue;
      g.reshade(py, py + 1, (wx, wz, kind) => {
        const dx = g.tx(wx) - cx;
        return kind === 0 && dx * dx + (py + 0.5 - cy) ** 2 < r * r ? a.grass(wx, wz) : null;
      });
    }
  }

  update(dt: number, t: number, windX: number, gust: number, night: number): void {
    const r = this.rng;
    const cam = this.cam;
    // Drops: a steady trickle from crowns near the view, more in the wind.
    this.dropClock += dt * this.amount * (3 + gust * 10);
    while (this.dropClock > 1) {
      this.dropClock -= 1;
      if (!this.trees.length) break;
      const tr = this.trees[r.int(0, this.trees.length - 1)];
      const a = r.range(0, 6.28);
      this.spawn(tr.x + Math.cos(a) * tr.r * 0.8, tr.h * r.range(0.55, 0.9), tr.z + Math.sin(a) * tr.r * 0.6, windX * 0.3, -0.2, 0, r.pick(tr.colors));
    }
    // Lifts: in a gust, leaves come up off the lawn around the gust front.
    this.front.x += windX * 1.3 * dt;
    if (Math.abs(this.front.x - cam.target.x) > cam.hx + 8) {
      this.front.x = cam.target.x - cam.hx - 6;
      this.front.z = cam.target.z + r.range(-cam.hz, cam.hz) * 0.8;
    }
    if (gust > 0.4) {
      this.liftClock += dt * (gust - 0.4) * 140;
      for (let tries = 0; this.liftClock > 1 && tries < 40; tries++) {
        const near = r.chance(0.75);
        const x = near ? this.front.x + r.range(-6, 6) : cam.target.x + r.range(-cam.hx, cam.hx);
        const z = near ? this.front.z + r.range(-5, 5) : cam.target.z + r.range(-cam.hz, cam.hz);
        const leaf = this.leafAt(x, z);
        if (!leaf) continue;
        this.liftClock -= 1;
        if (this.spawn(x, 0.05, z, windX * r.range(0.6, 1.2), r.range(1.2, 3.2) * gust, r.range(-0.4, 0.4), leaf)) this.paint(x, z, null);
      }
      this.liftClock = Math.min(this.liftClock, 3);
    }
    const light = lerp(1, 0.32, night);
    for (const p of this.pools) {
      const { pos, vel, base, col, ph } = p;
      for (let i = 0; i < p.n; i++) {
        const j = i * 3;
        if (pos[j + 1] <= HIDE + 1) continue;
        // Air: drag pulls the velocity toward the wind and a slow fall; a
        // flutter (two sines) makes each leaf rock and slide as it drops.
        const k = Math.min(1, dt * 1.6);
        vel[j] += (windX * (0.6 + (i % 5) * 0.12) - vel[j]) * k;
        vel[j + 1] += (-0.75 - (i % 3) * 0.15 - vel[j + 1]) * Math.min(1, dt * 1.2);
        vel[j + 2] += (Math.cos(t * 0.7 + ph[i]) * 0.3 - vel[j + 2]) * k;
        pos[j] += (vel[j] + Math.sin(t * 2.3 + ph[i]) * 0.9) * dt;
        pos[j + 1] += (vel[j + 1] + Math.sin(t * 3.1 + ph[i] * 2) * 0.35) * dt;
        pos[j + 2] += vel[j + 2] * dt;
        // Tumbling: the leaf catches the light as it turns.
        const f = light * (0.72 + 0.28 * Math.abs(Math.sin(t * 4 + ph[i])));
        col[j] = base[j] * f;
        col[j + 1] = base[j + 1] * f;
        col[j + 2] = base[j + 2] * f;
        const far = Math.abs(pos[j] - cam.target.x) > cam.hx + 30 || Math.abs(pos[j + 2] - cam.target.z) > cam.hz + 30;
        if (pos[j + 1] <= 0 || far) {
          // Landed: becomes a pixel of the lawn (a little duller than in the air).
          if (!far) {
            this.c.setRGB(base[j], base[j + 1], base[j + 2]).convertLinearToSRGB();
            this.paint(pos[j], pos[j + 2], [this.c.r * 230, this.c.g * 230, this.c.b * 230]);
          }
          pos[j + 1] = HIDE;
          p.free.push(i);
        }
      }
      p.geo.attributes.position.needsUpdate = true;
      p.geo.attributes.color.needsUpdate = true;
    }
  }
}

/** Light drizzle on some seeds. */
export class Drizzle {
  private d: Drift;
  constructor(scene: THREE.Scene, rng: RNG) {
    this.d = new Drift(scene, rng, { count: 900, size: 1, colors: [0xa8b8c8, 0x8898b0], yMax: 24, fall: [11, 15], sway: 0 });
  }
  update(dt: number, t: number, windX: number, cam: PixelCamera, night: number): void {
    this.d.setBrightness(lerp(0.9, 0.4, night));
    this.d.update(dt, t, windX * 0.5, cam);
  }
}
