// More things to see in the clearing: fourteen small stories, each with an arrival,
// visible progress, and a calm ending (see the notes in director.ts).
//
//  hockey            kids play pond hockey with two small goals
//  dog-sled          a team of dogs pulls a musher round a long curve
//  ice-sculptor      a block of ice is chiselled into a swan, star or bear
//  tree-haul         a fresh fir is carried (or sledded) to the cabin door
//  snowshoe-hike     hikers in single file, with poles and wide prints
//  family-photo      a family lines up by the decorated tree for a picture
//  snow-lanterns     kids stack snowball lanterns with a candle that glows at night
//  deer-feeding      a hay rack is filled, then deer wander in to eat
//  bird-watcher      binoculars, a notebook, and a bird that drops by
//  horse-ride        a horse and rider walk a slow loop
//  snow-igloo        kids carve a snow dome and crawl in and out
//  snow-picnic       cocoa and snow ice cream on a blanket
//  kite              a kite sways in the gusts (a calm walk when there is no wind)
//  claus-stroll      Santa or Mrs. Claus strolls by; kids gather, then everyone waves
//
// Rules of the house: seeded rng only, no per-frame allocation, props that exist
// at spawn are put together by the director, and anything that arrives later is
// carried in or built where you can see it.
import * as THREE from 'three';
import { RNG, lerp, clamp } from '../../engine/rng';
import { box, lam } from '../../engine/kit';
import { makeFigure, makeDog, makeSanta, makeMrsClaus, Walker, stride, arms, bend, arc, ball, canLeave, Figure, FigureOpts, HatStyle } from '../../engine/actors';
import type { Activity, ActivityDef, Obstacle, World } from '../../engine/world';
import { makeSled } from './core';
import { tripAt, tripLeg, type Leg } from './trips';

const SNOW = 0xf4f6ff;
const WOOD = 0x7a5230;
const DARK = 0x2a2a32;
const PI = Math.PI;
const TAU = PI * 2;
const sm = (u: number) => u * u * (3 - 2 * u);

// ---- Coroutine plumbing (same idea as play.ts) ----------------------------------------

interface Ctx {
  dt: number;
  t: number;
  self: Activity;
}
type Co = Generator<void, void, undefined>;

function* wait(c: Ctx, s: number): Co {
  for (let e = 0; e < s; e += c.dt) yield;
}
/** Like wait(), but cut short as soon as the activity is asked to wrap up. */
function* idle(c: Ctx, s: number): Co {
  for (let e = 0; e < s && !c.self.ending; e += c.dt) yield;
}
function* tween(c: Ctx, dur: number, fn: (u: number) => void): Co {
  for (let e = 0; e < dur; e += c.dt) {
    fn(e / dur);
    yield;
  }
  fn(1);
}
/** Yield until cond() holds (or `limit` seconds pass). */
function* until(c: Ctx, cond: () => boolean, limit = 30): Co {
  for (let e = 0; e < limit && !cond(); e += c.dt) yield;
}
function* walk(c: Ctx, k: Walker, x: number, z: number, each?: () => void, limit = 40): Co {
  k.goTo(x, z);
  for (let e = 0; e < limit && k.update(c.dt); e += c.dt) {
    each?.();
    yield;
  }
}
/** Ease arms, lean, crouch and tilt back to a calm stance. */
function* relax(c: Ctx, f: Figure, dur = 0.5): Co {
  const lx = f.armL.rotation.x;
  const rx = f.armR.rotation.x;
  const lz = f.armL.rotation.z;
  const rz = f.armR.rotation.z;
  const lean = f.torso.rotation.x;
  const crouch = (0.8 - f.torso.position.y) / 0.35;
  yield* tween(c, dur, (u) => {
    const v = 1 - sm(u);
    f.armL.rotation.x = lx * v;
    f.armR.rotation.x = rx * v;
    f.armL.rotation.z = lz * v;
    f.armR.rotation.z = rz * v;
    f.torso.rotation.x = lean * v;
    f.torso.position.y = 0.8 - crouch * v * 0.35;
  });
}

/** Scripts (plus an optional per-frame tick) become an Activity; done once every script returns. */
function act(tick: ((dt: number, t: number) => void) | null, ...scripts: Array<(c: Ctx) => Co>): Activity {
  const c = { dt: 0, t: 0 } as Ctx;
  const gens = scripts.map((s) => s(c));
  const fin = scripts.map(() => false);
  let settle = 0;
  const self: Activity = {
    update(dt, t) {
      if (self.done) return;
      c.dt = Math.min(dt, 0.1);
      c.t = t;
      let alive = false;
      for (let i = 0; i < gens.length; i++) {
        if (fin[i]) continue;
        if (gens[i].next().done) fin[i] = true;
        else alive = true;
      }
      tick?.(c.dt, t);
      if (!alive && (settle += c.dt) > 1.2) self.done = true;
    },
  };
  c.self = self;
  return self;
}

// ---- Shared bits ---------------------------------------------------------------------------

function mkKid(w: World, rng: RNG, x: number, z: number, home: Obstacle, o: FigureOpts = {}): Walker {
  const fig = makeFigure(rng, { scale: rng.range(0.68, 0.75), ...o });
  return new Walker(w, fig, x, z, { speed: rng.range(1.5, 2.4), stride: 0.42, sfx: 'snow', home });
}
function mkAdult(w: World, rng: RNG, x: number, z: number, home: Obstacle, o: FigureOpts = {}): Walker {
  return new Walker(w, makeFigure(rng, o), x, z, { speed: rng.range(1.4, 1.9), sfx: 'snow', home });
}
function rest(f: Figure): void {
  stride(f, 0);
  bend(f, 0);
  f.armL.rotation.z = f.armR.rotation.z = 0;
  f.legL.rotation.z = f.legR.rotation.z = 0;
  f.group.rotation.x = f.group.rotation.z = 0;
}
const ringX = (x: number, r: number, a: number) => x + Math.cos(a) * r;
const ringZ = (z: number, r: number, a: number) => z + Math.sin(a) * r;
function hold(w: World, k: Walker, o: THREE.Object3D, y = 1.0): void {
  w.cam.place(o, k.x + k.hx * 0.35, k.z + k.hz * 0.35, y * k.fig.group.scale.x);
}
const hat = (rng: RNG) => rng.pick<HatStyle>(['beanie', 'bobble', 'cap', 'hood']);
/** A group at (x, z), turned by yaw, added to the scene. */
function rigAt(w: World, x: number, z: number, yaw = 0): THREE.Group {
  const g = new THREE.Group();
  w.cam.place(g, x, z);
  g.rotation.y = yaw;
  w.scene.add(g);
  return g;
}
/** Point a figure at (x, z) without moving it. */
function look(f: Figure, x0: number, z0: number, x: number, z: number): void {
  f.group.rotation.y = Math.atan2(x - x0, z - z0);
}
/** Waving: right arm up, swaying. Call every frame. */
function wave(f: Figure, t: number, ph = 0): void {
  f.armR.rotation.x = -2.7;
  f.armR.rotation.z = Math.sin(t * 7 + ph) * 0.45 - 0.2;
}
/** A seated pose: knees forward, hips low. */
function sit(f: Figure, lean = 0.05): void {
  bend(f, lean, 1);
}

/** An unlit colour that brightens at night. `day` is its brightness by day (0..1). */
class Glow {
  readonly mat: THREE.MeshBasicMaterial;
  private base = new THREE.Color();
  constructor(hex: number, private day = 0.3) {
    this.mat = new THREE.MeshBasicMaterial({ color: hex });
    this.base.set(hex);
  }
  set(night: number): void {
    this.mat.color.copy(this.base).multiplyScalar(lerp(this.day, 1, clamp(night, 0, 1)));
  }
  /** Keep following the clock even after the activity has stopped updating. */
  follow(w: World, m: THREE.Object3D): void {
    m.onBeforeRender = () => this.set(w.night);
  }
}

/** A dog whose `torso` is a dummy (the director's bend() would otherwise float its body); the real one is `body`. */
function mkDog(rng: RNG): Figure & { body: THREE.Object3D } {
  const d = makeDog(rng);
  const body = d.torso;
  d.torso = new THREE.Group();
  return Object.assign(d, { body });
}

/** A small pool of tiny cubes that fly in arcs: chips of ice, puffs of snow. */
class Chips {
  private m: THREE.Mesh[] = [];
  private p: Float32Array;
  private life: Float32Array;
  private n = 0;
  constructor(w: World, color: number, count = 14) {
    this.p = new Float32Array(count * 6);
    this.life = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const b = box(0.1, 0.1, 0.1, color);
      b.castShadow = false;
      b.visible = false;
      w.scene.add(b);
      this.m.push(b);
    }
  }
  burst(x: number, y: number, z: number, count: number, rng: RNG, speed = 1.2): void {
    for (let k = 0; k < count; k++) {
      const i = this.n++ % this.m.length;
      this.p.set([x, y, z, rng.range(-0.7, 0.7) * speed, rng.range(1.2, 2.4), rng.range(-0.4, 0.9) * speed], i * 6);
      this.life[i] = rng.range(0.4, 0.7);
      this.m[i].visible = true;
    }
  }
  update(dt: number, w: World): void {
    const p = this.p;
    for (let i = 0; i < this.m.length; i++) {
      if (this.life[i] <= 0) continue;
      const j = i * 6;
      this.life[i] -= dt;
      p[j + 4] -= 9 * dt;
      p[j] += p[j + 3] * dt;
      p[j + 1] += p[j + 4] * dt;
      p[j + 2] += p[j + 5] * dt;
      if (this.life[i] <= 0 || p[j + 1] < 0) {
        this.life[i] = 0;
        this.m[i].visible = false;
        continue;
      }
      w.cam.place(this.m[i], p[j], p[j + 2], p[j + 1]);
    }
  }
}

/** A line with a fixed number of points, positions local to (ox, oz). Update with setPt. */
function makeLine(w: World, n: number, color: number, ox: number, oz: number, segments = false): THREE.Line {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  const mat = new THREE.LineBasicMaterial({ color });
  const l = segments ? new THREE.LineSegments(g, mat) : new THREE.Line(g, mat);
  l.frustumCulled = false;
  l.position.set(ox, 0, oz);
  w.scene.add(l);
  return l;
}
function setPt(l: THREE.Line, i: number, wx: number, y: number, wz: number): void {
  (l.geometry.getAttribute('position') as THREE.BufferAttribute).setXYZ(i, wx - l.position.x, y, wz - l.position.z);
}
function lineDone(l: THREE.Line): void {
  (l.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
}

/** A closed curve parametrised by distance, so things can ride along it evenly. */
class Track {
  readonly len: number;
  private n = 96;
  private px = new Float32Array(96);
  private pz = new Float32Array(96);
  private hx = new Float32Array(96);
  private hz = new Float32Array(96);
  private cum = new Float32Array(97);
  /** An open one-way route (a trip from one place to another): no wrapping, clamped at both ends. */
  private open: boolean;
  constructor(fn: (u: number) => { x: number; z: number }, open = false) {
    this.open = open;
    const n = this.n;
    for (let i = 0; i < n; i++) {
      const p = fn(open ? (i / (n - 1)) * TAU : (i / n) * TAU);
      this.px[i] = p.x;
      this.pz[i] = p.z;
    }
    for (let i = 0; i < n; i++) {
      const j = open ? Math.min(n - 1, i + 1) : (i + 1) % n;
      this.cum[i + 1] = this.cum[i] + Math.hypot(this.px[j] - this.px[i], this.pz[j] - this.pz[i]);
      const a = open ? Math.max(0, i - 1) : (i + n - 1) % n;
      const dx = this.px[j] - this.px[a];
      const dz = this.pz[j] - this.pz[a];
      const l = Math.hypot(dx, dz) || 1;
      this.hx[i] = dx / l;
      this.hz[i] = dz / l;
    }
    this.len = this.cum[n];
  }
  /** Position and heading at distance s along the loop (wraps). */
  at(s: number, out: { x: number; z: number; hx: number; hz: number }): void {
    const n = this.n;
    s = this.open ? Math.max(0, Math.min(this.len, s)) : ((s % this.len) + this.len) % this.len;
    let i = Math.min(n - 1, Math.floor((s / this.len) * n));
    while (i > 0 && this.cum[i] > s) i--;
    while (i < n - 1 && this.cum[i + 1] < s) i++;
    const j = this.open ? Math.min(n - 1, i + 1) : (i + 1) % n;
    const f = (s - this.cum[i]) / Math.max(1e-6, this.cum[i + 1] - this.cum[i]);
    out.x = lerp(this.px[i], this.px[j], f);
    out.z = lerp(this.pz[i], this.pz[j], f);
    const hx = lerp(this.hx[i], this.hx[j], f);
    const hz = lerp(this.hz[i], this.hz[j], f);
    const l = Math.hypot(hx, hz) || 1;
    out.hx = hx / l;
    out.hz = hz / l;
  }
}
/** An open route across the clearing (a one-way trip): a long, gently winding line through the centre, at a random angle. */
function crossing(rng: RNG, half0: number, wiggle: number, leg?: Leg | null): Track {
  const half = leg ? leg.half : half0;
  const yaw = leg ? leg.yaw : rng.range(0, TAU);
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);
  const ph = leg ? 0 : rng.range(0, TAU);
  return new Track((u) => {
    const a = (u / TAU) * 2 * half - half;
    const b = Math.sin((u / TAU) * 2 * Math.PI + ph) * wiggle;
    return { x: cy * a - sy * b, z: sy * a + cy * b };
  }, true);
}
type Pose = { x: number; z: number; hx: number; hz: number };
const newPose = (): Pose => ({ x: 0, z: 0, hx: 0, hz: 1 });

