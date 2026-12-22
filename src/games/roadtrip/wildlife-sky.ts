// Birds in the sky. Each comes in from beyond the haze, crosses or works the
// sky for a while, and goes:
// - geese in a V (spring north, autumn south), the beats rippling down the line;
//   crows rowing across winter fields; an owl at night, low and silent;
// - a murmuration of starlings: a stream that pours in, swirls and folds, then
//   drops away to roost;
// - swallows skimming low over summer fields, bats flickering at dusk;
// - a hawk circling on a thermal, then gliding off;
// - gulls hanging in the wind along the coast.
import { RNG, clamp } from '../../engine/rng';
import type { WildGL } from './wildlife-gl';
import { flying } from './bird-mesh';
import { Group, Wild, Creature, flat, TAU, dayParts } from './wildlife-lib';
import { env } from './env';

interface Flyer {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  ph: number;
  size: number;
  /** Banking (radians, + right wing down), from how fast it turns. */
  roll: number;
  /** Its heading last frame (for the bank). */
  yaw: number;
  c: Creature;
}

function flyer(kind: string, size: number, rng: RNG): Flyer {
  return { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, ph: rng.next() * 4, size, roll: 0, yaw: NaN, c: { kind, x: 0, y: 0, z: 0, state: 'flying', size: 1 } };
}
const sync = (f: Flyer) => {
  f.c.x = f.x;
  f.c.y = f.y;
  f.c.z = f.z;
};

/** How much it's gliding now (0..1): part of the time, eased in and out. */
function gliding(f: Flyer, t: number, glide: number): number {
  if (glide <= 0) return 0;
  return clamp((glide * 2 - 1 - Math.sin(t * 0.9 + f.ph * 3)) * 4, 0, 1);
}
/** Heading, nose-up and bank from its velocity (the bank eased from how fast the heading turns). */
function attitude(f: Flyer, dt: number, bank = 0.35): void {
  const h = Math.atan2(f.vz, f.vx);
  if (f.yaw === f.yaw && dt > 0) {
    const d = Math.atan2(Math.sin(h - f.yaw), Math.cos(h - f.yaw)) / dt;
    f.roll += (clamp(d * bank, -0.9, 0.9) - f.roll) * Math.min(1, dt * 4);
  }
  f.yaw = h;
}

// ---- A flock crossing the sky: geese, crows, an owl ----------------------------------------

export class Crossing implements Group {
  private f: Flyer[] = [];
  private offs: [number, number, number][] = [];
  private t = 0;
  private dur: number;
  private px: number;
  private pz: number;
  private py: number;
  private dx: number;
  private dz: number;

  constructor(
    w: Wild,
    gl: WildGL,
    readonly kind: string,
    rng: RNG,
    n: number,
    private v: number,
    private rate: number,
    private glide: number,
    alt: number,
    vee: boolean,
    heading: number,
    /** Where the path passes (world). */
    qx: number,
    qz: number,
    len: number,
  ) {
    this.dx = Math.cos(heading);
    this.dz = Math.sin(heading);
    this.px = qx - this.dx * len * 0.5;
    this.pz = qz - this.dz * len * 0.5;
    this.py = w.c.route.ground(qx, qz) + alt;
    this.dur = len / v;
    // Positions in the flock: a V (two lines back from the leader, one longer), or loosely.
    const long = rng.chance(0.5) ? 1 : -1;
    let li = 0;
    let ri = 0;
    for (let i = 0; i < n; i++) {
      let back = 0;
      let lat = 0;
      if (vee && i > 0) {
        const side = (i % 3 === 0 ? -long : long) as number;
        const k = side > 0 ? ++ri : ++li;
        back = k * 2.6 + rng.range(-0.3, 0.3);
        lat = side * k * 2.1 + rng.range(-0.3, 0.3);
      } else if (!vee) {
        back = rng.range(0, n * 4);
        lat = rng.range(-n * 2, n * 2);
      }
      this.offs.push([back, lat, rng.range(-0.6, 0.6) + (vee ? 0 : rng.range(-3, 3))]);
      const fl = flyer(kind, rng.range(0.92, 1.08), rng);
      // Geese beat in a ripple down the line.
      if (vee) fl.ph = (back / 2.6) * 0.18;
      fl.c.size = kind === 'goose' ? 1.6 : 1;
      this.f.push(fl);
    }
  }

