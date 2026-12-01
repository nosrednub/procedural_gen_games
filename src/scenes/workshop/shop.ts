// The workshop's shared toolkit. Everything here is scene-local (the engine
// stays generic): a per-World "Shop" that stations use to find landmarks and
// Santa, a Batch that merges static boxes into one mesh, an elf maker with
// varied tunics and aprons, a small library of toys, and the Crew helper that
// makes elves pause and look up when Santa walks by.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RNG, clamp, smoothstep } from '../../engine/rng';
import { box, boxGeo, mesh, vcol } from '../../engine/kit';
import { makeElf, makeMrsClaus, canLeave, arms, stride, Figure, Walker } from '../../engine/actors';
import type { World, Place, Shared, Activity, Obstacle } from '../../engine/world';
import type { Chunk } from '../../engine/chunks';

// ---- Shop and Bay: what the hall shares, and what one bay holds -----------------------

/** A landmark in a bay (stored in world.places): a hearth, the present pile, a shelf... */
export type Spot = Place & {
  /** Free to use per kind (hearth: fire boost 0..1; pile: presents shown). */
  n: number;
  data?: unknown;
};

/** The room (one chunk) as its stations see it: landmarks, benches, stations. */
export interface Bay {
  c: Chunk;
  shop: Shop;
  /** z of the inside face of this bay's far wall. */
  wallZ: number;
  /** A glow material, shared within this bay (Glows.add makes one per call). */
  glow(hex: number, day?: number, blink?: [number, number]): THREE.MeshBasicMaterial;
  /** Workbench places (centres) laid out by the floor plan; bench stations come to these. */
  benches: { x: number; z: number; dept?: Dept }[];
  /** Where the stations are (centre and radius), so Santa can visit them. */
  stations: { x: number; z: number; r: number }[];
  /** Racks, stacks and sacks a carrier can take a load from (standing spots in front of them). */
  stores: { x: number; z: number }[];
  /** Sawdust patches stations ask for; painted on the floor after they spawn. */
  dust: { x: number; z: number; r: number }[];
  /** Register a landmark in the bay's places. */
  spot(kind: string, x: number, z: number, r?: number): Spot;
}

/** Santa or Mrs. Claus, as the hall sees them (elves look up as they pass). */
export interface Visitor {
  x: number;
  z: number;
  /** Last time it reported (scene time); stale entries belong to paused or unloaded bays. */
  t: number;
  who: 'santa' | 'mrs';
  act?: Activity;
  /** Mrs. Claus with her tray: elves may take one cookie each. */
  tray?: { take(): boolean };
}

/** Scene-wide: where Santa and Mrs. Claus are, so elves in any bay can look up as they pass. */
export class Shop {
  /** Every Santa and Mrs. Claus reports here each frame. */
  readonly santas: Visitor[] = [];
  constructor(readonly shared: Shared) {}

  /** Santa or Mrs. Claus within r of (x, z) right now. */
  santaNear(x: number, z: number, r: number): Visitor | null {
    for (const s of this.santas) if (this.shared.t - s.t < 0.3 && Math.hypot(s.x - x, s.z - z) < r) return s;
    return null;
  }

  /** There is only one of each: is this one already somewhere in the hall? */
  present(who: Visitor['who']): boolean {
    return this.santas.some((s) => s.who === who && !s.act?.retired && this.shared.t - s.t < 30);
  }

  /** Register a visitor (and forget ones that left or whose bay was unloaded). */
  enlist(v: Visitor): Visitor {
    for (let i = this.santas.length - 1; i >= 0; i--) {
      const s = this.santas[i];
      if (s.act?.retired || this.shared.t - s.t > 30) this.santas.splice(i, 1);
    }
    this.santas.push(v);
    return v;
  }
}

const BAYS = new WeakMap<World, Bay>();
/** Obstacles a station claimed beyond its own circle; freed when the engine clears it. */
export const extras = new WeakMap<Activity, Obstacle[]>();
/** The bay a chunk world belongs to (stations call this at spawn). */
export const bayOf = (w: World): Bay => BAYS.get(w)!;

export function makeBay(c: Chunk, shop: Shop, wallZ: number): Bay {
  const cache = new Map<string, THREE.MeshBasicMaterial>();
  const b: Bay = {
    c,
    shop,
    wallZ,
    dust: [],
    stations: [],
    benches: [],
    stores: [],
    glow(hex, day = 0.6, blink) {
      const k = `${hex},${day},${blink}`;
      let m = cache.get(k);
      if (!m) cache.set(k, (m = c.glows.add(hex, day, blink)));
      return m;
    },
    spot(kind, x, z, r = 1) {
      const s: Spot = { x, z, rx: r, rz: r, n: 0 };
      c.world.places[kind] = s;
      return s;
    },
  };
  BAYS.set(c.world, b);
  return b;
}

