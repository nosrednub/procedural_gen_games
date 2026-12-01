// Characters, movement, and the activity system that brings scenes to life.
//
// A figure is a handful of boxes: at ~19 screen pixels tall that is all the
// detail that survives, and real geometry casts real shadows.
import * as THREE from 'three';
import { RNG, lerp, hash3 } from './rng';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { box, boxGeo, lam, mesh, vcol } from './kit';
import type { World, Obstacle, Sfx } from './world';

export const COATS = [0xc2453f, 0x2f7f86, 0xd9a23a, 0x7c4a86, 0x35477d, 0x3f7a4a, 0xd96a8a, 0xe0e0e8, 0x8a5a3a];
export const SKINS = [0xf0c8a0, 0xc68f65, 0x8d5a3b, 0xe8b48c, 0xf5d6b8];
export const TROUSERS = [0x2c2f44, 0x3a2f3a, 0x253046, 0x4a3a2a];
export const HAIR = [0x2a1e1a, 0x5a3a22, 0xc89a50, 0x8a3a1e, 0xd8d0c0];

export type HatStyle = 'beanie' | 'bobble' | 'pointy' | 'santa' | 'cap' | 'hair' | 'hood';

export interface FigureOpts {
  coat?: number;
  hat?: number;
  hatStyle?: HatStyle;
  skin?: number;
  legs?: number;
  /** 1 = adult, ~0.7 = child, ~0.6 = elf. */
  scale?: number;
  /** Elf ears. */
  ears?: boolean;
  /** Wider body and white beard (Santa, grandparents). */
  round?: boolean;
  beard?: number;
  scarf?: number | null;
  /** Wraps the coat colour in an apron (workshop). */
  apron?: number;
  /**
   * Close-up detail (opt-in, for scenes seen from near: the workshop). Adds
   * eyes, cheeks, a nose, hair, belt and buckle or an apron with a pocket,
   * cuffs, hands, shoes, hat band and bell... Each body part is merged into
   * one vertex-coloured mesh, so a detailed figure is 5 draw calls (fewer
   * than the plain one). Without it nothing changes, random draws included.
   */
  detail?: boolean;
  /** Detail: stocking stripe colour (null = plain; default: elves sometimes). */
  stripes?: number | null;
  /** Detail: spectacles frame colour (null = none; default: now and then). */
  glasses?: number | null;
  /** Detail: freckles on the cheeks. */
  freckles?: boolean;
  /** Detail: hair colour (fringe and sides under the hat). */
  hairColor?: number;
  /** Detail: shoe style; 'curl' = elf shoes with curled pointy toes. */
  shoes?: 'curl' | 'boot' | 'shoe';
  shoeColor?: number;
  /** Detail: hand colour (skin by default; mittens otherwise). */
  hands?: number;
  /** Detail: trim colour for cuffs and hat band (fur white on Santa). */
  trim?: number;
  /** Detail: extra boxes merged into the figure's parts (see DetailPut). */
  decorate?: (put: DetailPut) => void;
}

/**
 * A body part of a figure. Boxes are given in that part's own frame (y = base
 * of the box). 'head' is in the torso's frame too; torso boxes from y = 0.98 up
 * count as head. The head is tilted back a little so the face reads from above.
 */
export type FigurePart = 'torso' | 'head' | 'legL' | 'legR' | 'armL' | 'armR';
export type DetailPut = (part: FigurePart, w: number, h: number, d: number, color: number, x: number, y: number, z: number) => void;

const tint = (hex: number, k: number) => new THREE.Color(hex).multiplyScalar(k).getHex();

/** Collects coloured boxes per body part, then merges each part into one mesh. */
class PartBoxes {
  private lists: Record<FigurePart, THREE.BufferGeometry[]> = { torso: [], head: [], legL: [], legR: [], armL: [], armR: [] };
  constructor(private tilt = 0, private headScale = 1) {}
  private c = new THREE.Color();
  readonly put: DetailPut = (part, w, h, d, color, x, y, z) => {
    const g = boxGeo(w, h, d).clone();
    g.deleteAttribute('uv');
    g.translate(x, y + h / 2, z);
    this.c.set(color);
    const n = g.attributes.position.count;
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) col.set([this.c.r, this.c.g, this.c.b], i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.lists[part === 'torso' && y >= 0.98 ? 'head' : part].push(g);
  };
  build(part: FigurePart, parent: THREE.Object3D): void {
    if (part === 'torso') {
      // The head: scaled and tilted back about the neck, then merged with the body.
      const m = new THREE.Matrix4().makeTranslation(0, 1.0, 0).multiply(new THREE.Matrix4().makeRotationX(-this.tilt)).multiply(new THREE.Matrix4().makeScale(this.headScale, this.headScale, this.headScale)).multiply(new THREE.Matrix4().makeTranslation(0, -1.0, 0));
      for (const g of this.lists.head) this.lists.torso.push(g.applyMatrix4(m));
      this.lists.head = [];
    }
    const list = this.lists[part];
    if (!list.length) return;
    mesh(mergeGeometries(list), vcol, 0, 0, 0, parent);
    list.forEach((g) => g.dispose());
    this.lists[part] = [];
  }
}

