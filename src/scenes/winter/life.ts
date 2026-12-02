// Grown-ups, chores, animals and quiet moments for the winter scene.
//
// Each ActivityDef is a small vignette. Common tricks used below:
//  * `rigAt` makes a Group at the activity centre so props and figures can be
//    laid out in local coordinates and the whole vignette turned by one yaw.
//  * `Pacer` is a steering-free Walker for people who stay inside their own
//    reserved circle (door-goers, joggers, shovelers).
//  * `makeQuad` builds four-legged animals (deer, fox, horse) as a Figure whose
//    diagonal leg pairs share the `stride` swing, so Walker can drive them.
//  * `Bird` hops, pecks and flies on one tiny state machine; feeders and flocks
//    just tell it where to go.
//  * Lanterns and bulbs are unlit materials scaled by w.night (see `Glow`).
import * as THREE from 'three';
import { RNG, lerp, clamp } from '../../engine/rng';
import { box, lam, mesh, vcol } from '../../engine/kit';
import { coniferGeometry } from '../../engine/flora';
import { makeFigure, Walker, stride, arms, bend, arc, ball, Figure, HatStyle, COATS, canLeave, canFly } from '../../engine/actors';
import type { Activity, ActivityDef, World, Sfx } from '../../engine/world';
import { Stock, Hop, reveal } from '../../engine/stock';
import { Vole } from './prey';
import { tripAt, tripLeg } from './trips';

const TAU = Math.PI * 2;
const SNOW = 0xf4f6ff;
const WOOD = 0x7a5230;
const DARK = 0x2a2a32;
const ease = (u: number) => u * u * (3 - 2 * u);
/** Turn `a` toward `b` by fraction k along the shorter way round. */
const angleLerp = (a: number, b: number, k: number) => a + (((b - a + Math.PI * 3) % TAU) - Math.PI) * k;

/** A group at the activity centre, rotated by `yaw`; lay props out in its local frame. */
function rigAt(w: World, x: number, z: number, yaw = 0): THREE.Group {
  const g = new THREE.Group();
  w.cam.place(g, x, z);
  g.rotation.y = yaw;
  w.scene.add(g);
  return g;
}

/** An unlit colour that brightens at night. `day` is its brightness by day (0..1). */
class Glow {
  readonly mat: THREE.MeshBasicMaterial;
  private base = new THREE.Color();
  constructor(hex: number, private day = 0.35) {
    this.mat = new THREE.MeshBasicMaterial({ color: hex });
    this.base.set(hex);
  }
  set(night: number): void {
    this.mat.color.copy(this.base).multiplyScalar(lerp(this.day, 1, clamp(night, 0, 1)));
  }
}

/** A small hand lantern: dark frame around a glowing box. */
function lantern(parent: THREE.Object3D, mat: THREE.Material, x = 0, y = 0, z = 0): THREE.Group {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  parent.add(g);
  box(0.22, 0.04, 0.22, DARK, 0, 0, 0, g);
  box(0.16, 0.2, 0.16, mat, 0, 0.04, 0, g).castShadow = false;
  box(0.24, 0.04, 0.24, DARK, 0, 0.24, 0, g);
  return g;
}

// ---- Pacer: a Walker without steering, for people staying inside their own circle -----

interface PacerOpts {
  speed?: number;
  stride?: number;
  amp?: number;
  sfx?: Sfx | null;
  prints?: number;
}

class Pacer {
  hx = 0;
  hz = 1;
  tx: number;
  tz: number;
  speed: number;
  stride: number;
  amp: number;
  private phase = 0;
  private steps = 0;

  constructor(readonly w: World, readonly fig: Figure, public x: number, public z: number, private o: PacerOpts = {}) {
    this.tx = x;
    this.tz = z;
    this.speed = o.speed ?? 1.8;
    this.stride = o.stride ?? 0.6;
    this.amp = o.amp ?? 0.7;
    w.scene.add(fig.group);
    this.place();
  }

  goTo(x: number, z: number): void {
    this.tx = x;
    this.tz = z;
  }

  get arrived(): boolean {
    return Math.hypot(this.tx - this.x, this.tz - this.z) < 0.15;
  }

  face(x: number, z: number): void {
    const l = Math.hypot(x - this.x, z - this.z) || 1;
    this.hx = (x - this.x) / l;
    this.hz = (z - this.z) / l;
    this.place();
  }

  update(dt: number): boolean {
    const dx = this.tx - this.x;
    const dz = this.tz - this.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.15) {
      stride(this.fig, 0);
      this.place();
      return false;
    }
    const k = Math.min(1, dt * 6);
    this.hx = lerp(this.hx, dx / d, k);
    this.hz = lerp(this.hz, dz / d, k);
    const hl = Math.hypot(this.hx, this.hz) || 1;
    this.hx /= hl;
    this.hz /= hl;
    const step = Math.min(d, this.speed * dt);
    this.x += this.hx * step;
    this.z += this.hz * step;
    this.phase += (step / this.stride) * Math.PI;
    stride(this.fig, Math.sin(this.phase) * this.amp);
    const n = Math.floor(this.phase / Math.PI);
    if (n !== this.steps) {
      this.steps = n;
      const side = n % 2 ? 0.19 : -0.19;
      if (this.o.prints !== 0) this.w.stamp(this.x + this.hz * side, this.z - this.hx * side, this.o.prints ?? 0.95);
      if (this.o.sfx !== null) this.w.sound(this.o.sfx ?? 'snow', this.x);
    }
    this.place();
    return true;
  }

  place(y = 0): void {
    this.w.cam.place(this.fig.group, this.x, this.z, y);
    this.fig.group.rotation.y = Math.atan2(this.hx, this.hz);
  }
}

// ---- Four-legged animals ----------------------------------------------------------------

interface Quad extends Figure {
  /** Pivot at the shoulders: rotate x to lower (2.5) or raise (0.4) the head. */
  neck: THREE.Group;
  head: THREE.Group;
  /** Hangs from the rump; add a white tip to it. Extends toward -z. */
  tail: THREE.Group;
  legH: number;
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
  tailW?: number;
  tailColor?: number;
  ears?: number;
}

/**
 * Body, four legs on pivots, neck, head, tail. The legs are wired to the Figure
 * slots so `stride` gives a diagonal trot: front-left + back-right swing together.
 */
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
  const tw = o.tailW ?? 0.12;
  box(tw, tw, o.tailLen, o.tailColor ?? o.fur, 0, -tw / 2, -o.tailLen / 2, tail);
  return canLeave({ group, legL, legR, armL, armR, torso, handY: o.legH, neck, head, tail, legH: o.legH }, 'paw');
}

// ---- Small birds ------------------------------------------------------------------------

export const BIRD_COLORS = [0xc2302e, 0x8a6a4a, 0x7a5c40, 0x6a7a8a, 0xd8b84a, 0x8a6a4a];

/** A tiny bird: hops, pecks, or flies in a low arc. Wings flap by rotating thin boxes. */
export class Bird {
  readonly g = new THREE.Group();
  x: number;
  z: number;
  y = 0;
  rest = 0;
  peck = 0;
  out = false;
  private wl = new THREE.Group();
  private wr = new THREE.Group();
  private hd = new THREE.Group();
  private sx = 0;
  private sz = 0;
  private tx = 0;
  private tz = 0;
  private u = 1;
  private dur = 1;
  private h = 0;
  private fly = false;
  private ph: number;

  constructor(readonly w: World, rng: RNG, color: number, x: number, z: number) {
    this.x = x;
    this.z = z;
    this.ph = rng.range(0, TAU);
    const g = this.g;
    box(0.24, 0.2, 0.34, color, 0, 0.1, 0, g);
    box(0.1, 0.04, 0.2, color, 0, 0.18, -0.26, g);
    this.hd.position.set(0, 0.3, 0.15);
    g.add(this.hd);
    box(0.18, 0.17, 0.18, color, 0, -0.08, 0, this.hd);
    box(0.06, 0.05, 0.09, 0xe8a43a, 0, -0.04, 0.12, this.hd);
    const wing = rng.pick([0x5a3a2a, 0x3a3a44, color]);
    this.wl.position.set(-0.12, 0.22, 0);
    this.wr.position.set(0.12, 0.22, 0);
    box(0.14, 0.04, 0.26, wing, -0.07, 0, 0, this.wl);
    box(0.14, 0.04, 0.26, wing, 0.07, 0, 0, this.wr);
    g.add(this.wl, this.wr);
    g.scale.setScalar(rng.range(0.9, 1.15));
    canFly(g);
    this.fold();
    w.scene.add(g);
    this.put();
  }

  get busy(): boolean {
    return this.u < 1;
  }

  /** Wrapping up: stop pecking; once not busy the bird is sitting on the ground. */
  settle(): void {
    this.peck = 0;
  }

  hop(tx: number, tz: number): void {
    this.start(tx, tz, 0.26, 0.18, false);
  }

  flyTo(tx: number, tz: number, h = 2.5): void {
    this.start(tx, tz, clamp(Math.hypot(tx - this.x, tz - this.z) / 8, 0.6, 3.5), h, true);
  }

  /** Flutter off to (ax, az), wait `rest` seconds there, then come back via think(). */
  leave(rng: RNG, ax: number, az: number, r0: number, r1: number): void {
    this.out = true;
    this.peck = 0;
    this.flyTo(ax + rng.range(-3, 3), az + rng.range(-3, 3), 3.5);
    this.rest = rng.range(r0, r1);
  }

  /** Idle behaviour inside the ellipse (cx, cz, rx, rz): hop, peck, now and then fly off. */
  think(rng: RNG, cx: number, cz: number, rx: number, rz: number, ax?: number, az?: number): void {
    if (this.busy || this.rest > 0 || this.peck > 0) return;
    if (this.out) {
      this.out = false;
      this.flyTo(cx + rng.range(-rx, rx), cz + rng.range(-rz, rz), 2.2);
      return;
    }
    const r = rng.next();
    if (ax !== undefined && az !== undefined && r < 0.04) this.leave(rng, ax, az, 4, 9);
    else if (r < 0.5) {
      this.hop(clamp(this.x + rng.range(-1.3, 1.3), cx - rx, cx + rx), clamp(this.z + rng.range(-1, 1), cz - rz, cz + rz));
      this.rest = rng.range(0.05, 0.5);
    } else this.peck = rng.range(0.8, 2.2);
  }

  private start(tx: number, tz: number, dur: number, h: number, fly: boolean): void {
    this.sx = this.x;
    this.sz = this.z;
    this.tx = tx;
    this.tz = tz;
    this.u = 0;
    this.dur = dur;
    this.h = h;
    this.fly = fly;
    if (tx !== this.x || tz !== this.z) this.g.rotation.y = Math.atan2(tx - this.x, tz - this.z);
  }

  private fold(): void {
    this.wl.rotation.z = 0.55;
    this.wr.rotation.z = -0.55;
  }

  private put(): void {
    this.w.cam.place(this.g, this.x, this.z, this.y);
  }

  update(dt: number, t: number): void {
    if (this.u < 1) {
      this.u = Math.min(1, this.u + dt / this.dur);
      const e = this.fly ? ease(this.u) : this.u;
      this.x = lerp(this.sx, this.tx, e);
      this.z = lerp(this.sz, this.tz, e);
      this.y = Math.sin(Math.PI * this.u) * this.h;
      const a = Math.sin(t * (this.fly ? 38 : 30) + this.ph) * 0.8 + 0.25;
      this.wl.rotation.z = -a;
      this.wr.rotation.z = a;
      if (this.u >= 1) {
        this.y = 0;
        this.fold();
        this.w.stamp(this.x, this.z, 0.35);
      }
    } else if (this.rest > 0) this.rest -= dt;
    if (this.peck > 0) {
      this.peck -= dt;
      this.hd.rotation.x = Math.max(0, Math.sin(t * 13 + this.ph)) * 0.9;
    } else this.hd.rotation.x = 0;
    this.put();
  }
}

// ---- A puff of snow flakes ----------------------------------------------------------------

/** A few tiny white cubes thrown up and falling (fox pounce). Pooled; nothing allocated later. */
class Spray {
  private m: THREE.Mesh[] = [];
  private px: Float32Array;
  private pz: Float32Array;
  private py: Float32Array;
  private vx: Float32Array;
  private vz: Float32Array;
  private vy: Float32Array;
  private life: Float32Array;

  constructor(readonly w: World, n = 9, size = 0.13) {
    for (let i = 0; i < n; i++) {
      const m = box(size, size, size, SNOW, 0, 0, 0, w.scene);
      m.castShadow = false;
      m.visible = false;
      this.m.push(m);
    }
    this.px = new Float32Array(n);
    this.pz = new Float32Array(n);
    this.py = new Float32Array(n);
    this.vx = new Float32Array(n);
    this.vz = new Float32Array(n);
    this.vy = new Float32Array(n);
    this.life = new Float32Array(n);
  }

  burst(x: number, z: number, y: number, rng: RNG): void {
    for (let i = 0; i < this.m.length; i++) {
      this.px[i] = x;
      this.pz[i] = z;
      this.py[i] = y;
      this.vx[i] = rng.range(-1.6, 1.6);
      this.vz[i] = rng.range(-1.2, 1.2);
      this.vy[i] = rng.range(1.6, 3.2);
      this.life[i] = rng.range(0.5, 0.9);
      this.m[i].visible = true;
    }
  }

  update(dt: number): void {
    for (let i = 0; i < this.m.length; i++) {
      if (!this.m[i].visible) continue;
      this.life[i] -= dt;
      this.vy[i] -= 9 * dt;
      this.px[i] += this.vx[i] * dt;
      this.pz[i] += this.vz[i] * dt;
      this.py[i] += this.vy[i] * dt;
      if (this.life[i] <= 0 || this.py[i] < 0) this.m[i].visible = false;
      else this.w.cam.place(this.m[i], this.px[i], this.pz[i], this.py[i]);
    }
  }
}

// ---- A woodpile: rows of logs seen end-on, shown bottom-up -------------------------------

function woodPile(parent: THREE.Object3D, x: number, z: number): THREE.Mesh[] {
  const logs: THREE.Mesh[] = [];
  const tones = [WOOD, 0x8a6038, 0x6a4426];
  [5, 4, 3, 2].forEach((c, row) => {
    for (let i = 0; i < c; i++) logs.push(box(0.22, 0.2, 0.85, tones[(i + row) % 3], x + (i - (c - 1) / 2) * 0.24, row * 0.2, z, parent));
  });
  return logs;
}

function showLogs(logs: THREE.Mesh[], n: number): void {
  logs.forEach((l, i) => (l.visible = i < n));
}


/**
 * The cabin's mailbox: a post and a box with a red flag. The mail carrier puts
 * letters in (flag goes up), the resident comes out and collects them (flag down).
 */
export function mailbox(w: World, x: number, z: number, rng: RNG): Stock {
  const g = new THREE.Group();
  w.cam.place(g, x, z);
  w.scene.add(g);
  box(0.12, 1.0, 0.12, WOOD, 0, 0, 0, g);
  box(0.5, 0.34, 0.8, rng.pick([0x35477d, 0x3f7a4a, 0x6a4a5a]), 0, 1.0, 0, g);
  const flag = new THREE.Group();
  flag.position.set(0.27, 1.2, 0.2);
  g.add(flag);
  box(0.04, 0.4, 0.04, 0x4a4a52, 0, 0, 0, flag);
  box(0.04, 0.16, 0.22, 0xd0402a, 0, 0.3, 0.1, flag);
  const letters = new THREE.Group(); // envelopes sticking out of the front
  g.add(letters);
  for (let i = 0; i < 3; i++) box(0.3, 0.03, 0.18, 0xffffff, 0, 1.34 + i * 0.03, 0.2 - i * 0.04, letters).castShadow = false;
  const st = w.addStock(
    new Stock({
      name: 'mail',
      x,
      z,
      cap: 3,
      n: rng.chance(0.4) ? 1 : 0,
      stand: { x, z: z + 1.1 },
      show: (n) => {
        reveal(letters, n);
        flag.rotation.z = n > 0 ? 0 : -1.5; // up while there is mail, folded down once collected
      },
      slot: (_i, out) => out.set(x, 1.3, z + 0.2),
    }),
  );
  w.places.mailbox = Object.assign({ x, z, rx: 0.5, rz: 0.5 }, { stock: st });
  return st;
}
const LOG_ROWS = [5, 4, 3, 2];

