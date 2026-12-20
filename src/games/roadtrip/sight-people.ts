// People (and a dog, and a bicycle) for the roadside sights: small jointed
// figures built from the painter's boxes (traffic-geo.ts), each limb its own
// mesh on a pivot so it can cast a fly line, wave, pedal or run. A figure
// stands at its feet and faces +x; +z is its right hand.
import * as THREE from 'three';
import type { RNG } from '../../engine/rng';
import { PGeo, SK } from './traffic-geo';
import { makeVehicle, VehicleKind, Zone } from './traffic-veh';
import { releaseVehicleMaterial } from './vehicle-mat';

export interface Look {
  shirt: number;
  pants: number;
  skin?: number;
  hat?: number | null;
  hair?: number;
  /** Waders up to the chest (a fly fisherman), or boots. */
  waders?: number;
  /** Overall size: 1 a grown-up, ~0.7 a child. */
  k?: number;
}

const SKIN = [0xd8a888, 0xc8946c, 0x9a6a4a, 0xe8c0a0, 0x7a5038];

function part(build: (g: PGeo) => void): THREE.Mesh {
  const g = new PGeo();
  build(g);
  const m = g.mesh(true)!;
  m.userData.dynamic = true;
  return m;
}

function pivot(parent: THREE.Object3D, x: number, y: number, z: number): THREE.Group {
  const p = new THREE.Group();
  p.position.set(x, y, z);
  parent.add(p);
  return p;
}

export class Figure {
  readonly root = new THREE.Group();
  /** The body above the hips (leans). */
  readonly body: THREE.Group;
  readonly head: THREE.Group;
  /** Shoulders and elbows, right (+z) and left. Arms hang down -y; rotate z to swing forward (+), x to raise sideways. */
  readonly armR: THREE.Group;
  readonly foreR: THREE.Group;
  readonly armL: THREE.Group;
  readonly foreL: THREE.Group;
  /** Hips: legs hang down -y. */
  readonly legR: THREE.Group;
  readonly legL: THREE.Group;
  readonly kneeR: THREE.Group;
  readonly kneeL: THREE.Group;
  /** The right hand (end of the forearm), for holding things. */
  readonly handR: THREE.Group;
  readonly handL: THREE.Group;

  constructor(o: Look, seed = 0) {
    const k = o.k ?? 1;
    const skin = o.skin ?? SKIN[Math.abs(seed) % SKIN.length];
    const r = this.root;
    const hipY = 0.86 * k;
    const legLen = 0.44 * k;
    const legW = 0.075 * k;
    const lowerCol = o.waders ?? o.pants;
    const leg = (side: number) => {
      const hip = pivot(r, 0, hipY, side * 0.1 * k);
      hip.add(part((g) => g.box(-legW, legW, -legLen, 0.02, -legW, legW, lowerCol, SK.paint)));
      const knee = pivot(hip, 0, -legLen, 0);
      knee.add(
        part((g) => {
          g.box(-legW * 0.92, legW * 0.92, -legLen + 0.02, 0, -legW * 0.92, legW * 0.92, lowerCol, SK.paint);
          // Boot.
          g.box(-legW * 1.1, legW * 1.9, -legLen - 0.04 * k, -legLen + 0.08 * k, -legW * 1.05, legW * 1.05, o.waders ? 0x3a3a34 : 0x3a2a20, SK.paint);
        }),
      );
      return [hip, knee];
    };
    [this.legR, this.kneeR] = leg(1);
    [this.legL, this.kneeL] = leg(-1);
    this.body = pivot(r, 0, hipY, 0);
    const tH = 0.56 * k;
    const tW = 0.19 * k;
    const tD = 0.11 * k;
    this.body.add(
      part((g) => {
        g.box(-tD, tD, 0, tH, -tW, tW, o.shirt, SK.paint);
        // Waders' bib over the shirt.
        if (o.waders) g.box(-tD - 0.005, tD + 0.005, 0, tH * 0.62, -tW * 0.85, tW * 0.85, o.waders, SK.paint);
        // Belt.
        else g.box(-tD - 0.005, tD + 0.005, 0, 0.05 * k, -tW - 0.003, tW + 0.003, 0x2a2420, SK.paint);
        // Neck.
        g.box(-0.04 * k, 0.04 * k, tH, tH + 0.06 * k, -0.04 * k, 0.04 * k, skin, SK.paint);
      }),
    );
    this.head = pivot(this.body, 0, tH + 0.05 * k, 0);
    const hr = 0.1 * k;
    const hat = o.hat;
    this.head.add(
      part((g) => {
        g.box(-hr, hr, 0, hr * 2.2, -hr * 0.9, hr * 0.9, skin, SK.paint);
        // Hair at the back.
        g.box(-hr - 0.005, -hr * 0.2, hr * 0.9, hr * 2.25, -hr * 0.95, hr * 0.95, o.hair ?? 0x4a3424, SK.paint);
        if (hat !== null && hat !== undefined) {
          // A brimmed hat (a fisherman's, a cap).
          g.box(-hr * 1.6, hr * 1.6, hr * 2.05, hr * 2.2, -hr * 1.5, hr * 1.5, hat, SK.paint);
          g.box(-hr * 1.02, hr * 1.02, hr * 2.2, hr * 2.85, -hr * 0.98, hr * 0.98, hat, SK.paint);
        } else g.box(-hr * 1.02, hr * 1.02, hr * 2.05, hr * 2.4, -hr * 0.96, hr * 0.96, o.hair ?? 0x4a3424, SK.paint);
      }),
    );
    const upper = 0.27 * k;
    const fore = 0.26 * k;
    const aw = 0.055 * k;
    const arm = (side: number): [THREE.Group, THREE.Group, THREE.Group] => {
      const sh = pivot(this.body, 0, tH - 0.06 * k, side * (tW + aw));
      sh.add(part((g) => g.box(-aw, aw, -upper, 0.03, -aw, aw, o.shirt, SK.paint)));
      const el = pivot(sh, 0, -upper, 0);
      el.add(
        part((g) => {
          g.box(-aw * 0.9, aw * 0.9, -fore, 0, -aw * 0.9, aw * 0.9, o.shirt, SK.paint);
          g.box(-aw * 0.85, aw * 0.85, -fore - 0.08 * k, -fore, -aw * 0.7, aw * 0.7, skin, SK.paint);
        }),
      );
      const hand = pivot(el, 0, -fore - 0.05 * k, 0);
      return [sh, el, hand];
    };
    [this.armR, this.foreR, this.handR] = arm(1);
    [this.armL, this.foreL, this.handL] = arm(-1);
  }

