// What the wildlife modules share: the creature record the game can read, the
// time of day and the season as weights, seeded rolls per stretch of road, and a
// few small helpers. No module here imports another wildlife module but this one.
import * as THREE from 'three';
import { RNG, hash3, smoothstep } from '../../engine/rng';
import type { DecorCtx } from './decor';
import type { CarView } from './land';
import type { WildGL } from './wildlife-gl';
import type { Biome } from './route';
import { ROAD } from './route';
import { env } from './env';
import { REF_W, REF_H } from './paint';

/** What a creature looks like from outside (the accessor and the journal read this). */
export interface Creature {
  kind: string;
  x: number;
  y: number;
  z: number;
  /** perched, flying, grazing, alert, fleeing, swimming, ... */
  state: string;
  /** About how big it is (metres), for "can you see it". */
  size: number;
}

/** A group of creatures that lives, moves and is drawn together. */
export interface Group {
  /** Advance; return false when everyone has gone (the group is then dropped). */
  update(dt: number, w: Wild): boolean;
  draw(gl: WildGL, w: Wild): void;
  each(f: (c: Creature) => void): void;
}

/** The shared state each frame. */
export interface Wild {
  c: DecorCtx;
  seed: number;
  t: number;
  /** This frame's step (seconds). */
  dt: number;
  car: CarView;
  /** World position of the scene origin (the car), for projecting. */
  origin: THREE.Vector3;
  /** The hand's fingertips on screen (reference pixels), or null. */
  tip: [number, number] | null;
}

// ---- Time and season --------------------------------------------------------------------

/** Dawn, day, dusk and night as weights 0..1 from env.day (0.3 late afternoon, 0.36 sunset, 0.93 sunrise). */
export function dayParts(): { dawn: number; day: number; dusk: number; night: number } {
  const p = env.day;
  const dusk = smoothstep(0.3, 0.35, p) * (1 - smoothstep(0.41, 0.45, p));
  const dawn = smoothstep(0.86, 0.9, p) * (1 - smoothstep(0.97, 1.0, p)) + (1 - smoothstep(0.0, 0.03, p)) * 0.5;
  const night = smoothstep(0.4, 0.44, p) * (1 - smoothstep(0.87, 0.91, p));
  const day = Math.max(0, 1 - dusk - dawn - night);
  return { dawn, day, dusk, night };
}

const sdist = (a: number, b: number) => Math.abs(((a - b + 6) % 4) - 2);
/** 0 spring, 1 summer, 2 autumn, 3 winter: how much it is that season now (0..1). */
export function seasonW(which: 0 | 1 | 2 | 3): number {
  return smoothstep(1.0, 0.35, sdist(((env.season % 4) + 4) % 4, which));
}

/** Calm enough for small things to be out. */
export const fair = () => env.rain < 0.15 && env.snow < 0.15 && env.storm < 0.3;

// ---- Seeded rolls per stretch of road --------------------------------------------------

/** The same roll for the same stretch of road, kind and seed. */
export function cellRng(seed: number, cell: number, salt: number): RNG {
  return new RNG(hash3(seed ^ 0x77d1, cell, salt));
}

/** How much of a list of landscapes there is at s (0..1, summed). */
export function biomes(w: Wild, s: number, list: readonly Biome[]): number {
  let a = 0;
  for (const b of list) a += w.c.route.amount(s, b);
  return Math.min(1, a);
}

// ---- Seeing --------------------------------------------------------------------------------

const v = new THREE.Vector3();
/** Where a world point is on screen (reference pixels), or null behind the camera. */
export function onScreen(w: Wild, x: number, y: number, z: number, out: [number, number]): [number, number] | null {
  v.set(x, y, z).add(w.origin).project(w.c.car.camera);
  if (v.z < -1 || v.z > 1) return null;
  out[0] = ((v.x + 1) / 2) * REF_W;
  out[1] = ((1 - v.y) / 2) * REF_H;
  return out;
}

/**
 * What something stands on at (x, z): the ground, or by the road the gravel shoulder and the
 * tarmac, which are laid flat at the road's height over the ground's dip (strips.ts), so a bird
 * or a roadrunner on the shoulder stands on the gravel, not hidden under it.
 */
export function surfaceY(w: Wild, x: number, z: number): number {
  const R = w.c.route;
  const g = R.ground(x, z);
  const q = R.near(x, z);
  if (q.d > ROAD.far - 1.15 && q.d < ROAD.shoulder + 0.05) return Math.max(g, R.roadY(Math.max(0, q.s)) + 0.03);
  return g;
}

/** Distance from the car (world, flat). */
export const flat = (w: Wild, x: number, z: number) => Math.hypot(x - w.car.x, z - w.car.z);

/** Road coordinates (s, d) of the car's right: the passenger side is +d. */
export function sideDir(w: Wild, s: number): { fx: number; fz: number; rx: number; rz: number } {
  const h = w.c.route.at(s).h;
  return { fx: Math.cos(h), fz: Math.sin(h), rx: -Math.sin(h), rz: Math.cos(h) };
}

export const TAU = Math.PI * 2;
export const wrapA = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
