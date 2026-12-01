// People, animals and hand-held things for the park's activities. Everything
// is a few boxes: at this scale a silhouette and a colour read better than detail.
import * as THREE from 'three';
import { RNG } from '../../engine/rng';
import { box, mesh, vcol } from '../../engine/kit';
import { makeFigure, canLeave, canFly, Figure, FigureOpts, HatStyle } from '../../engine/actors';
import type { World } from '../../engine/world';
import { PALETTES, pileGeometry } from './trees';

// Autumn wardrobe: rust, mustard, olive, navy, burgundy, camel.
export const COATS = [0x8a4a2a, 0x3f5a3a, 0xd9a23a, 0x2f4a6a, 0x7a2a2a, 0xc8a882, 0x5a3a5a, 0x3a6a7a, 0xb85a3a, 0x4a4a52];
export const HATS = [0xc2453f, 0x2f7f86, 0xd9a23a, 0x35477d, 0x3f7a4a, 0xe0e0e8, 0x8a5a3a];
export const LEAVES = [...PALETTES.red, ...PALETTES.orange, ...PALETTES.gold];

/** A park visitor in autumn clothes. Kids are ~0.7 scale and more colourful. */
export function person(rng: RNG, o: FigureOpts & { kid?: boolean } = {}): Figure {
  const kid = o.kid ?? false;
  const f = makeFigure(rng, {
    coat: kid ? rng.pick(HATS) : rng.pick(COATS),
    hat: rng.pick(HATS),
    hatStyle: rng.pick<HatStyle>(kid ? ['bobble', 'beanie', 'hair', 'cap'] : ['hair', 'hair', 'beanie', 'cap', 'hair']),
    scarf: rng.chance(0.55) ? rng.pick(HATS) : null,
    scale: kid ? rng.range(0.64, 0.74) : rng.range(0.95, 1.05),
    ...o,
  });
  return canLeave(f, 'leaf');
}

/** A rake held in front, pivoting at the hands. Swing rotation.x to sweep. */
export function rake(): THREE.Group {
  const g = new THREE.Group();
  box(0.07, 0.07, 2.0, 0x9a7a4a, 0, -0.04, 1.0, g);
  box(0.8, 0.08, 0.12, 0x5a5a5a, 0, -0.06, 2.0, g);
  return g;
}

/** An open umbrella on a pole; hold it above the head. */
export function umbrella(rng: RNG): THREE.Group {
  const g = new THREE.Group();
  const c = rng.pick([0x2f4a6a, 0xc2453f, 0xd9a23a, 0x3f5a3a, 0x2a2a30, 0x7a2a5a]);
  box(0.05, 1.0, 0.05, 0x2a2a2a, 0, 0, 0, g);
  const cone = new THREE.ConeGeometry(1.0, 0.45, 8);
  mesh(cone, c, 0, 1.15, 0, g);
  return g;
}

/** A plain bicycle (wheels, frame, bars) with a rider sitting on it. */
export function bicycle(rng: RNG, rider: Figure): THREE.Group {
  const g = new THREE.Group();
  const frame = rng.pick([0x3a6a8a, 0xc2453f, 0x2a2a30, 0x3f7a4a, 0xd9a23a]);
  for (const z of [-0.65, 0.65]) {
    const w = mesh(new THREE.TorusGeometry(0.42, 0.06, 4, 10), 0x222226, 0, 0.45, z, g);
    w.rotation.y = Math.PI / 2;
  }
  box(0.08, 0.08, 1.2, frame, 0, 0.62, 0, g);
  box(0.08, 0.55, 0.08, frame, 0, 0.45, -0.2, g);
  box(0.08, 0.6, 0.08, frame, 0, 0.45, 0.6, g);
  box(0.6, 0.06, 0.06, 0x2a2a2a, 0, 1.05, 0.6, g);
  rider.group.position.y = 0.35;
  rider.torso.rotation.x = 0.35;
  rider.armL.rotation.x = rider.armR.rotation.x = -1.1;
  g.add(rider.group);
  // When the crowd manager sends the rider home, the whole bike rolls away.
  g.userData.leave = { fig: { ...rider, group: g }, sfx: 'swish' };
  return g;
}

/** A pile of leaves: a lumpy mound in warm colours, grown by scaling. */
export function leafPile(rng: RNG, w: World, r: number, colors: readonly number[] = LEAVES): THREE.Mesh {
  const m = mesh(pileGeometry(rng, w.noise, r, colors), vcol);
  m.userData.dynamic = true;
  return m;
}

/** A mallard or a white farm duck; the head sticks up so it reads from above. */
export function duck(rng: RNG): THREE.Group {
  const g = new THREE.Group();
  const white = rng.chance(0.3);
  const body = white ? 0xeeeae0 : rng.pick([0x8a6a4a, 0x7a5a3a]);
  box(0.42, 0.26, 0.7, body, 0, 0, 0, g);
  box(0.24, 0.12, 0.2, body, 0, 0.2, -0.32, g);
  box(0.24, 0.26, 0.26, white ? 0xeeeae0 : rng.chance(0.6) ? 0x2a6a3a : 0x8a6a4a, 0, 0.26, 0.32, g);
  box(0.12, 0.07, 0.2, 0xe0a030, 0, 0.32, 0.5, g);
  canFly(g);
  return g;
}

/** A grey or red squirrel with its tail curled up behind. */
export function squirrel(rng: RNG): THREE.Group {
  const g = new THREE.Group();
  const fur = rng.pick([0x9a5a32, 0x8a8a8a, 0xa0603a]);
  box(0.22, 0.24, 0.42, fur, 0, 0, 0, g);
  box(0.2, 0.2, 0.2, fur, 0, 0.16, 0.24, g);
  box(0.2, 0.45, 0.14, fur, 0, 0.14, -0.3, g).rotation.x = -0.35;
  canFly(g);
  return g;
}

/** A small bird with two wing boxes that flap about z. */
export function bird(color: number): { g: THREE.Group; wl: THREE.Object3D; wr: THREE.Object3D } {
  const g = new THREE.Group();
  box(0.18, 0.16, 0.34, color, 0, 0, 0, g);
  box(0.14, 0.14, 0.14, color, 0, 0.1, 0.18, g);
  box(0.05, 0.04, 0.08, 0xe0a030, 0, 0.12, 0.28, g);
  const wl = new THREE.Group();
  const wr = new THREE.Group();
  wl.position.set(-0.08, 0.12, 0);
  wr.position.set(0.08, 0.12, 0);
  box(0.36, 0.03, 0.2, color, -0.18, 0, 0, wl);
  box(0.36, 0.03, 0.2, color, 0.18, 0, 0, wr);
  g.add(wl, wr);
  canFly(g);
  return { g, wl, wr };
}

/** A straight line between two points, rewritten in place (kite strings, swing ropes). */
export function line(w: World, color = 0x2a2a2a): { line: THREE.Line; set(ax: number, ay: number, az: number, bx: number, by: number, bz: number): void } {
  const pos = new Float32Array(6);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const l = new THREE.Line(geo, new THREE.LineBasicMaterial({ color }));
  l.frustumCulled = false;
  // Lifted by 1 (and the points lowered to match): if the engine sends the
  // activity away mid-flight, it hides things above the ground like this.
  l.position.y = 1;
  w.scene.add(l);
  return {
    line: l,
    set(ax, ay, az, bx, by, bz) {
      pos[0] = ax;
      pos[1] = ay - 1;
      pos[2] = az;
      pos[3] = bx;
      pos[4] = by - 1;
      pos[5] = bz;
      geo.attributes.position.needsUpdate = true;
    },
  };
}
