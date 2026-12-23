// Under the mountain: a house. Stone or plaster walls, a pitched or a stepped roof, a door, and windows
// that are lit; it is drawn from a handful of flat faces, so a hill town of them is still one mesh.
import * as THREE from 'three';
import type { RNG } from '../../engine/rng';
import type { Solid, V3 } from './trip-geo';

export const WINDOW = new THREE.Color(1.0, 0.72, 0.3);
const WINDOW2 = new THREE.Color(1.0, 0.56, 0.2);
const DARK = new THREE.Color(0x2c2738);
const DOOR = new THREE.Color(0x5a3a30);
const WALLS = [0xb9a184, 0xa98c74, 0xc2ad93, 0x9d8d8a, 0xb58d6f, 0x8f8794].map((h) => new THREE.Color(h));
const ROOFS = [0x7c4a3c, 0x5c5a78, 0x3f6a70, 0x8a5a38, 0x6a4a5c, 0x4a5a80].map((h) => new THREE.Color(h));

/**
 * A house standing on (x, y, z): `w` wide along its front, `h` to the eaves, `l` deep, turned `yaw` (its front's
 * run is (cos yaw, sin yaw) in x, z and it looks out to (sin yaw, -cos yaw)). `sides`: 1 windows on the front,
 * 2 on its ends too. Returns the top of its chimney, if it has one.
 */
export function house(solid: Solid, r: RNG, x: number, y: number, z: number, w: number, h: number, l: number, yaw: number, sides = 1): V3 | null {
  const wall = r.pick(WALLS), roof = r.pick(ROOFS);
  const cx = Math.cos(yaw), sx = Math.sin(yaw);
  // (Its own coordinates: a along the front, b back from it, up.)
  const P = (a: number, up: number, b: number): V3 => [x + a * cx - b * sx, y + up, z + a * sx + b * cx];
  const W = w / 2, L = l / 2;
  solid.quad(P(W, 0, -L), P(-W, 0, -L), P(-W, h, -L), P(W, h, -L), wall);
  solid.quad(P(-W, 0, -L), P(-W, 0, L), P(-W, h, L), P(-W, h, -L), wall);
  solid.quad(P(W, 0, L), P(W, 0, -L), P(W, h, -L), P(W, h, L), wall);
  const kind = r.next();
  const rh = kind < 0.72 ? w * r.range(0.34, 0.62) : 0.5;
  if (kind < 0.42) {
    // A gable to the front.
    const e = 0.35;
    solid.quad(P(W + e, h - e * 0.7, -L - e), P(0, h + rh, -L - e), P(0, h + rh, L), P(W + e, h - e * 0.7, L), roof);
    solid.quad(P(0, h + rh, -L - e), P(-W - e, h - e * 0.7, -L - e), P(-W - e, h - e * 0.7, L), P(0, h + rh, L), roof);
    solid.face3(P(W, h, -L), P(-W, h, -L), P(0, h + rh, -L), wall);
  } else if (kind < 0.72) {
    // The ridge along the street.
    const e = 0.35;
    solid.quad(P(W + e, h - 0.2, -L - e), P(-W - e, h - 0.2, -L - e), P(-W - e, h + rh * 0.8, L * 0.4), P(W + e, h + rh * 0.8, L * 0.4), roof);
    solid.face3(P(-W, h, -L), P(-W, h, L), P(-W, h + rh * 0.8, L * 0.4), wall);
    solid.face3(P(W, h, L), P(W, h, -L), P(W, h + rh * 0.8, L * 0.4), wall);
  } else {
    // A flat roof with a parapet, or a small dome on it.
    solid.quad(P(W, h, -L), P(-W, h, -L), P(-W, h, L), P(W, h, L), roof);
    solid.quad(P(W + 0.2, h - 0.2, -L - 0.2), P(-W - 0.2, h - 0.2, -L - 0.2), P(-W - 0.2, h + 0.5, -L - 0.2), P(W + 0.2, h + 0.5, -L - 0.2), wall);
    if (kind > 0.88 && h > 5) {
      const c = P(0, h, 0);
      const R = w * 0.36;
      solid.lathe(c[0], c[1], c[2], [[R, 0], [R, 0.8], [R * 0.86, 0.8 + R * 0.5], [R * 0.5, 0.8 + R * 0.86], [0.05, 0.8 + R], [0.04, 1.6 + R]], 8, roof);
    }
  }
  // ---- Windows: rows of them, most lit ----
  const f = -L - 0.05;
  const storeys = Math.max(1, Math.floor(h / 2.7));
  const n = Math.max(1, Math.floor(w / 1.9));
  for (let q = 0; q < storeys; q++)
    for (let i = 0; i < n; i++) {
      if (q === 0 && i === Math.floor(n / 2) && r.chance(0.7)) {
        const a = -W + ((i + 0.5) / n) * w;
        solid.quad(P(a + 0.5, 0, f), P(a - 0.5, 0, f), P(a - 0.5, 2, f), P(a + 0.5, 2, f), DOOR);
        continue;
      }
      const lit = r.next();
      if (lit > 0.86) continue;
      const a = -W + ((i + 0.5) / n) * w;
      const b = 0.75 + q * 2.6;
      const on = lit < 0.66;
      solid.quad(P(a + 0.42, b, f), P(a - 0.42, b, f), P(a - 0.42, b + 1.25, f), P(a + 0.42, b + 1.25, f), on ? (lit < 0.4 ? WINDOW : WINDOW2) : DARK, on ? 1 : 0);
    }
  if (sides > 1)
    for (const e of [-1, 1])
      for (let q = 0; q < storeys; q++) {
        if (r.chance(0.35)) continue;
        const a = e * (W + 0.05), b = 0.75 + q * 2.6;
        solid.quad(P(a, b, -0.42 * e), P(a, b, 0.42 * e), P(a, b + 1.25, 0.42 * e), P(a, b + 1.25, -0.42 * e), WINDOW, 1);
      }
  if (r.chance(0.4)) {
    const a = r.range(-0.3, 0.3) * w;
    const q = P(a, h, L * 0.3);
    const up = rh * 0.8 + 1.1;
    solid.box(q[0], q[1], q[2], 0.7, up, 0.7, yaw, wall, DARK);
    return [q[0], q[1] + up, q[2]];
  }
  return null;
}
