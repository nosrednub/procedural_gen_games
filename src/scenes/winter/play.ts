// Kids and play: small winter vignettes (snowmen, snowball fights, sledding...).
//
// Technique worth learning: most activities here are written as *coroutines*
// (JavaScript generator functions). A normal update() has to remember "which
// step am I on?" in state variables. A generator can instead be written as a
// plain story: walk here, wait, crouch, throw, repeat. Each `yield` hands control
// back to the engine for one frame; `yield*` runs a helper that yields for a
// while (wait, walk, tween). Compare the readable scripts below with the
// hand-written state machine in the tag game, which has no generator.
import * as THREE from 'three';
import { RNG, lerp, clamp } from '../../engine/rng';
import { box, mesh, boxGeo } from '../../engine/kit';
import { makeFigure, makeDog, Walker, stride, arms, bend, arc, ball, Figure, FigureOpts, COATS } from '../../engine/actors';
import type { Activity, ActivityDef, Obstacle, World } from '../../engine/world';
import { makeSled } from './core';
import { Stock } from '../../engine/stock';
import { tripAt, tripLeg } from './trips';

const SNOW = 0xf4f6ff;
const PI = Math.PI;
const TAU = PI * 2;
/** Smoothstep ease: slow start, slow end. */
const sm = (u: number) => u * u * (3 - 2 * u);

// ---- Coroutine plumbing ------------------------------------------------------------

interface Ctx {
  dt: number;
  t: number;
  /** The activity being scripted: scripts watch `self.ending` to wrap up. */
  self: Activity;
}
type Co = Generator<void, void, undefined>;

/** Do nothing for `s` seconds. */
function* wait(c: Ctx, s: number): Co {
  for (let e = 0; e < s; e += c.dt) yield;
}

/** Like wait(), but cut short as soon as the activity is asked to wrap up. */
function* idle(c: Ctx, s: number): Co {
  for (let e = 0; e < s && !c.self.ending; e += c.dt) yield;
}

/** Ease arms, lean, crouch and tilt back to a calm stance (then call rest() to be exact). */
function* relax(c: Ctx, f: Figure, dur = 0.5): Co {
  const lx = f.armL.rotation.x;
  const rx = f.armR.rotation.x;
  const lz = f.armL.rotation.z;
  const rz = f.armR.rotation.z;
  const lean = f.torso.rotation.x;
  const crouch = (0.8 - f.torso.position.y) / 0.35;
  const tilt = f.group.rotation.z;
  yield* tween(c, dur, (u) => {
    const v = 1 - sm(u);
    f.armL.rotation.x = lx * v;
    f.armR.rotation.x = rx * v;
    f.armL.rotation.z = lz * v;
    f.armR.rotation.z = rz * v;
    f.group.rotation.z = tilt * v;
    f.torso.rotation.x = lean * v;
    f.torso.position.y = 0.8 - crouch * v * 0.35;
  });
}

/** Run fn(0..1) over `dur` seconds (the workhorse of every animation here). */
function* tween(c: Ctx, dur: number, fn: (u: number) => void): Co {
  for (let e = 0; e < dur; e += c.dt) {
    fn(e / dur);
    yield;
  }
  fn(1);
}

/** Walk a Walker to a point; `each` runs every frame (carry things, add y...). */
function* walk(c: Ctx, k: Walker, x: number, z: number, each?: () => void, limit = 40): Co {
  k.goTo(x, z);
  // The Walker turns by blending headings, which stalls when it faces exactly away: nudge it sideways first.
  const gx = x - k.x;
  const gz = z - k.z;
  const gl = Math.hypot(gx, gz);
  if (gl > 0.5 && (k.hx * gx + k.hz * gz) / gl < -0.8) {
    const hx = k.hx;
    k.hx = -k.hz;
    k.hz = hx;
  }
  let e = 0;
  for (; e < limit && k.update(c.dt); e += c.dt) {
    each?.();
    yield;
  }
}

/**
 * Turns coroutine scripts (plus an optional per-frame tick) into an Activity.
 * A script that returns has reached its resting state; once every script has
 * returned (and the tick has had a moment to let flying snow land) the activity
 * is `done`. Scripts that loop forever check `c.self.ending` to know when to stop.
 */
function act(tick: ((dt: number) => void) | null, ...scripts: Array<(c: Ctx) => Co>): Activity {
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
      tick?.(c.dt);
      if (!alive && (settle += c.dt) > 1.2) self.done = true;
    },
  };
  c.self = self;
  return self;
}

// ---- Shared props and helpers -----------------------------------------------------------

/** A child: scale 0.68-0.75, slow, small steps, snow crunch. */
function mkKid(w: World, rng: RNG, x: number, z: number, home: Obstacle, o: FigureOpts = {}): Walker {
  const fig = makeFigure(rng, { scale: rng.range(0.68, 0.75), ...o });
  fig.group.rotation.order = 'YXZ'; // tilt (lie down) first, then turn: needed for lying poses
  return new Walker(w, fig, x, z, { speed: rng.range(1.5, 2.6), stride: 0.42, sfx: 'snow', home });
}

/** Back to a neutral standing pose. */
function rest(f: Figure): void {
  stride(f, 0);
  bend(f, 0);
  f.armL.rotation.z = f.armR.rotation.z = 0;
  f.legL.rotation.z = f.legR.rotation.z = 0;
  f.group.rotation.x = f.group.rotation.z = 0;
}

/** A random point on a ring/disc around (x, z). */
const ringX = (x: number, r: number, a: number) => x + Math.cos(a) * r;
const ringZ = (z: number, r: number, a: number) => z + Math.sin(a) * r;

/** Hand position for carried things (just in front of the chest). */
function hold(w: World, k: Walker, o: THREE.Object3D, y = 1.0): void {
  w.cam.place(o, k.x + k.hx * 0.35, k.z + k.hz * 0.35, y * k.fig.group.scale.x);
}

/**
 * A pool of tiny white cubes that fly in arcs: kicked snow, landing puffs.
 * All meshes are created once; burst() just reuses the next dead one.
 */
class Flakes {
  private m: THREE.Mesh[] = [];
  private p: Float32Array; // x y z vx vy vz per flake
  private life: Float32Array;
  private n = 0;
  constructor(private w: World, count = 20) {
    this.p = new Float32Array(count * 6);
    this.life = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const m = box(0.1, 0.1, 0.1, SNOW);
      m.castShadow = false;
      m.visible = false;
      w.scene.add(m);
      this.m.push(m);
    }
  }
  burst(x: number, y: number, z: number, count: number, speed: number, rng: RNG, dx = 0, dz = 0): void {
    for (let k = 0; k < count; k++) {
      const i = this.n++ % this.m.length;
      this.p.set([x, y, z, (rng.range(-0.6, 0.6) + dx) * speed, rng.range(1.4, 2.8) * (0.6 + speed * 0.4), (rng.range(-0.6, 0.6) + dz) * speed], i * 6);
      this.life[i] = rng.range(0.45, 0.8);
      this.m[i].visible = true;
    }
  }
  update(dt: number): void {
    const p = this.p;
    for (let i = 0; i < this.m.length; i++) {
      if (this.life[i] <= 0) continue;
      const j = i * 6;
      this.life[i] -= dt;
      p[j] += p[j + 3] * dt;
      p[j + 1] += p[j + 4] * dt;
      p[j + 2] += p[j + 5] * dt;
      p[j + 4] -= 8 * dt; // gravity
      if (this.life[i] <= 0 || p[j + 1] < 0) {
        this.life[i] = 0;
        this.m[i].visible = false;
      } else this.w.cam.place(this.m[i], p[j], p[j + 2], p[j + 1]);
    }
  }
}

/**
 * Something pulled behind a leader on a rope: it only moves when the rope is
 * taut, always points at the leader, stamps two runner lines, and (given a
 * height function) pitches to follow slopes.
 */
class Tow {
  readonly rope: THREE.Line;
  private rp: THREE.BufferAttribute;
  hx = 1;
  hz = 0;
  constructor(
    readonly w: World,
    readonly obj: THREE.Object3D,
    public x: number,
    public z: number,
    readonly len = 2.2,
    readonly yAt: ((x: number, z: number) => number) | null = null,
    readonly lane = 0.32,
  ) {
    obj.rotation.order = 'YXZ';
    this.rope = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]), new THREE.LineBasicMaterial({ color: 0x3a2c2c }));
    this.rope.frustumCulled = false;
    this.rp = this.rope.geometry.getAttribute('position') as THREE.BufferAttribute;
    w.scene.add(obj, this.rope);
    this.put(x, z, 1, 0);
  }
  /** Place at (x, z) heading (hx, hz); optional explicit height and pitch (jumps). */
  put(x: number, z: number, hx: number, hz: number, y?: number, pitch?: number): void {
    this.x = x;
    this.z = z;
    this.hx = hx;
    this.hz = hz;
    const yy = y ?? (this.yAt ? this.yAt(x, z) : 0);
    this.w.cam.place(this.obj, x, z, yy);
    this.obj.rotation.y = Math.atan2(hx, hz);
    // Pitch: sample the ground just ahead and behind (nose up = negative x tilt).
    this.obj.rotation.x = pitch ?? (this.yAt ? -Math.atan2(this.yAt(x + hx * 0.5, z + hz * 0.5) - this.yAt(x - hx * 0.5, z - hz * 0.5), 1) : 0);
    if (yy < 0.05) {
      this.w.stamp(x + hz * this.lane, z - hx * this.lane, 0.8);
      this.w.stamp(x - hz * this.lane, z + hx * this.lane, 0.8);
    }
  }
  /** Follow the leader; keeps the rope drawn from their hand to our nose. */
  follow(k: Walker, front = 0.7): void {
    const dx = k.x - this.x;
    const dz = k.z - this.z;
    const d = Math.hypot(dx, dz) || 1;
    if (d > this.len) this.put(k.x - (dx / d) * this.len, k.z - (dz / d) * this.len, dx / d, dz / d);
    const g = k.fig.group.position;
    const o = this.obj.position;
    this.rp.setXYZ(0, g.x, g.y + 0.9 * k.fig.group.scale.x, g.z);
    this.rp.setXYZ(1, o.x + this.hx * front, o.y + 0.25, o.z + this.hz * front);
    this.rp.needsUpdate = true;
  }
}

/** Walk while pulling a Tow, optionally following a height function. */
function* walkTow(c: Ctx, k: Walker, tow: Tow, x: number, z: number, yAt: ((x: number, z: number) => number) | null, front = 0.7): Co {
  yield* walk(c, k, x, z, () => {
    if (yAt) k.place(yAt(k.x, k.z));
    k.fig.armR.rotation.x = -0.9; // hand on the rope
    tow.follow(k, front);
  });
}

/** Sit a figure on a sled (reparented so it rides along, pitch and all). */
function sit(k: Walker, sled: THREE.Object3D, z = -0.1): void {
  const s = k.fig.group.scale.x;
  sled.add(k.fig.group);
  k.fig.group.position.set(0, 0.24 - 0.8 * s + 0.08, z);
  k.fig.group.rotation.set(0, 0, 0);
  bend(k.fig, -0.08);
  k.fig.legL.rotation.x = k.fig.legR.rotation.x = -1.5;
  arms(k.fig, -0.7);
}

/** Put a figure back in the world standing at (x, z). */
function stand(w: World, k: Walker, x: number, z: number, hx: number, hz: number): void {
  w.scene.add(k.fig.group);
  rest(k.fig);
  k.x = x;
  k.z = z;
  k.hx = hx;
  k.hz = hz;
  k.goTo(x, z);
  k.place();
}

function lump(parent: THREE.Object3D, x: number, z: number, s: number): void {
  box(s, s * 0.7, s, SNOW, x, 0, z, parent);
}

// ---- Small life: fidgets, angels ---------------------------------------------------------

/** A little gesture while standing about: brush snow off the coat, glance around, wave at someone far off. Ends at rest. */
function* fidget(c: Ctx, rng: RNG, k: Walker): Co {
  const p = rng.next();
  if (p < 0.4) {
    // Brush off snow: a few swipes down the front.
    k.w.sound('swish', k.x, k.z);
    yield* tween(c, 1.5, (u) => {
      bend(k.fig, 0.2 * Math.sin(u * PI));
      k.fig.armR.rotation.x = -0.5 + Math.sin(u * PI * 5) * 0.45;
      k.fig.armR.rotation.z = 0.2;
      k.fig.armL.rotation.x = Math.sin(u * PI * 5 + 1) * 0.1;
    });
  } else if (p < 0.78) {
    // A glance one way, a pause, then the other (the body turns: figures have no neck).
    const a0 = Math.atan2(k.hx, k.hz);
    const d = rng.range(0.6, 1.0) * (rng.chance(0.5) ? 1 : -1);
    const turn = (from: number, to: number, dur: number): Co =>
      tween(c, dur, (u) => {
        const a = lerp(from, to, sm(u));
        k.hx = Math.sin(a);
        k.hz = Math.cos(a);
        k.place();
      });
    yield* turn(a0, a0 + d, 0.5);
    yield* wait(c, rng.range(0.5, 1.0));
    yield* turn(a0 + d, a0 - d * 0.6, 0.7);
    yield* wait(c, 0.4);
    yield* turn(a0 - d * 0.6, a0, 0.5);
  } else {
    // A wave at somebody passing by.
    yield* tween(c, 0.35, (u) => (k.fig.armR.rotation.x = -2.5 * u));
    yield* tween(c, 1.5, (u) => {
      k.fig.armR.rotation.z = Math.sin(u * PI * 6) * 0.35;
      k.fig.armR.rotation.x = -2.5;
    });
    yield* tween(c, 0.35, (u) => {
      k.fig.armR.rotation.x = -2.5 * (1 - u);
      k.fig.armR.rotation.z *= 1 - u;
    });
  }
  rest(k.fig);
  k.place();
}

/** Stand about for `secs` (cut short on wrap-up), now and then fidgeting. */
function* chill(c: Ctx, rng: RNG, k: Walker, secs: number): Co {
  for (let e = 0; e < secs && !c.self.ending; ) {
    if (secs - e > 3 && rng.chance(0.45)) {
      yield* fidget(c, rng, k);
      e += 2;
    } else {
      const s = Math.min(secs - e, rng.range(1, 2));
      yield* idle(c, s);
      e += s;
    }
  }
}

/** Walk to the feet end of an angel-to-be and face the way the kid will fall. */
function* angelSpot(c: Ctx, k: Walker, px: number, pz: number): Co {
  const len = 2.1 * k.fig.group.scale.x;
  yield* walk(c, k, px, pz + len / 2);
  yield* glide(c, k, px, pz + len / 2, px, pz + len / 2 + 1, 0.3);
}

/**
 * Walk to (px, pz + len/2), flop back into fresh snow with a puff, sweep an angel (arms and legs
 * stamp the fan), get up. `hands` -1/+1: that arm is held out straight to a friend. The kid ends standing at the feet.
 */
function* angel(c: Ctx, w: World, rng: RNG, k: Walker, px: number, pz: number, hands: number, flakes: Flakes, sweep = rng.range(3, 4), placed = false): Co {
  const sc = k.fig.group.scale.x;
  const len = 2.1 * sc;
  if (!placed) yield* angelSpot(c, k, px, pz);
  yield* tween(c, 0.7, (u) => {
    k.fig.group.rotation.x = -sm(u) * (PI / 2);
    k.place(0.2 * sc * sm(u));
    k.fig.group.rotation.x = -sm(u) * (PI / 2);
    if (u > 0.9) arms(k.fig, 0);
  });
  w.sound('puff', k.x);
  flakes.burst(px, 0.25, pz, 8, 1.3, rng);
  const shoulderZ = pz + len / 2 - len * 0.62;
  yield* tween(c, sweep, (u) => {
    const s = 0.5 - 0.5 * Math.cos(u * TAU * 2.5);
    const arm = 0.25 + s * 2.4;
    const aR = hands === 1 ? 1.45 : arm;
    const aL = hands === -1 ? 1.45 : arm;
    k.fig.armR.rotation.z = aR;
    k.fig.armL.rotation.z = -aL;
    k.fig.legR.rotation.z = 0.05 + s * 0.45;
    k.fig.legL.rotation.z = -0.05 - s * 0.45;
    for (let l = 0.3; l < 1.05; l += 0.12) {
      w.stamp(px + Math.sin(aR) * l, shoulderZ + Math.cos(aR) * l, 1, 1);
      w.stamp(px - Math.sin(aL) * l, shoulderZ + Math.cos(aL) * l, 1, 1);
      w.stamp(px + Math.sin(0.05 + s * 0.45) * l, pz + len / 2 - 0.1 + l * 0.8, 1, 1);
      w.stamp(px - Math.sin(0.05 + s * 0.45) * l, pz + len / 2 - 0.1 + l * 0.8, 1, 1);
    }
    for (let l = 0; l < len; l += 0.15) w.stamp(px, pz + len / 2 - l, 1, 2);
    w.stamp(px, pz + len / 2 - len - 0.15, 1, 2);
  });
  yield* wait(c, 0.8);
  yield* tween(c, 0.7, (u) => {
    k.fig.group.rotation.x = -(1 - sm(u)) * (PI / 2);
    k.place(0.2 * sc * (1 - sm(u)));
    k.fig.group.rotation.x = -(1 - sm(u)) * (PI / 2);
  });
  rest(k.fig);
  k.place();
}

/** Step back beyond the feet and look down at the angel, leaning over a little, with a slow nod. */
function* admire(c: Ctx, k: Walker, px: number, pz: number): Co {
  const len = 2.1 * k.fig.group.scale.x;
  yield* walk(c, k, px + 0.2, pz + len / 2 + 1.1);
  yield* glide(c, k, px + 0.2, pz + len / 2 + 1.1, px, pz, 0.4);
  yield* tween(c, 2.6, (u) => {
    bend(k.fig, 0.22 * Math.sin(Math.min(1, u * 3) * PI * 0.5) * (1 - clamp((u - 0.9) * 10, 0, 1)) + Math.sin(u * PI * 3) * 0.04);
    k.fig.armL.rotation.x = k.fig.armR.rotation.x = 0.3 * Math.sin(Math.min(1, u * 3) * PI * 0.5);
  });
  rest(k.fig);
  k.place();
}

// ---- Rolling balls (snowman, giant snowball) ------------------------------------------

const ease = (u: number) => u * u * (3 - 2 * u);
const IDENT = new THREE.Quaternion();

/** Run several coroutines side by side until every one has finished. */
function* all(...gens: Co[]): Co {
  const live = gens.slice();
  while (live.length) {
    for (let i = live.length - 1; i >= 0; i--) if (live[i].next().done) live.splice(i, 1);
    if (live.length) yield;
  }
}

/** Slide a Walker to an exact spot and heading (walk() stops up to half a unit short). */
function* glide(c: Ctx, k: Walker, x: number, z: number, fx = x, fz = z, dur = 0.4): Co {
  const x0 = k.x;
  const z0 = k.z;
  const h0x = k.hx;
  const h0z = k.hz;
  let hx = fx - x;
  let hz = fz - z;
  const hl = Math.hypot(hx, hz);
  if (hl < 1e-3) (hx = h0x), (hz = h0z);
  else (hx /= hl), (hz /= hl);
  yield* tween(c, dur, (u) => {
    const s = sm(u);
    k.x = lerp(x0, x, s);
    k.z = lerp(z0, z, s);
    const ax = lerp(h0x, hx, s);
    const az = lerp(h0z, hz, s);
    const l = Math.hypot(ax, az) || 1;
    k.hx = ax / l;
    k.hz = az / l;
    const a = Math.sin(u * PI * 2) * 0.35 * (1 - u);
    k.fig.legL.rotation.x = a;
    k.fig.legR.rotation.x = -a;
    k.place();
  });
  k.fig.legL.rotation.x = k.fig.legR.rotation.x = 0;
}

/** Reach up (u = 0..1): arms overhead, a little on tiptoe. */
function reachUp(k: Walker, u: number, hold = 0): void {
  const sc = k.fig.group.scale.x;
  arms(k.fig, -1.2 - 1.4 * u);
  bend(k.fig, -0.12 * u);
  k.place(0.11 * sc * u + hold);
}