/**
 * The cabin's woodpile: one shared 'wood' stock. The woodcutter puts split logs
 * on it, firewood-carry takes them indoors, and the pile shows exactly what is
 * in it. Built in the live group (not the batched static one) so logs can come and go.
 */
export function woodStock(w: World, x: number, z: number, rng: RNG): Stock {
  const g = new THREE.Group();
  w.cam.place(g, x, z);
  w.scene.add(g);
  const tones = [WOOD, 0x8a6038, 0x6a4426];
  const spots: THREE.Vector3[] = [];
  LOG_ROWS.forEach((c, row) => {
    for (let i = 0; i < c; i++) {
      box(0.22, 0.2, 0.85, tones[(i + row) % 3], (i - (c - 1) / 2) * 0.24, row * 0.2, 0, g);
      spots.push(new THREE.Vector3(x + (i - (c - 1) / 2) * 0.24, row * 0.2 + 0.1, z));
    }
  });
  const st = w.addStock(
    new Stock({
      name: 'wood',
      x,
      z,
      cap: spots.length,
      n: rng.int(5, 10),
      low: 4,
      stand: { x, z: z + 1.5 },
      show: (n) => reveal(g, n),
      slot: (i, out) => out.copy(spots[Math.min(i, spots.length - 1)]),
    }),
  );
  w.places.woodpile = Object.assign({ x, z, rx: 1.2, rz: 0.8 }, { stock: st });
  return st;
}

/** A seated pose: knees forward, hips low. Caller lifts the group by ~0.2 onto the seat. */
function sit(f: Figure, lean = 0.05): void {
  bend(f, lean, 1);
}

// =====================================================================================
// 1. Couple strolling side by side
// =====================================================================================

/** Two walkers with matched pace; the trailing one slows or quickens so they stay abreast. */
export const couple: ActivityDef = {
  id: 'couple-stroll',
  radius: 1,
  max: 2,
  weight: 1.5,
  spawn(w, x, z, rng, home) {
    const speed = rng.range(1.4, 1.9);
    const a = new Walker(w, makeFigure(rng), x, z, { speed, sfx: 'snow', home });
    const b = new Walker(w, makeFigure(rng), x + 1.2, z, { speed, sfx: 'snow', home });
    let pause = rng.range(0, 3);
    let look: { x: number; z: number } | null = null;
    const pick = () => {
      bend(a.fig, 0);
      bend(b.fig, 0);
      const tr = w.places.tree;
      let dx: number;
      let dz: number;
      look = null;
      // Half the time, stop in front of the decorated tree to look up at it.
      const ang = rng.range(0.3, 0.7) * Math.PI;
      const tx = tr ? tr.x + Math.cos(ang) * 5.3 : 0;
      const tz = tr ? tr.z + Math.sin(ang) * 5.3 : 0;
      if (tr && rng.chance(0.5) && w.isFree(tx, tz, 1)) {
        dx = tx;
        dz = tz;
        look = tr;
      } else {
        const p = w.spot(2, rng);
        if (!p) return;
        dx = p.x;
        dz = p.z;
      }
      const l = Math.hypot(dx - a.x, dz - a.z) || 1;
      const px = ((dz - a.z) / l) * 1.2;
      const pz = (-(dx - a.x) / l) * 1.2;
      a.goTo(dx, dz);
      b.goTo(dx + px, dz + pz);
    };
    const self: Activity = {
      update(dt) {
        if (self.done) return;
        // Wrapping up: they have stopped (or stop at their next stop); stand up straight.
        if (self.ending && pause > 0) {
          bend(a.fig, 0);
          bend(b.fig, 0);
          self.done = true;
          return;
        }
        if (pause > 0) {
          pause -= dt;
          if (pause <= 0 && !self.ending) pick();
          return;
        }
        const da = Math.hypot(a.tx - a.x, a.tz - a.z);
        const db = Math.hypot(b.tx - b.x, b.tz - b.z);
        b.speed = speed * clamp(db / Math.max(da, 0.5), 0.8, 1.25);
        const wa = a.update(dt);
        const wb = b.update(dt);
        if (!wa && !wb) {
          if (look) {
            a.face(look.x, look.z);
            b.face(look.x, look.z);
            bend(a.fig, -0.12);
            bend(b.fig, -0.12);
          }
          pause = rng.range(3, 8);
        }
      },
    };
    return self;
  },
};

// =====================================================================================
// 2. Shoveling a path from the cabin door
// =====================================================================================

/**
 * Scoop (lean + arms), toss (a white ball arcs to the pile), a soft 'puff'. After
 * each spot a strip of ground is stamped as cleared; the pile grows.
 */
export const shovelPath: ActivityDef = {
  id: 'shovel-path',
  radius: 4,
  needs: ['door'],
  weight: 1.2,
  at: (w) => ({ x: w.places.door.x, z: w.places.door.z + 5.4 }),
  spawn(w, x, z, rng) {
    const door = w.places.door;
    const z0 = door.z + 1.5;
    const steps = 6;
    const side = rng.chance(0.5) ? 1 : -1;
    const px = door.x + side * 2.5;
    const pz = z0 + 3;
    const fig = makeFigure(rng, { hatStyle: rng.pick<HatStyle>(['beanie', 'bobble', 'hood']) });
    const p = new Pacer(w, fig, door.x, z0, { speed: 1.3, stride: 0.5, prints: 0 });
    // Shovel: a handle and blade hung from both hands (child of the right arm).
    box(0.05, 1.2, 0.05, WOOD, 0, -1.5, 0, fig.armR);
    box(0.32, 0.34, 0.06, 0x9aa0b0, 0, -1.9, 0, fig.armR);
    // Pile: scaled from its base to grow.
    const pile = new THREE.Group();
    w.cam.place(pile, px, pz);
    box(1.6, 1, 1.2, SNOW, 0, 0, 0, pile);
    pile.scale.set(0.6, 0.2, 0.6);
    w.scene.add(pile);
    const snowball = ball(SNOW, 0.3);
    snowball.visible = false;
    w.scene.add(snowball);
    const a = new THREE.Vector3();
    const b = new THREE.Vector3(px, 0.5, pz);
    const out = new THREE.Vector3();
    let k = 0.1;
    let st = 0; // 0 walk, 1 scoop, 2 rest
    let step = 0;
    let scoops = 0;
    let s = 0;
    let rest = 0;
    let swished = false;
    const T = 2.1;
    p.goTo(door.x, z0);
    const self: Activity = {
      update(dt) {
        if (self.done) return;
        if (st === 0) {
          if (!p.update(dt)) {
            if (self.ending) {
              // Wrapping up between spots: just stand, shovel down.
              bend(fig, 0);
              arms(fig, 0);
              self.done = true;
              return;
            }
            st = 1;
            s = 0;
            scoops = rng.int(2, 3);
            p.hx = 0;
            p.hz = 1;
            p.place();
          }
        } else if (st === 1) {
          s += dt;
          if (s < 0.8) {
            const u = ease(s / 0.8);
            bend(fig, lerp(0.15, 0.75, u));
            arms(fig, lerp(-1.4, -1.25, u));
            swished = false;
          } else if (s < 1.3) {
            const u = ease((s - 0.8) / 0.5);
            bend(fig, lerp(0.75, 0.15, u));
            arms(fig, lerp(-1.25, -1.55, u));
            if (!swished) {
              swished = true;
              w.sound('swish', p.x);
            }
          } else if (s < 1.55) {
            bend(fig, 0.15);
            arms(fig, -1.55);
          } else if (s < T) {
            // The toss: arms fling up and the ball flies to the pile.
            const u = (s - 1.55) / (T - 1.55);
            bend(fig, lerp(0.15, -0.1, u));
            arms(fig, lerp(-1.55, -2.3, ease(u)));
            if (!snowball.visible) {
              snowball.visible = true;
              a.set(p.x, 1.4, p.z + 1.4);
            }
            arc(a, b, 1.4, u, out);
            w.cam.place(snowball, out.x, out.z, out.y);
          } else {
            snowball.visible = false;
            w.sound('puff', px);
            w.stamp(px, pz, 0.6, 1);
            k = Math.min(1, k + 0.035);
            pile.scale.set(0.6 + k * 0.9, 0.2 + k * 0.9, 0.6 + k * 0.7);
            s = 0;
            if (--scoops <= 0) {
              // This spot is clear: stamp a strip and move on.
              for (let i = -2; i <= 2; i++) w.stamp(door.x + i * 0.5, p.z + 0.3, 0.5, 1);
              bend(fig, 0);
              step++;
              if (step >= steps || self.ending) {
                // The path is clear (or we were asked to stop after this spot): the job is done.
                arms(fig, 0);
                self.done = true;
                st = 2;
                rest = rng.range(15, 30);
              } else {
                p.goTo(door.x, z0 + step * 1.1);
                st = 0;
              }
            }
          }
        } else {
          rest -= dt;
          if (rest <= 0) {
            step = 0;
            p.goTo(door.x, z0);
            arms(fig, 0);
            st = 0;
          }
        }
      },
    };
    return self;
  },
};

// =====================================================================================
// 3. Woodcutter
// =====================================================================================

/**
 * A stack of rounds waits by the chopping block. One is lifted onto the block,
 * split, and the two halves are tossed onto the cabin's woodpile (a shared
 * stock: the firewood carrier takes from it). A full pile makes him wait; he
 * stops when the rounds are used up.
 */
export const woodcutter: ActivityDef = {
  id: 'woodcutter',
  radius: 2.2,
  weight: 1,
  needs: ['woodpile'],
  at(w) {
    const p = w.places.woodpile as unknown as { x: number; z: number };
    return { x: p.x + 2.8, z: p.z - 0.2 };
  },
  spawn(w, x, z, rng) {
    const S = (w.places.woodpile as unknown as { stock: Stock }).stock;
    const rig = rigAt(w, x, z, 0);
    const fig = makeFigure(rng, { hatStyle: rng.pick<HatStyle>(['beanie', 'cap', 'hood']), coat: rng.pick([0xc2453f, 0x3f7a4a, 0x35477d, 0x8a5a3a]) });
    fig.group.position.set(0, 0, -0.6);
    rig.add(fig.group);
    // Axe on the right arm, continuing the line of the arm.
    box(0.06, 0.7, 0.06, WOOD, 0, -1.45, 0, fig.armR);
    box(0.07, 0.2, 0.32, 0x9aa0b0, 0, -1.55, 0.13, fig.armR);
    box(0.7, 0.55, 0.7, 0x8a5a3a, 0, 0, 0.9, rig);
    const log = box(0.34, 0.6, 0.34, 0xa07040, 0, 0.55, 0.9, rig);
    log.visible = false;
    // The rounds still to split, stacked by the block.
    let left = rng.int(5, 8);
    const heap = new THREE.Group();
    heap.position.set(1.5, 0, 0.5);
    for (let i = 0; i < 8; i++) box(0.34, 0.6, 0.34, 0xa07040, (i % 3) * 0.4 - 0.2, 0, Math.floor(i / 3) * 0.4, heap);
    rig.add(heap);
    reveal(heap, left);
    // Two halves, flying from the block to the pile (scene level, world coordinates).
    const halves = [box(0.17, 0.4, 0.34, 0xc8a070), box(0.17, 0.4, 0.34, 0xc8a070)];
    halves.forEach((h) => ((h.visible = false), w.scene.add(h)));
    const hops = halves.map((h) => new Hop(h, 0.9, 0.9));
    const lift = new Hop(log, 0.5, 0.6); // a round from the heap to the block (rig-local)
    const V = new THREE.Vector3();
    const V2 = new THREE.Vector3();
    let st: 'idle' | 'fetch' | 'swing' | 'toss' | 'lower' = 'idle';
    let s = 0;
    let wait = rng.range(0.5, 2);
    let landed = 0;
    let started = [false, false];
    const self: Activity = {
      update(dt) {
        if (self.done) return;
        if (lift.update(dt)) {
          st = 'swing';
          s = 0;
        }
        hops.forEach((h, i) => {
          if (h.update(dt)) {
            halves[i].visible = false;
            S.put(1);
            landed++;
            w.sound('wood', S.x, S.z);
          }
        });
        if (st === 'lower') {
          s += dt;
          const u = ease(Math.min(1, s / 0.7));
          bend(fig, 0.05 * (1 - u));
          arms(fig, -0.9 * (1 - u));
          if (s >= 0.7) self.done = true;
          return;
        }
        if (st === 'idle') {
          // Stand easy until there is room on the pile for two more logs.
          bend(fig, 0.05);
          arms(fig, -0.9);
          if (wait > 0) return void (wait -= dt);
          if (left <= 0 || self.ending) return void ((st = 'lower'), (s = 0));
          if (S.cap - S.n < 2 || hops.some((h) => h.busy)) return;
          st = 'fetch';
          s = 0;
          return;
        }
        if (st === 'fetch') {
          s += dt;
          const u = Math.min(1, s / 0.8);
          bend(fig, 0.5 * Math.sin(u * Math.PI));
          arms(fig, -1.0);
          if (s >= 0.4 && !lift.busy && !log.visible) {
            left--;
            reveal(heap, left);
            lift.start(V.set(heap.position.x + ((left % 3) * 0.4 - 0.2), 0.6, heap.position.z + Math.floor(left / 3) * 0.4), V2.set(0, 0.85, 0.9));
            w.sound('wood', x);
          }
          return;
        }
        s += dt;
        // 0..1.8 raise, 1.8..2.1 hold, 2.1..2.32 fall, then the halves go to the pile.
        if (st === 'swing') {
          if (s < 1.8) {
            const u = ease(s / 1.8);
            bend(fig, lerp(0.15, -0.1, u));
            arms(fig, lerp(-0.9, -3.0, u));
          } else if (s < 2.1) {
            arms(fig, -3.0);
          } else if (s < 2.32) {
            const u = (s - 2.1) / 0.22;
            bend(fig, lerp(-0.1, 0.35, u));
            arms(fig, lerp(-3.0, -1.35, u * u));
          } else {
            w.sound('wood', x);
            log.visible = false;
            landed = 0;
            started = [false, false];
            st = 'toss';
            s = 0;
          }
          return;
        }
        // toss: the halves fly off one after the other; he rests until both have landed.
        const u = Math.min(1, s / 0.6);
        bend(fig, lerp(0.35, 0.1, u));
        arms(fig, lerp(-1.35, -0.7, u));
        for (let i = 0; i < 2; i++) {
          if (!started[i] && s >= i * 0.3) {
            started[i] = true;
            halves[i].rotation.z = 0;
            hops[i].start(V.set(rig.position.x + (i ? 0.12 : -0.12), 0.7, rig.position.z + 0.9), S.slot(Math.min(S.n + i, S.cap - 1), V2), 0.9);
          }
        }
        if (landed >= 2) {
          st = 'idle';
          wait = rng.range(0.4, 1.4);
        }
      },
    };
    return self;
  },
};

// =====================================================================================
// 4. Carrying firewood into the cabin
// =====================================================================================

