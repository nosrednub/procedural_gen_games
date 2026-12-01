// Small generated assets: an indoor fir tree (vertex-coloured, no snow) and
// the parchment texture of the Big List.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RNG } from '../../engine/rng';

/** Paint every triangle of a non-indexed geometry one colour (flat, faceted look). */
function paint(g: THREE.BufferGeometry, pick: () => THREE.Color): void {
  const n = g.attributes.position.count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i += 3) {
    const c = pick();
    for (let k = 0; k < 3; k++) col.set([c.r, c.g, c.b], (i + k) * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
}

/** A full, tidy indoor fir: stacked cones in seeded greens, a tub at its foot. */
export function firGeometry(rng: RNG, h: number): { geometry: THREE.BufferGeometry; radius: number } {
  const parts: THREE.BufferGeometry[] = [];
  const radius = h * rng.range(0.27, 0.32);
  const green = new THREE.Color().setHSL(rng.range(0.33, 0.42), rng.range(0.35, 0.5), rng.range(0.18, 0.25));
  const tmp = new THREE.Color();
  const tub = new THREE.CylinderGeometry(0.8, 0.65, 0.9, 8).toNonIndexed().translate(0, 0.45, 0);
  const tubCol = new THREE.Color(rng.pick([0xa8302c, 0x8a5a34, 0x2f6a44, 0xc89a2c]));
  paint(tub, () => tubCol);
  parts.push(tub);
  const tiers = rng.int(4, 5);
  const span = h - 1.2;
  for (let i = 0; i < tiers; i++) {
    const f = i / tiers;
    const r = radius * (1 - f * 0.78);
    const th = (span / tiers) * 1.8;
    const cone = new THREE.ConeGeometry(r, th, 8, 1).toNonIndexed();
    cone.rotateY(rng.range(0, Math.PI));
    cone.translate(0, 1.0 + f * span * 0.9 + th / 2, 0);
    paint(cone, () => tmp.copy(green).multiplyScalar(rng.range(0.8, 1.2)));
    parts.push(cone);
  }
  for (const p of parts) p.deleteAttribute('uv');
  const geometry = mergeGeometries(parts);
  parts.forEach((p) => p.dispose());
  return { geometry, radius };
}

/**
 * The Big List: parchment with rows of "names" (dashes of ink: real writing
 * is illegible at this size, and the rhythm of lines is what reads), each
 * with a tick or, rarely, a little cross.
 */
export function paintBoard(rng: RNG): HTMLCanvasElement {
  const cv = document.createElement('canvas');
  cv.width = 56;
  cv.height = 40;
  const c = cv.getContext('2d')!;
  c.fillStyle = '#efe2c0';
  c.fillRect(0, 0, 56, 40);
  c.fillStyle = '#e2d0a4';
  for (let i = 0; i < 40; i++) c.fillRect(rng.int(0, 55), rng.int(0, 39), rng.int(1, 4), 1);
  c.fillStyle = '#a8302c';
  c.fillRect(18, 2, 20, 3); // the heading
  for (let col = 0; col < 2; col++) {
    for (let y = 8; y < 37; y += 3) {
      const x = 3 + col * 27;
      c.fillStyle = '#4a3a30';
      let len = 0;
      while (len < rng.int(10, 18)) {
        const wd = rng.int(2, 5);
        c.fillRect(x + len, y, wd, 1);
        len += wd + 1;
      }
      c.fillStyle = rng.chance(0.93) ? '#2f8a4a' : '#c83a3a';
      c.fillRect(x + 21, y - 1, 2, 2);
    }
  }
  return cv;
}
