// Animals along the road and in the fields, each with its own small story:
// - deer step out of the trees to graze at the edge, lift their heads at the
//   car, and bound away into the wood, white tails up (or stand and watch);
// - rabbits nibble on the verge and dart off in zigzags;
// - a fox trots across a field at dawn or dusk, stops to look, trots on;
// - ducks paddle in a line (sometimes a pair flies in and lands), herons stand
//   in the shallows and lift off slowly as the car comes by; egrets wade in the
//   paddies; crows walk the winter stubble and flap a little further off;
// - butterflies over summer flowers; fireflies blinking in the summer dusk;
// - a roadrunner sprints along the verge and cuts off into the brush;
// - marmots sit up on the mountain rocks, then dive for their burrows.
// Every one comes from somewhere (out of the trees, the grass, the far field)
// and goes somewhere (back in, away, or left behind the car) and is then dropped.
//
// Deer, foxes, rabbits and marmots are lit 3D animals (beast-*.ts) that face and
// step the way they go, graze, look round at the car and flag their tails; the
// birds (crows, ducks, herons, egrets, the roadrunner) are small 3D birds
// (bird-mesh.ts) that walk on their own legs, float and dabble, and beat away.
// Butterflies are still painted sprites, at their size they read as they are.
import { RNG, clamp } from '../../engine/rng';
import type { WildGL } from './wildlife-gl';
import { QF, RF, GF, DF, Cell } from './wildlife-paint';
import { rest, flying } from './bird-mesh';
import { Group, Wild, Creature, flat, sideDir, surfaceY, TAU } from './wildlife-lib';
import { WATER } from './route';
import { ripples } from './wildlife-ripple';
import { Beast } from './beast-pose';
import { SPECS } from './beast-geo';
import { BREED_ROW } from './beast-mesh';
import * as THREE from 'three';

type St = 'hidden' | 'enter' | 'idle' | 'alert' | 'flee' | 'walk' | 'fly' | 'gone';

interface Mob {
  kind: string;
  x: number;
  y: number;
  z: number;
  /** Heading (world radians) and speed. */
  h: number;
  v: number;
  st: St;
  timer: number;
  /** Frame clock (metres walked, or seconds). */
  clk: number;
  frame: number;
  size: number;
  /** Road position it belongs to (for leaving it behind). */
  s: number;
  tx: number;
  tz: number;
  vy: number;
  /** Seconds since the ground under it was last asked. */
  gt: number;
  /** The ground under it, last asked (never below `floor`). */
  gy: number;
  floor: number;
  rng: RNG;
  c: Creature;
  /** Drawn in 3D: its pose (beast-pose.ts), species and breed. */
  b: Beast | null;
  sp: string;
  breed: number;
  /** A heron's neck, eased: folded into its S (0..1), stretched out (0..1), the head down. */
  tk: number;
  nk: number;
  hp: number;
}

/** The kinds drawn as 3D animals: species and breed (the rest are sprites). */
const BEAST_OF: Record<string, [string, string]> = { doe: ['deer', 'doe'], stag: ['stag', 'stag'], fox: ['fox', 'fox'], rabbit: ['rabbit', 'rabbit'], marmot: ['marmot', 'marmot'] };
const eye = new THREE.Vector3();

/** A group of ground animals of one kind; the behaviour is per kind. */
export class Critters implements Group {
  readonly mobs: Mob[] = [];

  constructor(
    private w: Wild,
    readonly kind: string,
    private brain: (m: Mob, dt: number, w: Wild, g: Critters) => void,
  ) {}

  add(gl: WildGL, kind: string, x: number, z: number, rng: RNG, size = 1, floor = -Infinity): Mob {
    const y = Math.max(surfaceY(this.w, x, z), floor);
    const q = this.w.c.route.near(x, z);
    const m: Mob = { kind, x, y, z, h: rng.next() * TAU, v: 0, st: 'idle', timer: rng.range(1, 5), clk: rng.next() * 10, frame: 0, size, s: q.s, tx: x, tz: z, vy: 0, gt: 0, gy: y, floor, rng: rng.fork(), c: { kind: KIND_NAME[kind] ?? kind, x, y, z, state: 'idle', size: SIZE[kind] ?? 0.5 }, b: null, sp: '', breed: 0, tk: 0.5, nk: 0, hp: 0 };
    const bo = BEAST_OF[kind];
    if (bo) {
      m.sp = bo[0];
      m.breed = BREED_ROW[bo[1]];
      m.b = new Beast(SPECS[bo[0]], m.rng.next());
      m.b.scale = size;
    }
    this.mobs.push(m);
    return m;
  }

