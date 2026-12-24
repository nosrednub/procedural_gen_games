// Road works on the child's side of the road: a warning sign, a taper of cones,
// a flagger with a STOP/SLOW paddle, a pickup, workers in vests, a small
// excavator, barrels and a heap of gravel. The car waits at the flagger's STOP,
// then crawls past on SLOW.
//
// Built in the zone's own frame (x along the road from the start of the work
// zone, z across with the child's side positive), the road being straight there.
// On the left seat (lane.ts) that is the oncoming lane's shoulder: the cones taper in for
// those coming the other way, who have their own warning signs, and the flagger holding us
// (they have the narrowed road to themselves meanwhile) stands on our own side.
import * as THREE from 'three';
import { RNG } from '../../engine/rng';
import type { Route } from './route';
import { lane } from './lane';
import { PGeo, SK } from './traffic-geo';
import { person, makeVehicle, Built } from './traffic-veh';
import { releaseVehicleMaterial } from './vehicle-mat';

const ORANGE = 0xe8661a;
const VEST = 0xd8e02a;

function diamond(g: PGeo, x: number, z: number, y: number, size: number, face: number, color: number, glyph: number): void {
  const n = new THREE.Vector3(face, 0, 0);
  const q = (r: number): number[][] => [[x, y + r, z], [x, y, z + r], [x, y - r, z], [x, y, z - r]];
  g.box(x - 0.04, x + 0.04, 0, y - size * 0.5, z - 0.04, z + 0.04, 0x6c7074, SK.plain);
  g.quad(q(size).map((p) => [p[0] - face * 0.0, p[1], p[2]]), 0x1a1612, SK.plain, n);
  const inner = q(size * 0.92).map((p) => [p[0] + face * 0.01, p[1], p[2]]);
  g.quad(inner, color, SK.plain, n);
  // A figure with a shovel, roughly: a dark bar and a dot.
  g.quad([[x + face * 0.02, y - 0.1, z - 0.04], [x + face * 0.02, y - 0.1, z + 0.04], [x + face * 0.02, y + 0.15, z + 0.04], [x + face * 0.02, y + 0.15, z - 0.04]], glyph, SK.plain, n);
  g.quad([[x + face * 0.02, y + 0.17, z - 0.05], [x + face * 0.02, y + 0.17, z + 0.05], [x + face * 0.02, y + 0.27, z + 0.05], [x + face * 0.02, y + 0.27, z - 0.05]], glyph, SK.plain, n);
}

export type Flag = 'stop' | 'slow' | 'done';

