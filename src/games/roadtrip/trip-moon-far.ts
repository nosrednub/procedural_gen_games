// On the moon: the far side, where the Earth goes down behind the hills and there is only starlight. A great bowl
// lies in a crater there, listening. Small moths go round the lamps by the road. And on the highest hill, wings
// folded flat so that she might be part of it, sleeps the Luna: a moth as wide as a town. As the car comes near
// she opens, rises, comes over with one slow beat after another, and goes away up into the Milky Way.
import * as THREE from 'three';
import { lerp, smoothstep, clamp } from '../../engine/rng';
import type { DecorCtx } from './decor';
import type { CarView } from './land';
import { HALO, Solid, type V3 } from './trip-geo';
import { drop } from './trip-moon-air';
import { KIND, moonMats } from './trip-moon-mat';
import { DOWN, type MoonPlan, type Place } from './trip-moon-plan';
import type { Part } from './trip-moon-piece';
import { IVORY, WHITE } from './trip-moon-way';
import { SPRING } from './trip-moon-plain';
import { rock, skin, TAU } from './trip-shape';
import { RNG } from '../../engine/rng';

const c = (h: number) => new THREE.Color(h);
const PALE = c(0xa8e8bc), GREEN = c(0x74cca0), DEEP = c(0x3f9c90), EDGE = c(0xa8446c), RING = c(0xf6cc54), EYE = c(0x34408c), FUR = c(0xf6f2e6);

/** Where the listening bowl lies in a far side. */
export const bowlOf = (pl: Place) => ({ s: lerp(pl.s0, pl.s1, 0.26), d: 74, r: 34 });
export const bowl: Part = function* (p) {
  for (const pl of p.plan.places) {
    if (pl.kind !== 'far') continue;
    const o = bowlOf(pl);
    if (o.s < p.s0 || o.s >= p.s1) continue;
    const { solid, glow } = p, b = p.on(o.s, o.d, 2.5), R = o.r;
    const f = p.frame(o.s);
    // (It leans toward the road, so the inside of it is seen.)
    const P = (a: number, k: number, up = 0): V3 => {
      const x = Math.cos(a) * R * k, z = Math.sin(a) * R * k, h = k * k * 9 + up, t = 0.2;
      return [b[0] + f.fx * x + f.rx * (z * Math.cos(t) - h * Math.sin(t)), b[1] + h * Math.cos(t) + z * Math.sin(t), b[2] + f.fz * x + f.rz * (z * Math.cos(t) - h * Math.sin(t))];
    };
    const rings = 6, n = 30;
    for (let i = 0; i < rings; i++) for (let j = 0; j < n; j++) {
      const a = (j / n) * TAU, e = ((j + 1) / n) * TAU, k0 = i / rings, k1 = (i + 1) / rings;
      const col = (i + (j >> 1)) % 2 ? WHITE : IVORY;
      // (At the middle the four corners are three.)
      if (i) solid.quad(P(e, k0), P(a, k0), P(a, k1), P(e, k1), col);
      else solid.quad(P(a, 0), P(a, k1), P(e, k1), P(e, k1), col);
    }
    yield;
    for (let j = 0; j < n; j++) solid.bar(P((j / n) * TAU, 1), P(((j + 1) / n) * TAU, 1), 0.35, IVORY, 5);
    // Three masts, and what hangs from them over the middle, blinking to itself.
    const m = P(0, 0, 22);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * TAU + 0.5, foot = P(a, 1.12, -9), top: V3 = [foot[0], b[1] + 31, foot[2]];
      solid.bar([foot[0], foot[1] - 4, foot[2]], top, 0.7, WHITE, 7, 0.35);
      solid.bar(top, m, 0.09, IVORY, 4);
      solid.lathe(top[0], top[1] + 0.5, top[2], [[0.1, -0.4], [0.4, 0], [0.1, 0.4]], 7, new THREE.Color(1, 0.4, 0.32), 1);
      glow.dot(top[0], top[1] + 0.5, top[2], 2.6, new THREE.Color(1, 0.4, 0.32), 0.6, HALO, i / 3, 0.8, 0, 0.9);
    }
    solid.lathe(m[0], m[1], m[2], [[0.4, -2.4], [2.2, -0.6], [2.2, 0.6], [0.6, 1.8]], 12, c(0xe0a23c));
    solid.lathe(m[0], m[1] - 2.6, m[2], [[0.05, -0.6], [0.5, 0], [0.05, 0.5]], 8, SPRING, 1);
    glow.dot(m[0], m[1] - 2.6, m[2], 5, SPRING, 0.6, HALO, 0, 1.3, 0, 0.6);
    p.cast(o.s, o.d, 9, () => R * 0.9, 0, 5);
  }
};

