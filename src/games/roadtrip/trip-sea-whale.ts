// Under the sea: the large animals, each with a place on the road where it comes to look at the car and goes
// again. Where each one is follows from where the car is, not from the clock, so nobody misses them: a turtle
// that swims along by the hand and then goes up for air, a ray over the city's roofs, and at the blue edge a
// whale with her calf, who come up out of the deep, keep company for a while, and leave.
import * as THREE from 'three';
import { clamp, smoothstep, type RNG } from '../../engine/rng';
import type { DecorCtx } from './decor';
import type { CarView } from './land';
import { Solid, type V3 } from './trip-geo';
import { hex, rock, skin } from './trip-sea-grow';
import { KIND, seaMats } from './trip-sea-mat';
import { type Place, type PlaceKind, type SeaPlan } from './trip-sea-plan';

const TAU = Math.PI * 2;
/** (An eye is round: no chance in it.) */
const EVEN = { range: () => 1, next: () => 0.5 } as unknown as RNG;

/** A whale 15 metres long, nose along +x, its middle at 0. */
export function whaleBody(g: Solid): void {
  const back = hex(0x3c5c84), side = hex(0x5a80a8), belly = hex(0xe4ecec), groove = hex(0xa8bccc);
  // Along her from the nose: how far back, half height above and below, half width.
  const R: [number, number, number, number][] = [[7.4, 0.12, 0.2, 0.2], [6.9, 0.55, 0.8, 0.85], [5.8, 0.95, 1.35, 1.35], [4.2, 1.25, 1.75, 1.7], [2.2, 1.45, 1.75, 1.8], [0, 1.4, 1.5, 1.65], [-2.2, 1.15, 1.1, 1.25], [-4.2, 0.78, 0.72, 0.78], [-6, 0.45, 0.4, 0.38], [-7.3, 0.22, 0.2, 0.16]];
  const n = R.length - 1;
  skin(g, n, 20, (u, v) => {
    const [x, up, dn, w] = R[Math.round(u * n)], a = v * TAU, y = Math.cos(a);
    return [x, y > 0 ? y * up : y * dn, Math.sin(a) * w];
  }, (u, v) => {
    const y = Math.cos(v * TAU), k = Math.round(v * 20);
    return y < -0.28 && u < 0.62 ? (k % 2 ? belly : groove) : y < -0.05 && u < 0.72 ? belly : y > 0.45 ? back : side;
  }, KIND.SWIM, (u) => [Math.max(0, 3 - R[Math.round(u * n)][0]), 0], true, 0.09);
  // Her mouth's long line, and an eye.
  for (const e of [-1, 1]) {
    const m: V3[] = [[7.35, -0.1, 0.22], [6.2, -0.42, 1.12], [5, -0.4, 1.56], [4.35, -0.12, 1.7]];
    for (let i = 0; i < 3; i++) g.bar([m[i][0], m[i][1], m[i][2] * e], [m[i + 1][0], m[i + 1][1], m[i + 1][2] * e], 0.045, hex(0x1c2c44), 4);
    rock(g, [4, 0.2, 1.68 * e], 0.17, 0.17, EVEN, hex(0x101828), hex(0x101828), KIND.CORAL, 0, 2);
    rock(g, [4.06, 0.27, 1.78 * e], 0.05, 0.05, EVEN, hex(0xffffff), hex(0xffffff), KIND.CORAL, 0, 2);
    // A long flipper, and half her tail.
    skin(g, 6, 3, (u, v) => {
      const c = 0.55 * Math.sin(Math.PI * Math.min(1, 0.22 + u * 0.8)) + 0.05;
      return [3 - u * 2.4 + (0.5 - v) * 2 * c, -0.85 - u * 1.2 + 0.1 * Math.sin(v * Math.PI), e * (1.45 + u * 3.6)];
    }, (u, v) => (v > 0.4 && v < 0.7 ? side : back), KIND.FLAP, (u) => [e * u * 1.6, 0.8], false, 0.09);
    skin(g, 5, 3, (u, v) => {
      const c = 1.05 * (1 - u * u * 0.85);
      return [-7.1 - u * 0.95 + (0.5 - v) * 1.7 * c + (v > 0.9 ? 0.25 * Math.sin(u * 3) : 0), 0.02, e * u * 2.7];
    }, () => back, KIND.SWIM, (u, v) => [10.2 + v * 0.8 + u * 0.4, 0], false, 0.09);
  }
  skin(g, 3, 2, (u, v) => [-2.9 - u * 0.8 + (0.5 - v) * 1.7 * (1 - u), 1 + u * 0.75, 0], () => back, KIND.SWIM, () => [6, 0], false, 0.09);
}
/** A turtle about a metre long, nose along +x. */
export function turtleBody(g: Solid): void {
  const skinC = hex(0x8fae68), pale = hex(0xe4d8a4), shell = hex(0x7a5a34), plate = hex(0xb4863c);
  const D = (u: number, v: number, up: number): V3 => {
    const a = v * TAU, r = Math.sin((u * Math.PI) / 2);
    return [Math.cos(a) * r * (Math.cos(a) > 0 ? 0.47 : 0.55), up * Math.cos((u * Math.PI) / 2), Math.sin(a) * r * 0.42];
  };
  skin(g, 5, 12, (u, v) => D(u, v, 0.25), (u, v) => ((Math.round(u * 5) + (Math.round(v * 12) >> 1)) % 2 ? shell : plate), KIND.CORAL, () => [2, 0]);
  skin(g, 3, 12, (u, v) => D(u, v, -0.1), () => pale, KIND.CORAL, () => [2, 0]);
  skin(g, 6, 8, (u, v) => {
    const a = v * TAU, r = [0.07, 0.08, 0.1, 0.12, 0.115, 0.07, 0.01][Math.round(u * 6)];
    return [0.42 + u * 0.38, 0.05 + 0.05 * u + Math.cos(a) * r, Math.sin(a) * r * 0.85];
  }, (_, v) => (v > 0.3 && v < 0.7 ? pale : skinC), KIND.CORAL);
  for (const e of [-1, 1]) {
    rock(g, [0.69, 0.12, 0.085 * e], 0.028, 0.028, EVEN, hex(0x141414), hex(0x141414), KIND.CORAL, 0, 2);
    skin(g, 5, 2, (u, v) => [0.33 - u * 0.36 + (0.5 - v) * (0.26 - 0.18 * u), 0.02, e * (0.3 + u * 0.66)], (u, v) => (v === 0.5 ? skinC : pale), KIND.FLAP, (u) => [e * u * 0.62, 0], false, 0.42);
    skin(g, 3, 2, (u, v) => [-0.42 - u * 0.26 + (0.5 - v) * 0.16, 0, e * (0.22 + u * 0.18)], () => skinC, KIND.FLAP, (u) => [e * u * 0.2, 1.5], false, 0.42);
  }
}
/** A ray two metres across the wings, nose along +x. */
export function rayBody(g: Solid): void {
  const top = hex(0x3c5878), spot = hex(0xa8c8d8), under = hex(0xf0ece0);
  for (const face of [1, -1])
    skin(g, 14, 6, (u, v) => {
      const z = (u - 0.5) * 2, a = Math.abs(z), c = 0.52 * Math.pow(1 - a, 0.75) + 0.03;
      return [0.18 - a * 0.42 + (0.5 - v) * 2 * c, face * 0.11 * Math.pow(1 - a, 1.6) * Math.sin(v * Math.PI), z];
    }, (u, v) => (face < 0 ? under : (Math.round(u * 14) * 5 + Math.round(v * 6) * 3) % 7 === 0 ? spot : top), KIND.FLAP, (u) => [(u - 0.5) * 1.5, 0], false, 0.3);
  for (const e of [-1, 1]) {
    g.bar([0.66, 0, 0.12 * e], [0.88, -0.03, 0.17 * e], 0.035, top, 4, 0.02);
    rock(g, [0.55, 0.07, 0.17 * e], 0.035, 0.035, EVEN, hex(0x101010), hex(0x101010), KIND.CORAL, 0, 2);
  }
  g.bar([-0.35, 0, 0], [-1.6, 0.02, 0], 0.028, top, 4, 0.008);
}

