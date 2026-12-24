// The ribbon (held.ts): a long satin one on a stick. It streams back along the car, ripples and snaps, draws what the
// hand draws, trails over what the hand passes over, and hangs down when the car stands still. To be put away it is
// wound round its stick.
//
// A chain of points, each the same way from the last (so it can never stretch, and nothing it does can run away with
// it), carried along by the air that goes by it: across itself the ribbon is caught by the air, along itself the air
// slips by. What makes it ripple is the air rolling off its two sides in turn: a wave that runs down it at most of the
// air's own speed, wider toward the free end.
import * as THREE from 'three';
import { Build, heldMaterials, rgb, type Uniforms } from './held-mat';
import type { Hum } from './held-sound';
import type { Thing, World } from './held';

/** The stick (m; 0 is where the hand closes), as the pinwheel's; the ribbon's length and half its width. */
const FOOT = -0.044;
const TOP = 0.165;
const R = 0.0042;
const LONG = 0.66;
const HALF = 0.0125;
/** Points in the chain, and how many rows of the drawn strip there are from one to the next. */
const N = 26;
const SUB = 3;
const ROWS = (N - 1) * SUB + 1;
/** How soon the air takes it along, across it and along it (1/m). */
const ACROSS = 4.2;
const ALONG = 0.16;

export class Ribbon implements Thing {
  readonly mesh: THREE.Mesh;
  readonly loose: THREE.Mesh;
  readonly hum: Hum = { level: 0, pitch: 900, beat: 5 };
  readonly winds = true;
  readonly bounds = [new THREE.Vector3(0, TOP, 0), new THREE.Vector3(0, FOOT, 0)];
  private u: Uniforms;
  /** The points, where they were a step ago, and what they were pushed by the air (the car's space). */
  private p = new Float64Array(N * 3);
  private q = new Float64Array(N * 3);
  /** How far each point was brought back to the one before it. */
  private c = new Float64Array(N * 3);
  private pos: THREE.BufferAttribute;
  private nor: THREE.BufferAttribute;
  private wave = 0;
  private speed = 0;
  private clicked = 0;
  private stir = 0;
  private tip = 0;
  private snapped = 0;
  private stow = 0;

  constructor(shared: Uniforms, colours: number[]) {
    const [c0, c1] = colours.map(rgb);
    const b = new Build();
    const at = (y: number) => new THREE.Matrix4().makeTranslation(0, y, 0);
    b.add(new THREE.CylinderGeometry(R, R, TOP - FOOT, 10), rgb(0xe8dcc4), { at: at((TOP + FOOT) / 2) });
    b.add(new THREE.SphereGeometry(0.0072, 12, 8), c1, { at: at(TOP + 0.003), shine: 0.7 });
    // Wound round the stick: as thick as there is ribbon on it (held-mat.ts uRoll).
    b.add(new THREE.CylinderGeometry(0.0125, 0.0125, HALF * 2, 14), c0, { at: at(TOP - 0.02), wound: true });
    const mats = heldMaterials(shared);
    this.u = mats[0].uniforms;
    this.mesh = new THREE.Mesh(b.done(), mats);
    this.u.uCar.value = this.mesh.matrix;

    // The strip: three across, so that its edges can be inked by how near they are; its end cut to a swallow's tail.
    const s = new Build();
    for (let i = 0; i < ROWS; i++) for (let k = 0; k < 3; k++) s.point(0, 0, 0, 0, 0, 1, c0, c1, k === 1 ? HALF : 0);
    for (let i = 0; i + 1 < ROWS; i++)
      for (let k = 0; k < 2; k++) {
        const a = i * 3 + k;
        s.tri(a, a + 1, a + 3);
        s.tri(a + 1, a + 4, a + 3);
      }
    const g = s.done();
    g.clearGroups();
    this.pos = g.getAttribute('position') as THREE.BufferAttribute;
    this.nor = g.getAttribute('normal') as THREE.BufferAttribute;
    this.pos.setUsage(THREE.DynamicDrawUsage);
    this.nor.setUsage(THREE.DynamicDrawUsage);
    const [paint] = heldMaterials(shared);
    this.loose = new THREE.Mesh(g, paint);
    paint.uniforms.uCar.value = this.loose.matrix;
  }