/** Four-legged animals (deer, horse) as a Figure: diagonal legs share the `stride` swing. */
interface Quad extends Figure {
  neck: THREE.Group;
  head: THREE.Group;
  tail: THREE.Group;
  legH: number;
  bodyH: number;
  /** The real body; `torso` is a dummy so the director's bend() can't move it. */
  body: THREE.Group;
}
interface QuadOpts {
  fur: number;
  leg?: number;
  len: number;
  wid: number;
  bodyH: number;
  legH: number;
  legT: number;
  neckLen: number;
  headW: number;
  headLen: number;
  tailLen: number;
  tailColor?: number;
  ears?: number;
}
function makeQuad(o: QuadOpts): Quad {
  const group = new THREE.Group();
  const torso = new THREE.Group();
  torso.position.y = o.legH;
  group.add(torso);
  const leg = (x: number, z: number) => {
    const p = new THREE.Group();
    p.position.set(x, o.legH, z);
    box(o.legT, o.legH, o.legT, o.leg ?? o.fur, 0, -o.legH, 0, p);
    group.add(p);
    return p;
  };
  const fx = o.wid * 0.3;
  const fz = o.len * 0.36;
  const legL = leg(-fx, fz);
  const armR = leg(fx, -fz);
  const legR = leg(fx, fz);
  const armL = leg(-fx, -fz);
  box(o.wid, o.bodyH, o.len, o.fur, 0, 0, 0, torso);
  const neck = new THREE.Group();
  neck.position.set(0, o.bodyH * 0.8, o.len / 2 - 0.08);
  torso.add(neck);
  box(o.headW * 0.8, o.neckLen, o.headW * 0.8, o.fur, 0, 0, 0, neck);
  const head = new THREE.Group();
  head.position.y = o.neckLen;
  neck.add(head);
  box(o.headW, o.headW, o.headLen, o.fur, 0, -o.headW * 0.2, o.headLen * 0.3, head);
  box(o.headW * 0.5, o.headW * 0.4, 0.08, 0x2a2024, 0, -o.headW * 0.1, o.headLen * 0.3 + o.headLen / 2, head);
  if (o.ears) {
    box(o.ears * 0.5, o.ears, o.ears * 0.3, o.fur, -o.headW * 0.32, o.headW * 0.6, 0, head);
    box(o.ears * 0.5, o.ears, o.ears * 0.3, o.fur, o.headW * 0.32, o.headW * 0.6, 0, head);
  }
  const tail = new THREE.Group();
  tail.position.set(0, o.bodyH * 0.75, -o.len / 2);
  tail.rotation.x = -0.35;
  torso.add(tail);
  box(0.12, 0.12, o.tailLen, o.tailColor ?? o.fur, 0, -0.06, -o.tailLen / 2, tail);
  return canLeave({ group, legL, legR, armL, armR, torso: new THREE.Group(), handY: o.legH, neck, head, tail, legH: o.legH, bodyH: o.bodyH, body: torso }, 'paw');
}

/** A tiny bird that flies in from off screen, lands on a perch, pecks, and flies off. */
class Bird {
  readonly g = new THREE.Group();
  private wl = new THREE.Group();
  private wr = new THREE.Group();
  private hd = new THREE.Group();
  private a = new THREE.Vector3();
  private b = new THREE.Vector3();
  private u = 1;
  private dur = 1;
  private h = 0;
  x = 0;
  y = 0;
  z = 0;
  flying = false;
  constructor(readonly w: World, rng: RNG, color: number) {
    const g = this.g;
    box(0.26, 0.22, 0.36, color, 0, 0.1, 0, g);
    box(0.1, 0.04, 0.22, color, 0, 0.18, -0.28, g);
    this.hd.position.set(0, 0.3, 0.15);
    g.add(this.hd);
    box(0.18, 0.17, 0.18, color, 0, -0.08, 0, this.hd);
    box(0.06, 0.05, 0.09, 0xe8a43a, 0, -0.04, 0.12, this.hd);
    const wing = rng.pick([0x5a3a2a, 0x3a3a44, color]);
    this.wl.position.set(-0.12, 0.22, 0);
    this.wr.position.set(0.12, 0.22, 0);
    box(0.16, 0.04, 0.28, wing, -0.08, 0, 0, this.wl);
    box(0.16, 0.04, 0.28, wing, 0.08, 0, 0, this.wr);
    g.add(this.wl, this.wr);
    g.scale.setScalar(rng.range(1, 1.25));
    g.visible = false;
    w.scene.add(g);
  }
  /** Fly from (x0, y0, z0) to (x1, y1, z1). */
  flyTo(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, speed = 5): void {
    this.a.set(x0, y0, z0);
    this.b.set(x1, y1, z1);
    this.u = 0;
    this.dur = Math.max(1, this.a.distanceTo(this.b) / speed);
    this.h = 0.6;
    this.flying = true;
    this.g.visible = true;
  }
  /** Returns true once a flight has finished. */
  update(dt: number, t: number, peck: boolean): boolean {
    let landed = false;
    if (this.flying) {
      this.u = Math.min(1, this.u + dt / this.dur);
      arc(this.a, this.b, this.h, this.u, this.g.position);
      this.x = this.g.position.x;
      this.z = this.g.position.z;
      this.y = this.g.position.y;
      this.w.cam.place(this.g, this.x, this.z, this.y);
      this.g.rotation.y = Math.atan2(this.b.x - this.a.x, this.b.z - this.a.z);
      const fl = Math.sin(t * 28) * (this.u < 1 ? 0.9 : 0);
      this.wl.rotation.z = fl;
      this.wr.rotation.z = -fl;
      if (this.u >= 1) {
        this.flying = false;
        landed = true;
        this.wl.rotation.z = this.wr.rotation.z = 0.2;
      }
    }
    this.hd.rotation.x = !this.flying && peck ? 0.7 * Math.max(0, Math.sin(t * 6)) : 0;
    return landed;
  }
  turn(a: number): void {
    this.g.rotation.y = a;
  }
}

// ======================================================================================
// 1. Pond hockey
// ======================================================================================

/** Something on skates: glides toward a target with soft acceleration, no steering needed. */
class Glider {
  hx = 0;
  hz = 1;
  tx: number;
  tz: number;
  v = 0;
  private phase: number;
  private acc = 0;
  private snd: number;
  constructor(readonly w: World, readonly fig: Figure, public x: number, public z: number, readonly vmax: number, ph: number) {
    this.tx = x;
    this.tz = z;
    this.phase = ph;
    this.snd = ph;
    w.scene.add(fig.group);
    this.place();
  }
  goTo(x: number, z: number): void {
    this.tx = x;
    this.tz = z;
  }
  get still(): boolean {
    return Math.hypot(this.tx - this.x, this.tz - this.z) < 0.5 && this.v < 0.3;
  }
  face(x: number, z: number): void {
    const l = Math.hypot(x - this.x, z - this.z) || 1;
    this.hx = (x - this.x) / l;
    this.hz = (z - this.z) / l;
    this.place();
  }
  update(dt: number): void {
    const dx = this.tx - this.x;
    const dz = this.tz - this.z;
    const d = Math.hypot(dx, dz);
    const want = d > 0.3 ? this.vmax * clamp(d / 2.2, 0.15, 1) : 0;
    this.v += (want - this.v) * Math.min(1, dt * 2.2);
    if (this.v > 0.08 && d > 0.05) {
      const k = Math.min(1, dt * 4);
      this.hx = lerp(this.hx, dx / d, k);
      this.hz = lerp(this.hz, dz / d, k);
      const hl = Math.hypot(this.hx, this.hz) || 1;
      this.hx /= hl;
      this.hz /= hl;
      const step = Math.min(d, this.v * dt);
      this.x += this.hx * step;
      this.z += this.hz * step;
      this.w.moved(step);
      this.phase += step * 1.5;
      stride(this.fig, Math.sin(this.phase) * 0.45);
      this.acc += step;
      if (this.acc > 0.5) {
        this.acc = 0;
        this.w.stamp(this.x, this.z, 0.9);
      }
      if ((this.snd -= dt) <= 0 && this.v > 0.8) {
        this.snd = 1.6;
        this.w.sound('swish', this.x, this.z);
      }
    } else stride(this.fig, 0);
    this.place();
  }
  place(): void {
    this.w.cam.place(this.fig.group, this.x, this.z);
    this.fig.group.rotation.y = Math.atan2(this.hx, this.hz);
  }
}

function makeGoal(g: THREE.Group, dir: number): void {
  const red = 0xc2453f;
  const net = 0xe4e6ee;
  box(0.09, 0.75, 0.09, red, 0, 0, -0.75, g);
  box(0.09, 0.75, 0.09, red, 0, 0, 0.75, g);
  box(0.09, 0.09, 1.6, red, 0, 0.7, 0, g);
  box(0.05, 0.7, 1.5, net, -dir * 0.55, 0, 0, g); // back net
  box(0.55, 0.05, 1.5, net, -dir * 0.27, 0.7, 0, g); // roof net
  box(0.55, 0.7, 0.04, net, -dir * 0.27, 0, -0.75, g);
  box(0.55, 0.7, 0.04, net, -dir * 0.27, 0, 0.75, g);
}

export const hockey: ActivityDef = {
  id: 'hockey',
  radius: 0.1,
  max: 1,
  weight: 1.3,
  needs: ['pond'],
  packUp: true,
  life: [80, 170],
  at: (w) => w.places.pond,
  spawn(w, _x, _z, rng) {
    const pond = w.places.pond;
    const px = pond.x;
    const pz = pond.z;
    const gx = pond.rx * 0.64;
    const goals: THREE.Group[] = [];
    for (const dir of [-1, 1]) {
      const g = rigAt(w, px + dir * gx, pz);
      makeGoal(g, dir);
      goals.push(g);
    }
    const kitCols = [0xc2453f, 0x35477d, 0x2f7f86, 0xd9a23a];
    const teamCol = [rng.pick(kitCols), 0xe0e0e8];
    // The tally: a plank on two posts at the rink's edge, one row of marks per team. The game ends at N goals.
    const N = rng.int(4, 6);
    const goalsBy = [0, 0];
    const marks: THREE.Mesh[][] = [[], []];
    {
      const tg = rigAt(w, px - 0.2, pz + pond.rz * 0.86);
      box(0.1, 1.2, 0.1, 0x7a5230, -1.0, 0, 0, tg);
      box(0.1, 1.2, 0.1, 0x7a5230, 1.0, 0, 0, tg);
      box(2.3, 0.62, 0.08, 0x9a7444, 0, 0.55, 0, tg);
      for (let t2 = 0; t2 < 2; t2++)
        for (let k = 0; k < Math.ceil(N * 0.8) + 1; k++) {
          const m = box(0.09, 0.22, 0.04, teamCol[t2], -0.9 + k * 0.28, 0.62 - t2 * 0.28, 0.07, tg);
          m.castShadow = false;
          m.visible = false;
          marks[t2].push(m);
        }
    }
    const puck = box(0.22, 0.07, 0.22, 0x16161c, 0, 0, 0, w.scene);
    puck.castShadow = false;
    let puckX = px;
    let puckZ = pz;
    w.cam.place(puck, puckX, puckZ);
    const clampRink = (p: { x: number; z: number }) => {
      const dx = (p.x - px) / (pond.rx * 0.78);
      const dz = (p.z - pz) / (pond.rz * 0.72);
      const d = Math.hypot(dx, dz);
      if (d > 1) {
        p.x = px + dx / d * pond.rx * 0.78;
        p.z = pz + dz / d * pond.rz * 0.72;
      }
      return p;
    };
    const ps: Glider[] = [];
    for (let i = 0; i < 4; i++) {
      const team = i >> 1;
      const fig = makeFigure(rng, { scale: rng.range(0.68, 0.78), coat: teamCol[team], hat: teamCol[team], hatStyle: rng.pick<HatStyle>(['beanie', 'bobble']) });
      box(0.05, 1.15, 0.05, 0xb08850, 0.02, -1.2, 0.12, fig.armR); // stick
      box(0.07, 0.07, 0.3, 0xb08850, 0.02, -1.25, 0.26, fig.armR); // blade
      const sx = px + (team ? 1.6 : -1.6);
      const sz = pz + (i & 1 ? 1.1 : -1.1);
      const gl = new Glider(w, fig, sx, sz, rng.range(2.4, 3.0), rng.range(0, 6));
      gl.face(px, pz);
      ps.push(gl);
    }
    const tmp = { x: 0, z: 0 };
    let dribbler: Glider | null = null;
    const putPuck = () => {
      if (dribbler) {
        puckX = lerp(puckX, dribbler.x + dribbler.hx * 0.9, 0.35);
        puckZ = lerp(puckZ, dribbler.z + dribbler.hz * 0.9, 0.35);
      }
      w.cam.place(puck, puckX, puckZ);
    };
    function* slidePuck(c: Ctx, x: number, z: number, speed = 4.2): Co {
      const x0 = puckX;
      const z0 = puckZ;
      const dur = Math.max(0.4, Math.hypot(x - x0, z - z0) / speed);
      yield* tween(c, dur, (u) => {
        puckX = lerp(x0, x, u);
        puckZ = lerp(z0, z, u);
      });
    }
    function* swing(c: Ctx, f: Figure): Co {
      yield* tween(c, 0.3, (u) => (f.armR.rotation.x = lerp(0.5, -0.9, sm(u))));
      yield* tween(c, 0.25, (u) => (f.armR.rotation.x = lerp(-0.9, 0, sm(u))));
    }
    const script = function* (c: Ctx): Co {
      yield* wait(c, rng.range(0.5, 2));
      let team = rng.int(0, 1);
      while (!c.self.ending && goalsBy[0] + goalsBy[1] < N) {
        const mine = [ps[team * 2], ps[team * 2 + 1]];
        const theirs = [ps[(1 - team) * 2], ps[(1 - team) * 2 + 1]];
        let holder = mine[rng.int(0, 1)];
        // Someone fetches the puck.
        holder.goTo(puckX - holder.hx * 0.8, puckZ - holder.hz * 0.8);
        yield* until(c, () => holder.still || Math.hypot(holder.x - puckX, holder.z - puckZ) < 1.2);
        dribbler = holder;
        const dir = team ? -1 : 1; // team 0 attacks +x
        for (let n = rng.int(2, 3); n > 0 && !c.self.ending; n--) {
          const mate = holder === mine[0] ? mine[1] : mine[0];
          const p = clampRink({ x: holder.x + dir * rng.range(1.2, 2.2), z: pz + rng.range(-1, 1) * pond.rz * 0.5 });
          mate.goTo(p.x, p.z);
          theirs.forEach((o, i) => o.goTo(clampRink({ x: p.x - dir * 1.4, z: p.z + (i ? 1.3 : -1.3) }).x, p.z + (i ? 1.3 : -1.3)));
          holder.goTo(holder.x + dir * 0.8, holder.z);
          yield* idle(c, 1.1);
          dribbler = null;
          holder.face(mate.x, mate.z);
          yield* swing(c, holder.fig);
          w.sound('tap', puckX, puckZ);
          yield* slidePuck(c, mate.x + mate.hx * 0.6, mate.z + mate.hz * 0.6);
          holder = mate;
          dribbler = holder;
          yield* idle(c, 0.5);
        }
        if (c.self.ending) break;
        // Carry it toward the goal and shoot.
        const goalX = px + dir * gx;
        holder.goTo(goalX - dir * 3.2, pz + rng.range(-0.7, 0.7));
        yield* until(c, () => holder.still, 14);
        dribbler = null;
        holder.face(goalX, pz);
        yield* swing(c, holder.fig);
        w.sound('tap', puckX, puckZ);
        yield* slidePuck(c, goalX - dir * 0.3, pz + rng.range(-0.3, 0.3), 5.5);
        w.sound('puff', puckX, puckZ);
        // Goal: a small cheer, everybody gets a moment to enjoy it.
        w.cue('finish', goalX, pz);
        const mk = marks[team][goalsBy[team]++];
        if (mk) mk.visible = true;
        for (const p of mine) p.goTo(p.x - dir * 0.5, p.z);
        yield* tween(c, 0.4, (u) => {
          arms(holder.fig, -2.8 * u);
          for (const p of mine) if (p !== holder) arms(p.fig, -2.2 * u);
        });
        yield* tween(c, 2.2, (u) => {
          holder.fig.armL.rotation.z = Math.sin(u * 30) * 0.3;
          holder.fig.armR.rotation.z = Math.sin(u * 30 + 1) * 0.3;
        });
        yield* tween(c, 0.5, (u) => {
          for (const p of mine) {
            p.fig.armL.rotation.x *= 1 - u * 0.2;
            p.fig.armR.rotation.x *= 1 - u * 0.2;
          }
        });
        for (const p of mine) rest(p.fig);
        // The other side fetches the puck from the net and brings it back to the middle.
        team = 1 - team;
        const taker = theirs[rng.int(0, 1)];
        taker.goTo(goalX - dir * 0.9, pz);
        yield* until(c, () => taker.still, 16);
        puckX = goalX - dir * 0.3;
        dribbler = taker;
        taker.goTo(px - dir * 0.5, pz);
        yield* until(c, () => taker.still, 20);
        dribbler = null;
        yield* idle(c, 0.6);
      }
      // Wrap up: everybody glides to a calm spot near the middle and stands.
      dribbler = null;
      ps.forEach((p, i) => {
        p.goTo(px + (i - 1.5) * 1.1, pz + (i & 1 ? 0.8 : -0.8));
      });
      yield* until(c, () => ps.every((p) => p.still), 14);
      ps.forEach((p) => rest(p.fig));
    };
    return act(
      (dt) => {
        for (const p of ps) p.update(dt);
        putPuck();
        void tmp;
      },
      script,
    );
  },
};

