// Everything that stands on the slope, built from the engine's boxes and flora.
// Shapes are made once (a few seeded variants per kind) and shared: a pooled
// mesh just swaps which variant geometry it points at.
import * as THREE from 'three';
import { RNG, Noise2D } from '../../engine/rng';
import { box, mesh, lam, vcol } from '../../engine/kit';
import { coniferGeometry, bareTreeGeometry, rockGeometry } from '../../engine/flora';
import { makeFigure, makeDog, Figure, FigureOpts, COATS } from '../../engine/actors';
import { makeSled } from '../../scenes/winter/core';

export const SNOW_HEX = 0xeef2ff;
/** Distance between lift pylons (metres); each pylon carries the cable up to the previous one. */
export const PYLON_GAP = 24;

export interface Variant {
  geo: THREE.BufferGeometry;
  /** Collision radius (trunk or rock body, not the outer branches). */
  r: number;
  /** Height, for deciding what a jump clears. */
  h: number;
}

/** Seeded variants of every natural shape, made at start-up. */
export class Shapes {
  pines: Variant[] = [];
  bares: Variant[] = [];
  rocks: Variant[] = [];
  mounds: Variant[] = [];

  constructor(rng: RNG, noise: Noise2D) {
    for (let i = 0; i < 9; i++) {
      const h = 4 + i * 0.55 + rng.range(0, 0.5);
      const { geometry, baseRadius } = coniferGeometry(rng.fork(), h);
      this.pines.push({ geo: geometry, r: baseRadius * 0.42, h });
    }
    for (let i = 0; i < 4; i++) {
      const h = rng.range(6.5, 10);
      this.bares.push({ geo: bareTreeGeometry(rng.fork(), h), r: 0.45, h });
    }
    for (let i = 0; i < 7; i++) {
      const r = 0.55 + i * 0.2;
      this.rocks.push({ geo: rockGeometry(rng.fork(), noise, r), r: r * 0.95, h: r * 0.9 });
    }
    for (let i = 0; i < 4; i++) {
      const r = rng.range(1.3, 1.8);
      this.mounds.push({ geo: rockGeometry(rng.fork(), noise, r, true), r: r * 0.8, h: r * 0.45 });
    }
  }
}

/** A plain mesh for one of the variant shapes (painted with vertex colours). */
export function variantMesh(): THREE.Mesh {
  return mesh(new THREE.BufferGeometry(), vcol);
}

/** A slalom pole with a pennant; colour and side are set when the flag is used. */
export function makeFlag(): THREE.Group {
  const g = new THREE.Group();
  box(0.13, 2.0, 0.13, 0xf2f2f8, 0, 0, 0, g);
  // The pennant points across the slope, toward the other pole of its gate.
  const pennant = box(0.9, 0.62, 0.08, 0xd8453c, 0.45, 1.3, 0, g);
  g.userData.pennant = pennant;
  return g;
}

// ---- Jumps --------------------------------------------------------------------------

export interface RampSpec {
  name: string;
  w: number;
  len: number;
  h: number;
  /** Launch: vertical speed = vy + k * your speed. */
  vy: number;
  k: number;
  /** Extra forward speed (the tower's steep in-run). */
  boost: number;
  side: number;
  top: number;
}
/** Every kind of jump, from a small kicker to the ski-jump tower. Index = item `sub`. */
export const RAMPS: RampSpec[] = [
  { name: 'Kicker', w: 3.4, len: 3.2, h: 1.0, vy: 4, k: 0.18, boost: 0, side: 0x8a5a3a, top: SNOW_HEX },
  { name: 'Big ramp', w: 4.6, len: 6, h: 2.0, vy: 7, k: 0.25, boost: 0, side: 0x6a4a3a, top: SNOW_HEX },
  { name: 'Roof jump', w: 5.2, len: 8, h: 3.2, vy: 12, k: 0.3, boost: 2, side: 0xb5523a, top: SNOW_HEX },
  { name: 'Frozen waterfall', w: 6, len: 7, h: 3, vy: 11, k: 0.3, boost: 3, side: 0x8fb8dc, top: 0xd8ecff },
  { name: 'Cornice', w: 14, len: 3, h: 1.2, vy: 4, k: 0.2, boost: 0, side: 0xdfe6f5, top: SNOW_HEX },
  { name: 'Ski jump', w: 4.4, len: 14, h: 4.6, vy: 12, k: 0.35, boost: 6, side: 0x5a6070, top: SNOW_HEX },
];