/** Height of the hall's workbench tops. */
export const BENCH_H = 0.8;

/**
 * A free workbench place in this bay, for stations that work at the hall's
 * benches (their radius is small, 0.9, so it fits between the bench legs).
 */
export function benchAt(w: World, rng: RNG, dept?: Dept): { x: number; z: number } | null {
  const all = bayOf(w).benches;
  // Its own department's benches first (under its sign), then any free bench.
  for (const list of [all.filter((b) => b.dept === dept), all]) {
    const k = rng.int(0, list.length - 1);
    for (let i = 0; i < list.length; i++) {
      const s = list[(k + i) % list.length];
      if (w.isFree(s.x, s.z, 0.9)) return s;
    }
  }
  return null;
}

/** The departments a bench island can belong to; each has a sign with an icon over it. */
export type Dept = 'wood' | 'paint' | 'sew' | 'wrap' | 'mail' | 'toy';
export const DEPTS: Dept[] = ['wood', 'paint', 'sew', 'wrap', 'mail', 'toy'];
/** A bench finder for stations of one department. */
export const benchFor = (dept: Dept) => (w: World, rng: RNG) => benchAt(w, rng, dept);

/** A landmark of this bay, typed. */
export const spotOf = (w: World, kind: string): Spot | undefined => w.places[kind] as Spot | undefined;

// ---- Batch: many static boxes, one draw call -------------------------------------

/** Adds a box: size, colour, base position (y is the bottom), optional turn about y. */
export type Put = (w: number, h: number, d: number, color: number, x: number, y: number, z: number, ry?: number) => void;

/**
 * Collects boxes with per-vertex colour and merges them into a single mesh.
 * A bench, its tools and a shelf of toys become one draw call (and one shadow
 * draw) instead of fifty. Use it for anything that never moves.
 */
export class Batch {
  private parts: THREE.BufferGeometry[] = [];
  private c = new THREE.Color();
  readonly put: Put = (w, h, d, color, x, y, z, ry = 0) => {
    const g = boxGeo(w, h, d).clone();
    if (ry) g.rotateY(ry);
    g.translate(x, y + h / 2, z);
    this.c.set(color);
    const n = g.attributes.position.count;
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) col.set([this.c.r, this.c.g, this.c.b], i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.parts.push(g);
  };

  build(parent: THREE.Object3D): THREE.Mesh | null {
    if (!this.parts.length) return null;
    const m = mesh(mergeGeometries(this.parts), vcol, 0, 0, 0, parent);
    this.parts.forEach((p) => p.dispose());
    this.parts = [];
    return m;
  }
}

/**
 * A station's furniture: drawn around its own origin into one merged mesh that
 * stands at (x, z) in the bay's live group. The station owns it, so the engine
 * can grow it in from its centre when elves arrive (and we can sweep it later).
 */
export function furniture(w: World, x: number, z: number, draw: (p: Put, cut: () => void) => void): THREE.Mesh[] {
  // `cut()` ends one piece and starts the next: arriving elves put a station
  // together piece by piece (the director shows one mesh at a time), so each
  // logical item (a stool, a basket, a sawhorse) is its own merged mesh.
  const b = new Batch();
  const out: THREE.Mesh[] = [];
  const cut = () => {
    const m = b.build(w.scene);
    if (m) m.position.set(x, 0, z), out.push(m);
  };
  draw(b.put, cut);
  cut();
  return out;
}

/** Boxes drawn with a Put, merged into one mesh inside a group (cheap to move as one). */
export function solid(draw: (p: Put) => void): THREE.Group {
  const g = new THREE.Group();
  const b = new Batch();
  draw(b.put);
  b.build(g);
  return g;
}

/** A Put that makes real (movable) boxes inside a group. */
export const into =
  (g: THREE.Object3D): Put =>
  (w, h, d, c, x, y, z, ry = 0) => {
    box(w, h, d, c, x, y, z, g).rotation.y = ry;
  };

/** A local frame: draw in coordinates around (ox, oz) turned by ry, like a group without one. */
export const frame =
  (p: Put, ox: number, oz: number, ry = 0): Put =>
  (w, h, d, c, x, y, z, r = 0) => {
    const cs = Math.cos(ry);
    const sn = Math.sin(ry);
    p(w, h, d, c, ox + x * cs + z * sn, y, oz - x * sn + z * cs, r + ry);
  };

// ---- Palettes ------------------------------------------------------------------------