  update(dt: number, w: Wild): boolean {
    let live = 0;
    // The child's eye (world), for the animals that look at the car.
    const e = w.c.car.camera.matrixWorld.elements;
    eye.set(e[12], e[13], e[14]).sub(w.origin);
    for (const m of this.mobs) {
      if (m.st === 'gone') continue;
      this.brain(m, dt, w, this);
      if ((m.st as St) === 'gone') continue;
      // Left behind: done.
      if (m.s < w.car.s - 50 || flat(w, m.x, m.z) > 420) {
        m.st = 'gone';
        continue;
      }
      live++;
      m.c.x = m.x;
      m.c.y = m.y;
      m.c.z = m.z;
      m.c.state = m.st;
      if (m.b && m.st !== 'hidden') this.pose(m, dt, w);
    }
    return live > 0;
  }

  /** What the 3D animal is doing, from its state and frame (the brains pick sprite frames). */
  private pose(m: Mob, dt: number, w: Wild): void {
    const b = m.b!;
    b.x = m.x;
    b.y = m.y;
    b.z = m.z;
    b.heading = m.h;
    const st = m.st;
    const kind = m.kind;
    b.look = null;
    b.alert = 0;
    b.flag = 0;
    b.graze = 0;
    b.sit = 0;
    if (kind === 'doe' || kind === 'stag') {
      b.graze = st === 'idle' || (st === 'walk' && m.frame === QF.graze) ? (m.frame === QF.graze ? 1 : 0) : 0;
      if (st === 'alert' || (st === 'walk' && m.frame === QF.alert)) {
        b.look = eye;
        b.alert = 1;
      }
      if (st === 'idle' && m.frame === QF.stand) b.look = eye;
      if (st === 'flee') {
        b.flag = 1;
        b.alert = -1;
      }
    } else if (kind === 'fox') {
      if (st === 'alert') {
        b.look = eye;
        b.alert = 1;
      }
    } else if (kind === 'rabbit') {
      if (st === 'idle' || st === 'alert') {
        b.graze = m.frame === RF.nibble ? 1 : 0;
        b.sit = m.frame === RF.sit ? 0.35 : m.frame === RF.alert ? 0.8 : 0;
        if (m.frame === RF.alert) {
          b.look = eye;
          b.alert = 1;
        }
      }
      if (st === 'flee') b.alert = -1;
    } else if (kind === 'marmot') {
      if (st === 'idle') {
        b.sit = m.frame === 0 ? 1.45 : 0;
        b.graze = m.frame === 1 ? 1 : 0;
        if (m.frame === 0) b.look = eye;
      }
    }
    const R = w.c.route;
    b.update(dt, (x, z) => Math.max(surfaceY(w, x, z), m.floor), 0.25);
  }

  draw(gl: WildGL, w: Wild): void {
    for (const m of this.mobs) {
      if (m.st === 'gone' || m.st === 'hidden') continue;
      if (m.b) {
        gl.beasts.get(m.sp)?.add(m.b, m.breed, m.b.seed);
        continue;
      }
      birdPose(gl, m, w);
    }
  }

  each(f: (c: Creature) => void): void {
    for (const m of this.mobs) if (m.st !== 'gone' && m.st !== 'hidden') f(m.c);
  }
}

const KIND_NAME: Record<string, string> = { doe: 'deer', stag: 'deer', mallard: 'duck', hen: 'duck' };
const SIZE: Record<string, number> = { doe: 1.6, stag: 1.8, fox: 0.9, rabbit: 0.4, marmot: 0.5, roadrunner: 0.5, mallard: 0.5, hen: 0.5, heron: 1.2, egret: 1, crow: 0.45 };

