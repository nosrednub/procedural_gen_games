// Winter-only scenery geometry: bushes, reeds, birds, and a small builder (VB)
// that merges coloured primitives into ONE vertex-coloured geometry. Everything
// built with VB is drawn with kit's shared `vcol` material, so it joins the
// chunk's existing vertex-colour batch and costs no extra draw calls.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RNG } from '../../engine/rng';

export const SNOW_HEX = 0xeef2ff;
/** Colour by face: centroid (x, y, z) and the face normal's y. */
export type Paint = number | ((x: number, y: number, z: number, ny: number) => number);

const tmpC = new THREE.Color();
const M = new THREE.Matrix4();
const Q = new THREE.Quaternion();
const E = new THREE.Euler();
const P = new THREE.Vector3();
const S = new THREE.Vector3();

/** Vertex-colour builder: add primitives, then geo() merges them. */
export class VB {
  private parts: THREE.BufferGeometry[] = [];

  /** Add any geometry, transformed, painted face by face. */
  add(g: THREE.BufferGeometry, paint: Paint, x = 0, y = 0, z = 0, ry = 0, rx = 0, rz = 0, sx = 1, sy = 1, sz = 1): this {
    const n = g.index ? g.toNonIndexed() : g;
    if (n !== g) g.dispose();
    for (const k of Object.keys(n.attributes)) if (k !== 'position' && k !== 'normal') n.deleteAttribute(k);
    n.clearGroups();
    // Paint in the primitive's own frame (so "upper half of this cone" means
    // what it says), then move it into place.
    n.computeVertexNormals();
    const pos = n.getAttribute('position');
    const nor = n.getAttribute('normal');
    const col = new Float32Array(pos.count * 3);
    for (let i = 0; i + 2 < pos.count; i += 3) {
      if (typeof paint === 'number') tmpC.set(paint);
      else {
        const cx = (pos.getX(i) + pos.getX(i + 1) + pos.getX(i + 2)) / 3;
        const cy = (pos.getY(i) + pos.getY(i + 1) + pos.getY(i + 2)) / 3;
        const cz = (pos.getZ(i) + pos.getZ(i + 1) + pos.getZ(i + 2)) / 3;
        const ny = (nor.getY(i) + nor.getY(i + 1) + nor.getY(i + 2)) / 3;
        tmpC.set(paint(cx, cy, cz, ny));
      }
      for (let k = 0; k < 3; k++) col.set([tmpC.r, tmpC.g, tmpC.b], (i + k) * 3);
    }
    n.setAttribute('color', new THREE.BufferAttribute(col, 3));
    M.compose(P.set(x, y, z), Q.setFromEuler(E.set(rx, ry, rz, 'YXZ')), S.set(sx, sy, sz));
    n.applyMatrix4(M);
    this.parts.push(n);
    return this;
  }

  /** A box whose base sits at y. */
  box(w: number, h: number, d: number, paint: Paint, x = 0, y = 0, z = 0, ry = 0, rx = 0, rz = 0): this {
    const g = new THREE.BoxGeometry(w, h, d);
    g.translate(0, h / 2, 0);
    return this.add(g, paint, x, y, z, ry, rx, rz);
  }

  /** A box plus a thin snow cap on top (overhanging a touch). */
  snowBox(w: number, h: number, d: number, paint: Paint, x = 0, y = 0, z = 0, ry = 0, cap = 0.12): this {
    this.box(w, h, d, paint, x, y, z, ry);
    return this.box(w + 0.06, cap, d + 0.06, SNOW_HEX, x, y + h, z, ry);
  }

  /** A cylinder (base at y), optionally tilted. */
  cyl(r0: number, r1: number, h: number, seg: number, paint: Paint, x = 0, y = 0, z = 0, ry = 0, rx = 0, rz = 0): this {
    const g = new THREE.CylinderGeometry(r0, r1, h, seg);
    g.translate(0, h / 2, 0);
    return this.add(g, paint, x, y, z, ry, rx, rz);
  }