  private at = new THREE.Vector3();
  private air = new THREE.Vector3();
  /** Hanging straight down from the stick. */
  reset(W: World): void {
    const a = W.point(0, TOP - 0.012, 0);
    const l = (LONG * (1 - 0.94 * W.stow)) / (N - 1);
    for (let i = 0; i < N; i++) {
      this.p[i * 3] = a.x - 0.002 * i;
      this.p[i * 3 + 1] = a.y - l * i;
      this.p[i * 3 + 2] = a.z;
    }
    this.q.set(this.p);
    this.c.fill(0);
    this.stow = W.stow;
    this.stir = this.snapped = 0;
    this.clicked = W.tick;
  }

  step(h: number, W: World): void {
    const { p, q, at, air } = this;
    this.stow = W.stow;
    const l = (LONG * (1 - 0.94 * W.stow)) / (N - 1);
    if (W.tick !== this.clicked) {
      this.clicked = W.tick;
      this.stir = 1;
      W.snap(W.touch === 'leaf' ? 'rustle' : 'snap', 0.6);
    }
    this.stir *= Math.exp(-h * 3);
    // The wave: as many a second as the air's speed sets off a strip this long.
    at.set(p[(N >> 1) * 3], p[(N >> 1) * 3 + 1], p[(N >> 1) * 3 + 2]);
    W.windAt(at, air);
    const U = air.length();
    this.speed += (U - this.speed) * Math.min(1, h * 4);
    const wet = 1 - 0.55 * W.wet * (W.thick > 4 ? 0 : 1);
    const beat = (W.thick > 4 ? 0.12 : 0.55) + 0.2 * this.speed;
    this.wave = (this.wave + beat * h) % 1000;
    const strong = (W.thick > 4 ? 0.8 : 0.4 * Math.min(1, W.thick)) * Math.min(1, U / 9) * wet * (1 + 0.9 * this.stir);
    // (In still air it is let down softly, and hangs.)
    const damp = Math.exp(-h * (W.thick > 0 ? 0.6 + 4.5 * Math.max(0, 1 - U / 6) : 1.3));
    const g = 9.8 * W.weight * (1 + 0.8 * W.wet);
    const root = W.point(0, TOP - 0.012, 0);
    p[0] = q[0] = root.x;
    p[1] = q[1] = root.y;
    p[2] = q[2] = root.z;
    let tx = 0, ty = -1, tz = 0;
    // (The cloth's own friction, each part rubbing along with the last: all there is to calm it where there is no air.)
    const rub = 1 - Math.exp(-h * (W.thick > 0 ? 0 : 40));
    let ux = W.vel.x, uy = W.vel.y, uz = W.vel.z;
    for (let i = 1; i < N; i++) {
      const k = i * 3;
      let x = p[k], y = p[k + 1], z = p[k + 2];
      let vx = ((x - q[k]) / h) * damp, vy = ((y - q[k + 1]) / h) * damp, vz = ((z - q[k + 2]) / h) * damp;
      ux = vx += (ux - vx) * rub;
      uy = vy += (uy - vy) * rub;
      uz = vz += (uz - vz) * rub;
      q[k] = x;
      q[k + 1] = y;
      q[k + 2] = z;
      vy -= g * h;
      // Which way it runs here (from the last step's points).
      let dx = x - p[k - 3], dy = y - p[k - 2], dz = z - p[k - 1];
      let d = Math.hypot(dx, dy, dz) || 1;
      dx /= d;
      dy /= d;
      dz /= d;
      if (W.thick > 0) {
        W.windAt(at.set(x, y, z), air);
        const s = i / (N - 1);
        const a = 6.2832 * (this.wave - 1.75 * s);
        const amp = strong * air.length() * (0.25 + 0.75 * s);
        // (Up and down most, which is what the child sees of it, and to the sides out of step with that: it rolls as it goes.)
        air.y += amp * (1.15 * Math.sin(a) + 0.35 * Math.sin(a * 1.618 + 1)) - 0.09 * air.length();
        air.z += 0.6 * amp * Math.sin(a * 0.79 + 0.9);
        let rx = air.x - vx, ry = air.y - vy, rz = air.z - vz;
        const r = Math.hypot(rx, ry, rz) * W.thick;
        const n = rx * dx + ry * dy + rz * dz;
        const ka = 1 - Math.exp(-ALONG * r * h), kc = 1 - Math.exp(-ACROSS * wet * r * h);
        rx -= n * dx;
        ry -= n * dy;
        rz -= n * dz;
        vx += rx * kc + n * dx * ka;
        vy += ry * kc + n * dy * ka;
        vz += rz * kc + n * dz * ka;
      }
      x += vx * h;
      y += vy * h;
      z += vz * h;
      // It bends, but not to a point.
      if (i > 1) {
        const f = 0.06;
        x += (p[k - 3] + tx * l - x) * f;
        y += (p[k - 2] + ty * l - y) * f;
        z += (p[k - 1] + tz * l - z) * f;
      }
      at.set(x, y, z);
      W.keepOut(at, i === 1);
      // (What it comes up against stops it, and does not throw it back; nor is that a pull on the point before.)
      q[k] += at.x - x;
      q[k + 1] += at.y - y;
      q[k + 2] += at.z - z;
      this.c[k] = -at.x;
      this.c[k + 1] = -at.y;
      this.c[k + 2] = -at.z;
      // The same way from the last point, always.
      dx = at.x - p[k - 3];
      dy = at.y - p[k - 2];
      dz = at.z - p[k - 1];
      d = Math.hypot(dx, dy, dz);
      if (d < 1e-9) (dx = tx), (dy = ty), (dz = tz), (d = 1);
      tx = dx / d;
      ty = dy / d;
      tz = dz / d;
      p[k] = p[k - 3] + tx * l;
      p[k + 1] = p[k - 2] + ty * l;
      p[k + 2] = p[k - 1] + tz * l;
      for (let j = 0; j < 3; j++) this.c[k + j] += p[k + j];
    }
    // (Brought back, a point has dragged the one before it on as much: without that the end would whip ever harder.)
    for (let k = 3; k < N * 3 - 3; k++) q[k] += 0.9 * this.c[k + 3];
    // The end flicking over: a snap, when there is wind enough behind it.
    const e = (N - 1) * 3;
    const was = this.tip;
    this.tip = (p[e + 2] - q[e + 2]) / h;
    this.snapped -= h;
    if (was * this.tip < 0 && this.snapped < 0 && U * W.thick > 9 && W.thick < 4) {
      this.snapped = 0.32 + 0.5 * Math.abs(Math.sin(W.t * 7.3));
      W.snap('snap', 0.35 * Math.min(1, U / 17));
    }
  }

