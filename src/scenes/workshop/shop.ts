// The workshop's shared toolkit. Everything here is scene-local (the engine
// stays generic): a per-World "Shop" that stations use to find landmarks and
// Santa, a Batch that merges static boxes into one mesh, an elf maker with
// varied tunics and aprons, a small library of toys, and the Crew helper that
// makes elves pause and look up when Santa walks by.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RNG, clamp, smoothstep } from '../../engine/rng';
import { box, boxGeo, mesh, vcol } from '../../engine/kit';
import { makeElf, canLeave, arms, stride, Figure, Walker } from '../../engine/actors';
import type { World, Place, Shared, Activity, Obstacle } from '../../engine/world';
import type { Chunk } from '../../engine/chunks';

// ---- Shop and Bay: what the hall shares, and what one bay holds -----------------------

/** A landmark in a bay (stored in world.places): a hearth, the present pile, a shelf... */
export type Spot = Place & {
  /** Free to use per kind (hearth: fire boost 0..1; pile: presents shown). */
  n: number;
  data?: unknown;
};

/** One loaded bay (a chunk of the endless hall) as its stations see it. */
export interface Bay {
  c: Chunk;
  shop: Shop;
  /** z of the inside face of this bay's far wall. */
  wallZ: number;
  /** A glow material, shared within this bay (Glows.add makes one per call). */
  glow(hex: number, day?: number, blink?: [number, number]): THREE.MeshBasicMaterial;
  /** Workbench places (centres) laid out by the floor plan; bench stations come to these. */
  benches: { x: number; z: number }[];
  /** Where the stations are (centre and radius), so Santa can visit them. */
  stations: { x: number; z: number; r: number }[];
  /** Sawdust patches stations ask for; painted on the floor after they spawn. */
  dust: { x: number; z: number; r: number }[];
  /** Register a landmark in the bay's places. */
  spot(kind: string, x: number, z: number, r?: number): Spot;
}

/** Scene-wide: Santa's whereabouts, so elves in any bay can look up as he passes. */
export class Shop {
  /** Every Santa reports here each frame; stale entries (unloaded bays) are ignored. */
  readonly santas: { x: number; z: number; t: number }[] = [];
  constructor(readonly shared: Shared) {}

  santaNear(x: number, z: number, r: number): { x: number; z: number } | null {
    for (const s of this.santas) if (this.shared.t - s.t < 0.3 && Math.hypot(s.x - x, s.z - z) < r) return s;
    return null;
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
export function benchAt(w: World, rng: RNG): { x: number; z: number } | null {
  const list = bayOf(w).benches;
  const k = rng.int(0, list.length - 1);
  for (let i = 0; i < list.length; i++) {
    const s = list[(k + i) % list.length];
    if (w.isFree(s.x, s.z, 0.9)) return s;
  }
  return null;
}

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
export function furniture(w: World, x: number, z: number, draw: (p: Put) => void): THREE.Mesh | null {
  const b = new Batch();
  draw(b.put);
  const m = b.build(w.scene);
  m?.position.set(x, 0, z);
  return m;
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
    scale: rng.range(0.66, 0.76), // a touch bigger than makeElf's default: they must read from above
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
export function tool(kind: 'hammer' | 'brush' | 'saw' | 'quill' | 'broom' | 'needle', color = 0xd84a3a): THREE.Group {
  const g = new THREE.Group();
  const p = into(g);
  if (kind === 'hammer') p(0.12, 0.12, 0.6, 0x7a4a2c, 0, -0.06, 0.2), p(0.36, 0.2, 0.2, 0x5a5a66, 0, -0.1, 0.48);
  if (kind === 'brush') p(0.1, 0.1, 0.55, 0xe8d0a0, 0, -0.05, 0.2), p(0.16, 0.16, 0.2, color, 0, -0.08, 0.5);
  if (kind === 'saw') p(0.06, 0.4, 1.0, 0xc8ccd4, 0, -0.32, 0.5), p(0.16, 0.24, 0.24, 0x7a4a2c, 0, -0.12, 0.04);
  if (kind === 'quill') p(0.06, 0.6, 0.12, 0xf4f4f0, 0, -0.1, 0.12);
  if (kind === 'needle') p(0.05, 0.05, 0.3, 0xd8dce4, 0, 0, 0.15);
  if (kind === 'broom') p(0.1, 2.2, 0.1, 0x9a6a3e, 0, -1.6, 0.3), p(0.6, 0.5, 0.25, 0xd8b860, 0, -2.05, 0.3);
  return g;
}

// ---- Toys --------------------------------------------------------------------------
// Each toy is drawn with a Put around its own base, about 0.8 units across
// (6 screen pixels: smaller and it turns into a single dot). `c` is a seeded
// pair of colours; pass GREY twice for the unpainted version.

export type ToyKind = 'horse' | 'train' | 'drum' | 'bear' | 'boat' | 'blocks' | 'duck' | 'doll' | 'robot' | 'ball' | 'jack';
export const TOY_KINDS: ToyKind[] = ['horse', 'train', 'drum', 'bear', 'boat', 'blocks', 'duck', 'doll', 'robot', 'ball', 'jack'];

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
  }
}

/** A toy as its own group (for toys that move or change). */
export function toyGroup(kind: ToyKind, a: number, b: number, s = 1): THREE.Group {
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

  attend(dt: number, t: number): boolean {
    const s = bayOf(this.w).shop.santaNear(this.x, this.z, 5) ?? this.last;
    const near = s !== this.last;
    this.last.x = s.x;
    this.last.z = s.z;
    const was = this.look;
    this.look = clamp(this.look + (near ? dt * 1.6 : -dt * 1.6), 0, 1);
    if (this.look <= 0) return false;
    const k = smoothstep(0, 1, this.look);
    this.figs.forEach((e, i) => {
      const g = e.f.group;
      if (was === 0) e.base = g.rotation.y; // remember the work pose to turn back to
      const to = Math.atan2(s.x - g.position.x, s.z - g.position.z);
      g.rotation.y = e.base + turn(e.base, to) * k;
      if (near) arms(e.f, 0.1, i === 0 ? -2.5 + Math.sin(t * 7) * 0.35 : 0.1);
    });
    return true;
  }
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
