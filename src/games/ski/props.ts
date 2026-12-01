// Everything that stands on the slope, built from the engine's boxes and flora.
// Shapes are made once (a few seeded variants per kind) and shared: a pooled
// mesh just swaps which variant geometry it points at.
import * as THREE from 'three';
import { RNG, Noise2D } from '../../engine/rng';
import { box, mesh, lam, vcol } from '../../engine/kit';
import { coniferGeometry, bareTreeGeometry, rockGeometry } from '../../engine/flora';
import { makeFigure, Figure, FigureOpts } from '../../engine/actors';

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

/**
 * A kicker ramp: a triangle (side view) pushed sideways into a wedge, low edge
 * uphill so skiers ride up it. Wooden sides, snow on top, orange marker posts.
 */
let rampGeo: THREE.ExtrudeGeometry | null = null;
export const RAMP = { w: 3.4, len: 3.2, h: 1.0 };
export function makeRamp(): THREE.Group {
  if (!rampGeo) {
    const s = new THREE.Shape();
    s.moveTo(0, 0);
    s.lineTo(RAMP.len, 0);
    s.lineTo(RAMP.len, RAMP.h);
    s.closePath();
    rampGeo = new THREE.ExtrudeGeometry(s, { depth: RAMP.w, bevelEnabled: false });
    // The shape's x runs downhill (+z) and the extrusion runs across (x).
    rampGeo.rotateY(-Math.PI / 2);
    rampGeo.translate(RAMP.w / 2, 0, -RAMP.len / 2);
  }
  const g = new THREE.Group();
  mesh(rampGeo, [lam(0x8a5a3a), lam(SNOW_HEX)], 0, 0, 0, g);
  box(0.14, 0.7, 0.14, 0xff8a3a, -RAMP.w / 2 - 0.15, RAMP.h, RAMP.len / 2 - 0.1, g);
  box(0.14, 0.7, 0.14, 0xff8a3a, RAMP.w / 2 + 0.15, RAMP.h, RAMP.len / 2 - 0.1, g);
  return g;
}

/**
 * A chairlift pylon: a steel mast, a crossbar with a lamp, and two cables that
 * run uphill to the previous pylon with a few chairs hanging from them.
 */
export function makePylon(lamp: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  box(1.0, 0.5, 1.0, 0x8a8e9a, 0, 0, 0, g);
  box(0.42, 8, 0.42, 0x4f5868, 0, 0.5, 0, g);
  box(3.4, 0.26, 0.34, 0x4f5868, 0, 8.3, 0, g);
  box(3.4, 0.12, 0.42, SNOW_HEX, 0, 8.56, 0, g);
  box(0.36, 0.3, 0.3, lamp, 0, 7.9, 0.3, g).castShadow = false;
  const cables = new THREE.Group();
  for (const side of [-1.5, 1.5]) box(0.13, 0.13, PYLON_GAP, 0x2a2a36, side, 8.3, -PYLON_GAP / 2, cables);
  // Chairs: up on the left cable, down on the right. Positions animate in Slope.update.
  const chairs: THREE.Group[] = [];
  for (let i = 0; i < 4; i++) {
    const c = new THREE.Group();
    box(0.06, 1.5, 0.06, 0x2a2a36, 0, -1.5, 0, c);
    box(1.0, 0.12, 0.55, 0x3a6aa8, 0, -1.62, 0.05, c);
    box(1.0, 0.55, 0.08, 0x3a6aa8, 0, -1.55, -0.22, c);
    c.position.set(i < 2 ? -1.5 : 1.5, 8.3, 0);
    cables.add(c);
    chairs.push(c);
  }
  g.add(cables);
  g.userData.cables = cables;
  g.userData.chairs = chairs;
  return g;
}

/** A timber ski lodge with a snowy roof, warm windows and a chimney. */
export function makeLodge(windowMat: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  const cw = 10;
  const cd = 6;
  const wallH = 3.2;
  box(cw, wallH, cd, 0x7d4c3b, 0, 0, 0, g);
  const tri = new THREE.Shape();
  tri.moveTo(-cd / 2 - 0.8, 0);
  tri.lineTo(cd / 2 + 0.8, 0);
  tri.lineTo(0, 2.8);
  tri.closePath();
  const roof = new THREE.ExtrudeGeometry(tri, { depth: cw + 1.2, bevelEnabled: false });
  roof.translate(0, 0, -(cw + 1.2) / 2);
  roof.rotateY(Math.PI / 2);
  mesh(roof, [lam(0x6a4033), lam(SNOW_HEX)], 0, wallH, 0, g);
  box(0.9, 2.4, 0.9, 0x6b4044, 2.6, wallH + 0.8, -0.8, g);
  box(1.1, 0.2, 1.1, SNOW_HEX, 2.6, wallH + 3.2, -0.8, g);
  box(1.1, 2.0, 0.1, 0x3c2a2c, 0, 0, cd / 2 + 0.03, g);
  for (const wx of [-3.4, -1.8, 1.8, 3.4]) box(1.0, 1.0, 0.1, windowMat, wx, 1.2, cd / 2 + 0.03, g).castShadow = false;
  // A deck along the front with a row of skis leaning on a rack.
  box(cw + 1, 0.3, 1.6, 0x6a4a3a, 0, 0, cd / 2 + 0.8, g);
  const skiCols = [0xd8453c, 0x3a6aa8, 0xffd24a, 0x3f8a52, 0xe0e0e8];
  for (let i = 0; i < 5; i++) box(0.14, 1.7, 0.06, skiCols[i], -4.6 + i * 0.32, 0.3, cd / 2 + 1.45, g).rotation.x = -0.15;
  return g;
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