// ======================================================================================
// 2. Dog sled team
// ======================================================================================

export const dogSled: ActivityDef = {
  id: 'dog-sled',
  radius: 9,
  max: 1,
  weight: 0.8,
  packUp: true,
  life: [70, 150],
  at: (w, rng) => tripAt(w, rng, 9, 13, 20),
  spawn(w, cx, cz, rng) {
    // A one-way run across the clearing: the team sets off at one end and pulls up at the other.
    const track = crossing(rng, rng.range(8, 8.6), 1.2, tripLeg(w, cx, cz));
    const L = track.len;
    const pairs = rng.int(2, 3);
    const harness = rng.pick([0xc2453f, 0x2f7f86, 0xd9a23a]);
    const dogs: Figure[] = [];
    for (let i = 0; i < pairs * 2; i++) {
      const d = mkDog(rng);
      box(0.4, 0.14, 0.14, harness, 0, 0.42, 0.1, d.body);
      d.group.scale.setScalar(rng.range(0.92, 1.02));
      w.scene.add(d.group);
      dogs.push(d);
    }
    const sled = new THREE.Group();
    w.scene.add(sled);
    const wood = 0x8a5a3a;
    for (const sx of [-0.34, 0.34]) {
      box(0.07, 0.1, 2.5, 0x4a2f22, sx, 0, 0, sled);
      box(0.07, 0.16, 0.3, 0x4a2f22, sx, 0.08, 1.3, sled);
    }
    box(0.9, 0.07, 1.5, wood, 0, 0.12, 0.25, sled);
    box(0.06, 0.32, 1.5, wood, -0.42, 0.12, 0.25, sled);
    box(0.06, 0.32, 1.5, wood, 0.42, 0.12, 0.25, sled);
    box(0.5, 0.4, 0.9, rng.pick([0x35477d, 0x3f7a4a, 0xb5523a]), 0, 0.19, 0.1, sled);
    box(0.05, 1.0, 0.05, 0x5a3a2c, -0.38, 0.1, -1.0, sled);
    box(0.05, 1.0, 0.05, 0x5a3a2c, 0.38, 0.1, -1.0, sled);
    box(0.85, 0.05, 0.05, 0x5a3a2c, 0, 1.05, -1.0, sled);
    const musher = makeFigure(rng, { hatStyle: 'hood', scale: 1 });
    w.scene.add(musher.group);
    const lines = makeLine(w, pairs * 6, 0x3a2c2c, cx, cz, true);

    const a = newPose();
    const b = newPose();
    // Put an object at distance s along the loop, `off` to the side.
    const worldAt = (s: number, off: number, out: Pose) => {
      track.at(s, a);
      out.x = cx + a.x + a.hz * off;
      out.z = cz + a.z - a.hx * off;
      out.hx = a.hx;
      out.hz = a.hz;
    };
    const putAt = (g: THREE.Object3D, s: number, off = 0, y = 0) => {
      worldAt(s, off, b);
      w.cam.place(g, b.x, b.z, y);
      g.rotation.y = Math.atan2(b.hx, b.hz);
    };
    let s = 1.4; // the musher stands at the start line
    let travelled = 0;
    let v = 0;
    let braking = false;
    let stopAt = 0;
    let stillT = 0;
    let lastRun = 0;
    let lastPaw = 0;
    let snd = 0;
    const vmax = rng.range(2.4, 2.9);
    const tripLen = L - s - 3 - (pairs - 1) * 1.4 - 0.4; // the lead dogs stop just short of the end
    const pos = newPose();
    const pos2 = newPose();
    const self: Activity = {
      update(dt) {
        if (self.done) return;
        const d = Math.min(dt, 0.1);
        if (!braking && (self.ending || travelled > tripLen - 5)) {
          braking = true;
          stopAt = Math.min(travelled + 5, tripLen);
        }
        const left = stopAt - travelled;
        const want = braking ? (left > 0.08 ? vmax * clamp(left / 5, 0.12, 1) : 0) : vmax;
        v += (want - v) * Math.min(1, d * 1.2);
        if (braking && left <= 0.08) v = 0;
        const step = v * d;
        s += step;
        travelled += step;
        w.moved(step);
        const run = clamp(v / vmax, 0, 1);
        const ph = travelled * 4.2;
        putAt(sled, s, 0, 0);
        w.cam.place(sled, sled.position.x, sled.position.z, 0);
        for (let i = 0; i < dogs.length; i++) {
          const pair = i >> 1;
          const side = i & 1 ? 1 : -1;
          putAt(dogs[i].group, s + 2.9 + pair * 1.4, side * 0.38, Math.abs(Math.sin(ph + i * 0.9)) * 0.08 * run);
          stride(dogs[i], Math.sin(ph + i * 0.9) * 0.85 * run);
        }
        putAt(musher.group, s - 1.15, 0, 0.1);
        bend(musher, 0.12);
        arms(musher, -0.95);
        musher.legL.rotation.x = Math.sin(ph * 0.5) * 0.4 * run;
        musher.legR.rotation.x = 0;
        // Gangline: sled -> first pair -> next pair ... plus a short line to each dog.
        let n = 0;
        let px0: number;
        let pz0: number;
        worldAt(s + 1.3, 0, pos);
        px0 = pos.x;
        pz0 = pos.z;
        for (let p = 0; p < pairs; p++) {
          worldAt(s + 2.9 + p * 1.4, 0, pos);
          setPt(lines, n++, px0, 0.4, pz0);
          setPt(lines, n++, pos.x, 0.4, pos.z);
          for (const sd of [-1, 1]) {
            worldAt(s + 2.9 + p * 1.4, sd * 0.38, pos2);
            setPt(lines, n++, pos.x, 0.4, pos.z);
            setPt(lines, n++, pos2.x, 0.4, pos2.z);
          }
          px0 = pos.x;
          pz0 = pos.z;
        }
        lineDone(lines);
        // Runner lines in the snow, paw prints, a soft swish.
        if (travelled - lastRun > 0.4) {
          lastRun = travelled;
          for (const sd of [-0.34, 0.34]) {
            worldAt(s - 0.7, sd, pos);
            w.stamp(pos.x, pos.z, 0.85);
          }
        }
        if (travelled - lastPaw > 1.0) {
          lastPaw = travelled;
          for (const g of dogs) w.stamp(g.group.position.x, g.group.position.z, 0.55);
        }
        if (v > 0.8 && (snd -= d) <= 0) {
          snd = 1.3;
          w.sound('swish', sled.position.x, sled.position.z);
          w.sound('paw', dogs[0].group.position.x, dogs[0].group.position.z);
        }
        if (braking && v === 0 && (stillT += d) > 2) {
          arms(musher, 0);
          bend(musher, 0);
          musher.legL.rotation.x = 0;
          self.done = true;
        }
      },
    };
    return self;
  },
};

// ======================================================================================
// 3. Ice sculptor
// ======================================================================================

/** Seven rows (top first) of five columns; '#' stays, the rest is chiselled away. */
const ICE_SHAPES: Record<string, string[]> = {
  swan: ['##...', '.#...', '.#..#', '.####', '#####', '.###.', '#####'],
  star: ['..#..', '..#..', '#####', '.###.', '.###.', '.#.#.', '#...#'],
  bear: ['#...#', '#####', '.###.', '#####', '#####', '#####', '##.##'],
};

export const iceSculptor: ActivityDef = {
  id: 'ice-sculptor',
  radius: 3.2,
  max: 1,
  weight: 0.9,
  life: [60, 140],
  spawn(w, x, z, rng, home) {
    const shape = ICE_SHAPES[rng.pick(Object.keys(ICE_SHAPES))];
    const rig = rigAt(w, x, z);
    // The stand.
    box(1.9, 0.1, 1.2, 0x8a6a4a, 0, 0.78, 0, rig);
    for (const lx of [-0.8, 0.8]) for (const lz of [-0.45, 0.45]) box(0.1, 0.78, 0.1, 0x5a3a2c, lx, 0, lz, rig);
    // The block of ice: 5 x 7 x 2 cells.
    const mats = [lam(0xbfe0f2), lam(0xcfeaf8), lam(0xaed4ea)];
    const cells: { m: THREE.Mesh; keep: boolean; y: number; k: number }[] = [];
    for (let iy = 0; iy < 7; iy++)
      for (let ix = 0; ix < 5; ix++)
        for (let iz = 0; iz < 2; iz++) {
          const m = box(0.3, 0.3, 0.45, rng.pick(mats), (ix - 2) * 0.3, 0.88 + iy * 0.3, (iz - 0.5) * 0.45, rig);
          cells.push({ m, keep: shape[6 - iy][ix] === '#', y: iy, k: rng.range(0, 5) });
        }
    const carve = cells.filter((c) => !c.keep).sort((p, q) => q.y + q.k * 0.5 - (p.y + p.k * 0.5));
    const chips = new Chips(w, 0xdff3fb, 16);
    const artist = mkAdult(w, rng, x + 0.3, z + 1.55, home, { hatStyle: rng.pick<HatStyle>(['cap', 'beanie']) });
    box(0.05, 0.42, 0.05, 0x9aa0b0, 0, -1.0, 0.12, artist.fig.armL); // chisel
    box(0.24, 0.15, 0.15, WOOD, 0, -0.9, 0.06, artist.fig.armR); // mallet
    artist.face(x, z);
    const kid = rng.chance(0.55) ? mkKid(w, rng, x + 2.2, z + 1.7, home) : null;
    kid?.face(x, z);
    let finished = false;
    let removed = 0;
    const tap = () => {
      const f = artist.fig;
      const n = c0.self.ending ? 4 : rng.int(1, 2);
      for (let i = 0; i < n && removed < carve.length; i++) {
        const cell = carve[removed++];
        cell.m.visible = false;
        chips.burst(x + cell.m.position.x, cell.m.position.y, z + cell.m.position.z + 0.3, 3, rng);
      }
      w.sound('tap', x, z);
      void f;
    };
    const c0 = { self: null as unknown as Activity };
    const sculptor = function* (c: Ctx): Co {
      c0.self = c.self;
      const f = artist.fig;
      yield* wait(c, rng.range(0.5, 1.5));
      let taps = 0;
      while (removed < carve.length) {
        // Hold the chisel, swing the mallet.
        const fast = !!c.self.ending;
        yield* tween(c, fast ? 0.15 : 0.4, (u) => {
          bend(f, 0.12);
          f.armL.rotation.x = -1.25;
          f.armR.rotation.x = lerp(-0.6, -1.9, sm(u));
        });
        yield* tween(c, fast ? 0.1 : 0.2, (u) => (f.armR.rotation.x = lerp(-1.9, -1.25, u * u)));
        tap();
        taps++;
        yield* tween(c, fast ? 0.1 : 1.1, (u) => (f.armR.rotation.x = lerp(-1.25, -0.6, u)));
        // Now and then step back to look at the work.
        if (taps % 8 === 0 && !c.self.ending && removed < carve.length) {
          yield* relax(c, f, 0.4);
          yield* walk(c, artist, x + 0.3, z + 3.2);
          artist.face(x, z);
          yield* idle(c, rng.range(2, 4));
          yield* walk(c, artist, x + 0.3, z + 1.55);
          artist.face(x, z);
        }
      }
      // Polish what is left with a cloth: the cells brighten one by one.
      const shiny = lam(0xe6f6ff);
      const keepers = cells.filter((q) => q.keep);
      yield* tween(c, 0.4, (u) => bend(f, 0.12 * (1 - u)));
      for (let i = 0; i < keepers.length; i += 3) {
        f.armR.rotation.x = -1.3 + Math.sin(i * 1.7) * 0.15;
        f.armL.rotation.x = -0.6;
        for (let j = i; j < Math.min(keepers.length, i + 3); j++) keepers[j].m.material = shiny;
        yield* wait(c, 0.12);
      }
      w.cue('finish', x, z);
      yield* relax(c, f, 0.5);
      yield* walk(c, artist, x + 0.3, z + 3.0);
      artist.face(x, z);
      finished = true;
      yield* wait(c, 3);
      rest(f);
    };
    const watcher = function* (c: Ctx): Co {
      if (!kid) return;
      const f = kid.fig;
      while (!finished && !c.self.ending) {
        yield* idle(c, rng.range(3, 6));
        yield* tween(c, 0.5, (u) => bend(f, 0.18 * u));
        yield* idle(c, rng.range(1.5, 3));
        yield* tween(c, 0.5, (u) => bend(f, 0.18 * (1 - u)));
      }
      while (!finished) yield;
      rest(f);
      // Applause.
      for (let e = 0; e < 3; e += c.dt) {
        f.armL.rotation.x = f.armR.rotation.x = -1.3;
        f.armL.rotation.z = 0.1 + Math.max(0, Math.sin(e * 14)) * 0.35;
        f.armR.rotation.z = -f.armL.rotation.z;
        yield;
      }
      rest(f);
    };
    return act((dt) => chips.update(dt, w), sculptor, watcher);
  },
};

