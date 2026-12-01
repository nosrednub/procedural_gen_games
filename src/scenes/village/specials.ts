// Landmark buildings that give a town its skyline: the town hall with its
// clock tower, a chapel with a steeple, a watchtower with a lantern room, a
// toy factory with a sawtooth roof, a greenhouse and a windmill. Like houses
// they go into the chunk's Builder; only the windmill's sails move.
import * as THREE from 'three';
import { RNG } from '../../engine/rng';
import type { Builder, Palette } from './props';
import { roof, pyramid, prism, windowAt, SNOW, DOORS, type House, type LampSite, type Look } from './houses';

const IRON = 0x2a2a3a;
const GOLD = 0xe0b040;

export type Special = 'townhall' | 'church' | 'tower' | 'factory' | 'greenhouse' | 'windmill';

/** Footprints, so a row can plan for them. */
export function specialSize(kind: Special): { w: number; d: number } {
  return { townhall: { w: 11, d: 6.5 }, church: { w: 6.5, d: 9 }, tower: { w: 3.4, d: 3.4 }, factory: { w: 13, d: 7 }, greenhouse: { w: 5.5, d: 3.6 }, windmill: { w: 3.4, d: 3.4 } }[kind];
}

export interface SpecialOut extends House {
  /** The windmill's sails: the caller adds them as a moving part and turns them. */
  sails?: THREE.Group;
}

const look = (rng: RNG, walls: number[], trims: number[]): Look => ({
  style: 'stone',
  wall: rng.pick(walls),
  trim: rng.pick(trims),
  roofC: 0,
  timber: 'none',
  win: { w: 0.8, h: 1.3, arch: true, shutters: 0, boxes: false },
});

