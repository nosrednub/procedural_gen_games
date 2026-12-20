// The view from outside the car: O steps out of the back seat to a camera following
// the family car (car-body.ts), the child's arm out of the open rear window. Arrow keys
// or a mouse drag orbit it, the wheel zooms; O or Escape eases back in.
//
// The camera is a child of car.group (it turns with the road), so the car stays put in
// the picture while the world streams past. In between, the view eases along a path
// from the child's eye out to the orbit, so stepping out reads as one move.
import * as THREE from 'three';
import { buildCarBody, type CarBody } from './car-body';
import { HAND_LAYER } from './hand3d';

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
/** Where the orbit looks (car coordinates: the middle of the car, a little forward). */
const AIM = new THREE.Vector3(0.6, 1.0, 0.1);
/** The chase: behind, above and to the right (the child's side), as the cars agent suggested: (-9, 3.2, 3.5). */
const CHASE = { yaw: Math.atan2(3.5, -9.6), pitch: 0.29, dist: 10.6 };

export interface OutsideHost {
  /** car.group: the camera and the body hang off it. */
  group: THREE.Object3D;
  /** The back seat's camera (the view eases from and to it). */
  inside: THREE.PerspectiveCamera;
  paint: number;
}

export class OutsideView {
  readonly camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 6000);
  readonly body: CarBody;
  /** 0 in the back seat .. 1 outside (eased). */
  k = 0;
  /** Wanted: outside or in. */
  want = false;
  private yaw = CHASE.yaw;
  private pitch = CHASE.pitch;
  private dist = CHASE.dist;
  private keys = new Set<string>();
  private drag: { x: number; y: number } | null = null;
  private orbitP = new THREE.Vector3();
  private orbitQ = new THREE.Quaternion();
  private m = new THREE.Matrix4();
  private qIn = new THREE.Quaternion();
  private pIn = new THREE.Vector3();

  constructor(private host: OutsideHost) {
    host.group.add(this.camera);
    this.camera.layers.enable(HAND_LAYER);
    this.body = buildCarBody({ paint: host.paint });
    host.group.add(this.body.group);
    // From the back seat the body only casts the car's shadow on the road.
    this.body.setMode('shadow');
    addEventListener('pointerdown', (e) => {
      if (!this.want) return;
      this.drag = { x: e.clientX, y: e.clientY };
    });
    addEventListener('pointermove', (e) => {
      if (!this.drag) return;
      this.yaw += (e.clientX - this.drag.x) * 0.006;
      this.pitch = clamp(this.pitch + (e.clientY - this.drag.y) * 0.004, -0.05, 1.3);
      this.drag = { x: e.clientX, y: e.clientY };
    });
    addEventListener('pointerup', () => (this.drag = null));
    addEventListener(
      'wheel',
      (e) => {
        if (!this.want) return;
        this.dist = clamp(this.dist * Math.exp(e.deltaY * 0.0012), 4.5, 26);
      },
      { passive: true },
    );
  }

  /** True while any part of the outside view shows (the frame is drawn from `camera`). */
  get active(): boolean {
    return this.k > 0.001;
  }

  toggle(on = !this.want): void {
    this.want = on;
    if (on) Object.assign(this, { yaw: CHASE.yaw, pitch: CHASE.pitch, dist: CHASE.dist });
    this.keys.clear();
  }

  /** Arrow keys orbit while outside; returns true if it took the key. */
  key(k: string, down: boolean): boolean {
    if (!this.want || !['arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'w', 's', 'a', 'd'].includes(k)) return false;
    if (down) this.keys.add(k);
    else this.keys.delete(k);
    return true;
  }

  resize(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  update(dt: number, speed: number, brake: number): void {
    this.body.update(dt, speed, brake);
    const has = (a: string, b: string) => this.keys.has(a) || this.keys.has(b);
    this.yaw += ((has('arrowleft', 'a') ? 1 : 0) - (has('arrowright', 'd') ? 1 : 0)) * dt * 1.1;
    this.pitch = clamp(this.pitch + ((has('arrowup', 'w') ? 1 : 0) - (has('arrowdown', 's') ? 1 : 0)) * dt * 0.7, -0.05, 1.3);
    // Ease out and in (a little slower going out, so the step out reads).
    const target = this.want ? 1 : 0;
    this.k += clamp(target - this.k, -dt * 1.4, dt * 0.9);
    const e = this.k * this.k * (3 - 2 * this.k);
    this.body.setMode(e > 0.02 ? 'outside' : 'shadow');
    // The orbit, in car coordinates.
    const cp = Math.cos(this.pitch);
    this.orbitP.set(AIM.x + Math.cos(this.yaw) * cp * this.dist, AIM.y + Math.sin(this.pitch) * this.dist, AIM.z + Math.sin(this.yaw) * cp * this.dist);
    this.orbitP.y = Math.max(0.35, this.orbitP.y);
    this.m.lookAt(this.orbitP, AIM, new THREE.Vector3(0, 1, 0));
    this.orbitQ.setFromRotationMatrix(this.m);
    // The back seat's eye, in the same coordinates (its camera rides in car.body, which barely moves).
    const ins = this.host.inside;
    ins.updateMatrixWorld();
    this.m.copy(this.host.group.matrixWorld).invert().multiply(ins.matrixWorld);
    this.m.decompose(this.pIn, this.qIn, new THREE.Vector3());
    // Out of the side of the car first, then round to the orbit: lift the path a little in the middle.
    this.camera.position.lerpVectors(this.pIn, this.orbitP, e);
    this.camera.position.y += Math.sin(Math.PI * e) * 1.2;
    this.camera.quaternion.slerpQuaternions(this.qIn, this.orbitQ, e);
    this.camera.fov = 60 + (50 - 60) * e;
    this.camera.near = 0.03 + (0.1 - 0.03) * e;
    this.camera.updateProjectionMatrix();
  }
}