export const WOODS = [0x8a5a34, 0x9a6a3e, 0x7a4a2c, 0xa87a48, 0x6a4028, 0x8f6440];
export const TOY_COLS = [0xd8433a, 0x2f8fd0, 0xf2c23a, 0x3fa05a, 0xe87aa8, 0x8a5ac8, 0xf08a2a, 0x3ac0b0, 0xf4f0e6];
export const PAPERS = [0xc8343a, 0x2f8a4a, 0x2f5fb0, 0xe8c040, 0xf0f0f4, 0x9a3a8a, 0xe8789a, 0x3aa0a0];
export const RIBBONS = [0xf2d04a, 0xf4f4f8, 0xd83a3a, 0x3a9a5a, 0x5ab0e8];
export const GREY = 0xb8b4ac; // unpainted wood
const TUNICS = [0x2f7a4a, 0x3f8f52, 0x2a6a5a, 0xb83a3a, 0x9a2f3f, 0xd9a23a, 0x35477d, 0x6a4a86, 0x4f8a3a, 0xc8603a];
const APRONS = [0xe8dcc0, 0x8a5a3a, 0xc9b28a, 0xf2efe6, 0x6a4a3a, 0x9fb0b8, 0xd8c8a8];
const LEGS = [0xd8d0c0, 0xb83a3a, 0x2f7a4a, 0xf2efe6, 0x35477d];

/** An elf with a seeded tunic, hat, leggings and (usually) a work apron. */
export function elf(rng: RNG, apron = rng.chance(0.65)): Figure {
  const coat = rng.pick(TUNICS);
  const f = makeElf(rng, {
    coat,
    hat: rng.pick(TUNICS.filter((c) => c !== coat)),
    legs: rng.pick(LEGS),
    apron: apron ? rng.pick(APRONS) : undefined,
    scale: rng.range(0.8, 0.88), // bigger than makeElf's default: they must read from above, at a glance
    detail: true, // the workshop is seen from close by: faces, buckles, curled shoes, bells
  });
  return canLeave(f, 'wood'); // when the crowd thins, they walk off with wooden footsteps
}

/** Attach something to a hand: arms swing from the shoulder, the hand is ~0.75 below. */
export function hold(arm: THREE.Object3D, obj: THREE.Object3D, y = -0.75, z = 0.12): THREE.Object3D {
  obj.position.set(0, y, z);
  arm.add(obj);
  return obj;
}

/** A tool as a small group (handle + head), sized for an elf's hand (elves are scaled ~0.6). */
/**
 * A tool for an elf's hand, much bigger than life (pixel-art exaggeration: it
 * must read from across the room) and in bright colours against the wood.
 */
export function tool(kind: 'hammer' | 'brush' | 'saw' | 'quill' | 'broom' | 'needle' | 'magnifier' | 'mallet', color = 0xd84a3a): THREE.Group {
  return solid((p) => {
    if (kind === 'hammer') p(0.16, 0.16, 0.9, 0xc83a2a, 0, -0.08, 0.3), p(0.6, 0.3, 0.3, 0xd8dce4, 0, -0.15, 0.78);
    if (kind === 'mallet') p(0.16, 0.16, 0.8, 0x7a4a2c, 0, -0.08, 0.3), p(0.6, 0.4, 0.4, 0xe8b860, 0, -0.2, 0.75);
    if (kind === 'brush') p(0.14, 0.14, 0.8, 0xf2d04a, 0, -0.07, 0.3), p(0.26, 0.26, 0.34, color, 0, -0.13, 0.8);
    if (kind === 'saw') p(0.08, 0.55, 1.5, 0xe8ecf4, 0, -0.45, 0.85), p(0.22, 0.34, 0.34, 0xc83a2a, 0, -0.17, 0.08);
    if (kind === 'quill') p(0.1, 0.9, 0.2, 0xf8f8f4, 0, -0.1, 0.12), p(0.06, 0.06, 0.14, 0x2a2430, 0, -0.2, 0.12);
    if (kind === 'needle') p(0.08, 0.08, 0.5, 0xe8ecf4, 0, 0, 0.25), p(0.04, 0.5, 0.04, color, 0, -0.5, 0.45);
    if (kind === 'broom') p(0.1, 2.2, 0.1, 0x9a6a3e, 0, -1.6, 0.3), p(0.6, 0.5, 0.25, 0xd8b860, 0, -2.05, 0.3);
    if (kind === 'magnifier') {
      // A huge magnifying glass: a gold ring round a pale-blue lens.
      p(0.14, 0.14, 0.6, 0x7a4a2c, 0, -0.07, 0.3);
      p(0.9, 0.12, 0.9, 0xf2c23a, 0, -0.06, 1.0), p(0.66, 0.14, 0.66, 0xbfe4f8, 0, -0.07, 1.0);
    }
  });
}