  update(dt: number, w: Wild): boolean {
    this.t += dt;
    const lx = this.px + this.dx * this.v * this.t;
    const lz = this.pz + this.dz * this.v * this.t;
    for (const [i, f] of this.f.entries()) {
      const [back, lat, up] = this.offs[i];
      const wob = Math.sin(this.t * 0.7 + i) * 0.4;
      f.x = lx - this.dx * back - this.dz * (lat + wob);
      f.z = lz - this.dz * back + this.dx * (lat + wob);
      f.y = this.py + up + Math.sin(this.t * 0.5 + i * 0.7) * 0.5;
      f.vx = this.dx;
      f.vz = this.dz;
      sync(f);
    }
    return this.t < this.dur && !(this.t > 4 && flat(w, lx, lz) > 900);
  }

  draw(gl: WildGL, w: Wild): void {
    // Far off, each bird is drawn bigger to stay legible: spread the flock to match,
    // so a V still reads as a V (about the leader).
    const L = this.f[0];
    const k = gl.birds.keep(this.kind, L.x, L.y, L.z, 9);
    const yaw = Math.atan2(this.dz, this.dx);
    for (const f of this.f) {
      const p = flying(w.t * this.rate * 3 + f.ph, this.kind === 'goose' ? 0.7 : 0.85, gliding(f, w.t, this.glide));
      if (this.kind === 'goose') p.pitch = 0.95;
      gl.birds.add(this.kind, L.x + (f.x - L.x) * k, L.y + (f.y - L.y) * k, L.z + (f.z - L.z) * k, yaw, 0, Math.sin(w.t * 0.7 + f.ph) * 0.05, f.size * k, p, this.kind === 'owl' ? 0.42 + 0.3 * dayParts().night : 0);
    }
  }
  each(fn: (c: Creature) => void): void {
    for (const f of this.f) fn(f.c);
  }
}


// ---- A murmuration --------------------------------------------------------------------------

export class Murmuration implements Group {
  private f: Flyer[] = [];
  private u: Float32Array;
  private t = 0;
  private dur: number;
  private cx: number;
  private cz: number;
  private cy: number;
  private gy: number;
  private fromX: number;
  private fromZ: number;