/** The close-up figure: same rig and proportions as makeFigure, with detail boxes merged per part. */
function detailedFigure(rng: RNG, o: FigureOpts, coat: number, hat: number, skin: number, legs: number, s: HatStyle, hairPick: number | undefined): Figure {
  const group = new THREE.Group();
  const wide = o.round ? 1.3 : 1;
  const elf = !!o.ears;
  // Variety: all drawn here, after the plain figure's own draws.
  const hair = o.hairColor ?? hairPick ?? rng.pick(HAIR);
  const stripes = o.stripes !== undefined ? o.stripes : elf && rng.chance(0.45) ? rng.pick([0xf2efe6, 0xc83a3a, 0x2f7a4a, 0xf2d04a]) : null;
  const glasses = o.glasses !== undefined ? o.glasses : rng.chance(elf ? 0.15 : 0.2) ? rng.pick([0x3a2a20, 0xc8a040, 0x6a6a70]) : null;
  const freckles = o.freckles ?? (elf && rng.chance(0.3));
  const shoes = o.shoes ?? (elf ? 'curl' : o.round ? 'boot' : 'shoe');
  const shoeCol = o.shoeColor ?? (elf ? rng.pick([0x5a3a24, 0x2f6a3a, 0xa8302c, 0x3a2a24]) : 0x2a2224);
  const trim = o.trim ?? (elf ? rng.pick([0xf2efe6, 0xf2d04a, tint(hat, 0.75)]) : tint(coat, 0.75));
  const hands = o.hands ?? (elf && rng.chance(0.25) ? hat : skin);
  const rosy = 0xe8807a;
  const B = new PartBoxes(0.42, elf ? 1.14 : 1.04);
  const P = B.put;

  // Legs: stocking (maybe striped), then shoes.
  for (const part of ['legL', 'legR'] as const) {
    P(part, 0.28, 0.64, 0.3, legs, 0, -0.64, 0);
    if (stripes !== null) for (const y of [-0.52, -0.3, -0.08]) P(part, 0.3, 0.1, 0.32, stripes, 0, y, 0);
    if (shoes === 'boot') {
      P(part, 0.32, 0.36, 0.38, shoeCol, 0, -0.8, 0.03);
      P(part, 0.32, 0.12, 0.2, shoeCol, 0, -0.8, 0.22);
    } else {
      P(part, 0.3, 0.18, 0.42, shoeCol, 0, -0.8, 0.06);
      if (shoes === 'curl') {
        // Pointy toes that curl up, with a little gold bobble at the tip.
        P(part, 0.16, 0.12, 0.16, shoeCol, 0, -0.72, 0.32);
        P(part, 0.1, 0.12, 0.08, shoeCol, 0, -0.62, 0.4);
        P(part, 0.08, 0.08, 0.08, 0xffd24a, 0, -0.52, 0.4);
      }
    }
  }
  // Arms: sleeve, cuff, hand. The hand ends ~0.72 below the shoulder (hold() relies on it).
  for (const part of ['armL', 'armR'] as const) {
    P(part, 0.2, 0.52, 0.24, coat, 0, -0.52, 0);
    P(part, 0.24, 0.1, 0.28, trim, 0, -0.6, 0);
    P(part, 0.18, 0.14, 0.2, hands, 0, -0.72, 0.01);
  }
  // Body.
  const T = (w: number, h: number, d: number, c: number, x: number, y: number, z: number) => P('torso', w, h, d, c, x, y, z);
  const front = 0.23 * wide;
  T(0.72 * wide, 0.95, 0.46 * wide, coat, 0, 0, 0);
  T(0.74 * wide, 0.08, 0.48 * wide, tint(coat, 0.8), 0, 0, 0); // hem
  if (o.apron) {
    const a = o.apron;
    T(0.6 * wide, 0.62, 0.05, a, 0, 0.05, front + 0.01);
    T(0.4 * wide, 0.32, 0.05, a, 0, 0.62, front + 0.01); // bib
    T(0.26, 0.14, 0.04, tint(a, 0.82), 0.06, 0.2, front + 0.04); // pocket
    T(0.04, 0.1, 0.03, 0x8a5a34, 0.12, 0.3, front + 0.06); // a pencil in it
    for (const x of [-0.16, 0.16]) T(0.08, 0.04, 0.46 * wide + 0.04, a, x * wide, 0.94, 0); // straps over the shoulders
    T(0.74 * wide, 0.06, 0.48 * wide, tint(a, 0.85), 0, 0.56, 0); // apron string
  } else {
    T(0.74 * wide, 0.1, 0.48 * wide, 0x2a2224, 0, 0.3, 0); // belt
    T(0.16, 0.14, 0.04, 0xf2c23a, 0, 0.28, front + 0.02); // buckle
    for (const y of [0.52, 0.72]) T(0.07, 0.07, 0.03, elf ? 0xf2c23a : trim, 0, y, front + 0.01); // buttons
  }
  const scarf = o.scarf === undefined ? hat : o.scarf;
  if (scarf !== null) T(0.78 * wide, 0.16, 0.52 * wide, scarf, 0, 0.86, 0);
  else T(0.56, 0.08, 0.5, trim, 0, 0.9, 0); // collar
  // Head and face (front at z = 0.23).
  T(0.46, 0.44, 0.46, skin, 0, 1.0, 0);
  for (const x of [-0.1, 0.1]) {
    if (glasses !== null) T(0.15, 0.13, 0.02, glasses, x, 1.15, 0.235);
    T(0.09, 0.1, 0.03, 0x241814, x, 1.16, 0.24);
    T(0.08, 0.06, 0.02, rosy, x * 1.6, 1.07, 0.234);
    if (freckles) T(0.04, 0.04, 0.02, 0xb07050, x * 1.4, 1.13, 0.236);
  }
  if (glasses !== null) T(0.06, 0.03, 0.02, glasses, 0, 1.22, 0.24);
  T(0.1, 0.1, 0.08, tint(skin, 0.92), 0, 1.08, 0.26); // nose
  if (o.beard !== undefined) {
    P('head', 0.52, 0.36, 0.14, o.beard, 0, 0.86, 0.23);
    T(0.36, 0.08, 0.06, o.beard, 0, 1.03, 0.28); // moustache
    for (const x of [-0.24, 0.24]) T(0.06, 0.24, 0.24, o.beard, x, 1.0, 0.08);
  } else T(0.12, 0.03, 0.02, 0x8a3a3a, 0, 1.03, 0.235); // a small smile
  if (elf) {
    // Pointy ears, rising to a tip.
    for (const sx of [-1, 1]) {
      T(0.1, 0.16, 0.1, skin, sx * 0.28, 1.1, 0);
      T(0.08, 0.12, 0.08, skin, sx * 0.34, 1.22, -0.02);
      T(0.06, 0.1, 0.06, skin, sx * 0.39, 1.32, -0.04);
    }
  } else for (const sx of [-1, 1]) T(0.06, 0.12, 0.1, skin, sx * 0.25, 1.12, 0);
  // Hair peeking out under the hat (the hat covers the top).
  if (s !== 'hood') {
    for (const sx of [-1, 1]) T(0.05, 0.2, 0.3, hair, sx * 0.24, 1.18, -0.06);
    T(0.48, 0.26, 0.06, hair, 0, 1.1, -0.24);
    if (s === 'hair') {
      T(0.5, 0.18, 0.5, hair, 0, 1.38, -0.02);
      for (const x of [-0.1, 0.1]) T(0.12, 0.03, 0.02, tint(hair, 0.8), x, 1.29, 0.236); // eyebrows
    } else T(0.42, 0.06, 0.06, hair, 0, 1.3, 0.22); // fringe
  }
  // Hats.
  if (s === 'hood') T(0.54, 0.5, 0.54, coat, 0, 1.0, -0.04);
  else if (s === 'pointy' || s === 'santa') {
    const band = s === 'santa' ? 0xf2f2f8 : trim;
    T(0.54, 0.12, 0.54, band, 0, 1.34, 0);
    T(0.44, 0.2, 0.44, hat, 0, 1.46, -0.02);
    T(0.32, 0.2, 0.32, hat, 0, 1.64, -0.08);
    T(0.22, 0.18, 0.22, hat, 0, 1.8, -0.18);
    T(0.14, 0.14, 0.14, hat, 0, 1.92, -0.3);
    if (s === 'santa') T(0.2, 0.2, 0.2, 0xf2f2f8, 0, 1.86, -0.42); // pompom
    else {
      T(0.14, 0.14, 0.14, 0xffd24a, 0, 1.84, -0.42); // bell
      T(0.06, 0.04, 0.06, 0x8a6a2a, 0, 1.8, -0.42);
    }
  } else if (s !== 'hair') {
    T(0.52, 0.22, 0.52, hat, 0, 1.36, 0);
    T(0.54, 0.08, 0.54, tint(hat, 0.8), 0, 1.34, 0);
    if (s === 'bobble') T(0.18, 0.16, 0.18, 0xf2f2f8, 0, 1.58, 0);
    if (s === 'cap') T(0.4, 0.06, 0.24, hat, 0, 1.36, 0.3);
  }
  o.decorate?.(P);

  const legL = new THREE.Group();
  const legR = new THREE.Group();
  legL.position.set(-0.18 * wide, 0.8, 0);
  legR.position.set(0.18 * wide, 0.8, 0);
  const torso = new THREE.Group();
  torso.position.y = 0.8;
  const armL = new THREE.Group();
  const armR = new THREE.Group();
  armL.position.set(-0.37 * wide - 0.1, 0.9, 0);
  armR.position.set(0.37 * wide + 0.1, 0.9, 0);
  group.add(legL, legR, torso);
  torso.add(armL, armR);
  B.build('legL', legL);
  B.build('legR', legR);
  B.build('armL', armL);
  B.build('armR', armR);
  B.build('torso', torso);
  group.scale.setScalar(o.scale ?? 1);
  return tagKind(canLeave({ group, legL, legR, armL, armR, torso, handY: 1.05 * (o.scale ?? 1) }), rng, figureKind(o));
}

