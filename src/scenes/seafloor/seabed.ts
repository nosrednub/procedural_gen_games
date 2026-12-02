// The seabed, built one square region at a time. `buildRegion` fills a region
// from its own seeded RNG: paints its sand, rolls dice for a reef, a kelp
// forest, seagrass meadows, rock formations and (rarely) a wreck, and builds
// them as a few merged meshes. Everything is a function of world x, z, so
// neighbouring regions meet without seams. This is the unit an endless,
// chunk-streamed world calls per chunk.
import * as THREE from 'three';
import { RNG, Noise2D, fbm, smoothstep } from '../../engine/rng';
import { rockGeometry } from '../../engine/flora';
import type { Place } from '../../engine/world';
import type { Chunk } from '../../engine/chunks';
import { Parts, UNIT_BOX } from './fx';
import { wetVcol, swayDepth, makeWet } from './water';

const UP = new THREE.Vector3(0, 1, 0);
const UNIT_CYL = new THREE.CylinderGeometry(0.72, 1, 1, 5, 1).translate(0, 0.5, 0);
const DISC = new THREE.CylinderGeometry(1, 0.92, 1, 9, 1).translate(0, 0.5, 0);
const BLADE = new THREE.BoxGeometry(1, 1, 1, 1, 3, 1).translate(0, 0.5, 0);
const STIPE = new THREE.BoxGeometry(1, 1, 1, 1, 8, 1).translate(0, 0.5, 0);
const BLOB = new THREE.IcosahedronGeometry(1, 0);
const SHELL = new THREE.ConeGeometry(1, 1, 6);

// Coral colours come in moods; each reef picks one so reefs differ.
const PALETTES = [
  [0xff4a7a, 0xff8a3a, 0xb43ad8, 0xffd040, 0xff6ab0], // candy
  [0xff7a2a, 0xffc030, 0xe83a3a, 0x8a4ae8, 0x3ad0b0], // sunset
  [0x9a3ae8, 0xe050d0, 0x3a7aff, 0xff80c0, 0x40e0c0], // twilight
  [0xf0d890, 0xe89a40, 0xd8503a, 0xffe0c0, 0x90d040], // gold
];

/** How shallow the water is here, 0..1 (lighter sand, brighter caustics). */
const shallow = (noise: Noise2D, x: number, z: number) => smoothstep(0.3, 0.7, fbm(noise, x * 0.012 + 40, z * 0.012 + 40, 3));

// ---- Recolouring rocks: rockGeometry paints snow on top; we repaint every face ------

function repaint(g: THREE.BufferGeometry, pick: (cy: number, ny: number, i: number) => THREE.Color): THREE.BufferGeometry {
  const pos = g.getAttribute('position');
  const nor = g.getAttribute('normal');
  const col = g.getAttribute('color') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i += 3) {
    const cy = (pos.getY(i) + pos.getY(i + 1) + pos.getY(i + 2)) / 3;
    const ny = (nor.getY(i) + nor.getY(i + 1) + nor.getY(i + 2)) / 3;
    const c = pick(cy, ny, i);
    for (let k = 0; k < 3; k++) col.setXYZ(i + k, c.r, c.g, c.b);
  }
  return g;
}

/** A reef boulder: grey-brown stone, tops furred with algae or pink coralline crust. */
export function reefRock(rng: RNG, noise: Noise2D, r: number): THREE.BufferGeometry {
  const stone = new THREE.Color().setHSL(rng.range(0.06, 0.12), rng.range(0.1, 0.22), rng.range(0.3, 0.4));
  const crust = new THREE.Color(rng.pick([0x6a8a4a, 0x8a9a5a, 0xc07a8a, 0x9a6a9a, 0x5a7a5a]));
  const tmp = new THREE.Color();
  return repaint(rockGeometry(rng, noise, r), (_cy, ny) =>
    tmp.copy(ny > 0.45 && rng.chance(0.8) ? crust : stone).multiplyScalar(rng.range(0.82, 1.12)),
  );
}

// ---- Coral species ---------------------------------------------------------------------
// Each adds pieces to a Parts at (x, y, z). Variety comes from a few seeded knobs.

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();

