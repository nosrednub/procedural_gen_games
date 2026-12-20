// A roadside mailbox on its post, with the red flag on its side. When the
// child's fingers pass over it, the flag pops up (with a little bounce) and
// stays up: there's a letter going out.
import * as THREE from 'three';
import { PGeo, SK } from './traffic-geo';
import type { SightCtx } from './sights';
import { moment } from './moments';

export class Mailbox {
  readonly root = new THREE.Group();
  private flag: THREE.Group;
  private up = 0;
  private t = -1;
  private top = new THREE.Vector3();
  private sp: [number, number] = [0, 0];
  private dx = NaN;

  /** Standing at (x, y, z) in the world group, its door toward the road: `yaw` turns +x to face along the road. */
  constructor(parent: THREE.Object3D, x: number, y: number, z: number, yaw: number, color: number, private label = 'mailbox flag') {
    const g = new PGeo();
    g.box(-0.05, 0.05, -0.3, 1.0, -0.05, 0.05, 0x6a5a44, SK.plain);
    g.box(-0.25, 0.25, 1.0, 1.22, -0.12, 0.12, color, SK.paint);
    // The rounded top, roughly: a narrower box over it.
    g.box(-0.25, 0.25, 1.22, 1.28, -0.09, 0.09, color, SK.paint);
    g.box(-0.255, -0.245, 1.02, 1.24, -0.1, 0.1, 0x2a2a2a, SK.plain);
    const m = g.mesh(true)!;
    this.root.add(m);
    const fg = new PGeo();
    fg.box(-0.01, 0.01, 0, 0.02, -0.005, 0.005, 0xb8201a, SK.paint);
    fg.box(-0.16, 0.01, -0.01, 0.03, -0.006, 0.006, 0xb8201a, SK.paint);
    fg.box(-0.16, -0.06, -0.01, 0.09, -0.007, 0.007, 0xc8241c, SK.paint);
    this.flag = new THREE.Group();
    this.flag.add(fg.mesh(false)!);
    // On the far side from the road (the side the child sees, riding past), at the back of the box.
    this.flag.position.set(-0.12, 1.12, 0.13);
    this.root.add(this.flag);
    this.root.position.set(x, y, z);
    this.root.rotation.y = yaw;
    parent.add(this.root);
    this.top.set(x, y + 1.2, z);
  }

  /** The hand passing over it: up goes the flag. */
  update(x: SightCtx): void {
    if (this.t >= 0) {
      this.t += x.dt;
      // Up to vertical with a little overshoot, settling.
      const k = Math.min(1, this.t * 5);
      this.up = k + Math.sin(Math.min(this.t, 1.2) * 14) * 0.18 * Math.max(0, 1 - this.t / 1.2);
    }
    this.flag.rotation.z = -this.up * (Math.PI / 2);
    if (this.t >= 0 || !x.tip) return;
    const p = x.screen(this.top.x, this.top.y, this.top.z, this.sp);
    if (!p) return;
    // (Close to the road it sweeps past fast: passing the fingers' column since last frame counts.)
    const dx = p[0] - x.tip[0];
    const crossed = this.dx < 0 && dx >= 0 && dx - this.dx < 260;
    this.dx = dx;
    if ((!crossed && Math.abs(dx) > 55) || Math.abs(p[1] - x.tip[1]) > 60) return;
    if (!x.see(this.top.x, this.top.y, this.top.z)) return;
    this.t = 0;
    moment({ label: this.label, pts: 2, x: this.top.x, y: this.top.y + 0.2, z: this.top.z });
  }

  touchables(x: SightCtx, out: [number, number][]): void {
    if (this.t >= 0) return;
    const p = x.screen(this.top.x, this.top.y, this.top.z);
    if (p) out.push(p);
  }

  dispose(): void {
    this.root.removeFromParent();
    this.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) m.geometry.dispose();
    });
  }
}
