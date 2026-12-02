// The World is what every scene and activity shares: the three.js scene, the
// camera, the ground, where things are (obstacles), and the time of day.
// Activities are small self-contained vignettes (kids building a snowman, a
// snowball fight) that a scene picks from a pool by seed, so every seed tells
// a different little story.
import * as THREE from 'three';
import { RNG, Noise2D, clamp } from './rng';
import type { PixelCamera } from './kit';
import type { Ground } from './ground';
import type { Stock } from './stock';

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

/**
 * Musical cues a scene can send. The music answers with a small gesture
 * (a little rising arpeggio, a swell, a chord change), never anything loud.
 * 'dawn' and 'dusk' are sent by the app automatically.
 */
export type Cue =
  | 'finish' // something got completed: snowman built, toy wrapped
  | 'arrive' // a visitor or vehicle arrives: sleigh, mail, a fish school
  | 'gather' // several characters come together
  | 'dawn'
  | 'dusk';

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

/**
 * State every chunk of a scene shares: the clock, the weather and the sound
 * hooks. Each chunk has its own World (its own obstacles and places), but they
 * all point at one Shared, so `w.night` means the same thing everywhere.
 */
/**
 * Rhythm hooks a scene reports through `Shared` (read by the composer; no app wiring needed).
 * One bus per page: a new `Shared` resets it.
 */
export const rhythmBus = { lilt: 0, glide: 0 };

export class Shared {
  constructor() { rhythmBus.lilt = 0; rhythmBus.glide = 0; }
  t = 0;
  night = 0;
  /** 0..1 strength of the scene's weather: wind gust, water current, fire... */
  gust = 0;
  /**
   * 0..1 how lively the scene is right now. Measured automatically from how far
   * characters walked recently (Walkers report it); the music follows it.
   */
  energy = 0.3;
  motion = 0;
  /** 0..1 weather mood for the music: storm = sparser and darker, sparkle = brighter with high bells. A scene's weather sets them. */
  storm = 0;
  sparkle = 0;
  /** 0..1 swaying/skating going on: the music leans into a gentle 3-beat lilt (eased over phrases). */
  get lilt(): number { return rhythmBus.lilt; }
  set lilt(v: number) { rhythmBus.lilt = v; }
  /** 0..1 sledding/sliding going on: now and then a soft glissando in the bells (eased over phrases). */
  get glide(): number { return rhythmBus.glide; }
  set glide(v: number) { rhythmBus.glide = v; }
  /** How many people the viewer wants on screen (the "people" slider). */
  population = 6;
  /** Set by the app: plays a sound with stereo pan -1..1. */
  onSfx: ((kind: Sfx, pan: number) => void) | null = null;
  /** Set by the app: tells the music something happened. */
  onCue: ((name: Cue, pan: number) => void) | null = null;
  /** Set by the app: a character was clicked; the music plays its motif once. */
  onMotif: ((seed: number, trait: string, kind: string, pan: number) => void) | null = null;
}

/** A rectangle in world units: x0 < x1, z0 < z1. */
export interface Rect {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

/**
 * A way into and out of a world: a door, a hatch, a chimney, a window. When a
 * world has entrances, the Director walks arriving people in THROUGH one (and
 * leaving people out through one) instead of from the edge of the view.
 * The engine moves the character in a straight line along the path
 * outside (ox, oz) -> opening (mx, mz) -> inside apron (x, z), one character at a
 * time (others wait a step back); the scene animates the door, sparkles, etc.
 * in the callbacks.
 */
export interface Entrance {
  kind: 'door' | 'hatch' | 'chimney' | 'window';
  /** Inside apron: clear floor where walkers hand over to normal steering. */
  x: number;
  z: number;
  /** Outside: where people start and finally vanish (off screen, or hidden in the opening). */
  ox: number;
  oz: number;
  /** Optional way-point in the opening itself (the doorway). */
  mx?: number;
  mz?: number;
  /** Relative odds of this entrance (default 1). */
  weight?: number;
  /** Odds multiplier for one character (0 = never uses it). Default 1. */
  who?(obj: THREE.Object3D): number;
  /** Someone starts / finishes passing through (inward: entering the world). */
  begin?(obj: THREE.Object3D, inward: boolean): void;
  end?(obj: THREE.Object3D, inward: boolean): void;
  /** Every frame while passing; u runs 0..1 along the path in the direction of travel. */
  pass?(obj: THREE.Object3D, u: number, inward: boolean): void;
  /** Walking speed through it (default 1.4). */
  speed?: number;
  /** Set by the engine: who is passing through right now. */
  user?: THREE.Object3D | null;
}

export class World {
  readonly obstacles: Obstacle[] = [];
  readonly places: Record<string, Place> = {};
  /** Set by the chunk streamer: the loaded worlds around this one (not itself), for things that cross chunk edges. */
  nearby: (() => World[]) | null = null;
  /** Ways in and out (see Entrance). Empty: people come and go at the edge of the view. */
  readonly entrances: Entrance[] = [];
  /** Counted piles of things (see engine/stock.ts): sources and outcomes of every flow. */
  readonly stocks: Stock[] = [];

