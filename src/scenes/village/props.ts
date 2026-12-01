// Shared village helpers: a static-geometry Builder, the glow palette every
// region shares, pooled lamps and smoke, a tiny step Script for activities,
// and the props characters handle (presents, reindeer).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RNG } from '../../engine/rng';
import { box, boxGeo, vcol, Glows } from '../../engine/kit';
import { makeElf, Walker, Figure, stride, arms, WalkerOpts } from '../../engine/actors';
import type { World, Activity } from '../../engine/world';

// ---- Builder: everything static in a region becomes ONE mesh ---------------------
// Each box is copied into a list with its colour painted into the vertices, then
// all of them are merged. A whole village block (houses, fences, trees, rocks)
// costs a single draw call and a single geometry to dispose. Unlit glow boxes
// (windows, bulbs) are merged per glow material the same way.

const tmpC = new THREE.Color();

export class Builder {
  private solids: THREE.BufferGeometry[] = [];
  private lit = new Map<THREE.Material, THREE.BufferGeometry[]>();
  private frameM = new THREE.Matrix4();
  private m = new THREE.Matrix4();
  private e = new THREE.Euler();

  /** Origin and turn applied to everything added next (e.g. one house's own frame). */
  frame(x = 0, z = 0, rot = 0, y = 0): this {
    this.frameM.makeRotationY(rot).setPosition(x, y, z);
    return this;
  }

  private local(x: number, y: number, z: number, ry = 0, rz = 0, rx = 0): THREE.Matrix4 {
    return this.m.makeRotationFromEuler(this.e.set(rx, ry, rz)).setPosition(x, y, z).premultiply(this.frameM);
  }

  /** A coloured box whose base sits at y (like kit's box()). */
  box(w: number, h: number, d: number, hex: number, x = 0, y = 0, z = 0, ry = 0, rz = 0): this {
    const g = boxGeo(w, h, d).toNonIndexed().translate(0, h / 2, 0);
    return this.geo(g, hex, this.local(x, y, z, ry, rz));
  }

  /**
   * Any geometry. `colors` paints it: one hex for all, one per material group
   * (extrusions: [caps, sides]), or nothing to keep its own vertex colours.
   */
  geo(g: THREE.BufferGeometry, colors?: number | number[], mat?: THREE.Matrix4): this {
    if (g.index) g = g.toNonIndexed();
    g.deleteAttribute('uv');
    if (colors !== undefined) {
      const n = g.getAttribute('position').count;
      const col = new Float32Array(n * 3);
      const list = typeof colors === 'number' ? [colors] : colors;
      const groups = g.groups.length ? g.groups : [{ start: 0, count: n, materialIndex: 0 }];
      for (const gr of groups) {
        tmpC.set(list[Math.min(gr.materialIndex ?? 0, list.length - 1)]);
        for (let i = gr.start; i < Math.min(n, gr.start + gr.count); i++) col.set([tmpC.r, tmpC.g, tmpC.b], i * 3);
      }
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    }
    g.clearGroups();
    g.applyMatrix4(mat ?? this.frameM);
    this.solids.push(g);
    return this;
  }

  /** An unlit box in a shared glow material (cast no shadow, merged per material). */
  glow(w: number, h: number, d: number, mat: THREE.Material, x = 0, y = 0, z = 0, ry = 0): this {
    const g = boxGeo(w, h, d).clone().translate(0, h / 2, 0).applyMatrix4(this.local(x, y, z, ry));
    const list = this.lit.get(mat) ?? [];
    list.push(g);
    this.lit.set(mat, list);
    return this;
  }

  /** Merge into meshes under `parent`; returns the geometries so they can be disposed. */
  build(parent: THREE.Object3D): THREE.BufferGeometry[] {
    const out: THREE.BufferGeometry[] = [];
    const add = (parts: THREE.BufferGeometry[], mat: THREE.Material, shadow: boolean) => {
      if (!parts.length) return;
      const g = mergeGeometries(parts);
      parts.forEach((p) => p.dispose());
      const me = new THREE.Mesh(g, mat);
      me.castShadow = shadow;
      me.receiveShadow = true;
      parent.add(me);
      out.push(g);
    };
    add(this.solids, vcol, true);
    this.lit.forEach((parts, mat) => add(parts, mat, false));
    this.solids = [];
    this.lit.clear();
    return out;
  }
}