// ---- The birds on the ground and the water (3D: bird-mesh.ts) ----------------------------------

/** A ground bird drawn from what it's doing: the brains set its state and frame. */
function birdPose(gl: WildGL, m: Mob, w: Wild): void {
  const B = gl.birds;
  const own = m.size * 7.13 + m.s * 0.37;
  const k = m.kind;
  // (By its state: a crow keeps its last wingbeat frame a moment after it lands.)
  const flyingNow = m.st === 'fly';
  if (k === 'mallard' || k === 'hen') {
    if (flyingNow) {
      // Coming in: quick beats, the neck out; gliding the last of it, feet forward for the water.
      const glide = m.frame === DF.glide;
      const p = flying(w.t * 4.5 + own, 0.85, glide ? 1 : 0);
      p.pitch = 0.95;
      if (glide) p.legs = 0.6;
      B.add(k, m.x, m.y, m.z, m.h, glide ? 0.25 : 0, 0, m.size, p, 0, 10);
      return;
    }
    // Afloat, low in the water: paddling along (a little bob, the tail wagging, the feet kicking
    // under it), or up-ending to dabble.
    const p = rest();
    const stroke = Math.sin(w.t * 9 + m.size * 40);
    p.legs = 0.45;
    p.swing = stroke * 0.7;
    p.tail = -0.2 + Math.sin(w.t * 3 + own) * 0.08;
    // (Less what the half-lowered legs lift it by: bird-mesh places a bird by its feet as its legs come down.)
    let y = WATER + 0.06 - 0.05 * m.size + Math.sin(w.t * 2.2 + own) * 0.008 + stroke * 0.004;
    let pitch = Math.sin(w.t * 1.7 + own) * 0.04;
    if (m.frame === DF.dabble) {
      pitch = -1.25;
      y = WATER + 0.05;
      p.pitch = 0.5;
      // (Tail up, the feet paddling in the air to keep it there.)
      p.legs = 0;
      p.swing = 0;
    } else if (m.frame === DF.bob) p.pitch = 0.25;
    B.add(k, m.x, y, m.z, m.h, pitch, 0, m.size, p, 0, 10);
    return;
  }
  if (k === 'heron' || k === 'egret') {
    // The neck: folded into its S hunched at rest and in flight; drawn up tall when alert; stretched
    // out low and forward stalking through the shallows; right out and down for the strike.
    const peck = m.frame === GF.peck && m.st !== 'fly';
    const wantT = m.st === 'fly' ? 1 : m.st === 'alert' || m.st === 'walk' || peck ? 0 : 0.55;
    const wantN = peck ? 1 : m.st === 'walk' ? 0.55 : m.st === 'alert' ? 0.35 : 0;
    const wantP = peck ? 1.0 : m.st === 'walk' ? 0.4 : 0;
    const e = Math.min(1, w.dt * 3);
    m.tk += (wantT - m.tk) * (m.st === 'fly' ? Math.min(1, w.dt * 1.2) : e);
    m.nk += (wantN - m.nk) * e;
    m.hp += (wantP - m.hp) * e;
    if (m.st === 'fly') {
      // Slow, deep beats; the neck drawn back into its S, the legs trailing.
      // (Broad wings deeply bowed, the hands curved down at the bottom of each slow stroke.)
      const p = flying(m.clk * 0.16 + own, 0.85);
      p.bend += 0.28;
      p.tuck = m.tk;
      p.neck = m.nk;
      p.pitch = m.hp;
      B.add(k, m.x, m.y, m.z, m.h, 0.08, 0, m.size, p, 0, 10);
      return;
    }
    const p = rest();
    p.tail = -0.1;
    p.tuck = m.tk;
    p.neck = m.nk;
    p.pitch = m.hp;
    if (m.st === 'walk') p.swing = Math.sin((m.clk / 0.7) * Math.PI * 2) * 0.45;
    // (Stalking, the body leans forward over the stretched neck.)
    B.add(k, m.x, m.y, m.z, m.h, 0.35 - m.nk * 0.35, 0, m.size, p, 0, 10);
    return;
  }
  if (k === 'roadrunner') {
    const p = rest();
    if (m.st === 'walk' || m.st === 'flee') {
      // Running: long strides measured on the ground, leaning into it, the tail out level.
      p.swing = Math.sin((m.clk / 0.55) * Math.PI * 2) * 0.95;
      p.tail = 0.05;
      p.pitch = -0.3;
      B.add(k, m.x, m.y, m.z, m.h, -0.3, 0, m.size, p, 0, 10);
    } else {
      // Stopped dead: the tail cocked up, the head up and round.
      p.tail = 0.7;
      p.yaw = Math.sin(w.t * 1.1 + own) * 0.6;
      B.add(k, m.x, m.y, m.z, m.h, 0.15, 0, m.size, p, 0, 10);
    }
    return;
  }
  // A crow: walks (legs measured on the ground), pecks, flaps up and a little further off.
  if (flyingNow) {
    const p = flying(w.t * 3.6 + own, 0.95);
    const left = Math.hypot(m.tx - m.x, m.tz - m.z);
    if (left < 2.5) {
      p.legs = 1;
      p.tail = -0.3;
    }
    B.add(k, m.x, m.y, m.z, m.h, left < 2.5 ? 0.35 : 0, 0, m.size, p, 0, 10);
    return;
  }
  const p = rest();
  p.tail = -0.1;
  let pitch = 0.15;
  if (m.frame === GF.peck) {
    p.pitch = 1.0;
    pitch = -0.2;
  }
  if (m.st === 'walk') {
    // A crow walks: a long stride, the head nodding forward with each step.
    const ph = (m.clk / 0.24) * Math.PI * 2;
    p.swing = Math.sin(ph) * 0.5;
    p.pitch = 0.15 + Math.abs(Math.sin(ph)) * 0.25;
  }
  B.add(k, m.x, m.y, m.z, m.h, pitch, 0, m.size, p, 0, 10);
}