/** Staghorn: grown by recursion like a tree, but stubby and reaching up. */
function branching(p: Parts, rng: RNG, x: number, y: number, z: number, color: number, size: number): void {
  const tip = new THREE.Color(color).lerp(new THREE.Color(0xffffff), 0.25);
  const grow = (start: THREE.Vector3, dir: THREE.Vector3, len: number, rad: number, depth: number) => {
    _q.setFromUnitVectors(UP, dir);
    p.addM(UNIT_CYL, depth ? color : tip, _m.compose(start, _q, _s.set(rad, len, rad)));
    if (!depth) return;
    const end = start.clone().addScaledVector(dir, len);
    const n = rng.chance(0.6) ? 2 : 3;
    for (let i = 0; i < n; i++) {
      const nd = dir.clone();
      nd.x += rng.range(-0.8, 0.8);
      nd.z += rng.range(-0.8, 0.8);
      nd.y += 0.35; // corals reach for the light
      nd.normalize();
      grow(end, nd, len * rng.range(0.7, 0.9), Math.max(0.09, rad * 0.78), depth - 1);
    }
  };
  for (let i = rng.int(1, 3); i > 0; i--) {
    const d = new THREE.Vector3(rng.range(-0.5, 0.5), 1, rng.range(-0.5, 0.5)).normalize();
    grow(new THREE.Vector3(x + rng.range(-0.3, 0.3), y, z + rng.range(-0.3, 0.3)), d, 0.55 * size, 0.16 * size, rng.int(2, 3));
  }
}

/** Pillar / finger coral: a clump of upright stubby columns. */
function pillars(p: Parts, rng: RNG, x: number, y: number, z: number, color: number, size: number): void {
  const c = new THREE.Color();
  for (let i = rng.int(3, 7); i > 0; i--) {
    const r = rng.range(0.14, 0.26) * size;
    c.set(color).multiplyScalar(rng.range(0.85, 1.1));
    p.add(UNIT_CYL, c, x + rng.range(-0.6, 0.6) * size, y - 0.1, z + rng.range(-0.6, 0.6) * size, rng.range(-0.15, 0.15), 0, rng.range(-0.15, 0.15), r, rng.range(0.6, 1.8) * size, r);
  }
}

/** Brain coral: a lumpy dome painted with meandering grooves. */
function brain(p: Parts, rng: RNG, noise: Noise2D, x: number, y: number, z: number, color: number, size: number): void {
  const g = new THREE.IcosahedronGeometry(0.8 * size, 2);
  const pos = g.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const k = 1 + (noise(pos.getX(i) * 2 + x, pos.getZ(i) * 2 + z) - 0.5) * 0.25;
    pos.setXYZ(i, pos.getX(i) * k, Math.max(-0.1, pos.getY(i)) * k * 0.7, pos.getZ(i) * k);
  }
  g.computeVertexNormals();
  g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(pos.count * 3), 3));
  const a = new THREE.Color(color);
  const b = a.clone().multiplyScalar(0.62);
  const ph = rng.range(0, 6);
  // Grooves: stripes of a sine whose phase is bent by noise, so they meander.
  repaint(g, (cy, _ny, i) => {
    const px = pos.getX(i) + pos.getX(i + 1) + pos.getX(i + 2);
    const pz = pos.getZ(i) + pos.getZ(i + 1) + pos.getZ(i + 2);
    return Math.sin(px * 2.2 + noise(pz + ph, cy * 3) * 7) > 0.1 ? a : b;
  });
  p.addM(g, null, _m.makeTranslation(x, y, z));
  g.dispose();
}

/** Sea fan: a flat lattice of thin branches in one vertical plane. */
function fan(p: Parts, rng: RNG, x: number, y: number, z: number, color: number, size: number): void {
  const ry = rng.range(0, Math.PI);
  const cs = Math.cos(ry);
  const sn = Math.sin(ry);
  const put = (u0: number, v0: number, u1: number, v1: number, t: number) => {
    const len = Math.hypot(u1 - u0, v1 - v0);
    const ang = Math.atan2(u1 - u0, v1 - v0);
    const mu = (u0 + u1) / 2;
    const mv = (v0 + v1) / 2;
    p.add(UNIT_BOX, color, x + mu * cs, y + mv, z - mu * sn, 0, ry, -ang, t, len, 0.08);
  };
  const grow = (u: number, v: number, a: number, len: number, depth: number) => {
    const u1 = u + Math.sin(a) * len;
    const v1 = v + Math.cos(a) * len;
    put(u, v, u1, v1, 0.12 + depth * 0.03);
    if (depth) for (const s of [-1, 1]) grow(u1, v1, a + s * rng.range(0.25, 0.6), len * rng.range(0.7, 0.85), depth - 1);
  };
  grow(0, 0, rng.range(-0.15, 0.15), 0.55 * size, 4);
  // Cross-links make it a lattice rather than a tree.
  for (let i = 0; i < 6; i++) {
    const v = rng.range(0.6, 1.6) * size;
    const w = v * 0.55;
    put(-w, v, w, v + rng.range(-0.2, 0.2), 0.07);
  }
}

