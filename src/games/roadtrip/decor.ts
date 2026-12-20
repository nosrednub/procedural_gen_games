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
  /** A jolt at road position s, 0..1 (bridge joints, a pothole). */
  bump?(s: number): number;
  /**
   * A throwaway one of each thing this module builds only later (a bridge, a bus), so its
   * shaders compile under the title card (warm.ts); `done` takes them down again, keeping their
   * materials (a disposed material lets its program go, and the next one would compile again).
   */
  warm?(): Warm;
}

/** Throwaway things to draw once, and how to take them down. */
export interface Warm {
  roots: THREE.Object3D[];
  done(): void;
}

/** The modules, in order. Each is `(ctx) => Decor`. */
const MODULES: ((c: DecorCtx) => Decor)[] = [scenery, animals, crossings, skylife, traffic, wildlife, soundscape];

export function decorations(c: DecorCtx) {
  const mods = MODULES.map((m) => m(c));
  return {
    update(dt: number, t: number, car: CarView) {
      for (const m of mods) m.update?.(dt, t, car);
    },
    tracks(car: CarView): Track[] {
      return mods.flatMap((m) => m.tracks?.(car) ?? []);
    },
    bump(s: number): number {
      return mods.reduce((a, m) => Math.max(a, m.bump?.(s) ?? 0), 0);
    },
    warm(): Warm[] {
      return mods.flatMap((m) => (m.warm ? [m.warm()] : []));
    },
  };
}