/**
 * A wedge: a triangle (side view) pushed sideways, low edge uphill so skiers
 * ride up it and fly off the high downhill end.
 */
export function makeRamp(sub: number): THREE.Group {
  const r = RAMPS[sub];
  const s = new THREE.Shape();
  s.moveTo(0, 0);
  s.lineTo(r.len, 0);
  s.lineTo(r.len, r.h);
  s.closePath();
  const geo = new THREE.ExtrudeGeometry(s, { depth: r.w, bevelEnabled: false });
  // The shape's x runs downhill (+z) and the extrusion runs across (x).
  geo.rotateY(-Math.PI / 2);
  geo.translate(r.w / 2, 0, -r.len / 2);
  const g = new THREE.Group();
  mesh(geo, [lam(r.side), lam(r.top)], 0, 0, 0, g);
  const marker = sub === 3 ? 0xd8ecff : 0xff8a3a;
  box(0.14, 0.7, 0.14, marker, -r.w / 2 - 0.15, r.h, r.len / 2 - 0.1, g);
  box(0.14, 0.7, 0.14, marker, r.w / 2 + 0.15, r.h, r.len / 2 - 0.1, g);
  if (sub === 5) {
    // Ski-jump tower: scaffolding under the in-run and flags at the lip.
    for (let z = -r.len / 2 + 3; z < r.len / 2; z += 3) {
      const hh = (r.h * (z + r.len / 2)) / r.len;
      for (const x of [-r.w / 2, r.w / 2]) box(0.25, hh, 0.25, 0x3a3f4a, x, 0, z, g);
      box(r.w + 0.6, 0.2, 0.2, 0x3a3f4a, 0, hh - 0.2, z, g);
    }
    box(0.1, 2.2, 0.1, 0xf2f2f8, -r.w / 2 - 0.3, r.h, r.len / 2, g);
    box(0.7, 0.5, 0.06, 0xd8453c, -r.w / 2 - 0.65, r.h + 1.6, r.len / 2, g);
  }
  if (sub === 3) {
    // Icicles hanging off the frozen lip.
    for (let x = -r.w / 2 + 0.4; x < r.w / 2; x += 0.7) box(0.16, 0.7, 0.16, 0xcfe6ff, x, r.h - 0.7, r.len / 2 + 0.1, g);
  }
  return g;
}

// ---- Things to grind ------------------------------------------------------------------

export interface RailSpec {
  name: string;
  len: number;
  h: number;
}
/** Benches, rails, fallen logs and fences: all lie along the fall line so you can ride them. */
export const RAILS: RailSpec[] = [
  { name: 'Bench', len: 4, h: 0.55 },
  { name: 'Rail', len: 6, h: 0.8 },
  { name: 'Log', len: 5, h: 0.6 },
  { name: 'Fence', len: 9, h: 0.95 },
];

export function makeRail(sub: number): THREE.Group {
  const r = RAILS[sub];
  const g = new THREE.Group();
  const L = r.len;
  if (sub === 0) {
    box(0.62, 0.1, L, 0x7a4e36, 0, 0.45, 0, g);
    box(0.5, 0.06, L - 0.2, SNOW_HEX, 0, 0.55, 0, g);
    box(0.1, 0.5, L, 0x7a4e36, -0.3, 0.55, 0, g);
    for (const z of [-L / 2 + 0.3, L / 2 - 0.3]) for (const x of [-0.25, 0.25]) box(0.1, 0.45, 0.1, 0x2f2f3a, x, 0, z, g);
  } else if (sub === 1) {
    box(0.14, 0.14, L, 0xd8453c, 0, 0.72, 0, g);
    for (const z of [-L / 2 + 0.4, 0, L / 2 - 0.4]) box(0.12, 0.72, 0.12, 0x3a3a48, 0, 0, z, g);
    box(0.5, 0.12, L + 0.4, 0x5a5a68, 0, 0, 0, g);
  } else if (sub === 2) {
    const log = new THREE.CylinderGeometry(0.32, 0.32, L, 7).rotateX(Math.PI / 2);
    mesh(log, 0x6a4a35, 0, 0.3, 0, g);
    box(0.4, 0.08, L - 0.4, SNOW_HEX, 0, 0.58, 0, g);
  } else {
    for (const y of [0.45, 0.85]) box(0.1, 0.1, L, 0x8a6a4a, 0, y, 0, g);
    for (let z = -L / 2 + 0.2; z <= L / 2; z += 1.5) box(0.14, 0.95, 0.14, 0x6a4a35, 0, 0, z, g);
    box(0.16, 0.06, L, SNOW_HEX, 0, 0.95, 0, g);
  }
  return g;
}