const GEM = [[1, 1, 1], [-1, 1, 1], [1, -1, 1], [1, 1, -1], [-1, -1, 1], [-1, 1, -1], [1, -1, -1], [-1, -1, -1]];

/**
 * A snowball that really rolls: a rounded "gem" of three overlapping boxes with
 * off-white dimples, so you can see it turn. The root sits on the ground and is
 * scaled to the diameter, the spinner inside turns about the rolling axis.
 */
class Snowball {
  /** Top level, always on the ground (the director hides owned props that sit high). */
  readonly root = new THREE.Group();
  /** Scaled to the diameter; its y is the height of the ball's base. */
  readonly body = new THREE.Group();
  private spin = new THREE.Group();
  private q = new THREE.Quaternion();
  private dq = new THREE.Quaternion();
  private ax = new THREE.Vector3();
  r = 0.1;
  x = 0;
  z = 0;
  cy = 0;
  constructor(private w: World, rng: RNG) {
    this.spin.position.y = 0.5;
    this.body.add(this.spin);
    this.root.add(this.body);
    const a = mesh(boxGeo(0.7, 0.7, 0.7), SNOW, 0, 0, 0, this.spin);
    const b = mesh(boxGeo(0.7, 0.7, 0.7), SNOW, 0, 0, 0, this.spin);
    const c = mesh(boxGeo(0.7, 0.7, 0.7), SNOW, 0, 0, 0, this.spin);
    b.rotation.y = PI / 4;
    c.rotation.x = PI / 4;
    a.castShadow = b.castShadow = c.castShadow = false;
    for (const [dx, dy, dz] of GEM) mesh(boxGeo(0.15, 0.15, 0.15), 0xc9d3ea, dx * 0.29, dy * 0.29, dz * 0.29, this.spin).castShadow = false;
    this.q.setFromEuler(new THREE.Euler(rng.range(0, TAU), rng.range(0, TAU), rng.range(0, TAU)));
    this.spin.quaternion.copy(this.q);
    this.root.visible = false;
    w.scene.add(this.root);
  }
  size(r: number): void {
    this.r = r;
    this.body.scale.setScalar(r * 2);
  }
  /** Centre at (x, z), height cy. */
  put(x: number, z: number, cy: number): void {
    this.x = x;
    this.z = z;
    this.cy = cy;
    this.w.cam.place(this.root, x, z, 0);
    const p = this.w.cam.ppu * this.w.cam.cos;
    this.body.position.y = Math.round((cy - this.r) * p) / p;
  }
  /** Turn toward the upright pose (t 0..1), so a stacked ball has a known face. */
  squareUp(t: number): void {
    this.spin.quaternion.copy(this.q).slerp(IDENT, t);
  }
  /** Roll forward `d` units heading (hx, hz): the top moves the way we go. */
  turn(d: number, hx: number, hz: number): void {
    this.ax.set(hz, 0, -hx);
    this.dq.setFromAxisAngle(this.ax, d / this.r);
    this.q.premultiply(this.dq).normalize();
    this.spin.quaternion.copy(this.q);
  }
}

/** A polyline with arc length: the track a ball is pushed along. */
class Path {
  private xs: number[] = [];
  private zs: number[] = [];
  private cum: number[] = [];
  readonly len: number;
  private i = 0;
  constructor(pts: Pt[]) {
    let l = 0;
    pts.forEach((p, k) => {
      if (k) l += Math.hypot(p.x - pts[k - 1].x, p.z - pts[k - 1].z);
      this.xs.push(p.x);
      this.zs.push(p.z);
      this.cum.push(l);
    });
    this.len = Math.max(l, 0.1);
  }
  /** Position after distance d. `keep` false = a peek that does not advance the cursor. */
  at(d: number, out: Pt, keep = true): Pt {
    const n = this.xs.length;
    let i = this.i;
    while (i < n - 2 && this.cum[i + 1] < d) i++;
    if (keep) this.i = i;
    const l = this.cum[i + 1] - this.cum[i] || 1;
    const u = clamp((d - this.cum[i]) / l, 0, 1);
    out.x = lerp(this.xs[i], this.xs[i + 1], u);
    out.z = lerp(this.zs[i], this.zs[i + 1], u);
    return out;
  }
}

type RollKind = 'spiral' | 'wiggle' | 'loop';

/**
 * A meandering rolling track from S to T, kept inside radius 4.5 of C. 'spiral'
 * winds inward around T (S must be on a ring around it); 'wiggle' weaves; 'loop'
 * makes a full circle on the way. The cleared snow shows each of them.
 */
function meander(rng: RNG, S: Pt, T: Pt, C: Pt, kind: RollKind, lim = 4.5): Pt[] {
  const pts: Pt[] = [];
  const dx = T.x - S.x;
  const dz = T.z - S.z;
  const L = Math.hypot(dx, dz) || 1;
  const px = -dz / L;
  const pz = dx / L;
  const dir = rng.chance(0.5) ? 1 : -1;
  if (kind === 'spiral') {
    const a0 = Math.atan2(S.z - T.z, S.x - T.x);
    const turns = rng.range(1.1, 1.6);
    for (let i = 0; i <= 56; i++) {
      const s = i / 56;
      const a = a0 + dir * turns * TAU * Math.min(1, s / 0.8);
      pts.push({ x: T.x + Math.cos(a) * L * (1 - s), z: T.z + Math.sin(a) * L * (1 - s) });
    }
  } else if (kind === 'wiggle') {
    const amp = rng.range(0.9, 1.7) * dir;
    const k = rng.pick([1, 1.5, 2]);
    for (let i = 0; i <= 40; i++) {
      const s = i / 40;
      const off = Math.sin(TAU * k * s) * amp * Math.sqrt(Math.sin(PI * s));
      pts.push({ x: S.x + dx * s + px * off, z: S.z + dz * s + pz * off });
    }
  } else {
    const R = rng.range(0.9, 1.2);
    const mx = (S.x + T.x) / 2 + px * dir * rng.range(0.7, 1.1);
    const mz = (S.z + T.z) / 2 + pz * dir * rng.range(0.7, 1.1);
    const a0 = Math.atan2(S.z - mz, S.x - mx);
    pts.push({ x: S.x, z: S.z });
    for (let i = 0; i <= 24; i++) pts.push({ x: mx + Math.cos(a0 + (dir * TAU * i) / 24) * R, z: mz + Math.sin(a0 + (dir * TAU * i) / 24) * R });
    pts.push({ x: T.x, z: T.z });
  }
  for (const p of pts) {
    const r = Math.hypot(p.x - C.x, p.z - C.z);
    if (r > lim) (p.x = C.x + ((p.x - C.x) / r) * lim), (p.z = C.z + ((p.z - C.z) / r) * lim);
  }
  return pts;
}

const _a: Pt = { x: 0, z: 0 };
const _b: Pt = { x: 0, z: 0 };

/** Start of a path and the way it first heads. */
function startOf(p: Path, out: { x: number; z: number; hx: number; hz: number }): void {
  p.at(0, _a, false);
  p.at(0.7, _b, false);
  const l = Math.hypot(_b.x - _a.x, _b.z - _a.z) || 1;
  out.x = _a.x;
  out.z = _a.z;
  out.hx = (_b.x - _a.x) / l;
  out.hz = (_b.z - _a.z) / l;
}

/**
 * Pack a snowball in the hands (crouch, pat it between the palms while it grows),
 * then set it down at the start of its track.
 */
function* pack(c: Ctx, w: World, rng: RNG, k: Walker, b: Snowball, p: Path, flakes: Flakes): Co {
  const s = { x: 0, z: 0, hx: 0, hz: 0 };
  startOf(p, s);
  const r0 = 0.17;
  const gap = r0 + 0.42;
  const px = s.x - s.hx * gap;
  const pz = s.z - s.hz * gap;
  yield* walk(c, k, px, pz);
  yield* glide(c, k, px, pz, s.x, s.z, 0.4);
  const sc = k.fig.group.scale.x;
  const hand = (pat = 0) => b.put(k.x + k.hx * 0.3, k.z + k.hz * 0.3, 0.42 * sc + 0.03 * pat);
  b.size(0.05);
  yield* tween(c, 0.6, (u) => {
    bend(k.fig, 0.5 * u, 0.9 * u);
    arms(k.fig, 0.5 * u);
  });
  w.sound('snow', k.x);
  b.root.visible = true;
  hand();
  yield* tween(c, 2.4, (u) => {
    const pat = Math.sin(u * TAU * 4);
    arms(k.fig, -0.9 + 0.12 * pat, -0.9 - 0.12 * pat);
    b.size(lerp(0.05, r0, sm(u)));
    hand(pat);
    if (u > 0.5 && u < 0.5 + c.dt / 2.4) w.sound('snow', k.x);
  });
  yield* tween(c, 0.7, (u) => {
    const e = sm(u);
    bend(k.fig, lerp(0.5, 0.3, e), 0.9 * (1 - e));
    arms(k.fig, lerp(-0.9, -1.15, e));
    b.put(lerp(k.x + k.hx * 0.3, s.x, e), lerp(k.z + k.hz * 0.3, s.z, e), lerp(0.42 * sc, r0 * 0.94, e));
  });
  b.put(s.x, s.z, r0 * 0.94);
  w.sound('puff', s.x);
  w.stamp(s.x, s.z, 1, 1);
  flakes.burst(s.x, 0.1, s.z, 3, 0.6, rng);
}

/**
 * Push a ball along its track. It grows with the distance rolled (radius ~ sqrt of
 * the area picked up), turns as it goes, and leaves a deep band as wide as itself.
 * Cut short (the ball stays where it is) if the activity is asked to wrap up.
 */
function* rollOn(c: Ctx, w: World, rng: RNG, k: Walker, b: Snowball, p: Path, r0: number, r1: number, speed: number, flakes: Flakes): Co {
  const pos: Pt = { x: 0, z: 0 };
  const ahead: Pt = { x: 0, z: 0 };
  let d = 0;
  let hx = k.hx;
  let hz = k.hz;
  let ph = 0;
  let lastBand = -1;
  let lastStep = 0;
  let lastSpray = 0;
  let foot = 1;
  b.root.visible = true;
  while (d < p.len && !c.self.ending) {
    const grow = d / p.len;
    const v = speed * lerp(1, 0.65, grow);
    d = Math.min(p.len, d + v * c.dt);
    p.at(d, pos);
    p.at(d + 0.5, ahead, false);
    const l = Math.hypot(ahead.x - pos.x, ahead.z - pos.z);
    if (l > 1e-3) {
      hx = lerp(hx, (ahead.x - pos.x) / l, Math.min(1, c.dt * 5));
      hz = lerp(hz, (ahead.z - pos.z) / l, Math.min(1, c.dt * 5));
      const hl = Math.hypot(hx, hz) || 1;
      hx /= hl;
      hz /= hl;
    }
    const r = Math.sqrt(r0 * r0 + (r1 * r1 - r0 * r0) * grow);
    b.size(r);
    b.put(pos.x, pos.z, r * 0.94);
    b.turn(v * c.dt, hx, hz);
    // The pusher: leaning in, arms out, small steps behind the ball.
    k.hx = hx;
    k.hz = hz;
    k.x = pos.x - hx * (r + 0.42);
    k.z = pos.z - hz * (r + 0.42);
    k.place();
    ph += (v * c.dt * PI) / 0.4;
    bend(k.fig, lerp(0.62, 0.32, grow));
    k.fig.legL.rotation.x = Math.sin(ph) * 0.5;
    k.fig.legR.rotation.x = -Math.sin(ph) * 0.5;
    arms(k.fig, -1.2);
    // The trail: a band as wide as the ball, pressed deep.
    if (d - lastBand > 0.1) {
      lastBand = d;
      for (let o = -r; o <= r + 0.01; o += 0.11) w.stamp(pos.x + hz * o, pos.z - hx * o, 1, 1);
    }
    if (d - lastStep > 0.42) {
      lastStep = d;
      foot = -foot;
      w.stamp(k.x + hz * 0.19 * foot, k.z - hx * 0.19 * foot, 0.95);
      w.sound('snow', k.x, k.z);
    }
    if (d - lastSpray > 1.4) {
      lastSpray = d;
      flakes.burst(pos.x - hx * r * 0.8, 0.1, pos.z - hz * r * 0.8, 2, 0.5, rng);
    }
    yield;
  }
  rest(k.fig);
  k.place();
}

// ---- 1. Snowman -------------------------------------------------------------------------

const DARK = 0x222228;

/** The one-off materials of a snowman: balls, the face, supplies lying at the edge. */
interface SM {
  cx: number;
  cz: number;
  /** Radii bottom to top and the centre height each rests at. */
  R: number[];
  cy: number[];
  a0: number;
  balls: Snowball[];
  /** The head's frame: everything on the head is parented to it, so a crooked head carries its face. */
  rig: THREE.Group;
  /** Ground-level parent of the rig and of the stick arms. */
  anchor: THREE.Group;
  rigX: number;
  /** Family variant: -1 left, +1 right, 0 alone. */
  side: number;
  /** Where the balls get staged (angle round the base) and the base's track. */
  stageA: number;
  basePath: Path | null;
  tilt: number;
  rich: boolean;
  donor: number;
  scarf: THREE.Group;
  handScarf: THREE.Mesh;
  face: THREE.Mesh[];
  handful: THREE.Mesh;
  sticks: THREE.Mesh[];
  stickAt: Pt[];
  coal: THREE.Mesh[];
  coalAt: Pt;
  carrot: THREE.Mesh;
  carrotAt: Pt;
  hat: THREE.Group | null;
  hatAt: Pt;
}

/** The scarf box on a figure's neck (matched by size and height, the colour is not unique). */
function scarfMesh(f: Figure): THREE.Mesh | null {
  for (const ch of f.torso.children) {
    const m = ch as THREE.Mesh;
    const p = (m.geometry as THREE.BoxGeometry | undefined)?.parameters;
    if (p && Math.abs(p.height - 0.16) < 0.02 && Math.abs(m.position.y - 0.94) < 0.03) return m;
  }
  return null;
}

function makeSM(w: World, rng: RNG, x: number, z: number, cx: number, cz: number, R: number[], rich: boolean, scarfCol: number, donor: number, side = 0): SM {
  const a0 = rng.range(0, TAU);
  const cy: number[] = [];
  R.forEach((r, i) => cy.push(i ? cy[i - 1] + R[i - 1] + r - 0.07 : r * 0.94));
  const anchor = new THREE.Group();
  w.scene.add(anchor);
  w.cam.place(anchor, cx, cz, 0);
  const rig = new THREE.Group();
  anchor.add(rig);
  const R2 = R[R.length - 1];
  const balls = R.map(() => new Snowball(w, rng));
  // Supplies are lying at the edge of the clearing from the start: the director builds
  // them in with everything else, and the kids carry them over one by one.
  const as = a0 + 3.15;
  const sx0 = ringX(x, 4.3, as);
  const sz0 = ringZ(z, 4.3, as);
  const tx = -Math.sin(as);
  const tz = Math.cos(as);
  const at = (o: number): Pt => ({ x: sx0 + tx * o, z: sz0 + tz * o });
  const put = <T extends THREE.Object3D>(o: T, p: Pt, y: number): T => {
    w.scene.add(o);
    w.cam.place(o, p.x, p.z, y);
    return o;
  };
  const stickAt = [at(-1.2), at(-0.7)];
  const sticks = stickAt.map((p) => {
    const m = put(box(0.9, 0.06, 0.06, 0x5a3a22), p, 0.03);
    m.rotation.y = rng.range(0, PI);
    return m;
  });
  const coalAt = at(0);
  const coal = Array.from({ length: 9 }, () => {
    const s = rng.range(0.07, 0.1);
    return put(box(s, s, s, rng.chance(0.3) ? 0x34343c : DARK), { x: coalAt.x + rng.range(-0.18, 0.18), z: coalAt.z + rng.range(-0.18, 0.18) }, s / 2);
  });
  const carrotAt = at(0.55);
  const carrot = put(box(0.07, 0.07, 0.3, 0xe8873a), carrotAt, 0.035);
  carrot.rotation.y = rng.range(0, PI);
  const hatAt = at(1.2);
  let hat: THREE.Group | null = null;
  if (rich && rng.chance(0.65)) {
    hat = new THREE.Group();
    if (rng.chance(0.5)) {
      box(0.5, 0.05, 0.5, 0x2a2a30, 0, 0, 0, hat); // top hat
      box(0.32, 0.3, 0.32, 0x2a2a30, 0, 0.05, 0, hat);
      box(0.33, 0.06, 0.33, 0xc2453f, 0, 0.08, 0, hat);
    } else {
      box(0.4, 0.34, 0.4, 0x8a96a8, 0, 0, 0, hat); // a bucket
      box(0.46, 0.05, 0.46, 0xa8b2c4, 0, 0.3, 0, hat);
    }
    put(hat, hatAt, 0);
    hat.rotation.y = rng.range(0, TAU);
  }
  const ps = clamp(R2 * 0.28, 0.06, 0.1);
  const face = Array.from({ length: 7 }, () => {
    const m = box(ps, ps, ps * 0.8, DARK);
    m.visible = false;
    w.scene.add(m);
    return m;
  });
  const handful = box(0.12, 0.08, 0.1, DARK);
  handful.visible = false;
  w.scene.add(handful);
  const handScarf = box(0.3, 0.1, 0.2, scarfCol);
  handScarf.visible = false;
  w.scene.add(handScarf);
  const scarf = new THREE.Group();
  box(R2 * 1.75, 0.11, R2 * 1.75, scarfCol, 0, -R2 * 0.8 - 0.05, 0, scarf);
  box(0.11, 0.32, 0.07, scarfCol, R2 * 0.4, -R2 * 0.8 - 0.36, R2 * 0.9, scarf);
  scarf.visible = false;
  rig.add(scarf);
  return { cx, cz, R, cy, a0, balls, rig, anchor, rigX: 0, side, stageA: 0, basePath: null, tilt: 0, rich, donor, scarf, handScarf, face, handful, sticks, stickAt, coal, coalAt, carrot, carrotAt, hat, hatAt };
}

const _v = new THREE.Vector3();