// ---- The glow palette ----------------------------------------------------------------
// Glows.add makes a material per call, so each chunk makes one small fixed set
// and all its houses, lamps and activities borrow from it (found via the World).

export interface Palette {
  glows: Glows;
  /** Warm window shades. */
  win: THREE.MeshBasicMaterial[];
  /** String-light bulbs: hues x blink phases. */
  bulbs: THREE.MeshBasicMaterial[];
  lantern: THREE.MeshBasicMaterial;
  gold: THREE.MeshBasicMaterial;
  nose: THREE.MeshBasicMaterial;
  ember: THREE.MeshBasicMaterial;
  /** Greenhouse glass: pale by day, a soft green glow at night. */
  glass: THREE.MeshBasicMaterial;
}

export const BULB_HUES = [0xff5a4a, 0xffd24a, 0x5ad07a, 0x58a8ff, 0xff8ad8];

/** One palette per chunk (from the chunk's own Glows, freed with it). */
export function makePalette(glows: Glows): Palette {
  const bulbs: THREE.MeshBasicMaterial[] = [];
  BULB_HUES.forEach((h, i) => {
    for (let k = 0; k < 3; k++) bulbs.push(glows.add(h, 0.75, [1.1 + k * 0.6 + i * 0.13, k * 2.1 + i]));
  });
  return {
    glows,
    win: [glows.add(0xffc46a, 0.4), glows.add(0xffb050, 0.35), glows.add(0xffd890, 0.45)],
    bulbs,
    lantern: glows.add(0xffcf7a, 0.4),
    gold: glows.add(0xffe08a, 0.85),
    nose: glows.add(0xff3a2a, 0.9),
    ember: glows.add(0xff8a3a, 0.6),
    glass: glows.add(0xd8f0e0, 0.8),
  };
}

const palettes = new WeakMap<World, Palette>();
export const setPalette = (w: World, p: Palette) => palettes.set(w, p);
export const pal = (w: World): Palette => palettes.get(w)!;

// ---- Smoke -------------------------------------------------------------------------------
// One Points object for all of a chunk's chimneys: a fixed number of slots, each
// a source with a few puffs that rise, drift downwind and fade. Free slots draw nothing.

export class Smoke {
  readonly points: THREE.Points;
  private pos: Float32Array;
  private col: Float32Array;
  private life: Float32Array;
  private src: (THREE.Vector3 | null)[];

  constructor(scene: THREE.Object3D, rng: RNG, slots: number, private per = 14, private o = { life: 6, rise: 5, size: 3, spread: 0.35 }) {
    const n = slots * per;
    this.src = new Array(slots).fill(null);
    this.pos = new Float32Array(n * 3);
    this.col = new Float32Array(n * 4);
    this.life = Float32Array.from({ length: n }, (_, i) => ((i % per) / per + rng.range(0, 0.05)) % 1);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 4));
    this.points = new THREE.Points(g, new THREE.PointsMaterial({ size: o.size, sizeAttenuation: false, vertexColors: true, transparent: true, depthWrite: false }));
    this.points.frustumCulled = false;
    scene.add(this.points);
  }

  /** Take a free slot for a chimney top; returns false when the pool is full. */
  add(p: THREE.Vector3): boolean {
    const i = this.src.indexOf(null);
    if (i < 0) return false;
    this.src[i] = p;
    return true;
  }

  remove(p: THREE.Vector3): void {
    const i = this.src.indexOf(p);
    if (i >= 0) this.src[i] = null;
  }

  update(dt: number, windX: number, night: number): void {
    const { pos, col, life, per, o } = this;
    const s = 0.62 - night * 0.42;
    for (let i = 0; i < life.length; i++) {
      const p = this.src[Math.floor(i / per)];
      const j = i * 3;
      const k = i * 4;
      if (!p) {
        col[k + 3] = 0;
        continue;
      }
      const l = (life[i] = (life[i] + dt / o.life) % 1);
      // Written component by component: no arrays made per frame.
      pos[j] = p.x + windX * l * l * 2.2 + Math.sin(l * 9 + i) * o.spread * l;
      pos[j + 1] = p.y + l * o.rise;
      pos[j + 2] = p.z + Math.cos(l * 7 + i) * o.spread * l;
      col[k] = col[k + 1] = s;
      col[k + 2] = s + 0.1;
      col[k + 3] = (1 - l) * 0.75 * Math.min(1, l * 8);
    }
    this.points.geometry.attributes.position.needsUpdate = true;
    this.points.geometry.attributes.color.needsUpdate = true;
  }
}