/** Table coral: a flat plate (sometimes two) on a short stalk. */
function table(p: Parts, rng: RNG, x: number, y: number, z: number, color: number, size: number): void {
  p.add(UNIT_CYL, color, x, y, z, 0, 0, 0, 0.2 * size, 0.6 * size, 0.2 * size);
  const tiers = rng.chance(0.4) ? 2 : 1;
  for (let i = 0; i < tiers; i++) {
    const r = (1.1 - i * 0.4) * size;
    p.add(DISC, color, x + rng.range(-0.2, 0.2), y + (0.55 + i * 0.35) * size, z + rng.range(-0.2, 0.2), rng.range(-0.1, 0.1), rng.range(0, 3), rng.range(-0.1, 0.1), r, 0.14, r * rng.range(0.75, 1));
  }
}

/** Tube sponges: open-topped columns, dark inside. */
function tubes(p: Parts, rng: RNG, x: number, y: number, z: number, color: number, size: number): void {
  const dark = new THREE.Color(color).multiplyScalar(0.3);
  for (let i = rng.int(2, 5); i > 0; i--) {
    const r = rng.range(0.18, 0.28) * size;
    const h = rng.range(0.6, 1.6) * size;
    const tx = x + rng.range(-0.45, 0.45) * size;
    const tz = z + rng.range(-0.45, 0.45) * size;
    p.add(UNIT_CYL, color, tx, y - 0.05, tz, 0, 0, 0, r, h, r);
    p.add(DISC, dark, tx, y + h - 0.04, tz, 0, 0, 0, r * 0.6, 0.06, r * 0.6);
  }
}

/** Soft coral: knobbly puffs on a stalk. Goes in the swaying mesh. */
function soft(p: Parts, rng: RNG, x: number, y: number, z: number, color: number, size: number): void {
  const c = new THREE.Color();
  p.add(UNIT_CYL, color, x, y, z, 0, 0, 0, 0.12 * size, 0.6 * size, 0.12 * size);
  for (let i = rng.int(5, 9); i > 0; i--) {
    c.set(color).multiplyScalar(rng.range(0.85, 1.2));
    p.add(BLOB, c, x + rng.range(-0.4, 0.4) * size, y + rng.range(0.5, 1.1) * size, z + rng.range(-0.4, 0.4) * size, rng.range(0, 3), rng.range(0, 3), 0, rng.range(0.15, 0.28) * size);
  }
}

/** A sea urchin: a dark ball bristling with spines. */
export function urchin(p: Parts, rng: RNG, x: number, y: number, z: number, color = 0x2a1a3a): void {
  p.add(BLOB, color, x, y + 0.2, z, 0, rng.range(0, 3), 0, 0.26, 0.2, 0.26);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const tilt = i % 2 ? 0.7 : 1.2;
    p.add(UNIT_BOX, color, x + Math.cos(a) * 0.2, y + 0.25, z + Math.sin(a) * 0.2, Math.sin(a) * tilt, 0, -Math.cos(a) * tilt, 0.05, 0.6, 0.05);
  }
}

/** A decorative anemone: a ring of tentacles (sway mesh) around a column. */
export function anemone(p: Parts, rng: RNG, x: number, y: number, z: number, color: number, size = 1): void {
  const tip = new THREE.Color(color).lerp(new THREE.Color(0xffffff), 0.4);
  p.add(UNIT_CYL, new THREE.Color(color).multiplyScalar(0.6), x, y, z, 0, 0, 0, 0.35 * size, 0.3, 0.35 * size);
  const n = Math.round(14 * size);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + rng.range(-0.2, 0.2);
    const r = rng.range(0.15, 0.35) * size;
    const tilt = rng.range(0.4, 0.9);
    p.add(BLADE, i % 3 ? color : tip, x + Math.cos(a) * r, y + 0.25, z + Math.sin(a) * r, Math.sin(a) * tilt, 0, -Math.cos(a) * tilt, 0.09, rng.range(0.4, 0.75) * size, 0.09);
  }
}

// ---- The chunk ----------------------------------------------------------------------------

/**
 * Fill one chunk of seabed from its own seeded RNG. Registers what it made in
 * the chunk world's places (reef, kelp, meadow, rocks, wreck) for activities.
 */
