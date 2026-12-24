// Special trips: drives through a world of their own (under a mountain, under the sea, on
// the moon), chosen on the start card or with ?trip=<id>. This file is the only thing the rest of
// the game asks, and it is small: each trip's code is a chunk of its own, fetched only when it is chosen,
// so the open road carries none of it.
//
// To add a trip: a row in TRIPS here (its name, its places, its music) and a module that exports `trip`
// (a TripMaker). The trip lays the road (`plan`), builds the ground and everything on it (`build`), and
// says what the light is (`light`). The normal parts (weather, traffic, birds, towns, trees...) don't run:
// a trip starts from the car and an empty road, and adds what it wants.
import type * as THREE from 'three';
import type { Mood } from '../../engine/scene';
import type { DecorCtx, Decor } from './decor';
import type { CarView } from './land';
import type { Route, Stretch, RoadKind } from './route';
import type { Sky } from './sky';
import type { Orbit } from './outside-view';
import type { Finish } from './compose';
import { BIOME_NAMES } from './ui-achievements';

/** Lays the road for a trip (the Route asks for one stretch at a time). */
export interface RoadPlan {
  /** Lay the next stretch: its road (`piece`, one after another) and then its height. */
  lay(r: RoadLayer): void;
  /** The ground's height (world y) at road position s, d metres across from it (the road's height there is `y`). */
  ground(s: number, d: number, y: number): number;
}
/** What the Route lets a plan do. */
export interface RoadLayer {
  /** Which stretch this is, where it starts, and the road's height there. */
  readonly i: number;
  readonly s0: number;
  readonly y0: number;
  /** How far the road's heading is from the way the whole trip goes (radians, + to the right). */
  heading(): number;
  /** Add `len` metres of road, curving `k` (1/m, + to the right). */
  piece(len: number, k: number): void;
  /** Finish the stretch: what the place is, its road's height at each s. */
  done(place: string, road: RoadKind, y: (s: number) => number): void;
}

/** The ground of a trip: what main.ts asks of the land (land.ts Land), whatever it is made of. */
export interface Ground {
  readonly root: THREE.Object3D;
  wide: boolean;
  /** Build a little around the car, nearest first, for at most `budgetMs`. */
  update(dt: number, t: number, car: CarView, budgetMs?: number): void;
  cull(proj: THREE.Matrix4, camWorld: THREE.Matrix4): void;
  readonly counts: { near: number; far: number; queued: number };
  readonly settled: boolean;
  readonly behind: number;
}

/** A trip's world, built. */
export interface TripWorld {
  decor: Decor;
  /** The height on screen (-1..1) of something coming that the hand could reach for, riding along (or null). */
  aim(): number | null;
  /** The light and the air, every frame, after the sky has set the (standing) hour's. */
  light(sky: Sky, car: CarView, t: number): void;
  /** 0..1 the hand is in water, not air: it drifts, slower and softer (hand3d.ts aero). */
  readonly water?: number;
  /** 0..1 things weigh little and nothing blows: the hand floats up (hand3d.ts aero). */
  readonly rise?: number;
}
/** What a trip's own module exports as `trip`. */
export interface TripMaker {
  plan(seed: number): RoadPlan;
  /** The hour that stands still while it lasts (sky.ts 0..1), so it looks the same whenever it is driven. */
  day: number;
  /** Where the view from outside the car settles (outside-view.ts): so that it faces what there is to see. */
  outside?: Orbit;
  /** Something of its own laid over the finished picture (compose.ts finishWith). */
  finish?: Finish;
  /** What the car's mirrors show behind it: the sky's three colours down to the horizon, and the land's three from there (cabin-front.ts MIRROR). */
  mirror?: { sky: readonly [string, string, string]; land: readonly [string, string, string] };
  /** The ground, needed before the rest is built (the car's first look at the world). */
  ground(route: Route, seed: number): Ground;
  build(c: DecorCtx, ground: Ground): TripWorld;
}

export interface TripPlace {
  name: string;
  /** Its colour on the map. */
  color: string;
}
export interface TripInfo {
  id: string;
  name: string;
  /** Shown over the place's name on its card. */
  region: string;
  places: Record<string, TripPlace>;
  /** Two sentences for the start card, in place of the open road's. */
  intro: string;
  /** Its music (with its own `style`, kept all the way). */
  mood: Mood;
  load(): Promise<{ trip: TripMaker }>;
}