/** What sort of character a figure is (interact.ts picks reactions by kind). */
function figureKind(o: FigureOpts): string {
  return o.ears ? 'elf' : (o.scale ?? 1) < 0.85 ? 'child' : 'person';
}

/**
 * Tag a character's kind and a stable personality seed. The seed is read from
 * the rng's state without drawing from it, so every scene's random stream (and
 * so every figure's look and every later choice) stays exactly as it was.
 */
export function tagKind<T extends { group: THREE.Object3D }>(f: T, rng: RNG, kind: string): T {
  f.group.userData.kind = kind;
  f.group.userData.pseed = hash3(rng.state, kind.length * 7919 + kind.charCodeAt(0), 0x51ed);
  return f;
}

export interface Figure {
  group: THREE.Group;
  legL: THREE.Object3D;
  legR: THREE.Object3D;
  armL: THREE.Object3D;
  armR: THREE.Object3D;
  /** Pivot at the hips: rotate x to bend forward, set position.y to crouch. */
  torso: THREE.Object3D;
  /** World-space height of the hands at rest, for attaching held items. */
  handY: number;
}

/**
 * Fewer draw calls: merge the plain boxes directly under each body-part pivot
 * into one vertex-coloured mesh (a person goes from ~12 meshes to ~6). Boxes
 * marked `userData.keep` stay separate, for parts activities change later
 * (the scarf a kid gives to a snowman). Anything added after this is untouched.
 */