// ======================================================================================
// 4. Bringing home a Christmas tree
// ======================================================================================

/** A felled fir lying along z (butt toward +z), about 3 units long. */
function fellTree(parent: THREE.Object3D, rng: RNG): THREE.Group {
  const g = new THREE.Group();
  box(0.16, 0.16, 3.0, 0x5a3a2c, 0, 0, 0, g);
  const greens = [0x2f6a4a, 0x2a5f40, 0x37754f];
  for (let i = 0; i < 6; i++) {
    const r = 0.3 + i * 0.16;
    const zc = -1.2 + i * 0.42;
    box(r, r * 0.9, 0.5, rng.pick(greens), 0, 0.08 - r * 0.45, zc, g);
    if (i % 2) box(r * 0.8, 0.06, 0.44, SNOW, 0, 0.08 + r * 0.42, zc, g);
  }
  parent.add(g);
  return g;
}

export const treeHaul: ActivityDef = {
  id: 'tree-haul',
  radius: 4,
  max: 1,
  weight: 1,
  needs: ['door'],
  life: [30, 80],
  at(w, rng) {
    const door = w.places.door;
    const first = rng.chance(0.5) ? 1 : -1;
    for (const side of [first, -first]) {
      let ok = true;
      for (let i = 0; i <= 6 && ok; i++) {
        const u = i / 6;
        ok = w.isFree(lerp(door.x + side * 3.5, door.x, u), lerp(door.z + 7.4, door.z + 1.8, u), 0.7);
      }
      if (ok) return { x: door.x + side * 2.4, z: door.z + 5.0 };
    }
    return null;
  },
  spawn(w, x, _z, rng) {
    const door = w.places.door;
    const side = x > door.x ? 1 : -1;
    const sx = door.x + side * 3.5;
    const sz = door.z + 7.4;
    const ex = door.x;
    const ez = door.z - 0.2;
    const total = Math.hypot(ex - sx, ez - sz);
    const dx = (ex - sx) / total;
    const dz = (ez - sz) / total;
    const sledVariant = rng.chance(0.4);
    const head = makeFigure(rng, { hatStyle: hat(rng) });
    const tail = makeFigure(rng, { hatStyle: hat(rng), scale: rng.chance(0.5) ? 0.72 : 1 });
    w.scene.add(head.group, tail.group);
    const load = new THREE.Group();
    w.scene.add(load);
    const yaw = Math.atan2(dx, dz);
    let loadOff = 1.65;
    let behind = 3.3;
    let rope: THREE.Line | null = null;
    if (sledVariant) {
      load.add(makeSled(rng, false));
      const tree = fellTree(load, rng);
      tree.position.y = 0.3;
      loadOff = 2.5;
      behind = 4.2;
      rope = makeLine(w, 2, 0x3a2c2c, sx, sz);
    } else fellTree(load, rng);
    // Everyone starts in line, heading for the door.
    const pose = (f: Figure, b: number) => {
      f.group.rotation.y = yaw;
      return b;
    };
    pose(head, 0);
    pose(tail, behind);
    load.rotation.y = yaw;
    let s = 0;
    let v = 0;
    let acc = 0;
    let snd = 0;
    const put = (g: THREE.Object3D, back: number, y = 0) => w.cam.place(g, sx + dx * (s - back), sz + dz * (s - back), y);
    const place = (dt: number) => {
      const run = clamp(v / 1.5, 0, 1);
      const ph = s * 3.4;
      put(head.group, 0);
      put(tail.group, behind);
      put(load, loadOff, sledVariant ? 0 : 0.95);
      head.group.rotation.y = tail.group.rotation.y = load.rotation.y = yaw;
      stride(head, Math.sin(ph) * 0.6 * run);
      stride(tail, Math.sin(ph + 1) * 0.6 * run);
      if (sledVariant) {
        arms(head, -0.5, -0.5);
        arms(tail, -0.9, -0.9);
        bend(head, 0.1);
        bend(tail, 0.1);
        if (rope) {
          setPt(rope, 0, head.group.position.x + dx * 0.4, 1.0, head.group.position.z + dz * 0.4);
          setPt(rope, 1, load.position.x + dx * 0.9, 0.25, load.position.z + dz * 0.9);
          lineDone(rope);
        }
      } else {
        arms(head, -1.05, -1.05);
        arms(tail, -1.05, -1.05);
        bend(head, 0.05);
        bend(tail, 0.08);
      }
      acc += v * dt;
      if (acc > 0.7) {
        acc = 0;
        for (const f of [head, tail]) w.stamp(f.group.position.x, f.group.position.z, 0.95);
      }
      if (v > 0.5 && (snd -= dt) <= 0) {
        snd = 0.55;
        w.sound('snow', head.group.position.x, head.group.position.z);
      }
    };
    const script = function* (c: Ctx): Co {
      yield* wait(c, rng.range(0.5, 1.5));
      const go = function* (until_: number, vmax: number): Co {
        while (s < until_) {
          v += (vmax - v) * Math.min(1, c.dt * 1.5);
          s += v * c.dt;
          w.moved(v * c.dt);
          place(c.dt);
          yield;
        }
      };
      yield* go(total - 0.3, 1.5);
      // Stop at the door and knock; the door is opened for them.
      while (v > 0.05) {
        v *= 1 - Math.min(1, c.dt * 6);
        place(c.dt);
        yield;
      }
      v = 0;
      place(c.dt);
      yield* wait(c, 0.4);
      for (let i = 0; i < 2; i++) {
        yield* tween(c, 0.25, (u) => (head.armR.rotation.x = lerp(-1.05, -1.7, sm(u))));
        w.sound('wood', door.x, door.z);
        yield* tween(c, 0.2, (u) => (head.armR.rotation.x = lerp(-1.7, -1.05, sm(u))));
      }
      yield* wait(c, 1.4);
      // In they go, one by one: the leader, then the tree, then the last pair of hands.
      let hidHead = false;
      let hidLoad = false;
      while (s < total + behind + 0.2) {
        v += (1.1 - v) * Math.min(1, c.dt * 2);
        s += v * c.dt;
        place(c.dt);
        if (!hidHead && s >= total + 0.3) (hidHead = true), (head.group.visible = false);
        if (!hidLoad && s >= total + loadOff - 1.5) (hidLoad = true), (load.visible = false), rope && (rope.visible = false);
        yield;
      }
      tail.group.visible = false;
      w.cue('finish', door.x, door.z);
      // Inside, the tree gets stood up: a few moments later it glows in the window.
      const win = (door as unknown as { win?: { x: number; z: number; lit?: boolean } }).win;
      if (win && !win.lit) {
        win.lit = true;
        yield* wait(c, rng.range(4, 7));
        const g = new THREE.Group();
        w.cam.place(g, win.x, win.z, 0.62);
        w.scene.add(g);
        for (let i = 0; i < 4; i++) box(0.62 - i * 0.14, 0.2, 0.62 - i * 0.14, [0x2f6a4a, 0x37754f][i & 1], 0, i * 0.17, 0, g).castShadow = false;
        for (let i = 0; i < 5; i++) box(0.07, 0.07, 0.07, treeBulbs[i % treeBulbs.length].mat, -0.18 + (i % 3) * 0.17, 0.12 + (i % 4) * 0.15, 0.1, g).castShadow = false;
        box(0.1, 0.1, 0.1, treeBulbs[0].mat, 0, 0.7, 0, g).castShadow = false;
        yield* wait(c, 0.1);
      }
    };
    const treeBulbs = [0xff4a3a, 0xffd23a, 0x4ad07a, 0xfff0a0].map((h) => ({ mat: new THREE.MeshBasicMaterial({ color: h }) }));
    return act(null, script);
  },
};

// ======================================================================================
// 5. Snowshoe hikers
// ======================================================================================

/** Shortest-way blend between two headings. */
function turnTo(from: number, to: number, f: number): number {
  const d = ((((to - from + PI) % TAU) + TAU) % TAU) - PI;
  return from + d * f;
}

export const snowshoeHike: ActivityDef = {
  id: 'snowshoe-hike',
  radius: 8,
  max: 1,
  weight: 1,
  life: [60, 140],
  at: (w, rng) => tripAt(w, rng, 8, 10, 17),
  spawn(w, cx, cz, rng) {
    // A one-way hike across the clearing: they set off from one side and end on the other, looking out at the view.
    const track = crossing(rng, rng.range(7, 7.6), 1.6, tripLeg(w, cx, cz));
    const L = track.len;
    const n = rng.int(3, 4);
    const hikers: Figure[] = [];
    const pack = [0xc2453f, 0x2f7f86, 0xd9a23a, 0x3f7a4a];
    for (let i = 0; i < n; i++) {
      const f = makeFigure(rng, { hatStyle: hat(rng), scale: i > 0 && rng.chance(0.25) ? 0.78 : 1 });
      for (const arm of [f.armL, f.armR]) box(0.04, 1.35, 0.04, 0x9aa0b0, 0, -1.55, 0.06, arm); // trekking poles
      for (const leg of [f.legL, f.legR]) {
        box(0.34, 0.05, 0.8, 0x8a6a3a, 0, -0.84, 0.2, leg); // snowshoe frame
        box(0.2, 0.06, 0.5, 0xc9a870, 0, -0.84, 0.2, leg);
      }
      box(0.5, 0.62, 0.3, rng.pick(pack), 0, 0.1, -0.38, f.torso);
      f.legL.rotation.z = -0.1;
      f.legR.rotation.z = 0.1;
      w.scene.add(f.group);
      hikers.push(f);
    }
    const dog = rng.chance(0.35) ? mkDog(rng) : null;
    if (dog) w.scene.add(dog.group);
    const gap = 1.9;
    let s = (n - 1) * gap + 0.1; // the last hiker starts at the start of the route
    let travelled = 0;
    let v = 0;
    let vt = 0;
    let fv = 0; // how much they have turned to face the view
    let lastPrint = 0;
    let flip = 1;
    const viewYaw = Math.atan2(rng.range(-0.6, 0.6), -1);
    const total = L - s - 0.3;
    const p = newPose();
    const tick = (dt: number) => {
      v += (vt - v) * Math.min(1, dt * 1.5);
      if (vt === 0 && v < 0.04) v = 0;
      const step = v * dt;
      s += step;
      travelled += step;
      w.moved(step);
      const run = clamp(v / 1.15, 0, 1);
      for (let i = 0; i < n; i++) {
        track.at(s - i * gap, p);
        const f = hikers[i];
        w.cam.place(f.group, cx + p.x, cz + p.z);
        f.group.rotation.y = turnTo(Math.atan2(p.hx, p.hz), viewYaw, fv);
        const g = travelled * 3.0 + i * 0.7;
        stride(f, Math.sin(g) * 0.55 * run);
        f.legL.rotation.z = -0.1;
        f.legR.rotation.z = 0.1;
        if (fv < 0.01) bend(f, 0.06 * run);
      }
      if (dog) {
        track.at(s - 0.9, p);
        w.cam.place(dog.group, cx + p.x + p.hz * 0.9, cz + p.z - p.hx * 0.9);
        dog.group.rotation.y = Math.atan2(p.hx, p.hz);
        stride(dog, Math.sin(travelled * 5) * 0.7 * run);
      }
      // Wide, oval prints: one pair per step, each hiker in turn.
      if (travelled - lastPrint > 0.55) {
        lastPrint = travelled;
        flip = -flip;
        for (let i = 0; i < n; i++) {
          track.at(s - i * gap, p);
          w.stamp(cx + p.x + p.hz * 0.2 * flip, cz + p.z - p.hx * 0.2 * flip, 0.95, 1);
        }
        if (v > 0.5) w.sound('snow', cx + p.x, cz + p.z);
      }
    };
    const script = function* (c: Ctx): Co {
      yield* wait(c, rng.range(0.5, 1.5));
      vt = 1.15;
      // Halfway: a stop, the leader points something out and the rest catch up.
      while (travelled < total * 0.5 && !c.self.ending) yield;
      if (!c.self.ending) {
        vt = 0;
        yield* until(c, () => v === 0, 6);
        yield* tween(c, 0.6, (u) => {
          fv = u;
          hikers[0].armR.rotation.x = -1.6 * u;
        });
        yield* idle(c, rng.range(3, 5));
        yield* tween(c, 0.6, (u) => {
          fv = 1 - u;
          hikers[0].armR.rotation.x = -1.6 * (1 - u);
        });
        vt = 1.15;
      }
      while (travelled < total && !c.self.ending) yield;
      // End of the walk: they stop in a line and take in the view.
      vt = 0;
      yield* until(c, () => v === 0, 8);
      yield* tween(c, 0.8, (u) => (fv = u));
      for (let i = 0; i < n; i++) arms(hikers[i], 0);
      hikers[n - 1].armR.rotation.x = -2.6;
      yield* wait(c, 4);
      for (const f of hikers) (f.armL.rotation.x = f.armR.rotation.x = 0), stride(f, 0);
    };
    return act(tick, script);
  },
};

// ======================================================================================
// 6. Family photo by the decorated tree
// ======================================================================================