// ---- Buildings and landmarks --------------------------------------------------------------

/**
 * A chairlift pylon: a steel mast, a crossbar with a lamp, and two cables that
 * run uphill to the previous pylon with chairs hanging from them. The first and
 * last pylon of a lift are stations instead (see lift.ts): a bullwheel under a
 * roof, a back wall with a door that riders walk in and out of. Everything the
 * lift animates lives in `userData.lift`.
 */
export interface LiftParts {
  tower: THREE.Group;
  wire: THREE.Group;
  chairs: THREE.Group[];
  riders: THREE.Group[];
  loop: THREE.Group;
  loopRider: THREE.Group;
  walker: Walker;
  station: THREE.Group;
  house: THREE.Group;
  /** Set when the lift is laid out (numbers only; reused with the pool). */
  m: number;
  flags: number;
  M: number;
  seed: number;
  out: number;
}
export interface Walker {
  g: THREE.Group;
  legL: THREE.Group;
  legR: THREE.Group;
}
export const LIFT_BOTTOM = 1;
export const LIFT_TOP = 2;
export const LIFT_BELOW_TOP = 4;
/** Cable height at mid-span, and at the station end of the sloping spans. */
export const CABLE_Y = 8.3;
export const STATION_Y = 2.3;

const RIDER_COATS = [0xd8453c, 0x3a6aa8, 0xffd24a, 0x3f8a52, 0xff8a3a, 0xb06ad8, 0x2f2f3a];
/** A little walking person built from a few boxes (cheap enough for every pylon). */
export function makeWalker(coat: number): Walker {
  const g = new THREE.Group();
  const mk = (x: number) => {
    const l = new THREE.Group();
    l.position.set(x, 0.55, 0);
    box(0.22, 0.55, 0.26, 0x253046, 0, -0.55, 0, l);
    g.add(l);
    return l;
  };
  const legL = mk(-0.14);
  const legR = mk(0.14);
  g.userData.coat = box(0.6, 0.7, 0.36, coat, 0, 0.55, 0, g);
  box(0.36, 0.34, 0.36, 0xe8b894, 0, 1.25, 0, g);
  box(0.4, 0.16, 0.4, 0x1f8a8a, 0, 1.52, 0, g);
  return { g, legL, legR };
}
/** A seated rider hanging from a chair (positions are in the chair's frame). */
function makeSeated(coat: number): THREE.Group {
  const g = new THREE.Group();
  g.userData.coat = box(0.5, 0.62, 0.3, coat, 0, -1.5, -0.08, g);
  box(0.32, 0.3, 0.32, 0xe8b894, 0, -0.88, -0.08, g);
  box(0.36, 0.14, 0.36, 0x1f8a8a, 0, -0.6, -0.08, g);
  box(0.42, 0.18, 0.62, 0x253046, 0, -1.52, 0.3, g);
  box(0.42, 0.55, 0.2, 0x253046, 0, -2.07, 0.55, g);
  g.visible = false;
  return g;
}
function makeChair(): THREE.Group {
  const c = new THREE.Group();
  box(0.06, 1.5, 0.06, 0x2a2a36, 0, -1.5, 0, c);
  box(1.0, 0.12, 0.55, 0x3a6aa8, 0, -1.62, 0.05, c);
  box(1.0, 0.55, 0.08, 0x3a6aa8, 0, -1.55, -0.22, c);
  return c;
}

