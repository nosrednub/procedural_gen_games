// The World is what every scene and activity shares: the three.js scene, the
// camera, the ground, where things are (obstacles), and the time of day.
// Activities are small self-contained vignettes (kids building a snowman, a
// snowball fight) that a scene picks from a pool by seed, so every seed tells
// a different little story.
import * as THREE from 'three';
import { RNG, Noise2D, clamp } from './rng';
import type { PixelCamera } from './kit';
import type { Ground } from './ground';

/** Calm, soft sounds a scene can trigger. Never voices, laughter or alarms. */
export type Sfx =
  | 'snow' // footstep in snow
  | 'paw' // light animal step
  | 'leaf' // footstep in dry leaves
  | 'wood' // footstep on boards, or a soft knock
  | 'stone' // footstep on stone or gravel
  | 'puff' // soft impact: snowball, pillow, leaf pile
  | 'tap' // small tool tap: hammer, chisel
  | 'chime' // tiny bell
  | 'bubble' // underwater bubble
  | 'swish'; // sled run, skate glide, broom

export interface Obstacle {
  x: number;
  z: number;
  rx: number;
  rz: number;
}

/** A named landmark activities can use, e.g. places.pond or places.door. */
export interface Place extends Obstacle {
  /** For irregular shapes; defaults to the ellipse x, z, rx, rz. */
  inside?(x: number, z: number): boolean;
}

export class World {
  readonly obstacles: Obstacle[] = [];
  readonly places: Record<string, Place> = {};
  t = 0;
  night = 0;
  /** 0..1 strength of the scene's weather: wind gust, water current, fire... */
  gust = 0;
  /** Set by the app: plays a sound with stereo pan -1..1. */
  onSfx: ((kind: Sfx, pan: number) => void) | null = null;

  constructor(
    readonly scene: THREE.Scene,
    readonly cam: PixelCamera,
    readonly rng: RNG,
    readonly noise: Noise2D,
    readonly ground: Ground | null = null,
    /** Activities and wanderers stay inside |x| < bounds.x, |z| < bounds.z (and the view). */
    readonly bounds = { x: 34, z: 20 },
  ) {}

  block(x: number, z: number, rx: number, rz = rx): Obstacle {
    const o = { x, z, rx, rz };
    this.obstacles.push(o);
    return o;
  }

  /** Is (x, z) inside the named place? */
  within(name: string, x: number, z: number, shrink = 1): boolean {
    const p = this.places[name];
    if (!p) return false;
    if (p.inside) return p.inside(x, z);
    const dx = (x - p.x) / (p.rx * shrink);
    const dz = (z - p.z) / (p.rz * shrink);
    return dx * dx + dz * dz < 1;
  }

  isFree(x: number, z: number, margin: number): boolean {
    for (const o of this.obstacles) {
      const dx = (x - o.x) / (o.rx + margin);
      const dz = (z - o.z) / (o.rz + margin);
      if (dx * dx + dz * dz < 1) return false;
    }
    return true;
  }

  /** A random free spot with clearance `r`, inside the bounds and the view. */
  spot(r: number, rng: RNG, inset = 2): { x: number; z: number } | null {
    const bx = Math.min(this.cam.hx, this.bounds.x) - inset - r;
    const bz = Math.min(this.cam.hz, this.bounds.z) - inset - r;
    if (bx <= 0 || bz <= 0) return null;
    for (let i = 0; i < 40; i++) {
      const x = rng.range(-bx, bx);
      const z = rng.range(-bz, bz);
      if (this.isFree(x, z, r)) return { x, z };
    }
    return null;
  }

  stamp(x: number, z: number, amt: number, r = 0): void {
    this.ground?.stamp(x, z, amt, r);
  }

  sound(kind: Sfx, x: number): void {
    this.onSfx?.(kind, clamp(x / this.cam.hx, -1, 1));
  }
}

// ---- Activities -------------------------------------------------------------------

export interface Activity {
  update(dt: number, t: number): void;
}

export interface ActivityDef {
  id: string;
  /** Clearance it needs around its centre (world units). It owns that circle. */
  radius: number;
  /** Relative odds of being picked (default 1). */
  weight?: number;
  /** How many copies one seed may have (default 1). */
  max?: number;
  /** Landmarks it needs (keys of world.places); skipped if any is missing. */
  needs?: string[];
  /** Choose its own centre (e.g. on the pond) instead of a random free spot. */
  at?(w: World, rng: RNG): { x: number; z: number } | null;
  /**
   * Build the vignette at (x, z). `home` is its reserved area: pass it to
   * Walkers as `home` so they may move inside it. Use `rng` for every choice.
   */
  spawn(w: World, x: number, z: number, rng: RNG, home: Obstacle): Activity;
}

/** Pick `count` activities by weight, find each a free spot, and build them. */
export function populate(w: World, pool: ActivityDef[], count: number, rng: RNG): Activity[] {
  const used = new Map<string, number>();
  const out: Activity[] = [];
  for (let tries = 0; out.length < count && tries < count * 6; tries++) {
    const open = pool.filter((d) => (used.get(d.id) ?? 0) < (d.max ?? 1) && (d.needs ?? []).every((k) => w.places[k]));
    if (!open.length) break;
    let r = rng.next() * open.reduce((s, d) => s + (d.weight ?? 1), 0);
    const def = open.find((d) => (r -= d.weight ?? 1) < 0) ?? open[0];
    used.set(def.id, (used.get(def.id) ?? 0) + 1);
    const p = def.at ? def.at(w, rng) : w.spot(def.radius, rng);
    if (!p) continue;
    const home = w.block(p.x, p.z, def.radius);
    out.push(def.spawn(w, p.x, p.z, rng.fork(), home));
  }
  return out;
}
