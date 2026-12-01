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
import { box, mesh } from '../../engine/kit';
import { makeFigure, makeDog, Walker, stride, arms, bend, arc, ball, Figure, FigureOpts } from '../../engine/actors';
import type { Activity, ActivityDef, Obstacle, World } from '../../engine/world';
import { makeSled } from './core';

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
  for (let e = 0; e < limit && k.update(c.dt); e += c.dt) {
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

// ---- Rolling balls (snowman, giant snowball) ------------------------------------------

/**
 * Push a ball from (sx, sz) to (tx, tz). It is a unit cube scaled to size s, so
 * "growing" is just scale: the longer it rolls, the more snow it picks up.
 * The wide track stamped behind it is what makes it look like it is rolling.
 */
function* roll(c: Ctx, w: World, k: Walker, b: THREE.Mesh, sx: number, sz: number, tx: number, tz: number, s0: number, s1: number, speed: number): Co {
  const dx = tx - sx;
  const dz = tz - sz;
  const d = Math.hypot(dx, dz) || 1;
  const nx = dx / d;
  const nz = dz / d;
  b.visible = true;
  b.scale.setScalar(s0);
  w.cam.place(b, sx, sz);
  yield* walk(c, k, sx - nx * 0.9, sz - nz * 0.9);
  let last = 0;
  yield* tween(c, d / speed, (u) => {
    const s = lerp(s0, s1, u);
    const bx = sx + dx * u;
    const bz = sz + dz * u;
    b.scale.setScalar(s);
    w.cam.place(b, bx, bz);
    w.stamp(bx, bz, 0.9, 2);
    k.x = bx - nx * (s / 2 + 0.3);
    k.z = bz - nz * (s / 2 + 0.3);
    k.hx = nx;
    k.hz = nz;
    k.place();
    bend(k.fig, 0.3 + 0.15 * u);
    stride(k.fig, Math.sin(u * d * 3.2) * 0.45);
    arms(k.fig, -1.2);
    const step = Math.floor(u * d * 1.1);
    if (step !== last) {
      last = step;
      w.sound('snow', k.x);
    }
  });
  rest(k.fig);
}

// ---- 1. Snowman -------------------------------------------------------------------------

/** 2-3 kids each roll a ball, one stacks them, decorates, everyone admires it. */
const snowman: ActivityDef = {
  id: 'snowman',
  radius: 5,
  weight: 1.6,
  spawn(w, x, z, rng, home) {
    const nk = rng.int(2, 3);
    const a0 = rng.range(0, TAU);
    const kids = Array.from({ length: nk }, (_, i) => mkKid(w, rng, ringX(x, 3.5, a0 + i * 2), ringZ(z, 3.5, a0 + i * 2), home));
    const f = rng.range(0.9, 1.15);
    const S = [1.0 * f, 0.75 * f, 0.55 * f]; // base, body, head
    const balls = S.map(() => {
      const b = box(1, 1, 1, SNOW);
      b.visible = false;
      w.scene.add(b);
      return b;
    });
    // Each ball starts on a ring and is pushed toward the centre (the base) or to
    // a spot next to it (body, head), from where it will be lifted onto the stack.
    const from = S.map((_, i) => ({ x: ringX(x, 4.1, a0 + i * 2.1), z: ringZ(z, 4.1, a0 + i * 2.1) }));
    const to = S.map((_, i) => (i === 0 ? { x, z } : { x: ringX(x, 1.6, a0 + i * 2.1), z: ringZ(z, 1.6, a0 + i * 2.1) }));
    // Decoration is built once, hidden, and revealed at the right moment.
    const deco = new THREE.Group();
    const face = new THREE.Group();
    const sticks = new THREE.Group();
    const hy = S[0] + S[1];
    deco.add(face, sticks);
    face.visible = sticks.visible = false;
    box(0.1, 0.1, 0.34, 0xe8873a, 0, hy + S[2] * 0.42, S[2] / 2 + 0.1, face); // carrot
    for (const sx of [-1, 1]) {
      box(0.09, 0.09, 0.05, 0x222228, sx * S[2] * 0.22, hy + S[2] * 0.62, S[2] / 2 + 0.02, face);
      const arm = box(0.9, 0.07, 0.07, 0x5a3a22, sx * (S[1] / 2 + 0.4), S[0] + S[1] * 0.55, 0, sticks);
      arm.rotation.z = sx * 0.5;
    }
    for (const by of [0.7, 0.4]) box(0.09, 0.09, 0.05, 0x222228, 0, S[0] + S[1] * by, S[1] / 2 + 0.02, face);
    if (rng.chance(0.5)) box(S[2] * 0.65, S[2] * 0.5, S[2] * 0.65, 0x2a2a30, 0, hy + S[2], 0, face);
    else box(S[2] * 1.05, 0.14, S[2] * 1.05, rng.pick([0xc2453f, 0x2f7f86, 0xd9a23a]), 0, hy + S[2] * 0.8, 0, face); // a scarf-hat band
    w.scene.add(deco);
    w.cam.place(deco, x, z);

    let rolled = 0;
    let built = false;
    // The builder lifts a finished ball onto the stack along a little arc.
    function* lift(c: Ctx, i: number, y: number): Co {
      const b = balls[i];
      const sx = to[i].x;
      const sz = to[i].z;
      yield* tween(c, 1.1, (u) => {
        w.cam.place(b, lerp(sx, x, sm(u)), lerp(sz, z, sm(u)), y * sm(u) + Math.sin(PI * u) * 0.7);
        arms(kids[0].fig, -1.5 - u);
        bend(kids[0].fig, 0.15);
      });
      w.sound('puff', x);
      rest(kids[0].fig);
      yield* wait(c, 0.5);
    }
    const script = (j: number) =>
      function* (c: Ctx): Co {
        const k = kids[j];
        for (let i = j; i < 3; i += nk) {
          yield* roll(c, w, k, balls[i], from[i].x, from[i].z, to[i].x, to[i].z, 0.4, S[i], rng.range(0.7, 1.0));
          rolled++;
          yield* wait(c, 0.4);
        }
        if (j === 0) {
          while (rolled < 3) yield;
          yield* walk(c, k, x + 0.2, z + 2.3);
          k.face(x, z);
          yield* lift(c, 1, S[0]);
          yield* lift(c, 2, S[0] + S[1]);
          yield* wait(c, 0.6);
          face.visible = true; // carrot nose, eyes, buttons
          w.sound('puff', x);
          yield* wait(c, 1.2);
          sticks.visible = true; // stick arms
          w.sound('puff', x);
          yield* wait(c, 1.0);
          built = true;
        } else while (!built) yield;
        // Stand back and admire: arms up briefly, then wander the ring slowly.
        // After a few rounds the story is over: everyone stands calmly and we are done.
        for (let round = rng.int(2, 3); round > 0 && !c.self.ending; round--) {
          const a = rng.range(0, TAU);
          yield* walk(c, k, ringX(x, rng.range(2.8, 3.8), a), ringZ(z, rng.range(2.8, 3.8), a));
          k.face(x, z);
          if (rng.chance(0.6)) {
            yield* tween(c, 1.6, (u) => {
              arms(k.fig, -2.7 * Math.sin(u * PI) ** 0.5);
              k.place(Math.abs(Math.sin(u * PI * 3)) * 0.12);
            });
            rest(k.fig);
          }
          yield* idle(c, rng.range(2, 6));
        }
      };
    return act(null, ...kids.map((_, j) => script(j)));
  },
};

// ---- 2. Snowball fight ----------------------------------------------------------------

/** Two small teams a few units apart, maybe behind a low wall; slow, soft lobs. */
const fight: ActivityDef = {
  id: 'snowball-fight',
  radius: 6,
  weight: 1.4,
  spawn(w, x, z, rng, home) {
    const gap = rng.range(3.0, 3.6);
    const walled = rng.chance(0.5) ? (rng.chance(0.5) ? 0 : 1) : -1; // which team has a wall
    const teams: Walker[][] = [[], []];
    const flakes = new Flakes(w, 16);
    for (let t = 0; t < 2; t++) {
      const side = t ? 1 : -1;
      const n = rng.int(1, 3);
      for (let i = 0; i < n; i++) teams[t].push(mkKid(w, rng, x + side * gap + rng.range(-0.4, 0.4), z + (i - (n - 1) / 2) * 1.5, home));
      if (walled === t) {
        // Wall just in front of the team: three lumps of slightly different height.
        for (let i = -1; i <= 1; i++) box(0.6, rng.range(0.42, 0.6), 1.05, SNOW, x + side * (gap - 1.4), 0, z + i * 1.05 + rng.range(-0.1, 0.1), w.scene);
      }
    }
    const player = (t: number, me: Walker) =>
      function* (c: Ctx): Co {
        const side = t ? 1 : -1;
        const sc = me.fig.group.scale.x;
        const b = ball(SNOW, 0.3);
        b.visible = false;
        w.scene.add(b);
        const a = new THREE.Vector3();
        const e = new THREE.Vector3();
        const out = new THREE.Vector3();
        yield* wait(c, rng.range(0, 3));
        // When wrapping up, the throw in flight lands and the kid simply stands.
        while (!c.self.ending) {
          // Shuffle to a spot in the team's zone (behind the wall if there is one).
          const bx = x + side * (gap + (walled === t ? 0.4 : 0)) + rng.range(-0.5, 0.5);
          yield* walk(c, me, bx, z + rng.range(-2.2, 2.2));
          const foe = rng.pick(teams[1 - t]);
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
          yield* tween(c, rng.range(0.9, 1.3), (u) => {
            arc(a, e, h, u, out);
            w.cam.place(b, out.x, out.z, out.y);
            arms(me.fig, 0, lerp(-2.8, -0.3, Math.min(1, u * 5))); // throw
          });
          b.visible = false;
          w.sound('puff', tx);
          w.stamp(tx, tz, 0.7, 1);
          flakes.burst(tx, 0.2, tz, 5, 1.2, rng);
          rest(me.fig);
          yield* idle(c, rng.range(1, 3.5));
        }
      };
    const scripts: Array<(c: Ctx) => Co> = [];
    teams.forEach((tm, t) => tm.forEach((k) => scripts.push(player(t, k))));
    return act((dt) => flakes.update(dt), ...scripts);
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
    const rider = (j: number) =>
      function* (c: Ctx): Co {
        const lz = z + (n === 1 ? rng.range(-0.8, 0.8) : j ? 1.0 : -0.9);
        const k = mkKid(w, rng, start - 1, lz, home);
        const tow = new Tow(w, makeSled(rng, false), start - 2, lz, 2.0, hillY);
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
          stand(w, k, tow.x + 0.5, tow.z + 0.7, -1, 0);
          // Wrapping up after the run: the sled stays at the bottom, the rider stands by it.
          if (c.self.ending) break;
          tow.rope.visible = true;
          yield* wait(c, 1.2);
          // Back round the foot of the hill, then to the start.
          yield* walkTow(c, k, tow, x + 0.5, z + R + 1.2, hillY);
          yield* walkTow(c, k, tow, start, lz, hillY);
        }
        tow.rope.visible = false;
        rest(k.fig);
      };
    return act(null, ...Array.from({ length: n }, (_, j) => rider(j)));
  },
};