  /** Register a way in and out. */
  entrance(e: Entrance): Entrance {
    e.user = null;
    this.entrances.push(e);
    return e;
  }

  /** Pick an entrance for a character (weighted, `who`-aware); null if none fits. */
  pickEntrance(obj: THREE.Object3D, rng: RNG): Entrance | null {
    let sum = 0;
    for (const e of this.entrances) sum += (e.weight ?? 1) * (e.who ? e.who(obj) : 1);
    if (sum <= 0) return null;
    let r = rng.next() * sum;
    for (const e of this.entrances) if ((r -= (e.weight ?? 1) * (e.who ? e.who(obj) : 1)) < 0) return e;
    return this.entrances[this.entrances.length - 1];
  }

  /** Register a stock (a pile that is counted). */
  addStock<T extends Stock>(s: T): T {
    this.stocks.push(s);
    return s;
  }

  /** The live stocks of a kind (two wrapping benches each have a 'gifts' stock). */
  stocksOf(name: string): Stock[] {
    return this.stocks.filter((s) => s.name === name && s.live);
  }

  constructor(
    /** Where this world's objects live: the scene, or one chunk's group. */
    readonly scene: THREE.Object3D,
    readonly cam: PixelCamera,
    readonly rng: RNG,
    readonly noise: Noise2D,
    readonly ground: Ground | null = null,
    /** Activities and wanderers stay inside |x| < bounds.x, |z| < bounds.z (and the view). */
    readonly bounds = { x: 34, z: 20 },
    readonly shared = new Shared(),
    /** For chunks: spots are chosen inside this rectangle instead of the view. */
    readonly area: Rect | null = null,
  ) {
    // A back-reference so engine helpers (interact.ts) can find the world a
    // character lives in by walking up its parents. The first world wins.
    // Non-enumerable, so Object3D.clone()/toJSON() never try to serialise it.
    if (!scene.userData.world) Object.defineProperty(scene.userData, 'world', { value: this, enumerable: false, configurable: true });
  }

  get t() { return this.shared.t; }
  set t(v) { this.shared.t = v; }
  get night() { return this.shared.night; }
  set night(v) { this.shared.night = v; }
  get gust() { return this.shared.gust; }
  set gust(v) { this.shared.gust = v; }
  get energy() { return this.shared.energy; }
  get onSfx() { return this.shared.onSfx; }
  set onSfx(f) { this.shared.onSfx = f; }
  get onCue() { return this.shared.onCue; }
  set onCue(f) { this.shared.onCue = f; }

  /** Walkers call this with the distance they moved. */
  moved(d: number): void {
    this.shared.motion += d;
  }

  /** Once per frame (the app does this): turn recent motion into energy. */
  settle(dt: number): void {
    const s = this.shared;
    const rate = s.motion / Math.max(dt, 1e-3);
    s.motion = 0;
    // About 12 units/second of combined walking counts as fully lively.
    const target = clamp(rate / 12, 0, 1);
    s.energy += (target - s.energy) * Math.min(1, dt * 0.25); // slow: music shouldn't twitch
  }

  /** Stereo position of a world x relative to the view. */
  private pan(x: number): number {
    return clamp((x - this.cam.target.x) / this.cam.hx, -1, 1);
  }

  /** A musical moment: something got finished, someone arrived... (ignored off screen). */
  cue(name: Cue, x = this.cam.target.x, z = this.cam.target.z): void {
    if (this.cam.sees(x, z, 4)) this.shared.onCue?.(name, this.pan(x));
  }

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

  /** A random free spot with clearance `r`: inside the chunk's area, or the bounds and the view. */
  spot(r: number, rng: RNG, inset = 2): { x: number; z: number } | null {
    const a = this.area;
    const bx = Math.min(this.cam.hx, this.bounds.x);
    const bz = Math.min(this.cam.hz, this.bounds.z);
    const x0 = (a ? a.x0 : -bx) + inset + r;
    const x1 = (a ? a.x1 : bx) - inset - r;
    const z0 = (a ? a.z0 : -bz) + inset + r;
    const z1 = (a ? a.z1 : bz) - inset - r;
    if (x1 <= x0 || z1 <= z0) return null;
    for (let i = 0; i < 40; i++) {
      const x = rng.range(x0, x1);
      const z = rng.range(z0, z1);
      if (this.isFree(x, z, r)) return { x, z };
    }
    return null;
  }