/**
 * A big, readable hammer blow: the arm comes up slowly over the head and down
 * fast. `u` runs 0..1 per blow; returns the arm angle (about -3 is straight up)
 * and true on the frame-window where it strikes.
 */
export function blow(u: number): number {
  const k = u < 0.7 ? u / 0.7 : 1 - (u - 0.7) / 0.3; // up slowly, down fast
  return -0.5 - 2.5 * Math.sin((k * Math.PI) / 2);
}

// ---- Toys --------------------------------------------------------------------------
// Each toy is drawn with a Put around its own base, about 0.8 units across
// (6 screen pixels: smaller and it turns into a single dot). `c` is a seeded
// pair of colours; pass GREY twice for the unpainted version.

export type ToyKind =
  | 'horse' | 'train' | 'drum' | 'bear' | 'boat' | 'blocks' | 'duck' | 'doll' | 'robot' | 'ball' | 'jack'
  | 'puppet' | 'globe' | 'kite' | 'plane' | 'soldier' | 'xylo';
export const TOY_KINDS: ToyKind[] = [
  'horse', 'train', 'drum', 'bear', 'boat', 'blocks', 'duck', 'doll', 'robot', 'ball', 'jack',
  'puppet', 'globe', 'kite', 'plane', 'soldier', 'xylo',
];