// ---- 4. Snow angels ---------------------------------------------------------------------

/** Lie back, sweep arms and legs (stamping the fan as they go), get up, move on. */
const angels: ActivityDef = {
  id: 'snow-angels',
  radius: 4,
  weight: 1.2,
  spawn(w, x, z, rng, home) {
    const n = rng.int(1, 2);
    const kid = (j: number) =>
      function* (c: Ctx): Co {
        const k = mkKid(w, rng, ringX(x, 2, j * PI), ringZ(z, 2, j * PI), home);
        const sc = k.fig.group.scale.x;
        const len = 2.1 * sc;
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
              yield* wait(c, rng.range(1, 4));
            }
            const q = w.spot(2.5, rng);
            if (q) (px = q.x), (pz = q.z);
          }
          first = false;
          yield* walk(c, k, px, pz + len / 2);
          k.hx = 0;
          k.hz = 1;
          k.place();
          // Fall back: tilt about the feet (the figure's pivot) to lie face-up, head toward -z.
          yield* tween(c, 0.7, (u) => {
            k.fig.group.rotation.x = -sm(u) * (PI / 2);
            k.place(0.2 * sc * sm(u));
            k.fig.group.rotation.x = -sm(u) * (PI / 2);
            if (u > 0.9) arms(k.fig, 0);
          });
          w.sound('puff', k.x);
          // Sweep: arm angle a (0 = at the side, ~2.7 = over the head), legs spread opposite.
          const shoulderZ = pz + len / 2 - len * 0.62;
          yield* tween(c, rng.range(3, 4), (u) => {
            const s = 0.5 - 0.5 * Math.cos(u * TAU * 2.5); // 0..1..0..
            const arm = 0.25 + s * 2.4;
            k.fig.armR.rotation.z = arm;
            k.fig.armL.rotation.z = -arm;
            k.fig.legR.rotation.z = 0.05 + s * 0.45;
            k.fig.legL.rotation.z = -0.05 - s * 0.45;
            // Stamp along both arms and legs: the swept fan is the angel's wings.
            // Deep, wide presses (radius 1 texel = a 3-texel brush) so the angel reads clearly.
            for (let l = 0.3; l < 1.05; l += 0.12) {
              w.stamp(px + Math.sin(arm) * l, shoulderZ + Math.cos(arm) * l, 1, 1);
              w.stamp(px - Math.sin(arm) * l, shoulderZ + Math.cos(arm) * l, 1, 1);
              w.stamp(px + Math.sin(0.05 + s * 0.45) * l, pz + len / 2 - 0.1 + l * 0.8, 1, 1);
              w.stamp(px - Math.sin(0.05 + s * 0.45) * l, pz + len / 2 - 0.1 + l * 0.8, 1, 1);
            }
            for (let l = 0; l < len; l += 0.15) w.stamp(px, pz + len / 2 - l, 1, 2);
            w.stamp(px, pz + len / 2 - len - 0.15, 1, 2); // the head
          });
          yield* wait(c, 0.8);
          yield* tween(c, 0.7, (u) => {
            k.fig.group.rotation.x = -(1 - sm(u)) * (PI / 2);
            k.place(0.2 * sc * (1 - sm(u)));
            k.fig.group.rotation.x = -(1 - sm(u)) * (PI / 2);
          });
          rest(k.fig);
          yield* idle(c, rng.range(1, 3));
        }
      };
    return act(null, ...Array.from({ length: n }, (_, j) => kid(j)));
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
          ch.place();
          if (freeze <= 0) rest(ch.fig);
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

