// What the child can actually see from the back seat: a point out in the world is
// seen if it is in front of the eye, inside one of the window openings, and not
// behind the land (a hill, a bank, the road's cutting). The game only lets the
// hand ride, and only scores, what passes this test, so a point never comes from
// something hidden. main.ts runs `visibleHits` over the lines at the hand's column
// each frame; that call also leaves the camera and world here, so `canSee` can be
// asked by the scoring (animals) and the moments without passing them around.
import * as THREE from 'three';
import type { Route } from './route';
import { WATER } from './route';
import type { Hit } from './track';
import { REF_W, REF_H } from './paint';
import { LAYOUT } from './interior';

/** Lines further than this are too far to feel (metres from the eye). */
const FAR: Record<Hit['kind'], number> = { wire: 140, fence: 110, bridge: 160, trees: 90, clouds: 1e9, train: 160, lamps: 140 };

let cam: THREE.Camera | null = null;
let route: Route | null = null;
let origin = new THREE.Vector3();
const E = new THREE.Vector3();
const V = new THREE.Vector3();
const P = new THREE.Vector3();
const Q = new THREE.Vector3();

/** Is a reference-pixel point inside the rear or front window opening? */
export function inWindow(x: number, y: number): boolean {
  return inPoly(LAYOUT.rear, x, y) || inPoly(LAYOUT.front, x, y);
}
function inPoly(poly: readonly (readonly number[])[], x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** A scene point (world minus the car) on screen, reference pixels; null behind the eye. */
function toScreen(scene: THREE.Vector3): [number, number] | null {
  if (!cam) return null;
  Q.copy(scene).project(cam);
  if (Q.z >= 1 || Q.z <= -1) return null;
  return [((Q.x + 1) / 2) * REF_W, ((1 - Q.y) / 2) * REF_H];
}

/** Is the land between the eye and a scene point? (Marched along the sight line; the last stretch is the thing itself.) */
function behindLand(scene: THREE.Vector3): boolean {
  if (!cam || !route) return false;
  cam.getWorldPosition(E);
  const n = 12;
  for (let k = 1; k < n; k++) {
    const f = (k / n) * 0.94;
    P.copy(E).lerp(scene, f);
    // Scene to world: the world group sits at `origin`.
    const gy = route.ground(P.x - origin.x, P.z - origin.z) + origin.y;
    if (gy > P.y + 0.25) return true;
  }
  return false;
}

/** Can the child see this WORLD point (as the wildlife and the motes keep them)? */
export function canSee(x: number, y: number, z: number): boolean {
  if (!cam) return true;
  V.set(x + origin.x, y + origin.y, z + origin.z);
  const p = toScreen(V);
  if (!p || !inWindow(p[0], p[1])) return false;
  return !behindLand(V);
}

/**
 * The lines at the hand's column the child can see: near enough, inside a window and not
 * behind the land. (Also keeps the camera and world for `canSee`.)
 */
export function visibleHits(hits: Hit[], camera: THREE.Camera, handX: number, r: Route, world: THREE.Object3D): Hit[] {
  cam = camera;
  route = r;
  origin = world.position;
  camera.getWorldPosition(E);
  const ex = E.x;
  const ey = E.y;
  const ez = E.z;
  return hits.filter((h) => {
    if (h.dist > FAR[h.kind]) return false;
    const sx = ((handX + 1) / 2) * REF_W;
    // (The tree line may run above the top of the window: riding along it's traced lower down.)
    const sy = ((1 - h.y) / 2) * REF_H;
    if (!inWindow(sx, h.kind === 'trees' ? Math.max(sy, 4) : sy)) return false;
    // Where the line crosses the column, out in the scene.
    V.set(handX, h.y, 0.5).unproject(camera);
    V.set(V.x - ex, V.y - ey, V.z - ez).normalize();
    const pt = new THREE.Vector3(ex, ey, ez).addScaledVector(V, h.dist);
    return !behindLand(pt);
  });
}

/**
 * Water the child can see down the hand's column, below the fingertips: the first point of
 * open water along the sight lines from `y` (reference px) down to the sill, in WORLD
 * coordinates, or null if there's none.
 */
export function waterBelow(tipX: number, tipY: number, out: THREE.Vector3): THREE.Vector3 | null {
  if (!cam || !route) return null;
  cam.getWorldPosition(E);
  for (let y = tipY + 20; y < REF_H; y += 28) {
    if (!inWindow(tipX, y)) continue;
    V.set((tipX / REF_W) * 2 - 1, 1 - (y / REF_H) * 2, 0.5).unproject(cam).sub(E).normalize();
    // March out along this sight line until it meets the land or the water's surface.
    for (let d = 3; d < 160; d *= 1.18) {
      P.copy(E).addScaledVector(V, d);
      const wx = P.x - origin.x;
      const wz = P.z - origin.z;
      const wy = P.y - origin.y;
      const g = route.ground(wx, wz);
      if (wy <= WATER + 0.05 && g < WATER) return out.set(wx, WATER, wz);
      if (wy < g) break;
    }
  }
  return null;
}
