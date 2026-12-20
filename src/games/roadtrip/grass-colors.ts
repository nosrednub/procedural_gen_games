// The colours of the grass, per landscape and season: a blade's root (the colour
// the ground between the blades should have) and its tip. One table, shared by
// the blade clumps (grass-blades.ts) and the ground under them (ground-shade.ts
// may read it with grassColors), so blades and ground always match.
//
// A leaf module on purpose (imports only three and a type), so anything can use it.
import * as THREE from 'three';
import type { Biome } from './route';

/** Grass families: which colour row a landscape's grass uses. */
export const GRASS_FAMILY: Record<Biome, number> = {
  farm: 0, pasture: 0, meadow: 0, forest: 0, birch: 0, lake: 0, bamboo: 0, paddy: 4, wetland: 4,
  prairie: 1, coast: 1, vineyard: 1,
  desert: 2, canyon: 2,
  pine: 3, mountain: 3,
};
export const GRASS_FAMILIES = 5;

/**
 * sRGB hex per family, per season (spring, summer, autumn, winter): [root, tip].
 * 0 lush pasture, 1 dry grassland, 2 desert bunchgrass, 3 upland / conifer, 4 wet sedge.
 */
export const GRASS_HEX: [string, string][][] = [
  [['#2c4614', '#9cc24a'], ['#243c12', '#7ea83a'], ['#3a3e16', '#a8a450'], ['#3e3a24', '#a69a6c']],
  [['#3a4818', '#a8bc56'], ['#4a4a1c', '#c8b464'], ['#4e4220', '#c2a466'], ['#4a4230', '#b4a284']],
  [['#4a4428', '#b4ac74'], ['#52482a', '#c4b484'], ['#544828', '#bca878'], ['#4c4632', '#aaa088']],
  [['#263c18', '#86a448'], ['#22381a', '#6c903c'], ['#383a1c', '#9c9450'], ['#3a3828', '#948c6c']],
  [['#22401c', '#8cb24c'], ['#1e3a18', '#6a9c3a'], ['#3a4020', '#a49a4a'], ['#3c3a28', '#9a8e66']],
];

const LIN: [THREE.Color, THREE.Color][][] = GRASS_HEX.map((fam) => fam.map(([a, b]) => [new THREE.Color(a), new THREE.Color(b)]));

/**
 * The grass's root, tip and ground colour for a landscape at a time of year (season
 * 0..4: 0 spring, 1 summer, 2 autumn, 3 winter, fractions blend round the year).
 * THREE.Color values, so in three's linear working space (use getHexString or
 * getStyle for sRGB). `out` lets a caller reuse its colours every frame.
 */
export function grassColors(biome: Biome, season: number, out?: GrassColors): GrassColors {
  const o = out ?? { base: new THREE.Color(), tip: new THREE.Color(), ground: new THREE.Color() };
  const fam = LIN[GRASS_FAMILY[biome] ?? 0];
  const s = ((season % 4) + 4) % 4;
  const a = Math.floor(s);
  const f = s - a;
  const A = fam[a];
  const B = fam[(a + 1) % 4];
  o.base.copy(A[0]).lerp(B[0], f);
  o.tip.copy(A[1]).lerp(B[1], f);
  // What the eye sees low in the sward (shaded roots, a few lit blades): match the ground to this.
  o.ground.copy(o.base).multiplyScalar(0.62).lerp(o.tip, 0.22);
  return o;
}

/**
 * base: the blade colour at its root before shading (blades darken it further, to 0.42×,
 * toward the root); tip: the blade's tip; ground: the colour the ground between the
 * blades should be so the grass and the ground read as one (linear, like THREE.Color).
 */
export interface GrassColors {
  base: THREE.Color;
  tip: THREE.Color;
  ground: THREE.Color;
}

/** The whole table as linear RGB floats, families × seasons × [root, tip] × rgb (for a shader uniform). */
export function grassTable(): Float32Array {
  const out = new Float32Array(GRASS_FAMILIES * 4 * 2 * 3);
  let k = 0;
  for (const fam of LIN) for (const [a, b] of fam) for (const c of [a, b]) (out[k++] = c.r), (out[k++] = c.g), (out[k++] = c.b);
  return out;
}