/** Kids make a snowman: pack, roll, stack, decorate, admire. One short story, about a minute and a half. */
const snowman: ActivityDef = {
  id: 'snowman',
  radius: 5,
  weight: 1.6,
  life: [150, 260],
  spawn(w, x, z, rng, home) {
    const v = rng.next();
    const variant = v < 0.5 ? 'classic' : v < 0.7 ? 'tall' : v < 0.85 ? 'little' : 'family';
    const f = rng.range(0.92, 1.12);
    const nk = variant === 'little' ? rng.int(1, 2) : variant === 'family' ? rng.int(2, 3) : rng.pick([1, 2, 2, 3, 3]);
    const a0k = rng.range(0, TAU);
    const scarfOf: number[] = [];
    const kids = Array.from({ length: nk }, (_, j) => {
      const coat = rng.pick(COATS);
      const scarf = rng.pick(COATS.filter((q) => q !== coat));
      scarfOf.push(scarf);
      const o: FigureOpts = { coat, scarf };
      if (variant === 'little' || (nk > 1 && j === nk - 1)) o.scale = rng.range(0.58, 0.64);
      return mkKid(w, rng, ringX(x, 3.5, a0k + j * 2.1), ringZ(z, 3.5, a0k + j * 2.1), home, o);
    });
    const lead = kids[0];
    const mate = kids[1] ?? null;
    const tiny = kids[nk - 1];
    const donor = nk - 1;
    const radii = variant === 'tall' ? [0.46, 0.38, 0.31, 0.24] : variant === 'little' ? [0.36, 0.26] : [0.55, 0.42, 0.3];
    const off = variant === 'family' ? 1.35 : 0;
    const sms: SM[] = [makeSM(w, rng, x, z, x - off, z, radii.map((r) => r * f), variant !== 'little', scarfOf[donor], donor, variant === 'family' ? -1 : 0)];
    if (variant === 'family') sms.push(makeSM(w, rng, x, z, x + off, z + 0.4, [0.34 * f, 0.25 * f], false, 0, -1, 1));
    const flakes = new Flakes(w, 28);
    const C: Pt = { x, z };

    const settleHead = (sm: SM) => {
      const p = w.cam.ppu * w.cam.cos;
      sm.rig.position.set(sm.rigX, Math.round(sm.cy[sm.R.length - 1] * p) / p, 0);
    };
    const tidy = (c: Ctx) => all(...kids.map((k) => relax(c, k.fig, 0.4)));

    // Decide the base's track first: where the other balls get staged follows from where it arrives
    // (opposite side), so nothing is ploughed through. A family keeps to its own side.
    function planBase(sm: SM): void {
      const fam = sm.side !== 0;
      const T: Pt = { x: sm.cx, z: sm.cz };
      const rr = fam ? 2.4 : rng.range(3.0, 3.6);
      const aS = fam ? PI / 2 + rng.range(-0.4, 0.4) : sm.a0 + 1;
      const S: Pt = { x: ringX(sm.cx, rr, aS), z: ringZ(sm.cz, rr, aS) };
      const kind: RollKind = fam ? rng.pick<RollKind>(['wiggle', 'loop']) : rng.chance(0.65) ? 'spiral' : 'loop';
      const p = new Path(meander(rng, S, T, C, kind, 3.9));
      sm.basePath = p;
      if (fam) sm.stageA = sm.side > 0 ? 0 : PI;
      else {
        p.at(Math.max(0, p.len - 0.8), _a, false);
        sm.stageA = Math.atan2(_a.z - T.z, _a.x - T.x) + PI;
      }
    }

    // One kid packs a ball and rolls it along its own meandering track.
    function* oneBall(c: Ctx, sm: SM, k: Walker, i: number): Co {
      const b = sm.balls[i];
      let T: Pt = { x: sm.cx, z: sm.cz };
      let p = sm.basePath!;
      if (i > 0) {
        const ang = sm.stageA + (i - sm.R.length / 2);
        const d = sm.R[0] + sm.R[i] + 0.95;
        T = { x: ringX(sm.cx, d, ang), z: ringZ(sm.cz, d, ang) };
        const rr = sm.side ? 2.9 : 3.4;
        const aS = ang + rng.range(0.6, 1.2) * (rng.chance(0.5) ? 1 : -1);
        p = new Path(meander(rng, { x: ringX(sm.cx, rr, aS), z: ringZ(sm.cz, rr, aS) }, T, C, rng.pick<RollKind>(['wiggle', 'wiggle', 'loop']), 3.9));
      }
      yield* pack(c, w, rng, k, b, p, flakes);
      if (c.self.ending) return;
      yield* rollOn(c, w, rng, k, b, p, 0.17, sm.R[i], rng.range(0.8, 1.0), flakes);
      if (c.self.ending) return;
      b.put(T.x, T.z, b.r * 0.94);
      w.sound('puff', T.x);
      yield* wait(c, 0.3);
    }

    // Lift a middle ball onto the stack: both kids crouch at its sides, heave it up on an arc, a little wobble.
    function* liftMid(c: Ctx, sm: SM, i: number, L: Walker[]): Co {
      const b = sm.balls[i];
      const R = b.r;
      const bx = b.x;
      const bz = b.z;
      const cy0 = b.cy;
      const cy1 = sm.cy[i];
      let dx = sm.cx - bx;
      let dz = sm.cz - bz;
      const dl = Math.hypot(dx, dz) || 1;
      dx /= dl;
      dz /= dl;
      const px = dz;
      const pz = -dx;
      const side = (j: number) => (L.length === 1 ? 0 : j ? 1 : -1);
      const off0 = R + 0.45;
      const off1 = sm.R[0] + 0.42;
      const kx = (j: number, off: number, X: number) => (L.length === 1 ? X - dx * off : X + px * side(j) * off);
      const kz = (j: number, off: number, Z: number) => (L.length === 1 ? Z - dz * off : Z + pz * side(j) * off);
      yield* all(...L.map((k, j) => (function* (): Co { yield* walk(c, k, kx(j, off0, bx), kz(j, off0, bz)); yield* glide(c, k, kx(j, off0, bx), kz(j, off0, bz), bx, bz, 0.3); })()));
      yield* tween(c, 0.8, (u) => {
        for (let j = 0; j < L.length; j++) {
          bend(L[j].fig, 0.45 * u, 0.9 * u);
          arms(L[j].fig, -1.0 * u);
        }
      });
      w.sound('snow', bx);
      yield* tween(c, 2.2, (u) => {
        const s = ease(u);
        const X = lerp(bx, sm.cx, s);
        const Z = lerp(bz, sm.cz, s);
        b.put(X, Z, lerp(cy0, cy1, s) + Math.sin(PI * u) * 0.35);
        b.body.rotation.z = Math.sin(u * PI * 3) * 0.07 * Math.sin(PI * u);
        const up = clamp((u - 0.25) / 0.6, 0, 1);
        for (let j = 0; j < L.length; j++) {
          const k = L[j];
          const sc = k.fig.group.scale.x;
          const off = lerp(off0, off1, s);
          k.x = kx(j, off, X);
          k.z = kz(j, off, Z);
          k.hx = L.length === 1 ? dx : -px * side(j);
          k.hz = L.length === 1 ? dz : -pz * side(j);
          bend(k.fig, 0.45 * (1 - up) - 0.1 * up, 0.9 * (1 - ease(Math.min(1, u * 2))));
          arms(k.fig, -1.0 - 1.7 * up);
          k.place(0.1 * sc * up);
        }
        b.squareUp(s);
      });
      b.body.rotation.z = 0;
      w.sound('puff', sm.cx);
      w.stamp(sm.cx, sm.cz, 0.9, 2);
      flakes.burst(sm.cx, cy1 - R * 0.8, sm.cz, 6, 1.1, rng);
      yield* all(...L.map((k) => relax(c, k.fig, 0.6)));
      for (const k of L) {
        rest(k.fig);
        k.place();
      }
    }

    // The head: the smallest kid carries it over, a friend boosts them up (or they stand on tiptoe and hop), and sets it on top.
    function* headUp(c: Ctx, sm: SM): Co {
      const i = sm.R.length - 1;
      const b = sm.balls[i];
      const R = b.r;
      const k = tiny;
      const helper = nk > 1 ? (k === lead ? mate! : lead) : null;
      const sc = k.fig.group.scale.x;
      let dx = sm.cx - b.x;
      let dz = sm.cz - b.z;
      const dl = Math.hypot(dx, dz) || 1;
      dx /= dl;
      dz /= dl;
      const chest = 0.75 * sc;
      const cy0 = b.cy;
      yield* walk(c, k, b.x - dx * (R + 0.45), b.z - dz * (R + 0.45));
      yield* glide(c, k, b.x - dx * (R + 0.42), b.z - dz * (R + 0.42), b.x, b.z, 0.3);
      yield* tween(c, 0.7, (u) => {
        bend(k.fig, 0.5 * u, 0.9 * u);
        arms(k.fig, -1.0 * u);
      });
      w.sound('snow', b.x);
      const bx0 = b.x;
      const bz0 = b.z;
      const carry = () => b.put(k.x + k.hx * (R + 0.2), k.z + k.hz * (R + 0.2), chest + R);
      yield* tween(c, 0.7, (u) => {
        bend(k.fig, lerp(0.5, 0.15, u), 0.9 * (1 - ease(u)));
        arms(k.fig, -1.1);
        b.put(lerp(bx0, k.x + k.hx * (R + 0.2), ease(u)), lerp(bz0, k.z + k.hz * (R + 0.2), ease(u)), lerp(cy0, chest + R, ease(u)));
      });
      // Carry it to the front of the snowman (the face looks at the viewer).
      const fx = sm.cx + 0.05;
      const fz = sm.cz + sm.R[0] + 0.55;
      yield* walk(c, k, fx, fz, () => {
        arms(k.fig, -1.1);
        bend(k.fig, 0.15);
        k.face(fx, fz);
        carry();
      });
      yield* glide(c, k, fx, fz, sm.cx, sm.cz, 0.3);
      carry();
      if (helper) {
        yield* walk(c, helper, fx + 0.6, fz);
        yield* glide(c, helper, fx + 0.6, fz + 0.05, fx, fz, 0.3);
        yield* tween(c, 0.5, (u) => bend(helper.fig, 0.1 * u, 0.9 * u));
      }
      // Boost: the helper straightens up, lifting the little one with them.
      const hy = 0.5;
      yield* tween(c, 0.9, (u) => {
        const s = ease(u);
        k.place(helper ? hy * s : 0.1 * sc * s);
        if (helper) {
          bend(helper.fig, 0.1, 0.9 * (1 - s));
          arms(helper.fig, -0.4 - 0.8 * s);
        }
        arms(k.fig, -1.1 - 0.9 * s);
        b.put(k.x + k.hx * (R + 0.2), k.z + k.hz * (R + 0.2), chest + R + (helper ? hy * s : 0.1 * sc * s) + 0.25 * s);
      });
      // Up and onto the top.
      const bx = b.x;
      const bz = b.z;
      const by = b.cy;
      const ty = sm.cy[i];
      const lift = helper ? hy : 0.1 * sc;
      yield* tween(c, 1.1, (u) => {
        const s = ease(u);
        arms(k.fig, -2.0 - 0.7 * s);
        bend(k.fig, 0.15 - 0.27 * s);
        const hop = helper ? 0 : Math.sin(clamp((u - 0.45) / 0.35, 0, 1) * PI) * 0.18; // alone: a little hop to reach
        k.place(lift + hop);
        b.put(lerp(bx, sm.cx, s), lerp(bz, sm.cz, s), lerp(by, ty, s) + Math.sin(PI * u) * 0.3 + hop * 0.6);
        b.body.rotation.z = Math.sin(u * PI * 3) * 0.08 * Math.sin(PI * u);
        b.squareUp(s);
      });
      b.body.rotation.z = 0;
      // The head joins its rig: from now on a tilt carries the face along.
      sm.rig.add(b.root);
      b.root.position.set(0, -R, 0);
      b.body.position.y = 0;
      sm.tilt = rng.chance(0.4) ? rng.pick([-1, 1]) * rng.range(0.14, 0.24) : 0;
      sm.rigX = sm.tilt * 0.3;
      settleHead(sm);
      sm.rig.rotation.z = 0;
      w.sound('puff', sm.cx);
      flakes.burst(sm.cx, ty - R * 0.9, sm.cz, 7, 1.0, rng);
      yield* tween(c, 0.6, (u) => {
        sm.rig.rotation.z = sm.tilt * ease(u) + Math.sin(u * PI * 3) * 0.05 * (1 - u);
        arms(k.fig, -2.7 + 1.0 * u);
      });
      // Lower the little one, and everyone relaxes.
      yield* tween(c, 0.7, (u) => {
        k.place(lift * (1 - ease(u)));
        if (helper) {
          bend(helper.fig, 0.1 * (1 - u), 0.9 * u * (1 - u) * 2);
          arms(helper.fig, -1.2 * (1 - u));
        }
        arms(k.fig, -1.7 * (1 - u));
        bend(k.fig, -0.12 * (1 - u));
      });
      rest(k.fig);
      k.place();
      if (helper) {
        rest(helper.fig);
        helper.place();
      }
    }

    // Walk to an item lying at the edge, crouch, and pick it up (`got` runs at the bottom).
    function* gather(c: Ctx, k: Walker, p: Pt, got: () => void): Co {
      let dx = x - p.x;
      let dz = z - p.z;
      const dl = Math.hypot(dx, dz) || 1;
      dx /= dl;
      dz /= dl;
      yield* walk(c, k, p.x + dx * 0.6, p.z + dz * 0.6);
      yield* glide(c, k, p.x + dx * 0.55, p.z + dz * 0.55, p.x, p.z, 0.3);
      yield* tween(c, 0.5, (u) => {
        bend(k.fig, 0.5 * u, 0.9 * u);
        arms(k.fig, 0.1 + 0.4 * u);
      });
      w.sound('snow', k.x);
      got();
      yield* wait(c, 0.2);
      yield* tween(c, 0.5, (u) => {
        bend(k.fig, 0.5 * (1 - u), 0.9 * (1 - u));
        arms(k.fig, lerp(0.5, -1.1, u));
      });
    }

    // Item in the hands, walking, to a spot.
    function* carryTo(c: Ctx, k: Walker, o: THREE.Object3D, tx: number, tz: number, y: number, yaw = false): Co {
      const each = () => {
        arms(k.fig, -1.1);
        hold(w, k, o, y);
        if (yaw) o.rotation.y = Math.atan2(k.hx, k.hz) + PI / 2;
      };
      yield* walk(c, k, tx, tz, each);
      yield* glide(c, k, tx, tz, sm0().cx, sm0().cz, 0.3);
      each();
    }
    let curSM: SM = sms[0];
    const sm0 = () => curSM;

    // Hand -> a spot on the head (in the rig's frame), then it stays there.
    function* fly(c: Ctx, sm: SM, k: Walker, o: THREE.Object3D, lx: number, ly: number, lz: number, dur = 0.3): Co {
      sm.anchor.updateMatrixWorld(true);
      _v.set(lx, ly, lz);
      sm.rig.localToWorld(_v);
      const ox = o.position.x;
      const oy = o.position.y;
      const oz = o.position.z;
      const tx = _v.x;
      const ty = _v.y;
      const tz = _v.z;
      const yaw0 = o.rotation.y;
      yield* tween(c, dur, (u) => {
        const s = ease(u);
        w.cam.place(o, lerp(ox, tx, s), lerp(oz, tz, s), lerp(oy, ty, s) + Math.sin(PI * u) * 0.1);
        o.rotation.y = yaw0 * (1 - s);
        reachUp(k, 1);
      });
      sm.rig.add(o);
      o.position.set(lx, ly, lz);
      o.rotation.set(0, 0, 0);
    }
    
    function* faceSpot(c: Ctx, sm: SM, k: Walker, dxk: number): Co {
      const fx = sm.cx + dxk;
      const fz = sm.cz + sm.R[0] + 0.32;
      yield* walk(c, k, fx, fz);
      yield* glide(c, k, fx, fz, sm.cx, sm.cz, 0.3);
    }

    // Coal from the pile: two eyes, then a smile, one pebble at a time.
    function* coalBeat(c: Ctx, sm: SM, k: Walker, dxk: number): Co {
      const sc = k.fig.group.scale.x;
      curSM = sm;
      yield* gather(c, k, sm.coalAt, () => {
        for (let i = 0; i < sm.coal.length; i++) sm.coal[i].visible = false;
        hold(w, k, sm.handful, 0.95);
        sm.handful.visible = true;
      });
      yield* walk(c, k, sm.cx + dxk, sm.cz + sm.R[0] + 0.32, () => {
        arms(k.fig, -1.1);
        hold(w, k, sm.handful, 0.95);
      });
      yield* glide(c, k, sm.cx + dxk, sm.cz + sm.R[0] + 0.32, sm.cx, sm.cz, 0.3);
      const R2 = sm.R[sm.R.length - 1];
      // Pebbles on the head's face (R2 units): two eyes, then a smile; z follows the surface of the gem.
      const spots: Array<[number, number]> = [[-0.36, 0.22], [0.36, 0.22], [-0.4, -0.2], [-0.2, -0.36], [0, -0.4], [0.2, -0.36], [0.4, -0.2]];
      for (let j = 0; j < 7; j++) {
        const m = sm.face[j];
        m.visible = true;
        hold(w, k, m, 0.95);
        yield* tween(c, 0.3, (u) => {
          reachUp(k, u);
          hold(w, k, m, lerp(0.95, 1.5, u));
          hold(w, k, sm.handful, lerp(0.95, 1.5, u) - 0.1);
        });
        const [lx, ly] = spots[j];
        yield* fly(c, sm, k, m, lx * R2, ly * R2, Math.max(0.7, 0.99 - Math.abs(lx), 0.99 - Math.abs(ly)) * R2 + 0.01, 0.3);
        w.sound('tap', sm.cx);
        yield* tween(c, 0.2, (u) => {
          reachUp(k, 1 - u);
          hold(w, k, sm.handful, 0.95);
        });
        if (c.self.ending) break;
      }
      sm.handful.visible = false;
      rest(k.fig);
      k.place();
    }

    function* carrotBeat(c: Ctx, sm: SM, k: Walker, dxk: number): Co {
      curSM = sm;
      yield* gather(c, k, sm.carrotAt, () => {});
      yield* carryTo(c, k, sm.carrot, sm.cx + dxk, sm.cz + sm.R[0] + 0.32, 0.95, true);
      const R2 = sm.R[sm.R.length - 1];
      yield* tween(c, 0.4, (u) => {
        reachUp(k, u);
        hold(w, k, sm.carrot, lerp(0.95, 1.5, u));
      });
      yield* fly(c, sm, k, sm.carrot, 0, -R2 * 0.1, R2 * 0.99 + 0.1, 0.3);
      w.sound('tap', sm.cx);
      yield* tween(c, 0.4, (u) => reachUp(k, 1 - u));
      rest(k.fig);
      k.place();
    }

    // A kid unwinds their own scarf (their neck goes back to coat colour) and wraps the snowman.
    function* scarfBeat(c: Ctx, sm: SM, k: Walker): Co {
      curSM = sm;
      const R2 = sm.R[sm.R.length - 1];
      yield* faceSpot(c, sm, k, 0.15);
      const m = scarfMesh(k.fig);
      yield* tween(c, 0.6, (u) => {
        arms(k.fig, -1.2 - 1.0 * Math.sin(Math.min(1, u * 1.5) * PI * 0.5));
        if (u > 0.5) {
          if (m) m.visible = false;
          sm.handScarf.visible = true;
        }
        k.place();
      });
      yield* tween(c, 0.5, (u) => {
        arms(k.fig, lerp(-2.2, -1.1, u));
        hold(w, k, sm.handScarf, 0.95);
      });
      yield* tween(c, 0.4, (u) => {
        reachUp(k, u);
        hold(w, k, sm.handScarf, lerp(0.95, 1.5, u));
      });
      yield* fly(c, sm, k, sm.handScarf, 0, -R2 * 0.8, 0, 0.3);
      sm.handScarf.visible = false;
      sm.scarf.visible = true;
      sm.scarf.scale.set(1.35, 1, 1.35);
      w.sound('puff', sm.cx);
      yield* tween(c, 0.5, (u) => {
        reachUp(k, 1 - u);
        sm.scarf.scale.set(lerp(1.35, 1, ease(u)), 1, lerp(1.35, 1, ease(u)));
      });
      rest(k.fig);
      k.place();
    }

    // A stick for an arm: fetched from the edge, carried over, poked in.
    function* stickBeat(c: Ctx, sm: SM, k: Walker, idx: number): Co {
      curSM = sm;
      const stick = sm.sticks[idx];
      const sx = idx ? 1 : -1;
      const ab = sm.R.length - 2;
      const Rb = sm.R[ab];
      yield* gather(c, k, sm.stickAt[idx], () => {});
      const gx = sm.cx + sx * (Rb + 0.8);
      const gz = sm.cz + 0.55;
      yield* carryTo(c, k, stick, gx, gz, 0.8, true);
      const a = 0.55;
      const fx = sm.cx + sx * (0.9 * Rb + 0.45 * Math.cos(a));
      const fy = sm.cy[ab] + 0.05 + 0.45 * Math.sin(a);
      const x0 = stick.position.x;
      const z0 = stick.position.z;
      const y0 = stick.position.y;
      const yaw0 = ((stick.rotation.y + PI / 2) % PI) - PI / 2;
      yield* tween(c, 0.7, (u) => {
        const s = ease(u);
        reachUp(k, Math.min(1, u * 2) * 0.7);
        w.cam.place(stick, lerp(x0, fx, s), lerp(z0, sm.cz, s), lerp(y0, fy, s));
        stick.rotation.y = yaw0 * (1 - s);
        stick.rotation.z = sx * a * s;
      });
      sm.anchor.add(stick); // from here on it is part of the snowman (and stays on retire)
      stick.position.set(fx - sm.cx, fy, 0);
      stick.rotation.set(0, 0, sx * a);
      w.sound('tap', fx);
      yield* tween(c, 0.4, (u) => reachUp(k, 0.7 * (1 - u)));
      rest(k.fig);
      k.place();
    }

    function* hatBeat(c: Ctx, sm: SM, k: Walker): Co {
      const hat = sm.hat;
      if (!hat) return;
      curSM = sm;
      const R2 = sm.R[sm.R.length - 1];
      yield* gather(c, k, sm.hatAt, () => {});
      yield* carryTo(c, k, hat, sm.cx + 0.1, sm.cz + sm.R[0] + 0.32, 0.9);
      yield* tween(c, 0.5, (u) => {
        reachUp(k, u);
        hold(w, k, hat, lerp(0.9, 1.45, u));
      });
      yield* fly(c, sm, k, hat, 0, R2 * 0.92, 0, 0.35);
      w.sound('puff', sm.cx);
      flakes.burst(sm.cx, sm.cy[sm.R.length - 1] + R2, sm.cz, 3, 0.7, rng);
      yield* tween(c, 0.4, (u) => reachUp(k, 1 - u));
      rest(k.fig);
      k.place();
    }

    // A crooked head: a kid reaches up and straightens it with a little shake.
    function* straighten(c: Ctx, sm: SM, k: Walker): Co {
      curSM = sm;
      yield* faceSpot(c, sm, k, 0);
      yield* tween(c, 0.5, (u) => reachUp(k, u));
      const r0 = sm.rigX;
      yield* tween(c, 1.0, (u) => {
        const s = ease(u);
        sm.rig.rotation.z = sm.tilt * (1 - s) + Math.sin(u * PI * 4) * 0.03 * (1 - u);
        sm.rigX = r0 * (1 - s);
        settleHead(sm);
        reachUp(k, 1);
      });
      sm.tilt = 0;
      sm.rigX = 0;
      sm.rig.rotation.z = 0;
      settleHead(sm);
      w.sound('puff', sm.cx);
      yield* tween(c, 0.5, (u) => reachUp(k, 1 - u));
      rest(k.fig);
      k.place();
    }

    // Everyone steps back; a hop or a hug; one waves at the snowman; the music notes it.
    function* celebrate(c: Ctx, sm: SM): Co {
      yield* all(...kids.map((k, j) => (function* (): Co {
        const sx = sm.cx + (j - (nk - 1) / 2) * 1.0;
        const sz = sm.cz + 3.1;
        yield* walk(c, k, sx, sz);
        yield* glide(c, k, sx, sz, sm.cx, sm.cz, 0.4);
      })()));
      if (c.self.ending) return;
      yield* wait(c, 0.8);
      w.cue('finish', sm.cx, sm.cz);
      if (nk > 1 && rng.chance(0.5)) {
        // A hug between the first two.
        const mx = (lead.x + mate!.x) / 2;
        yield* all(
          glide(c, lead, mx - 0.3, lead.z, mx + 0.3, lead.z, 0.5),
          glide(c, mate!, mx + 0.3, mate!.z, mx - 0.3, mate!.z, 0.5),
        );
        yield* tween(c, 2.2, (u) => {
          const e = Math.sin(Math.min(1, u * 3) * PI * 0.5);
          arms(lead.fig, -1.4 * e);
          arms(mate!.fig, -1.4 * e);
          bend(lead.fig, 0.15 * e);
          bend(mate!.fig, 0.15 * e);
          lead.fig.group.rotation.z = mate!.fig.group.rotation.z = Math.sin(u * PI * 3) * 0.04 * e;
        });
        lead.fig.group.rotation.z = mate!.fig.group.rotation.z = 0;
      } else {
        // A little hop for joy, twice.
        yield* tween(c, 1.6, (u) => {
          for (let j = 0; j < kids.length; j++) {
            arms(kids[j].fig, -2.5 * Math.sin(Math.min(1, u * 4) * PI * 0.5) * (1 - clamp((u - 0.85) * 6.6, 0, 1)));
            kids[j].place(Math.abs(Math.sin((u + j * 0.08) * PI * 2)) * 0.2);
          }
        });
      }
      for (const k of kids) {
        rest(k.fig);
        k.place();
      }
      yield* wait(c, 0.5);
      const waver = rng.pick(kids);
      waver.face(sm.cx, sm.cz);
      yield* tween(c, 0.4, (u) => arms(waver.fig, 0, -2.5 * u));
      yield* tween(c, 2.4, (u) => {
        waver.fig.armR.rotation.z = Math.sin(u * PI * 7) * 0.4;
        if (u > 0.05 && u < 0.05 + c.dt / 2.4) w.sound('swish', sm.cx);
      });
      yield* tween(c, 0.4, (u) => {
        waver.fig.armR.rotation.x = -2.5 * (1 - u);
        waver.fig.armR.rotation.z *= 1 - u;
      });
      rest(waver.fig);
      waver.place();
    }

    // The decorating, spread over however many kids there are. Every beat finishes what it has in
    // hand; when asked to wrap up, no new beat begins.
    function* decorate(c: Ctx, sm: SM): Co {
      const D = nk;
      const go = () => !c.self.ending;
      if (D === 1) {
        if (sm.rich) {
          yield* stickBeat(c, sm, lead, 0);
          if (go()) yield* stickBeat(c, sm, lead, 1);
        }
        if (go()) yield* coalBeat(c, sm, lead, 0);
        if (go()) yield* carrotBeat(c, sm, lead, 0);
        if (go() && sm.rich && sm.donor >= 0) yield* scarfBeat(c, sm, kids[sm.donor]);
        if (go() && sm.hat) yield* hatBeat(c, sm, lead);
      } else {
        const trackA = function* (): Co {
          if (sm.rich) {
            yield* stickBeat(c, sm, lead, 0);
            if (go()) yield* stickBeat(c, sm, lead, 1);
          }
          if (go() && sm.hat) yield* hatBeat(c, sm, lead);
        };
        const trackB = function* (): Co {
          const k = kids[1];
          yield* coalBeat(c, sm, k, -0.38);
          if (D === 2) {
            if (go()) yield* carrotBeat(c, sm, k, 0.3);
            if (go() && sm.rich && sm.donor >= 0) yield* scarfBeat(c, sm, kids[sm.donor]);
          }
        };
        const trackC = function* (): Co {
          const k = kids[2];
          yield* wait(c, 3);
          if (go()) yield* carrotBeat(c, sm, k, 0.38);
          if (go() && sm.rich && sm.donor >= 0) yield* scarfBeat(c, sm, kids[sm.donor]);
        };
        yield* all(trackA(), trackB(), ...(D === 3 ? [trackC()] : []));
      }
      if (go() && sm.tilt !== 0) yield* straighten(c, sm, lead);
    }

    function* story(c: Ctx, sm: SM): Co {
      curSM = sm;
      planBase(sm);
      // Everyone packs and rolls their own ball(s) at once.
      yield* all(...kids.map((k, j) => (function* (): Co {
        for (let i = j; i < sm.R.length; i += nk) {
          yield* oneBall(c, sm, k, i);
          if (c.self.ending) return;
        }
      })()));
      if (c.self.ending) return;
      // The base stays where it was rolled: a big settling puff, then the stack.
      w.sound('puff', sm.cx);
      yield* wait(c, 0.4);
      const lifters = nk >= 2 ? [lead, mate!] : [lead];
      for (let i = 1; i < sm.R.length - 1 && !c.self.ending; i++) yield* liftMid(c, sm, i, lifters);
      if (c.self.ending) return;
      yield* headUp(c, sm);
      if (c.self.ending) return;
      yield* wait(c, 0.6);
      yield* decorate(c, sm);
    }

    return act((dt) => flakes.update(dt), function* (c: Ctx): Co {
      yield* wait(c, rng.range(0, 2));
      for (const sm of sms) {
        yield* story(c, sm);
        if (c.self.ending) break;
        if (sm !== sms[sms.length - 1]) w.cue('finish', sm.cx, sm.cz);
      }
      if (!c.self.ending) {
        yield* celebrate(c, sms[sms.length - 1]);
        // And off they wander, each their own way, before settling to stand.
        yield* all(...kids.map((k) => (function* (): Co {
          const a = rng.range(0, TAU);
          yield* walk(c, k, ringX(x, rng.range(3.4, 4.4), a), ringZ(z, rng.range(3.0, 4.0), a));
          k.face(x, z);
        })()));
        yield* idle(c, rng.range(1, 3));
      }
      yield* tidy(c);
      for (const k of kids) {
        rest(k.fig);
        k.place();
      }
    });
  },
};


