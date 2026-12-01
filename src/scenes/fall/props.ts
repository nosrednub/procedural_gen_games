// Park furniture, built into a Batch: every static box of a chunk (benches,
// posts, tables, the gazebo, reeds...) is merged into ONE vertex-coloured
// mesh, so fifty benches cost one draw call. Each builder takes the seeded
// RNG and varies its own proportions and colours, so no two look the same.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RNG, Noise2D } from '../../engine/rng';
import { boxGeo, mesh, vcol } from '../../engine/kit';
import { blobGeometry } from './trees';

/** Collects static geometry in local "frames" (position + turn) and merges it. */
export class Batch {
  private parts: THREE.BufferGeometry[] = [];
  private m = new THREE.Matrix4();
  private r = new THREE.Matrix4();
  private c = new THREE.Color();

  /** Following boxes are placed relative to (x, y, z), turned by `rot` about y. */
  frame(x: number, y: number, z: number, rot = 0): this {
    this.m.makeRotationY(rot).setPosition(x, y, z);
    return this;
  }

  /** A box with its base at local y; optional tilt about z then turn about y. */
  box(w: number, h: number, d: number, color: number, x: number, y: number, z: number, ry = 0, rz = 0): this {
    const g = boxGeo(w, h, d).toNonIndexed();
    g.deleteAttribute('uv');
    g.translate(0, h / 2, 0);
    if (rz) g.rotateZ(rz);
    if (ry) g.rotateY(ry);
    g.translate(x, y, z);
    return this.add(g, color);
  }

  /** Any non-indexed geometry, in local coordinates, one colour (or already painted). */
  add(g: THREE.BufferGeometry, color?: number): this {
    if (color !== undefined) {
      this.c.set(color);
      const n = g.getAttribute('position').count;
      const col = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) col.set([this.c.r, this.c.g, this.c.b], i * 3);
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    }
    g.applyMatrix4(this.r.copy(this.m));
    this.parts.push(g);
    return this;
  }

  build(parent: THREE.Object3D): THREE.Mesh | null {
    if (!this.parts.length) return null;
    const merged = mergeGeometries(this.parts)!;
    this.parts.forEach((p) => p.dispose());
    this.parts = [];
    return mesh(merged, vcol, 0, 0, 0, parent);
  }
}

const WOODS = [0x8a5a3a, 0x6e4630, 0x9a6a40, 0x5a4a3a, 0x7a3a2a, 0x3f5a3a];
const IRON = [0x2a2a30, 0x3a3a3a, 0x2a3a30, 0x3a2a28];

/** A bench facing +z in its frame. Slats or a plank, with or without a back. */
export function bench(b: Batch, rng: RNG, x: number, z: number, rot: number): void {
  const wood = rng.pick(WOODS);
  const legs = rng.chance(0.6) ? rng.pick(IRON) : wood;
  const w = rng.range(1.9, 2.6);
  b.frame(x, 0, z, rot);
  b.box(0.12, 0.5, 0.56, legs, -w / 2 + 0.2, 0, 0).box(0.12, 0.5, 0.56, legs, w / 2 - 0.2, 0, 0);
  if (rng.chance(0.6)) {
    for (const sz of [-0.2, 0, 0.2]) b.box(w, 0.07, 0.17, wood, 0, 0.5, sz);
  } else b.box(w, 0.1, 0.6, wood, 0, 0.48, 0);
  if (rng.chance(0.8)) {
    b.box(0.1, 0.6, 0.08, legs, -w / 2 + 0.2, 0.5, -0.28).box(0.1, 0.6, 0.08, legs, w / 2 - 0.2, 0.5, -0.28);
    b.box(w, 0.14, 0.07, wood, 0, 0.72, -0.3).box(w, 0.14, 0.07, wood, 0, 0.95, -0.3);
  }
}

/** A lamp post; returns the lamp head height. The head itself glows, so it's added separately. */
export function lampPost(b: Batch, rng: RNG, x: number, z: number): number {
  const c = rng.pick(IRON);
  const h = rng.range(3.2, 3.9);
  b.frame(x, 0, z);
  b.box(0.36, 0.3, 0.36, c, 0, 0, 0).box(0.16, h, 0.16, c, 0, 0.3, 0);
  b.box(0.5, 0.08, 0.5, c, 0, h + 0.62, 0).box(0.26, 0.12, 0.26, c, 0, h + 0.7, 0);
  return h + 0.3;
}

/** A picnic table with two bench planks; seats along local ±z. */
export function picnicTable(b: Batch, rng: RNG, x: number, z: number, rot: number): void {
  const wood = rng.pick(WOODS);
  const w = rng.range(2.2, 2.8);
  b.frame(x, 0, z, rot);
  b.box(w, 0.1, 1.0, wood, 0, 0.78, 0);
  for (const s of [-1, 1]) {
    b.box(w, 0.08, 0.36, wood, 0, 0.45, s * 0.85);
    b.box(0.1, 0.8, 1.9, wood, s * (w / 2 - 0.3), 0, 0);
  }
}

