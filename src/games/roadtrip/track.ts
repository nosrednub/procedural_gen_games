// Following a line: where, on screen, does the line the child is tracing cross
// the column the hand is in? One answer feeds the autopilot hand, the player's
// score and the guide marker, so they always agree.
//
// A Track is any line in the world: a power line, a fence rail, a bridge's top
// chord (all road guides, from the route), or the line of clouds (the sky's).
// It's sampled along its length, projected to the screen, and the crossing with
// the hand's column found.
import * as THREE from 'three';
import { Route, GuideKind, RANK } from './route';
import { lane } from './lane';

export interface Track {
  kind: GuideKind;
  /** Stable while it's the same line. */
  id: string;
  /** Lower is preferred. */
  rank: number;
  /** Parameter range to search, and the step between samples. */
  from: number;
  to: number;
  step: number;
  /** The line's point at parameter u in SCENE coordinates (world minus the car), or false where there is none. */
  at(u: number, out: THREE.Vector3): boolean;
}

export interface Hit {
  kind: GuideKind;
  rank: number;
  /** Screen y of the line at the hand's column, normalised device coords (-1 bottom .. 1 top). */
  y: number;
  /** Slope of the line on screen there (screen-y per screen-x, in pixels). */
  slope: number;
  /** Distance from the eye to the point, metres. */
  dist: number;
  /** Which track it came from (stable while the same line goes on). */
  id: string;
}

const P = new THREE.Vector3();
const Q = new THREE.Vector3();
const A = new THREE.Vector3();
const B = new THREE.Vector3();

/** Road guides as tracks, in scene coordinates (the world shifted by -origin). */
export function roadTracks(route: Route, s: number, ox: number, oz: number): Track[] {
  const out: Track[] = [];
  const w = { x: 0, z: 0 };
  // The world is shifted down by the road's height at the car: lines must be too.
  const oy = route.roadY(s);
  for (const g of route.guides(s - 40, s + 420)) {
    // The hand's column looks out at about 55° from straight ahead, so a line d metres
    // out crosses it a little way ahead: only search around there.
    const d = g.d - lane.d;
    const lo = s + d * 0.15 - 40;
    const hi = s + d * 1.7 + 80;
    if (g.s1 < lo || g.s0 > hi) continue;
    out.push({
      kind: g.kind,
      id: `${g.kind}:${Math.round(g.s0)}:${g.d.toFixed(1)}`,
      rank: RANK[g.kind],
      from: Math.max(g.s0, lo),
      to: Math.min(g.s1, hi),
      step: g.kind === 'fence' ? 1 : 1.5,
      at(u, v) {
        const y = g.y(u);
        if (y === null) return false;
        route.worldOf(u, g.d, w);
        v.set(w.x - ox, y - oy, w.z - oz);
        return true;
      },
    });
  }
  return out;
}

/**
 * Where each track crosses the screen column at normalised x = hx. Returns the
 * nearest crossing per track that is in front of the camera and on screen.
 */
export function crossings(tracks: Track[], camera: THREE.Camera, hx: number, aspectPx: number): Hit[] {
  const hits: Hit[] = [];
  const eye = camera.getWorldPosition(new THREE.Vector3());
  tracks.forEach((tr) => {
    let prevOk = false;
    let best: Hit | null = null;
    for (let u = tr.from; u <= tr.to; u += tr.step) {
      const ok = tr.at(u, P);
      if (!ok) {
        prevOk = false;
        continue;
      }
      Q.copy(P).project(camera);
      const front = Q.z < 1 && Q.z > -1;
      if (prevOk && front) {
        // Crossed the column between the previous sample and this one?
        if ((A.x - hx) * (Q.x - hx) <= 0 && A.x !== Q.x) {
          const f = (hx - A.x) / (Q.x - A.x);
          const y = A.y + (Q.y - A.y) * f;
          const dist = B.distanceTo(eye) * (1 - f) + P.distanceTo(eye) * f;
          if (y > -1.1 && y < 1.1 && (!best || dist < best.dist)) {
            best = { kind: tr.kind, rank: tr.rank, y, slope: ((Q.y - A.y) / (Q.x - A.x)) / aspectPx, dist, id: tr.id };
          }
        }
      }
      prevOk = front;
      A.copy(Q);
      B.copy(P);
    }
    if (best) hits.push(best);
  });
  return hits;
}