function mergeParts(...parts: THREE.Object3D[]): void {
  for (const part of parts) {
    const boxes = part.children.filter(
      (c): c is THREE.Mesh => (c as THREE.Mesh).isMesh && !c.userData.keep && !Array.isArray((c as THREE.Mesh).material) && !!((c as THREE.Mesh).material as THREE.MeshLambertMaterial).color,
    );
    if (boxes.length < 2) continue;
    const geos = boxes.map((b) => {
      const g = b.geometry.clone();
      g.deleteAttribute('uv');
      b.updateMatrix();
      g.applyMatrix4(b.matrix);
      const c = (b.material as THREE.MeshLambertMaterial).color;
      const n = g.attributes.position.count;
      const col = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      return g;
    });
    for (const b of boxes) part.remove(b);
    mesh(mergeGeometries(geos), vcol, 0, 0, 0, part);
    geos.forEach((g) => g.dispose());
  }
}

/** A limb that swings from its top end (rotation.x; negative = forward). */
function limb(w: number, h: number, d: number, color: number, x: number, y: number, parent: THREE.Object3D): THREE.Group {
  const pivot = new THREE.Group();
  pivot.position.set(x, y, 0);
  box(w, h, d, color, 0, -h, 0, pivot);
  parent.add(pivot);
  return pivot;
}

