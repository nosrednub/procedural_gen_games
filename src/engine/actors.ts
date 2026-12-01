// Characters, movement, and the activity system that brings scenes to life.
//
// A figure is a handful of boxes: at ~19 screen pixels tall that is all the
// detail that survives, and real geometry casts real shadows.
import * as THREE from 'three';
import { RNG, lerp } from './rng';
import { box, lam } from './kit';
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
  if (scarf !== null) box(0.78 * wide, 0.16, 0.52 * wide, scarf, 0, 0.86, 0, torso);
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
  group.scale.setScalar(o.scale ?? 1);
  return canLeave({ group, legL, legR, armL, armR, torso, handY: 1.05 * (o.scale ?? 1) });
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
  return makeFigure(rng, { coat: 0xc0302e, hat: 0xc0302e, hatStyle: 'santa', legs: 0xa82a2a, round: true, beard: 0xf2f2f8, scarf: 0xf2f2f8, skin: 0xf0c8a0, scale: 1.05, ...o });
}

/**
 * Mrs. Claus: a long dress (the legs become a skirt), white apron, silver bun
 * and little round glasses. Kind, unhurried, always busy with something.
 */
export function makeMrsClaus(rng: RNG, o: FigureOpts = {}): Figure {
  const dress = o.coat ?? rng.pick([0xb8303a, 0x2f6a4a, 0x8a2a4a]);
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
  f.torso.rotation.x = lean;
  f.torso.position.y = 0.8 - crouch * 0.35;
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
  box(0.1, 0.1, 0.36, fur, 0, 0.6, -0.6, torso);
  return canLeave({ group, legL: front, legR: back, armL: front, armR: back, torso, handY: 0.6 }, 'paw');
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
export function canFly(o: THREE.Object3D): void {
  o.userData.leave = { fly: true };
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
    this.tx = x;
    this.tz = z;
  }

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
    if (dist < 0.5) {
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