export function buildSpecial(b: Builder, rng: RNG, P: Palette, kind: Special, x: number, z: number): SpecialOut {
  const { w, d } = specialSize(kind);
  const fz = d / 2;
  const chimneys: THREE.Vector3[] = [];
  let lamp: LampSite | null = null;
  let doorZ = fz + 0.1;
  let H = 3;
  let sails: THREE.Group | undefined;
  b.frame(x, z);
  if (kind === 'townhall') {
    // Two storeys of pale stone, a hipped roof, pillars and a pediment over
    // wide doors, and a clock tower rising from the middle of the front.
    const L = { ...look(rng, [0xe8e0d0, 0xd8d0c4, 0xc8a890], [0xf6f2ee, 0x6a5a50]), roofC: rng.pick([0x3e4458, 0x2e4a44, 0x7a2a2a]) };
    H = 5.2;
    b.box(w + 0.3, 0.4, d + 0.3, 0x8a8a96, 0, 0, 0).box(w, H, d, L.wall, 0, 0.05, 0);
    for (const y of [0.4, 2.6, H - 0.2]) b.box(w, 0.18, 0.08, L.trim, 0, y, fz);
    roof(b, rng, 'hip', 0, 0, w, d, H, 0.6, L.roofC, L.wall);
    b.frame(x, z);
    for (const s of [-1, 1]) for (const k of [0, 1]) for (const i of [1, 2]) windowAt(b, rng, P, L, s * (1.6 + i * 1.3), 0.9 + k * 2.3, fz, 0.7, 1.1);
    // Portico: four white pillars, a triangular pediment, steps.
    for (const px of [-1.8, -0.7, 0.7, 1.8]) b.box(0.3, 2.4, 0.3, 0xf6f2ee, px, 0.4, fz + 1.2);
    b.box(4.4, 0.25, 1.6, 0xf6f2ee, 0, 2.8, fz + 0.8).geo(prism(2.3, 0.8, 1.6).translate(0, 3.05, fz + 0.8), [0xf6f2ee, SNOW]);
    b.box(4.6, 0.2, 1.6, 0xa0a0aa, 0, 0, fz + 1.2).box(4.2, 0.2, 1.2, 0xa0a0aa, 0, 0.2, fz + 1.0);
    b.box(1.6, 2.0, 0.1, 0x6a2a2a, 0, 0.4, fz + 0.04).box(0.06, 2.0, 0.06, GOLD, 0, 0.4, fz + 0.1);
    b.glow(0.4, 0.4, 0.4, P.lantern, -1.25, 2.0, fz + 1.2).glow(0.4, 0.4, 0.4, P.lantern, 1.25, 2.0, fz + 1.2);
    // The clock tower: square shaft, clock faces, a belfry, a pointed roof and a gold finial.
    const tz = -0.6;
    const th = H + 4.2;
    b.box(2.6, th, 2.6, L.wall, 0, 0, tz).box(2.8, 0.2, 2.8, L.trim, 0, H + 0.2, tz);
    b.box(1.5, 1.5, 0.08, 0xf6f2ee, 0, H + 1.0, tz + 1.32).box(1.7, 0.1, 0.06, GOLD, 0, H + 2.5, tz + 1.34).box(1.7, 0.1, 0.06, GOLD, 0, H + 0.95, tz + 1.34);
    b.glow(1.3, 1.3, 0.04, P.win[2], 0, H + 1.1, tz + 1.37);
    b.box(0.08, 0.55, 0.06, IRON, 0, H + 1.75, tz + 1.42).box(0.45, 0.08, 0.06, IRON, 0.2, H + 1.72, tz + 1.42);
    b.box(1.6, 1.1, 0.1, 0x2a2026, 0, H + 2.8, tz + 1.3).box(0.5, 0.5, 0.2, GOLD, 0, H + 3.0, tz + 1.2); // the bell in its arch
    b.geo(pyramid(3, 3, 2.8).translate(0, th, tz), L.roofC).geo(pyramid(1.7, 1.7, 1.6).translate(0, th + 1.2, tz), SNOW);
    b.glow(0.3, 0.3, 0.3, P.gold, 0, th + 2.8, tz);
    for (let i = 0; i < 22; i++) b.glow(0.17, 0.17, 0.17, P.bulbs[(i % 5) * 3 + (i % 3)], -w / 2 + 0.3 + (i * (w - 0.6)) / 21, H - 0.25, fz + 0.55);
    chimneys.push(new THREE.Vector3(x - w / 2 + 1, H + 2.6, z - 1), new THREE.Vector3(x + w / 2 - 1, H + 2.6, z - 1));
    for (const s of [-1, 1]) b.box(0.8, 2.2, 0.8, 0x8a7a70, s * (w / 2 - 1), H, -1).box(0.9, 0.12, 0.9, SNOW, s * (w / 2 - 1), H + 2.2, -1);
    doorZ = fz + 0.1;
    lamp = { x, y: 2, z: z + fz + 2, power: 12, reach: 14 };
  } else if (kind === 'church') {
    // A chapel: a deep nave with a steep front gable, tall arched windows, and
    // a steeple at the front topped with a spire and a gold star.
    const L = { ...look(rng, [0xf2ece0, 0xe0d8cc, 0xa8a49a], [0x6a5a50, 0x3a3a4a]), roofC: rng.pick([0x3e4458, 0x7a2a2a, 0x2e4a44]) };
    H = 4.2;
    b.box(w, H, d, L.wall, 0, 0, 0);
    roof(b, rng, 'front', 0, 0, w, d, H, 1.5, L.roofC, L.wall);
    b.frame(x, z);
    for (const s of [-1, 1]) {
      b.glow(0.6, 2.0, 0.06, s > 0 ? P.win[2] : P.ember, s * 2.2, 1.2, fz + 0.03).glow(0.36, 0.25, 0.06, P.win[0], s * 2.2, 3.2, fz + 0.03);
      b.box(0.8, 0.1, 0.2, L.trim, s * 2.2, 1.1, fz + 0.1);
    }
    const th = H + 3.2;
    b.box(2.2, th, 2.2, L.wall, 0, 0, fz + 0.3).box(2.4, 0.2, 2.4, L.trim, 0, th, fz + 0.3);
    b.box(1.0, 1.2, 0.1, 0x2a2026, 0, th - 1.6, fz + 1.42).box(0.4, 0.4, 0.2, GOLD, 0, th - 1.4, fz + 1.3);
    b.geo(new THREE.CylinderGeometry(0.45, 0.45, 0.06, 10).rotateX(Math.PI / 2).translate(0, H + 0.6, fz + 1.42), L.trim);
    b.glow(0.6, 0.6, 0.04, P.ember, 0, H + 0.3, fz + 1.44);
    b.geo(pyramid(2.4, 2.4, 5).translate(0, th + 0.2, fz + 0.3), L.roofC).geo(pyramid(1.0, 1.0, 2.1).translate(0, th + 3.1, fz + 0.3), SNOW);
    b.glow(0.4, 0.4, 0.1, P.gold, 0, th + 5.3, fz + 0.3).glow(0.12, 0.7, 0.1, P.gold, 0, th + 5.15, fz + 0.3).glow(0.7, 0.12, 0.1, P.gold, 0, th + 5.45, fz + 0.3);
    b.box(1.2, 2.0, 0.1, 0x5a2a22, 0, 0, fz + 1.42).box(0.7, 0.3, 0.1, 0x5a2a22, 0, 2.0, fz + 1.42).box(1.8, 0.2, 0.8, 0xa0a0aa, 0, 0, fz + 1.8);
    b.box(0.5, 0.5, 0.1, 0x2f6a3e, 0, 1.3, fz + 1.5).box(0.2, 0.14, 0.06, 0xd8343a, 0, 1.2, fz + 1.56);
    doorZ = fz + 1.45;
    lamp = { x, y: 1.6, z: z + fz + 2.6, power: 9, reach: 10 };
  } else if (kind === 'tower') {
    // A watchtower like a little lighthouse: stone shaft, a gallery, a glowing lantern room, a red cap.
    H = rng.range(7.5, 9);
    const stone = rng.pick([0x9a9aa6, 0xb0a898, 0xf2ece0]);
    b.geo(new THREE.CylinderGeometry(1.25, 1.6, H, 8).translate(0, H / 2, 0), stone);
    for (let y = 1.5; y < H; y += 1.6) b.geo(new THREE.CylinderGeometry(1.3 + 0.0, 1.35, 0.18, 8).translate(0, y, 0), rng.pick([0xc0302e, 0xf6f2ee]));
    b.glow(0.4, 0.6, 0.06, P.win[1], 0, H * 0.5, 1.45).box(0.9, 1.6, 0.1, 0x5a3422, 0, 0, 1.56);
    b.geo(new THREE.CylinderGeometry(1.9, 1.9, 0.18, 8).translate(0, H + 0.09, 0), IRON);
    for (let i = 0; i < 12; i++) b.box(0.05, 0.5, 0.05, IRON, Math.cos((i / 12) * Math.PI * 2) * 1.8, H + 0.18, Math.sin((i / 12) * Math.PI * 2) * 1.8);
    b.glow(1.6, 1.4, 1.6, P.lantern, 0, H + 0.18, 0);
    for (const [sx, sz] of [[-0.8, 0.8], [0.8, 0.8]]) b.box(0.1, 1.4, 0.1, IRON, sx, H + 0.18, sz + 0.02);
    b.geo(new THREE.ConeGeometry(1.5, 1.6, 8).translate(0, H + 2.4, 0), 0xb8282e).geo(new THREE.ConeGeometry(0.7, 0.8, 8).translate(0, H + 2.8, 0), SNOW);
    lamp = { x, y: H + 0.9, z: z + 1.2, power: 16, reach: 22 };
    doorZ = 1.6;
  } else if (kind === 'factory') {
    // The toy factory: long brick hall, a sawtooth roof whose upright faces are
    // glazed (they glow at night), a tall round chimney, big doors and a dock.
    H = 3.6;
    const wall = rng.pick([0xa84a3a, 0x9a3e34, 0x8a5a3a]);
    b.box(w, H, d, wall, 0, 0, 0);
    for (let y = 0.6; y < H; y += 0.6) b.box(w, 0.05, 0.05, 0x7a3a30, 0, y, fz);
    const teeth = 4;
    for (let i = 0; i < teeth; i++) {
      const z0 = -d / 2 + (i * d) / teeth;
      const z1 = z0 + d / teeth;
      const g = new THREE.Shape();
      g.moveTo(z0, 0);
      g.lineTo(z1, 0);
      g.lineTo(z1, 1.3);
      g.closePath();
      // Profile drawn in (z, y), extruded along x: rotate so the shape's x becomes world z.
      const geo = new THREE.ExtrudeGeometry(g, { depth: w, bevelEnabled: false }).translate(0, 0, -w / 2).rotateY(-Math.PI / 2).translate(0, H, 0);
      b.geo(geo, [SNOW, SNOW]);
      b.glow(w - 0.2, 0.9, 0.06, P.win[1], 0, H + 0.2, z1 + 0.03);
      b.box(w, 0.12, 0.1, 0x5a5a62, 0, H + 1.2, z1 + 0.06);
    }
    b.geo(new THREE.CylinderGeometry(0.5, 0.65, H + 5, 8).translate(w / 2 - 1.4, (H + 5) / 2, -d / 2 + 1), 0x8a3a30);
    b.geo(new THREE.CylinderGeometry(0.58, 0.58, 0.3, 8).translate(w / 2 - 1.4, H + 5, -d / 2 + 1), 0x3a2a2a);
    chimneys.push(new THREE.Vector3(x + w / 2 - 1.4, H + 5.4, z - d / 2 + 1));
    for (const s of [-1, 1]) b.box(1.4, 2.4, 0.1, rng.pick(DOORS), -2 + s * 0.72, 0, fz + 0.04);
    for (let i = 0; i < 3; i++) windowAt(b, rng, P, { ...look(rng, [wall], [0xf0ece4]), win: { w: 1.2, h: 1.0, arch: false, shutters: 0, boxes: false } }, 0.8 + i * 1.8, 1.1, fz);
    b.box(4.2, 0.7, 0.1, 0x2a2a3a, 1.5, 2.6, fz + 0.06);
    for (let i = 0; i < 6; i++) b.glow(0.4, 0.34, 0.06, P.bulbs[(i % 5) * 3 + 1], -0.1 + i * 0.64, 2.75, fz + 0.12);
    b.box(3.2, 0.7, 1.4, 0x7a7a86, -2, 0, fz + 0.7);
    for (let i = 0; i < 5; i++) b.box(0.6, 0.5, 0.6, rng.chance(0.5) ? 0x8a6a40 : rng.pick([0xd8343a, 0x3a6ac8, 0xe8c040]), -3.3 + i * 0.65, 0.7, fz + 0.8, rng.range(-0.3, 0.3));
    doorZ = fz + 0.1;
  } else if (kind === 'greenhouse') {
    // Glass on a low brick base; the glass glows softly after dark (grow lamps).
    H = 2.2;
    b.box(w, 0.5, d, 0x9a4a3a, 0, 0, 0);
    b.glow(w - 0.1, H - 0.5, d - 0.1, P.glass, 0, 0.5, 0);
    for (let px = -w / 2; px <= w / 2 + 0.01; px += w / 6) b.box(0.08, H - 0.5, 0.08, 0xf6f2ee, px, 0.5, d / 2);
    b.box(w, 0.08, 0.1, 0xf6f2ee, 0, H, d / 2);
    const g = prism(d / 2, 1.2, w).rotateY(Math.PI / 2).translate(0, H, 0);
    b.geo(g.clone(), 0xf6f2ee);
    b.glow(w - 0.3, 0.06, d * 0.8, P.glass, 0, H + 0.4, 0);
    b.geo(prism(d / 4, 0.6, w + 0.04).rotateY(Math.PI / 2).translate(0, H + 0.62, 0), SNOW);
    for (let i = 0; i < 6; i++) b.box(0.5, rng.range(0.4, 1.0), 0.5, rng.pick([0x3a7a4a, 0x2f6a3e, 0xc0302e]), rng.range(-w / 2 + 0.6, w / 2 - 0.6), 0.5, rng.range(-0.8, 0.8));
    b.box(0.8, 1.6, 0.1, 0xf6f2ee, w / 2 - 1, 0.5, d / 2 + 0.05);
    doorZ = fz + 0.1;
  } else {
    // A windmill: a tapering eight-sided tower, a wooden cap, a balcony, and
    // sails on a hub that the caller turns slowly.
    H = 6;
    const body = rng.pick([0xf2ece0, 0xb0a898, 0x8a5a36]);
    b.geo(new THREE.CylinderGeometry(1.1, 1.65, H, 8).translate(0, H / 2, 0), body);
    b.geo(new THREE.ConeGeometry(1.45, 1.8, 8).translate(0, H + 0.9, 0), 0x6a4428).geo(new THREE.ConeGeometry(0.8, 1.0, 8).translate(0, H + 1.3, 0), SNOW);
    b.box(0.9, 1.6, 0.1, 0x5a3422, 0, 0, 1.6).glow(0.4, 0.5, 0.06, P.win[0], 0, 3.4, 1.38);
    b.geo(new THREE.CylinderGeometry(1.7, 1.7, 0.12, 8).translate(0, 2.2, 0), 0x6a4428);
    sails = new THREE.Group();
    sails.position.set(x, H - 0.2, z + 1.5);
    const wood = 0x8a6a40;
    const cloth = rng.pick([0xf2ece0, 0xc0302e, 0xe0d0a0]);
    const hub = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.4, 0.4), new THREE.MeshLambertMaterial({ color: wood }));
    sails.add(hub);
    for (let i = 0; i < 4; i++) {
      const arm = new THREE.Group();
      arm.rotation.z = (i * Math.PI) / 2;
      const spar = new THREE.Mesh(new THREE.BoxGeometry(0.12, 3.6, 0.12), new THREE.MeshLambertMaterial({ color: wood }));
      spar.position.y = 1.8;
      const sail = new THREE.Mesh(new THREE.BoxGeometry(0.7, 2.6, 0.05), new THREE.MeshLambertMaterial({ color: cloth }));
      sail.position.set(0.42, 2.2, 0);
      arm.add(spar, sail);
      sails.add(arm);
    }
    sails.traverse((o) => {
      o.userData.dynamic = true; // keep out of the static merge: it turns
      o.castShadow = true;
    });
    doorZ = 1.66;
  }
  b.frame();
  return {
    x,
    z,
    rx: w / 2 + 0.2,
    rz: d / 2 + (kind === 'church' ? 1 : 0.4),
    kind: 'cottage',
    door: { x, z: z + doorZ, dx: 0, dz: kind === 'townhall' ? 2.2 : 1.1 },
    chimneys,
    lamp,
    eave: null,
    H,
    w,
    sails,
  };
}