export function makeFigure(rng: RNG, o: FigureOpts = {}): Figure {
  const group = new THREE.Group();
  const coat = o.coat ?? rng.pick(COATS);
  const hat = o.hat ?? rng.pick(COATS.filter((c) => c !== coat));
  const skin = o.skin ?? rng.pick(SKINS);
  const legs = o.legs ?? rng.pick(TROUSERS);
  const wide = o.round ? 1.3 : 1;
  if (o.detail) {
    // Same random draws, in the same order, as the plain figure below.
    const s = o.hatStyle ?? rng.pick<HatStyle>(['beanie', 'bobble', 'bobble', 'cap', 'hair']);
    return detailedFigure(rng, o, coat, hat, skin, legs, s, s === 'hair' ? rng.pick(HAIR) : undefined);
  }

  const legL = limb(0.28, 0.8, 0.3, legs, -0.18 * wide, 0.8, group);
  const legR = limb(0.28, 0.8, 0.3, legs, 0.18 * wide, 0.8, group);
  const torso = new THREE.Group();
  torso.position.y = 0.8;
  group.add(torso);
  box(0.72 * wide, 0.95, 0.46 * wide, coat, 0, 0, 0, torso);
  if (o.apron) box(0.6 * wide, 0.75, 0.05, o.apron, 0, 0.05, 0.24 * wide, torso);
  const armL = limb(0.2, 0.7, 0.24, coat, -0.37 * wide - 0.1, 0.9, torso);
  const armR = limb(0.2, 0.7, 0.24, coat, 0.37 * wide + 0.1, 0.9, torso);
  const scarf = o.scarf === undefined ? hat : o.scarf;
  if (scarf !== null) box(0.78 * wide, 0.16, 0.52 * wide, scarf, 0, 0.86, 0, torso).userData.keep = true;
  box(0.46, 0.44, 0.46, skin, 0, 1.0, 0, torso);
  if (o.beard !== undefined) box(0.5, 0.3, 0.12, o.beard, 0, 0.92, 0.24, torso);
  if (o.ears) {
    box(0.12, 0.14, 0.1, skin, -0.29, 1.2, 0, torso);
    box(0.12, 0.14, 0.1, skin, 0.29, 1.2, 0, torso);
  }
  const s = o.hatStyle ?? rng.pick<HatStyle>(['beanie', 'bobble', 'bobble', 'cap', 'hair']);
  if (s === 'hair') box(0.5, 0.18, 0.5, rng.pick(HAIR), 0, 1.38, -0.02, torso);
  else if (s === 'hood') box(0.54, 0.5, 0.54, coat, 0, 1.0, -0.04, torso);
  else box(0.52, 0.22, 0.52, hat, 0, 1.36, 0, torso);
  if (s === 'bobble') box(0.18, 0.16, 0.18, 0xf2f2f8, 0, 1.58, 0, torso);
  if (s === 'cap') box(0.4, 0.06, 0.24, hat, 0, 1.36, 0.3, torso);
  if (s === 'pointy' || s === 'santa') {
    // A floppy cone: two shrinking boxes, the tip leaning back.
    box(0.36, 0.22, 0.36, hat, 0, 1.56, -0.04, torso);
    box(0.2, 0.2, 0.2, hat, 0, 1.74, -0.14, torso);
    box(0.14, 0.14, 0.14, s === 'santa' ? 0xf2f2f8 : 0xffd24a, 0, 1.88, -0.24, torso);
    if (s === 'santa') box(0.56, 0.12, 0.56, 0xf2f2f8, 0, 1.34, 0, torso);
  }
  mergeParts(torso);
  group.scale.setScalar(o.scale ?? 1);
  return tagKind(canLeave({ group, legL, legR, armL, armR, torso, handY: 1.05 * (o.scale ?? 1) }), rng, figureKind(o));
}

export const ELF_GREENS = [0x2f7a4a, 0x3f8f52, 0x2a6a5a, 0xb83a3a, 0x9a2f3f];

/** A small elf: pointy hat with a gold tip, ears, green or red tunic, striped look. */
export function makeElf(rng: RNG, o: FigureOpts = {}): Figure {
  const coat = rng.pick(ELF_GREENS);
  return makeFigure(rng, {
    coat,
    hat: rng.pick(ELF_GREENS.filter((c) => c !== coat)),
    hatStyle: 'pointy',
    ears: true,
    legs: rng.pick([0xd8d0c0, 0xb83a3a, 0x2f7a4a]),
    scarf: rng.chance(0.5) ? 0xffd24a : null,
    scale: rng.range(0.56, 0.64),
    ...o,
  });
}

/** Santa: round, red, white beard and trim. */
export function makeSanta(rng: RNG, o: FigureOpts = {}): Figure {
  return tagKind(santaBody(rng, o), rng, 'santa');
}