  /** A wave of the right arm: up, and the forearm swinging side to side (phase in seconds). */
  wave(ph: number, amount: number): void {
    this.armR.rotation.set(-2.5 * amount, 0, 0.25 * amount);
    this.foreR.rotation.set(Math.sin(ph * 9) * 0.5 * amount, 0, 0);
  }

  /** Walking (or running) legs and arms; phase in radians. */
  stride(ph: number, amount: number): void {
    const a = Math.sin(ph) * 0.55 * amount;
    this.legR.rotation.z = a;
    this.legL.rotation.z = -a;
    this.kneeR.rotation.z = -Math.max(0, -Math.cos(ph)) * 0.7 * amount;
    this.kneeL.rotation.z = -Math.max(0, Math.cos(ph)) * 0.7 * amount;
    this.armR.rotation.z = -a * 0.8;
    this.armL.rotation.z = a * 0.8;
  }

  dispose(): void {
    this.root.removeFromParent();
    this.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) m.geometry.dispose();
    });
  }
}

/** A dog: body, head, tail and four legs (pivots), facing +x. */
export class Dog {
  readonly root = new THREE.Group();
  readonly legs: THREE.Group[] = [];
  readonly tail: THREE.Group;
  readonly head: THREE.Group;
  constructor(coat: number, k = 1) {
    const r = this.root;
    const by = 0.42 * k;
    r.add(
      part((g) => {
        g.box(-0.34 * k, 0.3 * k, by, by + 0.24 * k, -0.11 * k, 0.11 * k, coat, SK.paint);
        g.box(-0.34 * k, -0.2 * k, by - 0.02, by + 0.2 * k, -0.115 * k, 0.115 * k, coat, SK.paint);
      }),
    );
    this.head = pivot(r, 0.3 * k, by + 0.2 * k, 0);
    this.head.add(
      part((g) => {
        g.box(-0.04 * k, 0.16 * k, -0.02 * k, 0.15 * k, -0.08 * k, 0.08 * k, coat, SK.paint);
        g.box(0.14 * k, 0.25 * k, -0.01 * k, 0.07 * k, -0.045 * k, 0.045 * k, coat, SK.paint);
        g.box(0.24 * k, 0.26 * k, 0.03 * k, 0.07 * k, -0.025 * k, 0.025 * k, 0x1a1412, SK.paint);
        // Ears.
        for (const s of [1, -1]) g.box(-0.02 * k, 0.05 * k, 0.1 * k, 0.2 * k, s * 0.05 * k - 0.025 * k, s * 0.05 * k + 0.025 * k, 0x3a2a20, SK.paint);
      }),
    );
    this.tail = pivot(r, -0.34 * k, by + 0.2 * k, 0);
    this.tail.add(part((g) => g.box(-0.24 * k, 0, -0.02 * k, 0.03 * k, -0.025 * k, 0.025 * k, coat, SK.paint)));
    for (const [x, z] of [[0.22, 0.07], [0.22, -0.07], [-0.26, 0.07], [-0.26, -0.07]]) {
      const l = pivot(r, x * k, by + 0.02, z * k);
      l.add(part((g) => g.box(-0.03 * k, 0.03 * k, -by, 0, -0.03 * k, 0.03 * k, coat, SK.paint)));
      this.legs.push(l);
    }
  }