// ---- Moving about ----------------------------------------------------------------------------

/** Step toward (tx, tz) at speed v (feet on the ground unless `air`). Returns true on arrival. */
function stepTo(m: Mob, dt: number, w: Wild, air = false): boolean {
  const dx = m.tx - m.x;
  const dz = m.tz - m.z;
  const dd = Math.hypot(dx, dz);
  const st = Math.min(dd, m.v * dt);
  if (dd > 1e-3) {
    m.h = Math.atan2(dz, dx);
    m.x += (dx / dd) * st;
    m.z += (dz / dd) * st;
    m.clk += st;
  }
  if ((m.gt -= dt) <= 0) {
    m.gt = 0.2;
    m.gy = Math.max(surfaceY(w, m.x, m.z), m.floor);
  }
  if (!air) m.y += (m.gy - m.y) * Math.min(1, dt * 8);
  return dd - st < 0.05;
}

/** Ahead of the car and within r metres (flat). */
const carNear = (m: Mob, w: Wild, r: number) => flat(w, m.x, m.z) < r && w.car.speed > 2;

/** A point away from the road from (x, z): +d by `far`, a little along. */
function away(w: Wild, m: Mob, far: number, along: number): void {
  const sd = sideDir(w, m.s);
  m.tx = m.x + sd.rx * far + sd.fx * along;
  m.tz = m.z + sd.rz * far + sd.fz * along;
}

// ---- Deer -----------------------------------------------------------------------------------