function santaBody(rng: RNG, o: FigureOpts): Figure {
  if (o.detail) {
    // Close up: fur trim down the front and round the hem, a broad black belt
    // with a gold buckle, black boots with fur tops, white gloves, and (some
    // days) his reading spectacles.
    const W = 1.3;
    const fur = 0xf4f4f8;
    return makeFigure(rng, {
      coat: 0xc0302e, hat: 0xc0302e, hatStyle: 'santa', legs: 0xa82a2a, round: true, beard: 0xf2f2f8, scarf: 0xf2f2f8, skin: 0xf0c8a0, scale: 1.05,
      trim: fur, shoes: 'boot', shoeColor: 0x1e1a1c, hands: 0xf2f2f8, hairColor: 0xeeeef2, stripes: null, freckles: false,
      glasses: rng.chance(0.5) ? 0xc8a040 : null,
      ...o,
      decorate(P) {
        P('torso', 0.16, 0.86, 0.04, fur, 0, 0.04, 0.23 * W + 0.01); // fur down the front
        P('torso', 0.76 * W, 0.14, 0.5 * W, fur, 0, 0, 0); // fur hem
        P('torso', 0.76 * W, 0.16, 0.5 * W, 0x1e1a1c, 0, 0.36, 0); // broad belt
        P('torso', 0.24, 0.2, 0.05, 0xf2c23a, 0, 0.34, 0.25 * W + 0.01);
        P('torso', 0.12, 0.1, 0.05, 0x1e1a1c, 0, 0.39, 0.25 * W + 0.03);
        for (const sx of [-1, 1]) P('torso', 0.12, 0.08, 0.06, 0xe8807a, sx * 0.16, 1.1, 0.235); // rosy cheeks above the beard
        for (const leg of ['legL', 'legR'] as const) P(leg, 0.36, 0.1, 0.42, fur, 0, -0.46, 0.03); // fur boot tops
        o.decorate?.(P);
      },
    });
  }
  return makeFigure(rng, { coat: 0xc0302e, hat: 0xc0302e, hatStyle: 'santa', legs: 0xa82a2a, round: true, beard: 0xf2f2f8, scarf: 0xf2f2f8, skin: 0xf0c8a0, scale: 1.05, ...o });
}

/**
 * Mrs. Claus: a long dress (the legs become a skirt), white apron, silver bun
 * and little round glasses. Kind, unhurried, always busy with something.
 */
export function makeMrsClaus(rng: RNG, o: FigureOpts = {}): Figure {
  return tagKind(mrsBody(rng, o), rng, 'mrs');
}

function mrsBody(rng: RNG, o: FigureOpts): Figure {
  const dress = o.coat ?? rng.pick([0xb8303a, 0x2f6a4a, 0x8a2a4a]);
  if (o.detail) {
    // Close up: a lace-trimmed apron, a knitted shawl over her shoulders, a
    // lace hem on the long skirt, gold spectacles, rosy cheeks, silver hair.
    const W = 1.3;
    const lace = 0xfbf8f2;
    const shawl = o.scarf ?? rng.pick([0xe8dcc0, 0x6a8a5a, 0xd8a0a8, 0x8a6aa0]);
    const silver = 0xdedad6;
    return makeFigure(rng, {
      coat: dress, legs: dress, hatStyle: 'hair', apron: 0xf4f0e8, scarf: null, skin: 0xf2cfae, round: true, scale: 0.98,
      hairColor: silver, glasses: 0xc8a040, stripes: null, freckles: false, shoes: 'shoe', shoeColor: 0x3a2a24, trim: lace,
      ...o,
      decorate(P) {
        // The long skirt hangs from the waist, so it sways with her stride.
        P('torso', 0.86, 0.72, 0.62, dress, 0, -0.66, 0);
        P('torso', 0.9, 0.08, 0.66, lace, 0, -0.66, 0); // lace hem
        P('torso', 0.62, 0.62, 0.04, 0xf4f0e8, 0, -0.6, 0.31); // the apron continues down the skirt
        P('torso', 0.66, 0.06, 0.05, lace, 0, -0.62, 0.32); // lace on the apron's edge
        P('torso', 0.56 * W, 0.05, 0.06, lace, 0, 0.92, 0.23 * W + 0.02); // ruffle on the bib
        // The shawl: across the shoulders and down to a point at the back.
        P('torso', 0.8 * W, 0.18, 0.5 * W, shawl, 0, 0.8, -0.01);
        P('torso', 0.5 * W, 0.26, 0.06, shawl, 0, 0.56, -0.24 * W - 0.02);
        for (const sx of [-1, 1]) P('torso', 0.14, 0.3, 0.06, shawl, sx * 0.26 * W, 0.56, 0.24 * W + 0.03);
        P('torso', 0.4, 0.26, 0.4, silver, 0, 1.4, -0.12); // bun
        P('torso', 0.12, 0.08, 0.06, 0xc8343a, 0.14, 1.52, -0.2); // a sprig of holly in it
        o.decorate?.(P);
      },
    });
  }
  const f = makeFigure(rng, { coat: dress, legs: dress, hatStyle: 'hair', apron: 0xf4f0e8, scarf: 0xf2f2f8, skin: 0xf2cfae, round: true, scale: 0.98, ...o });
  // Skirt: a wide box over the legs, hanging from the waist so it sways with the stride.
  box(0.86, 0.72, 0.62, dress, 0, -0.66, 0, f.torso);
  box(0.4, 0.26, 0.4, 0xdedad6, 0, 1.4, -0.12, f.torso); // silver bun
  box(0.5, 0.08, 0.06, 0x8a7a5a, 0, 1.18, 0.25, f.torso); // glasses
  return f;
}