/** Takes an armful from the cabin's woodpile (the shared 'wood' stock) to the door, steps inside, comes back for more while there are logs. */
export const firewoodCarry: ActivityDef = {
  id: 'firewood-carry',
  radius: 2,
  needs: ['door', 'woodpile'],
  weight: 1,
  at(w) {
    const wp = w.places.woodpile as unknown as { x: number; z: number; stock: Stock };
    return wp.stock.avail >= 2 ? { x: wp.x, z: wp.z } : null;
  },
  spawn(w, x, z, rng) {
    const door = w.places.door;
    const S = (w.places.woodpile as unknown as { stock: Stock }).stock;
    const fig = makeFigure(rng, { hatStyle: rng.pick<HatStyle>(['beanie', 'cap', 'bobble']) });
    const p = new Pacer(w, fig, x, z + 1.4, { speed: rng.range(1.4, 1.8), stride: 0.55 });
    // The armful: up to three logs held in front of the chest.
    const load = new THREE.Group();
    load.position.set(0, 0.05, 0.5);
    for (let i = 0; i < 3; i++) box(0.62, 0.17, 0.17, WOOD, 0, i * 0.15, (i - 1) * 0.1, load);
    load.visible = false;
    fig.torso.add(load);
    let st = 0; // 0 load up, 1 to door, 2 inside, 3 back
    let timer = rng.range(1, 3);
    p.face(x, z);
    const self: Activity = {
      update(dt) {
        if (self.done) return;
        if (st === 0) {
          if (self.ending || S.empty) {
            // At the pile with empty hands (or nothing left to carry): that's it.
            bend(fig, 0);
            arms(fig, 0);
            self.done = true;
            return;
          }
          if (timer > 0) {
            timer -= dt;
            if (timer <= 0) {
              const k = Math.min(3, S.n);
              S.take(k);
              reveal(load, k);
              load.visible = true;
              arms(fig, -1.2);
              bend(fig, 0.05);
              p.goTo(door.x, door.z + 1.2);
              st = 1;
              w.sound('wood', x);
            }
          }
        } else if (st === 1) {
          arms(fig, -1.2);
          if (!p.update(dt)) {
            st = 2;
            timer = rng.range(8, 25);
            fig.group.visible = false;
            w.sound('wood', door.x);
          }
          arms(fig, -1.2);
        } else if (st === 2) {
          if (self.ending && timer > 1.5) timer = 1.5; // don't stay inside: come back out to finish
          timer -= dt;
          if (timer <= 0) {
            fig.group.visible = true;
            load.visible = false;
            bend(fig, 0);
            arms(fig, 0);
            w.sound('wood', door.x);
            p.goTo(x, z + 1.4);
            st = 3;
          }
        } else if (!p.update(dt)) {
          // Back at the pile: another armful if the woodcutter has added some.
          st = 0;
          timer = rng.range(2, 4);
          p.face(x, z);
        }
      },
    };
    return self;
  },
};

// =====================================================================================
// 5. Grandparent on the bench feeding birds
// =====================================================================================

/** Sits (bend + crouch), tosses crumbs; sparrows and cardinals hop in, peck, flutter off, return. */
export const birdFeeder: ActivityDef = {
  id: 'bird-feeder',
  radius: 3.5,
  needs: ['bench'],
  weight: 1,
  at: (w) => ({ x: w.places.bench.x, z: w.places.bench.z + 3 }),
  spawn(w, x, z, rng) {
    const b = w.places.bench;
    const fig = makeFigure(rng, { round: true, beard: rng.chance(0.6) ? 0xe8e8f0 : undefined, hatStyle: rng.pick<HatStyle>(['beanie', 'bobble', 'hood']) });
    w.scene.add(fig.group);
    sit(fig);
    w.cam.place(fig.group, b.x, b.z - 0.7, 0.22);
    const n = rng.int(3, 8);
    const birds: Bird[] = [];
    const away = w.cam.hx + 5;
    const side = rng.chance(0.5) ? 1 : -1;
    const zoneX = b.x;
    const zoneZ = b.z + 2.6;
    for (let i = 0; i < n; i++) {
      // The birds start beyond the edge of the view and fly in to the crumbs (think() brings them in once rested).
      const bd = new Bird(w, rng, rng.pick(BIRD_COLORS), w.cam.target.x + side * (away + rng.range(0, 3)), zoneZ - 4 + rng.range(-2, 2));
      bd.out = true;
      bd.rest = rng.range(0.5, 5);
      birds.push(bd);
    }
    const crumb = ball(0xe8c88a, 0.14);
    crumb.visible = false;
    w.scene.add(crumb);
    const a = new THREE.Vector3();
    const c = new THREE.Vector3();
    const out = new THREE.Vector3();
    let toss = rng.range(3, 7); // countdown to the next throw
    let tossing = 0; // 0 idle, else elapsed seconds of the throw
    let flush = rng.range(25, 60);
    let standT = -1; // >= 0 while wrapping up: the grandparent gets off the bench
    const self: Activity = {
      update(dt, t) {
        if (self.done) return;
        // Wrapping up: the crumb in flight has landed; birds stop pecking and land, the
        // grandparent stands up from the bench.
        if (self.ending && tossing === 0 && standT < 0) {
          standT = 0;
          for (const bd of birds) bd.settle();
        }
        if (standT >= 0) {
          standT += dt;
          const u = ease(Math.min(1, standT / 0.8));
          bend(fig, 0.05 * (1 - u), 1 - u);
          arms(fig, -0.25 * (1 - u), -0.2 * (1 - u));
          w.cam.place(fig.group, b.x, b.z - 0.7, 0.22 * (1 - u));
          let calm = standT >= 0.8;
          for (const bd of birds) {
            bd.update(dt, t);
            if (bd.busy) calm = false;
          }
          if (calm) self.done = true;
          return;
        }
        // The grandparent rests, then flicks an arm and a crumb arcs onto the snow.
        if (tossing === 0) {
          toss -= dt;
          arms(fig, -0.25 + Math.sin(t * 0.8) * 0.05, -0.2);
          if (toss <= 0) {
            tossing = 0.001;
            c.set(zoneX + rng.range(-1.6, 1.6), 0.1, zoneZ + rng.range(-0.6, 0.8));
            a.set(b.x, 1.0, b.z - 0.3);
          }
        } else {
          tossing += dt;
          const u = Math.min(1, tossing / 0.7);
          arms(fig, lerp(-0.25, -1.5, Math.min(1, tossing / 0.3)), -0.2);
          crumb.visible = true;
          arc(a, c, 1.0, u, out);
          w.cam.place(crumb, out.x, out.z, out.y);
          if (u >= 1) {
            crumb.visible = false;
            tossing = 0;
            toss = rng.range(5, 11);
            // Whoever is idle hops over to the crumb and pecks.
            for (const bd of birds) {
              if (!bd.busy && !bd.out && rng.chance(0.6)) {
                bd.hop(c.x + rng.range(-0.4, 0.4), c.z + rng.range(-0.3, 0.3));
                bd.peck = rng.range(1.5, 3);
                bd.rest = 0.3;
              }
            }
          }
        }
        // Now and then something startles the lot: everyone flutters off and drifts back.
        flush -= dt;
        if (flush <= 0) {
          flush = rng.range(30, 70);
          for (const bd of birds) if (!bd.out) bd.leave(rng, w.cam.target.x + side * away, zoneZ - 4, 3, 8);
        }
        for (const bd of birds) {
          bd.think(rng, zoneX, zoneZ, 2.4, 1.2);
          bd.update(dt, t);
        }
      },
    };
    return self;
  },
};

// =====================================================================================
// 6. Deer
// =====================================================================================

interface Deer {
  wk: Walker;
  q: Quad;
  mode: number;
  timer: number;
  k: number;
  up: boolean;
  t2: number;
}

/** 2-4 deer near the edge of the view: heads down grazing, heads up looking, slow wandering steps. */
export const deer: ActivityDef = {
  id: 'deer',
  radius: 5.5,
  max: 1,
  weight: 1,
  at(w, rng) {
    const bx = Math.min(w.cam.hx, w.bounds.x) - 8;
    const bz = Math.min(w.cam.hz, w.bounds.z) - 6;
    const side = rng.chance(0.5) ? 1 : -1;
    for (let i = 0; i < 24; i++) {
      const x = side * rng.range(bx * 0.55, bx);
      const z = rng.range(-bz, bz);
      if (w.isFree(x, z, 5.5)) return { x, z };
    }
    return null;
  },
  spawn(w, x, z, rng, home) {
    const n = rng.int(2, 4);
    const stag = rng.int(0, n - 1);
    const herd: Deer[] = [];
    const fur = rng.pick([0x9a6a3e, 0x8a5e38, 0xa87848]);
    for (let i = 0; i < n; i++) {
      const q = makeQuad({ fur, leg: 0x6a4a30, len: 1.5, wid: 0.5, bodyH: 0.62, legH: 0.9, legT: 0.11, neckLen: 0.75, headW: 0.26, headLen: 0.5, tailLen: 0.2, tailColor: 0xf0e8dc, ears: 0.2 });
      box(0.4, 0.3, 0.5, 0xe8dcc8, 0, -0.1, 0, q.torso).scale.set(0.85, 0.5, 0.85); // pale belly patch
      if (i === stag) {
        // Antlers: two thin uprights with a prong each.
        for (const sx of [-1, 1]) {
          box(0.05, 0.5, 0.05, 0xd8c8a8, sx * 0.1, 0.15, -0.02, q.head);
          box(0.05, 0.05, 0.22, 0xd8c8a8, sx * 0.1, 0.45, 0.06, q.head);
          box(0.05, 0.05, 0.2, 0xd8c8a8, sx * 0.1, 0.3, -0.1, q.head);
        }
      }
      q.group.scale.setScalar(rng.range(0.85, 1.0) * (i === stag ? 1.08 : 1));
      const ang = rng.range(0, TAU);
      const r = rng.range(0.5, 3.2);
      const wk = new Walker(w, q, x + Math.cos(ang) * r, z + Math.sin(ang) * r, { speed: rng.range(1.1, 1.5), stride: 0.8, sfx: 'paw', prints: 0.6, home });
      wk.face(wk.x + rng.range(-1, 1), wk.z + rng.range(-1, 1));
      herd.push({ wk, q, mode: 0, timer: rng.range(2, 10), k: rng.range(0, 1), up: false, t2: rng.range(1, 5) });
    }
    const self: Activity = {
      update(dt) {
        if (self.done) return;
        // Wrapping up: finish the current wander, then stand still with heads up, alert and calm.
        const wrap = !!self.ending;
        let calm = wrap;
        for (const d of herd) {
          // Head: graze (down) most of the time, with a look up every few seconds.
          d.t2 -= dt;
          if (d.t2 <= 0) {
            d.up = !d.up;
            d.t2 = d.up ? rng.range(1.5, 3.5) : rng.range(3, 8);
          }
          if (wrap) d.up = true;
          if (wrap && (d.mode !== 0 || d.k > 0.03)) calm = false;
          const want = d.mode === 0 && !d.up ? 1 : 0;
          d.k = lerp(d.k, want, Math.min(1, dt * 2.2));
          d.q.neck.rotation.x = lerp(0.45, 2.5, d.k);
          d.q.head.rotation.x = -0.6 * d.k;
          d.q.tail.rotation.x = -0.35 + Math.sin(d.timer * 3) * 0.04;
          if (d.mode === 0) {
            if (!wrap) d.timer -= dt;
            if (d.timer <= 0) {
              const a = rng.range(0, TAU);
              const r = rng.range(1, (home.rx - 1.2));
              d.wk.goTo(x + Math.cos(a) * r, z + Math.sin(a) * r);
              d.mode = 1;
              d.up = true;
              d.t2 = 2;
            }
          } else if (!d.wk.update(dt)) {
            d.mode = 0;
            d.timer = rng.range(6, 18);
            stride(d.q, 0);
          }
        }
        if (calm) {
          for (const d of herd) {
            d.k = 0;
            d.q.neck.rotation.x = 0.45;
            d.q.head.rotation.x = 0;
          }
          self.done = true;
        }
      },
    };
    return self;
  },
};

// =====================================================================================
// 7. Rabbits
// =====================================================================================

class Rabbit {
  readonly g = new THREE.Group();
  private body = new THREE.Group();
  private earL = new THREE.Group();
  private earR = new THREE.Group();
  x: number;
  z: number;
  y = 0;
  private sx = 0;
  private sz = 0;
  private tx = 0;
  private tz = 0;
  private u = 1;
  private left = 0;
  private wait: number;
  private hx = 0;
  private hz = 1;

  constructor(readonly w: World, rng: RNG, fur: number, x: number, z: number) {
    this.x = x;
    this.z = z;
    this.wait = rng.range(0.5, 4);
    const b = this.body;
    this.g.add(b);
    box(0.3, 0.26, 0.44, fur, 0, 0.04, 0, b);
    box(0.2, 0.2, 0.2, fur, 0, 0.2, 0.26, b);
    box(0.12, 0.12, 0.1, 0xf4f4f8, 0, 0.1, -0.26, b);
    this.earL.position.set(-0.06, 0.38, 0.24);
    this.earR.position.set(0.06, 0.38, 0.24);
    box(0.05, 0.28, 0.06, fur, 0, 0, 0, this.earL);
    box(0.05, 0.28, 0.06, fur, 0, 0, 0, this.earR);
    b.add(this.earL, this.earR);
    this.g.scale.setScalar(rng.range(0.85, 1.1));
    w.scene.add(this.g);
    this.put();
  }

  private put(): void {
    this.w.cam.place(this.g, this.x, this.z, this.y);
  }

  /** Sitting still (not partway through a series of hops). */
  get still(): boolean {
    return this.u >= 1;
  }

  update(dt: number, t: number, rng: RNG, cx: number, cz: number, r: number, ending = false): void {
    if (this.u < 1) {
      this.u = Math.min(1, this.u + dt / 0.36);
      this.x = lerp(this.sx, this.tx, this.u);
      this.z = lerp(this.sz, this.tz, this.u);
      this.y = Math.sin(Math.PI * this.u) * 0.5;
      this.body.rotation.x = lerp(-0.35, 0.3, this.u);
      if (this.u >= 1) {
        this.y = 0;
        this.body.rotation.x = 0;
        // Paired prints: two front paws side by side, two back paws behind.
        const px = this.hz;
        const pz = -this.hx;
        this.w.stamp(this.x + px * 0.1 + this.hx * 0.2, this.z + pz * 0.1 + this.hz * 0.2, 0.45);
        this.w.stamp(this.x - px * 0.1 + this.hx * 0.2, this.z - pz * 0.1 + this.hz * 0.2, 0.45);
        this.w.stamp(this.x + px * 0.07 - this.hx * 0.1, this.z + pz * 0.07 - this.hz * 0.1, 0.45);
        this.w.stamp(this.x - px * 0.07 - this.hx * 0.1, this.z - pz * 0.07 - this.hz * 0.1, 0.45);
        if (rng.chance(0.5)) this.w.sound('paw', this.x);
        if (--this.left > 0) this.go(rng, cx, cz, r);
        else this.wait = rng.range(1.5, 4.5);
      }
    } else {
      this.wait -= dt;
      // Sitting up, ears twitching.
      this.body.rotation.x = -0.2;
      this.earL.rotation.z = 0.12 + Math.max(0, Math.sin(t * 9 + this.sx)) * 0.15;
      this.earR.rotation.z = -0.12;
      if (this.wait <= 0 && !ending) {
        this.left = rng.int(2, 4);
        this.body.rotation.x = 0;
        this.go(rng, cx, cz, r);
      }
    }
    this.put();
  }

