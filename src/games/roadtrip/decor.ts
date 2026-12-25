// Everything else along the drive plugs in here: scenery in the fields, animals,
// bridges, crossroads, the clouds, passing events. Each module registers tile or
// strip decorators (land.decorate / strips.decorate) and may add its own frame
// update, lines for the hand (tracks) and bumps in the road.
import type * as THREE from 'three';
import type { RNG } from '../../engine/rng';
import type { Sfx, Cue } from '../../engine/world';
import type { Route } from './route';
import type { Land, CarView } from './land';
import type { Strips } from './strips';
import type { Car } from './car';
import type { Track } from './track';
import scenery from './scenery';
import animals from './animals';
import crossings from './crossings';
import skylife from './skylife';
import traffic from './traffic';
import wildlife from './wildlife';
import soundscape from './soundscape';
import { lap, now, type Part } from './perf';

export interface DecorCtx {
  route: Route;
  land: Land;
  strips: Strips;
  scene: THREE.Scene;
  /** The world group (shifted by the car's position); add world-placed things here. */
  world: THREE.Group;
  car: Car;
  rng: RNG;
  /** A soft sound; pan -1 (left) .. 1 (right). */
  sound(kind: Sfx, pan: number): void;
  cue(c: Cue): void;
}

/** What a module adds to the drive. All optional. */
export interface Decor {
  update?(dt: number, t: number, car: CarView): void;
  /** Extra lines for the hand (in scene coordinates: world minus the car). */
  tracks?(car: CarView): Track[];
  /**
   * Something the player chose (another weather or season) comes on by `dt` seconds, though the ride may be waiting
   * (the tablet up); true while it does. The modules are then updated with no time gone by, to show it (`shows`).
   */
  glide?(dt: number, car: CarView): boolean;
  /** A jolt at road position s, 0..1 (bridge joints, a pothole). */
  bump?(s: number): number;
  /**
   * A throwaway one of each thing this module builds only later (a bridge, a bus), so its
   * shaders compile under the title card (warm.ts); `done` takes them down again, keeping their
   * materials (a disposed material lets its program go, and the next one would compile again).
   */
  warm?(): Warm;
  /** The child changed seats, so the car changed lanes (lane.ts): take down what was laid for the other side, to be built again. */
  reseat?(): void;
}

/** Throwaway things to draw once, and how to take them down. */
export interface Warm {
  roots: THREE.Object3D[];
  done(): void;
}

/** The modules, in order. Each is `(ctx) => Decor`. */
const MODULES: ((c: DecorCtx) => Decor)[] = [scenery, animals, crossings, skylife, traffic, wildlife, soundscape];
/** Their names, for what each frame costs (perf.ts). */
const NAMES: Part[] = ['scenery', 'animals', 'crossings', 'skylife', 'traffic', 'wildlife', 'soundscape'];

const SHOWS: ReadonlySet<Part> = new Set<Part>(['scenery', 'skylife', 'traffic', 'soundscape']);

/**
 * Every module, built one at a time with `between` awaited after each (a breath: the title card is up
 * meanwhile, and a phone takes half a second for some of them).
 */
export async function decorations(c: DecorCtx, between: () => Promise<void> = async () => {}, trip?: Decor) {
  const mods: Decor[] = [];
  // (On a special trip its own decor stands in for all of these: trips.ts.)
  if (trip) mods.push(trip);
  else
    for (const m of MODULES) {
      mods.push(m(c));
      await between();
    }
  return {
    update(dt: number, t: number, car: CarView) {
      let pt = now();
      for (let i = 0; i < mods.length; i++) {
        mods[i].update?.(dt, t, car);
        pt = lap(NAMES[i], pt);
      }
    },
    /** The ride waiting: is something chosen still coming on (glide)? */
    glide(dt: number, car: CarView): boolean {
      return mods.reduce((a, m) => m.glide?.(dt, car) || a, false);
    },
    /**
     * The land under another sky, no time having gone by: only the modules that show the weather, the season and the
     * hour on standing things. (Creatures are left alone: they work out their speed from the time gone by.)
     */
    shows(t: number, car: CarView): void {
      if (!trip) mods.forEach((m, i) => SHOWS.has(NAMES[i]) && m.update?.(0, t, car));
    },
    reseat(): void {
      for (const m of mods) m.reseat?.();
    },
    tracks(car: CarView): Track[] {
      return mods.flatMap((m) => m.tracks?.(car) ?? []);
    },
    bump(s: number): number {
      return mods.reduce((a, m) => Math.max(a, m.bump?.(s) ?? 0), 0);
    },
    /** The throwaways of each module (see Decor.warm), one module at a time with `between` after each. */
    async warm(between: () => Promise<void> = async () => {}): Promise<Warm[]> {
      const out: Warm[] = [];
      for (const m of mods) {
        if (!m.warm) continue;
        out.push(m.warm());
        await between();
      }
      return out;
    },
  };
}