export function makePylon(lamp: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  const tower = new THREE.Group();
  g.add(tower);
  box(1.0, 0.5, 1.0, 0x8a8e9a, 0, 0, 0, tower);
  box(0.42, 8, 0.42, 0x4f5868, 0, 0.5, 0, tower);
  box(3.4, 0.26, 0.34, 0x4f5868, 0, 8.3, 0, tower);
  box(3.4, 0.12, 0.42, SNOW_HEX, 0, 8.56, 0, tower);
  box(0.36, 0.3, 0.3, lamp, 0, 7.9, 0.3, tower).castShadow = false;
  const cables = new THREE.Group();
  const wire = new THREE.Group();
  for (const side of [-1.5, 1.5]) box(0.13, 0.13, PYLON_GAP, 0x2a2a36, side, 0, -PYLON_GAP / 2, wire);
  cables.add(wire);
  // Chairs: up on the left cable (two), down on the right (two). Positions animate in lift.ts.
  const chairs: THREE.Group[] = [];
  const riders: THREE.Group[] = [];
  for (let i = 0; i < 4; i++) {
    const c = makeChair();
    if (i < 2) {
      const r = makeSeated(RIDER_COATS[0]);
      c.add(r);
      riders.push(r);
    }
    c.position.set(i < 2 ? -1.5 : 1.5, CABLE_Y, 0);
    cables.add(c);
    chairs.push(c);
  }
  g.add(cables);
  // The station: a bullwheel the chairs wrap around, a roof, a back wall with a door.
  const station = new THREE.Group();
  station.visible = false;
  g.add(station);
  box(0.7, STATION_Y, 0.7, 0x4f5868, 0, 0, 0, station);
  const wheel = mesh(new THREE.CylinderGeometry(1.5, 1.5, 0.22, 14), 0x6a7284, 0, STATION_Y, 0, station);
  wheel.castShadow = true;
  box(0.5, 0.3, 0.5, 0x2a2a36, 0, STATION_Y + 0.1, 0, station);
  // The station house stands off to the outward side (away from the run); riders use its door.
  const house = new THREE.Group();
  station.add(house);
  box(4.4, 3.0, 4.6, 0x7d4c3b, 0, 0, 0, house);
  box(5.2, 0.3, 5.4, 0x6a4033, 0, 3.0, 0, house);
  box(5.4, 0.25, 5.6, SNOW_HEX, 0, 3.3, 0, house);
  box(0.12, 2.0, 1.1, 0x2a1f20, -2.26, 0, 0, house);
  box(0.1, 0.5, 1.4, 0xd8453c, -2.25, 2.4, 0, house);
  box(1.4, 0.12, 0.7, 0x5a3a2c, -2.5, 0, 0, house);
  g.userData.house = house;
  const loop = makeChair();
  const loopRider = makeSeated(RIDER_COATS[1]);
  loop.add(loopRider);
  loop.visible = false;
  cables.add(loop);
  const walker = makeWalker(RIDER_COATS[2]);
  walker.g.visible = false;
  g.add(walker.g);
  const lift: LiftParts = { tower, wire, chairs, riders, loop, loopRider, walker, station, house, m: 0, flags: 0, M: 0, seed: 0, out: 1 };
  g.userData.cables = cables;
  g.userData.lift = lift;
  return g;
}

/** A timber lodge (or a smaller cocoa hut) with a snowy roof, warm windows and a chimney. */
export function makeLodge(windowMat: THREE.Material, small = false): THREE.Group {
  const g = new THREE.Group();
  const cw = small ? 5 : 10;
  const cd = small ? 4 : 6;
  const wallH = small ? 2.4 : 3.2;
  box(cw, wallH, cd, small ? 0x8a5a3a : 0x7d4c3b, 0, 0, 0, g);
  const tri = new THREE.Shape();
  tri.moveTo(-cd / 2 - 0.8, 0);
  tri.lineTo(cd / 2 + 0.8, 0);
  tri.lineTo(0, small ? 2 : 2.8);
  tri.closePath();
  const roof = new THREE.ExtrudeGeometry(tri, { depth: cw + 1.2, bevelEnabled: false });
  roof.translate(0, 0, -(cw + 1.2) / 2);
  roof.rotateY(Math.PI / 2);
  mesh(roof, [lam(0x6a4033), lam(SNOW_HEX)], 0, wallH, 0, g);
  box(0.9, 2.4, 0.9, 0x6b4044, cw * 0.26, wallH + 0.8, -0.8, g);
  box(1.1, 0.2, 1.1, SNOW_HEX, cw * 0.26, wallH + 3.2, -0.8, g);
  box(1.1, 2.0, 0.1, 0x3c2a2c, 0, 0, cd / 2 + 0.03, g);
  const wins = small ? [-1.6, 1.6] : [-3.4, -1.8, 1.8, 3.4];
  for (const wx of wins) box(1.0, 1.0, 0.1, windowMat, wx, 1.2, cd / 2 + 0.03, g).castShadow = false;
  if (small) {
    // Cocoa hut: a serving hatch with an awning and a couple of mugs.
    box(5.6, 0.12, 1.2, 0xd8453c, 0, 2.2, cd / 2 + 0.5, g);
    box(2.4, 0.15, 0.6, 0x6a4a3a, 0, 1.0, cd / 2 + 0.3, g);
    for (const x of [-0.6, 0.3]) box(0.18, 0.22, 0.18, 0xf2f2f8, x, 1.15, cd / 2 + 0.3, g);
  } else {
    box(cw + 1, 0.3, 1.6, 0x6a4a3a, 0, 0, cd / 2 + 0.8, g);
    const skiCols = [0xd8453c, 0x3a6aa8, 0xffd24a, 0x3f8a52, 0xe0e0e8];
    for (let i = 0; i < 5; i++) box(0.14, 1.7, 0.06, skiCols[i], -4.6 + i * 0.32, 0.3, cd / 2 + 1.45, g).rotation.x = -0.15;
  }
  return g;
}