/** Where an animal is against the car: metres ahead along the road, across it, and over the road; and how far through its visit (0..1). */
type Course = (u: number, out: { a: number; d: number; y: number; roll: number }) => void;
interface Guest {
  id: string;
  kind: PlaceKind;
  /** Where in its place the visit begins (0..1 of the place) and how many metres of road it lasts. */
  from: number;
  long: number;
  size: number;
  course: Course;
  mesh: THREE.Mesh;
  /** It has turned away early, from a hand: metres of its visit to skip. */
  shy: number;
  want: number;
  p: THREE.Vector3;
  on: boolean;
}
const ease = (a: number, b: number, u: number) => smoothstep(a, b, u);
const mix = (a: number, b: number, k: number) => a + (b - a) * k;

export class Guests {
  readonly list: Guest[] = [];
  private p0 = new THREE.Vector3();
  private p1 = new THREE.Vector3();
  private w = { x: 0, z: 0 };
  private o = { a: 0, d: 0, y: 0, roll: 0 };
  constructor(private c: DecorCtx, private plan: SeaPlan) {
    const add = (id: string, kind: PlaceKind, from: number, long: number, size: number, body: (g: Solid) => void, course: Course) => {
      const g = new Solid();
      body(g);
      const mesh = new THREE.Mesh(g.geometry(), seaMats().solid);
      mesh.frustumCulled = false;
      mesh.matrixAutoUpdate = false;
      mesh.visible = false;
      c.world.add(mesh);
      this.list.push({ id, kind, from, long, size, course, mesh, shy: 0, want: 0, p: new THREE.Vector3(), on: false });
    };
    // The turtle: up from the reef ahead, along by the hand, then off and up to the surface, and down again.
    add('turtle', 'coral', 0.36, 330, 1.15, turtleBody, (u, o) => {
      const near = ease(0, 0.24, u) * (1 - ease(0.62, 0.86, u));
      o.a = mix(u < 0.5 ? 34 : 15, 3.1, near) + 0.5 * Math.sin(u * 40);
      o.d = mix(u < 0.5 ? 19 : 17, 4.1, near) + 0.25 * Math.sin(u * 27);
      o.y = mix(u < 0.5 ? 2.2 : 8.6 - 7 * ease(0.92, 1, u), 1.25, near) + 0.12 * Math.sin(u * 33);
    });
    // A ray, over the balustrade and away across the roofs.
    add('ray', 'city', 0.24, 300, 2.1, rayBody, (u, o) => {
      const near = ease(0, 0.3, u) * (1 - ease(0.6, 0.95, u));
      o.a = mix(u < 0.5 ? 42 : 30, 5, near);
      o.d = mix(u < 0.5 ? 30 : 46, 6.3, near) + 0.8 * Math.sin(u * 20);
      o.y = mix(u < 0.5 ? 7 : 5, 1.5, near) + 0.5 * Math.sin(u * 17);
      // (It banks toward the car, so its back is seen.)
      o.roll = -0.55 * near + 0.2 * Math.sin(u * 23);
    });
    const whale = (a: number, d: number, y: number, late: number): Course => (u0, o) => {
      const u = clamp(u0 - late, 0, 1);
      const near = ease(0.02, 0.42, u) * (1 - ease(0.68, 1, u));
      o.a = (u < 0.55 ? mix(74, 17, ease(0, 0.45, u)) : mix(17, 48, ease(0.6, 1, u))) + a;
      o.d = mix(u < 0.5 ? 74 : 96, 22, near) + d;
      o.y = mix(u < 0.5 ? -26 : -13, 1.6, near) + y + 1.2 * Math.sin(u * 14 + late * 40);
    };
    add('whale', 'edge', 0.2, 640, 1.45, whaleBody, whale(0, 0, 0, 0));
    add('calf', 'edge', 0.2, 640, 0.5, whaleBody, whale(3, -5, 5.4, 0.015));
  }
  /** Nothing is as shy of anything as a turtle is of a finger. */
  shoo(id: string): void {
    const g = this.list.find((q) => q.id === id);
    if (g && g.on) g.want = Math.max(g.want, g.long * 0.4);
  }
  /** Where in the world a guest is, or null when it isn't about. */
  at(id: string): THREE.Vector3 | null {
    const g = this.list.find((q) => q.id === id)!;
    return g.on ? g.p : null;
  }
  private last = 0;
  /** The road position where a guest's visit in place `p` begins. */
  begins(g: Guest, p: Place): number {
    return p.s0 + (p.s1 - p.s0) * g.from;
  }
  update(dt: number, car: CarView): void {
    const R = this.c.route;
    for (const g of this.list) {
      g.on = false;
      const p = this.plan.placeAt(car.s);
      if (p.kind === g.kind) {
        const b = this.begins(g, p);
        // (Before it, or put somewhere else along the road: as if it had never been touched.)
        if (car.s < b || Math.abs(car.s - this.last) > 40) g.shy = g.want = 0;
        g.shy += clamp(g.want - g.shy, 0, dt * 38);
        const u = (car.s - b + (car.s > b ? g.shy : 0)) / g.long;
        if (u > 0 && u < 1) {
          g.on = true;
          this.o.roll = 0;
          // (Its course is against the car: touched, it gets on with leaving, and is not further along the road for it.)
          const at = (q: number, go: number, out: THREE.Vector3) => {
            g.course(q, this.o);
            const s = Math.max(0, car.s + go + this.o.a);
            R.worldOf(s, this.o.d, this.w);
            return out.set(this.w.x, R.roadY(car.s) + this.o.y, this.w.z);
          };
          at(Math.min(1, u + 0.012), 0.012 * g.long, this.p1);
          at(u, 0, this.p0);
          g.p.copy(this.p0);
          this.dir.subVectors(this.p1, this.p0);
          const L = Math.max(1e-3, Math.hypot(this.dir.x, this.dir.z));
          const yaw = Math.atan2(this.dir.z, this.dir.x), pitch = clamp(Math.atan2(this.dir.y, L), -0.6, 0.6);
          this.q.setFromEuler(this.e.set(this.o.roll, -yaw, pitch, 'YZX'));
          // (It comes out of the haze small and faint, and is never there all at once.)
          const m = g.mesh;
          m.matrix.compose(this.p0, this.q, this.k.setScalar(g.size));
          m.matrixWorldNeedsUpdate = true;
        }
      }
      if (g.mesh.visible !== g.on) g.mesh.visible = g.on;
    }
    this.last = car.s;
  }
  private dir = new THREE.Vector3();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private k = new THREE.Vector3();
}