  constructor(w: Wild, gl: WildGL, rng: RNG, n: number, qx: number, qz: number) {
    this.cx = qx;
    this.cz = qz;
    this.gy = w.c.route.ground(qx, qz);
    this.cy = this.gy + rng.range(45, 80);
    this.dur = rng.range(50, 75);
    const a = rng.next() * TAU;
    this.fromX = qx + Math.cos(a) * 600;
    this.fromZ = qz + Math.sin(a) * 600;
    this.u = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      // Neighbours in u move together: the flock reads as one folding body.
      this.u[i * 3] = rng.next() * TAU;
      this.u[i * 3 + 1] = rng.next() * TAU;
      this.u[i * 3 + 2] = rng.next();
      const fl = flyer('starling', rng.range(0.85, 1.15), rng);
      fl.c.size = 0.5;
      this.f.push(fl);
    }
  }

  update(dt: number, w: Wild): boolean {
    const t = (this.t += dt);
    // Pour in (a long stream), swirl, then drop to the roost.
    const arrive = clamp(t / 14, 0, 1);
    const ease = arrive * arrive * (3 - 2 * arrive);
    const roost = clamp((t - (this.dur - 12)) / 12, 0, 1);
    const ox = this.fromX + (this.cx - this.fromX) * ease + Math.sin(t * 0.13) * 30;
    const oz = this.fromZ + (this.cz - this.fromZ) * ease + Math.cos(t * 0.11) * 30;
    const oy = this.cy + (this.gy + 2 - this.cy) * roost * roost;
    const spread = (0.25 + 0.75 * ease) * (1 - roost * 0.85);
    const R = (26 + 14 * Math.sin(t * 0.37)) * spread;
    const H = (9 + 6 * Math.sin(t * 0.23 + 1)) * spread;
    const fold = Math.sin(t * 0.19) * 2.2;
    for (const [i, f] of this.f.entries()) {
      const a = this.u[i * 3];
      const b = this.u[i * 3 + 1];
      const r = this.u[i * 3 + 2];
      // While streaming in they string out behind.
      const lag = (1 - ease) * r * 160;
      const k = Math.hypot(this.cx - this.fromX, this.cz - this.fromZ) || 1;
      const sx = ((this.cx - this.fromX) / k) * -lag;
      const sz = ((this.cz - this.fromZ) / k) * -lag;
      const px = Math.sin(a + t * 0.8 + Math.sin(b + t * 0.3) * fold) * R * (0.6 + 0.4 * r);
      const pz = Math.cos(a * 1.3 + t * 0.6) * R * 0.8 * (0.6 + 0.4 * r);
      const py = Math.sin(b * 2 + t * 1.1 + a * 0.5) * H;
      const nx = ox + px + sx;
      const ny = oy + py;
      const nz = oz + pz + sz;
      f.vx = nx - f.x;
      f.vy = ny - f.y;
      f.vz = nz - f.z;
      f.x = nx;
      f.y = ny;
      f.z = nz;
      sync(f);
    }
    return t < this.dur && flat(w, ox, oz) < 1500;
  }

  draw(gl: WildGL, w: Wild): void {
    for (const f of this.f) {
      const sp = Math.hypot(f.vx, f.vz);
      const p = flying(w.t * 7 + f.ph, 0.9);
      gl.birds.add('starling', f.x, f.y, f.z, Math.atan2(f.vz, f.vx), clamp(Math.atan2(f.vy, sp), -0.7, 0.7), 0, f.size * gl.birds.keep('starling', f.x, f.y, f.z, 7), p);
    }
  }
  each(fn: (c: Creature) => void): void {
    for (const f of this.f) fn(f.c);
  }
}

// ---- Swallows and bats: darting about over one place ---------------------------------------

export class Darters implements Group {
  private f: Flyer[] = [];
  private p: Float32Array;
  private t = 0;
  private gy: number;
  private leave: number;

  constructor(
    w: Wild,
    gl: WildGL,
    readonly kind: 'swallow' | 'bat',
    rng: RNG,
    n: number,
    private ax: number,
    private az: number,
    private s: number,
  ) {
    this.gy = w.c.route.ground(ax, az);
    this.leave = rng.range(40, 80);
    this.p = new Float32Array(n * 8);
    for (let i = 0; i < n; i++) {
      const o = i * 8;
      this.p[o] = rng.range(8, 20); // radius x
      this.p[o + 1] = rng.range(8, 20); // radius z
      this.p[o + 2] = rng.range(0.25, 0.5) * (rng.chance(0.5) ? 1 : -1); // rate
      this.p[o + 3] = rng.next() * TAU;
      // (Bats higher, where they're seen against the evening sky, not lost against the land.)
      this.p[o + 4] = kind === 'bat' ? rng.range(5, 12) : rng.range(1.2, 4); // height
      this.p[o + 5] = rng.range(0.6, 1.4);
      this.p[o + 6] = rng.range(-6, 6);
      this.p[o + 7] = rng.range(-6, 6);
      const fl = flyer(kind, rng.range(0.9, 1.1), rng);
      fl.c.size = 0.35;
      this.f.push(fl);
    }
  }

