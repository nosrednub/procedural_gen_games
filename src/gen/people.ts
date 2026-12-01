import * as THREE from 'three';
import { RNG } from '../rng';

// Characters are a handful of boxes. At ~9 screen pixels tall that is all the
// detail that survives, and real geometry means they cast real shadows.

const COATS = [0xc2453f, 0x2f7f86, 0xd9a23a, 0x7c4a86, 0x35477d, 0x3f7a4a, 0xd96a8a];
const SKINS = [0xf0c8a0, 0xc68f65, 0x8d5a3b, 0xe8b48c];
const TROUSERS = [0x2c2f44, 0x3a2f3a, 0x253046];

const mat = (color: number) => new THREE.MeshLambertMaterial({ color });

function box(w: number, h: number, d: number, color: number, x = 0, y = 0, z = 0): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(color));
  m.position.set(x, y, z);
  m.castShadow = true;
  return m;
}

/** A limb that swings from its top end. */
function limb(w: number, h: number, d: number, color: number, x: number, y: number): THREE.Group {
  const pivot = new THREE.Group();
  pivot.position.set(x, y, 0);
  pivot.add(box(w, h, d, color, 0, -h / 2, 0));
  return pivot;
}

export interface Figure {
  group: THREE.Group;
  /** Limbs that swing forward on the first half of a stride, then back. */
  swingA: THREE.Object3D[];
  swingB: THREE.Object3D[];
}

export function makeFigure(rng: RNG, scale = 1): Figure {
  const group = new THREE.Group();
  const coat = rng.pick(COATS);
  const hat = rng.pick(COATS.filter((c) => c !== coat));
  const legs = rng.pick(TROUSERS);

  const legL = limb(0.28, 0.8, 0.3, legs, -0.18, 0.8);
  const legR = limb(0.28, 0.8, 0.3, legs, 0.18, 0.8);
  const armL = limb(0.2, 0.7, 0.24, coat, -0.47, 1.7);
  const armR = limb(0.2, 0.7, 0.24, coat, 0.47, 1.7);
  group.add(legL, legR, armL, armR);
  group.add(box(0.72, 0.95, 0.46, coat, 0, 1.27, 0));
  group.add(box(0.78, 0.16, 0.52, hat, 0, 1.74, 0)); // scarf
  group.add(box(0.46, 0.44, 0.46, rng.pick(SKINS), 0, 2.02, 0));
  group.add(box(0.52, 0.22, 0.52, hat, 0, 2.33, 0));
  group.add(box(0.18, 0.16, 0.18, 0xf2f2f8, 0, 2.5, 0)); // pom-pom
  group.scale.setScalar(scale);
  return { group, swingA: [legL, armR], swingB: [legR, armL] };
}

export function makeDog(rng: RNG): Figure {
  const group = new THREE.Group();
  const fur = rng.pick([0x8a5a3a, 0x2e2a2e, 0xd8c8b0, 0xb0763f]);
  const front = limb(0.3, 0.36, 0.12, fur, 0, 0.36);
  front.position.z = 0.32;
  const back = limb(0.3, 0.36, 0.12, fur, 0, 0.36);
  back.position.z = -0.32;
  group.add(front, back);
  group.add(box(0.36, 0.36, 0.95, fur, 0, 0.52, 0));
  group.add(box(0.34, 0.34, 0.38, fur, 0, 0.78, 0.55));
  group.add(box(0.1, 0.1, 0.36, fur, 0, 0.78, -0.6));
  return { group, swingA: [front], swingB: [back] };
}

/** A sled with a small passenger wrapped up on it. */
export function makeSled(rng: RNG): THREE.Group {
  const g = new THREE.Group();
  g.add(box(0.08, 0.12, 1.6, 0x5a3a2c, -0.32, 0.06, 0));
  g.add(box(0.08, 0.12, 1.6, 0x5a3a2c, 0.32, 0.06, 0));
  g.add(box(0.74, 0.08, 1.35, 0xb5523a, 0, 0.2, 0));
  const coat = rng.pick(COATS);
  g.add(box(0.5, 0.5, 0.5, coat, 0, 0.5, -0.15));
  g.add(box(0.38, 0.36, 0.38, rng.pick(SKINS), 0, 0.93, -0.15));
  g.add(box(0.44, 0.18, 0.44, rng.pick(COATS), 0, 1.18, -0.15));
  return g;
}