  /** Running (amount 1), trotting, or standing (0); phase in radians. */
  run(ph: number, amount: number): void {
    const a = Math.sin(ph) * 0.7 * amount;
    this.legs[0].rotation.z = a;
    this.legs[1].rotation.z = a * 0.8;
    this.legs[2].rotation.z = -a;
    this.legs[3].rotation.z = -a * 0.8;
    this.tail.rotation.z = 0.5 + Math.sin(ph * 2.2) * 0.3;
    this.root.children[0].position.y = Math.abs(Math.sin(ph)) * 0.05 * amount;
  }

  dispose(): void {
    this.root.removeFromParent();
    this.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) m.geometry.dispose();
    });
  }
}

/** A child's bicycle facing +x, wheels turning (`spin` the front and back wheel groups). */
export class Bike {
  readonly root = new THREE.Group();
  readonly wheels: THREE.Group[] = [];
  readonly cranks: THREE.Group;
  constructor(frame: number) {
    const R = 0.25;
    for (const x of [0.42, -0.42]) {
      const w = pivot(this.root, x, R, 0);
      w.add(
        part((g) => {
          // Tyre as a thin ring of quads, and two spokes.
          const n = 14;
          for (let i = 0; i < n; i++) {
            const a0 = (i / n) * Math.PI * 2;
            const a1 = ((i + 1) / n) * Math.PI * 2;
            const p = (a: number, r: number, z: number) => [Math.cos(a) * r, Math.sin(a) * r, z];
            g.quad([p(a0, R, -0.02), p(a1, R, -0.02), p(a1, R, 0.02), p(a0, R, 0.02)], 0x1a1a1c, SK.tyre);
            g.quad([p(a0, R * 0.86, 0.021), p(a1, R * 0.86, 0.021), p(a1, R, 0.021), p(a0, R, 0.021)], 0x222224, SK.tyre, new THREE.Vector3(0, 0, 1));
            g.quad([p(a0, R * 0.86, -0.021), p(a0, R, -0.021), p(a1, R, -0.021), p(a1, R * 0.86, -0.021)], 0x222224, SK.tyre, new THREE.Vector3(0, 0, -1));
          }
          g.box(-R * 0.85, R * 0.85, -0.008, 0.008, -0.006, 0.006, 0xb8b8b8, SK.chrome);
          g.box(-0.008, 0.008, -R * 0.85, R * 0.85, -0.006, 0.006, 0xb8b8b8, SK.chrome);
        }),
      );
      this.wheels.push(w);
    }
    this.root.add(
      part((g) => {
        const bar = (a: number[], b: number[], w = 0.022) => {
          // A tube from a to b in the x-y plane.
          const dx = b[0] - a[0];
          const dy = b[1] - a[1];
          const L = Math.hypot(dx, dy);
          const nx = (-dy / L) * w;
          const ny = (dx / L) * w;
          for (const z of [w, -w]) g.quad([[a[0] + nx, a[1] + ny, z], [b[0] + nx, b[1] + ny, z], [b[0] - nx, b[1] - ny, z], [a[0] - nx, a[1] - ny, z]], frame, SK.paint, new THREE.Vector3(0, 0, Math.sign(z)));
          g.quad([[a[0] + nx, a[1] + ny, -w], [b[0] + nx, b[1] + ny, -w], [b[0] + nx, b[1] + ny, w], [a[0] + nx, a[1] + ny, w]], frame, SK.paint, new THREE.Vector3(nx, ny, 0));
        };
        const crank = [0, 0.24];
        const seat = [-0.16, 0.62];
        const head = [0.32, 0.66];
        bar([-0.42, R], crank);
        bar([-0.42, R], seat);
        bar(crank, seat);
        bar(crank, head);
        bar(seat, head);
        bar(head, [0.42, R]);
        bar(head, [0.3, 0.8], 0.016);
        // Handlebar and saddle.
        g.box(0.26, 0.34, 0.78, 0.82, -0.22, 0.22, 0x2a2a2a, SK.rubber);
        g.box(-0.24, -0.06, 0.62, 0.67, -0.06, 0.06, 0x2a2420, SK.rubber);
      }),
    );
    this.cranks = pivot(this.root, 0, 0.24, 0);
    this.cranks.add(part((g) => g.box(-0.02, 0.02, -0.13, 0.13, -0.09, 0.09, 0x6a6a6a, SK.chrome)));
  }

  spin(a: number): void {
    for (const w of this.wheels) w.rotation.z = -a;
    this.cranks.rotation.z = -a * 0.45;
  }

  dispose(): void {
    this.root.removeFromParent();
    this.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) m.geometry.dispose();
    });
  }
}

/** A world-space yaw for three.js objects facing +x: heading angle h (x = cos h, z = sin h) to rotation.y. */
export const yawOf = (h: number) => -h;

/** A car or pickup parked (its own material, returned to the pool on dispose), facing +x. */
export function parkedCar(kind: VehicleKind, rng: RNG, zone: Zone): { obj: THREE.Object3D; len: number; dispose(): void } {
  const built = makeVehicle(kind, rng, zone);
  const mesh = built.mesh(true);
  const obj = new THREE.Group();
  obj.add(mesh);
  return {
    obj,
    len: built.len,
    dispose() {
      obj.removeFromParent();
      releaseVehicleMaterial(mesh.material as THREE.Material);
      built.release();
    },
  };
}