  /** A log lying along x (centre at x, y, z), end grain lighter. */
  log(len: number, r: number, bark: number, end: number, x: number, y: number, z: number, ry = 0): this {
    const g = new THREE.CylinderGeometry(r, r, len, 6);
    return this.add(g, (_x, _y, _z, ny) => (Math.abs(ny) > 0.9 ? end : bark), x, y, z, ry, 0, Math.PI / 2);
  }

  /**
   * A gabled roof: a triangular prism, ridge along x, `w` long, `d` deep, `h`
   * high, base at y. Slopes are snow, the gable ends `gable`.
   */
  roof(w: number, h: number, d: number, gable: number, x = 0, y = 0, z = 0, ry = 0, snow = SNOW_HEX): this {
    const s = new THREE.Shape();
    s.moveTo(-d / 2, 0);
    s.lineTo(d / 2, 0);
    s.lineTo(0, h);
    s.closePath();
    const g = new THREE.ExtrudeGeometry(s, { depth: w, bevelEnabled: false });
    g.translate(0, 0, -w / 2);
    g.rotateY(Math.PI / 2);
    return this.add(g, (_x, _y, _z, ny) => (ny > 0.2 ? snow : ny < -0.5 ? gable : gable), x, y, z, ry);
  }

  /** A lumpy blob (icosahedron), scaled; faces facing up get snow above `snowUp`. */
  blob(r: number, color: number, rng: RNG, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1, snowUp = 0.5, shade = 0.12): this {
    const g = new THREE.IcosahedronGeometry(r, 0);
    const pos = g.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      const k = rng.range(0.85, 1.12);
      pos.setXYZ(i, pos.getX(i) * k, pos.getY(i) * k, pos.getZ(i) * k);
    }
    const base = new THREE.Color(color);
    return this.add(g, (_x, _y, _z, ny) => (ny > snowUp + rng.range(-0.15, 0.15) ? SNOW_HEX : tmpC.copy(base).multiplyScalar(rng.range(1 - shade, 1 + shade)).getHex()), x, y, z, rng.range(0, 6.28), 0, 0, sx, sy, sz);
  }

  get empty(): boolean {
    return !this.parts.length;
  }

  geo(): THREE.BufferGeometry {
    const g = mergeGeometries(this.parts);
    this.parts.forEach((p) => p.dispose());
    this.parts = [];
    return g;
  }
}

// ---- Bushes ------------------------------------------------------------------------

export type BushKind = 'evergreen' | 'twig' | 'berry' | 'juniper';

/** Stems fanning out of the ground, each with a fork or two. Returns the tips. */
function stems(vb: VB, rng: RNG, n: number, len: number, color: number): { x: number; y: number; z: number }[] {
  const tips: { x: number; y: number; z: number }[] = [];
  const stem = (x: number, y: number, z: number, a: number, tilt: number, l: number, depth: number) => {
    vb.cyl(0.06, 0.08, l, 4, color, x, y, z, a, 0, tilt);
    // Where the stem ends (rotation order YXZ: tilt about z then turn about y).
    const ex = x - Math.sin(tilt) * l * Math.cos(a);
    const ez = z + Math.sin(tilt) * l * Math.sin(a);
    const ey = y + Math.cos(tilt) * l;
    if (depth > 0) for (let i = 0; i < 2; i++) stem(ex, ey, ez, a + rng.range(-0.9, 0.9), tilt + rng.range(-0.3, 0.35), l * rng.range(0.45, 0.65), depth - 1);
    else tips.push({ x: ex, y: ey, z: ez });
  };
  for (let i = 0; i < n; i++) stem(rng.range(-0.15, 0.15), 0, rng.range(-0.15, 0.15), rng.range(0, 6.28), rng.range(0.15, 0.7), len * rng.range(0.6, 1), 1);
  return tips;
}