/** Her, two units across the forewings and nose along +x. Drawn thirty times that. */
function luna(g: Solid): void {
  const eye = (x: number, z: number, ex: number, ez: number, r: number, base: THREE.Color): THREE.Color => {
    const d = Math.hypot(x - ex, z - ez) / r;
    return d < 0.35 ? EYE : d < 0.62 ? FUR : d < 1 ? RING : base;
  };
  for (const e of [-1, 1]) {
    // Forewing: long and hooked at the tip, a dark red line along its front edge.
    skin(g, 18, 10, (u, v) => {
      const front = 0.26 + 0.5 * u - 0.62 * u * u + 0.22 * Math.sin(u * Math.PI), back = -0.12 - 0.42 * u + 0.36 * u * u - 0.02 * Math.sin(u * 9);
      const tip = 1 - 0.86 * Math.pow(u, 5), mid = lerp(front, back, 0.35);
      return [mid + (lerp(front, back, v) - mid) * tip, 0.012 * Math.sin(v * Math.PI) + 0.03 * (1 - u), e * (0.05 + u * 1.5)];
    }, (u, v) => {
      if (v < 0.09) return EDGE;
      const x = v, z = u;
      const vein = Math.round(u * 18 + v * 10) % 5 === 0;
      return eye(x * 0.55, z, 0.24, 0.55, 0.1, v > 0.88 ? DEEP : vein ? GREEN : u < 0.12 ? FUR : PALE);
    }, KIND.FLAP, (u) => [e * (0.05 + u * 1.5), 0], false, 0.11);
    // Hindwing, and the long tail that streams from it.
    skin(g, 16, 6, (u, v) => {
      const w = (1 - 0.8 * Math.pow(u, 12)) * (u < 0.45 ? 0.5 * Math.sin((u / 0.45) * 1.75 + 0.5) : 0.5 * Math.sin(2.25) * Math.pow(1 - (u - 0.45) / 0.55, 1.6) + 0.07 + 0.06 * Math.sin(Math.max(0, u - 0.8) * 15));
      const z = 0.05 + 0.36 * Math.min(1, u * 1.6) + 0.18 * Math.sin(u * 3.4);
      return [0.06 - u * 1.75, -0.02, e * Math.max(0.03, z + (v - 0.5) * w)];
    }, (u, v) => (v < 0.1 || v > 0.92 ? EDGE : eye(u, v * 0.4, 0.24, 0.22, 0.075, u > 0.55 ? GREEN : PALE)), KIND.FLAP, (u, v) => [e * (0.16 + 0.4 * v), 0.55 + u * 1.5], false, 0.11);
    // Feathers for feelers.
    for (let i = 0; i < 9; i++) {
      const u = i / 8, at = (k: number): V3 => [0.42 + 0.2 * k - 0.05 * k * k, 0.05 + 0.03 * k, e * (0.03 + 0.17 * k)];
      if (i) g.bar(at((i - 1) / 8), at(u), 0.006, RING, 4);
      const q = at(u), l = 0.05 * Math.sin(u * 2.6 + 0.4);
      g.bar(q, [q[0] + l, q[1], q[2] - e * l * 0.6], 0.004, RING, 3);
      g.bar(q, [q[0] - l * 0.7, q[1], q[2] + e * l * 0.8], 0.004, RING, 3);
    }
    rock(g, [0.42, 0.03, 0.045 * e], 0.022, 0.022, new RNG(1), EYE, EYE, KIND.PLAIN, 0);
  }
  skin(g, 9, 12, (u, v) => {
    const r = [0.02, 0.055, 0.06, 0.085, 0.1, 0.085, 0.07, 0.055, 0.035, 0.005][Math.round(u * 9)];
    return [0.46 - u * 0.82, 0.02 + Math.cos(v * TAU) * r, Math.sin(v * TAU) * r * 1.1];
  }, (u) => (Math.round(u * 9) % 2 && u > 0.5 ? c(0xe8dcc0) : FUR), KIND.PLAIN, () => [0, 0], true, 0.12);
}