/** A round gazebo: posts, a floor, a cone roof. Six or eight sides. */
export function gazebo(b: Batch, rng: RNG, x: number, z: number): { r: number } {
  const sides = rng.pick([6, 8]);
  const r = rng.range(2.6, 3.3);
  const wall = rng.pick([0xe8e2d4, 0xd8d0b8, 0x6a8a6a, 0x8a5a3a]);
  const roof = rng.pick([0x7a3a32, 0x3f5a4a, 0x5a4a5a, 0x8a6a3a]);
  const h = rng.range(2.4, 2.9);
  b.frame(x, 0, z);
  const floor = new THREE.CylinderGeometry(r + 0.3, r + 0.4, 0.3, sides).toNonIndexed();
  floor.deleteAttribute('uv');
  floor.translate(0, 0.15, 0);
  b.add(floor, 0xb8a888);
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * Math.PI * 2;
    b.box(0.2, h, 0.2, wall, Math.cos(a) * r, 0.3, Math.sin(a) * r);
    // A low rail between posts, except at the door (facing the camera).
    if (Math.abs(a + Math.PI / sides - Math.PI / 2) > 0.5) {
      const a2 = a + Math.PI / sides;
      const len = 2 * r * Math.sin(Math.PI / sides);
      b.box(len, 0.1, 0.1, wall, Math.cos(a2) * r * 0.95, 1.0, Math.sin(a2) * r * 0.95, -a2 + Math.PI / 2);
    }
  }
  const cone = new THREE.ConeGeometry(r + 0.9, rng.range(1.4, 2.2), sides).toNonIndexed();
  cone.deleteAttribute('uv');
  cone.translate(0, h + 0.3 + 0.8, 0);
  b.add(cone, roof);
  b.box(0.2, 0.5, 0.2, wall, 0, h + 1.9, 0);
  return { r };
}

/** An A-frame swing set (the seats hang from play.ts, since they move). */
export function swingSet(b: Batch, rng: RNG, x: number, z: number, rot: number): void {
  const c = rng.pick([0x3a5a8a, 0xb83a3a, 0x3f7a4a, 0xd9a23a]);
  b.frame(x, 0, z, rot);
  for (const s of [-1, 1]) {
    b.box(0.14, 3.3, 0.14, c, s * 2.0, 0, 0.5, 0, 0).box(0.14, 3.3, 0.14, c, s * 2.0, 0, -0.5);
  }
  b.box(4.3, 0.16, 0.16, c, 0, 3.2, 0);
}

/** A pumpkin: a squashed orange blob with a green stalk. */
export function pumpkin(b: Batch, rng: RNG, noise: Noise2D, x: number, z: number, s = 1): void {
  const r = rng.range(0.28, 0.45) * s;
  const g = blobGeometry(noise, r, rng.range(0, 99), 0.75);
  g.deleteAttribute('uv');
  g.translate(0, r * 0.6, 0);
  b.frame(x, 0, z).add(g, rng.pick([0xe0772a, 0xd8652a, 0xeb8a30, 0xe8c070]));
  b.box(0.06, 0.16, 0.06, 0x4a6a2a, 0, r * 1.1, 0);
}

/** A hay bale, sometimes with a pumpkin or two on top. */
export function hayBale(b: Batch, rng: RNG, noise: Noise2D, x: number, z: number): void {
  b.frame(x, 0, z, rng.range(-0.4, 0.4)).box(1.4, 0.7, 0.8, rng.pick([0xd8b860, 0xc8a850]), 0, 0, 0);
  if (rng.chance(0.6)) pumpkin(b, rng, noise, x + rng.range(-0.3, 0.3), z, 0.9);
}

/** Reeds and cattails standing along a pond's edge. */
export function reeds(b: Batch, rng: RNG, x: number, z: number): void {
  b.frame(x, 0, z);
  for (let i = rng.int(3, 7); i > 0; i--) {
    const h = rng.range(0.8, 1.7);
    const ox = rng.range(-0.5, 0.5);
    const oz = rng.range(-0.3, 0.3);
    b.box(0.07, h, 0.07, rng.pick([0x8a8a3a, 0x9a8a4a, 0x6a7a34]), ox, 0, oz, 0, rng.range(-0.15, 0.15));
    if (rng.chance(0.3)) b.box(0.13, 0.3, 0.13, 0x5a3a26, ox, h - 0.1, oz);
  }
}

/** A little wooden jetty sticking out over a pond, turned by `rot`. */
export function jetty(b: Batch, rng: RNG, x: number, z: number, rot: number, len: number): void {
  const wood = rng.pick([0x8a6a4a, 0x7a5a3a, 0x9a7a52]);
  b.frame(x, 0, z, rot);
  for (let i = 0; i < len / 0.5; i++) b.box(1.5, 0.1, 0.44, i % 3 ? wood : 0x6a4a32, 0, 0.25, -i * 0.5);
  for (let i = 0; i <= len / 1.6; i++) for (const s of [-0.7, 0.7]) b.box(0.16, 0.5, 0.16, 0x5a3a2a, s, -0.1, -i * 1.6);
}

/** A rubbish bin or a signpost: small things that make a park a park. */
export function trinket(b: Batch, rng: RNG, x: number, z: number, rot: number): void {
  b.frame(x, 0, z, rot);
  if (rng.chance(0.5)) {
    const c = rng.pick([0x3f5a3a, 0x2a2a30, 0x6a4a32]);
    b.box(0.5, 0.8, 0.5, c, 0, 0, 0).box(0.56, 0.08, 0.56, c, 0, 0.8, 0);
  } else {
    b.box(0.12, 2.0, 0.12, 0x5a3a2a, 0, 0, 0);
    b.box(1.1, 0.3, 0.06, 0xd8cca8, 0.4, 1.6, 0, rng.range(-0.3, 0.3)).box(0.9, 0.26, 0.06, 0xc8bc98, -0.3, 1.2, 0, rng.range(2.5, 3.5));
  }
}
