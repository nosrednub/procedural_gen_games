// Small moments out of the window, started by the hand: birds lifting off the
// wire, a fox trotting away from the fence, a hawk leaving its post, cows looking
// up, seed fluff and butterflies rising from the verge, snow puffing off a fence.
// Each one happens in the world where it is (its own module moves the creature);
// it then tells the game here, with where it happened (WORLD coordinates) and a
// word for it. feedback.ts takes them each frame: a glint on the thing, a small
// "+N" with the word, the trip points, and, for the best of them, the car easing
// off for a few seconds so there's time to watch (drive.ts `limitSpeed`).
// No module that moves creatures needs to know about scoring or the car.

export interface Moment {
  /** A word for it, shown under the points: "birds", "fox", "hawk", "cow". */
  label: string;
  /** Trip points (before Ride along's share). */
  pts: number;
  /** Where, in world coordinates. */
  x: number;
  y: number;
  z: number;
  /** Seconds to ease the car for (0 or absent: don't). */
  ease?: number;
  /** Something thrown up where it happened, besides the glint: leaves off a hedge, snow, a puff of smoke, a splash. */
  fx?: 'leaves' | 'snow' | 'smoke' | 'splash';
}

const queue: Moment[] = [];
/** The last few, for testing (window.__moments). */
const log: { label: string; pts: number; at: number }[] = [];
if (typeof window !== 'undefined') Object.assign(window, { __moments: log });

/** Something happened out there because of the hand. */
export function moment(m: Moment): void {
  queue.push(m);
  if (queue.length > 24) queue.shift();
  log.push({ label: m.label, pts: m.pts, at: Math.round(performance.now()) });
  if (log.length > 60) log.shift();
}

/** All moments since the last call (feedback.ts). */
export function takeMoments(): Moment[] {
  return queue.splice(0, queue.length);
}

/**
 * What the line under the fingers is called right now, where its own module knows better than its kind
 * (train.ts: the car going by, "boxcars", "the engine"; a special trip: its lantern cables and rails).
 */
export const rideWord = { train: 'train roof', wire: 'wire', lamps: 'tunnel lamps', bridge: 'bridge rail' };
/** And what the cards call a long streak on it (feedback.ts), and the task of riding several rails (score.ts). */
export const CROSS_BRIDGES = 'Cross bridges';
export const rideName = { lamps: 'Lamplighter', bridge: 'Bridge glider', bridges: CROSS_BRIDGES };