export class Luna {
  readonly mesh: THREE.Mesh;
  /** Seconds since she woke (less than 0: asleep), and how far off she is. */
  clock = -1;
  far = 1e9;
  on = false;
  readonly p = new THREE.Vector3();
  /** Called at each beat of her wings while she is near. */
  onBeat: (k: number) => void = () => {};
  onWake: () => void = () => {};
  private in: Place | null = null;
  private last = -1e9;
  private beat = 0;
  private lift: { value: number } = { value: 0 };
  private q = new THREE.Quaternion();
  private e = new THREE.Euler(0, 0, 0, 'YZX');
  private k = new THREE.Vector3();
  private a = new THREE.Vector3();
  private b = new THREE.Vector3();
  private w = { x: 0, z: 0 };
  static readonly SIZE = 33;
  constructor(private c: DecorCtx, private plan: MoonPlan) {
    const g = new Solid();
    luna(g);
    // Her wings have a clock of their own: folded flat while she sleeps.
    const base = moonMats().solid, mat = base.clone();
    mat.name = 'moon-luna';
    for (const k of Object.keys(base.uniforms)) mat.uniforms[k] = base.uniforms[k];
    mat.uniforms.uTime = this.lift;
    mat.vertexShader = base.vertexShader.replace('float t = uTime * vCol.a * 6.0 + aFace.y;', 'float t = uTime - aFace.y;').replace('float w = sin(t - abs(aFace.x) * 0.5) + 0.2 * sin(2.0 * t);', 'float open = clamp(uTime * 0.25, 0.0, 1.0);\n      float w = (sin(t - abs(aFace.x) * 0.9) * 0.55 + 0.1 * sin(2.0 * t)) * open - 0.35 * (1.0 - open);');
    this.mesh = new THREE.Mesh(g.geometry(), mat);
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.visible = false;
    c.world.add(this.mesh);
  }
  /** Where the car wakes her, in a far side. */
  wakes(pl: Place): number {
    return this.plan.peak(pl).s - 165;
  }
  /** Her way (world), T seconds after she wakes. */
  private way(pl: Place, T: number, out: THREE.Vector3): THREE.Vector3 {
    const R = this.c.route, o = this.plan.peak(pl);
    // (Ahead along the road from where she was woken, across it, and up.)
    const s0 = this.wakes(pl);
    const K: [number, number, number, number][] = [[0, o.s, o.d, o.h + 1.5], [3.5, o.s, o.d, o.h + 2], [8, o.s - 8, o.d - 14, o.h + 13], [14, s0 + 236, 138, 31], [20, s0 + 326, 134, 33], [26, s0 + 414, 142, 38], [33, s0 + 545, 185, 74], [42, s0 + 790, 360, 260], [56, s0 + 1350, 900, 900], [70, s0 + 2000, 1700, 1900]];
    let i = 0;
    while (i < K.length - 2 && K[i + 1][0] < T) i++;
    const g = (j: number) => K[clamp(j, 0, K.length - 1)], A = g(i), B = g(i + 1), h = B[0] - A[0], u = clamp((T - A[0]) / h, 0, 1);
    const at = (k: number) => {
      const m = (j: number) => (j <= 0 || j >= K.length - 1 ? 0 : (g(j + 1)[k] - g(j - 1)[k]) / (g(j + 1)[0] - g(j - 1)[0]));
      const u2 = u * u, u3 = u2 * u;
      return (2 * u3 - 3 * u2 + 1) * A[k] + (u3 - 2 * u2 + u) * h * m(i) + (3 * u2 - 2 * u3) * B[k] + (u3 - u2) * h * m(i + 1);
    };
    // (Beyond the road that is planned near her, straight on.)
    const s = at(1), near = Math.min(s, s0 + 480), q = R.at(near);
    R.worldOf(near, at(2), this.w);
    const y0 = R.roadY(o.s) + (T < 8 ? this.plan.rel(o.s, o.d) - o.h : 0) * (1 - smoothstep(3.5, 8, T));
    return out.set(this.w.x + Math.cos(q.h) * (s - near), y0 + at(3), this.w.z + Math.sin(q.h) * (s - near));
  }
  update(dt: number, car: CarView): void {
    const m = this.mesh, here = car.s > DOWN ? this.plan.placeAt(car.s) : null, next = car.s > DOWN ? this.plan.placeAt(car.s + 200) : null;
    const pl = here?.kind === 'far' ? here : next?.kind === 'far' ? next : null;
    if (!pl) {
      m.visible = this.on = false;
      this.in = null;
      this.clock = -1;
      this.last = car.s;
      return;
    }
    const w = this.wakes(pl);
    if (pl !== this.in || Math.abs(car.s - this.last) > 40) this.clock = car.s < w ? -1 : (car.s - w) / 12;
    else if (this.clock >= 0) this.clock += dt;
    if (this.clock < 0 && car.s >= w) (this.clock = 0), this.onWake();
    this.in = pl;
    this.last = car.s;
    const T = this.clock;
    if (T > 69) {
      m.visible = this.on = false;
      return;
    }
    this.on = true;
    this.way(pl, Math.max(0, T), this.a);
    this.way(pl, Math.max(0, T) + 0.6, this.b).sub(this.a);
    const L = Math.hypot(this.b.x, this.b.z);
    const h = this.c.route.at(this.plan.peak(pl).s).h;
    // Asleep she sits across the hill, head to the road; and turns into her flight as she rises.
    const rest = h - 2.1, go = L > 0.05 ? Math.atan2(this.b.z, this.b.x) : rest, k = smoothstep(4, 11, T);
    const yaw = rest + Math.atan2(Math.sin(go - rest), Math.cos(go - rest)) * k;
    const pitch = clamp(Math.atan2(this.b.y, Math.max(L, 1e-3)), -0.5, 0.75) * k;
    // (She leans toward the car as she passes, so that her back is seen.)
    const roll = -0.85 * smoothstep(8, 15, T) * (1 - smoothstep(27, 38, T)) + 0.16 * (1 - k);
    this.q.setFromEuler(this.e.set(roll, -yaw, pitch, 'YZX'));
    this.p.copy(this.a);
    const o = this.c.world.position, off = Math.hypot(this.a.x + o.x, this.a.z + o.z);
    this.far = Math.hypot(off, this.a.y + o.y);
    // (She does not go down with the ground as it curves away: she flies.)
    this.a.y += drop(off) * k;
    m.matrix.compose(this.a, this.q, this.k.setScalar(Luna.SIZE));
    m.matrixWorldNeedsUpdate = true;
    m.visible = true;
    // Slow beats, quicker as she climbs from the hill.
    const v = T < 0 ? 0 : 1.15 + 0.5 * smoothstep(3, 8, T) * (1 - smoothstep(12, 18, T));
    this.lift.value = T < 0 ? 0 : this.lift.value > 0 && T > dt * 1.5 && Math.abs(this.lift.value) < 400 ? this.lift.value + v * dt : T * 1.3;
    const n = Math.floor(this.lift.value / TAU);
    if (T > 4 && n !== this.beat) (this.beat = n), this.onBeat(clamp(1.2 - this.far / 260, 0, 1));
  }
}