export const familyPhoto: ActivityDef = {
  id: 'family-photo',
  radius: 4,
  max: 1,
  weight: 1.1,
  needs: ['tree'],
  life: [40, 90],
  at(w) {
    const t = w.places.tree;
    return { x: t.x, z: t.z + t.rz + 4.6 };
  },
  spawn(w, x, _z, rng, home) {
    const t = w.places.tree;
    const fz = t.z + t.rz + 1.1;
    const n = rng.int(3, 5);
    const crew: Walker[] = [];
    const adultN = n >= 4 && rng.chance(0.3) ? 3 : 2;
    for (let i = 0; i < n; i++) {
      const adult = i < adultN;
      const px = adult ? x + (i - (adultN - 1) / 2) * 1.6 : x + (i - adultN - (n - adultN - 1) / 2) * 1.2;
      const k = adult ? mkAdult(w, rng, px, fz, home) : mkKid(w, rng, px, fz + 0.65, home);
      k.face(x, fz + 5);
      crew.push(k);
    }
    const dog = rng.chance(0.4) ? new Walker(w, mkDog(rng), x + 1.9, fz + 0.9, { speed: 3, sfx: 'paw', prints: 0.5, home }) : null;
    dog?.face(x, fz + 5);
    const shooter = mkAdult(w, rng, x, fz + 4.8, home, { hatStyle: hat(rng) });
    shooter.face(x, fz);
    // The camera hangs from a strap and is lifted to the eye for each shot.
    const camG = new THREE.Group();
    camG.position.set(0, 0.5, 0.3);
    shooter.fig.torso.add(camG);
    box(0.32, 0.22, 0.2, DARK, 0, 0, 0, camG);
    box(0.12, 0.12, 0.1, 0x9aa0b0, 0, 0.05, 0.12, camG);
    const flashMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const flash = box(0.3, 0.3, 0.1, flashMat, 0, 0.1, 0.2, camG);
    flash.castShadow = false;
    flash.visible = false;
    let pose = 0; // 0 waiting, 1 smile, 2 flash, 3 relaxed, 4 leaning in to look
    let jump = 0;
    const tgt = (f: Figure, lx: number, rx: number, lean: number, dt: number) => {
      const k = Math.min(1, dt * 7);
      f.armL.rotation.x += (lx - f.armL.rotation.x) * k;
      f.armR.rotation.x += (rx - f.armR.rotation.x) * k;
      f.torso.rotation.x += (lean - f.torso.rotation.x) * k;
    };
    const tick = (dt: number, tm: number) => {
      for (let i = 0; i < crew.length; i++) {
        const k = crew[i];
        const adult = i < adultN;
        const f = k.fig;
        const sway = Math.sin(tm * 1.3 + i * 1.9);
        let y = 0;
        if (pose === 0) tgt(f, 0, 0, 0, dt);
        else if (pose === 1) tgt(f, adult ? -0.45 : 0, adult ? -0.45 : 0, 0, dt);
        else if (pose === 2) {
          tgt(f, adult ? -2.6 : -2.9, adult ? -0.45 : -2.9, 0, dt);
          if (!adult) y = Math.abs(Math.sin(jump * 9)) * 0.35 * Math.max(0, 1 - jump / 1.2);
        } else if (pose === 3) tgt(f, 0, 0, 0, dt);
        else tgt(f, 0, 0, 0.14, dt);
        f.group.rotation.z = pose === 0 || pose === 3 ? sway * 0.03 : 0;
        k.place(y);
      }
      if (pose === 2) jump += dt;
      dog?.place();
    };
    const photog = function* (c: Ctx): Co {
      const f = shooter.fig;
      yield* wait(c, rng.range(1.5, 3));
      for (let take = rng.int(1, 2); take > 0; take--) {
        pose = 1;
        yield* tween(c, 0.7, (u) => {
          camG.position.set(0, lerp(0.5, 1.02, sm(u)), lerp(0.3, 0.4, u));
          arms(f, -1.35 * u);
          bend(f, 0.05 * u);
        });
        yield* wait(c, 0.8);
        // Three beats: a raised hand each time.
        for (let beat = 0; beat < 3; beat++) {
          yield* tween(c, 0.3, (u) => (f.armL.rotation.x = lerp(-1.35, -2.9, sm(u))));
          yield* tween(c, 0.3, (u) => (f.armL.rotation.x = lerp(-2.9, -1.35, sm(u))));
          yield* wait(c, c.self.ending ? 0.1 : 0.4);
        }
        // Flash.
        flash.visible = true;
        pose = 2;
        jump = 0;
        w.sound('tap', x, fz + 4.8);
        yield* wait(c, 0.14);
        flash.visible = false;
        yield* wait(c, 1.6);
        pose = 3;
        yield* tween(c, 0.5, (u) => {
          camG.position.y = lerp(1.02, 0.5, sm(u));
          arms(f, -1.35 * (1 - u));
          bend(f, 0.05 * (1 - u));
        });
        yield* wait(c, 1);
        if (c.self.ending) break;
      }
      // Walk over and show them the picture.
      yield* walk(c, shooter, x + 0.4, fz + 2.2);
      shooter.face(x, fz);
      w.cue('finish', x, fz);
      pose = 4;
      yield* tween(c, 0.5, (u) => {
        arms(f, -0.9 * u, -0.4 * u);
        camG.position.set(0, lerp(0.5, 0.75, u), 0.35);
      });
      yield* idle(c, 2.5);
      // Everyone is pleased; a wave, and they are done.
      pose = 3;
      yield* tween(c, 0.5, (u) => (camG.position.y = lerp(0.75, 0.5, u)));
      for (let e = 0; e < 2.5; e += c.dt) {
        wave(crew[0].fig, c.t);
        wave(crew[crew.length - 1].fig, c.t, 1.3);
        yield;
      }
      for (const k of crew) rest(k.fig);
      rest(f);
    };
    return act(tick, photog);
  },
};

// ======================================================================================
// 7. Snow lanterns at dusk
// ======================================================================================

export const snowLanterns: ActivityDef = {
  id: 'snow-lanterns',
  radius: 3.4,
  max: 2,
  weight: 1,
  life: [60, 140],
  spawn(w, x, z, rng, home) {
    const nk = rng.int(2, 3);
    const px = x - 2.6;
    const pz = z + 1.0;
    // The heap the kids take snow from.
    const heap = new THREE.Group();
    w.cam.place(heap, px, pz);
    box(1.3, 0.6, 1.0, SNOW, 0, 0, 0, heap);
    box(0.9, 0.5, 0.8, SNOW, 0.55, 0, 0.3, heap);
    box(0.7, 0.4, 0.6, SNOW, -0.5, 0, 0.4, heap);
    w.scene.add(heap);
    const candleMat = lam(0xf4ecd0);
    const flameGlow = new Glow(0xffc050, 0.4);
    const haloGlow = new Glow(0xff9a3a, 0.2);
    interface Slot {
      x: number;
      y: number;
      z: number;
      size: number;
      m: THREE.Mesh;
    }
    const lanterns = Array.from({ length: nk }, (_, i) => {
      const lx = x + (i - (nk - 1) / 2) * 1.8 + 0.5;
      const lz = z - 0.9 + (i % 2) * 0.7;
      const spec: [number, number, number, number][] = [
        [-0.34, 0.25, 0.02, 0.5],
        [0.34, 0.25, 0.02, 0.5],
        [0, 0.25, -0.34, 0.5],
        [0, 0.74, -0.1, 0.5],
        [0, 1.17, -0.1, 0.36],
      ];
      const slots: Slot[] = spec.map(([dx, y, dz, size]) => {
        const m = box(size, size, size, SNOW, 0, 0, 0, w.scene);
        m.visible = false;
        return { x: lx + dx, y, z: lz + dz, size, m };
      });
      const flame = box(0.12, 0.16, 0.12, flameGlow.mat, 0, 0, 0, w.scene);
      const halo = box(0.34, 0.3, 0.2, haloGlow.mat, 0, 0, 0, w.scene);
      flame.castShadow = halo.castShadow = false;
      flame.visible = halo.visible = false;
      flameGlow.follow(w, flame);
      haloGlow.follow(w, halo);
      w.cam.place(flame, lx, lz + 0.14, 0.42);
      w.cam.place(halo, lx, lz - 0.04, 0.28);
      return { lx, lz, slots, flame, halo };
    });
    const builder = (i: number) =>
      function* (c: Ctx): Co {
        const L = lanterns[i];
        const k = mkKid(w, rng, px + rng.range(-0.8, 0.8), pz + rng.range(0.9, 1.6), home);
        const candle = box(0.1, 0.26, 0.1, candleMat, 0, -0.78, 0.08, k.fig.armR); // pocketed until the end
        yield* wait(c, rng.range(0, 3));
        for (const sl of L.slots) {
          if (c.self.ending && sl === L.slots[0]) return; // nothing started: nothing to finish
          if (c.self.ending) k.speed = Math.max(k.speed, 3.4);
          yield* walk(c, k, px + rng.range(-0.3, 0.3), pz + 0.9);
          k.face(px, pz);
          yield* tween(c, 0.5, (u) => bend(k.fig, 0.4 * u, 0.7 * u));
          w.sound('snow', k.x);
          sl.m.visible = true;
          rest(k.fig);
          yield* walk(c, k, L.lx + rng.range(-0.1, 0.1), L.lz + 1.2, () => {
            hold(w, k, sl.m, 0.7);
            arms(k.fig, -1.0);
          });
          k.face(sl.x, sl.z);
          const bx = sl.m.position.x;
          const bz = sl.m.position.z;
          const by = sl.m.position.y;
          const lift = sl.y > 0.5 ? 0.35 : 0.1;
          yield* tween(c, 0.6, (u) => {
            bend(k.fig, 0.3 * u, 0.2 * u);
            arms(k.fig, -1.0 + 0.3 * u);
            w.cam.place(sl.m, lerp(bx, sl.x, sm(u)), lerp(bz, sl.z, sm(u)), lerp(by, sl.y, sm(u)) + Math.sin(u * PI) * lift);
          });
          w.sound('puff', sl.x, sl.z);
          rest(k.fig);
          yield* wait(c, 0.3);
        }
        // Light the candle inside: kneel, set it down, a tiny glow.
        yield* walk(c, k, L.lx, L.lz + 1.1);
        k.face(L.lx, L.lz);
        yield* tween(c, 0.6, (u) => {
          bend(k.fig, 0.3 * u, 0.8 * u);
          arms(k.fig, -1.1 * u);
        });
        w.scene.add(candle);
        candle.position.set(0, 0, 0);
        w.cam.place(candle, L.lx, L.lz + 0.14, 0.13);
        yield* wait(c, 0.6);
        L.flame.visible = true;
        L.halo.visible = true;
        w.sound('chime', L.lx, L.lz);
        w.cue('finish', L.lx, L.lz);
        yield* wait(c, 0.8);
        yield* relax(c, k.fig, 0.6);
        yield* idle(c, rng.range(3, 6));
        rest(k.fig);
      };
    return act(null, ...Array.from({ length: nk }, (_, i) => builder(i)));
  },
};

// ======================================================================================
// 8. Feeding the deer
// ======================================================================================

/** A point just outside the view on the side of `x`, for things that wander in and out. */
function edgeOf(w: World, x: number, z: number, rng: RNG): { x: number; z: number } {
  const side = x < w.cam.target.x ? -1 : 1;
  return { x: w.cam.target.x + side * (w.cam.hx + 3), z: clamp(z + rng.range(-3, 3), w.cam.target.z - w.cam.hz + 2, w.cam.target.z + w.cam.hz - 2) };
}

export const deerFeeding: ActivityDef = {
  id: 'deer-feeding',
  radius: 4.2,
  max: 1,
  weight: 0.9,
  life: [80, 160],
  spawn(w, x, z, rng, home) {
    // The rack: a long trough on two posts, with hay heaped in it.
    const rig = rigAt(w, x, z);
    const plank = 0x8a6a4a;
    box(0.12, 1.0, 0.12, WOOD, -1.1, 0, 0, rig);
    box(0.12, 1.0, 0.12, WOOD, 1.1, 0, 0, rig);
    box(2.5, 0.1, 0.7, plank, 0, 0.55, 0, rig);
    box(2.5, 0.28, 0.07, plank, 0, 0.62, 0.36, rig);
    box(2.5, 0.28, 0.07, plank, 0, 0.62, -0.36, rig);
    box(0.07, 0.28, 0.7, plank, -1.25, 0.62, 0, rig);
    box(0.07, 0.28, 0.7, plank, 1.25, 0.62, 0, rig);
    const hayCol = 0xd8b85a;
    const hay = new THREE.Group();
    hay.position.set(0, 0.62, 0);
    hay.scale.y = 0.12;
    box(2.2, 0.5, 0.56, hayCol, 0, 0, 0, hay);
    rig.add(hay);
    // The bales: three slabs on a base. Each trip takes the top slab.
    const bx = x - 3.0;
    const bz = z + 0.4;
    const bales = rigAt(w, bx, bz);
    box(1.1, 0.5, 0.75, 0xc9a24a, 0, 0, 0, bales);
    const slabs = [0, 1, 2].map((i) => box(0.95, 0.18, 0.62, i % 2 ? 0xd8b85a : 0xcfae52, 0, 0.5 + i * 0.18, 0, bales));
    const feeder = mkAdult(w, rng, bx + 0.3, bz + 1.5, home, { hatStyle: rng.pick<HatStyle>(['beanie', 'cap']) });
    const carried = new THREE.Group();
    w.scene.add(carried);
    const slabHeld = box(0.95, 0.18, 0.62, hayCol, 0, 0, 0, carried);
    carried.visible = false;
    void slabHeld;
    // The deer wait off screen, hidden, and wander in once there is hay.
    const n = rng.int(2, 3);
    const fur = rng.pick([0x9a6a3e, 0x8a5e38, 0xa87848]);
    const stag = rng.int(0, n - 1);
    const herd: { wk: Walker; q: Quad }[] = [];
    for (let i = 0; i < n; i++) {
      const q = makeQuad({ fur, leg: 0x6a4a30, len: 1.5, wid: 0.5, bodyH: 0.62, legH: 0.9, legT: 0.11, neckLen: 0.75, headW: 0.26, headLen: 0.5, tailLen: 0.2, tailColor: 0xf0e8dc, ears: 0.2 });
      box(0.4, 0.3, 0.5, 0xe8dcc8, 0, -0.1, 0, q.body).scale.set(0.85, 0.5, 0.85);
      if (i === stag)
        for (const sx of [-1, 1]) {
          box(0.05, 0.5, 0.05, 0xd8c8a8, sx * 0.1, 0.15, -0.02, q.head);
          box(0.05, 0.05, 0.22, 0xd8c8a8, sx * 0.1, 0.45, 0.06, q.head);
        }
      q.group.scale.setScalar(rng.range(0.88, 1.0));
      const e = edgeOf(w, x, z, rng);
      const wk = new Walker(w, q, e.x, e.z, { speed: rng.range(1.2, 1.6), stride: 0.8, sfx: 'paw', prints: 0.6, home });
      q.group.visible = false;
      q.neck.rotation.x = 0.4;
      herd.push({ wk, q });
    }
    let loads = 0;
    let eating = 0;
    let gone = 0;
    let level = 0.12;
    const spots = [-0.95, 0.05, 1.0];
    const out = new THREE.Vector3();
    const from = new THREE.Vector3();
    const to = new THREE.Vector3(x, 0.8, z);

    const filler = function* (c: Ctx): Co {
      const k = feeder;
      const f = k.fig;
      yield* wait(c, rng.range(0.5, 2));
      for (let trip = 0; trip < slabs.length; trip++) {
        if (c.self.ending && trip === 0) break;
        const slab = slabs[slabs.length - 1 - trip];
        yield* walk(c, k, bx + 0.2, bz + 1.1);
        k.face(bx, bz);
        yield* tween(c, 0.5, (u) => bend(f, 0.4 * u, 0.5 * u));
        // The slab comes off the stack and into their arms.
        slab.visible = false;
        carried.visible = true;
        rest(f);
        yield* walk(c, k, x + rng.range(-0.5, 0.5), z + 1.25, () => {
          hold(w, k, carried, 0.8);
          arms(f, -1.1);
        });
        k.face(x, z);
        from.copy(carried.position);
        yield* tween(c, 0.7, (u) => {
          bend(f, 0.25 * u, 0.1 * u);
          arc(from, to, 0.4, sm(u), out);
          w.cam.place(carried, out.x, out.z, out.y);
        });
        carried.visible = false;
        w.sound('puff', x, z);
        loads++;
        const lv0 = level;
        yield* tween(c, 0.8, (u) => (level = lerp(lv0, 0.3 + 0.28 * (trip + 1), u)));
        rest(f);
        yield* wait(c, 0.4);
      }
      // Step back and watch.
      yield* walk(c, k, x - 1.6, z + 2.7);
      k.face(x + 0.5, z + 1.2);
      yield* until(c, () => gone >= n || !!c.self.ending, 90);
      yield* relax(c, f, 0.4);
      rest(f);
    };
    const deerFor = (i: number) =>
      function* (c: Ctx): Co {
        const { wk, q } = herd[i];
        yield* until(c, () => loads >= 2 || !!c.self.ending, 90);
        if (c.self.ending && loads < 2) {
          gone++;
          return;
        }
        yield* wait(c, i * 3 + rng.range(0, 2));
        q.group.visible = true;
        q.neck.rotation.x = 0.4;
        yield* walk(c, wk, x + spots[i], z + 1.35, undefined, 60);
        wk.face(x, z);
        eating++;
        const stay = rng.range(18, 30);
        for (let e = 0; e < stay && !c.self.ending; e += c.dt) {
          // Head down to the hay, a chew, and now and then a look around.
          const lookUp = Math.sin(c.t * 0.35 + i * 2.1) > 0.9;
          const want = lookUp ? 0.5 : 2.1 + Math.sin(c.t * 3 + i) * 0.12;
          q.neck.rotation.x += (want - q.neck.rotation.x) * Math.min(1, c.dt * 4);
          if (!lookUp && Math.sin(c.t * 3 + i) > 0.97) w.sound('puff', wk.x, wk.z);
          yield;
        }
        eating--;
        q.neck.rotation.x = 0.4;
        // Drift away the way they came.
        const e = edgeOf(w, x, z, rng);
        wk.goTo(e.x, e.z);
        for (let t = 0; t < 60 && wk.update(c.dt) && w.cam.sees(wk.x, wk.z, 2); t += c.dt) yield;
        q.group.visible = false;
        gone++;
      };
    return act(
      (dt) => {
        if (eating) level = Math.max(0.35, level - dt * 0.012 * eating);
        hay.scale.y = level;
      },
      filler,
      ...herd.map((_, i) => deerFor(i)),
    );
  },
};