  outPast(z: number): boolean {
    for (let i = 1; i < N; i++) if (this.p[i * 3 + 2] > z) return true;
    return false;
  }
  /** The glass is there already: all of it in. */
  bringIn(z: number): void {
    for (let i = 1; i < N; i++) this.p[i * 3 + 2] = Math.min(this.p[i * 3 + 2], z);
    this.q.set(this.p);
  }

  private wx = 0;
  draw(W: World): void {
    const { p } = this;
    const P = this.pos.array as Float32Array;
    const M = this.nor.array as Float32Array;
    this.u.uRoll.value = 0.35 + 0.65 * this.stow;
    // Its breadth: along the stick where it is tied, then carried along the ribbon and rolled over by the air.
    let bx = W.up.x, by = W.up.y, bz = W.up.z;
    const roll = Math.min(1, W.thick) * Math.min(1, 0.25 + this.speed / 14);
    let tw = 0;
    for (let r = 0; r < ROWS; r++) {
      const i = Math.min(N - 2, Math.floor(r / SUB));
      const f = r / SUB - i;
      // (A smooth curve through the points.)
      const a = Math.max(0, i - 1) * 3, b = i * 3, c = b + 3, d = Math.min(N - 1, i + 2) * 3;
      const f2 = f * f, f3 = f2 * f;
      const wa = -0.5 * f3 + f2 - 0.5 * f, wb = 1.5 * f3 - 2.5 * f2 + 1, wc = -1.5 * f3 + 2 * f2 + 0.5 * f, wd = 0.5 * f3 - 0.5 * f2;
      const da = -1.5 * f2 + 2 * f - 0.5, db = 4.5 * f2 - 5 * f, dc = -4.5 * f2 + 4 * f + 0.5, dd = 1.5 * f2 - f;
      const x = wa * p[a] + wb * p[b] + wc * p[c] + wd * p[d];
      const y = wa * p[a + 1] + wb * p[b + 1] + wc * p[c + 1] + wd * p[d + 1];
      const z = wa * p[a + 2] + wb * p[b + 2] + wc * p[c + 2] + wd * p[d + 2];
      let tx = da * p[a] + db * p[b] + dc * p[c] + dd * p[d];
      let ty = da * p[a + 1] + db * p[b + 1] + dc * p[c + 1] + dd * p[d + 1];
      let tz = da * p[a + 2] + db * p[b + 2] + dc * p[c + 2] + dd * p[d + 2];
      let n = Math.hypot(tx, ty, tz) || 1;
      tx /= n;
      ty /= n;
      tz /= n;
      const s = r / (ROWS - 1);
      const to = roll * 2.5 * s * Math.sin(6.2832 * (0.62 * this.wave - 1.05 * s)) + 0.5 * s;
      const turn = to - tw;
      tw = to;
      // Square to the ribbon's way, then turned about it.
      let k = bx * tx + by * ty + bz * tz;
      bx -= k * tx;
      by -= k * ty;
      bz -= k * tz;
      n = Math.hypot(bx, by, bz);
      if (n < 1e-6) (bx = tz), (by = 0), (bz = -tx), (n = Math.hypot(bx, bz) || 1);
      bx /= n;
      by /= n;
      bz /= n;
      let nx = ty * bz - tz * by, ny = tz * bx - tx * bz, nz = tx * by - ty * bx;
      const co = Math.cos(turn), si = Math.sin(turn);
      const ox = bx, oy = by, oz = bz;
      bx = ox * co + nx * si;
      by = oy * co + ny * si;
      bz = oz * co + nz * si;
      nx = nx * co - ox * si;
      ny = ny * co - oy * si;
      nz = nz * co - oz * si;
      const w = HALF * (0.55 + 0.45 * Math.min(1, s * 14));
      // (The swallow's tail: the middle of the last rows stops short of the edges.)
      const cut = s > 0.985 ? -0.02 : 0;
      for (let j = 0; j < 3; j++) {
        const o = (r * 3 + j) * 3;
        const e = (j - 1) * w;
        const m = j === 1 ? cut : 0;
        P[o] = x + bx * e + tx * m;
        P[o + 1] = y + by * e + ty * m;
        P[o + 2] = z + bz * e + tz * m;
        M[o] = nx;
        M[o + 1] = ny;
        M[o + 2] = nz;
      }
    }
    this.pos.needsUpdate = true;
    this.nor.needsUpdate = true;
    this.hum.level = 0.75 * Math.min(1, ((this.speed * Math.min(1, W.thick)) / 17) ** 1.5) * (1 - this.stow);
    this.hum.pitch = 500 + 45 * this.speed;
    this.hum.beat = 1.5 + 0.75 * this.speed;
  }
  /** Testing: its end from its beginning, how long it is along itself, and the longest and shortest of its parts (all the same, or it has stretched). */
  get state() {
    const { p } = this;
    let long = 0, most = 0, least = 9;
    for (let i = 1; i < N; i++) {
      const d = Math.hypot(p[i * 3] - p[i * 3 - 3], p[i * 3 + 1] - p[i * 3 - 2], p[i * 3 + 2] - p[i * 3 - 1]);
      long += d;
      most = Math.max(most, d);
      least = Math.min(least, d);
    }
    const e = (N - 1) * 3;
    return { end: [p[e] - p[0], p[e + 1] - p[1], p[e + 2] - p[2]], long, most, least, stir: this.stir, points: Array.from(p) };
  }
  dispose(): void {}
}