  private go(rng: RNG, cx: number, cz: number, r: number): void {
    let ang = rng.range(0, TAU);
    if (Math.hypot(this.x - cx, this.z - cz) > r * 0.6) ang = Math.atan2(cz - this.z, cx - this.x) + rng.range(-0.7, 0.7);
    const d = rng.range(0.7, 1.2);
    this.hx = Math.cos(ang);
    this.hz = Math.sin(ang);
    this.sx = this.x;
    this.sz = this.z;
    this.tx = this.x + this.hx * d;
    this.tz = this.z + this.hz * d;
    this.u = 0;
    this.g.rotation.y = Math.atan2(this.hx, this.hz);
    this.earL.rotation.z = 0.5;
    this.earR.rotation.z = -0.5;
  }
}

/** 1-3 rabbits hopping in short arcs with long pauses, leaving paired prints. */
export const rabbits: ActivityDef = {
  id: 'rabbits',
  radius: 4.5,
  weight: 1.2,
  spawn(w, x, z, rng) {
    const n = rng.int(1, 3);
    const fur = rng.pick([0x9a8470, 0xc8b8a0, 0x8a7a6a, 0xe8e8f0]);
    const list = Array.from({ length: n }, () => new Rabbit(w, rng, fur, x + rng.range(-2, 2), z + rng.range(-2, 2)));
    const self: Activity = {
      update(dt, t) {
        if (self.done) return;
        // Wrapping up: each rabbit finishes its run of hops, then sits still.
        let calm = !!self.ending;
        for (const r of list) {
          r.update(dt, t, rng, x, z, 4, !!self.ending);
          if (!r.still) calm = false;
        }
        if (calm) self.done = true;
      },
    };
    return self;
  },
};

// =====================================================================================
// 8. Fox
// =====================================================================================

/**
 * A trotting fox that pauses by a vole's hole. The vole comes out and forages; the
 * fox watches, creeps up and pounces on it. Either the vole bolts down its hole
 * (the fox sniffs at it and trots on) or the fox carries it off in its mouth.
 */
export const fox: ActivityDef = {
  id: 'fox',
  radius: 1.2,
  weight: 1,
  spawn(w, x, z, rng, home) {
    const fur = rng.pick([0xc8642a, 0xb8561f, 0xd9803a]);
    const q = makeQuad({ fur, leg: 0x2a2020, len: 0.95, wid: 0.34, bodyH: 0.36, legH: 0.42, legT: 0.09, neckLen: 0.2, headW: 0.26, headLen: 0.36, tailLen: 0.7, tailW: 0.22, ears: 0.18 });
    box(0.24, 0.24, 0.2, 0xf4f4f8, 0, -0.12, -0.7 - 0.1, q.tail); // white tail tip
    q.neck.rotation.x = 0.35;
    const wk = new Walker(w, q, x, z, { speed: rng.range(2.4, 3.1), stride: 0.7, sfx: 'paw', prints: 0.55, home });
    const spray = new Spray(w);
    // The vole's hole, a little way off in free snow.
    let vole: Vole | null = null;
    for (let i = 0; i < 8 && !vole; i++) {
      const a = rng.range(0, TAU);
      const d = rng.range(2.5, 4);
      const hx = x + Math.cos(a) * d;
      const hz = z + Math.sin(a) * d;
      if (w.isFree(hx, hz, 0.6)) vole = new Vole(w, rng, hx, hz);
    }
    let st = 0; // 0 trot, 1 pause, 2 stalk, 3 leap, 4 recover, 5 watch the vole forage, 6 sniff the hole
    let timer = rng.range(0, 2);
    let u = 0;
    let sx = 0;
    let sz = 0;
    let ex = 0;
    let ez = 0;
    let phase = 0;
    let caught = false;
    let hunted = false; // a hunt has happened: the vole stays in its hole afterwards
    const goal = rng.chance(0.5); // outcome fixed up front: true = the vole gets away
    const next = () => {
      const p = w.spot(2, rng);
      if (p) wk.goTo(p.x, p.z);
      st = 0;
      q.torso.rotation.x = 0;
      q.torso.position.y = q.legH;
    };
    /** Trot toward a spot beside the hole, as if having caught a scent. */
    const toHole = () => {
      if (!vole) return next();
      const a = Math.atan2(wk.z - vole.hz0, wk.x - vole.hx0);
      wk.goTo(vole.hx0 + Math.cos(a) * 3.3, vole.hz0 + Math.sin(a) * 3.3);
      st = 0;
    };
    const stand = () => {
      q.torso.rotation.x = 0;
      q.torso.position.y = q.legH;
      stride(q, 0);
    };
    let first = true;
    const self: Activity = {
      update(dt) {
        if (self.done) return;
        spray.update(dt);
        q.tail.rotation.x = -0.35 + Math.sin(wk.x * 2 + wk.z) * 0.06;
        if (st === 0) {
          if (!wk.update(dt)) {
            st = 1;
            timer = rng.range(1.2, 3);
          }
        } else if (st === 1) {
          if (self.ending) {
            // Wrapping up at a pause: standing, tail still.
            self.done = true;
            return;
          }
          timer -= dt;
          if (timer <= 0) {
            if (vole && !hunted && vole.safe && Math.hypot(wk.x - vole.hx0, wk.z - vole.hz0) < 4.5) {
              st = 5;
              timer = rng.range(2.5, 4);
              wk.face(vole.hx0, vole.hz0);
              q.neck.rotation.x = 0.1;
            } else if (vole && !hunted && first) {
              first = false;
              toHole();
            } else next();
          }
        } else if (st === 5) {
          // The vole pops out and forages; the fox freezes and watches it.
          if (!vole) return next();
          if (vole.safe) vole.emerge(dt);
          else vole.forage(dt);
          if (vole.up) {
            wk.face(vole.x, vole.z);
            q.torso.position.y = q.legH - 0.06;
            timer -= dt;
          }
          if (timer <= 0 || self.ending) {
            if (self.ending) {
              // The vole is left to go home; nothing is chased.
              vole.freeze();
              st = 6;
              timer = 0;
            } else {
              st = 2;
              timer = rng.range(0.3, 0.7);
              caught = !goal;
              q.torso.rotation.x = -0.15;
            }
          }
        } else if (st === 2) {
          // Creep up on the vole, low and slow, until the pounce is in reach.
          if (!vole || !vole.up) return next();
          vole.forage(dt, 1.0);
          const dx = vole.x - wk.x;
          const dz = vole.z - wk.z;
          const d = Math.hypot(dx, dz);
          wk.face(vole.x, vole.z);
          q.torso.position.y = q.legH - 0.1;
          q.torso.rotation.x = -0.15;
          q.neck.rotation.x = 0.1;
          if (d > 1.4) {
            const s = Math.min(d - 1.4, 0.9 * dt);
            wk.x += (dx / d) * s;
            wk.z += (dz / d) * s;
            phase += dt * 5;
            stride(q, Math.sin(phase) * 0.35);
            wk.place();
          } else {
            stride(q, 0);
            timer -= dt;
            if (timer <= 0) {
              st = 3;
              u = 0;
              sx = wk.x;
              sz = wk.z;
              ex = vole.x;
              ez = vole.z;
              if (caught) vole.freeze();
            }
          }
        } else if (st === 3) {
          if (vole && !caught) vole.bolt(dt); // it feels the shadow and runs
          u = Math.min(1, u + dt / 0.5);
          wk.x = lerp(sx, ex, u);
          wk.z = lerp(sz, ez, u);
          wk.place(Math.sin(Math.PI * u) * 0.9);
          q.torso.rotation.x = lerp(-0.4, 0.8, u);
          stride(q, -0.5);
          if (u >= 1) {
            w.sound('puff', wk.x);
            w.stamp(wk.x, wk.z, 0.8, 1);
            spray.burst(wk.x, wk.z, 0.2, rng);
            wk.place();
            st = 4;
            timer = rng.range(0.8, 1.4);
            q.torso.position.y = q.legH - 0.1;
            hunted = true;
            if (vole && caught) {
              // Up in its jaws: the vole rides on the fox's muzzle from now on.
              vole.grab(q.head, 0, -0.08, 0.34, Math.PI / 2);
              q.neck.rotation.x = 0.05;
            }
          }
        } else if (st === 4) {
          if (vole && !caught && !vole.safe) {
            vole.bolt(dt);
            timer = Math.max(timer, 0.4);
          }
          timer -= dt;
          if (timer <= 0) {
            stand();
            if (caught) {
              // The catch is its outcome: off with it, out of the view.
              self.done = true;
            } else if (self.ending) {
              self.done = true;
            } else {
              st = 6;
              timer = rng.range(1.2, 2);
              if (vole) wk.face(vole.hx0, vole.hz0);
            }
          }
        } else if (st === 6) {
          // Sniff at the empty hole, then move on.
          if (vole && !vole.safe) vole.bolt(dt);
          q.neck.rotation.x = 0.5;
          timer -= dt;
          if (timer <= 0 && (!vole || vole.safe)) {
            q.neck.rotation.x = 0.35;
            if (self.ending) self.done = true;
            else next();
          }
        }
      },
    };
    return self;
  },
};

// =====================================================================================
// 9. Flock of small birds
// =====================================================================================

/** Birds fly in from the edge together, land and peck for a while, then all take off. */
export const birdFlock: ActivityDef = {
  id: 'bird-flock',
  radius: 4.5,
  weight: 1,
  spawn(w, x, z, rng) {
    const n = rng.int(5, 9);
    const birds: Bird[] = [];
    const delay = new Float32Array(n);
    const flown = new Uint8Array(n);
    const reach = () => Math.max(w.cam.hx, w.cam.hz) + 6; // beyond the edge of the view, wherever the camera is now
    const edgeX = (s: number, extra: number) => w.cam.target.x + s * (reach() + extra);
    let side = rng.chance(0.5) ? 1 : -1;
    const col = rng.pick([0x8a6a4a, 0x6a7a8a, 0x3a3a44, 0xd8b84a]);
    for (let i = 0; i < n; i++) {
      const b = new Bird(w, rng, rng.chance(0.2) ? 0xc2302e : col, edgeX(side, rng.range(0, 4)), z + rng.range(-6, 2));
      b.g.visible = false; // away, out of sight, until it flies in
      birds.push(b);
    }
    let st = 0; // 0 away, 1 landing, 2 feeding, 3 leaving
    let timer = rng.range(2, 14);
    const self: Activity = {
      update(dt, t) {
        if (self.done) return;
        if (st === 0) {
          // Still away (out of sight): nothing to wrap up.
          if (self.ending) {
            self.done = true;
            return;
          }
          timer -= dt;
          if (timer <= 0) {
            st = 1;
            for (let i = 0; i < n; i++) {
              delay[i] = rng.range(0, 1.5);
              flown[i] = 0;
              birds[i].x = edgeX(side, rng.range(0, 4));
              birds[i].z = z + rng.range(-8, 2);
              birds[i].rest = 0;
              birds[i].g.visible = true;
            }
          }
        } else if (st === 1) {
          let done = true;
          for (let i = 0; i < n; i++) {
            if (!flown[i]) {
              done = false;
              delay[i] -= dt;
              if (delay[i] <= 0) {
                flown[i] = 1;
                birds[i].flyTo(x + rng.range(-3.5, 3.5), z + rng.range(-1.8, 1.8), 3);
              }
            } else if (birds[i].busy) done = false;
          }
          if (done) {
            st = 2;
            timer = rng.range(12, 30);
          }
        } else if (st === 2) {
          timer -= dt;
          for (const b of birds) b.think(rng, x, z, 3.6, 1.9);
          if (timer <= 0 || self.ending) {
            st = 3;
            side = rng.chance(0.5) ? 1 : -1;
            for (let i = 0; i < n; i++) {
              delay[i] = rng.range(0, 0.8);
              flown[i] = 0;
            }
          }
        } else {
          let done = true;
          for (let i = 0; i < n; i++) {
            if (!flown[i]) {
              done = false;
              delay[i] -= dt;
              if (delay[i] <= 0) {
                flown[i] = 1;
                birds[i].peck = 0;
                birds[i].out = false;
                birds[i].flyTo(edgeX(side, rng.range(0, 4)), z - rng.range(2, 8), 5);
              }
            } else if (birds[i].busy) done = false;
          }
          if (done) {
            st = 0;
            timer = rng.range(20, 60);
            for (const b of birds) b.g.visible = false;
            // Wrapping up: the flock has flown off, everyone is gone.
            if (self.ending) self.done = true;
          }
        }
        for (const b of birds) b.update(dt, t);
      },
    };
    return self;
  },
};

// =====================================================================================
// 10. Carolers
// =====================================================================================

/**
 * At night a soft arc of 3-5 singers with glowing lanterns sways together; by day they
 * stroll as a loose group. No sound at all.
 */
export const carolers: ActivityDef = {
  id: 'carolers',
  radius: 3.4,
  weight: 1,
  spawn(w, x, z, rng, home) {
    const n = rng.int(3, 5);
    const glow = new Glow(0xffc060, 0.3);
    const singers = Array.from({ length: n }, () => {
      const fig = makeFigure(rng, { scale: rng.chance(0.2) ? 0.78 : 1, hatStyle: rng.pick<HatStyle>(['beanie', 'bobble', 'santa']), coat: rng.pick(COATS) });
      lantern(fig.armR, glow.mat, 0, -0.78, 0.05);
      return new Walker(w, fig, x + rng.range(-1.5, 1.5), z + rng.range(-0.5, 0.5), { speed: rng.range(1.5, 1.9), sfx: 'snow', home });
    });
    let cx = x;
    let cz = z;
    let night = false;
    let walkPause = rng.range(0, 6);
    const slots = (gx: number, gz: number) => {
      singers.forEach((s, i) => {
        const a = (i - (n - 1) / 2) * 0.55;
        s.goTo(gx + Math.sin(a) * 2.3, gz + (1 - Math.cos(a)) * 2);
      });
    };
    slots(cx, cz);
    let amp = 1; // sway strength: eased to 0 when wrapping up, so the song winds down
    const self: Activity = {
      update(dt, t) {
        if (self.done) return;
        const nowNight = w.night > (night ? 0.4 : 0.55);
        if (nowNight !== night) {
          night = nowNight;
          if (night) {
            cx = x;
            cz = z;
            slots(cx, cz);
          } else walkPause = rng.range(1, 5);
        }
        glow.set(w.night);
        let moving = false;
        for (const s of singers) if (s.update(dt)) moving = true;
        if (!moving) {
          if (night) {
            // Face the audience (toward the viewer) and sway in unison, lanterns lifted.
            if (self.ending) amp = Math.max(0, amp - dt / 1.5);
            singers.forEach((s, i) => {
              s.face(s.x, s.z + 6);
              s.fig.torso.rotation.z = Math.sin(t * 1.6) * 0.07 * amp;
              s.fig.armR.rotation.x = (-0.9 + Math.sin(t * 1.6) * 0.1) * amp;
              s.fig.armL.rotation.x = (i % 2 ? -0.4 : 0) * amp;
            });
            if (self.ending && amp <= 0) self.done = true;
          } else if (self.ending) {
            // Daytime stroll: they have stopped, so just stand.
            for (const s of singers) s.fig.torso.rotation.z = 0;
            self.done = true;
          } else {
            walkPause -= dt;
            if (walkPause <= 0) {
              const p = w.spot(3, rng);
              if (p) slots(p.x, p.z);
              walkPause = rng.range(4, 10);
            }
            for (const s of singers) s.fig.torso.rotation.z = 0;
          }
        } else for (const s of singers) s.fig.torso.rotation.z = 0;
      },
    };
    return self;
  },
};

// =====================================================================================
// 11. Lantern walker
// =====================================================================================