// ---- Script: activities as a list of steps ------------------------------------------------
// Most vignettes are "walk there, do this for a while, walk back" loops. A step
// may have enter() (once), tick() (every frame; return true when finished) and
// dur (seconds, or a function for a fresh random length each time).

export interface Step {
  enter?(): void;
  tick?(dt: number, t: number, u: number): boolean | void;
  dur?: number | (() => number);
}

export class Script {
  private i = -1;
  private el = 0;
  private len = 0;
  constructor(private steps: Step[], private loop = true) {}

  /** At (or not yet started on) its first step: a calm moment to stop. */
  get atStart(): boolean {
    return this.i <= 0;
  }

  /** True once a non-looping script has run its last step. */
  get done(): boolean {
    return this.i >= this.steps.length;
  }

  update(dt: number, t: number): void {
    if (this.i < 0) this.next();
    const s = this.steps[this.i];
    if (!s) return;
    this.el += dt;
    const u = this.len ? Math.min(1, this.el / this.len) : 0;
    const r = s.tick?.(dt, t, u);
    if (this.len ? this.el >= this.len : !s.tick || r === true) this.next();
  }

  private next(): void {
    this.i++;
    if (this.i >= this.steps.length) {
      if (!this.loop) return;
      this.i = 0;
    }
    const s = this.steps[this.i];
    this.el = 0;
    this.len = typeof s.dur === 'function' ? s.dur() : (s.dur ?? 0);
    s.enter?.();
  }
}

/**
 * An activity made of scripts, with a life cycle: when the engine asks it to
 * wrap up (`ending`), it finishes as soon as every script is back at its first
 * step (people standing or strolling, nothing mid-air); a script that does not
 * loop finishes the activity when it runs out of steps (the story is over).
 */
export function scripted(scripts: Script[], more?: (dt: number, t: number) => void, calm: () => boolean = () => true, over: () => boolean = () => false): Activity {
  const self: Activity = {
    update(dt, t) {
      if (self.done) return;
      if ((self.ending && calm() && scripts.every((s) => s.atStart)) || scripts.every((s) => s.done) || (over() && scripts.every((s) => s.atStart))) {
        self.done = true;
        return;
      }
      for (const s of scripts) s.update(dt, t);
      more?.(dt, t);
    },
  };
  return self;
}

type P = { x: number; z: number };
/** Walk to a point chosen when the step starts. Gives up after 30 s if stuck. */
export function walk(wk: Walker, to: () => P | null | undefined, pose?: () => void): Step {
  let el = 0;
  return {
    enter() {
      el = 0;
      const p = to();
      if (p) wk.goTo(p.x, p.z);
    },
    tick(dt) {
      el += dt;
      const moving = wk.update(dt);
      pose?.();
      return !moving || el > 30;
    },
  };
}
export const wait = (rng: RNG, a: number, b = a): Step => ({ dur: () => rng.range(a, b) });
export const once = (fn: () => void): Step => ({ enter: fn });

/** Shuffle straight to a point, ignoring obstacles (into or out of a doorway). */
export function slide(wk: Walker, x: number, z: number, dt: number, t: number): boolean {
  const dx = x - wk.x;
  const dz = z - wk.z;
  const d = Math.hypot(dx, dz);
  if (d < 0.05) {
    stride(wk.fig, 0);
    return true;
  }
  const s = Math.min(d, wk.speed * 0.6 * dt);
  wk.x += (dx / d) * s;
  wk.z += (dz / d) * s;
  wk.face(x, z);
  stride(wk.fig, Math.sin(t * 14) * 0.5);
  return false;
}