/** A snowman: three snowballs, a carrot nose, coal buttons and a hat. Knock it over for points. */
export function makeSnowman(rng: RNG): THREE.Group {
  const g = new THREE.Group();
  const part = (r: number, y: number) => {
    const p = new THREE.Group();
    p.position.y = y;
    mesh(new THREE.IcosahedronGeometry(r, 1), SNOW_HEX, 0, 0, 0, p);
    g.add(p);
    return p;
  };
  const base = part(0.75, 0.65);
  const mid = part(0.55, 1.75);
  for (const y of [-0.15, 0.1, 0.35]) box(0.1, 0.1, 0.06, 0x2a2a2e, 0, y, 0.55, mid);
  box(0.9, 0.14, 0.18, rng.pick(COATS), 0, 0.4, 0, mid);
  const head = part(0.4, 2.55);
  box(0.1, 0.1, 0.4, 0xff8a3a, 0, -0.05, 0.5, head);
  box(0.55, 0.08, 0.55, 0x2a2a2e, 0, 0.33, 0, head);
  box(0.36, 0.38, 0.36, 0x2a2a2e, 0, 0.39, 0, head);
  // What is left when it is smashed: a low heap the pieces roll away from.
  const mound = mesh(new THREE.IcosahedronGeometry(1, 1), SNOW_HEX, 0, 0.05, 0, g);
  mound.scale.set(0.95, 0.24, 0.95);
  mound.visible = false;
  g.userData.mound = mound;
  g.userData.head = head;
  g.userData.parts = [base, mid, head];
  g.userData.rest = [0.65, 0.55, 0.4];
  snapshot(g);
  return g;
}

/** A snow fort: a ring of snow blocks. Smash right through it. */
export function makeFort(): THREE.Group {
  const g = new THREE.Group();
  const blocks: THREE.Mesh[] = [];
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2;
    if (i === 3 || i === 4) continue; // the doorway faces the camera
    for (let y = 0; y < 2; y++) {
      const m = box(0.9, 0.55, 0.6, SNOW_HEX, Math.cos(a) * 2.2, y * 0.56, Math.sin(a) * 1.8, g);
      m.rotation.y = -a;
      blocks.push(m);
    }
  }
  box(0.08, 1.6, 0.08, 0x5a3a2c, 0, 1.1, -1.8, g);
  box(0.6, 0.4, 0.05, 0x3a6aa8, 0.32, 2.2, -1.8, g);
  const mound = mesh(new THREE.IcosahedronGeometry(1, 1), SNOW_HEX, 0, 0.05, 0, g);
  mound.scale.set(2.5, 0.2, 2.1);
  mound.visible = false;
  g.userData.mound = mound;
  g.userData.blocks = blocks;
  g.userData.parts = blocks;
  g.userData.rest = blocks.map(() => 0.28);
  snapshot(g);
  return g;
}

// ---- Pooled props that change: remember how they were made ---------------------------

interface Rest {
  o: THREE.Object3D;
  p: THREE.Vector3;
  r: THREE.Euler;
  s: THREE.Vector3;
  v: boolean;
}
/** Remember every direct child's pose so a recycled prop comes back whole. */
export function snapshot(g: THREE.Object3D): void {
  g.userData.snap = g.children.map((o): Rest => ({ o, p: o.position.clone(), r: o.rotation.clone(), s: o.scale.clone(), v: o.visible }));
}
export function restoreProp(g: THREE.Object3D): void {
  const snap = g.userData.snap as Rest[] | undefined;
  if (!snap) return;
  for (const q of snap) {
    q.o.position.copy(q.p);
    q.o.rotation.copy(q.r);
    q.o.scale.copy(q.s);
    q.o.visible = q.v;
  }
  g.userData.tumble = 0;
}