// ---- 2. Snowball fight ----------------------------------------------------------------

/**
 * Two small teams a few units apart, maybe behind a low wall; slow, soft lobs. Incoming balls make
 * kids duck behind the wall; a near miss sends one spinning round; a hit leaves a white splat on
 * the coat that falls off later; at the end both sides put their arms up for a truce.
 */
const fight: ActivityDef = {
  id: 'snowball-fight',
  radius: 6,
  weight: 1.4,
  spawn(w, x, z, rng, home) {
    const gap = rng.range(3.0, 3.6);
    const walled = rng.chance(0.5) ? (rng.chance(0.5) ? 0 : 1) : -1; // which team has a wall
    const teams: Walker[][] = [[], []];
    const flat: Walker[] = [];
    const flakes = new Flakes(w, 16);
    for (let t = 0; t < 2; t++) {
      const side = t ? 1 : -1;
      const n = rng.int(1, 3);
      for (let i = 0; i < n; i++) {
        const k = mkKid(w, rng, x + side * gap + rng.range(-0.4, 0.4), z + (i - (n - 1) / 2) * 1.5, home);
        teams[t].push(k);
        flat.push(k);
      }
      if (walled === t) {
        // Wall just in front of the team: three lumps of slightly different height.
        for (let i = -1; i <= 1; i++) box(0.6, rng.range(0.42, 0.6), 1.05, SNOW, x + side * (gap - 1.4), 0, z + i * 1.05 + rng.range(-0.1, 0.1), w.scene);
      }
    }
    // Per kid: when a ball is due, how it will end (0 none, 1 near miss, 2 hit), and a splat on the coat.
    const dueAt = flat.map(() => 0);
    const outcome = flat.map(() => 0);
    const outcomeAt = flat.map(() => -9);
    const splat = flat.map((k) => {
      const m = box(0.22, 0.2, 0.05, 0xffffff, rng.range(-0.16, 0.16), 0.2, 0.25, k.fig.torso);
      m.visible = false;
      return m;
    });
    const splatT = flat.map(() => 0);
    const player = (t: number, me: Walker) =>
      function* (c: Ctx): Co {
        const side = t ? 1 : -1;
        const sc = me.fig.group.scale.x;
        const id = flat.indexOf(me);
        const b = ball(SNOW, 0.3);
        b.visible = false;
        w.scene.add(b);
        const a = new THREE.Vector3();
        const e = new THREE.Vector3();
        const out = new THREE.Vector3();
        // Standing about between throws, still watching for trouble.
        function* lookOut(secs: number): Co {
          for (let el = 0; el < secs && !c.self.ending; el += c.dt) {
            if (dueAt[id] > c.t && walled === t) {
              // A ball is coming: duck behind the wall until it has landed.
              yield* tween(c, 0.25, (u) => bend(me.fig, 0.1 * u, 0.9 * u));
              while (dueAt[id] > c.t - 0.3) yield;
              yield* tween(c, 0.3, (u) => bend(me.fig, 0.1 * (1 - u), 0.9 * (1 - u)));
              rest(me.fig);
              me.place();
            }
            if (outcome[id] && c.t - outcomeAt[id] < 1.2) {
              if (outcome[id] === 1) {
                // Whoosh, a near miss: spin round to see where it went.
                const a0 = Math.atan2(me.hx, me.hz);
                yield* tween(c, 0.8, (u) => {
                  const ang = a0 + sm(u) * TAU;
                  me.hx = Math.sin(ang);
                  me.hz = Math.cos(ang);
                  me.place(Math.sin(u * PI) * 0.1);
                  arms(me.fig, -0.8 * Math.sin(u * PI));
                });
              } else {
                // Splat! A white mark on the coat; a stagger and a shake.
                splat[id].visible = true;
                splat[id].position.y = 0.2;
                splatT[id] = rng.range(5, 8);
                w.sound('puff', me.x);
                flakes.burst(me.x, 0.9 * sc, me.z, 4, 0.8, rng);
                yield* tween(c, 0.5, (u) => {
                  bend(me.fig, -0.25 * Math.sin(u * PI));
                  arms(me.fig, -0.5 * Math.sin(u * PI));
                  me.fig.group.rotation.z = Math.sin(u * PI * 3) * 0.1;
                });
              }
              rest(me.fig);
              me.place();
            }
            outcome[id] = 0;
            yield;
          }
        }
        yield* wait(c, rng.range(0, 3));
        // When wrapping up, the throw in flight lands and the kid simply stands.
        while (!c.self.ending) {
          // Shuffle to a spot in the team's zone (behind the wall if there is one).
          const bx = x + side * (gap + (walled === t ? 0.4 : 0)) + rng.range(-0.5, 0.5);
          yield* walk(c, me, bx, z + rng.range(-2.2, 2.2));
          const foe = rng.pick(teams[1 - t]);
          const fid = flat.indexOf(foe);
          me.face(foe.x, foe.z);
          yield* tween(c, 0.6, (u) => {
            bend(me.fig, 0.5 * u, 0.8 * u);
            arms(me.fig, 0.5 * u);
          }); // crouch and scoop
          w.sound('snow', me.x);
          b.visible = true;
          yield* tween(c, 0.5, (u) => {
            bend(me.fig, 0.5 * (1 - u), 0.8 * (1 - u));
            arms(me.fig, 0.5 * (1 - u), -1.1 * u);
            hold(w, me, b);
          });
          me.face(foe.x, foe.z);
          yield* tween(c, 0.35, (u) => {
            arms(me.fig, 0, lerp(-1.1, -2.8, u)); // wind up
            hold(w, me, b, lerp(1.0, 1.7, u));
          });
          const tx = foe.x + rng.range(-1.3, 1.3);
          const tz = foe.z + rng.range(-1.3, 1.3);
          a.set(me.x + me.hx * 0.3, 1.7 * sc, me.z + me.hz * 0.3);
          e.set(tx, 0.15, tz);
          const h = rng.range(1.5, 2.5);
          const dur = rng.range(0.9, 1.3);
          if (Math.hypot(tx - foe.x, tz - foe.z) < 1.2) dueAt[fid] = c.t + dur; // it is headed their way
          yield* tween(c, dur, (u) => {
            arc(a, e, h, u, out);
            w.cam.place(b, out.x, out.z, out.y);
            arms(me.fig, 0, lerp(-2.8, -0.3, Math.min(1, u * 5))); // throw
          });
          b.visible = false;
          w.sound('puff', tx);
          w.stamp(tx, tz, 0.7, 1);
          flakes.burst(tx, 0.2, tz, 5, 1.2, rng);
          // Where did it land, compared with where the target is standing now?
          const miss = Math.hypot(tx - foe.x, tz - foe.z);
          if (miss < 0.6) (outcome[fid] = 2), (outcomeAt[fid] = c.t);
          else if (miss < 1.2) (outcome[fid] = 1), (outcomeAt[fid] = c.t);
          dueAt[fid] = 0;
          rest(me.fig);
          yield* lookOut(rng.range(1, 3.5));
        }
        // Truce: when it is over, everyone raises both arms, then calmly lowers them.
        yield* tween(c, 0.5, (u) => arms(me.fig, -2.7 * u));
        yield* tween(c, 1.4, (u) => {
          arms(me.fig, -2.7 + Math.sin(u * PI * 3) * 0.1);
          me.place(0);
        });
        yield* relax(c, me.fig, 0.5);
        rest(me.fig);
      };
    const scripts: Array<(c: Ctx) => Co> = [];
    teams.forEach((tm, t) => tm.forEach((k) => scripts.push(player(t, k))));
    return act((dt) => {
      flakes.update(dt);
      // Splats slide off the coat in the end and vanish.
      for (let i = 0; i < splatT.length; i++) {
        if (splatT[i] <= 0) continue;
        splatT[i] -= dt;
        if (splatT[i] < 0.9) splat[i].position.y -= dt * 0.35;
        if (splatT[i] <= 0) splat[i].visible = false;
      }
    }, ...scripts);
  },
};

// ---- 3. Sledding hill -----------------------------------------------------------------

/** A mound: kids pull a sled up one side, ride down the far side, and walk back. */
const sledHill: ActivityDef = {
  id: 'sled-hill',
  radius: 6.5,
  weight: 1.3,
  spawn(w, x, z, rng, home) {
    const R = 2.7;
    const H = rng.range(1.2, 1.7);
    // A truncated cone is a cheap gentle hill; hillY() is the same shape as a function,
    // which is how riders and sleds know how high to sit. Mesh and maths must agree.
    const g = new THREE.Group();
    mesh(new THREE.CylinderGeometry(0.5, R, H, 10), 0xeaeff9, 0, H / 2, 0, g);
    w.scene.add(g);
    w.cam.place(g, x, z);
    const hillY = (px: number, pz: number) => H * (1 - clamp((Math.hypot(px - x, pz - z) - 0.5) / (R - 0.5), 0, 1));
    const start = x - R - 1.4;
    const end = x + R + 2.4;
    const n = rng.int(1, 2);
    // Somebody who tumbled off at the bottom and is lying in the snow laughing, waiting for a hand up.
    let fallen: { k: Walker; claimed: boolean; pulled: boolean } | null = null;
    // The other rider, if there is one, lends a hand when they get a chance.
    function* helpUp(c: Ctx, me: Walker, tow: Tow): Co {
      const f = fallen;
      if (!f || f.claimed || f.k === me) return;
      f.claimed = true;
      const sc = me.fig.group.scale.x;
      yield* walkTow(c, me, tow, f.k.x + 0.2, f.k.z + 0.9, hillY);
      yield* glide(c, me, f.k.x + 0.15, f.k.z + 0.85, f.k.x, f.k.z, 0.3);
      yield* tween(c, 0.5, (u) => {
        bend(me.fig, 0.35 * u, 0.2 * u);
        arms(me.fig, -1.3 * u);
      });
      f.pulled = true;
      yield* tween(c, 1.1, (u) => {
        const s = sm(u);
        bend(me.fig, 0.35 - 0.55 * s, 0.2 * (1 - s));
        arms(me.fig, -1.3 + 0.4 * s);
        me.place();
        void sc;
      });
      yield* relax(c, me.fig, 0.4);
      rest(me.fig);
      me.place();
    }
    const rider = (j: number) =>
      function* (c: Ctx): Co {
        const lz = z + (n === 1 ? rng.range(-0.8, 0.8) : j ? 1.0 : -0.9);
        const k = mkKid(w, rng, start - 1, lz, home);
        const tow = new Tow(w, makeSled(rng, false), start - 2, lz, 2.0, hillY);
        const sc = k.fig.group.scale.x;
        yield* wait(c, j * 4 + rng.range(0, 2));
        while (!c.self.ending) {
          yield* walkTow(c, k, tow, x - 0.2, lz, hillY); // climb up, pulling the sled
          yield* walk(c, k, tow.x, tow.z, () => k.place(hillY(k.x, k.z))); // back to the sled
          tow.rope.visible = false;
          sit(k, tow.obj);
          yield* wait(c, 0.6);
          w.sound('swish', tow.x);
          const x0 = tow.x;
          let lastS = 0;
          yield* tween(c, rng.range(3.4, 4.3), (u) => {
            tow.put(lerp(x0, end, sm(u)), lz + Math.sin(u * PI) * 0.2, 1, 0);
            if (c.t - lastS > 1.1) {
              lastS = c.t;
              w.sound('swish', tow.x);
            }
          });
          const tumble = !c.self.ending && rng.chance(0.35);
          stand(w, k, tow.x + 0.5, tow.z + 0.7, -1, 0);
          if (tumble) {
            // Off the side and flat on the back in the snow, shoulders shaking with laughter (no sound).
            const me = { k, claimed: false, pulled: false };
            fallen = me;
            w.sound('puff', k.x);
            yield* tween(c, 0.6, (u) => {
              k.fig.group.rotation.x = -sm(u) * (PI / 2);
              k.place(0.2 * sc * sm(u));
              k.fig.group.rotation.x = -sm(u) * (PI / 2);
              arms(k.fig, -0.3 * u);
              k.fig.armL.rotation.z = -1.0 * u;
              k.fig.armR.rotation.z = 1.0 * u;
            });
            for (let el = 0; !me.pulled && !c.self.ending && (el < 6 || me.claimed); el += c.dt) {
              k.fig.group.rotation.z = Math.sin(el * 14) * 0.05;
              k.fig.legL.rotation.x = Math.sin(el * 9) * 0.25;
              k.fig.legR.rotation.x = Math.sin(el * 9 + 2) * 0.25;
              yield;
            }
            fallen = null;
            yield* tween(c, 0.8, (u) => {
              k.fig.group.rotation.x = -(1 - sm(u)) * (PI / 2);
              k.place(0.2 * sc * (1 - sm(u)));
              k.fig.group.rotation.x = -(1 - sm(u)) * (PI / 2);
              k.fig.group.rotation.z = 0;
              stride(k.fig, 0);
              k.fig.armL.rotation.z = -(1 - u);
              k.fig.armR.rotation.z = 1 - u;
            });
            rest(k.fig);
            k.place();
          }
          // Wrapping up after the run: the sled stays at the bottom, the rider stands by it.
          if (c.self.ending) break;
          tow.rope.visible = true;
          if (fallen) yield* helpUp(c, k, tow);
          yield* wait(c, 1.2);
          // Back round the foot of the hill, then to the start.
          yield* walkTow(c, k, tow, x + 0.5, z + R + 1.2, hillY);
          if (fallen) yield* helpUp(c, k, tow);
          yield* walkTow(c, k, tow, start, lz, hillY);
        }
        tow.rope.visible = false;
        rest(k.fig);
      };
    return act(null, ...Array.from({ length: n }, (_, j) => rider(j)));
  },
};