export const TRIPS: readonly TripInfo[] = [
  {
    id: 'cavern',
    name: 'Under the mountain',
    region: 'Under the mountain',
    intro: 'Down a lamplit passage and out into a cavern as big as a valley. Hold your hand to the window and trace what goes by: the rope, the lantern cables, crystals that ring.',
    places: {
      down: { name: 'The way down', color: '#a8794a' },
      hall: { name: 'The great cavern', color: '#4d7f9c' },
      city: { name: 'The lamplit city', color: '#d99a3c' },
      crystal: { name: 'The crystal galleries', color: '#9a6fc4' },
      lake: { name: 'The dark lake', color: '#3f6f8f' },
      garden: { name: 'The glowing garden', color: '#4fa58a' },
    },
    // Slow, spare and glassy, with room for the echoes.
    mood: { scale: 'dorian', roots: [45, 48, 50], bpm: [48, 56], lead: 'celesta', bed: 'road', padCutoff: 820, density: 0.28, style: 'ambient' },
    load: () => import('./trip-cavern'),
  },
  {
    id: 'sea',
    name: 'Under the sea',
    region: 'Under the sea',
    intro: 'Down the beach, into the water, and on along the bottom of the sea. Put your hand out of the window and trail it through the kelp, the bubbles and the shoals going by.',
    places: {
      beach: { name: 'Down the beach', color: '#e3bf6e' },
      coral: { name: 'The coral gardens', color: '#e08a72' },
      kelp: { name: 'The kelp forest', color: '#7fa04a' },
      city: { name: 'The sunken city', color: '#5fa9b8' },
      wreck: { name: 'The old wreck', color: '#9a7a58' },
      edge: { name: 'The blue edge', color: '#3a78c4' },
      jelly: { name: 'The jelly lights', color: '#8a7fd0' },
    },
    // Floating: wide, slow, bright chords with the top taken off them.
    mood: { scale: 'lydian', roots: [48, 53, 55], bpm: [46, 54], lead: 'marimba', bed: 'road', padCutoff: 640, density: 0.24, style: 'ambient' },
    load: () => import('./trip-sea'),
  },
  {
    id: 'moon',
    name: 'On the moon',
    region: 'On the moon',
    intro: 'Up a ramp through the clouds, out among the stars, and down onto the moon. Reach out of the window: follow the lamp cable, ring the crystals, send the floating stones drifting.',
    places: {
      up: { name: 'The way up', color: '#d98a6a' },
      plain: { name: 'The quiet plain', color: '#a9a6b8' },
      landing: { name: 'The old landing place', color: '#d9ab4a' },
      town: { name: 'The moon town', color: '#5fae9a' },
      canyon: { name: 'The crystal canyon', color: '#5cc0d8' },
      far: { name: 'The far side', color: '#6a62b0' },
    },
    // Hushed: long high chords a long way apart.
    mood: { scale: 'lydian', roots: [50, 45, 52], bpm: [40, 46], lead: 'celesta', bed: 'road', padCutoff: 720, density: 0.18, style: 'ambient' },
    load: () => import('./trip-moon'),
  },
];

/** The trip the page was opened with (?trip=), or null on the open road. */
export const tripChosen: TripInfo | null = typeof location === 'undefined' ? null : TRIPS.find((t) => t.id === new URLSearchParams(location.search).get('trip')) ?? null;

/** What a stretch of road is called: the trip's place, or the landscape. */
export const stretchName = (st: Pick<Stretch, 'biome' | 'place'>): string => (st.place && tripChosen?.places[st.place]?.name) || BIOME_NAMES[st.biome] || st.biome;
/** A trip's place's colour on the map (undefined on the open road). */
export const placeColor = (st: Pick<Stretch, 'place'>): string | undefined => (st.place ? tripChosen?.places[st.place]?.color : undefined);
/** The journal's entry for a stretch: `biome:lake`, or `place:lake` on a trip. */
export const stretchKey = (st: Pick<Stretch, 'biome' | 'place'>): string => (st.place ? `place:${st.place}` : `biome:${st.biome}`);