/**
 * Break a prop into its parts: each flies out from (fx, fz) with a little
 * spin, bounces and rolls to rest where it lands. Whatever stood on the spot is
 * left as a low mound.
 */
export function breakUp(g: THREE.Object3D, fx: number, fz: number, power: number, from = 0): void {
  const parts = g.userData.parts as THREE.Object3D[];
  let vel = g.userData.vel as Float32Array | undefined;
  if (!vel) g.userData.vel = vel = new Float32Array(parts.length * 6);
  for (let i = from; i < parts.length; i++) {
    const m = parts[i];
    // Deterministic scatter from the part's own place (no random draws, no allocations).
    const h = Math.sin(i * 12.9898 + m.position.x * 78.233 + m.position.z * 37.719) * 43758.5453;
    const f = h - Math.floor(h);
    const k = i * 6;
    const dx = m.position.x - fx;
    const dz = m.position.z - fz;
    const dl = Math.hypot(dx, dz) || 1;
    vel[k] = (dx / dl) * (1 + f * 2) * power * 0.4 + (f - 0.5) * 2;
    vel[k + 1] = 2.5 + f * 4 * power * 0.3;
    vel[k + 2] = (dz / dl) * (1 + f * 2) * power * 0.4 + (0.5 - f) * 2 + power * 0.5;
    vel[k + 3] = (f - 0.5) * 9;
    vel[k + 4] = (0.5 - f) * 7;
    vel[k + 5] = (f - 0.3) * 8;
  }
  g.userData.tumble = 3;
  const mound = g.userData.mound as THREE.Object3D | undefined;
  if (mound) mound.visible = true;
}
/** One step of the parts rolling to rest. Returns true while anything still moves. */
export function stepParts(g: THREE.Object3D, dt: number): boolean {
  let left = g.userData.tumble as number;
  if (!(left > 0)) return false;
  left -= dt;
  g.userData.tumble = left;
  const parts = g.userData.parts as THREE.Object3D[];
  const rest = g.userData.rest as number[];
  const vel = g.userData.vel as Float32Array;
  const fric = Math.exp(-3 * dt);
  for (let i = 0; i < parts.length; i++) {
    const m = parts[i];
    const k = i * 6;
    vel[k + 1] -= 20 * dt;
    m.position.x += vel[k] * dt;
    m.position.y += vel[k + 1] * dt;
    m.position.z += vel[k + 2] * dt;
    if (m.position.y < rest[i]) {
      m.position.y = rest[i];
      vel[k + 1] = vel[k + 1] < -2 ? -vel[k + 1] * 0.3 : 0;
      vel[k] *= fric;
      vel[k + 2] *= fric;
      for (let j = 3; j < 6; j++) vel[k + j] *= fric * 0.9;
    }
    m.rotation.x += vel[k + 3] * dt;
    m.rotation.y += vel[k + 4] * dt;
    m.rotation.z += vel[k + 5] * dt;
  }
  return left > 0;
}

/** A picnic on a red blanket. Yetis can't resist one. */
export function makePicnic(rng: RNG): THREE.Group {
  const g = new THREE.Group();
  box(2.6, 0.05, 2.0, 0xc8453c, 0, 0, 0, g);
  for (let i = 0; i < 4; i++) box(2.6, 0.06, 0.25, 0xf2f2f8, 0, 0.01, -0.75 + i * 0.5, g);
  const food = [box(0.7, 0.45, 0.45, 0x9a6a3a, 0.6, 0.05, -0.3, g), box(0.3, 0.3, 0.3, 0xffd24a, -0.5, 0.05, 0.3, g), box(0.2, 0.3, 0.2, 0x3a6aa8, -0.2, 0.05, -0.4, g)];
  const f = makeFigure(rng, {});
  f.group.position.set(-1.6, 0, 0);
  f.group.rotation.y = Math.PI / 2;
  g.add(f.group);
  g.userData.fig = f;
  g.userData.food = food;
  snapshot(g);
  return g;
}

