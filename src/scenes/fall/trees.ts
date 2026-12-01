// Autumn trees, grown by recursion like flora.ts's bare tree, but every twig
// tip carries a lumpy blob of leaves. Branches + blobs + trunk are merged into
// ONE geometry per tree with colours painted per face, so a whole tree is a
// single draw call that still casts a proper dappled shadow (light gets
// through the gaps between blobs).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RNG, Noise2D } from '../../engine/rng';

const UP = new THREE.Vector3(0, 1, 0);
const MIN_R = 0.075;

// Leaf palettes. A tree picks one as its main colour and borrows a little
// from a neighbour, the way real maples blush unevenly.
export const PALETTES = {
  red: [0xc23b2a, 0xd8502e, 0xa52e2c, 0xe0663a],
  orange: [0xe0772a, 0xf0953a, 0xcc5c22, 0xe8a048],
  gold: [0xe8b032, 0xf2c64a, 0xd09a2a, 0xf0d870],
  green: [0x6a8a3a, 0x86983c, 0x5a7a34, 0xa8a442],
  rust: [0xa8602a, 0x8f4e2a, 0xb87838, 0x9a5a30],
} as const;
export type PaletteName = keyof typeof PALETTES;

export type TreeShape = 'round' | 'tall' | 'wide';

export interface LeafyOpts {
  height: number;
  shape: TreeShape;
  palette: readonly number[];
  /** A second palette mixed into some faces. */
  accent: readonly number[];
  /** 0..1: share of twig tips that still carry leaves (1 = full crown). */
  fullness: number;
  bark: number;
  /** Birch: pale bark with dark flecks. */
  birch?: boolean;
}

/** Give every triangle of a non-indexed geometry one flat colour. */
export function paintFaces(g: THREE.BufferGeometry, pick: (cy: number, ny: number) => THREE.Color): void {
  const pos = g.getAttribute('position');
  const nor = g.getAttribute('normal');
  const col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i += 3) {
    const cy = (pos.getY(i) + pos.getY(i + 1) + pos.getY(i + 2)) / 3;
    const ny = (nor.getY(i) + nor.getY(i + 1) + nor.getY(i + 2)) / 3;
    const c = pick(cy, ny);
    for (let k = 0; k < 3; k++) col.set([c.r, c.g, c.b], (i + k) * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
}

/** mergeGeometries needs identical attributes: no index, no uv, all with colour. */
function clean(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const n = g.index ? g.toNonIndexed() : g;
  n.deleteAttribute('uv');
  return n;
}

/**
 * A lumpy low-poly ball. Vertices are pushed in and out by noise sampled at
 * their position, so the copies of a vertex shared by neighbouring faces move
 * together and the surface never cracks open.
 */
export function blobGeometry(noise: Noise2D, r: number, ox: number, squash = 0.8): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(r, 0);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    const z = p.getZ(i);
    const k = 0.8 + noise(x * 2.1 + ox, y * 1.7 + z * 2.3 + ox) * 0.45;
    p.setXYZ(i, x * k, y * k * squash, z * k);
  }
  g.computeVertexNormals();
  return g;
}