/** Walking cycle: legs and arms swing in opposition. `a` ~ sin(phase) * 0.7. */
export function stride(f: Figure, a: number): void {
  f.legL.rotation.x = a;
  f.legR.rotation.x = -a;
  f.armL.rotation.x = -a;
  f.armR.rotation.x = a;
}

/** Arms only (negative = raised forward, about -3 is straight up). */
export function arms(f: Figure, l: number, r = l): void {
  f.armL.rotation.x = l;
  f.armR.rotation.x = r;
}

/** Bend at the hips (0 = upright, 0.6 = leaning over) and crouch (0..1). */
export function bend(f: Figure, lean: number, crouch = 0): void {
  // The torso's resting height is remembered the first time, so this works for
  // people (hips at 0.8), dogs, deer and anything else built from limbs.
  const base = (f.torso.userData.baseY ??= f.torso.position.y);
  f.torso.rotation.x = lean;
  f.torso.position.y = base - crouch * 0.35;
  f.legL.rotation.x = f.legR.rotation.x = -crouch * 0.9;
}

export function makeDog(rng: RNG, fur = rng.pick([0x8a5a3a, 0x2e2a2e, 0xd8c8b0, 0xb0763f, 0xe8e0d0])): Figure {
  const group = new THREE.Group();
  const torso = new THREE.Group();
  group.add(torso);
  const front = limb(0.3, 0.36, 0.12, fur, 0, 0.36, group);
  front.position.z = 0.32;
  const back = limb(0.3, 0.36, 0.12, fur, 0, 0.36, group);
  back.position.z = -0.32;
  box(0.36, 0.36, 0.95, fur, 0, 0.34, 0, torso);
  box(0.34, 0.34, 0.38, fur, 0, 0.6, 0.55, torso);
  // The tail hangs on its own pivot (same place and size as before) so it can wag.
  const tail = new THREE.Group();
  tail.position.set(0, 0.65, -0.42);
  box(0.1, 0.1, 0.36, fur, 0, -0.05, -0.18, tail);
  torso.add(tail);
  group.userData.tail = tail;
  mergeParts(torso);
  return tagKind(canLeave({ group, legL: front, legR: back, armL: front, armR: back, torso, handY: 0.6 }, 'paw'), rng, 'dog');
}

/**
 * Mark a figure so the crowd manager can walk it off screen when there are too
 * many people in view. Custom creatures can call this too ('fly' for birds).
 */
export function canLeave<T extends Figure>(f: T, sfx: Sfx = 'snow'): T {
  f.group.userData.leave = { fig: f, sfx };
  return f;
}

/** Mark any object (a bird, a fish) to fly or swim away upward instead of walking. */
export function canFly(o: THREE.Object3D, opts: { yaw?: number; speed?: number } = {}): void {
  // `yaw`: add this to atan2(dx, dz) to face the direction of travel (for
  // models whose nose isn't along +z). `speed`: units per second.
  o.userData.leave = { fly: true, ...opts };
}

// ---- Walking -------------------------------------------------------------------------

export interface WalkerOpts {
  speed?: number;
  /** Distance per step. Bigger strides = slower leg swing. */
  stride?: number;
  /** Sound kind and footprint depth (0 = leave no prints). */
  sfx?: Sfx;
  prints?: number;
  /** An obstacle this walker may enter (its own activity area). */
  home?: Obstacle;
}

/**
 * Moves a figure toward a target, steering around obstacles, swinging its
 * limbs, leaving footprints and making footstep sounds.
 */
export class Walker {
  hx = 0;
  hz = 1;
  tx: number;
  tz: number;
  speed: number;
  stride: number;
  private phase = 0;
  private steps = 0;