/** A dark rock arch over the run: the yeti's cave. */
export function makeCave(noise: Noise2D, rng: RNG): THREE.Group {
  const g = new THREE.Group();
  const geo = rockGeometry(rng.fork(), noise, 2.4);
  for (const side of [-1, 1]) {
    for (let z = -5; z <= 5; z += 2.5) {
      const m = mesh(geo, vcol, side * 4.2, 0, z, g);
      m.scale.set(1.2, 2.2, 1.1);
      m.rotation.y = z;
    }
  }
  // The roof: a thick snowy slab, dark rock underneath.
  box(10.5, 1.2, 12, 0x3a3f4e, 0, 4.4, 0, g);
  box(11, 0.5, 12.5, SNOW_HEX, 0, 5.6, 0, g);
  for (let x = -3.5; x <= 3.5; x += 0.9) box(0.18, 0.8, 0.18, 0xcfe6ff, x, 3.6, 6, g);
  return g;
}

/**
 * A hot-air balloon with a rope you can grab. It waits on a pad, inflates as you
 * approach, lifts off and drifts downhill; once you let go (or after a while) it
 * comes down and settles. `userData.body` rises, `userData.env` is the envelope.
 */
export function makeBalloon(rng: RNG): THREE.Group {
  const g = new THREE.Group();
  box(3.2, 0.1, 3.2, 0x7a5a3c, 0, 0, 0, g); // the launch pad
  box(2.6, 0.04, 2.6, 0x9a7a52, 0, 0.1, 0, g);
  const body = new THREE.Group();
  g.add(body);
  const env = new THREE.IcosahedronGeometry(3, 1).toNonIndexed();
  const cols = [0xd8453c, 0xffd24a, 0x3a6aa8, 0xf2f2f8];
  const pos = env.getAttribute('position');
  const col = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i += 3) {
    // Stripes by angle around the vertical axis.
    const a = Math.atan2(pos.getZ(i), pos.getX(i));
    c.set(cols[Math.floor(((a + Math.PI) / (Math.PI * 2)) * 8) % cols.length]);
    for (let k = 0; k < 3; k++) col.set([c.r, c.g, c.b], (i + k) * 3);
  }
  env.setAttribute('color', new THREE.BufferAttribute(col, 3));
  env.scale(1, 1.15, 1);
  const bag = mesh(env, vcol, 0, 12, 0, body);
  box(1.2, 0.9, 1.2, 0x8a5a3a, 0, 7.4, 0, body);
  for (const x of [-0.5, 0.5]) box(0.05, 1.8, 0.05, 0x3a2a20, x, 8.2, 0, body);
  const f = makeFigure(rng, { scale: 0.8 });
  f.group.position.set(0, 7.6, 0);
  body.add(f.group);
  box(0.06, 6.4, 0.06, 0xd8c8a0, 0, 1.0, 0, body); // the rope
  g.userData.body = body;
  g.userData.env = bag;
  snapshot(g);
  return g;
}

/** A pine cone lying on the snow with a faint glow, or (rarely) a golden snowflake glinting flat on it. */
export function makeCollectible(glow: THREE.Material, gold: THREE.Material, golden: boolean): THREE.Group {
  const g = new THREE.Group();
  const s = new THREE.Group();
  s.position.y = golden ? 0.12 : 0.05;
  g.add(s);
  if (golden) {
    for (let i = 0; i < 3; i++) box(0.9, 0.14, 0.14, gold, 0, 0, 0, s).rotation.y = (i * Math.PI) / 3;
  } else {
    const cone = new THREE.Group();
    cone.rotation.z = 1.25;
    cone.position.y = 0.16;
    box(0.3, 0.5, 0.3, 0x7a4e2a, 0, -0.25, 0, cone);
    box(0.2, 0.18, 0.2, glow, 0, 0.2, 0, cone).castShadow = false;
    s.add(cone);
    // A twig and a tuft of needles to hang from when it grows on a pine (the slope shows it while it hangs).
    const hang = new THREE.Group();
    hang.visible = false;
    g.add(hang);
    box(0.06, 0.9, 0.06, 0x3a5a34, 0, 0.3, 0, hang);
    box(0.7, 0.3, 0.7, 0x2e6a3a, 0, 1.2, 0, hang);
    g.userData.hang = hang;
  }
  g.userData.spin = s;
  return g;
}

/** A mysterious figure on a tall rock, waving. Who is it? */
export function makeWaver(noise: Noise2D, rng: RNG): THREE.Group {
  const g = new THREE.Group();
  const m = mesh(rockGeometry(rng.fork(), noise, 1.8), vcol, 0, 0, 0, g);
  m.scale.set(1, 3.4, 1);
  const f = makeFigure(rng, { coat: 0x2a2a3e, hat: 0x2a2a3e, hatStyle: 'hood' });
  f.group.position.y = 4.2;
  g.add(f.group);
  g.userData.fig = f;
  return g;
}