export class Works {
  readonly group = new THREE.Group();
  readonly s0: number;
  readonly s1: number;
  flag: Flag = 'stop';
  private stopPaddle: THREE.Mesh;
  private slowPaddle: THREE.Mesh;
  private beacon: THREE.Mesh | null = null;
  private pickup: Built | null = null;
  private waited = 0;
  /** Cleared when the car has gone through (or the hold has run out). */
  constructor(private route: Route, s0: number, length: number, rng: RNG, private hold: number) {
    this.s0 = s0;
    this.s1 = s0 + length;
    const p = route.at(s0);
    // The road at s0 and its lateral offset: world = at + z * right.
    this.group.position.set(p.x, route.roadY(s0) + 0.03, p.z);
    this.group.rotation.y = -p.h;
    const g = new PGeo();
    const d0 = 0.4; // our lane centre
    void d0;
    // Warning signs back up the road.
    for (const x of [-150, -75]) {
      diamond(g, x, lane.ourSide(3), 2.2, 0.62, -1, ORANGE, 0x1a1612);
      if (lane.keepLeft) diamond(g, length - x, 5.6, 2.2, 0.62, 1, ORANGE, 0x1a1612);
    }
    // Cones: a taper from the shoulder into the lane edge, then along the work.
    const cone = (x: number, z: number) => g.cone(lane.keepLeft ? length - x : x, z, 0.17, 0.04, 0, 0.7, 0xec6a1c, SK.cone, 8);
    for (let x = -34; x < 0; x += 4) cone(x, 4.4 - ((x + 34) / 34) * 2.4);
    for (let x = 0; x <= length; x += 8) cone(x, 2.0);
    for (let x = length; x < length + 12; x += 4) cone(x, 2.0 + ((x - length) / 12) * 2.4);
    // The shoulder where they work may be higher than the road: raise the work area to the ground there.
    const hi = new PGeo();
    let base = 0;
    const wp = { x: 0, z: 0 };
    for (const x of [10, 40, 70, length - 10]) for (const z of [3.8, 6, 8]) {
      const c0 = Math.cos(p.h);
      const s0n = Math.sin(p.h);
      wp.x = p.x + x * c0 - z * s0n;
      wp.z = p.z + x * s0n + z * c0;
      base += (route.ground(wp.x, wp.z) - route.roadY(s0)) / 12;
    }
    base = Math.min(1.0, Math.max(0, base));
    // Barrels by the work.
    for (let k = 0; k < 4; k++) hi.cone(12 + k * 1.3, 3.1, 0.3, 0.26, 0, 0.95, k % 2 ? 0xe8e4dc : 0xe8661a, SK.paint, 8);
    // Workers, the pickup, an excavator, gravel.
    const hats = [0xe8d02a, 0xe8e4dc, 0xe86a1a];
    const nw = rng.int(2, 4);
    for (let k = 0; k < nw; k++) person(hi, 22 + rng.range(0, length - 44), rng.range(5.6, 7.8), VEST, rng.pick(hats), 0);
    const flagger = new PGeo();
    const flagZ = lane.across(2.9);
    person(flagger, -6, flagZ, VEST, 0xe8d02a, 0);
    const fm = flagger.mesh(true);
    if (fm) (fm.name = 'flagger'), this.group.add(fm);
    const pk = makeVehicle('pickup', rng);
    this.pickup = pk;
    const pm = pk.mesh(true);
    pm.position.set(26, base, 6.2);
    pm.rotation.y = rng.range(-0.12, 0.12);
    this.group.add(pm);
    // Beacon on the pickup: an amber lamp that flashes.
    const bg = new PGeo();
    bg.box(-0.15, 0.15, 1.84, 2.06, -0.15, 0.15, 0xffb020, SK.head);
    this.beacon = bg.mesh(false);
    if (this.beacon) {
      this.beacon.position.set(26 + 0.3, base, 6.2);
      this.group.add(this.beacon);
    }
    // The excavator: tracks, a cab, a boom and arm and a bucket.
    const ex = 55 + rng.range(0, Math.max(0, length - 90));
    const ez = 7.4;
    const ec = 0xd8a820;
    hi.box(ex - 1.5, ex + 1.5, 0, 0.55, ez - 1.15, ez - 0.55, 0x2a2a2c, SK.tyre);
    hi.box(ex - 1.5, ex + 1.5, 0, 0.55, ez + 0.55, ez + 1.15, 0x2a2a2c, SK.tyre);
    hi.box(ex - 1.2, ex + 1.2, 0.5, 1.2, ez - 0.9, ez + 0.9, ec, SK.paint);
    hi.box(ex - 1.1, ex - 0.1, 1.2, 2.5, ez - 0.7, ez + 0.2, ec, SK.paint);
    hi.box(ex - 1.05, ex - 0.15, 1.5, 2.3, ez - 0.72, ez - 0.7, 0x26343c, SK.glass);
    hi.box(ex + 0.1, ex + 2.8, 1.3, 1.6, ez + 0.35, ez + 0.55, ec, SK.paint);
    hi.box(ex + 2.6, ex + 3.0, 0.5, 1.5, ez + 0.35, ez + 0.55, ec, SK.paint);
    hi.box(ex + 2.6, ex + 3.4, 0.2, 0.7, ez + 0.2, ez + 0.7, 0x3a3a3e, SK.plain);
    hi.cone(40, 8.6, 2.6, 0.2, 0, 1.3, 0x8a8478, SK.plain, 7);
    // A barricade across the start of the work, striped.
    const bar = lane.keepLeft ? length : 0;
    hi.box(bar, bar + 0.12, 0.7, 1.3, 3.2, 6.0, 0xe8e4dc, SK.paint);
    if (lane.keepLeft) hi.box(bar - 0.01, bar + 0.11, 0.9, 1.05, 3.2, 6.0, ORANGE, SK.paint);
    hi.box(bar + 0.01, bar + 0.13, 0.9, 1.05, 3.2, 6.0, ORANGE, SK.paint);
    const m = g.mesh(true);
    if (m) this.group.add(m);
    const hm = hi.mesh(true);
    if (hm) {
      hm.position.y = base;
      this.group.add(hm);
    }
    // The flagger's paddle: STOP (red) one way, SLOW (yellow) the other, on a pole, facing the traffic.
    const paddle = (red: boolean) => {
      const pg = new PGeo();
      const n = new THREE.Vector3(-1, 0, 0);
      pg.box(-0.02, 0.02, 0, 1.85, -0.025, 0.025, 0x8a8478, SK.plain);
      const r = 0.34;
      const c = red ? 0xb4201a : 0xe8b020;
      const pts: number[][] = [];
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2 + Math.PI / 8;
        pts.push([-0.04, 2.15 + Math.sin(a) * r, 0 + Math.cos(a) * r]);
      }
      for (let k = 0; k < 8; k += 1) {
        const a = pts[k];
        const b = pts[(k + 1) % 8];
        pg.quad([[-0.04, 2.15, 0], a, b, [-0.04, 2.15, 0]], c, SK.plain, n);
      }
      pg.quad([[-0.05, 2.1, -0.22], [-0.05, 2.1, 0.22], [-0.05, 2.2, 0.22], [-0.05, 2.2, -0.22]], red ? 0xf0f0ea : 0x1a1612, SK.plain, n);
      const mm = pg.mesh(false)!;
      mm.position.set(-6 - 0.3, 0, flagZ + 0.25 * lane.way);
      return mm;
    };
    this.stopPaddle = paddle(true);
    this.slowPaddle = paddle(false);
    this.group.add(this.stopPaddle, this.slowPaddle);
    this.slowPaddle.visible = false;
  }

  /** x of the stop line (where the car waits), in road s. */
  get lineS(): number {
    return this.s0 - 16;
  }

  update(dt: number, t: number, carS: number, carV: number): void {
    if (this.flag === 'stop') {
      // The car has come to a halt at the line: hold it a few seconds, then wave it on.
      if (carS > this.lineS - 3 && carS < this.s0 && carV < 0.35) this.waited += dt;
      if (this.waited > this.hold) this.flag = 'slow';
    } else if (this.flag === 'slow' && carS > this.s1 + 6) this.flag = 'done';
    this.stopPaddle.visible = this.flag === 'stop';
    this.slowPaddle.visible = this.flag === 'slow';
    if (this.beacon) this.beacon.visible = Math.sin(t * 7) > 0;
  }

  dispose(): void {
    this.group.removeFromParent();
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      // Vehicle geometry is cached per kind; its material goes back to the pool.
      if (!m.geometry.userData.cached) m.geometry.dispose();
      releaseVehicleMaterial(m.material as THREE.Material);
    });
    this.pickup?.release();
    this.pickup = null;
  }
}