/** Two steps that walk a character through a door and out of sight. */
export function goIn(wk: Walker, door: () => P & { dx: number; dz: number }): Step[] {
  let d = door();
  return [
    walk(wk, () => ((d = door()), { x: d.x + d.dx, z: d.z + d.dz })),
    { tick: (dt, t) => slide(wk, d.x, d.z, dt, t) },
    once(() => (wk.fig.group.visible = false)),
  ];
}
/** And back out onto the step. */
export function comeOut(wk: Walker, door: () => P & { dx: number; dz: number }): Step[] {
  let d = door();
  return [
    once(() => {
      d = door();
      wk.x = d.x;
      wk.z = d.z;
      wk.fig.group.visible = true;
    }),
    { tick: (dt, t) => slide(wk, d.x + d.dx, d.z + d.dz, dt, t) },
  ];
}

// ---- Characters and things they carry ------------------------------------------------

/**
 * Can a Walker actually arrive at (x, z)? The Walker's steering pushes it away from any obstacle it is
 * within ~1.6 of (in obstacle-radius-plus-0.7 units) and slides it sideways round them; a target inside
 * that zone is never reached, and the walker just circles it. `own` (the activity's home) is ignored.
 */
export function reachable(w: World, p: { x: number; z: number }, own?: { x: number; z: number }): boolean {
  for (const o of w.obstacles) {
    if (o === own) continue;
    if (Math.hypot((p.x - o.x) / (o.rx + 0.7), (p.z - o.z) / (o.rz + 0.7)) < 1.35) return false;
  }
  return true;
}

/** First index >= k in a route whose point can be reached (route.length when none is left). */
export function nextReachable(w: World, route: { x: number; z: number }[], k: number, own?: { x: number; z: number }): number {
  while (k < route.length && !reachable(w, route[k], own)) k++;
  return k;
}

/**
 * Where a lane-bound group (a cart, a sleigh) can start: the first lane point where every member can stand
 * (`offsets` are their spots relative to it, in world x/z). The lane start is the same point every time, and
 * the circle a finished run left there (kept until it has been off screen a while) or a lamp post beside it
 * would sit on top of a newcomer's start; its walk-in then circles for ever, never arriving.
 */
export function laneStart(w: World, pts: { x: number; z: number }[], offsets: { x: number; z: number }[], keep = 8): { x: number; z: number } | null {
  for (let i = 0; i + keep < pts.length; i++) if (offsets.every((o) => reachable(w, { x: pts[i].x + o.x, z: pts[i].z + o.z }))) return pts[i];
  return null;
}

/** An elf with a quick, small-stepped shuffle. Only some make footstep sounds. */
export function elfWalker(w: World, rng: RNG, x: number, z: number, o: ElfOpts = {}): Walker {
  const fig = makeElf(rng, o.coat ? { coat: o.coat } : {});
  return new Walker(w, fig, x, z, { speed: rng.range(1.9, 2.5), stride: 0.28, sfx: rng.chance(0.4) ? 'snow' : undefined, prints: 0.55, ...o });
}
type ElfOpts = WalkerOpts & { coat?: number };

/** Hold `obj` out in front at chest height (it is parented to the torso). */
export function hold(fig: Figure, obj: THREE.Object3D | null, y = 0.3, z = 0.52): void {
  if (obj) {
    obj.scale.setScalar(1 / fig.group.scale.x);
    obj.position.set(0, y, z);
    fig.torso.add(obj);
  }
  holdPose(fig);
}
export const holdPose = (fig: Figure) => arms(fig, -1.15, -1.15);

export const WRAPS = [0xd8343a, 0x2f8a4a, 0x3a6ac8, 0xe8c040, 0xf0f0f4, 0x9a4ac0, 0xe07aa0, 0x40b0b0];
export const RIBBONS = [0xffd24a, 0xf4f4f8, 0xd8343a, 0x2f8a4a];