export function deerBrain(m: Mob, dt: number, w: Wild): void {
  const r = m.rng;
  switch (m.st) {
    case 'hidden':
      // In the trees until the car is near enough to see them come out.
      if (flat(w, m.x, m.z) < m.timer) {
        m.st = 'enter';
        m.clk = 0;
      }
      return;
    case 'enter':
      // Stepping out of the trees.
      m.v = 1.3;
      m.frame = QF.walk + (Math.floor(m.clk / 0.45) % 4);
      if (stepTo(m, dt, w)) {
        m.st = 'idle';
        m.timer = r.range(2, 8);
      }
      if (carNear(m, w, 60)) {
        m.st = 'alert';
        m.timer = r.range(0.6, 2);
      }
      return;
    case 'idle':
      m.frame = (m.timer % 6) < 4.2 ? QF.graze : QF.stand;
      if ((m.timer -= dt) <= 0) m.timer = r.range(3, 9);
      if (carNear(m, w, r.range(48, 70))) {
        m.st = 'alert';
        m.timer = r.range(0.6, 2.4);
      }
      return;
    case 'alert':
      m.frame = QF.alert;
      // Face the car.
      if ((m.timer -= dt) <= 0) {
        if (r.chance(0.7)) {
          m.st = 'flee';
          m.v = r.range(6.5, 9);
          away(w, m, r.range(30, 45), r.range(-10, 25));
        } else {
          m.st = 'walk';
          m.timer = 99;
          m.v = 0;
        }
      }
      return;
    case 'flee':
      m.frame = QF.bound + (Math.floor(m.clk / 1.1) % 4);
      if (stepTo(m, dt, w)) m.st = 'gone';
      return;
    case 'walk':
      // Stayed to watch: head up, then back to grazing once it's gone by.
      m.frame = QF.alert;
      if (!carNear(m, w, 40)) m.frame = QF.graze;
      return;
  }
}

// ---- Rabbits ---------------------------------------------------------------------------------

export function rabbitBrain(m: Mob, dt: number, w: Wild): void {
  const r = m.rng;
  switch (m.st) {
    case 'idle':
      // Nibble, sit up, nibble; a hop now and then.
      if ((m.timer -= dt) <= 0) {
        m.frame = r.chance(0.6) ? RF.nibble : r.chance(0.6) ? RF.sit : RF.alert;
        m.timer = r.range(0.6, 3);
        if (r.chance(0.15)) {
          m.st = 'walk';
          m.v = 2.5;
          m.tx = m.x + r.range(-2, 2);
          m.tz = m.z + r.range(-2, 2);
        }
      }
      if (carNear(m, w, r.range(24, 36))) {
        m.st = 'alert';
        m.frame = RF.alert;
        m.timer = r.range(0.1, 0.5);
      }
      return;
    case 'walk':
      m.frame = RF.hop + (Math.floor(m.clk / 0.35) % 3);
      if (stepTo(m, dt, w)) m.st = 'idle';
      return;
    case 'alert':
      if ((m.timer -= dt) <= 0) {
        m.st = 'flee';
        m.v = r.range(6, 8);
        away(w, m, r.range(5, 9), r.range(-6, 6));
        m.timer = r.int(2, 4);
      }
      return;
    case 'flee':
      // Zigzags away, then gone into the long grass.
      m.frame = RF.hop + (Math.floor(m.clk / 0.5) % 3);
      if (stepTo(m, dt, w)) {
        if (--m.timer <= 0) m.st = 'gone';
        else away(w, m, r.range(4, 8), r.range(-7, 7));
      }
      return;
  }
}

// ---- A fox -----------------------------------------------------------------------------------

export function foxBrain(m: Mob, dt: number, w: Wild): void {
  const r = m.rng;
  switch (m.st) {
    case 'walk':
      m.frame = QF.walk + (Math.floor(m.clk / 0.32) % 4);
      if (m.v > 3) m.frame = QF.bound + (Math.floor(m.clk / 0.5) % 4);
      if (stepTo(m, dt, w)) m.st = 'gone';
      // Stops once to look at the car, then trots on (quicker if it's close).
      if (m.timer > 0 && carNear(m, w, 70)) {
        m.st = 'alert';
        m.timer = -r.range(1.5, 3.5);
      }
      return;
    case 'alert':
      m.frame = QF.alert;
      if ((m.timer += dt) >= 0) {
        m.st = 'walk';
        m.timer = 0;
        m.v = carNear(m, w, 35) ? 5 : 2.6;
      }
      return;
  }
}

// ---- Roadrunner ---------------------------------------------------------------------------