export function buildSeabed(c: Chunk, noise: Noise2D, height: (x: number, z: number) => number, dune: (x: number, z: number) => number, flora = 0.5): void {
  // The trees slider (0 bare sand .. 1 lush) scales counts and odds; x1 at 0.5, with no extra draws.
  const lush = 0.2 + 1.6 * flora;
  const { rng, world, ground, group, x0, z0, size } = c;
  const solid = new Parts(); // rigid: rocks, corals, wreck
  const grass = new Parts(); // short swaying things
  const kelpP = new Parts(); // tall swaying kelp (casts swaying shadows)
  const taken: { x: number; z: number; r: number }[] = [];
  /** A spot for a feature of radius r inside the chunk, clear of the others. */
  const site = (r: number): { x: number; z: number } | null => {
    for (let i = 0; i < 30; i++) {
      const x = x0 + rng.range(r + 1, size - r - 1);
      const z = z0 + rng.range(r + 1, size - r - 1);
      if (taken.every((t) => Math.hypot(t.x - x, t.z - z) > t.r + r)) {
        taken.push({ x, z, r });
        return { x, z };
      }
    }
    return null;
  };

  // The ground wears the water material, with sand ripples that drift (water.ts).
  // `dune` is the engine's terrain height: we only use it to shade the paint
  // (sunny slopes a touch lighter). `height` is the base y for placing things,
  // 0 here because the terrain shader lifts everything onto the dunes.
  makeWet(ground.mesh.material as THREE.MeshLambertMaterial, { ripple: true });
  // Tracks in sand: a soft darkening that the current smooths away.
  ground.styles[0] = { mul: [0.6, 0.62, 0.6], decay: 0.012 };

  // ---- Decide the features first (painting needs to know where they are) ----
  const reefs: (Place & { pal: number[] })[] = [];
  for (let i = rng.chance(Math.min(0.99, 0.92 * lush)) ? Math.max(1, Math.round(rng.int(1, 3) * lush)) : 0; i > 0; i--) {
    const r = rng.range(6, 11);
    const s = site(r + 2);
    if (s) reefs.push({ ...s, rx: r, rz: r * rng.range(0.6, 0.9), pal: rng.pick(PALETTES) });
  }
  const kelps: Place[] = [];
  if (rng.chance(Math.min(0.9, 0.35 * lush))) {
    const r = rng.range(5, 9);
    const s = site(r);
    if (s) kelps.push({ ...s, rx: r, rz: r * 0.7 });
  }
  const meadows: (Place & { kinds: string[] })[] = [];
  for (let i = Math.round(rng.int(1, 3) * lush); i > 0; i--) {
    const r = rng.range(4, 8);
    const s = site(r);
    const kinds = ['eelgrass', 'turtle', 'red', 'caulerpa'];
    if (s) meadows.push({ ...s, rx: r, rz: r * rng.range(0.5, 0.8), kinds: [rng.pick(kinds), rng.pick(kinds)] });
  }

  // ---- Paint the sand: depth tint, dune shading, grain ----
  const tpu = ground.tpu;
  {
    const cx = ground.ctx;
    const img = cx.createImageData(ground.tw, ground.th);
    const d = img.data;
    for (let py = 0, j = 0; py < ground.th; py++) {
      for (let px = 0; px < ground.tw; px++, j += 4) {
        const x = ground.wx(px);
        const z = ground.wz(py);
        const sh = shallow(noise, x, z);
        // Slope facing the light (from up-left) is brighter: dunes read as shapes.
        const slope = (dune(x - 0.4, z - 0.4) - dune(x + 0.4, z + 0.4)) * 0.5;
        const mottle = (noise(x * 0.7, z * 0.7) - 0.5) * 0.08;
        const k = 0.84 + sh * 0.2 + slope + mottle + (rng.next() - 0.5) * 0.035;
        const speck = rng.next();
        if (speck < 0.004) d.set([96, 88, 80], j);
        else if (speck < 0.007) d.set([245, 238, 220], j);
        else {
          d[j] = (236 + sh * 18) * k;
          d[j + 1] = (212 + sh * 18) * k;
          d[j + 2] = (160 + sh * 18) * k;
        }
        d[j + 3] = 255;
      }
    }
    cx.putImageData(img, 0, 0);
    const c = cx;
    c.save();
    const blob = (x: number, z: number, rx: number, rz: number, fill: string) => {
      c.fillStyle = fill;
      c.beginPath();
      c.ellipse(ground.tx(x), ground.ty(z), rx * tpu, rz * tpu, rng.range(0, 3), 0, Math.PI * 2);
      c.fill();
    };
    // Meadows darken the sand beneath them; reefs sit on coral rubble.
    for (const m of meadows) for (let i = 0; i < 14; i++) blob(m.x + rng.range(-1, 1) * m.rx * 0.7, m.z + rng.range(-1, 1) * m.rz * 0.7, rng.range(1, 2.5), rng.range(0.8, 2), 'rgba(90,110,60,0.1)');
    for (const k of kelps) for (let i = 0; i < 10; i++) blob(k.x + rng.range(-1, 1) * k.rx, k.z + rng.range(-1, 1) * k.rz, rng.range(1, 3), rng.range(1, 2), 'rgba(60,70,40,0.1)');
    for (const r of reefs) {
      for (let i = 0; i < 8; i++) blob(r.x + rng.range(-1, 1) * r.rx, r.z + rng.range(-1, 1) * r.rz, rng.range(1.5, 3), rng.range(1, 2.5), 'rgba(235,225,205,0.18)');
      for (let i = 0; i < 260; i++) {
        const a = rng.range(0, 6.28);
        const rr = rng.range(0.6, 1.5);
        c.fillStyle = rng.pick(['#efe4d0', '#d8b8b0', '#c8c0b0', '#e8c8c8', '#8a8070']);
        c.fillRect(Math.round(ground.tx(r.x + Math.cos(a) * r.rx * rr)), Math.round(ground.ty(r.z + Math.sin(a) * r.rz * rr)), rng.int(1, 2), 1);
      }
    }
    // Shells and pebbles anywhere.
    for (let i = rng.int(70, 130); i > 0; i--) {
      const x = ground.tx(x0 + rng.range(0, size));
      const y = ground.ty(z0 + rng.range(0, size));
      const kind = rng.next();
      if (kind < 0.5) {
        c.fillStyle = rng.pick(['#7a7470', '#5a5a5e', '#9a8a7a']);
        c.fillRect(Math.round(x), Math.round(y), rng.int(2, 3), 2);
      } else {
        c.fillStyle = rng.pick(['#f4ead8', '#f0c8b8', '#e8d0a0', '#d8a8c0']);
        c.fillRect(Math.round(x), Math.round(y), 3, 2);
        c.fillStyle = 'rgba(120,90,70,0.6)';
        c.fillRect(Math.round(x) + 1, Math.round(y) + 1, 1, 1);
      }
    }
    c.restore();
  }

  // ---- Reefs: rocks first, then corals on and around them ----
  for (const r of reefs) {
    const pick = () => rng.pick(r.pal);
    for (let i = rng.int(3, 7); i > 0; i--) {
      const a = rng.range(0, 6.28);
      const d = rng.range(0, 0.6);
      const rad = rng.range(1, 2.2);
      const x = r.x + Math.cos(a) * r.rx * d;
      const z = r.z + Math.sin(a) * r.rz * d;
      solid.add(reefRock(rng.fork(), noise, rad), null, x, height(x, z) - 0.2, z, 0, rng.range(0, 6), 0);
      world.block(x, z, rad * 1.1);
    }
    // Species weights differ per reef: some are staghorn thickets, some all brain and table.
    const w = [rng.range(0, 3), rng.range(0, 2), rng.range(0, 2), rng.range(0, 1.5), rng.range(0, 1.5), rng.range(0, 1.5), rng.range(0, 1.5)];
    const total = w.reduce((s, v) => s + v, 0);
    const n = Math.round(r.rx * r.rz * rng.range(0.9, 1.4) * lush);
    for (let i = 0; i < n; i++) {
      const a = rng.range(0, 6.28);
      const d = Math.sqrt(rng.next());
      const x = r.x + Math.cos(a) * r.rx * d;
      const z = r.z + Math.sin(a) * r.rz * d;
      const y = height(x, z);
      const size = rng.range(0.9, 1.7) * (1.2 - d * 0.45);
      let k = rng.next() * total;
      const sp = w.findIndex((v) => (k -= v) < 0);
      const col = pick();
      if (sp === 0) branching(solid, rng, x, y, z, col, size);
      else if (sp === 1) brain(solid, rng, noise, x, y, z, col, size);
      else if (sp === 2) pillars(solid, rng, x, y, z, col, size);
      else if (sp === 3) fan(solid, rng, x, y, z, col, size * 1.3);
      else if (sp === 4) table(solid, rng, x, y, z, col, size);
      else if (sp === 5) tubes(solid, rng, x, y, z, col, size);
      else soft(grass, rng, x, y, z, col, size);
    }
    for (let i = rng.int(1, 4); i > 0; i--) {
      const x = r.x + rng.range(-1, 1) * r.rx;
      const z = r.z + rng.range(-1, 1) * r.rz;
      urchin(solid, rng, x, height(x, z), z, rng.pick([0x2a1a3a, 0x3a1a1a, 0x1a1a2a]));
    }
    for (let i = rng.int(0, 3); i > 0; i--) {
      const x = r.x + rng.range(-1.1, 1.1) * r.rx;
      const z = r.z + rng.range(-1.1, 1.1) * r.rz;
      anemone(grass, rng, x, height(x, z), z, rng.pick([0xc070d0, 0x70d0a0, 0xf0a060, 0xe0e070]));
    }
    world.block(r.x, r.z, r.rx * 0.8, r.rz * 0.8);
    world.places.reef ??= { x: r.x, z: r.z, rx: r.rx, rz: r.rz };
  }

  // ---- Kelp: tall bending strands with blades, holdfast at the base ----
  for (const k of kelps) {
    const hue = rng.pick([0x8a7a2a, 0x6a6a24, 0x9a6a2a, 0x5a7a34]);
    const c = new THREE.Color();
    for (let i = Math.round(rng.int(8, 16) * lush); i > 0; i--) {
      const x = k.x + rng.range(-1, 1) * k.rx;
      const z = k.z + rng.range(-1, 1) * k.rz;
      if (((x - k.x) / k.rx) ** 2 + ((z - k.z) / k.rz) ** 2 > 1) continue;
      const h = rng.range(4, 8);
      const y = height(x, z);
      kelpP.add(BLOB, 0x4a3a24, x, y + 0.1, z, 0, 0, 0, 0.35, 0.2, 0.35);
      kelpP.add(STIPE, hue, x, y, z, 0, 0, 0, 0.14, h, 0.14);
      for (let b = 0.8; b < h; b += rng.range(0.45, 0.8)) {
        c.set(hue).multiplyScalar(rng.range(0.9, 1.35));
        const a = rng.range(0, 6.28);
        kelpP.add(BLADE, c, x + Math.cos(a) * 0.3, y + b, z + Math.sin(a) * 0.3, Math.sin(a) * 1.1, 0, -Math.cos(a) * 1.1, 0.28, rng.range(0.7, 1.2), 0.05);
      }
      kelpP.add(BLOB, 0xb0a040, x, y + h, z, 0, 0, 0, 0.14); // gas bladder at the top
      world.block(x, z, 0.3);
    }
    world.places.kelp ??= k;
  }

  // ---- Seagrass meadows: several kinds of blade ----
  for (const m of meadows) {
    const c = new THREE.Color();
    const n = Math.round(m.rx * m.rz * 8 * lush);
    for (let i = 0; i < n; i++) {
      const a = rng.range(0, 6.28);
      const d = Math.sqrt(rng.next());
      const x = m.x + Math.cos(a) * m.rx * d;
      const z = m.z + Math.sin(a) * m.rz * d;
      const y = height(x, z) - 0.05;
      const kind = m.kinds[i % 2];
      const edge = 1.1 - d * 0.6; // shorter towards the meadow's edge
      if (kind === 'eelgrass') {
        c.setHSL(rng.range(0.2, 0.3), 0.6, rng.range(0.34, 0.48));
        for (let b = 0; b < 3; b++) grass.add(BLADE, c, x + b * 0.12, y, z, rng.range(-0.3, 0.3), rng.range(0, 3), rng.range(-0.3, 0.3), 0.2, rng.range(1, 1.9) * edge, 0.05);
      } else if (kind === 'turtle') {
        c.setHSL(rng.range(0.25, 0.33), 0.5, rng.range(0.28, 0.38));
        grass.add(BLADE, c, x, y, z, rng.range(-0.2, 0.2), rng.range(0, 3), rng.range(-0.2, 0.2), 0.3, rng.range(0.5, 0.9) * edge, 0.06);
      } else if (kind === 'red') {
        c.setHSL(rng.range(0.94, 1.0), 0.6, rng.range(0.38, 0.5));
        for (let b = 0; b < 4; b++) grass.add(BLADE, c, x, y, z, rng.range(-0.7, 0.7), 0, rng.range(-0.7, 0.7), 0.12, rng.range(0.3, 0.6) * edge, 0.12);
      } else {
        // Caulerpa, "sea grapes": little upright stalks studded with beads.
        c.setHSL(rng.range(0.28, 0.36), 0.55, rng.range(0.36, 0.46));
        const h = rng.range(0.4, 0.8) * edge;
        grass.add(BLADE, c, x, y, z, 0, 0, 0, 0.08, h, 0.08);
        grass.add(BLOB, c, x, y + h, z, 0, 0, 0, 0.12);
        grass.add(BLOB, c, x, y + h * 0.6, z + 0.08, 0, 0, 0, 0.1);
      }
    }
    world.places.meadow ??= { x: m.x, z: m.z, rx: m.rx, rz: m.rz };
  }

  // ---- Rocks: loose boulders and the odd formation (stack or arch) ----
  for (let i = rng.int(3, 9); i > 0; i--) {
    const r = rng.range(0.5, 1.6);
    const s = site(r + 0.5);
    if (!s) continue;
    solid.add(reefRock(rng.fork(), noise, r), null, s.x, height(s.x, s.z) - 0.1, s.z, 0, rng.range(0, 6), 0);
    world.block(s.x, s.z, r * 1.1);
    if (r > 1.1) world.places.rock ??= { ...s, rx: r, rz: r };
  }
  if (rng.chance(0.3)) {
    const s = site(3);
    if (s) {
      const arch = rng.chance(0.5);
      const parts = arch ? [[-1.6, 0, 1.3], [1.6, 0, 1.3], [0, 1.9, 1.6]] : [[0, 0, 1.8], [0.3, 1.3, 1.3], [-0.2, 2.3, 0.9], [0.1, 3.0, 0.6]];
      const ry = rng.range(0, 3);
      for (const [u, y, r] of parts) {
        const x = s.x + u * Math.cos(ry);
        const z = s.z - u * Math.sin(ry);
        solid.add(reefRock(rng.fork(), noise, r), null, x, height(s.x, s.z) + y - 0.2, z, 0, rng.range(0, 6), 0, 1, arch && y ? 0.8 : 1, 1);
        if (!y) world.block(x, z, r);
      }
    }
  }

  // ---- Small things everywhere: lone coral heads, shells and pebbles ----
  // Sand is breathing room, not the subject: sprinkle it with little islands.
  const pal = rng.pick(PALETTES);
  for (let i = Math.round(rng.int(10, 20) * lush); i > 0; i--) {
    const s = site(1.2);
    if (!s) continue;
    const col = rng.pick(pal);
    const k = rng.next();
    if (k < 0.3) brain(solid, rng, noise, s.x, 0, s.z, col, rng.range(0.6, 1.1));
    else if (k < 0.5) pillars(solid, rng, s.x, 0, s.z, col, rng.range(0.6, 1));
    else if (k < 0.65) branching(solid, rng, s.x, 0, s.z, col, rng.range(0.7, 1.1));
    else if (k < 0.8) soft(grass, rng, s.x, 0, s.z, col, rng.range(0.7, 1.1));
    else urchin(solid, rng, s.x, 0, s.z, rng.pick([0x2a1a3a, 0x3a1a1a, 0x1a1a2a]));
    if (rng.chance(0.6)) solid.add(reefRock(rng.fork(), noise, rng.range(0.5, 0.9)), null, s.x + rng.range(-0.8, 0.8), -0.15, s.z + rng.range(-0.8, 0.8), 0, rng.range(0, 6), 0);
    world.block(s.x, s.z, 0.9);
  }
  for (let i = rng.int(25, 50); i > 0; i--) {
    const x = x0 + rng.range(1, size - 1);
    const z = z0 + rng.range(1, size - 1);
    if (rng.chance(0.5)) {
      // A shell: a little cone lying on its side, in creams and pinks.
      solid.add(SHELL, rng.pick([0xf4ead8, 0xf0c8b8, 0xe8d0a0, 0xd8a8c0, 0xc8b0a0]), x, 0.08, z, Math.PI / 2, rng.range(0, 6), 0, rng.range(0.14, 0.24), rng.range(0.3, 0.45), rng.range(0.14, 0.24));
    } else {
      solid.add(BLOB, rng.pick([0x8a8478, 0x6a6a6e, 0x9a8a7a, 0x7a7068]), x, 0.02, z, 0, rng.range(0, 6), 0, rng.range(0.12, 0.3), 0.1, rng.range(0.12, 0.25));
    }
  }

  // ---- A rare wreck piece: anchor, hull ribs or amphorae ----
  if (rng.chance(0.18)) {
    const s = site(3);
    if (s) {
      const y = height(s.x, s.z) - 0.15;
      const ry = rng.range(0, 6.28);
      const kind = rng.pick(['anchor', 'ribs', 'amphorae']);
      const at = (u: number, v: number) => ({ x: s.x + u * Math.cos(ry) + v * Math.sin(ry), z: s.z - u * Math.sin(ry) + v * Math.cos(ry) });
      if (kind === 'anchor') {
        const iron = 0x4a3a34;
        let p = at(0, 0);
        solid.add(UNIT_BOX, iron, p.x, y + 0.15, p.z, 0, ry, 0, 0.3, 0.3, 3.4);
        p = at(0, 1.6);
        solid.add(UNIT_BOX, iron, p.x, y + 0.15, p.z, 0, ry, 0, 2.6, 0.3, 0.3);
        for (const sd of [-1, 1]) {
          p = at(sd * 1.3, 1.25);
          solid.add(UNIT_BOX, iron, p.x, y + 0.2, p.z, 0, ry + sd * 0.6, 0, 0.3, 0.3, 0.9);
        }
        p = at(0, -1.6);
        solid.add(UNIT_BOX, iron, p.x, y + 0.2, p.z, 0, ry, 0, 1.6, 0.25, 0.25);
        // A chain trailing away, half sunk.
        for (let l = 0; l < 9; l++) {
          p = at(Math.sin(l * 0.7) * 0.8, -2.2 - l * 0.45);
          solid.add(UNIT_BOX, 0x5a4034, p.x, y + 0.05, p.z, 0, ry + (l % 2) * 1.57, 0, 0.18, 0.16, 0.42);
        }
      } else if (kind === 'ribs') {
        const wood = 0x5a4632;
        let p = at(0, 0);
        solid.add(UNIT_BOX, wood, p.x, y + 0.2, p.z, 0, ry, 0, 0.5, 0.4, 7);
        for (let l = -3; l <= 3; l++) {
          for (const sd of [-1, 1]) {
            const h = rng.range(1.2, 2.6) * (1 - Math.abs(l) * 0.1);
            p = at(sd * 0.9, l);
            solid.add(UNIT_BOX, wood, p.x, y + h / 2, p.z, 0, ry, sd * 0.45, 0.3, h, 0.3);
          }
        }
        for (let l = 0; l < 4; l++) {
          p = at(rng.range(-1.5, 1.5), rng.range(-3, 3));
          solid.add(UNIT_BOX, wood, p.x, y + 0.08, p.z, 0, ry + rng.range(-0.8, 0.8), 0, 0.35, 0.12, rng.range(1, 2.5));
        }
      } else {
        for (let l = rng.int(4, 8); l > 0; l--) {
          const p = at(rng.range(-1.5, 1.5), rng.range(-1.5, 1.5));
          const clay = new THREE.Color(rng.pick([0xb06a44, 0xa05a3a, 0xc08050]));
          const up = rng.chance(0.3);
          solid.add(BLOB, clay, p.x, y + 0.4, p.z, up ? 0 : 1.4, rng.range(0, 6), 0, 0.4, 0.6, 0.4);
          solid.add(UNIT_CYL, clay, p.x, y + 0.4, p.z, up ? 0 : 1.4, rng.range(0, 6), 0, 0.14, 0.8, 0.14);
        }
      }
      world.block(s.x, s.z, 2.6);
      world.places.wreck ??= { ...s, rx: 2.6, rz: 2.6 };
    }
  }

  // ---- Permanent rocks for activities: dens (octopus, lobster, moray, cleaning), a small vent rock, a flat slab ----
  // They come from their own stream seeded off the chunk's state, so nothing
  // above changes. Activities pick one (bits.ts onRock) instead of building it.
  {
    const d = new RNG((rng.state ^ 0x7f4a7c15) >>> 0);
    const spot = (r: number): { x: number; z: number } | null => {
      for (let i = 0; i < 40; i++) {
        const x = x0 + d.range(r + 1, size - r - 1);
        const z = z0 + d.range(r + 1, size - r - 1);
        if (taken.every((t) => Math.hypot(t.x - x, t.z - z) > t.r + r) && world.isFree(x, z, r * 0.5)) {
          taken.push({ x, z, r });
          return { x, z };
        }
      }
      return null;
    };
    const rock = (name: string, r: number, y: number) => {
      const s = spot(r + 1.6);
      if (!s) return;
      const ry = d.range(0, 6);
      solid.add(reefRock(d.fork(), noise, r), null, s.x, height(s.x, s.z) + y, s.z, 0, ry, 0);
      world.block(s.x, s.z, r * 1.1);
      world.places[name] = { x: s.x, z: s.z, rx: r, rz: r };
    };
    for (let i = d.chance(0.5) ? 3 : 2; i > 0; i--) rock('den' + (world.places.den0 ? (world.places.den1 ? 2 : 1) : 0), 1.9, -0.3);
    if (d.chance(0.7)) rock('vrock0', 0.9, -0.35);
    if (d.chance(0.8)) {
      const s = spot(3.4);
      if (s) {
        const ry = d.range(0, Math.PI);
        const stone = d.pick([0x6a6a62, 0x7a6a5a, 0x5a6a6a]);
        const y = height(s.x, s.z);
        solid.box(2.8, 0.45, 2.3, new THREE.Color(stone).multiplyScalar(0.8), s.x, y, s.z, ry);
        solid.box(2.2, 0.2, 1.8, stone, s.x, y + 0.45, s.z, ry);
        world.block(s.x, s.z, 1.5);
        world.places.slab0 = { x: s.x, z: s.z, rx: 1.5, rz: 1.5, ry } as Place;
      }
    }
  }

  // ---- Turn the parts into (at most) three meshes ----
  const add = (g: THREE.BufferGeometry | null, mat: THREE.Material, cast: boolean) => {
    if (!g) return null;
    const m = new THREE.Mesh(g, mat);
    m.castShadow = cast;
    m.receiveShadow = true;
    m.frustumCulled = false; // sway moves vertices outside the bounding box
    group.add(m);
    return m;
  };
  add(solid.build(), wetVcol(0), true);
  add(grass.build(), wetVcol(0.9), false);
  const kelpMesh = add(kelpP.build(), wetVcol(0.2), true);
  if (kelpMesh) {
    kelpMesh.customDepthMaterial = swayDepth(0.2);
    kelpMesh.userData.dynamic = true; // keep out of the chunk's static merge (it would lose the swaying shadow)
  }
}