  update(dt: number, w: Wild): boolean {
    const t = (this.t += dt);
    const bat = this.kind === 'bat';
    // When it's time, they climb away over the fields.
    const go = Math.max(0, t - this.leave);
    for (const [i, f] of this.f.entries()) {
      const o = i * 8;
      const P = this.p;
      const a = P[o + 3] + t * P[o + 2] * (bat ? 3.2 : 2.2);
      // Figure-of-eights and swoops; bats add a nervous jitter.
      // (A bat's flight: quick jinks this way and that, and sudden dips.)
      const jx = bat ? Math.sin(t * 9.1 + i) * 1.4 + Math.sin(t * 3.1 + i * 2) * 2 + Math.sin(t * 17.3 + i * 5) * 0.5 : 0;
      const jy = bat ? Math.sin(t * 5.7 + i * 3) * 0.8 + Math.sin(t * 13.7 + i) * 0.4 : 0;
      const nx = this.ax + P[o + 6] + Math.sin(a) * P[o] + jx;
      const nz = this.az + P[o + 7] + Math.sin(a * 2 * P[o + 5]) * P[o + 1] * 0.6 + jx * 0.5;
      const ny = this.gy + P[o + 4] + Math.sin(a * 1.7 + i) * (bat ? 1.5 : 1.0) + jy + go * go * 0.6;
      f.vx = nx - f.x;
      f.vy = ny - f.y;
      f.vz = nz - f.z;
      f.x = nx;
      f.y = ny;
      f.z = nz;
      attitude(f, dt, bat ? 0.1 : 0.3);
      sync(f);
    }
    return this.s > w.car.s - 40 && go < 14;
  }

  draw(gl: WildGL, w: Wild): void {
    const bat = this.kind === 'bat';
    for (const f of this.f) {
      const p = bat ? flying(w.t * 12 + f.ph, 1.1) : flying(w.t * 5 + f.ph, 0.95, gliding(f, w.t, 0.45));
      const sp = Math.hypot(f.vx, f.vz);
      // (A bat is mostly wing: kept bigger on screen than its little body would make it, so it shows.)
      gl.birds.add(this.kind, f.x, f.y, f.z, f.yaw === f.yaw ? f.yaw : 0, clamp(Math.atan2(f.vy, sp) * 0.8, -0.6, 0.6), f.roll, f.size, p, 0, bat ? 14 : 9, bat ? 4 : 3);
    }
  }
  each(fn: (c: Creature) => void): void {
    for (const f of this.f) fn(f.c);
  }
}

// ---- A hawk on a thermal --------------------------------------------------------------------

export class Hawk implements Group {
  private f: Flyer;
  private t = 0;
  private th: number;
  private turns: number;
  private gliding = false;
  private gh = 0;
  private cy: number;
  private r: number;

  constructor(
    w: Wild,
    gl: WildGL,
    rng: RNG,
    private ax: number,
    private az: number,
  ) {
    this.f = flyer('hawk', rng.range(0.95, 1.1), rng);
    this.f.c.size = 1.3;
    this.cy = w.c.route.ground(ax, az) + rng.range(30, 55);
    this.r = rng.range(16, 28);
    this.th = rng.next() * TAU;
    this.turns = (rng.range(0.2, 0.32) * (rng.chance(0.5) ? 1 : -1));
    this.f.ph = rng.range(25, 50); // seconds of circling
  }

  update(dt: number, w: Wild): boolean {
    const f = this.f;
    this.t += dt;
    if (!this.gliding) {
      this.th += this.turns * dt;
      const nx = this.ax + Math.cos(this.th) * this.r;
      const nz = this.az + Math.sin(this.th) * this.r;
      // Rising slowly on the thermal.
      const ny = this.cy + this.t * 0.25;
      f.vx = (nx - f.x) / Math.max(dt, 1e-3);
      f.vz = (nz - f.z) / Math.max(dt, 1e-3);
      f.x = nx;
      f.y = ny;
      f.z = nz;
      if (this.t > f.ph) {
        this.gliding = true;
        // Off along the tangent, out over the land.
        this.gh = this.th + (this.turns > 0 ? Math.PI / 2 : -Math.PI / 2);
        f.c.state = 'gliding';
      }
    } else {
      const sp = 13;
      f.vx = Math.cos(this.gh) * sp;
      f.vz = Math.sin(this.gh) * sp;
      f.x += f.vx * dt;
      f.z += f.vz * dt;
      f.y -= dt * 1.2;
    }
    f.c.state = this.gliding ? 'gliding' : 'circling';
    sync(f);
    return flat(w, f.x, f.z) < 700 && this.t < 120;
  }