// ======================================================================================
// 9. Bird watcher
// ======================================================================================

export const birdWatcher: ActivityDef = {
  id: 'bird-watcher',
  radius: 3.6,
  max: 1,
  weight: 0.9,
  life: [60, 130],
  spawn(w, x, z, rng, home) {
    // A stump the bird will land on.
    const sx = x + rng.pick([-1, 1]) * 2.7;
    const sz = z - 0.9;
    const stump = rigAt(w, sx, sz);
    box(0.7, 0.5, 0.7, 0x6a4a34, 0, 0, 0, stump);
    box(0.76, 0.1, 0.76, SNOW, 0, 0.5, 0, stump);
    const k = mkAdult(w, rng, x, z + 0.6, home, { hatStyle: 'beanie', coat: rng.pick([0x3f7a4a, 0x8a5a3a, 0x35477d]) });
    const f = k.fig;
    // Binoculars on a strap (lifted to the eyes), a notebook in the left hand.
    const bino = new THREE.Group();
    bino.position.set(0, 0.5, 0.3);
    f.torso.add(bino);
    box(0.13, 0.2, 0.24, DARK, -0.1, 0, 0, bino);
    box(0.13, 0.2, 0.24, DARK, 0.1, 0, 0, bino);
    box(0.1, 0.06, 0.1, DARK, 0, 0.04, 0, bino);
    box(0.2, 0.04, 0.27, 0xc8b090, 0, -0.74, 0.12, f.armL); // notebook
    box(0.03, 0.18, 0.03, 0xe2b030, 0.02, -0.74, 0.0, f.armR); // pencil
    const visits = rng.int(1, 2);
    const birds = Array.from({ length: visits }, () => new Bird(w, rng, rng.pick([0xc2302e, 0x4a78c8, 0xd8b84a, 0x8a6a4a])));
    let cur = 0;
    let peck = false;
    const yaw0 = PI; // facing up the screen, away from us
    let yaw = yaw0;
    let yawTarget = yaw0;
    const edge = edgeOf(w, x, z, rng);
    const tick = (dt: number, t: number) => {
      f.group.rotation.y = turnTo(f.group.rotation.y, yawTarget, Math.min(1, dt * 2.5));
      yaw = f.group.rotation.y;
      for (let i = 0; i < birds.length; i++) birds[i].update(dt, t, peck && i === cur);
    };
    void yaw;
    const raise = function* (c: Ctx, up: boolean): Co {
      yield* tween(c, 0.7, (u) => {
        const v = up ? sm(u) : 1 - sm(u);
        bino.position.set(0, lerp(0.5, 1.02, v), lerp(0.3, 0.42, v));
        arms(f, -1.65 * v, -1.65 * v);
      });
    };
    const script = function* (c: Ctx): Co {
      yield* wait(c, rng.range(0.5, 2));
      for (let visit = 0; visit < visits && !c.self.ending; visit++) {
        const bird = birds[visit];
        cur = visit;
        // Scan the treetops, slowly turning.
        yield* raise(c, true);
        const dur = rng.range(5, 9);
        for (let e = 0; e < dur && !c.self.ending; e += c.dt) {
          yawTarget = yaw0 + Math.sin(e * 0.55 + visit) * 0.95;
          yield;
        }
        if (c.self.ending) break;
        // A bird comes in from the edge of the view.
        bird.flyTo(edge.x, 5.5, edge.z, sx, 0.62, sz, 4.5);
        while (bird.flying) {
          yawTarget = Math.atan2(bird.x - k.x, bird.z - k.z);
          yield;
        }
        w.sound('puff', sx, sz);
        yawTarget = Math.atan2(sx - k.x, sz - k.z);
        // It sits and pecks; the watcher holds still, then lowers the glasses to write.
        peck = true;
        yield* idle(c, rng.range(5, 9));
        yield* raise(c, false);
        for (let e = 0; e < 3.5; e += c.dt) {
          // Writing: left hand holds the book up, the right scribbles.
          f.armL.rotation.x = -1.0;
          f.armR.rotation.x = -1.1 + Math.sin(e * 16) * 0.06;
          bend(f, 0.12);
          yield;
        }
        bend(f, 0);
        arms(f, 0);
        yield* idle(c, rng.range(1, 2));
        // Off it goes, upward and away; the watcher follows it with his eyes.
        peck = false;
        yield* raise(c, true);
        bird.flyTo(sx, 0.62, sz, edge.x, 6.5, edge.z + rng.range(-3, 3), 5);
        while (bird.flying) {
          yawTarget = Math.atan2(bird.x - k.x, bird.z - k.z);
          yield;
        }
        bird.g.visible = false;
        yield* raise(c, false);
        yield* idle(c, rng.range(1, 2));
      }
      w.cue('finish', x, z);
      bend(f, 0);
      arms(f, 0);
      bino.position.set(0, 0.5, 0.3);
      yield* wait(c, 1);
    };
    return act(tick, script);
  },
};

// ======================================================================================
// 10. Horse and rider on a slow loop
// ======================================================================================

export const horseRide: ActivityDef = {
  id: 'horse-ride',
  radius: 8,
  max: 1,
  weight: 0.8,
  life: [70, 150],
  at: (w, rng) => tripAt(w, rng, 8, 10, 17),
  spawn(w, cx, cz, rng) {
    // A one-way ride across the clearing, ending in a halt at the far side where the horse grazes.
    const track = crossing(rng, rng.range(7.4, 8), 1.3, tripLeg(w, cx, cz));
    const L = track.len;
    const coat = rng.pick([0x8a4a2a, 0x2e2a2e, 0xb8b0a0, 0x6a4a34]);
    const horse = makeQuad({ fur: coat, leg: coat, len: 2.0, wid: 0.72, bodyH: 0.85, legH: 1.2, legT: 0.17, neckLen: 0.95, headW: 0.34, headLen: 0.72, tailLen: 0.95, tailColor: rng.pick([coat, 0x1a1a1e, 0xe8e0d0]), ears: 0.18 });
    const maneCol = rng.pick([0x1a1a1e, 0x3a2a1e, 0xe8e0d0]);
    box(0.1, 0.95, 0.16, maneCol, 0, 0, -0.17, horse.neck);
    box(0.82, 0.1, 0.8, rng.pick([0xb8303a, 0x2f6a4a, 0x35477d]), 0, horse.bodyH, -0.1, horse.body); // saddle blanket
    box(0.4, 0.12, 0.4, 0x5a3a2c, 0, horse.bodyH + 0.1, -0.1, horse.body); // saddle
    const rider = makeFigure(rng, { hatStyle: hat(rng), scale: 0.95 });
    rider.group.position.set(0, horse.bodyH + 0.14 - 0.8 * 0.95, -0.1);
    rider.legL.rotation.set(-0.15, 0, -0.45);
    rider.legR.rotation.set(-0.15, 0, 0.45);
    arms(rider, -0.8, -0.8);
    horse.body.add(rider.group);
    w.scene.add(horse.group);
    let s = 1.2;
    let travelled = 0;
    let v = 0;
    let braking = false;
    let stopAt = 0;
    let lastPrint = 0;
    let snd = 0;
    let graze = 0;
    let stillT = 0;
    const total = L - s - 3.7;
    const vmax = rng.range(1.0, 1.25);
    const p = newPose();
    const self: Activity = {
      update(dt, t) {
        if (self.done) return;
        const d = Math.min(dt, 0.1);
        if (!braking && (self.ending || travelled > total)) {
          braking = true;
          stopAt = travelled + 3.5;
        }
        const left = stopAt - travelled;
        const want = braking ? (left > 0.06 ? vmax * clamp(left / 3, 0.15, 1) : 0) : vmax;
        v += (want - v) * Math.min(1, d * 1.2);
        if (braking && left <= 0.06) v = 0;
        const step = v * d;
        s += step;
        travelled += step;
        w.moved(step);
        track.at(s, p);
        w.cam.place(horse.group, cx + p.x, cz + p.z);
        horse.group.rotation.y = Math.atan2(p.hx, p.hz);
        const run = clamp(v / vmax, 0, 1);
        const ph = travelled * 3.9;
        stride(horse, Math.sin(ph) * 0.5 * run);
        horse.body.position.y = horse.legH + Math.abs(Math.sin(ph)) * 0.04 * run;
        horse.tail.rotation.z = Math.sin(t * 1.4) * 0.15;
        // The head nods with each step; when stopped it lowers to graze.
        graze += ((braking && v === 0 ? 1 : 0) - graze) * Math.min(1, d * 1.5);
        horse.neck.rotation.x = lerp(0.35 + Math.sin(ph * 2) * 0.06, 1.9, graze);
        rider.torso.rotation.x = 0.05 + Math.sin(ph * 2) * 0.03 * run + graze * 0.1;
        rider.armR.rotation.x = -0.8 + (graze > 0.5 ? Math.sin(t * 3) * 0.25 : 0); // a pat on the neck
        if (travelled - lastPrint > 0.9) {
          lastPrint = travelled;
          for (const sd of [-0.22, 0.22]) w.stamp(cx + p.x + p.hz * sd, cz + p.z - p.hx * sd, 0.75);
        }
        if (v > 0.4 && (snd -= d) <= 0) {
          snd = 0.9;
          w.sound('paw', cx + p.x, cz + p.z);
        }
        if (braking && v === 0 && (stillT += d) > 4) {
          horse.neck.rotation.x = 0.4;
          stride(horse, 0);
          self.done = true;
        }
      },
    };
    return self;
  },
};

// ======================================================================================
// 11. Snow dome with a tunnel
// ======================================================================================