/** A pine strung with little lights, for the hidden glade. */
export function makeGlowTree(shapes: Shapes, rng: RNG, lights: THREE.Material[]): THREE.Group {
  const g = new THREE.Group();
  const v = shapes.pines[rng.int(3, 8)];
  mesh(v.geo, vcol, 0, 0, 0, g);
  for (let i = 0; i < 14; i++) {
    const f = rng.range(0.1, 0.85);
    const r = v.r * 2.2 * (1 - f) + 0.2;
    const a = rng.range(0, Math.PI * 2);
    box(0.2, 0.2, 0.2, rng.pick(lights), Math.cos(a) * r, 1 + f * (v.h - 1.5), Math.sin(a) * r, g).castShadow = false;
  }
  return g;
}

// ---- Animals --------------------------------------------------------------------------------

export interface Deer {
  group: THREE.Group;
  legs: THREE.Object3D[];
}
/** A deer (antlers optional): body, neck, head and four legs that gallop. */
export function makeDeer(rng: RNG, antlers = true): Deer {
  const group = new THREE.Group();
  const fur = rng.pick([0x8a5a3a, 0x7a5236, 0x9a6a44]);
  box(0.6, 0.65, 1.5, fur, 0, 0.9, 0, group);
  box(0.3, 0.7, 0.35, fur, 0, 1.35, 0.7, group).rotation.x = 0.4;
  box(0.34, 0.32, 0.6, fur, 0, 1.9, 0.95, group);
  box(0.22, 0.22, 0.2, 0xf2eee6, 0, 1.05, -0.78, group); // white tail
  if (antlers) {
    for (const s of [-1, 1]) {
      box(0.07, 0.6, 0.07, 0xd8c8a8, s * 0.15, 2.1, 0.85, group).rotation.z = s * 0.4;
      box(0.07, 0.07, 0.35, 0xd8c8a8, s * 0.3, 2.45, 0.85, group);
    }
  }
  const legs: THREE.Object3D[] = [];
  for (const [x, z] of [[-0.2, 0.55], [0.2, 0.55], [-0.2, -0.55], [0.2, -0.55]]) {
    const p = new THREE.Group();
    p.position.set(x, 0.95, z);
    box(0.13, 0.95, 0.13, 0x5a3a2a, 0, -0.95, 0, p);
    group.add(p);
    legs.push(p);
  }
  return { group, legs };
}

export function gallop(d: Deer, phase: number): void {
  d.legs.forEach((l, i) => (l.rotation.x = Math.sin(phase + (i < 2 ? 0 : Math.PI)) * 0.7));
}

// ---- Skiers and snowboarders -------------------------------------------------

export interface Rider3D {
  /** Positioned and turned to face the direction of travel. */
  root: THREE.Group;
  fig: Figure;
  board: boolean;
}

const KIT = [0xd8453c, 0x3a6aa8, 0xffd24a, 0x2f2f3a, 0xf2f2f8, 0x3f8a52, 0xff8a3a];

/**
 * A skier (skis under the feet, poles in the hands) or a snowboarder (body
 * turned side-on above a board). Built from the engine's figure.
 */
export function makeRider(rng: RNG, board: boolean, o: FigureOpts = {}): Rider3D {
  const fig = makeFigure(rng, { hatStyle: rng.pick(['beanie', 'bobble', 'bobble', 'hood'] as const), ...o });
  const root = new THREE.Group();
  root.add(fig.group);
  const kit = rng.pick(KIT);
  if (board) {
    // Side-on stance: the figure faces 90 degrees off the direction of travel,
    // feet wide apart along the board.
    fig.group.rotation.y = Math.PI / 2;
    fig.legL.position.x = -0.32;
    fig.legR.position.x = 0.32;
    box(1.75, 0.07, 0.44, kit, 0, 0, 0, fig.group);
  } else {
    box(0.13, 0.06, 1.85, kit, -0.18, 0, 0.12, fig.group);
    box(0.13, 0.06, 1.85, kit, 0.18, 0, 0.12, fig.group);
    box(0.05, 1.25, 0.05, 0x30303a, 0, -1.85, 0, fig.armL);
    box(0.05, 1.25, 0.05, 0x30303a, 0, -1.85, 0, fig.armR);
  }
  return { root, fig, board };
}

export { makeFigure, makeDog, makeSled };