  draw(gl: WildGL, w: Wild): void {
    const f = this.f;
    const k = gl.birds.keep('hawk', f.x, f.y, f.z, 9);
    const yaw = Math.atan2(f.vz, f.vx);
    if (!this.gliding) {
      // Soaring round the thermal on still wings, banked into the circle; a flex of the wings now and then.
      const p = flying(0, 0, 1);
      if (Math.sin(w.t * 0.6 + f.ph) > 0.85) p.flap = 0.25;
      p.tail = 0.05;
      gl.birds.add('hawk', f.x, f.y, f.z, yaw, 0.04, 0.4 * Math.sign(this.turns), f.size * k, p);
    } else {
      // A few beats now and then, mostly gliding.
      const beat = Math.sin(this.t * 0.8) > 0.8;
      const p = flying(w.t * 3.2, 0.7, beat ? 0 : 1);
      gl.birds.add('hawk', f.x, f.y, f.z, yaw, -0.05, 0, f.size * k, p);
    }
  }
  each(fn: (c: Creature) => void): void {
    fn(this.f.c);
  }
}

// ---- Gulls hanging in the wind -------------------------------------------------------------

export class Gulls implements Group {
  private f: Flyer[] = [];
  private p: Float32Array;
  private t = 0;
  private gy: number;

  constructor(
    w: Wild,
    gl: WildGL,
    rng: RNG,
    n: number,
    private ax: number,
    private az: number,
    private s: number,
  ) {
    // Over the sea or the cliffs: up at about the road's height or above, against the sky.
    this.gy = Math.max(-5, w.c.route.ground(ax, az), w.c.route.roadY(s));
    this.p = new Float32Array(n * 6);
    for (let i = 0; i < n; i++) {
      const o = i * 6;
      this.p[o] = rng.range(-40, 40);
      this.p[o + 1] = rng.range(-25, 25);
      this.p[o + 2] = rng.range(6, 22);
      this.p[o + 3] = rng.next() * TAU;
      this.p[o + 4] = rng.range(0.08, 0.2);
      this.p[o + 5] = rng.range(-1.2, 1.2); // drift along the wind (m/s)
      const fl = flyer('gull', rng.range(0.9, 1.1), rng);
      fl.c.size = 1.2;
      this.f.push(fl);
    }
  }

  update(dt: number, w: Wild): boolean {
    const t = (this.t += dt);
    for (const [i, f] of this.f.entries()) {
      const o = i * 6;
      const P = this.p;
      const a = P[o + 3] + t * P[o + 4];
      // Hanging on the wind: slow loops, and a drift along it.
      const nx = this.ax + P[o] + Math.sin(a) * 14 + t * P[o + 5] * (0.5 + env.wind);
      const nz = this.az + P[o + 1] + Math.cos(a * 1.3) * 9;
      const ny = this.gy + P[o + 2] + Math.sin(a * 2.1) * 2;
      f.vx = nx - f.x;
      f.vy = ny - f.y;
      f.vz = nz - f.z;
      f.x = nx;
      f.y = ny;
      f.z = nz;
      attitude(f, dt, 0.5);
      sync(f);
    }
    return this.s > w.car.s - 60 && t < 180;
  }

  draw(gl: WildGL, w: Wild): void {
    for (const f of this.f) {
      const p = flying(w.t * 2.4 + f.ph, 0.75, gliding(f, w.t, 0.6));
      const sp = Math.hypot(f.vx, f.vz);
      gl.birds.add('gull', f.x, f.y, f.z, f.yaw === f.yaw ? f.yaw : 0, clamp(Math.atan2(f.vy, sp) * 0.6, -0.4, 0.4), f.roll, f.size * gl.birds.keep('gull', f.x, f.y, f.z, 8), p);
    }
  }
  each(fn: (c: Creature) => void): void {
    for (const f of this.f) fn(f.c);
  }
}