export const snowIgloo: ActivityDef = {
  id: 'snow-igloo',
  radius: 3.8,
  max: 1,
  weight: 1,
  life: [70, 150],
  spawn(w, x, z, rng, home) {
    const rig = rigAt(w, x, z);
    const tones = [SNOW, 0xe6ecf8, 0xeef2fc];
    // A rough square heap of packed snow, still to be carved into a dome.
    box(2.4, 0.7, 2.4, SNOW, 0, 0, 0, rig);
    box(2.0, 0.65, 2.0, tones[1], 0, 0.7, 0, rig);
    box(1.4, 0.6, 1.4, SNOW, 0, 1.35, 0, rig);
    box(0.8, 0.4, 0.8, tones[2], 0, 1.95, 0, rig);
    const corners: { m: THREE.Mesh; sx: number; sz: number; top: boolean }[] = [];
    for (const top of [false, true])
      for (const sx of [-1, 1])
        for (const sz of [-1, 1]) {
          const off = top ? 1.15 : 1.35;
          const size = top ? 0.6 : 0.7;
          const m = box(size, top ? 0.65 : 0.7, size, tones[(sx + sz + 4) % 3], sx * off, top ? 0.7 : 0, sz * off, rig);
          corners.push({ m, sx, sz, top });
        }
    corners.sort((a, b) => Number(a.top) - Number(b.top) || a.sz - b.sz); // back ones first, so we always see the work
    // The doorway, dug out of the front a bit at a time.
    const mouth = rigAt(w, x, z + 1.26);
    box(0.95, 0.8, 0.14, 0x1c2430, 0, 0, 0, mouth);
    mouth.visible = false;
    const chips = new Chips(w, SNOW, 14);
    const nk = rng.int(2, 3);
    let next = 0;
    let dug = 0;
    let doorway = false;
    let turn = 0;
    let finished = false;
    const kneel = (f: Figure, u: number) => bend(f, 0.4 * u, 0.6 * u);
    const kidScript = (i: number) =>
      function* (c: Ctx): Co {
        const k = mkKid(w, rng, x + (i - (nk - 1) / 2) * 1.6, z + 2.9, home);
        const f = k.fig;
        yield* wait(c, rng.range(0, 2));
        // Round off the corners with careful chops.
        while (next < corners.length && !c.self.ending) {
          const cn = corners[next++];
          const px = x + cn.sx * 2.1;
          const pz = z + cn.sz * 2.1;
          yield* walk(c, k, px, pz);
          k.face(x + cn.sx * 1.2, z + cn.sz * 1.2);
          yield* tween(c, 0.4, (u) => kneel(f, u));
          for (let chop = 0; chop < 3 && !c.self.ending; chop++) {
            yield* tween(c, 0.3, (u) => arms(f, lerp(-0.6, -1.7, sm(u))));
            w.sound('puff', px, pz);
            chips.burst(x + cn.sx * 1.4, cn.top ? 1.0 : 0.5, z + cn.sz * 1.4, 3, rng);
            yield* tween(c, 0.35, (u) => arms(f, lerp(-1.7, -0.6, u)));
          }
          cn.m.visible = false;
          dug++;
          yield* tween(c, 0.4, (u) => kneel(f, 1 - u));
          rest(f);
        }
        // Wait until the last corner is gone, then the first kid digs the doorway.
        yield* until(c, () => dug >= next, 20);
        if (i === 0) {
          yield* walk(c, k, x, z + 2.05);
          k.face(x, z);
          for (let stage = 1; stage <= 3; stage++) {
            yield* tween(c, 0.4, (u) => kneel(f, u));
            mouth.visible = true;
            const sc0 = mouth.scale.x;
            const fast = !!c.self.ending;
            for (let chop = 0; chop < 2; chop++) {
              yield* tween(c, fast ? 0.15 : 0.3, (u) => arms(f, lerp(-0.6, -1.7, sm(u))));
              w.sound('puff', x, z + 1.3);
              chips.burst(x + rng.range(-0.3, 0.3), 0.5, z + 1.35, 4, rng);
              yield* tween(c, fast ? 0.15 : 0.35, (u) => arms(f, lerp(-1.7, -0.6, u)));
            }
            const sc1 = 0.3 + (0.7 * stage) / 3;
            mouth.scale.set(sc1, sc1, 1);
            void sc0;
            yield* tween(c, 0.3, (u) => kneel(f, 1 - u));
          }
          rest(f);
          doorway = true;
        }
        yield* until(c, () => doorway, 40);
        // Take turns crawling in, a pause inside, and crawling out.
        while (turn !== i && !finished) yield;
        if (!c.self.ending) {
          yield* walk(c, k, x + rng.range(-0.1, 0.1), z + 2.2);
          k.face(x, z);
          yield* tween(c, 0.5, (u) => bend(f, 0.9 * u, u));
          yield* walk(c, k, x, z + 1.35, () => bend(f, 0.9, 1));
          f.group.visible = false;
          w.sound('snow', x, z + 1.3);
          yield* idle(c, rng.range(3, 6));
          f.group.visible = true;
          k.x = x;
          k.z = z + 1.3;
          k.face(x, z + 3);
          yield* walk(c, k, x + rng.range(-0.6, 0.6), z + 2.5, () => bend(f, 0.9, 1));
          yield* tween(c, 0.5, (u) => bend(f, 0.9 * (1 - u), 1 - u));
          rest(f);
        }
        turn++;
        if (turn >= nk) finished = true;
        // Everyone out: a happy wave at the finished dome.
        yield* until(c, () => finished || !!c.self.ending, 40);
        if (i === 0) w.cue('finish', x, z);
        for (let e = 0; e < 2.5 && !c.self.ending; e += c.dt) {
          wave(f, c.t, i);
          yield;
        }
        rest(f);
      };
    return act((dt) => chips.update(dt, w), ...Array.from({ length: nk }, (_, i) => kidScript(i)));
  },
};

// ======================================================================================
// 12. Cocoa and snow ice cream on a blanket
// ======================================================================================

export const snowPicnic: ActivityDef = {
  id: 'snow-picnic',
  radius: 3.4,
  max: 1,
  weight: 1,
  packUp: true,
  life: [70, 150],
  spawn(w, x, z, rng, home) {
    const rig = rigAt(w, x, z);
    const baseCol = rng.pick([0xb8303a, 0x35477d, 0x2f6a4a, 0xd9a23a]);
    const stripe = rng.pick([0xf4f0e8, 0xe0d070, 0x1c2a44]);
    box(3.0, 0.05, 2.3, baseCol, 0, 0, 0, rig);
    for (const sz of [-0.7, 0.7]) box(3.0, 0.02, 0.3, stripe, 0, 0.05, sz, rig).castShadow = false;
    for (const sx of [-0.9, 0.9]) box(0.3, 0.025, 2.3, stripe, sx, 0.05, 0, rig).castShadow = false;
    // Things on the blanket: a basket, a thermos, and a bowl for the snow ice cream.
    box(0.62, 0.34, 0.46, 0x9a7040, -0.45, 0.05, -0.2, rig);
    box(0.5, 0.06, 0.36, 0xf4f0e8, -0.45, 0.39, -0.2, rig);
    const thermos = new THREE.Group();
    w.cam.place(thermos, x + 0.45, z - 0.15);
    box(0.2, 0.5, 0.2, 0x35477d, 0, 0.05, 0, thermos);
    box(0.22, 0.1, 0.22, 0xc0c4cc, 0, 0.55, 0, thermos);
    w.scene.add(thermos);
    box(0.46, 0.16, 0.46, 0xd8d0c0, 0, 0.05, 0.3, rig);
    const heap = new THREE.Group();
    heap.position.set(0, 0.21, 0.3);
    heap.scale.y = 0.25;
    box(0.38, 0.2, 0.38, SNOW, 0, 0, 0, heap);
    rig.add(heap);
    // Who is here: two grown-ups and one or two children, spread round the edge.
    const nk = rng.int(1, 2);
    const seats: [number, number][] = [
      [-0.95, -0.85],
      [0.95, -0.85],
      [-1.75, 0.5],
      [1.75, 0.45],
    ];
    const crew: Walker[] = [];
    const cupCols = [0xc2453f, 0xf4f0e8, 0x2f7f86, 0xd9a23a];
    for (let i = 0; i < 2 + nk; i++) {
      const kid = i >= 2;
      const [sx, sz] = seats[i];
      const k = kid ? mkKid(w, rng, x + sx, z + sz, home) : mkAdult(w, rng, x + sx, z + sz, home, { hatStyle: hat(rng) });
      box(0.12, 0.16, 0.12, rng.pick(cupCols), 0, -0.78, 0.07, k.fig.armR); // a cup in hand
      k.face(x, z);
      crew.push(k);
    }
    /** Seated on the ground: knees forward, lean forward by `lean`, `v` 0..1 eases in. */
    const seatPose = (f: Figure, lean: number, v = 1) => {
      bend(f, lean, 0);
      f.legL.rotation.x = f.legR.rotation.x = -1.45 * v;
      f.legL.rotation.z = -0.25 * v;
      f.legR.rotation.z = 0.25 * v;
    };
    const seatY = (k: Walker) => -0.6 * k.fig.group.scale.x;
    const sitDown = function* (c: Ctx, k: Walker, up: boolean): Co {
      const f = k.fig;
      yield* tween(c, 0.9, (u) => {
        const v = up ? 1 - sm(u) : sm(u);
        seatPose(f, 0.08 * v, v);
        arms(f, 0);
        k.place(seatY(k) * v);
      });
      if (up) {
        rest(f);
        k.place(0);
      }
    };
    /** One small beat of picnic life. */
    const beat = function* (c: Ctx, k: Walker, i: number): Co {
      const f = k.fig;
      const r = rng.int(0, 3);
      if (r === 0) {
        // A sip of cocoa.
        yield* tween(c, 0.7, (u) => (f.armR.rotation.x = lerp(0, -2.1, sm(u))));
        yield* idle(c, rng.range(0.8, 1.6));
        yield* tween(c, 0.6, (u) => (f.armR.rotation.x = lerp(-2.1, 0, sm(u))));
      } else if (r === 1) {
        // Chatting: gentle sway and a nod toward someone.
        const o = crew[(i + 1 + rng.int(0, crew.length - 2)) % crew.length];
        k.face(o.x, o.z);
        k.place(seatY(k));
        for (let e = 0; e < rng.range(2.5, 4.5) && !c.self.ending; e += c.dt) {
          f.torso.rotation.x = 0.08 + Math.sin(e * 2.4 + i) * 0.05;
          yield;
        }
        k.face(x, z);
        k.place(seatY(k));
      } else if (r === 2) {
        // A laugh: shoulders bob, hands up.
        for (let e = 0; e < 1.6; e += c.dt) {
          f.torso.rotation.x = 0.08 + Math.sin(e * 18) * 0.06;
          arms(f, -0.7, -0.7);
          yield;
        }
        arms(f, 0);
      } else {
        // Look up at the sky for a moment.
        yield* tween(c, 0.6, (u) => (f.torso.rotation.x = 0.08 - 0.3 * u));
        yield* idle(c, rng.range(1.5, 3));
        yield* tween(c, 0.6, (u) => (f.torso.rotation.x = -0.22 + 0.3 * u));
      }
      f.torso.rotation.x = 0.08;
      yield* idle(c, rng.range(0.5, 2));
    };
    let poured = 0;
    let scooped = false;
    const stay = rng.range(35, 55);
    const person = (i: number) =>
      function* (c: Ctx): Co {
        const k = crew[i];
        const f = k.fig;
        yield* wait(c, rng.range(0, 1.2));
        yield* sitDown(c, k, false);
        yield* wait(c, 0.5);
        if (i === 0) {
          // The grown-up pours cocoa for everyone, carrying the thermos round.
          const from = new THREE.Vector3();
          for (let j = 1; j < crew.length && !c.self.ending; j++) {
            from.copy(thermos.position);
            const o = crew[j];
            yield* tween(c, 0.7, (u) => {
              seatPose(f, 0.08 + 0.3 * u);
              f.armR.rotation.x = -1.3 * u;
              w.cam.place(thermos, lerp(from.x, o.x - 0.4, sm(u)), lerp(from.z, o.z, sm(u)), 0.5 * sm(u) + 0.05);
            });
            yield* tween(c, 0.6, (u) => (thermos.rotation.z = -0.7 * u));
            w.sound('puff', o.x, o.z);
            o.fig.armR.rotation.x = -1.2;
            yield* wait(c, 0.8);
            yield* tween(c, 0.4, (u) => (thermos.rotation.z = -0.7 * (1 - u)));
            o.fig.armR.rotation.x = 0;
            poured++;
            from.copy(thermos.position);
          }
          yield* tween(c, 0.7, (u) => {
            w.cam.place(thermos, lerp(thermos.position.x, x + 0.45, sm(u)), lerp(thermos.position.z, z - 0.15, sm(u)), lerp(thermos.position.y, 0, sm(u)));
            seatPose(f, 0.08 + 0.3 * (1 - u));
            f.armR.rotation.x = -1.3 * (1 - u);
          });
          arms(f, 0);
          seatPose(f, 0.08);
          k.place(seatY(k));
        } else if (i === 2) {
          // The child makes snow ice cream: scoop fresh snow, stir, taste.
          for (let sc = 0; sc < 3 && !c.self.ending; sc++) {
            yield* tween(c, 0.6, (u) => {
              seatPose(f, 0.08 + 0.35 * u);
              f.armR.rotation.x = -0.9 * u;
              f.armR.rotation.z = -0.5 * u;
            });
            w.sound('snow', k.x, k.z);
            yield* tween(c, 0.7, (u) => {
              seatPose(f, 0.43 - 0.2 * u);
              f.armR.rotation.z = -0.5 * (1 - u);
              f.armR.rotation.x = -0.9 - 0.3 * u;
            });
            const h0 = heap.scale.y;
            yield* tween(c, 0.4, (u) => (heap.scale.y = lerp(h0, 0.25 + 0.25 * (sc + 1), u)));
          }
          for (let e = 0; e < 1.6; e += c.dt) {
            f.armR.rotation.x = -1.1;
            f.armR.rotation.z = Math.sin(e * 9) * 0.25;
            yield;
          }
          yield* tween(c, 0.6, (u) => (f.armR.rotation.x = lerp(-1.1, -2.2, sm(u)))); // a taste
          yield* wait(c, 1);
          scooped = true;
          yield* tween(c, 0.5, (u) => {
            f.armR.rotation.x = lerp(-2.2, 0, u);
            f.armR.rotation.z = 0;
            seatPose(f, 0.23 * (1 - u) + 0.08 * u);
          });
        }
        void poured;
        void scooped;
        // Then life on the blanket until it is time to go.
        for (let e = 0; e < stay && !c.self.ending; ) {
          const t0 = c.t;
          yield* beat(c, k, i);
          e += Math.max(0.1, c.t - t0);
        }
        yield* sitDown(c, k, true);
        if (i === 0) w.cue('finish', x, z);
        for (let e = 0; e < 1.2; e += c.dt) {
          wave(f, c.t, i);
          yield;
        }
        rest(f);
      };
    return act(null, ...crew.map((_, i) => person(i)));
  },
};

// ======================================================================================
// 13. Kite (windy) or a calm walk with the kite under an arm
// ======================================================================================