export function toy(p: Put, kind: ToyKind, a: number, b: number, ox = 0, oy = 0, oz = 0, s = 1): void {
  const q: Put = (w, h, d, c, x, y, z, r) => p(w * s, h * s, d * s, c, ox + x * s, oy + y * s, oz + z * s, r);
  switch (kind) {
    case 'horse':
      q(0.9, 0.12, 0.3, b, 0, 0, 0); // rocker
      q(0.7, 0.32, 0.3, a, 0, 0.32, 0);
      q(0.24, 0.42, 0.24, a, 0.36, 0.5, 0);
      q(0.12, 0.3, 0.1, b, 0.26, 0.62, 0); // mane
      q(0.1, 0.2, 0.1, b, -0.4, 0.42, 0);
      q(0.12, 0.22, 0.24, a, -0.24, 0.1, 0);
      q(0.12, 0.22, 0.24, a, 0.24, 0.1, 0);
      break;
    case 'train':
      q(0.9, 0.16, 0.4, 0x2a2a30, 0, 0.08, 0);
      q(0.5, 0.34, 0.36, a, 0.15, 0.24, 0);
      q(0.36, 0.5, 0.4, b, -0.25, 0.24, 0);
      q(0.12, 0.24, 0.12, 0x2a2a30, 0.3, 0.58, 0);
      q(0.2, 0.2, 0.46, 0xd84a3a, 0.28, 0, 0), q(0.2, 0.2, 0.46, 0xd84a3a, -0.25, 0, 0);
      break;
    case 'drum':
      q(0.7, 0.5, 0.7, a, 0, 0, 0);
      q(0.74, 0.08, 0.74, 0xf2d04a, 0, 0, 0), q(0.74, 0.08, 0.74, 0xf2d04a, 0, 0.44, 0);
      q(0.6, 0.04, 0.6, 0xf4f0e6, 0, 0.5, 0);
      break;
    case 'bear':
      q(0.5, 0.44, 0.4, a, 0, 0, 0);
      q(0.4, 0.36, 0.36, a, 0, 0.44, 0);
      q(0.14, 0.12, 0.1, a, -0.16, 0.8, 0), q(0.14, 0.12, 0.1, a, 0.16, 0.8, 0);
      q(0.16, 0.12, 0.08, b, 0, 0.52, 0.18);
      q(0.14, 0.3, 0.14, a, -0.3, 0.12, 0.06), q(0.14, 0.3, 0.14, a, 0.3, 0.12, 0.06);
      break;
    case 'boat':
      q(0.9, 0.24, 0.4, a, 0, 0, 0);
      q(0.6, 0.1, 0.3, b, 0, 0.24, 0);
      q(0.06, 0.7, 0.06, 0x7a4a2c, 0, 0.3, 0);
      q(0.36, 0.44, 0.04, 0xf4f0e6, 0.18, 0.46, 0);
      break;
    case 'blocks':
      q(0.4, 0.4, 0.4, a, -0.2, 0, 0), q(0.4, 0.4, 0.4, b, 0.22, 0, 0.04);
      q(0.4, 0.4, 0.4, 0xf2c23a, 0, 0.4, 0, 0.3);
      break;
    case 'duck':
      q(0.6, 0.34, 0.36, a, 0, 0.1, 0);
      q(0.28, 0.3, 0.28, a, 0.22, 0.4, 0);
      q(0.16, 0.08, 0.14, 0xf08a2a, 0.42, 0.5, 0);
      q(0.16, 0.16, 0.44, b, 0, 0, 0);
      break;
    case 'doll':
      q(0.5, 0.5, 0.44, a, 0, 0, 0);
      q(0.3, 0.24, 0.3, b, 0, 0.5, 0);
      q(0.3, 0.3, 0.3, 0xf0c8a0, 0, 0.72, 0);
      q(0.36, 0.12, 0.36, 0x8a3a1e, 0, 1.0, 0);
      break;
    case 'robot':
      q(0.5, 0.5, 0.36, a, 0, 0.24, 0);
      q(0.36, 0.3, 0.3, b, 0, 0.74, 0);
      q(0.14, 0.24, 0.14, b, -0.14, 0, 0), q(0.14, 0.24, 0.14, b, 0.14, 0, 0);
      q(0.04, 0.16, 0.04, 0xf2d04a, 0, 1.04, 0);
      break;
    case 'ball':
      q(0.56, 0.56, 0.56, a, 0, 0, 0);
      q(0.6, 0.16, 0.6, b, 0, 0.2, 0);
      break;
    case 'jack':
      q(0.6, 0.56, 0.6, a, 0, 0, 0);
      q(0.64, 0.06, 0.64, b, 0, 0.56, 0);
      q(0.28, 0.28, 0.28, 0xf0c8a0, 0, 0.62, 0);
      break;
    case 'puppet':
      // A marionette on its cross bar: strings down to a little figure.
      q(0.7, 0.06, 0.1, 0x8a5a34, 0, 1.0, 0), q(0.1, 0.06, 0.5, 0x8a5a34, 0, 1.0, 0);
      q(0.02, 0.3, 0.02, 0xe8e0d0, -0.2, 0.7, 0), q(0.02, 0.3, 0.02, 0xe8e0d0, 0.2, 0.7, 0);
      q(0.3, 0.34, 0.2, a, 0, 0.16, 0);
      q(0.22, 0.2, 0.2, 0xf0c8a0, 0, 0.5, 0);
      q(0.26, 0.1, 0.24, b, 0, 0.68, 0);
      q(0.1, 0.16, 0.1, a, -0.1, 0, 0), q(0.1, 0.16, 0.1, a, 0.1, 0, 0);
      break;
    case 'globe':
      // A snow globe: a wooden base, a pale dome, a tiny tree and house inside.
      q(0.56, 0.16, 0.56, b, 0, 0, 0);
      q(0.5, 0.5, 0.5, 0xd8ecf4, 0, 0.16, 0);
      q(0.14, 0.24, 0.14, 0x2f7a4a, -0.08, 0.2, 0);
      q(0.14, 0.12, 0.12, a, 0.1, 0.2, 0.04);
      q(0.36, 0.06, 0.36, 0xf8f8ff, 0, 0.62, 0);
      break;
    case 'kite':
      // A diamond kite leaning on its tail.
      q(0.5, 0.5, 0.04, a, 0, 0.3, 0, 0.0);
      q(0.36, 0.36, 0.05, b, 0, 0.37, 0);
      q(0.04, 0.3, 0.04, 0xe8e0d0, 0, 0, 0);
      q(0.12, 0.08, 0.06, 0xd8433a, 0, 0.08, 0), q(0.12, 0.08, 0.06, 0xf2c23a, 0, 0.18, 0);
      break;
    case 'plane':
      q(0.8, 0.22, 0.24, a, 0, 0.12, 0);
      q(0.24, 0.06, 1.0, b, 0.05, 0.24, 0);
      q(0.1, 0.24, 0.3, b, -0.36, 0.22, 0);
      q(0.04, 0.3, 0.06, 0x3a3434, 0.42, 0.08, 0);
      break;
    case 'soldier':
      q(0.3, 0.3, 0.24, 0x2a2a30, 0, 0, 0);
      q(0.34, 0.36, 0.26, a, 0, 0.3, 0);
      q(0.36, 0.05, 0.28, 0xf2d04a, 0, 0.42, 0);
      q(0.24, 0.22, 0.22, 0xf0c8a0, 0, 0.66, 0);
      q(0.26, 0.34, 0.24, 0x2a2a30, 0, 0.88, 0);
      q(0.06, 0.06, 0.06, 0xf2d04a, 0, 0.96, 0.13);
      break;
    case 'xylo':
      // A xylophone: bars of rainbow colours, longest to shortest.
      q(0.9, 0.08, 0.1, 0x7a4a2c, 0, 0, -0.2), q(0.9, 0.08, 0.1, 0x7a4a2c, 0, 0, 0.2);
      [0xd8433a, 0xf08a2a, 0xf2c23a, 0x3fa05a, 0x2f8fd0, 0x8a5ac8].forEach((c, i) => q(0.12, 0.06, 0.56 - i * 0.05, c, -0.36 + i * 0.145, 0.08, 0));
      break;
  }
}