  constructor(readonly w: World, readonly fig: Figure, public x: number, public z: number, readonly o: WalkerOpts = {}) {
    this.tx = x;
    this.tz = z;
    this.speed = o.speed ?? 2;
    this.stride = o.stride ?? 0.6;
    w.scene.add(fig.group);
    this.place();
  }

  goTo(x: number, z: number): void {
    if (x !== this.tx || z !== this.tz) (this.best = Infinity), (this.stall = 0);
    this.tx = x;
    this.tz = z;
  }

  // Safety net: a target inside an obstacle can never be reached, and steering
  // would circle it forever. If we stop getting closer for a few seconds, we
  // settle where we are instead (the activity sees us as arrived).
  private best = Infinity;
  private stall = 0;

  /** Pick a random free spot within the current view. */
  wander(rng: RNG, margin = 1.5): void {
    const p = this.w.spot(margin, rng);
    if (p) this.goTo(p.x, p.z);
  }

  get arrived(): boolean {
    return Math.hypot(this.tx - this.x, this.tz - this.z) < 0.5;
  }

  face(x: number, z: number): void {
    const dx = x - this.x;
    const dz = z - this.z;
    const l = Math.hypot(dx, dz) || 1;
    this.hx = dx / l;
    this.hz = dz / l;
    this.place();
  }

  /** Advance one frame. Returns true while still walking. */
  update(dt: number): boolean {
    let dx = this.tx - this.x;
    let dz = this.tz - this.z;
    const dist = Math.hypot(dx, dz);
    if (dist < this.best - 0.3) (this.best = dist), (this.stall = 0);
    else if ((this.stall += dt) > 3) (this.tx = this.x), (this.tz = this.z);
    if (dist < 0.5 || this.stall > 3) {
      stride(this.fig, 0);
      this.place();
      return false;
    }
    dx /= dist;
    dz /= dist;
    // Steering: aim at the target, get pushed away by anything close, and slide
    // sideways around it rather than stopping dead.
    let sx = dx;
    let sz = dz;
    for (const o of this.w.obstacles) {
      if (o === this.o.home) continue;
      const ox = (this.x - o.x) / (o.rx + 0.7);
      const oz = (this.z - o.z) / (o.rz + 0.7);
      const nd = Math.hypot(ox, oz);
      if (nd > 1.6 || nd < 0.001) continue;
      const push = Math.min(1.6, (1.6 - nd) / 0.6) * 1.5;
      const nx = ox / nd;
      const nz = oz / nd;
      const side = dx * nz - dz * nx > 0 ? 1 : -1;
      sx += nx * push + nz * side * push * 0.6;
      sz += nz * push - nx * side * push * 0.6;
    }
    const sl = Math.hypot(sx, sz) || 1;
    const turn = Math.min(1, dt * 5);
    this.hx = lerp(this.hx, sx / sl, turn);
    this.hz = lerp(this.hz, sz / sl, turn);
    const hl = Math.hypot(this.hx, this.hz) || 1;
    this.hx /= hl;
    this.hz /= hl;
    const step = Math.min(dist, this.speed * dt);
    this.x += this.hx * step;
    this.z += this.hz * step;
    this.w.moved(step);
    this.phase += (step / this.stride) * Math.PI;
    stride(this.fig, Math.sin(this.phase) * 0.7);
    // One footprint per half-cycle, alternating left and right of the path.
    const n = Math.floor(this.phase / Math.PI);
    if (n !== this.steps) {
      this.steps = n;
      const side = n % 2 ? 0.19 : -0.19;
      if (this.o.prints !== 0) this.w.stamp(this.x + this.hz * side, this.z - this.hx * side, this.o.prints ?? 0.95);
      if (this.o.sfx) this.w.sound(this.o.sfx, this.x, this.z);
    }
    this.place();
    return true;
  }

  place(y = 0): void {
    this.w.cam.place(this.fig.group, this.x, this.z, y);
    this.fig.group.rotation.y = Math.atan2(this.hx, this.hz);
  }
}

/** A thrown or tossed object: follows a parabola from a to b over `dur` seconds. */
export function arc(a: THREE.Vector3, b: THREE.Vector3, h: number, u: number, out: THREE.Vector3): THREE.Vector3 {
  out.lerpVectors(a, b, u);
  out.y += Math.sin(Math.PI * u) * h;
  return out;
}

/** A small reusable white ball (snowball, ball of yarn...). */
export function ball(color = 0xf4f6ff, size = 0.3): THREE.Mesh {
  const m = box(size, size, size, lam(color));
  m.geometry = m.geometry.clone().translate(0, -size / 2, 0);
  return m;
}