// ---- 4. Snow angels ---------------------------------------------------------------------

/** Lie back with a puff, sweep the fan, get up and admire it; sometimes two friends make one holding hands. */
const angels: ActivityDef = {
  id: 'snow-angels',
  radius: 4,
  weight: 1.2,
  spawn(w, x, z, rng, home) {
    const n = rng.int(1, 2);
    const pair = n === 2 && rng.chance(0.6);
    const flakes = new Flakes(w, 20);
    const kids = Array.from({ length: n }, (_, j) => mkKid(w, rng, ringX(x, 2, j * PI), ringZ(z, 2, j * PI), home));
    // Two friends: side by side, the inner arms joined, the outer arms and legs sweeping.
    const pairScript = function* (c: Ctx): Co {
      let first = true;
      for (let made = rng.int(1, 2); made > 0 && !c.self.ending; made--) {
        let cx = x;
        let cz = z;
        if (!first) {
          const q = w.spot(3, rng);
          if (q) (cx = q.x), (cz = q.z);
        }
        first = false;
        yield* all(angelSpot(c, kids[0], cx - 0.52, cz), angelSpot(c, kids[1], cx + 0.52, cz));
        if (c.self.ending) break;
        yield* wait(c, 0.3);
        const sweep = rng.range(3, 4);
        yield* all(angel(c, w, rng, kids[0], cx - 0.52, cz, 1, flakes, sweep, true), angel(c, w, rng, kids[1], cx + 0.52, cz, -1, flakes, sweep, true));
        yield* all(admire(c, kids[0], cx - 0.52, cz), admire(c, kids[1], cx + 0.52, cz));
        yield* chill(c, rng, kids[0], rng.range(1, 3));
      }
    };
    const kid = (j: number) =>
      function* (c: Ctx): Co {
        const k = kids[j];
        yield* wait(c, j * 2 + rng.range(0, 3));
        let first = true;
        // A few angels each, then the kid is happy with the field of prints (or: wrap up
        // after the angel being made, never in the middle of one).
        for (let made = rng.int(2, 4); made > 0 && !c.self.ending; made--) {
          // The first angel is made at home; after that the kid wanders off,
          // sometimes strolling a while, and lies down somewhere fresh.
          let px = ringX(x, rng.range(0, 2.8), rng.range(0, TAU));
          let pz = ringZ(z, rng.range(0, 2.0), rng.range(0, TAU));
          if (!first) {
            for (let s = rng.chance(0.5) ? rng.int(1, 3) : 0; s > 0; s--) {
              const q = w.spot(1.5, rng);
              if (q) yield* walk(c, k, q.x, q.z);
              yield* chill(c, rng, k, rng.range(1, 4));
            }
            const q = w.spot(2.5, rng);
            if (q) (px = q.x), (pz = q.z);
          }
          first = false;
          yield* angel(c, w, rng, k, px, pz, 0, flakes);
          if (rng.chance(0.7)) yield* admire(c, k, px, pz);
          yield* chill(c, rng, k, rng.range(1, 3));
        }
      };
    return act((dt) => flakes.update(dt), ...(pair ? [pairScript] : Array.from({ length: n }, (_, j) => kid(j))));
  },
};

// ---- 5. Tag ---------------------------------------------------------------------------------

/** 3-4 kids; the chaser counts, then chases; a tag swaps roles. Hand-written state machine. */
const tag: ActivityDef = {
  id: 'tag',
  radius: 6,
  weight: 1.2,
  spawn(w, x, z, rng, home) {
    const n = rng.int(3, 4);
    const kids = Array.from({ length: n }, (_, i) => mkKid(w, rng, ringX(x, 3, i * (TAU / n)), ringZ(z, 3, i * (TAU / n)), home));
    const retarget = kids.map(() => rng.range(0, 0.5));
    const wobble = kids.map(() => rng.range(0, 6));
    let chaser = 0;
    let freeze = 2.5; // the chaser counts with hands on eyes before running
    let spinOn = false; // a freshly tagged kid spins round once, surprised
    let spinA0 = 0;
    const slip = kids.map(() => 0); // seconds left of a slide on a patch of ice
    let tags = 0;
    const calmAfter = rng.int(6, 10);
    let endFor = 0; // how long we have been asked to wrap up
    let calm = -1; // >= 0 once everyone has stopped to catch their breath
    const self: Activity = {
      update(dt, t) {
        if (self.done) return;
        if (calm >= 0) {
          calm -= dt;
          if (calm < 0) self.done = true;
          return;
        }
        if (self.ending) endFor += dt;
        const ch = kids[chaser];
        if (freeze > 0) {
          freeze -= dt;
          arms(ch.fig, -2.2);
          stride(ch.fig, 0);
          if (spinOn) {
            const u = clamp((1.8 - freeze) / 0.8, 0, 1);
            const ang = spinA0 + sm(u) * TAU;
            ch.hx = Math.sin(ang);
            ch.hz = Math.cos(ang);
            ch.place(Math.sin(u * PI) * 0.12);
            arms(ch.fig, -2.2 * u - 0.6 * (1 - u), -2.2);
          } else ch.place();
          if (freeze <= 0) {
            spinOn = false;
            rest(ch.fig);
            ch.place();
          }
        }
        for (let i = 0; i < n; i++) {
          const k = kids[i];
          if (i === chaser) {
            k.speed = 2.5;
            if (freeze > 0) continue;
            let best = -1;
            let bd = 1e9;
            for (let j = 0; j < n; j++) {
              const d = j === i ? 1e9 : Math.hypot(kids[j].x - k.x, kids[j].z - k.z);
              if (d < bd) (bd = d), (best = j);
            }
            k.goTo(kids[best].x, kids[best].z);
            k.update(dt);
            if (bd < 0.9) {
              chaser = best; // tag! the tagged kid counts to a couple, others scatter
              freeze = 1.8;
              spinOn = true;
              slip[best] = 0;
              rest(kids[best].fig);
              spinA0 = Math.atan2(kids[best].hx, kids[best].hz);
              w.sound('puff', kids[best].x);
              rest(k.fig);
              tags++;
              // The game ends on a tag (after a good few rounds, or when asked to wrap up):
              // everyone stops, arms down, catching their breath.
              if ((self.ending && endFor > 0) || tags >= calmAfter) {
                freeze = 0;
                calm = 1.5;
                for (const q of kids) {
                  q.goTo(q.x, q.z);
                  rest(q.fig);
                  q.place();
                }
                return;
              }
            }
          } else {
            k.speed = 2.2;
            if (slip[i] > 0) {
              // Skidding on ice: carried on in the heading, arms flailing, leaning, then a wobbly recovery.
              slip[i] -= dt;
              const f = slip[i] / 0.9;
              const lean = Math.sin(clamp((1 - f) * 3, 0, 1) * PI * 0.5) * f;
              k.x += k.hx * 2.0 * f * dt;
              k.z += k.hz * 2.0 * f * dt;
              w.stamp(k.x, k.z, 0.85, 1);
              k.place();
              k.fig.group.rotation.z = 0.5 * lean * (i % 2 ? 1 : -1);
              k.fig.armL.rotation.z = -1.1 * f;
              k.fig.armR.rotation.z = 1.1 * f;
              k.fig.legL.rotation.x = 0.5 * f;
              k.fig.legR.rotation.x = -0.4 * f;
              if (slip[i] <= 0) {
                rest(k.fig);
                k.place();
                retarget[i] = 0;
              }
              continue;
            }
            retarget[i] -= dt;
            if (retarget[i] <= 0) {
              // Flee: away from the chaser, with a sideways sine so paths curve in loose loops.
              retarget[i] = rng.range(0.4, 0.9);
              let ax = k.x - ch.x;
              let az = k.z - ch.z;
              const l = Math.hypot(ax, az) || 1;
              ax /= l;
              az /= l;
              const s = Math.sin(t * 0.8 + wobble[i]) * 2.2;
              let gx = k.x + ax * 3 - az * s;
              let gz = k.z + az * 3 + ax * s;
              const r = Math.hypot(gx - x, gz - z);
              if (r > 5.2) {
                gx = x + ((gx - x) / r) * 4.6;
                gz = z + ((gz - z) / r) * 4.6;
              }
              k.goTo(gx, gz);
              // Now and then a patch of ice: a slip and a slide (never right after a tag, never far out).
              if (freeze <= 0 && r < 4 && !self.ending && rng.chance(0.03)) {
                slip[i] = 0.9;
                w.sound('swish', k.x);
                continue;
              }
            }
            if (!k.update(dt)) retarget[i] = 0;
          }
        }
        // Asked to wrap up but nobody got caught for a while: stop where we are.
        if (self.ending && endFor > 6 && calm < 0) {
          calm = 1.5;
          for (const q of kids) {
            q.goTo(q.x, q.z);
            rest(q.fig);
            q.place();
          }
        }
      },
    };
    return self;
  },
};

// ---- 6. Catching snowflakes --------------------------------------------------------------------

/**
 * Arms out, head tipped back, turning slowly on the spot; between spins a twirl, a tongue-out
 * moment (leaning far back), or a catch: one mitten shoots up, closes, and comes down to look.
 */
const flakeCatcher: ActivityDef = {
  id: 'catch-flakes',
  radius: 2.5,
  weight: 1.1,
  spawn(w, x, z, rng, home) {
    const n = rng.int(1, 2);
    const kids = Array.from({ length: n }, (_, j) => mkKid(w, rng, x + j * 1.6 - 0.8, z, home));
    const kid = (j: number) =>
      function* (c: Ctx): Co {
        const k = kids[j];
        let ang = rng.range(0, TAU);
        const spin = rng.range(0.25, 0.5) * (rng.chance(0.5) ? 1 : -1);
        const face = () => {
          k.hx = Math.sin(ang);
          k.hz = Math.cos(ang);
        };
        // The base pose: leaning back, arms out wide and swaying.
        const pose = (lean = -0.28, spread = 1.15) => {
          bend(k.fig, lean);
          const sway = Math.sin(c.t * 1.3 + j) * 0.12;
          k.fig.armL.rotation.z = -(spread + sway);
          k.fig.armR.rotation.z = spread - sway;
          k.fig.armL.rotation.x = k.fig.armR.rotation.x = -0.2;
          k.fig.group.rotation.z = Math.sin(c.t * 0.9 + j * 2) * 0.04;
        };
        function* beat(): Co {
          const p = rng.next();
          if (p < 0.34) {
            // A twirl: one fast turn with arms flung wide, a little hop.
            const a0 = ang;
            yield* tween(c, 1.5, (u) => {
              ang = a0 + sm(u) * TAU * rng_dir;
              face();
              pose(-0.1, 1.45);
              k.place(Math.sin(u * PI) * 0.1);
            });
          } else if (p < 0.67) {
            // Tongue out: head tipped right back for a long moment.
            yield* tween(c, 2.6, (u) => {
              ang += spin * c.dt * 0.4;
              face();
              pose(-0.28 - 0.3 * Math.sin(Math.min(1, u * 4) * PI * 0.5) * (1 - clamp((u - 0.85) * 6.6, 0, 1)), 0.55 + 0.5 * (1 - u));
              k.fig.group.rotation.z += Math.sin(u * PI * 7) * 0.03;
              k.place();
            });
          } else {
            // A catch: a mitten shoots up, snaps shut, comes down to look; a happy hop.
            yield* tween(c, 0.4, (u) => {
              face();
              pose(-0.2, 1.0);
              k.fig.armR.rotation.x = -0.2 - 2.1 * sm(u);
              k.fig.armR.rotation.z = 0.5;
            });
            yield* tween(c, 0.7, (u) => {
              face();
              pose(-0.1, 0.9);
              k.fig.armR.rotation.x = lerp(-2.3, -1.3, sm(u));
              k.fig.armR.rotation.z = lerp(0.5, -0.1, sm(u));
              bend(k.fig, lerp(-0.1, 0.25, sm(u)));
            });
            w.sound('chime', k.x);
            yield* tween(c, 0.5, (u) => {
              face();
              k.place(Math.sin(u * PI) * 0.14);
            });
            yield* wait(c, 0.4);
          }
          rest(k.fig);
          k.place();
        }
        const rng_dir = rng.chance(0.5) ? 1 : -1;
        // A few spins (cut short when asked to wrap up), then lower the arms and stand.
        for (let rounds = rng.int(2, 3); rounds > 0 && !c.self.ending; rounds--) {
          const dur = rng.range(10, 20);
          let nextBeat = rng.range(3, 7);
          for (let e = 0; e < dur && !c.self.ending; e += c.dt) {
            ang += spin * c.dt;
            face();
            pose();
            k.place();
            if (e > nextBeat && dur - e > 3) {
              nextBeat = e + rng.range(5, 9);
              yield* beat();
            }
            yield;
          }
          yield* relax(c, k.fig);
          rest(k.fig);
          if (rounds > 1 && !c.self.ending) yield* walk(c, k, ringX(x, rng.range(0.5, 1.5), rng.range(0, TAU)), z + rng.range(-1, 1));
        }
        yield* relax(c, k.fig, 0.2);
        rest(k.fig);
      };
    return act(null, ...Array.from({ length: n }, (_, j) => kid(j)));
  },
};

// ---- 7. Snow fort ------------------------------------------------------------------------------------

/** Kids haul snow blocks from a pile and lay a ring (two courses, with a doorway). */
const fort: ActivityDef = {
  id: 'snow-fort',
  radius: 4.6,
  weight: 1.1,
  spawn(w, x, z, rng, home) {
    const Rf = 1.9;
    const n1 = 11;
    const door = PI / 2; // opening faces the viewer
    const ang = (i: number) => door + 0.52 + (i * (TAU - 1.04)) / (n1 - 1);
    // Slots: course 1 all around, course 2 offset by half a block (brick bond).
    const slots: Array<{ x: number; z: number; y: number; a: number }> = [];
    for (let i = 0; i < n1; i++) slots.push({ x: ringX(x, Rf, ang(i)), z: ringZ(z, Rf, ang(i)), y: 0, a: ang(i) });
    const n2 = rng.int(4, 8);
    for (let i = 0; i < n2; i++) {
      const a = (ang(i) + ang(i + 1)) / 2;
      slots.push({ x: ringX(x, Rf, a), z: ringZ(z, Rf, a), y: 0.5, a });
    }
    const blocks = slots.map(() => {
      const b = box(0.85, 0.5, 0.55, rng.chance(0.2) ? 0xe6ecf8 : SNOW);
      b.visible = false;
      w.scene.add(b);
      return b;
    });
    const pile = new THREE.Group();
    lump(pile, 0, 0, 0.9);
    lump(pile, 0.6, 0.3, 0.6);
    lump(pile, -0.5, 0.4, 0.5);
    w.scene.add(pile);
    const px = x - 3.2;
    const pz = z + 1.8;
    w.cam.place(pile, px, pz);
    // The snow the blocks are cut from: the pile shrinks with every block taken.
    const source = new Stock({ name: 'fort-snow', x: px, z: pz, cap: slots.length, n: slots.length, show: (n) => pile.scale.setScalar(0.3 + (0.7 * n) / slots.length) });
    let next = 0;
    let placed = 0;
    const nk = rng.int(2, 3);
    const kids = Array.from({ length: nk }, () => mkKid(w, rng, px + rng.range(-1, 1), pz + rng.range(1, 2), home));
    const flakes = new Flakes(w, 12);
    const snowball = ball(SNOW, 0.3);
    snowball.visible = false;
    w.scene.add(snowball);
    const builder = (j: number) =>
      function* (c: Ctx): Co {
        const k = kids[j];
        const s = k.fig.group.scale.x;
        yield* wait(c, rng.range(0, 3));
        while (next < slots.length && !c.self.ending) {
          const id = next++;
          const sl = slots[id];
          const blk = blocks[id];
          yield* walk(c, k, px + rng.range(-0.4, 0.4), pz + 0.9);
          k.face(px, pz);
          yield* tween(c, 0.6, (u) => bend(k.fig, 0.4 * u, 0.7 * u)); // scoop up a block
          w.sound('snow', k.x);
          source.take();
          blk.visible = true;
          blk.rotation.y = 0;
          rest(k.fig);
          yield* walk(c, k, ringX(x, Rf + 1.0, sl.a), ringZ(z, Rf + 1.0, sl.a), () => {
            hold(w, k, blk, 0.7);
            arms(k.fig, -1.0);
          });
          k.face(sl.x, sl.z);
          const bx = blk.position.x;
          const bz = blk.position.z;
          const by = blk.position.y;
          yield* tween(c, 0.6, (u) => {
            bend(k.fig, 0.35 * u, 0.3 * u);
            arms(k.fig, -1.0 + 0.4 * u);
            w.cam.place(blk, lerp(bx, sl.x, sm(u)), lerp(bz, sl.z, sm(u)), lerp(by, sl.y, sm(u)));
            blk.rotation.y = lerp(0, Math.atan2(-Math.cos(sl.a), -Math.sin(sl.a)), sm(u));
          });
          w.sound('puff', sl.x);
          rest(k.fig);
          placed++;
          void s;
          yield* wait(c, 0.3);
        }
        // Finished: step inside and crouch behind the wall, peeking out now and then.
        // A couple of peeks later the fort is complete and everyone stands up: done.
        while (placed < slots.length && !c.self.ending) yield;
        if (c.self.ending && placed < next) while (placed < next) yield; // block in hand: finished by its builder
        if (placed >= slots.length) yield* walk(c, k, x + rng.range(-0.6, 0.6), z + rng.range(-0.2, 0.8));
        for (let peeks = rng.int(2, 3); peeks > 0 && !c.self.ending && placed >= slots.length; peeks--) {
          k.face(x + rng.range(-3, 3), z + rng.range(-4, 3));
          yield* tween(c, 0.6, (u) => bend(k.fig, 0.1 * u, u));
          yield* idle(c, rng.range(2, 6));
          yield* tween(c, 0.6, (u) => bend(k.fig, 0.1 * (1 - u), 1 - u));
          yield* chill(c, rng, k, rng.range(1, 4));
        }
        // From behind the wall one of them scoops up snow, stands, and lobs a snowball out over it.
        if (j === 0 && placed >= slots.length && !c.self.ending) {
          const ta = rng.range(0, TAU);
          const tx = ringX(x, 4.3, ta);
          const tz = ringZ(z, 4.1, ta);
          k.face(tx, tz);
          yield* tween(c, 0.6, (u) => {
            bend(k.fig, 0.5 * u, 0.9 * u);
            arms(k.fig, 0.5 * u);
          });
          w.sound('snow', k.x);
          snowball.visible = true;
          yield* tween(c, 0.6, (u) => {
            bend(k.fig, 0.5 * (1 - u), 0.9 * (1 - u));
            arms(k.fig, 0.5 * (1 - u), -1.1 * u);
            hold(w, k, snowball);
          });
          yield* tween(c, 0.35, (u) => {
            arms(k.fig, 0, lerp(-1.1, -2.8, u));
            hold(w, k, snowball, lerp(1.0, 1.7, u));
          });
          const a = new THREE.Vector3(k.x + k.hx * 0.3, 1.7 * s, k.z + k.hz * 0.3);
          const e = new THREE.Vector3(tx, 0.15, tz);
          const out = new THREE.Vector3();
          yield* tween(c, 1.2, (u) => {
            arc(a, e, 2.4, u, out);
            w.cam.place(snowball, out.x, out.z, out.y);
            arms(k.fig, 0, lerp(-2.8, -0.3, Math.min(1, u * 5)));
          });
          snowball.visible = false;
          w.sound('puff', tx);
          w.stamp(tx, tz, 0.7, 1);
          flakes.burst(tx, 0.2, tz, 5, 1.2, rng);
          yield* wait(c, 0.5);
        }
        rest(k.fig);
      };
    return act((dt) => flakes.update(dt), ...Array.from({ length: nk }, (_, j) => builder(j)));
  },
};

