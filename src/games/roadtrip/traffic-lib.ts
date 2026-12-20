// What the driving and the traffic share: reasons to slow down, as data. Each
// thing that can slow or stop the car (a light, a herd on the road, road works, a
// tractor ahead, a narrow bridge, the weather) says how fast the car may go, and
// why. The driving (drive.ts) takes the slowest and remembers the reason, so
// every stop can be explained, and only visible things ever cause one.
import type { Junction } from './route';

export interface Limit {
  /** The fastest the car may go, m/s. */
  v: number;
  /** What the child can see that explains it. */
  why: string;
}

/** The traffic module's answers to the driving. All optional. */
export interface Hooks {
  /** Extra limits at this moment (a herd ahead, road works, a slow vehicle). */
  limits?(s: number, v: number, t: number, out: Limit[]): void;
  /** Whether the car may go through the junction now; the reason it may not, or null. */
  hold?(j: Junction, t: number): string | null;
}
export const hooks: Hooks = {};

/** A level crossing's gates (train.ts keeps them up to date): where traffic each way stops, and whether they're down or coming down. */
export interface LevelGate {
  /** The crossing's road position. */
  s: number;
  /** Where a vehicle going our way stops (its front), and one coming the other way. */
  ourStop: number;
  farStop: number;
  shut: boolean;
}
/** The level crossings built now (train.ts adds and removes them). */
export const levelGates = new Set<LevelGate>();

/** The speed from which a car can brake to a stop within `dist` at deceleration `a`. */
export const stopSpeed = (dist: number, a = 1.5) => Math.sqrt(2 * a * Math.max(0, dist));
/** The speed to have `dist` metres before a zone limited to `vz`, braking at `a`. */
export const zoneSpeed = (dist: number, vz: number, a = 1.5) => Math.sqrt(vz * vz + 2 * a * Math.max(0, dist));

/** A record of why the car slowed, for checking the drive: every stop must have a visible cause. */
export const stopLog: { t: number; s: number; why: string; dur: number }[] = [];