export function leafyTreeGeometry(rng: RNG, noise: Noise2D, o: LeafyOpts): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const q = new THREE.Quaternion();
  const tmp = new THREE.Color();
  const barkC = new THREE.Color(o.bark);
  const fleck = new THREE.Color(0x2e2a2a);
  // Shape is mostly how far branches fork sideways and how long they are.
  const spread = o.shape === 'wide' ? 1.05 : o.shape === 'tall' ? 0.35 : 0.7;
  const blobR = o.height * (o.shape === 'tall' ? 0.1 : 0.12);
  const tips: THREE.Vector3[] = [];

  const grow = (start: THREE.Vector3, dir: THREE.Vector3, len: number, rad: number, depth: number) => {
    const g = new THREE.CylinderGeometry(Math.max(MIN_R, rad * 0.7), Math.max(MIN_R, rad), len, depth >= 3 ? 5 : 4, 1, true);
    g.translate(0, len / 2, 0);
    q.setFromUnitVectors(UP, dir);
    g.applyQuaternion(q);
    g.translate(start.x, start.y, start.z);
    const c = clean(g);
    paintFaces(c, () => (o.birch && rng.chance(0.25) ? fleck : tmp.copy(barkC).multiplyScalar(rng.range(0.85, 1.1))));
    parts.push(c);
    const end = start.clone().addScaledVector(dir, len);
    if (depth === 0) {
      tips.push(end);
      return;
    }
    // Mid-crown nodes get a blob too, so the crown isn't hollow.
    if (depth === 1 || (depth === 2 && rng.chance(0.4))) tips.push(end);
    const n = rng.chance(0.7) ? 2 : 3;
    const spin = rng.range(0, Math.PI * 2);
    for (let i = 0; i < n; i++) {
      const tilt = i === 0 && depth >= 3 ? rng.range(0.1, 0.3) : rng.range(0.4, 0.8) * spread + 0.15;
      const axis = new THREE.Vector3(1, 0, 0).cross(dir).normalize();
      if (axis.lengthSq() < 0.01) axis.set(0, 0, 1);
      axis.applyAxisAngle(dir, spin + (i * Math.PI * 2) / n + rng.range(-0.4, 0.4));
      const nd = dir.clone().applyAxisAngle(axis, tilt);
      nd.y += o.shape === 'tall' ? 0.3 : 0.12;
      nd.normalize();
      grow(end, nd, len * rng.range(0.66, 0.84), rad * rng.range(0.6, 0.74), depth - 1);
    }
  };

  const lean = new THREE.Vector3(rng.range(-0.1, 0.1), 1, rng.range(-0.1, 0.1)).normalize();
  const trunkLen = o.height * (o.shape === 'tall' ? 0.36 : 0.32);
  grow(new THREE.Vector3(0, -0.3, 0), lean, trunkLen, o.height * 0.034 + 0.1, 4);

  // Leaf blobs at the tips. Some tips are bare (o.fullness), which opens holes
  // in the crown: those holes are the sun spots in the shadow.
  for (const tip of tips) {
    if (!rng.chance(o.fullness)) continue;
    const r = blobR * rng.range(0.75, 1.3);
    const g = clean(blobGeometry(noise, r, rng.range(0, 100), rng.range(0.65, 0.85)));
    g.rotateY(rng.range(0, 6.28));
    g.translate(tip.x, tip.y + r * 0.2, tip.z);
    const base = rng.chance(0.18) ? rng.pick(o.accent) : rng.pick(o.palette);
    paintFaces(g, (cy, ny) => {
      // Lighter on top (where the sky lights it), darker underneath; a few
      // faces take a neighbouring colour for that speckled maple look.
      const k = (ny > 0.4 ? 1.12 : ny < -0.3 ? 0.72 : 0.95) * rng.range(0.9, 1.08);
      if (rng.chance(0.12)) return tmp.set(rng.pick(o.palette)).multiplyScalar(k);
      return tmp.set(base).multiplyScalar(k * (cy > o.height * 0.75 ? 1.05 : 1));
    });
    parts.push(g);
  }
  const merged = mergeGeometries(parts)!;
  parts.forEach((p) => p.dispose());
  return merged;
}

/** A low shrub: a few blobs huddled on the ground. */
export function bushGeometry(rng: RNG, noise: Noise2D, size: number, palette: readonly number[]): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const tmp = new THREE.Color();
  const n = rng.int(3, 5);
  for (let i = 0; i < n; i++) {
    const r = size * rng.range(0.5, 0.8);
    const g = clean(blobGeometry(noise, r, rng.range(0, 100), 0.75));
    const a = (i / n) * 6.28 + rng.range(-0.4, 0.4);
    g.translate(Math.cos(a) * size * 0.5, r * 0.55, Math.sin(a) * size * 0.4);
    const base = rng.pick(palette);
    paintFaces(g, (_cy, ny) => tmp.set(base).multiplyScalar((ny > 0.4 ? 1.1 : ny < -0.3 ? 0.7 : 0.95) * rng.range(0.9, 1.08)));
    parts.push(g);
  }
  const merged = mergeGeometries(parts)!;
  parts.forEach((p) => p.dispose());
  return merged;
}

/** An evergreen without snow: stacked dark cones. Gives the warm colours something to glow against. */
export function pineGeometry(rng: RNG, height: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const tmp = new THREE.Color();
  const green = new THREE.Color().setHSL(rng.range(0.3, 0.38), rng.range(0.35, 0.5), rng.range(0.1, 0.14));
  const trunk = clean(new THREE.CylinderGeometry(0.2, 0.26, 1.2, 5));
  trunk.translate(0, 0.5, 0);
  paintFaces(trunk, () => tmp.set(0x4a3330));
  parts.push(trunk);
  const tiers = rng.int(3, 4);
  const span = height - 0.8;
  const tierH = (span / tiers) * 1.7;
  for (let i = 0; i < tiers; i++) {
    const f = i / tiers;
    const cone = clean(new THREE.ConeGeometry(height * 0.26 * (1 - f * 0.72), tierH, 7, 1));
    cone.rotateY(rng.range(0, Math.PI));
    paintFaces(cone, (_cy, ny) => tmp.copy(green).multiplyScalar((ny > 0.3 ? 1.15 : 0.9) * rng.range(0.88, 1.12)));
    cone.translate(0, 0.8 + f * span * 0.92 + tierH / 2, 0);
    parts.push(cone);
  }
  const merged = mergeGeometries(parts)!;
  parts.forEach((p) => p.dispose());
  return merged;
}

/** A mound of fallen leaves, painted in many warm colours. Grows by scaling. */
export function pileGeometry(rng: RNG, noise: Noise2D, r: number, colors: readonly number[]): THREE.BufferGeometry {
  const g = clean(blobGeometry(noise, r, rng.range(0, 100), 0.42));
  const tmp = new THREE.Color();
  paintFaces(g, (_cy, ny) => tmp.set(rng.pick(colors)).multiplyScalar(ny > 0.3 ? 1.05 : 0.8));
  g.translate(0, r * 0.12, 0);
  return g;
}
