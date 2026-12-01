import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RNG, Noise2D } from '../rng';

const UP = new THREE.Vector3(0, 1, 0);
// Thinnest branch allowed. Below about half a screen pixel a branch breaks up
// into dots, so twigs stop shrinking here.
const MIN_R = 0.075;

function perpendicular(v: THREE.Vector3): THREE.Vector3 {
  const other = Math.abs(v.y) < 0.9 ? UP : new THREE.Vector3(1, 0, 0);
  return new THREE.Vector3().crossVectors(v, other).normalize();
}

/**
 * A bare winter tree grown by recursion: each branch ends by splitting into
 * two or three shorter, thinner branches that lean away from it.
 */
export function bareTreeGeometry(rng: RNG, height: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const q = new THREE.Quaternion();

  const grow = (start: THREE.Vector3, dir: THREE.Vector3, len: number, rad: number, depth: number) => {
    const g = new THREE.CylinderGeometry(
      Math.max(MIN_R, rad * 0.72),
      Math.max(MIN_R, rad),
      len,
      depth >= 3 ? 5 : 4,
      1,
      true,
    );
    g.translate(0, len / 2, 0);
    q.setFromUnitVectors(UP, dir);
    g.applyQuaternion(q);
    g.translate(start.x, start.y, start.z);
    parts.push(g);
    if (depth === 0) return;

    const end = start.clone().addScaledVector(dir, len);
    const n = depth >= 4 ? rng.int(2, 3) : rng.chance(0.75) ? 2 : 3;
    const spin = rng.range(0, Math.PI * 2);
    for (let i = 0; i < n; i++) {
      // The first child of a thick branch carries on nearly straight (a leader);
      // the others fork off sideways.
      const tilt = i === 0 && depth >= 3 ? rng.range(0.1, 0.32) : rng.range(0.5, 1.0);
      const around = spin + (i * Math.PI * 2) / n + rng.range(-0.5, 0.5);
      const axis = perpendicular(dir).applyAxisAngle(dir, around);
      const nd = dir.clone().applyAxisAngle(axis, tilt);
      nd.y += 0.14; // branches reach for the light
      nd.normalize();
      grow(end, nd, len * rng.range(0.62, 0.82), rad * rng.range(0.6, 0.75), depth - 1);
    }
  };

  const lean = new THREE.Vector3(rng.range(-0.12, 0.12), 1, rng.range(-0.12, 0.12)).normalize();
  grow(new THREE.Vector3(0, -0.3, 0), lean, height * 0.3, height * 0.032 + 0.1, 5);
  const merged = mergeGeometries(parts);
  parts.forEach((p) => p.dispose());
  return merged;
}

function paintFaces(g: THREE.BufferGeometry, pick: (cx: number, cy: number, cz: number, ny: number) => THREE.Color) {
  const pos = g.getAttribute('position');
  const nor = g.getAttribute('normal');
  const col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i += 3) {
    const cx = (pos.getX(i) + pos.getX(i + 1) + pos.getX(i + 2)) / 3;
    const cy = (pos.getY(i) + pos.getY(i + 1) + pos.getY(i + 2)) / 3;
    const cz = (pos.getZ(i) + pos.getZ(i + 1) + pos.getZ(i + 2)) / 3;
    const ny = (nor.getY(i) + nor.getY(i + 1) + nor.getY(i + 2)) / 3;
    const c = pick(cx, cy, cz, ny);
    for (let k = 0; k < 3; k++) {
      col[(i + k) * 3] = c.r;
      col[(i + k) * 3 + 1] = c.g;
      col[(i + k) * 3 + 2] = c.b;
    }
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.deleteAttribute('uv');
}

const SNOW = new THREE.Color(0xeef2ff);

/** A conifer: stacked cones, each with snow lying on its upper faces. */
export function coniferGeometry(rng: RNG, height: number): { geometry: THREE.BufferGeometry; baseRadius: number } {
  const parts: THREE.BufferGeometry[] = [];
  const tiers = rng.int(3, 5);
  const baseRadius = height * rng.range(0.24, 0.3);
  const green = new THREE.Color().setHSL(rng.range(0.38, 0.46), rng.range(0.3, 0.42), rng.range(0.16, 0.22));
  const tmp = new THREE.Color();

  const trunk = new THREE.CylinderGeometry(0.2, 0.26, 1.2, 5).toNonIndexed();
  trunk.translate(0, 0.5, 0);
  paintFaces(trunk, () => tmp.set(0x4a3336));
  parts.push(trunk);

  const span = height - 0.8;
  const tierH = (span / tiers) * 1.7;
  for (let i = 0; i < tiers; i++) {
    const f = i / tiers;
    const r = baseRadius * (1 - f * 0.74);
    const y0 = 0.8 + f * span * 0.92;
    const cone = new THREE.ConeGeometry(r, tierH, 7, 2).toNonIndexed();
    cone.rotateY(rng.range(0, Math.PI));
    const snowLine = rng.range(0.3, 0.5);
    paintFaces(cone, (_cx, cy) => {
      const up = cy / tierH + 0.5;
      if (up > snowLine + rng.range(-0.14, 0.14)) return SNOW;
      return tmp.copy(green).multiplyScalar(rng.range(0.85, 1.15));
    });
    cone.translate(0, y0 + tierH / 2, 0);
    parts.push(cone);
  }
  const geometry = mergeGeometries(parts);
  parts.forEach((p) => p.dispose());
  return { geometry, baseRadius };
}

/** A lumpy boulder (or a snow mound when `snowOnly`), snow on anything facing up. */
export function rockGeometry(rng: RNG, noise: Noise2D, radius: number, snowOnly = false): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(radius, 1);
  const pos = g.getAttribute('position');
  const ox = rng.range(0, 100);
  const squash = snowOnly ? rng.range(0.3, 0.45) : rng.range(0.5, 0.75);
  const sx = rng.range(0.85, 1.3);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    // Noise is sampled by position, so vertices shared between faces move together.
    const k = 1 + (noise(x * 1.9 + ox, y * 1.9 + z * 2.7 + ox) - 0.5) * (snowOnly ? 0.25 : 0.5);
    pos.setXYZ(i, x * k * sx, y * k * squash, z * k);
  }
  g.computeVertexNormals();
  const stone = new THREE.Color().setHSL(rng.range(0.6, 0.74), 0.12, rng.range(0.28, 0.36));
  const tmp = new THREE.Color();
  paintFaces(g, (_x, _y, _z, ny) =>
    snowOnly || ny > 0.32 ? SNOW : tmp.copy(stone).multiplyScalar(rng.range(0.85, 1.1)),
  );
  g.translate(0, radius * squash * 0.35, 0);
  return g;
}