// ---- 8. Track art ---------------------------------------------------------------------------------------

type Pt = { x: number; z: number };
/** Each shape is a list of strokes; the kid walks each stroke, jumping between them without prints. */
// Big letters (x across, z down the screen), one stroke list each: the kid's initials.
const LETTERS: Record<string, Pt[][]> = {
  L: [[{ x: -0.5, z: -1 }, { x: -0.5, z: 1 }, { x: 0.55, z: 1 }]],
  T: [[{ x: -0.6, z: -1 }, { x: 0.6, z: -1 }], [{ x: 0, z: -1 }, { x: 0, z: 1 }]],
  Z: [[{ x: -0.55, z: -1 }, { x: 0.55, z: -1 }, { x: -0.55, z: 1 }, { x: 0.55, z: 1 }]],
  N: [[{ x: -0.5, z: 1 }, { x: -0.5, z: -1 }, { x: 0.5, z: 1 }, { x: 0.5, z: -1 }]],
  H: [[{ x: -0.5, z: -1 }, { x: -0.5, z: 1 }], [{ x: 0.5, z: -1 }, { x: 0.5, z: 1 }], [{ x: -0.5, z: 0 }, { x: 0.5, z: 0 }]],
  M: [[{ x: -0.6, z: 1 }, { x: -0.6, z: -1 }, { x: 0, z: 0.1 }, { x: 0.6, z: -1 }, { x: 0.6, z: 1 }]],
  E: [[{ x: 0.5, z: -1 }, { x: -0.5, z: -1 }, { x: -0.5, z: 1 }, { x: 0.5, z: 1 }], [{ x: -0.5, z: 0 }, { x: 0.3, z: 0 }]],
  A: [[{ x: -0.55, z: 1 }, { x: 0, z: -1 }, { x: 0.55, z: 1 }], [{ x: -0.3, z: 0.35 }, { x: 0.3, z: 0.35 }]],
};
/** Two initials side by side, each half the picture's width. */
function initials(s: number, rng: RNG): Pt[][] {
  const keys = Object.keys(LETTERS);
  const a = rng.pick(keys);
  const b = rng.pick(keys.filter((q) => q !== a));
  const out: Pt[][] = [];
  [a, b].forEach((key, i) => {
    for (const st of LETTERS[key]) out.push(st.map((p) => ({ x: (p.x * 0.5 + (i ? 0.62 : -0.62)) * s, z: p.z * s * 0.85 })));
  });
  return out;
}
const SHAPES: Record<string, (s: number, rng: RNG) => Pt[][]> = {
  // The kid's initials, stomped in big letters.
  initials: (s, rng) => initials(s, rng),
  // Heart: the classic parametric curve, flipped so the point faces the viewer.
  heart: (s) => [Array.from({ length: 29 }, (_, i) => {
    const t = PI + (i * TAU) / 28;
    const yy = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
    return { x: (16 * Math.sin(t) ** 3 * s) / 17, z: (-yy * s) / 17 };
  })],
  // Star: alternate outer and inner radius every 36 degrees.
  star: (s) => [Array.from({ length: 11 }, (_, i) => {
    const r = i % 2 ? s * 0.42 : s;
    const a = -PI / 2 + (i * PI) / 5;
    return { x: Math.cos(a) * r, z: Math.sin(a) * r };
  })],
  // Spiral: radius grows with angle; the angle step shrinks as r grows to keep spacing even.
  spiral: (s) => {
    const pts: Pt[] = [];
    for (let th = 0; ; ) {
      const r = 0.25 + ((s - 0.25) * th) / (TAU * 3);
      if (r >= s) break;
      pts.push({ x: Math.cos(th) * r, z: Math.sin(th) * r });
      th += 0.6 / Math.max(0.5, r);
    }
    return [pts];
  },
  // Smiley: a ring, two short eye strokes and a curved mouth.
  smiley: (s) => [
    Array.from({ length: 25 }, (_, i) => ({ x: Math.cos(-PI / 2 + (i * TAU) / 24) * s, z: Math.sin(-PI / 2 + (i * TAU) / 24) * s })),
    [{ x: -0.38 * s, z: -0.4 * s }, { x: -0.38 * s, z: -0.12 * s }],
    [{ x: 0.38 * s, z: -0.4 * s }, { x: 0.38 * s, z: -0.12 * s }],
    Array.from({ length: 8 }, (_, i) => ({ x: Math.cos(0.45 + (i * 2.25) / 7) * 0.58 * s, z: 0.05 * s + Math.sin(0.45 + (i * 2.25) / 7) * 0.5 * s })),
  ],
};

/** One kid stomps a big picture into the snow by walking its outline. */
const trackArt: ActivityDef = {
  id: 'track-art',
  radius: 5,
  weight: 1.2,
  spawn(w, x, z, rng, home) {
    const kind = rng.pick(Object.keys(SHAPES));
    const s = rng.range(2.2, 3.1);
    const strokes = SHAPES[kind](s, rng);
    const k = mkKid(w, rng, x, z + s + 1.5, home);
    k.speed = rng.range(1.4, 1.9);
    // Sometimes a friend watches, then lies down in the middle of the finished picture.
    const friend = rng.chance(0.5) ? mkKid(w, rng, x + s + 1.2, z + 0.5, home) : null;
    const flakes = new Flakes(w, 16);
    let drawn = false;
    const artist = function* (c: Ctx): Co {
      yield* wait(c, rng.range(0, 3));
      for (const st of strokes) {
        k.o.prints = 0; // walk to the start of the stroke without drawing
        yield* walk(c, k, x + st[0].x, z + st[0].z);
        k.o.prints = 0.95;
        for (const p of st) {
          yield* walk(c, k, x + p.x, z + p.z, () => {
            w.stamp(k.x, k.z, 0.95, 1);
            if (c.self.ending) k.speed = 3; // asked to wrap up: hurry to finish the picture
          });
        }
      }
      k.o.prints = 0.95;
      yield* walk(c, k, x, z + s + 1.5);
      k.face(x, z);
      drawn = true;
      yield* tween(c, 1.6, (u) => arms(k.fig, -2.6 * Math.sin(u * PI)));
      rest(k.fig);
      // Admire it a while, maybe walk round to see it from another side; then the picture is done.
      for (let looks = rng.int(1, 2); looks > 0 && !c.self.ending; looks--) {
        yield* chill(c, rng, k, rng.range(3, 8));
        if (c.self.ending) break;
        k.o.prints = 0;
        const a = rng.range(0, TAU);
        yield* walk(c, k, ringX(x, rng.range(s + 1, 4.5), a), ringZ(z, rng.range(s + 1, 4.5), a));
        k.face(x, z);
      }
      yield* chill(c, rng, k, rng.range(1, 3));
      rest(k.fig);
    };
    const watcher = function* (c: Ctx): Co {
      const f = friend!;
      f.face(x, z);
      // Watching the picture grow (small glances and waves), then in with a flop.
      while (!drawn && !c.self.ending) yield* chill(c, rng, f, 4);
      if (c.self.ending) return;
      yield* wait(c, 1.0);
      yield* angel(c, w, rng, f, x, z + 0.1, 0, flakes);
      yield* admire(c, f, x, z);
      rest(f.fig);
    };
    return act((dt) => flakes.update(dt), artist, ...(friend ? [watcher] : []));
  },
};

// ---- 9. Belly slide --------------------------------------------------------------------------------------

/**
 * Run, flop face-down, slide with arms forward, get up, brush off, go again. Two kids sometimes
 * race side by side from a "ready, steady" crouch; whoever slides farther hops for joy.
 */
const bellySlide: ActivityDef = {
  id: 'belly-slide',
  radius: 5,
  weight: 1.1,
  spawn(w, x, z, rng, home) {
    const n = rng.int(1, 2);
    const race = n === 2 && rng.chance(0.65);
    const kids = Array.from({ length: n }, (_, j) => mkKid(w, rng, x + (j ? 1 : -1) * 0.8, z + 2, home));
    const flakes = new Flakes(w, 14);
    // From a running start: flop face-down, glide to a stop (dist), lie a moment.
    function* slide(c: Ctx, k: Walker, dx: number, dz: number, dist: number, lie: number): Co {
      const sc = k.fig.group.scale.x;
      const fx = k.x;
      const fz = k.z;
      w.sound('swish', fx);
      flakes.burst(fx, 0.2, fz, 4, 1.0, rng, dx, dz);
      yield* tween(c, 0.3, (u) => {
        k.place(0.17 * sc * u);
        k.fig.group.rotation.x = u * (PI / 2);
        arms(k.fig, -3 * u);
      });
      yield* tween(c, 1.7, (u) => {
        const e = 1 - (1 - u) * (1 - u); // quick start, long glide to a stop
        k.x = fx + dx * dist * e;
        k.z = fz + dz * dist * e;
        k.place(0.17 * sc);
        k.fig.group.rotation.x = PI / 2;
        w.stamp(k.x, k.z, 0.85, 1);
      });
      yield* wait(c, lie);
    }
    function* getUp(c: Ctx, k: Walker): Co {
      const sc = k.fig.group.scale.x;
      yield* tween(c, 0.6, (u) => {
        k.place(0.17 * sc * (1 - u));
        k.fig.group.rotation.x = (1 - sm(u)) * (PI / 2);
        arms(k.fig, -3 * (1 - u));
      });
      rest(k.fig);
      k.place();
    }
    const kid = (j: number) =>
      function* (c: Ctx): Co {
        const k = kids[j];
        const walkSpeed = k.speed;
        yield* wait(c, j * 4 + rng.range(0, 2));
        while (!c.self.ending) {
          const a = rng.range(0, TAU);
          const dx = Math.cos(a);
          const dz = Math.sin(a);
          const sx = x - dx * 2.6;
          const sz = z - dz * 2.6;
          k.speed = walkSpeed;
          yield* walk(c, k, sx, sz);
          k.speed = 3.0; // a few running steps
          yield* walk(c, k, sx + dx * 2.2, sz + dz * 2.2);
          yield* slide(c, k, dx, dz, rng.range(2.4, 3.4), 0.9);
          yield* getUp(c, k);
          yield* chill(c, rng, k, rng.range(1, 2.5));
        }
        k.speed = walkSpeed;
      };
    // The race: two lanes, a crouched "ready, steady", a sprint, a flop, and the winner's hop.
    const racing = function* (c: Ctx): Co {
      const speeds = kids.map((k) => k.speed);
      yield* wait(c, rng.range(0, 2));
      while (!c.self.ending) {
        const a = rng.range(0, TAU);
        const dx = Math.cos(a);
        const dz = Math.sin(a);
        const px = -dz;
        const pz = dx;
        const sx = x - dx * 2.8;
        const sz = z - dz * 2.8;
        yield* all(...kids.map((k, j) => (function* (): Co {
          const lane = j ? 0.55 : -0.55;
          yield* walk(c, k, sx + px * lane, sz + pz * lane);
          yield* glide(c, k, sx + px * lane, sz + pz * lane, sx + px * lane + dx, sz + pz * lane + dz, 0.4);
        })()));
        if (c.self.ending) break;
        // Ready... steady...: both crouch and bob, arms back, then GO.
        yield* tween(c, 1.6, (u) => {
          for (let j = 0; j < 2; j++) {
            const e = Math.min(1, u * 3);
            bend(kids[j].fig, 0.35 * e, 0.6 * e + Math.abs(Math.sin(u * PI * 2)) * 0.15);
            arms(kids[j].fig, 0.8 * e);
          }
        });
        for (const k of kids) (k.speed = 3.2), rest(k.fig);
        const d0 = rng.range(2.4, 3.4);
        const d1 = rng.range(2.4, 3.4);
        yield* all(...kids.map((k, j) => (function* (): Co {
          const lane = j ? 0.55 : -0.55;
          yield* walk(c, k, sx + px * lane + dx * 2.2, sz + pz * lane + dz * 2.2);
          yield* slide(c, k, dx, dz, j ? d1 : d0, 0.9);
        })()));
        const win = d0 >= d1 ? 0 : 1;
        // Both get up; the winner hops for joy, the other claps along.
        yield* all(getUp(c, kids[0]), getUp(c, kids[1]));
        const w1 = kids[win];
        const l1 = kids[1 - win];
        w1.face(l1.x, l1.z);
        l1.face(w1.x, w1.z);
        yield* tween(c, 1.5, (u) => {
          w1.place(Math.abs(Math.sin(u * PI * 2)) * 0.25);
          arms(w1.fig, -2.6 * Math.sin(Math.min(1, u * 5) * PI * 0.5));
          l1.fig.armL.rotation.x = l1.fig.armR.rotation.x = -1.0 + Math.sin(u * PI * 8) * 0.25;
        });
        rest(w1.fig);
        rest(l1.fig);
        w1.place();
        l1.place();
        for (let j = 0; j < 2; j++) kids[j].speed = speeds[j];
        yield* chill(c, rng, kids[0], rng.range(1, 3));
      }
      for (let j = 0; j < 2; j++) kids[j].speed = speeds[j];
    };
    return act((dt) => flakes.update(dt), ...(race ? [racing] : Array.from({ length: n }, (_, j) => kid(j))));
  },
};

// ---- 10. Fetch --------------------------------------------------------------------------------------------------

/** A kid throws a ball; the dog races after it and brings it back in its mouth. */
const fetchGame: ActivityDef = {
  id: 'fetch',
  radius: 5,
  weight: 1.3,
  spawn(w, x, z, rng, home) {
    const kid = mkKid(w, rng, x, z, home);
    const dog = new Walker(w, makeDog(rng), x + 1, z + 1, { speed: 4.2, stride: 0.42, sfx: 'paw', prints: 0.55, home });
    const b = ball(rng.pick([0xd9553a, 0x3a7fd9, 0xe8c23a]), 0.3);
    w.scene.add(b);
    const a = new THREE.Vector3();
    const e = new THREE.Vector3();
    const out = new THREE.Vector3();
    return act(null, function* (c: Ctx): Co {
      for (;;) {
        if (c.self.ending) {
          // Wrapping up (the ball is already back in the kid's hands): drop it at their feet.
          const bx = b.position.x;
          const bz = b.position.z;
          const by = b.position.y;
          const gx = kid.x + kid.hx * 0.5;
          const gz = kid.z + kid.hz * 0.5;
          yield* tween(c, 0.5, (u) => {
            bend(kid.fig, 0.4 * Math.sin(u * PI), 0.4 * Math.sin(u * PI));
            w.cam.place(b, lerp(bx, gx, u), lerp(bz, gz, u), lerp(by, 0.15, u * u));
          });
          rest(kid.fig);
          dog.face(kid.x, kid.z);
          return;
        }
        // Kid holds the ball; the dog waits, watching.
        const ang = rng.range(0, TAU);
        const d = rng.range(3.2, 4.2);
        const tx = x + Math.cos(ang) * d;
        const tz = z + Math.sin(ang) * d * 0.9;
        kid.face(tx, tz);
        dog.face(tx, tz);
        arms(kid.fig, 0, -1.1);
        hold(w, kid, b);
        yield* wait(c, rng.range(1.2, 2.4));
        yield* tween(c, 0.35, (u) => {
          arms(kid.fig, 0, lerp(-1.1, -2.8, u));
          hold(w, kid, b, lerp(1.0, 1.7, u));
        });
        a.set(kid.x + kid.hx * 0.3, 1.7 * kid.fig.group.scale.x, kid.z + kid.hz * 0.3);
        e.set(tx, 0.15, tz);
        dog.goTo(tx, tz);
        yield* tween(c, 1.3, (u) => {
          arc(a, e, 2.4, u, out);
          w.cam.place(b, out.x, out.z, out.y);
          arms(kid.fig, 0, lerp(-2.8, -0.3, Math.min(1, u * 5)));
          if (u > 0.25) dog.update(c.dt); // dog sets off just after the throw
        });
        rest(kid.fig);
        // The dog finishes its run, picks the ball up and trots back with it.
        yield* walk(c, dog, tx, tz);
        yield* wait(c, 0.4);
        yield* walk(c, dog, kid.x + 0.9, kid.z + 0.6, () => w.cam.place(b, dog.x + dog.hx * 0.8, dog.z + dog.hz * 0.8, 0.5));
        dog.face(kid.x, kid.z);
        kid.face(dog.x, dog.z);
        yield* wait(c, 0.4);
        // The kid takes it back.
        yield* tween(c, 0.5, (u) => {
          bend(kid.fig, 0.4 * Math.sin(u * PI), 0.4 * Math.sin(u * PI));
          w.cam.place(b, lerp(dog.x + dog.hx * 0.8, kid.x + kid.hx * 0.35, u), lerp(dog.z + dog.hz * 0.8, kid.z + kid.hz * 0.35, u), lerp(0.5, 1.0 * kid.fig.group.scale.x, u));
        });
        rest(kid.fig);
        yield* idle(c, rng.range(1, 2));
        if (c.self.ending) continue;
        // Dog wanders a bit before the next throw.
        yield* walk(c, dog, ringX(kid.x, rng.range(1.2, 2.2), rng.range(0, TAU)), ringZ(kid.z, rng.range(1.2, 2.2), rng.range(0, TAU)));
      }
    });
  },
};

// ---- 11. Toboggan train ---------------------------------------------------------------------------------------------