/**
 * A toy as its own group (for toys that move or change). One merged mesh, so a
 * shelf of moving toys stays cheap; `split` keeps one box per child instead,
 * for toys that are built up piece by piece (see reveal).
 */
export function toyGroup(kind: ToyKind, a: number, b: number, s = 1, split = false): THREE.Group {
  if (!split) return solid((p) => toy(p, kind, a, b, 0, 0, 0, s));
  const g = new THREE.Group();
  toy(into(g), kind, a, b, 0, 0, 0, s);
  return g;
}

/** A wrapped present: box, ribbon cross and a bow. */
export function present(p: Put, w: number, h: number, d: number, paper: number, ribbon: number, x: number, y: number, z: number, r = 0): void {
  const f = frame(p, x, z, r);
  f(w, h, d, paper, 0, y, 0);
  f(w + 0.04, h + 0.02, 0.12, ribbon, 0, y, 0);
  f(0.12, h + 0.02, d + 0.04, ribbon, 0, y, 0);
  f(0.3, 0.14, 0.14, ribbon, -0.08, y + h, 0, 0.6), f(0.3, 0.14, 0.14, ribbon, 0.08, y + h, 0, -0.6);
}

// ---- Furniture -----------------------------------------------------------------------

/** A workbench with legs and a stretcher; top surface at height h. */
export function bench(p: Put, w: number, d: number, h: number, wood: number, x = 0, z = 0): void {
  p(w, 0.14, d, wood, x, h - 0.14, z);
  const lx = w / 2 - 0.14;
  const lz = d / 2 - 0.12;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) p(0.14, h - 0.14, 0.14, 0x5a3a24, x + sx * lx, 0, z + sz * lz);
  p(w - 0.3, 0.1, 0.1, 0x5a3a24, x, 0.2, z);
}

export function stool(p: Put, x: number, z: number, wood: number, h = 0.42): void {
  p(0.5, 0.1, 0.5, wood, x, h - 0.1, z);
  p(0.1, h - 0.1, 0.1, 0x5a3a24, x - 0.16, 0, z - 0.16), p(0.1, h - 0.1, 0.1, 0x5a3a24, x + 0.16, 0, z + 0.16);
  p(0.1, h - 0.1, 0.1, 0x5a3a24, x + 0.16, 0, z - 0.16), p(0.1, h - 0.1, 0.1, 0x5a3a24, x - 0.16, 0, z + 0.16);
}

/** An open crate (slatted sides). */
export function crate(p: Put, x: number, z: number, wood: number, s = 1, r = 0): void {
  const f = frame(p, x, z, r);
  f(1.1 * s, 0.1, 1.1 * s, wood, 0, 0, 0);
  for (const y of [0.1, 0.42]) {
    f(1.1 * s, 0.22, 0.1, wood, 0, y * s, 0.5 * s), f(1.1 * s, 0.22, 0.1, wood, 0, y * s, -0.5 * s);
    f(0.1, 0.22, 1.1 * s, wood, 0.5 * s, y * s, 0), f(0.1, 0.22, 1.1 * s, wood, -0.5 * s, y * s, 0);
  }
}

// ---- Crew: elves that look up when Santa passes ------------------------------------

/** Shortest signed turn from angle a to angle b. */
export const turn = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a));

/**
 * The elves of one station. Call `attend()` first thing in update: while
 * Santa stands nearby it turns every elf toward him (one waves) and returns
 * true, so the station simply skips its work for those seconds. Progress
 * resumes exactly where it stopped.
 */
export class Crew {
  readonly figs: { f: Figure; base: number }[] = [];
  private look = 0;
  private last = { x: 0, z: 0 };
  /** r: the station's radius (Santa stands just outside it); 0 for wanderers. */
  constructor(readonly w: World, public x: number, public z: number, r = 2) {
    if (r > 0) bayOf(w).stations.push({ x, z, r });
  }

  /** A standing (or sitting) elf at a fixed spot facing `heading` (0 = toward the viewer). */
  add(f: Figure, x: number, z: number, heading: number, y = 0): Figure {
    this.w.scene.add(f.group);
    this.w.cam.place(f.group, x, z, y);
    f.group.rotation.y = heading;
    this.figs.push({ f, base: heading });
    return f;
  }

  /** A walking elf: its heading belongs to its Walker, we only borrow it. */
  walker(k: Walker): Walker {
    this.figs.push({ f: k.fig, base: NaN });
    return k;
  }