export const kite: ActivityDef = {
  id: 'kite',
  radius: 5,
  max: 1,
  weight: 1,
  life: [60, 140],
  spawn(w, x, z, rng, home) {
    const colA = rng.pick([0xd9423a, 0x2f7f86, 0xe0a030, 0x7c4a86]);
    const colB = rng.pick([0xf4f0e8, 0xffd24a, 0x58a8ff]);
    const makeKite = (parent: THREE.Object3D) => {
      const g = new THREE.Group();
      const body = box(0.95, 0.95, 0.05, colA, 0, 0, 0, g);
      body.position.y = 0;
      body.rotation.z = PI / 4;
      const inner = box(0.45, 0.45, 0.07, colB, 0, 0, 0, g);
      inner.position.y = 0;
      inner.rotation.z = PI / 4;
      const tail = [0, 1, 2, 3].map((i) => {
        const m = box(0.14, 0.22, 0.04, i % 2 ? colB : colA, 0, 0, 0, g);
        m.position.set(0, -0.8 - i * 0.3, 0);
        return m;
      });
      parent.add(g);
      return { g, tail };
    };
    // ---- Calm: someone strolls with the kite folded under an arm, hoping for wind.
    if (w.gust <= 0.4) {
      const k = mkAdult(w, rng, x, z, home, { hatStyle: hat(rng) });
      const roll = box(0.12, 0.8, 0.12, colA, 0, -0.95, 0.12, k.fig.armR);
      roll.rotation.x = 0.5;
      box(0.14, 0.12, 0.14, colB, 0, -0.62, 0.0, roll);
      const walkScript = function* (c: Ctx): Co {
        yield* wait(c, rng.range(0.5, 2));
        for (let stops = rng.int(2, 3); stops > 0 && !c.self.ending; stops--) {
          const p = w.spot(1.5, rng);
          if (p) yield* walk(c, k, p.x, p.z);
          // A pause to look up at the sky and test the air.
          yield* tween(c, 0.6, (u) => bend(k.fig, -0.2 * u, 0));
          yield* idle(c, rng.range(2, 4));
          yield* tween(c, 0.6, (u) => bend(k.fig, -0.2 * (1 - u), 0));
        }
        rest(k.fig);
      };
      return act(null, walkScript);
    }
    // ---- Windy: a child launches the kite and it dances in the gusts.
    const kid = mkKid(w, rng, x + 0.3, z + 0.3, home);
    const f = kid.fig;
    const { g: kg, tail } = makeKite(w.scene);
    const lay = { x: x + 2.0, z: z + 0.2 };
    w.cam.place(kg, lay.x, lay.z, 0.1);
    kg.rotation.x = -PI / 2; // lying flat on the snow
    kg.rotation.y = 0;
    // The tail trails along the snow while the kite lies there.
    tail.forEach((m, i) => m.position.set(0, -0.8 - i * 0.3, 0));
    const buddy = rng.chance(0.5) ? mkAdult(w, rng, x - 1.2, z + 1.9, home) : null;
    const line = makeLine(w, 6, 0x3a3a44, x, z);
    line.visible = false;
    let flying = false;
    let u = 0; // 0 on the ground .. 1 at full height
    let gs = w.gust;
    const hand = new THREE.Vector3();
    const kp = new THREE.Vector3();
    let calmT = 0;
    let landed = false;
    let reeling = false;
    const flyAt = { dx: 4.6, dy: 7.2, dz: -1.6 };
    const upd = (dt: number, t: number) => {
      gs += (w.gust - gs) * Math.min(1, dt * 0.8);
      if (!flying) return;
      const wob = Math.max(0.25, gs);
      hand.set(kid.x, 1.15 * f.group.scale.x, kid.z);
      let ky: number;
      let kx: number;
      let kz: number;
      if (u >= 1 || reeling) {
        kx = kid.x + flyAt.dx * Math.min(1, u) + Math.sin(t * 0.9) * 0.9 * wob + Math.sin(t * 2.3) * 0.25 * wob;
        kz = kid.z + flyAt.dz * Math.min(1, u);
        ky = lerp(0.3, flyAt.dy, sm(Math.min(1, u))) + Math.sin(t * 1.1 + 1) * 0.7 * wob;
      } else {
        kx = lerp(lay.x, kid.x + flyAt.dx, sm(u));
        kz = lerp(lay.z, kid.z + flyAt.dz, sm(u));
        ky = lerp(0.1, flyAt.dy, u * u);
      }
      kp.set(kx, ky, kz);
      w.cam.place(kg, kx, kz, ky);
      kg.rotation.x = lerp(-PI / 2, -0.35 + Math.sin(t * 1.6) * 0.1 * wob, clamp(u * 1.6, 0, 1));
      kg.rotation.z = Math.sin(t * 1.7) * 0.3 * wob * clamp(u, 0, 1);
      for (let i = 0; i < tail.length; i++) tail[i].position.x = Math.sin(t * 3 + i * 0.9) * 0.18 * wob * clamp(u * 1.5, 0, 1);
      // The line sags a little between hand and kite; tighter in a strong gust.
      const sag = (1 - clamp(gs, 0, 1) * 0.8) * 0.9;
      for (let i = 0; i < 6; i++) {
        const k = i / 5;
        setPt(line, i, lerp(hand.x, kp.x, k), lerp(hand.y, kp.y, k) - Math.sin(k * PI) * sag * u, lerp(hand.z, kp.z, k));
      }
      lineDone(line);
      if (u > 0.6 && gs > 0.5 && Math.sin(t * 2.7) > 0.995) w.sound('swish', kp.x, kp.z);
    };
    const flyer = function* (c: Ctx): Co {
      yield* wait(c, rng.range(1, 2.5));
      // Launch: run into the wind, the kite lifts off the snow behind.
      line.visible = true;
      yield* walk(c, kid, x - 2.6, z + 0.2, () => {
        flying = true;
        u = Math.min(1, u + c.dt * 0.35);
        arms(f, -1.3, -1.0);
        upd(0, c.t);
      }, 12);
      flying = true;
      while (u < 1) {
        u = Math.min(1, u + c.dt * 0.4);
        arms(f, -1.3, -1.0);
        yield;
      }
      kid.face(kid.x + 4, kid.z - 1.5);
      w.cue('finish', kid.x, kid.z);
      // Fly it for a good while: lean back, tug when a gust arrives, let line out.
      const fly = rng.range(28, 50);
      for (let e = 0; e < fly && !c.self.ending; e += c.dt) {
        const tug = clamp(gs, 0, 1);
        bend(f, -0.12 - tug * 0.1, 0);
        arms(f, -1.3 - tug * 0.25 + Math.sin(c.t * 2.1) * 0.08, -1.0 + Math.sin(c.t * 3.1) * 0.08);
        calmT = w.gust < 0.15 ? calmT + c.dt : 0;
        if (calmT > 6) break; // the wind has dropped: bring it down
        yield;
      }
      // Reel it in, hand over hand, as the kite settles toward the snow.
      reeling = true;
      const kx0 = kp.x - kid.x;
      for (let e = 0; e < 7 && u > 0; e += c.dt) {
        const v = sm(e / 7);
        flyAt.dx = lerp(kx0, 1.3, v);
        flyAt.dy = lerp(7.2, 0.6, v);
        flyAt.dz = lerp(-1.6, 0.4, v);
        bend(f, -0.05, 0);
        f.armL.rotation.x = -1.3 + Math.sin(e * 6) * 0.3;
        f.armR.rotation.x = -1.3 - Math.sin(e * 6) * 0.3;
        yield;
      }
      // Pick it up and carry it off folded.
      flying = false;
      landed = true;
      line.visible = false;
      w.cam.place(kg, kp.x, kp.z, 0.2);
      kg.rotation.set(-1.2, 0, 0);
      yield* walk(c, kid, kp.x, kp.z + 0.3);
      yield* tween(c, 0.5, (uu) => bend(f, 0.4 * uu, 0.5 * uu));
      f.armR.add(kg);
      kg.position.set(0, -0.95, 0.15);
      kg.rotation.set(0.4, 0, 0);
      kg.scale.setScalar(0.5);
      tail.forEach((m, i) => m.position.set(0, -0.8 - i * 0.25, 0));
      yield* tween(c, 0.5, (uu) => bend(f, 0.4 * (1 - uu), 0.5 * (1 - uu)));
      rest(f);
      yield* wait(c, 1);
    };
    const watcher = function* (c: Ctx): Co {
      if (!buddy) return;
      const bf = buddy.fig;
      buddy.face(x + 2, z - 2);
      while (!c.self.ending && !landed) {
        // Look up with a hand to the brow; a point toward the kite every so often.
        const point = Math.sin(c.t * 0.4) > 0.8;
        bf.armR.rotation.x += ((point ? -2.4 : -0.1) - bf.armR.rotation.x) * Math.min(1, c.dt * 5);
        bf.torso.rotation.x += (-0.12 - bf.torso.rotation.x) * Math.min(1, c.dt * 4);
        yield;
      }
      rest(bf);
    };
    return act(upd, flyer, watcher);
  },
};

// ======================================================================================
// 14. Santa or Mrs. Claus out for a stroll (rare); the children gather round
// ======================================================================================

export const clausStroll: ActivityDef = {
  id: 'claus-stroll',
  radius: 7,
  max: 1,
  weight: 0.2,
  life: [50, 110],
  spawn(w, x, z, rng, home) {
    const santa = rng.chance(0.5);
    const fig = santa ? makeSanta(rng) : makeMrsClaus(rng);
    if (santa) {
      box(0.7, 0.8, 0.45, 0x8a5a3a, 0, 0.05, -0.55, fig.torso); // sack
      box(0.3, 0.14, 0.3, 0xc2453f, 0, 0.85, -0.55, fig.torso);
    } else {
      box(0.5, 0.28, 0.4, 0x9a7040, 0, -0.64, 0.24, fig.armL); // basket on the arm
      box(0.46, 0.06, 0.36, 0xf4f0e8, 0, -0.38, 0.24, fig.armL);
    }
    const S = { x: x + 0.6, z: z - 0.5 };
    const cl = new Walker(w, fig, x - 4.8, z + 1.4, { speed: 1.15, stride: 0.55, sfx: 'snow', home });
    cl.face(S.x, S.z);
    const nk = rng.int(3, 4);
    const kids: Walker[] = [];
    const gifts: THREE.Mesh[] = [];
    const wraps = [0xc2453f, 0x2f7f86, 0xd9a23a, 0x3f7a4a, 0x7c4a86];
    const ring = (i: number) => {
      const a = (0.2 + (0.6 * i) / Math.max(1, nk - 1)) * PI;
      return { x: S.x + Math.cos(a) * 1.8, z: S.z + Math.sin(a) * 1.5 };
    };
    for (let i = 0; i < nk; i++) {
      const a = rng.range(0, TAU);
      const k = mkKid(w, rng, S.x + Math.cos(a) * 5.3, S.z + Math.sin(a) * 4.6, home);
      k.speed = 2.8;
      k.face(S.x, S.z);
      kids.push(k);
      const gift = box(0.3, 0.26, 0.3, wraps[i % wraps.length], 0, 0, 0, fig.armR);
      gift.position.set(0, -0.8, 0.16);
      box(0.32, 0.06, 0.06, 0xffd24a, 0, 0.1, 0, gift);
      gift.visible = false;
      gifts.push(gift);
    }
    let stage = 0; // 0 strolling, 1 called, 2 gathered, 3 gifts, 4 waving, 5 done
    let arrived = 0;
    const clausScript = function* (c: Ctx): Co {
      yield* wait(c, rng.range(0.5, 1.5));
      w.cue('arrive', cl.x, cl.z);
      // A slow stroll through the trees, stopping now and then to look about.
      const stops: [number, number][] = [
        [x - 2.2, z - 1.4],
        [x - 0.2, z + 1.3],
      ];
      for (const [px, pz] of stops) {
        if (c.self.ending) break;
        yield* walk(c, cl, px, pz);
        yield* idle(c, rng.range(1, 2));
      }
      yield* walk(c, cl, S.x, S.z - 0.4);
      cl.face(S.x, S.z + 3);
      // A little bell, and the children come running.
      w.sound('chime', cl.x, cl.z);
      stage = 1;
      yield* until(c, () => arrived >= nk, 25);
      stage = 2;
      w.cue('gather', S.x, S.z);
      const f = cl.fig;
      yield* tween(c, 0.6, (u) => (f.armR.rotation.x = -2.6 * u)); // a hearty wave
      yield* idle(c, 1.2);
      yield* tween(c, 0.5, (u) => (f.armR.rotation.x = -2.6 * (1 - u)));
      stage = 3;
      // A gift for each child, from the sack or basket.
      for (let i = 0; i < nk; i++) {
        const r = ring(i);
        const k = kids[i];
        cl.face(r.x, r.z);
        yield* tween(c, 0.5, (u) => {
          bend(f, 0.15 * u, 0);
          f.armR.rotation.x = -0.5 * u;
        });
        gifts[i].visible = true;
        yield* tween(c, 0.5, (u) => (f.armR.rotation.x = lerp(-0.5, -1.4, sm(u))));
        const gx = k.x;
        const gz = k.z;
        yield* walk(c, k, lerp(gx, cl.x + 0.7, 0.45), lerp(gz, cl.z, 0.45));
        k.face(cl.x, cl.z);
        k.fig.torso.add(gifts[i]);
        gifts[i].position.set(0, 0.45, 0.4);
        gifts[i].scale.setScalar(1.2);
        arms(k.fig, -0.9);
        w.sound('chime', k.x, k.z);
        yield* tween(c, 0.5, (u) => {
          bend(f, 0.15 * (1 - u), 0);
          f.armR.rotation.x = lerp(-1.4, 0, u);
        });
        yield* walk(c, k, gx, gz);
        k.face(cl.x, cl.z);
        yield* idle(c, 0.5);
      }
      cl.face(S.x, S.z + 3);
      w.cue('finish', S.x, S.z);
      stage = 4;
      for (let e = 0; e < 3.5; e += c.dt) {
        wave(f, c.t);
        yield;
      }
      stage = 5;
      rest(f);
    };
    const kidScript = (i: number) =>
      function* (c: Ctx): Co {
        const k = kids[i];
        const f = k.fig;
        // Wait, bouncing a little, until the bell rings.
        while (stage < 1) {
          k.place(Math.abs(Math.sin(c.t * 2.2 + i * 1.7)) * 0.05);
          yield;
        }
        yield* wait(c, i * 0.4);
        const r = ring(i);
        yield* walk(c, k, r.x, r.z);
        k.face(S.x, S.z);
        arrived++;
        while (stage < 4 && stage !== 5) {
          // Happy bounces while the gifts go round.
          k.place(stage >= 2 ? Math.abs(Math.sin(c.t * 4 + i * 2)) * 0.06 : 0);
          yield;
        }
        k.place(0);
        while (stage < 5) {
          wave(f, c.t, i);
          yield;
        }
        rest(f);
      };
    return act(null, clausScript, ...kids.map((_, i) => kidScript(i)));
  },
};

export const MORE: ActivityDef[] = [hockey, dogSled, iceSculptor, treeHaul, snowshoeHike, familyPhoto, snowLanterns, deerFeeding, birdWatcher, horseRide, snowIgloo, snowPicnic, kite, clausStroll];
