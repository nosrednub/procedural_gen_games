// The car, from the inside: the child's seat in the back on the passenger side,
// the front seats, the dashboard and the windscreen to the left, the side window
// to the right with a hand out in the moving air.
//
// Car coordinates: x forward, y up (0 is the road), z to the right. The car group
// sits at the scene origin (the world moves past it) and turns with the road.
import { looks } from './looks';
import * as THREE from 'three';
import { RNG, clamp, lerp } from '../../engine/rng';
import { lam, boxGeo } from '../../engine/kit';
import { REST_VIEW } from './cabin-geom';

/**
 * The child's eye: leaning forward about 20 cm and over toward the window about 15 cm (so the arm
 * can reach out of it), the head about 35 cm from the glass. (The painted cabin is drawn from the
 * eye sat back in the seat, cabin-geom.ts; a lean only moves the eye, so the vanishing points and
 * the far world agree.)
 */
export const EYE = new THREE.Vector3(...REST_VIEW.eye);
/** How far right of straight ahead the child looks (radians). */
export const LOOK = REST_VIEW.look;
/** Where across the screen the fingertips stay (normalised device x, -1..1). */
export const HAND_X = 0.22;

const C = {
  roof: 0xb4aa96,
  roofShade: 0x9c927f,
  seat: 0x857a68,
  seatDark: 0x6d6354,
  plastic: 0x5e5850,
  door: 0x7c705f,
  trim: 0x34302c,
  belt: 0x3e3b37,
  metal: 0x9aa0a4,
  dash: 0x4a4540,
  body: 0x8a2a2a,
};

export class Car {
  readonly group = new THREE.Group();
  readonly body = new THREE.Group(); // everything that bobs and sways
  /** The rest eye: the one the painted cabin was drawn for; the hand, the reach and the lines are measured through it. */
  readonly camera: THREE.PerspectiveCamera;
  /** The eye as it is now, the child's head moved (head.ts): the world and the arm are drawn through it. */
  readonly view: THREE.PerspectiveCamera;
  readonly hand: Hand;
  /** The hanging air freshener and mirror swing a little. */
  private swing: THREE.Object3D;
  private swingV = 0;
  private swingA = 0;
  /** The car's paint (seen on the bonnet and the mirror). */
  paint: number;
  /** The paint this trip's seed gives it. */
  readonly paintComes: number;

  constructor(rng: RNG, aspect: number) {
    this.group.add(this.body);
    this.camera = new THREE.PerspectiveCamera(60, aspect, 0.03, 6000);
    this.camera.position.copy(EYE);
    this.camera.rotation.set(REST_VIEW.pitch, -Math.PI / 2 - LOOK, 0, 'YXZ'); // as in the reference: the road's vanishing point 16% across, the horizon 42% down
    this.body.add(this.camera);
    this.view = this.camera.clone();
    this.body.add(this.view);
    // (Picked whatever was chosen, so everything drawn after it from the same seed stays as it was.)
    this.paintComes = rng.pick([0x8a2a2a, 0x2e4a6a, 0x4a6a3a, 0xc8c0b0, 0x6a5a8a]);
    this.paint = looks.colour('paint', this.paintComes);
    this.swing = this.build();
    this.hand = new Hand(this.body, rng);
    // The inside of the car and the hand are painted (interior.ts, hand2d.ts): the 3D
    // ones stay only as a fallback for testing (?boxes).
    if (!new URLSearchParams(location.search).has('boxes')) for (const o of this.body.children) if (o !== this.camera && o !== this.view) o.visible = false;
  }

  private build(): THREE.Object3D {
    const B = this.body;
    // A box from corner to corner, in car coordinates.
    const blk = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, color: number, parent: THREE.Object3D = B) => {
      const m = new THREE.Mesh(boxGeo(x1 - x0, y1 - y0, z1 - z0), lam(color));
      m.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
      m.castShadow = m.receiveShadow = true;
      parent.add(m);
      return m;
    };
    // A slanted bar between two points.
    const bar = (a: THREE.Vector3, b: THREE.Vector3, w: number, d: number, color: number) => {
      const m = new THREE.Mesh(boxGeo(w, d, a.distanceTo(b)), lam(color));
      m.position.copy(a).add(b).multiplyScalar(0.5);
      m.castShadow = m.receiveShadow = true;
      B.add(m);
      m.lookAt(b); // built while the car sits at the origin, so car and world coordinates agree
      return m;
    };
    const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