/** One person on a slow loop, a lantern swinging from one hand (brighter after dusk). */
export const lanternWalker: ActivityDef = {
  id: 'lantern-walker',
  radius: 6,
  weight: 1,
  at: (w, rng) => tripAt(w, rng, 6, 6, 12),
  spawn(w, x, z, rng) {
    // A slow one-way walk between two real places (or across the clearing), the lantern swinging, ending with it set down.
    const leg = tripLeg(w, x, z);
    const half = leg?.half ?? rng.range(4.6, 5.4);
    const yaw = leg?.yaw ?? rng.range(0, TAU);
    const cy = Math.cos(yaw);
    const sy = Math.sin(yaw);
    const N = 6;
    const glow = new Glow(0xffc060, 0.3);
    const fig = makeFigure(rng, { hatStyle: rng.pick<HatStyle>(['beanie', 'bobble', 'hood']) });
    const lan = lantern(fig.armR, glow.mat, 0, -0.78, 0.05);
    let i = 0;
    const pt = (k: number) => {
      const f = k / N;
      const a = (2 * f - 1) * half;
      const b = Math.sin(f * TAU) * 0.7;
      return { x: x + cy * a - sy * b, z: z + sy * a + cy * b };
    };
    const start = pt(0);
    const p = new Pacer(w, fig, start.x, start.z, { speed: rng.range(1.2, 1.5), stride: 0.55 });
    const nx = pt(1);
    p.goTo(nx.x, nx.z);
    let lowerT = -1; // >= 0 while lowering the lantern at the end
    let a0 = 0;
    let l0 = 0;
    const self: Activity = {
      update(dt, t) {
        if (self.done) return;
        glow.set(w.night);
        if (lowerT >= 0) {
          // Wrapping up at a waypoint: the lantern comes down and stops swinging.
          lowerT += dt;
          const u = ease(Math.min(1, lowerT / 0.7));
          fig.armR.rotation.x = a0 * (1 - u);
          lan.rotation.z = l0 * (1 - u);
          if (lowerT >= 0.7) self.done = true;
          return;
        }
        if (p.arrived && (self.ending || i >= N - 1)) {
          lowerT = 0;
          a0 = fig.armR.rotation.x;
          l0 = lan.rotation.z;
          return;
        }
        if (p.arrived) {
          i++;
          const q = pt(i + 1);
          p.goTo(q.x, q.z);
        }
        p.update(dt);
        fig.armR.rotation.x = -0.45 + Math.sin(t * 2.2) * 0.1; // held out a little, swinging
        lan.rotation.z = Math.sin(t * 2.5) * 0.15;
      },
    };
    return self;
  },
};

// =====================================================================================
// 12. Horse-drawn sleigh
// =====================================================================================

const sleighLane = (lane: number) => {
  const ph = lane * 1.3;
  return { z: (x: number) => lane + Math.sin(x * 0.1 + ph) * 2, slope: (x: number) => Math.cos(x * 0.1 + ph) * 0.2 };
};

/**
 * Crosses the view along a gentle curve. Horse, shafts, sleigh and passengers are one
 * rigid group turned to follow the curve; bells chime every couple of seconds.
 * `at` picks a lane with the fewest obstacles so it doesn't drive through trees.
 */
export const sleigh: ActivityDef = {
  id: 'sleigh',
  radius: 3,
  weight: 0.7,
  at(w, rng) {
    const bz = Math.min(w.cam.hz, w.bounds.z) - 7;
    if (bz <= 0) return null;
    let best = 1e9;
    let lane = 0;
    for (let c = 0; c < 14; c++) {
      const l = rng.range(-bz, bz);
      const f = sleighLane(l);
      let bad = 0;
      for (let x = -w.cam.hx; x <= w.cam.hx; x += 2) if (!w.isFree(x, f.z(x), 1.8)) bad++;
      if (bad < best) {
        best = bad;
        lane = l;
      }
    }
    return { x: 0, z: lane };
  },
  spawn(w, _x, lane, rng) {
    const path = sleighLane(lane);
    const dir = rng.chance(0.5) ? 1 : -1;
    const L = w.cam.hx + 9;
    const speed = rng.range(2.6, 3.4);
    const rig = new THREE.Group();
    rig.visible = false;
    w.scene.add(rig);
    // Sleigh: runners with upturned tips, red body, gold rim, seat back.
    for (const sx of [-0.55, 0.55]) {
      box(0.1, 0.14, 2.3, 0x3a2c2c, sx, 0, 0, rig);
      box(0.1, 0.26, 0.2, 0x3a2c2c, sx, 0.08, 1.2, rig);
      box(0.1, 0.2, 0.12, 0x3a2c2c, sx, 0.14, 0.3, rig);
    }
    box(1.3, 0.45, 1.7, 0xb5323a, 0, 0.14, -0.1, rig);
    box(1.34, 0.06, 1.74, 0xd9a23a, 0, 0.57, -0.1, rig);
    box(1.3, 0.7, 0.12, 0x8a2a30, 0, 0.6, -0.9, rig);
    box(1.3, 0.5, 0.1, 0xb5323a, 0, 0.6, 0.8, rig);
    // Passengers sit knees forward; a blanket over their laps.
    const folk: Figure[] = [];
    const seats: [number, number][] = [[0, 0.3], [-0.36, -0.45], [0.36, -0.45]];
    const people = rng.int(2, 3);
    for (let i = 0; i < people; i++) {
      const f = makeFigure(rng, { scale: i === 0 ? 0.95 : rng.range(0.7, 0.95), hatStyle: rng.pick<HatStyle>(['beanie', 'bobble', 'hood', 'santa']) });
      sit(f, 0);
      f.group.position.set(seats[i][0], 0.32, seats[i][1]);
      if (i === 0) arms(f, -1.1);
      rig.add(f.group);
      folk.push(f);
    }
    box(0.9, 0.12, 0.6, rng.pick([0x2f7f86, 0x7c4a86, 0xd9a23a]), 0, 0.58, -0.05, rig);
    // Horse out front, with a blanket, shafts and reins.
    const horse = makeQuad({ fur: rng.pick([0x6a4a30, 0x3a2a24, 0xa88860]), leg: 0x2a2020, len: 1.9, wid: 0.6, bodyH: 0.8, legH: 1.1, legT: 0.14, neckLen: 0.9, headW: 0.3, headLen: 0.6, tailLen: 0.8, tailW: 0.16, tailColor: 0x2a2020, ears: 0.2 });
    box(0.64, 0.07, 0.8, 0xc2453f, 0, 0.8, 0, horse.torso);
    for (const sx of [-1, 1]) box(0.1, 0.1, 0.1, 0xffd24a, sx * 0.32, 0.8, 0.4, horse.torso);
    box(0.2, 0.5, 0.06, 0x2a2020, 0, 0.1, 0, horse.neck); // mane
    horse.neck.rotation.x = 0.55;
    horse.head.rotation.x = 0.1;
    horse.group.position.set(0, 0, 3.0);
    rig.add(horse.group);
    for (const sx of [-0.45, 0.45]) box(0.05, 0.06, 2.2, WOOD, sx, 0.75, 1.5, rig);
    box(0.03, 0.03, 2.3, 0x3a2c2c, 0, 1.0, 1.9, rig);
    let s = -L;
    let wait = rng.range(1, 15);
    let chime = 0;
    let phase = 0;
    const self: Activity = {
      update(dt) {
        if (self.done) return;
        if (wait > 0) {
          // Off stage: nothing to wrap up.
          if (self.ending) {
            self.done = true;
            return;
          }
          wait -= dt;
          if (wait <= 0) {
            s = -L;
            rig.visible = true;
          }
          return;
        }
        s += speed * dt;
        const wx = dir * s;
        const wz = path.z(wx);
        const sl = path.slope(wx);
        const hx = dir;
        const hz = dir * sl;
        w.cam.place(rig, wx, wz);
        rig.rotation.y = Math.atan2(hx, hz);
        const hl = Math.hypot(hx, hz);
        // Runner lines: two stamps just behind the sleigh centre.
        w.stamp(wx + (hz / hl) * 0.55 - (hx / hl) * 0.2, wz - (hx / hl) * 0.55 - (hz / hl) * 0.2, 0.7);
        w.stamp(wx - (hz / hl) * 0.55 - (hx / hl) * 0.2, wz + (hx / hl) * 0.55 - (hz / hl) * 0.2, 0.7);
        phase += (speed * dt * Math.PI) / 0.9;
        stride(horse, Math.sin(phase) * 0.5);
        horse.neck.rotation.x = 0.55 + Math.sin(phase * 2) * 0.05;
        chime -= dt;
        if (chime <= 0) {
          chime = rng.range(1.8, 2.6);
          if (Math.abs(wx) < w.cam.hx) w.sound('chime', wx);
        }
        if (s > L) {
          // Crossing complete (it keeps going until off screen): the story is told.
          rig.visible = false;
          wait = rng.range(30, 80);
          self.done = true;
        }
      },
    };
    return self;
  },
};

// =====================================================================================
// 13. Photographer with tripod
// =====================================================================================

/** Walks to a spot, sets up a tripod, takes pictures (small white flash), packs up, moves on. */
export const photographer: ActivityDef = {
  id: 'photographer',
  radius: 1.5,
  weight: 1,
  spawn(w, x, z, rng, home) {
    const fig = makeFigure(rng, { hatStyle: rng.pick<HatStyle>(['beanie', 'cap', 'hood']) });
    const wk = new Walker(w, fig, x, z, { speed: rng.range(1.5, 2), sfx: 'snow', home });
    const tri = new THREE.Group();
    const legs: THREE.Group[] = [];
    for (let i = 0; i < 3; i++) {
      const pv = new THREE.Group();
      pv.position.y = 1.15;
      pv.rotation.y = (i / 3) * TAU;
      const inner = new THREE.Group();
      inner.rotation.x = 0.28;
      pv.add(inner);
      legs.push(inner);
      box(0.05, 1.15, 0.05, 0x3a3a44, 0, -1.15, 0, inner);
      tri.add(pv);
    }
    box(0.4, 0.28, 0.3, DARK, 0, 1.15, 0, tri);
    box(0.14, 0.14, 0.18, 0x111118, 0, 1.2, 0.22, tri);
    const flashMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const flash = box(0.22, 0.22, 0.22, flashMat, 0, 1.45, 0.05, tri);
    flash.castShadow = false;
    flash.visible = false;
    // The tripod is carried folded on the back; at a spot it is lifted off and
    // its legs open out, and before moving on it folds up and goes back on the shoulder.
    const spread = (u: number) => legs.forEach((l) => (l.rotation.x = lerp(0.03, 0.28, u)));
    const carryIt = () => {
      tri.parent?.remove(tri);
      fig.torso.add(tri);
      tri.position.set(0.22, -0.55, -0.42);
      tri.rotation.set(0.12, 0, 0);
      tri.scale.setScalar(0.75);
      spread(0);
    };
    const setDown = () => {
      tri.parent?.remove(tri);
      w.scene.add(tri);
      tri.rotation.set(0.12, Math.atan2(wk.hx, wk.hz), 0);
      lay(0);
    };
    // open 0: slung at the photographer's back; open 1: standing on the snow in front.
    const lay = (open: number) => {
      tri.scale.setScalar(lerp(0.75, 1, open));
      tri.rotation.x = 0.12 * (1 - open);
      w.cam.place(tri, wk.x - wk.hx * 0.4 * (1 - open) + wk.hx * open, wk.z - wk.hz * 0.4 * (1 - open) + wk.hz * open, (1 - open) * 0.5);
    };
    carryIt();
    let st = 0; // 0 walk, 1 shooting, 2 opening the tripod, 3 folding it
    let timer = rng.range(0, 3);
    let nextShot = 2;
    let flashT = 0;
    let anim = 0;
    const go = () => {
      let p = w.spot(2, rng);
      for (let i = 0; i < 6 && p && Math.hypot(p.x - wk.x, p.z - wk.z) > 14; i++) p = w.spot(2, rng);
      if (p) wk.goTo(p.x, p.z);
      st = 0;
      bend(fig, 0);
      arms(fig, 0);
    };
    const fold = () => {
      st = 3;
      anim = 0;
    };
    const self: Activity = {
      update(dt) {
        if (self.done) return;
        if (flashT > 0) {
          flashT -= dt;
          if (flashT <= 0) flash.visible = false;
        }
        if (st === 2 || st === 3) {
          // Unfolding at the spot / folding before leaving (or when asked to wrap up).
          anim += dt;
          const u = ease(Math.min(1, anim / 0.9));
          const open = st === 2 ? u : 1 - u;
          spread(open);
          lay(open);
          bend(fig, 0.2 * open + 0.25 * Math.sin(u * Math.PI), 0.0);
          arms(fig, -1.1 * open - 0.5 * Math.sin(u * Math.PI) * (1 - open));
          if (anim >= 0.9) {
            if (st === 2) {
              st = 1;
              timer = rng.range(10, 22);
              nextShot = rng.range(1.5, 3.5);
              bend(fig, 0.2);
              arms(fig, -1.1);
            } else {
              carryIt();
              bend(fig, 0);
              arms(fig, 0);
              if (self.ending) self.done = true;
              else go();
            }
          }
          return;
        }
        if (st === 0) {
          if (timer > 0) {
            if (self.ending) {
              self.done = true;
              return;
            }
            timer -= dt;
            if (timer <= 0) go();
            return;
          }
          if (self.ending && !wk.update(dt)) {
            // Arrived but asked to stop: no set-up, just stand.
            self.done = true;
            return;
          }
          if (self.ending) return;
          if (!wk.update(dt)) {
            // Frame the decorated tree if there is one, else a random view.
            const tr = w.places.tree;
            if (tr && rng.chance(0.5) && Math.hypot(tr.x - wk.x, tr.z - wk.z) > 3) wk.face(tr.x, tr.z);
            else {
              const a = rng.range(0, TAU);
              wk.face(wk.x + Math.cos(a), wk.z + Math.sin(a));
            }
            setDown();
            spread(0);
            st = 2;
            anim = 0;
          }
        } else {
          if (self.ending && flashT <= 0) return fold();
          timer -= dt;
          nextShot -= dt;
          if (nextShot <= 0) {
            nextShot = rng.range(3, 6);
            flash.visible = true;
            flashT = 0.12;
            w.sound('tap', wk.x);
          }
          if (timer <= 0) fold();
        }
      },
    };
    return self;
  },
};

// =====================================================================================
// 14. Painter at an easel
// =====================================================================================

const COLS = 8;
const ROWS = 10;