export function roadrunnerBrain(m: Mob, dt: number, w: Wild): void {
  const r = m.rng;
  switch (m.st) {
    case 'idle':
      m.frame = 0;
      if ((m.timer -= dt) <= 0 || carNear(m, w, 45)) {
        m.st = 'walk';
        m.v = r.range(6, 8);
        const sd = sideDir(w, m.s);
        const run = r.range(14, 30);
        m.tx = m.x + sd.fx * run;
        m.tz = m.z + sd.fz * run;
        m.timer = r.int(1, 3);
      }
      return;
    case 'walk':
      m.frame = 1 + (Math.floor(m.clk / 0.28) % 4);
      if (stepTo(m, dt, w)) {
        if (--m.timer <= 0) {
          m.st = 'flee';
          m.v = 7;
          away(w, m, r.range(25, 40), r.range(0, 10));
        } else {
          m.st = 'alert';
          m.vy = r.range(0.6, 1.6);
        }
      }
      return;
    case 'alert':
      // Stops dead, tail up.
      m.frame = 0;
      if ((m.vy -= dt) <= 0) {
        m.st = 'walk';
        const sd = sideDir(w, m.s);
        const run = r.range(12, 26);
        m.tx = m.x + sd.fx * run + sd.rx * r.range(-0.4, 0.4);
        m.tz = m.z + sd.fz * run + sd.rz * r.range(-0.4, 0.4);
      }
      return;
    case 'flee':
      m.frame = 1 + (Math.floor(m.clk / 0.28) % 4);
      if (stepTo(m, dt, w)) m.st = 'gone';
      return;
  }
}

// ---- Marmots --------------------------------------------------------------------------------

export function marmotBrain(m: Mob, dt: number, w: Wild): void {
  const r = m.rng;
  switch (m.st) {
    case 'idle':
      if ((m.timer -= dt) <= 0) {
        m.frame = r.chance(0.6) ? 0 : 1;
        m.timer = r.range(1.5, 5);
      }
      if (carNear(m, w, r.range(28, 42))) {
        m.st = 'flee';
        m.v = 3.5;
        m.tx = m.x + r.range(-3, 3);
        m.tz = m.z + r.range(-3, 3);
      }
      return;
    case 'flee':
      m.frame = 2 + (Math.floor(m.clk / 0.18) % 2);
      // Into the burrow.
      if (stepTo(m, dt, w)) m.st = 'gone';
      return;
  }
}

// ---- Crows on the ground -----------------------------------------------------------------

export function crowBrain(m: Mob, dt: number, w: Wild): void {
  const r = m.rng;
  switch (m.st) {
    case 'idle':
      if ((m.timer -= dt) <= 0) {
        if (r.chance(0.35)) {
          m.st = 'walk';
          m.v = 0.7;
          m.tx = m.x + r.range(-1.5, 1.5);
          m.tz = m.z + r.range(-1.5, 1.5);
        } else {
          m.frame = r.chance(0.6) ? GF.peck : GF.stand;
          m.timer = r.range(0.4, 2);
        }
      }
      if (m.tx !== -1 && carNear(m, w, r.range(26, 38)) && r.chance(0.5 * dt * 10)) {
        // Flap up and drop a little further off.
        m.st = 'fly';
        m.v = 6;
        away(w, m, r.range(14, 30), r.range(-6, 10));
        m.vy = Math.hypot(m.tx - m.x, m.tz - m.z) || 1;
      }
      return;
    case 'walk':
      m.frame = GF.walk + (Math.floor(m.clk / 0.12) % 2);
      if (stepTo(m, dt, w)) {
        m.st = 'idle';
        m.timer = r.range(0.5, 2);
      }
      return;
    case 'fly': {
      const done = stepTo(m, dt, w, true);
      const left = Math.hypot(m.tx - m.x, m.tz - m.z);
      // A low hop of flight: up a few metres, then down.
      m.y = m.gy + Math.sin(Math.PI * clamp(1 - left / m.vy, 0, 1)) * 3.5;
      m.frame = GF.fly + (Math.floor(m.clk / 0.35) % 4);
      if (done) {
        m.st = 'idle';
        m.timer = r.range(1, 3);
        m.tx = -1;
      }
      return;
    }
  }
}

// ---- Water birds ----------------------------------------------------------------------------