/** A parent slowly pulls a long sled with 2-3 small kids around an oval. */
const toboggan: ActivityDef = {
  id: 'toboggan',
  radius: 6,
  weight: 1.1,
  at: (w, rng) => tripAt(w, rng, 6, 6, 11),
  spawn(w, x, z, rng, home) {
    const trip = tripLeg(w, x, z);
    const n = rng.int(2, 3);
    const L = 0.85 * n + 0.9;
    const sled = new THREE.Group();
    box(0.08, 0.12, L, 0x5a3a2c, -0.34, 0, 0, sled);
    box(0.08, 0.12, L, 0x5a3a2c, 0.34, 0, 0, sled);
    box(0.8, 0.08, L - 0.1, rng.pick([0xb5523a, 0x3a6aa5, 0x4a8a52]), 0, 0.16, 0, sled);
    const riders: Figure[] = [];
    const seat: number[] = []; // each rider's place along the sled
    for (let i = 0; i < n; i++) {
      const f = makeFigure(rng, { scale: rng.range(0.58, 0.68) });
      const fk = new Walker(w, f, 0, 0, { home });
      w.scene.remove(f.group);
      seat.push(L / 2 - 0.7 - i * 0.85);
      sit(fk, sled, seat[i]);
      riders.push(f);
    }
    // Wrap-up: the train stops, the kids hop off beside the sled and stand.
    const hop = riders.map(() => ({ sx: 0, sy: 0, sz: 0, ex: 0, ez: 0, yaw: 0 }));
    let phase = 0; // 0 running, 1 stopped (still seated), 2 hopping off, 3 standing about
    let pt = 0;
    // A one-way trip: the parent sets off from one side and pulls the train across to the other, where the kids climb off.
    // Between two real places when there are some (the heading is then any direction), else across the clearing.
    const dir = rng.chance(0.5) ? 1 : -1;
    const ux = trip ? Math.cos(trip.yaw) : dir;
    const uz = trip ? Math.sin(trip.yaw) : 0;
    const sx = trip ? trip.ax : x - 4.2 * dir;
    const sz = trip ? trip.az : z;
    const stepLen = trip ? trip.len / 5 : 1.5;
    const lead = new Walker(w, makeFigure(rng), sx, sz, { speed: rng.range(1.3, 1.7), sfx: 'snow', home });
    const tow = new Tow(w, sled, sx - ux * (2.4 + L / 2), sz - uz * (2.4 + L / 2), L / 2 + 1.3);
    let leg = 0;
    let pause = 0;
    let swish = 0;
    const self: Activity = {
      update(dt, t) {
        if (self.done) return;
        if (phase > 0) {
          pt += dt;
          if (phase === 1) {
            for (const f of riders) f.armR.rotation.x = -0.7;
            if (pt > 0.8) {
              // Work out where each rider is now and where they will land: alternate sides.
              riders.forEach((f, i) => {
                const hp = hop[i];
                const sg = i % 2 ? 1 : -1;
                const nx = tow.hz * sg;
                const nz = -tow.hx * sg;
                hp.sx = tow.x + tow.hx * seat[i];
                hp.sz = tow.z + tow.hz * seat[i];
                hp.sy = f.group.position.y;
                hp.ex = hp.sx + nx * 0.95;
                hp.ez = hp.sz + nz * 0.95;
                hp.yaw = Math.atan2(-nx, -nz);
                w.scene.add(f.group); // leaves the sled, keeping its seat pose for now
                f.group.rotation.set(0, hp.yaw, 0);
              });
              phase = 2;
              pt = 0;
            }
          } else if (phase === 2) {
            const k = Math.min(1, pt / 0.5);
            riders.forEach((f, i) => {
              const hp = hop[i];
              w.cam.place(f.group, lerp(hp.sx, hp.ex, k), lerp(hp.sz, hp.ez, k), lerp(hp.sy, 0, sm(k)) + Math.sin(k * PI) * 0.35);
              f.legL.rotation.x = f.legR.rotation.x = -1.5 * (1 - sm(k));
              arms(f, -0.7 * (1 - k));
              bend(f, -0.08 * (1 - k));
            });
            if (k >= 1) {
              riders.forEach((f, i) => {
                rest(f);
                w.cam.place(f.group, hop[i].ex, hop[i].ez, 0);
                w.sound('puff', hop[i].ex);
              });
              phase = 3;
              pt = 0;
            }
          } else if (pt > 0.6) self.done = true;
          return;
        }
        // Leader follows waypoints around the oval; the sled follows the leader.
        if (self.ending && pause > 0) {
          phase = 1;
          pt = 0;
          return;
        }
        if (pause > 0) {
          pause -= dt;
          stride(lead.fig, 0);
        } else if (!lead.update(dt)) {
          if (self.ending) {
            // Reached a waypoint: this is where the ride ends.
            stride(lead.fig, 0);
            phase = 1;
            pt = 0;
            return;
          }
          if (++leg > 5) {
            // Arrived at the far side: the ride is over.
            stride(lead.fig, 0);
            phase = 1;
            pt = 0;
            return;
          }
          lead.goTo(sx + ux * leg * stepLen - uz * Math.sin(leg * 1.3) * 0.6 * (leg < 5 ? 1 : 0), sz + uz * leg * stepLen + ux * Math.sin(leg * 1.3) * 0.6 * (leg < 5 ? 1 : 0));
          if (rng.chance(0.1)) pause = rng.range(1.5, 3);
        }
        tow.follow(lead, L / 2);
        swish -= dt;
        if (swish <= 0 && pause <= 0) {
          swish = 1.8;
          w.sound('swish', tow.x);
        }
        // Riders wave now and then, each on its own slow rhythm.
        riders.forEach((f, i) => {
          const wave = Math.sin(t * 0.7 + i * 2.1) > 0.85 ? -2.5 + Math.sin(t * 9) * 0.3 : -0.7;
          f.armR.rotation.x = wave;
        });
      },
    };
    return self;
  },
};

// ---- 12. Jumping into a drift -------------------------------------------------------------------------------------------

/** Kids take turns running up and leaping into a soft mound: puff, snow flies, climb out. */
const driftJump: ActivityDef = {
  id: 'drift-jump',
  radius: 4.6,
  weight: 1.2,
  spawn(w, x, z, rng, home) {
    const g = new THREE.Group();
    const top = 0.55;
    mesh(new THREE.CylinderGeometry(0.7, 1.7, top, 9), 0xeaeff9, 0, top / 2, 0, g);
    w.scene.add(g);
    w.cam.place(g, x, z);
    const flakes = new Flakes(w, 20);
    const n = rng.int(2, 3);
    let turn = 0;
    const base = rng.range(0, TAU);
    const kids = Array.from({ length: n }, (_, j) => mkKid(w, rng, ringX(x, 3.6, base + (j * TAU) / n), ringZ(z, 3.6, base + (j * TAU) / n), home));
    // Somebody stuck waist-deep: the next in the queue comes to pull them out by the hands.
    let stuck: { j: number; a: number; p: number; claimed: boolean; out: boolean } | null = null;
    function* rescue(c: Ctx, k: Walker): Co {
      const s = stuck!;
      s.claimed = true;
      const ox = Math.cos(s.a);
      const oz = Math.sin(s.a);
      const ax = ringX(x, 1.75, s.a);
      const az = ringZ(z, 1.75, s.a);
      yield* walk(c, k, ax, az);
      yield* glide(c, k, ax, az, x + ox * 0.9, z + oz * 0.9, 0.3);
      yield* tween(c, 0.5, (u) => {
        bend(k.fig, 0.3 * u, 0.2 * u);
        arms(k.fig, -1.4 * u);
      });
      // Heave: lean back, step back, the stuck one rises out of the snow.
      for (let i = 0; i < 2; i++) {
        yield* tween(c, 0.35, (u) => {
          k.x = ax + ox * (0.15 * i + 0.15 * u);
          k.z = az + oz * (0.15 * i + 0.15 * u);
          bend(k.fig, 0.3 - 0.35 * u, 0.2);
          s.p = (i + sm(u)) * 0.2;
          k.place();
        });
      }
      yield* tween(c, 1.1, (u) => {
        const e = sm(u);
        k.x = ax + ox * (0.3 + 0.4 * e);
        k.z = az + oz * (0.3 + 0.4 * e);
        bend(k.fig, -0.05 - 0.15 * e, 0.2 * (1 - e));
        s.p = 0.4 + 0.6 * e;
        k.place();
      });
      s.out = true;
      w.sound('puff', k.x);
      flakes.burst(x + ox * 0.9, top + 0.1, z + oz * 0.9, 6, 1.2, rng);
      yield* relax(c, k.fig, 0.4);
      rest(k.fig);
      k.place();
    }
    const kid = (j: number) =>
      function* (c: Ctx): Co {
        const home0 = base + (j * TAU) / n;
        const k = kids[j];
        const walkSpeed = k.speed;
        while (!c.self.ending) {
          k.face(x, z);
          while (turn !== j && !c.self.ending) {
            // Waiting in the queue, watching, ready to help.
            if (stuck && !stuck.claimed && (stuck.j + 1) % n === j) yield* rescue(c, k);
            else yield;
          }
          if (c.self.ending) break;
          const a = rng.range(0, TAU);
          const mine = !c.self.ending && rng.chance(0.4); // this leap will end waist-deep and stuck
          k.speed = walkSpeed;
          yield* walk(c, k, ringX(x, 3.6, a), ringZ(z, 3.6, a));
          k.face(x, z);
          yield* wait(c, 0.4);
          k.speed = 3.0;
          yield* walk(c, k, ringX(x, 1.7, a), ringZ(z, 1.7, a)); // run up
          const x0 = k.x;
          const z0 = k.z;
          const lr = mine ? 0.9 : 0.15;
          const lx = ringX(x, lr, a);
          const lz = ringZ(z, lr, a);
          // Leap: straight-line travel plus a sine hump for height; arms up, then tuck.
          yield* tween(c, 0.75, (u) => {
            k.x = lerp(x0, lx, u);
            k.z = lerp(z0, lz, u);
            k.place(top * u + Math.sin(u * PI) * 1.0);
            arms(k.fig, -2.8 + u);
            k.fig.legL.rotation.x = k.fig.legR.rotation.x = -u * 0.5;
          });
          w.sound('puff', x);
          flakes.burst(lx, top + 0.3, lz, 10, 1.7, rng);
          w.stamp(x, z, 0.8, 2);
          // Sink in: lean forward a bit and drop down into the snow.
          yield* tween(c, 0.4, (u) => {
            k.place(top - u * 0.4);
            k.fig.group.rotation.x = u * 0.9;
            arms(k.fig, -2);
          });
          const sink = top - 0.4;
          if (mine && n > 1) {
            // Stuck! Wriggle and push until a friend arrives (or climb out alone after a while).
            stuck = { j, a, p: 0, claimed: false, out: false };
            const me = stuck;
            for (let el = 0; !me.out && !c.self.ending && (el < 7 || me.claimed); el += c.dt) {
              const p = me.p;
              k.place(sink + p * 0.4);
              k.fig.group.rotation.x = 0.9 * (1 - p) + Math.sin(el * 6) * 0.05 * (1 - p);
              arms(k.fig, -2 + Math.sin(el * 7) * 0.25 * (1 - p), -2 - Math.sin(el * 7) * 0.25 * (1 - p));
              yield;
            }
            if (!me.out) {
              yield* tween(c, 0.8, (u) => {
                k.place(sink + 0.4 * u);
                k.fig.group.rotation.x = 0.9 * (1 - u);
              });
            }
            stuck = null;
            turn = (j + 1) % n;
          } else {
            turn = (j + 1) % n; // next kid can go now
            yield* wait(c, rng.range(1, 2));
            yield* tween(c, 0.6, (u) => {
              k.place(top * 0.6 + u * top * 0.4);
              k.fig.group.rotation.x = 0.9 * (1 - u);
            });
          }
          k.x = ringX(x, 1.3, a);
          k.z = ringZ(z, 1.3, a);
          k.speed = walkSpeed;
          rest(k.fig);
          k.place();
          yield* wait(c, 0.3);
          yield* walk(c, k, ringX(x, 3.6, home0), ringZ(z, 3.6, home0));
        }
        k.speed = walkSpeed;
      };
    return act((dt) => flakes.update(dt), ...Array.from({ length: n }, (_, j) => kid(j)));
  },
};

// ---- 13. Cross-country skier --------------------------------------------------------------------------------------------------

/** An adult glides on long skis with poles, drawing two parallel lines. */
const skier: ActivityDef = {
  id: 'skier',
  radius: 5.5,
  weight: 1.1,
  at: (w, rng) => tripAt(w, rng, 5.5, 6, 11),
  spawn(w, x, z, rng) {
    const leg = tripLeg(w, x, z);
    const fig = makeFigure(rng, { hatStyle: rng.pick(['beanie', 'bobble']) });
    w.scene.add(fig.group);
    const skiCol = rng.pick([0xc2453f, 0x2f7f86, 0x35477d, 0xd9a23a]);
    // Skis hang off the group (not the legs) so they stay flat and slide fore/aft.
    const skiL = box(0.12, 0.05, 2.3, skiCol, -0.2, 0, 0.1, fig.group);
    const skiR = box(0.12, 0.05, 2.3, skiCol, 0.2, 0, 0.1, fig.group);
    // Poles are children of the arm pivots, so they swing with the arms.
    box(0.04, 1.4, 0.04, 0x3a3a44, 0, -1.55, 0.05, fig.armL);
    box(0.04, 1.4, 0.04, 0x3a3a44, 0, -1.55, 0.05, fig.armR);
    // A one-way glide across the clearing: from one side to the other, then a stop.
    const half = leg?.half ?? rng.range(4.6, 5.2);
    const yaw = leg?.yaw ?? rng.range(-0.5, 0.5) + (rng.chance(0.5) ? 0 : Math.PI);
    const cy = Math.cos(yaw);
    const sy = Math.sin(yaw);
    const path = (u: number): Pt => {
      const a = (u / TAU) * 2 * half - half;
      const b = Math.sin((u / TAU) * 2 * PI) * 0.8;
      return { x: cy * a - sy * b, z: sy * a + cy * b };
    };
    const spd = rng.range(0.42, 0.55);
    let u = 0;
    let phase = 0;
    let swish = 0;
    let slow = 1; // 1 = full stride; eased to 0 when wrapping up so the skier glides to a stop
    const self: Activity = {
      update(dt) {
        if (self.done) return;
        if (self.ending || u > TAU * 0.78) slow = Math.max(0, slow - dt / 3);
        const cur = path(u);
        const nxt = path(u + 0.02 * Math.sign(spd));
        const gl = 0.75 + 0.25 * Math.sin(phase); // speed pulses with each stride
        u += spd * dt * gl * slow;
        phase += dt * 2.6 * slow;
        const hx = nxt.x - cur.x;
        const hz = nxt.z - cur.z;
        const px = x + cur.x;
        const pz = z + cur.z;
        w.cam.place(fig.group, px, pz);
        fig.group.rotation.y = Math.atan2(hx, hz);
        const g = Math.sin(phase) * slow;
        bend(fig, 0.22 * slow, 0.12 * slow);
        arms(fig, (-0.5 + g * 0.8) * slow, (-0.5 - g * 0.8) * slow);
        skiL.position.z = 0.1 + g * 0.35;
        skiR.position.z = 0.1 - g * 0.35;
        if (slow <= 0) {
          self.done = true; // standing still on the skis, poles down
          return;
        }
        const l = Math.hypot(hx, hz) || 1;
        // Two parallel track lines, one per ski.
        w.stamp(px + (hz / l) * 0.2, pz - (hx / l) * 0.2, 0.8);
        w.stamp(px - (hz / l) * 0.2, pz + (hx / l) * 0.2, 0.8);
        swish -= dt;
        if (swish <= 0) {
          swish = 1.3;
          w.sound('swish', px);
        }
      },
    };
    return self;
  },
};

// ---- 14. Kid shuffling on the pond -----------------------------------------------------------------------------------------------

/** A beginner shuffles across the ice, arms out, wobbling, staying inside the pond. */
const iceShuffle: ActivityDef = {
  id: 'ice-shuffle',
  radius: 0.1,
  weight: 2,
  needs: ['pond'],
  at: (w) => w.places.pond,
  spawn(w, _x, _z, rng) {
    const pond = w.places.pond;
    // The pond is registered as an obstacle; tell the Walker it may enter it.
    const home = w.obstacles.find((o) => o.x === pond.x && o.z === pond.z && o.rx > pond.rx);
    const k = mkKid(w, rng, pond.x + rng.range(-2, 2), pond.z + rng.range(-1, 1), home ?? w.obstacles[0]);
    k.speed = rng.range(0.7, 1.0);
    k.stride = 0.3;
    k.o.sfx = undefined;
    k.o.prints = 0.5;
    return act(null, function* (c: Ctx): Co {
      const arms2 = () => {
        const wob = Math.sin(c.t * 4.5) * 0.15;
        k.fig.armL.rotation.z = -(1.15 + wob);
        k.fig.armR.rotation.z = 1.15 - wob;
        k.fig.group.rotation.z = Math.sin(c.t * 2.7) * 0.07;
      };
      let sw = 0;
      while (!c.self.ending) {
        let tx = k.x;
        let tz = k.z;
        for (let i = 0; i < 20; i++) {
          const a = rng.range(0, TAU);
          const d = rng.range(1.5, 3.2);
          const cx = k.x + Math.cos(a) * d;
          const cz = k.z + Math.sin(a) * d * 0.7;
          if (w.within('pond', cx, cz, 0.8)) {
            tx = cx;
            tz = cz;
            break;
          }
        }
        yield* walk(c, k, tx, tz, () => {
          arms2();
          if (c.t - sw > 1.6) {
            sw = c.t;
            w.sound('swish', k.x);
          }
        });
        const hold2 = rng.range(1.5, 3.5);
        for (let e = 0; e < hold2 && !c.self.ending; e += c.dt) {
          arms2();
          k.place();
          yield;
        }
      }
      // Wrapping up: lower the arms, steady the wobble, stand still on the ice.
      yield* relax(c, k.fig);
      rest(k.fig);
      k.place();
    });
  },
};

// ---- 15. Giant snowball ---------------------------------------------------------------------------------------------------------------

/** One kid rolls a ball that grows far too big, then shrugs and leaves it standing. */
const giantBall: ActivityDef = {
  id: 'giant-snowball',
  radius: 5,
  weight: 1.1,
  spawn(w, x, z, rng, home) {
    const a = rng.range(0, TAU);
    const tx = ringX(x, 1.5, a);
    const tz = ringZ(z, 1.5, a);
    const k = mkKid(w, rng, ringX(x, -3.8, a), ringZ(z, -3.8, a), home);
    const flakes = new Flakes(w, 16);
    const b = new Snowball(w, rng);
    const big = rng.range(1.0, 1.2);
    const S: Pt = { x: ringX(tx, 3.4, a + PI + 0.6), z: ringZ(tz, 3.4, a + PI + 0.6) };
    const path = new Path(meander(rng, S, { x: tx, z: tz }, { x, z }, rng.pick<RollKind>(['spiral', 'loop', 'wiggle'])));
    return act((dt) => flakes.update(dt), function* (c: Ctx): Co {
      yield* wait(c, rng.range(0, 3));
      yield* pack(c, w, rng, k, b, path, flakes);
      yield* rollOn(c, w, rng, k, b, path, 0.17, big, rng.range(0.6, 0.8), flakes);
      if (c.self.ending) return;
      w.sound('puff', tx);
      // Too big to push any further: one more shove that goes nowhere, step back, look up, hands on head.
      const bx = b.x;
      const bz = b.z;
      let dx = k.x - bx;
      let dz = k.z - bz;
      const dl = Math.hypot(dx, dz) || 1;
      dx /= dl;
      dz /= dl;
      const kx = k.x;
      const kz = k.z;
      yield* wait(c, 0.4);
      yield* tween(c, 1.2, (u) => {
        const s = Math.sin(u * PI * 2) * 0.5 + 0.5;
        k.x = kx - dx * 0.08 * s;
        k.z = kz - dz * 0.08 * s;
        k.place();
        bend(k.fig, 0.55 * Math.sin(Math.min(1, u * 1.3) * PI * 0.5));
        arms(k.fig, -1.3);
        if (u > 0.55 && u < 0.55 + c.dt / 1.2) w.sound('puff', bx);
      });
      k.speed = 1.5;
      yield* walk(c, k, bx + dx * (big + 0.9), bz + dz * (big + 0.9));
      k.face(bx, bz);
      yield* tween(c, 2.0, (u) => {
        bend(k.fig, -0.2 * Math.sin(u * PI));
        arms(k.fig, -2.4 * Math.sin(Math.min(1, u * 2) * PI * 0.5));
      });
      rest(k.fig);
      // Shrug, wander off once or twice, and that is the story: the ball stays.
      for (let r = rng.int(1, 2); r > 0 && !c.self.ending; r--) {
        yield* chill(c, rng, k, rng.range(3, 7));
        if (c.self.ending) break;
        const q = rng.range(0, TAU);
        yield* walk(c, k, ringX(x, rng.range(1, 4.2), q), ringZ(z, rng.range(1, 3.8), q));
      }
      rest(k.fig);
    });
  },
};

// ---- 16. Hopscotch ----------------------------------------------------------------------------------------------------------------------