/** A canvas that gains one coloured pixel at a time: sky, hills, a fir, snow, a lit window. */
export const painter: ActivityDef = {
  id: 'painter',
  radius: 2.4,
  weight: 1,
  spawn(w, x, z, rng) {
    const rig = rigAt(w, x, z, rng.range(-0.5, 0.5));
    const skies = [[0xf4a87a, 0xf9d29a, 0x9ac8e8], [0x8ab4e8, 0xb0d0f0, 0xd8e8f8], [0x6a5a9a, 0xc87a8a, 0xf0b080]];
    const fig = makeFigure(rng, { hatStyle: rng.pick<HatStyle>(['beanie', 'cap', 'bobble']), coat: rng.pick(COATS) });
    fig.group.position.set(0, 0, 0.85);
    fig.group.rotation.y = Math.PI; // faces the easel, so the viewer sees the canvas
    rig.add(fig.group);
    box(0.34, 0.04, 0.26, 0xc89a50, 0, -0.8, 0.1, fig.armL);
    // Easel: two front legs, a back leg, a shelf, the canvas.
    box(0.07, 2.2, 0.07, WOOD, -0.45, 0, 0.05, rig);
    box(0.07, 2.2, 0.07, WOOD, 0.45, 0, 0.05, rig);
    const back = box(0.07, 2.1, 0.07, WOOD, 0, 0, -0.5, rig);
    back.rotation.x = -0.25;
    box(1.0, 0.05, 0.2, WOOD, 0, 0.95, 0.12, rig);
    box(1.0, 1.2, 0.06, 0xf4efe4, 0, 1.0, 0, rig);
    const cells: THREE.Mesh[] = [];
    const cs = 0.11;
    let scheme = skies[0];
    let treeCol = 3;
    const colour = (i: number, j: number): number => {
      const v = j / (ROWS - 1);
      if (v < 0.35) return scheme[Math.min(2, Math.floor((v / 0.35) * 3))];
      if (j >= 3 && j <= 7 && Math.abs(i - treeCol) <= (j - 3) * 0.55) return rng.pick([0x2f5a3a, 0x3f6a4a]);
      if (v < 0.55) return rng.pick([0x4a6a8a, 0x5a7a9a]);
      if (rng.chance(0.07)) return rng.pick([0xffd24a, 0xc2453f]);
      return rng.pick([0xeef2ff, 0xcfe0f4, 0xf8faff]);
    };
    for (let j = 0; j < ROWS; j++) {
      for (let i = 0; i < COLS; i++) {
        const m = box(cs, cs, 0.03, 0xffffff, -0.44 + (i + 0.5) * cs, 2.1 - (j + 1) * cs + 0.02, 0.04, rig);
        m.castShadow = false;
        m.visible = false;
        cells.push(m);
      }
    }
    const order: number[] = [];
    const recolor = () => {
      scheme = rng.pick(skies);
      treeCol = rng.int(2, 5);
      order.length = 0;
      for (let j = 0; j < ROWS; j++) {
        const row = Array.from({ length: COLS }, (_, i) => j * COLS + i);
        for (let i = row.length - 1; i > 0; i--) {
          const k = rng.int(0, i);
          [row[i], row[k]] = [row[k], row[i]];
        }
        order.push(...row);
      }
      cells.forEach((c, idx) => {
        c.material = lam(colour(idx % COLS, Math.floor(idx / COLS)));
        c.visible = false;
      });
    };
    recolor();
    let done = 0;
    let dab = rng.range(1, 3);
    let stepT = -1; // >= 0 once the picture is finished: step back from the easel
    let a0 = 0;
    let a1 = 0;
    let z1 = 0;
    const self: Activity = {
      update(dt, t) {
        if (self.done) return;
        if (stepT >= 0) {
          // Picture finished: lower the brush and palette, step back to look at it.
          stepT += dt;
          const u = Math.min(1, stepT / 1.2);
          const e = ease(u);
          bend(fig, 0.08 * (1 - e));
          arms(fig, a0 * (1 - e), a1 * (1 - e));
          fig.armR.rotation.z = z1 * (1 - e);
          fig.group.position.z = lerp(0.85, 1.7, e);
          const sw = Math.sin(u * Math.PI * 3) * 0.3 * Math.sin(u * Math.PI);
          fig.legL.rotation.x = sw;
          fig.legR.rotation.x = -sw;
          if (u >= 1) {
            fig.legL.rotation.x = fig.legR.rotation.x = 0;
            self.done = true;
          }
          return;
        }
        dab -= dt;
        if (dab <= 0) {
          // Asked to wrap up: the last strokes go on quickly, so the picture is finished.
          dab = self.ending ? 0.04 : rng.range(1.1, 2.4);
          cells[order[done]].visible = true;
          if (++done >= cells.length) {
            stepT = 0;
            a0 = fig.armL.rotation.x;
            a1 = fig.armR.rotation.x;
            z1 = fig.armR.rotation.z;
          }
        }
        // Brush hand: small circling strokes toward the canvas; the other arm holds the palette.
        bend(fig, 0.08);
        arms(fig, -0.9, -1.55 + Math.sin(t * 2.3) * 0.12);
        fig.armR.rotation.z = Math.sin(t * 1.7) * 0.12;
      },
    };
    return self;
  },
};

// =====================================================================================
// 15. Cocoa stand
// =====================================================================================

interface Customer {
  wk: Walker;
  cup: THREE.Mesh;
  st: number; // 0 wander, 1 to stand, 2 drinking, 3 at the counter waiting for a cup, 4 settled, 5 walking back with the empty cup, 6 setting it down
  timer: number;
  given: boolean;
}

/** A striped-awning stall with a vendor and steaming pot; customers walk up, take a cup, wander off. */
export const cocoaStand: ActivityDef = {
  id: 'cocoa-stand',
  radius: 4,
  weight: 1,
  spawn(w, x, z, rng, home) {
    const rig = rigAt(w, x, z);
    const stripe = rng.pick([0xc2453f, 0x2f7f86, 0x3f7a4a]);
    box(2.6, 0.95, 1.0, 0x8a5a3a, 0, 0, 0, rig);
    box(2.8, 0.1, 1.2, 0xa8754a, 0, 0.95, 0, rig);
    for (const sx of [-1.3, 1.3]) {
      box(0.1, 2.5, 0.1, WOOD, sx, 0, 0.55, rig);
      box(0.1, 2.9, 0.1, WOOD, sx, 0, -0.6, rig);
    }
    const awn = new THREE.Group();
    awn.position.set(0, 2.75, 0);
    awn.rotation.x = 0.25;
    rig.add(awn);
    for (let i = 0; i < 8; i++) box(0.36, 0.08, 1.9, i % 2 ? 0xf2f2f8 : stripe, (i - 3.5) * 0.36, 0, 0, awn);
    box(2.9, 0.12, 0.08, stripe, 0, 2.72, 0.95, rig); // valance
    box(0.5, 0.35, 0.5, 0x3a3a44, 0.7, 1.05, -0.05, rig); // the pot
    // Clean cups stand on the counter; used ones come back to a stack and are rinsed, one at a time, to the clean rack.
    const cl: THREE.Vector3[] = [];
    const us: THREE.Vector3[] = [];
    const cleanG = new THREE.Group();
    const usedG = new THREE.Group();
    rig.add(cleanG, usedG);
    for (let i = 0; i < 6; i++) {
      cl.push(new THREE.Vector3(-1.0 + (i % 3) * 0.22, 1.05 + Math.floor(i / 3) * 0.18, 0.1));
      box(0.14, 0.18, 0.14, 0xf2f2f8, cl[i].x, cl[i].y, cl[i].z, cleanG);
      us.push(new THREE.Vector3(0.12, 1.05 + i * 0.12, 0.2));
      box(0.14, 0.12, 0.14, 0xd8c8b0, us[i].x, us[i].y, us[i].z, usedG);
    }
    const P = rig.position;
    const slotOf = (list: THREE.Vector3[]) => (i: number, out: THREE.Vector3) => out.set(P.x + list[Math.min(i, 5)].x, list[Math.min(i, 5)].y + 0.09, P.z + list[Math.min(i, 5)].z);
    const clean = new Stock({ name: 'cups', x, z, cap: 6, n: rng.int(3, 6), show: (n) => reveal(cleanG, n), slot: slotOf(cl) });
    const used = new Stock({ name: 'used-cups', x, z, cap: 6, n: 0, show: (n) => reveal(usedG, n), slot: slotOf(us) });
    const token = () => {
      const m = box(0.14, 0.18, 0.14, 0xf2f2f8);
      m.visible = false;
      w.scene.add(m);
      return new Hop(m, 0.7, 0.5);
    };
    const hServe = token();
    const hBack = token();
    const hWash = token();
    const V = new THREE.Vector3();
    const V2 = new THREE.Vector3();
    let washT = 3;
    let backFrom = -1;
    const steam = [0, 1, 2].map(() => box(0.2, 0.2, 0.2, 0xffffff, 0.7, 0, -0.05, rig));
    steam.forEach((s) => (s.castShadow = false));
    const vendor = makeFigure(rng, { round: rng.chance(0.4), hatStyle: rng.pick<HatStyle>(['bobble', 'beanie', 'santa']), apron: 0xf2f2f8 });
    vendor.group.position.set(0, 0, -1.05);
    rig.add(vendor.group);
    const cn = rng.int(1, 2);
    const cust: Customer[] = [];
    for (let i = 0; i < cn; i++) {
      const fig = makeFigure(rng, { scale: rng.chance(0.25) ? 0.75 : 1 });
      const cup = box(0.14, 0.18, 0.14, 0xf2f2f8, 0, -0.8, 0.02, fig.armR);
      cup.visible = false;
      const wk = new Walker(w, fig, x + rng.range(-3, 3), z + rng.range(2.5, 4), { speed: rng.range(1.4, 1.9), sfx: 'snow', home });
      cust.push({ wk, cup, st: 0, timer: rng.range(3, 20), given: false });
    }
    let serving = -1;
    let fade = -1; // >= 0 once every customer is settled: the vendor eases down
    const self: Activity = {
      update(dt, t) {
        if (self.done) return;
        // Steam: three cubes rise, shrink and restart out of phase.
        steam.forEach((s, i) => {
          const u = (t * 0.35 + i / 3) % 1;
          s.position.set(0.7 + Math.sin(u * 7 + i) * 0.08, 1.25 + u * 1.0, -0.05);
          s.scale.setScalar(1 - u * 0.7);
        });
        // Cups in flight: from the rack to a customer's hand, back from a customer to the used stack, and rinsed ones to the rack.
        if (hServe.update(dt)) {
          hServe.obj.visible = false;
          const c = cust[serving];
          c.cup.visible = true;
          c.st = 2;
          c.timer = rng.range(5, 9);
          serving = -1;
          w.sound('tap', x, z);
        }
        if (hBack.update(dt)) {
          hBack.obj.visible = false;
          used.put(1);
          const c = cust[backFrom];
          backFrom = -1;
          c.st = 0;
          c.timer = rng.range(20, 50);
          c.wk.wander(rng);
          c.wk.fig.armR.rotation.x = 0;
        }
        if (hWash.update(dt)) {
          hWash.obj.visible = false;
          clean.put(1);
        }
        if (!hWash.busy && serving < 0 && used.n > 0 && !clean.full && (washT -= dt) <= 0) {
          washT = rng.range(2.5, 4.5);
          used.take(1);
          hWash.start(used.slot(used.n, V), clean.slot(clean.n, V2), 0.9);
        }
        // The vendor stirs between customers, hands over a cup, rinses used ones.
        if (hServe.busy) arms(vendor, -1.3, -0.3);
        else if (hWash.busy) arms(vendor, -1.1, -0.4);
        else if (fade >= 0) {
          fade += dt;
          const u = 1 - ease(Math.min(1, fade / 0.7));
          arms(vendor, (-0.5 + Math.sin(t * 1.5) * 0.15) * u, -0.3 * u);
          if (fade >= 0.7) {
            arms(vendor, 0);
            self.done = true;
            return;
          }
        } else arms(vendor, -0.5 + Math.sin(t * 1.5) * 0.15, -0.3);
        // Wrapping up: whoever has not been served is left alone; those in the middle of a
        // purchase finish it (get the cup, take a few sips), then everyone stands calmly.
        let settled = !!self.ending && serving < 0 && !hServe.busy && !hBack.busy;
        for (let i = 0; i < cust.length; i++) {
          const c = cust[i];
          if (self.ending && c.st === 0) {
            if (!c.wk.update(dt)) {
              c.st = 4;
              c.wk.fig.armR.rotation.x = 0;
            }
          } else if (c.st === 4) {
            // Standing with the cup (if any) at their side.
          } else if (c.st === 0) {
            c.timer -= dt;
            if (c.wk.update(dt) === false && c.timer > 0 && rng.chance(dt * 0.3)) c.wk.wander(rng);
            if (c.timer <= 0 && serving < 0) {
              serving = i;
              c.st = 1;
              c.wk.goTo(x + rng.range(-0.5, 0.5), z + 2.2);
            } else if (c.timer <= 0) c.timer = rng.range(2, 6);
          } else if (c.st === 1) {
            if (!c.wk.update(dt)) {
              c.wk.face(x, z);
              c.st = 3;
              c.given = false;
              c.wk.fig.armR.rotation.x = -0.9;
            }
          } else if (c.st === 3) {
            c.wk.fig.armR.rotation.x = -0.9;
            // A clean cup flies from the rack to the held-out hand; no cup left: wait for a rinse.
            if (!c.given && !hServe.busy && clean.n > 0) {
              c.given = true;
              serving = i;
              clean.take(1);
              hServe.start(clean.slot(clean.n, V), c.cup.getWorldPosition(V2), 0.7);
            }
          } else if (c.st === 5) {
            // Back to the counter with the empty cup.
            if (!c.wk.update(dt)) {
              c.wk.face(x, z);
              if (!hBack.busy && !used.full) {
                c.cup.visible = false;
                backFrom = i;
                c.st = 6;
                hBack.start(c.cup.getWorldPosition(V), used.slot(used.n, V2), 0.7);
              }
            }
          } else if (c.st === 6) {
            c.wk.fig.armR.rotation.x = -0.9;
          } else {
            // Sipping: the cup hand lifts to the face now and then.
            if (self.ending && c.timer > 2.5) c.timer = 2.5;
            c.timer -= dt;
            const sip = Math.max(0, Math.sin(t * 0.9 + i * 2));
            c.wk.fig.armR.rotation.x = -1.0 - sip * 1.1;
            if (c.timer <= 0 && self.ending) {
              c.st = 4;
              c.wk.fig.armR.rotation.x = 0;
            } else if (c.timer <= 0) {
              // Finished: take the empty cup back to the stand.
              c.st = 5;
              c.wk.goTo(x + rng.range(-0.5, 0.5), z + 2.2);
            }
          }
          if (c.st !== 4) settled = false;
        }
        if (settled && fade < 0) fade = 0;
      },
    };
    return self;
  },
};

// =====================================================================================
// 16. Ice fishing
// =====================================================================================