export function duckBrain(m: Mob, dt: number, w: Wild): void {
  const r = m.rng;
  switch (m.st) {
    case 'fly': {
      // Coming in to land: down onto the water, feet first.
      const done = stepTo(m, dt, w, true);
      const left = Math.hypot(m.tx - m.x, m.tz - m.z);
      m.y = WATER + Math.min(left * 0.25, 14);
      m.frame = left < 6 ? DF.glide : DF.fly + (Math.floor(m.clk / 0.4) % 4);
      if (done) {
        m.st = 'idle';
        m.y = WATER;
        m.timer = r.range(1, 4);
        // Down onto the water: a splash of rings.
        ripples().emit(m.x, m.z, 1.8, 2.6, 1.3);
        ripples().emit(m.x + Math.cos(m.h) * 0.5, m.z + Math.sin(m.h) * 0.5, 1.1, 1.8, 1);
      }
      return;
    }
    case 'idle': {
      // Paddling slowly along in a line, each stroke a little surge (and a ring spreading behind:
      // the rings it leaves open into its wake); dabbling now and then.
      const stroke = Math.sin(w.t * 9 + m.size * 40);
      const dabbling = m.frame === DF.dabble;
      m.v = dabbling ? 0.05 : 0.35 * (1 + 0.45 * stroke);
      stepTo(m, dt, w, true);
      m.y = WATER;
      if ((m.vy -= dt) <= 0) {
        m.vy = dabbling ? r.range(0.7, 1.2) : r.range(0.42, 0.6);
        ripples().emit(m.x - Math.cos(m.h) * 0.08, m.z - Math.sin(m.h) * 0.08, dabbling ? 1.1 : 0.6, dabbling ? 2.4 : 2.6, dabbling ? 0.9 : 0.75);
      }
      if (Math.hypot(m.tx - m.x, m.tz - m.z) < 0.3) {
        m.tx = m.x + Math.cos(m.h + r.range(-0.6, 0.6)) * r.range(2, 5);
        m.tz = m.z + Math.sin(m.h + r.range(-0.6, 0.6)) * r.range(2, 5);
        if (w.c.route.ground(m.tx, m.tz) > WATER - 0.3) {
          m.tx = m.x - Math.cos(m.h) * 3;
          m.tz = m.z - Math.sin(m.h) * 3;
        }
      }
      if ((m.timer -= dt) <= 0) {
        m.frame = r.chance(0.2) ? DF.dabble : DF.swim;
        m.timer = m.frame === DF.dabble ? r.range(1, 2.5) : r.range(2, 7);
      }
      if (m.frame !== DF.dabble) m.frame = Math.sin(w.t * 2 + m.clk) > 0 ? DF.swim : DF.bob;
      return;
    }
  }
}

export function heronBrain(m: Mob, dt: number, w: Wild): void {
  const r = m.rng;
  switch (m.st) {
    case 'idle':
      // Still as a post; a slow step; the neck drawn in.
      if ((m.timer -= dt) <= 0) {
        if (r.chance(0.3)) {
          m.st = 'walk';
          m.v = 0.35;
          m.tx = m.x + r.range(-1.5, 1.5);
          m.tz = m.z + r.range(-1.5, 1.5);
        } else {
          m.frame = r.chance(0.5) ? GF.stand : GF.peck;
          // The strike into the water.
          if (m.frame === GF.peck && m.gy < WATER) ripples().emit(m.x + Math.cos(m.h) * 0.55 * m.size, m.z + Math.sin(m.h) * 0.55 * m.size, 0.8, 2, 0.8);
          m.timer = r.range(3, 10);
        }
      }
      if (carNear(m, w, r.range(38, 55)) && m.vy === 0) {
        m.vy = 1;
        if (r.chance(m.kind === 'egret' ? 0.4 : 0.6)) {
          m.st = 'alert';
          m.timer = r.range(0.4, 1.5);
        }
      }
      return;
    case 'walk': {
      const f0 = m.frame;
      m.frame = GF.walk + (Math.floor(m.clk / 0.25) % 2);
      // Wading: each slow step leaves a ring.
      if (m.frame !== f0 && m.gy < WATER) ripples().emit(m.x, m.z, 0.7, 1.8, 0.6);
      if (stepTo(m, dt, w)) {
        m.st = 'idle';
        m.timer = r.range(2, 6);
      }
      return;
    }
    case 'alert':
      m.frame = GF.stand;
      if ((m.timer -= dt) <= 0) {
        // Lifts off: slow, heavy beats, legs trailing; low over the water and away.
        m.st = 'fly';
        m.v = 0.5;
        away(w, m, r.range(80, 130), r.range(-30, 60));
        m.clk = 0;
      }
      return;
    case 'fly': {
      m.v = Math.min(9, m.v + dt * 3.5);
      stepTo(m, dt, w, true);
      m.y = Math.min(m.y + dt * (0.6 + m.v * 0.12), Math.max(m.gy, WATER) + 9);
      m.frame = GF.fly + (Math.floor(m.clk / 1.7) % 4);
      if (flat(w, m.x, m.z) > 240 || Math.hypot(m.tx - m.x, m.tz - m.z) < 1) m.st = 'gone';
      return;
    }
  }
}