  stamp(x: number, z: number, amt: number, r = 0): void {
    this.ground?.stamp(x, z, amt, r);
  }

  /** Play a sound at world x (and z, if given: sounds far off screen are skipped). */
  sound(kind: Sfx, x: number, z?: number): void {
    if (z !== undefined && !this.cam.sees(x, z, 6)) return;
    this.shared.onSfx?.(kind, this.pan(x));
  }
}

// ---- Activities -------------------------------------------------------------------

export interface Activity {
  update(dt: number, t: number): void;
  // Filled in by populate() so the engine can manage crowds; activities ignore these.
  /** Where it was placed. */
  x?: number;
  z?: number;
  /** The world it lives in and the top-level objects it added there. */
  w?: World;
  owned?: THREE.Object3D[];
  home?: Obstacle;
  def?: ActivityDef;
  /** When it started and how long it may run (seconds of scene time). */
  born?: number;
  life?: number;
  /**
   * Life cycle. The engine sets `ending` when it wants the activity to wrap up
   * (its lifetime is over, or fewer people are wanted). The activity sets
   * `done` once it reaches a natural stopping point (people standing, nothing
   * mid-air), or when its story is simply finished. The engine then walks its
   * people away and later brings new ones in for something different.
   * Activities that never set `done` are wrapped up after a 25 s grace period.
   */
  ending?: boolean;
  endAt?: number;
  done?: boolean;
  /** Set when its people were sent away; it stops updating. */
  retired?: boolean;
  retiredAt?: number;
  /** Its leftovers were removed after it had long been off screen. */
  cleared?: boolean;
  /** People still walking in (or props still being built); it starts after. */
  arriving?: number;
  buildPieces?: THREE.Object3D[];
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
  /**
   * Take the props apart piece by piece before the people leave (a train set,
   * an easel, a picnic). Without it, what they made stays (a snowman, a fort)
   * until it has been off screen for a while.
   */
  packUp?: boolean;
  /**
   * Rhythm it adds to the music while it is on screen (0..1 each, summed over activities and capped): `lilt` for swaying or
   * skating (a gentle 3-beat feel), `glide` for sledding and sliding (a soft glissando now and then). The Director
   * sets `shared.lilt` / `shared.glide` from these; ids in its RHYTHM table count too, so a scene needs no edit.
   */
  rhythm?: { lilt?: number; glide?: number };
  /** How long one run lasts, in seconds [min, max] (default 70–200). */
  life?: [number, number];
  /**
   * A job rather than a vignette (a hauler): the Director checks it every few
   * seconds and brings someone in as soon as `at()` finds work, even when the
   * room is a little over the people setting. `at()` returns null when there is none.
   */
  urgent?: boolean;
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
    const def = pickDef(w, pool, rng, used);
    if (!def) break;
    used.set(def.id, (used.get(def.id) ?? 0) + 1);
    const p = def.at ? def.at(w, rng) : w.spot(def.radius, rng);
    if (!p) continue;
    out.push(spawnAt(w, def, p.x, p.z, rng.fork()));
  }
  return out;
}

/** Build one activity at (x, z) and record what the engine needs to manage it. */
export function spawnAt(w: World, def: ActivityDef, x: number, z: number, rng: RNG): Activity {
  const home = w.block(x, z, def.radius);
  const before = new Set(w.scene.children);
  const act = def.spawn(w, x, z, rng, home);
  const [a, b] = def.life ?? [70, 200];
  const out = Object.assign(act, { x, z, w, home, def, born: w.t, life: rng.range(a, b), owned: w.scene.children.filter((o) => !before.has(o)) });
  // Let what it owns know its activity (interact.ts skips idles while it ends).
  for (const o of out.owned) Object.defineProperty(o.userData, 'act', { value: out, enumerable: false, configurable: true, writable: true });
  return out;
}

/** Weighted random pick of an activity a world can host (respecting `max` per `used` and `needs`). */
export function pickDef(w: World, pool: ActivityDef[], rng: RNG, used?: Map<string, number>): ActivityDef | null {
  const open = pool.filter((d) => (!used || (used.get(d.id) ?? 0) < (d.max ?? 1)) && (d.needs ?? []).every((k) => w.places[k]));
  if (!open.length) return null;
  let r = rng.next() * open.reduce((s, d) => s + (d.weight ?? 1), 0);
  return open.find((d) => (r -= d.weight ?? 1) < 0) ?? open[0];
}