/** Stool, hole, rod, bucket. The tip dips now and then; sometimes a tiny fish lands in the bucket. */
export const iceFishing: ActivityDef = {
  id: 'ice-fishing',
  radius: 1.8,
  needs: ['pond'],
  weight: 1,
  at(w, rng) {
    const p = w.places.pond;
    for (let i = 0; i < 40; i++) {
      const a = rng.range(0, TAU);
      const r = rng.range(0.15, 0.55);
      const x = p.x + Math.cos(a) * p.rx * r;
      const z = p.z + Math.sin(a) * p.rz * r;
      if (w.within('pond', x, z, 0.65)) return { x, z };
    }
    return null;
  },
  spawn(w, x, z, rng) {
    const rig = rigAt(w, x, z, rng.range(-0.6, 0.6));
    box(0.5, 0.5, 0.5, 0x8a5a3a, 0, 0, 0, rig);
    const fig = makeFigure(rng, { hatStyle: rng.pick<HatStyle>(['beanie', 'bobble', 'hood']), coat: rng.pick(COATS) });
    sit(fig, 0.1);
    fig.group.position.set(0, 0.08, 0);
    rig.add(fig.group);
    const holeZ = 1.45;
    const hole = box(0.6, 0.02, 0.6, 0x1e3a5a, 0.25, 0.01, holeZ, rig);
    hole.castShadow = false;
    // Rod: a pivot at the hand; a thin box from the hand outward and up; a line hanging to the hole.
    const rod = new THREE.Group();
    rod.position.set(0.25, 1.0, 0.5);
    rig.add(rod);
    const rl = Math.hypot(0.9, 0.35);
    const rb = box(0.04, rl, 0.04, 0x5a3a2c, 0, 0, 0, rod);
    rb.position.set(0, rl / 2 * Math.cos(1.2), rl / 2 * Math.sin(1.2));
    rb.rotation.x = 1.2;
    const tip = new THREE.Group();
    tip.position.set(0, rl * Math.cos(1.2), rl * Math.sin(1.2));
    rod.add(tip);
    const lineLen = 1.0 + rl * Math.cos(1.2) - 0.02;
    box(0.02, lineLen, 0.02, 0xd8d8e0, 0, -lineLen, 0, tip);
    // Bucket and its catch: the angler takes the bucket (and the fish) home.
    const bucket = new THREE.Group();
    bucket.position.set(-0.9, 0, 0.7);
    rig.add(bucket);
    box(0.4, 0.4, 0.4, 0xc2723a, 0, 0, 0, bucket);
    const catchM: THREE.Mesh[] = [];
    for (let i = 0; i < 4; i++) {
      const f = box(0.1, 0.08, 0.24, 0xb8c4d0, -0.08 + (i % 2) * 0.16, 0.42 + Math.floor(i / 2) * 0.06, -0.04 + (i % 2) * 0.08, bucket);
      f.visible = false;
      catchM.push(f);
    }
    const fish = box(0.1, 0.08, 0.24, 0xb8c4d0, 0, 0, 0, w.scene);
    fish.visible = false;
    let caught = 0;
    let bite = rng.range(8, 30);
    let s = -1; // <0 waiting; else seconds into the bite
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const out = new THREE.Vector3();
    const yaw = rig.rotation.y;
    const cy = Math.cos(yaw);
    const sy = Math.sin(yaw);
    // Rig-local -> world, so the flying fish can use world coordinates.
    const wx = (lx: number, lz: number) => x + lx * cy + lz * sy;
    const wz = (lx: number, lz: number) => z - lx * sy + lz * cy;
    let upT = -1; // >= 0 while the angler gets up from the stool
    const self: Activity = {
      update(dt, t) {
        if (self.done) return;
        if (upT >= 0) {
          // Wrapping up: line stilled, the angler stands up and steps back from the stool.
          upT += dt;
          const u = ease(Math.min(1, upT / 1.0));
          bend(fig, 0.1 * (1 - u), 1 - u);
          arms(fig, -1.0 * (1 - u));
          // Steps over to the bucket, and picks it up by the handle.
          fig.group.position.set(-0.45 * u, 0.08 * (1 - u), 0.45 * u);
          if (upT >= 1.0) {
            fig.armL.add(bucket);
            bucket.position.set(0, -0.78, 0.05);
            bucket.rotation.y = 0;
            self.done = true;
          }
          return;
        }
        if ((self.ending || caught >= 4) && s < 0) {
          rod.rotation.x = 0;
          tip.rotation.x = 0;
          upT = 0;
          return;
        }
        arms(fig, -1.0 + Math.sin(t * 0.5) * 0.03, -1.0);
        if (s < 0) {
          // Waiting: the line twitches a very little.
          rod.rotation.x = Math.sin(t * 0.9) * 0.02;
          tip.rotation.x = -rod.rotation.x;
          bite -= dt;
          if (bite <= 0) {
            s = 0;
            fish.visible = false;
          }
          return;
        }
        s += dt;
        if (s < 1.6) {
          // Nibble, then a firm tug: the rod bends down and the angler leans back.
          const u = s / 1.6;
          rod.rotation.x = Math.sin(s * 14) * 0.04 * (1 - u) + u * 0.25;
          bend(fig, lerp(0.1, -0.1, u), 1);
          arms(fig, -1.0 - u * 0.5, -1.0 - u * 0.5);
        } else if (s < 2.5) {
          const u = (s - 1.6) / 0.9;
          rod.rotation.x = lerp(0.25, -0.1, u);
          bend(fig, 0.1, 1);
          if (!fish.visible) {
            fish.visible = true;
            a.set(wx(0.25, holeZ), 0.1, wz(0.25, holeZ));
            b.set(wx(-0.95, 0.7), 0.5, wz(-0.95, 0.7));
            w.sound('puff', x);
          }
          arc(a, b, 1.4, u, out);
          w.cam.place(fish, out.x, out.z, out.y);
        } else {
          fish.visible = false;
          if (caught < 4) catchM[caught++].visible = true;
          rod.rotation.x = 0;
          tip.rotation.x = 0;
          bend(fig, 0.1, 1);
          s = -1;
          bite = rng.range(20, 50);
        }
        tip.rotation.x = -rod.rotation.x;
      },
    };
    return self;
  },
};

// =====================================================================================
// 17. Mail carrier
// =====================================================================================

/**
 * Walks in from the edge with a letter in hand, crosses the yard to the mailbox,
 * posts it (the flag goes up) and leaves the view. The resident collects it later
 * (mail-collect).
 */
export const mailCarrier: ActivityDef = {
  id: 'mail-carrier',
  radius: 3,
  needs: ['door', 'mailbox'],
  weight: 0.8,
  at(w) {
    const m = w.places.mailbox as unknown as { x: number; z: number; stock: Stock };
    return m.stock.room > 0 ? { x: m.x, z: m.z + 3.2 } : null;
  },
  spawn(w, x, z, rng, home) {
    const mb = w.places.mailbox as unknown as { x: number; z: number; stock: Stock };
    const S = mb.stock;
    const fig = makeFigure(rng, { coat: 0x35477d, hat: 0x35477d, hatStyle: 'cap', scarf: 0xc2453f, legs: 0x253046 });
    box(0.2, 0.55, 0.6, 0x7a5a3a, -0.52, 0.1, 0, fig.torso); // satchel on one hip
    const letter = box(0.16, 0.02, 0.22, 0xffffff, 0, -0.78, 0.05, fig.armR);
    letter.castShadow = false;
    const tok = box(0.16, 0.02, 0.22, 0xffffff);
    tok.castShadow = false;
    tok.visible = false;
    w.scene.add(tok);
    const hop = new Hop(tok, 0.5, 0.35);
    const wk = new Walker(w, fig, 0, 0, { speed: rng.range(1.7, 2.2), sfx: 'snow', home });
    const pc = new Pacer(w, fig, 0, 0, { speed: wk.speed, stride: 0.6 });
    const gate = mb.z + 3.2;
    const away = w.cam.hx + 4;
    let side = rng.chance(0.5) ? 1 : -1;
    let st = 0; // 0 away, 1 walk in, 2 to the mailbox, 3 posting, 4 back, 5 walk out
    let timer = rng.range(4, 25);
    let posted = false;
    const V = new THREE.Vector3();
    const V2 = new THREE.Vector3();
    fig.group.visible = false;
    const self: Activity = {
      update(dt) {
        if (self.done) return;
        if (hop.update(dt)) {
          tok.visible = false;
          S.put(1);
          S.claim(self, 0);
          w.sound('tap', mb.x, mb.z);
        }
        if (st === 0) {
          // Not on the scene at the moment: nothing to wrap up.
          if (self.ending) {
            self.done = true;
            return;
          }
          timer -= dt;
          if (timer <= 0) {
            side = rng.chance(0.5) ? 1 : -1;
            wk.x = w.cam.target.x + side * away;
            wk.z = gate + rng.range(0, 3);
            wk.goTo(mb.x, gate);
            fig.group.visible = true;
            letter.visible = true;
            wk.place();
            st = 1;
          }
        } else if (st === 1) {
          if (!wk.update(dt)) {
            pc.x = wk.x;
            pc.z = wk.z;
            pc.hx = wk.hx;
            pc.hz = wk.hz;
            pc.goTo(mb.x, mb.z + 1.1);
            st = 2;
          }
        } else if (st === 2) {
          if (!pc.update(dt)) {
            st = 3;
            timer = 2.2;
            posted = false;
            pc.hx = 0;
            pc.hz = -1;
            pc.place();
            arms(fig, 0, -1.4);
          }
        } else if (st === 3) {
          timer -= dt;
          // The letter goes from the hand into the box; the flag goes up as it lands.
          if (!posted && timer < 1.5 && S.room > 0) {
            posted = true;
            letter.visible = false;
            S.claim(self, 1);
            hop.start(letter.getWorldPosition(V), S.slot(S.n, V2), 0.5);
          }
          fig.armR.rotation.x = -1.4;
          if (timer <= 0 && !hop.busy) {
            arms(fig, 0);
            pc.goTo(mb.x, gate);
            st = 4;
          }
        } else if (st === 4) {
          if (!pc.update(dt)) {
            wk.x = pc.x;
            wk.z = pc.z;
            wk.hx = pc.hx;
            wk.hz = pc.hz;
            wk.goTo(w.cam.target.x + side * away, gate + rng.range(0, 3));
            st = 5;
          }
        } else if (!wk.update(dt)) {
          // Delivered and gone again: the story is complete.
          fig.group.visible = false;
          st = 0;
          timer = rng.range(60, 150);
          self.done = true;
        }
      },
    };
    return self;
  },
};

/** The resident steps out of the door when there is mail, collects it from the mailbox (flag down), reads it on the way and goes back in. */
export const mailCollect: ActivityDef = {
  id: 'mail-collect',
  radius: 1.5,
  needs: ['door', 'mailbox'],
  weight: 1,
  urgent: true,
  life: [40, 90],
  at(w) {
    const m = w.places.mailbox as unknown as { stock: Stock };
    const d = w.places.door;
    return m.stock.avail > 0 ? { x: d.x, z: d.z } : null;
  },
  spawn(w, x, z, rng) {
    const door = w.places.door;
    const mb = w.places.mailbox as unknown as { x: number; z: number; stock: Stock };
    const S = mb.stock;
    const fig = makeFigure(rng, { hatStyle: rng.pick<HatStyle>(['beanie', 'bobble', 'hood']), coat: rng.pick(COATS) });
    const p = new Pacer(w, fig, door.x, door.z + 0.5, { speed: rng.range(1.4, 1.8), stride: 0.55 });
    fig.group.visible = false;
    const tok = box(0.16, 0.02, 0.22, 0xffffff);
    tok.castShadow = false;
    tok.visible = false;
    w.scene.add(tok);
    const hop = new Hop(tok, 0.45, 0.3);
    const held = box(0.16, 0.02, 0.22, 0xffffff, 0, -0.78, 0.05, fig.armR);
    held.castShadow = false;
    held.visible = false;
    let st = 0; // 0 inside, 1 to the box, 2 taking, 3 back to the door, 4 reading, 5 gone in
    let timer = rng.range(1, 3);
    let got = 0;
    let reach = 0;
    const V = new THREE.Vector3();
    const V2 = new THREE.Vector3();
    const self: Activity = {
      update(dt, t) {
        if (self.done) return;
        if (hop.update(dt)) {
          tok.visible = false;
          held.visible = true;
          got++;
          timer = 0.3;
        }
        if (st === 0) {
          if (self.ending || S.avail <= 0) return void (self.done = true);
          timer -= dt;
          if (timer <= 0) {
            fig.group.visible = true;
            w.sound('wood', door.x, door.z);
            p.goTo(mb.x, mb.z + 1.1);
            st = 1;
          }
        } else if (st === 1) {
          if (!p.update(dt)) {
            p.face(mb.x, mb.z);
            st = 2;
            reach = 0;
            timer = 0.5;
          }
        } else if (st === 2) {
          // Reach in and take each letter; the flag drops when the box is empty.
          reach += dt;
          arms(fig, 0, -1.3);
          bend(fig, 0.1);
          if (hop.busy) return;
          timer -= dt;
          if (timer > 0) return;
          if (S.take(1)) {
            hop.start(S.slot(S.n, V), fig.armR.getWorldPosition(V2), 0.45);
          } else {
            bend(fig, 0);
            arms(fig, -0.5, -1.2);
            p.goTo(door.x, door.z + 0.5);
            st = 3;
          }
        } else if (st === 3) {
          arms(fig, -0.5, -1.2);
          if (!p.update(dt)) {
            st = 4;
            timer = rng.range(2.5, 4);
            p.face(door.x, door.z - 1);
          }
        } else if (st === 4) {
          // Looks the letters over before going in.
          arms(fig, -0.5, -1.4 - Math.sin(t * 2) * 0.1);
          bend(fig, 0.15);
          timer -= dt;
          if (timer <= 0) {
            fig.group.visible = false;
            held.visible = false;
            bend(fig, 0);
            arms(fig, 0);
            w.sound('wood', door.x, door.z);
            st = 5;
            self.done = true;
          }
        }
      },
    };
    return self;
  },
};

// =====================================================================================
// 18. Jogger
// =====================================================================================

/** A steady lap around an oval, arms pumping, faster than anyone else out here. */
export const jogger: ActivityDef = {
  id: 'jogger',
  radius: 6.2,
  weight: 1,
  at: (w, rng) => tripAt(w, rng, 6.2, 6, 13),
  spawn(w, x, z, rng) {
    // A one-way run from one real place to another (or across the clearing), then a stop to catch breath.
    const leg = tripLeg(w, x, z);
    const half = leg?.half ?? rng.range(5.2, 5.8);
    const yaw = leg?.yaw ?? rng.range(0, TAU);
    const cy = Math.cos(yaw);
    const sy = Math.sin(yaw);
    const K = 6;
    const at = (k: number) => {
      const f = k / K;
      const a = (2 * f - 1) * half;
      const b = Math.sin(f * TAU) * 0.8;
      return { x: x + cy * a - sy * b, z: z + sy * a + cy * b };
    };
    const fig = makeFigure(rng, { hatStyle: rng.pick<HatStyle>(['beanie', 'cap', 'hair']), coat: rng.pick([0xd96a8a, 0x2f7f86, 0xd9a23a, 0xc2453f]), scarf: null });
    let k = 0;
    const s = at(0);
    const p = new Pacer(w, fig, s.x, s.z, { speed: rng.range(2.6, 3.2), stride: 0.95, amp: 0.9 });
    const n = at(1);
    p.goTo(n.x, n.z);
    let bob = 0;
    const v0 = p.speed;
    let slow = 1; // 1 = running; eased to 0 when wrapping up (slows to a walk, then stops)
    const self: Activity = {
      update(dt) {
        if (self.done) return;
        if (self.ending || k >= K - 1) slow = Math.max(0, slow - dt / 2.5);
        if (slow <= 0) {
          // Stopped: catching breath, arms down.
          p.goTo(p.x, p.z);
          p.update(dt);
          arms(fig, 0);
          fig.torso.rotation.x = 0;
          p.place();
          self.done = true;
          return;
        }
        p.speed = v0 * slow;
        if ((p.arrived || Math.hypot(p.tx - p.x, p.tz - p.z) < 0.6) && k < K - 1) {
          k++;
          const q = at(k + 1);
          p.goTo(q.x, q.z);
        }
        p.update(dt);
        bob += dt * p.speed * 3.3;
        // Elbows bent: arms pump forward a bit more than a walk, with a little body bounce.
        fig.armL.rotation.x = (-0.4 + Math.sin(bob) * -0.7) * slow;
        fig.armR.rotation.x = (-0.4 + Math.sin(bob) * 0.7) * slow;
        p.place(Math.abs(Math.sin(bob)) * 0.08 * slow);
        fig.torso.rotation.x = 0.1 * slow;
      },
    };
    return self;
  },
};

// =====================================================================================
// 19. Decorating a small fir
// =====================================================================================