    // Floor, roof lining (the sun shines in only through the windows).
    blk(-1.6, 1.5, 0.28, 0.36, -0.95, 0.95, C.trim);
    blk(-1.6, 1.0, 1.64, 1.7, -0.95, 0.98, C.roof);
    blk(-1.05, -0.6, 1.6, 1.64, 0.84, 0.9, C.roofShade); // grab handle
    blk(-1.0, -0.65, 1.57, 1.6, 0.82, 0.86, C.roofShade);

    // The rear door beside the child: panel, armrest, handle, window sill.
    blk(-1.6, 0.04, 0.3, 1.0, 0.9, 0.98, C.door);
    blk(-1.15, -0.35, 0.78, 0.84, 0.8, 0.9, C.seat); // armrest
    blk(-0.5, -0.38, 0.9, 0.94, 0.88, 0.9, C.metal); // handle
    blk(-0.62, -0.5, 0.87, 0.95, 0.86, 0.9, C.plastic);
    blk(-1.6, 0.04, 1.0, 1.05, 0.87, 1.0, C.trim); // sill rubber
    // The rear pillar (behind the window, slanting).
    bar(v(-1.3, 1.02, 0.94), v(-1.62, 1.66, 0.9), 0.24, 0.06, C.roofShade);
    blk(-1.6, -1.28, 1.0, 1.1, 0.88, 0.98, C.door);
    // The pillar between the doors, with the seatbelt down it.
    blk(0.04, 0.2, 0.3, 1.66, 0.86, 0.97, C.roofShade);
    blk(0.0, 0.05, 0.75, 1.42, 0.82, 0.86, C.belt);
    blk(-0.02, 0.07, 1.32, 1.4, 0.81, 0.87, C.metal);
    // Window frames: the top edges.
    blk(-1.5, 0.04, 1.56, 1.65, 0.88, 0.97, C.roofShade);
    blk(-1.5, 0.04, 1.55, 1.57, 0.9, 0.96, C.trim);
    blk(0.2, 1.2, 1.56, 1.65, 0.86, 0.95, C.roofShade);
    // The front door and its window sill, the side mirror outside.
    blk(0.2, 1.3, 0.3, 1.0, 0.88, 0.96, C.door);
    blk(0.2, 1.3, 1.0, 1.05, 0.86, 0.98, C.trim);
    blk(1.02, 1.14, 0.98, 1.12, 0.97, 1.03, C.trim);
    blk(1.04, 1.18, 0.98, 1.16, 1.02, 1.24, this.paint);
    // The windscreen pillars, leaning back.
    bar(v(1.36, 1.0, 0.88), v(0.72, 1.67, 0.8), 0.1, 0.12, C.roofShade);
    bar(v(1.36, 1.0, -0.88), v(0.72, 1.67, -0.8), 0.1, 0.12, C.roofShade);
    blk(0.66, 0.8, 1.62, 1.68, -0.88, 0.88, C.roofShade); // the windscreen's top edge
    // Dashboard, the cluster in front of the driver, vents, the radio.
    blk(1.15, 1.6, 0.6, 0.86, -0.9, 0.9, C.dash);
    blk(1.12, 1.4, 0.84, 0.92, -0.9, 0.9, C.dash);
    blk(1.06, 1.2, 0.82, 0.95, -0.62, -0.28, C.plastic);
    blk(1.1, 1.15, 0.78, 0.84, 0.3, 0.6, C.trim); // vent
    blk(1.1, 1.15, 0.78, 0.84, -0.15, 0.15, C.trim);
    blk(1.1, 1.18, 0.52, 0.74, -0.15, 0.15, C.plastic); // radio stack
    blk(1.09, 1.12, 0.64, 0.68, -0.1, 0.1, 0x6a8a7a);
    // The bonnet, seen through the windscreen.
    blk(1.6, 3.4, 0.76, 0.84, -0.85, 0.85, this.paint);
    // The front seats, the passenger one right ahead of the child; the child sits higher.
    for (const z of [0.42, -0.42]) {
      blk(0.3, 0.82, 0.36, 0.52, z - 0.26, z + 0.26, C.seat); // cushion
      const back = new THREE.Group();
      back.position.set(0.36, 0.5, z);
      back.rotation.z = 0.2; // reclined a little
      B.add(back);
      blk(-0.1, 0.06, 0, 0.44, -0.26, 0.26, C.seat, back);
      blk(-0.12, -0.08, 0.04, 0.4, -0.24, 0.24, C.seatDark, back); // its back, toward the child
      blk(-0.07, 0.05, 0.5, 0.64, -0.15, 0.15, C.seat, back); // headrest
      blk(-0.04, 0.0, 0.43, 0.51, -0.1, -0.08, C.metal, back);
      blk(-0.04, 0.0, 0.43, 0.51, 0.08, 0.1, C.metal, back);
      blk(-0.1, -0.06, 0.12, 0.36, -0.18, 0.18, C.seatDark, back); // map pocket
    }
    // The child's own seat edge and the middle seat, at the bottom of the view.
    blk(-1.2, -0.45, 0.3, 0.62, -0.7, 0.86, C.seat);
    // The rear-view mirror, and a little tree hanging from it that swings.
    const mirror = new THREE.Group();
    mirror.position.set(0.86, 1.62, 0);
    B.add(mirror);
    blk(-0.02, 0.02, -0.12, 0, -0.02, 0.02, C.plastic, mirror);
    blk(-0.03, 0.03, -0.18, -0.1, -0.14, 0.14, C.plastic, mirror);
    const swing = new THREE.Group();
    swing.position.set(0, -0.16, 0.06);
    mirror.add(swing);
    blk(-0.003, 0.003, -0.12, 0, -0.003, 0.003, 0xe8e0d0, swing);
    blk(-0.005, 0.005, -0.2, -0.12, -0.03, 0.03, 0x3a8a4a, swing);
    return swing;
  }

  /** Bob, sway and lean with the road; `brake` > 0 while slowing. */
  update(dt: number, t: number, speed: number, curve: number, brake: number, bump: number): void {
    const B = this.body;
    // Small fast road texture, a slower float, and the odd bump (bridge joints, potholes).
    const rough = speed / 18;
    B.position.y = (Math.sin(t * 13.1) * 0.0025 + Math.sin(t * 7.3 + 1) * 0.003) * rough + Math.sin(t * 1.3) * 0.004 * rough + bump * 0.02;
    const lean = clamp(curve * speed * speed * 0.006, -0.05, 0.05);
    B.rotation.x = lerp(B.rotation.x, -lean, Math.min(1, dt * 2));
    B.rotation.z = lerp(B.rotation.z, brake * 0.012 + Math.sin(t * 0.9) * 0.002 * rough, Math.min(1, dt * 3));
    // The hanging tree: a pendulum pushed by turns, braking and bumps.
    this.swingV += (-this.swingA * 18 - this.swingV * 1.2 + lean * 30 + bump * 40 * Math.sin(t * 20)) * dt;
    this.swingA += this.swingV * dt;
    this.swing.rotation.x = this.swingA;
    this.swing.rotation.z = brake * 0.4;
  }

  resize(aspect: number): void {
    // Keep the horizontal view the same on any shape of screen: about 100°.
    this.camera.aspect = aspect;
    const hfov = 100 * (Math.PI / 180);
    this.camera.fov = clamp((2 * Math.atan(Math.tan(hfov / 2) / aspect) * 180) / Math.PI, 48, 74);
    this.camera.updateProjectionMatrix();
    this.view.fov = this.camera.fov;
    this.view.aspect = aspect;
    this.view.updateProjectionMatrix();
  }
}