/** A small shrub, about 1-2.5 units across. Draw with vcol. */
export function bushGeometry(rng: RNG, kind: BushKind, size = 1): { geometry: THREE.BufferGeometry; radius: number } {
  const vb = new VB();
  let radius = 0.8 * size;
  if (kind === 'evergreen') {
    // Snow-capped evergreen shrub: a few dark green lumps heaped together.
    const green = new THREE.Color().setHSL(rng.range(0.36, 0.45), rng.range(0.28, 0.4), rng.range(0.15, 0.21)).getHex();
    const n = rng.int(3, 5);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 6.28 + rng.range(-0.4, 0.4);
      const d = i === 0 ? 0 : rng.range(0.3, 0.6) * size;
      const r = rng.range(0.42, 0.62) * size * (i === 0 ? 1.15 : 1);
      vb.blob(r, green, rng, Math.cos(a) * d, r * 0.55, Math.sin(a) * d, 1, rng.range(0.8, 1), 1, 0.35);
    }
    radius = 0.95 * size;
  } else if (kind === 'twig') {
    // Bare deciduous shrub: red-osier dogwood, grey hazel or yellow willow stems.
    const col = rng.pick([0x8a2f2c, 0x9a3a30, 0x6a5a58, 0x5a4a48, 0xa08a3a]);
    const tips = stems(vb, rng, rng.int(5, 8), rng.range(1.0, 1.6) * size, col);
    for (const t of tips) if (rng.chance(0.3)) vb.box(0.16, 0.08, 0.16, SNOW_HEX, t.x, t.y - 0.05, t.z);
    vb.blob(0.35 * size, SNOW_HEX, rng, 0, 0, 0, 1.6, 0.35, 1.6, -2); // drift at the foot
    radius = 0.7 * size;
  } else if (kind === 'berry') {
    // Winterberry: grey stems loaded with red berries and a little snow.
    const tips = stems(vb, rng, rng.int(5, 7), rng.range(0.9, 1.3) * size, rng.pick([0x5a4a4a, 0x4a3e40, 0x6a5650]));
    const red = rng.pick([0xd0322a, 0xe0402e, 0xc02838]);
    for (const t of tips) {
      vb.box(0.14, 0.14, 0.14, red, t.x, t.y - 0.08, t.z);
      if (rng.chance(0.6)) vb.box(0.12, 0.12, 0.12, red, t.x + rng.range(-0.15, 0.15), t.y - rng.range(0.15, 0.35), t.z + rng.range(-0.15, 0.15));
      if (rng.chance(0.25)) vb.box(0.2, 0.08, 0.2, SNOW_HEX, t.x, t.y + 0.04, t.z);
    }
    vb.blob(0.3 * size, SNOW_HEX, rng, 0, 0, 0, 1.6, 0.35, 1.6, -2);
    radius = 0.7 * size;
  } else {
    // Juniper mat: low, wide and blue-green, snow lying in patches on top.
    const col = new THREE.Color().setHSL(rng.range(0.42, 0.5), rng.range(0.18, 0.3), rng.range(0.2, 0.26)).getHex();
    const n = rng.int(2, 4);
    for (let i = 0; i < n; i++) {
      const a = rng.range(0, 6.28);
      const d = i === 0 ? 0 : rng.range(0.4, 0.8) * size;
      const r = rng.range(0.6, 0.9) * size;
      vb.blob(r, col, rng, Math.cos(a) * d, 0.08, Math.sin(a) * d, rng.range(1.1, 1.5), 0.35, rng.range(0.9, 1.2), 0.55);
    }
    radius = 1.2 * size;
  }
  return { geometry: vb.geo(), radius };
}