// Kept for a future summer scene: deliberately not in the winter PLAY pool.
/** A hopscotch grid scratched in the snow; a kid hops the squares up and back. */
export const hopscotch: ActivityDef = {
  id: 'hopscotch',
  radius: 3.8,
  weight: 1.0,
  spawn(w, x, z, rng, home) {
    const cs = 0.9;
    const rows = [1, 1, 2, 1, 2, 1];
    const horiz = rng.chance(0.4);
    // (u along the ladder, v across) -> world. Same grid, either orientation.
    const wx = (u: number, v: number) => (horiz ? x + u : x + v);
    const wz = (u: number, v: number) => (horiz ? z + v : z + u);
    const ru = rows.map((_, r) => (r - (rows.length - 1) / 2) * cs);
    const k = mkKid(w, rng, wx(ru[0] - 1.2, 0), wz(ru[0] - 1.2, 0), home);
    // Draw each square as four edges of stamps; the snow heals, so we redraw each lap.
    const drawGrid = () => {
      rows.forEach((n, r) => {
        for (let i = 0; i < n; i++) {
          const v0 = n === 1 ? 0 : (i - 0.5) * cs;
          for (let e = -cs / 2; e <= cs / 2; e += 0.13) {
            for (const [u, v] of [[ru[r] + e, v0 - cs / 2], [ru[r] + e, v0 + cs / 2], [ru[r] - cs / 2, v0 + e], [ru[r] + cs / 2, v0 + e]]) w.stamp(wx(u, v), wz(u, v), 0.7);
          }
        }
      });
    };
    return act(null, function* (c: Ctx): Co {
      yield* wait(c, rng.range(0, 3));
      let dirn = 1;
      // Up and back a few times (or until asked to stop); each lap ends with both feet on the ground.
      for (let laps = rng.int(2, 4); laps > 0 && !c.self.ending; laps--) {
        drawGrid();
        const order = dirn > 0 ? rows.map((_, r) => r) : rows.map((_, r) => rows.length - 1 - r);
        yield* walk(c, k, wx(ru[order[0]] - dirn * 1.1, 0), wz(ru[order[0]] - dirn * 1.1, 0));
        const hu = horiz ? dirn : 0;
        const hv = horiz ? 0 : dirn;
        k.hx = hu;
        k.hz = hv;
        k.place();
        for (const r of order) {
          const px = k.x;
          const pz = k.z;
          const qx = wx(ru[r], 0);
          const qz = wz(ru[r], 0);
          const two = rows[r] === 2;
          yield* tween(c, 0.42, (u) => {
            k.x = lerp(px, qx, sm(u));
            k.z = lerp(pz, qz, sm(u));
            k.place(Math.sin(u * PI) * 0.35);
            // Single squares: one foot up. Doubles: land with feet apart, arms wide.
            if (two) {
              k.fig.legL.rotation.z = -0.25 * u;
              k.fig.legR.rotation.z = 0.25 * u;
              k.fig.legL.rotation.x = k.fig.legR.rotation.x = 0;
            } else {
              k.fig.legL.rotation.z = k.fig.legR.rotation.z = 0;
              k.fig.legL.rotation.x = -0.8;
              k.fig.legR.rotation.x = 0;
            }
            k.fig.armL.rotation.z = -0.9;
            k.fig.armR.rotation.z = 0.9;
          });
          w.stamp(qx, qz, 0.95, 1);
          w.sound('snow', qx);
          yield* wait(c, 0.15);
        }
        rest(k.fig);
        dirn = -dirn;
        yield* idle(c, 0.8);
      }
      rest(k.fig);
    });
  },
};

// ---- 16b. Follow the leader in deep snow -------------------------------------------------------------------------------------------------

const wrapA = (d: number) => ((((d + PI) % TAU) + TAU) % TAU) - PI;

/** One high-knee step to (tx, tz): the stepping leg lifts, arms out for balance, `wob` > 0 sways and flails. Leaves a deep print. */
function* highStep(c: Ctx, w: World, k: Walker, tx: number, tz: number, dur: number, left: boolean, wob: number): Co {
  const f = k.fig;
  const sx = k.x;
  const sz = k.z;
  const dl = Math.hypot(tx - sx, tz - sz) || 1;
  const thx = (tx - sx) / dl;
  const thz = (tz - sz) / dl;
  const hs = left ? 1 : -1;
  yield* tween(c, dur, (u) => {
    const b = Math.min(1, c.dt * 9);
    let hx = lerp(k.hx, thx, b);
    let hz = lerp(k.hz, thz, b);
    const hl = Math.hypot(hx, hz);
    if (hl < 0.2) (hx = thx), (hz = thz);
    else (hx /= hl), (hz /= hl);
    k.hx = hx;
    k.hz = hz;
    const e = sm(u);
    k.x = lerp(sx, tx, e);
    k.z = lerp(sz, tz, e);
    const s = Math.sin(u * PI);
    k.place(s * 0.1);
    f.legL.rotation.x = left ? -1.25 * s : 0;
    f.legR.rotation.x = left ? 0 : -1.25 * s;
    f.torso.rotation.x = 0.1 + 0.08 * s;
    f.armL.rotation.x = f.armR.rotation.x = 0;
    f.armL.rotation.z = -(0.95 + 0.12 * Math.sin(u * PI * 2) + 0.5 * wob * Math.sin(u * PI * 3 + hs));
    f.armR.rotation.z = 0.95 + 0.12 * Math.sin(u * PI * 2 + 1) + 0.5 * wob * Math.sin(u * PI * 3);
    f.group.rotation.z = s * 0.2 * wob * hs;
  });
  f.legL.rotation.x = f.legR.rotation.x = 0;
  f.group.rotation.z = 0;
  w.stamp(tx, tz, 1, 1);
  w.sound('snow', tx, tz);
}

/** Lose balance, sit down in the snow with a soft puff, sit a moment, then get up again (ends at rest). */
function* sitDown(c: Ctx, w: World, rng: RNG, k: Walker, flakes: Flakes): Co {
  const f = k.fig;
  const sc = f.group.scale.x;
  yield* tween(c, 0.5, (u) => {
    const s = Math.sin(u * PI * 3);
    f.armL.rotation.z = -1.3 - 0.4 * s;
    f.armR.rotation.z = 1.3 + 0.4 * s;
    f.group.rotation.z = Math.sin(u * PI * 2.5) * 0.28;
  });
  yield* tween(c, 0.55, (u) => {
    const e = sm(u);
    f.group.rotation.z = 0.2 * (1 - e);
    f.legL.rotation.x = f.legR.rotation.x = -1.45 * e;
    f.torso.rotation.x = 0.1 - 0.3 * e;
    f.armL.rotation.z = -1.3 + 0.6 * e;
    f.armR.rotation.z = 1.3 - 0.6 * e;
    k.place(-0.72 * sc * e);
  });
  w.sound('puff', k.x);
  w.stamp(k.x, k.z, 1, 1);
  flakes.burst(k.x, 0.2, k.z, 8, 1.2, rng);
  yield* wait(c, rng.range(0.9, 1.5));
  yield* tween(c, 0.8, (u) => {
    const e = sm(u);
    f.legL.rotation.x = f.legR.rotation.x = -1.45 * (1 - e);
    f.torso.rotation.x = -0.2 + 0.5 * Math.sin(u * PI) + 0.2 * e;
    f.armL.rotation.z = -0.7 * (1 - e);
    f.armR.rotation.z = 0.7 * (1 - e);
    k.place(-0.72 * sc * (1 - e));
  });
  rest(f);
  f.group.rotation.z = 0;
  k.place();
  yield* fidget(c, rng, k);
}

/** Turn on the spot to face (x, z). */
function* turnTo(c: Ctx, k: Walker, x: number, z: number, dur: number): Co {
  const a0 = Math.atan2(k.hx, k.hz);
  const d = wrapA(Math.atan2(x - k.x, z - k.z) - a0);
  yield* tween(c, dur, (u) => {
    const a = a0 + d * sm(u);
    k.hx = Math.sin(a);
    k.hz = Math.cos(a);
    k.place();
  });
}

/** A little cheer: arms up, a few small hops, arms down. */
function* cheer(c: Ctx, k: Walker, delay: number): Co {
  yield* wait(c, delay);
  yield* tween(c, 0.4, (u) => arms(k.fig, -2.8 * sm(u)));
  yield* tween(c, 1.5, (u) => {
    const s = Math.sin(u * PI * 4);
    k.place(Math.max(0, s) * 0.16);
    k.fig.armL.rotation.z = -0.3 - 0.12 * s;
    k.fig.armR.rotation.z = 0.3 + 0.12 * s;
  });
  yield* tween(c, 0.4, (u) => {
    arms(k.fig, -2.8 * (1 - sm(u)));
    k.fig.armL.rotation.z *= 1 - u;
    k.fig.armR.rotation.z *= 1 - u;
  });
  rest(k.fig);
  k.place();
}

/**
 * Follow the leader through fresh, deep snow. The leader high-steps a winding path (now and then a big
 * zig-zag or a spiral) leaving deep prints; one or two followers step exactly into those prints, arms out
 * for balance. One follower loses balance and sits down in the snow, then catches up. At the end they look
 * back along the line of prints, cheer, and wander off.
 */
const deepFollow: ActivityDef = {
  id: 'deep-snow-follow',
  radius: 5,
  weight: 1.0,
  spawn(w, x, z, rng, home) {
    const SL = 0.62; // step length
    const CAP = 120; // most prints one run may lay
    const LIM = 4.2; // how far from the centre the path may wander
    const nF = rng.int(1, 2);
    const h0 = rng.range(0, TAU);
    const dx = Math.sin(h0);
    const dz = Math.cos(h0);
    const sx = x - dx * 1.8;
    const sz = z - dz * 1.8;
    const flakes = new Flakes(w, 20);
    const leader = mkKid(w, rng, sx, sz, home);
    const fol = Array.from({ length: nF }, (_, i) => mkKid(w, rng, sx - dx * 1.1 * (i + 1), sz - dz * 1.1 * (i + 1), home));
    const kids = [leader, ...fol];
    for (const k of kids) {
      k.hx = dx;
      k.hz = dz;
      k.place();
    }
    // Every print the leader leaves, in order; the followers walk point to point through them.
    const px = new Float32Array(CAP);
    const pz = new Float32Array(CAP);
    px[0] = sx;
    pz[0] = sz;
    let count = 1;
    let leaderDone = false;
    let sitting = false;
    let fell = false;
    const next = fol.map(() => 0); // the print each follower steps into next
    const lag = fol.map((_, i) => 2 + i * 2); // prints kept between it and the one ahead
    const faller = rng.int(0, nF - 1);
    const fallAt = rng.int(10, 20);
    const slowest = (): number => {
      let m = 1e9;
      for (let i = 0; i < next.length; i++) if (next[i] < m) m = next[i];
      return m;
    };

    const lead = function* (c: Ctx): Co {
      let hdg = h0;
      let bx = sx;
      let bz = sz;
      let side = 1;
      let extra = 0;
      let kindPrev = -1;
      let usedZig = false;
      let usedSpiral = false;
      yield* wait(c, rng.range(0.5, 2));
      route: for (let leg = rng.int(4, 6); leg > 0; leg--) {
        // 0 winding, 1 big zig-zag, 2 spiral: the showy ones only now and then, never twice running.
        let kind = 0;
        if (kindPrev === 0) {
          const r = rng.next();
          if (r < 0.35 && !usedZig) kind = 1;
          else if (r < 0.7 && !usedSpiral) kind = 2;
        }
        kindPrev = kind;
        if (kind === 1) usedZig = true;
        if (kind === 2) usedSpiral = true;
        const n = kind === 0 ? rng.int(8, 13) : kind === 1 ? 16 : 18;
        const sgn = rng.chance(0.5) ? 1 : -1;
        const ph = rng.range(0, TAU);
        const base = hdg;
        for (let i = 0; i < n; i++) {
          if (c.self.ending && extra++ >= 3) break route;
          if (count >= CAP - 1) break route;
          if (kind === 0) hdg += 0.34 * Math.sin(i * 0.55 + ph) + rng.range(-0.1, 0.1);
          else if (kind === 1) {
            if (i % 4 === 0) hdg = base + sgn * ((i / 4) & 1 ? -0.85 : 0.85);
          } else hdg += (sgn * SL) / (1.2 + 0.07 * i);
          // Turn back toward the middle near the edge of the clearing.
          const ex = x - bx;
          const ez = z - bz;
          if (Math.hypot(ex, ez) > LIM - 1) hdg += clamp(wrapA(Math.atan2(ex, ez) - hdg), -0.6, 0.6);
          // Don't run too far ahead of the slowest follower.
          while (count - slowest() > 10) yield;
          bx += Math.sin(hdg) * SL;
          bz += Math.cos(hdg) * SL;
          side = -side;
          const tx = bx + Math.cos(hdg) * 0.1 * side;
          const tz = bz - Math.sin(hdg) * 0.1 * side;
          yield* highStep(c, w, leader, tx, tz, 0.72, side > 0, 0);
          px[count] = tx;
          pz[count] = tz;
          count++;
        }
      }
      leaderDone = true;
    };

    const follow = (j: number) =>
      function* (c: Ctx): Co {
        const k = fol[j];
        for (;;) {
          const idx = next[j];
          if (idx + lag[j] >= count) {
            if (leaderDone) break;
            yield;
            continue;
          }
          if (sitting) {
            yield;
            continue;
          }
          const dur = count - idx - lag[j] > 3 ? 0.46 : 0.72; // hurry to catch up
          const wob = j === faller && idx === fallAt - 1 && !fell ? 1 : rng.chance(0.1) ? rng.range(0.4, 0.8) : 0;
          yield* highStep(c, w, k, px[idx], pz[idx], dur, (idx & 1) === 0, wob);
          next[j] = idx + 1;
          if (j === faller && idx === fallAt && !fell) {
            fell = sitting = true;
            yield* sitDown(c, w, rng, k, flakes);
            sitting = false;
          }
        }
      };

    return act(
      (dt) => flakes.update(dt),
      function* (c: Ctx): Co {
        yield* wait(c, rng.range(0, 3));
        yield* all(lead(c), ...fol.map((_, j) => follow(j)(c)));
        yield* all(...kids.map((k) => relax(c, k.fig, 0.5)));
        for (const k of kids) {
          rest(k.fig);
          k.fig.group.rotation.z = 0;
          k.place();
        }
        if (c.self.ending) return;
        // Turn and look back along the long line of prints, then a little cheer.
        yield* all(...kids.map((k) => turnTo(c, k, px[0], pz[0], 0.9)));
        yield* idle(c, rng.range(1.5, 2.5));
        w.cue('finish', leader.x, leader.z);
        yield* all(...kids.map((k, i) => cheer(c, k, i * 0.2)));
        yield* idle(c, 0.8);
        // Wander off.
        const dest = kids.map(() => w.spot(2, rng));
        yield* all(...kids.map((k, i) => (dest[i] ? walk(c, k, dest[i]!.x, dest[i]!.z) : wait(c, 0))));
      },
    );
  },
};

// ---- 17. Kicking up snow ------------------------------------------------------------------------------------------------------------------

/** A kid wanders along, scuffing up little sprays, and now and then stops for a big kick. */
const snowKicker: ActivityDef = {
  id: 'snow-kicker',
  radius: 4.5,
  weight: 1.2,
  spawn(w, x, z, rng, home) {
    const k = mkKid(w, rng, x, z, home);
    const flakes = new Flakes(w, 24);
    return act(
      (dt) => flakes.update(dt),
      function* (c: Ctx): Co {
        let dist = 0;
        let side = 1;
        while (!c.self.ending) {
          const a = rng.range(0, TAU);
          const r = rng.range(1, 4);
          yield* walk(c, k, ringX(x, r, a), ringZ(z, r * 0.8, a), () => {
            dist += k.speed * c.dt;
            if (dist > 0.6) {
              dist = 0;
              side = -side;
              flakes.burst(k.x + k.hz * 0.2 * side, 0.1, k.z - k.hx * 0.2 * side, 2, 0.8, rng, k.hx, k.hz);
            }
          });
          // Big kick: swing a leg forward through the snow, spray flies ahead.
          for (let i = rng.int(1, 3); i > 0; i--) {
            let sprayed = false;
            yield* tween(c, 0.6, (u) => {
              stride(k.fig, 0);
              k.fig.legR.rotation.x = -1.3 * Math.sin(Math.min(1, u * 1.4) * PI * 0.8);
              k.fig.armL.rotation.x = 0.5 * Math.sin(u * PI);
              if (u > 0.45 && !sprayed) {
                sprayed = true;
                flakes.burst(k.x + k.hx * 0.5, 0.2, k.z + k.hz * 0.5, 9, 1.8, rng, k.hx * 1.2, k.hz * 1.2);
                w.sound('puff', k.x);
              }
            });
            rest(k.fig);
            yield* wait(c, rng.range(0.4, 1.0));
          }
          yield* idle(c, rng.range(0.5, 2));
        }
        rest(k.fig);
      },
    );
  },
};

// ---- 18. Sled ramp ----------------------------------------------------------------------------------------------------------------------------

/** A little stepped snow ramp: a sled picks up speed, hops off the end and lands with a puff. */
const sledRamp: ActivityDef = {
  id: 'sled-ramp',
  radius: 5,
  weight: 1.1,
  spawn(w, x, z, rng, home) {
    const H = 0.55;
    const len = 1.8;
    const x0 = x - 0.5; // ramp foot
    const x1 = x0 + len; // ramp top (the take-off lip)
    const g = new THREE.Group();
    for (let i = 0; i < 4; i++) box(len / 4, (H * (i + 1)) / 4, 1.1, SNOW, (i + 0.5) * (len / 4), 0, 0, g); // stairs read as a slope at this size
    w.scene.add(g);
    w.cam.place(g, x0, z);
    const rampY = (px: number, pz: number) => (Math.abs(pz - z) > 0.6 ? 0 : px < x0 ? 0 : px > x1 ? 0 : (H * (px - x0)) / len);
    const start = x - 4.4;
    const flakes = new Flakes(w, 14);
    const k = mkKid(w, rng, start - 1, z + 1.8, home);
    const tow = new Tow(w, makeSled(rng, false), start - 2, z, 2.0, rampY);
    return act(
      (dt) => flakes.update(dt),
      function* (c: Ctx): Co {
        yield* wait(c, rng.range(0, 2));
        while (!c.self.ending) {
          yield* walk(c, k, tow.x, tow.z);
          tow.rope.visible = false;
          sit(k, tow.obj);
          yield* wait(c, 0.8);
          const s0 = tow.x;
          w.sound('swish', s0);
          // 1: accelerate along the flat and up the ramp.
          yield* tween(c, 2.6, (u) => tow.put(lerp(s0, x1, Math.pow(u, 1.7)), z, 1, 0));
          // 2: airborne. Straight-line x, height = leftover ramp height + a hump; nose lifts then dips.
          const xl = x1 + 2.3;
          yield* tween(c, 0.8, (u) => tow.put(lerp(x1, xl, u), z, 1, 0, H * (1 - u) + Math.sin(u * PI) * 0.6, lerp(-0.3, 0.3, u)));
          w.sound('puff', xl);
          flakes.burst(xl, 0.2, z, 8, 1.6, rng, 1, 0);
          // 3: slide to a stop.
          yield* tween(c, 1.2, (u) => tow.put(lerp(xl, xl + 1.4, 1 - (1 - u) * (1 - u)), z, 1, 0));
          stand(w, k, tow.x + 0.5, tow.z + 0.8, -1, 0);
          // Wrapping up after the jump: the sled stays where it stopped, the rider stands by it.
          if (c.self.ending) break;
          tow.rope.visible = true;
          yield* wait(c, 1.0);
          // Walk back round the side of the ramp, towing the sled.
          yield* walkTow(c, k, tow, x, z + 1.9, null);
          yield* walkTow(c, k, tow, start, z, null);
          yield* walkTow(c, k, tow, start - 1.4, z, null);
        }
        tow.rope.visible = false;
        rest(k.fig);
      },
    );
  },
};

export const PLAY: ActivityDef[] = [
  snowman,
  fight,
  sledHill,
  angels,
  tag,
  flakeCatcher,
  fort,
  trackArt,
  bellySlide,
  fetchGame,
  toboggan,
  driftJump,
  skier,
  iceShuffle,
  giantBall,
  deepFollow,
  snowKicker,
  sledRamp,
];