/** Arms out, head tipped back, turning slowly on the spot; now and then a few steps. */
const flakeCatcher: ActivityDef = {
  id: 'catch-flakes',
  radius: 2.5,
  weight: 1.1,
  spawn(w, x, z, rng, home) {
    const n = rng.int(1, 2);
    const kid = (j: number) =>
      function* (c: Ctx): Co {
        const k = mkKid(w, rng, x + j * 1.6 - 0.8, z, home);
        let ang = rng.range(0, TAU);
        const spin = rng.range(0.25, 0.5) * (rng.chance(0.5) ? 1 : -1);
        // A few spins (cut short when asked to wrap up), then lower the arms and stand.
        for (let rounds = rng.int(2, 3); rounds > 0 && !c.self.ending; rounds--) {
          const dur = rng.range(10, 20);
          for (let e = 0; e < dur && !c.self.ending; e += c.dt) {
            ang += spin * c.dt;
            k.hx = Math.sin(ang);
            k.hz = Math.cos(ang);
            k.place();
            bend(k.fig, -0.28); // lean back
            const sway = Math.sin(c.t * 1.3 + j) * 0.12;
            k.fig.armL.rotation.z = -(1.15 + sway);
            k.fig.armR.rotation.z = 1.15 - sway;
            k.fig.armL.rotation.x = k.fig.armR.rotation.x = -0.2;
            k.fig.group.rotation.z = Math.sin(c.t * 0.9 + j * 2) * 0.04;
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
    let next = 0;
    let placed = 0;
    const nk = rng.int(2, 3);
    const builder = () =>
      function* (c: Ctx): Co {
        const k = mkKid(w, rng, px + rng.range(-1, 1), pz + rng.range(1, 2), home);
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
          yield* idle(c, rng.range(1, 4));
        }
        rest(k.fig);
      };
    return act(null, ...Array.from({ length: nk }, builder));
  },
};

// ---- 8. Track art ---------------------------------------------------------------------------------------

type Pt = { x: number; z: number };
/** Each shape is a list of strokes; the kid walks each stroke, jumping between them without prints. */
const SHAPES: Record<string, (s: number) => Pt[][]> = {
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
    const strokes = SHAPES[kind](s);
    const k = mkKid(w, rng, x, z + s + 1.5, home);
    k.speed = rng.range(1.4, 1.9);
    return act(null, function* (c: Ctx): Co {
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
      yield* tween(c, 1.6, (u) => arms(k.fig, -2.6 * Math.sin(u * PI)));
      rest(k.fig);
      // Admire it a while, maybe walk round to see it from another side; then the picture is done.
      for (let looks = rng.int(1, 2); looks > 0 && !c.self.ending; looks--) {
        yield* idle(c, rng.range(3, 8));
        if (c.self.ending) break;
        k.o.prints = 0;
        const a = rng.range(0, TAU);
        yield* walk(c, k, ringX(x, rng.range(s + 1, 4.5), a), ringZ(z, rng.range(s + 1, 4.5), a));
        k.face(x, z);
      }
      yield* idle(c, rng.range(1, 3));
      rest(k.fig);
    });
  },
};

// ---- 9. Belly slide --------------------------------------------------------------------------------------

/** Run, flop face-down, slide with arms forward, get up, brush off, go again. */
const bellySlide: ActivityDef = {
  id: 'belly-slide',
  radius: 5,
  weight: 1.1,
  spawn(w, x, z, rng, home) {
    const n = rng.int(1, 2);
    const kid = (j: number) =>
      function* (c: Ctx): Co {
        const k = mkKid(w, rng, x, z + 2, home);
        const sc = k.fig.group.scale.x;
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
          // Flop: rotate +90 degrees about x (the feet) so the figure lies on its front, head forward.
          const fx = k.x;
          const fz = k.z;
          const dist = rng.range(2.4, 3.4);
          w.sound('swish', fx);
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
          yield* wait(c, 0.9);
          yield* tween(c, 0.6, (u) => {
            k.place(0.17 * sc * (1 - u));
            k.fig.group.rotation.x = (1 - sm(u)) * (PI / 2);
            arms(k.fig, -3 * (1 - u));
          });
          rest(k.fig);
          yield* idle(c, rng.range(1, 2.5));
        }
        k.speed = walkSpeed;
      };
    return act(null, ...Array.from({ length: n }, (_, j) => kid(j)));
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
  spawn(w, x, z, rng, home) {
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
    const lead = new Walker(w, makeFigure(rng), x + 3, z, { speed: rng.range(1.3, 1.7), sfx: 'snow', home });
    const tow = new Tow(w, sled, x + 3 - 2.4 - L / 2, z, L / 2 + 1.3);
    const rx = rng.range(3.2, 3.9);
    const rz = rng.range(2.2, 2.8);
    const dir = rng.chance(0.5) ? 1 : -1;
    let u = 0;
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
          u += 0.35 * dir;
          lead.goTo(x + Math.cos(u) * rx, z + Math.sin(u) * rz);
          if (rng.chance(0.04)) pause = rng.range(2, 4);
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
    const kid = (j: number) =>
      function* (c: Ctx): Co {
        const home0 = base + (j * TAU) / n;
        const k = mkKid(w, rng, ringX(x, 3.6, home0), ringZ(z, 3.6, home0), home);
        const sc = k.fig.group.scale.x;
        const walkSpeed = k.speed;
        while (!c.self.ending) {
          k.face(x, z);
          while (turn !== j && !c.self.ending) yield; // waiting in the queue, watching
          if (c.self.ending) break;
          const a = rng.range(0, TAU);
          k.speed = walkSpeed;
          yield* walk(c, k, ringX(x, 3.6, a), ringZ(z, 3.6, a));
          k.face(x, z);
          yield* wait(c, 0.4);
          k.speed = 3.0;
          yield* walk(c, k, ringX(x, 1.7, a), ringZ(z, 1.7, a)); // run up
          const x0 = k.x;
          const z0 = k.z;
          const lx = ringX(x, 0.15, a);
          const lz = ringZ(z, 0.15, a);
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
          turn = (j + 1) % n; // next kid can go now
          yield* wait(c, rng.range(1, 2));
          yield* tween(c, 0.6, (u) => {
            k.place(top * 0.6 + u * top * 0.4);
            k.fig.group.rotation.x = 0.9 * (1 - u);
          });
          k.x = ringX(x, 1.3, a);
          k.z = ringZ(z, 1.3, a);
          k.speed = walkSpeed;
          rest(k.fig);
          k.place();
          void sc;
          yield* wait(c, 0.3);
          yield* walk(c, k, ringX(x, 3.6, home0), ringZ(z, 3.6, home0));
        }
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
  spawn(w, x, z, rng) {
    const fig = makeFigure(rng, { hatStyle: rng.pick(['beanie', 'bobble']) });
    w.scene.add(fig.group);
    const skiCol = rng.pick([0xc2453f, 0x2f7f86, 0x35477d, 0xd9a23a]);
    // Skis hang off the group (not the legs) so they stay flat and slide fore/aft.
    const skiL = box(0.12, 0.05, 2.3, skiCol, -0.2, 0, 0.1, fig.group);
    const skiR = box(0.12, 0.05, 2.3, skiCol, 0.2, 0, 0.1, fig.group);
    // Poles are children of the arm pivots, so they swing with the arms.
    box(0.04, 1.4, 0.04, 0x3a3a44, 0, -1.55, 0.05, fig.armL);
    box(0.04, 1.4, 0.04, 0x3a3a44, 0, -1.55, 0.05, fig.armR);
    const rx = rng.range(3.4, 4.0);
    const rz = rng.range(2.0, 2.6);
    const eight = rng.chance(0.4);
    const path = (u: number): Pt => (eight ? { x: Math.sin(u) * rx, z: Math.sin(2 * u) * rz * 0.8 } : { x: Math.cos(u) * rx, z: Math.sin(u) * rz });
    const spd = rng.range(0.42, 0.55) * (rng.chance(0.5) ? 1 : -1);
    let u = rng.range(0, TAU);
    let phase = 0;
    let swish = 0;
    let slow = 1; // 1 = full stride; eased to 0 when wrapping up so the skier glides to a stop
    const self: Activity = {
      update(dt) {
        if (self.done) return;
        if (self.ending) slow = Math.max(0, slow - dt / 3);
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
    const sx = ringX(x, -4.2, a);
    const sz = ringZ(z, -4.2, a) * 1;
    const tx = ringX(x, 2.0, a);
    const tz = ringZ(z, 2.0, a);
    const k = mkKid(w, rng, sx - 1, sz, home);
    const b = box(1, 1, 1, SNOW);
    b.visible = false;
    w.scene.add(b);
    const big = rng.range(2.1, 2.5);
    return act(null, function* (c: Ctx): Co {
      yield* wait(c, rng.range(0, 3));
      yield* roll(c, w, k, b, sx, sz, tx, tz, 0.5, big, rng.range(0.55, 0.75));
      w.sound('puff', tx);
      // Too big to push any further: step back, look up, hands on head, then wander off.
      k.speed = 1.5;
      k.face(tx, tz);
      yield* walk(c, k, ringX(tx, -(big / 2 + 1.0), a), ringZ(tz, -(big / 2 + 1.0), a));
      k.face(tx, tz);
      yield* tween(c, 2.0, (u) => {
        bend(k.fig, -0.2 * Math.sin(u * PI));
        arms(k.fig, -2.4 * Math.sin(Math.min(1, u * 2) * PI * 0.5));
      });
      rest(k.fig);
      // Shrug, wander off once or twice, and that is the story: the ball stays.
      for (let r = rng.int(1, 2); r > 0 && !c.self.ending; r--) {
        yield* idle(c, rng.range(3, 7));
        if (c.self.ending) break;
        const q = rng.range(0, TAU);
        yield* walk(c, k, ringX(x, rng.range(1, 4.2), q), ringZ(z, rng.range(1, 3.8), q));
      }
      rest(k.fig);
    });
  },
};

// ---- 16. Hopscotch ----------------------------------------------------------------------------------------------------------------------

/** A hopscotch grid scratched in the snow; a kid hops the squares up and back. */
const hopscotch: ActivityDef = {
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
  hopscotch,
  snowKicker,
  sledRamp,
];
