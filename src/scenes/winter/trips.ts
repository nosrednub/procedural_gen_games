// One-way trips (jogger, lantern walk, skier, toboggan, snowshoe hike, horse ride, dog sled)
// go between real landmarks of the chunk (cabin door, woodpile, woodshed, well, pond edge,
// trail ends, campfire, bench ...) instead of just across the clearing. A trip is chosen in
// `at()` (tripAt) and read back in `spawn()` (tripLeg). With no suitable pair of landmarks
// both fall back to today's behaviour: a free spot and a random line across it.
import type { World } from '../../engine/world';
import type { RNG } from '../../engine/rng';

type Pt = { x: number; z: number };

export interface Leg {
  /** Midpoint of the trip. */
  x: number;
  z: number;
  /** Start and end. */
  ax: number;
  az: number;
  bx: number;
  bz: number;
  /** Heading from start to end, as atan2(dz, dx). */
  yaw: number;
  len: number;
  half: number;
}

const chosen = new WeakMap<World, Leg>();

/** The places people actually go, as free standing points. */
function ends(w: World, within?: { x: number; z: number; r: number }): Pt[] {
  const P = w.places as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  const out: Pt[] = [];
  // A free standing point at (or just beside) the landmark.
  const add = (p?: Pt | null) => {
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.z)) return;
    if (within && Math.hypot(p.x - within.x, p.z - within.z) > within.r) return;
    if (w.isFree(p.x, p.z, 0.3)) return void out.push({ x: p.x, z: p.z });
    for (const r of [1, 1.8, 2.6])
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2 + 1.2;
        const q = { x: p.x + Math.cos(a) * r, z: p.z + Math.sin(a) * r };
        if (w.isFree(q.x, q.z, 0.3)) return void out.push(q);
      }
  };
  if (P.door) add({ x: P.door.x, z: P.door.z + 1.1 });
  if (P.woodpile?.stock) add(P.woodpile.stock.stand);
  if (P.mailbox?.stock) add(P.mailbox.stock.stand);
  for (const k of ['woodshed', 'well', 'campfire', 'bench', 'signpost', 'shrine', 'bridge', 'birdhouse', 'picnic', 'logs']) add(P[k]);
  if (P.pond) {
    add({ x: P.pond.x + P.pond.rx + 0.9, z: P.pond.z + 0.3 });
    add({ x: P.pond.x - P.pond.rx - 0.9, z: P.pond.z + 0.3 });
  }
  const pts = P.trail?.pts as Pt[] | undefined;
  if (pts && pts.length > 1) {
    add(pts[0]);
    add(pts[pts.length - 1]);
  }
  if (P.lake) add(P.lake.shore);
  return out;
}

/**
 * Pick a trip between two landmarks that are `min`..`max` apart, with a clear straight line and
 * its middle in view; its middle is the activity's centre. With none, any free spot (the old way).
 */
export function tripAt(w: World, rng: RNG, radius: number, min: number, max: number): Pt | null {
  // Landmarks of this chunk and of the loaded neighbours (within reach of this chunk, ~40 units at most), so trips can cross chunk edges.
  const near = w.nearby?.() ?? [];
  const reach = Math.min(40, max + 2);
  const e = ends(w);
  if (w.area && near.length) {
    const c = { x: (w.area.x0 + w.area.x1) / 2, z: (w.area.z0 + w.area.z1) / 2, r: Math.hypot(w.area.x1 - w.area.x0, w.area.z1 - w.area.z0) / 2 + reach };
    for (const n of near) e.push(...ends(n, c));
  }
  const worlds = [w, ...near];
  const free = (x: number, z: number, m: number) => worlds.every((o) => o.isFree(x, z, m));
  const legs: Leg[] = [];
  for (let i = 0; i < e.length; i++)
    for (let j = 0; j < e.length; j++) {
      if (i === j) continue;
      const a = e[i];
      const b = e[j];
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      if (len < min || len > max) continue;
      const mx = (a.x + b.x) / 2;
      const mz = (a.z + b.z) / 2;
      if (!w.cam.sees(mx, mz, -2)) continue;
      // The activity is built in this chunk: its middle must lie inside it.
      if (w.area && (mx < w.area.x0 || mx > w.area.x1 || mz < w.area.z0 || mz > w.area.z1)) continue;
      if (!free(a.x, a.z, 0.3) || !free(b.x, b.z, 0.3)) continue;
      let clear = true;
      // The line must be clear, except right at the ends (the landmark's own obstacle is there).
      const k = 2.6 / len;
      for (let u = k; u < 1 - k && clear; u += 1 / Math.max(4, len)) clear = free(a.x + (b.x - a.x) * u, a.z + (b.z - a.z) * u, 0.4);
      if (!clear) continue;
      legs.push({ x: mx, z: mz, ax: a.x, az: a.z, bx: b.x, bz: b.z, yaw: Math.atan2(b.z - a.z, b.x - a.x), len, half: len / 2 });
    }
  if (legs.length) {
    const leg = rng.pick(legs);
    chosen.set(w, leg);
    return { x: leg.x, z: leg.z };
  }
  chosen.delete(w);
  // No pair of landmarks: a free spot in the view, as the Director would have picked.
  const c = w.cam;
  const a = w.area;
  for (let i = 0; i < 30; i++) {
    const x = c.target.x + rng.range(-1, 1) * (c.hx - 4);
    const z = c.target.z + rng.range(-1, 1) * (c.hz - 4);
    if (a && (x < a.x0 + radius || x > a.x1 - radius || z < a.z0 + radius || z > a.z1 - radius)) continue;
    if (w.isFree(x, z, radius)) return { x, z };
  }
  return null;
}

/** The trip `tripAt` chose for this centre, if it chose one. */
export function tripLeg(w: World, x: number, z: number): Leg | null {
  const leg = chosen.get(w);
  chosen.delete(w);
  return leg && Math.abs(leg.x - x) < 1e-6 && Math.abs(leg.z - z) < 1e-6 ? leg : null;
}