/** A clump of reeds and bulrushes poking out of the snow at a shallow edge. */
export function reedGeometry(rng: RNG): THREE.BufferGeometry {
  const vb = new VB();
  const n = rng.int(3, 7);
  for (let i = 0; i < n; i++) {
    const h = rng.range(0.6, 1.4);
    const x = rng.range(-0.4, 0.4);
    const z = rng.range(-0.4, 0.4);
    const rx = rng.range(-0.2, 0.2);
    const rz = rng.range(-0.25, 0.25);
    vb.box(0.07, h, 0.07, rng.pick([0xb09a6a, 0x9a845a, 0xc4b080, 0x7a6a4a]), x, 0, z, 0, rx, rz);
    if (rng.chance(0.35)) vb.box(0.13, 0.3, 0.13, 0x5a3a2a, x - Math.sin(rz) * h * 0.85, h * 0.8, z + Math.sin(rx) * h * 0.85);
  }
  return vb.geo();
}

/** A little songbird (chickadee, robin, bullfinch), facing +z, feet at y=0. */
export function birdGeometry(rng: RNG): THREE.BufferGeometry {
  const vb = new VB();
  const [body, breast, cap] = rng.pick([
    [0x8a8a90, 0xe8e4d8, 0x1a1a22], // chickadee
    [0x6a5a50, 0xd8643a, 0x4a3a34], // robin
    [0x5a5a6a, 0xd8404a, 0x14141a], // bullfinch
    [0x8a7050, 0xd8c8a8, 0x6a5038], // sparrow
  ]);
  vb.box(0.3, 0.24, 0.4, body, 0, 0.08, 0);
  vb.box(0.26, 0.16, 0.2, breast, 0, 0.08, 0.12);
  vb.box(0.22, 0.2, 0.2, cap, 0, 0.28, 0.16);
  vb.box(0.06, 0.05, 0.1, 0xd0a040, 0, 0.32, 0.3);
  vb.box(0.16, 0.06, 0.22, body, 0, 0.2, -0.26);
  return vb.geo();
}

// ---- Trees: several distinct species so woods don't repeat two shapes ----------------

const greenOf = (rng: RNG, h0: number, h1: number, l0: number, l1: number) =>
  new THREE.Color().setHSL(rng.range(h0, h1), rng.range(0.25, 0.42), rng.range(l0, l1)).getHex();

/** Tall narrow spruce: many short tiers, a thin spire, snow on each shelf. */
export function spruceGeometry(rng: RNG, h: number): { geometry: THREE.BufferGeometry; radius: number } {
  const vb = new VB();
  const green = greenOf(rng, 0.42, 0.5, 0.12, 0.17);
  const base = h * rng.range(0.15, 0.19);
  vb.cyl(0.14, 0.2, 1.0, 5, 0x3a2a2c, 0, 0, 0);
  const tiers = rng.int(6, 8);
  for (let i = 0; i < tiers; i++) {
    const f = i / tiers;
    const r = base * (1 - f * 0.85);
    const th = (h - 0.8) / tiers * 1.6;
    const line = rng.range(0.4, 0.6);
    vb.add(new THREE.ConeGeometry(r, th, 6, 1), (_x, y, _z, ny) => (ny > 0 && y > th * (line - 0.5) ? SNOW_HEX : green), 0, 0.7 + f * (h - 0.8) * 0.94 + th / 2, 0, rng.range(0, 3));
  }
  return { geometry: vb.geo(), radius: base };
}

/** Broad old pine: a long bare trunk and flat, uneven clumps of needles up top. */
export function pineGeometry(rng: RNG, h: number): { geometry: THREE.BufferGeometry; radius: number } {
  const vb = new VB();
  const bark = rng.pick([0x6a4034, 0x5a3a30, 0x74483a]);
  const lean = rng.range(-0.08, 0.08);
  vb.cyl(0.22, 0.34, h * 0.75, 6, bark, 0, 0, 0, 0, 0, lean);
  const green = greenOf(rng, 0.3, 0.4, 0.16, 0.22);
  const top = h * 0.62;
  const n = rng.int(3, 5);
  let radius = 1;
  for (let i = 0; i < n; i++) {
    const a = rng.range(0, 6.28);
    const d = i === 0 ? 0 : rng.range(0.8, 1.8);
    const y = top + rng.range(-0.6, 1.2) + (i === 0 ? 0.8 : 0);
    const x = Math.cos(a) * d - Math.sin(lean) * y;
    const z = Math.sin(a) * d;
    if (i) vb.cyl(0.08, 0.12, d + 0.3, 4, bark, -Math.sin(lean) * (y - 0.5), y - 0.6, 0, -a, 0, 1.2);
    vb.blob(rng.range(0.9, 1.4), green, rng, x, y, z, 1.4, 0.45, 1.3, 0.55, 0.1);
    radius = Math.max(radius, d + 1.2);
  }
  return { geometry: vb.geo(), radius: Math.min(radius, 2.4) };
}