  /** The visitors this crew belongs to (Santa's own crew doesn't look up at Santa). */
  readonly own: Visitor[] = [];
  private treat: THREE.Object3D | null = null;
  private treated = false;
  private eat = 0;

  attend(dt: number, t: number): boolean {
    let v: Visitor | null = null;
    for (const s of bayOf(this.w).shop.santas)
      if (!this.own.includes(s) && this.w.shared.t - s.t < 0.3 && Math.hypot(s.x - this.x, s.z - this.z) < 5) v = s;
    const near = !!v;
    const s = v ?? this.last;
    this.last.x = s.x;
    this.last.z = s.z;
    const was = this.look;
    this.look = clamp(this.look + (near ? dt * 1.6 : -dt * 1.6), 0, 1);
    // A cookie from Mrs. Claus's tray: the first elf reaches for it, holds it
    // through the visit and nibbles it away afterwards.
    if (this.treat && this.eat > 0 && (this.eat -= dt) <= 0) this.treat.visible = false;
    if (this.look <= 0) {
      this.treated = false;
      return false;
    }
    const k = smoothstep(0, 1, this.look);
    const reach = near && v?.tray && !this.treated && this.look > 0.8;
    if (reach && this.figs.length && v!.tray!.take()) {
      this.treated = true;
      const arm = this.figs[0].f.armR;
      if (!this.treat) {
        this.treat = new THREE.Group();
        box(0.22, 0.06, 0.22, 0xc8904a, 0, 0, 0, this.treat);
        box(0.08, 0.03, 0.08, 0x5a3424, 0.04, 0.06, 0.02, this.treat);
        hold(arm, this.treat, -0.78, 0.18);
      }
      this.treat.visible = true;
      this.eat = 14;
    }
    this.figs.forEach((e, i) => {
      const g = e.f.group;
      if (was === 0) e.base = g.rotation.y; // remember the work pose to turn back to
      const to = Math.atan2(s.x - g.position.x, s.z - g.position.z);
      g.rotation.y = e.base + turn(e.base, to) * k;
      if (near) {
        if (i === 0 && this.treat?.visible) arms(e.f, 0.1, -1.4 + Math.max(0, Math.sin(t * 2.5)) * -0.5); // nibbling
        else arms(e.f, 0.1, i === 0 ? -2.5 + Math.sin(t * 7) * 0.35 : 0.1);
      }
    });
    return true;
  }
}

/** Moves something along a little arc from a to b: lifted, carried, set down. Never conjured. */
export class Hop {
  u = -1;
  readonly a = new THREE.Vector3();
  readonly b = new THREE.Vector3();
  constructor(public obj: THREE.Object3D, public dur = 0.8, public h = 0.7) {}
  get busy(): boolean {
    return this.u >= 0;
  }
  start(a: THREE.Vector3Like, b: THREE.Vector3Like, dur = this.dur): void {
    this.a.copy(a);
    this.b.copy(b);
    this.dur = dur;
    this.u = 0;
    this.obj.visible = true;
    this.obj.position.copy(this.a);
  }
  /** Advance; true on the frame it lands. */
  update(dt: number): boolean {
    if (this.u < 0) return false;
    this.u = Math.min(1, this.u + dt / this.dur);
    const e = this.u * this.u * (3 - 2 * this.u);
    this.obj.position.lerpVectors(this.a, this.b, e);
    this.obj.position.y += Math.sin(this.u * Math.PI) * this.h;
    if (this.u < 1) return false;
    this.u = -1;
    return true;
  }
}

/**
 * Short straight walks for a standing station figure (to the sack behind the
 * bench and back): no steering, just stepping and turning. Returns true on arrival.
 */
export function stepTo(w: World, f: Figure, pos: { x: number; z: number }, tx: number, tz: number, dt: number, speed = 1.3): boolean {
  const dx = tx - pos.x;
  const dz = tz - pos.z;
  const d = Math.hypot(dx, dz);
  if (d < 0.05) {
    stride(f, 0);
    return true;
  }
  const s = Math.min(d, speed * dt);
  pos.x += (dx / d) * s;
  pos.z += (dz / d) * s;
  stride(f, Math.sin(w.shared.t * 9) * 0.5);
  f.group.rotation.y = Math.atan2(dx, dz);
  w.cam.place(f.group, pos.x, pos.z);
  return false;
}


const stalls = new WeakMap<Walker, { tx: number; tz: number; best: number; t: number }>();
/**
 * Step a Walker toward its target; true once it is there. Steering keeps
 * walkers out of other stations' circles, so a target beside furniture may
 * never be reached exactly: within `near` counts, and so does making no
 * progress for two seconds (it stops where it is, which looks natural).
 */