// ---- The hand ----------------------------------------------------------------------------

const SKIN = 0xe8b894;
const UP = new THREE.Vector3(0, 1, 0);
const LOOK_DIR = new THREE.Vector3(Math.cos(LOOK), 0, Math.sin(LOOK));
const SKIN_SHADE = 0xd49e7c;
const SLEEVE = [0x4a7ab0, 0xd86a5a, 0xe8d06a, 0x6aa07a, 0xe8e4dc];

/**
 * A child's arm out toward the window: shoulder below the view, the forearm
 * reaching up, the hand flat like a little wing. `aim` puts the fingertips at a
 * point; the hand tilts with the line it rides.
 */
export class Hand {
  readonly root = new THREE.Group();
  private upper: THREE.Mesh;
  private fore: THREE.Mesh;
  private palm = new THREE.Group();
  readonly shoulder = new THREE.Vector3(-0.66, 0.98, 0.56);
  private tip = new THREE.Vector3();
  private v = new THREE.Vector3();
  private w = new THREE.Vector3();
  private f = new THREE.Vector3();
  private u = new THREE.Vector3();
  private e = new THREE.Vector3();
  private basis = new THREE.Matrix4();

  constructor(parent: THREE.Object3D, rng: RNG) {
    parent.add(this.root);
    const sleeve = rng.pick(SLEEVE);
    // Unit-length limbs along +z, stretched each frame.
    this.upper = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.038, 1, 7).rotateX(Math.PI / 2).translate(0, 0, 0.5), lam(sleeve));
    this.fore = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.028, 1, 7).rotateX(Math.PI / 2).translate(0, 0, 0.5), lam(SKIN));
    this.root.add(this.upper, this.fore, this.palm);
    for (const m of [this.upper, this.fore]) m.castShadow = m.receiveShadow = true;
    // The hand, pointing along +z, palm down: palm, fingers together, thumb tucked along the side.
    const part = (w: number, h: number, d: number, x: number, y: number, z: number, c: number, rx = 0) => {
      const m = new THREE.Mesh(boxGeo(w, h, d), lam(c));
      m.position.set(x, y, z);
      m.rotation.x = rx;
      m.castShadow = m.receiveShadow = true;
      this.palm.add(m);
    };
    part(0.07, 0.022, 0.075, 0, 0, 0.038, SKIN); // palm
    // Four fingers, a little apart and of different lengths, curving down at the tips.
    [[-0.026, 0.062], [-0.009, 0.072], [0.009, 0.07], [0.026, 0.058]].forEach(([x, len]) => {
      part(0.014, 0.016, len * 0.6, x, 0.001, 0.076 + len * 0.3, SKIN);
      part(0.013, 0.014, len * 0.45, x, -0.002, 0.076 + len * 0.6 + len * 0.2, SKIN_SHADE, 0.18);
    });
    part(0.016, 0.018, 0.055, -0.044, -0.004, 0.035, SKIN_SHADE, 0.35); // thumb
    part(0.054, 0.024, 0.035, 0, 0, -0.008, SKIN); // wrist
  }

  /**
   * Put the fingertips at `tip` (car coordinates), the hand tilted by `pitch`
   * (radians, up is positive) and rolled by `roll`.
   */
  aim(tip: THREE.Vector3, pitch: number, roll: number): void {
    this.tip.copy(tip);
    // Flat like a wing, fingers toward the back of the car (to the right on screen, as
    // in the pictures), a little out toward the window; tilted up or down with the line.
    const across = this.v.set(-Math.sin(LOOK), 0, Math.cos(LOOK)).addScaledVector(LOOK_DIR, 0.3).normalize();
    const f = this.f.copy(across).multiplyScalar(Math.cos(pitch)).addScaledVector(UP, Math.sin(pitch)).normalize();
    const u = this.u.copy(UP).addScaledVector(f, -f.y).normalize().applyAxisAngle(f, roll);
    const side = this.w.crossVectors(u, f).normalize();
    this.basis.makeBasis(side, u, f);
    this.palm.quaternion.setFromRotationMatrix(this.basis);
    // The wrist sits behind the fingertips along the hand.
    this.palm.position.copy(tip).addScaledVector(f, -0.15);
    const wrist = this.palm.position;
    // Elbow: down and back toward the child, so the forearm rises to the hand.
    const elbow = this.e.copy(this.shoulder).lerp(wrist, 0.5);
    elbow.y -= 0.12;
    elbow.addScaledVector(LOOK_DIR, -0.06);
    this.limb(this.upper, this.shoulder, elbow);
    this.limb(this.fore, elbow, wrist);
  }

  private limb(m: THREE.Mesh, a: THREE.Vector3, b: THREE.Vector3): void {
    m.position.copy(a);
    m.scale.set(1, 1, a.distanceTo(b));
    m.lookAt(b.clone().applyMatrix4(this.root.parent!.matrixWorld));
  }
}