/** Snow-laden fir: drooping tiers almost buried in snow, the whole tree bent a little. */
export function firGeometry(rng: RNG, h: number): { geometry: THREE.BufferGeometry; radius: number } {
  const vb = new VB();
  const green = greenOf(rng, 0.38, 0.46, 0.14, 0.2);
  const base = h * rng.range(0.26, 0.32);
  const bend = rng.range(0.04, 0.12) * (rng.chance(0.5) ? 1 : -1);
  vb.cyl(0.16, 0.22, 0.9, 5, 0x3a2c2c, 0, 0, 0);
  const tiers = rng.int(3, 4);
  for (let i = 0; i < tiers; i++) {
    const f = i / tiers;
    const r = base * (1 - f * 0.7);
    const th = ((h - 0.7) / tiers) * 1.5;
    const y = 0.6 + f * (h - 0.7) * 0.9;
    // Heavy snow: most of each tier is white, a dark fringe below.
    vb.add(new THREE.ConeGeometry(r, th, 8, 2), (_x, yy, _z) => (yy > -th * 0.08 + rng.range(-0.1, 0.1) ? SNOW_HEX : green), Math.sin(bend) * y, y + th / 2, 0, rng.range(0, 3), 0, -bend * (1 + f));
    vb.blob(r * 0.35, SNOW_HEX, rng, Math.sin(bend) * (y + th * 0.6), y + th * 0.55, 0, 1.6, 0.6, 1.6, -2);
  }
  return { geometry: vb.geo(), radius: base };
}

/** A dead snag: a grey broken trunk with a few stubs. */
export function snagGeometry(rng: RNG, h: number): THREE.BufferGeometry {
  const vb = new VB();
  const grey = rng.pick([0x8a8078, 0x7a706a, 0x6a625e]);
  const lean = rng.range(-0.12, 0.12);
  vb.cyl(0.16, 0.3, h, 5, grey, 0, 0, 0, 0, lean, 0);
  vb.box(0.34, 0.12, 0.34, SNOW_HEX, -0, h - 0.05, Math.sin(lean) * h);
  for (let i = rng.int(2, 4); i > 0; i--) {
    const y = rng.range(h * 0.35, h * 0.85);
    vb.cyl(0.07, 0.1, rng.range(0.5, 1.3), 4, grey, 0, y, Math.sin(lean) * y, rng.range(0, 6.28), 0, rng.range(0.8, 1.3));
  }
  return vb.geo();
}

/** A young sapling: a tiny fir or a few bare whips. */
export function saplingGeometry(rng: RNG): THREE.BufferGeometry {
  const vb = new VB();
  if (rng.chance(0.6)) {
    const g = greenOf(rng, 0.36, 0.46, 0.16, 0.22);
    const h = rng.range(0.9, 1.7);
    vb.cyl(0.06, 0.08, 0.3, 4, 0x3a2c2c, 0, 0, 0);
    vb.add(new THREE.ConeGeometry(h * 0.32, h, 6, 1), (_x, y, _z, ny) => (ny > 0 && y > 0 ? SNOW_HEX : g), 0, 0.2 + h / 2, 0);
  } else stems(vb, rng, rng.int(2, 4), rng.range(1.2, 1.9), rng.pick([0x5a4a48, 0x6a5040, 0xc8c0b8]));
  return vb.geo();
}