/** A wrapped present, base at y = 0: paper, a ribbon cross and a bow. */
export function makePresent(rng: RNG, s = 0.5): THREE.Group {
  const g = new THREE.Group();
  const wrap = rng.pick(WRAPS);
  const rib = rng.pick(RIBBONS.filter((c) => c !== wrap));
  const w = s * rng.range(0.8, 1.25);
  const h = s * rng.range(0.65, 1.1);
  const d = s * rng.range(0.8, 1.2);
  box(w, h, d, wrap, 0, 0, 0, g);
  box(w + 0.03, h + 0.02, s * 0.16, rib, 0, -0.01, 0, g);
  box(s * 0.16, h + 0.02, d + 0.03, rib, 0, -0.01, 0, g);
  box(s * 0.36, s * 0.16, s * 0.2, rib, 0, h, 0, g);
  g.userData.h = h;
  return g;
}

export const FUR = [0x7a5236, 0x8a6040, 0x6a4630, 0x9a7050, 0x5e4030];

export interface Beast extends Figure {
  /** Neck pivot: rotation.x > 0 lowers the head (grazing). */
  head: THREE.Object3D;
  tail: THREE.Object3D;
}

/**
 * A reindeer from boxes, facing +z: legs in front and back pairs (Walker swings
 * them like a rocking horse, which reads fine at this size), a neck pivot so
 * the head can dip to graze, antlers of a few tilted boxes.
 */
export function makeReindeer(rng: RNG, o: { calf?: boolean; nose?: THREE.Material } = {}): Beast {
  const fur = rng.pick(FUR);
  const pale = 0xe8dcc8;
  const group = new THREE.Group();
  const torso = new THREE.Group();
  group.add(torso);
  const leg = (z: number) => {
    const p = new THREE.Group();
    p.position.set(0, 0.8, z);
    box(0.13, 0.8, 0.14, fur, -0.17, -0.8, 0, p);
    box(0.13, 0.8, 0.14, fur, 0.17, -0.8, 0, p);
    box(0.14, 0.1, 0.16, 0x2a2026, -0.17, -0.8, 0.01, p);
    box(0.14, 0.1, 0.16, 0x2a2026, 0.17, -0.8, 0.01, p);
    group.add(p);
    return p;
  };
  const front = leg(0.42);
  const back = leg(-0.42);
  box(0.56, 0.52, 1.25, fur, 0, 0.72, 0, torso);
  box(0.46, 0.3, 0.12, pale, 0, 0.8, 0.6, torso); // chest ruff
  const tail = new THREE.Group();
  tail.position.set(0, 1.18, -0.62);
  box(0.16, 0.2, 0.1, pale, 0, -0.1, 0, tail);
  torso.add(tail);
  const head = new THREE.Group();
  head.position.set(0, 1.1, 0.5);
  box(0.24, 0.6, 0.26, fur, 0, 0, 0.05, head);
  box(0.3, 0.3, 0.5, fur, 0, 0.48, 0.24, head);
  box(0.12, 0.12, 0.08, o.nose ?? 0x2a2026, 0, 0.56, 0.52, head);
  box(0.08, 0.08, 0.06, 0x1a1418, -0.1, 0.66, 0.36, head); // eyes
  box(0.08, 0.08, 0.06, 0x1a1418, 0.1, 0.66, 0.36, head);
  box(0.1, 0.14, 0.06, fur, -0.2, 0.74, 0.12, head); // ears
  box(0.1, 0.14, 0.06, fur, 0.2, 0.74, 0.12, head);
  if (!o.calf) {
    const ant = 0xd8c8a0;
    for (const s of [-1, 1]) {
      const a = box(0.07, 0.55, 0.07, ant, s * 0.12, 0.74, 0.12, head);
      a.rotation.z = -s * 0.45;
      a.position.x += s * 0.12;
      const b = box(0.06, 0.32, 0.06, ant, s * 0.36, 1.02, 0.12, head);
      b.rotation.z = -s * 0.1;
      box(0.06, 0.22, 0.06, ant, s * 0.24, 0.9, 0.2, head).rotation.x = 0.6;
    }
  } else {
    for (let i = 0; i < 3; i++) box(0.08, 0.04, 0.08, pale, rng.range(-0.18, 0.18), 0.98, rng.range(-0.4, 0.4), torso); // fawn spots
  }
  torso.add(head);
  group.scale.setScalar(o.calf ? 0.62 : 1);
  return { group, legL: front, legR: back, armL: front, armR: back, torso, handY: 1, head, tail };
}