// ---- Butterflies and fireflies --------------------------------------------------------------

export class Flutter implements Group {
  private p: Float32Array;
  private t = 0;
  private c: Creature[] = [];
  private cells: Cell[][];

  constructor(
    gl: WildGL,
    readonly kind: 'butterfly' | 'firefly',
    rng: RNG,
    private pts: { x: number; y: number; z: number }[],
    kinds: string[],
    private s: number,
  ) {
    this.p = new Float32Array(pts.length * 6);
    this.cells = pts.map(() => gl.cells[rng.pick(kinds)] ?? []);
    pts.forEach((q, i) => {
      const o = i * 6;
      this.p[o] = rng.next() * TAU;
      this.p[o + 1] = rng.range(0.5, 1.4);
      this.p[o + 2] = rng.range(2, 4.5);
      this.p[o + 3] = rng.next();
      this.p[o + 4] = rng.range(0.6, 1.6);
      this.p[o + 5] = rng.range(-1, 1);
      this.c.push({ kind, x: q.x, y: q.y, z: q.z, state: kind === 'firefly' ? 'glowing' : 'fluttering', size: kind === 'firefly' ? 0.05 : 0.12 });
    });
  }

  private at(i: number, out: Creature): void {
    const o = i * 6;
    const P = this.p;
    const t = this.t * P[o + 1] + P[o];
    const q = this.pts[i];
    if (this.kind === 'butterfly') {
      // Erratic: a wandering loop over the flowers with little jinks.
      out.x = q.x + Math.sin(t) * 2.2 + Math.sin(t * 3.7) * 0.35 + this.t * P[o + 5] * 0.4;
      out.z = q.z + Math.cos(t * 0.8) * 2.2 + Math.cos(t * 4.3) * 0.3;
      out.y = q.y + Math.abs(Math.sin(t * 2.1)) * 0.6 + Math.sin(t * 5.1) * 0.12;
    } else {
      out.x = q.x + Math.sin(t * 0.5) * 1.5;
      out.z = q.z + Math.cos(t * 0.4) * 1.5;
      out.y = q.y + Math.sin(t * 0.7) * 0.5;
    }
  }

  update(dt: number, w: Wild): boolean {
    this.t += dt;
    for (let i = 0; i < this.c.length; i++) this.at(i, this.c[i]);
    return this.s > w.car.s - 30;
  }

  draw(gl: WildGL, w: Wild): void {
    const P = this.p;
    for (let i = 0; i < this.c.length; i++) {
      const c = this.c[i];
      const o = i * 6;
      if (this.kind === 'firefly') {
        // Each its own slow rhythm: a soft flash, then dark.
        const ph = (w.t / P[o + 2] + P[o + 3]) % 1;
        const a = ph < 0.3 ? Math.sin((ph / 0.3) * Math.PI) : 0;
        if (a > 0.02) gl.light(c.x, c.y, c.z, a);
        continue;
      }
      const k = Math.floor(w.t * 14 * P[o + 4] + P[o] * 3) % 4;
      const fr = k === 3 ? 1 : k;
      const dx = Math.cos(this.t * P[o + 1] + P[o]);
      const cl = this.cells[i][fr];
      if (!cl) continue;
      gl.push(cl, c.x, c.y, c.z, 1, dx < 0);
    }
  }

  each(f: (c: Creature) => void): void {
    for (const c of this.c) f(c);
  }
}