export function walkTo(k: Walker, dt: number, near = 1.2): boolean {
  if (!k.update(dt)) return true;
  const d = Math.hypot(k.tx - k.x, k.tz - k.z);
  let s = stalls.get(k);
  if (!s || s.tx !== k.tx || s.tz !== k.tz) stalls.set(k, (s = { tx: k.tx, tz: k.tz, best: d, t: 0 }));
  if (d < s.best - 0.2) (s.best = d), (s.t = 0);
  else s.t += dt;
  if (d > near && s.t < 2) return false;
  stride(k.fig, 0);
  k.goTo(k.x, k.z);
  return true;
}

/** Show the first n children of a group (progress you can see: pieces appear one by one). */
export function reveal(g: THREE.Object3D, n: number): void {
  g.children.forEach((ch, i) => (ch.visible = i < n));
}

/** Calls `fn` each time `phase` passes a whole number of `every` (beats of a working loop). */
export class Beat {
  private last = 0;
  constructor(private every = 1) {}
  hit(phase: number): boolean {
    const n = Math.floor(phase / this.every);
    if (n === this.last) return false;
    this.last = n;
    return true;
  }
}

// ---- Bay fixtures Mrs. Claus uses (built by bay.ts, kept in world.places as Spot.data) ----

/** The rocking chair by the fire. `rock` is how hard it rocks (a sitter sets it; it settles by itself). */
export interface Rocker {
  chair: THREE.Group;
  x: number;
  z: number;
  /** Heading of someone sitting in it. */
  face: number;
  rock: number;
}

/** Mrs. Claus's kitchen corner. Positions are standing spots in front of each thing. */
export interface Kitchen {
  /** Cookies cooling on the rack: shown count is the Spot's n. */
  rack: THREE.Group;
  oven: { x: number; z: number };
  cool: { x: number; z: number };
  stove: { x: number; z: number };
  /** 0..1: the oven door open (its mouth glows brighter). */
  open: number;
  /** 0..1: the cocoa pot steaming. */
  steam: number;
}

/** Mrs. Claus, close-up and ready to walk off with wooden footsteps. */
export function mrsClaus(rng: RNG): Figure {
  return canLeave(makeMrsClaus(rng, { detail: true }), 'wood');
}

/**
 * The proud moment: a finished thing is lifted up over the elf's head and held
 * there a beat (arms high, a little bounce) so you can see what was made, then
 * carried off to `dest`. Call update() every frame while busy.
 */
export class ShowOff {
  private stage = 0; // 0 idle, 1 lifting, 2 holding up, 3 carrying away
  private clock = 0;
  private readonly hop: Hop;
  private readonly dest = new THREE.Vector3();
  private done?: () => void;
  private baseY = 0;
  constructor(readonly fig: Figure, obj: THREE.Object3D, readonly hold = 1.4) {
    this.hop = new Hop(obj, 0.6, 0.3);
  }
  get busy(): boolean {
    return this.stage > 0;
  }
  start(obj: THREE.Object3D, dest: THREE.Vector3Like, done?: () => void): void {
    const g = this.fig.group;
    const top = g.position.clone();
    top.x += Math.sin(g.rotation.y) * 0.25;
    top.z += Math.cos(g.rotation.y) * 0.25;
    this.baseY = g.position.y;
    top.y = g.scale.y * 2.25 + this.baseY;
    this.hop.obj = obj;
    this.hop.h = 0.3;
    this.hop.start(obj.position, top, 0.6);
    this.dest.copy(dest);
    this.done = done;
    this.stage = 1;
    this.clock = 0;
  }
  update(dt: number, t: number): void {
    const f = this.fig;
    this.clock += dt;
    if (this.stage === 1) {
      arms(f, -1.4 - this.clock * 2.4);
      if (this.hop.update(dt)) (this.stage = 2), (this.clock = 0);
    } else if (this.stage === 2) {
      // Arms straight up, a little hop of pride.
      arms(f, -2.95 + Math.sin(t * 8) * 0.08);
      f.torso.rotation.x = -0.12;
      f.group.position.y = this.baseY + Math.max(0, Math.sin(this.clock * 7)) * 0.06;
      this.hop.obj.position.y = f.group.scale.y * 2.25 + f.group.position.y;
      if (this.clock > this.hold) {
        f.group.position.y = this.baseY;
        f.torso.rotation.x = 0;
        this.hop.h = 0.8;
        this.hop.start(this.hop.obj.position, this.dest, 0.9);
        this.stage = 3;
      }
    } else if (this.stage === 3) {
      arms(f, -1.3);
      if (this.hop.update(dt)) {
        this.stage = 0;
        arms(f, 0);
        this.done?.();
      }
    }
  }
}