/** A figure walks an arc around a little fir, reaching up to hang glowing bulbs one at a time. */
export const decorateFir: ActivityDef = {
  id: 'decorate-fir',
  radius: 4.6,
  weight: 0.8,
  spawn(w, x, z, rng) {
    const h = rng.range(4.2, 5);
    const { geometry, baseRadius } = coniferGeometry(rng.fork(), h);
    mesh(geometry, vcol, x, 0, z, w.scene);
    const hues = [0xff4a3a, 0xffd23a, 0x4ad07a, 0x4aa8ff, 0xff7ad0];
    const glows = hues.map((c) => new Glow(c, 0.75));
    const nb = rng.int(14, 20);
    interface B { a: number; r: number; m: THREE.Mesh }
    const bulbs: B[] = [];
    for (let i = 0; i < nb; i++) {
      const f = rng.range(0.12, 0.85);
      const r = baseRadius * (1 - f) * 0.86 + 0.18;
      const a = rng.range(-0.4, Math.PI + 0.4);
      const m = box(0.19, 0.19, 0.19, rng.pick(glows).mat, x + Math.cos(a) * r, 0.5 + f * (h - 1.2), z + Math.sin(a) * r, w.scene);
      m.castShadow = false;
      m.visible = false;
      bulbs.push({ a, r, m });
    }
    bulbs.sort((p, q) => p.a - q.a); // work along the front arc in one direction
    const fig = makeFigure(rng, { hatStyle: rng.pick<HatStyle>(['beanie', 'bobble', 'cap']) });
    const ring = baseRadius * 0.86 + 1.0;
    // The bulbs come from a box by the tree that empties as they are hung.
    const bx = x + baseRadius * 0.86 + 2.3;
    const bz = z + 1.2;
    box(1.0, 0.3, 0.7, WOOD, bx, 0, bz, w.scene);
    const bulbBox = new THREE.Group();
    w.cam.place(bulbBox, bx, bz);
    w.scene.add(bulbBox);
    for (let k = 0; k < nb; k++) {
      const m = box(0.14, 0.14, 0.14, glows[k % glows.length].mat, -0.36 + (k % 5) * 0.18, 0.3, -0.2 + Math.floor(k / 5) * 0.18, bulbBox);
      m.castShadow = false;
    }
    const crate = new Stock({ name: 'bulbs', x: bx, z: bz, cap: nb, n: nb, stand: { x: bx - 0.2, z: bz + 0.95 }, show: (n) => reveal(bulbBox, n) });
    const inHand = box(0.15, 0.15, 0.15, glows[0].mat, 0.18, 0.6, 0.38, fig.torso);
    inHand.castShadow = false;
    inHand.visible = false;
    let carry = 0;
    const p = new Pacer(w, fig, crate.stand.x + 0.8, crate.stand.z + 1.5, { speed: 1.5, stride: 0.55 });
    let i = 0;
    let st = 3; // 0 walk to bulb, 1 reach and hang, 2 admire, 3 walk to the box, 4 take bulbs from it
    let timer = 0;
    const stand = (k: number) => p.goTo(x + Math.cos(bulbs[k].a) * (bulbs[k].r + 0.95), z + Math.sin(bulbs[k].a) * (bulbs[k].r + 0.95));
    p.goTo(crate.stand.x, crate.stand.z);
    const v0 = p.speed;
    let admire = -1; // seconds of admiring left once the tree is finished
    let lowerT = -1; // >= 0 while lowering the arms at the end
    const self: Activity = {
      update(dt, t) {
        if (self.done) return;
        for (const g of glows) g.set(w.night);
        // Asked to wrap up before the tree is finished: hurry, so the lights all get hung.
        const hurry = self.ending ? 4 : 1;
        p.speed = v0 * (hurry > 1 ? 4 : 1);
        if (lowerT >= 0) {
          lowerT += dt;
          const e = 1 - ease(Math.min(1, lowerT / 0.7));
          bend(fig, -0.12 * e);
          arms(fig, 0, (-0.15 + Math.sin(t) * 0.02) * e);
          if (lowerT >= 0.7) {
            bend(fig, 0);
            arms(fig, 0);
            self.done = true;
          }
          return;
        }
        if (st === 3) {
          if (!p.update(dt)) {
            st = 4;
            timer = 0;
            p.face(crate.x, crate.z);
          }
        } else if (st === 4) {
          // Bend over the box and pick out a few bulbs; the box shows one fewer each.
          timer += dt * hurry;
          bend(fig, 0.4 * Math.sin(Math.min(1, timer / 0.9) * Math.PI), 0.3);
          if (timer >= 0.9) {
            bend(fig, 0);
            const k = Math.min(3, nb - i, crate.n);
            for (let j = 0; j < k && crate.take(); j++) carry++;
            inHand.visible = carry > 0;
            w.sound('tap', bx);
            fig.group.userData.carry = carry > 0;
            if (carry > 0) {
              stand(i);
              st = 0;
            } else timer = 0;
          }
        } else if (st === 0) {
          if (!p.update(dt)) {
            st = 1;
            timer = 0;
            p.face(x, z);
          }
        } else if (st === 1) {
          timer += dt * hurry;
          // Reach up (0..0.8), the bulb appears with a soft tap, lower the arms (to 1.4).
          const u = timer < 0.8 ? ease(timer / 0.8) : 1 - ease((timer - 0.8) / 0.6);
          arms(fig, lerp(0, -2.6, u), lerp(0, -0.4, u));
          bend(fig, -0.05 * u);
          if (timer >= 0.8 && !bulbs[i].m.visible) {
            bulbs[i].m.visible = true;
            carry--;
            inHand.visible = carry > 0;
            w.sound('tap', x);
          }
          if (timer >= 1.4) {
            arms(fig, 0);
            bend(fig, 0);
            if (++i >= nb) {
              st = 2;
              fig.group.userData.carry = false;
              p.goTo(x + rng.range(-1, 1), z + baseRadius + 3.4);
              timer = 0;
            } else if (carry > 0) {
              stand(i);
              st = 0;
            } else {
              p.goTo(crate.stand.x, crate.stand.z);
              st = 3;
            }
          }
        } else if (st === 2) {
          // Step back, look up, then stand and enjoy it, swaying a little.
          if (!p.update(dt)) {
            p.face(x, z);
            bend(fig, -0.12);
            arms(fig, 0, -0.15 + Math.sin(t) * 0.02);
            // The tree is finished and admired for a few seconds; then the story is over.
            if (admire < 0) admire = rng.range(4, 8);
            admire -= dt;
            if (admire <= 0 || self.ending) lowerT = 0;
          }
        }
      },
    };
    return self;
  },
};

// =====================================================================================
// 20. Owl on a bare branch
// =====================================================================================

/**
 * A small owl on a bare branch. Eyes glow at night and shut by day. The head turns
 * slowly. It moves only when a vole comes out of its hole: it stares, then dives; a miss
 * sends it back to its branch, a catch carries it off past the edge of the view.
 */
export const owl: ActivityDef = {
  id: 'owl',
  radius: 5,
  weight: 0.8,
  spawn(w, x, z, rng) {
    const trunk = 0x4b3640;
    const trees = [
      { x: x - 3.2, z: z + rng.range(-0.8, 0.8), dir: 1, hgt: 5.2 },
      { x: x + 3.2, z: z + rng.range(-0.8, 0.8), dir: -1, hgt: 4.6 },
    ];
    for (const tr of trees) {
      box(0.34, tr.hgt, 0.34, trunk, tr.x, 0, tr.z, w.scene);
      const by = tr.hgt - 0.8;
      box(2.4, 0.2, 0.2, trunk, tr.x + tr.dir * 1.1, by, tr.z, w.scene);
      box(2.2, 0.08, 0.22, SNOW, tr.x + tr.dir * 1.1, by + 0.2, tr.z, w.scene);
      box(0.1, 0.7, 0.1, trunk, tr.x + tr.dir * 1.9, by + 0.2, tr.z, w.scene).rotation.z = -tr.dir * 0.4;
      box(0.2, 0.2, 0.2, trunk, tr.x, tr.hgt, tr.z, w.scene);
    }
    const perch = trees.map((tr) => ({ x: tr.x + tr.dir * 0.9, z: tr.z, y: tr.hgt - 0.8 + 0.28 }));
    const fur = rng.pick([0x8a7a6a, 0x9a8a7a, 0x7a6a5e]);
    const face = 0xd8cdb8;
    const g = new THREE.Group();
    w.scene.add(g);
    box(0.42, 0.6, 0.36, fur, 0, 0, 0, g);
    box(0.28, 0.4, 0.05, face, 0, 0.08, 0.19, g);
    box(0.12, 0.08, 0.3, fur, 0, 0, -0.3, g);
    const head = new THREE.Group();
    head.position.y = 0.6;
    g.add(head);
    box(0.5, 0.36, 0.4, fur, 0, 0, 0, head);
    box(0.36, 0.26, 0.05, face, 0, 0.04, 0.21, head);
    box(0.08, 0.14, 0.08, fur, -0.2, 0.3, 0, head);
    box(0.08, 0.14, 0.08, fur, 0.2, 0.3, 0, head);
    box(0.06, 0.07, 0.07, 0xe8a43a, 0, 0.04, 0.26, head);
    const eyes = new Glow(0xffd84a, 0.1);
    box(0.1, 0.1, 0.04, eyes.mat, -0.1, 0.12, 0.23, head).castShadow = false;
    box(0.1, 0.1, 0.04, eyes.mat, 0.1, 0.12, 0.23, head).castShadow = false;
    const wl = new THREE.Group();
    const wr = new THREE.Group();
    wl.position.set(-0.22, 0.5, 0);
    wr.position.set(0.22, 0.5, 0);
    box(0.08, 0.5, 0.3, fur, 0, -0.5, 0, wl);
    box(0.08, 0.5, 0.3, fur, 0, -0.5, 0, wr);
    g.add(wl, wr);
    g.scale.setScalar(1.15);
    // The stimulus: a vole's hole in the snow between the trees. The owl only moves when the vole shows itself.
    const vole = new Vole(w, rng, x + rng.range(-1.2, 1.2), z + rng.range(1.6, 2.8));
    let at = rng.int(0, 1);
    let px = perch[at].x;
    let pz = perch[at].z;
    let py = perch[at].y;
    let yaw = rng.range(-0.2, 0.2);
    let hAng = 0;
    let hTarget = 0;
    let hTimer = rng.range(2, 5);
    // perch: sitting; watch: vole is out, the owl stares; dive: swoops down; rest: on the ground after a miss;
    // back: flies home empty-taloned; away: carrying its catch off past the edge of the view.
    let mode: 'perch' | 'watch' | 'dive' | 'rest' | 'back' | 'away' = 'perch';
    let perched = rng.range(6, 16);
    let sx = 0;
    let sz = 0;
    let sy = 0;
    let u = 0;
    let watch = 0;
    let rest = 0;
    let caught = false;
    let dirX = 0;
    let dirZ = 0;
    const FLIGHT = 2.2;
    const wings = (t: number, k = 1) => {
      const a = 0.3 + Math.sin(t * 9) * 0.9;
      wl.rotation.z = (-a - 0.2) * k;
      wr.rotation.z = (a + 0.2) * k;
    };
    const self: Activity = {
      update(dt, t) {
        if (self.done) return;
        eyes.set(w.night);
        const settle = () => {
          hAng = 0;
          hTarget = 0;
          hTimer = rng.range(2, 4);
        };
        if (mode === 'perch') {
          // Wrapping up: the owl simply stays on its branch.
          if (self.ending) {
            self.done = true;
            return;
          }
          hTimer -= dt;
          if (hTimer <= 0) {
            const r = rng.next();
            hTarget = r < 0.12 ? (rng.chance(0.5) ? 2.7 : -2.7) : rng.pick([-1.1, -0.5, 0, 0.5, 1.1]);
            hTimer = rng.range(3, 8);
          }
          hAng = lerp(hAng, hTarget, Math.min(1, dt * 1.8));
          head.rotation.y = hAng;
          head.rotation.z = w.night > 0.4 ? 0 : 0.18; // drowsy tilt by day
          yaw = lerp(yaw, 0, Math.min(1, dt));
          wl.rotation.z = 0.05;
          wr.rotation.z = -0.05;
          perched -= dt;
          // Quiet nights only: a vole comes out of its hole, and that is what wakes the owl.
          if (perched <= 0) {
            perched = rng.range(8, 20);
            if (w.night > 0.3 && vole.safe) {
              mode = 'watch';
              watch = rng.range(2.2, 3.6);
              caught = rng.chance(0.45);
            }
          }
        } else if (mode === 'watch') {
          if (vole.safe) vole.emerge(dt);
          else vole.forage(dt);
          // Turn the whole body, then the head, to the vole and stare.
          yaw = angleLerp(yaw, Math.atan2(vole.x - px, vole.z - pz), Math.min(1, dt * 3));
          hAng = lerp(hAng, 0, Math.min(1, dt * 4));
          head.rotation.y = hAng;
          head.rotation.z = 0;
          if (vole.up) watch -= dt;
          if (self.ending) {
            // Not tonight: the vole goes home and the owl settles.
            if (vole.bolt(dt)) {
              settle();
              mode = 'perch';
            }
          } else if (watch <= 0) {
            mode = 'dive';
            u = 0;
            sx = px;
            sz = pz;
            sy = py;
            if (caught) vole.freeze();
          }
        } else if (mode === 'dive') {
          if (!caught) vole.bolt(dt); // it feels the shadow and runs
          u = Math.min(1, u + dt / 0.9);
          const e = u * u;
          px = lerp(sx, vole.x, e);
          pz = lerp(sz, vole.z, e);
          py = lerp(sy, 0.05, e);
          yaw = Math.atan2(vole.x - sx, vole.z - sz);
          wings(t, 1.2 - u * 0.8);
          if (u >= 1) {
            w.sound('puff', px, pz);
            if (caught) {
              vole.grab(g, 0, -0.05, 0.22, Math.PI / 2);
              mode = 'away';
              const cx = w.cam.target.x;
              const cz = w.cam.target.z;
              const l = Math.hypot(px - cx, pz - cz) || 1;
              dirX = (px - cx) / l;
              dirZ = (pz - cz) / l;
              yaw = Math.atan2(dirX, dirZ);
              u = 0;
            } else {
              mode = 'rest';
              rest = rng.range(1, 1.8);
              wl.rotation.z = 0.05;
              wr.rotation.z = -0.05;
            }
          }
        } else if (mode === 'rest') {
          // Missed: it stands there a moment looking at the hole, then goes back to its branch.
          if (!vole.safe) vole.bolt(dt);
          yaw = lerp(yaw, Math.atan2(vole.hx0 - px, vole.hz0 - pz), Math.min(1, dt * 3));
          rest -= dt;
          if (rest <= 0 && vole.safe) {
            mode = 'back';
            u = 0;
            sx = px;
            sz = pz;
            sy = py;
            yaw = Math.atan2(perch[at].x - px, perch[at].z - pz);
          }
        } else if (mode === 'back') {
          u = Math.min(1, u + dt / FLIGHT);
          const e = ease(u);
          px = lerp(sx, perch[at].x, e);
          pz = lerp(sz, perch[at].z, e);
          py = lerp(sy, perch[at].y, e) + Math.sin(Math.PI * u) * 1.1;
          wings(t);
          if (u >= 1) {
            py = perch[at].y;
            settle();
            mode = 'perch';
            perched = rng.range(10, 25);
            yaw = lerp(yaw, 0, 0.5);
          }
        } else {
          // Away with its catch: up and over the edge of the view, and gone.
          u = Math.min(1, u + dt / 1.6);
          const sp = 2 + u * 3;
          px += dirX * sp * dt;
          pz += dirZ * sp * dt;
          py = Math.min(5.5, py + (1.5 + 3 * (1 - u)) * dt);
          wings(t);
          if (!w.cam.sees(px, pz, 3) && u >= 1) {
            g.visible = false;
            self.done = true;
            return;
          }
        }
        w.cam.place(g, px, pz, py);
        g.rotation.y = yaw;
      },
    };
    return self;
  },
};

export const LIFE: ActivityDef[] = [
  couple,
  shovelPath,
  woodcutter,
  firewoodCarry,
  mailCollect,
  birdFeeder,
  deer,
  rabbits,
  fox,
  birdFlock,
  carolers,
  lanternWalker,
  sleigh,
  photographer,
  painter,
  cocoaStand,
  iceFishing,
  mailCarrier,
  jogger,
  decorateFir,
  owl,
];