/** A string between two moving things (a lead, a rope): two points, updated in place. */
export function makeLine(w: World, color = 0x3a2c2c): THREE.Line {
  const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]), new THREE.LineBasicMaterial({ color }));
  l.frustumCulled = false;
  w.scene.add(l);
  return l;
}
export function setLine(l: THREE.Line, ax: number, ay: number, az: number, bx: number, by: number, bz: number): void {
  const p = l.geometry.getAttribute('position') as THREE.BufferAttribute;
  p.setXYZ(0, ax, ay, az);
  p.setXYZ(1, bx, by, bz);
  p.needsUpdate = true;
}



// ---- Aurora ----------------------------------------------------------------------------
// A few wide curtains drawn last, additively, with depth testing off: they are
// a glow laid over the top of the view rather than objects in the world. Each
// is a strip of quads whose lower edge ripples; vertex alpha makes it bright at
// the hem, streaky across, and fade upward and at both ends.

export class Aurora {
  private bands: { geo: THREE.BufferGeometry; mat: THREE.MeshBasicMaterial; mesh: THREE.Mesh; ph: number; hue: number; base: Float32Array }[] = [];
  private readonly cols = 56;
  // Alpha per row of vertices, top to bottom: faint above, brightest just over a soft hem.
  private readonly rowAlpha = [0, 0.2, 0.5, 1, 0];

  constructor(scene: THREE.Scene, rng: RNG, private strength = 1) {
    for (let k = 0; k < 3; k++) {
      const geo = new THREE.PlaneGeometry(110, 14, this.cols, this.rowAlpha.length - 1);
      const pos = geo.getAttribute('position');
      const col = new Float32Array(pos.count * 4);
      const streak = rng.range(0.5, 1.2);
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const hem = this.rowAlpha[Math.floor(i / (this.cols + 1))];
        const ends = Math.min(1, (55 - Math.abs(x)) / 25);
        const s = 0.45 + 0.55 * Math.sin(x * streak + k * 2) ** 2;
        col.set([1, 1, 1, hem * ends * s], i * 4);
      }
      geo.setAttribute('color', new THREE.BufferAttribute(col, 4));
      const mat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, opacity: 0 });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.renderOrder = 10;
      mesh.frustumCulled = false;
      scene.add(mesh);
      this.bands.push({ geo, mat, mesh, ph: rng.range(0, 6.28), hue: rng.range(0.3, 0.45), base: Float32Array.from({ length: pos.count }, (_, i) => pos.getY(i)) });
    }
  }

  update(t: number, night: number, cam: { target: THREE.Vector3; hz: number; sin: number; cos: number }): void {
    const vis = Math.max(0, (night - 0.7) / 0.3) * this.strength;
    const hh = cam.hz * cam.sin; // half the view height in world units on screen
    this.bands.forEach((b, k) => {
      b.mesh.visible = vis > 0.01;
      if (!b.mesh.visible) return;
      // Height y shows on screen as y * cos(elevation): place the hem in the upper part of the view.
      b.mesh.position.set(cam.target.x + Math.sin(t * 0.01 + b.ph) * 8, ((0.15 + k * 0.18) * hh + 3.7) / cam.cos, cam.target.z);
      const pos = b.geo.getAttribute('position') as THREE.BufferAttribute;
      // The whole curtain ripples: each column of vertices shifts up and down together.
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        pos.setY(i, b.base[i] + Math.sin(x * 0.07 + t * 0.12 + b.ph) * 1.6 + Math.sin(x * 0.19 - t * 0.07) * 0.6);
      }
      pos.needsUpdate = true;
      const shift = Math.sin(t * 0.02 + b.ph) * 0.5 + 0.5;
      b.mat.color.setHSL(b.hue + shift * 0.12 + (k === 2 ? 0.35 : 0), 0.8, 0.5);
      b.mat.opacity = vis * (0.3 - k * 0.07) * (0.7 + 0.3 * Math.sin(t * 0.05 + b.ph));
    });
  }
}
